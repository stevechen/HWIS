<script lang="ts">
	import type { BasketballShotState } from '$convex/shared/games/types';
	import { BRAWL_ASSETS } from '$lib/games/brawl-assets';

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
		<h2
			class="text-3xl font-black text-orange-300 drop-shadow-[0_3px_6px_rgba(0,0,0,0.85)] sm:text-4xl"
		>
			BASKETBALL SHOT
		</h2>
		<p class="mt-1 font-semibold text-slate-200 drop-shadow">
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
							? 'scale-105 bg-orange-400/95 text-slate-950 shadow-2xl'
							: 'bg-rose-600/95 text-white shadow-xl'
						: 'bg-slate-900/75 text-slate-300 opacity-60 backdrop-blur-xs'
					: 'cursor-pointer bg-slate-900/65 text-white shadow-[0_8px_0_#0f172a] backdrop-blur-xs hover:-translate-y-1 hover:bg-slate-800/75 hover:brightness-110'}"
			>
				{#if revealed}
					<img
						src={shot.made ? BRAWL_ASSETS.sprites.trophy : BRAWL_ASSETS.sprites.crySpike}
						alt=""
						aria-hidden="true"
						class="size-20 object-contain drop-shadow-lg sm:size-24"
					/>
					<span class="text-base sm:text-xl">{shot.made ? 'SWISH +100' : 'Rim Out 0'}</span>
				{:else}
					<img
						src={BRAWL_ASSETS.sprites.basketball}
						alt=""
						aria-hidden="true"
						class="size-20 object-contain drop-shadow-lg sm:size-24"
					/>
					<span
						class="rounded-full bg-slate-950/80 px-3 py-0.5 text-sm font-black text-orange-300 sm:text-base"
					>
						Shot {idx + 1}
					</span>
				{/if}
			</button>
		{/each}
	</div>
</div>
