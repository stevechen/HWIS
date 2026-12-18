/**
 * ESL semester terms, event/reminder taxonomy, targets, validation,
 * exam/mock expansion, and graduation/semester-end helpers.
 */

import { isCommunicationLessonClassType, type EslClassType } from './esl_cohorts';
import {
	isValidEslDate,
	isWeekendEslDate,
	mondayOfWeekContaining,
	nextEslDate,
	previousEslDate,
	shiftEslDate,
	weekdayOfDate
} from './esl_dates';
import { ESL_PERIOD_NUMBERS, isEslPeriod } from './esl_timetable';

/**
 * The ESL semester terms: S1 then S2 of a school year.
 *
 * S2 setup conventionally follows S1's end, but nothing gates it — early
 * setup works without waiting for S1 to close. Only duplicate `(year, term)`
 * refuses.
 */
export const ESL_SEMESTER_TERMS = ['S1', 'S2'] as const;
export type EslSemesterTerm = (typeof ESL_SEMESTER_TERMS)[number];

/** Whether a string names one of the two semester terms. */
export function isEslSemesterTerm(term: string): term is EslSemesterTerm {
	return (ESL_SEMESTER_TERMS as readonly string[]).includes(term);
}

/**
 * The six typed school events an admin can place on a semester (#216).
 *
 * `no_school` means absent (school closed, the day is gone); `no_class`
 * means present but free (assembly, Sport's Day — meetings keep their rows,
 * greyed). `partial` is a late start / early end — the periods that still
 * meet are its `classPeriods`, everything else is out-of-window. `exam`
 * anchors term boundaries and the derived semester end. `reminder` is the
 * only ranged type (reminder windows collapsing to the latest eligible
 * class day in the views), qualified by `reminderKind`. `g9_mock` is a
 * G9-only mock exam marker (two consecutive single dates, like an exam but
 * anchoring nothing).
 *
 * The first day of school is a `partial` rather than a type of its own: P1–P2
 * are out-of-window and teaching starts at P3, which is exactly what
 * `classPeriods: [3…8]` expresses (#293).
 */
export const ESL_EVENT_TYPES = [
	'reminder',
	'no_school',
	'no_class',
	'partial',
	'exam',
	'g9_mock'
] as const;
export type EslEventType = (typeof ESL_EVENT_TYPES)[number];

/** Whether a string names one of the seven event types. */
export function isEslEventType(type: string): type is EslEventType {
	return (ESL_EVENT_TYPES as readonly string[]).includes(type);
}

/**
 * The six reminder kinds (#216): what a `reminder` row is reminding about.
 * Quiz/task kinds take a free-text title; passport/recording/checks take
 * their locked title from `ESL_REMINDER_TITLES`.
 */
export const ESL_REMINDER_KINDS = [
	'quiz',
	'passport',
	'recording',
	'task',
	'passport_check',
	'workbook_check'
] as const;
export type EslReminderKind = (typeof ESL_REMINDER_KINDS)[number];

/** Whether a string names one of the six reminder kinds. */
export function isEslReminderKind(kind: string): kind is EslReminderKind {
	return (ESL_REMINDER_KINDS as readonly string[]).includes(kind);
}

/**
 * The locked chip/banner title per fixed event type (#210, #216). `reminder`
 * rows take their title per kind (see `ESL_REMINDER_TITLES`): `quiz` and
 * `task` kinds take a free-text title (required, always the banner — quiz
 * drafts default to `Unit N Quiz Due` via `quizTitle`); `exam` takes one of
 * `ESL_EXAM_TITLES`. Titles are explicit and never derived from notes.
 *
 * A `partial` row takes one of `ESL_PARTIAL_TITLES`: the ordinary `No class`
 * chip, or the first-day marker `Start at P3` (#293).
 */
export const ESL_EVENT_TITLES = {
	no_school: 'Off',
	no_class: 'No class',
	partial: 'No class',
	g9_mock: 'G9 Mock Exam'
} as const;

/** The first day of school: teaching starts at P3, so P1–P2 are out-of-window. */
export const ESL_START_SCHOOL_TITLE = 'Start at P3';

/** The periods a first-day `partial` still teaches (#293). */
export const ESL_START_SCHOOL_CLASS_PERIODS = [3, 4, 5, 6, 7, 8] as const;

/**
 * The titles a `partial` row may carry. Two, not one: the ordinary partial day
 * shows `No class`, while the semester's first day keeps its locked
 * `Start at P3` label so the views read the same before and after the two
 * mechanisms were folded into one (#293).
 */
export const ESL_PARTIAL_TITLES: readonly string[] = [
	ESL_EVENT_TITLES.partial,
	ESL_START_SCHOOL_TITLE
];

/**
 * The banner title per reminder kind (#216). `quiz`/`task` entries are the
 * fallback a migration stamps when the legacy title is blank — live writes
 * for those kinds keep their free-text title instead.
 */
export const ESL_REMINDER_TITLES: Record<EslReminderKind, string> = {
	quiz: 'Quiz',
	passport: 'Passport due',
	recording: 'Recording due',
	task: 'Task',
	passport_check: 'Passport check',
	workbook_check: 'Workbook check'
};

/**
 * The note strings the edit flow locks onto single-day rows. `wizard-save`
 * writes them, `wizard-load` reads them back, and the reconcile treats them
 * as wizard-owned — single-sourced so the three can never drift.
 */
export const ESL_LOCKED_NOTES = {
	anniversary: 'Anniversary',
	anniversaryMakeup: 'Anniversary makeup',
	sportsDay: 'Sports Day',
	graduation: 'Graduation',
	bbq: 'BBQ from 12:00',
	g8FieldTrip: 'G8 Field Trip'
} as const;

