/// <reference types="vite/client" />
import { vi } from 'vite-plus/test';
import {
	convexTest as originalConvexTest,
	type TestConvexForDataModelAndIdentity
} from 'convex-test';
import schema from './schema';
import type { DataModelFromSchemaDefinition } from 'convex/server';
import type { Id } from './_generated/dataModel';
import { authComponent, type AuthenticatedUserLike } from './auth';
import type { DepartmentRoles } from './shared/authorization';

export const modules = import.meta.glob('./**/*.ts');
type ConvexTestSchema = Parameters<typeof originalConvexTest>[0];
type ConvexTestModules = Parameters<typeof originalConvexTest>[1];

/**
 * A test instance that keeps its schema generic.
 *
 * `Awaited<ReturnType<typeof convexTest>>` erases the generics — they fall back to their
 * constraints, so `ctx.db` inside a `t.run` callback knows only the *system*
 * tables, and every `query('some_table')` or `.withIndex(...)` fails to typecheck.
 * Test files live inside `src/convex/`, so that failure also fails the Convex
 * push and withholds the whole deployment.
 *
 * Built from the real `schema`, which is what every ESL test passes to
 * `convexTest`. `DataModelFromSchemaDefinition` is what `TestConvex` computes
 * internally, so naming these two reproduces the real return type exactly.
 */
export type ConvexTestInstance = TestConvexForDataModelAndIdentity<
	DataModelFromSchemaDefinition<typeof schema>
>;

/**
 * Mocks the better-auth getAuthUser query for a test.
 * Pass null to simulate an unauthenticated caller.
 */
export function mockAuthUser(user: AuthenticatedUserLike | null) {
	vi.spyOn(authComponent, 'getAuthUser').mockResolvedValue(user as never);
}

/**
 * Seeds a users row and returns its Id.
 * Only authId is required; the rest default to a plain active teacher.
 */
export async function seedUser(
	t: Awaited<ReturnType<typeof convexTest>>,
	overrides: {
		authId: string;
		name?: string;
		role?: 'super' | 'admin' | 'teacher' | 'student';
		status?: 'pending' | 'active';
		departmentRoles?: DepartmentRoles;
	}
): Promise<Id<'users'>> {
	return t.run((ctx) =>
		ctx.db.insert('users', {
			authId: overrides.authId,
			name: overrides.name ?? 'Test User',
			role: overrides.role ?? 'teacher',
			status: overrides.status ?? 'active',
			...(overrides.departmentRoles ? { departmentRoles: overrides.departmentRoles } : {})
		})
	);
}

/**
 * Helper to create a student with a class in unit tests.
 * Creates the class first, then creates the student with that classId.
 *
 * Usage:
 *   const { classId, studentId } = await createStudentWithClass(t, {
 *     englishName: 'John Doe',
 *     chineseName: '張三',
 *     studentId: '7001001',
 *     grade: 7,
 *     classNum: '1',
 *     status: 'Enrolled'
 *   });
 */
export async function createStudentWithClass(
	t: Awaited<ReturnType<typeof convexTest>>,
	options: {
		englishName: string;
		chineseName: string;
		studentId: string;
		grade: number;
		classNum: string;
		status: 'Enrolled' | 'Not Enrolled';
		e2eTag?: string;
		note?: string;
	}
): Promise<{ classId: Id<'classes'>; studentId: Id<'students'> }> {
	const opts = options;

	const classId = await t.run(async (ctx) => {
		return await ctx.db.insert('classes', {
			grade: opts.grade,
			class: opts.classNum
		});
	});

	const studentIdResult = await t.run(async (ctx) => {
		return await ctx.db.insert('students', {
			englishName: opts.englishName,
			chineseName: opts.chineseName,
			studentId: opts.studentId,
			classId,
			status: opts.status,
			e2eTag: opts.e2eTag,
			note: opts.note || ''
		});
	});

	return { classId, studentId: studentIdResult };
}

/**
 * Seeds an ESL-department staff profile and, by default, signs them in.
 *
 * ESL rows live in their own tables behind `requireEslStaff`/`requireEslAdmin`
 * (#130). Tests that touch them need an identity carrying an `esl` department
 * assignment — a plain teacher falls back to International and is refused.
 *
 * Pass `signIn: false` to seed a second profile (e.g. a class teacher) without
 * displacing the identity the test is already acting as.
 */
