import { describe, expect, it } from 'vite-plus/test';
import {
	CURRICULUM_UNITS,
	formatTagLabel,
	formatUnitsSummary,
	isPresetBookTag,
	normalizeUnits,
	PRESET_BOOK_TAGS
} from './curriculum';

describe('ESL curriculum book tags & units', () => {
	it('exposes all 16 canonical books and units 1–12', () => {
		expect(PRESET_BOOK_TAGS).toHaveLength(16);
		expect(PRESET_BOOK_TAGS).toContain('oxford discover 1');
		expect(PRESET_BOOK_TAGS).toContain('oxford discover 5');
		expect(PRESET_BOOK_TAGS).toContain('starlight 1 & 2');
		expect(PRESET_BOOK_TAGS).toContain('phonics a & b');
		expect(PRESET_BOOK_TAGS).toContain('speak beginner 3');
		expect(PRESET_BOOK_TAGS).toContain('active intro');
		expect(PRESET_BOOK_TAGS).toContain('stretch starter');
		expect(PRESET_BOOK_TAGS).toContain('stretch 3');
		expect(CURRICULUM_UNITS).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
	});

	it('formats preset book tags with title casing and custom tags with #', () => {
		expect(isPresetBookTag('Oxford Discover 4')).toBe(true);
		expect(isPresetBookTag('midterm')).toBe(false);
		expect(formatTagLabel('oxford discover 4')).toBe('Oxford Discover 4');
		expect(formatTagLabel('stretch starter')).toBe('Stretch Starter');
		expect(formatTagLabel('vocab')).toBe('#vocab');
	});

	it('validates, deduplicates, sorts, and summarizes unit selections', () => {
		expect(normalizeUnits(undefined)).toEqual([]);
		expect(normalizeUnits([3, 1, 2, 2])).toEqual([1, 2, 3]);
		expect(() => normalizeUnits([0])).toThrow('1 to 12');
		expect(() => normalizeUnits([13])).toThrow('1 to 12');
		expect(() => normalizeUnits([1.5])).toThrow('1 to 12');

		expect(formatUnitsSummary([])).toBe('');
		expect(formatUnitsSummary([3])).toBe('Unit 3');
		expect(formatUnitsSummary([1, 2, 3])).toBe('Units 1–3');
		expect(formatUnitsSummary([1, 2, 5, 6, 9])).toBe('Units 1–2, 5–6, 9');
	});
});
