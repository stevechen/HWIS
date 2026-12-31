<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { useConvexClient } from 'convex-svelte';
	import {
		AlertTriangle,
		ArrowLeft,
		CalendarDays,
		Check,
		ChevronDown,
		Copy,
		FileText,
		History,
		Image as ImageIcon,
		LayoutGrid,
		Lock,
		Monitor,
		Pencil,
		Plus,
		Redo2,
		RotateCcw,
		Save,
		ShieldAlert,
		Shuffle,
		Star,
		Trash2,
		Undo2
	} from '@lucide/svelte';
	import { api } from '$convex/_generated/api';
	import type { Id } from '$convex/_generated/dataModel';
	import { Badge } from '$lib/components/ui/badge';
	import { Button } from '$lib/components/ui/button';
	import * as Popover from '$lib/components/ui/popover';
	import { useEslQuery } from '$lib/esl/auth.svelte';
	import { formatReadableMeetingsSummary } from '$lib/esl/format-meetings';
	import { taipeiDate, taipeiNow } from '$lib/esl/time';
	import { evaluateClassTimeStatus, resolveLastClassDate } from '$convex/shared/esl_classroom';
	import { buildTeacherDayRows } from '$convex/shared/esl_schedule_join';
	import { extractScheduledClassSlots } from '$convex/shared/esl_violations';
	import {
		DEFAULT_GRID_LAYOUT,
		buildPaperStudentNames,
		findSeatingConflicts,
		formatWeeklyMeetingsSummary,
		placeOrSwapSeat,
		randomizeFrontPackedSeats,
		unseatStudent,
		type GridCoordinate,
		type SeatPlacement
	} from '$convex/shared/esl_seating';
	import LiveClassroomBoard from '$lib/components/esl/classroom/LiveClassroomBoard.svelte';
	import PrivateGradesTab from '$lib/components/esl/classroom/PrivateGradesTab.svelte';
	import PrivateWorkspaceShell from '$lib/components/esl/classroom/PrivateWorkspaceShell.svelte';
	import AvoidGroupsPanel from '$lib/components/esl/seating/AvoidGroupsPanel.svelte';
	import DuplicateNamesPrompt from '$lib/components/esl/seating/DuplicateNamesPrompt.svelte';
	import NoisyStudentsPanel from '$lib/components/esl/seating/NoisyStudentsPanel.svelte';
	import PaperPrintSheet from '$lib/components/esl/seating/PaperPrintSheet.svelte';
	import PlanNameDialog from '$lib/components/esl/seating/PlanNameDialog.svelte';
	import SeatGrid from '$lib/components/esl/seating/SeatGrid.svelte';
	import {
		studentDisplayName,
		type SeatingAvoidGroup,
		type SeatingNameSuffix,
		type SeatingStudent,
		type SeatingViewMode
	} from '$lib/components/esl/seating/types';

	const convex = useConvexClient();

	const classId = $derived(page.params.classId as Id<'esl_classes'>);

	let now = $state(new Date());
	$effect(() => {
		const id = setInterval(() => {
			now = new Date();
		}, 30_000);
		return () => clearInterval(id);
	});
	const todayDate = $derived(taipeiDate(now));
	const minutesNow = $derived(taipeiNow(now).minutes);

	let pickedSemesterId = $state<Id<'esl_semesters'> | undefined>(undefined);
	let lastClassId = $state<string | null>(null);
	let autoModeHintDismissed = $state(false);
	$effect(() => {
		if (lastClassId !== null && lastClassId !== classId) {
			pickedSemesterId = undefined;
			autoModeHintDismissed = false;
		}
		lastClassId = classId;
	});

	const workspaceQuery = useEslQuery(api.esl.seating.getWorkspace, () =>
		classId
			? {
					classId,
					...(pickedSemesterId ? { semesterId: pickedSemesterId } : { today: todayDate })
				}
			: 'skip'
	);

	const myClassesQuery = useEslQuery(api.esl.seating.listClassroomClasses, () => ({
		scope: 'mine' as const,
		includeArchived: false
	}));

	const hubStatusQuery = useEslQuery(api.esl.classroom.getHubScheduleStatus, () => ({
		todayDate,
		minutesNow
	}));

	const workspace = $derived(workspaceQuery.data ?? null);
	const loading = $derived(workspaceQuery.isLoading);

	const calendarHref = $derived.by(() => {
		const params = new URLSearchParams();
		if (workspace?.selectedSemester?._id) {
			params.set('semesterId', workspace.selectedSemester._id);
		}
		if (workspace?.class._id) {
			params.set('classId', workspace.class._id);
		}
		const qs = params.toString();
		return qs ? `/esl/schedule/calendar?${qs}` : '/esl/schedule/calendar';
	});

	let classSwitcherOpen = $state(false);
	let presenterMode = $state(false);
	let externalViewingDate = $state<string | null>(null);
	let showPrivacyConfirmDialog = $state(false);
	let privateConfirmedForPeriod = $state(false);
	let classEndedBanner = $state(false);

	// `null` = auto: resolved once per class load (Edit if no chart; Private if active semester & off-class; else Classroom).
	let manualMode = $state<SeatingViewMode | null>(null);
	let initialAutoResolvedForClassId = $state<string | null>(null);
	let initialAutoMode = $state<SeatingViewMode>('classroom');
	let prevTimeStatus: 'in_class' | 'period_ended' | 'off_class' | null = null;
	let selectedChartId = $state<Id<'esl_seating_charts'> | null>(null);
	let creatingNewDraft = $state(false);

	// Local working draft + Undo/Redo stack (no silent auto-save while experimenting).
	let draftSeats = $state<SeatPlacement<Id<'esl_students'>>[]>([]);
	let draftDirty = $state(false);
	let undoStack = $state<SeatPlacement<Id<'esl_students'>>[][]>([]);
	let redoStack = $state<SeatPlacement<Id<'esl_students'>>[][]>([]);
	let loadedChartKey = $state<string | null>(null);

	// Shared duplicate first-name disambiguation suffixes across Classroom, Edit, Student, and Paper views.
	let suffixDraft = $state<Record<string, string>>({});
	let savingSuffixes = $state(false);
	let suffixSavedFeedback = $state(false);

	// Up to 2 saved plans whose seats Randomize should avoid repeating.
	let avoidOverlapPlanIds = $state<Id<'esl_seating_charts'>[]>([]);
	let avoidOverlapOpen = $state(false);

	let selectedStudentId = $state<Id<'esl_students'> | null>(null);
	let trayDropHover = $state(false);
	let busy = $state(false);
	let syncingPhotos = $state(false);
	let statusMessage = $state<string | null>(null);
	let errorMessage = $state<string | null>(null);

	// Plan naming modal state (Save new / Save as new / Rename / Duplicate)
	let nameDialog = $state<{
		open: boolean;
		mode: 'create' | 'save-as' | 'rename' | 'duplicate';
		title: string;
		description: string;
		confirmLabel: string;
		initialName: string;
	}>({
		open: false,
		mode: 'create',
		title: '',
		description: '',
		confirmLabel: 'Save',
		initialName: ''
	});

	const charts = $derived(workspace?.charts ?? []);
	const activeChart = $derived.by(() => {
		if (creatingNewDraft || charts.length === 0) return null;
		if (selectedChartId) {
			const match = charts.find((c) => c._id === selectedChartId);
			if (match) return match;
		}
		return charts.find((c) => c.isActive) ?? charts[0];
	});

	const currentLayout = $derived(activeChart?.layout ?? DEFAULT_GRID_LAYOUT);
	const canEdit = $derived(workspace?.canEdit ?? false);
	const myClasses = $derived(myClassesQuery.data?.classes ?? []);
	const isAssignedTeacher = $derived(
		workspace?.class.teacherId != null &&
			myClassesQuery.data?.viewerId !== undefined &&
			workspace.class.teacherId === myClassesQuery.data.viewerId
	);
	const liveNowClassId = $derived(hubStatusQuery.data?.currentClass?.classId ?? null);

	const isInActiveSemesterToday = $derived.by(() => {
		const sem = workspace?.selectedSemester;
		if (!sem) return false;
		if (todayDate < sem.startDate) return false;
		if (sem.derivedEnd !== null && todayDate > sem.derivedEnd) return false;
		return true;
	});

	const fullSemesterRows = $derived.by(() => {
		const sem = workspace?.selectedSemester;
		if (!workspace || !sem || workspace.meetings.length === 0) {
			return [];
		}
		const semesterEnd =
			sem.derivedEnd && sem.derivedEnd >= sem.startDate
				? sem.derivedEnd
				: todayDate >= sem.startDate
					? todayDate
					: sem.startDate;
		return buildTeacherDayRows({
			meetings: workspace.meetings.map((m) => ({
				classId: workspace.class._id,
				type: workspace.class.type,
				cohortGrade: workspace.cohort.grade,
				day: m.day,
				period: m.period
			})),
			events: workspace.semesterEvents,
			semesterStart: sem.startDate,
			semesterEnd,
			term: sem.term,
			fromDate: sem.startDate,
			toDate: semesterEnd
		});
	});

	const semesterRowsToToday = $derived(fullSemesterRows.filter((row) => row.date <= todayDate));

	const scheduledClassSlots = $derived(extractScheduledClassSlots(fullSemesterRows));

	const scheduledClassDates = $derived(
		[...new Set(scheduledClassSlots.map((slot) => slot.date))].sort()
	);

	const classTimeStatus = $derived.by(() => {
		const sem = workspace?.selectedSemester;
		if (!workspace || !sem || workspace.meetings.length === 0 || !isInActiveSemesterToday) {
			return {
				status: 'off_class' as const,
				activePeriod: null,
				nextPeriod: null,
				nextDate: null
			};
		}
		return evaluateClassTimeStatus({
			rows: semesterRowsToToday,
			classId: workspace.class._id,
			todayDate,
			minutesNow
		});
	});

	const scheduledLastClassDate = $derived.by(() => {
		const sem = workspace?.selectedSemester;
		if (!workspace || !sem || semesterRowsToToday.length === 0) return null;
		const resolved = resolveLastClassDate({
			rows: semesterRowsToToday,
			classId: workspace.class._id,
			todayDate,
			minutesNow
		});
		return resolved.source === 'schedule' ? resolved.date : null;
	});

	const autoModeForCurrentTime = $derived<SeatingViewMode>(
		charts.length === 0 && canEdit
			? 'edit'
			: canEdit && isInActiveSemesterToday && classTimeStatus.status !== 'in_class'
				? 'private'
				: 'classroom'
	);

	$effect(() => {
		if (!workspace || workspace.class._id !== classId) return;
		if (initialAutoResolvedForClassId === workspace.class._id) return;
		initialAutoResolvedForClassId = workspace.class._id;
		manualMode = null;
		externalViewingDate = null;
		privateConfirmedForPeriod = false;
		classEndedBanner = false;
		showPrivacyConfirmDialog = false;
		prevTimeStatus = classTimeStatus.status;
		initialAutoMode = autoModeForCurrentTime;
	});

	// Never auto-switch projected Live Class into Private on bell transition.
	$effect(() => {
		const status = classTimeStatus.status;
		if (status === 'in_class' && prevTimeStatus !== 'in_class') {
			privateConfirmedForPeriod = false;
			classEndedBanner = false;
		} else if (
			prevTimeStatus === 'in_class' &&
			status === 'period_ended' &&
			(manualMode ?? initialAutoMode) === 'classroom'
		) {
			classEndedBanner = true;
		}
		prevTimeStatus = status;
	});

	const defaultMode = $derived<SeatingViewMode>(
		initialAutoResolvedForClassId === workspace?.class._id
			? initialAutoMode
			: autoModeForCurrentTime
	);
	const viewMode = $derived<SeatingViewMode>(manualMode ?? defaultMode);

	$effect(() => {
		if (viewMode !== 'classroom' && presenterMode) {
			presenterMode = false;
		}
	});

	const students = $derived<SeatingStudent[]>(workspace?.students ?? []);
	const activeStudents = $derived(students.filter((s) => s.status === 'active'));
	const studentsById = $derived(new Map(students.map((s) => [s._id, s])));
	const avoidGroups = $derived<SeatingAvoidGroup[]>(workspace?.rules.avoidGroups ?? []);
	const savedSuffixes = $derived<SeatingNameSuffix[]>(workspace?.rules.nameSuffixes ?? []);
	const savedNoisyStudentIds = $derived<Id<'esl_students'>[]>(
		workspace?.rules.noisyStudentIds ?? []
	);

	// Optimistic writable $derived copy so toggling updates card colors immediately.
	let noisyDraft = $derived<Id<'esl_students'>[]>([...savedNoisyStudentIds]);
	const noisyStudentIdSet = $derived(new Set(noisyDraft));

	$effect(() => {
		const map: Record<string, string> = {};
		for (const entry of savedSuffixes) {
			map[entry.studentId] = entry.suffix;
		}
		suffixDraft = map;
	});

	const suffixMap = $derived(
		new Map(
			activeStudents
				.filter((student) => suffixDraft[student._id] !== undefined)
				.map((student): [Id<'esl_students'>, string] => [student._id, suffixDraft[student._id]])
		)
	);

	// Unified first-name-only (+ suffix when duplicates exist) naming for ALL seating views.
	const displayNames = $derived(buildPaperStudentNames(activeStudents, suffixMap));

	const suffixesDirty = $derived.by(() => {
		const savedMap = new Map(savedSuffixes.map((e) => [e.studentId, e.suffix.trim()]));
		for (const group of displayNames.duplicateGroups) {
			for (const entry of group.students) {
				const current = (suffixDraft[entry.studentId] ?? '').trim();
				const saved = savedMap.get(entry.studentId) ?? '';
				if (current !== saved) return true;
			}
		}
		return false;
	});

	// Sync working draft whenever the selected saved chart changes (and draft isn't dirty).
	$effect(() => {
		if (!workspace) return;
		if (creatingNewDraft) return;
		const key = activeChart ? `${activeChart._id}:${activeChart.updatedAt}` : `empty:${classId}`;
		if (key === loadedChartKey) return;
		if (draftDirty && loadedChartKey?.startsWith(`${activeChart?._id ?? 'empty'}:`)) {
			return;
		}
		draftSeats = activeChart ? activeChart.seats.map((s) => ({ ...s })) : [];
		draftDirty = false;
		undoStack = [];
		redoStack = [];
		selectedStudentId = null;
		loadedChartKey = key;
	});

	const seatedStudentIds = $derived(new Set(draftSeats.map((s) => s.studentId)));
	const unseatedActiveStudents = $derived(
		activeStudents.filter((s) => !seatedStudentIds.has(s._id))
	);
	const disabledSeatedCount = $derived(
		draftSeats.filter((s) => studentsById.get(s.studentId)?.status === 'disabled').length
	);

	// Conflicts evaluate active seated students against per-class separation groups.
	const activeDraftSeats = $derived(
		draftSeats.filter((s) => studentsById.get(s.studentId)?.status === 'active')
	);
	const conflicts = $derived(findSeatingConflicts(activeDraftSeats, avoidGroups));
	const conflictedStudentIds = $derived(
		new Set(conflicts.flatMap((c) => [c.studentA, c.studentB]))
	);

	const meetingsSummary = $derived(formatWeeklyMeetingsSummary(workspace?.meetings ?? []));

	function cloneSeats(
		seats: readonly SeatPlacement<Id<'esl_students'>>[]
	): SeatPlacement<Id<'esl_students'>>[] {
		return seats.map((s) => ({ ...s }));
	}

	function applyDraftChange(nextSeats: SeatPlacement<Id<'esl_students'>>[]) {
		undoStack = [...undoStack.slice(-39), cloneSeats(draftSeats)];
		redoStack = [];
		draftSeats = nextSeats;
		draftDirty = true;
		statusMessage = null;
		errorMessage = null;
	}

	function handleUndo() {
		if (undoStack.length === 0) return;
		const previous = undoStack[undoStack.length - 1];
		undoStack = undoStack.slice(0, -1);
		redoStack = [...redoStack, cloneSeats(draftSeats)];
		draftSeats = previous;
		draftDirty = true;
	}

	function handleRedo() {
		if (redoStack.length === 0) return;
		const next = redoStack[redoStack.length - 1];
		redoStack = redoStack.slice(0, -1);
		undoStack = [...undoStack, cloneSeats(draftSeats)];
		draftSeats = next;
		draftDirty = true;
	}

	function handleDiscard() {
		draftSeats = activeChart ? cloneSeats(activeChart.seats) : [];
		draftDirty = false;
		undoStack = [];
		redoStack = [];
		selectedStudentId = null;
		statusMessage = null;
		errorMessage = null;
	}

	function handleStartNewPlan() {
		if (!canEdit) return;
		if (draftDirty && !window.confirm('Discard unsaved changes and start a new seating plan?')) {
			return;
		}
		creatingNewDraft = true;
		draftSeats = [];
		draftDirty = false;
		undoStack = [];
		redoStack = [];
		selectedStudentId = null;
		statusMessage = null;
		errorMessage = null;
		loadedChartKey = null;
	}

	function handleCancelNewPlan() {
		if (draftDirty && !window.confirm('Discard this new draft and return to saved plans?')) {
			return;
		}
		creatingNewDraft = false;
		draftDirty = false;
		undoStack = [];
		redoStack = [];
		selectedStudentId = null;
		statusMessage = null;
		errorMessage = null;
		loadedChartKey = null;
	}

	function handleSwitchMode(target: SeatingViewMode) {
		if (target === viewMode) return;
		if (
			target === 'private' &&
			classTimeStatus.status === 'in_class' &&
			!privateConfirmedForPeriod
		) {
			showPrivacyConfirmDialog = true;
			return;
		}
		if (
			viewMode === 'edit' &&
			(target === 'classroom' || target === 'private') &&
			draftDirty &&
			!window.confirm('Discard unsaved seating changes and leave Edit Mode?')
		) {
			return;
		}
		if (viewMode === 'edit' && (target === 'classroom' || target === 'private')) {
			if (creatingNewDraft) {
				creatingNewDraft = false;
				draftDirty = false;
				loadedChartKey = null;
			} else if (draftDirty) {
				handleDiscard();
			}
		}
		if (target === 'private') {
			classEndedBanner = false;
		}
		if (target !== 'classroom') {
			presenterMode = false;
		}
		selectedStudentId = null;
		manualMode = target;
	}

	function confirmOpenPrivate() {
		privateConfirmedForPeriod = true;
		showPrivacyConfirmDialog = false;
		classEndedBanner = false;
		presenterMode = false;
		if (viewMode === 'edit') {
			if (creatingNewDraft) {
				creatingNewDraft = false;
				draftDirty = false;
				loadedChartKey = null;
			} else if (draftDirty) {
				handleDiscard();
			}
		}
		selectedStudentId = null;
		manualMode = 'private';
	}

	const avoidOverlapPlans = $derived(
		charts.filter((chart) => avoidOverlapPlanIds.includes(chart._id))
	);

	function toggleAvoidOverlapPlan(chartId: Id<'esl_seating_charts'>) {
		if (avoidOverlapPlanIds.includes(chartId)) {
			avoidOverlapPlanIds = avoidOverlapPlanIds.filter((id) => id !== chartId);
		} else if (avoidOverlapPlanIds.length < 2) {
			avoidOverlapPlanIds = [...avoidOverlapPlanIds, chartId];
		} else {
			// Keep at most 2 selected plans (replace the oldest selection).
			avoidOverlapPlanIds = [avoidOverlapPlanIds[1], chartId];
		}
	}

	function handleRandomize() {
		if (!canEdit) return;
		const cols = currentLayout.kind === 'grid' ? currentLayout.cols : DEFAULT_GRID_LAYOUT.cols;
		const rows = currentLayout.kind === 'grid' ? currentLayout.rows : DEFAULT_GRID_LAYOUT.rows;
		const result = randomizeFrontPackedSeats({
			studentIds: activeStudents.map((s) => s._id),
			avoidGroups,
			avoidPriorPlans: avoidOverlapPlans.map((plan) => plan.seats),
			cols,
			rows
		});
		applyDraftChange(result.seats);
		const overlapSummary =
			avoidOverlapPlans.length > 0
				? result.overlappingStudentIds.length === 0
					? ` · 0 repeat seats vs ${avoidOverlapPlans.map((p) => p.name).join(' & ')}`
					: ` · ${result.overlappingStudentIds.length} unavoidable repeat ${
							result.overlappingStudentIds.length === 1 ? 'seat' : 'seats'
						} vs ${avoidOverlapPlans.map((p) => p.name).join(' & ')}`
				: '';
		if (result.conflicts.length > 0) {
			statusMessage = `Randomized with ${result.conflicts.length} unavoidable separation ${
				result.conflicts.length === 1 ? 'conflict' : 'conflicts'
			}${overlapSummary}. Click Randomize again or adjust manually.`;
		} else {
			statusMessage = `Randomized seats packed to the front${overlapSummary}. Save when satisfied.`;
		}
	}

	function handleMoveOrSwap(studentId: Id<'esl_students'>, target: GridCoordinate) {
		if (!canEdit) return;
		applyDraftChange(placeOrSwapSeat(draftSeats, studentId, target));
	}

	function handleRemoveSeat(studentId: Id<'esl_students'>) {
		if (!canEdit) return;
		applyDraftChange(unseatStudent(draftSeats, studentId));
	}

	function handleClearAllDisabled() {
		if (!canEdit) return;
		applyDraftChange(
			draftSeats.filter((s) => studentsById.get(s.studentId)?.status !== 'disabled')
		);
	}

	function defaultNewPlanName(): string {
		const date = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
		return charts.length === 0 ? `Regular (${date})` : `Plan ${charts.length + 1} (${date})`;
	}

	async function handleSaveExisting() {
		if (!canEdit) return;
		if (!activeChart) {
			openNameDialog('create');
			return;
		}
		busy = true;
		errorMessage = null;
		try {
			await convex.mutation(api.esl.seating.updateChart, {
				chartId: activeChart._id,
				seats: draftSeats
			});
			draftDirty = false;
			undoStack = [];
			redoStack = [];
			selectedStudentId = null;
			statusMessage = null;
			// Return cleanly to Classroom Mode after saving.
			manualMode = 'classroom';
		} catch (err) {
			errorMessage = err instanceof Error ? err.message : 'Failed to save seating plan.';
		} finally {
			busy = false;
		}
	}

	function openNameDialog(mode: 'create' | 'save-as' | 'rename' | 'duplicate') {
		if (mode === 'create') {
			nameDialog = {
				open: true,
				mode,
				title: 'Save seating plan',
				description: 'Give this seating plan a name. It will be saved as the class’s active chart.',
				confirmLabel: 'Save plan',
				initialName: defaultNewPlanName()
			};
		} else if (mode === 'save-as') {
			nameDialog = {
				open: true,
				mode,
				title: 'Save as new plan',
				description: 'Keep the previous plan on file and save this layout as a new active plan.',
				confirmLabel: 'Save as new',
				initialName: defaultNewPlanName()
			};
		} else if (mode === 'rename' && activeChart) {
			nameDialog = {
				open: true,
				mode,
				title: 'Rename seating plan',
				description: 'Update the name of this saved seating plan.',
				confirmLabel: 'Rename',
				initialName: activeChart.name
			};
		} else if (mode === 'duplicate' && activeChart) {
			nameDialog = {
				open: true,
				mode,
				title: 'Duplicate seating plan',
				description: 'Create a copy of this saved seating plan on file.',
				confirmLabel: 'Duplicate',
				initialName: `${activeChart.name} (Copy)`
			};
		}
	}

	async function handleNameDialogConfirm(name: string) {
		if (!canEdit) return;
		busy = true;
		errorMessage = null;
		try {
			if (nameDialog.mode === 'create' || nameDialog.mode === 'save-as') {
				const createdId = await convex.mutation(api.esl.seating.createChart, {
					classId,
					name,
					layout: currentLayout,
					seats: draftSeats,
					setActive: true
				});
				creatingNewDraft = false;
				selectedChartId = createdId;
				draftDirty = false;
				undoStack = [];
				redoStack = [];
				selectedStudentId = null;
				statusMessage = null;
				// Return cleanly to Classroom Mode after saving.
				manualMode = 'classroom';
			} else if (nameDialog.mode === 'rename' && activeChart) {
				await convex.mutation(api.esl.seating.updateChart, {
					chartId: activeChart._id,
					name
				});
				statusMessage = `Renamed plan to "${name}".`;
			} else if (nameDialog.mode === 'duplicate' && activeChart) {
				const copyId = await convex.mutation(api.esl.seating.duplicateChart, {
					chartId: activeChart._id,
					name
				});
				selectedChartId = copyId;
				draftDirty = false;
				statusMessage = `Duplicated plan as "${name}".`;
			}
			nameDialog = { ...nameDialog, open: false };
		} catch (err) {
			errorMessage = err instanceof Error ? err.message : 'Operation failed.';
		} finally {
			busy = false;
		}
	}

	async function handleSetActive() {
		if (!canEdit || !activeChart || activeChart.isActive) return;
		busy = true;
		errorMessage = null;
		try {
			await convex.mutation(api.esl.seating.setActiveChart, { chartId: activeChart._id });
			statusMessage = `"${activeChart.name}" is now the active seating plan.`;
		} catch (err) {
			errorMessage = err instanceof Error ? err.message : 'Failed to set active plan.';
		} finally {
			busy = false;
		}
	}

	async function handleDeleteChart() {
		if (!canEdit || !activeChart) return;
		if (!window.confirm(`Delete seating plan "${activeChart.name}"? This cannot be undone.`)) {
			return;
		}
		busy = true;
		errorMessage = null;
		const deletedName = activeChart.name;
		try {
			await convex.mutation(api.esl.seating.deleteChart, { chartId: activeChart._id });
			selectedChartId = null;
			draftDirty = false;
			undoStack = [];
			redoStack = [];
			statusMessage = `Deleted "${deletedName}".`;
		} catch (err) {
			errorMessage = err instanceof Error ? err.message : 'Failed to delete seating plan.';
		} finally {
			busy = false;
		}
	}

	async function handleSaveAvoidGroups(nextGroups: SeatingAvoidGroup[]) {
		if (!canEdit) return;
		busy = true;
		errorMessage = null;
		try {
			await convex.mutation(api.esl.seating.saveAvoidGroups, {
				classId,
				avoidGroups: nextGroups
			});
		} catch (err) {
			errorMessage = err instanceof Error ? err.message : 'Failed to save separation rules.';
		} finally {
			busy = false;
		}
	}

	async function handleToggleNoisy(studentId: Id<'esl_students'>) {
		if (!canEdit) return;
		const previous = noisyDraft;
		const next = noisyDraft.includes(studentId)
			? noisyDraft.filter((id) => id !== studentId)
			: [...noisyDraft, studentId];
		noisyDraft = next;
		errorMessage = null;
		try {
			await convex.mutation(api.esl.seating.saveNoisyStudents, {
				classId,
				studentIds: next
			});
		} catch (err) {
			noisyDraft = previous;
			errorMessage = err instanceof Error ? err.message : 'Failed to update noisy students.';
		}
	}

	function handleChangeSuffix(studentId: Id<'esl_students'>, value: string) {
		suffixDraft = {
			...suffixDraft,
			[studentId]: value
		};
		suffixSavedFeedback = false;
	}

	async function handleSaveNameSuffixes() {
		if (!canEdit) return;
		savingSuffixes = true;
		suffixSavedFeedback = false;
		errorMessage = null;
		try {
			const entries: SeatingNameSuffix[] = [];
			for (const student of activeStudents) {
				const trimmed = (suffixDraft[student._id] ?? '').trim();
				if (trimmed.length > 0) {
					entries.push({ studentId: student._id, suffix: trimmed });
				}
			}
			await convex.mutation(api.esl.seating.saveNameSuffixes, {
				classId,
				nameSuffixes: entries
			});
			suffixSavedFeedback = true;
		} catch (err) {
			errorMessage = err instanceof Error ? err.message : 'Failed to save name labels.';
		} finally {
			savingSuffixes = false;
		}
	}

	async function handleSyncPhotos() {
		if (!canEdit || syncingPhotos) return;
		syncingPhotos = true;
		errorMessage = null;
		statusMessage = null;
		try {
			const result = await convex.action(api.esl.studentPhotosNode.syncFromDrive, {});
			if (result.totalDriveImages === 0) {
				statusMessage = 'No image files found in the shared Google Drive folder.';
			} else {
				const parts = [`${result.updatedCount} updated`];
				if (result.clearedCount > 0) parts.push(`${result.clearedCount} cleared`);
				if (result.unmatchedCount > 0) parts.push(`${result.unmatchedCount} unmatched`);
				statusMessage = `Synced ${result.matchedCount} student photos from Drive (${parts.join(', ')}).`;
			}
		} catch (err) {
			errorMessage = err instanceof Error ? err.message : 'Failed to sync photos from Drive.';
		} finally {
			syncingPhotos = false;
		}
	}

	function handleSelectChart(nextChartId: Id<'esl_seating_charts'>) {
		if (nextChartId === activeChart?._id) return;
		if (draftDirty && !window.confirm('Discard unsaved changes and switch seating plans?')) {
			return;
		}
		selectedChartId = nextChartId;
		draftDirty = false;
		loadedChartKey = null;
	}

	function handleTrayDragStart(event: DragEvent, studentId: Id<'esl_students'>) {
		if (!canEdit) return;
		event.dataTransfer?.setData('text/plain', studentId);
		if (event.dataTransfer) {
			event.dataTransfer.effectAllowed = 'move';
		}
	}

	function handleTrayDrop(event: DragEvent) {
		if (!canEdit) return;
		event.preventDefault();
		trayDropHover = false;
		const dropped = event.dataTransfer?.getData('text/plain') as Id<'esl_students'> | '';
		if (!dropped) return;
		if (seatedStudentIds.has(dropped)) {
			handleRemoveSeat(dropped);
		}
	}

	function handleKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape') {
			if (viewMode === 'student') {
				manualMode = defaultMode;
			} else if (selectedStudentId) {
				selectedStudentId = null;
			}
		}
	}

	function studentName(id: Id<'esl_students'>): string {
		const s = studentsById.get(id);
		return s ? studentDisplayName(s, displayNames.displayNameById) : 'Student';
	}
