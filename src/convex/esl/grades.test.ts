import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { api } from '../_generated/api';
import type { Id } from '../_generated/dataModel';
import schema from '../schema';
import { convexTest, mockAuthUser, modules, seedEslStaff } from '../test.setup';

const YEAR = '2025-2026';
const ANCHOR = 'Exam 1';
const BLOCK_START = '2025-09-01';
const BLOCK_END = '2025-09-15';

const auth = (authId: string) => mockAuthUser({ authId });

async function insertStudent(
	t: Awaited<ReturnType<typeof convexTest>>,
	cohortId: Id<'esl_cohorts'>,
	schoolStudentId: string,
	name: string
): Promise<Id<'esl_students'>> {
	return await t.run((ctx) =>
		ctx.db.insert('esl_students', {
			cohortId,
			schoolStudentId,
			englishName: name,
			chineseName: name,
			chineseClass: '01',
			status: 'active',
			enrolledAt: Date.now()
		})
	);
}

async function setup() {
	const t = await convexTest(schema, modules);
	await seedEslStaff(t, { authId: 'grades-admin', eslRole: 'admin' });
	const teacherId = await seedEslStaff(t, {
		authId: 'grades-teacher',
		eslRole: 'teacher',
		signIn: false
	});
	const commTeacherId = await seedEslStaff(t, {
		authId: 'grades-comm-teacher',
		eslRole: 'teacher',
		signIn: false
	});
	await seedEslStaff(t, { authId: 'class-other', eslRole: 'teacher', signIn: false });

	const semesterId = await t.mutation(api.esl.semesters.create, {
		year: YEAR,
		term: 'S1',
		startDate: '2025-09-01',
		eslRoomLimit: 'E'
	});

	const g7 = await t.mutation(api.esl.cohorts.create, {
		year: YEAR,
		grade: 7,
		level: 'Elementary',
		classNumber: '1'
	});
	const [clilClassId, commClassId] = g7.classIds;
	await t.mutation(api.esl.classes.assignTeacher, { id: clilClassId, teacherId });
	await t.mutation(api.esl.classes.assignTeacher, { id: commClassId, teacherId: commTeacherId });

	const g9 = await t.mutation(api.esl.cohorts.create, {
		year: YEAR,
		grade: 9,
		level: 'Elementary',
		classNumber: '1'
	});
	const [g9ClassId] = g9.classIds;
	await t.mutation(api.esl.classes.assignTeacher, { id: g9ClassId, teacherId });

	const g10a = await t.mutation(api.esl.cohorts.create, {
		year: YEAR,
		grade: 10,
		level: 'A',
		classNumber: '1'
	});
	const [h10aClassId] = g10a.classIds;
	await t.mutation(api.esl.classes.assignTeacher, { id: h10aClassId, teacherId });

	const g10b = await t.mutation(api.esl.cohorts.create, {
		year: YEAR,
		grade: 10,
		level: 'B',
		classNumber: '1'
	});
	const [h10bClassId] = g10b.classIds;
	await t.mutation(api.esl.classes.assignTeacher, { id: h10bClassId, teacherId });

	const g7Students = [
		await insertStudent(t, g7.cohortId, '10001', 'Alice'),
		await insertStudent(t, g7.cohortId, '10002', 'Bob'),
		await insertStudent(t, g7.cohortId, '10003', 'Carol')
	];
	const g9Student = await insertStudent(t, g9.cohortId, '20001', 'Dan');
	const g10aStudent = await insertStudent(t, g10a.cohortId, '30001', 'Eve');
	const g10bStudent = await insertStudent(t, g10b.cohortId, '30002', 'Frank');

	return {
		t,
		semesterId,
		g7CohortId: g7.cohortId,
		g9CohortId: g9.cohortId,
		clilClassId,
		commClassId,
		g9ClassId,
		h10aClassId,
		h10bClassId,
		g7Students,
		g9Student,
		g10aStudent,
		g10bStudent
	};
}

