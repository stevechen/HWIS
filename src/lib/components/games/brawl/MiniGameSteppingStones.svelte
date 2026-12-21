<script lang="ts">
	import type { SteppingStonesState } from '$convex/shared/games/types';
	import { Bomb, Footprints, ShieldCheck } from '@lucide/svelte';

	let {
		miniGame,
		onStep
	}: {
		miniGame: SteppingStonesState;
		onStep: (stoneIndex: number) => void;
	} = $props();

	const finished = $derived(miniGame.status !== 'playing');
	const stepsLeft = $derived(Math.max(0, 3 - miniGame.pickedIndices.length));
</script>

<div data-testid="minigame.stepping-stones" class="space-y-5 text-center">
	<div>
		<h2 class="text-3xl font-black text-sky-300 sm:text-4xl">STEPPING STONES</h2>
		<p class="mt-1 text-slate-300">
			{#if miniGame.status === 'cleared'}
				Crossed safely! +100 pts!
			{:else if miniGame.status === 'failed'}
				BOOM! You stepped on a trap stone!
			{:else}
				Pick {stepsLeft} more safe stone{stepsLeft === 1 ? '' : 's'} (2 of 7 are traps!)
			{/if}
		</p>
	</div>

	<div
		class="mx-auto flex max-w-4xl flex-wrap justify-center gap-3 rounded-3xl border-4 border-sky-900 bg-sky-950/80 p-6 shadow-2xl"
	>
		{#each Array.from({ length: 7 }, (_, i) => i) as idx (idx)}
			{@const isPicked = miniGame.pickedIndices.includes(idx)}
			{@const isTrap = miniGame.trapIndices.includes(idx)}
			{@const revealTrap = finished && isTrap}
			<button
				type="button"
				disabled={isPicked || finished}
				data-testid={`stepping-stone-${idx}`}
				onclick={() => onStep(idx)}
				class="flex size-24 flex-col items-center justify-center gap-1 rounded-full border-4 border-slate-950 font-black transition-all sm:size-28 {isPicked
					? isTrap
						? 'bg-rose-600 text-white shadow-xl'
						: 'bg-emerald-500 text-white shadow-xl'
					: revealTrap
						? 'bg-rose-900/70 text-rose-200 opacity-75'
						: finished
							? 'bg-slate-700/60 text-slate-400 opacity-50'
							: 'cursor-pointer bg-slate-300 text-slate-900 shadow-[0_6px_0_#0f172a] hover:-translate-y-1 hover:bg-white'}"
			>
				{#if isPicked && !isTrap}
					<ShieldCheck class="size-8" />
					<span class="text-xs uppercase">Safe</span>
				{:else if revealTrap}
					<Bomb class="size-8" />
					<span class="text-xs uppercase">Trap</span>
				{:else}
					<Footprints class="size-7" />
					<span class="text-xl">{idx + 1}</span>
				{/if}
			</button>
		{/each}
	</div>
</div>
