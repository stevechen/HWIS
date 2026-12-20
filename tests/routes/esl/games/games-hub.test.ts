import { page } from 'vite-plus/test/browser';
import { describe, it, expect, vi, beforeEach } from 'vite-plus/test';
import { render } from 'vitest-browser-svelte';
import { createConvexQueryRouter, queryResult } from '../../../mocks/convex';

const mockUseQuery = vi.fn();
const mockMutation = vi.fn().mockResolvedValue('set_new_1');
const mockGoto = vi.fn();

vi.mock('$app/navigation', () => ({
	goto: (...args: unknown[]) => mockGoto(...args)
}));

vi.mock('convex-svelte', () => ({
	useQuery: (...args: unknown[]) => mockUseQuery(...args),
	useConvexClient: vi.fn(() => ({
		mutation: (...args: unknown[]) => mockMutation(...args),
		query: vi.fn()
	}))
}));

import GamesHubPage from '$src/routes/esl/games/+page.svelte';

const mySet = {
	_id: 'set_1',
	title: 'G8 Unit 3 Weather',
	description: 'Storm and cloud vocab',
	visibility: 'private' as const,
	grade: 'G8' as const,
	track: 'CLIL' as const,
	unit: 'Unit 3',
	tags: ['vocab', 'weather'],
	questionCount: 12,
	ownerId: 'u_1',
	authorName: 'Alice Teacher',
	canEdit: true,
	isOwner: true,
	createdAt: 1000,
	updatedAt: 2000
};

const sharedSet = {
	_id: 'set_2',
	title: 'G7 Daily Routines',
	description: 'Present simple practice',
	visibility: 'shared' as const,
	grade: 'G7' as const,
	track: 'Comm' as const,
	unit: 'Unit 1',
	tags: ['grammar'],
	questionCount: 8,
	ownerId: 'u_2',
	authorName: 'Bob Teacher',
	canEdit: false,
	isOwner: false,
	createdAt: 1000,
	updatedAt: 3000
};

describe('ESL Games Hub page', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockMutation.mockResolvedValue('set_new_1');
		mockUseQuery.mockImplementation(
			createConvexQueryRouter({
				'games/sets:listMySets': queryResult([mySet]),
				'games/sets:listLibrarySets': queryResult([sharedSet])
			})
		);
	});

	it('switches between My Sets and ESL Library, hiding edit/delete on read-only shared sets', async () => {
		render(GamesHubPage);

		await expect.element(page.getByText('G8 Unit 3 Weather')).toBeInTheDocument();
		await expect.element(page.getByRole('button', { name: 'Share' })).toBeInTheDocument();

		await page.getByTestId('esl-games.tab-library').click();

		await expect.element(page.getByText('G7 Daily Routines')).toBeInTheDocument();
		await expect.element(page.getByRole('link', { name: 'View' })).toBeInTheDocument();
		await expect.element(page.getByRole('button', { name: 'Remix' })).toBeInTheDocument();
		await expect
			.element(page.getByRole('button', { name: 'Delete G7 Daily Routines' }))
			.not.toBeInTheDocument();
	});

	it('creates a new question set and navigates to its editor', async () => {
		render(GamesHubPage);

		await page.getByTestId('esl-games.new-set').click();
		await page.getByLabelText('Title').fill('G9 Midterm Review');
		await page.getByLabelText('Tags (comma-separated)').fill('midterm, speaking');
		await page.getByRole('button', { name: 'Create Set' }).click();

		await vi.waitFor(() => {
			expect(mockMutation).toHaveBeenCalledWith(
				expect.anything(),
				expect.objectContaining({
					title: 'G9 Midterm Review',
					visibility: 'private',
					tags: ['midterm', 'speaking']
				})
			);
			expect(mockGoto).toHaveBeenCalledWith('/esl/games/sets/set_new_1');
		});
	});

	it('toggles sharing visibility and duplicates a shared set', async () => {
		render(GamesHubPage);

		await page.getByRole('button', { name: 'Share' }).click();
		await vi.waitFor(() => {
			expect(mockMutation).toHaveBeenCalledWith(expect.anything(), {
				setId: 'set_1',
				visibility: 'shared'
			});
		});

		await page.getByTestId('esl-games.tab-library').click();
		await page.getByRole('button', { name: 'Remix' }).click();
		await vi.waitFor(() => {
			expect(mockMutation).toHaveBeenCalledWith(expect.anything(), { setId: 'set_2' });
			expect(mockGoto).toHaveBeenCalledWith('/esl/games/sets/set_new_1');
		});
	});
});
