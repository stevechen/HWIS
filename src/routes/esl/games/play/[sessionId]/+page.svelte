<script lang="ts">
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { SvelteSet } from 'svelte/reactivity';
	import { useConvexClient } from 'convex-svelte';
	import { api } from '$convex/_generated/api';
	import type { Id } from '$convex/_generated/dataModel';
	import type {
		BrawlMiniGameStepAction,
		TeacherOverrideAction
	} from '$convex/shared/games/brawl_arena';
	import {
		isBossBattleConfig,
		isBossBattleState,
		isBrawlArenaConfig,
		isBrawlArenaState,
		isRoadRunnerConfig,
		isRoadRunnerState,
		type BossBattleAction,
		type RoadRunnerAction
	} from '$convex/shared/games/types';
	import { useEslQuery } from '$lib/esl/auth.svelte';
	import { taipeiDate } from '$lib/esl/time';
	import BrawlArenaPlay from '$lib/components/games/brawl/BrawlArenaPlay.svelte';
	import RoadRunnerPlay from '$lib/components/games/road-runner/RoadRunnerPlay.svelte';
	import BossBattlePlay from '$lib/components/games/boss-battle/BossBattlePlay.svelte';

	const client = useConvexClient();
	const sessionId = $derived(page.params.sessionId as Id<'game_sessions'>);

	const sessionQuery = useEslQuery(api.games.sessions.getSession, () =>
		sessionId ? { sessionId } : 'skip'
	);

	let actionError = $state('');
	let awardingClassroom = $state(false);

	const bossBattleSession = $derived.by(() => {
		const data = sessionQuery.data;
		if (!data) return null;
		if (!isBossBattleConfig(data.config) || !isBossBattleState(data.state)) return null;
		return { data, config: data.config, state: data.state };
	});

	const roadRunnerSession = $derived.by(() => {
		const data = sessionQuery.data;
		if (!data) return null;
		if (!isRoadRunnerConfig(data.config) || !isRoadRunnerState(data.state)) return null;
		return { data, config: data.config, state: data.state };
	});

	const brawlSession = $derived.by(() => {
		const data = sessionQuery.data;
		if (!data) return null;
		if (!isBrawlArenaConfig(data.config) || !isBrawlArenaState(data.state)) return null;
		return { data, config: data.config, state: data.state };
	});

	const inFlightSessions = new SvelteSet<Id<'game_sessions'>>();

	async function run(fn: () => Promise<unknown>) {
		const targetSessionId = sessionId;
		if (inFlightSessions.has(targetSessionId)) return;
		inFlightSessions.add(targetSessionId);
		actionError = '';
		try {
			await fn();
		} catch (err) {
			actionError = err instanceof Error ? err.message : 'Action failed.';
		} finally {
			inFlightSessions.delete(targetSessionId);
		}
	}

	function handleSelectTile(tileIndex: number) {
		void run(() =>
			client.mutation(api.games.sessions.selectTileMutation, { sessionId, tileIndex })
		);
	}
	function handleSubmitMc(optionIndex: number) {
		void run(() =>
			client.mutation(api.games.sessions.submitMcAnswerMutation, { sessionId, optionIndex })
		);
	}
	function handleRevealOpen() {
		void run(() => client.mutation(api.games.sessions.revealOpenAnswerMutation, { sessionId }));
	}
	function handleJudgeOpen(correct: boolean) {
		void run(() =>
			client.mutation(api.games.sessions.judgeOpenAnswerMutation, { sessionId, correct })
		);
	}
	function handleResolveWrong(
		resolution: { kind: 'end_turn' } | { kind: 'steal'; teamIndex: number }
	) {
		void run(() =>
			client.mutation(api.games.sessions.resolveWrongAnswerMutation, { sessionId, resolution })
		);
	}
	function handleMiniGameStep(action: BrawlMiniGameStepAction) {
		void run(() =>
			client.mutation(api.games.sessions.playMiniGameStepMutation, { sessionId, action })
		);
	}
	function handleRoadRunnerAction(action: RoadRunnerAction) {
		void run(() =>
			client.mutation(api.games.sessions.playRoadRunnerActionMutation, { sessionId, action })
		);
	}
	function handleBossBattleAction(action: BossBattleAction) {
		void run(() =>
			client.mutation(api.games.sessions.playBossBattleActionMutation, { sessionId, action })
		);
	}
	function handleOverride(action: TeacherOverrideAction) {
		void run(() =>
			client.mutation(api.games.sessions.teacherOverrideMutation, { sessionId, action })
		);
	}
	function handlePlayAgain() {
		void run(() => client.mutation(api.games.sessions.playAgain, { sessionId }));
	}
	async function handleAwardWinners(teamIds: string[], points: 1 | 2) {
		if (awardingClassroom) return;
		awardingClassroom = true;
		try {
			await run(() =>
				client.mutation(api.games.sessions.awardClassroomWinners, {
					sessionId,
					teamIds,
					points,
					date: taipeiDate(new Date())
				})
			);
		} finally {
			awardingClassroom = false;
		}
	}

	function handleExit() {
		const eslClassId = sessionQuery.data?.eslClassId;
		void goto(eslClassId ? `/esl/classroom/${eslClassId}` : '/esl/games');
	}
