import { TAIWAN_OFFSET_MS } from './evaluation_week';

export type SlideKind = 'image' | 'video' | 'url' | 'leaderboard_houses' | 'leaderboard_classes';

export type SlideshowSlide<TUrlId extends string = string> = {
	id: string;
	kind: SlideKind;
	title: string;
	driveFileId?: string;
	mimeType?: string;
	url?: string;
	urlId?: TUrlId;
	/** Display duration in seconds for images, URLs, and leaderboards; 0 for videos (play-through). */
	durationSec: number;
	enabled: boolean;
	/** Legacy fields tolerated on read for pre-migration rows; dropped on save. */
	startDate?: string;
	endDate?: string;
};

export type SlideDraftInput<TUrlId extends string = string> = {
	id?: string;
	kind: SlideKind;
	title: string;
	driveFileId?: string;
	mimeType?: string;
	url?: string;
	urlId?: TUrlId;
	durationSec: number;
};

export const MIN_SLIDE_DURATION_SEC = 3;
export const MAX_SLIDE_DURATION_SEC = 3600;
export const MAX_PLAYLIST_SLIDES = 100;
export const MAX_PLAYLISTS = 50;
export const MAX_SCHEDULES = 200;
export const MAX_MEDIA_LIBRARY_ITEMS = 500;
export const MAX_URL_LIBRARY_ITEMS = 500;
export const MAX_SLIDESHOW_URL_LENGTH = 2048;
export const MAX_SLIDESHOW_URL_TITLE_LENGTH = 160;
export const MAX_SLIDESHOW_URL_NOTE_LENGTH = 300;
export const DEFAULT_IMAGE_DURATION_SEC = 6;
export const DEFAULT_URL_DURATION_SEC = 15;
export const DEFAULT_LEADERBOARD_DURATION_SEC = 10;
export const DEFAULT_PLAYLIST_NAME = 'Default Playlist';
export const DEFAULT_BLOCKED_DISPLAY_ORIGINS = ['https://hwis.vercel.app'] as const;

export function defaultDurationForKind(kind: SlideKind): number {
	switch (kind) {
		case 'video':
			return 0;
		case 'image':
			return DEFAULT_IMAGE_DURATION_SEC;
		case 'url':
			return DEFAULT_URL_DURATION_SEC;
		case 'leaderboard_houses':
		case 'leaderboard_classes':
			return DEFAULT_LEADERBOARD_DURATION_SEC;
		default: {
			const _exhaustive: never = kind;
			return _exhaustive;
		}
	}
}

export function isLoopbackHost(hostname: string): boolean {
	const host = hostname.toLowerCase().replace(/\.+$/, '');
	return (
		host === 'localhost' ||
		host.endsWith('.localhost') ||
		host.startsWith('127.') ||
		host === '0.0.0.0' ||
		host === '::1' ||
		host === '[::1]' ||
		host === '::' ||
		host === '[::]' ||
		/^\[::ffff:(?:7f[\da-f]{0,2}:[\da-f]{1,4}|127\.|0:0)\]$/.test(host)
	);
}

export function normalizeShowcaseUrl(
	raw: string,
	options?: { blockedOrigins?: readonly string[] }
): string {
	const trimmed = raw.trim();
	if (!trimmed) {
		throw new Error('URL is required');
	}
	if (trimmed.length > MAX_SLIDESHOW_URL_LENGTH) {
		throw new Error(`URL must be ${MAX_SLIDESHOW_URL_LENGTH} characters or fewer`);
	}

	let parsed: URL;
	try {
		parsed = new URL(trimmed);
	} catch {
		throw new Error('Enter a valid https:// URL');
	}

	if (parsed.protocol !== 'https:') {
		throw new Error('URL must start with https://');
	}
	if (parsed.username || parsed.password) {
		throw new Error('URLs cannot contain embedded credentials');
	}

	if (isLoopbackHost(parsed.hostname)) {
		throw new Error('Local or loopback URLs are not allowed');
	}

	const blockedOrigins = new Set(
		(options?.blockedOrigins ?? []).map((origin) => origin.trim().toLowerCase()).filter(Boolean)
	);
	if (blockedOrigins.has(parsed.origin.toLowerCase())) {
		const pathname = parsed.pathname.toLowerCase();
		if (pathname === '/display' || pathname.startsWith('/display/')) {
			throw new Error('Cannot embed HWIS display pages inside a slideshow');
		}
	}

	return parsed.href;
}

export function extractUrlHostname(raw: string): string {
	try {
		return new URL(raw).hostname;
	} catch {
		return raw;
	}
}

