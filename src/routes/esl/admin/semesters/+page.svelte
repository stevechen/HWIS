<script lang="ts">
	import { api } from '$convex/_generated/api';
	import EslAdminPageHeader from '$lib/components/esl/EslAdminPageHeader.svelte';
	import SemesterStatusChip from '$lib/components/esl/SemesterStatusChip.svelte';
	import { useEslQuery } from '$lib/esl/auth.svelte';
	import { semesterStatus, semesterSlug } from '$lib/esl-semesters';
	import { getContext } from 'svelte';

	const semestersQuery = useEslQuery(api.esl.semesters.list, () => ({}), 'admin');
	const semesters = $derived(semestersQuery.data ?? []);

	// Lexical `YYYY-MM-DD` compare, the same rule the backend uses — never a
	// wall-clock read inside a query, and the same string on the client.
	// Use context for test determinism (SvelteKit pages can't accept arbitrary props).
	const TODAY_KEY = 'esl-admin.today';
	const today = $state<string>(
		(getContext(TODAY_KEY) as string | undefined) ?? new Date().toISOString().slice(0, 10)
	);

	// The list is the page; the create card appears only when asked for.
	let createOpen = $state(false);
</script>

<div class="mx-auto w-full max-w-6xl space-y-6 p-6 sm:p-8">
	<EslAdminPageHeader
		title="Semesters"
		titleTestId="esl-admin-semesters.title"
		description="Plan S1 and S2 terms, holidays, exams, and assessment deadlines for the school year."
	>
		{#snippet meta()}
			<details class="text-muted-foreground text-xs">
				<summary class="hover:text-foreground cursor-pointer font-medium">
					How S1, S2 &amp; end dates work
				</summary>
				<p class="mt-1 max-w-2xl">
					S1 anchors on its start date and S2 can be created any time — early planning is never
					blocked. Each semester's end date is automatically derived from its final-exam events.
				</p>
			</details>
		{/snippet}
		{#snippet actions()}
			<button
				type="button"
				onclick={() => (createOpen = !createOpen)}
				data-testid="esl-admin-semesters.create-toggle"
				class="rounded bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700"
			>
				Create semester
			</button>
		{/snippet}
	</EslAdminPageHeader>

	{#if createOpen}
		<!-- Two ways in (ticket #230): the wizard is the primary method. -->
		<section
			data-testid="esl-admin-semesters.create"
			class="bg-card space-y-4 rounded-lg border p-6"
		>
			<div class="flex items-center justify-between">
				<h2 class="text-lg font-semibold text-emerald-900 dark:text-emerald-100">New semester</h2>
				<button
					type="button"
					onclick={() => (createOpen = false)}
					data-testid="esl-admin-semesters.create-close"
					aria-label="Close"
					class="text-muted-foreground hover:text-foreground text-lg leading-none"
				>
					×
				</button>
			</div>

			<div
				class="flex flex-col gap-3 rounded-lg border-2 border-emerald-600 bg-emerald-50 p-6 dark:bg-emerald-950/30"
			>
				<div class="flex items-center justify-between gap-2">
					<h3 class="text-base font-semibold text-emerald-900 dark:text-emerald-100">
						Use the setup wizard
					</h3>
					<span class="rounded-full bg-emerald-600 px-2 py-0.5 text-xs font-semibold text-white">
						Recommended
					</span>
				</div>
				<p class="text-foreground text-sm">
					Set the semester start and days off, place exams, then schedule quizzes, dues and checks
					block by block — a live calendar shows every choice.
				</p>
				<a
					href="/esl/admin/semesters/new/wizard"
					data-testid="esl-admin-semesters.wizard-link"
					class="inline-flex w-fit items-center rounded bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700"
				>
					Continue to wizard →
				</a>
			</div>

			<div
				class="border-border bg-muted/40 flex flex-wrap items-center justify-between gap-2 rounded-md border border-dashed px-4 py-2.5 text-xs"
			>
				<span class="text-muted-foreground">
					Import from Excel/CSV — upload a pre-built date list workbook once available.
				</span>
				<button
					type="button"
					disabled
					data-testid="esl-admin-semesters.import-link"
					title="Not built yet"
					class="text-muted-foreground cursor-default font-medium"
				>
					Coming soon
				</button>
			</div>
		</section>
	{/if}

	{#if semestersQuery.isLoading}
		<p data-testid="esl-admin-semesters.loading" class="text-muted-foreground py-8 text-center">
			Loading semesters…
		</p>
	{:else if semesters.length === 0}
		<p
			data-testid="esl-admin-semesters.empty"
			class="text-muted-foreground bg-card rounded-lg border border-dashed py-12 text-center"
		>
			No semesters yet — click <strong>Create semester</strong> above to start the setup wizard.
		</p>
	{:else}
		<ul data-testid="esl-admin-semesters.list" class="space-y-2">
			{#each semesters as semester (semester._id)}
				<li class="bg-card flex flex-wrap items-center gap-3 rounded-lg border p-4 shadow-sm">
					<a
						href={`/esl/admin/semesters/${semesterSlug(semester)}`}
						data-testid="esl-admin-semesters.row"
						class="text-base font-semibold text-emerald-900 hover:underline dark:text-emerald-100"
					>
						{semester.year}
						{semester.term}
					</a>
					<SemesterStatusChip status={semesterStatus(semester, today)} />
					<span class="text-muted-foreground text-sm">
						Starts {semester.startDate} ·
						{semester.derivedEnd === null ? 'Finals TBD' : `Ends ${semester.derivedEnd}`}
					</span>
				</li>
			{/each}
		</ul>
	{/if}
</div>
