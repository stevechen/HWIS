import type { Id } from '../_generated/dataModel';

export type Role = 'super' | 'admin' | 'teacher' | 'student';
export type UserStatus = 'pending' | 'active';
export type StudentStatus = 'Enrolled' | 'Not Enrolled';

/** Departments a staff member can be assigned to. */
export type Department = 'international' | 'esl';

/** Department-scoped staff rank. Super is global (see CONTEXT.md), never per-department. */
export type DepartmentRole = 'admin' | 'teacher';

/**
 * Per-department staff assignment, mirroring the `users.departmentRoles`
 * column. A department is absent when the user has no access to it.
 */
export type DepartmentRoles = {
	international?: DepartmentRole;
	esl?: DepartmentRole;
};

export type EvaluationCapabilities = {
	viewAnyEvaluation: boolean;
	viewOwnEvaluation: boolean;
	editOwnEvaluation: boolean;
	editAnyEvaluation: boolean;
};

export type AuthorizationActor =
	| { kind: 'anonymous' }
	| { kind: 'staff'; subject: AccessSubject & { _id?: Id<'users'> } }
	| { kind: 'student'; studentId: Id<'students'>; enrollmentStatus: StudentStatus };

/**
 * The minimal normalized identity input for access decisions. Both the Convex
 * user profile (`Doc<'users'>`) and the Svelte viewer shape are assignable to
 * it, so every caller — backend guards and frontend layouts — decides against
 * the same policy.
 */
export type AccessSubject = {
	role?: Role;
	status?: UserStatus;
	enrollmentStatus?: StudentStatus;
	departmentRoles?: DepartmentRoles;
	email?: string;
};

/**
 * Accounts reserved purely for system administration/development that must never
 * appear in class teacher dropdowns or be assigned to teach a class.
 */
export const NON_ASSIGNABLE_EMAILS = ['steve.stevechen@gmail.com'] as const;

const NON_ASSIGNABLE_EMAIL_SET = new Set<string>(NON_ASSIGNABLE_EMAILS);

/** True when the email belongs to an account excluded from class teaching assignment. */
export function isNonAssignableEmail(email?: string | null): boolean {
	if (!email) return false;
	return NON_ASSIGNABLE_EMAIL_SET.has(email.trim().toLowerCase());
}

export const noEvaluationCapabilities: EvaluationCapabilities = {
	viewAnyEvaluation: false,
	viewOwnEvaluation: false,
	editOwnEvaluation: false,
	editAnyEvaluation: false
};

export function getEvaluationCapabilities(
	actor: AuthorizationActor,
	evaluation?: { teacherId: Id<'users'>; isUnlocked: boolean }
): EvaluationCapabilities {
	if (actor.kind === 'staff') {
		const { subject } = actor;
		const active = isActiveInternationalStaff(subject);
		const own = active && (evaluation === undefined || evaluation.teacherId === subject._id);
		const unlocked = evaluation === undefined || evaluation.isUnlocked;
		return {
			viewAnyEvaluation: active && isInternationalAdmin(subject),
			viewOwnEvaluation: own,
			editOwnEvaluation: own && unlocked,
			editAnyEvaluation: active && isSuper(subject) && unlocked
		};
	}
	if (actor.kind === 'student' && actor.enrollmentStatus === 'Enrolled') {
		return { ...noEvaluationCapabilities, viewOwnEvaluation: true };
	}
	return noEvaluationCapabilities;
}

/** True when the subject's role is Admin or Super User. */
export function isAdmin(subject: AccessSubject): boolean {
	return subject.role === 'admin' || subject.role === 'super';
}

/** True when the subject's role is Super User. */
export function isSuper(subject: AccessSubject): boolean {
	return subject.role === 'super';
}

/** True when the subject is staff (Teacher, Admin, or Super User). */
export function isStaff(subject: AccessSubject): boolean {
	return isAdmin(subject) || subject.role === 'teacher';
}

/** True when the subject is a Student (identity derived from email, no profile). */
export function isStudent(subject: AccessSubject): boolean {
	return subject.role === 'student';
}

/** True when the subject is a staff member whose account is Active. */
export function isActiveStaff(subject: AccessSubject): boolean {
	return isStaff(subject) && subject.status === 'active';
}

