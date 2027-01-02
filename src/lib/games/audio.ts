import { browser } from '$app/environment';
import { BRAWL_ASSETS, type BrawlSfxName } from '$lib/games/brawl-assets';
import { ROAD_RUNNER_ASSETS, type RoadRunnerSfxName } from '$lib/games/road-runner-assets';

export type GameSfxName = BrawlSfxName;

export type AudioSettings = {
	muted: boolean;
	volume: number;
};

export type AudioClipOptions = {
	loop?: boolean;
	volumeScale?: number;
};

type ActiveAudioEntry = {
	name: GameSfxName;
	audio: HTMLAudioElement;
	cleanup: () => void;
};

type ActiveAudioClipEntry = {
	key: string;
	audio: HTMLAudioElement;
	volumeScale: number;
	cleanup: () => void;
};

type WebAudioMeta = { kind: 'brawl'; name: GameSfxName } | { kind: 'clip'; key: string };

type ActiveWebAudioEntry = WebAudioMeta & {
	volumeScale: number;
	gainNode: GainNode | null;
	source: AudioBufferSourceNode | null;
	cancelled: boolean;
};

type ActiveBgmEntry = {
	url: string;
	audio: HTMLAudioElement;
};

const STORAGE_KEY = 'hwis:games-audio';
const BGM_VOLUME_SCALE = 0.32;
const ROAD_RUNNER_CLIP_KEY_PREFIX = 'road-runner:';
const MAX_PRELOAD_CONCURRENCY = 4;
const STALE_SFX_MS = 1500;

const preloadedAudios = new Map<string, HTMLAudioElement>();
const activeHtmlElements = new Set<HTMLAudioElement>();
const activeAudios = new Set<ActiveAudioEntry>();
const activeClips = new Set<ActiveAudioClipEntry>();
const activeWebAudios = new Set<ActiveWebAudioEntry>();
const decodedBuffers = new Map<string, AudioBuffer>();
const bufferLoads = new Map<string, Promise<AudioBuffer | null>>();
const failedBufferUrls = new Set<string>();
const preloadQueue: string[] = [];
const queuedPreloadUrls = new Set<string>();
let activePreloadCount = 0;
let audioCtx: AudioContext | null = null;
let gestureUnlockRegistered = false;
let activeBgm: ActiveBgmEntry | null = null;
let settings: AudioSettings = loadAudioSettings();

function normalizeSettings(next: Partial<AudioSettings>): AudioSettings {
	return {
		muted: Boolean(next.muted),
		volume:
			typeof next.volume === 'number' && Number.isFinite(next.volume)
				? Math.min(1, Math.max(0, next.volume))
				: 0.7
	};
}

function clampVolume(volume: number): number {
	return Math.min(1, Math.max(0, volume));
}

function normalizeVolumeScale(scale: number | undefined): number {
	return typeof scale === 'number' && Number.isFinite(scale) ? Math.max(0, scale) : 1;
}

function getAudioContextConstructor(): typeof AudioContext | null {
	if (!browser || typeof globalThis === 'undefined') return null;
	if (typeof globalThis.AudioContext === 'function') return globalThis.AudioContext;
	const withWebkit = globalThis as typeof globalThis & {
		webkitAudioContext?: typeof AudioContext;
	};
	return typeof withWebkit.webkitAudioContext === 'function' ? withWebkit.webkitAudioContext : null;
}

function unlockAudioContext(): void {
	if (!audioCtx || audioCtx.state !== 'suspended' || settings.muted || settings.volume <= 0) {
		return;
	}
	void Promise.resolve(audioCtx.resume()).catch(() => {
		// Ignore resume rejections outside a valid user gesture.
	});
}

function registerGestureUnlock(): void {
	if (!browser || gestureUnlockRegistered || typeof window === 'undefined') return;
	gestureUnlockRegistered = true;
	const opts: AddEventListenerOptions = { capture: true, passive: true };
	window.addEventListener('pointerdown', unlockAudioContext, opts);
	window.addEventListener('keydown', unlockAudioContext, opts);
	window.addEventListener('touchstart', unlockAudioContext, opts);
}

