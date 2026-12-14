import {
	G8_FIELD_TRIP_DEFAULT_DAYS,
	g8FieldTripDates,
	g8FieldTripRange,
	g9MockDates
} from '$convex/shared/esl_events';
import {
	EXAM_SLOT_CLASS_DAYS,
	addDays,
	collectClassDays,
	examOrderViolation,
	isWeekend,
	mondayOfWeek,
	quizWeekDates,
	schoolWeekDates,
	type ExamSlot
} from './wizard-dates';
import type { PreviewRow } from './wizard-save';
import type { WizardState } from './wizard-state';

export type PlacementResult = { ok: true; dates: string[] } | { ok: false; reason: string };

export interface CursorLabelPositionInput {
	x: number;
	y: number;
	pillWidth: number;
	pillHeight: number;
	viewportWidth: number;
	viewportHeight: number;
	offsetX?: number;
	offsetY?: number;
	margin?: number;
}

export interface CursorLabelPosition {
	left: number;
	top: number;
}

const DEFAULT_OFFSET_X = 16;
const DEFAULT_OFFSET_Y = 18;
const DEFAULT_MARGIN = 8;

/**
 * Position a floating cursor label down-right of the pointer, flipping above
 * or to the left whenever it would clip past the viewport edge.
 */
export function computeCursorLabelPosition({
	x,
	y,
	pillWidth,
	pillHeight,
	viewportWidth,
	viewportHeight,
	offsetX = DEFAULT_OFFSET_X,
	offsetY = DEFAULT_OFFSET_Y,
	margin = DEFAULT_MARGIN
}: CursorLabelPositionInput): CursorLabelPosition {
	const fitsRight = x + offsetX + pillWidth <= viewportWidth - margin;
	const rawLeft = fitsRight ? x + offsetX : x - offsetX - pillWidth;
	const maxLeft = Math.max(margin, viewportWidth - pillWidth - margin);
	const left = Math.min(Math.max(margin, rawLeft), maxLeft);

	const fitsBottom = y + offsetY + pillHeight <= viewportHeight - margin;
	const rawTop = fitsBottom ? y + offsetY : y - offsetY - pillHeight;
	const maxTop = Math.max(margin, viewportHeight - pillHeight - margin);
	const top = Math.min(Math.max(margin, rawTop), maxTop);

	return { left: Math.round(left), top: Math.round(top) };
}

export interface Step3InvalidReasonInput {
	date: string;
	activeExam: ExamSlot;
	startDate: string | null;
	endDate: string | null;
	offDates: ReadonlySet<string>;
	exams: readonly { label: ExamSlot; dates: readonly string[] }[];
	overflowStarts: readonly string[];
	orderViolationDates: readonly string[];
}

/**
 * Return a terse invalid reason for a hovered calendar date in Step 3, or
 * `null` when the date can accept the active exam.
 */
export function step3HoverInvalidReason({
	date,
	activeExam,
	startDate,
	endDate,
	offDates,
	exams,
	overflowStarts,
	orderViolationDates
}: Step3InvalidReasonInput): string | null {
	if (!startDate || !endDate || date < startDate || date > endDate) {
		return 'outside semester';
	}
	if (isWeekend(date)) return 'weekend';
	const owningExam = exams.find((exam) => exam.label !== activeExam && exam.dates.includes(date));
	if (owningExam !== undefined) {
		return `taken by ${owningExam.label}`;
	}
	if (offDates.has(date)) return 'off day';
	if (overflowStarts.includes(date)) return 'past semester end';
	if (orderViolationDates.includes(date)) return 'breaks exam order';
	return null;
}

export interface Step5PlacementInput {
	eventKey: string;
	date: string;
	wizardState: WizardState;
	unifiedEvents: readonly PreviewRow[];
}

function isExamSlot(value: string): value is ExamSlot {
	return value === 'Exam 1' || value === 'Exam 2' || value === 'Final';
}

