<script lang="ts" module>
	export type { BrawlTeamRoster } from '$lib/games/brawl-roster';
</script>

<script lang="ts">
	import type { TeamState } from '$convex/shared/games/types';
	import { SvelteMap } from 'svelte/reactivity';
	import {
		resolveRosterMembers,
		speakerIndexForTeam,
		type BrawlTeamRoster
	} from '$lib/games/brawl-roster';
	import MascotAvatar from '$lib/components/games/MascotAvatar.svelte';
	import StudentCharacterAvatar from './StudentCharacterAvatar.svelte';

	let {
		teams,
		activeTeamIndex,
		teamRosters = null,
		studentCharacters = null,
		onSelectTeam,
		onAdjustScore,
		onSelectMember
	}: {
		teams: TeamState[];
		activeTeamIndex: number;
		teamRosters?: readonly BrawlTeamRoster[] | null;
		studentCharacters?: Readonly<Record<string, string>> | null;
		onSelectTeam: (index: number) => void;
		onAdjustScore: (index: number, delta: number) => void;
		onSelectMember?: (teamIndex: number, memberIndex: number) => void;
	} = $props();

	const denseTeams = $derived(teams.length >= 5);
	const twoRows = $derived(teams.length >= 7);
	const gridCols = $derived(twoRows ? Math.ceil(teams.length / 2) : Math.max(2, teams.length));
	const rosterByTeamId = $derived.by(() => {
		const map = new SvelteMap<string, BrawlTeamRoster>();
		for (const roster of teamRosters ?? []) {
			map.set(roster.teamId, roster);
		}
		return map;
	});
</script>

<div
	data-testid="brawl.scoreboard"
	class="shrink-0 overflow-visible border-t-2 border-slate-700/80 bg-slate-950/92 px-[clamp(10px,1.4vw,24px)] backdrop-blur-md {twoRows
		? 'pt-[clamp(10px,1.2dvh,14px)] pb-[clamp(6px,0.8dvh,10px)]'
		: 'pt-[clamp(14px,1.8dvh,20px)] pb-[clamp(8px,1.1dvh,14px)]'}"
