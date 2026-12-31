<script lang="ts">
	import type { Snippet } from 'svelte';
	import { ArrowDownAZ, Eye, EyeOff, Hash, Search, X } from '@lucide/svelte';
	import type { Id } from '$convex/_generated/dataModel';
	import { compareStudentIdNumeric } from '$convex/shared/esl_classroom';
	import type { EslClassType } from '$convex/shared/esl_cohorts';
	import type { ScheduleEventInput } from '$convex/shared/esl_schedule_join';
	import type { EslDay } from '$convex/shared/esl_timetable';
	import type { ScheduledClassSlot } from '$convex/shared/esl_violations';
	import { studentDisplayName, type SeatingStudent } from '$lib/components/esl/seating/types';
	import {
		hasActiveStudentFilter,
		matchesStudentMultiFilter,
		resolvePrivateWindowKeyAction,
		type PrivateKeyTarget
	} from '$lib/esl/private-workspace-search';
	import PrivateDemeritsTab from './PrivateDemeritsTab.svelte';
	import PrivateHistoryTab from './PrivateHistoryTab.svelte';
	import PrivateWhiteSlipsTab from './PrivateWhiteSlipsTab.svelte';

	type WorkspaceTab = 'grades' | 'history' | 'demerits' | 'white_slips';
	type SortMode = 'name' | 'id';

	interface Props {
		classId: Id<'esl_classes'>;
		className?: string;
		classType?: EslClassType;
		cohortGrade?: number;
		meetings?: readonly { day: EslDay; period: number }[];
		scheduledSlots?: readonly ScheduledClassSlot[];
		semesterEvents?: readonly ScheduleEventInput[];
		teacherName?: string;
		viewerId?: string;
		semesterId: Id<'esl_semesters'> | null;
		todayDate: string;
		students: readonly SeatingStudent[];
		labelByStudentId: ReadonlyMap<Id<'esl_students'>, string>;
		canEdit: boolean;
		isAssignedTeacher: boolean;
		isDuringClass?: boolean;
		scheduledLastClassDate?: string | null;
		onVisitDate?: (date: string) => void;
		gradesTab?: Snippet<
			[
				{
					sortMode: SortMode;
					searchQuery: string;
					searchActive: boolean;
					orderedStudents: SeatingStudent[];
					filteredStudents: SeatingStudent[];
					registerFocusFirstCell: (fn: (() => boolean) | null) => void;
				}
			]
		>;
	}

	let {
		classId,
		className = 'Class',
		classType = 'Comm',
		cohortGrade = 7,
		meetings = [],
		scheduledSlots = [],
		semesterEvents = [],
		teacherName = '',
		viewerId = '',
		semesterId,
		todayDate,
		students,
		labelByStudentId,
		canEdit,
		isAssignedTeacher,
		isDuringClass = false,
		scheduledLastClassDate = null,
		onVisitDate,
		gradesTab
	}: Props = $props();

	let activeTab = $state<WorkspaceTab>('grades');
	let sortMode = $state<SortMode>('name');
	let searchQuery = $state('');
	let scoresRevealed = $state(false);
	let searchInputEl = $state<HTMLInputElement | null>(null);
	let focusFirstGradeCell: (() => boolean) | null = null;

	function registerFocusFirstCell(fn: (() => boolean) | null) {
		focusFirstGradeCell = fn;
	}

	const isBlurred = $derived(isDuringClass && !scoresRevealed);
	const hasSearchText = $derived(searchQuery.length > 0);
	const searchActive = $derived(hasActiveStudentFilter(searchQuery));

	const orderedStudents = $derived.by(() => {
		const active = students.filter((student) => student.status === 'active');
		if (sortMode === 'id') {
			return [...active].sort((a, b) =>
				compareStudentIdNumeric(a.schoolStudentId, b.schoolStudentId)
			);
		}
		return [...active].sort((a, b) => {
			const aEng = (a.englishName ?? '').trim();
			const bEng = (b.englishName ?? '').trim();
			if (aEng !== bEng) {
				if (!aEng) return 1;
				if (!bEng) return -1;
				const engCmp = aEng.localeCompare(bEng, 'en', { sensitivity: 'base' });
				if (engCmp !== 0) return engCmp;
			}
			const zhCmp = a.chineseName.localeCompare(b.chineseName, 'zh-Hant');
			if (zhCmp !== 0) return zhCmp;
			return compareStudentIdNumeric(a.schoolStudentId, b.schoolStudentId);
		});
	});

	const filteredStudents = $derived.by(() => {
		if (!hasActiveStudentFilter(searchQuery)) return orderedStudents;
		return orderedStudents.filter((student) =>
			matchesStudentMultiFilter(searchQuery, [
				studentDisplayName(student, labelByStudentId),
				student.englishName,
				student.chineseName,
				student.schoolStudentId
			])
		);
	});

	function toKeyTarget(target: EventTarget | null): PrivateKeyTarget | null {
		const modalOpen =
			typeof document !== 'undefined' &&
			document.querySelector('[role="dialog"][aria-modal="true"]') !== null;
		if (!(target instanceof HTMLElement)) {
			return modalOpen ? { inModalDialog: true } : null;
		}
		const input = target instanceof HTMLInputElement ? target : null;
		return {
			tagName: target.tagName,
			type: input?.type,
			inputMode: input?.inputMode || target.getAttribute('inputmode') || undefined,
			isContentEditable: target.isContentEditable,
			isSearchInput: target === searchInputEl,
			inModalDialog: modalOpen || target.closest('[role="dialog"][aria-modal="true"]') !== null,
			isGradeMathInput: target.dataset.gradeMathInput === 'true'
		};
	}

	function handleWindowKeydown(event: KeyboardEvent) {
		const action = resolvePrivateWindowKeyAction(
			{
				key: event.key,
				ctrlKey: event.ctrlKey,
				metaKey: event.metaKey,
				altKey: event.altKey,
				isComposing: event.isComposing,
				defaultPrevented: event.defaultPrevented,
				target: toKeyTarget(event.target)
			},
			hasSearchText
		);
		if (!action) return;

		if (action.kind === 'clear-filter') {
			event.preventDefault();
			searchQuery = '';
			return;
		}

		if (!searchInputEl) return;
		event.preventDefault();

		// Focus search first so any focused grade cell fires blur and commits its pending edit
		// while the student row is still mounted.
		searchInputEl.focus();

		if (action.kind === 'focus-search') {
			searchInputEl.select();
			return;
		}

		searchInputEl.value = action.char;
		searchInputEl.setSelectionRange(action.char.length, action.char.length);
		searchQuery = action.char;
	}

	function handleSearchKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape') {
			event.preventDefault();
			event.stopPropagation();
			searchQuery = '';
			searchInputEl?.blur();
			return;
		}
		if (
			(event.key === 'Enter' || event.key === 'ArrowDown') &&
			!event.isComposing &&
			!event.ctrlKey &&
			!event.metaKey &&
			!event.altKey &&
			activeTab === 'grades' &&
			filteredStudents.length > 0
		) {
			if (focusFirstGradeCell?.()) {
				event.preventDefault();
			}
		}
	}

	const tabs: ReadonlyArray<{ id: WorkspaceTab; label: string }> = [
		{ id: 'grades', label: 'Grades' },
		{ id: 'history', label: 'History' },
		{ id: 'demerits', label: 'Violations' },
		{ id: 'white_slips', label: 'White Slips' }
	];
