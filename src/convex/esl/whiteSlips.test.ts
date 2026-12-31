import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { api } from '../_generated/api';
import type { Id } from '../_generated/dataModel';
import schema from '../schema';
import { convexTest, mockAuthUser, modules, seedEslStaff } from '../test.setup';

const YEAR = '2025-2026';

async function setupWorld() {
	const t = await convexTest(schema, modules);
	await seedEslStaff(t, { authId: 'ws-admin', eslRole: 'admin' });
	const teacherId = await seedEslStaff(t, {
		authId: 'ws-teacher',
		eslRole: 'teacher',
		signIn: false
	});
	const otherTeacherId = await seedEslStaff(t, {
		authId: 'ws-other',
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
		grade: 7,
		level: 'Elementary',
		classNumber: '1'
	});
	const [clilClassId, commClassId] = classIds;
	await t.mutation(api.esl.classes.assignTeacher, { id: commClassId, teacherId });
	await t.mutation(api.esl.classes.assignTeacher, { id: clilClassId, teacherId: otherTeacherId });

	const studentIds: Id<'esl_students'>[] = [];
	for (const [schoolStudentId, englishName, chineseName, chineseClass] of [
		['1150001', 'Daniel', '王小明', '01'],
		['1150002', undefined, '林小華', undefined]
	] as const) {
		studentIds.push(
			await t.run((ctx) =>
				ctx.db.insert('esl_students', {
					cohortId,
					schoolStudentId,
					...(englishName ? { englishName } : {}),
					chineseName,
					...(chineseClass ? { chineseClass } : {}),
					status: 'active',
					enrolledAt: Date.now()
				})
			)
		);
	}

	const foreignCohort = await t.mutation(api.esl.cohorts.create, {
		year: YEAR,
		grade: 8,
		level: 'Basic',
		classNumber: '1'
	});
	const foreignStudentId = await t.run((ctx) =>
		ctx.db.insert('esl_students', {
			cohortId: foreignCohort.cohortId,
			schoolStudentId: '1140001',
			englishName: 'Ben',
			chineseName: '陳大安',
			chineseClass: '02',
			status: 'active',
			enrolledAt: Date.now()
		})
	);

	// Seed a reminder and a gradebook block for the Comm class
	await t.run(async (ctx) => {
		await ctx.db.insert('esl_events', {
			semesterId,
			type: 'reminder',
			reminderKind: 'recording',
			isBanner: true,
			title: 'Recording 1 Due',
			target: 'Comm',
			date: '2025-09-12',
			endDate: '2025-09-19'
		});
		await ctx.db.insert('esl_grades', {
			classId: commClassId,
			semesterId,
			examAnchor: 'Exam 1',
			scheme: 'comm',
			rows: [
				{
					studentId: studentIds[0],
					schoolStudentId: '1150001',
					scores: { passport: 0, recording: 45 }
				},
				{
					studentId: studentIds[1],
					schoolStudentId: '1150002',
					scores: { passport: 50, recording: 85 }
				}
			],
			updatedAt: Date.now(),
			updatedBy: teacherId
		});
	});

	return {
		t,
		semesterId,
		commClassId,
		clilClassId,
		studentIds,
		foreignStudentId
	};
}

