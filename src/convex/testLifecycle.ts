import { mutation, query } from './_generated/server';
import { v } from 'convex/values';
import type { Doc, Id } from './_generated/dataModel';
import type { MutationCtx } from './_generated/server';
import { authComponent, requireAdminForSensitiveOperation } from './auth';
import { resolveDepartmentRoles } from './shared/authorization';
import { resolveBackupDepartment } from './shared/backup_snapshot';
import { weekStartOf } from './shared/evaluation_week';
import {
	applyDeltasToRollupRows,
	readSnapshotState,
	requestBoardRefresh,
	type EvaluationDelta
} from './board_rollups';

// Core infrastructure users that are shared across parallel tests and have
// valid storageState; they must never be deleted by any teardown path.
const PROTECTED_EMAILS = new Set([
	'teacher@hwis.test',
	'admin@hwis.test',
	'super@hwis.test',
	'esladmin@hwis.test'
]);

/** Tables the International department owns. */
const INTERNATIONAL_TARGET_TABLES = new Set([
	'students',
	'evaluations',
	'point_categories',
	'house_events',
	'classes'
]);

/** Tables the ESL department owns, including the unprefixed notes table. */
const ESL_TARGET_TABLES = new Set([
	'esl_cohorts',
	'esl_classes',
	'esl_class_meetings',
	'esl_teacher_availability',
	'esl_semesters',
	'esl_events',
	'esl_students',
	'teacher_notes',
	'esl_seating_charts',
	'esl_seating_rules',
	'esl_classroom_sessions',
	'esl_group_presets',
	'esl_demerits',
	'esl_communication_slips',
	'esl_classroom_settings',
	'esl_grades',
	'esl_teacher_preferences',
	'game_sets',
	'game_questions',
	'game_media_refs',
	'game_presets',
	'game_sessions'
]);

// AuthIds created by the test seeding mutations (dataFactory, testE2E, etc.).
const TEST_AUTH_ID_PREFIXES = ['e2e_', 'e2e-', 'test_', 'eval_', 'e2e-test_'];
const TEST_AUTH_IDS = new Set([
	'test-user-id',
	'test_admin',
	'default_user',
	'e2e_teacher1',
	'e2e_teacher2'
]);

const SCOPE = v.union(
	v.literal('students'),
	v.literal('categories'),
	v.literal('evaluations'),
	v.literal('houseEvents'),
	v.literal('backups'),
	v.literal('auditLogs'),
	// The ESL department's own tables. A roster import writes cohorts, students
	// and classes in one transaction and is invisible to every other scope, so
	// without this a spec that imports a workbook leaves its year behind.
	v.literal('esl'),
	// The International department's tables, the mirror of `esl`. Backups are
	// department-scoped now (`backups.department`, legacy = international), so
	// each department scope also removes only its own tagged backups + chunks.
	v.literal('international'),
	v.literal('all')
);

type TeardownEvaluationRecord = {
	studentId: Id<'students'>;
	categoryId: Id<'point_categories'>;
	value: number;
};

type TeardownContext = {
	ctx: MutationCtx;
	e2eTag?: string;
	deleted: Record<string, number>;
	studentIds: Id<'students'>[];
	evaluationIds: Id<'evaluations'>[];
	deletedEvaluations: TeardownEvaluationRecord[];
	studentClassIds: Id<'classes'>[];
	limitClassesToStudentIds: boolean;
};

function getE2ETag() {
	return `e2e-test_${Date.now().toString().slice(-6)}`;
}

function isTestEmail(email?: string) {
	return Boolean(email && (email.includes('test') || email.includes('hwis.test')));
}

function bump(teardown: TeardownContext, table: string, count: number) {
	teardown.deleted[table] = (teardown.deleted[table] ?? 0) + count;
}

async function deleteRollupsForStudents(
	db: MutationCtx['db'],
	studentIds: ReadonlyArray<Id<'students'>>
): Promise<void> {
	if (studentIds.length === 0) return;
	const rollups = await Promise.all(
		studentIds.map((studentId) =>
			db
				.query('student_point_totals')
				.withIndex('by_studentId', (q) => q.eq('studentId', studentId))
				.first()
		)
	);
	await Promise.all(
		rollups
			.filter((rollup): rollup is NonNullable<typeof rollup> => rollup !== null)
			.map((rollup) => db.delete(rollup._id))
	);
}

async function syncBoardRollupsAfterTeardown(
	ctx: MutationCtx,
	params: {
		deletedEvaluations: ReadonlyArray<TeardownEvaluationRecord>;
		deletedStudentIds: ReadonlyArray<Id<'students'>>;
		touchedBoardInputs: boolean;
	}
): Promise<void> {
	const state = await readSnapshotState(ctx.db);
	if (!state || state.status === 'uninitialized') return;

	if (state.status === 'backfilling') {
		if (params.deletedEvaluations.length > 0 || params.deletedStudentIds.length > 0) {
			await ctx.db.patch(state._id, { lastEvalWriteAt: Date.now(), dirty: true });
		} else if (params.touchedBoardInputs && !state.dirty) {
			await ctx.db.patch(state._id, { dirty: true });
		}
		return;
	}

	const deletedStudentSet = new Set(params.deletedStudentIds);
	const deltas: EvaluationDelta[] = params.deletedEvaluations
		.filter((evaluation) => !deletedStudentSet.has(evaluation.studentId))
		.map((evaluation) => ({
			studentId: evaluation.studentId,
			categoryId: evaluation.categoryId,
			delta: -evaluation.value
		}));
	if (deltas.length > 0) {
		await applyDeltasToRollupRows(ctx.db, deltas);
	}
	if (params.touchedBoardInputs) {
		await requestBoardRefresh(ctx);
	}
}

async function deleteStudentsByTag(teardown: TeardownContext) {
	const students = await teardown.ctx.db
		.query('students')
		.withIndex('by_e2eTag', (q) => q.eq('e2eTag', teardown.e2eTag))
		.collect();
	const ids = students.map((s) => s._id);
	await deleteRollupsForStudents(teardown.ctx.db, ids);
	await Promise.all(ids.map((id) => teardown.ctx.db.delete(id)));
	if (ids.length > 0) bump(teardown, 'students', ids.length);
	teardown.studentIds.push(...ids);
	return ids;
}