/** The three locked exam titles — the exam dropdown options. */
export const ESL_EXAM_TITLES = ['Exam 1', 'Exam 2', 'Final Exam'] as const;

/**
 * The human label per event type, as the EventForm type dropdown reads.
 * Single-sourced here so the form's option list can never drift from the
 * canonical `ESL_EVENT_TYPES` union it iterates.
 */
export const ESL_EVENT_TYPE_LABELS: Record<EslEventType, string> = {
	reminder: 'Reminder',
	no_school: 'No school',
	no_class: 'No class',
	partial: 'Partial day',
	exam: 'Exam',
	g9_mock: 'G9 mock'
};

/**
 * Which classes an event reaches: everyone, junior/senior division, one lesson,
 * or one grade.
 *
 * Single-select, defaulting to `all`. `Junior` reaches every junior-high class
 * (G7–G9: CLIL, Comm, and G9); `H1` reaches the senior-high (grade 10) classes.
 * `G7`/`G8` reach every class of that grade (both its CLIL and its Comm class).
 * `CLIL`/`Comm` name the *lessons*: `Comm` reaches a G7/G8 cohort's `Comm`
 * class and a G9 cohort's single class, both being communication lessons
 * (ADR-0030).
 */
export const ESL_EVENT_TARGETS = ['all', 'Junior', 'H1', 'CLIL', 'Comm', 'G7', 'G8', 'G9'] as const;
export type EslEventTarget = (typeof ESL_EVENT_TARGETS)[number];

/** Human-readable target labels for dropdowns and validation errors. */
export function eslTargetLabel(target: EslEventTarget): string {
	switch (target) {
		case 'all':
			return 'All grades';
		case 'Junior':
			return 'Junior (G7–G9)';
		case 'H1':
			return 'Senior (G10)';
		case 'CLIL':
			return 'CLIL';
		case 'Comm':
			return 'Comm (G7–G9)';
		case 'G7':
			return 'Grade 7';
		case 'G8':
			return 'Grade 8';
		case 'G9':
			return 'Grade 9';
	}
}

/** Compact target labels for calendar chips and badges. */
export function eslTargetShortLabel(target: EslEventTarget): string {
	switch (target) {
		case 'all':
			return 'All';
		case 'Junior':
			return 'Junior';
		case 'H1':
			return 'Senior';
		default:
			return target;
	}
}

/**
 * Canonical `(classType, cohortGrade)` buckets covering every class the ESL
 * program runs (ADR-0023). Used by `eslTargetsOverlap` so target overlap is
 * derived directly from `eventReachesClass` and can never drift from it.
 */
const ESL_CANONICAL_CLASS_SLOTS: readonly { type: EslClassType; grade: number }[] = [
	{ type: 'CLIL', grade: 7 },
	{ type: 'Comm', grade: 7 },
	{ type: 'CLIL', grade: 8 },
	{ type: 'Comm', grade: 8 },
	{ type: 'G9', grade: 9 },
	{ type: 'H10A', grade: 10 }
];

/** Whether two event targets reach at least one ESL class in common. */
export function eslTargetsOverlap(a: EslEventTarget, b: EslEventTarget): boolean {
	if (a === b || a === 'all' || b === 'all') return true;
	return ESL_CANONICAL_CLASS_SLOTS.some(
		(slot) =>
			eventReachesClass(a, slot.type, slot.grade) && eventReachesClass(b, slot.type, slot.grade)
	);
}

/**
 * Convert stored `classPeriods` (periods that still meet) to off/no-class
 * periods. Returns `[]` for an unset draft (`classPeriods` empty).
 */
export function offPeriodsFromClassPeriods(classPeriods: readonly number[]): number[] {
	if (classPeriods.length === 0) return [];
	return ESL_PERIOD_NUMBERS.filter((p) => !classPeriods.includes(p));
}

/**
 * Convert picked off/no-class periods to stored `classPeriods` (periods that
 * still meet). Returns `[]` when unset (0) or invalid full-day (8).
 */
export function classPeriodsFromOffPeriods(offPeriods: readonly number[]): number[] {
	const unique = ESL_PERIOD_NUMBERS.filter((p) => offPeriods.includes(p));
	if (unique.length === 0 || unique.length >= ESL_PERIOD_NUMBERS.length) return [];
	return ESL_PERIOD_NUMBERS.filter((p) => !unique.includes(p));
}

/** The default day 1 / day 2 surviving class periods of a G9 mock. */
export const ESL_G9_MOCK_DEFAULT_CLASS_PERIODS: readonly [readonly number[], readonly number[]] = [
	[8],
	[5, 6, 7, 8]
];

/** Fresh mutable copy of the default G9 mock day 1 / day 2 class periods. */
export function g9MockDefaultClassPeriods(): [number[], number[]] {
	return [[...ESL_G9_MOCK_DEFAULT_CLASS_PERIODS[0]], [...ESL_G9_MOCK_DEFAULT_CLASS_PERIODS[1]]];
}

/**
 * The periods a G9 mock day does not teach: absent/empty `classPeriods` means
 * all eight periods are mocked, otherwise everything outside `classPeriods`.
 */
export function g9MockOffPeriods(classPeriods: readonly number[] | undefined): number[] {
	if (!classPeriods || classPeriods.length === 0) return [...ESL_PERIOD_NUMBERS];
	return ESL_PERIOD_NUMBERS.filter((p) => !classPeriods.includes(p));
}

