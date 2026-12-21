<script lang="ts">
	import type { BasketballShotState } from '$convex/shared/games/types';
	import { CircleDot } from '@lucide/svelte';

	let {
		miniGame,
		onShoot
	}: {
		miniGame: BasketballShotState;
		onShoot: (shotIndex: number) => void;
	} = $props();

	const revealed = $derived(miniGame.pickedIndex !== undefined);
</script>

<div data-testid="minigame.basketball-shot" class="space-y-6 text-center">
	<div>
		<h2 class="text-3xl font-black text-orange-300 sm:text-4xl">BASKETBALL SHOT</h2>
		<p class="mt-1 text-slate-300">
			{revealed ? 'Shot taken!' : 'Pick 1 of 3 shots — two are swishes (+100 pts)!'}
		</p>
	</div>

	<div class="mx-auto grid max-w-3xl grid-cols-3 gap-4 sm:gap-6">
		{#each miniGame.shots as shot, idx (idx)}
			{@const isPicked = miniGame.pickedIndex === idx}
			<button
				type="button"
				disabled={revealed}
				data-testid={`basketball-shot-${idx}`}
				onclick={() => onShoot(idx)}
				class="flex aspect-square flex-col items-center justify-center gap-2 rounded-3xl border-4 border-slate-950 p-4 font-black transition-all {revealed
					? isPicked
						? shot.made
							? 'scale-105 bg-orange-400 text-slate-950 shadow-2xl'
							: 'bg-rose-600 text-white'
						: 'bg-slate-800/60 text-slate-400 opacity-55'
					: 'cursor-pointer bg-gradient-to-br from-orange-400 to-amber-600 text-slate-950 shadow-[0_8px_0_#0f172a] hover:-translate-y-1 hover:brightness-110'}"
			>
				<CircleDot class="size-12 sm:size-16" />
				{#if revealed}
					<span class="text-lg sm:text-xl">{shot.made ? 'SWISH +100' : 'Rim Out 0'}</span>
				{:else}
					<span class="text-xl">Shot {idx + 1}</span>
				{/if}
			</button>
		{/each}
	</div>
</div>
