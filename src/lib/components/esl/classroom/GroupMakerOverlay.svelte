<script lang="ts" module>
	import type { Id } from '$convex/_generated/dataModel';

	export interface ClassroomGroupTeam {
		id: string;
		name: string;
		color: string;
		studentIds: readonly Id<'esl_students'>[];
	}
</script>

<script lang="ts">
	import {
		AlertCircle,
		AlertTriangle,
		Check,
		FolderOpen,
		LayoutGrid,
		Maximize2,
		Minimize2,
		Minus,
		Pencil,
		Plus,
		Save,
		Shuffle,
		Swords,
		Trash2,
		Users,
		X
	} from '@lucide/svelte';
	import { useConvexClient } from 'convex-svelte';
	import { untrack } from 'svelte';
	import { SvelteMap, SvelteSet } from 'svelte/reactivity';
	import { api } from '$convex/_generated/api';
	import {
		DEFAULT_SEATING_COLS,
		DEFAULT_SEATING_ROWS,
		findSeatingConflicts,
		gridDisplayAxes,
		gridSeatId,
		placeOrSwapSeat,
		suggestGroupedSeats,
		type SeatPlacement,
		type SeatingLayout
	} from '$convex/shared/esl_seating';
	import { MAX_TEAMS, MIN_TEAMS } from '$convex/shared/games/brawl_arena';
	import { useEslQuery } from '$lib/esl/auth.svelte';
	import { generateBalancedGroups, GROUP_PALETTE } from '$lib/esl/classroom-tools';

	type GroupMode = 'pairs' | 'n_groups' | 'size_k';
	type GroupOverlayTab = 'teams' | 'seats';

	interface MutableGroupTeam {
		id: string;
		name: string;
		color: string;
		studentIds: Id<'esl_students'>[];
	}

	interface GroupStudent {
		id: Id<'esl_students'>;
		label: string;
		isAbsent: boolean;
	}

	interface Props {
		classId: Id<'esl_classes'>;
		semesterId: Id<'esl_semesters'> | null;
		date: string;
		students: readonly GroupStudent[];
		layout?: SeatingLayout;
		seats?: readonly SeatPlacement<Id<'esl_students'>>[];
		avoidGroups: readonly { studentIds: readonly Id<'esl_students'>[] }[];
		noisyStudentIds: readonly Id<'esl_students'>[];
		savedGroups: {
			kind: GroupMode;
			teams: readonly ClassroomGroupTeam[];
			seats?: readonly SeatPlacement<Id<'esl_students'>>[];
		} | null;
		canEdit: boolean;
		onLaunchBrawlWithGroups?: (teams: readonly ClassroomGroupTeam[]) => void;
		onUseGroupSeatsForToday?: (
			teams: readonly ClassroomGroupTeam[],
			seats: readonly SeatPlacement<Id<'esl_students'>>[]
		) => void;
		onClose: () => void;
	}

	const DEFAULT_LAYOUT: SeatingLayout = {
		kind: 'grid',
		cols: DEFAULT_SEATING_COLS,
		rows: DEFAULT_SEATING_ROWS,
		blackboardSide: 'front'
	};

	let {
		classId,
		semesterId,
		date,
		students,
		layout = DEFAULT_LAYOUT,
		seats = [],
		avoidGroups,
		noisyStudentIds,
		savedGroups,
		canEdit,
		onLaunchBrawlWithGroups,
		onUseGroupSeatsForToday,
		onClose
	}: Props = $props();

	const client = useConvexClient();
	const presetsQuery = useEslQuery(api.esl.classroom.listGroupPresets, () => ({ classId }));

	const MIN_GROUP_COUNT = 2;
	const MAX_GROUP_COUNT = MAX_TEAMS;
	const MIN_GROUP_SIZE = 2;
	const MAX_GROUP_SIZE = 8;

	function cloneTeams(teams: readonly ClassroomGroupTeam[]): MutableGroupTeam[] {
		return teams.map((team, idx) => ({
			id: team.id,
			name: team.name,
			color: team.color || GROUP_PALETTE[idx % GROUP_PALETTE.length],
			studentIds: [...team.studentIds]
		}));
	}

	function cloneSeats(
		list: readonly SeatPlacement<Id<'esl_students'>>[]
	): SeatPlacement<Id<'esl_students'>>[] {
		return list.map((seat) => ({ ...seat }));
	}

	const cols = $derived(layout.kind === 'grid' ? layout.cols : DEFAULT_SEATING_COLS);
	const rows = $derived(layout.kind === 'grid' ? layout.rows : DEFAULT_SEATING_ROWS);
	const teacherAxes = $derived(gridDisplayAxes('teacher', cols, rows));
	const studentAxes = $derived(gridDisplayAxes('student', cols, rows));

	let activeOverlayTab = $state<GroupOverlayTab>('teams');
	let leftChartMode = $state<'clustered' | 'regular'>(
		untrack(() => (savedGroups && savedGroups.teams.length > 0 ? 'clustered' : 'regular'))
	);
	let seatPreviewOrientation = $state<'teacher' | 'student'>('teacher');
	let modeSelection = $state<GroupMode | null>(null);
	let groupCount = $state(4);
	let groupSize = $state(4);
	let skipAbsent = $state(true);
	let respectAvoid = $state(true);

	let localTeams = $state<MutableGroupTeam[] | null>(null);
	let localKind = $state<GroupMode | null>(null);
	let localGroupSeats = $state<SeatPlacement<Id<'esl_students'>>[] | null>(null);
	let dirty = $state(false);
	let isFullscreen = $state(false);

	// Presets UI state
	let loadedPresetId = $state<Id<'esl_group_presets'> | null>(null);
	let presetNameInput = $state('');
	let savePlanPromptOpen = $state(false);
	let planNameInput = $state('');

	// Teams manual seat-chart assignment state
	let activeTeamIndex = $state<number | null>(null);
	const stagedSeatIds = new SvelteSet<Id<'esl_students'>>();
	let draggingSeats = false;
	let dragAction: 'assign' | 'remove' = 'assign';
	let swapSource = $state<{ teamIndex: number; studentId: Id<'esl_students'> } | null>(null);

	// Group Seat Chart swap state
	let selectedGroupSeatStudentId = $state<Id<'esl_students'> | null>(null);
	let draggingGroupSeatStudentId = $state<Id<'esl_students'> | null>(null);

	let saving = $state(false);
	let savingPreset = $state(false);
	let savingPlan = $state(false);
	let applyingToday = $state(false);
	let clearing = $state(false);
	let launching = $state(false);
	let savedFeedback = $state<string | null>(null);
	let errorMessage = $state<string | null>(null);

	let feedbackTimeoutId: ReturnType<typeof setTimeout> | null = null;

	$effect(() => {
		return () => {
			if (feedbackTimeoutId !== null) {
				clearTimeout(feedbackTimeoutId);
				feedbackTimeoutId = null;
			}
		};
	});

	const presets = $derived(presetsQuery.data ?? []);
	const loadedPreset = $derived(
		loadedPresetId ? (presets.find((preset) => preset._id === loadedPresetId) ?? null) : null
	);

	const mode = $derived<GroupMode>(modeSelection ?? savedGroups?.kind ?? 'n_groups');
	const draftKind = $derived<GroupMode>(localKind ?? savedGroups?.kind ?? mode);
	const draftTeams = $derived<MutableGroupTeam[]>(
		localTeams ?? (savedGroups ? cloneTeams(savedGroups.teams) : [])
	);
	const effectiveLeftChartMode = $derived<'clustered' | 'regular'>(
		draftTeams.length === 0 ? 'regular' : leftChartMode
	);

	const indexedAvoidGroups = $derived(
		avoidGroups.map((group, index) => ({
			id: `avoid-${index}`,
			studentIds: [...group.studentIds]
		}))
	);
	const effectiveAvoidGroups = $derived(respectAvoid ? indexedAvoidGroups : []);

	const studentById = $derived.by(() => {
		const map = new SvelteMap<Id<'esl_students'>, GroupStudent>();
		for (const student of students) {
			map.set(student.id, student);
		}
		return map;
	});

	function recomputeSuggestedSeats(
		teamsToPlace: readonly MutableGroupTeam[]
	): SeatPlacement<Id<'esl_students'>>[] {
		if (teamsToPlace.length === 0) return [];
		const result = suggestGroupedSeats({
			teams: teamsToPlace.map((team) => ({
				id: team.id,
				studentIds: team.studentIds.filter((id) => studentById.has(id))
			})),
			avoidGroups: effectiveAvoidGroups,
			cols,
			rows
		});
		return result.seats;
	}

	const draftGroupSeats = $derived<SeatPlacement<Id<'esl_students'>>[]>(
		localGroupSeats ??
			(savedGroups?.seats && savedGroups.seats.length > 0
				? cloneSeats(savedGroups.seats)
				: recomputeSuggestedSeats(draftTeams))
	);

	const groupSeatConflicts = $derived(findSeatingConflicts(draftGroupSeats, effectiveAvoidGroups));
	const conflictedGroupSeatIds = $derived(
		new Set(groupSeatConflicts.flatMap((c) => [c.studentA, c.studentB]))
	);

	const teamIndexByStudentId = $derived.by(() => {
		const map = new SvelteMap<Id<'esl_students'>, number>();
		draftTeams.forEach((team, idx) => {
			for (const studentId of team.studentIds) {
				map.set(studentId, idx);
			}
		});
		return map;
	});

	const visibleSeats = $derived(
		seats.filter(
			(seat) => studentById.has(seat.studentId) && seat.x >= 0 && seat.x < cols && seat.y < rows
		)
	);
	const seatByCoord = $derived.by(() => {
		const map = new SvelteMap<string, SeatPlacement<Id<'esl_students'>>>();
		for (const seat of visibleSeats) {
			map.set(`${seat.x},${seat.y}`, seat);
		}
		return map;
	});
	const groupSeatByCoord = $derived.by(() => {
		const map = new SvelteMap<string, SeatPlacement<Id<'esl_students'>>>();
		for (const seat of draftGroupSeats) {
			if (studentById.has(seat.studentId) && seat.x >= 0 && seat.x < cols && seat.y < rows) {
				map.set(`${seat.x},${seat.y}`, seat);
			}
		}
		return map;
	});
	const groupSeatedIds = $derived(new Set(draftGroupSeats.map((seat) => seat.studentId)));
	const unseatedInGroupChart = $derived(
		students.filter((student) => !groupSeatedIds.has(student.id))
	);

	const seatedIds = $derived(new Set(visibleSeats.map((seat) => seat.studentId)));
	const hasSeatedStudents = $derived(visibleSeats.length > 0);
	const unseatedStudents = $derived(students.filter((student) => !seatedIds.has(student.id)));

	const effectiveActiveTeamIndex = $derived(
		activeTeamIndex !== null && draftTeams[activeTeamIndex] ? activeTeamIndex : null
	);

	const eligibleStudents = $derived(
		skipAbsent ? students.filter((student) => !student.isAbsent) : students
	);

	const totalAssigned = $derived(draftTeams.reduce((sum, team) => sum + team.studentIds.length, 0));

	const canLaunchBrawl = $derived(
		draftTeams.length >= MIN_TEAMS &&
			draftTeams.length <= MAX_TEAMS &&
			draftTeams.every((team) => team.studentIds.length > 0)
	);

	const previewAxes = $derived(
		isFullscreen || seatPreviewOrientation === 'student' ? studentAxes : teacherAxes
	);

	const gridColumnsClass = $derived.by(() => {
		const count = draftTeams.length;
		if (count <= 2) return 'grid-cols-1 md:grid-cols-2';
		if (count === 3) return 'grid-cols-1 md:grid-cols-3';
		if (count === 4) return 'grid-cols-1 sm:grid-cols-2 xl:grid-cols-4';
		if (count <= 6) return 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3';
		return 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4';
	});

	const editGridColumnsClass = $derived.by(() => {
		const count = draftTeams.length;
		if (count <= 1) return 'grid-cols-1';
		return 'grid-cols-1 sm:grid-cols-2';
	});

	function showSavedFeedback(message: string) {
		savedFeedback = message;
		if (feedbackTimeoutId !== null) clearTimeout(feedbackTimeoutId);
		feedbackTimeoutId = setTimeout(() => {
			savedFeedback = null;
			feedbackTimeoutId = null;
		}, 2600);
	}

	function clampGroupCount(value: number): number {
		if (!Number.isFinite(value)) return groupCount;
		return Math.max(MIN_GROUP_COUNT, Math.min(MAX_GROUP_COUNT, Math.round(value)));
	}

	function clampGroupSize(value: number): number {
		if (!Number.isFinite(value)) return groupSize;
		return Math.max(MIN_GROUP_SIZE, Math.min(MAX_GROUP_SIZE, Math.round(value)));
	}

	function applyTeamsUpdate(
		nextTeams: MutableGroupTeam[],
		nextKind: GroupMode,
		options: { nextSeats?: SeatPlacement<Id<'esl_students'>>[] | null } = {}
	) {
		localTeams = nextTeams;
		localKind = nextKind;
		localGroupSeats =
			options.nextSeats !== undefined ? options.nextSeats : recomputeSuggestedSeats(nextTeams);
		selectedGroupSeatStudentId = null;
		dirty = true;
		savedFeedback = null;
	}

	function handleGenerate() {
		errorMessage = null;
		swapSource = null;
		activeTeamIndex = null;
		stagedSeatIds.clear();

		const generated = generateBalancedGroups({
			studentIds: eligibleStudents.map((student) => student.id),
			mode,
			value: mode === 'n_groups' ? groupCount : mode === 'size_k' ? groupSize : 2,
			avoidGroups,
			noisyStudentIds,
			respectAvoid
		});

		const nextTeams = generated.map((team, idx) => ({
			id: team.id,
			name: team.name,
			color: team.color || GROUP_PALETTE[idx % GROUP_PALETTE.length],
			studentIds: [...team.studentIds]
		}));
		leftChartMode = 'clustered';
		applyTeamsUpdate(nextTeams, mode);
	}

	function handleReshuffleGroupSeats() {
		if (draftTeams.length === 0) return;
		localGroupSeats = recomputeSuggestedSeats(draftTeams);
		selectedGroupSeatStudentId = null;
		dirty = true;
		showSavedFeedback('Reshuffled grouped seats');
	}

	function nextManualTeamId(existing: readonly MutableGroupTeam[]): string {
		let num = existing.length + 1;
		const used = new Set(existing.map((team) => team.id));
		while (used.has(`grp-${num}`)) num += 1;
		return `grp-${num}`;
	}

	function assignStudentsToTeam(studentIds: readonly Id<'esl_students'>[], targetTeamIdx: number) {
		if (studentIds.length === 0) return;
		const next = cloneTeams(draftTeams);
		const targetTeam = next[targetTeamIdx];
		if (!targetTeam) return;
		const movingSet = new Set(studentIds);
		for (let i = 0; i < next.length; i += 1) {
			if (i === targetTeamIdx) continue;
			next[i].studentIds = next[i].studentIds.filter((id) => !movingSet.has(id));
		}
		const alreadyInTarget = new SvelteSet(targetTeam.studentIds);
		let changed = false;
		for (const id of studentIds) {
			if (!alreadyInTarget.has(id)) {
				targetTeam.studentIds.push(id);
				alreadyInTarget.add(id);
				changed = true;
			}
		}
		if (!changed) {
			const movedOut = next.some(
				(team, idx) =>
					idx !== targetTeamIdx && team.studentIds.length !== draftTeams[idx]?.studentIds.length
			);
			if (!movedOut) return;
		}
		stagedSeatIds.clear();
		swapSource = null;
		applyTeamsUpdate(next, draftKind);
	}

	function removeStudentFromTeam(studentId: Id<'esl_students'>, teamIdx: number) {
		const currentTeam = draftTeams[teamIdx];
		if (!currentTeam || !currentTeam.studentIds.includes(studentId)) return;
		const next = cloneTeams(draftTeams);
		next[teamIdx].studentIds = next[teamIdx].studentIds.filter((id) => id !== studentId);
		if (swapSource?.studentId === studentId) swapSource = null;
		applyTeamsUpdate(next, draftKind);
	}

	function addManualGroup(initialStudentIds: readonly Id<'esl_students'>[] = []) {
		if (draftTeams.length >= MAX_TEAMS) return;
		const next = cloneTeams(draftTeams);
		const movingSet = new Set(initialStudentIds);
		for (const team of next) {
			team.studentIds = team.studentIds.filter((id) => !movingSet.has(id));
		}
		const id = nextManualTeamId(next);
		const color = GROUP_PALETTE[next.length % GROUP_PALETTE.length];
		next.push({
			id,
			name: `Team ${next.length + 1}`,
			color,
			studentIds: [...new Set(initialStudentIds)]
		});
		activeTeamIndex = next.length - 1;
		leftChartMode = 'regular';
		stagedSeatIds.clear();
		swapSource = null;
		errorMessage = null;
		applyTeamsUpdate(next, localKind ?? savedGroups?.kind ?? 'n_groups');
	}

	function deleteGroup(teamIdx: number) {
		if (!draftTeams[teamIdx]) return;
		const next = cloneTeams(draftTeams).filter((_, idx) => idx !== teamIdx);
		if (activeTeamIndex === teamIdx) activeTeamIndex = null;
		else if (activeTeamIndex !== null && activeTeamIndex > teamIdx) {
			activeTeamIndex -= 1;
		}
		swapSource = null;
		applyTeamsUpdate(next, draftKind);
	}

	function handleTeamHeaderClick(teamIdx: number) {
		if (isFullscreen) return;
		if (stagedSeatIds.size > 0) {
			assignStudentsToTeam([...stagedSeatIds], teamIdx);
			activeTeamIndex = teamIdx;
			leftChartMode = 'regular';
			return;
		}
		const nextActive = effectiveActiveTeamIndex === teamIdx ? null : teamIdx;
		activeTeamIndex = nextActive;
		if (nextActive !== null) leftChartMode = 'regular';
	}

	function applySeatInteraction(studentId: Id<'esl_students'>, action: 'assign' | 'remove') {
		const targetIdx = effectiveActiveTeamIndex;
		if (targetIdx !== null) {
			if (action === 'assign') assignStudentsToTeam([studentId], targetIdx);
			else removeStudentFromTeam(studentId, targetIdx);
		} else {
			if (action === 'assign') stagedSeatIds.add(studentId);
			else stagedSeatIds.delete(studentId);
		}
	}

	function handleSeatPointerDown(event: PointerEvent, studentId: Id<'esl_students'>) {
		if (isFullscreen) return;
		event.preventDefault();
		const target = event.currentTarget;
		if (target instanceof Element && target.hasPointerCapture(event.pointerId)) {
			target.releasePointerCapture(event.pointerId);
		}
		const targetIdx = effectiveActiveTeamIndex;
		dragAction =
			targetIdx !== null
				? teamIndexByStudentId.get(studentId) === targetIdx
					? 'remove'
					: 'assign'
				: stagedSeatIds.has(studentId)
					? 'remove'
					: 'assign';
		draggingSeats = true;
		applySeatInteraction(studentId, dragAction);
	}

	function handleSeatKeyboardClick(event: MouseEvent, studentId: Id<'esl_students'>) {
		if (isFullscreen || event.detail !== 0) return;
		const targetIdx = effectiveActiveTeamIndex;
		const action: 'assign' | 'remove' =
			targetIdx !== null
				? teamIndexByStudentId.get(studentId) === targetIdx
					? 'remove'
					: 'assign'
				: stagedSeatIds.has(studentId)
					? 'remove'
					: 'assign';
		applySeatInteraction(studentId, action);
	}

	function handleSeatGridPointerMove(event: PointerEvent) {
		if (!draggingSeats || isFullscreen) return;
		const el = document.elementFromPoint(event.clientX, event.clientY);
		const btn = el?.closest<HTMLElement>('[data-group-seat-id]');
		const rawId = btn?.dataset.groupSeatId;
		if (!rawId) return;
		const matched = students.find((student) => student.id === rawId);
		if (matched) applySeatInteraction(matched.id, dragAction);
	}

	function stopDraggingSeats() {
		draggingSeats = false;
	}

	function handleRowAssign(y: number) {
		const rowStudentIds: Id<'esl_students'>[] = [];
		for (const x of teacherAxes.colIndices) {
			const seat = seatByCoord.get(`${x},${y}`);
			if (!seat) continue;
			const student = studentById.get(seat.studentId);
			if (!student || (skipAbsent && student.isAbsent)) continue;
			rowStudentIds.push(student.id);
		}
		if (rowStudentIds.length === 0) return;
		if (effectiveActiveTeamIndex !== null) {
			assignStudentsToTeam(rowStudentIds, effectiveActiveTeamIndex);
		} else {
			for (const id of rowStudentIds) stagedSeatIds.add(id);
		}
	}

	function handleStudentChipClick(teamIndex: number, studentId: Id<'esl_students'>) {
		if (isFullscreen) return;
		if (!swapSource) {
			swapSource = { teamIndex, studentId };
			return;
		}
		if (swapSource.teamIndex === teamIndex && swapSource.studentId === studentId) {
			swapSource = null;
			return;
		}

		const next = cloneTeams(draftTeams);
		const sourceTeam = next[swapSource.teamIndex];
		const targetTeam = next[teamIndex];
		if (!sourceTeam || !targetTeam) {
			swapSource = null;
			return;
		}

		const sourcePos = sourceTeam.studentIds.indexOf(swapSource.studentId);
		const targetPos = targetTeam.studentIds.indexOf(studentId);
		if (sourcePos === -1 || targetPos === -1) {
			swapSource = null;
			return;
		}

		const sourceId = sourceTeam.studentIds[sourcePos];
		const targetId = targetTeam.studentIds[targetPos];
		sourceTeam.studentIds[sourcePos] = targetId;
		targetTeam.studentIds[targetPos] = sourceId;
		swapSource = null;
		applyTeamsUpdate(next, draftKind);
	}

	// ── Group Seat Chart click/drag swap handlers ────────────────────────────
	function handleGroupSeatClick(x: number, y: number, occupantId: Id<'esl_students'> | null) {
		if (isFullscreen) return;
		if (!selectedGroupSeatStudentId) {
			if (occupantId) selectedGroupSeatStudentId = occupantId;
			return;
		}
		if (selectedGroupSeatStudentId === occupantId) {
			selectedGroupSeatStudentId = null;
			return;
		}
		localGroupSeats = placeOrSwapSeat(draftGroupSeats, selectedGroupSeatStudentId, { x, y });
		selectedGroupSeatStudentId = null;
		dirty = true;
	}

	function handleGroupSeatDragStart(event: DragEvent, studentId: Id<'esl_students'>) {
		if (isFullscreen) return;
		draggingGroupSeatStudentId = studentId;
		event.dataTransfer?.setData('text/plain', studentId);
		if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
	}

	function handleGroupSeatDrop(event: DragEvent, x: number, y: number) {
		if (isFullscreen) return;
		event.preventDefault();
		const dropped =
			draggingGroupSeatStudentId ??
			(event.dataTransfer?.getData('text/plain') as Id<'esl_students'> | '');
		draggingGroupSeatStudentId = null;
		if (!dropped || !studentById.has(dropped)) return;
		localGroupSeats = placeOrSwapSeat(draftGroupSeats, dropped, { x, y });
		selectedGroupSeatStudentId = null;
		dirty = true;
	}

	// ── Reusable Presets handlers ────────────────────────────────────────────
	function handleLoadPreset(presetId: string) {
		const preset = presets.find((p) => p._id === presetId);
		if (!preset) {
			loadedPresetId = null;
			return;
		}
		loadedPresetId = preset._id;
		presetNameInput = preset.name;
		const nextTeams = cloneTeams(preset.teams);
		const groupedStudentIds = new Set(
			nextTeams.flatMap((team) => team.studentIds.filter((id) => studentById.has(id)))
		);
		const filteredPresetSeats = preset.seats
			? preset.seats
					.filter((seat) => studentById.has(seat.studentId))
					.map((seat) => ({ ...seat, seatId: gridSeatId(seat.x, seat.y) }))
			: [];
		const presetSeatStudentIds = new Set(filteredPresetSeats.map((seat) => seat.studentId));
		const coversAllGrouped =
			filteredPresetSeats.length > 0 &&
			[...groupedStudentIds].every((id) => presetSeatStudentIds.has(id));
		const validSeats = coversAllGrouped ? filteredPresetSeats : recomputeSuggestedSeats(nextTeams);
		localTeams = nextTeams;
		localKind = preset.kind;
		modeSelection = preset.kind;
		localGroupSeats = validSeats;
		leftChartMode = 'clustered';
		dirty = false;
		errorMessage = null;
		showSavedFeedback(`Loaded "${preset.name}"`);
	}

	async function handleSavePreset(overwriteExisting: boolean) {
		if (!canEdit || draftTeams.length === 0 || savingPreset) return;
		const name = presetNameInput.trim();
		if (!name) {
			errorMessage = 'Enter a name to save this group preset.';
			return;
		}
		savingPreset = true;
		errorMessage = null;
		try {
			const presetId = await client.mutation(api.esl.classroom.saveGroupPreset, {
				classId,
				...(overwriteExisting && loadedPresetId ? { presetId: loadedPresetId } : {}),
				name,
				kind: draftKind,
				teams: draftTeams.map((team) => ({
					id: team.id,
					name: team.name,
					color: team.color,
					studentIds: [...team.studentIds]
				})),
				seats: cloneSeats(draftGroupSeats)
			});
			loadedPresetId = presetId;
			dirty = false;
			showSavedFeedback(overwriteExisting ? `Updated "${name}"` : `Saved preset "${name}"`);
		} catch (error) {
			errorMessage = error instanceof Error ? error.message : 'Could not save group preset.';
		} finally {
			savingPreset = false;
		}
	}

	async function handleRenamePreset() {
		if (!canEdit || !loadedPresetId || savingPreset) return;
		const name = presetNameInput.trim();
		if (!name) {
			errorMessage = 'Preset name cannot be empty.';
			return;
		}
		savingPreset = true;
		errorMessage = null;
		try {
			await client.mutation(api.esl.classroom.renameGroupPreset, {
				presetId: loadedPresetId,
				name
			});
			showSavedFeedback(`Renamed preset to "${name}"`);
		} catch (error) {
			errorMessage = error instanceof Error ? error.message : 'Could not rename preset.';
		} finally {
			savingPreset = false;
		}
	}

	async function handleDeletePreset() {
		if (!canEdit || !loadedPresetId || savingPreset) return;
		savingPreset = true;
		errorMessage = null;
		try {
			const deletedName = loadedPreset?.name ?? 'preset';
			await client.mutation(api.esl.classroom.deleteGroupPreset, { presetId: loadedPresetId });
			loadedPresetId = null;
			presetNameInput = '';
			showSavedFeedback(`Deleted "${deletedName}"`);
		} catch (error) {
			errorMessage = error instanceof Error ? error.message : 'Could not delete preset.';
		} finally {
			savingPreset = false;
		}
	}

	// ── Session persistence & seating plan export ────────────────────────────
	async function persistGroups(
		teamsToSave: readonly MutableGroupTeam[],
		kindToSave: GroupMode,
		seatsToSave?: readonly SeatPlacement<Id<'esl_students'>>[]
	) {
		if (!semesterId) return false;
		await client.mutation(api.esl.classroom.saveSessionGroups, {
			classId,
			semesterId,
			date,
			kind: kindToSave,
			teams: teamsToSave.map((team) => ({
				id: team.id,
				name: team.name,
				color: team.color,
				studentIds: [...team.studentIds]
			})),
			...(seatsToSave !== undefined ? { seats: cloneSeats(seatsToSave) } : {})
		});
		return true;
	}

	async function handleSave() {
		if (!canEdit || !semesterId || draftTeams.length === 0 || saving) return;
		saving = true;
		errorMessage = null;
		savedFeedback = null;
		const snapshot = cloneTeams(draftTeams);
		const seatsSnapshot = cloneSeats(draftGroupSeats);
		const kindSnapshot = draftKind;
		try {
			await persistGroups(snapshot, kindSnapshot, seatsSnapshot);
			localTeams = snapshot;
			localGroupSeats = seatsSnapshot;
			localKind = kindSnapshot;
			dirty = false;
			showSavedFeedback('Groups saved');
		} catch (error) {
			errorMessage = error instanceof Error ? error.message : 'Could not save groups.';
		} finally {
			saving = false;
		}
	}

	async function handleUseForTodayBoard() {
		if (!canEdit || !semesterId || draftGroupSeats.length === 0 || applyingToday) return;
		applyingToday = true;
		errorMessage = null;
		const snapshot = cloneTeams(draftTeams);
		const seatsSnapshot = cloneSeats(draftGroupSeats);
		try {
			await persistGroups(snapshot, draftKind, seatsSnapshot);
			dirty = false;
			onUseGroupSeatsForToday?.(snapshot, seatsSnapshot);
		} catch (error) {
			errorMessage = error instanceof Error ? error.message : 'Could not apply grouped seats.';
		} finally {
			applyingToday = false;
		}
	}

	async function handleSaveAsSeatingPlan(event: SubmitEvent) {
		event.preventDefault();
		if (!canEdit || draftGroupSeats.length === 0 || savingPlan) return;
		const name = planNameInput.trim();
		if (!name) {
			errorMessage = 'Enter a seating plan name.';
			return;
		}
		savingPlan = true;
		errorMessage = null;
		try {
			await client.mutation(api.esl.seating.createChart, {
				classId,
				name,
				layout,
				seats: cloneSeats(draftGroupSeats),
				setActive: false
			});
			savePlanPromptOpen = false;
			planNameInput = '';
			showSavedFeedback(`Saved seating plan "${name}"`);
		} catch (error) {
			errorMessage = error instanceof Error ? error.message : 'Could not save seating plan.';
		} finally {
			savingPlan = false;
		}
	}

	async function handleClear() {
		if (clearing) return;
		errorMessage = null;
		savedFeedback = null;
		swapSource = null;
		activeTeamIndex = null;
		loadedPresetId = null;
		leftChartMode = 'regular';
		selectedGroupSeatStudentId = null;
		stagedSeatIds.clear();
		localTeams = [];
		localGroupSeats = [];
		localKind = mode;
		dirty = false;

		if (savedGroups && canEdit) {
			clearing = true;
			try {
				await client.mutation(api.esl.classroom.clearSessionGroups, {
					classId,
					date
				});
				showSavedFeedback('Groups cleared');
			} catch (error) {
				errorMessage = error instanceof Error ? error.message : 'Could not clear saved groups.';
			} finally {
				clearing = false;
			}
		}
	}

	async function handleLaunchBrawl() {
		if (!canLaunchBrawl || launching || saving) return;
		launching = true;
		errorMessage = null;
		const teamsToLaunch = cloneTeams(draftTeams);
		const seatsSnapshot = cloneSeats(draftGroupSeats);
		const kindSnapshot = draftKind;
		try {
			if (dirty && canEdit && semesterId) {
				try {
					await persistGroups(teamsToLaunch, kindSnapshot, seatsSnapshot);
					localTeams = teamsToLaunch;
					localGroupSeats = seatsSnapshot;
					localKind = kindSnapshot;
					dirty = false;
				} catch (error) {
					errorMessage =
						error instanceof Error
							? `Groups were kept for launch, but could not be saved: ${error.message}`
							: 'Groups were kept for launch, but could not be saved.';
				}
			}
			onLaunchBrawlWithGroups?.(teamsToLaunch);
		} finally {
			launching = false;
		}
	}

	function handleWindowKeydown(event: KeyboardEvent) {
		if (event.code !== 'Escape') return;
		event.preventDefault();
		if (savePlanPromptOpen) {
			savePlanPromptOpen = false;
			return;
		}
		if (isFullscreen) {
			isFullscreen = false;
			return;
		}
		onClose();
	}
