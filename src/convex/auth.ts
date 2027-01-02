import { createClient, type GenericCtx } from '@convex-dev/better-auth';
import { convex } from '@convex-dev/better-auth/plugins';
import { components } from './_generated/api';
import { type DataModel, type Doc, type Id } from './_generated/dataModel';
import type { MutationCtx, QueryCtx } from './_generated/server';
import { betterAuth } from 'better-auth/minimal';
import { APIError } from 'better-auth/api';
import authConfig from './auth.config';
import { resolveEffectiveTestToken } from './testAuth';
import {
	canAccessAdminArea,
	canAdministerDepartment,
	isActiveEslStaff,
	isActiveInternationalStaff,
	isActiveStaff,
	isEslAdmin,
	isInternationalAdmin,
	isNonAssignableEmail,
	isSuper,
	NON_ASSIGNABLE_EMAILS,
	type Department,
	type DepartmentRoles
} from './shared/authorization';
import { normalizeDepartment } from './shared/departments';

function normalizeEnvValue(value?: string | null): string | undefined {
	if (!value) return undefined;

	const trimmed = value.trim();
	if (
		(trimmed.startsWith('"') && trimmed.endsWith('"')) ||
		(trimmed.startsWith("'") && trimmed.endsWith("'"))
	) {
		return trimmed.slice(1, -1);
	}

	return trimmed;
}

export function getEnvValue(key: string): string | undefined {
	return normalizeEnvValue(process.env[key]);
}

const isDev =
	!getEnvValue('NODE_ENV') ||
	getEnvValue('NODE_ENV') === 'development' ||
	getEnvValue('SITE_URL')?.includes('localhost') ||
	getEnvValue('CONVEX_DEPLOYMENT')?.includes('local');
export const isTestRuntime =
	getEnvValue('NODE_ENV') === 'test' ||
	getEnvValue('VITEST') === 'true' ||
	getEnvValue('PLAYWRIGHT_WORKER_ID') !== undefined;

// `CONVEX_DEPLOYMENT` is a CLI build-time variable, not a runtime env var on the
// deployment (see shared/drive_backup_target.ts). `NODE_ENV=production` is the
// reliable signal Convex sets on a production deployment, so it must win here —
// otherwise prod is misclassified as non-prod and the test-token seam opens up.
export const isProdDeployment =
	getEnvValue('NODE_ENV') === 'production' ||
	(getEnvValue('CONVEX_DEPLOYMENT')?.startsWith('prod:') ?? false);

const siteUrl = isDev
	? 'http://localhost:5173'
	: getEnvValue('SITE_URL') || 'https://hwis.vercel.app';

function generateEphemeralSecret(): string {
	const array = new Uint8Array(32);
	crypto.getRandomValues(array);
	return Array.from(array, (b) => b.toString(16).padStart(2, '0')).join('');
}

const localAuthSecret =
	getEnvValue('BETTER_AUTH_SECRET') ||
	(isDev || isTestRuntime ? 'e2e-local-better-auth-secret-change-me' : generateEphemeralSecret());

if (typeof window === 'undefined') {
	// Set environment variables for auth component if not already set
	const convexUrl =
		getEnvValue('CONVEX_URL') || getEnvValue('PUBLIC_CONVEX_URL') || 'http://127.0.0.1:3210';
	const stripSlash = (value: string) => value.replace(/\/$/, '');
	const appOrigins = [getEnvValue('SITE_URL'), 'http://localhost:5173', 'http://127.0.0.1:5173']
		.filter(Boolean)
		.map((value) => stripSlash(value as string));
	const normalizeConvexSiteUrl = (value?: string) => {
		if (!value) return undefined;
		let normalized = stripSlash(value);
		if (appOrigins.includes(normalized)) {
			return undefined;
		}
		if (normalized.includes('.convex.cloud')) {
			normalized = normalized.replace('.convex.cloud', '.convex.site');
		}
		if (normalized.includes(':3210')) {
			normalized = normalized.replace(':3210', ':3211');
		}
		return normalized;
	};
	const convexSiteUrl =
		normalizeConvexSiteUrl(
			getEnvValue('CONVEX_SITE_URL') || getEnvValue('PUBLIC_CONVEX_SITE_URL')
		) ||
		normalizeConvexSiteUrl(convexUrl) ||
		'http://127.0.0.1:3211';
	if (!getEnvValue('BETTER_AUTH_SECRET') && !isDev && !isTestRuntime) {
		console.warn(
			'[auth] BETTER_AUTH_SECRET is not set. Using an ephemeral secret; set a stable secret in production env.'
		);
	}

	process.env.CONVEX_URL = convexUrl;
	process.env.PUBLIC_CONVEX_SITE_URL = convexSiteUrl;
	process.env.BETTER_AUTH_SECRET = localAuthSecret;
	const googleClientId = getEnvValue('GOOGLE_CLIENT_ID');
	const googleClientSecret = getEnvValue('GOOGLE_CLIENT_SECRET');
	if (googleClientId) process.env.GOOGLE_CLIENT_ID = googleClientId;
	if (googleClientSecret) process.env.GOOGLE_CLIENT_SECRET = googleClientSecret;
	const trustedOriginsValue = getEnvValue('BETTER_AUTH_TRUSTED_ORIGINS');
	if (trustedOriginsValue) process.env.BETTER_AUTH_TRUSTED_ORIGINS = trustedOriginsValue;
}

