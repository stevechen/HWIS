/// <reference types="vite/client" />
import { convexTest, modules, mockAuthUser, seedUser } from './test.setup';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { api } from './_generated/api';
import schema from './schema';
import {
	normalizePlaylistSlides,
	parseTaipeiDateTimeLocal,
	urlSlideCacheKey
} from './shared/slideshow';

describe('slideshow multi-playlist library, migration, and display read (#311)', () => {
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

	it('creates, updates, renames, duplicates, switches Global Default, and deletes playlists with audit logs', async () => {
		const t = await convexTest(schema, modules);
		const adminId = await seedAdmin(t);

		// First saved playlist automatically becomes Global Default
		const lobby = await t.mutation(api.slideshow.savePlaylist, {
			name: 'Main Lobby',
			slides: [
				{
					kind: 'leaderboard_houses',
					title: 'House Points',
					durationSec: 10
				},
				{
					kind: 'leaderboard_classes',
					title: 'Class Leaderboard',
					durationSec: 12
				}
			]
		});
		expect(lobby.isDefault).toBe(true);
		expect(lobby.name).toBe('Main Lobby');
		expect(lobby.slides).toHaveLength(2);

		// Duplicate playlist creates a non-default copy
		const copy = await t.mutation(api.slideshow.duplicatePlaylist, {
			playlistId: lobby._id,
			name: 'Sports Day'
		});
		expect(copy.isDefault).toBe(false);
		expect(copy.name).toBe('Sports Day');
		expect(copy.slides.map((s) => s.kind)).toEqual(['leaderboard_houses', 'leaderboard_classes']);

		// Rename playlist
		await t.mutation(api.slideshow.renamePlaylist, {
			playlistId: copy._id,
			name: 'Winter Festival'
		});

		// Reorder and update duration via savePlaylist
		await t.mutation(api.slideshow.savePlaylist, {
			playlistId: lobby._id,
			name: 'Main Lobby',
			slides: [
				{
					id: lobby.slides[1].id,
					kind: 'leaderboard_classes',
					title: 'Class Leaderboard',
					durationSec: 15
				},
				{
					id: lobby.slides[0].id,
					kind: 'leaderboard_houses',
					title: 'House Points',
					durationSec: 10
				}
			]
		});

		let adminState = await t.query(api.slideshow.getAdminState, {});
		expect(adminState.playlists.map((p) => ({ name: p.name, isDefault: p.isDefault }))).toEqual([
			{ name: 'Main Lobby', isDefault: true },
			{ name: 'Winter Festival', isDefault: false }
		]);
		expect(adminState.playlists[0].slides.map((s) => s.kind)).toEqual([
			'leaderboard_classes',
			'leaderboard_houses'
		]);

		// Switch Global Default to Winter Festival, then delete Main Lobby
		await t.mutation(api.slideshow.setGlobalDefaultPlaylist, {
			playlistId: copy._id
		});
		await t.mutation(api.slideshow.deletePlaylist, {
			playlistId: lobby._id
		});

		adminState = await t.query(api.slideshow.getAdminState, {});
		expect(adminState.playlists).toHaveLength(1);
		expect(adminState.playlists[0]).toMatchObject({
			_id: copy._id,
			name: 'Winter Festival',
			isDefault: true
		});

		// Audit logs recorded
		const logs = await t.run((ctx) => ctx.db.query('audit_logs').collect());
		const actions = new Set(logs.map((l) => l.action));
		expect(actions.has('save_slideshow_playlist')).toBe(true);
		expect(actions.has('set_default_slideshow_playlist')).toBe(true);
		expect(actions.has('delete_slideshow_playlist')).toBe(true);
		expect(logs.some((l) => l.performerId === adminId)).toBe(true);
	});

	it('enforces empty-draft, non-empty Global Default, duplicate-item, and deletion guards', async () => {
		const t = await convexTest(schema, modules);
		await seedAdmin(t);

		// First playlist becomes Global Default -> cannot be empty
		await expect(
			t.mutation(api.slideshow.savePlaylist, {
				name: 'Empty First',
				slides: []
			})
		).rejects.toThrow(/at least one/i);

		const defaultPl = await t.mutation(api.slideshow.savePlaylist, {
			name: 'Default Playlist',
			slides: [{ kind: 'leaderboard_houses', title: 'House Points', durationSec: 10 }]
		});

		// Empty non-default draft IS allowed
		const draft = await t.mutation(api.slideshow.savePlaylist, {
			name: 'Draft Loop',
			slides: []
		});
		expect(draft.isDefault).toBe(false);
		expect(draft.slides).toEqual([]);

		// Cannot promote an empty draft to Global Default
		await expect(
			t.mutation(api.slideshow.setGlobalDefaultPlaylist, { playlistId: draft._id })
		).rejects.toThrow(/at least one/i);

		// Cannot save 0 slides on the Global Default
		await expect(
			t.mutation(api.slideshow.savePlaylist, {
				playlistId: defaultPl._id,
				name: 'Default Playlist',
				slides: []
			})
		).rejects.toThrow(/at least one/i);

		// Cannot delete the Global Default
		await expect(
			t.mutation(api.slideshow.deletePlaylist, { playlistId: defaultPl._id })
		).rejects.toThrow(/default/i);

		// Rejects duplicate items & invalid durations
		await expect(
			t.mutation(api.slideshow.savePlaylist, {
				name: 'Bad Dup',
				slides: [
					{ kind: 'leaderboard_houses', title: 'House Points', durationSec: 10 },
					{ kind: 'leaderboard_houses', title: 'House Points 2', durationSec: 10 }
				]
			})
		).rejects.toThrow(/duplicate/i);

		await expect(
			t.mutation(api.slideshow.savePlaylist, {
				name: 'Bad Duration',
				slides: [{ kind: 'leaderboard_houses', title: 'House Points', durationSec: 2 }]
			})
		).rejects.toThrow(/duration/i);
	});

	it('migrates a legacy key="default" playlist transparently with deduplication and no legacy dates', async () => {
		const t = await convexTest(schema, modules);
		await seedAdmin(t);

		const legacyId = await t.run(async (ctx) =>
			ctx.db.insert('slideshow_playlists', {
				key: 'default',
				slides: [
					{
						id: 'legacy-paused',
						kind: 'leaderboard_classes',
						title: 'Paused Classes',
						durationSec: 20,
						enabled: false
					},
					{
						id: 'legacy-house-1',
						kind: 'leaderboard_houses',
						title: 'House Points',
						durationSec: 20,
						enabled: true,
						startDate: '2026-12-01',
						endDate: '2026-12-31'
					},
					{
						id: 'legacy-house-dup',
						kind: 'leaderboard_houses',
						title: 'House Points Encore',
						durationSec: 25,
						enabled: true
					}
				],
				updatedAt: 123456
			})
		);

		const adminState = await t.query(api.slideshow.getAdminState, {});
		expect(adminState.playlists).toHaveLength(1);
		expect(adminState.playlists[0]).toMatchObject({
			_id: legacyId,
			name: 'Default Playlist',
			isDefault: true
		});
		expect(adminState.playlists[0].slides).toHaveLength(1);
		expect(adminState.playlists[0].slides[0]).toMatchObject({
			id: 'legacy-house-1',
			kind: 'leaderboard_houses',
			durationSec: 20,
			enabled: true
		});
		expect('startDate' in adminState.playlists[0].slides[0]).toBe(false);
		expect('endDate' in adminState.playlists[0].slides[0]).toBe(false);
	});

	it('serves the compact Global Default playlist and board flags to paired displays and rejects revoked tokens', async () => {
		const t = await convexTest(schema, modules);
		const tokenA = await pairDisplay(t, 'Lobby TV A');
		const tokenB = await pairDisplay(t, 'Lobby TV B');

		mockAuthUser({
			authId: 'admin-playlist',
			name: 'Playlist Admin',
			role: 'admin',
			status: 'active'
		});
		await t.mutation(api.slideshow.savePlaylist, {
			name: 'Default Playlist',
			slides: [{ kind: 'leaderboard_houses', title: 'House Points', durationSec: 10 }]
		});
		await t.mutation(api.leaderboards.update, { board: 'classes', enabled: false });

		mockAuthUser(null);
		const stateA = await t.query(api.slideshow.getForDisplay, { displayToken: tokenA });
		const stateB = await t.query(api.slideshow.getForDisplay, { displayToken: tokenB });

		expect(stateA.slides).toHaveLength(1);
		expect(stateB.slides).toEqual(stateA.slides);
		expect(stateA.boards).toEqual({ housesEnabled: true, classesEnabled: false });
		expect('thumbnailUrl' in stateA.slides[0]).toBe(false);

		await expect(
			t.query(api.slideshow.getForDisplay, { displayToken: 'bad-token' })
		).rejects.toThrow(/Unauthorized/i);
	});

	it('exposes driveLastSyncedAt so paired displays can react to media sync completion', async () => {
		const t = await convexTest(schema, modules);
		const displayToken = await pairDisplay(t, 'Live Sync TV');

		const before = await t.query(api.slideshow.getForDisplay, { displayToken });
		expect(before.driveLastSyncedAt).toBeNull();

		const syncedAt = Date.now();
		await t.run(async (ctx) => {
			await ctx.db.insert('settings', {
				key: 'slideshow.driveLastSyncedAt',
				value: String(syncedAt),
				updatedAt: syncedAt
			});
		});

		const after = await t.query(api.slideshow.getForDisplay, { displayToken });
		expect(after.driveLastSyncedAt).toBe(syncedAt);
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
			t.mutation(api.slideshow.savePlaylist, {
				name: 'Nope',
				slides: [{ kind: 'leaderboard_houses', title: 'House Points', durationSec: 10 }]
			})
		).rejects.toThrow(/Forbidden/i);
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

		await t.mutation(api.slideshow.savePlaylist, {
			name: 'Default Playlist',
			slides: [
				{
					kind: 'video',
					title: 'Recap',
					driveFileId: 'drive-vid-9',
					mimeType: 'video/mp4',
					durationSec: 0
				},
				{
					kind: 'leaderboard_houses',
					title: 'House Points',
					durationSec: 10
				}
			]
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

	it('assigns per-display Default Active playlists, isolates TV reads, and protects assigned playlists (#313)', async () => {
		const t = await convexTest(schema, modules);
		const tokenLobby = await pairDisplay(t, 'Main Lobby TV');
		const tokenGym = await pairDisplay(t, 'Gym TV');

		mockAuthUser({
			authId: 'admin-playlist',
			name: 'Playlist Admin',
			role: 'admin',
			status: 'active'
		});
		const displays = await t.query(api.displays.list, {});
		const gymDisplay = displays.find((d) => d.name === 'Gym TV')!;

		const defaultPl = await t.mutation(api.slideshow.savePlaylist, {
			name: 'Default Lobby',
			slides: [{ kind: 'leaderboard_houses', title: 'House Points', durationSec: 10 }]
		});
		const gymPl = await t.mutation(api.slideshow.savePlaylist, {
			name: 'Gym Loop',
			slides: [{ kind: 'leaderboard_classes', title: 'Class Leaderboard', durationSec: 12 }]
		});
		const emptyDraft = await t.mutation(api.slideshow.savePlaylist, {
			name: 'Empty Draft',
			slides: []
		});

		// Rejects assigning an empty draft to a display
		await expect(
			t.mutation(api.displays.setDefaultPlaylist, {
				displayId: gymDisplay._id,
				playlistId: emptyDraft._id
			})
		).rejects.toThrow(/at least one/i);

		// Assign Gym Loop to Gym TV; Main Lobby TV inherits Global Default
		await t.mutation(api.displays.setDefaultPlaylist, {
			displayId: gymDisplay._id,
			playlistId: gymPl._id
		});

		// Cannot delete or empty a playlist assigned as an active display's default
		await expect(
			t.mutation(api.slideshow.deletePlaylist, { playlistId: gymPl._id })
		).rejects.toThrow(/Gym TV/i);
		await expect(
			t.mutation(api.slideshow.savePlaylist, {
				playlistId: gymPl._id,
				name: 'Gym Loop',
				slides: []
			})
		).rejects.toThrow(/Gym TV/i);

		// Live TVs receive their respective playlists
		mockAuthUser(null);
		const lobbyPayload = await t.query(api.slideshow.getForDisplay, { displayToken: tokenLobby });
		const gymPayload = await t.query(api.slideshow.getForDisplay, { displayToken: tokenGym });

		expect(lobbyPayload.playlistId).toBe(defaultPl._id);
		expect(lobbyPayload.slides.map((s) => s.kind)).toEqual(['leaderboard_houses']);
		expect(gymPayload.playlistId).toBe(gymPl._id);
		expect(gymPayload.slides.map((s) => s.kind)).toEqual(['leaderboard_classes']);

		// Resetting Gym TV back to inherit Global Default (null) unblocks deletion of Gym Loop
		mockAuthUser({
			authId: 'admin-playlist',
			name: 'Playlist Admin',
			role: 'admin',
			status: 'active'
		});
		await t.mutation(api.displays.setDefaultPlaylist, {
			displayId: gymDisplay._id,
			playlistId: null
		});
		await t.mutation(api.slideshow.deletePlaylist, { playlistId: gymPl._id });

		// Revoked display cannot have its default playlist reassigned
		await t.mutation(api.displays.revoke, { displayId: gymDisplay._id });
		await expect(
			t.mutation(api.displays.setDefaultPlaylist, {
				displayId: gymDisplay._id,
				playlistId: defaultPl._id
			})
		).rejects.toThrow(/revoked|active/i);
	});

	it('creates, updates, deletes schedules with conflict rules, guards scheduled playlists, and scopes getForDisplay (#314)', async () => {
		const t = await convexTest(schema, modules);
		// System time is 2026-12-02 20:00 Asia/Taipei
		const tokenLobby = await pairDisplay(t, 'Lobby TV');
		const tokenGym = await pairDisplay(t, 'Gym TV');

		mockAuthUser({
			authId: 'admin-playlist',
			name: 'Playlist Admin',
			role: 'admin',
			status: 'active'
		});
		const displays = await t.query(api.displays.list, {});
		const lobbyId = displays.find((d) => d.name === 'Lobby TV')!._id;
		const gymId = displays.find((d) => d.name === 'Gym TV')!._id;

		const defaultPl = await t.mutation(api.slideshow.savePlaylist, {
			name: 'Default Loop',
			slides: [{ kind: 'leaderboard_houses', title: 'House Points', durationSec: 10 }]
		});
		const xmasPl = await t.mutation(api.slideshow.savePlaylist, {
			name: 'Christmas Week',
			slides: [{ kind: 'leaderboard_classes', title: 'Class Leaderboard', durationSec: 10 }]
		});
		const sportsPl = await t.mutation(api.slideshow.savePlaylist, {
			name: 'Sports Day',
			slides: [
				{
					kind: 'image',
					title: 'sports.png',
					driveFileId: 'drv-sports',
					mimeType: 'image/png',
					durationSec: 6
				}
			]
		});
		const emptyDraft = await t.mutation(api.slideshow.savePlaylist, {
			name: 'Empty Draft',
			slides: []
		});

		const dec15 = parseTaipeiDateTimeLocal('2026-12-15T00:00');
		const dec25 = parseTaipeiDateTimeLocal('2026-12-25T23:59');
		const dec18Start = parseTaipeiDateTimeLocal('2026-12-18T08:00');
		const dec18End = parseTaipeiDateTimeLocal('2026-12-18T15:00');

		// Rejects empty playlist or inverted window
		await expect(
			t.mutation(api.slideshow.createSchedule, {
				playlistId: emptyDraft._id,
				targetScope: 'all',
				displayIds: [],
				startAt: dec15,
				endAt: dec25
			})
		).rejects.toThrow(/at least one/i);
		await expect(
			t.mutation(api.slideshow.createSchedule, {
				playlistId: xmasPl._id,
				targetScope: 'all',
				displayIds: [],
				startAt: dec25,
				endAt: dec15
			})
		).rejects.toThrow(/before end/i);

		// Create All Displays schedule
		const allSch = await t.mutation(api.slideshow.createSchedule, {
			playlistId: xmasPl._id,
			targetScope: 'all',
			displayIds: [],
			startAt: dec15,
			endAt: dec25
		});

		// Second overlapping All Displays schedule is blocked with conflict message
		await expect(
			t.mutation(api.slideshow.createSchedule, {
				playlistId: sportsPl._id,
				targetScope: 'all',
				displayIds: [],
				startAt: dec18Start,
				endAt: dec18End
			})
		).rejects.toThrow(/Christmas Week/i);

		// Display-specific schedule overlapping All Displays on Gym TV IS allowed
		const gymSch = await t.mutation(api.slideshow.createSchedule, {
			playlistId: sportsPl._id,
			targetScope: 'displays',
			displayIds: [gymId],
			startAt: dec18Start,
			endAt: dec18End
		});

		// Second display-specific schedule overlapping Gym TV is blocked
		await expect(
			t.mutation(api.slideshow.createSchedule, {
				playlistId: defaultPl._id,
				targetScope: 'displays',
				displayIds: [lobbyId, gymId],
				startAt: parseTaipeiDateTimeLocal('2026-12-18T10:00'),
				endAt: parseTaipeiDateTimeLocal('2026-12-18T16:00')
			})
		).rejects.toThrow(/Sports Day/i);

		// Scheduled playlist cannot be deleted or emptied while upcoming/active
		await expect(
			t.mutation(api.slideshow.deletePlaylist, { playlistId: sportsPl._id })
		).rejects.toThrow(/schedule/i);
		await expect(
			t.mutation(api.slideshow.savePlaylist, {
				playlistId: sportsPl._id,
				name: 'Sports Day',
				slides: []
			})
		).rejects.toThrow(/schedule/i);

		// getForDisplay scopes schedules per display (Lobby sees All Displays only; Gym sees both)
		mockAuthUser(null);
		const lobbyState = await t.query(api.slideshow.getForDisplay, { displayToken: tokenLobby });
		const gymState = await t.query(api.slideshow.getForDisplay, { displayToken: tokenGym });
		expect(lobbyState.schedules.map((s) => s.id)).toEqual([allSch._id]);
		expect(gymState.schedules.map((s) => s.id).sort()).toEqual([allSch._id, gymSch._id].sort());

		// Expired schedule allows deleting its unused playlist and cleans up the expired schedule
		mockAuthUser({
			authId: 'admin-playlist',
			name: 'Playlist Admin',
			role: 'admin',
			status: 'active'
		});
		const pastStart = parseTaipeiDateTimeLocal('2026-11-01T08:00');
		const pastEnd = parseTaipeiDateTimeLocal('2026-11-01T10:00');
		await t.mutation(api.slideshow.updateSchedule, {
			scheduleId: gymSch._id,
			playlistId: sportsPl._id,
			targetScope: 'displays',
			displayIds: [gymId],
			startAt: pastStart,
			endAt: pastEnd
		});
		await t.mutation(api.slideshow.deletePlaylist, { playlistId: sportsPl._id });
		const adminState = await t.query(api.slideshow.getAdminState, {});
		expect(adminState.schedules.some((s) => s._id === gymSch._id)).toBe(false);

		// Delete remaining schedule cleanly
		await t.mutation(api.slideshow.deleteSchedule, { scheduleId: allSch._id });
		const afterDel = await t.query(api.slideshow.getAdminState, {});
		expect(afterDel.schedules).toHaveLength(0);
	});

	it('scopes /api/display/manifest per display to Default Active + active/upcoming schedules and excludes expired or other displays (#315)', async () => {
		const t = await convexTest(schema, modules);
		// System time is 2026-12-02 20:00 Asia/Taipei
		const tokenLobby = await pairDisplay(t, 'Lobby TV');
		const tokenGym = await pairDisplay(t, 'Gym TV');

		mockAuthUser({
			authId: 'admin-playlist',
			name: 'Playlist Admin',
			role: 'admin',
			status: 'active'
		});
		const displays = await t.query(api.displays.list, {});
		const lobbyId = displays.find((d) => d.name === 'Lobby TV')!._id;
		const gymId = displays.find((d) => d.name === 'Gym TV')!._id;

		await t.run(async (ctx) => {
			for (const [id, name] of [
				['drv-default', 'default.png'],
				['drv-gym-default', 'gym-default.png'],
				['drv-upcoming-all', 'upcoming-all.png'],
				['drv-upcoming-gym', 'upcoming-gym.mp4'],
				['drv-expired-lobby', 'expired-lobby.png']
			] as const) {
				await ctx.db.insert('slideshow_media', {
					driveFileId: id,
					name,
					mimeType: id.endsWith('gym') ? 'video/mp4' : 'image/png',
					mediaKind: id.endsWith('gym') ? 'video' : 'image',
					sizeBytes: 1000,
					modifiedTime: '2026-12-01T00:00:00Z',
					syncedAt: Date.now()
				});
			}
		});

		await t.mutation(api.slideshow.savePlaylist, {
			name: 'Global Default',
			slides: [{ kind: 'image', title: 'default.png', driveFileId: 'drv-default', durationSec: 6 }]
		});
		const gymDefaultPl = await t.mutation(api.slideshow.savePlaylist, {
			name: 'Gym Default',
			slides: [
				{ kind: 'image', title: 'gym-default.png', driveFileId: 'drv-gym-default', durationSec: 6 }
			]
		});
		const allUpcomingPl = await t.mutation(api.slideshow.savePlaylist, {
			name: 'All Upcoming',
			slides: [
				{
					kind: 'image',
					title: 'upcoming-all.png',
					driveFileId: 'drv-upcoming-all',
					durationSec: 6
				}
			]
		});
		const gymUpcomingPl = await t.mutation(api.slideshow.savePlaylist, {
			name: 'Gym Upcoming',
			slides: [
				{
					kind: 'video',
					title: 'upcoming-gym.mp4',
					driveFileId: 'drv-upcoming-gym',
					durationSec: 0
				}
			]
		});
		const expiredPl = await t.mutation(api.slideshow.savePlaylist, {
			name: 'Expired',
			slides: [
				{
					kind: 'image',
					title: 'expired-lobby.png',
					driveFileId: 'drv-expired-lobby',
					durationSec: 6
				}
			]
		});

		await t.mutation(api.displays.setDefaultPlaylist, {
			displayId: gymId,
			playlistId: gymDefaultPl._id
		});
		await t.mutation(api.slideshow.createSchedule, {
			playlistId: allUpcomingPl._id,
			targetScope: 'all',
			displayIds: [],
			startAt: parseTaipeiDateTimeLocal('2026-12-05T08:00'),
			endAt: parseTaipeiDateTimeLocal('2026-12-05T12:00')
		});
		await t.mutation(api.slideshow.createSchedule, {
			playlistId: gymUpcomingPl._id,
			targetScope: 'displays',
			displayIds: [gymId],
			startAt: parseTaipeiDateTimeLocal('2026-12-06T08:00'),
			endAt: parseTaipeiDateTimeLocal('2026-12-06T12:00')
		});
		await t.mutation(api.slideshow.createSchedule, {
			playlistId: expiredPl._id,
			targetScope: 'displays',
			displayIds: [lobbyId],
			startAt: parseTaipeiDateTimeLocal('2026-11-10T08:00'),
			endAt: parseTaipeiDateTimeLocal('2026-11-10T12:00')
		});

		mockAuthUser(null);
		const lobbyRes = await t.fetch('/api/display/manifest', {
			method: 'GET',
			headers: { Authorization: `Bearer ${tokenLobby}` }
		});
		const gymRes = await t.fetch('/api/display/manifest', {
			method: 'GET',
			headers: { Authorization: `Bearer ${tokenGym}` }
		});
		expect(lobbyRes.status).toBe(200);
		expect(gymRes.status).toBe(200);

		const lobbyBody = (await lobbyRes.json()) as { files: Array<{ driveFileId: string }> };
		const gymBody = (await gymRes.json()) as { files: Array<{ driveFileId: string }> };

		// Lobby TV gets Global Default + All Upcoming (excludes Gym files and expired Lobby schedule)
		expect(lobbyBody.files.map((f) => f.driveFileId).sort()).toEqual([
			'drv-default',
			'drv-upcoming-all'
		]);
		// Gym TV gets Gym Default + All Upcoming + Gym Upcoming (excludes Global Default & expired)
		expect(gymBody.files.map((f) => f.driveFileId).sort()).toEqual([
			'drv-gym-default',
			'drv-upcoming-all',
			'drv-upcoming-gym'
		]);

		// Once Drive has been synced and a file is deleted from slideshow_media, the manifest
		// omits it so the Pi daemon prunes stale cache instead of continuing to play it.
		await t.run(async (ctx) => {
			await ctx.db.insert('settings', {
				key: 'slideshow.driveLastSyncedAt',
				value: String(Date.now()),
				updatedAt: Date.now()
			});
			const row = await ctx.db
				.query('slideshow_media')
				.withIndex('by_driveFileId', (q) => q.eq('driveFileId', 'drv-upcoming-all'))
				.first();
			if (row) await ctx.db.delete(row._id);
		});
		const afterDeleteRes = await t.fetch('/api/display/manifest', {
			method: 'GET',
			headers: { Authorization: `Bearer ${tokenLobby}` }
		});
		const afterDeleteBody = (await afterDeleteRes.json()) as {
			files: Array<{ driveFileId: string }>;
		};
		expect(afterDeleteBody.files.map((f) => f.driveFileId)).toEqual(['drv-default']);
	});

	it('getForDisplay returns the soonest-ending live schedule even with many further-future schedules across displays', async () => {
		const t = await convexTest(schema, modules);
		const tokenLobby = await pairDisplay(t, 'Lobby TV');
		const _tokenGym = await pairDisplay(t, 'Gym TV');

		mockAuthUser({
			authId: 'admin-playlist',
			name: 'Playlist Admin',
			role: 'admin',
			status: 'active'
		});
		const displays = await t.query(api.displays.list, {});
		const lobbyId = displays.find((d) => d.name === 'Lobby TV')!._id;
		const gymId = displays.find((d) => d.name === 'Gym TV')!._id;

		const defaultPl = await t.mutation(api.slideshow.savePlaylist, {
			name: 'Default Loop',
			slides: [{ kind: 'leaderboard_houses', title: 'House Points', durationSec: 10 }]
		});
		const futurePlAll = await t.mutation(api.slideshow.savePlaylist, {
			name: 'Future All',
			slides: [{ kind: 'leaderboard_classes', title: 'Class Points', durationSec: 10 }]
		});
		const futurePlGym = await t.mutation(api.slideshow.savePlaylist, {
			name: 'Future Gym',
			slides: [{ kind: 'leaderboard_houses', title: 'Gym House Points', durationSec: 10 }]
		});

		// System time is 2026-12-02 20:00 Asia/Taipei
		const now = parseTaipeiDateTimeLocal('2026-12-02T20:00');
		const liveEnd = parseTaipeiDateTimeLocal('2026-12-02T21:00');
		const farFutureStart = parseTaipeiDateTimeLocal('2026-12-10T08:00');

		// Currently live schedule ending soon on Lobby TV
		const liveSch = await t.mutation(api.slideshow.createSchedule, {
			playlistId: defaultPl._id,
			targetScope: 'displays',
			displayIds: [lobbyId],
			startAt: now - 3600_000,
			endAt: liveEnd
		});

		// Create 25 non-overlapping further-future schedules across All Displays and Gym TV
		for (let i = 0; i < 25; i++) {
			const slotStart = farFutureStart + i * 3600_000;
			const slotEnd = farFutureStart + (i + 1) * 3600_000;
			await t.mutation(api.slideshow.createSchedule, {
				playlistId: i % 2 === 0 ? futurePlAll._id : futurePlGym._id,
				targetScope: i % 2 === 0 ? 'all' : 'displays',
				displayIds: i % 2 === 0 ? [] : [gymId],
				startAt: slotStart,
				endAt: slotEnd
			});
		}

		mockAuthUser(null);
		const lobbyState = await t.query(api.slideshow.getForDisplay, { displayToken: tokenLobby });
		expect(lobbyState.schedules.map((s) => s.id)).toContain(liveSch._id);
		expect(lobbyState.schedules.find((s) => s.id === liveSch._id)).toBeDefined();
	});

	it('deletePlaylist refuses deleting a playlist with an active schedule even with 205 past schedules; createSchedule enforces MAX_SCHEDULES cap', async () => {
		const t = await convexTest(schema, modules);
		await pairDisplay(t, 'Lobby TV');

		mockAuthUser({
			authId: 'admin-playlist',
			name: 'Playlist Admin',
			role: 'admin',
			status: 'active'
		});
		const displays = await t.query(api.displays.list, {});
		const lobbyId = displays.find((d) => d.name === 'Lobby TV')!._id;

		await t.mutation(api.slideshow.savePlaylist, {
			name: 'Default Loop',
			slides: [{ kind: 'leaderboard_houses', title: 'House Points', durationSec: 10 }]
		});
		const activePl = await t.mutation(api.slideshow.savePlaylist, {
			name: 'Active Playlist',
			slides: [{ kind: 'leaderboard_classes', title: 'Class Leaderboard', durationSec: 10 }]
		});
		const manyPl = await t.mutation(api.slideshow.savePlaylist, {
			name: 'Many Schedules Base',
			slides: [{ kind: 'leaderboard_houses', title: 'Many', durationSec: 10 }]
		});

		// System time is 2026-12-02 20:00 Asia/Taipei
		const now = parseTaipeiDateTimeLocal('2026-12-02T20:00');
		const liveEnd = parseTaipeiDateTimeLocal('2026-12-02T21:00');
		const pastStart = parseTaipeiDateTimeLocal('2026-10-01T08:00');
		const expiredUpdateStart = parseTaipeiDateTimeLocal('2026-11-15T08:00');
		const expiredUpdateEnd = parseTaipeiDateTimeLocal('2026-11-15T10:00');

		// Create an active schedule on activePl
		const activeSch = await t.mutation(api.slideshow.createSchedule, {
			playlistId: activePl._id,
			targetScope: 'displays',
			displayIds: [lobbyId],
			startAt: now - 3600_000,
			endAt: liveEnd
		});

		// Seed 205 expired schedules directly on activePl (beyond MAX_SCHEDULES)
		await t.run(async (ctx) => {
			for (let i = 0; i < 205; i++) {
				await ctx.db.insert('slideshow_schedules', {
					playlistId: activePl._id,
					targetScope: 'displays',
					displayIds: [lobbyId],
					startAt: pastStart + i * 60_000,
					endAt: pastStart + (i + 1) * 60_000,
					createdAt: pastStart,
					updatedAt: pastStart
				});
			}
		});

		// deletePlaylist must still refuse because activeSch is active on activePl
		await expect(
			t.mutation(api.slideshow.deletePlaylist, { playlistId: activePl._id })
		).rejects.toThrow(/schedule/i);

		// Expire the active schedule (non-overlapping past slot) so deletion becomes allowed
		await t.mutation(api.slideshow.updateSchedule, {
			scheduleId: activeSch._id,
			playlistId: activePl._id,
			targetScope: 'displays',
			displayIds: [lobbyId],
			startAt: expiredUpdateStart,
			endAt: expiredUpdateEnd
		});

		await t.mutation(api.slideshow.deletePlaylist, { playlistId: activePl._id });

		// Seed remaining active/upcoming schedules up to MAX_SCHEDULES (200)
		// (only active/upcoming rows count toward the 200 cap)
		await t.run(async (ctx) => {
			for (let i = 0; i < 200; i++) {
				await ctx.db.insert('slideshow_schedules', {
					playlistId: manyPl._id,
					targetScope: 'all',
					displayIds: [],
					startAt: now + (i + 1) * 3600_000,
					endAt: now + (i + 2) * 3600_000,
					createdAt: now,
					updatedAt: now
				});
			}
		});

		const overflowPl = await t.mutation(api.slideshow.savePlaylist, {
			name: 'Overflow',
			slides: [{ kind: 'leaderboard_houses', title: 'Overflow', durationSec: 10 }]
		});
		await expect(
			t.mutation(api.slideshow.createSchedule, {
				playlistId: overflowPl._id,
				targetScope: 'all',
				displayIds: [],
				startAt: now + 300 * 3600_000,
				endAt: now + 301 * 3600_000
			})
		).rejects.toThrow(/Cannot have more than 200 active or upcoming schedules/);
	});

	it('rejects active ESL-only admin from slideshow admin operations', async () => {
		const t = await convexTest(schema, modules);
		await pairDisplay(t, 'Lobby TV');

		await seedUser(t, {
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
		const displays = await t.query(api.displays.list, {});
		const lobbyId = displays.find((d) => d.name === 'Lobby TV')!._id;
		const pl = await t.mutation(api.slideshow.savePlaylist, {
			name: 'Admin Playlist',
			slides: [{ kind: 'leaderboard_houses', title: 'House Points', durationSec: 10 }]
		});

		await seedUser(t, {
			authId: 'esl-admin',
			name: 'ESL Admin',
			role: 'teacher',
			status: 'active',
			departmentRoles: { esl: 'admin' }
		});
		mockAuthUser({
			authId: 'esl-admin',
			name: 'ESL Admin',
			role: 'teacher',
			status: 'active',
			departmentRoles: { esl: 'admin' }
		});

		await expect(t.query(api.slideshow.getAdminState, {})).rejects.toThrow(/Forbidden/i);
		await expect(
			t.mutation(api.slideshow.savePlaylist, {
				name: 'ESL Playlist',
				slides: [{ kind: 'leaderboard_houses', title: 'House Points', durationSec: 10 }]
			})
		).rejects.toThrow(/Forbidden/i);
		await expect(
			t.mutation(api.slideshow.createSchedule, {
				playlistId: pl._id,
				targetScope: 'displays',
				displayIds: [lobbyId],
				startAt: parseTaipeiDateTimeLocal('2026-12-15T08:00'),
				endAt: parseTaipeiDateTimeLocal('2026-12-15T12:00')
			})
		).rejects.toThrow(/Forbidden/i);
	});

	it('normalizePlaylistSlides disambiguates duplicate IDs and getAdminState sourceMissing is false when >200 media rows exist', async () => {
		const normalized = normalizePlaylistSlides([
			{ id: 'slide_2', kind: 'leaderboard_houses', title: 'First', durationSec: 10 },
			{ id: 'slide_2', kind: 'leaderboard_classes', title: 'Second', durationSec: 10 }
		]);
		expect(normalized[0].id).toBe('slide_2');
		expect(normalized[1].id).toBe('slide_2_1');

		const t = await convexTest(schema, modules);
		await seedAdmin(t);

		const pl = await t.mutation(api.slideshow.savePlaylist, {
			name: 'Duplicate ID Test',
			slides: [
				{ id: 'same-id', kind: 'leaderboard_houses', title: 'First', durationSec: 10 },
				{ id: 'same-id', kind: 'leaderboard_classes', title: 'Second', durationSec: 10 }
			]
		});
		expect(pl.slides[0].id).not.toBe(pl.slides[1].id);
		expect(pl.slides[0].id).toBe('same-id');

		// Insert 250 media rows (past the old 200 take limit)
		await t.run(async (ctx) => {
			for (let i = 0; i < 250; i++) {
				await ctx.db.insert('slideshow_media', {
					driveFileId: `drive-${i}`,
					name: `media-${i}.png`,
					mimeType: 'image/png',
					mediaKind: 'image',
					sizeBytes: 1000,
					modifiedTime: '2026-12-01T00:00:00Z',
					syncedAt: Date.now()
				});
			}
			await ctx.db.insert('settings', {
				key: 'slideshow.driveLastSyncedAt',
				value: String(Date.now()),
				updatedAt: Date.now()
			});
		});

		const mediaPl = await t.mutation(api.slideshow.savePlaylist, {
			name: 'Media Ref Test',
			slides: [
				{
					kind: 'image',
					title: 'Referenced Media Past 200',
					driveFileId: 'drive-240',
					mimeType: 'image/png',
					durationSec: 6
				}
			]
		});

		const adminState = await t.query(api.slideshow.getAdminState, {});
		const mediaSlide = adminState.playlists.find((p) => p._id === mediaPl._id)?.slides[0];
		expect(mediaSlide).toBeDefined();
		expect(mediaSlide?.sourceMissing).toBe(false);
	});
});

describe('slideshow Web URLs library and playlist integration', () => {
	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-12-02T12:00:00Z'));
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.restoreAllMocks();
	});

	async function seedAdmin(t: Awaited<ReturnType<typeof convexTest>>) {
		await seedUser(t, {
			authId: 'admin-urls',
			name: 'URL Admin',
			role: 'admin',
			status: 'active'
		});
		mockAuthUser({
			authId: 'admin-urls',
			name: 'URL Admin',
			role: 'admin',
			status: 'active'
		});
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

	it('creates, lists, validates, propagates updates to playlists, blocks in-use delete, and audits Web URLs', async () => {
		const t = await convexTest(schema, modules);
		const displayToken = await pairDisplay(t, 'Lobby TV');
		await seedAdmin(t);

		// Reject invalid protocols, loopback, and HWIS /display self-embeds
		await expect(
			t.mutation(api.slideshow.createUrl, {
				title: 'Insecure Link',
				url: 'http://student-work.example.com'
			})
		).rejects.toThrow(/https:\/\//i);

		await expect(
			t.mutation(api.slideshow.createUrl, {
				title: 'Loopback',
				url: 'https://127.0.0.1:8080/demo'
			})
		).rejects.toThrow(/loopback/i);

		await expect(
			t.mutation(api.slideshow.createUrl, {
				title: 'Recursive Display',
				url: 'https://hwis.vercel.app/display/slideshow'
			})
		).rejects.toThrow(/cannot embed hwis display/i);

		// Create first URL
		const created = await t.mutation(api.slideshow.createUrl, {
			title: 'Grade 8 Art Showcase',
			url: 'https://art.example.com/grade8/exhibit?embed=1',
			note: 'Submitted by Ms. Lin'
		});
		expect(created).toMatchObject({
			title: 'Grade 8 Art Showcase',
			url: 'https://art.example.com/grade8/exhibit?embed=1',
			note: 'Submitted by Ms. Lin'
		});

		// Reject duplicate normalized URL
		await expect(
			t.mutation(api.slideshow.createUrl, {
				title: 'Duplicate Art',
				url: 'https://art.example.com/grade8/exhibit?embed=1'
			})
		).rejects.toThrow(/already in the web urls library/i);

		vi.setSystemTime(new Date('2026-12-02T12:01:00Z'));
		const second = await t.mutation(api.slideshow.createUrl, {
			title: 'Coding Club Game',
			url: 'https://scratch.mit.edu/projects/123456/embed'
		});

		const list = await t.query(api.slideshow.listUrlLibrary, {});
		expect(list.map((i) => i._id)).toEqual([second!._id, created!._id]);

		// Save two playlists referencing the first URL (plus a Drive image to verify Pi manifest)
		const defaultPl = await t.mutation(api.slideshow.savePlaylist, {
			name: 'Main Lobby',
			slides: [
				{
					kind: 'url',
					title: 'Stale Client Title',
					url: 'https://art.example.com/grade8/exhibit?embed=1',
					urlId: created!._id,
					durationSec: 15
				},
				{
					kind: 'image',
					title: 'poster.png',
					driveFileId: 'drive-img-99',
					mimeType: 'image/png',
					durationSec: 6
				}
			]
		});
		// savePlaylist pulls authoritative title & url from slideshow_urls
		expect(defaultPl.slides[0]).toMatchObject({
			kind: 'url',
			title: 'Grade 8 Art Showcase',
			url: 'https://art.example.com/grade8/exhibit?embed=1',
			urlId: created!._id,
			durationSec: 15
		});

		const assemblyPl = await t.mutation(api.slideshow.savePlaylist, {
			name: 'Assembly Showcase',
			slides: [
				{
					kind: 'url',
					title: 'Grade 8 Art Showcase',
					url: 'https://art.example.com/grade8/exhibit?embed=1',
					urlId: created!._id,
					durationSec: 20
				}
			]
		});

		// Live TV display receives url slide, while Pi media manifest ignores url slides
		mockAuthUser(null);
		let displayPayload = await t.query(api.slideshow.getForDisplay, { displayToken });
		expect(displayPayload.slides[0]).toMatchObject({
			kind: 'url',
			title: 'Grade 8 Art Showcase',
			url: 'https://art.example.com/grade8/exhibit?embed=1',
			durationSec: 15
		});

		const { internal } = await import('./_generated/api');
		const manifest = await t.query(internal.slideshow.getManifestForDisplay, { displayToken });
		expect(manifest?.files.map((f) => f.driveFileId)).toEqual(['drive-img-99']);
		expect(manifest?.urls).toEqual([
			{
				cacheKey: urlSlideCacheKey({
					urlId: created!._id,
					url: 'https://art.example.com/grade8/exhibit?embed=1'
				}),
				urlId: created!._id,
				url: 'https://art.example.com/grade8/exhibit?embed=1',
				updatedAt: created!.updatedAt,
				needsThumbnail: true
			}
		]);

		// Re-authenticate as admin and test updateUrl propagation + delete guard
		await seedAdmin(t);
		await expect(
			t.mutation(api.slideshow.updateUrl, {
				urlId: created!._id,
				title: 'Conflict',
				url: second!.url
			})
		).rejects.toThrow(/already uses this url/i);

		vi.setSystemTime(new Date('2026-12-02T12:02:00Z'));
		const updatedRes = await t.mutation(api.slideshow.updateUrl, {
			urlId: created!._id,
			title: 'Grade 8 Art Final Showcase',
			url: 'https://art.example.com/grade8/final'
		});
		expect(updatedRes.updatedPlaylistCount).toBe(2);
		expect(updatedRes.item).toMatchObject({
			title: 'Grade 8 Art Final Showcase',
			url: 'https://art.example.com/grade8/final'
		});
		expect(updatedRes.item?.note).toBeUndefined();

		// Both playlists and live display read reflect the updated title & URL
		mockAuthUser(null);
		displayPayload = await t.query(api.slideshow.getForDisplay, { displayToken });
		expect(displayPayload.slides[0]).toMatchObject({
			title: 'Grade 8 Art Final Showcase',
			url: 'https://art.example.com/grade8/final',
			durationSec: 15
		});

		await seedAdmin(t);
		const adminStateAfterUpdate = await t.query(api.slideshow.getAdminState, {});
		const updatedAssembly = adminStateAfterUpdate.playlists.find((p) => p._id === assemblyPl._id);
		expect(updatedAssembly?.slides[0]).toMatchObject({
			title: 'Grade 8 Art Final Showcase',
			url: 'https://art.example.com/grade8/final',
			durationSec: 20
		});

		// Deleting while referenced is blocked with both playlist names
		await expect(t.mutation(api.slideshow.deleteUrl, { urlId: created!._id })).rejects.toThrow(
			/Main Lobby.*Assembly Showcase|Assembly Showcase.*Main Lobby/
		);

		// Remove from both playlists (replace with second URL on default so it stays non-empty)
		await t.mutation(api.slideshow.savePlaylist, {
			playlistId: defaultPl._id,
			name: 'Main Lobby',
			slides: [
				{
					kind: 'url',
					title: second!.title,
					url: second!.url,
					urlId: second!._id,
					durationSec: 15
				}
			]
		});
		await t.mutation(api.slideshow.savePlaylist, {
			playlistId: assemblyPl._id,
			name: 'Assembly Showcase',
			slides: []
		});

		// Now deletion succeeds
		const deletedRes = await t.mutation(api.slideshow.deleteUrl, { urlId: created!._id });
		expect(deletedRes).toEqual({ deleted: true });

		// Attempting to save a playlist referencing the deleted URL fails cleanly
		await expect(
			t.mutation(api.slideshow.savePlaylist, {
				playlistId: assemblyPl._id,
				name: 'Assembly Showcase',
				slides: [
					{
						kind: 'url',
						title: 'Grade 8 Art Final Showcase',
						url: 'https://art.example.com/grade8/final',
						urlId: created!._id,
						durationSec: 15
					}
				]
			})
		).rejects.toThrow(/deleted from the library/i);

		// Audit logs recorded for create, update, delete
		const logs = await t.run((ctx) => ctx.db.query('audit_logs').collect());
		const actions = new Set(logs.map((l) => l.action));
		expect(actions.has('create_slideshow_url')).toBe(true);
		expect(actions.has('update_slideshow_url')).toBe(true);
		expect(actions.has('delete_slideshow_url')).toBe(true);
	});

	it('rejects non-admin and ESL-only admin from Web URLs library queries and mutations', async () => {
		const t = await convexTest(schema, modules);
		await seedAdmin(t);
		const created = await t.mutation(api.slideshow.createUrl, {
			title: 'Student Site',
			url: 'https://showcase.example.com/site'
		});

		await seedUser(t, {
			authId: 'esl-admin-url',
			name: 'ESL Admin',
			role: 'teacher',
			status: 'active',
			departmentRoles: { esl: 'admin' }
		});
		mockAuthUser({
			authId: 'esl-admin-url',
			name: 'ESL Admin',
			role: 'teacher',
			status: 'active',
			departmentRoles: { esl: 'admin' }
		});

		await expect(t.query(api.slideshow.listUrlLibrary, {})).rejects.toThrow(/Forbidden/i);
		await expect(
			t.mutation(api.slideshow.createUrl, {
				title: 'Blocked',
				url: 'https://example.com/blocked'
			})
		).rejects.toThrow(/Forbidden/i);
		await expect(
			t.mutation(api.slideshow.updateUrl, {
				urlId: created!._id,
				title: 'Blocked Update',
				url: 'https://example.com/blocked'
			})
		).rejects.toThrow(/Forbidden/i);
		await expect(t.mutation(api.slideshow.deleteUrl, { urlId: created!._id })).rejects.toThrow(
			/Forbidden/i
		);
		await expect(
			t.mutation(api.slideshow.refreshUrlSnapshot, { urlId: created!._id })
		).rejects.toThrow(/Forbidden/i);
	});

	it('manages URL thumbnail lifecycle, upload authz, OG->Pi upgrade guard, and refreshUrlSnapshot', async () => {
		const t = await convexTest(schema, modules);
		const lobbyToken = await pairDisplay(t, 'Lobby TV');
		await seedAdmin(t);

		const urlA = await t.mutation(api.slideshow.createUrl, {
			title: 'Newton Espresso',
			url: 'https://newtonespresso.co.nz/'
		});
		const urlB = await t.mutation(api.slideshow.createUrl, {
			title: 'Unused Site',
			url: 'https://greensdictofslang.com/'
		});

		await t.mutation(api.slideshow.savePlaylist, {
			name: 'Lobby Loop',
			slides: [
				{
					kind: 'url',
					title: urlA!.title,
					url: urlA!.url,
					urlId: urlA!._id,
					durationSec: 15
				}
			]
		});

		const { internal } = await import('./_generated/api');

		// Display thumbnail upload authz: allowed for urlA (in manifest), denied for urlB (unassigned) or bad token
		const allowed = await t.query(internal.slideshow.getUrlForDisplayThumbnailUpload, {
			displayToken: lobbyToken,
			urlId: urlA!._id
		});
		expect(allowed).toEqual({
			allowed: true,
			urlId: urlA!._id,
			updatedAt: urlA!.updatedAt
		});
		const deniedUnassigned = await t.query(internal.slideshow.getUrlForDisplayThumbnailUpload, {
			displayToken: lobbyToken,
			urlId: urlB!._id
		});
		expect(deniedUnassigned).toEqual({ allowed: false });
		const deniedBadToken = await t.query(internal.slideshow.getUrlForDisplayThumbnailUpload, {
			displayToken: 'invalid-token',
			urlId: urlA!._id
		});
		expect(deniedBadToken).toEqual({ allowed: false });
		const deniedInvalidId = await t.query(internal.slideshow.getUrlForDisplayThumbnailUpload, {
			displayToken: lobbyToken,
			urlId: 'not-a-valid-id'
		});
		expect(deniedInvalidId).toEqual({ allowed: false });

		// Save og_image -> Pi manifest still asks for real Pi snapshot (needsThumbnail: true)
		const ogBlobId = await t.run(async (ctx) =>
			ctx.storage.store(new Blob(['og-img'], { type: 'image/jpeg' }))
		);
		const ogSaved = await t.mutation(internal.slideshow.saveUrlThumbnailInternal, {
			urlId: urlA!._id,
			storageId: ogBlobId,
			source: 'og_image',
			expectedUpdatedAt: urlA!.updatedAt
		});
		expect(ogSaved).toEqual({ saved: true });

		let manifest = await t.query(internal.slideshow.getManifestForDisplay, {
			displayToken: lobbyToken
		});
		expect(manifest?.urls[0].needsThumbnail).toBe(true);

		// Upgrade to pi_snapshot -> needsThumbnail becomes false and old og blob is cleaned up
		vi.setSystemTime(new Date('2026-12-02T12:05:00Z'));
		const piBlobId = await t.run(async (ctx) =>
			ctx.storage.store(new Blob(['pi-shot'], { type: 'image/jpeg' }))
		);
		const piSaved = await t.mutation(internal.slideshow.saveUrlThumbnailInternal, {
			urlId: urlA!._id,
			storageId: piBlobId,
			source: 'pi_snapshot',
			expectedUpdatedAt: urlA!.updatedAt
		});
		expect(piSaved).toEqual({ saved: true });

		// Attempting to overwrite fresh pi_snapshot with og_image is rejected cleanly
		const staleOgId = await t.run(async (ctx) =>
			ctx.storage.store(new Blob(['stale-og'], { type: 'image/jpeg' }))
		);
		const downgraded = await t.mutation(internal.slideshow.saveUrlThumbnailInternal, {
			urlId: urlA!._id,
			storageId: staleOgId,
			source: 'og_image',
			expectedUpdatedAt: urlA!.updatedAt
		});
		expect(downgraded).toEqual({ saved: false });

		manifest = await t.query(internal.slideshow.getManifestForDisplay, {
			displayToken: lobbyToken
		});
		expect(manifest?.urls[0].needsThumbnail).toBe(false);

		const library = await t.query(api.slideshow.listUrlLibrary, {});
		const libA = library.find((i) => i._id === urlA!._id);
		expect(libA?.thumbnailSource).toBe('pi_snapshot');
		expect(libA?.thumbnailUrl).toBeTruthy();

		// refreshUrlSnapshot bumps updatedAt on URL + referencing playlist so manifest needsThumbnail becomes true again
		vi.setSystemTime(new Date('2026-12-02T12:06:00Z'));
		const refreshed = await t.mutation(api.slideshow.refreshUrlSnapshot, { urlId: urlA!._id });
		expect(refreshed.updatedPlaylistCount).toBe(1);
		expect(refreshed.updatedAt).toBe(new Date('2026-12-02T12:06:00Z').getTime());

		manifest = await t.query(internal.slideshow.getManifestForDisplay, {
			displayToken: lobbyToken
		});
		expect(manifest?.urls[0].needsThumbnail).toBe(true);
		expect(manifest?.urls[0].updatedAt).toBe(refreshed.updatedAt);

		// Title-only edit keeps existing thumbnail; URL change clears thumbnail metadata
		await t.mutation(api.slideshow.updateUrl, {
			urlId: urlA!._id,
			title: 'Newton Espresso Renamed',
			url: urlA!.url
		});
		let libAfterTitle = (await t.query(api.slideshow.listUrlLibrary, {})).find(
			(i) => i._id === urlA!._id
		);
		expect(libAfterTitle?.thumbnailSource).toBe('pi_snapshot');

		await t.mutation(api.slideshow.updateUrl, {
			urlId: urlA!._id,
			title: 'Newton Espresso Shop',
			url: 'https://newtonespresso.co.nz/collections/all'
		});
		libAfterTitle = (await t.query(api.slideshow.listUrlLibrary, {})).find(
			(i) => i._id === urlA!._id
		);
		expect(libAfterTitle?.thumbnailSource).toBeUndefined();
		expect(libAfterTitle?.thumbnailUrl).toBeUndefined();

		const logs = await t.run((ctx) => ctx.db.query('audit_logs').collect());
		expect(logs.some((l) => l.action === 'refresh_slideshow_url')).toBe(true);
	});
});