/**
 * Convert picked mocked periods to the stored surviving `classPeriods`.
 * Returns `null` when nothing valid was picked (draft).
 */
export function classPeriodsFromMockPeriods(mockPeriods: readonly number[]): number[] | null {
	const unique = ESL_PERIOD_NUMBERS.filter((p) => mockPeriods.includes(p));
	if (unique.length === 0) return null;
	return ESL_PERIOD_NUMBERS.filter((p) => !unique.includes(p));
}

function formatPeriodRuns(periods: readonly number[], repeatPrefix: boolean): string {
	const sorted = ESL_PERIOD_NUMBERS.filter((p) => periods.includes(p));
	if (sorted.length === 0) return '';
	const formatSpan = (start: number, end: number) => {
		if (start === end) return `P${start}`;
		return repeatPrefix ? `P${start}–P${end}` : `P${start}–${end}`;
	};
	const parts: string[] = [];
	let start = sorted[0];
	let end = sorted[0];
	for (let i = 1; i < sorted.length; i += 1) {
		const p = sorted[i];
		if (p === end + 1) {
			end = p;
		} else {
			parts.push(formatSpan(start, end));
			start = p;
			end = p;
		}
	}
	parts.push(formatSpan(start, end));
	return parts.join(', ');
}

/**
 * Format a set of period numbers compactly with en-dash ranges, omitting the
 * second `P`: `[1, 2, 3]` → `P1–3`, `[1, 5, 6, 7, 8]` → `P1, P5–8`.
 */
export function formatCompactPeriodRanges(periods: readonly number[]): string {
	return formatPeriodRuns(periods, false);
}

/** Compact bar label for a G9 mock's two days, e.g. `P1–7 / P1–4`. */
export function formatMockBarPeriods(
	dayClassPeriods?: readonly [readonly number[], readonly number[]]
): string {
	const off1 = g9MockOffPeriods(dayClassPeriods?.[0]);
	const off2 = g9MockOffPeriods(dayClassPeriods?.[1]);
	if (off1.length === ESL_PERIOD_NUMBERS.length && off2.length === ESL_PERIOD_NUMBERS.length) {
		return 'All day';
	}
	const fmt = (off: readonly number[]) =>
		off.length === ESL_PERIOD_NUMBERS.length ? 'All' : formatCompactPeriodRanges(off);
	return `${fmt(off1)} / ${fmt(off2)}`;
}

/** Tooltip label naming each G9 mock day's off periods. */
export function formatMockTooltipPeriods(
	dayClassPeriods?: readonly [readonly number[], readonly number[]]
): string {
	const fmt = (classPeriods: readonly number[] | undefined) => {
		const off = g9MockOffPeriods(classPeriods);
		return off.length === ESL_PERIOD_NUMBERS.length ? 'All day' : formatPeriodRanges(off);
	};
	return `Day 1: ${fmt(dayClassPeriods?.[0])} · Day 2: ${fmt(dayClassPeriods?.[1])}`;
}

/**
 * Format a set of period numbers compactly with en-dash ranges, e.g.
 * `[1, 2, 3]` → `P1–P3`, `[1, 5, 6, 7, 8]` → `P1, P5–P8`.
 */
export function formatPeriodRanges(periods: readonly number[]): string {
	return formatPeriodRuns(periods, true);
}

/** Whether a string names one of the seven event targets. */
export function isEslEventTarget(target: string): target is EslEventTarget {
	return (ESL_EVENT_TARGETS as readonly string[]).includes(target);
}

/**
 * The target each event type is locked to (#212, #216), or null when the admin
 * picks from the full dropdown (Start of School, Partial, Reminder with
 * kind=task).
 *
 * Reminder kinds lock per kind (see `ESL_LOCKED_REMINDER_TARGETS`): quizzes
 * are CLIL-only, passport/recording/passport checks target the communication
 * lessons except workbook checks (CLIL), tasks open; exams and no-school days
 * reach everyone, so the form locks them to All rather than offering a choice
 * that would be refused. No-class days stay open: Graduation is Grade 9 only
 * (#229), while every other no-class day defaults to All.
 */
export const ESL_LOCKED_EVENT_TARGETS: Record<EslEventType, EslEventTarget | null> = {
	reminder: null,
	no_school: 'all',
	no_class: null,
	partial: null,
	exam: 'all',
	g9_mock: 'G9'
};

/**
 * The target each reminder kind is locked to (#216), or null when open.
 *
 * Passport, recording and passport checks share one target because they are
 * one cycle aimed at the communication lessons (see
 * `isCommunicationLessonClassType`) — `Comm` names them, and a G9 cohort's
 * single class is one of them (ADR-0030).
 */
export const ESL_LOCKED_REMINDER_TARGETS: Record<EslReminderKind, EslEventTarget | null> = {
	quiz: 'CLIL',
	passport: 'Comm',
	recording: 'Comm',
	task: null,
	passport_check: 'Comm',
	workbook_check: 'CLIL'
};

/** The target a type is locked to, or null when the admin picks (Start/No-class/Partial/Task-kind reminder). */
export function lockedTargetForEventType(type: EslEventType): EslEventTarget | null {
	return ESL_LOCKED_EVENT_TARGETS[type];
}

/** The target a reminder kind is locked to, or null when the admin picks (task). */
export function lockedTargetForReminderKind(kind: EslReminderKind): EslEventTarget | null {
	return ESL_LOCKED_REMINDER_TARGETS[kind];
}

/**
 * The target a fresh draft of a type carries: the locked value, or All for
 * the dropdown types. The seed reads this for due windows without an
 * explicit target, and the form snaps to it on type switch.
 */
