import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { convexTest, mockAuthUser, modules, seedEslStaff } from '../test.setup';
import { api, internal } from '../_generated/api';
import schema from '../schema';
import type { Id } from '../_generated/dataModel';
import { buildSnapshot } from '../shared/backup_snapshot';
import { applyEslRestore } from '../shared/restore_plan';

const YEAR = '2025-2026';

async function setupSeatingWorld() {
	const t = await convexTest(schema, modules);
	await seedEslStaff(t, { authId: 'esl-admin', eslRole: 'admin' });
	const teacherId = await seedEslStaff(t, {
		authId: 'esl-teacher',
		eslRole: 'teacher',
		signIn: false
	});
	const otherId = await seedEslStaff(t, {
		authId: 'esl-other',
		eslRole: 'teacher',
		signIn: false
	});

	const semesterId = await t.mutation(api.esl.semesters.create, {
		year: YEAR,
		term: 'S1',
		startDate: '2025-09-01',
		eslRoomLimit: 'E'
	});

	const { cohortId, classIds } = await t.mutation(api.esl.cohorts.create, {
		year: YEAR,
		grade: 8,
		level: 'Elementary',
		classNumber: '1'
	});
	const [clilId, commId] = classIds;

	const { cohortId: otherCohortId } = await t.mutation(api.esl.cohorts.create, {
		year: YEAR,
		grade: 8,
		level: 'Intermediate',
		classNumber: '1'
	});

	await t.mutation(api.esl.classes.assignTeacher, { id: clilId, teacherId });
	await t.mutation(api.esl.classes.assignTeacher, { id: commId, teacherId: otherId });

	const studentIds: Id<'esl_students'>[] = [];
	for (const [idx, englishName, chineseName] of [
		['100001', 'Alice', '陳愛麗'],
		['100002', 'Bob', '林鮑伯'],
		['100003', 'Charlie', '王查理']
	] as const) {
		const id = await t.run(async (ctx) =>
			ctx.db.insert('esl_students', {
				cohortId,
				englishName,
				chineseName,
				schoolStudentId: idx,
				chineseClass: '01',
				status: 'active',
				enrolledAt: Date.now()
			})
		);
		studentIds.push(id);
	}

	const foreignStudentId = await t.run(async (ctx) =>
		ctx.db.insert('esl_students', {
			cohortId: otherCohortId,
			englishName: 'Foreign',
			chineseName: '外班生',
			schoolStudentId: '200001',
			chineseClass: '02',
			status: 'active',
			enrolledAt: Date.now()
		})
	);

	return {
		t,
		teacherId,
		otherId,
		semesterId,
		cohortId,
		clilId,
		commId,
		studentIds,
		foreignStudentId
	};
}

