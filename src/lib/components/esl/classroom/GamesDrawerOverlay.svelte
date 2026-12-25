<script lang="ts">
	import { goto } from '$app/navigation';
	import {
		AlertCircle,
		ExternalLink,
		Gamepad2,
		Minus,
		Play,
		Plus,
		Search,
		Swords,
		Users,
		X
	} from '@lucide/svelte';
	import { useConvexClient } from 'convex-svelte';
	import { SvelteMap, SvelteSet } from 'svelte/reactivity';
	import { api } from '$convex/_generated/api';
	import type { Id } from '$convex/_generated/dataModel';
	import { ESL_LEVELS, parseEslClassName, type EslClassType } from '$convex/shared/esl_cohorts';
	import {
		clampBoardSize,
		computeFairDefaultBoardSize,
		DEFAULT_BRAWL_CONFIG,
		MAX_TEAMS,
		MIN_TEAMS
	} from '$convex/shared/games/brawl_arena';
	import {
		CURRICULUM_BOOK_GROUPS,
		curriculumBookForClass,
		formatTagLabel,
		formatUnitsSummary,
		isPresetBookTag,
		isPresetTopicTag,
		PRESET_TOPIC_LABELS
	} from '$convex/shared/games/curriculum';
	import type { BrawlArenaConfig } from '$convex/shared/games/types';
	import { useEslQuery } from '$lib/esl/auth.svelte';
	import { ARCADE_MASCOTS, DEFAULT_TEAM_NAMES } from '$lib/games/mascots';

	interface GroupTeamInput {
		id: string;
		name: string;
		color: string;
		studentIds: readonly Id<'esl_students'>[];
	}

	interface Props {
		classId: Id<'esl_classes'>;
		className: string;
		classType: EslClassType;
		cohortGrade: number;
		cohortLevel?: string | null;
		activeGroups: readonly GroupTeamInput[] | null;
		labelByStudentId: ReadonlyMap<Id<'esl_students'>, string>;
		onClose: () => void;
	}

	interface SetSummaryItem {
		_id: Id<'game_sets'>;
		title: string;
		tags: readonly string[];
		units: readonly number[];
		questionCount: number;
		isMine: boolean;
	}

	let {
		classId,
		className,
		classType,
		cohortGrade,
		cohortLevel = null,
		activeGroups,
		labelByStudentId,
		onClose
	}: Props = $props();

	const client = useConvexClient();

	const mySetsQuery = useEslQuery(api.games.sets.listMySets, () => ({}));
	const librarySetsQuery = useEslQuery(api.games.sets.listLibrarySets, () => ({}));
	const presetsQuery = useEslQuery(api.games.presets.listMyPresets, () => ({}));
	const classSessionsQuery = useEslQuery(api.games.sessions.listSessionsForClass, () => ({
		eslClassId: classId
	}));

	let useClassroomGroups = $state(true);
	let standaloneTeamCount = $state(DEFAULT_BRAWL_CONFIG.defaultTeamCount);
	let selectedBookOverride = $state<string | null>(null);
	let showAllSets = $state(false);
	let searchText = $state('');
	let selectedTopics = new SvelteSet<string>();
	let selectedSetIds = new SvelteSet<Id<'game_sets'>>();

	let launching = $state(false);
	let errorMessage = $state<string | null>(null);

	const LEVEL_MATCH_ORDER = [...ESL_LEVELS].sort((a, b) => b.length - a.length);
	const resolvedCohortLevel = $derived.by(() => {
		if (cohortLevel) return cohortLevel;
		const parsed = parseEslClassName(className)?.level;
		if (parsed) return parsed;
		const lowerName = className.toLowerCase();
		return LEVEL_MATCH_ORDER.find((level) => lowerName.includes(level.toLowerCase())) ?? null;
	});
	const defaultBook = $derived(
		curriculumBookForClass({
			grade: cohortGrade,
			level: resolvedCohortLevel,
			classType
		})
	);
	const defaultBookTag = $derived(defaultBook ? defaultBook.toLowerCase() : '');
	const activeBookTag = $derived(showAllSets ? '' : (selectedBookOverride ?? defaultBookTag));

	const validActiveGroups = $derived(
		activeGroups &&
			activeGroups.length >= MIN_TEAMS &&
			activeGroups.length <= MAX_TEAMS &&
			activeGroups.every((group) => group.studentIds.length > 0)
			? activeGroups
			: null
	);

	const classSessions = $derived(classSessionsQuery.data ?? []);
	const presets = $derived(presetsQuery.data ?? []);

	const allSets = $derived.by(() => {
		const map = new SvelteMap<Id<'game_sets'>, SetSummaryItem>();

		for (const item of mySetsQuery.data ?? []) {
			map.set(item._id, {
				_id: item._id,
				title: item.title,
				tags: item.tags,
				units: item.units ?? [],
				questionCount: item.questionCount,
				isMine: true
			});
		}

		for (const item of librarySetsQuery.data ?? []) {
			if (map.has(item._id)) continue;
			map.set(item._id, {
				_id: item._id,
				title: item.title,
				tags: item.tags,
				units: item.units ?? [],
				questionCount: item.questionCount,
				isMine: false
			});
		}

		return Array.from(map.values());
	});

	const filteredSets = $derived.by(() => {
		const needle = searchText.trim().toLowerCase();
		return allSets.filter((set) => {
			if (activeBookTag !== '') {
				const matchesBook = set.tags.some((tag) => tag.trim().toLowerCase() === activeBookTag);
				if (!matchesBook) return false;
			}
			for (const topic of selectedTopics) {
				const matchesTopic = set.tags.some(
					(tag) => tag.trim().toLowerCase() === topic.trim().toLowerCase()
				);
				if (!matchesTopic) return false;
			}
			if (needle) {
				const inTitle = set.title.toLowerCase().includes(needle);
				const inUnits = formatUnitsSummary(set.units).toLowerCase().includes(needle);
				const inTags = set.tags.some(
					(tag) =>
						tag.toLowerCase().includes(needle) || formatTagLabel(tag).toLowerCase().includes(needle)
				);
				if (!inTitle && !inUnits && !inTags) return false;
			}
			return true;
		});
	});

	const selectedSets = $derived(allSets.filter((set) => selectedSetIds.has(set._id)));
	const selectedTotalQuestions = $derived(
		selectedSets.reduce((sum, set) => sum + set.questionCount, 0)
	);

	const setsLoading = $derived(mySetsQuery.isLoading || librarySetsQuery.isLoading);

	function buildLaunchTeams() {
		if (validActiveGroups && useClassroomGroups) {
			const teams = validActiveGroups.map((group, index) => ({
				id: group.id,
				name: group.name,
				mascotId: ARCADE_MASCOTS[index % ARCADE_MASCOTS.length].id,
				color: group.color
			}));
			const teamRosters = validActiveGroups.map((group) => ({
				teamId: group.id,
				memberStudentIds: [...group.studentIds],
				memberNames: group.studentIds.map((id) => labelByStudentId.get(id) ?? 'Student')
			}));
			return { teams, teamRosters };
		}

		const count = Math.max(MIN_TEAMS, Math.min(MAX_TEAMS, standaloneTeamCount));
		const teams = Array.from({ length: count }, (_, index) => {
			const mascot = ARCADE_MASCOTS[index % ARCADE_MASCOTS.length];
			return {
				id: `team-${index + 1}`,
				name: DEFAULT_TEAM_NAMES[index] ?? `Team ${index + 1}`,
				mascotId: mascot.id,
				color: mascot.color
			};
		});
		return { teams, teamRosters: undefined };
	}

	function toggleSetSelection(setId: Id<'game_sets'>) {
		if (selectedSetIds.has(setId)) {
			selectedSetIds.delete(setId);
		} else {
			selectedSetIds.add(setId);
		}
	}

	async function launchPreset(preset: (typeof presets)[number]) {
		if (preset.totalQuestions === 0 || launching) return;
		launching = true;
		errorMessage = null;
		try {
			const { teams, teamRosters } = buildLaunchTeams();
			const boardSize = clampBoardSize(preset.config.boardSize, preset.totalQuestions);
			const config: BrawlArenaConfig = {
				...preset.config,
				boardSize,
				defaultTeamCount: teams.length
			};
			const sessionId = await client.mutation(api.games.sessions.launchSession, {
				title: preset.title,
				templateId: preset.templateId,
				sourceSetIds: [...preset.setIds],
				presetId: preset._id,
				eslClassId: classId,
				config,
				teams,
				...(teamRosters ? { teamRosters } : {})
			});
			await goto(`/esl/games/play/${sessionId}`);
		} catch (error) {
			errorMessage = error instanceof Error ? error.message : 'Could not launch preset.';
		} finally {
			launching = false;
		}
	}

	async function launchFromSets(setsToLaunch: readonly SetSummaryItem[]) {
		if (setsToLaunch.length === 0 || launching) return;
		const totalQuestions = setsToLaunch.reduce((sum, set) => sum + set.questionCount, 0);
		if (totalQuestions === 0) return;

		launching = true;
		errorMessage = null;
		try {
			const { teams, teamRosters } = buildLaunchTeams();
			const boardSize = computeFairDefaultBoardSize(teams.length, totalQuestions);
			const config: BrawlArenaConfig = {
				...DEFAULT_BRAWL_CONFIG,
				boardSize,
				defaultTeamCount: teams.length
			};
			const title =
				setsToLaunch.length === 1
					? setsToLaunch[0].title
					: `${className} Review (${setsToLaunch.length} sets)`;

			const sessionId = await client.mutation(api.games.sessions.launchSession, {
				title,
				templateId: 'brawl_arena',
				sourceSetIds: setsToLaunch.map((set) => set._id),
				eslClassId: classId,
				config,
				teams,
				...(teamRosters ? { teamRosters } : {})
			});
			await goto(`/esl/games/play/${sessionId}`);
		} catch (error) {
			errorMessage = error instanceof Error ? error.message : 'Could not launch Brawl Arena.';
		} finally {
			launching = false;
		}
	}

	function handleWindowKeydown(event: KeyboardEvent) {
		if (event.code === 'Escape') {
			event.preventDefault();
			onClose();
		}
	}
