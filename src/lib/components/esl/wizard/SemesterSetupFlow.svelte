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

	function keepDateDialogOpen(open: boolean) {
		if (!open && !wizardState.setupDatesConfirmed) return;
	}
</script>

<div data-testid="wizard.semester-setup-flow" class="space-y-6">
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

			<SemesterDates state={wizardState} {update} {today} />

			<Dialog.Footer>
				{#if term === 'S1' && wizardState.step1.eslRoomLimit === null}
					<p class="text-destructive mr-auto text-sm" role="alert">
						Choose the highest ESL room letter before continuing.
					</p>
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
