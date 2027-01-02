import { describe, expect, it } from 'vite-plus/test';
import * as fc from 'fast-check';
import type { Id } from './_generated/dataModel';
import {
	NON_ASSIGNABLE_EMAILS,
	canAccessAdminArea,
	canAdministerDepartment,
	canBeHomeroomTeacher,
	canDeleteBackup,
	canDownloadBackup,
	canEditEvaluation,
	canReadEvaluation,
	canReadTeacherHistory,
	canRenameBackup,
	canRestoreBackup,
	canRestoreDepartment,
	canTeachEslClass,
	getEvaluationCapabilities,
	hasApplicationAccess,
	isActiveEslStaff,
	isActiveInternationalStaff,
	isActiveStaff,
	isAdmin,
	isEnrolledStudent,
	isEslAdmin,
	isEslStaff,
	isInternationalAdmin,
	isInternationalStaff,
	isNonAssignableEmail,
	isStaff,
	isSuper,
	isSystemBackup,
	requireEvaluationCreate,
	requireEvaluationDelete,
	requireEvaluationEdit,
	requireEvaluationRead,
	resolveDepartmentRoles,
	type AccessSubject,
	type BackupSubject,
	type Department,
	type DepartmentRole,
	type DepartmentRoles,
	type Role,
	type StudentStatus,
	type UserStatus
} from './shared/authorization';

const roleArb = fc.constantFrom<Role | undefined>(
	'super',
	'admin',
	'teacher',
	'student',
	undefined
);
const statusArb = fc.constantFrom<UserStatus | undefined>('active', 'pending', undefined);
const enrollmentArb = fc.constantFrom<StudentStatus | undefined>(
	'Enrolled',
	'Not Enrolled',
	undefined
);
const deptRoleArb = fc.constantFrom<DepartmentRole | undefined>('admin', 'teacher', undefined);
const departmentArb = fc.constantFrom<Department>('international', 'esl');

const departmentRolesArb: fc.Arbitrary<DepartmentRoles | undefined> = fc.oneof(
	fc.constant(undefined),
	fc.constant({}),
	fc
		.record({
			international: deptRoleArb,
			esl: deptRoleArb
		})
		.map((roles) => {
			const out: DepartmentRoles = {};
			if (roles.international !== undefined) out.international = roles.international;
			if (roles.esl !== undefined) out.esl = roles.esl;
			return out;
		})
);

function randomCase(input: string, mask: readonly boolean[]): string {
	return input
		.split('')
		.map((ch, idx) => (mask[idx % mask.length] ? ch.toUpperCase() : ch.toLowerCase()))
		.join('');
}

const nonAssignableEmailArb = fc
	.tuple(
		fc.constantFrom(...NON_ASSIGNABLE_EMAILS),
		fc.array(fc.boolean(), { minLength: 1, maxLength: 32 }),
		fc.integer({ min: 0, max: 3 }),
		fc.integer({ min: 0, max: 3 })
	)
	.map(
		([email, mask, lead, trail]) =>
			`${' '.repeat(lead)}${randomCase(email, mask)}${' '.repeat(trail)}`
	);

const regularEmailArb = fc.constantFrom<string | undefined>(
	undefined,
	'',
	'teacher@hwhs.tc.edu.tw',
	'steve@hwhs.tc.edu.tw',
	'steve.homecook@gmail.com',
	's123456@std.hwhs.tc.edu.tw'
);

const emailArb = fc.oneof(regularEmailArb, nonAssignableEmailArb);

const subjectArb: fc.Arbitrary<AccessSubject & { _id?: Id<'users'> }> = fc.record({
	role: roleArb,
	status: statusArb,
	enrollmentStatus: enrollmentArb,
	departmentRoles: departmentRolesArb,
	email: emailArb,
	_id: fc.constantFrom<Id<'users'> | undefined>(
		'users-a' as Id<'users'>,
		'users-b' as Id<'users'>,
		undefined
	)
});

