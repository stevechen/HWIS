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

<div
	data-testid="minigame.minesweeper"
	class="flex size-full min-h-0 flex-1 flex-col items-center gap-[clamp(8px,1.5dvh,20px)] text-center"
>
	<div class="shrink-0">
		<h2
			class="text-[clamp(32px,5dvh,64px)] leading-none font-black text-emerald-300 drop-shadow-[0_4px_8px_rgba(0,0,0,0.9)]"
		>
			4×4 MINESWEEPER
		</h2>
		<p
			class="mt-1 text-[clamp(22px,3.1dvh,36px)] font-bold text-slate-100 drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)]"
		>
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

	<div class="flex min-h-0 w-full flex-1 items-center justify-center">
		<div
			class="grid size-full max-h-full max-w-[min(94vw,116dvh)] grid-cols-4 grid-rows-4 gap-[clamp(8px,1.3dvh,18px)]"
		>
			{#each miniGame.cells as cell, idx (cell.label)}
				{const isPicked = $derived(miniGame.pickedIndices.includes(idx))}
				{const showFace = $derived(isPicked || miniGame.completed)}
				<button
					type="button"
					disabled={isPicked || miniGame.completed}
					data-testid={`mine-cell-${cell.label}`}
					onclick={() => onPickCell(idx)}
					class="relative flex size-full min-h-0 min-w-0 flex-col items-center justify-center overflow-hidden rounded-2xl border-4 border-slate-950 font-black transition-all {showFace
						? isPicked
							? cell.kind === 'bomb'
								? 'bg-rose-700/90 text-white shadow-lg'
								: cell.kind === 'trophy'
									? 'bg-amber-400/95 text-slate-950 shadow-lg'
									: 'bg-emerald-600/90 text-white shadow-lg'
							: 'bg-slate-950/88 text-slate-100 backdrop-blur-xs'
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
							class="relative z-10 size-[clamp(46px,8.5dvh,108px)] object-contain drop-shadow {!isPicked
								? 'opacity-55'
								: ''}"
						/>
						<span class="relative z-10 text-[clamp(22px,3.2dvh,40px)] leading-none font-black">
							{cell.value > 0 ? `+${cell.value}` : cell.value}
						</span>
					{:else}
						<img
							src={BRAWL_ASSETS.sprites.safeClosed}
							alt=""
							aria-hidden="true"
							class="size-[clamp(52px,9.5dvh,120px)] object-contain drop-shadow"
						/>
						<span
							class="absolute rounded-lg bg-slate-950/90 px-3 py-0.5 text-[clamp(22px,3.2dvh,40px)] leading-none font-black text-amber-300"
						>
							{cell.label}
						</span>
					{/if}
				</button>
			{/each}
		</div>
	</div>
</div>
