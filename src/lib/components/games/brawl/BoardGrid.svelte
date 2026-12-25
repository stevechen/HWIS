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
	const rows = $derived(Math.max(1, Math.ceil(tiles.length / cols)));
</script>

<div
	class="flex h-full min-h-0 w-full items-center justify-center px-[clamp(14px,2vw,36px)] py-[clamp(10px,1.5dvh,22px)]"
>
	<div
		data-testid="brawl.board"
		class="grid h-full min-h-0 w-full gap-[clamp(8px,1.4dvh,18px)]"
		style={`grid-template-columns: repeat(${cols}, minmax(0, 1fr)); grid-template-rows: repeat(${rows}, minmax(0, 1fr));`}
	>
		{#each tiles as tile, idx (idx)}
			<button
				type="button"
				disabled={tile.used}
				data-testid={`brawl.tile-${tile.label}`}
				aria-label={tile.used ? `Tile ${tile.label} used` : `Open tile ${tile.label}`}
				onclick={() => onSelectTile(idx)}
				class="group relative flex h-full min-h-0 w-full min-w-0 items-center justify-center overflow-hidden rounded-2xl border-4 font-black tracking-tight transition-all duration-150 {tile.used
					? 'cursor-not-allowed border-slate-700/80 bg-slate-900/45 text-slate-500 backdrop-blur-[1px]'
					: 'cursor-pointer border-slate-950 bg-slate-900/60 text-white shadow-[0_6px_0_#0f172a] backdrop-blur-[2px] hover:-translate-y-1 hover:bg-slate-800/70 hover:brightness-110 active:translate-y-0.5 active:shadow-[0_2px_0_#0f172a]'}"
			>
				<img
					src={getTileBadgeUrl(idx)}
					alt=""
					aria-hidden="true"
					class="max-h-[84%] max-w-[84%] object-contain drop-shadow-[0_4px_6px_rgba(0,0,0,0.75)] transition-transform duration-150 {tile.used
						? 'opacity-45 grayscale'
						: 'group-hover:scale-105'}"
					style={`width: clamp(56px, calc(68dvh / ${rows}), 160px); height: clamp(56px, calc(68dvh / ${rows}), 160px);`}
				/>
				{#if tile.used}
					<span class="absolute inset-0 flex items-center justify-center">
						<Check
							class="text-emerald-300/85 drop-shadow"
							style={`width: clamp(36px, calc(38dvh / ${rows}), 84px); height: clamp(36px, calc(38dvh / ${rows}), 84px);`}
						/>
					</span>
				{:else}
					<span
						class="absolute inset-0 flex items-center justify-center leading-none font-black text-white drop-shadow-[0_3px_0_rgba(15,23,42,0.95)] [text-shadow:0_3px_8px_rgba(0,0,0,0.95)]"
						style={`font-size: clamp(32px, calc(44dvh / ${rows}), 96px);`}
					>
						{tile.label}
					</span>
				{/if}
			</button>
		{/each}
	</div>
</div>