function getAudioContext(): AudioContext | null {
	const Ctor = getAudioContextConstructor();
	if (!Ctor) return null;
	if (!audioCtx) {
		try {
			audioCtx = new Ctor();
		} catch {
			return null;
		}
	}
	registerGestureUnlock();
	return audioCtx;
}

function loadAudioBuffer(url: string, ctx: AudioContext): Promise<AudioBuffer | null> {
	const cached = decodedBuffers.get(url);
	if (cached) return Promise.resolve(cached);
	if (failedBufferUrls.has(url)) return Promise.resolve(null);
	const existing = bufferLoads.get(url);
	if (existing) return existing;

	const promise = (async (): Promise<AudioBuffer | null> => {
		try {
			const res = await fetch(url, { credentials: 'same-origin' });
			if (!res.ok) {
				bufferLoads.delete(url);
				return null;
			}
			const arrayBuffer = await res.arrayBuffer();
			try {
				const decoded = await ctx.decodeAudioData(arrayBuffer);
				decodedBuffers.set(url, decoded);
				bufferLoads.delete(url);
				return decoded;
			} catch {
				failedBufferUrls.add(url);
				bufferLoads.delete(url);
				return null;
			}
		} catch {
			bufferLoads.delete(url);
			return null;
		}
	})();

	bufferLoads.set(url, promise);
	return promise;
}

function pumpPreloadQueue(): void {
	const ctx = getAudioContext();
	if (!ctx || typeof fetch !== 'function') {
		preloadQueue.length = 0;
		queuedPreloadUrls.clear();
		return;
	}
	while (activePreloadCount < MAX_PRELOAD_CONCURRENCY && preloadQueue.length > 0) {
		const url = preloadQueue.shift();
		if (!url) continue;
		queuedPreloadUrls.delete(url);
		if (decodedBuffers.has(url) || failedBufferUrls.has(url) || bufferLoads.has(url)) {
			continue;
		}
		activePreloadCount += 1;
		void loadAudioBuffer(url, ctx).finally(() => {
			activePreloadCount -= 1;
			pumpPreloadQueue();
		});
	}
}

function stopWebAudioEntry(entry: ActiveWebAudioEntry): void {
	entry.cancelled = true;
	activeWebAudios.delete(entry);
	if (entry.source) {
		entry.source.onended = null;
		try {
			entry.source.stop();
		} catch {
			// Ignore already-stopped source nodes.
		}
		try {
			entry.source.disconnect();
		} catch {
			// Ignore node disconnect failures.
		}
		entry.source = null;
	}
	if (entry.gainNode) {
		try {
			entry.gainNode.disconnect();
		} catch {
			// Ignore node disconnect failures.
		}
		entry.gainNode = null;
	}
}

function startWebAudioBuffer(
	ctx: AudioContext,
	entry: ActiveWebAudioEntry,
	buffer: AudioBuffer,
	loop: boolean
): void {
	const source = ctx.createBufferSource();
	const gainNode = ctx.createGain();
	source.buffer = buffer;
	source.loop = loop;
	gainNode.gain.value = clampVolume(settings.volume * entry.volumeScale);
	source.connect(gainNode);
	gainNode.connect(ctx.destination);
	entry.source = source;
	entry.gainNode = gainNode;
	source.onended = () => {
		if (entry.source !== source) return;
		stopWebAudioEntry(entry);
	};
	source.start(0);
}

function stopHtmlEntry(entry: ActiveAudioEntry): void {
	entry.cleanup();
	try {
		entry.audio.pause();
		entry.audio.currentTime = 0;
	} catch {
		// Ignore media element reset failures.
	}
}

function stopClipEntry(entry: ActiveAudioClipEntry): void {
	entry.cleanup();
	try {
		entry.audio.pause();
		entry.audio.currentTime = 0;
	} catch {
		// Ignore media element reset failures.
	}
}

function acquireHtmlAudio(url: string): HTMLAudioElement {
	const preloaded = preloadedAudios.get(url);
	if (preloaded && !activeHtmlElements.has(preloaded)) {
		try {
			preloaded.currentTime = 0;
		} catch {
			// Ignore reset failures on unloaded media elements.
		}
		return preloaded;
	}
	return new Audio(url);
}