export function defaultTargetForEventType(
	type: EslEventType,
	reminderKind?: EslReminderKind
): EslEventTarget {
	if (type === 'reminder' && reminderKind !== undefined) {
		return lockedTargetForReminderKind(reminderKind) ?? 'all';
	}
	return lockedTargetForEventType(type) ?? 'all';
}

/** The ranged reminder type: the only type that may carry an inclusive endDate. */
export const ESL_RANGED_EVENT_TYPES: readonly EslEventType[] = ['reminder'];

/** Whether an event type takes an inclusive endDate range. */
export function isRangedEventType(type: EslEventType): boolean {
	return (ESL_RANGED_EVENT_TYPES as readonly EslEventType[]).includes(type);
}

/**
 * Banner-only types hide the note field entirely (#211, #216): Exam, G9 Mock,
 * and reminders except kind=task (which takes an optional note). The backend
 * ignores any note written for them, so the form drops a stale note on type
 * switch and omits it from submit.
 */
export const ESL_NOTE_HIDDEN_EVENT_TYPES: readonly EslEventType[] = ['exam', 'g9_mock', 'reminder'];

/** Whether an event type hides the note field (task-kind reminders show it). */
export function isNoteHiddenForEventType(
	type: EslEventType,
	reminderKind?: EslReminderKind
): boolean {
	if (type === 'reminder') return reminderKind !== 'task';
	return (ESL_NOTE_HIDDEN_EVENT_TYPES as readonly EslEventType[]).includes(type);
}

/**
 * Note-required types (#211): No school (`Off`), No class, Partial. Every
 * other visible-note type (`task`) takes an optional note.
 */
export const ESL_NOTE_REQUIRED_EVENT_TYPES: readonly EslEventType[] = [
	'no_school',
	'no_class',
	'partial'
];

/** Whether an event type shows the note field as required. */
export function isNoteRequiredForEventType(type: EslEventType): boolean {
	return (ESL_NOTE_REQUIRED_EVENT_TYPES as readonly EslEventType[]).includes(type);
}

/**
 * Why an event write cannot be saved, phrased for the admin fixing it. The
 * mutation throws the sentence directly; this shape exists so the pure rule
 * stays testable without a database while the mutation stays a thin applier.
 */
export type EslEventValidationError =
	| { kind: 'badDate'; date: string }
	| { kind: 'badEndDate'; endDate: string }
	| { kind: 'rangeNotAllowed'; type: EslEventType }
	| { kind: 'rangeOrder'; date: string; endDate: string }
	| { kind: 'badPeriod'; period: number }
	| { kind: 'periodsNotAllowed'; type: EslEventType }
	| { kind: 'badPeriodCount'; count: number; type?: EslEventType }
	| { kind: 'emptyTitle'; type: EslEventType; reminderKind?: EslReminderKind }
	| { kind: 'lockedTitle'; type: EslEventType; expected: readonly string[] }
	| {
			kind: 'badTarget';
			type: EslEventType;
			expected: EslEventTarget;
			reminderKind?: EslReminderKind;
	  }
	| { kind: 'missingReminderKind'; type: EslEventType }
	| { kind: 'badReminderKind'; value: string }
	| { kind: 'kindNotAllowed'; type: EslEventType }
	| { kind: 'bannerNotAllowed'; type: EslEventType };

/** Check an event's title: free text (required) on quiz/task-kind reminders, locked elsewhere. */
export function assertValidEslTitle(
	type: EslEventType,
	title: string,
	reminderKind?: EslReminderKind
): EslEventValidationError | null {
	if (type === 'reminder') {
		if (reminderKind === undefined) return { kind: 'missingReminderKind', type };
		if (reminderKind === 'quiz' || reminderKind === 'task') {
			return title.trim() === '' ? { kind: 'emptyTitle', type, reminderKind } : null;
		}
		const expected: readonly string[] = [ESL_REMINDER_TITLES[reminderKind]];
		return expected.includes(title) ? null : { kind: 'lockedTitle', type, expected };
	}
	const expected: readonly string[] =
		type === 'exam'
			? ESL_EXAM_TITLES
			: type === 'partial'
				? ESL_PARTIAL_TITLES
				: [ESL_EVENT_TITLES[type]];
	return expected.includes(title) ? null : { kind: 'lockedTitle', type, expected };
}
/** Check an event's target against its type's (and reminder kind's) gate, or null when sound. */
export function assertValidEslTarget(
	type: EslEventType,
	target: EslEventTarget,
	reminderKind?: EslReminderKind
): EslEventValidationError | null {
	if (type === 'reminder') {
		if (reminderKind === undefined) return { kind: 'missingReminderKind', type };
		const locked = lockedTargetForReminderKind(reminderKind);
		if (locked === null) return null;
		return target === locked ? null : { kind: 'badTarget', type, expected: locked, reminderKind };
	}
	const locked = lockedTargetForEventType(type);
	if (locked === null) return null;
	return target === locked ? null : { kind: 'badTarget', type, expected: locked };
}
/** Check an event's own fields, or null when they are sound. */
export function assertValidEslEvent(input: {
	type: EslEventType;
	date: string;
	endDate?: string;
	classPeriods?: number[];
	reminderKind?: string;
	isBanner?: boolean;
}): EslEventValidationError | null {
	if (!isValidEslDate(input.date)) return { kind: 'badDate', date: input.date };

	if (input.type === 'reminder') {
		if (input.reminderKind === undefined) return { kind: 'missingReminderKind', type: input.type };
		if (!isEslReminderKind(input.reminderKind))
			return { kind: 'badReminderKind', value: input.reminderKind };
	} else {
		if (input.reminderKind !== undefined) return { kind: 'kindNotAllowed', type: input.type };
		if (input.isBanner !== undefined) return { kind: 'bannerNotAllowed', type: input.type };
	}

	if (input.endDate !== undefined) {
		if (!isRangedEventType(input.type)) {
			return { kind: 'rangeNotAllowed', type: input.type };
		}
		if (!isValidEslDate(input.endDate)) return { kind: 'badEndDate', endDate: input.endDate };
		if (input.endDate < input.date) {
			return { kind: 'rangeOrder', date: input.date, endDate: input.endDate };
		}
	}

	const bounds = input.classPeriods ?? [];
	if (bounds.length > 0) {
		if (input.type !== 'partial' && input.type !== 'g9_mock') {
			return { kind: 'periodsNotAllowed', type: input.type };
		}
		for (const period of bounds) {
			if (!isEslPeriod(period)) {
				return { kind: 'badPeriod', period };
			}
		}
	}
	// A partial day covers between 1 and 7 periods: 0 is a no-class day and
	// all 8 is a normal teaching day, neither of which is a partial.
	if (input.type === 'partial' && input.classPeriods !== undefined) {
		if (input.classPeriods.length < 1 || input.classPeriods.length > 7) {
			return { kind: 'badPeriodCount', count: input.classPeriods.length };
		}
	}
	// A G9 mock must cover at least one period: all 8 surviving teaching
	// periods leaves no mocked period at all.
	if (input.type === 'g9_mock' && input.classPeriods !== undefined) {
		if (new Set(input.classPeriods).size >= ESL_PERIOD_NUMBERS.length) {
			return { kind: 'badPeriodCount', count: input.classPeriods.length, type: 'g9_mock' };
		}
	}

	return null;
}

