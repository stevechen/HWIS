import { describe, it, expect } from 'vite-plus/test';
import {
	buildPreviewWeeks,
	defaultStartDate,
	dueWindowDates,
	blockDueWeekDates,
	blockDueDateDefaults,
	weekdayOf,
	monthRuns,
	nextUnsetExamSlot,
	quizWeekDates,
	schoolYearForTerm,
	startPickerMondays,
	suggestSemester,
	type Term
} from '$lib/components/esl/wizard/wizard-dates';
import { evenQuizClassDays, evenQuizDefaults } from '$lib/components/esl/wizard/even-quiz';

/**
 * Suggestion logic and start-date defaults for wizard Step 1 (ticket #219).
 * Every expectation below is a hand-worked literal from the spec's acceptance
 * criteria — never recomputed through the helpers under test.
 */
describe('suggestSemester', () => {
	it('suggests S1 of the new school year for Jul–Sep', () => {
		for (const today of ['2026-07-01', '2026-08-15', '2026-09-30']) {
			expect(suggestSemester(today)).toEqual({
				term: 'S1',
				schoolYear: '2026-2027',
				reason: 'Jul–Sep: setting up this fall'
			});
		}
	});

	it('suggests S2 of the current school year for Jan–Feb', () => {
		for (const today of ['2026-01-05', '2026-02-11', '2026-02-28']) {
			expect(suggestSemester(today)).toEqual({
				term: 'S2',
				schoolYear: '2025-2026',
				reason: 'Jan–Feb: setting up this spring'
			});
		}
	});

	it('suggests S2 of the current school year for Mar–Jun', () => {
		for (const today of ['2026-03-01', '2026-04-10', '2026-06-30']) {
			expect(suggestSemester(today)).toEqual({
				term: 'S2',
				schoolYear: '2025-2026',
				reason: 'Mar–Jun: S2 of the current school year'
			});
		}
	});

	it('suggests S1 of next year for Oct–Dec', () => {
		for (const today of ['2026-10-01', '2026-11-20', '2026-12-31']) {
			expect(suggestSemester(today)).toEqual({
				term: 'S1',
				schoolYear: '2027-2028',
				reason: 'Oct–Dec: setting up next fall'
			});
		}
	});
});

describe('schoolYearForTerm', () => {
	// (term, expectedSchoolYear, today)
	const cases: Array<[Term, string, string]> = [
		// S1: the school year whose fall contains `today`.
		['S1', '2026-2027', '2026-10-15'],
		['S1', '2026-2027', '2026-08-01'],
		['S1', '2026-2027', '2026-07-01'],
		['S1', '2025-2026', '2026-03-10'],
		['S1', '2025-2026', '2026-01-20'],
		// S2: the school year whose spring contains `today`.
		['S2', '2025-2026', '2026-02-11'],
		['S2', '2025-2026', '2026-04-10'],
		['S2', '2025-2026', '2026-06-30'],
		['S2', '2026-2027', '2026-10-15'],
		['S2', '2026-2027', '2026-08-15']
	];

	it.each(cases)('derives %s → %s for today %s', (term, expected, today) => {
		expect(schoolYearForTerm(term, today)).toBe(expected);
	});
});

describe('defaultStartDate', () => {
	it('keeps Aug 30 as-is when it is a weekday', () => {
		// Aug 30 2027 is a Monday — the default stays on the anchor.
		expect(defaultStartDate('S1', '2027-2028')).toBe('2027-08-30');
	});

	it('rolls a weekend Aug 30 forward to the next Monday', () => {
		// Aug 30 2026 is a Sunday, Aug 30 2031 is a Saturday.
		expect(defaultStartDate('S1', '2026-2027')).toBe('2026-08-31');
		expect(defaultStartDate('S1', '2031-2032')).toBe('2031-09-01');
	});

	it('keeps Feb 11 as-is when it is a weekday', () => {
		// Feb 11 2026 is a Wednesday, Feb 11 2027 is a Thursday.
		expect(defaultStartDate('S2', '2025-2026')).toBe('2026-02-11');
		expect(defaultStartDate('S2', '2026-2027')).toBe('2027-02-11');
	});

	it('rolls a weekend Feb 11 forward to the next Monday', () => {
		// Feb 11 2024 is a Sunday.
		expect(defaultStartDate('S2', '2023-2024')).toBe('2024-02-12');
	});
});

