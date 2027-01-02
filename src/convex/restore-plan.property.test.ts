import { describe, expect, it } from 'vite-plus/test';
import * as fc from 'fast-check';
import schema from './schema';
import { convexTest, modules } from './test.setup';
import { SNAPSHOT_VERSION, buildSnapshot } from './shared/backup_snapshot';
import {
	applyEslRestore,
	applyRestore,
	assertEslRestorePayload,
	assertHwisRestorePayload,
	type EslRestorePayload,
	type RestorePayload
} from './shared/restore_plan';
import type { DepartmentRole, DepartmentRoles, Role, UserStatus } from './shared/authorization';

type House = 'Heracles' | 'Wukong' | 'Ixbalam' | 'Setna';

const houseArb = fc.constantFrom<House>('Heracles', 'Wukong', 'Ixbalam', 'Setna');
const deptRoleArb = fc.constantFrom<DepartmentRole | undefined>('admin', 'teacher', undefined);
const deptRolesArb: fc.Arbitrary<DepartmentRoles | undefined> = fc.oneof(
	fc.constant(undefined),
	fc.record({ international: deptRoleArb, esl: deptRoleArb }).map((r) => {
		const out: DepartmentRoles = {};
		if (r.international !== undefined) out.international = r.international;
		if (r.esl !== undefined) out.esl = r.esl;
		return out;
	})
);

function makeHwisPayloadArb(): fc.Arbitrary<RestorePayload> {
	return fc
		.record({
			classes: fc.array(
				fc.record({
					grade: fc.integer({ min: 7, max: 12 }),
					class: fc.constantFrom('1', '2', '3', 'IB')
				}),
				{ minLength: 1, maxLength: 6 }
			),
			users: fc.array(
				fc.record({
					authId: fc.option(fc.constantFrom('live-u1', 'live-u2', 'deleted-u3'), {
						nil: undefined
					}),
					name: fc.constantFrom('Alice Smith', 'Bob Lee', 'Carol Tan'),
					role: fc.constantFrom<Role>('teacher', 'admin'),
					status: fc.constantFrom<UserStatus>('active', 'pending'),
					departmentRoles: deptRolesArb
				}),
				{ minLength: 0, maxLength: 4 }
			),
			categories: fc.array(
				fc.record({
					name: fc.constantFrom('Responsibility', 'Excellence', 'Service')
				}),
				{ minLength: 0, maxLength: 4 }
			),
			rawStudents: fc.array(
				fc.record({
					classIdx: fc.nat(10),
					status: fc.constantFrom<'Enrolled' | 'Not Enrolled'>('Enrolled', 'Not Enrolled'),
					house: fc.option(houseArb, { nil: undefined })
				}),
				{ minLength: 0, maxLength: 8 }
			),
			rawEvals: fc.array(
				fc.record({
					studentIdx: fc.nat(12),
					teacherIdx: fc.nat(6),
					categoryIdx: fc.nat(6),
					value: fc.constantFrom(-2, -1, 1, 2)
				}),
				{ minLength: 0, maxLength: 8 }
			),
			houseEventCount: fc.integer({ min: 0, max: 3 }),
			version: fc.constantFrom<string | undefined>(SNAPSHOT_VERSION, '1.0', undefined)
		})
		.map((spec) => {
			const classes = spec.classes.map((c, idx) => ({
				_id: `cls_${idx}`,
				grade: c.grade,
				class: c.class
			}));
			const users = spec.users.map((u, idx) => ({
				_id: `usr_${idx}`,
				authId: u.authId,
				name: u.name,
				role: u.role,
				status: u.status,
				...(u.departmentRoles !== undefined ? { departmentRoles: u.departmentRoles } : {})
			}));
			const categories = spec.categories.map((c, idx) => ({
				_id: `cat_${idx}`,
				name: c.name,
				meritCriteria: ['Good'],
				demeritCriteria: ['Needs work'],
				casAlignment: ['Service' as const]
			}));
			const students = spec.rawStudents.map((s, idx) => ({
				_id: `stu_${idx}`,
				englishName: `Student ${idx}`,
				chineseName: `學生${idx}`,
				studentId: `S${String(100000 + idx)}`,
				classId: classes[s.classIdx % classes.length]._id,
				status: s.status,
				note: '',
				...(s.house !== undefined ? { house: s.house } : {})
			}));
			const evaluations = spec.rawEvals.map((e, idx) => ({
				_id: `ev_${idx}`,
				studentId:
					students.length > 0 && e.studentIdx < students.length
						? students[e.studentIdx]._id
						: 'missing_student',
				teacherId:
					users.length > 0 && e.teacherIdx < users.length
						? users[e.teacherIdx]._id
						: 'missing_user',
				categoryId:
					categories.length > 0 && e.categoryIdx < categories.length
						? categories[e.categoryIdx]._id
						: 'missing_cat',
				value: e.value,
				details: `Eval ${idx}`,
				timestamp: 1700000000000 + idx * 1000,
				semesterId: '2025-H1'
			}));
			const houseEvents = Array.from({ length: spec.houseEventCount }, (_, idx) => ({
				title: `Event ${idx}`,
				startDate: 1700000000000,
				endDate: 1700086400000
			}));
			return {
				...(spec.version !== undefined ? { version: spec.version } : {}),
				classes,
				users,
				categories,
				students,
				evaluations,
				houseEvents
			};
		});
}

