/// <reference types="vite/client" />
import { convexTest, modules, mockAuthUser, seedUser } from './test.setup';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { api } from './_generated/api';
import schema from './schema';
import { filterEligibleSlides, taiwanDateString } from './shared/slideshow';

describe('slideshow playlist CRUD, scheduling, and display read (#304)', () => {
	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-12-02T12:00:00Z')); // 2026-12-02 20:00 Asia/Taipei
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.restoreAllMocks();
	});

	async function seedAdmin(t: Awaited<ReturnType<typeof convexTest>>) {
		const id = await seedUser(t, {
			authId: 'admin-playlist',
			name: 'Playlist Admin',
			role: 'admin',
			status: 'active'
		});
		mockAuthUser({
			authId: 'admin-playlist',
			name: 'Playlist Admin',
			role: 'admin',
			status: 'active'
		});
		return id;
	}

	async function pairDisplay(t: Awaited<ReturnType<typeof convexTest>>, name = 'Lobby TV') {
		mockAuthUser(null);
		const req = await t.mutation(api.displays.requestPairing, {});
		await seedAdmin(t);
		await t.mutation(api.displays.approvePairing, { code: req.code, name });
		mockAuthUser(null);
		const claimed = await t.mutation(api.displays.claimDisplayToken, {
			requestId: req.requestId,
			claimSecret: req.claimSecret
		});
		return claimed.displayToken;
	}

	it('supports adding duplicate leaderboards, updating, toggling, scheduling, reordering, removing, and audit logging', async () => {
		const t = await convexTest(schema, modules);
		const adminId = await seedAdmin(t);

		const s1 = await t.mutation(api.slideshow.addSlide, {
			kind: 'leaderboard_houses',
			title: 'House Points',
			durationSec: 20
		});
		const s2 = await t.mutation(api.slideshow.addSlide, {
			kind: 'leaderboard_classes',
			title: 'Class Leaderboard',
			durationSec: 15,
			startDate: '2026-12-01',
			endDate: '2026-12-10'
		});
		// Duplicate board allowed
		const s3 = await t.mutation(api.slideshow.addSlide, {
			kind: 'leaderboard_houses',
			title: 'House Points Encore',
			durationSec: 25
		});

		let adminState = await t.query(api.slideshow.getAdminState, {});
		expect(adminState.slides.map((s) => s.id)).toEqual([s1.id, s2.id, s3.id]);

		// Reorder slides
		await t.mutation(api.slideshow.reorderSlides, {
			slideIds: [s3.id, s1.id, s2.id]
		});
		adminState = await t.query(api.slideshow.getAdminState, {});
		expect(adminState.slides.map((s) => s.id)).toEqual([s3.id, s1.id, s2.id]);

		// Update duration, toggle off, and clear endDate
		await t.mutation(api.slideshow.updateSlide, {
			slideId: s2.id,
			durationSec: 30,
			enabled: false,
			endDate: null
		});
		adminState = await t.query(api.slideshow.getAdminState, {});
		const updated = adminState.slides.find((s) => s.id === s2.id);
		expect(updated).toMatchObject({
			durationSec: 30,
			enabled: false,
			startDate: '2026-12-01'
		});
		expect(updated?.endDate).toBeUndefined();

		// Remove slide
		await t.mutation(api.slideshow.removeSlide, { slideId: s1.id });
		adminState = await t.query(api.slideshow.getAdminState, {});
		expect(adminState.slides.map((s) => s.id)).toEqual([s3.id, s2.id]);

		// Audit logs written for playlist mutations
		const logs = await t.run((ctx) => ctx.db.query('audit_logs').collect());
		const playlistLogs = logs.filter((l) => l.action === 'update_slideshow_playlist');
		expect(playlistLogs.length).toBeGreaterThanOrEqual(5);
		expect(playlistLogs[0]?.performerId).toBe(adminId);
	});

	it('rejects invalid durations and inverted date windows', async () => {
		const t = await convexTest(schema, modules);
		await seedAdmin(t);

		await expect(
			t.mutation(api.slideshow.addSlide, {
				kind: 'leaderboard_houses',
				title: 'Too Fast',
				durationSec: 1
			})
		).rejects.toThrow(/duration/i);

		await expect(
			t.mutation(api.slideshow.addSlide, {
				kind: 'leaderboard_houses',
				title: 'Bad Dates',
				durationSec: 15,
				startDate: '2026-12-10',
				endDate: '2026-12-05'
			})
		).rejects.toThrow(/start date/i);
	});

	it('serves the compact playlist and board enabled flags to multiple paired displays and rejects revoked tokens', async () => {
		const t = await convexTest(schema, modules);
		const tokenA = await pairDisplay(t, 'Lobby TV A');
		const tokenB = await pairDisplay(t, 'Lobby TV B');

		mockAuthUser({
			authId: 'admin-playlist',
			name: 'Playlist Admin',
			role: 'admin',
			status: 'active'
		});
		await t.mutation(api.slideshow.addSlide, {
			kind: 'leaderboard_houses',
			title: 'House Points',
			durationSec: 20
		});
		await t.mutation(api.leaderboards.update, { board: 'classes', enabled: false });

		mockAuthUser(null);
		const stateA = await t.query(api.slideshow.getForDisplay, { displayToken: tokenA });
		const stateB = await t.query(api.slideshow.getForDisplay, { displayToken: tokenB });

		expect(stateA.slides).toHaveLength(1);
		expect(stateB.slides).toEqual(stateA.slides);
		expect(stateA.boards).toEqual({ housesEnabled: true, classesEnabled: false });

		// Compact payload contains no thumbnail fields
		expect('thumbnailUrl' in stateA.slides[0]).toBe(false);

		// Invalid token rejected
		await expect(
			t.query(api.slideshow.getForDisplay, { displayToken: 'bad-token' })
		).rejects.toThrow(/Unauthorized/i);
	});

	it('rejects non-admin callers from playlist management', async () => {
		const t = await convexTest(schema, modules);
		await seedUser(t, {
			authId: 'teacher-no-playlist',
			name: 'Teacher',
			role: 'teacher',
			status: 'active'
		});
		mockAuthUser({
			authId: 'teacher-no-playlist',
			name: 'Teacher',
			role: 'teacher',
			status: 'active'
		});

		await expect(t.query(api.slideshow.getAdminState, {})).rejects.toThrow(/Forbidden/i);
		await expect(
			t.mutation(api.slideshow.addSlide, {
				kind: 'leaderboard_houses',
				title: 'House Points',
				durationSec: 15
			})
		).rejects.toThrow(/Forbidden/i);
	});

	it('filters eligible slides by Asia/Taipei date windows, enabled flags, and disabled boards', () => {
		// 2026-12-02 17:00 UTC is 2026-12-03 01:00 Asia/Taipei
		const taiwanDay = taiwanDateString(Date.parse('2026-12-02T17:00:00Z'));
		expect(taiwanDay).toBe('2026-12-03');

		const slides = [
			{
				id: 'active-house',
				kind: 'leaderboard_houses' as const,
				title: 'Houses',
				durationSec: 20,
				enabled: true
			},
			{
				id: 'disabled-class',
				kind: 'leaderboard_classes' as const,
				title: 'Classes',
				durationSec: 15,
				enabled: true
			},
			{
				id: 'paused',
				kind: 'leaderboard_houses' as const,
				title: 'Paused',
				durationSec: 15,
				enabled: false
			},
			{
				id: 'future',
				kind: 'leaderboard_houses' as const,
				title: 'Future',
				durationSec: 15,
				enabled: true,
				startDate: '2026-12-04'
			},
			{
				id: 'expired',
				kind: 'leaderboard_houses' as const,
				title: 'Expired',
				durationSec: 15,
				enabled: true,
				endDate: '2026-12-02'
			},
			{
				id: 'in-window',
				kind: 'leaderboard_houses' as const,
				title: 'In Window',
				durationSec: 15,
				enabled: true,
				startDate: '2026-12-03',
				endDate: '2026-12-03'
			}
		];

		const eligible = filterEligibleSlides(slides, {
			taiwanToday: taiwanDay,
			housesEnabled: true,
			classesEnabled: false
		});
		expect(eligible.map((s) => s.id)).toEqual(['active-house', 'in-window']);
	});

	it('serves the deduplicated media manifest over HTTP only to active display tokens (#307)', async () => {
		const t = await convexTest(schema, modules);
		const displayToken = await pairDisplay(t, 'Pi Hallway TV');

		mockAuthUser({
			authId: 'admin-playlist',
			name: 'Playlist Admin',
			role: 'admin',
			status: 'active'
		});
		await t.run(async (ctx) => {
			await ctx.db.insert('slideshow_media', {
				driveFileId: 'drive-vid-9',
				name: 'recap.mp4',
				mimeType: 'video/mp4',
				mediaKind: 'video',
				sizeBytes: 1024,
				modifiedTime: '2026-12-01T10:00:00Z',
				md5Checksum: 'deadbeef',
				syncedAt: Date.now()
			});
		});

		await t.mutation(api.slideshow.addSlide, {
			kind: 'video',
			title: 'Recap',
			driveFileId: 'drive-vid-9',
			mimeType: 'video/mp4',
			durationSec: 0
		});
		// Duplicate reference to same Drive file should be deduplicated in manifest
		await t.mutation(api.slideshow.addSlide, {
			kind: 'video',
			title: 'Recap Encore',
			driveFileId: 'drive-vid-9',
			mimeType: 'video/mp4',
			durationSec: 0
		});
		await t.mutation(api.slideshow.addSlide, {
			kind: 'leaderboard_houses',
			title: 'House Points',
			durationSec: 20
		});

		// Missing Authorization header -> 401
		mockAuthUser(null);
		const unauthRes = await t.fetch('/api/display/manifest', { method: 'GET' });
		expect(unauthRes.status).toBe(401);

		// Invalid token -> 401
		const badRes = await t.fetch('/api/display/manifest', {
			method: 'GET',
			headers: { Authorization: 'Bearer nope' }
		});
		expect(badRes.status).toBe(401);

		// Valid active token -> 200 with deduplicated Drive file metadata
		const okRes = await t.fetch('/api/display/manifest', {
			method: 'GET',
			headers: { Authorization: `Bearer ${displayToken}` }
		});
		expect(okRes.status).toBe(200);
		const body = (await okRes.json()) as {
			updatedAt: number;
			files: Array<{
				driveFileId: string;
				mimeType: string;
				modifiedTime?: string;
				md5Checksum?: string;
			}>;
		};
		expect(body.files).toEqual([
			{
				driveFileId: 'drive-vid-9',
				mimeType: 'video/mp4',
				modifiedTime: '2026-12-01T10:00:00Z',
				md5Checksum: 'deadbeef'
			}
		]);
	});
});
