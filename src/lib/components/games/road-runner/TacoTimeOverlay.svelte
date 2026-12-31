<script lang="ts">
	import { ROAD_RUNNER_ASSETS } from '$lib/games/road-runner-assets';
	import { playRoadRunnerSfx, stopRoadRunnerSfx } from '$lib/games/audio';

	let {
		options,
		onPickTaco
	}: {
		options: readonly number[];
		onPickTaco: (optionIndex: number) => void;
	} = $props();

	let picked = $state<number | null>(null);
	const optionIndices = $derived(options.map((_, index) => index));

	$effect(() => {
		playRoadRunnerSfx('mexicanBgm', { loop: true });
		return () => {
			stopRoadRunnerSfx('mexicanBgm');
		};
	});

	function pickTaco(index: number) {
		if (picked !== null) return;
		picked = index;
		stopRoadRunnerSfx('mexicanBgm');
		const value = options[index] ?? 0;
		playRoadRunnerSfx(value > 0 ? 'tacoBell' : 'ohNo');
		onPickTaco(index);
	}
</script>

<div
	data-testid="road-runner.taco-time"
	role="dialog"
	aria-modal="true"
	aria-label="Taco Time"
	class="absolute inset-0 z-40 flex flex-col items-center justify-center gap-[clamp(8px,1.8dvh,22px)] bg-stone-950/82 p-4 text-center backdrop-blur-xs"
>
	<img
		src={ROAD_RUNNER_ASSETS.fx.tacoTime}
		alt=""
		aria-hidden="true"
		class="h-[clamp(70px,14dvh,150px)] w-auto animate-bounce object-contain drop-shadow-[0_0_24px_rgba(250,204,21,0.8)] select-none"
		draggable="false"
	/>
	<h2
		class="text-[clamp(28px,5dvh,60px)] leading-none font-black tracking-tight text-amber-300 drop-shadow-[0_4px_8px_rgba(0,0,0,0.8)]"
	>
		TACO TIME!
	</h2>
	<p class="text-[clamp(16px,2.4dvh,28px)] font-bold text-amber-100">Pick 1 of 3 mystery tacos!</p>
	<div class="flex flex-wrap items-center justify-center gap-[clamp(12px,2vw,32px)]">
		{#each optionIndices as index (index)}
			<button
				type="button"
				data-testid={`road-runner.taco-option-${index}`}
				aria-label={`Pick mystery taco ${index + 1}`}
				disabled={picked !== null}
				onclick={() => pickTaco(index)}
				class="group relative flex size-[clamp(96px,16dvh,176px)] cursor-pointer flex-col items-center justify-center rounded-3xl border-4 border-amber-400/90 bg-gradient-to-b from-amber-400/25 to-orange-900/60 shadow-[0_0_28px_rgba(250,204,21,0.5)] transition hover:-translate-y-1 hover:scale-105 hover:border-amber-200 hover:from-amber-300/40 disabled:cursor-not-allowed disabled:opacity-60"
			>
				<span
					class="absolute -top-3 -right-3 flex size-9 items-center justify-center rounded-full border-2 border-stone-950 bg-amber-400 text-lg font-black text-stone-950 shadow"
				>
					{index + 1}
				</span>
				<img
					src={ROAD_RUNNER_ASSETS.items.taco}
					alt=""
					aria-hidden="true"
					class="size-[72%] object-contain drop-shadow-lg transition select-none group-hover:rotate-6"
					draggable="false"
				/>
			</button>
		{/each}
	</div>
</div>
