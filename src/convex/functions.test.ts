import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { api } from './_generated/api';
import schema from './schema';
import { convexTest, mockAuthUser, modules, seedEslStaff, seedUser } from './test.setup';

describe('typed Convex auth wrappers', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('eslStaffQuery rejects unauthenticated, pending, and international-only callers and admits ESL staff', async () => {
		const t = await convexTest(schema, modules);

		mockAuthUser(null);
		await expect(t.query(api.esl.semesters.list, {})).rejects.toThrow(/Unauthorized/);

		await seedUser(t, {
			authId: 'intl-teacher',
			role: 'teacher',
			status: 'active',
			departmentRoles: { international: 'teacher' }
		});
		mockAuthUser({ authId: 'intl-teacher' });
		await expect(t.query(api.esl.semesters.list, {})).rejects.toThrow(/ESL staff access required/);

		await seedEslStaff(t, { authId: 'pending-esl', eslRole: 'teacher', status: 'pending' });
		await expect(t.query(api.esl.semesters.list, {})).rejects.toThrow(/ESL staff access required/);

		await seedEslStaff(t, { authId: 'active-esl', eslRole: 'teacher', status: 'active' });
		await expect(t.query(api.esl.semesters.list, {})).resolves.toEqual([]);
	});

	it('eslAdminMutation rejects ESL teachers and admits ESL admins', async () => {
		const t = await convexTest(schema, modules);

		await seedEslStaff(t, { authId: 'esl-teacher', eslRole: 'teacher', status: 'active' });
		await expect(
			t.mutation(api.esl.semesters.create, {
				year: '2026-2027',
				term: 'S1',
				startDate: '2026-08-31',
				eslRoomLimit: 'E'
			})
		).rejects.toThrow(/ESL admin access required/);

		await seedEslStaff(t, { authId: 'esl-admin', eslRole: 'admin', status: 'active' });
		const id = await t.mutation(api.esl.semesters.create, {
			year: '2026-2027',
			term: 'S1',
			startDate: '2026-08-31',
			eslRoomLimit: 'E'
		});
		expect(id).toBeTruthy();
	});

	it('internationalStaffQuery blocks ESL-only staff and admits International staff', async () => {
		const t = await convexTest(schema, modules);
		const { classId } = await t.run(async (ctx) => {
			const cId = await ctx.db.insert('classes', { grade: 7, class: '1' });
			return { classId: cId };
		});
		const studentId = await t.run(async (ctx) =>
			ctx.db.insert('students', {
				englishName: 'Alex',
				chineseName: '亞歷克斯',
				studentId: '100001',
				classId,
				status: 'Enrolled',
				note: ''
			})
		);

		mockAuthUser(null);
		await expect(t.query(api.evaluations.getStudent, { studentId })).rejects.toThrow(
			/Unauthorized/
		);

		await seedEslStaff(t, { authId: 'esl-only-admin', eslRole: 'admin', status: 'active' });
		await expect(t.query(api.evaluations.getStudent, { studentId })).rejects.toThrow(
			/International staff access required/
		);

		await seedUser(t, {
			authId: 'intl-active',
			role: 'teacher',
			status: 'active',
			departmentRoles: { international: 'teacher' }
		});
		mockAuthUser({ authId: 'intl-active' });
		const student = await t.query(api.evaluations.getStudent, { studentId });
		expect(student?._id).toBe(studentId);
	});

	it('adminMutation rejects non-admin and pending callers and admits active admins', async () => {
		const t = await convexTest(schema, modules);

		mockAuthUser(null);
		await expect(t.query(api.displays.list, {})).rejects.toThrow(/Unauthorized/);

		await seedUser(t, {
			authId: 'teacher-1',
			role: 'teacher',
			status: 'active',
			departmentRoles: { international: 'teacher' }
		});
		mockAuthUser({ authId: 'teacher-1' });
		await expect(t.query(api.displays.list, {})).rejects.toThrow(/Admin or super role required/);

		await seedUser(t, {
			authId: 'admin-pending',
			role: 'admin',
			status: 'pending',
			departmentRoles: { international: 'admin' }
		});
		mockAuthUser({ authId: 'admin-pending' });
		await expect(t.query(api.displays.list, {})).rejects.toThrow(/Admin or super role required/);

		await seedUser(t, {
			authId: 'admin-active',
			role: 'admin',
			status: 'active',
			departmentRoles: { international: 'admin' }
		});
		mockAuthUser({ authId: 'admin-active' });
		await expect(t.query(api.displays.list, {})).resolves.toEqual([]);
	});

	it('gameQuery injects ctx.gameAccess for ESL staff and rejects non-ESL callers', async () => {
		const t = await convexTest(schema, modules);

		mockAuthUser(null);
		await expect(t.query(api.games.sets.listMySets, {})).rejects.toThrow(/Unauthorized/);

		await seedUser(t, {
			authId: 'intl-only-game',
			role: 'teacher',
			status: 'active',
			departmentRoles: { international: 'teacher' }
		});
		mockAuthUser({ authId: 'intl-only-game' });
		await expect(t.query(api.games.sets.listMySets, {})).rejects.toThrow(
			/ESL staff access required/
		);

		await seedEslStaff(t, { authId: 'esl-game-teacher', eslRole: 'teacher', status: 'active' });
		await expect(t.query(api.games.sets.listMySets, {})).resolves.toEqual([]);
	});

	it('publicQuery permits unauthenticated reads where intended', async () => {
		const t = await convexTest(schema, modules);
		mockAuthUser(null);
		const config = await t.query(api.leaderboards.getPublicConfig, { board: 'houses' });
		expect(config.board).toBe('houses');
		expect(config.enabled).toBe(true);
	});
});
