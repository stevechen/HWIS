<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import CalendarPreview from './CalendarPreview.svelte';
	import WizardCursorLabel from './WizardCursorLabel.svelte';
	import { applyExamDerivedDefaults } from './exam-defaults';
	import { step3HoverInvalidReason } from './wizard-placement';
	import type { WizardState } from './wizard-state';
	import {
		EXAM_SLOT_CLASS_DAYS,
		EXAM_SLOT_ORDER,
		type ExamSlot,
		addDays,
		buildPreviewWeeks,
		collectClassDays,
		collectClassDaysBackward,
		examOrderViolation,
		isWeekend,
		nextUnsetExamSlot,
		weekdayLabel,
		type MockOffDay
	} from './wizard-dates';

	/**
	 * Step 3 of the semester-setup wizard (ticket #221, spec #215 stories
	 * 16–20): dialog-free click-to-set exam ranges on the semester calendar.
	 *
	 * - Exam 1: 2 class days (required)
	 * - Exam 2: 2 class days (required)
	 * - Final: 3 class days (required, auto-suggested from the end date)
	 *
	 * Hovering a free class day previews the fan-out with the active exam badge;
	 * clicking sets the range immediately and auto-advances to the next unset
	 * exam slot (e.g. Exam 1 → Exam 2, skipping an already-set Final).
	 * Order gate (Exam 1 < Exam 2 < Final) and overflow gate (range must stay
	 * inside [startDate, endDate]) are enforced by disabling violating starts.
	 */

	let {
		state: wizardState,
		update,
		showConfirm = true
	}: {
		state: WizardState;
		update: (mutate: (draft: WizardState) => void) => void;
		showConfirm?: boolean;
	} = $props();

	const startDate = $derived(wizardState.step1.startDate);
	const endDate = $derived(wizardState.step2?.endDate);
	const offDays = $derived<MockOffDay[]>(wizardState.step2?.offDays ?? []);
	const exams = $derived(wizardState.step3?.exams ?? []);
	const offDates = $derived(new Set(offDays.map((day) => day.date)));

	// Active exam slot: defaults to the first unset exam on mount (e.g. Exam 2 if
	// Exam 1 is already present in a restored draft) and updates on click/auto-advance.
	let selectedExam = $state<ExamSlot | null>(null);
	const activeExam = $derived<ExamSlot>(selectedExam ?? nextUnsetExamSlot(exams) ?? 'Exam 1');
	const rangeLength = $derived(EXAM_SLOT_CLASS_DAYS[activeExam]);

	// Brief inline handoff message shown right after placing an exam auto-advances
	// to the next unset slot; clears when the user switches slots, clears an exam,
	// or finishes placing all slots.
	let handoffNotice = $state<{
		placedLabel: ExamSlot;
		placedRange: string;
		nextLabel: ExamSlot;
	} | null>(null);

	function slotSlug(slot: ExamSlot): string {
		return slot.toLowerCase().replace(' ', '-');
	}

	function selectExam(slot: ExamSlot): void {
		selectedExam = slot;
		hoverStart = null;
		handoffNotice = null;
	}

	// Derived: confirmed dates of other exams (for blocking)
	const blockedDates = $derived.by(() =>
		exams.filter((exam) => exam.label !== activeExam).flatMap((exam) => exam.dates)
	);

	// Overflow starts: free class-day starts whose fan-out would end past endDate
	const overflowStarts = $derived.by(() => {
		const out: string[] = [];
		if (!startDate || !endDate) return out;
		let cursor = startDate;
		for (let i = 0; i < 400 && cursor <= endDate; i++) {
			if (!isWeekend(cursor) && !offDates.has(cursor)) {
				const fanned = collectClassDays(cursor, rangeLength, offDates);
				const last = fanned[fanned.length - 1];
				if (last === undefined || last > endDate) out.push(cursor);
			}
			cursor = addDays(cursor, 1);
		}
		return out;
	});

	// Order violations: free starts whose fan-out would break Exam 1 < Exam 2 < Final
	const orderViolations = $derived.by(() => {
		const dates: string[] = [];
		const tooltips: Record<string, string> = {};
		if (!startDate || !endDate || startDate > endDate) return { dates, tooltips };

		const others: { label: ExamSlot; first: string; last: string }[] = exams
			.filter((exam) => exam.label !== activeExam && exam.dates.length > 0)
			.map((exam) => ({
				label: exam.label,
				first: exam.dates[0],
				last: exam.dates[exam.dates.length - 1]
			}));

		if (others.length === 0) return { dates, tooltips };

		let cursor = startDate;
		for (let i = 0; i < 400 && cursor <= endDate; i++) {
			if (!isWeekend(cursor) && !offDates.has(cursor) && !blockedDates.includes(cursor)) {
				const fanned = collectClassDays(cursor, rangeLength, offDates);
				const first = fanned[0];
				const last = fanned[fanned.length - 1];
				if (first !== undefined && last !== undefined) {
					const violation = examOrderViolation(activeExam, first, last, others);
					if (violation !== null) {
						dates.push(cursor);
						tooltips[cursor] = `${cursor} would break the exam order — ${violation}`;
					}
				}
			}
			cursor = addDays(cursor, 1);
		}
		return { dates, tooltips };
	});

	const examDisabledDates = $derived([
		...blockedDates,
		...overflowStarts,
		...orderViolations.dates
	]);

	const examDisabledTooltips = $derived({
		...orderViolations.tooltips,
		...Object.fromEntries(
			overflowStarts.map((date) => [
				date,
				`${date} would extend past the last school day — pick an earlier start`
			])
		)
	});

	// Hover preview & cursor label (calendar-only in Step 3)
	let hoverStart = $state<string | null>(null);
	let hoveredAnyDate = $state<string | null>(null);
	let cursorPos = $state<{ x: number; y: number } | null>(null);
	let calendarWrapEl = $state<HTMLDivElement | null>(null);
	const hoverHighlight = $derived(
		hoverStart === null ? [] : collectClassDays(hoverStart, rangeLength, offDates)
	);
	const cursorInvalidReason = $derived(
		hoveredAnyDate === null
			? null
			: step3HoverInvalidReason({
					date: hoveredAnyDate,
					activeExam,
					startDate,
					endDate,
					offDates,
					exams,
					overflowStarts,
					orderViolationDates: orderViolations.dates
				})
	);

	$effect(() => {
		if (calendarWrapEl === null) return;
		const el = calendarWrapEl;
		const onPointerMove = (event: PointerEvent) => {
			if (event.pointerType === 'touch') {
				cursorPos = null;
				return;
			}
			cursorPos = { x: event.clientX, y: event.clientY };
		};
		const onPointerLeave = () => {
			cursorPos = null;
			hoveredAnyDate = null;
		};
		el.addEventListener('pointermove', onPointerMove);
		el.addEventListener('pointerleave', onPointerLeave);
		return () => {
			el.removeEventListener('pointermove', onPointerMove);
			el.removeEventListener('pointerleave', onPointerLeave);
		};
	});

	const activeExamDates = $derived(exams.find((exam) => exam.label === activeExam)?.dates ?? []);

	// All required exams set?
	const allRequiredSet = $derived(
		EXAM_SLOT_ORDER.every((slot) =>
			exams.some((exam) => exam.label === slot && exam.dates.length > 0)
		)
	);

	// Preview weeks for calendar
	const weeks = $derived(
		startDate && endDate
			? buildPreviewWeeks(
					startDate,
					endDate,
					offDays,
					exams.map((exam) => ({ label: exam.label, dates: exam.dates }))
				)
			: []
	);

	// Final auto-default (recomputes until user touches Final)
	let finalTouched = $state(false);

	$effect(() => {
		if (!startDate || !endDate || startDate > endDate) return;
		if (finalTouched) return;
		const wanted = collectClassDaysBackward(
			endDate,
			EXAM_SLOT_CLASS_DAYS.Final,
			offDates,
			startDate
		);
		if (wanted.length === 0) return;

		const takenByOthers = exams
			.filter((exam) => exam.label !== 'Final')
			.flatMap((exam) => exam.dates);
		if (wanted.some((date) => takenByOthers.includes(date))) return;

		// Order check for auto-default
		if (
			examOrderViolation(
				'Final',
				wanted[0],
				wanted[wanted.length - 1],
				exams
					.filter((exam) => exam.label !== 'Final' && exam.dates.length > 0)
					.map((exam) => ({
						label: exam.label,
						first: exam.dates[0],
						last: exam.dates[exam.dates.length - 1]
					}))
			) !== null
		)
			return;

		const current = exams.find((exam) => exam.label === 'Final');
		if (current !== undefined && current.dates.join(',') === wanted.join(',')) return;

		update((draft) => {
			const finalExam: { label: ExamSlot; dates: string[] } = { label: 'Final', dates: wanted };
			draft.step3.exams = [
				...draft.step3.exams.filter((exam) => exam.label !== 'Final'),
				finalExam
			].sort((a, b) => a.dates[0].localeCompare(b.dates[0]));
		});
	});

	function formatDateRange(dates: string[]): string {
		if (dates.length === 0) return '';
		const monthNames = [
			'Jan',
			'Feb',
			'Mar',
			'Apr',
			'May',
			'Jun',
			'Jul',
			'Aug',
			'Sep',
			'Oct',
			'Nov',
			'Dec'
		];
		const formatOne = (date: string) => {
			const month = monthNames[Number(date.slice(5, 7)) - 1];
			const day = Number(date.slice(8, 10));
			return `${month} ${day}`;
		};
		if (dates.length === 1) return `${weekdayLabel(dates[0])} ${formatOne(dates[0])}`;
		return `${weekdayLabel(dates[0])} ${formatOne(dates[0])} – ${weekdayLabel(dates[dates.length - 1])} ${formatOne(dates[dates.length - 1])}`;
	}

	function setExamDate(date: string): void {
		// Guards (also enforced by disabled dates, but defense in depth)
		if (blockedDates.includes(date)) return;
		if (!startDate || !endDate) return;
		if (date < startDate || date > endDate) return;

		const dates = collectClassDays(date, rangeLength, offDates);
		if (dates.length === 0 || dates.some((d) => blockedDates.includes(d))) return;
		if (dates[0] < startDate || dates[dates.length - 1] > endDate) return;

		const currentExam = activeExam;

		// Order gate
		if (
			examOrderViolation(
				currentExam,
				dates[0],
				dates[dates.length - 1],
				exams
					.filter((exam) => exam.label !== currentExam && exam.dates.length > 0)
					.map((exam) => ({
						label: exam.label,
						first: exam.dates[0],
						last: exam.dates[exam.dates.length - 1]
					}))
			) !== null
		)
			return;

		const nextExamsSnapshot = [
			...exams.filter((exam) => exam.label !== currentExam),
			{ label: currentExam, dates }
		].sort((a, b) => a.dates[0].localeCompare(b.dates[0]));

		update((draft) => {
			const previousExams = draft.step3.exams;
			const nextExams = [
				...previousExams.filter((exam) => exam.label !== currentExam),
				{ label: currentExam, dates }
			].sort((a, b) => a.dates[0].localeCompare(b.dates[0]));
			draft.step3.exams = nextExams;
			applyExamDerivedDefaults(draft, previousExams);
		});

		if (currentExam === 'Final') finalTouched = true;
		hoverStart = null;

		const nextSlot = nextUnsetExamSlot(nextExamsSnapshot, currentExam);
		if (nextSlot !== null) {
			selectedExam = nextSlot;
			handoffNotice = {
				placedLabel: currentExam,
				placedRange: formatDateRange(dates),
				nextLabel: nextSlot
			};
		} else {
			selectedExam = currentExam;
			handoffNotice = null;
		}
	}

	function removeExam(label: ExamSlot): void {
		if (label === 'Final') finalTouched = true;
		selectedExam = label;
		hoverStart = null;
		handoffNotice = null;
		update((draft) => {
			draft.step3.exams = draft.step3.exams.filter((exam) => exam.label !== label);
		});
	}

	function confirmStep(): void {
		update((draft) => {
			draft.currentStep = 4;
		});
	}
