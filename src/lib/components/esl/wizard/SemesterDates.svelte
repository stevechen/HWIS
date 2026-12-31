<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import { ESL_ROOM_SUGGESTIONS } from '$convex/shared/esl_timetable';
	import { isEslRoomLimit } from '$convex/shared/esl_rooms';
	import RecalculateHint from './RecalculateHint.svelte';
	import WeekPicker from './WeekPicker.svelte';
	import type { WizardState } from './wizard-state';
	import {
		defaultEndDate,
		defaultStartDate,
		endPickerMondays,
		schoolYearForTerm,
		startPickerMondays,
		type Term
	} from './wizard-dates';

	/**
	 * Unified semester-dates setup module: term (S1/S2), start date, end date,
	 * and S1 classroom settings in a single cohesive mount with zero layout or
	 * suppression flags.
	 */
	let {
		state: wizardState,
		update,
		today = new Date().toISOString().slice(0, 10),
		onRoomLimitChange
	}: {
		state: WizardState;
		update: (mutate: (draft: WizardState) => void) => void;
		today?: string;
		onRoomLimitChange?: () => void;
	} = $props();

	const TERMS: readonly Term[] = ['S1', 'S2'];
	const ROOM_LIMIT_OPTIONS = ['D', 'E', 'F', 'G'] as const;

	let customRoomDraft = $state('');
	let roomError = $state('');

	const term = $derived(wizardState.step1.term);
	const schoolYear = $derived(wizardState.step1.schoolYear);
	const startDate = $derived(wizardState.step1.startDate);
	const endDate = $derived(wizardState.step2.endDate);

	const startMondays = $derived(
		term === null || schoolYear === null ? [] : startPickerMondays(term, schoolYear)
	);
	const defaultStart = $derived(
		term === null || schoolYear === null ? null : defaultStartDate(term, schoolYear)
	);
	const startOverridden = $derived(
		startDate !== null && defaultStart !== null && startDate !== defaultStart
	);

	const endMondays = $derived(
		term === null || schoolYear === null ? [] : endPickerMondays(term, schoolYear)
	);
	const defaultEnd = $derived(
		term === null || schoolYear === null ? null : defaultEndDate(term, schoolYear)
	);
	const endBeforeStart = $derived(endDate !== null && startDate !== null && endDate < startDate);
	const endOverridden = $derived(endDate !== null && defaultEnd !== null && endDate !== defaultEnd);

	function selectTerm(next: Term): void {
		if (next === term) return;
		update((draft) => {
			draft.step1.term = next;
			const year = schoolYearForTerm(next, today);
			draft.step1.schoolYear = year;
			draft.step1.startDate = defaultStartDate(next, year);
			draft.step2.endDate = defaultEndDate(next, year);
			draft.step2.offDays = [];
			draft.step2.holidaysImported = false;
			draft.step3.exams = [];
			draft.step4.pairs.g8FieldTrip = null;
			draft.step4.g8FieldTripOn = next === 'S2';
			draft.step5.eventEdits = draft.step5.eventEdits.filter(
				(edit) => edit.eventKey !== 'step4:pairs:g8FieldTrip'
			);
		});
	}

	function pickStart(date: string): void {
		update((draft) => {
			draft.step1.startDate = date;
		});
	}

	function recalculateStart(): void {
		update((draft) => {
			draft.step1.startDate = defaultStart;
		});
	}

	function pickEnd(date: string): void {
		update((draft) => {
			draft.step2.endDate = date;
		});
	}

	function recalculateEnd(): void {
		if (defaultEnd === null) return;
		update((draft) => {
			draft.step2.endDate = defaultEnd;
		});
	}

	function addCustomRoom(): void {
		const room = customRoomDraft.trim();
		if (!room) return;
		const key = room.toLocaleLowerCase();
		const existingNames = [...wizardState.step1.eslCustomRooms, ...ESL_ROOM_SUGGESTIONS];
		if (existingNames.some((name) => name.trim().toLocaleLowerCase() === key)) {
			roomError = 'That room is already listed.';
			return;
		}
		roomError = '';
		update((draft) => {
			draft.step1.eslCustomRooms.push(room);
		});
		customRoomDraft = '';
	}

	function removeCustomRoom(room: string): void {
		update((draft) => {
			draft.step1.eslCustomRooms = draft.step1.eslCustomRooms.filter((name) => name !== room);
		});
	}
</script>

