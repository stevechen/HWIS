<script lang="ts">
	import type { TeamState } from '$convex/shared/games/types';
	import { SvelteMap } from 'svelte/reactivity';
	import {
		resolveRosterMembers,
		speakerIndexForTeam,
		type BrawlTeamRoster
	} from '$lib/games/brawl-roster';
	import { BOSS_BATTLE_HERO_META, resolveBossBattleHeroId } from '$convex/shared/games/boss_battle';
	import { Shield } from '@lucide/svelte';
	import BossBattleHeroAvatar from './BossBattleHeroAvatar.svelte';
	import StudentCharacterAvatar from '$lib/components/games/brawl/StudentCharacterAvatar.svelte';

	let {
		teams,
		activeTeamIndex,
		wardTeamIds = [],
		teamRosters = null,
		studentCharacters = null,
		onSetActiveTeam,
		onAdjustScore,
		onSelectMemberTurn
	}: {
		teams: TeamState[];
		activeTeamIndex: number;
		wardTeamIds?: readonly string[];
		teamRosters?: readonly BrawlTeamRoster[] | null;
		studentCharacters?: Readonly<Record<string, string>> | null;
		onSetActiveTeam?: (index: number) => void;
		onAdjustScore?: (index: number, delta: number) => void;
		onSelectMemberTurn?: (teamIndex: number, memberIndex: number) => void;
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
	data-testid="boss-battle.scoreboard"
	class="shrink-0 overflow-visible border-t-2 border-amber-500/35 bg-stone-950/92 px-[clamp(10px,1.4vw,24px)] backdrop-blur-md {twoRows
		? 'pt-[clamp(10px,1.2dvh,14px)] pb-[clamp(6px,0.8dvh,10px)]'
		: 'pt-[clamp(14px,1.8dvh,20px)] pb-[clamp(8px,1.1dvh,14px)]'}"
