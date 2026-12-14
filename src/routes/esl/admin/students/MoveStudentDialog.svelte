<script lang="ts">
	import { useConvexClient } from 'convex-svelte';
	import { api } from '$convex/_generated/api';
	import type { Id } from '$convex/_generated/dataModel';
	import { useEslQuery } from '$lib/esl/auth.svelte';
	import { cohortLabel } from '$convex/shared/esl_cohorts';
	import { Button } from '$lib/components/ui/button';
	import * as Dialog from '$lib/components/ui/dialog';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import * as NativeSelect from '$lib/components/ui/native-select/index.js';

	export type PendingStudentMove = {
		kind: 'level' | 'homeroom';
		student: {
			_id: Id<'esl_students'>;
			englishName?: string;
			chineseName: string;
			cohortId: Id<'esl_cohorts'>;
			cohortLabel: string;
			grade: number;
			homeroom: string;
		};
	};

	let {
		move = $bindable<PendingStudentMove | null>(null),
		year,
		onMoved
	}: {
		move?: PendingStudentMove | null;
		year: string;
		onMoved: (message: string) => void;
	} = $props();

	const client = useConvexClient();

	let moveReason = $state('');
	let moveError = $state('');
	let moveBusy = $state(false);
	let targetCohortId = $state<Id<'esl_cohorts'> | ''>('');
	let newHomeroom = $state('');

	const bandCohortsQuery = useEslQuery(
		api.esl.bands.bandCohorts,
		() => (move?.kind === 'level' ? { cohortId: move.student.cohortId } : 'skip'),
		'admin'
	);
	const moveTargetCohorts = $derived(
		(bandCohortsQuery.data ?? []).filter(
			(cohort) => cohort.status === 'active' && cohort._id !== move?.student.cohortId
		)
	);

	const homeroomOptionsQuery = useEslQuery(
		api.esl.enrollment.options,
		() => (move?.kind === 'homeroom' ? { year, grade: move.student.grade } : 'skip'),
		'admin'
	);
	const homeroomOptions = $derived(homeroomOptionsQuery.data?.chineseClasses ?? []);

	$effect(() => {
		if (move !== null) {
			moveReason = '';
			moveError = '';
			targetCohortId = '';
			newHomeroom = move.student.homeroom;
		}
	});

	function handleOpenChange(next: boolean) {
		if (!next) {
			if (moveBusy) return;
			move = null;
		}
	}

	function requestClose() {
		handleOpenChange(false);
	}

	async function confirmMove(event: SubmitEvent) {
		event.preventDefault();
		if (move === null) return;
		moveError = '';

		const currentMove = move;
		const trimmedReason = moveReason.trim();
		const reasonArg = trimmedReason ? { reason: trimmedReason } : {};
		const studentName = currentMove.student.englishName ?? currentMove.student.chineseName;

		if (currentMove.kind === 'level') {
			if (!targetCohortId) {
				moveError = 'Choose the ESL class to move the student into';
				return;
			}
			const selectedCohortId = targetCohortId;
			moveBusy = true;
			try {
				const destination = moveTargetCohorts.find((cohort) => cohort._id === selectedCohortId);
				const result = await client.mutation(api.esl.transfers.transferLevel, {
					studentId: currentMove.student._id,
					toCohortId: selectedCohortId,
					...reasonArg
				});
				let message = `${studentName} moved to ${destination ? cohortLabel(destination) : 'the selected ESL class'}`;
				if (result.bandChanged) message += ' — check the class week.';
				move = null;
				onMoved(message);
			} catch (cause) {
				moveError = cause instanceof Error ? cause.message : 'Could not move the student';
			} finally {
				moveBusy = false;
			}
			return;
		}

		if (!newHomeroom) {
			moveError = 'Choose the Chinese class';
			return;
		}
		const selectedHomeroom = newHomeroom;
		moveBusy = true;
		try {
			const result = await client.mutation(api.esl.transfers.transferHomeroom, {
				studentId: currentMove.student._id,
				chineseClass: selectedHomeroom,
				...reasonArg
			});
			let message = `${studentName}'s Chinese class updated to ${selectedHomeroom}`;
			if (result.bandChanged) message += ' — check the class week.';
			move = null;
			onMoved(message);
		} catch (cause) {
			moveError = cause instanceof Error ? cause.message : 'Could not move the student';
		} finally {
			moveBusy = false;
		}
	}
</script>

<Dialog.Root open={move !== null} onOpenChange={handleOpenChange}>
	<Dialog.Content class="sm:max-w-md" testId="esl-admin-students.move.dialog">
		{#if move}
			<Dialog.Header>
				<Dialog.Title>
					{move.kind === 'level' ? 'Move ESL class' : 'Move Chinese class'}
				</Dialog.Title>
				<Dialog.Description>
					{move.student.englishName ?? move.student.chineseName} · currently {move.student
						.cohortLabel}
				</Dialog.Description>
			</Dialog.Header>

			<form class="space-y-4" onsubmit={confirmMove}>
				{#if move.kind === 'level'}
					<div class="space-y-1">
						<Label for="move-target-esl">New ESL class</Label>
						<NativeSelect.Root id="move-target-esl" bind:value={targetCohortId}>
							<NativeSelect.Option value="">Select a class</NativeSelect.Option>
							{#each moveTargetCohorts as cohort (cohort._id)}
								<NativeSelect.Option value={cohort._id}>{cohortLabel(cohort)}</NativeSelect.Option>
							{/each}
						</NativeSelect.Root>
					</div>
				{:else}
					<div class="space-y-1">
						<Label for="move-target-chinese">New Chinese class</Label>
						<NativeSelect.Root id="move-target-chinese" bind:value={newHomeroom}>
							<NativeSelect.Option value="">Select a class</NativeSelect.Option>
							{#each homeroomOptions as homeroom (homeroom)}
								<NativeSelect.Option value={homeroom}>{homeroom}</NativeSelect.Option>
							{/each}
						</NativeSelect.Root>
					</div>
				{/if}

				<div class="space-y-1">
					<Label for="move-reason">
						Reason <span class="text-muted-foreground font-normal">Optional</span>
					</Label>
					<Input id="move-reason" bind:value={moveReason} placeholder="Why the student moved" />
				</div>

				{#if moveError}
					<p
						class="rounded-md border border-rose-200 bg-rose-50 p-2 text-sm text-rose-800 dark:border-rose-800 dark:bg-rose-950/30 dark:text-rose-200"
						role="alert"
					>
						{moveError}
					</p>
				{/if}

				<Dialog.Footer>
					<Button variant="outline" type="button" onclick={requestClose} disabled={moveBusy}>
						Cancel
					</Button>
					<Button type="submit" disabled={moveBusy}>
						{moveBusy ? 'Saving…' : 'Save change'}
					</Button>
				</Dialog.Footer>
			</form>
		{/if}
	</Dialog.Content>
</Dialog.Root>
