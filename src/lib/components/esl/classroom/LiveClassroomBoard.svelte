<script lang="ts">
	import {
		ArrowLeftRight,
		Box,
		CalendarDays,
		Check,
		ClipboardCheck,
		Clock,
		Flame,
		Gamepad2,
		Gift,
		History,
		Keyboard,
		LayoutGrid,
		Maximize2,
		Minimize2,
		Minus,
		NotebookPen,
		PanelRightClose,
		PanelRightOpen,
		Plus,
		Settings,
		Shield,
		Shuffle,
		Sparkles,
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
		DEFAULT_CLASSROOM_VIEW_MODE,
		DEFAULT_SHORTCUT_CODES,
		applySeatChangeRedemptions,
		computeProtectedSeatStudentIds,
		computeRankings,
		computeUnconsumedMissDates,
		formatEslMonthDay,
		getChangeSeatsBlockReason,
		isChangeCharacterRewardId,
		isChangeSeatsRewardId,
		normalizeTeacherShortcuts,
		resolveDoubleTapBehavior,
		type ClassroomAttendance,
		type ClassroomBehaviorPolarity,
		type ClassroomRewardPreset,
		type ClassroomShortcutAction,
		type ClassroomViewMode
	} from '$convex/shared/esl_classroom';
	import {
		deterministicCharacterForStudent,
		getClassroomCharacter,
		isValidClassroomCharacterId
	} from '$convex/shared/esl_classroom_characters';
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
	import { playClassroomSfx } from '$lib/esl/classroom-characters/audio';
	import * as Popover from '$lib/components/ui/popover';
	import BehaviorAwardModal from './BehaviorAwardModal.svelte';
	import CharacterPickerModal from './CharacterPickerModal.svelte';
	import ClassNotesDrawer from './ClassNotesDrawer.svelte';
	import ClassroomScene3D from './ClassroomScene3D.svelte';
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
		presenterMode?: boolean;
		onTogglePresenter?: () => void;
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
		presenterMode = false,
		onTogglePresenter,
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

	// Selection, roll call & overlay state
	const selected = new SvelteSet<StudentId>();
	let rollCallMode = $state(false);
	let rollCallDraft = $state<Record<string, RollCallDraftEntry>>({});
	let rollCallUndoStack = $state<Array<Record<string, RollCallDraftEntry>>>([]);
	let railOpen = $state(
		typeof window !== 'undefined' && typeof window.matchMedia === 'function'
			? window.matchMedia('(min-width: 1024px)').matches
			: true
	);
	let notesDrawerOpen = $state(false);
	let shortcutsPopoverOpen = $state(false);
	let showKeycaps = $state(false);
	let setupDialogTab = $state<ClassSetupTab | null>(null);
	let behaviorModalPolarity = $state<ClassroomBehaviorPolarity | null>(null);
	let redeemModalOpen = $state(false);
	let activityDrawerOpen = $state(false);
	let activeTool = $state<ClassroomTool | null>(null);
	let pendingGameGroups = $state<readonly ClassroomGroupTeam[] | null>(null);
	let viewModeOverride = $state<ClassroomViewMode | null>(null);
	let webglUnavailable = $state(false);
	let characterPickerTargetId = $state<StudentId | null>(null);
	let pendingCharacterRedeem = $state<{
		studentId: StudentId;
		reward: ClassroomRewardPreset;
	} | null>(null);
	let pendingSeatSwap = $state<{
		studentId: StudentId;
		reward: ClassroomRewardPreset;
	} | null>(null);
	let lastAutoSeedKey = $state<string | null>(null);
	let sceneEffectSignal = $state<{
		studentIds: readonly StudentId[];
		kind: SeatEffect['kind'];
		big: boolean;
		seq: number;
	} | null>(null);
	let errorMessage = $state<string | null>(null);
	let statusMessage = $state<string | null>(null);
	let inFlight = $state(0);

	$effect(() => {
		if (classId !== lastBoardClassId) {
			lastBoardClassId = classId;
			viewingDateOverride = null;
			seatMode = 'regular';
			pendingSeatSwap = null;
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
			pendingSeatSwap = null;
			exitRollCallLocal();
		});
	});

	function setViewingDate(date: string) {
		if (date === viewingDate) return;
		viewingDateOverride = date;
		selected.clear();
		pendingSeatSwap = null;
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
	const doubleTapBehaviorId = $derived(settingsQuery.data?.doubleTapBehaviorId ?? null);
	const doubleTapBehavior = $derived(resolveDoubleTapBehavior(classBehaviors, doubleTapBehaviorId));
	const classRewards = $derived<readonly ClassroomRewardPreset[]>(
		settingsQuery.data?.rewards ?? DEFAULT_CLASSROOM_REWARDS
	);
	const hasCustomRewards = $derived(settingsQuery.data?.hasCustomRewards ?? false);

	const shortcuts = $derived<Record<ClassroomShortcutAction, string>>(
		normalizeTeacherShortcuts(preferencesQuery.data?.shortcuts)
	);
	const effectiveViewMode = $derived<ClassroomViewMode>(
		webglUnavailable
			? 'grid'
			: (viewModeOverride ??
					preferencesQuery.data?.classroomViewMode ??
					DEFAULT_CLASSROOM_VIEW_MODE)
	);
	const persistedCharacters = $derived<Readonly<Record<string, string>>>(
		settingsQuery.data?.studentCharacters ?? {}
	);

	async function setClassroomViewMode(mode: ClassroomViewMode) {
		if (mode === '3d' && webglUnavailable) return;
		viewModeOverride = mode;
		if (!canEdit) return;
		try {
			await client.mutation(api.esl.classroom.saveClassroomViewMode, {
				classroomViewMode: mode
			});
		} catch (error) {
			errorMessage = error instanceof Error ? error.message : 'Could not save view preference.';
		}
	}

	function keycap(action: ClassroomShortcutAction): string {
		if (action === 'help') return 'Shift+?';
		return formatShortcutKeycap(shortcuts[action] ?? DEFAULT_SHORTCUT_CODES[action]);
	}

	// ── Settings ────────────────────────────────────────────────────────────────
	const thresholdM = $derived(
		settingsQuery.data?.thresholdM ?? DEFAULT_CLASSROOM_SETTINGS.thresholdM
	);
	const thresholdW = $derived(
		settingsQuery.data?.thresholdW ?? DEFAULT_CLASSROOM_SETTINGS.thresholdW
	);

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
	const topPerformers = $derived(computeRankings(rankingEntries, 'positive', 5));
	const topPerformerIds = $derived.by(() => {
		if (topPerformers.length === 0) return new Set<string>();
		const cutoff = topPerformers[Math.min(2, topPerformers.length - 1)].netPoints;
		return new Set(
			topPerformers.filter((entry) => entry.netPoints >= cutoff).map((entry) => entry.studentId)
		);
	});
	const disruptors = $derived(computeRankings(rankingEntries, 'negative', 5));

	const effectiveCharacterByStudentId = $derived.by(() => {
		const map = new SvelteMap<StudentId, string>();
		const used = new SvelteSet<string>();
		for (const student of activeStudents) {
			const assigned = persistedCharacters[student._id];
			if (assigned && isValidClassroomCharacterId(assigned)) {
				map.set(student._id, assigned);
				used.add(assigned);
			}
		}
		for (const student of activeStudents) {
			if (map.has(student._id)) continue;
			const fallback = deterministicCharacterForStudent(student._id, used);
			map.set(student._id, fallback);
			used.add(fallback);
		}
		return map;
	});

	const characterPickerOwnerMap = $derived.by(() => {
		const map = new SvelteMap<string, string>();
		for (const student of activeStudents) {
			if (student._id === characterPickerTargetId) continue;
			const charId = effectiveCharacterByStudentId.get(student._id);
			if (charId) {
				map.set(charId, studentDisplayName(student, labelByStudentId));
			}
		}
		return map;
	});

	const characterPickerTargetStudent = $derived(
		characterPickerTargetId ? (activeStudentById.get(characterPickerTargetId) ?? null) : null
	);

	// Silently auto-seed unique standard characters for unassigned active students (editors only).
	$effect(() => {
		if (!canEdit || settingsQuery.data === undefined || activeStudents.length === 0) return;
		const missingIds = activeStudents
			.filter((student) => {
				const assigned = persistedCharacters[student._id];
				return !assigned || !isValidClassroomCharacterId(assigned);
			})
			.map((student) => student._id)
			.sort();
		if (missingIds.length === 0) return;
		const seedKey = `${classId}:${missingIds.join(',')}`;
		if (untrack(() => lastAutoSeedKey === seedKey)) return;
		lastAutoSeedKey = seedKey;
		void client.mutation(api.esl.classroom.ensureStudentCharacters, { classId }).catch(() => {
			// Ignore auto-seed errors so classroom interactions remain unblocked.
		});
	});

	const lastClass = $derived(priorQuery.data?.mostRecentPrior ?? null);
	const absentLastClassIds = $derived(new Set<StudentId>(lastClass?.absentStudentIds ?? []));
	const absentLastClassStudents = $derived(
		(lastClass?.absentStudentIds ?? []).map((id) => {
			const student = students.find((candidate) => candidate._id === id);
			return {
				studentId: id,
				name: student ? studentDisplayName(student, labelByStudentId) : 'Former student',
				isActive: activeStudentById.has(id)
			};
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
	const protectedSeatStudentIds = $derived(computeProtectedSeatStudentIds(sessionRedemptionEvents));
	const effectiveRegularSeats = $derived(
		applySeatChangeRedemptions(seats, sessionRedemptionEvents)
	);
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

	const displayedSeats = $derived(
		effectiveSeatMode === 'group' ? activeGroupSeats : effectiveRegularSeats
	);
	const regularVisibleSeats = $derived(
		seats.filter(
			(seat) =>
				activeStudentById.has(seat.studentId) &&
				seat.x >= 0 &&
				seat.y >= 0 &&
				seat.x < cols &&
				seat.y < rows
		)
	);
	const regularSeatedStudentIds = $derived(new Set(regularVisibleSeats.map((s) => s.studentId)));
	const absentStudentIds = $derived(
		new Set(
			activeStudents
				.filter((student) => entryByStudent.get(student._id)?.att === 'absent')
				.map((student) => student._id)
		)
	);
	const changeSeatsBlockReason = $derived(
		getChangeSeatsBlockReason({
			targetIds: [...selected],
			seatedStudentIds: regularSeatedStudentIds,
			absentStudentIds,
			protectedStudentIds: protectedSeatStudentIds
		})
	);
	const pendingSeatSwapStudent = $derived(
		pendingSeatSwap ? (activeStudentById.get(pendingSeatSwap.studentId) ?? null) : null
	);
	const visibleSeats = $derived(
		displayedSeats.filter(
			(seat) =>
				activeStudentById.has(seat.studentId) &&
				seat.x >= 0 &&
				seat.y >= 0 &&
				seat.x < cols &&
				seat.y < rows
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

	function setSeatEffectBadge(args: {
		studentId: StudentId;
		kind: SeatEffect['kind'];
		text: string;
		sparkle: boolean;
	}) {
		const prevTimer = effectTimers.get(args.studentId);
		if (prevTimer !== undefined) clearTimeout(prevTimer);
		effectSeq += 1;
		seatEffects.set(args.studentId, {
			id: effectSeq,
			kind: args.kind,
			text: args.text,
			sparkle: args.sparkle
		});
		const timer = setTimeout(() => {
			seatEffects.delete(args.studentId);
			effectTimers.delete(args.studentId);
		}, 900);
		effectTimers.set(args.studentId, timer);
	}

	function triggerBatchSeatEffects(args: {
		signalKind: SeatEffect['kind'];
		bigEffect?: boolean;
		items: readonly {
			studentId: StudentId;
			kind: SeatEffect['kind'];
			text: string;
			sparkle: boolean;
		}[];
	}) {
		if (args.items.length === 0) return;
		effectSeq += 1;
		sceneEffectSignal = {
			studentIds: args.items.map((item) => item.studentId),
			kind: args.signalKind,
			big: Boolean(args.bigEffect),
			seq: effectSeq
		};
		for (const item of args.items) {
			setSeatEffectBadge(item);
		}
	}

	function triggerSeatEffects(
		studentIds: readonly StudentId[],
		kind: SeatEffect['kind'],
		text: string,
		sparkle: boolean,
		bigEffect = sparkle
	) {
		triggerBatchSeatEffects({
			signalKind: kind,
			bigEffect,
			items: studentIds.map((studentId) => ({ studentId, kind, text, sparkle }))
		});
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
			points: spendablePoints(student._id),
			characterId: effectiveCharacterByStudentId.get(student._id)
		}))
	);

	const DOUBLE_TAP_WINDOW_MS = 350;
	let painting = false;
	let paintAdd = true;
	let lastTap: { studentId: StudentId; at: number; dragged: boolean } | null = null;

	const canAct = $derived(canEdit && semesterId !== null);
	const selectedCount = $derived(selected.size);

	function toggleSelected(studentId: StudentId) {
		lastTap = null;
		if (selected.has(studentId)) selected.delete(studentId);
		else selected.add(studentId);
	}

	function activeNonAbsentMembersOf(team: ClassroomGroupTeam): StudentId[] {
		return team.studentIds.filter(
			(id) => activeStudentById.has(id) && displayAttendanceFor(id).att !== 'absent'
		);
	}

	function isTeamSelected(team: ClassroomGroupTeam): boolean {
		const members = activeNonAbsentMembersOf(team);
		return members.length > 0 && members.every((id) => selected.has(id));
	}

	function toggleTeamSelection(team: ClassroomGroupTeam) {
		lastTap = null;
		const members = activeNonAbsentMembersOf(team);
		if (members.length === 0) return;
		if (members.every((id) => selected.has(id))) {
			for (const id of members) selected.delete(id);
		} else {
			for (const id of members) selected.add(id);
		}
	}

	function clearSelectionFromEmptySpace() {
		lastTap = null;
		if (selected.size > 0) selected.clear();
	}

	function handleGridStagePointerDown(event: PointerEvent) {
		if (event.button !== 0) return;
		const target = event.target;
		if (target instanceof Element && target.closest('[data-paint-student-id]')) return;
		clearSelectionFromEmptySpace();
	}

	function handleWindowPointerDown(event: PointerEvent) {
		const target = event.target;
		if (target instanceof Element && target.closest('[data-paint-student-id]')) return;
		lastTap = null;
	}

	function applyPaint(studentId: StudentId) {
		if (paintAdd) selected.add(studentId);
		else selected.delete(studentId);
	}

	function handleSeatClick(event: MouseEvent, studentId: StudentId) {
		if (event.detail !== 0) return;
		if (pendingSeatSwap !== null) {
			void executeSeatSwap(studentId);
			return;
		}
		toggleSelected(studentId);
	}

	function handleSeatPointerDown(event: PointerEvent, studentId: StudentId) {
		if (event.button !== 0) return;
		event.preventDefault();
		const target = event.currentTarget;
		if (target instanceof Element && target.hasPointerCapture(event.pointerId)) {
			target.releasePointerCapture(event.pointerId);
		}
		if (pendingSeatSwap !== null) {
			void executeSeatSwap(studentId);
			return;
		}
		const now = performance.now();
		if (
			canAct &&
			!rollCallMode &&
			doubleTapBehavior !== null &&
			lastTap !== null &&
			!lastTap.dragged &&
			lastTap.studentId === studentId &&
			now - lastTap.at <= DOUBLE_TAP_WINDOW_MS
		) {
			lastTap = null;
			painting = false;
			selected.delete(studentId);
			const preset = doubleTapBehavior;
			void handleAwardBehavior(
				[studentId],
				{
					polarity: preset.polarity,
					points: preset.points,
					behaviorId: preset.id,
					label: preset.label,
					isTemp: false
				},
				{ closeModal: false, clearSelection: false }
			).catch(() => {});
			return;
		}
		lastTap = { studentId, at: now, dragged: false };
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
		if (student) {
			if (lastTap && student._id !== lastTap.studentId) {
				lastTap.dragged = true;
			}
			applyPaint(student._id);
		}
	}

	function stopPainting() {
		painting = false;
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
		pendingSeatSwap = null;
		lastTap = null;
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
				playClassroomSfx(
					payload.polarity === 'positive'
						? payload.points >= 3
							? 'positive_big'
							: 'positive'
						: 'negative'
				);
				triggerSeatEffects(
					appliedIds,
					payload.polarity,
					`${sign}${payload.points}`,
					payload.polarity === 'positive' && payload.points >= 3,
					payload.polarity === 'positive' ? payload.points >= 3 : payload.points >= 2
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
			playClassroomSfx('redeem');
			redeemModalOpen = false;
			selected.clear();
		} catch (error) {
			errorMessage = error instanceof Error ? error.message : 'Could not redeem points.';
		} finally {
			inFlight--;
		}
	}

	function openTeacherCharacterPicker(studentId: StudentId) {
		if (!canEdit || rollCallMode) return;
		pendingCharacterRedeem = null;
		characterPickerTargetId = studentId;
	}

	function closeCharacterPicker() {
		characterPickerTargetId = null;
		pendingCharacterRedeem = null;
	}

	async function handleCharacterPickerConfirm(
		characterId: string,
		effectiveCost: number,
		isUnlock: boolean
	) {
		const targetId = characterPickerTargetId;
		if (!targetId) return;
		const charName = getClassroomCharacter(characterId).name;
		const student = activeStudentById.get(targetId);
		const studentName = student ? studentDisplayName(student, labelByStudentId) : 'Student';
		errorMessage = null;
		inFlight++;
		try {
			if (pendingCharacterRedeem && semesterId) {
				const reward = pendingCharacterRedeem.reward;
				const label = isUnlock ? `Unlock ${charName}` : reward.label;
				await client.mutation(api.esl.classroom.redeemCharacterChange, {
					classId,
					semesterId,
					date: viewingDate,
					opId: newOpId(),
					studentId: targetId,
					points: effectiveCost,
					rewardId: reward.id,
					label,
					isTemp: false,
					characterId
				});
				const summary = isUnlock
					? `${studentName} unlocked ${charName} (−${effectiveCost} pts)`
					: `${studentName} switched to ${charName} (−${effectiveCost} pts)`;
				statusMessage = summary;
				showToast(summary, 'redeem', true);
				triggerSeatEffects([targetId], 'redeem', `−${effectiveCost}`, true);
				playClassroomSfx('redeem');
				selected.clear();
			} else {
				const res = await client.mutation(api.esl.classroom.setStudentCharacter, {
					classId,
					studentId: targetId,
					characterId,
					allowSwap: true
				});
				const summary = res?.swappedWithStudentId
					? `Swapped ${studentName} to ${charName}`
					: `${studentName} is now ${charName}`;
				statusMessage = summary;
				showToast(summary, 'reverse', false);
				triggerSeatEffects(
					res?.swappedWithStudentId ? [targetId, res.swappedWithStudentId] : [targetId],
					'reverse',
					'⇄',
					false
				);
				playClassroomSfx('swap');
			}
			closeCharacterPicker();
		} catch (error) {
			errorMessage = error instanceof Error ? error.message : 'Could not change character.';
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

	async function executeSeatSwap(targetStudentId: StudentId) {
		const swap = pendingSeatSwap;
		if (!canAct || !semesterId || !swap || inFlight > 0) return;
		if (
			targetStudentId === swap.studentId ||
			!regularSeatedStudentIds.has(targetStudentId) ||
			protectedSeatStudentIds.has(targetStudentId)
		) {
			return;
		}
		const redeemer = activeStudentById.get(swap.studentId);
		const targetStudent = activeStudentById.get(targetStudentId);
		if (!redeemer || !targetStudent) return;
		const redeemerName = studentDisplayName(redeemer, labelByStudentId);
		const targetName = studentDisplayName(targetStudent, labelByStudentId);
		errorMessage = null;
		inFlight++;
		try {
			await client.mutation(api.esl.classroom.redeemSeatChange, {
				classId,
				semesterId,
				date: viewingDate,
				opId: newOpId(),
				studentId: swap.studentId,
				targetStudentId,
				points: swap.reward.points,
				rewardId: swap.reward.id,
				label: swap.reward.label,
				isTemp: false
			});
			const summary = `${redeemerName} swapped seats with ${targetName} (−${swap.reward.points} pts)`;
			pendingSeatSwap = null;
			selected.clear();
			statusMessage = summary;
			showToast(summary, 'redeem', true);
			triggerBatchSeatEffects({
				signalKind: 'redeem',
				items: [
					{
						studentId: swap.studentId,
						kind: 'redeem',
						text: `−${swap.reward.points}`,
						sparkle: false
					},
					{ studentId: targetStudentId, kind: 'reverse', text: '⇄', sparkle: false }
				]
			});
			playClassroomSfx('swap');
		} catch (error) {
			errorMessage = error instanceof Error ? error.message : 'Could not swap seats.';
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
				if (result.swapWithStudentId) {
					triggerBatchSeatEffects({
						signalKind: 'reverse',
						items: [
							{
								studentId: result.studentId,
								kind: 'reverse',
								text: `+${result.points}`,
								sparkle: false
							},
							{ studentId: result.swapWithStudentId, kind: 'reverse', text: '↩', sparkle: false }
						]
					});
				} else {
					triggerSeatEffects([result.studentId], 'reverse', `+${result.points}`, false);
				}
			}
		} catch (error) {
			errorMessage = error instanceof Error ? error.message : 'Could not refund redemption.';
		} finally {
			inFlight--;
		}
	}

	function openTool(tool: ClassroomTool) {
		pendingSeatSwap = null;
		activeTool = activeTool === tool ? null : tool;
		if (tool !== 'games') pendingGameGroups = null;
		onOpenTool?.(tool);
	}

	// ── Zhuyin-safe global keyboard handler ────────────────────────────────────
	function handleWindowKeydown(event: KeyboardEvent) {
		if (
			behaviorModalPolarity !== null ||
			redeemModalOpen ||
			characterPickerTargetId !== null ||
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
		lastTap = null;

		if (pendingSeatSwap !== null) {
			if (event.code === 'Escape') {
				pendingSeatSwap = null;
				event.preventDefault();
			}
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

	const SHORTCUT_LEGEND: readonly { action: ClassroomShortcutAction; label: string }[] = [
		{ action: 'selectAll', label: 'Select all' },
		{ action: 'clear', label: 'Clear selection' },
		{ action: 'plus', label: 'Positive points' },
		{ action: 'minus', label: 'Negative points' },
		{ action: 'redeem', label: 'Redeem reward' },
		{ action: 'rollCall', label: 'Roll Call' },
		{ action: 'undo', label: 'Undo last' },
		{ action: 'timer', label: 'Timer' },
		{ action: 'groups', label: 'Groups' },
		{ action: 'picker', label: 'Random picker' },
		{ action: 'games', label: 'Review games' },
		{ action: 'notes', label: 'Class notes' },
		{ action: 'rail', label: 'Toggle side rail' }
	];
</script>

<svelte:window
	onkeydown={handleWindowKeydown}
	onpointerdown={handleWindowPointerDown}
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
	{#if showKeycaps}
		<kbd
			class="hidden rounded border border-current/30 px-1 font-mono text-[10px] leading-4 opacity-70 sm:inline"
			>{label}</kbd
		>
	{/if}
{/snippet}

{#snippet seatCard(student: SeatingStudent, compact: boolean)}
	{const attState = $derived(displayAttendanceFor(student._id))}
	{const lateTime = $derived(formatTimeHHMM(attState.lateAt))}
	{const balance = $derived(spendablePoints(student._id))}
	{const misses = $derived(missCountsByStudent.get(student._id))}
	{const isSelected = $derived(selected.has(student._id))}
	{const isProtected = $derived(
		effectiveSeatMode === 'regular' && !compact && protectedSeatStudentIds.has(student._id)
	)}
	{const isSwapMode = $derived(pendingSeatSwap !== null)}
	{const isSwapSource = $derived(pendingSeatSwap?.studentId === student._id)}
	{const isSwapUnseated = $derived(isSwapMode && compact)}
	{const isSwapLocked = $derived(isSwapMode && !compact && !isSwapSource && isProtected)}
	{const isSwapEligible = $derived(isSwapMode && !compact && !isSwapSource && !isProtected)}
	{const name = $derived(studentDisplayName(student, labelByStudentId))}
	{const effect = $derived(seatEffects.get(student._id))}
	{const groupInfo = $derived(
		effectiveSeatMode === 'group' ? groupTeamByStudentId.get(student._id) : undefined
	)}
	{const isReturning = $derived(
		absentLastClassIds.has(student._id) &&
			(attState.att === 'present' || attState.att === 'late' || attState.att === 'excused_late')
	)}
	<div class="relative size-full overflow-visible">
		<button
			type="button"
			draggable="false"
			disabled={isSwapSource || isSwapLocked || isSwapUnseated}
			style:border-color={groupInfo && !isSelected && !effect && !isSwapMode
				? groupInfo.team.color
				: undefined}
			class={[
				'bg-card focus-visible:ring-ring relative flex size-full touch-manipulation flex-col justify-between gap-1 rounded-lg border text-left transition select-none focus:outline-none focus-visible:ring-2',
				compact ? 'min-h-14 min-w-28 px-2 py-1.5' : 'min-h-16 p-2',
				isSwapSource
					? 'border-amber-500 bg-amber-500/15 ring-2 ring-amber-500'
					: isSwapLocked || isSwapUnseated
						? 'border-border cursor-not-allowed opacity-40'
						: isSwapEligible
							? 'cursor-pointer border-amber-400 bg-amber-50/70 hover:border-amber-500 hover:bg-amber-100/80 dark:bg-amber-950/35 dark:hover:bg-amber-950/65'
							: isSelected
								? 'border-primary bg-primary/10 ring-primary ring-2'
								: 'border-border hover:border-primary/50',
				attState.att === 'absent' &&
					!isSwapEligible &&
					!isSwapLocked &&
					!isSwapUnseated &&
					'opacity-45',
				effect?.kind === 'positive' && 'animate-seat-positive-hit z-10 border-emerald-500',
				effect?.kind === 'negative' && 'animate-seat-negative-hit z-10 border-rose-500',
				effect?.kind === 'redeem' && 'animate-seat-reverse-hit z-10 border-amber-500',
				effect?.kind === 'reverse' && 'animate-seat-reverse-hit border-slate-400'
			]}
			aria-pressed={isSwapMode ? undefined : isSelected}
			aria-label={`${name}${attState.att ? `, ${attState.att === 'excused_late' ? 'excused late' : attState.att}` : ''}${lateTime ? ` at ${lateTime}` : ''}${balance !== 0 ? `, ${balance} points` : ''}${isProtected ? ', protected' : ''}`}
			data-paint-student-id={student._id}
			data-attendance={attState.att ?? 'unmarked'}
			data-seat-effect={effect?.kind ?? ''}
			data-seat-protected={isProtected ? 'true' : 'false'}
			data-seat-swap-state={isSwapMode && !compact
				? isSwapSource
					? 'source'
					: isSwapLocked
						? 'protected'
						: 'eligible'
				: ''}
			onclick={(event) => handleSeatClick(event, student._id)}
			onpointerdown={(event) => handleSeatPointerDown(event, student._id)}
			oncontextmenu={(event) => {
				if (canEdit && !rollCallMode && !isSwapMode) {
					event.preventDefault();
					openTeacherCharacterPicker(student._id);
				}
			}}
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
					{#if isSwapSource}
						<span class="rounded-full bg-amber-500 px-1.5 text-[10px] font-bold text-white">
							Moving
						</span>
					{:else if isSwapLocked}
						<span
							class="inline-flex items-center gap-0.5 rounded-full bg-slate-700 px-1.5 text-[10px] font-bold text-white"
							title="Protected from seat changes this period"
							data-testid={`seat-protected.${student._id}`}
						>
							<Shield class="size-2.5" aria-hidden="true" />
							Protected
						</span>
					{:else if isProtected}
						<span
							class="inline-flex items-center gap-0.5 rounded-full bg-amber-500 px-1 py-0.5 text-[10px] font-bold text-white"
							title="Protected from seat changes this period"
							data-testid={`seat-protected.${student._id}`}
						>
							<Shield class="size-2.5" aria-hidden="true" />
						</span>
					{/if}
					{#if isReturning}
						<span
							class="rounded-full bg-sky-100 px-1.5 text-[10px] font-semibold text-sky-800 dark:bg-sky-900 dark:text-sky-100"
							title="Absent last class — back today"
							data-testid={`seat-returning.${student._id}`}
						>
							Back
						</span>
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
								'rounded-full px-2 py-0.5 text-sm font-black tabular-nums',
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
			{#if misses}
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

<div class="flex min-h-0 flex-1 flex-col gap-2.5" data-testid="classroom.live-board">
	<!-- Top bar -->
	<div class="flex shrink-0 flex-wrap items-center gap-2">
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
					onclick={() => {
						pendingSeatSwap = null;
						seatMode = 'group';
					}}
				>
					Group
				</button>
			</div>
		{/if}

		<div class="ml-auto flex flex-wrap items-center gap-2">
			<div
				class="bg-muted inline-flex rounded-lg p-0.5 text-xs font-semibold"
				role="group"
				aria-label="Classroom view mode"
				data-testid="classroom.view-mode-toggle"
			>
				<button
					type="button"
					disabled={webglUnavailable}
					aria-pressed={effectiveViewMode === '3d'}
					data-testid="classroom.view-mode.3d"
					class={[
						'inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 transition-colors disabled:opacity-40',
						effectiveViewMode === '3d'
							? 'bg-background text-foreground shadow-xs'
							: 'text-muted-foreground hover:text-foreground'
					]}
					onclick={() => {
						void setClassroomViewMode('3d');
					}}
				>
					<Box class="size-3.5" aria-hidden="true" />
					3D
				</button>
				<button
					type="button"
					aria-pressed={effectiveViewMode === 'grid'}
					data-testid="classroom.view-mode.grid"
					class={[
						'inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 transition-colors',
						effectiveViewMode === 'grid'
							? 'bg-background text-foreground shadow-xs'
							: 'text-muted-foreground hover:text-foreground'
					]}
					onclick={() => {
						void setClassroomViewMode('grid');
					}}
				>
					<LayoutGrid class="size-3.5" aria-hidden="true" />
					Grid
				</button>
			</div>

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
			{#if onTogglePresenter}
				<button
					type="button"
					class={[
						'inline-flex h-9 items-center gap-1 rounded-md border px-2.5 text-sm transition-colors',
						presenterMode
							? 'border-primary bg-primary text-primary-foreground'
							: 'border-border hover:bg-muted'
					]}
					aria-pressed={presenterMode}
					aria-label={presenterMode ? 'Exit fullscreen classroom' : 'Fullscreen classroom'}
					title={presenterMode ? 'Exit fullscreen' : 'Fullscreen classroom'}
					onclick={onTogglePresenter}
					data-testid="classroom.presenter-toggle"
				>
					{#if presenterMode}
						<Minimize2 class="size-4" aria-hidden="true" />
					{:else}
						<Maximize2 class="size-4" aria-hidden="true" />
					{/if}
				</button>
			{/if}
		</div>
	</div>

	<!-- Banners -->
	{#if pendingSeatSwap && pendingSeatSwapStudent}
		<div
			class="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-400 bg-amber-50 px-4 py-2 text-sm text-amber-950 dark:border-amber-600 dark:bg-amber-950/70 dark:text-amber-100"
			role="status"
			data-testid="classroom.seat-swap-banner"
		>
			<span class="flex items-center gap-2 font-medium">
				<ArrowLeftRight class="size-4 shrink-0" aria-hidden="true" />
				<span>
					Swap seats — Choose who <strong
						>{studentDisplayName(pendingSeatSwapStudent, labelByStudentId)}</strong
					>
					swaps seats with (−{pendingSeatSwap.reward.points} pts)
				</span>
			</span>
			<span class="flex items-center gap-2 text-xs opacity-85">
				<span>
					Click any occupied or absent seat · Protected seats are locked · <kbd class="font-mono"
						>Esc</kbd
					> cancel
				</span>
				<button
					type="button"
					onclick={() => (pendingSeatSwap = null)}
					data-testid="classroom.seat-swap.banner-cancel"
					class="bg-background/80 hover:bg-background rounded-md border border-amber-500/60 px-2 py-0.5 text-xs font-semibold text-amber-950 transition-colors dark:text-amber-100"
				>
					Cancel
				</button>
			</span>
		</div>
	{:else if rollCallMode}
		<div
			class="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-400 bg-emerald-50 px-4 py-2 text-sm text-emerald-950 dark:border-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-100"
			role="status"
			data-testid="classroom.roll-call-banner"
		>
			<span class="font-medium">
				Roll Call mode — Unmarked students preview as Present until you click <strong>Done</strong>.
			</span>
			<span class="text-xs opacity-80">
				Select seats then press <kbd class="font-mono">A</kbd> Absent ·
				<kbd class="font-mono">L</kbd>
				Late · <kbd class="font-mono">E</kbd> Excused · <kbd class="font-mono">P</kbd> Present
			</span>
		</div>
	{:else if isViewingPast}
		<div
			class="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100"
			role="status"
			data-testid="classroom.past-banner"
		>
			<span class="font-medium">
				{#if isDefaultedToPriorLastClass}
					Outside class time · Showing last class ({formatEslMonthDay(viewingDate)})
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
			class="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-300 bg-sky-50 px-4 py-2 text-sm text-sky-900 dark:border-sky-700 dark:bg-sky-950 dark:text-sky-100"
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
			class="border-destructive/40 bg-destructive/10 text-destructive flex shrink-0 items-center justify-between gap-2 rounded-lg border px-4 py-2 text-sm"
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
		<p class="text-muted-foreground shrink-0 text-sm" data-testid="classroom.no-semester">
			No semester covers this date — attendance and points are read-only.
		</p>
	{/if}

	<!-- Main stage + slim 12rem side rail -->
	<div
		class={['relative grid min-h-0 flex-1 gap-3', railOpen && 'lg:grid-cols-[minmax(0,1fr)_12rem]']}
	>
		<div class="flex min-h-0 min-w-0 flex-col gap-2">
			{#if effectiveSeatMode === 'group' && savedSessionGroups && savedSessionGroups.teams.length > 0}
				<div
					class="flex shrink-0 flex-wrap items-center gap-1.5"
					role="group"
					aria-label="Select team"
					data-testid="classroom.team-select-bar"
				>
					<span class="text-muted-foreground text-xs font-semibold">Teams:</span>
					{#each savedSessionGroups.teams as team, idx (team.id)}
						{const allSelected = $derived(isTeamSelected(team))}
						<button
							type="button"
							aria-pressed={allSelected}
							data-testid={`classroom.team-select.${team.id}`}
							style:background-color={allSelected ? team.color : undefined}
							style:border-color={team.color}
							class={[
								'inline-flex h-7 items-center gap-1.5 rounded-full border-2 px-2.5 text-xs font-bold transition-colors',
								allSelected
									? 'text-white shadow-xs'
									: 'bg-background text-foreground hover:bg-muted'
							]}
							onclick={() => toggleTeamSelection(team)}
						>
							{#if !allSelected}
								<span
									class="size-2 rounded-full"
									style:background-color={team.color}
									aria-hidden="true"
								></span>
							{/if}
							T{idx + 1}
						</button>
					{/each}
				</div>
			{/if}

			{#if effectiveViewMode === '3d'}
				<ClassroomScene3D
					{cols}
					{rows}
					{axes}
					{visibleSeats}
					{activeStudents}
					{activeStudentById}
					{labelByStudentId}
					characterByStudentId={effectiveCharacterByStudentId}
					{selected}
					{topPerformerIds}
					{absentLastClassIds}
					protectedStudentIds={protectedSeatStudentIds}
					seatSwapSourceId={pendingSeatSwap?.studentId ?? null}
					{seatEffects}
					{missCountsByStudent}
					{groupTeamByStudentId}
					{effectiveSeatMode}
					{rollCallMode}
					{canEdit}
					{thresholdM}
					{thresholdW}
					{hasSeatedStudents}
					getAttendance={displayAttendanceFor}
					getSpendableBalance={spendablePoints}
					{formatTimeHHMM}
					onSeatClick={handleSeatClick}
					onSeatPointerDown={handleSeatPointerDown}
					onGridPointerMove={handleGridPointerMove}
					onClearSelection={clearSelectionFromEmptySpace}
					onOpenCharacterPicker={openTeacherCharacterPicker}
					onWebglUnavailable={() => {
						webglUnavailable = true;
					}}
					lastEffectSignal={sceneEffectSignal}
					paused={activeTool !== null ||
						setupDialogTab !== null ||
						activityDrawerOpen ||
						characterPickerTargetId !== null}
				/>
			{:else}
				<div
					class="border-border bg-muted/30 flex min-h-0 flex-1 touch-none flex-col gap-2 overflow-y-auto rounded-xl border p-3"
					data-testid="seat-grid.classroom"
					data-blackboard="bottom"
					data-seat-mode={effectiveSeatMode}
					onpointerdown={handleGridStagePointerDown}
					onpointermove={handleGridPointerMove}
					role="group"
					aria-label="Seating chart, teacher view"
				>
					{#if hasSeatedStudents}
						<div
							class="grid flex-1 gap-x-3 gap-y-2"
							style:grid-template-columns={`auto repeat(${cols}, minmax(0, 1fr))`}
							style:grid-auto-rows="minmax(4rem, 1fr)"
						>
							{#each axes.rowIndices as y (y)}
								<div
									class="bg-muted text-muted-foreground flex items-center justify-center self-stretch rounded-md px-1.5 text-xs font-semibold"
									aria-hidden="true"
								>
									R{y + 1}
								</div>
								{#each axes.colIndices as x (x)}
									{const seat = $derived(seatByCoord.get(`${x},${y}`))}
									{const student = $derived(
										seat ? activeStudentById.get(seat.studentId) : undefined
									)}
									<div data-testid={`seat-cell.${y}.${x}`} data-student-id={student?._id ?? ''}>
										{#if student}
											{@render seatCard(student, false)}
										{:else}
											<div
												class="border-border/60 size-full min-h-16 rounded-lg border border-dashed"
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
						class="shrink-0 rounded-md bg-emerald-900 py-1.5 text-center text-xs font-semibold tracking-widest text-emerald-50 uppercase dark:bg-emerald-950"
						data-testid="seat-grid.blackboard"
					>
						Blackboard
					</div>
				</div>
			{/if}

			{#if hasSeatedStudents && unseatedStudents.length > 0}
				<div
					class="border-border flex shrink-0 touch-none flex-wrap items-center gap-2 rounded-lg border border-dashed p-2"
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
				class="max-lg:bg-background/95 max-lg:border-border flex min-h-0 min-w-0 flex-col gap-3 overflow-y-auto max-lg:absolute max-lg:inset-y-0 max-lg:right-0 max-lg:z-20 max-lg:w-52 max-lg:rounded-xl max-lg:border max-lg:p-2 max-lg:shadow-xl max-lg:backdrop-blur"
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
								<li>
									<button
										type="button"
										aria-pressed={selected.has(entry.studentId)}
										data-testid={`classroom.rail.top-performer.${entry.studentId}`}
										onclick={() => toggleSelected(entry.studentId)}
										class={[
											'flex w-full items-center justify-between gap-2 rounded-md px-1.5 py-0.5 text-left text-sm transition-colors',
											selected.has(entry.studentId)
												? 'bg-primary/15 text-primary font-medium'
												: 'hover:bg-muted'
										]}
									>
										<span class="truncate">{entry.name}</span>
										<span class="font-semibold text-emerald-700 tabular-nums dark:text-emerald-300"
											>+{entry.netPoints}</span
										>
									</button>
								</li>
							{/each}
						</ol>
					{/if}
				</section>

				{#if !presenterMode}
					<section
						class="border-border rounded-xl border p-3"
						data-testid="classroom.top-disruptors"
					>
						<h3 class="mb-2 flex items-center gap-1.5 text-sm font-semibold">
							<Flame class="size-4 text-rose-500" aria-hidden="true" /> Needs Focus
						</h3>
						{#if disruptors.length === 0}
							<p class="text-muted-foreground text-sm">No deductions yet.</p>
						{:else}
							<ol class="flex flex-col gap-1">
								{#each disruptors as entry (entry.studentId)}
									<li>
										<button
											type="button"
											aria-pressed={selected.has(entry.studentId)}
											data-testid={`classroom.rail.disruptor.${entry.studentId}`}
											onclick={() => toggleSelected(entry.studentId)}
											class={[
												'flex w-full items-center justify-between gap-2 rounded-md px-1.5 py-0.5 text-left text-sm transition-colors',
												selected.has(entry.studentId)
													? 'bg-primary/15 text-primary font-medium'
													: 'hover:bg-muted'
											]}
										>
											<span class="truncate">{entry.name}</span>
											<span class="font-semibold text-rose-700 tabular-nums dark:text-rose-300"
												>{entry.netPoints}</span
											>
										</button>
									</li>
								{/each}
							</ol>
						{/if}
					</section>
				{/if}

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
					{:else if absentLastClassStudents.length === 0}
						<p class="text-sm text-emerald-700 dark:text-emerald-300">Full attendance last class</p>
					{:else}
						<ul class="flex flex-wrap gap-1">
							{#each absentLastClassStudents as item (item.studentId)}
								<li>
									{#if item.isActive}
										<button
											type="button"
											aria-pressed={selected.has(item.studentId)}
											data-testid={`classroom.rail.absent-last.${item.studentId}`}
											onclick={() => toggleSelected(item.studentId)}
											class={[
												'rounded-full px-2 py-0.5 text-sm transition-colors',
												selected.has(item.studentId)
													? 'bg-primary text-primary-foreground font-medium'
													: 'bg-muted hover:bg-muted/80'
											]}
										>
											{item.name}
										</button>
									{:else}
										<span class="bg-muted rounded-full px-2 py-0.5 text-sm">{item.name}</span>
									{/if}
								</li>
							{/each}
						</ul>
					{/if}
				</section>
			</aside>
		{/if}
	</div>

	<!-- Bottom action & tools dock -->
	<div
		class="border-border bg-background/95 sticky bottom-0 z-10 flex shrink-0 flex-wrap items-center gap-1.5 rounded-xl border p-2 shadow-lg backdrop-blur"
		data-testid="classroom.dock"
	>
		{#if pendingSeatSwap && pendingSeatSwapStudent}
			<div
				class="flex flex-wrap items-center gap-2 text-sm font-medium text-amber-900 dark:text-amber-100"
			>
				<ArrowLeftRight class="size-4 shrink-0" aria-hidden="true" />
				<span>
					Swapping <strong>{studentDisplayName(pendingSeatSwapStudent, labelByStudentId)}</strong> ·
					−{pendingSeatSwap.reward.points} pts
				</span>
			</div>
			<div class="ml-auto flex items-center gap-2">
				<button
					type="button"
					onclick={() => (pendingSeatSwap = null)}
					data-testid="classroom.seat-swap.cancel"
					class="border-border hover:bg-muted inline-flex h-10 items-center gap-1.5 rounded-lg border px-3.5 text-sm font-medium"
				>
					Cancel {@render kbd('Esc')}
				</button>
			</div>
		{:else if rollCallMode}
			<div class="flex flex-wrap items-center gap-1.5" role="group" aria-label="Roll call actions">
				<span
					class={[
						'inline-flex h-9 items-center rounded-full px-2.5 text-xs font-semibold tabular-nums',
						selectedCount > 0 ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground'
					]}
					aria-live="polite"
					data-testid="classroom.selection-count"
				>
					{selectedCount} selected
				</span>
				<button
					type="button"
					class="border-border hover:bg-muted inline-flex h-9 items-center gap-1 rounded-md border px-2.5 text-xs disabled:opacity-50"
					disabled={selectedCount === 0}
					onclick={() => {
						lastTap = null;
						selected.clear();
					}}
					data-testid="classroom.clear-selection"
				>
					Clear {@render kbd(keycap('clear'))}
				</button>
				<button
					type="button"
					disabled={selectedCount === 0}
					onclick={() => applyRollCallStatus('absent')}
					data-testid="classroom.roll-call.absent"
					class="border-border hover:bg-muted inline-flex h-10 items-center gap-1.5 rounded-lg border px-2.5 text-sm font-medium disabled:opacity-40"
				>
					<UserX class="size-4" aria-hidden="true" />
					Absent {@render kbd('A')}
				</button>
				<button
					type="button"
					disabled={selectedCount === 0}
					onclick={() => applyRollCallStatus('late')}
					data-testid="classroom.roll-call.late"
					class="inline-flex h-10 items-center gap-1.5 rounded-lg border border-amber-500/50 px-2.5 text-sm font-medium text-amber-700 hover:bg-amber-50 disabled:opacity-40 dark:text-amber-300 dark:hover:bg-amber-950"
				>
					<Clock class="size-4" aria-hidden="true" />
					Late {@render kbd('L')}
				</button>
				<button
					type="button"
					disabled={selectedCount === 0}
					onclick={() => applyRollCallStatus('excused_late')}
					data-testid="classroom.roll-call.excused-late"
					class="inline-flex h-10 items-center gap-1.5 rounded-lg border border-sky-500/50 px-2.5 text-sm font-medium text-sky-700 hover:bg-sky-50 disabled:opacity-40 dark:text-sky-300 dark:hover:bg-sky-950"
				>
					<Clock class="size-4" aria-hidden="true" />
					Excused Late {@render kbd('E')}
				</button>
				<button
					type="button"
					disabled={selectedCount === 0}
					onclick={() => applyRollCallStatus('present')}
					data-testid="classroom.roll-call.present"
					class="inline-flex h-10 items-center gap-1.5 rounded-lg border border-emerald-600/40 px-2.5 text-sm font-medium text-emerald-700 hover:bg-emerald-50 disabled:opacity-40 dark:text-emerald-300 dark:hover:bg-emerald-950"
				>
					<UserCheck class="size-4" aria-hidden="true" />
					Present {@render kbd('P')}
				</button>
				<button
					type="button"
					disabled={rollCallUndoStack.length === 0}
					onclick={undoRollCall}
					data-testid="classroom.roll-call.undo"
					class="border-border hover:bg-muted inline-flex h-10 items-center gap-1.5 rounded-lg border px-2.5 text-sm disabled:opacity-40"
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
					class="border-border hover:bg-muted inline-flex h-10 items-center gap-1.5 rounded-lg border px-3.5 text-sm font-medium"
				>
					Cancel {@render kbd('Esc')}
				</button>
				<button
					type="button"
					disabled={inFlight > 0}
					onclick={() => void commitRollCall()}
					data-testid="classroom.roll-call.done"
					class="inline-flex h-10 items-center gap-1.5 rounded-lg bg-emerald-600 px-4 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
				>
					<Check class="size-4" aria-hidden="true" />
					Done
				</button>
			</div>
		{:else}
			{#if canAct}
				<div class="flex flex-wrap items-center gap-1" role="group" aria-label="Selection">
					<span
						class={[
							'inline-flex h-9 items-center rounded-full px-2.5 text-xs font-semibold tabular-nums',
							selectedCount > 0 ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground'
						]}
						aria-live="polite"
						data-testid="classroom.selection-count"
					>
						{selectedCount} selected
					</span>
					{#if selectedCount === 0}
						<span
							class="text-muted-foreground hidden text-xs 2xl:inline"
							data-testid="classroom.selection-hint"
						>
							Click or drag seats
						</span>
					{/if}
					<button
						type="button"
						class="border-border hover:bg-muted inline-flex h-9 items-center gap-1 rounded-md border px-2.5 text-xs"
						onclick={() => {
							lastTap = null;
							selectAllNonAbsent();
						}}
						data-testid="classroom.select-all"
					>
						Select all {@render kbd(keycap('selectAll'))}
					</button>
					<button
						type="button"
						class="border-border hover:bg-muted inline-flex h-9 items-center gap-1 rounded-md border px-2.5 text-xs disabled:opacity-50"
						disabled={selectedCount === 0}
						onclick={() => {
							lastTap = null;
							selected.clear();
						}}
						data-testid="classroom.clear-selection"
					>
						Clear {@render kbd(keycap('clear'))}
					</button>
				</div>
				<div class="flex flex-wrap items-center gap-1.5" role="group" aria-label="Student actions">
					<button
						type="button"
						class="inline-flex h-10 touch-manipulation items-center gap-1 rounded-lg bg-emerald-600 px-2.5 text-sm font-medium text-white select-none hover:bg-emerald-700 disabled:pointer-events-none disabled:opacity-40"
						disabled={selectedCount === 0}
						title={selectedCount === 0 ? 'Click or drag seats to select students first' : undefined}
						onclick={() => (behaviorModalPolarity = 'positive')}
						data-testid="classroom.action.plus"
					>
						<Plus class="size-4" aria-hidden="true" />
						Positive {@render kbd(keycap('plus'))}
					</button>
					<button
						type="button"
						class="inline-flex h-10 touch-manipulation items-center gap-1 rounded-lg bg-rose-600 px-2.5 text-sm font-medium text-white select-none hover:bg-rose-700 disabled:pointer-events-none disabled:opacity-40"
						disabled={selectedCount === 0}
						title={selectedCount === 0 ? 'Click or drag seats to select students first' : undefined}
						onclick={() => (behaviorModalPolarity = 'negative')}
						data-testid="classroom.action.minus"
					>
						<Minus class="size-4" aria-hidden="true" />
						Negative {@render kbd(keycap('minus'))}
					</button>
					<button
						type="button"
						class="inline-flex h-10 touch-manipulation items-center gap-1 rounded-lg bg-amber-600 px-2.5 text-sm font-medium text-white select-none hover:bg-amber-700 disabled:pointer-events-none disabled:opacity-40"
						disabled={selectedCount === 0}
						title={selectedCount === 0 ? 'Click or drag seats to select students first' : undefined}
						onclick={() => (redeemModalOpen = true)}
						data-testid="classroom.action.redeem"
					>
						<Gift class="size-4" aria-hidden="true" />
						Redeem {@render kbd(keycap('redeem'))}
					</button>
					{#if selectedCount === 1}
						<button
							type="button"
							class="border-border hover:bg-muted inline-flex h-10 touch-manipulation items-center gap-1 rounded-lg border px-2.5 text-sm font-medium select-none"
							onclick={() => {
								const only = [...selected][0];
								if (only) openTeacherCharacterPicker(only);
							}}
							data-testid="classroom.change-character"
						>
							<Sparkles class="size-3.5 text-amber-500" aria-hidden="true" />
							Character
						</button>
					{/if}
				</div>
				<div class="flex flex-wrap items-center gap-1">
					<button
						type="button"
						class="border-border hover:bg-muted inline-flex h-10 touch-manipulation items-center gap-1 rounded-lg border px-2 text-sm select-none"
						onclick={undoLast}
						data-testid="classroom.undo"
					>
						<Undo2 class="size-4" aria-hidden="true" /> Undo {@render kbd(keycap('undo'))}
					</button>
					<button
						type="button"
						class={[
							'inline-flex h-10 touch-manipulation items-center gap-1 rounded-lg border px-2 text-sm select-none',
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

			<div class="ml-auto flex flex-wrap items-center gap-1" role="group" aria-label="Tools">
				{#each TOOL_BUTTONS as button (button.tool)}
					<button
						type="button"
						class={[
							'inline-flex h-10 touch-manipulation items-center gap-1 rounded-lg border px-2 text-sm select-none',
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
						'relative inline-flex h-10 touch-manipulation items-center gap-1 rounded-lg border px-2 text-sm select-none',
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
				<Popover.Root bind:open={shortcutsPopoverOpen}>
					<Popover.Trigger>
						{#snippet child({ props })}
							<button
								{...props}
								type="button"
								class="border-border hover:bg-muted inline-flex size-10 touch-manipulation items-center justify-center rounded-lg border select-none"
								aria-label="Keyboard shortcuts"
								title="Keyboard shortcuts"
								data-testid="classroom.shortcuts-help"
							>
								<Keyboard class="size-4" aria-hidden="true" />
							</button>
						{/snippet}
					</Popover.Trigger>
					<Popover.Content align="end" side="top" class="z-2100 w-72 space-y-3 p-3">
						<div class="flex items-center justify-between">
							<h4 class="text-xs font-semibold">Keyboard Shortcuts</h4>
						</div>
						<dl class="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1.5 text-xs">
							{#each SHORTCUT_LEGEND as item (item.action)}
								<dt class="text-muted-foreground">{item.label}</dt>
								<dd class="text-right">
									<kbd class="bg-muted rounded border px-1.5 py-0.5 font-mono text-[10px]">
										{keycap(item.action)}
									</kbd>
								</dd>
							{/each}
						</dl>
						<div class="border-border space-y-2 border-t pt-2">
							<label class="flex cursor-pointer items-center gap-2 text-xs">
								<input
									type="checkbox"
									class="size-3.5 rounded border accent-emerald-600"
									bind:checked={showKeycaps}
									data-testid="classroom.shortcuts-toggle-keycaps"
								/>
								<span>Show keycaps on buttons</span>
							</label>
							{#if canEdit}
								<button
									type="button"
									class="text-xs font-medium text-emerald-700 hover:underline dark:text-emerald-300"
									onclick={() => {
										shortcutsPopoverOpen = false;
										setupDialogTab = 'shortcuts';
									}}
								>
									Customize shortcuts…
								</button>
							{/if}
						</div>
					</Popover.Content>
				</Popover.Root>
				{#if canEdit}
					<button
						type="button"
						class="border-border hover:bg-muted inline-flex size-10 touch-manipulation items-center justify-center rounded-lg border select-none"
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
	doubleTapBehaviorId={doubleTapBehavior?.id ?? null}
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
	{changeSeatsBlockReason}
	canManage={canEdit}
	busy={inFlight > 0}
	onSelectReward={(reward) => {
		if (isChangeCharacterRewardId(reward.id) && selected.size === 1) {
			const only = [...selected][0];
			if (only) {
				redeemModalOpen = false;
				pendingCharacterRedeem = { studentId: only, reward };
				characterPickerTargetId = only;
				return;
			}
		}
		if (isChangeSeatsRewardId(reward.id)) {
			if (selected.size === 1 && changeSeatsBlockReason === null) {
				const only = [...selected][0];
				if (only) {
					redeemModalOpen = false;
					seatMode = 'regular';
					selected.clear();
					pendingSeatSwap = { studentId: only, reward };
				}
			}
			return;
		}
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

<CharacterPickerModal
	open={characterPickerTargetId !== null && characterPickerTargetStudent !== null}
	mode={pendingCharacterRedeem ? 'redeem' : 'teacher'}
	studentName={characterPickerTargetStudent
		? studentDisplayName(characterPickerTargetStudent, labelByStudentId)
		: 'Student'}
	currentCharacterId={characterPickerTargetId
		? (effectiveCharacterByStudentId.get(characterPickerTargetId) ?? 'cat')
		: 'cat'}
	ownerNameByCharacterId={characterPickerOwnerMap}
	studentBalance={characterPickerTargetId ? spendablePoints(characterPickerTargetId) : 0}
	redeemCost={pendingCharacterRedeem?.reward.points ?? 15}
	redeemLabel={pendingCharacterRedeem?.reward.label ?? 'Change character'}
	busy={inFlight > 0}
	onConfirm={handleCharacterPickerConfirm}
	onClose={closeCharacterPicker}
/>

{#if setupDialogTab !== null}
	<ClassSetupDialog
		{classId}
		{className}
		behaviors={classBehaviors}
		{hasCustomBehaviors}
		{doubleTapBehaviorId}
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
