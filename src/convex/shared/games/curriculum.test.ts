import { describe, expect, it } from 'vite-plus/test';
import {
	CURRICULUM_UNITS,
	curriculumBookForClass,
	formatTagLabel,
	formatUnitsSummary,
	isPresetBookTag,
	isPresetTopicTag,
	normalizeUnits,
	PRESET_BOOK_TAGS,
	PRESET_TOPIC_TAGS
} from './curriculum';

describe('ESL curriculum book tags & units', () => {
	it('exposes all 17 canonical books and units 1–12', () => {
		expect(PRESET_BOOK_TAGS).toHaveLength(17);
		expect(PRESET_BOOK_TAGS).toContain('oxford discover 1');
		expect(PRESET_BOOK_TAGS).toContain('oxford discover 5');
		expect(PRESET_BOOK_TAGS).toContain('starlight 1 & 2');
		expect(PRESET_BOOK_TAGS).toContain('phonics a & b');
		expect(PRESET_BOOK_TAGS).toContain('speak beginner 3');
		expect(PRESET_BOOK_TAGS).toContain('active intro');
		expect(PRESET_BOOK_TAGS).toContain('stretch starter');
		expect(PRESET_BOOK_TAGS).toContain('stretch 3');
		expect(PRESET_BOOK_TAGS).toContain('voices!');
		expect(CURRICULUM_UNITS).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
	});

	it('maps every ESL grade, level, and class type to its canonical textbook', () => {
		expect(curriculumBookForClass({ grade: 7, level: 'Pre-Elementary', classType: 'CLIL' })).toBe(
			'Starlight 1 & 2'
		);
		expect(curriculumBookForClass({ grade: 7, level: 'Elementary', classType: 'CLIL' })).toBe(
			'Oxford Discover 1'
		);
		expect(curriculumBookForClass({ grade: 7, level: 'Basic', classType: 'CLIL' })).toBe(
			'Oxford Discover 2'
		);
		expect(curriculumBookForClass({ grade: 7, level: 'Intermediate', classType: 'CLIL' })).toBe(
			'Oxford Discover 3'
		);
		expect(curriculumBookForClass({ grade: 7, level: 'Advanced', classType: 'CLIL' })).toBe(
			'Oxford Discover 4'
		);

		expect(curriculumBookForClass({ grade: 7, level: 'Pre-Elementary', classType: 'Comm' })).toBe(
			'Phonics A & B'
		);
		expect(curriculumBookForClass({ grade: 7, level: 'Elementary', classType: 'Comm' })).toBe(
			'Speak Beginner 3'
		);
		expect(curriculumBookForClass({ grade: 7, level: 'Basic', classType: 'Comm' })).toBe('Speak 1');
		expect(curriculumBookForClass({ grade: 7, level: 'Intermediate', classType: 'Comm' })).toBe(
			'Active Intro'
		);
		expect(curriculumBookForClass({ grade: 7, level: 'Advanced', classType: 'Comm' })).toBe(
			'Active 1'
		);

		expect(curriculumBookForClass({ grade: 8, level: 'Pre-Elementary', classType: 'CLIL' })).toBe(
			'Oxford Discover 1'
		);
		expect(curriculumBookForClass({ grade: 8, level: 'Elementary', classType: 'CLIL' })).toBe(
			'Oxford Discover 2'
		);
		expect(curriculumBookForClass({ grade: 8, level: 'Basic', classType: 'CLIL' })).toBe(
			'Oxford Discover 3'
		);
		expect(curriculumBookForClass({ grade: 8, level: 'Intermediate', classType: 'CLIL' })).toBe(
			'Oxford Discover 4'
		);
		expect(curriculumBookForClass({ grade: 8, level: 'Advanced', classType: 'CLIL' })).toBe(
			'Oxford Discover 5'
		);

		expect(curriculumBookForClass({ grade: 8, level: 'Pre-Elementary', classType: 'Comm' })).toBe(
			'Speak Beginner 3'
		);
		expect(curriculumBookForClass({ grade: 8, level: 'Elementary', classType: 'Comm' })).toBe(
			'Speak 1'
		);
		expect(curriculumBookForClass({ grade: 8, level: 'Basic', classType: 'Comm' })).toBe(
			'Active Intro'
		);
		expect(curriculumBookForClass({ grade: 8, level: 'Intermediate', classType: 'Comm' })).toBe(
			'Active 1'
		);
		expect(curriculumBookForClass({ grade: 8, level: 'Advanced', classType: 'Comm' })).toBe(
			'Active 2'
		);

		expect(curriculumBookForClass({ grade: 9, level: 'Pre-Elementary', classType: 'G9' })).toBe(
			'Active Intro'
		);
		expect(curriculumBookForClass({ grade: 9, level: 'Elementary', classType: 'G9' })).toBe(
			'Stretch Starter'
		);
		expect(curriculumBookForClass({ grade: 9, level: 'Basic', classType: 'G9' })).toBe('Stretch 1');
		expect(curriculumBookForClass({ grade: 9, level: 'Intermediate', classType: 'G9' })).toBe(
			'Stretch 2'
		);
		expect(curriculumBookForClass({ grade: 9, level: 'Advanced', classType: 'G9' })).toBe(
			'Stretch 3'
		);

		expect(curriculumBookForClass({ grade: 10, level: 'A', classType: 'H10A' })).toBe('Voices!');
		expect(curriculumBookForClass({ grade: 10, level: null, classType: 'H10B' })).toBe('Voices!');

		// Level aliases
		expect(curriculumBookForClass({ grade: 8, level: 'ele', classType: 'CLIL' })).toBe(
			'Oxford Discover 2'
		);
		expect(curriculumBookForClass({ grade: 7, level: 'int', classType: 'Comm' })).toBe(
			'Active Intro'
		);
		expect(curriculumBookForClass({ grade: 7, level: 'pre-ele', classType: 'CLIL' })).toBe(
			'Starlight 1 & 2'
		);

		// Unknown/missing level returns null for junior classes
		expect(curriculumBookForClass({ grade: 8, level: 'Unknown', classType: 'CLIL' })).toBeNull();
		expect(curriculumBookForClass({ grade: 7, level: null, classType: 'Comm' })).toBeNull();
	});

	it('formats preset book and topic tags with title casing and custom tags with #', () => {
		expect(isPresetBookTag('Oxford Discover 4')).toBe(true);
		expect(isPresetBookTag('midterm')).toBe(false);
		expect(formatTagLabel('oxford discover 4')).toBe('Oxford Discover 4');
		expect(formatTagLabel('stretch starter')).toBe('Stretch Starter');
		expect(formatTagLabel('voices!')).toBe('Voices!');
		expect(formatTagLabel('grammar')).toBe('Grammar');
		expect(formatTagLabel('writing/word study')).toBe('Writing/Word Study');
		expect(formatTagLabel('midterm')).toBe('#midterm');
	});

	it('exposes preset topic tags and identifies them canonically', () => {
		expect(PRESET_TOPIC_TAGS).toEqual(['grammar', 'vocab', 'writing/word study']);
		expect(isPresetTopicTag('Grammar')).toBe(true);
		expect(isPresetTopicTag('vocab')).toBe(true);
		expect(isPresetTopicTag('writing/word study')).toBe(true);
		expect(isPresetTopicTag('midterm')).toBe(false);
		expect(formatTagLabel('vocab')).toBe('Vocab');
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
