<script lang="ts">
	import type { MinesweeperState } from '$convex/shared/games/types';
	import { Bomb, Gem, Trophy } from '@lucide/svelte';

	let {
		miniGame,
		onPickCell
	}: {
		miniGame: MinesweeperState;
		onPickCell: (cellIndex: number) => void;
	} = $props();

	const picksLeft = $derived(Math.max(0, 4 - miniGame.pickedIndices.length));
</script>

<div data-testid="minigame.minesweeper" class="space-y-4 text-center">
	<div>
		<h2 class="text-3xl font-black text-emerald-300 sm:text-4xl">4×4 MINESWEEPER</h2>
		<p class="mt-1 text-slate-300">
			{#if miniGame.completed}
				All 4 cells opened! Total: {miniGame.totalDelta >= 0
					? `+${miniGame.totalDelta}`
					: miniGame.totalDelta} pts
			{:else}
				Pick {picksLeft} more cell{picksLeft === 1 ? '' : 's'} · Running total:
				<strong class="text-amber-300">
					{miniGame.totalDelta >= 0 ? `+${miniGame.totalDelta}` : miniGame.totalDelta} pts
				</strong>
			{/if}
		</p>
	</div>

	<div class="mx-auto grid max-w-xl grid-cols-4 gap-2.5 sm:gap-3">
		{#each miniGame.cells as cell, idx (cell.label)}
			{@const isPicked = miniGame.pickedIndices.includes(idx)}
			{@const showFace = isPicked || miniGame.completed}
			<button
				type="button"
				disabled={isPicked || miniGame.completed}
				data-testid={`mine-cell-${cell.label}`}
				onclick={() => onPickCell(idx)}
				class="flex aspect-square flex-col items-center justify-center rounded-2xl border-4 border-slate-950 font-black transition-all {showFace
					? isPicked
						? cell.kind === 'bomb'
							? 'bg-rose-600 text-white shadow-lg'
							: cell.kind === 'trophy'
								? 'bg-amber-400 text-slate-950 shadow-lg'
								: 'bg-emerald-500 text-white shadow-lg'
						: 'bg-slate-800/60 text-slate-400 opacity-50'
					: 'cursor-pointer bg-slate-700 text-white shadow-[0_5px_0_#0f172a] hover:-translate-y-0.5 hover:bg-slate-600'}"
			>
				{#if showFace}
					{#if cell.kind === 'trophy'}
						<Trophy class="size-7 sm:size-8" />
					{:else if cell.kind === 'bomb'}
						<Bomb class="size-7 sm:size-8" />
					{:else}
						<Gem class="size-6 sm:size-7" />
					{/if}
					<span class="text-sm sm:text-base">{cell.value > 0 ? `+${cell.value}` : cell.value}</span>
				{:else}
					<span class="text-lg sm:text-xl">{cell.label}</span>
				{/if}
			</button>
		{/each}
	</div>
</div>