>
	<div
		class="grid w-full {twoRows ? 'gap-[clamp(4px,0.6vw,8px)]' : 'gap-[clamp(6px,0.9vw,14px)]'}"
		style={`grid-template-columns: repeat(${gridCols}, minmax(0, 1fr));`}
	>
		{#each teams as team, idx (team.id)}
			{const isActive = $derived(idx === activeTeamIndex)}
			{const heroId = $derived(resolveBossBattleHeroId(team.mascotId, idx))}
			{const heroMeta = $derived(BOSS_BATTLE_HERO_META[heroId])}
			{const hasWard = $derived(wardTeamIds.includes(team.id))}
			{const members = $derived(
				resolveRosterMembers(rosterByTeamId.get(team.id), studentCharacters)
			)}
			{const currentSpeakerIdx = $derived(speakerIndexForTeam(team, members.length))}
			<div
				class="relative flex min-w-0 flex-col rounded-2xl border-2 transition-all {twoRows
					? 'gap-[clamp(2px,0.3dvh,4px)] px-[clamp(6px,0.6vw,10px)] py-[clamp(4px,0.5dvh,7px)]'
					: 'gap-[clamp(4px,0.6dvh,8px)] px-[clamp(8px,0.9vw,14px)] py-[clamp(6px,0.8dvh,10px)]'} {isActive
					? 'border-amber-400 bg-stone-800/95 shadow-lg ring-2 shadow-amber-500/25 ring-amber-400/70'
					: 'border-amber-900/60 bg-stone-900/80 opacity-95 hover:opacity-100'}"
				data-testid={`boss-battle.team-${idx}`}
			>
				<span
					aria-hidden="true"
					class="pointer-events-none absolute top-0 right-[12%] left-[12%] h-[3px] rounded-b-full"
					style={`background-color: ${team.color};`}
				></span>

				{#if isActive}
					<span
						class="pointer-events-none absolute left-1/2 z-10 -translate-x-1/2 rounded-full border-2 border-stone-950 bg-amber-400 leading-none font-black tracking-wide text-stone-950 shadow-md {twoRows
							? '-top-2.5 px-2 py-0.5 text-[clamp(11px,1.2dvh,14px)]'
							: '-top-3.5 px-3 py-0.5 text-[clamp(16px,1.8dvh,20px)]'}"
					>
						TURN
					</span>
				{/if}

				<button
					type="button"
					class="mt-1 block w-full min-w-0 cursor-pointer text-left"
					aria-label={`Set ${team.name} as active team`}
					aria-pressed={isActive}
					onclick={() => onSetActiveTeam?.(idx)}
				>
					<span
						class="block w-full truncate leading-tight font-extrabold text-amber-50 {twoRows
							? 'text-[clamp(13px,1.55dvh,18px)]'
							: 'text-[clamp(16px,2.1dvh,24px)]'}"
					>
						{team.name}
					</span>
					<span
						class="flex w-full items-center gap-1.5 text-[clamp(10px,1.15dvh,12px)] font-semibold text-amber-200/75"
					>
						<span class="truncate">{heroMeta.name}</span>
						{#if hasWard}
							<span
								data-testid={`boss-battle.team-ward-${idx}`}
								class="inline-flex shrink-0 items-center gap-0.5 rounded bg-sky-500/25 px-1 py-0.5 text-[9px] leading-none font-black text-cyan-200 uppercase ring-1 ring-sky-400/50"
							>
								<Shield class="size-2.5 fill-sky-400 text-sky-300" />
								Ward
							</span>
						{/if}
					</span>
				</button>

				{#if members.length > 0}
					<div
						data-testid={`boss-battle.team-roster-${idx}`}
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
									? 'border-amber-300 bg-amber-400 font-black text-stone-950 shadow-xs'
									: isSpeaker
										? 'border-amber-400/50 bg-amber-400/15 font-bold text-amber-200'
										: 'border-stone-600/70 bg-stone-950/75 font-medium text-stone-200'
							])}
							{#if onSelectMemberTurn}
								<button
									type="button"
									class={[...chipClass, 'cursor-pointer hover:border-amber-300/80']}
									data-current-speaker={isSpeaker ? 'true' : undefined}
									aria-current={isSpeaker && isActive ? 'true' : undefined}
									aria-label={`Set ${member.name} as next speaker for ${team.name}`}
									onclick={() => onSelectMemberTurn(idx, member.index)}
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

				<div class="mt-auto flex items-end justify-between gap-2 pt-0.5">
					<button
						type="button"
						class="flex min-w-0 cursor-pointer items-center {twoRows
							? 'gap-[clamp(4px,0.5vw,8px)]'
							: 'gap-[clamp(6px,0.7vw,12px)]'}"
						aria-label={`Select ${team.name} turn`}
						onclick={() => onSetActiveTeam?.(idx)}
					>
						<BossBattleHeroAvatar
							{heroId}
							teamColor={team.color}
							class={twoRows
								? 'size-[clamp(28px,3.6dvh,40px)] shrink-0'
								: 'size-[clamp(36px,4.8dvh,50px)] shrink-0'}
						/>
						<span
							data-testid={`boss-battle.score-${idx}`}
							class="font-mono leading-none font-black text-amber-300 tabular-nums {twoRows
								? 'text-[clamp(18px,2.2dvh,26px)]'
								: 'text-[clamp(24px,3.1dvh,38px)]'}"
						>
							{team.score}
						</span>
					</button>

					{#if onAdjustScore}
						<div class="flex shrink-0 flex-col gap-0.5">
							<button
								type="button"
								aria-label={`Add ${denseTeams ? 25 : 50} points to ${team.name}`}
								onclick={() => onAdjustScore(idx, denseTeams ? 25 : 50)}
								class="flex cursor-pointer items-center justify-center rounded-md bg-emerald-600 font-black text-white hover:bg-emerald-500 {twoRows
									? 'size-5 text-xs'
									: 'size-6 text-sm'}"
							>
								+
							</button>
							<button
								type="button"
								aria-label={`Subtract ${denseTeams ? 25 : 50} points from ${team.name}`}
								onclick={() => onAdjustScore(idx, denseTeams ? -25 : -50)}
								class="flex cursor-pointer items-center justify-center rounded-md bg-rose-700 font-black text-white hover:bg-rose-600 {twoRows
									? 'size-5 text-xs'
									: 'size-6 text-sm'}"
							>
								-
							</button>
						</div>
					{/if}
				</div>
			</div>
		{/each}
	</div>
</div>
