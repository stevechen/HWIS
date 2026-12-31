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
	const ROW_1 = [0, 1, 2, 3] as const;
	const ROW_2 = [4, 5, 6] as const;
</script>

{#snippet stoneButton(idx: number)}
	{const isPicked = $derived(miniGame.pickedIndices.includes(idx))}
	{const isTrap = $derived(miniGame.trapIndices.includes(idx))}
	{const revealTrap = $derived(finished && isTrap)}
	<button
		type="button"
		disabled={isPicked || finished}
		data-testid={`stepping-stone-${idx}`}
		onclick={() => onStep(idx)}
		class="relative flex aspect-square h-full max-h-[min(28dvh,22vw)] max-w-full flex-col items-center justify-center overflow-hidden rounded-full border-4 font-black transition-all {isPicked
			? isTrap
				? 'border-rose-400 bg-rose-900/75 text-white shadow-xl'
				: 'border-emerald-400 bg-emerald-950/75 text-white shadow-xl'
			: revealTrap
				? 'border-rose-600/80 bg-rose-950/85 text-rose-100'
				: finished
					? 'border-slate-700 bg-slate-950/80 text-slate-200'
					: 'cursor-pointer border-slate-950 bg-slate-900/55 text-white shadow-[0_6px_0_#0f172a] hover:-translate-y-1 hover:bg-slate-800/70'}"
	>
		<img
			src={BRAWL_ASSETS.stones[idx % BRAWL_ASSETS.stones.length]}
			alt=""
			aria-hidden="true"
			class="size-[82%] object-contain drop-shadow-lg {revealTrap || (isPicked && !isTrap)
				? 'opacity-50'
				: ''}"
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
			<span class="absolute flex flex-col items-center gap-1">
				<span
					class="text-[clamp(20px,2.8dvh,34px)] leading-none font-black text-rose-100 drop-shadow"
				>
					#{idx + 1}
				</span>
				<span
					class="rounded-xl border-2 border-slate-950 bg-rose-500 px-3.5 py-1 text-[clamp(20px,2.8dvh,32px)] leading-none font-black text-white uppercase shadow-lg"
				>
					Trap
				</span>
			</span>
		{:else if isPicked && !isTrap}
			<span class="absolute flex flex-col items-center gap-1">
				<span
					class="text-[clamp(20px,2.8dvh,34px)] leading-none font-black text-emerald-100 drop-shadow"
				>
					#{idx + 1}
				</span>
				<span
					class="flex items-center gap-1 rounded-xl border-2 border-slate-950 bg-emerald-400 px-3.5 py-1 text-[clamp(20px,2.8dvh,32px)] leading-none font-black text-slate-950 uppercase shadow-lg"
				>
					<ShieldCheck class="size-[clamp(18px,2.4dvh,28px)]" />
					<span>Safe</span>
				</span>
			</span>
		{:else}
			<span
				class="absolute text-[clamp(32px,5.2dvh,72px)] leading-none font-black text-white drop-shadow-[0_3px_0_rgba(15,23,42,0.95)] [text-shadow:0_3px_8px_rgba(0,0,0,0.95)]"
			>
				{idx + 1}
			</span>
		{/if}
	</button>
{/snippet}

<div
	data-testid="minigame.stepping-stones"
	class="flex size-full min-h-0 flex-1 flex-col items-center gap-[clamp(8px,1.5dvh,20px)] text-center"
>
	<div class="shrink-0">
		<h2
			class="text-[clamp(32px,5dvh,64px)] leading-none font-black text-sky-300 drop-shadow-[0_4px_8px_rgba(0,0,0,0.9)]"
		>
			STEPPING STONES
		</h2>
		<p
			class="mt-1 text-[clamp(22px,3.1dvh,36px)] font-bold text-slate-100 drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)]"
		>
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
		class="flex min-h-0 w-full flex-1 flex-col gap-[clamp(10px,1.6dvh,24px)] rounded-3xl border-4 border-sky-900 bg-slate-950/60 p-[clamp(12px,2vw,28px)] shadow-2xl backdrop-blur-xs"
	>
		<div class="grid min-h-0 flex-1 grid-cols-4 place-items-center gap-[clamp(10px,1.8vw,28px)]">
			{#each ROW_1 as idx (idx)}
				{@render stoneButton(idx)}
			{/each}
		</div>
		<div
			class="grid min-h-0 flex-1 grid-cols-3 place-items-center gap-[clamp(10px,1.8vw,28px)] px-[10%]"
		>
			{#each ROW_2 as idx (idx)}
				{@render stoneButton(idx)}
			{/each}
		</div>
	</div>
</div>