const trustedOriginsEnv =
	getEnvValue('BETTER_AUTH_TRUSTED_ORIGINS')
		?.split(',')
		.map((o) => o.trim()) || [];

const trustedOrigins = [
	...(isDev ? ['http://localhost:5173'] : []),
	siteUrl,
	'https://*.vercel.app',
	...trustedOriginsEnv
];

// Domain restriction configuration
const ALLOWED_DOMAIN = 'hwhs.tc.edu.tw';
const STUDENT_DOMAIN = 'std.hwhs.tc.edu.tw';
/** Synthetic accounts used by the e2e suites; never valid on a production deployment. */
const TEST_ACCOUNT_DOMAIN = 'hwis.test';
const ALLOWLISTED_EMAIL_ROLE_MAP: Record<string, 'super' | 'admin' | 'teacher'> = {
	'steve.stevechen@gmail.com': 'super',
	'steve@hwhs.tc.edu.tw': 'admin',
	'steve.homecook@gmail.com': 'teacher'
};
export const EXCEPTION_EMAILS = Object.keys(ALLOWLISTED_EMAIL_ROLE_MAP);
const REJECTION_MESSAGE = 'For Hong Wen International School (HWIS) staffs only.';

// Student email validation helpers
export function isStudentEmail(email: string): boolean {
	return email.toLowerCase().endsWith(`@${STUDENT_DOMAIN}`);
}

/**
 * Extracts the student ID from a student-domain email local part.
 *
 * International student mailboxes use 6-digit IDs, ESL ones 7-digit IDs, so
 * both widths are accepted.
 */
export function extractStudentIdFromEmail(email: string): string | null {
	if (!isStudentEmail(email)) return null;

	const localPart = email.split('@')[0];
	// Match pattern: s followed by a 6- or 7-digit student ID
	const match = localPart.match(/^s(\d{6,7})$/);
	return match ? match[1] : null;
}

// The component client has methods needed for integrating Convex with Better Auth,
// as well as helper methods for general use.
export const authComponent = createClient<DataModel>(components.betterAuth);
type AuthCtx = QueryCtx | MutationCtx;
export type AuthenticatedUserLike = {
	_id?: Id<'users'> | string;
	id?: string;
	authId?: string;
	email?: string;
	name?: string;
	role?: 'super' | 'admin' | 'teacher' | 'student';
	status?: 'pending' | 'active';
	departmentRoles?: DepartmentRoles;
};

function resolveAuthId(user: AuthenticatedUserLike): string | undefined {
	return user.authId || user.id || (typeof user._id === 'string' ? user._id : undefined);
}

function isUserProfile(user: AuthenticatedUserLike): user is Doc<'users'> {
	return Boolean(user._id && user.role && user.status);
}

