import { v } from 'convex/values';
import {
	publicMutation,
	publicQuery,
	sensitiveAdminMutation,
	sensitiveAdminQuery,
	sensitiveSuperMutation
} from './functions';
import { internalMutation } from './_generated/server';
import type { MutationCtx } from './_generated/server';
import { verifyJWT } from 'better-auth/crypto';
import {
	requireAdminForSensitiveOperation,
	requireSuperForSensitiveOperation,
	getAuthenticatedUser,
	attachNonAssignableEmails,
	getAuthAdapter
} from './auth';
import { isStudentEmailAddress, resolveStudentFromEmail } from './shared/student';
import {
	getEvaluationCapabilities,
	noEvaluationCapabilities,
	canBeHomeroomTeacher,
	isInternationalStaff,
	isEslStaff,
	isNonAssignableEmail,
	type AuthorizationActor,
	type DepartmentRole
} from './shared/authorization';
import type { Doc, Id } from './_generated/dataModel';
import { displayStaffName, normalizeStaffName } from './shared/staff_name';

type BetterAuthUser = {
	_id?: string;
	id?: string;
	email?: string;
	name?: string;
	image?: string | null;
};

function syncInternationalDepartmentRole(
	existing: Doc<'users'>,
	nextRole?: 'super' | 'admin' | 'teacher'
): { departmentRoles?: { international?: DepartmentRole; esl?: DepartmentRole } } {
	if (nextRole === undefined || existing.departmentRoles === undefined) {
		return {};
	}
	const international: DepartmentRole = nextRole === 'teacher' ? 'teacher' : 'admin';
	return {
		departmentRoles: {
			...existing.departmentRoles,
			international
		}
	};
}

async function invalidateUserSessions(ctx: MutationCtx, userId: Id<'users'>): Promise<void> {
	// quota-ok: admin user deactivation session cleanup
	const sessions = await ctx.db
		.query('sessions')
		.filter((q) => q.eq(q.field('userId'), userId))
		.collect();
	for (const session of sessions) {
		await ctx.db.delete(session._id);
	}
}

type Status = 'pending' | 'active';

/**
 * Returns the partial row update that keeps the deactivation timestamp in sync with a
 * status transition: active->pending stamps `deactivatedAt`; any transition to active
 * clears it. Non-status changes yield no timestamp update.
 */
function statusTimestampUpdates(
	nextStatus: Status | undefined,
	currentStatus: Status | undefined
): Partial<Record<'deactivatedAt', number | undefined>> {
	if (nextStatus === 'pending' && currentStatus !== 'pending') return { deactivatedAt: Date.now() };
	if (nextStatus === 'active') return { deactivatedAt: undefined };
	return {};
}

