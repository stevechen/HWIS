import { page } from 'vite-plus/test/browser';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vite-plus/test';
import { render } from 'vitest-browser-svelte';
import { createConvexQueryRouter, queryResult } from '../../../mocks/convex';
import type { SaveQuestionPayload, SaveSetArgs } from '$lib/games/set-editor-draft';

type MutationArgs = SaveSetArgs | { setId: string };
type BeforeNavigateCallback = (navigation: { cancel: () => void }) => void;

const mockUseQuery = vi.fn();
const mockMutation = vi.fn<(ref: unknown, args: MutationArgs) => Promise<unknown>>();
const mockQuery = vi.fn();
const mockGoto = vi.fn();
const mockBeforeNavigate = vi.fn<(cb: BeforeNavigateCallback) => void>();
let mockPageUrl = new URL('http://localhost/esl/games/sets/set_1');

vi.mock('$app/state', () => ({
	page: {
		params: { setId: 'set_1' },
		get url() {
			return mockPageUrl;
		}
	}
}));

vi.mock('$app/navigation', () => ({
	goto: (...args: unknown[]) => mockGoto(...args),
	beforeNavigate: (...args: Parameters<typeof mockBeforeNavigate>) => mockBeforeNavigate(...args)
}));

vi.mock('convex-svelte', () => ({
	useQuery: (...args: unknown[]) => mockUseQuery(...args),
	useConvexClient: vi.fn(() => ({
		mutation: (...args: Parameters<typeof mockMutation>) => mockMutation(...args),
		query: (...args: unknown[]) => mockQuery(...args)
	}))
}));

import SetEditorPage from '$src/routes/esl/games/sets/[setId]/+page.svelte';

const editableData = {
	set: {
		_id: 'set_1',
		title: 'Unit 2 Verbs',
		description: 'Past tense practice',
		visibility: 'private' as const,
		units: [2],
		tags: ['oxford discover 3', 'grammar'],
		questionCount: 2,
		ownerId: 'u_1',
		authorName: 'Alice Teacher',
		canEdit: true,
		isOwner: true,
		createdAt: 1000,
		updatedAt: 2000
	},
	questions: [
		{
			_id: 'q_1',
			order: 0,
			kind: 'multiple_choice' as const,
			prompt: 'Past tense of eat?',
			options: ['eated', 'ate', 'eaten'],
			correctIndices: [1],
			keepOptionOrder: false,
			updatedAt: 1000
		},
		{
			_id: 'q_2',
			order: 1,
			kind: 'open_prompt' as const,
			prompt: 'Use "never" in a sentence.',
			modelAnswer: 'I never eat broccoli.',
			updatedAt: 1000
		}
	]
};

function lastSavedQuestions(): SaveQuestionPayload[] {
	const args = mockMutation.mock.calls.at(-1)?.[1];
	if (!args || !('questions' in args)) return [];
	return args.questions;
}

