import type { BossBattleHeroId, BossBattleStageId } from '$convex/shared/games/types';

export type BossBattleSfxName =
	| 'correct'
	| 'wrong'
	| 'timerWarn'
	| 'swordSlash'
	| 'critHit'
	| 'shieldWard'
	| 'dashWhoosh'
	| 'leapCharge'
	| 'glancingHit'
	| 'arcaneCast'
	| 'arcaneHit'
	| 'wardBlock'
	| 'bossHurt'
	| 'bossSlam'
	| 'bossCharge'
	| 'meteorFall'
	| 'bossBeam'
	| 'stageClear'
	| 'bossEnrage'
	| 'bossEnrageSlam'
	| 'bossDefeat'
	| 'partyDefeat';

export type BossBattleSfxOptions = {
	heroId?: BossBattleHeroId;
	stageId?: BossBattleStageId;
	delaySec?: number;
};

type BossAudioBus = {
	masterOut: AudioNode;
	dryOut: GainNode;
	wetSend: GainNode | null;
	shaperOut: AudioNode;
	whiteNoise: AudioBuffer | null;
	pinkNoise: AudioBuffer | null;
};

const METALLIC_PARTIALS = [1.0, 1.48, 2.09, 2.86, 3.74, 5.12] as const;
const busCache = new WeakMap<AudioContext, BossAudioBus>();

function safeDisconnect(...nodes: Array<AudioNode | null | undefined>): void {
	for (const node of nodes) {
		if (!node) continue;
		try {
			node.disconnect();
		} catch {
			// Ignore disconnect errors on already-released Web Audio nodes.
		}
	}
}

function jitter(amount = 0.035): number {
	return 1 + (Math.random() * 2 - 1) * amount;
}

function createSaturationCurve(drive = 2.4): Float32Array<ArrayBuffer> {
	const samples = 256;
	const curve = new Float32Array(new ArrayBuffer(samples * 4));
	const norm = Math.tanh(drive);
	for (let i = 0; i < samples; i += 1) {
		const x = (i / (samples - 1)) * 2 - 1;
		// Subtle asymmetry introduces warm even harmonics alongside punchy odd harmonics.
		const shaped = Math.tanh((x + 0.08 * x * x) * drive) / norm;
		curve[i] = Math.max(-1, Math.min(1, shaped));
	}
	return curve;
}

function createNoiseBuffers(ctx: AudioContext): {
	whiteNoise: AudioBuffer | null;
	pinkNoise: AudioBuffer | null;
} {
	if (typeof ctx.createBuffer !== 'function') {
		return { whiteNoise: null, pinkNoise: null };
	}
	const sampleRate = Math.max(8000, ctx.sampleRate || 44100);
	const length = Math.max(1, Math.floor(sampleRate * 2.0));
	const white = ctx.createBuffer(1, length, sampleRate);
	const whiteData = white.getChannelData(0);
	const pink = ctx.createBuffer(1, length, sampleRate);
	const pinkData = pink.getChannelData(0);

	// Paul Kellet 7-pole pinking filter for rich wind, cloth, fire, and rumble noise.
	let b0 = 0;
	let b1 = 0;
	let b2 = 0;
	let b3 = 0;
	let b4 = 0;
	let b5 = 0;
	let b6 = 0;
	for (let i = 0; i < length; i += 1) {
		const w = Math.random() * 2 - 1;
		whiteData[i] = w;
		b0 = 0.99886 * b0 + w * 0.0555179;
		b1 = 0.99332 * b1 + w * 0.0750759;
		b2 = 0.969 * b2 + w * 0.153852;
		b3 = 0.8665 * b3 + w * 0.3104856;
		b4 = 0.55 * b4 + w * 0.5329522;
		b5 = -0.7616 * b5 - w * 0.016898;
		const p = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
		b6 = w * 0.115926;
		pinkData[i] = Math.max(-1, Math.min(1, p));
	}
	return { whiteNoise: white, pinkNoise: pink };
}

function createSanctumImpulse(ctx: AudioContext): AudioBuffer | null {
	if (typeof ctx.createBuffer !== 'function') return null;
	const sampleRate = Math.max(8000, ctx.sampleRate || 44100);
	const durationSec = 0.42;
	const length = Math.max(1, Math.floor(sampleRate * durationSec));
	const ir = ctx.createBuffer(2, length, sampleRate);
	const earlyTaps = [0.011, 0.019, 0.031, 0.047, 0.068];

	for (let ch = 0; ch < 2; ch += 1) {
		const data = ir.getChannelData(ch);
		let lp = 0;
		const coeff = ch === 0 ? 0.34 : 0.3;
		for (let i = 0; i < length; i += 1) {
			const t = i / sampleRate;
			const decay = Math.exp(-t * 7.8);
			const raw = (Math.random() * 2 - 1) * decay;
			lp += coeff * (raw - lp);
			data[i] = lp * 0.72;
		}
		for (let k = 0; k < earlyTaps.length; k += 1) {
			const idx = Math.floor((earlyTaps[k] + ch * 0.0025) * sampleRate);
			if (idx < length) {
				data[idx] += (k % 2 === 0 ? 0.45 : -0.32) * (1 - k * 0.14);
			}
		}
	}
	return ir;
}

function getBus(ctx: AudioContext): BossAudioBus {
	const cached = busCache.get(ctx);
	if (cached) return cached;

	let masterOut: AudioNode = ctx.destination;
	if (typeof ctx.createDynamicsCompressor === 'function') {
		const comp = ctx.createDynamicsCompressor();
		comp.threshold.value = -12;
		comp.knee.value = 14;
		comp.ratio.value = 4;
		comp.attack.value = 0.003;
		comp.release.value = 0.16;
		comp.connect(ctx.destination);
		masterOut = comp;
	}

	const dryOut = ctx.createGain();
	dryOut.gain.value = 1;
	dryOut.connect(masterOut);

	let wetSend: GainNode | null = null;
	if (typeof ctx.createConvolver === 'function' && typeof ctx.createBuffer === 'function') {
		const ir = createSanctumImpulse(ctx);
		if (ir) {
			const send = ctx.createGain();
			send.gain.value = 1;
			const convolver = ctx.createConvolver();
			convolver.buffer = ir;
			const wetGain = ctx.createGain();
			wetGain.gain.value = 0.26;
			send.connect(convolver);
			convolver.connect(wetGain);
			wetGain.connect(masterOut);
			wetSend = send;
		}
	}

	let shaperOut: AudioNode = dryOut;
	if (typeof ctx.createWaveShaper === 'function') {
		const shaper = ctx.createWaveShaper();
		shaper.curve = createSaturationCurve(2.4);
		shaper.oversample = '2x';
		shaper.connect(dryOut);
		if (wetSend) {
			const shaperWet = ctx.createGain();
			shaperWet.gain.value = 0.2;
			shaper.connect(shaperWet);
			shaperWet.connect(wetSend);
		}
		shaperOut = shaper;
	}

	const { whiteNoise, pinkNoise } = createNoiseBuffers(ctx);
	const bus: BossAudioBus = { masterOut, dryOut, wetSend, shaperOut, whiteNoise, pinkNoise };
	busCache.set(ctx, bus);
	return bus;
}