export const profile = publicQuery({
	args: {},
	handler: async (ctx) => {
		const authUser = await getAuthenticatedUser(ctx);
		if (!authUser) {
			return {
				user: null,
				actor: { kind: 'anonymous' as const },
				capabilities: noEvaluationCapabilities
			};
		}

		const auth = authUser as { email?: string; role?: string };

		// Dev-mode super admin (matches the viewer special case)
		if (auth.email === 'super@hwis.test' && auth.role === 'super') {
			const userResult = {
				...authUser,
				authId: 'super@hwis.test' as const,
				role: 'super' as const,
				status: 'active' as const,
				profileExists: true,
				departmentRoles: { esl: 'admin', international: 'admin' } as const
			};
			const actor: AuthorizationActor = {
				kind: 'staff',
				subject: { role: 'super' as const, status: 'active' as const }
			};
			return {
				user: userResult,
				actor,
				capabilities: getEvaluationCapabilities(actor)
			};
		}

		// Student path: email-derived identity (no user profile row)
		const email = auth.email?.toLowerCase();
		if (isStudentEmailAddress(email)) {
			const student = await resolveStudentFromEmail(email, ctx);

			const userResult = {
				...authUser,
				authId: undefined,
				role: 'student' as const,
				status: 'active' as const,
				profileExists: true,
				studentRecordId: student?._id,
				studentId: student?.studentId,
				enrollmentStatus: student?.status,
				englishName: student?.englishName,
				chineseName: student?.chineseName,
				house: student?.house
			};

			const actor: AuthorizationActor =
				student && student.status === 'Enrolled'
					? { kind: 'student', studentId: student._id, enrollmentStatus: student.status }
					: { kind: 'anonymous' };

			return {
				user: userResult,
				actor,
				capabilities: getEvaluationCapabilities(actor)
			};
		}

		// Staff path: authUser already carries role/status (DB profile or test-token)
		if ('role' in authUser && authUser.role && authUser.status) {
			const actor: AuthorizationActor = {
				kind: 'staff',
				subject: { role: authUser.role, status: authUser.status }
			};
			if (typeof authUser._id === 'string') {
				actor.subject._id = authUser._id as Id<'users'>;
			}
			return {
				user: { ...authUser, profileExists: true, departmentRoles: authUser.departmentRoles },
				actor,
				capabilities: getEvaluationCapabilities(actor)
			};
		}

		// Staff path: resolve authId and look up DB profile (same as viewer)
		const authIdLookup =
			authUser.authId ||
			(authUser as { id?: string }).id ||
			(typeof authUser._id === 'string' ? authUser._id : undefined);

		if (!authIdLookup) {
			return {
				user: {
					...authUser,
					authId: undefined,
					role: undefined,
					status: undefined,
					profileExists: false
				},
				actor: { kind: 'anonymous' as const },
				capabilities: noEvaluationCapabilities
			};
		}

		const dbUser = await ctx.db
			.query('users')
			.withIndex('by_authId', (q) => q.eq('authId', authIdLookup))
			.first();

		if (!dbUser) {
			return {
				user: {
					...authUser,
					authId: undefined,
					role: undefined,
					status: undefined,
					profileExists: false
				},
				actor: { kind: 'anonymous' as const },
				capabilities: noEvaluationCapabilities
			};
		}

		const userResult = {
			...authUser,
			authId: dbUser.authId,
			role: dbUser.role ?? 'teacher',
			status: dbUser.status ?? 'pending',
			// Legacy rows have no departmentRoles; the view derives the
			// `{ international: role }` fallback via `resolveDepartmentRoles`.
			profileExists: true,
			departmentRoles: dbUser.departmentRoles
		};

		const actor: AuthorizationActor = {
			kind: 'staff',
			subject: { role: dbUser.role, status: dbUser.status, _id: dbUser._id }
		};

		return {
			user: userResult,
			actor,
			capabilities: getEvaluationCapabilities(actor)
		};
	}
});

export const list = sensitiveAdminQuery({
	args: {},
	handler: async (ctx) => {
		const allUsers = await ctx.db.query('users').take(200);

		// Enrich with email and avatar image from Better Auth (Google profile picture)
		const baUserLookup: Record<string, { email?: string; image?: string | null }> = {};
		try {
			const adapter = await getAuthAdapter(ctx);
			const baUsers = (await adapter.findMany({ model: 'user', where: [] })) as BetterAuthUser[];
			for (const u of baUsers) {
				const entry = { email: u.email, image: u.image };
				if (u._id) baUserLookup[u._id] = entry;
				if (u.id) baUserLookup[u.id] = entry;
				if (u.email) baUserLookup[u.email.toLowerCase()] = entry;
			}
		} catch (e) {
			console.error('users.list: BetterAuth user lookup failed', e);
		}

		// Filter out students and active ESL-only staff — HWIS /admin/users
		// manages International/hybrid staff and brand-new pending signups only.
		return allUsers
			.filter(
				(u) =>
					u.role !== 'student' &&
					(isInternationalStaff(u) || (u.status === 'pending' && !u.deactivatedAt))
			)
			.map((u) => {
				const ba = u.authId ? baUserLookup[u.authId] : undefined;
				return {
					...u,
					name: displayStaffName(u.name),
					role: u.role ?? 'teacher',
					status: u.status ?? 'active',
					email: ba?.email,
					image: ba?.image
				};
			})
			.sort((a, b) => normalizeStaffName(a.name).localeCompare(normalizeStaffName(b.name)));
	}
});

