/**
 * Even (pre-exam) quiz derivation for semester setup (ticket #298).
 *
 * The window rule itself lives in the shared ESL module (`evenUnitRange`),
 * because the Event Checklist's one-click `Unit N Quiz Due` drafts consume
 * it server-side. This module only turns that span into the class days the
 * setup screen stores: clip it to the block, drop weekends, holidays and
 * other exam days. Keeping the rule there and the reduction here means the
 * setup screen and the checklist drafts cannot drift apart.
 */

import { evenUnitRange } from '$convex/shared/esl_events';
import {
	addDays,
	examBlockRanges,
	isWeekend,
	type ExamBlockRange,
	type ExamSlot
} from './wizard-dates';

/**
 * The class days of an even quiz: the shared span clipped to its block and
 * reduced to weekdays that are neither holidays nor other exam days. An
 * empty result means the clipped span has no room, and the caller leaves
 * the row for the admin to place by hand.
 */
export function evenQuizClassDays(args: {
	examStart: string;
	blockStart: string;
	blockEnd: string;
	unavailable: ReadonlySet<string>;
}): string[] {
	const span = evenUnitRange(args.examStart);
	const from = span.date > args.blockStart ? span.date : args.blockStart;
	const to = span.endDate < args.blockEnd ? span.endDate : args.blockEnd;
	const days: string[] = [];
	for (let date = from; date <= to; date = addDays(date, 1)) {
		if (!isWeekend(date) && !args.unavailable.has(date)) days.push(date);
	}
	return days;
}

/** The three even quiz rows, the block each closes, and its exam anchor. */
export const EVEN_QUIZ_KEYS = ['q2', 'q4', 'q6'] as const;
export type EvenQuizKey = (typeof EVEN_QUIZ_KEYS)[number];

function classDaysForBlock(block: ExamBlockRange, unavailable: ReadonlySet<string>): string[] {
	return evenQuizClassDays({
		examStart: addDays(block.end, 1),
		blockStart: block.start,
		blockEnd: block.end,
		unavailable
	});
}

/**
 * The even-quiz defaults for the three exam-anchored blocks: Quiz 2 fits
 * the block that closes on Exam 1, Quiz 4 the one closing on Exam 2, and
 * Quiz 6 the one closing on Final. Every block starts where the previous
 * exam ends and stops the day before its own exam starts. All-empty until
 * the three exam ranges exist — the block structure itself waits for them.
 */
export function evenQuizDefaults(
	startDate: string | null,
	exams: readonly { label: ExamSlot; dates: readonly string[] }[],
	offDays: readonly string[]
): Record<EvenQuizKey, string[]> {
	const empty: Record<EvenQuizKey, string[]> = { q2: [], q4: [], q6: [] };
	if (startDate === null) return empty;
	const blocks = examBlockRanges(startDate, exams);
	if (blocks === null) return empty;
	const unavailable = new Set([...offDays, ...exams.flatMap((exam) => exam.dates)]);
	return {
		q2: classDaysForBlock(blocks.block1, unavailable),
		q4: classDaysForBlock(blocks.block2, unavailable),
		q6: classDaysForBlock(blocks.block3, unavailable)
	};
}
