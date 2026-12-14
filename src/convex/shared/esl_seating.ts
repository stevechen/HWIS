import { nextEslDate } from './esl_dates';
import type { EslClassType } from './esl_cohorts';
import { eventReachesClass, type EslSemesterTerm } from './esl_events';
import {
	buildTeacherDayRows,
	type ScheduleEventInput,
	type ScheduleMeetingInput
} from './esl_schedule_join';
import { ESL_DAYS, type EslDay } from './esl_timetable';

export const DEFAULT_SEATING_COLS = 6;
export const DEFAULT_SEATING_ROWS = 5;
export const MAX_EXTRA_PRINT_COLUMNS = 8;
export const MAX_CHART_NAME_LENGTH = 100;
export const MAX_NAME_SUFFIX_LENGTH = 30;

export type GridSeatingLayout = {
	kind: 'grid';
	cols: number;
	rows: number;
	blackboardSide: 'front';
};

export type FreeformSeatingLayout = {
	kind: 'freeform';
	width: number;
	height: number;
	blackboardSide: 'front';
};

export type SeatingLayout = GridSeatingLayout | FreeformSeatingLayout;

export const DEFAULT_GRID_LAYOUT: GridSeatingLayout = {
	kind: 'grid',
	cols: DEFAULT_SEATING_COLS,
	rows: DEFAULT_SEATING_ROWS,
	blackboardSide: 'front'
};

export type SeatPlacement<StudentId extends string = string> = {
	seatId: string;
	studentId: StudentId;
	x: number;
	y: number;
};

export type AvoidGroup<StudentId extends string = string> = {
	id: string;
	studentIds: StudentId[];
};

export type NameSuffixEntry<StudentId extends string = string> = {
	studentId: StudentId;
	suffix: string;
};

export type SeatingConflict<StudentId extends string = string> = {
	groupId: string;
	studentA: StudentId;
	studentB: StudentId;
};

export type GridCoordinate = {
	x: number;
	y: number;
};

/** Canonical seat ID for a grid cell (x = 0..cols-1, y = 0..rows-1 with y = 0 closest to blackboard). */
export function gridSeatId(x: number, y: number): string {
	return `r${y}c${x}`;
}

/**
 * Compute front-packed seat coordinates for `studentCount` students in a `cols × rows` grid.
 *
 * Full rows fill from the front row (`y = 0`, closest to the blackboard) backward.
 * Any final partial row is horizontally centered across the middle columns.
 */
export function frontPackedGridSlots(
	studentCount: number,
	cols: number = DEFAULT_SEATING_COLS,
	rows: number = DEFAULT_SEATING_ROWS
): GridCoordinate[] {
	const capacity = Math.max(0, cols * rows);
	const count = Math.min(Math.max(0, Math.floor(studentCount)), capacity);
	const slots: GridCoordinate[] = [];

	const fullRows = Math.floor(count / cols);
	for (let y = 0; y < fullRows; y++) {
		for (let x = 0; x < cols; x++) {
			slots.push({ x, y });
		}
	}

	const remainder = count % cols;
	if (remainder > 0 && fullRows < rows) {
		const startX = Math.floor((cols - remainder) / 2);
		for (let offset = 0; offset < remainder; offset++) {
			slots.push({ x: startX + offset, y: fullRows });
		}
	}

	return slots;
}

/**
 * Visual row and column order for rendering a grid in Teacher vs Student View.
 *
 * - Teacher View: blackboard at bottom; front row (`y = 0`) at bottom; teacher's left (`x = 0`) on screen left.
 * - Student View: rotated 180° (flips both Y and X); blackboard at top; front row (`y = 0`) at top;
 *   columns reversed (`cols - 1 .. 0`) so left/right matches students' physical perspective facing the screen.
 */
