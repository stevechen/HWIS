import { describe, expect, it } from 'vite-plus/test';
import type { Id } from '$convex/_generated/dataModel';
import { parseWholeNumberInRange } from '$lib/games/number-input';
import {
	buildSaveQuestionPayload,
	createDraftQuestion,
	importedToDraft,
	parseQuestionTimeLimit,
	questionToDraft,
	serializeDraftSnapshot,
	validateDraftSet,
	type LoadedQuestionDetail,
	type SetDraftMeta
} from '$lib/games/set-editor-draft';

const INVALID_TIME_LIMIT_MESSAGE =
	'Countdown must be a whole number from 0 to 300 seconds (0 = Off).';

function makeLoadedQuestion(overrides: Partial<LoadedQuestionDetail> = {}): LoadedQuestionDetail {
	return {
		_id: 'q_1' as Id<'game_questions'>,
		order: 0,
		kind: 'multiple_choice',
		prompt: 'Past tense of eat?',
		options: ['eated', 'ate', 'eaten'],
		correctIndices: [1],
		keepOptionOrder: false,
		modelAnswer: undefined,
		imageStorageId: undefined,
		imageUrl: undefined,
		timeLimitSec: undefined,
		updatedAt: 1000,
		...overrides
	};
}

function makeMeta(overrides: Partial<SetDraftMeta> = {}): SetDraftMeta {
	return {
		title: 'Unit 2 Verbs',
		description: 'Past tense practice',
		visibility: 'private',
		units: [2],
		tags: ['grammar'],
		...overrides
	};
}

describe('number-input', () => {
	it('parses trimmed whole numbers within the inclusive range', () => {
		expect(parseWholeNumberInRange('12', 0, 36)).toEqual({ ok: true, value: 12 });
		expect(parseWholeNumberInRange('  1  ', 1, 36)).toEqual({ ok: true, value: 1 });
		expect(parseWholeNumberInRange('36', 1, 36)).toEqual({ ok: true, value: 36 });
		expect(parseWholeNumberInRange('0', 0, 300)).toEqual({ ok: true, value: 0 });
	});

	it('rejects blanks, non-digits, decimals, and out-of-range values', () => {
		for (const raw of ['', '   ', '-1', '1.5', '1e2', 'abc', '12abc', '0']) {
			expect(parseWholeNumberInRange(raw, 1, 36)).toEqual({ ok: false });
		}
		expect(parseWholeNumberInRange('37', 1, 36)).toEqual({ ok: false });
		expect(parseWholeNumberInRange('301', 0, 300)).toEqual({ ok: false });
	});
});

describe('parseQuestionTimeLimit', () => {
	it('treats blank input as the default timer', () => {
		expect(parseQuestionTimeLimit('')).toEqual({ ok: true, value: undefined });
		expect(parseQuestionTimeLimit('   ')).toEqual({ ok: true, value: undefined });
	});

	it('parses whole-second values including 0 (off) and the maximum', () => {
		expect(parseQuestionTimeLimit('0')).toEqual({ ok: true, value: 0 });
		expect(parseQuestionTimeLimit(' 15 ')).toEqual({ ok: true, value: 15 });
		expect(parseQuestionTimeLimit('300')).toEqual({ ok: true, value: 300 });
	});

	it('rejects invalid countdown values with the shared message', () => {
		for (const raw of ['-1', '1.5', 'abc', '1e2', '301']) {
			expect(parseQuestionTimeLimit(raw)).toEqual({
				ok: false,
				message: INVALID_TIME_LIMIT_MESSAGE
			});
		}
	});
});

describe('createDraftQuestion', () => {
	it('owns fresh default arrays and values for each draft', () => {
		const first = createDraftQuestion('multiple_choice', { localId: 'draft-1' });
		const second = createDraftQuestion('multiple_choice', { localId: 'draft-2' });

		expect(first).toMatchObject({
			kind: 'multiple_choice',
			localId: 'draft-1',
			prompt: '',
			options: ['Option A', 'Option B', 'Option C'],
			correctIndices: [0],
			keepOptionOrder: false,
			modelAnswer: '',
			timeLimitInput: ''
		});
		expect(first.options).not.toBe(second.options);
		expect(first.correctIndices).not.toBe(second.correctIndices);

		first.options.push('Option D');
		first.correctIndices.push(2);
		expect(second.options).toEqual(['Option A', 'Option B', 'Option C']);
		expect(second.correctIndices).toEqual([0]);
	});

	it('copies provided option and correct-index arrays', () => {
		const options = ['Yes', 'No'];
		const correctIndices = [1];
		const draft = createDraftQuestion('multiple_choice', {
			localId: 'draft-1',
			prompt: 'Ready?',
			options,
			correctIndices,
			keepOptionOrder: true
		});

		options.push('Maybe');
		correctIndices.push(0);

		expect(draft).toMatchObject({
			kind: 'multiple_choice',
			prompt: 'Ready?',
			options: ['Yes', 'No'],
			correctIndices: [1],
			keepOptionOrder: true
		});
	});
});

