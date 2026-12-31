<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import * as Dialog from '$lib/components/ui/dialog';
	import InlineHolidayImport from './InlineHolidayImport.svelte';
	import SemesterDates from './SemesterDates.svelte';
	import Step3Panel from './Step3Panel.svelte';
	import Step5Panel from './Step5Panel.svelte';
	import type { WizardState } from './wizard-state';

	let {
		state: wizardState,
		update,
		today
	}: {
		state: WizardState;
		update: (mutate: (draft: WizardState) => void) => void;
		today?: string;
	} = $props();

	let emptyHolidayRefreshDone = $state(false);
	let roomLimitInteracted = $state(false);
	const dateDialogOpen = $derived(!(wizardState.setupDatesConfirmed ?? false));
	const term = $derived(wizardState.step1.term);
	const startDate = $derived(wizardState.step1.startDate);
	const endDate = $derived(wizardState.step2.endDate);
	const dateRangeIsValid = $derived(
		term !== null &&
			startDate !== null &&
			endDate !== null &&
			endDate >= startDate &&
			(term !== 'S1' || wizardState.step1.eslRoomLimit !== null)
	);
	const examsReady = $derived(
		['Exam 1', 'Exam 2', 'Final'].every((label) =>
			wizardState.step3.exams.some((exam) => exam.label === label && exam.dates.length > 0)
		)
	);
	const holidayImportDone = $derived(
		wizardState.step2.holidaysImported &&
			(wizardState.step2.offDays.length > 0 || emptyHolidayRefreshDone)
	);

	function saveDateRange() {
		if (!dateRangeIsValid) return;
		update((draft) => {
			draft.setupDatesConfirmed = true;
			draft.currentStep = 5;
		});
	}

	function saveImportedHolidays(offDays: { date: string; name: string }[]) {
		if (offDays.length === 0) emptyHolidayRefreshDone = true;
		update((draft) => {
			draft.step2.offDays = offDays;
			draft.step2.holidaysImported = true;
		});
	}

	const activePhase = $derived(
		!wizardState.setupDatesConfirmed ? 1 : !holidayImportDone ? 2 : !examsReady ? 3 : 4
	);

	const phases = [
		{ num: 1, label: 'Term & dates' },
		{ num: 2, label: 'Holidays' },
		{ num: 3, label: 'Exams' },
		{ num: 4, label: 'Schedule & save' }
	] as const;

	function keepDateDialogOpen(open: boolean) {
		if (!open && !wizardState.setupDatesConfirmed) return;
	}
</script>

<div data-testid="wizard.semester-setup-flow" class="space-y-6">
	<ol
		data-testid="wizard.flow-steps"
		aria-label="Setup phases"
		class="flex flex-wrap items-center gap-2 text-xs"
	>
		{#each phases as phase (phase.num)}
			{const isCurrent = $derived(activePhase === phase.num)}
			{const isDone = $derived(activePhase > phase.num)}
			<li
				aria-current={isCurrent ? 'step' : undefined}
				class="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-medium {isCurrent
					? 'border-emerald-600 bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-100'
					: isDone
						? 'border-emerald-300 text-emerald-700 dark:border-emerald-800 dark:text-emerald-300'
						: 'border-border text-muted-foreground'}"
			>
				<span class="font-bold">{phase.num}.</span>
				<span>{phase.label}</span>
			</li>
		{/each}
	</ol>

	<Dialog.Root open={dateDialogOpen} onOpenChange={keepDateDialogOpen}>
		<Dialog.Content
			class="max-h-[90vh] max-w-5xl overflow-y-auto"
			showCloseButton={false}
			testId="wizard.semester-dates-dialog"
		>
			<Dialog.Header>
				<Dialog.Title>Set semester dates</Dialog.Title>
				<Dialog.Description>
					Choose the semester, school dates, and classroom settings before continuing.
				</Dialog.Description>
			</Dialog.Header>

			<SemesterDates
				state={wizardState}
				{update}
				{today}
				onRoomLimitChange={() => {
					roomLimitInteracted = true;
				}}
			/>

			<Dialog.Footer>
				{#if term === 'S1' && wizardState.step1.eslRoomLimit === null}
					{#if roomLimitInteracted}
						<p class="text-destructive mr-auto text-sm" role="alert">
							Choose the highest ESL room letter before continuing.
						</p>
					{:else}
						<p class="text-muted-foreground mr-auto text-sm" data-testid="wizard.room-limit-hint">
							Select the highest ESL room letter above (A–D/E/F/G) to continue.
						</p>
					{/if}
				{/if}
				<Button
					onclick={saveDateRange}
					disabled={!dateRangeIsValid}
					data-testid="wizard.semester-dates-save"
				>
					Save dates
				</Button>
			</Dialog.Footer>
		</Dialog.Content>
	</Dialog.Root>

	{#if wizardState.setupDatesConfirmed}
		{#if !holidayImportDone}
			<InlineHolidayImport
				term={term ?? 'S1'}
				startDate={startDate ?? ''}
				schoolYear={wizardState.step1.schoolYear}
				autoImport
				onImported={saveImportedHolidays}
			/>
		{:else if !examsReady}
			<section class="bg-card space-y-4 rounded-lg border p-4">
				<h2 class="text-foreground text-lg font-semibold">Choose exam dates</h2>
				<p class="text-muted-foreground text-sm">
					Select the remaining Exam 1 and Exam 2 ranges. The final exam is suggested from the end
					date.
				</p>
				<Step3Panel state={wizardState} {update} showConfirm={false} />
			</section>

			<p class="text-muted-foreground rounded border p-3 text-sm" role="status">
				The calendar is ready. Set both remaining exam ranges to show block divisions and the event
				list.
			</p>
		{:else}
			<Step5Panel state={wizardState} {update} />
		{/if}
	{/if}
</div>
