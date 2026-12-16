import {
	query,
	mutation,
	internalMutation,
	type MutationCtx,
	type QueryCtx
} from './_generated/server';
import { v } from 'convex/values';
import {
	authComponent,
	requireAdminForSensitiveOperation,
	requireDepartmentAdminForSensitiveOperation,
	requireSuperForSensitiveOperation,
	requireUserProfileForSensitiveOperation
} from './auth';
import {
	canAdministerDepartment,
	canDownloadBackup,
	canRenameBackup,
	canDeleteBackup,
	type Department
} from './shared/authorization';
import {
	buildSnapshot,
	createStoredBackup,
	filterUsersByDepartment,
	parseBackupSnapshot,
	pruneOldBackups,
	resolveBackupDepartment
} from './shared/backup_snapshot';
import { BACKUP_DEPARTMENTS, departmentValidator, normalizeDepartment } from './shared/departments';
import {
	applyEslRestore,
	applyRestore,
	assertEslRestorePayload,
	assertHwisRestorePayload,
	clearEslEntityTables,
	type EslRestorePayload,
	type RestorePayload
} from './shared/restore_plan';
import { runYearEndMigration } from './shared/migration_plan';
import {
	beginChunkedReconcile,
	resetRollupsToEmptyInDb,
	scheduleImmediateRefreshIfReady
} from './board_rollups';

type BetterAuthUserLookup = {
	_id?: string;
	id?: string;
	email?: string | null;
};

async function loadUserEmailsByAuthId(
	ctx: QueryCtx | MutationCtx,
	department: Department
): Promise<Map<string, string>> {
	const emailByAuthId = new Map<string, string>();
	const users = filterUsersByDepartment(await ctx.db.query('users').collect(), department);
	const authIds = Array.from(
		new Set(
			users.map((user) => user.authId?.trim()).filter((authId): authId is string => Boolean(authId))
		)
	);
	await Promise.all(
		authIds.map(async (authId) => {
			try {
				const baUser = await authComponent.getAnyUserById(ctx, authId);
				const email = baUser?.email?.trim().toLowerCase();
				if (email) {
					emailByAuthId.set(authId, email);
				}
			} catch {
				// Degrade gracefully when the Better Auth component is absent (e.g. unit tests).
			}
		})
	);
	return emailByAuthId;
}

function createEmailAuthIdResolver(ctx: MutationCtx): (email: string) => Promise<string | null> {
	const cache = new Map<string, string | null>();
	return async (email: string): Promise<string | null> => {
		const normalized = email.trim().toLowerCase();
		if (!normalized) return null;
		if (cache.has(normalized)) return cache.get(normalized) ?? null;

		let resolved: string | null = null;
		try {
			const adapter = await authComponent.adapter(ctx)({
				user: { fields: undefined }
			});
			const match = (await adapter.findOne({
				model: 'user',
				where: [{ field: 'email', value: normalized }]
			})) as BetterAuthUserLookup | null;
			resolved = match?._id ?? match?.id ?? null;
		} catch {
			resolved = null;
		}
		cache.set(normalized, resolved);
		return resolved;
	};
}

export const exportData = query({
	args: {
		department: v.optional(departmentValidator)
	},
	handler: async (ctx, args) => {
		const department = normalizeDepartment(args.department);
		await requireDepartmentAdminForSensitiveOperation(ctx, department);
		const emailByAuthId = await loadUserEmailsByAuthId(ctx, department);
		return await buildSnapshot(ctx, department, { emailByAuthId });
	}
});

export const exportDataForCron = query({
	args: {
		cronSecret: v.string(),
		department: v.optional(departmentValidator)
	},
	handler: async (ctx, args) => {
		const expectedSecret = process.env.CRON_SECRET;
		if (!expectedSecret || args.cronSecret !== expectedSecret) {
			throw new Error('Unauthorized');
		}
		const department = args.department ?? 'international';
		const emailByAuthId = await loadUserEmailsByAuthId(ctx, department);
		return await buildSnapshot(ctx, department, { emailByAuthId });
	}
});

export const createBackup = mutation({
	args: {
		name: v.optional(v.string()),
		e2eTag: v.optional(v.string()),
		department: v.optional(departmentValidator)
	},
	handler: async (ctx, args) => {
		const department = normalizeDepartment(args.department);
		const user = await requireDepartmentAdminForSensitiveOperation(ctx, department);
		const emailByAuthId = await loadUserEmailsByAuthId(ctx, department);
		const { backupId, snapshot } = await createStoredBackup(ctx, {
			name: args.name,
			creatorId: user._id,
			creatorName: user.name ?? (user.role === 'super' ? 'Super Admin' : 'Admin'),
			creatorRole: user.role,
			source: 'manual',
			e2eTag: args.e2eTag,
			department,
			emailByAuthId
		});

		const message =
			department === 'esl'
				? `Created backup with ${snapshot.eslStudents.length} students, ${snapshot.eslCohorts.length} cohorts, ${snapshot.eslClasses.length} classes`
				: `Created backup with ${snapshot.students.length} students, ${snapshot.evaluations.length} evaluations, ${snapshot.classes.length} classes`;

		return {
			backupId,
			message
		};
	}
});