function routeOutput(
	ctx: AudioContext,
	bus: BossAudioBus,
	source: AudioNode,
	destination: 'dry' | 'shaper',
	wetAmount: number
): GainNode | null {
	source.connect(destination === 'shaper' ? bus.shaperOut : bus.dryOut);
	if (wetAmount > 0 && bus.wetSend) {
		const sendGain = ctx.createGain();
		sendGain.gain.value = wetAmount;
		source.connect(sendGain);
		sendGain.connect(bus.wetSend);
		return sendGain;
	}
	return null;
}

function triggerTone(
	ctx: AudioContext,
	bus: BossAudioBus,
	opts: {
		type: OscillatorType;
		startFreq: number;
		endFreq?: number;
		startAt: number;
		durationSec: number;
		peakGain: number;
		attackSec?: number;
		filterFreq?: number;
		filterEndFreq?: number;
		filterType?: BiquadFilterType;
		filterQ?: number;
		wet?: number;
		drive?: boolean;
	}
): void {
	const osc = ctx.createOscillator();
	const gain = ctx.createGain();
	osc.type = opts.type;
	const f0 = Math.max(20, opts.startFreq);
	osc.frequency.setValueAtTime(f0, opts.startAt);
	if (opts.endFreq !== undefined && opts.endFreq !== opts.startFreq) {
		osc.frequency.exponentialRampToValueAtTime(
			Math.max(20, opts.endFreq),
			opts.startAt + opts.durationSec
		);
	}

	const attack = Math.min(opts.attackSec ?? 0.008, opts.durationSec * 0.35);
	gain.gain.setValueAtTime(0.0001, opts.startAt);
	gain.gain.linearRampToValueAtTime(Math.max(0.0002, opts.peakGain), opts.startAt + attack);
	gain.gain.exponentialRampToValueAtTime(0.0001, opts.startAt + opts.durationSec);

	let filter: BiquadFilterNode | null = null;
	if (opts.filterFreq !== undefined && typeof ctx.createBiquadFilter === 'function') {
		filter = ctx.createBiquadFilter();
		filter.type = opts.filterType ?? 'lowpass';
		filter.frequency.setValueAtTime(Math.max(30, opts.filterFreq), opts.startAt);
		if (opts.filterEndFreq !== undefined && opts.filterEndFreq !== opts.filterFreq) {
			filter.frequency.exponentialRampToValueAtTime(
				Math.max(30, opts.filterEndFreq),
				opts.startAt + opts.durationSec
			);
		}
		if (opts.filterQ !== undefined) filter.Q.value = opts.filterQ;
		osc.connect(filter);
		filter.connect(gain);
	} else {
		osc.connect(gain);
	}

	const wetNode = routeOutput(ctx, bus, gain, opts.drive ? 'shaper' : 'dry', opts.wet ?? 0.14);
	osc.onended = () => safeDisconnect(osc, filter, gain, wetNode);
	osc.start(opts.startAt);
	osc.stop(opts.startAt + opts.durationSec + 0.03);
}

function triggerKickPunch(
	ctx: AudioContext,
	bus: BossAudioBus,
	opts: {
		startAt: number;
		startHz: number;
		midHz: number;
		endHz: number;
		durationSec: number;
		gain: number;
		clickGain?: number;
		wet?: number;
	}
): void {
	const osc = ctx.createOscillator();
	const gain = ctx.createGain();
	osc.type = 'sine';
	osc.frequency.setValueAtTime(Math.max(24, opts.startHz), opts.startAt);
	osc.frequency.exponentialRampToValueAtTime(Math.max(22, opts.midHz), opts.startAt + 0.028);
	osc.frequency.exponentialRampToValueAtTime(
		Math.max(20, opts.endHz),
		opts.startAt + opts.durationSec
	);

	gain.gain.setValueAtTime(0.0001, opts.startAt);
	gain.gain.linearRampToValueAtTime(Math.max(0.0002, opts.gain), opts.startAt + 0.003);
	gain.gain.exponentialRampToValueAtTime(0.0001, opts.startAt + opts.durationSec);

	osc.connect(gain);
	const wetNode = routeOutput(ctx, bus, gain, 'shaper', opts.wet ?? 0.16);
	osc.onended = () => safeDisconnect(osc, gain, wetNode);
	osc.start(opts.startAt);
	osc.stop(opts.startAt + opts.durationSec + 0.03);

	if ((opts.clickGain ?? 0) > 0) {
		triggerFilteredNoise(ctx, bus, {
			noise: 'white',
			startAt: opts.startAt,
			durationSec: 0.014,
			filterType: 'highpass',
			startFreq: 2400,
			peakFreq: 3800,
			endFreq: 1800,
			q: 0.9,
			attackSec: 0.001,
			peakGain: opts.clickGain ?? 0.12,
			wet: 0.08,
			drive: true
		});
	}
}

