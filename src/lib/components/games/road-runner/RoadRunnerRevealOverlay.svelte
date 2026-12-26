<script lang="ts">
	import type { RoadRunnerPhase } from '$convex/shared/games/types';
	import { ROAD_RUNNER_ASSETS, getRoadRunnerItemSpriteUrl } from '$lib/games/road-runner-assets';
	import { playRoadRunnerSfx } from '$lib/games/audio';

	let {
		phase,
		trapLimit,
		onContinue
	}: {
		phase: Extract<RoadRunnerPhase, { kind: 'reveal' }>;
		trapLimit: number;
		onContinue: () => void;
	} = $props();

	const isTrap = $derived(
		phase.outcomeKind === 'anvil_trap' || phase.outcomeKind === 'grenade_trap'
	);
	const deltaText = $derived(`${phase.delta >= 0 ? '+' : '-'}${Math.abs(phase.delta)} pts`);
	const itemSprite = $derived(
		phase.outcomeKind === 'taco_time_result'
			? ROAD_RUNNER_ASSETS.items.taco
			: getRoadRunnerItemSpriteUrl(phase.visual ?? 'taco')
	);

	$effect(() => {
		const outcomeKind = phase.outcomeKind;
		const visual = phase.visual;
		const delta = phase.delta;
		const gameOverByTraps = phase.gameOverByTraps;

		if (outcomeKind === 'empty') {
			playRoadRunnerSfx('meepMeep');
		} else if (outcomeKind === 'points') {
			if (visual === 'taco' || visual === 'burrito') playRoadRunnerSfx('munch');
			else if (visual === 'crate') playRoadRunnerSfx('crateSpawn');
			else playRoadRunnerSfx('canBounce');
		} else if (outcomeKind === 'geyser_crate') {
			playRoadRunnerSfx('crateBreak');
			playRoadRunnerSfx('waterSpray');
		} else if (outcomeKind === 'anvil_trap') {
			playRoadRunnerSfx('falling');
			playRoadRunnerSfx('metalWobble');
			playRoadRunnerSfx('coyoteGenius');
		} else if (outcomeKind === 'grenade_trap') {
			playRoadRunnerSfx('explosion');
			playRoadRunnerSfx('coyoteGenius');
		} else if (outcomeKind === 'taco_time_result') {
			playRoadRunnerSfx(delta >= 0 ? 'tacoBell' : 'ohNo');
		}

		if (gameOverByTraps) {
			playRoadRunnerSfx('propeller');
			playRoadRunnerSfx('laugh');
			playRoadRunnerSfx('thatsAllFolks');
		}
	});
</script>

<div
	data-testid="road-runner.reveal-overlay"
	role="dialog"
	aria-modal="true"
	aria-label="Move result"
	class="absolute inset-0 z-40 flex items-center justify-center bg-stone-950/82 p-3 text-center backdrop-blur-xs"
