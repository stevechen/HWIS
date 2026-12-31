<script lang="ts">
	import type { SoccerShotState } from '$convex/shared/games/types';
	import { BRAWL_ASSETS } from '$lib/games/brawl-assets';

	let {
		miniGame,
		onKick
	}: {
		miniGame: SoccerShotState;
		onKick: (directionIndex: number) => void;
	} = $props();

	const DIRECTIONS = ['Left', 'Center', 'Right'] as const;
	const revealed = $derived(miniGame.chosenIndex !== undefined);
</script>

<div
	data-testid="minigame.soccer-shot"
	class="flex size-full min-h-0 flex-1 flex-col items-center gap-[clamp(8px,1.5dvh,20px)] text-center"
>
	<div class="shrink-0">
		<h2
			class="text-[clamp(32px,5dvh,64px)] leading-none font-black text-lime-300 drop-shadow-[0_4px_8px_rgba(0,0,0,0.9)]"
		>
			SOCCER SHOT
		</h2>
		<p
			class="mt-1 text-[clamp(22px,3.1dvh,36px)] font-bold text-slate-100 drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)]"
		>
			{#if revealed}
				{miniGame.scored ? 'GOAL! Beat the goalie!' : 'SAVED by the goalie!'}
			{:else}
				Pick Left, Center, or Right to shoot past the keeper!
			{/if}
		</p>
	</div>

	<div
		class="grid min-h-0 w-full flex-1 grid-cols-3 gap-[clamp(14px,2vw,36px)] rounded-3xl border-4 border-white/85 bg-emerald-950/65 p-[clamp(14px,2vw,32px)] shadow-2xl backdrop-blur-xs"
	>
		{#each DIRECTIONS as label, idx (label)}
			{const isChosen = $derived(miniGame.chosenIndex === idx)}
			{const isKeeper = $derived(revealed && miniGame.goalieDive === idx)}
			<button
				type="button"
				disabled={revealed}
				data-testid={`soccer-dir-${idx}`}
				onclick={() => onKick(idx)}
				class="flex size-full min-h-0 min-w-0 flex-col items-center justify-center gap-[clamp(10px,1.8dvh,24px)] overflow-hidden rounded-2xl border-4 border-slate-950 p-[clamp(14px,2vmin,28px)] font-black transition-all {revealed
					? isChosen
						? miniGame.scored
							? 'bg-lime-400/95 text-slate-950 shadow-xl ring-4 ring-lime-200'
							: 'bg-rose-600/95 text-white shadow-xl ring-4 ring-rose-300'
						: isKeeper
							? 'bg-amber-400/90 text-slate-950'
							: 'bg-emerald-950/88 text-emerald-50'
					: 'cursor-pointer bg-emerald-700/75 text-white shadow-[0_6px_0_#0f172a] hover:-translate-y-1 hover:bg-emerald-600/85'}"
			>
				{#if isChosen && miniGame.scored}
					<img
						src={BRAWL_ASSETS.sprites.trophy}
						alt=""
						aria-hidden="true"
						class="size-[clamp(96px,24dvh,260px)] object-contain drop-shadow-lg"
					/>
					<span class="text-[clamp(26px,4.2dvh,56px)] leading-none">{label}</span>
				{:else if isKeeper}
					<img
						src={isChosen ? BRAWL_ASSETS.sprites.cryPin : BRAWL_ASSETS.sprites.soccerBall}
						alt=""
						aria-hidden="true"
						class="size-[clamp(96px,24dvh,260px)] object-contain drop-shadow-lg"
					/>
					<span class="text-[clamp(24px,3.6dvh,48px)] leading-none uppercase">Keeper</span>
				{:else}
					<img
						src={BRAWL_ASSETS.sprites.soccerBall}
						alt=""
						aria-hidden="true"
						class="size-[clamp(96px,24dvh,260px)] object-contain drop-shadow-lg {revealed &&
						!isChosen &&
						!isKeeper
							? 'opacity-55'
							: ''}"
					/>
					<span class="text-[clamp(26px,4.2dvh,56px)] leading-none">{label}</span>
				{/if}
				{#if isChosen}
					<span
						class="rounded-xl bg-slate-950/90 px-4 py-1 text-[clamp(20px,2.6dvh,32px)] text-amber-300 uppercase"
					>
						{miniGame.scored ? 'Goal +100' : 'Saved 0'}
					</span>
				{/if}
			</button>
		{/each}
	</div>
</div>
