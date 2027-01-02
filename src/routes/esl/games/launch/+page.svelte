<script lang="ts">
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { SvelteMap } from 'svelte/reactivity';
	import { useConvexClient } from 'convex-svelte';
	import { api } from '$convex/_generated/api';
	import type { Id } from '$convex/_generated/dataModel';
	import {
		AVAILABLE_BRAWL_MINI_GAMES,
		clampBoardSize,
		computeFairDefaultBoardSize,
		MAX_BOARD_SIZE,
		MAX_TEAMS,
		MIN_BOARD_SIZE,
		MIN_TEAMS
	} from '$convex/shared/games/brawl_arena';
	import { DEFAULT_ROAD_RUNNER_CONFIG } from '$convex/shared/games/road_runner';
	import {
		BOSS_BATTLE_HERO_IDS,
		BOSS_BATTLE_HERO_META,
		DEFAULT_BOSS_BATTLE_CONFIG,
		isBossBattleHeroId
	} from '$convex/shared/games/boss_battle';
	import {
		BRAWL_MINI_GAME_META,
		isBossBattleConfig,
		isBrawlArenaConfig,
		isRoadRunnerConfig,
		type BossBattleConfig,
		type BossBattleDifficulty,
		type BossBattleShieldMax,
		type BrawlArenaConfig,
		type BrawlMiniGameId,
		type BrawlTimerOverrideSec,
		type GameConfig,
		type GameTemplateId,
		type RoadRunnerConfig,
		type RoadRunnerDiceColor,
		type RoadRunnerGameClockMin,
		type RoadRunnerTrapLimit
	} from '$convex/shared/games/types';
	import {
		formatTagLabel,
		formatUnitsSummary,
		isPresetBookTag
	} from '$convex/shared/games/curriculum';
	import { getTemplateLabel, listGameTemplates } from '$lib/games/templates';
	import { parseWholeNumberInRange } from '$lib/games/number-input';
	import { BRAWL_ASSETS } from '$lib/games/brawl-assets';
	import { getRoadRunnerDiceFaceUrl, ROAD_RUNNER_ASSETS } from '$lib/games/road-runner-assets';
	import { BOSS_BATTLE_ASSETS } from '$lib/games/boss-battle-assets';
	import { ARCADE_MASCOTS, DEFAULT_TEAM_NAMES } from '$lib/games/mascots';
	import { e2eTagFromUrl } from '$lib/e2e-tag';
	import { useEslQuery } from '$lib/esl/auth.svelte';
	import MascotAvatar from '$lib/components/games/MascotAvatar.svelte';
	import BossBattleHeroAvatar from '$lib/components/games/boss-battle/BossBattleHeroAvatar.svelte';
	import { ArrowLeft, Play, Plus, Trash2 } from '@lucide/svelte';
	import { Button } from '$lib/components/ui/button';
	import * as Card from '$lib/components/ui/card';
	import { Badge } from '$lib/components/ui/badge';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';

	const client = useConvexClient();
	const templates = listGameTemplates();
	const ROAD_RUNNER_TEAM_COLORS = [
		'#ef4444',
		'#3b82f6',
		'#10b981',
		'#f59e0b',
		'#8b5cf6',
		'#ec4899',
		'#06b6d4',
		'#f97316',
		'#64748b',
		'#d946ef',
		'#84cc16',
		'#6366f1',
		'#eab308'
	] as const;

	const mySetsQuery = useEslQuery(api.games.sets.listMySets, () => ({}));
	const librarySetsQuery = useEslQuery(api.games.sets.listLibrarySets, () => ({}));
	const presetsQuery = useEslQuery(api.games.presets.listMyPresets, () => ({}));
	const classesQuery = useEslQuery(api.esl.seating.listClassroomClasses, () => ({
		scope: 'mine' as const,
		includeArchived: false
	}));

	const allSets = $derived.by(() => {
		const map = new SvelteMap<string, NonNullable<typeof mySetsQuery.data>[number]>();
		for (const s of mySetsQuery.data ?? []) map.set(s._id, s);
		for (const s of librarySetsQuery.data ?? []) map.set(s._id, s);
		return [...map.values()];
	});

	type LaunchTimerMode = 'per_question' | 'off' | '15' | '30' | '60';

	function timerModeFromConfig(timerSec: BrawlTimerOverrideSec | undefined): LaunchTimerMode {
		switch (timerSec) {
			case undefined:
				return 'per_question';
			case 0:
				return 'off';
			case 15:
				return '15';
			case 30:
				return '30';
			case 60:
				return '60';
		}
	}

	function configTimerSecFromMode(mode: LaunchTimerMode): BrawlTimerOverrideSec | undefined {
		switch (mode) {
			case 'per_question':
				return undefined;
			case 'off':
				return 0;
			case '15':
				return 15;
			case '30':
				return 30;
			case '60':
				return 60;
		}
	}

	function setTrapLimit(value: string) {
		const parsed = Number(value);
		if (parsed === 0 || parsed === 4 || parsed === 6 || parsed === 8) rrTrapLimit = parsed;
	}

	function setDiceColor(value: string) {
		if (value === 'green' || value === 'pink' || value === 'cyan') rrDiceColor = value;
	}

	function setGameClockMin(value: string) {
		const parsed = Number(value);
		if (parsed === 0 || parsed === 5 || parsed === 10 || parsed === 15 || parsed === 20) {
			rrGameClockMin = parsed;
		}
	}

	function setBossDifficulty(value: string) {
		if (value === 'quick' || value === 'standard' || value === 'epic') bbDifficulty = value;
	}

	function setBossShieldMax(value: string) {
		const parsed = Number(value);
		if (parsed === 0 || parsed === 3 || parsed === 5 || parsed === 7) bbShieldMax = parsed;
	}

	function selectTeamColor(teamIdx: number, color: string) {
		teams = teams.map((t, i) => (i === teamIdx ? { ...t, color } : t));
	}

	let templateId = $state<GameTemplateId>('brawl_arena');
	let sessionTitle = $state('');
	let selectedSetIds = $state<Id<'game_sets'>[]>([]);
	let customBoardSize = $state<string | null>(null);
	let tileLabelMode = $state<'numbers' | 'grid'>('numbers');
	let chaosEnabled = $state(true);
	let timerMode = $state<LaunchTimerMode>('per_question');
	let enabledMiniGames = $state<BrawlMiniGameId[]>([...AVAILABLE_BRAWL_MINI_GAMES]);
	let rrTrapLimit = $state<RoadRunnerTrapLimit>(DEFAULT_ROAD_RUNNER_CONFIG.trapLimit);
	let rrDiceColor = $state<RoadRunnerDiceColor>(DEFAULT_ROAD_RUNNER_CONFIG.diceColor);
	let rrRecycleQuestions = $state<boolean>(DEFAULT_ROAD_RUNNER_CONFIG.recycleQuestions);
	let rrGameClockMin = $state<RoadRunnerGameClockMin>(DEFAULT_ROAD_RUNNER_CONFIG.gameClockMin);
	let rrTacoTimeEnabled = $state<boolean>(DEFAULT_ROAD_RUNNER_CONFIG.tacoTimeEnabled);
	let bbDifficulty = $state<BossBattleDifficulty>(DEFAULT_BOSS_BATTLE_CONFIG.difficulty);
	let bbShieldMax = $state<BossBattleShieldMax>(DEFAULT_BOSS_BATTLE_CONFIG.shieldMax);
	let bbEnrageEnabled = $state<boolean>(DEFAULT_BOSS_BATTLE_CONFIG.enrageEnabled);
	let bbRecycleQuestions = $state<boolean>(DEFAULT_BOSS_BATTLE_CONFIG.recycleQuestions);
	let eslClassId = $state<string>('');
	let saveAsPreset = $state(false);
	let presetTitle = $state('');
	let launching = $state(false);
	let error = $state('');

	let teams = $state(
		Array.from({ length: 4 }, (_, idx) => ({
			id: `team-${idx + 1}`,
			name: DEFAULT_TEAM_NAMES[idx],
			mascotId: ARCADE_MASCOTS[idx].id,
			color: ARCADE_MASCOTS[idx].color
		}))
	);

	let prefilled = $state(false);
	let loadedPresetId = $state<Id<'game_presets'> | undefined>(undefined);
	let droppedPresetSets = $state(0);
	let brawlBgFailed = $state(false);
	let brawlWordmarkFailed = $state(false);

	$effect(() => {
		if (prefilled) return;
		const paramSetId = page.url.searchParams.get('setId') as Id<'game_sets'> | null;
		const paramPresetId = page.url.searchParams.get('presetId') as Id<'game_presets'> | null;

		if (paramPresetId && presetsQuery.data) {
			const preset = presetsQuery.data.find((p) => p._id === paramPresetId);
			if (preset) {
				prefilled = true;
				loadedPresetId = preset._id;
				sessionTitle = preset.title;
				templateId = preset.templateId;
				const missingSets = preset.sets.filter((s) => s.missing);
				droppedPresetSets = missingSets.length;
				selectedSetIds = preset.sets.filter((s) => !s.missing).map((s) => s._id);
				if (isBossBattleConfig(preset.config)) {
					bbDifficulty = preset.config.difficulty;
					bbShieldMax = preset.config.shieldMax;
					bbEnrageEnabled = preset.config.enrageEnabled;
					bbRecycleQuestions = preset.config.recycleQuestions;
					timerMode = timerModeFromConfig(preset.config.timerSec);
					setTeamCount(preset.config.defaultTeamCount);
				} else if (isRoadRunnerConfig(preset.config)) {
					rrTrapLimit = preset.config.trapLimit;
					rrDiceColor = preset.config.diceColor;
					rrRecycleQuestions = preset.config.recycleQuestions;
					rrGameClockMin = preset.config.gameClockMin;
					rrTacoTimeEnabled = preset.config.tacoTimeEnabled;
					timerMode = timerModeFromConfig(preset.config.timerSec);
					setTeamCount(preset.config.defaultTeamCount);
				} else if (isBrawlArenaConfig(preset.config)) {
					customBoardSize = String(preset.config.boardSize);
					tileLabelMode = preset.config.tileLabelMode;
					chaosEnabled = preset.config.chaosEnabled;
					timerMode = timerModeFromConfig(preset.config.timerSec);
					enabledMiniGames = preset.config.enabledMiniGames.filter((id) =>
						AVAILABLE_BRAWL_MINI_GAMES.includes(id)
					);
					if (enabledMiniGames.length === 0) enabledMiniGames = [...AVAILABLE_BRAWL_MINI_GAMES];
					setTeamCount(preset.config.defaultTeamCount);
				}
			}
			return;
		}
		if (paramSetId) {
			prefilled = true;
			selectedSetIds = [paramSetId];
		}
	});

	const availableQuestions = $derived(
		allSets
			.filter((s) => selectedSetIds.includes(s._id))
			.reduce((sum, s) => sum + s.questionCount, 0)
	);
	const fairDefaultBoardSize = $derived(
		computeFairDefaultBoardSize(teams.length, availableQuestions)
	);
	const displayedBoardSize = $derived(customBoardSize ?? fairDefaultBoardSize);

	function toggleSet(setId: Id<'game_sets'>) {
		if (selectedSetIds.includes(setId)) {
			selectedSetIds = selectedSetIds.filter((id) => id !== setId);
		} else {
			selectedSetIds = [...selectedSetIds, setId];
		}
	}

	function toggleMiniGame(id: BrawlMiniGameId) {
		if (enabledMiniGames.includes(id)) {
			if (enabledMiniGames.length > 1) {
				enabledMiniGames = enabledMiniGames.filter((m) => m !== id);
			}
		} else {
			enabledMiniGames = [...enabledMiniGames, id];
		}
	}

	function selectTemplate(next: GameTemplateId) {
		templateId = next;
		if (next === 'boss_battle') {
			teams = teams.map((t, idx) => {
				if (isBossBattleHeroId(t.mascotId)) return t;
				const heroId = BOSS_BATTLE_HERO_IDS[idx % BOSS_BATTLE_HERO_IDS.length];
				return { ...t, mascotId: heroId, color: BOSS_BATTLE_HERO_META[heroId].color };
			});
		} else if (next === 'brawl_arena') {
			teams = teams.map((t, idx) => {
				if (!isBossBattleHeroId(t.mascotId)) return t;
				const mascot = ARCADE_MASCOTS[idx % ARCADE_MASCOTS.length];
				return { ...t, mascotId: mascot.id, color: mascot.color };
			});
		}
	}

	function selectHero(teamIdx: number, heroId: string) {
		if (!isBossBattleHeroId(heroId)) return;
		teams = teams.map((t, i) =>
			i === teamIdx ? { ...t, mascotId: heroId, color: BOSS_BATTLE_HERO_META[heroId].color } : t
		);
	}

	function setTeamCount(count: number) {
		const clamped = Math.min(MAX_TEAMS, Math.max(MIN_TEAMS, count));
		if (clamped > teams.length) {
			const extra = Array.from({ length: clamped - teams.length }, (_, offset) => {
				const idx = teams.length + offset;
				if (templateId === 'boss_battle') {
					const heroId = BOSS_BATTLE_HERO_IDS[idx % BOSS_BATTLE_HERO_IDS.length];
					return {
						id: `team-${idx + 1}`,
						name: DEFAULT_TEAM_NAMES[idx % DEFAULT_TEAM_NAMES.length],
						mascotId: heroId,
						color: BOSS_BATTLE_HERO_META[heroId].color
					};
				}
				const mascot = ARCADE_MASCOTS[idx % ARCADE_MASCOTS.length];
				return {
					id: `team-${idx + 1}`,
					name: DEFAULT_TEAM_NAMES[idx % DEFAULT_TEAM_NAMES.length],
					mascotId: mascot.id,
					color: mascot.color
				};
			});
			teams = [...teams, ...extra];
		} else if (clamped < teams.length) {
			teams = teams.slice(0, clamped);
		}
	}

	function selectMascot(teamIdx: number, mascotId: string) {
		const mascot = ARCADE_MASCOTS.find((m) => m.id === mascotId);
		if (!mascot) return;
		teams = teams.map((t, i) =>
			i === teamIdx ? { ...t, mascotId: mascot.id, color: mascot.color } : t
		);
	}

	async function handleLaunch(event: SubmitEvent) {
		event.preventDefault();
		error = '';
		if (selectedSetIds.length === 0) {
			error = 'Select at least one question set.';
			return;
		}
		if (availableQuestions === 0) {
			error = 'Selected sets have no questions yet.';
			return;
		}

		launching = true;
		try {
			const e2eTag = e2eTagFromUrl();
			const timerOverride = configTimerSecFromMode(timerMode);
			let config: GameConfig;
			if (templateId === 'boss_battle') {
				const bossConfig: BossBattleConfig = {
					templateId: 'boss_battle',
					difficulty: bbDifficulty,
					shieldMax: bbShieldMax,
					enrageEnabled: bbEnrageEnabled,
					recycleQuestions: bbRecycleQuestions,
					...(timerOverride !== undefined ? { timerSec: timerOverride } : {}),
					defaultTeamCount: teams.length
				};
				config = bossConfig;
			} else if (templateId === 'road_runner') {
				const roadRunnerConfig: RoadRunnerConfig = {
					templateId: 'road_runner',
					trapLimit: rrTrapLimit,
					tacoTimeEnabled: rrTacoTimeEnabled,
					recycleQuestions: rrRecycleQuestions,
					...(timerOverride !== undefined ? { timerSec: timerOverride } : {}),
					diceColor: rrDiceColor,
					gameClockMin: rrGameClockMin,
					defaultTeamCount: teams.length
				};
				config = roadRunnerConfig;
			} else {
				const parsedCustom =
					customBoardSize === null
						? null
						: parseWholeNumberInRange(customBoardSize, MIN_BOARD_SIZE, MAX_BOARD_SIZE);
				if (parsedCustom && !parsedCustom.ok) {
					error = 'Enter a whole board size between 1 and 36.';
					return;
				}
				const requestedBoardSize = parsedCustom ? parsedCustom.value : fairDefaultBoardSize;
				const effectiveBoardSize = clampBoardSize(requestedBoardSize, availableQuestions);
				const brawlConfig: BrawlArenaConfig = {
					templateId: 'brawl_arena',
					boardSize: effectiveBoardSize,
					tileLabelMode,
					enabledMiniGames,
					chaosEnabled,
					...(timerOverride !== undefined ? { timerSec: timerOverride } : {}),
					defaultTeamCount: teams.length
				};
				config = brawlConfig;
			}

			let presetId = loadedPresetId;
			if (saveAsPreset && presetTitle.trim()) {
				presetId = await client.mutation(api.games.presets.createPreset, {
					title: presetTitle.trim(),
					templateId,
					setIds: selectedSetIds,
					config,
					...(e2eTag ? { e2eTag } : {})
				});
			}

			const sessionId = await client.mutation(api.games.sessions.launchSession, {
				...(sessionTitle.trim() ? { title: sessionTitle.trim() } : {}),
				templateId,
				sourceSetIds: selectedSetIds,
				...(presetId ? { presetId } : {}),
				...(eslClassId ? { eslClassId: eslClassId as Id<'esl_classes'> } : {}),
				config,
				teams,
				...(e2eTag ? { e2eTag } : {})
			});

			await goto(`/esl/games/play/${sessionId}`);
		} catch (err) {
			error = err instanceof Error ? err.message : 'Failed to launch game.';
		} finally {
			launching = false;
		}
	}
