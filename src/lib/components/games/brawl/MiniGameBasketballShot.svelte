<script lang="ts">
	import type { BasketballShotState } from '$convex/shared/games/types';
	import { BRAWL_ASSETS } from '$lib/games/brawl-assets';

	let {
		miniGame,
		onShoot
	}: {
		miniGame: BasketballShotState;
		onShoot: (shotIndex: number) => void;
	} = $props();

	const revealed = $derived(miniGame.pickedIndex !== undefined);
</script>

<div
	data-testid="minigame.basketball-shot"
	class="flex size-full min-h-0 flex-1 flex-col items-center gap-[clamp(8px,1.5dvh,20px)] text-center"
>
	<div class="shrink-0">
		<h2
			class="text-[clamp(32px,5dvh,64px)] leading-none font-black text-orange-300 drop-shadow-[0_4px_8px_rgba(0,0,0,0.9)]"
		>
			BASKETBALL SHOT
		</h2>
		<p
			class="mt-1 text-[clamp(22px,3.1dvh,36px)] font-bold text-slate-100 drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)]"
		>
			{revealed ? 'Shot taken!' : 'Pick 1 of 3 shots — two are swishes (+100 pts)!'}
		</p>
	</div>

	<div class="grid min-h-0 w-full flex-1 grid-cols-3 gap-[clamp(14px,2vw,36px)]">
		{#each miniGame.shots as shot, idx (idx)}
			{const isPicked = $derived(miniGame.pickedIndex === idx)}
			<button
				type="button"
				disabled={revealed}
				data-testid={`basketball-shot-${idx}`}
				onclick={() => onShoot(idx)}
				class="flex size-full min-h-0 min-w-0 flex-col items-center justify-center gap-[clamp(10px,1.8dvh,24px)] overflow-hidden rounded-3xl border-4 border-slate-950 p-[clamp(14px,2vmin,32px)] font-black transition-all {revealed
					? isPicked
						? shot.made
							? 'bg-orange-400/95 text-slate-950 shadow-2xl ring-4 ring-amber-200'
							: 'bg-rose-600/95 text-white shadow-xl ring-4 ring-rose-300'
						: 'bg-slate-950/88 text-slate-100 backdrop-blur-xs'
					: 'cursor-pointer bg-slate-900/65 text-white shadow-[0_8px_0_#0f172a] backdrop-blur-xs hover:-translate-y-1 hover:bg-slate-800/75 hover:brightness-110'}"
			>
				{#if revealed}
					<img
						src={shot.made ? BRAWL_ASSETS.sprites.trophy : BRAWL_ASSETS.sprites.crySpike}
						alt=""
						aria-hidden="true"
						class="size-[clamp(110px,26dvh,290px)] object-contain drop-shadow-lg {!isPicked
							? 'opacity-55'
							: ''}"
					/>
					<span class="text-[clamp(24px,3.6dvh,48px)] leading-tight font-black">
						{shot.made ? 'SWISH +100' : 'Rim Out 0'}
					</span>
				{:else}
					<img
						src={BRAWL_ASSETS.sprites.basketball}
						alt=""
						aria-hidden="true"
						class="size-[clamp(110px,26dvh,290px)] object-contain drop-shadow-lg"
					/>
					<span
						class="rounded-full bg-slate-950/85 px-6 py-1.5 text-[clamp(22px,3.2dvh,42px)] font-black text-orange-300"
					>
						Shot {idx + 1}
					</span>
				{/if}
			</button>
		{/each}
	</div>
</div>