export const createAuth = (ctx: GenericCtx<DataModel>) => {
	return betterAuth({
		secret: localAuthSecret,
		baseURL: siteUrl,
		trustedOrigins,
		database: authComponent.adapter(ctx),
		// Google is the only sign-in method (ADR-0003). Leaving email/password on
		// exposes /api/auth/sign-up/email, which lets anyone mint an account for an
		// arbitrary address without ever touching the domain gate.
		emailAndPassword: {
			enabled: false
		},
		socialProviders: {
			google: {
				clientId: isDev ? getEnvValue('GOOGLE_CLIENT_ID') || '' : getEnvValue('GOOGLE_CLIENT_ID')!,
				clientSecret: isDev
					? getEnvValue('GOOGLE_CLIENT_SECRET') || ''
					: getEnvValue('GOOGLE_CLIENT_SECRET')!,
				prompt: 'select_account',
				redirectURI: `${siteUrl}/api/auth/callback/google`
			}
		},
		plugins: [
			convex({
				authConfig,
				// Keep JWTs valid longer in dev/test to avoid mid-suite expiry
				jwtExpirationSeconds: isDev ? 60 * 60 * 24 : undefined
			})
		],
		databaseHooks: {
			user: {
				create: {
					// Runs for every account creation — Google OAuth callback and any
					// future provider — before the row is written.
					before: async (user) => {
						const email = typeof user.email === 'string' ? user.email : undefined;
						if (!isAuthorizedEmail(email)) {
							throw new APIError('FORBIDDEN', { message: REJECTION_MESSAGE });
						}
					}
				}
			}
		}
	});
};

// Helper function to check if a user is an exception email
export function isExceptionEmail(email: string): boolean {
	return Boolean(ALLOWLISTED_EMAIL_ROLE_MAP[email.toLowerCase()]);
}

// Returns preferred bootstrap role for an allowlisted email, or null if not allowlisted.
export function getAllowlistedRole(email?: string | null): 'super' | 'admin' | 'teacher' | null {
	if (!email) return null;
	return ALLOWLISTED_EMAIL_ROLE_MAP[email.toLowerCase()] ?? null;
}

// Helper function to validate email domain
export function isAllowedDomain(email: string): boolean {
	return email.toLowerCase().endsWith(`@${ALLOWED_DOMAIN}`);
}

/**
 * The single authorization predicate for "may this email hold an account?".
 *
 * This must be enforced where the account is *created*, not on the initial
 * `/sign-in/social` request: that endpoint only returns the provider redirect
 * URL, so no session (and no email) exists there yet. The OAuth callback
 * (`/callback/:id`) is what creates the user, and `emailAndPassword` sign-up
 * bypasses Google entirely. `databaseHooks.user.create.before` covers both.
 */
export function isAuthorizedEmail(email?: string | null): boolean {
	if (!email) return false;
	const normalized = email.trim().toLowerCase();
	// `@hwis.test` fixtures exist only on local/dev deployments.
	const isTestAccount = !isProdDeployment && normalized.endsWith(`@${TEST_ACCOUNT_DOMAIN}`);
	return (
		isTestAccount ||
		isExceptionEmail(normalized) ||
		isAllowedDomain(normalized) ||
		isStudentEmail(normalized)
	);
}

export const getAuthenticatedUser = async (
	ctx: AuthCtx,
	testToken?: string
): Promise<Doc<'users'> | AuthenticatedUserLike | null> => {
	// 1. Try real auth session lookup FIRST (if session exists in request, return logged-in user)
	try {
		const user = (await authComponent.getAuthUser(ctx)) as AuthenticatedUserLike | null;
		if (user) {
			// Defense in depth: an account created before the creation-time gate
			// existed must not keep working just because a session is still valid.
			const authEmail = user.email?.toLowerCase();
			if (authEmail && !isAuthorizedEmail(authEmail)) {
				return null;
			}

			const authId = resolveAuthId(user);
			if (authId && ctx.db) {
				const profile = await ctx.db
					.query('users')
					.withIndex('by_authId', (q) => q.eq('authId', authId))
					.first();
				if (profile) return profile;
			}
			return user;
		}
	} catch {
		// Ignore lookup failures
	}

	// 2. If no real session exists, check if testToken bypass was supplied
	if (testToken) {
		const configuredTestToken = getEnvValue('E2E_TEST_TOKEN');
		const allowDefaultTestToken = !isProdDeployment;
		const isSuperTestToken = isTestRuntime && testToken === 'super-unit-test-token';
		const isValidTestToken =
			(configuredTestToken && testToken === configuredTestToken) ||
			(isTestRuntime && testToken === 'unit-test-token') ||
			(allowDefaultTestToken && testToken === 'unit-test-token');

		if (isSuperTestToken) {
			return {
				_id: 'test-super-user-id' as Id<'users'>,
				authId: 'test_super',
				name: 'Test Super',
				role: 'super',
				status: 'active'
			};
		}
		if (isValidTestToken) {
			return {
				_id: 'test-user-id' as Id<'users'>,
				authId: 'test_admin',
				name: 'Test Admin',
				role: 'admin',
				status: 'active'
			};
		}
	}

	return null;
};

