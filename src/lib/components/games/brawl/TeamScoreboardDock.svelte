<script lang="ts">
	import type { TeamState } from '$convex/shared/games/types';
	import MascotAvatar from '$lib/components/games/MascotAvatar.svelte';

	let {
		teams,
		activeTeamIndex,
		onSelectTeam,
		onAdjustScore
	}: {
		teams: TeamState[];
		activeTeamIndex: number;
		onSelectTeam: (index: number) => void;
		onAdjustScore: (index: number, delta: number) => void;
	} = $props();

	const denseTeams = $derived(teams.length >= 5);
</script>

<div
	data-testid="brawl.scoreboard"
	class="shrink-0 overflow-visible border-t-2 border-slate-700/80 bg-slate-950/92 px-[clamp(10px,1.4vw,24px)] pt-[clamp(14px,1.8dvh,20px)] pb-[clamp(8px,1.1dvh,14px)] backdrop-blur-md"
>
	<div
		class="grid w-full gap-[clamp(6px,0.9vw,14px)]"
		style={`grid-template-columns: repeat(${Math.max(2, teams.length)}, minmax(0, 1fr));`}
	>
		{#each teams as team, idx (team.id)}
			{@const isActive = idx === activeTeamIndex}
			<div
				class="relative flex min-w-0 flex-col gap-[clamp(4px,0.6dvh,8px)] rounded-2xl border-2 px-[clamp(8px,0.9vw,14px)] py-[clamp(6px,0.8dvh,10px)] transition-all {isActive
					? 'border-amber-400 bg-slate-800/95 shadow-lg ring-2 shadow-amber-500/25 ring-amber-400/70'
					: 'border-slate-700 bg-slate-800/75 opacity-95 hover:opacity-100'}"
				data-testid={`brawl.team-${idx}`}
			>
				{#if isActive}
					<span
						class="pointer-events-none absolute -top-3.5 left-1/2 z-10 -translate-x-1/2 rounded-full border-2 border-slate-950 bg-amber-400 px-3 py-0.5 text-[clamp(18px,1.9dvh,22px)] leading-none font-black tracking-wide text-slate-950 shadow-md"
					>
						TURN
					</span>
				{/if}

				<button
					type="button"
					class="block w-full min-w-0 cursor-pointer text-left"
					aria-label={`Set ${team.name} as active team`}
					aria-pressed={isActive}
					onclick={() => onSelectTeam(idx)}
				>
					<span
						class="block w-full truncate text-[clamp(18px,2.2dvh,26px)] leading-tight font-extrabold text-white"
					>
						{team.name}
					</span>
					<span
						class="mt-1 flex items-center gap-[clamp(6px,0.7vw,12px)] pr-[clamp(52px,4.2vw,66px)]"
					>
						<MascotAvatar
							mascotId={team.mascotId}
							class="shrink-0 {denseTeams
								? 'size-[clamp(34px,4.8dvh,56px)]'
								: 'size-[clamp(42px,5.8dvh,68px)]'}"
						/>
						<span
							class="font-mono text-[clamp(28px,4dvh,50px)] leading-none font-black text-amber-300"
						>
							{team.score}
						</span>
					</span>
				</button>

				<div
					class="absolute right-[clamp(6px,0.7vw,12px)] bottom-[clamp(5px,0.7dvh,9px)] flex flex-col gap-1"
				>
					<button
						type="button"
						class="flex h-[clamp(24px,3.1dvh,34px)] min-w-[clamp(46px,3.6vw,58px)] cursor-pointer items-center justify-center rounded-lg bg-emerald-600 px-1.5 text-[clamp(18px,1.9dvh,21px)] leading-none font-black text-white hover:bg-emerald-500"
						aria-label={`Add 10 points to ${team.name}`}
						onclick={() => onAdjustScore(idx, 10)}
					>
						+10
					</button>
					<button
						type="button"
						class="flex h-[clamp(24px,3.1dvh,34px)] min-w-[clamp(46px,3.6vw,58px)] cursor-pointer items-center justify-center rounded-lg bg-rose-700 px-1.5 text-[clamp(18px,1.9dvh,21px)] leading-none font-black text-white hover:bg-rose-600"
						aria-label={`Subtract 10 points from ${team.name}`}
						onclick={() => onAdjustScore(idx, -10)}
					>
						−10
					</button>
				</div>
			</div>
		{/each}
	</div>
</div>
