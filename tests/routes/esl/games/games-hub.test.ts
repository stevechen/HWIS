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
	title: 'Weather Review',
	description: 'Storm and cloud vocab',
	visibility: 'private' as const,
	units: [1, 2, 3],
	tags: ['oxford discover 4', 'weather'],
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
	title: 'Daily Routines',
	description: 'Present simple practice',
	visibility: 'shared' as const,
	units: [1],
	tags: ['active intro', 'grammar'],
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
				'games/sets:listLibrarySets': queryResult([sharedSet]),
				'games/sessions:listMySessions': queryResult([
					{
						_id: 'sess_1',
						title: 'Period 2 Review',
						templateId: 'brawl_arena',
						classLabel: 'G8 Comm-1',
						status: 'active',
						totalTiles: 12,
						tilesRemaining: 8,
						teamCount: 4,
						leaderName: 'Red Sharks',
						leaderScore: 50,
						createdAt: 1000,
						updatedAt: 2000
					}
				]),
				'games/presets:listMyPresets': queryResult([
					{
						_id: 'preset_1',
						title: 'G8 Midterm Pack',
						templateId: 'brawl_arena',
						setIds: ['set_1'],
						sets: [{ _id: 'set_1', title: 'G8 Unit 3 Weather', questionCount: 12, missing: false }],
						totalQuestions: 12,
						missingCount: 0,
						config: {
							templateId: 'brawl_arena',
							boardSize: 12,
							tileLabelMode: 'numbers',
							enabledMiniGames: ['mystery_boxes', 'spin_wheel'],
							chaosEnabled: true,
							defaultTeamCount: 4
						},
						createdAt: 1000,
						updatedAt: 2000
					}
				])
			})
		);
	});

	it('switches between My Sets and ESL Library, hiding edit/delete on read-only shared sets', async () => {
		render(GamesHubPage);

		await expect.element(page.getByText('Weather Review')).toBeInTheDocument();
		await expect
			.element(page.getByTestId('esl-games.set-card').getByText('Oxford Discover 4'))
			.toBeInTheDocument();
		await expect.element(page.getByText('Units 1–3')).toBeInTheDocument();
		await expect.element(page.getByRole('button', { name: 'Share' })).toBeInTheDocument();

		await page.getByTestId('esl-games.tab-library').click();

		await expect.element(page.getByText('Daily Routines')).toBeInTheDocument();
		await expect.element(page.getByRole('link', { name: 'View' })).toBeInTheDocument();
		await expect.element(page.getByRole('button', { name: 'Remix' })).toBeInTheDocument();
		await expect
			.element(page.getByRole('button', { name: 'Delete Daily Routines' }))
			.not.toBeInTheDocument();
	});

	it('links the New Question Set button to the dedicated create page with no create-set modal', async () => {
		render(GamesHubPage);

		await expect
			.element(page.getByTestId('esl-games.new-set'))
			.toHaveAttribute('href', '/esl/games/sets/new');
		await expect.element(page.getByRole('link', { name: 'New Question Set' })).toBeInTheDocument();
		await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
		await expect.element(page.getByLabelText('Title')).not.toBeInTheDocument();
	});

	it('passes book, topic, unit, and tag filters together to listMySets', async () => {
		const recordedMySetArgs: Record<string, unknown>[] = [];
		mockUseQuery.mockImplementation(
			createConvexQueryRouter({
				'games/sets:listMySets': (args) => {
					if (args && typeof args === 'object') {
						recordedMySetArgs.push(args as Record<string, unknown>);
					}
					return queryResult([mySet]);
				},
				'games/sets:listLibrarySets': queryResult([sharedSet]),
				'games/sessions:listMySessions': queryResult([]),
				'games/presets:listMyPresets': queryResult([])
			})
		);

		render(GamesHubPage);

		await page.getByTestId('esl-games.filter-book').selectOptions('oxford discover 4');
		await page.getByTestId('esl-games.filter-topic').selectOptions('grammar');
		await page.getByTestId('esl-games.filter-unit').selectOptions('3');
		await page.getByTestId('esl-games.filter-tag').fill('speaking');

		await vi.waitFor(() => {
			expect(recordedMySetArgs.at(-1)).toEqual({
				book: 'oxford discover 4',
				topic: 'grammar',
				unit: 3,
				tag: 'speaking'
			});
		});
	});

	it('renders topic tags as canonical labels and clicking a topic badge keeps the book filter', async () => {
		const recordedMySetArgs: Record<string, unknown>[] = [];
		mockUseQuery.mockImplementation(
			createConvexQueryRouter({
				'games/sets:listMySets': (args) => {
					if (args && typeof args === 'object') {
						recordedMySetArgs.push(args as Record<string, unknown>);
					}
					return queryResult([
						{
							...mySet,
							tags: ['oxford discover 4', 'grammar', 'writing/word study']
						}
					]);
				},
				'games/sets:listLibrarySets': queryResult([sharedSet]),
				'games/sessions:listMySessions': queryResult([]),
				'games/presets:listMyPresets': queryResult([])
			})
		);

		render(GamesHubPage);

		const card = page.getByTestId('esl-games.set-card');
		await expect.element(card.getByRole('button', { name: 'Grammar' })).toBeInTheDocument();
		await expect
			.element(card.getByRole('button', { name: 'Writing/Word Study' }))
			.toBeInTheDocument();
		await expect.element(card.getByText('#grammar')).not.toBeInTheDocument();

		await page.getByTestId('esl-games.filter-book').selectOptions('oxford discover 4');
		await card.getByRole('button', { name: 'Grammar' }).click();

		await vi.waitFor(() => {
			expect(recordedMySetArgs.at(-1)).toEqual({
				book: 'oxford discover 4',
				topic: 'grammar'
			});
		});
		await expect
			.element(page.getByTestId('esl-games.filter-book'))
			.toHaveValue('oxford discover 4');
		await expect.element(page.getByTestId('esl-games.filter-topic')).toHaveValue('grammar');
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

	it('shows active sessions resume strip and Saved Games tab', async () => {
		render(GamesHubPage);

		await expect.element(page.getByTestId('esl-games.active-sessions')).toBeInTheDocument();
		await expect.element(page.getByText('Period 2 Review')).toBeInTheDocument();

		await page.getByTestId('esl-games.tab-saved').click();
		await expect.element(page.getByText('G8 Midterm Pack')).toBeInTheDocument();
	});
});
