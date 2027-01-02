import { describe, it, expect, vi, beforeEach, afterEach } from 'vite-plus/test';
import { convexTest as rawConvexTest } from 'convex-test';
import { modules, createMockAdapter } from './test.setup';
import { api } from './_generated/api';
import schema from './schema';
import { authComponent } from './auth';
import type { MutationCtx } from './_generated/server';
import { weekStartOf } from './shared/evaluation_week';

/**
 * Seeds one tagged row in every table the two departments own, all sharing one
 * tag, so a scoped teardown can be judged by what it left behind rather than
 * only by what it reported.
 */
async function seedDepartmentGraphs(ctx: MutationCtx, tag: string) {
	const teacher = await ctx.db.insert('users', {
		authId: 'e2e_teacher1',
		name: 'Teacher',
		role: 'teacher',
		status: 'active'
	});

	const hwisClass = await ctx.db.insert('classes', { grade: 7, class: '1', e2eTag: tag });
	const hwisStudent = await ctx.db.insert('students', {
		englishName: 'HWIS Student',
		chineseName: '國際',
		studentId: 'S1',
		classId: hwisClass,
		status: 'Enrolled',
		e2eTag: tag
	});
	const category = await ctx.db.insert('point_categories', { name: 'Category', e2eTag: tag });
	await ctx.db.insert('evaluations', {
		studentId: hwisStudent,
		teacherId: teacher,
		value: 1,
		categoryId: category,
		details: '',
		timestamp: 1,
		semesterId: 'S1',
		e2eTag: tag
	});
	await ctx.db.insert('house_events', {
		title: 'HWIS Event',
		startDate: 1,
		endDate: 2,
		e2eTag: tag
	});
	await ctx.db.insert('audit_logs', {
		action: 'create',
		performerId: teacher,
		targetTable: 'students',
		targetId: hwisStudent,
		timestamp: 1,
		e2eTag: tag
	});

	const semester = await ctx.db.insert('esl_semesters', {
		year: '2025-2026',
		term: 'S1',
		startDate: '2025-08-25',
		e2eTag: tag
	});
	await ctx.db.insert('esl_events', {
		semesterId: semester,
		type: 'no_school',
		title: 'ESL Event',
		target: 'all',
		date: '2025-09-01',
		e2eTag: tag
	});
	const cohort = await ctx.db.insert('esl_cohorts', {
		year: '2025-2026',
		grade: 7,
		level: 'A',
		classNumber: '1',
		status: 'active',
		createdAt: 1,
		e2eTag: tag
	});
	const eslClass = await ctx.db.insert('esl_classes', {
		cohortId: cohort,
		type: 'CLIL',
		name: 'G7-A-1-CLIL',
		status: 'active',
		createdAt: 1
	});
	await ctx.db.insert('esl_students', {
		cohortId: cohort,
		englishName: 'ESL Student',
		chineseName: '學生',
		schoolStudentId: '7001001',
		chineseClass: 'J101',
		status: 'active',
		enrolledAt: 1,
		e2eTag: tag
	});
	await ctx.db.insert('esl_class_meetings', {
		classId: eslClass,
		year: '2025-2026',
		day: 'Monday',
		period: 1,
		e2eTag: tag
	});
	await ctx.db.insert('teacher_notes', {
		classId: eslClass,
		date: '2025-09-01',
		teacherId: teacher,
		text: 'Note',
		updatedAt: 1,
		updatedBy: teacher,
		e2eTag: tag
	});
	await ctx.db.insert('esl_teacher_availability', {
		teacherId: teacher,
		year: '2025-2026',
		day: 'Monday',
		period: 1,
		e2eTag: tag
	});
}

