/**
 * ESL teacher day-join engine: teaching periods, active-day status,
 * oral-exam walk-back, exam/graduation count-ups, and due collapse.
 */

import type { EslClassType } from './esl_cohorts';
import { nextEslDate, previousEslDate, weekdayOfDate } from './esl_dates';
import { ESL_PERIOD_NUMBERS, type EslDay } from './esl_timetable';
import {
	ESL_START_SCHOOL_TITLE,
	eventReachesClass,
	findGraduationCeremony,
	type EslEventTarget,
	type EslEventType,
	type EslReminderKind,
	type EslSemesterTerm
} from './esl_events';

/**
 * The teacher day-join core (ticket #192): pure rules that turn one teacher's
 * weekly meetings plus a semester's events into day-view rows both UIs consume.
 *
 * Each meeting occurrence in the range becomes one row carrying its teaching
 * status, the cause, badges, collapsed dues, and the per-term count-up. The
 * query in `esl/schedule` reads the rows and this module decides them, so the
 * rules stay testable without a database and both views share one source of
 * truth. Dates are `YYYY-MM-DD` strings compared lexically (zero-padded, so
 * string order is calendar order) — the pre-existing `schoolYearOf`
 * local-vs-Taipei edge drift is out of scope and must not widen, so no
 * wall-clock reads happen here. Sunday dates never match a Mon–Fri meeting and
 * so never produce rows.
 */

/** One weekly meeting occurrence as the query reads it. */
export type ScheduleMeetingInput = {
	classId: string;
	type: EslClassType;
	cohortGrade: number;
	day: EslDay;
	period: number;
};

/** One semester event as the query reads it. */
export type ScheduleEventInput = {
	type: EslEventType;
	/** The explicit chip/banner title — never derived from the note. */
	title: string;
	target: EslEventTarget;
	date: string;
	endDate?: string;
	note?: string;
	/**
	 * The periods a `partial` row still teaches (#293). Empty/absent means the
	 * day teaches its normal meetings — a partial with nothing picked.
	 */
	classPeriods?: number[];
	reminderKind?: EslReminderKind;
	isBanner?: boolean;
};

/** A due collapsed onto a day row: the title plus its reminder window. */
export type ScheduleDue = {
	title: string;
	type: 'reminder';
	reminderKind: EslReminderKind;
	/**
	 * Whether the due rides the week row as a banner (the default, `#224`)
	 * instead of a day chip on the collapse day itself. Reminders default to
	 * `true` at write time, so a row written before the flag existed reads as
	 * a banner too.
	 */
	isBanner: boolean;
	windowStart: string;
	windowEnd: string;
};

/** The teaching status a day row carries. */
export type ScheduleDayStatus =
	| 'teaching'
	| 'off'
	| 'no_class'
	| 'exam'
	| 'partial'
	| 'oral_exam'
	| 'g9_mock';

/**
 * The first period with class on the first day of school (#212): the first-day
 * `partial` reads `Start at P3`, so meetings before P3 that day render No
 * class while P3 and later run as usual. The periods are the row's own
 * `classPeriods` (`ESL_START_SCHOOL_CLASS_PERIODS`), so the title and the
 * window are one fact rather than two that could drift (#293).
 */

/** One rendered day-view row. */
export type ScheduleDayRow = {
	date: string;
	weekday: EslDay;
	classId: string;
	type: EslClassType;
	cohortGrade: number;
	period: number;
	status: ScheduleDayStatus;
	/** The human cause: the event label behind a non-teaching status. */
	cause: string | null;
	/** Render badges: window spans, out-of-window marks, oral marks. */
	badges: string[];
	/**
	 * True on partial rows whose meeting falls outside the partial window
	 * (#212): the list shows the note only ("class as usual") instead of
	 * title+note. Absent everywhere else — fixtures omit it for in-window
	 * rows.
	 */
	outOfWindow?: boolean;
	/** Dues collapsed onto this day (latest-eligible rule). */
	dues: ScheduleDue[];
	/**
	 * The per-term count-up (`Class k of n to <label>`) or null past the final
	 * anchor. Exams carry their own label; teaching days count toward their
	 * term's exam.
	 */
	count: { position: number; total: number; label: string } | null;
};