export function slideUniqueKey(
	slide: Pick<SlideshowSlide, 'kind' | 'driveFileId' | 'urlId' | 'url'>
): string {
	switch (slide.kind) {
		case 'leaderboard_houses':
			return 'leaderboard:houses';
		case 'leaderboard_classes':
			return 'leaderboard:classes';
		case 'url': {
			const urlId = slide.urlId?.trim();
			if (urlId) return `url-id:${urlId}`;
			const url = slide.url?.trim() ?? '';
			return `url:${url}`;
		}
		case 'image':
		case 'video': {
			const id = slide.driveFileId?.trim() ?? '';
			return `drive:${id}`;
		}
		default: {
			const _exhaustive: never = slide.kind;
			return _exhaustive;
		}
	}
}

const SAFE_CACHE_URL_ID_RE = /^[A-Za-z0-9_-]{1,120}$/;

function fnv1a32(input: string, seed: number): string {
	let hash = seed >>> 0;
	for (let i = 0; i < input.length; i++) {
		hash ^= input.charCodeAt(i);
		hash = Math.imul(hash, 0x01000193);
	}
	return (hash >>> 0).toString(16).padStart(8, '0');
}

/**
 * Computes a deterministic, filesystem/URL-safe cache identifier (matching `/^[A-Za-z0-9_-]{4,128}$/`)
 * for a `url` slideshow slide so the Pi daemon and player agree on the cached screenshot path.
 */
export function urlSlideCacheKey(slide: { urlId?: string; url?: string }): string {
	const urlId = slide.urlId?.trim();
	if (urlId && SAFE_CACHE_URL_ID_RE.test(urlId)) {
		return `url_${urlId}`;
	}
	const raw = slide.url?.trim() ?? '';
	const lo = fnv1a32(raw, 0x811c9dc5);
	const hi = fnv1a32(`hwis:${raw}`, 0x9e3779b9);
	return `url_${lo}${hi}`;
}

export function validateSlideDuration(kind: SlideKind, durationSec: number): number {
	if (kind === 'video') {
		return 0;
	}
	if (
		!Number.isFinite(durationSec) ||
		!Number.isInteger(durationSec) ||
		durationSec < MIN_SLIDE_DURATION_SEC ||
		durationSec > MAX_SLIDE_DURATION_SEC
	) {
		throw new Error(
			`Duration must be a whole number between ${MIN_SLIDE_DURATION_SEC} and ${MAX_SLIDE_DURATION_SEC} seconds`
		);
	}
	return durationSec;
}

export function pickUrlSlideFields<TUrlId extends string>(
	kind: SlideKind,
	url: string | undefined,
	urlId: TUrlId | undefined
): { url?: string; urlId?: TUrlId } {
	if (kind !== 'url') return {};
	const trimmedUrl = url?.trim();
	const hasUrlId = typeof urlId === 'string' && urlId.trim().length > 0;
	return {
		...(trimmedUrl ? { url: trimmedUrl } : {}),
		...(hasUrlId ? { urlId } : {})
	};
}

export function normalizePlaylistSlides<TUrlId extends string = string>(
	slides: readonly SlideDraftInput<TUrlId>[],
	generateId: (index: number) => string = (idx) => `slide_${idx + 1}`,
	options?: { blockedOrigins?: readonly string[] }
): SlideshowSlide<TUrlId>[] {
	if (slides.length > MAX_PLAYLIST_SLIDES) {
		throw new Error(`Playlist cannot exceed ${MAX_PLAYLIST_SLIDES} slides`);
	}

	const seenKeys = new Set<string>();
	const seenUrls = new Set<string>();
	const seenIds = new Set<string>();
	const normalized: SlideshowSlide<TUrlId>[] = [];

	for (let i = 0; i < slides.length; i++) {
		const item = slides[i];
		const title = item.title.trim();
		if (!title) {
			throw new Error('Slide title is required');
		}
		const driveFileId = item.driveFileId?.trim();
		if ((item.kind === 'image' || item.kind === 'video') && !driveFileId) {
			throw new Error('Media slides require a Google Drive file ID');
		}

		const normalizedUrl =
			item.kind === 'url' ? normalizeShowcaseUrl(item.url ?? '', options) : undefined;
		const urlId = item.kind === 'url' && item.urlId?.trim() ? item.urlId : undefined;

		const key = slideUniqueKey({ kind: item.kind, driveFileId, urlId, url: normalizedUrl });
		if (seenKeys.has(key) || (normalizedUrl && seenUrls.has(normalizedUrl))) {
			throw new Error(`Duplicate item "${title}" is not allowed in the same playlist`);
		}
		seenKeys.add(key);
		if (normalizedUrl) {
			seenUrls.add(normalizedUrl);
		}

		const durationSec = validateSlideDuration(item.kind, item.durationSec);
		let id = item.id?.trim() || generateId(i);
		if (seenIds.has(id)) {
			id = generateId(i);
			// A default `generateId` can collide with an explicit id (or with itself);
			// keep suffixing until the id is unique so duplicates are never emitted.
			const baseId = id;
			let suffix = 1;
			while (seenIds.has(id)) {
				id = `${baseId}_${suffix++}`;
			}
		}
		seenIds.add(id);

		const mimeType = item.mimeType?.trim();
		normalized.push({
			id,
			kind: item.kind,
			title,
			...(driveFileId ? { driveFileId } : {}),
			...(mimeType ? { mimeType } : {}),
			...pickUrlSlideFields(item.kind, normalizedUrl, urlId),
			durationSec,
			enabled: true
		});
	}

	return normalized;
}