/** An event validation error as the sentence an admin reads when a save is refused. */
export function describeEslEventError(error: EslEventValidationError): string {
	switch (error.kind) {
		case 'badDate':
			return `${error.date} is not a valid date. Use YYYY-MM-DD.`;
		case 'badEndDate':
			return `${error.endDate} is not a valid date. Use YYYY-MM-DD.`;
		case 'rangeNotAllowed':
			return `Only reminders take a date range.`;
		case 'rangeOrder':
			return `The range end ${error.endDate} is before its start ${error.date}.`;
		case 'badPeriod':
			return `Period ${error.period} is not one of the school's periods (P1-P${ESL_PERIOD_NUMBERS.length}).`;
		case 'badPeriodCount':
			return error.type === 'g9_mock'
				? 'A G9 mock day must cover at least 1 period.'
				: `A partial day picks between 1 and 7 periods (got ${error.count}).`;
		case 'periodsNotAllowed':
			return `Only partial days and G9 mocks pick periods — ${error.type} always covers the whole day.`;
		case 'emptyTitle':
			return error.reminderKind === 'quiz'
				? 'A quiz needs its own title — the banner always shows it (e.g. Unit 1 Quiz Due).'
				: 'A reminder of this kind needs its own title — the banner always shows it.';
		case 'lockedTitle':
			return (
				'That type always shows ' +
				error.expected.map((title) => `"${title}"`).join(' or ') +
				' — put the details in the note instead.'
			);
		case 'badTarget':
			return `${error.reminderKind ?? error.type} events always target ${error.expected === 'all' ? 'All' : error.expected}.`;
		case 'missingReminderKind':
			return `A reminder needs its kind — quiz, passport, recording, task, passport_check, or workbook_check.`;
		case 'badReminderKind':
			return `${error.value} is not a reminder kind. Use quiz, passport, recording, task, passport_check, or workbook_check.`;
		case 'kindNotAllowed':
			return `Only reminders take a reminder kind.`;
		case 'bannerNotAllowed':
			return `Only reminders take a banner flag.`;
	}
}

/**
 * Validate title, target, and fields for an ESL event write in one pass,
 * throwing the admin-facing sentence on failure and returning the trimmed
 * title + defaulted target.
 */
export function validateEslEventWrite(input: {
	type: EslEventType;
	title: string;
	target?: EslEventTarget;
	date: string;
	endDate?: string;
	classPeriods?: readonly number[];
	reminderKind?: EslReminderKind;
	isBanner?: boolean;
}): { title: string; target: EslEventTarget } {
	const title = input.title.trim();
	const titleError = assertValidEslTitle(input.type, title, input.reminderKind);
	if (titleError !== null) throw new Error(describeEslEventError(titleError));

	const target = input.target ?? defaultTargetForEventType(input.type, input.reminderKind);
	const targetError = assertValidEslTarget(input.type, target, input.reminderKind);
	if (targetError !== null) throw new Error(describeEslEventError(targetError));

	const fieldError = assertValidEslEvent({
		type: input.type,
		date: input.date,
		...(input.endDate === undefined ? {} : { endDate: input.endDate }),
		...(input.classPeriods === undefined ? {} : { classPeriods: [...input.classPeriods] }),
		...(input.reminderKind === undefined ? {} : { reminderKind: input.reminderKind }),
		...(input.isBanner === undefined ? {} : { isBanner: input.isBanner })
	});
	if (fieldError !== null) throw new Error(describeEslEventError(fieldError));

	return { title, target };
}

/** Minimal event shape required for exclusivity and partial-overlap checks. */
export type EslExclusivityEvent = {
	type: EslEventType;
	title: string;
	target?: EslEventTarget;
	date: string;
	endDate?: string;
};

