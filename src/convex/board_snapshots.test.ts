/// <reference types="vite/client" />
import {
	convexTest,
	modules,
	mockAuthUser,
	seedUser,
	createStudentWithClass,
	type ConvexTestInstance
} from './test.setup';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { api, internal } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import schema from './schema';
import type { HouseName, HousesStats } from './shared/board_rollups';
import type { ReconcileChunkResult } from './board_snapshots';
import { buildSnapshot } from './shared/backup_snapshot';
import { applyRestore, type RestorePayload } from './shared/restore_plan';
import { runYearEndMigration } from './shared/migration_plan';

/**
 * Tests for the precomputed leaderboard snapshots (ADR-0020, amended for
 * incremental rollups). The boards read `leaderboard_snapshots` instead of
 * running the full evaluations aggregation on every page load. Evaluation
 * writes apply O(1) deltas to `student_point_totals`; a coalesced refresh
 * rebuilds both board payloads from those rollups; a chunked backfill /
 * reconcile keeps the rollups exact on deploy, restore, and weekly healing.
 */

function boardAdminAuth() {
	mockAuthUser({ authId: 'board-admin', name: 'Board Admin', role: 'admin', status: 'active' });
}

async function seedTeacher(t: ConvexTestInstance) {
	return seedUser(t, {
		authId: 'board-admin',
		name: 'Board Admin',
		role: 'admin',
		status: 'active'
	});
}

async function seedCategory(t: ConvexTestInstance, name: string): Promise<Id<'point_categories'>> {
	return t.run((ctx) => ctx.db.insert('point_categories', { name }));
}

async function seedEvaluation(
	t: ConvexTestInstance,
	params: {
		studentId: Id<'students'>;
		teacherId: Id<'users'>;
		categoryId: Id<'point_categories'>;
		value: number;
		timestamp?: number;
	}
): Promise<Id<'evaluations'>> {
	return t.run((ctx) =>
		ctx.db.insert('evaluations', {
			studentId: params.studentId,
			teacherId: params.teacherId,
			value: params.value,
			categoryId: params.categoryId,
			details: 'Board rollup test evaluation',
			timestamp: params.timestamp ?? Date.now(),
			semesterId: '2024-1'
		})
	);
}

async function seedHousedStudent(
	t: ConvexTestInstance,
	options: {
		englishName: string;
		chineseName: string;
		studentId: string;
		grade: number;
		classNum: string;
		status?: 'Enrolled' | 'Not Enrolled';
		house?: HouseName;
	}
): Promise<Id<'students'>> {
	const { studentId } = await createStudentWithClass(t, {
		englishName: options.englishName,
		chineseName: options.chineseName,
		studentId: options.studentId,
		grade: options.grade,
		classNum: options.classNum,
		status: options.status ?? 'Enrolled'
	});
	if (options.house) {
		await t.run((ctx) => ctx.db.patch(studentId, { house: options.house }));
	}
	return studentId;
}

async function snapshotState(t: ConvexTestInstance): Promise<Doc<'board_snapshot_state'>> {
	const state = await t.query(internal.board_snapshots.getSnapshotState, {});
	if (!state) throw new Error('board_snapshot_state row missing');
	return state;
}

async function rollupRows(t: ConvexTestInstance): Promise<Doc<'student_point_totals'>[]> {
	return t.run((ctx) => ctx.db.query('student_point_totals').collect());
}

async function rollupFor(
	t: ConvexTestInstance,
	studentId: Id<'students'>
): Promise<Doc<'student_point_totals'> | null> {
	return t.run((ctx) =>
		ctx.db
			.query('student_point_totals')
			.withIndex('by_studentId', (q) => q.eq('studentId', studentId))
			.first()
	);
}

/** Clears the rollup table in bounded chunks, as the production scheduler does. */
async function driveClearRollups(
	t: ConvexTestInstance,
	generation: number,
	chunkSize?: number
): Promise<void> {
	for (;;) {
		const result = await t.mutation(internal.board_snapshots.clearRollupsChunk, {
			generation,
			chunkSize
		});
		if (result.aborted) throw new Error(`clearRollupsChunk aborted for generation ${generation}`);
		if (result.doneClearing) return;
	}
}

