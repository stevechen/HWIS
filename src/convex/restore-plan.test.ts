import { expect, test, describe } from 'vite-plus/test';
import { convexTest, modules, createStudentWithClass } from './test.setup';
import schema from './schema';
import {
	applyRestore,
	applyEslRestore,
	type RestorePayload,
	type EslRestorePayload
} from './shared/restore_plan';
import { SNAPSHOT_VERSION, buildSnapshot } from './shared/backup_snapshot';

function emptyPayload(): RestorePayload {
	return {
		students: [],
		evaluations: [],
		users: [],
		categories: [],
		classes: [],
		houseEvents: []
	};
}

describe('restore plan', () => {
	test('clears existing entity data but preserves users and user audit logs', async () => {
		const t = await convexTest(schema, modules);

		await createStudentWithClass(t, {
			englishName: 'Original Student',
			chineseName: '原始學生',
			studentId: 'STU001',
			grade: 10,
			classNum: '1',
			status: 'Enrolled'
		});

		const teacherId = await t.run(async (ctx) => {
			return await ctx.db.insert('users', {
				authId: 'teacher-auth-id',
				name: 'Teacher',
				role: 'teacher',
				status: 'active'
			});
		});

		await t.run(async (ctx) => {
			await ctx.db.insert('audit_logs', {
				action: 'create_student',
				performerId: teacherId,
				targetTable: 'students',
				targetId: 'stu-1',
				oldValue: null,
				newValue: { englishName: 'Original Student' },
				timestamp: Date.now()
			});
			await ctx.db.insert('audit_logs', {
				action: 'create_house_event',
				performerId: teacherId,
				targetTable: 'house_events',
				targetId: 'evt-1',
				oldValue: null,
				newValue: { title: 'Old Event' },
				timestamp: Date.now()
			});
			await ctx.db.insert('audit_logs', {
				action: 'update_user_role',
				performerId: teacherId,
				targetTable: 'users',
				targetId: 'user-1',
				oldValue: { role: 'teacher' },
				newValue: { role: 'admin' },
				timestamp: Date.now()
			});
			await ctx.db.insert('house_events', {
				title: 'Old Event',
				startDate: Date.now(),
				endDate: Date.now() + 86400000
			});
		});

		await t.run(async (ctx) => applyRestore(ctx, emptyPayload()));

		const students = await t.run(async (ctx) => await ctx.db.query('students').collect());
		const classes = await t.run(async (ctx) => await ctx.db.query('classes').collect());
		const houseEvents = await t.run(async (ctx) => await ctx.db.query('house_events').collect());
		const users = await t.run(async (ctx) => await ctx.db.query('users').collect());
		const auditLogs = await t.run(async (ctx) => await ctx.db.query('audit_logs').collect());

		expect(students).toHaveLength(0);
		expect(classes).toHaveLength(0);
		expect(houseEvents).toHaveLength(0);
		expect(users).toHaveLength(1);

		const userAuditLogs = auditLogs.filter((l) => l.targetTable === 'users');
		expect(userAuditLogs).toHaveLength(1);
		expect(auditLogs.filter((l) => l.targetTable === 'students')).toHaveLength(0);
		expect(auditLogs.filter((l) => l.targetTable === 'house_events')).toHaveLength(0);
	});

	test('remaps student, teacher, and category IDs when recreating evaluations', async () => {
		const t = await convexTest(schema, modules);

		await t.run(async (ctx) => {
			await ctx.db.insert('users', {
				authId: 'restored-teacher',
				name: 'Existing Teacher',
				role: 'teacher',
				status: 'active'
			});
		});

		const payload: RestorePayload = {
			students: [
				{
					_id: 'old_student_id',
					englishName: 'Restored Student',
					chineseName: '恢復學生',
					studentId: 'STU001',
					classId: 'old_class_id',
					status: 'Enrolled',
					note: 'Restored note',
					house: 'Heracles'
				}
			],
			evaluations: [
				{
					_id: 'old_eval_id',
					studentId: 'old_student_id',
					teacherId: 'old_teacher_id',
					value: 1,
					categoryId: 'old_category_id',
					details: 'Restored assessment',
					timestamp: Date.now(),
					semesterId: '2025-H1'
				}
			],
			users: [
				{
					_id: 'old_teacher_id',
					authId: 'restored-teacher',
					name: 'Restored Teacher',
					role: 'teacher',
					status: 'active'
				}
			],
			categories: [
				{
					_id: 'old_category_id',
					name: 'Restored Category',
					meritCriteria: ['Good behavior'],
					demeritCriteria: ['Bad behavior'],
					casAlignment: ['Service']
				}
			],
			classes: [{ _id: 'old_class_id', grade: 10, class: '1' }],
			houseEvents: []
		};

		await t.run(async (ctx) => applyRestore(ctx, payload));

		const students = await t.run(async (ctx) => await ctx.db.query('students').collect());
		const classes = await t.run(async (ctx) => await ctx.db.query('classes').collect());
		const users = await t.run(async (ctx) => await ctx.db.query('users').collect());
		const categories = await t.run(async (ctx) => await ctx.db.query('point_categories').collect());
		const evaluations = await t.run(async (ctx) => await ctx.db.query('evaluations').collect());

		expect(students).toHaveLength(1);
		expect(students[0].house).toBe('Heracles');
		expect(students[0].note).toBe('Restored note');
		expect(classes).toHaveLength(1);
		expect(users).toHaveLength(1);
		expect(categories).toHaveLength(1);
		expect(evaluations).toHaveLength(1);
		expect(evaluations[0].details).toBe('Restored assessment');

		const evalStudent = await t.run(async (ctx) => ctx.db.get(evaluations[0].studentId));
		expect(evalStudent?.englishName).toBe('Restored Student');
		const evalTeacher = await t.run(async (ctx) => ctx.db.get(evaluations[0].teacherId));
		expect(evalTeacher?.name).toBe('Restored Teacher');
		const evalCategory = await t.run(async (ctx) => ctx.db.get(evaluations[0].categoryId));
		expect(evalCategory?.name).toBe('Restored Category');
	});

	test('remaps class homeroom teacher IDs', async () => {
		const t = await convexTest(schema, modules);

		await t.run(async (ctx) => {
			await ctx.db.insert('users', {
				authId: 'restored-teacher',
				name: 'Existing Teacher',
				role: 'teacher',
				status: 'active'
			});
		});

		const payload: RestorePayload = {
			students: [],
			evaluations: [],
			users: [
				{
					_id: 'old_teacher_id',
					authId: 'restored-teacher',
					name: 'Restored Teacher',
					role: 'teacher',
					status: 'active'
				}
			],
			categories: [],
			classes: [
				{ _id: 'old_class_id', grade: 10, class: '1', homeroomTeacherId: 'old_teacher_id' }
			],
			houseEvents: []
		};

		await t.run(async (ctx) => applyRestore(ctx, payload));

		const classes = await t.run(async (ctx) => await ctx.db.query('classes').collect());
		const users = await t.run(async (ctx) => await ctx.db.query('users').collect());

		expect(classes).toHaveLength(1);
		expect(users).toHaveLength(1);
		expect(classes[0].homeroomTeacherId).toBe(users[0]._id);
		expect(classes[0].homeroomTeacherId).not.toBe('old_teacher_id');
	});

	test('deduplicates classes with same grade and class within payload', async () => {
		const t = await convexTest(schema, modules);

		const payload: RestorePayload = {
			students: [],
			evaluations: [],
			users: [],
			categories: [],
			classes: [
				{ _id: 'class_a', grade: 10, class: '1' },
				{ _id: 'class_b', grade: 10, class: '1' }
			],
			houseEvents: []
		};

		await t.run(async (ctx) => applyRestore(ctx, payload));

		const classes = await t.run(async (ctx) => await ctx.db.query('classes').collect());
		expect(classes).toHaveLength(1);
	});

	test('deduplicates categories with same name within payload', async () => {
		const t = await convexTest(schema, modules);

		const payload: RestorePayload = {
			students: [],
			evaluations: [],
			users: [],
			categories: [
				{
					_id: 'cat_a',
					name: 'Same Category',
					meritCriteria: ['criteria A'],
					demeritCriteria: ['demerit A'],
					casAlignment: []
				},
				{
					_id: 'cat_b',
					name: 'Same Category',
					meritCriteria: ['criteria B'],
					demeritCriteria: ['demerit B'],
					casAlignment: []
				}
			],
			classes: [],
			houseEvents: []
		};

		await t.run(async (ctx) => applyRestore(ctx, payload));

		const categories = await t.run(async (ctx) => await ctx.db.query('point_categories').collect());
		expect(categories).toHaveLength(1);
		expect(categories[0].name).toBe('Same Category');
	});

	test('reuses existing users by authId, patching them instead of duplicating', async () => {
		const t = await convexTest(schema, modules);

		const existingUserId = await t.run(async (ctx) => {
			return await ctx.db.insert('users', {
				authId: 'same-auth-id',
				name: 'Old Name',
				role: 'teacher',
				status: 'active'
			});
		});

		const payload: RestorePayload = {
			students: [],
			evaluations: [],
			users: [
				{
					_id: 'old_user',
					authId: 'same-auth-id',
					name: 'Updated Name',
					role: 'admin',
					status: 'active'
				}
			],
			categories: [],
			classes: [],
			houseEvents: []
		};

		await t.run(async (ctx) => applyRestore(ctx, payload));

		const users = await t.run(async (ctx) => await ctx.db.query('users').collect());
		expect(users).toHaveLength(1);
		expect(users[0]._id).toBe(existingUserId);
		expect(users[0].name).toBe('Updated Name');
		expect(users[0].role).toBe('admin');
	});

	test('existing user keeps live department role while gaining payload department role', async () => {
		const t = await convexTest(schema, modules);

		await t.run(async (ctx) => {
			await ctx.db.insert('users', {
				authId: 'hybrid-auth-id',
				name: 'Hybrid Staff',
				role: 'teacher',
				status: 'active',
				departmentRoles: { international: 'teacher' }
			});
		});

		const payload: RestorePayload = {
			students: [],
			evaluations: [],
			users: [
				{
					_id: 'old_user',
					authId: 'hybrid-auth-id',
					name: 'Hybrid Staff',
					role: 'teacher',
					status: 'active',
					departmentRoles: { esl: 'admin' }
				}
			],
			categories: [],
			classes: [],
			houseEvents: []
		};

		await t.run(async (ctx) => applyRestore(ctx, payload));

		const users = await t.run(async (ctx) => await ctx.db.query('users').collect());
		expect(users).toHaveLength(1);
		expect(users[0].departmentRoles).toEqual({
			international: 'teacher',
			esl: 'admin'
		});
	});

	test('skips authId-less users in payload', async () => {
		const t = await convexTest(schema, modules);

		const payload: RestorePayload = {
			students: [],
			evaluations: [],
			users: [
				{
					_id: 'new_user',
					name: 'New Esl Teacher',
					role: 'teacher',
					status: 'active',
					departmentRoles: { esl: 'teacher' }
				}
			],
			categories: [],
			classes: [],
			houseEvents: []
		};

		await t.run(async (ctx) => applyRestore(ctx, payload));

		const users = await t.run(async (ctx) => await ctx.db.query('users').collect());
		expect(users).toHaveLength(0);
		// AuthId-less users are skipped to prevent duplication; department roles
		// are only applied when a user is matched by authId.
	});

	test('payload without department roles leaves live roles intact', async () => {
		const t = await convexTest(schema, modules);

		await t.run(async (ctx) => {
			await ctx.db.insert('users', {
				authId: 'esl-auth-id',
				name: 'Esl Admin',
				role: 'teacher',
				status: 'active',
				departmentRoles: { esl: 'admin' }
			});
		});

		const payload: RestorePayload = {
			students: [],
			evaluations: [],
			users: [
				{
					_id: 'old_user',
					authId: 'esl-auth-id',
					name: 'Esl Admin',
					role: 'teacher',
					status: 'active'
				}
			],
			categories: [],
			classes: [],
			houseEvents: []
		};

		await t.run(async (ctx) => applyRestore(ctx, payload));

		const users = await t.run(async (ctx) => await ctx.db.query('users').collect());
		expect(users).toHaveLength(1);
		expect(users[0].departmentRoles).toEqual({ esl: 'admin' });
	});

	test('restores house events including optional housePoints', async () => {
		const t = await convexTest(schema, modules);

		const payload: RestorePayload = {
			students: [],
			evaluations: [],
			users: [],
			categories: [],
			classes: [],
			houseEvents: [
				{
					title: 'Sports Day',
					startDate: Date.now(),
					endDate: Date.now() + 86400000,
					housePoints: { Heracles: 100 }
				},
				{ title: 'No Points Event', startDate: Date.now(), endDate: Date.now() + 86400000 }
			]
		};

		await t.run(async (ctx) => applyRestore(ctx, payload));

		const houseEvents = await t.run(async (ctx) => await ctx.db.query('house_events').collect());
		expect(houseEvents).toHaveLength(2);
		expect(houseEvents.find((e) => e.title === 'Sports Day')?.housePoints?.Heracles).toBe(100);
		expect(houseEvents.find((e) => e.title === 'No Points Event')?.housePoints).toBeUndefined();
	});

	test('skips deleted users absent from live database, preserving their deletion', async () => {
		const t = await convexTest(schema, modules);

		await t.run(async (ctx) => {
			await ctx.db.insert('users', {
				authId: 'live-teacher-auth',
				name: 'Live Teacher',
				role: 'teacher',
				status: 'active'
			});
		});

		const payload: RestorePayload = {
			students: [],
			evaluations: [
				{
					_id: 'eval_deleted_teacher',
					studentId: 'missing_student',
					teacherId: 'deleted_teacher_id',
					value: 1,
					categoryId: 'payload_cat',
					details: 'Eval for deleted teacher',
					timestamp: Date.now(),
					semesterId: '2025-H1'
				}
			],
			users: [
				{
					_id: 'live_teacher_id',
					authId: 'live-teacher-auth',
					name: 'Live Teacher Updated',
					role: 'teacher',
					status: 'active'
				},
				{
					_id: 'deleted_teacher_id',
					authId: 'deleted-teacher-auth',
					name: 'Deleted Teacher',
					role: 'teacher',
					status: 'active'
				}
			],
			categories: [
				{
					_id: 'payload_cat',
					name: 'Restored Category',
					meritCriteria: [],
					demeritCriteria: [],
					casAlignment: []
				}
			],
			classes: [],
			houseEvents: []
		};

		const result = await t.run(async (ctx) => applyRestore(ctx, payload));

		const users = await t.run(async (ctx) => await ctx.db.query('users').collect());
		expect(users).toHaveLength(1);
		expect(users[0].authId).toBe('live-teacher-auth');
		expect(users[0].name).toBe('Live Teacher Updated');

		const deletedUser = await t.run(async (ctx) =>
			(await ctx.db.query('users').collect()).find((u) => u.authId === 'deleted-teacher-auth')
		);
		expect(deletedUser).toBeNull();

		expect(result.skippedEvaluations).toHaveLength(1);
		expect(result.skippedEvaluations[0]).toContain('eval_deleted_teacher');
		expect(result.skippedEvaluations[0]).toContain('not found');

		const evaluations = await t.run(async (ctx) => await ctx.db.query('evaluations').collect());
		expect(evaluations).toHaveLength(0);
	});

	test('reports skipped evaluations with reasons when a referenced entity is missing', async () => {
		const t = await convexTest(schema, modules);

		await t.run(async (ctx) => {
			await ctx.db.insert('users', {
				authId: 'teacher',
				name: 'Live Teacher',
				role: 'teacher',
				status: 'active'
			});
		});

		const payload: RestorePayload = {
			students: [
				{
					_id: 'old_student_id',
					englishName: 'Student',
					chineseName: '學生',
					studentId: 'STU001',
					classId: 'old_class_id',
					status: 'Enrolled'
				}
			],
			evaluations: [
				{
					_id: 'eval_student_missing',
					studentId: 'missing_student',
					teacherId: 'old_teacher_id',
					value: 1,
					categoryId: 'old_category_id',
					details: 'No student',
					timestamp: Date.now(),
					semesterId: '2025-H1'
				},
				{
					_id: 'eval_teacher_missing',
					studentId: 'old_student_id',
					teacherId: 'missing_teacher',
					value: 1,
					categoryId: 'old_category_id',
					details: 'No teacher',
					timestamp: Date.now(),
					semesterId: '2025-H1'
				},
				{
					_id: 'eval_category_missing',
					studentId: 'old_student_id',
					teacherId: 'old_teacher_id',
					value: 1,
					categoryId: 'missing_category',
					details: 'No category',
					timestamp: Date.now(),
					semesterId: '2025-H1'
				}
			],
			users: [
				{
					_id: 'old_teacher_id',
					authId: 'teacher',
					name: 'Teacher',
					role: 'teacher',
					status: 'active'
				}
			],
			categories: [],
			classes: [{ _id: 'old_class_id', grade: 10, class: '1' }],
			houseEvents: []
		};

		const result = await t.run(async (ctx) => applyRestore(ctx, payload));

		expect(result.skippedEvaluations).toHaveLength(3);
		expect(result.skippedEvaluations[0]).toContain('eval_student_missing');
		expect(result.skippedEvaluations[0]).toContain('student not found');
		expect(result.skippedEvaluations[1]).toContain('eval_teacher_missing');
		expect(result.skippedEvaluations[1]).toContain('teacher not found');
		expect(result.skippedEvaluations[2]).toContain('eval_category_missing');
		expect(result.skippedEvaluations[2]).toContain('category not found');

		const evaluations = await t.run(async (ctx) => await ctx.db.query('evaluations').collect());
		expect(evaluations).toHaveLength(0);
	});

	test('refuses restore with incompatible schema version', async () => {
		const t = await convexTest(schema, modules);

		const payload: RestorePayload = {
			...emptyPayload(),
			version: '999.0'
		};

		await expect(t.run(async (ctx) => applyRestore(ctx, payload))).rejects.toThrow(
			/Incompatible schema version/
		);
	});

	test('allows restore with matching schema version', async () => {
		const t = await convexTest(schema, modules);

		const payload: RestorePayload = {
			...emptyPayload(),
			version: SNAPSHOT_VERSION
		};

		await expect(t.run(async (ctx) => applyRestore(ctx, payload))).resolves.toBeDefined();
	});

	test('allows restore with no version (legacy payload)', async () => {
		const t = await convexTest(schema, modules);

		const payload: RestorePayload = {
			...emptyPayload()
		};

		await expect(t.run(async (ctx) => applyRestore(ctx, payload))).resolves.toBeDefined();
	});
});