export async function seedEslStaff(
	t: Awaited<ReturnType<typeof convexTest>>,
	overrides: {
		authId: string;
		name?: string;
		eslRole?: 'admin' | 'teacher';
		status?: 'pending' | 'active';
		signIn?: boolean;
	}
): Promise<Id<'users'>> {
	const authId = overrides.authId;
	const id = await seedUser(t, {
		authId,
		name: overrides.name,
		role: 'teacher',
		status: overrides.status ?? 'active',
		departmentRoles: { esl: overrides.eslRole ?? 'teacher' }
	});
	if (overrides.signIn !== false) {
		mockAuthUser({ authId });
	}
	return id;
}

/** Two ESL students used across the roster/transfer tests. */
export const ESL_ALICE = {
	englishName: 'Alice Chan',
	chineseName: '陳小美',
	schoolStudentId: '7001001',
	// The homeroom, as the school writes it — required by every write that knows
	// one, and stored as the bare number (ADR-0025).
	chineseClass: 'J101'
};

export const ESL_BOB = {
	englishName: 'Bob Lee',
	chineseName: '李大文',
	schoolStudentId: '8123456',
	chineseClass: 'J101'
};

/**
 * Deliberately not generic. `Awaited<ReturnType<typeof convexTest>>` instantiates
 * type parameters at their constraints, which would erase the real schema — so the
 * return type is pinned to {@link ConvexTestInstance} instead.
 */
export async function convexTest(
	schema: ConvexTestSchema,
	modules: ConvexTestModules
): Promise<ConvexTestInstance> {
	const t = originalConvexTest(schema, modules) as unknown as ConvexTestInstance;
	return {
		...t,
		mutation: t.mutation.bind(t),
		query: t.query.bind(t),
		run: t.run.bind(t)
	};
}

/** Seeds a roster-readiness signoff used by enrollment tests. */
export async function seedRosterReady(t: Awaited<ReturnType<typeof convexTest>>, year: string) {
	const confirmedBy = await seedUser(t, {
		authId: `test-admin-${year}`,
		name: 'Test Admin',
		role: 'admin'
	});
	await t.run(async (ctx) => {
		const existing = await ctx.db
			.query('esl_year_signoffs')
			.withIndex('by_year', (q) => q.eq('year', year))
			.first();
		if (!existing) {
			await ctx.db.insert('esl_year_signoffs', {
				year,
				confirmedAt: 1728000000000,
				confirmedBy
			});
		}
	});
}

export type BetterAuthUser = {
	id: string;
	email?: string;
	name?: string;
};

export type MockAuthAdapter = {
	findMany: ReturnType<typeof vi.fn>;
	findOne: ReturnType<typeof vi.fn>;
	create: ReturnType<typeof vi.fn>;
	deleteMany: ReturnType<typeof vi.fn>;
};

export function createMockAdapter(initialUsers: BetterAuthUser[] = []) {
	const users = [...initialUsers];
	const sessions: Array<{ userId: string; token: string }> = [];
	const accounts: Array<{ userId: string }> = [];

	const adapter: MockAuthAdapter = {
		findMany: vi.fn(async ({ model }: { model: string }) => {
			if (model === 'user') return users;
			return [];
		}),
		findOne: vi.fn(
			async ({
				model,
				where
			}: {
				model: string;
				where: Array<{ field: string; value: string }>;
			}) => {
				if (model !== 'user') return null;
				const id = where.find((w) => w.field === 'id')?.value;
				if (!id) return null;
				return users.find((u) => u.id === id) ?? null;
			}
		),
		create: vi.fn(async ({ model, data }: { model: string; data: Record<string, unknown> }) => {
			if (model === 'user') {
				const id = (data.id as string | undefined) ?? `u_${users.length + 1}`;
				const created = { id, email: data.email as string, name: data.name as string };
				users.push(created);
				return created;
			}
			if (model === 'session') {
				sessions.push({ userId: data.userId as string, token: data.token as string });
				return data;
			}
			if (model === 'account') {
				accounts.push({ userId: data.userId as string });
				return data;
			}
			return data;
		}),
		deleteMany: vi.fn(
			async ({
				model,
				where
			}: {
				model: string;
				where: Array<{ field: string; value: string }>;
			}) => {
				const first = where[0];
				if (!first) return;
				if (model === 'user' && first.field === 'id') {
					const idx = users.findIndex((u) => u.id === first.value);
					if (idx >= 0) users.splice(idx, 1);
				}
				if (model === 'session' && first.field === 'userId') {
					for (let i = sessions.length - 1; i >= 0; i--) {
						if (sessions[i].userId === first.value) sessions.splice(i, 1);
					}
				}
				if (model === 'account' && first.field === 'userId') {
					for (let i = accounts.length - 1; i >= 0; i--) {
						if (accounts[i].userId === first.value) accounts.splice(i, 1);
					}
				}
			}
		)
	};

	return { adapter, state: { users, sessions, accounts } };
}
