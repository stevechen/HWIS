import '$src/app.css';
import { page } from 'vite-plus/test/browser';
import { describe, it, expect, vi, beforeEach } from 'vite-plus/test';
import { render } from 'vitest-browser-svelte';
import { createConvexQueryRouter, queryResult } from '../../../mocks/convex';

const mockUseQuery = vi.fn();
const mockMutation = vi.fn();
const mockGoto = vi.fn();
let mockPageUrl = new URL('http://localhost/esl/games/launch');

vi.mock('$app/state', () => ({
	page: {
		get url() {
			return mockPageUrl;
		}
	}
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

function makeQueries(overrides: Record<string, unknown> = {}) {
	return createConvexQueryRouter({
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
		}),
		...overrides
	});
}

describe('Launch Review Game page', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockPageUrl = new URL('http://localhost/esl/games/launch');
		mockMutation.mockResolvedValue('sess_created');
		mockUseQuery.mockImplementation(makeQueries());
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

	it('defaults to per-question timer (omitting config.timerSec) and sends 0 or 30 when overridden', async () => {
		const view = render(LaunchPage);
		await page.getByLabelText(/Unit 1 Vocab/).click();
		await page.getByTestId('launch.submit').click();

		await vi.waitFor(() => {
			expect(mockMutation).toHaveBeenCalledTimes(1);
			const launchedConfig = mockMutation.mock.calls[0][1].config;
			expect(launchedConfig.timerSec).toBeUndefined();
		});
		view.unmount();

		vi.clearAllMocks();
		mockMutation.mockResolvedValue('sess_off');
		const offView = render(LaunchPage);
		await page.getByLabelText(/Unit 1 Vocab/).click();
		await page.getByLabelText('Question Timer').selectOptions('off');
		await page.getByTestId('launch.submit').click();

		await vi.waitFor(() => {
			expect(mockMutation).toHaveBeenCalledTimes(1);
			expect(mockMutation.mock.calls[0][1].config.timerSec).toBe(0);
		});
		offView.unmount();

		vi.clearAllMocks();
		mockMutation.mockResolvedValue('sess_30');
		render(LaunchPage);
		await page.getByLabelText(/Unit 1 Vocab/).click();
		await page.getByLabelText('Question Timer').selectOptions('30');
		await page.getByTestId('launch.submit').click();

		await vi.waitFor(() => {
			expect(mockMutation).toHaveBeenCalledTimes(1);
			expect(mockMutation.mock.calls[0][1].config.timerSec).toBe(30);
		});
	});

	it('auto-updates fair board size as selected sets and team count change', async () => {
		render(LaunchPage);

		const boardSizeInput = page.getByLabelText('Board Size (tiles)');
		// 4 teams, 0 selected questions -> largest multiple of 4 <= 20 is 20
		await expect.element(boardSizeInput).toHaveValue(20);

		// Unit 1 Vocab (5 Qs), 4 teams -> 4
		await page.getByLabelText(/Unit 1 Vocab/).click();
		await expect.element(boardSizeInput).toHaveValue(4);

		// Add Unit 2 Grammar (7 Qs, total 12 Qs), 4 teams -> 12
		await page.getByLabelText(/Unit 2 Grammar/).click();
		await expect.element(boardSizeInput).toHaveValue(12);

		// 5 teams, 12 Qs -> 10
		await page.getByRole('button', { name: 'Add Team' }).click();
		await expect.element(boardSizeInput).toHaveValue(10);

		// 3 teams, 12 Qs -> 12
		await page.getByRole('button', { name: 'Remove' }).click();
		await page.getByRole('button', { name: 'Remove' }).click();
		await expect.element(boardSizeInput).toHaveValue(12);

		await page.getByTestId('launch.submit').click();

		await vi.waitFor(() => {
			expect(mockMutation).toHaveBeenCalledTimes(1);
			expect(mockMutation.mock.calls[0][1].config).toMatchObject({
				boardSize: 12,
				defaultTeamCount: 3
			});
		});
	});

	it('respects manual board-size override when team count changes', async () => {
		render(LaunchPage);

		const boardSizeInput = page.getByLabelText('Board Size (tiles)');
		await page.getByLabelText(/Unit 1 Vocab/).click();
		await page.getByLabelText(/Unit 2 Grammar/).click();
		await expect.element(boardSizeInput).toHaveValue(12);

		await boardSizeInput.fill('11');
		await expect.element(boardSizeInput).toHaveValue(11);

		await page.getByRole('button', { name: 'Add Team' }).click();
		await expect.element(boardSizeInput).toHaveValue(11);

		// Toggling a question set must not overwrite the manual board size
		await page.getByLabelText(/Unit 2 Grammar/).click();
		await expect.element(boardSizeInput).toHaveValue(11);
		await page.getByLabelText(/Unit 2 Grammar/).click();
		await expect.element(boardSizeInput).toHaveValue(11);

		await page.getByTestId('launch.submit').click();

		await vi.waitFor(() => {
			expect(mockMutation).toHaveBeenCalledTimes(1);
			expect(mockMutation.mock.calls[0][1].config).toMatchObject({
				boardSize: 11,
				defaultTeamCount: 5
			});
		});
	});

	it('shows an inline error and does not launch when the custom board size is cleared', async () => {
		render(LaunchPage);

		await page.getByLabelText(/Unit 1 Vocab/).click();
		const boardSizeInput = page.getByLabelText('Board Size (tiles)');
		await boardSizeInput.fill('');
		await page.getByTestId('launch.submit').click();

		await expect
			.element(page.getByRole('alert'))
			.toHaveTextContent('Enter a whole board size between 1 and 36.');
		expect(mockMutation).not.toHaveBeenCalled();
	});

	it('preserves saved preset boardSize instead of overwriting with fair default', async () => {
		mockPageUrl = new URL('http://localhost/esl/games/launch?presetId=preset_1');
		mockUseQuery.mockImplementation(
			makeQueries({
				'games/presets:listMyPresets': queryResult([
					{
						_id: 'preset_1',
						title: 'Saved Mix',
						templateId: 'brawl_arena',
						sets: [
							{ _id: 'set_1', title: 'Unit 1 Vocab', questionCount: 5, missing: false },
							{ _id: 'set_2', title: 'Unit 2 Grammar', questionCount: 7, missing: false }
						],
						config: {
							templateId: 'brawl_arena',
							boardSize: 9,
							tileLabelMode: 'numbers',
							enabledMiniGames: ['mystery_boxes'],
							chaosEnabled: true,
							defaultTeamCount: 4
						}
					}
				])
			})
		);

		render(LaunchPage);

		const boardSizeInput = page.getByLabelText('Board Size (tiles)');
		await expect.element(boardSizeInput).toHaveValue(9);

		await page.getByTestId('launch.submit').click();

		await vi.waitFor(() => {
			expect(mockMutation).toHaveBeenCalledTimes(1);
			expect(mockMutation.mock.calls[0][1].config).toMatchObject({
				boardSize: 9,
				defaultTeamCount: 4
			});
		});
	});
});