describe('test data lifecycle', () => {
	beforeEach(() => {
		vi.restoreAllMocks();
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('teardownByTag scope all removes tagged rows across every table and leaves untagged data', async () => {
		const t = rawConvexTest(schema, modules);
		await t.run(async (ctx) => {
			const taggedClass = await ctx.db.insert('classes', {
				grade: 7,
				class: '1',
				e2eTag: 'e2e-test_x'
			});
			const untaggedClass = await ctx.db.insert('classes', { grade: 8, class: '1' });
			const teacher = await ctx.db.insert('users', {
				authId: 'e2e_teacher1',
				name: 'Teacher',
				role: 'teacher',
				status: 'active'
			});
			const taggedStudent = await ctx.db.insert('students', {
				englishName: 'Tagged Student',
				chineseName: '標記',
				studentId: 'TS1',
				classId: taggedClass,
				status: 'Enrolled',
				e2eTag: 'e2e-test_x'
			});
			await ctx.db.insert('students', {
				englishName: 'Real Student',
				chineseName: '真實',
				studentId: 'RS1',
				classId: untaggedClass,
				status: 'Enrolled'
			});
			const category = await ctx.db.insert('point_categories', {
				name: 'Tagged Category',
				e2eTag: 'e2e-test_x'
			});
			await ctx.db.insert('evaluations', {
				studentId: taggedStudent,
				teacherId: teacher,
				value: 1,
				categoryId: category,
				details: '',
				timestamp: 1,
				semesterId: 'S1',
				e2eTag: 'e2e-test_x'
			});
			await ctx.db.insert('audit_logs', {
				action: 'create',
				performerId: teacher,
				targetTable: 'students',
				targetId: 'x',
				timestamp: 1,
				e2eTag: 'e2e-test_x'
			});
			await ctx.db.insert('house_events', {
				title: 'Tagged Event',
				startDate: 1,
				endDate: 2,
				e2eTag: 'e2e-test_x'
			});
			await ctx.db.insert('house_events', {
				title: 'Untagged Event',
				startDate: 1,
				endDate: 2
			});
			await ctx.db.insert('backups', {
				filename: 'tagged.json',
				data: {},
				createdAt: 1,
				e2eTag: 'e2e-test_x'
			});
		});

		const result = await t.mutation(api.testLifecycle.teardownByTag, {
			scope: 'all',
			e2eTag: 'e2e-test_x'
		});
		expect(result.deleted).toEqual({
			students: 1,
			evaluations: 1,
			audit_logs: 1,
			point_categories: 1,
			house_events: 1,
			backups: 1,
			classes: 1
		});

		const snapshot = await t.run(async (ctx) => {
			const students = await ctx.db.query('students').collect();
			const categories = await ctx.db.query('point_categories').collect();
			const evaluations = await ctx.db.query('evaluations').collect();
			const audit = await ctx.db.query('audit_logs').collect();
			const events = await ctx.db.query('house_events').collect();
			const backups = await ctx.db.query('backups').collect();
			const classes = await ctx.db.query('classes').collect();
			return { students, categories, evaluations, audit, events, backups, classes };
		});

		expect(snapshot.students.map((s) => s.studentId)).toEqual(['RS1']);
		expect(snapshot.categories).toHaveLength(0);
		expect(snapshot.evaluations).toHaveLength(0);
		expect(snapshot.audit).toHaveLength(0);
		expect(snapshot.events.map((e) => e.title)).toEqual(['Untagged Event']);
		expect(snapshot.backups).toHaveLength(0);
		// The tagged student's class became orphaned; the untagged class survives.
		expect(snapshot.classes).toHaveLength(1);
	});

	it('teardownByTag removes weekly report snapshots for the weeks it deletes', async () => {
		const t = rawConvexTest(schema, modules);
		const evaluationTimestamp = Date.parse('2026-10-14T02:00:00Z');
		const touchedWeekStart = weekStartOf(evaluationTimestamp);
		const untouchedWeekStart = touchedWeekStart - 7 * 24 * 60 * 60 * 1000;

		await t.run(async (ctx) => {
			const cls = await ctx.db.insert('classes', {
				grade: 7,
				class: '1',
				e2eTag: 'e2e-test_wr'
			});
			const teacher = await ctx.db.insert('users', {
				authId: 'e2e_teacher1',
				name: 'Teacher',
				role: 'teacher',
				status: 'active'
			});
			const student = await ctx.db.insert('students', {
				englishName: 'Tagged Student',
				chineseName: '標記',
				studentId: 'WR1',
				classId: cls,
				status: 'Enrolled',
				e2eTag: 'e2e-test_wr'
			});
			const category = await ctx.db.insert('point_categories', { name: 'Category' });
			await ctx.db.insert('evaluations', {
				studentId: student,
				teacherId: teacher,
				value: 1,
				categoryId: category,
				details: '',
				timestamp: evaluationTimestamp,
				semesterId: 'S1',
				e2eTag: 'e2e-test_wr'
			});
			await ctx.db.insert('weekly_report_weeks', {
				weekStart: touchedWeekStart,
				studentCount: 1,
				generatedAt: 1
			});
			await ctx.db.insert('weekly_report_weeks', {
				weekStart: untouchedWeekStart,
				studentCount: 5,
				generatedAt: 1
			});
		});

		const result = await t.mutation(api.testLifecycle.teardownByTag, {
			scope: 'evaluations',
			e2eTag: 'e2e-test_wr'
		});

		expect(result.deleted).toMatchObject({ evaluations: 1, weekly_report_weeks: 1 });
		const weeks = await t.run(async (ctx) =>
			(await ctx.db.query('weekly_report_weeks').collect()).map((row) => row.weekStart)
		);
		expect(weeks).toEqual([untouchedWeekStart]);
	});

	it('teardownByTag cascades to untagged evaluations and audit logs of tagged students', async () => {
		const t = rawConvexTest(schema, modules);
		await t.run(async (ctx) => {
			const cls = await ctx.db.insert('classes', {
				grade: 7,
				class: '1',
				e2eTag: 'e2e-test_x'
			});
			const teacher = await ctx.db.insert('users', {
				authId: 'e2e_teacher1',
				name: 'Teacher',
				role: 'teacher',
				status: 'active'
			});
			const student = await ctx.db.insert('students', {
				englishName: 'S',
				chineseName: '',
				studentId: 'S1',
				classId: cls,
				status: 'Enrolled',
				e2eTag: 'e2e-test_x'
			});
			const category = await ctx.db.insert('point_categories', { name: 'Cat' });
			// Untagged evaluation referencing the tagged student.
			const evaluation = await ctx.db.insert('evaluations', {
				studentId: student,
				teacherId: teacher,
				value: 1,
				categoryId: category,
				details: '',
				timestamp: 1,
				semesterId: 'S1'
			});
			// Untagged audit log referencing the deleted evaluation.
			await ctx.db.insert('audit_logs', {
				action: 'create_evaluation',
				performerId: teacher,
				targetTable: 'evaluations',
				targetId: evaluation,
				timestamp: 1
			});
		});

		const result = await t.mutation(api.testLifecycle.teardownByTag, {
			scope: 'students',
			e2eTag: 'e2e-test_x'
		});
		expect(result.deleted.students).toBe(1);
		expect(result.deleted.evaluations).toBe(1);
		expect(result.deleted.audit_logs).toBe(1);

		const snapshot = await t.run(async (ctx) => {
			const students = await ctx.db.query('students').collect();
			const evaluations = await ctx.db.query('evaluations').collect();
			const audit = await ctx.db.query('audit_logs').collect();
			return { students, evaluations, audit };
		});
		expect(snapshot.students).toHaveLength(0);
		expect(snapshot.evaluations).toHaveLength(0);
		expect(snapshot.audit).toHaveLength(0);
	});

	it('teardownByTag preserves untagged classes and classes owned by another tag', async () => {
		const t = rawConvexTest(schema, modules);
		await t.run(async (ctx) => {
			const owned = await ctx.db.insert('classes', {
				grade: 7,
				class: '1',
				e2eTag: 'e2e-test_a'
			});
			await ctx.db.insert('classes', { grade: 7, class: '2' });
			await ctx.db.insert('classes', { grade: 7, class: '3', e2eTag: 'e2e-test_b' });
			await ctx.db.insert('students', {
				englishName: 'Owned',
				chineseName: '',
				studentId: 'OWNED',
				classId: owned,
				status: 'Enrolled',
				e2eTag: 'e2e-test_a'
			});
		});

		await t.mutation(api.testLifecycle.teardownByTag, {
			scope: 'all',
			e2eTag: 'e2e-test_a'
		});

		const classes = await t.run(async (ctx) => ctx.db.query('classes').collect());
		expect(
			classes
				.map((cls) => cls.class)
				.sort((a, b) => ((a ?? '') < (b ?? '') ? -1 : (a ?? '') > (b ?? '') ? 1 : 0))
		).toEqual(['2', '3']);
	});

	it('teardownByTag scope categories only removes tagged categories', async () => {
		const t = rawConvexTest(schema, modules);
		await t.run(async (ctx) => {
			const cls = await ctx.db.insert('classes', { grade: 7, class: '1' });
			await ctx.db.insert('students', {
				englishName: 'S',
				chineseName: '',
				studentId: 'S1',
				classId: cls,
				status: 'Enrolled',
				e2eTag: 'e2e-test_x'
			});
			await ctx.db.insert('point_categories', { name: 'Cat', e2eTag: 'e2e-test_x' });
		});

		const result = await t.mutation(api.testLifecycle.teardownByTag, {
			scope: 'categories',
			e2eTag: 'e2e-test_x'
		});
		expect(result.deleted).toEqual({ point_categories: 1 });

		const snapshot = await t.run(async (ctx) => {
			const students = await ctx.db.query('students').collect();
			const categories = await ctx.db.query('point_categories').collect();
			return { students, categories };
		});
		expect(snapshot.students).toHaveLength(1);
		expect(snapshot.categories).toHaveLength(0);
	});

	it('teardownByTag scope houseEvents removes tagged events only', async () => {
		const t = rawConvexTest(schema, modules);
		await t.run(async (ctx) => {
			await ctx.db.insert('house_events', {
				title: 'Tagged',
				startDate: 1,
				endDate: 2,
				e2eTag: 'e2e-test_x'
			});
			await ctx.db.insert('house_events', { title: 'Untagged', startDate: 1, endDate: 2 });
		});

		const result = await t.mutation(api.testLifecycle.teardownByTag, {
			scope: 'houseEvents',
			e2eTag: 'e2e-test_x'
		});
		expect(result.deleted).toEqual({ house_events: 1 });

		const events = await t.run(async (ctx) => ctx.db.query('house_events').collect());
		expect(events.map((e) => e.title)).toEqual(['Untagged']);
	});

	it('teardownByTag scope backups removes tagged backups only', async () => {
		const t = rawConvexTest(schema, modules);
		await t.run(async (ctx) => {
			await ctx.db.insert('backups', {
				filename: 'tagged.json',
				data: {},
				createdAt: 1,
				e2eTag: 'e2e-test_x'
			});
			await ctx.db.insert('backups', { filename: 'real.json', data: {}, createdAt: 1 });
		});

		const result = await t.mutation(api.testLifecycle.teardownByTag, {
			scope: 'backups',
			e2eTag: 'e2e-test_x'
		});
		expect(result.deleted).toEqual({ backups: 1 });

		const backups = await t.run(async (ctx) => ctx.db.query('backups').collect());
		expect(backups.map((b) => b.filename)).toEqual(['real.json']);
	});

	it('scope international removes only International and legacy tagged backups with their chunks', async () => {
		const t = rawConvexTest(schema, modules);
		const { internationalId, legacyId, eslId } = await t.run(async (ctx) => {
			const internationalId = await ctx.db.insert('backups', {
				filename: 'hwis.json',
				department: 'international',
				createdAt: 1,
				e2eTag: 'e2e-test_x'
			});
			const legacyId = await ctx.db.insert('backups', {
				filename: 'legacy.json',
				createdAt: 1,
				e2eTag: 'e2e-test_x'
			});
			const eslId = await ctx.db.insert('backups', {
				filename: 'esl.json',
				department: 'esl',
				createdAt: 1,
				e2eTag: 'e2e-test_x'
			});
			for (const backupId of [internationalId, legacyId, eslId]) {
				await ctx.db.insert('backup_chunks', { backupId, chunkIndex: 0, data: '{}' });
			}
			return { internationalId, legacyId, eslId };
		});

		const result = await t.mutation(api.testLifecycle.teardownByTag, {
			scope: 'international',
			e2eTag: 'e2e-test_x'
		});
		expect(result.deleted).toEqual({ backups: 2 });

		expect(await t.run(async (ctx) => ctx.db.get(internationalId))).toBeNull();
		expect(await t.run(async (ctx) => ctx.db.get(legacyId))).toBeNull();
		expect(await t.run(async (ctx) => ctx.db.get(eslId))).not.toBeNull();

		const chunks = await t.run(async (ctx) => ctx.db.query('backup_chunks').collect());
		expect(chunks.map((chunk) => chunk.backupId)).toEqual([eslId]);
	});

	it('scope esl removes only ESL tagged backups with their chunks', async () => {
		const t = rawConvexTest(schema, modules);
		const { internationalId, eslId } = await t.run(async (ctx) => {
			const internationalId = await ctx.db.insert('backups', {
				filename: 'hwis.json',
				department: 'international',
				createdAt: 1,
				e2eTag: 'e2e-test_x'
			});
			const eslId = await ctx.db.insert('backups', {
				filename: 'esl.json',
				department: 'esl',
				createdAt: 1,
				e2eTag: 'e2e-test_x'
			});
			for (const backupId of [internationalId, eslId]) {
				await ctx.db.insert('backup_chunks', { backupId, chunkIndex: 0, data: '{}' });
			}
			return { internationalId, eslId };
		});

		const result = await t.mutation(api.testLifecycle.teardownByTag, {
			scope: 'esl',
			e2eTag: 'e2e-test_x'
		});
		expect(result.deleted).toEqual({ backups: 1 });

		expect(await t.run(async (ctx) => ctx.db.get(eslId))).toBeNull();
		expect(await t.run(async (ctx) => ctx.db.get(internationalId))).not.toBeNull();

		const chunks = await t.run(async (ctx) => ctx.db.query('backup_chunks').collect());
		expect(chunks.map((chunk) => chunk.backupId)).toEqual([internationalId]);
	});

	it('scope all removes tagged backups from both departments', async () => {
		const t = rawConvexTest(schema, modules);
		await t.run(async (ctx) => {
			await ctx.db.insert('backups', {
				filename: 'hwis.json',
				department: 'international',
				createdAt: 1,
				e2eTag: 'e2e-test_x'
			});
			await ctx.db.insert('backups', {
				filename: 'esl.json',
				department: 'esl',
				createdAt: 1,
				e2eTag: 'e2e-test_x'
			});
		});

		const result = await t.mutation(api.testLifecycle.teardownByTag, {
			scope: 'all',
			e2eTag: 'e2e-test_x'
		});
		expect(result.deleted.backups).toBe(2);
		expect(await t.run(async (ctx) => ctx.db.query('backups').collect())).toHaveLength(0);
	});

	it('teardownByTag scope auditLogs removes tagged logs and the test performer user', async () => {
		const t = rawConvexTest(schema, modules);
		await t.run(async (ctx) => {
			const performer = await ctx.db.insert('users', {
				authId: 'e2e-audit-abc',
				name: 'Performer',
				role: 'teacher',
				status: 'active'
			});
			await ctx.db.insert('audit_logs', {
				action: 'student_created',
				performerId: performer,
				targetTable: 'students',
				targetId: 'x',
				timestamp: 1,
				e2eTag: 'e2e-audit-abc'
			});
			await ctx.db.insert('audit_logs', {
				action: 'other',
				performerId: performer,
				targetTable: 'students',
				targetId: 'y',
				timestamp: 2,
				e2eTag: 'other-tag'
			});
		});

		const result = await t.mutation(api.testLifecycle.teardownByTag, {
			scope: 'auditLogs',
			e2eTag: 'e2e-audit-abc'
		});
		expect(result.deleted.audit_logs).toBe(1);
		expect(result.deleted.users).toBe(1);

		const snapshot = await t.run(async (ctx) => {
			const audit = await ctx.db.query('audit_logs').collect();
			const users = await ctx.db.query('users').collect();
			return { audit, users };
		});
		expect(snapshot.audit).toHaveLength(1);
		expect(snapshot.audit[0].e2eTag).toBe('other-tag');
		expect(snapshot.users).toHaveLength(0);
	});

	it('teardownByTag is idempotent', async () => {
		const t = rawConvexTest(schema, modules);
		await t.run(async (ctx) => {
			const cls = await ctx.db.insert('classes', { grade: 7, class: '1' });
			await ctx.db.insert('students', {
				englishName: 'S',
				chineseName: '',
				studentId: 'S1',
				classId: cls,
				status: 'Enrolled',
				e2eTag: 'e2e-test_x'
			});
		});

		const first = await t.mutation(api.testLifecycle.teardownByTag, {
			scope: 'all',
			e2eTag: 'e2e-test_x'
		});
		const second = await t.mutation(api.testLifecycle.teardownByTag, {
			scope: 'all',
			e2eTag: 'e2e-test_x'
		});
		expect(first.deleted.students).toBe(1);
		expect(second.deleted).toEqual({});
	});

	it('scope international removes HWIS rows only and leaves the ESL graph untouched', async () => {
		const t = rawConvexTest(schema, modules);
		await t.run(async (ctx) => {
			await seedDepartmentGraphs(ctx, 'e2e-test_x');
		});

		const result = await t.mutation(api.testLifecycle.teardownByTag, {
			scope: 'international',
			e2eTag: 'e2e-test_x'
		});

		// Every deleted key names an HWIS table; nothing prefixed `esl` appears.
		expect(
			Object.keys(result.deleted).sort((a, b) =>
				(a ?? '') < (b ?? '') ? -1 : (a ?? '') > (b ?? '') ? 1 : 0
			)
		).toEqual([
			'audit_logs',
			'classes',
			'evaluations',
			'house_events',
			'point_categories',
			'students'
		]);
		expect(result.deleted.students).toBe(1);

		const snapshot = await t.run(async (ctx) => ({
			hwisStudents: await ctx.db.query('students').collect(),
			categories: await ctx.db.query('point_categories').collect(),
			evaluations: await ctx.db.query('evaluations').collect(),
			houseEvents: await ctx.db.query('house_events').collect(),
			hwisClasses: await ctx.db.query('classes').collect(),
			eslSemesters: await ctx.db.query('esl_semesters').collect(),
			eslEvents: await ctx.db.query('esl_events').collect(),
			eslCohorts: await ctx.db.query('esl_cohorts').collect(),
			eslClasses: await ctx.db.query('esl_classes').collect(),
			eslStudents: await ctx.db.query('esl_students').collect(),
			eslMeetings: await ctx.db.query('esl_class_meetings').collect(),
			eslNotes: await ctx.db.query('teacher_notes').collect(),
			eslAvailability: await ctx.db.query('esl_teacher_availability').collect()
		}));

		expect(snapshot.hwisStudents).toHaveLength(0);
		expect(snapshot.categories).toHaveLength(0);
		expect(snapshot.evaluations).toHaveLength(0);
		expect(snapshot.houseEvents).toHaveLength(0);
		expect(snapshot.hwisClasses).toHaveLength(0);

		expect(snapshot.eslSemesters).toHaveLength(1);
		expect(snapshot.eslEvents).toHaveLength(1);
		expect(snapshot.eslCohorts).toHaveLength(1);
		expect(snapshot.eslClasses).toHaveLength(1);
		expect(snapshot.eslStudents).toHaveLength(1);
		expect(snapshot.eslMeetings).toHaveLength(1);
		expect(snapshot.eslNotes).toHaveLength(1);
		expect(snapshot.eslAvailability).toHaveLength(1);
	});

	it('scope esl removes the whole ESL graph and leaves HWIS rows untouched', async () => {
		const t = rawConvexTest(schema, modules);
		await t.run(async (ctx) => {
			await seedDepartmentGraphs(ctx, 'e2e-test_x');
		});

		const result = await t.mutation(api.testLifecycle.teardownByTag, {
			scope: 'esl',
			e2eTag: 'e2e-test_x'
		});

		expect(result.deleted).toEqual({
			esl_events: 1,
			teacher_notes: 1,
			esl_class_meetings: 1,
			esl_classes: 1,
			esl_students: 1,
			esl_teacher_availability: 1,
			esl_cohorts: 1,
			esl_semesters: 1
		});

		const snapshot = await t.run(async (ctx) => ({
			hwisStudents: await ctx.db.query('students').collect(),
			categories: await ctx.db.query('point_categories').collect(),
			evaluations: await ctx.db.query('evaluations').collect(),
			houseEvents: await ctx.db.query('house_events').collect(),
			hwisClasses: await ctx.db.query('classes').collect(),
			auditLogs: await ctx.db.query('audit_logs').collect(),
			eslSemesters: await ctx.db.query('esl_semesters').collect(),
			eslEvents: await ctx.db.query('esl_events').collect(),
			eslCohorts: await ctx.db.query('esl_cohorts').collect(),
			eslClasses: await ctx.db.query('esl_classes').collect(),
			eslStudents: await ctx.db.query('esl_students').collect(),
			eslMeetings: await ctx.db.query('esl_class_meetings').collect(),
			eslNotes: await ctx.db.query('teacher_notes').collect(),
			eslAvailability: await ctx.db.query('esl_teacher_availability').collect()
		}));

		expect(snapshot.eslSemesters).toHaveLength(0);
		expect(snapshot.eslEvents).toHaveLength(0);
		expect(snapshot.eslCohorts).toHaveLength(0);
		expect(snapshot.eslClasses).toHaveLength(0);
		expect(snapshot.eslStudents).toHaveLength(0);
		expect(snapshot.eslMeetings).toHaveLength(0);
		expect(snapshot.eslNotes).toHaveLength(0);
		expect(snapshot.eslAvailability).toHaveLength(0);

		expect(snapshot.hwisStudents.map((s) => s.studentId)).toEqual(['S1']);
		expect(snapshot.categories).toHaveLength(1);
		expect(snapshot.evaluations).toHaveLength(1);
		expect(snapshot.houseEvents).toHaveLength(1);
		expect(snapshot.hwisClasses).toHaveLength(1);
		expect(snapshot.auditLogs).toHaveLength(1);
	});

	it('scope esl cascades untagged esl_events under a tagged semester', async () => {
		const t = rawConvexTest(schema, modules);
		await t.run(async (ctx) => {
			const semesterId = await ctx.db.insert('esl_semesters', {
				year: '2026-2027',
				term: 'S2',
				startDate: '2027-02-11',
				e2eTag: 'e2e-test_sem'
			});
			await ctx.db.insert('esl_events', {
				semesterId,
				type: 'no_school',
				title: 'Untagged Holiday Under Tagged Semester',
				target: 'all',
				date: '2027-04-05'
			});
		});

		const result = await t.mutation(api.testLifecycle.teardownByTag, {
			scope: 'esl',
			e2eTag: 'e2e-test_sem'
		});

		expect(result.deleted).toEqual({
			esl_events: 1,
			esl_semesters: 1
		});
		expect(await t.run((ctx) => ctx.db.query('esl_semesters').collect())).toHaveLength(0);
		expect(await t.run((ctx) => ctx.db.query('esl_events').collect())).toHaveLength(0);
	});

	it('scope esl deletes an ESL-only test user but keeps a user holding both departments', async () => {
		const t = rawConvexTest(schema, modules);
		await t.run(async (ctx) => {
			await ctx.db.insert('users', {
				authId: 'e2e_esl_only',
				name: 'ESL Only',
				role: 'teacher',
				status: 'active',
				departmentRoles: { esl: 'teacher' },
				e2eTag: 'e2e-test_x'
			});
			await ctx.db.insert('users', {
				authId: 'e2e_hybrid',
				name: 'Hybrid',
				role: 'teacher',
				status: 'active',
				departmentRoles: { international: 'teacher', esl: 'teacher' },
				e2eTag: 'e2e-test_x'
			});
			await ctx.db.insert('users', {
				authId: 'e2e_hwis_only',
				name: 'HWIS Only',
				role: 'teacher',
				status: 'active',
				e2eTag: 'e2e-test_x'
			});
		});

		const result = await t.mutation(api.testLifecycle.teardownByTag, {
			scope: 'esl',
			e2eTag: 'e2e-test_x'
		});
		expect(result.deleted.users).toBe(1);

		const users = await t.run(async (ctx) => ctx.db.query('users').collect());
		expect(
			users
				.map((u) => u.authId)
				.sort((a, b) => ((a ?? '') < (b ?? '') ? -1 : (a ?? '') > (b ?? '') ? 1 : 0))
		).toEqual(['e2e_hwis_only', 'e2e_hybrid']);
	});

	it('scope international deletes an International-only test user but keeps shared and ESL users', async () => {
		const t = rawConvexTest(schema, modules);
		await t.run(async (ctx) => {
			await ctx.db.insert('users', {
				authId: 'e2e_esl_only',
				name: 'ESL Only',
				role: 'teacher',
				status: 'active',
				departmentRoles: { esl: 'teacher' },
				e2eTag: 'e2e-test_x'
			});
			await ctx.db.insert('users', {
				authId: 'e2e_hybrid',
				name: 'Hybrid',
				role: 'teacher',
				status: 'active',
				departmentRoles: { international: 'teacher', esl: 'teacher' },
				e2eTag: 'e2e-test_x'
			});
			await ctx.db.insert('users', {
				authId: 'e2e_hwis_only',
				name: 'HWIS Only',
				role: 'teacher',
				status: 'active',
				e2eTag: 'e2e-test_x'
			});
		});

		const result = await t.mutation(api.testLifecycle.teardownByTag, {
			scope: 'international',
			e2eTag: 'e2e-test_x'
		});
		expect(result.deleted.users).toBe(1);

		const users = await t.run(async (ctx) => ctx.db.query('users').collect());
		expect(
			users
				.map((u) => u.authId)
				.sort((a, b) => ((a ?? '') < (b ?? '') ? -1 : (a ?? '') > (b ?? '') ? 1 : 0))
		).toEqual(['e2e_esl_only', 'e2e_hybrid']);
	});

	it('scope all keeps a user who holds roles in both departments', async () => {
		const t = rawConvexTest(schema, modules);
		await t.run(async (ctx) => {
			await ctx.db.insert('users', {
				authId: 'e2e_esl_only',
				name: 'ESL Only',
				role: 'teacher',
				status: 'active',
				departmentRoles: { esl: 'teacher' },
				e2eTag: 'e2e-test_x'
			});
			await ctx.db.insert('users', {
				authId: 'e2e_hybrid',
				name: 'Hybrid',
				role: 'teacher',
				status: 'active',
				departmentRoles: { international: 'teacher', esl: 'teacher' },
				e2eTag: 'e2e-test_x'
			});
		});

		await t.mutation(api.testLifecycle.teardownByTag, {
			scope: 'all',
			e2eTag: 'e2e-test_x'
		});

		const users = await t.run(async (ctx) => ctx.db.query('users').collect());
		expect(users.map((u) => u.authId)).toEqual(['e2e_hybrid']);
	});

	it('teardownAllTagged removes any tagged rows and leaves untagged data', async () => {
		const t = rawConvexTest(schema, modules);
		await t.run(async (ctx) => {
			const cls = await ctx.db.insert('classes', { grade: 7, class: '1' });
			await ctx.db.insert('students', {
				englishName: 'Tagged',
				chineseName: '',
				studentId: 'S1',
				classId: cls,
				status: 'Enrolled',
				e2eTag: 'e2e-test_a'
			});
			await ctx.db.insert('students', {
				englishName: 'Untagged',
				chineseName: '',
				studentId: 'S2',
				classId: cls,
				status: 'Enrolled'
			});
			await ctx.db.insert('point_categories', { name: 'Cat', e2eTag: 'e2e-test_b' });
		});

		const result = await t.mutation(api.testLifecycle.teardownAllTagged, {});
		expect(result.deleted.students).toBe(1);
		expect(result.deleted.point_categories).toBe(1);

		const snapshot = await t.run(async (ctx) => {
			const students = await ctx.db.query('students').collect();
			const categories = await ctx.db.query('point_categories').collect();
			return { students, categories };
		});
		expect(snapshot.students.map((s) => s.studentId)).toEqual(['S2']);
		expect(snapshot.categories).toHaveLength(0);
	});

	it('teardownTestUsers removes test users while preserving protected users', async () => {
		const mock = createMockAdapter([
			{ id: 'teacher-id', email: 'teacher@hwis.test', name: 'Protected Teacher' },
			{ id: 'temp-id', email: 'e2e-temp@hwis.test', name: 'Delete Me' },
			{ id: 'real-id', email: 'real@example.com', name: 'Keep Me' }
		]);
		vi.spyOn(authComponent, 'adapter').mockImplementation(() => {
			return (() => Promise.resolve(mock.adapter)) as never;
		});

		const t = rawConvexTest(schema, modules);
		await t.run(async (ctx) => {
			await ctx.db.insert('users', {
				authId: 'temp-id',
				name: 'Temp',
				role: 'teacher',
				status: 'active'
			});
			await ctx.db.insert('users', {
				authId: 'teacher-id',
				name: 'Protected',
				role: 'teacher',
				status: 'active'
			});
			await ctx.db.insert('users', {
				authId: 'e2e_teacher1',
				name: 'Test',
				role: 'teacher',
				status: 'active'
			});
			await ctx.db.insert('users', {
				authId: 'orphan-id',
				name: 'Orphan',
				role: 'teacher',
				status: 'active'
			});
		});

		const result = await t.mutation(api.testLifecycle.teardownTestUsers, {});
		expect(result.deleted.users).toBe(3);

		const convexUsers = await t.run(async (ctx) => ctx.db.query('users').collect());
		expect(convexUsers.map((u) => u.authId)).toEqual(['teacher-id']);
		expect(mock.state.users.some((u) => u.email === 'e2e-temp@hwis.test')).toBe(false);
		expect(mock.state.users.some((u) => u.email === 'teacher@hwis.test')).toBe(true);
		expect(mock.state.users.some((u) => u.email === 'real@example.com')).toBe(true);
	});

	it('teardownTestUsers is idempotent', async () => {
		const mock = createMockAdapter([
			{ id: 'teacher-id', email: 'teacher@hwis.test', name: 'Protected Teacher' },
			{ id: 'temp-id', email: 'e2e-temp@hwis.test', name: 'Delete Me' }
		]);
		vi.spyOn(authComponent, 'adapter').mockImplementation(() => {
			return (() => Promise.resolve(mock.adapter)) as never;
		});

		const t = rawConvexTest(schema, modules);
		await t.run(async (ctx) => {
			await ctx.db.insert('users', {
				authId: 'temp-id',
				name: 'Temp',
				role: 'teacher',
				status: 'active'
			});
		});

		const first = await t.mutation(api.testLifecycle.teardownTestUsers, {});
		const second = await t.mutation(api.testLifecycle.teardownTestUsers, {});
		expect(first.deleted.users).toBe(1);
		expect(second.deleted.users).toBe(0);
	});

	it('teardownTestUsers keeps the ESL admin and a user holding both departments', async () => {
		const mock = createMockAdapter([
			{ id: 'esl-admin-id', email: 'esladmin@hwis.test', name: 'ESL Admin' },
			{ id: 'hybrid-id', email: 'e2e-hybrid@hwis.test', name: 'Hybrid' },
			{ id: 'esl-id', email: 'e2e-esl-only@hwis.test', name: 'ESL Only' }
		]);
		vi.spyOn(authComponent, 'adapter').mockImplementation(() => {
			return (() => Promise.resolve(mock.adapter)) as never;
		});

		const t = rawConvexTest(schema, modules);
		await t.run(async (ctx) => {
			await ctx.db.insert('users', {
				authId: 'esl-admin-id',
				name: 'ESL Admin',
				role: 'admin',
				status: 'active',
				departmentRoles: { esl: 'admin' }
			});
			await ctx.db.insert('users', {
				authId: 'hybrid-id',
				name: 'Hybrid',
				role: 'teacher',
				status: 'active',
				departmentRoles: { international: 'teacher', esl: 'teacher' }
			});
			await ctx.db.insert('users', {
				authId: 'esl-id',
				name: 'ESL Only',
				role: 'teacher',
				status: 'active',
				departmentRoles: { esl: 'teacher' }
			});
		});

		const result = await t.mutation(api.testLifecycle.teardownTestUsers, {});
		expect(result.deleted.users).toBe(1);

		const users = await t.run(async (ctx) => ctx.db.query('users').collect());
		expect(
			users
				.map((u) => u.authId)
				.sort((a, b) => ((a ?? '') < (b ?? '') ? -1 : (a ?? '') > (b ?? '') ? 1 : 0))
		).toEqual(['esl-admin-id', 'hybrid-id']);
		expect(mock.state.users.some((u) => u.email === 'esladmin@hwis.test')).toBe(true);
	});

	it('teardownBackupsByTimestamp respects the since cutoff', async () => {
		const t = rawConvexTest(schema, modules);
		await t.run(async (ctx) => {
			await ctx.db.insert('backups', { filename: 'new.json', data: {}, createdAt: 100 });
			await ctx.db.insert('backups', { filename: 'old.json', data: {}, createdAt: 50 });
		});

		const result = await t.mutation(api.testLifecycle.teardownBackupsByTimestamp, { since: 100 });
		expect(result.deleted).toEqual({ backups: 1 });

		const backups = await t.run(async (ctx) => ctx.db.query('backups').collect());
		expect(backups.map((b) => b.filename)).toEqual(['old.json']);
	});

	it('verifyCleanTeardown reports remaining rows and is empty after teardown', async () => {
		const t = rawConvexTest(schema, modules);
		await t.run(async (ctx) => {
			const cls = await ctx.db.insert('classes', { grade: 7, class: '1' });
			await ctx.db.insert('students', {
				englishName: 'S',
				chineseName: '',
				studentId: 'S1',
				classId: cls,
				status: 'Enrolled',
				e2eTag: 'e2e-test_x'
			});
		});

		const before = await t.query(api.testLifecycle.verifyCleanTeardown, { e2eTag: 'e2e-test_x' });
		expect(before.remaining.students).toBe(1);

		await t.mutation(api.testLifecycle.teardownByTag, { scope: 'all', e2eTag: 'e2e-test_x' });

		const after = await t.query(api.testLifecycle.verifyCleanTeardown, { e2eTag: 'e2e-test_x' });
		expect(after.remaining).toEqual({});
	});
});
