import { describe, expect, it } from 'vite-plus/test';
import {
	parseDelimitedText,
	parseSetExportJson,
	parseSpreadsheetRows,
	serializeSetExportJson
} from './import_export';

describe('Review Games import/export parser', () => {
	it('parses the real Kahoot Excel template layout (offset row 8 header, multi-correct, blank rows)', () => {
		const kahootRows = [
			[],
			['', 'Quiz template'],
			['', 'Add questions...'],
			['', 'Remember: questions have a limit of 120 characters...'],
			['', 'See an example question below'],
			['', 'Export to .xlsx'],
			[],
			[
				'',
				'Question - max 120 characters',
				'Answer 1 - max 75 characters',
				'Answer 2 - max 75 characters',
				'Answer 3 - max 75 characters',
				'Answer 4 - max 75 characters',
				'Time limit (sec) – 5, 10, 20, 30, 60, 90, 120, or 240 secs',
				'Correct answer(s) - choose at least one'
			],
			[
				1,
				'Which tools export xlsx?',
				'Excel',
				'Google Docs',
				'Numbers',
				'LibreOffice',
				60,
				'1,2,3,4'
			],
			[2, 'Capital of Taiwan?', 'Taipei', 'Kaohsiung', '', '', 20, 1],
			[3, 'No explicit timer?', 'Yes', 'No', '', '', '', 1],
			[4],
			[5, '', '', '', '', '', '', '']
		];

		const result = parseSpreadsheetRows(kahootRows);
		expect(result.detectedFormat).toBe('kahoot');
		expect(result.errors).toEqual([]);
		expect(result.valid).toEqual([
			{
				kind: 'multiple_choice',
				prompt: 'Which tools export xlsx?',
				options: ['Excel', 'Google Docs', 'Numbers', 'LibreOffice'],
				correctIndices: [0, 1, 2, 3],
				timeLimitSec: 60
			},
			{
				kind: 'multiple_choice',
				prompt: 'Capital of Taiwan?',
				options: ['Taipei', 'Kaohsiung'],
				correctIndices: [0],
				timeLimitSec: 20
			},
			{
				kind: 'multiple_choice',
				prompt: 'No explicit timer?',
				options: ['Yes', 'No'],
				correctIndices: [0]
			}
		]);
	});

	it('parses RFC-4180 CSV with quoted commas and letter-based correct answers', () => {
		const csv = [
			'Question,A,B,C,D,Correct,Keep Order',
			'"Which are fruits, not vegetables?",Apple,Carrot,Mango,Onion,"A, C",yes',
			'Bad row,Yes,No,,,Z,no'
		].join('\n');

		const result = parseDelimitedText(csv);
		expect(result.detectedFormat).toBe('mc_table');
		expect(result.valid).toEqual([
			{
				kind: 'multiple_choice',
				prompt: 'Which are fruits, not vegetables?',
				options: ['Apple', 'Carrot', 'Mango', 'Onion'],
				correctIndices: [0, 2],
				keepOptionOrder: true
			}
		]);
		expect(result.errors).toHaveLength(1);
		expect(result.errors[0].rowNumber).toBe(3);
	});

	it('parses tab-separated open prompt paste and mixed typed tables', () => {
		const tsvOpen = ['Question\tModel Answer', 'Say past of go\twent', 'Empty row\t'].join('\n');
		const openRes = parseDelimitedText(tsvOpen);
		expect(openRes.detectedFormat).toBe('open_table');
		expect(openRes.valid).toEqual([
			{ kind: 'open_prompt', prompt: 'Say past of go', modelAnswer: 'went' }
		]);
		expect(openRes.errors).toHaveLength(1);

		const mixed = parseDelimitedText(
			[
				'Type,Question,Option 1,Option 2,Option 3,Correct',
				'mc,2 + 2 = ?,3,4,5,2',
				'open,Name one planet,,,,Mars'
			].join('\n')
		);
		expect(mixed.detectedFormat).toBe('mixed');
		expect(mixed.valid).toEqual([
			{
				kind: 'multiple_choice',
				prompt: '2 + 2 = ?',
				options: ['3', '4', '5'],
				correctIndices: [1]
			},
			{ kind: 'open_prompt', prompt: 'Name one planet', modelAnswer: 'Mars' }
		]);
	});

	it('round-trips versioned JSON v1 exports and rejects invalid payloads', () => {
		const exported = serializeSetExportJson(
			{ title: 'Unit 5', units: [1, 5], tags: ['oxford discover 4', 'speaking'] },
			[
				{
					kind: 'multiple_choice',
					prompt: 'Pick two vowels',
					options: ['A', 'B', 'E'],
					correctIndices: [0, 2],
					keepOptionOrder: true,
					timeLimitSec: 12
				},
				{
					kind: 'open_prompt',
					prompt: 'Give an antonym for hot',
					modelAnswer: 'cold',
					timeLimitSec: 0
				}
			]
		);

		const roundTrip = parseSetExportJson(JSON.stringify(exported));
		expect(roundTrip.errors).toEqual([]);
		expect(roundTrip.valid).toEqual(exported.questions);
		expect(roundTrip.data?.set.units).toEqual([1, 5]);
		expect(roundTrip.data?.set.tags).toEqual(['oxford discover 4', 'speaking']);

		const badTime = parseSetExportJson(
			JSON.stringify({
				version: 1,
				set: { title: 'Bad Time', tags: [] },
				questions: [
					{
						kind: 'open_prompt',
						prompt: 'Prompt?',
						modelAnswer: 'Ans',
						timeLimitSec: '15'
					}
				]
			})
		);
		expect(badTime.valid).toEqual([]);
		expect(badTime.errors).toHaveLength(1);
		expect(badTime.errors[0].message).toContain('Time limit');

		const badVersion = parseSetExportJson(JSON.stringify({ version: 2, questions: [] }));
		expect(badVersion.errors).toHaveLength(1);
		expect(badVersion.errors[0].message).toContain('Unsupported export version');
	});

	it('parses optional Time Limit / Countdown columns and reports invalid values', () => {
		const csv = [
			'Question,A,B,Correct,Time Limit',
			'Quick check?,Yes,No,A,0',
			'With unit?,Yes,No,B,15s',
			'Default timer?,Yes,No,A,',
			'Bad timer?,Yes,No,A,12.5',
			'Out of range?,Yes,No,A,301'
		].join('\n');
		const result = parseDelimitedText(csv);
		expect(result.valid).toEqual([
			{
				kind: 'multiple_choice',
				prompt: 'Quick check?',
				options: ['Yes', 'No'],
				correctIndices: [0],
				timeLimitSec: 0
			},
			{
				kind: 'multiple_choice',
				prompt: 'With unit?',
				options: ['Yes', 'No'],
				correctIndices: [1],
				timeLimitSec: 15
			},
			{
				kind: 'multiple_choice',
				prompt: 'Default timer?',
				options: ['Yes', 'No'],
				correctIndices: [0]
			}
		]);
		expect(result.errors).toHaveLength(2);
		expect(result.errors.map((e) => e.rowNumber)).toEqual([5, 6]);

		const openTsv = [
			'Question\tModel Answer\tCountdown',
			'Describe it\tIt is blue\t25',
			'No timer\tFree answer\t0',
			'Use default\tHello\t'
		].join('\n');
		const openRes = parseDelimitedText(openTsv);
		expect(openRes.detectedFormat).toBe('open_table');
		expect(openRes.errors).toEqual([]);
		expect(openRes.valid).toEqual([
			{ kind: 'open_prompt', prompt: 'Describe it', modelAnswer: 'It is blue', timeLimitSec: 25 },
			{ kind: 'open_prompt', prompt: 'No timer', modelAnswer: 'Free answer', timeLimitSec: 0 },
			{ kind: 'open_prompt', prompt: 'Use default', modelAnswer: 'Hello' }
		]);
	});

	it('keeps column indices aligned when an intermediate option cell is blank', () => {
		const csv = [
			'Question,A,B,C,D,Correct',
			'Which is yellow?,Apple,,Banana,Pear,3',
			'Points at blank?,Apple,,Banana,Pear,2'
		].join('\n');
		const result = parseDelimitedText(csv);
		expect(result.valid).toEqual([
			{
				kind: 'multiple_choice',
				prompt: 'Which is yellow?',
				options: ['Apple', 'Banana', 'Pear'],
				correctIndices: [1]
			}
		]);
		expect(result.errors).toHaveLength(1);
		expect(result.errors[0].message).toContain('empty option');
	});
});
