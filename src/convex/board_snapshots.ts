import { internalMutation, internalQuery } from './_generated/server';
import { publicQuery } from './functions';
import { v } from 'convex/values';
import { internal } from './_generated/api';
import type { MutationCtx, QueryCtx } from './_generated/server';
import type { Doc } from './_generated/dataModel';
import { assertBoardViewer, fetchClassStats, fetchHouseStats } from './students';
import { countClassesByGrade, getDisplayName } from './shared/class_roster';
import { isTestRuntime } from './auth';
import {
	CLEAR_CHUNK_SIZE,
	MAX_BACKFILL_RETRIES,
	RECONCILE_CHUNK_SIZE,
	applyDeltasToRollupRows,
	beginChunkedReconcile,
	buildBoardStatsFromRollups,
	getOrInitSnapshotState,
	readSnapshotState,
	type ClassStats,
	type EvaluationDelta,
	type HousesStats
} from './board_rollups';

/**
 * Precomputed leaderboard snapshots (ADR-0020, amended for incremental
 * rollups). The public TV boards read the precomputed JSON in
 * `leaderboard_snapshots` instead of scanning `evaluations` on every load.
 * Evaluation writes apply O(1) deltas to `student_point_totals`; a debounced
 * coalesced refresh rebuilds both board payloads from the rollup table. First
 * use and the weekly reconcile run a chunked backfill coordinated through the
 * singleton `board_snapshot_state` row. Until the first refresh runs, the
 * public queries fall back to the live computation so behavior is unchanged on
 * deploy.
 */

export type { HousesStats, ClassStats } from './board_rollups';

export type BoardName = 'houses' | 'classes';

// Snapshot-first read with the live computation as a lazy fallback (fresh
// deploy, cron hasn't run yet). The fallback is a thunk so the heavy scan only
// happens when there is genuinely no snapshot row.
async function readSnapshot<T>(
	ctx: QueryCtx,
	board: BoardName,
	fallback: () => Promise<T>
): Promise<T> {
	const snapshot = await ctx.db
		.query('leaderboard_snapshots')
		.withIndex('by_board', (q) => q.eq('board', board))
		.first();
	if (snapshot) return JSON.parse(snapshot.stats) as T;
	return fallback();
}

// `categories` feeds the boards' radar axes AND the `{#if categories.length > 0}`
// gate that decides whether RadarChart renders at all. The snapshot bakes the
// list in at compute time, and if a category is added without touching evaluations
// a snapshot computed before any category existed (or before a later category
// was added) would freeze the boards on a stale, possibly empty axis list
// indefinitely. `point_categories` is tiny (<100 rows), so read it live on
// every board read; the expensive evaluations scan stays behind the snapshot.
async function liveCategoryNames(ctx: QueryCtx): Promise<string[]> {
	const categories = await ctx.db.query('point_categories').take(100);
	return [...new Set(categories.map((c) => c.name))];
}

// Two narrow public queries (not one union-returning query) so the boards get
// the exact house/class shapes instead of a widened union.
/**
 * Precomputed house leaderboard stats for live TV displays and signed-in viewers.
 * Free-Quota Impact: 1 indexed lookup on `displays.by_tokenHash` (or auth check) +
 * 1 indexed read on `leaderboard_snapshots.by_board` + bounded `.take(100)` on `point_categories`.
 */
export const getHouseStats = publicQuery({
	args: { displayToken: v.optional(v.string()) },
	handler: async (ctx, args): Promise<HousesStats> => {
		await assertBoardViewer(ctx, args.displayToken);
		const stats = await readSnapshot(ctx, 'houses', () => fetchHouseStats(ctx));
		return { ...stats, categories: await liveCategoryNames(ctx) };
	}
});

/**
 * Precomputed class leaderboard stats for live TV displays and signed-in viewers.
 * Free-Quota Impact: 1 indexed lookup on `displays.by_tokenHash` (or auth check) +
 * 1 indexed read on `leaderboard_snapshots.by_board` + bounded `.take(100)` on `point_categories`.
 */
export const getClassStats = publicQuery({
	args: { displayToken: v.optional(v.string()) },
	handler: async (ctx, args): Promise<ClassStats> => {
		await assertBoardViewer(ctx, args.displayToken);
		const stats = await readSnapshot(ctx, 'classes', () => fetchClassStats(ctx));
		return { ...stats, categories: await liveCategoryNames(ctx) };
	}
});

export type RefreshAllResult =
	| { skipped: true; reason: 'bootstrapping' | 'backfilling' | 'clean' }
	| { skipped: false };

async function upsertBoardSnapshot(
	ctx: MutationCtx,
	board: BoardName,
	existing: Doc<'leaderboard_snapshots'> | null,
	payload: HousesStats | ClassStats,
	generatedAt: number
): Promise<void> {
	const stats = JSON.stringify(payload);
	if (existing) {
		await ctx.db.patch(existing._id, {
			stats,
			generatedAt,
			watermark: generatedAt
		});
		return;
	}
	await ctx.db.insert('leaderboard_snapshots', {
		board,
		stats,
		generatedAt,
		watermark: generatedAt
	});
}