</script>

{#if sessionQuery.isLoading}
	<div class="flex min-h-screen items-center justify-center bg-slate-950 text-white">
		<p class="text-lg font-bold">Loading Review Game...</p>
	</div>
{:else if sessionQuery.error || !sessionQuery.data}
	<div
		class="flex min-h-screen flex-col items-center justify-center gap-4 bg-slate-950 p-6 text-center text-white"
	>
		<h1 class="text-2xl font-black text-amber-300">Game session unavailable</h1>
		<p class="text-slate-300">
			{sessionQuery.error?.message ??
				'This session may have been deleted or belongs to another teacher.'}
		</p>
		<button
			type="button"
			onclick={() => void goto('/esl/games')}
			class="rounded-xl bg-amber-400 px-5 py-2.5 text-sm font-black text-slate-950"
		>
			Back to Review Games
		</button>
	</div>
{:else}
	{#if actionError}
		<div
			role="alert"
			class="fixed top-16 left-1/2 z-50 -translate-x-1/2 rounded-lg bg-rose-600 px-4 py-2 text-sm font-bold text-white shadow-lg"
		>
			{actionError}
		</div>
	{/if}
	{#if bossBattleSession}
		<BossBattlePlay
			title={bossBattleSession.data.title}
			classLabel={bossBattleSession.data.classLabel}
			config={bossBattleSession.config}
			state={bossBattleSession.state}
			imageUrls={bossBattleSession.data.imageUrls}
			teamRosters={bossBattleSession.data.teamRosters}
			studentCharacters={bossBattleSession.data.studentCharacters}
			classroomAward={bossBattleSession.data.classroomAward}
			canAwardClassroom={Boolean(
				bossBattleSession.data.eslClassId && bossBattleSession.data.teamRosters?.length
			)}
			{awardingClassroom}
			exitLabel={bossBattleSession.data.eslClassId ? 'Back to Classroom' : 'Back to Games'}
			onAwardWinners={handleAwardWinners}
			onAction={handleBossBattleAction}
			onSubmitMc={handleSubmitMc}
			onRevealOpen={handleRevealOpen}
			onJudgeOpen={handleJudgeOpen}
			onResolveWrong={handleResolveWrong}
			onOverride={handleOverride}
			onPlayAgain={handlePlayAgain}
			onExit={handleExit}
		/>
	{:else if roadRunnerSession}
		<RoadRunnerPlay
			title={roadRunnerSession.data.title}
			classLabel={roadRunnerSession.data.classLabel}
			config={roadRunnerSession.config}
			state={roadRunnerSession.state}
			imageUrls={roadRunnerSession.data.imageUrls}
			teamRosters={roadRunnerSession.data.teamRosters}
			studentCharacters={roadRunnerSession.data.studentCharacters}
			classroomAward={roadRunnerSession.data.classroomAward}
			canAwardClassroom={Boolean(
				roadRunnerSession.data.eslClassId && roadRunnerSession.data.teamRosters?.length
			)}
			{awardingClassroom}
			exitLabel={roadRunnerSession.data.eslClassId ? 'Back to Classroom' : 'Back to Games'}
			onAwardWinners={handleAwardWinners}
			onAction={handleRoadRunnerAction}
			onSubmitMc={handleSubmitMc}
			onRevealOpen={handleRevealOpen}
			onJudgeOpen={handleJudgeOpen}
			onResolveWrong={handleResolveWrong}
			onOverride={handleOverride}
			onPlayAgain={handlePlayAgain}
			onExit={handleExit}
		/>
	{:else if brawlSession}
		<BrawlArenaPlay
			title={brawlSession.data.title}
			classLabel={brawlSession.data.classLabel}
			config={brawlSession.config}
			state={brawlSession.state}
			imageUrls={brawlSession.data.imageUrls}
			teamRosters={brawlSession.data.teamRosters}
			studentCharacters={brawlSession.data.studentCharacters}
			classroomAward={brawlSession.data.classroomAward}
			canAwardClassroom={Boolean(
				brawlSession.data.eslClassId && brawlSession.data.teamRosters?.length
			)}
			{awardingClassroom}
			exitLabel={brawlSession.data.eslClassId ? 'Back to Classroom' : 'Back to Games'}
			onAwardWinners={handleAwardWinners}
			onSelectTile={handleSelectTile}
			onSubmitMc={handleSubmitMc}
			onRevealOpen={handleRevealOpen}
			onJudgeOpen={handleJudgeOpen}
			onResolveWrong={handleResolveWrong}
			onMiniGameStep={handleMiniGameStep}
			onOverride={handleOverride}
			onPlayAgain={handlePlayAgain}
			onExit={handleExit}
		/>
	{:else}
		<div
			class="flex min-h-screen flex-col items-center justify-center gap-4 bg-slate-950 p-6 text-center text-white"
		>
			<h1 class="text-2xl font-black text-amber-300">Unsupported game template session.</h1>
			<button
				type="button"
				onclick={() => void goto('/esl/games')}
				class="rounded-xl bg-amber-400 px-5 py-2.5 text-sm font-black text-slate-950"
			>
				Back to Review Games
			</button>
		</div>
	{/if}
{/if}