function playHtmlAudioFallback(
	meta: WebAudioMeta,
	url: string,
	loop: boolean,
	volumeScale: number
): void {
	if (!browser || settings.muted || settings.volume <= 0 || typeof Audio === 'undefined') return;

	try {
		const audio = acquireHtmlAudio(url);
		audio.loop = loop;
		audio.volume = clampVolume(settings.volume * volumeScale);
		if (meta.kind === 'brawl') {
			const entry: ActiveAudioEntry = {
				name: meta.name,
				audio,
				cleanup: () => {}
			};
			const cleanup = () => {
				activeAudios.delete(entry);
				activeHtmlElements.delete(audio);
				audio.removeEventListener?.('ended', cleanup);
				audio.removeEventListener?.('error', cleanup);
				audio.removeEventListener?.('pause', cleanup);
			};
			entry.cleanup = cleanup;
			audio.addEventListener?.('ended', cleanup, { once: true });
			audio.addEventListener?.('error', cleanup, { once: true });
			audio.addEventListener?.('pause', cleanup, { once: true });
			activeAudios.add(entry);
			activeHtmlElements.add(audio);
			void Promise.resolve(audio.play()).catch(() => {
				cleanup();
			});
		} else {
			const entry: ActiveAudioClipEntry = {
				key: meta.key,
				audio,
				volumeScale,
				cleanup: () => {}
			};
			const cleanup = () => {
				activeClips.delete(entry);
				activeHtmlElements.delete(audio);
				audio.removeEventListener?.('ended', cleanup);
				audio.removeEventListener?.('error', cleanup);
				audio.removeEventListener?.('pause', cleanup);
			};
			entry.cleanup = cleanup;
			audio.addEventListener?.('ended', cleanup, { once: true });
			audio.addEventListener?.('error', cleanup, { once: true });
			audio.addEventListener?.('pause', cleanup, { once: true });
			activeClips.add(entry);
			activeHtmlElements.add(audio);
			void Promise.resolve(audio.play()).catch(() => {
				cleanup();
			});
		}
	} catch {
		// Ignore autoplay or unsupported audio errors in restricted/headless environments.
	}
}

function playSfxInternal(meta: WebAudioMeta, url: string, opts?: AudioClipOptions): void {
	if (!browser || settings.muted || settings.volume <= 0) return;

	const loop = Boolean(opts?.loop);
	const volumeScale = normalizeVolumeScale(opts?.volumeScale);
	const ctx = getAudioContext();

	if (ctx && typeof fetch === 'function' && !failedBufferUrls.has(url)) {
		const entry: ActiveWebAudioEntry = {
			...meta,
			volumeScale,
			gainNode: null,
			source: null,
			cancelled: false
		};
		activeWebAudios.add(entry);

		const cachedBuffer = decodedBuffers.get(url);
		if (cachedBuffer && ctx.state === 'running') {
			try {
				startWebAudioBuffer(ctx, entry, cachedBuffer, loop);
				return;
			} catch {
				stopWebAudioEntry(entry);
				playHtmlAudioFallback(meta, url, loop, volumeScale);
				return;
			}
		}

		// Resume synchronously inside the user gesture before awaiting fetch/decode.
		const resumePromise =
			ctx.state === 'suspended'
				? Promise.resolve(ctx.resume()).catch(() => undefined)
				: Promise.resolve();
		const requestedAt = Date.now();
		const bufferPromise = cachedBuffer ? Promise.resolve(cachedBuffer) : loadAudioBuffer(url, ctx);

		void Promise.all([bufferPromise, resumePromise]).then(([buffer]) => {
			if (entry.cancelled || settings.muted || settings.volume <= 0) {
				stopWebAudioEntry(entry);
				return;
			}
			if (!buffer) {
				activeWebAudios.delete(entry);
				playHtmlAudioFallback(meta, url, loop, volumeScale);
				return;
			}
			if (!loop && Date.now() - requestedAt > STALE_SFX_MS) {
				stopWebAudioEntry(entry);
				return;
			}
			if (ctx.state !== 'running') {
				stopWebAudioEntry(entry);
				return;
			}
			try {
				startWebAudioBuffer(ctx, entry, buffer, loop);
			} catch {
				stopWebAudioEntry(entry);
				playHtmlAudioFallback(meta, url, loop, volumeScale);
			}
		});
		return;
	}

	playHtmlAudioFallback(meta, url, loop, volumeScale);
}

