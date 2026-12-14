/// <reference types="vite/client" />
import { convexTest, modules, mockAuthUser, seedUser, createStudentWithClass } from './test.setup';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { api } from './_generated/api';
import schema from './schema';

describe('displays pairing, scoped tokens, and revocation (#303)', () => {
	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-12-02T12:00:00Z'));
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.restoreAllMocks();
	});

	async function seedAdmin(t: Awaited<ReturnType<typeof convexTest>>) {
		const id = await seedUser(t, {
			authId: 'admin-slideshow',
			name: 'Slideshow Admin',
			role: 'admin',
			status: 'active'
		});
		mockAuthUser({
			authId: 'admin-slideshow',
			name: 'Slideshow Admin',
			role: 'admin',
			status: 'active'
		});
		return id;
	}

	async function completePairing(
		t: Awaited<ReturnType<typeof convexTest>>,
		name = 'Main Lobby TV'
	) {
		mockAuthUser(null);
		const req = await t.mutation(api.displays.requestPairing, {});
		await seedAdmin(t);
		const approved = await t.mutation(api.displays.approvePairing, {
			code: req.code,
			name
		});
		mockAuthUser(null);
		const claimed = await t.mutation(api.displays.claimDisplayToken, {
			requestId: req.requestId,
			claimSecret: req.claimSecret
		});
		return { req, approved, claimed };
	}

	it('completes the 6-digit pairing flow without storing plaintext tokens and writes an audit log', async () => {
		const t = await convexTest(schema, modules);
		const adminId = await seedAdmin(t);

		// Unpaired TV requests a 6-digit pairing code
		mockAuthUser(null);
		const req = await t.mutation(api.displays.requestPairing, {});
		expect(req.code).toMatch(/^\d{6}$/);
		expect(req.expiresAt).toBe(Date.now() + 10 * 60 * 1000);

		const pendingStatus = await t.query(api.displays.watchPairingStatus, {
			requestId: req.requestId,
			claimSecret: req.claimSecret
		});
		expect(pendingStatus.status).toBe('pending');

		// Wrong claimSecret cannot observe status
		const invalidStatus = await t.query(api.displays.watchPairingStatus, {
			requestId: req.requestId,
			claimSecret: 'wrong-secret'
		});
		expect(invalidStatus.status).toBe('invalid');

		// Admin approves with formatted code (hyphenated) and screen name
		mockAuthUser({
			authId: 'admin-slideshow',
			name: 'Slideshow Admin',
			role: 'admin',
			status: 'active'
		});
		const formattedCode = `${req.code.slice(0, 3)}-${req.code.slice(3)}`;
		const approved = await t.mutation(api.displays.approvePairing, {
			code: formattedCode,
			name: 'Main Lobby TV'
		});
		expect(approved.name).toBe('Main Lobby TV');

		// TV observes approved status and claims the plaintext token once
		mockAuthUser(null);
		const approvedStatus = await t.query(api.displays.watchPairingStatus, {
			requestId: req.requestId,
			claimSecret: req.claimSecret
		});
		expect(approvedStatus.status).toBe('approved');

		const claimed = await t.mutation(api.displays.claimDisplayToken, {
			requestId: req.requestId,
			claimSecret: req.claimSecret
		});
		expect(claimed.displayToken.length).toBeGreaterThanOrEqual(32);
		expect(claimed.name).toBe('Main Lobby TV');

		// Claiming a second time fails (one-time redemption)
		await expect(
			t.mutation(api.displays.claimDisplayToken, {
				requestId: req.requestId,
				claimSecret: req.claimSecret
			})
		).rejects.toThrow(/already claimed|not approved/i);

		// Reusing the code for a second approval fails
		mockAuthUser({
			authId: 'admin-slideshow',
			name: 'Slideshow Admin',
			role: 'admin',
			status: 'active'
		});
		await expect(
			t.mutation(api.displays.approvePairing, { code: req.code, name: 'Second TV' })
		).rejects.toThrow(/already used|not found|invalid/i);

		// Database stores only the cryptographic hash, never the plaintext token
		const storedDisplay = await t.run((ctx) => ctx.db.get(claimed.displayId));
		expect(storedDisplay).not.toBeNull();
		expect(storedDisplay?.tokenHash).toBeTruthy();
		expect(storedDisplay?.tokenHash).not.toBe(claimed.displayToken);
		expect(storedDisplay?.tokenHash).toMatch(/^[0-9a-f]{64}$/);

		// Audit log recorded the pairing
		const logs = await t.run((ctx) => ctx.db.query('audit_logs').collect());
		const pairLog = logs.find((l) => l.action === 'pair_display');
		expect(pairLog).toBeDefined();
		expect(pairLog?.performerId).toBe(adminId);
		expect(pairLog?.targetTable).toBe('displays');
		expect(pairLog?.targetId).toBe(claimed.displayId);

		// Active display session is valid for the TV without any Google login
		mockAuthUser(null);
		const session = await t.query(api.displays.getSession, {
			displayToken: claimed.displayToken
		});
		expect(session).toEqual({
			valid: true,
			displayId: claimed.displayId,
			name: 'Main Lobby TV'
		});
	});

	it('rejects expired pairing codes after 10 minutes', async () => {
		const t = await convexTest(schema, modules);
		await seedAdmin(t);

		mockAuthUser(null);
		const req = await t.mutation(api.displays.requestPairing, {});

		// Advance past 10 minutes
		vi.advanceTimersByTime(10 * 60 * 1000 + 1);

		mockAuthUser({
			authId: 'admin-slideshow',
			name: 'Slideshow Admin',
			role: 'admin',
			status: 'active'
		});
		await expect(
			t.mutation(api.displays.approvePairing, { code: req.code, name: 'Late TV' })
		).rejects.toThrow(/expired/i);
	});

	it('revokes a paired display immediately, writes an audit log, and rejects its token', async () => {
		const t = await convexTest(schema, modules);
		const { claimed } = await completePairing(t, 'Cafeteria TV');

		mockAuthUser({
			authId: 'admin-slideshow',
			name: 'Slideshow Admin',
			role: 'admin',
			status: 'active'
		});
		await t.mutation(api.displays.revoke, { displayId: claimed.displayId });

		// Session immediately flips to invalid
		mockAuthUser(null);
		const session = await t.query(api.displays.getSession, {
			displayToken: claimed.displayToken
		});
		expect(session).toEqual({ valid: false });

		// Heartbeat rejects revoked token
		await expect(
			t.mutation(api.displays.heartbeat, { displayToken: claimed.displayToken })
		).rejects.toThrow(/Unauthorized/i);

		// Revocation logged to audit_logs
		const logs = await t.run((ctx) => ctx.db.query('audit_logs').collect());
		const revokeLog = logs.find((l) => l.action === 'revoke_display');
		expect(revokeLog).toBeDefined();
		expect(revokeLog?.targetId).toBe(claimed.displayId);
	});

	it('throttles display heartbeats to protect Convex write quota', async () => {
		const t = await convexTest(schema, modules);
		const { claimed } = await completePairing(t, 'Lobby TV');

		mockAuthUser(null);
		// Immediate heartbeat after claim should be throttled (lastSeenAt set at claim)
		const first = await t.mutation(api.displays.heartbeat, {
			displayToken: claimed.displayToken
		});
		expect(first.updated).toBe(false);

		// Advance 4 minutes — still within 5-minute throttle window
		vi.advanceTimersByTime(4 * 60 * 1000);
		const second = await t.mutation(api.displays.heartbeat, {
			displayToken: claimed.displayToken
		});
		expect(second.updated).toBe(false);

		// Advance 2 more minutes (total 6 minutes) — heartbeat updates
		vi.advanceTimersByTime(2 * 60 * 1000);
		const third = await t.mutation(api.displays.heartbeat, {
			displayToken: claimed.displayToken
		});
		expect(third.updated).toBe(true);
		expect(third.lastSeenAt).toBe(Date.now());
	});

	it('grants read-only access to board_snapshots with an active display token and rejects revoked/unknown tokens', async () => {
		const t = await convexTest(schema, modules);
		const { claimed } = await completePairing(t, 'Hallway TV');

		// Seed a student + evaluation so board_snapshots returns real data
		const teacherId = await seedUser(t, {
			authId: 'teacher-1',
			name: 'Teacher One',
			role: 'teacher',
			status: 'active'
		});
		const { studentId } = await createStudentWithClass(t, {
			englishName: 'Alice',
			chineseName: '愛麗絲',
			studentId: '7100099',
			grade: 10,
			classNum: '1',
			status: 'Enrolled'
		});
		await t.run(async (ctx) => {
			await ctx.db.patch(studentId, { house: 'Heracles' });
			const categoryId = await ctx.db.insert('point_categories', { name: 'Kindness' });
			await ctx.db.insert('evaluations', {
				studentId,
				teacherId,
				value: 2,
				categoryId,
				details: 'Helped classmate',
				timestamp: Date.now(),
				semesterId: '2026-1'
			});
		});

		// Unauthenticated with valid displayToken CAN read all three board snapshot queries
		mockAuthUser(null);
		const houseStats = await t.query(api.board_snapshots.getHouseStats, {
			displayToken: claimed.displayToken
		});
		expect(houseStats.houses.find((h) => h.house === 'Heracles')?.totalPoints).toBe(2);

		const classStats = await t.query(api.board_snapshots.getClassStats, {
			displayToken: claimed.displayToken
		});
		expect(classStats.classes[0]?.totalPoints).toBe(2);

		const recent = await t.query(api.board_snapshots.getRecentActivity, {
			displayToken: claimed.displayToken
		});
		expect(recent).toHaveLength(1);
		expect(recent[0]?.englishName).toBe('Alice');

		// Unknown token is rejected
		await expect(
			t.query(api.board_snapshots.getHouseStats, { displayToken: 'invalid-token' })
		).rejects.toThrow(/Unauthorized/i);

		// Unauthenticated TV (even holding a valid displayToken) cannot call Admin display endpoints
		await expect(t.query(api.displays.list, {})).rejects.toThrow(/Unauthorized/i);
		await expect(
			t.mutation(api.displays.approvePairing, { code: '123456', name: 'Rogue' })
		).rejects.toThrow(/Unauthorized/i);
		await expect(t.mutation(api.displays.revoke, { displayId: claimed.displayId })).rejects.toThrow(
			/Unauthorized/i
		);

		// Revoking immediately blocks board_snapshots too
		mockAuthUser({
			authId: 'admin-slideshow',
			name: 'Slideshow Admin',
			role: 'admin',
			status: 'active'
		});
		await t.mutation(api.displays.revoke, { displayId: claimed.displayId });

		mockAuthUser(null);
		await expect(
			t.query(api.board_snapshots.getHouseStats, { displayToken: claimed.displayToken })
		).rejects.toThrow(/Unauthorized/i);
		await expect(
			t.query(api.board_snapshots.getClassStats, { displayToken: claimed.displayToken })
		).rejects.toThrow(/Unauthorized/i);
		await expect(
			t.query(api.board_snapshots.getRecentActivity, { displayToken: claimed.displayToken })
		).rejects.toThrow(/Unauthorized/i);
	});

	it('rejects non-admin users from admin display queries and mutations', async () => {
		const t = await convexTest(schema, modules);
		await seedUser(t, {
			authId: 'plain-teacher',
			name: 'Plain Teacher',
			role: 'teacher',
			status: 'active'
		});
		mockAuthUser({
			authId: 'plain-teacher',
			name: 'Plain Teacher',
			role: 'teacher',
			status: 'active'
		});

		await expect(t.query(api.displays.list, {})).rejects.toThrow(/Forbidden/i);
		await expect(
			t.mutation(api.displays.approvePairing, { code: '123456', name: 'TV' })
		).rejects.toThrow(/Forbidden/i);
	});

	it('lists paired displays for admin without exposing tokenHash', async () => {
		const t = await convexTest(schema, modules);
		await completePairing(t, 'Main Lobby TV');

		mockAuthUser({
			authId: 'admin-slideshow',
			name: 'Slideshow Admin',
			role: 'admin',
			status: 'active'
		});
		const list = await t.query(api.displays.list, {});
		expect(list).toHaveLength(1);
		expect(list[0]).toMatchObject({
			name: 'Main Lobby TV',
			status: 'active'
		});
		expect(list[0].lastSeenAt).toBeTypeOf('number');
		expect('tokenHash' in list[0]).toBe(false);
	});

	it('rejects active ESL-only admin from displays admin operations', async () => {
		const t = await convexTest(schema, modules);

		// First, create a real admin and pair a display
		await seedAdmin(t);
		const { claimed } = await completePairing(t, 'ESL Test TV');

		// Seed an ESL-only admin (teacher with departmentRoles.esl = 'admin')
		await seedUser(t, {
			authId: 'esl-admin-displays',
			name: 'ESL Admin Displays',
			role: 'teacher',
			status: 'active',
			departmentRoles: { esl: 'admin' }
		});
		mockAuthUser({
			authId: 'esl-admin-displays',
			name: 'ESL Admin Displays',
			role: 'teacher',
			status: 'active',
			departmentRoles: { esl: 'admin' }
		});

		// All displays admin queries/mutations should reject
		await expect(t.query(api.displays.list, {})).rejects.toThrow(/Forbidden/i);
		await expect(
			t.mutation(api.displays.approvePairing, { code: '123456', name: 'TV' })
		).rejects.toThrow(/Forbidden/i);
		await expect(
			t.mutation(api.displays.setDefaultPlaylist, {
				displayId: claimed.displayId,
				playlistId: null
			})
		).rejects.toThrow(/Forbidden/i);
		await expect(t.mutation(api.displays.revoke, { displayId: claimed.displayId })).rejects.toThrow(
			/Forbidden/i
		);
	});
});
