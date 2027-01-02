import { v } from 'convex/values';
import { authenticatedMutation, publicMutation, sensitiveAdminMutation } from './functions';
import {
	getAuthenticatedUser,
	getAllowlistedRole,
	isAuthorizedEmail,
	authComponent,
	requireAdminForSensitiveOperation
} from './auth';
import { isStudentEmailAddress } from './shared/student';
import { isAdmin, isNonAssignableEmail, type DepartmentRoles } from './shared/authorization';
import { normalizeStaffName } from './shared/staff_name';

type BetterAuthUser = {
	email?: string;
};

/** Map a global role to an ESL department role. Super users map to admin. */
function mapRoleToEsl(role: 'super' | 'admin' | 'teacher'): 'admin' | 'teacher' {
	return role === 'teacher' ? 'teacher' : 'admin';
}

/** Map a global role to an International department role. Super users map to admin. */
function mapRoleToInternational(role: 'super' | 'admin' | 'teacher'): 'admin' | 'teacher' {
	return role === 'super' ? 'admin' : role;
}

export const ensureUserProfile = publicMutation({
	args: {},
	handler: async (ctx) => {
		const authUser = await getAuthenticatedUser(ctx);

		if (!authUser) {
			throw new Error('Not authenticated');
		}

		const authId = authUser.authId || (typeof authUser._id === 'string' ? authUser._id : undefined);
		if (!authId) {
			throw new Error('Missing authId');
		}

		// Get email directly from Better Auth (not from profile, which doesn't have email field)
		const betterAuthUser = (await authComponent.getAuthUser(ctx)) as BetterAuthUser | null;
		const userEmail = betterAuthUser?.email?.toLowerCase();

		// Students never get a user profile — their identity is email-derived.
		if (isStudentEmailAddress(userEmail)) {
			return { created: false, role: 'student' as const, status: 'active' as const };
		}

		// Only HWIS staff domains and the exception allowlist may own a profile.
		if (!isAuthorizedEmail(userEmail)) {
			throw new Error('Forbidden: HWIS staff account required');
		}

		const allowlistedRole = getAllowlistedRole(userEmail);

		const existing = await ctx.db
			.query('users')
			.withIndex('by_authId', (q) => q.eq('authId', authId))
			.first();

		const role = allowlistedRole ?? 'teacher';
		const status = allowlistedRole ? 'active' : (existing?.status ?? 'pending');
		const internationalRole = mapRoleToInternational(role);
		const isNonAssignable = isNonAssignableEmail(userEmail);
		// ESL access is strictly opt-in: allowlisted teaching/admin owner accounts
		// receive both departments automatically; non-assignable super accounts
		// keep empty departmentRoles so "No ESL role" sticks across logins while
		// `role: 'super'` retains universal access. Every other signup starts as
		// International-only pending approval.
		const eslRole = allowlistedRole !== null && !isNonAssignable ? mapRoleToEsl(role) : undefined;

		const departmentRoles: DepartmentRoles = isNonAssignable
			? {}
			: eslRole !== undefined
				? { international: internationalRole, esl: eslRole }
				: { international: internationalRole };

		if (existing) {
			if (allowlistedRole !== null) {
				// Self-heal privileged owner users that may have been created as pending previously.
				await ctx.db.patch(existing._id, {
					name: normalizeStaffName(authUser.name),
					role,
					status,
					departmentRoles
				});
				return {
					created: false,
					role,
					status,
					eslRole
				};
			}

			// Preserve admin-assigned role, status, and departmentRoles on existing non-allowlisted profiles.
			const preservedRole = existing.role ?? 'teacher';
			const preservedStatus = existing.status ?? 'pending';
			return {
				created: false,
				role: preservedRole,
				status: preservedStatus,
				eslRole: existing.departmentRoles?.esl
			};
		}

		await ctx.db.insert('users', {
			authId: authId,
			name: normalizeStaffName(authUser.name),
			role,
			status,
			departmentRoles,
			createdAt: Date.now()
		});
		return { created: true, role, status, eslRole };
	}
});

export const setMyRole = authenticatedMutation({
	args: {
		role: v.optional(v.union(v.literal('super'), v.literal('admin'), v.literal('teacher'))),
		status: v.optional(v.union(v.literal('pending'), v.literal('active')))
	},
	handler: async (ctx, args) => {
		const userDoc = ctx.user;
		const desiredRole = args.role ?? userDoc.role;
		const desiredStatus = args.status ?? userDoc.status;

		// quota-ok: bootstrap privilege check on small users table
		const allUsers = await ctx.db.query('users').collect();
		const hasPrivilegedUser = allUsers.some((user) => isAdmin(user));

		if (!hasPrivilegedUser) {
			const betterAuthUser = (await authComponent.getAuthUser(ctx)) as BetterAuthUser | null;
			const userEmail = betterAuthUser?.email?.toLowerCase();
			const allowlistedRole = getAllowlistedRole(userEmail);
			if (!allowlistedRole) {
				throw new Error('Bootstrap is restricted to allowlisted owner emails.');
			}
			if (desiredRole !== 'admin' && desiredRole !== 'super') {
				throw new Error('Initial bootstrap role must be admin or super.');
			}
			if (allowlistedRole === 'teacher') {
				throw new Error('This allowlisted user cannot bootstrap privileged roles.');
			}
			if (allowlistedRole === 'admin' && desiredRole === 'super') {
				throw new Error('This allowlisted user can bootstrap admin but not super.');
			}

			await ctx.db.patch(userDoc._id, {
				role: desiredRole,
				status: desiredStatus
			});
			return { created: false, bootstrap: true };
		}

		await requireAdminForSensitiveOperation(ctx);

		await ctx.db.patch(userDoc._id, {
			role: desiredRole,
			status: desiredStatus
		});
		return { created: false };
	}
});

export const createUserProfile = sensitiveAdminMutation({
	args: {
		authId: v.string(),
		role: v.optional(v.union(v.literal('super'), v.literal('admin'), v.literal('teacher'))),
		status: v.optional(v.union(v.literal('pending'), v.literal('active')))
	},
	handler: async (ctx, args) => {
		const existing = await ctx.db
			.query('users')
			.withIndex('by_authId', (q) => q.eq('authId', args.authId))
			.first();

		if (!existing) {
			await ctx.db.insert('users', {
				authId: args.authId,
				role: args.role ?? 'teacher',
				status: args.status ?? 'active',
				createdAt: Date.now()
			});
			return { created: true };
		}
		await ctx.db.patch(existing._id, {
			role: args.role,
			status: args.status
		});
		return { created: false };
	}
});

export const deleteAllUserProfiles = sensitiveAdminMutation({
	args: {},
	handler: async (ctx) => {
		// quota-ok: admin-only deleteAllUserProfiles script
		const allUsers = await ctx.db.query('users').collect();
		for (const user of allUsers) {
			await ctx.db.delete(user._id);
		}
		return { deleted: allUsers.length };
	}
});

export const updateUserName = sensitiveAdminMutation({
	args: {
		authId: v.string(),
		name: v.string()
	},
	handler: async (ctx, args) => {
		const existing = await ctx.db
			.query('users')
			.withIndex('by_authId', (q) => q.eq('authId', args.authId))
			.first();

		if (!existing) {
			await ctx.db.insert('users', {
				authId: args.authId,
				name: normalizeStaffName(args.name),
				role: 'teacher',
				status: 'active',
				createdAt: Date.now()
			});
			return { created: true };
		}

		await ctx.db.patch(existing._id, {
			name: normalizeStaffName(args.name)
		});
		return { created: false };
	}
});
