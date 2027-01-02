import { browser } from '$app/environment';
import { BRAWL_ASSETS, type BrawlSfxName } from '$lib/games/brawl-assets';
import { BOSS_BATTLE_SFX_ASSETS, listBossBattleSfxPaths } from '$lib/games/boss-battle-assets';
import {
	scheduleBossBattleSfx,
	type BossBattleSfxName,
	type BossBattleSfxOptions
} from '$lib/games/boss-battle-sfx';
import { ROAD_RUNNER_ASSETS, type RoadRunnerSfxName } from '$lib/games/road-runner-assets';

export type { BossBattleSfxName, BossBattleSfxOptions };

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
const BOSS_BATTLE_CLIP_KEY_PREFIX = 'boss-battle:';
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

export function preloadBossBattleSfx(): void {
	preloadAudioUrls(listBossBattleSfxPaths());
}

export function resolveBossBattleSfxUrl(
	name: BossBattleSfxName,
	options?: BossBattleSfxOptions
): string | null {
	switch (name) {
		case 'dashWhoosh':
			return options?.heroId === 'ren'
				? BOSS_BATTLE_SFX_ASSETS.dashShinobi
				: BOSS_BATTLE_SFX_ASSETS.dashWhoosh;
		case 'leapCharge':
			return BOSS_BATTLE_SFX_ASSETS.leapCharge;
		case 'swordSlash':
			switch (options?.heroId) {
				case 'freya':
					return BOSS_BATTLE_SFX_ASSETS.halberdSlash;
				case 'ren':
					return BOSS_BATTLE_SFX_ASSETS.shinobiSlash;
				case 'kael':
					return BOSS_BATTLE_SFX_ASSETS.bowShot;
				case 'lyra':
					return BOSS_BATTLE_SFX_ASSETS.magicMissile;
				case 'sora':
					return BOSS_BATTLE_SFX_ASSETS.fireSpell;
				default:
					return BOSS_BATTLE_SFX_ASSETS.swordSlash;
			}
		case 'critHit':
			return BOSS_BATTLE_SFX_ASSETS.critHit;
		case 'glancingHit':
			return BOSS_BATTLE_SFX_ASSETS.glancingHit;
		case 'shieldWard':
			return BOSS_BATTLE_SFX_ASSETS.shieldWard;
		case 'arcaneCast':
			return BOSS_BATTLE_SFX_ASSETS.arcaneCast;
		case 'arcaneHit':
			return BOSS_BATTLE_SFX_ASSETS.arcaneHit;
		case 'wardBlock':
			return BOSS_BATTLE_SFX_ASSETS.wardBlock;
		case 'bossCharge':
			return BOSS_BATTLE_SFX_ASSETS.bossCharge;
		case 'bossSlam':
			return BOSS_BATTLE_SFX_ASSETS.bossSlam;
		case 'bossEnrageSlam':
			return BOSS_BATTLE_SFX_ASSETS.bossEnrageSlam;
		case 'meteorFall':
			return BOSS_BATTLE_SFX_ASSETS.meteorFall;
		case 'bossBeam':
			return BOSS_BATTLE_SFX_ASSETS.bossBeam;
		case 'bossHurt':
			return options?.stageId === 'malakor'
				? BOSS_BATTLE_SFX_ASSETS.bossHurtVoid
				: BOSS_BATTLE_SFX_ASSETS.bossHurt;
		case 'bossEnrage':
			return BOSS_BATTLE_SFX_ASSETS.bossEnrage;
		case 'bossDefeat':
			return BOSS_BATTLE_SFX_ASSETS.bossDefeat;
		case 'correct':
		case 'wrong':
		case 'timerWarn':
		case 'stageClear':
		case 'partyDefeat':
			return null;
	}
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

/**
 * Plays Boss Battle combat SFX from preloaded OpenGameArt MP3 clips, falling back
 * to the Web Audio synthesizer for musical UI and fanfare cues.
 */
export function playBossBattleSfx(name: BossBattleSfxName, options?: BossBattleSfxOptions): void {
	if (!browser || settings.muted || settings.volume <= 0) return;
	const url = resolveBossBattleSfxUrl(name, options);
	if (url) {
		const delayMs = Math.max(0, Math.round((options?.delaySec ?? 0) * 1000));
		const key = `${BOSS_BATTLE_CLIP_KEY_PREFIX}${name}`;
		if (delayMs > 0) {
			setTimeout(() => {
				if (settings.muted || settings.volume <= 0) return;
				playAudioClip(key, url);
			}, delayMs);
			return;
		}
		playAudioClip(key, url);
		return;
	}
	const ctx = getAudioContext();
	if (!ctx) return;
	unlockAudioContext();
	try {
		scheduleBossBattleSfx(ctx, name, clampVolume(settings.volume), options);
	} catch {
		// Ignore Web Audio scheduling errors in restricted browser contexts.
	}
}
