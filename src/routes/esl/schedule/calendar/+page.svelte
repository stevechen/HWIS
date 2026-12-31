<script lang="ts">
	import { useConvexClient } from 'convex-svelte';
	import { api } from '$convex/_generated/api';
	import type { Id } from '$convex/_generated/dataModel';
	import { shiftEslDate } from '$convex/shared/esl_dates';
	import { eslClassShortLabel } from '$convex/shared/esl_cohorts';
	import ScheduleViewToggle from '$lib/components/esl/ScheduleViewToggle.svelte';
	import { Button } from '$lib/components/ui/button';
	import { useEslQuery } from '$lib/esl/auth.svelte';
	import { pickDefaultSemester } from '$lib/esl-semesters';
	import { taipeiDate } from '$lib/esl/time';
	import { useViewer } from '$lib/viewer.svelte';
	import TeacherCalendar from './TeacherCalendar.svelte';
	import { buildCalendarFragments } from './calendar-weeks';

	/**
	 * The teacher's per-class semester calendar page (ticket #196). Thin
	 * wiring over three reactive reads: the `teacherDays` join for the
	 * semester's meeting rows, the class roster for the headcount readout,
	 * and the teacher's own notes. Everything renders through
	 * `TeacherCalendar`, which owns the iteration-10 geometry.
	 */

	const session = useViewer();
	const client = useConvexClient();
	const teacherId = $derived(session.viewer?._id ?? null);

	const initialParams =
		typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
	const paramSemesterId = initialParams?.get('semesterId') ?? '';
	const paramClassId = initialParams?.get('classId') ?? '';

	// Wall-clock today, reticked every minute so Today/Next markers and past
	// hatching roll over without a reload (never sent to queries as a range
	// edge except the finals-TBD clamp, which is inherently a view concern).
	let now = $state(new Date());
	$effect(() => {
		const id = setInterval(() => {
			now = new Date();
		}, 60000);
		return () => clearInterval(id);
	});
	const today = $derived(taipeiDate(now));

	const semestersQuery = useEslQuery(api.esl.semesters.list, () => ({}));
	const semesters = $derived(semestersQuery.data ?? []);
	let selectedSemesterId = $state<Id<'esl_semesters'> | ''>('');
	$effect(() => {
		if (selectedSemesterId === '' && semesters.length > 0) {
			const matched = paramSemesterId
				? semesters.find((entry) => entry._id === paramSemesterId)
				: undefined;
			selectedSemesterId =
				matched?._id ?? pickDefaultSemester(semesters, today)?._id ?? semesters[0]._id;
		}
	});
	const semester = $derived(semesters.find((entry) => entry._id === selectedSemesterId) ?? null);

	const classesQuery = useEslQuery(api.esl.classes.listByTeacher, () =>
		teacherId ? { teacherId } : 'skip'
	);
	const teacherClasses = $derived(
		(classesQuery.data ?? []).filter((entry) => entry.status === 'active')
	);

	// The read window is the whole semester: the join needs later exams for
	// oral marks and per-term counts, and clamps to the derived end itself.
	// Before the first final exists the window ends at today (finals TBD).
	// A future semester has no today inside it, so show the planned term
	// (bounded) rather than collapsing to its start day.
	const effectiveToDate = $derived.by(() => {
		if (semester === null) return today;
		if (semester.derivedEnd !== null) return semester.derivedEnd;
		if (today >= semester.startDate) return today;
		return shiftEslDate(semester.startDate, 180);
	});
	const daysQuery = useEslQuery(api.esl.schedule.teacherDays, () =>
		teacherId && semester
			? {
					teacherId,
					semesterId: semester._id,
					fromDate: semester.startDate,
					toDate: effectiveToDate
				}
			: 'skip'
	);
	const rows = $derived(daysQuery.data ?? []);

	// One menu entry per class the join returned rows for, so the menu and
	// the data can never disagree (e.g. other-year classes stay out).
	const options = $derived(
		[...new Set(rows.map((row) => row.classId))].map((classId) => {
			const record = teacherClasses.find((entry) => entry._id === classId);
			const first = rows.find((row) => row.classId === classId);
			return {
				id: classId,
				name: record?.name ?? 'Class',
				short: record ? eslClassShortLabel(record.name) : 'Class',
				type: record?.type ?? first?.type ?? 'CLIL',
				room: record?.room ?? null,
				headcount: 0
			};
		})
	);
	let selectedClassId = $state('');
	$effect(() => {
		if (selectedClassId === '' && options.length > 0) {
			const matched = paramClassId
				? options.find((option) => option.id === paramClassId)
				: undefined;
			selectedClassId = matched?.id ?? options[0].id;
		}
	});
	const selectedOption = $derived(options.find((option) => option.id === selectedClassId) ?? null);

	const rosterQuery = useEslQuery(api.esl.classes.getRoster, () =>
		selectedClassId ? { classId: selectedClassId as Id<'esl_classes'> } : 'skip'
	);
	const classes = $derived(
		options.map((option) => ({
			...option,
			headcount: option.id === selectedClassId ? (rosterQuery.data?.students.length ?? 0) : 0
		}))
	);

	const classRows = $derived(rows.filter((row) => row.classId === selectedClassId));
	const calendar = $derived(
		buildCalendarFragments({
			rows: classRows,
			semesterStart: semester?.startDate ?? today,
			today
		})
	);

	// The notes seam degrades to empty boxes: while the query loads (or when
	// the teacher wrote nothing) every card still renders its note box.
	const notesQuery = useEslQuery(api.esl.notes.listByClass, () =>
		selectedClassId ? { classId: selectedClassId as Id<'esl_classes'> } : 'skip'
	);
	const notes = $derived(
		Object.fromEntries((notesQuery.data ?? []).map((note) => [note.date, note.text]))
	);

	let saveError = $state('');
	async function saveNote(date: string, text: string) {
		if (!selectedClassId) return;
		saveError = '';
		try {
			await client.mutation(api.esl.notes.upsert, {
				classId: selectedClassId as Id<'esl_classes'>,
				date,
				text
			});
		} catch (error) {
			saveError = error instanceof Error ? error.message : 'Could not save the note.';
		}
	}

	const loading = $derived(
		session.status === 'loading' ||
			semestersQuery.isLoading ||
			classesQuery.isLoading ||
			daysQuery.isLoading
	);
	const loadError = $derived(semestersQuery.error ?? classesQuery.error ?? daysQuery.error ?? null);
