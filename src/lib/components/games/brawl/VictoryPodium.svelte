<script lang="ts">
	import type { PodiumStanding } from '$convex/shared/games/types';
	import { BRAWL_ASSETS } from '$lib/games/brawl-assets';
	import MascotAvatar from '$lib/components/games/MascotAvatar.svelte';
	import { RotateCcw, ArrowLeft } from '@lucide/svelte';

	let {
		standings,
		onPlayAgain,
		onBackToHub
	}: {
		standings: PodiumStanding[];
		onPlayAgain: () => void;
		onBackToHub: () => void;
	} = $props();

	const topThree = $derived(standings.slice(0, 3));
	const others = $derived(standings.slice(3));

	const RANK_STYLE: Record<number, string> = {
		1: 'border-amber-300 bg-gradient-to-b from-amber-400/35 to-amber-900/50 ring-4 ring-amber-300/65',
		2: 'border-slate-300 bg-gradient-to-b from-slate-300/30 to-slate-800/70',
		3: 'border-orange-400 bg-gradient-to-b from-orange-400/30 to-orange-950/60'
	};
</script>

<div
	data-testid="brawl.podium"
	class="flex h-full min-h-0 w-full flex-col items-center justify-between gap-[clamp(10px,1.8dvh,24px)] px-[clamp(16px,2.6vw,48px)] py-[clamp(12px,2dvh,28px)] text-center"
>
	<div class="flex shrink-0 flex-col items-center gap-[clamp(4px,0.8dvh,10px)]">
		<div class="flex items-center gap-[clamp(12px,1.8vw,28px)]">
			<img
				src={BRAWL_ASSETS.brand.wordmark}
				alt=""
				aria-hidden="true"
				class="h-[clamp(30px,5dvh,62px)] object-contain drop-shadow"
			/>
			<img
				src={BRAWL_ASSETS.sprites.trophy}
				alt=""
				aria-hidden="true"
				class="size-[clamp(56px,10dvh,120px)] animate-bounce object-contain drop-shadow-xl"
			/>
		</div>
		<h2
			class="text-[clamp(34px,5.8dvh,72px)] leading-none font-black tracking-tight text-white drop-shadow-[0_4px_8px_rgba(0,0,0,0.9)]"
		>
			VICTORY PODIUM!
		</h2>
	</div>

	<div class="grid min-h-0 w-full flex-1 grid-cols-3 gap-[clamp(14px,2vw,36px)]">
		{#each topThree as entry (entry.team.id)}
			<div
				class="flex h-full min-h-0 flex-col items-center justify-center gap-[clamp(8px,1.6dvh,22px)] overflow-hidden rounded-3xl border-4 p-[clamp(14px,2.4vmin,36px)] shadow-xl backdrop-blur-md {RANK_STYLE[
					entry.rank
				] ?? 'border-slate-600 bg-slate-800/60'}"
			>
				<span
					class="rounded-full bg-slate-950 px-4 py-1 text-[clamp(18px,2.6dvh,34px)] leading-none font-black text-amber-300"
				>
					#{entry.rank}
				</span>
				<MascotAvatar mascotId={entry.team.mascotId} class="size-[clamp(76px,16dvh,180px)]" />
				<div
					class="max-w-full truncate text-[clamp(24px,3.6dvh,46px)] leading-tight font-black text-white"
				>
					{entry.team.name}
				</div>
				<div
					class="font-mono text-[clamp(32px,5.2dvh,68px)] leading-none font-black text-amber-300"
				>
					{entry.team.score} pts
				</div>
			</div>
		{/each}
	</div>

	{#if others.length > 0}
		<div
			class="mx-auto grid w-full shrink-0 gap-3 {others.length === 1
				? 'max-w-xl grid-cols-1'
				: others.length === 2
					? 'max-w-5xl grid-cols-2'
					: 'grid-cols-2 sm:grid-cols-3'}"
		>
			{#each others as entry (entry.team.id)}
				<div
					class="flex min-w-0 items-center justify-between gap-3 rounded-2xl border-2 border-slate-700 bg-slate-900/90 px-5 py-2.5 text-[clamp(22px,3dvh,34px)] text-white shadow backdrop-blur-sm"
				>
					<div class="flex min-w-0 items-center gap-2.5">
						<span class="shrink-0 font-mono font-bold text-slate-300">#{entry.rank}</span>
						<MascotAvatar
							mascotId={entry.team.mascotId}
							class="size-[clamp(36px,4.8dvh,52px)] shrink-0"
						/>
						<span class="truncate font-bold">{entry.team.name}</span>
					</div>
					<span class="shrink-0 font-mono font-black text-amber-300">{entry.team.score}</span>
				</div>
			{/each}
		</div>
	{/if}

	<div class="flex shrink-0 flex-wrap justify-center gap-[clamp(12px,1.8vw,28px)]">
		<button
			type="button"
			data-testid="brawl.play-again"
			onclick={onPlayAgain}
			class="flex cursor-pointer items-center gap-2.5 rounded-2xl border-4 border-slate-950 bg-emerald-500 px-[clamp(24px,3vw,48px)] py-[clamp(10px,1.4dvh,18px)] text-[clamp(20px,2.8dvh,34px)] font-black text-white shadow-[0_5px_0_#0f172a] hover:bg-emerald-400"
		>
			<RotateCcw class="size-[clamp(20px,2.8dvh,32px)]" />
			<span>Play Again (Reshuffled)</span>
		</button>
		<button
			type="button"
			onclick={onBackToHub}
			class="flex cursor-pointer items-center gap-2.5 rounded-2xl border-4 border-slate-950 bg-slate-100 px-[clamp(24px,3vw,48px)] py-[clamp(10px,1.4dvh,18px)] text-[clamp(20px,2.8dvh,34px)] font-black text-slate-950 shadow-[0_5px_0_#0f172a] hover:bg-white"
		>
			<ArrowLeft class="size-[clamp(20px,2.8dvh,32px)]" />
			<span>Back to Games</span>
		</button>
	</div>
</div>