describe('startPickerMondays', () => {
	it('renders 2 weekly rows for S1, starting with the default week', () => {
		expect(startPickerMondays('S1', '2026-2027')).toEqual(['2026-08-31', '2026-09-07']);
		expect(startPickerMondays('S1', '2027-2028')).toEqual(['2027-08-30', '2027-09-06']);
	});

	it('renders 3 weekly rows for S2, starting with the default week', () => {
		expect(startPickerMondays('S2', '2025-2026')).toEqual([
			'2026-02-09',
			'2026-02-16',
			'2026-02-23'
		]);
		expect(startPickerMondays('S2', '2026-2027')).toEqual([
			'2027-02-08',
			'2027-02-15',
			'2027-02-22'
		]);
	});
});

describe('dueWindowDates', () => {
	it('walks 5 school days skipping weekends', () => {
		// Mon 2026-10-05 → Fri 2026-10-09 straight (no skips).
		expect(dueWindowDates('2026-10-05', new Set(), '2027-01-20')).toEqual([
			'2026-10-05',
			'2026-10-06',
			'2026-10-07',
			'2026-10-08',
			'2026-10-09'
		]);
	});

	it('skips weekends mid-window', () => {
		// Thu 2026-10-08 start: Thu, Fri, then Mon–Wed (Sat/Sun skipped).
		expect(dueWindowDates('2026-10-08', new Set(), '2027-01-20')).toEqual([
			'2026-10-08',
			'2026-10-09',
			'2026-10-12',
			'2026-10-13',
			'2026-10-14'
		]);
	});

	it('skips off days and exam days in the skip set', () => {
		// Mon 2026-11-02 start with Tue off and Wed an exam day.
		expect(
			dueWindowDates('2026-11-02', new Set(['2026-11-03', '2026-11-04']), '2027-01-20')
		).toEqual(['2026-11-02', '2026-11-05', '2026-11-06', '2026-11-09', '2026-11-10']);
	});

	it('stops at the term boundary with fewer than 5 days', () => {
		expect(dueWindowDates('2027-01-18', new Set(), '2027-01-20')).toEqual([
			'2027-01-18',
			'2027-01-19',
			'2027-01-20'
		]);
	});
});

describe('blockDueWeekDates', () => {
	it('returns the third school week from a Monday block start', () => {
		expect(blockDueWeekDates('2026-08-31', 3, new Set(), '2026-10-15')).toEqual([
			'2026-09-14',
			'2026-09-15',
			'2026-09-16',
			'2026-09-17',
			'2026-09-18'
		]);
	});

	it('keeps the block-relative week within the block and skips unavailable dates', () => {
		expect(blockDueWeekDates('2026-09-02', 3, new Set(['2026-09-16']), '2026-09-18')).toEqual([
			'2026-09-14',
			'2026-09-15',
			'2026-09-17',
			'2026-09-18'
		]);
	});
});

describe('blockDueDateDefaults', () => {
	it('places passport and recording windows in the third and fourth weeks of each block', () => {
		expect(
			blockDueDateDefaults(
				'2026-08-31',
				[
					{ label: 'Exam 1', dates: ['2026-10-14', '2026-10-15'] },
					{ label: 'Exam 2', dates: ['2026-12-02', '2026-12-03'] },
					{ label: 'Final', dates: ['2027-01-18', '2027-01-19', '2027-01-20'] }
				],
				['2026-12-25', '2027-01-01']
			)
		).toEqual([
			{
				passport: ['2026-09-14', '2026-09-15', '2026-09-16', '2026-09-17', '2026-09-18'],
				recording: ['2026-09-21', '2026-09-22', '2026-09-23', '2026-09-24', '2026-09-25']
			},
			{
				passport: ['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06'],
				recording: ['2026-11-09', '2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13']
			},
			{
				passport: ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24'],
				recording: ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31']
			}
		]);
		// Block 2 starts on the Friday after Exam 1; only the due-week counter
		// uses the next full Monday-based school week.
		expect(weekdayOf('2026-10-16')).toBe(5);
	});
});

