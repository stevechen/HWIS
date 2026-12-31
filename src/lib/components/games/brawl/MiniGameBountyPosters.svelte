<script lang="ts">
	import type { BountyPostersState } from '$convex/shared/games/types';
	import { BRAWL_ASSETS } from '$lib/games/brawl-assets';

	let {
		miniGame,
		onPickPoster
	}: {
		miniGame: BountyPostersState;
		onPickPoster: (posterIndex: number) => void;
	} = $props();

	const picksLeft = $derived(Math.max(0, 3 - miniGame.pickedIndices.length));
</script>

{#snippet posterCard(value: number, posterIdx: number)}
	{const isPicked = $derived(miniGame.pickedIndices.includes(posterIdx))}
	{const showFace = $derived(isPicked || miniGame.completed)}
	<button
		type="button"
		disabled={isPicked || miniGame.completed}
		data-testid={`bounty-poster-${posterIdx}`}
		onclick={() => onPickPoster(posterIdx)}
		class="group relative size-full min-h-0 min-w-0 overflow-hidden rounded-2xl border-4 bg-amber-950 font-black transition-all {showFace
			? isPicked
				? 'border-amber-300 shadow-2xl ring-4 shadow-amber-400/25 ring-amber-300/70'
				: 'border-amber-900'
			: 'cursor-pointer border-amber-950 shadow-[0_6px_0_#451a03] hover:-translate-y-1 hover:brightness-105'}"
	>
		<img
			src={BRAWL_ASSETS.posters[posterIdx % BRAWL_ASSETS.posters.length]}
			alt=""
			aria-hidden="true"
			class="size-full object-cover transition-transform duration-200 {showFace
				? isPicked
					? 'brightness-50'
					: 'brightness-40'
				: 'group-hover:scale-105'}"
		/>
		{#if showFace}
			<div class="absolute inset-0 flex flex-col items-center justify-center p-2">
				<div
					class="flex items-center gap-2 rounded-2xl border-4 px-4 py-1.5 shadow-xl {isPicked
						? 'border-slate-950 bg-amber-300 text-slate-950'
						: 'border-amber-300/70 bg-slate-900/90 text-amber-200'}"
				>
					<img
						src={BRAWL_ASSETS.sprites.trophy}
						alt=""
						aria-hidden="true"
						class="size-[clamp(36px,5.5dvh,72px)] object-contain {!isPicked ? 'opacity-70' : ''}"
					/>
					<span class="text-[clamp(30px,5dvh,64px)] leading-none font-black">+{value}</span>
				</div>
			</div>
		{:else}
			<span
				class="absolute top-2.5 right-2.5 rounded-xl border-2 border-amber-950 bg-amber-200/95 px-3 py-1 text-[clamp(18px,2.6dvh,34px)] leading-none font-black text-amber-950 shadow"
			>
				#{posterIdx + 1}
			</span>
			<span class="sr-only">Wanted #{posterIdx + 1}</span>
		{/if}
	</button>
{/snippet}

<div
	data-testid="minigame.bounty-posters"
	class="flex size-full min-h-0 flex-1 flex-col items-center gap-[clamp(8px,1.5dvh,20px)] text-center"
>
	<div class="shrink-0">
		<h2
			class="text-[clamp(32px,5dvh,64px)] leading-none font-black text-amber-300 drop-shadow-[0_4px_8px_rgba(0,0,0,0.9)]"
		>
			BOUNTY POSTERS
		</h2>
		<p
			class="mt-1 text-[clamp(22px,3.1dvh,36px)] font-bold text-slate-100 drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)]"
		>
			{#if miniGame.completed}
				Total bounty claimed: <strong class="text-amber-300">+{miniGame.totalDelta} pts</strong>
			{:else}
				Pick {picksLeft} more wanted poster{picksLeft === 1 ? '' : 's'} · Total: +{miniGame.totalDelta}
				pts
			{/if}
		</p>
	</div>

	<div class="flex min-h-0 w-full flex-1 flex-col gap-[clamp(10px,1.6dvh,24px)]">
		<div class="grid min-h-0 flex-1 grid-cols-4 gap-[clamp(10px,1.5vw,24px)]">
			{#each miniGame.values.slice(0, 4) as value, idx (idx)}
				{@render posterCard(value, idx)}
			{/each}
		</div>
		<div class="grid min-h-0 flex-1 grid-cols-3 gap-[clamp(10px,1.5vw,24px)] px-[8%]">
			{#each miniGame.values.slice(4) as value, idx (idx + 4)}
				{@render posterCard(value, idx + 4)}
			{/each}
		</div>
	</div>
</div>