export const restoreFromBackup = mutation({
	args: {
		backupId: v.id('backups')
	},
	handler: async (ctx, args) => {
		const backup = await ctx.db.get(args.backupId);
		if (!backup) throw new Error('Backup not found');

		// Legacy rows carry no `department`; they are International backups.
		const department = resolveBackupDepartment(backup);
		await requireDepartmentAdminForSensitiveOperation(ctx, department);

		const chunks = await ctx.db
			.query('backup_chunks')
			.withIndex('by_backupId_chunkIndex', (q) => q.eq('backupId', args.backupId))
			.collect();
		const raw =
			backup.data ?? parseBackupSnapshot(chunks.sort((a, b) => a.chunkIndex - b.chunkIndex));
		const resolveAuthIdByEmail = createEmailAuthIdResolver(ctx);

		if (department === 'esl') {
			const data = raw as EslRestorePayload;
			assertEslRestorePayload(data);
			const { skippedReferences } = await applyEslRestore(ctx, data, { resolveAuthIdByEmail });
			return {
				message: `Restored ESL data: ${data.eslCohorts.length} cohorts, ${data.eslClasses.length} classes, ${data.eslStudents.length} students, ${data.teacherNotes.length} notes (${skippedReferences.length} skipped)`,
				skippedReferences: skippedReferences.length > 0 ? skippedReferences : undefined
			};
		}

		const data = raw as RestorePayload;
		assertHwisRestorePayload(data);
		const { skippedEvaluations } = await applyRestore(ctx, data, { resolveAuthIdByEmail });
		await beginChunkedReconcile(ctx, { resetRetries: true });

		return {
			message: `Restored data: ${data.students.length} students, ${data.evaluations.length - skippedEvaluations.length} evaluations (${skippedEvaluations.length} skipped), ${data.users.length} users, ${data.categories.length} categories, ${data.classes.length} classes`,
			skippedEvaluations: skippedEvaluations.length > 0 ? skippedEvaluations : undefined
		};
	}
});

export const createDailyBackup = internalMutation({
	args: {
		department: v.optional(departmentValidator)
	},
	handler: async (ctx, args) => {
		const department = args.department ?? 'international';
		const emailByAuthId = await loadUserEmailsByAuthId(ctx, department);
		return await createStoredBackup(ctx, {
			source: 'system_cron',
			department,
			emailByAuthId
		});
	}
});

export const restoreFromBackupPayload = mutation({
	args: {
		backupData: v.any(),
		department: v.optional(departmentValidator),
		e2eTag: v.optional(v.string())
	},
	handler: async (ctx, args) => {
		const payloadDepartment = (args.backupData as { department?: 'international' | 'esl' } | null)
			?.department;
		// Default to the payload's own department when the caller omits it, so a
		// legacy International payload restores as International and an ESL
		// snapshot cannot be applied through the International path by accident.
		const department = normalizeDepartment(args.department ?? payloadDepartment);
		await requireDepartmentAdminForSensitiveOperation(ctx, department);
		if (
			args.department !== undefined &&
			payloadDepartment !== undefined &&
			normalizeDepartment(args.department) !== normalizeDepartment(payloadDepartment)
		) {
			throw new Error(
				`Cannot restore a ${payloadDepartment} backup into the ${department} department`
			);
		}
		// Validate the payload before the safety snapshot is written, so an
		// incompatible upload rejects with no writes at all.
		if (department === 'esl') {
			assertEslRestorePayload(args.backupData);
		} else {
			assertHwisRestorePayload(args.backupData);
		}
		const emailByAuthId = await loadUserEmailsByAuthId(ctx, department);
		await createStoredBackup(ctx, {
			source: 'system_safety',
			e2eTag: args.e2eTag,
			department,
			emailByAuthId
		});
		const resolveAuthIdByEmail = createEmailAuthIdResolver(ctx);

		if (department === 'esl') {
			const data = args.backupData as EslRestorePayload;
			const { skippedReferences } = await applyEslRestore(ctx, data, { resolveAuthIdByEmail });
			return {
				message: `Restored ESL data: ${data.eslCohorts.length} cohorts, ${data.eslClasses.length} classes, ${data.eslStudents.length} students, ${data.teacherNotes.length} notes (${skippedReferences.length} skipped)`,
				skippedReferences: skippedReferences.length > 0 ? skippedReferences : undefined
			};
		}

		const data = args.backupData as RestorePayload;
		const { skippedEvaluations } = await applyRestore(ctx, data, { resolveAuthIdByEmail });
		await beginChunkedReconcile(ctx, { resetRetries: true });

		return {
			message: `Restored data: ${data.students.length} students, ${data.evaluations.length - skippedEvaluations.length} evaluations (${skippedEvaluations.length} skipped), ${data.users.length} users, ${data.categories.length} categories, ${data.classes.length} classes`,
			skippedEvaluations: skippedEvaluations.length > 0 ? skippedEvaluations : undefined
		};
	}
});

