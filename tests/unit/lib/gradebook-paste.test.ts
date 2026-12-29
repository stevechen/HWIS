import { describe, expect, it } from 'vite-plus/test';
import {
	computeColumnStats,
	computeDiscreteCounts,
	parsePastedScoreColumn,
	parseScoreInput,
	resolveBlockExamAnchor
} from '$lib/esl/gradebook-paste';

describe('parseScoreInput', () => {
	it('treats empty and dash input as a blank score', () => {
		expect(parseScoreInput('')).toEqual({ ok: true, value: null });
		expect(parseScoreInput('   ')).toEqual({ ok: true, value: null });
		expect(parseScoreInput('-')).toEqual({ ok: true, value: null });
		expect(parseScoreInput(' - ')).toEqual({ ok: true, value: null });
	});

	it('accepts boundary scores', () => {
		expect(parseScoreInput('0')).toEqual({ ok: true, value: 0 });
		expect(parseScoreInput('100')).toEqual({ ok: true, value: 100 });
	});

	it('rounds scores to two decimal places', () => {
		expect(parseScoreInput('87.556')).toEqual({ ok: true, value: 87.56 });
		expect(parseScoreInput('87.554')).toEqual({ ok: true, value: 87.55 });
	});

	it('rejects out-of-range and non-numeric input', () => {
		expect(parseScoreInput('-1')).toEqual({
			ok: false,
			error: 'Score must be between 0 and 100.'
		});
		expect(parseScoreInput('101')).toEqual({
			ok: false,
			error: 'Score must be between 0 and 100.'
		});
		expect(parseScoreInput('abc')).toEqual({
			ok: false,
			error: 'Score must be between 0 and 100.'
		});
	});

	it('enforces allowedValues when provided', () => {
		const allowed = [100, 50, 0];
		expect(parseScoreInput('100', allowed)).toEqual({ ok: true, value: 100 });
		expect(parseScoreInput('50', allowed)).toEqual({ ok: true, value: 50 });
		expect(parseScoreInput('0', allowed)).toEqual({ ok: true, value: 0 });
		expect(parseScoreInput('', allowed)).toEqual({ ok: true, value: null });
		expect(parseScoreInput('-', allowed)).toEqual({ ok: true, value: null });

		for (const bad of ['80', '50.5', '50.001', '75', '-1', '101', 'abc']) {
			expect(parseScoreInput(bad, allowed)).toEqual({
				ok: false,
				error: 'Score must be one of 100, 50, 0.'
			});
		}
	});
});

describe('parsePastedScoreColumn', () => {
	it('returns empty results for empty clipboard text', () => {
		expect(parsePastedScoreColumn('')).toEqual({ values: [], invalidLines: [] });
	});

	it('parses LF and CRLF separated lines', () => {
		expect(parsePastedScoreColumn('10\n20\n30')).toEqual({
			values: [10, 20, 30],
			invalidLines: []
		});
		expect(parsePastedScoreColumn('10\r\n20\r\n30\r\n')).toEqual({
			values: [10, 20, 30],
			invalidLines: []
		});
	});

	it('strips a single trailing empty line', () => {
		expect(parsePastedScoreColumn('10\n20\n')).toEqual({
			values: [10, 20],
			invalidLines: []
		});
	});

	it('preserves internal and extra trailing blank lines as null', () => {
		expect(parsePastedScoreColumn('10\n\n20\n')).toEqual({
			values: [10, null, 20],
			invalidLines: []
		});
		expect(parsePastedScoreColumn('10\n20\n\n')).toEqual({
			values: [10, 20, null],
			invalidLines: []
		});
	});

	it('extracts only the first tab-separated cell', () => {
		expect(parsePastedScoreColumn('10\textra\tmore\n20\tcomment\n')).toEqual({
			values: [10, 20],
			invalidLines: []
		});
	});

	it('records invalid lines with their lineIndex and raw cell', () => {
		const result = parsePastedScoreColumn('10\nabc\tignored\n87\tok\n101\n\tnotes\n-1\n30\n');
		expect(result.values).toEqual([10, null, 87, null, null, null, 30]);
		expect(result.invalidLines).toEqual([
			{ lineIndex: 1, raw: 'abc' },
			{ lineIndex: 3, raw: '101' },
			{ lineIndex: 5, raw: '-1' }
		]);
	});

	it('validates pasted columns against allowedValues when provided', () => {
		const allowed = [100, 50, 0];
		expect(parsePastedScoreColumn('100\n50\n\n0\n-\n', allowed)).toEqual({
			values: [100, 50, null, 0, null],
			invalidLines: []
		});
		expect(parsePastedScoreColumn('100\n80\n50.5\n75\n-1\n101\nabc\n0', allowed)).toEqual({
			values: [100, null, null, null, null, null, null, 0],
			invalidLines: [
				{ lineIndex: 1, raw: '80' },
				{ lineIndex: 2, raw: '50.5' },
				{ lineIndex: 3, raw: '75' },
				{ lineIndex: 4, raw: '-1' },
				{ lineIndex: 5, raw: '101' },
				{ lineIndex: 6, raw: 'abc' }
			]
		});
	});
});

