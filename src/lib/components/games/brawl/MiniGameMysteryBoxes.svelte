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

<div
	data-testid="minigame.mystery-boxes"
	class="flex size-full min-h-0 flex-1 flex-col items-center gap-[clamp(8px,1.5dvh,20px)] text-center"
>
	<div class="shrink-0">
		<h2
			class="text-[clamp(32px,5dvh,64px)] leading-none font-black text-amber-300 drop-shadow-[0_4px_8px_rgba(0,0,0,0.9)]"
		>
			MYSTERY BOXES
		</h2>
		<p
			class="mt-1 text-[clamp(22px,3.1dvh,36px)] font-bold text-slate-100 drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)]"
		>
			{revealed ? 'Box opened!' : 'Pick 1 of the 3 mystery boxes!'}
		</p>
	</div>

	<div class="grid min-h-0 w-full flex-1 grid-cols-3 gap-[clamp(14px,2vw,36px)]">
		{#each miniGame.boxes as box, idx (idx)}
			{const isPicked = $derived(miniGame.pickedIndex === idx)}
			{const isDanger = $derived(
				box.kind === 'lose_all' || (box.kind === 'points' && box.delta < 0)
			)}
			<button
				type="button"
				disabled={revealed}
				data-testid={`mystery-box-${idx}`}
				onclick={() => onPickBox(idx)}
				class="relative flex size-full min-h-0 min-w-0 flex-col items-center justify-center gap-[clamp(10px,1.8dvh,24px)] overflow-hidden rounded-3xl border-4 border-slate-950 p-[clamp(14px,2vmin,32px)] font-black transition-all duration-300 {revealed
					? isPicked
						? 'bg-gradient-to-br from-amber-300/95 to-orange-500/95 text-slate-950 shadow-2xl ring-4 shadow-amber-400/35 ring-amber-200'
						: 'bg-slate-950/88 text-slate-100 backdrop-blur-xs'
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
						class="relative z-10 size-[clamp(96px,22dvh,250px)] object-contain drop-shadow-lg {!isPicked
							? 'opacity-55'
							: ''}"
					/>
					<span class="relative z-10 text-[clamp(24px,3.6dvh,48px)] leading-tight font-black">
						{box.label}
					</span>
					{#if isPicked}
						<span
							class="relative z-10 rounded-xl bg-slate-950/90 px-3.5 py-1 text-[clamp(18px,2.2dvh,26px)] font-black text-amber-300 uppercase"
						>
							Picked
						</span>
					{/if}
				{:else}
					<img
						src={idx === 1 ? BRAWL_ASSETS.sprites.safeLocked : BRAWL_ASSETS.sprites.safeClosed}
						alt=""
						aria-hidden="true"
						class="size-[clamp(110px,26dvh,300px)] object-contain drop-shadow-lg"
					/>
					<span
						class="rounded-full bg-slate-950/85 px-6 py-1.5 text-[clamp(22px,3.2dvh,42px)] font-black text-amber-300"
					>
						Box {idx + 1}
					</span>
				{/if}
			</button>
		{/each}
	</div>
</div>
