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

function buildFourWayAdjacencyList(slots: readonly GridCoordinate[]): number[][] {
	return slots.map((a, i) => {
		const neighbors: number[] = [];
		for (let j = 0; j < slots.length; j++) {
			if (i !== j && Math.abs(a.x - slots[j].x) + Math.abs(a.y - slots[j].y) === 1) {
				neighbors.push(j);
			}
		}
		return neighbors;
	});
}

function countConnectedComponents(
	indices: readonly number[],
	fourWayNeighbors: readonly number[][]
): number {
	if (indices.length === 0) return 0;
	const memberSet = new Set(indices);
	const visited = new Set<number>();
	let components = 0;
	for (const start of indices) {
		if (visited.has(start)) continue;
		components += 1;
		const queue = [start];
		visited.add(start);
		while (queue.length > 0) {
			const node = queue.shift()!;
			for (const nb of fourWayNeighbors[node]) {
				if (memberSet.has(nb) && !visited.has(nb)) {
					visited.add(nb);
					queue.push(nb);
				}
			}
		}
	}
	return components;
}

function clusterShapePenalty(
	cluster: readonly number[],
	slots: readonly GridCoordinate[],
	fourWayNeighbors: readonly number[][]
): number {
	if (cluster.length <= 1) return 0;
	const memberSet = new Set(cluster);
	let minX = Infinity;
	let maxX = -Infinity;
	let minY = Infinity;
	let maxY = -Infinity;
	let perimeter = 0;
	for (const idx of cluster) {
		const slot = slots[idx];
		if (slot.x < minX) minX = slot.x;
		if (slot.x > maxX) maxX = slot.x;
		if (slot.y < minY) minY = slot.y;
		if (slot.y > maxY) maxY = slot.y;
		let internalEdges = 0;
		for (const nb of fourWayNeighbors[idx]) {
			if (memberSet.has(nb)) internalEdges += 1;
		}
		perimeter += 4 - internalEdges;
	}
	const w = maxX - minX + 1;
	const h = maxY - minY + 1;
	const idealMaxDim = Math.ceil(Math.sqrt(cluster.length));
	const maxDim = Math.max(w, h);
	const minDim = Math.min(w, h);
	const dimOverflow = Math.max(0, maxDim - idealMaxDim);
	const linePenalty = cluster.length >= 3 && minDim === 1 ? (cluster.length - 1) * 4 : 0;
	const holePenalty = (w * h - cluster.length) * 1.5;
	return perimeter + dimOverflow * 8 + linePenalty + holePenalty;
}

function clusterFrontCenterBias(
	clusters: readonly (readonly number[])[],
	slots: readonly GridCoordinate[],
	cols: number
): number {
	const midX = (cols - 1) / 2;
	let sum = 0;
	for (const cluster of clusters) {
		for (const idx of cluster) {
			sum += slots[idx].y * 1.2 + Math.abs(slots[idx].x - midX) * 0.25;
		}
	}
	return sum;
}

function countNullableSlotConflicts<StudentId extends string>(
	assignment: readonly (StudentId | null)[],
	slotNeighbors: readonly number[][],
	forbidden: ReadonlyMap<StudentId, ReadonlySet<StudentId>>
): number {
	let doubleCount = 0;
	for (let i = 0; i < assignment.length; i++) {
		const student = assignment[i];
		if (student === null) continue;
		const banned = forbidden.get(student);
		if (!banned || banned.size === 0) continue;
		for (const neighborIdx of slotNeighbors[i]) {
			const other = assignment[neighborIdx];
			if (other !== null && banned.has(other)) {
				doubleCount++;
			}
		}
	}
	return doubleCount / 2;
}

export type SuggestGroupedSeatsResult<StudentId extends string = string> = {
	seats: SeatPlacement<StudentId>[];
	unseatedIds: StudentId[];
	conflicts: SeatingConflict<StudentId>[];
};

/**
 * Auto-suggest a grouped seating chart placing each team's students in a tight,
 * contiguous 4-way connected 2D cluster while minimizing 8-way `avoidGroups`
 * conflicts across cluster borders (and within clusters where unavoidable).
 */
