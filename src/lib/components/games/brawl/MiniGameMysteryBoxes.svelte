<script lang="ts">
	import type { MysteryBoxesState } from '$convex/shared/games/types';
	import { Gift } from '@lucide/svelte';

	let {
		miniGame,
		onPickBox
	}: {
		miniGame: MysteryBoxesState;
		onPickBox: (boxIndex: number) => void;
	} = $props();

	const revealed = $derived(miniGame.pickedIndex !== undefined);
</script>

<div data-testid="minigame.mystery-boxes" class="space-y-6 text-center">
	<div>
		<h2 class="text-3xl font-black text-amber-300 sm:text-4xl">MYSTERY BOXES</h2>
		<p class="mt-1 text-slate-300">
			{revealed ? 'Box opened!' : 'Pick 1 of the 3 mystery boxes!'}
		</p>
	</div>

	<div class="mx-auto grid max-w-3xl grid-cols-3 gap-4 sm:gap-6">
		{#each miniGame.boxes as box, idx (idx)}
			{@const isPicked = miniGame.pickedIndex === idx}
			<button
				type="button"
				disabled={revealed}
				data-testid={`mystery-box-${idx}`}
				onclick={() => onPickBox(idx)}
				class="flex aspect-square flex-col items-center justify-center gap-2 rounded-3xl border-4 border-slate-950 p-4 font-black transition-all duration-300 {revealed
					? isPicked
						? 'scale-105 bg-gradient-to-br from-amber-300 to-orange-500 text-slate-950 shadow-2xl shadow-amber-400/30'
						: 'bg-slate-800/60 text-slate-400 opacity-55'
					: 'cursor-pointer bg-gradient-to-br from-amber-400 to-yellow-600 text-slate-950 shadow-[0_8px_0_#0f172a] hover:-translate-y-1 hover:brightness-110'}"
			>
				{#if revealed}
					<span class="text-xl sm:text-2xl">{box.label}</span>
					{#if isPicked}
						<span class="rounded bg-slate-950/80 px-2 py-0.5 text-[10px] text-amber-300 uppercase">
							Picked
						</span>
					{/if}
				{:else}
					<Gift class="size-14 sm:size-20" />
					<span class="text-xl">Box {idx + 1}</span>
				{/if}
			</button>
		{/each}
	</div>
</div>