export function loadAudioSettings(): AudioSettings {
	if (!browser) return { muted: false, volume: 0.7 };
	try {
		const raw = localStorage.getItem(STORAGE_KEY);
		if (!raw) return { muted: false, volume: 0.7 };
		return normalizeSettings(JSON.parse(raw) as Partial<AudioSettings>);
	} catch {
		return { muted: false, volume: 0.7 };
	}
}

export function saveAudioSettings(next: AudioSettings): void {
	const normalized = normalizeSettings(next);
	settings = normalized;
	if (normalized.muted || normalized.volume <= 0) {
		stopAllSfx();
		stopBgm();
	} else {
		for (const entry of activeAudios) {
			try {
				entry.audio.volume = normalized.volume;
			} catch {
				// Ignore media element volume assignment failures.
			}
		}
		for (const entry of activeClips) {
			try {
				entry.audio.volume = clampVolume(normalized.volume * entry.volumeScale);
			} catch {
				// Ignore media element volume assignment failures.
			}
		}
		for (const entry of activeWebAudios) {
			if (!entry.gainNode) continue;
			try {
				entry.gainNode.gain.value = clampVolume(normalized.volume * entry.volumeScale);
			} catch {
				// Ignore Web Audio gain assignment failures.
			}
		}
		if (activeBgm) {
			try {
				activeBgm.audio.volume = clampVolume(normalized.volume * BGM_VOLUME_SCALE);
			} catch {
				// Ignore media element volume assignment failures.
			}
		}
	}
	if (!browser) return;
	try {
		localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
	} catch {
		// Ignore storage quota / private mode failures.
	}
}

export function preloadAudioUrls(urls: readonly string[]): void {
	if (!browser) return;
	const uniqueUrls = [...new Set(urls)];
	const ctx = getAudioContext();
	if (ctx && typeof fetch === 'function') {
		for (const url of uniqueUrls) {
			if (
				decodedBuffers.has(url) ||
				failedBufferUrls.has(url) ||
				bufferLoads.has(url) ||
				queuedPreloadUrls.has(url)
			) {
				continue;
			}
			preloadQueue.push(url);
			queuedPreloadUrls.add(url);
		}
		pumpPreloadQueue();
		return;
	}
	if (typeof Audio === 'undefined') return;
	for (const url of uniqueUrls) {
		if (preloadedAudios.has(url)) continue;
		try {
			const audio = new Audio(url);
			audio.preload = 'auto';
			preloadedAudios.set(url, audio);
			audio.load();
		} catch {
			// Ignore environments where HTMLAudioElement cannot preload.
		}
	}
}

export function preloadSfx(): void {
	preloadAudioUrls(Object.values(BRAWL_ASSETS.sfx));
}

export function preloadRoadRunnerSfx(): void {
	const bgmUrl = ROAD_RUNNER_ASSETS.sfx.roadRunnerBgm;
	preloadAudioUrls(Object.values(ROAD_RUNNER_ASSETS.sfx).filter((url) => url !== bgmUrl));
}

export function stopSfx(name?: GameSfxName): void {
	for (const entry of activeAudios) {
		if (name !== undefined && entry.name !== name) continue;
		stopHtmlEntry(entry);
	}
	for (const entry of activeWebAudios) {
		if (entry.kind !== 'brawl') continue;
		if (name !== undefined && entry.name !== name) continue;
		stopWebAudioEntry(entry);
	}
}

export function stopAudioClip(key?: string): void {
	for (const entry of activeClips) {
		if (key !== undefined && entry.key !== key) continue;
		stopClipEntry(entry);
	}
	for (const entry of activeWebAudios) {
		if (entry.kind !== 'clip') continue;
		if (key !== undefined && entry.key !== key) continue;
		stopWebAudioEntry(entry);
	}
}

export function stopAllSfx(): void {
	stopSfx();
	stopAudioClip();
}

/**
 * Sound effect player backed by the swappable `BRAWL_ASSETS.sfx` manifest.
 */
export function playSfx(name: GameSfxName): void {
	playSfxInternal({ kind: 'brawl', name }, BRAWL_ASSETS.sfx[name]);
}