/** True when the subject may enter the Admin area: active International Admin or Super. */
export function canAccessAdminArea(subject: AccessSubject): boolean {
	return isAdmin(subject) && isInternationalAdmin(subject) && subject.status === 'active';
}

/**
 * Normalizes the department assignment of a subject.
 *
 * Legacy rows (where `departmentRoles` is `undefined`) only carry the global
 * `role`, so a staff role is read as an International assignment. Once an
 * explicit `departmentRoles` object is stored — including `{}` after a user's
 * last department is removed — it always wins and never falls back to
 * International.
 *
 * Note that this resolver does not widen access: ESL-only staff are stored with
 * base role `teacher` and `departmentRoles: { esl: ... }`. Super users are
 * handled by the department predicates below rather than by fabricating roles.
 */
export function resolveDepartmentRoles(subject: AccessSubject): DepartmentRoles {
	if (!isStaff(subject)) return {};
	const explicit = subject.departmentRoles;
	if (explicit !== undefined) {
		return {
			international: explicit.international,
			esl: explicit.esl
		};
	}
	if (subject.role === 'admin' || subject.role === 'teacher') {
		return { international: subject.role };
	}
	return {};
}

/** True when the subject works in the International department. Super has universal access. */
export function isInternationalStaff(subject: AccessSubject): boolean {
	return isSuper(subject) || resolveDepartmentRoles(subject).international !== undefined;
}

/** True when the subject administers the International department. Super has universal access. */
export function isInternationalAdmin(subject: AccessSubject): boolean {
	return isSuper(subject) || resolveDepartmentRoles(subject).international === 'admin';
}

/** True when the subject works in the ESL department. Super has universal access. */
export function isEslStaff(subject: AccessSubject): boolean {
	return isSuper(subject) || resolveDepartmentRoles(subject).esl !== undefined;
}

/** True when the subject administers the ESL department. Super has universal access. */
export function isEslAdmin(subject: AccessSubject): boolean {
	return isSuper(subject) || resolveDepartmentRoles(subject).esl === 'admin';
}

/** True when the subject spans both departments and therefore needs a department switcher. */
export function isHybridStaff(subject: AccessSubject): boolean {
	if (isSuper(subject)) return true;
	const roles = resolveDepartmentRoles(subject);
	return roles.international !== undefined && roles.esl !== undefined;
}

/** True when the subject is an Active member of the International department. */
export function isActiveInternationalStaff(subject: AccessSubject): boolean {
	return isInternationalStaff(subject) && subject.status === 'active';
}

/** True when the subject is an Active member of the ESL department. */
export function isActiveEslStaff(subject: AccessSubject): boolean {
	return isEslStaff(subject) && subject.status === 'active';
}

/**
 * True when the subject is eligible to hold an ESL class: active ESL staff —
 * an explicit `esl` department assignment, or Super who needs none — and no
 * one else. A legacy International-only teacher resolves through
 * `resolveDepartmentRoles` with no `esl` slot, so they are excluded.
 *
 * This is the *teaching* predicate and is deliberately narrower than
 * `isEslStaff`, which only decides who may enter the department. Both sides of
 * the assignment decision decide against it — the teacher dropdown reads it
 * through `esl.staff.listAssignable`, and the write path enforces it in
 * `esl.classes.assignTeacher` — so a teacher the UI never offered is one the
 * backend refuses to record.
 */
export function canTeachEslClass(subject: AccessSubject): boolean {
	return (
		(subject.status ?? 'active') === 'active' &&
		isEslStaff(subject) &&
		!isNonAssignableEmail(subject.email)
	);
}

/**
 * True when the subject is eligible to be assigned as an International homeroom
 * teacher: International staff (excluding students and ESL-only staff) and not
 * a reserved non-assignable account.
 */
export function canBeHomeroomTeacher(subject: AccessSubject): boolean {
	return isStaff(subject) && isInternationalStaff(subject) && !isNonAssignableEmail(subject.email);
}

/** True when the subject is a Student whose record is Enrolled. */
export function isEnrolledStudent(subject: AccessSubject): boolean {
	return isStudent(subject) && subject.enrollmentStatus === 'Enrolled';
}

