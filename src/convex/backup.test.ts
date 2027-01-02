import { expect, test, describe, vi, afterEach } from 'vite-plus/test';
import {
	convexTest,
	modules,
	createStudentWithClass,
	seedUser,
	mockAuthUser,
	seedEslStaff
} from './test.setup';
import schema from './schema';
import { api } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { buildSnapshot, insertBackupRecord } from './shared/backup_snapshot';
import { setTestAuthRole } from './testAuth';
import { authComponent } from './auth';

describe('restoreFromBackup', () => {
	test('clears existing data before restoring backup data', async () => {
		const t = await convexTest(schema, modules);

		const { studentId } = await createStudentWithClass(t, {
			englishName: 'Original Student',
			chineseName: '原始學生',
			studentId: 'STU001',
			grade: 10,
			classNum: '1',
			status: 'Enrolled',
			note: 'Original'
		});

		const teacherId = await t.run(async (ctx) => {
			return await ctx.db.insert('users', {
				authId: 'teacher-auth-id',
				name: 'Original Teacher',
				role: 'teacher',
				status: 'active'
			});
		});

		const categoryId = await t.mutation(api.categories.create, {
			name: 'Original Category'
		});

		const backupId = await t.run(async (ctx) => {
			const students = await ctx.db.query('students').collect();
			const classes = await ctx.db.query('classes').collect();
			const users = await ctx.db.query('users').collect();
			const categories = await ctx.db.query('point_categories').collect();
			return await ctx.db.insert('backups', {
				filename: `backup-${Date.now()}.json`,
				data: {
					exportedAt: new Date().toISOString(),
					version: '1.0',
					students,
					evaluations: [],
					users,
					categories,
					classes,
					houseEvents: []
				},
				createdAt: Date.now()
			});
		});

		// Add extra data after backup (should be erased by restore)
		await createStudentWithClass(t, {
			englishName: 'Extra Student',
			chineseName: '額外學生',
			studentId: 'STU002',
			grade: 11,
			classNum: '2',
			status: 'Enrolled'
		});

		await t.run(async (ctx) => {
			await ctx.db.insert('point_categories', {
				name: 'Extra Category'
			});
		});

		await t.run(async (ctx) => {
			await ctx.db.insert('evaluations', {
				studentId,
				teacherId,
				value: 5,
				categoryId,
				details: 'Extra evaluation',
				timestamp: Date.now(),
				semesterId: '2025-H1'
			});
		});

		await t.run(async (ctx) => {
			await ctx.db.insert('classes', { grade: 12, class: '3' });
		});

		await t.run(async (ctx) => {
			await ctx.db.insert('house_events', {
				title: 'Extra Event',
				startDate: Date.now(),
				endDate: Date.now() + 86400000
			});
		});

		// Verify pre-restore state has the extra data
		expect(await t.run(async (ctx) => (await ctx.db.query('students').collect()).length)).toBe(2);
		expect(
			await t.run(async (ctx) => (await ctx.db.query('point_categories').collect()).length)
		).toBe(2);
		expect(await t.run(async (ctx) => (await ctx.db.query('evaluations').collect()).length)).toBe(
			1
		);
		expect(await t.run(async (ctx) => (await ctx.db.query('classes').collect()).length)).toBe(3);
		expect(await t.run(async (ctx) => (await ctx.db.query('house_events').collect()).length)).toBe(
			1
		);

		await t.mutation(api.backup.restoreFromBackup, { backupId });

		const students = await t.run(async (ctx) => await ctx.db.query('students').collect());
		const categories = await t.run(async (ctx) => await ctx.db.query('point_categories').collect());
		const evaluations = await t.run(async (ctx) => await ctx.db.query('evaluations').collect());
		const classes = await t.run(async (ctx) => await ctx.db.query('classes').collect());
		const houseEvents = await t.run(async (ctx) => await ctx.db.query('house_events').collect());

		expect(students).toHaveLength(1);
		expect(students[0].englishName).toBe('Original Student');
		expect(students[0].studentId).toBe('STU001');

		expect(categories).toHaveLength(1);
		expect(categories[0].name).toBe('Original Category');

		expect(evaluations).toHaveLength(0);
		expect(houseEvents).toHaveLength(0);

		// Only the 2 original classes should remain
		expect(classes).toHaveLength(1);
	});
});

describe('restoreFromBackup (chunked)', () => {
	test('restores a backup that exceeded the document limit and was chunked', async () => {
		const t = await convexTest(schema, modules);

		const classId = await t.run(async (ctx) => {
			return await ctx.db.insert('classes', { grade: 10, class: '1' });
		});
		await t.run(async (ctx) => {
			await ctx.db.insert('students', {
				englishName: 'Big Student',
				chineseName: '大學生',
				studentId: 'STU001',
				classId,
				status: 'Enrolled',
				note: 'x'.repeat(250_000),
				house: 'Heracles'
			});
		});

		const backupId = await t.run(async (ctx) => {
			const snapshot = await buildSnapshot(ctx, 'international');
			return await insertBackupRecord(ctx, snapshot);
		});

		const backup = await t.run(async (ctx) => ctx.db.get(backupId));
		expect(backup!.data).toBeUndefined();
		expect((backup!.chunkCount ?? 0) > 0).toBe(true);

		await t.mutation(api.backup.restoreFromBackup, { backupId });

		const students = await t.run(async (ctx) => ctx.db.query('students').collect());
		expect(students).toHaveLength(1);
		expect(students[0].englishName).toBe('Big Student');
		expect(students[0].note).toBe('x'.repeat(250_000));
	});
});

