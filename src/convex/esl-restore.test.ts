import { expect, test, describe, afterEach, vi } from 'vite-plus/test';
import {
	convexTest,
	modules,
	createStudentWithClass,
	seedUser,
	seedEslStaff,
	mockAuthUser
} from './test.setup';
import schema from './schema';
import { api } from './_generated/api';
import {
	applyEslRestore,
	applyRestore,
	type EslRestorePayload,
	type RestorePayload
} from './shared/restore_plan';
import { buildSnapshot, insertBackupRecord, SNAPSHOT_VERSION } from './shared/backup_snapshot';

/** Serializes a live snapshot exactly as `insertBackupRecord` would. */
function serialize<T>(value: T): T {
	return JSON.parse(JSON.stringify(value)) as T;
}

function emptyHwisPayload(): RestorePayload {
	return {
		students: [],
		evaluations: [],
		users: [],
		categories: [],
		classes: [],
		houseEvents: []
	};
}

/**
 * Seeds a small but fully cross-referenced ESL graph: a cohort with a semester,
 * an event, a class with a meeting, a student, a teacher note, and a blocked
 * availability slot. Returns the seeded users so tests can assert they are
 * reused unchanged.
 */
async function seedEslGraph(t: Awaited<ReturnType<typeof convexTest>>) {
	const { eslAdminId, teacherId } = await t.run(async (ctx) => {
		const eslAdminId = await ctx.db.insert('users', {
			authId: 'esl-admin-auth',
			name: 'Esl Admin',
			role: 'teacher',
			status: 'active',
			departmentRoles: { esl: 'admin' }
		});
		const teacherId = await ctx.db.insert('users', {
			authId: 'esl-teacher-auth',
			name: 'Esl Teacher',
			role: 'teacher',
			status: 'active',
			departmentRoles: { esl: 'teacher' }
		});
		return { eslAdminId, teacherId };
	});

	const seeded = await t.run(async (ctx) => {
		const cohortId = await ctx.db.insert('esl_cohorts', {
			year: '2025-2026',
			grade: 7,
			level: 'Beginner',
			classNumber: '1',
			status: 'active',
			createdAt: 1
		});
		const semesterId = await ctx.db.insert('esl_semesters', {
			year: '2025-2026',
			term: 'S1',
			startDate: '2025-09-01',
			eslRoomLimit: 'E',
			eslCustomRooms: ['Creative Room']
		});
		const eventId = await ctx.db.insert('esl_events', {
			semesterId,
			type: 'exam',
			title: 'Exam 1',
			target: 'all',
			date: '2025-10-01'
		});
		const classId = await ctx.db.insert('esl_classes', {
			cohortId,
			type: 'CLIL',
			name: 'G7 Beginner CLIL',
			teacherId,
			room: 'R1',
			status: 'active',
			createdAt: 2
		});
		const meetingId = await ctx.db.insert('esl_class_meetings', {
			classId,
			year: '2025-2026',
			day: 'Monday',
			period: 1
		});
		const studentId = await ctx.db.insert('esl_students', {
			cohortId,
			englishName: 'Alice Chan',
			chineseName: '陳小美',
			schoolStudentId: '7001001',
			chineseClass: 'J101',
			status: 'active',
			enrolledAt: 3
		});
		const noteId = await ctx.db.insert('teacher_notes', {
			classId,
			date: '2025-10-01',
			teacherId,
			text: 'Bring workbooks',
			updatedAt: 4,
			updatedBy: teacherId
		});
		const availabilityId = await ctx.db.insert('esl_teacher_availability', {
			teacherId,
			year: '2025-2026',
			day: 'Monday',
			period: 2,
			note: 'part-time'
		});
		const signoffId = await ctx.db.insert('esl_year_signoffs', {
			year: '2025-2026',
			confirmedAt: 5,
			confirmedBy: eslAdminId
		});
		const transferId = await ctx.db.insert('esl_student_transfers', {
			studentId,
			year: '2025-2026',
			kind: 'homeroom',
			fromCohortId: cohortId,
			toCohortId: cohortId,
			fromChineseClass: '01',
			toChineseClass: '02',
			reason: 'Class adjustment',
			movedBy: eslAdminId,
			movedAt: 6
		});
		return {
			cohortId,
			semesterId,
			eventId,
			classId,
			meetingId,
			studentId,
			noteId,
			availabilityId,
			signoffId,
			transferId
		};
	});

	return { eslAdminId, teacherId, ...seeded };
}