async function deleteEvaluationsByTag(teardown: TeardownContext) {
	const evaluationsById = new Map<Id<'evaluations'>, TeardownEvaluationRecord>();
	const timestamps: number[] = [];
	const tagged = await teardown.ctx.db
		.query('evaluations')
		.withIndex('by_e2eTag', (q) => q.eq('e2eTag', teardown.e2eTag))
		.collect();
	for (const evaluation of tagged) {
		evaluationsById.set(evaluation._id, {
			studentId: evaluation.studentId,
			categoryId: evaluation.categoryId,
			value: evaluation.value
		});
		timestamps.push(evaluation.timestamp);
	}
	for (const studentId of teardown.studentIds) {
		const dependents = await teardown.ctx.db
			.query('evaluations')
			.withIndex('by_studentId', (q) => q.eq('studentId', studentId))
			.collect();
		for (const evaluation of dependents) {
			evaluationsById.set(evaluation._id, {
				studentId: evaluation.studentId,
				categoryId: evaluation.categoryId,
				value: evaluation.value
			});
			timestamps.push(evaluation.timestamp);
		}
	}
	for (const id of evaluationsById.keys()) {
		await teardown.ctx.db.delete(id);
	}
	if (evaluationsById.size > 0) bump(teardown, 'evaluations', evaluationsById.size);
	teardown.evaluationIds.push(...evaluationsById.keys());
	teardown.deletedEvaluations.push(...evaluationsById.values());

	// Weekly report snapshots (ADR-0022) are derived from evaluations, so drop
	// the rows for every week these deletions touched. Deleting the row (rather
	// than adjusting its count) keeps "row missing = not computed yet" honest:
	// the read path recounts the newest few weeks live and the nightly rebuild
	// restores the rest.
	const weekStarts = new Set(timestamps.map((timestamp) => weekStartOf(timestamp)));
	let deletedSnapshots = 0;
	for (const weekStart of weekStarts) {
		const rows = await teardown.ctx.db
			.query('weekly_report_weeks')
			.withIndex('by_weekStart', (q) => q.eq('weekStart', weekStart))
			.collect();
		for (const row of rows) {
			await teardown.ctx.db.delete(row._id);
			deletedSnapshots++;
		}
	}
	if (deletedSnapshots > 0) bump(teardown, 'weekly_report_weeks', deletedSnapshots);

	return [...evaluationsById.keys()];
}

async function deleteAuditLogsByTag(teardown: TeardownContext, targets?: ReadonlySet<string>) {
	const ids = new Set<Id<'audit_logs'>>();
	const tagged = await teardown.ctx.db
		.query('audit_logs')
		.withIndex('by_e2eTag', (q) => q.eq('e2eTag', teardown.e2eTag))
		.collect();
	for (const log of tagged) {
		// An audit log is shared infrastructure: only remove the rows whose
		// target belongs to the department being torn down.
		if (targets && !targets.has(log.targetTable)) continue;
		ids.add(log._id);
	}
	for (const evaluationId of teardown.evaluationIds) {
		const logs = await teardown.ctx.db
			.query('audit_logs')
			.withIndex('by_target', (q) =>
				q.eq('targetTable', 'evaluations').eq('targetId', evaluationId)
			)
			.collect();
		for (const log of logs) ids.add(log._id);
	}
	for (const studentId of teardown.studentIds) {
		const logs = await teardown.ctx.db
			.query('audit_logs')
			.withIndex('by_target', (q) => q.eq('targetTable', 'students').eq('targetId', studentId))
			.collect();
		for (const log of logs) ids.add(log._id);
	}
	for (const id of ids) {
		await teardown.ctx.db.delete(id);
	}
	if (ids.size > 0) bump(teardown, 'audit_logs', ids.size);
}

async function deleteCategoriesByTag(teardown: TeardownContext) {
	const categories = await teardown.ctx.db
		.query('point_categories')
		.withIndex('by_e2eTag', (q) => q.eq('e2eTag', teardown.e2eTag))
		.collect();
	for (const category of categories) {
		await teardown.ctx.db.delete(category._id);
	}
	if (categories.length > 0) bump(teardown, 'point_categories', categories.length);
}

async function deleteHouseEventsByTag(teardown: TeardownContext) {
	const events = await teardown.ctx.db
		.query('house_events')
		.withIndex('by_e2eTag', (q) => q.eq('e2eTag', teardown.e2eTag))
		.collect();
	for (const event of events) {
		await teardown.ctx.db.delete(event._id);
	}
	if (events.length > 0) bump(teardown, 'house_events', events.length);
}

async function deleteBackupsByTag(teardown: TeardownContext, department?: 'international' | 'esl') {
	const backups = await teardown.ctx.db
		.query('backups')
		.withIndex('by_e2eTag', (q) => q.eq('e2eTag', teardown.e2eTag))
		.collect();
	let count = 0;
	for (const backup of backups) {
		// Legacy rows carry no department and belong to International.
		if (department && resolveBackupDepartment(backup) !== department) continue;
		const chunks = await teardown.ctx.db
			.query('backup_chunks')
			.withIndex('by_backupId', (q) => q.eq('backupId', backup._id))
			.collect();
		for (const chunk of chunks) await teardown.ctx.db.delete(chunk._id);
		await teardown.ctx.db.delete(backup._id);
		count++;
	}
	if (count > 0) bump(teardown, 'backups', count);
}

async function deleteUsersByTag(teardown: TeardownContext, department?: 'international' | 'esl') {
	const users = await teardown.ctx.db
		.query('users')
		.withIndex('by_e2eTag', (q) => q.eq('e2eTag', teardown.e2eTag))
		.collect();
	let count = 0;
	for (const user of users) {
		const roles = resolveDepartmentRoles(user);
		const isShared = roles.international !== undefined && roles.esl !== undefined;
		// A user holding both departments is shared state, not this
		// department's test data: removing them would strip the other
		// department's access mid-run.
		if (isShared) continue;
		if (department === 'international' && roles.international === undefined) continue;
		if (department === 'esl' && roles.esl === undefined) continue;
		await teardown.ctx.db.delete(user._id);
		count++;
	}
	if (count > 0) bump(teardown, 'users', count);
}

// Removes classes that no longer reference any student after cascade teardown.
async function deleteOrphanedClasses(teardown: TeardownContext) {
	const classes = teardown.e2eTag
		? await teardown.ctx.db
				.query('classes')
				.withIndex('by_e2eTag', (q) => q.eq('e2eTag', teardown.e2eTag))
				.collect()
		: await teardown.ctx.db.query('classes').collect();
	const candidates = teardown.limitClassesToStudentIds
		? new Set(teardown.studentClassIds)
		: undefined;
	let count = 0;
	for (const cls of classes) {
		if (candidates && !candidates.has(cls._id)) continue;
		const studentsInClass = await teardown.ctx.db
			.query('students')
			.withIndex('by_classId', (q) => q.eq('classId', cls._id))
			.take(1);
		if (studentsInClass.length === 0) {
			await teardown.ctx.db.delete(cls._id);
			count++;
		}
	}
	if (count > 0) bump(teardown, 'classes', count);
}

// Seeded audit logs (no e2eTag) or logs performed by the default_user test user.
async function deleteUntaggedAuditLogs(teardown: TeardownContext) {
	const logs = await teardown.ctx.db.query('audit_logs').collect();
	const defaultUser = await teardown.ctx.db
		.query('users')
		.withIndex('by_authId', (q) => q.eq('authId', 'default_user'))
		.first();
	let count = 0;
	for (const log of logs) {
		if (!log.e2eTag || (defaultUser && log.performerId === defaultUser._id)) {
			await teardown.ctx.db.delete(log._id);
			count++;
		}
	}
	if (count > 0) bump(teardown, 'audit_logs', count);
}

// Audit-log performer users created via e2eSeedAuditLogs(testAuthId).

async function deleteTestPerformerUser(teardown: TeardownContext) {
	const { e2eTag } = teardown;
	if (!e2eTag || !TEST_AUTH_ID_PREFIXES.some((prefix) => e2eTag.startsWith(prefix))) return;
	const user = await teardown.ctx.db
		.query('users')
		.withIndex('by_authId', (q) => q.eq('authId', e2eTag))
		.first();
	if (user) {
		await teardown.ctx.db.delete(user._id);
		bump(teardown, 'users', 1);
	}
}