function blockWindowInfo(
	eventKey: string,
	startDate: string,
	endDate: string,
	exams: WizardState['step3']['exams']
): { blockNumber: 1 | 2 | 3; start: string; end: string } | null {
	if (!startDate || !endDate) return null;
	const exam1 = exams.find((exam) => exam.label === 'Exam 1')?.dates ?? [];
	const exam2 = exams.find((exam) => exam.label === 'Exam 2')?.dates ?? [];
	const final = exams.find((exam) => exam.label === 'Final')?.dates ?? [];
	const block = eventKey.match(/(?:q[1-6]|pd[1-3]|rd[1-3]|pcheck|wcheck)$/)?.[0];
	if (!block) return null;
	const rawBlock =
		block === 'pcheck' || block === 'wcheck'
			? 3
			: block.startsWith('q')
				? Math.floor((Number(block.slice(1)) - 1) / 2) + 1
				: Number(block.slice(2));
	const blockNumber: 1 | 2 | 3 | null =
		rawBlock === 1 || rawBlock === 2 || rawBlock === 3 ? rawBlock : null;
	if (blockNumber === null) return null;

	const e1First = exam1[0];
	const e1Last = exam1.at(-1);
	const e2First = exam2[0];
	const e2Last = exam2.at(-1);
	const finalFirst = final[0];
	if (!e1First || !e1Last || !e2First || !e2Last || !finalFirst) return null;
	if (blockNumber === 1) return { blockNumber, start: startDate, end: addDays(e1First, -1) };
	if (blockNumber === 2)
		return { blockNumber, start: addDays(e1Last, 1), end: addDays(e2First, -1) };
	return { blockNumber, start: addDays(e2Last, 1), end: addDays(finalFirst, -1) };
}

function dateSpan(start: string, durationDays: number): string[] {
	const out: string[] = [];
	const count = Math.min(Math.max(0, durationDays), 79);
	for (let i = 0; i <= count; i++) {
		out.push(addDays(start, i));
	}
	return out;
}

function daysBetween(start: string, end: string): number {
	return Math.round(
		(new Date(`${end}T12:00:00Z`).getTime() - new Date(`${start}T12:00:00Z`).getTime()) / 86_400_000
	);
}

/**
 * Pure placement check for Step 5 calendar clicking and hover preview.
 * Mirrors the exact constraints enforced when saving a Step 5 placement so the
 * cursor pill, calendar preview highlight, and click handler can never disagree.
 */
