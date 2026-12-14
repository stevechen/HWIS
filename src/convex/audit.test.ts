import { expect, test, describe, afterEach, vi } from 'vite-plus/test';
import { convexTest, modules, createStudentWithClass, mockAuthUser, seedUser } from './test.setup';
import schema from './schema';
import { api } from './_generated/api';
import { getAuditActionLabel } from './audit';
import type { Id } from './_generated/dataModel';

describe('audit.list query', () => {
	afterEach(() => vi.restoreAllMocks());

	test('returns empty array when no logs exist', async () => {
		const t = await convexTest(schema, modules);
		const logs = await t.query(api.audit.list, {});
		expect(logs).toEqual([]);
	});

	test('returns empty array for non-admin callers', async () => {
		const t = await convexTest(schema, modules);
		const teacherId = await seedUser(t, {
			authId: 'non-admin-audit',
			name: 'Regular Teacher',
			role: 'teacher',
			status: 'active'
		});
		await t.run(async (ctx) => {
			await ctx.db.insert('audit_logs', {
				action: 'create_evaluation',
				performerId: teacherId,
				targetTable: 'evaluations',
				targetId: 'eval1',
				oldValue: null,
				newValue: { value: 1 },
				timestamp: Date.now()
			});
		});

		mockAuthUser({ authId: 'non-admin-audit', name: 'Regular Teacher', role: 'teacher' });
		const logs = await t.query(api.audit.list, {});
		expect(logs).toEqual([]);
	});

	test('filters by action type and performerId, ordered by timestamp desc with performer name', async () => {
		const t = await convexTest(schema, modules);
		const teacherA = await seedUser(t, {
			authId: 'audit-teacher-a',
			name: 'Jane Smith',
			role: 'teacher',
			status: 'active'
		});
		const teacherB = await seedUser(t, {
			authId: 'audit-teacher-b',
			name: 'Bob Admin',
			role: 'admin',
			status: 'active'
		});

		await t.run(async (ctx) => {
			await ctx.db.insert('audit_logs', {
				action: 'create_evaluation',
				performerId: teacherA,
				targetTable: 'evaluations',
				targetId: 'eval1',
				oldValue: null,
				newValue: { value: 1 },
				timestamp: 1000
			});
			await ctx.db.insert('audit_logs', {
				action: 'delete_evaluation',
				performerId: teacherA,
				targetTable: 'evaluations',
				targetId: 'eval2',
				oldValue: { value: 1 },
				newValue: null,
				timestamp: 2000
			});
			await ctx.db.insert('audit_logs', {
				action: 'update_user_role',
				performerId: teacherB,
				targetTable: 'users',
				targetId: teacherA.toString(),
				oldValue: { role: 'teacher' },
				newValue: { role: 'admin' },
				timestamp: 3000
			});
		});

		const all = await t.query(api.audit.list, {});
		expect(all).toHaveLength(3);
		expect(all.map((l) => l.timestamp)).toEqual([3000, 2000, 1000]);
		expect(all[0].performerName).toBe('Bob Admin');
		expect(all[1].performerName).toBe('Jane Smith');

		const onlyCreates = await t.query(api.audit.list, { action: 'create_evaluation' });
		expect(onlyCreates).toHaveLength(1);
		expect(onlyCreates[0].action).toBe('create_evaluation');
		expect(onlyCreates[0].performerName).toBe('Jane Smith');

		const onlyTeacherB = await t.query(api.audit.list, { performerId: teacherB });
		expect(onlyTeacherB).toHaveLength(1);
		expect(onlyTeacherB[0].action).toBe('update_user_role');

		const limited = await t.query(api.audit.list, { limit: 2 });
		expect(limited).toHaveLength(2);
		expect(limited.map((l) => l.timestamp)).toEqual([3000, 2000]);
	});

	test('handles null newValue/oldValue without throwing', async () => {
		const t = await convexTest(schema, modules);
		const teacherId = await seedUser(t, {
			authId: 'audit-null-val',
			name: 'Null Val Teacher',
			role: 'teacher',
			status: 'active'
		});

		await t.run(async (ctx) => {
			await ctx.db.insert('audit_logs', {
				action: 'create_evaluation',
				performerId: teacherId,
				targetTable: 'evaluations',
				targetId: 'eval3',
				oldValue: null,
				newValue: null,
				timestamp: Date.now()
			});
		});

		const logs = await t.query(api.audit.list, {});
		expect(logs).toHaveLength(1);
		expect(logs[0].newValue).toBeNull();
		expect(logs[0].oldValue).toBeNull();
	});
});