export function gridDisplayAxes(
	orientation: 'teacher' | 'student',
	cols: number = DEFAULT_SEATING_COLS,
	rows: number = DEFAULT_SEATING_ROWS
): { rowIndices: number[]; colIndices: number[]; blackboardPosition: 'top' | 'bottom' } {
	if (orientation === 'student') {
		return {
			rowIndices: Array.from({ length: rows }, (_, i) => i),
			colIndices: Array.from({ length: cols }, (_, i) => cols - 1 - i),
			blackboardPosition: 'top'
		};
	}
	return {
		rowIndices: Array.from({ length: rows }, (_, i) => rows - 1 - i),
		colIndices: Array.from({ length: cols }, (_, i) => i),
		blackboardPosition: 'bottom'
	};
}

/** True when two distinct grid coordinates are 8-way adjacent (orthogonal or diagonal). */
export function areGridSeatsAdjacent(a: GridCoordinate, b: GridCoordinate): boolean {
	if (a.x === b.x && a.y === b.y) return false;
	return Math.abs(a.x - b.x) <= 1 && Math.abs(a.y - b.y) <= 1;
}

/**
 * Find every unique pair of seated students violating a separation group under 8-way adjacency.
 */
export function findSeatingConflicts<StudentId extends string>(
	seats: readonly SeatPlacement<StudentId>[],
	avoidGroups: readonly AvoidGroup<StudentId>[]
): SeatingConflict<StudentId>[] {
	const posByStudent = new Map<StudentId, GridCoordinate>();
	for (const seat of seats) {
		posByStudent.set(seat.studentId, { x: seat.x, y: seat.y });
	}

	const seenPairs = new Set<string>();
	const conflicts: SeatingConflict<StudentId>[] = [];

	for (const group of avoidGroups) {
		const members = group.studentIds;
		for (let i = 0; i < members.length; i++) {
			const a = members[i];
			const posA = posByStudent.get(a);
			if (!posA) continue;
			for (let j = i + 1; j < members.length; j++) {
				const b = members[j];
				if (a === b) continue;
				const posB = posByStudent.get(b);
				if (!posB) continue;
				if (!areGridSeatsAdjacent(posA, posB)) continue;
				const pairKey = a < b ? `${a}\0${b}` : `${b}\0${a}`;
				if (seenPairs.has(pairKey)) continue;
				seenPairs.add(pairKey);
				conflicts.push({
					groupId: group.id,
					studentA: a < b ? a : b,
					studentB: a < b ? b : a
				});
			}
		}
	}

	return conflicts;
}

function shuffleInPlace<T>(items: T[], rng: () => number): T[] {
	for (let i = items.length - 1; i > 0; i--) {
		const j = Math.floor(rng() * (i + 1));
		const tmp = items[i];
		items[i] = items[j];
		items[j] = tmp;
	}
	return items;
}

function buildAdjacencyList(slots: readonly GridCoordinate[]): number[][] {
	return slots.map((slotA, i) => {
		const neighbors: number[] = [];
		for (let j = 0; j < slots.length; j++) {
			if (i !== j && areGridSeatsAdjacent(slotA, slots[j])) {
				neighbors.push(j);
			}
		}
		return neighbors;
	});
}

function buildForbiddenMap<StudentId extends string>(
	avoidGroups: readonly AvoidGroup<StudentId>[]
): Map<StudentId, Set<StudentId>> {
	const forbidden = new Map<StudentId, Set<StudentId>>();
	const addEdge = (u: StudentId, v: StudentId) => {
		let set = forbidden.get(u);
		if (!set) {
			set = new Set<StudentId>();
			forbidden.set(u, set);
		}
		set.add(v);
	};

	for (const group of avoidGroups) {
		for (let i = 0; i < group.studentIds.length; i++) {
			for (let j = i + 1; j < group.studentIds.length; j++) {
				const a = group.studentIds[i];
				const b = group.studentIds[j];
				if (a === b) continue;
				addEdge(a, b);
				addEdge(b, a);
			}
		}
	}
	return forbidden;
}

function countSlotConflicts<StudentId extends string>(
	assignment: readonly StudentId[],
	slotNeighbors: readonly number[][],
	forbidden: ReadonlyMap<StudentId, ReadonlySet<StudentId>>
): number {
	let doubleCount = 0;
	for (let i = 0; i < assignment.length; i++) {
		const banned = forbidden.get(assignment[i]);
		if (!banned || banned.size === 0) continue;
		for (const neighborIdx of slotNeighbors[i]) {
			if (banned.has(assignment[neighborIdx])) {
				doubleCount++;
			}
		}
	}
	return doubleCount / 2;
}

