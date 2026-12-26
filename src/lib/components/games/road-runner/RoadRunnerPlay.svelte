<script lang="ts">
	import type {
		RoadRunnerAction,
		RoadRunnerConfig,
		RoadRunnerPhase,
		RoadRunnerState
	} from '$convex/shared/games/types';
	import { untrack } from 'svelte';
	import type { TeacherOverrideAction } from '$convex/shared/games/brawl_arena';
	import {
		computePodiumStandings,
		resolveQuestionTimerSec
	} from '$convex/shared/games/brawl_arena';
	import {
		loadAudioSettings,
		playRoadRunnerSfx,
		preloadRoadRunnerSfx,
		saveAudioSettings,
		startBgm,
		stopBgm,
		stopRoadRunnerSfx,
		type AudioSettings
	} from '$lib/games/audio';
	import { ROAD_RUNNER_ASSETS } from '$lib/games/road-runner-assets';
	import type { BrawlTeamRoster } from '$lib/games/brawl-roster';
	import {
		ArrowLeft,
		BookOpen,
		Clock,
		Flag,
		Music,
		Pause,
		Play,
		Undo2,
		Volume2,
		VolumeX
	} from '@lucide/svelte';
	import QuestionStage from '$lib/components/games/brawl/QuestionStage.svelte';
	import VictoryPodium, {
		type BrawlClassroomAward
	} from '$lib/components/games/brawl/VictoryPodium.svelte';
	import RoadRunnerBoard from './RoadRunnerBoard.svelte';
	import TacoTimeOverlay from './TacoTimeOverlay.svelte';
	import RoadRunnerRevealOverlay from './RoadRunnerRevealOverlay.svelte';
	import RoadRunnerScoreboardDock from './RoadRunnerScoreboardDock.svelte';
	import RoadRunnerRulesModal from './RoadRunnerRulesModal.svelte';

	let {
		title,
		classLabel,
		config,
		state: gameState,
		imageUrls,
		teamRosters = null,
		studentCharacters = null,
		classroomAward = null,
		canAwardClassroom = false,
		awardingClassroom = false,
		exitLabel = 'Back to Games',
		onAwardWinners,
		onAction,
		onSubmitMc,
		onRevealOpen,
		onJudgeOpen,
		onResolveWrong,
		onOverride,
		onPlayAgain,
		onExit
	}: {
		title: string;
		classLabel?: string;
		config: RoadRunnerConfig;
		state: RoadRunnerState;
		imageUrls: Record<string, string>;
		teamRosters?: readonly BrawlTeamRoster[] | null;
		studentCharacters?: Readonly<Record<string, string>> | null;
		classroomAward?: BrawlClassroomAward | null;
		canAwardClassroom?: boolean;
		awardingClassroom?: boolean;
		exitLabel?: string;
		onAwardWinners?: (teamIds: string[], points: 1 | 2) => void | Promise<void>;
		onAction: (action: RoadRunnerAction) => void;
		onSubmitMc: (optionIndex: number) => void;
		onRevealOpen: () => void;
		onJudgeOpen: (correct: boolean) => void;
		onResolveWrong: (
			resolution: { kind: 'end_turn' } | { kind: 'steal'; teamIndex: number }
		) => void;
		onOverride: (action: TeacherOverrideAction) => void;
		onPlayAgain: () => void;
		onExit: () => void;
	} = $props();

	let audio = $state<AudioSettings>(untrack(() => loadAudioSettings()));
	let bgmOn = $state(false);
	let rulesOpen = $state(false);

	let clockSeconds = $state(untrack(() => Math.max(0, config.gameClockMin * 60)));
	let clockRunning = $state(untrack(() => config.gameClockMin > 0));
	let clockMinutesSeen = untrack(() => config.gameClockMin);

	let arrivedPhase = $state.raw<RoadRunnerPhase | null>(null);

	const phase = $derived(gameState.phase);
	const questionPhase = $derived(gameState.phase.kind === 'question' ? gameState.phase : null);
	const tacoPhase = $derived(gameState.phase.kind === 'taco_time' ? gameState.phase : null);
	const revealPhase = $derived(gameState.phase.kind === 'reveal' ? gameState.phase : null);
	const podiumEndedByTraps = $derived(
		gameState.phase.kind === 'podium' ? gameState.phase.endedByTraps : false
	);

	const arrivalNeeded = $derived.by(() => {
		const current = gameState.phase;
		return (current.kind === 'taco_time' || current.kind === 'reveal') && current.path.length > 1;
	});
	const arrivalComplete = $derived(!arrivalNeeded || arrivedPhase === phase);

	const trapSlots = $derived.by(() => {
		const limit = Math.max(0, Math.floor(config.trapLimit));
		return Array.from({ length: limit }, (_, index) => index < gameState.trapsTriggered);
	});

	const questionProgressLabel = $derived.by(() => {
		const total = gameState.questions.length;
		if (total <= 0) return '';
		if (config.recycleQuestions && gameState.questionsAnsweredCount >= total) {
			return `${gameState.questionsAnsweredCount} answered`;
		}
		const current = Math.min(total, gameState.questionIndex + 1);
		return `Q ${current}/${total}`;
	});

	const clockLabel = $derived.by(() => {
		if (clockSeconds <= 0) return "0:00 Time's Up!";
		const minutes = Math.floor(clockSeconds / 60);
		const seconds = clockSeconds % 60;
		return `${minutes}:${String(seconds).padStart(2, '0')}`;
	});

	const stageBackground = $derived.by(() => {
		if (phase.kind === 'question') return ROAD_RUNNER_ASSETS.backgrounds.question;
		if (phase.kind === 'podium') return ROAD_RUNNER_ASSETS.backgrounds.podium;
		return ROAD_RUNNER_ASSETS.backgrounds.map;
	});

	const standings = $derived(computePodiumStandings(gameState.teams));

	function handleArrivalComplete() {
		arrivedPhase = gameState.phase;
	}

	function handleExit() {
		stopRoadRunnerSfx();
		stopBgm();
		onExit();
	}

	function handlePlayAgain() {
		stopRoadRunnerSfx();
		stopBgm();
		onPlayAgain();
	}

	function updateAudio(next: AudioSettings) {
		audio = next;
		saveAudioSettings(next);
		if (next.muted || next.volume <= 0) {
			bgmOn = false;
			stopBgm();
		}
	}

	function toggleMute() {
		updateAudio({ ...audio, muted: !audio.muted });
	}

	function handleVolumeInput(event: Event) {
		const target = event.currentTarget;
		if (!(target instanceof HTMLInputElement)) return;
		const volume = Number(target.value);
		updateAudio({ muted: volume === 0, volume });
	}

	function toggleBgm() {
		if (bgmOn) {
			bgmOn = false;
			stopBgm();
			return;
		}
		bgmOn = true;
		startBgm(ROAD_RUNNER_ASSETS.sfx.roadRunnerBgm);
	}

	$effect(() => {
		preloadRoadRunnerSfx();
		return () => {
			stopRoadRunnerSfx();
			stopBgm();
		};
	});

	$effect(() => {
		const minutes = config.gameClockMin;
		if (minutes === clockMinutesSeen) return;
		clockMinutesSeen = minutes;
		clockSeconds = Math.max(0, minutes * 60);
		clockRunning = minutes > 0;
	});

	$effect(() => {
		if (!clockRunning || config.gameClockMin <= 0) return;
		const interval = setInterval(() => {
			if (clockSeconds <= 0) {
				clockRunning = false;
				return;
			}
			clockSeconds = Math.max(0, clockSeconds - 1);
			if (clockSeconds === 0) clockRunning = false;
		}, 1000);
		return () => clearInterval(interval);
	});