describe('getAuditActionLabel', () => {
	test('maps known audit actions and falls back to raw action for unknown ones', () => {
		expect(getAuditActionLabel('create_evaluation')).toBe('Created');
		expect(getAuditActionLabel('delete_evaluation')).toBe('Deleted');
		expect(getAuditActionLabel('update_user_role')).toBe('Role Updated');
		expect(getAuditActionLabel('update_user_status')).toBe('Status Updated');
		expect(getAuditActionLabel('create_student')).toBe('Student Added');
		expect(getAuditActionLabel('update_student')).toBe('Student Updated');
		expect(getAuditActionLabel('delete_student')).toBe('Student Deleted');
		expect(getAuditActionLabel('seed_data')).toBe('Seeded');
		expect(getAuditActionLabel('custom_unknown_action')).toBe('custom_unknown_action');
	});
});

// --- Enrichment tests ---

describe('audit.list enrichment', () => {
	async function createAuditChain(t: Awaited<ReturnType<typeof convexTest>>) {
		const teacher = await t.run(async (ctx) => {
			return await ctx.db.insert('users', {
				authId: 'audit-teacher',
				name: 'Audit Teacher',
				role: 'teacher',
				status: 'active'
			});
		});

		const { classId, studentId } = await createStudentWithClass(t, {
			englishName: 'Audit Student',
			chineseName: '審計學生',
			studentId: '7001001',
			grade: 10,
			classNum: '1',
			status: 'Enrolled'
		});

		const categoryId = await t.run(async (ctx) => {
			return await ctx.db.insert('point_categories', {
				name: 'Creativity',
				casAlignment: ['Creativity']
			});
		});

		const evaluationId = await t.run(async (ctx) => {
			return await ctx.db.insert('evaluations', {
				studentId,
				teacherId: teacher,
				value: 2,
				categoryId,
				details: 'Good work',
				timestamp: Date.now(),
				semesterId: 'sem-1'
			});
		});

		const auditLogId = await t.run(async (ctx) => {
			return await ctx.db.insert('audit_logs', {
				action: 'create_evaluation',
				performerId: teacher,
				targetTable: 'evaluations',
				targetId: evaluationId,
				oldValue: null,
				newValue: {
					studentId,
					value: 2,
					category: 'Creativity'
				},
				timestamp: Date.now()
			});
		});

		return { teacher, classId, studentId, categoryId, evaluationId, auditLogId };
	}

	test('audit.list returns fully enriched entries', async () => {
		const t = await convexTest(schema, modules);

		const { teacher } = await createAuditChain(t);

		const tAuthed = t.withIdentity({ authId: 'test-token-admin-mock' });

		const results = await tAuthed.query(api.audit.list, {});

		expect(results).toHaveLength(1);
		const entry = results[0];

		expect(entry.performerId).toBe(teacher.toString());
		expect(entry.performerName).toBe('Audit Teacher');
		expect(entry.actionLabel).toBe('Created');
		expect(entry.studentName).toBe('Audit Student');
		expect(entry.studentId).toBe('7001001');
		expect(entry.studentGrade).toBe(10);
		expect(entry.studentGradeDisplay).toBe('10-1');
		expect(entry.category).toBe('Creativity');
		expect(entry.points).toBe(2);
		expect(entry.details).toBe('Good work');
	});

	test('audit.list falls back when student is deleted', async () => {
		const t = await convexTest(schema, modules);

		const { studentId } = await createAuditChain(t);

		await t.run(async (ctx) => {
			await ctx.db.delete(studentId as Id<'students'>);
		});

		const tAuthed = t.withIdentity({ authId: 'test-token-admin-mock' });

		const results = await tAuthed.query(api.audit.list, {});

		expect(results).toHaveLength(1);
		const entry = results[0];

		expect(entry.studentName).toBeNull();
		expect(entry.studentId).toBeNull();
		expect(entry.studentGrade).toBeNull();
		expect(entry.studentGradeDisplay).toBeNull();
	});

	test('audit.list respects limit and returns correct order', async () => {
		const t = await convexTest(schema, modules);

		const teacher = await t.run(async (ctx) => {
			return await ctx.db.insert('users', {
				authId: 'audit-teacher-pagination',
				name: 'Pagination Teacher',
				role: 'teacher',
				status: 'active'
			});
		});

		const { studentId } = await createStudentWithClass(t, {
			englishName: 'Pagination Student',
			chineseName: '分頁學生',
			studentId: '7001002',
			grade: 10,
			classNum: '1',
			status: 'Enrolled'
		});

		const categoryId = await t.run(async (ctx) => {
			return await ctx.db.insert('point_categories', {
				name: 'Creativity',
				casAlignment: ['Creativity']
			});
		});

		for (let i = 0; i < 3; i++) {
			const evalId = await t.run(async (ctx) => {
				return await ctx.db.insert('evaluations', {
					studentId,
					teacherId: teacher,
					value: i + 1,
					categoryId,
					details: `Eval ${i}`,
					timestamp: Date.now() + i,
					semesterId: 'sem-1'
				});
			});

			await t.run(async (ctx) => {
				await ctx.db.insert('audit_logs', {
					action: 'create_evaluation',
					performerId: teacher,
					targetTable: 'evaluations',
					targetId: evalId,
					oldValue: null,
					newValue: {
						studentId,
						value: i + 1,
						category: 'Creativity'
					},
					timestamp: Date.now() + i
				});
			});
		}

		const tAuthed = t.withIdentity({ authId: 'test-token-admin-mock' });

		const limited = await tAuthed.query(api.audit.list, { limit: 2 });

		expect(limited).toHaveLength(2);
		expect(limited[0].points).toBe(3);
		expect(limited[1].points).toBe(2);

		const allResults = await tAuthed.query(api.audit.list, {});
		expect(allResults).toHaveLength(3);
		expect(allResults[0].points).toBe(3);
		expect(allResults[1].points).toBe(2);
		expect(allResults[2].points).toBe(1);
	});

	test('audit.list action labels map correctly', async () => {
		const t = await convexTest(schema, modules);

		const admin = await t.run(async (ctx) => {
			return await ctx.db.insert('users', {
				authId: 'audit-admin-labels',
				name: 'Label Admin',
				role: 'admin',
				status: 'active'
			});
		});

		await t.run(async (ctx) => {
			await ctx.db.insert('audit_logs', {
				action: 'update_user_role',
				performerId: admin,
				targetTable: 'users',
				targetId: 'target-user',
				oldValue: { role: 'teacher' },
				newValue: { role: 'admin' },
				timestamp: Date.now()
			});
		});

		await t.run(async (ctx) => {
			await ctx.db.insert('audit_logs', {
				action: 'delete_student',
				performerId: admin,
				targetTable: 'students',
				targetId: 'deleted-student',
				oldValue: { englishName: 'Deleted' },
				newValue: null,
				timestamp: Date.now()
			});
		});

		const tAuthed = t.withIdentity({ authId: 'test-token-admin-mock' });

		const results = await tAuthed.query(api.audit.list, {});

		const roleUpdate = results.find((r) => r.action === 'update_user_role');
		const studentDelete = results.find((r) => r.action === 'delete_student');

		expect(roleUpdate?.actionLabel).toBe('Role Updated');
		expect(studentDelete?.actionLabel).toBe('Student Deleted');
	});
});