</script>

<div data-testid="wizard.step-3-panel" class="space-y-4">
	{#if wizardState.step2.holidaysImported && offDays.length === 0}
		<p class="text-muted-foreground rounded border p-2 text-sm" role="status">
			The official holiday calendars loaded, but no named weekday holidays fall within this
			semester.
		</p>
	{/if}

	<!-- Compact sticky exam switcher & status bar -->
	<div
		data-testid="wizard.step-3-toolbar"
		class="bg-card/95 supports-backdrop-filter:bg-card/85 sticky top-14 z-20 space-y-1.5 rounded-lg border px-3 py-2 shadow-sm backdrop-blur-sm"
	>
		<div class="flex flex-wrap items-center gap-2">
			<span class="text-foreground text-sm font-medium">Setting:</span>
			<div class="flex flex-wrap items-center gap-1.5" role="group" aria-label="Exam slot">
				{#each EXAM_SLOT_ORDER as slot (slot)}
					{const done = $derived(
						exams.some((exam) => exam.label === slot && exam.dates.length > 0)
					)}
					<Button
						size="sm"
						variant={activeExam === slot ? 'default' : 'outline'}
						aria-pressed={activeExam === slot}
						onclick={() => selectExam(slot)}
						data-testid={`wizard.step-3-tab-${slotSlug(slot)}`}
					>
						{slot}{done ? ' ✓' : ''}
					</Button>
				{/each}
			</div>

			<span data-testid="wizard.step-3-active-prompt" class="text-muted-foreground text-xs sm:ml-1">
				{#if activeExamDates.length > 0}
					Click a class day to move <strong class="text-foreground">{activeExam}</strong>
					({rangeLength} class days)
				{:else}
					Click a class day to place <strong class="text-foreground">{activeExam}</strong>
					({rangeLength} class days)
				{/if}
			</span>

			{#if activeExamDates.length > 0}
				<Button
					size="sm"
					variant="outline"
					onclick={() => removeExam(activeExam)}
					data-testid="wizard.step-3-clear-active"
					class="ml-auto"
				>
					Clear {activeExam}
				</Button>
			{/if}
		</div>

		{#if handoffNotice}
			<p
				data-testid="wizard.step-3-handoff-notice"
				role="status"
				aria-live="polite"
				class="text-xs font-medium text-emerald-800 dark:text-emerald-200"
			>
				{handoffNotice.placedLabel} set ({handoffNotice.placedRange}) → Now placing
				<strong>{handoffNotice.nextLabel}</strong>
			</p>
		{/if}
	</div>

	<!-- Calendar + Sticky exam list side by side -->
	<div class="grid gap-4 lg:grid-cols-[1fr_280px] lg:items-start">
		<div bind:this={calendarWrapEl}>
			<CalendarPreview
				{weeks}
				interactive
				highlighted={hoverHighlight}
				highlightLabel={activeExam}
				disabledDates={examDisabledDates}
				disabledTooltips={examDisabledTooltips}
				onDateClick={setExamDate}
				onDateHover={(date) => (hoverStart = date)}
				onAnyDateHover={(date) => (hoveredAnyDate = date)}
				testId="wizard.step-3-calendar"
			/>
		</div>

		<aside class="space-y-2 lg:sticky lg:top-36">
			<h2 class="text-foreground text-sm font-semibold">Exam dates</h2>
			<ul data-testid="wizard.step-3-exam-list" class="space-y-2">
				{#each EXAM_SLOT_ORDER as slot (slot)}
					{const confirmed = $derived(exams.find((exam) => exam.label === slot))}
					{const isActive = $derived(activeExam === slot)}
					<li>
						{#if confirmed !== undefined}
							<div
								data-testid={`wizard.step-3-exam-${slotSlug(slot)}`}
								data-active={isActive ? 'true' : 'false'}
								class="flex items-start justify-between gap-2 rounded border p-2 text-sm transition-colors {isActive
									? 'border-emerald-600 bg-red-50 ring-2 ring-emerald-500/40 dark:border-emerald-400 dark:bg-red-950/30'
									: 'border-red-200 bg-red-50 hover:border-red-400 dark:border-red-800 dark:bg-red-950/30 dark:hover:border-red-600'}"
							>
								<button
									type="button"
									onclick={() => selectExam(slot)}
									aria-pressed={isActive}
									data-testid={`wizard.step-3-exam-${slotSlug(slot)}-select`}
									class="min-w-0 flex-1 cursor-pointer text-left"
								>
									<div class="flex items-center gap-1.5">
										<strong class="text-red-900 dark:text-red-100">{confirmed.label}</strong>
										{#if isActive}
											<span
												class="rounded bg-emerald-700 px-1.5 py-px text-[10px] font-semibold text-white"
												>Active</span
											>
										{/if}
									</div>
									<div class="text-red-800 dark:text-red-200">
										{confirmed.dates.join(', ')}
									</div>
								</button>
								<button
									type="button"
									onclick={() => removeExam(confirmed.label)}
									data-testid={`wizard.step-3-exam-${slotSlug(slot)}-remove`}
									class="shrink-0 cursor-pointer text-xs font-medium text-red-700 hover:underline dark:text-red-300"
								>
									Remove
								</button>
							</div>
						{:else}
							<button
								type="button"
								onclick={() => selectExam(slot)}
								aria-pressed={isActive}
								data-testid={`wizard.step-3-exam-${slotSlug(slot)}-empty`}
								data-active={isActive ? 'true' : 'false'}
								class="w-full cursor-pointer rounded border p-2 text-left text-sm transition-colors {isActive
									? 'border-emerald-600 bg-emerald-50/70 text-emerald-950 ring-2 ring-emerald-500/40 dark:border-emerald-400 dark:bg-emerald-950/30 dark:text-emerald-100'
									: 'border-border bg-muted text-muted-foreground hover:border-emerald-500/60'}"
							>
								<div class="flex items-center gap-1.5">
									<strong>{slot}</strong>
									{#if isActive}
										<span
											class="rounded bg-emerald-700 px-1.5 py-px text-[10px] font-semibold text-white"
											>Setting</span
										>
									{/if}
								</div>
								<div class="text-xs opacity-80">Not set yet — click a day on the calendar.</div>
							</button>
						{/if}
					</li>
				{/each}
			</ul>
		</aside>
	</div>

	<!-- Navigation -->
	{#if showConfirm}
		<div class="flex justify-end gap-2">
			<Button
				variant="outline"
				onclick={() =>
					update((draft) => {
						draft.currentStep = 2;
					})}
				data-testid="wizard.step-3-back"
			>
				Back
			</Button>
			<Button
				disabled={!allRequiredSet}
				onclick={confirmStep}
				data-testid="wizard.step-3-confirm"
				title={allRequiredSet ? undefined : 'Set all required exam ranges first'}
			>
				Confirm — continue to Step 4
			</Button>
		</div>
	{/if}

	<WizardCursorLabel
		label={activeExam}
		invalidReason={cursorInvalidReason}
		x={cursorPos?.x ?? null}
		y={cursorPos?.y ?? null}
		testId="wizard.step-3-cursor-label"
	/>
</div>
