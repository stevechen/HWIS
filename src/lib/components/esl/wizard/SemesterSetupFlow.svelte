<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import * as Dialog from '$lib/components/ui/dialog';
	import InlineHolidayImport from './InlineHolidayImport.svelte';
	import Step1Panel from './Step1Panel.svelte';
	import Step2Panel from './Step2Panel.svelte';
	import Step3Panel from './Step3Panel.svelte';
	import Step5Panel from './Step5Panel.svelte';
	import type { WizardState } from './wizard-state';

	let {
		state: wizardState,
		update
	}: {
		state: WizardState;
		update: (mutate: (draft: WizardState) => void) => void;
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

			<div class="space-y-4">
				<section class="rounded-md border p-3" aria-label="Semester selection">
					<h2 class="text-foreground mb-2 text-sm font-semibold">S1 / S2 decision</h2>
					<Step1Panel state={wizardState} {update} showConfirm={false} layout="term" />
				</section>

				<div class="grid gap-4 md:grid-cols-2">
					<section class="min-w-0 rounded-md border p-3" aria-label="Semester start date">
						<Step1Panel state={wizardState} {update} showConfirm={false} layout="start" />
					</section>
					<section class="min-w-0 rounded-md border p-3" aria-label="Semester end date">
						<Step2Panel
							state={wizardState}
							{update}
							step={2}
							hideImport
							hideCalendar
							hideEventList
							compactEndDateOnly
						/>
					</section>
				</div>

				<section class="rounded-md border p-3" aria-label="Classroom setup">
					<h2 class="text-foreground mb-2 text-sm font-semibold">Classroom setup</h2>
					{#if term === 'S1'}
						<Step1Panel state={wizardState} {update} showConfirm={false} layout="classrooms" />
					{:else}
						<p class="text-muted-foreground text-sm">No classroom setup is needed for S2.</p>
					{/if}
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