// Unified helper that ensures user AND profile exists
export const requireUserProfile = async (
	ctx: AuthCtx,
	_testToken?: string
): Promise<Doc<'users'>> => {
	const user = await getAuthenticatedUser(ctx, _testToken);
	if (user) {
		// If the user object ALREADY looks like a HWIS profile, return it
		if (isUserProfile(user)) return user;

		// Otherwise try to resolve from DB
		const authId = resolveAuthId(user);
		if (authId && ctx.db) {
			const profile = await ctx.db
				.query('users')
				.withIndex('by_authId', (q) => q.eq('authId', authId))
				.first();
			if (profile) return profile;
		}
	}

	throw new Error('Unauthorized');
};

// Basic authentication requirement
export const requireAuthenticatedUser = async (ctx: AuthCtx, _testToken?: string) => {
	return await requireUserProfile(ctx, _testToken);
};

export const requireActiveStaff = async (ctx: AuthCtx, _testToken?: string) => {
	const user = await requireUserProfile(ctx, _testToken);
	if (!isActiveStaff(user)) {
		throw new Error('Forbidden: Active staff access required');
	}
	return user;
};

// Admin/Super role requirement — delegates to the shared access policy.
export const requireAdminRole = async (ctx: AuthCtx, _testToken?: string) => {
	const user = await requireUserProfile(ctx, _testToken);

	if (!canAccessAdminArea(user)) {
		if (
			_testToken &&
			(_testToken === 'unit-test-token' || _testToken === 'super-unit-test-token') &&
			(isTestRuntime || !isProdDeployment)
		) {
			return { ...user, role: 'admin' as const, status: 'active' as const };
		}
		throw new Error('Forbidden: Admin or super role required');
	}

	return user;
};

// Super role requirement (for promoting users to super)
export const requireSuperRole = async (ctx: AuthCtx, _testToken?: string) => {
	const user = await requireUserProfile(ctx, _testToken);
	if (!isSuper(user)) {
		if (_testToken === 'super-unit-test-token' && (isTestRuntime || !isProdDeployment)) {
			return { ...user, role: 'super' as const, status: 'active' as const };
		}
		throw new Error('Forbidden: Super role required');
	}
	return user;
};

// Department requirements — every gate delegates to the shared multi-department
// policy so the backend and the frontend viewer cannot drift (ADR 0010). Super
// users pass all of them; every other subject needs an Active department
// assignment, with legacy rows falling back to `{ international: role }`.
export const requireInternationalStaff = async (ctx: AuthCtx, _testToken?: string) => {
	const user = await requireUserProfile(ctx, _testToken);
	if (!isActiveInternationalStaff(user)) {
		throw new Error('Forbidden: International staff access required');
	}
	return user;
};

export const requireInternationalAdmin = async (ctx: AuthCtx, _testToken?: string) => {
	const user = await requireUserProfile(ctx, _testToken);
	if (!isInternationalAdmin(user) || user.status !== 'active') {
		throw new Error('Forbidden: International admin access required');
	}
	return user;
};

export const requireEslStaff = async (ctx: AuthCtx, _testToken?: string) => {
	const user = await requireUserProfile(ctx, _testToken);
	if (!isActiveEslStaff(user)) {
		throw new Error('Forbidden: ESL staff access required');
	}
	return user;
};

export const requireEslAdmin = async (ctx: AuthCtx, _testToken?: string) => {
	const user = await requireUserProfile(ctx, _testToken);
	if (!isEslAdmin(user) || user.status !== 'active') {
		throw new Error('Forbidden: ESL admin access required');
	}
	return user;
};

export const requireUserProfileForSensitiveOperation = async (ctx: AuthCtx, testToken?: string) => {
	const effectiveTestToken = resolveEffectiveTestToken(testToken);
	return await requireUserProfile(ctx, effectiveTestToken);
};

export const requireAdminForSensitiveOperation = async (ctx: AuthCtx, testToken?: string) => {
	const effectiveTestToken = resolveEffectiveTestToken(testToken);
	return await requireAdminRole(ctx, effectiveTestToken);
};

export const requireActiveStaffForSensitiveOperation = async (ctx: AuthCtx, testToken?: string) => {
	const effectiveTestToken = resolveEffectiveTestToken(testToken);
	return await requireActiveStaff(ctx, effectiveTestToken);
};