</script>

<svelte:window onkeydown={handleWindowKeydown} />

<div class="flex flex-col gap-4" data-testid="private-workspace.root">
	<p class="text-muted-foreground text-xs" data-testid="private-workspace.descriptor">
		Teacher-only records for {className} — grades, daily history, violations, and White Slips.
	</p>
	{#if isDuringClass}
		<div
			data-testid="private-workspace.privacy-banner"
			class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm text-amber-950 dark:border-amber-800/80 dark:bg-amber-950/40 dark:text-amber-100"
		>
			<div class="flex items-center gap-2">
				{#if isBlurred}
					<EyeOff class="size-4 shrink-0 text-amber-700 dark:text-amber-300" />
					<span>
						<strong>Class is in session.</strong> Private scores are blurred by default. Hover to peek
						or reveal temporarily.
					</span>
				{:else}
					<Eye class="size-4 shrink-0 text-amber-700 dark:text-amber-300" />
					<span>
						<strong>Scores revealed</strong> while class is in session. Blur again before stepping away.
					</span>
				{/if}
			</div>
			<button
				type="button"
				data-testid="private-workspace.privacy-toggle"
				class="inline-flex items-center gap-1.5 rounded-md border border-amber-400 bg-white px-3 py-1 text-xs font-semibold text-amber-900 transition-colors hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-900/60 dark:text-amber-100 dark:hover:bg-amber-900"
				onclick={() => {
					scoresRevealed = !scoresRevealed;
				}}
			>
				{#if isBlurred}
					<Eye class="size-3.5" />
					Reveal scores
				{:else}
					<EyeOff class="size-3.5" />
					Blur scores
				{/if}
			</button>
		</div>
	{/if}

	<div class="flex flex-wrap items-center justify-between gap-3 border-b pb-3">
		<div
			role="tablist"
			aria-label="Private workspace sections"
			class="bg-muted inline-flex rounded-lg p-1"
		>
			{#each tabs as tab (tab.id)}
				<button
					type="button"
					role="tab"
					aria-selected={activeTab === tab.id}
					data-testid={`private-workspace.tab-${tab.id}`}
					class={`rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors ${
						activeTab === tab.id
							? 'bg-background text-foreground shadow-xs'
							: 'text-muted-foreground hover:text-foreground'
					}`}
					onclick={() => {
						activeTab = tab.id;
					}}
				>
					{tab.label}
				</button>
			{/each}
		</div>

		<div class="flex flex-wrap items-center gap-2.5">
			<div class="relative">
				<Search
					class="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2"
				/>
				<input
					bind:this={searchInputEl}
					type="search"
					bind:value={searchQuery}
					onkeydown={handleSearchKeydown}
					placeholder="Type names (Amy, Bob)…"
					title="Type any letter to filter, or press / for student ID or Chinese name. Separate multiple students with commas."
					aria-label="Search students"
					data-testid="private-workspace.search"
					class="border-input bg-background ring-offset-background placeholder:text-muted-foreground focus-visible:ring-ring h-9 w-60 rounded-md border py-1 pr-12 pl-8 text-sm focus-visible:ring-2 focus-visible:outline-none sm:w-72"
				/>
				{#if hasSearchText}
					<button
						type="button"
						aria-label="Clear search"
						class="text-muted-foreground hover:text-foreground absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5"
						onclick={() => {
							searchQuery = '';
							searchInputEl?.focus();
						}}
					>
						<X class="size-3.5" />
					</button>
				{:else}
					<kbd
						class="text-muted-foreground border-border bg-muted pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 rounded border px-1.5 py-0.5 font-mono text-[10px]"
					>
						/
					</kbd>
				{/if}
			</div>

			<div
				role="group"
				aria-label="Sort students"
				data-testid="private-workspace.sort-toggle"
				class="bg-muted inline-flex rounded-full p-0.5"
			>
				<button
					type="button"
					data-testid="private-workspace.sort-name"
					aria-pressed={sortMode === 'name'}
					class={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-medium transition-colors ${
						sortMode === 'name'
							? 'bg-background text-foreground shadow-xs'
							: 'text-muted-foreground hover:text-foreground'
					}`}
					onclick={() => {
						sortMode = 'name';
					}}
				>
					<ArrowDownAZ class="size-3.5" />
					Name
				</button>
				<button
					type="button"
					data-testid="private-workspace.sort-id"
					aria-pressed={sortMode === 'id'}
					class={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-medium transition-colors ${
						sortMode === 'id'
							? 'bg-background text-foreground shadow-xs'
							: 'text-muted-foreground hover:text-foreground'
					}`}
					onclick={() => {
						sortMode = 'id';
					}}
				>
					<Hash class="size-3.5" />
					ID
				</button>
			</div>
		</div>
	</div>

	<div
		data-testid="private-workspace.content"
		class={isBlurred ? 'blur-md transition-[filter] duration-150 hover:blur-none' : ''}
	>
		{#if activeTab === 'grades'}
			{#if gradesTab}
				{@render gradesTab({
					sortMode,
					searchQuery,
					searchActive,
					orderedStudents,
					filteredStudents,
					registerFocusFirstCell
				})}
			{:else}
				<div
					data-testid="private-workspace.grades-placeholder"
					class="border-border bg-card text-muted-foreground rounded-lg border border-dashed p-10 text-center text-sm"
				>
					Gradebook arrives in Slice 3.
				</div>
			{/if}
		{:else if activeTab === 'history'}
			<PrivateHistoryTab
				{classId}
				{semesterId}
				{todayDate}
				{isDuringClass}
				{scheduledLastClassDate}
				{filteredStudents}
				{labelByStudentId}
				{canEdit}
				{isAssignedTeacher}
				{searchActive}
				{onVisitDate}
			/>
		{:else if activeTab === 'demerits'}
			<PrivateDemeritsTab
				{classId}
				{className}
				{cohortGrade}
				{meetings}
				{scheduledSlots}
				{teacherName}
				{viewerId}
				{semesterId}
				{todayDate}
				{orderedStudents}
				{searchQuery}
				{labelByStudentId}
				{canEdit}
			/>
		{:else}
			<PrivateWhiteSlipsTab
				{classId}
				{className}
				{classType}
				{cohortGrade}
				{meetings}
				{scheduledSlots}
				{semesterEvents}
				{teacherName}
				{semesterId}
				{todayDate}
				{orderedStudents}
				{searchQuery}
				{labelByStudentId}
				{canEdit}
			/>
		{/if}
	</div>
</div>
