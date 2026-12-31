<script lang="ts">
	import { Printer } from '@lucide/svelte';
	import type { Id } from '$convex/_generated/dataModel';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import {
		MAX_EXTRA_PRINT_COLUMNS,
		buildClassBlockSchedules,
		buildPaperSheetTitle,
		formatCompactMeetDate,
		pickUpcomingBlockKey,
		splitCompactMeetDate,
		type DuplicateFirstNameGroup,
		type PaperStudentDisplay,
		type SeatPlacement,
		type SeatingLayout
	} from '$convex/shared/esl_seating';
	import type { EslClassType } from '$convex/shared/esl_cohorts';
	import type { EslSemesterTerm } from '$convex/shared/esl_events';
	import type { ScheduleEventInput } from '$convex/shared/esl_schedule_join';
	import type { EslDay } from '$convex/shared/esl_timetable';
	import { taipeiDate } from '$lib/esl/time';
	import DuplicateNamesPrompt from './DuplicateNamesPrompt.svelte';
	import SeatGrid from './SeatGrid.svelte';
	import type { SeatingStudent } from './types';

	interface SemesterSummary {
		_id: Id<'esl_semesters'>;
		year: string;
		term: EslSemesterTerm;
		startDate: string;
	}

	interface SelectedSemester extends SemesterSummary {
		derivedEnd: string | null;
	}

	interface Props {
		classId: Id<'esl_classes'>;
		className: string;
		classType: EslClassType;
		cohortGrade: number;
		room: string | null;
		planName: string;
		layout: SeatingLayout;
		seats: readonly SeatPlacement<Id<'esl_students'>>[];
		activeStudentCount: number;
		studentsById: ReadonlyMap<Id<'esl_students'>, SeatingStudent>;
		paperRows: readonly PaperStudentDisplay<Id<'esl_students'>>[];
		displayNameById: ReadonlyMap<Id<'esl_students'>, string>;
		duplicateGroups: readonly DuplicateFirstNameGroup<Id<'esl_students'>>[];
		suffixDraft: Record<string, string>;
		suffixesDirty: boolean;
		savingSuffixes?: boolean;
		suffixSavedFeedback?: boolean;
		meetings: readonly { day: EslDay; period: number }[];
		semesters: readonly SemesterSummary[];
		selectedSemester: SelectedSemester | null;
		semesterEvents: readonly ScheduleEventInput[];
		editable: boolean;
		onSelectSemester: (semesterId: Id<'esl_semesters'>) => void;
		onChangeSuffix: (studentId: Id<'esl_students'>, value: string) => void;
		onSaveSuffixes: () => Promise<void> | void;
	}

	let {
		classId,
		className,
		classType,
		cohortGrade,
		room,
		planName,
		layout,
		seats,
		activeStudentCount,
		studentsById,
		paperRows,
		displayNameById,
		duplicateGroups,
		suffixDraft,
		suffixesDirty,
		savingSuffixes = false,
		suffixSavedFeedback = false,
		meetings,
		semesters,
		selectedSemester,
		semesterEvents,
		editable,
		onSelectSemester,
		onChangeSuffix,
		onSaveSuffixes
	}: Props = $props();

	const today = taipeiDate(new Date());

	const defaultTitle = $derived(
		buildPaperSheetTitle({
			className,
			room,
			activeStudentCount,
			meetings
		})
	);

	let titleOverride = $state<string | null>(null);
	const sheetTitle = $derived(titleOverride ?? defaultTitle);

	let extraColumns = $state(3);
	let pickedBlockKey = $state<string | null>(null);
	let showNotes = $state(true);
	let showDateGrid = $state(true);

	const blocks = $derived.by(() => {
		if (!selectedSemester) return [];
		const end = selectedSemester.derivedEnd ?? today;
		const effectiveEnd = end >= selectedSemester.startDate ? end : selectedSemester.startDate;
		return buildClassBlockSchedules({
			classId,
			classType,
			cohortGrade,
			meetings,
			events: semesterEvents,
			semesterStart: selectedSemester.startDate,
			semesterEnd: effectiveEnd,
			term: selectedSemester.term
		});
	});

	const upcomingBlockKey = $derived(pickUpcomingBlockKey(blocks, today));

	const selectedBlock = $derived.by(() => {
		if (blocks.length === 0) return null;
		const picked = pickedBlockKey ? blocks.find((b) => b.key === pickedBlockKey) : undefined;
		if (picked) return picked;
		const upcoming = upcomingBlockKey ? blocks.find((b) => b.key === upcomingBlockKey) : undefined;
		return upcoming ?? blocks[0];
	});

	const meetDates = $derived(selectedBlock?.meetDates ?? []);
	const clampedExtraCols = $derived(
		Math.min(MAX_EXTRA_PRINT_COLUMNS, Math.max(0, Math.floor(extraColumns)))
	);
	const totalGridCols = $derived(meetDates.length + clampedExtraCols);

	/**
	 * Square grid cell size (px) shared by BOTH the diagonal-split date header boxes
	 * and every student row cell beneath them. Auto-shrinks as meets or extra columns
	 * are added (or rows grow up to 30) so the entire sheet always fits a single A4
	 * Landscape page without horizontal or vertical overflow.
	 */
	const cellSizePx = $derived.by(() => {
		const totalRows = Math.max(paperRows.length, 1) + 1; // +1 for square header row
		const gridCols = Math.max(totalGridCols, 1);
		// Available A4 landscape inner area (1062x733px): reserve ~470px left panel + 16px gap + 80px name col => ~496px for square grid cols.
		const maxFromHeight = Math.floor(655 / totalRows);
		const maxFromWidth = Math.floor(496 / gridCols);
		return Math.max(12, Math.min(26, maxFromHeight, maxFromWidth));
	});

	const dateFontSizePx = $derived(cellSizePx <= 18 ? 6 : cellSizePx <= 22 ? 7 : 8);

	function handlePrint() {
		window.print();
	}