/**
 * Normalizes legacy playlist rows into single-instance active slides:
 * keeps only enabled slides in their existing order, deduplicates repeated
 * Drive files or leaderboards (first occurrence wins), normalizes video
 * durations to 0, and drops legacy per-slide start/end dates.
 */
export function migrateLegacySlides<TUrlId extends string = string>(
	slides: readonly SlideshowSlide<TUrlId>[]
): SlideshowSlide<TUrlId>[] {
	const seenKeys = new Set<string>();
	const result: SlideshowSlide<TUrlId>[] = [];

	for (const slide of slides) {
		if (!slide.enabled) continue;
		const key = slideUniqueKey(slide);
		if (seenKeys.has(key)) continue;
		seenKeys.add(key);

		const durationSec =
			slide.kind === 'video'
				? 0
				: Number.isInteger(slide.durationSec) &&
					  slide.durationSec >= MIN_SLIDE_DURATION_SEC &&
					  slide.durationSec <= MAX_SLIDE_DURATION_SEC
					? slide.durationSec
					: defaultDurationForKind(slide.kind);

		result.push({
			id: slide.id,
			kind: slide.kind,
			title: slide.title,
			...(slide.driveFileId ? { driveFileId: slide.driveFileId } : {}),
			...(slide.mimeType ? { mimeType: slide.mimeType } : {}),
			...pickUrlSlideFields(slide.kind, slide.url, slide.urlId),
			durationSec,
			enabled: true
		});
	}

	return result;
}

export function filterEligibleSlides<TUrlId extends string = string>(
	slides: readonly SlideshowSlide<TUrlId>[],
	options: {
		housesEnabled: boolean;
		classesEnabled: boolean;
	}
): SlideshowSlide<TUrlId>[] {
	return slides.filter((slide) => {
		if (!slide.enabled) return false;
		if (slide.kind === 'leaderboard_houses' && !options.housesEnabled) return false;
		if (slide.kind === 'leaderboard_classes' && !options.classesEnabled) return false;
		if (slide.kind === 'url' && !slide.url?.trim()) return false;
		return true;
	});
}

export type ScheduleTargetScope = 'all' | 'displays';

export type ScheduleWindow = {
	id?: string;
	targetScope: ScheduleTargetScope;
	displayIds: readonly string[];
	startAt: number;
	endAt: number;
};

export type ResolvedDisplaySchedule = {
	id: string;
	playlistId: string;
	playlistName: string;
	targetScope: ScheduleTargetScope;
	displayIds: readonly string[];
	startAt: number;
	endAt: number;
	slides: readonly SlideshowSlide[];
};

export type DefaultPlaylistSnapshot = {
	playlistId: string | null;
	playlistName: string | null;
	slides: readonly SlideshowSlide[];
};

export type ActivePlaylistResolution = {
	source: 'schedule' | 'default' | 'none';
	playlistId: string | null;
	playlistName: string | null;
	slides: readonly SlideshowSlide[];
	activeSchedule: ResolvedDisplaySchedule | null;
};

const TAIPEI_DATETIME_LOCAL_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

/**
 * Parses an HTML `datetime-local` string (`YYYY-MM-DDTHH:mm`) interpreted in
 * Asia/Taipei (UTC+8, no DST) into a UTC epoch timestamp in milliseconds.
 */
export function parseTaipeiDateTimeLocal(raw: string): number {
	const match = raw.trim().match(TAIPEI_DATETIME_LOCAL_RE);
	if (!match) {
		throw new Error('Enter a valid date and time in YYYY-MM-DDTHH:mm format');
	}
	const [, yRaw, mRaw, dRaw, hRaw, minRaw] = match;
	const y = Number(yRaw);
	const m = Number(mRaw);
	const d = Number(dRaw);
	const h = Number(hRaw);
	const min = Number(minRaw);

	if (m < 1 || m > 12 || d < 1 || d > 31 || h < 0 || h > 23 || min < 0 || min > 59) {
		throw new Error('Enter a valid calendar date and time');
	}
	const utcWall = new Date(Date.UTC(y, m - 1, d, h, min, 0, 0));
	if (
		utcWall.getUTCFullYear() !== y ||
		utcWall.getUTCMonth() !== m - 1 ||
		utcWall.getUTCDate() !== d ||
		utcWall.getUTCHours() !== h ||
		utcWall.getUTCMinutes() !== min
	) {
		throw new Error('Enter a valid calendar date and time');
	}
	return utcWall.getTime() - TAIWAN_OFFSET_MS;
}