function triggerFilteredNoise(
	ctx: AudioContext,
	bus: BossAudioBus,
	opts: {
		noise: 'pink' | 'white';
		startAt: number;
		durationSec: number;
		filterType: BiquadFilterType;
		startFreq: number;
		peakFreq?: number;
		endFreq: number;
		q?: number;
		attackSec?: number;
		peakGain: number;
		wet?: number;
		drive?: boolean;
	}
): void {
	const buffer = opts.noise === 'pink' ? bus.pinkNoise : bus.whiteNoise;
	if (!buffer || typeof ctx.createBiquadFilter !== 'function') return;

	const src = ctx.createBufferSource();
	src.buffer = buffer;
	const filter = ctx.createBiquadFilter();
	filter.type = opts.filterType;
	filter.Q.value = opts.q ?? 1.2;
	filter.frequency.setValueAtTime(Math.max(40, opts.startFreq), opts.startAt);
	if (opts.peakFreq !== undefined) {
		filter.frequency.exponentialRampToValueAtTime(
			Math.max(40, opts.peakFreq),
			opts.startAt + opts.durationSec * 0.35
		);
	}
	filter.frequency.exponentialRampToValueAtTime(
		Math.max(40, opts.endFreq),
		opts.startAt + opts.durationSec
	);

	const gain = ctx.createGain();
	const attack = Math.min(opts.attackSec ?? 0.008, opts.durationSec * 0.4);
	gain.gain.setValueAtTime(0.0001, opts.startAt);
	gain.gain.linearRampToValueAtTime(Math.max(0.0002, opts.peakGain), opts.startAt + attack);
	gain.gain.exponentialRampToValueAtTime(0.0001, opts.startAt + opts.durationSec);

	src.connect(filter);
	filter.connect(gain);
	const wetNode = routeOutput(ctx, bus, gain, opts.drive ? 'shaper' : 'dry', opts.wet ?? 0.24);
	src.onended = () => safeDisconnect(src, filter, gain, wetNode);

	const maxOffset = Math.max(0, buffer.duration - opts.durationSec - 0.05);
	const offset = maxOffset > 0 ? Math.random() * Math.min(1.0, maxOffset) : 0;
	src.start(opts.startAt, offset, opts.durationSec + 0.02);
}

function triggerMetallicRing(
	ctx: AudioContext,
	bus: BossAudioBus,
	opts: {
		startAt: number;
		baseFreq: number;
		durationSec: number;
		peakGain: number;
		wet?: number;
		brightness?: number;
		fmAmount?: number;
	}
): void {
	const brightness = opts.brightness ?? 1.0;
	const fmDepth = opts.fmAmount ?? opts.baseFreq * 1.1;

	// Short FM clang transient adds realistic struck-steel bite for the first ~18ms.
	const carrier = ctx.createOscillator();
	const mod = ctx.createOscillator();
	const modGain = ctx.createGain();
	const fmGain = ctx.createGain();
	carrier.type = 'triangle';
	mod.type = 'square';
	carrier.frequency.setValueAtTime(Math.max(80, opts.baseFreq * 1.37), opts.startAt);
	mod.frequency.setValueAtTime(Math.max(120, opts.baseFreq * 3.19), opts.startAt);
	modGain.gain.setValueAtTime(fmDepth, opts.startAt);
	modGain.gain.exponentialRampToValueAtTime(1, opts.startAt + 0.022);
	fmGain.gain.setValueAtTime(0.0001, opts.startAt);
	fmGain.gain.linearRampToValueAtTime(opts.peakGain * 0.65, opts.startAt + 0.002);
	fmGain.gain.exponentialRampToValueAtTime(0.0001, opts.startAt + Math.min(0.09, opts.durationSec));
	mod.connect(modGain);
	modGain.connect(carrier.frequency);
	carrier.connect(fmGain);
	const fmWet = routeOutput(ctx, bus, fmGain, 'dry', opts.wet ?? 0.34);
	carrier.onended = () => safeDisconnect(mod, modGain, carrier, fmGain, fmWet);
	mod.start(opts.startAt);
	carrier.start(opts.startAt);
	mod.stop(opts.startAt + 0.04);
	carrier.stop(opts.startAt + Math.min(0.11, opts.durationSec + 0.02));

	// Six inharmonic modal partials with faster damping on higher overtones.
	METALLIC_PARTIALS.forEach((ratio, idx) => {
		const osc = ctx.createOscillator();
		const g = ctx.createGain();
		osc.type = idx === 0 ? 'triangle' : 'sine';
		const freq = opts.baseFreq * ratio;
		osc.frequency.setValueAtTime(Math.max(60, freq), opts.startAt);
		const partialDur = opts.durationSec / (1 + idx * 0.34);
		const weight = (1 / (1 + idx * 0.52)) * (idx >= 3 ? brightness : 1);
		const peak = Math.max(0.0002, opts.peakGain * weight * 0.38);
		g.gain.setValueAtTime(0.0001, opts.startAt);
		g.gain.linearRampToValueAtTime(peak, opts.startAt + 0.002);
		g.gain.exponentialRampToValueAtTime(0.0001, opts.startAt + partialDur);
		osc.connect(g);
		const pWet = routeOutput(ctx, bus, g, 'dry', opts.wet ?? 0.38);
		osc.onended = () => safeDisconnect(osc, g, pWet);
		osc.start(opts.startAt);
		osc.stop(opts.startAt + partialDur + 0.03);
	});
}

