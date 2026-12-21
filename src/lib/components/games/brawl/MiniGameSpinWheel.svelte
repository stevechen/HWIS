<script lang="ts">
	import type { SpinWheelState } from '$convex/shared/games/types';
	import { playSfx } from '$lib/games/audio';
	import { BRAWL_ASSETS, getRewardSpriteUrl } from '$lib/games/brawl-assets';

	let {
		miniGame,
		onSpin
	}: {
		miniGame: SpinWheelState;
		onSpin: () => void;
	} = $props();

	const SLICE_COLORS = [
		'#ef4444',
		'#3b82f6',
		'#10b981',
		'#f59e0b',
		'#8b5cf6',
		'#ec4899',
		'#06b6d4',
		'#f97316'
	];

	const wedgeCount = $derived(miniGame.wedges.length);
	const sliceDeg = $derived(360 / Math.max(1, wedgeCount));

	// Aim the chosen wedge's center directly under the top pointer (0 deg / 12 o'clock).
	const rotationDeg = $derived.by(() => {
		if (!miniGame.spun || miniGame.targetIndex === undefined) return 0;
		const wedgeCenter = miniGame.targetIndex * sliceDeg + sliceDeg / 2;
		return 360 * 5 + (360 - wedgeCenter);
	});

	let lastTickTarget = $state<number | undefined>(undefined);
	$effect(() => {
		if (
			miniGame.spun &&
			miniGame.targetIndex !== undefined &&
			lastTickTarget !== miniGame.targetIndex
		) {
			lastTickTarget = miniGame.targetIndex;
			let count = 0;
			const timer = setInterval(() => {
				playSfx('tick');
				count += 1;
				if (count >= 12) clearInterval(timer);
			}, 160);
			return () => clearInterval(timer);
		}
	});

	function slicePath(index: number, total: number, r = 140): string {
		const angle = (Math.PI * 2) / total;
		const a0 = -Math.PI / 2 + index * angle;
		const a1 = a0 + angle;
		const x0 = 150 + r * Math.cos(a0);
		const y0 = 150 + r * Math.sin(a0);
		const x1 = 150 + r * Math.cos(a1);
		const y1 = 150 + r * Math.sin(a1);
		return `M150,150 L${x0},${y0} A${r},${r} 0 0,1 ${x1},${y1} Z`;
	}

	function wedgePos(index: number, total: number, radius: number) {
		const angle = (Math.PI * 2) / total;
		const mid = -Math.PI / 2 + (index + 0.5) * angle;
		return {
			x: 150 + radius * Math.cos(mid),
			y: 150 + radius * Math.sin(mid),
			deg: (mid * 180) / Math.PI + 90
		};
	}
</script>

<div data-testid="minigame.spin-wheel" class="flex flex-col items-center gap-5 text-center">
	<div>
		<h2 class="text-3xl font-black text-amber-300 sm:text-4xl">SPIN THE WHEEL</h2>
		<p class="mt-1 text-slate-300">
			{miniGame.spun ? 'Wheel stopped!' : 'Click Spin to reveal your reward!'}
		</p>
	</div>

	<div class="relative flex items-center justify-center">
		<!-- Top pointer -->
		<div
			aria-hidden="true"
			class="absolute -top-3 left-1/2 z-10 -translate-x-1/2 border-x-[14px] border-t-[26px] border-x-transparent border-t-amber-300 drop-shadow"
		></div>

		<svg
			viewBox="0 0 300 300"
			class="size-72 drop-shadow-2xl sm:size-80"
			style={`transform: rotate(${rotationDeg}deg); transition: transform 2.4s cubic-bezier(0.16, 1, 0.3, 1);`}
		>
			<circle cx="150" cy="150" r="146" fill="#0f172a" stroke="#fde047" stroke-width="6" />
			{#each miniGame.wedges as wedge, idx (idx)}
				{@const textPos = wedgePos(idx, wedgeCount, 66)}
				{@const iconPos = wedgePos(idx, wedgeCount, 102)}
				<path
					d={slicePath(idx, wedgeCount)}
					fill={SLICE_COLORS[idx % SLICE_COLORS.length]}
					stroke="#0f172a"
					stroke-width="3"
				/>
				<image
					href={getRewardSpriteUrl(wedge)}
					x={iconPos.x - 15}
					y={iconPos.y - 15}
					width="30"
					height="30"
					preserveAspectRatio="xMidYMid meet"
					transform={`rotate(${iconPos.deg}, ${iconPos.x}, ${iconPos.y})`}
				/>
				<text
					x={textPos.x}
					y={textPos.y}
					fill="#ffffff"
					font-size="11.5"
					font-weight="900"
					text-anchor="middle"
					dominant-baseline="middle"
					transform={`rotate(${textPos.deg}, ${textPos.x}, ${textPos.y})`}
				>
					{wedge.label}
				</text>
			{/each}
			<circle cx="150" cy="150" r="28" fill="#0f172a" stroke="#fde047" stroke-width="5" />
		</svg>
		<img
			src={BRAWL_ASSETS.brand.logo}
			alt=""
			aria-hidden="true"
			class="pointer-events-none absolute top-1/2 left-1/2 size-12 -translate-x-1/2 -translate-y-1/2 object-contain drop-shadow"
		/>
	</div>

	{#if !miniGame.spun}
		<button
			type="button"
			data-testid="spin-wheel.spin"
			onclick={onSpin}
			class="cursor-pointer rounded-2xl border-4 border-slate-950 bg-amber-400 px-10 py-3.5 text-xl font-black text-slate-950 shadow-[0_6px_0_#0f172a] hover:bg-amber-300"
		>
			SPIN!
		</button>
	{/if}
</div>
