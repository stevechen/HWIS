<script lang="ts">
	import { Volume2 } from '@lucide/svelte';
	import type { Id } from '$convex/_generated/dataModel';
	import { studentDisplayName, type SeatingStudent } from './types';

	interface Props {
		activeStudents: readonly SeatingStudent[];
		labelByStudentId?: ReadonlyMap<Id<'esl_students'>, string>;
		noisyStudentIds: ReadonlySet<Id<'esl_students'>>;
		editable: boolean;
		saving?: boolean;
		onToggleNoisy: (studentId: Id<'esl_students'>) => Promise<void> | void;
	}

	let {
		activeStudents,
		labelByStudentId,
		noisyStudentIds,
		editable,
		saving = false,
		onToggleNoisy
	}: Props = $props();

	const sortedStudents = $derived(
		[...activeStudents].sort((a, b) =>
			studentDisplayName(a, labelByStudentId).localeCompare(
				studentDisplayName(b, labelByStudentId),
				'en',
				{ sensitivity: 'base' }
			)
		)
	);
</script>

<section
	data-testid="seating.noisy-panel"
	class="bg-card border-border rounded-lg border p-3 shadow-xs"
>
	<div class="flex items-center gap-1.5">
		<Volume2 class="size-4 text-rose-600 dark:text-rose-400" />
		<h2 class="text-sm font-semibold">Noisy Students ({noisyStudentIds.size})</h2>
	</div>

	<p class="text-muted-foreground mt-1 text-xs">
		Tap students to highlight their seats in rose while editing. Hidden in Classroom, Student View,
		and A4 print.
	</p>

	{#if sortedStudents.length === 0}
		<p class="text-muted-foreground mt-3 text-xs italic">No active students in this class.</p>
	{:else}
		<div class="mt-2.5 flex max-h-44 flex-wrap gap-1.5 overflow-y-auto">
			{#each sortedStudents as student (student._id)}
				{const isNoisy = $derived(noisyStudentIds.has(student._id))}
				<button
					type="button"
					disabled={!editable || saving}
					aria-pressed={isNoisy}
					data-testid={`seating.noisy-chip.${student._id}`}
					class={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors ${
						isNoisy
							? 'border-rose-500 bg-rose-100 text-rose-900 dark:border-rose-700 dark:bg-rose-950/60 dark:text-rose-100'
							: 'border-border bg-background hover:bg-muted text-foreground'
					}`}
					onclick={() => onToggleNoisy(student._id)}
				>
					{#if isNoisy}
						<Volume2 class="size-3 text-rose-600 dark:text-rose-400" />
					{/if}
					{studentDisplayName(student, labelByStudentId)}
				</button>
			{/each}
		</div>
	{/if}
</section>
