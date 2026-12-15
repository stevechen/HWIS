import { describe, expect, it } from 'vite-plus/test';
import {
	DEFAULT_IMAGE_DURATION_SEC,
	DEFAULT_LEADERBOARD_DURATION_SEC,
	DEFAULT_URL_DURATION_SEC,
	MAX_SLIDESHOW_URL_LENGTH,
	classifyScheduleStatus,
	defaultDurationForKind,
	extractUrlHostname,
	filterEligibleSlides,
	findSameScopeScheduleConflict,
	formatTaipeiDateTimeLocal,
	migrateLegacySlides,
	normalizePlaylistSlides,
	normalizeShowcaseUrl,
	parseTaipeiDateTimeLocal,
	resolveActivePlaylistForDisplay,
	slideUniqueKey,
	urlSlideCacheKey,
	validateSlideDuration
} from '$convex/shared/slideshow';

describe('slideshow shared validation, defaults, and migration (#311)', () => {
	it('uses 6s default for images, 15s for URLs, 10s for leaderboards, and 0s (play-through) for videos', () => {
		expect(DEFAULT_IMAGE_DURATION_SEC).toBe(6);
		expect(DEFAULT_URL_DURATION_SEC).toBe(15);
		expect(DEFAULT_LEADERBOARD_DURATION_SEC).toBe(10);
		expect(defaultDurationForKind('image')).toBe(6);
		expect(defaultDurationForKind('url')).toBe(15);
		expect(defaultDurationForKind('leaderboard_houses')).toBe(10);
		expect(defaultDurationForKind('leaderboard_classes')).toBe(10);
		expect(defaultDurationForKind('video')).toBe(0);
	});

	it('validates whole-second durations between 3 and 3600 for images/leaderboards and forces 0 for videos', () => {
		expect(validateSlideDuration('video', 42)).toBe(0);
		expect(validateSlideDuration('image', 3)).toBe(3);
		expect(validateSlideDuration('image', 6)).toBe(6);
		expect(validateSlideDuration('leaderboard_houses', 3600)).toBe(3600);
		expect(() => validateSlideDuration('image', 2)).toThrow(/between 3 and 3600/i);
		expect(() => validateSlideDuration('image', 3601)).toThrow(/between 3 and 3600/i);
		expect(() => validateSlideDuration('leaderboard_classes', 7.5)).toThrow(/whole number/i);
	});

	it('rejects duplicate media files or duplicate leaderboards within a single playlist', () => {
		expect(() =>
			normalizePlaylistSlides([
				{
					id: 's1',
					kind: 'leaderboard_houses',
					title: 'House Points',
					durationSec: 10
				},
				{
					id: 's2',
					kind: 'leaderboard_houses',
					title: 'House Points Again',
					durationSec: 15
				}
			])
		).toThrow(/duplicate/i);

		expect(() =>
			normalizePlaylistSlides([
				{
					id: 's1',
					kind: 'image',
					title: 'poster.png',
					driveFileId: 'drive-1',
					durationSec: 6
				},
				{
					id: 's2',
					kind: 'image',
					title: 'poster.png',
					driveFileId: 'drive-1',
					durationSec: 8
				}
			])
		).toThrow(/duplicate/i);
	});

	it('migrates legacy slides by keeping enabled slides in order, deduplicating, and dropping legacy dates', () => {
		const migrated = migrateLegacySlides([
			{
				id: 's-paused',
				kind: 'image',
				title: 'paused.png',
				driveFileId: 'drive-paused',
				durationSec: 10,
				enabled: false
			},
			{
				id: 's-house-1',
				kind: 'leaderboard_houses',
				title: 'House Points',
				durationSec: 20,
				enabled: true,
				startDate: '2026-12-01',
				endDate: '2026-12-31'
			},
			{
				id: 's-house-dup',
				kind: 'leaderboard_houses',
				title: 'House Points Encore',
				durationSec: 25,
				enabled: true
			},
			{
				id: 's-vid',
				kind: 'video',
				title: 'recap.mp4',
				driveFileId: 'drive-vid-1',
				mimeType: 'video/mp4',
				durationSec: 15,
				enabled: true
			}
		]);

		expect(migrated).toEqual([
			{
				id: 's-house-1',
				kind: 'leaderboard_houses',
				title: 'House Points',
				durationSec: 20,
				enabled: true
			},
			{
				id: 's-vid',
				kind: 'video',
				title: 'recap.mp4',
				driveFileId: 'drive-vid-1',
				mimeType: 'video/mp4',
				durationSec: 0,
				enabled: true
			}
		]);
		expect(slideUniqueKey(migrated[0])).toBe('leaderboard:houses');
		expect(slideUniqueKey(migrated[1])).toBe('drive:drive-vid-1');
	});

	it('filters out disabled leaderboards cleanly', () => {
		const eligible = filterEligibleSlides(
			[
				{
					id: 's1',
					kind: 'leaderboard_houses',
					title: 'House Points',
					durationSec: 10,
					enabled: true
				},
				{
					id: 's2',
					kind: 'leaderboard_classes',
					title: 'Class Leaderboard',
					durationSec: 10,
					enabled: true
				},
				{
					id: 's3',
					kind: 'image',
					title: 'poster.png',
					driveFileId: 'drive-1',
					durationSec: 6,
					enabled: true
				}
			],
			{ housesEnabled: true, classesEnabled: false }
		);

		expect(eligible.map((s) => s.id)).toEqual(['s1', 's3']);
	});

	it('validates showcase URLs verbatim (https only, no credentials/loopback, no self /display embed)', () => {
		expect(
			normalizeShowcaseUrl('  https://docs.google.com/presentation/d/abc/embed?start=true  ')
		).toBe('https://docs.google.com/presentation/d/abc/embed?start=true');
		expect(normalizeShowcaseUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe(
			'https://www.youtube.com/watch?v=dQw4w9WgXcQ'
		);

		expect(() => normalizeShowcaseUrl('')).toThrow(/required/i);
		expect(() =>
			normalizeShowcaseUrl(`https://example.com/${'a'.repeat(MAX_SLIDESHOW_URL_LENGTH)}`)
		).toThrow(/characters or fewer/i);
		expect(() => normalizeShowcaseUrl('not a url')).toThrow(/valid https/i);
		expect(() => normalizeShowcaseUrl('http://student-site.example.com')).toThrow(/https:\/\//i);
		expect(() => normalizeShowcaseUrl('javascript:alert(1)')).toThrow(/https:\/\//i);
		expect(() => normalizeShowcaseUrl('data:text/html,<h1>Hi</h1>')).toThrow(/https:\/\//i);
		expect(() => normalizeShowcaseUrl('https://user:pass@example.com/work')).toThrow(
			/credentials/i
		);
		expect(() => normalizeShowcaseUrl('https://localhost:5173/work')).toThrow(/loopback/i);
		expect(() => normalizeShowcaseUrl('https://localhost./work')).toThrow(/loopback/i);
		expect(() => normalizeShowcaseUrl('https://sub.localhost/work')).toThrow(/loopback/i);
		expect(() => normalizeShowcaseUrl('https://127.0.0.1/work')).toThrow(/loopback/i);
		expect(() => normalizeShowcaseUrl('https://0.0.0.0/work')).toThrow(/loopback/i);
		expect(() => normalizeShowcaseUrl('https://[::1]/work')).toThrow(/loopback/i);
		expect(() => normalizeShowcaseUrl('https://[::ffff:127.0.0.1]/work')).toThrow(/loopback/i);
		expect(() => normalizeShowcaseUrl('https://[::ffff:0.0.0.0]/work')).toThrow(/loopback/i);

		const opts = { blockedOrigins: ['https://hwis.vercel.app'] };
		expect(() => normalizeShowcaseUrl('https://hwis.vercel.app/display/slideshow', opts)).toThrow(
			/cannot embed hwis display/i
		);
		expect(() => normalizeShowcaseUrl('https://hwis.vercel.app/display', opts)).toThrow(
			/cannot embed hwis display/i
		);
		expect(normalizeShowcaseUrl('https://hwis.vercel.app/showcase/art', opts)).toBe(
			'https://hwis.vercel.app/showcase/art'
		);
		expect(normalizeShowcaseUrl('https://other.example.com/display/slideshow', opts)).toBe(
			'https://other.example.com/display/slideshow'
		);

		expect(extractUrlHostname('https://student-art.hwis.edu/gallery/2026')).toBe(
			'student-art.hwis.edu'
		);
		expect(extractUrlHostname('not-a-url')).toBe('not-a-url');
	});

	it('normalizes, deduplicates, migrates, and filters url slides properly', () => {
		expect(slideUniqueKey({ kind: 'url', urlId: 'u1', url: 'https://a.example.com' })).toBe(
			'url-id:u1'
		);
		expect(slideUniqueKey({ kind: 'url', url: 'https://a.example.com' })).toBe(
			'url:https://a.example.com'
		);

		expect(() =>
			normalizePlaylistSlides([
				{
					id: 's1',
					kind: 'url',
					title: 'Student Project A',
					url: 'https://projects.example.com/a',
					urlId: 'u1',
					durationSec: 15
				},
				{
					id: 's2',
					kind: 'url',
					title: 'Student Project A Again',
					url: 'https://projects.example.com/a',
					urlId: 'u2',
					durationSec: 20
				}
			])
		).toThrow(/duplicate/i);

		const migrated = migrateLegacySlides([
			{
				id: 'u-slide',
				kind: 'url',
				title: 'Science Fair Site',
				url: 'https://science.example.com/fair',
				urlId: 'url_1',
				durationSec: 25,
				enabled: true
			},
			{
				id: 'u-slide-bad-dur',
				kind: 'url',
				title: 'Fallback Duration',
				url: 'https://art.example.com/show',
				durationSec: 1,
				enabled: true
			}
		]);
		expect(migrated).toEqual([
			{
				id: 'u-slide',
				kind: 'url',
				title: 'Science Fair Site',
				url: 'https://science.example.com/fair',
				urlId: 'url_1',
				durationSec: 25,
				enabled: true
			},
			{
				id: 'u-slide-bad-dur',
				kind: 'url',
				title: 'Fallback Duration',
				url: 'https://art.example.com/show',
				durationSec: 15,
				enabled: true
			}
		]);

		const eligible = filterEligibleSlides(
			[
				...migrated,
				{
					id: 'u-blank',
					kind: 'url',
					title: 'Broken URL',
					url: '   ',
					durationSec: 15,
					enabled: true
				}
			],
			{ housesEnabled: true, classesEnabled: true }
		);
		expect(eligible.map((s) => s.id)).toEqual(['u-slide', 'u-slide-bad-dur']);

		const safeRe = /^[A-Za-z0-9_-]{4,128}$/;
		expect(urlSlideCacheKey({ urlId: 'jx79abc_123-xyz', url: 'https://example.com' })).toBe(
			'url_jx79abc_123-xyz'
		);
		expect(urlSlideCacheKey({ urlId: 'jx79abc_123-xyz', url: 'https://example.com' })).toMatch(
			safeRe
		);
		const fallback1 = urlSlideCacheKey({ url: 'https://newtonespresso.co.nz/' });
		const fallback2 = urlSlideCacheKey({ url: 'https://newtonespresso.co.nz/' });
		const fallbackOther = urlSlideCacheKey({ url: 'https://greensdictofslang.com/' });
		expect(fallback1).toBe(fallback2);
		expect(fallback1).not.toBe(fallbackOther);
		expect(fallback1).toMatch(safeRe);
		expect(urlSlideCacheKey({ urlId: '../evil', url: 'https://example.com/' })).toMatch(safeRe);
	});
});

describe('slideshow scheduling in Asia/Taipei, overlap rules, and active resolution (#314)', () => {
	it('converts Asia/Taipei datetime-local strings to UTC epoch ms and back, rejecting impossible calendar dates', () => {
		// 2026-12-18 08:00 Asia/Taipei === 2026-12-18 00:00:00 UTC
		const ms = parseTaipeiDateTimeLocal('2026-12-18T08:00');
		expect(ms).toBe(Date.UTC(2026, 11, 18, 0, 0, 0));
		expect(formatTaipeiDateTimeLocal(ms)).toBe('2026-12-18T08:00');

		// 2026-12-18 00:30 Asia/Taipei === 2026-12-17 16:30:00 UTC
		const early = parseTaipeiDateTimeLocal('2026-12-18T00:30');
		expect(early).toBe(Date.UTC(2026, 11, 17, 16, 30, 0));
		expect(formatTaipeiDateTimeLocal(early)).toBe('2026-12-18T00:30');

		expect(() => parseTaipeiDateTimeLocal('2026-02-30T09:00')).toThrow(/valid/i);
		expect(() => parseTaipeiDateTimeLocal('bad-date')).toThrow(/valid/i);
	});

	it('blocks same-scope overlapping schedules while allowing display-specific schedules to override All Displays', () => {
		const dec15 = parseTaipeiDateTimeLocal('2026-12-15T00:00');
		const dec25 = parseTaipeiDateTimeLocal('2026-12-25T23:59');
		const dec18Start = parseTaipeiDateTimeLocal('2026-12-18T08:00');
		const dec18End = parseTaipeiDateTimeLocal('2026-12-18T15:00');
		const dec18Next = parseTaipeiDateTimeLocal('2026-12-18T17:00');

		const existing = [
			{
				id: 'sch-all',
				targetScope: 'all' as const,
				displayIds: [] as string[],
				startAt: dec15,
				endAt: dec25
			},
			{
				id: 'sch-gym',
				targetScope: 'displays' as const,
				displayIds: ['disp-gym'],
				startAt: dec18Start,
				endAt: dec18End
			}
		];

		// Another All Displays schedule overlapping dec15-dec25 -> conflict
		const allConflict = findSameScopeScheduleConflict(
			{
				targetScope: 'all',
				displayIds: [],
				startAt: dec18Start,
				endAt: dec18End
			},
			existing
		);
		expect(allConflict?.conflict.id).toBe('sch-all');

		// Display-specific schedule overlapping All Displays on Lobby TV -> allowed!
		const overrideAllowed = findSameScopeScheduleConflict(
			{
				targetScope: 'displays',
				displayIds: ['disp-lobby'],
				startAt: dec18Start,
				endAt: dec18End
			},
			existing
		);
		expect(overrideAllowed).toBeNull();

		// Display-specific schedule overlapping Gym TV -> conflict!
		const gymConflict = findSameScopeScheduleConflict(
			{
				targetScope: 'displays',
				displayIds: ['disp-lobby', 'disp-gym'],
				startAt: parseTaipeiDateTimeLocal('2026-12-18T10:00'),
				endAt: dec18Next
			},
			existing
		);
		expect(gymConflict?.conflict.id).toBe('sch-gym');
		expect(gymConflict?.overlappingDisplayIds).toEqual(['disp-gym']);

		// Back-to-back window starting exactly at previous endAt -> allowed!
		const backToBack = findSameScopeScheduleConflict(
			{
				targetScope: 'displays',
				displayIds: ['disp-gym'],
				startAt: dec18End,
				endAt: dec18Next
			},
			existing
		);
		expect(backToBack).toBeNull();

		// Updating the same schedule (same id) does not conflict with itself
		const selfUpdate = findSameScopeScheduleConflict(
			{
				id: 'sch-gym',
				targetScope: 'displays',
				displayIds: ['disp-gym'],
				startAt: dec18Start,
				endAt: dec18Next
			},
			existing
		);
		expect(selfUpdate).toBeNull();
	});

	it('resolves display-specific schedule > All Displays schedule > Default Active at exact boundaries', () => {
		const defaultPl = {
			playlistId: 'pl-default',
			playlistName: 'Main Lobby',
			slides: [
				{
					id: 's-def',
					kind: 'leaderboard_houses' as const,
					title: 'House Points',
					durationSec: 10,
					enabled: true
				}
			]
		};
		const dec15 = parseTaipeiDateTimeLocal('2026-12-15T00:00');
		const dec25 = parseTaipeiDateTimeLocal('2026-12-25T23:59');
		const dec18Start = parseTaipeiDateTimeLocal('2026-12-18T08:00');
		const dec18End = parseTaipeiDateTimeLocal('2026-12-18T15:00');

		const schedules = [
			{
				id: 'sch-christmas',
				playlistId: 'pl-xmas',
				playlistName: 'Christmas Week',
				targetScope: 'all' as const,
				displayIds: [] as string[],
				startAt: dec15,
				endAt: dec25,
				slides: [
					{
						id: 's-xmas',
						kind: 'image' as const,
						title: 'xmas.png',
						driveFileId: 'drv-xmas',
						durationSec: 6,
						enabled: true
					}
				]
			},
			{
				id: 'sch-sports',
				playlistId: 'pl-sports',
				playlistName: 'Sports Day',
				targetScope: 'displays' as const,
				displayIds: ['disp-gym'],
				startAt: dec18Start,
				endAt: dec18End,
				slides: [
					{
						id: 's-sports',
						kind: 'image' as const,
						title: 'sports.png',
						driveFileId: 'drv-sports',
						durationSec: 6,
						enabled: true
					}
				]
			}
		];

		// Before any schedule -> default
		const before = resolveActivePlaylistForDisplay({
			displayId: 'disp-gym',
			defaultPlaylist: defaultPl,
			schedules,
			nowMs: dec15 - 1
		});
		expect(before.source).toBe('default');
		expect(before.playlistId).toBe('pl-default');

		// Exactly at All Displays start -> Christmas Week
		const atAllStart = resolveActivePlaylistForDisplay({
			displayId: 'disp-gym',
			defaultPlaylist: defaultPl,
			schedules,
			nowMs: dec15
		});
		expect(atAllStart.source).toBe('schedule');
		expect(atAllStart.playlistId).toBe('pl-xmas');

		// During overlap on Gym TV -> display-specific Sports Day wins
		const gymOverlap = resolveActivePlaylistForDisplay({
			displayId: 'disp-gym',
			defaultPlaylist: defaultPl,
			schedules,
			nowMs: dec18Start
		});
		expect(gymOverlap.source).toBe('schedule');
		expect(gymOverlap.playlistId).toBe('pl-sports');

		// Same moment on Lobby TV -> All Displays Christmas Week still plays
		const lobbyOverlap = resolveActivePlaylistForDisplay({
			displayId: 'disp-lobby',
			defaultPlaylist: defaultPl,
			schedules,
			nowMs: dec18Start
		});
		expect(lobbyOverlap.source).toBe('schedule');
		expect(lobbyOverlap.playlistId).toBe('pl-xmas');

		// Exactly at Sports Day end -> Gym TV falls back to All Displays Christmas Week
		const afterSports = resolveActivePlaylistForDisplay({
			displayId: 'disp-gym',
			defaultPlaylist: defaultPl,
			schedules,
			nowMs: dec18End
		});
		expect(afterSports.playlistId).toBe('pl-xmas');

		// Exactly at Christmas Week end -> falls back to Default Active
		const afterAll = resolveActivePlaylistForDisplay({
			displayId: 'disp-gym',
			defaultPlaylist: defaultPl,
			schedules,
			nowMs: dec25
		});
		expect(afterAll.source).toBe('default');
		expect(afterAll.playlistId).toBe('pl-default');

		expect(classifyScheduleStatus(schedules[1], dec18Start - 1)).toBe('upcoming');
		expect(classifyScheduleStatus(schedules[1], dec18Start)).toBe('live');
		expect(classifyScheduleStatus(schedules[1], dec18End)).toBe('past');
	});
});