export type RandomizeSeatsResult<StudentId extends string = string> = {
	seats: SeatPlacement<StudentId>[];
	unseatedIds: StudentId[];
	conflicts: SeatingConflict<StudentId>[];
	overlappingStudentIds: StudentId[];
};

function buildPriorSeatMap<StudentId extends string>(
	priorPlans: readonly (readonly SeatPlacement<StudentId>[])[] | undefined
): Map<StudentId, Set<string>> {
	const map = new Map<StudentId, Set<string>>();
	if (!priorPlans) return map;
	for (const plan of priorPlans) {
		for (const seat of plan) {
			let coords = map.get(seat.studentId);
			if (!coords) {
				coords = new Set<string>();
				map.set(seat.studentId, coords);
			}
			coords.add(`${seat.x},${seat.y}`);
		}
	}
	return map;
}

function countPriorOverlaps<StudentId extends string>(
	assignment: readonly StudentId[],
	slotKeys: readonly string[],
	priorSeatMap: ReadonlyMap<StudentId, ReadonlySet<string>>
): number {
	let overlaps = 0;
	for (let i = 0; i < assignment.length; i++) {
		const prior = priorSeatMap.get(assignment[i]);
		if (prior && prior.has(slotKeys[i])) {
			overlaps++;
		}
	}
	return overlaps;
}

/**
 * Randomly assign students into front-packed seats while minimizing 8-way adjacency
 * conflicts from `avoidGroups` and (optionally) repeat-seat overlap against 1–2
 * saved prior plans.
 *
 * Separation conflicts strictly outrank repeat-seat overlaps (`CONFLICT_WEIGHT = 1000`),
 * so the optimizer never introduces a separation conflict to avoid a repeat seat.
 */