/** Display order of day rows: date, then class, then period. */
function compareDayRows(a: ScheduleDayRow, b: ScheduleDayRow): number {
	return a.date.localeCompare(b.date) || a.classId.localeCompare(b.classId) || a.period - b.period;
}

/**
 * The teaching periods for a class on a date: which of the class's weekly
 * meeting periods on that weekday survive a partial day's window.
 *
 * A `partial` row lists the periods that still meet, in `classPeriods`
 * (#293): a first day schools from P3 carries `[3…8]`, a BBQ afternoon that
 * ends at P4 carries `[1…4]`. Everything the class meets outside that list is
 * out-of-window. A partial with no list picked teaches its normal meetings.
 */
export function eslTeachingPeriods(args: {
	date: string;
	meetings: readonly ScheduleMeetingInput[];
	events: readonly ScheduleEventInput[];
	classId: string;
	type: EslClassType;
	cohortGrade: number;
}): number[] {
	const weekday = weekdayOfDate(args.date);
	if (weekday === null) return [];
	const sameDay = args.events.filter(
		(event) =>
			event.date === args.date && eventReachesClass(event.target, args.type, args.cohortGrade)
	);
	// Exclusive events kill the whole day — no teaching periods.
	if (sameDay.some((e) => e.type === 'no_school' || e.type === 'exam' || e.type === 'no_class'))
		return [];
	const partial = sameDay.find((e) => e.type === 'partial');
	const inWindow = partial?.classPeriods ?? [];
	const mocks = sameDay.filter((e) => e.type === 'g9_mock');
	return args.meetings
		.filter((m) => m.classId === args.classId && m.day === weekday)
		.map((m) => m.period)
		.filter((p) => inWindow.length === 0 || inWindow.includes(p))
		.filter((p) => mocks.every((mock) => (mock.classPeriods ?? []).includes(p)));
}

/**
 * Whether a date is eligible to collect a due window or count toward an
 * exam: the class actually meets there — no off, no exam, no no-class, and
 * inside any partial window. Off wins over everything upstream (exclusivity
 * is refused at write time, so at most one exclusive event sits on a date).
 */
function isEslActiveDay(args: {
	date: string;
	meetings: readonly ScheduleMeetingInput[];
	events: readonly ScheduleEventInput[];
	classId: string;
	period: number;
	type: EslClassType;
	cohortGrade: number;
}): boolean {
	const active = eslTeachingPeriods({
		date: args.date,
		meetings: args.meetings,
		events: args.events,
		classId: args.classId,
		type: args.type,
		cohortGrade: args.cohortGrade
	});
	// `eslTeachingPeriods` already encodes all partial / start / exclusive rules, so a
	// period is active exactly when it is on the teaching list — no extra branching.
	return active.includes(args.period);
}

/**
 * Whether the class runs any teaching-status meeting on the date — any of its
 * weekly series, not a specific one. The oral rule is per class, so a Friday
 * series' off day does not disqualify the Monday series on the next date.
 */
function eslClassActiveOn(args: {
	date: string;
	meetings: readonly ScheduleMeetingInput[];
	events: readonly ScheduleEventInput[];
	classId: string;
	type: EslClassType;
	cohortGrade: number;
}): boolean {
	const weekday = weekdayOfDate(args.date);
	if (weekday === null) return false;
	return args.meetings.some(
		(meeting) =>
			meeting.classId === args.classId &&
			meeting.day === weekday &&
			isEslActiveDay({
				date: args.date,
				meetings: args.meetings,
				events: args.events,
				classId: args.classId,
				period: meeting.period,
				type: args.type,
				cohortGrade: args.cohortGrade
			})
	);
}

/**
 * The oral exam days of one class: ahead of each reached exam, the last two
 * active class days — across the whole class's weekly series, not per
 * series — carry the oral mark. An off day in the exam week hands the mark
 * further back (H103B met Mon P8 / Fri P7 with Off Fri 10/9, so Exam 1 on
 * Wed 10/14 makes Mon 10/12 and Mon 10/5 the two oral days, not Fri 10/2).
 * Returns date → the reached exam title each date is oral for. `from` floors
 * the walk-back so pre-semester days can never be marked.
 */
