<script lang="ts">
	import { onMount } from 'svelte';
	import { useConvexClient } from 'convex-svelte';
	import { api } from '$convex/_generated/api';
	import type { Id } from '$convex/_generated/dataModel';
	import type { GovImportResult, GovPreviewResult, GovPreviewDay } from '$convex/esl/holidays';
	import { Button } from '$lib/components/ui/button';
	import { humanConvexErrorMessage } from '$lib/convex-error';
	import { semesterUploadYears } from '$lib/esl-semesters';

	/**
	 * Inline holiday import for Step 2 of the wizard (tickets #220/#223,
	 * spec #215).
	 *
	 * Saved semesters: auto-selects ROC years via
	 * semesterUploadYears(term, startDate) → previewGovImport → importGovOffDays
	 * → report. Loading spinners during each phase.
	 *
	 * New semesters (`semesterId === 'new'`, the wizard path): the semester
	 * does not exist yet and Cancel must write nothing, so the flow is
	 * preview-only — previewGovImport runs against the draft context
	 * (year/term/startDate) and Import STASHES the previewed days into
	 * wizard state via `onImported` instead of writing events. The Step 5
	 * save transaction writes them as `no_school` events.
	 */

	let {
		semesterId,
		term,
		startDate,
		schoolYear,
		autoImport = false,
		onImported
	}: {
		semesterId: string;
		term: 'S1' | 'S2';
		startDate: string;
		schoolYear?: string | null;
		autoImport?: boolean;
		onImported?: (offDays: { date: string; name: string }[]) => void;
	} = $props();

	const client = useConvexClient();

	/** The wizard path: no semester row exists yet, so nothing may be written. */
	const isNew = $derived(semesterId === 'new');

	type GovYearOption = { rocYear: string; gregorian: string; checked: boolean };

	// Snapshot at mount — the panel remounts when step changes, so options stay fresh.
	// eslint-disable-next-line svelte/prefer-writable-derived
	let govYears = $state<GovYearOption[]>([]);
	let previewing = $state(false);
	let govImporting = $state(false);
	let govError = $state<string | null>(null);
	let govPreview = $state<GovPreviewResult | null>(null);
	let govReport = $state<GovImportResult | null>(null);
	let stagedCount = $state<number | null>(null);
	let automaticImportStarted = false;

	// Initialize govYears from props - using $effect to capture initial values
	$effect(() => {
		govYears = semesterUploadYears(term, startDate).map((gregorian) => ({
			rocYear: String(Number(gregorian) - 1911),
			gregorian,
			checked: true
		}));
	});

	const pickedYears = $derived(govYears.filter((option) => option.checked).map((o) => o.rocYear));
	const canPreview = $derived(pickedYears.length > 0 && !previewing && !govImporting);
	const canGovImport = $derived(govPreview !== null && !previewing && !govImporting);

	function toggleGovYear(rocYear: string, checked: boolean) {
		const option = govYears.find((o) => o.rocYear === rocYear);
		if (option) option.checked = checked;
		// Changing years clears stale preview/report
		govPreview = null;
		govReport = null;
		govError = null;
		stagedCount = null;
	}

	/** Include source captions when an automatic translation needs review. */
	function stageableDays(days: GovPreviewDay[]): { date: string; name: string }[] {
		return days.map((day) => ({ date: day.date, name: day.name }));
	}

	async function importAutomatically() {
		if (!isNew || !autoImport || automaticImportStarted) return;
		automaticImportStarted = true;
		previewing = true;
		govError = null;
		try {
			const rocYears = semesterUploadYears(term, startDate).map((year) =>
				String(Number(year) - 1911)
			);
			const preview = await previewDraft(rocYears);
			const unavailableYears = preview.years
				.filter((year) => year.status !== 'ok')
				.map((year) => year.rocYear);
			if (unavailableYears.length > 0) {
				throw new Error(
					`Official holiday data is unavailable for ROC year${unavailableYears.length === 1 ? '' : 's'} ${unavailableYears.join(', ')}. Retry the import when the source files are available.`
				);
			}
			const staged = stageableDays(preview.days);
			stagedCount = staged.length;
			onImported?.(staged);
		} catch (cause) {
			govError = humanConvexErrorMessage(cause);
			automaticImportStarted = false;
		} finally {
			previewing = false;
		}
	}

	function retryAutomaticImport() {
		void importAutomatically();
	}

	onMount(() => {
		if (autoImport) void importAutomatically();
	});

	async function previewGov() {
		if (!canPreview) return;
		previewing = true;
		govError = null;
		govPreview = null;
		govReport = null;
		stagedCount = null;
		try {
			govPreview = isNew
				? await previewDraft()
				: await client.action(api.esl.holidays.previewGovImport, {
						semesterId: semesterId as Id<'esl_semesters'>,
						rocYears: pickedYears
					});
		} catch (cause) {
			govError = humanConvexErrorMessage(cause);
		} finally {
			previewing = false;
		}
	}

	async function previewDraft(rocYears = pickedYears): Promise<GovPreviewResult> {
		if (schoolYear == null || schoolYear === '') {
			throw new Error('Pick the semester start date first.');
		}
		return await client.action(api.esl.holidays.previewGovImport, {
			draft: { year: schoolYear, term, startDate },
			rocYears
		});
	}

	async function importGov() {
		if (!canGovImport) return;
		// Wizard path: stash the previewed days into wizard state — the
		// Step 5 save transaction writes the events. No DB writes here.
		if (isNew) {
			const staged = stageableDays(govPreview?.days ?? []);
			stagedCount = staged.length;
			govPreview = null;
			if (onImported) onImported(staged);
			return;
		}
		govImporting = true;
		govError = null;
		govReport = null;
		try {
			govReport = await client.action(api.esl.holidays.importGovOffDays, {
				semesterId: semesterId as Id<'esl_semesters'>,
				rocYears: pickedYears
			});
			// The semester changed underneath the preview — drop it so a
			// second click cannot double-stamp from stale data.
			// Save preview days before clearing govPreview
			const previewDays = govPreview?.days ?? [];
			govPreview = null;

			// Notify parent of imported off days
			if (onImported && govReport) {
				onImported(stageableDays(previewDays));
			}
		} catch (cause) {
			govError = humanConvexErrorMessage(cause);
		} finally {
			govImporting = false;
		}
	}