function playSwordSlash(
	ctx: AudioContext,
	bus: BossAudioBus,
	t: number,
	v: number,
	heroId: BossBattleHeroId | undefined
): void {
	const j = jitter(0.035);
	if (heroId === 'ren') {
		// Twin shinobi blades: crisp staggered double flick slash.
		[0, 0.055].forEach((offset, idx) => {
			const s = t + offset;
			const p = idx === 0 ? 1 : 1.16;
			triggerFilteredNoise(ctx, bus, {
				noise: 'white',
				startAt: s,
				durationSec: 0.085,
				filterType: 'bandpass',
				startFreq: 1600 * p,
				peakFreq: 5400 * p,
				endFreq: 2100 * p,
				q: 2.1,
				attackSec: 0.006,
				peakGain: v * 0.34,
				wet: 0.22
			});
			triggerMetallicRing(ctx, bus, {
				startAt: s + 0.004,
				baseFreq: (idx === 0 ? 960 : 1140) * j,
				durationSec: 0.16,
				peakGain: v * 0.28,
				wet: 0.3
			});
		});
		triggerKickPunch(ctx, bus, {
			startAt: t + 0.05,
			startHz: 150,
			midHz: 72,
			endHz: 46,
			durationSec: 0.12,
			gain: v * 0.32,
			clickGain: v * 0.16
		});
		return;
	}

	if (heroId === 'kael') {
		// Arcane bow: taut string twang -> whistling arrow zip -> crystal piercing thud.
		triggerTone(ctx, bus, {
			type: 'triangle',
			startFreq: 240 * j,
			endFreq: 130 * j,
			startAt: t,
			durationSec: 0.11,
			peakGain: v * 0.24,
			filterFreq: 1400,
			wet: 0.14
		});
		triggerFilteredNoise(ctx, bus, {
			noise: 'pink',
			startAt: t + 0.006,
			durationSec: 0.075,
			filterType: 'bandpass',
			startFreq: 1900,
			peakFreq: 4200,
			endFreq: 2600,
			q: 3.0,
			attackSec: 0.01,
			peakGain: v * 0.28,
			wet: 0.24
		});
		triggerKickPunch(ctx, bus, {
			startAt: t + 0.036,
			startHz: 175,
			midHz: 76,
			endHz: 44,
			durationSec: 0.14,
			gain: v * 0.34,
			clickGain: v * 0.18
		});
		triggerMetallicRing(ctx, bus, {
			startAt: t + 0.038,
			baseFreq: 1320 * j,
			durationSec: 0.24,
			peakGain: v * 0.24,
			brightness: 1.25,
			wet: 0.4
		});
		return;
	}

	if (heroId === 'lyra') {
		// Starlight staff: airy astral whoosh + resonant bell burst + arcane punch.
		triggerFilteredNoise(ctx, bus, {
			noise: 'pink',
			startAt: t,
			durationSec: 0.19,
			filterType: 'bandpass',
			startFreq: 950,
			peakFreq: 3800,
			endFreq: 1800,
			q: 1.8,
			attackSec: 0.018,
			peakGain: v * 0.32,
			wet: 0.36
		});
		triggerKickPunch(ctx, bus, {
			startAt: t + 0.02,
			startHz: 160,
			midHz: 68,
			endHz: 42,
			durationSec: 0.18,
			gain: v * 0.34,
			clickGain: v * 0.12,
			wet: 0.25
		});
		[880, 1318.5, 1760].forEach((freq, idx) => {
			triggerTone(ctx, bus, {
				type: 'sine',
				startFreq: freq * j,
				endFreq: freq * j * 1.03,
				startAt: t + idx * 0.018,
				durationSec: 0.28,
				peakGain: v * 0.14,
				wet: 0.48
			});
		});
		return;
	}

	if (heroId === 'sora') {
		// Ember staff: roaring flame whoosh + warm saturated fire thump + ember crackle.
		triggerFilteredNoise(ctx, bus, {
			noise: 'pink',
			startAt: t,
			durationSec: 0.24,
			filterType: 'bandpass',
			startFreq: 420,
			peakFreq: 1650,
			endFreq: 520,
			q: 1.1,
			attackSec: 0.02,
			peakGain: v * 0.42,
			wet: 0.32,
			drive: true
		});
		triggerFilteredNoise(ctx, bus, {
			noise: 'white',
			startAt: t + 0.02,
			durationSec: 0.16,
			filterType: 'highpass',
			startFreq: 3400,
			endFreq: 2200,
			q: 1.2,
			attackSec: 0.008,
			peakGain: v * 0.16,
			wet: 0.2
		});
		triggerKickPunch(ctx, bus, {
			startAt: t + 0.01,
			startHz: 155,
			midHz: 66,
			endHz: 38,
			durationSec: 0.2,
			gain: v * 0.38,
			clickGain: v * 0.14,
			wet: 0.22
		});
		return;
	}

	// Aegis broadsword (default) / Freya golden halberd.
	const isHalberd = heroId === 'freya';
	triggerFilteredNoise(ctx, bus, {
		noise: 'pink',
		startAt: t,
		durationSec: 0.14,
		filterType: 'bandpass',
		startFreq: (isHalberd ? 980 : 1100) * j,
		peakFreq: (isHalberd ? 4600 : 4400) * j,
		endFreq: 1500,
		q: 1.9,
		attackSec: 0.01,
		peakGain: v * 0.38,
		wet: 0.26
	});
	triggerFilteredNoise(ctx, bus, {
		noise: 'white',
		startAt: t + 0.008,
		durationSec: 0.055,
		filterType: 'highpass',
		startFreq: 2800,
		endFreq: 1900,
		q: 0.8,
		attackSec: 0.002,
		peakGain: v * 0.24,
		wet: 0.18,
		drive: true
	});
	triggerMetallicRing(ctx, bus, {
		startAt: t + 0.006,
		baseFreq: (isHalberd ? 780 : 680) * j,
		durationSec: isHalberd ? 0.28 : 0.24,
		peakGain: v * 0.34,
		brightness: isHalberd ? 1.15 : 1.0,
		wet: 0.34
	});
	triggerKickPunch(ctx, bus, {
		startAt: t + 0.004,
		startHz: 165,
		midHz: 72,
		endHz: 44,
		durationSec: 0.16,
		gain: v * 0.38,
		clickGain: v * 0.18,
		wet: 0.16
	});
}

