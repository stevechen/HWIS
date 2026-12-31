<script lang="ts">
	import type { BrawlTile, TeamState } from '$convex/shared/games/types';
	import { Check, Eye, SkipForward, Undo2, Users, X, ZoomIn } from '@lucide/svelte';
	import { playSfx, stopSfx } from '$lib/games/audio';
	import { resolveCurrentSpeaker, type BrawlTeamRoster } from '$lib/games/brawl-roster';
	import StudentChallengerSpotlight3D from './StudentChallengerSpotlight3D.svelte';
	import StudentCharacterAvatar from './StudentCharacterAvatar.svelte';

	let {
		tile,
		teams,
		attemptingTeamIndex,
		isStealAttempt,
		eliminatedOptionIndices,
		answerRevealed,
		pendingWrongChoice,
		wrongFeedback,
		timerSec,
		imageUrl,
		teamRosters = null,
		studentCharacters = null,
		canUndo = false,
		onSubmitMc,
		onRevealOpen,
		onJudgeOpen,
		onEndTurn,
		onSteal,
		onUndo,
		onPlaySfx,
		onStopTimerWarn
	}: {
		tile: Pick<BrawlTile, 'label' | 'question'>;
		teams: TeamState[];
		attemptingTeamIndex: number;
		isStealAttempt: boolean;
		eliminatedOptionIndices: number[];
		answerRevealed: boolean;
		pendingWrongChoice: boolean;
		wrongFeedback?: string;
		timerSec?: number;
		imageUrl?: string;
		teamRosters?: readonly BrawlTeamRoster[] | null;
		studentCharacters?: Readonly<Record<string, string>> | null;
		canUndo?: boolean;
		onSubmitMc: (optionIndex: number) => void;
		onRevealOpen: () => void;
		onJudgeOpen: (correct: boolean) => void;
		onEndTurn: () => void;
		onSteal: (teamIndex: number) => void;
		onUndo?: () => void;
		onPlaySfx?: (kind: 'correct' | 'wrong' | 'timerWarn') => void;
		onStopTimerWarn?: () => void;
	} = $props();

	function playStageSfx(kind: 'correct' | 'wrong' | 'timerWarn') {
		if (onPlaySfx) {
			onPlaySfx(kind);
			return;
		}
		playSfx(kind);
	}

	function stopTimerWarnSfx() {
		if (onStopTimerWarn) {
			onStopTimerWarn();
			return;
		}
		stopSfx('timerWarn');
	}

	function promptSizeClass(prompt: string, hasImage: boolean): string {
		const len = prompt.trim().length;
		if (hasImage) {
			if (len <= 55) return 'text-[clamp(34px,5.2dvh,68px)] leading-[1.12]';
			if (len <= 110) return 'text-[clamp(28px,4.4dvh,56px)] leading-[1.15]';
			if (len <= 200) return 'text-[clamp(24px,3.6dvh,46px)] leading-[1.18]';
			return 'text-[clamp(20px,3dvh,38px)] leading-[1.22]';
		}
		if (len <= 60) return 'text-[clamp(38px,6dvh,78px)] leading-[1.1]';
		if (len <= 120) return 'text-[clamp(32px,5dvh,64px)] leading-[1.14]';
		if (len <= 220) return 'text-[clamp(26px,4dvh,50px)] leading-[1.18]';
		return 'text-[clamp(22px,3.2dvh,40px)] leading-[1.22]';
	}

	const LETTERS = ['A', 'B', 'C', 'D'];
	const OPTION_COLORS = [
		'from-rose-500 to-red-600',
		'from-sky-500 to-blue-600',
		'from-amber-400 to-orange-500',
		'from-emerald-500 to-teal-600'
	];

	const CELEBRATE_BEAT_MS = 850;
	let remaining = $state<number>(0);
	let warned = $state(false);
	let expired = $state(false);
	let stealPickerOpen = $state(false);
	let imageZoomOpen = $state(false);
	let celebrating = $state(false);
	let reaction = $state<{ kind: 'celebrate' | 'wrong'; seq: number } | null>(null);
	let reactionSeq = 0;
	let celebrateTimer: ReturnType<typeof setTimeout> | undefined;

	function clearCelebrateTimer() {
		if (celebrateTimer !== undefined) {
			clearTimeout(celebrateTimer);
			celebrateTimer = undefined;
		}
	}

	function triggerReaction(kind: 'celebrate' | 'wrong') {
		reactionSeq += 1;
		reaction = { kind, seq: reactionSeq };
	}

	$effect(() => {
		return () => {
			clearCelebrateTimer();
		};
	});

	const duration = $derived(Math.max(0, Math.round(timerSec ?? 0)));
	const warnAt = $derived(duration > 5 ? 5 : duration >= 3 ? Math.ceil(duration / 2) : 0);
	const timerPercent = $derived(duration > 0 ? Math.round((remaining / duration) * 100) : 0);
	const isTimeUp = $derived(duration > 0 && expired);
	const showWrongActions = $derived(pendingWrongChoice || (isTimeUp && !celebrating));
	const isWarning = $derived(duration > 0 && remaining > 0 && remaining <= Math.max(warnAt, 1));

	// Reset countdown whenever attempting team changes (including steals), question changes, or duration changes.
	$effect(() => {
		void tile.label;
		void attemptingTeamIndex;
		remaining = duration;
		warned = false;
		expired = false;
		stealPickerOpen = false;
		imageZoomOpen = false;
		celebrating = false;
		reaction = null;
		clearCelebrateTimer();
		stopTimerWarnSfx();
	});

	// Run 1-second tick independently so pausing on wrong-answer / reveal / celebration preserves remaining seconds.
	$effect(() => {
		void tile.label;
		void attemptingTeamIndex;
		if (duration <= 0 || pendingWrongChoice || answerRevealed || expired || celebrating) {
			stopTimerWarnSfx();
			return;
		}

		const interval = setInterval(() => {
			const next = Math.max(0, remaining - 1);
			remaining = next;
			if (warnAt > 0 && next === warnAt && !warned) {
				warned = true;
				playStageSfx('timerWarn');
			}
			if (next === 0) {
				expired = true;
				clearInterval(interval);
				stopTimerWarnSfx();
				playStageSfx('wrong');
				if (attemptingSpeaker) triggerReaction('wrong');
			}
		}, 1000);

		return () => {
			clearInterval(interval);
			stopTimerWarnSfx();
		};
	});

	let prevPendingWrongChoice = false;
	$effect(() => {
		const pending = pendingWrongChoice;
		if (!showWrongActions || (prevPendingWrongChoice && !pending)) {
			stealPickerOpen = false;
		}
		prevPendingWrongChoice = pending;
	});

	const attemptingTeam = $derived(teams[attemptingTeamIndex]);
	const attemptingSpeaker = $derived(
		resolveCurrentSpeaker(attemptingTeam, teamRosters, studentCharacters)
	);

	function handleUndoClick() {
		stealPickerOpen = false;
		onUndo?.();
	}

	function handleOptionClick(idx: number) {
		if (celebrating || pendingWrongChoice || eliminatedOptionIndices.includes(idx)) return;
		const ok = (tile.question.correctIndices ?? []).includes(idx);
		playStageSfx(ok ? 'correct' : 'wrong');
		if (ok && attemptingSpeaker) {
			celebrating = true;
			triggerReaction('celebrate');
			clearCelebrateTimer();
			celebrateTimer = setTimeout(() => {
				celebrateTimer = undefined;
				onSubmitMc(idx);
			}, CELEBRATE_BEAT_MS);
			return;
		}
		if (!ok && attemptingSpeaker) triggerReaction('wrong');
		onSubmitMc(idx);
	}

	function handleJudgeClick(correct: boolean) {
		if (celebrating || pendingWrongChoice) return;
		playStageSfx(correct ? 'correct' : 'wrong');
		if (correct && attemptingSpeaker) {
			celebrating = true;
			triggerReaction('celebrate');
			clearCelebrateTimer();
			celebrateTimer = setTimeout(() => {
				celebrateTimer = undefined;
				onJudgeOpen(true);
			}, CELEBRATE_BEAT_MS);
			return;
		}
		if (!correct && attemptingSpeaker) triggerReaction('wrong');
		onJudgeOpen(correct);
	}
