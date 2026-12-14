/**
 * ESL department pure UTC-noon date arithmetic and school-year helpers.
 */

import type { EslDay } from './esl_timetable';

/** School years are `YYYY-YYYY`. */
export function isValidSchoolYear(year: string): boolean {
	return /^\d{4}-\d{4}$/.test(year);
}

/**
 * Dates are `YYYY-MM-DD` strings, never wall-clock reads in queries — every
 * comparison here is lexical.
 */
export function isValidEslDate(date: string): boolean {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
	const [year, month, day] = date.split('-').map(Number);
	if (month < 1 || month > 12 || day < 1 || day > 31) return false;
	const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
	return day <= daysInMonth;
}

/** The weekday name of a `YYYY-MM-DD` date at noon UTC; null on weekends. */
export function weekdayOfDate(date: string): EslDay | null {
	const [year, month, day] = date.split('-').map(Number);
	const weekday = new Date(Date.UTC(year, month - 1, day, 12)).getUTCDay();
	const name = (
		['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const
	)[weekday];
	return name === 'Sunday' || name === 'Saturday' ? null : (name as EslDay);
}

/** Step a `YYYY-MM-DD` date forward one calendar day. */
export function nextEslDate(date: string): string {
	const [year, month, day] = date.split('-').map(Number);
	return new Date(Date.UTC(year, month - 1, day + 1, 12)).toISOString().slice(0, 10);
}

/** Step a `YYYY-MM-DD` date back one calendar day. */
export function previousEslDate(date: string): string {
	const [year, month, day] = date.split('-').map(Number);
	return new Date(Date.UTC(year, month - 1, day - 1, 12)).toISOString().slice(0, 10);
}

/** The weekday dates of an inclusive range — the rows a multi-day exam seeds. */
export function weekdayDatesBetween(startDate: string, endDate: string): string[] {
	const dates: string[] = [];
	for (let date = startDate; date <= endDate; date = nextEslDate(date)) {
		if (weekdayOfDate(date) !== null) dates.push(date);
	}
	return dates;
}

/** Whether a `YYYY-MM-DD` date falls on a weekend (no ESL meetings run). */
export function isWeekendEslDate(date: string): boolean {
	return weekdayOfDate(date) === null;
}

/** The Friday strictly before `date` (used to default G9 mocks and due dates). */
export function fridayBeforeDate(date: string): string {
	let cursor = previousEslDate(date);
	for (let i = 0; i < 7; i += 1) {
		if (weekdayOfDate(cursor) === 'Friday') return cursor;
		cursor = previousEslDate(cursor);
	}
	return cursor;
}

/**
 * Step a `YYYY-MM-DD` date by a signed number of calendar days (weekends
 * count — calendar arithmetic, not weekday math).
 */
export function shiftEslDate(date: string, deltaDays: number): string {
	const [year, month, day] = date.split('-').map(Number);
	return new Date(Date.UTC(year, month - 1, day + deltaDays, 12)).toISOString().slice(0, 10);
}

/**
 * The Monday of the ISO school week containing `date` (UTC-noon safe).
 * Weekend dates roll back to the Monday of the week just ended so Mon–Sun
 * stays one week.
 */
export function mondayOfWeekContaining(date: string): string {
	if (!isValidEslDate(date)) {
		throw new Error(`Invalid date: ${date}. Use YYYY-MM-DD.`);
	}
	const [year, month, day] = date.split('-').map(Number);
	const weekday = new Date(Date.UTC(year, month - 1, day, 12)).getUTCDay();
	return shiftEslDate(date, -((weekday + 6) % 7));
}

/** `9/01` style short date for cards, banners, and TSV exports. */
export function slash(date: string): string {
	return date.slice(5).replace('-', '/');
}

/**
 * 1-based school-week index of `date` from `semesterStart`, Monday-aligned
 * so every fragment matches the Mon–Fri calendar grid.
 */
export function weekIndexOf(date: string, semesterStart: string): number {
	const toUtcNoonMs = (value: string) => {
		const [y, m, d] = value.split('-').map(Number);
		return Date.UTC(y, m - 1, d, 12);
	};
	const dateMonday = toUtcNoonMs(mondayOfWeekContaining(date));
	const startMonday = toUtcNoonMs(mondayOfWeekContaining(semesterStart));
	return Math.floor((dateMonday - startMonday) / (7 * 86400000)) + 1;
}

/**
 * The Gregorian calendar years whose official Taiwan holiday files cover a
 * semester: S1 spans autumn into the next January (two years), while S2 runs
 * inside one spring year.
 */
export function semesterUploadYears(term: 'S1' | 'S2', startDate: string): string[] {
	const startYear = Number(startDate.slice(0, 4));
	if (!Number.isInteger(startYear) || startYear < 2000) return [];
	return term === 'S1' ? [String(startYear), String(startYear + 1)] : [String(startYear)];
}
