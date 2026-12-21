<script lang="ts">
	import type { BrawlArenaConfig, BrawlArenaState } from '$convex/shared/games/types';
	import type {
		BrawlMiniGameStepAction,
		TeacherOverrideAction
	} from '$convex/shared/games/brawl_arena';
	import { computePodiumStandings } from '$convex/shared/games/brawl_arena';
	import { loadAudioSettings, playSfx, saveAudioSettings } from '$lib/games/audio';
	import { BRAWL_ASSETS, getQuestionBackgroundUrl } from '$lib/games/brawl-assets';
	import { ArrowLeft, Flag, Maximize, Minimize, Undo2, Volume2, VolumeX } from '@lucide/svelte';
	import BoardGrid from './BoardGrid.svelte';
	import QuestionStage from './QuestionStage.svelte';
	import TeamScoreboardDock from './TeamScoreboardDock.svelte';
	import SwitchPointsOverlay from './SwitchPointsOverlay.svelte';
	import MiniGameMysteryBoxes from './MiniGameMysteryBoxes.svelte';
	import MiniGameSpinWheel from './MiniGameSpinWheel.svelte';
	import MiniGameMinesweeper from './MiniGameMinesweeper.svelte';
	import MiniGameSoccerShot from './MiniGameSoccerShot.svelte';
	import MiniGameBountyPosters from './MiniGameBountyPosters.svelte';
	import MiniGameFishing from './MiniGameFishing.svelte';
	import MiniGameBasketballShot from './MiniGameBasketballShot.svelte';
	import MiniGameSteppingStones from './MiniGameSteppingStones.svelte';
	import VictoryPodium from './VictoryPodium.svelte';

	let {
		title,
		classLabel,
		config,
		state: gameState,
		imageUrls,
		onSelectTile,
		onSubmitMc,
		onRevealOpen,
		onJudgeOpen,
		onResolveWrong,
		onMiniGameStep,
		onOverride,
		onPlayAgain,
		onExit
	}: {
		title: string;
		classLabel?: string;
		config: BrawlArenaConfig;
		state: BrawlArenaState;
		imageUrls: Record<string, string>;
		onSelectTile: (tileIndex: number) => void;
		onSubmitMc: (optionIndex: number) => void;
		onRevealOpen: () => void;
		onJudgeOpen: (correct: boolean) => void;
		onResolveWrong: (
			resolution: { kind: 'end_turn' } | { kind: 'steal'; teamIndex: number }
		) => void;
		onMiniGameStep: (action: BrawlMiniGameStepAction) => void;
		onOverride: (action: TeacherOverrideAction) => void;
		onPlayAgain: () => void;
		onExit: () => void;
	} = $props();

	let audio = $state(loadAudioSettings());
	let isFullscreen = $state(false);

	const tilesRemaining = $derived(gameState.tiles.filter((t) => !t.used).length);
	const standings = $derived(computePodiumStandings(gameState.teams));
	const stageBackground = $derived.by(() => {
		if (gameState.phase.kind === 'board') return BRAWL_ASSETS.backgrounds.board;
		if (gameState.phase.kind === 'question') {
			return getQuestionBackgroundUrl(gameState.phase.tileIndex);
		}
		if (gameState.phase.kind === 'minigame') {
			return BRAWL_ASSETS.backgrounds.miniGames[gameState.phase.miniGame.kind];
		}
		return BRAWL_ASSETS.backgrounds.podium;
	});

	function updateAudio(next: { muted: boolean; volume: number }) {
		audio = next;
		saveAudioSettings(next);
	}

	async function toggleFullscreen() {
		if (typeof document === 'undefined') return;
		try {
			if (!document.fullscreenElement) {
				await document.documentElement.requestFullscreen();
			} else {
				await document.exitFullscreen();
			}
		} catch {
			// Fullscreen unavailable in headless browsers or restricted frames.
		}
	}

	$effect(() => {
		if (typeof document === 'undefined') return;
		const sync = () => {
			isFullscreen = Boolean(document.fullscreenElement);
		};
		sync();
		document.addEventListener('fullscreenchange', sync);
		return () => document.removeEventListener('fullscreenchange', sync);
	});

	// Play celebratory victory jingle once when entering podium phase.
	let playedVictory = $state(false);
	$effect(() => {
		if (gameState.phase.kind === 'podium' && !playedVictory) {
			playedVictory = true;
			playSfx('victory');
		} else if (gameState.phase.kind !== 'podium') {
			playedVictory = false;
		}
	});