/**
 * Remove every row matching `e2eTag` across the resource graph, cascading to
 * untagged dependents (evaluations and audit logs referencing tagged parents).
 * `scope` narrows teardown to a single data type or department. `esl` touches
 * only the ESL graph (and tagged ESL-only users); `international` touches only
 * the HWIS graph (and tagged International-only users); `all` clears both.
 * Cascade order is deterministic: students → evaluations → audit_logs →
 * point_categories → house_events → backups → users → orphaned classes, with
 * the ESL graph removed before users. A user holding roles in both departments
 * is shared state and survives every scope.
 */
export const teardownByTag = mutation({
	args: {
		scope: v.optional(SCOPE),
		e2eTag: v.optional(v.string())
	},
	handler: async (ctx, args) => {
		await requireAdminForSensitiveOperation(ctx);
		const scope = args.scope ?? 'all';
		const e2eTag = args.e2eTag ?? getE2ETag();
		const teardown: TeardownContext = {
			ctx,
			e2eTag,
			deleted: {},
			studentIds: [],
			evaluationIds: [],
			deletedEvaluations: [],
			studentClassIds: [],
			limitClassesToStudentIds: scope === 'students'
		};
		const hasTag = args.e2eTag !== undefined;
		const isAll = scope === 'all';
		const isInternational = scope === 'international';

		if (scope === 'auditLogs' && !hasTag) {
			await deleteUntaggedAuditLogs(teardown);
			return { deleted: teardown.deleted };
		}

		// HWIS graph. `international` is the department-scoped name for exactly
		// these tables; `esl` never reaches them.
		if (isAll || isInternational || scope === 'students') {
			const taggedStudents = await ctx.db
				.query('students')
				.withIndex('by_e2eTag', (q) => q.eq('e2eTag', e2eTag))
				.collect();
			teardown.studentClassIds = taggedStudents.map((student) => student.classId);
			await deleteStudentsByTag(teardown);
		}
		if (isAll || isInternational || scope === 'students' || scope === 'evaluations') {
			await deleteEvaluationsByTag(teardown);
		}
		if (
			isAll ||
			isInternational ||
			scope === 'students' ||
			scope === 'evaluations' ||
			scope === 'auditLogs'
		) {
			await deleteAuditLogsByTag(
				teardown,
				isInternational ? INTERNATIONAL_TARGET_TABLES : undefined
			);
		}
		if (scope === 'auditLogs') {
			await deleteTestPerformerUser(teardown);
		}
		if (isAll || isInternational || scope === 'categories') {
			await deleteCategoriesByTag(teardown);
		}
		if (isAll || isInternational || scope === 'houseEvents') {
			await deleteHouseEventsByTag(teardown);
		}
		// Backups are department-scoped (legacy rows = international), so each
		// department scope removes only its own tagged backups and chunks.
		if (isAll || scope === 'backups') {
			await deleteBackupsByTag(teardown);
		}

		if (scope === 'esl') {
			await deleteBackupsByTag(teardown, 'esl');
			await deleteAuditLogsByTag(teardown, ESL_TARGET_TABLES);
			await deleteEslByTag(teardown);
			await deleteUsersByTag(teardown, 'esl');
		}
		if (isAll) {
			await deleteEslByTag(teardown);
			await deleteUsersByTag(teardown);
		}
		if (isAll || isInternational) {
			await deleteOrphanedClasses(teardown);
		}
		if (isInternational) {
			await deleteBackupsByTag(teardown, 'international');
			await deleteUsersByTag(teardown, 'international');
		} else if (scope === 'students') {
			await deleteOrphanedClasses(teardown);
		}

		await syncBoardRollupsAfterTeardown(ctx, {
			deletedEvaluations: teardown.deletedEvaluations,
			deletedStudentIds: teardown.studentIds,
			touchedBoardInputs: Boolean(
				teardown.deleted.students ||
				teardown.deleted.evaluations ||
				teardown.deleted.point_categories ||
				teardown.deleted.house_events
			)
		});

		return { deleted: teardown.deleted };
	}
});

/**
 * ESL semester teardown: events → notes → meetings → classes → cohorts →
 * availability → semesters. Children first — every child points at a tagged
 * parent, but deleting the parent first would orphan them under another tag.
 *
 * Classes carry no tag, so a tagged cohort's classes are collected first and
 * any notes/meetings on them deleted with them; sibling classes from another
 * year in the same cohort are untouched (they belong to a different tag).
 */