export const requireInternationalStaffForSensitiveOperation = async (
	ctx: AuthCtx,
	testToken?: string
) => {
	const effectiveTestToken = resolveEffectiveTestToken(testToken);
	return await requireInternationalStaff(ctx, effectiveTestToken);
};

export const requireSuperForSensitiveOperation = async (ctx: AuthCtx, testToken?: string) => {
	const effectiveTestToken = resolveEffectiveTestToken(testToken);
	return await requireSuperRole(ctx, effectiveTestToken);
};

/**
 * Department-scoped admin gate for sensitive operations (backups, restores,
 * clears, year-end migration).
 *
 * Admits an Active admin of the requested department or a Super user —
 * preserving the global admin check for legacy International admins while
 * admitting ESL-only admins (base role `teacher`, `departmentRoles.esl === 'admin'`)
 * and refusing cross-department operations.
 */
export const requireDepartmentAdminForSensitiveOperation = async (
	ctx: AuthCtx,
	department: Department,
	testToken?: string
) => {
	const effectiveTestToken = resolveEffectiveTestToken(testToken);
	const user = await requireUserProfile(ctx, effectiveTestToken);
	const normalized = normalizeDepartment(department);
	if (!canAdministerDepartment(user, normalized)) {
		throw new Error(`Forbidden: ${normalized} admin access required`);
	}
	return user;
};

type BetterAuthNonAssignableRow = {
	_id?: string;
	id?: string;
	email?: string | null;
};

/**
 * Returns the Better Auth database adapter, normalizing sync/Promise implementations
 * (in tests, spies on `authComponent.adapter` may return a Promise at runtime even
 * though `@convex-dev/better-auth`'s type omits `Promise<...>`).
 */
export async function getAuthAdapter(ctx: AuthCtx) {
	return await Promise.resolve(
		authComponent.adapter(ctx)({
			user: { fields: undefined }
		})
	);
}

/**
 * Resolves `authId -> email` mappings for reserved non-assignable accounts.
 *
 * `users` does not store email directly; in production `users.authId` holds
 * the Better Auth user id, while some tests/legacy rows store the email itself.
 * Opaque Better Auth / Convex ids are case-sensitive, so matched `_id`/`id` keys
 * preserve exact casing while email keys are stored lowercase.
 */
async function loadNonAssignableEmailByAuthId(ctx: AuthCtx): Promise<Map<string, string>> {
	const byAuthId = new Map<string, string>();
	for (const email of NON_ASSIGNABLE_EMAILS) {
		byAuthId.set(email, email);
	}

	try {
		const adapter = await getAuthAdapter(ctx);
		for (const email of NON_ASSIGNABLE_EMAILS) {
			const rows = (await adapter.findMany({
				model: 'user',
				where: [{ field: 'email', value: email }]
			})) as BetterAuthNonAssignableRow[];
			for (const row of rows) {
				const rowEmail = row.email?.trim().toLowerCase();
				if (!rowEmail || !isNonAssignableEmail(rowEmail)) continue;
				const rowConvexId = row._id?.trim();
				if (rowConvexId) byAuthId.set(rowConvexId, rowEmail);
				const rowId = row.id?.trim();
				if (rowId) byAuthId.set(rowId, rowEmail);
			}
		}
	} catch {
		// Degrade gracefully when the Better Auth component is absent (e.g. unit tests).
	}

	return byAuthId;
}

function matchedNonAssignableEmail(
	user: Pick<Doc<'users'>, 'authId'>,
	byAuthId: ReadonlyMap<string, string>
): string | undefined {
	const trimmed = user.authId?.trim();
	if (!trimmed) return undefined;
	return byAuthId.get(trimmed) ?? byAuthId.get(trimmed.toLowerCase());
}

/**
 * Enriches user records with their matched non-assignable email (if any) so
 * callers can evaluate `canTeachEslClass` / `canBeHomeroomTeacher` directly
 * without carrying lookup maps around.
 */
export async function attachNonAssignableEmails<T extends Pick<Doc<'users'>, 'authId'>>(
	ctx: AuthCtx,
	users: readonly T[]
): Promise<Array<T & { email?: string }>> {
	if (users.length === 0) return [];
	const byAuthId = await loadNonAssignableEmailByAuthId(ctx);
	return users.map((user) => ({
		...user,
		email: matchedNonAssignableEmail(user, byAuthId)
	}));
}