/** Inclusive calendar dates occupied by an event (`date`..`endDate`, or `[date]`). */
export function occupiedEslEventDates(event: { date: string; endDate?: string }): string[] {
	if (event.endDate === undefined || event.endDate <= event.date) return [event.date];
	const dates: string[] = [];
	for (let cursor = event.date; cursor <= event.endDate; cursor = nextEslDate(cursor)) {
		dates.push(cursor);
	}
	return dates;
}

function isExclusiveEventType(type: EslEventType): boolean {
	return type === 'no_school' || type === 'exam';
}

function exclusivityMessage(date: string, occupant: EslExclusivityEvent): string {
	const cause =
		occupant.type === 'no_school'
			? `a no-school day (${occupant.title})`
			: occupant.type === 'exam'
				? `an exam (${occupant.title})`
				: occupant.title;
	return `${date} already holds ${cause}. No-school and exam days are exclusive — move one of them first.`;
}

function partialOverlapMessage(
	date: string,
	existingTarget: EslEventTarget,
	incomingTarget: EslEventTarget
): string {
	if (existingTarget === incomingTarget) {
		return `${date} already has a partial day for ${eslTargetLabel(existingTarget)}. Only one partial per target per date.`;
	}
	return `${date} already has a partial day for ${eslTargetLabel(existingTarget)}, which overlaps with ${eslTargetLabel(incomingTarget)}. Partial days on the same date cannot overlap classes.`;
}

function eventEndDate(event: EslExclusivityEvent): string {
	return event.endDate && event.endDate > event.date ? event.endDate : event.date;
}

/**
 * Pure exclusivity + disjoint-partials-per-date check for inserting or updating
 * `candidate` against `existing` rows of the same semester.
 *
 * Rules:
 * - Multiple `partial` events may share a date only when their targets are
 *   disjoint (reach no ESL class in common — e.g. `Junior` + `H1`, or
 *   `G7` + `G8` + `H1`). Overlapping targets on the same date are refused.
 * - `exam` may not share a date with any event or fall anywhere inside/at the
 *   endpoints of a ranged event.
 * - `no_school` may not share a start date with any existing event, but may
 *   land inside or at the end of an existing ranged reminder (off-wins
 *   collapse: a typhoon/holiday collapses the due to an earlier class day).
 * - Planning a new/edited non-exclusive event (`reminder`, `no_class`, etc.)
 *   refuses endpoints on `no_school`/`exam` and any interior date on `exam`.
 */
export function findEventExclusivityError(
	candidate: EslExclusivityEvent,
	existing: readonly EslExclusivityEvent[]
): string | null {
	const candidateEnd = eventEndDate(candidate);
	for (const other of existing) {
		if (candidate.type === 'partial' && other.type === 'partial' && candidate.date === other.date) {
			const candidateTarget = candidate.target ?? 'all';
			const otherTarget = other.target ?? 'all';
			if (eslTargetsOverlap(candidateTarget, otherTarget)) {
				return partialOverlapMessage(candidate.date, otherTarget, candidateTarget);
			}
			continue;
		}
		if (candidate.type === 'exam') {
			const otherEnd = eventEndDate(other);
			if (candidate.date >= other.date && candidate.date <= otherEnd) {
				return exclusivityMessage(candidate.date, other);
			}
			continue;
		}
		if (candidate.type === 'no_school') {
			if (other.date === candidate.date) {
				return exclusivityMessage(candidate.date, other);
			}
			continue;
		}
		if (other.type === 'exam') {
			if (other.date >= candidate.date && other.date <= candidateEnd) {
				return exclusivityMessage(other.date, other);
			}
		} else if (other.type === 'no_school') {
			if (other.date === candidate.date || other.date === candidateEnd) {
				return exclusivityMessage(other.date, other);
			}
		}
	}
	return null;
}

/**
 * Validate exclusivity and disjoint-partials-per-date across an entire merged
 * set of semester events (used by atomic wizard saves and reconciles).
 */
export function assertEventSetExclusivity(rows: readonly EslExclusivityEvent[]): void {
	for (let i = 0; i < rows.length; i += 1) {
		const row = rows[i];
		for (let j = i + 1; j < rows.length; j += 1) {
			const other = rows[j];
			if (row.type === 'partial' && other.type === 'partial' && row.date === other.date) {
				const rowTarget = row.target ?? 'all';
				const otherTarget = other.target ?? 'all';
				if (eslTargetsOverlap(rowTarget, otherTarget)) {
					throw new Error(partialOverlapMessage(row.date, rowTarget, otherTarget));
				}
				continue;
			}
			if (row.date === other.date) {
				if (isExclusiveEventType(row.type)) {
					throw new Error(exclusivityMessage(row.date, row));
				}
				if (isExclusiveEventType(other.type)) {
					throw new Error(exclusivityMessage(other.date, other));
				}
			}
			// Exams may never fall anywhere inside or at the end of a ranged event.
			if (row.type === 'exam') {
				const otherEnd = eventEndDate(other);
				if (row.date >= other.date && row.date <= otherEnd) {
					throw new Error(exclusivityMessage(row.date, row));
				}
			}
			if (other.type === 'exam') {
				const rowEnd = eventEndDate(row);
				if (other.date >= row.date && other.date <= rowEnd) {
					throw new Error(exclusivityMessage(other.date, other));
				}
			}
		}
	}
}

/**
 * Whether an event is the S2 G9 graduation ceremony anchor.
 * Matches `no_class` rows targeting G9 or All (or legacy untargeted rows)
 * whose title or note mentions graduation/ceremony.
 */
