import { browser } from '$app/environment';
import { BRAWL_ASSETS, type BrawlSfxName } from '$lib/games/brawl-assets';

export type GameSfxName = BrawlSfxName;

export type AudioSettings = {
	muted: boolean;
	volume: number;
};

type ActiveAudioEntry = {
	name: GameSfxName;
	audio: HTMLAudioElement;
};

const STORAGE_KEY = 'hwis:games-audio';

const preloadedAudios = new Map<string, HTMLAudioElement>();
const activeAudios = new Set<ActiveAudioEntry>();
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
	} else {
		for (const entry of activeAudios) {
			try {
				entry.audio.volume = normalized.volume;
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

export function preloadSfx(): void {
	if (!browser || typeof Audio === 'undefined') return;
	for (const url of new Set(Object.values(BRAWL_ASSETS.sfx))) {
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

export function stopAllSfx(): void {
	stopSfx();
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