</script>

<div class="space-y-4 print:space-y-0">
	<!-- Print Controls (hidden when printing) -->
	<div
		data-testid="seating.paper-controls"
		class="bg-card border-border space-y-4 rounded-lg border p-4 shadow-xs print:hidden"
	>
		<div class="flex flex-wrap items-end gap-4">
			{#if semesters.length > 1 && selectedSemester}
				<div class="flex flex-col gap-1">
					<Label for="paper-semester">Semester</Label>
					<select
						id="paper-semester"
						data-testid="seating.paper-semester"
						class="border-input bg-background h-9 rounded-md border px-2.5 text-sm"
						value={selectedSemester._id}
						onchange={(e) => {
							pickedBlockKey = null;
							onSelectSemester(e.currentTarget.value as Id<'esl_semesters'>);
						}}
					>
						{#each semesters as semester (semester._id)}
							<option value={semester._id}>{semester.year} {semester.term}</option>
						{/each}
					</select>
				</div>
			{/if}

			{#if showDateGrid}
				<div class="flex flex-col gap-1">
					<Label for="paper-block">Block</Label>
					{#if blocks.length > 0 && selectedBlock}
						<select
							id="paper-block"
							data-testid="seating.paper-block"
							class="border-input bg-background h-9 rounded-md border px-2.5 text-sm"
							value={selectedBlock.key}
							onchange={(e) => {
								pickedBlockKey = e.currentTarget.value;
							}}
						>
							{#each blocks as block (block.key)}
								<option value={block.key}>
									{block.label} ({formatCompactMeetDate(block.startDate)}–{formatCompactMeetDate(
										block.endDate
									)} · {block.meetDates.length} meets){block.key === upcomingBlockKey
										? ' · Suggested'
										: ''}
								</option>
							{/each}
						</select>
					{:else}
						<span class="text-muted-foreground flex h-9 items-center text-xs">
							No semester dates scheduled yet
						</span>
					{/if}
				</div>

				<div class="flex flex-col gap-1">
					<Label for="paper-extra-cols">Extra columns (0–{MAX_EXTRA_PRINT_COLUMNS})</Label>
					<Input
						id="paper-extra-cols"
						data-testid="seating.paper-extra-cols"
						type="number"
						min={0}
						max={MAX_EXTRA_PRINT_COLUMNS}
						class="h-9 w-24"
						value={extraColumns}
						oninput={(e) => {
							const parsed = Number.parseInt(e.currentTarget.value, 10);
							extraColumns = Number.isNaN(parsed)
								? 0
								: Math.min(MAX_EXTRA_PRINT_COLUMNS, Math.max(0, parsed));
						}}
					/>
				</div>
			{/if}

			<div class="flex items-center gap-4 pb-1.5">
				<label class="flex cursor-pointer items-center gap-1.5 text-sm font-medium select-none">
					<input
						type="checkbox"
						class="size-4"
						bind:checked={showNotes}
						data-testid="seating.paper-show-notes"
					/>
					Show Notes
				</label>
				<label class="flex cursor-pointer items-center gap-1.5 text-sm font-medium select-none">
					<input
						type="checkbox"
						class="size-4"
						bind:checked={showDateGrid}
						data-testid="seating.paper-show-date-grid"
					/>
					Show Date Grid
				</label>
			</div>

			<div class="flex min-w-64 flex-1 flex-col gap-1">
				<Label for="paper-title">Sheet title</Label>
				<Input
					id="paper-title"
					data-testid="seating.paper-title-input"
					class="h-9"
					value={sheetTitle}
					oninput={(e) => {
						titleOverride = e.currentTarget.value;
					}}
				/>
			</div>

			<Button data-testid="seating.paper-print-btn" onclick={handlePrint}>
				<Printer class="size-4" />
				Print A4
			</Button>
		</div>

		<DuplicateNamesPrompt
			{cohortGrade}
			{duplicateGroups}
			{suffixDraft}
			{editable}
			dirty={suffixesDirty}
			saving={savingSuffixes}
			savedFeedback={suffixSavedFeedback}
			{onChangeSuffix}
			onSave={onSaveSuffixes}
		/>
	</div>

	<!-- Printable A4 Landscape Sheet -->
	<div class="overflow-x-auto pb-2 print:overflow-visible print:pb-0">
		<div
			data-testid="seating.paper-sheet"
			class="paper-sheet mx-auto flex flex-col gap-3 rounded-lg border border-slate-300 bg-white p-5 text-slate-950 shadow-sm print:m-0 print:rounded-none print:border-0 print:p-0 print:shadow-none"
		>
			<!-- Header -->
			<header class="flex items-baseline justify-between gap-4 border-b-2 border-slate-900 pb-1.5">
				<h2 data-testid="seating.paper-sheet-title" class="text-lg font-bold tracking-tight">
					{sheetTitle}
				</h2>
				<span class="shrink-0 text-xs font-medium text-slate-600">
					{#if showDateGrid && selectedBlock}
						{selectedBlock.label} ·
					{/if}
					{planName}
				</span>
			</header>

			<!-- Body: Left = Seat Grid (+ optional Notes), Right = optional student date grid -->
			<div class={['grid min-h-0 flex-1 gap-4', showDateGrid ? 'paper-body' : 'grid-cols-1']}>
				<div class="flex h-full min-h-0 flex-col gap-3">
					<SeatGrid
						mode="print"
						{layout}
						{seats}
						{studentsById}
						labelByStudentId={displayNameById}
						printFillHeight={!showNotes}
						printFullWidth={!showDateGrid}
					/>

					{#if showNotes}
						<div
							data-testid="seating.paper-notes"
							class="flex min-h-24 flex-1 flex-col rounded-md border border-slate-400 bg-white p-2.5"
						>
							<span class="text-[10px] font-semibold tracking-wider text-slate-500 uppercase">
								Notes
							</span>
						</div>
					{/if}
				</div>

				{#if showDateGrid}
					<div class="flex min-h-0 flex-col">
						<table
							data-testid="seating.paper-table"
							class="paper-table border-collapse text-slate-950"
							style={`--cell-size: ${cellSizePx}px; --date-font: ${dateFontSizePx}px;`}
						>
							<thead>
								<tr>
									<th
										class="name-col border border-slate-600 bg-slate-100 px-1.5 text-left text-[11px] font-bold"
									>
										Student
									</th>
									{#each meetDates as date (date)}
										{const parts = $derived(splitCompactMeetDate(date))}
										<th
											data-testid={`seating.paper-date.${date}`}
											class="square-col border border-slate-600 bg-slate-100 p-0 font-bold"
										>
											<div class="diag-date">
												<svg
													class="diag-line"
													viewBox="0 0 100 100"
													preserveAspectRatio="none"
													aria-hidden="true"
												>
													<line
														x1="0"
														y1="100"
														x2="100"
														y2="0"
														stroke="currentColor"
														stroke-width="1"
														vector-effect="non-scaling-stroke"
													/>
												</svg>
												<span class="diag-month">{parts.month}</span>
												<span class="diag-day">{parts.day}</span>
											</div>
										</th>
									{/each}
									{#each Array.from({ length: clampedExtraCols }, (_, idx) => idx) as idx (idx)}
										<th
											data-testid={`seating.paper-extra-col.${idx}`}
											class="square-col border border-slate-600 bg-white p-0"
										></th>
									{/each}
								</tr>
							</thead>
							<tbody>
								{#each paperRows as row, rowIdx (row.studentId)}
									<tr class={rowIdx % 2 === 1 ? 'bg-slate-50/70' : 'bg-white'}>
										<td
											data-testid={`seating.paper-student.${row.studentId}`}
											class="name-col truncate border border-slate-600 px-1.5 text-left text-[11px] font-semibold"
										>
											{row.displayName}
										</td>
										{#each meetDates as date (date)}
											<td class="square-col border border-slate-600 p-0"></td>
										{/each}
										{#each Array.from({ length: clampedExtraCols }, (_, idx) => idx) as idx (idx)}
											<td class="square-col border border-slate-600 p-0"></td>
										{/each}
									</tr>
								{/each}
							</tbody>
						</table>
					</div>
				{/if}
			</div>
		</div>
	</div>
</div>

<style>
	.paper-sheet {
		width: 1062px;
		height: 733px;
		box-sizing: border-box;
	}

	.paper-body {
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: stretch;
	}

	.paper-table {
		table-layout: fixed;
		font-variant-numeric: tabular-nums;
	}

	.paper-table .name-col {
		width: 80px;
		max-width: 80px;
		height: var(--cell-size);
	}

	.paper-table .square-col {
		width: var(--cell-size);
		min-width: var(--cell-size);
		max-width: var(--cell-size);
		height: var(--cell-size);
	}

	/* Diagonal-split square date cell: crisp line from bottom-left to top-right,
	   month nestled in top-left triangle, day nestled in bottom-right triangle. */
	.diag-date {
		position: relative;
		width: var(--cell-size);
		height: var(--cell-size);
		overflow: hidden;
		line-height: 1;
	}

	.diag-line {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		color: #64748b;
		pointer-events: none;
	}

	.diag-month {
		position: absolute;
		top: 2px;
		left: 2px;
		font-size: var(--date-font, 8px);
		font-weight: 700;
		color: #0f172a;
	}

	.diag-day {
		position: absolute;
		right: 2px;
		bottom: 2px;
		font-size: var(--date-font, 8px);
		font-weight: 700;
		color: #0f172a;
	}

	@media print {
		@page {
			size: A4 landscape;
			margin: 8mm;
		}

		:global(html),
		:global(body) {
			margin: 0 !important;
			padding: 0 !important;
			height: auto !important;
			min-height: 0 !important;
			background: #ffffff !important;
		}

		.paper-sheet {
			width: 100%;
			height: 190mm;
			margin: 0;
			padding: 0;
			overflow: hidden;
		}
	}
</style>
