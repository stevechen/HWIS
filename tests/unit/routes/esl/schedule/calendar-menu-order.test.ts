import { describe, it, expect } from 'vite-plus/test';
import { sortClassOptions } from '$src/routes/esl/schedule/calendar/calendar-weeks';

function option(name: string, type: string) {
	return { id: `${name}-${type}`, name, type };
}

function names(options: readonly { name: string }[]) {
	return options.map((entry) => entry.name);
}

describe('sortClassOptions (class menu order)', () => {
	it('sorts by grade, then level, then class number', () => {
		const sorted = sortClassOptions([
			option('H101A', 'H10A'),
			option('G9 Basic 3', 'G9'),
			option('G8 Advanced 3 Comm', 'Comm'),
			option('G7 Elementary 1 Comm', 'Comm'),
			option('G7 Pre-Elementary 1 CLIL', 'CLIL')
		]);

		expect(names(sorted)).toEqual([
			'G7 Pre-Elementary 1 CLIL',
			'G7 Elementary 1 Comm',
			'G8 Advanced 3 Comm',
			'G9 Basic 3',
			'H101A'
		]);
	});

	it('follows the official easiest-first level order', () => {
		const sorted = sortClassOptions([
			option('G7 Advanced 1 CLIL', 'CLIL'),
			option('G7 Intermediate 1 CLIL', 'CLIL'),
			option('G7 Basic 1 CLIL', 'CLIL'),
			option('G7 Elementary 1 CLIL', 'CLIL'),
			option('G7 Pre-Elementary 1 CLIL', 'CLIL')
		]);

		expect(names(sorted)).toEqual([
			'G7 Pre-Elementary 1 CLIL',
			'G7 Elementary 1 CLIL',
			'G7 Basic 1 CLIL',
			'G7 Intermediate 1 CLIL',
			'G7 Advanced 1 CLIL'
		]);
	});

	it('orders grade 10 by class number, then section', () => {
		const sorted = sortClassOptions([
			option('H102A', 'H10A'),
			option('H101B', 'H10B'),
			option('H101A', 'H10A')
		]);

		expect(names(sorted)).toEqual(['H101A', 'H101B', 'H102A']);
	});

	it('puts the CLIL lesson before Comm within one cohort', () => {
		const sorted = sortClassOptions([
			option('G7 Elementary 1 Comm', 'Comm'),
			option('G7 Elementary 1 CLIL', 'CLIL')
		]);

		expect(names(sorted)).toEqual(['G7 Elementary 1 CLIL', 'G7 Elementary 1 Comm']);
	});

	it('puts hand-renamed names last, keeping their relative order', () => {
		const sorted = sortClassOptions([
			option('G7-CLIL', 'CLIL'),
			option('H101A', 'H10A'),
			option('G7 Elementary 1 CLIL', 'CLIL'),
			option('G7-Comm', 'Comm')
		]);

		expect(names(sorted)).toEqual(['G7 Elementary 1 CLIL', 'H101A', 'G7-CLIL', 'G7-Comm']);
	});

	it('leaves the caller’s array untouched', () => {
		const input = [option('G8 Elementary 1 CLIL', 'CLIL'), option('G7 Elementary 1 CLIL', 'CLIL')];

		sortClassOptions(input);

		expect(names(input)).toEqual(['G8 Elementary 1 CLIL', 'G7 Elementary 1 CLIL']);
	});
});
