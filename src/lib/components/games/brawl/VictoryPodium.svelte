<script lang="ts">
	import type { PodiumStanding } from '$convex/shared/games/types';
	import { BRAWL_ASSETS } from '$lib/games/brawl-assets';
	import MascotAvatar from '$lib/components/games/MascotAvatar.svelte';
	import { RotateCcw, ArrowLeft } from '@lucide/svelte';

	let {
		standings,
		onPlayAgain,
		onBackToHub
	}: {
		standings: PodiumStanding[];
		onPlayAgain: () => void;
		onBackToHub: () => void;
	} = $props();

	const topThree = $derived(standings.slice(0, 3));
	const others = $derived(standings.slice(3));

	const RANK_STYLE: Record<number, string> = {
		1: 'border-amber-300 bg-gradient-to-b from-amber-400/30 to-amber-900/40 scale-105',
		2: 'border-slate-300 bg-gradient-to-b from-slate-300/25 to-slate-800/60',
		3: 'border-orange-400 bg-gradient-to-b from-orange-400/25 to-orange-950/50'
	};
</script>

<div
	data-testid="brawl.podium"
	class="mx-auto flex h-full w-full max-w-4xl flex-col items-center justify-center gap-6 p-6 text-center"
>
	<div class="flex flex-col items-center gap-2">
		<img
			src={BRAWL_ASSETS.brand.wordmark}
			alt=""
			aria-hidden="true"
			class="h-10 object-contain drop-shadow"
		/>
		<img
			src={BRAWL_ASSETS.sprites.trophy}
			alt=""
			aria-hidden="true"
			class="size-24 animate-bounce object-contain drop-shadow-xl"
		/>
		<h2
			class="text-4xl font-black tracking-tight text-white drop-shadow-[0_4px_8px_rgba(0,0,0,0.85)] sm:text-5xl"
		>
			VICTORY PODIUM!
		</h2>
	</div>

	<div class="grid w-full gap-4 sm:grid-cols-3">
		{#each topThree as entry (entry.team.id)}
			<div
				class="flex flex-col items-center gap-3 rounded-3xl border-4 p-6 shadow-xl backdrop-blur-md {RANK_STYLE[
					entry.rank
				] ?? 'border-slate-600 bg-slate-800/60'}"
			>
				<span class="rounded-full bg-slate-950 px-3 py-0.5 text-sm font-black text-amber-300">
					#{entry.rank}
				</span>
				<MascotAvatar mascotId={entry.team.mascotId} class="size-24" />
				<div class="text-xl font-black text-white">{entry.team.name}</div>
				<div class="font-mono text-3xl font-black text-amber-300">{entry.team.score} pts</div>
			</div>
		{/each}
	</div>

	{#if others.length > 0}
		<div class="w-full max-w-xl space-y-2 rounded-2xl border border-slate-700 bg-slate-800/60 p-4">
			{#each others as entry (entry.team.id)}
				<div class="flex items-center justify-between text-sm text-white">
					<div class="flex items-center gap-2.5">
						<span class="w-6 font-mono font-bold text-slate-400">#{entry.rank}</span>
						<MascotAvatar mascotId={entry.team.mascotId} class="size-7" />
						<span class="font-bold">{entry.team.name}</span>
					</div>
					<span class="font-mono font-black text-amber-300">{entry.team.score}</span>
				</div>
			{/each}
		</div>
	{/if}

	<div class="flex flex-wrap justify-center gap-3">
		<button
			type="button"
			data-testid="brawl.play-again"
			onclick={onPlayAgain}
			class="flex cursor-pointer items-center gap-2 rounded-2xl border-4 border-slate-950 bg-emerald-500 px-7 py-3.5 text-lg font-black text-white shadow-[0_5px_0_#0f172a] hover:bg-emerald-400"
		>
			<RotateCcw class="size-5" />
			<span>Play Again (Reshuffled)</span>
		</button>
		<button
			type="button"
			onclick={onBackToHub}
			class="flex cursor-pointer items-center gap-2 rounded-2xl border-4 border-slate-950 bg-slate-200 px-6 py-3.5 text-lg font-black text-slate-950 shadow-[0_5px_0_#0f172a] hover:bg-white"
		>
			<ArrowLeft class="size-5" />
			<span>Back to Games</span>
		</button>
	</div>
</div>
