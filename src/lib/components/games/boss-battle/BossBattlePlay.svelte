<script lang="ts">
	import type {
		BossBattleAction,
		BossBattleConfig,
		BossBattlePhase,
		BossBattleState,
		TeamState
	} from '$convex/shared/games/types';
	import { untrack } from 'svelte';
	import type { TeacherOverrideAction } from '$convex/shared/games/brawl_arena';
	import {
		computePodiumStandings,
		resolveQuestionTimerSec
	} from '$convex/shared/games/brawl_arena';
	import {
		BOSS_BATTLE_HERO_META,
		computeComboMultiplier,
		getBossBattleStage,
		getTeamWardIds,
		hasTeamWard,
		resolveBossBattleHeroId
	} from '$convex/shared/games/boss_battle';
	import {
		loadAudioSettings,
		playBossBattleSfx,
		preloadBossBattleSfx,
		saveAudioSettings,
		type AudioSettings
	} from '$lib/games/audio';
	import {
		BOSS_BATTLE_ASSETS,
		BOSS_BATTLE_BOSS_ASSETS,
		BOSS_BATTLE_HERO_ASSETS
	} from '$lib/games/boss-battle-assets';
	import type { BrawlTeamRoster } from '$lib/games/brawl-roster';
	import {
		ArrowLeft,
		BookOpen,
		Flag,
		Flame,
		Shield,
		Undo2,
		Volume2,
		VolumeX
	} from '@lucide/svelte';
	import QuestionStage from '$lib/components/games/brawl/QuestionStage.svelte';
	import VictoryPodium, {
		type BrawlClassroomAward
	} from '$lib/components/games/brawl/VictoryPodium.svelte';
	import BossBattleArenaCanvas from './BossBattleArenaCanvas.svelte';
	import BossBattleHeroAvatar from './BossBattleHeroAvatar.svelte';
	import BossBattleMovePicker from './BossBattleMovePicker.svelte';
	import BossBattleScoreboardDock from './BossBattleScoreboardDock.svelte';
	import BossBattleRulesModal from './BossBattleRulesModal.svelte';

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
		config: BossBattleConfig;
		state: BossBattleState;
		imageUrls: Record<string, string>;
		teamRosters?: readonly BrawlTeamRoster[] | null;
		studentCharacters?: Readonly<Record<string, string>> | null;
		classroomAward?: BrawlClassroomAward | null;
		canAwardClassroom?: boolean;
		awardingClassroom?: boolean;
		exitLabel?: string;
		onAwardWinners?: (teamIds: string[], points: 1 | 2) => void | Promise<void>;
		onAction: (action: BossBattleAction) => void;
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
	let rulesOpen = $state(false);
	let settledPhase = $state.raw<BossBattlePhase | null>(null);

	$effect(() => {
		preloadBossBattleSfx();
	});

	const phase = $derived(gameState.phase);
	const questionPhase = $derived(gameState.phase.kind === 'question' ? gameState.phase : null);
	const choosePhase = $derived(gameState.phase.kind === 'choose_action' ? gameState.phase : null);
	const resolvePhase = $derived(gameState.phase.kind === 'action_resolve' ? gameState.phase : null);
	const bossTurnPhase = $derived(gameState.phase.kind === 'boss_turn' ? gameState.phase : null);
	const spotlightTeamIndex = $derived(
		resolvePhase
			? resolvePhase.actingTeamIndex
			: bossTurnPhase
				? bossTurnPhase.targetTeamIndex
				: gameState.activeTeamIndex
	);
	const activeTeam = $derived(gameState.teams[spotlightTeamIndex] ?? gameState.teams[0]);
	const activeHeroId = $derived(resolveBossBattleHeroId(activeTeam?.mascotId, spotlightTeamIndex));
	const activeHeroMeta = $derived(BOSS_BATTLE_HERO_META[activeHeroId]);
	const wardTeamIds = $derived(getTeamWardIds(gameState));
	const spotlightHasWard = $derived(hasTeamWard(gameState, spotlightTeamIndex));
	const stageIndex = $derived(gameState.bossStageIndex ?? 0);
	const stageCount = $derived(gameState.bossStageCount ?? 1);
	const currentStage = $derived(getBossBattleStage(stageIndex));
	const currentBossAssets = $derived(BOSS_BATTLE_BOSS_ASSETS[currentStage.id]);
	const hpPercent = $derived(
		gameState.bossMaxHp > 0
			? Math.max(0, Math.min(100, (gameState.bossHp / gameState.bossMaxHp) * 100))
			: 0
	);
	const comboMult = $derived(computeComboMultiplier(gameState.combo));
	const standings = $derived(computePodiumStandings(gameState.teams));
	const shieldSlots = $derived(
		Array.from({ length: gameState.partyShieldMax }, (_, i) => i < gameState.partyShield)
	);
	const questionProgressLabel = $derived.by(() => {
		const total = gameState.questions.length;
		if (total <= 0) return '';
		if (config.recycleQuestions && gameState.questionsAnsweredCount >= total) {
			return `${gameState.questionsAnsweredCount} answered`;
		}
		const current = Math.min(total, gameState.questionIndex + 1);
		return `Q ${current}/${total}`;
	});
	const podiumSubtitle = $derived.by(() => {
		if (phase.kind !== 'podium') return undefined;
		if (phase.outcome === 'boss_defeated') {
			return stageCount > 1
				? `All ${stageCount} Bosses defeated! Total damage: ${gameState.totalDamageDealt} · Max combo: ${gameState.maxCombo}×`
				: `${currentStage.name} defeated! Total damage: ${gameState.totalDamageDealt} · Max combo: ${gameState.maxCombo}×`;
		}
		if (phase.outcome === 'party_defeated') {
			return `Shields shattered! ${gameState.bossHp} HP remained on ${currentStage.name}.`;
		}
		if (phase.outcome === 'deck_completed') {
			return `Question deck complete! ${gameState.totalDamageDealt} total damage dealt.`;
		}
		return `Battle ended! ${gameState.totalDamageDealt} total damage dealt.`;
	});
	const showContinue = $derived(
		(resolvePhase !== null || bossTurnPhase !== null) && settledPhase === phase
	);

	function resolveTeamHeroBadge(team: TeamState, fallbackIdx: number): string {
		const realIdx = gameState.teams.findIndex((t) => t.id === team.id);
		const heroId = resolveBossBattleHeroId(team.mascotId, realIdx >= 0 ? realIdx : fallbackIdx);
		return BOSS_BATTLE_HERO_ASSETS[heroId].master;
	}

	function updateAudio(next: AudioSettings) {
		audio = next;
		saveAudioSettings(next);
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

	function handleSequenceComplete() {
		settledPhase = gameState.phase;
	}
</script>

<div
	data-testid="boss-battle.root"
	class="fixed inset-0 z-40 flex h-dvh w-screen flex-col overflow-hidden bg-stone-950 text-white"
>
	<img
		src={BOSS_BATTLE_ASSETS.backdrop}
		alt=""
		aria-hidden="true"
		class="pointer-events-none fixed inset-0 -z-20 size-full object-cover blur-[2px]"
	/>
	<div aria-hidden="true" class="pointer-events-none fixed inset-0 -z-10 bg-stone-950/72"></div>

	<!-- Top Raid HUD: LEFT = Hero Party | CENTER = Utilities | RIGHT = Boss Stage -->
	<header
		aria-label={classLabel ? `${title} · ${classLabel}` : title}
		class="flex shrink-0 flex-wrap items-center justify-between gap-x-[clamp(8px,1vw,16px)] gap-y-[clamp(4px,0.6dvh,8px)] border-b border-amber-500/35 bg-stone-950/92 px-[clamp(10px,1.4vw,22px)] py-[clamp(5px,0.8dvh,10px)] backdrop-blur-md"
	>
		<!-- LEFT: Hero Party Status (matches Heroes standing on LEFT of arena) -->
		<div
			data-testid="boss-battle.hero-hud"
			class="flex min-w-0 items-center gap-[clamp(6px,0.8vw,12px)]"
		>
			<button
				type="button"
				data-testid="boss-battle.exit"
				aria-label={exitLabel}
				title={exitLabel}
				onclick={onExit}
				class="flex h-[clamp(34px,4.4dvh,44px)] shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-stone-800 px-[clamp(8px,0.8vw,14px)] text-[clamp(12px,1.5dvh,15px)] font-bold text-amber-100 hover:bg-stone-700"
			>
				<ArrowLeft class="size-[clamp(16px,2dvh,22px)] shrink-0" />
				<span class="hidden max-w-[120px] truncate xl:inline">{exitLabel}</span>
			</button>

			<BossBattleHeroAvatar
				heroId={activeHeroId}
				teamColor={activeTeam?.color}
				class="size-[clamp(34px,4.4dvh,44px)]"
			/>

			<div class="min-w-0">
				<div class="flex items-center gap-1.5">
					<span class="truncate text-[clamp(12px,1.6dvh,16px)] font-black text-sky-100">
						{activeTeam?.name ?? 'Party'}
					</span>
					<span class="hidden truncate text-[11px] font-semibold text-sky-300/80 md:inline">
						· {activeHeroMeta.name}
					</span>
				</div>
				<div class="flex flex-wrap items-center gap-1.5">
					{#if gameState.partyShieldMax > 0}
						<div
							data-testid="boss-battle.shields"
							role="group"
							aria-label={`Party shields: ${gameState.partyShield} of ${gameState.partyShieldMax}`}
							class="flex items-center gap-0.5 rounded-lg border border-sky-500/40 bg-stone-900/90 px-1.5 py-0.5"
						>
							{#each shieldSlots as intact, i (i)}
								<Shield
									class="size-[clamp(13px,1.8dvh,18px)] {intact
										? 'fill-sky-400 text-sky-300'
										: 'text-stone-600'}"
								/>
							{/each}
							{#if spotlightHasWard}
								<span
									data-testid="boss-battle.ward-badge"
									class="ml-1 rounded bg-sky-500/25 px-1 py-0.5 text-[10px] leading-none font-black text-cyan-200 uppercase ring-1 ring-sky-400/50"
								>
									Ward
								</span>
							{/if}
						</div>
					{/if}
					{#if gameState.combo > 0}
						<span
							data-testid="boss-battle.combo-badge"
							class="rounded-lg border border-amber-400/50 bg-amber-500/20 px-2 py-0.5 font-mono text-[clamp(10px,1.3dvh,13px)] font-black text-amber-200"
						>
							{gameState.combo}× ({comboMult}×)
						</span>
					{/if}
				</div>
			</div>
		</div>

		<!-- CENTER: Utility Controls -->
		<div class="flex shrink-0 flex-wrap items-center gap-[clamp(4px,0.5vw,8px)]">
			{#if questionProgressLabel}
				<span
					data-testid="boss-battle.progress"
					class="rounded-xl border border-amber-500/35 bg-stone-900/85 px-2.5 py-1 font-mono text-[clamp(11px,1.4dvh,14px)] font-black text-amber-200"
				>
					{questionProgressLabel}
				</span>
			{/if}

			<button
				type="button"
				data-testid="boss-battle.rules-btn"
				aria-label="Rules"
				title="How to Play"
				onclick={() => (rulesOpen = true)}
				class="flex h-[clamp(30px,4dvh,40px)] cursor-pointer items-center gap-1 rounded-xl border border-amber-500/30 bg-stone-900/85 px-2 text-[clamp(12px,1.4dvh,14px)] font-bold text-amber-100 hover:bg-stone-800"
			>
				<BookOpen class="size-[clamp(14px,1.8dvh,19px)]" />
				<span class="hidden 2xl:inline">Rules</span>
			</button>

			<div
				class="flex items-center gap-1 rounded-xl border border-amber-500/25 bg-stone-900/85 px-1 py-0.5"
			>
				<button
					type="button"
					data-testid="boss-battle.mute"
					aria-label={audio.muted ? 'Unmute sound' : 'Mute sound'}
					onclick={toggleMute}
					class="flex size-[clamp(24px,3.2dvh,32px)] cursor-pointer items-center justify-center rounded-lg hover:bg-stone-800"
				>
					{#if audio.muted}
						<VolumeX class="size-[clamp(14px,1.8dvh,18px)] text-rose-400" />
					{:else}
						<Volume2 class="size-[clamp(14px,1.8dvh,18px)] text-emerald-400" />
					{/if}
				</button>
				<input
					type="range"
					min="0"
					max="1"
					step="0.05"
					aria-label="Sound volume"
					class="w-[clamp(40px,3.6vw,64px)] accent-amber-400"
					value={audio.muted ? 0 : audio.volume}
					oninput={handleVolumeInput}
				/>
			</div>

			<button
				type="button"
				data-testid="boss-battle.undo"
				disabled={gameState.undoStack.length === 0}
				onclick={() => onOverride({ kind: 'undo' })}
				class="flex h-[clamp(30px,4dvh,40px)] cursor-pointer items-center gap-1 rounded-xl bg-stone-800 px-2.5 text-[clamp(11px,1.4dvh,14px)] font-black text-white hover:bg-stone-700 disabled:cursor-not-allowed disabled:opacity-40"
			>
				<Undo2 class="size-[clamp(14px,1.8dvh,18px)]" />
				<span class="hidden sm:inline">Undo</span>
			</button>

			{#if phase.kind !== 'podium'}
				<button
					type="button"
					data-testid="boss-battle.finish"
					onclick={() => onOverride({ kind: 'finish_game' })}
					class="flex h-[clamp(30px,4dvh,40px)] cursor-pointer items-center gap-1 rounded-xl bg-amber-500 px-2.5 text-[clamp(11px,1.4dvh,14px)] font-black text-stone-950 hover:bg-amber-400"
				>
					<Flag class="size-[clamp(14px,1.8dvh,18px)]" />
					<span class="hidden sm:inline">Finish</span>
				</button>
			{/if}
		</div>

		<!-- RIGHT: Boss Stage & HP Bar (matches Boss standing on RIGHT of arena) -->
		<div
			data-testid="boss-battle.boss-hud"
			class="flex min-w-0 items-center justify-end gap-[clamp(6px,0.8vw,12px)] text-right"
		>
			<div class="min-w-0">
				<div class="flex items-center justify-end gap-1.5">
					{#if gameState.bossEnraged}
						<span
							data-testid="boss-battle.enraged-badge"
							class="inline-flex items-center gap-0.5 rounded bg-orange-600 px-1.5 py-0.5 text-[10px] font-black tracking-wide text-white uppercase"
						>
							<Flame class="size-3" />
							Enraged
						</span>
					{/if}
					<span
						data-testid="boss-battle.stage-badge"
						class="rounded bg-stone-800 px-1.5 py-0.5 font-mono text-[10px] font-black text-amber-300 uppercase ring-1 ring-amber-500/40"
					>
						Stage {stageIndex + 1}/{stageCount}
					</span>
					<span class="truncate text-[clamp(13px,1.8dvh,18px)] font-black text-amber-200">
						{currentStage.name}
					</span>
				</div>
				<div class="mt-0.5 flex items-center justify-end gap-2">
					<span
						data-testid="boss-battle.hp-text"
						class="font-mono text-[clamp(11px,1.4dvh,14px)] font-black text-amber-200 tabular-nums"
					>
						{gameState.bossHp}/{gameState.bossMaxHp}
					</span>
					<div
						class="relative h-3 w-[clamp(110px,16vw,230px)] overflow-hidden rounded-full border bg-stone-900 {currentStage.element ===
						'ice'
							? 'border-cyan-400/75'
							: currentStage.element === 'void'
								? 'border-fuchsia-400/75'
								: 'border-amber-400/75'}"
					>
						<div
							data-testid="boss-battle.hp-bar"
							class="ml-auto h-full transition-all duration-300 {gameState.bossEnraged
								? 'bg-gradient-to-l from-red-700 via-orange-500 to-yellow-400'
								: currentStage.element === 'ice'
									? 'bg-gradient-to-l from-blue-700 via-cyan-500 to-sky-200'
									: currentStage.element === 'void'
										? 'bg-gradient-to-l from-purple-900 via-fuchsia-600 to-rose-400'
										: 'bg-gradient-to-l from-orange-700 via-orange-500 to-amber-400'}"
							style={`width: ${hpPercent}%;`}
						></div>
						{#if config.enrageEnabled}
							<span
								aria-hidden="true"
								class="pointer-events-none absolute top-0 bottom-0 left-1/2 w-[2px] -translate-x-1/2 bg-white/70"
							></span>
						{/if}
					</div>
				</div>
			</div>
			<img
				src={currentBossAssets.master}
				alt={currentStage.name}
				class="size-[clamp(34px,4.4dvh,46px)] shrink-0 -scale-x-100 object-contain"
			/>
		</div>
	</header>

	<main class="relative flex min-h-0 flex-1 flex-col overflow-hidden">
		{#if questionPhase}
			{const question = $derived(gameState.questions[gameState.questionIndex])}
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
					canUndo={gameState.undoStack.length > 0}
					{onSubmitMc}
					{onRevealOpen}
					{onJudgeOpen}
					onEndTurn={() => onResolveWrong({ kind: 'end_turn' })}
					onSteal={(teamIndex) => onResolveWrong({ kind: 'steal', teamIndex })}
					onUndo={() => onOverride({ kind: 'undo' })}
					onPlaySfx={(kind) => playBossBattleSfx(kind)}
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
				brandImageUrl={BOSS_BATTLE_HERO_ASSETS.aegis.master}
				emblemImageUrl={currentBossAssets.master}
				resolveTeamBadgeUrl={resolveTeamHeroBadge}
				pixelatedBadges={false}
				subtitle={podiumSubtitle}
				testId="boss-battle.podium"
				{onAwardWinners}
				{onPlayAgain}
				onBackToHub={onExit}
			/>
		{:else}
			<div
				class="[container-type:size] relative flex size-full min-h-0 items-center justify-center overflow-hidden p-[clamp(4px,0.8vw,14px)]"
			>
				<BossBattleArenaCanvas
					phase={gameState.phase}
					teams={gameState.teams}
					activeTeamIndex={gameState.activeTeamIndex}
					bossStageIndex={stageIndex}
					bossStageCount={stageCount}
					bossEnraged={gameState.bossEnraged}
					wardActive={spotlightHasWard}
					{wardTeamIds}
					bossDefeated={gameState.bossHp === 0}
					onSequenceComplete={handleSequenceComplete}
				/>

				{#if phase.kind === 'arena'}
					<div
						class="absolute bottom-[4%] left-1/2 z-20 flex -translate-x-1/2 flex-wrap items-center justify-center gap-3 rounded-2xl border-2 border-amber-400/60 bg-stone-950/90 px-5 py-3 shadow-2xl backdrop-blur-md"
					>
						<span class="text-[clamp(13px,1.8dvh,18px)] font-black text-amber-200">
							{activeTeam?.name ?? 'Team'} ({activeHeroMeta.name})'s Turn
						</span>
						<button
							type="button"
							data-testid="boss-battle.ask-question"
							onclick={() => onAction({ kind: 'ask_question' })}
							class="cursor-pointer rounded-xl border-2 border-stone-950 bg-amber-400 px-5 py-2 text-[clamp(14px,2dvh,20px)] font-black text-stone-950 shadow-[0_3px_0_#0f172a] hover:bg-amber-300"
						>
							Next Question
						</button>
					</div>
				{:else if choosePhase}
					<BossBattleMovePicker
						team={gameState.teams[choosePhase.actingTeamIndex]}
						combo={gameState.combo}
						bossEnraged={gameState.bossEnraged}
						partyShield={gameState.partyShield}
						partyShieldMax={gameState.partyShieldMax}
						onChooseMove={(moveId) => onAction({ kind: 'choose_move', moveId })}
					/>
				{:else if resolvePhase || bossTurnPhase}
					<div
						role="status"
						data-testid="boss-battle.outcome-bar"
						class="absolute bottom-[4%] left-1/2 z-20 flex max-w-[92%] -translate-x-1/2 flex-wrap items-center justify-center gap-3 rounded-2xl border-2 bg-stone-950/92 px-5 py-3 shadow-2xl backdrop-blur-md {bossTurnPhase
							? bossTurnPhase.blockedByWard
								? 'border-sky-400/75'
								: 'border-rose-500/80'
							: 'border-amber-400/75'}"
					>
						<span class="text-[clamp(13px,2dvh,20px)] font-black text-white">
							{resolvePhase?.label ?? bossTurnPhase?.label}
						</span>
						<button
							type="button"
							data-testid="boss-battle.continue"
							onclick={() => onAction({ kind: 'continue_after_resolve' })}
							class="cursor-pointer rounded-xl border-2 border-stone-950 bg-amber-400 px-5 py-2 text-[clamp(14px,2dvh,18px)] font-black text-stone-950 shadow-[0_3px_0_#0f172a] hover:bg-amber-300 {showContinue
								? ''
								: 'opacity-90'}"
						>
							Continue
						</button>
					</div>
				{/if}
			</div>
		{/if}
	</main>

	{#if phase.kind !== 'podium'}
		<BossBattleScoreboardDock
			teams={gameState.teams}
			activeTeamIndex={gameState.activeTeamIndex}
			{wardTeamIds}
			{teamRosters}
			{studentCharacters}
			onSetActiveTeam={(teamIndex) => onOverride({ kind: 'set_active_team', teamIndex })}
			onAdjustScore={(teamIndex, delta) => onOverride({ kind: 'adjust_score', teamIndex, delta })}
			onSelectMemberTurn={(teamIndex, memberIndex) =>
				onOverride({ kind: 'set_team_member_turn', teamIndex, memberIndex })}
		/>
	{/if}

	{#if rulesOpen}
		<BossBattleRulesModal onClose={() => (rulesOpen = false)} />
	{/if}
</div>