function makeEslPayloadArb(): fc.Arbitrary<EslRestorePayload> {
	return fc
		.record({
			cohortCount: fc.integer({ min: 1, max: 3 }),
			classSpecs: fc.array(
				fc.record({
					cohortIdx: fc.nat(5),
					type: fc.constantFrom<'CLIL' | 'Comm'>('CLIL', 'Comm'),
					hasTeacher: fc.boolean(),
					teacherKnown: fc.boolean()
				}),
				{ minLength: 0, maxLength: 5 }
			),
			meetingSpecs: fc.array(fc.nat(5), { minLength: 0, maxLength: 6 }),
			studentSpecs: fc.array(fc.nat(5), { minLength: 0, maxLength: 6 }),
			semesterCount: fc.integer({ min: 0, max: 2 }),
			eventSpecs: fc.array(fc.nat(3), { minLength: 0, maxLength: 4 })
		})
		.map((spec) => {
			const eslCohorts = Array.from({ length: spec.cohortCount }, (_, idx) => ({
				_id: `coh_${idx}`,
				year: '2025-2026',
				grade: 7 + idx,
				level: 'A' as const,
				classNumber: String(idx + 1),
				status: 'active' as const,
				createdAt: 1700000000000
			}));
			const users = [
				{
					_id: 'esl_u_live',
					authId: 'live-esl-auth',
					name: 'ESL Live Teacher',
					role: 'teacher' as const,
					status: 'active' as const,
					departmentRoles: { esl: 'teacher' as const }
				},
				{
					_id: 'esl_u_deleted',
					authId: 'deleted-esl-auth',
					name: 'Deleted Teacher',
					role: 'teacher' as const,
					status: 'active' as const
				}
			];
			const eslClasses = spec.classSpecs.map((c, idx) => ({
				_id: `ecls_${idx}`,
				cohortId: eslCohorts[c.cohortIdx % eslCohorts.length]._id,
				type: c.type,
				name: `G7 ${c.type} ${idx}`,
				...(c.hasTeacher ? { teacherId: c.teacherKnown ? 'esl_u_live' : 'esl_u_deleted' } : {}),
				status: 'active' as const,
				createdAt: 1700000000000
			}));
			const eslClassMeetings =
				eslClasses.length === 0
					? []
					: spec.meetingSpecs.map((ci, idx) => ({
							_id: `mtg_${idx}`,
							classId: eslClasses[ci % eslClasses.length]._id,
							year: '2025-2026',
							day: 'Monday' as const,
							period: (idx % 8) + 1
						}));
			const eslStudents = spec.studentSpecs.map((ci, idx) => ({
				_id: `estu_${idx}`,
				cohortId: eslCohorts[ci % eslCohorts.length]._id,
				englishName: `ESL Student ${idx}`,
				chineseName: `英學生${idx}`,
				schoolStudentId: String(7000000 + idx),
				chineseClass: 'J101',
				status: 'active' as const,
				enrolledAt: 1700000000000
			}));
			const eslSemesters = Array.from({ length: spec.semesterCount }, (_, idx) => ({
				_id: `sem_${idx}`,
				year: '2025-2026',
				term: idx === 0 ? ('S1' as const) : ('S2' as const),
				startDate: idx === 0 ? '2025-08-25' : '2026-02-10'
			}));
			const eslEvents = spec.eventSpecs.map((si, idx) => ({
				_id: `eevt_${idx}`,
				semesterId:
					eslSemesters.length > 0 && si < eslSemesters.length
						? eslSemesters[si]._id
						: 'missing_sem',
				type: 'no_school' as const,
				title: `Holiday ${idx}`,
				target: 'all' as const,
				date: '2025-10-06'
			}));
			return {
				version: SNAPSHOT_VERSION,
				users,
				eslCohorts,
				eslClasses,
				eslClassMeetings,
				eslTeacherAvailability: [],
				eslSemesters,
				eslEvents,
				eslStudents,
				teacherNotes: []
			};
		});
}

