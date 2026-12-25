import { mutation, query } from '../_generated/server';
import { v } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import {
	attachNonAssignableEmails,
	authComponent,
	requireEslAdmin,
	requireEslStaff
} from '../auth';
import {
	resolveDepartmentRoles,
	isSuper,
	canTeachEslClass,
	type DepartmentRole
} from '../shared/authorization';
import { displayStaffName, normalizeStaffName } from '../shared/staff_name';
import { cohortLabel } from '../shared/esl_cohorts';
import { type EslDay } from '../shared/esl_timetable';

type BetterAuthUser = {
	_id?: string;
	id?: string;
	email?: string;
	image?: string | null;
};

/** A staff member as the ESL admin screens them: one row per user, never students. */
type StaffRow = {
	_id: Id<'users'>;
	name: string;
	/** The account's application role. Students never reach this list. */
	role: 'super' | 'admin' | 'teacher';
	status: 'pending' | 'active';
	/** The ESL assignment, or `null` when the user has none. */
	eslRole: DepartmentRole | null;
	/** The International assignment, or `null`. Kept so the UI can show hybrid staff. */
	internationalRole: DepartmentRole | null;
};

/** Narrows the stored role to a staff role, dropping `student` and absent values. */
function staffRole(role: Doc<'users'>['role']): StaffRow['role'] | null {
	return role === 'super' || role === 'admin' || role === 'teacher' ? role : null;
}

/**
 * The ESL department roster with each member's department assignments.
 *
 * `resolveDepartmentRoles` gives legacy rows their International fallback, so
 * this shows the *effective* assignment rather than the raw column.
 *
 * cost: 1 bounded take of the users table (the school has tens of staff, never
 * a full-table scan) — the ESL admin screen is the only caller.
 */
export const list = query({
	args: {},
	handler: async (ctx) => {
		await requireEslAdmin(ctx);

		const users = await ctx.db.query('users').take(200);

		return users
			.filter((u) => staffRole(u.role) !== null)
			.map((u): StaffRow => {
				const roles = resolveDepartmentRoles(u);
				return {
					_id: u._id,
					name: displayStaffName(u.name),
					role: staffRole(u.role) ?? 'teacher',
					status: u.status ?? 'active',
					eslRole: roles.esl ?? null,
					internationalRole: roles.international ?? null
				};
			})
			.sort((a, b) => normalizeStaffName(a.name).localeCompare(normalizeStaffName(b.name)));
	}
});

/**
 * A teacher's profile for the ESL admin profile page: identity plus the year's
 * teaching assignment.
 *
 * One read seam backs the whole page so the header, the live-status badge, the
 * class list, and the periods-per-week total can never disagree about which
 * year they describe. Email rides the same Better Auth join as the users list
 * (the `users` table holds no email); it is best-effort and simply absent when
 * no linked auth identity exists.
 *
 * Only active classes in active cohorts are returned — archived rows are
 * history, not workload. Classes are sorted grade, then class number, then
 * lesson type, so the page renders them as received.
 *
 * cost: 1 point read of the user + 1 indexed take of the teacher's classes +
 * 1 batched cohort read + 1 indexed meeting read per class + 1 indexed take of
 * the year's cohorts for the year picker. Bounded by one teacher's caseload.
 */