describe('restoreFromBackupPayload', () => {
	test('restores data from raw backup payload with proper ID remapping', async () => {
		const t = await convexTest(schema, modules);

		// Create initial data to be cleared by restore
		await createStudentWithClass(t, {
			englishName: 'Original Student',
			chineseName: '原始學生',
			studentId: 'STU_ORIG',
			grade: 10,
			classNum: '1',
			status: 'Enrolled'
		});

		await t.run(async (ctx) => {
			await ctx.db.insert('users', {
				authId: 'old-teacher',
				name: 'Old Teacher',
				role: 'teacher',
				status: 'active'
			});
			await ctx.db.insert('users', {
				authId: 'restored-teacher',
				name: 'Existing Teacher',
				role: 'teacher',
				status: 'active'
			});
		});

		await t.mutation(api.categories.create, {
			name: 'Old Category'
		});

		const classIdOld = await t.run(async (ctx) => {
			return await ctx.db.insert('classes', { grade: 11, class: '2' });
		});

		await t.run(async (ctx) => {
			await ctx.db.insert('students', {
				englishName: 'Backup Student',
				chineseName: '備份學生',
				studentId: 'STU_BACKUP',
				classId: classIdOld,
				status: 'Enrolled'
			});
		});

		// Build a backup payload with old-style IDs
		const backupPayload = {
			exportedAt: new Date().toISOString(),
			version: '1.0',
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
			classes: [
				{
					_id: 'old_class_id',
					grade: 10,
					class: '1'
				}
			],
			houseEvents: [
				{
					title: 'Restored Event',
					startDate: Date.now(),
					endDate: Date.now() + 86400000,
					housePoints: { Heracles: 100 }
				}
			]
		};

		await t.mutation(api.backup.restoreFromBackupPayload, { backupData: backupPayload });

		// Verify old data was cleared
		const originalStudent = await t.run(async (ctx) => {
			return await ctx.db
				.query('students')
				.filter((q) => q.eq(q.field('studentId'), 'STU_ORIG'))
				.first();
		});
		expect(originalStudent ?? null).toBeNull();

		// Verify restored data
		const students = await t.run(async (ctx) => await ctx.db.query('students').collect());
		expect(students).toHaveLength(1);
		expect(students[0].englishName).toBe('Restored Student');
		expect(students[0].studentId).toBe('STU001');
		expect(students[0].house).toBe('Heracles');
		expect(students[0].note).toBe('Restored note');

		const classes = await t.run(async (ctx) => await ctx.db.query('classes').collect());
		expect(classes).toHaveLength(1);
		expect(classes[0].grade).toBe(10);
		expect(classes[0].class).toBe('1');

		const users = await t.run(async (ctx) => await ctx.db.query('users').collect());
		// Users are preserved (not cleared) by restore, so we have the original teacher + restored teacher
		expect(users).toHaveLength(2);
		const restoredTeacher = users.find((u) => u.authId === 'restored-teacher');
		expect(restoredTeacher).toBeDefined();
		expect(restoredTeacher?.name).toBe('Restored Teacher');

		const categories = await t.run(async (ctx) => await ctx.db.query('point_categories').collect());
		expect(categories).toHaveLength(1);
		expect(categories[0].name).toBe('Restored Category');

		const evaluations = await t.run(async (ctx) => await ctx.db.query('evaluations').collect());
		expect(evaluations).toHaveLength(1);
		expect(evaluations[0].details).toBe('Restored assessment');

		// Verify evaluation IDs were remapped correctly
		const evalStudent = await t.run(async (ctx) => ctx.db.get(evaluations[0].studentId));
		expect(evalStudent?.englishName).toBe('Restored Student');

		const evalTeacher = await t.run(async (ctx) => ctx.db.get(evaluations[0].teacherId));
		expect(evalTeacher?.name).toBe('Restored Teacher');

		const evalCategory = await t.run(async (ctx) => ctx.db.get(evaluations[0].categoryId));
		expect(evalCategory?.name).toBe('Restored Category');

		const houseEvents = await t.run(async (ctx) => await ctx.db.query('house_events').collect());
		expect(houseEvents).toHaveLength(1);
		expect(houseEvents[0].title).toBe('Restored Event');
		expect(houseEvents[0].housePoints?.Heracles).toBe(100);

		// Verify automatic safety snapshot was created in backups table
		const backups = await t.run(async (ctx) => await ctx.db.query('backups').collect());
		expect(backups).toHaveLength(1);
		const safetyBackup = backups[0];
		expect(safetyBackup.studentsCount).toBe(2); // STU_ORIG + STU_BACKUP from before restore
		expect(safetyBackup.source).toBe('system_safety');
		expect(safetyBackup.name).toMatch(/^Pre-Restore Safety Snapshot - /);
	});
});