</script>

<svelte:window
	onkeydown={handleWindowKeydown}
	onpointerup={stopDraggingSeats}
	onpointercancel={stopDraggingSeats}
/>

<div
	class="fixed inset-0 z-50 flex flex-col bg-slate-950/96 text-white backdrop-blur-sm"
	role="dialog"
	aria-modal="true"
	aria-label="Group and Pair Maker"
	data-testid="classroom.groups-overlay"
>
	<!-- Header -->
	<header
		class="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-4 py-3 sm:px-6 sm:py-4"
	>
		<div class="flex min-w-0 items-center gap-2.5">
			<Users class="size-6 shrink-0 text-emerald-400" aria-hidden="true" />
			<div class="min-w-0">
				<h2 class="truncate text-lg font-bold sm:text-xl">Group &amp; Pair Maker</h2>
				{#if !isFullscreen}
					<p class="text-xs text-slate-400">
						{eligibleStudents.length} eligible · {draftTeams.length} group{draftTeams.length === 1
							? ''
							: 's'}
						{#if totalAssigned > 0}
							· {totalAssigned} assigned
						{/if}
					</p>
				{/if}
			</div>
		</div>

		<div class="flex flex-wrap items-center gap-2">
			<div
				class="inline-flex rounded-xl border border-slate-700 bg-slate-900 p-1"
				role="tablist"
				aria-label="Group view"
			>
				<button
					type="button"
					role="tab"
					aria-selected={activeOverlayTab === 'teams'}
					data-testid="classroom.groups.tab-teams"
					class="inline-flex min-h-8 items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold transition-colors {activeOverlayTab ===
					'teams'
						? 'bg-emerald-600 text-white'
						: 'text-slate-300 hover:bg-slate-800 hover:text-white'}"
					onclick={() => (activeOverlayTab = 'teams')}
				>
					<Users class="size-3.5" aria-hidden="true" />
					{isFullscreen ? 'Group Cards' : 'Teams'}
				</button>
				<button
					type="button"
					role="tab"
					aria-selected={activeOverlayTab === 'seats'}
					data-testid="classroom.groups.tab-seats"
					class="inline-flex min-h-8 items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold transition-colors {activeOverlayTab ===
					'seats'
						? 'bg-emerald-600 text-white'
						: 'text-slate-300 hover:bg-slate-800 hover:text-white'}"
					onclick={() => (activeOverlayTab = 'seats')}
				>
					<LayoutGrid class="size-3.5" aria-hidden="true" />
					{isFullscreen ? 'Seat Chart (180°)' : 'Group Seat Chart'}
				</button>
			</div>

			<button
				type="button"
				data-testid="classroom.groups.fullscreen"
				class="inline-flex min-h-10 touch-manipulation items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-sm font-semibold text-slate-100 transition-colors select-none hover:bg-slate-800"
				onclick={() => (isFullscreen = !isFullscreen)}
				disabled={draftTeams.length === 0 && !isFullscreen}
			>
				{#if isFullscreen}
					<Minimize2 class="size-4" aria-hidden="true" />
					<span>Exit Projection</span>
				{:else}
					<Maximize2 class="size-4" aria-hidden="true" />
					<span>Project</span>
				{/if}
			</button>

			<button
				type="button"
				class="inline-flex size-10 touch-manipulation items-center justify-center rounded-lg border border-slate-700 bg-slate-900 text-slate-200 transition-colors select-none hover:bg-slate-800 hover:text-white"
				aria-label="Close group maker"
				onclick={onClose}
			>
				<X class="size-5" aria-hidden="true" />
			</button>
		</div>
	</header>

	{#if !isFullscreen}
		<!-- Setup & Presets Controls -->
		<section
			class="flex shrink-0 flex-col gap-3 border-b border-slate-800/80 bg-slate-900/55 px-4 py-3 sm:px-6"
		>
			<div class="flex flex-wrap items-center justify-between gap-3">
				<!-- Mode Selector -->
				<div class="flex flex-wrap items-center gap-2">
					<div
						class="inline-flex rounded-xl border border-slate-700 bg-slate-950 p-1"
						role="group"
						aria-label="Grouping mode"
					>
						<button
							type="button"
							class="min-h-9 touch-manipulation rounded-lg px-3 py-1.5 text-sm font-semibold transition-colors select-none {mode ===
							'pairs'
								? 'bg-emerald-600 text-white'
								: 'text-slate-300 hover:bg-slate-800 hover:text-white'}"
							onclick={() => (modeSelection = 'pairs')}
							aria-pressed={mode === 'pairs'}
						>
							Pairs
						</button>
						<button
							type="button"
							class="min-h-9 touch-manipulation rounded-lg px-3 py-1.5 text-sm font-semibold transition-colors select-none {mode ===
							'n_groups'
								? 'bg-emerald-600 text-white'
								: 'text-slate-300 hover:bg-slate-800 hover:text-white'}"
							onclick={() => (modeSelection = 'n_groups')}
							aria-pressed={mode === 'n_groups'}
						>
							N Groups
						</button>
						<button
							type="button"
							class="min-h-9 touch-manipulation rounded-lg px-3 py-1.5 text-sm font-semibold transition-colors select-none {mode ===
							'size_k'
								? 'bg-emerald-600 text-white'
								: 'text-slate-300 hover:bg-slate-800 hover:text-white'}"
							onclick={() => (modeSelection = 'size_k')}
							aria-pressed={mode === 'size_k'}
						>
							Size K
						</button>
					</div>

					{#if mode === 'n_groups'}
						<div
							class="inline-flex items-center gap-1 rounded-xl border border-slate-700 bg-slate-950 px-2 py-1"
						>
							<button
								type="button"
								class="inline-flex size-8 touch-manipulation items-center justify-center rounded-lg text-slate-200 select-none hover:bg-slate-800 disabled:opacity-40"
								aria-label="Decrease group count"
								disabled={groupCount <= MIN_GROUP_COUNT}
								onclick={() => (groupCount = clampGroupCount(groupCount - 1))}
							>
								<Minus class="size-4" aria-hidden="true" />
							</button>
							<input
								type="number"
								min={MIN_GROUP_COUNT}
								max={MAX_GROUP_COUNT}
								aria-label="Number of groups"
								class="w-12 bg-transparent text-center font-mono text-sm font-bold text-white focus:outline-none"
								value={groupCount}
								oninput={(e) => {
									const next = Number((e.currentTarget as HTMLInputElement).value);
									groupCount = clampGroupCount(next);
								}}
							/>
							<button
								type="button"
								class="inline-flex size-8 touch-manipulation items-center justify-center rounded-lg text-slate-200 select-none hover:bg-slate-800 disabled:opacity-40"
								aria-label="Increase group count"
								disabled={groupCount >= MAX_GROUP_COUNT}
								onclick={() => (groupCount = clampGroupCount(groupCount + 1))}
							>
								<Plus class="size-4" aria-hidden="true" />
							</button>
							<span class="pr-1 text-xs font-medium text-slate-400">groups</span>
						</div>
					{:else if mode === 'size_k'}
						<div
							class="inline-flex items-center gap-1 rounded-xl border border-slate-700 bg-slate-950 px-2 py-1"
						>
							<button
								type="button"
								class="inline-flex size-8 touch-manipulation items-center justify-center rounded-lg text-slate-200 select-none hover:bg-slate-800 disabled:opacity-40"
								aria-label="Decrease group size"
								disabled={groupSize <= MIN_GROUP_SIZE}
								onclick={() => (groupSize = clampGroupSize(groupSize - 1))}
							>
								<Minus class="size-4" aria-hidden="true" />
							</button>
							<input
								type="number"
								min={MIN_GROUP_SIZE}
								max={MAX_GROUP_SIZE}
								aria-label="Students per group"
								class="w-12 bg-transparent text-center font-mono text-sm font-bold text-white focus:outline-none"
								value={groupSize}
								oninput={(e) => {
									const next = Number((e.currentTarget as HTMLInputElement).value);
									groupSize = clampGroupSize(next);
								}}
							/>
							<button
								type="button"
								class="inline-flex size-8 touch-manipulation items-center justify-center rounded-lg text-slate-200 select-none hover:bg-slate-800 disabled:opacity-40"
								aria-label="Increase group size"
								disabled={groupSize >= MAX_GROUP_SIZE}
								onclick={() => (groupSize = clampGroupSize(groupSize + 1))}
							>
								<Plus class="size-4" aria-hidden="true" />
							</button>
							<span class="pr-1 text-xs font-medium text-slate-400">per group</span>
						</div>
					{/if}
				</div>

				<!-- Toggles -->
				<div class="flex flex-wrap items-center gap-2.5">
					<label
						class="flex min-h-9 cursor-pointer items-center gap-2 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm font-medium text-slate-200 select-none hover:bg-slate-800"
					>
						<input type="checkbox" bind:checked={skipAbsent} class="size-4 accent-emerald-500" />
						<span>Skip absent</span>
					</label>

					<label
						class="flex min-h-9 cursor-pointer items-center gap-2 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm font-medium text-slate-200 select-none hover:bg-slate-800"
					>
						<input type="checkbox" bind:checked={respectAvoid} class="size-4 accent-emerald-500" />
						<span>Respect keep-apart &amp; noisy</span>
					</label>

					<button
						type="button"
						data-testid="classroom.groups.generate"
						disabled={eligibleStudents.length === 0}
						onclick={handleGenerate}
						class="inline-flex min-h-10 touch-manipulation items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-bold text-white transition-colors select-none hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-40"
					>
						<Shuffle class="size-4" aria-hidden="true" />
						<span>{draftTeams.length > 0 ? 'Reshuffle' : 'Generate'}</span>
					</button>
				</div>
			</div>

			<!-- Reusable Saved Presets Row -->
			<div class="flex flex-wrap items-center gap-2 border-t border-slate-800/80 pt-2.5">
				<span class="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-400">
					<FolderOpen class="size-3.5" aria-hidden="true" />
					Presets:
				</span>
				<select
					aria-label="Load saved group preset"
					data-testid="classroom.groups.preset-select"
					value={loadedPresetId ?? ''}
					onchange={(e) => handleLoadPreset(e.currentTarget.value)}
					class="h-8 rounded-lg border border-slate-700 bg-slate-950 px-2.5 text-xs text-slate-100"
				>
					<option value="">
						{presets.length === 0 ? 'No saved presets' : 'Load saved preset…'}
					</option>
					{#each presets as preset (preset._id)}
						<option value={preset._id}>
							{preset.name} ({preset.teams.length} teams)
						</option>
					{/each}
				</select>

				{#if canEdit}
					<input
						type="text"
						maxlength="80"
						placeholder="Preset name…"
						aria-label="Group preset name"
						data-testid="classroom.groups.preset-name"
						bind:value={presetNameInput}
						class="h-8 w-44 rounded-lg border border-slate-700 bg-slate-950 px-2.5 text-xs text-white placeholder:text-slate-500"
					/>
					<button
						type="button"
						data-testid="classroom.groups.preset-save"
						disabled={draftTeams.length === 0 || !presetNameInput.trim() || savingPreset}
						onclick={() => void handleSavePreset(false)}
						class="inline-flex h-8 items-center gap-1 rounded-lg border border-emerald-500/60 bg-emerald-600/20 px-2.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-600/35 disabled:opacity-40"
					>
						<Save class="size-3.5" aria-hidden="true" />
						Save New
					</button>
					{#if loadedPresetId}
						<button
							type="button"
							data-testid="classroom.groups.preset-update"
							disabled={draftTeams.length === 0 || savingPreset}
							onclick={() => void handleSavePreset(true)}
							class="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 text-xs font-semibold text-slate-200 hover:bg-slate-800 disabled:opacity-40"
						>
							Update
						</button>
						<button
							type="button"
							data-testid="classroom.groups.preset-rename"
							disabled={!presetNameInput.trim() || savingPreset}
							onclick={() => void handleRenamePreset()}
							class="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 text-xs font-semibold text-slate-200 hover:bg-slate-800 disabled:opacity-40"
						>
							<Pencil class="size-3" aria-hidden="true" />
							Rename
						</button>
						<button
							type="button"
							data-testid="classroom.groups.preset-delete"
							disabled={savingPreset}
							aria-label="Delete loaded preset"
							onclick={() => void handleDeletePreset()}
							class="inline-flex size-8 items-center justify-center rounded-lg border border-slate-700 bg-slate-950 text-rose-300 hover:bg-rose-950/60 disabled:opacity-40"
						>
							<Trash2 class="size-3.5" aria-hidden="true" />
						</button>
					{/if}
				{/if}
			</div>

			{#if errorMessage}
				<div
					role="alert"
					class="flex items-center justify-between gap-3 rounded-lg border border-rose-500/60 bg-rose-950/75 px-3.5 py-2 text-sm text-rose-100"
				>
					<div class="flex items-center gap-2">
						<AlertCircle class="size-4 shrink-0 text-rose-400" aria-hidden="true" />
						<span>{errorMessage}</span>
					</div>
					<button
						type="button"
						class="inline-flex size-7 items-center justify-center rounded hover:bg-rose-900/80"
						aria-label="Dismiss error"
						onclick={() => (errorMessage = null)}
					>
						<X class="size-4" aria-hidden="true" />
					</button>
				</div>
			{/if}

			{#if savedFeedback}
				<div
					role="status"
					data-testid="classroom.groups.feedback"
					class="inline-flex w-fit items-center gap-1.5 rounded-lg border border-emerald-500/50 bg-emerald-950/60 px-3 py-1 text-xs font-semibold text-emerald-200"
				>
					<Check class="size-3.5" aria-hidden="true" />
					<span>{savedFeedback}</span>
				</div>
			{/if}
		</section>
	{/if}

	<!-- Main Workspace -->
	<main class="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
		{#if activeOverlayTab === 'seats'}
			<!-- Auto-Suggested Grouped Seat Chart (also 180° Student View in Project mode) -->
			<div
				class="flex h-full min-h-0 flex-col gap-3"
				data-testid="classroom.groups.seat-chart-view"
			>
				{#if !isFullscreen}
					<div class="flex flex-wrap items-center justify-between gap-2">
						<div class="flex flex-wrap items-center gap-2">
							<p class="text-xs text-slate-300">
								{#if selectedGroupSeatStudentId}
									Moving <strong>{studentById.get(selectedGroupSeatStudentId)?.label}</strong> — click
									any seat to swap.
								{:else}
									Click or drag any two seats to tweak grouped seating.
								{/if}
							</p>
							{#if seatPreviewOrientation === 'teacher' && groupSeatConflicts.length > 0}
								<span
									class="inline-flex items-center gap-1 rounded-full border border-amber-500/60 bg-amber-950/70 px-2.5 py-0.5 text-xs font-semibold text-amber-200"
									data-testid="classroom.groups.seat-conflicts"
								>
									<AlertTriangle class="size-3.5" aria-hidden="true" />
									{groupSeatConflicts.length} keep-apart conflict{groupSeatConflicts.length === 1
										? ''
										: 's'}
								</span>
							{/if}
						</div>

						<div class="flex flex-wrap items-center gap-2">
							<div
								class="inline-flex rounded-lg border border-slate-700 bg-slate-900 p-0.5 text-xs"
							>
								<button
									type="button"
									class="rounded-md px-2.5 py-1 font-semibold {seatPreviewOrientation === 'teacher'
										? 'bg-slate-700 text-white'
										: 'text-slate-400 hover:text-white'}"
									onclick={() => (seatPreviewOrientation = 'teacher')}
								>
									Teacher
								</button>
								<button
									type="button"
									class="rounded-md px-2.5 py-1 font-semibold {seatPreviewOrientation === 'student'
										? 'bg-slate-700 text-white'
										: 'text-slate-400 hover:text-white'}"
									onclick={() => (seatPreviewOrientation = 'student')}
								>
									Student (180°)
								</button>
							</div>
							<button
								type="button"
								data-testid="classroom.groups.reshuffle-seats"
								disabled={draftTeams.length === 0}
								onclick={handleReshuffleGroupSeats}
								class="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 text-xs font-semibold text-slate-100 hover:bg-slate-800 disabled:opacity-40"
							>
								<Shuffle class="size-3.5" aria-hidden="true" />
								Reshuffle seats
							</button>
						</div>
					</div>
				{/if}

				{#if draftTeams.length === 0}
					<div
						class="flex min-h-60 flex-1 flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-slate-700 bg-slate-900/35 p-8 text-center"
					>
						<LayoutGrid class="size-10 text-slate-600" aria-hidden="true" />
						<p class="text-sm font-semibold text-slate-200">
							Create or generate groups first to see the suggested grouped seat chart.
						</p>
					</div>
				{:else}
					<div
						class="flex min-h-0 flex-1 flex-col gap-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-4"
						data-blackboard={previewAxes.blackboardPosition}
					>
						{#if previewAxes.blackboardPosition === 'top'}
							<div
								class="rounded-lg border-2 border-emerald-800 bg-emerald-950 py-2.5 text-center text-sm font-bold tracking-[0.22em] text-emerald-100 uppercase"
							>
								Blackboard
							</div>
						{/if}

						<div
							class="grid min-h-0 flex-1 gap-2"
							style={`grid-template-columns: repeat(${cols}, minmax(0, 1fr)); grid-template-rows: repeat(${rows}, minmax(0, 1fr));`}
						>
							{#each previewAxes.rowIndices as y (y)}
								{#each previewAxes.colIndices as x (`${x},${y}`)}
									{const seat = $derived(groupSeatByCoord.get(`${x},${y}`))}
									{const student = $derived(seat ? studentById.get(seat.studentId) : undefined)}
									{const teamIdx = $derived(
										student ? teamIndexByStudentId.get(student.id) : undefined
									)}
									{const team = $derived(teamIdx !== undefined ? draftTeams[teamIdx] : undefined)}
									{const isConflicted = $derived(
										!isFullscreen &&
											seatPreviewOrientation === 'teacher' &&
											student !== undefined &&
											conflictedGroupSeatIds.has(student.id)
									)}
									{const isSelected = $derived(
										!isFullscreen &&
											student !== undefined &&
											selectedGroupSeatStudentId === student.id
									)}
									<button
										type="button"
										draggable={!isFullscreen && student !== undefined}
										data-testid={`groups.chart-seat.${y}.${x}`}
										data-team-id={team?.id ?? ''}
										style:border-color={team ? team.color : undefined}
										style:background-color={team ? `${team.color}30` : undefined}
										class={[
											'relative flex min-h-16 flex-col items-center justify-center gap-1 rounded-xl border-2 px-2 py-2 text-center transition-all select-none',
											student
												? 'text-white'
												: 'border-dashed border-slate-800 bg-slate-950/40 text-slate-600',
											isSelected && 'ring-2 ring-amber-300',
											isConflicted && 'ring-2 ring-amber-500'
										]}
										ondragstart={(event) => student && handleGroupSeatDragStart(event, student.id)}
										ondragover={(event) => {
											if (!isFullscreen) event.preventDefault();
										}}
										ondrop={(event) => handleGroupSeatDrop(event, x, y)}
										onclick={() => handleGroupSeatClick(x, y, student?.id ?? null)}
									>
										{#if isConflicted}
											<AlertTriangle
												class="absolute top-1 left-1 size-3.5 text-amber-400"
												aria-hidden="true"
											/>
										{/if}
										{#if student}
											<span
												class={isFullscreen
													? 'w-full truncate text-xl font-black sm:text-2xl'
													: 'w-full truncate text-sm font-bold'}
											>
												{student.label}
											</span>
											{#if team && teamIdx !== undefined}
												<span
													class="rounded px-1.5 py-0.5 text-[10px] font-bold text-white"
													style:background-color={team.color}
												>
													T{teamIdx + 1}
												</span>
											{/if}
										{/if}
									</button>
								{/each}
							{/each}
						</div>

						{#if previewAxes.blackboardPosition === 'bottom'}
							<div
								class="rounded-lg border-2 border-emerald-800 bg-emerald-950 py-2 text-center text-xs font-bold tracking-[0.22em] text-emerald-100 uppercase"
							>
								Blackboard
							</div>
						{/if}
					</div>

					{#if !isFullscreen && unseatedInGroupChart.length > 0}
						<div
							class="flex flex-wrap items-center gap-1.5 rounded-xl border border-dashed border-slate-700 bg-slate-900/50 p-2.5"
							data-testid="classroom.groups.chart-unseated"
						>
							<span class="mr-1 text-xs font-semibold text-slate-400"> Ungrouped / Unseated: </span>
							{#each unseatedInGroupChart as student (student.id)}
								<span
									class="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-slate-300"
								>
									{student.label}
									{#if student.isAbsent}
										<span class="rounded bg-rose-900/70 px-1 text-[10px] text-rose-200 uppercase">
											Abs
										</span>
									{/if}
								</span>
							{/each}
						</div>
					{/if}
				{/if}
			</div>
		{:else if isFullscreen}
			{#if draftTeams.length === 0}
				<div
					class="flex h-full min-h-60 flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-slate-700 bg-slate-900/35 p-8 text-center"
				>
					<Users class="size-12 text-slate-600" aria-hidden="true" />
					<p class="text-base font-semibold text-slate-200">No groups created yet</p>
				</div>
			{:else}
				<div class="grid gap-4 {gridColumnsClass}">
					{#each draftTeams as team (team.id)}
						<article
							class="flex flex-col overflow-hidden rounded-2xl border-2 bg-slate-900/90 shadow-lg"
							style:border-color={team.color}
						>
							<div
								class="flex items-center justify-between gap-2 px-4 py-4 text-white"
								style:background-color={team.color}
							>
								<h3 class="truncate text-2xl font-black tracking-tight sm:text-3xl">
									{team.name}
								</h3>
								<span
									class="shrink-0 rounded-full bg-slate-950/35 px-2.5 py-0.5 font-mono text-lg font-bold"
								>
									{team.studentIds.length}
								</span>
							</div>
							<ul class="flex flex-1 flex-wrap content-start gap-3 p-5">
								{#each team.studentIds as studentId (studentId)}
									{const student = $derived(studentById.get(studentId))}
									<li>
										<span
											class="inline-flex items-center rounded-xl border border-slate-700 bg-slate-950/90 px-4 py-2.5 text-xl font-bold text-white shadow sm:text-2xl"
										>
											{student?.label ?? 'Student'}
										</span>
									</li>
								{/each}
							</ul>
						</article>
					{/each}
				</div>
			{/if}
		{:else}
			<div class="grid gap-4 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
				<!-- Left: Interactive Seat Chart (Clustered Group Layout or Regular Manual Assignment) -->
				<section
					data-testid="classroom.groups.seat-chart"
					data-chart-mode={effectiveLeftChartMode}
					aria-label={effectiveLeftChartMode === 'clustered'
						? 'Clustered grouped seat chart'
						: 'Seat chart for manual grouping'}
					class="flex min-w-0 flex-col gap-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-3.5"
				>
					<div class="flex flex-wrap items-center justify-between gap-2">
						<div class="min-w-0">
							<h3 class="text-sm font-bold text-white">
								{effectiveLeftChartMode === 'clustered'
									? 'Grouped Seat Chart'
									: 'Regular Seat Chart'}
							</h3>
							<p class="text-xs text-slate-400">
								{#if effectiveLeftChartMode === 'clustered'}
									{#if selectedGroupSeatStudentId}
										Moving <strong>{studentById.get(selectedGroupSeatStudentId)?.label}</strong> — click
										any seat to swap.
									{:else}
										Same-group students sit in clusters. Click or drag seats to tweak.
									{/if}
								{:else if effectiveActiveTeamIndex !== null && draftTeams[effectiveActiveTeamIndex]}
									Assigning to
									<strong class="text-amber-300">{draftTeams[effectiveActiveTeamIndex].name}</strong
									>
									— click or drag seats.
								{:else if stagedSeatIds.size > 0}
									{stagedSeatIds.size} selected — pick a group card or create a new team.
								{:else}
									Click or drag seats to select students, or choose a group on the right.
								{/if}
							</p>
						</div>

						<div class="flex flex-wrap items-center gap-1.5">
							{#if draftTeams.length > 0}
								<div
									class="inline-flex rounded-lg border border-slate-700 bg-slate-950 p-0.5 text-xs"
									role="group"
									aria-label="Seat chart mode"
								>
									<button
										type="button"
										data-testid="classroom.groups.chart-mode-clustered"
										aria-pressed={effectiveLeftChartMode === 'clustered'}
										onclick={() => {
											leftChartMode = 'clustered';
											activeTeamIndex = null;
											stagedSeatIds.clear();
										}}
										class="min-h-7 rounded-md px-2.5 py-1 font-semibold transition-colors {effectiveLeftChartMode ===
										'clustered'
											? 'bg-emerald-600 text-white'
											: 'text-slate-400 hover:text-white'}"
									>
										Clustered
									</button>
									<button
										type="button"
										data-testid="classroom.groups.chart-mode-regular"
										aria-pressed={effectiveLeftChartMode === 'regular'}
										onclick={() => {
											leftChartMode = 'regular';
											selectedGroupSeatStudentId = null;
										}}
										class="min-h-7 rounded-md px-2.5 py-1 font-semibold transition-colors {effectiveLeftChartMode ===
										'regular'
											? 'bg-slate-700 text-white'
											: 'text-slate-400 hover:text-white'}"
									>
										Regular
									</button>
								</div>
							{/if}

							{#if effectiveLeftChartMode === 'clustered'}
								{#if groupSeatConflicts.length > 0}
									<span
										class="inline-flex items-center gap-1 rounded-full border border-amber-500/60 bg-amber-950/70 px-2 py-0.5 text-[11px] font-semibold text-amber-200"
										data-testid="classroom.groups.inline-seat-conflicts"
									>
										<AlertTriangle class="size-3" aria-hidden="true" />
										{groupSeatConflicts.length} keep-apart conflict{groupSeatConflicts.length === 1
											? ''
											: 's'}
									</span>
								{/if}
								<button
									type="button"
									data-testid="classroom.groups.inline-reshuffle-seats"
									disabled={draftTeams.length === 0}
									onclick={handleReshuffleGroupSeats}
									class="inline-flex min-h-8 items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs font-semibold text-slate-100 hover:bg-slate-800 disabled:opacity-40"
								>
									<Shuffle class="size-3" aria-hidden="true" />
									Reshuffle seats
								</button>
							{:else}
								{#if effectiveActiveTeamIndex !== null}
									<button
										type="button"
										onclick={() => (activeTeamIndex = null)}
										class="min-h-8 touch-manipulation rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs font-semibold text-slate-200 select-none hover:bg-slate-800"
									>
										Done assigning
									</button>
								{/if}
								{#if stagedSeatIds.size > 0}
									<button
										type="button"
										data-testid="classroom.groups.create-from-selected"
										disabled={draftTeams.length >= MAX_TEAMS}
										onclick={() => addManualGroup([...stagedSeatIds])}
										class="inline-flex min-h-8 touch-manipulation items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-bold text-white select-none hover:bg-emerald-500 disabled:opacity-40"
									>
										<Plus class="size-3.5" aria-hidden="true" />
										Create Team ({stagedSeatIds.size})
									</button>
									<button
										type="button"
										onclick={() => stagedSeatIds.clear()}
										class="min-h-8 touch-manipulation rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs font-semibold text-slate-300 select-none hover:bg-slate-800"
									>
										Clear
									</button>
								{/if}
							{/if}
						</div>
					</div>

					{#if effectiveLeftChartMode === 'clustered'}
						<div
							class="flex flex-col gap-2 rounded-xl border border-slate-800 bg-slate-950/60 p-2.5"
							role="group"
							aria-label="Clustered grouped seating grid"
						>
							<div
								class="grid gap-1.5"
								style={`grid-template-columns: repeat(${cols}, minmax(0, 1fr));`}
							>
								{#each teacherAxes.rowIndices as y (y)}
									{#each teacherAxes.colIndices as x (`${x},${y}`)}
										{const seat = $derived(groupSeatByCoord.get(`${x},${y}`))}
										{const student = $derived(seat ? studentById.get(seat.studentId) : undefined)}
										{const teamIdx = $derived(
											student ? teamIndexByStudentId.get(student.id) : undefined
										)}
										{const team = $derived(teamIdx !== undefined ? draftTeams[teamIdx] : undefined)}
										{const isConflicted = $derived(
											student !== undefined && conflictedGroupSeatIds.has(student.id)
										)}
										{const isSelected = $derived(
											student !== undefined && selectedGroupSeatStudentId === student.id
										)}
										<button
											type="button"
											draggable={student !== undefined}
											data-testid={`groups.clustered-seat.${y}.${x}`}
											data-team-id={team?.id ?? ''}
											style:border-color={team ? team.color : undefined}
											style:background-color={team ? `${team.color}30` : undefined}
											class={[
												'relative flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-xl border-2 px-1 py-1.5 text-center transition-all select-none',
												student
													? 'text-white'
													: 'border-dashed border-slate-800/80 bg-slate-950/30 text-slate-600',
												isSelected && 'ring-2 ring-amber-300',
												isConflicted && 'ring-2 ring-amber-500'
											]}
											ondragstart={(event) =>
												student && handleGroupSeatDragStart(event, student.id)}
											ondragover={(event) => event.preventDefault()}
											ondrop={(event) => handleGroupSeatDrop(event, x, y)}
											onclick={() => handleGroupSeatClick(x, y, student?.id ?? null)}
										>
											{#if isConflicted}
												<AlertTriangle
													class="absolute top-1 left-1 size-3 text-amber-400"
													aria-hidden="true"
												/>
											{/if}
											{#if student}
												<span class="w-full truncate text-xs leading-tight font-bold">
													{student.label}
												</span>
												{#if team && teamIdx !== undefined}
													<span
														class="rounded px-1 text-[10px] font-bold text-white"
														style:background-color={team.color}
													>
														T{teamIdx + 1}
													</span>
												{/if}
											{/if}
										</button>
									{/each}
								{/each}
							</div>

							<div
								class="mt-1 rounded-lg border border-slate-700 bg-slate-900 py-1 text-center text-[11px] font-bold tracking-widest text-slate-400 uppercase"
							>
								Blackboard
							</div>
						</div>

						{#if unseatedInGroupChart.length > 0}
							<div
								class="flex flex-wrap items-center gap-1.5 rounded-xl border border-dashed border-slate-700 bg-slate-950/40 p-2"
								data-testid="classroom.groups.inline-chart-unseated"
							>
								<span class="mr-1 text-[11px] font-semibold text-slate-400">
									Ungrouped / Unseated:
								</span>
								{#each unseatedInGroupChart as student (student.id)}
									<span
										class="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-300"
									>
										{student.label}
										{#if student.isAbsent}
											<span class="rounded bg-rose-900/70 px-1 text-[10px] text-rose-200 uppercase">
												Abs
											</span>
										{/if}
									</span>
								{/each}
							</div>
						{/if}
					{:else if hasSeatedStudents}
						<div
							class="flex touch-none flex-col gap-2 rounded-xl border border-slate-800 bg-slate-950/60 p-2.5 select-none"
							onpointermove={handleSeatGridPointerMove}
							role="group"
							aria-label="Seating chart grid"
						>
							{#each teacherAxes.rowIndices as y (y)}
								{const rowNumber = $derived(y + 1)}
								<div class="flex items-stretch gap-1.5">
									<button
										type="button"
										onclick={() => handleRowAssign(y)}
										title={`Select/assign Row ${rowNumber}`}
										class="flex w-8 shrink-0 touch-manipulation items-center justify-center rounded-lg border border-slate-700 bg-slate-900 font-mono text-[11px] font-bold text-slate-300 select-none hover:border-emerald-400 hover:text-white"
									>
										R{rowNumber}
									</button>
									<div
										class="grid min-w-0 flex-1 gap-1.5"
										style={`grid-template-columns: repeat(${cols}, minmax(0, 1fr));`}
									>
										{#each teacherAxes.colIndices as x (x)}
											{const seat = $derived(seatByCoord.get(`${x},${y}`))}
											{const student = $derived(seat ? studentById.get(seat.studentId) : undefined)}
											{#if student}
												{const assignedIdx = $derived(teamIndexByStudentId.get(student.id))}
												{const assignedTeam = $derived(
													assignedIdx !== undefined ? draftTeams[assignedIdx] : undefined
												)}
												{const isStaged = $derived(stagedSeatIds.has(student.id))}
												<button
													type="button"
													data-testid={`groups.seat.${y}.${x}`}
													data-group-seat-id={student.id}
													aria-pressed={isStaged ||
														(effectiveActiveTeamIndex !== null &&
															assignedIdx === effectiveActiveTeamIndex)}
													onpointerdown={(event) => handleSeatPointerDown(event, student.id)}
													onclick={(event) => handleSeatKeyboardClick(event, student.id)}
													style:border-color={isStaged
														? '#34d399'
														: assignedTeam
															? assignedTeam.color
															: undefined}
													style:background-color={assignedTeam
														? `${assignedTeam.color}33`
														: undefined}
													class={[
														'flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-xl border-2 px-1 py-1.5 text-center transition-all select-none',
														isStaged
															? 'bg-emerald-500/20 text-white ring-2 ring-emerald-400'
															: assignedTeam
																? 'text-white'
																: 'border-slate-700 bg-slate-900/90 text-slate-200 hover:border-slate-500',
														student.isAbsent && 'opacity-55'
													]}
												>
													<span class="w-full truncate text-xs leading-tight font-bold">
														{student.label}
													</span>
													<span class="flex items-center gap-1 text-[10px] font-bold">
														{#if assignedTeam && assignedIdx !== undefined}
															<span
																class="rounded px-1 text-white"
																style:background-color={assignedTeam.color}
															>
																T{assignedIdx + 1}
															</span>
														{/if}
														{#if student.isAbsent}
															<span class="rounded bg-rose-900/80 px-1 text-rose-200 uppercase">
																Abs
															</span>
														{/if}
													</span>
												</button>
											{:else}
												<div
													class="min-h-14 rounded-xl border border-dashed border-slate-800/80 bg-slate-950/30"
													aria-hidden="true"
												></div>
											{/if}
										{/each}
									</div>
								</div>
							{/each}

							<div
								class="mt-1 rounded-lg border border-slate-700 bg-slate-900 py-1 text-center text-[11px] font-bold tracking-widest text-slate-400 uppercase"
							>
								Blackboard
							</div>
						</div>

						{#if unseatedStudents.length > 0}
							<div
								class="flex touch-none flex-wrap items-center gap-1.5 rounded-xl border border-dashed border-slate-700 bg-slate-950/40 p-2 select-none"
								onpointermove={handleSeatGridPointerMove}
								role="group"
								aria-label="Unseated students"
							>
								<span class="mr-1 text-[11px] font-semibold text-slate-400">Unseated:</span>
								{#each unseatedStudents as student (student.id)}
									{const assignedIdx = $derived(teamIndexByStudentId.get(student.id))}
									{const assignedTeam = $derived(
										assignedIdx !== undefined ? draftTeams[assignedIdx] : undefined
									)}
									{const isStaged = $derived(stagedSeatIds.has(student.id))}
									<button
										type="button"
										data-group-seat-id={student.id}
										onpointerdown={(event) => handleSeatPointerDown(event, student.id)}
										onclick={(event) => handleSeatKeyboardClick(event, student.id)}
										style:border-color={isStaged
											? '#34d399'
											: assignedTeam
												? assignedTeam.color
												: undefined}
										style:background-color={assignedTeam ? `${assignedTeam.color}33` : undefined}
										class="inline-flex min-h-9 items-center gap-1 rounded-lg border-2 border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-semibold text-slate-100 select-none"
									>
										<span>{student.label}</span>
										{#if assignedTeam && assignedIdx !== undefined}
											<span
												class="rounded px-1 text-[10px] font-bold text-white"
												style:background-color={assignedTeam.color}
											>
												T{assignedIdx + 1}
											</span>
										{/if}
									</button>
								{/each}
							</div>
						{/if}
					{:else}
						<div
							class="flex touch-none flex-wrap gap-2 rounded-xl border border-slate-800 bg-slate-950/60 p-3 select-none"
							onpointermove={handleSeatGridPointerMove}
							role="group"
							aria-label="Class roster"
						>
							{#each students as student (student.id)}
								{const assignedIdx = $derived(teamIndexByStudentId.get(student.id))}
								{const assignedTeam = $derived(
									assignedIdx !== undefined ? draftTeams[assignedIdx] : undefined
								)}
								{const isStaged = $derived(stagedSeatIds.has(student.id))}
								<button
									type="button"
									data-group-seat-id={student.id}
									onpointerdown={(event) => handleSeatPointerDown(event, student.id)}
									onclick={(event) => handleSeatKeyboardClick(event, student.id)}
									style:border-color={isStaged
										? '#34d399'
										: assignedTeam
											? assignedTeam.color
											: undefined}
									style:background-color={assignedTeam ? `${assignedTeam.color}33` : undefined}
									class={[
										'inline-flex min-h-10 items-center gap-1.5 rounded-xl border-2 px-3 py-1.5 text-xs font-bold select-none',
										isStaged
											? 'bg-emerald-500/20 text-white ring-2 ring-emerald-400'
											: assignedTeam
												? 'text-white'
												: 'border-slate-700 bg-slate-900 text-slate-200',
										student.isAbsent && 'opacity-55'
									]}
								>
									<span>{student.label}</span>
									{#if assignedTeam && assignedIdx !== undefined}
										<span
											class="rounded px-1 text-[10px] text-white"
											style:background-color={assignedTeam.color}
										>
											T{assignedIdx + 1}
										</span>
									{/if}
								</button>
							{/each}
						</div>
					{/if}
				</section>

				<!-- Right: Groups Panel -->
				<section
					data-testid="classroom.groups.teams-panel"
					class="flex min-w-0 flex-col gap-3"
					aria-label="Groups"
				>
					<div class="flex flex-wrap items-center justify-between gap-2">
						<h3 class="text-sm font-bold text-white">Groups ({draftTeams.length})</h3>
						<button
							type="button"
							data-testid="classroom.groups.add-group"
							disabled={draftTeams.length >= MAX_TEAMS}
							onclick={() => addManualGroup()}
							class="inline-flex min-h-9 touch-manipulation items-center gap-1.5 rounded-lg border border-emerald-500/60 bg-emerald-600/20 px-3 py-1.5 text-xs font-bold text-emerald-200 select-none hover:bg-emerald-600/35 disabled:cursor-not-allowed disabled:opacity-40"
						>
							<Plus class="size-3.5" aria-hidden="true" />
							Add Group
						</button>
					</div>

					{#if draftTeams.length === 0}
						<div
							class="flex min-h-56 flex-1 flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-slate-700 bg-slate-900/35 p-6 text-center"
						>
							<Users class="size-10 text-slate-600" aria-hidden="true" />
							<p class="text-sm font-semibold text-slate-200">No groups created yet</p>
							<p class="max-w-sm text-xs text-slate-400">
								Tap <strong>Add Group</strong>, select seats, load a preset, or click
								<strong>Generate</strong> above.
							</p>
						</div>
					{:else}
						<div class="grid gap-3 {editGridColumnsClass}">
							{#each draftTeams as team, teamIndex (team.id)}
								{const isTargetTeam = $derived(effectiveActiveTeamIndex === teamIndex)}
								<article
									class="flex flex-col overflow-hidden rounded-2xl border-2 bg-slate-900/90 shadow-lg {isTargetTeam
										? 'ring-2 ring-amber-300'
										: ''}"
									style:border-color={team.color}
								>
									<div
										class="flex items-center justify-between gap-2 px-3 py-2 text-white"
										style:background-color={team.color}
									>
										<button
											type="button"
											onclick={() => handleTeamHeaderClick(teamIndex)}
											aria-pressed={isTargetTeam}
											class="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
										>
											<span class="truncate text-sm font-black tracking-tight sm:text-base">
												{team.name}
											</span>
											<span
												class="shrink-0 rounded-full bg-slate-950/35 px-2 py-0.5 font-mono text-[11px] font-bold"
											>
												{team.studentIds.length}
											</span>
											{#if isTargetTeam}
												<span
													class="shrink-0 rounded-full bg-amber-300 px-1.5 py-0.5 text-[10px] font-black text-slate-950 uppercase"
												>
													Active
												</span>
											{/if}
										</button>
										<button
											type="button"
											aria-label={`Remove ${team.name}`}
											onclick={() => deleteGroup(teamIndex)}
											class="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md bg-slate-950/30 text-white hover:bg-slate-950/60"
										>
											<X class="size-3.5" aria-hidden="true" />
										</button>
									</div>

									<ul class="flex min-h-14 flex-1 flex-wrap content-start gap-1.5 p-2.5">
										{#if team.studentIds.length === 0}
											<li class="px-1 py-1 text-xs text-slate-400 italic">
												{isTargetTeam
													? 'Click or drag seats to add students.'
													: 'Click team header to assign seats.'}
											</li>
										{:else}
											{#each team.studentIds as studentId (studentId)}
												{const student = $derived(studentById.get(studentId))}
												{const isSelected = $derived(
													swapSource?.teamIndex === teamIndex && swapSource?.studentId === studentId
												)}
												<li
													class="inline-flex items-center overflow-hidden rounded-lg border {isSelected
														? 'border-amber-300 bg-amber-400/20 text-amber-100 ring-2 ring-amber-300'
														: 'border-slate-700 bg-slate-950/80 text-slate-100'}"
												>
													<button
														type="button"
														onclick={() => handleStudentChipClick(teamIndex, studentId)}
														aria-pressed={isSelected}
														class="inline-flex min-h-9 touch-manipulation items-center gap-1 px-2.5 py-1 text-xs font-semibold select-none hover:bg-slate-800"
													>
														<span>{student?.label ?? 'Student'}</span>
														{#if student?.isAbsent}
															<span
																class="rounded bg-rose-900/70 px-1 py-0.5 text-[9px] font-bold text-rose-200 uppercase"
															>
																Abs
															</span>
														{/if}
													</button>
													<button
														type="button"
														aria-label={`Remove ${student?.label ?? 'Student'} from ${team.name}`}
														onclick={() => removeStudentFromTeam(studentId, teamIndex)}
														class="inline-flex h-9 w-7 touch-manipulation items-center justify-center border-l border-slate-700/80 text-slate-400 select-none hover:bg-rose-950/70 hover:text-rose-200"
													>
														<X class="size-3" aria-hidden="true" />
													</button>
												</li>
											{/each}
										{/if}
									</ul>
								</article>
							{/each}
						</div>
					{/if}
				</section>
			</div>
		{/if}
	</main>

	{#if !isFullscreen}
		<!-- Footer Actions -->
		<footer
			class="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-slate-800 bg-slate-950/95 px-4 py-3 sm:px-6"
		>
			<div class="flex flex-wrap items-center gap-2">
				<button
					type="button"
					data-testid="classroom.groups.save"
					disabled={!canEdit || !semesterId || draftTeams.length === 0 || saving}
					onclick={handleSave}
					class="inline-flex min-h-10 touch-manipulation items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-bold text-white transition-colors select-none hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-40"
				>
					<Save class="size-4" aria-hidden="true" />
					<span>{saving ? 'Saving…' : dirty ? 'Save Groups *' : 'Save Groups'}</span>
				</button>

				<button
					type="button"
					data-testid="classroom.groups.use-today-board"
					disabled={!canEdit || !semesterId || draftGroupSeats.length === 0 || applyingToday}
					onclick={() => void handleUseForTodayBoard()}
					class="inline-flex min-h-10 touch-manipulation items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-bold text-white transition-colors select-none hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-40"
				>
					<LayoutGrid class="size-4" aria-hidden="true" />
					<span>{applyingToday ? 'Applying…' : "Use for Today's Board"}</span>
				</button>

				{#if savePlanPromptOpen}
					<form class="flex items-center gap-1.5" onsubmit={handleSaveAsSeatingPlan}>
						<input
							type="text"
							maxlength="100"
							placeholder="Plan name…"
							aria-label="New seating plan name"
							data-testid="classroom.groups.plan-name-input"
							bind:value={planNameInput}
							class="h-10 w-44 rounded-lg border border-slate-700 bg-slate-900 px-2.5 text-xs text-white placeholder:text-slate-500"
						/>
						<button
							type="submit"
							disabled={savingPlan || !planNameInput.trim()}
							data-testid="classroom.groups.plan-name-confirm"
							class="h-10 rounded-lg bg-indigo-600 px-3 text-xs font-bold text-white hover:bg-indigo-500 disabled:opacity-40"
						>
							{savingPlan ? 'Saving…' : 'Save'}
						</button>
						<button
							type="button"
							class="h-10 rounded-lg border border-slate-700 px-2.5 text-xs text-slate-300 hover:bg-slate-800"
							onclick={() => {
								savePlanPromptOpen = false;
							}}
						>
							Cancel
						</button>
					</form>
				{:else}
					<button
						type="button"
						data-testid="classroom.groups.save-seating-plan"
						disabled={!canEdit || draftGroupSeats.length === 0}
						onclick={() => {
							planNameInput = presetNameInput.trim() || `Grouped (${date})`;
							savePlanPromptOpen = true;
						}}
						class="inline-flex min-h-10 touch-manipulation items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-sm font-semibold text-slate-100 transition-colors select-none hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
					>
						<span>Save as Seating Plan</span>
					</button>
				{/if}

				<button
					type="button"
					data-testid="classroom.groups.clear"
					disabled={clearing || (draftTeams.length === 0 && !savedGroups)}
					onclick={handleClear}
					class="inline-flex min-h-10 touch-manipulation items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-sm font-semibold text-slate-200 transition-colors select-none hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
				>
					<Trash2 class="size-4" aria-hidden="true" />
					<span>{clearing ? 'Clearing…' : 'Clear'}</span>
				</button>
			</div>

			<div class="flex flex-wrap items-center gap-3">
				{#if draftTeams.length > 0 && !canLaunchBrawl}
					<p class="text-xs font-medium text-amber-300">
						Review games require {MIN_TEAMS}–{MAX_TEAMS} non-empty teams.
					</p>
				{/if}
				<button
					type="button"
					data-testid="classroom.groups.launch-brawl"
					disabled={!canLaunchBrawl || launching || saving}
					onclick={handleLaunchBrawl}
					class="inline-flex min-h-10 touch-manipulation items-center gap-2 rounded-lg bg-amber-500 px-4 py-2 text-sm font-black text-slate-950 transition-colors select-none hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-40"
				>
					<Swords class="size-4" aria-hidden="true" />
					<span>{launching ? 'Preparing…' : 'Launch Review Game'}</span>
				</button>
			</div>
		</footer>
	{/if}
</div>
