import { describe, it, expect, afterEach, vi } from 'vite-plus/test';
import { convexTest, modules, seedUser, mockAuthUser } from '../test.setup';
import { api } from '../_generated/api';
import schema from '../schema';

describe('esl.staff.deleteUser', () => {
	afterEach(() => vi.restoreAllMocks());

	it('only super can delete an ESL staff user and unassigns their classes without deleting them', async () => {
		const t = await convexTest(schema, modules);
		// Super actor (global super, no departmentRoles.esl needed)
		await seedUser(t, {
			authId: 'super-auth',
			name: 'Super',
			role: 'super',
			status: 'active'
		});
		mockAuthUser({ authId: 'super-auth' });

		// Target staff
		const target = await seedUser(t, {
			authId: 'target-auth',
			name: 'Target',
			role: 'teacher',
			status: 'active',
			departmentRoles: { esl: 'teacher' }
		});

		const { classIds } = await t.mutation(api.esl.cohorts.create, {
			year: '2025-2026',
			grade: 7,
			level: 'Basic',
			classNumber: '1'
		});
		await t.mutation(api.esl.classes.assignTeacher, { id: classIds[0], teacherId: target });
		const meetingId = await t.run((ctx) =>
			ctx.db.insert('esl_class_meetings', {
				classId: classIds[0],
				year: '2025-2026',
				day: 'Monday',
				period: 1
			})
		);

		const result = await t.mutation(api.esl.staff.deleteUser, { userId: target });
		expect(result).toMatchObject({ success: true, userId: target });

		// Verify user deleted, while class + meeting survive with teacherId unassigned.
		const deleted = await t.run((ctx) => ctx.db.get(target));
		expect(deleted).toBeNull();
		const preservedClass = await t.run((ctx) => ctx.db.get(classIds[0]));
		expect(preservedClass).not.toBeNull();
		expect(preservedClass?.teacherId).toBeUndefined();
		const preservedMeeting = await t.run((ctx) => ctx.db.get(meetingId));
		expect(preservedMeeting).not.toBeNull();
	});

	it('rejects non-super actors', async () => {
		const t = await convexTest(schema, modules);
		await seedUser(t, {
			authId: 'admin-auth',
			name: 'Admin',
			role: 'admin',
			status: 'active',
			departmentRoles: { esl: 'admin' }
		});
		mockAuthUser({ authId: 'admin-auth' });

		const other = await seedUser(t, {
			authId: 'other-auth',
			name: 'Other',
			role: 'teacher',
			status: 'active',
			departmentRoles: { esl: 'teacher' }
		});

		await expect(t.mutation(api.esl.staff.deleteUser, { userId: other })).rejects.toThrow(
			/Only Super/
		);
	});

	it('rejects self-delete', async () => {
		const t = await convexTest(schema, modules);
		const self = await seedUser(t, {
			authId: 'self-auth',
			name: 'Self',
			role: 'super',
			status: 'active'
		});
		mockAuthUser({ authId: 'self-auth' });

		await expect(t.mutation(api.esl.staff.deleteUser, { userId: self })).rejects.toThrow(
			/You cannot delete yourself/
		);
	});
});
