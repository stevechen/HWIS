<script lang="ts">
	import type { BrawlTile } from '$convex/shared/games/types';
	import { Check } from '@lucide/svelte';

	let {
		tiles,
		onSelectTile
	}: {
		tiles: BrawlTile[];
		onSelectTile: (index: number) => void;
	} = $props();

	const cols = $derived(
		tiles.length <= 4
			? 2
			: tiles.length <= 9
				? 3
				: tiles.length <= 16
					? 4
					: tiles.length <= 20
						? 5
						: tiles.length <= 28
							? 7
							: 6
	);
</script>

<div class="mx-auto flex h-full w-full max-w-6xl items-center justify-center p-4 sm:p-6">
	<div
		data-testid="brawl.board"
		class="grid w-full gap-3 sm:gap-4"
		style={`grid-template-columns: repeat(${cols}, minmax(0, 1fr));`}
	>
		{#each tiles as tile, idx (idx)}
			<button
				type="button"
				disabled={tile.used}
				data-testid={`brawl.tile-${tile.label}`}
				aria-label={tile.used ? `Tile ${tile.label} used` : `Open tile ${tile.label}`}
				onclick={() => onSelectTile(idx)}
				class="group relative flex aspect-4/3 items-center justify-center rounded-2xl border-4 font-black tracking-tight transition-all duration-150 {tile.used
					? 'cursor-not-allowed border-slate-700 bg-slate-800/50 text-slate-600'
					: 'cursor-pointer border-slate-950 bg-gradient-to-br from-sky-400 via-blue-500 to-indigo-600 text-white shadow-[0_6px_0_#0f172a] hover:-translate-y-1 hover:brightness-110 active:translate-y-0.5 active:shadow-[0_2px_0_#0f172a]'}"
			>
				{#if tile.used}
					<Check class="size-10 text-slate-600 sm:size-12" />
				{:else}
					<span class="text-3xl drop-shadow-[0_3px_0_rgba(15,23,42,0.75)] sm:text-5xl">
						{tile.label}
					</span>
				{/if}
			</button>
		{/each}
	</div>
</div>
