import { page } from 'vite-plus/test/browser';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vite-plus/test';
import { render } from 'vitest-browser-svelte';
import type { SaveSetArgs } from '$lib/games/set-editor-draft';

type BeforeNavigateCallback = (navigation: { cancel: () => void }) => void;

const mockMutation = vi.fn<(ref: unknown, args: SaveSetArgs) => Promise<unknown>>();
const mockGoto = vi.fn();
const mockBeforeNavigate = vi.fn<(cb: BeforeNavigateCallback) => void>();

vi.mock('$app/navigation', () => ({
	goto: (...args: unknown[]) => mockGoto(...args),
	beforeNavigate: (...args: Parameters<typeof mockBeforeNavigate>) => mockBeforeNavigate(...args)
}));

vi.mock('convex-svelte', () => ({
	useConvexClient: vi.fn(() => ({
		mutation: (...args: Parameters<typeof mockMutation>) => mockMutation(...args),
		query: vi.fn()
	}))
}));

import NewSetPage from '$src/routes/esl/games/sets/new/+page.svelte';

describe('New Question Set page', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockMutation.mockResolvedValue({ setId: 'set_created', questionCount: 0 });
		mockGoto.mockResolvedValue(undefined);
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('starts with zero questions and saves an empty set without a setId', async () => {
		render(NewSetPage);

		await expect.element(page.getByText('Questions (0)')).toBeInTheDocument();
		await expect.element(page.getByTestId('set-editor.empty')).toBeInTheDocument();

		await page.getByLabelText('Title').fill('Empty Review Set');
		await expect
			.element(page.getByTestId('set-editor.unsaved-badge'))
			.toHaveTextContent('Unsaved changes');

		await page.getByTestId('set-editor.save-bottom').click();
		await vi.waitFor(() => {
			expect(mockMutation).toHaveBeenCalledTimes(1);
		});

		const payload = mockMutation.mock.calls[0]?.[1];
		expect(payload).toEqual({
			title: 'Empty Review Set',
			description: '',
			visibility: 'private',
			units: [],
			tags: [],
			questions: []
		});
		expect('setId' in (payload ?? {})).toBe(false);
		await vi.waitFor(() => {
			expect(mockGoto).toHaveBeenCalledWith('/esl/games/sets/set_created?saved=1');
		});
	});

	it('creates a set with book/topic tags, units, and bulk-imported questions from the full draft', async () => {
		mockMutation.mockResolvedValue({ setId: 'set_created', questionCount: 1 });
		render(NewSetPage);

		await expect.element(page.getByText('Questions (0)')).toBeInTheDocument();
		await page.getByLabelText('Title').fill('G10 Voices Review');
		await page.getByLabelText('Description').fill('Unit 1–2 review');
		await page.getByTestId('book-pill-voices-').click();
		await expect
			.element(page.getByTestId('book-pill-voices-'))
			.toHaveAttribute('aria-pressed', 'true');
		await page.getByTestId('topic-pill-grammar').click();
		await page.getByTestId('unit-checkbox-1').click();
		await page.getByTestId('unit-checkbox-2').click();

		await page.getByTestId('set-editor.bulk-import').click();
		await page
			.getByTestId('bulk-import.textarea')
			.fill(['Question,A,B,C,Correct', 'Synonym for big?,tiny,large,slow,B'].join('\n'));
		await expect
			.element(page.getByTestId('bulk-import.preview').getByText('Synonym for big?'))
			.toBeInTheDocument();
		await page.getByTestId('bulk-import.confirm').click();
		await expect.element(page.getByText('Questions (1)')).toBeInTheDocument();
		expect(mockMutation).not.toHaveBeenCalled();

		await page.getByTestId('set-editor.save-bottom').click();
		await vi.waitFor(() => {
			expect(mockMutation).toHaveBeenCalledTimes(1);
		});
		expect(mockMutation).toHaveBeenCalledWith(expect.anything(), {
			title: 'G10 Voices Review',
			description: 'Unit 1–2 review',
			visibility: 'private',
			units: [1, 2],
			tags: ['voices!', 'grammar'],
			questions: [
				{
					kind: 'multiple_choice',
					prompt: 'Synonym for big?',
					options: ['tiny', 'large', 'slow'],
					correctIndices: [1],
					keepOptionOrder: false
				}
			]
		});
		await vi.waitFor(() => {
			expect(mockGoto).toHaveBeenCalledWith('/esl/games/sets/set_created?saved=1');
		});
	});
});
