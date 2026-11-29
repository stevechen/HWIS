<script lang="ts">
	import { api } from '$convex/_generated/api';
	import { useViewer } from '$lib/viewer.svelte';
	import { useEslQuery } from '$lib/esl/auth.svelte';
	import { taipeiDate } from '$lib/esl/time';
	import TeacherScheduleTable from '$lib/components/esl/TeacherScheduleTable.svelte';
	import { buildEventNoteMap } from '$lib/esl-schedule-list';
	import { pickDefaultSemester } from '$lib/esl-semesters';

	const session = useViewer();

	const teacherId = $derived(session.viewer?._id);

	const semestersQuery = useEslQuery(api.esl.semesters.list, () => ({}));
	const semesters = $derived(semestersQuery.data ?? []);

	const today = taipeiDate(new Date());

	let pickedSemesterId = $state<string | null>(null);
	const selected = $derived(
		semesters.find((semester) => semester._id === pickedSemesterId) ??
			pickDefaultSemester(semesters, today) ??
			semesters[0] ??
			null
	);

	let pickedClassId = $state<string | null>(null);

	const daysQuery = useEslQuery(api.esl.schedule.teacherDays, () =>
		teacherId !== undefined && selected !== null
			? {
					teacherId,
					semesterId: selected._id,
					fromDate: selected.startDate,
					toDate: selected.derivedEnd ?? today
				}
			: 'skip'
	);

	const classesQuery = useEslQuery(api.esl.classes.listByTeacher, () =>
		teacherId !== undefined ? { teacherId } : 'skip'
	);

	const eventsQuery = useEslQuery(api.esl.events.listBySemester, () =>
		selected !== null ? { semesterId: selected._id } : 'skip'
	);

	const rows = $derived(daysQuery.data ?? []);
	const teacherClasses = $derived(classesQuery.data ?? []);
	const selectedClassId = $derived(
		teacherClasses.some((cls) => cls._id === pickedClassId)
			? pickedClassId
			: (teacherClasses[0]?._id ?? null)
	);
	const selectedClass = $derived(teacherClasses.find((cls) => cls._id === selectedClassId) ?? null);
	const visibleRows = $derived(
		selectedClassId === null ? [] : rows.filter((row) => row.classId === selectedClassId)
	);

	const classNames = $derived<Record<string, string>>(
		Object.fromEntries(
			(classesQuery.data ?? []).map((cls): [string, string] => [cls._id, cls.name])
		)
	);
	const eventNotes = $derived(buildEventNoteMap(eventsQuery.data ?? []));

	const semesterLabel = $derived(selected === null ? '' : `${selected.year} ${selected.term}`);
	const finalsTbd = $derived(selected !== null && selected.derivedEnd === null);
	const loading = $derived(semestersQuery.isLoading || daysQuery.isLoading);
</script>

<div class="mx-auto w-full max-w-6xl p-8">
	<h1
		data-testid="esl-schedule.title"
		class="text-2xl font-bold text-emerald-900 dark:text-emerald-100"
	>
		My Semester Schedule
	</h1>
	<p class="text-muted-foreground mt-2">
		Your semester as a chronological table — countdown, date, description, and note.
		<a
			href="/esl/schedule/calendar"
			class="font-medium text-emerald-800 hover:underline dark:text-emerald-200"
		>
			Open the calendar view
		</a>
		.
	</p>

	{#if semestersQuery.isLoading}
		<p data-testid="esl-schedule.loading" class="mt-6">Loading semesters…</p>
	{:else if selected === null}
		<p data-testid="esl-schedule.empty" class="mt-6">
			No semester is set up yet. Your schedule appears here once an admin creates one.
		</p>
	{:else}
		<div class="mt-6 flex flex-wrap items-end gap-4">
			<label class="flex flex-col gap-1 text-sm font-medium">
				Semester
				<select
					data-testid="esl-schedule.semester"
					aria-label="Semester"
					class="rounded border px-2 py-1"
					value={selected._id}
					onchange={(event) => {
						pickedSemesterId = event.currentTarget.value;
					}}
				>
					{#each semesters as semester (semester._id)}
						<option value={semester._id}>{semester.year} {semester.term}</option>
					{/each}
				</select>
			</label>
			<label class="flex flex-col gap-1 text-sm font-medium">
				Class
				<select
					data-testid="esl-schedule.class"
					aria-label="Select class"
					class="rounded border px-2 py-1"
					value={selectedClassId ?? ''}
					onchange={(event) => {
						pickedClassId = event.currentTarget.value;
					}}
				>
					{#each teacherClasses as cls (cls._id)}
						<option value={cls._id}>{cls.name}</option>
					{/each}
				</select>
			</label>
		</div>

		{#if finalsTbd}
			<p
				data-testid="esl-schedule.finals-tbd"
				class="mt-4 rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/30 dark:text-amber-100"
			>
				Final exams TBD — showing {selected.startDate} through today until exams are entered.
			</p>
		{/if}

		{#if loading}
			<p data-testid="esl-schedule.loading-rows" class="mt-6">Loading schedule…</p>
		{:else if selectedClass === null}
			<p data-testid="esl-schedule.no-class" class="mt-6">No class assigned yet.</p>
		{:else if visibleRows.length === 0}
			<p data-testid="esl-schedule.no-rows" class="mt-6">No meetings in this range yet.</p>
		{:else}
			<div class="mt-4">
				<TeacherScheduleTable
					rows={visibleRows}
					{classNames}
					{eventNotes}
					downloadName={`${semesterLabel} ${selectedClass.name} schedule`}
					semesterStart={selected.startDate}
				/>
			</div>
		{/if}
	{/if}
</div>