export function playAudioClip(key: string, url: string, opts?: AudioClipOptions): void {
	playSfxInternal({ kind: 'clip', key }, url, opts);
}

export function playRoadRunnerSfx(name: RoadRunnerSfxName, opts?: AudioClipOptions): void {
	playAudioClip(`${ROAD_RUNNER_CLIP_KEY_PREFIX}${name}`, ROAD_RUNNER_ASSETS.sfx[name], opts);
}

export function stopRoadRunnerSfx(name?: RoadRunnerSfxName): void {
	if (name !== undefined) {
		stopAudioClip(`${ROAD_RUNNER_CLIP_KEY_PREFIX}${name}`);
		return;
	}
	for (const entry of activeClips) {
		if (!entry.key.startsWith(ROAD_RUNNER_CLIP_KEY_PREFIX)) continue;
		stopClipEntry(entry);
	}
	for (const entry of activeWebAudios) {
		if (entry.kind !== 'clip' || !entry.key.startsWith(ROAD_RUNNER_CLIP_KEY_PREFIX)) continue;
		stopWebAudioEntry(entry);
	}
}

export function startBgm(url: string): void {
	if (!browser || typeof Audio === 'undefined') return;
	if (activeBgm?.url === url) return;

	stopBgm();
	if (settings.muted || settings.volume <= 0) return;

	try {
		const audio = new Audio(url);
		audio.loop = true;
		audio.volume = clampVolume(settings.volume * BGM_VOLUME_SCALE);
		const entry: ActiveBgmEntry = { url, audio };
		const cleanup = () => {
			if (activeBgm === entry) activeBgm = null;
		};
		audio.addEventListener?.('ended', cleanup, { once: true });
		audio.addEventListener?.('error', cleanup, { once: true });
		audio.addEventListener?.('pause', cleanup, { once: true });
		activeBgm = entry;
		void Promise.resolve(audio.play()).catch(() => {
			if (activeBgm === entry) activeBgm = null;
		});
	} catch {
		activeBgm = null;
	}
}

export function stopBgm(): void {
	const current = activeBgm;
	activeBgm = null;
	if (!current) return;
	try {
		current.audio.pause();
		current.audio.currentTime = 0;
	} catch {
		// Ignore media element reset failures.
	}
}

export function isBgmPlaying(): boolean {
	return activeBgm !== null;
}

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

function scheduleTone(
	ctx: AudioContext,
	type: OscillatorType,
	startFreq: number,
	endFreq: number,
	startAt: number,
	durationSec: number,
	peakGain: number
): void {
	const osc = ctx.createOscillator();
	const gain = ctx.createGain();
	osc.type = type;
	osc.frequency.setValueAtTime(Math.max(20, startFreq), startAt);
	if (endFreq !== startFreq) {
		osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), startAt + durationSec);
	}
	gain.gain.setValueAtTime(0.0001, startAt);
	gain.gain.linearRampToValueAtTime(peakGain, startAt + Math.min(0.012, durationSec * 0.2));
	gain.gain.exponentialRampToValueAtTime(0.0001, startAt + durationSec);
	osc.connect(gain);
	gain.connect(ctx.destination);
	osc.onended = () => {
		try {
			osc.disconnect();
			gain.disconnect();
		} catch {
			// Ignore disconnect failures.
		}
	};
	osc.start(startAt);
	osc.stop(startAt + durationSec + 0.02);
}

function scheduleNoiseBurst(
	ctx: AudioContext,
	startAt: number,
	durationSec: number,
	filterFreq: number,
	peakGain: number
): void {
	if (typeof ctx.createBuffer !== 'function' || typeof ctx.createBiquadFilter !== 'function') {
		return;
	}
	const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
	const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
	const data = buffer.getChannelData(0);
	for (let i = 0; i < sampleCount; i += 1) {
		data[i] = Math.random() * 2 - 1;
	}
	const source = ctx.createBufferSource();
	source.buffer = buffer;
	const filter = ctx.createBiquadFilter();
	filter.type = 'lowpass';
	filter.frequency.setValueAtTime(filterFreq, startAt);
	filter.frequency.exponentialRampToValueAtTime(
		Math.max(80, filterFreq * 0.22),
		startAt + durationSec
	);
	const gain = ctx.createGain();
	gain.gain.setValueAtTime(peakGain, startAt);
	gain.gain.exponentialRampToValueAtTime(0.0001, startAt + durationSec);
	source.connect(filter);
	filter.connect(gain);
	gain.connect(ctx.destination);
	source.onended = () => {
		try {
			source.disconnect();
			filter.disconnect();
			gain.disconnect();
		} catch {
			// Ignore disconnect failures.
		}
	};
	source.start(startAt);
	source.stop(startAt + durationSec + 0.02);
}