</script>

<div class="mx-auto w-full max-w-5xl p-6 sm:p-8">
	<div class="mb-4">
		<Button variant="ghost" size="sm" href="/esl/games">
			<ArrowLeft class="size-4" />
			<span>Back to Games</span>
		</Button>
	</div>

	<h1 data-testid="launch.title" class="text-2xl font-bold text-emerald-900 dark:text-emerald-100">
		Launch Review Game
	</h1>
	<p class="text-muted-foreground mt-1 text-sm">
		Combine one or more question sets, customize teams, and start a full-screen projector session.
	</p>

	<form class="mt-6 space-y-6" onsubmit={handleLaunch}>
		{#if droppedPresetSets > 0}
			<div
				role="alert"
				data-testid="launch.missing-sets-warning"
				class="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-sm text-amber-900 dark:text-amber-200"
			>
				{droppedPresetSets} saved question set{droppedPresetSets === 1 ? ' was' : 's were'} deleted or
				unshared and could not be loaded.
			</div>
		{/if}
		<!-- Template Registry Picker -->
		<Card.Root>
			<Card.Header>
				<Card.Title class="text-base">1. Choose Game Template</Card.Title>
			</Card.Header>
			<Card.Content class="grid gap-3 sm:grid-cols-3">
				{#each templates as tpl (tpl.id)}
					<button
						type="button"
						data-testid={`launch.template-${tpl.id}`}
						class="overflow-hidden rounded-lg border p-4 text-left transition-all {templateId ===
						tpl.id
							? 'border-emerald-600 bg-emerald-500/10 ring-1 ring-emerald-600'
							: 'border-border hover:border-primary/40'}"
						onclick={() => selectTemplate(tpl.id)}
					>
						{#if tpl.id === 'brawl_arena'}
							<div
								class="relative mb-3 h-24 w-full overflow-hidden rounded-md bg-linear-to-br from-indigo-950 via-blue-900 to-slate-950"
							>
								{#if !brawlBgFailed}
									<img
										src={BRAWL_ASSETS.backgrounds.board}
										alt=""
										aria-hidden="true"
										class="size-full object-cover"
										onerror={() => {
											brawlBgFailed = true;
										}}
									/>
								{/if}
								<div
									aria-hidden="true"
									class="absolute inset-0 flex items-center justify-center bg-slate-950/35"
								>
									{#if !brawlWordmarkFailed}
										<img
											src={BRAWL_ASSETS.brand.wordmark}
											alt=""
											aria-hidden="true"
											class="h-12 object-contain drop-shadow-[0_4px_6px_rgba(0,0,0,0.85)]"
											onerror={() => {
												brawlWordmarkFailed = true;
											}}
										/>
									{:else}
										<span
											class="rounded bg-amber-400 px-3 py-1 text-sm font-black tracking-wide text-slate-950 uppercase shadow"
										>
											BRAWL ARENA
										</span>
									{/if}
								</div>
							</div>
						{:else if tpl.id === 'road_runner'}
							<div class="relative mb-3 h-24 w-full overflow-hidden rounded-md bg-amber-950">
								<img
									src={ROAD_RUNNER_ASSETS.backgrounds.map}
									alt=""
									aria-hidden="true"
									class="size-full object-cover"
								/>
								<div
									aria-hidden="true"
									class="absolute inset-0 flex items-center justify-between gap-2 bg-slate-950/20 px-4"
								>
									<img
										src={ROAD_RUNNER_ASSETS.characters.roadrunnerRunA}
										alt=""
										aria-hidden="true"
										class="h-14 object-contain drop-shadow-[0_2px_4px_rgba(0,0,0,0.75)]"
									/>
									<span
										class="rounded bg-amber-400 px-2 py-1 text-xs font-black tracking-wide text-slate-950 uppercase shadow"
									>
										ROAD RUNNER
									</span>
									<img
										src={ROAD_RUNNER_ASSETS.characters.coyoteQa}
										alt=""
										aria-hidden="true"
										class="h-16 object-contain drop-shadow-[0_2px_4px_rgba(0,0,0,0.75)]"
									/>
								</div>
							</div>
						{:else if tpl.id === 'boss_battle'}
							<div class="relative mb-3 h-24 w-full overflow-hidden rounded-md bg-stone-950">
								<img
									src={BOSS_BATTLE_ASSETS.backdrop}
									alt=""
									aria-hidden="true"
									class="size-full object-cover"
								/>
								<div
									aria-hidden="true"
									class="absolute inset-0 flex items-center justify-between gap-2 bg-stone-950/25 px-3"
								>
									<img
										src={BOSS_BATTLE_ASSETS.hero.master}
										alt=""
										aria-hidden="true"
										class="h-14 object-contain [image-rendering:pixelated]"
									/>
									<span
										class="rounded bg-amber-400 px-2 py-1 text-xs font-black tracking-wide text-slate-950 uppercase shadow"
									>
										BOSS BATTLE
									</span>
									<img
										src={BOSS_BATTLE_ASSETS.boss.master}
										alt=""
										aria-hidden="true"
										class="h-16 -scale-x-100 object-contain [image-rendering:pixelated]"
									/>
								</div>
							</div>
						{/if}
						<div class="font-semibold">{tpl.name}</div>
						<p class="text-muted-foreground mt-1 text-xs">{tpl.description}</p>
					</button>
				{/each}
			</Card.Content>
		</Card.Root>

		<!-- Multi-Set Selection -->
		<Card.Root>
			<Card.Header class="flex flex-row items-center justify-between gap-2">
				<div>
					<Card.Title class="text-base">2. Select Question Sets</Card.Title>
					<Card.Description class="text-xs">
						Mix multiple sets from My Sets and the ESL Library for unit or midterm reviews.
					</Card.Description>
				</div>
				<Badge variant="outline" data-testid="launch.question-count">
					{availableQuestions} compatible questions
				</Badge>
			</Card.Header>
			<Card.Content>
				{#if allSets.length === 0}
					<div
						data-testid="launch.empty-sets"
						class="border-border space-y-3 rounded-lg border border-dashed p-6 text-center"
					>
						<p class="text-muted-foreground text-sm">
							No question sets yet. Create a question set or browse shared sets before launching a
							game.
						</p>
						<div class="flex flex-wrap items-center justify-center gap-2">
							<Button href="/esl/games/sets/new" size="sm">
								<Plus class="size-3.5" />
								Create Question Set
							</Button>
							<Button href="/esl/games" variant="outline" size="sm">Browse ESL Library</Button>
						</div>
					</div>
				{:else}
					<div class="grid gap-2 sm:grid-cols-2">
						{#each allSets as set (set._id)}
							{const checked = $derived(selectedSetIds.includes(set._id))}
							<label
								class="flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors {checked
									? 'border-emerald-600 bg-emerald-500/5'
									: 'border-border hover:bg-muted/40'}"
							>
								<input
									type="checkbox"
									class="mt-0.5 size-4 rounded border accent-emerald-600"
									{checked}
									onchange={() => toggleSet(set._id)}
								/>
								<div class="min-w-0 flex-1">
									<div class="flex items-center justify-between gap-2">
										<span class="truncate text-sm font-medium">{set.title}</span>
										<span class="text-muted-foreground shrink-0 text-xs">
											{set.questionCount} Qs
										</span>
									</div>
									<p class="text-muted-foreground text-xs">
										By {set.authorName}
										{#if set.units.length > 0}
											· {formatUnitsSummary(set.units)}
										{/if}
										{#each set.tags.filter(isPresetBookTag) as tag (tag)}
											· {formatTagLabel(tag)}
										{/each}
									</p>
								</div>
							</label>
						{/each}
					</div>
				{/if}
			</Card.Content>
		</Card.Root>

		<!-- Brawl Arena Options -->
		<Card.Root>
			<Card.Header>
				<Card.Title class="text-base">3. Game Settings</Card.Title>
			</Card.Header>
			<Card.Content class="space-y-4">
				{#if templateId === 'brawl_arena'}
					<div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
						<div class="space-y-1.5">
							<Label for="launch-title">Session Name (optional)</Label>
							<Input
								id="launch-title"
								placeholder="e.g. G8 Midterm Period 2"
								bind:value={sessionTitle}
							/>
						</div>
						<div class="space-y-1.5">
							<Label for="launch-board-size">Board Size (tiles)</Label>
							<Input
								id="launch-board-size"
								type="number"
								min={MIN_BOARD_SIZE}
								max={MAX_BOARD_SIZE}
								value={displayedBoardSize}
								oninput={(e) => {
									customBoardSize = e.currentTarget.value;
								}}
							/>
						</div>
						<div class="space-y-1.5">
							<Label for="launch-labels">Tile Labels</Label>
							<select
								id="launch-labels"
								class="border-input bg-background h-9 w-full rounded-md border px-2 text-sm"
								bind:value={tileLabelMode}
							>
								<option value="numbers">Numbers (1, 2, 3…)</option>
								<option value="grid">Grid (A1, A2, B1…)</option>
							</select>
						</div>
						<div class="space-y-1.5">
							<Label for="launch-timer">Question Timer</Label>
							<select
								id="launch-timer"
								class="border-input bg-background h-9 w-full rounded-md border px-2 text-sm"
								bind:value={timerMode}
							>
								<option value="per_question">Per question (20s MC / 30s Open)</option>
								<option value="off">Off</option>
								<option value="15">All questions: 15s</option>
								<option value="30">All questions: 30s</option>
								<option value="60">All questions: 60s</option>
							</select>
						</div>
					</div>

					<div class="grid gap-4 sm:grid-cols-2">
						<div class="space-y-1.5">
							<Label for="launch-class">ESL Class Label (optional)</Label>
							<select
								id="launch-class"
								class="border-input bg-background h-9 w-full rounded-md border px-2 text-sm"
								bind:value={eslClassId}
							>
								<option value="">No class label</option>
								{#each classesQuery.data?.classes ?? [] as cls (cls._id)}
									<option value={cls._id}>{cls.name}</option>
								{/each}
							</select>
						</div>
						<div class="flex flex-col justify-end gap-1 pb-1">
							<label class="flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="size-4 rounded border accent-emerald-600"
									bind:checked={chaosEnabled}
								/>
								<span>Enable Chaos Events</span>
							</label>
							<p class="text-muted-foreground pl-6 text-xs">
								Adds surprise point twists like Switch Points and Lose All.
							</p>
						</div>
					</div>

					<div class="space-y-2">
						<span class="text-sm font-medium">Reward Mini-Games</span>
						<div class="grid gap-2 sm:grid-cols-2">
							{#each AVAILABLE_BRAWL_MINI_GAMES as mgId (mgId)}
								{const meta = $derived(BRAWL_MINI_GAME_META[mgId])}
								<label
									class="flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 text-sm"
								>
									<input
										type="checkbox"
										class="mt-0.5 size-4 rounded border accent-emerald-600"
										checked={enabledMiniGames.includes(mgId)}
										onchange={() => toggleMiniGame(mgId)}
									/>
									<span>
										<strong class="block text-sm">{meta.label}</strong>
										<span class="text-muted-foreground text-xs">{meta.description}</span>
									</span>
								</label>
							{/each}
						</div>
					</div>
				{:else if templateId === 'boss_battle'}
					<div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
						<div class="space-y-1.5">
							<Label for="launch-title">Session Name (optional)</Label>
							<Input id="launch-title" placeholder="e.g. G8 Boss Raid" bind:value={sessionTitle} />
						</div>
						<div class="space-y-1.5">
							<Label for="launch-timer">Question Timer</Label>
							<select
								id="launch-timer"
								class="border-input bg-background h-9 w-full rounded-md border px-2 text-sm"
								bind:value={timerMode}
							>
								<option value="per_question">Per question (20s MC / 30s Open)</option>
								<option value="off">Off</option>
								<option value="15">All questions: 15s</option>
								<option value="30">All questions: 30s</option>
								<option value="60">All questions: 60s</option>
							</select>
						</div>
						<div class="space-y-1.5">
							<Label for="launch-bb-difficulty">Boss Difficulty</Label>
							<select
								id="launch-bb-difficulty"
								class="border-input bg-background h-9 w-full rounded-md border px-2 text-sm"
								value={bbDifficulty}
								onchange={(e) => setBossDifficulty(e.currentTarget.value)}
							>
								<option value="quick">Quick (~8 hits)</option>
								<option value="standard">Standard (~12 hits)</option>
								<option value="epic">Epic (~16 hits)</option>
							</select>
						</div>
						<div class="space-y-1.5">
							<Label for="launch-bb-shields">Party Shields</Label>
							<select
								id="launch-bb-shields"
								class="border-input bg-background h-9 w-full rounded-md border px-2 text-sm"
								value={bbShieldMax}
								onchange={(e) => setBossShieldMax(e.currentTarget.value)}
							>
								<option value="3">3 shields (Tough)</option>
								<option value="5">5 shields (Classic)</option>
								<option value="7">7 shields (Forgiving)</option>
								<option value="0">Off (no party defeat)</option>
							</select>
						</div>
					</div>

					<div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
						<div class="space-y-1.5">
							<Label for="launch-class">ESL Class Label (optional)</Label>
							<select
								id="launch-class"
								class="border-input bg-background h-9 w-full rounded-md border px-2 text-sm"
								bind:value={eslClassId}
							>
								<option value="">No class label</option>
								{#each classesQuery.data?.classes ?? [] as cls (cls._id)}
									<option value={cls._id}>{cls.name}</option>
								{/each}
							</select>
						</div>
						<div class="space-y-1.5">
							<Label for="launch-bb-deck-mode">Question Deck Mode</Label>
							<select
								id="launch-bb-deck-mode"
								class="border-input bg-background h-9 w-full rounded-md border px-2 text-sm"
								value={bbRecycleQuestions ? 'true' : 'false'}
								onchange={(e) => (bbRecycleQuestions = e.currentTarget.value === 'true')}
							>
								<option value="false">End when deck finishes</option>
								<option value="true">Recycle questions until KO</option>
							</select>
						</div>
						<div class="flex items-end pb-1">
							<label class="flex cursor-pointer items-center gap-2 text-sm">
								<input
									id="launch-bb-enrage"
									type="checkbox"
									class="size-4 rounded border accent-emerald-600"
									bind:checked={bbEnrageEnabled}
								/>
								<span>50% HP Enrage Phase</span>
							</label>
						</div>
					</div>
				{:else}
					<div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
						<div class="space-y-1.5">
							<Label for="launch-title">Session Name (optional)</Label>
							<Input
								id="launch-title"
								placeholder="e.g. G8 Midterm Period 2"
								bind:value={sessionTitle}
							/>
						</div>
						<div class="space-y-1.5">
							<Label for="launch-timer">Question Timer</Label>
							<select
								id="launch-timer"
								class="border-input bg-background h-9 w-full rounded-md border px-2 text-sm"
								bind:value={timerMode}
							>
								<option value="per_question">Per question (20s MC / 30s Open)</option>
								<option value="off">Off</option>
								<option value="15">All questions: 15s</option>
								<option value="30">All questions: 30s</option>
								<option value="60">All questions: 60s</option>
							</select>
						</div>
						<div class="space-y-1.5">
							<Label for="launch-rr-trap-limit">Trap Limit to End Game</Label>
							<select
								id="launch-rr-trap-limit"
								class="border-input bg-background h-9 w-full rounded-md border px-2 text-sm"
								value={rrTrapLimit}
								onchange={(e) => setTrapLimit(e.currentTarget.value)}
							>
								<option value="6">6 traps (Classic)</option>
								<option value="4">4 traps (Quick)</option>
								<option value="8">8 traps (Long)</option>
								<option value="0">No trap game-over (traps still active)</option>
							</select>
						</div>
						<div class="space-y-1.5">
							<Label for="launch-rr-clock">Optional Game Clock</Label>
							<select
								id="launch-rr-clock"
								class="border-input bg-background h-9 w-full rounded-md border px-2 text-sm"
								value={rrGameClockMin}
								onchange={(e) => setGameClockMin(e.currentTarget.value)}
							>
								<option value="0">Off</option>
								<option value="5">5 minutes</option>
								<option value="10">10 minutes</option>
								<option value="15">15 minutes</option>
								<option value="20">20 minutes</option>
							</select>
						</div>
					</div>

					<div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
						<div class="space-y-1.5">
							<Label for="launch-class">ESL Class Label (optional)</Label>
							<select
								id="launch-class"
								class="border-input bg-background h-9 w-full rounded-md border px-2 text-sm"
								bind:value={eslClassId}
							>
								<option value="">No class label</option>
								{#each classesQuery.data?.classes ?? [] as cls (cls._id)}
									<option value={cls._id}>{cls.name}</option>
								{/each}
							</select>
						</div>
						<div class="space-y-1.5">
							<Label for="launch-rr-dice-color">Dice Color</Label>
							<div class="flex items-center gap-2">
								<select
									id="launch-rr-dice-color"
									class="border-input bg-background h-9 w-full rounded-md border px-2 text-sm"
									value={rrDiceColor}
									onchange={(e) => setDiceColor(e.currentTarget.value)}
								>
									<option value="green">Green</option>
									<option value="pink">Pink</option>
									<option value="cyan">Cyan</option>
								</select>
								<img
									src={getRoadRunnerDiceFaceUrl(rrDiceColor, 6)}
									alt=""
									aria-hidden="true"
									class="size-9 shrink-0 rounded object-contain"
								/>
							</div>
						</div>
						<div class="space-y-1.5">
							<Label for="launch-rr-deck-mode">Question Deck Mode</Label>
							<select
								id="launch-rr-deck-mode"
								class="border-input bg-background h-9 w-full rounded-md border px-2 text-sm"
								value={rrRecycleQuestions ? 'true' : 'false'}
								onchange={(e) => (rrRecycleQuestions = e.currentTarget.value === 'true')}
							>
								<option value="false">End when deck finishes</option>
								<option value="true">Recycle questions until trap limit</option>
							</select>
						</div>
						<div class="flex items-end pb-1">
							<label class="flex cursor-pointer items-center gap-2 text-sm">
								<input
									id="launch-rr-taco-time"
									type="checkbox"
									class="size-4 rounded border accent-emerald-600"
									bind:checked={rrTacoTimeEnabled}
								/>
								<span>Taco Time Bonus Drops</span>
							</label>
						</div>
					</div>
				{/if}
			</Card.Content>
		</Card.Root>

		<!-- Teams -->
		<Card.Root>
			<Card.Header class="flex flex-row items-center justify-between gap-2">
				<div>
					<Card.Title class="text-base">4. Customize Teams ({teams.length})</Card.Title>
					<Card.Description class="text-xs">
						Pick {MIN_TEAMS}–{MAX_TEAMS} standalone teams with custom names and
						{templateId === 'road_runner'
							? 'Sombrero colors'
							: templateId === 'boss_battle'
								? 'pixel Hero Champions'
								: 'arcade mascots'}.
					</Card.Description>
				</div>
				<div class="flex items-center gap-2">
					<Button
						type="button"
						size="sm"
						variant="outline"
						disabled={teams.length <= MIN_TEAMS}
						onclick={() => setTeamCount(teams.length - 1)}
					>
						<Trash2 class="size-3.5" />
						<span>Remove</span>
					</Button>
					<Button
						type="button"
						size="sm"
						variant="outline"
						disabled={teams.length >= MAX_TEAMS}
						onclick={() => setTeamCount(teams.length + 1)}
					>
						<Plus class="size-3.5" />
						<span>Add Team</span>
					</Button>
				</div>
			</Card.Header>
			<Card.Content class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
				{#each teams as team, idx (team.id)}
					<div class="space-y-2 rounded-lg border p-3">
						<div class="flex items-center gap-2.5">
							{#if templateId === 'road_runner'}
								<span
									class="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-full border-2"
									style:border-color={team.color}
									style:background-color={`${team.color}33`}
								>
									<img
										src={ROAD_RUNNER_ASSETS.characters.sombrero}
										alt=""
										aria-hidden="true"
										class="size-9 object-contain"
									/>
								</span>
							{:else if templateId === 'boss_battle'}
								<BossBattleHeroAvatar
									heroId={isBossBattleHeroId(team.mascotId)
										? team.mascotId
										: BOSS_BATTLE_HERO_IDS[idx % BOSS_BATTLE_HERO_IDS.length]}
									teamColor={team.color}
									class="size-12 shrink-0"
								/>
							{:else}
								<MascotAvatar mascotId={team.mascotId} class="size-12 shrink-0" />
							{/if}
							<Input aria-label={`Team ${idx + 1} name`} bind:value={teams[idx].name} />
						</div>
						{#if templateId === 'road_runner'}
							<select
								aria-label={`Team ${idx + 1} color`}
								class="border-input bg-background h-8 w-full rounded-md border px-2 text-xs"
								value={team.color}
								onchange={(e) => selectTeamColor(idx, e.currentTarget.value)}
							>
								{#each ROAD_RUNNER_TEAM_COLORS as color (color)}
									<option value={color}>{color}</option>
								{/each}
							</select>
						{:else if templateId === 'boss_battle'}
							<select
								aria-label={`Team ${idx + 1} hero`}
								class="border-input bg-background h-8 w-full rounded-md border px-2 text-xs"
								value={isBossBattleHeroId(team.mascotId)
									? team.mascotId
									: BOSS_BATTLE_HERO_IDS[idx % BOSS_BATTLE_HERO_IDS.length]}
								onchange={(e) => selectHero(idx, e.currentTarget.value)}
							>
								{#each BOSS_BATTLE_HERO_IDS as heroId (heroId)}
									<option value={heroId}>
										{BOSS_BATTLE_HERO_META[heroId].name} — {BOSS_BATTLE_HERO_META[heroId].title}
									</option>
								{/each}
							</select>
						{:else}
							<select
								aria-label={`Team ${idx + 1} mascot`}
								class="border-input bg-background h-8 w-full rounded-md border px-2 text-xs"
								value={team.mascotId}
								onchange={(e) => selectMascot(idx, (e.currentTarget as HTMLSelectElement).value)}
							>
								{#each ARCADE_MASCOTS as m (m.id)}
									<option value={m.id}>{m.name}</option>
								{/each}
							</select>
						{/if}
					</div>
				{/each}
			</Card.Content>
		</Card.Root>

		<!-- Save as Reusable Preset -->
		<Card.Root>
			<Card.Content class="space-y-3 pt-6">
				<label class="flex cursor-pointer items-center gap-2 text-sm font-medium">
					<input
						type="checkbox"
						class="size-4 rounded border accent-emerald-600"
						bind:checked={saveAsPreset}
					/>
					<span>Save this setup as a reusable Saved Game for future sections</span>
				</label>
				{#if saveAsPreset}
					<Input
						placeholder="Saved game name (e.g. G8 Unit 3 Brawl)"
						aria-label="Saved game name"
						bind:value={presetTitle}
						required
					/>
				{/if}
			</Card.Content>
		</Card.Root>

		{#if error}
			<p role="alert" class="text-destructive text-sm">{error}</p>
		{/if}

		<div class="flex flex-wrap items-center justify-end gap-3">
			{#if selectedSetIds.length === 0 && !launching}
				<p class="text-muted-foreground mr-auto text-xs">
					Select at least one question set in Step 2 to enable launching.
				</p>
			{/if}
			<Button type="button" variant="outline" href="/esl/games">Cancel</Button>
			<Button type="submit" size="lg" testId="launch.submit" disabled={launching}>
				<Play class="size-4" />
				<span>{launching ? 'Launching...' : `Start ${getTemplateLabel(templateId)}`}</span>
			</Button>
		</div>
	</form>
</div>