export function isGraduationCeremonyEvent(event: {
	type: EslEventType;
	title: string;
	target?: EslEventTarget;
	note?: string;
}): boolean {
	return (
		event.type === 'no_class' &&
		(event.target === 'G9' || event.target === 'all' || event.target === undefined) &&
		/graduation|ceremony/i.test(`${event.title} ${event.note ?? ''}`)
	);
}

/** The earliest graduation ceremony row in `events`, or `null` if none exists. */
export function findGraduationCeremony<
	T extends {
		type: EslEventType;
		title: string;
		target?: EslEventTarget;
		note?: string;
		date: string;
	}
>(events: readonly T[]): T | null {
	const ceremonies = events
		.filter(isGraduationCeremonyEvent)
		.sort((a, b) => a.date.localeCompare(b.date));
	return ceremonies[0] ?? null;
}

/**
 * The derived semester end: the max date of its exam-type events, or null
 * before the first final is entered (the "finals TBD" state, when views clamp
 * to startDate..today).
 */
export function deriveSemesterEnd(examDates: readonly string[]): string | null {
	if (examDates.length === 0) return null;
	return examDates.reduce((max, date) => (date > max ? date : max));
}

/**
 * Effective end of a semester across both `semesters` and `schedule` reads:
 * the latest exam date, extended to the graduation ceremony date in S2 when
 * the ceremony lands after the final exam.
 */
export function deriveEffectiveSemesterEnd(
	term: EslSemesterTerm,
	events: readonly {
		type: EslEventType;
		title: string;
		target?: EslEventTarget;
		note?: string;
		date: string;
	}[]
): string | null {
	const anchors: string[] = [];
	for (const event of events) {
		if (event.type === 'exam') {
			anchors.push(event.date);
		} else if (term === 'S2' && isGraduationCeremonyEvent(event)) {
			anchors.push(event.date);
		}
	}
	return deriveSemesterEnd(anchors);
}

/**
 * Whether an event reaches a class: `all` reaches everyone, `H1` the grade 10
 * classes.
 *
 * `Comm` names the communication lessons rather than a single class type,
 * because a cohort reaches them through different shapes: a G7/G8 cohort's
 * `Comm` class and a G9 cohort's single `G9` class are both communication
 * lessons (`isCommunicationLessonClassType`, ADR-0023, ADR-0030). A
 * `Comm`-targeted event therefore reaches both.
 * Grade 10 sits outside the junior-high targets: only `all` and `H1` reach it.
 */
export function eventReachesClass(
	target: EslEventTarget,
	classType: EslClassType,
	cohortGrade: number
): boolean {
	if (target === 'all') return true;
	if (target === 'H1') return cohortGrade === 10;
	if (cohortGrade === 10) return false;
	if (target === 'Junior') return cohortGrade === 7 || cohortGrade === 8 || cohortGrade === 9;
	if (target === 'CLIL') return classType === 'CLIL';
	if (target === 'Comm') return isCommunicationLessonClassType(classType);
	if (target === 'G7') return cohortGrade === 7;
	if (target === 'G8') return cohortGrade === 8;
	return classType === 'G9';
}

/**
 * Seed-service math (ticket #193): the auto rules that fill a semester's
 * draft rows so admins edit details instead of building from blank.
 *
 * All pure — the seed mutation in `esl/seed` stays a thin applier and these
 * rules stay unit-testable without a database.
 */

/**
 * Weekday counts per exam range: Exams 1/2 run two weekdays, the Final exam
 * three (#184 resolution; "Exam 3" is the wrong name per the #184 naming
 * comment — the third range is the Final exam).
 */
export const EXAM_SEED_WEEKDAYS: Readonly<Record<string, number>> = {
	'Exam 1': 2,
	'Exam 2': 2,
	'Final Exam': 3
};

/** G9 mocks are fixed two-day ranges (#184 resolution). */
export const G9_MOCK_SEED_DAYS = 2;

/** G8 Field Trip defaults to three consecutive weekdays in Semester 2. */
export const G8_FIELD_TRIP_DEFAULT_DAYS = 3;

function consecutiveCalendarDates(startDate: string, count: number): string[] {
	const dates: string[] = [];
	let cursor = startDate;
	for (let index = 0; index < count; index += 1) {
		dates.push(cursor);
		cursor = nextEslDate(cursor);
	}
	return dates;
}

/**
 * The single dates a G9 mock occupies (#217): the fixed two-day pair from
 * `startDate`, written as one single-date row each rather than as a range —
 * a mock is never exam-typed, so it anchors no term boundary and has no
 * `examGroup` to share. The seed's two-day rows walk the same way.
 */
export function g9MockDates(startDate: string): string[] {
	return consecutiveCalendarDates(startDate, G9_MOCK_SEED_DAYS);
}

/**
 * The consecutive single dates a G8 Field Trip occupies from `startDate`
 * (defaults to 3 days; callers may pass a custom day count).
 */
export function g8FieldTripDates(
	startDate: string,
	dayCount: number = G8_FIELD_TRIP_DEFAULT_DAYS
): string[] {
	if (dayCount < 1) return [];
	return consecutiveCalendarDates(startDate, dayCount);
}

/**
 * Inclusive consecutive calendar dates from `startDate` through `endDate`
 * (empty when `endDate < startDate` or either date is invalid).
 */