/**
 * Month bands for the calendar's left column. Every expectation below is a
 * hand-worked literal from the week's real dates — never recomputed through
 * the helper under test. The governing rule: a week row belongs to the month
 * of its LAST in-range weekday, so a straddle row goes whole to the NEWER
 * month and the older band ends on the previous row.
 */
describe('monthRuns', () => {
	it('gives a straddle row whole to the newer month, so bands tile exactly once', () => {
		// S1 starting Mon 2026-08-31 → 21 rows. Row 1 = Aug 31 + Sep 1–4, so
		// SEP takes it whole. Row 5 = Sep 28 – Oct 2 → OCT. Row 14 = Nov 30 +
		// Dec 1–4 → DEC. Row 18 = Dec 28 – Jan 1 → JAN.
		const weeks = buildPreviewWeeks('2026-08-31', '2027-01-20', [], []);
		expect(monthRuns(weeks)).toEqual([
			{ label: 'SEP', startRow: 0, rows: 4, outOfRange: false },
			{ label: 'OCT', startRow: 4, rows: 5, outOfRange: false },
			{ label: 'NOV', startRow: 9, rows: 4, outOfRange: false },
			{ label: 'DEC', startRow: 13, rows: 4, outOfRange: false },
			{ label: 'JAN', startRow: 17, rows: 4, outOfRange: false }
		]);
	});

	it('skips a month entirely when no row belongs to it', () => {
		// AUG has exactly one grid day (Aug 31) and it shares its row with
		// four September days, so AUG never gets a band.
		const s1 = monthRuns(buildPreviewWeeks('2026-08-31', '2027-01-20', [], []));
		expect(s1.map((run) => run.label)).not.toContain('AUG');

		// S2: FEB covers rows 1–3, MAR rows 4–7, then row 8 (Mar 29 – Apr 2)
		// goes whole to APR. The closing row (Jun 28 – Jul 2) counts only
		// in-range days and the term ends Jun 30, so JUL never appears.
		const s2 = monthRuns(buildPreviewWeeks('2027-02-11', '2027-06-30', [], []));
		expect(s2).toEqual([
			{ label: 'FEB', startRow: 0, rows: 3, outOfRange: false },
			{ label: 'MAR', startRow: 3, rows: 4, outOfRange: false },
			{ label: 'APR', startRow: 7, rows: 5, outOfRange: false },
			{ label: 'MAY', startRow: 12, rows: 4, outOfRange: false },
			{ label: 'JUN', startRow: 16, rows: 5, outOfRange: false }
		]);
		expect(s2.map((run) => run.label)).not.toContain('JUL');
	});

	it('flags the opening row when every one of its days is out of range', () => {
		// Starting Sun 2026-08-30 puts row 1 at Aug 24–28 — all before the
		// start date. It still gets an AUG band (via the last weekday), but
		// marked so the calendar can desaturate it.
		expect(monthRuns(buildPreviewWeeks('2026-08-30', '2027-01-20', [], []))).toEqual([
			{ label: 'AUG', startRow: 0, rows: 1, outOfRange: true },
			{ label: 'SEP', startRow: 1, rows: 4, outOfRange: false },
			{ label: 'OCT', startRow: 5, rows: 5, outOfRange: false },
			{ label: 'NOV', startRow: 10, rows: 4, outOfRange: false },
			{ label: 'DEC', startRow: 14, rows: 4, outOfRange: false },
			{ label: 'JAN', startRow: 18, rows: 4, outOfRange: false }
		]);
	});

	it('covers every week row exactly once, with no gaps or overlaps', () => {
		for (const [start, end] of [
			['2026-08-30', '2027-01-20'],
			['2026-08-31', '2027-01-20'],
			['2027-02-11', '2027-06-30']
		] as const) {
			const weeks = buildPreviewWeeks(start, end, [], []);
			const runs = monthRuns(weeks);
			expect(runs[0]?.startRow).toBe(0);
			let cursor = 0;
			for (const run of runs) {
				expect(run.startRow).toBe(cursor);
				cursor += run.rows;
			}
			expect(cursor).toBe(weeks.length);
		}
	});

	it('never emits the same label twice', () => {
		const runs = monthRuns(buildPreviewWeeks('2026-08-30', '2027-01-20', [], []));
		expect(new Set(runs.map((run) => run.label)).size).toBe(runs.length);
	});

	it('returns no bands for an empty semester', () => {
		expect(monthRuns([])).toEqual([]);
	});
});