export function suggestGroupedSeats<StudentId extends string>(args: {
	teams: readonly { id: string; studentIds: readonly StudentId[] }[];
	avoidGroups: readonly AvoidGroup<StudentId>[];
	cols?: number;
	rows?: number;
	rng?: () => number;
	restarts?: number;
}): SuggestGroupedSeatsResult<StudentId> {
	const cols = args.cols ?? DEFAULT_SEATING_COLS;
	const rows = args.rows ?? DEFAULT_SEATING_ROWS;
	const rng = args.rng ?? Math.random;
	const restarts = Math.max(1, args.restarts ?? 32);

	const seen = new Set<StudentId>();
	const normalizedTeams: { id: string; studentIds: StudentId[] }[] = [];
	const allUnique: StudentId[] = [];
	for (const team of args.teams) {
		const members: StudentId[] = [];
		for (const studentId of team.studentIds) {
			if (seen.has(studentId)) continue;
			seen.add(studentId);
			members.push(studentId);
			allUnique.push(studentId);
		}
		if (members.length > 0) {
			normalizedTeams.push({ id: team.id, studentIds: members });
		}
	}

	if (normalizedTeams.length === 0) {
		return { seats: [], unseatedIds: [], conflicts: [] };
	}

	const capacity = Math.max(0, cols * rows);

	// Cap total seated across teams to grid capacity, placing overflow in unseatedIds.
	const seatedTeams: { id: string; studentIds: StudentId[] }[] = [];
	const unseatedIds: StudentId[] = [];
	let remainingCapacity = capacity;
	for (const team of normalizedTeams) {
		if (remainingCapacity <= 0) {
			unseatedIds.push(...team.studentIds);
			continue;
		}
		const take = Math.min(team.studentIds.length, remainingCapacity);
		seatedTeams.push({ id: team.id, studentIds: team.studentIds.slice(0, take) });
		if (take < team.studentIds.length) {
			unseatedIds.push(...team.studentIds.slice(take));
		}
		remainingCapacity -= take;
	}

	const totalSeated = seatedTeams.reduce((sum, team) => sum + team.studentIds.length, 0);
	if (totalSeated === 0) {
		return { seats: [], unseatedIds, conflicts: [] };
	}

	const packedSlots = frontPackedGridSlots(totalSeated, cols, rows);
	const fullSlots: GridCoordinate[] = [];
	if (totalSeated < capacity) {
		for (let y = 0; y < rows; y++) {
			for (let x = 0; x < cols; x++) {
				fullSlots.push({ x, y });
			}
		}
	}

	const modes: readonly ('full' | 'packed')[] =
		totalSeated < capacity ? ['full', 'packed'] : ['packed'];
	const forbidden = buildForbiddenMap(args.avoidGroups);

	const FRAGMENT_WEIGHT = 50000;
	const CONFLICT_WEIGHT = 10000;
	const SHAPE_WEIGHT = 20;

	let bestSlots: GridCoordinate[] = packedSlots;
	let bestAssignment: (StudentId | null)[] = allUnique.slice(0, packedSlots.length);
	let bestScore = Infinity;

	const teamOrderBase = seatedTeams.map((_, idx) => idx);
	const midX = (cols - 1) / 2;

	for (const mode of modes) {
		const slots = mode === 'full' ? fullSlots : packedSlots;
		const fourWayNeighbors = buildFourWayAdjacencyList(slots);
		const eightWayNeighbors = buildAdjacencyList(slots);
		const slotCount = slots.length;
		const slotIndexByCoord = new Map<string, number>();
		if (mode === 'full') {
			for (let i = 0; i < slots.length; i++) {
				slotIndexByCoord.set(`${slots[i].x},${slots[i].y}`, i);
			}
		}

		const fullRuns = Math.max(1, Math.ceil(restarts * 0.65));
		const runs =
			modes.length === 1 ? restarts : mode === 'full' ? fullRuns : Math.max(1, restarts - fullRuns);

		for (let attempt = 0; attempt < runs; attempt++) {
			const order =
				attempt === 0
					? [...teamOrderBase].sort(
							(a, b) => seatedTeams[b].studentIds.length - seatedTeams[a].studentIds.length
						)
					: shuffleInPlace([...teamOrderBase], rng);

			const unassigned = new Set<number>(Array.from({ length: slotCount }, (_, idx) => idx));
			const clusters: number[][] = Array.from({ length: seatedTeams.length }, () => []);

			for (const teamIdx of order) {
				const size = seatedTeams[teamIdx].studentIds.length;
				const idealMaxDim = Math.ceil(Math.sqrt(size));
				const cluster: number[] = [];

				// Choose seed: prefer front rows (low y), corners/edges, and balanced centering.
				const seedScored: { idx: number; score: number }[] = [];
				let bestSeedScore = Infinity;
				for (const idx of unassigned) {
					let deg = 0;
					let adjUsed = 0;
					for (const nb of fourWayNeighbors[idx]) {
						if (unassigned.has(nb)) deg += 1;
						else adjUsed += 1;
					}
					const slot = slots[idx];
					const seedScore =
						slot.y * 3 +
						deg * 0.8 +
						(mode === 'full' && attempt % 2 === 1 ? -adjUsed * 0.5 : 0) +
						Math.abs(slot.x - midX) * 0.2;
					seedScored.push({ idx, score: seedScore });
					if (seedScore < bestSeedScore) bestSeedScore = seedScore;
				}
				const seedCandidates = seedScored
					.filter((item) => item.score <= bestSeedScore + 0.6)
					.map((item) => item.idx);
				const seed =
					seedCandidates.length > 0
						? seedCandidates[Math.floor(rng() * seedCandidates.length)]
						: unassigned.values().next().value!;
				unassigned.delete(seed);
				cluster.push(seed);
				let curMinX = slots[seed].x;
				let curMaxX = slots[seed].x;
				let curMinY = slots[seed].y;
				let curMaxY = slots[seed].y;

				while (cluster.length < size && unassigned.size > 0) {
					const clusterSet = new Set(cluster);
					let bestNext: number[] = [];
					let bestCandScore = -Infinity;

					for (const idx of unassigned) {
						let clusterAdj = 0;
						let remDeg = 0;
						for (const nb of fourWayNeighbors[idx]) {
							if (clusterSet.has(nb)) clusterAdj += 1;
							else if (unassigned.has(nb)) remDeg += 1;
						}
						if (clusterAdj === 0) continue;

						const slot = slots[idx];
						const nextW = Math.max(curMaxX, slot.x) - Math.min(curMinX, slot.x) + 1;
						const nextH = Math.max(curMaxY, slot.y) - Math.min(curMinY, slot.y) + 1;
						const nextSize = cluster.length + 1;
						const dimOverflow = Math.max(0, Math.max(nextW, nextH) - idealMaxDim);
						const linePen = nextSize >= 3 && Math.min(nextW, nextH) === 1 ? 14 : 0;
						const areaPen = (nextW * nextH - nextSize) * 2;
						const candScore =
							clusterAdj * 16 - dimOverflow * 18 - linePen - areaPen - slot.y * 1.5 - remDeg * 0.4;
						if (candScore > bestCandScore + 1e-6) {
							bestCandScore = candScore;
							bestNext = [idx];
						} else if (Math.abs(candScore - bestCandScore) <= 1e-6) {
							bestNext.push(idx);
						}
					}

					let chosen: number;
					if (bestNext.length > 0) {
						chosen = bestNext[Math.floor(rng() * bestNext.length)];
					} else {
						// Fallback if disconnected pocket remains: pick nearest unassigned slot to cluster.
						let minDist = Infinity;
						let nearest: number[] = [];
						for (const idx of unassigned) {
							let d = Infinity;
							for (const cIdx of cluster) {
								const manhattan =
									Math.abs(slots[idx].x - slots[cIdx].x) + Math.abs(slots[idx].y - slots[cIdx].y);
								if (manhattan < d) d = manhattan;
							}
							if (d < minDist) {
								minDist = d;
								nearest = [idx];
							} else if (d === minDist) {
								nearest.push(idx);
							}
						}
						chosen = nearest[Math.floor(rng() * nearest.length)];
					}
					unassigned.delete(chosen);
					cluster.push(chosen);
					const chosenSlot = slots[chosen];
					if (chosenSlot.x < curMinX) curMinX = chosenSlot.x;
					if (chosenSlot.x > curMaxX) curMaxX = chosenSlot.x;
					if (chosenSlot.y < curMinY) curMinY = chosenSlot.y;
					if (chosenSlot.y > curMaxY) curMaxY = chosenSlot.y;
				}
				clusters[teamIdx] = cluster;
			}

			// Populate assignment from team member order (shuffled after attempt 0).
			const assignment: (StudentId | null)[] = Array.from(
				{ length: slotCount },
				(): StudentId | null => null
			);
			let fragmentedTeams = 0;
			let totalShape = 0;

			for (let teamIdx = 0; teamIdx < seatedTeams.length; teamIdx++) {
				const cluster = clusters[teamIdx];
				const members =
					attempt === 0
						? [...seatedTeams[teamIdx].studentIds]
						: shuffleInPlace([...seatedTeams[teamIdx].studentIds], rng);
				for (let k = 0; k < cluster.length; k++) {
					assignment[cluster[k]] = members[k];
				}
				const components = countConnectedComponents(cluster, fourWayNeighbors);
				if (components > 1) fragmentedTeams += components - 1;
				totalShape += clusterShapePenalty(cluster, slots, fourWayNeighbors);
			}

			let conflicts = countNullableSlotConflicts(assignment, eightWayNeighbors, forbidden);

			const hillClimbWithin = () => {
				for (let step = 0; step < 50 && conflicts > 0; step++) {
					let improved = false;
					for (const cluster of clusters) {
						if (cluster.length < 2) continue;
						for (let a = 0; a < cluster.length; a++) {
							for (let b = a + 1; b < cluster.length; b++) {
								const i = cluster[a];
								const j = cluster[b];
								const tmp = assignment[i];
								assignment[i] = assignment[j];
								assignment[j] = tmp;
								const nextConflicts = countNullableSlotConflicts(
									assignment,
									eightWayNeighbors,
									forbidden
								);
								if (nextConflicts < conflicts) {
									conflicts = nextConflicts;
									improved = true;
								} else {
									assignment[j] = assignment[i];
									assignment[i] = tmp;
								}
							}
						}
					}
					if (!improved) break;
				}
			};

			// Hill climb 1: swap students within the same team cluster to push keep-apart pairs off borders.
			hillClimbWithin();

			// Hill climb 2: swap whole clusters between equal-sized teams to separate cross-team conflicts.
			for (let step = 0; step < 20 && conflicts > 0; step++) {
				let improved = false;
				for (let tA = 0; tA < clusters.length; tA++) {
					for (let tB = tA + 1; tB < clusters.length; tB++) {
						const cA = clusters[tA];
						const cB = clusters[tB];
						if (cA.length !== cB.length || cA.length === 0) continue;
						for (let k = 0; k < cA.length; k++) {
							const tmp = assignment[cA[k]];
							assignment[cA[k]] = assignment[cB[k]];
							assignment[cB[k]] = tmp;
						}
						const nextConflicts = countNullableSlotConflicts(
							assignment,
							eightWayNeighbors,
							forbidden
						);
						if (nextConflicts < conflicts) {
							conflicts = nextConflicts;
							const tmpCluster = clusters[tA];
							clusters[tA] = clusters[tB];
							clusters[tB] = tmpCluster;
							improved = true;
						} else {
							for (let k = 0; k < cA.length; k++) {
								const tmp = assignment[cA[k]];
								assignment[cA[k]] = assignment[cB[k]];
								assignment[cB[k]] = tmp;
							}
						}
					}
				}
				if (!improved) break;
			}

			// Re-run within-cluster swaps after swapping whole clusters.
			if (conflicts > 0) {
				hillClimbWithin();
			}

			// Hill climb 3: on full grids with empty cells, nudge conflicting students or whole clusters.
			if (mode === 'full' && conflicts > 0) {
				let movedShape = false;
				const DIRECTIONS: readonly (readonly [number, number])[] = [
					[1, 0],
					[-1, 0],
					[0, 1],
					[0, -1]
				];
				for (let step = 0; step < 30 && conflicts > 0; step++) {
					let improved = false;
					for (let t = 0; t < clusters.length; t++) {
						const cluster = clusters[t];
						for (let pos = 0; pos < cluster.length; pos++) {
							const oldIdx = cluster[pos];
							const student = assignment[oldIdx];
							if (student === null) continue;
							const banned = forbidden.get(student);
							if (!banned || banned.size === 0) continue;
							const hasConflict = eightWayNeighbors[oldIdx].some((nb) => {
								const other = assignment[nb];
								return other !== null && banned.has(other);
							});
							if (!hasConflict) continue;

							const candidates = new Set<number>();
							for (const cIdx of cluster) {
								if (cIdx === oldIdx) continue;
								for (const nb of fourWayNeighbors[cIdx]) {
									if (assignment[nb] === null) candidates.add(nb);
								}
							}
							for (const newIdx of candidates) {
								cluster[pos] = newIdx;
								if (countConnectedComponents(cluster, fourWayNeighbors) !== 1) {
									cluster[pos] = oldIdx;
									continue;
								}
								assignment[oldIdx] = null;
								assignment[newIdx] = student;
								const nextConflicts = countNullableSlotConflicts(
									assignment,
									eightWayNeighbors,
									forbidden
								);
								if (nextConflicts < conflicts) {
									conflicts = nextConflicts;
									improved = true;
									movedShape = true;
									break;
								} else {
									assignment[newIdx] = null;
									assignment[oldIdx] = student;
									cluster[pos] = oldIdx;
								}
							}
							if (improved) break;
						}
						if (improved) break;

						// Also try translating the entire conflicting cluster by one cardinal step.
						const clusterHasConflict = cluster.some((idx) => {
							const student = assignment[idx];
							if (student === null) return false;
							const banned = forbidden.get(student);
							if (!banned || banned.size === 0) return false;
							return eightWayNeighbors[idx].some((nb) => {
								const other = assignment[nb];
								return other !== null && banned.has(other);
							});
						});
						if (!clusterHasConflict) continue;

						const clusterSet = new Set(cluster);
						for (const [dx, dy] of DIRECTIONS) {
							const nextIndices: number[] = [];
							let valid = true;
							for (const idx of cluster) {
								const dest = slotIndexByCoord.get(`${slots[idx].x + dx},${slots[idx].y + dy}`);
								if (dest === undefined || (assignment[dest] !== null && !clusterSet.has(dest))) {
									valid = false;
									break;
								}
								nextIndices.push(dest);
							}
							if (!valid) continue;

							const oldMembers = cluster.map((idx) => assignment[idx]);
							for (const idx of cluster) assignment[idx] = null;
							for (let k = 0; k < nextIndices.length; k++) {
								assignment[nextIndices[k]] = oldMembers[k];
							}
							const nextConflicts = countNullableSlotConflicts(
								assignment,
								eightWayNeighbors,
								forbidden
							);
							if (nextConflicts < conflicts) {
								conflicts = nextConflicts;
								clusters[t] = nextIndices;
								improved = true;
								movedShape = true;
								break;
							} else {
								for (const idx of nextIndices) assignment[idx] = null;
								for (let k = 0; k < cluster.length; k++) {
									assignment[cluster[k]] = oldMembers[k];
								}
							}
						}
						if (improved) break;
					}
					if (!improved) break;
				}
				if (movedShape) {
					totalShape = clusters.reduce(
						(acc, cluster) => acc + clusterShapePenalty(cluster, slots, fourWayNeighbors),
						0
					);
				}
			}

			const frontBias = clusterFrontCenterBias(clusters, slots, cols);
			const score =
				fragmentedTeams * FRAGMENT_WEIGHT +
				conflicts * CONFLICT_WEIGHT +
				totalShape * SHAPE_WEIGHT +
				frontBias;
			if (score < bestScore) {
				bestScore = score;
				bestSlots = slots;
				bestAssignment = [...assignment];
			}
		}
	}

	const seats: SeatPlacement<StudentId>[] = [];
	for (let index = 0; index < bestSlots.length; index++) {
		const studentId = bestAssignment[index];
		if (studentId === null) continue;
		const slot = bestSlots[index];
		seats.push({
			seatId: gridSeatId(slot.x, slot.y),
			studentId,
			x: slot.x,
			y: slot.y
		});
	}

	return {
		seats,
		unseatedIds,
		conflicts: findSeatingConflicts(seats, args.avoidGroups)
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
