<script lang="ts">
	import { api } from '$convex/_generated/api';
	import ScheduleViewToggle from '$lib/components/esl/ScheduleViewToggle.svelte';
	import TeacherScheduleTable from '$lib/components/esl/TeacherScheduleTable.svelte';
	import { Button } from '$lib/components/ui/button';
	import { useEslQuery } from '$lib/esl/auth.svelte';
	import { buildEventNoteMap } from '$lib/esl-schedule-list';
	import { pickDefaultSemester } from '$lib/esl-semesters';
	import { taipeiDate } from '$lib/esl/time';
	import { useViewer } from '$lib/viewer.svelte';

	const session = useViewer();
	const teacherId = $derived(session.viewer?._id);

	const initialParams =
		typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;

	const semestersQuery = useEslQuery(api.esl.semesters.list, () => ({}));
	const semesters = $derived(semestersQuery.data ?? []);

	const today = taipeiDate(new Date());

	let pickedSemesterId = $state<string | null>(initialParams?.get('semesterId') ?? null);
	const selected = $derived(
		semesters.find((semester) => semester._id === pickedSemesterId) ??
			pickDefaultSemester(semesters, today) ??
			semesters[0] ??
			null
	);

	let pickedClassId = $state<string | null>(initialParams?.get('classId') ?? null);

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

<div class="mx-auto w-full max-w-6xl p-6 sm:p-8">
	<header class="flex flex-wrap items-start justify-between gap-4">
		<div>
			<h1
				data-testid="esl-schedule.title"
				class="text-2xl font-bold text-emerald-900 dark:text-emerald-100"
			>
				My Semester Schedule
			</h1>
			<p class="text-muted-foreground mt-1 text-sm">
				Chronological table of class meetings, exam countdowns, and notes.
			</p>
		</div>
		<ScheduleViewToggle
			active="list"
			semesterId={selected?._id ?? null}
			classId={selectedClassId}
		/>
	</header>

	{#if semestersQuery.isLoading}
		<p data-testid="esl-schedule.loading" class="text-muted-foreground mt-6 text-sm">
			Loading semesters…
		</p>
	{:else if selected === null}
		<div
			data-testid="esl-schedule.empty"
			class="border-border bg-card mt-6 rounded-xl border border-dashed p-8 text-center"
		>
			<p class="text-sm font-medium">No semester is set up yet.</p>
			<p class="text-muted-foreground mt-1 text-sm">
				{#if session.isEslAdmin}
					Create the current semester in Admin to generate class schedules.
				{:else}
					Your schedule will appear here once an ESL admin sets up the semester.
				{/if}
			</p>
			{#if session.isEslAdmin}
				<div class="mt-4">
					<Button href="/esl/admin/semesters" size="sm">Set up a semester</Button>
				</div>
			{/if}
		</div>
	{:else}
		<div class="mt-6 flex flex-wrap items-end gap-4">
			<label class="flex flex-col gap-1 text-sm font-medium">
				Semester
				<select
					data-testid="esl-schedule.semester"
					aria-label="Semester"
					class="border-input bg-background rounded border px-2 py-1"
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
			{#if teacherClasses.length > 0}
				<label class="flex flex-col gap-1 text-sm font-medium">
					Class
					<select
						data-testid="esl-schedule.class"
						aria-label="Select class"
						class="border-input bg-background rounded border px-2 py-1"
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
			{/if}
			{#if selectedClass !== null}
				<a
					href={`/esl/classroom/${selectedClass._id}`}
					data-testid="esl-schedule.open-classroom"
					class="inline-flex h-8 items-center rounded-md border border-emerald-700 bg-emerald-50 px-3 text-xs font-semibold text-emerald-900 transition-colors hover:bg-emerald-100 dark:bg-emerald-950/30 dark:text-emerald-100 dark:hover:bg-emerald-900/40"
				>
					Open Classroom
				</a>
			{/if}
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
			<p data-testid="esl-schedule.loading-rows" class="text-muted-foreground mt-6 text-sm">
				Loading schedule…
			</p>
		{:else if selectedClass === null}
			<div
				data-testid="esl-schedule.no-class"
				class="border-border bg-card mt-6 rounded-xl border border-dashed p-8 text-center"
			>
				<p class="text-sm font-medium">No classes are assigned to your account yet.</p>
				<p class="text-muted-foreground mt-1 text-sm">
					{#if session.isEslAdmin}
						Assign yourself or another teacher in Admin → Classes to see meetings here.
					{:else}
						Once an ESL admin assigns your classes, your semester schedule will appear here.
					{/if}
				</p>
				<div class="mt-4 flex flex-wrap justify-center gap-2">
					<Button variant="outline" size="sm" href="/esl/classroom">Browse all classes</Button>
					{#if session.isEslAdmin}
						<Button size="sm" href="/esl/admin/classes">Assign classes in Admin</Button>
					{/if}
				</div>
			</div>
		{:else if visibleRows.length === 0}
			<div
				data-testid="esl-schedule.no-rows"
				class="border-border bg-card mt-6 rounded-xl border border-dashed p-8 text-center"
			>
				<p class="text-sm font-medium">
					No meetings are scheduled for this class in the selected semester.
				</p>
				{#if session.isEslAdmin}
					<div class="mt-4">
						<Button variant="outline" size="sm" href="/esl/admin/classes">
							Open Admin → Classes
						</Button>
					</div>
				{/if}
			</div>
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
