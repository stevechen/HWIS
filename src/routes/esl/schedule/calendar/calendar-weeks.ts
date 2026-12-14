import { compareEslCohorts, parseEslClassName } from '$convex/shared/esl_cohorts';
import { slash, weekIndexOf } from '$convex/shared/esl_dates';
import { type ScheduleDayRow } from '$convex/shared/esl_schedule_join';

export { slash, weekIndexOf };

/**
 * The week-fragment geometry the teacher calendar renders (ticket #196,
 * ported conceptually from prototype iteration 10 — no fixture code).
 *
 * Rows arrive from the `teacherDays` join already filtered to one class;
 * this module only groups them into school-week fragments, derives the
 * row-span banners from collapsed due windows, and marks past/today/next.
 * Pure and deterministic: `today` is a parameter, never a wall-clock read.
 */

export type CalendarCardStatus =
	| 'teaching'
	| 'off'
	| 'no_class'
	| 'exam'
	| 'partial'
	| 'oral'
	| 'g9_mock';

export interface CalendarCardDue {
	title: string;
	reminderKind: string;
	windowStart: string;
	windowEnd: string;
}

export interface CalendarCard {
	date: string;
	weekdayLabel: string;
	period: number;
	status: CalendarCardStatus;
	cause: string | null;
	countdown: string | null;
	badges: string[];
	/** Dues that opted out of the week banner ride their own day card (#224). */
	dues: CalendarCardDue[];
	past: boolean;
	isToday: boolean;
}

export interface CalendarBanner {
	title: string;
	reminderKind: string;
	windowStart: string;
	windowEnd: string;
}

export interface CalendarWeekFragment {
	weekIndex: number;
	banners: CalendarBanner[];
	cards: CalendarCard[];
}

const WEEKDAY_SHORT: Record<string, string> = {
	Monday: 'Mon',
	Tuesday: 'Tue',
	Wednesday: 'Wed',
	Thursday: 'Thu',
	Friday: 'Fri',
	Saturday: 'Sat',
	Sunday: 'Sun'
};

const MONTH_FULL = [
	'January',
	'February',
	'March',
	'April',
	'May',
	'June',
	'July',
	'August',
	'September',
	'October',
	'November',
	'December'
];

/** Full month name for a `YYYY-MM` key, e.g. `monthName('2025-10')` → October. */
export function monthName(yearMonth: string): string {
	return MONTH_FULL[Number(yearMonth.slice(5, 7)) - 1] ?? yearMonth;
}

/** Format a calendar card as `Nov. 2` or `2`, without leading zeroes. */
export function formatDay(date: string, showMonth: boolean): string {
	const month = Number(date.slice(5, 7));
	const day = Number(date.slice(8, 10));
	const monthAbbreviation = [
		'',
		'Jan',
		'Feb',
		'Mar',
		'Apr',
		'May',
		'Jun',
		'Jul',
		'Aug',
		'Sep',
		'Oct',
		'Nov',
		'Dec'
	][month];
	return showMonth ? `${monthAbbreviation} ${day}` : `${day}`;
}

/**
 * The calendar header/menu label for one class: the corrected short label
 * with a type suffix only when it adds information (ticket #204).
 *
 * The short label already carries the grade for G7–G9 and the whole name for
 * G10, so suffixing their types would duplicate (`G9 Bas. 3 G9`,
 * `H101A H10A`). Only the CLIL/Comm lesson is dropped by the short label, so
 * only it stays — without it a cohort's two classes would read identically.
 */
export function calendarClassLabel(short: string, type: string): string {
	if (type === 'CLIL' || type === 'Comm') return `${short} ${type}`;
	return short;
}

/** The order a cohort's two lessons read in: the CLIL lesson before Comm. */
const CLASS_TYPE_ORDER: readonly string[] = ['CLIL', 'Comm'];

function classTypeRank(type: string): number {
	const index = CLASS_TYPE_ORDER.indexOf(type);
	return index === -1 ? CLASS_TYPE_ORDER.length : index;
}

