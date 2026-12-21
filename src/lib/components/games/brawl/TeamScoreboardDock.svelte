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
</script>

<div
	data-testid="brawl.scoreboard"
	class="border-t-2 border-slate-700/80 bg-slate-950/88 px-4 py-3 backdrop-blur-md"
>
	<div
		class="mx-auto grid max-w-7xl gap-2.5"
		style={`grid-template-columns: repeat(${Math.max(2, teams.length)}, minmax(0, 1fr));`}
	>
		{#each teams as team, idx (team.id)}
			{@const isActive = idx === activeTeamIndex}
			<div
				class="flex items-center justify-between gap-2 rounded-xl border-2 p-2.5 transition-all {isActive
					? 'scale-[1.02] border-amber-400 bg-slate-800 shadow-lg shadow-amber-500/20'
					: 'border-slate-700 bg-slate-800/70 opacity-90 hover:opacity-100'}"
				data-testid={`brawl.team-${idx}`}
			>
				<button
					type="button"
					class="flex min-w-0 flex-1 items-center gap-2.5 text-left"
					aria-label={`Set ${team.name} as active team`}
					aria-pressed={isActive}
					onclick={() => onSelectTeam(idx)}
				>
					<MascotAvatar mascotId={team.mascotId} class="size-12 shrink-0" />
					<div class="min-w-0">
						<div class="flex items-center gap-1.5">
							<span class="truncate text-sm font-extrabold text-white">{team.name}</span>
							{#if isActive}
								<span
									class="rounded bg-amber-400 px-1.5 py-0.5 text-[10px] font-black text-slate-950"
								>
									TURN
								</span>
							{/if}
						</div>
						<div class="font-mono text-2xl leading-none font-black text-amber-300">
							{team.score}
						</div>
					</div>
				</button>

				<div class="flex shrink-0 flex-col gap-1">
					<button
						type="button"
						class="flex size-7 items-center justify-center rounded-md bg-emerald-600 text-xs font-bold text-white hover:bg-emerald-500"
						aria-label={`Add 10 points to ${team.name}`}
						onclick={() => onAdjustScore(idx, 10)}
					>
						+10
					</button>
					<button
						type="button"
						class="flex size-7 items-center justify-center rounded-md bg-rose-700 text-xs font-bold text-white hover:bg-rose-600"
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