const userIdArb = fc.constantFrom<Id<'users'>>(
	'users-a' as Id<'users'>,
	'users-b' as Id<'users'>,
	'users-c' as Id<'users'>
);

const backupArb: fc.Arbitrary<BackupSubject> = fc.record({
	creatorId: fc.option(userIdArb, { nil: undefined }),
	source: fc.constantFrom<BackupSubject['source']>(
		undefined,
		'manual',
		'system_migration',
		'system_safety',
		'system_cron'
	)
});

function didThrow(fn: () => void): boolean {
	try {
		fn();
		return false;
	} catch {
		return true;
	}
}

describe('authorization property tests', () => {
	it('denies all active staff, admin, department-admin, backup, and evaluation access when status !== active', async () => {
		await fc.assert(
			fc.property(
				subjectArb.filter((s) => s.status !== 'active'),
				departmentArb,
				userIdArb,
				backupArb,
				fc.boolean(),
				(subject, department, evalTeacherId, backup, isUnlocked) => {
					expect(isActiveStaff(subject)).toBe(false);
					expect(isActiveInternationalStaff(subject)).toBe(false);
					expect(isActiveEslStaff(subject)).toBe(false);
					expect(canAccessAdminArea(subject)).toBe(false);
					expect(canAdministerDepartment(subject, department)).toBe(false);
					expect(canRestoreDepartment(subject, department)).toBe(false);
					expect(canRestoreBackup(subject)).toBe(false);
					expect(canReadTeacherHistory(subject)).toBe(false);
					expect(canReadEvaluation(subject, { teacherId: evalTeacherId })).toBe(false);
					expect(canEditEvaluation(subject, { teacherId: evalTeacherId })).toBe(false);
					expect(canDownloadBackup(subject, backup, department)).toBe(false);
					expect(canRenameBackup(subject, backup, department)).toBe(false);
					expect(canDeleteBackup(subject, backup, department)).toBe(false);
					expect(
						getEvaluationCapabilities(
							{ kind: 'staff', subject },
							{ teacherId: evalTeacherId, isUnlocked }
						)
					).toEqual({
						viewAnyEvaluation: false,
						viewOwnEvaluation: false,
						editOwnEvaluation: false,
						editAnyEvaluation: false
					});
				}
			),
			{ numRuns: 200 }
		);
	});

	it('grants active super universal department, admin, backup, and evaluation access (respecting lock and non-assignable email)', async () => {
		await fc.assert(
			fc.property(
				departmentRolesArb,
				emailArb,
				departmentArb,
				userIdArb,
				backupArb,
				fc.boolean(),
				(departmentRoles, email, department, evalTeacherId, backup, isUnlocked) => {
					const superUser: AccessSubject & { _id: Id<'users'> } = {
						role: 'super',
						status: 'active',
						departmentRoles,
						email,
						_id: 'users-a' as Id<'users'>
					};
					expect(isSuper(superUser)).toBe(true);
					expect(isAdmin(superUser)).toBe(true);
					expect(isStaff(superUser)).toBe(true);
					expect(isInternationalStaff(superUser)).toBe(true);
					expect(isInternationalAdmin(superUser)).toBe(true);
					expect(isEslStaff(superUser)).toBe(true);
					expect(isEslAdmin(superUser)).toBe(true);
					expect(canAccessAdminArea(superUser)).toBe(true);
					expect(canAdministerDepartment(superUser, department)).toBe(true);
					expect(canDownloadBackup(superUser, backup, department)).toBe(true);
					expect(canRenameBackup(superUser, backup, department)).toBe(true);
					expect(canDeleteBackup(superUser, backup, department)).toBe(true);
					expect(canTeachEslClass(superUser)).toBe(!isNonAssignableEmail(email));
					expect(canBeHomeroomTeacher(superUser)).toBe(!isNonAssignableEmail(email));

					const caps = getEvaluationCapabilities(
						{ kind: 'staff', subject: superUser },
						{ teacherId: evalTeacherId, isUnlocked }
					);
					expect(caps.viewAnyEvaluation).toBe(true);
					expect(caps.editAnyEvaluation).toBe(isUnlocked);
				}
			),
			{ numRuns: 200 }
		);
	});

	it('enforces explicit department isolation for non-super staff, including empty departmentRoles', async () => {
		await fc.assert(
			fc.property(
				fc.constantFrom<Role>('teacher', 'admin'),
				statusArb,
				emailArb,
				userIdArb,
				backupArb,
				deptRoleArb.filter((r): r is DepartmentRole => r !== undefined),
				(role, status, email, evalTeacherId, backup, deptRole) => {
					const eslOnly: AccessSubject & { _id: Id<'users'> } = {
						role,
						status,
						email,
						departmentRoles: { esl: deptRole },
						_id: 'users-a' as Id<'users'>
					};
					expect(isInternationalStaff(eslOnly)).toBe(false);
					expect(isInternationalAdmin(eslOnly)).toBe(false);
					expect(canAccessAdminArea(eslOnly)).toBe(false);
					expect(canBeHomeroomTeacher(eslOnly)).toBe(false);
					expect(canAdministerDepartment(eslOnly, 'international')).toBe(false);
					expect(canDownloadBackup(eslOnly, backup, 'international')).toBe(false);
					expect(canReadEvaluation(eslOnly, { teacherId: evalTeacherId })).toBe(false);
					expect(canEditEvaluation(eslOnly, { teacherId: evalTeacherId })).toBe(false);

					const intlOnly: AccessSubject & { _id: Id<'users'> } = {
						role,
						status,
						email,
						departmentRoles: { international: deptRole },
						_id: 'users-a' as Id<'users'>
					};
					expect(isEslStaff(intlOnly)).toBe(false);
					expect(isEslAdmin(intlOnly)).toBe(false);
					expect(canTeachEslClass(intlOnly)).toBe(false);
					expect(canAdministerDepartment(intlOnly, 'esl')).toBe(false);
					expect(canDownloadBackup(intlOnly, backup, 'esl')).toBe(false);

					const emptyDepts: AccessSubject & { _id: Id<'users'> } = {
						role,
						status,
						email,
						departmentRoles: {},
						_id: 'users-a' as Id<'users'>
					};
					expect(resolveDepartmentRoles(emptyDepts)).toEqual({
						international: undefined,
						esl: undefined
					});
					expect(isInternationalStaff(emptyDepts)).toBe(false);
					expect(isEslStaff(emptyDepts)).toBe(false);
					expect(hasApplicationAccess(emptyDepts)).toBe(false);
				}
			),
			{ numRuns: 200 }
		);
	});

	it('never allows non-assignable emails to teach ESL or be homeroom teachers regardless of role or casing', async () => {
		await fc.assert(
			fc.property(
				roleArb,
				statusArb,
				departmentRolesArb,
				nonAssignableEmailArb,
				(role, status, departmentRoles, email) => {
					const subject: AccessSubject = { role, status, departmentRoles, email };
					expect(isNonAssignableEmail(email)).toBe(true);
					expect(canTeachEslClass(subject)).toBe(false);
					expect(canBeHomeroomTeacher(subject)).toBe(false);
				}
			),
			{ numRuns: 200 }
		);
	});

	it('restricts student subjects strictly to enrollment-gated application and own-view access', async () => {
		await fc.assert(
			fc.property(
				statusArb,
				enrollmentArb,
				departmentRolesArb,
				departmentArb,
				userIdArb,
				fc.boolean(),
				(status, enrollmentStatus, departmentRoles, department, evalTeacherId, isUnlocked) => {
					const studentSubject: AccessSubject & { _id: Id<'users'> } = {
						role: 'student',
						status,
						enrollmentStatus,
						departmentRoles,
						_id: 'users-a' as Id<'users'>
					};
					expect(isStaff(studentSubject)).toBe(false);
					expect(isAdmin(studentSubject)).toBe(false);
					expect(isActiveStaff(studentSubject)).toBe(false);
					expect(canAccessAdminArea(studentSubject)).toBe(false);
					expect(canAdministerDepartment(studentSubject, department)).toBe(false);
					expect(isEnrolledStudent(studentSubject)).toBe(enrollmentStatus === 'Enrolled');
					expect(hasApplicationAccess(studentSubject)).toBe(enrollmentStatus === 'Enrolled');

					const caps = getEvaluationCapabilities(
						{
							kind: 'student',
							studentId: 'students-1' as Id<'students'>,
							enrollmentStatus: enrollmentStatus ?? 'Not Enrolled'
						},
						{ teacherId: evalTeacherId, isUnlocked }
					);
					expect(caps.viewAnyEvaluation).toBe(false);
					expect(caps.editOwnEvaluation).toBe(false);
					expect(caps.editAnyEvaluation).toBe(false);
					expect(caps.viewOwnEvaluation).toBe((enrollmentStatus ?? 'Not Enrolled') === 'Enrolled');
				}
			),
			{ numRuns: 200 }
		);
	});

	it('preserves calendar-lock monotonicity for evaluation capabilities', async () => {
		await fc.assert(
			fc.property(subjectArb, userIdArb, (subject, evalTeacherId) => {
				const locked = getEvaluationCapabilities(
					{ kind: 'staff', subject },
					{ teacherId: evalTeacherId, isUnlocked: false }
				);
				const unlocked = getEvaluationCapabilities(
					{ kind: 'staff', subject },
					{ teacherId: evalTeacherId, isUnlocked: true }
				);
				expect(locked.editOwnEvaluation).toBe(false);
				expect(locked.editAnyEvaluation).toBe(false);
				expect(locked.viewOwnEvaluation).toBe(unlocked.viewOwnEvaluation);
				expect(locked.viewAnyEvaluation).toBe(unlocked.viewAnyEvaluation);
			}),
			{ numRuns: 200 }
		);
	});

	it('keeps pure evaluation predicates aligned with throwing named guards', async () => {
		await fc.assert(
			fc.property(subjectArb, userIdArb, (subject, evalTeacherId) => {
				const evaluation = { teacherId: evalTeacherId };
				expect(!didThrow(() => requireEvaluationRead(subject, evaluation))).toBe(
					canReadEvaluation(subject, evaluation)
				);
				expect(!didThrow(() => requireEvaluationEdit(subject, evaluation))).toBe(
					canEditEvaluation(subject, evaluation)
				);
				expect(!didThrow(() => requireEvaluationDelete(subject, evaluation))).toBe(
					canEditEvaluation(subject, evaluation)
				);
				expect(!didThrow(() => requireEvaluationCreate(subject))).toBe(
					isActiveInternationalStaff(subject)
				);
			}),
			{ numRuns: 200 }
		);
	});

	it('enforces backup capability hierarchy, system backup immutability, and restore parity', async () => {
		await fc.assert(
			fc.property(
				subjectArb,
				backupArb,
				fc.option(departmentArb, { nil: undefined }),
				(subject, backup, department) => {
					const canDownload = canDownloadBackup(subject, backup, department);
					const canRename = canRenameBackup(subject, backup, department);
					const canDelete = canDeleteBackup(subject, backup, department);
					expect(canRename).toBe(canDelete);
					if (canRename || canDelete) {
						expect(canDownload).toBe(true);
					}
					if (isSystemBackup(backup) && !isSuper(subject)) {
						expect(canRename).toBe(false);
						expect(canDelete).toBe(false);
					}
					if (department !== undefined) {
						expect(canRestoreDepartment(subject, department)).toBe(
							canAdministerDepartment(subject, department)
						);
					}
				}
			),
			{ numRuns: 200 }
		);
	});
});