export const getProfile = query({
	args: {
		userId: v.id('users'),
		year: v.string()
	},
	handler: async (ctx, args) => {
		await requireEslAdmin(ctx);

		const user = await ctx.db.get(args.userId);
		if (!user) throw new Error('User not found');
		if (staffRole(user.role) === null) throw new Error('Students cannot hold ESL roles');

		const roles = resolveDepartmentRoles(user);

		let email: string | undefined;
		let image: string | null | undefined;
		try {
			const adapter = await authComponent.adapter(ctx)({
				user: { fields: undefined }
			});
			const baUsers = (await adapter.findMany({ model: 'user', where: [] })) as BetterAuthUser[];
			const match = user.authId
				? baUsers.find((u) => u._id === user.authId || u.id === user.authId)
				: undefined;
			email = match?.email;
			image = match?.image;
		} catch (e) {
			console.error('esl.staff.getProfile: BetterAuth user lookup failed', e);
		}

		const assigned = await ctx.db
			.query('esl_classes')
			.withIndex('by_teacherId', (q) => q.eq('teacherId', args.userId))
			.take(200);

		const cohorts = await Promise.all(assigned.map((cls) => ctx.db.get(cls.cohortId)));

		const classes = (
			await Promise.all(
				assigned.map(async (cls, index) => {
					const cohort = cohorts[index];
					if (!cohort || cohort.year !== args.year) return null;
					if (cls.status !== 'active' || cohort.status !== 'active') return null;
					const meetings = (
						await ctx.db
							.query('esl_class_meetings')
							.withIndex('by_classId', (q) => q.eq('classId', cls._id))
							.collect()
					)
						.filter((row) => row.year === args.year)
						.map(({ day, period }) => ({ day: day as EslDay, period }));
					return {
						_id: cls._id,
						name: cls.name,
						type: cls.type,
						room: cls.room ?? null,
						cohortId: cls.cohortId,
						cohortLabel: cohortLabel(cohort),
						cohortGrade: cohort.grade,
						cohortClassNumber: cohort.classNumber,
						meetings
					};
				})
			)
		)
			.filter((row) => row !== null)
			.sort(
				(a, b) =>
					a.cohortGrade - b.cohortGrade ||
					a.cohortClassNumber.localeCompare(b.cohortClassNumber) ||
					a.type.localeCompare(b.type)
			);

		// Every school year on record, newest first, so the page's year picker
		// offers the teacher's years and the department's history alike.
		const allCohorts = await ctx.db
			.query('esl_cohorts')
			.withIndex('by_year')
			.order('desc')
			.take(100);
		const years = [...new Set(allCohorts.map((cohort) => cohort.year))];

		return {
			_id: user._id,
			name: displayStaffName(user.name),
			role: staffRole(user.role) ?? 'teacher',
			status: user.status ?? 'active',
			eslRole: roles.esl ?? null,
			internationalRole: roles.international ?? null,
			email,
			image,
			years,
			classes
		};
	}
});
/**
 * The staff a class teacher may be drawn from.
 *
 * Only staff eligible to hold an ESL class appear: `canTeachEslClass` carries
 * the eligibility rule (active + ESL assignment, or Super), and this query and
 * the `assignTeacher` mutation both decide against it, so the dropdown an
 * admin is shown and the writes the backend accepts can never disagree.
 * Available to ESL staff (not just admins) because a teacher sees the same
 * dropdown on their own roster.
 *
 * cost: 1 bounded users take + 1 Better Auth lookup per non-assignable email.
 */
export const listAssignable = query({
	args: {},
	handler: async (ctx) => {
		await requireEslStaff(ctx);

		const users = await ctx.db.query('users').take(200);
		const staff = await attachNonAssignableEmails(ctx, users);

		return staff
			.filter((u) => staffRole(u.role) !== null && canTeachEslClass(u))
			.map((u) => ({ _id: u._id, name: displayStaffName(u.name) }))
			.sort((a, b) => normalizeStaffName(a.name).localeCompare(normalizeStaffName(b.name)));
	}
});

/**
 * Permanently delete an ESL-only staff user account (Super only).
 *
 * Refuses to delete any user who holds an International role or has HWIS
 * references (homeroom classes, evaluations, or audit logs) — those accounts
 * are governed by HWIS's 5-year retention flow (`users.deleteUserAfter5Years`).
 *
 * Unassigns `teacherId` on any `esl_classes` held by the deleted teacher so
 * cohorts, timetable meetings, and teacher notes remain intact, and cleans up
 * linked Better Auth rows when present.
 */
