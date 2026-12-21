<script lang="ts">
	import type { MinesweeperState } from '$convex/shared/games/types';
	import { BRAWL_ASSETS, getMinesweeperSpriteUrl } from '$lib/games/brawl-assets';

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
		<h2
			class="text-3xl font-black text-emerald-300 drop-shadow-[0_3px_6px_rgba(0,0,0,0.85)] sm:text-4xl"
		>
			4×4 MINESWEEPER
		</h2>
		<p class="mt-1 font-semibold text-slate-200 drop-shadow">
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
				class="relative flex aspect-square flex-col items-center justify-center overflow-hidden rounded-2xl border-4 border-slate-950 font-black transition-all {showFace
					? isPicked
						? cell.kind === 'bomb'
							? 'bg-rose-700/90 text-white shadow-lg'
							: cell.kind === 'trophy'
								? 'bg-amber-400/95 text-slate-950 shadow-lg'
								: 'bg-emerald-600/90 text-white shadow-lg'
						: 'bg-slate-900/75 text-slate-300 opacity-55 backdrop-blur-xs'
					: 'cursor-pointer bg-slate-900/65 text-white shadow-[0_5px_0_#0f172a] backdrop-blur-xs hover:-translate-y-0.5 hover:bg-slate-800/75'}"
			>
				{#if showFace}
					{#if isPicked && cell.kind === 'bomb'}
						<img
							src={BRAWL_ASSETS.sprites.explosionGreen}
							alt=""
							aria-hidden="true"
							class="pointer-events-none absolute inset-0 size-full scale-110 object-contain opacity-70"
						/>
					{/if}
					<img
						src={getMinesweeperSpriteUrl(cell)}
						alt=""
						aria-hidden="true"
						class="relative z-10 size-11 object-contain drop-shadow sm:size-14"
					/>
					<span class="relative z-10 text-sm sm:text-base"
						>{cell.value > 0 ? `+${cell.value}` : cell.value}</span
					>
				{:else}
					<img
						src={BRAWL_ASSETS.sprites.safeClosed}
						alt=""
						aria-hidden="true"
						class="size-12 object-contain drop-shadow sm:size-16"
					/>
					<span
						class="absolute rounded-md bg-slate-950/85 px-1.5 py-0.5 text-sm font-black text-amber-300 sm:text-base"
					>
						{cell.label}
					</span>
				{/if}
			</button>
		{/each}
	</div>
</div>