function playCritHit(
	ctx: AudioContext,
	bus: BossAudioBus,
	t: number,
	v: number,
	heroId: BossBattleHeroId | undefined
): void {
	const j = jitter(0.03);
	// Thunderous core impact shared across all crits.
	triggerKickPunch(ctx, bus, {
		startAt: t,
		startHz: 190,
		midHz: 58,
		endHz: 28,
		durationSec: 0.32,
		gain: v * 0.48,
		clickGain: v * 0.26,
		wet: 0.28
	});
	triggerFilteredNoise(ctx, bus, {
		noise: 'white',
		startAt: t,
		durationSec: 0.16,
		filterType: 'highpass',
		startFreq: 2200,
		peakFreq: 4800,
		endFreq: 1400,
		q: 1.0,
		attackSec: 0.002,
		peakGain: v * 0.3,
		wet: 0.34,
		drive: true
	});

	if (heroId === 'ren') {
		[0, 0.045, 0.09].forEach((offset, idx) => {
			triggerMetallicRing(ctx, bus, {
				startAt: t + offset,
				baseFreq: (960 + idx * 180) * j,
				durationSec: 0.24,
				peakGain: v * 0.34,
				brightness: 1.3,
				wet: 0.38
			});
		});
	} else if (heroId === 'kael') {
		// Sonic piercing crack + crystalline resonance.
		triggerFilteredNoise(ctx, bus, {
			noise: 'pink',
			startAt: t,
			durationSec: 0.18,
			filterType: 'bandpass',
			startFreq: 5200,
			endFreq: 900,
			q: 2.2,
			attackSec: 0.002,
			peakGain: v * 0.42,
			wet: 0.38,
			drive: true
		});
		triggerMetallicRing(ctx, bus, {
			startAt: t + 0.008,
			baseFreq: 1380 * j,
			durationSec: 0.38,
			peakGain: v * 0.34,
			brightness: 1.35,
			wet: 0.48
		});
	} else if (heroId === 'lyra' || heroId === 'sora') {
		// Arcane / solar detonation.
		triggerFilteredNoise(ctx, bus, {
			noise: 'pink',
			startAt: t,
			durationSec: 0.36,
			filterType: 'bandpass',
			startFreq: heroId === 'sora' ? 2100 : 3200,
			peakFreq: heroId === 'sora' ? 950 : 4800,
			endFreq: 380,
			q: 1.3,
			attackSec: 0.006,
			peakGain: v * 0.42,
			wet: 0.42,
			drive: true
		});
		triggerMetallicRing(ctx, bus, {
			startAt: t + 0.01,
			baseFreq: (heroId === 'sora' ? 660 : 988) * j,
			durationSec: 0.4,
			peakGain: v * 0.3,
			brightness: 1.25,
			wet: 0.46
		});
	} else {
		// Aegis / Freya blazing blade cleave.
		triggerFilteredNoise(ctx, bus, {
			noise: 'pink',
			startAt: t,
			durationSec: 0.22,
			filterType: 'bandpass',
			startFreq: 1300,
			peakFreq: 5000,
			endFreq: 1200,
			q: 1.7,
			attackSec: 0.004,
			peakGain: v * 0.4,
			wet: 0.34,
			drive: true
		});
		triggerMetallicRing(ctx, bus, {
			startAt: t + 0.004,
			baseFreq: (heroId === 'freya' ? 1040 : 920) * j,
			durationSec: 0.38,
			peakGain: v * 0.42,
			brightness: 1.25,
			wet: 0.44
		});
	}

	// Triumphant power-fifth shimmer ringing cleanly into the sanctum reverb.
	[
		{ freq: 1046.5, delay: 0.04, gain: 0.14 },
		{ freq: 1567.98, delay: 0.06, gain: 0.12 },
		{ freq: 2093.0, delay: 0.085, gain: 0.1 }
	].forEach(({ freq, delay, gain }) => {
		triggerTone(ctx, bus, {
			type: 'triangle',
			startFreq: freq,
			endFreq: freq * 1.005,
			startAt: t + delay,
			durationSec: 0.36,
			peakGain: v * gain,
			attackSec: 0.01,
			filterFreq: 5200,
			wet: 0.56
		});
	});
}

function playBossHurt(
	ctx: AudioContext,
	bus: BossAudioBus,
	t: number,
	v: number,
	stageId: BossBattleStageId | undefined
): void {
	const j = jitter(0.03);
	if (stageId === 'glacius') {
		// Crystalline frost fracture shimmer + crisp ice thud.
		triggerFilteredNoise(ctx, bus, {
			noise: 'white',
			startAt: t,
			durationSec: 0.2,
			filterType: 'bandpass',
			startFreq: 3400,
			endFreq: 1400,
			q: 2.2,
			attackSec: 0.004,
			peakGain: v * 0.24,
			wet: 0.38
		});
		triggerMetallicRing(ctx, bus, {
			startAt: t + 0.01,
			baseFreq: 1480 * j,
			durationSec: 0.26,
			peakGain: v * 0.24,
			brightness: 1.4,
			wet: 0.45
		});
		triggerKickPunch(ctx, bus, {
			startAt: t,
			startHz: 118,
			midHz: 62,
			endHz: 36,
			durationSec: 0.18,
			gain: v * 0.26,
			wet: 0.24
		});
		return;
	}

	if (stageId === 'malakor') {
		// Abyssal resonant void shudder.
		triggerTone(ctx, bus, {
			type: 'sawtooth',
			startFreq: 142 * j,
			endFreq: 58 * j,
			startAt: t,
			durationSec: 0.26,
			peakGain: v * 0.2,
			filterFreq: 520,
			filterEndFreq: 160,
			filterQ: 3.4,
			wet: 0.44,
			drive: true
		});
		triggerFilteredNoise(ctx, bus, {
			noise: 'pink',
			startAt: t + 0.01,
			durationSec: 0.22,
			filterType: 'bandpass',
			startFreq: 1200,
			endFreq: 280,
			q: 2.8,
			attackSec: 0.008,
			peakGain: v * 0.24,
			wet: 0.42
		});
		return;
	}

	// Cinderjaw obsidian armor groan & crumbling stone debris.
	triggerTone(ctx, bus, {
		type: 'sawtooth',
		startFreq: 128 * j,
		endFreq: 62 * j,
		startAt: t,
		durationSec: 0.22,
		peakGain: v * 0.22,
		filterFreq: 420,
		filterEndFreq: 140,
		filterQ: 2.2,
		wet: 0.3,
		drive: true
	});
	triggerFilteredNoise(ctx, bus, {
		noise: 'pink',
		startAt: t + 0.008,
		durationSec: 0.2,
		filterType: 'lowpass',
		startFreq: 980,
		endFreq: 220,
		q: 1.0,
		attackSec: 0.005,
		peakGain: v * 0.26,
		wet: 0.32
	});
}

