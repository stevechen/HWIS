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
</script>

<div
	data-testid="brawl.switch-overlay"
	class="mx-auto flex max-w-2xl flex-col items-center gap-5 rounded-3xl border-4 border-purple-400 bg-purple-950/90 p-6 text-center shadow-2xl"
>
	<div class="flex items-center gap-3 text-purple-200">
		<img
			src={BRAWL_ASSETS.sprites.boxPurple}
			alt=""
			aria-hidden="true"
			class="size-16 object-contain drop-shadow-lg"
		/>
		<ArrowLeftRight class="size-8" />
		<h3 class="text-3xl font-black tracking-tight text-white">SWITCH POINTS!</h3>
	</div>
	<p class="text-base text-purple-100">
		<strong>{activeTeam?.name}</strong> must swap scores ({activeTeam?.score} pts) with another team:
	</p>

	<div class="grid w-full gap-3 sm:grid-cols-2">
		{#each teams as team, idx (team.id)}
			{#if idx !== activeTeamIndex}
				<button
					type="button"
					data-testid={`brawl.swap-target-${idx}`}
					onclick={() => onSelectTarget(idx)}
					class="flex cursor-pointer items-center justify-between gap-3 rounded-2xl border-4 border-slate-950 bg-slate-800 p-4 text-left text-white transition-transform hover:-translate-y-0.5 hover:bg-purple-800"
				>
					<div class="flex items-center gap-3">
						<MascotAvatar mascotId={team.mascotId} class="size-10" />
						<span class="font-extrabold">{team.name}</span>
					</div>
					<span class="font-mono text-xl font-black text-amber-300">{team.score}</span>
				</button>
			{/if}
		{/each}
	</div>

	<button
		type="button"
		data-testid="brawl.skip-swap"
		onclick={onSkip}
		class="cursor-pointer text-xs font-medium text-purple-300 underline-offset-4 hover:text-white hover:underline"
	>
		Skip Swap (teacher override)
	</button>
</div>