/** Formats a UTC epoch timestamp into `YYYY-MM-DDTHH:mm` in Asia/Taipei. */
export function formatTaipeiDateTimeLocal(timestampMs: number): string {
	const shifted = new Date(timestampMs + TAIWAN_OFFSET_MS);
	const y = shifted.getUTCFullYear();
	const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
	const d = String(shifted.getUTCDate()).padStart(2, '0');
	const h = String(shifted.getUTCHours()).padStart(2, '0');
	const min = String(shifted.getUTCMinutes()).padStart(2, '0');
	return `${y}-${m}-${d}T${h}:${min}`;
}

/** Formats a UTC epoch timestamp into a readable `YYYY-MM-DD HH:mm` string in Asia/Taipei. */
export function formatTaipeiDateTimeDisplay(timestampMs: number): string {
	return formatTaipeiDateTimeLocal(timestampMs).replace('T', ' ');
}

export function schedulesOverlap(
	a: Pick<ScheduleWindow, 'startAt' | 'endAt'>,
	b: Pick<ScheduleWindow, 'startAt' | 'endAt'>
): boolean {
	return a.startAt < b.endAt && b.startAt < a.endAt;
}

/**
 * Checks whether a candidate schedule conflicts with an existing schedule in the
 * same target scope. Display-specific schedules are permitted to overlap an
 * "All Displays" schedule (display-specific wins on that display during overlap).
 */
export function findSameScopeScheduleConflict<T extends ScheduleWindow>(
	candidate: ScheduleWindow,
	existing: readonly T[]
): { conflict: T; overlappingDisplayIds: string[] } | null {
	for (const other of existing) {
		if (candidate.id && other.id && candidate.id === other.id) continue;
		if (!schedulesOverlap(candidate, other)) continue;

		if (candidate.targetScope === 'all' && other.targetScope === 'all') {
			return { conflict: other, overlappingDisplayIds: [] };
		}

		if (candidate.targetScope === 'displays' && other.targetScope === 'displays') {
			const otherSet = new Set(other.displayIds);
			const shared = candidate.displayIds.filter((id) => otherSet.has(id));
			if (shared.length > 0) {
				return { conflict: other, overlappingDisplayIds: shared };
			}
		}
	}
	return null;
}

export function classifyScheduleStatus(
	schedule: Pick<ScheduleWindow, 'startAt' | 'endAt'>,
	nowMs: number
): 'upcoming' | 'live' | 'past' {
	if (nowMs < schedule.startAt) return 'upcoming';
	if (nowMs >= schedule.endAt) return 'past';
	return 'live';
}

export function resolveActivePlaylistForDisplay(options: {
	displayId: string;
	defaultPlaylist: DefaultPlaylistSnapshot | null;
	schedules: readonly ResolvedDisplaySchedule[];
	nowMs: number;
}): ActivePlaylistResolution {
	const { displayId, defaultPlaylist, schedules, nowMs } = options;

	let allScopeMatch: ResolvedDisplaySchedule | null = null;
	let displayScopeMatch: ResolvedDisplaySchedule | null = null;

	for (const schedule of schedules) {
		if (nowMs < schedule.startAt || nowMs >= schedule.endAt) continue;
		if (schedule.targetScope === 'displays' && schedule.displayIds.includes(displayId)) {
			displayScopeMatch = schedule;
			break;
		}
		if (schedule.targetScope === 'all' && !allScopeMatch) {
			allScopeMatch = schedule;
		}
	}

	const winner = displayScopeMatch ?? allScopeMatch;
	if (winner) {
		return {
			source: 'schedule',
			playlistId: winner.playlistId,
			playlistName: winner.playlistName,
			slides: winner.slides,
			activeSchedule: winner
		};
	}

	if (defaultPlaylist && defaultPlaylist.slides.length > 0) {
		return {
			source: 'default',
			playlistId: defaultPlaylist.playlistId,
			playlistName: defaultPlaylist.playlistName,
			slides: defaultPlaylist.slides,
			activeSchedule: null
		};
	}

	return {
		source: 'none',
		playlistId: defaultPlaylist?.playlistId ?? null,
		playlistName: defaultPlaylist?.playlistName ?? null,
		slides: [],
		activeSchedule: null
	};
}
