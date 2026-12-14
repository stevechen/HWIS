import { describe, expect, it } from 'vite-plus/test';
import { convexTest, modules, seedEslStaff } from '../test.setup';
import { api } from '../_generated/api';
import type { Id } from '../_generated/dataModel';
import schema from '../schema';

const YEAR = '2026-2027';

async function adminContext() {
	const t = await convexTest(schema, modules);
	await seedEslStaff(t, { authId: 'esl-admin', eslRole: 'admin' });
	return t;
}

async function insertCohort(
	t: Awaited<ReturnType<typeof convexTest>>,
	opts: {
		year?: string;
		grade: number;
		level: string;
		classNumber: string;
		status?: 'active' | 'archived';
	}
): Promise<Id<'esl_cohorts'>> {
	return await t.run(async (ctx) => {
		return await ctx.db.insert('esl_cohorts', {
			year: opts.year ?? YEAR,
			grade: opts.grade,
			level: opts.level,
			classNumber: opts.classNumber,
			status: opts.status ?? 'active',
			createdAt: Date.now()
		});
	});
}

async function insertStudent(
	t: Awaited<ReturnType<typeof convexTest>>,
	opts: {
		cohortId: Id<'esl_cohorts'>;
		schoolStudentId: string;
		chineseClass?: string;
		status?: 'active' | 'disabled';
	}
) {
	await t.run(async (ctx) => {
		await ctx.db.insert('esl_students', {
			cohortId: opts.cohortId,
			schoolStudentId: opts.schoolStudentId,
			chineseName: '學生',
			chineseClass: opts.chineseClass,
			status: opts.status ?? 'active',
			enrolledAt: Date.now()
		});
	});
}

describe('esl/bands.bandCohorts', () => {
	it('rejects unauthenticated and non-ESL-admin callers', async () => {
		const t = await convexTest(schema, modules);
		const cohortId = await insertCohort(t, { grade: 7, level: 'Basic', classNumber: '1' });

		await expect(t.query(api.esl.bands.bandCohorts, { cohortId })).rejects.toThrow();

		await seedEslStaff(t, { authId: 'esl-teacher', eslRole: 'teacher' });
		await expect(t.query(api.esl.bands.bandCohorts, { cohortId })).rejects.toThrow(/ESL admin/);
	});

	it('groups transitively connected cohorts in the same year and grade', async () => {
		const t = await adminContext();
		// Band 1: A (J101) — B (J101, J102) — C (J102)
		const cohortA = await insertCohort(t, { grade: 7, level: 'Basic', classNumber: '1' });
		const cohortB = await insertCohort(t, { grade: 7, level: 'Elementary', classNumber: '1' });
		const cohortC = await insertCohort(t, { grade: 7, level: 'Advanced', classNumber: '1' });
		// Separate band in same grade: D (J103)
		const cohortD = await insertCohort(t, { grade: 7, level: 'Basic', classNumber: '2' });
		// Same homeroom code in another grade / another year must stay out
		const otherGrade = await insertCohort(t, { grade: 8, level: 'Basic', classNumber: '1' });
		const otherYear = await insertCohort(t, {
			year: '2025-2026',
			grade: 7,
			level: 'Basic',
			classNumber: '1'
		});

		await insertStudent(t, { cohortId: cohortA, schoolStudentId: '1150001', chineseClass: '01' });
		await insertStudent(t, { cohortId: cohortB, schoolStudentId: '1150002', chineseClass: '01' });
		await insertStudent(t, { cohortId: cohortB, schoolStudentId: '1150003', chineseClass: '02' });
		await insertStudent(t, { cohortId: cohortC, schoolStudentId: '1150004', chineseClass: '02' });
		await insertStudent(t, { cohortId: cohortD, schoolStudentId: '1150005', chineseClass: '03' });
		await insertStudent(t, {
			cohortId: otherGrade,
			schoolStudentId: '1140001',
			chineseClass: '01'
		});
		await insertStudent(t, { cohortId: otherYear, schoolStudentId: '1140002', chineseClass: '01' });

		const band = await t.query(api.esl.bands.bandCohorts, { cohortId: cohortA });
		expect(band.map((c) => c._id).sort()).toEqual([cohortA, cohortB, cohortC].sort());

		const bandD = await t.query(api.esl.bands.bandCohorts, { cohortId: cohortD });
		expect(bandD.map((c) => c._id)).toEqual([cohortD]);
	});

	it('ignores archived cohorts and disabled students when linking bands', async () => {
		const t = await adminContext();
		const activeA = await insertCohort(t, { grade: 7, level: 'Basic', classNumber: '1' });
		const activeB = await insertCohort(t, { grade: 7, level: 'Advanced', classNumber: '1' });
		const archived = await insertCohort(t, {
			grade: 7,
			level: 'Intermediate',
			classNumber: '1',
			status: 'archived'
		});

		await insertStudent(t, { cohortId: activeA, schoolStudentId: '1150010', chineseClass: '01' });
		// Disabled student in activeB shares J101 — must not connect activeB to activeA.
		await insertStudent(t, {
			cohortId: activeB,
			schoolStudentId: '1150011',
			chineseClass: '01',
			status: 'disabled'
		});
		await insertStudent(t, { cohortId: activeB, schoolStudentId: '1150012', chineseClass: '05' });
		await insertStudent(t, { cohortId: archived, schoolStudentId: '1150013', chineseClass: '01' });

		const band = await t.query(api.esl.bands.bandCohorts, { cohortId: activeA });
		expect(band.map((c) => c._id)).toEqual([activeA]);
	});

	it('keeps a cohort with no active homerooms isolated to itself', async () => {
		const t = await adminContext();
		const emptyA = await insertCohort(t, { grade: 7, level: 'Basic', classNumber: '1' });
		const emptyB = await insertCohort(t, { grade: 7, level: 'Advanced', classNumber: '1' });

		const band = await t.query(api.esl.bands.bandCohorts, { cohortId: emptyA });
		expect(band.map((c) => c._id)).toEqual([emptyA]);
		expect(band.map((c) => c._id)).not.toContain(emptyB);
	});
});