export function randomizeFrontPackedSeats<StudentId extends string>(args: {
	studentIds: readonly StudentId[];
	avoidGroups: readonly AvoidGroup<StudentId>[];
	avoidPriorPlans?: readonly (readonly SeatPlacement<StudentId>[])[];
	cols?: number;
	rows?: number;
	rng?: () => number;
	restarts?: number;
}): RandomizeSeatsResult<StudentId> {
	const cols = args.cols ?? DEFAULT_SEATING_COLS;
	const rows = args.rows ?? DEFAULT_SEATING_ROWS;
	const rng = args.rng ?? Math.random;
	const restarts = args.restarts ?? 40;

	const uniqueStudents = [...new Set(args.studentIds)];
	if (uniqueStudents.length === 0) {
		return { seats: [], unseatedIds: [], conflicts: [], overlappingStudentIds: [] };
	}

	const slots = frontPackedGridSlots(uniqueStudents.length, cols, rows);
	const slotKeys = slots.map((slot) => `${slot.x},${slot.y}`);
	const shuffledPool = shuffleInPlace([...uniqueStudents], rng);
	const seatedPool = shuffledPool.slice(0, slots.length);
	const unseatedIds = shuffledPool.slice(slots.length);

	const forbidden = buildForbiddenMap(args.avoidGroups);
	const priorSeatMap = buildPriorSeatMap(args.avoidPriorPlans);

	const hasRelevantConstraints = seatedPool.some((id) => {
		const set = forbidden.get(id);
		return set !== undefined && set.size > 0;
	});
	const hasRelevantPriorSeats = seatedPool.some((id) => {
		const set = priorSeatMap.get(id);
		return set !== undefined && set.size > 0;
	});

	if ((!hasRelevantConstraints && !hasRelevantPriorSeats) || seatedPool.length <= 1) {
		const seats = slots.map((slot, index) => ({
			seatId: gridSeatId(slot.x, slot.y),
			studentId: seatedPool[index],
			x: slot.x,
			y: slot.y
		}));
		const overlappingStudentIds = seats
			.filter((seat) => priorSeatMap.get(seat.studentId)?.has(`${seat.x},${seat.y}`))
			.map((seat) => seat.studentId);
		return { seats, unseatedIds, conflicts: [], overlappingStudentIds };
	}

	const CONFLICT_WEIGHT = 1000;
	const slotNeighbors = buildAdjacencyList(slots);
	const scoreOf = (assignment: readonly StudentId[]) =>
		countSlotConflicts(assignment, slotNeighbors, forbidden) * CONFLICT_WEIGHT +
		countPriorOverlaps(assignment, slotKeys, priorSeatMap);

	let bestAssignment: StudentId[] = [...seatedPool];
	let bestScore = Infinity;

	const n = seatedPool.length;
	const totalRestarts = Math.max(1, restarts);

	for (let attempt = 0; attempt < totalRestarts; attempt++) {
		const current = attempt === 0 ? [...seatedPool] : shuffleInPlace([...seatedPool], rng);
		let currentScore = scoreOf(current);

		let plateauSteps = 0;
		const maxSteps = 120;

		for (let step = 0; step < maxSteps && currentScore > 0; step++) {
			let bestDelta = 0;
			const improvingSwaps: [number, number][] = [];
			const neutralSwaps: [number, number][] = [];

			// Consider indices currently involved in a separation conflict OR sitting in a repeat seat.
			const problemIndices: number[] = [];
			for (let i = 0; i < n; i++) {
				const banned = forbidden.get(current[i]);
				const hasConflict =
					banned !== undefined &&
					banned.size > 0 &&
					slotNeighbors[i].some((nb) => banned.has(current[nb]));
				const hasOverlap = priorSeatMap.get(current[i])?.has(slotKeys[i]) ?? false;
				if (hasConflict || hasOverlap) {
					problemIndices.push(i);
				}
			}

			for (const i of problemIndices) {
				for (let j = 0; j < n; j++) {
					if (i === j) continue;
					const tmp = current[i];
					current[i] = current[j];
					current[j] = tmp;
					const nextScore = scoreOf(current);
					current[j] = current[i];
					current[i] = tmp;

					const delta = nextScore - currentScore;
					if (delta < bestDelta) {
						bestDelta = delta;
						improvingSwaps.length = 0;
						improvingSwaps.push([i, j]);
					} else if (delta < 0 && delta === bestDelta) {
						improvingSwaps.push([i, j]);
					} else if (delta === 0 && bestDelta === 0) {
						neutralSwaps.push([i, j]);
					}
				}
			}

			if (improvingSwaps.length > 0) {
				const [i, j] = improvingSwaps[Math.floor(rng() * improvingSwaps.length)];
				const tmp = current[i];
				current[i] = current[j];
				current[j] = tmp;
				currentScore += bestDelta;
				plateauSteps = 0;
			} else if (neutralSwaps.length > 0 && plateauSteps < 15) {
				const [i, j] = neutralSwaps[Math.floor(rng() * neutralSwaps.length)];
				const tmp = current[i];
				current[i] = current[j];
				current[j] = tmp;
				plateauSteps++;
			} else {
				break;
			}
		}

		if (currentScore < bestScore) {
			bestScore = currentScore;
			bestAssignment = [...current];
			if (bestScore === 0) break;
		}
	}

	const seats = slots.map((slot, index) => ({
		seatId: gridSeatId(slot.x, slot.y),
		studentId: bestAssignment[index],
		x: slot.x,
		y: slot.y
	}));
	const overlappingStudentIds = seats
		.filter((seat) => priorSeatMap.get(seat.studentId)?.has(`${seat.x},${seat.y}`))
		.map((seat) => seat.studentId);

	return {
		seats,
		unseatedIds,
		conflicts: findSeatingConflicts(seats, args.avoidGroups),
		overlappingStudentIds
	};
}

/**
 * Pure seat manipulation helpers for the working draft (drag-and-drop & tap-to-swap).
 */