// Rebuilds both board payloads from the rollup table. Skips work when the
// state is clean unless forced; bootstraps the chunked backfill on first use.
// cost: 1 state read + 2 snapshot reads + full rollups/students reads +
// bounded classes take(100), categories take(100), events take(200) + ≤ 3 writes.
export const refreshAll = internalMutation({
	args: { force: v.optional(v.boolean()) },
	handler: async (ctx, args): Promise<RefreshAllResult> => {
		const state = await getOrInitSnapshotState(ctx.db);

		if (state.status === 'uninitialized') {
			await beginChunkedReconcile(ctx, { resetRetries: true });
			return { skipped: true, reason: 'bootstrapping' };
		}

		if (state.status === 'backfilling') {
			return { skipped: true, reason: 'backfilling' };
		}

		const [existingHouses, existingClasses] = await Promise.all([
			ctx.db
				.query('leaderboard_snapshots')
				.withIndex('by_board', (q) => q.eq('board', 'houses'))
				.first(),
			ctx.db
				.query('leaderboard_snapshots')
				.withIndex('by_board', (q) => q.eq('board', 'classes'))
				.first()
		]);

		if (!args.force && !state.dirty && existingHouses && existingClasses) {
			if (state.refreshScheduled) {
				await ctx.db.patch(state._id, { refreshScheduled: false });
			}
			return { skipped: true, reason: 'clean' };
		}

		const { houses, classes } = await buildBoardStatsFromRollups(ctx);
		const generatedAt = Date.now();

		await Promise.all([
			upsertBoardSnapshot(ctx, 'houses', existingHouses, houses, generatedAt),
			upsertBoardSnapshot(ctx, 'classes', existingClasses, classes, generatedAt),
			ctx.db.patch(state._id, {
				dirty: false,
				refreshScheduled: false,
				lastRefreshedAt: generatedAt
			})
		]);

		return { skipped: false };
	}
});

// Weekly reconcile entry point (and manual repair helper).
// cost: 1 state read/write + 1 scheduled chunk.
export const startReconcile = internalMutation({
	args: {},
	handler: async (ctx): Promise<{ started: true; generation: number; scheduled: boolean }> =>
		beginChunkedReconcile(ctx, { resetRetries: true })
});

export type ClearRollupsChunkResult =
	| { aborted: true; doneClearing: false; deleted: 0 }
	| { aborted: false; doneClearing: boolean; deleted: number };

// Clears the rollup table in bounded chunks before a reconcile scan.
// cost: 1 state read + ≤ limit (max 1000) deletes + 1 scheduled chunk.
export const clearRollupsChunk = internalMutation({
	args: { generation: v.number(), chunkSize: v.optional(v.number()) },
	handler: async (ctx, args): Promise<ClearRollupsChunkResult> => {
		const state = await readSnapshotState(ctx.db);
		if (!state || state.status !== 'backfilling' || state.backfillGeneration !== args.generation) {
			return { aborted: true, doneClearing: false, deleted: 0 };
		}

		const limit = Math.max(1, Math.min(args.chunkSize ?? CLEAR_CHUNK_SIZE, 1000));
		const rows = await ctx.db.query('student_point_totals').take(limit);
		for (const row of rows) {
			await ctx.db.delete(row._id);
		}

		if (rows.length === limit) {
			if (!isTestRuntime) {
				await ctx.scheduler.runAfter(0, internal.board_snapshots.clearRollupsChunk, {
					generation: args.generation,
					chunkSize: args.chunkSize
				});
			}
			return { aborted: false, doneClearing: false, deleted: rows.length };
		}

		if (!isTestRuntime) {
			await ctx.scheduler.runAfter(0, internal.board_snapshots.reconcileEvaluationsChunk, {
				generation: args.generation,
				cursor: null
			});
		}
		return { aborted: false, doneClearing: true, deleted: rows.length };
	}
});

export type ReconcileChunkResult =
	| { aborted: true; isDone: false; retrying: false; processed: 0; nextCursor: null }
	| {
			aborted: false;
			isDone: boolean;
			retrying: boolean;
			nextGeneration?: number;
			processed: number;
			nextCursor: string | null;
	  };

