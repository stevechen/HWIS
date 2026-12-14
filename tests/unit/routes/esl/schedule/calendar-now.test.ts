import { describe, it, expect } from 'vite-plus/test';
import type { ScheduleDayRow } from '$convex/shared/esl_schedule_join';
import {
	buttonLabel,
	currentRowNow,
	isOffTime,
	nextRemainingRow,
	periodNow
} from '$src/routes/esl/schedule/calendar/calendar-now';

function row(overrides: Partial<ScheduleDayRow> & { date: string }): ScheduleDayRow {
	return {
		weekday: 'Wednesday',
		classId: 'class_clil',
		type: 'CLIL',
		cohortGrade: 7,
		period: 7,
		status: 'teaching',
		cause: null,
		badges: [],
		dues: [],
		count: null,
		...overrides
	} as ScheduleDayRow;
}

/** Wednesday 2025-09-03 at a Taipei wall-clock time (`HH:MM`). */
function taipei(clock: string): Date {
	const [hours, minutes] = clock.split(':').map(Number);
	return new Date(Date.UTC(2025, 8, 3, hours - 8, minutes));
}

describe('calendar now', () => {
	it('counts a recess as the period it leads into', () => {
		expect(periodNow(taipei('09:05'))).toBe(2);
		expect(periodNow(taipei('15:06'))).toBe(7);
		expect(periodNow(taipei('16:05'))).toBe(8);
	});

	it('counts lunch as the period after it', () => {
		expect(periodNow(taipei('12:30'))).toBe(5);
	});

	it('opens the morning as P1 at 07:30', () => {
		expect(periodNow(taipei('07:29'))).toBeNull();
		expect(periodNow(taipei('07:30'))).toBe(1);
	});

	it('hands each bell to the period that follows', () => {
		expect(periodNow(taipei('08:10'))).toBe(1);
		expect(periodNow(taipei('09:00'))).toBe(2);
		expect(periodNow(taipei('17:00'))).toBeNull();
	});

	it('finds the class running now across the recess', () => {
		const rows = [row({ date: '2025-09-03', period: 7, classId: 'class_p7' })];

		expect(currentRowNow(rows, taipei('15:06'))?.classId).toBe('class_p7');
	});

	it('ignores a period whose row does not teach', () => {
		const rows = [row({ date: '2025-09-03', period: 7, status: 'off', cause: 'Sports day' })];

		expect(currentRowNow(rows, taipei('15:06'))).toBeNull();
	});

	it('labels the button current only while a class is on', () => {
		const rows = [row({ date: '2025-09-03', period: 7 })];

		expect(buttonLabel(rows, taipei('15:06'))).toBe('Current Class');
		expect(buttonLabel(rows, taipei('12:30'))).toBe('Upcoming Class');
		expect(buttonLabel([], taipei('15:06'))).toBe('Upcoming Class');
	});

	it('offers the next class later today before another day', () => {
		const rows = [
			row({ date: '2025-09-03', period: 8, classId: 'class_p8' }),
			row({ date: '2025-09-05', period: 3, classId: 'class_fri' })
		];

		expect(nextRemainingRow(rows, taipei('15:06'))?.classId).toBe('class_p8');
	});

	it('falls through to the next teaching day when today is done', () => {
		const rows = [
			row({ date: '2025-09-03', period: 6, classId: 'class_p6' }),
			row({ date: '2025-09-05', period: 3, classId: 'class_fri' })
		];

		expect(nextRemainingRow(rows, taipei('16:30'))?.classId).toBe('class_fri');
	});

	it('calls 17:00 the end of the teaching day', () => {
		expect(isOffTime(taipei('16:59'))).toBe(false);
		expect(isOffTime(taipei('17:00'))).toBe(true);
	});
});