async function clearEslTables(t: Awaited<ReturnType<typeof convexTest>>) {
	await t.run(async (ctx) => {
		for (const table of [
			'esl_student_transfers',
			'teacher_notes',
			'esl_class_meetings',
			'esl_classes',
			'esl_events',
			'esl_semesters',
			'esl_students',
			'esl_cohorts',
			'esl_teacher_availability',
			'esl_year_signoffs'
		] as const) {
			for (const row of await ctx.db.query(table).collect()) {
				await ctx.db.delete(row._id);
			}
		}
	});
}

describe('applyEslRestore', () => {
	test('round-trips an ESL snapshot with every cross-reference intact', async () => {
		const t = await convexTest(schema, modules);
		const seeded = await seedEslGraph(t);

		const snapshot = await t.run(async (ctx) => buildSnapshot(ctx, 'esl'));
		const payload = serialize(snapshot) as EslRestorePayload;

		await clearEslTables(t);

		const result = await t.run(async (ctx) => applyEslRestore(ctx, payload));
		expect(result.skippedReferences).toHaveLength(0);

		const cohorts = await t.run(async (ctx) => ctx.db.query('esl_cohorts').collect());
		const semesters = await t.run(async (ctx) => ctx.db.query('esl_semesters').collect());
		const events = await t.run(async (ctx) => ctx.db.query('esl_events').collect());
		const classes = await t.run(async (ctx) => ctx.db.query('esl_classes').collect());
		const meetings = await t.run(async (ctx) => ctx.db.query('esl_class_meetings').collect());
		const students = await t.run(async (ctx) => ctx.db.query('esl_students').collect());
		const notes = await t.run(async (ctx) => ctx.db.query('teacher_notes').collect());
		const availability = await t.run(async (ctx) =>
			ctx.db.query('esl_teacher_availability').collect()
		);
		const signoffs = await t.run(async (ctx) => ctx.db.query('esl_year_signoffs').collect());
		const transfers = await t.run(async (ctx) => ctx.db.query('esl_student_transfers').collect());

		expect(cohorts).toHaveLength(1);
		expect(semesters).toHaveLength(1);
		expect(events).toHaveLength(1);
		expect(classes).toHaveLength(1);
		expect(meetings).toHaveLength(1);
		expect(students).toHaveLength(1);
		expect(notes).toHaveLength(1);
		expect(availability).toHaveLength(1);
		expect(signoffs).toHaveLength(1);
		expect(transfers).toHaveLength(1);

		// Every foreign key points at a live row restored in the same pass.
		const cls = classes[0];
		const cohort = await t.run(async (ctx) => ctx.db.get(cls.cohortId));
		expect(cohort?.year).toBe('2025-2026');
		const teacher = cls.teacherId ? await t.run(async (ctx) => ctx.db.get(cls.teacherId!)) : null;
		expect(teacher?.authId).toBe('esl-teacher-auth');

		const eventSemester = await t.run(async (ctx) => ctx.db.get(events[0].semesterId));
		expect(eventSemester?.term).toBe('S1');
		expect(eventSemester?.eslRoomLimit).toBe('E');
		expect(eventSemester?.eslCustomRooms).toEqual(['Creative Room']);

		const meetingClass = await t.run(async (ctx) => ctx.db.get(meetings[0].classId));
		expect(meetingClass?.name).toBe('G7 Beginner CLIL');

		const studentCohort = await t.run(async (ctx) => ctx.db.get(students[0].cohortId));
		expect(studentCohort?.classNumber).toBe('1');

		const noteClass = await t.run(async (ctx) => ctx.db.get(notes[0].classId));
		expect(noteClass?.name).toBe('G7 Beginner CLIL');
		const noteUpdatedBy = await t.run(async (ctx) => ctx.db.get(notes[0].updatedBy));
		expect(noteUpdatedBy?.authId).toBe('esl-teacher-auth');

		const signoffActor = await t.run(async (ctx) => ctx.db.get(signoffs[0].confirmedBy));
		expect(signoffActor?.authId).toBe('esl-admin-auth');
		expect(signoffs[0].year).toBe('2025-2026');

		expect(transfers[0].studentId).toBe(students[0]._id);
		expect(transfers[0].fromCohortId).toBe(cohorts[0]._id);
		expect(transfers[0].toCohortId).toBe(cohorts[0]._id);
		expect(transfers[0].reason).toBe('Class adjustment');
		const transferActor = await t.run(async (ctx) => ctx.db.get(transfers[0].movedBy));
		expect(transferActor?.authId).toBe('esl-admin-auth');

		// The restore must not leak the old ids: they are all remapped.
		expect(cls._id).not.toBe(seeded.classId);
		expect(students[0]._id).not.toBe(seeded.studentId);
		expect(signoffs[0]._id).not.toBe(seeded.signoffId);
		expect(transfers[0]._id).not.toBe(seeded.transferId);
	});

	test('restores older v2.0 snapshots omitting signoffs and transfers while clearing live rows (ADR-0013)', async () => {
		const t = await convexTest(schema, modules);
		await seedEslGraph(t);

		const snapshot = serialize(await t.run(async (ctx) => buildSnapshot(ctx, 'esl')));
		delete (snapshot as Partial<EslRestorePayload>).eslYearSignoffs;
		delete (snapshot as Partial<EslRestorePayload>).eslStudentTransfers;

		const result = await t.run(async (ctx) => applyEslRestore(ctx, snapshot as EslRestorePayload));
		expect(result.skippedReferences).toHaveLength(0);
		expect(await t.run(async (ctx) => ctx.db.query('esl_cohorts').collect())).toHaveLength(1);
		expect(await t.run(async (ctx) => ctx.db.query('esl_year_signoffs').collect())).toHaveLength(0);
		expect(
			await t.run(async (ctx) => ctx.db.query('esl_student_transfers').collect())
		).toHaveLength(0);
	});

	test('rejects a dangling student transfer reference before clearing live ESL tables', async () => {
		const t = await convexTest(schema, modules);
		await seedEslGraph(t);

		const snapshot = serialize(await t.run(async (ctx) => buildSnapshot(ctx, 'esl')));
		const broken: EslRestorePayload = {
			...(snapshot as EslRestorePayload),
			eslStudentTransfers: [
				{
					_id: 'transfer-bad',
					studentId: 'missing-student',
					year: '2025-2026',
					kind: 'level',
					movedBy: 'missing-user',
					movedAt: 10
				}
			]
		};

		await expect(t.run(async (ctx) => applyEslRestore(ctx, broken))).rejects.toThrow(
			/Student not found for transfer/
		);
		// Live graph survived intact.
		expect(await t.run(async (ctx) => ctx.db.query('esl_year_signoffs').collect())).toHaveLength(1);
		expect(
			await t.run(async (ctx) => ctx.db.query('esl_student_transfers').collect())
		).toHaveLength(1);
	});

	test('leaves HWIS rows and a hybrid user untouched', async () => {
		const t = await convexTest(schema, modules);
		await createStudentWithClass(t, {
			englishName: 'Hwis Student',
			chineseName: '國際學生',
			studentId: 'STU001',
			grade: 10,
			classNum: '1',
			status: 'Enrolled'
		});
		await seedEslGraph(t);

		const hybridId = await t.run(async (ctx) =>
			ctx.db.insert('users', {
				authId: 'hybrid-auth',
				name: 'Hybrid Admin',
				role: 'admin',
				status: 'active',
				departmentRoles: { international: 'admin', esl: 'teacher' }
			})
		);

		const snapshot = await t.run(async (ctx) => buildSnapshot(ctx, 'esl'));
		const payload = serialize(snapshot) as EslRestorePayload;
		await clearEslTables(t);
		await t.run(async (ctx) => applyEslRestore(ctx, payload));

		// HWIS data survives.
		const hwisStudents = await t.run(async (ctx) => ctx.db.query('students').collect());
		const hwisClasses = await t.run(async (ctx) => ctx.db.query('classes').collect());
		expect(hwisStudents).toHaveLength(1);
		expect(hwisStudents[0].englishName).toBe('Hwis Student');
		expect(hwisClasses).toHaveLength(1);

		// The hybrid user keeps their identity and International grant verbatim.
		const hybrid = await t.run(async (ctx) => ctx.db.get(hybridId));
		expect(hybrid?.name).toBe('Hybrid Admin');
		expect(hybrid?.role).toBe('admin');
		expect(hybrid?.departmentRoles).toEqual({ international: 'admin', esl: 'teacher' });
	});

	test('does not clear the ESL holiday cache', async () => {
		const t = await convexTest(schema, modules);
		const cacheId = await t.run(async (ctx) =>
			ctx.db.insert('esl_holiday_cache', {
				year: '2026',
				date: '20260619',
				isHoliday: true,
				caption: '端午節',
				fetchedAt: 1
			})
		);

		await t.run(async (ctx) => applyEslRestore(ctx, serialize(await buildSnapshot(ctx, 'esl'))));

		expect(await t.run(async (ctx) => ctx.db.get(cacheId))).not.toBeNull();
	});

	test('skips a teacher note whose teacher is gone and reports it', async () => {
		const t = await convexTest(schema, modules);
		const payload: EslRestorePayload = {
			version: SNAPSHOT_VERSION,
			users: [],
			eslCohorts: [
				{
					_id: 'cohort-1',
					year: '2025-2026',
					grade: 7,
					level: 'Beginner',
					classNumber: '1',
					status: 'active',
					createdAt: 1
				}
			],
			eslSemesters: [],
			eslEvents: [],
			eslClasses: [
				{
					_id: 'class-1',
					cohortId: 'cohort-1',
					type: 'CLIL',
					name: 'G7 CLIL',
					status: 'active',
					createdAt: 2
				}
			],
			eslClassMeetings: [],
			eslStudents: [],
			teacherNotes: [
				{
					_id: 'note-1',
					classId: 'class-1',
					date: '2025-10-01',
					teacherId: 'missing-teacher',
					text: 'Orphaned note',
					updatedAt: 3,
					updatedBy: 'missing-teacher'
				}
			],
			eslTeacherAvailability: [
				{
					_id: 'avail-1',
					teacherId: 'missing-teacher',
					year: '2025-2026',
					day: 'Monday',
					period: 1
				}
			]
		};

		const result = await t.run(async (ctx) => applyEslRestore(ctx, payload));

		expect(result.skippedReferences).toHaveLength(2);
		expect(result.skippedReferences[0]).toContain('note-1');
		expect(await t.run(async (ctx) => ctx.db.query('teacher_notes').collect())).toHaveLength(0);
		expect(
			await t.run(async (ctx) => ctx.db.query('esl_teacher_availability').collect())
		).toHaveLength(0);
	});

	test('refuses an incompatible snapshot version with no writes', async () => {
		const t = await convexTest(schema, modules);
		await seedEslGraph(t);
		const payload: EslRestorePayload = {
			version: '999.0',
			users: [],
			eslCohorts: [],
			eslSemesters: [],
			eslEvents: [],
			eslClasses: [],
			eslClassMeetings: [],
			eslStudents: [],
			teacherNotes: [],
			eslTeacherAvailability: []
		};
		await expect(t.run(async (ctx) => applyEslRestore(ctx, payload))).rejects.toThrow(
			/Incompatible schema version/
		);

		expect(await t.run(async (ctx) => ctx.db.query('esl_cohorts').collect())).toHaveLength(1);
		expect(await t.run(async (ctx) => ctx.db.query('esl_classes').collect())).toHaveLength(1);
		expect(await t.run(async (ctx) => ctx.db.query('esl_students').collect())).toHaveLength(1);
		expect(await t.run(async (ctx) => ctx.db.query('teacher_notes').collect())).toHaveLength(1);
	});

	test('refuses a legacy 1.0 payload for the ESL graph', async () => {
		const t = await convexTest(schema, modules);
		await seedEslGraph(t);
		const payload: EslRestorePayload = {
			version: '1.0',
			users: [],
			eslCohorts: [],
			eslSemesters: [],
			eslEvents: [],
			eslClasses: [],
			eslClassMeetings: [],
			eslStudents: [],
			teacherNotes: [],
			eslTeacherAvailability: []
		};

		await expect(t.run(async (ctx) => applyEslRestore(ctx, payload))).rejects.toThrow(
			/Incompatible schema version/
		);
		// Accepting a 1.0 payload would have cleared the graph as "empty".
		expect(await t.run(async (ctx) => ctx.db.query('esl_cohorts').collect())).toHaveLength(1);
	});

	test('refuses a payload with a missing / dangling reference before clearing', async () => {
		const t = await convexTest(schema, modules);
		await seedEslGraph(t);
		const payload: EslRestorePayload = {
			version: SNAPSHOT_VERSION,
			users: [],
			eslCohorts: [],
			eslSemesters: [],
			eslEvents: [],
			eslClasses: [
				{
					_id: 'class-1',
					cohortId: 'missing-cohort',
					type: 'CLIL',
					name: 'Dangling',
					status: 'active',
					createdAt: 1
				}
			],
			eslClassMeetings: [],
			eslStudents: [],
			teacherNotes: [],
			eslTeacherAvailability: []
		};

		await expect(t.run(async (ctx) => applyEslRestore(ctx, payload))).rejects.toThrow(
			/Cohort not found/
		);
		expect(await t.run(async (ctx) => ctx.db.query('esl_cohorts').collect())).toHaveLength(1);
		expect(await t.run(async (ctx) => ctx.db.query('esl_classes').collect())).toHaveLength(1);
	});

	test('skips orphaned eslEvents whose semester is missing and restores valid events', async () => {
		const t = await convexTest(schema, modules);
		await seedEslGraph(t);
		const snapshot = serialize(await t.run(async (ctx) => buildSnapshot(ctx, 'esl')));

		const payloadWithOrphan: EslRestorePayload = {
			...(snapshot as EslRestorePayload),
			eslEvents: [
				...(snapshot as EslRestorePayload).eslEvents,
				{
					_id: 'orphan-event-1',
					semesterId: 'deleted-semester-id',
					type: 'partial',
					title: 'Start at P3',
					target: 'all',
					date: '2027-02-11',
					classPeriods: [3, 4, 5, 6, 7, 8]
				}
			]
		};

		const result = await t.run(async (ctx) => applyEslRestore(ctx, payloadWithOrphan));

		expect(result.skippedReferences).toEqual([
			'ESL event orphan-event-1: semester not found (deleted-semester-id)'
		]);
		const restoredEvents = await t.run(async (ctx) => ctx.db.query('esl_events').collect());
		expect(restoredEvents).toHaveLength(1);
		expect(restoredEvents[0].title).toBe('Exam 1');
	});

	test('remaps cross-deployment users by email fallback without mutating live roles', async () => {
		const t = await convexTest(schema, modules);
		const seeded = await seedEslGraph(t);
		await t.run(async (ctx) => {
			await ctx.db.insert('esl_seating_charts', {
				classId: seeded.classId,
				name: 'Term 1 Seating',
				isActive: true,
				layout: { kind: 'grid', cols: 2, rows: 2, blackboardSide: 'front' },
				seats: [{ seatId: 's1', studentId: seeded.studentId, x: 0, y: 0 }],
				createdBy: seeded.teacherId,
				updatedBy: seeded.teacherId,
				createdAt: 10,
				updatedAt: 11
			});
			await ctx.db.insert('esl_seating_rules', {
				classId: seeded.classId,
				avoidGroups: [],
				updatedBy: seeded.teacherId,
				updatedAt: 12
			});
		});

		const snapshot = await t.run(async (ctx) =>
			buildSnapshot(ctx, 'esl', {
				emailByAuthId: new Map([
					['esl-admin-auth', 'Admin@hwhs.tc.edu.tw'],
					['esl-teacher-auth', 'Steve@hwhs.tc.edu.tw']
				])
			})
		);
		expect(snapshot.users.find((u) => u._id === seeded.teacherId)?.email).toBe(
			'steve@hwhs.tc.edu.tw'
		);

		const payload = serialize(snapshot) as EslRestorePayload;

		// Replace local graph and users with target prod accounts having different authIds.
		await clearEslTables(t);
		const { prodAdminId, prodTeacherId } = await t.run(async (ctx) => {
			for (const c of await ctx.db.query('esl_seating_charts').collect())
				await ctx.db.delete(c._id);
			for (const r of await ctx.db.query('esl_seating_rules').collect()) await ctx.db.delete(r._id);
			await ctx.db.delete(seeded.eslAdminId);
			await ctx.db.delete(seeded.teacherId);
			const prodAdminId = await ctx.db.insert('users', {
				authId: 'prod-admin-auth',
				name: 'Prod ESL Admin',
				role: 'teacher',
				status: 'active',
				departmentRoles: { esl: 'admin' }
			});
			const prodTeacherId = await ctx.db.insert('users', {
				authId: 'prod-teacher-auth',
				name: 'Steve Chen',
				role: 'admin',
				status: 'active',
				departmentRoles: { international: 'admin', esl: 'teacher' }
			});
			return { prodAdminId, prodTeacherId };
		});

		const result = await t.run(async (ctx) =>
			applyEslRestore(ctx, payload, {
				resolveAuthIdByEmail: async (email) => {
					if (email === 'steve@hwhs.tc.edu.tw') return 'prod-teacher-auth';
					if (email === 'admin@hwhs.tc.edu.tw') return 'prod-admin-auth';
					return null;
				}
			})
		);

		expect(result.skippedReferences).toEqual([]);
		const classes = await t.run(async (ctx) => ctx.db.query('esl_classes').collect());
		expect(classes).toHaveLength(1);
		expect(classes[0].teacherId).toBe(prodTeacherId);

		const notes = await t.run(async (ctx) => ctx.db.query('teacher_notes').collect());
		expect(notes).toHaveLength(1);
		expect(notes[0].teacherId).toBe(prodTeacherId);
		expect(notes[0].updatedBy).toBe(prodTeacherId);

		const avail = await t.run(async (ctx) => ctx.db.query('esl_teacher_availability').collect());
		expect(avail).toHaveLength(1);
		expect(avail[0].teacherId).toBe(prodTeacherId);

		const charts = await t.run(async (ctx) => ctx.db.query('esl_seating_charts').collect());
		expect(charts).toHaveLength(1);
		expect(charts[0].createdBy).toBe(prodTeacherId);
		expect(charts[0].updatedBy).toBe(prodTeacherId);

		const rules = await t.run(async (ctx) => ctx.db.query('esl_seating_rules').collect());
		expect(rules).toHaveLength(1);
		expect(rules[0].updatedBy).toBe(prodTeacherId);

		const signoffs = await t.run(async (ctx) => ctx.db.query('esl_year_signoffs').collect());
		expect(signoffs[0].confirmedBy).toBe(prodAdminId);
		const transfers = await t.run(async (ctx) => ctx.db.query('esl_student_transfers').collect());
		expect(transfers[0].movedBy).toBe(prodAdminId);

		const prodTeacher = await t.run(async (ctx) => ctx.db.get(prodTeacherId));
		expect(prodTeacher?.role).toBe('admin');
		expect(prodTeacher?.status).toBe('active');
		expect(prodTeacher?.departmentRoles).toEqual({ international: 'admin', esl: 'teacher' });
	});

	test('reports dropped class teacher assignments in skippedReferences and skips deleted users', async () => {
		const t = await convexTest(schema, modules);
		const seeded = await seedEslGraph(t);
		const payload = serialize(
			await t.run(async (ctx) =>
				buildSnapshot(ctx, 'esl', {
					emailByAuthId: new Map([['esl-teacher-auth', 'deleted@hwhs.tc.edu.tw']])
				})
			)
		) as EslRestorePayload;

		await clearEslTables(t);
		await t.run(async (ctx) => {
			await ctx.db.delete(seeded.teacherId);
		});

		const result = await t.run(async (ctx) =>
			applyEslRestore(ctx, payload, {
				// Simulate either deleted user (null) or Better Auth id missing from users table.
				resolveAuthIdByEmail: async () => null
			})
		);

		// Deleted user is never recreated.
		const users = await t.run(async (ctx) => ctx.db.query('users').collect());
		expect(users.map((u) => u._id)).toEqual([seeded.eslAdminId]);

		// Class still restores unassigned, and its missing teacher assignment is reported explicitly.
		const classes = await t.run(async (ctx) => ctx.db.query('esl_classes').collect());
		expect(classes).toHaveLength(1);
		expect(classes[0].teacherId).toBeUndefined();
		expect(
			result.skippedReferences.some(
				(msg) =>
					msg.includes(`ESL class G7 Beginner CLIL (${seeded.classId})`) &&
					msg.includes(seeded.teacherId)
			)
		).toBe(true);
		expect(await t.run(async (ctx) => ctx.db.query('teacher_notes').collect())).toHaveLength(0);
	});
});

