<script lang="ts">
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { useConvexClient } from 'convex-svelte';
	import { api } from '$convex/_generated/api';
	import type { Id } from '$convex/_generated/dataModel';
	import type {
		BrawlMiniGameStepAction,
		TeacherOverrideAction
	} from '$convex/shared/games/brawl_arena';
	import { useEslQuery } from '$lib/esl/auth.svelte';
	import { taipeiDate } from '$lib/esl/time';
	import BrawlArenaPlay from '$lib/components/games/brawl/BrawlArenaPlay.svelte';

	const client = useConvexClient();
	const sessionId = $derived(page.params.sessionId as Id<'game_sessions'>);

	const sessionQuery = useEslQuery(api.games.sessions.getSession, () =>
		sessionId ? { sessionId } : 'skip'
	);

	let actionError = $state('');
	let awardingClassroom = $state(false);

	async function run(fn: () => Promise<unknown>) {
		actionError = '';
		try {
			await fn();
		} catch (err) {
			actionError = err instanceof Error ? err.message : 'Action failed.';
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
</script>

{#if sessionQuery.isLoading}
	<div class="flex min-h-screen items-center justify-center bg-slate-950 text-white">
		<p class="text-lg font-bold">Loading Brawl Arena...</p>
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
	<BrawlArenaPlay
		title={sessionQuery.data.title}
		classLabel={sessionQuery.data.classLabel}
		config={sessionQuery.data.config}
		state={sessionQuery.data.state}
		imageUrls={sessionQuery.data.imageUrls}
		teamRosters={sessionQuery.data.teamRosters}
		studentCharacters={sessionQuery.data.studentCharacters}
		classroomAward={sessionQuery.data.classroomAward}
		canAwardClassroom={Boolean(
			sessionQuery.data.eslClassId && sessionQuery.data.teamRosters?.length
		)}
		{awardingClassroom}
		exitLabel={sessionQuery.data.eslClassId ? 'Back to Classroom' : 'Back to Games'}
		onAwardWinners={handleAwardWinners}
		onSelectTile={handleSelectTile}
		onSubmitMc={handleSubmitMc}
		onRevealOpen={handleRevealOpen}
		onJudgeOpen={handleJudgeOpen}
		onResolveWrong={handleResolveWrong}
		onMiniGameStep={handleMiniGameStep}
		onOverride={handleOverride}
		onPlayAgain={handlePlayAgain}
		onExit={() =>
			void goto(
				sessionQuery.data?.eslClassId
					? `/esl/classroom/${sessionQuery.data.eslClassId}`
					: '/esl/games'
			)}
	/>
{/if}
