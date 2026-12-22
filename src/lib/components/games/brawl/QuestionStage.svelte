<script lang="ts">
	import type { BrawlTile, TeamState } from '$convex/shared/games/types';
	import { Check, Eye, SkipForward, Users, X } from '@lucide/svelte';
	import { playSfx, stopSfx } from '$lib/games/audio';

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
		onSubmitMc,
		onRevealOpen,
		onJudgeOpen,
		onEndTurn,
		onSteal
	}: {
		tile: BrawlTile;
		teams: TeamState[];
		attemptingTeamIndex: number;
		isStealAttempt: boolean;
		eliminatedOptionIndices: number[];
		answerRevealed: boolean;
		pendingWrongChoice: boolean;
		wrongFeedback?: string;
		timerSec?: 15 | 30 | 60;
		imageUrl?: string;
		onSubmitMc: (optionIndex: number) => void;
		onRevealOpen: () => void;
		onJudgeOpen: (correct: boolean) => void;
		onEndTurn: () => void;
		onSteal: (teamIndex: number) => void;
	} = $props();

	const LETTERS = ['A', 'B', 'C', 'D'];
	const OPTION_COLORS = [
		'from-rose-500 to-red-600',
		'from-sky-500 to-blue-600',
		'from-amber-400 to-orange-500',
		'from-emerald-500 to-teal-600'
	];

	let remaining = $state<number>(0);
	let warned = $state(false);
	let stealPickerOpen = $state(false);

	$effect(() => {
		const duration = timerSec ?? 0;
		// Reset countdown whenever attempting team changes (including steals) or question changes.
		void tile.label;
		void attemptingTeamIndex;
		remaining = duration;
		warned = false;
		stealPickerOpen = false;
		if (duration <= 0) return;

		const interval = setInterval(() => {
			remaining = Math.max(0, remaining - 1);
			if (remaining === 5 && !warned) {
				warned = true;
				playSfx('timerWarn');
			}
			if (remaining === 0) {
				clearInterval(interval);
			}
		}, 1000);

		return () => {
			clearInterval(interval);
			stopSfx('timerWarn');
		};
	});

	const timerPercent = $derived(timerSec ? Math.round((remaining / timerSec) * 100) : 0);
	const attemptingTeam = $derived(teams[attemptingTeamIndex]);
</script>