</script>

<section
	data-testid="wizard.step-2-holiday"
	class="dark:bg-emerald-950/30/50 space-y-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 dark:border-emerald-800 dark:bg-emerald-950/20"
>
	<h3 class="text-sm font-semibold text-emerald-900 dark:text-emerald-100">
		Import holidays from government calendar
	</h3>
	{#if autoImport && previewing}
		<p class="text-foreground text-sm" role="status" aria-live="polite">
			Importing holidays for the selected semester…
		</p>
	{/if}
	<p class="text-muted-foreground text-sm">
		Pick the calendar years — the app reads the official files straight from the government and
		shows what would be added before anything is written.
	</p>
	<div class="flex flex-wrap items-center gap-4">
		{#each govYears as option (option.rocYear)}
			<label class="text-foreground flex cursor-pointer items-center gap-2 text-sm">
				<input
					type="checkbox"
					checked={option.checked}
					onchange={(event) => toggleGovYear(option.rocYear, event.currentTarget.checked)}
					data-testid={`wizard.step-2-holiday.gov-year-${option.rocYear}`}
					class="size-4 accent-emerald-700"
				/>
				ROC {option.rocYear} ({option.gregorian})
			</label>
		{/each}
		<Button
			size="sm"
			variant="outline"
			disabled={!canPreview}
			onclick={previewGov}
			data-testid="wizard.step-2-holiday.gov-preview"
		>
			{previewing ? 'Reading…' : 'Preview'}
		</Button>
	</div>

	{#if govError}
		<p
			data-testid="wizard.step-2-holiday.gov-error"
			class="rounded border border-red-200 bg-red-50 p-2 text-sm text-red-700 dark:border-red-800 dark:bg-red-950/30 dark:text-red-300"
		>
			{govError}
		</p>
		{#if autoImport}
			<Button
				variant="outline"
				disabled={previewing}
				onclick={retryAutomaticImport}
				data-testid="wizard.step-2-holiday.retry"
			>
				{previewing ? 'Retrying…' : 'Retry holiday import'}
			</Button>
		{/if}
	{/if}

	{#if govPreview}
		<div data-testid="wizard.step-2-holiday.gov-preview-result" class="space-y-2 text-sm">
			<ul class="text-foreground space-y-0.5">
				{#each govPreview.years as year (year.rocYear)}
					<li>
						ROC {year.rocYear}:
						{#if year.status === 'ok'}
							{year.holidays} day{year.holidays === 1 ? '' : 's'} off in the file{#if year.fileName !== null}
								<span class="text-muted-foreground">({year.fileName})</span>{/if}
						{:else if year.status === 'missing'}
							<span class="text-amber-800 dark:text-amber-200">not published yet — skipped</span>
						{:else}
							<span class="text-amber-800 dark:text-amber-200">could not be read — skipped</span>
						{/if}
					</li>
				{/each}
			</ul>
			{#if govPreview.days.length > 0}
				<p class="text-foreground font-medium">
					{govPreview.days.length} would be added:
				</p>
				<ul class="text-foreground max-h-40 space-y-0.5 overflow-y-auto pl-1">
					{#each govPreview.days as day (day.date)}
						<li>
							{day.date} — {day.name}{#if day.needsReview}
								<span class="text-amber-800 dark:text-amber-200">(translation needs a check)</span
								>{/if}
						</li>
					{/each}
				</ul>
			{:else}
				<p class="text-muted-foreground">Nothing new would be added.</p>
			{/if}
			{#if govPreview.skippedTaken > 0 || govPreview.outOfRange > 0 || govPreview.plainWeekends > 0 || govPreview.weekendHolidays > 0}
				<p class="text-muted-foreground text-xs">
					Skipped: {govPreview.skippedTaken} already have events, {govPreview.outOfRange}
					outside this semester, {govPreview.plainWeekends} plain weekends,
					{govPreview.weekendHolidays} named weekend days.
				</p>
			{/if}
			<Button
				size="sm"
				disabled={!canGovImport}
				onclick={importGov}
				data-testid="wizard.step-2-holiday.gov-import"
			>
				{govImporting ? 'Importing…' : 'Import these off days'}
			</Button>
		</div>
	{/if}

	{#if stagedCount !== null}
		<div data-testid="wizard.step-2-holiday.gov-staged" class="space-y-2 text-sm">
			<p
				class="rounded border border-emerald-200 bg-emerald-50 p-2 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-100"
			>
				{stagedCount} off day{stagedCount === 1 ? '' : 's'} staged — written when you save the semester.
			</p>
		</div>
	{/if}

	{#if govReport}
		<div data-testid="wizard.step-2-holiday.gov-report" class="space-y-2 text-sm">
			<p
				class="rounded border border-emerald-200 bg-emerald-50 p-2 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-100"
			>
				{govReport.events.inserted} off day{govReport.events.inserted === 1 ? '' : 's'} added.
			</p>
			<ul class="text-foreground space-y-0.5">
				{#each govReport.years as year (year.rocYear)}
					<li>
						ROC {year.rocYear}: holiday cache — {year.cache?.inserted ?? 0} inserted,
						{year.cache?.updated ?? 0} updated.
					</li>
				{/each}
			</ul>
			{#if govReport.events.needsReview.length > 0}
				<p
					class="rounded border border-amber-300 bg-amber-50 p-2 text-amber-900 dark:border-amber-700 dark:bg-amber-950/30 dark:text-amber-100"
				>
					Needs a human translation check: {govReport.events.needsReview.join('; ')}.
				</p>
			{/if}
		</div>
	{/if}
</section>
