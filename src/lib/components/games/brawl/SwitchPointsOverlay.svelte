<script lang="ts">
	import type { TeamState } from '$convex/shared/games/types';
	import { BRAWL_ASSETS } from '$lib/games/brawl-assets';
	import MascotAvatar from '$lib/components/games/MascotAvatar.svelte';
	import { ArrowLeftRight } from '@lucide/svelte';

	let {
		teams,
		activeTeamIndex,
		onSelectTarget,
		onSkip
	}: {
		teams: TeamState[];
		activeTeamIndex: number;
		onSelectTarget: (targetTeamIndex: number) => void;
		onSkip: () => void;
	} = $props();

	const activeTeam = $derived(teams[activeTeamIndex]);
	const denseTargets = $derived(teams.length >= 7);
	const veryDenseTargets = $derived(teams.length >= 11);
</script>

<div
	class="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-[clamp(16px,2.5vw,44px)] backdrop-blur-sm"
>
	<div
		data-testid="brawl.switch-overlay"
		class="flex max-h-[90dvh] w-full max-w-[min(92vw,1240px)] flex-col items-center gap-[clamp(14px,2.2dvh,28px)] overflow-hidden rounded-3xl border-4 border-purple-400 bg-purple-950/95 p-[clamp(20px,3.2dvh,44px)] text-center shadow-2xl"
	>
		<div class="flex shrink-0 items-center gap-[clamp(10px,1.5vw,20px)] text-purple-200">
			<img
				src={BRAWL_ASSETS.sprites.boxPurple}
				alt=""
				aria-hidden="true"
				class="size-[clamp(56px,9dvh,104px)] object-contain drop-shadow-lg"
			/>
			<ArrowLeftRight class="size-[clamp(28px,4.5dvh,48px)]" />
			<h3 class="text-[clamp(32px,5.2dvh,64px)] leading-none font-black tracking-tight text-white">
				SWITCH POINTS!
			</h3>
		</div>
		<p class="shrink-0 text-[clamp(22px,3.2dvh,38px)] text-purple-100">
			<strong>{activeTeam?.name}</strong> must swap scores ({activeTeam?.score} pts) with another team:
		</p>

		<div class="min-h-0 w-full flex-1 overflow-y-auto p-1">
			<div
				class="grid w-full {veryDenseTargets
					? 'grid-cols-2 gap-[clamp(8px,1vw,14px)] sm:grid-cols-3 lg:grid-cols-4'
					: denseTargets
						? 'grid-cols-2 gap-[clamp(8px,1.2vw,18px)] sm:grid-cols-3'
						: 'grid-cols-2 gap-[clamp(10px,1.6vw,24px)]'}"
			>
				{#each teams as team, idx (team.id)}
					{#if idx !== activeTeamIndex}
						<button
							type="button"
							data-testid={`brawl.swap-target-${idx}`}
							onclick={() => onSelectTarget(idx)}
							class="flex cursor-pointer items-center justify-between gap-2 rounded-2xl border-4 border-slate-950 bg-slate-800 text-left text-white transition-transform hover:-translate-y-0.5 hover:bg-purple-800 {denseTargets
								? 'min-h-[clamp(54px,7.5dvh,84px)] p-[clamp(8px,1.1vw,14px)]'
								: 'min-h-[clamp(76px,11dvh,132px)] p-[clamp(12px,1.8vw,24px)]'}"
						>
							<div class="flex min-w-0 items-center gap-[clamp(8px,1vw,14px)]">
								<MascotAvatar
									mascotId={team.mascotId}
									class="shrink-0 {denseTargets
										? 'size-[clamp(32px,4.5dvh,52px)]'
										: 'size-[clamp(48px,7dvh,84px)]'}"
								/>
								<span
									class="truncate font-extrabold {denseTargets
										? 'text-[clamp(16px,2.1dvh,24px)]'
										: 'text-[clamp(24px,3.5dvh,44px)]'}"
								>
									{team.name}
								</span>
							</div>
							<span
								class="shrink-0 font-mono font-black text-amber-300 {denseTargets
									? 'text-[clamp(20px,2.6dvh,32px)]'
									: 'text-[clamp(30px,4.4dvh,56px)]'}"
							>
								{team.score}
							</span>
						</button>
					{/if}
				{/each}
			</div>
		</div>

		<button
			type="button"
			data-testid="brawl.skip-swap"
			onclick={onSkip}
			class="shrink-0 cursor-pointer rounded-xl px-4 py-1.5 text-[clamp(18px,2.3dvh,26px)] font-bold text-purple-200 underline-offset-4 hover:text-white hover:underline"
		>
			Skip Swap (teacher override)
		</button>
	</div>
</div>