{#snippet optionButton(option: string, idx: number)}
	{@const eliminated = eliminatedOptionIndices.includes(idx)}
	<button
		type="button"
		disabled={eliminated || pendingWrongChoice}
		data-testid={`brawl.option-${idx}`}
		onclick={() => onSubmitMc(idx)}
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

{#snippet wrongActionsPanel(fullHeight: boolean)}
	<div
		data-testid="brawl.wrong-actions"
		class="rounded-3xl border-4 border-rose-500/80 bg-rose-950/90 text-center shadow-2xl backdrop-blur-md {fullHeight
			? 'flex h-full min-h-0 flex-col items-center justify-center gap-[clamp(16px,2.4dvh,30px)] p-[clamp(20px,2.8vmin,40px)]'
			: 'flex shrink-0 flex-col items-center gap-[clamp(8px,1.2dvh,14px)] px-[clamp(16px,2vw,32px)] py-[clamp(10px,1.4dvh,18px)]'}"
	>
		{#if fullHeight}
			<span
				class="rounded-full border-2 border-rose-300/60 bg-rose-600/80 px-5 py-1 text-[clamp(18px,2.2dvh,26px)] font-black tracking-wider text-white uppercase"
			>
				Wrong Answer
			</span>
		{/if}
		<p class="text-[clamp(28px,4.4dvh,54px)] leading-tight font-black text-rose-50">
			{wrongFeedback ?? 'Wrong answer!'}
		</p>
		<div class="flex flex-wrap items-center justify-center gap-[clamp(10px,1.4vw,20px)]">
			<button
				type="button"
				data-testid="brawl.end-turn"
				onclick={onEndTurn}
				class="flex min-h-[clamp(56px,7.5dvh,84px)] cursor-pointer items-center gap-2 rounded-2xl border-4 border-slate-950 bg-slate-100 px-[clamp(20px,2.4vw,40px)] text-[clamp(22px,3dvh,36px)] font-black text-slate-950 shadow-[0_4px_0_#0f172a] hover:bg-white"
			>
				<SkipForward class="size-[clamp(22px,2.8dvh,32px)]" />
				<span>End Turn</span>
			</button>
			<button
				type="button"
				data-testid="brawl.pass-steal"
				onclick={() => (stealPickerOpen = !stealPickerOpen)}
				class="flex min-h-[clamp(56px,7.5dvh,84px)] cursor-pointer items-center gap-2 rounded-2xl border-4 border-slate-950 bg-amber-400 px-[clamp(20px,2.4vw,40px)] text-[clamp(22px,3dvh,36px)] font-black text-slate-950 shadow-[0_4px_0_#0f172a] hover:bg-amber-300"
			>
				<Users class="size-[clamp(22px,2.8dvh,32px)]" />
				<span>Pass / Steal</span>
			</button>
		</div>

		{#if stealPickerOpen}
			<div class="flex flex-wrap justify-center gap-[clamp(8px,1vw,14px)]">
				{#each teams as team, idx (team.id)}
					{#if idx !== attemptingTeamIndex}
						<button
							type="button"
							onclick={() => onSteal(idx)}
							class="min-h-[clamp(50px,6.6dvh,76px)] cursor-pointer rounded-xl border-2 border-slate-950 bg-indigo-500 px-[clamp(18px,2.2vw,34px)] text-[clamp(20px,2.8dvh,34px)] font-black text-white shadow hover:bg-indigo-400"
						>
							{team.name}
						</button>
					{/if}
				{/each}
			</div>
		{/if}
	</div>
{/snippet}

<div
	data-testid="brawl.question-stage"
	class="flex h-full min-h-0 w-full flex-col gap-[clamp(10px,1.6dvh,22px)] px-[clamp(16px,2.4vw,44px)] py-[clamp(10px,1.5dvh,22px)]"
>
	<div class="flex shrink-0 flex-wrap items-center justify-between gap-3">
		<div class="flex items-center gap-[clamp(8px,1vw,14px)]">
			<span
				class="rounded-2xl border-2 border-slate-950 bg-amber-400 px-[clamp(14px,1.5vw,24px)] py-[clamp(5px,0.7dvh,10px)] text-[clamp(18px,2.4dvh,30px)] leading-tight font-black text-slate-950"
			>
				Tile {tile.label}
			</span>
			{#if attemptingTeam}
				<span
					class="rounded-2xl border-2 border-slate-700 bg-slate-900/90 px-[clamp(14px,1.5vw,24px)] py-[clamp(5px,0.7dvh,10px)] text-[clamp(18px,2.4dvh,30px)] leading-tight font-black text-white"
				>
					{isStealAttempt ? 'STEAL: ' : ''}{attemptingTeam.name}
				</span>
			{/if}
		</div>

		{#if timerSec}
			<div class="flex items-center gap-3">
				<span
					class="font-mono text-[clamp(22px,3.2dvh,40px)] leading-none font-black {remaining <= 5
						? 'text-rose-400'
						: 'text-amber-300'}"
				>
					{remaining}s
				</span>
				<div
					class="h-[clamp(12px,1.6dvh,20px)] w-[clamp(160px,18vw,380px)] overflow-hidden rounded-full bg-slate-800"
				>
					<div
						class="h-full transition-all duration-700 {remaining <= 5
							? 'bg-rose-500'
							: 'bg-emerald-400'}"
						style={`width: ${timerPercent}%`}
					></div>
				</div>
			</div>
		{/if}
	</div>

	{#if tile.question.kind === 'multiple_choice' && tile.question.options}
		{#if imageUrl}
			<div
				class="grid min-h-0 w-full flex-1 grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] gap-[clamp(16px,2.2vw,36px)]"
			>
				<div
					class="flex h-full min-h-0 flex-col items-center justify-center gap-[clamp(10px,1.6dvh,20px)] overflow-hidden rounded-3xl border-4 border-amber-400/75 bg-slate-900/90 p-[clamp(16px,2.4vmin,36px)] text-center shadow-2xl backdrop-blur-md"
				>
					<h2
						class="text-[clamp(28px,4.2dvh,54px)] leading-[1.15] font-black text-balance text-white"
					>
						{tile.question.prompt}
					</h2>
					<img
						src={imageUrl}
						alt="Question illustration"
						class="max-h-[42dvh] min-h-0 w-auto max-w-full flex-1 rounded-2xl border-2 border-slate-600 bg-slate-950/80 object-contain p-1"
					/>
				</div>

				<div class="h-full min-h-0">
					{#if pendingWrongChoice}
						{@render wrongActionsPanel(true)}
					{:else}
						<div
							class="grid h-full min-h-0 gap-[clamp(10px,1.4dvh,18px)]"
							style={`grid-template-rows: repeat(${tile.question.options.length}, minmax(0, 1fr));`}
						>
							{#each tile.question.options as option, idx (idx)}
								{@render optionButton(option, idx)}
							{/each}
						</div>
					{/if}
				</div>
			</div>
		{:else}
			<div class="flex min-h-0 w-full flex-1 flex-col gap-[clamp(10px,1.6dvh,22px)]">
				<div
					class="flex min-h-0 flex-[1.05] items-center justify-center overflow-hidden rounded-3xl border-4 border-amber-400/75 bg-slate-900/90 px-[clamp(20px,3vw,56px)] py-[clamp(16px,2.4dvh,36px)] text-center shadow-2xl backdrop-blur-md"
				>
					<h2
						class="text-[clamp(34px,5.2dvh,66px)] leading-[1.12] font-black text-balance text-white"
					>
						{tile.question.prompt}
					</h2>
				</div>

				<div
					class="grid min-h-0 flex-1 grid-cols-2 gap-[clamp(10px,1.5vw,22px)]"
					style={`grid-template-rows: repeat(${Math.ceil(tile.question.options.length / 2)}, minmax(0, 1fr));`}
				>
					{#each tile.question.options as option, idx (idx)}
						{@render optionButton(option, idx)}
					{/each}
				</div>

				{#if pendingWrongChoice}
					{@render wrongActionsPanel(false)}
				{/if}
			</div>
		{/if}
	{:else}
		<div class="flex min-h-0 w-full flex-1 flex-col gap-[clamp(10px,1.6dvh,22px)]">
			<div
				class="flex min-h-0 flex-1 flex-col items-center justify-center gap-[clamp(10px,1.6dvh,20px)] overflow-hidden rounded-3xl border-4 border-amber-400/75 bg-slate-900/90 px-[clamp(20px,3vw,56px)] py-[clamp(16px,2.2dvh,32px)] text-center shadow-2xl backdrop-blur-md"
			>
				<h2 class="text-[clamp(32px,5dvh,62px)] leading-[1.15] font-black text-balance text-white">
					{tile.question.prompt}
				</h2>
				{#if imageUrl}
					<img
						src={imageUrl}
						alt="Question illustration"
						class="max-h-[30dvh] min-h-0 w-auto max-w-full flex-1 rounded-2xl border-2 border-slate-600 bg-slate-950/80 object-contain p-1"
					/>
				{/if}
			</div>

			<div
				class="flex min-h-0 flex-1 flex-col items-center justify-center gap-[clamp(12px,1.8dvh,24px)]"
			>
				{#if !answerRevealed}
					<button
						type="button"
						data-testid="brawl.reveal-answer"
						onclick={onRevealOpen}
						class="flex min-h-[clamp(64px,9dvh,104px)] cursor-pointer items-center gap-3 rounded-2xl border-4 border-slate-950 bg-amber-400 px-[clamp(28px,4vw,64px)] text-[clamp(24px,3.4dvh,44px)] font-black text-slate-950 shadow-[0_6px_0_#0f172a] hover:brightness-105"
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

				{#if pendingWrongChoice}
					<div class="w-full shrink-0">
						{@render wrongActionsPanel(false)}
					</div>
				{:else}
					<div class="flex shrink-0 flex-wrap justify-center gap-[clamp(14px,2vw,28px)]">
						<button
							type="button"
							data-testid="brawl.judge-correct"
							onclick={() => onJudgeOpen(true)}
							class="flex min-h-[clamp(60px,8.5dvh,96px)] min-w-[clamp(220px,22vw,360px)] cursor-pointer items-center justify-center gap-3 rounded-2xl border-4 border-slate-950 bg-emerald-500 px-8 text-[clamp(24px,3.2dvh,40px)] font-black text-white shadow-[0_5px_0_#0f172a] hover:bg-emerald-400"
						>
							<Check class="size-[clamp(24px,3.2dvh,40px)]" />
							<span>Correct!</span>
						</button>
						<button
							type="button"
							data-testid="brawl.judge-wrong"
							onclick={() => onJudgeOpen(false)}
							class="flex min-h-[clamp(60px,8.5dvh,96px)] min-w-[clamp(220px,22vw,360px)] cursor-pointer items-center justify-center gap-3 rounded-2xl border-4 border-slate-950 bg-rose-600 px-8 text-[clamp(24px,3.2dvh,40px)] font-black text-white shadow-[0_5px_0_#0f172a] hover:bg-rose-500"
						>
							<X class="size-[clamp(24px,3.2dvh,40px)]" />
							<span>Incorrect</span>
						</button>
					</div>
				{/if}
			</div>
		</div>
	{/if}
</div>
