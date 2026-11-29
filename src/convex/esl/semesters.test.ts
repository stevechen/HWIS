import { describe, expect, it, afterEach, vi } from 'vite-plus/test';
import { convexTest, modules, mockAuthUser, seedEslStaff } from '../test.setup';
import { api } from '../_generated/api';
import schema from '../schema';
import { shiftEslDate, suggestedS1EndDate, suggestedS2EndDate } from '../shared/esl';

const YEAR = '2025-2026';

async function adminContext() {
	const t = await convexTest(schema, modules);
	await seedEslStaff(t, { authId: 'esl-admin', eslRole: 'admin' });
	return t;
}

describe('esl/semesters.create', () => {
	afterEach(() => vi.restoreAllMocks());

	it('creates an S1 semester with an explicit start date', async () => {
		const t = await adminContext();
		const semesterId = await t.mutation(api.esl.semesters.create, {
			year: YEAR,
			term: 'S1',
			startDate: '2025-08-31',
			eslRoomLimit: 'D'
		});
		expect(semesterId).toBeTruthy();
		const semester = await t.query(api.esl.semesters.get, { semesterId });
		expect(semester).toMatchObject({ year: YEAR, term: 'S1', startDate: '2025-08-31' });
	});

	it('refuses a duplicate (year, term) semester', async () => {
		const t = await adminContext();
		await t.mutation(api.esl.semesters.create, {
			year: YEAR,
			term: 'S1',
			startDate: '2025-08-31',
			eslRoomLimit: 'D'
		});
		await expect(
			t.mutation(api.esl.semesters.create, {
				year: YEAR,
				term: 'S1',
				startDate: '2025-09-01',
				eslRoomLimit: 'D'
			})
		).rejects.toThrow();
	});

	it('refuses a malformed start date', async () => {
		const t = await adminContext();
		await expect(
			t.mutation(api.esl.semesters.create, {
				year: YEAR,
				term: 'S1',
				startDate: 'not-a-date',
				eslRoomLimit: 'D'
			})
		).rejects.toThrow();
	});

	it('refuses semester creation for non-admin staff', async () => {
		const t = await convexTest(schema, modules);
		await seedEslStaff(t, { authId: 'esl-teacher', eslRole: 'teacher' });
		await expect(
			t.mutation(api.esl.semesters.create, {
				year: YEAR,
				term: 'S1',
				startDate: '2025-08-31',
				eslRoomLimit: 'D'
			})
		).rejects.toThrow(/ESL admin/);
	});
});

describe('esl/semesters.endDateDefault (#209)', () => {
	const CNY_2026_CSV = `西元日期,星期,是否放假,備註
20260101,四,2,元旦
20260215,日,0,
20260216,一,2,春節
20260217,二,2,春節
20260218,三,0,`;

	const NO_CNY_CSV = `西元日期,星期,是否放假,備註
20260101,四,2,元旦
20260216,一,0,
20260217,二,0,`;

	it('proposes July 1 of the second calendar year for S2 with no cache', async () => {
		const t = await adminContext();
		const result = await t.query(api.esl.semesters.endDateDefault, { year: YEAR, term: 'S2' });
		expect(result).toEqual({ status: 'ready', date: '2026-07-01', cnyRunStart: null });
	});

	it('resolves the 春節 run start from cache and proposes start−14d for S1', async () => {
		const t = await adminContext();
		await t.mutation(api.esl.holidays.upload, { year: '2026', csvText: CNY_2026_CSV });
		const result = await t.query(api.esl.semesters.endDateDefault, { year: YEAR, term: 'S1' });
		expect(result).toEqual({ status: 'ready', date: '2026-02-02', cnyRunStart: '2026-02-16' });
	});

	it('reports missing-cache for S1 when the second year was never uploaded', async () => {
		const t = await adminContext();
		const result = await t.query(api.esl.semesters.endDateDefault, { year: YEAR, term: 'S1' });
		expect(result).toEqual({ status: 'missing-cache', year: '2026' });
	});

	it('reports unresolved when the cache holds no 春節 run', async () => {
		const t = await adminContext();
		await t.mutation(api.esl.holidays.upload, { year: '2026', csvText: NO_CNY_CSV });
		const result = await t.query(api.esl.semesters.endDateDefault, { year: YEAR, term: 'S1' });
		expect(result).toEqual({ status: 'unresolved', year: '2026' });
	});

	it('refuses a malformed school year', async () => {
		const t = await adminContext();
		await expect(
			t.query(api.esl.semesters.endDateDefault, { year: '2026', term: 'S1' })
		).rejects.toThrow(/YYYY-YYYY/);
	});
});