function playBossSlam(
	ctx: AudioContext,
	bus: BossAudioBus,
	t: number,
	v: number,
	enraged: boolean,
	stageId: BossBattleStageId | undefined
): void {
	const j = jitter(0.025);
	triggerKickPunch(ctx, bus, {
		startAt: t,
		startHz: enraged ? 160 : 145,
		midHz: 52,
		endHz: enraged ? 22 : 26,
		durationSec: enraged ? 0.52 : 0.42,
		gain: v * (enraged ? 0.56 : 0.48),
		clickGain: v * 0.26,
		wet: 0.3
	});
	triggerFilteredNoise(ctx, bus, {
		noise: 'pink',
		startAt: t,
		durationSec: enraged ? 0.48 : 0.38,
		filterType: 'lowpass',
		startFreq: enraged ? 1600 : 1200,
		endFreq: 140,
		q: 1.1,
		attackSec: 0.003,
		peakGain: v * (enraged ? 0.46 : 0.38),
		wet: 0.38,
		drive: true
	});
	if (stageId === 'glacius') {
		triggerMetallicRing(ctx, bus, {
			startAt: t + 0.015,
			baseFreq: 980 * j,
			durationSec: 0.32,
			peakGain: v * 0.26,
			brightness: 1.35,
			wet: 0.46
		});
	} else if (stageId === 'malakor') {
		triggerTone(ctx, bus, {
			type: 'sawtooth',
			startFreq: 110 * j,
			endFreq: 38 * j,
			startAt: t,
			durationSec: 0.42,
			peakGain: v * 0.2,
			filterFreq: 680,
			filterEndFreq: 120,
			filterQ: 4.0,
			wet: 0.48,
			drive: true
		});
	}
	if (enraged) {
		// Secondary shockwave boom + metallic hammer ring.
		triggerKickPunch(ctx, bus, {
			startAt: t + 0.095,
			startHz: 110,
			midHz: 46,
			endHz: 24,
			durationSec: 0.44,
			gain: v * 0.4,
			wet: 0.36
		});
		triggerMetallicRing(ctx, bus, {
			startAt: t + 0.008,
			baseFreq: 360 * j,
			durationSec: 0.46,
			peakGain: v * 0.3,
			brightness: 0.95,
			wet: 0.45
		});
	}
}

