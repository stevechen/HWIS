<script lang="ts">
	import { Plus, Trash2, Users } from '@lucide/svelte';
	import type { Id } from '$convex/_generated/dataModel';
	import { Button } from '$lib/components/ui/button';
	import { studentDisplayName, type SeatingAvoidGroup, type SeatingStudent } from './types';

	interface Props {
		activeStudents: readonly SeatingStudent[];
		studentsById: ReadonlyMap<Id<'esl_students'>, SeatingStudent>;
		labelByStudentId?: ReadonlyMap<Id<'esl_students'>, string>;
		avoidGroups: readonly SeatingAvoidGroup[];
		editable: boolean;
		saving?: boolean;
		onSaveGroups: (nextGroups: SeatingAvoidGroup[]) => Promise<void> | void;
	}

	let {
		activeStudents,
		studentsById,
		labelByStudentId,
		avoidGroups,
		editable,
		saving = false,
		onSaveGroups
	}: Props = $props();

	let picking = $state(false);
	let pickedIds = $state<Id<'esl_students'>[]>([]);

	function togglePick(studentId: Id<'esl_students'>) {
		if (pickedIds.includes(studentId)) {
			pickedIds = pickedIds.filter((id) => id !== studentId);
		} else {
			pickedIds = [...pickedIds, studentId];
		}
	}

	async function handleAddGroup() {
		if (pickedIds.length < 2) return;
		const id = `rule-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
		const nextGroups: SeatingAvoidGroup[] = [...avoidGroups, { id, studentIds: [...pickedIds] }];
		await onSaveGroups(nextGroups);
		pickedIds = [];
		picking = false;
	}

	async function handleDeleteGroup(groupId: string) {
		const nextGroups = avoidGroups.filter((group) => group.id !== groupId);
		await onSaveGroups(nextGroups);
	}

	function labelFor(studentId: Id<'esl_students'>): string {
		const student = studentsById.get(studentId);
		return student ? studentDisplayName(student, labelByStudentId) : 'Former student';
	}
</script>

<section
	data-testid="seating.avoid-groups"
	class="bg-card border-border rounded-lg border p-3 shadow-xs"
>
	<div class="flex items-center justify-between gap-2">
		<div class="flex items-center gap-1.5">
			<Users class="size-4 text-amber-600 dark:text-amber-400" />
			<h2 class="text-sm font-semibold">Keep Apart ({avoidGroups.length})</h2>
		</div>
		{#if editable && !picking}
			<Button
				size="sm"
				variant="outline"
				data-testid="seating.add-rule"
				disabled={saving || activeStudents.length < 2}
				onclick={() => {
					picking = true;
					pickedIds = [];
				}}
			>
				<Plus class="size-3.5" />
				Add rule
			</Button>
		{/if}
	</div>

	<p class="text-muted-foreground mt-1 text-xs">
		Randomize avoids placing grouped students adjacent (including diagonally). Saved for this class.
	</p>

	{#if picking && editable}
		<div class="border-border bg-muted/30 mt-3 rounded-md border p-2.5">
			<p class="text-xs font-medium">
				Select 2 or more students ({pickedIds.length} selected):
			</p>
			<div class="mt-2 flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
				{#each activeStudents as student (student._id)}
					{const active = $derived(pickedIds.includes(student._id))}
					<button
						type="button"
						data-testid={`seating.rule-pick.${student._id}`}
						class={`rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors ${
							active
								? 'border-amber-600 bg-amber-600 text-white'
								: 'border-border bg-background hover:bg-muted text-foreground'
						}`}
						onclick={() => togglePick(student._id)}
					>
						{studentDisplayName(student, labelByStudentId)}
					</button>
				{/each}
			</div>
			<div class="mt-2.5 flex justify-end gap-2">
				<Button
					size="sm"
					variant="ghost"
					onclick={() => {
						picking = false;
						pickedIds = [];
					}}
				>
					Cancel
				</Button>
				<Button
					size="sm"
					data-testid="seating.confirm-rule"
					disabled={pickedIds.length < 2 || saving}
					onclick={handleAddGroup}
				>
					Save rule
				</Button>
			</div>
		</div>
	{/if}

	{#if avoidGroups.length === 0}
		{#if !picking}
			<p class="text-muted-foreground mt-3 text-xs italic">No separation rules yet.</p>
		{/if}
	{:else}
		<ul class="mt-3 space-y-1.5">
			{#each avoidGroups as group (group.id)}
				<li
					data-testid={`seating.rule-item.${group.id}`}
					class="border-border bg-muted/20 flex items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-xs"
				>
					<span class="font-medium">
						{group.studentIds.map(labelFor).join(' · ')}
					</span>
					{#if editable}
						<button
							type="button"
							aria-label="Remove separation rule"
							disabled={saving}
							class="text-muted-foreground hover:text-destructive rounded p-1"
							onclick={() => handleDeleteGroup(group.id)}
						>
							<Trash2 class="size-3.5" />
						</button>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}
</section>
