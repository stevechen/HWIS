// Incremental leaderboard rollups (ADR-0020 amendment).
//
// The snapshot cron used to recompute both boards from a full `evaluations`
// scan. These helpers keep per-student totals in `student_point_totals` with
// O(1) deltas on evaluation writes, so `board_snapshots.refreshAll` can build
// the board payloads from small bounded reads instead. A chunked backfill /
// weekly reconcile repairs drift, coordinated through the singleton
// `board_snapshot_state` row.
//
// The projection functions below are pure so the live unions and the rollup
// path produce byte-identical payloads.
//
// Browser-safe boundary: this file is transitively imported by Svelte client
// components via `shared/restore_plan.ts`, so it must NEVER import server-only
// modules (`../auth`, `../_generated/api`). Server-side mutation scheduling lives
// in `src/convex/board_rollups.ts`.

import type { GenericDatabaseReader, GenericDatabaseWriter } from 'convex/server';
import type { DataModel, Doc, Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import { HOUSES, type House } from './houses';
import { classSortPriority, countClassesByGrade, getDisplayName } from './class_roster';

export { HOUSES };

/** Coalescing window for evaluation-triggered board refreshes. */
export const BOARD_REFRESH_COALESCE_MS = 5 * 60 * 1000;

/** Evaluations processed per reconcile chunk. */
export const RECONCILE_CHUNK_SIZE = 500;

/** Rollup rows deleted per clearing chunk. */
export const CLEAR_CHUNK_SIZE = 500;

/** Max overlap retries before the backfill warns, marks ready, and refreshes. */
export const MAX_BACKFILL_RETRIES = 3;

export type HouseName = House;

export type EvaluationDelta = {
	studentId: Id<'students'>;
	categoryId: Id<'point_categories'>;
	delta: number;
};

export type StudentRollupPoints = {
	totalPoints: number;
	pointsByCategory: Record<string, number>;
};

export type HouseContributor = {
	studentId: string;
	englishName: string;
	totalPoints: number;
};

export type HouseStat = {
	house: HouseName;
	totalPoints: number;
	studentCount: number;
	pointsByCategory: Record<string, number>;
	topContributors: HouseContributor[];
	rank: number;
};

export type HousesStats = {
	houses: HouseStat[];
	ranking: HouseName[];
	categories: string[];
};

export type ClassStat = {
	classId: string;
	grade: number;
	class: string;
	displayName: string;
	totalPoints: number;
	studentCount: number;
	pointsByCategory: Record<string, number>;
	rank: number;
};

export type ClassStats = {
	classes: ClassStat[];
	categories: string[];
};

// ---------------------------------------------------------------------------
// Pure projections
// ---------------------------------------------------------------------------

/**
 * Folds evaluation rows into per-student totals keyed by `studentId` string.
 * Zero-valued category keys and empty students are dropped so the result has
 * the same shape `applyDeltasToRollupRows` would have produced incrementally.
 */
export function buildTotalsMapFromEvaluations(
	evaluations: ReadonlyArray<Pick<Doc<'evaluations'>, 'studentId' | 'categoryId' | 'value'>>
): Map<string, StudentRollupPoints> {
	type Accumulator = { totalPoints: number; pointsByCategory: Map<string, number> };
	const accumulators = new Map<string, Accumulator>();

	for (const evaluation of evaluations) {
		const studentKey = String(evaluation.studentId);
		let accumulator = accumulators.get(studentKey);
		if (!accumulator) {
			accumulator = { totalPoints: 0, pointsByCategory: new Map() };
			accumulators.set(studentKey, accumulator);
		}

		accumulator.totalPoints += evaluation.value;
		const categoryKey = String(evaluation.categoryId);
		accumulator.pointsByCategory.set(
			categoryKey,
			(accumulator.pointsByCategory.get(categoryKey) ?? 0) + evaluation.value
		);
	}

	const totals = new Map<string, StudentRollupPoints>();
	for (const [studentId, accumulator] of accumulators) {
		const pointsByCategory: Record<string, number> = {};
		for (const [categoryId, points] of accumulator.pointsByCategory) {
			if (points !== 0) pointsByCategory[categoryId] = points;
		}
		if (accumulator.totalPoints === 0 && Object.keys(pointsByCategory).length === 0) continue;
		totals.set(studentId, {
			totalPoints: accumulator.totalPoints,
			pointsByCategory
		});
	}
	return totals;
}

type HouseAccumulator = {
	totalPoints: number;
	studentCount: number;
	pointsByCategory: Record<string, number>;
	topContributors: HouseContributor[];
};

function buildCategoryNameMap(
	categories: ReadonlyArray<Pick<Doc<'point_categories'>, '_id' | 'name'>>
): Map<string, string> {
	const categoryNames = new Map<string, string>();
	for (const category of categories) {
		categoryNames.set(category._id, category.name);
	}
	return categoryNames;
}

/** House leaderboard payload from rollups, matching the live computation. */
export function projectHouseStats(params: {
	housedStudents: ReadonlyArray<
		Pick<Doc<'students'>, '_id' | 'studentId' | 'englishName' | 'house'>
	>;
	totalsByStudentId: ReadonlyMap<string, StudentRollupPoints>;
	categories: ReadonlyArray<Pick<Doc<'point_categories'>, '_id' | 'name'>>;
	houseEvents: ReadonlyArray<Pick<Doc<'house_events'>, 'housePoints'>>;
}): HousesStats {
	const { housedStudents, totalsByStudentId, categories, houseEvents } = params;
	const categoryNames = buildCategoryNameMap(categories);

	const houseStats: Record<HouseName, HouseAccumulator> = {
		Heracles: { totalPoints: 0, studentCount: 0, pointsByCategory: {}, topContributors: [] },
		Wukong: { totalPoints: 0, studentCount: 0, pointsByCategory: {}, topContributors: [] },
		Ixbalam: { totalPoints: 0, studentCount: 0, pointsByCategory: {}, topContributors: [] },
		Setna: { totalPoints: 0, studentCount: 0, pointsByCategory: {}, topContributors: [] }
	};

	for (const student of housedStudents) {
		const house = student.house;
		if (house === undefined) continue;
		const stats = houseStats[house];
		stats.studentCount += 1;

		const totals = totalsByStudentId.get(String(student._id));
		if (!totals) continue;

		stats.totalPoints += totals.totalPoints;
		for (const [categoryId, points] of Object.entries(totals.pointsByCategory)) {
			const categoryName = categoryNames.get(categoryId) ?? 'Unknown';
			stats.pointsByCategory[categoryName] = (stats.pointsByCategory[categoryName] ?? 0) + points;
		}

		if (totals.totalPoints > 0) {
			stats.topContributors.push({
				studentId: student.studentId,
				englishName: student.englishName,
				totalPoints: totals.totalPoints
			});
		}
	}

	for (const event of houseEvents) {
		const housePoints = event.housePoints;
		if (housePoints === undefined) continue;

		for (const house of HOUSES) {
			const points = housePoints[house];
			if (points === undefined) continue;
			const stats = houseStats[house];
			stats.totalPoints += points;
			stats.pointsByCategory['Events'] = (stats.pointsByCategory['Events'] ?? 0) + points;
		}
	}

	const ranking = [...HOUSES].sort((a, b) => houseStats[b].totalPoints - houseStats[a].totalPoints);

	const houses = HOUSES.map((house) => {
		const stats = houseStats[house];
		stats.topContributors = stats.topContributors
			.sort((a, b) => b.totalPoints - a.totalPoints)
			.slice(0, 10);

		return {
			house,
			totalPoints: stats.totalPoints,
			studentCount: stats.studentCount,
			pointsByCategory: stats.pointsByCategory,
			topContributors: stats.topContributors,
			rank: ranking.indexOf(house) + 1
		};
	});

	return {
		houses,
		ranking,
		categories: [...new Set(categories.map((c) => c.name))]
	};
}

/** Class leaderboard payload from rollups, matching the live computation. */
export function projectClassStats(params: {
	enrolledStudents: ReadonlyArray<Pick<Doc<'students'>, '_id' | 'classId'>>;
	totalsByStudentId: ReadonlyMap<string, StudentRollupPoints>;
	classes: ReadonlyArray<Pick<Doc<'classes'>, '_id' | 'grade' | 'class'>>;
	categories: ReadonlyArray<Pick<Doc<'point_categories'>, '_id' | 'name'>>;
}): ClassStats {
	const { enrolledStudents, totalsByStudentId, classes, categories } = params;
	const categoryNames = buildCategoryNameMap(categories);

	const studentsByClassId = new Map<string, Array<Pick<Doc<'students'>, '_id' | 'classId'>>>();
	for (const student of enrolledStudents) {
		const classKey = String(student.classId);
		const classStudents = studentsByClassId.get(classKey);
		if (classStudents) {
			classStudents.push(student);
		} else {
			studentsByClassId.set(classKey, [student]);
		}
	}

	const gradeCounts = countClassesByGrade([...classes]);
	const raws: Omit<ClassStat, 'rank'>[] = classes.map((cls) => {
		const classStudents = studentsByClassId.get(String(cls._id)) ?? [];
		let totalPoints = 0;
		const pointsByCategory: Record<string, number> = {};

		for (const student of classStudents) {
			const totals = totalsByStudentId.get(String(student._id));
			if (!totals) continue;
			totalPoints += totals.totalPoints;
			for (const [categoryId, points] of Object.entries(totals.pointsByCategory)) {
				const categoryName = categoryNames.get(categoryId) ?? 'Unknown';
				pointsByCategory[categoryName] = (pointsByCategory[categoryName] ?? 0) + points;
			}
		}

		return {
			classId: String(cls._id),
			grade: cls.grade,
			class: cls.class,
			displayName: getDisplayName(cls.grade, cls.class, gradeCounts.get(cls.grade) ?? 1),
			totalPoints,
			studentCount: classStudents.length,
			pointsByCategory
		};
	});

	// Dense rank by totalPoints DESC, tie-break displayName ASC for determinism.
	const sortedByScore = [...raws].sort((a, b) => {
		if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
		return a.displayName.localeCompare(b.displayName);
	});
	const rankById = new Map<string, number>();
	let denseRank = 0;
	let prevPoints: number | null = null;
	for (const item of sortedByScore) {
		if (prevPoints === null || item.totalPoints !== prevPoints) {
			denseRank += 1;
			prevPoints = item.totalPoints;
		}
		rankById.set(item.classId, denseRank);
	}

	const ranked: ClassStat[] = raws.map((r) => ({
		...r,
		rank: rankById.get(r.classId) ?? denseRank + 1
	}));

	// Display order: grade ASC -> classSortPriority ASC -> displayName.
	const ordered = [...ranked].sort((a, b) => {
		if (a.grade !== b.grade) return a.grade - b.grade;
		const priorityA = classSortPriority(a.class);
		const priorityB = classSortPriority(b.class);
		if (priorityA !== priorityB) return priorityA - priorityB;
		return a.displayName.localeCompare(b.displayName);
	});

	return {
		classes: ordered,
		categories: [...new Set(categories.map((c) => c.name))]
	};
}

/** Builds both board payloads from the rollup table with bounded reads. */
export async function buildBoardStatsFromRollups(
	ctx: QueryCtx
): Promise<{ houses: HousesStats; classes: ClassStats }> {
	const [rollups, students, classes, categories, houseEvents] = await Promise.all([
		// quota-ok: internal rollup rebuild read
		ctx.db.query('student_point_totals').collect(),
		// quota-ok: internal rollup rebuild read
		ctx.db.query('students').collect(),
		ctx.db.query('classes').take(100),
		ctx.db.query('point_categories').take(100),
		ctx.db.query('house_events').take(200)
	]);

	const totalsByStudentId = new Map<string, StudentRollupPoints>();
	for (const rollup of rollups) {
		totalsByStudentId.set(String(rollup.studentId), {
			totalPoints: rollup.totalPoints,
			pointsByCategory: rollup.pointsByCategory
		});
	}

	const houseSet = new Set<string>(HOUSES);
	const housedStudents = students.filter(
		(student) => student.house !== undefined && houseSet.has(student.house)
	);
	const enrolledStudents = students.filter((student) => student.status === 'Enrolled');

	return {
		houses: projectHouseStats({ housedStudents, totalsByStudentId, categories, houseEvents }),
		classes: projectClassStats({ enrolledStudents, totalsByStudentId, classes, categories })
	};
}

// ---------------------------------------------------------------------------
// Coordination state & rollup rows
// ---------------------------------------------------------------------------

/** Reads the singleton coordination row, or null before first initialization. */
export async function readSnapshotState(
	db: GenericDatabaseReader<DataModel>
): Promise<Doc<'board_snapshot_state'> | null> {
	return await db
		.query('board_snapshot_state')
		.withIndex('by_key', (q) => q.eq('key', 'default'))
		.first();
}

/** Reads the coordination row, inserting the initial `uninitialized` row. */
export async function getOrInitSnapshotState(
	db: GenericDatabaseWriter<DataModel>
): Promise<Doc<'board_snapshot_state'>> {
	const existing = await readSnapshotState(db);
	if (existing) return existing;

	const id = await db.insert('board_snapshot_state', {
		key: 'default',
		status: 'uninitialized',
		refreshScheduled: false,
		dirty: false,
		backfillGeneration: 0,
		backfillStartedAt: 0,
		lastEvalWriteAt: 0,
		backfillRetries: 0,
		lastRefreshedAt: 0
	});
	return (await db.get(id))!;
}

/**
 * Applies evaluation deltas to `student_point_totals` in O(students touched)
 * writes. Zero totals with no categories delete the row instead of leaving an
 * all-zero document behind.
 */
export async function applyDeltasToRollupRows(
	db: GenericDatabaseWriter<DataModel>,
	deltas: ReadonlyArray<EvaluationDelta>
): Promise<void> {
	type Consolidated = {
		studentId: Id<'students'>;
		totalDelta: number;
		byCategory: Map<string, number>;
	};

	const consolidated = new Map<string, Consolidated>();
	for (const delta of deltas) {
		if (delta.delta === 0) continue;
		const studentKey = String(delta.studentId);
		let entry = consolidated.get(studentKey);
		if (!entry) {
			entry = { studentId: delta.studentId, totalDelta: 0, byCategory: new Map() };
			consolidated.set(studentKey, entry);
		}
		entry.totalDelta += delta.delta;
		const categoryKey = String(delta.categoryId);
		entry.byCategory.set(categoryKey, (entry.byCategory.get(categoryKey) ?? 0) + delta.delta);
	}

	const pendingEntries = [...consolidated.values()].filter((entry) => {
		const hasCategoryDelta = [...entry.byCategory.values()].some((points) => points !== 0);
		return entry.totalDelta !== 0 || hasCategoryDelta;
	});
	if (pendingEntries.length === 0) return;

	// Batch fan-in: read all touched student rollup rows in parallel, then batch writes.
	const existingRows = await Promise.all(
		pendingEntries.map((entry) =>
			db
				.query('student_point_totals')
				.withIndex('by_studentId', (q) => q.eq('studentId', entry.studentId))
				.first()
		)
	);

	const now = Date.now();
	const writes: Promise<unknown>[] = [];

	for (let i = 0; i < pendingEntries.length; i++) {
		const entry = pendingEntries[i];
		const existing = existingRows[i];

		let nextTotalPoints = entry.totalDelta;
		const mergedByCategory = new Map<string, number>();
		if (existing) {
			nextTotalPoints += existing.totalPoints;
			for (const [categoryId, points] of Object.entries(existing.pointsByCategory)) {
				mergedByCategory.set(categoryId, points);
			}
		}
		for (const [categoryId, points] of entry.byCategory) {
			mergedByCategory.set(categoryId, (mergedByCategory.get(categoryId) ?? 0) + points);
		}

		const nextByCategory: Record<string, number> = {};
		for (const [categoryId, points] of mergedByCategory) {
			if (points !== 0) nextByCategory[categoryId] = points;
		}

		if (existing) {
			if (nextTotalPoints === 0 && Object.keys(nextByCategory).length === 0) {
				writes.push(db.delete(existing._id));
			} else {
				writes.push(
					db.patch(existing._id, {
						totalPoints: nextTotalPoints,
						pointsByCategory: nextByCategory,
						updatedAt: now
					})
				);
			}
		} else if (nextTotalPoints !== 0 || Object.keys(nextByCategory).length > 0) {
			writes.push(
				db.insert('student_point_totals', {
					studentId: entry.studentId,
					totalPoints: nextTotalPoints,
					pointsByCategory: nextByCategory,
					updatedAt: now
				})
			);
		}
	}

	await Promise.all(writes);
}

async function resetSnapshotStateInDb(
	db: GenericDatabaseWriter<DataModel>,
	status: 'ready' | 'uninitialized'
): Promise<void> {
	const state = await getOrInitSnapshotState(db);
	await db.patch(state._id, {
		status,
		dirty: true,
		refreshScheduled: false,
		backfillGeneration: state.backfillGeneration + 1,
		backfillStartedAt: 0,
		lastEvalWriteAt: 0,
		backfillRetries: 0
	});
}

/** Clears rollup rows and marks the board ready for a dirty full refresh. */
export async function resetRollupsToEmptyInDb(db: GenericDatabaseWriter<DataModel>): Promise<void> {
	// quota-ok: internal rollup reset
	const rows = await db.query('student_point_totals').collect();
	await Promise.all(rows.map((row) => db.delete(row._id)));
	await resetSnapshotStateInDb(db, 'ready');
}

/** Sends the board back to the uninitialized state so the next write backfills. */
export async function markRollupsUninitializedInDb(
	db: GenericDatabaseWriter<DataModel>
): Promise<void> {
	await resetSnapshotStateInDb(db, 'uninitialized');
}
