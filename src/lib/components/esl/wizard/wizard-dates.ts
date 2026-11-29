/**
 * Pure date helpers for the ESL semester-setup wizard (ticket #226).
 *
 * No Convex imports, no wall-clock reads — every function takes its dates as
 * `YYYY-MM-DD` strings so the prototype and the real wizard share the exact
 * same arithmetic. Promotion path: move this file as-is; only the mock
 * holiday source (`mockOffDays`) gets replaced by the real gov import.
 */

export type Term = 'S1' | 'S2';

const DAY_MS = 86_400_000;
const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

function toDay(date: string): Date {
	return new Date(`${date}T00:00:00Z`);
}

function toISO(day: Date): string {
	return day.toISOString().slice(0, 10);
}

/** `YYYY-MM-DD` `n` days after `date` (UTC, so no Taipei/local drift). */
export function addDays(date: string, n: number): string {
	return toISO(new Date(toDay(date).getTime() + n * DAY_MS));
}

/** 0 = Sunday … 6 = Saturday, UTC. */
export function weekdayOf(date: string): number {
	return toDay(date).getUTCDay();
}

export function isWeekend(date: string): boolean {
	const day = weekdayOf(date);
	return day === 0 || day === 6;
}

export function weekdayLabel(date: string): string {
	return WEEKDAY_LABELS[weekdayOf(date)] ?? '';
}

const MONTH_BADGES: readonly string[] = [
	'JAN',
	'FEB',
	'MAR',
	'APR',
	'MAY',
	'JUN',
	'JUL',
	'AUG',
	'SEP',
	'OCT',
	'NOV',
	'DEC'
];

export interface MonthRun {
	/** Three-letter month badge, e.g. `AUG`. */
	label: string;
	/** 0-based index of the run's first week row within the input array. */
	startRow: number;
	/** How many consecutive week rows the run spans. */
	rows: number;
	/**
	 * `true` when EVERY day in the run falls outside `[startDate, endDate]`
	 * — only ever the semester's opening row. The calendar desaturates
	 * these so a fully greyed row reads as deliberate, not broken.
	 */
	outOfRange: boolean;
}

/**
 * Month bands for the calendar's left column: one run per month, each
 * spanning every week row that month owns. A row is owned by the month of
 * its LAST in-range weekday, so a straddle row (W6 = SEP 28 – OCT 2) goes
 * whole to the NEWER month and the older band ends on the previous row —
 * which puts each band's top edge on the row containing that month's
 * first day. Rows are date-ordered and months advance monotonically, so the
 * labels are non-decreasing and every month yields exactly ONE unbroken
 * run (a month can be skipped entirely: a semester starting Mon 31 Aug has
 * no all-August row, so AUG never gets a band).
 *
 * Falls back to the last weekday when a row has no in-range day at all
 * (the opening row of a semester that starts mid-week), marking the run
 * `outOfRange`.
 */
export function monthRuns(weeks: readonly PreviewWeek[]): MonthRun[] {
	const runs: MonthRun[] = [];
	weeks.forEach((week, row) => {
		const weekdays = week.days.filter((day) => !day.isWeekend);
		const inRange = weekdays.filter((day) => day.inRange);
		const pool = inRange.length > 0 ? inRange : weekdays;
		const last = pool[pool.length - 1];
		if (last === undefined) return;
		const label = MONTH_BADGES[Number(last.date.slice(5, 7)) - 1] ?? '';
		if (label === '') return;
		const open = runs[runs.length - 1];
		// `startRow + rows === row` keeps a band from bridging a gap in a
		// caller-supplied (non-contiguous) weeks array.
		if (open !== undefined && open.label === label && open.startRow + open.rows === row) {
			open.rows += 1;
			open.outOfRange = open.outOfRange && inRange.length === 0;
			return;
		}
		runs.push({ label, startRow: row, rows: 1, outOfRange: inRange.length === 0 });
	});
	return runs;
}

/** Exam slots of the Step 3 picker. */
export type ExamSlot = 'Exam 1' | 'Exam 2' | 'Final';

/**
 * Feedback F39: class-day fan-out per exam slot — the prototype mirror of
 * production `EXAM_SEED_WEEKDAYS` (Exam 1→2, Exam 2→2, Final Exam→3). The
 * single source the picker page reads instead of a hardcoded ternary, so
 * only Final ever fans out to 3.
 */