/**
 * Drives a chunked reconcile generation to completion, following the retry
 * generation when an evaluation lands mid-backfill, then forces one refresh so
 * the snapshots reflect the finished rollups.
 */
async function driveReconcile(
	t: ConvexTestInstance,
	startGeneration: number,
	chunkSize?: number
): Promise<void> {
	let generation = startGeneration;

	for (;;) {
		await driveClearRollups(t, generation, chunkSize);

		let cursor: string | null = null;
		let nextGeneration: number | null = null;

		for (;;) {
			const chunk: ReconcileChunkResult = await t.mutation(
				internal.board_snapshots.reconcileEvaluationsChunk,
				{
					generation,
					cursor,
					chunkSize
				}
			);
			if (chunk.aborted) {
				throw new Error(`reconcileEvaluationsChunk aborted for generation ${generation}`);
			}
			if (chunk.isDone) break;
			if (chunk.retrying) {
				if (chunk.nextGeneration === undefined) {
					throw new Error('retrying reconcile chunk did not report nextGeneration');
				}
				nextGeneration = chunk.nextGeneration;
				break;
			}
			cursor = chunk.nextCursor;
		}

		if (nextGeneration === null) break;
		generation = nextGeneration;
	}

	await t.mutation(internal.board_snapshots.refreshAll, { force: true });
}

async function runFullReconcile(t: ConvexTestInstance, chunkSize?: number): Promise<void> {
	const { generation } = await t.mutation(internal.board_snapshots.startReconcile, {});
	await driveReconcile(t, generation, chunkSize);
}

/** The stored snapshots must be byte-identical to the live admin aggregation. */
async function expectBoardsMatchLive(t: ConvexTestInstance): Promise<void> {
	const [houseSnapshot, houseLive, classSnapshot, classLive] = await Promise.all([
		t.query(api.board_snapshots.getHouseStats, {}),
		t.query(api.students.getHouseStats, {}),
		t.query(api.board_snapshots.getClassStats, {}),
		t.query(api.students.getClassStats, {})
	]);
	expect(houseSnapshot).toEqual(houseLive);
	expect(classSnapshot).toEqual(classLive);
}