describe('esl/grades Convex functions', () => {
	afterEach(() => vi.restoreAllMocks());

	it('enforces assigned-teacher / ESL-admin authorization and archived read-only rules', async () => {
		const { t, clilClassId, semesterId, g7Students } = await setup();

		auth('class-other');
		await expect(
			t.query(api.esl.grades.getBlockGrades, {
				classId: clilClassId,
				semesterId,
				examAnchor: ANCHOR,
				blockStartDate: BLOCK_START,
				blockEndDate: BLOCK_END
			})
		).rejects.toThrow(/Forbidden/i);

		await expect(
			t.mutation(api.esl.grades.patchGradeCells, {
				classId: clilClassId,
				semesterId,
				examAnchor: ANCHOR,
				patches: [{ studentId: g7Students[0], colKey: 'wb1', value: 85 }]
			})
		).rejects.toThrow(/Forbidden/i);

		await expect(
			t.mutation(api.esl.grades.bulkSetAttitude, {
				classId: clilClassId,
				semesterId,
				examAnchor: ANCHOR,
				mode: 'fill_blanks',
				scores: [{ studentId: g7Students[0], score: 90 }]
			})
		).rejects.toThrow(/Forbidden/i);

		auth('grades-teacher');
		await t.mutation(api.esl.grades.patchGradeCells, {
			classId: clilClassId,
			semesterId,
			examAnchor: ANCHOR,
			patches: [{ studentId: g7Students[0], colKey: 'wb1', value: 88 }]
		});
		const teacherView = await t.query(api.esl.grades.getBlockGrades, {
			classId: clilClassId,
			semesterId,
			examAnchor: ANCHOR,
			blockStartDate: BLOCK_START,
			blockEndDate: BLOCK_END
		});
		expect(teacherView.rows[0]?.scores.wb1).toBe(88);

		auth('grades-admin');
		const adminView = await t.query(api.esl.grades.getBlockGrades, {
			classId: clilClassId,
			semesterId,
			examAnchor: ANCHOR,
			blockStartDate: BLOCK_START,
			blockEndDate: BLOCK_END
		});
		expect(adminView.rows[0]?.scores.wb1).toBe(88);
		await t.mutation(api.esl.grades.bulkSetAttitude, {
			classId: clilClassId,
			semesterId,
			examAnchor: ANCHOR,
			mode: 'fill_blanks',
			scores: [{ studentId: g7Students[0], score: 91 }]
		});

		await t.run((ctx) => ctx.db.patch(clilClassId, { status: 'archived' }));

		auth('grades-teacher');
		const archivedView = await t.query(api.esl.grades.getBlockGrades, {
			classId: clilClassId,
			semesterId,
			examAnchor: ANCHOR,
			blockStartDate: BLOCK_START,
			blockEndDate: BLOCK_END
		});
		expect(archivedView.rows[0]?.scores).toEqual({ wb1: 88, attitude: 91 });

		await expect(
			t.mutation(api.esl.grades.patchGradeCells, {
				classId: clilClassId,
				semesterId,
				examAnchor: ANCHOR,
				patches: [{ studentId: g7Students[0], colKey: 'wb1', value: 95 }]
			})
		).rejects.toThrow(/Archived classes are read-only/i);

		await expect(
			t.mutation(api.esl.grades.bulkSetAttitude, {
				classId: clilClassId,
				semesterId,
				examAnchor: ANCHOR,
				mode: 'overwrite_all',
				scores: [{ studentId: g7Students[0], score: 95 }]
			})
		).rejects.toThrow(/Archived classes are read-only/i);
	});

	it('validates grade columns per class type scheme (clil, comm, g10)', async () => {
		const {
			t,
			semesterId,
			clilClassId,
			commClassId,
			g9ClassId,
			h10aClassId,
			h10bClassId,
			g7Students,
			g9Student,
			g10aStudent,
			g10bStudent
		} = await setup();

		auth('grades-teacher');

		// CLIL accepts its 7 columns and rejects Comm-only columns
		await t.mutation(api.esl.grades.patchGradeCells, {
			classId: clilClassId,
			semesterId,
			examAnchor: ANCHOR,
			patches: (['wb1', 'wb2', 'quiz1', 'quiz2', 'attitude', 'speaking', 'exam'] as const).map(
				(colKey, i) => ({
					studentId: g7Students[0],
					colKey,
					value: 70 + i
				})
			)
		});
		for (const badCol of ['passport', 'oral_exam']) {
			await expect(
				t.mutation(api.esl.grades.patchGradeCells, {
					classId: clilClassId,
					semesterId,
					examAnchor: ANCHOR,
					patches: [{ studentId: g7Students[0], colKey: badCol, value: 80 }]
				})
			).rejects.toThrow(/Invalid grade column/i);
		}

		// Comm and G9 accept passport, recording, attitude, oral_exam and reject wb1 / quiz1
		for (const [authId, classId, studentId] of [
			['grades-comm-teacher', commClassId, g7Students[0]],
			['grades-teacher', g9ClassId, g9Student]
		] as const) {
			auth(authId);
			await t.mutation(api.esl.grades.patchGradeCells, {
				classId,
				semesterId,
				examAnchor: ANCHOR,
				patches: (['passport', 'recording', 'attitude', 'oral_exam'] as const).map((colKey, i) => ({
					studentId,
					colKey,
					value: 80 + i
				}))
			});
			for (const badCol of ['wb1', 'quiz1']) {
				await expect(
					t.mutation(api.esl.grades.patchGradeCells, {
						classId,
						semesterId,
						examAnchor: ANCHOR,
						patches: [{ studentId, colKey: badCol, value: 80 }]
					})
				).rejects.toThrow(/Invalid grade column/i);
			}
		}

		// H10A and H10B accept attitude, oral_exam and reject wb1 / passport
		auth('grades-teacher');
		for (const [classId, studentId] of [
			[h10aClassId, g10aStudent],
			[h10bClassId, g10bStudent]
		] as const) {
			await t.mutation(api.esl.grades.patchGradeCells, {
				classId,
				semesterId,
				examAnchor: ANCHOR,
				patches: (['attitude', 'oral_exam'] as const).map((colKey, i) => ({
					studentId,
					colKey,
					value: 85 + i
				}))
			});
			for (const badCol of ['wb1', 'passport']) {
				await expect(
					t.mutation(api.esl.grades.patchGradeCells, {
						classId,
						semesterId,
						examAnchor: ANCHOR,
						patches: [{ studentId, colKey: badCol, value: 85 }]
					})
				).rejects.toThrow(/Invalid grade column/i);
			}
		}
	});

	it('validates score bounds, distinguishes 0 from null, merges atomically, and cleans sparse rows', async () => {
		const { t, clilClassId, semesterId, g7Students } = await setup();
		auth('grades-teacher');

		await t.mutation(api.esl.grades.patchGradeCells, {
			classId: clilClassId,
			semesterId,
			examAnchor: ANCHOR,
			patches: [
				{ studentId: g7Students[0], colKey: 'wb1', value: 0 },
				{ studentId: g7Students[0], colKey: 'wb2', value: 100 },
				{ studentId: g7Students[0], colKey: 'quiz1', value: 87.5 },
				{ studentId: g7Students[0], colKey: 'quiz2', value: 87.556 }
			]
		});

		for (const badValue of [-1, 101, Number.NaN, Number.POSITIVE_INFINITY]) {
			await expect(
				t.mutation(api.esl.grades.patchGradeCells, {
					classId: clilClassId,
					semesterId,
					examAnchor: ANCHOR,
					patches: [
						{ studentId: g7Students[0], colKey: 'exam', value: 92 },
						{ studentId: g7Students[0], colKey: 'speaking', value: badValue }
					]
				})
			).rejects.toThrow(/between 0 and 100/i);
		}

		let view = await t.query(api.esl.grades.getBlockGrades, {
			classId: clilClassId,
			semesterId,
			examAnchor: ANCHOR,
			blockStartDate: BLOCK_START,
			blockEndDate: BLOCK_END
		});
		expect(view.rows).toHaveLength(1);
		// Atomic rollback: failed patch above did NOT apply exam: 92
		expect(view.rows[0]?.scores).toEqual({
			wb1: 0,
			wb2: 100,
			quiz1: 87.5,
			quiz2: 87.56
		});

		// Setting value: null removes only that key and keeps sibling keys including 0
		await t.mutation(api.esl.grades.patchGradeCells, {
			classId: clilClassId,
			semesterId,
			examAnchor: ANCHOR,
			patches: [{ studentId: g7Students[0], colKey: 'wb2', value: null }]
		});
		view = await t.query(api.esl.grades.getBlockGrades, {
			classId: clilClassId,
			semesterId,
			examAnchor: ANCHOR,
			blockStartDate: BLOCK_START,
			blockEndDate: BLOCK_END
		});
		expect(view.rows[0]?.scores).toEqual({ wb1: 0, quiz1: 87.5, quiz2: 87.56 });

		// Clearing all remaining keys drops the sparse row
		await t.mutation(api.esl.grades.patchGradeCells, {
			classId: clilClassId,
			semesterId,
			examAnchor: ANCHOR,
			patches: [
				{ studentId: g7Students[0], colKey: 'wb1', value: null },
				{ studentId: g7Students[0], colKey: 'quiz1', value: null },
				{ studentId: g7Students[0], colKey: 'quiz2', value: null }
			]
		});
		view = await t.query(api.esl.grades.getBlockGrades, {
			classId: clilClassId,
			semesterId,
			examAnchor: ANCHOR,
			blockStartDate: BLOCK_START,
			blockEndDate: BLOCK_END
		});
		expect(view.rows).toEqual([]);
	});

	it('aggregates raw block behavior strictly within dates and unaffected by issued demerits', async () => {
		const { t, clilClassId, semesterId, g7Students } = await setup();
		auth('grades-teacher');
		const studentA = g7Students[0];
		const teacherUserId = await t.run(
			async (ctx) =>
				(await ctx.db
					.query('users')
					.withIndex('by_authId', (q) => q.eq('authId', 'grades-teacher'))
					.first())!._id
		);

		await t.mutation(api.esl.classroom.saveSettings, {
			classId: clilClassId,
			thresholdM: 1,
			thresholdW: 2,
			demeritPointCap: 3,
			showDisruptorsOnProjector: true,
			showMissBadgesOnProjector: true
		});

		await t.run(async (ctx) => {
			// Inside block (start boundary)
			await ctx.db.insert('esl_classroom_sessions', {
				classId: clilClassId,
				semesterId,
				date: '2025-09-01',
				entries: [
					{
						studentId: studentA,
						schoolStudentId: '10001',
						att: 'late',
						plus: 2,
						minus: 1,
						game: 3,
						noBook: true
					}
				],
				updatedAt: 1,
				updatedBy: teacherUserId
			});
			// Inside block (end boundary)
			await ctx.db.insert('esl_classroom_sessions', {
				classId: clilClassId,
				semesterId,
				date: '2025-09-15',
				entries: [
					{
						studentId: studentA,
						schoolStudentId: '10001',
						att: 'absent',
						plus: 1,
						game: 2,
						noBook: true,
						noHw: true
					}
				],
				updatedAt: 2,
				updatedBy: teacherUserId
			});
			// Outside block (before start and after end) — must be ignored
			await ctx.db.insert('esl_classroom_sessions', {
				classId: clilClassId,
				semesterId,
				date: '2025-08-31',
				entries: [
					{
						studentId: studentA,
						schoolStudentId: '10001',
						plus: 99,
						noBook: true,
						noHw: true
					}
				],
				updatedAt: 3,
				updatedBy: teacherUserId
			});
			await ctx.db.insert('esl_classroom_sessions', {
				classId: clilClassId,
				semesterId,
				date: '2025-09-16',
				entries: [
					{
						studentId: studentA,
						schoolStudentId: '10001',
						minus: 50,
						att: 'absent'
					}
				],
				updatedAt: 4,
				updatedBy: teacherUserId
			});
		});

		const demerit = await t.mutation(api.esl.classroom.issueDemerit, {
			classId: clilClassId,
			semesterId,
			studentId: studentA,
			trigger: 'noBook'
		});
		expect(demerit.consumedDates).toEqual(['2025-08-31']);

		// Consume a date strictly inside the block too
		const demerit2 = await t.mutation(api.esl.classroom.issueDemerit, {
			classId: clilClassId,
			semesterId,
			studentId: studentA,
			trigger: 'noBook'
		});
		expect(demerit2.consumedDates).toEqual(['2025-09-01']);

		const view = await t.query(api.esl.grades.getBlockGrades, {
			classId: clilClassId,
			semesterId,
			examAnchor: ANCHOR,
			blockStartDate: BLOCK_START,
			blockEndDate: BLOCK_END
		});

		expect(view.blockBehaviorByStudent[studentA]).toEqual({
			plus: 3,
			minus: 1,
			game: 5,
			noBookCount: 2,
			noHwCount: 1,
			lateCount: 1,
			excusedLateCount: 0,
			absentCount: 1,
			sessionCount: 2
		});
	});

	it('does not count excused_late in lateCount and ignores redeemed points for earned sums', async () => {
		const { t, clilClassId, semesterId, g7Students } = await setup();
		auth('grades-teacher');
		const studentA = g7Students[0];
		const teacherUserId = await t.run(
			async (ctx) =>
				(await ctx.db
					.query('users')
					.withIndex('by_authId', (q) => q.eq('authId', 'grades-teacher'))
					.first())!._id
		);
		await t.run(async (ctx) => {
			await ctx.db.insert('esl_classroom_sessions', {
				classId: clilClassId,
				semesterId,
				date: '2025-09-02',
				entries: [
					{
						studentId: studentA,
						schoolStudentId: '10001',
						att: 'excused_late',
						lateAt: 1000,
						plus: 10,
						game: 5,
						redeemed: 15
					}
				],
				updatedAt: 1,
				updatedBy: teacherUserId
			});
		});
		const view = await t.query(api.esl.grades.getBlockGrades, {
			classId: clilClassId,
			semesterId,
			examAnchor: ANCHOR,
			blockStartDate: BLOCK_START,
			blockEndDate: BLOCK_END
		});
		expect(view.blockBehaviorByStudent[studentA]).toEqual({
			plus: 10,
			minus: 0,
			game: 5,
			noBookCount: 0,
			noHwCount: 0,
			lateCount: 0,
			excusedLateCount: 1,
			absentCount: 0,
			sessionCount: 1
		});
	});

	it('retains transferred-out students in historicalStudents and allows editing existing rows while rejecting foreign students', async () => {
		const { t, clilClassId, g9CohortId, semesterId, g7Students, g9Student } = await setup();
		auth('grades-teacher');

		const transferredStudent = g7Students[1];
		const sessionOnlyTransferred = g7Students[2];

		await t.mutation(api.esl.grades.patchGradeCells, {
			classId: clilClassId,
			semesterId,
			examAnchor: ANCHOR,
			patches: [{ studentId: transferredStudent, colKey: 'wb1', value: 78 }]
		});
		await t.mutation(api.esl.classroom.applyOps, {
			classId: clilClassId,
			semesterId,
			date: '2025-09-05',
			opId: 'op-transfer-1',
			action: 'plus',
			studentIds: [transferredStudent]
		});
		await t.mutation(api.esl.classroom.applyOps, {
			classId: clilClassId,
			semesterId,
			date: '2025-09-06',
			opId: 'op-transfer-2',
			action: 'minus',
			studentIds: [sessionOnlyTransferred]
		});

		// Simulate mid-semester transfer to another cohort
		await t.run(async (ctx) => {
			await ctx.db.patch(transferredStudent, { cohortId: g9CohortId });
			await ctx.db.patch(sessionOnlyTransferred, { cohortId: g9CohortId });
		});

		const view = await t.query(api.esl.grades.getBlockGrades, {
			classId: clilClassId,
			semesterId,
			examAnchor: ANCHOR,
			blockStartDate: BLOCK_START,
			blockEndDate: BLOCK_END
		});

		expect(view.historicalStudents).toEqual([
			{
				_id: transferredStudent,
				schoolStudentId: '10002',
				englishName: 'Bob',
				chineseName: 'Bob',
				status: 'active',
				transferredOut: true
			},
			{
				_id: sessionOnlyTransferred,
				schoolStudentId: '10003',
				englishName: 'Carol',
				chineseName: 'Carol',
				status: 'active',
				transferredOut: true
			}
		]);
		expect(view.rows.find((r) => r.studentId === transferredStudent)?.scores.wb1).toBe(78);
		expect(view.blockBehaviorByStudent[transferredStudent]?.plus).toBe(1);
		expect(view.blockBehaviorByStudent[sessionOnlyTransferred]?.minus).toBe(1);

		// Teacher can still edit existing row for transferred-out student
		await t.mutation(api.esl.grades.patchGradeCells, {
			classId: clilClassId,
			semesterId,
			examAnchor: ANCHOR,
			patches: [{ studentId: transferredStudent, colKey: 'wb1', value: 82 }]
		});

		// Brand-new foreign student without an existing row is rejected
		await expect(
			t.mutation(api.esl.grades.patchGradeCells, {
				classId: clilClassId,
				semesterId,
				examAnchor: ANCHOR,
				patches: [{ studentId: g9Student, colKey: 'wb1', value: 90 }]
			})
		).rejects.toThrow(/cohort/i);

		// Deleted student with an existing grade row still surfaces cleanly as Former student
		await t.run((ctx) => ctx.db.delete(transferredStudent));
		const afterDelete = await t.query(api.esl.grades.getBlockGrades, {
			classId: clilClassId,
			semesterId,
			examAnchor: ANCHOR,
			blockStartDate: BLOCK_START,
			blockEndDate: BLOCK_END
		});
		expect(afterDelete.historicalStudents.find((s) => s._id === transferredStudent)).toEqual({
			_id: transferredStudent,
			schoolStudentId: '10002',
			chineseName: 'Former student',
			status: 'disabled',
			transferredOut: true
		});
	});

	it('bulkSetAttitude respects fill_blanks with existing 0, overwrite_all, and previousAttitude undo', async () => {
		const { t, clilClassId, semesterId, g7Students } = await setup();
		auth('grades-teacher');

		const [studentA, studentB] = g7Students;

		// Student A explicitly has attitude: 0 (NOT blank!)
		await t.mutation(api.esl.grades.patchGradeCells, {
			classId: clilClassId,
			semesterId,
			examAnchor: ANCHOR,
			patches: [{ studentId: studentA, colKey: 'attitude', value: 0 }]
		});

		const fillResult = await t.mutation(api.esl.grades.bulkSetAttitude, {
			classId: clilClassId,
			semesterId,
			examAnchor: ANCHOR,
			mode: 'fill_blanks',
			scores: [
				{ studentId: studentA, score: 88 },
				{ studentId: studentB, score: 92.5 }
			]
		});
		expect(fillResult).toEqual({
			updatedCount: 1,
			skippedCount: 1,
			previousAttitude: { [studentB]: null }
		});

		let view = await t.query(api.esl.grades.getBlockGrades, {
			classId: clilClassId,
			semesterId,
			examAnchor: ANCHOR,
			blockStartDate: BLOCK_START,
			blockEndDate: BLOCK_END
		});
		expect(view.rows.find((r) => r.studentId === studentA)?.scores.attitude).toBe(0);
		expect(view.rows.find((r) => r.studentId === studentB)?.scores.attitude).toBe(92.5);

		const overwriteResult = await t.mutation(api.esl.grades.bulkSetAttitude, {
			classId: clilClassId,
			semesterId,
			examAnchor: ANCHOR,
			mode: 'overwrite_all',
			scores: [
				{ studentId: studentA, score: 75 },
				{ studentId: studentB, score: 84 }
			]
		});
		expect(overwriteResult).toEqual({
			updatedCount: 2,
			skippedCount: 0,
			previousAttitude: {
				[studentA]: 0,
				[studentB]: 92.5
			}
		});

		// Restore prior state by feeding previousAttitude back into patchGradeCells
		await t.mutation(api.esl.grades.patchGradeCells, {
			classId: clilClassId,
			semesterId,
			examAnchor: ANCHOR,
			patches: Object.entries(overwriteResult.previousAttitude).map(([studentId, value]) => ({
				studentId: studentId as Id<'esl_students'>,
				colKey: 'attitude',
				value
			}))
		});

		view = await t.query(api.esl.grades.getBlockGrades, {
			classId: clilClassId,
			semesterId,
			examAnchor: ANCHOR,
			blockStartDate: BLOCK_START,
			blockEndDate: BLOCK_END
		});
		expect(view.rows.find((r) => r.studentId === studentA)?.scores.attitude).toBe(0);
		expect(view.rows.find((r) => r.studentId === studentB)?.scores.attitude).toBe(92.5);
	});

	it('validates examAnchor and block date ranges', async () => {
		const { t, clilClassId, semesterId } = await setup();
		auth('grades-teacher');

		await expect(
			t.query(api.esl.grades.getBlockGrades, {
				classId: clilClassId,
				semesterId,
				examAnchor: '   ',
				blockStartDate: BLOCK_START,
				blockEndDate: BLOCK_END
			})
		).rejects.toThrow(/examAnchor/i);

		await expect(
			t.query(api.esl.grades.getBlockGrades, {
				classId: clilClassId,
				semesterId,
				examAnchor: 'x'.repeat(81),
				blockStartDate: BLOCK_START,
				blockEndDate: BLOCK_END
			})
		).rejects.toThrow(/examAnchor/i);

		await expect(
			t.query(api.esl.grades.getBlockGrades, {
				classId: clilClassId,
				semesterId,
				examAnchor: ANCHOR,
				blockStartDate: '2025-09-20',
				blockEndDate: '2025-09-10'
			})
		).rejects.toThrow(/blockEndDate must be on or after blockStartDate/i);

		await expect(
			t.query(api.esl.grades.getBlockGrades, {
				classId: clilClassId,
				semesterId,
				examAnchor: ANCHOR,
				blockStartDate: '2025-02-30',
				blockEndDate: BLOCK_END
			})
		).rejects.toThrow(/blockStartDate/i);
	});
});
