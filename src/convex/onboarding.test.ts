import { describe, it, expect, vi, afterEach } from 'vite-plus/test';
import { convexTest, modules, mockAuthUser, seedUser } from './test.setup';
import { api } from './_generated/api';
import schema from './schema';

describe('onboarding.ensureUserProfile', () => {
	afterEach(() => vi.restoreAllMocks());

	it('throws when not authenticated', async () => {
		const t = await convexTest(schema, modules);
		mockAuthUser(null);

		await expect(t.mutation(api.onboarding.ensureUserProfile, {})).rejects.toThrow(
			'Not authenticated'
		);
	});

	it('creates a pending teacher profile for a non-allowlisted school email', async () => {
		const t = await convexTest(schema, modules);
		mockAuthUser({
			authId: 'teacher-email@hwhs.tc.edu.tw',
			name: 'New Teacher',
			email: 'teacher-email@hwhs.tc.edu.tw'
		});

		const result = await t.mutation(api.onboarding.ensureUserProfile, {});

		expect(result).toEqual({
			created: true,
			role: 'teacher',
			status: 'pending',
			eslRole: undefined
		});

		const users = await t.run((ctx) => ctx.db.query('users').collect());
		expect(users).toHaveLength(1);
		expect(users[0]).toMatchObject({
			authId: 'teacher-email@hwhs.tc.edu.tw',
			role: 'teacher',
			status: 'pending',
			departmentRoles: { international: 'teacher' }
		});
		expect(users[0].departmentRoles?.esl).toBeUndefined();
		expect(typeof users[0].createdAt).toBe('number');
	});

	it('refuses to create a profile for a non-school email', async () => {
		const t = await convexTest(schema, modules);
		mockAuthUser({
			authId: 'intruder',
			name: 'Intruder',
			email: 'intruder@gmail.com'
		});

		await expect(t.mutation(api.onboarding.ensureUserProfile, {})).rejects.toThrow(
			'Not authenticated'
		);

		const users = await t.run((ctx) => ctx.db.query('users').collect());
		expect(users).toHaveLength(0);
	});

	it('creates an active super profile without ESL/International department slots for steve.stevechen@gmail.com', async () => {
		const t = await convexTest(schema, modules);
		mockAuthUser({
			authId: 'steve.stevechen@gmail.com',
			name: 'Steve',
			email: 'steve.stevechen@gmail.com'
		});

		const result = await t.mutation(api.onboarding.ensureUserProfile, {});

		expect(result).toEqual({
			created: true,
			role: 'super',
			status: 'active',
			eslRole: undefined
		});

		const users = await t.run((ctx) => ctx.db.query('users').collect());
		expect(users[0]).toMatchObject({
			role: 'super',
			status: 'active',
			departmentRoles: {}
		});
		expect(users[0].departmentRoles).toEqual({});
	});

	it('keeps departmentRoles empty on re-login for steve.stevechen@gmail.com instead of restoring ESL admin', async () => {
		const t = await convexTest(schema, modules);

		await t.run((ctx) =>
			ctx.db.insert('users', {
				authId: 'ba-dev-super',
				name: 'Old Steve',
				role: 'super',
				status: 'active',
				departmentRoles: { international: 'admin', esl: 'admin' }
			})
		);

		mockAuthUser({
			authId: 'ba-dev-super',
			name: 'Steve',
			email: 'steve.stevechen@gmail.com'
		});

		const result = await t.mutation(api.onboarding.ensureUserProfile, {});

		expect(result).toEqual({
			created: false,
			role: 'super',
			status: 'active',
			eslRole: undefined
		});

		const users = await t.run((ctx) => ctx.db.query('users').collect());
		expect(users[0]).toMatchObject({
			role: 'super',
			status: 'active'
		});
		expect(users[0].departmentRoles).toEqual({});
	});

	it('self-heals an existing user profile with the allowlisted role', async () => {
		const t = await convexTest(schema, modules);

		await t.run((ctx) =>
			ctx.db.insert('users', {
				authId: 'steve@hwhs.tc.edu.tw',
				name: 'Old Name',
				role: 'teacher',
				status: 'pending'
			})
		);

		mockAuthUser({
			authId: 'steve@hwhs.tc.edu.tw',
			name: 'Steve Updated',
			email: 'steve@hwhs.tc.edu.tw'
		});

		const result = await t.mutation(api.onboarding.ensureUserProfile, {});

		expect(result).toEqual({ created: false, role: 'admin', status: 'active', eslRole: 'admin' });

		const users = await t.run((ctx) => ctx.db.query('users').collect());
		expect(users[0]).toMatchObject({
			role: 'admin',
			status: 'active',
			departmentRoles: { international: 'admin', esl: 'admin' }
		});
	});

	it('preserves existing role, status, and departmentRoles for non-allowlisted staff', async () => {
		const t = await convexTest(schema, modules);

		await t.run((ctx) =>
			ctx.db.insert('users', {
				authId: 'esl-admin@hwhs.tc.edu.tw',
				name: 'Old Name',
				role: 'teacher',
				status: 'active',
				departmentRoles: { esl: 'admin' }
			})
		);

		mockAuthUser({
			authId: 'esl-admin@hwhs.tc.edu.tw',
			name: 'Updated Name',
			email: 'esl-admin@hwhs.tc.edu.tw'
		});

		const result = await t.mutation(api.onboarding.ensureUserProfile, {});

		expect(result).toEqual({
			created: false,
			role: 'teacher',
			status: 'active',
			eslRole: 'admin'
		});

		const users = await t.run((ctx) => ctx.db.query('users').collect());
		expect(users[0]).toMatchObject({
			name: 'Old Name',
			role: 'teacher',
			status: 'active',
			departmentRoles: { esl: 'admin' }
		});
		expect(users[0].departmentRoles?.international).toBeUndefined();
	});

	it('does not create a user profile for a student-domain email', async () => {
		const t = await convexTest(schema, modules);
		mockAuthUser({
			authId: 'student-1',
			name: 'Student One',
			email: 's888001@std.hwhs.tc.edu.tw'
		});

		const result = await t.mutation(api.onboarding.ensureUserProfile, {});

		expect(result).toEqual({ created: false, role: 'student', status: 'active' });

		const users = await t.run((ctx) => ctx.db.query('users').collect());
		expect(users).toHaveLength(0);
	});
});

