import { describe, expect, it } from 'vite-plus/test';
import {
	buildDriveFolderUrl,
	formatPlaylistLoopSummary,
	matchesLibrarySearch
} from '$lib/components/slideshow/playlist-helpers';

describe('buildDriveFolderUrl', () => {
	it('returns canonical folder URL for a bare folder ID', () => {
		expect(buildDriveFolderUrl('1SchoolFolderId12345')).toBe(
			'https://drive.google.com/drive/folders/1SchoolFolderId12345'
		);
	});

	it('extracts and normalizes folder ID from full Drive URLs', () => {
		expect(
			buildDriveFolderUrl('https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOp?usp=sharing')
		).toBe('https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOp');
		expect(buildDriveFolderUrl('https://drive.google.com/open?id=1AbCdEfGhIjKlMnOp')).toBe(
			'https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOp'
		);
	});

	it('returns null for empty, nullish, or invalid inputs', () => {
		expect(buildDriveFolderUrl(null)).toBeNull();
		expect(buildDriveFolderUrl(undefined)).toBeNull();
		expect(buildDriveFolderUrl('   ')).toBeNull();
		expect(buildDriveFolderUrl('short')).toBeNull();
		expect(buildDriveFolderUrl('https://example.com/drive/folders/1AbCdEfGhIjKlMnOp')).toBeNull();
	});
});

describe('formatPlaylistLoopSummary', () => {
	it('returns empty message when no slides are selected', () => {
		expect(formatPlaylistLoopSummary([])).toBe('No slides selected');
	});

	it('formats timed-only loops concisely', () => {
		expect(
			formatPlaylistLoopSummary([
				{ kind: 'image', durationSec: 6 },
				{ kind: 'url', durationSec: 15 },
				{ kind: 'leaderboard_houses', durationSec: 24 }
			])
		).toBe('~45s loop');

		expect(
			formatPlaylistLoopSummary([
				{ kind: 'image', durationSec: 60 },
				{ kind: 'url', durationSec: 20 }
			])
		).toBe('~1m 20s loop');

		expect(formatPlaylistLoopSummary([{ kind: 'url', durationSec: 120 }])).toBe('~2m loop');

		expect(
			formatPlaylistLoopSummary([
				{ kind: 'url', durationSec: 3600 },
				{ kind: 'url', durationSec: 300 }
			])
		).toBe('~1h 5m loop');

		expect(formatPlaylistLoopSummary([{ kind: 'url', durationSec: 3600 }])).toBe('~1h loop');
	});

	it('formats video-only playlists with correct singular/plural wording', () => {
		expect(formatPlaylistLoopSummary([{ kind: 'video', durationSec: 0 }])).toBe(
			'1 video (plays full length)'
		);
		expect(
			formatPlaylistLoopSummary([
				{ kind: 'video', durationSec: 0 },
				{ kind: 'video', durationSec: 12 }
			])
		).toBe('2 videos (play full length)');
	});

	it('formats mixed timed and video playlists', () => {
		expect(
			formatPlaylistLoopSummary([
				{ kind: 'image', durationSec: 9 },
				{ kind: 'leaderboard_houses', durationSec: 10 },
				{ kind: 'video', durationSec: 0 }
			])
		).toBe('~19s + 1 video');

		expect(
			formatPlaylistLoopSummary([
				{ kind: 'image', durationSec: 60 },
				{ kind: 'url', durationSec: 15 },
				{ kind: 'video', durationSec: 0 },
				{ kind: 'video', durationSec: 0 }
			])
		).toBe('~1m 15s + 2 videos');
	});

	it('clamps non-finite and negative durations to 0', () => {
		expect(
			formatPlaylistLoopSummary([
				{ kind: 'image', durationSec: -10 },
				{ kind: 'url', durationSec: Number.NaN },
				{ kind: 'leaderboard_classes', durationSec: Number.POSITIVE_INFINITY },
				{ kind: 'image', durationSec: 6 }
			])
		).toBe('~6s loop');
	});
});

describe('matchesLibrarySearch', () => {
	it('returns true when query is empty or whitespace', () => {
		expect(matchesLibrarySearch('', ['House Points'])).toBe(true);
		expect(matchesLibrarySearch('   ', [])).toBe(true);
	});

	it('matches case-insensitively across non-empty fields', () => {
		expect(
			matchesLibrarySearch('ROBOTICS', [
				'Student Robotics Site',
				'https://robotics.example.com',
				null
			])
		).toBe(true);
		expect(
			matchesLibrarySearch('  example.com  ', [undefined, '', 'https://art.example.com/g10'])
		).toBe(true);
		expect(matchesLibrarySearch('sports', ['House Points', 'https://art.example.com'])).toBe(false);
	});
});