/**
 * Fetch active/pending International staff eligible for homeroom assignment.
 *
 * cost: 1 bounded users take + 1 Better Auth lookup per non-assignable email.
 */
export const getTeachers = sensitiveAdminQuery({
	args: {},
	handler: async (ctx) => {
		const allUsers = await ctx.db.query('users').take(200);
		const staff = await attachNonAssignableEmails(ctx, allUsers);
		// Filter to eligible International staff only (exclude ESL-only staff and reserved non-assignable accounts)
		const teachers = staff
			.filter((u) => canBeHomeroomTeacher(u))
			.map((u) => ({
				...u,
				name: displayStaffName(u.name),
				role: u.role ?? 'teacher',
				status: u.status ?? 'active'
			}))
			.sort((a, b) => normalizeStaffName(a.name).localeCompare(normalizeStaffName(b.name)));

		return teachers;
	}
});

export const getPendingCount = sensitiveAdminQuery({
	args: {},
	handler: async (ctx) => {
		// quota-ok: admin-only pending user count on small users table
		const users = await ctx.db.query('users').collect();
		return users.filter(
			(u) =>
				u.role !== 'student' &&
				u.status === 'pending' &&
				!u.deactivatedAt &&
				(isInternationalStaff(u) || !isEslStaff(u))
		).length;
	}
});

export const normalizeStaffNames = sensitiveAdminMutation({
	args: {},
	handler: async (ctx) => {
		// quota-ok: admin one-off staff name normalization
		const users = await ctx.db.query('users').collect();
		let updated = 0;
		for (const user of users) {
			if (user.role === 'student') continue;
			const name = normalizeStaffName(user.name);
			if (name !== user.name) {
				await ctx.db.patch(user._id, { name });
				updated++;
			}
		}
		return { updated };
	}
});

export const update = publicMutation({
	args: {
		id: v.id('users'),
		role: v.optional(v.union(v.literal('super'), v.literal('admin'), v.literal('teacher'))),
		status: v.optional(v.union(v.literal('pending'), v.literal('active')))
	},
	handler: async (ctx, args) => {
		const targetUser = await ctx.db.get(args.id);
		if (!targetUser) throw new Error('User not found');

		let currentUser;
		if (args.role === 'super' && targetUser.role !== 'super') {
			currentUser = await requireSuperForSensitiveOperation(ctx);
		} else {
			currentUser = await requireAdminForSensitiveOperation(ctx);
		}

		const { id, ...updates } = args;

		// An admin must not be able to lock themselves (or the site) out of the
		// admin area: the legacy role column feeds the admin gate, so a self
		// demotion or self deactivation is unrestorable without another admin.
		// Only exact no-op writes are allowed on yourself.
		if (id === currentUser?._id) {
			if (args.role !== undefined && args.role !== targetUser.role) {
				throw new Error('You cannot change your own role');
			}
			if (args.status !== undefined && args.status !== targetUser.status) {
				throw new Error('You cannot change your own status');
			}
		}

		const timestampUpdates = statusTimestampUpdates(args.status, targetUser.status);
		const departmentUpdates = syncInternationalDepartmentRole(targetUser, args.role);

		await ctx.db.patch(id, { ...updates, ...timestampUpdates, ...departmentUpdates });

		if (args.status === 'pending' || args.role !== undefined) {
			await invalidateUserSessions(ctx, id);
		}

		const performerId = currentUser?._id;
		// Skip audit logs for test users (both admin and super test tokens)
		const isTestUser = performerId === 'test-user-id' || performerId === 'test-super-user-id';
		if (performerId && !isTestUser) {
			if (args.role !== undefined && args.role !== targetUser.role) {
				// Record both prior and updated departmentRoles so the audit trail
				// reflects how the International slot moved alongside the global role.
				const oldDepartmentRolesTrail = targetUser.departmentRoles
					? { departmentRoles: targetUser.departmentRoles }
					: {};
				const nextDepartmentRoles = departmentUpdates.departmentRoles ?? targetUser.departmentRoles;
				const newDepartmentRolesTrail = nextDepartmentRoles
					? { departmentRoles: nextDepartmentRoles }
					: {};
				await ctx.db.insert('audit_logs', {
					action: 'update_user_role',
					performerId,
					targetTable: 'users',
					targetId: id.toString(),
					oldValue: { role: targetUser.role, ...oldDepartmentRolesTrail },
					newValue: { role: args.role, ...newDepartmentRolesTrail },
					timestamp: Date.now()
				});
			}

			if (args.status !== undefined && args.status !== targetUser.status) {
				await ctx.db.insert('audit_logs', {
					action: 'update_user_status',
					performerId,
					targetTable: 'users',
					targetId: id.toString(),
					oldValue: { status: targetUser.status },
					newValue: { status: args.status },
					timestamp: Date.now()
				});
			}
		}
	}
});

