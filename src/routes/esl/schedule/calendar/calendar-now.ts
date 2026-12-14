import { ESL_PERIODS, eslPeriodTimes } from '$convex/shared/esl_timetable';
import { type ScheduleDayRow } from '$convex/shared/esl_schedule_join';
import { taipeiDate, taipeiNow, toMinutes } from '$lib/esl/time';

/**
 * When the calendar treats a day as started. Before this there is no lesson to
 * point at, so the toolbar offers the first one through the dialog instead of
 * claiming it is current.
 */
const ARRIVAL_MINUTES = 7 * 60 + 30;

/** The last bell: 17:00 and later is planning time, not teaching time. */
const OFF_TIME_MINUTES = 17 * 60;

/** Rows that count as a class the teacher actually teaches. */
export function isActiveRow(row: ScheduleDayRow): boolean {
	return row.status === 'teaching' || row.status === 'partial';
}

/** Whether the Taipei clock has reached the end of the teaching day. */
export function isOffTime(now: Date): boolean {
	return taipeiNow(now).minutes >= OFF_TIME_MINUTES;
}

/**
 * The period the clock belongs to: the next period that has not ended yet.
 *
 * This is what makes a recess count as the period after it — 09:05 belongs to
 * P2, 12:30 (lunch) to P5, and 15:06 to P7 — and it makes the morning open at
 * 07:30 as P1. Null before the doors open and from the final bell onward.
 */
export function periodNow(now: Date): number | null {
	const { minutes } = taipeiNow(now);
	if (minutes < ARRIVAL_MINUTES) return null;
	return ESL_PERIODS.find((candidate) => toMinutes(candidate.end) > minutes)?.period ?? null;
}

/** The row the teacher is teaching right now, recess included. */
export function currentRowNow(rows: readonly ScheduleDayRow[], now: Date): ScheduleDayRow | null {
	const period = periodNow(now);
	if (period === null) return null;
	const day = taipeiDate(now);
	return rows.find((row) => row.date === day && row.period === period && isActiveRow(row)) ?? null;
}

/** The first teaching row after `after` (a `YYYY-MM-DD` date). */
export function nextActiveRow(
	rows: readonly ScheduleDayRow[],
	after: string
): ScheduleDayRow | null {
	return (
		rows
			.filter((row) => row.date > after && isActiveRow(row))
			.sort((a, b) => a.date.localeCompare(b.date) || a.period - b.period)[0] ?? null
	);
}

/** The next row still to come today, else the next teaching day. */
export function nextRemainingRow(
	rows: readonly ScheduleDayRow[],
	now: Date
): ScheduleDayRow | null {
	const day = taipeiDate(now);
	const { minutes } = taipeiNow(now);
	const laterToday = rows
		.filter((row) => row.date === day && isActiveRow(row))
		.filter((row) => {
			const times = eslPeriodTimes(row.period);
			return times !== null && minutes < toMinutes(times.start);
		})
		.sort((a, b) => a.period - b.period)[0];
	return laterToday ?? nextActiveRow(rows, day);
}

/**
 * The toolbar label: "Current Class" only while a class is actually on —
 * including the recess leading into it — and "Upcoming Class" otherwise, even
 * when nothing is left in the semester.
 */
export function buttonLabel(rows: readonly ScheduleDayRow[], now: Date): string {
	return currentRowNow(rows, now) ? 'Current Class' : 'Upcoming Class';
}