describe('onboarding.createUserProfile', () => {
	afterEach(() => vi.restoreAllMocks());

	it('creates a new user profile', async () => {
		const t = await convexTest(schema, modules);

		const result = await t.mutation(api.onboarding.createUserProfile, {
			authId: 'new-user-auth'
		});

		expect(result).toEqual({ created: true });

		const users = await t.run((ctx) => ctx.db.query('users').collect());
		expect(users[0]).toMatchObject({ authId: 'new-user-auth', role: 'teacher', status: 'active' });
	});

	it('updates an existing user profile instead of duplicating', async () => {
		const t = await convexTest(schema, modules);

		const existingId = await t.run((ctx) =>
			ctx.db.insert('users', {
				authId: 'existing-auth',
				role: 'teacher',
				status: 'pending'
			})
		);

		const result = await t.mutation(api.onboarding.createUserProfile, {
			authId: 'existing-auth',
			role: 'admin',
			status: 'active'
		});

		expect(result).toEqual({ created: false });

		const users = await t.run((ctx) => ctx.db.query('users').collect());
		expect(users).toHaveLength(1);
		expect(users[0]._id).toEqual(existingId);
		expect(users[0]).toMatchObject({ role: 'admin', status: 'active' });
	});
});

describe('onboarding.updateUserName', () => {
	afterEach(() => vi.restoreAllMocks());

	it('creates a user when none exists and sets the name', async () => {
		const t = await convexTest(schema, modules);

		const result = await t.mutation(api.onboarding.updateUserName, {
			authId: 'name-user',
			name: 'Updated Name'
		});

		expect(result).toEqual({ created: true });

		const users = await t.run((ctx) => ctx.db.query('users').collect());
		expect(users[0]).toMatchObject({ authId: 'name-user', name: 'Updated Name' });
	});

	it('updates the name of an existing user', async () => {
		const t = await convexTest(schema, modules);

		const existingId = await t.run((ctx) =>
			ctx.db.insert('users', {
				authId: 'name-user-2',
				name: 'Old Name',
				role: 'teacher',
				status: 'active'
			})
		);

		const result = await t.mutation(api.onboarding.updateUserName, {
			authId: 'name-user-2',
			name: 'New Name'
		});

		expect(result).toEqual({ created: false });

		const users = await t.run((ctx) => ctx.db.query('users').collect());
		expect(users).toHaveLength(1);
		expect(users[0]._id).toEqual(existingId);
		expect(users[0].name).toBe('New Name');
	});
});