async function deleteEslByTag(teardown: TeardownContext) {
	const { ctx, e2eTag } = teardown;

	const semesters = await ctx.db
		.query('esl_semesters')
		.withIndex('by_e2eTag', (q) => q.eq('e2eTag', e2eTag))
		.collect();

	const eventIds = new Set<Id<'esl_events'>>();
	for (const event of await ctx.db
		.query('esl_events')
		.withIndex('by_e2eTag', (q) => q.eq('e2eTag', e2eTag))
		.collect()) {
		eventIds.add(event._id);
	}
	for (const semester of semesters) {
		for (const event of await ctx.db
			.query('esl_events')
			.withIndex('by_semester', (q) => q.eq('semesterId', semester._id))
			.collect()) {
			eventIds.add(event._id);
		}
	}
	for (const id of eventIds) {
		await ctx.db.delete(id);
	}
	if (eventIds.size > 0) bump(teardown, 'esl_events', eventIds.size);

	const cohorts = await ctx.db
		.query('esl_cohorts')
		.withIndex('by_e2eTag', (q) => q.eq('e2eTag', e2eTag))
		.collect();

	const classes: Doc<'esl_classes'>[] = [];
	for (const cohort of cohorts) {
		const rows = await ctx.db
			.query('esl_classes')
			.withIndex('by_cohortId', (q) => q.eq('cohortId', cohort._id))
			.collect();
		classes.push(...rows);
	}

	// Rows under a tagged cohort/class are test data whether or not they carry
	// the tag themselves, so the cascade also reaches untagged dependents.
	const noteIds = new Set<Id<'teacher_notes'>>();
	for (const note of await ctx.db
		.query('teacher_notes')
		.withIndex('by_e2eTag', (q) => q.eq('e2eTag', e2eTag))
		.collect()) {
		noteIds.add(note._id);
	}
	const meetingIds = new Set<Id<'esl_class_meetings'>>();
	for (const meeting of await ctx.db
		.query('esl_class_meetings')
		.withIndex('by_e2eTag', (q) => q.eq('e2eTag', e2eTag))
		.collect()) {
		meetingIds.add(meeting._id);
	}
	const seatingChartIds = new Set<Id<'esl_seating_charts'>>();
	for (const chart of await ctx.db
		.query('esl_seating_charts')
		.withIndex('by_e2eTag', (q) => q.eq('e2eTag', e2eTag))
		.collect()) {
		seatingChartIds.add(chart._id);
	}
	const seatingRuleIds = new Set<Id<'esl_seating_rules'>>();
	for (const rule of await ctx.db
		.query('esl_seating_rules')
		.withIndex('by_e2eTag', (q) => q.eq('e2eTag', e2eTag))
		.collect()) {
		seatingRuleIds.add(rule._id);
	}
	const classroomSessionIds = new Set<Id<'esl_classroom_sessions'>>();
	for (const row of await ctx.db
		.query('esl_classroom_sessions')
		.withIndex('by_e2eTag', (q) => q.eq('e2eTag', e2eTag))
		.collect()) {
		classroomSessionIds.add(row._id);
	}
	const groupPresetIds = new Set<Id<'esl_group_presets'>>();
	for (const row of await ctx.db
		.query('esl_group_presets')
		.withIndex('by_e2eTag', (q) => q.eq('e2eTag', e2eTag))
		.collect()) {
		groupPresetIds.add(row._id);
	}
	const demeritIds = new Set<Id<'esl_demerits'>>();
	for (const row of await ctx.db
		.query('esl_demerits')
		.withIndex('by_e2eTag', (q) => q.eq('e2eTag', e2eTag))
		.collect()) {
		demeritIds.add(row._id);
	}
	const whiteSlipIds = new Set<Id<'esl_communication_slips'>>();
	for (const row of await ctx.db
		.query('esl_communication_slips')
		.withIndex('by_e2eTag', (q) => q.eq('e2eTag', e2eTag))
		.collect()) {
		whiteSlipIds.add(row._id);
	}
	const classroomSettingIds = new Set<Id<'esl_classroom_settings'>>();
	for (const row of await ctx.db
		.query('esl_classroom_settings')
		.withIndex('by_e2eTag', (q) => q.eq('e2eTag', e2eTag))
		.collect()) {
		classroomSettingIds.add(row._id);
	}
	const gradeIds = new Set<Id<'esl_grades'>>();
	for (const row of await ctx.db
		.query('esl_grades')
		.withIndex('by_e2eTag', (q) => q.eq('e2eTag', e2eTag))
		.collect()) {
		gradeIds.add(row._id);
	}
	const teacherPrefIds = new Set<Id<'esl_teacher_preferences'>>();
	for (const row of await ctx.db
		.query('esl_teacher_preferences')
		.withIndex('by_e2eTag', (q) => q.eq('e2eTag', e2eTag))
		.collect()) {
		teacherPrefIds.add(row._id);
	}
	for (const cls of classes) {
		for (const note of await ctx.db
			.query('teacher_notes')
			.withIndex('by_class_teacher_date', (q) => q.eq('classId', cls._id))
			.collect()) {
			noteIds.add(note._id);
		}
		for (const meeting of await ctx.db
			.query('esl_class_meetings')
			.withIndex('by_classId', (q) => q.eq('classId', cls._id))
			.collect()) {
			meetingIds.add(meeting._id);
		}
		for (const chart of await ctx.db
			.query('esl_seating_charts')
			.withIndex('by_classId', (q) => q.eq('classId', cls._id))
			.collect()) {
			seatingChartIds.add(chart._id);
		}
		for (const rule of await ctx.db
			.query('esl_seating_rules')
			.withIndex('by_classId', (q) => q.eq('classId', cls._id))
			.collect()) {
			seatingRuleIds.add(rule._id);
		}
		for (const row of await ctx.db
			.query('esl_classroom_sessions')
			.withIndex('by_class_date', (q) => q.eq('classId', cls._id))
			.collect()) {
			classroomSessionIds.add(row._id);
		}
		for (const row of await ctx.db
			.query('esl_group_presets')
			.withIndex('by_classId', (q) => q.eq('classId', cls._id))
			.collect()) {
			groupPresetIds.add(row._id);
		}
		for (const row of await ctx.db
			.query('esl_demerits')
			.withIndex('by_class_semester', (q) => q.eq('classId', cls._id))
			.collect()) {
			demeritIds.add(row._id);
		}
		for (const row of await ctx.db
			.query('esl_communication_slips')
			.withIndex('by_class_semester', (q) => q.eq('classId', cls._id))
			.collect()) {
			whiteSlipIds.add(row._id);
		}
		for (const row of await ctx.db
			.query('esl_classroom_settings')
			.withIndex('by_classId', (q) => q.eq('classId', cls._id))
			.collect()) {
			classroomSettingIds.add(row._id);
		}
		for (const row of await ctx.db
			.query('esl_grades')
			.withIndex('by_class_semester', (q) => q.eq('classId', cls._id))
			.collect()) {
			gradeIds.add(row._id);
		}
	}
	for (const id of classroomSessionIds) {
		await ctx.db.delete(id);
	}
	if (classroomSessionIds.size > 0) {
		bump(teardown, 'esl_classroom_sessions', classroomSessionIds.size);
	}
	for (const id of groupPresetIds) {
		await ctx.db.delete(id);
	}
	if (groupPresetIds.size > 0) {
		bump(teardown, 'esl_group_presets', groupPresetIds.size);
	}
	for (const id of demeritIds) {
		await ctx.db.delete(id);
	}
	if (demeritIds.size > 0) bump(teardown, 'esl_demerits', demeritIds.size);
	for (const id of whiteSlipIds) {
		await ctx.db.delete(id);
	}
	if (whiteSlipIds.size > 0) bump(teardown, 'esl_communication_slips', whiteSlipIds.size);
	for (const id of classroomSettingIds) {
		await ctx.db.delete(id);
	}
	if (classroomSettingIds.size > 0) {
		bump(teardown, 'esl_classroom_settings', classroomSettingIds.size);
	}
	for (const id of gradeIds) {
		await ctx.db.delete(id);
	}
	if (gradeIds.size > 0) bump(teardown, 'esl_grades', gradeIds.size);
	for (const id of teacherPrefIds) {
		await ctx.db.delete(id);
	}
	if (teacherPrefIds.size > 0) bump(teardown, 'esl_teacher_preferences', teacherPrefIds.size);
	for (const id of seatingChartIds) {
		await ctx.db.delete(id);
	}
	if (seatingChartIds.size > 0) bump(teardown, 'esl_seating_charts', seatingChartIds.size);
	for (const id of seatingRuleIds) {
		await ctx.db.delete(id);
	}
	if (seatingRuleIds.size > 0) bump(teardown, 'esl_seating_rules', seatingRuleIds.size);
	for (const id of noteIds) {
		await ctx.db.delete(id);
	}
	if (noteIds.size > 0) bump(teardown, 'teacher_notes', noteIds.size);
	for (const id of meetingIds) {
		await ctx.db.delete(id);
	}
	if (meetingIds.size > 0) bump(teardown, 'esl_class_meetings', meetingIds.size);

	for (const cls of classes) {
		await ctx.db.delete(cls._id);
	}
	if (classes.length > 0) bump(teardown, 'esl_classes', classes.length);

	const studentIds = new Set<Id<'esl_students'>>();
	for (const student of await ctx.db
		.query('esl_students')
		.withIndex('by_e2eTag', (q) => q.eq('e2eTag', e2eTag))
		.collect()) {
		studentIds.add(student._id);
	}
	for (const cohort of cohorts) {
		for (const student of await ctx.db
			.query('esl_students')
			.withIndex('by_cohortId', (q) => q.eq('cohortId', cohort._id))
			.collect()) {
			studentIds.add(student._id);
		}
	}
	for (const id of studentIds) {
		await ctx.db.delete(id);
	}
	if (studentIds.size > 0) bump(teardown, 'esl_students', studentIds.size);

	const availability = await ctx.db
		.query('esl_teacher_availability')
		.withIndex('by_e2eTag', (q) => q.eq('e2eTag', e2eTag))
		.collect();
	for (const row of availability) {
		await ctx.db.delete(row._id);
	}
	if (availability.length > 0) bump(teardown, 'esl_teacher_availability', availability.length);

	for (const cohort of cohorts) {
		await ctx.db.delete(cohort._id);
	}
	if (cohorts.length > 0) bump(teardown, 'esl_cohorts', cohorts.length);

	for (const semester of semesters) {
		await ctx.db.delete(semester._id);
	}
	if (semesters.length > 0) bump(teardown, 'esl_semesters', semesters.length);

	await deleteGamesByTag(teardown);
}

