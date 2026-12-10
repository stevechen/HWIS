import { internalMutation, internalQuery, query } from './_generated/server';
import { v } from 'convex/values';
import { internal } from './_generated/api';
import type { QueryCtx } from './_generated/server';
import { assertBoardViewer, fetchClassStats, fetchHouseStats } from './students';
import { countClassesByGrade, getDisplayName } from './shared/class_roster';
import type { Id } from './_generated/dataModel';

/**
 * Precomputed leaderboard snapshots (ADR-0020). The public TV boards used to
 * call getPublicHouseStats/getPublicClassStats on every page load; each call
 * full-scanned `evaluations`, which burned the free-tier database I/O budget.
 * A 5-minute cron recomputes both boards into `leaderboard_snapshots` only
 * when evaluations actually changed (watermark check), and the boards read
 * the precomputed JSON instead. Until the first refresh runs, the public
 * queries fall back to the live computation so behavior is unchanged on deploy.
 */

export type BoardName = 'houses' | 'classes';

const boardValidator = v.union(v.literal('houses'), v.literal('classes'));

// Snapshot payloads mirror the live admin queries' return shapes; deriving the
// types from the fetch functions directly (not FunctionReturnType of the api
// entries) avoids a module cycle through the generated api.d.ts.
export type HousesStats = Awaited<ReturnType<typeof fetchHouseStats>>;
export type ClassStats = Awaited<ReturnType<typeof fetchClassStats>>;

// Cheap O(1) change detection. The watermark is the max of the latest
// evaluation timestamp and the latest audit-log timestamp. Audit logs cover
// every evaluation create/edit/delete, so this catches value edits and
// deletes of older rows that the evaluation timestamp alone would miss.
async function computeWatermark(ctx: QueryCtx): Promise<number> {
	const latestEval = await ctx.db
		.query('evaluations')
		.withIndex('by_timestamp')
		.order('desc')
		.take(1);
	const latestAudit = await ctx.db
		.query('audit_logs')
		.withIndex('by_timestamp')
		.order('desc')
		.take(1);
	return Math.max(
		latestEval.length > 0 ? latestEval[0].timestamp : 0,
		latestAudit.length > 0 ? latestAudit[0].timestamp : 0
	);
}

// Snapshot-first read with the live computation as a lazy fallback (fresh
// deploy, cron hasn't run yet). The fallback is a thunk so the heavy scan only
// happens when there is genuinely no snapshot row.
async function readSnapshot<T>(ctx: QueryCtx, board: BoardName, fallback: () => Promise<T>) {
	const snapshot = await ctx.db
		.query('leaderboard_snapshots')
		.withIndex('by_board', (q) => q.eq('board', board))
		.first();
	if (snapshot) return JSON.parse(snapshot.stats) as T;
	return fallback();
}

// `categories` feeds the boards' radar axes AND the `{#if categories.length > 0}`
// gate that decides whether RadarChart renders at all. The snapshot bakes the
// list in at compute time, but the watermark only moves on evaluation/audit
// writes — a snapshot computed before any category existed (or before a later
// category was added) would freeze the boards on a stale, possibly empty axis
// list indefinitely. `point_categories` is tiny (<100 rows), so read it live on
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
export const getHouseStats = query({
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
export const getClassStats = query({
	args: { displayToken: v.optional(v.string()) },
	handler: async (ctx, args): Promise<ClassStats> => {
		await assertBoardViewer(ctx, args.displayToken);
		const stats = await readSnapshot(ctx, 'classes', () => fetchClassStats(ctx));
		return { ...stats, categories: await liveCategoryNames(ctx) };
	}
});

// Test/debug helper: current watermark without touching anything.
export const currentWatermark = internalQuery({
	args: {},
	handler: async (ctx) => await computeWatermark(ctx)
});

export const refresh = internalMutation({
	args: { board: boardValidator, force: v.optional(v.boolean()) },
	handler: async (ctx, args) => {
		const watermark = await computeWatermark(ctx);
		const existing = await ctx.db
			.query('leaderboard_snapshots')
			.withIndex('by_board', (q) => q.eq('board', args.board))
			.first();
		if (!args.force && existing && existing.watermark === watermark) {
			return { skipped: true as const };
		}
		const stats = JSON.stringify(
			args.board === 'houses' ? await fetchHouseStats(ctx) : await fetchClassStats(ctx)
		);
		const generatedAt = Date.now();
		if (existing) {
			await ctx.db.patch(existing._id as Id<'leaderboard_snapshots'>, {
				stats,
				generatedAt,
				watermark
			});
		} else {
			await ctx.db.insert('leaderboard_snapshots', {
				board: args.board,
				stats,
				generatedAt,
				watermark
			});
		}
		return { skipped: false as const };
	}
});

export const refreshAll = internalMutation({
	args: { force: v.optional(v.boolean()) },
	handler: async (ctx, args) => {
		await ctx.scheduler.runAfter(0, internal.board_snapshots.refresh, {
			board: 'houses',
			force: args.force
		});
		await ctx.scheduler.runAfter(0, internal.board_snapshots.refresh, {
			board: 'classes',
			force: args.force
		});
	}
});

// Debounced event-driven refresh: evaluation mutations schedule this so the
// boards update within ~45s of a write instead of waiting for the cron.
// Overlapping schedules from write bursts are fine — the watermark check in
// `refresh` turns redundant runs into two indexed reads and no writes.
export const scheduleRefresh = internalMutation({
	args: {},
	handler: async (ctx) => {
		await ctx.scheduler.runAfter(45_000, internal.board_snapshots.refreshAll, {});
	}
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
export const getRecentActivity = query({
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
