import { describe, expect, it } from 'vite-plus/test';
import { convexTest, modules, seedEslStaff } from '../test.setup';
import { api } from '../_generated/api';
import schema from '../schema';

const YEAR = '2026-2027';

async function adminContext() {
	const t = await convexTest(schema, modules);
	await seedEslStaff(t, { authId: 'esl-admin', eslRole: 'admin' });
	return t;
}

describe('esl/enrollment.options', () => {
	it('rejects unauthenticated and non-admin callers', async () => {
		const t = await convexTest(schema, modules);
		await expect(t.query(api.esl.enrollment.options, { year: YEAR, grade: 7 })).rejects.toThrow();

		await seedEslStaff(t, { authId: 'esl-teacher', eslRole: 'teacher' });
		await expect(t.query(api.esl.enrollment.options, { year: YEAR, grade: 7 })).rejects.toThrow(
			/ESL admin/
		);
	});

	it('groups active cohorts by derived Chinese homeroom and ignores disabled/archived rows', async () => {
		const t = await adminContext();
		const ids = await t.run(async (ctx) => {
			const basic1 = await ctx.db.insert('esl_cohorts', {
				year: YEAR,
				grade: 7,
				level: 'Basic',
				classNumber: '1',
				status: 'active',
				createdAt: 1
			});
			const adv1 = await ctx.db.insert('esl_cohorts', {
				year: YEAR,
				grade: 7,
				level: 'Advanced',
				classNumber: '1',
				status: 'active',
				createdAt: 2
			});
			const archived = await ctx.db.insert('esl_cohorts', {
				year: YEAR,
				grade: 7,
				level: 'Intermediate',
				classNumber: '1',
				status: 'archived',
				createdAt: 3
			});
			const grade8 = await ctx.db.insert('esl_cohorts', {
				year: YEAR,
				grade: 8,
				level: 'Basic',
				classNumber: '1',
				status: 'active',
				createdAt: 4
			});

			// J102 (class 02) and J101 (class 01) — intentionally inserted unsorted to verify sorting.
			await ctx.db.insert('esl_students', {
				cohortId: basic1,
				schoolStudentId: '1150001',
				chineseName: '陳一',
				chineseClass: '02',
				status: 'active',
				enrolledAt: 1
			});
			await ctx.db.insert('esl_students', {
				cohortId: basic1,
				schoolStudentId: '1150002',
				chineseName: '陳二',
				chineseClass: '01',
				status: 'active',
				enrolledAt: 2
			});
			await ctx.db.insert('esl_students', {
				cohortId: adv1,
				schoolStudentId: '1150003',
				chineseName: '陳三',
				chineseClass: '01',
				status: 'active',
				enrolledAt: 3
			});
			// Disabled student with J109 must not leak J109 into chineseClasses.
			await ctx.db.insert('esl_students', {
				cohortId: adv1,
				schoolStudentId: '1150004',
				chineseName: '陳四',
				chineseClass: '09',
				status: 'disabled',
				enrolledAt: 4
			});
			// Archived cohort student with J108 must not leak J108.
			await ctx.db.insert('esl_students', {
				cohortId: archived,
				schoolStudentId: '1150005',
				chineseName: '陳五',
				chineseClass: '08',
				status: 'active',
				enrolledAt: 5
			});
			// Different grade student must not appear under grade 7.
			await ctx.db.insert('esl_students', {
				cohortId: grade8,
				schoolStudentId: '1140001',
				chineseName: '陳六',
				chineseClass: '01',
				status: 'active',
				enrolledAt: 6
			});

			return { basic1, adv1 };
		});

		const result = await t.query(api.esl.enrollment.options, { year: YEAR, grade: 7 });

		expect(result.chineseClasses).toEqual(['J101', 'J102']);
		expect(result.cohortsByChineseClass).toEqual([
			{
				chineseClass: 'J101',
				cohorts: [
					{ cohortId: ids.basic1, label: '2026-2027 G7 Basic 1' },
					{ cohortId: ids.adv1, label: '2026-2027 G7 Advanced 1' }
				]
			},
			{
				chineseClass: 'J102',
				cohorts: [{ cohortId: ids.basic1, label: '2026-2027 G7 Basic 1' }]
			}
		]);
	});

	it('derives H1xx homerooms for grade 10', async () => {
		const t = await adminContext();
		const cohortId = await t.run(async (ctx) => {
			const id = await ctx.db.insert('esl_cohorts', {
				year: YEAR,
				grade: 10,
				level: 'A',
				classNumber: '03',
				status: 'active',
				createdAt: 1
			});
			await ctx.db.insert('esl_students', {
				cohortId: id,
				schoolStudentId: '511001',
				chineseName: '林明',
				chineseClass: '03',
				status: 'active',
				enrolledAt: 1
			});
			return id;
		});

		const result = await t.query(api.esl.enrollment.options, { year: YEAR, grade: 10 });
		expect(result.chineseClasses).toEqual(['H103']);
		expect(result.cohortsByChineseClass).toEqual([
			{
				chineseClass: 'H103',
				cohorts: [{ cohortId, label: '2026-2027 G10 H103A' }]
			}
		]);
	});
});