export function placeOrSwapSeat<StudentId extends string>(
	seats: readonly SeatPlacement<StudentId>[],
	studentId: StudentId,
	target: GridCoordinate
): SeatPlacement<StudentId>[] {
	const sourceSeat = seats.find((s) => s.studentId === studentId);
	const targetSeat = seats.find((s) => s.x === target.x && s.y === target.y);

	if (sourceSeat && sourceSeat.x === target.x && sourceSeat.y === target.y) {
		return [...seats];
	}

	const next: SeatPlacement<StudentId>[] = [];
	for (const seat of seats) {
		if (seat.studentId === studentId) continue;
		if (targetSeat && seat.studentId === targetSeat.studentId) {
			if (sourceSeat) {
				next.push({
					seatId: gridSeatId(sourceSeat.x, sourceSeat.y),
					studentId: targetSeat.studentId,
					x: sourceSeat.x,
					y: sourceSeat.y
				});
			}
			// If source wasn't seated, target student becomes unseated (moved to tray).
			continue;
		}
		next.push(seat);
	}

	next.push({
		seatId: gridSeatId(target.x, target.y),
		studentId,
		x: target.x,
		y: target.y
	});

	return next;
}

export function unseatStudent<StudentId extends string>(
	seats: readonly SeatPlacement<StudentId>[],
	studentId: StudentId
): SeatPlacement<StudentId>[] {
	return seats.filter((s) => s.studentId !== studentId);
}

// ---------------------------------------------------------------------------
// Paper (A4) view helpers: titles, first names & duplicate detection, blocks
// ---------------------------------------------------------------------------

const SHORT_DAY_LABEL: Record<EslDay, string> = {
	Monday: 'Mon',
	Tuesday: 'Tue',
	Wednesday: 'Wed',
	Thursday: 'Thu',
	Friday: 'Fri'
};

/** Format weekly meetings in Mon→Fri order as e.g. `Tue/8 Thu/4`. */
export function formatWeeklyMeetingsSummary(
	meetings: readonly { day: EslDay; period: number }[]
): string {
	return [...meetings]
		.sort((a, b) => ESL_DAYS.indexOf(a.day) - ESL_DAYS.indexOf(b.day) || a.period - b.period)
		.map((m) => `${SHORT_DAY_LABEL[m.day]}/${m.period}`)
		.join(' ');
}

/**
 * Default A4 paper sheet title, e.g. `G8 Elementary Comm (E201) SS:21 Tue/8 Thu/4`.
 */
export function buildPaperSheetTitle(args: {
	className: string;
	room?: string | null;
	activeStudentCount: number;
	meetings: readonly { day: EslDay; period: number }[];
}): string {
	const parts: string[] = [args.className.trim()];
	const trimmedRoom = args.room?.trim();
	if (trimmedRoom) {
		parts.push(`(${trimmedRoom})`);
	}
	parts.push(`SS:${args.activeStudentCount}`);
	const schedule = formatWeeklyMeetingsSummary(args.meetings);
	if (schedule) {
		parts.push(schedule);
	}
	return parts.join(' ');
}

export type StudentNameInput<StudentId extends string = string> = {
	_id: StudentId;
	englishName?: string;
	chineseName: string;
	schoolStudentId: string;
	chineseClass?: string;
};

/**
 * First name only for paper sheets: first whitespace-separated token of `englishName`,
 * falling back to `chineseName` if no English name is recorded yet.
 */
export function extractStudentFirstName(
	student: Pick<StudentNameInput, 'englishName' | 'chineseName'>
): string {
	const english = student.englishName?.trim();
	if (english) {
		const firstToken = english.split(/\s+/)[0];
		if (firstToken) return firstToken;
	}
	return student.chineseName.trim();
}

export type PaperStudentDisplay<StudentId extends string = string> = {
	studentId: StudentId;
	firstName: string;
	suffix: string;
	displayName: string;
	isDuplicateFirstName: boolean;
	englishName?: string;
	chineseName: string;
	schoolStudentId: string;
	chineseClass?: string;
};

export type DuplicateFirstNameGroup<StudentId extends string = string> = {
	firstName: string;
	students: PaperStudentDisplay<StudentId>[];
};