describe('restore_plan property tests — pure validators (Layer A)', () => {
	it('accepts well-formed HWIS payloads and rejects invalid versions, departments, missing arrays, dangling classIds, and duplicate studentIds', async () => {
		const hwisArb = makeHwisPayloadArb();
		await fc.assert(
			fc.property(hwisArb, (payload) => {
				expect(() => assertHwisRestorePayload(payload)).not.toThrow();

				expect(() => assertHwisRestorePayload({ ...payload, version: '9.9' })).toThrow(
					/Incompatible schema version/
				);
				expect(() => assertHwisRestorePayload({ ...payload, department: 'esl' })).toThrow(
					/Cannot restore a esl backup/
				);

				const missingStudents = { ...payload } as Record<string, unknown>;
				delete missingStudents.students;
				expect(() => assertHwisRestorePayload(missingStudents)).toThrow(/students/);

				if (payload.students.length > 0) {
					const dangling = {
						...payload,
						students: [
							{ ...payload.students[0], classId: 'nonexistent_class' },
							...payload.students.slice(1)
						]
					};
					expect(() => assertHwisRestorePayload(dangling)).toThrow(/Class not found/);

					const dup = {
						...payload,
						students: [...payload.students, { ...payload.students[0], _id: 'stu_duplicate_row' }]
					};
					expect(() => assertHwisRestorePayload(dup)).toThrow(/duplicate student IDs/i);
				}
			}),
			{ numRuns: 150 }
		);
	});

	it('accepts well-formed ESL v2.0 payloads and rejects non-v2.0 versions, wrong department, and dangling references', async () => {
		const eslArb = makeEslPayloadArb();
		await fc.assert(
			fc.property(eslArb, (payload) => {
				expect(() => assertEslRestorePayload(payload)).not.toThrow();

				expect(() => assertEslRestorePayload({ ...payload, version: '1.0' })).toThrow(
					/Incompatible schema version/
				);
				expect(() => assertEslRestorePayload({ ...payload, version: undefined })).toThrow(
					/Incompatible schema version/
				);
				expect(() => assertEslRestorePayload({ ...payload, department: 'international' })).toThrow(
					/Cannot restore a international backup/
				);

				if (payload.eslClasses.length > 0) {
					const danglingClass = {
						...payload,
						eslClasses: [
							{ ...payload.eslClasses[0], cohortId: 'missing_cohort' },
							...payload.eslClasses.slice(1)
						]
					};
					expect(() => assertEslRestorePayload(danglingClass)).toThrow(/Cohort not found/);
				}
				if (payload.eslClassMeetings.length > 0) {
					const danglingMeeting = {
						...payload,
						eslClassMeetings: [
							{ ...payload.eslClassMeetings[0], classId: 'missing_class' },
							...payload.eslClassMeetings.slice(1)
						]
					};
					expect(() => assertEslRestorePayload(danglingMeeting)).toThrow(/Class not found/);
				}
				if (payload.eslStudents.length > 0) {
					const danglingStudent = {
						...payload,
						eslStudents: [
							{ ...payload.eslStudents[0], cohortId: 'missing_cohort' },
							...payload.eslStudents.slice(1)
						]
					};
					expect(() => assertEslRestorePayload(danglingStudent)).toThrow(/Cohort not found/);
				}
			}),
			{ numRuns: 150 }
		);
	});
});

