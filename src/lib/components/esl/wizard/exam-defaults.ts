/**
 * Exam-derived schedule defaults for ESL semester setup:
 * - Passport Due (`pd1..3`, block week 3) & Recording Due (`rd1..3`, block week 4)
 * - Even Quizzes (`q2`, `q4`, `q6` — week before each exam + leading exam-week days)
 * - Odd Quizzes (`q1`, `q3`, `q5` — week strictly before the even quiz that best
 *   equalizes school days before the odd quiz vs. between the odd and even quizzes,
 *   breaking exact ties to the earlier week)
 * - End-of-term checks (`pcheck` = 3 weeks before Final's week, `wcheck` = 2 weeks
 *   before Final's week, Mon–Fri school days clipped to Block 3)
 */

import { evenUnitRange } from '$convex/shared/esl_events';
import { EVEN_QUIZ_KEYS, evenQuizDefaults } from './even-quiz';
import {
	addDays,
	blockDueDateDefaults,
	examBlockRanges,
	isWeekend,
	mondayOfWeek,
	type ExamBlockRange,
	type ExamSlot
} from './wizard-dates';
import type { WizardState } from './wizard-state';

export const ODD_QUIZ_KEYS = ['q1', 'q3', 'q5'] as const;
export type OddQuizKey = (typeof ODD_QUIZ_KEYS)[number];

export const END_OF_TERM_CHECK_KEYS = ['pcheck', 'wcheck'] as const;
export type EndOfTermCheckKey = (typeof END_OF_TERM_CHECK_KEYS)[number];

const PASSPORT_DUE_KEYS = ['pd1', 'pd2', 'pd3'] as const;
const RECORDING_DUE_KEYS = ['rd1', 'rd2', 'rd3'] as const;

type DerivedRangeKey = keyof WizardState['step4']['ranges'];

/**
 * Mon–Fri school days inside the week starting at `weekMonday`, skipping
 * unavailable dates (holidays / exams) and clipped to `[block.start, block.end]`.
 */
function schoolWeekDaysInBlock(
	weekMonday: string,
	block: ExamBlockRange,
	unavailable: ReadonlySet<string>
): string[] {
	const days: string[] = [];
	for (let offset = 0; offset < 5; offset++) {
		const date = addDays(weekMonday, offset);
		if (date >= block.start && date <= block.end && !unavailable.has(date)) {
			days.push(date);
		}
	}
	return days;
}

/**
 * Class days for one odd quiz (`Quiz 1`, `Quiz 3`, or `Quiz 5`).
 *
 * Looks at every school day in `[blockStart .. evenQuizMonday - 1d]` (all
 * Mon–Fri school days, skipping holidays and exam days), groups them by week,
 * and picks the week `W` minimizing `|daysBefore(W) - daysBetween(W, evenQuiz)|`.
 * Exact ties break to the earlier week so teachers have more buffer toward the
 * busier end of the block. Returns `[]` when no school day fits before the even
 * quiz week.
 */
export function oddQuizClassDays(args: {
	blockStart: string;
	evenQuizMonday: string;
	unavailable: ReadonlySet<string>;
}): string[] {
	const preEvenEnd = addDays(args.evenQuizMonday, -1);
	if (args.blockStart > preEvenEnd) return [];

	const allSchoolDays: string[] = [];
	for (let date = args.blockStart; date <= preEvenEnd; date = addDays(date, 1)) {
		if (!isWeekend(date) && !args.unavailable.has(date)) {
			allSchoolDays.push(date);
		}
	}
	if (allSchoolDays.length === 0) return [];

	const candidateWeeks: { monday: string; days: string[] }[] = [];
	for (const date of allSchoolDays) {
		const monday = mondayOfWeek(date);
		const last = candidateWeeks[candidateWeeks.length - 1];
		if (last !== undefined && last.monday === monday) {
			last.days.push(date);
		} else {
			candidateWeeks.push({ monday, days: [date] });
		}
	}

	const total = allSchoolDays.length;
	let beforeCount = 0;
	let bestDays: string[] = [];
	let bestDiff = Number.POSITIVE_INFINITY;

	for (const week of candidateWeeks) {
		const betweenCount = total - beforeCount - week.days.length;
		const diff = Math.abs(beforeCount - betweenCount);
		if (diff < bestDiff) {
			bestDiff = diff;
			bestDays = week.days;
		}
		beforeCount += week.days.length;
	}

	return bestDays;
}

function oddQuizForBlock(block: ExamBlockRange, unavailable: ReadonlySet<string>): string[] {
	const examStart = addDays(block.end, 1);
	const evenQuizMonday = evenUnitRange(examStart).date;
	return oddQuizClassDays({
		blockStart: block.start,
		evenQuizMonday,
		unavailable
	});
}

/**
 * Odd-quiz defaults (`Quiz 1`, `Quiz 3`, `Quiz 5`) for the three exam-anchored
 * blocks. All-empty until all three exam ranges exist.
 */