/**
 * Menu order for class options: grade ascending, then level easiest-first,
 * then class number — `compareEslCohorts`, the same rule every other ESL list
 * uses. Within one cohort the CLIL lesson leads Comm, the only way two options
 * can share a grade, level and number.
 *
 * A hand-renamed class whose name has no cohort identity in it sorts last,
 * keeping its relative position: there is no honest place to put it.
 */
export function sortClassOptions<T extends { name: string; type: string }>(
	options: readonly T[]
): T[] {
	return options
		.map((option) => ({ option, cohort: parseEslClassName(option.name) }))
		.sort((a, b) => {
			if (a.cohort === null || b.cohort === null) {
				if (a.cohort === null && b.cohort === null) return 0;
				return a.cohort === null ? 1 : -1;
			}
			const byCohort = compareEslCohorts(a.cohort, b.cohort);
			if (byCohort !== 0) return byCohort;
			return classTypeRank(a.option.type) - classTypeRank(b.option.type);
		})
		.map((entry) => entry.option);
}

/**
 * Group one class's day rows into week-keyed fragments. Rows may arrive
 * unsorted; fragments and cards come out in date order. Exam rows carry no
 * count-up (their chip + cause say what they are), and off/no-class days
 * carry none either — nothing meets, so nothing counts toward the anchor;
 * every other counted row reads `Class k of n to <label>`, right-aligned in
 * the card.
 */
export function buildCalendarFragments(args: {
	rows: readonly ScheduleDayRow[];
	semesterStart: string;
	today: string;
}): { fragments: CalendarWeekFragment[]; nextDate: string | null } {
	const ordered = [...args.rows].sort(
		(a, b) => a.date.localeCompare(b.date) || a.period - b.period
	);
	const fragments: CalendarWeekFragment[] = [];
	/** Due windows already bannered per fragment, by `title|start|end`. */
	const bannered = new Map<number, Set<string>>();
	for (const row of ordered) {
		const weekIndex = weekIndexOf(row.date, args.semesterStart);
		let fragment = fragments.find((candidate) => candidate.weekIndex === weekIndex);
		if (!fragment) {
			fragment = { weekIndex, banners: [], cards: [] };
			fragments.push(fragment);
			bannered.set(weekIndex, new Set());
		}
		fragment.cards.push({
			date: row.date,
			weekdayLabel: WEEKDAY_SHORT[row.weekday] ?? row.weekday.slice(0, 3),
			period: row.period,
			status: row.status === 'oral_exam' ? 'oral' : row.status,
			cause: row.cause,
			// Off and no-class days carry no count-up (#203 parity with the
			// list view): nothing meets, so nothing counts toward the anchor.
			countdown:
				row.count &&
				row.status !== 'exam' &&
				row.status !== 'oral_exam' &&
				row.status !== 'off' &&
				row.status !== 'no_class'
					? `${row.count.position} of ${row.count.total}`
					: null,
			badges: [...row.badges],
			dues: [],
			past: row.date < args.today,
			isToday: row.date === args.today
		});
		for (const due of row.dues) {
			// Reminders default to banners (#224); only an explicit opt-out
			// keeps a due on its own day card.
			if (due.isBanner === false) {
				fragment.cards[fragment.cards.length - 1].dues.push({
					title: due.title,
					reminderKind: due.reminderKind,
					windowStart: due.windowStart,
					windowEnd: due.windowEnd
				});
				continue;
			}
			// A banner rides the week the WINDOW starts, not the collapse
			// day: quiz windows anchor on the school week's Monday and
			// overflow into the next calendar week when a holiday eats a
			// class day, yet the quiz still belongs to the week whose
			// classes carry it. Degrades to the row's week when the anchor
			// week has no fragment of its own.
			const bannerWeek = weekIndexOf(due.windowStart, args.semesterStart);
			const bannerFragment =
				fragments.find((candidate) => candidate.weekIndex === bannerWeek) ?? fragment;
			const seen = bannered.get(bannerFragment.weekIndex);
			const key = `${due.title}|${due.windowStart}|${due.windowEnd}`;
			if (seen?.has(key)) continue;
			seen?.add(key);
			bannerFragment.banners.push({
				title: due.title,
				reminderKind: due.reminderKind,
				windowStart: due.windowStart,
				windowEnd: due.windowEnd
			});
		}
	}
	for (const fragment of fragments) {
		fragment.banners.sort(
			(a, b) => a.windowStart.localeCompare(b.windowStart) || a.title.localeCompare(b.title)
		);
	}
	const upcoming = ordered.map((row) => row.date).find((date) => date > args.today) ?? null;
	return { fragments, nextDate: upcoming };
}

