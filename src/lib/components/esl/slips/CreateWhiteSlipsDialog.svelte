<script lang="ts">
	import { AlertTriangle, Calendar, Check, Search, Sparkles, X } from '@lucide/svelte';
	import { untrack } from 'svelte';
	import { SvelteMap, SvelteSet } from 'svelte/reactivity';
	import { useConvexClient } from 'convex-svelte';
	import { api } from '$convex/_generated/api';
	import type { Id } from '$convex/_generated/dataModel';
	import {
		GRADE_COLUMNS_BY_SCHEME,
		schemeForClassType,
		type GradeColumnDefinition
	} from '$convex/shared/esl_classroom';
	import {
		MAX_WHITE_SLIP_DATE_LENGTH,
		MAX_WHITE_SLIP_LABEL_LENGTH,
		WHITE_SLIP_STATUS_CODES,
		WHITE_SLIP_STATUSES,
		assignmentCodeForGradeColumn,
		buildWhiteSlipDuplicateKey,
		compareMonthDays,
		defaultWhiteSlipAssignmentCode,
		defaultWhiteSlipDates,
		isValidMonthDay,
		isoDateToMonthDay,
		prefillWhiteSlipSelectionsFromGrades,
		resolveWhiteSlipAssignment,
		validateWhiteSlipAssignment,
		whiteSlipAssignmentOptionsForClassType,
		type WhiteSlipAssignmentCode,
		type WhiteSlipReminderOption,
		type WhiteSlipStatusCode
	} from '$convex/shared/esl_white_slips';
	import { Badge } from '$lib/components/ui/badge';
	import { Button } from '$lib/components/ui/button';
	import type { ExistingWhiteSlipRef, WhiteSlipClassOption, WhiteSlipGradeBlock } from './types';

	interface Props {
		classes: readonly WhiteSlipClassOption[];
		initialClassId?: Id<'esl_classes'> | null;
		lockClass?: boolean;
		todayDate: string;
		initialGradeBlockAnchor?: string | null;
		liveGradeBlocks?: readonly WhiteSlipGradeBlock[];
		existingSlips?: readonly ExistingWhiteSlipRef[];
		onClose: () => void;
		onCreated?: (result: { createdCount: number; classId: Id<'esl_classes'> }) => void;
	}

	let {
		classes,
		initialClassId = null,
		lockClass = false,
		todayDate,
		initialGradeBlockAnchor = null,
		liveGradeBlocks = [],
		existingSlips = [],
		onClose,
		onCreated
	}: Props = $props();

	const client = useConvexClient();

	const startingClassId = untrack(() => initialClassId ?? classes[0]?._id ?? null);
	let selectedClassId = $state<Id<'esl_classes'> | null>(startingClassId);
	const selectedClass = $derived(
		classes.find((cls) => cls._id === selectedClassId) ?? classes[0] ?? null
	);

	const startingClass = untrack(
		() => classes.find((cls) => cls._id === startingClassId) ?? classes[0] ?? null
	);
	const startingDates = untrack(() => defaultWhiteSlipDates(todayDate));

	let assignmentCode = $state<WhiteSlipAssignmentCode>(
		untrack(() =>
			startingClass ? defaultWhiteSlipAssignmentCode(startingClass.type) : 'recording'
		)
	);
	let customEn = $state('');
	let customZh = $state('');
	let assignedDate = $state(startingDates.assignedDate);
	let dueDate = $state(startingDates.dueDate);
	let lateDate = $state(startingDates.lateDate);
	let studentSearch = $state('');
	let includeBlanks = $state(false);
	let prefillMessage = $state<string | null>(null);
	let errorMessage = $state<string | null>(null);
	let submitting = $state(false);

	const selectedStudentIds = new SvelteSet<Id<'esl_students'>>();
	const statusByStudentId = new SvelteMap<Id<'esl_students'>, WhiteSlipStatusCode>();

	const availableAssignmentOptions = $derived(
		selectedClass ? whiteSlipAssignmentOptionsForClassType(selectedClass.type) : []
	);

	const mergedGradeBlocks = $derived.by((): WhiteSlipGradeBlock[] => {
		const map = new SvelteMap<string, WhiteSlipGradeBlock>();
		for (const block of selectedClass?.gradeBlocks ?? []) {
			map.set(block.examAnchor, block);
		}
		if (selectedClass && selectedClass._id === startingClassId) {
			for (const block of liveGradeBlocks) {
				map.set(block.examAnchor, block);
			}
		}
		return [...map.values()];
	});

	let selectedExamAnchor = $state<string>(untrack(() => initialGradeBlockAnchor ?? ''));
	let selectedGradeColKey = $state<string>('');

	const activeGradeBlock = $derived.by(() => {
		if (mergedGradeBlocks.length === 0) return null;
		return (
			mergedGradeBlocks.find((block) => block.examAnchor === selectedExamAnchor) ??
			mergedGradeBlocks[0] ??
			null
		);
	});

	const availableGradeColumns = $derived.by((): readonly GradeColumnDefinition[] => {
		if (!selectedClass) return [];
		const scheme = activeGradeBlock?.scheme ?? schemeForClassType(selectedClass.type);
		return GRADE_COLUMNS_BY_SCHEME[scheme].filter(
			(col) => !('isAttitude' in col && col.isAttitude)
		);
	});

	const effectiveGradeColKey = $derived.by(() => {
		if (availableGradeColumns.some((col) => col.key === selectedGradeColKey)) {
			return selectedGradeColKey;
		}
		if (selectedClass) {
			const defaultCode = defaultWhiteSlipAssignmentCode(selectedClass.type);
			const matched = availableGradeColumns.find(
				(col) => assignmentCodeForGradeColumn(col.key) === defaultCode
			);
			if (matched) return matched.key;
		}
		return availableGradeColumns[0]?.key ?? '';
	});

	const resolvedAssignment = $derived(
		resolveWhiteSlipAssignment(assignmentCode, customEn, customZh)
	);

	const existingKeySet = $derived.by(() => {
		const keys = new SvelteSet<string>();
		if (!selectedClass) return keys;
		for (const slip of existingSlips) {
			if (slip.classId !== selectedClass._id) continue;
			keys.add(
				buildWhiteSlipDuplicateKey({
					studentId: slip.studentId,
					assignmentCode: slip.assignmentCode,
					assignmentEn: slip.assignmentEn,
					dueDate: slip.dueDate
				})
			);
		}
		return keys;
	});

	function isDuplicateForStudent(studentId: Id<'esl_students'>): boolean {
		if (!dueDate.trim()) return false;
		const key = buildWhiteSlipDuplicateKey({
			studentId,
			assignmentCode,
			assignmentEn: resolvedAssignment.en,
			dueDate
		});
		return existingKeySet.has(key);
	}

	const filteredStudents = $derived.by(() => {
		const list = selectedClass?.students ?? [];
		const q = studentSearch.trim().toLowerCase();
		if (!q) return list;
		return list.filter(
			(s) =>
				s.chineseName.toLowerCase().includes(q) ||
				(s.englishName ?? '').toLowerCase().includes(q) ||
				s.schoolStudentId.toLowerCase().includes(q) ||
				(s.homeroom ?? '').toLowerCase().includes(q)
		);
	});

	const isAssignedValid = $derived(!assignedDate.trim() || isValidMonthDay(assignedDate));
	const isDueValid = $derived(isValidMonthDay(dueDate));
	const isLateValid = $derived(isValidMonthDay(lateDate));
	const assignedBeforeDue = $derived(
		!assignedDate.trim() ||
			!isValidMonthDay(assignedDate) ||
			!isValidMonthDay(dueDate) ||
			compareMonthDays(assignedDate, dueDate) < 0
	);
	const lateAfterDue = $derived(
		!isValidMonthDay(lateDate) ||
			!isValidMonthDay(dueDate) ||
			compareMonthDays(lateDate, dueDate) > 0
	);

	const duplicateSelectedCount = $derived.by(() => {
		let count = 0;
		for (const id of selectedStudentIds) {
			if (isDuplicateForStudent(id)) count += 1;
		}
		return count;
	});

	const reminderOptions = $derived(selectedClass?.reminderOptions ?? []);

	const quickSlotOptions = $derived.by(() => {
		const slots = selectedClass?.scheduledSlots ?? [];
		const seen = new SvelteSet<string>();
		const out: { label: string; dateMd: string; isoDate: string }[] = [];
		for (const slot of slots) {
			const md = isoDateToMonthDay(slot.date);
			if (!md || seen.has(md)) continue;
			seen.add(md);
			out.push({ label: `${md} (P${slot.period})`, dateMd: md, isoDate: slot.date });
		}
		return out.sort((a, b) => b.isoDate.localeCompare(a.isoDate)).slice(0, 12);
	});

	function handleClassChange(nextClassId: Id<'esl_classes'>) {
		selectedClassId = nextClassId;
		selectedStudentIds.clear();
		statusByStudentId.clear();
		prefillMessage = null;
		errorMessage = null;
		const nextClass = classes.find((cls) => cls._id === nextClassId);
		if (nextClass) {
			assignmentCode = defaultWhiteSlipAssignmentCode(nextClass.type);
			customEn = '';
			customZh = '';
			selectedExamAnchor = nextClass.gradeBlocks?.[0]?.examAnchor ?? '';
			selectedGradeColKey = '';
		}
	}

	function toggleStudent(studentId: Id<'esl_students'>) {
		if (selectedStudentIds.has(studentId)) {
			selectedStudentIds.delete(studentId);
		} else {
			selectedStudentIds.add(studentId);
			if (!statusByStudentId.has(studentId)) {
				statusByStudentId.set(studentId, '0');
			}
		}
	}

	const allFilteredSelected = $derived(
		filteredStudents.length > 0 &&
			filteredStudents.every((student) => selectedStudentIds.has(student._id))
	);
	const someFilteredSelected = $derived(
		filteredStudents.some((student) => selectedStudentIds.has(student._id))
	);

	function toggleAllFiltered() {
		if (allFilteredSelected) {
			for (const student of filteredStudents) {
				selectedStudentIds.delete(student._id);
			}
			prefillMessage = null;
		} else {
			for (const student of filteredStudents) {
				selectedStudentIds.add(student._id);
				if (!statusByStudentId.has(student._id)) {
					statusByStudentId.set(student._id, '0');
				}
			}
		}
	}

	function getStatusForStudent(studentId: Id<'esl_students'>): WhiteSlipStatusCode {
		return statusByStudentId.get(studentId) ?? '0';
	}

	function setStatusForStudent(studentId: Id<'esl_students'>, raw: string) {
		const code: WhiteSlipStatusCode = raw === '1' ? '1' : '0';
		statusByStudentId.set(studentId, code);
	}

	function handlePickReminder(option: WhiteSlipReminderOption) {
		dueDate = option.endDateMd ?? option.dateMd;
		const allowedCodes = new Set(availableAssignmentOptions.map((item) => item.code));
		if (allowedCodes.has(option.assignmentCode)) {
			assignmentCode = option.assignmentCode;
		}
		prefillMessage = `Applied reminder "${option.title}" (Due ${dueDate}).`;
	}

	function handlePrefillFromGradebook() {
		if (!selectedClass || !activeGradeBlock || !effectiveGradeColKey) return;
		const scoreByStudentId: Record<string, number | undefined> = {};
		for (const student of selectedClass.students) {
			scoreByStudentId[student._id] =
				activeGradeBlock.scoresByStudent[student._id]?.[effectiveGradeColKey];
		}

		const selections = prefillWhiteSlipSelectionsFromGrades({
			students: selectedClass.students,
			scoreByStudentId,
			includeBlanks
		});

		selectedStudentIds.clear();
		let notSubmittedCount = 0;
		let incompleteCount = 0;
		for (const sel of selections) {
			const studentId = sel.studentId as Id<'esl_students'>;
			selectedStudentIds.add(studentId);
			statusByStudentId.set(studentId, sel.statusCode);
			if (sel.statusCode === '0') notSubmittedCount += 1;
			else incompleteCount += 1;
		}

		const mappedCode = assignmentCodeForGradeColumn(effectiveGradeColKey);
		if (mappedCode && availableAssignmentOptions.some((opt) => opt.code === mappedCode)) {
			assignmentCode = mappedCode;
		}

		const colLabel =
			availableGradeColumns.find((col) => col.key === effectiveGradeColKey)?.label ??
			effectiveGradeColKey;
		if (selections.length === 0) {
			prefillMessage = `No students flagged from ${activeGradeBlock.examAnchor} · ${colLabel}.`;
		} else {
			prefillMessage = `Selected ${selections.length} from ${activeGradeBlock.examAnchor} · ${colLabel} (${notSubmittedCount} not submitted, ${incompleteCount} incomplete).`;
		}
	}

	async function handleSubmit() {
		if (submitting || !selectedClass) return;
		errorMessage = null;

		if (!selectedClass.semesterId) {
			errorMessage = 'No active semester is configured for this class.';
			return;
		}
		const assignmentError = validateWhiteSlipAssignment({
			assignmentCode,
			assignmentEn: customEn,
			assignmentZh: customZh
		});
		if (assignmentError) {
			errorMessage = assignmentError;
			return;
		}
		if (selectedStudentIds.size === 0) {
			errorMessage = 'Select at least one student to queue white slips.';
			return;
		}

		const entries = selectedClass.students
			.filter((student) => selectedStudentIds.has(student._id))
			.map((student) => ({
				studentId: student._id,
				statusCode: getStatusForStudent(student._id)
			}));

		submitting = true;
		try {
			const result = await client.mutation(api.esl.whiteSlips.createWhiteSlips, {
				classId: selectedClass._id,
				semesterId: selectedClass.semesterId,
				assignmentCode,
				...(assignmentCode === 'custom'
					? { assignmentEn: customEn.trim(), assignmentZh: customZh.trim() }
					: {}),
				assignedDate: assignedDate.trim(),
				dueDate: dueDate.trim(),
				lateDate: lateDate.trim(),
				entries
			});
			onCreated?.({ createdCount: result.createdCount, classId: selectedClass._id });
			onClose();
		} catch (error) {
			errorMessage = error instanceof Error ? error.message : 'Could not create white slips.';
		} finally {
			submitting = false;
		}
	}