export const deleteUser = mutation({
	args: {
		userId: v.id('users')
	},
	handler: async (ctx, args) => {
		const actor = await requireEslAdmin(ctx);
		if (!isSuper(actor)) throw new Error('Only Super can delete users');
		if (args.userId === actor._id) throw new Error('You cannot delete yourself');

		const user = await ctx.db.get(args.userId);
		if (!user) throw new Error('User not found');
		if (staffRole(user.role) === null) throw new Error('Only staff users can be deleted here');

		const roles = resolveDepartmentRoles(user);
		if (roles.international !== undefined) {
			throw new Error(
				'Cannot delete a user with an International role from ESL admin; use International user management instead'
			);
		}

		const [homerooms, evaluationRef, auditRef] = await Promise.all([
			ctx.db.query('classes').take(200),
			ctx.db
				.query('evaluations')
				.withIndex('by_teacherId', (q) => q.eq('teacherId', args.userId))
				.first(),
			ctx.db
				.query('audit_logs')
				.withIndex('by_performerId', (q) => q.eq('performerId', args.userId))
				.first()
		]);
		if (
			homerooms.some((cls) => cls.homeroomTeacherId === args.userId) ||
			evaluationRef !== null ||
			auditRef !== null
		) {
			throw new Error(
				'Cannot delete a user referenced by International records; use International user management instead'
			);
		}

		// Unassign the teacher from their ESL classes without deleting classes or meetings.
		const assigned = await ctx.db
			.query('esl_classes')
			.withIndex('by_teacherId', (q) => q.eq('teacherId', args.userId))
			.collect();
		for (const cls of assigned) {
			await ctx.db.patch(cls._id, { teacherId: undefined });
		}

		// Also delete session links to avoid orphaned session rows
		const sessions = await ctx.db
			.query('sessions')
			.filter((q) => q.eq(q.field('userId'), args.userId))
			.collect();
		for (const s of sessions) await ctx.db.delete(s._id);
		const preferences = await ctx.db
			.query('esl_teacher_preferences')
			.withIndex('by_userId', (q) => q.eq('userId', args.userId))
			.first();
		if (preferences) await ctx.db.delete(preferences._id);

		// Best-effort cleanup of linked Better Auth identity so the deleted user
		// cannot reuse an orphaned Better Auth session.
		if (user.authId) {
			try {
				const adapter = await authComponent.adapter(ctx)({
					user: { fields: undefined }
				});
				const baUsers = (await adapter.findMany({ model: 'user', where: [] })) as BetterAuthUser[];
				const match = baUsers.find(
					(u) => u._id === user.authId || u.id === user.authId || u.email === user.authId
				);
				const baId = match?.id ?? match?._id;
				if (baId) {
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
				console.error('esl.staff.deleteUser: BetterAuth cleanup failed', e);
			}
		}

		await ctx.db.delete(args.userId);
		return { success: true, userId: args.userId };
	}
});

/**
 * Approve a pending staff signup directly as an ESL-only member.
 *
 * New staff signups land as `pending` with International-only default; this
 * lets an ESL admin onboard an ESL-only teacher or admin without first
 * granting them International (HWIS) access.
 */
export const approveAsEslOnly = mutation({
	args: {
		userId: v.id('users'),
		eslRole: v.union(v.literal('admin'), v.literal('teacher'))
	},
	handler: async (ctx, args) => {
		await requireEslAdmin(ctx);

		const user = await ctx.db.get(args.userId);
		if (!user) throw new Error('User not found');
		if (staffRole(user.role) === null) throw new Error('Students cannot hold ESL roles');
		if (user.status !== 'pending') {
			throw new Error('Only pending users can be approved as ESL-only');
		}

		await ctx.db.patch(args.userId, {
			role: 'teacher',
			status: 'active',
			deactivatedAt: undefined,
			departmentRoles: { esl: args.eslRole }
		});

		return { success: true, userId: args.userId, eslRole: args.eslRole };
	}
});

/**
 * Set or remove a staff member's International department assignment (Super only).
 *
 * Lets Super convert an existing hybrid/International staff member into
 * ESL-only (or restore International access) while preserving their ESL slot.
 */
export const setInternationalRole = mutation({
	args: {
		userId: v.id('users'),
		internationalRole: v.union(v.literal('admin'), v.literal('teacher'), v.null())
	},
	handler: async (ctx, args) => {
		const actor = await requireEslAdmin(ctx);
		if (!isSuper(actor)) throw new Error('Only Super can change International department roles');
		if (args.userId === actor._id) throw new Error('You cannot change your own International role');

		const user = await ctx.db.get(args.userId);
		if (!user) throw new Error('User not found');
		if (staffRole(user.role) === null) throw new Error('Students cannot hold staff roles');
		if (user.role === 'super') throw new Error('Cannot modify a Super user department assignment');

		const current = resolveDepartmentRoles(user);
		const next: { international?: DepartmentRole; esl?: DepartmentRole } = {
			...(args.internationalRole ? { international: args.internationalRole } : {}),
			...(current.esl ? { esl: current.esl } : {})
		};

		await ctx.db.patch(args.userId, {
			role: args.internationalRole === 'admin' ? 'admin' : 'teacher',
			departmentRoles: next
		});

		return { success: true, userId: args.userId, internationalRole: args.internationalRole };
	}
});

/**
 * Assign (or clear) a user's ESL department role.
 *
 * Only the `esl` slot is touched: the International assignment is rewritten
 * from the value already in effect, so saving an ESL role never silently drops
 * a legacy International fallback. Passing `null` removes the ESL assignment,
 * writing an explicit `{}` when no departments remain so `resolveDepartmentRoles`
 * never falls back to International access.
 *
 * cost: 1 point read + 1 patch.
 */
export const setEslRole = mutation({
	args: {
		userId: v.id('users'),
		eslRole: v.union(v.literal('admin'), v.literal('teacher'), v.null())
	},
	handler: async (ctx, args) => {
		const actor = await requireEslAdmin(ctx);

		const user = await ctx.db.get(args.userId);
		if (!user) throw new Error('User not found');
		if (user.role === 'student') throw new Error('Students cannot hold ESL roles');

		const current = resolveDepartmentRoles(user);
		// An admin must not be able to lock themselves (or the department) out:
		// granting the mutation requires ESL admin, so any self-directed change
		// away from the current assignment is a demotion or removal the actor
		// could never undo. Only an exact no-op write is allowed on yourself.
		if (args.userId === actor._id && args.eslRole !== (current.esl ?? null) && !isSuper(actor)) {
			throw new Error('You cannot change your own ESL role');
		}

		const international = current.international;
		const next: { international?: DepartmentRole; esl?: DepartmentRole } = {
			...(international ? { international } : {}),
			...(args.eslRole ? { esl: args.eslRole } : {})
		};

		await ctx.db.patch(args.userId, {
			departmentRoles: next
		});

		return { success: true, userId: args.userId, eslRole: args.eslRole };
	}
});
