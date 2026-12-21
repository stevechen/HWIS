<script lang="ts">
	import type { FishingState } from '$convex/shared/games/types';
	import { BRAWL_ASSETS, getFishingSpriteUrl } from '$lib/games/brawl-assets';
	import { Anchor } from '@lucide/svelte';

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
		<h2
			class="flex items-center justify-center gap-2.5 text-3xl font-black text-cyan-300 drop-shadow-[0_3px_6px_rgba(0,0,0,0.85)] sm:text-4xl"
		>
			<img
				src={BRAWL_ASSETS.sprites.fishingRod}
				alt=""
				aria-hidden="true"
				class="inline-block size-10 object-contain drop-shadow"
			/>
			<span>CAST YOUR LINE</span>
		</h2>
		<p class="mt-1 font-semibold text-slate-200 drop-shadow">
			{revealed ? 'Reel it in!' : 'Pick 1 of the 7 fishing spots (A–G)!'}
		</p>
	</div>

	<div
		class="mx-auto flex max-w-4xl flex-wrap justify-center gap-3 rounded-3xl border-4 border-cyan-900 bg-cyan-950/60 p-5 shadow-2xl backdrop-blur-xs"
	>
		{#each miniGame.spots as spot, idx (idx)}
			{@const isPicked = miniGame.pickedIndex === idx}
			{@const isHazard = spot.kind === 'points' && spot.delta < 0}
			<button
				type="button"
				disabled={revealed}
				data-testid={`fishing-spot-${LETTERS[idx]}`}
				onclick={() => onCast(idx)}
				class="relative flex h-36 w-28 flex-col items-center justify-center gap-1.5 overflow-hidden rounded-2xl border-4 border-slate-950 p-2 font-black transition-all {revealed
					? isPicked
						? 'scale-105 bg-cyan-300/95 text-slate-950 shadow-xl'
						: 'bg-cyan-950/65 text-cyan-100/70 opacity-60'
					: 'cursor-pointer bg-cyan-600/75 text-white shadow-[0_6px_0_#0f172a] hover:-translate-y-1 hover:bg-cyan-500/85'}"
			>
				{#if revealed}
					{#if isPicked && isHazard}
						<img
							src={BRAWL_ASSETS.sprites.explosionFire}
							alt=""
							aria-hidden="true"
							class="pointer-events-none absolute inset-0 size-full scale-125 object-contain opacity-70"
						/>
					{/if}
					<img
						src={getFishingSpriteUrl(spot)}
						alt=""
						aria-hidden="true"
						class="relative z-10 size-14 object-contain drop-shadow-lg"
					/>
					<span class="relative z-10 text-xs leading-tight">{spot.label}</span>
				{:else}
					<span
						class="flex size-11 items-center justify-center rounded-full border-2 border-slate-950 bg-amber-300 text-slate-950 shadow"
					>
						<Anchor class="size-6" />
					</span>
					<span class="text-2xl drop-shadow">{LETTERS[idx]}</span>
				{/if}
			</button>
		{/each}
	</div>
</div>
