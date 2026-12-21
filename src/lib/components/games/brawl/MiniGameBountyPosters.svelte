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

<div data-testid="minigame.bounty-posters" class="space-y-5 text-center">
	<div>
		<h2
			class="text-3xl font-black text-amber-300 drop-shadow-[0_3px_6px_rgba(0,0,0,0.85)] sm:text-4xl"
		>
			BOUNTY POSTERS
		</h2>
		<p class="mt-1 font-semibold text-slate-200 drop-shadow">
			{#if miniGame.completed}
				Total bounty claimed: <strong class="text-amber-300">+{miniGame.totalDelta} pts</strong>
			{:else}
				Pick {picksLeft} more wanted poster{picksLeft === 1 ? '' : 's'} · Total: +{miniGame.totalDelta}
				pts
			{/if}
		</p>
	</div>

	<div class="mx-auto flex max-w-5xl flex-wrap justify-center gap-3 sm:gap-4">
		{#each miniGame.values as value, idx (idx)}
			{@const isPicked = miniGame.pickedIndices.includes(idx)}
			{@const showFace = isPicked || miniGame.completed}
			<button
				type="button"
				disabled={isPicked || miniGame.completed}
				data-testid={`bounty-poster-${idx}`}
				onclick={() => onPickPoster(idx)}
				class="group relative aspect-video w-44 overflow-hidden rounded-2xl border-4 border-amber-950 bg-amber-950 font-black transition-all sm:w-52 {showFace
					? isPicked
						? 'scale-105 border-amber-300 shadow-2xl shadow-amber-400/25'
						: 'opacity-55'
					: 'cursor-pointer shadow-[0_6px_0_#451a03] hover:-translate-y-1 hover:brightness-105'}"
			>
				<img
					src={BRAWL_ASSETS.posters[idx % BRAWL_ASSETS.posters.length]}
					alt=""
					aria-hidden="true"
					class="size-full object-cover transition-transform duration-200 {showFace
						? 'brightness-50'
						: 'group-hover:scale-105'}"
				/>
				{#if showFace}
					<div class="absolute inset-0 flex flex-col items-center justify-center gap-1 p-2">
						<div
							class="flex items-center gap-1.5 rounded-xl border-2 border-slate-950 bg-amber-300 px-3 py-1 text-slate-950 shadow-lg"
						>
							<img
								src={BRAWL_ASSETS.sprites.trophy}
								alt=""
								aria-hidden="true"
								class="size-8 object-contain"
							/>
							<span class="text-2xl font-black">+{value}</span>
						</div>
					</div>
				{:else}
					<span
						class="absolute top-2 right-2 rounded-lg border-2 border-amber-950 bg-amber-200/95 px-2 py-0.5 text-xs font-black text-amber-950 shadow"
					>
						#{idx + 1}
					</span>
					<span class="sr-only">
						Wanted #{idx + 1}
					</span>
				{/if}
			</button>
		{/each}
	</div>
</div>