</script>

<div
	role="dialog"
	aria-modal="true"
	aria-labelledby="create-white-slips-title"
	data-testid="create-white-slips.dialog"
	class="fixed inset-0 z-3000 flex items-center justify-center bg-black/60 p-4"
>
	<div
		class="bg-card text-foreground border-border flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border shadow-2xl"
	>
		<header class="border-border flex items-start justify-between gap-3 border-b px-5 py-3.5">
			<div>
				<h2 id="create-white-slips-title" class="text-base font-bold">New White Slips</h2>
				<p class="text-muted-foreground text-xs">
					Queue bilingual ESL communication slips (3 per JIS B5 sheet) for printing.
				</p>
			</div>
			<button
				type="button"
				aria-label="Close dialog"
				class="text-muted-foreground hover:text-foreground hover:bg-muted rounded-md p-1"
				onclick={onClose}
			>
				<X class="size-4" />
			</button>
		</header>

		<div class="flex flex-1 flex-col gap-4 overflow-y-auto px-5 py-4 text-sm">
			{#if errorMessage}
				<div
					role="alert"
					data-testid="create-white-slips.error"
					class="border-destructive/40 bg-destructive/10 text-destructive rounded-md border px-3 py-2 text-xs"
				>
					{errorMessage}
				</div>
			{/if}

			{#if prefillMessage}
				<div
					role="status"
					data-testid="create-white-slips.prefill-status"
					class="flex items-center justify-between gap-2 rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-100"
				>
					<span>{prefillMessage}</span>
					<button
						type="button"
						class="opacity-70 hover:opacity-100"
						aria-label="Dismiss pre-fill note"
						onclick={() => {
							prefillMessage = null;
						}}
					>
						<X class="size-3.5" />
					</button>
				</div>
			{/if}

			<!-- Class & Assignment -->
			<div class="grid gap-3 sm:grid-cols-2">
				<label class="flex flex-col gap-1 text-xs font-medium">
					<span class="text-muted-foreground">Class</span>
					{#if lockClass && selectedClass}
						<div
							class="border-input bg-muted/50 flex h-9 items-center rounded-md border px-3 text-sm font-semibold"
						>
							{selectedClass.name}
						</div>
					{:else}
						<select
							data-testid="create-white-slips.class-select"
							value={selectedClass?._id ?? ''}
							class="border-input bg-background h-9 rounded-md border px-2.5 text-sm"
							onchange={(e) => handleClassChange(e.currentTarget.value as Id<'esl_classes'>)}
						>
							{#each classes as cls (cls._id)}
								<option value={cls._id}>{cls.name}</option>
							{/each}
						</select>
					{/if}
				</label>

				<div class="flex flex-col gap-1 text-xs font-medium">
					<span class="text-muted-foreground">Dates (M/D)</span>
					<div class="grid grid-cols-3 gap-2">
						<label class="flex flex-col gap-0.5">
							<span class="text-muted-foreground text-[10px]">Assigned</span>
							<input
								type="text"
								maxlength={MAX_WHITE_SLIP_DATE_LENGTH}
								placeholder="Optional"
								data-testid="create-white-slips.assigned-date"
								bind:value={assignedDate}
								class={[
									'bg-background h-9 rounded-md border px-2 text-center text-xs tabular-nums',
									!isAssignedValid || !assignedBeforeDue
										? 'border-amber-500 ring-1 ring-amber-400/50'
										: 'border-input'
								]}
							/>
						</label>
						<label class="flex flex-col gap-0.5">
							<span class="text-muted-foreground text-[10px]">Due</span>
							<input
								type="text"
								maxlength={MAX_WHITE_SLIP_DATE_LENGTH}
								placeholder="M/D"
								data-testid="create-white-slips.due-date"
								bind:value={dueDate}
								class={[
									'bg-background h-9 rounded-md border px-2 text-center text-xs tabular-nums',
									!isDueValid || !assignedBeforeDue || !lateAfterDue
										? 'border-amber-500 ring-1 ring-amber-400/50'
										: 'border-input'
								]}
							/>
						</label>
						<label class="flex flex-col gap-0.5">
							<span class="text-muted-foreground text-[10px]">Make up</span>
							<input
								type="text"
								maxlength={MAX_WHITE_SLIP_DATE_LENGTH}
								placeholder="M/D"
								data-testid="create-white-slips.late-date"
								bind:value={lateDate}
								class={[
									'bg-background h-9 rounded-md border px-2 text-center text-xs tabular-nums',
									!isLateValid || !lateAfterDue
										? 'border-amber-500 ring-1 ring-amber-400/50'
										: 'border-input'
								]}
							/>
						</label>
					</div>
				</div>
			</div>

			{#if !assignedBeforeDue || !lateAfterDue || !isDueValid || !isLateValid}
				<p class="flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-300">
					<AlertTriangle class="size-3.5 shrink-0" />
					Dates are incomplete or out of order (Assigned &lt; Due &lt; Make up). You can still queue now
					and confirm before printing.
				</p>
			{/if}

			<!-- Assignment Type Picker -->
			<fieldset class="flex flex-col gap-2">
				<legend class="text-muted-foreground text-xs font-medium">Assignment</legend>
				<div class="flex flex-wrap gap-1.5">
					{#each availableAssignmentOptions as option (option.code)}
						{const active = $derived(assignmentCode === option.code)}
						<button
							type="button"
							data-testid={`create-white-slips.assignment.${option.code}`}
							class={[
								'inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-medium transition-colors',
								active
									? 'border-emerald-600 bg-emerald-600 text-white'
									: 'border-border bg-background hover:bg-muted'
							]}
							onclick={() => {
								assignmentCode = option.code;
							}}
						>
							{#if active}
								<Check class="size-3" />
							{/if}
							<span>{option.en}</span>
							<span class="opacity-80">({option.zh})</span>
						</button>
					{/each}
					<button
						type="button"
						data-testid="create-white-slips.assignment.custom"
						class={[
							'inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-medium transition-colors',
							assignmentCode === 'custom'
								? 'border-emerald-600 bg-emerald-600 text-white'
								: 'border-border bg-background hover:bg-muted'
						]}
						onclick={() => {
							assignmentCode = 'custom';
						}}
					>
						{#if assignmentCode === 'custom'}
							<Check class="size-3" />
						{/if}
						<span>Custom</span>
					</button>
				</div>

				{#if assignmentCode === 'custom'}
					<div class="mt-1 grid gap-2 sm:grid-cols-2">
						<input
							type="text"
							maxlength={MAX_WHITE_SLIP_LABEL_LENGTH}
							placeholder="English assignment name (e.g. Unit 5 Reading)"
							data-testid="create-white-slips.custom-en"
							bind:value={customEn}
							class="border-input bg-background h-9 rounded-md border px-2.5 text-xs"
						/>
						<input
							type="text"
							maxlength={MAX_WHITE_SLIP_LABEL_LENGTH}
							placeholder="Chinese label (e.g. 第五單元閱讀)"
							data-testid="create-white-slips.custom-zh"
							bind:value={customZh}
							class="border-input bg-background h-9 rounded-md border px-2.5 text-xs"
						/>
					</div>
				{/if}
			</fieldset>

			<!-- Quick Date Picks from Schedule & Reminders -->
			{#if reminderOptions.length > 0 || quickSlotOptions.length > 0}
				<div class="border-border bg-muted/30 flex flex-col gap-2 rounded-lg border p-3 text-xs">
					<div class="flex items-center gap-1.5 font-medium">
						<Calendar class="size-3.5 text-emerald-600 dark:text-emerald-400" />
						<span>Quick-pick from class schedule</span>
					</div>
					{#if reminderOptions.length > 0}
						<div class="flex flex-wrap items-center gap-1.5">
							<span class="text-muted-foreground">Reminders:</span>
							{#each reminderOptions as rem (`${rem.isoDate}-${rem.title}`)}
								<button
									type="button"
									data-testid={`create-white-slips.reminder.${rem.isoDate}`}
									class="border-border bg-background hover:bg-muted rounded border px-2 py-0.5 text-[11px] transition-colors"
									onclick={() => handlePickReminder(rem)}
								>
									{rem.title} ({rem.endDateMd ? `${rem.dateMd}–${rem.endDateMd}` : rem.dateMd})
								</button>
							{/each}
						</div>
					{/if}
					{#if quickSlotOptions.length > 0}
						<div class="flex flex-wrap items-center gap-1.5">
							<span class="text-muted-foreground">Set Assigned date:</span>
							{#each quickSlotOptions as slot (slot.isoDate)}
								<button
									type="button"
									class="border-border bg-background hover:bg-muted rounded border px-2 py-0.5 text-[11px] tabular-nums transition-colors"
									onclick={() => {
										assignedDate = slot.dateMd;
									}}
								>
									{slot.label}
								</button>
							{/each}
						</div>
					{/if}
				</div>
			{/if}

			<!-- Pre-fill from Gradebook -->
			{#if mergedGradeBlocks.length > 0 && availableGradeColumns.length > 0}
				<div
					class="border-border bg-muted/30 flex flex-col gap-2 rounded-lg border p-3 text-xs"
					data-testid="create-white-slips.prefill-panel"
				>
					<div class="flex flex-wrap items-center justify-between gap-2">
						<div class="flex items-center gap-1.5 font-medium">
							<Sparkles class="size-3.5 text-emerald-600 dark:text-emerald-400" />
							<span>Pre-fill from Gradebook</span>
						</div>
						<span class="text-muted-foreground text-[11px]">
							0 → not submitted · 1–59 → wasn't completed
						</span>
					</div>
					<div class="flex flex-wrap items-center gap-2">
						<select
							aria-label="Exam block"
							data-testid="create-white-slips.prefill-block"
							value={activeGradeBlock?.examAnchor ?? ''}
							class="border-input bg-background h-8 rounded border px-2 text-xs"
							onchange={(e) => {
								selectedExamAnchor = e.currentTarget.value;
							}}
						>
							{#each mergedGradeBlocks as block (block.examAnchor)}
								<option value={block.examAnchor}>{block.examAnchor}</option>
							{/each}
						</select>
						<select
							aria-label="Grade column"
							data-testid="create-white-slips.prefill-column"
							value={effectiveGradeColKey}
							class="border-input bg-background h-8 rounded border px-2 text-xs"
							onchange={(e) => {
								selectedGradeColKey = e.currentTarget.value;
							}}
						>
							{#each availableGradeColumns as col (col.key)}
								<option value={col.key}>{col.label}</option>
							{/each}
						</select>
						<label class="flex cursor-pointer items-center gap-1.5 text-[11px]">
							<input
								type="checkbox"
								data-testid="create-white-slips.include-blanks"
								class="size-3.5"
								bind:checked={includeBlanks}
							/>
							<span>Include ungraded blanks as not submitted</span>
						</label>
						<Button
							variant="outline"
							size="sm"
							data-testid="create-white-slips.prefill-btn"
							onclick={handlePrefillFromGradebook}
						>
							Pre-fill
						</Button>
					</div>
				</div>
			{/if}

			<!-- Student Selection -->
			<section class="flex flex-col gap-2">
				<div class="flex flex-wrap items-center justify-between gap-2">
					<div class="flex items-center gap-2">
						<h3 class="text-xs font-semibold">Students</h3>
						<Badge variant="secondary">{selectedStudentIds.size} selected</Badge>
					</div>
					<div class="flex items-center gap-2">
						<div class="relative">
							<Search
								class="text-muted-foreground pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2"
							/>
							<input
								type="search"
								placeholder="Filter students…"
								bind:value={studentSearch}
								class="border-input bg-background h-8 w-44 rounded-md border py-1 pr-2 pl-7 text-xs"
							/>
						</div>
					</div>
				</div>

				{#if duplicateSelectedCount > 0}
					<p
						data-testid="create-white-slips.duplicate-warning"
						class="flex items-center gap-1.5 rounded-md border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100"
					>
						<AlertTriangle class="size-3.5 shrink-0" />
						{duplicateSelectedCount} selected
						{duplicateSelectedCount === 1 ? 'student already has' : 'students already have'} a slip for
						this assignment and due date. You can still queue if intentional.
					</p>
				{/if}

				<div class="border-border max-h-60 overflow-y-auto rounded-md border">
					<table class="w-full border-collapse text-xs">
						<thead class="bg-muted/70 sticky top-0 text-left">
							<tr>
								<th class="w-9 px-2 py-1.5 text-center">
									<input
										type="checkbox"
										data-testid="create-white-slips.master-checkbox"
										aria-label="Select all visible students"
										class="size-4 cursor-pointer align-middle"
										checked={allFilteredSelected}
										indeterminate={someFilteredSelected && !allFilteredSelected}
										disabled={filteredStudents.length === 0}
										onchange={toggleAllFiltered}
									/>
								</th>
								<th class="px-2 py-1.5 font-medium">Student</th>
								<th class="px-2 py-1.5 font-medium">Homeroom</th>
								<th class="w-44 px-2 py-1.5 font-medium">Status</th>
							</tr>
						</thead>
						<tbody class="divide-border divide-y">
							{#if filteredStudents.length === 0}
								<tr>
									<td colspan="4" class="text-muted-foreground px-3 py-6 text-center">
										No matching students in this class.
									</td>
								</tr>
							{:else}
								{#each filteredStudents as student (student._id)}
									{const checked = $derived(selectedStudentIds.has(student._id))}
									{const isDup = $derived(checked && isDuplicateForStudent(student._id))}
									<tr class={checked ? 'bg-emerald-50/50 dark:bg-emerald-950/20' : ''}>
										<td class="px-2 py-1.5 text-center">
											<input
												type="checkbox"
												{checked}
												aria-label={`Select ${student.chineseName}`}
												data-testid={`create-white-slips.student.${student._id}`}
												class="size-4 cursor-pointer"
												onchange={() => toggleStudent(student._id)}
											/>
										</td>
										<td class="px-2 py-1.5">
											<button
												type="button"
												class="flex flex-wrap items-center gap-1.5 text-left"
												onclick={() => toggleStudent(student._id)}
											>
												<span class="font-medium">
													{student.chineseName}
													{#if student.englishName}
														/ {student.englishName}
													{/if}
												</span>
												<span class="text-muted-foreground tabular-nums">
													({student.schoolStudentId})
												</span>
												{#if isDup}
													<Badge
														variant="outline"
														class="border-amber-500 text-[10px] text-amber-800 dark:text-amber-200"
													>
														Duplicate
													</Badge>
												{/if}
											</button>
										</td>
										<td class="text-muted-foreground px-2 py-1.5">
											{student.homeroom ?? '—'}
										</td>
										<td class="px-2 py-1.5">
											<select
												aria-label={`Status for ${student.chineseName}`}
												data-testid={`create-white-slips.status.${student._id}`}
												value={getStatusForStudent(student._id)}
												disabled={!checked}
												class="border-input bg-background h-7 w-full rounded border px-1.5 text-xs disabled:opacity-50"
												onchange={(e) => setStatusForStudent(student._id, e.currentTarget.value)}
											>
												{#each WHITE_SLIP_STATUS_CODES as code (code)}
													<option value={code}>
														{WHITE_SLIP_STATUSES[code].en} ({WHITE_SLIP_STATUSES[code].zh})
													</option>
												{/each}
											</select>
										</td>
									</tr>
								{/each}
							{/if}
						</tbody>
					</table>
				</div>
			</section>
		</div>

		<footer class="border-border flex items-center justify-end gap-2 border-t px-5 py-3">
			<Button variant="outline" size="sm" disabled={submitting} onclick={onClose}>Cancel</Button>
			<Button
				size="sm"
				disabled={submitting || selectedStudentIds.size === 0}
				data-testid="create-white-slips.submit"
				onclick={() => void handleSubmit()}
			>
				{submitting
					? 'Queueing…'
					: `Queue ${selectedStudentIds.size} White ${selectedStudentIds.size === 1 ? 'Slip' : 'Slips'}`}
			</Button>
		</footer>
	</div>
</div>
