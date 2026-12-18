import { describe, expect, it, afterEach, vi } from 'vite-plus/test';
import { convexTest, modules, seedEslStaff } from '../test.setup';
import { api } from '../_generated/api';
import type { Id } from '../_generated/dataModel';
import schema from '../schema';
import { buildSavePayload } from '$lib/components/esl/wizard/wizard-save';
import { loadWizardState } from '$lib/components/esl/wizard/wizard-load';
import type { WizardState } from '$lib/components/esl/wizard/wizard-state';

const YEAR = '2026-2027';

const OFF_DAYS = [{ date: '2026-11-10', name: 'National Day' }];

const EXAMS = [
	{ label: 'Exam 1' as const, dates: ['2026-11-02', '2026-11-03'] },
	{ label: 'Exam 2' as const, dates: ['2026-12-07', '2026-12-08'] },
	{ label: 'Final' as const, dates: ['2027-01-18', '2027-01-19', '2027-01-20'] }
];

const SINGLES = { anniv: null, makeup: null, sports: '2026-10-07', grad: null, bbq: null };

const RANGES = {
	q1: ['2026-10-05', '2026-10-06', '2026-10-07'],
	q2: ['2026-10-19', '2026-10-20', '2026-10-21'],
	q3: ['2026-11-04', '2026-11-05', '2026-11-06'],
	q4: ['2026-11-18', '2026-11-19', '2026-11-20'],
	q5: ['2026-12-09', '2026-12-10', '2026-12-11'],
	q6: ['2026-12-23', '2026-12-24', '2026-12-28'],
	pd1: ['2026-10-05', '2026-10-06', '2026-10-07'],
	pd2: ['2026-11-04', '2026-11-05', '2026-11-06'],
	pd3: ['2026-12-09', '2026-12-10', '2026-12-11'],
	rd1: ['2026-10-05', '2026-10-06', '2026-10-07'],
	rd2: ['2026-11-04', '2026-11-05', '2026-11-06'],
	rd3: ['2026-12-09', '2026-12-10', '2026-12-11'],
	pcheck: ['2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08'],
	wcheck: ['2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08']
};

async function saveArgs(e2eTag?: string) {
	return {
		year: YEAR,
		term: 'S1' as const,
		startDate: '2026-08-31',
		eslRoomLimit: 'D' as const,
		offDays: OFF_DAYS,
		exams: EXAMS,
		singles: SINGLES,
		sportsOn: true,
		pairs: {
			mock1: ['2026-10-12', '2026-10-13'],
			mock2: ['2026-10-19', '2026-10-20'],
			mock3: null
		},
		ranges: RANGES,
		customs: [],
		extras: [],
		...(e2eTag === undefined ? {} : { e2eTag })
	};
}

