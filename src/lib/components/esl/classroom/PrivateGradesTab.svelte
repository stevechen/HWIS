<script lang="ts" module>
	import type { Id } from '$convex/_generated/dataModel';
	import type { EslSemesterTerm } from '$convex/shared/esl_events';

	export interface GradebookSemesterOption {
		_id: Id<'esl_semesters'>;
		year: string;
		term: EslSemesterTerm;
		startDate: string;
		derivedEnd?: string | null;
	}
</script>

<script lang="ts">
	import {
		AlertCircle,
		AlertTriangle,
		Check,
		ChevronDown,
		ChevronUp,
		Copy,
		FileText,
		Save,
		SlidersHorizontal,
		Undo2
	} from '@lucide/svelte';
	import { useConvexClient } from 'convex-svelte';
	import { SvelteMap } from 'svelte/reactivity';
	import { api } from '$convex/_generated/api';
	import {
		DEFAULT_CLASSROOM_SETTINGS,
		GRADE_COLUMNS_BY_SCHEME,
		buildCopyColumnPayload,
		compareStudentIdNumeric,
		computeBellCurveSuggestions,
		formatEslMonthDay,
		schemeForClassType,
		type DiscreteScoreOption,
		type DiscreteScoreTone,
		type GradeColumnDefinition
	} from '$convex/shared/esl_classroom';
	import { deriveHomeroom, type EslClassType } from '$convex/shared/esl_cohorts';
	import type { ScheduleEventInput } from '$convex/shared/esl_schedule_join';
	import {
		buildClassBlockSchedules,
		pickUpcomingBlockKey,
		type ClassBlockSchedule
	} from '$convex/shared/esl_seating';
	import type { EslDay } from '$convex/shared/esl_timetable';
	import type { ScheduledClassSlot } from '$convex/shared/esl_violations';
	import { extractWhiteSlipReminderOptions } from '$convex/shared/esl_white_slips';
	import CreateWhiteSlipsDialog from '$lib/components/esl/slips/CreateWhiteSlipsDialog.svelte';
	import type { WhiteSlipClassOption, WhiteSlipGradeBlock } from '$lib/components/esl/slips/types';
	import { studentDisplayName, type SeatingStudent } from '$lib/components/esl/seating/types';
	import { Badge } from '$lib/components/ui/badge';
	import { Button } from '$lib/components/ui/button';
	import { useEslQuery } from '$lib/esl/auth.svelte';
	import {
		computeColumnStats,
		computeDiscreteCounts,
		evaluateScorePreview,
		hasMathSyntax,
		parsePastedScoreColumn,
		parseScoreInput,
		resolveBlockExamAnchor,
		type MathPreviewResult
	} from '$lib/esl/gradebook-paste';
	import DiscreteScoreCell from './DiscreteScoreCell.svelte';

	interface ResolvedBlock extends ClassBlockSchedule {
		examAnchor: string;
	}

	interface BehaviorSummary {
		plus: number;
		minus: number;
		game: number;
		noBookCount: number;
		noHwCount: number;
		lateCount: number;
		absentCount: number;
		sessionCount: number;
	}

	const EMPTY_BEHAVIOR: BehaviorSummary = {
		plus: 0,
		minus: 0,
		game: 0,
		noBookCount: 0,
		noHwCount: 0,
		lateCount: 0,
		absentCount: 0,
		sessionCount: 0
	};

	const SCHEME_BADGE_LABELS: Readonly<Record<'clil' | 'comm' | 'g10', string>> = {
		clil: 'CLIL · 7 cols',
		comm: 'Comm · 4 cols',
		g10: 'G10 · 2 cols'
	};

	const DISCRETE_COUNT_TEXT_CLASSES: Readonly<Record<DiscreteScoreTone, string>> = {
		complete: 'text-emerald-700 dark:text-emerald-400',
		partial: 'font-semibold text-amber-700 dark:text-amber-400',
		missing: 'font-semibold text-rose-700 dark:text-rose-400'
	};

	interface Props {
		classId: Id<'esl_classes'>;
		className?: string;
		classType: EslClassType;
		cohortGrade: number;
		todayDate: string;
		semesters: readonly GradebookSemesterOption[];
		selectedSemester: GradebookSemesterOption | null;
		semesterEvents: readonly ScheduleEventInput[];
		meetings: readonly { day: EslDay; period: number }[];
		scheduledSlots?: readonly ScheduledClassSlot[];
		onSelectSemester: (semesterId: Id<'esl_semesters'>) => void;
		sortMode: 'name' | 'id';
		searchQuery: string;
		searchActive: boolean;
		orderedStudents: readonly SeatingStudent[];
		filteredStudents: readonly SeatingStudent[];
		labelByStudentId: ReadonlyMap<Id<'esl_students'>, string>;
		canEdit: boolean;
		registerFocusFirstCell?: (fn: (() => boolean) | null) => void;
	}

	let {
		classId,
		className = 'Class',
		classType,
		cohortGrade,
		todayDate,
		semesters,
		selectedSemester,
		semesterEvents,
		meetings,
		scheduledSlots = [],
		onSelectSemester,
		sortMode: _sortMode,
		searchQuery: _searchQuery,
		searchActive,
		orderedStudents,
		filteredStudents,
		labelByStudentId,
		canEdit,
		registerFocusFirstCell
	}: Props = $props();

	const client = useConvexClient();

	const selectedBlockKeyBySemester = new SvelteMap<string, string>();
	const draftInputs = new SvelteMap<string, string>();
	const invalidCells = new SvelteMap<string, string>();
	interface OptimisticScoreEntry {
		value: number | null;
		baseUpdatedAt: number | null;
		pending: boolean;
		seq: number;
	}

	const optimisticScores = new SvelteMap<string, OptimisticScoreEntry>();
	let optimisticSeq = 0;

	let bellCurveOpen = $state(false);
	let showWhiteSlipsDialog = $state(false);
	let whiteSlipsCreatedCount = $state<number | null>(null);
	let busy = $state(false);
	let errorMessage = $state<string | null>(null);
	let statusMessage = $state<string | null>(null);
	let pasteBlockedMessage = $state<string | null>(null);
	let copyToast = $state<string | null>(null);
	let activeCell = $state<{ studentId: string; colKey: string } | null>(null);
	let focusedCellKey = $state<string | null>(null);
	let lastFocusedColKey = $state<string | null>(null);
	let mainTableEl = $state<HTMLTableElement | null>(null);
	let lastAttitudeUndo = $state<{
		semesterId: Id<'esl_semesters'>;
		examAnchor: string;
		previousAttitude: Record<string, number | null>;
	} | null>(null);
	let lastBulkFillUndo = $state<{
		semesterId: Id<'esl_semesters'>;
		examAnchor: string;
		colKey: string;
		colLabel: string;
		previousValues: Record<string, null>;
	} | null>(null);

	let draftMean = $state<number | null>(null);
	let draftSd = $state<number | null>(null);
	let draftMin = $state<number | null>(null);
	let draftMax = $state<number | null>(null);
	let draftWeightLate = $state<number | null>(null);
	let excludeZeroActivity = $state(true);

	const blocks = $derived.by((): ResolvedBlock[] => {
		if (!selectedSemester) return [];
		const selectedEnd =
			selectedSemester.derivedEnd && selectedSemester.derivedEnd >= selectedSemester.startDate
				? selectedSemester.derivedEnd
				: todayDate >= selectedSemester.startDate
					? todayDate
					: selectedSemester.startDate;
		const scheduled = buildClassBlockSchedules({
			classId,
			classType,
			cohortGrade,
			meetings,
			events: semesterEvents,
			semesterStart: selectedSemester.startDate,
			semesterEnd: selectedEnd,
			term: selectedSemester.term
		});
		const baseBlocks: ClassBlockSchedule[] =
			scheduled.length > 0
				? scheduled
				: [
						{
							key: 'semester',
							label: 'Full Semester',
							startDate: selectedSemester.startDate,
							endDate: selectedEnd,
							meetDates: []
						}
					];
		return baseBlocks.map((block) => ({
			...block,
			examAnchor: resolveBlockExamAnchor(block, semesterEvents)
		}));
	});

	const defaultBlockKey = $derived(pickUpcomingBlockKey(blocks, todayDate));

	const selectedBlock = $derived.by((): ResolvedBlock | null => {
		if (blocks.length === 0) return null;
		const preferred = selectedSemester
			? selectedBlockKeyBySemester.get(selectedSemester._id)
			: undefined;
		return (
			blocks.find((block) => block.key === preferred) ??
			blocks.find((block) => block.key === defaultBlockKey) ??
			blocks[0] ??
			null
		);
	});

	const blockContextKey = $derived(
		selectedSemester && selectedBlock
			? `${selectedSemester._id}::${selectedBlock.examAnchor}::${selectedBlock.startDate}::${selectedBlock.endDate}`
			: ''
	);

	let lastBlockContextKey = '';
	$effect(() => {
		const nextKey = blockContextKey;
		if (nextKey !== lastBlockContextKey) {
			lastBlockContextKey = nextKey;
			draftInputs.clear();
			invalidCells.clear();
			optimisticScores.clear();
			errorMessage = null;
			statusMessage = null;
			pasteBlockedMessage = null;
			copyToast = null;
			activeCell = null;
			focusedCellKey = null;
			lastBulkFillUndo = null;
			whiteSlipsCreatedCount = null;
		}
	});

	const gradesQuery = useEslQuery(api.esl.grades.getBlockGrades, () =>
		selectedSemester && selectedBlock
			? {
					classId,
					semesterId: selectedSemester._id,
					examAnchor: selectedBlock.examAnchor,
					blockStartDate: selectedBlock.startDate,
					blockEndDate: selectedBlock.endDate
				}
			: 'skip'
	);

	const settingsQuery = useEslQuery(api.esl.classroom.getSettings, () => ({ classId }));

	const settings = $derived(settingsQuery.data ?? DEFAULT_CLASSROOM_SETTINGS);

	const curveMean = $derived(draftMean ?? settings.bellCurveMean);
	const curveSd = $derived(draftSd ?? settings.bellCurveSd);
	const curveMin = $derived(draftMin ?? settings.bellCurveMin);
	const curveMax = $derived(draftMax ?? settings.bellCurveMax);
	const weightLate = $derived(draftWeightLate ?? settings.bellCurveWeightLate);

	const scheme = $derived(gradesQuery.data?.scheme ?? schemeForClassType(classType));
	const columns: readonly GradeColumnDefinition[] = $derived(GRADE_COLUMNS_BY_SCHEME[scheme]);
	const currentUpdatedAt = $derived(gradesQuery.data?.updatedAt ?? null);

	const persistedScoresByStudent = $derived.by(() => {
		const map = new SvelteMap<string, Record<string, number>>();
		for (const row of gradesQuery.data?.rows ?? []) {
			map.set(row.studentId, row.scores);
		}
		return map;
	});

	const activeStudentsSortedById = $derived(
		[...orderedStudents].sort((a, b) =>
			compareStudentIdNumeric(a.schoolStudentId, b.schoolStudentId)
		)
	);

	const historicalStudentsSorted = $derived(
		[...(gradesQuery.data?.historicalStudents ?? [])].sort((a, b) =>
			compareStudentIdNumeric(a.schoolStudentId, b.schoolStudentId)
		)
	);

	const studentIdByKey = $derived.by(() => {
		const map = new SvelteMap<string, Id<'esl_students'>>();
		for (const student of orderedStudents) {
			map.set(student._id, student._id);
		}
		for (const student of gradesQuery.data?.historicalStudents ?? []) {
			map.set(student._id, student._id);
		}
		for (const row of gradesQuery.data?.rows ?? []) {
			map.set(row.studentId, row.studentId);
		}
		return map;
	});

	function makeCellKey(studentId: string, colKey: string): string {
		return `${studentId}::${colKey}`;
	}

	function getBehavior(studentId: string): BehaviorSummary {
		return gradesQuery.data?.blockBehaviorByStudent[studentId] ?? EMPTY_BEHAVIOR;
	}

	function getEffectiveScore(studentId: string, colKey: string): number | undefined {
		const key = makeCellKey(studentId, colKey);
		const optimistic = optimisticScores.get(key);
		if (optimistic && (optimistic.pending || optimistic.baseUpdatedAt === currentUpdatedAt)) {
			return optimistic.value === null ? undefined : optimistic.value;
		}
		return persistedScoresByStudent.get(studentId)?.[colKey];
	}

	function formatScoreValue(value: number | undefined | null): string {
		return value === undefined || value === null ? '' : String(value);
	}

	function getCellInputValue(studentId: string, colKey: string): string {
		const key = makeCellKey(studentId, colKey);
		if (draftInputs.has(key)) {
			return draftInputs.get(key) ?? '';
		}
		return formatScoreValue(getEffectiveScore(studentId, colKey));
	}

	const effectiveScoresRecord = $derived.by(() => {
		const record: Record<string, Record<string, number | undefined>> = {};
		for (const student of orderedStudents) {
			const rowScores: Record<string, number | undefined> = {};
			for (const col of columns) {
				rowScores[col.key] = getEffectiveScore(student._id, col.key);
			}
			record[student._id] = rowScores;
		}
		return record;
	});

	const liveWhiteSlipGradeBlocks = $derived.by((): WhiteSlipGradeBlock[] => {
		if (!selectedBlock) return [];
		const scoresByStudent: Record<string, Record<string, number>> = {};
		for (const [studentId, rowScores] of Object.entries(effectiveScoresRecord)) {
			const clean: Record<string, number> = {};
			for (const [colKey, val] of Object.entries(rowScores)) {
				if (val !== undefined) clean[colKey] = val;
			}
			scoresByStudent[studentId] = clean;
		}
		return [
			{
				examAnchor: selectedBlock.examAnchor,
				scheme,
				scoresByStudent
			}
		];
	});

	const whiteSlipClassOption = $derived<WhiteSlipClassOption>({
		_id: classId,
		name: className,
		type: classType,
		grade: cohortGrade,
		semesterId: selectedSemester?._id ?? null,
		teacherName: '',
		meetings,
		scheduledSlots,
		reminderOptions: extractWhiteSlipReminderOptions(semesterEvents, classType, cohortGrade),
		gradeBlocks: liveWhiteSlipGradeBlocks,
		students: orderedStudents.map((student) => ({
			_id: student._id,
			chineseName: student.chineseName,
			...(student.englishName ? { englishName: student.englishName } : {}),
			schoolStudentId: student.schoolStudentId,
			homeroom: student.chineseClass ? deriveHomeroom(cohortGrade, student.chineseClass) : null
		}))
	});

	const bellCurveSuggestions = $derived.by(() => {
		const entries = orderedStudents.map((student) => {
			const b = getBehavior(student._id);
			const rawScore = b.plus + b.game - b.minus - b.lateCount * weightLate;
			return {
				studentId: student._id,
				rawScore,
				hasActivity: b.sessionCount > 0
			};
		});
		return computeBellCurveSuggestions(entries, {
			mean: curveMean,
			sd: Math.max(0, curveSd),
			min: curveMin,
			max: curveMax,
			excludeZeroActivity
		});
	});

	const columnStatsByKey = $derived.by(() => {
		const map = new SvelteMap<string, ReturnType<typeof computeColumnStats>>();
		for (const col of columns) {
			const values = orderedStudents.map((student) => getEffectiveScore(student._id, col.key));
			map.set(col.key, computeColumnStats(values));
		}
		return map;
	});

	const discreteCountsByKey = $derived.by(() => {
		const map = new SvelteMap<string, ReturnType<typeof computeDiscreteCounts>>();
		for (const col of columns) {
			if (!col.discreteOptions) continue;
			const allowed = col.discreteOptions.map((option) => option.value);
			const values = orderedStudents.map((student) => getEffectiveScore(student._id, col.key));
			map.set(col.key, computeDiscreteCounts(values, allowed));
		}
		return map;
	});

	function getBlankCount(colKey: string): number {
		const stats = columnStatsByKey.get(colKey);
		if (!stats) return 0;
		return Math.max(0, stats.total - stats.filled);
	}

	const canUndoAttitude = $derived(
		lastAttitudeUndo !== null &&
			selectedSemester !== null &&
			selectedBlock !== null &&
			lastAttitudeUndo.semesterId === selectedSemester._id &&
			lastAttitudeUndo.examAnchor === selectedBlock.examAnchor &&
			Object.keys(lastAttitudeUndo.previousAttitude).length > 0
	);

	const canUndoBulkFill = $derived(
		lastBulkFillUndo !== null &&
			selectedSemester !== null &&
			selectedBlock !== null &&
			lastBulkFillUndo.semesterId === selectedSemester._id &&
			lastBulkFillUndo.examAnchor === selectedBlock.examAnchor &&
			Object.keys(lastBulkFillUndo.previousValues).length > 0
	);

	function toErrorMessage(error: unknown): string {
		return error instanceof Error ? error.message : 'Something went wrong. Please try again.';
	}

	function parseNumberInput(raw: string, fallback: number): number {
		const trimmed = raw.trim();
		if (trimmed === '') return fallback;
		const parsed = Number(trimmed);
		return Number.isFinite(parsed) ? parsed : fallback;
	}

	function formatSemesterLabel(semester: GradebookSemesterOption): string {
		return `${semester.year} ${semester.term === 'S1' ? 'Sem 1' : 'Sem 2'}`;
	}

	function handleSemesterChange(event: Event & { currentTarget: HTMLSelectElement }) {
		const next = semesters.find((semester) => semester._id === event.currentTarget.value);
		if (next) {
			onSelectSemester(next._id);
		}
	}

	function validateBellCurveConfig(): string | null {
		for (const [label, value] of [
			['Mean', curveMean],
			['Min', curveMin],
			['Max', curveMax]
		] as const) {
			if (!Number.isFinite(value) || value < 0 || value > 100) {
				return `${label} must be between 0 and 100.`;
			}
		}
		if (curveMin > curveMax) {
			return 'Min score cannot be greater than Max score.';
		}
		for (const [label, value] of [
			['SD', curveSd],
			['Late weight', weightLate]
		] as const) {
			if (!Number.isFinite(value) || value < 0) {
				return `${label} cannot be negative.`;
			}
		}
		return null;
	}

	function getMathInputClass(
		isMathExpanded: boolean,
		colIndex: number,
		colCount: number,
		hasError: boolean
	): string {
		const edgeAlign =
			colIndex === 0
				? 'left-0'
				: colIndex === colCount - 1
					? 'right-0'
					: 'left-1/2 -translate-x-1/2';
		const layout = isMathExpanded
			? `absolute top-0 z-20 h-8 w-36 px-2.5 shadow-md ${edgeAlign}`
			: 'h-8 w-16 px-2';
		const state = hasError
			? 'border-destructive bg-destructive/10 text-destructive focus-visible:ring-destructive'
			: 'border-input bg-background focus-visible:ring-sky-500';
		return `rounded-md border text-center font-mono text-sm tabular-nums focus-visible:ring-2 focus-visible:outline-none disabled:opacity-60 ${layout} ${state}`;
	}

	function commitCell(
		studentId: Id<'esl_students'>,
		studentLabel: string,
		colKey: string,
		colLabel: string
	): boolean {
		if (!canEdit || !selectedSemester || !selectedBlock) return true;
		const cellKey = makeCellKey(studentId, colKey);
		if (!draftInputs.has(cellKey)) return true;

		const raw = draftInputs.get(cellKey) ?? '';
		const parsed = parseScoreInput(raw);
		if (!parsed.ok) {
			invalidCells.set(cellKey, parsed.error);
			errorMessage = `${studentLabel} · ${colLabel}: ${parsed.error}`;
			return false;
		}

		invalidCells.delete(cellKey);
		const currentVal = getEffectiveScore(studentId, colKey) ?? null;
		if (parsed.value === currentVal) {
			draftInputs.delete(cellKey);
			return true;
		}

		const baseUpdatedAt = currentUpdatedAt;
		draftInputs.delete(cellKey);
		optimisticScores.set(cellKey, {
			value: parsed.value,
			baseUpdatedAt,
			pending: false,
			seq: ++optimisticSeq
		});
		errorMessage = null;
		pasteBlockedMessage = null;

		void client
			.mutation(api.esl.grades.patchGradeCells, {
				classId,
				semesterId: selectedSemester._id,
				examAnchor: selectedBlock.examAnchor,
				patches: [{ studentId, colKey, value: parsed.value }]
			})
			.catch((error: unknown) => {
				optimisticScores.delete(cellKey);
				draftInputs.set(cellKey, raw);
				errorMessage = toErrorMessage(error);
			});
		return true;
	}

	async function setDiscreteScore(
		studentId: Id<'esl_students'>,
		colKey: string,
		nextValue: number | null
	) {
		if (!canEdit || !selectedSemester || !selectedBlock) return;
		const cellKey = makeCellKey(studentId, colKey);
		const currentVal = getEffectiveScore(studentId, colKey) ?? null;
		if (nextValue === currentVal) return;

		const seq = ++optimisticSeq;
		const prevOptimistic = optimisticScores.get(cellKey);
		optimisticScores.set(cellKey, {
			value: nextValue,
			baseUpdatedAt: currentUpdatedAt,
			pending: true,
			seq
		});
		errorMessage = null;
		pasteBlockedMessage = null;

		try {
			await client.mutation(api.esl.grades.patchGradeCells, {
				classId,
				semesterId: selectedSemester._id,
				examAnchor: selectedBlock.examAnchor,
				patches: [{ studentId, colKey, value: nextValue }]
			});
			const current = optimisticScores.get(cellKey);
			if (current?.seq === seq) {
				const persistedVal = persistedScoresByStudent.get(studentId)?.[colKey] ?? null;
				if (persistedVal === nextValue) {
					optimisticScores.delete(cellKey);
				} else {
					optimisticScores.set(cellKey, {
						value: nextValue,
						baseUpdatedAt: currentUpdatedAt,
						pending: false,
						seq
					});
				}
			}
		} catch (error) {
			const current = optimisticScores.get(cellKey);
			if (current?.seq === seq) {
				if (prevOptimistic === undefined) {
					optimisticScores.delete(cellKey);
				} else {
					optimisticScores.set(cellKey, prevOptimistic);
				}
			}
			errorMessage = toErrorMessage(error);
		}
	}

	function focusGridCell(rowIndex: number, colIndex: number): boolean {
		if (!mainTableEl) return false;
		const target = mainTableEl.querySelector<HTMLElement>(
			`[data-grade-row="${rowIndex}"][data-grade-col="${colIndex}"]`
		);
		if (!target) return false;
		if (
			((target instanceof HTMLInputElement || target instanceof HTMLButtonElement) &&
				target.disabled) ||
			target.getAttribute('aria-disabled') === 'true'
		) {
			return false;
		}
		target.focus();
		if (target instanceof HTMLInputElement) {
			target.select();
		}
		return true;
	}

	function focusFirstFilteredCell(): boolean {
		if (!canEdit || filteredStudents.length === 0 || !mainTableEl) {
			return false;
		}
		const preferredIndex = lastFocusedColKey
			? columns.findIndex((col) => col.key === lastFocusedColKey)
			: -1;
		const colIndex = preferredIndex >= 0 ? preferredIndex : 0;
		return focusGridCell(0, colIndex);
	}

	$effect(() => {
		if (!registerFocusFirstCell) return;
		registerFocusFirstCell(focusFirstFilteredCell);
		return () => {
			registerFocusFirstCell(null);
		};
	});

	function handleCellKeydown(
		event: KeyboardEvent & { currentTarget: HTMLInputElement },
		student: SeatingStudent,
		colKey: string,
		colLabel: string,
		rowIndex: number,
		colIndex: number
	) {
		const cellKey = makeCellKey(student._id, colKey);
		if (event.key === 'Escape') {
			event.preventDefault();
			const wasInvalid = invalidCells.has(cellKey);
			draftInputs.delete(cellKey);
			invalidCells.delete(cellKey);
			if (wasInvalid) {
				errorMessage = null;
			}
			event.currentTarget.blur();
			return;
		}
		if (event.key === 'Enter') {
			event.preventDefault();
			const committed = commitCell(
				student._id,
				studentDisplayName(student, labelByStudentId),
				colKey,
				colLabel
			);
			if (committed && rowIndex + 1 < filteredStudents.length) {
				focusGridCell(rowIndex + 1, colIndex);
			}
			return;
		}
		if (event.key === 'ArrowDown') {
			event.preventDefault();
			commitCell(student._id, studentDisplayName(student, labelByStudentId), colKey, colLabel);
			if (rowIndex + 1 < filteredStudents.length) {
				focusGridCell(rowIndex + 1, colIndex);
			}
			return;
		}
		if (event.key === 'ArrowUp') {
			event.preventDefault();
			commitCell(student._id, studentDisplayName(student, labelByStudentId), colKey, colLabel);
			if (rowIndex - 1 >= 0) {
				focusGridCell(rowIndex - 1, colIndex);
			}
		}
	}

	function handleDiscreteCellKeydown(
		event: KeyboardEvent & { currentTarget: HTMLDivElement },
		studentId: Id<'esl_students'>,
		col: GradeColumnDefinition,
		options: readonly DiscreteScoreOption[],
		rowIndex?: number,
		colIndex?: number
	) {
		if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;

		if (event.key === 'Escape') {
			event.preventDefault();
			if (document.activeElement instanceof HTMLElement) {
				document.activeElement.blur();
			}
			return;
		}
		if (rowIndex !== undefined && colIndex !== undefined) {
			if (event.key === 'ArrowDown' || event.key === 'Enter') {
				event.preventDefault();
				if (rowIndex + 1 < filteredStudents.length) {
					focusGridCell(rowIndex + 1, colIndex);
				}
				return;
			}
			if (event.key === 'ArrowUp') {
				event.preventDefault();
				if (rowIndex - 1 >= 0) {
					focusGridCell(rowIndex - 1, colIndex);
				}
				return;
			}
		}
		if (!canEdit) return;
		if (event.key === 'Backspace' || event.key === 'Delete') {
			event.preventDefault();
			void setDiscreteScore(studentId, col.key, null);
			return;
		}
		const matched = options.find((option) => option.shortcutKey === event.key);
		if (matched) {
			event.preventDefault();
			void setDiscreteScore(studentId, col.key, matched.value);
		}
	}

	async function applyColumnPaste(text: string, rowIndex: number, col: GradeColumnDefinition) {
		if (!canEdit || !selectedSemester || !selectedBlock) return;

		errorMessage = null;
		statusMessage = null;
		lastBulkFillUndo = null;
		pasteBlockedMessage = null;

		if ((text.includes('\n') || text.includes('\r')) && searchActive) {
			pasteBlockedMessage = 'Clear the search filter before pasting a column of scores.';
			return;
		}

		const allowedValues = col.discreteOptions?.map((option) => option.value);
		const parsed = parsePastedScoreColumn(text, allowedValues);
		if (parsed.invalidLines.length > 0) {
			const detail = parsed.invalidLines
				.map((line) => `line ${line.lineIndex + 1} ("${line.raw}")`)
				.join(', ');
			const ruleText = allowedValues
				? `${col.label} scores must be one of ${allowedValues.join(', ')}.`
				: 'All scores must be valid numbers or math expressions between 0 and 100.';
			errorMessage = `Paste aborted. Invalid score(s) on ${detail}. ${ruleText}`;
			return;
		}

		const targetCount = Math.min(parsed.values.length, filteredStudents.length - rowIndex);
		if (targetCount <= 0) return;

		const patches: { studentId: Id<'esl_students'>; colKey: string; value: number | null }[] = [];
		const baseUpdatedAt = currentUpdatedAt;
		const previousOptimistic: Array<[string, OptimisticScoreEntry | undefined]> = [];
		const seqs: Array<[string, number]> = [];

		for (let offset = 0; offset < targetCount; offset++) {
			const student = filteredStudents[rowIndex + offset];
			const value = parsed.values[offset] ?? null;
			const cellKey = makeCellKey(student._id, col.key);
			const seq = ++optimisticSeq;
			patches.push({ studentId: student._id, colKey: col.key, value });
			previousOptimistic.push([cellKey, optimisticScores.get(cellKey)]);
			seqs.push([cellKey, seq]);
			draftInputs.delete(cellKey);
			invalidCells.delete(cellKey);
			optimisticScores.set(cellKey, { value, baseUpdatedAt, pending: true, seq });
		}

		busy = true;
		try {
			await client.mutation(api.esl.grades.patchGradeCells, {
				classId,
				semesterId: selectedSemester._id,
				examAnchor: selectedBlock.examAnchor,
				patches
			});
			for (const [cellKey, seq] of seqs) {
				const current = optimisticScores.get(cellKey);
				if (current?.seq === seq) {
					optimisticScores.set(cellKey, {
						value: current.value,
						baseUpdatedAt: currentUpdatedAt,
						pending: false,
						seq
					});
				}
			}
			statusMessage = `Pasted ${patches.length} score${patches.length === 1 ? '' : 's'} into ${col.label}.`;
		} catch (error) {
			for (let i = 0; i < previousOptimistic.length; i++) {
				const [cellKey, prev] = previousOptimistic[i];
				const [, seq] = seqs[i];
				if (optimisticScores.get(cellKey)?.seq !== seq) continue;
				if (prev === undefined) {
					optimisticScores.delete(cellKey);
				} else {
					optimisticScores.set(cellKey, prev);
				}
			}
			errorMessage = toErrorMessage(error);
		} finally {
			busy = false;
		}
	}

	async function handleCellPaste(
		event: ClipboardEvent & { currentTarget: HTMLInputElement },
		rowIndex: number,
		col: GradeColumnDefinition
	) {
		const text = event.clipboardData?.getData('text/plain') ?? '';
		if (!text.includes('\n') && !text.includes('\r')) return;

		event.preventDefault();
		await applyColumnPaste(text, rowIndex, col);
	}

	async function handleDiscreteCellPaste(
		event: ClipboardEvent & { currentTarget: HTMLDivElement },
		rowIndex: number,
		col: GradeColumnDefinition
	) {
		const text = event.clipboardData?.getData('text/plain') ?? '';
		if (text.length === 0) return;

		event.preventDefault();
		await applyColumnPaste(text, rowIndex, col);
	}

	async function handleBulkFillColumn(col: GradeColumnDefinition) {
		const fillValue = col.bulkFillBlankValue;
		if (
			!canEdit ||
			!selectedSemester ||
			!selectedBlock ||
			busy ||
			searchActive ||
			fillValue === undefined
		) {
			return;
		}
		const semesterId = selectedSemester._id;
		const examAnchor = selectedBlock.examAnchor;
		const baseUpdatedAt = currentUpdatedAt;

		busy = true;
		errorMessage = null;
		statusMessage = null;
		lastBulkFillUndo = null;
		whiteSlipsCreatedCount = null;
		pasteBlockedMessage = null;

		try {
			const result = await client.mutation(api.esl.grades.bulkFillGradeColumn, {
				classId,
				semesterId,
				examAnchor,
				colKey: col.key,
				value: fillValue
			});
			for (const studentId of Object.keys(result.previousValues)) {
				const cellKey = makeCellKey(studentId, col.key);
				draftInputs.delete(cellKey);
				invalidCells.delete(cellKey);
				optimisticScores.set(cellKey, {
					value: fillValue,
					baseUpdatedAt,
					pending: false,
					seq: ++optimisticSeq
				});
			}
			lastBulkFillUndo =
				result.updatedCount > 0
					? {
							semesterId,
							examAnchor,
							colKey: col.key,
							colLabel: col.label,
							previousValues: result.previousValues
						}
					: null;
			statusMessage = `Filled ${result.updatedCount} blank ${col.label} score${result.updatedCount === 1 ? '' : 's'} with ${fillValue} (${result.skippedCount} kept).`;
		} catch (error) {
			errorMessage = toErrorMessage(error);
		} finally {
			busy = false;
		}
	}

	async function handleUndoBulkFill() {
		if (!canEdit || !selectedSemester || !selectedBlock || !lastBulkFillUndo || busy) return;
		const snapshot = lastBulkFillUndo;
		const patches: { studentId: Id<'esl_students'>; colKey: string; value: number | null }[] = [];
		for (const [rawId, prevValue] of Object.entries(snapshot.previousValues)) {
			const studentId = studentIdByKey.get(rawId);
			if (studentId) {
				patches.push({ studentId, colKey: snapshot.colKey, value: prevValue });
			}
		}
		if (patches.length === 0) {
			lastBulkFillUndo = null;
			return;
		}

		busy = true;
		errorMessage = null;
		statusMessage = null;
		whiteSlipsCreatedCount = null;
		const baseUpdatedAt = currentUpdatedAt;

		try {
			await client.mutation(api.esl.grades.patchGradeCells, {
				classId,
				semesterId: selectedSemester._id,
				examAnchor: selectedBlock.examAnchor,
				patches
			});
			for (const patch of patches) {
				const cellKey = makeCellKey(patch.studentId, snapshot.colKey);
				draftInputs.delete(cellKey);
				invalidCells.delete(cellKey);
				optimisticScores.set(cellKey, {
					value: patch.value,
					baseUpdatedAt,
					pending: false,
					seq: ++optimisticSeq
				});
			}
			lastBulkFillUndo = null;
			statusMessage = `Restored ${patches.length} ${snapshot.colLabel} score${patches.length === 1 ? '' : 's'}.`;
		} catch (error) {
			errorMessage = toErrorMessage(error);
		} finally {
			busy = false;
		}
	}

	async function handleCopyColumn(colKey: string, colLabel: string) {
		const payload = buildCopyColumnPayload(activeStudentsSortedById, effectiveScoresRecord, colKey);
		try {
			await navigator.clipboard?.writeText(payload.text);
		} catch {
			// Clipboard permissions may be unavailable in restricted contexts; still confirm the payload summary.
		}
		copyToast = `Copied ${colLabel} (${payload.totalCount} active by ID: ${payload.firstId ?? '—'} → ${payload.lastId ?? '—'}, ${payload.blankCount} blank)`;
	}

	async function handleApplyBellCurve(mode: 'fill_blanks' | 'overwrite_all') {
		if (!canEdit || !selectedSemester || !selectedBlock || busy) return;
		const validationError = validateBellCurveConfig();
		if (validationError) {
			errorMessage = validationError;
			return;
		}
		const semesterId = selectedSemester._id;
		const examAnchor = selectedBlock.examAnchor;
		const scores = orderedStudents.map((student) => ({
			studentId: student._id,
			score: bellCurveSuggestions[student._id] ?? curveMean
		}));

		busy = true;
		errorMessage = null;
		statusMessage = null;
		lastBulkFillUndo = null;
		whiteSlipsCreatedCount = null;
		pasteBlockedMessage = null;
		const baseUpdatedAt = currentUpdatedAt;

		try {
			const result = await client.mutation(api.esl.grades.bulkSetAttitude, {
				classId,
				semesterId,
				examAnchor,
				mode,
				scores
			});
			for (const item of scores) {
				if (item.studentId in result.previousAttitude) {
					const cellKey = makeCellKey(item.studentId, 'attitude');
					draftInputs.delete(cellKey);
					invalidCells.delete(cellKey);
					optimisticScores.set(cellKey, {
						value: item.score,
						baseUpdatedAt,
						pending: false,
						seq: ++optimisticSeq
					});
				}
			}
			lastAttitudeUndo = {
				semesterId,
				examAnchor,
				previousAttitude: result.previousAttitude
			};
			statusMessage =
				mode === 'fill_blanks'
					? `Filled ${result.updatedCount} blank attitude score${result.updatedCount === 1 ? '' : 's'} (${result.skippedCount} kept).`
					: `Updated ${result.updatedCount} attitude score${result.updatedCount === 1 ? '' : 's'}.`;
		} catch (error) {
			errorMessage = toErrorMessage(error);
		} finally {
			busy = false;
		}
	}

	async function handleUndoBellCurve() {
		if (!canEdit || !selectedSemester || !selectedBlock || !lastAttitudeUndo || busy) return;
		const snapshot = lastAttitudeUndo;
		const patches: { studentId: Id<'esl_students'>; colKey: string; value: number | null }[] = [];
		for (const [rawId, prevValue] of Object.entries(snapshot.previousAttitude)) {
			const studentId = studentIdByKey.get(rawId);
			if (studentId) {
				patches.push({ studentId, colKey: 'attitude', value: prevValue });
			}
		}
		if (patches.length === 0) {
			lastAttitudeUndo = null;
			return;
		}

		busy = true;
		errorMessage = null;
		statusMessage = null;
		lastBulkFillUndo = null;
		whiteSlipsCreatedCount = null;
		const baseUpdatedAt = currentUpdatedAt;

		try {
			await client.mutation(api.esl.grades.patchGradeCells, {
				classId,
				semesterId: selectedSemester._id,
				examAnchor: selectedBlock.examAnchor,
				patches
			});
			for (const patch of patches) {
				const cellKey = makeCellKey(patch.studentId, 'attitude');
				draftInputs.delete(cellKey);
				invalidCells.delete(cellKey);
				optimisticScores.set(cellKey, {
					value: patch.value,
					baseUpdatedAt,
					pending: false,
					seq: ++optimisticSeq
				});
			}
			lastAttitudeUndo = null;
			statusMessage = `Restored ${patches.length} attitude score${patches.length === 1 ? '' : 's'}.`;
		} catch (error) {
			errorMessage = toErrorMessage(error);
		} finally {
			busy = false;
		}
	}

	async function handleSaveCurveDefaults() {
		if (!canEdit || !selectedSemester || !selectedBlock || busy) return;
		const validationError = validateBellCurveConfig();
		if (validationError) {
			errorMessage = validationError;
			return;
		}

		busy = true;
		errorMessage = null;
		statusMessage = null;
		lastBulkFillUndo = null;
		whiteSlipsCreatedCount = null;

		try {
			await client.mutation(api.esl.classroom.saveSettings, {
				classId,
				thresholdM: settings.thresholdM,
				thresholdW: settings.thresholdW,
				demeritPointCap: settings.demeritPointCap,
				showDisruptorsOnProjector: settings.showDisruptorsOnProjector,
				showMissBadgesOnProjector: settings.showMissBadgesOnProjector,
				bellCurveMean: curveMean,
				bellCurveSd: curveSd,
				bellCurveMin: curveMin,
				bellCurveMax: curveMax,
				bellCurveWeightM: 0,
				bellCurveWeightW: 0,
				bellCurveWeightLate: weightLate
			});
			draftMean = null;
			draftSd = null;
			draftMin = null;
			draftMax = null;
			draftWeightLate = null;
			statusMessage = 'Saved bell-curve defaults for this class.';
		} catch (error) {
			errorMessage = toErrorMessage(error);
		} finally {
			busy = false;
		}
	}