export function oddQuizDefaults(
	startDate: string | null,
	exams: readonly { label: ExamSlot; dates: readonly string[] }[],
	offDays: readonly string[]
): Record<OddQuizKey, string[]> {
	const empty: Record<OddQuizKey, string[]> = { q1: [], q3: [], q5: [] };
	if (startDate === null) return empty;
	const blocks = examBlockRanges(startDate, exams);
	if (blocks === null) return empty;
	const unavailable = new Set([...offDays, ...exams.flatMap((exam) => exam.dates)]);
	return {
		q1: oddQuizForBlock(blocks.block1, unavailable),
		q3: oddQuizForBlock(blocks.block2, unavailable),
		q5: oddQuizForBlock(blocks.block3, unavailable)
	};
}

/**
 * End-of-term check defaults anchored to the Monday of Final exam's week:
 * - Passport Check (`pcheck`): 3 weeks before Final's week (`-21d`)
 * - Workbook Check (`wcheck`): 2 weeks before Final's week (`-14d`)
 *
 * Each returns the Mon–Fri school days of that single week, skipping holidays
 * and exam days and clipped to Block 3. Returns `[]` when no school days fit.
 */
export function endOfTermCheckDefaults(
	startDate: string | null,
	exams: readonly { label: ExamSlot; dates: readonly string[] }[],
	offDays: readonly string[]
): Record<EndOfTermCheckKey, string[]> {
	const empty: Record<EndOfTermCheckKey, string[]> = { pcheck: [], wcheck: [] };
	if (startDate === null) return empty;
	const blocks = examBlockRanges(startDate, exams);
	if (blocks === null) return empty;
	const finalStart = addDays(blocks.block3.end, 1);
	const finalWeekMonday = mondayOfWeek(finalStart);
	const unavailable = new Set([...offDays, ...exams.flatMap((exam) => exam.dates)]);
	return {
		pcheck: schoolWeekDaysInBlock(addDays(finalWeekMonday, -21), blocks.block3, unavailable),
		wcheck: schoolWeekDaysInBlock(addDays(finalWeekMonday, -14), blocks.block3, unavailable)
	};
}

function collectAllExamDefaults(
	startDate: string,
	exams: readonly { label: ExamSlot; dates: readonly string[] }[],
	offDays: readonly string[]
): Record<DerivedRangeKey, string[]> {
	const dues = blockDueDateDefaults(startDate, exams, offDays);
	const even = evenQuizDefaults(startDate, exams, offDays);
	const odd = oddQuizDefaults(startDate, exams, offDays);
	const checks = endOfTermCheckDefaults(startDate, exams, offDays);
	return {
		q1: odd.q1,
		q2: even.q2,
		q3: odd.q3,
		q4: even.q4,
		q5: odd.q5,
		q6: even.q6,
		pd1: dues[0]?.passport ?? [],
		pd2: dues[1]?.passport ?? [],
		pd3: dues[2]?.passport ?? [],
		rd1: dues[0]?.recording ?? [],
		rd2: dues[1]?.recording ?? [],
		rd3: dues[2]?.recording ?? [],
		pcheck: checks.pcheck,
		wcheck: checks.wcheck
	};
}

const ALL_DERIVED_RANGE_KEYS: readonly DerivedRangeKey[] = [
	...PASSPORT_DUE_KEYS,
	...RECORDING_DUE_KEYS,
	...EVEN_QUIZ_KEYS,
	...ODD_QUIZ_KEYS,
	...END_OF_TERM_CHECK_KEYS
];

/**
 * Write every exam-derived Step 4 range onto `draft`, preserving hand-edited
 * windows: a slot is only updated while it is empty (`null`) or still matches
 * the value derived from `previousExams`. Unchanged slots are left untouched
 * so note overrides survive, while recomputed slots drop stale edit overrides.
 */
export function applyExamDerivedDefaults(
	draft: WizardState,
	previousExams: readonly { label: ExamSlot; dates: readonly string[] }[]
): void {
	const start = draft.step1.startDate;
	if (!start) return;
	const offDayDates = draft.step2?.offDays.map((day) => day.date) ?? [];
	const next = collectAllExamDefaults(start, draft.step3.exams, offDayDates);
	const old = collectAllExamDefaults(start, previousExams, offDayDates);

	for (const key of ALL_DERIVED_RANGE_KEYS) {
		const current = draft.step4.ranges[key];
		const nextDates = next[key];
		const oldDates = old[key];

		const isUnchanged =
			(current === null && nextDates.length === 0) ||
			(current !== null && nextDates.length > 0 && current.join('|') === nextDates.join('|'));
		if (isUnchanged) continue;

		const stillDefault =
			current === null || (oldDates.length > 0 && current.join('|') === oldDates.join('|'));
		if (!stillDefault) continue;

		draft.step4.ranges[key] = nextDates.length > 0 ? [...nextDates] : null;
		draft.step5.eventEdits = draft.step5.eventEdits.filter(
			(edit) => edit.eventKey !== `step4:ranges:${key}`
		);
	}
}
