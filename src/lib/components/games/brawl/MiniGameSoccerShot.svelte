<script lang="ts">
	import type { SoccerShotState } from '$convex/shared/games/types';
	import { Shield, Target } from '@lucide/svelte';

	let {
		miniGame,
		onKick
	}: {
		miniGame: SoccerShotState;
		onKick: (directionIndex: number) => void;
	} = $props();

	const DIRECTIONS = ['Left', 'Center', 'Right'] as const;
	const revealed = $derived(miniGame.chosenIndex !== undefined);
</script>

<div data-testid="minigame.soccer-shot" class="space-y-6 text-center">
	<div>
		<h2 class="text-3xl font-black text-lime-300 sm:text-4xl">SOCCER SHOT</h2>
		<p class="mt-1 text-slate-300">
			{#if revealed}
				{miniGame.scored ? 'GOAL! Beat the goalie!' : 'SAVED by the goalie!'}
			{:else}
				Pick Left, Center, or Right to shoot past the keeper!
			{/if}
		</p>
	</div>

	<div
		class="mx-auto grid max-w-3xl grid-cols-3 gap-4 rounded-3xl border-4 border-white/80 bg-emerald-800/80 p-5 shadow-2xl"
	>
		{#each DIRECTIONS as label, idx (label)}
			{@const isChosen = miniGame.chosenIndex === idx}
			{@const isKeeper = revealed && miniGame.goalieDive === idx}
			<button
				type="button"
				disabled={revealed}
				data-testid={`soccer-dir-${idx}`}
				onclick={() => onKick(idx)}
				class="flex aspect-4/3 flex-col items-center justify-center gap-2 rounded-2xl border-4 border-slate-950 font-black transition-all {revealed
					? isChosen
						? miniGame.scored
							? 'scale-105 bg-lime-400 text-slate-950'
							: 'bg-rose-600 text-white'
						: isKeeper
							? 'bg-amber-400/90 text-slate-950'
							: 'bg-emerald-950/60 text-emerald-300/60 opacity-60'
					: 'cursor-pointer bg-emerald-600/80 text-white shadow-[0_6px_0_#0f172a] hover:-translate-y-1 hover:bg-emerald-500'}"
			>
				{#if isKeeper}
					<Shield class="size-10" />
					<span class="text-sm uppercase">Keeper</span>
				{:else}
					<Target class="size-10" />
					<span class="text-lg">{label}</span>
				{/if}
				{#if isChosen}
					<span class="rounded bg-slate-950/80 px-2 py-0.5 text-[10px] text-amber-300 uppercase">
						{miniGame.scored ? 'Goal +100' : 'Saved 0'}
					</span>
				{/if}
			</button>
		{/each}
	</div>
</div>