describe('esl/wizards.saveSemester', () => {
	afterEach(() => vi.restoreAllMocks());

	it('creates the semester and every event kind in one call', async () => {
		const t = await convexTest(schema, modules);
		await seedEslStaff(t, { authId: 'esl-admin', eslRole: 'admin' });

		const result = await t.mutation(api.esl.wizards.saveSemester, await saveArgs());

		const semester = await t.query(api.esl.semesters.get, { semesterId: result.semesterId });
		expect(semester).toMatchObject({ year: YEAR, term: 'S1', startDate: '2026-08-31' });

		const rows = await t.query(api.esl.events.listBySemester, {
			semesterId: result.semesterId
		});
		const byType = (type: string) => rows.filter((row) => row.type === type);
		// 1 start (an ordinary partial) + 1 off + 7 exam days (2+2+3) +
		// sports + 4 mock days + 14 reminders
		expect(byType('partial')).toHaveLength(1);
		expect(byType('no_school')).toHaveLength(1);
		expect(byType('exam')).toHaveLength(7);
		expect(byType('no_class')).toHaveLength(1);
		expect(byType('g9_mock')).toHaveLength(4);
		expect(byType('reminder')).toHaveLength(14);
		expect(result.eventIds).toHaveLength(rows.length);
	});

	it('stamps the first day as a P3 partial and banners by default', async () => {
		const t = await convexTest(schema, modules);
		await seedEslStaff(t, { authId: 'esl-admin', eslRole: 'admin' });

		const result = await t.mutation(api.esl.wizards.saveSemester, await saveArgs());
		const rows = await t.query(api.esl.events.listBySemester, {
			semesterId: result.semesterId
		});

		const start = rows.find((row) => row.type === 'partial');
		expect(start).toMatchObject({
			title: 'Start at P3',
			classPeriods: [3, 4, 5, 6, 7, 8],
			date: '2026-08-31'
		});
		const quiz = rows.find((row) => row.reminderKind === 'quiz');
		expect(quiz).toMatchObject({ target: 'CLIL', isBanner: true });
		const off = rows.find((row) => row.type === 'no_school');
		expect(off).toMatchObject({ title: 'Off', note: 'National Day' });
	});

	it("maps the wizard's Final label to the canonical Final Exam title + group", async () => {
		const t = await convexTest(schema, modules);
		await seedEslStaff(t, { authId: 'esl-admin', eslRole: 'admin' });

		const result = await t.mutation(api.esl.wizards.saveSemester, await saveArgs());
		const rows = await t.query(api.esl.events.listBySemester, {
			semesterId: result.semesterId
		});
		const finals = rows.filter((row) => row.type === 'exam' && row.date >= '2027-01-18');
		expect(finals).toHaveLength(3);
		for (const row of finals) {
			expect(row).toMatchObject({ title: 'Final Exam', examGroup: 'Final Exam' });
		}
	});

	it('refuses a duplicate year+term without writing anything', async () => {
		const t = await convexTest(schema, modules);
		await seedEslStaff(t, { authId: 'esl-admin', eslRole: 'admin' });

		await t.mutation(api.esl.wizards.saveSemester, await saveArgs());
		await expect(t.mutation(api.esl.wizards.saveSemester, await saveArgs())).rejects.toThrow(
			'already exists'
		);

		const semesters = await t.query(api.esl.semesters.list, {});
		expect(semesters.filter((s) => s.year === YEAR && s.term === 'S1')).toHaveLength(1);
	});

	it('fails payload validation before creating the semester', async () => {
		const t = await convexTest(schema, modules);
		await seedEslStaff(t, { authId: 'esl-admin', eslRole: 'admin' });

		const bad = await saveArgs();
		await expect(
			t.mutation(api.esl.wizards.saveSemester, {
				...bad,
				customs: [
					{
						id: 'custom-1',
						type: 'banner',
						startDate: '2026-10-14',
						endDate: '2026-10-10',
						bannerText: 'Backwards',
						target: 'all'
					}
				]
			})
		).rejects.toThrow();

		const semesters = await t.query(api.esl.semesters.list, {});
		expect(semesters).toHaveLength(0);
	});

	it('refuses non-admin callers', async () => {
		const t = await convexTest(schema, modules);
		await seedEslStaff(t, { authId: 'esl-teacher', eslRole: 'teacher' });

		await expect(t.mutation(api.esl.wizards.saveSemester, await saveArgs())).rejects.toThrow();
	});

	it('refuses a custom event without text and stamps e2eTag on writes', async () => {
		const t = await convexTest(schema, modules);
		await seedEslStaff(t, { authId: 'esl-admin', eslRole: 'admin' });

		const bad = await saveArgs();
		await expect(
			t.mutation(api.esl.wizards.saveSemester, {
				...bad,
				customs: [
					{
						id: 'custom-1',
						type: 'meeting',
						date: '2026-10-14',
						target: 'all',
						subType: 'task',
						note: ''
					}
				]
			})
		).rejects.toThrow(/text/i);

		const tagged = await saveArgs('wizard-e2e');
		const result = await t.mutation(api.esl.wizards.saveSemester, tagged);
		const rows = await t.query(api.esl.events.listBySemester, {
			semesterId: result.semesterId
		});
		expect(rows.length).toBeGreaterThan(0);
		for (const row of rows) {
			expect(row.e2eTag).toBe('wizard-e2e');
		}
		const semester = await t.query(api.esl.semesters.get, { semesterId: result.semesterId });
		expect(semester?.e2eTag).toBe('wizard-e2e');
	});

	it('round-trips buildSavePayload → saveSemester → listBySemester → loadWizardState', async () => {
		const t = await convexTest(schema, modules);
		await seedEslStaff(t, { authId: 'esl-admin', eslRole: 'admin' });

		const state: WizardState = {
			currentStep: 5,
			semesterId: null,
			step1: {
				term: 'S1',
				schoolYear: YEAR,
				startDate: '2026-08-31',
				eslRoomLimit: 'D',
				eslCustomRooms: []
			},
			step2: {
				endDate: '2027-01-20',
				offDays: [{ date: '2026-10-09', name: 'Peace Memorial Day (observed)' }],
				holidaysImported: true
			},
			step3: {
				exams: [
					{ label: 'Exam 1', dates: ['2026-11-02', '2026-11-03'] },
					{ label: 'Exam 2', dates: ['2026-12-07', '2026-12-08'] },
					{ label: 'Final', dates: ['2027-01-18', '2027-01-19', '2027-01-20'] }
				]
			},
			step4: {
				singles: {
					anniv: '2026-09-25',
					makeup: null,
					sports: '2026-10-07',
					grad: null,
					bbq: '2026-10-30'
				},
				pairs: {
					mock1: ['2026-10-12', '2026-10-13'],
					mock2: ['2026-11-16', '2026-11-17'],
					mock3: null,
					g8FieldTrip: null
				},
				ranges: {
					q1: ['2026-09-28', '2026-09-30', '2026-10-02'],
					q2: ['2026-10-19', '2026-10-21', '2026-10-23'],
					q3: ['2026-11-09', '2026-11-11', '2026-11-13'],
					q4: null,
					q5: null,
					q6: null,
					pd1: ['2026-10-26', '2026-10-27', '2026-10-28', '2026-10-29', '2026-10-30'],
					pd2: ['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27'],
					pd3: null,
					rd1: ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'],
					rd2: null,
					rd3: null,
					pcheck: ['2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08'],
					wcheck: null
				},
				annivOn: true,
				bbqOn: true,
				sportsOn: true,
				extras: [{ id: 'extra-1', name: 'Winter break', start: '2026-12-24', end: '2026-12-25' }]
			},
			step5: {
				customEvents: [
					{
						id: 'custom-1',
						type: 'banner',
						startDate: '2026-09-14',
						endDate: '2026-09-18',
						bannerText: 'Club week'
					},
					{
						id: 'custom-2',
						type: 'meeting',
						date: '2026-10-16',
						target: 'CLIL',
						subType: 'task',
						note: 'Collect permission slips'
					}
				],
				eventEdits: []
			}
		};

		const payload = buildSavePayload(state);
		const saved = await t.mutation(api.esl.wizards.saveSemester, payload);
		const semester = await t.query(api.esl.semesters.get, { semesterId: saved.semesterId });
		const rows = await t.query(api.esl.events.listBySemester, { semesterId: saved.semesterId });

		const loaded = loadWizardState(
			{
				id: saved.semesterId,
				year: semester!.year,
				term: semester!.term,
				startDate: semester!.startDate
			},
			rows.map((r) => ({
				id: r._id,
				type: r.type,
				title: r.title,
				target: r.target,
				date: r.date,
				endDate: r.endDate,
				note: r.note,
				examGroup: r.examGroup,
				reminderKind: r.reminderKind,
				classPeriods: r.classPeriods
			}))
		);

		expect(loaded.state.step1.term).toBe('S1');
		expect(loaded.state.step1.startDate).toBe('2026-08-31');
		expect(loaded.state.step3.exams).toEqual(state.step3.exams);
		expect(loaded.state.step4.singles).toEqual(state.step4.singles);
		expect(loaded.state.step4.pairs).toEqual(state.step4.pairs);
		expect(loaded.state.step4.ranges).toEqual(state.step4.ranges);
		expect(loaded.state.step5.customEvents).toHaveLength(2);
	});

	it('refuses placing a day-chip event on an off day and shifts derived end only when Final moves', async () => {
		const t = await convexTest(schema, modules);
		await seedEslStaff(t, { authId: 'esl-admin', eslRole: 'admin' });

		const s1Id = await t.mutation(api.esl.semesters.create, {
			year: '2098-2099',
			term: 'S1',
			startDate: '2098-08-31',
			eslRoomLimit: 'D'
		});
		await t.mutation(api.esl.semesters.create, {
			year: '2098-2099',
			term: 'S2',
			startDate: '2099-02-11'
		});
		await t.mutation(api.esl.events.create, {
			semesterId: s1Id,
			type: 'no_school',
			title: 'Off',
			target: 'all',
			date: '2098-10-05',
			note: 'Collision probe'
		});

		await expect(
			t.mutation(api.esl.events.create, {
				semesterId: s1Id,
				type: 'no_class',
				title: 'No class',
				target: 'all',
				date: '2098-10-05',
				note: 'Collision probe'
			})
		).rejects.toThrow(/already holds a no-school day/);

		const finalIds = (await t.mutation(api.esl.events.create, {
			semesterId: s1Id,
			type: 'exam',
			title: 'Final Exam',
			target: 'all',
			date: '2099-01-18'
		})) as Id<'esl_events'>[];
		const before = await t.query(api.esl.semesters.get, { semesterId: s1Id });
		expect(before?.derivedEnd).not.toBeNull();

		const exam1Ids = (await t.mutation(api.esl.events.create, {
			semesterId: s1Id,
			type: 'exam',
			title: 'Exam 1',
			target: 'all',
			date: '2098-11-02'
		})) as Id<'esl_events'>[];
		await t.mutation(api.esl.events.update, {
			eventId: exam1Ids[exam1Ids.length - 1],
			date: '2098-11-20'
		});
		const mid = await t.query(api.esl.semesters.get, { semesterId: s1Id });
		expect(mid?.derivedEnd).toBe(before?.derivedEnd);

		await t.mutation(api.esl.events.update, {
			eventId: finalIds[finalIds.length - 1],
			date: '2099-02-15'
		});
		const after = await t.query(api.esl.semesters.get, { semesterId: s1Id });
		expect(after?.derivedEnd).toBe('2099-02-15');
	});

	it('rolls back atomically (no semester or events written) when an event collides', async () => {
		const t = await convexTest(schema, modules);
		await seedEslStaff(t, { authId: 'esl-admin', eslRole: 'admin' });

		const args = await saveArgs();
		// Put an off day directly on the semester start date (which already holds Start at P3 partial).
		args.offDays = [...args.offDays, { date: args.startDate, name: 'Collision Holiday' }];

		await expect(t.mutation(api.esl.wizards.saveSemester, args)).rejects.toThrow(
			/already holds a no-school day/
		);

		const semesters = await t.query(api.esl.semesters.list, {});
		expect(semesters).toHaveLength(0);
	});

	it('saves S2 G8 Field Trip as consecutive G8 no_class rows and rejects S1 or invalid spans', async () => {
		const t = await convexTest(schema, modules);
		await seedEslStaff(t, { authId: 'esl-admin', eslRole: 'admin' });

		// S1 rejects any non-null g8FieldTrip (including empty array).
		const s1Args = await saveArgs();
		await expect(
			t.mutation(api.esl.wizards.saveSemester, {
				...s1Args,
				pairs: { ...s1Args.pairs, g8FieldTrip: ['2026-10-14', '2026-10-15', '2026-10-16'] }
			})
		).rejects.toThrow(/only available in Semester 2/);
		await expect(
			t.mutation(api.esl.wizards.saveSemester, {
				...s1Args,
				pairs: { ...s1Args.pairs, g8FieldTrip: [] }
			})
		).rejects.toThrow(/only available in Semester 2/);

		const s2Base = {
			year: YEAR,
			term: 'S2' as const,
			startDate: '2027-02-15',
			offDays: [{ date: '2027-04-05', name: 'Tomb Sweeping Day' }],
			exams: [
				{ label: 'Exam 1' as const, dates: ['2027-03-22', '2027-03-23'] },
				{ label: 'Exam 2' as const, dates: ['2027-05-03', '2027-05-04'] },
				{ label: 'Final' as const, dates: ['2027-06-21', '2027-06-22', '2027-06-23'] }
			],
			singles: { anniv: null, makeup: null, sports: null, grad: '2027-06-11', bbq: null },
			sportsOn: false,
			pairs: {
				mock1: null,
				mock2: null,
				mock3: null,
				g8FieldTrip: ['2027-04-15', '2027-04-16', '2027-04-17'] // Thu–Sat -> includes Saturday
			},
			ranges: {
				q1: null,
				q2: null,
				q3: null,
				q4: null,
				q5: null,
				q6: null,
				pd1: null,
				pd2: null,
				pd3: null,
				rd1: null,
				rd2: null,
				rd3: null,
				pcheck: null,
				wcheck: null
			},
			customs: [],
			extras: []
		};

		await expect(t.mutation(api.esl.wizards.saveSemester, s2Base)).rejects.toThrow(
			/one or more consecutive weekdays/
		);
		await expect(
			t.mutation(api.esl.wizards.saveSemester, {
				...s2Base,
				pairs: { ...s2Base.pairs, g8FieldTrip: ['2027-04-14', '2027-04-16'] } // non-consecutive
			})
		).rejects.toThrow(/one or more consecutive weekdays/);

		// Valid Wed–Fri 3-day trip saves three no_class G8 rows and round-trips through loadWizardState.
		const saved = await t.mutation(api.esl.wizards.saveSemester, {
			...s2Base,
			pairs: { ...s2Base.pairs, g8FieldTrip: ['2027-04-14', '2027-04-15', '2027-04-16'] }
		});
		const rows = await t.query(api.esl.events.listBySemester, { semesterId: saved.semesterId });
		const tripRows = rows.filter((row) => row.note === 'G8 Field Trip');
		expect(tripRows).toHaveLength(3);
		expect(
			tripRows.map((row) => ({
				type: row.type,
				title: row.title,
				target: row.target,
				date: row.date
			}))
		).toEqual([
			{ type: 'no_class', title: 'No class', target: 'G8', date: '2027-04-14' },
			{ type: 'no_class', title: 'No class', target: 'G8', date: '2027-04-15' },
			{ type: 'no_class', title: 'No class', target: 'G8', date: '2027-04-16' }
		]);

		const loaded = loadWizardState(
			{ id: saved.semesterId, year: YEAR, term: 'S2', startDate: '2027-02-15' },
			rows
		);
		expect(loaded.state.step4.g8FieldTripOn).toBe(true);
		expect(loaded.state.step4.pairs.g8FieldTrip).toEqual([
			'2027-04-14',
			'2027-04-15',
			'2027-04-16'
		]);
	});

	it('updates a semester with multiple disjoint partial days on one date and rejects overlapping ones', async () => {
		const t = await convexTest(schema, modules);
		await seedEslStaff(t, { authId: 'esl-admin', eslRole: 'admin' });

		const args = await saveArgs();
		const saved = await t.mutation(api.esl.wizards.saveSemester, args);

		await t.mutation(api.esl.wizards.updateSemester, {
			...args,
			semesterId: saved.semesterId,
			customs: [
				{
					id: 'custom-1',
					type: 'meeting',
					date: '2026-12-16',
					target: 'Junior',
					subType: 'partial',
					note: 'Assembly',
					classPeriods: [4, 5, 6, 7, 8]
				},
				{
					id: 'custom-2',
					type: 'meeting',
					date: '2026-12-16',
					target: 'H1',
					subType: 'partial',
					note: 'Senior off P2-P4',
					classPeriods: [1, 5, 6, 7, 8]
				}
			]
		});

		const rows = await t.query(api.esl.events.listBySemester, { semesterId: saved.semesterId });
		const dec16Partials = rows.filter((row) => row.type === 'partial' && row.date === '2026-12-16');
		expect(dec16Partials).toHaveLength(2);
		expect(dec16Partials.map((row) => ({ target: row.target, periods: row.classPeriods }))).toEqual(
			expect.arrayContaining([
				{ target: 'Junior', periods: [4, 5, 6, 7, 8] },
				{ target: 'H1', periods: [1, 5, 6, 7, 8] }
			])
		);

		// Overlapping Junior + G7 on the same date is refused atomically.
		await expect(
			t.mutation(api.esl.wizards.updateSemester, {
				...args,
				semesterId: saved.semesterId,
				customs: [
					{
						id: 'custom-1',
						type: 'meeting',
						date: '2026-12-16',
						target: 'Junior',
						subType: 'partial',
						note: 'Assembly',
						classPeriods: [4, 5, 6, 7, 8]
					},
					{
						id: 'custom-2',
						type: 'meeting',
						date: '2026-12-16',
						target: 'G7',
						subType: 'partial',
						note: 'G7 overlap',
						classPeriods: [1, 2, 3, 4]
					}
				]
			})
		).rejects.toThrow(/overlaps/i);
	});

	it('saves per-day G9 mock classPeriods and omits them for all-day mocks', async () => {
		const t = await convexTest(schema, modules);
		await seedEslStaff(t, { authId: 'esl-admin', eslRole: 'admin' });

		const args = {
			...(await saveArgs()),
			mockPeriods: {
				mock1: [[8], [5, 6, 7, 8]]
			}
		};
		const result = await t.mutation(api.esl.wizards.saveSemester, args);
		const rows = await t.query(api.esl.events.listBySemester, {
			semesterId: result.semesterId
		});
		const mocks = rows
			.filter((row) => row.type === 'g9_mock')
			.map((row) => ({ date: row.date, classPeriods: row.classPeriods }))
			.sort((a, b) => a.date.localeCompare(b.date));
		expect(mocks).toEqual([
			{ date: '2026-10-12', classPeriods: [8] },
			{ date: '2026-10-13', classPeriods: [5, 6, 7, 8] },
			{ date: '2026-10-19', classPeriods: undefined },
			{ date: '2026-10-20', classPeriods: undefined }
		]);

		await expect(
			t.mutation(api.esl.wizards.saveSemester, {
				...(await saveArgs()),
				year: '2027-2028',
				mockPeriods: { mock1: [[8]] }
			})
		).rejects.toThrow(/mock day/i);
	});
});