/**
 * Even (pre-exam) quizzes derive their window from the block's exam: the
 * week before the exam plus the exam week's leading days, clipped to the
 * block and reduced to real school days. Expectations are hand-worked
 * literals, never recomputed through the helper under test.
 */
describe('evenQuizClassDays', () => {
	it('gives a Monday exam the whole previous week', () => {
		expect(
			evenQuizClassDays({
				examStart: '2026-10-05',
				blockStart: '2026-08-31',
				blockEnd: '2026-10-04',
				unavailable: new Set()
			})
		).toEqual(['2026-09-28', '2026-09-29', '2026-09-30', '2026-10-01', '2026-10-02']);
	});

	it('adds the exam week days before a mid-week exam', () => {
		// Wed 2026-10-14: Mon 10-05 (week before) … Tue 10-13.
		expect(
			evenQuizClassDays({
				examStart: '2026-10-14',
				blockStart: '2026-08-31',
				blockEnd: '2026-10-13',
				unavailable: new Set()
			})
		).toEqual([
			'2026-10-05',
			'2026-10-06',
			'2026-10-07',
			'2026-10-08',
			'2026-10-09',
			'2026-10-12',
			'2026-10-13'
		]);
	});

	it('skips holidays and other exams inside the span', () => {
		expect(
			evenQuizClassDays({
				examStart: '2026-10-14',
				blockStart: '2026-08-31',
				blockEnd: '2026-10-13',
				unavailable: new Set(['2026-10-07', '2026-10-12'])
			})
		).toEqual(['2026-10-05', '2026-10-06', '2026-10-08', '2026-10-09', '2026-10-13']);
	});

	it('clips the span to the block', () => {
		expect(
			evenQuizClassDays({
				examStart: '2026-10-14',
				blockStart: '2026-10-08',
				blockEnd: '2026-10-13',
				unavailable: new Set()
			})
		).toEqual(['2026-10-08', '2026-10-09', '2026-10-12', '2026-10-13']);
	});

	it('returns no days when the block leaves no room', () => {
		// Exam 1 ends Fri 10-02, Exam 2 starts Mon 10-05: the clipped
		// window is the weekend, so there is nothing to place.
		expect(
			evenQuizClassDays({
				examStart: '2026-10-05',
				blockStart: '2026-10-03',
				blockEnd: '2026-10-04',
				unavailable: new Set()
			})
		).toEqual([]);
	});
});

describe('evenQuizDefaults', () => {
	const exams = [
		{ label: 'Exam 1' as const, dates: ['2026-10-05', '2026-10-06'] },
		{ label: 'Exam 2' as const, dates: ['2026-11-02', '2026-11-03'] },
		{ label: 'Final' as const, dates: ['2027-01-18', '2027-01-19', '2027-01-20'] }
	];

	it('anchors Quiz 2/4/6 to Exam 1/2/Final and clips each block', () => {
		expect(evenQuizDefaults('2026-08-31', exams, [])).toEqual({
			q2: ['2026-09-28', '2026-09-29', '2026-09-30', '2026-10-01', '2026-10-02'],
			q4: ['2026-10-26', '2026-10-27', '2026-10-28', '2026-10-29', '2026-10-30'],
			q6: ['2027-01-11', '2027-01-12', '2027-01-13', '2027-01-14', '2027-01-15']
		});
	});

	it('uses the earliest exam day even if its dates are supplied out of order', () => {
		const unsortedExams = [
			{ label: 'Exam 1' as const, dates: ['2026-10-01', '2026-09-30'] },
			...exams.slice(1)
		];

		expect(evenQuizDefaults('2026-08-31', unsortedExams, []).q2).toEqual([
			'2026-09-21',
			'2026-09-22',
			'2026-09-23',
			'2026-09-24',
			'2026-09-25',
			'2026-09-28',
			'2026-09-29'
		]);
	});

	it('skips off days inside a block span', () => {
		expect(evenQuizDefaults('2026-08-31', exams, ['2026-10-28']).q4).toEqual([
			'2026-10-26',
			'2026-10-27',
			'2026-10-29',
			'2026-10-30'
		]);
	});

	it('returns empty windows while any exam is missing', () => {
		expect(evenQuizDefaults('2026-08-31', exams.slice(0, 1), [])).toEqual({
			q2: [],
			q4: [],
			q6: []
		});
	});
});

