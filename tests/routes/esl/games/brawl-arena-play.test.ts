import { page } from 'vite-plus/test/browser';
import { describe, it, expect, vi, beforeEach } from 'vite-plus/test';
import { render } from 'vitest-browser-svelte';
import BrawlArenaPlay from '$lib/components/games/brawl/BrawlArenaPlay.svelte';
import { BRAWL_ASSETS } from '$lib/games/brawl-assets';
import type { BrawlArenaConfig, BrawlArenaState } from '$convex/shared/games/types';

const CONFIG: BrawlArenaConfig = {
	templateId: 'brawl_arena',
	boardSize: 2,
	tileLabelMode: 'numbers',
	enabledMiniGames: ['mystery_boxes', 'spin_wheel'],
	chaosEnabled: true,
	timerSec: 30,
	defaultTeamCount: 2
};

const BASE_TEAMS = [
	{ id: 't1', name: 'Red Sharks', mascotId: 'blaze', color: '#ef4444', score: 40 },
	{ id: 't2', name: 'Blue Bolts', mascotId: 'nova', color: '#3b82f6', score: 10 }
];

const TILES = [
	{
		label: '1',
		used: false,
		miniGameId: 'mystery_boxes' as const,
		question: {
			kind: 'multiple_choice' as const,
			prompt: 'Capital of Taiwan?',
			options: ['Taipei', 'Kaohsiung'],
			correctIndices: [0]
		}
	},
	{
		label: '2',
		used: false,
		miniGameId: 'spin_wheel' as const,
		question: {
			kind: 'open_prompt' as const,
			prompt: 'Say hello!',
			modelAnswer: 'Hello!'
		}
	}
];

function makeCallbacks() {
	return {
		onSelectTile: vi.fn(),
		onSubmitMc: vi.fn(),
		onRevealOpen: vi.fn(),
		onJudgeOpen: vi.fn(),
		onResolveWrong: vi.fn(),
		onMiniGameStep: vi.fn(),
		onOverride: vi.fn(),
		onPlayAgain: vi.fn(),
		onExit: vi.fn()
	};
}

describe('Brawl Arena Play stage', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it('renders board tiles, scoreboard overrides, and Undo/Finish controls', async () => {
		const cb = makeCallbacks();
		const state: BrawlArenaState = {
			teams: BASE_TEAMS,
			activeTeamIndex: 0,
			phase: { kind: 'board' },
			tiles: TILES,
			undoStack: [
				{ teams: BASE_TEAMS, activeTeamIndex: 0, usedTileIndices: [], description: 'Score +10' }
			]
		};

		render(BrawlArenaPlay, {
			props: {
				title: 'G8 Review',
				classLabel: 'G8 Comm-1',
				config: CONFIG,
				state,
				imageUrls: {},
				...cb
			}
		});

		await expect
			.element(page.getByTestId('brawl.stage-bg'))
			.toHaveAttribute('src', BRAWL_ASSETS.backgrounds.board);

		const teamAvatarImg = page.getByTestId('brawl.team-0').element().querySelector('img');
		expect(teamAvatarImg).not.toBeNull();
		expect(teamAvatarImg?.getAttribute('src')).toBe(BRAWL_ASSETS.mascots.blaze);

		await page.getByTestId('brawl.tile-1').click();
		expect(cb.onSelectTile).toHaveBeenCalledWith(0);

		await page.getByRole('button', { name: 'Add 10 points to Red Sharks' }).click();
		expect(cb.onOverride).toHaveBeenCalledWith({ kind: 'adjust_score', teamIndex: 0, delta: 10 });

		await page.getByRole('button', { name: 'Set Blue Bolts as active team' }).click();
		expect(cb.onOverride).toHaveBeenCalledWith({ kind: 'set_active_team', teamIndex: 1 });

		await page.getByTestId('brawl.undo').click();
		expect(cb.onOverride).toHaveBeenCalledWith({ kind: 'undo' });

		await page.getByTestId('brawl.finish-game').click();
		expect(cb.onOverride).toHaveBeenCalledWith({ kind: 'finish_game' });
	});

	it('supports Pass/Steal after a wrong MC answer', async () => {
		const cb = makeCallbacks();
		const state: BrawlArenaState = {
			teams: BASE_TEAMS,
			activeTeamIndex: 0,
			phase: {
				kind: 'question',
				tileIndex: 0,
				eliminatedOptionIndices: [1],
				answerRevealed: false,
				pendingWrongChoice: true,
				attemptingTeamIndex: 0,
				isStealAttempt: false,
				wrongFeedback: '"Kaohsiung" is not correct.'
			},
			tiles: TILES,
			undoStack: []
		};

		render(BrawlArenaPlay, {
			props: { title: 'G8 Review', config: CONFIG, state, imageUrls: {}, ...cb }
		});

		await page.getByTestId('brawl.pass-steal').click();
		await page
			.getByTestId('brawl.wrong-actions')
			.getByRole('button', { name: 'Blue Bolts' })
			.click();
		expect(cb.onResolveWrong).toHaveBeenCalledWith({ kind: 'steal', teamIndex: 1 });
	});

	it('handles Mystery Boxes, Switch Points + Skip Swap, and Victory Podium Play Again', async () => {
		const cb = makeCallbacks();
		const mgState: BrawlArenaState = {
			teams: BASE_TEAMS,
			activeTeamIndex: 0,
			phase: {
				kind: 'minigame',
				tileIndex: 0,
				miniGame: {
					kind: 'mystery_boxes',
					boxes: [
						{ kind: 'switch_points', label: 'Switch Points!' },
						{ kind: 'points', delta: 25, label: '+25 pts' },
						{ kind: 'all_teams', delta: 10, label: 'All Teams +10!' }
					],
					pickedIndex: 0
				},
				awaitingSwap: true,
				outcomeLabel: 'Switch Points!'
			},
			tiles: TILES,
			undoStack: []
		};

		const view = render(BrawlArenaPlay, {
			props: { title: 'G8 Review', config: CONFIG, state: mgState, imageUrls: {}, ...cb }
		});

		await expect.element(page.getByTestId('brawl.switch-overlay')).toBeInTheDocument();
		await page.getByTestId('brawl.skip-swap').click();
		expect(cb.onMiniGameStep).toHaveBeenCalledWith({ kind: 'skip_swap' });

		await page.getByTestId('brawl.swap-target-1').click();
		expect(cb.onMiniGameStep).toHaveBeenCalledWith({
			kind: 'select_swap_target',
			targetTeamIndex: 1
		});

		view.unmount();

		render(BrawlArenaPlay, {
			props: {
				title: 'G8 Review',
				config: CONFIG,
				state: { ...mgState, phase: { kind: 'podium' } },
				imageUrls: {},
				...cb
			}
		});

		await expect.element(page.getByTestId('brawl.podium')).toBeInTheDocument();
		await expect
			.element(page.getByTestId('brawl.stage-bg'))
			.toHaveAttribute('src', BRAWL_ASSETS.backgrounds.podium);
		await page.getByTestId('brawl.play-again').click();
		expect(cb.onPlayAgain).toHaveBeenCalledTimes(1);
	});
});