/**
 * Retro 16-bit synthesized Web Audio SFX for Boss Battle (zero external audio files).
 */
export function playBossBattleSfx(name: BossBattleSfxName): void {
	if (!browser || settings.muted || settings.volume <= 0) return;
	const ctx = getAudioContext();
	if (!ctx) return;
	unlockAudioContext();
	try {
		const t = ctx.currentTime;
		const v = clampVolume(settings.volume);
		switch (name) {
			case 'correct':
				scheduleTone(ctx, 'triangle', 523.25, 523.25, t, 0.09, v * 0.22);
				scheduleTone(ctx, 'triangle', 659.25, 659.25, t + 0.07, 0.09, v * 0.22);
				scheduleTone(ctx, 'triangle', 783.99, 783.99, t + 0.14, 0.18, v * 0.24);
				break;
			case 'wrong':
				scheduleTone(ctx, 'sawtooth', 220, 140, t, 0.18, v * 0.16);
				scheduleTone(ctx, 'square', 165, 98, t + 0.09, 0.22, v * 0.14);
				break;
			case 'timerWarn':
				scheduleTone(ctx, 'square', 880, 880, t, 0.07, v * 0.12);
				break;
			case 'swordSlash':
				scheduleNoiseBurst(ctx, t, 0.13, 3200, v * 0.28);
				scheduleTone(ctx, 'sawtooth', 760, 210, t, 0.12, v * 0.18);
				break;
			case 'critHit':
				scheduleNoiseBurst(ctx, t, 0.2, 4200, v * 0.34);
				scheduleTone(ctx, 'square', 980, 320, t, 0.12, v * 0.22);
				scheduleTone(ctx, 'triangle', 1046.5, 1318.5, t + 0.06, 0.2, v * 0.22);
				break;
			case 'shieldWard':
				scheduleTone(ctx, 'triangle', 392, 587.33, t, 0.14, v * 0.2);
				scheduleTone(ctx, 'sine', 783.99, 1046.5, t + 0.08, 0.24, v * 0.22);
				break;
			case 'dashWhoosh':
				scheduleNoiseBurst(ctx, t, 0.16, 2600, v * 0.24);
				scheduleTone(ctx, 'sawtooth', 190, 520, t, 0.14, v * 0.12);
				break;
			case 'leapCharge':
				scheduleTone(ctx, 'triangle', 329.63, 493.88, t, 0.1, v * 0.18);
				scheduleTone(ctx, 'triangle', 493.88, 783.99, t + 0.08, 0.14, v * 0.2);
				scheduleTone(ctx, 'sine', 783.99, 1318.5, t + 0.16, 0.2, v * 0.18);
				break;
			case 'glancingHit':
				scheduleNoiseBurst(ctx, t, 0.07, 4600, v * 0.18);
				scheduleTone(ctx, 'square', 1180, 620, t, 0.09, v * 0.16);
				scheduleTone(ctx, 'triangle', 920, 480, t + 0.04, 0.08, v * 0.12);
				break;
			case 'arcaneCast':
				scheduleNoiseBurst(ctx, t, 0.22, 3600, v * 0.18);
				scheduleTone(ctx, 'sine', 523.25, 1174.66, t, 0.22, v * 0.22);
				scheduleTone(ctx, 'triangle', 783.99, 1567.98, t + 0.04, 0.24, v * 0.16);
				break;
			case 'wardBlock':
				scheduleNoiseBurst(ctx, t, 0.14, 3800, v * 0.26);
				scheduleTone(ctx, 'square', 660, 493.88, t, 0.14, v * 0.2);
				scheduleTone(ctx, 'sine', 1046.5, 1567.98, t + 0.03, 0.28, v * 0.22);
				break;
			case 'bossHurt':
				scheduleNoiseBurst(ctx, t, 0.14, 900, v * 0.26);
				scheduleTone(ctx, 'sawtooth', 160, 72, t, 0.18, v * 0.22);
				break;
			case 'bossSlam':
				scheduleNoiseBurst(ctx, t, 0.3, 620, v * 0.36);
				scheduleTone(ctx, 'sawtooth', 120, 38, t, 0.32, v * 0.28);
				scheduleTone(ctx, 'triangle', 84, 34, t + 0.04, 0.36, v * 0.24);
				break;
			case 'bossCharge':
				scheduleNoiseBurst(ctx, t, 0.14, 480, v * 0.24);
				scheduleNoiseBurst(ctx, t + 0.16, 0.14, 520, v * 0.28);
				scheduleTone(ctx, 'sawtooth', 98, 52, t, 0.32, v * 0.22);
				break;
			case 'meteorFall':
				scheduleTone(ctx, 'triangle', 920, 140, t, 0.18, v * 0.18);
				scheduleNoiseBurst(ctx, t + 0.12, 0.24, 980, v * 0.32);
				scheduleTone(ctx, 'sawtooth', 140, 40, t + 0.12, 0.24, v * 0.22);
				break;
			case 'bossBeam':
				scheduleTone(ctx, 'sawtooth', 196, 392, t, 0.22, v * 0.16);
				scheduleNoiseBurst(ctx, t + 0.2, 0.42, 2200, v * 0.3);
				scheduleTone(ctx, 'square', 220, 165, t + 0.2, 0.42, v * 0.18);
				scheduleTone(ctx, 'sawtooth', 110, 74, t + 0.2, 0.42, v * 0.22);
				break;
			case 'stageClear':
				scheduleTone(ctx, 'triangle', 440, 440, t, 0.11, v * 0.2);
				scheduleTone(ctx, 'triangle', 554.37, 554.37, t + 0.1, 0.11, v * 0.2);
				scheduleTone(ctx, 'triangle', 659.25, 659.25, t + 0.2, 0.12, v * 0.22);
				scheduleTone(ctx, 'triangle', 880, 880, t + 0.32, 0.36, v * 0.24);
				break;
			case 'bossEnrage':
				scheduleTone(ctx, 'sawtooth', 146.83, 293.66, t, 0.28, v * 0.2);
				scheduleTone(ctx, 'sawtooth', 110, 220, t + 0.1, 0.34, v * 0.22);
				scheduleNoiseBurst(ctx, t + 0.06, 0.35, 1400, v * 0.22);
				break;
			case 'bossEnrageSlam':
				scheduleNoiseBurst(ctx, t, 0.44, 1100, v * 0.42);
				scheduleNoiseBurst(ctx, t + 0.09, 0.32, 700, v * 0.3);
				scheduleTone(ctx, 'sawtooth', 135, 32, t, 0.42, v * 0.32);
				scheduleTone(ctx, 'square', 92, 28, t + 0.05, 0.4, v * 0.2);
				scheduleTone(ctx, 'triangle', 68, 26, t + 0.08, 0.46, v * 0.26);
				break;
			case 'bossDefeat':
				scheduleNoiseBurst(ctx, t, 0.45, 500, v * 0.3);
				scheduleTone(ctx, 'triangle', 523.25, 523.25, t + 0.1, 0.14, v * 0.2);
				scheduleTone(ctx, 'triangle', 659.25, 659.25, t + 0.24, 0.14, v * 0.2);
				scheduleTone(ctx, 'triangle', 783.99, 783.99, t + 0.38, 0.14, v * 0.22);
				scheduleTone(ctx, 'triangle', 1046.5, 1046.5, t + 0.52, 0.45, v * 0.24);
				break;
			case 'partyDefeat':
				scheduleTone(ctx, 'sawtooth', 261.63, 246.94, t, 0.22, v * 0.18);
				scheduleTone(ctx, 'sawtooth', 220, 196, t + 0.22, 0.22, v * 0.18);
				scheduleTone(ctx, 'sawtooth', 164.81, 98, t + 0.44, 0.45, v * 0.2);
				break;
		}
	} catch {
		// Ignore Web Audio scheduling errors in restricted browser contexts.
	}
}