describe('nextUnsetExamSlot', () => {
	const exam1 = { label: 'Exam 1' as const, dates: ['2026-10-05', '2026-10-06'] };
	const exam2 = { label: 'Exam 2' as const, dates: ['2026-11-02', '2026-11-03'] };
	const finalExam = { label: 'Final' as const, dates: ['2027-01-18', '2027-01-19', '2027-01-20'] };

	it('starts on the first unset slot in order when `after` is omitted', () => {
		expect(nextUnsetExamSlot([])).toBe('Exam 1');
		expect(nextUnsetExamSlot([finalExam])).toBe('Exam 1');
		expect(nextUnsetExamSlot([exam1, finalExam])).toBe('Exam 2');
		expect(nextUnsetExamSlot([exam1, exam2])).toBe('Final');
		expect(nextUnsetExamSlot([exam1, exam2, finalExam])).toBeNull();
	});

	it('advances from Exam 1 to Exam 2 and never advances into an already-set Final', () => {
		expect(nextUnsetExamSlot([exam1, finalExam], 'Exam 1')).toBe('Exam 2');
		expect(nextUnsetExamSlot([exam1, exam2, finalExam], 'Exam 2')).toBeNull();
	});

	it('wraps around to an earlier unset slot when later slots are already set', () => {
		expect(nextUnsetExamSlot([exam2, finalExam], 'Exam 2')).toBe('Exam 1');
		expect(nextUnsetExamSlot([exam2, finalExam], 'Final')).toBe('Exam 1');
	});

	it('advances to Final when Final was explicitly cleared', () => {
		expect(nextUnsetExamSlot([exam1, exam2], 'Exam 2')).toBe('Final');
	});
});

describe('quizWeekDates', () => {
	it('returns all Mon–Fri school days in the clicked week', () => {
		expect(
			quizWeekDates('2026-10-14', new Set(), { start: '2026-10-07', end: '2026-11-01' })
		).toEqual(['2026-10-12', '2026-10-13', '2026-10-14', '2026-10-15', '2026-10-16']);
	});

	it('starts on 3/2 in Semester 2 when Monday 3/1 is Peace Memorial Day', () => {
		expect(
			quizWeekDates('2027-03-02', new Set(['2027-03-01']), {
				start: '2027-02-11',
				end: '2027-03-24'
			})
		).toEqual(['2027-03-02', '2027-03-03', '2027-03-04', '2027-03-05']);
	});

	it('drops a Friday holiday without spilling into the following week', () => {
		expect(
			quizWeekDates('2026-12-21', new Set(['2026-12-25']), {
				start: '2026-11-04',
				end: '2027-01-17'
			})
		).toEqual(['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24']);
	});

	it('clips to the block window and refuses clicks outside the block even in a straddling exam week', () => {
		// Exam 1 is Tue 2027-03-23 .. Wed 2027-03-24; Block 1 ends Mon 2027-03-22.
		const block1 = { start: '2027-02-11', end: '2027-03-22' };
		const exams = new Set(['2027-03-23', '2027-03-24']);
		expect(quizWeekDates('2027-03-22', exams, block1)).toEqual(['2027-03-22']);
		// Thu 2027-03-25 is in Block 2 (same calendar week as Mon 2027-03-22): refused.
		expect(quizWeekDates('2027-03-25', exams, block1)).toEqual([]);
	});
});