describe('questionToDraft', () => {
	it('uses the persisted question id as localId and maps every loaded field', () => {
		const draft = questionToDraft(
			makeLoadedQuestion({
				_id: 'q_9' as Id<'game_questions'>,
				prompt: 'Past tense of eat?',
				options: ['eated', 'ate'],
				correctIndices: [1],
				keepOptionOrder: true,
				imageStorageId: 'storage_1' as Id<'_storage'>,
				imageUrl: 'https://example.test/image.png',
				timeLimitSec: 15
			})
		);

		expect(draft).toMatchObject({
			localId: 'q_9',
			questionId: 'q_9',
			kind: 'multiple_choice',
			prompt: 'Past tense of eat?',
			options: ['eated', 'ate'],
			correctIndices: [1],
			keepOptionOrder: true,
			imageStorageId: 'storage_1',
			imageUrl: 'https://example.test/image.png',
			timeLimitInput: '15'
		});
	});

	it('falls back to defaults for sparse open-prompt questions', () => {
		const draft = questionToDraft(
			makeLoadedQuestion({
				_id: 'q_open' as Id<'game_questions'>,
				kind: 'open_prompt',
				prompt: 'Use "never" in a sentence.',
				options: undefined,
				correctIndices: undefined,
				keepOptionOrder: undefined,
				modelAnswer: 'I never eat broccoli.',
				timeLimitSec: undefined
			})
		);

		expect(draft).toMatchObject({
			localId: 'q_open',
			questionId: 'q_open',
			kind: 'open_prompt',
			options: ['Option A', 'Option B', 'Option C'],
			correctIndices: [0],
			keepOptionOrder: false,
			modelAnswer: 'I never eat broccoli.',
			timeLimitInput: ''
		});
	});
});

describe('importedToDraft', () => {
	it('maps an imported multiple-choice question and copies its arrays', () => {
		const options = ['tiny', 'large', 'slow'];
		const correctIndices = [1];
		const draft = importedToDraft(
			{
				kind: 'multiple_choice',
				prompt: 'Synonym for big?',
				options,
				correctIndices,
				keepOptionOrder: true,
				timeLimitSec: 30
			},
			'draft-1'
		);

		options.push('huge');
		correctIndices.push(2);

		expect(draft).toMatchObject({
			localId: 'draft-1',
			kind: 'multiple_choice',
			prompt: 'Synonym for big?',
			options: ['tiny', 'large', 'slow'],
			correctIndices: [1],
			keepOptionOrder: true,
			modelAnswer: '',
			timeLimitInput: '30'
		});
	});

	it('maps an imported open prompt with default option scaffolding', () => {
		const draft = importedToDraft(
			{
				kind: 'open_prompt',
				prompt: 'Explain the rule.',
				modelAnswer: 'Add -ed.'
			},
			'draft-2'
		);

		expect(draft).toMatchObject({
			localId: 'draft-2',
			kind: 'open_prompt',
			prompt: 'Explain the rule.',
			options: ['Option A', 'Option B', 'Option C'],
			correctIndices: [0],
			keepOptionOrder: false,
			modelAnswer: 'Add -ed.',
			timeLimitInput: ''
		});
	});
});

describe('serializeDraftSnapshot', () => {
	it('serializes a canonical snapshot with trimmed timer input and nullable ids', () => {
		const meta = makeMeta();
		const question = createDraftQuestion('multiple_choice', {
			localId: 'draft-1',
			questionId: 'q_1' as Id<'game_questions'>,
			prompt: 'Past tense of eat?',
			options: ['eated', 'ate'],
			correctIndices: [1],
			timeLimitInput: ' 15 '
		});

		const snapshot = serializeDraftSnapshot(meta, [question]);

		expect(JSON.parse(snapshot)).toEqual({
			title: 'Unit 2 Verbs',
			description: 'Past tense practice',
			visibility: 'private',
			units: [2],
			tags: ['grammar'],
			questions: [
				{
					questionId: 'q_1',
					kind: 'multiple_choice',
					prompt: 'Past tense of eat?',
					options: ['eated', 'ate'],
					correctIndices: [1],
					keepOptionOrder: false,
					modelAnswer: '',
					imageStorageId: null,
					timeLimitInput: '15'
				}
			]
		});
		expect(serializeDraftSnapshot(meta, [question])).toBe(snapshot);
		expect(serializeDraftSnapshot({ ...meta, title: 'Changed' }, [question])).not.toBe(snapshot);
		expect(serializeDraftSnapshot(meta, [{ ...question, prompt: 'Changed' }])).not.toBe(snapshot);
	});
});