</script>

{#snippet optionButton(option: string, idx: number)}
	{const eliminated = $derived(eliminatedOptionIndices.includes(idx))}
	<button
		type="button"
		disabled={eliminated || pendingWrongChoice || celebrating}
		data-testid={`brawl.option-${idx}`}
		onclick={() => handleOptionClick(idx)}
		class="flex min-h-0 items-center gap-[clamp(12px,1.5vw,24px)] rounded-2xl border-4 border-slate-950 px-[clamp(14px,1.8vw,28px)] py-[clamp(10px,1.4dvh,20px)] text-left font-black text-white transition-all {eliminated
			? 'cursor-not-allowed bg-slate-800/65 text-slate-400 line-through opacity-55'
			: `cursor-pointer bg-gradient-to-br ${OPTION_COLORS[idx % OPTION_COLORS.length]} shadow-[0_5px_0_#0f172a] hover:-translate-y-0.5 hover:brightness-110 active:translate-y-0.5`}"
	>
		<span
			class="flex size-[clamp(44px,6.2dvh,76px)] shrink-0 items-center justify-center rounded-xl bg-black/30 text-[clamp(22px,3.2dvh,40px)] font-black"
		>
			{LETTERS[idx]}
		</span>
		<span class="min-w-0 text-[clamp(24px,3.4dvh,44px)] leading-tight font-extrabold">
			{option}
		</span>
	</button>
{/snippet}