describe('board_snapshots', () => {
	beforeEach(() => boardAdminAuth());
	afterEach(() => vi.restoreAllMocks());

	it('falls back to live computation and omits the retired recent fields when no snapshot exists yet', async () => {
		const t = await convexTest(schema, modules);
		const teacherId = await seedTeacher(t);
		const studentId = await seedHousedStudent(t, {
			englishName: 'Snap One',
			chineseName: '快照一',
			studentId: '7100001',
			grade: 10,
			classNum: '1',
			house: 'Heracles'
		});
		const categoryId = await seedCategory(t, 'Academic');
		await seedEvaluation(t, { studentId, teacherId, categoryId, value: 7 });

		const classStats = await t.query(api.board_snapshots.getClassStats, {});
		const cls = classStats.classes.find((c) => c.studentCount > 0);
		expect(cls?.totalPoints).toBe(7);

		const houseStats = await t.query(api.board_snapshots.getHouseStats, {});
		expect(houseStats.houses.find((h) => h.house === 'Heracles')?.totalPoints).toBe(7);

		// The 30-day "recent" dimension was removed with the rollup amendment;
		// no read path may reintroduce it.
		expect('recentRanking' in houseStats).toBe(false);
		const firstHouse = houseStats.houses[0];
		expect('recentTotalPoints' in firstHouse).toBe(false);
		expect('recentPointsByCategory' in firstHouse).toBe(false);
		expect('topContributorsRecent' in firstHouse).toBe(false);
		expect('recentRank' in firstHouse).toBe(false);

		// No snapshot row should have been written by the read path.
		const rows = await t.run((ctx) => ctx.db.query('leaderboard_snapshots').collect());
		expect(rows).toHaveLength(0);
	});

	it('serves live category names even when the stored snapshot predates them', async () => {
		const t = await convexTest(schema, modules);
		await seedTeacher(t);
		// A snapshot computed while point_categories was empty freezes an empty
		// axis list in its payload; category-only writes never move the
		// watermark, so the boards would otherwise stay on that stale list
		// forever — and the UI gates the radar charts on it.
		await t.run(async (ctx) => {
			await ctx.db.insert('leaderboard_snapshots', {
				board: 'houses',
				stats: JSON.stringify({
					houses: [],
					ranking: [],
					categories: []
				}),
				generatedAt: Date.now(),
				watermark: 0
			});
			await ctx.db.insert('leaderboard_snapshots', {
				board: 'classes',
				stats: JSON.stringify({ classes: [], categories: [] }),
				generatedAt: Date.now(),
				watermark: 0
			});
			await ctx.db.insert('point_categories', { name: 'Kindness' });
		});

		const houseStats = await t.query(api.board_snapshots.getHouseStats, {});
		expect(houseStats.categories).toEqual(['Kindness']);

		const classStats = await t.query(api.board_snapshots.getClassStats, {});
		expect(classStats.categories).toEqual(['Kindness']);
	});

	it('builds both boards from student_point_totals in one refreshAll and skips when clean', async () => {
		const t = await convexTest(schema, modules);
		const teacherId = await seedTeacher(t);

		const academic = await seedCategory(t, 'Academic');
		const service = await seedCategory(t, 'Service');

		const heraStudent = await seedHousedStudent(t, {
			englishName: 'Hera One',
			chineseName: '希一',
			studentId: '7200001',
			grade: 10,
			classNum: '1',
			house: 'Heracles'
		});
		const wukongStudent = await seedHousedStudent(t, {
			englishName: 'Wuk Two',
			chineseName: '悟二',
			studentId: '7200002',
			grade: 10,
			classNum: '2',
			house: 'Wukong'
		});
		// Not Enrolled students still count toward house totals (the live house
		// query has never filtered by status) but not class totals.
		const setnaStudent = await seedHousedStudent(t, {
			englishName: 'Set Three',
			chineseName: '賽三',
			studentId: '7200003',
			grade: 11,
			classNum: '1',
			status: 'Not Enrolled',
			house: 'Setna'
		});

		await seedEvaluation(t, {
			studentId: heraStudent,
			teacherId,
			categoryId: academic,
			value: 5
		});
		await seedEvaluation(t, {
			studentId: heraStudent,
			teacherId,
			categoryId: service,
			value: 2
		});
		await seedEvaluation(t, {
			studentId: wukongStudent,
			teacherId,
			categoryId: academic,
			value: 3
		});
		await seedEvaluation(t, {
			studentId: setnaStudent,
			teacherId,
			categoryId: academic,
			value: 1
		});
		await t.run((ctx) =>
			ctx.db.insert('house_events', {
				title: 'Sports Day',
				startDate: Date.now(),
				endDate: Date.now() + 86_400_000,
				housePoints: { Heracles: 4 }
			})
		);

		await runFullReconcile(t);

		await expectBoardsMatchLive(t);
		expect((await rollupFor(t, heraStudent))?.totalPoints).toBe(7);

		// Unchanged data → the coalesced refresh is a no-op (no quota spent).
		const second = await t.mutation(internal.board_snapshots.refreshAll, {});
		expect(second).toEqual({ skipped: true, reason: 'clean' });

		// Tamper with the stored class payload to prove force actually heals it.
		await t.run(async (ctx) => {
			const rows = await ctx.db.query('leaderboard_snapshots').collect();
			const row = rows.find((candidate) => candidate.board === 'classes');
			if (!row) throw new Error('classes snapshot missing');
			await ctx.db.patch(row._id, { stats: JSON.stringify({ corrupted: true }) });
		});

		const forced = await t.mutation(internal.board_snapshots.refreshAll, { force: true });
		expect(forced).toEqual({ skipped: false });

		await expectBoardsMatchLive(t);
	});

	it('keeps incremental deltas exact across create, update, updateMany, remove, removeMany', async () => {
		const t = await convexTest(schema, modules);
		const _teacherId = await seedTeacher(t);
		const academic = await seedCategory(t, 'Academic');
		const service = await seedCategory(t, 'Service');
		const firstStudent = await seedHousedStudent(t, {
			englishName: 'Delta One',
			chineseName: '增量一',
			studentId: '7300001',
			grade: 10,
			classNum: '1',
			house: 'Heracles'
		});
		const secondStudent = await seedHousedStudent(t, {
			englishName: 'Delta Two',
			chineseName: '增量二',
			studentId: '7300002',
			grade: 10,
			classNum: '2',
			house: 'Wukong'
		});

		await runFullReconcile(t);

		const created = await t.mutation(api.evaluations.create, {
			studentIds: [firstStudent, secondStudent],
			value: 5,
			categoryId: academic,
			details: 'Incremental delta test',
			semesterId: '2024-1'
		});
		expect(created).toHaveLength(2);
		const firstEvaluationId = created[0] as Id<'evaluations'>;
		const secondEvaluationId = created[1] as Id<'evaluations'>;

		expect(await t.mutation(internal.board_snapshots.refreshAll, {})).toEqual({ skipped: false });
		await expectBoardsMatchLive(t);

		// (a) details-only edit moves no points: the state stays clean.
		await t.mutation(api.evaluations.update, {
			id: firstEvaluationId,
			details: 'Details-only edit'
		});
		const cleanState = await snapshotState(t);
		expect(cleanState.dirty).toBe(false);
		expect(cleanState.refreshScheduled).toBe(false);
		expect(await t.mutation(internal.board_snapshots.refreshAll, {})).toEqual({
			skipped: true,
			reason: 'clean'
		});

		// (b) value-only edit.
		await t.mutation(api.evaluations.update, { id: firstEvaluationId, value: 8 });
		expect(await t.mutation(internal.board_snapshots.refreshAll, {})).toEqual({ skipped: false });
		await expectBoardsMatchLive(t);
		expect((await rollupFor(t, firstStudent))?.totalPoints).toBe(8);

		// (c) category-only edit: the old category disappears from the rollup.
		await t.mutation(api.evaluations.update, {
			id: firstEvaluationId,
			categoryId: service
		});
		expect(await t.mutation(internal.board_snapshots.refreshAll, {})).toEqual({ skipped: false });
		await expectBoardsMatchLive(t);
		const categoryOnlyRollup = await rollupFor(t, firstStudent);
		expect(categoryOnlyRollup?.pointsByCategory[service]).toBe(8);
		expect(categoryOnlyRollup?.pointsByCategory[academic]).toBeUndefined();

		// (d) value + category edit.
		await t.mutation(api.evaluations.update, {
			id: secondEvaluationId,
			value: 2,
			categoryId: service
		});
		expect(await t.mutation(internal.board_snapshots.refreshAll, {})).toEqual({ skipped: false });
		await expectBoardsMatchLive(t);

		// updateMany.
		await t.mutation(api.evaluations.updateMany, {
			ids: [firstEvaluationId, secondEvaluationId],
			value: 4
		});
		expect(await t.mutation(internal.board_snapshots.refreshAll, {})).toEqual({ skipped: false });
		await expectBoardsMatchLive(t);

		// remove: the now-zero rollup row is deleted cleanly.
		await t.mutation(api.evaluations.remove, { id: firstEvaluationId });
		expect(await t.mutation(internal.board_snapshots.refreshAll, {})).toEqual({ skipped: false });
		await expectBoardsMatchLive(t);
		expect(await rollupFor(t, firstStudent)).toBeNull();

		// removeMany: the table drains to empty.
		await t.mutation(api.evaluations.removeMany, { ids: [secondEvaluationId] });
		expect(await t.mutation(internal.board_snapshots.refreshAll, {})).toEqual({ skipped: false });
		await expectBoardsMatchLive(t);
		expect(await rollupRows(t)).toHaveLength(0);
	});

	it('keeps rollups and snapshots exact across cascade deletes and non-evaluation edits', async () => {
		const t = await convexTest(schema, modules);
		const teacherId = await seedTeacher(t);
		const academic = await seedCategory(t, 'Academic');
		const firstStudent = await seedHousedStudent(t, {
			englishName: 'Cascade One',
			chineseName: '串接一',
			studentId: '7400001',
			grade: 10,
			classNum: '1',
			house: 'Heracles'
		});
		const secondStudent = await seedHousedStudent(t, {
			englishName: 'Cascade Two',
			chineseName: '串接二',
			studentId: '7400002',
			grade: 10,
			classNum: '2',
			house: 'Wukong'
		});
		await seedEvaluation(t, {
			studentId: firstStudent,
			teacherId,
			categoryId: academic,
			value: 6
		});
		await seedEvaluation(t, {
			studentId: secondStudent,
			teacherId,
			categoryId: academic,
			value: 4
		});

		await runFullReconcile(t);
		await expectBoardsMatchLive(t);

		// Student cascade: the rollup row and the evaluations both go.
		await t.mutation(api.students.removeWithCascade, { id: secondStudent });
		expect(await t.mutation(internal.board_snapshots.refreshAll, {})).toEqual({ skipped: false });
		await expectBoardsMatchLive(t);
		expect(await rollupFor(t, secondStudent)).toBeNull();
		const secondStudentEvaluations = await t.run((ctx) =>
			ctx.db
				.query('evaluations')
				.withIndex('by_studentId', (q) => q.eq('studentId', secondStudent))
				.collect()
		);
		expect(secondStudentEvaluations).toHaveLength(0);

		// Category cascade: the evaluations are removed with negative deltas.
		await t.mutation(api.categories.remove, { id: academic });
		expect(await t.mutation(internal.board_snapshots.refreshAll, {})).toEqual({ skipped: false });
		await expectBoardsMatchLive(t);
		expect(await rollupRows(t)).toHaveLength(0);

		// Non-evaluation mutations must dirty the state so refreshAll recomputes.
		const eventId = await t.mutation(api.houseEvents.create, {
			title: 'Sports Day',
			startDate: Date.now(),
			endDate: Date.now() + 86_400_000,
			housePoints: { Heracles: 3 }
		});
		expect(await t.mutation(internal.board_snapshots.refreshAll, {})).toEqual({ skipped: false });
		await expectBoardsMatchLive(t);

		await t.mutation(api.houseEvents.update, { id: eventId, housePoints: { Wukong: 2 } });
		expect(await t.mutation(internal.board_snapshots.refreshAll, {})).toEqual({ skipped: false });
		await expectBoardsMatchLive(t);

		await t.mutation(api.houseEvents.remove, { id: eventId });
		expect(await t.mutation(internal.board_snapshots.refreshAll, {})).toEqual({ skipped: false });
		await expectBoardsMatchLive(t);

		await t.mutation(api.students.assignHouse, { studentId: firstStudent, house: 'Setna' });
		expect(await t.mutation(internal.board_snapshots.refreshAll, {})).toEqual({ skipped: false });
		await expectBoardsMatchLive(t);

		await t.mutation(api.students.changeStatus, {
			id: firstStudent,
			status: 'Not Enrolled'
		});
		expect(await t.mutation(internal.board_snapshots.refreshAll, {})).toEqual({ skipped: false });
		await expectBoardsMatchLive(t);

		const targetClassId = await t.run((ctx) => ctx.db.insert('classes', { grade: 10, class: '3' }));
		await t.mutation(api.classes.moveStudent, {
			studentId: firstStudent,
			targetClassId
		});
		expect(await t.mutation(internal.board_snapshots.refreshAll, {})).toEqual({ skipped: false });
		await expectBoardsMatchLive(t);

		const renamedCategory = await seedCategory(t, 'Housekeeping');
		await t.mutation(api.categories.update, {
			id: renamedCategory,
			name: 'Housekeeping Renamed'
		});
		expect(await t.mutation(internal.board_snapshots.refreshAll, {})).toEqual({ skipped: false });
		await expectBoardsMatchLive(t);
	});

	it('coalesces evaluation writes and ignores unrelated audit log rows', async () => {
		const t = await convexTest(schema, modules);
		const teacherId = await seedTeacher(t);
		const academic = await seedCategory(t, 'Academic');
		const studentId = await seedHousedStudent(t, {
			englishName: 'Coalesce One',
			chineseName: '合併一',
			studentId: '7500001',
			grade: 10,
			classNum: '1',
			house: 'Heracles'
		});

		await runFullReconcile(t);

		let state = await snapshotState(t);
		expect(state.dirty).toBe(false);
		expect(state.refreshScheduled).toBe(false);

		await t.mutation(api.evaluations.create, {
			studentIds: [studentId],
			value: 5,
			categoryId: academic,
			details: 'First write',
			semesterId: '2024-1'
		});
		state = await snapshotState(t);
		expect(state.dirty).toBe(true);
		expect(state.refreshScheduled).toBe(true);

		// A second write inside the coalescing window keeps the same single
		// scheduled refresh instead of queueing another one.
		await t.mutation(api.evaluations.create, {
			studentIds: [studentId],
			value: 2,
			categoryId: academic,
			details: 'Second write',
			semesterId: '2024-1'
		});
		state = await snapshotState(t);
		expect(state.dirty).toBe(true);
		expect(state.refreshScheduled).toBe(true);

		expect(await t.mutation(internal.board_snapshots.refreshAll, {})).toEqual({ skipped: false });
		state = await snapshotState(t);
		expect(state.dirty).toBe(false);
		expect(state.refreshScheduled).toBe(false);

		// An audit row for a table the boards never read must not dirty them.
		await t.run((ctx) =>
			ctx.db.insert('audit_logs', {
				action: 'update_slideshow_playlist',
				performerId: teacherId,
				targetTable: 'slideshow_playlists',
				targetId: 'playlist-1',
				oldValue: null,
				newValue: { name: 'Morning' },
				timestamp: Date.now() + 1000
			})
		);

		state = await snapshotState(t);
		expect(state.dirty).toBe(false);
		expect(state.refreshScheduled).toBe(false);
		expect(await t.mutation(internal.board_snapshots.refreshAll, {})).toEqual({
			skipped: true,
			reason: 'clean'
		});
	});

	it('auto-bootstraps on uninitialized without blanking existing snapshots until the chunked backfill finishes', async () => {
		const t = await convexTest(schema, modules);
		const teacherId = await seedTeacher(t);
		const academic = await seedCategory(t, 'Academic');
		const firstStudent = await seedHousedStudent(t, {
			englishName: 'Boot One',
			chineseName: '啟動一',
			studentId: '7600001',
			grade: 10,
			classNum: '1',
			house: 'Heracles'
		});
		const secondStudent = await seedHousedStudent(t, {
			englishName: 'Boot Two',
			chineseName: '啟動二',
			studentId: '7600002',
			grade: 10,
			classNum: '2',
			house: 'Wukong'
		});
		for (const value of [1, 2, 3, 4, 5]) {
			await seedEvaluation(t, {
				studentId: value % 2 === 0 ? secondStudent : firstStudent,
				teacherId,
				categoryId: academic,
				value,
				timestamp: Date.now() + value
			});
		}

		await t.run(async (ctx) => {
			await ctx.db.insert('leaderboard_snapshots', {
				board: 'houses',
				stats: JSON.stringify({ houses: [{ totalPoints: 99 }], ranking: [], categories: [] }),
				generatedAt: 1,
				watermark: 0
			});
			await ctx.db.insert('leaderboard_snapshots', {
				board: 'classes',
				stats: JSON.stringify({ classes: [{ totalPoints: 99 }], categories: [] }),
				generatedAt: 1,
				watermark: 0
			});
			await ctx.db.insert('board_snapshot_state', {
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
		});

		await t.mutation(api.evaluations.create, {
			studentIds: [firstStudent],
			value: 6,
			categoryId: academic,
			details: 'Bootstrap write',
			semesterId: '2024-1'
		});

		const bootstrapping = await snapshotState(t);
		expect(bootstrapping.status).toBe('backfilling');

		// Existing snapshots are served untouched until the backfill finishes —
		// no 0-point flash on the boards.
		const existing = await t.run((ctx) => ctx.db.query('leaderboard_snapshots').collect());
		const housesSnapshot = existing.find((row) => row.board === 'houses');
		const classesSnapshot = existing.find((row) => row.board === 'classes');
		if (!housesSnapshot || !classesSnapshot) throw new Error('seed snapshots missing');
		const housesPayload = JSON.parse(housesSnapshot.stats) as HousesStats;
		expect(housesPayload.houses[0].totalPoints).toBe(99);
		expect(JSON.parse(classesSnapshot.stats)).toMatchObject({
			classes: [{ totalPoints: 99 }]
		});

		expect(await t.mutation(internal.board_snapshots.refreshAll, {})).toEqual({
			skipped: true,
			reason: 'backfilling'
		});

		// Chunk size 2 forces the clearing and scan passes across many pages.
		await driveReconcile(t, bootstrapping.backfillGeneration, 2);

		const ready = await snapshotState(t);
		expect(ready.status).toBe('ready');
		expect(ready.dirty).toBe(false);

		await expectBoardsMatchLive(t);

		const healed = await t.run((ctx) => ctx.db.query('leaderboard_snapshots').collect());
		const healedHouses = healed.find((row) => row.board === 'houses');
		if (!healedHouses) throw new Error('houses snapshot missing after reconcile');
		const healedPayload = JSON.parse(healedHouses.stats) as HousesStats;
		expect(healedPayload.houses[0].totalPoints).not.toBe(99);
	});

	it('retries when evaluations land mid-backfill and aborts stale generations', async () => {
		const t = await convexTest(schema, modules);
		const teacherId = await seedTeacher(t);
		const academic = await seedCategory(t, 'Academic');
		const studentId = await seedHousedStudent(t, {
			englishName: 'Retry One',
			chineseName: '重試一',
			studentId: '7700001',
			grade: 10,
			classNum: '1',
			house: 'Heracles'
		});
		for (const value of [2, 3, 4]) {
			await seedEvaluation(t, { studentId, teacherId, categoryId: academic, value });
		}

		const started = await t.mutation(internal.board_snapshots.startReconcile, {});
		expect(started).toMatchObject({ started: true, generation: 1 });

		const staleClear = await t.mutation(internal.board_snapshots.clearRollupsChunk, {
			generation: 999
		});
		expect(staleClear).toEqual({ aborted: true, doneClearing: false, deleted: 0 });

		const staleReconcile = await t.mutation(internal.board_snapshots.reconcileEvaluationsChunk, {
			generation: 999,
			cursor: null
		});
		expect(staleReconcile).toEqual({
			aborted: true,
			isDone: false,
			retrying: false,
			processed: 0,
			nextCursor: null
		});

		const cleared = await t.mutation(internal.board_snapshots.clearRollupsChunk, {
			generation: 1
		});
		expect(cleared).toMatchObject({ aborted: false, doneClearing: true });

		// A concurrent write while backfilling must NOT touch the rollups.
		await t.mutation(api.evaluations.create, {
			studentIds: [studentId],
			value: 5,
			categoryId: academic,
			details: 'Concurrent write',
			semesterId: '2024-1'
		});
		const midBackfill = await snapshotState(t);
		expect(midBackfill.status).toBe('backfilling');
		expect(midBackfill.lastEvalWriteAt).toBeGreaterThan(0);
		expect(await rollupRows(t)).toHaveLength(0);

		// Page through generation 1 (chunk size 2). The final page notices the
		// overlapping write and hands off to generation 2.
		let cursor: string | null = null;
		let finalChunk: ReconcileChunkResult | null = null;
		for (;;) {
			const chunk: ReconcileChunkResult = await t.mutation(
				internal.board_snapshots.reconcileEvaluationsChunk,
				{
					generation: 1,
					cursor,
					chunkSize: 2
				}
			);
			if (chunk.aborted) throw new Error('generation 1 aborted unexpectedly');
			finalChunk = chunk;
			if (chunk.isDone || chunk.retrying) break;
			cursor = chunk.nextCursor;
		}
		expect(finalChunk).toMatchObject({
			aborted: false,
			isDone: false,
			retrying: true,
			nextGeneration: 2
		});

		// The old generation is now stale.
		const staleAfterRetry = await t.mutation(internal.board_snapshots.clearRollupsChunk, {
			generation: 1
		});
		expect(staleAfterRetry).toEqual({ aborted: true, doneClearing: false, deleted: 0 });
		const staleReconcileAfterRetry = await t.mutation(
			internal.board_snapshots.reconcileEvaluationsChunk,
			{ generation: 1, cursor: null }
		);
		expect(staleReconcileAfterRetry).toEqual({
			aborted: true,
			isDone: false,
			retrying: false,
			processed: 0,
			nextCursor: null
		});

		await driveReconcile(t, 2, 2);

		await expectBoardsMatchLive(t);
		// No double counting: 2 + 3 + 4 + 5, with the concurrent write included.
		expect((await rollupFor(t, studentId))?.totalPoints).toBe(14);
	});

	it('excludes rollups from backups, resets them on restore, and clears them on year-end migration', async () => {
		const t = await convexTest(schema, modules);
		const teacherId = await seedTeacher(t);
		const academic = await seedCategory(t, 'Academic');
		const studentId = await seedHousedStudent(t, {
			englishName: 'Backup One',
			chineseName: '備份一',
			studentId: '7800001',
			grade: 10,
			classNum: '1',
			house: 'Heracles'
		});
		await seedEvaluation(t, { studentId, teacherId, categoryId: academic, value: 5 });

		await runFullReconcile(t);

		const snapshot = await t.run((ctx) => buildSnapshot(ctx, 'international'));
		expect('studentPointTotals' in snapshot).toBe(false);

		const restored = JSON.parse(JSON.stringify(snapshot)) as RestorePayload;
		await t.run((ctx) => applyRestore(ctx, restored));

		expect(await rollupRows(t)).toHaveLength(0);
		expect((await snapshotState(t)).status).toBe('uninitialized');

		await runFullReconcile(t);
		expect((await snapshotState(t)).status).toBe('ready');

		await t.run((ctx) => runYearEndMigration(ctx, {}));

		expect(await rollupRows(t)).toHaveLength(0);
		const migrated = await snapshotState(t);
		expect(migrated.status).toBe('ready');
		expect(migrated.dirty).toBe(true);
	});

	it('getRecentActivity enriches the latest evaluations with names and labels', async () => {
		const t = await convexTest(schema, modules);
		const teacherId = await seedTeacher(t);
		const studentId = await seedHousedStudent(t, {
			englishName: 'Feed One',
			chineseName: '互動一',
			studentId: '7100007',
			grade: 9,
			classNum: '1',
			house: 'Heracles'
		});
		const categoryId = await seedCategory(t, 'Kindness');
		const baseTimestamp = Date.now();
		await seedEvaluation(t, {
			studentId,
			teacherId,
			categoryId,
			value: 5,
			timestamp: baseTimestamp
		});
		await seedEvaluation(t, {
			studentId,
			teacherId,
			categoryId,
			value: -2,
			timestamp: baseTimestamp - 1000
		});

		const activity = await t.query(api.board_snapshots.getRecentActivity, {});
		expect(activity).toHaveLength(2);
		expect(activity[0].value).toBe(5); // newest first
		expect(activity[0].englishName).toBe('Feed One');
		expect(activity[0].chineseName).toBe('互動一');
		expect(activity[0].categoryName).toBe('Kindness');
		expect(activity[0].house).toBe('Heracles');
		expect(activity[0].classLabel).toBeTruthy();
	});

	it('renders a conflicting default class explicitly instead of a bare grade', async () => {
		const t = await convexTest(schema, modules);
		await seedTeacher(t);

		await createStudentWithClass(t, {
			englishName: 'Ten One',
			chineseName: '十一直一',
			studentId: '7001001',
			grade: 10,
			classNum: '1',
			status: 'Enrolled'
		});
		await createStudentWithClass(t, {
			englishName: 'Ten Two',
			chineseName: '十一直二',
			studentId: '7001002',
			grade: 10,
			classNum: '2',
			status: 'Enrolled'
		});
		await createStudentWithClass(t, {
			englishName: 'Ten Stray',
			chineseName: '十零散',
			studentId: '7001003',
			grade: 10,
			classNum: 'default',
			status: 'Enrolled'
		});

		const stats = await t.query(api.board_snapshots.getClassStats, {});
		const names = stats.classes.filter((c) => c.grade === 10).map((c) => c.displayName);

		expect(names).toContain('10-1');
		expect(names).toContain('10-2');
		expect(names).toContain('10-default');
		expect(names).not.toContain('10');
	});

	it('renders a lone default class as just the grade', async () => {
		const t = await convexTest(schema, modules);
		await seedTeacher(t);

		await createStudentWithClass(t, {
			englishName: 'Nine Solo',
			chineseName: '九單',
			studentId: '7002001',
			grade: 9,
			classNum: 'default',
			status: 'Enrolled'
		});

		const stats = await t.query(api.board_snapshots.getClassStats, {});
		const names = stats.classes.filter((c) => c.grade === 9).map((c) => c.displayName);

		expect(names).toContain('9');
	});
});