describe('semester end-date math (#209)', () => {
	it('shifts back 14 calendar days across a month boundary', () => {
		expect(shiftEslDate('2026-02-16', -14)).toBe('2026-02-02');
	});

	it('shifts back across a year boundary', () => {
		expect(shiftEslDate('2026-01-05', -14)).toBe('2025-12-22');
	});

	it('shifts forward across a month boundary', () => {
		expect(shiftEslDate('2026-02-02', 14)).toBe('2026-02-16');
	});

	it('proposes the S1 end 14 days before the CNY run start', () => {
		expect(suggestedS1EndDate('2026-02-16')).toBe('2026-02-02');
	});

	it('proposes July 1 of the second calendar year for S2', () => {
		expect(suggestedS2EndDate('2025-2026')).toBe('2026-07-01');
	});
});
describe('esl/semesters derived end', () => {
	it('is null before the first final exam exists (finals TBD)', async () => {
		const t = await adminContext();
		const semesterId = await t.mutation(api.esl.semesters.create, {
			year: YEAR,
			term: 'S1',
			startDate: '2025-08-31',
			eslRoomLimit: 'D'
		});
		const semester = await t.query(api.esl.semesters.get, { semesterId });
		expect(semester?.derivedEnd).toBeNull();
	});

	it('pins to the max exam date once finals exist', async () => {
		const t = await adminContext();
		const semesterId = await t.mutation(api.esl.semesters.create, {
			year: YEAR,
			term: 'S1',
			startDate: '2025-08-31',
			eslRoomLimit: 'D'
		});
		await t.mutation(api.esl.events.create, {
			semesterId,
			type: 'exam',
			title: 'Exam 1',
			date: '2025-10-16'
		});
		// Tue 2026-01-20 fans out to three days: the end pins to the last one.
		await t.mutation(api.esl.events.create, {
			semesterId,
			type: 'exam',
			title: 'Final Exam',
			date: '2026-01-20'
		});
		const semester = await t.query(api.esl.semesters.get, { semesterId });
		expect(semester?.derivedEnd).toBe('2026-01-22');
	});

	it('rejects unauthenticated calls to list instead of masking as empty', async () => {
		const t = await adminContext();
		mockAuthUser(null);
		await expect(t.query(api.esl.semesters.list, {})).rejects.toThrow(/Unauthorized/);
	});
});