/**
 * Build sorted paper-sheet student display entries (first name only, plus any
 * teacher-supplied disambiguation suffix when first names collide).
 */
export function buildPaperStudentNames<StudentId extends string>(
	students: readonly StudentNameInput<StudentId>[],
	suffixByStudentId: ReadonlyMap<StudentId, string>
): {
	rows: PaperStudentDisplay<StudentId>[];
	displayNameById: Map<StudentId, string>;
	duplicateGroups: DuplicateFirstNameGroup<StudentId>[];
} {
	const counts = new Map<string, number>();
	const baseEntries = students.map((student) => {
		const firstName = extractStudentFirstName(student);
		const normKey = firstName.toLocaleLowerCase();
		counts.set(normKey, (counts.get(normKey) ?? 0) + 1);
		return { student, firstName, normKey };
	});

	const rows: PaperStudentDisplay<StudentId>[] = baseEntries.map(
		({ student, firstName, normKey }) => {
			const isDuplicateFirstName = (counts.get(normKey) ?? 0) > 1;
			const rawSuffix = isDuplicateFirstName
				? (suffixByStudentId.get(student._id)?.trim() ?? '')
				: '';
			const displayName = rawSuffix ? `${firstName} ${rawSuffix}` : firstName;
			return {
				studentId: student._id,
				firstName,
				suffix: rawSuffix,
				displayName,
				isDuplicateFirstName,
				...(student.englishName === undefined ? {} : { englishName: student.englishName }),
				chineseName: student.chineseName,
				schoolStudentId: student.schoolStudentId,
				...(student.chineseClass === undefined ? {} : { chineseClass: student.chineseClass })
			};
		}
	);

	rows.sort(
		(a, b) =>
			a.displayName.localeCompare(b.displayName, 'en', { sensitivity: 'base' }) ||
			a.chineseName.localeCompare(b.chineseName, 'zh-Hant') ||
			a.schoolStudentId.localeCompare(b.schoolStudentId)
	);

	const displayNameById = new Map<StudentId, string>();
	const groupsMap = new Map<string, DuplicateFirstNameGroup<StudentId>>();

	for (const row of rows) {
		displayNameById.set(row.studentId, row.displayName);
		if (row.isDuplicateFirstName) {
			const key = row.firstName.toLocaleLowerCase();
			let group = groupsMap.get(key);
			if (!group) {
				group = { firstName: row.firstName, students: [] };
				groupsMap.set(key, group);
			}
			group.students.push(row);
		}
	}

	const duplicateGroups = [...groupsMap.values()]
		.map((group) => ({
			...group,
			// Keep identical-name prompt rows stably ordered by student ID so typing a letter never jumps rows.
			students: [...group.students].sort((a, b) =>
				a.schoolStudentId.localeCompare(b.schoolStudentId)
			)
		}))
		.sort((a, b) => a.firstName.localeCompare(b.firstName, 'en', { sensitivity: 'base' }));

	return { rows, displayNameById, duplicateGroups };
}

/** Compact meet-date header format: `12/1`, `12/31` (no leading zeros). */
export function formatCompactMeetDate(date: string): string {
	const [, month, day] = date.split('-');
	if (month === undefined || day === undefined) return date;
	return `${Number(month)}/${Number(day)}`;
}

/** Split `YYYY-MM-DD` into unpadded month and day strings for semi-stacked paper column headers. */
export function splitCompactMeetDate(date: string): { month: string; day: string } {
	const [, month, day] = date.split('-');
	if (month === undefined || day === undefined) {
		return { month: date, day: '' };
	}
	return { month: String(Number(month)), day: String(Number(day)) };
}

export type ClassBlockSchedule = {
	key: string;
	label: string;
	startDate: string;
	endDate: string;
	meetDates: string[];
};

/**
 * Partition a class's semester meetings into exam-anchored blocks (Block 1, Block 2,
 * Block 3, and optional After Final) using the exact same day-join rules as the ESL
 * schedule views (`buildTeacherDayRows`), keeping only actual class meetings
 * (teaching, oral_exam, and in-window partial days).
 */
