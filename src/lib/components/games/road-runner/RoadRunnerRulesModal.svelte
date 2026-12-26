<script lang="ts">
	import { X } from '@lucide/svelte';
	import { ROAD_RUNNER_ASSETS } from '$lib/games/road-runner-assets';

	let { onClose }: { onClose: () => void } = $props();

	type RuleCard = {
		title: string;
		body: string;
		images: Array<{ src: string; alt: string }>;
	};

	const RULE_CARDS: RuleCard[] = [
		{
			title: 'Ask & Roll',
			body: 'Answer a question correctly, then roll the dice. Move Road Runner up to the rolled number of stops along the canyon road.',
			images: [
				{ src: ROAD_RUNNER_ASSETS.characters.roadrunnerRunA, alt: 'Road Runner' },
				{ src: ROAD_RUNNER_ASSETS.dice.green[5], alt: 'Green die' }
			]
		},
		{
			title: 'Collect Canyon Loot',
			body: 'Land on a stop with an item to collect it. Tacos, burritos, and cans add points. A geyser crate bursts for bonus points.',
			images: [
				{ src: ROAD_RUNNER_ASSETS.items.taco, alt: 'Taco' },
				{ src: ROAD_RUNNER_ASSETS.items.crate, alt: 'Crate' },
				{ src: ROAD_RUNNER_ASSETS.fx.geyser, alt: 'Geyser' }
			]
		},
		{
			title: 'Taco Time!',
			body: 'Land on the golden Taco Time marker and pick one of 3 mystery tacos. Some are worth big points, and one costs points.',
			images: [{ src: ROAD_RUNNER_ASSETS.fx.tacoTime, alt: 'Taco Time' }]
		},
		{
			title: 'Watch for Traps',
			body: 'Anvils and grenades send Road Runner back to the starting line and cost points. If too many traps are triggered, Wile E. Coyote wins!',
			images: [
				{ src: ROAD_RUNNER_ASSETS.fx.anvil, alt: 'Anvil trap' },
				{ src: ROAD_RUNNER_ASSETS.fx.grenade, alt: 'Grenade trap' },
				{ src: ROAD_RUNNER_ASSETS.characters.coyoteWin, alt: 'Wile E. Coyote' }
			]
		}
	];
</script>

<svelte:window
	onkeydown={(event) => {
		if (event.key === 'Escape') {
			event.preventDefault();
			onClose();
		}
	}}
/>

<div
	data-testid="road-runner.rules-modal"
	class="fixed inset-0 z-50 flex items-center justify-center p-[clamp(12px,2vw,32px)]"
>
	<button
		type="button"
		data-testid="road-runner.rules-backdrop"
		aria-label="Close rules backdrop"
		onclick={onClose}
		class="absolute inset-0 cursor-pointer bg-stone-950/82 backdrop-blur-xs"
	></button>

	<div
		role="dialog"
		aria-modal="true"
		aria-labelledby="road-runner-rules-title"
		class="relative z-10 flex max-h-[90dvh] w-full max-w-4xl flex-col gap-[clamp(12px,2dvh,22px)] overflow-y-auto rounded-3xl border-4 border-amber-500/60 bg-stone-900/96 p-[clamp(16px,2.4vw,32px)] text-white shadow-2xl"
	>
		<div class="flex shrink-0 items-center justify-between gap-4">
			<div class="flex min-w-0 items-center gap-3">
				<img
					src={ROAD_RUNNER_ASSETS.characters.roadrunnerHead}
					alt=""
					aria-hidden="true"
					class="h-[clamp(40px,6dvh,64px)] w-auto object-contain drop-shadow select-none"
					draggable="false"
				/>
				<h2
					id="road-runner-rules-title"
					class="text-[clamp(22px,3.4dvh,38px)] leading-none font-black tracking-tight text-amber-300"
				>
					How to Play Road Runner
				</h2>
			</div>
			<button
				type="button"
				data-testid="road-runner.rules-close"
				aria-label="Close rules"
				onclick={onClose}
				class="flex size-[clamp(36px,4.6dvh,46px)] shrink-0 cursor-pointer items-center justify-center rounded-xl bg-stone-800 text-amber-100 transition hover:bg-stone-700"
			>
				<X class="size-[clamp(18px,2.2dvh,24px)]" />
			</button>
		</div>

		<div class="grid gap-[clamp(10px,1.6vw,20px)] sm:grid-cols-2">
			{#each RULE_CARDS as card (card.title)}
				<section
					class="flex flex-col gap-2 rounded-2xl border-2 border-amber-500/35 bg-stone-950/70 p-[clamp(12px,1.6vw,20px)]"
				>
					<div class="flex min-h-[clamp(44px,7dvh,72px)] items-center gap-2">
						{#each card.images as image (image.src)}
							<img
								src={image.src}
								alt={image.alt}
								class="h-[clamp(36px,6dvh,60px)] w-auto max-w-[28%] object-contain drop-shadow select-none"
								draggable="false"
							/>
						{/each}
					</div>
					<h3 class="text-[clamp(17px,2.2dvh,24px)] leading-tight font-black text-amber-200">
						{card.title}
					</h3>
					<p class="text-[clamp(13px,1.7dvh,17px)] leading-snug font-medium text-stone-200">
						{card.body}
					</p>
				</section>
			{/each}
		</div>
	</div>
</div>
