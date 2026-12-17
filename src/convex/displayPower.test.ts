/// <reference types="vite/client" />
import { convexTest, modules, mockAuthUser, seedUser } from './test.setup';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { api, internal } from './_generated/api';
import schema from './schema';
import { getAuditActionLabel } from './audit';
import {
	DAY_KEYS,
	DEFAULT_WEEKLY_POWER_SCHEDULE,
	POWER_COMMAND_TTL_MS,
	cloneWeeklyPowerSchedule,
	type DayKey,
	type DayPowerWindow,
	type WeeklyPowerSchedule
} from './shared/display_power';

const ADMIN_AUTH = {
	authId: 'admin-power',
	name: 'Power Admin',
	role: 'admin' as const,
	status: 'active' as const
};

const SUPER_AUTH = {
	authId: 'super-power',
	name: 'Power Super',
	role: 'super' as const,
	status: 'active' as const
};

const TEACHER_AUTH = {
	authId: 'teacher-power',
	name: 'Power Teacher',
	role: 'teacher' as const,
	status: 'active' as const
};

function makeWeek(
	overrides: Partial<Record<DayKey, Partial<DayPowerWindow>>> = {}
): WeeklyPowerSchedule {
	const week = {} as WeeklyPowerSchedule;
	for (const day of DAY_KEYS) {
		week[day] = {
			enabled: false,
			onTime: '07:30',
			offTime: '17:30',
			...overrides[day]
		};
	}
	return week;
}

type AuthFixture = {
	authId: string;
	name: string;
	role: 'super' | 'admin' | 'teacher';
	status: 'active';
};

async function seedAdmin(
	t: Awaited<ReturnType<typeof convexTest>>,
	auth: AuthFixture = ADMIN_AUTH
) {
	const id = await seedUser(t, auth);
	mockAuthUser(auth);
	return id;
}

function signIn(auth: AuthFixture | null) {
	mockAuthUser(auth);
}

async function pairDisplay(
	t: Awaited<ReturnType<typeof convexTest>>,
	name: string,
	adminAuth: AuthFixture = ADMIN_AUTH
) {
	signIn(null);
	const req = await t.mutation(api.displays.requestPairing, {});
	signIn(adminAuth);
	const approved = await t.mutation(api.displays.approvePairing, { code: req.code, name });
	signIn(null);
	const claimed = await t.mutation(api.displays.claimDisplayToken, {
		requestId: req.requestId,
		claimSecret: req.claimSecret
	});
	signIn(adminAuth);
	return { displayId: approved.displayId, token: claimed.displayToken };
}