describe('validateDraftSet', () => {
	it('accepts a valid set with one book tag and a topic tag', () => {
		const question = createDraftQuestion('multiple_choice', {
			localId: 'draft-1',
			prompt: 'Pick one',
			timeLimitInput: '0'
		});

		expect(
			validateDraftSet(makeMeta({ tags: ['oxford discover 3', 'grammar'] }), [question])
		).toEqual({ formError: '', questionErrors: {} });
	});

	it('validates set title and book-tag count with title taking precedence', () => {
		expect(validateDraftSet(makeMeta({ title: '   ' }), []).formError).toBe(
			'Question set title is required.'
		);
		expect(
			validateDraftSet(makeMeta({ tags: ['oxford discover 3', 'voices!'] }), []).formError
		).toBe('A question set can have at most one book tag.');
		expect(
			validateDraftSet(makeMeta({ title: '', tags: ['oxford discover 3', 'voices!'] }), [])
				.formError
		).toBe('Question set title is required.');
	});

	it('collects per-question errors and summarizes the first one', () => {
		const result = validateDraftSet(makeMeta(), [
			createDraftQuestion('open_prompt', { localId: 'bad-prompt', modelAnswer: 'Answer' }),
			createDraftQuestion('multiple_choice', {
				localId: 'bad-timer',
				prompt: 'Pick one',
				timeLimitInput: '301'
			}),
			createDraftQuestion('multiple_choice', {
				localId: 'few-options',
				prompt: 'Pick one',
				options: ['Only one'],
				correctIndices: [0]
			}),
			createDraftQuestion('multiple_choice', {
				localId: 'empty-option',
				prompt: 'Pick one',
				options: ['Yes', ''],
				correctIndices: [0]
			}),
			createDraftQuestion('multiple_choice', {
				localId: 'no-correct',
				prompt: 'Pick one',
				correctIndices: [5]
			}),
			createDraftQuestion('open_prompt', { localId: 'empty-model', prompt: 'Explain' })
		]);

		expect(result.formError).toBe(
			'Please fix the highlighted question errors (Question 1: Question prompt is required.).'
		);
		expect(result.questionErrors).toEqual({
			'bad-prompt': 'Question prompt is required.',
			'bad-timer': INVALID_TIME_LIMIT_MESSAGE,
			'few-options': 'Multiple choice questions need 2–4 options.',
			'empty-option': 'Option 2 cannot be empty.',
			'no-correct': 'Select at least one correct answer.',
			'empty-model': 'Model answer is required for open prompt questions.'
		});
	});

	it('reports only question errors when the set metadata is valid', () => {
		const result = validateDraftSet(makeMeta(), [
			createDraftQuestion('open_prompt', { localId: 'draft-2', prompt: 'Explain' })
		]);

		expect(result.formError).toBe(
			'Please fix the highlighted question errors (Question 1: Model answer is required for open prompt questions.).'
		);
		expect(result.questionErrors).toEqual({
			'draft-2': 'Model answer is required for open prompt questions.'
		});
	});
});

describe('buildSaveQuestionPayload', () => {
	it('builds a trimmed multiple-choice payload with optional ids and timer', () => {
		const payload = buildSaveQuestionPayload(
			createDraftQuestion('multiple_choice', {
				localId: 'draft-1',
				questionId: 'q_1' as Id<'game_questions'>,
				prompt: '  Past tense of eat?  ',
				options: [' eated ', ' ate', 'eaten '],
				correctIndices: [2, 1, 1],
				keepOptionOrder: true,
				imageStorageId: 'storage_1' as Id<'_storage'>,
				timeLimitInput: ' 15 '
			})
		);

		expect(payload).toEqual({
			questionId: 'q_1',
			kind: 'multiple_choice',
			prompt: 'Past tense of eat?',
			options: ['eated', 'ate', 'eaten'],
			correctIndices: [1, 2],
			keepOptionOrder: true,
			imageStorageId: 'storage_1',
			timeLimitSec: 15
		});
	});

	it('builds a trimmed open-prompt payload and omits absent optional fields', () => {
		const payload = buildSaveQuestionPayload(
			createDraftQuestion('open_prompt', {
				localId: 'draft-2',
				prompt: '  Explain.  ',
				modelAnswer: '  Because.  '
			})
		);

		expect(payload).toEqual({
			kind: 'open_prompt',
			prompt: 'Explain.',
			modelAnswer: 'Because.'
		});
		expect('questionId' in payload).toBe(false);
		expect('imageStorageId' in payload).toBe(false);
		expect('timeLimitSec' in payload).toBe(false);
	});

	it('preserves an explicit 0-second timer and omits invalid timers', () => {
		const offPayload = buildSaveQuestionPayload(
			createDraftQuestion('open_prompt', {
				localId: 'draft-3',
				prompt: 'Explain.',
				modelAnswer: 'Because.',
				timeLimitInput: '0'
			})
		);
		expect(offPayload).toMatchObject({ timeLimitSec: 0 });

		const invalidTimerPayload = buildSaveQuestionPayload(
			createDraftQuestion('open_prompt', {
				localId: 'draft-4',
				prompt: 'Explain.',
				modelAnswer: 'Because.',
				timeLimitInput: '301'
			})
		);
		expect('timeLimitSec' in invalidTimerPayload).toBe(false);
	});
});