describe('esl/semesters.remove', () => {
	it('refuses deletion for non-admin staff', async () => {
		const t = await convexTest(schema, modules);
		await seedEslStaff(t, { authId: 'esl-admin', eslRole: 'admin' });
		const semesterId = await t.mutation(api.esl.semesters.create, {
			year: YEAR,
			term: 'S1',
			startDate: '2025-08-31',
			eslRoomLimit: 'E'
		});

		await seedEslStaff(t, { authId: 'esl-teacher', eslRole: 'teacher' });
		await expect(t.mutation(api.esl.semesters.remove, { semesterId })).rejects.toThrow(/ESL admin/);
	});

	it('blocks deleting S1 while S2 still exists for the same school year', async () => {
		const t = await adminContext();
		const s1 = await t.mutation(api.esl.semesters.create, {
			year: YEAR,
			term: 'S1',
			startDate: '2025-08-31',
			eslRoomLimit: 'E'
		});
		const s2 = await t.mutation(api.esl.semesters.create, {
			year: YEAR,
			term: 'S2',
			startDate: '2026-02-11'
		});

		await expect(t.mutation(api.esl.semesters.remove, { semesterId: s1 })).rejects.toThrow(
			/Delete S2 first/
		);

		// Deleting S2 first unblocks S1 removal.
		await expect(t.mutation(api.esl.semesters.remove, { semesterId: s2 })).resolves.toEqual({
			deletedEvents: 0
		});
		await expect(t.mutation(api.esl.semesters.remove, { semesterId: s1 })).resolves.toEqual({
			deletedEvents: 0
		});
	});

	it('deletes the semester and its events while keeping cohorts and classes intact', async () => {
		const t = await adminContext();
		const semesterId = await t.mutation(api.esl.semesters.create, {
			year: YEAR,
			term: 'S1',
			startDate: '2025-08-31',
			eslRoomLimit: 'E'
		});
		await t.mutation(api.esl.events.create, {
			semesterId,
			type: 'no_school',
			title: 'Off',
			note: 'Holiday',
			date: '2025-10-10'
		});
		await t.mutation(api.esl.events.create, {
			semesterId,
			type: 'exam',
			title: 'Exam 1',
			date: '2025-10-16'
		});
		const cohort = await t.mutation(api.esl.cohorts.create, {
			year: YEAR,
			grade: 7,
			level: 'Basic',
			classNumber: '1'
		});

		// Exam 1 fans out to 2 rows + 1 holiday = 3 events.
		const result = await t.mutation(api.esl.semesters.remove, { semesterId });
		expect(result).toEqual({ deletedEvents: 3 });

		const remaining = await t.run(async (ctx) => ({
			semester: await ctx.db.get(semesterId),
			events: await ctx.db
				.query('esl_events')
				.withIndex('by_semester', (q) => q.eq('semesterId', semesterId))
				.collect(),
			cohort: await ctx.db.get(cohort.cohortId),
			classes: await ctx.db
				.query('esl_classes')
				.withIndex('by_cohortId', (q) => q.eq('cohortId', cohort.cohortId))
				.collect()
		}));
		expect(remaining.semester).toBeNull();
		expect(remaining.events).toHaveLength(0);
		expect(remaining.cohort).not.toBeNull();
		expect(remaining.classes.length).toBeGreaterThan(0);
	});

	it('throws when the semester does not exist', async () => {
		const t = await adminContext();
		const semesterId = await t.mutation(api.esl.semesters.create, {
			year: YEAR,
			term: 'S1',
			startDate: '2025-08-31',
			eslRoomLimit: 'E'
		});
		await t.mutation(api.esl.semesters.remove, { semesterId });

		await expect(t.mutation(api.esl.semesters.remove, { semesterId })).rejects.toThrow(
			/Semester not found/
		);
	});

	it('refuses deletion if the 200-event safety cap is reached', async () => {
		const t = await adminContext();
		const semesterId = await t.mutation(api.esl.semesters.create, {
			year: YEAR,
			term: 'S1',
			startDate: '2025-08-31',
			eslRoomLimit: 'E'
		});
		await t.run(async (ctx) => {
			for (let i = 0; i < 200; i += 1) {
				await ctx.db.insert('esl_events', {
					semesterId,
					type: 'reminder',
					title: `Event ${i}`,
					target: 'all',
					date: '2025-09-01'
				});
			}
		});

		await expect(t.mutation(api.esl.semesters.remove, { semesterId })).rejects.toThrow(
			/too many events to delete safely/
		);

		// Semester and events remain untouched after the refusal.
		const intact = await t.run(async (ctx) => ({
			semester: await ctx.db.get(semesterId),
			eventCount: (
				await ctx.db
					.query('esl_events')
					.withIndex('by_semester', (q) => q.eq('semesterId', semesterId))
					.collect()
			).length
		}));
		expect(intact.semester).not.toBeNull();
		expect(intact.eventCount).toBe(200);
	});
});