describe('TV power control API, schedules, overrides, and status reporting (#318)', () => {
	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-12-02T12:00:00Z')); // Wed 20:00 Asia/Taipei
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.restoreAllMocks();
	});

	it('requires admin or super roles for every power query and mutation and rejects teachers/unauthenticated', async () => {
		const t = await convexTest(schema, modules);
		await seedAdmin(t);
		await seedUser(t, TEACHER_AUTH);
		const { displayId, token } = await pairDisplay(t, 'Lobby TV');

		signIn(TEACHER_AUTH);
		await expect(t.query(api.displayPower.getAdminPowerState, {})).rejects.toThrow(
			/Forbidden: Admin or super role required/
		);
		await expect(
			t.mutation(api.displayPower.sendCommand, { displayId, action: 'on' })
		).rejects.toThrow(/Forbidden: Admin or super role required/);
		await expect(t.mutation(api.displayPower.sendBulkCommand, { action: 'off' })).rejects.toThrow(
			/Forbidden: Admin or super role required/
		);
		await expect(
			t.mutation(api.displayPower.saveGlobalSchedule, {
				enabled: true,
				days: cloneWeeklyPowerSchedule(DEFAULT_WEEKLY_POWER_SCHEDULE)
			})
		).rejects.toThrow(/Forbidden: Admin or super role required/);
		await expect(
			t.mutation(api.displayPower.setDisplaySchedule, { displayId, mode: 'manual' })
		).rejects.toThrow(/Forbidden: Admin or super role required/);
		await expect(
			t.mutation(api.displayPower.createOverride, {
				startDate: '2026-12-05',
				endDate: '2026-12-05',
				kind: 'off',
				targetScope: 'all',
				displayIds: []
			})
		).rejects.toThrow(/Forbidden: Admin or super role required/);

		signIn(null);
		await expect(t.query(api.displayPower.getAdminPowerState, {})).rejects.toThrow();
		await expect(
			t.query(api.displayPower.getForDisplay, { displayToken: token })
		).resolves.toMatchObject({
			displayId
		});
		// getForDisplay is token-gated and returns null for invalid tokens rather than leaking
		await expect(
			t.query(api.displayPower.getForDisplay, { displayToken: 'nope' })
		).resolves.toBeNull();
	});

	it('lets a super user manage global schedule and defaults to disabled with the Mon-Fri template', async () => {
		const t = await convexTest(schema, modules);
		await seedAdmin(t, SUPER_AUTH);

		const initial = await t.query(api.displayPower.getAdminPowerState, {});
		expect(initial.globalSchedule).toEqual({
			enabled: false,
			days: DEFAULT_WEEKLY_POWER_SCHEDULE,
			updatedAt: 0
		});
		expect(initial.overrides).toEqual([]);
		expect(initial.configs).toEqual([]);
		expect(initial.states).toEqual([]);

		const saved = await t.mutation(api.displayPower.saveGlobalSchedule, {
			enabled: true,
			days: cloneWeeklyPowerSchedule(DEFAULT_WEEKLY_POWER_SCHEDULE)
		});
		expect(saved.enabled).toBe(true);

		const state = await t.query(api.displayPower.getAdminPowerState, {});
		expect(state.globalSchedule.enabled).toBe(true);
		expect(state.globalSchedule.days.mon).toEqual({
			enabled: true,
			onTime: '07:30',
			offTime: '17:30'
		});
		expect(state.globalSchedule.updatedAt).toBe(Date.now());

		const logs = await t.run((ctx) => ctx.db.query('audit_logs').collect());
		expect(logs.some((l) => l.action === 'update_global_power_schedule')).toBe(true);
	});

	it('rejects invalid weekly schedule windows on saveGlobalSchedule', async () => {
		const t = await convexTest(schema, modules);
		await seedAdmin(t);
		await expect(
			t.mutation(api.displayPower.saveGlobalSchedule, {
				enabled: true,
				days: {
					...cloneWeeklyPowerSchedule(DEFAULT_WEEKLY_POWER_SCHEDULE),
					mon: { enabled: true, onTime: '18:00', offTime: '07:00' }
				}
			})
		).rejects.toThrow(/before|onTime|offTime/i);
	});

	it('sends single on/off/refresh commands, keeps lastPowerCommand separate from refresh, and audits them', async () => {
		const t = await convexTest(schema, modules);
		await seedAdmin(t);
		const { displayId, token } = await pairDisplay(t, 'Lobby TV');

		const onCmd = await t.mutation(api.displayPower.sendCommand, {
			displayId,
			action: 'on'
		});
		expect(onCmd.commandId).toMatch(/^[0-9a-f]+$/);
		expect(onCmd.action).toBe('on');
		expect(onCmd.issuedAt).toBe(Date.now());
		expect(onCmd.expiresAt).toBe(Date.now() + POWER_COMMAND_TTL_MS);

		let payload = await t.query(api.displayPower.getForDisplay, { displayToken: token });
		expect(payload?.lastCommand).toEqual(onCmd);
		expect(payload?.lastPowerCommand).toEqual(onCmd);

		vi.advanceTimersByTime(1_000);
		const refreshCmd = await t.mutation(api.displayPower.sendCommand, {
			displayId,
			action: 'refresh'
		});
		expect(refreshCmd.action).toBe('refresh');
		expect(refreshCmd.commandId).not.toBe(onCmd.commandId);

		payload = await t.query(api.displayPower.getForDisplay, { displayToken: token });
		// Refresh never overwrites or cancels the active manual override
		expect(payload?.lastCommand).toEqual(refreshCmd);
		expect(payload?.lastPowerCommand).toEqual(onCmd);

		vi.advanceTimersByTime(1_000);
		const offCmd = await t.mutation(api.displayPower.sendCommand, {
			displayId,
			action: 'off'
		});
		payload = await t.query(api.displayPower.getForDisplay, { displayToken: token });
		expect(payload?.lastCommand).toEqual(offCmd);
		expect(payload?.lastPowerCommand).toEqual(offCmd);

		const logs = await t.run((ctx) => ctx.db.query('audit_logs').collect());
		expect(logs.filter((l) => l.action === 'display_power_command')).toHaveLength(3);
	});

	it('rejects commands for missing or revoked displays', async () => {
		const t = await convexTest(schema, modules);
		await seedAdmin(t);
		const { displayId } = await pairDisplay(t, 'Lobby TV');
		const missing = await pairDisplay(t, 'Missing TV');

		await t.mutation(api.displays.revoke, { displayId });
		await expect(
			t.mutation(api.displayPower.sendCommand, { displayId, action: 'on' })
		).rejects.toThrow(/revoked|active/i);
		await t.run(async (ctx) => {
			await ctx.db.delete(missing.displayId);
		});
		await expect(
			t.mutation(api.displayPower.sendCommand, {
				displayId: missing.displayId,
				action: 'on'
			})
		).rejects.toThrow(/not found/i);
	});

	it('broadcasts bulk power commands to every active display including Manual Only and skips revoked', async () => {
		const t = await convexTest(schema, modules);
		await seedAdmin(t);
		const lobby = await pairDisplay(t, 'Lobby TV');
		const manual = await pairDisplay(t, 'Manual TV');
		const revoked = await pairDisplay(t, 'Revoked TV');

		await t.mutation(api.displayPower.setDisplaySchedule, {
			displayId: manual.displayId,
			mode: 'manual'
		});
		await t.mutation(api.displays.revoke, { displayId: revoked.displayId });

		const result = await t.mutation(api.displayPower.sendBulkCommand, { action: 'off' });
		expect(result.count).toBe(2);
		expect(result.displayIds.sort()).toEqual([lobby.displayId, manual.displayId].sort());

		for (const target of [lobby, manual]) {
			const payload = await t.query(api.displayPower.getForDisplay, {
				displayToken: target.token
			});
			expect(payload?.lastPowerCommand?.action).toBe('off');
			expect(payload?.lastCommand?.action).toBe('off');
		}

		const logs = await t.run((ctx) => ctx.db.query('audit_logs').collect());
		const bulkLog = logs.find((l) => l.action === 'bulk_display_power_command');
		expect(bulkLog?.newValue).toMatchObject({ action: 'off', count: 2 });
	});

	it('sets per-display schedule modes with custom validation, clearing stale custom days, and audit logs', async () => {
		const t = await convexTest(schema, modules);
		await seedAdmin(t);
		const { displayId, token } = await pairDisplay(t, 'Lobby TV');

		await expect(
			t.mutation(api.displayPower.setDisplaySchedule, { displayId, mode: 'custom' })
		).rejects.toThrow(/customDays|required/i);

		await expect(
			t.mutation(api.displayPower.setDisplaySchedule, {
				displayId,
				mode: 'custom',
				customDays: {
					...cloneWeeklyPowerSchedule(DEFAULT_WEEKLY_POWER_SCHEDULE),
					wed: { enabled: true, onTime: '12:00', offTime: '08:00' }
				}
			})
		).rejects.toThrow(/before|onTime|offTime/i);

		const customDays = makeWeek({ wed: { enabled: true, onTime: '08:00', offTime: '12:00' } });
		const saved = await t.mutation(api.displayPower.setDisplaySchedule, {
			displayId,
			mode: 'custom',
			customDays
		});
		expect(saved.scheduleMode).toBe('custom');
		expect(saved.customDays).toEqual(customDays);

		let payload = await t.query(api.displayPower.getForDisplay, { displayToken: token });
		expect(payload?.scheduleMode).toBe('custom');
		expect(payload?.customDays).toEqual(customDays);
		expect(payload?.scheduleUpdatedAt).toBe(Date.now());

		// Switching away from custom clears customDays
		vi.advanceTimersByTime(5_000);
		await t.mutation(api.displayPower.setDisplaySchedule, { displayId, mode: 'inherit' });
		payload = await t.query(api.displayPower.getForDisplay, { displayToken: token });
		expect(payload?.scheduleMode).toBe('inherit');
		expect(payload?.customDays).toBeNull();
		expect(payload?.scheduleUpdatedAt).toBe(Date.now());

		// manual mode with extra customDays argument ignores them
		await t.mutation(api.displayPower.setDisplaySchedule, {
			displayId,
			mode: 'manual',
			customDays
		});
		payload = await t.query(api.displayPower.getForDisplay, { displayToken: token });
		expect(payload?.scheduleMode).toBe('manual');
		expect(payload?.customDays).toBeNull();

		await expect(
			t.mutation(api.displayPower.setDisplaySchedule, {
				displayId: (await pairDisplay(t, 'Soon Revoked')).displayId,
				mode: 'inherit'
			})
		).resolves.toMatchObject({ scheduleMode: 'inherit' });

		const revoked = await pairDisplay(t, 'Revoked TV');
		await t.mutation(api.displays.revoke, { displayId: revoked.displayId });
		await expect(
			t.mutation(api.displayPower.setDisplaySchedule, {
				displayId: revoked.displayId,
				mode: 'inherit'
			})
		).rejects.toThrow(/revoked|active/i);

		const logs = await t.run((ctx) => ctx.db.query('audit_logs').collect());
		expect(
			logs.filter((l) => l.action === 'update_display_power_schedule').length
		).toBeGreaterThanOrEqual(3);
	});

	it('manages date overrides with overlap blocking, manual-display rejection, update/delete, and audit logs', async () => {
		const t = await convexTest(schema, modules);
		await seedAdmin(t);
		const lobby = await pairDisplay(t, 'Lobby TV');
		const gym = await pairDisplay(t, 'Gym TV');
		const manual = await pairDisplay(t, 'Manual TV');

		await t.mutation(api.displayPower.setDisplaySchedule, {
			displayId: manual.displayId,
			mode: 'manual'
		});

		const allOff = await t.mutation(api.displayPower.createOverride, {
			startDate: '2026-12-07',
			endDate: '2026-12-09',
			kind: 'off',
			label: '  Break  ',
			targetScope: 'all',
			displayIds: [lobby.displayId]
		});
		expect(allOff.targetScope).toBe('all');
		expect(allOff.displayIds).toEqual([]);
		expect(allOff.label).toBe('Break');

		// all vs all overlap rejected
		await expect(
			t.mutation(api.displayPower.createOverride, {
				startDate: '2026-12-09',
				endDate: '2026-12-10',
				kind: 'off',
				targetScope: 'all',
				displayIds: []
			})
		).rejects.toThrow(/overlap/i);

		// display-specific over an all override is allowed
		const lobbyCustom = await t.mutation(api.displayPower.createOverride, {
			startDate: '2026-12-08',
			endDate: '2026-12-10',
			kind: 'custom',
			onTime: '09:00',
			offTime: '15:00',
			targetScope: 'displays',
			displayIds: [lobby.displayId]
		});
		expect(lobbyCustom.displayIds).toEqual([lobby.displayId]);

		// display-specific overlapping same display is rejected
		await expect(
			t.mutation(api.displayPower.createOverride, {
				startDate: '2026-12-10',
				endDate: '2026-12-11',
				kind: 'off',
				targetScope: 'displays',
				displayIds: [lobby.displayId, gym.displayId]
			})
		).rejects.toThrow(/overlap/i);

		// equivalent override on a disjoint display is allowed
		const gymOnly = await t.mutation(api.displayPower.createOverride, {
			startDate: '2026-12-10',
			endDate: '2026-12-11',
			kind: 'off',
			targetScope: 'displays',
			displayIds: [gym.displayId]
		});

		// Manual Only displays cannot be targeted
		await expect(
			t.mutation(api.displayPower.createOverride, {
				startDate: '2026-12-15',
				endDate: '2026-12-15',
				kind: 'off',
				targetScope: 'displays',
				displayIds: [manual.displayId]
			})
		).rejects.toThrow(/manual/i);

		// Revoked displays cannot be targeted
		const revoked = await pairDisplay(t, 'Revoked TV');
		await t.mutation(api.displays.revoke, { displayId: revoked.displayId });
		await expect(
			t.mutation(api.displayPower.createOverride, {
				startDate: '2026-12-15',
				endDate: '2026-12-15',
				kind: 'off',
				targetScope: 'displays',
				displayIds: [revoked.displayId]
			})
		).rejects.toThrow(/active|revoked/i);

		// Updating an override doesn't conflict with itself, but does conflict with others
		vi.advanceTimersByTime(1_000);
		const updated = await t.mutation(api.displayPower.updateOverride, {
			overrideId: allOff.overrideId,
			startDate: '2026-12-07',
			endDate: '2026-12-08',
			kind: 'custom',
			onTime: '10:00',
			offTime: '12:00',
			label: 'Short day',
			targetScope: 'all',
			displayIds: []
		});
		expect(updated).toMatchObject({
			kind: 'custom',
			onTime: '10:00',
			offTime: '12:00',
			label: 'Short day',
			endDate: '2026-12-08'
		});

		await expect(
			t.mutation(api.displayPower.updateOverride, {
				overrideId: gymOnly.overrideId,
				startDate: '2026-12-08',
				endDate: '2026-12-11',
				kind: 'off',
				targetScope: 'all',
				displayIds: []
			})
		).rejects.toThrow(/overlap/i);

		const deleted = await t.mutation(api.displayPower.deleteOverride, {
			overrideId: gymOnly.overrideId
		});
		expect(deleted.deleted).toBe(true);

		const adminState = await t.query(api.displayPower.getAdminPowerState, {});
		expect(adminState.overrides.map((o) => o._id)).toEqual([
			allOff.overrideId,
			lobbyCustom.overrideId
		]);

		const logs = await t.run((ctx) => ctx.db.query('audit_logs').collect());
		for (const action of [
			'create_power_override',
			'update_power_override',
			'delete_power_override'
		]) {
			expect(logs.some((l) => l.action === action)).toBe(true);
		}
	});

	it('enforces the maximum number of power overrides', async () => {
		const t = await convexTest(schema, modules);
		await seedAdmin(t);
		await t.run(async (ctx) => {
			for (let i = 0; i < 200; i++) {
				await ctx.db.insert('display_power_overrides', {
					startDate: '2027-01-01',
					endDate: '2027-01-02',
					kind: 'off',
					targetScope: 'displays',
					displayIds: [],
					createdAt: 1,
					updatedAt: 1
				});
			}
		});
		await expect(
			t.mutation(api.displayPower.createOverride, {
				startDate: '2028-01-01',
				endDate: '2028-01-01',
				kind: 'off',
				targetScope: 'all',
				displayIds: []
			})
		).rejects.toThrow(/200|maximum|more than/i);
	});

	it('builds the display power payload with filtered overrides and exposes manifest power', async () => {
		const t = await convexTest(schema, modules);
		await seedAdmin(t);
		const lobby = await pairDisplay(t, 'Lobby TV');
		const gym = await pairDisplay(t, 'Gym TV');

		await t.mutation(api.displayPower.saveGlobalSchedule, {
			enabled: true,
			days: cloneWeeklyPowerSchedule(DEFAULT_WEEKLY_POWER_SCHEDULE)
		});

		// Past override (endDate before yesterday) should be excluded
		await t.run(async (ctx) => {
			await ctx.db.insert('display_power_overrides', {
				startDate: '2026-11-01',
				endDate: '2026-11-30',
				kind: 'off',
				targetScope: 'all',
				displayIds: [],
				createdAt: 1,
				updatedAt: 1
			});
		});
		const allOverride = await t.mutation(api.displayPower.createOverride, {
			startDate: '2026-12-03',
			endDate: '2026-12-04',
			kind: 'off',
			label: 'All break',
			targetScope: 'all',
			displayIds: []
		});
		const gymOverride = await t.mutation(api.displayPower.createOverride, {
			startDate: '2026-12-05',
			endDate: '2026-12-06',
			kind: 'custom',
			onTime: '09:00',
			offTime: '12:00',
			label: 'Gym event',
			targetScope: 'displays',
			displayIds: [gym.displayId]
		});

		const lobbyPayload = await t.query(api.displayPower.getForDisplay, {
			displayToken: lobby.token
		});
		expect(lobbyPayload).toMatchObject({
			displayId: lobby.displayId,
			scheduleMode: 'inherit',
			globalEnabled: true,
			customDays: null,
			scheduleUpdatedAt: Date.now()
		});
		expect(lobbyPayload?.globalDays).toEqual(DEFAULT_WEEKLY_POWER_SCHEDULE);
		expect(lobbyPayload?.overrides).toEqual([
			{
				id: allOverride.overrideId,
				startDate: '2026-12-03',
				endDate: '2026-12-04',
				kind: 'off',
				label: 'All break',
				targetScope: 'all',
				displayIds: []
			}
		]);

		const gymPayload = await t.query(api.displayPower.getForDisplay, {
			displayToken: gym.token
		});
		expect(gymPayload?.overrides.map((o) => o.id)).toEqual([
			allOverride.overrideId,
			gymOverride.overrideId
		]);

		// Display manifest exposes the same compact power payload
		const manifest = await t.query(internal.slideshow.getManifestForDisplay, {
			displayToken: gym.token
		});
		expect(manifest?.power).toEqual(gymPayload);

		// HTTP manifest embeds power too
		signIn(null);
		const manifestRes = await t.fetch('/api/display/manifest', {
			method: 'GET',
			headers: { Authorization: `Bearer ${gym.token}` }
		});
		expect(manifestRes.status).toBe(200);
		const manifestBody = (await manifestRes.json()) as {
			power: { displayId: string; globalEnabled: boolean; overrides: unknown[] };
		};
		expect(manifestBody.power.displayId).toBe(gym.displayId);
		expect(manifestBody.power.globalEnabled).toBe(true);
		expect(manifestBody.power.overrides).toHaveLength(2);
	});

	it('ingests CEC status reports, updates heartbeats, and rejects invalid/revoked tokens', async () => {
		const t = await convexTest(schema, modules);
		await seedAdmin(t);
		const lobby = await pairDisplay(t, 'Lobby TV');

		const ok = await t.mutation(internal.displayPower.reportPowerStatusInternal, {
			displayToken: lobby.token,
			reportedPower: 'standby',
			cecAvailable: true,
			cecAdapter: 'cec-ctl',
			daemonVersion: 2,
			lastCommandId: 'cmd-1',
			lastCommandStatus: 'succeeded'
		});
		expect(ok).toEqual({ ok: true });

		const stateRows = await t.run((ctx) => ctx.db.query('display_power_states').collect());
		expect(stateRows).toHaveLength(1);
		expect(stateRows[0]).toMatchObject({
			displayId: lobby.displayId,
			reportedPower: 'standby',
			cecAvailable: true,
			cecAdapter: 'cec-ctl',
			daemonVersion: 2,
			lastCommandId: 'cmd-1',
			lastCommandStatus: 'succeeded',
			lastCommandAt: Date.now(),
			reportedAt: Date.now()
		});

		const heartbeats = await t.run((ctx) => ctx.db.query('display_heartbeats').collect());
		const lobbyHeartbeat = heartbeats.find((h) => h.displayId === lobby.displayId);
		expect(lobbyHeartbeat?.lastSeenAt).toBe(Date.now());

		// Repeated report patches the same state row
		vi.advanceTimersByTime(60_000);
		await t.mutation(internal.displayPower.reportPowerStatusInternal, {
			displayToken: lobby.token,
			reportedPower: 'on',
			cecAvailable: false,
			cecError: 'adapter missing',
			daemonVersion: 1,
			lastCommandId: 'cmd-2',
			lastCommandStatus: 'failed',
			lastCommandError: 'cec-ctl failed'
		});
		const updatedRows = await t.run((ctx) => ctx.db.query('display_power_states').collect());
		expect(updatedRows).toHaveLength(1);
		expect(updatedRows[0]).toMatchObject({
			reportedPower: 'on',
			cecAvailable: false,
			cecError: 'adapter missing',
			daemonVersion: 1,
			lastCommandId: 'cmd-2',
			lastCommandStatus: 'failed',
			lastCommandError: 'cec-ctl failed',
			reportedAt: Date.now()
		});
		expect(updatedRows[0].cecAdapter).toBeUndefined();

		// Periodic status poll without lastCommandId preserves the last acknowledged command
		vi.advanceTimersByTime(60_000);
		await t.mutation(internal.displayPower.reportPowerStatusInternal, {
			displayToken: lobby.token,
			reportedPower: 'standby',
			cecAvailable: true,
			cecAdapter: 'cec-ctl',
			daemonVersion: 2
		});
		const afterPollRows = await t.run((ctx) => ctx.db.query('display_power_states').collect());
		expect(afterPollRows).toHaveLength(1);
		expect(afterPollRows[0]).toMatchObject({
			reportedPower: 'standby',
			cecAvailable: true,
			cecAdapter: 'cec-ctl',
			daemonVersion: 2,
			lastCommandId: 'cmd-2',
			lastCommandStatus: 'failed',
			lastCommandError: 'cec-ctl failed',
			reportedAt: Date.now()
		});
		expect(afterPollRows[0].cecError).toBeUndefined();

		const invalid = await t.mutation(internal.displayPower.reportPowerStatusInternal, {
			displayToken: 'bad-token',
			reportedPower: 'on',
			cecAvailable: true
		});
		expect(invalid).toEqual({ ok: false });

		await t.mutation(api.displays.revoke, { displayId: lobby.displayId });
		const revoked = await t.mutation(internal.displayPower.reportPowerStatusInternal, {
			displayToken: lobby.token,
			reportedPower: 'on',
			cecAvailable: true
		});
		expect(revoked).toEqual({ ok: false });

		// Status writes never add volatile fields to `displays`
		const displayDoc = await t.run((ctx) => ctx.db.get(lobby.displayId));
		expect(displayDoc).not.toHaveProperty('reportedPower');
		expect(displayDoc).not.toHaveProperty('lastSeenAt');
	});

	it('exposes POST /api/display/power-status with Bearer auth, validation, and size limits', async () => {
		const t = await convexTest(schema, modules);
		await seedAdmin(t);
		const lobby = await pairDisplay(t, 'Lobby TV');
		signIn(null);

		const noAuth = await t.fetch('/api/display/power-status', {
			method: 'POST',
			body: JSON.stringify({ reportedPower: 'on', cecAvailable: true })
		});
		expect(noAuth.status).toBe(401);

		const badToken = await t.fetch('/api/display/power-status', {
			method: 'POST',
			headers: { Authorization: 'Bearer nope' },
			body: JSON.stringify({ reportedPower: 'on', cecAvailable: true })
		});
		expect(badToken.status).toBe(401);

		const badJson = await t.fetch('/api/display/power-status', {
			method: 'POST',
			headers: { Authorization: `Bearer ${lobby.token}` },
			body: '{not json'
		});
		expect(badJson.status).toBe(400);

		const tooLarge = await t.fetch('/api/display/power-status', {
			method: 'POST',
			headers: { Authorization: `Bearer ${lobby.token}` },
			body: JSON.stringify({
				reportedPower: 'on',
				cecAvailable: true,
				cecAdapter: 'x'.repeat(9000)
			})
		});
		expect(tooLarge.status).toBe(413);

		const badPower = await t.fetch('/api/display/power-status', {
			method: 'POST',
			headers: { Authorization: `Bearer ${lobby.token}` },
			body: JSON.stringify({ reportedPower: 'flying', cecAvailable: true })
		});
		expect(badPower.status).toBe(400);

		const badCec = await t.fetch('/api/display/power-status', {
			method: 'POST',
			headers: { Authorization: `Bearer ${lobby.token}` },
			body: JSON.stringify({ reportedPower: 'on', cecAvailable: 'yes' })
		});
		expect(badCec.status).toBe(400);

		const badStatus = await t.fetch('/api/display/power-status', {
			method: 'POST',
			headers: { Authorization: `Bearer ${lobby.token}` },
			body: JSON.stringify({
				reportedPower: 'on',
				cecAvailable: true,
				lastCommandStatus: 'maybe'
			})
		});
		expect(badStatus.status).toBe(400);

		const unknownField = await t.fetch('/api/display/power-status', {
			method: 'POST',
			headers: { Authorization: `Bearer ${lobby.token}` },
			body: JSON.stringify({
				reportedPower: 'on',
				cecAvailable: true,
				daemonVersion: 'two'
			})
		});
		expect(unknownField.status).toBe(400);

		const valid = await t.fetch('/api/display/power-status', {
			method: 'POST',
			headers: { Authorization: `Bearer ${lobby.token}` },
			body: JSON.stringify({
				reportedPower: 'on',
				cecAvailable: true,
				cecAdapter: 'cec-ctl',
				daemonVersion: 2,
				lastCommandId: 'cmd-http',
				lastCommandStatus: 'succeeded'
			})
		});
		expect(valid.status).toBe(200);
		expect(valid.headers.get('Cache-Control')).toBe('no-store');
		expect(await valid.json()).toEqual({ ok: true });

		const state = await t.run((ctx) =>
			ctx.db
				.query('display_power_states')
				.withIndex('by_displayId', (q) => q.eq('displayId', lobby.displayId))
				.first()
		);
		expect(state).toMatchObject({
			reportedPower: 'on',
			cecAvailable: true,
			daemonVersion: 2,
			lastCommandId: 'cmd-http',
			lastCommandStatus: 'succeeded'
		});

		// Revoking the token rejects status reports with 401
		signIn(ADMIN_AUTH);
		await t.mutation(api.displays.revoke, { displayId: lobby.displayId });
		signIn(null);
		const revoked = await t.fetch('/api/display/power-status', {
			method: 'POST',
			headers: { Authorization: `Bearer ${lobby.token}` },
			body: JSON.stringify({ reportedPower: 'on', cecAvailable: true })
		});
		expect(revoked.status).toBe(401);
	});

	it('provides audit action labels for all power actions', () => {
		expect(getAuditActionLabel('display_power_command')).toBe('TV Power Command');
		expect(getAuditActionLabel('bulk_display_power_command')).toBe('Bulk TV Power Command');
		expect(getAuditActionLabel('update_global_power_schedule')).toBe(
			'TV Global Power Schedule Updated'
		);
		expect(getAuditActionLabel('update_display_power_schedule')).toBe(
			'TV Display Power Schedule Updated'
		);
		expect(getAuditActionLabel('create_power_override')).toBe('TV Power Override Created');
		expect(getAuditActionLabel('update_power_override')).toBe('TV Power Override Updated');
		expect(getAuditActionLabel('delete_power_override')).toBe('TV Power Override Deleted');
	});
});