describe('computeDiscreteCounts', () => {
	it('counts allowed values, ignores blanks and non-finite values, and tracks legacy scores in otherCount', () => {
		expect(
			computeDiscreteCounts(
				[100, 100, 50, 0, null, undefined, Number.NaN, Number.POSITIVE_INFINITY, 80, 75.5],
				[100, 50, 0]
			)
		).toEqual({
			counts: { 100: 2, 50: 1, 0: 1 },
			otherCount: 2
		});
		expect(computeDiscreteCounts([], [100, 50, 0])).toEqual({
			counts: { 100: 0, 50: 0, 0: 0 },
			otherCount: 0
		});
	});
});

describe('computeColumnStats', () => {
	it('returns null statistics when there are no values', () => {
		expect(computeColumnStats([])).toEqual({
			filled: 0,
			total: 0,
			average: null,
			min: null,
			max: null
		});
	});

	it('returns null statistics when all entries are blank', () => {
		expect(computeColumnStats([null, undefined, null])).toEqual({
			filled: 0,
			total: 3,
			average: null,
			min: null,
			max: null
		});
	});

	it('computes stats for mixed blanks and numbers including zero', () => {
		expect(computeColumnStats([0, null, 100, undefined])).toEqual({
			filled: 2,
			total: 4,
			average: 50,
			min: 0,
			max: 100
		});
	});

	it('ignores non-finite numbers', () => {
		expect(computeColumnStats([10, Number.NaN, Number.POSITIVE_INFINITY, 20])).toEqual({
			filled: 2,
			total: 4,
			average: 15,
			min: 10,
			max: 20
		});
	});

	it('rounds the average to one decimal place', () => {
		expect(computeColumnStats([85, 87, 88])).toEqual({
			filled: 3,
			total: 3,
			average: 86.7,
			min: 85,
			max: 88
		});
	});
});

describe('resolveBlockExamAnchor', () => {
	const block = { key: 'final', endDate: '2026-12-18' };

	it('matches an exam event title on the block end date', () => {
		const events = [
			{ type: 'exam', title: 'Fall Final', date: '2026-12-18' },
			{ type: 'exam', title: 'Other Exam', date: '2026-12-19' }
		];
		expect(resolveBlockExamAnchor(block, events)).toBe('Fall Final');
	});

	it('trims the resolved title and ignores blank titles', () => {
		const events = [
			{ type: 'exam', title: '   ', date: '2026-12-18' },
			{ type: 'exam', title: '  Chemistry Final  ', date: '2026-12-18' }
		];
		expect(resolveBlockExamAnchor(block, events)).toBe('Chemistry Final');
	});

	it('picks the alphabetically first exam title on ties', () => {
		const events = [
			{ type: 'exam', title: 'Geometry Final', date: '2026-12-18' },
			{ type: 'exam', title: 'Algebra Final', date: '2026-12-18' }
		];
		expect(resolveBlockExamAnchor(block, events)).toBe('Algebra Final');
	});

	it('falls back to the block key when no exam event matches', () => {
		const events = [
			{ type: 'holiday', title: 'Winter Break', date: '2026-12-18' },
			{ type: 'exam', title: 'Other Exam', date: '2026-12-19' }
		];
		expect(resolveBlockExamAnchor({ key: 'after-final', endDate: '2026-12-18' }, events)).toBe(
			'after-final'
		);
		expect(resolveBlockExamAnchor({ key: 'semester', endDate: '2026-12-18' }, [])).toBe('semester');
	});

	it('falls back to the block key when matching exams only have blank titles', () => {
		const events = [{ type: 'exam', title: '   ', date: '2026-12-18' }];
		expect(resolveBlockExamAnchor({ key: 'semester', endDate: '2026-12-18' }, events)).toBe(
			'semester'
		);
	});
});