describe('HWIS restore isolation', () => {
	test('applyRestore leaves ESL rows untouched', async () => {
		const t = await convexTest(schema, modules);
		await seedEslGraph(t);

		await t.run(async (ctx) => applyRestore(ctx, emptyHwisPayload()));

		expect(await t.run(async (ctx) => ctx.db.query('esl_cohorts').collect())).toHaveLength(1);
		expect(await t.run(async (ctx) => ctx.db.query('esl_classes').collect())).toHaveLength(1);
		expect(await t.run(async (ctx) => ctx.db.query('esl_students').collect())).toHaveLength(1);
		expect(await t.run(async (ctx) => ctx.db.query('teacher_notes').collect())).toHaveLength(1);
		expect(await t.run(async (ctx) => ctx.db.query('esl_events').collect())).toHaveLength(1);
	});
});

describe('restoreFromBackup department routing', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	async function seedEslBackup(t: Awaited<ReturnType<typeof convexTest>>) {
		return t.run(async (ctx) => {
			const snapshot = await buildSnapshot(ctx, 'esl');
			return await insertBackupRecord(ctx, snapshot, { source: 'manual', department: 'esl' });
		});
	}

	test('a legacy backup without a department restores as International', async () => {
		const t = await convexTest(schema, modules);
		await createStudentWithClass(t, {
			englishName: 'Legacy Student',
			chineseName: '舊學生',
			studentId: 'STU001',
			grade: 10,
			classNum: '1',
			status: 'Enrolled'
		});
		// An ESL cohort proves the International path never clears ESL tables.
		await seedEslGraph(t);

		const backupId = await t.run(async (ctx) => {
			const snapshot = await buildSnapshot(ctx, 'international');
			return ctx.db.insert('backups', {
				filename: `backup-${Date.now()}.json`,
				data: snapshot,
				createdAt: Date.now()
			});
		});

		// Default test identity is an International admin.
		const result = await t.mutation(api.backup.restoreFromBackup, { backupId });
		expect(result.message).toContain('Restored data:');
		expect(result.message).not.toContain('ESL');

		expect(await t.run(async (ctx) => ctx.db.query('esl_cohorts').collect())).toHaveLength(1);
	});

	test('an ESL admin may restore an ESL backup containing orphaned events', async () => {
		const t = await convexTest(schema, modules);
		await seedEslStaff(t, { authId: 'esl-admin-auth', eslRole: 'admin' });
		await seedEslGraph(t);

		const { backupId, orphanEventId, deletedSemesterId } = await t.run(async (ctx) => {
			const deletedSemesterId = await ctx.db.insert('esl_semesters', {
				year: '2025-2026',
				term: 'S2',
				startDate: '2026-02-11'
			});
			const orphanEventId = await ctx.db.insert('esl_events', {
				semesterId: deletedSemesterId,
				type: 'partial',
				title: 'Start at P3',
				target: 'all',
				date: '2026-02-11',
				classPeriods: [3, 4, 5, 6, 7, 8]
			});
			const orphanEvent = await ctx.db.get(orphanEventId);
			await ctx.db.delete(deletedSemesterId);

			const snapshot = await buildSnapshot(ctx, 'esl');
			const withOrphan = {
				...snapshot,
				eslEvents: [...snapshot.eslEvents, orphanEvent!]
			};
			const backupId = await insertBackupRecord(ctx, withOrphan, {
				name: '12/9',
				source: 'manual',
				department: 'esl'
			});
			return { backupId, orphanEventId, deletedSemesterId };
		});

		const result = await t.mutation(api.backup.restoreFromBackup, { backupId });
		expect(result.message).toContain('Restored ESL data');
		expect(result.skippedReferences).toEqual([
			`ESL event ${orphanEventId}: semester not found (${deletedSemesterId})`
		]);
		expect(await t.run(async (ctx) => ctx.db.query('esl_events').collect())).toHaveLength(1);
	});

	test('an ESL admin may restore an ESL backup', async () => {
		const t = await convexTest(schema, modules);
		await seedEslStaff(t, { authId: 'esl-admin-auth', eslRole: 'admin' });
		const backupId = await seedEslBackup(t);

		const result = await t.mutation(api.backup.restoreFromBackup, { backupId });
		expect(result.message).toContain('Restored ESL data');
	});

	test('a super user may restore an ESL backup', async () => {
		const t = await convexTest(schema, modules);
		const superId = await seedUser(t, {
			authId: 'super-auth',
			name: 'Super',
			role: 'super',
			status: 'active'
		});
		mockAuthUser({
			_id: superId,
			authId: 'super-auth',
			name: 'Super',
			role: 'super',
			status: 'active'
		});
		const backupId = await seedEslBackup(t);

		const result = await t.mutation(api.backup.restoreFromBackup, { backupId });
		expect(result.message).toContain('Restored ESL data');
	});

	test('an International-only admin is refused an ESL restore', async () => {
		const t = await convexTest(schema, modules);
		const adminId = await seedUser(t, {
			authId: 'intl-admin-auth',
			name: 'Intl Admin',
			role: 'admin',
			status: 'active'
		});
		mockAuthUser({
			_id: adminId,
			authId: 'intl-admin-auth',
			name: 'Intl Admin',
			role: 'admin',
			status: 'active'
		});
		const backupId = await seedEslBackup(t);

		await expect(t.mutation(api.backup.restoreFromBackup, { backupId })).rejects.toThrow(
			/Forbidden/
		);
	});

	test('an ESL-only admin is refused an International restore', async () => {
		const t = await convexTest(schema, modules);
		await seedEslStaff(t, { authId: 'esl-admin-auth', eslRole: 'admin' });
		const backupId = await t.run(async (ctx) => {
			const snapshot = await buildSnapshot(ctx, 'international');
			return await insertBackupRecord(ctx, snapshot, {
				source: 'manual',
				department: 'international'
			});
		});

		await expect(t.mutation(api.backup.restoreFromBackup, { backupId })).rejects.toThrow(
			/Forbidden/
		);
	});

	test('restoreFromBackupPayload defaults to International for a legacy payload', async () => {
		const t = await convexTest(schema, modules);
		await createStudentWithClass(t, {
			englishName: 'Hwis Student',
			chineseName: '國際學生',
			studentId: 'STU001',
			grade: 10,
			classNum: '1',
			status: 'Enrolled'
		});

		await t.mutation(api.backup.restoreFromBackupPayload, { backupData: emptyHwisPayload() });

		const backups = await t.run(async (ctx) => ctx.db.query('backups').collect());
		expect(backups).toHaveLength(1);
		expect(backups[0].department).toBe('international');
	});

	test('restoreFromBackupPayload honours an ESL department', async () => {
		const t = await convexTest(schema, modules);
		await seedEslStaff(t, { authId: 'esl-admin-auth', eslRole: 'admin' });
		await seedEslGraph(t);

		const payload = serialize(await t.run(async (ctx) => buildSnapshot(ctx, 'esl')));
		await t.mutation(api.backup.restoreFromBackupPayload, {
			backupData: payload,
			department: 'esl'
		});

		const backups = await t.run(async (ctx) => ctx.db.query('backups').collect());
		expect(backups).toHaveLength(1);
		expect(backups[0].department).toBe('esl');
		expect(await t.run(async (ctx) => ctx.db.query('esl_cohorts').collect())).toHaveLength(1);
	});

	test('restoreFromBackupPayload uses department arg over missing payload field', async () => {
		const t = await convexTest(schema, modules);
		await seedEslStaff(t, { authId: 'esl-admin-auth', eslRole: 'admin' });
		await seedEslGraph(t);

		const payload = serialize(await t.run(async (ctx) => buildSnapshot(ctx, 'esl')));
		// Deliberately drop embedded department to simulate old/downloaded file.
		delete (payload as Record<string, unknown>).department;

		await t.mutation(api.backup.restoreFromBackupPayload, {
			backupData: payload,
			department: 'esl'
		});

		expect(await t.run(async (ctx) => ctx.db.query('backups').collect())).toHaveLength(1);
		expect(await t.run(async (ctx) => ctx.db.query('esl_cohorts').collect())).toHaveLength(1);
	});

	test('rejects uploading an ESL backup into International restore without wiping live HWIS data', async () => {
		const t = await convexTest(schema, modules);
		await createStudentWithClass(t, {
			englishName: 'Live HWIS Student',
			chineseName: '在校生',
			studentId: 'STU999',
			grade: 10,
			classNum: '1',
			status: 'Enrolled'
		});
		const eslPayload = serialize(await t.run(async (ctx) => buildSnapshot(ctx, 'esl')));

		await expect(
			t.mutation(api.backup.restoreFromBackupPayload, {
				backupData: eslPayload,
				department: 'international'
			})
		).rejects.toThrow(/Cannot restore a esl backup into the international department/i);

		expect(await t.run(async (ctx) => ctx.db.query('students').collect())).toHaveLength(1);
		expect(await t.run(async (ctx) => ctx.db.query('backups').collect())).toHaveLength(0);
	});

	test('rejects uploading an International backup into ESL restore without wiping live ESL data', async () => {
		const t = await convexTest(schema, modules);
		await seedEslStaff(t, { authId: 'esl-admin-auth', eslRole: 'admin' });
		await seedEslGraph(t);
		const hwisPayload = serialize(await t.run(async (ctx) => buildSnapshot(ctx, 'international')));

		await expect(
			t.mutation(api.backup.restoreFromBackupPayload, {
				backupData: hwisPayload,
				department: 'esl'
			})
		).rejects.toThrow(/Cannot restore a international backup into the esl department/i);

		expect(await t.run(async (ctx) => ctx.db.query('esl_cohorts').collect())).toHaveLength(1);
		expect(await t.run(async (ctx) => ctx.db.query('backups').collect())).toHaveLength(0);
	});
});
