<script lang="ts">
	import { fly } from 'svelte/transition';
	import { useConvexClient } from 'convex-svelte';
	import type { FunctionReturnType } from 'convex/server';
	import { page } from '$app/state';
	import { api } from '$convex/_generated/api';
	import type { Id } from '$convex/_generated/dataModel';
	import { useEslQuery } from '$lib/esl/auth.svelte';
	import { schoolYearOf } from '$lib/esl/time';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import * as NativeSelect from '$lib/components/ui/native-select/index.js';
	import * as Table from '$lib/components/ui/table';
	import { Badge } from '$lib/components/ui/badge';
	import { ArrowRight, Check, MoreHorizontal, UserPlus, UserRoundX } from '@lucide/svelte';
	import ImportRoster from '$lib/components/esl/roster/ImportRoster.svelte';
	import EnrollStudentDialog from './EnrollStudentDialog.svelte';
	import MoveStudentDialog, { type PendingStudentMove } from './MoveStudentDialog.svelte';
	import TransferOutDialog, { type TransferStudent } from './TransferOutDialog.svelte';

	const client = useConvexClient();
	const currentSchoolYear = schoolYearOf(new Date());
	let selectedYear = $state(page.url.searchParams.get('year') ?? currentSchoolYear);
	let notice = $state('');

	const overviewQuery = useEslQuery(
		api.esl.yearStatus.overview,
		() => (selectedYear ? { year: selectedYear } : 'skip'),
		'admin'
	);
	const overview = $derived(overviewQuery.data ?? null);
	const previousYear = $derived.by(() => {
		const start = Number(selectedYear.slice(0, 4));
		return Number.isInteger(start) ? `${start - 1}-${start}` : selectedYear;
	});
	const years = $derived(
		[...new Set([...(overview?.years ?? []), selectedYear, previousYear])].sort().reverse()
	);
	let importOpen = $state(
		page.url.hash === '#import' || page.url.searchParams.get('import') === '1'
	);
	let readinessOpen = $state(false);
	const readinessQuery = useEslQuery(
		api.esl.yearStatus.readiness,
		() =>
			readinessOpen && overview?.hasRoster && !overview.confirmed ? { year: selectedYear } : 'skip',
		'admin'
	);
	const readiness = $derived(readinessQuery.data ?? null);
	let confirmingRoster = $state(false);
	let readinessError = $state('');

	async function confirmRoster() {
		if (!readiness) return;
		confirmingRoster = true;
		readinessError = '';
		try {
			await client.mutation(api.esl.yearStatus.confirm, { year: selectedYear });
			notice = `Roster confirmed for ${selectedYear}`;
			readinessOpen = false;
		} catch (cause) {
			readinessError = cause instanceof Error ? cause.message : 'Could not confirm this roster';
		} finally {
			confirmingRoster = false;
		}
	}

	let withdrawingSignoff = $state(false);
	let signoffError = $state('');
	async function undoRosterConfirmation() {
		withdrawingSignoff = true;
		signoffError = '';
		try {
			await client.mutation(api.esl.yearStatus.unconfirm, {
				year: selectedYear
			});
			notice = `Roster sign-off withdrawn for ${selectedYear}.`;
		} catch (cause) {
			signoffError =
				cause instanceof Error ? cause.message : 'Could not withdraw roster confirmation';
		} finally {
			withdrawingSignoff = false;
		}
	}

	type SearchHit = FunctionReturnType<typeof api.esl.transfers.search>[number];
	let searchDraft = $state('');
	let searchTerm = $state('');
	let includeDisabled = $state(false);
	let reactivatingStudentId = $state<Id<'esl_students'> | ''>('');
	let reactivationError = $state('');
	let selectedStudentId = $state<Id<'esl_students'> | ''>('');
	const searchQuery = useEslQuery(
		api.esl.transfers.search,
		() =>
			searchTerm ? { year: selectedYear, query: searchTerm, limit: 25, includeDisabled } : 'skip',
		'admin'
	);
	const searchHits = $derived(searchQuery.data ?? []);
	const selectedStudent = $derived(searchHits.find((hit) => hit._id === selectedStudentId));

	function searchStudents(event: SubmitEvent) {
		event.preventDefault();
		searchTerm = searchDraft.trim();
		selectedStudentId = '';
	}

	function changeYear(value: string) {
		selectedYear = value;
		searchDraft = '';
		searchTerm = '';
		selectedStudentId = '';
		includeDisabled = false;
		notice = '';
	}

	async function reactivateStudent(hit: SearchHit) {
		reactivatingStudentId = hit._id;
		reactivationError = '';
		try {
			await client.mutation(api.esl.students.updateStatus, {
				id: hit._id,
				status: 'active'
			});
			notice = `${hit.englishName ?? hit.chineseName} reactivated for ${selectedYear}`;
		} catch (cause) {
			reactivationError =
				cause instanceof Error ? cause.message : 'Could not reactivate this student';
		} finally {
			reactivatingStudentId = '';
		}
	}

	let restoringYear = $state(false);
	async function restoreSelectedYear() {
		if (!window.confirm(`Restore all archived ESL cohorts in ${selectedYear}?`)) return;
		restoringYear = true;
		reactivationError = '';
		try {
			await client.mutation(api.esl.cohorts.restoreYear, {
				year: selectedYear
			});
			notice = `ESL cohorts restored for ${selectedYear}`;
		} catch (cause) {
			reactivationError =
				cause instanceof Error ? cause.message : 'Could not restore this school year';
		} finally {
			restoringYear = false;
		}
	}

	let enrollDialog = $state(false);
	let transferStudent = $state<TransferStudent | null>(null);
	let pendingMove = $state<PendingStudentMove | null>(null);

	function openEnrollment() {
		if (!overview?.confirmed) return;
		enrollDialog = true;
	}

	function handleEnrolled({
		studentName,
		schoolStudentId
	}: {
		studentName: string;
		schoolStudentId: string;
	}) {
		notice = `Enrolled ${studentName}`;
		if (searchTerm) {
			searchTerm = schoolStudentId;
			searchDraft = schoolStudentId;
		}
	}

	function openTransfer() {
		if (!selectedStudent) return;
		transferStudent = selectedStudent;
	}

	function handleTransferred({
		studentName,
		effectiveDate
	}: {
		studentName: string;
		effectiveDate: string;
	}) {
		notice = `${studentName} transferred out effective ${effectiveDate}`;
		selectedStudentId = '';
	}

	function openMove(kind: 'level' | 'homeroom', hit: SearchHit) {
		pendingMove = { kind, student: hit };
	}

	function handleMoved(message: string) {
		notice = message;
	}

	const historyQuery = useEslQuery(
		api.esl.transfers.history,
		() => (selectedYear ? { year: selectedYear, limit: 20 } : 'skip'),
		'admin'
	);
	const transferHistory = $derived(historyQuery.data ?? []);