describe('advanceGradesAndClearEvaluations', () => {
	test('deletes grade 12 and not enrolled, advances remaining with section matching', async () => {
		const t = await convexTest(schema, modules);

		// Create multiple sections per grade to verify section-name matching
		await createStudentWithClass(t, {
			englishName: 'Grade 7 Enrolled A',
			chineseName: '七年級在校A',
			studentId: 'STU001',
			grade: 7,
			classNum: '1',
			status: 'Enrolled'
		});

		// Second student in same grade 7 section 1 to test dedup class creation
		await createStudentWithClass(t, {
			englishName: 'Grade 7 Enrolled B',
			chineseName: '七年級在校B',
			studentId: 'STU007',
			grade: 7,
			classNum: '1',
			status: 'Enrolled'
		});

		await createStudentWithClass(t, {
			englishName: 'Grade 11 Enrolled Section 1',
			chineseName: '十一年級一班在校',
			studentId: 'STU002',
			grade: 11,
			classNum: '1',
			status: 'Enrolled'
		});

		const { studentId: stu3Id } = await createStudentWithClass(t, {
			englishName: 'Grade 11 Enrolled IB',
			chineseName: '十一年級IB在校',
			studentId: 'STU003',
			grade: 11,
			classNum: 'IB',
			status: 'Enrolled'
		});

		const { classId: class12_1 } = await createStudentWithClass(t, {
			englishName: 'Grade 12 Enrolled',
			chineseName: '十二年級在校',
			studentId: 'STU004',
			grade: 12,
			classNum: '1',
			status: 'Enrolled'
		});

		const { classId: class12_IB } = await createStudentWithClass(t, {
			englishName: 'Grade 12 Not Enrolled IB',
			chineseName: '十二年級非在校IB',
			studentId: 'STU005',
			grade: 12,
			classNum: 'IB',
			status: 'Not Enrolled'
		});

		await createStudentWithClass(t, {
			englishName: 'Grade 10 Not Enrolled',
			chineseName: '十年級非在校',
			studentId: 'STU006',
			grade: 10,
			classNum: '1',
			status: 'Not Enrolled'
		});

		// Student in a "no dash" class (className equals grade number) to test non-section advancement
		const class7_plainId = await t.run(async (ctx) => {
			return await ctx.db.insert('classes', { grade: 7, class: '9' });
		});
		await t.run(async (ctx) => {
			return await ctx.db.insert('students', {
				englishName: 'Grade 7 Plain Class',
				chineseName: '七年級一般班',
				studentId: 'STU009',
				classId: class7_plainId,
				status: 'Enrolled'
			});
		});

		// Student in grade 9 class "1" — grade 9 has only "1" and "IB" (2 classes),
		// so class "1" displays as "9" (no dash).
		const class9_1Id = await t.run(async (ctx) => {
			return await ctx.db.insert('classes', { grade: 9, class: '1' });
		});
		await t.run(async (ctx) => {
			return await ctx.db.insert('classes', { grade: 9, class: 'IB' });
		});
		await t.run(async (ctx) => {
			return await ctx.db.insert('students', {
				englishName: 'Grade 9 Section 1',
				chineseName: '九年級一班',
				studentId: 'STU010',
				classId: class9_1Id,
				status: 'Enrolled'
			});
		});

		const teacherId = await t.run(async (ctx) => {
			return await ctx.db.insert('users', {
				authId: 'teacher-auth-id',
				name: 'Teacher',
				role: 'teacher',
				status: 'active'
			});
		});

		const categoryId = await t.mutation(api.categories.create, {
			name: 'Creativity'
		});

		await t.run(async (ctx) => {
			await ctx.db.insert('house_events', {
				title: 'Old Event',
				startDate: Date.now(),
				endDate: Date.now() + 86400000
			});
		});

		// Use STU003 (grade 11 IB enrolled, will survive) for evaluation
		await t.run(async (ctx) => {
			await ctx.db.insert('evaluations', {
				studentId: stu3Id,
				teacherId,
				value: 1,
				categoryId,
				details: 'Great work',
				timestamp: Date.now(),
				semesterId: '2025-H1'
			});
		});

		// Call the actual mutation
		await t.mutation(api.backup.advanceGradesAndClearEvaluations, {});

		const students = await t.run(async (ctx) => {
			return await ctx.db.query('students').collect();
		});

		const evaluations = await t.run(async (ctx) => {
			return await ctx.db.query('evaluations').collect();
		});

		const houseEvents = await t.run(async (ctx) => {
			return await ctx.db.query('house_events').collect();
		});

		const backups = await t.run(async (ctx) => {
			return await ctx.db.query('backups').collect();
		});

		const auditLogs = await t.run(async (ctx) => {
			return await ctx.db.query('audit_logs').collect();
		});

		const allClasses = await t.run(async (ctx) => {
			return await ctx.db.query('classes').collect();
		});

		// Result: 6 students remain (STU001, STU007, STU002, STU003, STU009, STU010)
		expect(students).toHaveLength(6);

		// Verify section-name matching on grade advancement
		const stu2After = students.find((s) => s.studentId === 'STU002')!;
		expect(stu2After.classId).toBe(class12_1);

		const stu3After = students.find((s) => s.studentId === 'STU003')!;
		expect(stu3After.classId).toBe(class12_IB);

		// STU001 and STU007 had no matching grade 8 class — should have been created
		// and both should be in the SAME class (dedup)
		const stu1After = students.find((s) => s.studentId === 'STU001')!;
		const stu7After = students.find((s) => s.studentId === 'STU007')!;
		expect(stu7After.classId).toBe(stu1After.classId);
		const stu1Class = allClasses.find((c) => c._id === stu1After.classId)!;
		expect(stu1Class.grade).toBe(8);
		expect(stu1Class.class).toBe('1');

		// STU009 (grade 7, class '9') — non-standard class name carries over as-is
		const stu9After = students.find((s) => s.studentId === 'STU009')!;
		const stu9Class = allClasses.find((c) => c._id === stu9After.classId)!;
		expect(stu9Class.grade).toBe(8);
		expect(stu9Class.class).toBe('9');

		// STU010 (grade 9, class '1') — carries over to grade 10 class '1'
		const stu10After = students.find((s) => s.studentId === 'STU010')!;
		const stu10Class = allClasses.find((c) => c._id === stu10After.classId)!;
		expect(stu10Class.grade).toBe(10);
		expect(stu10Class.class).toBe('1');

		// Verify empty classes were cleaned up (except protected IB at grades 11/12)
		expect(allClasses).toHaveLength(6);
		// Grade 11 IB is empty but protected — should still exist
		const protected11IB = allClasses.find((c) => c.grade === 11 && c.class === 'IB');
		expect(protected11IB).toBeDefined();
		// Empty non-protected classes should be deleted
		expect(allClasses.some((c) => c.grade === 7 && c.class === '1')).toBe(false);
		expect(allClasses.some((c) => c.grade === 11 && c.class === '1')).toBe(false);

		expect(evaluations).toHaveLength(0);
		expect(houseEvents).toHaveLength(0);
		expect(backups).toHaveLength(1);
		expect(backups[0].source).toBe('system_migration');
		expect(backups[0].name).toMatch(/^Year-End Migration Snapshot - /);
		expect(auditLogs.filter((l) => l.targetTable === 'evaluations')).toHaveLength(0);
	});

	test('handles empty database gracefully', async () => {
		const t = await convexTest(schema, modules);

		// No data in the database — function should still succeed
		const result = await t.mutation(api.backup.advanceGradesAndClearEvaluations, {});

		expect(result.message).toContain('Advanced grades for 0 students');
		expect(result.message).toContain('deleted 0 grade 12 students');
		expect(result.message).toContain('deleted 0 not enrolled students');
		expect(result.message).toContain('cleared 0 evaluations');
		expect(result.message).toContain('deleted 0 events');
		expect(result.message).toContain('deleted 0 empty classes');

		// Backup should still be created even with empty data
		const backups = await t.run(async (ctx) => {
			return await ctx.db.query('backups').collect();
		});
		expect(backups).toHaveLength(1);

		// All tables should remain empty
		const students = await t.run(async (ctx) => await ctx.db.query('students').collect());
		const evaluations = await t.run(async (ctx) => await ctx.db.query('evaluations').collect());
		const houseEvents = await t.run(async (ctx) => await ctx.db.query('house_events').collect());
		const classes = await t.run(async (ctx) => await ctx.db.query('classes').collect());

		expect(students).toHaveLength(0);
		expect(evaluations).toHaveLength(0);
		expect(houseEvents).toHaveLength(0);
		expect(classes).toHaveLength(0);
	});
});

describe('backup migration', () => {
	afterEach(() => {
		setTestAuthRole('admin');
	});

	test('migrateLegacyBackups backfills unassigned backups to super admin', async () => {
		const t = await convexTest(schema, modules);
		const superId = await seedUser(t, {
			authId: 'super-migrator',
			name: 'Super Steve',
			role: 'super',
			status: 'active'
		});

		// Insert legacy unassigned backup
		const legacyBackupId = await t.run(async (ctx) => {
			return await ctx.db.insert('backups', {
				filename: 'legacy-backup-1234.json',
				createdAt: Date.now()
			});
		});

		// A backup that already has ownership must be left untouched
		const ownedBackupId = await t.run(async (ctx) => {
			return await ctx.db.insert('backups', {
				name: 'Already Owned',
				filename: 'owned-backup.json',
				creatorId: superId,
				creatorName: 'Super Steve',
				source: 'manual',
				createdAt: Date.now()
			});
		});

		// Run the actual migration mutation as super
		setTestAuthRole('super');
		const result = await t.mutation(api.backup.migrateLegacyBackups, {});
		expect(result.migratedCount).toBe(1);

		const migrated = await t.run(async (ctx) => ctx.db.get(legacyBackupId));
		expect(migrated?.creatorId).toBe(superId);
		expect(migrated?.creatorName).toBe('Super Steve');
		expect(migrated?.creatorRole).toBe('super');
		expect(migrated?.source).toBe('manual');
		expect(migrated?.name).toBe('legacy-backup-1234');

		const owned = await t.run(async (ctx) => ctx.db.get(ownedBackupId));
		expect(owned?.name).toBe('Already Owned');
		expect(owned?.creatorId).toBe(superId);
	});
});