</script>

<svelte:head>
	<title>ESL class calendar</title>
</svelte:head>

<div class="mx-auto min-h-screen w-full max-w-6xl space-y-6 p-6 pb-32 sm:p-8">
	<header class="flex flex-wrap items-start justify-between gap-4">
		<div>
			<h1 class="text-2xl font-bold text-emerald-900 dark:text-emerald-100">
				My Semester Schedule
			</h1>
			<p class="text-muted-foreground mt-1 text-sm">
				Week-by-week calendar with holidays, exams, and per-class notes.
			</p>
		</div>
		<ScheduleViewToggle
			active="calendar"
			semesterId={semester?._id ?? null}
			classId={selectedClassId || null}
		/>
	</header>

	{#if session.status === 'loading'}
		<p role="status" aria-label="Loading" class="text-muted-foreground text-sm">Loading…</p>
	{:else if !teacherId || !session.isEslStaff}
		<p data-testid="teacher-calendar.denied" class="text-sm">This calendar is for ESL teachers.</p>
	{:else if loading}
		<p role="status" aria-label="Loading" class="text-muted-foreground text-sm">Loading…</p>
	{:else if loadError}
		<p data-testid="teacher-calendar.error" class="text-destructive text-sm">
			Could not load the calendar.
		</p>
	{:else if !semester}
		<div
			data-testid="teacher-calendar.no-semester"
			class="border-border bg-card rounded-xl border border-dashed p-8 text-center"
		>
			<p class="text-sm font-medium">No semester set up yet.</p>
			<p class="text-muted-foreground mt-1 text-sm">
				{#if session.isEslAdmin}
					Create the current semester in Admin to populate the teaching calendar.
				{:else}
					Your calendar will appear here once an ESL admin creates a semester.
				{/if}
			</p>
			{#if session.isEslAdmin}
				<div class="mt-4">
					<Button href="/esl/admin/semesters" size="sm">Set up a semester</Button>
				</div>
			{/if}
		</div>
	{:else if options.length === 0 || !selectedOption}
		<div
			data-testid="teacher-calendar.empty"
			class="border-border bg-card space-y-3 rounded-xl border border-dashed p-8 text-center"
		>
			{#if semesters.length > 1}
				<div class="flex items-center justify-center gap-2">
					<label for="semester-picker" class="text-sm font-medium">Semester</label>
					<select
						id="semester-picker"
						data-testid="teacher-calendar.semester-picker"
						class="border-input bg-background rounded border px-2 py-1 text-sm"
						value={selectedSemesterId}
						onchange={(e) =>
							(selectedSemesterId = (e.currentTarget as HTMLSelectElement)
								.value as Id<'esl_semesters'>)}
					>
						{#each semesters as s (s._id)}
							<option value={s._id}>{s.year} {s.term}</option>
						{/each}
					</select>
				</div>
			{/if}
			<p class="text-sm font-medium">No meetings scheduled this semester.</p>
			<p class="text-muted-foreground text-sm">
				{#if session.isEslAdmin}
					Assign classes and meeting periods in Admin → Classes to populate this calendar.
				{:else}
					Once an ESL admin assigns your classes and schedule, your calendar will appear here.
				{/if}
			</p>
			<div class="flex flex-wrap justify-center gap-2 pt-1">
				<Button variant="outline" size="sm" href="/esl/classroom">Browse all classes</Button>
				{#if session.isEslAdmin}
					<Button size="sm" href="/esl/admin/classes">Assign classes in Admin</Button>
				{/if}
			</div>
		</div>
	{:else}
		<div class="flex items-center gap-2">
			<label for="semester-picker" class="text-sm font-medium">Semester</label>
			<select
				id="semester-picker"
				data-testid="teacher-calendar.semester-picker"
				class="border-input bg-background rounded border px-2 py-1 text-sm"
				value={selectedSemesterId}
				onchange={(e) =>
					(selectedSemesterId = (e.currentTarget as HTMLSelectElement)
						.value as Id<'esl_semesters'>)}
			>
				{#each semesters as s (s._id)}
					<option value={s._id}>{s.year} {s.term}</option>
				{/each}
			</select>
		</div>
		<TeacherCalendar
			{classes}
			{selectedClassId}
			{today}
			allRows={rows}
			fragments={calendar.fragments}
			nextDate={calendar.nextDate}
			{notes}
			skipInitialAutoJump={Boolean(paramClassId)}
			onSelectClass={(classId) => {
				selectedClassId = classId;
			}}
			onSaveNote={saveNote}
		/>
		{#if saveError}
			<p
				data-testid="teacher-calendar.save-error"
				role="alert"
				class="mt-2 text-sm text-red-700 dark:text-red-300"
			>
				{saveError}
			</p>
		{/if}
	{/if}
</div>