// Rebuilds rollups from the evaluations table one bounded page at a time.
// cost: 1 state read + ≤ limit (max 1000) evaluations + ≤ limit student_point_totals
// indexed reads + ≤ limit writes + 1 scheduled chunk.
export const reconcileEvaluationsChunk = internalMutation({
	args: {
		generation: v.number(),
		cursor: v.union(v.string(), v.null()),
		chunkSize: v.optional(v.number())
	},
	handler: async (ctx, args): Promise<ReconcileChunkResult> => {
		const state = await readSnapshotState(ctx.db);
		if (!state || state.status !== 'backfilling' || state.backfillGeneration !== args.generation) {
			return { aborted: true, isDone: false, retrying: false, processed: 0, nextCursor: null };
		}

		const limit = Math.max(1, Math.min(args.chunkSize ?? RECONCILE_CHUNK_SIZE, 1000));
		const page = await ctx.db.query('evaluations').paginate({
			numItems: limit,
			cursor: args.cursor
		});

		const deltas: EvaluationDelta[] = page.page.map((ev) => ({
			studentId: ev.studentId,
			categoryId: ev.categoryId,
			delta: ev.value
		}));
		await applyDeltasToRollupRows(ctx.db, deltas);

		if (!page.isDone) {
			if (!isTestRuntime) {
				await ctx.scheduler.runAfter(0, internal.board_snapshots.reconcileEvaluationsChunk, {
					generation: args.generation,
					cursor: page.continueCursor,
					chunkSize: args.chunkSize
				});
			}
			return {
				aborted: false,
				isDone: false,
				retrying: false,
				processed: page.page.length,
				nextCursor: page.continueCursor
			};
		}

		if (state.lastEvalWriteAt > 0 && state.lastEvalWriteAt >= state.backfillStartedAt) {
			if (state.backfillRetries < MAX_BACKFILL_RETRIES) {
				const retry = await beginChunkedReconcile(ctx, { resetRetries: false });
				return {
					aborted: false,
					isDone: false,
					retrying: true,
					nextGeneration: retry.generation,
					processed: page.page.length,
					nextCursor: null
				};
			}
			console.warn(
				'[board_snapshots] Reconcile exceeded max overlap retries; marking ready and refreshing.'
			);
		}

		await ctx.db.patch(state._id, {
			status: 'ready',
			dirty: true,
			refreshScheduled: true,
			backfillRetries: 0
		});
		if (!isTestRuntime) {
			await ctx.scheduler.runAfter(0, internal.board_snapshots.refreshAll, { force: true });
		}
		return {
			aborted: false,
			isDone: true,
			retrying: false,
			processed: page.page.length,
			nextCursor: null
		};
	}
});

// Test/debug helper: current rollup coordination state without touching anything.
// cost: 1 indexed point read on `board_snapshot_state.by_key`.
export const getSnapshotState = internalQuery({
	args: {},
	handler: async (ctx): Promise<Doc<'board_snapshot_state'> | null> => readSnapshotState(ctx.db)
});

export type RecentActivityItem = {
	evaluationId: string;
	englishName: string;
	chineseName: string;
	house: string | null;
	classLabel: string | null;
	value: number;
	categoryName: string;
	timestamp: number;
};

/**
 * Lightweight live feed for the boards' activity overlay (ADR-0020): the last
 * 10 evaluations with names/labels attached.
 * Free-Quota Impact: 1 indexed take(10) on `evaluations.by_timestamp` + batch point-gets
 * for up to 10 students/categories + bounded `.take(100)` on `classes`.
 */
export const getRecentActivity = publicQuery({
	args: { displayToken: v.optional(v.string()) },
	handler: async (ctx, args): Promise<RecentActivityItem[]> => {
		await assertBoardViewer(ctx, args.displayToken);
		const recent = await ctx.db
			.query('evaluations')
			.withIndex('by_timestamp')
			.order('desc')
			.take(10);
		if (recent.length === 0) return [];

		const studentIds = [...new Set(recent.map((e) => e.studentId))];
		const categoryIds = [...new Set(recent.map((e) => e.categoryId))];
		const [studentDocs, categoryDocs, allClasses] = await Promise.all([
			Promise.all(studentIds.map((id) => ctx.db.get(id))),
			Promise.all(categoryIds.map((id) => ctx.db.get(id))),
			ctx.db.query('classes').take(100)
		]);
		const studentMap = new Map(studentDocs.filter((s) => s !== null).map((s) => [s._id, s]));
		const categoryMap = new Map(categoryDocs.filter((c) => c !== null).map((c) => [c._id, c]));
		const classMap = new Map(allClasses.map((c) => [c._id, c]));
		const gradeCounts = countClassesByGrade(allClasses);

		return recent.map((ev) => {
			const student = studentMap.get(ev.studentId);
			const cls = student?.classId ? classMap.get(student.classId) : undefined;
			return {
				evaluationId: ev._id,
				englishName: student?.englishName ?? 'Unknown',
				chineseName: student?.chineseName ?? '',
				house: student?.house ?? null,
				classLabel:
					cls !== undefined
						? getDisplayName(cls.grade, cls.class, gradeCounts.get(cls.grade) ?? 1)
						: null,
				value: ev.value,
				categoryName: categoryMap.get(ev.categoryId)?.name ?? 'Unknown',
				timestamp: ev.timestamp
			};
		});
	}
});
