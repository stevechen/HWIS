import { browser } from '$app/environment';
import { BRAWL_ASSETS, type BrawlSfxName } from '$lib/games/brawl-assets';
import { ROAD_RUNNER_ASSETS, type RoadRunnerSfxName } from '$lib/games/road-runner-assets';

export type GameSfxName = BrawlSfxName;

export type AudioSettings = {
	muted: boolean;
	volume: number;
};

type ActiveAudioEntry = {
	name: GameSfxName;
	audio: HTMLAudioElement;
};

type ActiveAudioClipEntry = {
	key: string;
	audio: HTMLAudioElement;
	volumeScale: number;
};

type ActiveBgmEntry = {
	url: string;
	audio: HTMLAudioElement;
};

const STORAGE_KEY = 'hwis:games-audio';
const BGM_VOLUME_SCALE = 0.32;
const ROAD_RUNNER_CLIP_KEY_PREFIX = 'road-runner:';

const preloadedAudios = new Map<string, HTMLAudioElement>();
const activeAudios = new Set<ActiveAudioEntry>();
const activeClips = new Set<ActiveAudioClipEntry>();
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

function stopClipEntry(entry: ActiveAudioClipEntry): void {
	activeClips.delete(entry);
	try {
		entry.audio.pause();
		entry.audio.currentTime = 0;
	} catch {
		// Ignore media element reset failures.
	}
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
	if (!browser || typeof Audio === 'undefined') return;
	for (const url of new Set(urls)) {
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
	preloadAudioUrls(Object.values(ROAD_RUNNER_ASSETS.sfx));
}

export function stopSfx(name?: GameSfxName): void {
	for (const entry of activeAudios) {
		if (name !== undefined && entry.name !== name) continue;
		activeAudios.delete(entry);
		try {
			entry.audio.pause();
			entry.audio.currentTime = 0;
		} catch {
			// Ignore media element reset failures.
		}
	}
}

export function stopAudioClip(key?: string): void {
	for (const entry of activeClips) {
		if (key !== undefined && entry.key !== key) continue;
		stopClipEntry(entry);
	}
}

export function stopAllSfx(): void {
	stopSfx();
	stopAudioClip();
}

/**
 * MP3 sound effect player backed by the swappable `BRAWL_ASSETS.sfx` manifest.
 */
export function playSfx(name: GameSfxName): void {
	if (!browser || settings.muted || settings.volume <= 0 || typeof Audio === 'undefined') return;

	try {
		const audio = new Audio(BRAWL_ASSETS.sfx[name]);
		audio.volume = settings.volume;
		const entry: ActiveAudioEntry = { name, audio };
		const cleanup = () => {
			activeAudios.delete(entry);
		};
		audio.addEventListener?.('ended', cleanup, { once: true });
		audio.addEventListener?.('error', cleanup, { once: true });
		audio.addEventListener?.('pause', cleanup, { once: true });
		activeAudios.add(entry);
		void Promise.resolve(audio.play()).catch(() => {
			activeAudios.delete(entry);
		});
	} catch {
		// Ignore autoplay or unsupported audio errors in restricted/headless environments.
	}
}

export function playAudioClip(
	key: string,
	url: string,
	opts?: { loop?: boolean; volumeScale?: number }
): void {
	if (!browser || settings.muted || settings.volume <= 0 || typeof Audio === 'undefined') return;

	const volumeScale =
		typeof opts?.volumeScale === 'number' && Number.isFinite(opts.volumeScale)
			? Math.max(0, opts.volumeScale)
			: 1;

	try {
		const audio = new Audio(url);
		audio.loop = Boolean(opts?.loop);
		audio.volume = clampVolume(settings.volume * volumeScale);
		const entry: ActiveAudioClipEntry = { key, audio, volumeScale };
		const cleanup = () => {
			activeClips.delete(entry);
		};
		audio.addEventListener?.('ended', cleanup, { once: true });
		audio.addEventListener?.('error', cleanup, { once: true });
		activeClips.add(entry);
		void Promise.resolve(audio.play()).catch(() => {
			activeClips.delete(entry);
		});
	} catch {
		// Ignore autoplay or unsupported audio errors in restricted/headless environments.
	}
}

export function playRoadRunnerSfx(name: RoadRunnerSfxName): void {
	playAudioClip(`${ROAD_RUNNER_CLIP_KEY_PREFIX}${name}`, ROAD_RUNNER_ASSETS.sfx[name]);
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
