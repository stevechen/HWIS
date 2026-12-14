<script lang="ts">
	import { AlertCircle, Check, ChevronDown, ChevronUp } from '@lucide/svelte';
	import type { Id } from '$convex/_generated/dataModel';
	import { chineseClassCode } from '$convex/shared/esl_cohorts';
	import { MAX_NAME_SUFFIX_LENGTH, type DuplicateFirstNameGroup } from '$convex/shared/esl_seating';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';

	interface Props {
		cohortGrade: number;
		duplicateGroups: readonly DuplicateFirstNameGroup<Id<'esl_students'>>[];
		suffixDraft: Record<string, string>;
		editable: boolean;
		dirty: boolean;
		saving?: boolean;
		savedFeedback?: boolean;
		onChangeSuffix: (studentId: Id<'esl_students'>, value: string) => void;
		onSave: () => Promise<void> | void;
	}

	let {
		cohortGrade,
		duplicateGroups,
		suffixDraft,
		editable,
		dirty,
		saving = false,
		savedFeedback = false,
		onChangeSuffix,
		onSave
	}: Props = $props();

	const totalDuplicateStudents = $derived(
		duplicateGroups.reduce((sum, group) => sum + group.students.length, 0)
	);

	const allDistinct = $derived(
		duplicateGroups.length > 0 &&
			duplicateGroups.every((group) => {
				const seen = new Set(group.students.map((entry) => entry.displayName.toLocaleLowerCase()));
				return seen.size === group.students.length;
			})
	);

	// Manual user override (`null` = auto: collapsed once all duplicate names are distinct & saved).
	let manualOpen = $state<boolean | null>(null);
	const expanded = $derived(manualOpen !== null ? manualOpen : !allDistinct || dirty);

	function formatChineseClass(chineseClass?: string): string {
		const trimmed = chineseClass?.trim();
		if (!trimmed) return '—';
		return chineseClassCode(cohortGrade, trimmed);
	}

	async function handleSaveClick() {
		await onSave();
		if (allDistinct) {
			manualOpen = false;
		}
	}
</script>

{#if duplicateGroups.length > 0}
	{#if !expanded}
		<div
			data-testid="seating.duplicate-names-collapsed"
			class="border-border bg-muted/30 flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-1.5 text-xs"
		>
			<span class="text-muted-foreground flex items-center gap-1.5">
				<Check class="size-3.5 text-emerald-600 dark:text-emerald-400" />
				<span>
					Identical first names labeled ({totalDuplicateStudents})
				</span>
			</span>
			<Button
				size="sm"
				variant="ghost"
				data-testid="seating.duplicate-names-toggle"
				class="h-7 px-2 text-xs"
				onclick={() => {
					manualOpen = true;
				}}
			>
				Show list
				<ChevronDown class="size-3.5" />
			</Button>
		</div>
	{:else}
		<div
			data-testid="seating.duplicate-names"
			class="rounded-md border border-amber-300 bg-amber-50/70 p-3 dark:border-amber-800 dark:bg-amber-950/30"
		>
			<div class="flex flex-wrap items-center justify-between gap-2">
				<div
					class="flex items-center gap-2 text-xs font-medium text-amber-900 sm:text-sm dark:text-amber-100"
				>
					<AlertCircle class="size-4 shrink-0" />
					<span>
						Identical first names — add extra text (e.g. initial/letter) to tell them apart.
					</span>
				</div>
				<div class="flex items-center gap-1.5">
					{#if editable}
						<Button
							size="sm"
							variant="outline"
							data-testid="seating.save-suffixes"
							disabled={saving || !dirty}
							onclick={handleSaveClick}
						>
							{#if savedFeedback && !dirty}
								<Check class="size-3.5" />
								Saved
							{:else}
								{saving ? 'Saving…' : 'Save labels'}
							{/if}
						</Button>
					{/if}
					{#if allDistinct}
						<Button
							size="sm"
							variant="ghost"
							data-testid="seating.duplicate-names-toggle"
							onclick={() => {
								manualOpen = false;
							}}
						>
							Hide
							<ChevronUp class="size-3.5" />
						</Button>
					{/if}
				</div>
			</div>

			<div class="bg-background border-border mt-2.5 overflow-x-auto rounded-md border">
				<table class="w-full border-collapse text-xs">
					<thead>
						<tr class="border-border bg-muted/40 text-muted-foreground border-b text-left">
							<th class="px-2.5 py-1.5 font-medium">ID</th>
							<th class="px-2.5 py-1.5 font-medium">Chinese Class</th>
							<th class="px-2.5 py-1.5 font-medium">Chinese Name</th>
							<th class="px-2.5 py-1.5 font-medium">English Name</th>
							<th class="px-2.5 py-1.5 font-medium">Letter</th>
						</tr>
					</thead>
					<tbody>
						{#each duplicateGroups as group (group.firstName)}
							{#each group.students as entry (entry.studentId)}
								<tr
									data-testid={`seating.duplicate-row.${entry.studentId}`}
									class="border-border border-b last:border-b-0"
								>
									<td class="text-muted-foreground px-2.5 py-1.5 font-mono">
										{entry.schoolStudentId}
									</td>
									<td class="px-2.5 py-1.5 font-medium">
										{formatChineseClass(entry.chineseClass)}
									</td>
									<td class="px-2.5 py-1.5">{entry.chineseName}</td>
									<td class="px-2.5 py-1.5 font-semibold">
										{entry.englishName?.trim() || entry.firstName}
									</td>
									<td class="px-2.5 py-1.5">
										{#if editable}
											<Input
												aria-label={`Letter for ${entry.englishName?.trim() || entry.firstName} (${entry.schoolStudentId})`}
												data-testid={`seating.suffix.${entry.studentId}`}
												class="h-7 w-20 px-2 text-xs"
												maxlength={MAX_NAME_SUFFIX_LENGTH}
												placeholder="e.g. L."
												value={suffixDraft[entry.studentId] ?? ''}
												oninput={(e) => onChangeSuffix(entry.studentId, e.currentTarget.value)}
											/>
										{:else}
											<span class="font-medium">{suffixDraft[entry.studentId] || '—'}</span>
										{/if}
									</td>
								</tr>
							{/each}
						{/each}
					</tbody>
				</table>
			</div>
		</div>
	{/if}
{/if}
