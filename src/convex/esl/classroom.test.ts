import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { api } from '../_generated/api';
import type { Id } from '../_generated/dataModel';
import {
	cloneDefaultClassroomBehaviors,
	ensureSystemBehaviors,
	SYSTEM_NO_BOOK_BEHAVIOR_ID,
	SYSTEM_NO_HW_BEHAVIOR_ID
} from '../shared/esl_classroom';
import schema from '../schema';
import { convexTest, mockAuthUser, modules, seedEslStaff } from '../test.setup';

const YEAR = '2025-2026';
async function setup() {
	const t = await convexTest(schema, modules);
	await seedEslStaff(t, { authId: 'class-admin', eslRole: 'admin' });
	const teacherId = await seedEslStaff(t, {
		authId: 'class-teacher',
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
	const { cohortId, classIds } = await t.mutation(api.esl.cohorts.create, {
		year: YEAR,
		grade: 7,
		level: 'Elementary',
		classNumber: '1'
	});
	const [classId, siblingId] = classIds;
	await t.mutation(api.esl.classes.assignTeacher, { id: classId, teacherId });
	const studentIds: Id<'esl_students'>[] = [];
	for (const [schoolStudentId, englishName] of [
		['10001', 'A'],
		['10002', 'B'],
		['10003', 'C']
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
	return { t, classId, siblingId, semesterId, studentIds };
}
const auth = (authId: string) => mockAuthUser({ authId });
const defaults = {
	thresholdM: 2,
	thresholdW: 2,
	demeritPointCap: 3,
	showDisruptorsOnProjector: true,
	showMissBadgesOnProjector: true
};

describe('esl/classroom Convex functions', () => {
	afterEach(() => vi.restoreAllMocks());
	it('saves and clears dated classroom groups', async () => {
		const { t, classId, semesterId, studentIds } = await setup();
		auth('class-teacher');
		await t.mutation(api.esl.classroom.saveSessionGroups, {
			classId,
			semesterId,
			date: '2025-09-02',
			kind: 'pairs',
			teams: [{ id: 'pair-1', name: 'Pair 1', color: '#f00', studentIds: studentIds.slice(0, 2) }]
		});
		expect(
			(await t.query(api.esl.classroom.getSession, { classId, date: '2025-09-02' }))?.groups?.kind
		).toBe('pairs');
		await t.mutation(api.esl.classroom.clearSessionGroups, { classId, date: '2025-09-02' });
		expect(
			(await t.query(api.esl.classroom.getSession, { classId, date: '2025-09-02' }))?.groups
		).toBeUndefined();
	});
	it('restricts classroom reads and writes to the assigned teacher or ESL admin', async () => {
		const { t, classId, semesterId, studentIds } = await setup();
		auth('class-other');
		const studentId = studentIds[0];
		for (const result of [
			t.query(api.esl.classroom.getSession, { classId, date: '2025-09-02' }),
			t.query(api.esl.classroom.getSettings, { classId }),
			t.query(api.esl.classroom.listDemerits, { classId, semesterId }),
			t.mutation(api.esl.classroom.applyOps, {
				classId,
				semesterId,
				date: '2025-09-02',
				opId: 'x',
				action: 'plus',
				studentIds: []
			}),
			t.mutation(api.esl.classroom.issueDemerit, {
				classId,
				semesterId,
				studentId,
				trigger: 'noBook'
			})
		])
			await expect(result).rejects.toThrow(/Forbidden/i);
		auth('class-teacher');
		await t.query(api.esl.classroom.getSettings, { classId });
		auth('class-admin');
		await t.query(api.esl.classroom.getSettings, { classId });
	});
	it('applies sparse counters, attendance toggles, mixed multi-selects, idempotency and undo', async () => {
		const { t, classId, semesterId, studentIds } = await setup();
		auth('class-teacher');
		const apply = (
			action: 'plus' | 'minus' | 'absent' | 'late' | 'noBook' | 'noHw' | 'markRemainingPresent',
			ids: Id<'esl_students'>[],
			opId: string
		) =>
			t.mutation(api.esl.classroom.applyOps, {
				classId,
				semesterId,
				date: '2025-09-02',
				opId,
				action,
				studentIds: ids
			});
		await apply('plus', [studentIds[0]], 'p1');
		await apply('minus', [studentIds[0]], 'm1');
		let session = await t.query(api.esl.classroom.getSession, { classId, date: '2025-09-02' });
		expect(session?.entries[0]).toMatchObject({ plus: 1, minus: 1 });
		await apply('plus', [studentIds[0]], 'p1');
		expect(
			(await t.query(api.esl.classroom.getSession, { classId, date: '2025-09-02' }))?.entries[0]
				.plus
		).toBe(1);
		for (const [action, expected, cleared] of [
			['absent', 'absent', 'present'],
			['late', 'late', 'present'],
			['noBook', true, false],
			['noHw', true, false]
		] as const) {
			await apply(action, [studentIds[1]], `${action}1`);
			session = await t.query(api.esl.classroom.getSession, { classId, date: '2025-09-02' });
			expect(
				session?.entries.find((e) => e.studentId === studentIds[1])?.[
					action === 'absent' || action === 'late' ? 'att' : action
				]
			).toBe(expected);
			await apply(action, [studentIds[1]], `${action}2`);
			session = await t.query(api.esl.classroom.getSession, { classId, date: '2025-09-02' });
			const entry = session?.entries.find((e) => e.studentId === studentIds[1]);
			expect(action === 'absent' || action === 'late' ? entry?.att : entry?.[action]).toBe(cleared);
		}
		await apply('absent', [studentIds[0], studentIds[1]], 'mixed');
		session = await t.query(api.esl.classroom.getSession, { classId, date: '2025-09-02' });
		expect(session?.entries.filter((e) => e.att === 'absent')).toHaveLength(2);
		await apply('absent', [studentIds[0], studentIds[1]], 'alloff');
		expect(
			(await t.query(api.esl.classroom.getSession, { classId, date: '2025-09-02' }))?.entries.every(
				(e) => e.att !== 'absent'
			)
		).toBe(true);
		await apply('markRemainingPresent', [], 'mark');
		session = await t.query(api.esl.classroom.getSession, { classId, date: '2025-09-02' });
		expect(session?.entries.filter((e) => e.att === 'present')).toHaveLength(3);
		const undo = await t.mutation(api.esl.classroom.undoLastOp, { classId, date: '2025-09-02' });
		expect(undo.undone).toBe(true);
		await apply('plus', [studentIds[2]], 'undoSparse');
		await t.mutation(api.esl.classroom.undoLastOp, { classId, date: '2025-09-02' });
		expect(
			(await t.query(api.esl.classroom.getSession, { classId, date: '2025-09-02' }))?.entries.some(
				(e) => e.studentId === studentIds[2]
			)
		).toBe(false);
	});
	it('validates settings and shortcut preferences', async () => {
		const { t, classId } = await setup();
		auth('class-teacher');
		await t.mutation(api.esl.classroom.saveSettings, { classId, ...defaults, thresholdM: 10 });
		await expect(
			t.mutation(api.esl.classroom.saveSettings, { classId, ...defaults, thresholdM: 11 })
		).rejects.toThrow(/1 to 10/i);
		await expect(
			t.mutation(api.esl.classroom.saveSettings, { classId, ...defaults, bellCurveMax: 101 })
		).rejects.toThrow(/between 0 and 100/i);
		await t.mutation(api.esl.classroom.saveTeacherPreferences, {
			shortcuts: { help: 'Slash', plus: 'KeyQ' }
		});
		for (const code of ['Escape', 'Slash', 'Tab', 'Enter'])
			await expect(
				t.mutation(api.esl.classroom.saveTeacherPreferences, { shortcuts: { plus: code } })
			).rejects.toThrow(/reserved/i);
		await expect(
			t.mutation(api.esl.classroom.saveTeacherPreferences, {
				shortcuts: { plus: 'KeyQ', minus: 'KeyQ' }
			})
		).rejects.toThrow(/unique/i);
	});
	it('summarizes dates strictly before the cutoff and returns dates newest first', async () => {
		const { t, classId, semesterId, studentIds } = await setup();
		auth('class-teacher');
		await t.run(async (ctx) => {
			for (const [date, attendanceTakenAt, att] of [
				['2025-09-01', 100, 'absent'],
				['2025-09-02', 200, 'present'],
				['2025-09-03', 300, 'absent']
			] as const) {
				await ctx.db.insert('esl_classroom_sessions', {
					classId,
					semesterId,
					date,
					attendanceTakenAt,
					entries: [
						{
							studentId: studentIds[0],
							schoolStudentId: '10001',
							att,
							noBook: true,
							noHw: date === '2025-09-01'
						}
					],
					updatedAt: 1,
					updatedBy: (await ctx.db.query('users').first())!._id
				});
			}
		});
		const summary = await t.query(api.esl.classroom.getPriorSemesterSummary, {
			classId,
			semesterId,
			beforeDate: '2025-09-03'
		});
		expect(summary.priorDates).toEqual(['2025-09-02', '2025-09-01']);
		expect(summary.mostRecentPrior).toMatchObject({
			date: '2025-09-02',
			attendanceTakenAt: 200,
			absentStudentIds: []
		});
		expect(summary.noBookDatesByStudent[studentIds[0]]).toEqual(['2025-09-01', '2025-09-02']);
		expect(summary.noHwDatesByStudent[studentIds[0]]).toEqual(['2025-09-01']);
		expect(await t.query(api.esl.classroom.listSessionDates, { classId, semesterId })).toEqual([
			'2025-09-03',
			'2025-09-02',
			'2025-09-01'
		]);
	});
	it('issues escalating demerits from oldest misses and restores dates on revoke', async () => {
		const { t, classId, semesterId, studentIds } = await setup();
		auth('class-teacher');
		await t.mutation(api.esl.classroom.saveSettings, { classId, ...defaults, thresholdM: 1 });
		for (const date of ['2025-09-01', '2025-09-02', '2025-09-03', '2025-09-04'])
			await t.mutation(api.esl.classroom.applyOps, {
				classId,
				semesterId,
				date,
				opId: date,
				action: 'noBook',
				studentIds: [studentIds[0]]
			});
		await expect(
			t.mutation(api.esl.classroom.issueDemerit, {
				classId,
				semesterId,
				studentId: studentIds[1],
				trigger: 'noBook'
			})
		).rejects.toThrow(/not enough/i);
		const first = await t.mutation(api.esl.classroom.issueDemerit, {
			classId,
			semesterId,
			studentId: studentIds[0],
			trigger: 'noBook'
		});
		expect(first).toMatchObject({ kind: 'point', consumedDates: ['2025-09-01'] });
		await t.mutation(api.esl.classroom.revokeDemerit, { demeritId: first.demeritId });
		await expect(
			t.mutation(api.esl.classroom.revokeDemerit, { demeritId: first.demeritId })
		).rejects.toThrow(/already revoked/i);
		const restored = await t.mutation(api.esl.classroom.issueDemerit, {
			classId,
			semesterId,
			studentId: studentIds[0],
			trigger: 'noBook'
		});
		expect(restored.consumedDates).toEqual(['2025-09-01']);
	});
	it('escalates capped demerits per class independently', async () => {
		const { t, classId, siblingId, semesterId, studentIds } = await setup();
		auth('class-admin');
		await t.mutation(api.esl.classes.assignTeacher, {
			id: siblingId,
			teacherId: await t.run(
				async (ctx) =>
					(await ctx.db
						.query('users')
						.filter((q) => q.eq(q.field('authId'), 'class-other'))
						.first())!._id
			)
		});
		auth('class-teacher');
		await t.mutation(api.esl.classroom.saveSettings, { classId, ...defaults, thresholdM: 1 });
		for (const [index, date] of [
			'2025-09-01',
			'2025-09-02',
			'2025-09-03',
			'2025-09-04'
		].entries()) {
			await t.mutation(api.esl.classroom.applyOps, {
				classId,
				semesterId,
				date,
				opId: date,
				action: 'noBook',
				studentIds: [studentIds[0]]
			});
			const award = await t.mutation(api.esl.classroom.issueDemerit, {
				classId,
				semesterId,
				studentId: studentIds[0],
				trigger: 'noBook'
			});
			expect(award.kind).toBe(index < 3 ? 'point' : 'official');
		}
		auth('class-other');
		await t.mutation(api.esl.classroom.saveSettings, {
			classId: siblingId,
			...defaults,
			thresholdM: 1
		});
		await t.mutation(api.esl.classroom.applyOps, {
			classId: siblingId,
			semesterId,
			date: '2025-09-01',
			opId: 'sib',
			action: 'noBook',
			studentIds: [studentIds[0]]
		});
		expect(
			(
				await t.mutation(api.esl.classroom.issueDemerit, {
					classId: siblingId,
					semesterId,
					studentId: studentIds[0],
					trigger: 'noBook'
				})
			).kind
		).toBe('point');
	});
	it('restores attendance timestamps when undoing attendance operations', async () => {
		const { t, classId, semesterId, studentIds } = await setup();
		auth('class-teacher');
		const apply = (opId: string) =>
			t.mutation(api.esl.classroom.applyOps, {
				classId,
				semesterId,
				date: '2025-09-02',
				opId,
				action: 'absent',
				studentIds: [studentIds[0]]
			});
		await apply('a1');
		let session = await t.query(api.esl.classroom.getSession, { classId, date: '2025-09-02' });
		expect(session?.attendanceTakenAt).toEqual(expect.any(Number));
		const t1 = session?.attendanceTakenAt;
		await apply('a2');
		const t2 = (await t.query(api.esl.classroom.getSession, { classId, date: '2025-09-02' }))
			?.attendanceTakenAt;
		expect(t2).toEqual(expect.any(Number));
		await t.mutation(api.esl.classroom.undoLastOp, { classId, date: '2025-09-02' });
		session = await t.query(api.esl.classroom.getSession, { classId, date: '2025-09-02' });
		expect(session?.attendanceTakenAt).toBe(t1);
		await t.mutation(api.esl.classroom.undoLastOp, { classId, date: '2025-09-02' });
		session = await t.query(api.esl.classroom.getSession, { classId, date: '2025-09-02' });
		expect(session?.attendanceTakenAt).toBeUndefined();
		expect(session?.entries).toEqual([]);
	});
	it('checks saveSessionGroups authorization and cohort membership', async () => {
		const { t, classId, semesterId, studentIds } = await setup();
		auth('class-other');
		const teams = [{ id: 'g', name: 'Group', color: '#f00', studentIds: [studentIds[0]] }];
		await expect(
			t.mutation(api.esl.classroom.saveSessionGroups, {
				classId,
				semesterId,
				date: '2025-09-02',
				kind: 'pairs',
				teams
			})
		).rejects.toThrow(/Forbidden/i);
		auth('class-admin');
		const otherCohort = await t.mutation(api.esl.cohorts.create, {
			year: YEAR,
			grade: 8,
			level: 'Elementary',
			classNumber: '2'
		});
		const foreignId = await t.run((ctx) =>
			ctx.db.insert('esl_students', {
				cohortId: otherCohort.cohortId,
				schoolStudentId: '20001',
				englishName: 'Other',
				chineseName: 'Other',
				chineseClass: '02',
				status: 'active',
				enrolledAt: Date.now()
			})
		);
		auth('class-teacher');
		await expect(
			t.mutation(api.esl.classroom.saveSessionGroups, {
				classId,
				semesterId,
				date: '2025-09-02',
				kind: 'pairs',
				teams: [{ ...teams[0], studentIds: [foreignId] }]
			})
		).rejects.toThrow(/cohort/i);
	});
	it('getHubScheduleStatus returns current/next classes and skips holidays', async () => {
		const { t, classId, semesterId } = await setup();
		await t.run(async (ctx) => {
			await ctx.db.insert('esl_class_meetings', {
				classId,
				year: YEAR,
				day: 'Monday',
				period: 2
			});
			await ctx.db.insert('esl_class_meetings', {
				classId,
				year: YEAR,
				day: 'Wednesday',
				period: 5
			});
		});

		auth('class-teacher');
		const duringP2 = await t.query(api.esl.classroom.getHubScheduleStatus, {
			todayDate: '2025-09-01',
			minutesNow: 545
		});
		expect(duringP2.currentClass).toMatchObject({
			classId,
			period: 2,
			startTime: '09:10',
			endTime: '10:00'
		});

		const beforeP2 = await t.query(api.esl.classroom.getHubScheduleStatus, {
			todayDate: '2025-09-01',
			minutesNow: 510
		});
		expect(beforeP2.currentClass).toBeNull();
		expect(beforeP2.nextClass).toMatchObject({
			classId,
			date: '2025-09-01',
			period: 2
		});

		await t.run(async (ctx) => {
			await ctx.db.insert('esl_events', {
				semesterId,
				type: 'no_school',
				title: 'Holiday',
				target: 'all',
				date: '2025-09-01'
			});
		});

		const onHoliday = await t.query(api.esl.classroom.getHubScheduleStatus, {
			todayDate: '2025-09-01',
			minutesNow: 545
		});
		expect(onHoliday.currentClass).toBeNull();
		expect(onHoliday.nextClass).toMatchObject({
			classId,
			date: '2025-09-03',
			period: 5
		});
	});
	it('getHubScheduleStatus opens 10 min before P1, avoids duplicate nextClass, and prefers upcoming P2 over ended P1 grace', async () => {
		const { t, classId } = await setup();
		const { classIds: secondClassIds } = await t.mutation(api.esl.cohorts.create, {
			year: YEAR,
			grade: 8,
			level: 'Elementary',
			classNumber: '1'
		});
		const p2ClassId = secondClassIds[0];
		await t.run(async (ctx) => {
			const cls = await ctx.db.get(classId);
			if (!cls?.teacherId) throw new Error('Expected teacherId on classId');
			await ctx.db.patch(p2ClassId, { teacherId: cls.teacherId });
			await ctx.db.insert('esl_class_meetings', {
				classId,
				year: YEAR,
				day: 'Monday',
				period: 1
			});
			await ctx.db.insert('esl_class_meetings', {
				classId: p2ClassId,
				year: YEAR,
				day: 'Monday',
				period: 2
			});
		});

		auth('class-teacher');
		// 07:59 (479): 11 min before P1 (08:10) -> no current class, next is P1
		const beforePrep = await t.query(api.esl.classroom.getHubScheduleStatus, {
			todayDate: '2025-09-01',
			minutesNow: 479
		});
		expect(beforePrep.currentClass).toBeNull();
		expect(beforePrep.nextClass).toMatchObject({
			classId,
			date: '2025-09-01',
			period: 1,
			startTime: '08:10',
			endTime: '09:00'
		});

		// 08:00 (480): 10 min before P1 (08:10) -> current is P1, next is P2 (never duplicates P1)
		const prepWindow = await t.query(api.esl.classroom.getHubScheduleStatus, {
			todayDate: '2025-09-01',
			minutesNow: 480
		});
		expect(prepWindow.currentClass).toMatchObject({
			classId,
			date: '2025-09-01',
			period: 1,
			startTime: '08:10',
			endTime: '09:00'
		});
		expect(prepWindow.nextClass).toMatchObject({
			classId: p2ClassId,
			date: '2025-09-01',
			period: 2
		});

		// 09:02 (542): inside P1's 5-min post-bell grace AND 8 min before P2 (09:10) -> prefers upcoming P2
		const recessBetween = await t.query(api.esl.classroom.getHubScheduleStatus, {
			todayDate: '2025-09-01',
			minutesNow: 542
		});
		expect(recessBetween.currentClass).toMatchObject({
			classId: p2ClassId,
			date: '2025-09-01',
			period: 2,
			startTime: '09:10',
			endTime: '10:00'
		});
		expect(recessBetween.nextClass).toMatchObject({
			classId,
			date: '2025-09-08',
			period: 1
		});
	});
	it('awards structured behaviors, supports temp defaults, idempotency, single reversal, and undo interactions', async () => {
		const { t, classId, semesterId, studentIds } = await setup();
		auth('class-other');
		await expect(
			t.mutation(api.esl.classroom.awardBehavior, {
				classId,
				semesterId,
				date: '2025-09-02',
				opId: 'unauth',
				studentIds: [studentIds[0]],
				polarity: 'positive',
				points: 2,
				label: 'Helping',
				isTemp: false
			})
		).rejects.toThrow(/Forbidden/i);

		auth('class-teacher');
		await expect(
			t.mutation(api.esl.classroom.awardBehavior, {
				classId,
				semesterId,
				date: '2025-09-02',
				opId: 'bad-pts',
				studentIds: [studentIds[0]],
				polarity: 'positive',
				points: 11,
				label: 'Too high',
				isTemp: false
			})
		).rejects.toThrow(/1 to 10/i);

		// Multi-student preset award + idempotency
		const first = await t.mutation(api.esl.classroom.awardBehavior, {
			classId,
			semesterId,
			date: '2025-09-02',
			opId: 'beh-1',
			studentIds: [studentIds[0], studentIds[1]],
			polarity: 'positive',
			points: 3,
			behaviorId: 'pos-great',
			label: 'Great answer',
			isTemp: false
		});
		expect(first.applied).toBe(true);
		expect(first.eventIds).toHaveLength(2);
		const dup = await t.mutation(api.esl.classroom.awardBehavior, {
			classId,
			semesterId,
			date: '2025-09-02',
			opId: 'beh-1',
			studentIds: [studentIds[0], studentIds[1]],
			polarity: 'positive',
			points: 3,
			label: 'Great answer',
			isTemp: false
		});
		expect(dup.applied).toBe(false);

		// Temp award with blank label defaults to Custom deduction and allows up to 20 pts
		const temp = await t.mutation(api.esl.classroom.awardBehavior, {
			classId,
			semesterId,
			date: '2025-09-02',
			opId: 'beh-2',
			studentIds: [studentIds[1]],
			polarity: 'negative',
			points: 12,
			label: '   ',
			isTemp: true
		});
		expect(temp.label).toBe('Custom deduction');

		// Single-event out-of-order reversal on stu_1's temp event
		const rev = await t.mutation(api.esl.classroom.reverseBehaviorEvent, {
			classId,
			date: '2025-09-02',
			eventId: temp.eventIds[0]
		});
		expect(rev).toMatchObject({ reversed: true, studentId: studentIds[1], points: 12 });
		const revAgain = await t.mutation(api.esl.classroom.reverseBehaviorEvent, {
			classId,
			date: '2025-09-02',
			eventId: temp.eventIds[0]
		});
		expect(revAgain.reversed).toBe(false);

		// Partially reverse beh-1 for stu_0, then Undo skips already-reversed beh-2 and reverses remaining stu_1 in beh-1
		await t.mutation(api.esl.classroom.reverseBehaviorEvent, {
			classId,
			date: '2025-09-02',
			eventId: first.eventIds[0]
		});
		const undone = await t.mutation(api.esl.classroom.undoLastOp, {
			classId,
			date: '2025-09-02'
		});
		expect(undone).toMatchObject({
			undone: true,
			studentIds: [studentIds[1]]
		});
		const session = await t.query(api.esl.classroom.getSession, { classId, date: '2025-09-02' });
		expect(session?.entries).toEqual([]);
		expect(session?.behaviorEvents?.every((ev) => ev.reversedAt !== undefined)).toBe(true);
	});
	it('manages per-class behaviors, preserves them on saveSettings, resets, lists, and copies across classes', async () => {
		const { t, classId, siblingId } = await setup();
		auth('class-admin');
		const { classIds: otherCohortClassIds } = await t.mutation(api.esl.cohorts.create, {
			year: YEAR,
			grade: 8,
			level: 'Elementary',
			classNumber: '1'
		});
		const secondClassId = otherCohortClassIds[0];
		const otherTeacherClassId = otherCohortClassIds[1];
		const teacherId = await t.run(
			async (ctx) =>
				(await ctx.db
					.query('users')
					.filter((q) => q.eq(q.field('authId'), 'class-teacher'))
					.first())!._id
		);
		const otherTeacherId = await t.run(
			async (ctx) =>
				(await ctx.db
					.query('users')
					.filter((q) => q.eq(q.field('authId'), 'class-other'))
					.first())!._id
		);
		await t.mutation(api.esl.classes.assignTeacher, { id: secondClassId, teacherId });
		await t.mutation(api.esl.classes.assignTeacher, {
			id: otherTeacherClassId,
			teacherId: otherTeacherId
		});

		auth('class-teacher');
		const custom = ensureSystemBehaviors([
			{
				id: 'pos-star',
				polarity: 'positive' as const,
				label: 'Star helper',
				points: 4,
				shortcutCode: 'KeyS'
			},
			{
				id: 'neg-chat',
				polarity: 'negative' as const,
				label: 'Chatting',
				points: 1,
				shortcutCode: 'KeyS'
			}
		]);
		await t.mutation(api.esl.classroom.saveClassBehaviors, { classId, behaviors: custom });
		// saveSettings leaves behaviors intact
		await t.mutation(api.esl.classroom.saveSettings, { classId, ...defaults, thresholdM: 5 });
		const settings = await t.query(api.esl.classroom.getSettings, { classId });
		expect(settings.hasCustomBehaviors).toBe(true);
		expect(settings.behaviors).toEqual(custom);
		expect(settings.thresholdM).toBe(5);

		// Reject deleting built-in No Book / No HW presets
		await expect(
			t.mutation(api.esl.classroom.saveClassBehaviors, {
				classId,
				behaviors: custom.filter((b) => b.id !== SYSTEM_NO_BOOK_BEHAVIOR_ID)
			})
		).rejects.toThrow(/No Book/i);

		// Copy to second class
		const copied = await t.mutation(api.esl.classroom.copyClassBehaviors, {
			sourceClassId: classId,
			targetClassIds: [secondClassId]
		});
		expect(copied.copiedCount).toBe(1);
		const secondSettings = await t.query(api.esl.classroom.getSettings, {
			classId: secondClassId
		});
		expect(secondSettings.hasCustomBehaviors).toBe(true);
		expect(secondSettings.behaviors).toEqual(custom);

		// listClassBehaviorSets lists only classes assigned to this class's teacher
		const list = await t.query(api.esl.classroom.listClassBehaviorSets, { classId });
		expect(list.classes.map((c) => c.classId).sort()).toEqual([classId, secondClassId].sort());
		expect(list.classes.every((c) => c.hasCustomBehaviors)).toBe(true);

		// Even an ESL admin only sees classes for classId's assigned teacher (no other teachers or unassigned)
		auth('class-admin');
		const adminList = await t.query(api.esl.classroom.listClassBehaviorSets, { classId });
		expect(adminList.classes.map((c) => c.classId).sort()).toEqual([classId, secondClassId].sort());
		expect(await t.query(api.esl.classroom.listClassBehaviorSets, { classId: siblingId })).toEqual({
			classes: []
		});
		await expect(
			t.mutation(api.esl.classroom.copyClassBehaviors, {
				sourceClassId: classId,
				targetClassIds: [otherTeacherClassId]
			})
		).rejects.toThrow(/same teacher/i);
		await expect(
			t.mutation(api.esl.classroom.copyClassBehaviors, {
				sourceClassId: classId,
				targetClassIds: [siblingId]
			})
		).rejects.toThrow(/same teacher/i);
		await expect(
			t.mutation(api.esl.classroom.copyClassBehaviors, {
				sourceClassId: siblingId,
				targetClassIds: [classId]
			})
		).rejects.toThrow(/same teacher/i);

		auth('class-teacher');
		// Reject duplicate key within same polarity
		await expect(
			t.mutation(api.esl.classroom.saveClassBehaviors, {
				classId,
				behaviors: [
					custom[0],
					{
						id: 'pos-dup',
						polarity: 'positive',
						label: 'Another S',
						points: 1,
						shortcutCode: 'KeyS'
					}
				]
			})
		).rejects.toThrow(/duplicated/i);

		// Reset to null restores defaults
		await t.mutation(api.esl.classroom.saveClassBehaviors, { classId, behaviors: null });
		const resetSettings = await t.query(api.esl.classroom.getSettings, { classId });
		expect(resetSettings.hasCustomBehaviors).toBe(false);
		expect(resetSettings.behaviors.length).toBeGreaterThan(2);

		// Copying default source clears custom behaviors on target
		await t.mutation(api.esl.classroom.copyClassBehaviors, {
			sourceClassId: classId,
			targetClassIds: [secondClassId]
		});
		expect(
			(await t.query(api.esl.classroom.getSettings, { classId: secondClassId })).hasCustomBehaviors
		).toBe(false);

		// Reject archived target
		auth('class-admin');
		await t.run(async (ctx) => {
			await ctx.db.patch(secondClassId, { status: 'archived' });
		});
		auth('class-teacher');
		await expect(
			t.mutation(api.esl.classroom.copyClassBehaviors, {
				sourceClassId: classId,
				targetClassIds: [secondClassId]
			})
		).rejects.toThrow(/read-only/i);
	});

	it('manages doubleTapBehaviorId independently, on saveClassBehaviors, and during copyClassBehaviors', async () => {
		const { t, classId } = await setup();
		auth('class-admin');
		const { classIds: otherCohortClassIds } = await t.mutation(api.esl.cohorts.create, {
			year: YEAR,
			grade: 8,
			level: 'Elementary',
			classNumber: '1'
		});
		const secondClassId = otherCohortClassIds[0];
		const teacherId = await t.run(
			async (ctx) =>
				(await ctx.db
					.query('users')
					.filter((q) => q.eq(q.field('authId'), 'class-teacher'))
					.first())!._id
		);
		await t.mutation(api.esl.classes.assignTeacher, { id: secondClassId, teacherId });
		auth('class-teacher');

		// Initially null and default behaviors
		const initial = await t.query(api.esl.classroom.getSettings, { classId });
		expect(initial.hasCustomBehaviors).toBe(false);
		expect(initial.doubleTapBehaviorId).toBeNull();

		// Appointing a double-tap behavior does not flip hasCustomBehaviors
		await t.mutation(api.esl.classroom.saveDoubleTapBehavior, {
			classId,
			behaviorId: 'pos-great'
		});
		const afterAppoint = await t.query(api.esl.classroom.getSettings, { classId });
		expect(afterAppoint.hasCustomBehaviors).toBe(false);
		expect(afterAppoint.doubleTapBehaviorId).toBe('pos-great');

		// Reject unknown behavior id
		await expect(
			t.mutation(api.esl.classroom.saveDoubleTapBehavior, {
				classId,
				behaviorId: 'does-not-exist'
			})
		).rejects.toThrow(/Double-tap behavior/i);

		// Copy propagates doubleTapBehaviorId even without custom behavior list
		await t.mutation(api.esl.classroom.copyClassBehaviors, {
			sourceClassId: classId,
			targetClassIds: [secondClassId]
		});
		const copiedSettings = await t.query(api.esl.classroom.getSettings, {
			classId: secondClassId
		});
		expect(copiedSettings.hasCustomBehaviors).toBe(false);
		expect(copiedSettings.doubleTapBehaviorId).toBe('pos-great');

		// Saving custom behaviors without the old double-tap id clears it automatically
		const withoutGreat = cloneDefaultClassroomBehaviors().filter((b) => b.id !== 'pos-great');
		await t.mutation(api.esl.classroom.saveClassBehaviors, {
			classId,
			behaviors: withoutGreat
		});
		expect(
			(await t.query(api.esl.classroom.getSettings, { classId })).doubleTapBehaviorId
		).toBeNull();

		// Explicit doubleTapBehaviorId passed to saveClassBehaviors persists
		await t.mutation(api.esl.classroom.saveClassBehaviors, {
			classId,
			behaviors: withoutGreat,
			doubleTapBehaviorId: 'pos-english'
		});
		expect((await t.query(api.esl.classroom.getSettings, { classId })).doubleTapBehaviorId).toBe(
			'pos-english'
		);

		// Resetting via saveDoubleTapBehavior(null) clears it
		await t.mutation(api.esl.classroom.saveDoubleTapBehavior, {
			classId,
			behaviorId: null
		});
		expect(
			(await t.query(api.esl.classroom.getSettings, { classId })).doubleTapBehaviorId
		).toBeNull();
	});

	it('saves roll call with lateAt timestamps, preserves across late/excused_late, clears on present/absent, and undoes', async () => {
		const { t, classId, semesterId, studentIds } = await setup();
		auth('class-teacher');
		let clock = 1_700_000_000_000;
		vi.spyOn(Date, 'now').mockImplementation(() => clock);

		await t.mutation(api.esl.classroom.saveRollCall, {
			classId,
			semesterId,
			date: '2025-09-02',
			opId: 'rc-1',
			updates: [
				{ studentId: studentIds[0], att: 'present' },
				{ studentId: studentIds[1], att: 'late' },
				{ studentId: studentIds[2], att: 'absent' }
			]
		});
		let session = await t.query(api.esl.classroom.getSession, { classId, date: '2025-09-02' });
		expect(session?.entries.find((e) => e.studentId === studentIds[1])).toMatchObject({
			att: 'late',
			lateAt: 1_700_000_000_000
		});

		// Later, student 1 hands in a slip -> switch late -> excused_late, timestamp must stay 1_700_000_000_000
		clock += 600_000;
		await t.mutation(api.esl.classroom.saveRollCall, {
			classId,
			semesterId,
			date: '2025-09-02',
			opId: 'rc-2',
			updates: [
				{ studentId: studentIds[0], att: 'present' },
				{ studentId: studentIds[1], att: 'excused_late' },
				{ studentId: studentIds[2], att: 'present' }
			]
		});
		session = await t.query(api.esl.classroom.getSession, { classId, date: '2025-09-02' });
		expect(session?.entries.find((e) => e.studentId === studentIds[1])).toMatchObject({
			att: 'excused_late',
			lateAt: 1_700_000_000_000
		});

		// Switching back to present clears lateAt
		await t.mutation(api.esl.classroom.updateHistoryEntry, {
			classId,
			semesterId,
			date: '2025-09-02',
			studentId: studentIds[1],
			att: 'present'
		});
		session = await t.query(api.esl.classroom.getSession, { classId, date: '2025-09-02' });
		expect(session?.entries.find((e) => e.studentId === studentIds[1])?.lateAt).toBeUndefined();

		// Undo rc-2 restores rc-1 late state
		await t.mutation(api.esl.classroom.undoLastOp, { classId, date: '2025-09-02' });
		session = await t.query(api.esl.classroom.getSession, { classId, date: '2025-09-02' });
		expect(session?.entries.find((e) => e.studentId === studentIds[1])).toMatchObject({
			att: 'late',
			lateAt: 1_700_000_000_000
		});
	});

	it('links built-in No Book / No HW negative behaviors to M/W tracker with once-per-day cap and reversal sync', async () => {
		const { t, classId, semesterId, studentIds } = await setup();
		auth('class-teacher');

		const first = await t.mutation(api.esl.classroom.awardBehavior, {
			classId,
			semesterId,
			date: '2025-09-02',
			opId: 'nb-1',
			studentIds: [studentIds[0]],
			polarity: 'negative',
			points: 1,
			behaviorId: SYSTEM_NO_BOOK_BEHAVIOR_ID,
			label: 'No Book (M)',
			isTemp: false
		});
		expect(first.applied).toBe(true);
		expect(first.skippedStudentIds).toEqual([]);

		// Multi-select with stu_0 already marked skips stu_0 and applies to stu_1
		const second = await t.mutation(api.esl.classroom.awardBehavior, {
			classId,
			semesterId,
			date: '2025-09-02',
			opId: 'nb-2',
			studentIds: [studentIds[0], studentIds[1]],
			polarity: 'negative',
			points: 1,
			behaviorId: SYSTEM_NO_BOOK_BEHAVIOR_ID,
			label: 'No Book (M)',
			isTemp: false
		});
		expect(second.applied).toBe(true);
		expect(second.skippedStudentIds).toEqual([studentIds[0]]);

		// Also mark No HW for stu_0
		const hw = await t.mutation(api.esl.classroom.awardBehavior, {
			classId,
			semesterId,
			date: '2025-09-02',
			opId: 'hw-1',
			studentIds: [studentIds[0]],
			polarity: 'negative',
			points: 1,
			behaviorId: SYSTEM_NO_HW_BEHAVIOR_ID,
			label: 'No HW (W)',
			isTemp: false
		});
		let session = await t.query(api.esl.classroom.getSession, { classId, date: '2025-09-02' });
		expect(session?.entries.find((e) => e.studentId === studentIds[0])).toMatchObject({
			minus: 2,
			noBook: true,
			noHw: true
		});

		// Reversing nb-1 clears noBook and refunds -1 for stu_0
		await t.mutation(api.esl.classroom.reverseBehaviorEvent, {
			classId,
			date: '2025-09-02',
			eventId: first.eventIds[0]
		});
		session = await t.query(api.esl.classroom.getSession, { classId, date: '2025-09-02' });
		expect(session?.entries.find((e) => e.studentId === studentIds[0])).toMatchObject({
			minus: 1,
			noHw: true
		});
		expect(session?.entries.find((e) => e.studentId === studentIds[0])?.noBook).toBeUndefined();

		// Undo hw-1 clears noHw and removes sparse entry
		await t.mutation(api.esl.classroom.undoLastOp, { classId, date: '2025-09-02' });
		session = await t.query(api.esl.classroom.getSession, { classId, date: '2025-09-02' });
		expect(session?.entries.find((e) => e.studentId === studentIds[0])).toBeUndefined();
		expect(hw.applied).toBe(true);
	});

	it('tracks semester spendable balances, redeems rewards without reducing earned points, blocks overspend, and refunds on reverse/undo', async () => {
		const { t, classId, semesterId, studentIds } = await setup();
		auth('class-teacher');

		// Earn across two sessions + game points
		await t.mutation(api.esl.classroom.awardBehavior, {
			classId,
			semesterId,
			date: '2025-09-01',
			opId: 'earn-1',
			studentIds: [studentIds[0]],
			polarity: 'positive',
			points: 10,
			label: 'Bonus',
			isTemp: true
		});
		await t.run(async (ctx) => {
			await ctx.db.insert('esl_classroom_sessions', {
				classId,
				semesterId,
				date: '2025-09-02',
				entries: [{ studentId: studentIds[0], schoolStudentId: '10001', plus: 5, game: 5 }],
				updatedAt: 1,
				updatedBy: (await ctx.db.query('users').first())!._id
			});
		});

		let balances = await t.query(api.esl.classroom.getSemesterBalances, { classId, semesterId });
		expect(balances[studentIds[0]]).toEqual({ earned: 20, redeemed: 0, spendable: 20 });

		// Block redemption exceeding balance
		await expect(
			t.mutation(api.esl.classroom.redeemReward, {
				classId,
				semesterId,
				date: '2025-09-03',
				opId: 'red-over',
				studentIds: [studentIds[0]],
				points: 25,
				label: 'Eat snack',
				isTemp: false
			})
		).rejects.toThrow(/only has 20 spendable points/i);

		// Redeem 15 points on day 3
		const red = await t.mutation(api.esl.classroom.redeemReward, {
			classId,
			semesterId,
			date: '2025-09-03',
			opId: 'red-1',
			studentIds: [studentIds[0]],
			points: 15,
			rewardId: 'rew-song',
			label: 'Play a song',
			isTemp: false
		});
		expect(red.applied).toBe(true);
		balances = await t.query(api.esl.classroom.getSemesterBalances, { classId, semesterId });
		expect(balances[studentIds[0]]).toEqual({ earned: 20, redeemed: 15, spendable: 5 });

		// Reverse refunds spendable balance
		await t.mutation(api.esl.classroom.reverseRedemptionEvent, {
			classId,
			date: '2025-09-03',
			eventId: red.eventIds[0]
		});
		balances = await t.query(api.esl.classroom.getSemesterBalances, { classId, semesterId });
		expect(balances[studentIds[0]]).toEqual({ earned: 20, redeemed: 0, spendable: 20 });

		// Redeem again and undoLastOp refunds too
		await t.mutation(api.esl.classroom.redeemReward, {
			classId,
			semesterId,
			date: '2025-09-03',
			opId: 'red-2',
			studentIds: [studentIds[0]],
			points: 5,
			label: 'Stickers',
			isTemp: true
		});
		expect(
			(await t.query(api.esl.classroom.getSemesterBalances, { classId, semesterId }))[studentIds[0]]
				.spendable
		).toBe(15);
		await t.mutation(api.esl.classroom.undoLastOp, { classId, date: '2025-09-03' });
		expect(
			(await t.query(api.esl.classroom.getSemesterBalances, { classId, semesterId }))[studentIds[0]]
				.spendable
		).toBe(20);
	});

	it('manages per-class rewards and reusable group presets with saved seats', async () => {
		const { t, classId, semesterId, studentIds } = await setup();
		auth('class-teacher');

		const rewards = [
			{ id: 'rew-a', label: 'Sticker', points: 5, shortcutCode: 'KeyS' },
			{ id: 'rew-b', label: 'Music', points: 10, shortcutCode: 'KeyM' }
		];
		await t.mutation(api.esl.classroom.saveClassRewards, { classId, rewards });
		expect((await t.query(api.esl.classroom.getSettings, { classId })).rewards).toEqual(rewards);

		const seats = [
			{ seatId: 'r0c0', studentId: studentIds[0], x: 0, y: 0 },
			{ seatId: 'r0c1', studentId: studentIds[1], x: 1, y: 0 }
		];
		const teams = [
			{ id: 't1', name: 'Team 1', color: '#059669', studentIds: studentIds.slice(0, 2) }
		];
		const presetId = await t.mutation(api.esl.classroom.saveGroupPreset, {
			classId,
			name: 'Reading Pairs',
			kind: 'pairs',
			teams,
			seats
		});
		let presets = await t.query(api.esl.classroom.listGroupPresets, { classId });
		expect(presets).toHaveLength(1);
		expect(presets[0]).toMatchObject({ name: 'Reading Pairs', kind: 'pairs', seats });

		await t.mutation(api.esl.classroom.renameGroupPreset, {
			presetId,
			name: 'Speaking Pairs'
		});
		presets = await t.query(api.esl.classroom.listGroupPresets, { classId });
		expect(presets[0].name).toBe('Speaking Pairs');

		await t.mutation(api.esl.classroom.saveSessionGroups, {
			classId,
			semesterId,
			date: '2025-09-02',
			kind: 'pairs',
			teams,
			seats
		});
		const session = await t.query(api.esl.classroom.getSession, { classId, date: '2025-09-02' });
		expect(session?.groups?.seats).toEqual(seats);

		await t.mutation(api.esl.classroom.deleteGroupPreset, { presetId });
		expect(await t.query(api.esl.classroom.listGroupPresets, { classId })).toEqual([]);
	});

	it('auto-seeds standard characters, swaps for teachers, atomically redeems/unlocks, reverses/undoes character changes, and persists view mode', async () => {
		const { t, classId, semesterId, studentIds } = await setup();
		auth('class-teacher');

		// Default view mode is 3d and persists updates
		expect((await t.query(api.esl.classroom.getTeacherPreferences, {})).classroomViewMode).toBe(
			'3d'
		);
		await t.mutation(api.esl.classroom.saveClassroomViewMode, { classroomViewMode: 'grid' });
		expect((await t.query(api.esl.classroom.getTeacherPreferences, {})).classroomViewMode).toBe(
			'grid'
		);

		// Auto-seed assigns unique standard characters (no unlockables)
		const seeded = await t.mutation(api.esl.classroom.ensureStudentCharacters, { classId });
		expect(seeded.changed).toBe(true);
		const charA = seeded.studentCharacters[studentIds[0]];
		const charB = seeded.studentCharacters[studentIds[1]];
		expect(charA).toBeTruthy();
		expect(charB).toBeTruthy();
		expect(charA).not.toBe(charB);
		expect(['mini_knight', 'scout_bot', 'spooky_cat', 'mocha_cat']).not.toContain(charA);
		expect(['mini_knight', 'scout_bot', 'spooky_cat', 'mocha_cat']).not.toContain(charB);

		// Second call is a no-op
		const repeat = await t.mutation(api.esl.classroom.ensureStudentCharacters, { classId });
		expect(repeat.changed).toBe(false);

		// Strict set rejects taken character; allowSwap swaps both students
		await expect(
			t.mutation(api.esl.classroom.setStudentCharacter, {
				classId,
				studentId: studentIds[0],
				characterId: charB,
				allowSwap: false
			})
		).rejects.toThrow(/already taken/i);
		const swapped = await t.mutation(api.esl.classroom.setStudentCharacter, {
			classId,
			studentId: studentIds[0],
			characterId: charB,
			allowSwap: true
		});
		expect(swapped.swappedWithStudentId).toBe(studentIds[1]);
		expect(swapped.studentCharacters[studentIds[0]]).toBe(charB);
		expect(swapped.studentCharacters[studentIds[1]]).toBe(charA);

		// Earn 35 points for stu_0 so they can unlock mini_knight (30 pts)
		await t.mutation(api.esl.classroom.awardBehavior, {
			classId,
			semesterId,
			date: '2025-09-01',
			opId: 'char-earn',
			studentIds: [studentIds[0]],
			polarity: 'positive',
			points: 10,
			label: 'Bonus 1',
			isTemp: true
		});
		await t.mutation(api.esl.classroom.awardBehavior, {
			classId,
			semesterId,
			date: '2025-09-01',
			opId: 'char-earn-2',
			studentIds: [studentIds[0]],
			polarity: 'positive',
			points: 20,
			label: 'Bonus 2',
			isTemp: true
		});

		// Reject taken character on redeem (does not charge points)
		await expect(
			t.mutation(api.esl.classroom.redeemCharacterChange, {
				classId,
				semesterId,
				date: '2025-09-02',
				opId: 'rc-taken',
				studentId: studentIds[0],
				points: 15,
				rewardId: 'rew-character',
				label: 'Change character',
				isTemp: false,
				characterId: charA
			})
		).rejects.toThrow(/already taken/i);

		// Reject unlock when balance < cost
		await expect(
			t.mutation(api.esl.classroom.redeemCharacterChange, {
				classId,
				semesterId,
				date: '2025-09-02',
				opId: 'rc-poor',
				studentId: studentIds[1],
				points: 30,
				rewardId: 'rew-character',
				label: 'Unlock Mini Knight',
				isTemp: false,
				characterId: 'mini_knight'
			})
		).rejects.toThrow(/spendable points/i);

		// Atomically unlock mini_knight (30 pts) for stu_0
		const unlock = await t.mutation(api.esl.classroom.redeemCharacterChange, {
			classId,
			semesterId,
			date: '2025-09-02',
			opId: 'rc-unlock',
			studentId: studentIds[0],
			points: 30,
			rewardId: 'rew-character',
			label: 'Unlock Mini Knight',
			isTemp: false,
			characterId: 'mini_knight'
		});
		expect(unlock.applied).toBe(true);
		expect(
			(await t.query(api.esl.classroom.getSettings, { classId })).studentCharacters[studentIds[0]]
		).toBe('mini_knight');
		expect(
			(await t.query(api.esl.classroom.getSemesterBalances, { classId, semesterId }))[studentIds[0]]
				.spendable
		).toBe(0);

		// Re-seed preserves owned unlockable mini_knight
		const reseed = await t.mutation(api.esl.classroom.ensureStudentCharacters, { classId });
		expect(reseed.studentCharacters[studentIds[0]]).toBe('mini_knight');

		// reverseRedemptionEvent refunds points AND restores prevCharacterId (charB)
		await t.mutation(api.esl.classroom.reverseRedemptionEvent, {
			classId,
			date: '2025-09-02',
			eventId: unlock.eventIds[0]
		});
		expect(
			(await t.query(api.esl.classroom.getSettings, { classId })).studentCharacters[studentIds[0]]
		).toBe(charB);
		expect(
			(await t.query(api.esl.classroom.getSemesterBalances, { classId, semesterId }))[studentIds[0]]
				.spendable
		).toBe(30);

		// Redeem again and undoLastOp refunds AND restores too
		await t.mutation(api.esl.classroom.redeemCharacterChange, {
			classId,
			semesterId,
			date: '2025-09-02',
			opId: 'rc-unlock-2',
			studentId: studentIds[0],
			points: 30,
			rewardId: 'rew-character',
			label: 'Unlock Scout Bot',
			isTemp: false,
			characterId: 'scout_bot'
		});
		expect(
			(await t.query(api.esl.classroom.getSettings, { classId })).studentCharacters[studentIds[0]]
		).toBe('scout_bot');
		await t.mutation(api.esl.classroom.undoLastOp, { classId, date: '2025-09-02' });
		expect(
			(await t.query(api.esl.classroom.getSettings, { classId })).studentCharacters[studentIds[0]]
		).toBe(charB);
		expect(
			(await t.query(api.esl.classroom.getSemesterBalances, { classId, semesterId }))[studentIds[0]]
				.spendable
		).toBe(30);

		// Re-roll reassigns all active students uniquely from standard pool
		const rerolled = await t.mutation(api.esl.classroom.rerollClassCharacters, { classId });
		expect(Object.keys(rerolled.studentCharacters)).toHaveLength(studentIds.length);
		expect(['mini_knight', 'scout_bot', 'spooky_cat', 'mocha_cat']).not.toContain(
			rerolled.studentCharacters[studentIds[0]]
		);
	});

	it('atomically redeems temporary seat changes, enforces per-period protection, validates constraints, and replays on undo/reverse', async () => {
		const { t, classId, semesterId, studentIds } = await setup();
		auth('class-teacher');

		// Seed 3 active seated students (and 1 unseated studentIds[3] if present — ensure we have 4 total)
		let extraStudentId: Id<'esl_students'> | undefined;
		if (studentIds.length < 4) {
			extraStudentId = await t.run(async (ctx) => {
				const cls = await ctx.db.get(classId);
				if (!cls) throw new Error('Class not found');
				return await ctx.db.insert('esl_students', {
					cohortId: cls.cohortId,
					englishName: 'Unseated Kid',
					chineseName: '未排座',
					schoolStudentId: '10099',
					chineseClass: '01',
					status: 'active',
					enrolledAt: Date.now()
				});
			});
		}
		const stuA = studentIds[0];
		const stuB = studentIds[1];
		const stuC = studentIds[2];
		const unseated = extraStudentId ?? studentIds[3];

		const chartId = await t.mutation(api.esl.seating.createChart, {
			classId,
			name: 'Regular Plan',
			seats: [
				{ seatId: 'r0c0', studentId: stuA, x: 0, y: 0 },
				{ seatId: 'r0c1', studentId: stuB, x: 1, y: 0 },
				{ seatId: 'r0c2', studentId: stuC, x: 2, y: 0 }
			]
		});
		const chartBefore = await t.run((ctx) => ctx.db.get(chartId));

		// Give stuA 100 pts and stuC 100 pts; stuB has 0 pts
		for (const [sid, opId] of [
			[stuA, 'sc-earn-a1'],
			[stuA, 'sc-earn-a2'],
			[stuA, 'sc-earn-a3'],
			[stuA, 'sc-earn-a4'],
			[stuA, 'sc-earn-a5'],
			[stuC, 'sc-earn-c1'],
			[stuC, 'sc-earn-c2'],
			[stuC, 'sc-earn-c3'],
			[stuC, 'sc-earn-c4'],
			[stuC, 'sc-earn-c5']
		] as const) {
			await t.mutation(api.esl.classroom.awardBehavior, {
				classId,
				semesterId,
				date: '2025-09-01',
				opId,
				studentIds: [sid],
				polarity: 'positive',
				points: 20,
				label: 'Bonus',
				isTemp: true
			});
		}

		// Mark stuB absent on 2025-09-02 (target MAY be absent, redeemer may NOT)
		await t.mutation(api.esl.classroom.saveRollCall, {
			classId,
			semesterId,
			date: '2025-09-02',
			opId: 'sc-rc-1',
			updates: [
				{ studentId: stuA, att: 'present' },
				{ studentId: stuB, att: 'absent' },
				{ studentId: stuC, att: 'present' }
			]
		});

		// Plain redeemReward rejects rew-seats so callers must use redeemSeatChange
		await expect(
			t.mutation(api.esl.classroom.redeemReward, {
				classId,
				semesterId,
				date: '2025-09-02',
				opId: 'sc-plain-blocked',
				studentIds: [stuA],
				points: 45,
				rewardId: 'rew-seats',
				label: 'Change seats',
				isTemp: false
			})
		).rejects.toThrow(/seat exchange/i);

		// Reject self-swap
		await expect(
			t.mutation(api.esl.classroom.redeemSeatChange, {
				classId,
				semesterId,
				date: '2025-09-02',
				opId: 'sc-self',
				studentId: stuA,
				targetStudentId: stuA,
				points: 45,
				rewardId: 'rew-seats',
				label: 'Change seats',
				isTemp: false
			})
		).rejects.toThrow(/different student/i);

		// Reject unseated student
		await expect(
			t.mutation(api.esl.classroom.redeemSeatChange, {
				classId,
				semesterId,
				date: '2025-09-02',
				opId: 'sc-unseated',
				studentId: stuA,
				targetStudentId: unseated,
				points: 45,
				rewardId: 'rew-seats',
				label: 'Change seats',
				isTemp: false
			})
		).rejects.toThrow(/seated/i);

		// Reject absent redeemer
		await expect(
			t.mutation(api.esl.classroom.redeemSeatChange, {
				classId,
				semesterId,
				date: '2025-09-02',
				opId: 'sc-absent-redeemer',
				studentId: stuB,
				targetStudentId: stuA,
				points: 45,
				rewardId: 'rew-seats',
				label: 'Change seats',
				isTemp: false
			})
		).rejects.toThrow(/absent/i);

		// Reject insufficient balance (give stuA check with >100)
		await expect(
			t.mutation(api.esl.classroom.redeemSeatChange, {
				classId,
				semesterId,
				date: '2025-09-02',
				opId: 'sc-poor',
				studentId: stuA,
				targetStudentId: stuB,
				points: 120,
				rewardId: 'rew-seats',
				label: 'Change seats',
				isTemp: false
			})
		).rejects.toThrow(/spendable points/i);

		// Unauthorized user rejected
		auth('class-other');
		await expect(
			t.mutation(api.esl.classroom.redeemSeatChange, {
				classId,
				semesterId,
				date: '2025-09-02',
				opId: 'sc-unauth',
				studentId: stuA,
				targetStudentId: stuB,
				points: 45,
				rewardId: 'rew-seats',
				label: 'Change seats',
				isTemp: false
			})
		).rejects.toThrow(/forbidden/i);

		// Valid swap: stuA (present) swaps with stuB (absent target allowed)
		auth('class-teacher');
		const swap1 = await t.mutation(api.esl.classroom.redeemSeatChange, {
			classId,
			semesterId,
			date: '2025-09-02',
			opId: 'sc-swap-1',
			studentId: stuA,
			targetStudentId: stuB,
			points: 45,
			rewardId: 'rew-seats',
			label: 'Change seats',
			isTemp: false
		});
		expect(swap1.applied).toBe(true);

		// Idempotent replay with same opId does not double-charge
		const swap1Dup = await t.mutation(api.esl.classroom.redeemSeatChange, {
			classId,
			semesterId,
			date: '2025-09-02',
			opId: 'sc-swap-1',
			studentId: stuA,
			targetStudentId: stuB,
			points: 45,
			rewardId: 'rew-seats',
			label: 'Change seats',
			isTemp: false
		});
		expect(swap1Dup.applied).toBe(false);

		// Only redeemer paid; permanent seating chart untouched
		let balances = await t.query(api.esl.classroom.getSemesterBalances, { classId, semesterId });
		expect(balances[stuA].spendable).toBe(55);
		expect(balances[stuB]?.spendable ?? 0).toBe(0);
		const chartAfter = await t.run((ctx) => ctx.db.get(chartId));
		expect(chartAfter?.seats).toEqual(chartBefore?.seats);

		// Session records swapWithStudentId and swapWithSchoolStudentId
		const session = await t.query(api.esl.classroom.getSession, { classId, date: '2025-09-02' });
		const stuBDoc = await t.run((ctx) => ctx.db.get(stuB));
		expect(session?.redemptionEvents?.[0]).toMatchObject({
			studentId: stuA,
			swapWithStudentId: stuB,
			swapWithSchoolStudentId: stuBDoc?.schoolStudentId,
			points: 45,
			rewardId: 'rew-seats'
		});

		// Protection: stuC trying to displace protected stuA is blocked
		await expect(
			t.mutation(api.esl.classroom.redeemSeatChange, {
				classId,
				semesterId,
				date: '2025-09-02',
				opId: 'sc-blocked',
				studentId: stuC,
				targetStudentId: stuA,
				points: 45,
				rewardId: 'rew-seats',
				label: 'Change seats',
				isTemp: false
			})
		).rejects.toThrow(/protected/i);

		// Displaced partner stuB is NOT protected -> stuC can swap with stuB
		const swap2 = await t.mutation(api.esl.classroom.redeemSeatChange, {
			classId,
			semesterId,
			date: '2025-09-02',
			opId: 'sc-swap-2',
			studentId: stuC,
			targetStudentId: stuB,
			points: 45,
			rewardId: 'rew-seats',
			label: 'Change seats',
			isTemp: false
		});
		expect(swap2.applied).toBe(true);

		// Protected student stuA CAN voluntarily redeem again (swapping with unprotected stuB)
		const swap3 = await t.mutation(api.esl.classroom.redeemSeatChange, {
			classId,
			semesterId,
			date: '2025-09-02',
			opId: 'sc-swap-3',
			studentId: stuA,
			targetStudentId: stuB,
			points: 45,
			rewardId: 'rew-seats',
			label: 'Change seats',
			isTemp: false
		});
		expect(swap3.applied).toBe(true);

		// Undo swap3 refunds stuA 45 pts, includes both students in studentIds, and stuA stays protected via swap1
		const undone = await t.mutation(api.esl.classroom.undoLastOp, {
			classId,
			date: '2025-09-02'
		});
		expect(undone.undone).toBe(true);
		expect(new Set(undone.studentIds)).toEqual(new Set([stuA, stuB]));
		balances = await t.query(api.esl.classroom.getSemesterBalances, { classId, semesterId });
		expect(balances[stuA].spendable).toBe(55);

		// Out-of-order reverse of swap1 refunds stuA 45 pts, returns swapWithStudentId, and unprotects stuA
		const rev1 = await t.mutation(api.esl.classroom.reverseRedemptionEvent, {
			classId,
			date: '2025-09-02',
			eventId: swap1.eventIds[0]
		});
		expect(rev1).toMatchObject({
			reversed: true,
			studentId: stuA,
			swapWithStudentId: stuB,
			points: 45
		});
		balances = await t.query(api.esl.classroom.getSemesterBalances, { classId, semesterId });
		expect(balances[stuA].spendable).toBe(100);

		// Now stuC can swap with previously-protected stuA
		const swap4 = await t.mutation(api.esl.classroom.redeemSeatChange, {
			classId,
			semesterId,
			date: '2025-09-02',
			opId: 'sc-swap-4',
			studentId: stuC,
			targetStudentId: stuA,
			points: 45,
			rewardId: 'rew-seats',
			label: 'Change seats',
			isTemp: false
		});
		expect(swap4.applied).toBe(true);

		// Next class date (2025-09-04) starts clean with no protection from 2025-09-02
		const nextDaySwap = await t.mutation(api.esl.classroom.redeemSeatChange, {
			classId,
			semesterId,
			date: '2025-09-04',
			opId: 'sc-next-day',
			studentId: stuA,
			targetStudentId: stuC,
			points: 45,
			rewardId: 'rew-seats',
			label: 'Change seats',
			isTemp: false
		});
		expect(nextDaySwap.applied).toBe(true);
	});

	it('supports manual violations, custom presets, print queue lifecycle, and ignores manual rows in M/W summary', async () => {
		const { t, classId, siblingId, semesterId, studentIds } = await setup();
		auth('class-teacher');
		await t.mutation(api.esl.classroom.saveSettings, {
			classId,
			...defaults,
			thresholdM: 1,
			thresholdW: 1,
			demeritPointCap: 2
		});

		// Save custom presets on teacher account
		const savedPresets = await t.mutation(api.esl.classroom.saveCustomViolationReasons, {
			customViolationReasons: [{ id: 'cv-phone', en: 'Using phone', zh: '上課滑手機' }]
		});
		expect(savedPresets).toEqual([{ id: 'cv-phone', en: 'Using phone', zh: '上課滑手機' }]);
		const prefs = await t.query(api.esl.classroom.getTeacherPreferences, {});
		expect(prefs.customViolationReasons).toEqual(savedPresets);

		// Legacy row without printStatus should not appear in queuedSlips
		await t.run(async (ctx) => {
			await ctx.db.insert('esl_demerits', {
				classId,
				semesterId,
				studentId: studentIds[1],
				schoolStudentId: '20002',
				trigger: 'noHw',
				kind: 'point',
				consumedDates: ['2025-09-01'],
				issuedAt: 1000,
				issuedBy: (await ctx.db
					.query('users')
					.filter((q) => q.eq(q.field('authId'), 'class-teacher'))
					.first())!._id
			});
		});

		// Manual violation for 2 students -> queued as point #1
		const manual1 = await t.mutation(api.esl.classroom.issueManualViolations, {
			classId,
			semesterId,
			studentIds: [studentIds[0], studentIds[1]],
			reasons: [{ en: 'Sleep in class', zh: '上課睡覺' }],
			incidentDate: '2025-09-02',
			period: 3,
			note: 'Repeated warning'
		});
		expect(manual1.results).toHaveLength(2);
		expect(manual1.results[0]).toMatchObject({ kind: 'point', sequenceNumber: 1 });
		expect(manual1.results[1]).toMatchObject({ kind: 'point', sequenceNumber: 2 });

		// Manual rows must never pollute consumedHwDatesByStudent
		const priorSummary = await t.query(api.esl.classroom.getPriorSemesterSummary, {
			classId,
			semesterId,
			beforeDate: '2025-09-10'
		});
		expect(priorSummary.consumedHwDatesByStudent[studentIds[0]] ?? []).toEqual([]);

		// Student 1 is now at cap (2/2) -> next violation is Official Warning & NOT queued
		const officialRes = await t.mutation(api.esl.classroom.issueManualViolations, {
			classId,
			semesterId,
			studentIds: [studentIds[1]],
			reasons: [{ en: 'Class Disturbance', zh: '上課不守秩序' }],
			incidentDate: '2025-09-03'
		});
		expect(officialRes.results[0]).toMatchObject({ kind: 'official', sequenceNumber: null });

		await expect(
			t.mutation(api.esl.classroom.setViolationPrintStatus, {
				demeritIds: [officialRes.results[0].demeritId],
				action: 'queue'
			})
		).rejects.toThrow(/Official Warnings/i);

		// Workspace shows queued slips + legacy row in recentPrintedSlips (not queued!)
		const ws = await t.query(api.esl.classroom.getViolationSlipsWorkspace, {
			todayDate: '2025-09-05'
		});
		expect(ws.queuedSlips).toHaveLength(2);
		expect(ws.recentPrintedSlips).toHaveLength(1);
		expect(ws.recentPrintedSlips[0].reasons[0]).toMatchObject({
			code: 'W',
			en: "Didn't do homework x 1",
			zh: '一次未寫作業'
		});

		// Mark first slip printed, dismiss second, verify revoke clears printStatus
		await t.mutation(api.esl.classroom.setViolationPrintStatus, {
			demeritIds: [manual1.results[0].demeritId],
			action: 'mark_printed'
		});
		await t.mutation(api.esl.classroom.setViolationPrintStatus, {
			demeritIds: [manual1.results[1].demeritId],
			action: 'queue'
		});
		await t.mutation(api.esl.classroom.revokeDemerit, {
			demeritId: manual1.results[1].demeritId
		});
		await expect(
			t.mutation(api.esl.classroom.setViolationPrintStatus, {
				demeritIds: [manual1.results[1].demeritId],
				action: 'queue'
			})
		).rejects.toThrow(/Revoked/i);

		const wsAfter = await t.query(api.esl.classroom.getViolationSlipsWorkspace, {
			todayDate: '2025-09-05'
		});
		expect(wsAfter.queuedSlips).toHaveLength(0);
		expect(
			wsAfter.recentPrintedSlips.some((s) => s.demeritId === manual1.results[0].demeritId)
		).toBe(true);

		// Cross-teacher authorization check on setViolationPrintStatus and issueManualViolations
		auth('class-other');
		await expect(
			t.mutation(api.esl.classroom.setViolationPrintStatus, {
				demeritIds: [manual1.results[0].demeritId],
				action: 'queue'
			})
		).rejects.toThrow(/Forbidden/i);
		await expect(
			t.mutation(api.esl.classroom.issueManualViolations, {
				classId,
				semesterId,
				studentIds: [studentIds[0]],
				reasons: [{ en: 'Sleep in class' }],
				incidentDate: '2025-09-04'
			})
		).rejects.toThrow(/Forbidden/i);

		// Admin can see all classes via scope: 'all'
		auth('class-admin');
		await t.mutation(api.esl.classes.assignTeacher, {
			id: siblingId,
			teacherId: await t.run(
				async (ctx) =>
					(await ctx.db
						.query('users')
						.filter((q) => q.eq(q.field('authId'), 'class-other'))
						.first())!._id
			)
		});
		const adminAll = await t.query(api.esl.classroom.getViolationSlipsWorkspace, {
			todayDate: '2025-09-05',
			scope: 'all'
		});
		expect(adminAll.classes.length).toBeGreaterThanOrEqual(2);
	});

	it('returns valid scheduledSlots per class excluding cancelled no_school and no_class dates', async () => {
		const { t, classId, semesterId } = await setup();
		await t.run(async (ctx) => {
			await ctx.db.insert('esl_class_meetings', {
				classId,
				year: '2025-2026',
				day: 'Monday',
				period: 2
			});
			await ctx.db.insert('esl_class_meetings', {
				classId,
				year: '2025-2026',
				day: 'Wednesday',
				period: 5
			});
			await ctx.db.insert('esl_events', {
				semesterId,
				type: 'no_school',
				title: 'Holiday',
				target: 'all',
				date: '2025-09-08' // Monday
			});
			await ctx.db.insert('esl_events', {
				semesterId,
				type: 'no_class',
				title: 'Sports Day',
				target: 'all',
				date: '2025-09-10' // Wednesday
			});
		});

		auth('class-teacher');
		const ws = await t.query(api.esl.classroom.getViolationSlipsWorkspace, {
			todayDate: '2025-09-12'
		});
		const cls = ws.classes.find((c) => c._id === classId);
		expect(cls?.scheduledSlots).toEqual([
			{ date: '2025-09-01', period: 2, weekday: 'Monday' },
			{ date: '2025-09-03', period: 5, weekday: 'Wednesday' }
		]);
	});
});