</script>

{#snippet mathPreviewPill(preview: NonNullable<MathPreviewResult>)}
	<span
		data-testid="grades.math-preview"
		aria-live="polite"
		class={`grade-math-preview pointer-events-none rounded-md px-2 py-0.5 font-mono text-xs font-semibold whitespace-nowrap tabular-nums [box-shadow:0_4px_12px_#0000001f] ${
			preview.kind === 'valid'
				? 'bg-popover text-popover-foreground [border:1px_solid_var(--border)]'
				: 'bg-rose-50 text-rose-700 [border:1px_solid_#fda4af] dark:bg-rose-950 dark:text-rose-200 dark:[border:1px_solid_#9f1239]'
		}`}
	>
		{#if preview.kind === 'valid'}
			= {preview.value}
		{:else if preview.kind === 'out_of_range'}
			= {preview.value} · 0–100
		{:else}
			Can't ÷ 0
		{/if}
	</span>
{/snippet}

<div class="flex flex-col gap-4" data-testid="grades.root">
	{#if !selectedSemester}
		<div
			data-testid="grades.empty-semester"
			class="border-border bg-card text-muted-foreground rounded-lg border border-dashed p-10 text-center text-sm"
		>
			No semester is available yet for this class, so the private gradebook cannot be loaded.
		</div>
	{:else}
		<div class="flex flex-wrap items-center justify-between gap-3">
			<div class="flex flex-wrap items-center gap-2.5">
				{#if semesters.length > 0}
					<select
						aria-label="Gradebook semester"
						data-testid="grades.semester-select"
						value={selectedSemester._id}
						class="border-input bg-background focus-visible:ring-ring h-9 rounded-md border px-3 text-sm font-medium focus-visible:ring-2 focus-visible:outline-none"
						onchange={handleSemesterChange}
					>
						{#each semesters as semester (semester._id)}
							<option value={semester._id}>{formatSemesterLabel(semester)}</option>
						{/each}
					</select>
				{/if}

				<div
					role="tablist"
					aria-label="Exam blocks"
					class="bg-muted inline-flex flex-wrap items-center gap-1 rounded-lg p-1"
				>
					{#each blocks as block (block.key)}
						{const isSelected = $derived(selectedBlock?.key === block.key)}
						<button
							type="button"
							role="tab"
							aria-selected={isSelected}
							data-testid={`grades.block.${block.key}`}
							class={`flex flex-col items-start rounded-md px-3 py-1.5 text-left transition-colors ${
								isSelected
									? 'bg-background text-foreground shadow-xs'
									: 'text-muted-foreground hover:text-foreground'
							}`}
							onclick={() => {
								if (selectedSemester) {
									selectedBlockKeyBySemester.set(selectedSemester._id, block.key);
								}
							}}
						>
							<span class="text-xs leading-tight font-semibold">{block.label}</span>
							<span class="text-[11px] leading-tight opacity-75">
								{formatEslMonthDay(block.startDate)} – {formatEslMonthDay(block.endDate)}
							</span>
						</button>
					{/each}
				</div>
			</div>

			<div class="flex flex-wrap items-center gap-2">
				<Badge variant="secondary" data-testid="grades.scheme-badge">
					{SCHEME_BADGE_LABELS[scheme]}
				</Badge>

				{#if canEdit && selectedSemester && selectedBlock}
					<Button
						variant="outline"
						size="sm"
						data-testid="grades.white-slips-btn"
						onclick={() => {
							showWhiteSlipsDialog = true;
						}}
					>
						<FileText class="size-3.5" />
						White Slips
					</Button>
				{/if}

				<Button
					variant={bellCurveOpen ? 'default' : 'outline'}
					size="sm"
					aria-expanded={bellCurveOpen}
					data-testid="grades.bell-curve-toggle"
					onclick={() => {
						bellCurveOpen = !bellCurveOpen;
					}}
				>
					<SlidersHorizontal class="size-3.5" />
					Attitude Bell Curve
					{#if bellCurveOpen}
						<ChevronUp class="size-3.5" />
					{:else}
						<ChevronDown class="size-3.5" />
					{/if}
				</Button>
			</div>
		</div>

		{#if errorMessage}
			<div
				role="alert"
				data-testid="grades.error"
				class="border-destructive/40 bg-destructive/10 text-destructive flex items-start justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-sm"
			>
				<div class="flex items-start gap-2">
					<AlertCircle class="mt-0.5 size-4 shrink-0" />
					<span>{errorMessage}</span>
				</div>
				<button
					type="button"
					class="text-xs font-medium underline underline-offset-2"
					onclick={() => {
						errorMessage = null;
					}}
				>
					Dismiss
				</button>
			</div>
		{/if}

		{#if pasteBlockedMessage}
			<div
				role="alert"
				data-testid="grades.paste-blocked"
				class="flex items-start justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-950 dark:border-amber-800/80 dark:bg-amber-950/40 dark:text-amber-100"
			>
				<div class="flex items-start gap-2">
					<AlertTriangle class="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />
					<span>{pasteBlockedMessage}</span>
				</div>
				<button
					type="button"
					class="text-xs font-medium underline underline-offset-2"
					onclick={() => {
						pasteBlockedMessage = null;
					}}
				>
					Dismiss
				</button>
			</div>
		{/if}

		{#if copyToast}
			<div
				role="status"
				data-testid="grades.copy-toast"
				class="flex items-center justify-between gap-3 rounded-lg border border-sky-300 bg-sky-50 px-3.5 py-2 text-sm text-sky-950 dark:border-sky-800/80 dark:bg-sky-950/40 dark:text-sky-100"
			>
				<div class="flex items-center gap-2">
					<Check class="size-4 shrink-0 text-sky-600 dark:text-sky-400" />
					<span>{copyToast}</span>
				</div>
				<button
					type="button"
					class="text-xs font-medium underline underline-offset-2"
					onclick={() => {
						copyToast = null;
					}}
				>
					Dismiss
				</button>
			</div>
		{/if}

		{#if statusMessage}
			<div
				role="status"
				data-testid="grades.status"
				class="flex items-center justify-between gap-3 rounded-lg border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-sm text-emerald-950 dark:border-emerald-800/80 dark:bg-emerald-950/40 dark:text-emerald-100"
			>
				<div class="flex items-center gap-2">
					<Check class="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
					<span>{statusMessage}</span>
				</div>
				<div class="flex items-center gap-3">
					{#if whiteSlipsCreatedCount !== null}
						<a
							href="/esl/slips?tab=white"
							data-testid="grades.white-slips-link"
							class="text-xs font-semibold text-emerald-800 underline underline-offset-2 dark:text-emerald-200"
						>
							Open Print Slips
						</a>
					{/if}
					{#if canUndoBulkFill}
						<Button
							size="sm"
							variant="secondary"
							data-testid="grades.bulk-fill.undo"
							disabled={!canEdit || busy}
							onclick={() => {
								void handleUndoBulkFill();
							}}
						>
							<Undo2 class="size-3.5" />
							Undo
						</Button>
					{/if}
					<button
						type="button"
						class="text-xs font-medium underline underline-offset-2"
						onclick={() => {
							statusMessage = null;
							lastBulkFillUndo = null;
							whiteSlipsCreatedCount = null;
						}}
					>
						Dismiss
					</button>
				</div>
			</div>
		{/if}

		{#if bellCurveOpen}
			<section
				data-testid="grades.bell-curve-panel"
				class="border-border bg-card flex flex-col gap-4 rounded-lg border p-4"
			>
				<div class="flex flex-wrap items-start justify-between gap-3">
					<div>
						<h3 class="text-sm font-semibold">Attitude Bell Curve Helper</h3>
						<p class="text-muted-foreground text-xs">
							Live suggestions appear beside each student's Attitude cell. Raw score = (+ plus game)
							− minus − (M × wM) − (W × wW) − (Late × wL).
						</p>
					</div>
					<label class="flex items-center gap-2 text-xs font-medium">
						<input
							type="checkbox"
							bind:checked={excludeZeroActivity}
							class="size-4 rounded border accent-emerald-600"
						/>
						<span>Exclude zero-activity students</span>
					</label>
				</div>

				<div class="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
					<label class="flex flex-col gap-1 text-xs font-medium">
						<span class="text-muted-foreground">Mean</span>
						<input
							type="number"
							min="0"
							max="100"
							step="1"
							value={curveMean}
							disabled={!canEdit || busy}
							class="border-input bg-background h-8 w-full rounded-md border px-2 text-sm tabular-nums disabled:opacity-60"
							oninput={(event) => {
								draftMean = parseNumberInput(event.currentTarget.value, settings.bellCurveMean);
							}}
						/>
					</label>
					<label class="flex flex-col gap-1 text-xs font-medium">
						<span class="text-muted-foreground">SD</span>
						<input
							type="number"
							min="0"
							step="0.5"
							value={curveSd}
							disabled={!canEdit || busy}
							class="border-input bg-background h-8 w-full rounded-md border px-2 text-sm tabular-nums disabled:opacity-60"
							oninput={(event) => {
								draftSd = parseNumberInput(event.currentTarget.value, settings.bellCurveSd);
							}}
						/>
					</label>
					<label class="flex flex-col gap-1 text-xs font-medium">
						<span class="text-muted-foreground">Min</span>
						<input
							type="number"
							min="0"
							max="100"
							step="1"
							value={curveMin}
							disabled={!canEdit || busy}
							class="border-input bg-background h-8 w-full rounded-md border px-2 text-sm tabular-nums disabled:opacity-60"
							oninput={(event) => {
								draftMin = parseNumberInput(event.currentTarget.value, settings.bellCurveMin);
							}}
						/>
					</label>
					<label class="flex flex-col gap-1 text-xs font-medium">
						<span class="text-muted-foreground">Max</span>
						<input
							type="number"
							min="0"
							max="100"
							step="1"
							value={curveMax}
							disabled={!canEdit || busy}
							class="border-input bg-background h-8 w-full rounded-md border px-2 text-sm tabular-nums disabled:opacity-60"
							oninput={(event) => {
								draftMax = parseNumberInput(event.currentTarget.value, settings.bellCurveMax);
							}}
						/>
					</label>
					<label class="flex flex-col gap-1 text-xs font-medium">
						<span class="text-muted-foreground">Late</span>
						<input
							type="number"
							min="0"
							step="0.5"
							value={weightLate}
							disabled={!canEdit || busy}
							class="border-input bg-background h-8 w-full rounded-md border px-2 text-sm tabular-nums disabled:opacity-60"
							oninput={(event) => {
								draftWeightLate = parseNumberInput(
									event.currentTarget.value,
									settings.bellCurveWeightLate
								);
							}}
						/>
					</label>
				</div>

				<div class="flex flex-wrap items-center gap-2">
					<Button
						size="sm"
						data-testid="grades.bell-curve.fill-blanks"
						disabled={!canEdit || !selectedSemester || !selectedBlock || busy}
						onclick={() => {
							void handleApplyBellCurve('fill_blanks');
						}}
					>
						Fill blanks
					</Button>
					<Button
						size="sm"
						variant="outline"
						data-testid="grades.bell-curve.overwrite-all"
						disabled={!canEdit || !selectedSemester || !selectedBlock || busy}
						onclick={() => {
							void handleApplyBellCurve('overwrite_all');
						}}
					>
						Overwrite all
					</Button>
					{#if canUndoAttitude}
						<Button
							size="sm"
							variant="secondary"
							data-testid="grades.bell-curve.undo"
							disabled={!canEdit || !selectedSemester || !selectedBlock || busy}
							onclick={() => {
								void handleUndoBellCurve();
							}}
						>
							<Undo2 class="size-3.5" />
							Undo last fill
						</Button>
					{/if}
					<Button
						size="sm"
						variant="ghost"
						data-testid="grades.bell-curve.save-defaults"
						disabled={!canEdit || !selectedSemester || !selectedBlock || busy}
						onclick={() => {
							void handleSaveCurveDefaults();
						}}
					>
						<Save class="size-3.5" />
						Save curve defaults
					</Button>
				</div>
			</section>
		{/if}

		<div
			data-testid="grades.legend"
			class="text-muted-foreground flex flex-wrap items-center justify-between gap-2 text-xs"
		>
			<span>
				Behavior codes: <strong>M</strong> = No book · <strong>W</strong> = No homework ·
				<strong>L</strong> = Late · <strong>G</strong> = Game bonus
			</span>
			<span>
				Copy (ID↑) exports all active students sorted ascending by Student ID for school gradebook
				paste.
			</span>
		</div>

		<div class="border-border bg-card overflow-x-auto rounded-lg border">
			{#if gradesQuery.isLoading && !gradesQuery.data}
				<p class="text-muted-foreground p-6 text-sm">Loading gradebook…</p>
			{:else if filteredStudents.length === 0}
				<p class="text-muted-foreground p-6 text-sm">
					{searchActive ? 'No students match your search.' : 'No active students in this class.'}
				</p>
			{:else}
				<table
					bind:this={mainTableEl}
					data-testid="grades.table"
					class="w-full min-w-[760px] border-collapse text-sm"
				>
					<thead>
						<tr class="border-border bg-muted/50 text-muted-foreground border-b text-left text-xs">
							<th class="bg-muted/50 sticky left-0 z-10 min-w-48 px-3 py-2.5 font-medium">
								Student
							</th>
							<th class="min-w-32 px-3 py-2.5 font-medium">Block Behavior</th>
							{#each columns as col (col.key)}
								{const isActiveCol = $derived(activeCell?.colKey === col.key)}
								{const blankCount = $derived(getBlankCount(col.key))}
								<th
									class={`${
										col.bulkFillBlankValue !== undefined || col.discreteOptions
											? 'min-w-36'
											: 'min-w-28'
									} px-2 py-2 text-center font-medium transition-colors ${
										isActiveCol
											? 'bg-sky-100/80 text-sky-950 dark:bg-sky-950/60 dark:text-sky-100'
											: ''
									}`}
								>
									<div class="flex flex-col items-center gap-1">
										<span class="leading-tight font-semibold">{col.label}</span>
										<button
											type="button"
											data-testid={`grades.copy-col.${col.key}`}
											aria-label={`Copy ${col.label} sorted by ID`}
											title={`Copy ${col.label} for all active students sorted ascending by Student ID`}
											class="text-muted-foreground hover:border-border hover:bg-muted hover:text-foreground inline-flex items-center gap-1 rounded border border-transparent px-1.5 py-0.5 text-[10px] font-medium whitespace-nowrap transition-colors"
											onclick={() => {
												void handleCopyColumn(col.key, col.label);
											}}
										>
											<Copy class="size-2.5" />
											Copy (ID↑)
										</button>
										{#if col.bulkFillBlankValue !== undefined}
											<button
												type="button"
												data-testid={`grades.fill-blanks.${col.key}`}
												disabled={!canEdit || busy || searchActive || blankCount === 0}
												title={!canEdit
													? 'Read-only class — scores cannot be edited'
													: busy
														? 'Saving changes…'
														: searchActive
															? 'Clear the search filter before filling blanks'
															: blankCount === 0
																? 'All active students already have a score'
																: `Fill all blank active students with ${col.bulkFillBlankValue}`}
												class="inline-flex items-center gap-1 rounded border border-emerald-300 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold whitespace-nowrap text-emerald-900 transition-colors hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-200 dark:hover:bg-emerald-900/60"
												onclick={() => {
													void handleBulkFillColumn(col);
												}}
											>
												Fill {col.bulkFillBlankValue} ({blankCount})
											</button>
										{/if}
									</div>
								</th>
							{/each}
						</tr>
					</thead>
					<tbody class="divide-border divide-y">
						{#each filteredStudents as student, rowIndex (student._id)}
							{const b = $derived(getBehavior(student._id))}
							{const isActiveRow = $derived(activeCell?.studentId === student._id)}
							{const displayName = $derived(studentDisplayName(student, labelByStudentId))}
							<tr
								class={`transition-colors ${
									isActiveRow ? 'bg-sky-50/70 dark:bg-sky-950/30' : 'hover:bg-muted/30'
								}`}
							>
								<td
									class={`sticky left-0 z-10 px-3 py-2 ${
										isActiveRow ? 'bg-sky-50/95 dark:bg-sky-950/60' : 'bg-card'
									}`}
								>
									<div class="flex items-baseline gap-2">
										<span class="text-muted-foreground font-mono text-xs tabular-nums">
											{student.schoolStudentId}
										</span>
										<span class="font-medium">{displayName}</span>
									</div>
									<div class="text-muted-foreground text-xs">
										{#if student.englishName}{student.englishName} ·
										{/if}{student.chineseName}
									</div>
								</td>
								<td class="text-muted-foreground px-3 py-2 font-mono text-[11px] tabular-nums">
									<div class="flex flex-wrap items-center gap-x-2 gap-y-0.5">
										<span
											class="text-emerald-700 dark:text-emerald-400"
											title="Positive points in this block">+{b.plus}</span
										>
										<span>/</span>
										<span
											class="text-rose-700 dark:text-rose-400"
											title="Negative points in this block">−{b.minus}</span
										>
										{#if b.game > 0}
											<span
												class="text-sky-700 dark:text-sky-400"
												title="Game bonus points in this block">G+{b.game}</span
											>
										{/if}
									</div>
									<div class="opacity-80">
										<span title="No book">M{b.noBookCount}</span>
										<span title="No homework">W{b.noHwCount}</span>
										<span title="Late">L{b.lateCount}</span>
									</div>
								</td>
								{#each columns as col, colIndex (col.key)}
									{const cellKey = $derived(makeCellKey(student._id, col.key))}
									{const isActiveCell = $derived(isActiveRow && activeCell?.colKey === col.key)}
									{const isActiveCol = $derived(activeCell?.colKey === col.key)}
									{const cellError = $derived(invalidCells.get(cellKey))}
									{const suggested = $derived(
										col.key === 'attitude' ? bellCurveSuggestions[student._id] : undefined
									)}
									<td
										class={`px-2 py-1.5 transition-colors ${
											isActiveCell
												? 'ring-2 ring-sky-500 ring-inset'
												: isActiveCol
													? 'bg-sky-50/40 dark:bg-sky-950/20'
													: ''
										}`}
									>
										{#if col.discreteOptions}
											{const discreteOptions = $derived(col.discreteOptions)}
											<DiscreteScoreCell
												studentId={student._id}
												studentDisplayName={displayName}
												colKey={col.key}
												colLabel={col.label}
												options={discreteOptions}
												value={getEffectiveScore(student._id, col.key)}
												{canEdit}
												{rowIndex}
												{colIndex}
												onSelect={(nextValue) => {
													void setDiscreteScore(student._id, col.key, nextValue);
												}}
												onFocusCell={() => {
													activeCell = { studentId: student._id, colKey: col.key };
													lastFocusedColKey = col.key;
												}}
												onKeydown={(event) => {
													handleDiscreteCellKeydown(
														event,
														student._id,
														col,
														discreteOptions,
														rowIndex,
														colIndex
													);
												}}
												onPaste={(event) => {
													void handleDiscreteCellPaste(event, rowIndex, col);
												}}
											/>
										{:else}
											{const cellValue = $derived(getCellInputValue(student._id, col.key))}
											{const isMathExpanded = $derived(
												focusedCellKey === cellKey && hasMathSyntax(cellValue)
											)}
											{const mathPreview = $derived(
												isMathExpanded ? evaluateScorePreview(cellValue) : null
											)}
											<div class="flex items-center justify-center gap-1">
												<div class="relative h-8 w-16 shrink-0">
													<input
														type="text"
														inputmode="text"
														data-grade-math-input="true"
														data-testid={`grades.cell.${student._id}.${col.key}`}
														data-grade-row={rowIndex}
														data-grade-col={colIndex}
														aria-label={`${displayName} ${col.label}`}
														aria-invalid={cellError !== undefined}
														title={cellError}
														value={cellValue}
														disabled={!canEdit}
														style={isMathExpanded
															? 'anchor-name: --esl-grade-math-active;'
															: undefined}
														class={getMathInputClass(
															isMathExpanded,
															colIndex,
															columns.length,
															cellError !== undefined
														)}
														onfocus={() => {
															activeCell = { studentId: student._id, colKey: col.key };
															lastFocusedColKey = col.key;
															focusedCellKey = cellKey;
														}}
														oninput={(event) => {
															draftInputs.set(cellKey, event.currentTarget.value);
															invalidCells.delete(cellKey);
														}}
														onblur={() => {
															if (focusedCellKey === cellKey) focusedCellKey = null;
															commitCell(student._id, displayName, col.key, col.label);
														}}
														onkeydown={(event) => {
															handleCellKeydown(
																event,
																student,
																col.key,
																col.label,
																rowIndex,
																colIndex
															);
														}}
														onpaste={(event) => {
															void handleCellPaste(event, rowIndex, col);
														}}
													/>
													{#if mathPreview !== null}
														{@render mathPreviewPill(mathPreview)}
													{/if}
												</div>
												{#if bellCurveOpen && col.key === 'attitude' && suggested !== undefined}
													<span
														class="rounded bg-emerald-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-900 tabular-nums dark:bg-emerald-950/80 dark:text-emerald-200"
													>
														→ {suggested}
													</span>
												{/if}
											</div>
										{/if}
									</td>
								{/each}
							</tr>
						{/each}
					</tbody>
					<tfoot>
						<tr class="border-border bg-muted/40 text-muted-foreground border-t text-xs">
							<td class="bg-muted/40 sticky left-0 z-10 px-3 py-2 font-semibold">
								Active Class Summary
							</td>
							<td class="px-3 py-2 tabular-nums">{orderedStudents.length} active</td>
							{#each columns as col (col.key)}
								{const stats = $derived(columnStatsByKey.get(col.key))}
								<td class="px-2 py-2 text-center font-mono text-[11px] tabular-nums">
									<div>{stats ? `${stats.filled}/${stats.total}` : '0/0'}</div>
									{#if col.discreteOptions}
										{const counts = $derived(discreteCountsByKey.get(col.key))}
										{const tooltipText = $derived(
											col.discreteOptions
												.map((opt) => `${opt.label}: ${counts?.counts[opt.value] ?? 0}`)
												.concat(
													counts && counts.otherCount > 0 ? [`Other: ${counts.otherCount}`] : []
												)
												.join(' · ')
										)}
										<div
											data-testid={`grades.footer-breakdown.${col.key}`}
											title={tooltipText}
											class="flex items-center justify-center gap-1"
										>
											{#each col.discreteOptions as opt, idx (opt.value)}
												{#if idx > 0}
													<span class="opacity-50">·</span>
												{/if}
												<span class={DISCRETE_COUNT_TEXT_CLASSES[opt.tone]}>
													{counts?.counts[opt.value] ?? 0}
												</span>
											{/each}
										</div>
									{/if}
									<div class="opacity-80">
										Avg {stats?.average !== null && stats?.average !== undefined
											? stats.average
											: '—'}
									</div>
								</td>
							{/each}
						</tr>
					</tfoot>
				</table>
			{/if}
		</div>

		{#if historicalStudentsSorted.length > 0}
			<section
				data-testid="grades.historical-section"
				class="border-border bg-card flex flex-col gap-3 rounded-lg border p-4"
			>
				<div class="flex flex-wrap items-center gap-2">
					<h3 class="text-sm font-semibold">Transferred / Former Students (this block)</h3>
					<Badge
						variant="outline"
						class="border-amber-400 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-200"
					>
						Transferred
					</Badge>
					<span class="text-muted-foreground text-xs">
						Retained for record keeping; excluded from Copy (ID↑) active-class export.
					</span>
				</div>

				<div class="border-border overflow-x-auto rounded-md border">
					<table class="w-full min-w-[700px] border-collapse text-sm">
						<thead>
							<tr
								class="border-border bg-muted/40 text-muted-foreground border-b text-left text-xs"
							>
								<th class="min-w-48 px-3 py-2 font-medium">Student</th>
								<th class="min-w-32 px-3 py-2 font-medium">Block Behavior</th>
								{#each columns as col (col.key)}
									<th class="min-w-24 px-2 py-2 text-center font-medium">{col.shortLabel}</th>
								{/each}
							</tr>
						</thead>
						<tbody class="divide-border divide-y">
							{#each historicalStudentsSorted as student (student._id)}
								{const b = $derived(getBehavior(student._id))}
								{const displayName = $derived(studentDisplayName(student, labelByStudentId))}
								<tr class="bg-muted/15 hover:bg-muted/30 transition-colors">
									<td class="px-3 py-2">
										<div class="flex items-baseline gap-2">
											<span class="text-muted-foreground font-mono text-xs tabular-nums">
												{student.schoolStudentId}
											</span>
											<span class="font-medium">{displayName}</span>
										</div>
										<div class="text-muted-foreground text-xs">
											{#if student.englishName}{student.englishName} ·
											{/if}{student.chineseName}
										</div>
									</td>
									<td class="text-muted-foreground px-3 py-2 font-mono text-[11px] tabular-nums">
										<div class="flex flex-wrap items-center gap-x-2 gap-y-0.5">
											<span
												class="text-emerald-700 dark:text-emerald-400"
												title="Positive points in this block">+{b.plus}</span
											>
											<span>/</span>
											<span
												class="text-rose-700 dark:text-rose-400"
												title="Negative points in this block">−{b.minus}</span
											>
											{#if b.game > 0}
												<span
													class="text-sky-700 dark:text-sky-400"
													title="Game bonus points in this block">G+{b.game}</span
												>
											{/if}
										</div>
										<div class="opacity-80">
											<span title="No book">M{b.noBookCount}</span>
											<span title="No homework">W{b.noHwCount}</span>
											<span title="Late">L{b.lateCount}</span>
										</div>
									</td>
									{#each columns as col, colIndex (col.key)}
										{const cellKey = $derived(makeCellKey(student._id, col.key))}
										{const cellError = $derived(invalidCells.get(cellKey))}
										<td class="px-2 py-1.5 text-center">
											{#if col.discreteOptions}
												{const discreteOptions = $derived(col.discreteOptions)}
												<DiscreteScoreCell
													studentId={student._id}
													studentDisplayName={displayName}
													colKey={col.key}
													colLabel={col.label}
													options={discreteOptions}
													value={getEffectiveScore(student._id, col.key)}
													{canEdit}
													onSelect={(nextValue) => {
														void setDiscreteScore(student._id, col.key, nextValue);
													}}
													onKeydown={(event) => {
														handleDiscreteCellKeydown(event, student._id, col, discreteOptions);
													}}
												/>
											{:else}
												{const cellValue = $derived(getCellInputValue(student._id, col.key))}
												{const isMathExpanded = $derived(
													focusedCellKey === cellKey && hasMathSyntax(cellValue)
												)}
												{const mathPreview = $derived(
													isMathExpanded ? evaluateScorePreview(cellValue) : null
												)}
												<div class="inline-flex items-center justify-center">
													<div class="relative h-8 w-16 shrink-0">
														<input
															type="text"
															inputmode="text"
															data-grade-math-input="true"
															data-testid={`grades.cell.${student._id}.${col.key}`}
															aria-label={`${displayName} ${col.label}`}
															aria-invalid={cellError !== undefined}
															title={cellError}
															value={cellValue}
															disabled={!canEdit}
															style={isMathExpanded
																? 'anchor-name: --esl-grade-math-active;'
																: undefined}
															class={getMathInputClass(
																isMathExpanded,
																colIndex,
																columns.length,
																cellError !== undefined
															)}
															onfocus={() => {
																focusedCellKey = cellKey;
															}}
															oninput={(event) => {
																draftInputs.set(cellKey, event.currentTarget.value);
																invalidCells.delete(cellKey);
															}}
															onblur={() => {
																if (focusedCellKey === cellKey) focusedCellKey = null;
																commitCell(student._id, displayName, col.key, col.label);
															}}
															onkeydown={(event) => {
																if (event.key === 'Escape') {
																	event.preventDefault();
																	const wasInvalid = invalidCells.has(cellKey);
																	draftInputs.delete(cellKey);
																	invalidCells.delete(cellKey);
																	if (wasInvalid) {
																		errorMessage = null;
																	}
																	event.currentTarget.blur();
																} else if (event.key === 'Enter') {
																	event.preventDefault();
																	commitCell(student._id, displayName, col.key, col.label);
																}
															}}
														/>
														{#if mathPreview !== null}
															{@render mathPreviewPill(mathPreview)}
														{/if}
													</div>
												</div>
											{/if}
										</td>
									{/each}
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			</section>
		{/if}
	{/if}
</div>

{#if showWhiteSlipsDialog && selectedSemester && selectedBlock}
	<CreateWhiteSlipsDialog
		classes={[whiteSlipClassOption]}
		initialClassId={classId}
		lockClass={true}
		{todayDate}
		initialGradeBlockAnchor={selectedBlock.examAnchor}
		liveGradeBlocks={liveWhiteSlipGradeBlocks}
		onClose={() => {
			showWhiteSlipsDialog = false;
		}}
		onCreated={({ createdCount }) => {
			whiteSlipsCreatedCount = createdCount;
			statusMessage = `Queued ${createdCount} white ${createdCount === 1 ? 'slip' : 'slips'} for printing.`;
		}}
	/>
{/if}

<style>
	.grade-math-preview {
		position: absolute;
		top: calc(100% + 0.25rem);
		left: 50%;
		transform: translateX(-50%);
		z-index: 1100;
	}
	@supports (anchor-name: --a) {
		.grade-math-preview {
			position: fixed;
			position-anchor: --esl-grade-math-active;
			top: anchor(bottom);
			left: anchor(center);
			transform: translateX(-50%);
			margin-top: 0.25rem;
			position-try-fallbacks: --esl-grade-preview-above;
		}
	}
	@position-try --esl-grade-preview-above {
		top: auto;
		bottom: anchor(top);
		margin-top: 0;
		margin-bottom: 0.25rem;
	}
</style>
