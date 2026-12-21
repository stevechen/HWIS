<script lang="ts">
	import type { MysteryBoxesState } from '$convex/shared/games/types';
	import { BRAWL_ASSETS, getRewardSpriteUrl } from '$lib/games/brawl-assets';

	let {
		miniGame,
		onPickBox
	}: {
		miniGame: MysteryBoxesState;
		onPickBox: (boxIndex: number) => void;
	} = $props();

	const revealed = $derived(miniGame.pickedIndex !== undefined);
</script>

<div data-testid="minigame.mystery-boxes" class="space-y-6 text-center">
	<div>
		<h2
			class="text-3xl font-black text-amber-300 drop-shadow-[0_3px_6px_rgba(0,0,0,0.85)] sm:text-4xl"
		>
			MYSTERY BOXES
		</h2>
		<p class="mt-1 font-semibold text-slate-200 drop-shadow">
			{revealed ? 'Box opened!' : 'Pick 1 of the 3 mystery boxes!'}
		</p>
	</div>

	<div class="mx-auto grid max-w-3xl grid-cols-3 gap-4 sm:gap-6">
		{#each miniGame.boxes as box, idx (idx)}
			{@const isPicked = miniGame.pickedIndex === idx}
			{@const isDanger = box.kind === 'lose_all' || (box.kind === 'points' && box.delta < 0)}
			<button
				type="button"
				disabled={revealed}
				data-testid={`mystery-box-${idx}`}
				onclick={() => onPickBox(idx)}
				class="relative flex aspect-square flex-col items-center justify-center gap-2 overflow-hidden rounded-3xl border-4 border-slate-950 p-3 font-black transition-all duration-300 {revealed
					? isPicked
						? 'scale-105 bg-gradient-to-br from-amber-300/95 to-orange-500/95 text-slate-950 shadow-2xl shadow-amber-400/30'
						: 'bg-slate-900/75 text-slate-300 opacity-60 backdrop-blur-xs'
					: 'cursor-pointer bg-slate-900/65 text-white shadow-[0_8px_0_#0f172a] backdrop-blur-xs hover:-translate-y-1 hover:bg-slate-800/75 hover:brightness-110'}"
			>
				{#if revealed}
					{#if isPicked && isDanger}
						<img
							src={BRAWL_ASSETS.sprites.explosionGreen}
							alt=""
							aria-hidden="true"
							class="pointer-events-none absolute inset-0 size-full scale-110 object-contain opacity-65"
						/>
					{/if}
					<img
						src={getRewardSpriteUrl(box)}
						alt=""
						aria-hidden="true"
						class="relative z-10 size-20 object-contain drop-shadow-lg sm:size-24"
					/>
					<span class="relative z-10 text-base leading-tight sm:text-xl">{box.label}</span>
					{#if isPicked}
						<span
							class="relative z-10 rounded bg-slate-950/85 px-2 py-0.5 text-[10px] text-amber-300 uppercase"
						>
							Picked
						</span>
					{/if}
				{:else}
					<img
						src={idx === 1 ? BRAWL_ASSETS.sprites.safeLocked : BRAWL_ASSETS.sprites.safeClosed}
						alt=""
						aria-hidden="true"
						class="size-24 object-contain drop-shadow-lg sm:size-32"
					/>
					<span
						class="rounded-full bg-slate-950/80 px-3 py-0.5 text-sm font-black text-amber-300 sm:text-base"
					>
						Box {idx + 1}
					</span>
				{/if}
			</button>
		{/each}
	</div>
</div>
