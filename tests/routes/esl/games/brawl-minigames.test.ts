import { page } from 'vite-plus/test/browser';
import { describe, it, expect, vi, beforeEach } from 'vite-plus/test';
import { render } from 'vitest-browser-svelte';
import BrawlArenaPlay from '$lib/components/games/brawl/BrawlArenaPlay.svelte';
import { createMiniGameState, DEFAULT_BRAWL_CONFIG } from '$convex/shared/games/brawl_arena';
import type { BrawlArenaState, BrawlMiniGameId } from '$convex/shared/games/types';

function makeProps(miniGameId: BrawlMiniGameId) {
	const onMiniGameStep = vi.fn();
	const state: BrawlArenaState = {
		teams: [
			{ id: 't1', name: 'Red', mascotId: 'blaze', color: '#ef4444', score: 0 },
			{ id: 't2', name: 'Blue', mascotId: 'nova', color: '#3b82f6', score: 0 }
		],
		activeTeamIndex: 0,
		phase: {
			kind: 'minigame',
			tileIndex: 0,
			miniGame: createMiniGameState(miniGameId, true, () => 0.4),
			awaitingSwap: false
		},
		tiles: [
			{
				label: '1',
				used: false,
				miniGameId,
				question: { kind: 'open_prompt', prompt: 'Hi', modelAnswer: 'Hello' }
			}
		],
		undoStack: []
	};

	return {
		onMiniGameStep,
		props: {
			title: 'Mini-game Test',
			config: DEFAULT_BRAWL_CONFIG,
			state,
			imageUrls: {},
			onSelectTile: vi.fn(),
			onSubmitMc: vi.fn(),
			onRevealOpen: vi.fn(),
			onJudgeOpen: vi.fn(),
			onResolveWrong: vi.fn(),
			onMiniGameStep,
			onOverride: vi.fn(),
			onPlayAgain: vi.fn(),
			onExit: vi.fn()
		}
	};
}

describe('Brawl Arena 6 extra mini-games UI', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it('dispatches step actions across Minesweeper, Soccer, Bounty, Fishing, Basketball, and Stepping Stones', async () => {
		const ms = makeProps('minesweeper');
		let view = render(BrawlArenaPlay, { props: ms.props });
		await page.getByTestId('mine-cell-A1').click();
		expect(ms.onMiniGameStep).toHaveBeenCalledWith({ kind: 'pick_mine_cell', cellIndex: 0 });
		view.unmount();

		const sc = makeProps('soccer_shot');
		view = render(BrawlArenaPlay, { props: sc.props });
		await page.getByTestId('soccer-dir-2').click();
		expect(sc.onMiniGameStep).toHaveBeenCalledWith({ kind: 'kick_soccer', directionIndex: 2 });
		view.unmount();

		const bp = makeProps('bounty_posters');
		view = render(BrawlArenaPlay, { props: bp.props });
		await page.getByTestId('bounty-poster-1').click();
		expect(bp.onMiniGameStep).toHaveBeenCalledWith({ kind: 'pick_bounty', posterIndex: 1 });
		view.unmount();

		const fish = makeProps('fishing');
		view = render(BrawlArenaPlay, { props: fish.props });
		await page.getByTestId('fishing-spot-B').click();
		expect(fish.onMiniGameStep).toHaveBeenCalledWith({ kind: 'cast_line', spotIndex: 1 });
		view.unmount();

		const bb = makeProps('basketball_shot');
		view = render(BrawlArenaPlay, { props: bb.props });
		await page.getByTestId('basketball-shot-0').click();
		expect(bb.onMiniGameStep).toHaveBeenCalledWith({ kind: 'shoot_basketball', shotIndex: 0 });
		view.unmount();

		const st = makeProps('stepping_stones');
		render(BrawlArenaPlay, { props: st.props });
		await page.getByTestId('stepping-stone-3').click();
		expect(st.onMiniGameStep).toHaveBeenCalledWith({ kind: 'step_stone', stoneIndex: 3 });
	});
});
