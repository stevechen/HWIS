<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import * as Dialog from '$lib/components/ui/dialog';
	import InlineHolidayImport from './InlineHolidayImport.svelte';
	import Step1Panel from './Step1Panel.svelte';
	import Step2Panel from './Step2Panel.svelte';
	import Step3Panel from './Step3Panel.svelte';
	import Step4Panel from './Step4Panel.svelte';
	import Step5Panel from './Step5Panel.svelte';
	import type { WizardState } from './wizard-state';

	let {
		state: wizardState,
		update
	}: {
		state: WizardState;
		update: (mutate: (draft: WizardState) => void) => void;
	} = $props();

	let showEventDateSetup = $state(false);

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
		['Exam 1', 'Exam 2'].every((label) =>
			wizardState.step3.exams.some((exam) => exam.label === label && exam.dates.length > 0)
		)
	);
	const holidayImportDone = $derived(wizardState.step2.holidaysImported);

	function saveDateRange() {
		if (!dateRangeIsValid) return;
		update((draft) => {
			draft.setupDatesConfirmed = true;
			draft.currentStep = 5;
		});
	}

	function saveImportedHolidays(offDays: { date: string; name: string }[]) {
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
					Choose the start and end dates. The calendar will appear after you save this range.
				</Dialog.Description>
			</Dialog.Header>

			<div class="grid gap-6 lg:grid-cols-2">
				<section class="rounded-md border p-3">
					<Step1Panel state={wizardState} {update} showConfirm={false} />
				</section>
				<section class="rounded-md border p-3">
					<Step2Panel state={wizardState} {update} step={2} hideImport hideCalendar hideEventList />
				</section>
			</div>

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
				semesterId="new"
				term={term ?? 'S1'}
				startDate={startDate ?? ''}
				schoolYear={wizardState.step1.schoolYear}
				autoImport
				onImported={saveImportedHolidays}
			/>
		{:else}
			<section class="bg-card space-y-4 rounded-lg border p-4">
				<h2 class="text-foreground text-lg font-semibold">Choose exam dates</h2>
				<p class="text-muted-foreground text-sm">
					Select the remaining Exam 1 and Exam 2 ranges. The final exam is suggested from the end
					date.
				</p>
				<Step3Panel state={wizardState} {update} showConfirm={false} />
			</section>

			{#if examsReady}
				<Step5Panel state={wizardState} {update} />
				<div class="flex justify-end">
					<Button
						variant="outline"
						onclick={() => (showEventDateSetup = !showEventDateSetup)}
						aria-expanded={showEventDateSetup}
						data-testid="wizard.event-date-setup-toggle"
					>
						{showEventDateSetup ? 'Hide event date setup' : 'Set dates for other events'}
					</Button>
				</div>
				{#if showEventDateSetup}
					<Step4Panel state={wizardState} {update} />
				{/if}
			{:else}
				<p class="text-muted-foreground rounded border p-3 text-sm" role="status">
					The calendar is ready. Set both remaining exam ranges to show block divisions and the
					event list.
				</p>
			{/if}
		{/if}
	{/if}
</div>
