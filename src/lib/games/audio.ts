import { browser } from '$app/environment';

export type GameSfxName =
	| 'tile'
	| 'correct'
	| 'wrong'
	| 'tick'
	| 'reward'
	| 'bomb'
	| 'swap'
	| 'timerWarn'
	| 'victory'
	| 'splash'
	| 'kick'
	| 'swish'
	| 'hop'
	| 'posterFlip'
	| 'mineBlast';

export type AudioSettings = {
	muted: boolean;
	volume: number;
};

const STORAGE_KEY = 'hwis:games-audio';

let audioCtx: AudioContext | null = null;
let settings: AudioSettings = loadAudioSettings();

export function loadAudioSettings(): AudioSettings {
	if (!browser) return { muted: false, volume: 0.7 };
	try {
		const raw = localStorage.getItem(STORAGE_KEY);
		if (!raw) return { muted: false, volume: 0.7 };
		const parsed = JSON.parse(raw) as Partial<AudioSettings>;
		return {
			muted: Boolean(parsed.muted),
			volume:
				typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)
					? Math.min(1, Math.max(0, parsed.volume))
					: 0.7
		};
	} catch {
		return { muted: false, volume: 0.7 };
	}
}

export function saveAudioSettings(next: AudioSettings): void {
	settings = next;
	if (!browser) return;
	try {
		localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
	} catch {
		// Ignore storage quota / private mode failures.
	}
}

function getContext(): AudioContext | null {
	if (!browser || settings.muted || settings.volume <= 0) return null;
	try {
		if (!audioCtx) {
			const Ctor =
				window.AudioContext ??
				(window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
			if (!Ctor) return null;
			audioCtx = new Ctor();
		}
		if (audioCtx.state === 'suspended') {
			void audioCtx.resume();
		}
		return audioCtx;
	} catch {
		return null;
	}
}

function tone(
	ctx: AudioContext,
	freq: number,
	startOffset: number,
	duration: number,
	type: OscillatorType = 'triangle',
	gainScale = 0.2,
	endFreq?: number
) {
	const osc = ctx.createOscillator();
	const gain = ctx.createGain();
	const t0 = ctx.currentTime + startOffset;
	osc.type = type;
	osc.frequency.setValueAtTime(freq, t0);
	if (endFreq !== undefined) {
		osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + duration);
	}
	const peak = Math.max(0.001, gainScale * settings.volume);
	gain.gain.setValueAtTime(peak, t0);
	gain.gain.exponentialRampToValueAtTime(0.001, t0 + duration);
	osc.connect(gain);
	gain.connect(ctx.destination);
	osc.start(t0);
	osc.stop(t0 + duration + 0.02);
}

/**
 * Zero-asset Web Audio API arcade SFX synthesizer for Brawl Arena.
 */
export function playSfx(name: GameSfxName): void {
	const ctx = getContext();
	if (!ctx) return;

	switch (name) {
		case 'tile':
			tone(ctx, 520, 0, 0.07, 'square', 0.14, 780);
			break;
		case 'correct':
			tone(ctx, 523, 0, 0.1, 'triangle', 0.22);
			tone(ctx, 659, 0.09, 0.1, 'triangle', 0.22);
			tone(ctx, 784, 0.18, 0.22, 'triangle', 0.24);
			break;
		case 'wrong':
			tone(ctx, 210, 0, 0.16, 'sawtooth', 0.16, 150);
			tone(ctx, 155, 0.14, 0.22, 'sawtooth', 0.16, 110);
			break;
		case 'tick':
			tone(ctx, 880, 0, 0.03, 'square', 0.08);
			break;
		case 'reward':
			tone(ctx, 587, 0, 0.09, 'triangle', 0.2);
			tone(ctx, 880, 0.08, 0.1, 'triangle', 0.22);
			tone(ctx, 1175, 0.17, 0.26, 'triangle', 0.24);
			break;
		case 'bomb':
		case 'mineBlast':
			tone(ctx, 160, 0, 0.28, 'sawtooth', 0.26, 38);
			tone(ctx, 90, 0.05, 0.34, 'square', 0.18, 28);
			break;
		case 'swap':
			tone(ctx, 320, 0, 0.14, 'sine', 0.2, 760);
			tone(ctx, 760, 0.13, 0.14, 'sine', 0.2, 320);
			break;
		case 'timerWarn':
			tone(ctx, 660, 0, 0.09, 'square', 0.12);
			tone(ctx, 660, 0.13, 0.09, 'square', 0.12);
			break;
		case 'victory':
			tone(ctx, 523, 0, 0.14, 'triangle', 0.22);
			tone(ctx, 659, 0.12, 0.14, 'triangle', 0.22);
			tone(ctx, 784, 0.24, 0.14, 'triangle', 0.22);
			tone(ctx, 1046, 0.38, 0.42, 'triangle', 0.26);
			break;
		case 'splash':
			tone(ctx, 420, 0, 0.18, 'sine', 0.16, 170);
			break;
		case 'kick':
			tone(ctx, 180, 0, 0.11, 'triangle', 0.24, 55);
			break;
		case 'swish':
			tone(ctx, 900, 0, 0.18, 'sine', 0.14, 280);
			break;
		case 'hop':
			tone(ctx, 290, 0, 0.09, 'sine', 0.18, 520);
			break;
		case 'posterFlip':
			tone(ctx, 460, 0, 0.06, 'triangle', 0.14, 620);
			break;
	}
}
