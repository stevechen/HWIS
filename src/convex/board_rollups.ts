// Server-side leaderboard rollup orchestration (ADR-0020 amendment).
//
// Coordinates the coalesced 5-minute refresh, O(1) delta application, and
// chunked backfill/reconcile scheduling via `internal.board_snapshots.*` and
// `isTestRuntime`. Kept separate from `src/convex/shared/board_rollups.ts` so
// client-shared modules (`restore_plan.ts`) never pull server-only `auth` or
// `auth.config` into browser bundles.

import type { Id } from './_generated/dataModel';
import type { MutationCtx } from './_generated/server';
import { internal } from './_generated/api';
import { isTestRuntime } from './auth';
import {
	BOARD_REFRESH_COALESCE_MS,
	applyDeltasToRollupRows,
	getOrInitSnapshotState,
	type EvaluationDelta
} from './shared/board_rollups';

export * from './shared/board_rollups';

/**
 * Starts a fresh chunked reconcile generation. The scheduled clearing pass
 * bumps `backfillGeneration` so chunks from an older generation stop early.
 */
export async function beginChunkedReconcile(
	ctx: MutationCtx,
	options?: { resetRetries?: boolean }
): Promise<{ started: true; generation: number; scheduled: boolean }> {
	const state = await getOrInitSnapshotState(ctx.db);
	const generation = state.backfillGeneration + 1;

	await ctx.db.patch(state._id, {
		status: 'backfilling',
		backfillGeneration: generation,
		backfillStartedAt: Date.now(),
		lastEvalWriteAt: 0,
		backfillRetries: options?.resetRetries ? 0 : state.backfillRetries + 1,
		dirty: true,
		refreshScheduled: false
	});

	if (!isTestRuntime) {
		await ctx.scheduler.runAfter(0, internal.board_snapshots.clearRollupsChunk, { generation });
	}

	return { started: true, generation, scheduled: !isTestRuntime };
}

/**
 * Requests a board refresh, coalescing bursts of evaluation writes into one
 * scheduled `refreshAll`. Bootstraps the rollup backfill on first use.
 */
export async function requestBoardRefresh(
	ctx: MutationCtx,
	options?: { immediate?: boolean }
): Promise<'bootstrapping' | 'deferred' | 'scheduled_immediate' | 'scheduled' | 'coalesced'> {
	const state = await getOrInitSnapshotState(ctx.db);

	if (state.status === 'uninitialized') {
		await beginChunkedReconcile(ctx, { resetRetries: true });
		return 'bootstrapping';
	}

	if (state.status === 'backfilling') {
		if (!state.dirty) await ctx.db.patch(state._id, { dirty: true });
		return 'deferred';
	}

	if (options?.immediate) {
		await ctx.db.patch(state._id, { dirty: true, refreshScheduled: true });
		if (!isTestRuntime) {
			await ctx.scheduler.runAfter(0, internal.board_snapshots.refreshAll, { force: true });
		}
		return 'scheduled_immediate';
	}

	if (!state.refreshScheduled) {
		await ctx.db.patch(state._id, { dirty: true, refreshScheduled: true });
		if (!isTestRuntime) {
			await ctx.scheduler.runAfter(
				BOARD_REFRESH_COALESCE_MS,
				internal.board_snapshots.refreshAll,
				{}
			);
		}
		return 'scheduled';
	}

	if (!state.dirty) await ctx.db.patch(state._id, { dirty: true });
	return 'coalesced';
}

/**
 * Applies evaluation deltas and requests a refresh. While a backfill is
 * running the deltas are skipped — the backfill full-scan already covers them,
 * and `lastEvalWriteAt` lets the backfill restart if writes land after its
 * read window.
 */
export async function applyEvaluationDeltas(
	ctx: MutationCtx,
	deltas: ReadonlyArray<EvaluationDelta>
): Promise<void> {
	const nonZeroDeltas = deltas.filter((delta) => delta.delta !== 0);
	if (nonZeroDeltas.length === 0) return;

	const state = await getOrInitSnapshotState(ctx.db);
	if (state.status === 'ready') {
		await applyDeltasToRollupRows(ctx.db, nonZeroDeltas);
	} else if (state.status === 'backfilling') {
		await ctx.db.patch(state._id, { lastEvalWriteAt: Date.now(), dirty: true });
	}

	await requestBoardRefresh(ctx);
}

/** Drops one student's rollup row (student delete / unlink paths). */
export async function deleteStudentPointTotal(
	ctx: MutationCtx,
	studentId: Id<'students'>
): Promise<void> {
	const state = await getOrInitSnapshotState(ctx.db);
	if (state.status === 'ready') {
		const existing = await ctx.db
			.query('student_point_totals')
			.withIndex('by_studentId', (q) => q.eq('studentId', studentId))
			.first();
		if (existing) await ctx.db.delete(existing._id);
	} else if (state.status === 'backfilling') {
		await ctx.db.patch(state._id, { lastEvalWriteAt: Date.now(), dirty: true });
	}

	await requestBoardRefresh(ctx);
}

/** Schedules an immediate refresh when the rollups are already authoritative. */
export async function scheduleImmediateRefreshIfReady(ctx: MutationCtx): Promise<void> {
	const state = await getOrInitSnapshotState(ctx.db);
	if (state.status === 'ready') {
		await requestBoardRefresh(ctx, { immediate: true });
	}
}
