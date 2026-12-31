import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { api } from '../_generated/api';
import type { Id } from '../_generated/dataModel';
import schema from '../schema';
import { ESL_SNAPSHOT_TABLES } from '../shared/backup_snapshot';
import { ensureSystemBehaviors } from '../shared/esl_classroom';
import { convexTest, mockAuthUser, modules, seedEslStaff } from '../test.setup';

const YEAR = '2025-2026';

async function seedWorld() {
	const t = await convexTest(schema, modules);
	await seedEslStaff(t, { authId: 'backup-admin', eslRole: 'admin', signIn: true });
	const teacherId = await seedEslStaff(t, {
		authId: 'backup-teacher',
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
	const classId = classIds[0];
	await t.mutation(api.esl.classes.assignTeacher, { id: classId, teacherId });

	const studentIds: Id<'esl_students'>[] = [];
	for (const [schoolStudentId, englishName] of [
		['10001', 'Alice'],
		['10002', 'Bob']
	] as const) {
		studentIds.push(
			await t.run((ctx) =>
				ctx.db.insert('esl_students', {
					cohortId,
					schoolStudentId,
					englishName,
					chineseName: englishName,
					chineseClass: '01',
					status: 'active',
					enrolledAt: Date.now()
				})
			)
		);
	}

	return { t, teacherId, semesterId, cohortId, classId, studentIds };
}

describe('esl/classroomBackup', () => {
	afterEach(() => vi.restoreAllMocks());

	it('keeps all 7 classroom tables outside ESL_SNAPSHOT_TABLES', () => {
		const snapshotTables: readonly string[] = ESL_SNAPSHOT_TABLES;
		for (const table of [
			'esl_classroom_sessions',
			'esl_group_presets',
			'esl_demerits',
			'esl_communication_slips',
			'esl_grades',
			'esl_classroom_settings',
			'esl_teacher_preferences'
		]) {
			expect(snapshotTables).not.toContain(table);
		}
	});

	it('enforces ESL admin authorization on export and restore', async () => {
		const { t, semesterId } = await seedWorld();
		mockAuthUser({ authId: 'backup-teacher' });
		await expect(
			t.query(api.esl.classroomBackup.exportClassroomPage, {
				semesterId,
				table: 'esl_classroom_sessions'
			})
		).rejects.toThrow();
		await expect(
			t.mutation(api.esl.classroomBackup.restoreClassroomBatch, {
				semesterId,
				records: []
			})
		).rejects.toThrow();
	});

	it('paginates export pages with numItems: 1 across multiple sessions', async () => {
		const { t, semesterId, classId, studentIds } = await seedWorld();
		mockAuthUser({ authId: 'backup-admin' });

		await t.mutation(api.esl.classroom.applyOps, {
			classId,
			semesterId,
			date: '2025-09-01',
			opId: 'op-1',
			action: 'plus',
			studentIds: [studentIds[0]]
		});
		await t.mutation(api.esl.classroom.applyOps, {
			classId,
			semesterId,
			date: '2025-09-02',
			opId: 'op-2',
			action: 'absent',
			studentIds: [studentIds[1]]
		});

		const page1 = await t.query(api.esl.classroomBackup.exportClassroomPage, {
			semesterId,
			table: 'esl_classroom_sessions',
			numItems: 1
		});
		expect(page1.records).toHaveLength(1);
		expect(page1.isDone).toBe(false);

		const page2 = await t.query(api.esl.classroomBackup.exportClassroomPage, {
			semesterId,
			table: 'esl_classroom_sessions',
			cursor: page1.continueCursor,
			numItems: 1
		});
		expect(page2.records).toHaveLength(1);
		if (!page2.isDone) {
			const page3 = await t.query(api.esl.classroomBackup.exportClassroomPage, {
				semesterId,
				table: 'esl_classroom_sessions',
				cursor: page2.continueCursor,
				numItems: 1
			});
			expect(page3.records).toHaveLength(0);
			expect(page3.isDone).toBe(true);
		}
	});

	it('round-trips all 5 tables across remapped Convex IDs and is idempotent on re-run', async () => {
		const { t, teacherId, semesterId, cohortId, classId, studentIds } = await seedWorld();
		mockAuthUser({ authId: 'backup-admin' });

		// Seed session + groups
		await t.mutation(api.esl.classroom.applyOps, {
			classId,
			semesterId,
			date: '2025-09-01',
			opId: 's1',
			action: 'noBook',
			studentIds: [studentIds[0]]
		});
		await t.mutation(api.esl.classroom.applyOps, {
			classId,
			semesterId,
			date: '2025-09-01',
			opId: 's2',
			action: 'plus',
			studentIds: [studentIds[1]]
		});
		await t.mutation(api.esl.classroom.saveSessionGroups, {
			classId,
			semesterId,
			date: '2025-09-01',
			kind: 'pairs',
			teams: [{ id: 'p1', name: 'Pair 1', color: '#059669', studentIds }]
		});
		const awarded = await t.mutation(api.esl.classroom.awardBehavior, {
			classId,
			semesterId,
			date: '2025-09-01',
			opId: 'beh-backup-1',
			studentIds: [studentIds[0]],
			polarity: 'positive',
			points: 3,
			behaviorId: 'pos-great',
			label: 'Great answer',
			isTemp: false
		});
		const customBehaviors = ensureSystemBehaviors([
			{
				id: 'pos-custom',
				polarity: 'positive' as const,
				label: 'Bonus star',
				points: 4,
				shortcutCode: 'KeyB'
			}
		]);
		const customRewards = [
			{
				id: 'rew-custom',
				label: 'Sticker pack',
				points: 10,
				shortcutCode: 'KeyK'
			}
		];

		// Seed settings (thresholdM = 1 so we can issue demerits easily)
		await t.mutation(api.esl.classroom.saveSettings, {
			classId,
			thresholdM: 1,
			thresholdW: 2,
			demeritPointCap: 3,
			showDisruptorsOnProjector: false,
			showMissBadgesOnProjector: true,
			bellCurveMean: 88,
			bellCurveSd: 4,
			bellCurveMin: 70,
			bellCurveMax: 99,
			bellCurveWeightM: 2,
			bellCurveWeightW: 1,
			bellCurveWeightLate: 0.5
		});
		await t.mutation(api.esl.classroom.saveClassBehaviors, {
			classId,
			behaviors: customBehaviors,
			doubleTapBehaviorId: customBehaviors[0].id
		});
		await t.mutation(api.esl.classroom.saveClassRewards, {
			classId,
			rewards: customRewards
		});
		await t.mutation(api.esl.classroom.saveGroupPreset, {
			classId,
			name: 'Saved Preset',
			kind: 'pairs',
			teams: [{ id: 'p1', name: 'Pair 1', color: '#059669', studentIds }],
			seats: [{ seatId: 'r0c0', studentId: studentIds[0], x: 0, y: 0 }]
		});

		// Seed active + revoked demerits with strictly monotonic timestamps
		let clock = 1_700_000_000_000;
		vi.spyOn(Date, 'now').mockImplementation(() => (clock += 1000));
		const demeritA = await t.mutation(api.esl.classroom.issueDemerit, {
			classId,
			semesterId,
			studentId: studentIds[0],
			trigger: 'noBook',
			note: 'First miss'
		});
		await t.mutation(api.esl.classroom.revokeDemerit, {
			demeritId: demeritA.demeritId,
			reason: 'Found book'
		});
		await t.mutation(api.esl.classroom.issueDemerit, {
			classId,
			semesterId,
			studentId: studentIds[0],
			trigger: 'noBook',
			note: 'Active demerit'
		});

		// Seed grade block
		await t.mutation(api.esl.grades.patchGradeCells, {
			classId,
			semesterId,
			examAnchor: 'Exam 1',
			patches: [
				{ studentId: studentIds[0], colKey: 'wb1', value: 92 },
				{ studentId: studentIds[1], colKey: 'attitude', value: 0 }
			]
		});

		// Seed character assignments + redeem character change (records prevCharacterId/newCharacterId)
		await t.mutation(api.esl.classroom.setStudentCharacter, {
			classId,
			studentId: studentIds[0],
			characterId: 'cat',
			allowSwap: true
		});
		await t.mutation(api.esl.classroom.setStudentCharacter, {
			classId,
			studentId: studentIds[1],
			characterId: 'panda',
			allowSwap: true
		});
		await t.mutation(api.esl.classroom.awardBehavior, {
			classId,
			semesterId,
			date: '2025-09-01',
			opId: 'beh-backup-earn',
			studentIds: [studentIds[0]],
			polarity: 'positive',
			points: 10,
			label: 'Earn 1',
			isTemp: true
		});
		await t.mutation(api.esl.classroom.awardBehavior, {
			classId,
			semesterId,
			date: '2025-09-01',
			opId: 'beh-backup-earn-2',
			studentIds: [studentIds[0]],
			polarity: 'positive',
			points: 10,
			label: 'Earn 2',
			isTemp: true
		});
		await t.mutation(api.esl.classroom.awardBehavior, {
			classId,
			semesterId,
			date: '2025-09-01',
			opId: 'beh-backup-earn-3',
			studentIds: [studentIds[0]],
			polarity: 'positive',
			points: 10,
			label: 'Earn 3',
			isTemp: true
		});
		for (const opId of ['beh-backup-earn-4', 'beh-backup-earn-5', 'beh-backup-earn-6'] as const) {
			await t.mutation(api.esl.classroom.awardBehavior, {
				classId,
				semesterId,
				date: '2025-09-01',
				opId,
				studentIds: [studentIds[0]],
				polarity: 'positive',
				points: 20,
				label: 'Earn extra',
				isTemp: true
			});
		}
		await t.mutation(api.esl.seating.createChart, {
			classId,
			name: 'Regular',
			seats: [
				{ seatId: 'r0c0', studentId: studentIds[0], x: 0, y: 0 },
				{ seatId: 'r0c1', studentId: studentIds[1], x: 1, y: 0 }
			]
		});
		await t.mutation(api.esl.classroom.redeemCharacterChange, {
			classId,
			semesterId,
			date: '2025-09-01',
			opId: 'red-backup-char',
			studentId: studentIds[0],
			points: 30,
			rewardId: 'rew-character',
			label: 'Unlock Mini Knight',
			isTemp: false,
			characterId: 'mini_knight'
		});
		await t.mutation(api.esl.classroom.redeemSeatChange, {
			classId,
			semesterId,
			date: '2025-09-01',
			opId: 'red-backup-seat',
			studentId: studentIds[0],
			targetStudentId: studentIds[1],
			points: 45,
			rewardId: 'rew-seats',
			label: 'Change seats',
			isTemp: false
		});

		// Seed teacher preferences
		mockAuthUser({ authId: 'backup-teacher' });
		await t.mutation(api.esl.classroom.saveTeacherPreferences, {
			shortcuts: { plus: 'KeyJ' }
		});
		await t.mutation(api.esl.classroom.saveClassroomViewMode, {
			classroomViewMode: 'grid'
		});
		await t.mutation(api.esl.classroom.saveCustomViolationReasons, {
			customViolationReasons: [{ id: 'cv-1', en: 'Using phone', zh: '上課滑手機' }]
		});
		await t.mutation(api.esl.classroom.issueManualViolations, {
			classId,
			semesterId,
			studentIds: [studentIds[1]],
			reasons: [{ en: 'Absentminded', zh: '上課不專心' }],
			incidentDate: '2025-09-02',
			period: 5,
			note: 'Manual slip'
		});
		await t.mutation(api.esl.whiteSlips.createWhiteSlips, {
			classId,
			semesterId,
			assignmentCode: 'recording',
			assignedDate: '9/1',
			dueDate: '9/8',
			lateDate: '9/15',
			entries: [{ studentId: studentIds[0], statusCode: '0' }]
		});
		mockAuthUser({ authId: 'backup-admin' });

		// Export all 7 tables
		const tables = [
			'esl_classroom_sessions',
			'esl_group_presets',
			'esl_demerits',
			'esl_communication_slips',
			'esl_grades',
			'esl_classroom_settings',
			'esl_teacher_preferences'
		] as const;
		const exported = [];
		for (const table of tables) {
			const page = await t.query(api.esl.classroomBackup.exportClassroomPage, {
				semesterId,
				table
			});
			exported.push(...page.records);
		}
		expect(exported).toHaveLength(9); // 1 session, 1 group preset, 3 demerits, 1 white slip, 1 grade doc, 1 settings, 1 prefs

		// Delete World A completely and recreate fresh entities with brand-new Convex _ids
		await t.run(async (ctx) => {
			for (const table of tables) {
				const rows = await ctx.db.query(table).collect();
				for (const row of rows) await ctx.db.delete(row._id);
			}
			for (const sid of studentIds) await ctx.db.delete(sid);
			const classes = await ctx.db
				.query('esl_classes')
				.withIndex('by_cohortId', (q) => q.eq('cohortId', cohortId))
				.collect();
			for (const cls of classes) await ctx.db.delete(cls._id);
			await ctx.db.delete(cohortId);
			await ctx.db.delete(semesterId);
		});

		const newSemesterId = await t.mutation(api.esl.semesters.create, {
			year: YEAR,
			term: 'S1',
			startDate: '2025-09-01',
			eslRoomLimit: 'E'
		});
		const recreated = await t.mutation(api.esl.cohorts.create, {
			year: YEAR,
			grade: 7,
			level: 'Elementary',
			classNumber: '1'
		});
		const newClassId = recreated.classIds[0];
		await t.mutation(api.esl.classes.assignTeacher, { id: newClassId, teacherId });
		const newStudentIds: Id<'esl_students'>[] = [];
		for (const [schoolStudentId, englishName] of [
			['10001', 'Alice'],
			['10002', 'Bob']
		] as const) {
			newStudentIds.push(
				await t.run((ctx) =>
					ctx.db.insert('esl_students', {
						cohortId: recreated.cohortId,
						schoolStudentId,
						englishName,
						chineseName: englishName,
						chineseClass: '01',
						status: 'active',
						enrolledAt: Date.now()
					})
				)
			);
		}
		expect(newClassId).not.toBe(classId);
		expect(newSemesterId).not.toBe(semesterId);

		// Restore into new IDs
		const restore1 = await t.mutation(api.esl.classroomBackup.restoreClassroomBatch, {
			semesterId: newSemesterId,
			records: exported
		});
		expect(restore1).toEqual({
			restoredCount: 9,
			updatedCount: 0,
			skippedCount: 0,
			skippedReasons: []
		});

		// Assert all 5 tables restored with new IDs
		const restoredSession = await t.query(api.esl.classroom.getSession, {
			classId: newClassId,
			date: '2025-09-01'
		});
		expect(restoredSession?.groups?.kind).toBe('pairs');
		expect(restoredSession?.groups?.teams[0].studentIds).toEqual(newStudentIds);
		expect(restoredSession?.entries.find((e) => e.schoolStudentId === '10002')?.plus).toBe(1);
		expect(restoredSession?.behaviorEvents).toHaveLength(7);
		expect(restoredSession?.behaviorEvents?.[0]).toMatchObject({
			eventId: awarded.eventIds[0],
			studentId: newStudentIds[0],
			label: 'Great answer',
			points: 3
		});
		expect(restoredSession?.redemptionEvents?.[0]).toMatchObject({
			studentId: newStudentIds[0],
			label: 'Unlock Mini Knight',
			points: 30,
			prevCharacterId: 'cat',
			newCharacterId: 'mini_knight'
		});
		expect(restoredSession?.redemptionEvents?.[1]).toMatchObject({
			studentId: newStudentIds[0],
			swapWithStudentId: newStudentIds[1],
			swapWithSchoolStudentId: '10002',
			label: 'Change seats',
			points: 45,
			rewardId: 'rew-seats'
		});

		const restoredDemerits = await t.query(api.esl.classroom.listDemerits, {
			classId: newClassId,
			semesterId: newSemesterId
		});
		expect(restoredDemerits).toHaveLength(3);
		expect(restoredDemerits.some((d) => d.revokeReason === 'Found book' && d.revokedAt)).toBe(true);
		expect(restoredDemerits.some((d) => d.note === 'Active demerit' && !d.revokedAt)).toBe(true);
		expect(
			restoredDemerits.some(
				(d) =>
					d.trigger === 'manual' &&
					d.incidentDate === '2025-09-02' &&
					d.period === 5 &&
					d.printStatus === 'queued' &&
					d.reasons?.[0]?.en === 'Absentminded' &&
					d.reasons?.[0]?.zh === '上課不專心'
			)
		).toBe(true);

		const restoredWhiteSlips = await t.query(api.esl.whiteSlips.listClassWhiteSlips, {
			classId: newClassId,
			semesterId: newSemesterId
		});
		expect(restoredWhiteSlips.slips).toHaveLength(1);
		expect(restoredWhiteSlips.slips[0]).toMatchObject({
			schoolStudentId: '10001',
			assignmentCode: 'recording',
			assignmentEn: 'Recording',
			statusCode: '0',
			assignedDate: '9/1',
			dueDate: '9/8',
			lateDate: '9/15',
			printStatus: 'queued'
		});

		const restoredGrades = await t.query(api.esl.grades.getBlockGrades, {
			classId: newClassId,
			semesterId: newSemesterId,
			examAnchor: 'Exam 1',
			blockStartDate: '2025-09-01',
			blockEndDate: '2025-10-15'
		});
		expect(restoredGrades.rows.find((r) => r.schoolStudentId === '10001')?.scores.wb1).toBe(92);
		expect(restoredGrades.rows.find((r) => r.schoolStudentId === '10002')?.scores.attitude).toBe(0);

		const restoredSettings = await t.query(api.esl.classroom.getSettings, {
			classId: newClassId
		});
		expect(restoredSettings).toMatchObject({
			thresholdM: 1,
			thresholdW: 2,
			demeritPointCap: 3,
			showDisruptorsOnProjector: false,
			bellCurveMean: 88,
			bellCurveWeightLate: 0.5,
			hasCustomBehaviors: true,
			behaviors: customBehaviors,
			doubleTapBehaviorId: customBehaviors[0].id,
			hasCustomRewards: true,
			rewards: customRewards,
			studentCharacters: {
				[newStudentIds[0]]: 'mini_knight',
				[newStudentIds[1]]: 'panda'
			}
		});
		const restoredPresets = await t.query(api.esl.classroom.listGroupPresets, {
			classId: newClassId
		});
		expect(restoredPresets).toHaveLength(1);
		expect(restoredPresets[0]).toMatchObject({
			name: 'Saved Preset',
			kind: 'pairs',
			seats: [{ seatId: 'r0c0', studentId: newStudentIds[0], x: 0, y: 0 }]
		});

		mockAuthUser({ authId: 'backup-teacher' });
		const restoredPrefs = await t.query(api.esl.classroom.getTeacherPreferences, {});
		expect(restoredPrefs.shortcuts.plus).toBe('KeyJ');
		expect(restoredPrefs.classroomViewMode).toBe('grid');
		expect(restoredPrefs.customViolationReasons).toEqual([
			{ id: 'cv-1', en: 'Using phone', zh: '上課滑手機' }
		]);

		// Re-run restore -> idempotent
		mockAuthUser({ authId: 'backup-admin' });
		const restore2 = await t.mutation(api.esl.classroomBackup.restoreClassroomBatch, {
			semesterId: newSemesterId,
			records: exported
		});
		expect(restore2).toEqual({
			restoredCount: 0,
			updatedCount: 9,
			skippedCount: 0,
			skippedReasons: []
		});
		expect(
			await t.query(api.esl.whiteSlips.listClassWhiteSlips, {
				classId: newClassId,
				semesterId: newSemesterId
			})
		).toMatchObject({ slips: [expect.objectContaining({ schoolStudentId: '10001' })] });
		expect(
			await t.query(api.esl.classroom.listDemerits, {
				classId: newClassId,
				semesterId: newSemesterId
			})
		).toHaveLength(3);
	});

	it('skips unresolvable natural keys gracefully while restoring valid records', async () => {
		const { t, semesterId } = await seedWorld();
		mockAuthUser({ authId: 'backup-admin' });

		const result = await t.mutation(api.esl.classroomBackup.restoreClassroomBatch, {
			semesterId,
			records: [
				{
					table: 'esl_classroom_settings',
					classKey: {
						year: YEAR,
						grade: 7,
						level: 'Elementary',
						classNumber: '1',
						type: 'CLIL'
					},
					thresholdM: 4,
					thresholdW: 4,
					demeritPointCap: 2,
					showDisruptorsOnProjector: true,
					showMissBadgesOnProjector: true
				},
				{
					table: 'esl_demerits',
					classKey: {
						year: YEAR,
						grade: 9,
						level: 'Advanced',
						classNumber: '99',
						type: 'G9'
					},
					schoolStudentId: '99999',
					trigger: 'noBook',
					kind: 'point',
					consumedDates: ['2025-09-01'],
					issuedAt: 1000
				}
			]
		});
		expect(result.restoredCount).toBe(1);
		expect(result.skippedCount).toBe(1);
		expect(result.skippedReasons).toHaveLength(1);
	});
});