describe('renameBackup & deleteBackup mutation authorization', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	function seedBackupOwnedBy(t: Awaited<ReturnType<typeof convexTest>>, ownerId: Id<'users'>) {
		return t.run(async (ctx) => {
			const snapshot = await buildSnapshot(ctx, 'international');
			return await insertBackupRecord(ctx, snapshot, {
				name: 'Owned Backup',
				creatorId: ownerId,
				creatorName: 'Owner Admin',
				source: 'manual'
			});
		});
	}

	function seedSystemBackup(t: Awaited<ReturnType<typeof convexTest>>) {
		return t.run(async (ctx) => {
			const snapshot = await buildSnapshot(ctx, 'international');
			return await insertBackupRecord(ctx, snapshot, {
				name: 'System Snapshot',
				source: 'system_migration'
			});
		});
	}

	test('owner admin can rename own backup via the mutation', async () => {
		const t = await convexTest(schema, modules);
		const ownerId = await seedUser(t, {
			authId: 'rename-owner',
			name: 'Owner Admin',
			role: 'admin',
			status: 'active'
		});
		mockAuthUser({
			_id: ownerId,
			authId: 'rename-owner-auth',
			name: 'Owner Admin',
			role: 'admin',
			status: 'active'
		});
		const backupId = await seedBackupOwnedBy(t, ownerId);

		const result = await t.mutation(api.backup.renameBackup, {
			backupId,
			name: 'Renamed By Owner'
		});
		expect(result.name).toBe('Renamed By Owner');
		const updated = await t.run(async (ctx) => ctx.db.get(backupId));
		expect(updated?.name).toBe('Renamed By Owner');
	});

	test('non-owner admin is rejected by the rename mutation', async () => {
		const t = await convexTest(schema, modules);
		const ownerId = await seedUser(t, {
			authId: 'rename-owner-2',
			name: 'Owner Admin',
			role: 'admin',
			status: 'active'
		});
		const otherId = await seedUser(t, {
			authId: 'rename-other',
			name: 'Other Admin',
			role: 'admin',
			status: 'active'
		});
		mockAuthUser({
			_id: otherId,
			authId: 'rename-other-auth',
			name: 'Other Admin',
			role: 'admin',
			status: 'active'
		});
		const backupId = await seedBackupOwnedBy(t, ownerId);

		await expect(
			t.mutation(api.backup.renameBackup, { backupId, name: 'Hijacked' })
		).rejects.toThrow(/Forbidden/);
		const unchanged = await t.run(async (ctx) => ctx.db.get(backupId));
		expect(unchanged?.name).toBe('Owned Backup');
	});

	test('admin is rejected when renaming a system backup', async () => {
		const t = await convexTest(schema, modules);
		const adminId = await seedUser(t, {
			authId: 'rename-admin-sys',
			name: 'Admin',
			role: 'admin',
			status: 'active'
		});
		mockAuthUser({
			_id: adminId,
			authId: 'rename-admin-sys-auth',
			name: 'Admin',
			role: 'admin',
			status: 'active'
		});
		const systemBackupId = await seedSystemBackup(t);

		await expect(
			t.mutation(api.backup.renameBackup, { backupId: systemBackupId, name: 'Renamed System' })
		).rejects.toThrow(/Forbidden/);
	});

	test('super admin can rename any backup, including system backups', async () => {
		const t = await convexTest(schema, modules);
		const ownerId = await seedUser(t, {
			authId: 'rename-owner-3',
			name: 'Owner Admin',
			role: 'admin',
			status: 'active'
		});
		const superId = await seedUser(t, {
			authId: 'rename-super',
			name: 'Super User',
			role: 'super',
			status: 'active'
		});
		mockAuthUser({
			_id: superId,
			authId: 'rename-super-auth',
			name: 'Super User',
			role: 'super',
			status: 'active'
		});
		const backupId = await seedBackupOwnedBy(t, ownerId);
		const systemBackupId = await seedSystemBackup(t);

		const ownerResult = await t.mutation(api.backup.renameBackup, {
			backupId,
			name: 'Super Renamed Owner Backup'
		});
		expect(ownerResult.name).toBe('Super Renamed Owner Backup');
		const sysResult = await t.mutation(api.backup.renameBackup, {
			backupId: systemBackupId,
			name: 'Super Renamed System'
		});
		expect(sysResult.name).toBe('Super Renamed System');
	});

	test('owner admin can delete own backup and its chunks via the mutation', async () => {
		const t = await convexTest(schema, modules);
		const ownerId = await seedUser(t, {
			authId: 'delete-owner',
			name: 'Owner Admin',
			role: 'admin',
			status: 'active'
		});
		mockAuthUser({
			_id: ownerId,
			authId: 'delete-owner-auth',
			name: 'Owner Admin',
			role: 'admin',
			status: 'active'
		});
		const backupId = await seedBackupOwnedBy(t, ownerId);
		// Attach a chunk row so chunk deletion is exercised
		await t.run(async (ctx) => {
			await ctx.db.insert('backup_chunks', {
				backupId,
				chunkIndex: 0,
				data: 'chunk-data'
			});
		});

		await t.mutation(api.backup.deleteBackup, { backupId });

		expect(await t.run(async (ctx) => ctx.db.get(backupId))).toBeNull();
		const remainingChunks = await t.run(async (ctx) =>
			(await ctx.db.query('backup_chunks').collect()).filter((c) => c.backupId === backupId)
		);
		expect(remainingChunks).toHaveLength(0);
	});

	test('non-owner admin is rejected by the delete mutation', async () => {
		const t = await convexTest(schema, modules);
		const ownerId = await seedUser(t, {
			authId: 'delete-owner-2',
			name: 'Owner Admin',
			role: 'admin',
			status: 'active'
		});
		const otherId = await seedUser(t, {
			authId: 'delete-other',
			name: 'Other Admin',
			role: 'admin',
			status: 'active'
		});
		mockAuthUser({
			_id: otherId,
			authId: 'delete-other-auth',
			name: 'Other Admin',
			role: 'admin',
			status: 'active'
		});
		const backupId = await seedBackupOwnedBy(t, ownerId);

		await expect(t.mutation(api.backup.deleteBackup, { backupId })).rejects.toThrow(/Forbidden/);
		expect(await t.run(async (ctx) => ctx.db.get(backupId))).not.toBeNull();
	});

	test('admin is rejected when deleting a system backup', async () => {
		const t = await convexTest(schema, modules);
		const adminId = await seedUser(t, {
			authId: 'delete-admin-sys',
			name: 'Admin',
			role: 'admin',
			status: 'active'
		});
		mockAuthUser({
			_id: adminId,
			authId: 'delete-admin-sys-auth',
			name: 'Admin',
			role: 'admin',
			status: 'active'
		});
		const systemBackupId = await seedSystemBackup(t);

		await expect(t.mutation(api.backup.deleteBackup, { backupId: systemBackupId })).rejects.toThrow(
			/Forbidden/
		);
	});

	test('super admin can delete any backup, including system backups', async () => {
		const t = await convexTest(schema, modules);
		const ownerId = await seedUser(t, {
			authId: 'delete-owner-3',
			name: 'Owner Admin',
			role: 'admin',
			status: 'active'
		});
		const superId = await seedUser(t, {
			authId: 'delete-super',
			name: 'Super User',
			role: 'super',
			status: 'active'
		});
		mockAuthUser({
			_id: superId,
			authId: 'delete-super-auth',
			name: 'Super User',
			role: 'super',
			status: 'active'
		});
		const backupId = await seedBackupOwnedBy(t, ownerId);
		const systemBackupId = await seedSystemBackup(t);

		await t.mutation(api.backup.deleteBackup, { backupId });
		await t.mutation(api.backup.deleteBackup, { backupId: systemBackupId });

		expect(await t.run(async (ctx) => ctx.db.get(backupId))).toBeNull();
		expect(await t.run(async (ctx) => ctx.db.get(systemBackupId))).toBeNull();
	});

	test('teacher and student are blocked from rename and delete mutations', async () => {
		const t = await convexTest(schema, modules);
		const ownerId = await seedUser(t, {
			authId: 'perm-owner',
			name: 'Owner Admin',
			role: 'admin',
			status: 'active'
		});
		const backupId = await seedBackupOwnedBy(t, ownerId);
		const systemBackupId = await seedSystemBackup(t);

		for (const role of ['teacher', 'student'] as const) {
			mockAuthUser({
				_id: 'some-id',
				authId: `blocked-${role}`,
				name: `${role} User`,
				role,
				status: 'active'
			});

			await expect(t.mutation(api.backup.renameBackup, { backupId, name: 'Nope' })).rejects.toThrow(
				/Forbidden|Unauthorized/
			);
			await expect(
				t.mutation(api.backup.deleteBackup, { backupId: systemBackupId })
			).rejects.toThrow(/Forbidden|Unauthorized/);
		}
	});
});