>
	<div class="flex max-h-full w-full max-w-2xl flex-col items-center gap-[clamp(8px,1.6dvh,18px)]">
		{#if phase.gameOverByTraps}
			<div
				data-testid="road-runner.game-over"
				class="relative flex w-full items-center justify-center gap-4 overflow-hidden rounded-3xl border-4 border-rose-500 bg-rose-950/95 px-5 py-[clamp(10px,1.6dvh,20px)] shadow-[0_0_40px_rgba(244,63,94,0.6)]"
			>
				<img
					src={ROAD_RUNNER_ASSETS.characters.coyotePropeller}
					alt=""
					aria-hidden="true"
					class="animate-glide-across pointer-events-none absolute top-1/2 h-[clamp(48px,8dvh,84px)] w-auto object-contain drop-shadow-xl"
					draggable="false"
				/>
				<img
					src={ROAD_RUNNER_ASSETS.characters.gameOver}
					alt=""
					aria-hidden="true"
					class="relative z-10 h-[clamp(54px,9dvh,100px)] w-auto object-contain drop-shadow-lg select-none"
					draggable="false"
				/>
				<div class="relative z-10 flex min-w-0 flex-col items-start gap-1 text-left">
					<h3
						class="text-[clamp(22px,3.4dvh,40px)] leading-none font-black tracking-wide text-rose-100"
					>
						GAME OVER!
					</h3>
					<p class="text-[clamp(13px,1.8dvh,19px)] font-bold text-rose-200">
						Wile E. Coyote triggered all {trapLimit} traps!
					</p>
				</div>
			</div>
		{/if}

		<div
			class="flex w-full flex-col items-center gap-[clamp(10px,1.8dvh,22px)] rounded-3xl border-4 p-[clamp(16px,2.6dvh,32px)] shadow-2xl backdrop-blur-md {isTrap
				? 'border-rose-500/85 bg-rose-950/92'
				: phase.outcomeKind === 'empty'
					? 'border-amber-400/80 bg-stone-900/95'
					: 'border-emerald-400/75 bg-stone-900/95'}"
		>
			{#if phase.outcomeKind === 'empty'}
				<img
					src={ROAD_RUNNER_ASSETS.characters.roadrunnerHead}
					alt=""
					aria-hidden="true"
					class="size-[clamp(72px,14dvh,140px)] object-contain drop-shadow-lg select-none"
					draggable="false"
				/>
				<h2
					class="text-[clamp(24px,3.8dvh,44px)] leading-tight font-black text-amber-200 drop-shadow-[0_3px_6px_rgba(0,0,0,0.8)]"
				>
					Meep Meep! Clear Road (0 pts)
				</h2>
			{:else if phase.outcomeKind === 'points'}
				<img
					src={itemSprite}
					alt=""
					aria-hidden="true"
					class="size-[clamp(84px,15dvh,150px)] object-contain drop-shadow-xl select-none"
					draggable="false"
				/>
				<div
					class="rounded-2xl border-4 border-emerald-300/80 bg-emerald-500/20 px-[clamp(18px,2.6vw,40px)] py-[clamp(4px,0.8dvh,10px)] text-[clamp(34px,6dvh,72px)] leading-none font-black text-emerald-300"
				>
					{deltaText}
				</div>
			{:else if phase.outcomeKind === 'geyser_crate'}
				<div class="relative flex h-[clamp(110px,20dvh,200px)] w-full items-end justify-center">
					<img
						src={ROAD_RUNNER_ASSETS.fx.geyser}
						alt=""
						aria-hidden="true"
						class="animate-geyser-rise pointer-events-none absolute bottom-[46%] left-1/2 h-[clamp(96px,17dvh,180px)] w-auto object-contain select-none"
						draggable="false"
					/>
					<img
						src={ROAD_RUNNER_ASSETS.fx.puddle}
						alt=""
						aria-hidden="true"
						class="absolute -bottom-1 left-1/2 h-[clamp(24px,4dvh,44px)] w-auto -translate-x-1/2 object-contain opacity-90 select-none"
						draggable="false"
					/>
					<img
						src={ROAD_RUNNER_ASSETS.items.crate}
						alt=""
						aria-hidden="true"
						class="relative z-10 h-[clamp(68px,12dvh,122px)] w-auto object-contain drop-shadow-xl select-none"
						draggable="false"
					/>
				</div>
				<div
					class="rounded-2xl border-4 border-emerald-300/80 bg-emerald-500/20 px-[clamp(18px,2.6vw,40px)] py-[clamp(4px,0.8dvh,10px)] text-[clamp(32px,5.4dvh,64px)] leading-none font-black text-emerald-300"
				>
					{deltaText}
				</div>
			{:else if phase.outcomeKind === 'anvil_trap'}
				<div
					class="relative flex h-[clamp(110px,20dvh,200px)] w-full items-center justify-center gap-3"
				>
					<img
						src={ROAD_RUNNER_ASSETS.fx.comicBlast}
						alt=""
						aria-hidden="true"
						class="animate-kaboom-pop pointer-events-none absolute size-[clamp(100px,18dvh,180px)] object-contain opacity-90 select-none"
						draggable="false"
					/>
					<img
						src={ROAD_RUNNER_ASSETS.fx.anvil}
						alt=""
						aria-hidden="true"
						class="animate-anvil-drop relative z-10 h-[clamp(72px,13dvh,128px)] w-auto object-contain drop-shadow-xl select-none"
						draggable="false"
					/>
					<img
						src={ROAD_RUNNER_ASSETS.characters.coyoteWin}
						alt=""
						aria-hidden="true"
						class="relative z-10 h-[clamp(64px,11dvh,112px)] w-auto object-contain drop-shadow-lg select-none"
						draggable="false"
					/>
				</div>
				<div
					class="rounded-2xl border-4 border-rose-300/80 bg-rose-500/20 px-[clamp(18px,2.6vw,40px)] py-[clamp(4px,0.8dvh,10px)] text-[clamp(32px,5.4dvh,64px)] leading-none font-black text-rose-200"
				>
					{deltaText}
				</div>
				<p
					class="rounded-full border-2 border-amber-300/70 bg-amber-400/20 px-4 py-1 text-[clamp(14px,2dvh,22px)] font-black tracking-wide text-amber-200 uppercase"
				>
					Back to Starting Line!
				</p>
			{:else if phase.outcomeKind === 'grenade_trap'}
				<div
					class="relative flex h-[clamp(110px,20dvh,200px)] w-full items-center justify-center gap-3"
				>
					<img
						src={ROAD_RUNNER_ASSETS.fx.kaboom}
						alt=""
						aria-hidden="true"
						class="animate-kaboom-pop pointer-events-none absolute size-[clamp(110px,19dvh,190px)] object-contain opacity-90 select-none"
						draggable="false"
					/>
					<img
						src={ROAD_RUNNER_ASSETS.characters.coyoteGrenade}
						alt=""
						aria-hidden="true"
						class="relative z-10 h-[clamp(66px,12dvh,118px)] w-auto object-contain drop-shadow-lg select-none"
						draggable="false"
					/>
					<img
						src={ROAD_RUNNER_ASSETS.fx.grenade}
						alt=""
						aria-hidden="true"
						class="relative z-10 h-[clamp(52px,9dvh,96px)] w-auto animate-bounce object-contain drop-shadow-xl select-none"
						draggable="false"
					/>
				</div>
				<div
					class="rounded-2xl border-4 border-rose-300/80 bg-rose-500/20 px-[clamp(18px,2.6vw,40px)] py-[clamp(4px,0.8dvh,10px)] text-[clamp(32px,5.4dvh,64px)] leading-none font-black text-rose-200"
				>
					{deltaText}
				</div>
				<p
					class="rounded-full border-2 border-amber-300/70 bg-amber-400/20 px-4 py-1 text-[clamp(14px,2dvh,22px)] font-black tracking-wide text-amber-200 uppercase"
				>
					Back to Starting Line!
				</p>
			{:else}
				<div class="relative flex items-center justify-center">
					<img
						src={itemSprite}
						alt=""
						aria-hidden="true"
						class="size-[clamp(84px,15dvh,150px)] object-contain drop-shadow-xl select-none"
						draggable="false"
					/>
				</div>
				<div
					class="rounded-2xl border-4 px-[clamp(18px,2.6vw,40px)] py-[clamp(4px,0.8dvh,10px)] text-[clamp(32px,5.4dvh,64px)] leading-none font-black {phase.delta >=
					0
						? 'border-emerald-300/80 bg-emerald-500/20 text-emerald-300'
						: 'border-rose-300/80 bg-rose-500/20 text-rose-200'}"
				>
					{deltaText}
				</div>
			{/if}

			{#if phase.label && phase.outcomeKind !== 'empty'}
				<p class="text-[clamp(14px,1.9dvh,20px)] font-bold text-stone-200">{phase.label}</p>
			{/if}
		</div>

		{#if phase.gameOverByTraps}
			<button
				type="button"
				data-testid="road-runner.continue"
				onclick={onContinue}
				class="cursor-pointer rounded-2xl border-4 border-stone-950 bg-amber-400 px-[clamp(24px,3vw,52px)] py-[clamp(8px,1.2dvh,16px)] text-[clamp(20px,2.8dvh,36px)] font-black text-stone-950 shadow-[0_5px_0_#0f172a] hover:bg-amber-300"
			>
				View Victory Podium
			</button>
		{:else}
			<button
				type="button"
				data-testid="road-runner.continue"
				onclick={onContinue}
				class="cursor-pointer rounded-2xl border-4 border-stone-950 bg-emerald-500 px-[clamp(24px,3vw,52px)] py-[clamp(8px,1.2dvh,16px)] text-[clamp(20px,2.8dvh,36px)] font-black text-white shadow-[0_5px_0_#0f172a] hover:bg-emerald-400"
			>
				Next Turn
			</button>
		{/if}
	</div>
</div>

<style>
	@keyframes anvil-drop {
		0% {
			transform: translateY(-240%) rotate(-14deg);
			opacity: 0;
		}
		65% {
			transform: translateY(0) rotate(0deg);
			opacity: 1;
		}
		80% {
			transform: translateY(-12%) rotate(4deg);
		}
		100% {
			transform: translateY(0) rotate(0deg);
		}
	}
	.animate-anvil-drop {
		animation: anvil-drop 0.75s cubic-bezier(0.22, 1, 0.36, 1) both;
	}

	@keyframes geyser-rise {
		0% {
			transform: translate(-50%, 35%) scale(0.4);
			opacity: 0;
		}
		55% {
			transform: translate(-50%, -18%) scale(1.05);
			opacity: 1;
		}
		100% {
			transform: translate(-50%, 0) scale(1);
			opacity: 0.95;
		}
	}
	.animate-geyser-rise {
		animation: geyser-rise 0.9s ease-out both;
	}

	@keyframes kaboom-pop {
		0% {
			transform: scale(0.35) rotate(-10deg);
			opacity: 0;
		}
		60% {
			transform: scale(1.12) rotate(4deg);
			opacity: 1;
		}
		100% {
			transform: scale(1) rotate(0deg);
			opacity: 1;
		}
	}
	.animate-kaboom-pop {
		animation: kaboom-pop 0.55s cubic-bezier(0.22, 1, 0.36, 1) both;
	}

	@keyframes glide-across {
		0% {
			left: -18%;
			transform: translateY(-50%) rotate(-8deg);
		}
		100% {
			left: 112%;
			transform: translateY(-50%) rotate(8deg);
		}
	}
	.animate-glide-across {
		animation: glide-across 2.6s linear infinite;
	}
</style>
