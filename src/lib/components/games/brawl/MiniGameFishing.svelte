<script lang="ts">
	import type { FishingState, RewardEffect } from '$convex/shared/games/types';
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

{#snippet spotCard(spot: RewardEffect, idx: number)}
	{const isPicked = $derived(miniGame.pickedIndex === idx)}
	{const isHazard = $derived(spot.kind === 'points' && spot.delta < 0)}
	<button
		type="button"
		disabled={revealed}
		data-testid={`fishing-spot-${LETTERS[idx]}`}
		onclick={() => onCast(idx)}
		class="relative flex size-full min-h-0 min-w-0 flex-col items-center justify-center gap-[clamp(6px,1.2dvh,16px)] overflow-hidden rounded-2xl border-4 p-[clamp(8px,1.2vmin,18px)] font-black transition-all {revealed
			? isPicked
				? 'border-slate-950 bg-cyan-300/95 text-slate-950 shadow-xl ring-4 ring-white'
				: 'border-cyan-700/80 bg-cyan-950/90 text-cyan-50'
			: 'cursor-pointer border-slate-950 bg-cyan-600/80 text-white shadow-[0_6px_0_#0f172a] hover:-translate-y-1 hover:bg-cyan-500/90'}"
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
				class="relative z-10 size-[clamp(60px,12dvh,148px)] object-contain drop-shadow-lg {!isPicked
					? 'opacity-55'
					: ''}"
			/>
			<span class="relative z-10 text-[clamp(22px,3.2dvh,38px)] leading-tight font-black">
				{spot.label}
			</span>
		{:else}
			<span
				class="flex size-[clamp(48px,7dvh,88px)] items-center justify-center rounded-full border-4 border-slate-950 bg-amber-300 text-slate-950 shadow"
			>
				<Anchor class="size-[60%]" />
			</span>
			<span class="text-[clamp(32px,5dvh,64px)] leading-none drop-shadow">{LETTERS[idx]}</span>
		{/if}
	</button>
{/snippet}

<div
	data-testid="minigame.fishing"
	class="flex size-full min-h-0 flex-1 flex-col items-center gap-[clamp(8px,1.5dvh,20px)] text-center"
>
	<div class="shrink-0">
		<h2
			class="flex items-center justify-center gap-3 text-[clamp(32px,5dvh,64px)] leading-none font-black text-cyan-300 drop-shadow-[0_4px_8px_rgba(0,0,0,0.9)]"
		>
			<img
				src={BRAWL_ASSETS.sprites.fishingRod}
				alt=""
				aria-hidden="true"
				class="inline-block size-[clamp(36px,5.5dvh,72px)] object-contain drop-shadow"
			/>
			<span>CAST YOUR LINE</span>
		</h2>
		<p
			class="mt-1 text-[clamp(22px,3.1dvh,36px)] font-bold text-slate-100 drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)]"
		>
			{revealed ? 'Reel it in!' : 'Pick 1 of the 7 fishing spots (A–G)!'}
		</p>
	</div>

	<div
		class="flex min-h-0 w-full flex-1 flex-col gap-[clamp(10px,1.5dvh,22px)] rounded-3xl border-4 border-cyan-900 bg-cyan-950/60 p-[clamp(12px,1.8vw,28px)] shadow-2xl backdrop-blur-xs"
	>
		<div class="grid min-h-0 flex-1 grid-cols-4 gap-[clamp(10px,1.5vw,24px)]">
			{#each miniGame.spots.slice(0, 4) as spot, idx (idx)}
				{@render spotCard(spot, idx)}
			{/each}
		</div>
		<div class="grid min-h-0 flex-1 grid-cols-3 gap-[clamp(10px,1.5vw,24px)] px-[8%]">
			{#each miniGame.spots.slice(4) as spot, idx (idx + 4)}
				{@render spotCard(spot, idx + 4)}
			{/each}
		</div>
	</div>
</div>