<div class="space-y-4">
	<section class="rounded-md border p-3" aria-label="Semester selection">
		<h2 class="text-foreground mb-2 text-sm font-semibold">Term &amp; school year</h2>
		<div class="flex flex-wrap items-center gap-2">
			<span class="text-foreground text-sm font-medium">Term:</span>
			{#each TERMS as option (option)}
				<Button
					size="sm"
					variant={term === option ? 'default' : 'outline'}
					onclick={() => selectTerm(option)}
					data-testid={`wizard.step-1-term-${option}`}
				>
					{option}
				</Button>
			{/each}
			<span data-testid="wizard.step-1-school-year" class="text-muted-foreground text-sm"
				>{schoolYear}</span
			>
		</div>
	</section>

	<div class="grid gap-4 md:grid-cols-2">
		<section class="min-w-0 space-y-3 rounded-md border p-3" aria-label="Semester start date">
			<div class="flex flex-wrap items-baseline justify-between gap-2">
				<h2 class="text-foreground text-sm font-semibold">Pick semester start date</h2>
				<p data-testid="wizard.step-1-start-date" class="text-foreground text-sm">
					Start Date: <strong>{startDate ?? '—'}</strong>
				</p>
			</div>

			<WeekPicker
				mondays={startMondays}
				selectedDate={startDate}
				snapToMonday={false}
				showWeekNumbers={false}
				onPick={pickStart}
				testId="wizard.step-1-picker"
			/>

			{#if startOverridden}
				<RecalculateHint testId="wizard.step-1-recalculate" onRecalculate={recalculateStart} />
			{/if}
		</section>

		<section class="min-w-0 space-y-3 rounded-md border p-3" aria-label="Semester end date">
			<div class="flex flex-wrap items-baseline justify-between gap-2">
				<h3 class="text-foreground text-sm font-semibold">Pick semester end date</h3>
				<p data-testid="wizard.step-2-end-summary" class="text-foreground text-sm">
					End Date: <strong>{endDate ?? '—'}</strong>
				</p>
			</div>

			<WeekPicker
				mondays={endMondays}
				selectedDate={endDate}
				snapToMonday={false}
				showWeekNumbers={false}
				onPick={pickEnd}
				testId="wizard.step-2-end-picker"
			/>

			{#if endBeforeStart}
				<p data-testid="wizard.step-2-end-error" class="text-destructive text-sm">
					The end date is before the start date. Choose a later date.
				</p>
			{:else if endOverridden}
				<RecalculateHint
					label="Recalculate"
					testId="wizard.step-2-end-recalculate"
					onRecalculate={recalculateEnd}
				/>
			{/if}
		</section>
	</div>

	<section class="rounded-md border p-3" aria-label="Classroom setup">
		<h2 class="text-foreground mb-2 text-sm font-semibold">Classroom setup</h2>
		{#if term === 'S1'}
			<div class="space-y-3 rounded-md border p-3" data-testid="wizard.step-1-room-settings">
				<div class="flex flex-wrap items-center gap-2">
					<label for="wizard-esl-room-limit" class="text-foreground text-sm font-medium"
						>ESL room A to:</label
					>
					<select
						id="wizard-esl-room-limit"
						class="border-input bg-background h-9 rounded-md border px-3 text-sm"
						value={wizardState.step1.eslRoomLimit ?? ''}
						onchange={(event) => {
							const value = event.currentTarget.value;
							if (value !== '' && !isEslRoomLimit(value)) return;
							update((draft) => {
								draft.step1.eslRoomLimit = value === '' ? null : value;
							});
							roomError = '';
							onRoomLimitChange?.();
						}}
						data-testid="wizard.step-1-room-limit"
					>
						<option value="">Choose…</option>
						{#each ROOM_LIMIT_OPTIONS as letter (letter)}
							<option value={letter} selected={letter === (wizardState.step1.eslRoomLimit ?? '')}
								>{letter}</option
							>
						{/each}
					</select>
				</div>
				<p class="text-muted-foreground text-xs">
					Choose the highest lettered ESL room used this school year so schedule pickers show the
					right rooms.
				</p>

				<div class="flex flex-wrap items-end gap-2">
					<div class="min-w-56 flex-1 space-y-1">
						<label for="wizard-custom-room" class="text-foreground text-sm font-medium"
							>Custom rooms</label
						>
						<input
							id="wizard-custom-room"
							class="border-input bg-background h-9 w-full rounded-md border px-3 text-sm"
							bind:value={customRoomDraft}
							placeholder="e.g. Library"
							onkeydown={(event) => {
								if (event.key === 'Enter') {
									event.preventDefault();
									addCustomRoom();
								}
							}}
							data-testid="wizard.step-1-custom-room-input"
						/>
					</div>
					<Button type="button" variant="outline" onclick={addCustomRoom}>Add room</Button>
				</div>

				{#if wizardState.step1.eslCustomRooms.length > 0}
					<ul class="flex flex-wrap gap-2" aria-label="Custom ESL rooms">
						{#each wizardState.step1.eslCustomRooms as room (room)}
							<li class="bg-muted flex items-center gap-2 rounded-full px-3 py-1 text-sm">
								{room}
								<button
									type="button"
									class="text-muted-foreground hover:text-foreground font-medium"
									aria-label="Remove {room}"
									onclick={() => removeCustomRoom(room)}>×</button
								>
							</li>
						{/each}
					</ul>
				{/if}
				<p class="text-muted-foreground text-xs">
					Existing assignments stay if you remove a room; removed rooms will no longer be offered
					for new assignments.
				</p>
				{#if roomError}
					<p class="text-destructive text-sm" role="alert">{roomError}</p>
				{/if}
			</div>
		{:else}
			<p class="text-muted-foreground text-sm">No classroom setup is needed for S2.</p>
		{/if}
	</section>
</div>