async function sweepUnreferencedGameMedia(
	ctx: MutationCtx,
	candidateStorageIds: ReadonlySet<Id<'_storage'>>
) {
	for (const storageId of candidateStorageIds) {
		const remaining = await ctx.db
			.query('game_media_refs')
			.withIndex('by_storageId', (q) => q.eq('storageId', storageId))
			.first();
		if (!remaining) {
			await ctx.storage.delete(storageId);
		}
	}
}

/**
 * Deletes tagged Review Games records (questions, sets, and media refs) and
 * sweeps any `_storage` blobs left with zero remaining references.
 */
async function deleteGamesByTag(teardown: TeardownContext) {
	const { ctx, e2eTag } = teardown;
	const candidateStorageIds = new Set<Id<'_storage'>>();

	const sets = await ctx.db
		.query('game_sets')
		.withIndex('by_e2eTag', (q) => q.eq('e2eTag', e2eTag))
		.collect();

	const sessions = await ctx.db
		.query('game_sessions')
		.withIndex('by_e2eTag', (q) => q.eq('e2eTag', e2eTag))
		.collect();
	const presets = await ctx.db
		.query('game_presets')
		.withIndex('by_e2eTag', (q) => q.eq('e2eTag', e2eTag))
		.collect();

	const questionIds = new Set<Id<'game_questions'>>();
	for (const q of await ctx.db
		.query('game_questions')
		.withIndex('by_e2eTag', (q) => q.eq('e2eTag', e2eTag))
		.collect()) {
		questionIds.add(q._id);
	}
	for (const set of sets) {
		for (const q of await ctx.db
			.query('game_questions')
			.withIndex('by_setId_order', (q) => q.eq('setId', set._id))
			.collect()) {
			questionIds.add(q._id);
		}
	}

	const refIds = new Set<Id<'game_media_refs'>>();
	for (const ref of await ctx.db
		.query('game_media_refs')
		.withIndex('by_e2eTag', (q) => q.eq('e2eTag', e2eTag))
		.collect()) {
		refIds.add(ref._id);
		candidateStorageIds.add(ref.storageId);
	}
	for (const questionId of questionIds) {
		for (const ref of await ctx.db
			.query('game_media_refs')
			.withIndex('by_ref', (q) => q.eq('refKind', 'question').eq('refId', questionId))
			.collect()) {
			refIds.add(ref._id);
			candidateStorageIds.add(ref.storageId);
		}
	}

	for (const session of sessions) {
		for (const ref of await ctx.db
			.query('game_media_refs')
			.withIndex('by_ref', (q) => q.eq('refKind', 'session').eq('refId', session._id))
			.collect()) {
			refIds.add(ref._id);
			candidateStorageIds.add(ref.storageId);
		}
	}

	for (const id of refIds) await ctx.db.delete(id);
	if (refIds.size > 0) bump(teardown, 'game_media_refs', refIds.size);

	for (const session of sessions) await ctx.db.delete(session._id);
	if (sessions.length > 0) bump(teardown, 'game_sessions', sessions.length);

	for (const preset of presets) await ctx.db.delete(preset._id);
	if (presets.length > 0) bump(teardown, 'game_presets', presets.length);

	for (const id of questionIds) await ctx.db.delete(id);
	if (questionIds.size > 0) bump(teardown, 'game_questions', questionIds.size);

	for (const set of sets) await ctx.db.delete(set._id);
	if (sets.length > 0) bump(teardown, 'game_sets', sets.length);

	await sweepUnreferencedGameMedia(ctx, candidateStorageIds);
}

/**
 * Delete every tagged row in the ESL semester graph, whatever tag it carries.
 * The per-tag order above (children before parents, untagged cohort classes
 * collected through their tagged cohort) applies unchanged — only the tag
 * filter widens from one value to "any".
 */