describe('esl/whiteSlips Convex functions', () => {
	afterEach(() => vi.restoreAllMocks());

	it('creates, enriches, lists, updates, prints, re-queues, and deletes white slips', async () => {
		const { t, semesterId, commClassId, studentIds } = await setupWorld();
		mockAuthUser({ authId: 'ws-teacher' });

		const created = await t.mutation(api.esl.whiteSlips.createWhiteSlips, {
			classId: commClassId,
			semesterId,
			assignmentCode: 'recording',
			assignedDate: '9/12',
			dueDate: '9/19',
			lateDate: '9/26',
			entries: [
				{ studentId: studentIds[0], statusCode: '0' },
				{ studentId: studentIds[1], statusCode: '1' }
			]
		});
		expect(created.createdCount).toBe(2);

		const customCreated = await t.mutation(api.esl.whiteSlips.createWhiteSlips, {
			classId: commClassId,
			semesterId,
			assignmentCode: 'custom',
			assignmentEn: 'Unit 2 Reading',
			assignmentZh: '第二單元閱讀',
			assignedDate: '',
			dueDate: '9/20',
			lateDate: '9/27',
			entries: [{ studentId: studentIds[0], statusCode: '0' }]
		});
		expect(customCreated.createdCount).toBe(1);

		const ws = await t.query(api.esl.whiteSlips.getWhiteSlipsWorkspace, {
			todayDate: '2025-09-19',
			scope: 'mine'
		});
		expect(ws.classes).toHaveLength(1);
		expect(ws.classes[0].reminderOptions).toHaveLength(1);
		expect(ws.classes[0].reminderOptions[0].assignmentCode).toBe('recording');
		expect(ws.classes[0].gradeBlocks).toHaveLength(1);
		expect(ws.classes[0].gradeBlocks[0].examAnchor).toBe('Exam 1');
		expect(ws.queuedSlips).toHaveLength(3);
		expect(ws.queuedSlips.find((s) => s.studentId === studentIds[0])?.homeroom).toBe('J101');
		expect(ws.queuedSlips.find((s) => s.studentId === studentIds[1])?.homeroom).toBeNull();

		const firstSlipId = created.slipIds[0];
		await t.mutation(api.esl.whiteSlips.updateWhiteSlip, {
			slipId: firstSlipId,
			assignmentCode: 'passport',
			statusCode: '1',
			assignedDate: '9/10',
			dueDate: '9/18',
			lateDate: '9/25'
		});

		const classList = await t.query(api.esl.whiteSlips.listClassWhiteSlips, {
			classId: commClassId,
			semesterId
		});
		expect(classList.slips).toHaveLength(3);
		expect(classList.gradeBlocks).toHaveLength(1);
		const updated = classList.slips.find((s) => s.slipId === firstSlipId);
		expect(updated?.assignmentCode).toBe('passport');
		expect(updated?.assignmentEn).toBe('Passport');
		expect(updated?.statusCode).toBe('1');

		await t.mutation(api.esl.whiteSlips.setWhiteSlipPrintStatus, {
			slipIds: [firstSlipId],
			action: 'mark_printed'
		});
		const wsAfterPrint = await t.query(api.esl.whiteSlips.getWhiteSlipsWorkspace, {
			todayDate: '2025-09-19',
			scope: 'mine'
		});
		expect(wsAfterPrint.queuedSlips).toHaveLength(2);
		expect(wsAfterPrint.recentPrintedSlips).toHaveLength(1);
		expect(wsAfterPrint.recentPrintedSlips[0].slipId).toBe(firstSlipId);

		await t.mutation(api.esl.whiteSlips.setWhiteSlipPrintStatus, {
			slipIds: [firstSlipId],
			action: 'queue'
		});
		await t.mutation(api.esl.whiteSlips.deleteWhiteSlip, {
			slipId: customCreated.slipIds[0]
		});
		const wsFinal = await t.query(api.esl.whiteSlips.getWhiteSlipsWorkspace, {
			todayDate: '2025-09-19',
			scope: 'mine'
		});
		expect(wsFinal.queuedSlips).toHaveLength(2);
		expect(wsFinal.recentPrintedSlips).toHaveLength(0);
	});

	it('enforces authorization, cohort ownership, custom label validation, and archived read-only rule', async () => {
		const { t, semesterId, commClassId, clilClassId, studentIds, foreignStudentId } =
			await setupWorld();

		// Unassigned teacher cannot create or list Comm class slips
		mockAuthUser({ authId: 'ws-other' });
		await expect(
			t.query(api.esl.whiteSlips.listClassWhiteSlips, { classId: commClassId, semesterId })
		).rejects.toThrow(/Forbidden/);
		await expect(
			t.mutation(api.esl.whiteSlips.createWhiteSlips, {
				classId: commClassId,
				semesterId,
				assignmentCode: 'recording',
				assignedDate: '',
				dueDate: '9/19',
				lateDate: '9/26',
				entries: [{ studentId: studentIds[0], statusCode: '0' }]
			})
		).rejects.toThrow(/Forbidden/);

		// Teacher scope='all' stays scoped to own classes
		const otherWs = await t.query(api.esl.whiteSlips.getWhiteSlipsWorkspace, {
			todayDate: '2025-09-19',
			scope: 'all'
		});
		expect(otherWs.scope).toBe('mine');
		expect(otherWs.classes.map((c) => c._id)).toEqual([clilClassId]);

		// Assigned teacher validation errors
		mockAuthUser({ authId: 'ws-teacher' });
		await expect(
			t.mutation(api.esl.whiteSlips.createWhiteSlips, {
				classId: commClassId,
				semesterId,
				assignmentCode: 'custom',
				assignmentEn: ' ',
				assignmentZh: ' ',
				assignedDate: '',
				dueDate: '9/19',
				lateDate: '9/26',
				entries: [{ studentId: studentIds[0], statusCode: '0' }]
			})
		).rejects.toThrow(/custom assignment/i);

		await expect(
			t.mutation(api.esl.whiteSlips.createWhiteSlips, {
				classId: commClassId,
				semesterId,
				assignmentCode: 'recording',
				assignedDate: '',
				dueDate: '9/19',
				lateDate: '9/26',
				entries: [{ studentId: foreignStudentId, statusCode: '0' }]
			})
		).rejects.toThrow(/cohort/i);

		// Create one slip so we can verify cross-teacher update/delete/print rejection
		const { slipIds } = await t.mutation(api.esl.whiteSlips.createWhiteSlips, {
			classId: commClassId,
			semesterId,
			assignmentCode: 'recording',
			assignedDate: '',
			dueDate: '9/19',
			lateDate: '9/26',
			entries: [{ studentId: studentIds[0], statusCode: '0' }]
		});

		mockAuthUser({ authId: 'ws-other' });
		await expect(
			t.mutation(api.esl.whiteSlips.updateWhiteSlip, {
				slipId: slipIds[0],
				assignmentCode: 'passport',
				statusCode: '1',
				assignedDate: '',
				dueDate: '9/19',
				lateDate: '9/26'
			})
		).rejects.toThrow(/Forbidden/);
		await expect(
			t.mutation(api.esl.whiteSlips.deleteWhiteSlip, { slipId: slipIds[0] })
		).rejects.toThrow(/Forbidden/);
		await expect(
			t.mutation(api.esl.whiteSlips.setWhiteSlipPrintStatus, {
				slipIds,
				action: 'mark_printed'
			})
		).rejects.toThrow(/Forbidden/);
		await expect(
			t.mutation(api.esl.whiteSlips.bulkUpdateWhiteSlips, {
				slipIds,
				dueDate: '9/22'
			})
		).rejects.toThrow(/Forbidden/);
		await expect(t.mutation(api.esl.whiteSlips.bulkDeleteWhiteSlips, { slipIds })).rejects.toThrow(
			/Forbidden/
		);

		// Assigned teacher can bulk update dates without overwriting individual student statuses
		mockAuthUser({ authId: 'ws-teacher' });
		const secondCreated = await t.mutation(api.esl.whiteSlips.createWhiteSlips, {
			classId: commClassId,
			semesterId,
			assignmentCode: 'passport',
			assignedDate: '9/10',
			dueDate: '9/19',
			lateDate: '9/26',
			entries: [{ studentId: studentIds[1], statusCode: '1' }]
		});
		const bothIds = [...slipIds, ...secondCreated.slipIds];
		const bulkUpdateResult = await t.mutation(api.esl.whiteSlips.bulkUpdateWhiteSlips, {
			slipIds: bothIds,
			dueDate: '9/24',
			lateDate: '10/1'
		});
		expect(bulkUpdateResult.updatedCount).toBe(2);
		const afterBulkUpdate = await t.query(api.esl.whiteSlips.listClassWhiteSlips, {
			classId: commClassId,
			semesterId
		});
		expect(afterBulkUpdate.slips.find((s) => s.slipId === slipIds[0])).toMatchObject({
			assignmentCode: 'recording',
			statusCode: '0',
			dueDate: '9/24',
			lateDate: '10/1'
		});
		expect(afterBulkUpdate.slips.find((s) => s.slipId === secondCreated.slipIds[0])).toMatchObject({
			assignmentCode: 'passport',
			statusCode: '1',
			assignedDate: '9/10',
			dueDate: '9/24',
			lateDate: '10/1'
		});

		// Rejects invalid custom label on bulk update
		await expect(
			t.mutation(api.esl.whiteSlips.bulkUpdateWhiteSlips, {
				slipIds: bothIds,
				assignmentCode: 'custom',
				assignmentEn: ' ',
				assignmentZh: ''
			})
		).rejects.toThrow(/custom assignment/i);

		// Bulk delete removes both slips atomically
		const bulkDeleteResult = await t.mutation(api.esl.whiteSlips.bulkDeleteWhiteSlips, {
			slipIds: bothIds
		});
		expect(bulkDeleteResult.deletedCount).toBe(2);
		const afterBulkDelete = await t.query(api.esl.whiteSlips.listClassWhiteSlips, {
			classId: commClassId,
			semesterId
		});
		expect(afterBulkDelete.slips).toHaveLength(0);

		// ESL Admin sees all classes when scope='all'
		mockAuthUser({ authId: 'ws-admin' });
		const adminWs = await t.query(api.esl.whiteSlips.getWhiteSlipsWorkspace, {
			todayDate: '2025-09-19',
			scope: 'all'
		});
		expect(adminWs.scope).toBe('all');
		expect(adminWs.classes.length).toBeGreaterThanOrEqual(2);

		// Archived classes are read-only
		await t.run((ctx) => ctx.db.patch(commClassId, { status: 'archived' }));
		await expect(
			t.mutation(api.esl.whiteSlips.createWhiteSlips, {
				classId: commClassId,
				semesterId,
				assignmentCode: 'recording',
				assignedDate: '',
				dueDate: '9/19',
				lateDate: '9/26',
				entries: [{ studentId: studentIds[0], statusCode: '0' }]
			})
		).rejects.toThrow(/Archived/i);
	});
});