</script>

<svelte:window onkeydown={handleWindowKeydown} />

<div class="fixed inset-0 z-50 flex justify-end bg-slate-950/60 backdrop-blur-xs">
	<button
		type="button"
		class="min-w-0 flex-1 cursor-default"
		aria-label="Close games drawer"
		onclick={onClose}
	></button>

	<div
		role="dialog"
		aria-modal="true"
		aria-label="Classroom Review Games"
		data-testid="classroom.games-overlay"
		class="flex h-full w-full max-w-xl flex-col border-l border-slate-800 bg-slate-950 text-white shadow-2xl"
	>
		<!-- Header -->
		<header
			class="flex shrink-0 items-center justify-between gap-3 border-b border-slate-800 px-5 py-4"
		>
			<div class="flex min-w-0 items-center gap-2.5">
				<Gamepad2 class="size-6 shrink-0 text-amber-400" aria-hidden="true" />
				<div class="min-w-0">
					<h2 class="truncate text-lg font-bold">Classroom Review Games</h2>
					<p class="truncate text-xs text-slate-400">
						{className}{#if defaultBook}
							{' '}· {defaultBook}{/if}
					</p>
				</div>
			</div>

			<button
				type="button"
				class="inline-flex size-10 shrink-0 touch-manipulation items-center justify-center rounded-lg border border-slate-700 bg-slate-900 text-slate-200 transition-colors select-none hover:bg-slate-800 hover:text-white"
				aria-label="Close classroom review games"
				onclick={onClose}
			>
				<X class="size-5" aria-hidden="true" />
			</button>
		</header>

		<!-- Scrollable Body -->
		<div class="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4">
			{#if errorMessage}
				<div
					role="alert"
					class="flex items-center justify-between gap-3 rounded-xl border border-rose-500/60 bg-rose-950/75 px-3.5 py-2.5 text-sm text-rose-100"
				>
					<div class="flex items-center gap-2">
						<AlertCircle class="size-4 shrink-0 text-rose-400" aria-hidden="true" />
						<span>{errorMessage}</span>
					</div>
					<button
						type="button"
						class="inline-flex size-7 items-center justify-center rounded hover:bg-rose-900/80"
						aria-label="Dismiss error"
						onclick={() => (errorMessage = null)}
					>
						<X class="size-4" aria-hidden="true" />
					</button>
				</div>
			{/if}

			<!-- Team Source Banner -->
			<section class="rounded-2xl border border-slate-800 bg-slate-900/75 p-4">
				<div class="flex items-center gap-2 text-sm font-bold text-slate-100">
					<Users class="size-4 text-emerald-400" aria-hidden="true" />
					<span>Teams for Next Game</span>
				</div>

				{#if validActiveGroups}
					<label
						class="mt-3 flex cursor-pointer items-center gap-2.5 rounded-xl border border-slate-700 bg-slate-950/75 px-3 py-2.5 text-sm font-medium text-slate-100 select-none hover:bg-slate-900"
					>
						<input
							type="checkbox"
							bind:checked={useClassroomGroups}
							data-testid="classroom.games.use-groups"
							class="size-4 accent-emerald-500"
						/>
						<span>Use today's classroom teams ({validActiveGroups.length} teams)</span>
					</label>

					{#if useClassroomGroups}
						<div class="mt-2.5 flex flex-wrap gap-1.5">
							{#each validActiveGroups as group (group.id)}
								<span
									class="inline-flex items-center gap-1.5 rounded-full border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs font-semibold text-slate-200"
								>
									<span
										class="size-2.5 shrink-0 rounded-full"
										style:background-color={group.color}
										aria-hidden="true"
									></span>
									<span>{group.name}</span>
									<span class="font-mono text-slate-400">{group.studentIds.length}</span>
								</span>
							{/each}
						</div>
					{/if}
				{/if}

				{#if !validActiveGroups || !useClassroomGroups}
					<div class="mt-3 flex flex-wrap items-center justify-between gap-3">
						<span class="text-xs text-slate-400">
							{validActiveGroups
								? 'Standalone teams (no student rosters linked)'
								: `No ${MIN_TEAMS}–${MAX_TEAMS} classroom groups active. Using standalone teams.`}
						</span>
						<div
							class="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 px-2 py-1"
						>
							<button
								type="button"
								class="inline-flex size-8 touch-manipulation items-center justify-center rounded-lg text-slate-200 select-none hover:bg-slate-800 disabled:opacity-40"
								aria-label="Decrease team count"
								disabled={standaloneTeamCount <= MIN_TEAMS}
								onclick={() => (standaloneTeamCount = Math.max(MIN_TEAMS, standaloneTeamCount - 1))}
							>
								<Minus class="size-4" aria-hidden="true" />
							</button>
							<span class="w-16 text-center font-mono text-sm font-bold text-white">
								{standaloneTeamCount} teams
							</span>
							<button
								type="button"
								class="inline-flex size-8 touch-manipulation items-center justify-center rounded-lg text-slate-200 select-none hover:bg-slate-800 disabled:opacity-40"
								aria-label="Increase team count"
								disabled={standaloneTeamCount >= MAX_TEAMS}
								onclick={() => (standaloneTeamCount = Math.min(MAX_TEAMS, standaloneTeamCount + 1))}
							>
								<Plus class="size-4" aria-hidden="true" />
							</button>
						</div>
					</div>
				{/if}
			</section>

			<!-- Paused / Recent Class Sessions -->
			{#if classSessions.length > 0}
				<section class="space-y-2.5">
					<h3 class="text-xs font-bold tracking-wider text-slate-400 uppercase">
						Paused &amp; Recent Class Sessions
					</h3>
					<div class="space-y-2">
						{#each classSessions as session (session._id)}
							<div
								class="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/65 px-3.5 py-2.5"
							>
								<div class="min-w-0 flex-1">
									<div class="truncate text-sm font-bold text-white">{session.title}</div>
									<div class="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]">
										<span
											class="rounded-full px-2 py-0.5 font-semibold {session.status === 'active'
												? 'bg-amber-500/20 text-amber-200'
												: 'bg-slate-800 text-slate-300'}"
										>
											{session.status === 'active' ? 'Paused / Active' : 'Finished'}
										</span>
										<span class="text-slate-400">{session.teamCount} teams</span>
										{#if session.hasRosters}
											<span
												class="rounded-full bg-emerald-500/20 px-2 py-0.5 font-semibold text-emerald-200"
											>
												Teams linked
											</span>
										{/if}
									</div>
								</div>

								<button
									type="button"
									onclick={() => void goto(`/esl/games/play/${session._id}`)}
									class="inline-flex min-h-9 shrink-0 touch-manipulation items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-bold text-white transition-colors select-none hover:bg-slate-700"
								>
									<Play class="size-3.5" aria-hidden="true" />
									<span>{session.status === 'active' ? 'Resume' : 'Open'}</span>
								</button>
							</div>
						{/each}
					</div>
				</section>
			{/if}

			<!-- Saved Presets -->
			{#if presets.length > 0}
				<section class="space-y-2.5">
					<h3 class="text-xs font-bold tracking-wider text-slate-400 uppercase">Saved Presets</h3>
					<div class="space-y-2">
						{#each presets as preset (preset._id)}
							<div
								class="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/65 px-3.5 py-2.5"
							>
								<div class="min-w-0 flex-1">
									<div class="truncate text-sm font-bold text-white">{preset.title}</div>
									<p class="mt-0.5 text-xs text-slate-400">
										{preset.totalQuestions} question{preset.totalQuestions === 1 ? '' : 's'}
										{#if preset.missingCount > 0}
											· {preset.missingCount} unavailable
										{/if}
									</p>
								</div>

								<button
									type="button"
									disabled={preset.totalQuestions === 0 || launching}
									onclick={() => void launchPreset(preset)}
									class="inline-flex min-h-9 shrink-0 touch-manipulation items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-black text-slate-950 transition-colors select-none hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-40"
								>
									<Swords class="size-3.5" aria-hidden="true" />
									<span>Launch</span>
								</button>
							</div>
						{/each}
					</div>
				</section>
			{/if}

			<!-- Question Sets -->
			<section class="space-y-3">
				<div class="flex flex-wrap items-center justify-between gap-2">
					<h3 class="text-xs font-bold tracking-wider text-slate-400 uppercase">
						Question Sets
						{#if activeBookTag}
							<span class="ml-1 font-medium text-emerald-300 normal-case">
								For {formatTagLabel(activeBookTag)}
							</span>
						{:else}
							<span class="ml-1 font-medium text-slate-400 normal-case">All books</span>
						{/if}
					</h3>

					<label
						class="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-200 select-none hover:bg-slate-800"
					>
						<input
							type="checkbox"
							checked={showAllSets}
							onchange={(event) => {
								const next = event.currentTarget.checked;
								showAllSets = next;
								if (!next && selectedBookOverride === '') {
									selectedBookOverride = null;
								}
							}}
							data-testid="classroom.games.show-all"
							class="size-3.5 accent-amber-400"
						/>
						<span>Show all sets</span>
					</label>
				</div>

				<div class="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,12rem)]">
					<div class="relative">
						<Search
							class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400"
							aria-hidden="true"
						/>
						<input
							type="search"
							bind:value={searchText}
							placeholder="Search by title, unit, or tag…"
							aria-label="Search question sets"
							class="w-full rounded-xl border border-slate-700 bg-slate-900 py-2 pr-3 pl-9 text-sm text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
						/>
					</div>

					<select
						aria-label="Filter question sets by book"
						data-testid="classroom.games.book-filter"
						value={activeBookTag}
						onchange={(event) => {
							const value = event.currentTarget.value;
							if (value === '') {
								showAllSets = true;
								selectedBookOverride = '';
							} else {
								showAllSets = false;
								selectedBookOverride = value;
							}
						}}
						class="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
					>
						<option value="">All books</option>
						{#each CURRICULUM_BOOK_GROUPS as group (group.label)}
							<optgroup label={group.label}>
								{#each group.books as book (book)}
									<option value={book.toLowerCase()}>{book}</option>
								{/each}
							</optgroup>
						{/each}
					</select>
				</div>

				<div class="flex flex-wrap items-center gap-1.5">
					{#each PRESET_TOPIC_LABELS as label (label)}
						{@const key = label.toLowerCase()}
						{@const active = selectedTopics.has(key)}
						<button
							type="button"
							aria-pressed={active}
							data-testid={`classroom.games.topic-${key.replace(/[^a-z0-9]+/g, '-')}`}
							onclick={() => {
								if (selectedTopics.has(key)) {
									selectedTopics.delete(key);
								} else {
									selectedTopics.add(key);
								}
							}}
							class="rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors select-none {active
								? 'border-sky-400 bg-sky-500/25 text-sky-100'
								: 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800 hover:text-white'}"
						>
							{label}
						</button>
					{/each}
				</div>

				{#if selectedSets.length > 0}
					<div
						class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/40 bg-amber-500/10 px-3.5 py-2.5"
					>
						<span class="text-xs font-semibold text-amber-200">
							{selectedSets.length} set{selectedSets.length === 1 ? '' : 's'} ·
							{selectedTotalQuestions} question{selectedTotalQuestions === 1 ? '' : 's'}
						</span>
						<button
							type="button"
							disabled={selectedTotalQuestions === 0 || launching}
							onclick={() => void launchFromSets(selectedSets)}
							class="inline-flex min-h-9 touch-manipulation items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-1.5 text-xs font-black text-slate-950 transition-colors select-none hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-40"
						>
							<Swords class="size-3.5" aria-hidden="true" />
							<span>
								Launch Brawl Arena ({selectedSets.length} set{selectedSets.length === 1 ? '' : 's'})
							</span>
						</button>
					</div>
				{/if}

				{#if setsLoading}
					<div
						class="rounded-xl border border-slate-800 bg-slate-900/40 px-4 py-6 text-center text-sm text-slate-400"
					>
						Loading question sets…
					</div>
				{:else if filteredSets.length === 0}
					<div
						class="rounded-xl border border-dashed border-slate-700 bg-slate-900/30 px-4 py-6 text-center text-sm text-slate-400"
					>
						{#if activeBookTag}
							No question sets tagged "{formatTagLabel(activeBookTag)}". Switch book or toggle "Show
							all sets".
						{:else}
							No matching question sets.
						{/if}
					</div>
				{:else}
					<div class="space-y-2">
						{#each filteredSets as set (set._id)}
							{@const checked = selectedSetIds.has(set._id)}
							{@const unitSummary = formatUnitsSummary(set.units)}
							<div
								class="flex items-start justify-between gap-3 rounded-xl border px-3 py-2.5 transition-colors {checked
									? 'border-amber-400/60 bg-amber-500/10'
									: 'border-slate-800 bg-slate-900/60 hover:border-slate-700'}"
							>
								<label class="flex min-w-0 flex-1 cursor-pointer items-start gap-2.5 select-none">
									<input
										type="checkbox"
										{checked}
										onchange={() => toggleSetSelection(set._id)}
										class="mt-0.5 size-4 shrink-0 accent-amber-400"
									/>
									<span class="min-w-0 flex-1">
										<span class="block truncate text-sm font-bold text-white">{set.title}</span>
										<span
											class="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400"
										>
											<span class="font-mono text-slate-300">{set.questionCount} Q</span>
											{#if unitSummary}
												<span class="rounded bg-slate-800 px-1.5 py-0.5 font-medium text-slate-200">
													{unitSummary}
												</span>
											{/if}
											{#each set.tags as tag (tag)}
												<span
													class="rounded px-1.5 py-0.5 font-medium {isPresetBookTag(tag)
														? 'bg-emerald-950/90 text-emerald-200'
														: isPresetTopicTag(tag)
															? 'bg-sky-950/90 text-sky-200'
															: 'bg-slate-800 text-slate-300'}"
												>
													{formatTagLabel(tag)}
												</span>
											{/each}
											{#if !set.isMine}
												<span
													class="rounded bg-blue-950/80 px-1.5 py-0.5 font-medium text-blue-200"
												>
													Library
												</span>
											{/if}
										</span>
									</span>
								</label>

								<button
									type="button"
									disabled={set.questionCount === 0 || launching}
									onclick={() => void launchFromSets([set])}
									class="inline-flex min-h-9 shrink-0 touch-manipulation items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white transition-colors select-none hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-40"
								>
									<Play class="size-3.5" aria-hidden="true" />
									<span>Play</span>
								</button>
							</div>
						{/each}
					</div>
				{/if}
			</section>
		</div>

		<!-- Footer -->
		<footer
			class="flex shrink-0 items-center justify-between gap-3 border-t border-slate-800 bg-slate-950 px-5 py-3"
		>
			<a
				href="/esl/games"
				class="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-300 hover:text-amber-200"
			>
				<span>Open full Games Hub</span>
				<ExternalLink class="size-3.5" aria-hidden="true" />
			</a>

			<button
				type="button"
				onclick={onClose}
				class="min-h-9 touch-manipulation rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-slate-200 select-none hover:bg-slate-800"
			>
				Close
			</button>
		</footer>
	</div>
</div>
