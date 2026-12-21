<script lang="ts">
	import type { BountyPostersState } from '$convex/shared/games/types';
	import { Award } from '@lucide/svelte';

	let {
		miniGame,
		onPickPoster
	}: {
		miniGame: BountyPostersState;
		onPickPoster: (posterIndex: number) => void;
	} = $props();

	const picksLeft = $derived(Math.max(0, 3 - miniGame.pickedIndices.length));
</script>

<div data-testid="minigame.bounty-posters" class="space-y-5 text-center">
	<div>
		<h2 class="text-3xl font-black text-amber-300 sm:text-4xl">BOUNTY POSTERS</h2>
		<p class="mt-1 text-slate-300">
			{#if miniGame.completed}
				Total bounty claimed: <strong class="text-amber-300">+{miniGame.totalDelta} pts</strong>
			{:else}
				Pick {picksLeft} more wanted poster{picksLeft === 1 ? '' : 's'} · Total: +{miniGame.totalDelta}
				pts
			{/if}
		</p>
	</div>

	<div class="mx-auto flex max-w-4xl flex-wrap justify-center gap-3 sm:gap-4">
		{#each miniGame.values as value, idx (idx)}
			{@const isPicked = miniGame.pickedIndices.includes(idx)}
			{@const showFace = isPicked || miniGame.completed}
			<button
				type="button"
				disabled={isPicked || miniGame.completed}
				data-testid={`bounty-poster-${idx}`}
				onclick={() => onPickPoster(idx)}
				class="flex h-36 w-28 flex-col items-center justify-center gap-2 rounded-2xl border-4 border-amber-950 font-black transition-all {showFace
					? isPicked
						? 'scale-105 bg-amber-200 text-amber-950 shadow-xl'
						: 'bg-amber-900/40 text-amber-200/60 opacity-55'
					: 'cursor-pointer bg-amber-100 text-amber-950 shadow-[0_6px_0_#451a03] hover:-translate-y-1 hover:bg-amber-50'}"
			>
				<Award class="size-8" />
				{#if showFace}
					<span class="text-2xl">+{value}</span>
				{:else}
					<span class="text-xs tracking-widest uppercase">Wanted</span>
					<span class="text-lg">#{idx + 1}</span>
				{/if}
			</button>
		{/each}
	</div>
</div>