describe('getBackupChunk download scoping & unrestricted restore', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	function seedOwnerBackup(t: Awaited<ReturnType<typeof convexTest>>, ownerId: Id<'users'>) {
		return t.run(async (ctx) => {
			const snapshot = await buildSnapshot(ctx, 'international');
			return await insertBackupRecord(ctx, snapshot, {
				name: 'Owned Backup',
				creatorId: ownerId,
				creatorName: 'Owner Admin',
				source: 'manual'
			});
		});
	}

	function seedSystemBackup(t: Awaited<ReturnType<typeof convexTest>>) {
		return t.run(async (ctx) => {
			const snapshot = await buildSnapshot(ctx, 'international');
			return await insertBackupRecord(ctx, snapshot, {
				name: 'System Snapshot',
				source: 'system_migration'
			});
		});
	}

	test('non-owner admin is rejected by the getBackupChunk query', async () => {
		const t = await convexTest(schema, modules);
		const ownerId = await seedUser(t, {
			authId: 'dl-owner',
			name: 'Owner Admin',
			role: 'admin',
			status: 'active'
		});
		const otherId = await seedUser(t, {
			authId: 'dl-other',
			name: 'Other Admin',
			role: 'admin',
			status: 'active'
		});
		mockAuthUser({
			_id: otherId,
			authId: 'dl-other-auth',
			name: 'Other Admin',
			role: 'admin',
			status: 'active'
		});
		const backupId = await seedOwnerBackup(t, ownerId);

		await expect(t.query(api.backup.getBackupChunk, { backupId, chunkIndex: 0 })).rejects.toThrow(
			/Forbidden/
		);
	});

	test('owner, super, and any admin on system backups can fetch chunks', async () => {
		const t = await convexTest(schema, modules);
		const ownerId = await seedUser(t, {
			authId: 'dl-owner-2',
			name: 'Owner Admin',
			role: 'admin',
			status: 'active'
		});
		mockAuthUser({
			_id: ownerId,
			authId: 'dl-owner-auth',
			name: 'Owner Admin',
			role: 'admin',
			status: 'active'
		});
		const ownerBackupId = await seedOwnerBackup(t, ownerId);
		const ownerChunk = await t.query(api.backup.getBackupChunk, {
			backupId: ownerBackupId,
			chunkIndex: 0
		});
		expect(ownerChunk).toBeNull(); // inline data, no chunks

		const superId = await seedUser(t, {
			authId: 'dl-super',
			name: 'Super User',
			role: 'super',
			status: 'active'
		});
		const systemBackupId = await seedSystemBackup(t);
		mockAuthUser({
			_id: superId,
			authId: 'dl-super-auth',
			name: 'Super User',
			role: 'super',
			status: 'active'
		});
		const superChunk = await t.query(api.backup.getBackupChunk, {
			backupId: systemBackupId,
			chunkIndex: 0
		});
		expect(superChunk).toBeNull();

		// A synthetic admin (default test token) can also read system backups
		vi.restoreAllMocks();
		const adminChunk = await t.query(api.backup.getBackupChunk, {
			backupId: systemBackupId,
			chunkIndex: 0
		});
		expect(adminChunk).toBeNull();
	});

	test('any active admin can restore a backup they do not own', async () => {
		const t = await convexTest(schema, modules);
		const ownerId = await seedUser(t, {
			authId: 'restore-owner',
			name: 'Owner Admin',
			role: 'admin',
			status: 'active'
		});
		const otherId = await seedUser(t, {
			authId: 'restore-other',
			name: 'Other Admin',
			role: 'admin',
			status: 'active'
		});
		mockAuthUser({
			_id: otherId,
			authId: 'restore-other-auth',
			name: 'Other Admin',
			role: 'admin',
			status: 'active'
		});
		const backupId = await seedOwnerBackup(t, ownerId);

		const result = await t.mutation(api.backup.restoreFromBackup, { backupId });
		expect(result.message).toContain('Restored');
	});

	test('super admin can restore any backup', async () => {
		const t = await convexTest(schema, modules);
		const ownerId = await seedUser(t, {
			authId: 'restore-owner-2',
			name: 'Owner Admin',
			role: 'admin',
			status: 'active'
		});
		const superId = await seedUser(t, {
			authId: 'restore-super',
			name: 'Super User',
			role: 'super',
			status: 'active'
		});
		mockAuthUser({
			_id: superId,
			authId: 'restore-super-auth',
			name: 'Super User',
			role: 'super',
			status: 'active'
		});
		const backupId = await seedOwnerBackup(t, ownerId);

		const result = await t.mutation(api.backup.restoreFromBackup, { backupId });
		expect(result.message).toContain('Restored');
	});
});

describe('pruneExpiredBackups', () => {
	const ONE_DAY = 24 * 60 * 60 * 1000;

	test('prunes system_cron backups older than 30 days', async () => {
		const t = await convexTest(schema, modules);

		await t.run(async (ctx) => {
			await ctx.db.insert('backups', {
				filename: 'old-cron.json',
				data: {},
				source: 'system_cron',
				createdAt: Date.now() - 31 * ONE_DAY
			});
			await ctx.db.insert('backups', {
				filename: 'new-cron.json',
				data: {},
				source: 'system_cron',
				createdAt: Date.now() - 1 * ONE_DAY
			});
		});

		await t.mutation(api.backup.pruneExpiredBackups, {});

		const backups = await t.run(async (ctx) => await ctx.db.query('backups').collect());
		expect(backups).toHaveLength(1);
		expect(backups[0].filename).toBe('new-cron.json');
	});

	test('prunes system_safety backups older than 90 days', async () => {
		const t = await convexTest(schema, modules);

		await t.run(async (ctx) => {
			await ctx.db.insert('backups', {
				filename: 'old-safety.json',
				data: {},
				source: 'system_safety',
				createdAt: Date.now() - 91 * ONE_DAY
			});
			await ctx.db.insert('backups', {
				filename: 'new-safety.json',
				data: {},
				source: 'system_safety',
				createdAt: Date.now() - 1 * ONE_DAY
			});
		});

		await t.mutation(api.backup.pruneExpiredBackups, {});

		const backups = await t.run(async (ctx) => await ctx.db.query('backups').collect());
		expect(backups).toHaveLength(1);
		expect(backups[0].filename).toBe('new-safety.json');
	});

	test('never prunes system_migration backups', async () => {
		const t = await convexTest(schema, modules);

		await t.run(async (ctx) => {
			await ctx.db.insert('backups', {
				filename: 'old-migration.json',
				data: {},
				source: 'system_migration',
				createdAt: Date.now() - 365 * ONE_DAY
			});
		});

		await t.mutation(api.backup.pruneExpiredBackups, {});

		const backups = await t.run(async (ctx) => await ctx.db.query('backups').collect());
		expect(backups).toHaveLength(1);
	});

	test('never prunes manual backups', async () => {
		const t = await convexTest(schema, modules);

		await t.run(async (ctx) => {
			await ctx.db.insert('backups', {
				filename: 'old-manual.json',
				data: {},
				source: 'manual',
				createdAt: Date.now() - 365 * ONE_DAY
			});
		});

		await t.mutation(api.backup.pruneExpiredBackups, {});

		const backups = await t.run(async (ctx) => await ctx.db.query('backups').collect());
		expect(backups).toHaveLength(1);
	});

	test('deletes backup chunks when pruning', async () => {
		const t = await convexTest(schema, modules);

		const backupId = await t.run(async (ctx) => {
			const id = await ctx.db.insert('backups', {
				filename: 'old-cron-chunked.json',
				data: undefined,
				chunkCount: 2,
				source: 'system_cron',
				createdAt: Date.now() - 31 * ONE_DAY
			});
			await ctx.db.insert('backup_chunks', { backupId: id, chunkIndex: 0, data: 'chunk0' });
			await ctx.db.insert('backup_chunks', { backupId: id, chunkIndex: 1, data: 'chunk1' });
			return id;
		});

		await t.mutation(api.backup.pruneExpiredBackups, {});

		const backup = await t.run(async (ctx) => ctx.db.get(backupId));
		expect(backup).toBeNull();

		const chunks = await t.run(async (ctx) =>
			(await ctx.db.query('backup_chunks').collect()).filter((c) => c.backupId === backupId)
		);
		expect(chunks).toHaveLength(0);
	});
});

