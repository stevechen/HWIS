<script lang="ts">
	import { Search, X, Check } from '@lucide/svelte';
	import { Input } from '$lib/components/ui/input';
	import { untrack } from 'svelte';
	import { StudentPickerState, gradeLabel } from './student-picker.svelte';
	import type { PickerStudent } from './student-picker.svelte';
	import type { Id } from '$convex/_generated/dataModel';

	let {
		students = [],
		initialSelectedIds = [],
		selectedStudentIds = $bindable([])
	}: {
		students: PickerStudent[];
		initialSelectedIds?: Id<'students'>[];
		selectedStudentIds: Id<'students'>[];
	} = $props();

	// initialSelectedIds is intentionally read once at construction (prefill);
	// untrack makes that explicit so we don't re-seed on later prop changes.
	const state = new StudentPickerState(untrack(() => initialSelectedIds));

	// Prop -> state sync. Guarded by a non-reactive last-seen reference and
	// untrack so only `students` prop changes trigger this effect.
	let lastStudents: PickerStudent[] = [];
	$effect(() => {
		if (students === lastStudents) return;
		lastStudents = students;
		untrack(() => state.setStudents(students));
	});

	// State -> bindable prop sync (mirror only leaves the selection ownership
	// with the component; the parent just receives IDs for submit/validation).
	$effect(() => {
		selectedStudentIds = Array.from(state.selectedStudentIds);
	});

	const classPillBaseClass =
		'focus-visible:border-ring focus-visible:ring-ring/50 cursor-pointer rounded-full border px-2.5 py-1 text-xs font-medium transition-colors outline-none focus-visible:ring-[3px]';
	const activeClassPillClass = 'border-primary bg-primary text-primary-foreground';
	const inactiveClassPillClass =
		'bg-background text-muted-foreground hover:bg-accent hover:text-accent-foreground border-border';
</script>

<div class="flex min-h-0 flex-1 flex-col">
	<div class="mb-3 flex h-6 items-center justify-between">
		<span class="text-sm font-medium">{state.selectedStudentIds.size} selected</span>
		{#if state.selectedStudentIds.size > 0}
			<button
				type="button"
				class="text-muted-foreground hover:text-foreground text-xs underline"
				onclick={() => state.clearAll()}
			>
				Clear all
			</button>
		{/if}
	</div>

	<div class="relative mb-3">
		<Search class="text-muted-foreground absolute top-1/2 left-3 size-4 -translate-y-1/2" />
		<Input
			type="text"
			testId="evaluations-new.search-input"
			placeholder="Filter by names (separated by commas) or ID..."
			value={state.searchQuery}
			oninput={(e) => (state.searchQuery = e.currentTarget.value)}
			class="pl-10"
			aria-label="Search students"
		/>
	</div>

	{#if state.showClassFilters}
		<div
			class="mb-3 flex flex-wrap gap-1.5"
			role="group"
			aria-label="Filter by class"
			data-testid="evaluations-new.class-filters"
		>
			<button
				type="button"
				data-testid="evaluations-new.class-filter-all"
				aria-pressed={state.selectedClassOption === null}
				class={[
					classPillBaseClass,
					state.selectedClassOption === null ? activeClassPillClass : inactiveClassPillClass
				]}
				onclick={() => state.selectClass(null)}
			>
				All
			</button>
			{#each state.classOptions as cls (cls.key)}
				{const active = $derived(state.selectedClassOption?.key === cls.key)}
				<button
					type="button"
					data-testid="evaluations-new.class-filter-{cls.label}"
					aria-pressed={active}
					class={[classPillBaseClass, active ? activeClassPillClass : inactiveClassPillClass]}
					onclick={() => state.selectClass(cls.key)}
				>
					{cls.label}
				</button>
			{/each}
		</div>
	{/if}

	<div
		class="bg-muted max-h-72 min-h-0 flex-1 overflow-y-auto rounded-md border lg:max-h-none"
		role="list"
		aria-label="Students"
	>
		{#if state.canAddAllMatched}
			<button
				type="button"
				data-testid="evaluations-new.select-all"
				class="bg-background/90 hover:bg-accent/90 sticky top-0 z-10 flex w-full cursor-pointer items-center justify-between gap-4 border-b px-3 py-2.5 text-left backdrop-blur-sm transition-colors"
				onclick={() => state.addAll(state.matched.map((s) => s._id))}
			>
				<span class="text-sm font-medium">{state.addAllLabel}</span>
			</button>
		{/if}

		{#if state.matched.length === 0}
			<div class="text-muted-foreground flex flex-col items-center gap-2 p-8 text-center">
				{#if state.selectedClassOption}
					<span>No students found in {state.selectedClassOption.label}</span>
					<button
						type="button"
						data-testid="evaluations-new.show-all-classes"
						class="text-foreground cursor-pointer text-xs font-medium underline underline-offset-4 hover:opacity-80"
						onclick={() => state.selectClass(null)}
					>
						Show all classes
					</button>
				{:else}
					<span>No students found</span>
				{/if}
			</div>
		{:else}
			{#each state.matched as student (student._id)}
				{const selected = $derived(state.selectedStudentIds.has(student._id))}
				<div
					data-testid="evaluations-new.student-row-{student.englishName}"
					class="bg-background hover:bg-accent even:bg-muted/50 flex cursor-pointer items-center gap-4 border-b p-3 transition-colors last:border-b-0"
					class:text-muted-foreground={selected}
					class:opacity-70={selected}
					onclick={() => state.toggle(student._id)}
					onkeydown={(e) => e.key === 'Enter' && state.toggle(student._id)}
					role="button"
					aria-label={`${selected ? 'Deselect' : 'Select'} ${student.englishName}`}
					tabindex="0"
				>
					{#if selected}
						<Check
							class="size-4 shrink-0 text-emerald-600"
							data-testid="evaluations-new.student-check-{student.englishName}"
						/>
					{/if}
					<div class="flex flex-col">
						<span class="font-medium">{student.englishName}</span>
						<span class="text-muted-foreground text-xs">{gradeLabel(student)}</span>
					</div>
				</div>
			{/each}
		{/if}
	</div>

	{#if state.selectedStudentIds.size > 0}
		<div class="mt-3 flex max-h-28 flex-wrap gap-2 overflow-y-auto">
			{#each state.selectedStudents as student (student._id)}
				<span
					class="bg-accent text-accent-foreground flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm"
				>
					{student.englishName}
					<button
						type="button"
						class="hover:text-destructive rounded-full transition-colors"
						aria-label={`Remove ${student.englishName}`}
						onclick={() => state.remove(student._id)}
					>
						<X class="size-3.5" />
					</button>
				</span>
			{/each}
		</div>
	{/if}
</div>