{#snippet wrongActionsPanel()}
	<div
		data-testid="brawl.wrong-actions"
		class="relative flex size-full flex-col items-center justify-center gap-1 rounded-2xl border-4 border-rose-500/80 bg-rose-950/92 px-[clamp(12px,1.6vw,24px)] py-1 text-center shadow-2xl backdrop-blur-md lg:flex-row lg:justify-between lg:gap-4 lg:py-1.5"
	>
		<p
			class="min-w-0 truncate text-[clamp(14px,2dvh,20px)] leading-none font-black text-rose-50 lg:text-left lg:text-[clamp(18px,2.6dvh,28px)]"
		>
			{pendingWrongChoice ? (wrongFeedback ?? 'Wrong answer!') : "Time's up!"}
		</p>
		<div class="flex shrink-0 items-center justify-center gap-[clamp(6px,0.9vw,12px)]">
			{#if pendingWrongChoice && canUndo && onUndo}
				<button
					type="button"
					data-testid="brawl.undo-choice"
					onclick={handleUndoClick}
					class="flex h-[clamp(34px,5.2dvh,50px)] cursor-pointer items-center gap-1.5 rounded-xl border-2 border-slate-950 bg-slate-700 px-[clamp(10px,1.2vw,18px)] text-[clamp(13px,1.9dvh,20px)] font-black whitespace-nowrap text-white shadow-[0_3px_0_#0f172a] hover:bg-slate-600 lg:h-[clamp(40px,5.6dvh,54px)] lg:border-4 lg:text-[clamp(16px,2.2dvh,24px)]"
				>
					<Undo2 class="size-[clamp(14px,2dvh,22px)] shrink-0" />
					<span>Undo</span>
				</button>
			{/if}
			{#if !pendingWrongChoice && isTimeUp && tile.question.kind === 'open_prompt'}
				<button
					type="button"
					disabled={celebrating}
					data-testid="brawl.judge-correct"
					onclick={() => handleJudgeClick(true)}
					class="flex h-[clamp(34px,5.2dvh,50px)] cursor-pointer items-center gap-1.5 rounded-xl border-2 border-slate-950 bg-emerald-500 px-[clamp(10px,1.3vw,20px)] text-[clamp(13px,1.9dvh,20px)] font-black whitespace-nowrap text-white shadow-[0_3px_0_#0f172a] hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-60 lg:h-[clamp(40px,5.6dvh,54px)] lg:border-4 lg:text-[clamp(16px,2.2dvh,24px)]"
				>
					<Check class="size-[clamp(14px,2dvh,22px)] shrink-0" />
					<span>Correct!</span>
				</button>
			{/if}
			<button
				type="button"
				data-testid="brawl.end-turn"
				onclick={onEndTurn}
				class="flex h-[clamp(34px,5.2dvh,50px)] cursor-pointer items-center gap-1.5 rounded-xl border-2 border-slate-950 bg-slate-100 px-[clamp(10px,1.3vw,20px)] text-[clamp(13px,1.9dvh,20px)] font-black whitespace-nowrap text-slate-950 shadow-[0_3px_0_#0f172a] hover:bg-white lg:h-[clamp(40px,5.6dvh,54px)] lg:border-4 lg:text-[clamp(16px,2.2dvh,24px)]"
			>
				<SkipForward class="size-[clamp(14px,2dvh,22px)] shrink-0" />
				<span>End Turn</span>
			</button>
			<button
				type="button"
				data-testid="brawl.pass-steal"
				aria-expanded={stealPickerOpen}
				onclick={() => (stealPickerOpen = !stealPickerOpen)}
				class="flex h-[clamp(34px,5.2dvh,50px)] cursor-pointer items-center gap-1.5 rounded-xl border-2 border-slate-950 bg-amber-400 px-[clamp(10px,1.3vw,20px)] text-[clamp(13px,1.9dvh,20px)] font-black whitespace-nowrap text-slate-950 shadow-[0_3px_0_#0f172a] hover:bg-amber-300 lg:h-[clamp(40px,5.6dvh,54px)] lg:border-4 lg:text-[clamp(16px,2.2dvh,24px)]"
			>
				<Users class="size-[clamp(14px,2dvh,22px)] shrink-0" />
				<span>Pass / Steal</span>
			</button>
		</div>

		{#if stealPickerOpen}
			<div
				data-testid="brawl.steal-picker"
				class="absolute right-0 bottom-[calc(100%+10px)] z-30 flex max-h-[26dvh] max-w-full flex-wrap justify-end overflow-y-auto rounded-2xl border-4 border-amber-400/90 bg-slate-950/96 p-[clamp(10px,1.4vw,18px)] shadow-2xl backdrop-blur-md {teams.length >=
				7
					? 'gap-[clamp(6px,0.7vw,10px)]'
					: 'gap-[clamp(8px,1vw,14px)]'}"
			>
				{#each teams as team, idx (team.id)}
					{#if idx !== attemptingTeamIndex}
						{const nextSpeaker = $derived(
							resolveCurrentSpeaker(team, teamRosters, studentCharacters)
						)}
						<button
							type="button"
							onclick={() => {
								stealPickerOpen = false;
								onSteal(idx);
							}}
							class="inline-flex cursor-pointer items-center gap-2 rounded-xl border-2 border-slate-950 bg-indigo-500 font-black text-white shadow hover:bg-indigo-400 {teams.length >=
							7
								? 'min-h-[clamp(38px,4.8dvh,52px)] px-[clamp(12px,1.4vw,20px)] text-[clamp(15px,1.9dvh,22px)]'
								: 'min-h-[clamp(50px,6.6dvh,76px)] px-[clamp(18px,2.2vw,34px)] text-[clamp(20px,2.8dvh,34px)]'}"
						>
							{#if nextSpeaker}
								<StudentCharacterAvatar
									character={nextSpeaker.character}
									class="shrink-0 {teams.length >= 7 ? 'size-5' : 'size-7'}"
								/>
								<span class="truncate">{team.name} · {nextSpeaker.name}</span>
							{:else}
								{team.name}
							{/if}
						</button>
					{/if}
				{/each}
			</div>
		{/if}
	</div>
{/snippet}

{#snippet promptContent()}
	{#if imageUrl}
		<div
			class="grid size-full min-h-0 grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] items-center gap-[clamp(14px,2vw,28px)]"
		>
			<h2
				class="max-h-full overflow-y-auto text-left font-black text-balance text-white {promptSizeClass(
					tile.question.prompt,
					true
				)}"
			>
				{tile.question.prompt}
			</h2>
			<button
				type="button"
				data-testid="brawl.question-image-trigger"
				aria-label="Enlarge question image"
				onclick={() => (imageZoomOpen = true)}
				class="group relative flex size-full min-h-0 cursor-zoom-in items-center justify-center overflow-hidden rounded-2xl border-2 border-slate-600 bg-slate-950/80 p-1.5 transition hover:border-amber-300"
			>
				<img
					src={imageUrl}
					alt="Question illustration"
					class="max-h-full max-w-full object-contain"
				/>
				<span
					class="pointer-events-none absolute right-2 bottom-2 flex size-8 items-center justify-center rounded-lg bg-slate-950/80 text-slate-200 opacity-80 transition group-hover:bg-amber-400 group-hover:text-slate-950 group-hover:opacity-100"
				>
					<ZoomIn class="size-4" />
				</span>
			</button>
		</div>
	{:else}
		<h2
			class="max-h-full overflow-y-auto text-center font-black text-balance text-white {promptSizeClass(
				tile.question.prompt,
				false
			)}"
		>
			{tile.question.prompt}
		</h2>
	{/if}
{/snippet}

<svelte:window
	onkeydown={(e) => {
		if (e.key === 'Escape') {
			if (imageZoomOpen) {
				e.preventDefault();
				imageZoomOpen = false;
			} else if (stealPickerOpen) {
				e.preventDefault();
				stealPickerOpen = false;
			}
		}
	}}
/>

<div
	data-testid="brawl.question-stage"
	class="flex size-full min-h-0 flex-col gap-[clamp(10px,1.6dvh,22px)] px-[clamp(16px,2.4vw,44px)] py-[clamp(10px,1.5dvh,22px)]"
>
	{#if !attemptingSpeaker && (attemptingTeam || duration > 0)}
		<div class="flex shrink-0 flex-nowrap items-center justify-between gap-3">
			<div class="flex min-w-0 items-center gap-[clamp(8px,1vw,14px)]">
				{#if attemptingTeam}
					<span
						class="min-w-0 truncate rounded-2xl border-2 border-slate-700 bg-slate-900/90 px-[clamp(14px,1.5vw,24px)] py-[clamp(5px,0.7dvh,10px)] text-[clamp(18px,2.4dvh,30px)] leading-tight font-black text-white"
					>
						{isStealAttempt ? 'STEAL: ' : ''}{attemptingTeam.name}
					</span>
				{/if}
			</div>

			{#if duration > 0}
				<div data-testid="brawl.timer" class="flex shrink-0 items-center gap-3">
					{#if isTimeUp}
						<span
							data-testid="brawl.time-up"
							role="status"
							aria-live="assertive"
							class="animate-pulse rounded-xl border-2 border-rose-300 bg-rose-600 px-[clamp(12px,1.4vw,20px)] py-[clamp(4px,0.5dvh,8px)] text-[clamp(18px,2.4dvh,30px)] leading-tight font-black tracking-wide text-white uppercase shadow-lg"
						>
							Time's Up!
						</span>
					{/if}
					<span
						data-testid="brawl.timer-remaining"
						class="font-mono text-[clamp(22px,3.2dvh,40px)] leading-none font-black tabular-nums {isTimeUp ||
						isWarning
							? 'text-rose-400'
							: 'text-amber-300'}"
					>
						{remaining}s
					</span>
					<div
						class="h-[clamp(12px,1.6dvh,20px)] w-[clamp(160px,18vw,380px)] overflow-hidden rounded-full bg-slate-800 {isTimeUp
							? 'ring-2 ring-rose-500/80'
							: ''}"
					>
						<div
							class="h-full transition-all duration-700 {isTimeUp || isWarning
								? 'bg-rose-500'
								: 'bg-emerald-400'}"
							style={`width: ${timerPercent}%`}
						></div>
					</div>
				</div>
			{/if}
		</div>
	{/if}

	{#snippet questionBody()}
		{#if tile.question.kind === 'multiple_choice' && tile.question.options}
			<div class="flex min-h-0 w-full flex-1 flex-col gap-[clamp(10px,1.6dvh,22px)]">
				<div
					class="flex min-h-0 flex-[1.38] items-center justify-center overflow-hidden rounded-3xl border-4 border-amber-400/75 bg-slate-900/90 px-[clamp(20px,3vw,56px)] py-[clamp(16px,2.4dvh,36px)] shadow-2xl backdrop-blur-md"
				>
					{@render promptContent()}
				</div>

				<div
					class="grid min-h-0 flex-1 grid-cols-2 gap-[clamp(10px,1.5vw,22px)]"
					style={`grid-template-rows: repeat(${Math.ceil(tile.question.options.length / 2)}, minmax(0, 1fr));`}
				>
					{#each tile.question.options as option, idx (idx)}
						{@render optionButton(option, idx)}
					{/each}
				</div>

				<div
					class="relative h-[clamp(78px,10.5dvh,108px)] w-full shrink-0 lg:h-[clamp(68px,8.5dvh,88px)]"
				>
					{#if showWrongActions}
						{@render wrongActionsPanel()}
					{:else}
						<div
							data-testid="brawl.stage-footer"
							class="flex size-full items-center justify-center rounded-2xl border-2 border-slate-700/80 bg-slate-900/75 px-4 text-center text-[clamp(15px,2.1dvh,22px)] font-bold text-slate-200 backdrop-blur-md"
						>
							<span class="truncate">
								{isStealAttempt
									? `Steal attempt — choose an answer for ${attemptingTeam?.name ?? 'Team'}`
									: `Choose an answer for ${attemptingTeam?.name ?? 'Team'}`}
							</span>
						</div>
					{/if}
				</div>
			</div>
		{:else}
			<div class="flex min-h-0 w-full flex-1 flex-col gap-[clamp(10px,1.6dvh,22px)]">
				<div
					class="flex min-h-0 {answerRevealed
						? 'flex-[1.15]'
						: 'flex-[2.15]'} items-center justify-center overflow-hidden rounded-3xl border-4 border-amber-400/75 bg-slate-900/90 px-[clamp(20px,3vw,56px)] py-[clamp(16px,2.2dvh,32px)] shadow-2xl backdrop-blur-md"
				>
					{@render promptContent()}
				</div>

				<div
					class="flex min-h-0 flex-1 flex-col items-center justify-center gap-[clamp(12px,1.8dvh,24px)]"
				>
					{#if !answerRevealed}
						<button
							type="button"
							disabled={celebrating}
							data-testid="brawl.reveal-answer"
							onclick={onRevealOpen}
							class="flex min-h-[clamp(64px,9dvh,104px)] cursor-pointer items-center gap-3 rounded-2xl border-4 border-slate-950 bg-amber-400 px-[clamp(28px,4vw,64px)] text-[clamp(24px,3.4dvh,44px)] font-black text-slate-950 shadow-[0_6px_0_#0f172a] hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-60"
						>
							<Eye class="size-[clamp(24px,3.4dvh,42px)]" />
							<span>Reveal Model Answer</span>
						</button>
					{:else}
						<div
							data-testid="brawl.model-answer"
							class="flex min-h-0 w-full flex-1 flex-col items-center justify-center overflow-hidden rounded-3xl border-4 border-emerald-400/80 bg-emerald-950/85 px-[clamp(20px,3vw,48px)] py-[clamp(12px,1.8dvh,24px)] text-center backdrop-blur-md"
						>
							<p
								class="text-[clamp(18px,2.3dvh,26px)] font-black tracking-widest text-emerald-300 uppercase"
							>
								Model Answer
							</p>
							<p
								class="mt-2 text-[clamp(28px,4.2dvh,54px)] leading-tight font-black text-balance text-white"
							>
								{tile.question.modelAnswer}
							</p>
						</div>
					{/if}

					<div
						class="relative h-[clamp(78px,10.5dvh,108px)] w-full shrink-0 lg:h-[clamp(68px,8.5dvh,88px)]"
					>
						{#if showWrongActions}
							{@render wrongActionsPanel()}
						{:else}
							<div class="flex size-full items-center justify-center gap-[clamp(12px,2vw,28px)]">
								<button
									type="button"
									disabled={celebrating}
									data-testid="brawl.judge-correct"
									onclick={() => handleJudgeClick(true)}
									class="flex h-full max-h-[clamp(48px,7dvh,76px)] min-w-[clamp(140px,22vw,340px)] cursor-pointer items-center justify-center gap-2.5 rounded-2xl border-4 border-slate-950 bg-emerald-500 px-[clamp(16px,2.2vw,32px)] text-[clamp(20px,2.9dvh,36px)] font-black text-white shadow-[0_5px_0_#0f172a] hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-60"
								>
									<Check class="size-[clamp(20px,2.8dvh,34px)] shrink-0" />
									<span>Correct!</span>
								</button>
								<button
									type="button"
									disabled={celebrating}
									data-testid="brawl.judge-wrong"
									onclick={() => handleJudgeClick(false)}
									class="flex h-full max-h-[clamp(48px,7dvh,76px)] min-w-[clamp(140px,22vw,340px)] cursor-pointer items-center justify-center gap-2.5 rounded-2xl border-4 border-slate-950 bg-rose-600 px-[clamp(16px,2.2vw,32px)] text-[clamp(20px,2.9dvh,36px)] font-black text-white shadow-[0_5px_0_#0f172a] hover:bg-rose-500 disabled:cursor-not-allowed disabled:opacity-60"
								>
									<X class="size-[clamp(20px,2.8dvh,34px)] shrink-0" />
									<span>Incorrect</span>
								</button>
							</div>
						{/if}
					</div>
				</div>
			</div>
		{/if}
	{/snippet}

	{#if attemptingSpeaker && attemptingTeam}
		<div class="flex min-h-0 w-full flex-1 items-stretch gap-[clamp(12px,1.8vw,28px)]">
			<StudentChallengerSpotlight3D
				studentName={attemptingSpeaker.name}
				character={attemptingSpeaker.character}
				teamName={attemptingTeam.name}
				teamMascotId={attemptingTeam.mascotId}
				teamColor={attemptingTeam.color}
				{isStealAttempt}
				{reaction}
				timer={duration > 0 ? { remaining, percent: timerPercent, isWarning, isTimeUp } : null}
			/>
			<div class="flex min-h-0 min-w-0 flex-1 flex-col gap-[clamp(10px,1.6dvh,22px)]">
				{@render questionBody()}
			</div>
		</div>
	{:else}
		{@render questionBody()}
	{/if}
</div>

{#if imageZoomOpen && imageUrl}
	<div
		class="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 p-6 backdrop-blur-sm"
		role="dialog"
		aria-modal="true"
		aria-label="Enlarged question image"
		data-testid="brawl.image-lightbox"
	>
		<button
			type="button"
			aria-label="Close lightbox backdrop"
			onclick={() => (imageZoomOpen = false)}
			class="absolute inset-0 cursor-zoom-out"
		></button>
		<button
			type="button"
			aria-label="Close enlarged image"
			onclick={() => (imageZoomOpen = false)}
			class="absolute top-5 right-5 z-10 flex size-12 cursor-pointer items-center justify-center rounded-full border-2 border-slate-600 bg-slate-900/90 text-white shadow-lg hover:bg-slate-800"
		>
			<X class="size-6" />
		</button>
		<img
			src={imageUrl}
			alt="Question illustration enlarged"
			class="relative max-h-[90dvh] max-w-[92vw] rounded-2xl border-2 border-slate-600 bg-slate-950 object-contain shadow-2xl"
		/>
	</div>
{/if}