function eslOralExamDates(args: {
	exams: readonly ScheduleEventInput[];
	meetings: readonly ScheduleMeetingInput[];
	events: readonly ScheduleEventInput[];
	classId: string;
	type: EslClassType;
	cohortGrade: number;
	from: string;
}): ReadonlyMap<string, string> {
	const marks = new Map<string, string>();
	const reached = args.exams
		.filter((exam) => eventReachesClass(exam.target, args.type, args.cohortGrade))
		.sort((a, b) => a.date.localeCompare(b.date));
	for (const exam of reached) {
		const orals: string[] = [];
		for (
			let cursor = previousEslDate(exam.date);
			orals.length < 2 && cursor >= args.from;
			cursor = previousEslDate(cursor)
		) {
			if (
				eslClassActiveOn({
					date: cursor,
					meetings: args.meetings,
					events: args.events,
					classId: args.classId,
					type: args.type,
					cohortGrade: args.cohortGrade
				})
			) {
				orals.push(cursor);
			}
		}
		for (const date of orals) {
			if (!marks.has(date)) marks.set(date, exam.title);
		}
	}
	return marks;
}

/**
 * Resolve one row's status from the events reaching it. Precedence:
 * exam > off > no_class > start-window > partial-window > oral > teaching.
 * Before P3 on the start day the school has not started yet, so those
 * meetings render No class (#212) while P3 and later run as usual. The oral
 * mark goes to the last two active class days before each reached exam for
 * every conversation class (Comm, G9, both grade 10 classes; CLIL classes
 * never mark orals) — `oralDates` carries the precomputed per-class map.
 */
function resolveEslDayStatus(args: {
	date: string;
	meeting: ScheduleMeetingInput;
	meetings: readonly ScheduleMeetingInput[];
	events: readonly ScheduleEventInput[];
	exams: readonly ScheduleEventInput[];
	oralDates: ReadonlyMap<string, string>;
}): { status: ScheduleDayStatus; cause: string | null; badges: string[]; outOfWindow: boolean } {
	const dayEvents = args.events.filter(
		(event) =>
			event.date === args.date &&
			eventReachesClass(event.target, args.meeting.type, args.meeting.cohortGrade)
	);
	const exam = dayEvents.find((event) => event.type === 'exam');
	if (exam) return { status: 'exam', cause: exam.title, badges: [], outOfWindow: false };
	const off = dayEvents.find((event) => event.type === 'no_school');
	if (off) return { status: 'off', cause: off.title, badges: [], outOfWindow: false };
	const noClass = dayEvents.find((event) => event.type === 'no_class');
	if (noClass) return { status: 'no_class', cause: noClass.title, badges: [], outOfWindow: false };
	// A G9 mock day is exam-like: each mocked period renders as its own chip
	// rather than a teaching row (#224). Surviving periods keep teaching. It
	// anchors nothing, so it never counts toward an exam.
	const cancelledByMock = dayEvents.find(
		(event) => event.type === 'g9_mock' && !(event.classPeriods ?? []).includes(args.meeting.period)
	);
	if (cancelledByMock) {
		return { status: 'g9_mock', cause: cancelledByMock.title, badges: [], outOfWindow: false };
	}

	const teachingPeriods = eslTeachingPeriods({
		date: args.date,
		meetings: args.meetings,
		events: args.events,
		classId: args.meeting.classId,
		type: args.meeting.type,
		cohortGrade: args.meeting.cohortGrade
	});
	const inTeachingWindow = teachingPeriods.includes(args.meeting.period);

	// Oral-exam marking: conversation classes only (no CLIL), on the dates the
	// per-class last-two-active-days rule marks ahead of each reached exam.
	// Out-of-window periods never take the oral mark.
	if (inTeachingWindow && args.meeting.type !== 'CLIL') {
		const examTitle = args.oralDates.get(args.date);
		if (examTitle !== undefined) {
			const badges = [`oral ahead of ${examTitle}`];
			const partial = dayEvents.find((event) => event.type === 'partial');
			if (partial) return { status: 'oral_exam', cause: partial.title, badges, outOfWindow: false };
			return {
				status: 'oral_exam',
				cause: `Oral exam ahead of ${examTitle}`,
				badges,
				outOfWindow: false
			};
		}
	}

	// Partial-window semantics via the teaching-period helper. The first day of
	// school keeps its `Start at P3` title, so its in-window rows carry no
	// description — the same reading the separate type used to give them.
	if (inTeachingWindow) {
		const partial = dayEvents.find((event) => event.type === 'partial');
		const isStartDay = partial?.title === ESL_START_SCHOOL_TITLE;
		const note = partial && !isStartDay ? (partial.note ?? '').trim() || partial.title : null;
		return { status: 'teaching', cause: note || null, badges: [], outOfWindow: false };
	}

	// Outside the teaching window = no class (partial out-of-window, which is
	// how the first day's P1–P2 rows read). The cause / note comes from the
	// partial event.
	const partial = dayEvents.find((event) => event.type === 'partial');
	const note = partial ? (partial.note ?? '').trim() || partial.title : '';
	return { status: 'no_class', cause: note || null, badges: [], outOfWindow: true };
}