</script>

<svelte:window onkeydown={handleKeydown} />

{#snippet modeSwitcher()}
	<div
		role="tablist"
		aria-label="Classroom view mode"
		data-testid="seating.mode-switcher"
		class="bg-muted inline-flex flex-wrap items-center gap-0.5 rounded-lg p-1"
	>
		{#if charts.length > 0 || !canEdit}
			<button
				type="button"
				role="tab"
				aria-selected={viewMode === 'classroom'}
				data-testid="seating.mode-classroom"
				title="Live teaching board: attendance, points, and class tools"
				class={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors sm:px-3 sm:text-sm ${
					viewMode === 'classroom'
						? 'bg-background text-foreground shadow-xs'
						: 'text-muted-foreground hover:text-foreground'
				}`}
				onclick={() => handleSwitchMode('classroom')}
			>
				<LayoutGrid class="size-3.5" aria-hidden="true" />
				<span>Classroom</span>
			</button>
		{/if}
		{#if canEdit}
			<button
				type="button"
				role="tab"
				aria-selected={viewMode === 'private'}
				data-testid="seating.mode-private"
				title="Teacher-only grades, session history, violations, and White Slips"
				class={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors sm:px-3 sm:text-sm ${
					viewMode === 'private'
						? 'bg-background text-foreground shadow-xs'
						: 'text-muted-foreground hover:text-foreground'
				}`}
				onclick={() => handleSwitchMode('private')}
			>
				<Lock class="size-3.5" aria-hidden="true" />
				<span>Private<span class="hidden md:inline">&nbsp;Records</span></span>
			</button>
		{/if}
		<span class="bg-border mx-0.5 my-1 w-px self-stretch" aria-hidden="true"></span>
		{#if canEdit}
			<button
				type="button"
				role="tab"
				aria-selected={viewMode === 'edit'}
				data-testid="seating.mode-edit"
				title="Arrange seats, separation rules, and saved plans"
				class={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors sm:px-3 sm:text-sm ${
					viewMode === 'edit'
						? 'bg-background text-foreground shadow-xs'
						: 'text-muted-foreground hover:text-foreground'
				}`}
				onclick={() => handleSwitchMode('edit')}
			>
				<Pencil class="size-3.5" aria-hidden="true" />
				<span>Edit<span class="hidden md:inline">&nbsp;Seats</span></span>
			</button>
		{/if}
		<button
			type="button"
			role="tab"
			aria-selected={viewMode === 'student'}
			data-testid="seating.mode-student"
			title="180° rotated seating chart for classroom projector"
			class={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors sm:px-3 sm:text-sm ${
				viewMode === 'student'
					? 'bg-background text-foreground shadow-xs'
					: 'text-muted-foreground hover:text-foreground'
			}`}
			onclick={() => handleSwitchMode('student')}
		>
			<Monitor class="size-3.5" aria-hidden="true" />
			<span>Student<span class="hidden md:inline">&nbsp;View</span></span>
		</button>
		<button
			type="button"
			role="tab"
			aria-selected={viewMode === 'paper'}
			data-testid="seating.mode-paper"
			title="Printable A4 seating chart and attendance block sheet"
			class={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors sm:px-3 sm:text-sm ${
				viewMode === 'paper'
					? 'bg-background text-foreground shadow-xs'
					: 'text-muted-foreground hover:text-foreground'
			}`}
			onclick={() => handleSwitchMode('paper')}
		>
			<FileText class="size-3.5" aria-hidden="true" />
			<span>Print<span class="hidden md:inline">&nbsp;Seating</span></span>
		</button>
	</div>
{/snippet}

{#if loading}
	<div class="mx-auto max-w-6xl p-8">
		<p data-testid="seating.loading" class="text-muted-foreground text-sm">Loading classroom…</p>
	</div>
{:else if workspace === null}
	<div class="mx-auto max-w-6xl p-8">
		<a
			href="/esl/classroom"
			class="text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 text-sm"
		>
			<ArrowLeft class="size-4" />
			Back to Classroom
		</a>
		<p data-testid="seating.not-found" class="mt-4 text-sm font-medium">Class not found.</p>
	</div>
{:else if viewMode === 'student'}
	<!-- Full-screen Student Projection View (z-2000 sits above the z-1000 root navbar; 180° rotated) -->
	<div
		data-testid="seating.student-projection"
		class="bg-background fixed inset-0 z-2000 flex flex-col gap-3 p-4 sm:p-6"
	>
		<header class="flex shrink-0 flex-wrap items-center justify-between gap-3">
			<div class="flex flex-wrap items-baseline gap-3">
				<h1 class="text-xl font-bold sm:text-2xl">{workspace.class.name}</h1>
				{#if workspace.class.room}
					<Badge variant="secondary">{workspace.class.room}</Badge>
				{/if}
			</div>
			{@render modeSwitcher()}
		</header>

		<div class="min-h-0 flex-1">
			<SeatGrid
				mode="student"
				layout={currentLayout}
				seats={draftSeats}
				{studentsById}
				labelByStudentId={displayNames.displayNameById}
			/>
		</div>
	</div>
{:else}
	<!-- Unified Classroom / Private / Paper / Edit Layout with one consistent top-right 1-click mode switcher -->
	<div
		data-presenter-mode={viewMode === 'classroom' && presenterMode ? 'true' : 'false'}
		class={viewMode === 'classroom'
			? presenterMode
				? 'bg-background fixed inset-0 z-2000 flex h-dvh w-full flex-col gap-2 overflow-hidden px-3 py-2 sm:px-4 sm:py-3 print:static print:inset-auto print:z-auto print:m-0 print:block print:h-auto print:min-h-0 print:max-w-none print:space-y-0 print:overflow-visible print:p-0'
				: 'flex h-[calc(100dvh-6.75rem)] min-h-[540px] w-full flex-col gap-2.5 overflow-hidden px-3 py-2 sm:px-4 sm:py-3 print:m-0 print:block print:h-auto print:min-h-0 print:max-w-none print:space-y-0 print:overflow-visible print:p-0'
			: `mx-auto w-full space-y-4 p-6 sm:p-8 print:m-0 print:max-w-none print:space-y-0 print:p-0 ${
					viewMode === 'private' ? 'max-w-[1440px]' : 'max-w-7xl'
				}`}
	>
		<header class="flex shrink-0 flex-wrap items-center justify-between gap-3 print:hidden">
			<div class="flex min-w-0 items-center gap-2.5">
				<a
					href="/esl/classroom"
					aria-label="All classes"
					title="Back to all classes"
					class="text-muted-foreground hover:text-foreground hover:bg-muted inline-flex h-8 shrink-0 items-center gap-1 rounded-md px-2 text-sm transition-colors"
				>
					<ArrowLeft class="size-4" />
					<span class="hidden sm:inline">Classes</span>
				</a>
				<div class="min-w-0">
					<div class="flex flex-wrap items-center gap-2">
						{#if myClasses.length > 1}
							<Popover.Root bind:open={classSwitcherOpen}>
								<Popover.Trigger>
									{#snippet child({ props })}
										<button
											{...props}
											type="button"
											class="hover:bg-muted inline-flex min-w-0 items-center gap-1.5 rounded-lg px-1.5 py-0.5 text-left transition-colors"
										>
											{#if liveNowClassId === workspace.class._id}
												<span class="size-2 shrink-0 rounded-full bg-emerald-500" title="Live now"
												></span>
											{/if}
											<h1
												data-testid="seating.class-title"
												class="truncate text-xl font-bold text-emerald-900 sm:text-2xl dark:text-emerald-100"
											>
												{workspace.class.name}
											</h1>
											<ChevronDown class="text-muted-foreground size-4 shrink-0" />
										</button>
									{/snippet}
								</Popover.Trigger>
								<Popover.Content align="start" class="z-2100 w-72 p-1.5">
									<div class="max-h-72 space-y-0.5 overflow-y-auto">
										{#each myClasses as cls (cls._id)}
											<button
												type="button"
												class={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-xs transition-colors ${
													cls._id === workspace.class._id
														? 'bg-emerald-50 font-semibold text-emerald-950 dark:bg-emerald-950/50 dark:text-emerald-100'
														: 'hover:bg-muted'
												}`}
												onclick={() => {
													classSwitcherOpen = false;
													if (cls._id !== workspace.class._id) {
														void goto(`/esl/classroom/${cls._id}`);
													}
												}}
											>
												<div class="min-w-0">
													<div class="flex items-center gap-1.5 truncate">
														{#if liveNowClassId === cls._id}
															<span class="size-2 shrink-0 rounded-full bg-emerald-500"></span>
														{/if}
														<span class="truncate">{cls.name}</span>
													</div>
													{#if cls.meetingsSummary || cls.room}
														<div class="text-muted-foreground truncate text-[11px]">
															{[cls.room, cls.meetingsSummary].filter(Boolean).join(' · ')}
														</div>
													{/if}
												</div>
												{#if liveNowClassId === cls._id}
													<Badge variant="outline" class="shrink-0 text-[10px] text-emerald-700">
														Live
													</Badge>
												{/if}
											</button>
										{/each}
									</div>
								</Popover.Content>
							</Popover.Root>
						{:else}
							<h1
								data-testid="seating.class-title"
								class="truncate text-xl font-bold text-emerald-900 sm:text-2xl dark:text-emerald-100"
							>
								{workspace.class.name}
							</h1>
						{/if}
						{#if workspace.class.room}
							<Badge variant="secondary" class="shrink-0">{workspace.class.room}</Badge>
						{/if}
					</div>
					{#if viewMode === 'edit'}
						<p class="text-muted-foreground text-xs">
							{workspace.cohort.year} · {activeStudents.length}
							{activeStudents.length === 1 ? 'student' : 'students'}
							{#if meetingsSummary}
								· {formatReadableMeetingsSummary(meetingsSummary)}
							{/if}
							{#if workspace.class.teacherName}
								· {workspace.class.teacherName}
							{/if}
						</p>
					{/if}
				</div>
			</div>

			<div class="flex flex-wrap items-center gap-2">
				{#if !presenterMode}
					<a
						href={calendarHref}
						data-testid="seating.open-calendar"
						title="Open this class in Schedule Calendar"
						class="border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors sm:text-sm"
					>
						<CalendarDays class="size-3.5" aria-hidden="true" />
						<span>Calendar</span>
					</a>
				{/if}
				{@render modeSwitcher()}
			</div>
		</header>

		{#if viewMode === 'classroom'}
			<LiveClassroomBoard
				classId={workspace.class._id}
				semesterId={workspace.selectedSemester?._id ?? null}
				{todayDate}
				{externalViewingDate}
				onViewingDateChange={(date) => {
					externalViewingDate = date;
				}}
				layout={currentLayout}
				seats={draftSeats}
				{students}
				labelByStudentId={displayNames.displayNameById}
				{canEdit}
				{isAssignedTeacher}
				{classEndedBanner}
				isInClass={classTimeStatus.status === 'in_class'}
				{scheduledLastClassDate}
				{scheduledClassDates}
				className={workspace.class.name}
				classType={workspace.class.type}
				cohortGrade={workspace.cohort.grade}
				cohortLevel={workspace.cohort.level ?? null}
				{avoidGroups}
				noisyStudentIds={noisyDraft}
				activePeriod={classTimeStatus.activePeriod}
				{presenterMode}
				onTogglePresenter={() => {
					presenterMode = !presenterMode;
				}}
				onRequestPrivate={() => handleSwitchMode('private')}
				onResumeClass={() => {
					classEndedBanner = false;
				}}
			/>
		{:else if viewMode === 'private'}
			{#if manualMode === null && !autoModeHintDismissed && classTimeStatus.status !== 'in_class'}
				<div
					data-testid="seating.auto-mode-hint"
					class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3.5 py-2 text-xs text-sky-950 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-100"
				>
					<span>Outside class time — opened Private Records by default.</span>
					<div class="flex items-center gap-2">
						{#if charts.length > 0}
							<button
								type="button"
								class="font-semibold underline underline-offset-2"
								onclick={() => handleSwitchMode('classroom')}
							>
								Switch to Classroom
							</button>
						{/if}
						<button
							type="button"
							class="opacity-75 hover:opacity-100"
							onclick={() => (autoModeHintDismissed = true)}
						>
							Dismiss
						</button>
					</div>
				</div>
			{/if}
			<PrivateWorkspaceShell
				classId={workspace.class._id}
				className={workspace.class.name}
				classType={workspace.class.type}
				cohortGrade={workspace.cohort.grade}
				meetings={workspace.meetings}
				scheduledSlots={scheduledClassSlots}
				semesterEvents={workspace.semesterEvents}
				teacherName={workspace.class.teacherName ?? ''}
				viewerId={myClassesQuery.data?.viewerId ?? ''}
				semesterId={workspace.selectedSemester?._id ?? null}
				{todayDate}
				{students}
				labelByStudentId={displayNames.displayNameById}
				{canEdit}
				{isAssignedTeacher}
				isDuringClass={classTimeStatus.status === 'in_class'}
				{scheduledLastClassDate}
				onVisitDate={(date) => {
					externalViewingDate = date;
					manualMode = 'classroom';
				}}
			>
				{#snippet gradesTab({
					sortMode,
					searchQuery,
					searchActive,
					orderedStudents,
					filteredStudents,
					registerFocusFirstCell
				})}
					<PrivateGradesTab
						classId={workspace.class._id}
						className={workspace.class.name}
						classType={workspace.class.type}
						cohortGrade={workspace.cohort.grade}
						{todayDate}
						semesters={workspace.semesters}
						selectedSemester={workspace.selectedSemester}
						semesterEvents={workspace.semesterEvents}
						meetings={workspace.meetings}
						scheduledSlots={scheduledClassSlots}
						onSelectSemester={(id) => {
							pickedSemesterId = id;
						}}
						{sortMode}
						{searchQuery}
						{searchActive}
						{orderedStudents}
						{filteredStudents}
						labelByStudentId={displayNames.displayNameById}
						{canEdit}
						{registerFocusFirstCell}
					/>
				{/snippet}
			</PrivateWorkspaceShell>
		{:else if viewMode === 'paper'}
			<PaperPrintSheet
				classId={workspace.class._id}
				className={workspace.class.name}
				classType={workspace.class.type}
				cohortGrade={workspace.cohort.grade}
				room={workspace.class.room}
				planName={activeChart?.name ?? 'Draft'}
				layout={currentLayout}
				seats={draftSeats}
				activeStudentCount={activeStudents.length}
				{studentsById}
				paperRows={displayNames.rows}
				displayNameById={displayNames.displayNameById}
				duplicateGroups={displayNames.duplicateGroups}
				{suffixDraft}
				{suffixesDirty}
				{savingSuffixes}
				{suffixSavedFeedback}
				meetings={workspace.meetings}
				semesters={workspace.semesters}
				selectedSemester={workspace.selectedSemester}
				semesterEvents={workspace.semesterEvents}
				editable={canEdit}
				onSelectSemester={(id) => {
					pickedSemesterId = id;
				}}
				onChangeSuffix={handleChangeSuffix}
				onSaveSuffixes={handleSaveNameSuffixes}
			/>
		{:else}
			{#if manualMode === null && !autoModeHintDismissed && charts.length === 0 && canEdit}
				<div
					data-testid="seating.auto-mode-hint"
					class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-100"
				>
					<span>
						No seating plan yet — arrange seats and save to unlock the live Classroom board and
						Student View.
					</span>
					<button
						type="button"
						class="shrink-0 opacity-75 hover:opacity-100"
						onclick={() => (autoModeHintDismissed = true)}
					>
						Dismiss
					</button>
				</div>
			{/if}
			<!-- Plan Selector & Editing Toolbar -->
			<div
				class="bg-card border-border flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 shadow-xs"
			>
				<div class="flex flex-wrap items-center gap-2">
					{#if charts.length > 0 && activeChart}
						<label class="sr-only" for="seating-plan-select">Seating plan</label>
						<select
							id="seating-plan-select"
							data-testid="seating.plan-select"
							class="border-input bg-background h-9 rounded-md border px-2.5 text-sm font-medium"
							value={activeChart._id}
							onchange={(e) => handleSelectChart(e.currentTarget.value as Id<'esl_seating_charts'>)}
						>
							{#each charts as chart (chart._id)}
								<option value={chart._id}>
									{chart.isActive ? '★ ' : ''}{chart.name}
								</option>
							{/each}
						</select>

						{#if activeChart.isActive}
							<Badge
								data-testid="seating.active-badge"
								class="bg-emerald-100 text-emerald-900 dark:bg-emerald-900/50 dark:text-emerald-100"
							>
								Active
							</Badge>
						{:else if canEdit}
							<Button
								size="sm"
								variant="outline"
								data-testid="seating.set-active"
								disabled={busy}
								onclick={handleSetActive}
							>
								<Star class="size-3.5" />
								Set Active
							</Button>
						{/if}

						{#if canEdit}
							<Button
								size="sm"
								variant="outline"
								title="Start a blank new seating plan"
								data-testid="seating.new-plan"
								disabled={busy}
								onclick={handleStartNewPlan}
							>
								<Plus class="size-3.5" />
								New plan
							</Button>
							<Button
								size="sm"
								variant="ghost"
								title="Rename plan"
								data-testid="seating.rename-plan"
								disabled={busy}
								onclick={() => openNameDialog('rename')}
							>
								<Pencil class="size-3.5" />
								Rename
							</Button>
							<Button
								size="sm"
								variant="ghost"
								title="Duplicate plan"
								data-testid="seating.duplicate-plan"
								disabled={busy}
								onclick={() => openNameDialog('duplicate')}
							>
								<Copy class="size-3.5" />
								Duplicate
							</Button>
							<Button
								size="sm"
								variant="ghost"
								title="Delete plan"
								data-testid="seating.delete-plan"
								disabled={busy}
								class="text-destructive hover:text-destructive"
								onclick={handleDeleteChart}
							>
								<Trash2 class="size-3.5" />
							</Button>
						{/if}
					{:else if creatingNewDraft}
						<Badge variant="outline" data-testid="seating.new-plan-badge">New plan draft</Badge>
						<span class="text-muted-foreground text-xs sm:text-sm">
							Randomize or drag students, then click Save plan.
						</span>
						<Button
							size="sm"
							variant="ghost"
							data-testid="seating.cancel-new-plan"
							disabled={busy}
							onclick={handleCancelNewPlan}
						>
							Cancel
						</Button>
					{:else}
						<span data-testid="seating.no-saved-plans" class="text-muted-foreground text-sm">
							Unsaved draft — randomize or drag students, then save your first plan.
						</span>
					{/if}
				</div>

				{#if canEdit}
					<div class="flex flex-wrap items-center gap-2">
						{#if charts.length > 0}
							<Popover.Root bind:open={avoidOverlapOpen}>
								<Popover.Trigger>
									{#snippet child({ props })}
										<Button
											{...props}
											size="sm"
											variant={avoidOverlapPlans.length > 0 ? 'secondary' : 'outline'}
											data-testid="seating.avoid-overlap-trigger"
											disabled={busy}
										>
											<History class="size-3.5" />
											Avoid repeats{avoidOverlapPlans.length > 0
												? ` (${avoidOverlapPlans.length})`
												: ''}
										</Button>
									{/snippet}
								</Popover.Trigger>
								<Popover.Content align="end" class="w-64 p-3">
									<div class="space-y-2">
										<div class="flex items-center justify-between">
											<p class="text-xs font-semibold">Avoid repeat seats (up to 2)</p>
											{#if avoidOverlapPlans.length > 0}
												<button
													type="button"
													data-testid="seating.avoid-overlap-clear"
													class="text-muted-foreground hover:text-foreground text-[11px] underline"
													onclick={() => {
														avoidOverlapPlanIds = [];
													}}
												>
													Clear
												</button>
											{/if}
										</div>
										<p class="text-muted-foreground text-[11px]">
											Randomize minimizes placing students in the same seat they had in the selected
											saved plans.
										</p>
										<div class="max-h-48 space-y-1 overflow-y-auto pt-1">
											{#each charts as chart (chart._id)}
												{const checked = $derived(avoidOverlapPlanIds.includes(chart._id))}
												<button
													type="button"
													role="checkbox"
													aria-checked={checked}
													data-testid={`seating.avoid-overlap-plan.${chart._id}`}
													class={`flex w-full items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-left text-xs transition-colors ${
														checked
															? 'border-emerald-500 bg-emerald-50/70 font-medium text-emerald-950 dark:bg-emerald-950/40 dark:text-emerald-100'
															: 'border-border hover:bg-muted/50'
													}`}
													onclick={() => toggleAvoidOverlapPlan(chart._id)}
												>
													<span class="truncate">
														{chart.isActive ? '★ ' : ''}{chart.name}
													</span>
													{#if checked}
														<Check class="size-3.5 shrink-0 text-emerald-600" />
													{/if}
												</button>
											{/each}
										</div>
									</div>
								</Popover.Content>
							</Popover.Root>
						{/if}

						<Button
							size="sm"
							variant="outline"
							title="Sync student photos from shared Google Drive folder"
							data-testid="seating.sync-photos"
							disabled={busy || syncingPhotos}
							onclick={handleSyncPhotos}
						>
							<ImageIcon class="size-3.5" />
							{syncingPhotos ? 'Syncing…' : 'Sync photos'}
						</Button>

						<Button
							size="sm"
							variant="outline"
							data-testid="seating.randomize"
							disabled={busy || activeStudents.length === 0}
							onclick={handleRandomize}
						>
							<Shuffle class="size-3.5" />
							Randomize
						</Button>

						<Button
							size="sm"
							variant="ghost"
							title="Undo"
							aria-label="Undo"
							data-testid="seating.undo"
							disabled={undoStack.length === 0}
							onclick={handleUndo}
						>
							<Undo2 class="size-4" />
						</Button>
						<Button
							size="sm"
							variant="ghost"
							title="Redo"
							aria-label="Redo"
							data-testid="seating.redo"
							disabled={redoStack.length === 0}
							onclick={handleRedo}
						>
							<Redo2 class="size-4" />
						</Button>

						{#if draftDirty || !activeChart}
							{#if draftDirty}
								<Badge
									data-testid="seating.unsaved-badge"
									variant="outline"
									class="border-amber-400 text-amber-700 dark:text-amber-300"
								>
									Unsaved changes
								</Badge>
							{/if}

							{#if draftDirty && activeChart}
								<Button
									size="sm"
									variant="ghost"
									data-testid="seating.discard"
									disabled={busy}
									onclick={handleDiscard}
								>
									<RotateCcw class="size-3.5" />
									Discard
								</Button>
							{/if}

							<Button
								size="sm"
								data-testid="seating.save"
								disabled={busy || (activeChart !== null && !draftDirty)}
								onclick={handleSaveExisting}
							>
								<Save class="size-3.5" />
								{activeChart ? 'Save' : 'Save plan'}
							</Button>

							{#if activeChart}
								<Button
									size="sm"
									variant="outline"
									data-testid="seating.save-as-new"
									disabled={busy}
									onclick={() => openNameDialog('save-as')}
								>
									<Plus class="size-3.5" />
									Save as new
								</Button>
							{/if}
						{/if}
					</div>
				{/if}
			</div>

			{#if errorMessage}
				<div
					role="alert"
					class="border-destructive/40 bg-destructive/10 text-destructive rounded-lg border px-3 py-2 text-sm"
				>
					{errorMessage}
				</div>
			{/if}

			{#if statusMessage}
				<div
					data-testid="seating.status"
					class="rounded-lg border border-emerald-300 bg-emerald-50/70 px-3 py-2 text-sm text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-100"
				>
					{statusMessage}
				</div>
			{/if}

			{#if conflicts.length > 0}
				<div
					data-testid="seating.conflict-banner"
					class="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50/80 px-3 py-2 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-100"
				>
					<AlertTriangle class="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />
					<div>
						<span class="font-semibold">
							{conflicts.length} separation {conflicts.length === 1 ? 'rule' : 'rules'} adjacent:
						</span>
						{conflicts
							.map((c) => `${studentName(c.studentA)} & ${studentName(c.studentB)}`)
							.join(', ')}
					</div>
				</div>
			{/if}

			<DuplicateNamesPrompt
				cohortGrade={workspace.cohort.grade}
				duplicateGroups={displayNames.duplicateGroups}
				{suffixDraft}
				editable={canEdit}
				dirty={suffixesDirty}
				saving={savingSuffixes}
				savedFeedback={suffixSavedFeedback}
				onChangeSuffix={handleChangeSuffix}
				onSave={handleSaveNameSuffixes}
			/>

			{#if disabledSeatedCount > 0 && canEdit}
				<div
					class="border-border bg-muted/40 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs"
				>
					<span>
						{disabledSeatedCount} seated {disabledSeatedCount === 1
							? 'student has'
							: 'students have'} left this class (shown dimmed for reference; hidden in Classroom, Student
						View, and A4 print).
					</span>
					<Button size="sm" variant="outline" onclick={handleClearAllDisabled}>
						Clear former students
					</Button>
				</div>
			{/if}

			<!-- Main Two-Column Edit Workspace -->
			<div class="grid gap-5 lg:grid-cols-[1fr_290px]">
				<div class="space-y-2">
					{#if canEdit && selectedStudentId}
						<div
							class="flex items-center justify-between rounded-md border border-emerald-300 bg-emerald-50/70 px-3 py-1.5 text-xs text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-100"
						>
							<span>
								Moving <strong>{studentName(selectedStudentId)}</strong> — tap any seat to place or swap
								(Esc to cancel).
							</span>
							<button
								type="button"
								class="underline"
								onclick={() => {
									selectedStudentId = null;
								}}
							>
								Cancel
							</button>
						</div>
					{/if}

					<SeatGrid
						mode="teacher"
						layout={currentLayout}
						seats={draftSeats}
						{studentsById}
						labelByStudentId={displayNames.displayNameById}
						{conflictedStudentIds}
						noisyStudentIds={noisyStudentIdSet}
						editable={canEdit}
						{selectedStudentId}
						onSelectStudent={(id) => {
							selectedStudentId = id;
						}}
						onMoveOrSwap={handleMoveOrSwap}
						onRemoveSeat={handleRemoveSeat}
						onToggleNoisy={handleToggleNoisy}
					/>
				</div>

				<!-- Right Sidebar: Unseated Tray + Keep Apart Rules -->
				<aside class="space-y-4">
					<section
						data-testid="seating.unseated-tray"
						aria-label="Unseated students"
						class={`bg-card rounded-lg border p-3 shadow-xs transition-colors ${
							trayDropHover ? 'border-emerald-500 ring-2 ring-emerald-400/60' : 'border-border'
						}`}
						ondragover={(e) => {
							if (!canEdit) return;
							e.preventDefault();
							trayDropHover = true;
						}}
						ondragleave={() => {
							trayDropHover = false;
						}}
						ondrop={handleTrayDrop}
					>
						<div class="flex items-center justify-between">
							<h2 class="text-sm font-semibold">
								Unseated ({unseatedActiveStudents.length})
							</h2>
							{#if canEdit && selectedStudentId && seatedStudentIds.has(selectedStudentId)}
								<Button
									size="sm"
									variant="ghost"
									onclick={() => {
										if (selectedStudentId) {
											handleRemoveSeat(selectedStudentId);
											selectedStudentId = null;
										}
									}}
								>
									Unseat selected
								</Button>
							{/if}
						</div>

						{#if unseatedActiveStudents.length === 0}
							<p class="text-muted-foreground mt-2 text-xs italic">
								All {activeStudents.length} active students are seated.
							</p>
						{:else}
							<p class="text-muted-foreground mt-1 text-xs">
								{canEdit
									? 'Drag or tap a student, then tap a seat to place them.'
									: 'Students not placed on this chart.'}
							</p>
							<div class="mt-2.5 flex max-h-60 flex-wrap gap-1.5 overflow-y-auto">
								{#each unseatedActiveStudents as student (student._id)}
									{const isPicked = $derived(selectedStudentId === student._id)}
									{const isNoisy = $derived(noisyStudentIdSet.has(student._id))}
									<button
										type="button"
										draggable={canEdit}
										disabled={!canEdit}
										data-testid={`seating.unseated.${student._id}`}
										data-noisy={isNoisy ? 'true' : 'false'}
										class={`rounded-md border px-2.5 py-1 text-left text-xs font-medium transition-colors ${
											isPicked
												? 'border-emerald-600 bg-emerald-600 text-white'
												: isNoisy
													? 'border-rose-400 bg-rose-100/90 text-rose-950 hover:border-rose-500 dark:border-rose-700 dark:bg-rose-950/50 dark:text-rose-100'
													: 'border-border bg-muted/40 hover:border-emerald-500/70'
										}`}
										ondragstart={(e) => handleTrayDragStart(e, student._id)}
										onclick={() => {
											if (!canEdit) return;
											selectedStudentId = isPicked ? null : student._id;
										}}
									>
										{studentDisplayName(student, displayNames.displayNameById)}
									</button>
								{/each}
							</div>
						{/if}
					</section>

					<AvoidGroupsPanel
						{activeStudents}
						{studentsById}
						labelByStudentId={displayNames.displayNameById}
						{avoidGroups}
						editable={canEdit}
						saving={busy}
						onSaveGroups={handleSaveAvoidGroups}
					/>

					<NoisyStudentsPanel
						{activeStudents}
						labelByStudentId={displayNames.displayNameById}
						noisyStudentIds={noisyStudentIdSet}
						editable={canEdit}
						saving={busy}
						onToggleNoisy={handleToggleNoisy}
					/>
				</aside>
			</div>
		{/if}
	</div>

	<PlanNameDialog
		open={nameDialog.open}
		title={nameDialog.title}
		description={nameDialog.description}
		confirmLabel={nameDialog.confirmLabel}
		initialName={nameDialog.initialName}
		submitting={busy}
		onConfirm={handleNameDialogConfirm}
		onOpenChange={(open) => {
			nameDialog = { ...nameDialog, open };
		}}
	/>

	{#if showPrivacyConfirmDialog}
		<div
			class="fixed inset-0 z-2600 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
			role="dialog"
			aria-modal="true"
			data-testid="seating.privacy-confirm-dialog"
		>
			<div class="bg-background border-border w-full max-w-md rounded-2xl border p-6 shadow-2xl">
				<div class="flex items-center gap-2 text-amber-600">
					<ShieldAlert class="size-5" />
					<h2 class="text-lg font-bold text-slate-950 dark:text-slate-100">
						Switch to Private View?
					</h2>
				</div>
				<p class="text-muted-foreground mt-2 text-sm">
					Class is currently in session. Pause or blank your projector before opening private
					grades, history, or violations.
				</p>
				<div class="mt-5 flex justify-end gap-2">
					<Button
						variant="outline"
						onclick={() => {
							showPrivacyConfirmDialog = false;
						}}
					>
						Cancel
					</Button>
					<Button onclick={confirmOpenPrivate}>Projector is paused — Open Private</Button>
				</div>
			</div>
		</div>
	{/if}
{/if}