>
	<div
		class="grid w-full {twoRows ? 'gap-[clamp(4px,0.6vw,8px)]' : 'gap-[clamp(6px,0.9vw,14px)]'}"
		style={`grid-template-columns: repeat(${gridCols}, minmax(0, 1fr));`}
	>
		{#each teams as team, idx (team.id)}
			{const isActive = $derived(idx === activeTeamIndex)}
			{const members = $derived(
				resolveRosterMembers(rosterByTeamId.get(team.id), studentCharacters)
			)}
			{const currentSpeakerIdx = $derived(speakerIndexForTeam(team, members.length))}
			<div
				class="relative flex min-w-0 flex-col rounded-2xl border-2 transition-all {twoRows
					? 'gap-[clamp(2px,0.3dvh,4px)] px-[clamp(6px,0.6vw,10px)] py-[clamp(4px,0.5dvh,7px)]'
					: 'gap-[clamp(4px,0.6dvh,8px)] px-[clamp(8px,0.9vw,14px)] py-[clamp(6px,0.8dvh,10px)]'} {isActive
					? 'border-amber-400 bg-slate-800/95 shadow-lg ring-2 shadow-amber-500/25 ring-amber-400/70'
					: 'border-slate-700 bg-slate-800/75 opacity-95 hover:opacity-100'}"
				data-testid={`brawl.team-${idx}`}
			>
				{#if isActive}
					<span
						class="pointer-events-none absolute left-1/2 z-10 -translate-x-1/2 rounded-full border-2 border-slate-950 bg-amber-400 leading-none font-black tracking-wide text-slate-950 shadow-md {twoRows
							? '-top-2.5 px-2 py-0.5 text-[clamp(11px,1.2dvh,14px)]'
							: '-top-3.5 px-3 py-0.5 text-[clamp(18px,1.9dvh,22px)]'}"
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
						class="block w-full truncate leading-tight font-extrabold text-white {twoRows
							? 'text-[clamp(13px,1.55dvh,18px)]'
							: 'text-[clamp(18px,2.2dvh,26px)]'}"
					>
						{team.name}
					</span>
				</button>

				{#if members.length > 0}
					<div
						data-testid={`brawl.team-roster-${idx}`}
						class="flex flex-wrap gap-1"
						role="group"
						aria-label={`${team.name} members`}
					>
						{#each members as member (`${member.index}:${member.studentId || member.name}`)}
							{const isSpeaker = $derived(member.index === currentSpeakerIdx)}
							{const chipClass = $derived([
								'inline-flex items-center gap-1 rounded-md border leading-tight transition-colors',
								twoRows
									? 'px-1.5 py-0.5 text-[clamp(10px,1.1dvh,12px)]'
									: 'px-2 py-0.5 text-[clamp(11px,1.35dvh,15px)]',
								isSpeaker && isActive
									? 'border-amber-300 bg-amber-400 font-black text-slate-950 shadow-xs'
									: isSpeaker
										? 'border-amber-400/50 bg-amber-400/15 font-bold text-amber-200'
										: 'border-slate-600/70 bg-slate-900/75 font-medium text-slate-200'
							])}
							{#if onSelectMember}
								<button
									type="button"
									class={[...chipClass, 'cursor-pointer hover:border-amber-300/80']}
									data-current-speaker={isSpeaker ? 'true' : undefined}
									aria-current={isSpeaker && isActive ? 'true' : undefined}
									aria-label={`Set ${member.name} as next speaker for ${team.name}`}
									onclick={() => onSelectMember(idx, member.index)}
								>
									{#if isSpeaker}
										<StudentCharacterAvatar
											character={member.character}
											class="shrink-0 {twoRows ? 'size-4' : 'size-5'}"
										/>
									{/if}
									<span>{member.name}</span>
								</button>
							{:else}
								<span
									class={chipClass}
									data-current-speaker={isSpeaker ? 'true' : undefined}
									aria-current={isSpeaker && isActive ? 'true' : undefined}
								>
									{#if isSpeaker}
										<StudentCharacterAvatar
											character={member.character}
											class="shrink-0 {twoRows ? 'size-4' : 'size-5'}"
										/>
									{/if}
									<span>{member.name}</span>
								</span>
							{/if}
						{/each}
					</div>
				{/if}

				<div class="relative mt-auto flex items-end justify-between gap-2 pt-0.5">
					<button
						type="button"
						class="flex min-w-0 cursor-pointer items-center {twoRows
							? 'gap-[clamp(4px,0.5vw,8px)] pr-[clamp(40px,3.2vw,52px)]'
							: 'gap-[clamp(6px,0.7vw,12px)] pr-[clamp(52px,4.2vw,66px)]'}"
						aria-label={`Select ${team.name} turn`}
						onclick={() => onSelectTeam(idx)}
					>
						<MascotAvatar
							mascotId={team.mascotId}
							class="shrink-0 {twoRows
								? 'size-[clamp(22px,3dvh,34px)]'
								: denseTeams
									? 'size-[clamp(34px,4.8dvh,56px)]'
									: 'size-[clamp(42px,5.8dvh,68px)]'}"
						/>
						<span
							class="font-mono leading-none font-black text-amber-300 {twoRows
								? 'text-[clamp(18px,2.4dvh,28px)]'
								: 'text-[clamp(28px,4dvh,50px)]'}"
						>
							{team.score}
						</span>
					</button>

					<div class="flex shrink-0 flex-col gap-1">
						<button
							type="button"
							class="flex cursor-pointer items-center justify-center rounded-lg bg-emerald-600 px-1.5 leading-none font-black text-white hover:bg-emerald-500 {twoRows
								? 'h-[clamp(18px,2.2dvh,24px)] min-w-[clamp(36px,2.8vw,46px)] text-[clamp(12px,1.3dvh,15px)]'
								: 'h-[clamp(24px,3.1dvh,34px)] min-w-[clamp(46px,3.6vw,58px)] text-[clamp(18px,1.9dvh,21px)]'}"
							aria-label={`Add 10 points to ${team.name}`}
							onclick={() => onAdjustScore(idx, 10)}
						>
							+10
						</button>
						<button
							type="button"
							class="flex cursor-pointer items-center justify-center rounded-lg bg-rose-700 px-1.5 leading-none font-black text-white hover:bg-rose-600 {twoRows
								? 'h-[clamp(18px,2.2dvh,24px)] min-w-[clamp(36px,2.8vw,46px)] text-[clamp(12px,1.3dvh,15px)]'
								: 'h-[clamp(24px,3.1dvh,34px)] min-w-[clamp(46px,3.6vw,58px)] text-[clamp(18px,1.9dvh,21px)]'}"
							aria-label={`Subtract 10 points from ${team.name}`}
							onclick={() => onAdjustScore(idx, -10)}
						>
							−10
						</button>
					</div>
				</div>
			</div>
		{/each}
	</div>
</div>