describe('esl/seating', () => {
	afterEach(() => vi.restoreAllMocks());

	it('lets assigned teacher create, rename, duplicate, switch active, and delete charts', async () => {
		const { t, clilId, studentIds } = await setupSeatingWorld();
		mockAuthUser({ authId: 'esl-teacher' });

		const firstId = await t.mutation(api.esl.seating.createChart, {
			classId: clilId,
			name: 'Block 1 Regular',
			seats: [
				{ seatId: 'r0c0', studentId: studentIds[0], x: 0, y: 0 },
				{ seatId: 'r0c1', studentId: studentIds[1], x: 1, y: 0 }
			]
		});

		let workspace = await t.query(api.esl.seating.getWorkspace, { classId: clilId });
		expect(workspace?.canEdit).toBe(true);
		expect(workspace?.charts).toHaveLength(1);
		expect(workspace?.charts[0]._id).toBe(firstId);
		expect(workspace?.charts[0].isActive).toBe(true);

		const secondId = await t.mutation(api.esl.seating.createChart, {
			classId: clilId,
			name: 'Block 2 Exam',
			seats: [{ seatId: 'r0c2', studentId: studentIds[2], x: 2, y: 0 }],
			setActive: true
		});

		workspace = await t.query(api.esl.seating.getWorkspace, { classId: clilId });
		expect(workspace?.charts).toHaveLength(2);
		expect(workspace?.charts.find((c) => c._id === secondId)?.isActive).toBe(true);
		expect(workspace?.charts.find((c) => c._id === firstId)?.isActive).toBe(false);

		const copyId = await t.mutation(api.esl.seating.duplicateChart, {
			chartId: secondId,
			name: 'Block 2 Backup'
		});
		expect(copyId).toBeDefined();

		await t.mutation(api.esl.seating.updateChart, {
			chartId: firstId,
			name: 'Block 1 Renamed'
		});
		await t.mutation(api.esl.seating.setActiveChart, { chartId: firstId });

		workspace = await t.query(api.esl.seating.getWorkspace, { classId: clilId });
		expect(workspace?.charts.find((c) => c._id === firstId)?.name).toBe('Block 1 Renamed');
		expect(workspace?.charts.find((c) => c._id === firstId)?.isActive).toBe(true);

		// Deleting active chart promotes the most recently updated sibling.
		await t.mutation(api.esl.seating.deleteChart, { chartId: firstId });
		workspace = await t.query(api.esl.seating.getWorkspace, { classId: clilId });
		expect(workspace?.charts).toHaveLength(2);
		expect(workspace?.charts.some((c) => c.isActive)).toBe(true);
	});

	it('enforces permissions: assigned teacher + ESL admin edit, other staff read-only, archived read-only', async () => {
		const { t, clilId, studentIds } = await setupSeatingWorld();

		// Other ESL staff can read workspace read-only, but cannot create or mutate.
		mockAuthUser({ authId: 'esl-other' });
		const otherWorkspace = await t.query(api.esl.seating.getWorkspace, { classId: clilId });
		expect(otherWorkspace?.canEdit).toBe(false);

		await expect(
			t.mutation(api.esl.seating.createChart, {
				classId: clilId,
				name: 'Unauthorized',
				seats: []
			})
		).rejects.toThrow(/Forbidden/i);

		// ESL admin can edit any active class.
		mockAuthUser({ authId: 'esl-admin' });
		const chartId = await t.mutation(api.esl.seating.createChart, {
			classId: clilId,
			name: 'Admin Created',
			seats: [{ seatId: 'r0c0', studentId: studentIds[0], x: 0, y: 0 }]
		});
		expect(chartId).toBeDefined();

		// Archiving the class makes it read-only for both teacher and admin.
		await t.mutation(api.esl.classes.setStatus, { id: clilId, status: 'archived' });
		const archivedWorkspace = await t.query(api.esl.seating.getWorkspace, { classId: clilId });
		expect(archivedWorkspace?.canEdit).toBe(false);

		await expect(
			t.mutation(api.esl.seating.updateChart, {
				chartId,
				name: 'Should Fail'
			})
		).rejects.toThrow(/Archived/i);
	});

	it('validates seat bounds, duplicate coordinates, foreign students, and separation rules', async () => {
		const { t, clilId, studentIds, foreignStudentId } = await setupSeatingWorld();
		mockAuthUser({ authId: 'esl-teacher' });

		await expect(
			t.mutation(api.esl.seating.createChart, {
				classId: clilId,
				name: '   ',
				seats: []
			})
		).rejects.toThrow(/empty/i);

		await expect(
			t.mutation(api.esl.seating.createChart, {
				classId: clilId,
				name: 'Out of bounds',
				seats: [{ seatId: 'r0c6', studentId: studentIds[0], x: 6, y: 0 }]
			})
		).rejects.toThrow(/outside/i);

		await expect(
			t.mutation(api.esl.seating.createChart, {
				classId: clilId,
				name: 'Overlap',
				seats: [
					{ seatId: 'r0c0', studentId: studentIds[0], x: 0, y: 0 },
					{ seatId: 'r0c0', studentId: studentIds[1], x: 0, y: 0 }
				]
			})
		).rejects.toThrow(/same seat/i);

		await expect(
			t.mutation(api.esl.seating.createChart, {
				classId: clilId,
				name: 'Foreign student',
				seats: [{ seatId: 'r0c0', studentId: foreignStudentId, x: 0, y: 0 }]
			})
		).rejects.toThrow(/do not belong/i);

		await expect(
			t.mutation(api.esl.seating.saveAvoidGroups, {
				classId: clilId,
				avoidGroups: [{ id: 'g1', studentIds: [studentIds[0]] }]
			})
		).rejects.toThrow(/at least 2/i);

		await t.mutation(api.esl.seating.saveAvoidGroups, {
			classId: clilId,
			avoidGroups: [{ id: 'g1', studentIds: [studentIds[0], studentIds[1]] }]
		});
		await t.mutation(api.esl.seating.saveNameSuffixes, {
			classId: clilId,
			nameSuffixes: [{ studentId: studentIds[0], suffix: 'A.' }]
		});
		await t.mutation(api.esl.seating.saveNoisyStudents, {
			classId: clilId,
			studentIds: [studentIds[1], studentIds[1]]
		});

		const workspace = await t.query(api.esl.seating.getWorkspace, { classId: clilId });
		expect(workspace?.rules.avoidGroups).toEqual([
			{ id: 'g1', studentIds: [studentIds[0], studentIds[1]] }
		]);
		expect(workspace?.rules.nameSuffixes).toEqual([{ studentId: studentIds[0], suffix: 'A.' }]);
		expect(workspace?.rules.noisyStudentIds).toEqual([studentIds[1]]);
	});

	it('lists teacher classes vs all classes and respects archived filter', async () => {
		const { t, clilId, commId } = await setupSeatingWorld();
		mockAuthUser({ authId: 'esl-teacher' });

		const mine = await t.query(api.esl.seating.listClassroomClasses, { scope: 'mine' });
		expect(mine.classes.map((c) => c._id)).toEqual([clilId]);

		const all = await t.query(api.esl.seating.listClassroomClasses, { scope: 'all' });
		expect(all.classes.map((c) => c._id)).toContain(clilId);
		expect(all.classes.map((c) => c._id)).toContain(commId);
		expect(all.classes.find((c) => c._id === clilId)?.canEdit).toBe(true);
		expect(all.classes.find((c) => c._id === commId)?.canEdit).toBe(false);
	});

	it('round-trips seating charts and rules through ESL backup snapshot and restore', async () => {
		const { t, clilId, studentIds } = await setupSeatingWorld();
		mockAuthUser({ authId: 'esl-teacher' });

		await t.mutation(api.esl.seating.createChart, {
			classId: clilId,
			name: 'Block 1 Plan',
			seats: [
				{ seatId: 'r0c0', studentId: studentIds[0], x: 0, y: 0 },
				{ seatId: 'r0c1', studentId: studentIds[1], x: 1, y: 0 }
			]
		});
		await t.mutation(api.esl.seating.saveAvoidGroups, {
			classId: clilId,
			avoidGroups: [{ id: 'g1', studentIds: [studentIds[0], studentIds[2]] }]
		});
		await t.mutation(api.esl.seating.saveNameSuffixes, {
			classId: clilId,
			nameSuffixes: [{ studentId: studentIds[0], suffix: 'C.' }]
		});
		await t.mutation(api.esl.seating.saveNoisyStudents, {
			classId: clilId,
			studentIds: [studentIds[2]]
		});
		await t.mutation(internal.esl.studentPhotos.applyPhotoSyncBatch, {
			updates: [{ studentId: studentIds[0], photoDriveFileId: 'drivePhotoFile0001' }]
		});

		const workspaceBefore = await t.query(api.esl.seating.getWorkspace, { classId: clilId });
		expect(workspaceBefore?.students.find((s) => s._id === studentIds[0])?.photoDriveFileId).toBe(
			'drivePhotoFile0001'
		);

		const snapshot = await t.run(async (ctx) => buildSnapshot(ctx, 'esl'));
		expect(snapshot.eslSeatingCharts).toHaveLength(1);
		expect(snapshot.eslSeatingRules).toHaveLength(1);

		const restoreResult = await t.run(async (ctx) => applyEslRestore(ctx, snapshot));
		expect(restoreResult.skippedReferences).toEqual([]);

		const restored = await t.run(async (ctx) => ({
			charts: await ctx.db.query('esl_seating_charts').collect(),
			rules: await ctx.db.query('esl_seating_rules').collect(),
			classes: await ctx.db.query('esl_classes').collect(),
			students: await ctx.db.query('esl_students').collect()
		}));

		expect(restored.charts).toHaveLength(1);
		expect(restored.charts[0].name).toBe('Block 1 Plan');
		expect(restored.charts[0].seats).toHaveLength(2);
		const classIdsAfter = new Set(restored.classes.map((c) => c._id));
		const studentIdsAfter = new Set(restored.students.map((s) => s._id));
		expect(classIdsAfter.has(restored.charts[0].classId)).toBe(true);
		for (const seat of restored.charts[0].seats) {
			expect(studentIdsAfter.has(seat.studentId)).toBe(true);
		}
		expect(restored.rules).toHaveLength(1);
		expect(restored.rules[0].avoidGroups[0].studentIds).toHaveLength(2);
		expect(restored.rules[0].nameSuffixes?.[0].suffix).toBe('C.');
		expect(restored.rules[0].noisyStudentIds).toHaveLength(1);
		expect(studentIdsAfter.has(restored.rules[0].noisyStudentIds![0])).toBe(true);
		expect(restored.students.find((s) => s.schoolStudentId === '100001')?.photoDriveFileId).toBe(
			'drivePhotoFile0001'
		);
	});
});