export function scheduleBossBattleSfx(
	ctx: AudioContext,
	name: BossBattleSfxName,
	volume: number,
	options?: BossBattleSfxOptions
): void {
	const v = Math.min(1, Math.max(0, volume));
	if (v <= 0) return;

	const bus = getBus(ctx);
	const t = (ctx.currentTime || 0) + Math.max(0, options?.delaySec ?? 0);
	const heroId = options?.heroId;
	const stageId = options?.stageId;
	const j = jitter(0.03);

	switch (name) {
		case 'correct':
			triggerTone(ctx, bus, {
				type: 'triangle',
				startFreq: 523.25,
				startAt: t,
				durationSec: 0.14,
				peakGain: v * 0.22,
				filterFreq: 3600,
				wet: 0.28
			});
			triggerTone(ctx, bus, {
				type: 'triangle',
				startFreq: 659.25,
				startAt: t + 0.075,
				durationSec: 0.16,
				peakGain: v * 0.22,
				filterFreq: 3800,
				wet: 0.32
			});
			triggerTone(ctx, bus, {
				type: 'sine',
				startFreq: 783.99,
				startAt: t + 0.15,
				durationSec: 0.28,
				peakGain: v * 0.24,
				wet: 0.42
			});
			break;
		case 'wrong':
			triggerTone(ctx, bus, {
				type: 'sawtooth',
				startFreq: 196,
				endFreq: 146.83,
				startAt: t,
				durationSec: 0.22,
				peakGain: v * 0.16,
				filterFreq: 680,
				filterEndFreq: 260,
				wet: 0.22,
				drive: true
			});
			triggerTone(ctx, bus, {
				type: 'triangle',
				startFreq: 130.81,
				endFreq: 98,
				startAt: t + 0.09,
				durationSec: 0.28,
				peakGain: v * 0.2,
				filterFreq: 520,
				wet: 0.28
			});
			break;
		case 'timerWarn':
			triggerTone(ctx, bus, {
				type: 'triangle',
				startFreq: 880,
				startAt: t,
				durationSec: 0.075,
				peakGain: v * 0.14,
				filterFreq: 3000,
				wet: 0.18
			});
			break;
		case 'dashWhoosh': {
			const fastHigh = heroId === 'ren';
			const airyMagic = heroId === 'lyra' || heroId === 'sora';
			triggerFilteredNoise(ctx, bus, {
				noise: 'pink',
				startAt: t,
				durationSec: fastHigh ? 0.12 : 0.18,
				filterType: 'bandpass',
				startFreq: fastHigh ? 620 : airyMagic ? 520 : 340,
				peakFreq: fastHigh ? 3200 : airyMagic ? 2600 : 1850,
				endFreq: fastHigh ? 1100 : 480,
				q: airyMagic ? 1.8 : 1.15,
				attackSec: 0.02,
				peakGain: v * 0.3,
				wet: airyMagic ? 0.34 : 0.22
			});
			triggerFilteredNoise(ctx, bus, {
				noise: 'white',
				startAt: t + 0.015,
				durationSec: fastHigh ? 0.1 : 0.14,
				filterType: 'highpass',
				startFreq: fastHigh ? 3200 : 2400,
				endFreq: 1600,
				q: 0.9,
				attackSec: 0.015,
				peakGain: v * 0.11,
				wet: 0.2
			});
			break;
		}
		case 'leapCharge':
			triggerFilteredNoise(ctx, bus, {
				noise: 'pink',
				startAt: t,
				durationSec: 0.26,
				filterType: 'bandpass',
				startFreq: 360,
				peakFreq: 2100,
				endFreq: 3400,
				q: 1.5,
				attackSec: 0.04,
				peakGain: v * 0.28,
				wet: 0.3
			});
			triggerTone(ctx, bus, {
				type: 'triangle',
				startFreq: 329.63 * j,
				endFreq: 987.77 * j,
				startAt: t + 0.02,
				durationSec: 0.28,
				peakGain: v * 0.14,
				attackSec: 0.04,
				filterFreq: 3200,
				wet: 0.44
			});
			triggerTone(ctx, bus, {
				type: 'sine',
				startFreq: 493.88 * j,
				endFreq: 1479.98 * j,
				startAt: t + 0.05,
				durationSec: 0.26,
				peakGain: v * 0.12,
				attackSec: 0.04,
				wet: 0.48
			});
			break;
		case 'swordSlash':
			playSwordSlash(ctx, bus, t, v, heroId);
			break;
		case 'critHit':
			playCritHit(ctx, bus, t, v, heroId);
			break;
		case 'glancingHit':
			// High metallic armor deflection *TING-CLANK!* with no heavy sub-bass.
			triggerMetallicRing(ctx, bus, {
				startAt: t,
				baseFreq: 1180 * j,
				durationSec: 0.26,
				peakGain: v * 0.34,
				brightness: 1.35,
				fmAmount: 1900,
				wet: 0.38
			});
			triggerFilteredNoise(ctx, bus, {
				noise: 'white',
				startAt: t + 0.008,
				durationSec: 0.08,
				filterType: 'highpass',
				startFreq: 3600,
				endFreq: 2400,
				q: 1.1,
				attackSec: 0.002,
				peakGain: v * 0.2,
				wet: 0.24
			});
			break;
		case 'shieldWard':
			// Warm low barrier hum + lush D major guardian chord ringing into reverb.
			triggerTone(ctx, bus, {
				type: 'sine',
				startFreq: 146.83,
				endFreq: 146.83,
				startAt: t,
				durationSec: 0.46,
				peakGain: v * 0.18,
				attackSec: 0.04,
				wet: 0.35
			});
			[587.33, 880, 1174.66, 1479.98].forEach((freq, idx) => {
				triggerTone(ctx, bus, {
					type: idx % 2 === 0 ? 'triangle' : 'sine',
					startFreq: freq,
					startAt: t + idx * 0.032,
					durationSec: 0.44,
					peakGain: v * 0.11,
					attackSec: 0.02,
					filterFreq: 4800,
					wet: 0.56
				});
			});
			triggerFilteredNoise(ctx, bus, {
				noise: 'pink',
				startAt: t,
				durationSec: 0.26,
				filterType: 'bandpass',
				startFreq: 1800,
				peakFreq: 4200,
				endFreq: 2400,
				q: 2.2,
				attackSec: 0.04,
				peakGain: v * 0.14,
				wet: 0.42
			});
			break;
		case 'arcaneCast':
			triggerFilteredNoise(ctx, bus, {
				noise: 'pink',
				startAt: t,
				durationSec: 0.26,
				filterType: 'bandpass',
				startFreq: 900,
				peakFreq: 4400,
				endFreq: 2200,
				q: 2.0,
				attackSec: 0.025,
				peakGain: v * 0.26,
				wet: 0.44
			});
			triggerTone(ctx, bus, {
				type: 'sine',
				startFreq: 523.25 * j,
				endFreq: 1174.66 * j,
				startAt: t,
				durationSec: 0.26,
				peakGain: v * 0.16,
				attackSec: 0.02,
				wet: 0.5
			});
			triggerTone(ctx, bus, {
				type: 'triangle',
				startFreq: 783.99 * j,
				endFreq: 1567.98 * j,
				startAt: t + 0.04,
				durationSec: 0.28,
				peakGain: v * 0.12,
				attackSec: 0.02,
				filterFreq: 4800,
				wet: 0.52
			});
			break;
		case 'arcaneHit':
			triggerKickPunch(ctx, bus, {
				startAt: t,
				startHz: 170,
				midHz: 70,
				endHz: 40,
				durationSec: 0.18,
				gain: v * 0.34,
				clickGain: v * 0.14,
				wet: 0.26
			});
			triggerMetallicRing(ctx, bus, {
				startAt: t + 0.004,
				baseFreq: (heroId === 'sora' ? 760 : 1080) * j,
				durationSec: 0.28,
				peakGain: v * 0.28,
				brightness: 1.25,
				wet: 0.44
			});
			triggerFilteredNoise(ctx, bus, {
				noise: 'white',
				startAt: t,
				durationSec: 0.12,
				filterType: 'bandpass',
				startFreq: 3800,
				endFreq: 1400,
				q: 1.8,
				attackSec: 0.004,
				peakGain: v * 0.22,
				wet: 0.34
			});
			break;
		case 'wardBlock':
			// Absorbed thud + glassy modal gong + sparkling barrier shatter cascade.
			triggerKickPunch(ctx, bus, {
				startAt: t,
				startHz: 135,
				midHz: 66,
				endHz: 42,
				durationSec: 0.2,
				gain: v * 0.34,
				wet: 0.28
			});
			triggerMetallicRing(ctx, bus, {
				startAt: t + 0.004,
				baseFreq: 880 * j,
				durationSec: 0.44,
				peakGain: v * 0.38,
				brightness: 1.3,
				fmAmount: 1400,
				wet: 0.56
			});
			[1318.5, 1760, 2349.32].forEach((freq, idx) => {
				triggerTone(ctx, bus, {
					type: 'sine',
					startFreq: freq * j,
					endFreq: freq * j * 0.985,
					startAt: t + 0.03 + idx * 0.035,
					durationSec: 0.26,
					peakGain: v * 0.1,
					wet: 0.58
				});
			});
			break;
		case 'bossHurt':
			playBossHurt(ctx, bus, t, v, stageId);
			break;
		case 'bossCharge':
			[0, 0.185].forEach((offset, idx) => {
				triggerKickPunch(ctx, bus, {
					startAt: t + offset,
					startHz: idx === 0 ? 115 : 128,
					midHz: 46,
					endHz: 26,
					durationSec: 0.24,
					gain: v * (idx === 0 ? 0.34 : 0.42),
					clickGain: v * 0.1,
					wet: 0.26
				});
				triggerFilteredNoise(ctx, bus, {
					noise: 'pink',
					startAt: t + offset + 0.01,
					durationSec: 0.16,
					filterType: 'lowpass',
					startFreq: 560,
					endFreq: 140,
					q: 1.0,
					attackSec: 0.008,
					peakGain: v * (idx === 0 ? 0.2 : 0.26),
					wet: 0.28
				});
			});
			break;
		case 'bossSlam':
			playBossSlam(ctx, bus, t, v, false, stageId);
			break;
		case 'bossEnrageSlam':
			playBossSlam(ctx, bus, t, v, true, stageId);
			break;
		case 'meteorFall':
			// Short 55ms diving whistle -> punchy elemental crater detonation.
			triggerTone(ctx, bus, {
				type: 'sine',
				startFreq: (stageId === 'glacius' ? 1480 : 1080) * j,
				endFreq: 210 * j,
				startAt: t,
				durationSec: 0.075,
				peakGain: v * 0.16,
				attackSec: 0.006,
				wet: 0.28
			});
			triggerKickPunch(ctx, bus, {
				startAt: t + 0.05,
				startHz: 155,
				midHz: 54,
				endHz: 28,
				durationSec: 0.28,
				gain: v * 0.42,
				clickGain: v * 0.2,
				wet: 0.28
			});
			triggerFilteredNoise(ctx, bus, {
				noise: stageId === 'glacius' ? 'white' : 'pink',
				startAt: t + 0.05,
				durationSec: 0.26,
				filterType: stageId === 'glacius' ? 'bandpass' : 'lowpass',
				startFreq: stageId === 'glacius' ? 3200 : stageId === 'malakor' ? 920 : 1350,
				endFreq: stageId === 'glacius' ? 900 : 160,
				q: stageId === 'glacius' ? 2.0 : 1.1,
				attackSec: 0.004,
				peakGain: v * 0.36,
				wet: 0.38,
				drive: true
			});
			if (stageId === 'glacius') {
				triggerMetallicRing(ctx, bus, {
					startAt: t + 0.055,
					baseFreq: 1620 * j,
					durationSec: 0.22,
					peakGain: v * 0.24,
					brightness: 1.4,
					wet: 0.45
				});
			}
			break;
		case 'bossBeam': {
			// 200ms rising charge-up -> 560ms crackling high-energy beam roar.
			const baseCharge = stageId === 'glacius' ? 280 : stageId === 'malakor' ? 165 : 210;
			triggerTone(ctx, bus, {
				type: 'sawtooth',
				startFreq: baseCharge,
				endFreq: baseCharge * 2.1,
				startAt: t,
				durationSec: 0.21,
				peakGain: v * 0.16,
				attackSec: 0.05,
				filterFreq: 600,
				filterEndFreq: 2800,
				filterQ: 2.8,
				wet: 0.34,
				drive: true
			});
			triggerTone(ctx, bus, {
				type: 'sine',
				startFreq: baseCharge * 1.5,
				endFreq: baseCharge * 3.0,
				startAt: t + 0.02,
				durationSec: 0.19,
				peakGain: v * 0.12,
				attackSec: 0.04,
				wet: 0.4
			});
			// Beam discharge core.
			const b = t + 0.2;
			triggerKickPunch(ctx, bus, {
				startAt: b,
				startHz: 150,
				midHz: 56,
				endHz: 32,
				durationSec: 0.26,
				gain: v * 0.42,
				clickGain: v * 0.22,
				wet: 0.3
			});
			triggerFilteredNoise(ctx, bus, {
				noise: 'pink',
				startAt: b,
				durationSec: 0.56,
				filterType: 'bandpass',
				startFreq: stageId === 'glacius' ? 2600 : 1850,
				peakFreq: stageId === 'glacius' ? 3800 : 2800,
				endFreq: 540,
				q: 2.0,
				attackSec: 0.012,
				peakGain: v * 0.38,
				wet: 0.42,
				drive: true
			});
			triggerTone(ctx, bus, {
				type: 'sawtooth',
				startFreq: stageId === 'malakor' ? 82 : 110,
				endFreq: stageId === 'malakor' ? 58 : 74,
				startAt: b,
				durationSec: 0.56,
				peakGain: v * 0.22,
				attackSec: 0.012,
				filterFreq: 720,
				filterEndFreq: 210,
				filterQ: 2.6,
				wet: 0.38,
				drive: true
			});
			triggerTone(ctx, bus, {
				type: 'triangle',
				startFreq: stageId === 'glacius' ? 660 : 440,
				endFreq: stageId === 'glacius' ? 330 : 220,
				startAt: b,
				durationSec: 0.5,
				peakGain: v * 0.14,
				attackSec: 0.01,
				filterFreq: 2400,
				wet: 0.44
			});
			break;
		}
		case 'stageClear':
			[440, 554.37, 659.25, 880].forEach((freq, idx) => {
				triggerTone(ctx, bus, {
					type: idx === 3 ? 'sine' : 'triangle',
					startFreq: freq,
					startAt: t + idx * 0.1,
					durationSec: idx === 3 ? 0.52 : 0.22,
					peakGain: v * (idx === 3 ? 0.24 : 0.19),
					filterFreq: 4200,
					wet: 0.48
				});
			});
			break;
		case 'bossEnrage':
			triggerKickPunch(ctx, bus, {
				startAt: t,
				startHz: 140,
				midHz: 50,
				endHz: 26,
				durationSec: 0.42,
				gain: v * 0.42,
				wet: 0.34
			});
			triggerTone(ctx, bus, {
				type: 'sawtooth',
				startFreq: 110,
				endFreq: 220,
				startAt: t,
				durationSec: 0.38,
				peakGain: v * 0.22,
				attackSec: 0.04,
				filterFreq: 520,
				filterEndFreq: 1850,
				filterQ: 2.6,
				wet: 0.44,
				drive: true
			});
			triggerFilteredNoise(ctx, bus, {
				noise: 'pink',
				startAt: t + 0.04,
				durationSec: 0.44,
				filterType: 'bandpass',
				startFreq: 600,
				peakFreq: 2200,
				endFreq: 420,
				q: 1.5,
				attackSec: 0.03,
				peakGain: v * 0.32,
				wet: 0.44,
				drive: true
			});
			break;
		case 'bossDefeat':
			triggerKickPunch(ctx, bus, {
				startAt: t,
				startHz: 165,
				midHz: 48,
				endHz: 22,
				durationSec: 0.56,
				gain: v * 0.46,
				clickGain: v * 0.22,
				wet: 0.36
			});
			triggerFilteredNoise(ctx, bus, {
				noise: 'pink',
				startAt: t,
				durationSec: 0.52,
				filterType: 'lowpass',
				startFreq: 1400,
				endFreq: 140,
				attackSec: 0.008,
				peakGain: v * 0.34,
				wet: 0.44,
				drive: true
			});
			[523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
				triggerTone(ctx, bus, {
					type: idx === 3 ? 'sine' : 'triangle',
					startFreq: freq,
					startAt: t + 0.14 + idx * 0.13,
					durationSec: idx === 3 ? 0.65 : 0.24,
					peakGain: v * (idx === 3 ? 0.24 : 0.19),
					filterFreq: 4600,
					wet: 0.52
				});
			});
			break;
		case 'partyDefeat':
			[
				{ s: 261.63, e: 246.94, d: 0.28, at: 0 },
				{ s: 220, e: 196, d: 0.28, at: 0.22 },
				{ s: 164.81, e: 98, d: 0.58, at: 0.44 }
			].forEach(({ s, e, d, at }) => {
				triggerTone(ctx, bus, {
					type: 'sawtooth',
					startFreq: s,
					endFreq: e,
					startAt: t + at,
					durationSec: d,
					peakGain: v * 0.16,
					attackSec: 0.02,
					filterFreq: 760,
					filterEndFreq: 240,
					wet: 0.44,
					drive: true
				});
			});
			break;
	}
}
