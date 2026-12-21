<script lang="ts">
	import type { SteppingStonesState } from '$convex/shared/games/types';
	import { BRAWL_ASSETS } from '$lib/games/brawl-assets';
	import { ShieldCheck } from '@lucide/svelte';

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
		<h2
			class="text-3xl font-black text-sky-300 drop-shadow-[0_3px_6px_rgba(0,0,0,0.85)] sm:text-4xl"
		>
			STEPPING STONES
		</h2>
		<p class="mt-1 font-semibold text-slate-200 drop-shadow">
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
		class="mx-auto flex max-w-4xl flex-wrap justify-center gap-3 rounded-3xl border-4 border-sky-900 bg-slate-950/60 p-6 shadow-2xl backdrop-blur-xs"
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
				class="relative flex size-24 flex-col items-center justify-center overflow-hidden rounded-full border-4 font-black transition-all sm:size-28 {isPicked
					? isTrap
						? 'border-rose-400 bg-rose-900/75 text-white shadow-xl'
						: 'border-emerald-400 bg-emerald-900/65 text-white shadow-xl'
					: revealTrap
						? 'border-rose-600/80 bg-rose-950/75 text-rose-200 opacity-85'
						: finished
							? 'border-slate-700 bg-slate-900/60 text-slate-400 opacity-50'
							: 'cursor-pointer border-slate-950 bg-slate-900/55 text-white shadow-[0_6px_0_#0f172a] hover:-translate-y-1 hover:bg-slate-800/70'}"
			>
				<img
					src={BRAWL_ASSETS.stones[idx % BRAWL_ASSETS.stones.length]}
					alt=""
					aria-hidden="true"
					class="size-20 object-contain drop-shadow-lg sm:size-24 {revealTrap ? 'opacity-50' : ''}"
				/>
				{#if revealTrap}
					<img
						src={BRAWL_ASSETS.sprites.burntMark}
						alt=""
						aria-hidden="true"
						class="pointer-events-none absolute inset-0 size-full object-contain opacity-85"
					/>
					{#if isPicked}
						<img
							src={BRAWL_ASSETS.sprites.explosionFire}
							alt=""
							aria-hidden="true"
							class="pointer-events-none absolute inset-0 size-full scale-110 object-contain opacity-90"
						/>
					{/if}
					<span
						class="absolute rounded bg-rose-600/95 px-2 py-0.5 text-[10px] font-black text-white uppercase shadow"
					>
						Trap
					</span>
				{:else if isPicked && !isTrap}
					<span
						class="absolute flex flex-col items-center gap-0.5 rounded-xl bg-emerald-600/90 px-2 py-1 text-white shadow"
					>
						<ShieldCheck class="size-5" />
						<span class="text-[10px] uppercase">Safe</span>
					</span>
				{:else}
					<span
						class="absolute text-2xl font-black text-white drop-shadow-[0_2px_0_rgba(15,23,42,0.95)] [text-shadow:0_2px_5px_rgba(0,0,0,0.9)]"
					>
						{idx + 1}
					</span>
				{/if}
			</button>
		{/each}
	</div>
</div>
