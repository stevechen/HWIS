<script lang="ts">
	import {
		CalendarDays,
		Check,
		ClipboardCheck,
		Clock,
		Eye,
		EyeOff,
		Flame,
		Gamepad2,
		Gift,
		History,
		Minus,
		NotebookPen,
		Paintbrush,
		PanelRightClose,
		PanelRightOpen,
		Plus,
		Settings,
		Shuffle,
		Timer,
		TriangleAlert,
		Trophy,
		Undo2,
		UserCheck,
		Users,
		UserX,
		X
	} from '@lucide/svelte';
	import { untrack } from 'svelte';
	import { SvelteMap, SvelteSet } from 'svelte/reactivity';
	import { useConvexClient } from 'convex-svelte';
	import { api } from '$convex/_generated/api';
	import type { Doc, Id } from '$convex/_generated/dataModel';
	import type { EslClassType } from '$convex/shared/esl_cohorts';
	import {
		DEFAULT_CLASSROOM_BEHAVIORS,
		DEFAULT_CLASSROOM_REWARDS,
		DEFAULT_CLASSROOM_SETTINGS,
		DEFAULT_SHORTCUT_CODES,
		computeRankings,
		computeUnconsumedMissDates,
		formatEslMonthDay,
		normalizeTeacherShortcuts,
		type ClassroomAttendance,
		type ClassroomBehaviorPolarity,
		type ClassroomRewardPreset,
		type ClassroomShortcutAction
	} from '$convex/shared/esl_classroom';
	import {
		DEFAULT_SEATING_COLS,
		DEFAULT_SEATING_ROWS,
		gridDisplayAxes,
		type SeatPlacement,
		type SeatingLayout
	} from '$convex/shared/esl_seating';
	import { studentDisplayName, type SeatingStudent } from '$lib/components/esl/seating/types';
	import { useEslQuery } from '$lib/esl/auth.svelte';
	import {
		formatShortcutKeycap,
		resolveShortcutAction,
		shouldIgnoreShortcutEvent
	} from '$lib/esl/classroom-shortcuts';
	import { taipeiDate } from '$lib/esl/time';
	import BehaviorAwardModal from './BehaviorAwardModal.svelte';
	import ClassNotesDrawer from './ClassNotesDrawer.svelte';
	import ClassSetupDialog, { type ClassSetupTab } from './ClassSetupDialog.svelte';
	import ClockTimerOverlay from './ClockTimerOverlay.svelte';
	import GamesDrawerOverlay from './GamesDrawerOverlay.svelte';
	import GroupMakerOverlay, { type ClassroomGroupTeam } from './GroupMakerOverlay.svelte';
	import RandomPickerOverlay from './RandomPickerOverlay.svelte';
	import RecentActivityModal from './RecentActivityModal.svelte';
	import RewardRedeemModal from './RewardRedeemModal.svelte';

	type ClassroomTool = 'timer' | 'picker' | 'groups' | 'games';
	type StudentId = Id<'esl_students'>;
	type SessionEntry = Doc<'esl_classroom_sessions'>['entries'][number];
	type RollCallDraftEntry = { att: ClassroomAttendance; lateAt?: number };
	type BehaviorPayload = {
		polarity: ClassroomBehaviorPolarity;
		points: number;
		behaviorId?: string;
		label: string;
		isTemp: boolean;
	};
	type SeatEffect = {
		id: number;
		kind: 'positive' | 'negative' | 'reverse' | 'redeem';
		text: string;
		sparkle: boolean;
	};
	type AwardToast = {
		id: number;
		text: string;
		polarity: 'positive' | 'negative' | 'reverse' | 'redeem';
		canUndo: boolean;
	};

	interface Props {
		classId: Id<'esl_classes'>;
		semesterId: Id<'esl_semesters'> | null;
		todayDate: string;
		externalViewingDate?: string | null;
		onViewingDateChange?: (date: string) => void;
		layout: SeatingLayout;
		seats: readonly SeatPlacement<Id<'esl_students'>>[];
		students: readonly SeatingStudent[];
		labelByStudentId: ReadonlyMap<Id<'esl_students'>, string>;
		canEdit: boolean;
		isAssignedTeacher: boolean;
		classEndedBanner?: boolean;
		isInClass?: boolean;
		scheduledLastClassDate?: string | null;
		scheduledClassDates?: readonly string[];
		className?: string;
		classType?: EslClassType;
		cohortGrade?: number;
		cohortLevel?: string | null;
		avoidGroups?: readonly { studentIds: readonly Id<'esl_students'>[] }[];
		noisyStudentIds?: readonly Id<'esl_students'>[];
		activePeriod?: number | null;
		onRequestPrivate?: () => void;
		onOpenTool?: (tool: ClassroomTool) => void;
		onResumeClass?: () => void;
	}

	let {
		classId,
		semesterId,
		todayDate,
		externalViewingDate = null,
		onViewingDateChange,
		layout,
		seats,
		students,
		labelByStudentId,
		canEdit,
		isAssignedTeacher,
		classEndedBanner = false,
		isInClass = true,
		scheduledLastClassDate = null,
		scheduledClassDates = [],
		className = '',
		classType = 'CLIL',
		cohortGrade = 7,
		cohortLevel = null,
		avoidGroups = [],
		noisyStudentIds = [],
		activePeriod = null,
		onRequestPrivate,
		onOpenTool,
		onResumeClass
	}: Props = $props();

	const SPARKLE_OFFSETS = [
		{ tx: '-26px', ty: '-22px', color: 'bg-amber-400' },
		{ tx: '28px', ty: '-20px', color: 'bg-emerald-400' },
		{ tx: '-34px', ty: '4px', color: 'bg-yellow-300' },
		{ tx: '34px', ty: '6px', color: 'bg-amber-300' },
		{ tx: '-16px', ty: '-34px', color: 'bg-emerald-300' },
		{ tx: '18px', ty: '-32px', color: 'bg-amber-400' }
	] as const;

	const TIME_FORMATTER = new Intl.DateTimeFormat('en-US', {
		timeZone: 'Asia/Taipei',
		hour: '2-digit',
		minute: '2-digit',
		hour12: false
	});

	function formatTimeHHMM(at?: number): string {
		if (!at) return '';
		const raw = TIME_FORMATTER.format(new Date(at));
		return raw.startsWith('24:') ? `00:${raw.slice(3)}` : raw;
	}

	const client = useConvexClient();

	// ── Subscriptions ───────────────────────────────────────────────────────────
	const sessionDatesQuery = useEslQuery(api.esl.classroom.listSessionDates, () =>
		semesterId && canEdit ? { classId, semesterId } : 'skip'
	);
	const settingsQuery = useEslQuery(api.esl.classroom.getSettings, () =>
		canEdit ? { classId } : 'skip'
	);
	const preferencesQuery = useEslQuery(api.esl.classroom.getTeacherPreferences, () =>
		canEdit ? {} : 'skip'
	);

	// ── Viewing date ────────────────────────────────────────────────────────────
	const effectiveToday = $derived(todayDate || taipeiDate(new Date()));
	const recordedDates = $derived(sessionDatesQuery.data ?? []);
	const resolvedLastClassDate = $derived(
		scheduledLastClassDate ?? recordedDates.find((date) => date <= effectiveToday) ?? null
	);
	let viewingDateOverride = $state<string | null>(null);
	let lastBoardClassId = $state(untrack(() => classId));
	let seatMode = $state<'regular' | 'group'>('regular');

	// Selection, paint mode, roll call & overlay state
	const selected = new SvelteSet<StudentId>();
	let paintMode = $state(false);
	let suppressHoverWhileDragging = $state(false);
	let rollCallMode = $state(false);
	let preRollCallPaintMode = $state(false);
	let rollCallDraft = $state<Record<string, RollCallDraftEntry>>({});
	let rollCallUndoStack = $state<Array<Record<string, RollCallDraftEntry>>>([]);
	let railOpen = $state(true);
	let notesDrawerOpen = $state(false);
	let setupDialogTab = $state<ClassSetupTab | null>(null);
	let behaviorModalPolarity = $state<ClassroomBehaviorPolarity | null>(null);
	let redeemModalOpen = $state(false);
	let activityDrawerOpen = $state(false);
	let activeTool = $state<ClassroomTool | null>(null);
	let pendingGameGroups = $state<readonly ClassroomGroupTeam[] | null>(null);
	let errorMessage = $state<string | null>(null);
	let statusMessage = $state<string | null>(null);
	let inFlight = $state(0);

	$effect(() => {
		if (classId !== lastBoardClassId) {
			lastBoardClassId = classId;
			viewingDateOverride = null;
			seatMode = 'regular';
			exitRollCallLocal();
		}
	});
	const defaultViewingDate = $derived(
		!isInClass && resolvedLastClassDate ? resolvedLastClassDate : effectiveToday
	);
	const viewingDate = $derived(viewingDateOverride ?? defaultViewingDate);
	const isViewingPast = $derived(viewingDate !== effectiveToday);
	const isDefaultedToPriorLastClass = $derived(
		viewingDateOverride === null &&
			!isInClass &&
			resolvedLastClassDate !== null &&
			resolvedLastClassDate < effectiveToday &&
			viewingDate === resolvedLastClassDate
	);

	$effect(() => {
		const external = externalViewingDate;
		if (!external) return;
		untrack(() => {
			if (external === viewingDate) return;
			viewingDateOverride = external;
			selected.clear();
			exitRollCallLocal();
		});
	});

	function setViewingDate(date: string) {
		if (date === viewingDate) return;
		viewingDateOverride = date;
		selected.clear();
		exitRollCallLocal();
		errorMessage = null;
		onViewingDateChange?.(date);
	}

	const sessionQuery = useEslQuery(api.esl.classroom.getSession, () =>
		canEdit ? { classId, date: viewingDate } : 'skip'
	);
	const priorQuery = useEslQuery(api.esl.classroom.getPriorSemesterSummary, () =>
		semesterId && canEdit ? { classId, semesterId, beforeDate: viewingDate } : 'skip'
	);
	const balancesQuery = useEslQuery(api.esl.classroom.getSemesterBalances, () =>
		semesterId && canEdit ? { classId, semesterId } : 'skip'
	);
	const todayNoteQuery = useEslQuery(api.esl.notes.get, () =>
		isAssignedTeacher ? { classId, date: viewingDate } : 'skip'
	);

	const hasTodayNote = $derived(Boolean(todayNoteQuery.data?.trim()));
	const nextClassDate = $derived(scheduledClassDates.find((d) => d > viewingDate) ?? null);

	const classBehaviors = $derived(settingsQuery.data?.behaviors ?? DEFAULT_CLASSROOM_BEHAVIORS);
	const hasCustomBehaviors = $derived(settingsQuery.data?.hasCustomBehaviors ?? false);
	const classRewards = $derived<readonly ClassroomRewardPreset[]>(
		settingsQuery.data?.rewards ?? DEFAULT_CLASSROOM_REWARDS
	);
	const hasCustomRewards = $derived(settingsQuery.data?.hasCustomRewards ?? false);

	const shortcuts = $derived<Record<ClassroomShortcutAction, string>>(
		normalizeTeacherShortcuts(preferencesQuery.data?.shortcuts)
	);

	function keycap(action: ClassroomShortcutAction): string {
		if (action === 'help') return 'Shift+?';
		return formatShortcutKeycap(shortcuts[action] ?? DEFAULT_SHORTCUT_CODES[action]);
	}

	// ── Settings (with optimistic projector toggles) ────────────────────────────
	type ProjectorPatch = {
		showDisruptorsOnProjector?: boolean;
		showMissBadgesOnProjector?: boolean;
	};
	let settingsOverride = $state<ProjectorPatch>({});

	const thresholdM = $derived(
		settingsQuery.data?.thresholdM ?? DEFAULT_CLASSROOM_SETTINGS.thresholdM
	);
	const thresholdW = $derived(
		settingsQuery.data?.thresholdW ?? DEFAULT_CLASSROOM_SETTINGS.thresholdW
	);
	const showDisruptors = $derived(
		settingsOverride.showDisruptorsOnProjector ??
			settingsQuery.data?.showDisruptorsOnProjector ??
			DEFAULT_CLASSROOM_SETTINGS.showDisruptorsOnProjector
	);
	const showMissBadges = $derived(
		settingsOverride.showMissBadgesOnProjector ??
			settingsQuery.data?.showMissBadgesOnProjector ??
			DEFAULT_CLASSROOM_SETTINGS.showMissBadgesOnProjector
	);

	async function saveProjectorSetting(patch: ProjectorPatch) {
		if (!canEdit) return;
		settingsOverride = { ...settingsOverride, ...patch };
		const saved = settingsQuery.data;
		const defaults = DEFAULT_CLASSROOM_SETTINGS;
		try {
			await client.mutation(api.esl.classroom.saveSettings, {
				classId,
				thresholdM: saved?.thresholdM ?? defaults.thresholdM,
				thresholdW: saved?.thresholdW ?? defaults.thresholdW,
				demeritPointCap: saved?.demeritPointCap ?? defaults.demeritPointCap,
				showDisruptorsOnProjector: showDisruptors,
				showMissBadgesOnProjector: showMissBadges,
				bellCurveMean: saved?.bellCurveMean ?? defaults.bellCurveMean,
				bellCurveSd: saved?.bellCurveSd ?? defaults.bellCurveSd,
				bellCurveMin: saved?.bellCurveMin ?? defaults.bellCurveMin,
				bellCurveMax: saved?.bellCurveMax ?? defaults.bellCurveMax,
				bellCurveWeightM: saved?.bellCurveWeightM ?? defaults.bellCurveWeightM,
				bellCurveWeightW: saved?.bellCurveWeightW ?? defaults.bellCurveWeightW,
				bellCurveWeightLate: saved?.bellCurveWeightLate ?? defaults.bellCurveWeightLate
			});
		} catch (error) {
			errorMessage = error instanceof Error ? error.message : 'Could not save projector settings.';
		} finally {
			const next: ProjectorPatch = { ...settingsOverride };
			if ('showDisruptorsOnProjector' in patch) delete next.showDisruptorsOnProjector;
			if ('showMissBadgesOnProjector' in patch) delete next.showMissBadgesOnProjector;
			settingsOverride = next;
		}
	}

	// ── Roster, session & balances ──────────────────────────────────────────────
	const activeStudents = $derived(students.filter((student) => student.status === 'active'));
	const activeStudentById = $derived(
		new Map(activeStudents.map((student): [StudentId, SeatingStudent] => [student._id, student]))
	);
	const allStudentsById = $derived(
		new Map(students.map((student): [StudentId, SeatingStudent] => [student._id, student]))
	);

	const entryByStudent = $derived(
		new Map(
			(sessionQuery.data?.entries ?? []).map((entry): [StudentId, SessionEntry] => [
				entry.studentId,
				entry
			])
		)
	);

	const semesterBalances = $derived(balancesQuery.data ?? {});

	function todayNetPoints(studentId: StudentId): number {
		const entry = entryByStudent.get(studentId);
		return (entry?.plus ?? 0) + (entry?.game ?? 0) - (entry?.minus ?? 0);
	}

	function spendablePoints(studentId: StudentId): number {
		return semesterBalances[studentId]?.spendable ?? 0;
	}

	function displayAttendanceFor(studentId: StudentId): {
		att: ClassroomAttendance | undefined;
		lateAt?: number;
	} {
		if (rollCallMode) {
			const draft = rollCallDraft[studentId];
			if (draft) return draft;
			const entry = entryByStudent.get(studentId);
			if (entry?.att) return { att: entry.att, lateAt: entry.lateAt };
			return { att: 'present' };
		}
		const entry = entryByStudent.get(studentId);
		return { att: entry?.att, lateAt: entry?.lateAt };
	}

	const missCountsByStudent = $derived.by(() => {
		const prior = priorQuery.data;
		const counts: [StudentId, { m: number; w: number }][] = [];
		for (const student of activeStudents) {
			const entry = entryByStudent.get(student._id);
			const bookDates = [
				...(prior?.noBookDatesByStudent[student._id] ?? []),
				...(entry?.noBook ? [viewingDate] : [])
			];
			const hwDates = [
				...(prior?.noHwDatesByStudent[student._id] ?? []),
				...(entry?.noHw ? [viewingDate] : [])
			];
			const m = computeUnconsumedMissDates(
				bookDates,
				new Set(prior?.consumedBookDatesByStudent[student._id] ?? [])
			).length;
			const w = computeUnconsumedMissDates(
				hwDates,
				new Set(prior?.consumedHwDatesByStudent[student._id] ?? [])
			).length;
			if (m > 0 || w > 0) counts.push([student._id, { m, w }]);
		}
		return new Map(counts);
	});

	const rankingEntries = $derived(
		activeStudents.map((student) => ({
			studentId: student._id,
			name: studentDisplayName(student, labelByStudentId),
			netPoints: todayNetPoints(student._id)
		}))
	);
	const topPerformers = $derived(computeRankings(rankingEntries, 'positive'));
	const disruptors = $derived(computeRankings(rankingEntries, 'negative'));

	const lastClass = $derived(priorQuery.data?.mostRecentPrior ?? null);
	const absentLastClassNames = $derived(
		(lastClass?.absentStudentIds ?? []).map((id) => {
			const student = students.find((candidate) => candidate._id === id);
			return student ? studentDisplayName(student, labelByStudentId) : 'Former student';
		})
	);

	const attendanceCounts = $derived.by(() => {
		let present = 0;
		let late = 0;
		let excusedLate = 0;
		let absent = 0;
		for (const student of activeStudents) {
			const att = displayAttendanceFor(student._id).att;
			if (att === 'present') present++;
			else if (att === 'late') late++;
			else if (att === 'excused_late') excusedLate++;
			else if (att === 'absent') absent++;
		}
		return {
			present,
			late,
			excusedLate,
			absent,
			unmarked: activeStudents.length - present - late - excusedLate - absent
		};
	});

	const sessionBehaviorEvents = $derived(sessionQuery.data?.behaviorEvents ?? []);
	const sessionRedemptionEvents = $derived(sessionQuery.data?.redemptionEvents ?? []);
	const activeActivityCount = $derived(
		sessionBehaviorEvents.filter((ev) => ev.reversedAt === undefined).length +
			sessionRedemptionEvents.filter((ev) => ev.reversedAt === undefined).length
	);

	// ── Session date dropdown ──────────────────────────────────────────────────
	const dateOptions = $derived.by(() => {
		const unique = [effectiveToday, viewingDate, ...recordedDates];
		if (resolvedLastClassDate) unique.push(resolvedLastClassDate);
		const dates = [...new Set(unique)].sort((a, b) => b.localeCompare(a));
		return dates.map((date) => {
			const formatted = formatEslMonthDay(date);
			let label: string;
			if (date === resolvedLastClassDate && date === effectiveToday) {
				label = `Last class · Today · ${formatted}`;
			} else if (date === resolvedLastClassDate) {
				label = `Last class · ${formatted}`;
			} else if (date === effectiveToday) {
				label = `Today · ${formatted}`;
			} else {
				label = `${date < effectiveToday ? 'Past' : 'Upcoming'} · ${formatted}`;
			}
			return { date, label };
		});
	});
	const previousDate = $derived(
		recordedDates.find((date) => date < viewingDate) ?? lastClass?.date ?? null
	);

	// ── Seat grid geometry (Regular vs Group seats) ────────────────────────────
	const cols = $derived(layout.kind === 'grid' ? layout.cols : DEFAULT_SEATING_COLS);
	const rows = $derived(layout.kind === 'grid' ? layout.rows : DEFAULT_SEATING_ROWS);
	const axes = $derived(gridDisplayAxes('teacher', cols, rows));

	const savedSessionGroups = $derived(sessionQuery.data?.groups ?? null);
	const activeGroupSeats = $derived(savedSessionGroups?.seats ?? []);
	const hasGroupSeats = $derived(activeGroupSeats.length > 0);
	const effectiveSeatMode = $derived<'regular' | 'group'>(
		hasGroupSeats && seatMode === 'group' ? 'group' : 'regular'
	);

	const groupTeamByStudentId = $derived.by(() => {
		const map = new SvelteMap<StudentId, { idx: number; team: ClassroomGroupTeam }>();
		if (!savedSessionGroups) return map;
		savedSessionGroups.teams.forEach((team, idx) => {
			for (const id of team.studentIds) {
				map.set(id, { idx, team });
			}
		});
		return map;
	});

	const displayedSeats = $derived(effectiveSeatMode === 'group' ? activeGroupSeats : seats);
	const regularVisibleSeats = $derived(
		seats.filter(
			(seat) =>
				activeStudentById.has(seat.studentId) && seat.x < cols && seat.y < rows && seat.x >= 0
		)
	);
	const visibleSeats = $derived(
		displayedSeats.filter(
			(seat) =>
				activeStudentById.has(seat.studentId) && seat.x < cols && seat.y < rows && seat.x >= 0
		)
	);
	const seatByCoord = $derived(
		new Map(
			visibleSeats.map((seat): [string, SeatPlacement<StudentId>] => [`${seat.x},${seat.y}`, seat])
		)
	);
	const seatedIds = $derived(new Set(visibleSeats.map((seat) => seat.studentId)));
	const hasSeatedStudents = $derived(visibleSeats.length > 0);
	const unseatedStudents = $derived(
		activeStudents.filter((student) => !seatedIds.has(student._id))
	);

	// ── Animations & toast ─────────────────────────────────────────────────────
	const seatEffects = new SvelteMap<StudentId, SeatEffect>();
	let effectSeq = 0;
	let toastSeq = 0;
	let awardToast = $state<AwardToast | null>(null);
	const effectTimers = new SvelteMap<StudentId, ReturnType<typeof setTimeout>>();
	let toastTimer: ReturnType<typeof setTimeout> | null = null;

	$effect(() => {
		return () => {
			for (const timer of effectTimers.values()) clearTimeout(timer);
			effectTimers.clear();
			if (toastTimer !== null) {
				clearTimeout(toastTimer);
				toastTimer = null;
			}
		};
	});

	function triggerSeatEffects(
		studentIds: readonly StudentId[],
		kind: SeatEffect['kind'],
		text: string,
		sparkle: boolean
	) {
		for (const studentId of studentIds) {
			const prevTimer = effectTimers.get(studentId);
			if (prevTimer !== undefined) clearTimeout(prevTimer);
			effectSeq += 1;
			seatEffects.set(studentId, { id: effectSeq, kind, text, sparkle });
			const timer = setTimeout(() => {
				seatEffects.delete(studentId);
				effectTimers.delete(studentId);
			}, 900);
			effectTimers.set(studentId, timer);
		}
	}

	function showToast(text: string, polarity: AwardToast['polarity'], canUndo: boolean) {
		if (toastTimer !== null) clearTimeout(toastTimer);
		toastSeq += 1;
		awardToast = { id: toastSeq, text, polarity, canUndo };
		toastTimer = setTimeout(() => {
			awardToast = null;
			toastTimer = null;
		}, 4000);
	}

	const modalTargetLabels = $derived(
		[...selected].map((id) => {
			const student = activeStudentById.get(id);
			return student ? studentDisplayName(student, labelByStudentId) : 'Student';
		})
	);

	const redeemTargets = $derived(
		[...selected].map((id) => {
			const student = activeStudentById.get(id);
			return {
				id,
				label: student ? studentDisplayName(student, labelByStudentId) : 'Student',
				balance: spendablePoints(id)
			};
		})
	);

	const effectiveGameGroups = $derived(pendingGameGroups ?? savedSessionGroups?.teams ?? null);
	const toolStudents = $derived(
		activeStudents.map((student) => ({
			id: student._id,
			label: studentDisplayName(student, labelByStudentId),
			isAbsent: entryByStudent.get(student._id)?.att === 'absent',
			points: spendablePoints(student._id)
		}))
	);

	let painting = false;
	let paintAdd = true;

	const canAct = $derived(canEdit && semesterId !== null);
	const selectedCount = $derived(selected.size);

	function toggleSelected(studentId: StudentId) {
		if (selected.has(studentId)) selected.delete(studentId);
		else selected.add(studentId);
	}

	function applyPaint(studentId: StudentId) {
		if (paintAdd) selected.add(studentId);
		else selected.delete(studentId);
	}

	function handleSeatClick(event: MouseEvent, studentId: StudentId) {
		if (paintMode && event.detail !== 0) return;
		toggleSelected(studentId);
	}

	function handleSeatPointerDown(event: PointerEvent, studentId: StudentId) {
		if (!paintMode) {
			suppressHoverWhileDragging = true;
			return;
		}
		event.preventDefault();
		const target = event.currentTarget;
		if (target instanceof Element && target.hasPointerCapture(event.pointerId)) {
			target.releasePointerCapture(event.pointerId);
		}
		painting = true;
		paintAdd = !selected.has(studentId);
		applyPaint(studentId);
	}

	function handleGridPointerMove(event: PointerEvent) {
		if (!painting) return;
		const element = document.elementFromPoint(event.clientX, event.clientY);
		const card = element?.closest<HTMLElement>('[data-paint-student-id]');
		const id = card?.dataset.paintStudentId;
		if (!id) return;
		const student = activeStudents.find((candidate) => candidate._id === id);
		if (student) applyPaint(student._id);
	}

	function stopPainting() {
		painting = false;
		suppressHoverWhileDragging = false;
	}

	function selectAllNonAbsent() {
		for (const student of activeStudents) {
			const att = displayAttendanceFor(student._id).att;
			if (att !== 'absent') selected.add(student._id);
		}
	}

	function newOpId(): string {
		if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
			return crypto.randomUUID();
		}
		return `op-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
	}

	// ── In-place Roll Call mode ────────────────────────────────────────────────
	function enterRollCall() {
		if (!canAct || rollCallMode) return;
		preRollCallPaintMode = paintMode;
		paintMode = true;
		const nextDraft: Record<string, RollCallDraftEntry> = {};
		for (const student of activeStudents) {
			const existing = entryByStudent.get(student._id);
			if (existing?.att) {
				nextDraft[student._id] = {
					att: existing.att,
					...(existing.lateAt !== undefined ? { lateAt: existing.lateAt } : {})
				};
			} else {
				nextDraft[student._id] = { att: 'present' };
			}
		}
		rollCallDraft = nextDraft;
		rollCallUndoStack = [];
		selected.clear();
		rollCallMode = true;
	}

	function exitRollCallLocal() {
		if (!rollCallMode) return;
		rollCallMode = false;
		paintMode = preRollCallPaintMode;
		rollCallDraft = {};
		rollCallUndoStack = [];
		selected.clear();
	}

	function applyRollCallStatus(status: ClassroomAttendance) {
		if (!rollCallMode || selected.size === 0) return;
		rollCallUndoStack = [...rollCallUndoStack.slice(-19), { ...rollCallDraft }];
		const now = Date.now();
		const nextDraft: Record<string, RollCallDraftEntry> = { ...rollCallDraft };
		for (const id of selected) {
			const prev = nextDraft[id];
			if (status === 'late' || status === 'excused_late') {
				nextDraft[id] = {
					att: status,
					lateAt: prev?.att === 'late' || prev?.att === 'excused_late' ? (prev.lateAt ?? now) : now
				};
			} else {
				nextDraft[id] = { att: status };
			}
		}
		rollCallDraft = nextDraft;
		selected.clear();
	}

	function undoRollCall() {
		if (!rollCallMode || rollCallUndoStack.length === 0) return;
		const prev = rollCallUndoStack[rollCallUndoStack.length - 1];
		rollCallUndoStack = rollCallUndoStack.slice(0, -1);
		rollCallDraft = prev;
	}

	async function commitRollCall() {
		if (!canAct || !semesterId || !rollCallMode) return;
		errorMessage = null;
		inFlight++;
		try {
			const updates = activeStudents.map((student) => {
				const draft = rollCallDraft[student._id] ?? { att: 'present' as const };
				return {
					studentId: student._id,
					att: draft.att,
					...(draft.lateAt !== undefined ? { lateAt: draft.lateAt } : {})
				};
			});
			await client.mutation(api.esl.classroom.saveRollCall, {
				classId,
				semesterId,
				date: viewingDate,
				opId: newOpId(),
				updates
			});
			showToast('Roll call saved', 'reverse', true);
			exitRollCallLocal();
		} catch (error) {
			errorMessage = error instanceof Error ? error.message : 'Could not save roll call.';
		} finally {
			inFlight--;
		}
	}

	// ── Behaviors & Redemptions ────────────────────────────────────────────────
	function formatAwardSummary(
		studentIds: readonly StudentId[],
		points: number,
		polarity: ClassroomBehaviorPolarity,
		label: string,
		skippedCount = 0
	): string {
		if (polarity === 'negative' && !showDisruptors) {
			return 'Score updated';
		}
		const sign = polarity === 'positive' ? '+' : '−';
		let base: string;
		if (studentIds.length === 1) {
			const student = allStudentsById.get(studentIds[0]);
			const name = student ? studentDisplayName(student, labelByStudentId) : 'Student';
			base = `${name} ${sign}${points} · ${label}`;
		} else {
			base = `${studentIds.length} students ${sign}${points} · ${label}`;
		}
		return skippedCount > 0 ? `${base} · ${skippedCount} already marked today` : base;
	}

	async function handleAwardBehavior(
		studentIds: readonly StudentId[],
		payload: BehaviorPayload,
		options: { closeModal?: boolean; clearSelection?: boolean } = {}
	) {
		if (!canAct || !semesterId || studentIds.length === 0) return;
		errorMessage = null;
		inFlight++;
		try {
			const result = await client.mutation(api.esl.classroom.awardBehavior, {
				classId,
				semesterId,
				date: viewingDate,
				opId: newOpId(),
				studentIds: [...studentIds],
				polarity: payload.polarity,
				points: payload.points,
				...(payload.behaviorId ? { behaviorId: payload.behaviorId } : {}),
				label: payload.label,
				isTemp: payload.isTemp
			});
			const resolvedLabel = result?.label ?? payload.label;
			const skippedIds = result?.skippedStudentIds ?? [];
			const appliedIds = studentIds.filter((id) => !skippedIds.includes(id));

			if (appliedIds.length === 0 && skippedIds.length > 0) {
				const skipMsg = `${skippedIds.length} already marked ${resolvedLabel} today — skipped`;
				statusMessage = skipMsg;
				showToast(skipMsg, 'reverse', false);
			} else {
				const sign = payload.polarity === 'positive' ? '+' : '−';
				const summary = formatAwardSummary(
					appliedIds,
					payload.points,
					payload.polarity,
					resolvedLabel,
					skippedIds.length
				);
				statusMessage = summary;
				showToast(summary, payload.polarity, true);
				triggerSeatEffects(
					appliedIds,
					payload.polarity,
					payload.polarity === 'negative' && !showDisruptors ? '−' : `${sign}${payload.points}`,
					payload.polarity === 'positive' && payload.points >= 3
				);
			}
			if (options.closeModal) behaviorModalPolarity = null;
			if (options.clearSelection) selected.clear();
		} catch (error) {
			errorMessage = error instanceof Error ? error.message : 'Could not save that behavior award.';
			throw error;
		} finally {
			inFlight--;
		}
	}

	async function handleRedeemReward(
		studentIds: readonly StudentId[],
		payload: { points: number; rewardId?: string; label: string; isTemp: boolean }
	) {
		if (!canAct || !semesterId || studentIds.length === 0) return;
		errorMessage = null;
		inFlight++;
		try {
			const result = await client.mutation(api.esl.classroom.redeemReward, {
				classId,
				semesterId,
				date: viewingDate,
				opId: newOpId(),
				studentIds: [...studentIds],
				points: payload.points,
				...(payload.rewardId ? { rewardId: payload.rewardId } : {}),
				label: payload.label,
				isTemp: payload.isTemp
			});
			const resolvedLabel = result?.label ?? payload.label;
			const summary =
				studentIds.length === 1
					? `${studentDisplayName(allStudentsById.get(studentIds[0]) ?? activeStudents[0], labelByStudentId)} redeemed −${payload.points} · ${resolvedLabel}`
					: `${studentIds.length} students redeemed −${payload.points} · ${resolvedLabel}`;
			statusMessage = summary;
			showToast(summary, 'redeem', true);
			triggerSeatEffects(studentIds, 'redeem', `−${payload.points}`, false);
			redeemModalOpen = false;
			selected.clear();
		} catch (error) {
			errorMessage = error instanceof Error ? error.message : 'Could not redeem points.';
		} finally {
			inFlight--;
		}
	}

	async function undoLast() {
		if (!canAct) return;
		errorMessage = null;
		inFlight++;
		try {
			const result = await client.mutation(api.esl.classroom.undoLastOp, {
				classId,
				date: viewingDate
			});
			if (result.undone) {
				const description = result.description ?? 'last action';
				statusMessage = `Undid ${description}`;
				showToast(`Undid ${description}`, 'reverse', false);
				if (Array.isArray(result.studentIds) && result.studentIds.length > 0) {
					triggerSeatEffects(result.studentIds, 'reverse', '↩', false);
				}
			} else {
				statusMessage = 'Nothing to undo';
				awardToast = null;
			}
		} catch (error) {
			errorMessage = error instanceof Error ? error.message : 'Could not undo.';
		} finally {
			inFlight--;
		}
	}

	async function handleReverseEvent(eventId: string) {
		if (!canAct) return;
		errorMessage = null;
		inFlight++;
		try {
			const result = await client.mutation(api.esl.classroom.reverseBehaviorEvent, {
				classId,
				date: viewingDate,
				eventId
			});
			if (result.reversed) {
				const summary = `Reversed ${result.polarity === 'positive' ? '+' : '−'}${result.points} · ${result.label}`;
				statusMessage = summary;
				showToast(summary, 'reverse', false);
				triggerSeatEffects([result.studentId], 'reverse', '↩', false);
			}
		} catch (error) {
			errorMessage = error instanceof Error ? error.message : 'Could not reverse that award.';
		} finally {
			inFlight--;
		}
	}

	async function handleReverseRedemption(eventId: string) {
		if (!canAct) return;
		errorMessage = null;
		inFlight++;
		try {
			const result = await client.mutation(api.esl.classroom.reverseRedemptionEvent, {
				classId,
				date: viewingDate,
				eventId
			});
			if (result.reversed) {
				const summary = `Refunded ${result.points} · ${result.label}`;
				statusMessage = summary;
				showToast(summary, 'reverse', false);
				triggerSeatEffects([result.studentId], 'reverse', `+${result.points}`, false);
			}
		} catch (error) {
			errorMessage = error instanceof Error ? error.message : 'Could not refund redemption.';
		} finally {
			inFlight--;
		}
	}

	function openTool(tool: ClassroomTool) {
		activeTool = activeTool === tool ? null : tool;
		if (tool !== 'games') pendingGameGroups = null;
		onOpenTool?.(tool);
	}

	// ── Zhuyin-safe global keyboard handler ────────────────────────────────────
	function handleWindowKeydown(event: KeyboardEvent) {
		if (
			behaviorModalPolarity !== null ||
			redeemModalOpen ||
			setupDialogTab !== null ||
			activityDrawerOpen ||
			activeTool !== null
		) {
			return;
		}
		const target = event.target instanceof HTMLElement ? event.target : null;
		if (
			shouldIgnoreShortcutEvent({
				target,
				ctrlKey: event.ctrlKey,
				metaKey: event.metaKey,
				altKey: event.altKey
			})
		) {
			return;
		}

		// Scoped Roll Call shortcuts: A Absent, L Late, E Excused Late, P Present, Z Undo, Esc Cancel.
		if (rollCallMode) {
			if (event.code === 'Escape') {
				exitRollCallLocal();
			} else if (event.code === 'KeyA') {
				applyRollCallStatus('absent');
			} else if (event.code === 'KeyL') {
				applyRollCallStatus('late');
			} else if (event.code === 'KeyE') {
				applyRollCallStatus('excused_late');
			} else if (event.code === 'KeyP') {
				applyRollCallStatus('present');
			} else if (event.code === 'KeyZ') {
				undoRollCall();
			} else {
				return;
			}
			event.preventDefault();
			return;
		}

		const action = resolveShortcutAction(shortcuts, event.code, event.shiftKey);
		if (!action) return;

		switch (action) {
			case 'escape':
				if (notesDrawerOpen) notesDrawerOpen = false;
				else if (selected.size > 0) selected.clear();
				else return;
				break;
			case 'plus':
				if (!canAct || selected.size === 0) return;
				behaviorModalPolarity = 'positive';
				break;
			case 'minus':
				if (!canAct || selected.size === 0) return;
				behaviorModalPolarity = 'negative';
				break;
			case 'redeem':
				if (!canAct || selected.size === 0) return;
				redeemModalOpen = true;
				break;
			case 'rollCall':
				if (!canAct) return;
				enterRollCall();
				break;
			case 'selectAll':
				if (!canAct) return;
				selectAllNonAbsent();
				break;
			case 'undo':
				if (!canAct) return;
				void undoLast();
				break;
			case 'clear':
				selected.clear();
				break;
			case 'timer':
			case 'groups':
			case 'picker':
			case 'games':
				openTool(action);
				break;
			case 'notes':
				notesDrawerOpen = !notesDrawerOpen;
				break;
			case 'rail':
				railOpen = !railOpen;
				break;
			case 'help':
				setupDialogTab = 'shortcuts';
				break;
			default:
				return;
		}
		event.preventDefault();
	}

	const TOOL_BUTTONS: readonly { tool: ClassroomTool; label: string }[] = [
		{ tool: 'timer', label: 'Timer' },
		{ tool: 'groups', label: 'Groups' },
		{ tool: 'picker', label: 'Picker' },
		{ tool: 'games', label: 'Games' }
	];
</script>

<svelte:window
	onkeydown={handleWindowKeydown}
	onpointerup={stopPainting}
	onpointercancel={stopPainting}
/>

{#snippet toolIcon(tool: ClassroomTool)}
	{#if tool === 'timer'}
		<Timer class="size-4" aria-hidden="true" />
	{:else if tool === 'groups'}
		<Users class="size-4" aria-hidden="true" />
	{:else if tool === 'picker'}
		<Shuffle class="size-4" aria-hidden="true" />
	{:else}
		<Gamepad2 class="size-4" aria-hidden="true" />
	{/if}
{/snippet}

{#snippet kbd(label: string)}
	<kbd
		class="hidden rounded border border-current/30 px-1 font-mono text-[10px] leading-4 opacity-70 sm:inline"
		>{label}</kbd
	>
{/snippet}

{#snippet seatCard(student: SeatingStudent, compact: boolean)}
	{@const attState = displayAttendanceFor(student._id)}
	{@const lateTime = formatTimeHHMM(attState.lateAt)}
	{@const balance = spendablePoints(student._id)}
	{@const misses = missCountsByStudent.get(student._id)}
	{@const isSelected = selected.has(student._id)}
	{@const name = studentDisplayName(student, labelByStudentId)}
	{@const effect = seatEffects.get(student._id)}
	{@const groupInfo =
		effectiveSeatMode === 'group' ? groupTeamByStudentId.get(student._id) : undefined}
	<div class="relative size-full overflow-visible">
		<button
			type="button"
			draggable="false"
			style:border-color={groupInfo && !isSelected && !effect ? groupInfo.team.color : undefined}
			class={[
				'bg-card focus-visible:ring-ring relative flex size-full touch-manipulation flex-col justify-between gap-1 rounded-lg border text-left transition select-none focus:outline-none focus-visible:ring-2',
				compact ? 'min-h-14 min-w-28 px-2 py-1.5' : 'min-h-20 p-2',
				isSelected
					? 'border-primary bg-primary/10 ring-primary ring-2'
					: suppressHoverWhileDragging
						? 'border-border'
						: 'border-border hover:border-primary/50',
				attState.att === 'absent' && 'opacity-45',
				effect?.kind === 'positive' && 'animate-seat-positive-hit z-10 border-emerald-500',
				effect?.kind === 'negative' && 'animate-seat-negative-hit z-10 border-rose-500',
				effect?.kind === 'redeem' && 'animate-seat-reverse-hit z-10 border-amber-500',
				effect?.kind === 'reverse' && 'animate-seat-reverse-hit border-slate-400'
			]}
			aria-pressed={isSelected}
			aria-label={`${name}${attState.att ? `, ${attState.att === 'excused_late' ? 'excused late' : attState.att}` : ''}${lateTime ? ` at ${lateTime}` : ''}${balance !== 0 ? `, ${balance} points` : ''}`}
			data-paint-student-id={student._id}
			data-attendance={attState.att ?? 'unmarked'}
			data-seat-effect={effect?.kind ?? ''}
			data-hover-suppressed={suppressHoverWhileDragging ? 'true' : 'false'}
			onclick={(event) => handleSeatClick(event, student._id)}
			onpointerdown={(event) => handleSeatPointerDown(event, student._id)}
		>
			<span class="flex items-center justify-between gap-1">
				<span class="flex items-center gap-1">
					{#if attState.att === 'late'}
						<span
							class="rounded-full bg-amber-100 px-1.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-900 dark:text-amber-100"
							title={lateTime ? `Late at ${lateTime}` : 'Late'}
							data-testid={`seat-late.${student._id}`}
						>
							Late
						</span>
						{#if rollCallMode && lateTime}
							<span class="font-mono text-[10px] text-amber-700 tabular-nums dark:text-amber-300">
								{lateTime}
							</span>
						{/if}
					{:else if attState.att === 'excused_late'}
						<span
							class="rounded-full bg-sky-100 px-1.5 text-[10px] font-semibold text-sky-800 dark:bg-sky-900 dark:text-sky-100"
							title={lateTime ? `Excused late at ${lateTime}` : 'Excused late'}
							data-testid={`seat-late.${student._id}`}
						>
							Late
						</span>
						{#if rollCallMode && lateTime}
							<span class="font-mono text-[10px] text-sky-700 tabular-nums dark:text-sky-300">
								{lateTime}
							</span>
						{/if}
					{:else if attState.att === 'absent'}
						<span class="text-muted-foreground text-[10px] font-semibold uppercase">Absent</span>
					{:else}
						<span
							class={[
								'size-2 rounded-full',
								attState.att === 'present' ? 'bg-emerald-500' : 'bg-muted-foreground/30'
							]}
							aria-hidden="true"
						></span>
					{/if}
				</span>

				<span class="flex items-center gap-1">
					{#if groupInfo}
						<span
							class="rounded px-1 text-[10px] font-bold text-white"
							style:background-color={groupInfo.team.color}
						>
							T{groupInfo.idx + 1}
						</span>
					{/if}
					{#if balance !== 0}
						<span
							data-testid={`seat-balance.${student._id}`}
							class={[
								'rounded-full px-1.5 text-xs font-bold tabular-nums',
								balance > 0
									? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-100'
									: 'bg-rose-100 text-rose-800 dark:bg-rose-900 dark:text-rose-100',
								effect && 'animate-badge-bump'
							]}>{balance > 0 ? `${balance}` : balance}</span
						>
					{/if}
				</span>
			</span>
			<span
				class={[
					'truncate font-semibold',
					compact ? 'text-sm' : 'text-base lg:text-lg',
					attState.att === 'absent' && 'line-through'
				]}>{name}</span
			>
			{#if showMissBadges && misses}
				<span class="flex gap-1">
					{#if misses.m > 0}
						<span
							class={[
								'rounded px-1 text-[10px] font-bold',
								misses.m >= thresholdM
									? 'animate-pulse bg-red-600 text-white'
									: 'bg-orange-100 text-orange-800 dark:bg-orange-900 dark:text-orange-100'
							]}
							title="Unconsumed no-book marks">M{misses.m}</span
						>
					{/if}
					{#if misses.w > 0}
						<span
							class={[
								'rounded px-1 text-[10px] font-bold',
								misses.w >= thresholdW
									? 'animate-pulse bg-red-600 text-white'
									: 'bg-violet-100 text-violet-800 dark:bg-violet-900 dark:text-violet-100'
							]}
							title="Unconsumed no-homework marks">W{misses.w}</span
						>
					{/if}
				</span>
			{/if}
		</button>

		{#if effect}
			{#key effect.id}
				<div
					class="pointer-events-none absolute top-1/2 left-1/2 z-30"
					aria-hidden="true"
					data-testid={`seat-pop.${student._id}`}
				>
					{#if effect.sparkle}
						{#each SPARKLE_OFFSETS as offset, idx (idx)}
							<span
								class={[
									'animate-sparkle-burst absolute top-0 left-0 size-2 rounded-full shadow-xs',
									offset.color
								]}
								style={`--tx: ${offset.tx}; --ty: ${offset.ty};`}
							></span>
						{/each}
					{/if}
					<span
						class={[
							'animate-score-float inline-flex items-center rounded-full px-2 py-0.5 text-sm font-black whitespace-nowrap shadow-lg',
							effect.kind === 'positive'
								? 'bg-emerald-600 text-white ring-2 ring-amber-300'
								: effect.kind === 'negative'
									? 'bg-rose-600 text-white'
									: effect.kind === 'redeem'
										? 'bg-amber-600 text-white'
										: 'bg-slate-700 text-white'
						]}
					>
						{effect.text}
					</span>
				</div>
			{/key}
		{/if}
	</div>
{/snippet}

<div class="flex min-h-0 flex-1 flex-col gap-3" data-testid="classroom.live-board">
	<!-- Top bar -->
	<div class="flex flex-wrap items-center gap-2">
		<label class="flex items-center gap-2 text-sm">
			<CalendarDays class="text-muted-foreground size-4" aria-hidden="true" />
			<select
				class="border-input bg-background h-9 rounded-md border px-2 text-sm"
				aria-label="Class session date"
				data-testid="classroom.session-date"
				value={viewingDate}
				onchange={(event) => setViewingDate(event.currentTarget.value)}
			>
				{#each dateOptions as option (option.date)}
					<option value={option.date}>{option.label}</option>
				{/each}
			</select>
		</label>

		{#if canAct}
			<button
				type="button"
				class={[
					'inline-flex h-9 items-center gap-1.5 rounded-md border px-3 text-sm font-medium tabular-nums transition-colors',
					rollCallMode
						? 'border-emerald-600 bg-emerald-600 text-white'
						: 'border-border hover:bg-muted'
				]}
				onclick={() => (rollCallMode ? exitRollCallLocal() : enterRollCall())}
				data-testid="classroom.roll-call-trigger"
			>
				<ClipboardCheck class="size-4" aria-hidden="true" />
				<span>Roll Call</span>
				{@render kbd(keycap('rollCall'))}
				<span class="text-xs opacity-80" data-testid="classroom.attendance-summary">
					{attendanceCounts.present}P
					{#if attendanceCounts.late > 0}· {attendanceCounts.late}L{/if}
					{#if attendanceCounts.excusedLate > 0}· {attendanceCounts.excusedLate}E{/if}
					{#if attendanceCounts.absent > 0}· {attendanceCounts.absent}A{/if}
				</span>
			</button>
		{/if}

		{#if hasGroupSeats}
			<div
				class="bg-muted inline-flex rounded-lg p-0.5 text-xs font-semibold"
				role="group"
				aria-label="Seating layout mode"
				data-testid="classroom.seat-mode-toggle"
			>
				<button
					type="button"
					aria-pressed={effectiveSeatMode === 'regular'}
					data-testid="classroom.seat-mode.regular"
					class={[
						'rounded-md px-2.5 py-1.5 transition-colors',
						effectiveSeatMode === 'regular'
							? 'bg-background text-foreground shadow-xs'
							: 'text-muted-foreground hover:text-foreground'
					]}
					onclick={() => (seatMode = 'regular')}
				>
					Regular
				</button>
				<button
					type="button"
					aria-pressed={effectiveSeatMode === 'group'}
					data-testid="classroom.seat-mode.group"
					class={[
						'rounded-md px-2.5 py-1.5 transition-colors',
						effectiveSeatMode === 'group'
							? 'bg-background text-foreground shadow-xs'
							: 'text-muted-foreground hover:text-foreground'
					]}
					onclick={() => (seatMode = 'group')}
				>
					Group
				</button>
			</div>
		{/if}

		<div class="ml-auto flex flex-wrap items-center gap-2">
			{#if canAct}
				<span class="text-muted-foreground text-sm" aria-live="polite">
					{selectedCount} selected
				</span>
				{#if !rollCallMode}
					<button
						type="button"
						class="border-border hover:bg-muted inline-flex h-9 items-center gap-1 rounded-md border px-3 text-sm"
						onclick={selectAllNonAbsent}
						data-testid="classroom.select-all"
					>
						Select all {@render kbd(keycap('selectAll'))}
					</button>
				{/if}
				<button
					type="button"
					class="border-border hover:bg-muted inline-flex h-9 items-center gap-1 rounded-md border px-3 text-sm disabled:opacity-50"
					disabled={selectedCount === 0}
					onclick={() => selected.clear()}
					data-testid="classroom.clear-selection"
				>
					Clear {@render kbd(keycap('clear'))}
				</button>
				<button
					type="button"
					class={[
						'inline-flex h-9 items-center gap-1 rounded-md border px-3 text-sm',
						paintMode
							? 'border-primary bg-primary text-primary-foreground'
							: 'border-border hover:bg-muted'
					]}
					title="Drag across seats to select multiple students"
					aria-pressed={paintMode}
					onclick={() => (paintMode = !paintMode)}
					data-testid="classroom.paint-mode"
				>
					<Paintbrush class="size-4" aria-hidden="true" /> Drag Select
				</button>
			{/if}
			<button
				type="button"
				class="border-border hover:bg-muted inline-flex h-9 items-center gap-1 rounded-md border px-3 text-sm"
				aria-pressed={railOpen}
				aria-label={railOpen ? 'Hide side rail' : 'Show side rail'}
				onclick={() => (railOpen = !railOpen)}
				data-testid="classroom.rail-toggle"
			>
				{#if railOpen}
					<PanelRightClose class="size-4" aria-hidden="true" />
				{:else}
					<PanelRightOpen class="size-4" aria-hidden="true" />
				{/if}
				{@render kbd(keycap('rail'))}
			</button>
		</div>
	</div>

	<!-- Banners -->
	{#if rollCallMode}
		<div
			class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-400 bg-emerald-50 px-4 py-2 text-sm text-emerald-950 dark:border-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-100"
			role="status"
			data-testid="classroom.roll-call-banner"
		>
			<span class="font-medium">
				Roll Call mode — Drag Select is on. Unmarked students preview as Present until you click
				<strong>Done</strong>.
			</span>
			<span class="text-xs opacity-80">
				Select seats then press <kbd class="font-mono">A</kbd> Absent ·
				<kbd class="font-mono">L</kbd>
				Late · <kbd class="font-mono">E</kbd> Excused · <kbd class="font-mono">P</kbd> Present
			</span>
		</div>
	{:else if isViewingPast}
		<div
			class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100"
			role="status"
			data-testid="classroom.past-banner"
		>
			<span class="font-medium">
				{#if isDefaultedToPriorLastClass}
					Off-class · Defaulted to last class ({formatEslMonthDay(viewingDate)})
				{:else}
					Viewing past class · {formatEslMonthDay(viewingDate)}
				{/if}
			</span>
			<button
				type="button"
				class="rounded-md bg-amber-600 px-3 py-1 text-sm font-medium text-white hover:bg-amber-700"
				onclick={() => setViewingDate(effectiveToday)}
				data-testid="classroom.return-today"
			>
				{isDefaultedToPriorLastClass ? 'Switch to Today' : 'Return to Today'}
			</button>
		</div>
	{:else if classEndedBanner}
		<div
			class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-300 bg-sky-50 px-4 py-2 text-sm text-sky-900 dark:border-sky-700 dark:bg-sky-950 dark:text-sky-100"
			role="status"
			data-testid="classroom.ended-banner"
		>
			<span class="font-medium"
				>Period ended — staying on safe screen (Grades were NOT auto-opened)</span
			>
			<span class="flex gap-2">
				{#if onRequestPrivate}
					<button
						type="button"
						class="rounded-md bg-sky-600 px-3 py-1 text-sm font-medium text-white hover:bg-sky-700"
						onclick={onRequestPrivate}
						data-testid="classroom.open-private">Open Private Grades</button
					>
				{/if}
				{#if onResumeClass}
					<button
						type="button"
						class="rounded-md border border-sky-400 px-3 py-1 text-sm hover:bg-sky-100 dark:hover:bg-sky-900"
						onclick={onResumeClass}
						data-testid="classroom.resume">Resume</button
					>
				{/if}
			</span>
		</div>
	{/if}

	{#if errorMessage}
		<div
			class="border-destructive/40 bg-destructive/10 text-destructive flex items-center justify-between gap-2 rounded-lg border px-4 py-2 text-sm"
			role="alert"
			data-testid="classroom.action-error"
		>
			<span class="flex items-center gap-2">
				<TriangleAlert class="size-4" aria-hidden="true" />{errorMessage}
			</span>
			<button
				type="button"
				class="hover:bg-destructive/10 inline-flex size-7 items-center justify-center rounded"
				aria-label="Dismiss error"
				onclick={() => (errorMessage = null)}
			>
				<X class="size-4" aria-hidden="true" />
			</button>
		</div>
	{/if}

	{#if canEdit && !semesterId}
		<p class="text-muted-foreground text-sm" data-testid="classroom.no-semester">
			No semester covers this date — attendance and points are read-only.
		</p>
	{/if}

	<!-- 78/22 split -->
	<div
		class={[
			'grid min-h-0 flex-1 gap-3',
			railOpen && 'lg:grid-cols-[minmax(0,78fr)_minmax(15rem,22fr)]'
		]}
	>
		<div class="flex min-w-0 flex-col gap-3">
			<div
				class={[
					'border-border bg-muted/30 flex flex-col gap-2 rounded-xl border p-3',
					paintMode ? 'touch-none' : 'touch-manipulation'
				]}
				data-testid="seat-grid.classroom"
				data-blackboard="bottom"
				data-seat-mode={effectiveSeatMode}
				onpointermove={handleGridPointerMove}
				role="group"
				aria-label="Seating chart, teacher view"
			>
				{#if hasSeatedStudents}
					<div
						class="grid gap-2"
						style:grid-template-columns={`auto repeat(${cols}, minmax(0, 1fr))`}
					>
						{#each axes.rowIndices as y (y)}
							<div
								class="bg-muted text-muted-foreground flex items-center justify-center self-stretch rounded-md px-1.5 text-xs font-semibold"
								aria-hidden="true"
							>
								R{y + 1}
							</div>
							{#each axes.colIndices as x (x)}
								{@const seat = seatByCoord.get(`${x},${y}`)}
								{@const student = seat ? activeStudentById.get(seat.studentId) : undefined}
								<div data-testid={`seat-cell.${y}.${x}`} data-student-id={student?._id ?? ''}>
									{#if student}
										{@render seatCard(student, false)}
									{:else}
										<div
											class="border-border/60 size-full min-h-20 rounded-lg border border-dashed"
											aria-hidden="true"
										></div>
									{/if}
								</div>
							{/each}
						{/each}
					</div>
				{:else}
					<div class="grid grid-cols-[repeat(auto-fill,minmax(8rem,1fr))] gap-2">
						{#each activeStudents as student (student._id)}
							<div data-student-id={student._id}>
								{@render seatCard(student, false)}
							</div>
						{:else}
							<p class="text-muted-foreground col-span-full py-8 text-center text-sm">
								No active students in this class.
							</p>
						{/each}
					</div>
				{/if}
				<div
					class="rounded-md bg-emerald-900 py-1.5 text-center text-xs font-semibold tracking-widest text-emerald-50 uppercase dark:bg-emerald-950"
					data-testid="seat-grid.blackboard"
				>
					Blackboard
				</div>
			</div>

			{#if hasSeatedStudents && unseatedStudents.length > 0}
				<div
					class={[
						'border-border flex flex-wrap items-center gap-2 rounded-lg border border-dashed p-2',
						paintMode ? 'touch-none' : 'touch-manipulation'
					]}
					data-testid="seating.classroom-unseated"
					onpointermove={handleGridPointerMove}
					role="group"
					aria-label="Unseated students"
				>
					<span class="text-muted-foreground text-xs font-semibold uppercase">Unseated</span>
					{#each unseatedStudents as student (student._id)}
						<div data-testid={`classroom-unseated.${student._id}`}>
							{@render seatCard(student, true)}
						</div>
					{/each}
				</div>
			{/if}
		</div>

		{#if railOpen}
			<aside
				class="flex min-w-0 flex-col gap-3"
				aria-label="Class insights"
				data-testid="classroom.rail"
			>
				<section class="border-border rounded-xl border p-3" data-testid="classroom.top-performers">
					<h3 class="mb-2 flex items-center gap-1.5 text-sm font-semibold">
						<Trophy class="size-4 text-amber-500" aria-hidden="true" /> Top Performers
					</h3>
					{#if topPerformers.length === 0}
						<p class="text-muted-foreground text-sm">No points yet.</p>
					{:else}
						<ol class="flex flex-col gap-1">
							{#each topPerformers as entry (entry.studentId)}
								<li class="flex justify-between text-sm">
									<span class="truncate">{entry.name}</span>
									<span class="font-semibold text-emerald-700 tabular-nums dark:text-emerald-300"
										>+{entry.netPoints}</span
									>
								</li>
							{/each}
						</ol>
					{/if}
				</section>

				<section class="border-border rounded-xl border p-3" data-testid="classroom.top-disruptors">
					<div class="mb-2 flex items-center justify-between">
						<h3 class="flex items-center gap-1.5 text-sm font-semibold">
							<Flame class="size-4 text-rose-500" aria-hidden="true" /> Disruptors
						</h3>
						{#if canEdit}
							<button
								type="button"
								class="hover:bg-muted inline-flex size-8 items-center justify-center rounded-md"
								aria-label={showDisruptors
									? 'Hide disruptors on projector'
									: 'Show disruptors on projector'}
								aria-pressed={showDisruptors}
								onclick={() => saveProjectorSetting({ showDisruptorsOnProjector: !showDisruptors })}
								data-testid="classroom.disruptors-eye"
							>
								{#if showDisruptors}
									<Eye class="size-4" aria-hidden="true" />
								{:else}
									<EyeOff class="size-4" aria-hidden="true" />
								{/if}
							</button>
						{/if}
					</div>
					{#if !showDisruptors}
						<p class="text-muted-foreground text-sm">Hidden on projector.</p>
					{:else if disruptors.length === 0}
						<p class="text-muted-foreground text-sm">No deductions yet.</p>
					{:else}
						<ol class="flex flex-col gap-1">
							{#each disruptors as entry (entry.studentId)}
								<li class="flex justify-between text-sm">
									<span class="truncate">{entry.name}</span>
									<span class="font-semibold text-rose-700 tabular-nums dark:text-rose-300"
										>{entry.netPoints}</span
									>
								</li>
							{/each}
						</ol>
					{/if}
				</section>

				<section
					class="border-border rounded-xl border p-3"
					data-testid="classroom.absent-last-class"
				>
					<h3 class="mb-2 text-sm font-semibold">Absent Last Class</h3>
					{#if !lastClass}
						<p class="text-muted-foreground text-sm">No earlier class recorded this semester.</p>
					{:else if lastClass.attendanceTakenAt === null}
						<p class="text-muted-foreground text-sm">
							No attendance recorded for {formatEslMonthDay(lastClass.date)}
						</p>
					{:else if absentLastClassNames.length === 0}
						<p class="text-sm text-emerald-700 dark:text-emerald-300">Full attendance last class</p>
					{:else}
						<ul class="flex flex-wrap gap-1">
							{#each absentLastClassNames as name, index (index)}
								<li class="bg-muted rounded-full px-2 py-0.5 text-sm">{name}</li>
							{/each}
						</ul>
					{/if}
				</section>

				{#if canEdit}
					<section
						class="border-border rounded-xl border p-3"
						data-testid="classroom.projector-visibility"
					>
						<h3 class="mb-2 text-sm font-semibold">Projector Visibility</h3>
						<label class="flex items-center justify-between gap-2 py-1 text-sm">
							Show M/W badges
							<input
								type="checkbox"
								class="size-4"
								checked={showMissBadges}
								onchange={(event) =>
									saveProjectorSetting({ showMissBadgesOnProjector: event.currentTarget.checked })}
								data-testid="classroom.toggle-miss-badges"
							/>
						</label>
						<label class="flex items-center justify-between gap-2 py-1 text-sm">
							Show Disruptors
							<input
								type="checkbox"
								class="size-4"
								checked={showDisruptors}
								onchange={(event) =>
									saveProjectorSetting({ showDisruptorsOnProjector: event.currentTarget.checked })}
								data-testid="classroom.toggle-disruptors"
							/>
						</label>
					</section>
				{/if}
			</aside>
		{/if}
	</div>

	<!-- Bottom action & tools dock -->
	<div
		class="border-border bg-background/95 sticky bottom-0 z-10 flex flex-wrap items-center gap-2 rounded-xl border p-2 shadow-lg backdrop-blur"
		data-testid="classroom.dock"
	>
		{#if rollCallMode}
			<div class="flex flex-wrap items-center gap-1.5" role="group" aria-label="Roll call actions">
				<button
					type="button"
					disabled={selectedCount === 0}
					onclick={() => applyRollCallStatus('absent')}
					data-testid="classroom.roll-call.absent"
					class="border-border hover:bg-muted inline-flex h-11 items-center gap-1.5 rounded-lg border px-3 text-sm font-medium disabled:opacity-40"
				>
					<UserX class="size-4" aria-hidden="true" />
					Absent {@render kbd('A')}
				</button>
				<button
					type="button"
					disabled={selectedCount === 0}
					onclick={() => applyRollCallStatus('late')}
					data-testid="classroom.roll-call.late"
					class="inline-flex h-11 items-center gap-1.5 rounded-lg border border-amber-500/50 px-3 text-sm font-medium text-amber-700 hover:bg-amber-50 disabled:opacity-40 dark:text-amber-300 dark:hover:bg-amber-950"
				>
					<Clock class="size-4" aria-hidden="true" />
					Late {@render kbd('L')}
				</button>
				<button
					type="button"
					disabled={selectedCount === 0}
					onclick={() => applyRollCallStatus('excused_late')}
					data-testid="classroom.roll-call.excused-late"
					class="inline-flex h-11 items-center gap-1.5 rounded-lg border border-sky-500/50 px-3 text-sm font-medium text-sky-700 hover:bg-sky-50 disabled:opacity-40 dark:text-sky-300 dark:hover:bg-sky-950"
				>
					<Clock class="size-4" aria-hidden="true" />
					Excused Late {@render kbd('E')}
				</button>
				<button
					type="button"
					disabled={selectedCount === 0}
					onclick={() => applyRollCallStatus('present')}
					data-testid="classroom.roll-call.present"
					class="inline-flex h-11 items-center gap-1.5 rounded-lg border border-emerald-600/40 px-3 text-sm font-medium text-emerald-700 hover:bg-emerald-50 disabled:opacity-40 dark:text-emerald-300 dark:hover:bg-emerald-950"
				>
					<UserCheck class="size-4" aria-hidden="true" />
					Present {@render kbd('P')}
				</button>
				<button
					type="button"
					disabled={rollCallUndoStack.length === 0}
					onclick={undoRollCall}
					data-testid="classroom.roll-call.undo"
					class="border-border hover:bg-muted inline-flex h-11 items-center gap-1.5 rounded-lg border px-3 text-sm disabled:opacity-40"
				>
					<Undo2 class="size-4" aria-hidden="true" />
					Undo {@render kbd('Z')}
				</button>
			</div>

			<div class="ml-auto flex flex-wrap items-center gap-2">
				<button
					type="button"
					onclick={exitRollCallLocal}
					data-testid="classroom.roll-call.cancel"
					class="border-border hover:bg-muted inline-flex h-11 items-center gap-1.5 rounded-lg border px-4 text-sm font-medium"
				>
					Cancel {@render kbd('Esc')}
				</button>
				<button
					type="button"
					disabled={inFlight > 0}
					onclick={() => void commitRollCall()}
					data-testid="classroom.roll-call.done"
					class="inline-flex h-11 items-center gap-1.5 rounded-lg bg-emerald-600 px-5 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
				>
					<Check class="size-4" aria-hidden="true" />
					Done
				</button>
			</div>
		{:else}
			{#if canAct}
				<div class="flex flex-wrap items-center gap-1.5" role="group" aria-label="Student actions">
					<button
						type="button"
						class="inline-flex h-11 touch-manipulation items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-sm font-medium text-white select-none hover:bg-emerald-700 disabled:pointer-events-none disabled:opacity-40"
						disabled={selectedCount === 0}
						onclick={() => (behaviorModalPolarity = 'positive')}
						data-testid="classroom.action.plus"
					>
						<Plus class="size-4" aria-hidden="true" />
						Positive {@render kbd(keycap('plus'))}
					</button>
					<button
						type="button"
						class="inline-flex h-11 touch-manipulation items-center gap-1.5 rounded-lg bg-rose-600 px-3 text-sm font-medium text-white select-none hover:bg-rose-700 disabled:pointer-events-none disabled:opacity-40"
						disabled={selectedCount === 0}
						onclick={() => (behaviorModalPolarity = 'negative')}
						data-testid="classroom.action.minus"
					>
						<Minus class="size-4" aria-hidden="true" />
						Negative {@render kbd(keycap('minus'))}
					</button>
					<button
						type="button"
						class="inline-flex h-11 touch-manipulation items-center gap-1.5 rounded-lg bg-amber-600 px-3 text-sm font-medium text-white select-none hover:bg-amber-700 disabled:pointer-events-none disabled:opacity-40"
						disabled={selectedCount === 0}
						onclick={() => (redeemModalOpen = true)}
						data-testid="classroom.action.redeem"
					>
						<Gift class="size-4" aria-hidden="true" />
						Redeem {@render kbd(keycap('redeem'))}
					</button>
				</div>
				<div class="flex flex-wrap items-center gap-1.5">
					<button
						type="button"
						class="border-border hover:bg-muted inline-flex h-11 touch-manipulation items-center gap-1.5 rounded-lg border px-3 text-sm select-none"
						onclick={undoLast}
						data-testid="classroom.undo"
					>
						<Undo2 class="size-4" aria-hidden="true" /> Undo {@render kbd(keycap('undo'))}
					</button>
					<button
						type="button"
						class={[
							'inline-flex h-11 touch-manipulation items-center gap-1.5 rounded-lg border px-3 text-sm select-none',
							activityDrawerOpen ? 'border-primary bg-primary/10' : 'border-border hover:bg-muted'
						]}
						aria-pressed={activityDrawerOpen}
						onclick={() => (activityDrawerOpen = !activityDrawerOpen)}
						data-testid="classroom.activity-toggle"
					>
						<History class="size-4" aria-hidden="true" />
						Activity
						{#if activeActivityCount > 0}
							<span class="bg-muted rounded-full px-1.5 text-xs font-bold tabular-nums">
								{activeActivityCount}
							</span>
						{/if}
					</button>
				</div>
			{/if}

			<div class="ml-auto flex flex-wrap items-center gap-1.5" role="group" aria-label="Tools">
				{#each TOOL_BUTTONS as button (button.tool)}
					<button
						type="button"
						class={[
							'inline-flex h-11 touch-manipulation items-center gap-1.5 rounded-lg border px-3 text-sm select-none',
							activeTool === button.tool
								? 'border-primary bg-primary/10'
								: 'border-border hover:bg-muted'
						]}
						aria-pressed={activeTool === button.tool}
						onclick={() => openTool(button.tool)}
						data-testid={`classroom.tool.${button.tool}`}
					>
						{@render toolIcon(button.tool)}
						{button.label}
						{@render kbd(keycap(button.tool))}
					</button>
				{/each}
				<button
					type="button"
					class={[
						'relative inline-flex h-11 touch-manipulation items-center gap-1.5 rounded-lg border px-3 text-sm select-none',
						notesDrawerOpen ? 'border-primary bg-primary/10' : 'border-border hover:bg-muted'
					]}
					aria-pressed={notesDrawerOpen}
					onclick={() => (notesDrawerOpen = !notesDrawerOpen)}
					data-testid="classroom.tool.notes"
				>
					<NotebookPen class="size-4" aria-hidden="true" /> Notes {@render kbd(keycap('notes'))}
					{#if hasTodayNote}
						<span
							class="absolute top-1.5 right-1.5 size-2 rounded-full bg-sky-500"
							aria-label="Has note for this class"
							data-testid="classroom.notes-indicator"
						></span>
					{/if}
				</button>
				{#if canEdit}
					<button
						type="button"
						class="border-border hover:bg-muted inline-flex size-11 touch-manipulation items-center justify-center rounded-lg border select-none"
						aria-label="Class setup"
						title="Class Setup (Behaviors, Rewards, Shortcuts)"
						onclick={() => (setupDialogTab = 'positive')}
						data-testid="classroom.settings-open"
					>
						<Settings class="size-4" aria-hidden="true" />
					</button>
				{/if}
			</div>
		{/if}

		<p class="sr-only" role="status" aria-live="polite">
			{inFlight > 0 ? 'Saving…' : (statusMessage ?? '')}
		</p>
	</div>
</div>

{#if awardToast}
	{#key awardToast.id}
		<div
			class={[
				'animate-award-toast-in fixed bottom-20 left-1/2 z-50 flex items-center gap-3 rounded-full border px-4 py-2 text-sm font-bold shadow-xl backdrop-blur',
				awardToast.polarity === 'positive'
					? 'border-emerald-500/60 bg-emerald-600 text-white'
					: awardToast.polarity === 'negative'
						? 'border-rose-500/60 bg-rose-600 text-white'
						: awardToast.polarity === 'redeem'
							? 'border-amber-500/60 bg-amber-600 text-white'
							: 'border-slate-500/60 bg-slate-800 text-white'
			]}
			role="status"
			aria-live="polite"
			data-testid="classroom.award-toast"
		>
			<span>{awardToast.text}</span>
			{#if awardToast.canUndo && canAct}
				<button
					type="button"
					class="inline-flex items-center gap-1 rounded-full bg-white/20 px-2.5 py-0.5 text-xs font-semibold hover:bg-white/30"
					data-testid="classroom.award-toast.undo"
					onclick={() => {
						void undoLast();
					}}
				>
					<Undo2 class="size-3" aria-hidden="true" />
					Undo
				</button>
			{/if}
		</div>
	{/key}
{/if}

<BehaviorAwardModal
	open={behaviorModalPolarity !== null}
	polarity={behaviorModalPolarity ?? 'positive'}
	targetLabels={modalTargetLabels}
	behaviors={classBehaviors}
	canManage={canEdit}
	busy={inFlight > 0}
	onSelectPreset={(preset) => {
		void handleAwardBehavior(
			[...selected],
			{
				polarity: preset.polarity,
				points: preset.points,
				behaviorId: preset.id,
				label: preset.label,
				isTemp: false
			},
			{ closeModal: true, clearSelection: true }
		).catch(() => {});
	}}
	onSubmitCustom={(points, label) => {
		if (!behaviorModalPolarity) return;
		void handleAwardBehavior(
			[...selected],
			{
				polarity: behaviorModalPolarity,
				points,
				label,
				isTemp: true
			},
			{ closeModal: true, clearSelection: true }
		).catch(() => {});
	}}
	onOpenManage={() => {
		const nextTab: ClassSetupTab = behaviorModalPolarity === 'negative' ? 'negative' : 'positive';
		behaviorModalPolarity = null;
		setupDialogTab = nextTab;
	}}
	onClose={() => {
		behaviorModalPolarity = null;
	}}
/>

<RewardRedeemModal
	open={redeemModalOpen}
	targets={redeemTargets}
	rewards={classRewards}
	canManage={canEdit}
	busy={inFlight > 0}
	onSelectReward={(reward) => {
		void handleRedeemReward([...selected], {
			points: reward.points,
			rewardId: reward.id,
			label: reward.label,
			isTemp: false
		});
	}}
	onSubmitCustom={(points, label) => {
		void handleRedeemReward([...selected], {
			points,
			label,
			isTemp: true
		});
	}}
	onOpenManage={() => {
		redeemModalOpen = false;
		setupDialogTab = 'rewards';
	}}
	onClose={() => {
		redeemModalOpen = false;
	}}
/>

{#if setupDialogTab !== null}
	<ClassSetupDialog
		{classId}
		{className}
		behaviors={classBehaviors}
		{hasCustomBehaviors}
		rewards={classRewards}
		{hasCustomRewards}
		{shortcuts}
		initialTab={setupDialogTab}
		onClose={() => {
			setupDialogTab = null;
		}}
	/>
{/if}

{#if activityDrawerOpen}
	<RecentActivityModal
		events={sessionBehaviorEvents}
		redemptionEvents={sessionRedemptionEvents}
		studentsById={allStudentsById}
		{labelByStudentId}
		{viewingDate}
		canEdit={canAct}
		onReverseEvent={handleReverseEvent}
		onReverseRedemption={handleReverseRedemption}
		onClose={() => {
			activityDrawerOpen = false;
		}}
	/>
{/if}

{#if notesDrawerOpen}
	<ClassNotesDrawer
		{classId}
		{viewingDate}
		{previousDate}
		nextDate={nextClassDate}
		{isAssignedTeacher}
		onClose={() => (notesDrawerOpen = false)}
	/>
{/if}

<ClockTimerOverlay
	open={activeTool === 'timer'}
	{activePeriod}
	onOpen={() => {
		activeTool = 'timer';
	}}
	onClose={() => {
		if (activeTool === 'timer') activeTool = null;
	}}
/>

<RandomPickerOverlay
	open={activeTool === 'picker'}
	sessionKey={`${classId}:${viewingDate}`}
	students={toolStudents}
	{shortcuts}
	behaviors={classBehaviors}
	canEdit={canAct}
	onAwardBehavior={async (studentId, payload) => {
		await handleAwardBehavior([studentId], payload, {
			closeModal: false,
			clearSelection: false
		});
	}}
	onClose={() => {
		if (activeTool === 'picker') activeTool = null;
	}}
/>

{#if activeTool === 'groups'}
	<GroupMakerOverlay
		{classId}
		{semesterId}
		date={viewingDate}
		students={toolStudents}
		{layout}
		seats={regularVisibleSeats}
		{avoidGroups}
		{noisyStudentIds}
		savedGroups={savedSessionGroups}
		canEdit={canAct}
		onLaunchBrawlWithGroups={(teams) => {
			pendingGameGroups = teams;
			activeTool = 'games';
		}}
		onUseGroupSeatsForToday={() => {
			seatMode = 'group';
			activeTool = null;
		}}
		onClose={() => {
			activeTool = null;
		}}
	/>
{/if}

{#if activeTool === 'games'}
	<GamesDrawerOverlay
		{classId}
		{className}
		{classType}
		{cohortGrade}
		{cohortLevel}
		activeGroups={effectiveGameGroups}
		{labelByStudentId}
		onClose={() => {
			activeTool = null;
			pendingGameGroups = null;
		}}
	/>
{/if}