describe('restore_plan property tests — database invariants (Layer B)', () => {
	it('maintains HWIS restore invariants, preserves live grants and ESL data, and round-trips snapshots', async () => {
		await fc.assert(
			fc.asyncProperty(makeHwisPayloadArb(), async (payload) => {
				const t = await convexTest(schema, modules);

				const seeded = await t.run(async (ctx) => {
					const u1 = await ctx.db.insert('users', {
						authId: 'live-u1',
						name: 'Live One',
						role: 'teacher',
						status: 'active',
						departmentRoles: { international: 'teacher', esl: 'admin' }
					});
					const u2 = await ctx.db.insert('users', {
						authId: 'live-u2',
						name: 'Live Two',
						role: 'admin',
						status: 'active',
						departmentRoles: { international: 'admin' }
					});
					await ctx.db.insert('audit_logs', {
						action: 'update_user_role',
						performerId: u1,
						targetTable: 'users',
						targetId: u2,
						oldValue: null,
						newValue: { role: 'admin' },
						timestamp: 1
					});
					await ctx.db.insert('audit_logs', {
						action: 'create_student',
						performerId: u1,
						targetTable: 'students',
						targetId: 'old-stu',
						oldValue: null,
						newValue: {},
						timestamp: 2
					});
					const cohortId = await ctx.db.insert('esl_cohorts', {
						year: '2025-2026',
						grade: 7,
						level: 'A',
						classNumber: '1',
						status: 'active',
						createdAt: 1
					});
					return { u1, u2, cohortId };
				});

				const result = await t.run((ctx) => applyRestore(ctx, payload));

				const state = await t.run(async (ctx) => ({
					classes: await ctx.db.query('classes').collect(),
					categories: await ctx.db.query('point_categories').collect(),
					students: await ctx.db.query('students').collect(),
					evaluations: await ctx.db.query('evaluations').collect(),
					users: await ctx.db.query('users').collect(),
					auditLogs: await ctx.db.query('audit_logs').collect(),
					eslCohorts: await ctx.db.query('esl_cohorts').collect()
				}));

				const classIds = new Set(state.classes.map((c) => c._id));
				const studentIds = new Set(state.students.map((s) => s._id));
				const userIds = new Set(state.users.map((u) => u._id));
				const catIds = new Set(state.categories.map((c) => c._id));

				// Zero orphans
				expect(state.students.every((s) => classIds.has(s.classId))).toBe(true);
				expect(
					state.evaluations.every(
						(e) =>
							studentIds.has(e.studentId) && userIds.has(e.teacherId) && catIds.has(e.categoryId)
					)
				).toBe(true);

				// Exact deduplication
				const uniqueClasses = new Set(payload.classes.map((c) => `${c.grade}:${c.class}`));
				const uniqueCategories = new Set(payload.categories.map((c) => c.name));
				expect(state.classes).toHaveLength(uniqueClasses.size);
				expect(state.categories).toHaveLength(uniqueCategories.size);

				// Users never duplicated, deleted users never resurrected, live dept grants preserved
				expect(state.users).toHaveLength(2);
				expect(state.users.some((u) => u.authId === 'deleted-u3')).toBe(false);
				const liveU1 = state.users.find((u) => u._id === seeded.u1);
				expect(liveU1?.departmentRoles?.international).toBe('teacher');
				expect(liveU1?.departmentRoles?.esl).toBe('admin');

				// Audit log separation
				expect(state.auditLogs.filter((l) => l.targetTable === 'users')).toHaveLength(1);
				expect(state.auditLogs.filter((l) => l.targetTable === 'students')).toHaveLength(0);

				// Evaluation accounting
				expect(state.evaluations.length + result.skippedEvaluations.length).toBe(
					payload.evaluations.length
				);

				// ESL untouched
				expect(state.eslCohorts.map((c) => c._id)).toEqual([seeded.cohortId]);

				// Snapshot JSON round-trip preserves entity counts
				const snapshot = JSON.parse(
					JSON.stringify(await t.run((ctx) => buildSnapshot(ctx, 'international')))
				) as RestorePayload;
				await t.run((ctx) => applyRestore(ctx, snapshot));
				const afterRoundTrip = await t.run(async (ctx) => ({
					students: await ctx.db.query('students').collect(),
					classes: await ctx.db.query('classes').collect(),
					categories: await ctx.db.query('point_categories').collect(),
					evaluations: await ctx.db.query('evaluations').collect()
				}));
				expect(afterRoundTrip.students).toHaveLength(state.students.length);
				expect(afterRoundTrip.classes).toHaveLength(state.classes.length);
				expect(afterRoundTrip.categories).toHaveLength(state.categories.length);
				expect(afterRoundTrip.evaluations).toHaveLength(state.evaluations.length);
			}),
			{ numRuns: 20 }
		);
	});

	it('maintains ESL restore invariants and leaves live users and International rows untouched', async () => {
		await fc.assert(
			fc.asyncProperty(makeEslPayloadArb(), async (payload) => {
				const t = await convexTest(schema, modules);
				const seeded = await t.run(async (ctx) => {
					const userId = await ctx.db.insert('users', {
						authId: 'live-esl-auth',
						name: 'Original Name',
						role: 'teacher',
						status: 'active',
						departmentRoles: { international: 'teacher', esl: 'teacher' }
					});
					const intlClassId = await ctx.db.insert('classes', { grade: 8, class: '1' });
					return { userId, intlClassId };
				});

				const result = await t.run((ctx) => applyEslRestore(ctx, payload));

				const state = await t.run(async (ctx) => ({
					users: await ctx.db.query('users').collect(),
					intlClasses: await ctx.db.query('classes').collect(),
					cohorts: await ctx.db.query('esl_cohorts').collect(),
					classes: await ctx.db.query('esl_classes').collect(),
					meetings: await ctx.db.query('esl_class_meetings').collect(),
					students: await ctx.db.query('esl_students').collect(),
					semesters: await ctx.db.query('esl_semesters').collect(),
					events: await ctx.db.query('esl_events').collect()
				}));

				const cohortIds = new Set(state.cohorts.map((c) => c._id));
				const classIds = new Set(state.classes.map((c) => c._id));
				const semesterIds = new Set(state.semesters.map((s) => s._id));

				expect(state.classes.every((c) => cohortIds.has(c.cohortId))).toBe(true);
				expect(state.meetings.every((m) => classIds.has(m.classId))).toBe(true);
				expect(state.students.every((s) => cohortIds.has(s.cohortId))).toBe(true);
				expect(state.events.every((e) => semesterIds.has(e.semesterId))).toBe(true);

				// Live user untouched, deleted user not resurrected
				expect(state.users).toHaveLength(1);
				expect(state.users[0]._id).toBe(seeded.userId);
				expect(state.users[0].name).toBe('Original Name');
				expect(state.users[0].departmentRoles).toEqual({
					international: 'teacher',
					esl: 'teacher'
				});

				// International untouched
				expect(state.intlClasses.map((c) => c._id)).toEqual([seeded.intlClassId]);
				expect(Array.isArray(result.skippedReferences)).toBe(true);
			}),
			{ numRuns: 20 }
		);
	});

	it('leaves live database state unchanged when pre-flight validation fails', async () => {
		await fc.assert(
			fc.asyncProperty(
				fc.constantFrom('0.1', '999.0', 'invalid'),
				fc.integer({ min: 1, max: 3 }),
				async (badVersion, studentCount) => {
					const t = await convexTest(schema, modules);
					await t.run(async (ctx) => {
						const classId = await ctx.db.insert('classes', { grade: 9, class: '1' });
						for (let i = 0; i < studentCount; i++) {
							await ctx.db.insert('students', {
								englishName: `Keep ${i}`,
								chineseName: `保留${i}`,
								studentId: `K${i}`,
								classId,
								status: 'Enrolled',
								note: ''
							});
						}
					});

					const badPayload: RestorePayload = {
						version: badVersion,
						students: [],
						evaluations: [],
						users: [],
						categories: [],
						classes: [],
						houseEvents: []
					};
					await expect(t.run((ctx) => applyRestore(ctx, badPayload))).rejects.toThrow(
						/Incompatible schema version/
					);
					const studentsAfter = await t.run((ctx) => ctx.db.query('students').collect());
					expect(studentsAfter).toHaveLength(studentCount);
				}
			),
			{ numRuns: 10 }
		);
	});
});
