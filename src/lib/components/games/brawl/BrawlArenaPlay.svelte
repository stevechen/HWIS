<script lang="ts">
	import type { BrawlArenaConfig, BrawlArenaState } from '$convex/shared/games/types';
	import type {
		BrawlMiniGameStepAction,
		TeacherOverrideAction
	} from '$convex/shared/games/brawl_arena';
	import {
		computePodiumStandings,
		resolveQuestionTimerSec
	} from '$convex/shared/games/brawl_arena';
	import {
		loadAudioSettings,
		playSfx,
		preloadSfx,
		saveAudioSettings,
		stopAllSfx,
		stopSfx
	} from '$lib/games/audio';
	import { BRAWL_ASSETS, getQuestionBackgroundUrl } from '$lib/games/brawl-assets';
	import { ArrowLeft, Flag, Maximize, Minimize, Undo2, Volume2, VolumeX } from '@lucide/svelte';
	import BoardGrid from './BoardGrid.svelte';
	import QuestionStage from './QuestionStage.svelte';
	import TeamScoreboardDock, { type BrawlTeamRoster } from './TeamScoreboardDock.svelte';
	import SwitchPointsOverlay from './SwitchPointsOverlay.svelte';
	import MiniGameMysteryBoxes from './MiniGameMysteryBoxes.svelte';
	import MiniGameSpinWheel from './MiniGameSpinWheel.svelte';
	import MiniGameMinesweeper from './MiniGameMinesweeper.svelte';
	import MiniGameSoccerShot from './MiniGameSoccerShot.svelte';
	import MiniGameBountyPosters from './MiniGameBountyPosters.svelte';
	import MiniGameFishing from './MiniGameFishing.svelte';
	import MiniGameBasketballShot from './MiniGameBasketballShot.svelte';
	import MiniGameSteppingStones from './MiniGameSteppingStones.svelte';
	import VictoryPodium, { type BrawlClassroomAward } from './VictoryPodium.svelte';

	let {
		title,
		classLabel,
		config,
		state: gameState,
		imageUrls,
		teamRosters = null,
		classroomAward = null,
		canAwardClassroom = false,
		awardingClassroom = false,
		exitLabel = 'Back to Games',
		onAwardWinners,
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
		teamRosters?: readonly BrawlTeamRoster[] | null;
		classroomAward?: BrawlClassroomAward | null;
		canAwardClassroom?: boolean;
		awardingClassroom?: boolean;
		exitLabel?: string;
		onAwardWinners?: (teamIds: string[], points: 1 | 2) => void | Promise<void>;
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
	let soccerFollowupTimer: ReturnType<typeof setTimeout> | undefined;

	function clearSoccerFollowup() {
		if (soccerFollowupTimer !== undefined) {
			clearTimeout(soccerFollowupTimer);
			soccerFollowupTimer = undefined;
		}
	}

	function handleExit() {
		clearSoccerFollowup();
		stopAllSfx();
		onExit();
	}

	function handlePlayAgain() {
		clearSoccerFollowup();
		stopAllSfx();
		onPlayAgain();
	}

	const tilesRemaining = $derived(gameState.tiles.filter((t) => !t.used).length);
	const standings = $derived(computePodiumStandings(gameState.teams));
	const activeTeam = $derived(gameState.teams[gameState.activeTeamIndex]);
	const activeSpeakerName = $derived.by(() => {
		if (!activeTeam || !teamRosters) return null;
		const roster = teamRosters.find((r) => r.teamId === activeTeam.id);
		if (!roster || roster.memberNames.length === 0) return null;
		const idx =
			(((activeTeam.memberTurnIndex ?? 0) % roster.memberNames.length) +
				roster.memberNames.length) %
			roster.memberNames.length;
		return roster.memberNames[idx] ?? null;
	});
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

	$effect(() => {
		preloadSfx();
		return () => {
			clearSoccerFollowup();
			stopAllSfx();
		};
	});

	$effect(() => {
		if (gameState.phase.kind !== 'minigame' || gameState.phase.miniGame.kind !== 'soccer_shot') {
			clearSoccerFollowup();
		}
	});

	// Play celebratory victory jingle once when entering podium phase.
	let playedVictory = $state(false);
	$effect(() => {
		if (gameState.phase.kind === 'podium' && !playedVictory) {
			playedVictory = true;
			playSfx('victory');
		} else if (gameState.phase.kind !== 'podium' && playedVictory) {
			playedVictory = false;
			stopSfx('victory');
		}
	});
</script>

<div
	data-testid="brawl.arena"
	class="relative isolate flex h-dvh w-screen flex-col overflow-hidden bg-slate-950 text-white"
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
		class="flex shrink-0 items-center justify-between gap-3 border-b border-slate-700/80 bg-slate-950/88 px-[clamp(14px,1.8vw,28px)] py-[clamp(6px,0.9dvh,12px)] backdrop-blur-md"
	>
		<div class="flex min-w-0 items-center gap-[clamp(8px,1vw,14px)]">
			<button
				type="button"
				onclick={handleExit}
				aria-label="Exit to Games Hub"
				class="flex size-[clamp(38px,4.8dvh,48px)] shrink-0 cursor-pointer items-center justify-center rounded-lg bg-slate-800 text-slate-200 hover:bg-slate-700"
			>
				<ArrowLeft class="size-[clamp(18px,2.2dvh,24px)]" />
			</button>
			<img
				src={BRAWL_ASSETS.brand.logo}
				alt=""
				aria-hidden="true"
				class="size-[clamp(32px,4.2dvh,44px)] shrink-0 object-contain drop-shadow"
			/>
			<div class="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-0">
				<h1 class="truncate text-[clamp(20px,2.4dvh,28px)] leading-tight font-black text-amber-300">
					{title}
				</h1>
				<span
					class="shrink-0 text-[clamp(18px,2.1dvh,24px)] leading-tight font-bold text-slate-200"
				>
					{tilesRemaining}/{gameState.tiles.length} tiles left{#if classLabel}
						{' '}· {classLabel}{/if}
				</span>
				{#if gameState.phase.kind !== 'podium' && activeTeam && activeSpeakerName}
					<span
						data-testid="brawl.turn-indicator"
						class="shrink-0 rounded-full border border-emerald-400/50 bg-emerald-500/20 px-3 py-0.5 text-[clamp(14px,1.7dvh,20px)] leading-tight font-bold text-emerald-200"
					>
						{activeTeam.name} · {activeSpeakerName}'s turn
					</span>
				{/if}
			</div>
		</div>

		{#if gameState.lastBanner}
			<div
				role="status"
				class="hidden min-w-0 truncate rounded-xl border border-amber-300/45 bg-amber-400/20 px-4 py-1 text-[clamp(18px,2.2dvh,26px)] font-black tracking-wide text-amber-200 md:block"
			>
				{gameState.lastBanner}
			</div>
		{/if}

		<div class="flex shrink-0 items-center gap-[clamp(6px,0.8vw,12px)]">
			<button
				type="button"
				data-testid="brawl.undo"
				disabled={gameState.undoStack.length === 0}
				onclick={() => onOverride({ kind: 'undo' })}
				class="flex cursor-pointer items-center gap-1.5 rounded-lg bg-slate-800 px-[clamp(12px,1.2vw,20px)] py-[clamp(6px,0.8dvh,10px)] text-[clamp(18px,2.1dvh,24px)] font-black text-white hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
			>
				<Undo2 class="size-[clamp(18px,2.2dvh,24px)]" />
				<span>Undo</span>
			</button>
			{#if gameState.phase.kind !== 'podium'}
				<button
					type="button"
					data-testid="brawl.finish-game"
					onclick={() => onOverride({ kind: 'finish_game' })}
					class="flex cursor-pointer items-center gap-1.5 rounded-lg bg-amber-500 px-[clamp(12px,1.2vw,20px)] py-[clamp(6px,0.8dvh,10px)] text-[clamp(18px,2.1dvh,24px)] font-black text-slate-950 hover:bg-amber-400"
				>
					<Flag class="size-[clamp(18px,2.2dvh,24px)]" />
					<span>Finish Game</span>
				</button>
			{/if}

			<div class="flex items-center gap-1.5 rounded-lg bg-slate-800 px-2 py-1">
				<button
					type="button"
					aria-label={audio.muted ? 'Unmute sound' : 'Mute sound'}
					onclick={() => updateAudio({ ...audio, muted: !audio.muted })}
					class="flex size-[clamp(34px,4.2dvh,44px)] cursor-pointer items-center justify-center rounded hover:bg-slate-700"
				>
					{#if audio.muted}
						<VolumeX class="size-[clamp(18px,2.2dvh,24px)] text-rose-400" />
					{:else}
						<Volume2 class="size-[clamp(18px,2.2dvh,24px)] text-emerald-400" />
					{/if}
				</button>
				<input
					type="range"
					min="0"
					max="1"
					step="0.05"
					aria-label="Sound volume"
					class="w-[clamp(56px,5vw,84px)] accent-amber-400"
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
				class="flex size-[clamp(38px,4.8dvh,48px)] cursor-pointer items-center justify-center rounded-lg bg-slate-800 text-slate-200 hover:bg-slate-700"
			>
				{#if isFullscreen}
					<Minimize class="size-[clamp(18px,2.2dvh,24px)]" />
				{:else}
					<Maximize class="size-[clamp(18px,2.2dvh,24px)]" />
				{/if}
			</button>
		</div>
	</header>

	<!-- Main Stage -->
	<main class="relative flex min-h-0 flex-1 flex-col overflow-hidden">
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
				timerSec={resolveQuestionTimerSec(tile.question, config.timerSec)}
				imageUrl={tile.question.imageStorageId
					? imageUrls[tile.question.imageStorageId]
					: undefined}
				{teamRosters}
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
			<div
				class="flex h-full min-h-0 w-full flex-col items-center justify-between gap-[clamp(8px,1.4dvh,20px)] px-[clamp(16px,2.2vw,40px)] py-[clamp(10px,1.4dvh,22px)]"
			>
				{#if gameState.phase.miniGame.kind === 'mystery_boxes'}
					<MiniGameMysteryBoxes
						miniGame={gameState.phase.miniGame}
						onPickBox={(boxIndex) => {
							const eff =
								gameState.phase.kind === 'minigame' &&
								gameState.phase.miniGame.kind === 'mystery_boxes'
									? gameState.phase.miniGame.boxes[boxIndex]
									: undefined;
							if (eff?.kind === 'lose_all') {
								playSfx('loseAll');
							} else if (eff?.kind === 'points' && eff.delta < 0) {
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
							const scored =
								gameState.phase.kind === 'minigame' &&
								gameState.phase.miniGame.kind === 'soccer_shot' &&
								gameState.phase.miniGame.goalieDive !== directionIndex;
							playSfx('kick');
							clearSoccerFollowup();
							soccerFollowupTimer = setTimeout(() => {
								soccerFollowupTimer = undefined;
								playSfx(scored ? 'goal' : 'miss');
							}, 180);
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
							const shot =
								gameState.phase.kind === 'minigame' &&
								gameState.phase.miniGame.kind === 'basketball_shot'
									? gameState.phase.miniGame.shots[shotIndex]
									: undefined;
							playSfx(shot?.made ? 'swish' : 'rimOut');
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
							playSfx(isTrap ? 'stoneTrap' : 'hop');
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
					<div
						class="flex shrink-0 flex-wrap items-center justify-center gap-[clamp(14px,2vw,32px)]"
					>
						<div
							data-testid="minigame.outcome"
							class="rounded-2xl border-4 border-amber-300/80 bg-slate-900/95 px-[clamp(20px,2.6vw,44px)] py-[clamp(8px,1.2dvh,16px)] text-[clamp(24px,3.6dvh,48px)] font-black text-amber-300 shadow-xl"
						>
							{gameState.phase.outcomeLabel}
						</div>
						<button
							type="button"
							data-testid="minigame.continue"
							onclick={() => onMiniGameStep({ kind: 'continue' })}
							class="cursor-pointer rounded-2xl border-4 border-slate-950 bg-emerald-500 px-[clamp(24px,3vw,52px)] py-[clamp(10px,1.4dvh,18px)] text-[clamp(22px,3dvh,40px)] font-black text-white shadow-[0_5px_0_#0f172a] hover:bg-emerald-400"
						>
							Continue to Board
						</button>
					</div>
				{/if}
			</div>
		{:else}
			<VictoryPodium
				{standings}
				{teamRosters}
				{classroomAward}
				{canAwardClassroom}
				{awardingClassroom}
				{exitLabel}
				{onAwardWinners}
				onPlayAgain={handlePlayAgain}
				onBackToHub={handleExit}
			/>
		{/if}
	</main>

	<!-- Persistent Bottom Scoreboard Dock -->
	{#if gameState.phase.kind !== 'podium'}
		<TeamScoreboardDock
			teams={gameState.teams}
			activeTeamIndex={gameState.activeTeamIndex}
			{teamRosters}
			onSelectTeam={(teamIndex) => onOverride({ kind: 'set_active_team', teamIndex })}
			onSelectMember={(teamIndex, memberIndex) =>
				onOverride({ kind: 'set_team_member_turn', teamIndex, memberIndex })}
			onAdjustScore={(teamIndex, delta) => onOverride({ kind: 'adjust_score', teamIndex, delta })}
		/>
	{/if}
</div>
