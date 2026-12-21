import { page } from 'vite-plus/test/browser';
import { describe, it, expect, vi, beforeEach } from 'vite-plus/test';
import { render } from 'vitest-browser-svelte';
import { createConvexQueryRouter, queryResult } from '../../../mocks/convex';

const mockUseQuery = vi.fn();
const mockMutation = vi.fn();
const mockGoto = vi.fn();

vi.mock('$app/state', () => ({
	page: { url: new URL('http://localhost/esl/games/launch') }
}));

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

import LaunchPage from '$src/routes/esl/games/launch/+page.svelte';

describe('Launch Review Game page', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockMutation.mockResolvedValue('sess_created');
		mockUseQuery.mockImplementation(
			createConvexQueryRouter({
				'games/sets:listMySets': queryResult([
					{
						_id: 'set_1',
						title: 'Unit 1 Vocab',
						visibility: 'private',
						units: [1],
						tags: ['oxford discover 2'],
						questionCount: 5,
						ownerId: 'u_1',
						authorName: 'Alice',
						canEdit: true,
						isOwner: true,
						createdAt: 1,
						updatedAt: 2
					}
				]),
				'games/sets:listLibrarySets': queryResult([
					{
						_id: 'set_2',
						title: 'Unit 2 Grammar',
						visibility: 'shared',
						units: [2, 3],
						tags: ['active 1'],
						questionCount: 7,
						ownerId: 'u_2',
						authorName: 'Bob',
						canEdit: false,
						isOwner: false,
						createdAt: 1,
						updatedAt: 2
					}
				]),
				'games/presets:listMyPresets': queryResult([]),
				'esl/seating:listClassroomClasses': queryResult({
					classes: [{ _id: 'cls_1', name: 'G8 Comm-1' }]
				})
			})
		);
	});

	it('mixes multiple sets, tracks compatible questions, saves a preset, and launches a session', async () => {
		mockMutation.mockResolvedValueOnce('preset_new').mockResolvedValueOnce('sess_new');

		render(LaunchPage);

		await page.getByLabelText(/Unit 1 Vocab/).click();
		await page.getByLabelText(/Unit 2 Grammar/).click();

		await expect
			.element(page.getByTestId('launch.question-count').getByText('12 compatible questions'))
			.toBeInTheDocument();

		await page.getByLabelText('ESL Class Label (optional)').selectOptions('cls_1');
		await page
			.getByLabelText('Save this setup as a reusable Saved Game for future sections')
			.click();
		await page.getByLabelText('Saved game name').fill('G8 Review Mix');

		await page.getByTestId('launch.submit').click();

		await vi.waitFor(() => {
			expect(mockMutation).toHaveBeenCalledTimes(2);
			expect(mockMutation).toHaveBeenNthCalledWith(
				1,
				expect.anything(),
				expect.objectContaining({
					title: 'G8 Review Mix',
					setIds: ['set_1', 'set_2']
				})
			);
			expect(mockMutation).toHaveBeenNthCalledWith(
				2,
				expect.anything(),
				expect.objectContaining({
					presetId: 'preset_new',
					sourceSetIds: ['set_1', 'set_2'],
					eslClassId: 'cls_1'
				})
			);
			expect(mockGoto).toHaveBeenCalledWith('/esl/games/play/sess_new');
		});
	});
});