async function deleteEslSweep(teardown: TeardownContext) {
	const { ctx } = teardown;

	const semesters = await ctx.db
		.query('esl_semesters')
		.filter((q) => q.neq(q.field('e2eTag'), undefined))
		.collect();

	const eventIds = new Set<Id<'esl_events'>>();
	for (const event of await ctx.db
		.query('esl_events')
		.filter((q) => q.neq(q.field('e2eTag'), undefined))
		.collect()) {
		eventIds.add(event._id);
	}
	for (const semester of semesters) {
		for (const event of await ctx.db
			.query('esl_events')
			.withIndex('by_semester', (q) => q.eq('semesterId', semester._id))
			.collect()) {
			eventIds.add(event._id);
		}
	}
	for (const id of eventIds) {
		await ctx.db.delete(id);
	}
	if (eventIds.size > 0) bump(teardown, 'esl_events', eventIds.size);

	const cohorts = await ctx.db
		.query('esl_cohorts')
		.filter((q) => q.neq(q.field('e2eTag'), undefined))
		.collect();

	const classes: Doc<'esl_classes'>[] = [];
	for (const cohort of cohorts) {
		const rows = await ctx.db
			.query('esl_classes')
			.withIndex('by_cohortId', (q) => q.eq('cohortId', cohort._id))
			.collect();
		classes.push(...rows);
	}

	const noteIds = new Set<Id<'teacher_notes'>>();
	for (const note of await ctx.db
		.query('teacher_notes')
		.filter((q) => q.neq(q.field('e2eTag'), undefined))
		.collect()) {
		noteIds.add(note._id);
	}
	const meetingIds = new Set<Id<'esl_class_meetings'>>();
	for (const meeting of await ctx.db
		.query('esl_class_meetings')
		.filter((q) => q.neq(q.field('e2eTag'), undefined))
		.collect()) {
		meetingIds.add(meeting._id);
	}
	const seatingChartIds = new Set<Id<'esl_seating_charts'>>();
	for (const chart of await ctx.db
		.query('esl_seating_charts')
		.filter((q) => q.neq(q.field('e2eTag'), undefined))
		.collect()) {
		seatingChartIds.add(chart._id);
	}
	const seatingRuleIds = new Set<Id<'esl_seating_rules'>>();
	for (const rule of await ctx.db
		.query('esl_seating_rules')
		.filter((q) => q.neq(q.field('e2eTag'), undefined))
		.collect()) {
		seatingRuleIds.add(rule._id);
	}
	const classroomSessionIds = new Set<Id<'esl_classroom_sessions'>>();
	for (const row of await ctx.db
		.query('esl_classroom_sessions')
		.filter((q) => q.neq(q.field('e2eTag'), undefined))
		.collect()) {
		classroomSessionIds.add(row._id);
	}
	const groupPresetIds = new Set<Id<'esl_group_presets'>>();
	for (const row of await ctx.db
		.query('esl_group_presets')
		.filter((q) => q.neq(q.field('e2eTag'), undefined))
		.collect()) {
		groupPresetIds.add(row._id);
	}
	const demeritIds = new Set<Id<'esl_demerits'>>();
	for (const row of await ctx.db
		.query('esl_demerits')
		.filter((q) => q.neq(q.field('e2eTag'), undefined))
		.collect()) {
		demeritIds.add(row._id);
	}
	const whiteSlipIds = new Set<Id<'esl_communication_slips'>>();
	for (const row of await ctx.db
		.query('esl_communication_slips')
		.filter((q) => q.neq(q.field('e2eTag'), undefined))
		.collect()) {
		whiteSlipIds.add(row._id);
	}
	const classroomSettingIds = new Set<Id<'esl_classroom_settings'>>();
	for (const row of await ctx.db
		.query('esl_classroom_settings')
		.filter((q) => q.neq(q.field('e2eTag'), undefined))
		.collect()) {
		classroomSettingIds.add(row._id);
	}
	const gradeIds = new Set<Id<'esl_grades'>>();
	for (const row of await ctx.db
		.query('esl_grades')
		.filter((q) => q.neq(q.field('e2eTag'), undefined))
		.collect()) {
		gradeIds.add(row._id);
	}
	const teacherPrefIds = new Set<Id<'esl_teacher_preferences'>>();
	for (const row of await ctx.db
		.query('esl_teacher_preferences')
		.filter((q) => q.neq(q.field('e2eTag'), undefined))
		.collect()) {
		teacherPrefIds.add(row._id);
	}
	for (const cls of classes) {
		for (const note of await ctx.db
			.query('teacher_notes')
			.withIndex('by_class_teacher_date', (q) => q.eq('classId', cls._id))
			.collect()) {
			noteIds.add(note._id);
		}
		for (const meeting of await ctx.db
			.query('esl_class_meetings')
			.withIndex('by_classId', (q) => q.eq('classId', cls._id))
			.collect()) {
			meetingIds.add(meeting._id);
		}
		for (const chart of await ctx.db
			.query('esl_seating_charts')
			.withIndex('by_classId', (q) => q.eq('classId', cls._id))
			.collect()) {
			seatingChartIds.add(chart._id);
		}
		for (const rule of await ctx.db
			.query('esl_seating_rules')
			.withIndex('by_classId', (q) => q.eq('classId', cls._id))
			.collect()) {
			seatingRuleIds.add(rule._id);
		}
		for (const row of await ctx.db
			.query('esl_classroom_sessions')
			.withIndex('by_class_date', (q) => q.eq('classId', cls._id))
			.collect()) {
			classroomSessionIds.add(row._id);
		}
		for (const row of await ctx.db
			.query('esl_group_presets')
			.withIndex('by_classId', (q) => q.eq('classId', cls._id))
			.collect()) {
			groupPresetIds.add(row._id);
		}
		for (const row of await ctx.db
			.query('esl_demerits')
			.withIndex('by_class_semester', (q) => q.eq('classId', cls._id))
			.collect()) {
			demeritIds.add(row._id);
		}
		for (const row of await ctx.db
			.query('esl_communication_slips')
			.withIndex('by_class_semester', (q) => q.eq('classId', cls._id))
			.collect()) {
			whiteSlipIds.add(row._id);
		}
		for (const row of await ctx.db
			.query('esl_classroom_settings')
			.withIndex('by_classId', (q) => q.eq('classId', cls._id))
			.collect()) {
			classroomSettingIds.add(row._id);
		}
		for (const row of await ctx.db
			.query('esl_grades')
			.withIndex('by_class_semester', (q) => q.eq('classId', cls._id))
			.collect()) {
			gradeIds.add(row._id);
		}
	}
	for (const id of classroomSessionIds) {
		await ctx.db.delete(id);
	}
	if (classroomSessionIds.size > 0) {
		bump(teardown, 'esl_classroom_sessions', classroomSessionIds.size);
	}
	for (const id of groupPresetIds) {
		await ctx.db.delete(id);
	}
	if (groupPresetIds.size > 0) {
		bump(teardown, 'esl_group_presets', groupPresetIds.size);
	}
	for (const id of demeritIds) {
		await ctx.db.delete(id);
	}
	if (demeritIds.size > 0) bump(teardown, 'esl_demerits', demeritIds.size);
	for (const id of whiteSlipIds) {
		await ctx.db.delete(id);
	}
	if (whiteSlipIds.size > 0) bump(teardown, 'esl_communication_slips', whiteSlipIds.size);
	for (const id of classroomSettingIds) {
		await ctx.db.delete(id);
	}
	if (classroomSettingIds.size > 0) {
		bump(teardown, 'esl_classroom_settings', classroomSettingIds.size);
	}
	for (const id of gradeIds) {
		await ctx.db.delete(id);
	}
	if (gradeIds.size > 0) bump(teardown, 'esl_grades', gradeIds.size);
	for (const id of teacherPrefIds) {
		await ctx.db.delete(id);
	}
	if (teacherPrefIds.size > 0) bump(teardown, 'esl_teacher_preferences', teacherPrefIds.size);
	for (const id of seatingChartIds) {
		await ctx.db.delete(id);
	}
	if (seatingChartIds.size > 0) bump(teardown, 'esl_seating_charts', seatingChartIds.size);
	for (const id of seatingRuleIds) {
		await ctx.db.delete(id);
	}
	if (seatingRuleIds.size > 0) bump(teardown, 'esl_seating_rules', seatingRuleIds.size);
	for (const id of noteIds) {
		await ctx.db.delete(id);
	}
	if (noteIds.size > 0) bump(teardown, 'teacher_notes', noteIds.size);
	for (const id of meetingIds) {
		await ctx.db.delete(id);
	}
	if (meetingIds.size > 0) bump(teardown, 'esl_class_meetings', meetingIds.size);

	for (const cls of classes) {
		await ctx.db.delete(cls._id);
	}
	if (classes.length > 0) bump(teardown, 'esl_classes', classes.length);

	const studentIds = new Set<Id<'esl_students'>>();
	for (const student of await ctx.db
		.query('esl_students')
		.filter((q) => q.neq(q.field('e2eTag'), undefined))
		.collect()) {
		studentIds.add(student._id);
	}
	for (const cohort of cohorts) {
		for (const student of await ctx.db
			.query('esl_students')
			.withIndex('by_cohortId', (q) => q.eq('cohortId', cohort._id))
			.collect()) {
			studentIds.add(student._id);
		}
	}
	for (const id of studentIds) {
		await ctx.db.delete(id);
	}
	if (studentIds.size > 0) bump(teardown, 'esl_students', studentIds.size);

	const availability = await ctx.db
		.query('esl_teacher_availability')
		.filter((q) => q.neq(q.field('e2eTag'), undefined))
		.collect();
	for (const row of availability) {
		await ctx.db.delete(row._id);
	}
	if (availability.length > 0) bump(teardown, 'esl_teacher_availability', availability.length);

	for (const cohort of cohorts) {
		await ctx.db.delete(cohort._id);
	}
	if (cohorts.length > 0) bump(teardown, 'esl_cohorts', cohorts.length);

	for (const semester of semesters) {
		await ctx.db.delete(semester._id);
	}
	if (semesters.length > 0) bump(teardown, 'esl_semesters', semesters.length);

	await deleteGamesSweep(teardown);
}