/**
 * True when the subject should be admitted into the application from the root
 * page: Active staff or an Enrolled Student. Distinct from the Admin-area
 * guard so Pending users land on the landing page instead of redirect-looping.
 */
export function hasApplicationAccess(subject: AccessSubject): boolean {
	return (
		(isActiveStaff(subject) && (isInternationalStaff(subject) || isEslStaff(subject))) ||
		isEnrolledStudent(subject)
	);
}

/** True when an active International Teacher may use the authored-evaluation history interface. */
export function canReadTeacherHistory(subject: AccessSubject): boolean {
	return isActiveInternationalStaff(subject) && !isInternationalAdmin(subject);
}

/** True when active International Admin/Super users or the active authoring International Teacher may read an evaluation. */
export function canReadEvaluation(
	subject: AccessSubject & { _id?: Id<'users'> },
	evaluation: { teacherId: Id<'users'> }
): boolean {
	if (!isActiveInternationalStaff(subject)) return false;
	if (isInternationalAdmin(subject)) return true;
	return evaluation.teacherId === subject._id;
}

/** True when an active International staff member may edit an evaluation before the calendar lock. */
export function canEditEvaluation(
	subject: AccessSubject & { _id?: Id<'users'> },
	evaluation: { teacherId: Id<'users'> }
): boolean {
	if (!isActiveInternationalStaff(subject)) return false;
	return isSuper(subject) || evaluation.teacherId === subject._id;
}

/**
 * Builds a staff `AuthorizationActor` from a user profile (or any
 * `AccessSubject` that carries an `_id`). Every backend guard and the
 * frontend capability query decide against the same normalized actor.
 */
export function buildStaffActor(
	subject: AccessSubject & { _id?: Id<'users'> }
): AuthorizationActor {
	return { kind: 'staff', subject };
}

/** Evaluation context consumed by named operation guards. */
export type EvaluationContext = {
	teacherId: Id<'users'>;
	isUnlocked: boolean;
};

/**
 * Named read guard. Backed by `getEvaluationCapabilities`: a staff member may
 * read when they are Admin/Super (viewAny) or the authoring Teacher (viewOwn).
 * Student actors are denied here — their path is `getStudentEvaluationsAnonymous`.
 *
 * Lock status is irrelevant for reads, so `isUnlocked` is forced to `true` to
 * perform an auth-only check.
 *
 * Query handlers catch this error and return null/empty per endpoint contract.
 */
export function requireEvaluationRead(
	subject: AccessSubject & { _id?: Id<'users'> },
	evaluation: { teacherId: Id<'users'> }
): void {
	const actor = buildStaffActor(subject);
	const caps = getEvaluationCapabilities(actor, {
		teacherId: evaluation.teacherId,
		isUnlocked: true
	});
	if (!caps.viewAnyEvaluation && !caps.viewOwnEvaluation) {
		throw new Error('Forbidden');
	}
}

/** Alias preserved for existing callers and tests. */
export const requireEvaluationAccess = requireEvaluationRead;

/**
 * Named edit guard. Backed by `getEvaluationCapabilities`: Super may edit any
 * evaluation (editAny), Admin/Teacher their own (editOwn).
 *
 * The guard checks **authorisation only** (ownership + role + active status).
 * Calender-lock enforcement (`isEditable`) happens in the mutation handler
 * so that a distinct error message is produced for locked records, including
 * for Super.
 */
export function requireEvaluationEdit(
	subject: AccessSubject & { _id?: Id<'users'> },
	evaluation: { teacherId: Id<'users'> }
): void {
	const actor = buildStaffActor(subject);
	const caps = getEvaluationCapabilities(actor, {
		teacherId: evaluation.teacherId,
		isUnlocked: true
	});
	if (!caps.editAnyEvaluation && !caps.editOwnEvaluation) {
		throw new Error('Not authorized to edit this evaluation');
	}
}

/**
 * Named delete guard. Uses the same capability surface as edit but with a
 * distinct error message so callers can disambiguate auth vs. lock failures.
 */
export function requireEvaluationDelete(
	subject: AccessSubject & { _id?: Id<'users'> },
	evaluation: { teacherId: Id<'users'> }
): void {
	if (
		!isActiveInternationalStaff(subject) ||
		(!isSuper(subject) && evaluation.teacherId !== subject._id)
	) {
		throw new Error('Not authorized to delete this evaluation');
	}
}

