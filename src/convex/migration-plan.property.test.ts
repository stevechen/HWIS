import { describe, expect, it } from 'vite-plus/test';
import * as fc from 'fast-check';
import type { Id } from './_generated/dataModel';
import schema from './schema';
import { convexTest, modules } from './test.setup';
import { runYearEndMigration } from './shared/migration_plan';

const sectionArb = fc.constantFrom('1', '2', '3', 'IB');

const migrationScenarioArb = fc.record({
	classes: fc.uniqueArray(
		fc.record({
			grade: fc.integer({ min: 7, max: 12 }),
			class: sectionArb,
			hasHomeroom: fc.boolean()
		}),
		{ selector: (c) => `${c.grade}:${c.class}`, minLength: 1, maxLength: 10 }
	),
	includeEmptyIb11: fc.boolean(),
	includeEmptyIb12: fc.boolean(),
	students: fc.array(
		fc.record({
			classIdx: fc.nat(20),
			status: fc.constantFrom<'Enrolled' | 'Not Enrolled'>('Enrolled', 'Not Enrolled')
		}),
		{ minLength: 0, maxLength: 16 }
	),
	evalCount: fc.integer({ min: 0, max: 5 }),
	houseEventCount: fc.integer({ min: 0, max: 3 }),
	evalAuditCount: fc.integer({ min: 0, max: 3 }),
	userAuditCount: fc.integer({ min: 0, max: 2 })
});