export const EXAM_SLOT_CLASS_DAYS: Readonly<Record<ExamSlot, 2 | 3>> = {
	'Exam 1': 2,
	'Exam 2': 2,
	Final: 3
};

/**
 * Feedback F49: chronological order gate — Exam 1 < Exam 2 < Final as a
 * full ordering. The user asked for 1↔2 explicitly; Final already sits at
 * the tail by auto-default (last class days of the window), so the same
 * rule extends to it. A slot's range must end strictly before every LATER
 * slot's range starts, and start strictly after every EARLIER slot's range
 * ends. Unset slots constrain nothing (only confirmed ranges bound).
 */
export const EXAM_SLOT_ORDER: readonly ExamSlot[] = ['Exam 1', 'Exam 2', 'Final'];

/**
 * Next unset exam slot to focus in `EXAM_SLOT_ORDER` (`Exam 1 → Exam 2 → Final`).
 * When `after` is given (e.g. right after placing an exam), prefers the first
 * unset slot strictly after `after`, wrapping around to earlier unset slots if
 * none follow. Returns `null` when every slot already has at least one date.
 */
export function nextUnsetExamSlot(
	exams: readonly { label: ExamSlot; dates: readonly string[] }[],
	after?: ExamSlot
): ExamSlot | null {
	const isSet = (slot: ExamSlot) =>
		exams.some((exam) => exam.label === slot && exam.dates.length > 0);
	const startIdx = after === undefined ? 0 : EXAM_SLOT_ORDER.indexOf(after) + 1;
	for (let offset = 0; offset < EXAM_SLOT_ORDER.length; offset++) {
		const candidate = EXAM_SLOT_ORDER[(startIdx + offset) % EXAM_SLOT_ORDER.length];
		if (candidate !== undefined && !isSet(candidate)) return candidate;
	}
	return null;
}

export interface ExamRangeBound {
	label: ExamSlot;
	first: string;
	last: string;
}

/**
 * Feedback F49: canonical order-constraint message, or null when
 * `[first, last]` for `active` satisfies the ordering against every
 * confirmed `other` range. Phrased earlier-first so both tabs name the
 * same constraint (e.g. `Exam 1 must end before Exam 2 starts`).
 */
export function examOrderViolation(
	active: ExamSlot,
	first: string,
	last: string,
	others: readonly ExamRangeBound[]
): string | null {
	const activeIndex = EXAM_SLOT_ORDER.indexOf(active);
	for (const other of others) {
		const otherIndex = EXAM_SLOT_ORDER.indexOf(other.label);
		if (otherIndex < 0 || otherIndex === activeIndex) continue;
		if (otherIndex > activeIndex) {
			if (!(last < other.first)) return `${active} must end before ${other.label} starts`;
		} else {
			if (!(first > other.last)) return `${other.label} must end before ${active} starts`;
		}
	}
	return null;
}

/** The Monday of the week containing `date` (`date` itself when Monday). */
function previousCLIL(date: string, skipSet: Set<string>): string | null {
	let cursor = addDays(date, -1);
	while (cursor >= '2026-01-01') {
		if (CLIL_CLASS_WEEKDAYS.includes(weekdayOf(cursor)) && !skipSet.has(cursor)) {
			return cursor;
		}
		cursor = addDays(cursor, -1);
	}
	return null;
}

export function mondayOfWeek(date: string): string {
	return addDays(date, -((weekdayOf(date) + 6) % 7));
}

/** `true` when `date` is a Monday. */
export function isMonday(date: string): boolean {
	return weekdayOf(date) === 1;
}

/**
 * The next Monday on or after `date` — the "or next Mon" half of the
 * spec's start-date defaults (S1: Aug 30, S2: Feb 11).
 */
export function nextMonday(date: string): string {
	const delta = (8 - weekdayOf(date)) % 7;
	return addDays(date, delta);
}

export interface SuggestedSemester {
	term: Term;
	schoolYear: string;
	reason: string;
}

/**
 * Semester suggestion from the current date (spec #215, story 8):
 * Jul–Sep → S1, Jan–Feb → S2, Mar–Jun → S2 of the current year,
 * Oct–Dec → S1 of next year. School years are `YYYY-YYYY`.
 */
