import { parseDriveFolderId } from '$convex/shared/slideshow_drive';
import type { AdminSlide } from './types';

export function buildDriveFolderUrl(raw: string | null | undefined): string | null {
	if (!raw) return null;
	const folderId = parseDriveFolderId(raw);
	if (!folderId) return null;
	return `https://drive.google.com/drive/folders/${encodeURIComponent(folderId)}`;
}

function formatDuration(totalSeconds: number): string {
	const rounded = Math.round(totalSeconds);
	if (rounded < 60) return `${rounded}s`;
	if (rounded < 3600) {
		const minutes = Math.floor(rounded / 60);
		const seconds = rounded % 60;
		return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`;
	}
	const hours = Math.floor(rounded / 3600);
	const minutes = Math.floor((rounded % 3600) / 60);
	return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
}

export function formatPlaylistLoopSummary(
	slides: readonly Pick<AdminSlide, 'kind' | 'durationSec'>[]
): string {
	if (slides.length === 0) return 'No slides selected';

	let totalSec = 0;
	let videoCount = 0;

	for (const slide of slides) {
		if (slide.kind === 'video') {
			videoCount += 1;
			continue;
		}
		if (Number.isFinite(slide.durationSec) && slide.durationSec > 0) {
			totalSec += slide.durationSec;
		}
	}

	const videoLabel = videoCount === 1 ? '1 video' : `${videoCount} videos`;
	if (videoCount === slides.length) {
		return videoCount === 1 ? '1 video (plays full length)' : `${videoLabel} (play full length)`;
	}

	const formatted = formatDuration(totalSec);
	if (videoCount === 0) {
		return `~${formatted} loop`;
	}

	return `~${formatted} + ${videoLabel}`;
}

export function matchesLibrarySearch(
	query: string,
	fields: ReadonlyArray<string | null | undefined>
): boolean {
	const needle = query.trim().toLowerCase();
	if (!needle) return true;
	return fields.some((field) => {
		if (!field) return false;
		return field.toLowerCase().includes(needle);
	});
}
