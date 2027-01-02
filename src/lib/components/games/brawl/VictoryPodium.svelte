<script lang="ts" module>
	export type BrawlClassroomAward = {
		classId: string;
		date: string;
		teamIds: readonly string[];
		points: number;
		awardedAt: number;
	};
</script>

<script lang="ts">
	import type { PodiumStanding, TeamState } from '$convex/shared/games/types';
	import { SvelteMap } from 'svelte/reactivity';
	import { BRAWL_ASSETS } from '$lib/games/brawl-assets';
	import { resolveRosterMembers, type BrawlTeamRoster } from '$lib/games/brawl-roster';
	import MascotAvatar from '$lib/components/games/MascotAvatar.svelte';
	import StudentCharacterAvatar from './StudentCharacterAvatar.svelte';
	import { ArrowLeft, Award, CheckCircle2, RotateCcw } from '@lucide/svelte';

	let {
		standings,
		teamRosters = null,
		studentCharacters = null,
		classroomAward = null,
		canAwardClassroom = false,
		awardingClassroom = false,
		exitLabel = 'Back to Games',
		brandImageUrl = BRAWL_ASSETS.brand.wordmark,
		emblemImageUrl = BRAWL_ASSETS.sprites.trophy,
		teamBadgeImageUrl,
		resolveTeamBadgeUrl,
		pixelatedBadges = false,
		subtitle,
		testId = 'brawl.podium',
		onAwardWinners,
		onPlayAgain,
		onBackToHub
	}: {
		standings: PodiumStanding[];
		teamRosters?: readonly BrawlTeamRoster[] | null;
		studentCharacters?: Readonly<Record<string, string>> | null;
		classroomAward?: BrawlClassroomAward | null;
		canAwardClassroom?: boolean;
		awardingClassroom?: boolean;
		exitLabel?: string;
		brandImageUrl?: string;
		emblemImageUrl?: string;
		teamBadgeImageUrl?: string;
		resolveTeamBadgeUrl?: (team: TeamState, index: number) => string;
		pixelatedBadges?: boolean;
		subtitle?: string;
		testId?: string;
		onAwardWinners?: (teamIds: string[], points: 1 | 2) => void | Promise<void>;
		onPlayAgain: () => void;
		onBackToHub: () => void;
	} = $props();

	const topThree = $derived(standings.slice(0, 3));
	const others = $derived(standings.slice(3));

	const rosterByTeamId = $derived.by(() => {
		const map = new SvelteMap<string, BrawlTeamRoster>();
		for (const roster of teamRosters ?? []) {
			map.set(roster.teamId, roster);
		}
		return map;
	});

	const winningTeamIds = $derived(standings.filter((s) => s.rank === 1).map((s) => s.team.id));
	const winnersHaveRosters = $derived(
		winningTeamIds.some((id) => (rosterByTeamId.get(id)?.memberNames.length ?? 0) > 0)
	);

	const RANK_STYLE: Record<number, string> = {
		1: 'border-amber-300 bg-gradient-to-b from-amber-400/35 to-amber-900/50 ring-4 ring-amber-300/65',
		2: 'border-slate-300 bg-gradient-to-b from-slate-300/30 to-slate-800/70',
		3: 'border-orange-400 bg-gradient-to-b from-orange-400/30 to-orange-950/60'
	};
</script>

<div
	data-testid={testId}
	class="flex size-full min-h-0 flex-col items-center justify-between gap-[clamp(10px,1.8dvh,24px)] px-[clamp(16px,2.6vw,48px)] py-[clamp(12px,2dvh,28px)] text-center"