export const clearAllData = mutation({
	args: {},
	handler: async (ctx) => {
		// International-only, like the year-end migration: this clears HWIS
		// entities and International backups. ESL data and ESL backups survive.
		await requireDepartmentAdminForSensitiveOperation(ctx, 'international');
		const students = await ctx.db.query('students').collect();
		const evaluations = await ctx.db.query('evaluations').collect();
		const categories = await ctx.db.query('point_categories').collect();
		const classes = await ctx.db.query('classes').collect();
		const houseEvents = await ctx.db.query('house_events').collect();
		const backups = await ctx.db.query('backups').collect();

		for (const student of students) await ctx.db.delete(student._id);
		for (const evaluation of evaluations) await ctx.db.delete(evaluation._id);
		for (const category of categories) await ctx.db.delete(category._id);
		for (const cls of classes) await ctx.db.delete(cls._id);
		for (const event of houseEvents) await ctx.db.delete(event._id);
		for (const backup of backups) {
			// Legacy rows carry no department and are International backups.
			if (resolveBackupDepartment(backup) !== 'international') continue;
			const chunks = await ctx.db
				.query('backup_chunks')
				.withIndex('by_backupId', (q) => q.eq('backupId', backup._id))
				.collect();
			for (const chunk of chunks) await ctx.db.delete(chunk._id);
			await ctx.db.delete(backup._id);
		}

		const auditLogs = await ctx.db.query('audit_logs').collect();
		for (const log of auditLogs) {
			if (
				log.targetTable === 'students' ||
				log.targetTable === 'evaluations' ||
				log.targetTable === 'classes' ||
				log.targetTable === 'house_events'
			) {
				await ctx.db.delete(log._id);
			}
		}

		await resetRollupsToEmptyInDb(ctx.db);
		await scheduleImmediateRefreshIfReady(ctx);

		return { message: `Cleared data` };
	}
});

/**
 * Super-only production ESL wipe (Danger Zone).
 *
 * Deletes every table in `ESL_SNAPSHOT_TABLES` plus `esl_holiday_cache`, while
 * leaving International tables, users, and backups untouched. Accepts no
 * `testToken` — E2E/unit test teardown stays in `testSetup.clearEslData`.
 */
export const clearEslData = mutation({
	args: {},
	handler: async (ctx) => {
		await requireSuperForSensitiveOperation(ctx);
		await clearEslEntityTables(ctx, { includeHolidayCache: true });
		return { message: 'ESL data cleared' };
	}
});

export const listBackups = query({
	args: {
		_trigger: v.optional(v.number()),
		department: v.optional(departmentValidator)
	},
	handler: async (ctx, args) => {
		const user = await requireUserProfileForSensitiveOperation(ctx);
		// The backend decides visibility; the page's own department filter is
		// defence in depth, not the authorization boundary (ADR-0010).
		const requested =
			args.department === undefined ? undefined : normalizeDepartment(args.department);
		const allowed = BACKUP_DEPARTMENTS.filter((department) =>
			canAdministerDepartment(user, department)
		);
		if (allowed.length === 0) {
			throw new Error('Forbidden: department admin access required');
		}
		if (requested !== undefined && !allowed.includes(requested)) {
			throw new Error(`Forbidden: ${requested} admin access required`);
		}
		const visible = requested === undefined ? allowed : [requested];

		const backups = await ctx.db.query('backups').collect();
		return backups
			.filter((backup) => visible.includes(resolveBackupDepartment(backup)))
			.sort((a, b) => b.createdAt - a.createdAt)
			.map((backup) => {
				const department = resolveBackupDepartment(backup);
				const canDownload = canDownloadBackup(user, backup, department);
				return {
					...backup,
					// Legacy rows predate the column; they are International backups.
					department,
					data: canDownload ? backup.data : undefined
				};
			});
	}
});

export const getBackupChunk = query({
	args: {
		backupId: v.id('backups'),
		chunkIndex: v.number()
	},
	handler: async (ctx, args) => {
		const user = await requireUserProfileForSensitiveOperation(ctx);
		const backup = await ctx.db.get(args.backupId);
		if (!backup) throw new Error('Backup not found');

		if (!canDownloadBackup(user, backup, resolveBackupDepartment(backup))) {
			throw new Error('Forbidden');
		}

		return await ctx.db
			.query('backup_chunks')
			.withIndex('by_backupId_chunkIndex', (q) =>
				q.eq('backupId', args.backupId).eq('chunkIndex', args.chunkIndex)
			)
			.first();
	}
});