async function deleteGamesSweep(teardown: TeardownContext) {
	const { ctx } = teardown;
	const candidateStorageIds = new Set<Id<'_storage'>>();

	const refs = await ctx.db
		.query('game_media_refs')
		.filter((q) => q.neq(q.field('e2eTag'), undefined))
		.collect();
	for (const ref of refs) {
		candidateStorageIds.add(ref.storageId);
		await ctx.db.delete(ref._id);
	}
	if (refs.length > 0) bump(teardown, 'game_media_refs', refs.length);

	const questions = await ctx.db
		.query('game_questions')
		.filter((q) => q.neq(q.field('e2eTag'), undefined))
		.collect();
	for (const q of questions) {
		if (q.imageStorageId) candidateStorageIds.add(q.imageStorageId);
		await ctx.db.delete(q._id);
	}
	if (questions.length > 0) bump(teardown, 'game_questions', questions.length);

	const sessions = await ctx.db
		.query('game_sessions')
		.filter((q) => q.neq(q.field('e2eTag'), undefined))
		.collect();
	for (const session of sessions) {
		await ctx.db.delete(session._id);
	}
	if (sessions.length > 0) bump(teardown, 'game_sessions', sessions.length);

	const presets = await ctx.db
		.query('game_presets')
		.filter((q) => q.neq(q.field('e2eTag'), undefined))
		.collect();
	for (const preset of presets) {
		await ctx.db.delete(preset._id);
	}
	if (presets.length > 0) bump(teardown, 'game_presets', presets.length);

	const sets = await ctx.db
		.query('game_sets')
		.filter((q) => q.neq(q.field('e2eTag'), undefined))
		.collect();
	for (const set of sets) {
		await ctx.db.delete(set._id);
	}
	if (sets.length > 0) bump(teardown, 'game_sets', sets.length);

	await sweepUnreferencedGameMedia(ctx, candidateStorageIds);
}

/**
 * Sweep removing any row carrying any `e2eTag` in the ESL semester graph,
 * mirroring the per-tag order above. Backs the post-run cleanup job alongside
 * the legacy tables.
 */
export const teardownAllTagged = mutation({
	args: {},
	handler: async (ctx) => {
		await requireAdminForSensitiveOperation(ctx);
		const teardown: TeardownContext = {
			ctx,
			deleted: {},
			studentIds: [],
			evaluationIds: [],
			deletedEvaluations: [],
			studentClassIds: [],
			limitClassesToStudentIds: false
		};

		const students = await ctx.db
			.query('students')
			.filter((q) => q.neq(q.field('e2eTag'), undefined))
			.collect();
		const taggedStudentIds = students.map((student) => student._id);
		await deleteRollupsForStudents(ctx.db, taggedStudentIds);
		await Promise.all(taggedStudentIds.map((id) => ctx.db.delete(id)));
		teardown.studentIds.push(...taggedStudentIds);
		if (students.length > 0) bump(teardown, 'students', students.length);

		const evaluationIds = new Set<Id<'evaluations'>>();
		const evalRecords = new Map<Id<'evaluations'>, TeardownEvaluationRecord>();
		const evaluations = await ctx.db
			.query('evaluations')
			.filter((q) => q.neq(q.field('e2eTag'), undefined))
			.collect();
		for (const evaluation of evaluations) {
			evaluationIds.add(evaluation._id);
			evalRecords.set(evaluation._id, {
				studentId: evaluation.studentId,
				categoryId: evaluation.categoryId,
				value: evaluation.value
			});
		}
		for (const studentId of teardown.studentIds) {
			const dependents = await ctx.db
				.query('evaluations')
				.withIndex('by_studentId', (q) => q.eq('studentId', studentId))
				.collect();
			for (const evaluation of dependents) {
				evaluationIds.add(evaluation._id);
				evalRecords.set(evaluation._id, {
					studentId: evaluation.studentId,
					categoryId: evaluation.categoryId,
					value: evaluation.value
				});
			}
		}
		for (const id of evaluationIds) {
			await ctx.db.delete(id);
		}
		teardown.evaluationIds.push(...evaluationIds);
		teardown.deletedEvaluations.push(...evalRecords.values());
		if (evaluationIds.size > 0) bump(teardown, 'evaluations', evaluationIds.size);

		const auditIds = new Set<Id<'audit_logs'>>();
		const audits = await ctx.db
			.query('audit_logs')
			.filter((q) => q.neq(q.field('e2eTag'), undefined))
			.collect();
		for (const log of audits) auditIds.add(log._id);
		for (const evaluationId of evaluationIds) {
			const logs = await ctx.db
				.query('audit_logs')
				.withIndex('by_target', (q) =>
					q.eq('targetTable', 'evaluations').eq('targetId', evaluationId)
				)
				.collect();
			for (const log of logs) auditIds.add(log._id);
		}
		for (const studentId of teardown.studentIds) {
			const logs = await ctx.db
				.query('audit_logs')
				.withIndex('by_target', (q) => q.eq('targetTable', 'students').eq('targetId', studentId))
				.collect();
			for (const log of logs) auditIds.add(log._id);
		}
		for (const id of auditIds) {
			await ctx.db.delete(id);
		}
		if (auditIds.size > 0) bump(teardown, 'audit_logs', auditIds.size);

		const categories = await ctx.db
			.query('point_categories')
			.filter((q) => q.neq(q.field('e2eTag'), undefined))
			.collect();
		for (const category of categories) {
			await ctx.db.delete(category._id);
		}
		if (categories.length > 0) bump(teardown, 'point_categories', categories.length);

		const events = await ctx.db
			.query('house_events')
			.filter((q) => q.neq(q.field('e2eTag'), undefined))
			.collect();
		for (const event of events) {
			await ctx.db.delete(event._id);
		}
		if (events.length > 0) bump(teardown, 'house_events', events.length);

		const backups = await ctx.db
			.query('backups')
			.filter((q) => q.neq(q.field('e2eTag'), undefined))
			.collect();
		for (const backup of backups) {
			const chunks = await ctx.db
				.query('backup_chunks')
				.withIndex('by_backupId', (q) => q.eq('backupId', backup._id))
				.collect();
			for (const chunk of chunks) await ctx.db.delete(chunk._id);
			await ctx.db.delete(backup._id);
		}
		if (backups.length > 0) bump(teardown, 'backups', backups.length);

		const users = await ctx.db.query('users').collect();
		let userCount = 0;
		for (const user of users) {
			if (user.e2eTag) {
				await ctx.db.delete(user._id);
				userCount++;
			}
		}
		if (userCount > 0) bump(teardown, 'users', userCount);

		await deleteEslSweep(teardown);
		await deleteOrphanedClasses(teardown);

		await syncBoardRollupsAfterTeardown(ctx, {
			deletedEvaluations: teardown.deletedEvaluations,
			deletedStudentIds: teardown.studentIds,
			touchedBoardInputs: Boolean(
				teardown.deleted.students ||
				teardown.deleted.evaluations ||
				teardown.deleted.point_categories ||
				teardown.deleted.house_events
			)
		});

		return { deleted: teardown.deleted };
	}
});