export function g8FieldTripRange(startDate: string, endDate: string): string[] {
	if (!isValidEslDate(startDate) || !isValidEslDate(endDate) || endDate < startDate) {
		return [];
	}
	const dates: string[] = [];
	for (
		let cursor = startDate;
		cursor <= endDate && dates.length < 30;
		cursor = nextEslDate(cursor)
	) {
		dates.push(cursor);
	}
	return dates;
}

/**
 * The suggested end of an exam range: start + (N-1) weekdays, skipping
 * weekends. The start counts as day one, so a Friday two-day exam ends the
 * following Monday. Always a suggestion — the seeded rows stay editable.
 */
export function suggestExamEndDate(startDate: string, weekdayCount: number): string {
	let end = startDate;
	let counted = 1;
	while (counted < weekdayCount) {
		end = nextEslDate(end);
		if (weekdayOfDate(end) !== null) counted += 1;
	}
	return end;
}

/**
 * The teaching days an exam fans out to (#212): `dayCount` school days from
 * `startDate` inclusive, pushing past weekends and off days.
 *
 * The start counts when teachable; a weekend/off start slides forward to the
 * next teaching day. `offDates` holds the semester's no-school dates —
 * finite, so the walk always terminates.
 */
export function expandExamDays(args: {
	startDate: string;
	dayCount: number;
	offDates: ReadonlySet<string>;
}): string[] {
	const dates: string[] = [];
	let cursor = args.startDate;
	while (dates.length < args.dayCount) {
		if (weekdayOfDate(cursor) !== null && !args.offDates.has(cursor)) {
			dates.push(cursor);
		}
		cursor = nextEslDate(cursor);
	}
	return dates;
}

/**
 * The teaching days a due window spans (#217): `dayCount` school days from
 * `startDate` inclusive, pushing past weekends but stopping dead at the
 * first blocked date.
 *
 * A reminder range may never straddle an exam day — the write gate refuses
 * it date by date — so the run ends at the last teaching day before the
 * next blocked day even when fewer than `dayCount` days fit. The caller
 * places the window where enough room exists (a Block-3 check window sits
 * between Exam 2 and the Final), and a weekend start snaps forward to the
 * first teaching day.
 */
export function dueWindowDates(args: {
	startDate: string;
	dayCount: number;
	/** Dates the window may not touch: exam days and no-school days. */
	blockedDates: ReadonlySet<string>;
}): string[] {
	const dates: string[] = [];
	let cursor = args.startDate;
	// Bounded walk: a window spans weeks, never a term, so the cap only
	// guards against a pathological dayCount.
	for (let step = 0; step < 400 && dates.length < args.dayCount; step += 1) {
		if (args.blockedDates.has(cursor)) break;
		if (weekdayOfDate(cursor) !== null) dates.push(cursor);
		cursor = nextEslDate(cursor);
	}
	return dates;
}

/** Whether a seeded or wizard-saved row is protected against deletion: exams + ceremony. */
export function isProtectedSeedEvent(event: {
	type: EslEventType;
	title: string;
	target?: EslEventTarget;
	note?: string;
}): boolean {
	return event.type === 'exam' || isGraduationCeremonyEvent(event);
}

/** A draft's inclusive window: the shape both unit and quiz drafts share. */
export type UnitQuizRange = { date: string; endDate: string };

function checkUnitQuizDate(date: string): void {
	if (!isValidEslDate(date)) {
		throw new Error(`${date} is not a valid date. Use YYYY-MM-DD.`);
	}
}

/**
 * The even unit before an exam: the week before the exam's first day plus
 * whatever exam-week days lead up to it — `Mon(week of examStart) − 7d …
 * examStart−1d`. A Monday exam is exactly the previous week; a mid-week
 * exam reaches into the exam week's leading days, so the revision quiz
 * still covers the days immediately before it. Calendar arithmetic — the
 * views skip weekends, holidays and other exams on their own, so the
 * draft never shifts.
 */
export function evenUnitRange(examStart: string): UnitQuizRange {
	checkUnitQuizDate(examStart);
	const mondayBefore = shiftEslDate(mondayOfWeekContaining(examStart), -7);
	return { date: mondayBefore, endDate: shiftEslDate(examStart, -1) };
}

/** The checklist's unit-task draft title shape (`Unit N`, free text). */
const UNIT_DRAFT_TITLE = /^Unit \d+$/i;

/** The checklist's quiz-draft title shape (`Unit N Quiz Due`, free text). */
const UNIT_QUIZ_DRAFT_TITLE = /^Unit \d+ Quiz Due$/i;

/** Whether a title names a checklist unit-task draft (`Unit N`). */
export function isUnitDraftTitle(title: string): boolean {
	return UNIT_DRAFT_TITLE.test(title.trim());
}

/** Whether a title names a checklist quiz draft (`Unit N Quiz Due`). */
export function isUnitQuizDraftTitle(title: string): boolean {
	return UNIT_QUIZ_DRAFT_TITLE.test(title.trim());
}

/**
 * Whether a row is a `checklist.createMissing` draft the wizard does not
 * own: a note-less unit-task reminder (`Unit N`) or a `Unit N Quiz Due`
 * quiz reminder. They look like custom/wizard rows by type but are written
 * with shapes a wizard save never produces, so both the loader and the
 * reconcile must leave them untouched.
 */
export function isChecklistDraftEvent(input: {
	type: EslEventType;
	reminderKind?: EslReminderKind;
	title: string;
	note?: string;
}): boolean {
	if (input.type !== 'reminder') return false;
	if (input.reminderKind === 'quiz') return isUnitQuizDraftTitle(input.title);
	return input.reminderKind === 'task' && input.note === undefined && isUnitDraftTitle(input.title);
}
