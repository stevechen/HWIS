<script lang="ts">
	import type { FishingState } from '$convex/shared/games/types';
	import { Anchor, Bomb, Fish, Gift } from '@lucide/svelte';

	let {
		miniGame,
		onCast
	}: {
		miniGame: FishingState;
		onCast: (spotIndex: number) => void;
	} = $props();

	const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G'] as const;
	const revealed = $derived(miniGame.pickedIndex !== undefined);
</script>

<div data-testid="minigame.fishing" class="space-y-5 text-center">
	<div>
		<h2 class="text-3xl font-black text-cyan-300 sm:text-4xl">CAST YOUR LINE</h2>
		<p class="mt-1 text-slate-300">
			{revealed ? 'Reel it in!' : 'Pick 1 of the 7 fishing spots (A–G)!'}
		</p>
	</div>

	<div
		class="mx-auto flex max-w-4xl flex-wrap justify-center gap-3 rounded-3xl border-4 border-cyan-900 bg-gradient-to-b from-sky-800/70 to-cyan-950/90 p-5 shadow-2xl"
	>
		{#each miniGame.spots as spot, idx (idx)}
			{@const isPicked = miniGame.pickedIndex === idx}
			<button
				type="button"
				disabled={revealed}
				data-testid={`fishing-spot-${LETTERS[idx]}`}
				onclick={() => onCast(idx)}
				class="flex h-36 w-28 flex-col items-center justify-center gap-1.5 rounded-2xl border-4 border-slate-950 p-2 font-black transition-all {revealed
					? isPicked
						? 'scale-105 bg-cyan-300 text-slate-950 shadow-xl'
						: 'bg-cyan-950/60 text-cyan-200/60 opacity-55'
					: 'cursor-pointer bg-cyan-600/80 text-white shadow-[0_6px_0_#0f172a] hover:-translate-y-1 hover:bg-cyan-500'}"
			>
				{#if revealed}
					{#if spot.kind === 'points' && spot.delta < 0}
						<Bomb class="size-7 text-rose-500" />
					{:else if spot.kind === 'all_teams' || spot.kind === 'switch_points'}
						<Gift class="size-7" />
					{:else}
						<Fish class="size-7" />
					{/if}
					<span class="text-xs leading-tight">{spot.label}</span>
				{:else}
					<Anchor class="size-8" />
					<span class="text-2xl">{LETTERS[idx]}</span>
				{/if}
			</button>
		{/each}
	</div>
</div>