export const seedTestAdmin = sensitiveAdminMutation({
	args: {
		userId: v.id('users')
	},
	handler: async (ctx, args) => {
		const existing = await ctx.db.get(args.userId);
		if (!existing) {
			await ctx.db.insert('users', {
				role: 'admin',
				status: 'active',
				createdAt: Date.now()
			});
		} else {
			await ctx.db.patch(args.userId, {
				role: 'admin',
				status: 'active'
			});
		}
	}
});

export const seedPendingUser = sensitiveAdminMutation({
	args: {
		name: v.optional(v.string())
	},
	handler: async (ctx, args) => {
		const name = args.name ?? 'Mock Pending Teacher';
		const id = await ctx.db.insert('users', {
			name,
			role: 'teacher',
			status: 'pending',
			createdAt: Date.now()
		});
		return { success: true, id, name };
	}
});

export const setRoleByEmail = publicMutation({
	args: {
		email: v.string(),
		role: v.optional(v.union(v.literal('super'), v.literal('admin'), v.literal('teacher'))),
		status: v.optional(v.union(v.literal('pending'), v.literal('active')))
	},
	handler: async (ctx, args) => {
		// First find the user to check their current role
		const user = await ctx.db
			.query('users')
			.withIndex('by_authId', (q) => q.eq('authId', args.email))
			.first();
		if (!user) {
			throw new Error(`User not found for email: ${args.email}`);
		}

		// If promoting to super role, require super role
		if (args.role === 'super' && user.role !== 'super') {
			await requireSuperForSensitiveOperation(ctx);
		} else {
			await requireAdminForSensitiveOperation(ctx);
		}

		const departmentUpdates = syncInternationalDepartmentRole(user, args.role);
		await ctx.db.patch(user._id, {
			role: args.role,
			status: args.status,
			...departmentUpdates
		});

		if (args.status === 'pending' || args.role !== undefined) {
			await invalidateUserSessions(ctx, user._id);
		}

		return { success: true, userId: user._id, role: args.role };
	}
});

export const setRoleByToken = publicMutation({
	args: {
		token: v.string(),
		role: v.optional(v.union(v.literal('super'), v.literal('admin'), v.literal('teacher'))),
		status: v.optional(v.union(v.literal('pending'), v.literal('active')))
	},
	handler: async (ctx, args) => {
		try {
			const secret = process.env.BETTER_AUTH_SECRET;
			if (!secret) {
				throw new Error('BETTER_AUTH_SECRET is not configured');
			}

			const decodedToken = decodeURIComponent(args.token);
			const verified = await verifyJWT(decodedToken, secret);
			if (!verified) {
				throw new Error('Invalid or expired token');
			}
			const authId = verified.sub ?? verified.userId ?? verified.email;
			if (!authId) {
				throw new Error('Could not extract user ID from token');
			}

			const user = await ctx.db
				.query('users')
				.withIndex('by_authId', (q) => q.eq('authId', authId))
				.first();

			if (!user) {
				throw new Error(`User not found for authId: ${authId}`);
			}

			// If promoting to super role, require super role
			if (args.role === 'super' && user.role !== 'super') {
				await requireSuperForSensitiveOperation(ctx);
			} else {
				await requireAdminForSensitiveOperation(ctx);
			}

			await ctx.db.patch(user._id, {
				role: args.role,
				status: args.status
			});

			if (args.status === 'pending' || args.role !== undefined) {
				await invalidateUserSessions(ctx, user._id);
			}

			return { success: true, userId: user._id, role: args.role, authId };
		} catch (e) {
			const errorMessage = e instanceof Error ? e.message : 'Unknown error';
			throw new Error(`Failed to set role: ${errorMessage}`);
		}
	}
});