export function suggestSemester(today: string): SuggestedSemester {
	const year = Number(today.slice(0, 4));
	const month = Number(today.slice(5, 7));
	if (month >= 7 && month <= 9) {
		return {
			term: 'S1',
			schoolYear: `${year}-${year + 1}`,
			reason: 'Jul–Sep: setting up this fall'
		};
	}
	if (month === 1 || month === 2) {
		return {
			term: 'S2',
			schoolYear: `${year - 1}-${year}`,
			reason: 'Jan–Feb: setting up this spring'
		};
	}
	if (month >= 3 && month <= 6) {
		return {
			term: 'S2',
			schoolYear: `${year - 1}-${year}`,
			reason: 'Mar–Jun: S2 of the current school year'
		};
	}
	return {
		term: 'S1',
		schoolYear: `${year + 1}-${year + 2}`,
		reason: 'Oct–Dec: setting up next fall'
	};
}

/**
 * Same suggestion pinned to an explicit term (for the S1/S2 toggle):
 * S1 of the school year containing this fall, S2 of the one containing
 * this spring.
 */
export function schoolYearForTerm(term: Term, today: string): string {
	const year = Number(today.slice(0, 4));
	const month = Number(today.slice(5, 7));
	if (term === 'S1') {
		const fall = month >= 7 ? year : year - 1;
		return `${fall}-${fall + 1}`;
	}
	const spring = month >= 7 ? year + 1 : year;
	return `${spring - 1}-${spring}`;
}

/** Anchor a school year halves: S1 starts in the fall, S2 in the spring. */
function fallYear(schoolYear: string): number {
	return Number(schoolYear.split('-')[0]);
}

function springYear(schoolYear: string): number {
	return Number(schoolYear.split('-')[1]);
}

/**
 * Start default (story 9, as amended by visual-validation feedback F2):
 * S1 → Aug 30 as-is; S2 → Feb 11 as-is; only a Sat/Sun anchor rolls
 * forward to next Monday. Deliberate deviation from spec story 10
 * (which snaps every pick to Monday): clicking a date picks that exact
 * date so a Friday Aug 30 start is allowed.
 */
export function defaultStartDate(term: Term, schoolYear: string): string {
	const anchor =
		term === 'S1' ? `${fallYear(schoolYear)}-08-30` : `${springYear(schoolYear)}-02-11`;
	if (isWeekend(anchor)) return nextMonday(anchor);
	return anchor;
}

/**
 * Step 1 picker rows (story 10, as amended by feedback F1): 2 weekly rows
 * for S1, 3 for S2, starting with the week containing the default start
 * date. When the anchor falls on Sat/Sun the default rolls to Monday, so
 * the anchor's week row is omitted entirely and the rows shift forward.
 * Returns the row Mondays.
 */
export function startPickerMondays(term: Term, schoolYear: string): string[] {
	const first = mondayOfWeek(defaultStartDate(term, schoolYear));
	const rows = term === 'S1' ? 2 : 3;
	return Array.from({ length: rows }, (_, i) => addDays(first, i * 7));
}

/**
 * End default (story 12): S1 → Jan 20 or the prior school day; S2 →
 * Jun 30 or the prior school day. Weekends step back; named off days
 * apply later once the holiday import lands.
 */
export function defaultEndDate(term: Term, schoolYear: string): string {
	let cursor =
		term === 'S1' ? `${springYear(schoolYear)}-01-20` : `${springYear(schoolYear)}-06-30`;
	while (isWeekend(cursor)) cursor = addDays(cursor, -1);
	return cursor;
}

/**
 * Step 2 picker rows (story 12): S1 → week of Jan 20 + next (2 rows);
 * S2 → week of Jun 30 (1 row). Returns the row Mondays.
 */
export function endPickerMondays(term: Term, schoolYear: string): string[] {
	const anchor =
		term === 'S1' ? `${springYear(schoolYear)}-01-20` : `${springYear(schoolYear)}-06-30`;
	const first = mondayOfWeek(anchor);
	return term === 'S1' ? [first, addDays(first, 7)] : [first];
}

export interface MockOffDay {
	date: string;
	name: string;
}

/**
 * Throwaway mock of the Taiwan gov holiday import (story 14). Five named
 * days pinned inside `[startDate, endDate]` so the Step 2 preview shows
 * real grey chips; the real wizard replaces this with
 * `previewGovImport` + `importGovOffDays`. Every name carries the Mock
 * prefix so screenshots can never be mistaken for real data.
 */