describe('onboarding.deleteAllUserProfiles', () => {
	afterEach(() => vi.restoreAllMocks());

	it('deletes all user profiles and reports the count', async () => {
		const t = await convexTest(schema, modules);

		await t.run((ctx) => ctx.db.insert('users', { role: 'teacher', status: 'active' }));
		await t.run((ctx) => ctx.db.insert('users', { role: 'admin', status: 'active' }));

		const result = await t.mutation(api.onboarding.deleteAllUserProfiles, {});

		expect(result).toEqual({ deleted: 2 });

		const users = await t.run((ctx) => ctx.db.query('users').collect());
		expect(users).toHaveLength(0);
	});
});

describe('onboarding.setMyRole bootstrap', () => {
	afterEach(() => vi.restoreAllMocks());

	it('rejects bootstrap for a non-allowlisted email', async () => {
		const t = await convexTest(schema, modules);

		await seedUser(t, { authId: 'teacher-1', role: 'teacher' });
		mockAuthUser({ authId: 'teacher-1', name: 'Teacher', email: 'teacher@hwhs.tc.edu.tw' });

		await expect(t.mutation(api.onboarding.setMyRole, { role: 'admin' })).rejects.toThrow(
			'Bootstrap is restricted to allowlisted owner emails.'
		);
	});

	it('rejects a non-privileged desired role during bootstrap', async () => {
		const t = await convexTest(schema, modules);

		await seedUser(t, { authId: 'teacher-1', role: 'teacher' });
		mockAuthUser({
			authId: 'teacher-1',
			name: 'Teacher',
			email: 'steve.stevechen@gmail.com'
		});

		await expect(t.mutation(api.onboarding.setMyRole, { role: 'teacher' })).rejects.toThrow(
			'Initial bootstrap role must be admin or super.'
		);
	});

	it('rejects bootstrap for an allowlisted teacher email', async () => {
		const t = await convexTest(schema, modules);

		await seedUser(t, { authId: 'teacher-1', role: 'teacher' });
		mockAuthUser({
			authId: 'teacher-1',
			name: 'Teacher',
			email: 'steve.homecook@gmail.com'
		});

		await expect(t.mutation(api.onboarding.setMyRole, { role: 'admin' })).rejects.toThrow(
			'This allowlisted user cannot bootstrap privileged roles.'
		);
	});

	it('rejects an admin allowlisted email from bootstrapping super', async () => {
		const t = await convexTest(schema, modules);

		await seedUser(t, { authId: 'teacher-1', role: 'teacher' });
		mockAuthUser({ authId: 'teacher-1', name: 'Teacher', email: 'steve@hwhs.tc.edu.tw' });

		await expect(t.mutation(api.onboarding.setMyRole, { role: 'super' })).rejects.toThrow(
			'This allowlisted user can bootstrap admin but not super.'
		);
	});

	it('bootstraps an allowlisted super email to super role', async () => {
		const t = await convexTest(schema, modules);

		const userId = await seedUser(t, { authId: 'teacher-1', role: 'teacher' });
		mockAuthUser({
			authId: 'teacher-1',
			name: 'Super Owner',
			email: 'steve.stevechen@gmail.com'
		});

		const result = await t.mutation(api.onboarding.setMyRole, {
			role: 'super',
			status: 'active'
		});

		expect(result).toEqual({ created: false, bootstrap: true });

		const user = await t.run((ctx) => ctx.db.get(userId));
		expect(user).toMatchObject({ role: 'super', status: 'active' });
	});

	it('bootstraps an allowlisted admin email to admin role', async () => {
		const t = await convexTest(schema, modules);

		const userId = await seedUser(t, { authId: 'teacher-1', role: 'teacher' });
		mockAuthUser({ authId: 'teacher-1', name: 'Admin Owner', email: 'steve@hwhs.tc.edu.tw' });

		const result = await t.mutation(api.onboarding.setMyRole, {
			role: 'admin',
			status: 'active'
		});

		expect(result).toEqual({ created: false, bootstrap: true });

		const user = await t.run((ctx) => ctx.db.get(userId));
		expect(user).toMatchObject({ role: 'admin', status: 'active' });
	});

	it('updates own role when a privileged user already exists', async () => {
		const t = await convexTest(schema, modules);

		// Another admin already exists, so bootstrap is not allowed
		await seedUser(t, { authId: 'existing-admin', role: 'admin' });
		const userId = await seedUser(t, { authId: 'teacher-1', role: 'teacher' });
		mockAuthUser({ authId: 'teacher-1', name: 'Teacher', email: 'teacher@hwhs.tc.edu.tw' });

		const result = await t.mutation(api.onboarding.setMyRole, {
			role: 'teacher',
			status: 'active'
		});

		expect(result).toEqual({ created: false });

		const user = await t.run((ctx) => ctx.db.get(userId));
		expect(user).toMatchObject({ role: 'teacher', status: 'active' });
	});
});