</script>

<div
	data-testid="brawl.arena"
	class="relative isolate flex min-h-screen flex-col overflow-x-hidden bg-slate-950 text-white"
>
	<img
		src={stageBackground}
		alt=""
		aria-hidden="true"
		data-testid="brawl.stage-bg"
		class="pointer-events-none fixed inset-0 -z-20 size-full object-cover"
	/>
	<div
		aria-hidden="true"
		class="pointer-events-none fixed inset-0 -z-10 {gameState.phase.kind === 'board'
			? 'bg-slate-950/40'
			: 'bg-slate-950/60'}"
	></div>
	<!-- Compact Arcade Top HUD -->
	<header
		class="flex flex-wrap items-center justify-between gap-2 border-b border-slate-700/80 bg-slate-950/80 px-4 py-2.5 backdrop-blur"
	>
		<div class="flex min-w-0 items-center gap-3">
			<button
				type="button"
				onclick={onExit}
				aria-label="Exit to Games Hub"
				class="flex size-9 cursor-pointer items-center justify-center rounded-lg bg-slate-800 text-slate-200 hover:bg-slate-700"
			>
				<ArrowLeft class="size-4" />
			</button>
			<img
				src={BRAWL_ASSETS.brand.logo}
				alt=""
				aria-hidden="true"
				class="size-8 shrink-0 object-contain drop-shadow"
			/>
			<div class="min-w-0">
				<h1 class="truncate text-base font-black text-amber-300">{title}</h1>
				<p class="text-xs text-slate-300">
					{tilesRemaining}/{gameState.tiles.length} tiles left
					{#if classLabel}
						· {classLabel}{/if}
				</p>
			</div>
		</div>

		<div class="flex flex-wrap items-center gap-2">
			<button
				type="button"
				data-testid="brawl.undo"
				disabled={gameState.undoStack.length === 0}
				onclick={() => onOverride({ kind: 'undo' })}
				class="flex cursor-pointer items-center gap-1.5 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
			>
				<Undo2 class="size-3.5" />
				<span>Undo</span>
			</button>
			{#if gameState.phase.kind !== 'podium'}
				<button
					type="button"
					data-testid="brawl.finish-game"
					onclick={() => onOverride({ kind: 'finish_game' })}
					class="flex cursor-pointer items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-black text-slate-950 hover:bg-amber-400"
				>
					<Flag class="size-3.5" />
					<span>Finish Game</span>
				</button>
			{/if}

			<div class="flex items-center gap-1.5 rounded-lg bg-slate-800 px-2 py-1">
				<button
					type="button"
					aria-label={audio.muted ? 'Unmute sound' : 'Mute sound'}
					onclick={() => updateAudio({ ...audio, muted: !audio.muted })}
					class="flex size-7 cursor-pointer items-center justify-center rounded hover:bg-slate-700"
				>
					{#if audio.muted}
						<VolumeX class="size-4 text-rose-400" />
					{:else}
						<Volume2 class="size-4 text-emerald-400" />
					{/if}
				</button>
				<input
					type="range"
					min="0"
					max="1"
					step="0.05"
					aria-label="Sound volume"
					class="w-16 accent-amber-400"
					value={audio.muted ? 0 : audio.volume}
					oninput={(e) => {
						const v = Number((e.currentTarget as HTMLInputElement).value);
						updateAudio({ muted: v === 0, volume: v });
					}}
				/>
			</div>

			<button
				type="button"
				aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
				onclick={toggleFullscreen}
				class="flex size-9 cursor-pointer items-center justify-center rounded-lg bg-slate-800 text-slate-200 hover:bg-slate-700"
			>
				{#if isFullscreen}
					<Minimize class="size-4" />
				{:else}
					<Maximize class="size-4" />
				{/if}
			</button>
		</div>
	</header>

	{#if gameState.lastBanner}
		<div
			role="status"
			class="bg-amber-400/15 px-4 py-1 text-center text-xs font-bold tracking-wide text-amber-200"
		>
			{gameState.lastBanner}
		</div>
	{/if}

	<!-- Main Stage -->
	<main class="flex flex-1 flex-col justify-center overflow-y-auto">
		{#if gameState.phase.kind === 'board'}
			<BoardGrid
				tiles={gameState.tiles}
				onSelectTile={(idx) => {
					playSfx('tile');
					onSelectTile(idx);
				}}
			/>
		{:else if gameState.phase.kind === 'question'}
			{@const tile = gameState.tiles[gameState.phase.tileIndex]}
			<QuestionStage
				{tile}
				teams={gameState.teams}
				attemptingTeamIndex={gameState.phase.attemptingTeamIndex}
				isStealAttempt={gameState.phase.isStealAttempt}
				eliminatedOptionIndices={gameState.phase.eliminatedOptionIndices}
				answerRevealed={gameState.phase.answerRevealed}
				pendingWrongChoice={gameState.phase.pendingWrongChoice}
				wrongFeedback={gameState.phase.wrongFeedback}
				timerSec={config.timerSec}
				imageUrl={tile.question.imageStorageId
					? imageUrls[tile.question.imageStorageId]
					: undefined}
				onSubmitMc={(optIdx) => {
					const ok = (tile.question.correctIndices ?? []).includes(optIdx);
					playSfx(ok ? 'correct' : 'wrong');
					onSubmitMc(optIdx);
				}}
				{onRevealOpen}
				onJudgeOpen={(correct) => {
					playSfx(correct ? 'correct' : 'wrong');
					onJudgeOpen(correct);
				}}
				onEndTurn={() => onResolveWrong({ kind: 'end_turn' })}
				onSteal={(teamIndex) => onResolveWrong({ kind: 'steal', teamIndex })}
			/>
		{:else if gameState.phase.kind === 'minigame'}
			<div class="mx-auto flex w-full max-w-5xl flex-col items-center gap-6 p-4 sm:p-6">
				{#if gameState.phase.miniGame.kind === 'mystery_boxes'}
					<MiniGameMysteryBoxes
						miniGame={gameState.phase.miniGame}
						onPickBox={(boxIndex) => {
							const eff =
								gameState.phase.kind === 'minigame' &&
								gameState.phase.miniGame.kind === 'mystery_boxes'
									? gameState.phase.miniGame.boxes[boxIndex]
									: undefined;
							if (eff?.kind === 'lose_all' || (eff?.kind === 'points' && eff.delta < 0)) {
								playSfx('bomb');
							} else if (eff?.kind === 'switch_points') {
								playSfx('swap');
							} else {
								playSfx('reward');
							}
							onMiniGameStep({ kind: 'pick_box', boxIndex });
						}}
					/>
				{:else if gameState.phase.miniGame.kind === 'spin_wheel'}
					<MiniGameSpinWheel
						miniGame={gameState.phase.miniGame}
						onSpin={() => onMiniGameStep({ kind: 'spin_wheel' })}
					/>
				{:else if gameState.phase.miniGame.kind === 'minesweeper'}
					<MiniGameMinesweeper
						miniGame={gameState.phase.miniGame}
						onPickCell={(cellIndex) => {
							const cell =
								gameState.phase.kind === 'minigame' &&
								gameState.phase.miniGame.kind === 'minesweeper'
									? gameState.phase.miniGame.cells[cellIndex]
									: undefined;
							playSfx(cell?.kind === 'bomb' ? 'mineBlast' : 'reward');
							onMiniGameStep({ kind: 'pick_mine_cell', cellIndex });
						}}
					/>
				{:else if gameState.phase.miniGame.kind === 'soccer_shot'}
					<MiniGameSoccerShot
						miniGame={gameState.phase.miniGame}
						onKick={(directionIndex) => {
							playSfx('kick');
							onMiniGameStep({ kind: 'kick_soccer', directionIndex });
						}}
					/>
				{:else if gameState.phase.miniGame.kind === 'bounty_posters'}
					<MiniGameBountyPosters
						miniGame={gameState.phase.miniGame}
						onPickPoster={(posterIndex) => {
							playSfx('posterFlip');
							onMiniGameStep({ kind: 'pick_bounty', posterIndex });
						}}
					/>
				{:else if gameState.phase.miniGame.kind === 'fishing'}
					<MiniGameFishing
						miniGame={gameState.phase.miniGame}
						onCast={(spotIndex) => {
							const spot =
								gameState.phase.kind === 'minigame' && gameState.phase.miniGame.kind === 'fishing'
									? gameState.phase.miniGame.spots[spotIndex]
									: undefined;
							if (spot?.kind === 'points' && spot.delta < 0) playSfx('bomb');
							else if (spot?.kind === 'switch_points') playSfx('swap');
							else playSfx('splash');
							onMiniGameStep({ kind: 'cast_line', spotIndex });
						}}
					/>
				{:else if gameState.phase.miniGame.kind === 'basketball_shot'}
					<MiniGameBasketballShot
						miniGame={gameState.phase.miniGame}
						onShoot={(shotIndex) => {
							playSfx('swish');
							onMiniGameStep({ kind: 'shoot_basketball', shotIndex });
						}}
					/>
				{:else if gameState.phase.miniGame.kind === 'stepping_stones'}
					<MiniGameSteppingStones
						miniGame={gameState.phase.miniGame}
						onStep={(stoneIndex) => {
							const isTrap =
								gameState.phase.kind === 'minigame' &&
								gameState.phase.miniGame.kind === 'stepping_stones' &&
								gameState.phase.miniGame.trapIndices.includes(stoneIndex);
							playSfx(isTrap ? 'mineBlast' : 'hop');
							onMiniGameStep({ kind: 'step_stone', stoneIndex });
						}}
					/>
				{/if}

				{#if gameState.phase.awaitingSwap}
					<SwitchPointsOverlay
						teams={gameState.teams}
						activeTeamIndex={gameState.activeTeamIndex}
						onSelectTarget={(targetTeamIndex) => {
							playSfx('swap');
							onMiniGameStep({ kind: 'select_swap_target', targetTeamIndex });
						}}
						onSkip={() => onMiniGameStep({ kind: 'skip_swap' })}
					/>
				{:else if gameState.phase.outcomeLabel}
					<div class="flex flex-col items-center gap-4">
						<div
							data-testid="minigame.outcome"
							class="rounded-2xl border-2 border-amber-300/60 bg-slate-900/90 px-6 py-3 text-2xl font-black text-amber-300"
						>
							{gameState.phase.outcomeLabel}
						</div>
						<button
							type="button"
							data-testid="minigame.continue"
							onclick={() => onMiniGameStep({ kind: 'continue' })}
							class="cursor-pointer rounded-2xl border-4 border-slate-950 bg-emerald-500 px-8 py-3 text-lg font-black text-white shadow-[0_5px_0_#0f172a] hover:bg-emerald-400"
						>
							Continue to Board
						</button>
					</div>
				{/if}
			</div>
		{:else}
			<VictoryPodium {standings} {onPlayAgain} onBackToHub={onExit} />
		{/if}
	</main>

	<!-- Persistent Bottom Scoreboard Dock -->
	{#if gameState.phase.kind !== 'podium'}
		<TeamScoreboardDock
			teams={gameState.teams}
			activeTeamIndex={gameState.activeTeamIndex}
			onSelectTeam={(teamIndex) => onOverride({ kind: 'set_active_team', teamIndex })}
			onAdjustScore={(teamIndex, delta) => onOverride({ kind: 'adjust_score', teamIndex, delta })}
		/>
	{/if}
</div>