export function buildClassBlockSchedules(args: {
	classId: string;
	classType: EslClassType;
	cohortGrade: number;
	meetings: readonly { day: EslDay; period: number }[];
	events: readonly ScheduleEventInput[];
	semesterStart: string;
	semesterEnd: string;
	term: EslSemesterTerm;
}): ClassBlockSchedule[] {
	if (args.meetings.length === 0 || args.semesterEnd < args.semesterStart) {
		return [];
	}

	const meetingInputs: ScheduleMeetingInput[] = args.meetings.map((m) => ({
		classId: args.classId,
		type: args.classType,
		cohortGrade: args.cohortGrade,
		day: m.day,
		period: m.period
	}));

	const rows = buildTeacherDayRows({
		meetings: meetingInputs,
		events: args.events,
		semesterStart: args.semesterStart,
		semesterEnd: args.semesterEnd,
		term: args.term,
		fromDate: args.semesterStart,
		toDate: args.semesterEnd
	});

	const activeMeetDates = [
		...new Set(
			rows
				.filter(
					(row) =>
						row.status === 'teaching' ||
						row.status === 'oral_exam' ||
						(row.status === 'partial' && !row.outOfWindow)
				)
				.map((row) => row.date)
		)
	].sort();

	// Group reached exam events by title (or exam window) to build Block 1 / 2 / 3 boundaries.
	const reachedExams = args.events
		.filter(
			(event) =>
				event.type === 'exam' &&
				event.date >= args.semesterStart &&
				eventReachesClass(event.target, args.classType, args.cohortGrade)
		)
		.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));

	const examWindows: { title: string; firstDate: string; lastDate: string }[] = [];
	for (const exam of reachedExams) {
		const existing = examWindows.find((w) => w.title === exam.title);
		if (existing) {
			if (exam.date < existing.firstDate) existing.firstDate = exam.date;
			if (exam.date > existing.lastDate) existing.lastDate = exam.date;
		} else {
			examWindows.push({ title: exam.title, firstDate: exam.date, lastDate: exam.date });
		}
	}
	examWindows.sort((a, b) => a.firstDate.localeCompare(b.firstDate));

	if (examWindows.length === 0) {
		return [
			{
				key: 'semester',
				label: 'Full Semester',
				startDate: args.semesterStart,
				endDate: args.semesterEnd,
				meetDates: activeMeetDates
			}
		];
	}

	const blocks: ClassBlockSchedule[] = [];
	let windowStart = args.semesterStart;

	examWindows.forEach((examWindow, index) => {
		const windowEnd = examWindow.lastDate;
		const meetDates = activeMeetDates.filter((d) => d >= windowStart && d <= windowEnd);
		blocks.push({
			key: `block-${index + 1}`,
			label: `Block ${index + 1}`,
			startDate: windowStart,
			endDate: windowEnd,
			meetDates
		});
		windowStart = nextEslDate(windowEnd);
	});

	if (windowStart <= args.semesterEnd) {
		const afterDates = activeMeetDates.filter((d) => d >= windowStart && d <= args.semesterEnd);
		if (afterDates.length > 0) {
			blocks.push({
				key: 'after-final',
				label: 'After Final',
				startDate: windowStart,
				endDate: args.semesterEnd,
				meetDates: afterDates
			});
		}
	}

	return blocks;
}

/**
 * Auto-suggest the upcoming (or currently active) block for `today`:
 * chooses the first block that still has a scheduled meet on or after `today`,
 * otherwise the first block ending on or after `today`, otherwise the last block.
 */
export function pickUpcomingBlockKey(
	blocks: readonly ClassBlockSchedule[],
	today: string
): string | null {
	if (blocks.length === 0) return null;
	const withUpcomingMeet = blocks.find((block) => block.meetDates.some((d) => d >= today));
	if (withUpcomingMeet) return withUpcomingMeet.key;
	const notEnded = blocks.find((block) => block.endDate >= today);
	if (notEnded) return notEnded.key;
	return blocks[blocks.length - 1].key;
}