/**
 * The graduation ceremony anchoring G9-in-S2 counts: the no_class event
 * naming it in its title or note. Other no-class events (Sport's Day,
 * anniversary) never anchor a count — G9 mocks are g9_mock-typed by the
 * term-calculation safety rule, so ceremony matching never mistakes a mock
 * for the cutoff. Per-type gating (#212) locks new ceremonies to All, but
 * rows seeded before the gate keep their G9 target — either anchors.
 */
function g9CeremonyOf(events: readonly ScheduleEventInput[]): ScheduleEventInput | null {
	return findGraduationCeremony(events);
}

/** Count active meetings of one class inside `[from, to]`. */
function countEslActiveDays(args: {
	meetings: readonly ScheduleMeetingInput[];
	events: readonly ScheduleEventInput[];
	classId: string;
	type: EslClassType;
	cohortGrade: number;
	from: string;
	to: string;
}): number {
	let total = 0;
	for (let cursor = args.from; cursor <= args.to; cursor = nextEslDate(cursor)) {
		const weekday = weekdayOfDate(cursor);
		if (weekday === null) continue;
		for (const meeting of args.meetings.filter(
			(m) => m.classId === args.classId && m.day === weekday
		)) {
			if (
				isEslActiveDay({
					date: cursor,
					meetings: args.meetings,
					events: args.events,
					classId: meeting.classId,
					period: meeting.period,
					type: args.type,
					cohortGrade: args.cohortGrade
				})
			) {
				total += 1;
			}
		}
	}
	return total;
}

/**
 * The first day of the per-block count window ending at the next anchor: the
 * day after the latest exam that reaches the class before `date`, or the
 * semester start when none. Non-G9 counts restart after every exam (#203);
 * G9-in-S2 uses the same window but its anchor is the graduation ceremony,
 * so block 3 reads as classes-in-this-block to graduation rather than a
 * semester-cumulative count that looks like a Final Exam count.
 */
function countWindowFrom(args: {
	exams: readonly ScheduleEventInput[];
	semesterStart: string;
	date: string;
	type: EslClassType;
	cohortGrade: number;
}): string {
	const previous = args.exams
		.filter(
			(exam) => exam.date < args.date && eventReachesClass(exam.target, args.type, args.cohortGrade)
		)
		.sort((a, b) => a.date.localeCompare(b.date))
		.pop();
	const windowFromExclusive =
		previous !== undefined && previous.date >= args.semesterStart ? previous.date : null;
	return windowFromExclusive === null ? args.semesterStart : nextEslDate(windowFromExclusive);
}

/** Count active meetings excluding oral_exam days using a precomputed per-class oral map. */
function countEslActiveDaysExcludingOral(args: {
	meetings: readonly ScheduleMeetingInput[];
	events: readonly ScheduleEventInput[];
	exams: readonly ScheduleEventInput[];
	oralDates: ReadonlyMap<string, string>;
	classId: string;
	type: EslClassType;
	cohortGrade: number;
	from: string;
	to: string;
}): number {
	let total = 0;
	for (let cursor = args.from; cursor <= args.to; cursor = nextEslDate(cursor)) {
		const weekday = weekdayOfDate(cursor);
		if (weekday === null) continue;
		for (const meeting of args.meetings.filter(
			(m) => m.classId === args.classId && m.day === weekday
		)) {
			if (
				isEslActiveDay({
					date: cursor,
					meetings: args.meetings,
					events: args.events,
					classId: meeting.classId,
					period: meeting.period,
					type: args.type,
					cohortGrade: args.cohortGrade
				})
			) {
				const { status } = resolveEslDayStatus({
					date: cursor,
					meeting,
					meetings: args.meetings,
					events: args.events,
					exams: args.exams,
					oralDates: args.oralDates
				});
				if (status !== 'oral_exam') {
					total += 1;
				}
			}
		}
	}
	return total;
}
/**
 * Build the teacher's day rows for a date range.
 *
 * Collapse: each ranged `reminder` lands once, on the latest active class
 * day inside its window; earlier occurrences are stripped (dues only attach
 * to the collapse target), and a window with no active day lands nowhere.
 * Count-ups run per term toward Exam 1 / Exam 2 / Final Exam as
 * `Class k of n to <label>`, with G9-in-S2 anchored on the graduation
 * ceremony; rows past the final anchor carry no count (also the finals-TBD
 * state before any exam exists).
 */