const WEEKDAY_ORDER = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

export interface CalendarGridGeometry {
	/** Distinct weekday columns present in `fragments`, in Mon–Sun order. */
	allWeekdays: string[];
	/** Period shown in each weekday column header (first card seen on that day). */
	weekdayPeriods: Record<string, number>;
	/** Week index containing `today`, else `nextDate`, else the first fragment, else `1`. */
	currentWeek: number;
	/** Dates that start a new month (or the first card overall) and show a month pill. */
	showMonthDates: Set<string>;
	/** CSS boundary classes per card key (`${weekIndex}|${date}|${period}`). */
	monthBoundaryClasses: Map<string, string>;
}

/** Key identifying a card cell within a fragment for precomputed grid metadata. */
export function calendarCardKey(weekIndex: number, date: string, period: number): string {
	return `${weekIndex}|${date}|${period}`;
}

/**
 * Derive all presentation-grid geometry from `fragments` in one linear pass so
 * `TeacherCalendar.svelte` never runs per-cell scans during render.
 */
export function computeCalendarGrid(
	fragments: readonly CalendarWeekFragment[],
	today: string,
	nextDate: string | null
): CalendarGridGeometry {
	const weekdaySet = new Set<string>();
	const weekdayPeriods: Record<string, number> = {};
	const showMonthDates = new Set<string>();
	let prevMonth: string | null = null;
	let todayWeek: number | null = null;
	let nextWeek: number | null = null;

	for (const fragment of fragments) {
		for (const card of fragment.cards) {
			weekdaySet.add(card.weekdayLabel);
			if (weekdayPeriods[card.weekdayLabel] === undefined) {
				weekdayPeriods[card.weekdayLabel] = card.period;
			}
			const month = card.date.slice(0, 7);
			if (prevMonth === null || prevMonth !== month) {
				showMonthDates.add(card.date);
				prevMonth = month;
			}
			if (todayWeek === null && card.date === today) todayWeek = fragment.weekIndex;
			if (nextWeek === null && nextDate !== null && card.date === nextDate) {
				nextWeek = fragment.weekIndex;
			}
		}
	}

	const allWeekdays = WEEKDAY_ORDER.filter((day) => weekdaySet.has(day));
	const currentWeek = todayWeek ?? nextWeek ?? fragments[0]?.weekIndex ?? 1;

	const monthBoundaryClasses = new Map<string, string>();
	let prevRowByDay = new Map<string, CalendarCard>();

	for (const fragment of fragments) {
		const rowByDay = new Map<string, CalendarCard>();
		for (const card of fragment.cards) {
			if (!rowByDay.has(card.weekdayLabel)) {
				rowByDay.set(card.weekdayLabel, card);
			}
		}
		for (let dayIndex = 0; dayIndex < allWeekdays.length; dayIndex++) {
			const day = allWeekdays[dayIndex];
			const left = dayIndex > 0 ? rowByDay.get(allWeekdays[dayIndex - 1]) : undefined;
			const above = prevRowByDay.get(day);
			for (const card of fragment.cards) {
				if (card.weekdayLabel !== day) continue;
				const cardMonth = card.date.slice(0, 7);
				const classes: string[] = [];
				if (left !== undefined && left.date.slice(0, 7) !== cardMonth) {
					classes.push('month-boundary-left');
				}
				if (above !== undefined && above.date.slice(0, 7) !== cardMonth) {
					classes.push('month-boundary-top');
				}
				if (classes.length > 0) {
					monthBoundaryClasses.set(
						calendarCardKey(fragment.weekIndex, card.date, card.period),
						classes.join(' ')
					);
				}
			}
		}
		prevRowByDay = rowByDay;
	}

	return {
		allWeekdays,
		weekdayPeriods,
		currentWeek,
		showMonthDates,
		monthBoundaryClasses
	};
}
