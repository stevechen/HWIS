<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { useConvexClient } from 'convex-svelte';
	import { api } from '$convex/_generated/api';
	import { useEslQuery } from '$lib/esl/auth.svelte';
	import { parseSemesterSlug, semesterStatus } from '$lib/esl-semesters';
	import { Button } from '$lib/components/ui/button';
	import * as Dialog from '$lib/components/ui/dialog';
	import WizardShell from '$lib/components/esl/wizard/WizardShell.svelte';
	import Step5Panel from '$lib/components/esl/wizard/Step5Panel.svelte';
	import { loadWizardState } from '$lib/components/esl/wizard/wizard-load';

	/**
	 * Edit wizard at /esl/admin/semesters/[slug] (ticket #255, spec #252).
	 * Replaces the old detail page in place: the slug resolves like it always
	 * did (friendly `YYYY-YYYY-S1` first, raw Convex id fallback), the saved
	 * events fold back into a WizardState via `loadWizardState`, and the
	 * wizard shell hosts the result in edit mode on the single-screen calendar
	 * editor. Checklist status and the holiday import are #256's move onto the
	 * wizard, so they are not here yet.
	 */
	const rawId = $derived(page.params.slug ?? '');
	const parsed = $derived(parseSemesterSlug(rawId));
	const client = useConvexClient();
	let deleteDialogOpen = $state(false);
	let deleting = $state(false);
	let deleteError = $state('');

	const semestersQuery = useEslQuery(api.esl.semesters.list, () => ({}), 'admin');
	const semesters = $derived(semestersQuery.data ?? []);
	// Friendly slug first (`2026-2027-S1`), raw Convex id as fallback so
	// old bookmarks, e2e links, and wizard handoffs keep working.
	const selected = $derived(
		(parsed !== null
			? semesters.find((semester) => semester.year === parsed.year && semester.term === parsed.term)
			: semesters.find((semester) => semester._id === rawId)) ?? null
	);
	const semesterId = $derived(selected === null ? null : selected._id);

	const eventsQuery = useEslQuery(
		api.esl.events.listBySemester,
		() => (semesterId === null ? 'skip' : { semesterId }),
		'admin'
	);
	const events = $derived(eventsQuery.data ?? []);

	// S1 owns the room settings for the year; S2 falls back to S1 for the same school year.
	const s1Semester = $derived(
		selected?.term === 'S2'
			? (semesters.find((s) => s.year === selected.year && s.term === 'S1') ?? null)
			: null
	);
	const eslRoomLimit = $derived(selected?.eslRoomLimit ?? s1Semester?.eslRoomLimit);
	const eslCustomRooms = $derived(selected?.eslCustomRooms ?? s1Semester?.eslCustomRooms);

	// Lexical `YYYY-MM-DD` compare, the same rule the backend uses.
	const today = new Date().toISOString().slice(0, 10);

	const status = $derived(
		selected === null ? ('upcoming' as const) : semesterStatus(selected, today)
	);

	// Loading the wizard state is pure over the semester + its rows; the
	// query results stay untouched because `loadWizardState` reads a
	// structural slice of each row.
	const loaded = $derived.by(() => {
		if (selected === null || eventsQuery.isLoading) return null;
		return loadWizardState(
			{
				year: selected.year,
				term: selected.term,
				startDate: selected.startDate,
				id: selected._id,
				eslRoomLimit,
				eslCustomRooms
			},
			events
		);
	});

	async function deleteSemester() {
		if (selected === null || deleting) return;
		deleting = true;
		deleteError = '';
		try {
			await client.mutation(api.esl.semesters.remove, { semesterId: selected._id });
			await goto('/esl/admin/semesters');
		} catch (cause) {
			deleteError = cause instanceof Error ? cause.message : 'Could not delete semester.';
		} finally {
			deleting = false;
		}
	}
</script>

<div class="mx-auto w-full max-w-6xl space-y-6 p-8">
	<div class="flex items-center justify-between gap-3">
		<a
			href="/esl/admin/semesters"
			data-testid="esl-admin-semester-detail.back"
			class="text-sm font-medium text-emerald-800 hover:underline dark:text-emerald-200"
		>
			← All semesters
		</a>
		{#if selected !== null}
			<Button
				variant="destructive"
				onclick={() => {
					deleteError = '';
					deleteDialogOpen = true;
				}}
				data-testid="esl-admin-semester-detail.delete"
			>
				Delete semester
			</Button>
		{/if}
	</div>

	{#if semestersQuery.isLoading || (selected !== null && eventsQuery.isLoading)}
		<p
			data-testid="esl-admin-semester-detail.loading"
			class="text-muted-foreground py-8 text-center"
		>
			Loading semester…
		</p>
	{:else if selected === null || loaded === null}
		<p
			data-testid="esl-admin-semester-detail.missing"
			class="rounded border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-800 dark:bg-red-950/30 dark:text-red-300"
		>
			Semester not found. It may have been removed — back up to the list and pick another.
		</p>
	{:else}
		{#if status !== 'upcoming'}
			<div
				data-testid="esl-admin-semester-detail.status-warning"
				role="status"
				class="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/30 dark:text-amber-100"
			>
				{status === 'current'
					? 'This semester is currently running'
					: 'This semester is already closed'}
				— edits here change what teachers and students see go live on save.
			</div>
		{/if}

		<WizardShell mode="edit" singleScreen initialState={loaded.state}>
			{#snippet children({ state, update, mode, markSaved })}
				<Step5Panel {state} {update} {mode} {markSaved} />
			{/snippet}
		</WizardShell>
	{/if}

	<Dialog.Root bind:open={deleteDialogOpen}>
		<Dialog.Content testId="esl-admin-semester-detail.delete-dialog">
			<Dialog.Header>
				<Dialog.Title>Delete semester?</Dialog.Title>
				<Dialog.Description>
					This permanently deletes {selected?.year}
					{selected?.term} and its semester events. Classes and schedules for the school year will remain.
				</Dialog.Description>
			</Dialog.Header>
			{#if deleteError}
				<p role="alert" class="text-destructive text-sm">{deleteError}</p>
			{/if}
			<Dialog.Footer>
				<Button variant="outline" disabled={deleting} onclick={() => (deleteDialogOpen = false)}>
					Keep semester
				</Button>
				<Button
					variant="destructive"
					disabled={deleting || selected === null}
					onclick={deleteSemester}
					data-testid="esl-admin-semester-detail.delete-confirm"
				>
					{deleting ? 'Deleting…' : 'Delete semester'}
				</Button>
			</Dialog.Footer>
		</Dialog.Content>
	</Dialog.Root>
</div>