export function mockOffDays(
	term: Term,
	schoolYear: string,
	startDate: string,
	endDate: string
): MockOffDay[] {
	const fall = fallYear(schoolYear);
	const spring = springYear(schoolYear);
	const candidates: Array<[string, string]> =
		term === 'S1'
			? [
					[addDays(startDate, 9), 'Mock: Mid-Autumn Festival'],
					[`${fall}-10-10`, 'Mock: National Day'],
					[`${spring}-01-01`, "Mock: New Year's Day"],
					[addDays(endDate, -12), 'Mock: Peace Memorial Day'],
					[addDays(endDate, -5), 'Mock: Tomb-Sweeping Day']
				]
			: [
					[addDays(startDate, 6), 'Mock: Peace Memorial Day'],
					[addDays(startDate, 20), 'Mock: Spring Break start'],
					[`${spring}-05-01`, 'Mock: Labor Day'],
					[addDays(endDate, -16), 'Mock: Dragon Boat Festival'],
					[addDays(endDate, -2), 'Mock: Bridge Holiday']
				];
	const days: MockOffDay[] = [];
	for (const [date, name] of candidates) {
		if (date < startDate || date > endDate) continue;
		// Nudge onto a weekday so every mock day reads as a class-day skip.
		let cursor = date;
		while (isWeekend(cursor) && cursor >= startDate) cursor = addDays(cursor, -1);
		if (cursor < startDate || days.some((day) => day.date === cursor)) continue;
		days.push({ date: cursor, name });
	}
	return days.sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * N class days from `from` (inclusive), skipping weekends and `offDays`
 * — the same fan-out rule as `esl/events.create` exam ranges. A
 * weekend/off click snaps forward to the next class day first.
 */
export function collectClassDays(from: string, count: number, offDays: Set<string>): string[] {
	const days: string[] = [];
	let cursor = from;
	for (let i = 0; i < 366 && days.length < count; i++) {
		if (!isWeekend(cursor) && !offDays.has(cursor)) days.push(cursor);
		cursor = addDays(cursor, 1);
	}
	return days;
}

/**
 * CLIL class weekdays, as 0-based `Date.getDay()` values: Monday, Wednesday,
 * Friday. This is the schedule for the coming years; earlier semesters ran
 * Mon/Tue/Thu or Tue/Thu/Fri. Kept as one exported constant so widening the
 * set later is a one-line change.
 *
 * Why it matters: under this schedule the classes are never three consecutive
 * days, so three of them always spread across a week or more.
 */
export const CLIL_CLASS_WEEKDAYS: readonly number[] = [1, 3, 5];

/**
 * How many CLIL class days a quiz window spans. The teacher needs a real
 * chance to run the quiz, and three classes is that measure — not "a calendar
 * week". The two differ whenever a holiday eats a class day: the week of
 * Mon 2026-12-21 has only Mon 21 and Wed 23 before Christmas on Fri 25, so
 * the window runs on to 2026-12-28 and still delivers three classes.
 */
export const CLIL_CLASSES_PER_QUIZ = 3;

/**
 * The school week (Mon–Sun) containing `date`, as its 7 calendar days.
 * Every day of the week anchors the same window, so clicking any day of a week
 * selects that window.
 */
export function weekOf(date: string): string[] {
	const monday = mondayOfWeek(date);
	return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

/**
 * The `count` CLIL class days of a quiz window anchored on the school week
 * containing `date`, walking FORWARD and skipping days that are not school days
 * (`skipSet` = weekends, imported off days, exam days).
 *
 * Anchoring on the week's Monday is what makes every day of a week equivalent:
 * clicking Mon 21 or Thu 24 both resolve to 21, 23, 28. The window may reach
 * into the following week when a holiday removed one of this week's classes —
 * that is how it still delivers `count` classes. Returns fewer than `count`
 * when the term boundary or a block edge cuts the run short.
 */
export function clilQuizWindow(
	date: string,
	skipSet: Set<string>,
	count = CLIL_CLASSES_PER_QUIZ,
	gateEnd: string | null = null
): string[] {
	// Find 3 CLIL class days starting from the week's Monday, going forward.
	// Anchoring on the Monday is what makes every day of a week select the
	// same window.
	// If 1 or 2 of the next forward classes fall past `gateEnd` (exam/block
	// boundary), backfill that many from the previous CLIL days.
	const fwdPool: string[] = [];
	let cursor = mondayOfWeek(date);
	let i = 0;
	while (fwdPool.length < count + 2 && i < 366) {
		if (CLIL_CLASS_WEEKDAYS.includes(weekdayOf(cursor)) && !skipSet.has(cursor)) {
			fwdPool.push(cursor);
		}
		cursor = addDays(cursor, 1);
		i++;
	}

	// Default: first 3 going forward.
	const base = fwdPool.slice(0, count);
	if (base.length < count) return base;

	if (!gateEnd) return base;

	// Count how many of the 2 additional forward days are past the gate.
	// base[0] = date (must be included), base[1] = +1, base[2] = +2.
	const past1 = base[1] > gateEnd;
	const past2 = base[2] > gateEnd ? true : false;

	if (!past1 && !past2) {
		return base; // 0 past: [date, fwd1, fwd2]
	}

	if (!past1 && past2) {
		// 1 past (fwd2): backfill 1 from previous CLIL day.
		const prev = previousCLIL(date, skipSet);
		if (prev !== null && prev < base[1]) {
			return [prev, base[0], base[1]];
		}
		return base.slice(0, count);
	}

	if (past1 && past2) {
		// 2 past (fwd1, fwd2): backfill 2 from previous CLIL days.
		const prev2 = previousCLIL(date, skipSet);
		const prev1 = prev2 !== null ? previousCLIL(prev2, skipSet) : null;
		if (prev1 !== null && prev2 !== null) {
			return [prev1, prev2, base[0]];
		}
		if (prev2 !== null) {
			return [prev2, base[0]]; // only 2 available
		}
		return [base[0]];
	}

	return base.slice(0, count);
}

/**
 * A 5-school-day window for Passport Check / Workbook Check (spec story 22).
 * Skips weekends, off days, AND exam days (passed via `skipSet`).
 * Returns the window dates or fewer if the term boundary is hit.
 */
export function dueWindowDates(
	start: string,
	skipSet: Set<string>,
	endBound: string,
	count = 5
): string[] {
	const days: string[] = [];
	let cursor = start;
	for (let i = 0; i < 366 && days.length < count && cursor <= endBound; i++) {
		if (!isWeekend(cursor) && !skipSet.has(cursor)) days.push(cursor);
		cursor = addDays(cursor, 1);
	}
	return days;
}

/**
 * Collect all school days (Mon-Fri, skip weekends/holidays/exams) in the
 * week containing `date`. Used for passport/recording checks that point to
 * a full week rather than specific class days.
 */
export function schoolWeekDates(date: string, skipSet: Set<string>): string[] {
	const monday = mondayOfWeek(date);
	const dates: string[] = [];
	for (let i = 0; i < 5; i++) {
		const day = addDays(monday, i);
		if (!skipSet.has(day)) {
			dates.push(day);
		}
	}
	return dates;
}

/**
 * School days in the `weekNumber`th school week of a block. `firstWeekStart`
 * is the Monday used to count week 1; it can follow the actual `blockStart`
 * when the block begins partway through the prior exam week.
 */
export function blockDueWeekDates(
	blockStart: string,
	weekNumber: number,
	skipSet: Set<string>,
	blockEnd: string,
	firstWeekStart = mondayOfWeek(blockStart)
): string[] {
	if (!Number.isInteger(weekNumber) || weekNumber < 1 || blockStart > blockEnd) return [];
	const monday = addDays(firstWeekStart, (weekNumber - 1) * 7);
	return Array.from({ length: 5 }, (_, day) => addDays(monday, day)).filter(
		(date) => date >= blockStart && date <= blockEnd && !skipSet.has(date)
	);
}

export interface ExamBlockRange {
	start: string;
	end: string;
}

/**
 * The three exam-anchored block windows, shared by the setup screen's
 * hand-placed quiz fit rule and the derived even-quiz windows: a block runs
 * from the semester start (or the day after the previous exam's last day)
 * to the day before its own exam starts. Null until all three exams exist —
 * the block structure waits for them.
 */
export function examBlockRanges(
	startDate: string,
	exams: readonly { label: ExamSlot; dates: readonly string[] }[]
): { block1: ExamBlockRange; block2: ExamBlockRange; block3: ExamBlockRange } | null {
	const bounds = (label: ExamSlot) => {
		const dates = [...(exams.find((exam) => exam.label === label)?.dates ?? [])].sort();
		const first = dates[0];
		const last = dates[dates.length - 1];
		return first === undefined || last === undefined ? null : { first, last };
	};
	const exam1 = bounds('Exam 1');
	const exam2 = bounds('Exam 2');
	const final = bounds('Final');
	if (exam1 === null || exam2 === null || final === null) return null;
	return {
		block1: { start: startDate, end: addDays(exam1.first, -1) },
		block2: { start: addDays(exam1.last, 1), end: addDays(exam2.first, -1) },
		block3: { start: addDays(exam2.last, 1), end: addDays(final.first, -1) }
	};
}

/**
 * Passport (week 3) and recording homework (week 4) defaults for the three
 * exam-anchored blocks. Blocks 2 and 3 begin the day after the prior exam;
 * their due-week count starts with the following full school week, matching
 * the school-event calendar convention.
 */
export function blockDueDateDefaults(
	startDate: string,
	exams: readonly { label: ExamSlot; dates: readonly string[] }[],
	offDays: readonly string[]
): { passport: string[]; recording: string[] }[] {
	const examEnd = (label: ExamSlot) => {
		const dates = exams.find((exam) => exam.label === label)?.dates ?? [];
		const sortedDates = [...dates].sort();
		return sortedDates[sortedDates.length - 1] ?? null;
	};
	const exam1End = examEnd('Exam 1');
	const exam2End = examEnd('Exam 2');
	const finalEnd = examEnd('Final');
	if (exam1End === null || exam2End === null || finalEnd === null) return [];

	const blocks = [
		{ start: startDate, end: exam1End, firstWeekStart: mondayOfWeek(startDate) },
		{
			start: addDays(exam1End, 1),
			end: exam2End,
			firstWeekStart: addDays(mondayOfWeek(exam1End), 7)
		},
		{
			start: addDays(exam2End, 1),
			end: finalEnd,
			firstWeekStart: addDays(mondayOfWeek(exam2End), 7)
		}
	];
	const unavailable = new Set([...offDays, ...exams.flatMap((exam) => exam.dates)]);
	return blocks.map(({ start, end, firstWeekStart }) => ({
		passport: blockDueWeekDates(start, 3, unavailable, end, firstWeekStart),
		recording: blockDueWeekDates(start, 4, unavailable, end, firstWeekStart)
	}));
}

/**
 * Feedback F45: N class days on/before `before` (inclusive), walking
 * backward and skipping weekends and `offDays`, never going below
 * `startBound`. Returns ascending (earliest first) so the range reads
 * like the forward fan-out. Shares arithmetic with `collectClassDays`
 * (same skip rule, opposite direction). Used for the Final auto-default:
 * the last 3 class days of the term window. May return fewer than
 * `count` when the window is too short — the caller sets whatever fits.
 */
export function collectClassDaysBackward(
	before: string,
	count: number,
	offDays: Set<string>,
	startBound: string
): string[] {
	const days: string[] = [];
	let cursor = before;
	for (let i = 0; i < 366 && days.length < count && cursor >= startBound; i++) {
		if (!isWeekend(cursor) && !offDays.has(cursor)) days.unshift(cursor);
		cursor = addDays(cursor, -1);
	}
	return days;
}

export interface PreviewExam {
	label: string;
	dates: string[];
}

export interface PreviewDay {
	date: string;
	weekday: string;
	inRange: boolean;
	isWeekend: boolean;
	offName: string | null;
	examLabel: string | null;
}

export interface PreviewWeek {
	weekIndex: number;
	monday: string;
	days: PreviewDay[];
}

/**
 * Semester week rows for the calendar preview: 7-day rows from the Monday
 * of `startDate`, 1-based school-week numbers, days outside
 * `[startDate, endDate]` flagged out-of-range. Exam labels win over off
 * names on the rare overlap.
 */
export function buildPreviewWeeks(
	startDate: string,
	endDate: string,
	offDays: readonly MockOffDay[],
	exams: readonly PreviewExam[]
): PreviewWeek[] {
	const offByDate = new Map(offDays.map((day) => [day.date, day.name]));
	const examByDate = new Map<string, string>();
	for (const exam of exams) {
		for (const date of exam.dates) examByDate.set(date, exam.label);
	}
	const firstMonday = mondayOfWeek(startDate);
	const weeks: PreviewWeek[] = [];
	let monday = firstMonday;
	let weekIndex = 1;
	while (monday <= endDate && weekIndex <= 60) {
		const days: PreviewDay[] = [];
		for (let i = 0; i < 7; i++) {
			const date = addDays(monday, i);
			days.push({
				date,
				weekday: weekdayLabel(date),
				inRange: date >= startDate && date <= endDate,
				isWeekend: isWeekend(date),
				offName: offByDate.get(date) ?? null,
				examLabel: examByDate.get(date) ?? null
			});
		}
		weeks.push({ weekIndex, monday, days });
		monday = addDays(monday, 7);
		weekIndex++;
	}
	return weeks;
}
