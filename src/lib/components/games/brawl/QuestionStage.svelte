<script lang="ts">
	import type { BrawlTile, TeamState } from '$convex/shared/games/types';
	import { Check, Eye, SkipForward, Users, X } from '@lucide/svelte';
	import { playSfx } from '$lib/games/audio';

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

		return () => clearInterval(interval);
	});

	const timerPercent = $derived(timerSec ? Math.round((remaining / timerSec) * 100) : 0);
	const attemptingTeam = $derived(teams[attemptingTeamIndex]);
</script>

<div
	data-testid="brawl.question-stage"
	class="mx-auto flex h-full w-full max-w-5xl flex-col justify-center gap-5 p-4 sm:p-6"
>
	<div class="flex flex-wrap items-center justify-between gap-3">
		<div class="flex items-center gap-2.5">
			<span
				class="rounded-xl border-2 border-slate-950 bg-amber-400 px-3 py-1 text-sm font-black text-slate-950"
			>
				Tile {tile.label}
			</span>
			{#if attemptingTeam}
				<span class="rounded-xl bg-slate-800 px-3 py-1 text-sm font-bold text-white">
					{isStealAttempt ? 'STEAL: ' : ''}{attemptingTeam.name}
				</span>
			{/if}
		</div>

		{#if timerSec}
			<div class="flex items-center gap-3">
				<span
					class="font-mono text-lg font-black {remaining <= 5 ? 'text-rose-400' : 'text-amber-300'}"
				>
					{remaining}s
				</span>
				<div class="h-3 w-40 overflow-hidden rounded-full bg-slate-700">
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

	<div
		class="rounded-3xl border-4 border-amber-400/70 bg-slate-900/88 p-6 text-center shadow-2xl backdrop-blur-md sm:p-8"
	>
		<h2 class="text-2xl leading-tight font-black text-white sm:text-4xl">
			{tile.question.prompt}
		</h2>
		{#if imageUrl}
			<img
				src={imageUrl}
				alt="Question illustration"
				class="mx-auto mt-5 max-h-60 rounded-2xl border-2 border-slate-700 bg-slate-900 object-contain p-1"
			/>
		{/if}
	</div>

	{#if tile.question.kind === 'multiple_choice' && tile.question.options}
		<div class="grid gap-3 sm:grid-cols-2 sm:gap-4">
			{#each tile.question.options as option, idx (idx)}
				{@const eliminated = eliminatedOptionIndices.includes(idx)}
				<button
					type="button"
					disabled={eliminated || pendingWrongChoice}
					data-testid={`brawl.option-${idx}`}
					onclick={() => onSubmitMc(idx)}
					class="flex items-center gap-4 rounded-2xl border-4 border-slate-950 p-4 text-left font-bold text-white transition-all sm:p-5 {eliminated
						? 'cursor-not-allowed bg-slate-800/60 text-slate-500 line-through opacity-50'
						: `cursor-pointer bg-gradient-to-br ${OPTION_COLORS[idx % OPTION_COLORS.length]} shadow-[0_5px_0_#0f172a] hover:-translate-y-0.5 hover:brightness-110 active:translate-y-0.5`}"
				>
					<span
						class="flex size-10 shrink-0 items-center justify-center rounded-xl bg-black/25 text-lg font-black"
					>
						{LETTERS[idx]}
					</span>
					<span class="text-lg sm:text-2xl">{option}</span>
				</button>
			{/each}
		</div>
	{:else}
		<div class="space-y-4">
			{#if !answerRevealed}
				<div class="flex justify-center">
					<button
						type="button"
						data-testid="brawl.reveal-answer"
						onclick={onRevealOpen}
						class="flex cursor-pointer items-center gap-2 rounded-2xl border-4 border-slate-950 bg-amber-400 px-8 py-4 text-xl font-black text-slate-950 shadow-[0_5px_0_#0f172a] hover:brightness-105"
					>
						<Eye class="size-6" />
						<span>Reveal Model Answer</span>
					</button>
				</div>
			{:else}
				<div
					data-testid="brawl.model-answer"
					class="rounded-2xl border-2 border-emerald-400/60 bg-emerald-950/60 p-5 text-center"
				>
					<p class="text-xs font-bold tracking-wider text-emerald-300 uppercase">Model Answer</p>
					<p class="mt-1 text-2xl font-black text-white">{tile.question.modelAnswer}</p>
				</div>
			{/if}

			{#if !pendingWrongChoice}
				<div class="flex flex-wrap justify-center gap-4">
					<button
						type="button"
						data-testid="brawl.judge-correct"
						onclick={() => onJudgeOpen(true)}
						class="flex cursor-pointer items-center gap-2 rounded-2xl border-4 border-slate-950 bg-emerald-500 px-8 py-3.5 text-lg font-black text-white shadow-[0_5px_0_#0f172a] hover:bg-emerald-400"
					>
						<Check class="size-6" />
						<span>Correct!</span>
					</button>
					<button
						type="button"
						data-testid="brawl.judge-wrong"
						onclick={() => onJudgeOpen(false)}
						class="flex cursor-pointer items-center gap-2 rounded-2xl border-4 border-slate-950 bg-rose-600 px-8 py-3.5 text-lg font-black text-white shadow-[0_5px_0_#0f172a] hover:bg-rose-500"
					>
						<X class="size-6" />
						<span>Incorrect</span>
					</button>
				</div>
			{/if}
		</div>
	{/if}

	{#if pendingWrongChoice}
		<div
			data-testid="brawl.wrong-actions"
			class="rounded-2xl border-2 border-rose-500/70 bg-rose-950/80 p-4 text-center"
		>
			<p class="text-lg font-black text-rose-200">{wrongFeedback ?? 'Wrong answer!'}</p>
			<div class="mt-3 flex flex-wrap justify-center gap-3">
				<button
					type="button"
					data-testid="brawl.end-turn"
					onclick={onEndTurn}
					class="flex cursor-pointer items-center gap-2 rounded-xl border-2 border-slate-950 bg-slate-200 px-5 py-2.5 text-sm font-black text-slate-950 hover:bg-white"
				>
					<SkipForward class="size-4" />
					<span>End Turn</span>
				</button>
				<button
					type="button"
					data-testid="brawl.pass-steal"
					onclick={() => (stealPickerOpen = !stealPickerOpen)}
					class="flex cursor-pointer items-center gap-2 rounded-xl border-2 border-slate-950 bg-amber-400 px-5 py-2.5 text-sm font-black text-slate-950 hover:bg-amber-300"
				>
					<Users class="size-4" />
					<span>Pass / Steal</span>
				</button>
			</div>

			{#if stealPickerOpen}
				<div class="mt-3 flex flex-wrap justify-center gap-2">
					{#each teams as team, idx (team.id)}
						{#if idx !== attemptingTeamIndex}
							<button
								type="button"
								onclick={() => onSteal(idx)}
								class="cursor-pointer rounded-lg border-2 border-slate-950 bg-indigo-500 px-4 py-1.5 text-sm font-bold text-white hover:bg-indigo-400"
							>
								{team.name}
							</button>
						{/if}
					{/each}
				</div>
			{/if}
		</div>
	{/if}
</div>