describe('Question Set Editor page', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockPageUrl = new URL('http://localhost/esl/games/sets/set_1');
		mockMutation.mockResolvedValue({ setId: 'set_1', questionCount: 2 });
		mockQuery.mockResolvedValue({
			version: 1,
			set: { title: 'Unit 2 Verbs', tags: ['grammar'] },
			questions: []
		});
		mockUseQuery.mockImplementation(
			createConvexQueryRouter({
				'games/sets:getSetWithQuestions': queryResult(editableData)
			})
		);
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('uses a single page-level save action with no Save Details or per-card Save Changes buttons', async () => {
		render(SetEditorPage);

		await expect.element(page.getByText('Questions (2)')).toBeInTheDocument();
		await expect
			.element(page.getByRole('button', { name: 'Save Details' }))
			.not.toBeInTheDocument();
		await expect
			.element(page.getByRole('button', { name: 'Save Changes' }))
			.not.toBeInTheDocument();
		await expect.element(page.getByTestId('set-editor.save-top')).toBeInTheDocument();
		await expect.element(page.getByTestId('set-editor.save-bottom')).toBeInTheDocument();
	});

	it('edits the whole set as one draft and saves atomically with the full payload', async () => {
		render(SetEditorPage);

		await expect.element(page.getByText('Questions (2)')).toBeInTheDocument();

		await page.getByLabelText('Title').fill('Updated Unit 2 Verbs');
		await page.getByTestId('set-editor.toggle-visibility').click();
		await expect
			.element(page.getByTestId('set-editor.visibility-badge'))
			.toHaveTextContent('Shared with ESL');

		await page.getByRole('button', { name: 'Voices!' }).click();
		await expect
			.element(page.getByTestId('book-pill-oxford-discover-3'))
			.toHaveAttribute('aria-pressed', 'false');
		await page.getByTestId('topic-pill-vocab').click();
		await page.getByTestId('unit-checkbox-3').click();

		const q1Timer = page.getByLabelText('Question 1 countdown seconds');
		await q1Timer.fill('15');
		await page.getByRole('checkbox', { name: 'Mark option A correct' }).click();
		await page.getByRole('checkbox', { name: 'Keep option order' }).click();

		await page.getByRole('button', { name: 'Move question 1 down' }).click();
		await expect
			.element(page.getByLabelText('Prompt').first())
			.toHaveValue('Use "never" in a sentence.');

		await page.getByTestId('set-editor.add-mc').click();
		await page.getByTestId('set-editor.add-open').click();
		await expect.element(page.getByText('Questions (4)')).toBeInTheDocument();

		await page.getByRole('button', { name: 'Delete question 4' }).click();
		await expect.element(page.getByText('Questions (3)')).toBeInTheDocument();

		await page.getByTestId('set-editor.bulk-import').click();
		await page
			.getByTestId('bulk-import.textarea')
			.fill(['Question,A,B,C,Correct', 'Synonym for big?,tiny,large,slow,B'].join('\n'));
		await expect
			.element(page.getByTestId('bulk-import.preview').getByText('Synonym for big?'))
			.toBeInTheDocument();
		await page.getByTestId('bulk-import.confirm').click();
		await expect.element(page.getByText('Questions (4)')).toBeInTheDocument();

		await expect
			.element(page.getByTestId('set-editor.unsaved-badge'))
			.toHaveTextContent('Unsaved changes');
		expect(mockMutation).not.toHaveBeenCalled();

		const expectedPayload = {
			setId: 'set_1',
			title: 'Updated Unit 2 Verbs',
			description: 'Past tense practice',
			visibility: 'shared',
			units: [2, 3],
			tags: ['grammar', 'voices!', 'vocab'],
			questions: [
				{
					questionId: 'q_2',
					kind: 'open_prompt',
					prompt: 'Use "never" in a sentence.',
					modelAnswer: 'I never eat broccoli.'
				},
				{
					questionId: 'q_1',
					kind: 'multiple_choice',
					prompt: 'Past tense of eat?',
					options: ['eated', 'ate', 'eaten'],
					correctIndices: [0, 1],
					keepOptionOrder: true,
					timeLimitSec: 15
				},
				{
					kind: 'multiple_choice',
					prompt: 'New multiple-choice question',
					options: ['Option A', 'Option B', 'Option C'],
					correctIndices: [0],
					keepOptionOrder: false
				},
				{
					kind: 'multiple_choice',
					prompt: 'Synonym for big?',
					options: ['tiny', 'large', 'slow'],
					correctIndices: [1],
					keepOptionOrder: false
				}
			]
		};

		await page.getByTestId('set-editor.save-top').click();
		await vi.waitFor(() => {
			expect(mockMutation).toHaveBeenCalledTimes(1);
		});
		expect(mockMutation).toHaveBeenCalledWith(expect.anything(), expectedPayload);
		await expect.element(page.getByTestId('set-editor.saved-notice')).toBeInTheDocument();
		await expect.element(page.getByTestId('set-editor.unsaved-badge')).not.toBeInTheDocument();
	});

	it('queues bulk-imported rows into the local draft until page-level save', async () => {
		render(SetEditorPage);

		await expect.element(page.getByText('Questions (2)')).toBeInTheDocument();
		await page.getByTestId('set-editor.bulk-import').click();
		await page
			.getByTestId('bulk-import.textarea')
			.fill(
				[
					'Question,A,B,C,Correct',
					'Synonym for big?,tiny,large,slow,B',
					'Invalid row,yes,no,,Z'
				].join('\n')
			);

		await expect
			.element(page.getByTestId('bulk-import.format'))
			.toHaveTextContent('Multiple Choice Table');
		await expect
			.element(page.getByTestId('bulk-import.preview').getByText('Synonym for big?'))
			.toBeInTheDocument();
		await expect
			.element(page.getByTestId('bulk-import.errors').getByText('Row 3'))
			.toBeInTheDocument();

		await page.getByTestId('bulk-import.confirm').click();
		await expect.element(page.getByText('Questions (3)')).toBeInTheDocument();
		expect(mockMutation).not.toHaveBeenCalled();
		await expect.element(page.getByTestId('set-editor.unsaved-badge')).toBeInTheDocument();
	});

	it('triggers the JSON export query from the editor header when clean', async () => {
		render(SetEditorPage);

		await expect.element(page.getByText('Questions (2)')).toBeInTheDocument();
		await page.getByTestId('set-editor.export-json').click();
		await vi.waitFor(() => {
			expect(mockQuery).toHaveBeenCalledWith(expect.anything(), { setId: 'set_1' });
		});
	});

	it('guards dirty export, beforeNavigate, and beforeunload until confirmed', async () => {
		const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);
		render(SetEditorPage);

		await expect.element(page.getByText('Questions (2)')).toBeInTheDocument();
		await page.getByLabelText('Title').fill('Dirty title');
		await expect.element(page.getByTestId('set-editor.unsaved-badge')).toBeInTheDocument();

		await page.getByTestId('set-editor.export-json').click();
		expect(confirmSpy).toHaveBeenCalled();
		expect(mockQuery).not.toHaveBeenCalled();

		const navCallback = mockBeforeNavigate.mock.calls[0]?.[0];
		expect(typeof navCallback).toBe('function');
		const navigation = { cancel: vi.fn() };
		navCallback?.(navigation);
		expect(navigation.cancel).toHaveBeenCalledTimes(1);

		const beforeUnload = new Event('beforeunload', { cancelable: true });
		window.dispatchEvent(beforeUnload);
		expect(beforeUnload.defaultPrevented).toBe(true);
	});

	it('displays default 10s/20s timer badges and saves custom, off (0), and default countdowns', async () => {
		render(SetEditorPage);

		await expect.element(page.getByText('Questions (2)')).toBeInTheDocument();
		const badges = page.getByTestId('question-card.timer-badge');
		await expect.element(badges.nth(0)).toHaveTextContent('10s');
		await expect.element(badges.nth(1)).toHaveTextContent('20s');

		const q1Timer = page.getByLabelText('Question 1 countdown seconds');
		await q1Timer.fill('301');
		await expect.element(badges.nth(0)).toHaveTextContent('Invalid timer');
		await page.getByTestId('set-editor.save-top').click();
		await expect.element(page.getByRole('alert').first()).toBeInTheDocument();
		expect(mockMutation).not.toHaveBeenCalled();

		await q1Timer.fill('15');
		await expect.element(badges.nth(0)).toHaveTextContent('15s');
		await page.getByTestId('set-editor.save-top').click();
		await vi.waitFor(() => expect(mockMutation).toHaveBeenCalledTimes(1));
		expect(lastSavedQuestions()[0]).toMatchObject({ questionId: 'q_1', timeLimitSec: 15 });
		await expect.element(page.getByTestId('set-editor.save-top')).toBeEnabled();

		await q1Timer.fill('0');
		await expect.element(badges.nth(0)).toHaveTextContent('No timer');
		await page.getByTestId('set-editor.save-top').click();
		await vi.waitFor(() => expect(mockMutation).toHaveBeenCalledTimes(2));
		expect(lastSavedQuestions()[0]).toMatchObject({ questionId: 'q_1', timeLimitSec: 0 });
		await expect.element(page.getByTestId('set-editor.save-top')).toBeEnabled();

		await page.getByRole('button', { name: 'Use default (10s)' }).click();
		await expect.element(badges.nth(0)).toHaveTextContent('10s');
		await page.getByTestId('set-editor.save-top').click();
		await vi.waitFor(() => expect(mockMutation).toHaveBeenCalledTimes(3));
		const defaultQuestion = lastSavedQuestions()[0];
		expect(defaultQuestion).toMatchObject({ questionId: 'q_1' });
		expect('timeLimitSec' in (defaultQuestion ?? {})).toBe(false);
		expect(defaultQuestion?.timeLimitSec).toBeUndefined();
	});

	it('hides save controls on read-only shared sets, formats book/topic badges, and allows Remix Copy', async () => {
		mockMutation.mockResolvedValue('set_copy_1');
		mockUseQuery.mockImplementation(
			createConvexQueryRouter({
				'games/sets:getSetWithQuestions': queryResult({
					...editableData,
					set: {
						...editableData.set,
						visibility: 'shared' as const,
						canEdit: false,
						isOwner: false
					}
				})
			})
		);

		render(SetEditorPage);

		await expect.element(page.getByText('Questions (2)')).toBeInTheDocument();
		await expect.element(page.getByTestId('set-editor.save-top')).not.toBeInTheDocument();
		await expect.element(page.getByTestId('set-editor.save-bottom')).not.toBeInTheDocument();
		await expect.element(page.getByText('Oxford Discover 3')).toBeInTheDocument();
		await expect.element(page.getByText('Grammar')).toBeInTheDocument();

		await page.getByRole('button', { name: 'Remix Copy' }).click();
		await vi.waitFor(() => {
			expect(mockMutation).toHaveBeenCalledWith(expect.anything(), { setId: 'set_1' });
			expect(mockGoto).toHaveBeenCalledWith('/esl/games/sets/set_copy_1');
		});
	});
});