describe('migration_plan property tests', () => {
	it('preserves accounting, class uniqueness, protected IB classes, audit logs, auto-backup, and ESL isolation', async () => {
		await fc.assert(
			fc.asyncProperty(migrationScenarioArb, async (scenario) => {
				const t = await convexTest(schema, modules);

				const classSpecs = [...scenario.classes];
				if (
					scenario.includeEmptyIb11 &&
					!classSpecs.some((c) => c.grade === 11 && c.class === 'IB')
				) {
					classSpecs.push({ grade: 11, class: 'IB', hasHomeroom: true });
				}
				if (
					scenario.includeEmptyIb12 &&
					!classSpecs.some((c) => c.grade === 12 && c.class === 'IB')
				) {
					classSpecs.push({ grade: 12, class: 'IB', hasHomeroom: true });
				}

				const seeded = await t.run(async (ctx) => {
					const teacherId = await ctx.db.insert('users', {
						authId: 'mig-teacher',
						name: 'Migration Teacher',
						role: 'teacher',
						status: 'active',
						departmentRoles: { international: 'teacher', esl: 'teacher' }
					});
					const categoryId = await ctx.db.insert('point_categories', {
						name: 'Responsibility',
						meritCriteria: ['Good'],
						demeritCriteria: ['Bad'],
						casAlignment: ['Service']
					});

					const classIds: Array<{ id: Id<'classes'>; grade: number; class: string }> = [];
					for (const spec of classSpecs) {
						const id = await ctx.db.insert('classes', {
							grade: spec.grade,
							class: spec.class,
							...(spec.hasHomeroom ? { homeroomTeacherId: teacherId } : {})
						});
						classIds.push({ id, grade: spec.grade, class: spec.class });
					}

					const studentInputs: Array<{
						studentId: string;
						grade: number;
						section: string;
						status: 'Enrolled' | 'Not Enrolled';
					}> = [];
					const seededStudentIds: Id<'students'>[] = [];
					for (let i = 0; i < scenario.students.length; i++) {
						const st = scenario.students[i];
						const target = classIds[st.classIdx % classIds.length];
						const code = `M${String(100000 + i)}`;
						const id = await ctx.db.insert('students', {
							englishName: `Student ${i}`,
							chineseName: `學生${i}`,
							studentId: code,
							classId: target.id,
							status: st.status,
							note: ''
						});
						seededStudentIds.push(id);
						studentInputs.push({
							studentId: code,
							grade: target.grade,
							section: target.class,
							status: st.status
						});
					}

					if (seededStudentIds.length > 0) {
						for (let i = 0; i < scenario.evalCount; i++) {
							await ctx.db.insert('evaluations', {
								studentId: seededStudentIds[i % seededStudentIds.length],
								teacherId,
								categoryId,
								value: 1,
								details: `Eval ${i}`,
								timestamp: 1700000000000 + i * 1000,
								semesterId: '2025-H1'
							});
						}
					}

					for (let i = 0; i < scenario.houseEventCount; i++) {
						await ctx.db.insert('house_events', {
							title: `House Event ${i}`,
							startDate: 1700000000000,
							endDate: 1700086400000
						});
					}

					for (let i = 0; i < scenario.evalAuditCount; i++) {
						await ctx.db.insert('audit_logs', {
							action: 'create_evaluation',
							performerId: teacherId,
							targetTable: 'evaluations',
							targetId: `ev-${i}`,
							oldValue: null,
							newValue: {},
							timestamp: 1700000000000 + i
						});
					}
					for (let i = 0; i < scenario.userAuditCount; i++) {
						await ctx.db.insert('audit_logs', {
							action: 'update_user_role',
							performerId: teacherId,
							targetTable: 'users',
							targetId: teacherId,
							oldValue: null,
							newValue: {},
							timestamp: 1700000000000 + i
						});
					}

					const eslCohortId = await ctx.db.insert('esl_cohorts', {
						year: '2025-2026',
						grade: 7,
						level: 'A',
						classNumber: '1',
						status: 'active',
						createdAt: 1700000000000
					});

					return {
						teacherId,
						eslCohortId,
						studentInputs,
						expectedEvalCount: seededStudentIds.length > 0 ? scenario.evalCount : 0,
						hadProtectedIb11: classSpecs.some((c) => c.grade === 11 && c.class === 'IB'),
						hadProtectedIb12: classSpecs.some((c) => c.grade === 12 && c.class === 'IB')
					};
				});

				const expectedGrade12 = seeded.studentInputs.filter((s) => s.grade === 12);
				const expectedNotEnrolled = seeded.studentInputs.filter(
					(s) => s.grade !== 12 && s.status === 'Not Enrolled'
				);
				const expectedSurvivors = seeded.studentInputs.filter(
					(s) => s.grade >= 7 && s.grade <= 11 && s.status === 'Enrolled'
				);

				const result = await t.run((ctx) =>
					runYearEndMigration(ctx, { department: 'international' })
				);

				const after = await t.run(async (ctx) => ({
					students: await ctx.db.query('students').collect(),
					classes: await ctx.db.query('classes').collect(),
					users: await ctx.db.query('users').collect(),
					evaluations: await ctx.db.query('evaluations').collect(),
					houseEvents: await ctx.db.query('house_events').collect(),
					auditLogs: await ctx.db.query('audit_logs').collect(),
					backups: await ctx.db.query('backups').collect(),
					eslCohorts: await ctx.db.query('esl_cohorts').collect()
				}));

				// 1. Exact accounting + grade progression + zero orphans
				expect(result.grade12Deleted).toBe(expectedGrade12.length);
				expect(result.notEnrolledDeleted).toBe(expectedNotEnrolled.length);
				expect(result.gradesAdvanced).toBe(expectedSurvivors.length);
				expect(after.students).toHaveLength(expectedSurvivors.length);

				const classById = new Map(after.classes.map((c) => [c._id, c]));
				const survivorByCode = new Map(after.students.map((s) => [s.studentId, s]));
				expect(survivorByCode.size).toBe(expectedSurvivors.length);
				for (const exp of expectedSurvivors) {
					const row = survivorByCode.get(exp.studentId);
					expect(row).toBeDefined();
					const cls = row ? classById.get(row.classId) : undefined;
					expect(cls?.grade).toBe(exp.grade + 1);
					expect(cls?.class).toBe(exp.section);
				}

				// 2. No duplicate (grade, class) rows post-migration
				const classKeys = new Set(after.classes.map((c) => `${c.grade}:${c.class}`));
				expect(classKeys.size).toBe(after.classes.length);

				// 3. Homerooms cleared; users survive intact
				expect(after.classes.every((c) => c.homeroomTeacherId === undefined)).toBe(true);
				expect(after.users.map((u) => u._id)).toEqual([seeded.teacherId]);

				// 4. Non-protected empty classes deleted; protected IB 11/12 preserved
				const usedClassIds = new Set(after.students.map((s) => s.classId));
				for (const cls of after.classes) {
					const isProtectedIb = cls.class === 'IB' && (cls.grade === 11 || cls.grade === 12);
					expect(usedClassIds.has(cls._id) || isProtectedIb).toBe(true);
				}
				if (seeded.hadProtectedIb11) {
					expect(after.classes.some((c) => c.grade === 11 && c.class === 'IB')).toBe(true);
				}
				if (seeded.hadProtectedIb12) {
					expect(after.classes.some((c) => c.grade === 12 && c.class === 'IB')).toBe(true);
				}

				// 5. Cleared evaluations/events/eval-audit-logs; preserved user audit logs
				expect(after.evaluations).toHaveLength(0);
				expect(after.houseEvents).toHaveLength(0);
				expect(after.auditLogs.filter((l) => l.targetTable === 'evaluations')).toHaveLength(0);
				expect(after.auditLogs.filter((l) => l.targetTable === 'users')).toHaveLength(
					scenario.userAuditCount
				);
				expect(result.evaluationsCleared).toBe(seeded.expectedEvalCount);
				expect(result.auditLogsCleared).toBe(scenario.evalAuditCount);
				expect(result.eventsDeleted).toBe(scenario.houseEventCount);

				// 6. Auto-backup created with pre-migration counts and zero ESL rows
				expect(after.backups).toHaveLength(1);
				expect(after.backups[0].source).toBe('system_migration');
				expect(after.backups[0].department).toBe('international');
				const backupData = after.backups[0].data as {
					students: unknown[];
					evaluations: unknown[];
					eslCohorts: unknown[];
				};
				expect(backupData.students).toHaveLength(seeded.studentInputs.length);
				expect(backupData.evaluations).toHaveLength(seeded.expectedEvalCount);
				expect(backupData.eslCohorts).toHaveLength(0);

				// 7. ESL rows untouched and ESL department rejected before any backup/write
				expect(after.eslCohorts.map((c) => c._id)).toEqual([seeded.eslCohortId]);
				await expect(
					t.run((ctx) => runYearEndMigration(ctx, { department: 'esl' }))
				).rejects.toThrow(/International-only/);
				const backupsAfterRefusal = await t.run((ctx) => ctx.db.query('backups').collect());
				expect(backupsAfterRefusal).toHaveLength(1);
			}),
			{ numRuns: 25 }
		);
	});
});