describe('restore versioning & snapshot completeness', () => {
	function serialize<T>(value: T): T {
		return JSON.parse(JSON.stringify(value)) as T;
	}

	async function seedLeaderboardRows(t: Awaited<ReturnType<typeof convexTest>>) {
		await t.run(async (ctx) => {
			await ctx.db.insert('leaderboard_thumbnails', {
				board: 'houses',
				theme: 'default',
				url: 'https://example.test/thumb.png',
				updatedAt: 1
			});
			await ctx.db.insert('leaderboard_snapshots', {
				board: 'classes',
				stats: '{"rows":[]}',
				generatedAt: 2,
				watermark: 3
			});
		});
	}

	test('2.0 round-trip restores leaderboard thumbnails and snapshots', async () => {
		const t = await convexTest(schema, modules);
		await createStudentWithClass(t, {
			englishName: 'Round Trip',
			chineseName: '學生',
			studentId: 'STU001',
			grade: 10,
			classNum: '1',
			status: 'Enrolled'
		});
		await seedLeaderboardRows(t);

		const payload = serialize(await t.run(async (ctx) => buildSnapshot(ctx, 'international')));
		expect(payload.version).toBe(SNAPSHOT_VERSION);

		await t.run(async (ctx) => {
			for (const table of [
				'leaderboard_thumbnails',
				'leaderboard_snapshots',
				'students',
				'evaluations',
				'classes',
				'point_categories',
				'house_events'
			] as const) {
				for (const row of await ctx.db.query(table).collect()) {
					await ctx.db.delete(row._id);
				}
			}
		});

		await t.run(async (ctx) => applyRestore(ctx, payload));

		const thumbnails = await t.run(async (ctx) => ctx.db.query('leaderboard_thumbnails').collect());
		const snapshots = await t.run(async (ctx) => ctx.db.query('leaderboard_snapshots').collect());
		expect(thumbnails.map((row) => row.url)).toEqual(['https://example.test/thumb.png']);
		expect(snapshots.map((row) => row.watermark)).toEqual([3]);
		expect(await t.run(async (ctx) => ctx.db.query('students').collect())).toHaveLength(1);
	});

	test('a 1.0 HWIS payload still restores with leaderboard arrays absent', async () => {
		const t = await convexTest(schema, modules);
		await createStudentWithClass(t, {
			englishName: 'Legacy',
			chineseName: '舊',
			studentId: 'STU001',
			grade: 10,
			classNum: '1',
			status: 'Enrolled'
		});
		await seedLeaderboardRows(t);

		const payload = { ...emptyPayload(), version: '1.0' };
		expect('leaderboardThumbnails' in payload).toBe(false);

		await expect(t.run(async (ctx) => applyRestore(ctx, payload))).resolves.toBeDefined();

		// The legacy payload has no leaderboard rows, so the restore clears the
		// live ones rather than leaving stale data behind.
		expect(
			await t.run(async (ctx) => ctx.db.query('leaderboard_thumbnails').collect())
		).toHaveLength(0);
		expect(
			await t.run(async (ctx) => ctx.db.query('leaderboard_snapshots').collect())
		).toHaveLength(0);
	});

	test('an unknown version rejects before any write', async () => {
		const t = await convexTest(schema, modules);
		const { studentId } = await createStudentWithClass(t, {
			englishName: 'Survivor',
			chineseName: '生存者',
			studentId: 'STU001',
			grade: 10,
			classNum: '1',
			status: 'Enrolled'
		});
		await seedLeaderboardRows(t);

		const payload = { ...emptyPayload(), version: '999.0' };
		await expect(t.run(async (ctx) => applyRestore(ctx, payload))).rejects.toThrow(
			/Incompatible schema version/
		);

		const students = await t.run(async (ctx) => ctx.db.query('students').collect());
		expect(students.map((student) => student._id)).toEqual([studentId]);
		expect(
			await t.run(async (ctx) => ctx.db.query('leaderboard_thumbnails').collect())
		).toHaveLength(1);
	});

	test('esl restore skips authId-less users, never duplicating users', async () => {
		const t = await convexTest(schema, modules);

		await t.run(async (ctx) => {
			await ctx.db.insert('users', {
				authId: 'existing-auth',
				name: 'Existing User',
				role: 'teacher',
				status: 'active'
			});
		});

		const payload = {
			version: SNAPSHOT_VERSION,
			exportedAt: String(Date.now()),
			eslCohorts: [],
			eslClasses: [],
			eslClassMeetings: [],
			eslTeacherAvailability: [],
			eslSemesters: [],
			eslEvents: [],
			eslStudents: [],
			users: [
				{
					_id: 'existing_auth',
					authId: 'existing-auth',
					name: 'Existing User Updated',
					role: 'teacher',
					status: 'active'
				},
				{
					_id: 'no_auth_1',
					name: 'No Auth User',
					role: 'teacher',
					status: 'active'
				}
			],
			teacherNotes: []
		} as EslRestorePayload;

		await t.run(async (ctx) => applyEslRestore(ctx, payload));

		const users = await t.run(async (ctx) => await ctx.db.query('users').collect());
		expect(users).toHaveLength(1);
		expect(users[0]._id).not.toBe('no_auth_1');
		expect(users[0].authId).toBe('existing-auth');
	});

	test('a structurally broken payload rejects before any write', async () => {
		const t = await convexTest(schema, modules);
		const { studentId } = await createStudentWithClass(t, {
			englishName: 'Survivor',
			chineseName: '生存者',
			studentId: 'STU001',
			grade: 10,
			classNum: '1',
			status: 'Enrolled'
		});

		await expect(
			t.run(async (ctx) =>
				applyRestore(ctx, { version: SNAPSHOT_VERSION } as unknown as RestorePayload)
			)
		).rejects.toThrow(/Invalid backup payload/);

		const students = await t.run(async (ctx) => ctx.db.query('students').collect());
		expect(students.map((student) => student._id)).toEqual([studentId]);
	});

	test('remaps users across deployments by email fallback when authId differs', async () => {
		const t = await convexTest(schema, modules);

		const prodTeacherId = await t.run(async (ctx) => {
			return await ctx.db.insert('users', {
				authId: 'prod-teacher-auth',
				name: 'Prod Teacher',
				role: 'teacher',
				status: 'active',
				departmentRoles: { esl: 'teacher' }
			});
		});

		const payload: RestorePayload = {
			version: SNAPSHOT_VERSION,
			students: [
				{
					_id: 'stu-1',
					englishName: 'Alice',
					chineseName: '愛麗絲',
					studentId: 'S001',
					classId: 'cls-1',
					status: 'Enrolled',
					note: ''
				}
			],
			evaluations: [
				{
					_id: 'eval-1',
					studentId: 'stu-1',
					teacherId: 'local-teacher-doc',
					value: 2,
					categoryId: 'cat-1',
					details: 'Helpful',
					timestamp: 1000,
					semesterId: '2026-H1'
				}
			],
			users: [
				{
					_id: 'local-teacher-doc',
					authId: 'local-teacher-auth',
					email: 'Teacher@hwhs.tc.edu.tw',
					name: 'Local Teacher',
					role: 'teacher',
					status: 'active',
					departmentRoles: { international: 'teacher' }
				}
			],
			categories: [
				{
					_id: 'cat-1',
					name: 'Citizenship',
					meritCriteria: ['Good'],
					demeritCriteria: ['Bad'],
					casAlignment: []
				}
			],
			classes: [{ _id: 'cls-1', grade: 10, class: '1', homeroomTeacherId: 'local-teacher-doc' }],
			houseEvents: []
		};

		const result = await t.run(async (ctx) =>
			applyRestore(ctx, payload, {
				resolveAuthIdByEmail: async (email) =>
					email === 'teacher@hwhs.tc.edu.tw' ? 'prod-teacher-auth' : null
			})
		);

		expect(result.skippedEvaluations).toEqual([]);
		const users = await t.run(async (ctx) => ctx.db.query('users').collect());
		expect(users).toHaveLength(1);
		expect(users[0]._id).toBe(prodTeacherId);
		expect(users[0].authId).toBe('prod-teacher-auth');
		expect(users[0].departmentRoles).toEqual({ esl: 'teacher', international: 'teacher' });

		const classes = await t.run(async (ctx) => ctx.db.query('classes').collect());
		expect(classes[0].homeroomTeacherId).toBe(prodTeacherId);

		const evaluations = await t.run(async (ctx) => ctx.db.query('evaluations').collect());
		expect(evaluations).toHaveLength(1);
		expect(evaluations[0].teacherId).toBe(prodTeacherId);
	});
});