</script>

<div
	data-testid="road-runner.root"
	class="fixed inset-0 z-40 flex h-dvh w-screen flex-col overflow-hidden bg-stone-950 text-white"
>
	<img
		src={stageBackground}
		alt=""
		aria-hidden="true"
		data-testid="road-runner.stage-bg"
		class="pointer-events-none fixed inset-0 -z-20 size-full object-cover"
	/>
	<div aria-hidden="true" class="pointer-events-none fixed inset-0 -z-10 bg-stone-950/55"></div>

	<header
		class="flex shrink-0 flex-wrap items-center justify-between gap-x-[clamp(8px,1vw,16px)] gap-y-[clamp(4px,0.6dvh,8px)] border-b border-amber-500/35 bg-stone-950/90 px-[clamp(10px,1.4vw,22px)] py-[clamp(5px,0.8dvh,10px)] backdrop-blur-md"
	>
		<div class="flex min-w-0 flex-1 items-center gap-[clamp(6px,0.8vw,12px)]">
			<button
				type="button"
				data-testid="road-runner.exit"
				aria-label={exitLabel}
				title={exitLabel}
				onclick={handleExit}
				class="flex h-[clamp(34px,4.4dvh,44px)] shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-stone-800 px-[clamp(8px,0.8vw,14px)] text-[clamp(12px,1.5dvh,15px)] font-bold text-amber-100 hover:bg-stone-700"
			>
				<ArrowLeft class="size-[clamp(16px,2dvh,22px)] shrink-0" />
				<span class="max-w-[clamp(90px,8vw,180px)] truncate">{exitLabel}</span>
			</button>
			<img
				src={ROAD_RUNNER_ASSETS.characters.roadrunnerHead}
				alt=""
				aria-hidden="true"
				class="h-[clamp(30px,4.2dvh,42px)] w-auto shrink-0 object-contain drop-shadow select-none"
				draggable="false"
			/>
			<div class="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0">
				<h1
					class="max-w-[clamp(140px,28vw,520px)] truncate text-[clamp(17px,2.1dvh,25px)] leading-tight font-black text-amber-300"
				>
					{title}
				</h1>
				{#if classLabel}
					<span
						class="shrink-0 text-[clamp(12px,1.5dvh,16px)] leading-tight font-bold text-stone-300"
					>
						· {classLabel}
					</span>
				{/if}
			</div>
			{#if gameState.lastBanner}
				<div
					role="status"
					data-testid="road-runner.banner"
					class="hidden min-w-0 flex-1 truncate rounded-xl border border-amber-300/45 bg-amber-400/15 px-[clamp(8px,0.9vw,16px)] py-1 text-[clamp(13px,1.7dvh,19px)] font-black tracking-wide text-amber-200 md:block"
				>
					{gameState.lastBanner}
				</div>
			{/if}
		</div>

		<div class="flex shrink-0 flex-wrap items-center gap-[clamp(4px,0.6vw,10px)]">
			{#if config.trapLimit > 0}
				<div
					data-testid="road-runner.trap-tracker"
					role="group"
					aria-label={`Traps triggered: ${gameState.trapsTriggered} of ${config.trapLimit}`}
					class="flex items-center gap-1 rounded-xl border border-amber-500/35 bg-stone-900/85 px-2 py-1"
				>
					<span
						class="text-[clamp(10px,1.35dvh,13px)] font-black tracking-wide text-amber-200/90 uppercase"
					>
						Traps
					</span>
					<div class="flex items-center gap-1">
						{#each trapSlots as triggered, index (index)}
							<span
								data-testid={`road-runner.trap-slot-${index}`}
								data-triggered={triggered ? 'true' : 'false'}
								class="relative flex size-[clamp(18px,2.7dvh,28px)] items-center justify-center rounded-full border-2 {triggered
									? 'border-amber-300 bg-rose-900/80 shadow-[0_0_10px_rgba(250,204,21,0.75)]'
									: 'border-stone-700 bg-stone-800/80'}"
							>
								{#if triggered}
									<img
										src={ROAD_RUNNER_ASSETS.fx.glow}
										alt=""
										aria-hidden="true"
										class="pointer-events-none absolute inset-[-35%] size-[170%] max-w-none object-contain opacity-80"
										draggable="false"
									/>
									<img
										src={ROAD_RUNNER_ASSETS.characters.coyoteWin}
										alt=""
										aria-hidden="true"
										class="relative size-[82%] object-contain drop-shadow select-none"
										draggable="false"
									/>
								{/if}
							</span>
						{/each}
					</div>
					<span class="font-mono text-[clamp(11px,1.45dvh,14px)] font-black text-amber-200">
						{gameState.trapsTriggered}/{config.trapLimit}
					</span>
				</div>
			{:else}
				<span
					data-testid="road-runner.trap-tracker"
					class="rounded-full border border-amber-500/35 bg-stone-900/85 px-3 py-1 text-[clamp(11px,1.45dvh,14px)] font-black text-amber-200"
				>
					Traps: {gameState.trapsTriggered} (no limit)
				</span>
			{/if}

			{#if questionProgressLabel}
				<span
					data-testid="road-runner.progress"
					class="rounded-xl border border-amber-500/35 bg-stone-900/85 px-2.5 py-1 font-mono text-[clamp(11px,1.5dvh,15px)] font-black text-amber-200"
				>
					{questionProgressLabel}
				</span>
			{/if}

			{#if config.gameClockMin > 0}
				<div
					data-testid="road-runner.game-clock"
					class="flex items-center gap-1.5 rounded-xl border px-2 py-1 {clockSeconds <= 0
						? 'border-rose-400/80 bg-rose-950/85'
						: 'border-amber-500/35 bg-stone-900/85'}"
				>
					<Clock
						class="size-[clamp(14px,2dvh,20px)] {clockSeconds <= 0
							? 'text-rose-300'
							: 'text-amber-300'}"
					/>
					<span
						data-testid="road-runner.game-clock-label"
						class="font-mono text-[clamp(12px,1.7dvh,17px)] font-black tabular-nums {clockSeconds <=
						0
							? 'animate-pulse text-rose-200'
							: 'text-amber-100'}"
					>
						{clockLabel}
					</span>
					<button
						type="button"
						data-testid="road-runner.game-clock-toggle"
						disabled={clockSeconds <= 0}
						aria-label={clockRunning ? 'Pause game clock' : 'Resume game clock'}
						onclick={() => (clockRunning = !clockRunning)}
						class="flex size-[clamp(22px,3dvh,28px)] cursor-pointer items-center justify-center rounded-lg bg-stone-800 text-amber-200 hover:bg-stone-700 disabled:cursor-not-allowed disabled:opacity-40"
					>
						{#if clockRunning}
							<Pause class="size-[clamp(12px,1.7dvh,16px)]" />
						{:else}
							<Play class="size-[clamp(12px,1.7dvh,16px)]" />
						{/if}
					</button>
				</div>
			{/if}

			<button
				type="button"
				data-testid="road-runner.rules-btn"
				aria-label="Rules"
				title="How to Play"
				onclick={() => (rulesOpen = true)}
				class="flex h-[clamp(32px,4.2dvh,42px)] cursor-pointer items-center gap-1.5 rounded-xl border border-amber-500/30 bg-stone-900/85 px-2.5 text-[clamp(12px,1.5dvh,15px)] font-bold text-amber-100 hover:bg-stone-800"
			>
				<BookOpen class="size-[clamp(15px,1.9dvh,20px)]" />
				<span class="hidden xl:inline">Rules</span>
			</button>

			<button
				type="button"
				data-testid="road-runner.bgm-toggle"
				aria-label={bgmOn ? 'Turn off background music' : 'Turn on background music'}
				aria-pressed={bgmOn}
				title="Background Music"
				onclick={toggleBgm}
				class="flex size-[clamp(32px,4.2dvh,42px)] cursor-pointer items-center justify-center rounded-xl border transition {bgmOn
					? 'border-amber-300 bg-amber-400 text-stone-950 shadow-[0_0_12px_rgba(250,204,21,0.65)]'
					: 'border-amber-500/30 bg-stone-900/85 text-amber-200 hover:bg-stone-800'}"
			>
				<Music class="size-[clamp(15px,1.9dvh,20px)]" />
			</button>

			<div
				class="flex items-center gap-1 rounded-xl border border-amber-500/25 bg-stone-900/85 px-1.5 py-1"
			>
				<button
					type="button"
					data-testid="road-runner.mute"
					aria-label={audio.muted ? 'Unmute sound' : 'Mute sound'}
					onclick={toggleMute}
					class="flex size-[clamp(26px,3.6dvh,36px)] cursor-pointer items-center justify-center rounded-lg hover:bg-stone-800"
				>
					{#if audio.muted}
						<VolumeX class="size-[clamp(15px,2dvh,20px)] text-rose-400" />
					{:else}
						<Volume2 class="size-[clamp(15px,2dvh,20px)] text-emerald-400" />
					{/if}
				</button>
				<input
					type="range"
					min="0"
					max="1"
					step="0.05"
					aria-label="Sound volume"
					class="w-[clamp(44px,4vw,72px)] accent-amber-400"
					value={audio.muted ? 0 : audio.volume}
					oninput={handleVolumeInput}
				/>
			</div>

			<button
				type="button"
				data-testid="road-runner.undo"
				disabled={gameState.undoStack.length === 0}
				onclick={() => onOverride({ kind: 'undo' })}
				class="flex h-[clamp(32px,4.2dvh,42px)] cursor-pointer items-center gap-1.5 rounded-xl bg-stone-800 px-[clamp(8px,0.8vw,14px)] text-[clamp(12px,1.5dvh,15px)] font-black text-white hover:bg-stone-700 disabled:cursor-not-allowed disabled:opacity-40"
			>
				<Undo2 class="size-[clamp(15px,1.9dvh,20px)]" />
				<span>Undo</span>
			</button>

			{#if phase.kind !== 'podium'}
				<button
					type="button"
					data-testid="road-runner.finish"
					onclick={() => onOverride({ kind: 'finish_game' })}
					class="flex h-[clamp(32px,4.2dvh,42px)] cursor-pointer items-center gap-1.5 rounded-xl bg-amber-500 px-[clamp(8px,0.8vw,14px)] text-[clamp(12px,1.5dvh,15px)] font-black text-stone-950 hover:bg-amber-400"
				>
					<Flag class="size-[clamp(15px,1.9dvh,20px)]" />
					<span>Finish</span>
				</button>
			{/if}
		</div>
	</header>

	<main class="relative flex min-h-0 flex-1 flex-col overflow-hidden">
		{#if questionPhase}
			{@const question = gameState.questions[gameState.questionIndex]}
			{#if question}
				<QuestionStage
					tile={{ label: `Q ${gameState.questionIndex + 1}`, question }}
					teams={gameState.teams}
					attemptingTeamIndex={questionPhase.attemptingTeamIndex}
					isStealAttempt={questionPhase.isStealAttempt}
					eliminatedOptionIndices={questionPhase.eliminatedOptionIndices}
					answerRevealed={questionPhase.answerRevealed}
					pendingWrongChoice={questionPhase.pendingWrongChoice}
					wrongFeedback={questionPhase.wrongFeedback}
					timerSec={resolveQuestionTimerSec(question, config.timerSec)}
					imageUrl={question.imageStorageId ? imageUrls[question.imageStorageId] : undefined}
					{teamRosters}
					{studentCharacters}
					{onSubmitMc}
					{onRevealOpen}
					{onJudgeOpen}
					onEndTurn={() => onResolveWrong({ kind: 'end_turn' })}
					onSteal={(teamIndex) => onResolveWrong({ kind: 'steal', teamIndex })}
					onPlaySfx={(kind) => {
						if (kind === 'correct') playRoadRunnerSfx('meepMeep');
						else if (kind === 'wrong') playRoadRunnerSfx('ohNo');
						else playRoadRunnerSfx('beepTongue');
					}}
					onStopTimerWarn={() => stopRoadRunnerSfx('beepTongue')}
				/>
			{/if}
		{:else if phase.kind === 'podium'}
			<VictoryPodium
				{standings}
				{teamRosters}
				{studentCharacters}
				{classroomAward}
				{canAwardClassroom}
				{awardingClassroom}
				{exitLabel}
				brandImageUrl={ROAD_RUNNER_ASSETS.characters.roadrunnerRunA}
				emblemImageUrl={ROAD_RUNNER_ASSETS.characters.sombrero}
				teamBadgeImageUrl={ROAD_RUNNER_ASSETS.characters.sombrero}
				subtitle={podiumEndedByTraps ? 'Wile E. Coyote sprung the final trap!' : undefined}
				testId="road-runner.podium"
				{onAwardWinners}
				onPlayAgain={handlePlayAgain}
				onBackToHub={handleExit}
			/>
		{:else}
			<div
				class="[container-type:size] relative flex size-full min-h-0 items-center justify-center overflow-hidden p-[clamp(4px,0.8vw,14px)]"
			>
				<RoadRunnerBoard
					{config}
					state={gameState}
					{onAction}
					onArrivalComplete={handleArrivalComplete}
				/>
				{#if tacoPhase && arrivalComplete}
					<TacoTimeOverlay
						options={tacoPhase.options}
						onPickTaco={(optionIndex) => onAction({ kind: 'pick_taco', optionIndex })}
					/>
				{:else if revealPhase && arrivalComplete}
					<RoadRunnerRevealOverlay
						phase={revealPhase}
						trapLimit={config.trapLimit}
						onContinue={() => onAction({ kind: 'continue_after_reveal' })}
					/>
				{/if}
			</div>
		{/if}
	</main>

	{#if phase.kind !== 'podium'}
		<RoadRunnerScoreboardDock
			teams={gameState.teams}
			activeTeamIndex={gameState.activeTeamIndex}
			{teamRosters}
			{studentCharacters}
			onSetActiveTeam={(teamIndex) => onOverride({ kind: 'set_active_team', teamIndex })}
			onAdjustScore={(teamIndex, delta) => onOverride({ kind: 'adjust_score', teamIndex, delta })}
			onSelectMemberTurn={(teamIndex, memberIndex) =>
				onOverride({ kind: 'set_team_member_turn', teamIndex, memberIndex })}
		/>
	{/if}

	{#if rulesOpen}
		<RoadRunnerRulesModal onClose={() => (rulesOpen = false)} />
	{/if}
</div>