describe('Launch Review Game page Road Runner template', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockPageUrl = new URL('http://localhost/esl/games/launch');
		mockMutation.mockResolvedValue('sess_created');
		mockUseQuery.mockImplementation(makeQueries());
	});

	it('saves a Road Runner preset and launches a session with the exact configured RoadRunnerConfig', async () => {
		mockMutation.mockResolvedValueOnce('preset_rr').mockResolvedValueOnce('sess_rr');

		render(LaunchPage);

		await page.getByTestId('launch.template-road_runner').click();
		await expect.element(page.getByLabelText('Trap Limit to End Game')).toBeInTheDocument();

		await page.getByLabelText(/Unit 1 Vocab/).click();
		await page.getByLabelText('Trap Limit to End Game').selectOptions('8');
		await page.getByLabelText('Dice Color').selectOptions('pink');
		await page.getByLabelText('Question Deck Mode').selectOptions('true');
		await page.getByLabelText('Optional Game Clock').selectOptions('10');
		const tacoToggle = page.getByLabelText('Taco Time Bonus Drops');
		await expect.element(tacoToggle).toBeChecked();
		await tacoToggle.click();
		await expect.element(tacoToggle).not.toBeChecked();

		await page
			.getByLabelText('Save this setup as a reusable Saved Game for future sections')
			.click();
		await page.getByLabelText('Saved game name').fill('Road Runner Hunt');

		await page.getByTestId('launch.submit').click();

		const expectedConfig = {
			templateId: 'road_runner',
			trapLimit: 8,
			tacoTimeEnabled: false,
			recycleQuestions: true,
			diceColor: 'pink',
			gameClockMin: 10,
			defaultTeamCount: 4
		};

		await vi.waitFor(() => {
			expect(mockMutation).toHaveBeenCalledTimes(2);
			const createArgs = mockMutation.mock.calls[0][1];
			const launchArgs = mockMutation.mock.calls[1][1];
			expect(createArgs).toMatchObject({
				title: 'Road Runner Hunt',
				templateId: 'road_runner',
				setIds: ['set_1']
			});
			expect(createArgs.config).toEqual(expectedConfig);
			expect(launchArgs).toMatchObject({
				templateId: 'road_runner',
				sourceSetIds: ['set_1'],
				presetId: 'preset_rr'
			});
			expect(launchArgs.config).toEqual(expectedConfig);
			expect(mockGoto).toHaveBeenCalledWith('/esl/games/play/sess_rr');
		});
	});

	it('saves a Boss Battle preset and launches a session with the exact configured BossBattleConfig', async () => {
		mockMutation.mockResolvedValueOnce('preset_bb').mockResolvedValueOnce('sess_bb');

		render(LaunchPage);

		await page.getByTestId('launch.template-boss_battle').click();
		await expect.element(page.getByLabelText('Boss Difficulty')).toBeInTheDocument();

		await page.getByLabelText(/Unit 1 Vocab/).click();
		await page.getByLabelText('Boss Difficulty').selectOptions('epic');
		await page.getByLabelText('Party Shields').selectOptions('3');
		await page.getByLabelText('Question Deck Mode').selectOptions('true');
		const enrageToggle = page.getByLabelText('50% HP Enrage Phase');
		await expect.element(enrageToggle).toBeChecked();
		await enrageToggle.click();
		await expect.element(enrageToggle).not.toBeChecked();

		await page
			.getByLabelText('Save this setup as a reusable Saved Game for future sections')
			.click();
		await page.getByLabelText('Saved game name').fill('Cinderjaw Raid');

		await page.getByTestId('launch.submit').click();

		const expectedConfig = {
			templateId: 'boss_battle',
			difficulty: 'epic',
			shieldMax: 3,
			enrageEnabled: false,
			recycleQuestions: true,
			defaultTeamCount: 4
		};

		await vi.waitFor(() => {
			expect(mockMutation).toHaveBeenCalledTimes(2);
			const createArgs = mockMutation.mock.calls[0][1];
			const launchArgs = mockMutation.mock.calls[1][1];
			expect(createArgs).toMatchObject({
				title: 'Cinderjaw Raid',
				templateId: 'boss_battle',
				setIds: ['set_1']
			});
			expect(createArgs.config).toEqual(expectedConfig);
			expect(launchArgs).toMatchObject({
				templateId: 'boss_battle',
				sourceSetIds: ['set_1'],
				presetId: 'preset_bb'
			});
			expect(launchArgs.config).toEqual(expectedConfig);
			expect(mockGoto).toHaveBeenCalledWith('/esl/games/play/sess_bb');
		});
	});
});