/**
 * Named create guard. Backed by `getEvaluationCapabilities`: only active
 * International staff (Teacher/Admin/Super) may author evaluations. The `editOwn`/
 * `editAny` capabilities imply `create` since writing requires the same
 * role/status predicate.
 */
export function requireEvaluationCreate(subject: AccessSubject & { _id?: Id<'users'> }): void {
	if (!isActiveInternationalStaff(subject)) {
		throw new Error('Not authorized to create evaluations');
	}
}

export type BackupSubject = {
	creatorId?: Id<'users'>;
	source?: 'manual' | 'system_migration' | 'system_safety' | 'system_cron';
};

/** True when the backup is generated automatically by the system. */
export function isSystemBackup(backup?: BackupSubject): boolean {
	return Boolean(backup?.source && backup.source.startsWith('system_'));
}

/**
 * Admin-area authority over a backup: when the backup's department is known,
 * enforces department-scoped admin authority (`canAdministerDepartment`, which
 * admits Super and active admins of that department while refusing
 * cross-department admins). Falls back to the legacy global admin gate only
 * when no department is supplied.
 */
function hasBackupAdminAuthority(
	subject: AccessSubject & { _id?: Id<'users'> },
	department?: Department
): boolean {
	if (department !== undefined) {
		return canAdministerDepartment(subject, department);
	}
	return canAccessAdminArea(subject);
}

/** True when the subject may download the backup: Super, backup owner, or any admin if it's a system backup. */
export function canDownloadBackup(
	subject: AccessSubject & { _id?: Id<'users'> },
	backup: BackupSubject,
	department?: Department
): boolean {
	if (!hasBackupAdminAuthority(subject, department)) return false;
	if (isSuper(subject)) return true;
	if (isSystemBackup(backup)) return true;
	return Boolean(subject._id && backup.creatorId === subject._id);
}

/** True when the subject may rename the backup: Super can rename any backup, or owner if not a system backup. */
export function canRenameBackup(
	subject: AccessSubject & { _id?: Id<'users'> },
	backup: BackupSubject,
	department?: Department
): boolean {
	if (!hasBackupAdminAuthority(subject, department)) return false;
	if (isSuper(subject)) return true;
	if (isSystemBackup(backup)) return false;
	return Boolean(subject._id && backup.creatorId === subject._id);
}

/** True when the subject may delete the backup: Super can delete any backup, or owner if not a system backup. */
export function canDeleteBackup(
	subject: AccessSubject & { _id?: Id<'users'> },
	backup: BackupSubject,
	department?: Department
): boolean {
	if (!hasBackupAdminAuthority(subject, department)) return false;
	if (isSuper(subject)) return true;
	if (isSystemBackup(backup)) return false;
	return Boolean(subject._id && backup.creatorId === subject._id);
}

/** True when active admin/super may restore from a backup: any active admin or super. */
export function canRestoreBackup(subject: AccessSubject): boolean {
	return canAccessAdminArea(subject);
}

/**
 * True when the subject may administer *department-scoped* data (backups,
 * restores, year-end migration): a Super user or an Active admin of that
 * department.
 *
 * A legacy admin (base role `admin`, no `departmentRoles`) reads as an
 * International admin through `resolveDepartmentRoles`, so the original
 * HWIS behaviour is preserved. An ESL-only admin (base role `teacher`,
 * `departmentRoles.esl === 'admin'`) passes the ESL gate but is refused an
 * International one, closing the cross-department hole where a single global
 * admin check let either side overwrite the other.
 *
 * Both the backend guards and the UI must decide against this predicate
 * (ADR-0010); the per-department admin predicates it delegates to are the
 * only place that knowledge lives.
 */
export function canAdministerDepartment(subject: AccessSubject, department: Department): boolean {
	if (subject.status !== 'active') return false;
	return department === 'esl' ? isEslAdmin(subject) : isInternationalAdmin(subject);
}

/**
 * True when the subject may restore a *department-scoped* backup. Restoring is
 * the same authority as administering the department's backups, named
 * separately because restore is the destructive operation callers audit.
 */
export function canRestoreDepartment(subject: AccessSubject, department: Department): boolean {
	return canAdministerDepartment(subject, department);
}
