<script lang="ts">
	import type { BrawlTile } from '$convex/shared/games/types';
	import { getTileBadgeUrl } from '$lib/games/brawl-assets';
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
				class="group relative flex aspect-4/3 items-center justify-center overflow-hidden rounded-2xl border-4 font-black tracking-tight transition-all duration-150 {tile.used
					? 'cursor-not-allowed border-slate-700/80 bg-slate-900/45 text-slate-500 backdrop-blur-[1px]'
					: 'cursor-pointer border-slate-950 bg-slate-900/55 text-white shadow-[0_6px_0_#0f172a] backdrop-blur-[2px] hover:-translate-y-1 hover:bg-slate-800/65 hover:brightness-110 active:translate-y-0.5 active:shadow-[0_2px_0_#0f172a]'}"
			>
				<img
					src={getTileBadgeUrl(idx)}
					alt=""
					aria-hidden="true"
					class="size-16 object-contain drop-shadow-[0_4px_4px_rgba(0,0,0,0.65)] transition-transform duration-150 sm:size-20 {tile.used
						? 'opacity-25 grayscale'
						: 'group-hover:scale-105'}"
				/>
				{#if tile.used}
					<span class="absolute inset-0 flex items-center justify-center">
						<Check class="size-10 text-emerald-300/80 drop-shadow sm:size-12" />
					</span>
				{:else}
					<span
						class="absolute inset-0 flex items-center justify-center text-3xl font-black text-white drop-shadow-[0_3px_0_rgba(15,23,42,0.95)] [text-shadow:0_2px_6px_rgba(0,0,0,0.9)] sm:text-5xl"
					>
						{tile.label}
					</span>
				{/if}
			</button>
		{/each}
	</div>
</div>
