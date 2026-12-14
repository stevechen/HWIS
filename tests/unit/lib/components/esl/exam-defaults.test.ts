import { describe, it, expect } from 'vite-plus/test';
import {
	applyExamDerivedDefaults,
	endOfTermCheckDefaults,
	oddQuizClassDays,
	oddQuizDefaults
} from '$lib/components/esl/wizard/exam-defaults';
import { createInitialWizardState } from '$lib/components/esl/wizard/wizard-state';

/**
 * Hand-worked expectations for exam-derived defaults:
 * - Odd quizzes (q1/q3/q5): equalize all Mon–Fri school days before W vs.
 *   between W and the even quiz week, breaking exact ties to the earlier week.
 * - End-of-term checks: Passport Check 3 weeks before Final's week, Workbook
 *   Check 2 weeks before Final's week, Mon–Fri school days clipped to Block 3.
 */
describe('oddQuizClassDays', () => {
	it('picks W2 on a 5-week block (W1–W4 before W5 even quiz, tie broken to earlier week)', () => {
		// W1=Aug 31, W2=Sep 7, W3=Sep 14, W4=Sep 21; Even Quiz W5=Sep 28.
		expect(
			oddQuizClassDays({
				blockStart: '2026-08-31',
				evenQuizMonday: '2026-09-28',
				unavailable: new Set()
			})
		).toEqual(['2026-09-07', '2026-09-08', '2026-09-09', '2026-09-10', '2026-09-11']);
	});

	it('picks W3 on a 6-week block (W1–W5 before W6 even quiz, exact 2w vs 2w split)', () => {
		// W1=Aug 31 .. W5=Sep 28; Even Quiz W6=Oct 5.
		expect(
			oddQuizClassDays({
				blockStart: '2026-08-31',
				evenQuizMonday: '2026-10-05',
				unavailable: new Set()
			})
		).toEqual(['2026-09-14', '2026-09-15', '2026-09-16', '2026-09-17', '2026-09-18']);
	});

	it('picks W3 on a 7-week block (W1–W6 before W7 even quiz, tie broken to earlier week)', () => {
		// W1=Aug 31 .. W6=Oct 5; Even Quiz W7=Oct 12. W3 (10 vs 15) ties W4 (15 vs 10) → W3.
		expect(
			oddQuizClassDays({
				blockStart: '2026-08-31',
				evenQuizMonday: '2026-10-12',
				unavailable: new Set()
			})
		).toEqual(['2026-09-14', '2026-09-15', '2026-09-16', '2026-09-17', '2026-09-18']);
	});

	it('picks W4 on an 8-week block (W1–W7 before W8 even quiz, exact 3w vs 3w split)', () => {
		// W1=Aug 31 .. W7=Oct 12; Even Quiz W8=Oct 19.
		expect(
			oddQuizClassDays({
				blockStart: '2026-08-31',
				evenQuizMonday: '2026-10-19',
				unavailable: new Set()
			})
		).toEqual(['2026-09-21', '2026-09-22', '2026-09-23', '2026-09-24', '2026-09-25']);
	});

	it('rebalances around holidays so both halves keep roughly equal class days', () => {
		// 7-week block (W1–W6 before W7=Oct 12) with 2 holidays in W1–W2:
		// W1=4d, W2=4d, W3=5d, W4=5d, W5=5d, W6=5d (total 28).
		// W3 → 8 before vs 15 between (diff 7); W4 → 13 before vs 10 between (diff 3) → W4 wins.
		expect(
			oddQuizClassDays({
				blockStart: '2026-08-31',
				evenQuizMonday: '2026-10-12',
				unavailable: new Set(['2026-09-01', '2026-09-07'])
			})
		).toEqual(['2026-09-21', '2026-09-22', '2026-09-23', '2026-09-24', '2026-09-25']);
	});

	it('handles a mid-week block start and drops holidays inside the chosen week', () => {
		// Block 2 starts Wed Oct 7 after Mon–Tue Exam 1; Even Quiz W=Oct 26.
		// W1 (Oct 7–9) = 3d, W2 (Oct 12–16, Oct 14 off) = 4d, W3 (Oct 19–23) = 5d.
		// W2 gives 3 before vs 5 between (diff 2), beating W1 (0 vs 9) and W3 (7 vs 0).
		expect(
			oddQuizClassDays({
				blockStart: '2026-10-07',
				evenQuizMonday: '2026-10-26',
				unavailable: new Set(['2026-10-14'])
			})
		).toEqual(['2026-10-12', '2026-10-13', '2026-10-15', '2026-10-16']);
	});

	it('returns empty when no school days exist before the even quiz week', () => {
		expect(
			oddQuizClassDays({
				blockStart: '2026-10-26',
				evenQuizMonday: '2026-10-26',
				unavailable: new Set()
			})
		).toEqual([]);
	});
});