</script>

<main class="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-8">
	<header class="flex flex-wrap items-end justify-between gap-4 border-b pb-5">
		<div>
			<p
				class="text-xs font-semibold tracking-[0.16em] text-emerald-800 uppercase dark:text-emerald-200"
			>
				ESL · Administration
			</p>
			<h1 class="mt-2 text-3xl font-semibold tracking-tight">Students</h1>
			<p class="text-muted-foreground mt-1 text-sm">
				Enroll students, record transfers, and manage ESL class placement.
			</p>
		</div>
		<div class="space-y-1">
			<Label for="esl-students-year">School year</Label>
			<NativeSelect.Root
				id="esl-students-year"
				value={selectedYear}
				onchange={(event) => changeYear(event.currentTarget.value)}
				data-testid="esl-admin-students.year"
			>
				{#each years as year (year)}<NativeSelect.Option value={year}>{year}</NativeSelect.Option
					>{/each}
			</NativeSelect.Root>
		</div>
	</header>

	<section aria-label="Student actions" class="space-y-3">
		<div class="flex flex-wrap items-center gap-2">
			<Button
				onclick={openEnrollment}
				disabled={!overview?.confirmed}
				title={!overview?.confirmed ? 'Confirm roster readiness to enroll students' : undefined}
				testId="esl-admin-students.enroll"
			>
				<UserPlus class="size-4" /> Enroll student
			</Button>
			<Button
				variant="outline"
				onclick={openTransfer}
				disabled={!selectedStudent}
				testId="esl-admin-students.transfer-selected"
			>
				<UserRoundX class="size-4" />
				{selectedStudent
					? `Transfer out · ${selectedStudent.englishName ?? selectedStudent.chineseName}`
					: 'Select a student to transfer'}
			</Button>
		</div>
		{#if !overviewQuery.isLoading && !overview?.confirmed}
			<p class="text-muted-foreground text-sm">
				{overview?.hasRoster
					? 'Confirm roster readiness before enrolling students.'
					: 'Enrollment opens after this year’s roster is imported and confirmed.'}
			</p>
		{/if}
		{#if notice}
			<p
				class="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-100"
				role="status"
				aria-live="polite"
				data-testid="esl-admin-students.notice"
			>
				{notice}
			</p>
		{/if}
	</section>

	<section class="space-y-4" aria-labelledby="esl-student-search-heading">
		<div>
			<h2 id="esl-student-search-heading" class="text-lg font-semibold">Find a student</h2>
			<p class="text-muted-foreground text-sm">
				Search by school ID or name. Student records load only after you search.
			</p>
		</div>
		<form class="flex max-w-xl gap-2" onsubmit={searchStudents}>
			<Label class="sr-only" for="esl-student-search">Search by ID or name</Label>
			<Input
				id="esl-student-search"
				bind:value={searchDraft}
				placeholder="School ID, English name, or Chinese name"
				data-testid="esl-admin-students.search"
			/>
			<Button type="submit">Search</Button>
		</form>
		<label class="text-muted-foreground flex items-center gap-2 text-sm">
			<input type="checkbox" bind:checked={includeDisabled} disabled={!searchTerm} />
			Include inactive students and archived classes
		</label>
		{#if reactivationError}<p class="text-sm text-rose-800 dark:text-rose-200" role="alert">
				{reactivationError}
			</p>{/if}
		{#if !searchTerm}
			<p class="text-muted-foreground rounded-lg border border-dashed py-12 text-center text-sm">
				Search to load matching students.
			</p>
		{:else if searchQuery.isLoading}
			<p class="text-muted-foreground py-8 text-center text-sm">Searching…</p>
		{:else if searchHits.length === 0}
			<p class="text-muted-foreground rounded-lg border border-dashed py-12 text-center text-sm">
				No student in {selectedYear} matches “{searchTerm}”.
			</p>
		{:else}
			<Table.Root class="bg-card rounded-lg border">
				<Table.Header
					><Table.Row
						><Table.Head class="w-10"
							><span class="sr-only">Select student for transfer</span></Table.Head
						><Table.Head>Student</Table.Head><Table.Head>School ID</Table.Head><Table.Head
							>Grade</Table.Head
						><Table.Head>Chinese class</Table.Head><Table.Head>ESL class</Table.Head><Table.Head
							class="text-right">More</Table.Head
						></Table.Row
					></Table.Header
				>
				<Table.Body>
					{#each searchHits as hit (hit._id)}
						<Table.Row data-testid="esl-admin-students.search-result">
							<Table.Cell
								><input
									type="radio"
									name="transfer-student"
									value={hit._id}
									bind:group={selectedStudentId}
									disabled={hit.status !== 'active' || hit.cohortStatus !== 'active'}
									aria-label="Select {hit.englishName ?? hit.chineseName} for transfer"
								/></Table.Cell
							>
							<Table.Cell class="font-medium">
								{hit.englishName ?? hit.chineseName}
								{#if hit.status === 'disabled'}<Badge variant="secondary" class="ml-2"
										>Inactive</Badge
									>{/if}
								{#if hit.cohortStatus === 'archived'}<Badge variant="destructive" class="ml-2"
										>Archived class</Badge
									>{/if}
								{#if hit.englishName}<span class="text-muted-foreground block text-xs"
										>{hit.chineseName}</span
									>{/if}
								{#if hit.statusReason}<span class="text-muted-foreground block text-xs"
										>{hit.statusReason}</span
									>{/if}
							</Table.Cell>
							<Table.Cell>{hit.schoolStudentId}</Table.Cell><Table.Cell
								>Grade {hit.grade}</Table.Cell
							><Table.Cell>{hit.homeroom || '—'}</Table.Cell><Table.Cell
								>{hit.cohortLabel}</Table.Cell
							>
							<Table.Cell class="text-right"
								><details class="group relative inline-block">
									<summary
										aria-label="More actions for {hit.englishName ?? hit.chineseName}"
										class="hover:bg-muted flex size-8 cursor-pointer list-none items-center justify-center rounded-md"
										><MoreHorizontal class="size-4" /></summary
									>
									<div
										class="bg-popover absolute right-0 z-20 mt-1 w-48 rounded-lg border p-1 text-left shadow-lg"
									>
										{#if hit.cohortStatus === 'archived'}
											<button
												type="button"
												class="hover:bg-muted w-full rounded px-3 py-2 text-left text-sm"
												onclick={restoreSelectedYear}
											>
												Restore {selectedYear} cohorts
											</button>
										{:else if hit.status === 'disabled'}
											<button
												type="button"
												class="hover:bg-muted w-full rounded px-3 py-2 text-left text-sm disabled:opacity-50"
												disabled={reactivatingStudentId === hit._id}
												onclick={() => reactivateStudent(hit)}
											>
												{reactivatingStudentId === hit._id ? 'Reactivating…' : 'Reactivate student'}
											</button>
										{:else}
											<button
												type="button"
												class="hover:bg-muted w-full rounded px-3 py-2 text-left text-sm"
												onclick={() => openMove('level', hit)}>Move ESL class</button
											>
											<button
												type="button"
												class="hover:bg-muted w-full rounded px-3 py-2 text-left text-sm"
												onclick={() => openMove('homeroom', hit)}>Move Chinese class</button
											>
										{/if}
									</div>
								</details></Table.Cell
							>
						</Table.Row>
					{/each}
				</Table.Body>
			</Table.Root>
		{/if}
	</section>

	{#if overview && !overview.confirmed && !overview.hasRoster}
		<section
			class="rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950 dark:border-amber-700 dark:bg-amber-950/30"
			aria-label="Roster task: import due"
		>
			<div class="flex flex-wrap items-center justify-between gap-3">
				<div>
					<p class="text-xs font-bold tracking-wider uppercase">
						{selectedYear} · yearly roster setup
					</p>
					<h2 class="mt-1 font-semibold">Import this year’s roster</h2>
					<p class="mt-1 text-sm">
						Import the approved roster before reviewing and confirming readiness.
					</p>
				</div>
				<Button
					variant="outline"
					onclick={() => (importOpen = !importOpen)}
					data-testid="esl-admin-students.import.toggle"
				>
					Import roster
					<ArrowRight class="size-4" /></Button
				>
			</div>
		</section>
	{/if}
	{#if overview?.hasRoster || overview?.confirmed}
		<section class="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4">
			<div>
				<h2 class="font-semibold">Roster correction</h2>
				<p class="text-muted-foreground text-sm">
					Import or correct a grade roster for {selectedYear}. Review its changes before applying.
				</p>
			</div>
			<Button variant="outline" onclick={() => (importOpen = !importOpen)}>
				Import roster correction
				<ArrowRight class="size-4" />
			</Button>
		</section>
	{/if}
	{#if importOpen}
		<ImportRoster expanded initialYear={selectedYear} />
	{/if}

	{#if overview?.hasRoster && !overview.confirmed}
		<section
			class="rounded-xl border border-sky-300 bg-sky-50 p-4 text-sky-950 dark:border-sky-700 dark:bg-sky-950/30"
			aria-label="Roster task: confirmation due"
		>
			<div class="flex flex-wrap items-center justify-between gap-3">
				<div>
					<p class="text-xs font-bold tracking-wider uppercase">
						{selectedYear} · final review
					</p>
					<h2 class="mt-1 font-semibold">Confirm roster readiness</h2>
					<p class="mt-1 text-sm">
						Review student counts and exceptions, then confirm once for this academic year.
					</p>
				</div>
				<Button onclick={() => (readinessOpen = !readinessOpen)}
					>{readinessOpen ? 'Hide review' : 'Review counts & exceptions'}
					<ArrowRight class="size-4" /></Button
				>
			</div>
			{#if readinessOpen}
				{#if readinessQuery.isLoading}
					<p class="mt-4 text-sm">Loading roster review…</p>
				{:else if readiness}
					<div class="mt-4 space-y-4 border-t border-sky-200 pt-4 dark:border-sky-800">
						<dl class="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
							<div class="bg-card/70 rounded-lg p-3">
								<dt class="text-xs">Active students</dt>
								<dd class="mt-1 text-xl font-semibold">
									{readiness.activeStudents}
								</dd>
							</div>
							{#each readiness.grades as grade (grade.grade)}<div class="bg-card/70 rounded-lg p-3">
									<dt class="text-xs">Grade {grade.grade}</dt>
									<dd class="mt-1 font-semibold">
										{grade.activeStudents} students · {grade.cohorts} ESL classes
									</dd>
								</div>{/each}
						</dl>
						<div class="grid gap-4 md:grid-cols-2">
							<div>
								<h3 class="text-sm font-semibold">Exceptions</h3>
								{#if readiness.blockers.length}<ul
										class="mt-1 list-disc space-y-1 pl-5 text-sm text-rose-800 dark:text-rose-200"
									>
										{#each readiness.blockers as blocker (blocker.kind)}<li>
												{blocker.message}
											</li>{/each}
									</ul>{:else}<p class="mt-1 text-sm">No exceptions.</p>{/if}
							</div>
							<div>
								<h3 class="text-sm font-semibold">Notes</h3>
								{#if readiness.warnings.length}<ul class="mt-1 list-disc space-y-1 pl-5 text-sm">
										{#each readiness.warnings as warning (warning.kind)}<li>
												{warning.message}
											</li>{/each}
									</ul>{:else}<p class="mt-1 text-sm">No additional notes.</p>{/if}
							</div>
						</div>
						{#if readinessError}<p class="text-sm text-rose-800 dark:text-rose-200" role="alert">
								{readinessError}
							</p>{/if}
						<Button
							onclick={confirmRoster}
							disabled={confirmingRoster || !readiness.canConfirm}
							testId="esl-admin-students.readiness.confirm"
							>{confirmingRoster ? 'Confirming…' : 'Confirm roster'}</Button
						>
					</div>
				{/if}
			{/if}
		</section>
	{/if}

	{#if searchTerm && transferHistory.length > 0}
		<details class="rounded-xl border p-4">
			<summary class="cursor-pointer font-semibold">Recent class moves · {selectedYear}</summary
			><Table.Root class="mt-3"
				><Table.Header
					><Table.Row
						><Table.Head>Student</Table.Head><Table.Head>Move</Table.Head><Table.Head
							>From</Table.Head
						><Table.Head>To</Table.Head><Table.Head>Reason</Table.Head><Table.Head>When</Table.Head
						></Table.Row
					></Table.Header
				><Table.Body
					>{#each transferHistory as row (row._id)}<Table.Row
							><Table.Cell>{row.studentName}</Table.Cell><Table.Cell
								><Badge variant="secondary">{row.kind}</Badge></Table.Cell
							><Table.Cell
								>{row.kind === 'level' ? row.fromCohort : row.fromChineseClass}</Table.Cell
							><Table.Cell>{row.kind === 'level' ? row.toCohort : row.toChineseClass}</Table.Cell
							><Table.Cell>{row.reason ?? '—'}</Table.Cell><Table.Cell
								>{new Date(row.movedAt).toLocaleDateString()}</Table.Cell
							></Table.Row
						>{/each}</Table.Body
				></Table.Root
			>
		</details>
	{/if}

	{#if overview?.confirmed}
		<details class="rounded-xl border p-4">
			<summary class="cursor-pointer font-semibold">
				{overview.confirmedReason === 'signoff'
					? `Roster history · ${selectedYear} confirmed`
					: `School year status · ${selectedYear}`}
			</summary>
			<p class="text-muted-foreground mt-2 text-sm">
				{overview.confirmedReason === 'signoff'
					? `Confirmed by ${overview.confirmedBy ?? 'an admin'}${overview.confirmedAt ? ` on ${new Date(overview.confirmedAt).toLocaleDateString()}` : ''}.`
					: 'This year stays open because class schedules already exist.'}
			</p>
			{#if overview.confirmedReason === 'signoff'}
				<div class="mt-3 space-y-2">
					<Button variant="outline" onclick={undoRosterConfirmation} disabled={withdrawingSignoff}>
						{withdrawingSignoff ? 'Withdrawing…' : 'Undo roster confirmation'}
					</Button>
					<p class="text-muted-foreground text-xs">
						This withdraws the roster sign-off. Existing class schedules, if any, still keep the
						school year open.
					</p>
					{#if signoffError}<p class="text-sm text-rose-800 dark:text-rose-200" role="alert">
							{signoffError}
						</p>{/if}
				</div>
			{:else if overview.confirmedReason === 'existing-meetings'}
				<p class="text-muted-foreground mt-3 text-xs">
					A roster sign-off can't close this year while class schedules exist.
				</p>
			{/if}
		</details>
		<section
			class="mt-4 flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-100"
			aria-label={overview.confirmedReason === 'signoff'
				? 'Roster task completed'
				: 'School year open'}
			transition:fly={{ y: 24, duration: 320 }}
		>
			<div class="rounded-full bg-emerald-100 p-2 dark:bg-emerald-900/40">
				<Check class="size-5" />
			</div>
			<div class="min-w-0 flex-1">
				<p class="font-semibold">
					{overview.confirmedReason === 'signoff'
						? `${selectedYear} roster confirmed`
						: `${selectedYear} school year open`}
				</p>
				<p class="text-sm text-emerald-900 dark:text-emerald-100/75">
					{overview.confirmedReason === 'signoff'
						? 'Enrollment is available for this school year.'
						: 'Existing class schedules keep this school year open.'}
				</p>
			</div>
			<Badge variant="secondary"
				>{overview.confirmedReason === 'signoff' ? 'Complete' : 'Open'}</Badge
			>
		</section>
	{/if}
</main>

<EnrollStudentDialog
	bind:open={enrollDialog}
	year={selectedYear}
	confirmed={Boolean(overview?.confirmed)}
	onEnrolled={handleEnrolled}
/>

<TransferOutDialog bind:student={transferStudent} onTransferred={handleTransferred} />

<MoveStudentDialog bind:move={pendingMove} year={selectedYear} onMoved={handleMoved} />