const FIVE_YEARS_MS = 5 * 365.25 * 24 * 60 * 60 * 1000;

export const deleteUserAfter5Years = sensitiveSuperMutation({
	args: {
		userId: v.id('users')
	},
	handler: async (ctx, args) => {
		const user = await ctx.db.get(args.userId);
		if (!user) throw new Error('User not found');

		if (!user.deactivatedAt) {
			throw new Error('User is not disabled');
		}

		const elapsed = Date.now() - user.deactivatedAt;
		if (elapsed < FIVE_YEARS_MS) {
			const yearsRemaining = ((FIVE_YEARS_MS - elapsed) / (365.25 * 24 * 60 * 60 * 1000)).toFixed(
				1
			);
			throw new Error(
				`User must be disabled for 5 years before deletion. ${yearsRemaining} years remaining.`
			);
		}

		if (user.authId) {
			try {
				const adapter = await getAuthAdapter(ctx);
				const baUser = (await adapter.findMany({
					model: 'user',
					where: [{ field: 'email', value: user.authId }]
				})) as { id: string }[];
				if (baUser.length > 0) {
					const baId = baUser[0].id;
					await adapter.deleteMany({
						model: 'session',
						where: [{ field: 'userId', value: baId }]
					});
					await adapter.deleteMany({
						model: 'account',
						where: [{ field: 'userId', value: baId }]
					});
					await adapter.deleteMany({
						model: 'user',
						where: [{ field: 'id', value: baId }]
					});
				}
			} catch (e) {
				console.error('deleteUserAfter5Years: BetterAuth cleanup failed', e);
			}
		}

		const preferences = await ctx.db
			.query('esl_teacher_preferences')
			.withIndex('by_userId', (q) => q.eq('userId', args.userId))
			.first();
		if (preferences) await ctx.db.delete(preferences._id);
		await ctx.db.delete(args.userId);

		return { success: true, message: 'User and linked auth account permanently deleted' };
	}
});

/**
 * Idempotently clears any existing ESL (`esl_classes.teacherId`) or
 * International homeroom (`classes.homeroomTeacherId`) class assignments
 * pointing to a reserved non-assignable account (e.g. `steve.stevechen@gmail.com`).
 *
 * `.collect()` is used deliberately because this is an internal one-off cleanup
 * mutation (not a public query) scanning a small staff table (tens of rows).
 * cost: 1 Better Auth lookup per non-assignable email + 1 users scan +
 * 2 indexed class scans per matched user + K class patches.
 */
export const unassignNonAssignableTeachers = internalMutation({
	args: {},
	handler: async (ctx) => {
		// quota-ok: internal one-off cleanup
		const allUsers = await ctx.db.query('users').collect();
		const enriched = await attachNonAssignableEmails(ctx, allUsers);
		const targets = enriched.filter((u) => isNonAssignableEmail(u.email));

		let eslClassesCleared = 0;
		let homeroomClassesCleared = 0;

		for (const user of targets) {
			const eslClasses = await ctx.db
				.query('esl_classes')
				.withIndex('by_teacherId', (q) => q.eq('teacherId', user._id))
				.collect();
			for (const cls of eslClasses) {
				await ctx.db.patch(cls._id, { teacherId: undefined });
				eslClassesCleared++;
			}

			const homeroomClasses = await ctx.db
				.query('classes')
				.withIndex('by_teacher', (q) => q.eq('homeroomTeacherId', user._id))
				.collect();
			for (const cls of homeroomClasses) {
				await ctx.db.patch(cls._id, { homeroomTeacherId: undefined });
				homeroomClassesCleared++;
			}
		}

		return {
			matchedUsers: targets.length,
			eslClassesCleared,
			homeroomClassesCleared
		};
	}
});