describe('oddQuizDefaults', () => {
	const exams = [
		{ label: 'Exam 1' as const, dates: ['2026-10-05', '2026-10-06'] },
		{ label: 'Exam 2' as const, dates: ['2026-11-02', '2026-11-03'] },
		{ label: 'Final' as const, dates: ['2027-01-18', '2027-01-19', '2027-01-20'] }
	];

	it('derives Quiz 1, Quiz 3, and Quiz 5 for all three blocks', () => {
		expect(oddQuizDefaults('2026-08-31', exams, [])).toEqual({
			// Block 1: Aug 31 .. Sep 25 (4 weeks before Sep 28 Q2) → W2 (Sep 7–11)
			q1: ['2026-09-07', '2026-09-08', '2026-09-09', '2026-09-10', '2026-09-11'],
			// Block 2: Oct 7–9 (3d), Oct 12–16 (5d), Oct 19–23 (5d) before Oct 26 Q4 → Oct 12–16
			q3: ['2026-10-12', '2026-10-13', '2026-10-14', '2026-10-15', '2026-10-16'],
			// Block 3: Nov 4–6 (3d) + 9 full weeks (Nov 9 .. Jan 8) = 48d before Jan 11 Q6
			// Week Nov 30–Dec 4: 18 before vs 25 between (diff 7)
			// Week Dec 7–11: 23 before vs 20 between (diff 3) → Dec 7–11 wins
			q5: ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11']
		});
	});

	it('returns empty windows while any exam is missing', () => {
		expect(oddQuizDefaults('2026-08-31', exams.slice(0, 2), [])).toEqual({
			q1: [],
			q3: [],
			q5: []
		});
	});
});

describe('endOfTermCheckDefaults', () => {
	const exams = [
		{ label: 'Exam 1' as const, dates: ['2026-10-05', '2026-10-06'] },
		{ label: 'Exam 2' as const, dates: ['2026-11-02', '2026-11-03'] },
		{ label: 'Final' as const, dates: ['2027-01-18', '2027-01-19', '2027-01-20'] }
	];

	it('places Passport Check 3 weeks and Workbook Check 2 weeks before Final, skipping holidays', () => {
		expect(endOfTermCheckDefaults('2026-08-31', exams, ['2027-01-01'])).toEqual({
			pcheck: ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31'],
			wcheck: ['2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08']
		});
	});

	it('anchors on Monday of Final week even when Final starts mid-week', () => {
		const midWeekFinal = [
			exams[0],
			exams[1],
			{ label: 'Final' as const, dates: ['2027-01-20', '2027-01-21', '2027-01-22'] }
		];
		expect(endOfTermCheckDefaults('2026-08-31', midWeekFinal, ['2027-01-01'])).toEqual({
			pcheck: ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31'],
			wcheck: ['2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08']
		});
	});

	it('clips to Block 3 and leaves unplaced when Exam 2 sits too close to Final', () => {
		const tightBlock3 = [
			exams[0],
			{ label: 'Exam 2' as const, dates: ['2027-01-04', '2027-01-05'] },
			exams[2]
		];
		expect(endOfTermCheckDefaults('2026-08-31', tightBlock3, [])).toEqual({
			pcheck: [],
			wcheck: ['2027-01-06', '2027-01-07', '2027-01-08']
		});
	});

	it('leaves a check unplaced if its entire target week is off days', () => {
		expect(
			endOfTermCheckDefaults('2026-08-31', exams, [
				'2027-01-04',
				'2027-01-05',
				'2027-01-06',
				'2027-01-07',
				'2027-01-08'
			])
		).toEqual({
			pcheck: ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01'],
			wcheck: []
		});
	});
});

describe('applyExamDerivedDefaults', () => {
	it('fills empty defaults, recomputes untouched rows on exam move, and preserves manual edits', () => {
		const draft = createInitialWizardState('2026-08-15');
		draft.step1.startDate = '2026-08-31';
		draft.step2.endDate = '2027-01-20';
		draft.step2.offDays = [{ date: '2027-01-01', name: "New Year's Day" }];
		draft.step3.exams = [
			{ label: 'Exam 1', dates: ['2026-10-05', '2026-10-06'] },
			{ label: 'Exam 2', dates: ['2026-11-02', '2026-11-03'] },
			{ label: 'Final', dates: ['2027-01-18', '2027-01-19', '2027-01-20'] }
		];

		applyExamDerivedDefaults(draft, []);

		expect(draft.step4.ranges.q1).toEqual([
			'2026-09-07',
			'2026-09-08',
			'2026-09-09',
			'2026-09-10',
			'2026-09-11'
		]);
		expect(draft.step4.ranges.pcheck).toEqual([
			'2026-12-28',
			'2026-12-29',
			'2026-12-30',
			'2026-12-31'
		]);
		expect(draft.step4.ranges.wcheck).toEqual([
			'2027-01-04',
			'2027-01-05',
			'2027-01-06',
			'2027-01-07',
			'2027-01-08'
		]);

		// Keep a note override on an unchanged slot when re-syncing without exam changes
		draft.step5.eventEdits.push({ eventKey: 'step4:ranges:pcheck', note: 'Bring stamps' });
		applyExamDerivedDefaults(draft, draft.step3.exams);
		expect(draft.step5.eventEdits).toContainEqual({
			eventKey: 'step4:ranges:pcheck',
			note: 'Bring stamps'
		});

		// Hand-edit wcheck, then move Final earlier by 1 week:
		// untouched pcheck recomputes (and drops stale edit), hand-edited wcheck stays put.
		draft.step4.ranges.wcheck = ['2026-12-14', '2026-12-15', '2026-12-16'];
		const previousExams = structuredClone(draft.step3.exams);
		draft.step3.exams[2] = { label: 'Final', dates: ['2027-01-11', '2027-01-12', '2027-01-13'] };

		applyExamDerivedDefaults(draft, previousExams);

		expect(draft.step4.ranges.pcheck).toEqual([
			'2026-12-21',
			'2026-12-22',
			'2026-12-23',
			'2026-12-24',
			'2026-12-25'
		]);
		expect(draft.step4.ranges.wcheck).toEqual(['2026-12-14', '2026-12-15', '2026-12-16']);
		expect(draft.step5.eventEdits.some((e) => e.eventKey === 'step4:ranges:pcheck')).toBe(false);
	});
});