>
	<div class="flex shrink-0 flex-col items-center gap-[clamp(4px,0.8dvh,10px)]">
		<div class="flex items-center gap-[clamp(12px,1.8vw,28px)]">
			<img
				src={brandImageUrl}
				alt=""
				aria-hidden="true"
				class="h-[clamp(30px,5dvh,62px)] object-contain drop-shadow"
			/>
			<img
				src={emblemImageUrl}
				alt=""
				aria-hidden="true"
				class="size-[clamp(56px,10dvh,120px)] animate-bounce object-contain drop-shadow-xl"
			/>
		</div>
		<h2
			class="text-[clamp(34px,5.8dvh,72px)] leading-none font-black tracking-tight text-white drop-shadow-[0_4px_8px_rgba(0,0,0,0.9)]"
		>
			VICTORY PODIUM!
		</h2>
		{#if subtitle}
			<p
				class="text-[clamp(15px,2.3dvh,28px)] font-bold text-amber-200 drop-shadow-[0_2px_4px_rgba(0,0,0,0.85)]"
			>
				{subtitle}
			</p>
		{/if}
	</div>

	<div class="grid min-h-0 w-full flex-1 grid-cols-3 gap-[clamp(14px,2vw,36px)]">
		{#each topThree as entry, entryIdx (entry.team.id)}
			{const members = $derived(
				resolveRosterMembers(rosterByTeamId.get(entry.team.id), studentCharacters)
			)}
			{const customBadgeUrl = $derived(
				resolveTeamBadgeUrl ? resolveTeamBadgeUrl(entry.team, entryIdx) : teamBadgeImageUrl
			)}
			<div
				class="flex h-full min-h-0 flex-col items-center justify-center gap-[clamp(8px,1.6dvh,22px)] overflow-hidden rounded-3xl border-4 p-[clamp(14px,2.4vmin,36px)] shadow-xl backdrop-blur-md {RANK_STYLE[
					entry.rank
				] ?? 'border-slate-600 bg-slate-800/60'}"
			>
				<span
					class="rounded-full bg-slate-950 px-4 py-1 text-[clamp(18px,2.6dvh,34px)] leading-none font-black text-amber-300"
				>
					#{entry.rank}
				</span>
				{#if customBadgeUrl}
					<span
						class="relative flex shrink-0 items-center justify-center overflow-hidden rounded-full border-4 shadow-lg {members.length >
						0
							? 'size-[clamp(62px,12.5dvh,148px)]'
							: 'size-[clamp(76px,16dvh,180px)]'}"
						style={`background: radial-gradient(circle at 30% 25%, color-mix(in srgb, ${entry.team.color} 60%, white), ${entry.team.color}); border-color: ${entry.team.color};`}
					>
						<img
							src={customBadgeUrl}
							alt=""
							aria-hidden="true"
							class="size-[84%] object-contain drop-shadow {pixelatedBadges
								? '[image-rendering:pixelated]'
								: ''}"
							draggable="false"
						/>
					</span>
				{:else}
					<MascotAvatar
						mascotId={entry.team.mascotId}
						class={members.length > 0
							? 'size-[clamp(62px,12.5dvh,148px)]'
							: 'size-[clamp(76px,16dvh,180px)]'}
					/>
				{/if}
				<div class="flex max-w-full flex-col items-center gap-1.5">
					<div
						class="max-w-full truncate text-[clamp(24px,3.6dvh,46px)] leading-tight font-black text-white"
					>
						{entry.team.name}
					</div>
					{#if members.length > 0}
						{const largeRoster = $derived(members.length >= 5)}
						<div
							data-testid={`brawl.podium-roster-${entry.team.id}`}
							class="flex max-h-[14dvh] max-w-full flex-wrap items-center justify-center gap-1.5 overflow-y-auto px-1"
						>
							{#each members as member (`${member.index}:${member.studentId || member.name}`)}
								<span
									class="inline-flex items-center gap-1 rounded-full border border-slate-400/35 bg-slate-950/65 font-semibold text-slate-100 shadow-xs {largeRoster
										? 'py-0.5 pr-2 pl-0.5 text-[clamp(11px,1.35dvh,15px)]'
										: 'py-0.5 pr-2.5 pl-1 text-[clamp(12px,1.6dvh,18px)]'}"
								>
									<StudentCharacterAvatar
										character={member.character}
										class="shrink-0 {largeRoster
											? 'size-[clamp(18px,2.3dvh,24px)]'
											: 'size-[clamp(22px,3dvh,32px)]'}"
									/>
									<span class="truncate">{member.name}</span>
								</span>
							{/each}
						</div>
					{/if}
				</div>
				<div
					class="font-mono text-[clamp(32px,5.2dvh,68px)] leading-none font-black text-amber-300"
				>
					{entry.team.score} pts
				</div>
			</div>
		{/each}
	</div>

	{#if others.length > 0}
		<div
			class="mx-auto grid w-full shrink-0 {others.length >= 4
				? 'max-h-[24dvh] grid-cols-2 gap-2 overflow-y-auto p-1 sm:grid-cols-3 lg:grid-cols-4'
				: others.length === 1
					? 'max-w-xl grid-cols-1 gap-3'
					: others.length === 2
						? 'max-w-5xl grid-cols-2 gap-3'
						: 'grid-cols-2 gap-3 sm:grid-cols-3'}"
		>
			{#each others as entry, otherIdx (entry.team.id)}
				{const members = $derived(
					resolveRosterMembers(rosterByTeamId.get(entry.team.id), studentCharacters)
				)}
				{const compactOther = $derived(others.length >= 5)}
				{const customBadgeUrl = $derived(
					resolveTeamBadgeUrl
						? resolveTeamBadgeUrl(entry.team, topThree.length + otherIdx)
						: teamBadgeImageUrl
				)}
				<div
					class="flex min-w-0 items-center justify-between gap-2 rounded-2xl border-2 border-slate-700 bg-slate-900/90 text-white shadow backdrop-blur-sm {compactOther
						? 'px-3 py-1.5 text-[clamp(14px,1.9dvh,20px)]'
						: 'px-5 py-2.5 text-[clamp(22px,3dvh,34px)]'}"
				>
					<div class="flex min-w-0 items-center gap-2">
						<span class="shrink-0 font-mono font-bold text-slate-300">#{entry.rank}</span>
						{#if customBadgeUrl}
							<span
								class="relative flex shrink-0 items-center justify-center overflow-hidden rounded-full border-2 shadow-xs {compactOther
									? 'size-[clamp(24px,3.2dvh,34px)]'
									: 'size-[clamp(36px,4.8dvh,52px)]'}"
								style={`background: radial-gradient(circle at 30% 25%, color-mix(in srgb, ${entry.team.color} 60%, white), ${entry.team.color}); border-color: ${entry.team.color};`}
							>
								<img
									src={customBadgeUrl}
									alt=""
									aria-hidden="true"
									class="size-[84%] object-contain drop-shadow-sm {pixelatedBadges
										? '[image-rendering:pixelated]'
										: ''}"
									draggable="false"
								/>
							</span>
						{:else}
							<MascotAvatar
								mascotId={entry.team.mascotId}
								class="shrink-0 {compactOther
									? 'size-[clamp(24px,3.2dvh,34px)]'
									: 'size-[clamp(36px,4.8dvh,52px)]'}"
							/>
						{/if}
						<div class="min-w-0 text-left">
							<span class="block truncate font-bold">{entry.team.name}</span>
							{#if members.length > 0}
								<div
									data-testid={`brawl.podium-roster-${entry.team.id}`}
									class="mt-0.5 flex flex-wrap items-center gap-1"
								>
									{#each members as member (`${member.index}:${member.studentId || member.name}`)}
										<span
											class="inline-flex items-center gap-1 rounded-full bg-slate-800/90 font-medium text-slate-200 {compactOther
												? 'py-0.5 pr-1.5 pl-0.5 text-[clamp(10px,1.1dvh,12px)]'
												: 'py-0.5 pr-2 pl-0.5 text-[clamp(11px,1.3dvh,14px)]'}"
										>
											<StudentCharacterAvatar
												character={member.character}
												class="shrink-0 {compactOther ? 'size-4' : 'size-5'}"
											/>
											<span class="truncate">{member.name}</span>
										</span>
									{/each}
								</div>
							{/if}
						</div>
					</div>
					<span class="shrink-0 font-mono font-black text-amber-300">{entry.team.score}</span>
				</div>
			{/each}
		</div>
	{/if}

	{#if canAwardClassroom && winnersHaveRosters}
		<div class="flex shrink-0 flex-wrap items-center justify-center gap-3">
			{#if classroomAward}
				<div
					data-testid="brawl.award-confirmed"
					class="inline-flex items-center gap-2 rounded-2xl border-2 border-emerald-400/70 bg-emerald-600/25 px-5 py-2.5 text-[clamp(16px,2.2dvh,24px)] font-black text-emerald-200 backdrop-blur-sm"
				>
					<CheckCircle2
						class="size-[clamp(18px,2.4dvh,26px)] text-emerald-300"
						aria-hidden="true"
					/>
					<span>
						Awarded +{classroomAward.points} classroom pt{classroomAward.points === 1 ? '' : 's'} to winner{classroomAward
							.teamIds.length > 1
							? 's'
							: ''}
					</span>
				</div>
			{:else}
				<button
					type="button"
					data-testid="brawl.award-1"
					disabled={awardingClassroom}
					onclick={() => onAwardWinners?.(winningTeamIds, 1)}
					class="inline-flex cursor-pointer touch-manipulation items-center gap-2 rounded-2xl border-4 border-slate-950 bg-sky-500 px-[clamp(18px,2.4vw,36px)] py-[clamp(8px,1.2dvh,14px)] text-[clamp(17px,2.3dvh,26px)] font-black text-slate-950 shadow-[0_5px_0_#0f172a] select-none hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-50"
				>
					<Award class="size-[clamp(18px,2.4dvh,26px)]" aria-hidden="true" />
					<span>
						Award +1 Classroom Pt{#if winningTeamIds.length > 1}
							{' '}(Tied: {winningTeamIds.length} teams){/if}
					</span>
				</button>
				<button
					type="button"
					data-testid="brawl.award-2"
					disabled={awardingClassroom}
					onclick={() => onAwardWinners?.(winningTeamIds, 2)}
					class="inline-flex cursor-pointer touch-manipulation items-center gap-2 rounded-2xl border-4 border-slate-950 bg-amber-400 px-[clamp(18px,2.4vw,36px)] py-[clamp(8px,1.2dvh,14px)] text-[clamp(17px,2.3dvh,26px)] font-black text-slate-950 shadow-[0_5px_0_#0f172a] select-none hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-50"
				>
					<Award class="size-[clamp(18px,2.4dvh,26px)]" aria-hidden="true" />
					<span>
						Award +2 Classroom Pts{#if winningTeamIds.length > 1}
							{' '}(Tied: {winningTeamIds.length} teams){/if}
					</span>
				</button>
			{/if}
		</div>
	{/if}

	<div class="flex shrink-0 flex-wrap justify-center gap-[clamp(12px,1.8vw,28px)]">
		<button
			type="button"
			data-testid="brawl.play-again"
			onclick={onPlayAgain}
			class="flex cursor-pointer items-center gap-2.5 rounded-2xl border-4 border-slate-950 bg-emerald-500 px-[clamp(24px,3vw,48px)] py-[clamp(10px,1.4dvh,18px)] text-[clamp(20px,2.8dvh,34px)] font-black text-white shadow-[0_5px_0_#0f172a] hover:bg-emerald-400"
		>
			<RotateCcw class="size-[clamp(20px,2.8dvh,32px)]" />
			<span>Play Again (Reshuffled)</span>
		</button>
		<button
			type="button"
			onclick={onBackToHub}
			class="flex cursor-pointer items-center gap-2.5 rounded-2xl border-4 border-slate-950 bg-slate-100 px-[clamp(24px,3vw,48px)] py-[clamp(10px,1.4dvh,18px)] text-[clamp(20px,2.8dvh,34px)] font-black text-slate-950 shadow-[0_5px_0_#0f172a] hover:bg-white"
		>
			<ArrowLeft class="size-[clamp(20px,2.8dvh,32px)]" />
			<span>{exitLabel}</span>
		</button>
	</div>
</div>