describe('department-scoped backup authorization', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	/** Signs in an ESL-only admin: base role `teacher`, admin rank in `esl`. */
	async function signInEslAdmin(t: Awaited<ReturnType<typeof convexTest>>) {
		return await seedEslStaff(t, { authId: 'esl-dept-admin', eslRole: 'admin' });
	}

	async function signInInternationalAdmin(t: Awaited<ReturnType<typeof convexTest>>) {
		const id = await seedUser(t, {
			authId: 'intl-dept-admin',
			name: 'International Admin',
			role: 'admin',
			status: 'active'
		});
		mockAuthUser({
			_id: id,
			authId: 'intl-dept-admin',
			name: 'International Admin',
			role: 'admin',
			status: 'active'
		});
		return id;
	}

	async function insertDepartmentBackup(
		t: Awaited<ReturnType<typeof convexTest>>,
		department: 'international' | 'esl' | undefined,
		overrides: { name?: string; source?: 'manual' | 'system_cron' | 'system_migration' } = {}
	) {
		return await t.run(async (ctx) => {
			const snapshot = await buildSnapshot(ctx, department ?? 'international');
			return await insertBackupRecord(ctx, snapshot, {
				name: overrides.name ?? `${department ?? 'legacy'} backup`,
				source: overrides.source ?? 'manual',
				...(department === undefined ? {} : { department })
			});
		});
	}

	test('an ESL admin stored with base role teacher can create and list ESL backups', async () => {
		const t = await convexTest(schema, modules);
		await signInEslAdmin(t);

		const created = await t.mutation(api.backup.createBackup, {
			department: 'esl',
			name: 'ESL Department Backup'
		});

		const row = await t.run(async (ctx) => ctx.db.get(created.backupId));
		expect(row?.department).toBe('esl');
		// The legacy admin gate would have refused this account; the backup is
		// attributed with the real base role.
		expect(row?.creatorRole).toBe('teacher');

		const list = await t.query(api.backup.listBackups, {});
		expect(list.map((backup) => backup._id)).toEqual([created.backupId]);
		expect(list[0].department).toBe('esl');

		// The department admin who owns the row can manage it even though the
		// legacy admin-area predicate would refuse their base `teacher` role.
		await expect(
			t.mutation(api.backup.renameBackup, {
				backupId: created.backupId,
				name: 'Renamed ESL Backup'
			})
		).resolves.toMatchObject({ name: 'Renamed ESL Backup' });
		await expect(
			t.query(api.backup.getBackupChunk, { backupId: created.backupId, chunkIndex: 0 })
		).resolves.toBeNull();

		// An explicit non-administered department is still refused.
		await expect(t.query(api.backup.listBackups, { department: 'international' })).rejects.toThrow(
			/Forbidden/
		);

		await expect(
			t.mutation(api.backup.deleteBackup, { backupId: created.backupId })
		).resolves.toMatchObject({ message: 'Backup deleted' });
	});

	test('an International admin cannot create or list ESL backups', async () => {
		const t = await convexTest(schema, modules);
		await signInInternationalAdmin(t);
		const eslBackupId = await insertDepartmentBackup(t, 'esl', { name: 'ESL Only' });
		await insertDepartmentBackup(t, 'international', { name: 'HWIS Only' });

		await expect(
			t.mutation(api.backup.createBackup, { department: 'esl', name: 'Nope' })
		).rejects.toThrow(/Forbidden/);
		await expect(t.query(api.backup.listBackups, { department: 'esl' })).rejects.toThrow(
			/Forbidden/
		);

		const list = await t.query(api.backup.listBackups, {});
		expect(list.map((backup) => backup.name)).toEqual(['HWIS Only']);

		await expect(t.mutation(api.backup.deleteBackup, { backupId: eslBackupId })).rejects.toThrow(
			/Forbidden/
		);
	});

	test('ESL backup operations cannot touch an International backup', async () => {
		const t = await convexTest(schema, modules);
		await signInEslAdmin(t);
		const internationalBackupId = await insertDepartmentBackup(t, 'international', {
			name: 'HWIS Backup',
			// A system backup would otherwise be downloadable by any admin.
			source: 'system_migration'
		});
		const legacyBackupId = await insertDepartmentBackup(t, undefined, { name: 'Legacy Backup' });

		for (const backupId of [internationalBackupId, legacyBackupId]) {
			await expect(t.query(api.backup.getBackupChunk, { backupId, chunkIndex: 0 })).rejects.toThrow(
				/Forbidden/
			);
			await expect(
				t.mutation(api.backup.renameBackup, { backupId, name: 'Hijacked' })
			).rejects.toThrow(/Forbidden/);
			await expect(t.mutation(api.backup.deleteBackup, { backupId })).rejects.toThrow(/Forbidden/);
		}

		// The rows survive every attempt.
		const backups = await t.run(async (ctx) => ctx.db.query('backups').collect());
		expect(
			backups
				.map((backup) => backup.name)
				.sort((a, b) => ((a ?? '') < (b ?? '') ? -1 : (a ?? '') > (b ?? '') ? 1 : 0))
		).toEqual(['HWIS Backup', 'Legacy Backup']);
	});

	test('an International admin cannot touch an ESL backup', async () => {
		const t = await convexTest(schema, modules);
		await signInInternationalAdmin(t);
		const eslBackupId = await insertDepartmentBackup(t, 'esl', {
			name: 'ESL Backup',
			source: 'system_migration'
		});

		await expect(
			t.query(api.backup.getBackupChunk, { backupId: eslBackupId, chunkIndex: 0 })
		).rejects.toThrow(/Forbidden/);
		await expect(
			t.mutation(api.backup.renameBackup, { backupId: eslBackupId, name: 'Hijacked' })
		).rejects.toThrow(/Forbidden/);
		await expect(t.mutation(api.backup.deleteBackup, { backupId: eslBackupId })).rejects.toThrow(
			/Forbidden/
		);
	});

	test('an ESL admin cannot clear all data or run the year-end migration', async () => {
		const t = await convexTest(schema, modules);
		await signInEslAdmin(t);

		await expect(t.mutation(api.backup.clearAllData, {})).rejects.toThrow(/Forbidden/);
		await expect(t.mutation(api.backup.advanceGradesAndClearEvaluations, {})).rejects.toThrow(
			/Forbidden/
		);
	});

	test('clearAllData deletes International backups and leaves ESL backups intact', async () => {
		const t = await convexTest(schema, modules);
		await signInInternationalAdmin(t);
		const internationalBackupId = await insertDepartmentBackup(t, 'international', {
			name: 'HWIS Backup'
		});
		const legacyBackupId = await insertDepartmentBackup(t, undefined, { name: 'Legacy Backup' });
		const eslBackupId = await insertDepartmentBackup(t, 'esl', { name: 'ESL Backup' });
		const eslChunkBackupId = await t.run(async (ctx) => {
			const snapshot = await buildSnapshot(ctx, 'esl');
			const backupId = await insertBackupRecord(ctx, snapshot, { department: 'esl' });
			await ctx.db.insert('backup_chunks', { backupId, chunkIndex: 0, data: '{}' });
			return backupId;
		});

		await t.mutation(api.backup.clearAllData, {});

		const remaining = await t.run(async (ctx) => ctx.db.query('backups').collect());
		expect(
			remaining
				.map((backup) => backup._id)
				.sort((a, b) => ((a ?? '') < (b ?? '') ? -1 : (a ?? '') > (b ?? '') ? 1 : 0))
		).toEqual(
			[eslBackupId, eslChunkBackupId].sort((a, b) =>
				(a ?? '') < (b ?? '') ? -1 : (a ?? '') > (b ?? '') ? 1 : 0
			)
		);
		expect(await t.run(async (ctx) => ctx.db.get(internationalBackupId))).toBeNull();
		expect(await t.run(async (ctx) => ctx.db.get(legacyBackupId))).toBeNull();
		// ESL chunks survive with their backup row.
		const eslChunks = await t.run(async (ctx) =>
			(await ctx.db.query('backup_chunks').collect()).filter(
				(chunk) => chunk.backupId === eslChunkBackupId
			)
		);
		expect(eslChunks).toHaveLength(1);
	});

	test('a super user can list and create backups for both departments', async () => {
		const t = await convexTest(schema, modules);
		const superId = await seedUser(t, {
			authId: 'super-dept-admin',
			name: 'Super User',
			role: 'super',
			status: 'active'
		});
		mockAuthUser({
			_id: superId,
			authId: 'super-dept-admin',
			name: 'Super User',
			role: 'super',
			status: 'active'
		});

		const international = await t.mutation(api.backup.createBackup, {
			department: 'international',
			name: 'HWIS Backup'
		});
		const esl = await t.mutation(api.backup.createBackup, {
			department: 'esl',
			name: 'ESL Backup'
		});

		const list = await t.query(api.backup.listBackups, {});
		expect(
			list
				.map((backup) => backup._id)
				.sort((a, b) => ((a ?? '') < (b ?? '') ? -1 : (a ?? '') > (b ?? '') ? 1 : 0))
		).toEqual(
			[international.backupId, esl.backupId].sort((a, b) =>
				(a ?? '') < (b ?? '') ? -1 : (a ?? '') > (b ?? '') ? 1 : 0
			)
		);
	});

	test('ESL createBackup, clearEslData, and restoreFromBackup round-trip signoffs and transfers', async () => {
		const t = await convexTest(schema, modules);
		const superId = await seedUser(t, {
			authId: 'super-esl-roundtrip',
			name: 'Super User',
			role: 'super',
			status: 'active'
		});
		mockAuthUser({
			_id: superId,
			authId: 'super-esl-roundtrip',
			name: 'Super User',
			role: 'super',
			status: 'active'
		});

		// Seed International + ESL records including signoffs and student transfers.
		await createStudentWithClass(t, {
			englishName: 'HWIS Survivor',
			chineseName: '國際生',
			studentId: 'H9001',
			grade: 10,
			classNum: '1',
			status: 'Enrolled'
		});
		await t.run(async (ctx) => {
			const cohortA = await ctx.db.insert('esl_cohorts', {
				year: '2026-2027',
				grade: 7,
				level: 'Basic',
				classNumber: '1',
				status: 'active',
				createdAt: 1
			});
			const cohortB = await ctx.db.insert('esl_cohorts', {
				year: '2026-2027',
				grade: 7,
				level: 'Advanced',
				classNumber: '2',
				status: 'active',
				createdAt: 2
			});
			await ctx.db.insert('esl_classes', {
				cohortId: cohortA,
				type: 'CLIL',
				name: 'G7 Basic 1 CLIL',
				status: 'active',
				createdAt: 3
			});
			const studentId = await ctx.db.insert('esl_students', {
				cohortId: cohortB,
				englishName: 'Alice',
				chineseName: '愛麗絲',
				schoolStudentId: '1150001',
				chineseClass: '01',
				status: 'active',
				enrolledAt: 4
			});
			await ctx.db.insert('esl_year_signoffs', {
				year: '2026-2027',
				confirmedAt: 5,
				confirmedBy: superId
			});
			await ctx.db.insert('esl_student_transfers', {
				studentId,
				year: '2026-2027',
				kind: 'level',
				fromCohortId: cohortA,
				toCohortId: cohortB,
				reason: 'Re-levelled',
				movedBy: superId,
				movedAt: 6
			});
		});

		// ESL backup reports ESL counts rather than hardcoded International zeros.
		const created = await t.mutation(api.backup.createBackup, {
			department: 'esl',
			name: 'Full ESL Roundtrip'
		});
		expect(created.message).toBe('Created backup with 1 students, 2 cohorts, 1 classes');

		// Production clearEslData wipes all 10 ESL tables and leaves International intact.
		await t.mutation(api.backup.clearEslData, {});
		expect(await t.run(async (ctx) => ctx.db.query('esl_cohorts').collect())).toHaveLength(0);
		expect(await t.run(async (ctx) => ctx.db.query('esl_students').collect())).toHaveLength(0);
		expect(await t.run(async (ctx) => ctx.db.query('esl_year_signoffs').collect())).toHaveLength(0);
		expect(
			await t.run(async (ctx) => ctx.db.query('esl_student_transfers').collect())
		).toHaveLength(0);
		expect(await t.run(async (ctx) => ctx.db.query('students').collect())).toHaveLength(1);

		// Restoring brings back cohorts, students, signoffs, and transfers with live remapped IDs.
		await t.mutation(api.backup.restoreFromBackup, { backupId: created.backupId });
		const restoredStudents = await t.run(async (ctx) => ctx.db.query('esl_students').collect());
		const restoredCohorts = await t.run(async (ctx) => ctx.db.query('esl_cohorts').collect());
		const restoredSignoffs = await t.run(async (ctx) =>
			ctx.db.query('esl_year_signoffs').collect()
		);
		const restoredTransfers = await t.run(async (ctx) =>
			ctx.db.query('esl_student_transfers').collect()
		);
		expect(restoredStudents).toHaveLength(1);
		expect(restoredCohorts).toHaveLength(2);
		expect(restoredSignoffs).toHaveLength(1);
		expect(restoredSignoffs[0].confirmedBy).toBe(superId);
		expect(restoredTransfers).toHaveLength(1);
		expect(restoredTransfers[0].studentId).toBe(restoredStudents[0]._id);
		expect(restoredTransfers[0].movedBy).toBe(superId);
		expect(restoredTransfers[0].reason).toBe('Re-levelled');
		expect(restoredCohorts.some((c) => c._id === restoredTransfers[0].fromCohortId)).toBe(true);
		expect(restoredCohorts.some((c) => c._id === restoredTransfers[0].toCohortId)).toBe(true);
	});

	test('api.backup.clearEslData refuses non-super admins', async () => {
		const t = await convexTest(schema, modules);
		await signInEslAdmin(t);
		await expect(t.mutation(api.backup.clearEslData, {})).rejects.toThrow(/Forbidden/);

		await signInInternationalAdmin(t);
		await expect(t.mutation(api.backup.clearEslData, {})).rejects.toThrow(/Forbidden/);
	});

	test('cross-deployment ESL export includes email and restoreFromBackupPayload remaps by email fallback', async () => {
		const t = await convexTest(schema, modules);

		const { adminId, teacherId } = await t.run(async (ctx) => {
			const adminId = await ctx.db.insert('users', {
				authId: 'local-esl-admin-auth',
				name: 'ESL Admin',
				role: 'teacher',
				status: 'active',
				departmentRoles: { esl: 'admin' }
			});
			const teacherId = await ctx.db.insert('users', {
				authId: 'local-steve-auth',
				name: 'Steve Chen',
				role: 'admin',
				status: 'active',
				departmentRoles: { esl: 'admin', international: 'admin' }
			});
			const cohortId = await ctx.db.insert('esl_cohorts', {
				year: '2026-2027',
				grade: 7,
				level: 'Basic',
				classNumber: '1',
				status: 'active',
				createdAt: 1
			});
			const classId = await ctx.db.insert('esl_classes', {
				cohortId,
				type: 'CLIL',
				name: 'G7 Basic 1 CLIL',
				teacherId,
				status: 'active',
				createdAt: 2
			});
			await ctx.db.insert('teacher_notes', {
				classId,
				date: '2026-09-01',
				teacherId,
				text: 'Day 1 plan',
				updatedAt: 3,
				updatedBy: teacherId
			});
			return { adminId, teacherId };
		});

		try {
			const emailByAuthId: Record<string, string> = {
				'local-esl-admin-auth': 'esl-admin@hwhs.tc.edu.tw',
				'local-steve-auth': 'Steve@hwhs.tc.edu.tw'
			};
			vi.spyOn(authComponent, 'getAnyUserById').mockImplementation(async (_ctx, id) => {
				const email = emailByAuthId[id];
				return email
					? ({
							_id: id,
							name: 'User',
							email,
							emailVerified: true,
							createdAt: 1,
							updatedAt: 1
						} as never)
					: null;
			});

			mockAuthUser({
				_id: adminId,
				authId: 'local-esl-admin-auth',
				name: 'ESL Admin',
				role: 'teacher',
				status: 'active',
				departmentRoles: { esl: 'admin' }
			});

			// 1. Export carries normalized lowercase emails alongside local authIds.
			const exported = await t.query(api.backup.exportData, { department: 'esl' });
			expect(exported.users.find((u) => u._id === teacherId)?.email).toBe('steve@hwhs.tc.edu.tw');

			// Also verify createBackup persists emails on stored backup records.
			const created = await t.mutation(api.backup.createBackup, {
				department: 'esl',
				name: 'Local Export With Emails'
			});
			const stored = await t.run(async (ctx) => ctx.db.get(created.backupId));
			const storedData = stored?.data as
				| { users?: Array<{ _id: string; email?: string }> }
				| undefined;
			expect(storedData?.users?.find((u) => u._id === teacherId)?.email).toBe(
				'steve@hwhs.tc.edu.tw'
			);

			// 2. Simulate importing that local JSON into a prod deployment with different authIds.
			await t.run(async (ctx) => {
				await ctx.db.delete(adminId);
				await ctx.db.delete(teacherId);
				for (const cls of await ctx.db.query('esl_classes').collect()) {
					await ctx.db.delete(cls._id);
				}
				for (const note of await ctx.db.query('teacher_notes').collect()) {
					await ctx.db.delete(note._id);
				}
				for (const cohort of await ctx.db.query('esl_cohorts').collect()) {
					await ctx.db.delete(cohort._id);
				}
			});

			const { prodAdminId, prodTeacherId } = await t.run(async (ctx) => {
				const prodAdminId = await ctx.db.insert('users', {
					authId: 'prod-esl-admin-auth',
					name: 'Prod ESL Admin',
					role: 'teacher',
					status: 'active',
					departmentRoles: { esl: 'admin' }
				});
				const prodTeacherId = await ctx.db.insert('users', {
					authId: 'prod-steve-auth',
					name: 'Steve Chen',
					role: 'admin',
					status: 'active',
					departmentRoles: { esl: 'teacher', international: 'admin' }
				});
				return { prodAdminId, prodTeacherId };
			});

			mockAuthUser({
				_id: prodAdminId,
				authId: 'prod-esl-admin-auth',
				name: 'Prod ESL Admin',
				role: 'teacher',
				status: 'active',
				departmentRoles: { esl: 'admin' }
			});

			const findOne = vi.fn(
				async ({ where }: { model: string; where?: Array<{ field: string; value: unknown }> }) => {
					const emailArg = where?.find((w) => w.field === 'email')?.value;
					if (emailArg === 'steve@hwhs.tc.edu.tw') {
						return { id: 'prod-steve-auth', email: 'steve@hwhs.tc.edu.tw' };
					}
					if (emailArg === 'esl-admin@hwhs.tc.edu.tw') {
						return { id: 'prod-esl-admin-auth', email: 'esl-admin@hwhs.tc.edu.tw' };
					}
					return null;
				}
			);
			vi.spyOn(authComponent, 'adapter').mockImplementation(() => {
				return (() => Promise.resolve({ findOne })) as never;
			});

			const payload = JSON.parse(JSON.stringify(exported));
			const res = await t.mutation(api.backup.restoreFromBackupPayload, {
				backupData: payload,
				department: 'esl'
			});

			expect(res.skippedReferences).toBeUndefined();
			const restoredClasses = await t.run(async (ctx) => ctx.db.query('esl_classes').collect());
			expect(restoredClasses).toHaveLength(1);
			expect(restoredClasses[0].teacherId).toBe(prodTeacherId);

			const restoredNotes = await t.run(async (ctx) => ctx.db.query('teacher_notes').collect());
			expect(restoredNotes).toHaveLength(1);
			expect(restoredNotes[0].teacherId).toBe(prodTeacherId);
			expect(restoredNotes[0].updatedBy).toBe(prodTeacherId);

			const prodTeacher = await t.run(async (ctx) => ctx.db.get(prodTeacherId));
			expect(prodTeacher?.departmentRoles).toEqual({ esl: 'teacher', international: 'admin' });
		} finally {
			vi.restoreAllMocks();
		}
	});
});
