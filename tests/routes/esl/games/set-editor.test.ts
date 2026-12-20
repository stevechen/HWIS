import { page } from 'vite-plus/test/browser';
import { describe, it, expect, vi, beforeEach } from 'vite-plus/test';
import { render } from 'vitest-browser-svelte';
import { createConvexQueryRouter, queryResult } from '../../../mocks/convex';

const mockUseQuery = vi.fn();
const mockMutation = vi.fn().mockResolvedValue('q_new');
const mockQuery = vi.fn().mockResolvedValue({
	version: 1,
	set: { title: 'Unit 2 Verbs', tags: ['grammar'] },
	questions: []
});
const mockGoto = vi.fn();

vi.mock('$app/state', () => ({
	page: { params: { setId: 'set_1' }, url: new URL('http://localhost/esl/games/sets/set_1') }
}));

vi.mock('$app/navigation', () => ({
	goto: (...args: unknown[]) => mockGoto(...args)
}));

vi.mock('convex-svelte', () => ({
	useQuery: (...args: unknown[]) => mockUseQuery(...args),
	useConvexClient: vi.fn(() => ({
		mutation: (...args: unknown[]) => mockMutation(...args),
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
		grade: 'G8' as const,
		track: 'CLIL' as const,
		unit: 'Unit 2',
		tags: ['grammar'],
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

describe('Question Set Editor page', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockMutation.mockResolvedValue('q_new');
		mockUseQuery.mockImplementation(
			createConvexQueryRouter({
				'games/sets:getSetWithQuestions': queryResult(editableData)
			})
		);
	});

	it('renders questions and allows adding MC and Open Prompt questions', async () => {
		render(SetEditorPage);

		await expect.element(page.getByText('Questions (2)')).toBeInTheDocument();
		await expect.element(page.getByLabelText('Prompt').first()).toHaveValue('Past tense of eat?');

		await page.getByTestId('set-editor.add-mc').click();
		await vi.waitFor(() => {
			expect(mockMutation).toHaveBeenCalledWith(
				expect.anything(),
				expect.objectContaining({
					setId: 'set_1',
					kind: 'multiple_choice'
				})
			);
		});

		await page.getByTestId('set-editor.add-open').click();
		await vi.waitFor(() => {
			expect(mockMutation).toHaveBeenCalledWith(
				expect.anything(),
				expect.objectContaining({
					setId: 'set_1',
					kind: 'open_prompt'
				})
			);
		});
	});

	it('reorders and saves edited question fields including multi-correct and option-order lock', async () => {
		render(SetEditorPage);

		await page.getByRole('button', { name: 'Move question 1 down' }).click();
		await vi.waitFor(() => {
			expect(mockMutation).toHaveBeenCalledWith(expect.anything(), {
				setId: 'set_1',
				orderedQuestionIds: ['q_2', 'q_1']
			});
		});

		await page.getByRole('checkbox', { name: 'Mark option A correct' }).click();
		await page.getByRole('checkbox', { name: 'Keep option order' }).click();
		await page.getByRole('button', { name: 'Save Changes' }).first().click();

		await vi.waitFor(() => {
			expect(mockMutation).toHaveBeenCalledWith(
				expect.anything(),
				expect.objectContaining({
					questionId: 'q_1',
					correctIndices: [0, 1],
					keepOptionOrder: true
				})
			);
		});
	});

	it('previews pasted CSV rows, shows skipped errors, and submits bulk import', async () => {
		render(SetEditorPage);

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
		await vi.waitFor(() => {
			expect(mockMutation).toHaveBeenCalledWith(expect.anything(), {
				setId: 'set_1',
				questions: [
					{
						kind: 'multiple_choice',
						prompt: 'Synonym for big?',
						options: ['tiny', 'large', 'slow'],
						correctIndices: [1]
					}
				]
			});
		});
	});

	it('triggers JSON export query from the editor header', async () => {
		render(SetEditorPage);

		await page.getByTestId('set-editor.export-json').click();
		await vi.waitFor(() => {
			expect(mockQuery).toHaveBeenCalledWith(expect.anything(), { setId: 'set_1' });
		});
	});
});