export function evaluateStep5Placement({
	eventKey,
	date,
	wizardState,
	unifiedEvents
}: Step5PlacementInput): PlacementResult {
	const startDate = wizardState.step1.startDate;
	const endDate = wizardState.step2?.endDate;
	if (!startDate || !endDate || date < startDate || date > endDate) {
		return { ok: false, reason: 'outside semester' };
	}

	const offDays = wizardState.step2?.offDays ?? [];
	const exams = wizardState.step3?.exams ?? [];
	const offDates = new Set(offDays.map((day) => day.date));
	const examDates = new Set(exams.flatMap((exam) => exam.dates));
	const unavailableDates = new Set([...offDates, ...examDates]);

	// 1. Exam ranges
	if (eventKey.startsWith('step3:exams:')) {
		const label = eventKey.slice('step3:exams:'.length);
		if (!isExamSlot(label)) return { ok: false, reason: "doesn't fit" };
		if (isWeekend(date)) return { ok: false, reason: 'weekend' };

		const owningExam = exams.find((exam) => exam.label !== label && exam.dates.includes(date));
		if (owningExam !== undefined) {
			return { ok: false, reason: `taken by ${owningExam.label}` };
		}
		if (offDates.has(date)) return { ok: false, reason: 'off day' };

		const blocked = new Set([
			...offDates,
			...exams.filter((exam) => exam.label !== label).flatMap((exam) => exam.dates)
		]);
		const needed = EXAM_SLOT_CLASS_DAYS[label];
		const dates = collectClassDays(date, needed, blocked);
		if (dates.length !== needed || dates.at(-1)! > endDate) {
			return { ok: false, reason: 'past semester end' };
		}

		const others = exams
			.filter((exam) => exam.label !== label && exam.dates.length > 0)
			.map((exam) => ({
				label: exam.label,
				first: exam.dates[0],
				last: exam.dates.at(-1)!
			}));
		if (examOrderViolation(label, dates[0], dates.at(-1)!, others) !== null) {
			return { ok: false, reason: 'breaks exam order' };
		}
		return { ok: true, dates };
	}

	// 2. Extra off-day rows (moved via eventEdit, preserve duration)
	if (eventKey.startsWith('step4:extra:')) {
		const event = unifiedEvents.find((candidate) => candidate.key === eventKey);
		if (!event) return { ok: false, reason: "doesn't fit" };
		const duration = event.endDate ? daysBetween(event.date, event.endDate) : 0;
		return { ok: true, dates: dateSpan(date, duration) };
	}

	// 3. Step 4 programmed school & ESL events
	if (eventKey.startsWith('step4:')) {
		const parts = eventKey.split(':');
		if (parts[1] === 'singles') {
			const id = parts[2];
			if (id !== 'anniv' && id !== 'makeup' && id !== 'sports' && id !== 'grad' && id !== 'bbq') {
				return { ok: false, reason: "doesn't fit" };
			}
			if (isWeekend(date)) return { ok: false, reason: 'weekend' };
			if (offDates.has(date)) return { ok: false, reason: 'off day' };
			if (examDates.has(date)) return { ok: false, reason: 'exam day' };
			if (id === 'makeup' && wizardState.step4.singles.anniv === null) {
				return { ok: false, reason: 'set Anniversary first' };
			}
			if (id === 'anniv' && wizardState.step4.singles.makeup === date) {
				return { ok: false, reason: 'same as Make-up' };
			}
			if (id === 'makeup' && wizardState.step4.singles.anniv === date) {
				return { ok: false, reason: 'same as Anniversary' };
			}
			const exam2Last = exams.find((exam) => exam.label === 'Exam 2')?.dates.at(-1);
			if (id === 'grad' && exam2Last && date <= exam2Last) {
				return { ok: false, reason: 'must be after Exam 2' };
			}
			return { ok: true, dates: [date] };
		}

		if (parts[1] === 'pairs') {
			const id = parts[2];
			if (id === 'g8FieldTrip') {
				if (wizardState.step1.term !== 'S2') return { ok: false, reason: 'S2 only' };
				if (isWeekend(date)) return { ok: false, reason: 'weekend' };
				if (offDates.has(date)) return { ok: false, reason: 'off day' };
				if (examDates.has(date)) return { ok: false, reason: 'exam day' };
				const dayCount = wizardState.step4.pairs.g8FieldTrip?.length ?? G8_FIELD_TRIP_DEFAULT_DAYS;
				const candidateDates = g8FieldTripDates(date, dayCount);
				const last = candidateDates.at(-1);
				if (last === undefined) return { ok: false, reason: "doesn't fit" };
				if (last > endDate) return { ok: false, reason: 'past semester end' };
				const range = g8FieldTripRange(date, last);
				if (range.length === 0) return { ok: false, reason: "doesn't fit" };
				if (range.some((d) => isWeekend(d))) return { ok: false, reason: 'spans weekend' };
				if (range.some((d) => offDates.has(d))) return { ok: false, reason: 'hits off day' };
				if (range.some((d) => examDates.has(d))) return { ok: false, reason: 'hits exam day' };
				return { ok: true, dates: range };
			}

			if (id !== 'mock1' && id !== 'mock2' && id !== 'mock3') {
				return { ok: false, reason: "doesn't fit" };
			}
			if (isWeekend(date)) return { ok: false, reason: 'weekend' };
			if (offDates.has(date)) return { ok: false, reason: 'off day' };
			if (examDates.has(date)) return { ok: false, reason: 'exam day' };

			const dates = g9MockDates(date);
			if (dates.length !== 2) return { ok: false, reason: "doesn't fit" };
			if (dates.some((d) => d > endDate)) return { ok: false, reason: 'past semester end' };
			if (dates.some((d) => isWeekend(d))) return { ok: false, reason: 'spans weekend' };
			if (dates.some((d) => offDates.has(d))) return { ok: false, reason: 'hits off day' };
			if (dates.some((d) => examDates.has(d))) return { ok: false, reason: 'hits exam day' };

			const mockNumber = Number(id.slice(4));
			for (const [siblingId, siblingDates] of Object.entries(wizardState.step4.pairs)) {
				if (
					siblingId === id ||
					!siblingId.startsWith('mock') ||
					siblingDates === null ||
					siblingDates.length === 0
				) {
					continue;
				}
				const siblingNumber = Number(siblingId.slice(4));
				if (siblingNumber < mockNumber && dates[0] <= siblingDates.at(-1)!) {
					return { ok: false, reason: 'breaks mock order' };
				}
				if (siblingNumber > mockNumber && dates.at(-1)! >= siblingDates[0]) {
					return { ok: false, reason: 'breaks mock order' };
				}
			}
			return { ok: true, dates };
		}

		if (parts[1] === 'ranges') {
			const id = parts[2];
			if (!id || !(id in wizardState.step4.ranges)) {
				return { ok: false, reason: "doesn't fit" };
			}
			if (isWeekend(date)) return { ok: false, reason: 'weekend' };
			if (offDates.has(date)) return { ok: false, reason: 'off day' };
			if (examDates.has(date)) return { ok: false, reason: 'exam day' };

			const block = blockWindowInfo(eventKey, startDate, endDate, exams);
			if (block === null) return { ok: false, reason: 'set exams first' };

			let dates: string[] = [];
			if (id.startsWith('q')) {
				if (date < block.start || date > block.end) {
					return { ok: false, reason: `outside Block ${block.blockNumber}` };
				}
				dates = quizWeekDates(date, unavailableDates, block);
			} else {
				const currentWeek = schoolWeekDates(date, unavailableDates).filter(
					(day) => day >= block.start && day <= block.end
				);
				if (currentWeek.length === 0) {
					return { ok: false, reason: `outside Block ${block.blockNumber}` };
				}
				dates =
					currentWeek.length > 3
						? currentWeek
						: [
								...schoolWeekDates(addDays(mondayOfWeek(date), -7), unavailableDates),
								...currentWeek
							];
			}

			const first = dates[0];
			const last = dates.at(-1);
			if (!first || !last || first < startDate || last > endDate) {
				return { ok: false, reason: 'outside semester' };
			}

			const group = eventKey.match(/step4:ranges:(q|pd|rd)(\d+)/);
			if (group?.[1] === 'q' && (first < block.start || last > block.end)) {
				return { ok: false, reason: `outside Block ${block.blockNumber}` };
			}
			if (group?.[1] === 'pd' || group?.[1] === 'rd') {
				const currentWeek = dates.filter((day) => day >= block.start && day <= block.end);
				if (currentWeek.length === 0 || currentWeek.at(-1)! > block.end) {
					return { ok: false, reason: `outside Block ${block.blockNumber}` };
				}
			}
			if (group) {
				const siblings = Object.entries(wizardState.step4.ranges).filter(
					([siblingKey, siblingDates]) =>
						siblingKey !== group[1] + group[2] &&
						siblingKey.startsWith(group[1]) &&
						siblingDates !== null
				);
				for (const [, siblingDates] of siblings) {
					if (siblingDates === null) continue;
					const siblingFirst = siblingDates[0];
					const siblingLast = siblingDates.at(-1);
					if (siblingFirst && siblingLast && first <= siblingLast && siblingFirst <= last) {
						return {
							ok: false,
							reason: group[1] === 'q' ? 'overlaps another quiz' : 'overlaps another due'
						};
					}
				}
			}
			return { ok: true, dates };
		}

		return { ok: false, reason: "doesn't fit" };
	}

	// 4. Custom events or any other unified row moved via eventEdit
	const event = unifiedEvents.find((candidate) => candidate.key === eventKey);
	if (!event) return { ok: false, reason: "doesn't fit" };
	const duration = event.endDate ? daysBetween(event.date, event.endDate) : 0;
	return { ok: true, dates: dateSpan(date, duration) };
}
