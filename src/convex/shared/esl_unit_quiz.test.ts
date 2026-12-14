import { describe, it, expect } from 'vite-plus/test';
import { mondayOfWeekContaining } from './esl_dates';
import { evenUnitRange } from './esl_events';

describe('even units: the week before the exam plus the exam week days before it', () => {
	it('spans the whole previous week for a Monday exam', () => {
		expect(evenUnitRange('2025-10-13')).toEqual({
			date: '2025-10-06',
			endDate: '2025-10-12'
		});
	});

	it('takes the week before plus the exam week days before a mid-week exam', () => {
		expect(evenUnitRange('2025-10-15')).toEqual({
			date: '2025-10-06',
			endDate: '2025-10-14'
		});
	});

	it('extends through the leading exam-week days for a Friday exam', () => {
		expect(evenUnitRange('2025-10-17')).toEqual({
			date: '2025-10-06',
			endDate: '2025-10-16'
		});
	});

	it('uses calendar days with no weekend shifting', () => {
		const range = evenUnitRange('2025-10-13');
		expect(range.date).toBe('2025-10-06');
		expect(range.endDate).toBe('2025-10-12');
	});

	it('refuses an invalid exam start', () => {
		expect(() => evenUnitRange('not-a-date')).toThrow(/not a valid date/);
	});
});

describe('mondayOfWeekContaining', () => {
	it('resolves the Monday of a mid-week date', () => {
		expect(mondayOfWeekContaining('2025-09-17')).toBe('2025-09-15');
	});

	it('keeps Monday and Friday inputs in their own week', () => {
		expect(mondayOfWeekContaining('2025-09-15')).toBe('2025-09-15');
		expect(mondayOfWeekContaining('2025-09-19')).toBe('2025-09-15');
	});
});