export function buildTeacherDayRows(args: {
	meetings: readonly ScheduleMeetingInput[];
	events: readonly ScheduleEventInput[];
	semesterStart: string;
	semesterEnd: string | null;
	term: EslSemesterTerm;
	fromDate: string;
	toDate: string;
}): ScheduleDayRow[] {
	const start = args.fromDate < args.semesterStart ? args.semesterStart : args.fromDate;
	const end =
		args.semesterEnd !== null && args.toDate > args.semesterEnd ? args.semesterEnd : args.toDate;
	if (end < start) return [];

	const exams = args.events
		.filter((event) => event.type === 'exam' && event.date >= args.semesterStart)
		.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
	const ceremony = args.term === 'S2' ? g9CeremonyOf(args.events) : null;

	// Per-class oral exam dates (the last-two-active-days rule), computed once
	// per class rather than per row — the marks are class-wide, so every
	// series of a class resolves status against the same dates.
	const oralDatesByClassId = new Map<string, ReadonlyMap<string, string>>();
	const oralDatesOf = (meeting: ScheduleMeetingInput) => {
		let oralDates = oralDatesByClassId.get(meeting.classId);
		if (oralDates === undefined) {
			oralDates = eslOralExamDates({
				exams,
				meetings: args.meetings,
				events: args.events,
				classId: meeting.classId,
				type: meeting.type,
				cohortGrade: meeting.cohortGrade,
				from: args.semesterStart
			});
			oralDatesByClassId.set(meeting.classId, oralDates);
		}
		return oralDates;
	};

	const rows: ScheduleDayRow[] = [];
	for (let date = start; date <= end; date = nextEslDate(date)) {
		const weekday = weekdayOfDate(date);
		if (weekday === null) continue;
		for (const meeting of args.meetings.filter((m) => m.day === weekday)) {
			// G9 graduates at the ceremony: no meeting rows past it, same as
			// past the final exam (the derived window clamps there).
			if (meeting.type === 'G9' && ceremony && date > ceremony.date) continue;
			const { status, cause, badges, outOfWindow } = resolveEslDayStatus({
				date,
				meeting,
				meetings: args.meetings,
				events: args.events,
				exams,
				oralDates: oralDatesOf(meeting)
			});

			let count: ScheduleDayRow['count'] = null;
			if (status === 'exam') {
				count = { position: 1, total: 1, label: cause ?? 'Exam' };
			} else if (
				status !== 'g9_mock' &&
				meeting.type === 'G9' &&
				ceremony &&
				date <= ceremony.date
			) {
				// Restart after each exam like the non-G9 branch, but end at the
				// graduation ceremony: block 3 counts only its own classes to
				// graduation instead of a semester-cumulative total.
				const windowFrom = countWindowFrom({
					exams,
					semesterStart: args.semesterStart,
					date,
					type: meeting.type,
					cohortGrade: meeting.cohortGrade
				});
				const from = windowFrom <= date ? windowFrom : date;
				const position = countEslActiveDays({
					meetings: args.meetings,
					events: args.events,
					classId: meeting.classId,
					type: meeting.type,
					cohortGrade: meeting.cohortGrade,
					from,
					to: date
				});
				const total = countEslActiveDays({
					meetings: args.meetings,
					events: args.events,
					classId: meeting.classId,
					type: meeting.type,
					cohortGrade: meeting.cohortGrade,
					from: windowFrom,
					to: ceremony.date
				});
				count = { position, total, label: ceremony.note ?? ceremony.title };
			} else if (status !== 'g9_mock') {
				const reached = exams.filter((exam) =>
					eventReachesClass(exam.target, meeting.type, meeting.cohortGrade)
				);
				// Past the last reached exam (or past the final with the G9
				// ceremony extending the window) no upcoming anchor remains:
				// the row stays, the count drops — post-final carries no count.
				const upcoming = reached.find((exam) => exam.date >= date);
				if (upcoming) {
					const windowFrom = countWindowFrom({
						exams,
						semesterStart: args.semesterStart,
						date: upcoming.date,
						type: meeting.type,
						cohortGrade: meeting.cohortGrade
					});
					const from = windowFrom <= date ? windowFrom : date;
					const position = countEslActiveDays({
						meetings: args.meetings,
						events: args.events,
						classId: meeting.classId,
						type: meeting.type,
						cohortGrade: meeting.cohortGrade,
						from,
						to: date
					});
					const total = countEslActiveDays({
						meetings: args.meetings,
						events: args.events,
						classId: meeting.classId,
						type: meeting.type,
						cohortGrade: meeting.cohortGrade,
						from: windowFrom,
						to: upcoming.date
					});
					count = { position, total, label: upcoming.title };

					// Adjust count for conversation classes (Comm, G9, H10A/H10B):
					// label -> "Oral", position/total exclude the oral_exam day
					// before each exam using the per-class cached oral map.
					if (meeting.type !== 'CLIL' && count) {
						const classOralDates = oralDatesOf(meeting);
						const oralBefore = countEslActiveDaysExcludingOral({
							meetings: args.meetings,
							events: args.events,
							exams,
							oralDates: classOralDates,
							classId: meeting.classId,
							type: meeting.type,
							cohortGrade: meeting.cohortGrade,
							from,
							to: date
						});
						const oralTotal = countEslActiveDaysExcludingOral({
							meetings: args.meetings,
							events: args.events,
							exams,
							oralDates: classOralDates,
							classId: meeting.classId,
							type: meeting.type,
							cohortGrade: meeting.cohortGrade,
							from: windowFrom,
							to: upcoming.date
						});
						count = {
							position: oralBefore,
							total: Math.max(1, oralTotal),
							label: 'Oral'
						};
					}
				}
			}

			rows.push({
				date,
				weekday,
				classId: meeting.classId,
				type: meeting.type,
				cohortGrade: meeting.cohortGrade,
				period: meeting.period,
				status,
				cause,
				badges,
				...(outOfWindow ? { outOfWindow: true as const } : {}),
				dues: [],
				count
			});
		}
	}

	for (const event of args.events) {
		if (event.type !== 'reminder') continue;
		if (event.reminderKind === undefined) continue;
		const windowEnd = event.endDate ?? event.date;
		for (const row of rows) {
			if (row.date < event.date || row.date > windowEnd) continue;
			if (!eventReachesClass(event.target, row.type, row.cohortGrade)) continue;
			if (
				!isEslActiveDay({
					date: row.date,
					meetings: args.meetings,
					events: args.events,
					classId: row.classId,
					period: row.period,
					type: row.type,
					cohortGrade: row.cohortGrade
				})
			)
				continue;
			const laterExists = rows.some(
				(other) =>
					other.classId === row.classId &&
					other.date > row.date &&
					other.date <= windowEnd &&
					eventReachesClass(event.target, other.type, other.cohortGrade) &&
					isEslActiveDay({
						date: other.date,
						meetings: args.meetings,
						events: args.events,
						classId: other.classId,
						period: other.period,
						type: other.type,
						cohortGrade: other.cohortGrade
					})
			);
			if (laterExists) continue;
			const isBanner = event.isBanner ?? true;
			row.dues.push({
				title: event.title,
				type: 'reminder',
				reminderKind: event.reminderKind,
				isBanner,
				windowStart: event.date,
				windowEnd
			});
			// A banner carries its window in the week row (#224); only a day
			// chip needs the window as a badge on the collapse day.
			if (!isBanner) {
				row.badges.push(
					event.endDate && event.endDate !== event.date
						? `due window ${event.date}–${event.endDate}`
						: 'due'
				);
			}
		}
	}

	rows.sort(compareDayRows);
	return rows;
}
