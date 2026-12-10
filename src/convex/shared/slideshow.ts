import { TAIWAN_OFFSET_MS } from './evaluation_week';

export type SlideKind = 'image' | 'video' | 'leaderboard_houses' | 'leaderboard_classes';

export type SlideshowSlide = {
	id: string;
	kind: SlideKind;
	title: string;
	driveFileId?: string;
	mimeType?: string;
	/** Display duration in seconds for images and leaderboards; 0 for videos (play-through). */
	durationSec: number;
	enabled: boolean;
	/** Inclusive start date in YYYY-MM-DD (Asia/Taipei). */
	startDate?: string;
	/** Inclusive end date in YYYY-MM-DD (Asia/Taipei). */
	endDate?: string;
};

export const MIN_SLIDE_DURATION_SEC = 3;
export const MAX_SLIDE_DURATION_SEC = 3600;
export const MAX_PLAYLIST_SLIDES = 100;
export const DEFAULT_IMAGE_DURATION_SEC = 10;
export const DEFAULT_LEADERBOARD_DURATION_SEC = 20;

export function taiwanDateString(timestampMs: number): string {
	const shifted = new Date(timestampMs + TAIWAN_OFFSET_MS);
	const y = shifted.getUTCFullYear();
	const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
	const d = String(shifted.getUTCDate()).padStart(2, '0');
	return `${y}-${m}-${d}`;
}

export function isValidIsoDate(value: string): boolean {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
	const [y, m, d] = value.split('-').map(Number);
	const dt = new Date(Date.UTC(y, m - 1, d));
	return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function validateScheduleWindow(startDate?: string, endDate?: string): void {
	if (startDate !== undefined && !isValidIsoDate(startDate)) {
		throw new Error('Start date must be a valid YYYY-MM-DD date');
	}
	if (endDate !== undefined && !isValidIsoDate(endDate)) {
		throw new Error('End date must be a valid YYYY-MM-DD date');
	}
	if (startDate && endDate && startDate > endDate) {
		throw new Error('Start date must be on or before end date');
	}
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

export function isSlideWithinSchedule(
	slide: Pick<SlideshowSlide, 'startDate' | 'endDate'>,
	taiwanToday: string
): boolean {
	if (slide.startDate && taiwanToday < slide.startDate) return false;
	if (slide.endDate && taiwanToday > slide.endDate) return false;
	return true;
}

export function filterEligibleSlides(
	slides: readonly SlideshowSlide[],
	options: {
		taiwanToday: string;
		housesEnabled: boolean;
		classesEnabled: boolean;
	}
): SlideshowSlide[] {
	return slides.filter((slide) => {
		if (!slide.enabled) return false;
		if (!isSlideWithinSchedule(slide, options.taiwanToday)) return false;
		if (slide.kind === 'leaderboard_houses' && !options.housesEnabled) return false;
		if (slide.kind === 'leaderboard_classes' && !options.classesEnabled) return false;
		return true;
	});
}