export const renameBackup = mutation({
	args: {
		backupId: v.id('backups'),
		name: v.string()
	},
	handler: async (ctx, args) => {
		const user = await requireUserProfileForSensitiveOperation(ctx);
		const backup = await ctx.db.get(args.backupId);
		if (!backup) throw new Error('Backup not found');

		if (!canRenameBackup(user, backup, resolveBackupDepartment(backup))) {
			throw new Error('Forbidden');
		}

		const trimmedName = args.name.trim();
		if (!trimmedName) throw new Error('Backup name cannot be empty');

		await ctx.db.patch(args.backupId, {
			name: trimmedName
		});

		return { message: 'Backup renamed', name: trimmedName };
	}
});

export const deleteBackup = mutation({
	args: {
		backupId: v.id('backups')
	},
	handler: async (ctx, args) => {
		const user = await requireUserProfileForSensitiveOperation(ctx);
		const backup = await ctx.db.get(args.backupId);
		if (!backup) throw new Error('Backup not found');

		if (!canDeleteBackup(user, backup, resolveBackupDepartment(backup))) {
			throw new Error('Forbidden');
		}

		const chunks = await ctx.db
			.query('backup_chunks')
			.withIndex('by_backupId', (q) => q.eq('backupId', args.backupId))
			.collect();
		for (const chunk of chunks) await ctx.db.delete(chunk._id);
		await ctx.db.delete(args.backupId);
		return { message: 'Backup deleted' };
	}
});

export const migrateLegacyBackups = mutation({
	args: {},
	handler: async (ctx) => {
		await requireSuperForSensitiveOperation(ctx);
		const backups = await ctx.db.query('backups').collect();
		const superUsers = (await ctx.db.query('users').collect()).filter(
			(u) => u.role === 'super' && u.status === 'active'
		);
		const primarySuper = superUsers[0];

		let migratedCount = 0;
		for (const backup of backups) {
			if (backup.creatorId === undefined && backup.source === undefined) {
				await ctx.db.patch(backup._id, {
					creatorId: primarySuper?._id,
					creatorName: primarySuper?.name ?? 'Super Admin',
					creatorRole: primarySuper?.role ?? 'super',
					source: 'manual',
					name: backup.name ?? backup.filename.replace('.json', '')
				});
				migratedCount++;
			}
		}

		return {
			message: `Migrated ${migratedCount} legacy backup(s)`,
			migratedCount
		};
	}
});

export const clearEvaluations = mutation({
	args: {},
	handler: async (ctx) => {
		await requireAdminForSensitiveOperation(ctx);
		const evaluations = await ctx.db.query('evaluations').collect();
		for (const evaluation of evaluations) {
			await ctx.db.delete(evaluation._id);
		}

		const auditLogs = await ctx.db.query('audit_logs').collect();
		let auditLogsCleared = 0;
		for (const log of auditLogs) {
			if (log.targetTable === 'evaluations') {
				await ctx.db.delete(log._id);
				auditLogsCleared++;
			}
		}

		await resetRollupsToEmptyInDb(ctx.db);
		await scheduleImmediateRefreshIfReady(ctx);

		return {
			message: `Cleared ${evaluations.length} evaluations and ${auditLogsCleared} audit logs`
		};
	}
});

export const advanceGradesAndClearEvaluations = mutation({
	args: { e2eTag: v.optional(v.string()) },
	handler: async (ctx, args) => {
		// International-only: ESL advancement is a separate flow and is never
		// triggered from this mutation, and an ESL-only admin must not run it.
		await requireDepartmentAdminForSensitiveOperation(ctx, 'international');
		const emailByAuthId = await loadUserEmailsByAuthId(ctx, 'international');
		const result = await runYearEndMigration(ctx, {
			e2eTag: args.e2eTag,
			emailByAuthId
		});
		await scheduleImmediateRefreshIfReady(ctx);

		return {
			message: `Advanced grades for ${result.gradesAdvanced} students, deleted ${result.grade12Deleted} grade 12 students, deleted ${result.notEnrolledDeleted} not enrolled students, cleared ${result.evaluationsCleared} evaluations and ${result.auditLogsCleared} audit logs, deleted ${result.eventsDeleted} events, deleted ${result.emptyClassesDeleted} empty classes`
		};
	}
});

export const pruneExpiredBackups = mutation({
	args: {},
	handler: async (ctx) => {
		await requireAdminForSensitiveOperation(ctx);
		return await pruneOldBackups(ctx);
	}
});

export const runPruneExpiredBackups = internalMutation({
	args: {},
	handler: async (ctx) => pruneOldBackups(ctx)
});