/**
 * Delete test users in both Better Auth (sessions/accounts first) and Convex,
 * always preserving the protected infrastructure users.
 */
export const teardownTestUsers = mutation({
	args: {},
	handler: async (ctx) => {
		await requireAdminForSensitiveOperation(ctx);
		const adapter = await authComponent.adapter(ctx)({
			user: { fields: undefined }
		});

		const baUsers = (await adapter.findMany({ model: 'user', where: [] })) as Array<{
			id: string;
			email?: string;
		}>;
		const baByAuthId = new Map(baUsers.map((user) => [user.id, user]));
		const deletedBaIds = new Set<string>();
		for (const user of baUsers) {
			if (isTestEmail(user.email) && !PROTECTED_EMAILS.has(user.email || '')) {
				await adapter.deleteMany({
					model: 'session',
					where: [{ field: 'userId', value: user.id }]
				});
				await adapter.deleteMany({
					model: 'account',
					where: [{ field: 'userId', value: user.id }]
				});
				await adapter.deleteMany({ model: 'user', where: [{ field: 'id', value: user.id }] });
				deletedBaIds.add(user.id);
			}
		}

		const convexUsers = await ctx.db.query('users').collect();
		let deletedCount = 0;
		for (const user of convexUsers) {
			const authId = user.authId;
			let hasTestEmail = false;
			if (authId) {
				if (deletedBaIds.has(authId)) {
					hasTestEmail = true;
				} else {
					const baUser = baByAuthId.get(authId);
					if (baUser) {
						if (PROTECTED_EMAILS.has(baUser.email || '')) continue;
						hasTestEmail = isTestEmail(baUser.email);
						if (!hasTestEmail) continue;
					}
				}
			}
			const matchesPrefix = Boolean(
				authId && TEST_AUTH_ID_PREFIXES.some((prefix) => authId.startsWith(prefix))
			);
			const isKnownTestId = Boolean(authId && TEST_AUTH_IDS.has(authId));
			const isOrphaned = !authId || !baByAuthId.has(authId);
			// A user holding both departments is shared across the two test
			// suites; a sweep for one department's leftovers must not take it.
			const roles = resolveDepartmentRoles(user);
			const isShared = roles.international !== undefined && roles.esl !== undefined;
			if (!isShared && (matchesPrefix || isKnownTestId || isOrphaned || hasTestEmail)) {
				await ctx.db.delete(user._id);
				deletedCount++;
			}
		}

		return { deleted: { users: deletedCount } };
	}
});

/**
 * Delete backups created at or after `since`. Only affects test-created
 * backups — production backups outside the test window are untouched.
 */
export const teardownBackupsByTimestamp = mutation({
	args: {
		since: v.number()
	},
	handler: async (ctx, args) => {
		await requireAdminForSensitiveOperation(ctx);
		const backups = await ctx.db
			.query('backups')
			.withIndex('by_createdAt')
			.filter((q) => q.gte(q.field('createdAt'), args.since))
			.collect();
		for (const backup of backups) {
			const chunks = await ctx.db
				.query('backup_chunks')
				.withIndex('by_backupId', (q) => q.eq('backupId', backup._id))
				.collect();
			for (const chunk of chunks) await ctx.db.delete(chunk._id);
			await ctx.db.delete(backup._id);
		}
		return { deleted: { backups: backups.length } };
	}
});

/**
 * Remove every house event (UI-created events carry no e2eTag, so tag-based
 * teardown cannot reach them).
 */
export const teardownAllHouseEvents = mutation({
	args: {},
	handler: async (ctx) => {
		await requireAdminForSensitiveOperation(ctx);
		const events = await ctx.db.query('house_events').collect();
		for (const event of events) {
			await ctx.db.delete(event._id);
		}
		if (events.length > 0) {
			await syncBoardRollupsAfterTeardown(ctx, {
				deletedEvaluations: [],
				deletedStudentIds: [],
				touchedBoardInputs: true
			});
		}
		return { deleted: { house_events: events.length } };
	}
});

/**
 * How many `backups` rows carry `e2eTag`. `verifyCleanTeardown` already reports
 * this as one number among several, but a backup spec needs to assert the
 * positive direction too — that a row the UI created was *tagged* in the first
 * place, not merely that nothing tagged is left behind.
 */
export const countBackupsByTag = query({
	args: {
		e2eTag: v.string()
	},
	handler: async (ctx, args) => {
		await requireAdminForSensitiveOperation(ctx);
		const tagged = await ctx.db
			.query('backups')
			.withIndex('by_e2eTag', (q) => q.eq('e2eTag', args.e2eTag))
			.collect();
		return tagged.length;
	}
});

/**
 * Report how many rows still carry `e2eTag` per table. Returns empty once a
 * full teardown has completed.
 */
export const verifyCleanTeardown = query({
	args: {
		e2eTag: v.string()
	},
	handler: async (ctx, args) => {
		await requireAdminForSensitiveOperation(ctx);
		const remaining: Record<string, number> = {};
		const tables = [
			'students',
			'evaluations',
			'audit_logs',
			'point_categories',
			'house_events',
			'backups',
			'users',
			'esl_semesters',
			'esl_events',
			'esl_cohorts',
			'teacher_notes',
			'esl_class_meetings',
			'esl_students',
			'esl_teacher_availability',
			'esl_classroom_sessions',
			'esl_group_presets',
			'esl_demerits',
			'esl_communication_slips',
			'esl_classroom_settings',
			'esl_grades',
			'esl_teacher_preferences',
			'game_sets',
			'game_questions',
			'game_media_refs',
			'game_presets',
			'game_sessions'
		] as const;
		for (const table of tables) {
			const docs = await ctx.db.query(table).collect();
			const count = docs.filter(
				(doc) => (doc as { e2eTag?: string }).e2eTag === args.e2eTag
			).length;
			if (count > 0) remaining[table] = count;
		}
		// Classes carry no tag of their own: a surviving tagged cohort with
		// classes still attached means the ESL teardown left work behind.
		const taggedCohorts = await ctx.db
			.query('esl_cohorts')
			.withIndex('by_e2eTag', (q) => q.eq('e2eTag', args.e2eTag))
			.collect();
		let orphanedClasses = 0;
		for (const cohort of taggedCohorts) {
			const rows = await ctx.db
				.query('esl_classes')
				.withIndex('by_cohortId', (q) => q.eq('cohortId', cohort._id))
				.collect();
			orphanedClasses += rows.length;
		}
		if (orphanedClasses > 0) remaining['esl_classes'] = orphanedClasses;
		return { e2eTag: args.e2eTag, remaining };
	}
});
