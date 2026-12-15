import { describe, it, expect, beforeEach, afterEach, vi } from 'vite-plus/test';
import { convexTest, modules, mockAuthUser, createMockAdapter } from './test.setup';
import { api, internal } from './_generated/api';
import schema from './schema';
import type { Id } from './_generated/dataModel';
import { setTestAuthRole } from './testAuth';
import { authComponent } from './auth';

describe('users.update', () => {
	it('updates user status to active', async () => {
		const t = await convexTest(schema, modules);

		const userId = await t.run(async (ctx) => {
			return await ctx.db.insert('users', {
				name: 'Test User',
				role: 'teacher',
				status: 'pending'
			});
		});

		await t.mutation(api.users.update, {
			id: userId as Id<'users'>,
			status: 'active'
		});

		const user = await t.run(async (ctx) => {
			return await ctx.db.get(userId as Id<'users'>);
		});

		expect(user?.status).toBe('active');
	});

	it('updates user role to admin', async () => {
		const t = await convexTest(schema, modules);

		const userId = await t.run(async (ctx) => {
			return await ctx.db.insert('users', {
				name: 'Teacher User',
				role: 'teacher',
				status: 'active'
			});
		});

		await t.mutation(api.users.update, {
			id: userId as Id<'users'>,
			role: 'admin'
		});

		const user = await t.run(async (ctx) => {
			return await ctx.db.get(userId as Id<'users'>);
		});

		expect(user?.role).toBe('admin');
	});
});

describe('users.update self-demotion guard', () => {
	afterEach(() => mockAuthUser(null));

	async function asAdmin(authId: string) {
		const t = await convexTest(schema, modules);
		const selfId = (await t.run(async (ctx) => {
			return await ctx.db.insert('users', {
				authId,
				name: 'Boss Admin',
				role: 'admin',
				status: 'active'
			});
		})) as Id<'users'>;
		mockAuthUser({ authId });
		return { t, selfId };
	}

	it('refuses an admin demoting their own role', async () => {
		const { t, selfId } = await asAdmin('boss');

		await expect(t.mutation(api.users.update, { id: selfId, role: 'teacher' })).rejects.toThrow(
			'You cannot change your own role'
		);

		const user = await t.run(async (ctx) => {
			return await ctx.db.get(selfId);
		});
		expect(user?.role).toBe('admin');
	});

	it('refuses an admin deactivating themselves', async () => {
		const { t, selfId } = await asAdmin('boss');

		await expect(t.mutation(api.users.update, { id: selfId, status: 'pending' })).rejects.toThrow(
			'You cannot change your own status'
		);

		const user = await t.run(async (ctx) => {
			return await ctx.db.get(selfId);
		});
		expect(user?.status).toBe('active');
	});

	it('allows an admin to re-save their own role unchanged', async () => {
		const { t, selfId } = await asAdmin('boss');

		await t.mutation(api.users.update, { id: selfId, role: 'admin', status: 'active' });

		const user = await t.run(async (ctx) => {
			return await ctx.db.get(selfId);
		});
		expect(user?.role).toBe('admin');
		expect(user?.status).toBe('active');
	});

	it('still lets an admin update another user', async () => {
		const { t } = await asAdmin('boss');
		const otherId = (await t.run(async (ctx) => {
			return await ctx.db.insert('users', {
				authId: 'other-teacher',
				name: 'Other Teacher',
				role: 'teacher',
				status: 'pending'
			});
		})) as Id<'users'>;

		await t.mutation(api.users.update, { id: otherId, role: 'admin', status: 'active' });

		const user = await t.run(async (ctx) => {
			return await ctx.db.get(otherId);
		});
		expect(user?.role).toBe('admin');
		expect(user?.status).toBe('active');
	});
});

describe('users.update audit', () => {
	afterEach(() => mockAuthUser(null));

	it('logs departmentRoles alongside role changes', async () => {
		const t = await convexTest(schema, modules);
		await t.run(async (ctx) => {
			return await ctx.db.insert('users', {
				authId: 'boss',
				name: 'Boss Admin',
				role: 'admin',
				status: 'active'
			});
		});
		const otherId = (await t.run(async (ctx) => {
			return await ctx.db.insert('users', {
				authId: 'hybrid-teacher',
				name: 'Hybrid Teacher',
				role: 'teacher',
				status: 'active',
				departmentRoles: { international: 'admin' }
			});
		})) as Id<'users'>;
		mockAuthUser({ authId: 'boss' });

		await t.mutation(api.users.update, { id: otherId, role: 'admin' });

		const entries = await t.run(async (ctx) => {
			return await ctx.db.query('audit_logs').collect();
		});
		const roleEntry = entries.find((entry) => entry.action === 'update_user_role');
		expect(roleEntry?.oldValue).toEqual({
			role: 'teacher',
			departmentRoles: { international: 'admin' }
		});
		expect(roleEntry?.newValue).toEqual({
			role: 'admin',
			departmentRoles: { international: 'admin' }
		});
	});

	it('omits departmentRoles for slot-less rows', async () => {
		const t = await convexTest(schema, modules);
		await t.run(async (ctx) => {
			return await ctx.db.insert('users', {
				authId: 'boss',
				name: 'Boss Admin',
				role: 'admin',
				status: 'active'
			});
		});
		const otherId = (await t.run(async (ctx) => {
			return await ctx.db.insert('users', {
				authId: 'plain-teacher',
				name: 'Plain Teacher',
				role: 'teacher',
				status: 'active'
			});
		})) as Id<'users'>;
		mockAuthUser({ authId: 'boss' });

		await t.mutation(api.users.update, { id: otherId, role: 'admin' });

		const entries = await t.run(async (ctx) => {
			return await ctx.db.query('audit_logs').collect();
		});
		const roleEntry = entries.find((entry) => entry.action === 'update_user_role');
		expect(roleEntry?.oldValue).toEqual({ role: 'teacher' });
		expect(roleEntry?.newValue).toEqual({ role: 'admin' });
	});
});

describe('users.normalizeStaffNames', () => {
	it('normalizes existing staff names without changing student names or IDs', async () => {
		const t = await convexTest(schema, modules);
		const ids = await t.run(async (ctx) => ({
			teacherId: await ctx.db.insert('users', {
				authId: 'mixed-name',
				name: '  Amy 王  Smith  ',
				role: 'teacher',
				status: 'active'
			}),
			studentId: await ctx.db.insert('users', {
				authId: 'student-name',
				name: '學生 王',
				role: 'student',
				status: 'active'
			})
		}));

		await t.mutation(api.users.normalizeStaffNames, {});

		const users = await t.run((ctx) => ctx.db.query('users').collect());
		expect(users.find((user) => user._id === ids.teacherId)?.name).toBe('Amy Smith');
		expect(users.find((user) => user._id === ids.studentId)?.name).toBe('學生 王');
	});
});

describe('users.update access-removal / restore timestamps', () => {
	it('stamps deactivatedAt when an active user is moved to pending', async () => {
		const t = await convexTest(schema, modules);

		const userId = await t.run(async (ctx) => {
			return await ctx.db.insert('users', {
				name: 'Active Teacher',
				role: 'teacher',
				status: 'active'
			});
		});

		await t.mutation(api.users.update, {
			id: userId as Id<'users'>,
			status: 'pending'
		});

		const user = await t.run(async (ctx) => {
			return await ctx.db.get(userId as Id<'users'>);
		});

		expect(user?.status).toBe('pending');
		expect(typeof user?.deactivatedAt).toBe('number');
	});

	it('clears deactivatedAt when a pending user is restored to active', async () => {
		const t = await convexTest(schema, modules);

		const userId = await t.run(async (ctx) => {
			return await ctx.db.insert('users', {
				name: 'Deactivated Teacher',
				role: 'teacher',
				status: 'pending',
				deactivatedAt: 12345
			});
		});

		await t.mutation(api.users.update, {
			id: userId as Id<'users'>,
			status: 'active'
		});

		const user = await t.run(async (ctx) => {
			return await ctx.db.get(userId as Id<'users'>);
		});

		expect(user?.status).toBe('active');
		expect(user?.deactivatedAt).toBeUndefined();
	});

	it('does not stamp deactivatedAt for a role-only update', async () => {
		const t = await convexTest(schema, modules);

		const userId = await t.run(async (ctx) => {
			return await ctx.db.insert('users', {
				name: 'Active Teacher',
				role: 'teacher',
				status: 'active'
			});
		});

		await t.mutation(api.users.update, {
			id: userId as Id<'users'>,
			role: 'admin'
		});

		const user = await t.run(async (ctx) => {
			return await ctx.db.get(userId as Id<'users'>);
		});

		expect(user?.deactivatedAt).toBeUndefined();
	});

	it('syncs departmentRoles.international on promote and demote without dropping esl', async () => {
		const t = await convexTest(schema, modules);

		const hybridId = await t.run(async (ctx) => {
			return await ctx.db.insert('users', {
				name: 'Hybrid Staff',
				role: 'teacher',
				status: 'active',
				departmentRoles: { international: 'teacher', esl: 'teacher' }
			});
		});

		await t.mutation(api.users.update, {
			id: hybridId as Id<'users'>,
			role: 'admin'
		});
		let user = await t.run((ctx) => ctx.db.get(hybridId));
		expect(user?.role).toBe('admin');
		expect(user?.departmentRoles).toEqual({ international: 'admin', esl: 'teacher' });

		await t.mutation(api.users.update, {
			id: hybridId as Id<'users'>,
			role: 'teacher'
		});
		user = await t.run((ctx) => ctx.db.get(hybridId));
		expect(user?.role).toBe('teacher');
		expect(user?.departmentRoles).toEqual({ international: 'teacher', esl: 'teacher' });
	});

	it('hides active ESL-only staff from users.list and users.getTeachers', async () => {
		const t = await convexTest(schema, modules);

		await t.run(async (ctx) => {
			await ctx.db.insert('users', {
				name: 'International Teacher',
				role: 'teacher',
				status: 'active',
				departmentRoles: { international: 'teacher' }
			});
			await ctx.db.insert('users', {
				name: 'ESL Only Teacher',
				role: 'teacher',
				status: 'active',
				departmentRoles: { esl: 'teacher' }
			});
		});

		const listed = await t.query(api.users.list, {});
		expect(listed.map((u) => u.name)).toContain('International Teacher');
		expect(listed.map((u) => u.name)).not.toContain('ESL Only Teacher');

		const teachers = await t.query(api.users.getTeachers, {});
		expect(teachers.map((u) => u.name)).toContain('International Teacher');
		expect(teachers.map((u) => u.name)).not.toContain('ESL Only Teacher');
	});
});

describe('users.getTeachers & users.list for non-assignable accounts', () => {
	afterEach(() => vi.restoreAllMocks());

	it('excludes steve.stevechen@gmail.com from users.getTeachers (opaque authId and direct email) while keeping other super, steve@hwhs.tc.edu.tw, steve.homecook@gmail.com, and visibility in users.list', async () => {
		const t = await convexTest(schema, modules);
		const mock = createMockAdapter([
			{ id: 'BaDevSuper_CaseSensitive', email: 'steve.stevechen@gmail.com', name: 'Dev Super' },
			{ id: 'ba-school-super', email: 'steve@hwhs.tc.edu.tw', name: 'School Super' },
			{ id: 'ba-homecook', email: 'steve.homecook@gmail.com', name: 'Homecook Teacher' }
		]);
		vi.spyOn(authComponent, 'adapter').mockImplementation(() => {
			return (() => Promise.resolve(mock.adapter)) as never;
		});

		const opaqueSuperId = await t.run((ctx) =>
			ctx.db.insert('users', {
				authId: 'BaDevSuper_CaseSensitive',
				name: 'Dev Super',
				role: 'super',
				status: 'active',
				departmentRoles: {}
			})
		);
		const directSuperId = await t.run((ctx) =>
			ctx.db.insert('users', {
				authId: 'steve.stevechen@gmail.com',
				name: 'Dev Super Direct',
				role: 'super',
				status: 'active'
			})
		);
		const schoolSuperId = await t.run((ctx) =>
			ctx.db.insert('users', {
				authId: 'ba-school-super',
				name: 'School Super',
				role: 'super',
				status: 'active'
			})
		);
		const homecookId = await t.run((ctx) =>
			ctx.db.insert('users', {
				authId: 'ba-homecook',
				name: 'Homecook Teacher',
				role: 'teacher',
				status: 'active',
				departmentRoles: { international: 'teacher' }
			})
		);

		const teachers = await t.query(api.users.getTeachers, {});
		expect(teachers.some((u) => u._id === opaqueSuperId)).toBe(false);
		expect(teachers.some((u) => u._id === directSuperId)).toBe(false);
		expect(teachers.some((u) => u._id === schoolSuperId)).toBe(true);
		expect(teachers.some((u) => u._id === homecookId)).toBe(true);

		const listed = await t.query(api.users.list, {});
		expect(listed.some((u) => u._id === opaqueSuperId)).toBe(true);
		expect(listed.some((u) => u._id === directSuperId)).toBe(true);
	});
});

describe('users.setRoleByEmail', () => {
	it('sets user role by authId (email)', async () => {
		const t = await convexTest(schema, modules);

		await t.run(async (ctx) => {
			await ctx.db.insert('users', {
				authId: 'findme@example.com',
				name: 'Find Me User',
				role: 'teacher',
				status: 'active'
			});
		});

		await t.mutation(api.users.setRoleByEmail, {
			email: 'findme@example.com',
			role: 'admin'
		});

		const users = await t.run(async (ctx) => {
			return await ctx.db.query('users').collect();
		});

		const updatedUser = users.find((u) => u.authId === 'findme@example.com');
		expect(updatedUser?.role).toBe('admin');
	});

	it('throws error when user not found by email', async () => {
		const t = await convexTest(schema, modules);

		await expect(async () => {
			await t.mutation(api.users.setRoleByEmail, {
				email: 'nonexistent@example.com',
				role: 'admin'
			});
		}).rejects.toThrowError('User not found for email: nonexistent@example.com');
	});
});

describe('Role promotion constraint - super role requires super user', () => {
	describe('Admin user attempts', () => {
		it('admin cannot promote teacher to super', async () => {
			const t = await convexTest(schema, modules);

			// Create a teacher user
			const teacherId = await t.run(async (ctx) => {
				return await ctx.db.insert('users', {
					name: 'Teacher User',
					role: 'teacher',
					status: 'active'
				});
			});

			// Attempt to promote teacher to super as admin (default test token is admin)
			await expect(async () => {
				await t.mutation(api.users.update, {
					id: teacherId as Id<'users'>,
					role: 'super'
				});
			}).rejects.toThrowError('Forbidden: Super role required');
		});

		it('admin cannot promote admin to super', async () => {
			const t = await convexTest(schema, modules);

			// Create another admin user
			const adminId = await t.run(async (ctx) => {
				return await ctx.db.insert('users', {
					name: 'Another Admin',
					role: 'admin',
					status: 'active'
				});
			});

			// Attempt to promote admin to super as admin (default test token is admin)
			await expect(async () => {
				await t.mutation(api.users.update, {
					id: adminId as Id<'users'>,
					role: 'super'
				});
			}).rejects.toThrowError('Forbidden: Super role required');
		});

		it('admin can still promote teacher to admin', async () => {
			const t = await convexTest(schema, modules);

			// Create a teacher user
			const teacherId = await t.run(async (ctx) => {
				return await ctx.db.insert('users', {
					name: 'Teacher User',
					role: 'teacher',
					status: 'active'
				});
			});

			// Promote teacher to admin as admin (should succeed)
			await t.mutation(api.users.update, {
				id: teacherId as Id<'users'>,
				role: 'admin'
			});

			const user = await t.run(async (ctx) => {
				return await ctx.db.get(teacherId as Id<'users'>);
			});

			expect(user?.role).toBe('admin');
		});

		it('admin can demote admin to teacher', async () => {
			const t = await convexTest(schema, modules);

			// Create an admin user
			const adminId = await t.run(async (ctx) => {
				return await ctx.db.insert('users', {
					name: 'Admin To Demote',
					role: 'admin',
					status: 'active'
				});
			});

			// Demote admin to teacher as admin (should succeed)
			await t.mutation(api.users.update, {
				id: adminId as Id<'users'>,
				role: 'teacher'
			});

			const user = await t.run(async (ctx) => {
				return await ctx.db.get(adminId as Id<'users'>);
			});

			expect(user?.role).toBe('teacher');
		});
	});

	describe('Super user attempts', () => {
		beforeEach(() => setTestAuthRole('super'));
		afterEach(() => setTestAuthRole('admin'));

		it('super can promote teacher to super', async () => {
			const t = await convexTest(schema, modules);

			// Create a teacher user
			const teacherId = await t.run(async (ctx) => {
				return await ctx.db.insert('users', {
					name: 'Teacher User',
					role: 'teacher',
					status: 'active'
				});
			});

			// Promote teacher to super as super user
			await t.mutation(api.users.update, {
				id: teacherId as Id<'users'>,
				role: 'super'
			});

			const user = await t.run(async (ctx) => {
				return await ctx.db.get(teacherId as Id<'users'>);
			});

			expect(user?.role).toBe('super');
		});

		it('super can promote admin to super', async () => {
			const t = await convexTest(schema, modules);

			// Create an admin user
			const adminId = await t.run(async (ctx) => {
				return await ctx.db.insert('users', {
					name: 'Admin User',
					role: 'admin',
					status: 'active'
				});
			});

			// Promote admin to super as super user
			await t.mutation(api.users.update, {
				id: adminId as Id<'users'>,
				role: 'super'
			});

			const user = await t.run(async (ctx) => {
				return await ctx.db.get(adminId as Id<'users'>);
			});

			expect(user?.role).toBe('super');
		});
	});
});

describe('users.list', () => {
	it('includes email and image from Better Auth when available', async () => {
		const t = await convexTest(schema, modules);

		const adapterMock = {
			findMany: vi.fn().mockResolvedValue([
				{
					id: 'ba-teacher-1',
					email: 'teacher@hwhs.tc.edu.tw',
					name: 'Test Teacher',
					image: 'https://lh3.googleusercontent.com/photo.jpg'
				}
			])
		};

		vi.spyOn(authComponent, 'adapter').mockImplementation(() => {
			return (() => Promise.resolve(adapterMock)) as never;
		});

		await t.run(async (ctx) => {
			await ctx.db.insert('users', {
				authId: 'ba-teacher-1',
				name: 'Test Teacher',
				role: 'teacher',
				status: 'active'
			});
		});

		const users = await t.query(api.users.list, {});
		const user = users.find((u: { name?: string }) => u.name === 'Test Teacher');
		expect(user).toBeDefined();
		expect(user?.email).toBe('teacher@hwhs.tc.edu.tw');
		expect(user?.image).toBe('https://lh3.googleusercontent.com/photo.jpg');

		vi.restoreAllMocks();
	});

	it('returns undefined email/image when Better Auth user is not found', async () => {
		const t = await convexTest(schema, modules);

		const adapterMock = {
			findMany: vi.fn().mockResolvedValue([])
		};

		vi.spyOn(authComponent, 'adapter').mockImplementation(() => {
			return (() => Promise.resolve(adapterMock)) as never;
		});

		await t.run(async (ctx) => {
			await ctx.db.insert('users', {
				authId: 'orphan-auth-id',
				name: 'Orphan User',
				role: 'teacher',
				status: 'active'
			});
		});

		const users = await t.query(api.users.list, {});
		const user = users.find((u: { name?: string }) => u.name === 'Orphan User');
		expect(user).toBeDefined();
		expect(user?.email).toBeUndefined();
		expect(user?.image).toBeUndefined();

		vi.restoreAllMocks();
	});

	it('sorts users by name with CJK characters stripped from the sort key', async () => {
		const t = await convexTest(schema, modules);

		vi.spyOn(authComponent, 'adapter').mockImplementation(() => {
			const adapterMock = { findMany: vi.fn().mockResolvedValue([]) };
			return (() => Promise.resolve(adapterMock)) as never;
		});

		await t.run(async (ctx) => {
			await ctx.db.insert('users', {
				authId: 'z-user',
				name: 'Zoe Zhang 張',
				role: 'teacher',
				status: 'active'
			});
			await ctx.db.insert('users', {
				authId: 'a-user',
				name: 'Amy Wang 王',
				role: 'teacher',
				status: 'active'
			});
		});

		const users = await t.query(api.users.list, {});
		expect(users.map((u: { name?: string }) => u.name)).toEqual(['Amy Wang', 'Zoe Zhang']);

		vi.restoreAllMocks();
	});

	it('does not include students in the list', async () => {
		const t = await convexTest(schema, modules);

		vi.spyOn(authComponent, 'adapter').mockImplementation(() => {
			const adapterMock = { findMany: vi.fn().mockResolvedValue([]) };
			return (() => Promise.resolve(adapterMock)) as never;
		});

		await t.run(async (ctx) => {
			await ctx.db.insert('users', {
				authId: 'teacher-1',
				name: 'Teacher One',
				role: 'teacher',
				status: 'active'
			});
			await ctx.db.insert('users', {
				authId: 'student-1',
				name: 'Student One',
				role: 'student',
				status: 'active'
			});
		});

		const users = await t.query(api.users.list, {});
		expect(users).toHaveLength(1);
		expect(users[0]?.role).toBe('teacher');

		vi.restoreAllMocks();
	});

	it('resolves email when authId is stored as a bare email (BA id differs from authId)', async () => {
		const t = await convexTest(schema, modules);

		// BA user has its own Convex-generated id; the app's `authId` was written
		// as the bare email (the #57 regression). Only the email-keyed lookup resolves it.
		const adapterMock = {
			findMany: vi.fn().mockResolvedValue([
				{
					id: 'ba-generated-id-xyz',
					email: 'staff@hwis.test',
					name: 'Staff Member',
					image: 'https://lh3.googleusercontent.com/staff.jpg'
				}
			])
		};

		vi.spyOn(authComponent, 'adapter').mockImplementation(() => {
			return (() => Promise.resolve(adapterMock)) as never;
		});

		await t.run(async (ctx) => {
			await ctx.db.insert('users', {
				authId: 'staff@hwis.test',
				name: 'Staff Member',
				role: 'teacher',
				status: 'active'
			});
		});

		const users = await t.query(api.users.list, {});
		const user = users.find((u: { name?: string }) => u.name === 'Staff Member');
		expect(user).toBeDefined();
		expect(user?.authId).toBe('staff@hwis.test');
		expect(user?.email).toBe('staff@hwis.test');
		expect(user?.image).toBe('https://lh3.googleusercontent.com/staff.jpg');

		vi.restoreAllMocks();
	});
});

describe('users.getPendingCount', () => {
	it('returns 0 when there are no pending users', async () => {
		const t = await convexTest(schema, modules);

		await t.run(async (ctx) => {
			await ctx.db.insert('users', {
				authId: 'active-teacher',
				name: 'Active Teacher',
				role: 'teacher',
				status: 'active'
			});
		});

		const count = await t.query(api.users.getPendingCount, {});
		expect(count).toBe(0);
	});

	it('counts only new pending staff registrations and ignores deactivated accounts and students', async () => {
		const t = await convexTest(schema, modules);

		await t.run(async (ctx) => {
			// New pending teacher (should count)
			await ctx.db.insert('users', {
				authId: 'new-teacher-1',
				name: 'New Teacher 1',
				role: 'teacher',
				status: 'pending'
			});
			// Another new pending staff (should count)
			await ctx.db.insert('users', {
				authId: 'new-teacher-2',
				name: 'New Teacher 2',
				status: 'pending'
			});
			// Deactivated teacher (should not count)
			await ctx.db.insert('users', {
				authId: 'deactivated-teacher',
				name: 'Deactivated Teacher',
				role: 'teacher',
				status: 'pending',
				deactivatedAt: Date.now() - 100000
			});
			// Pending student (should not count)
			await ctx.db.insert('users', {
				authId: 'student-pending',
				name: 'Student Pending',
				role: 'student',
				status: 'pending'
			});
			// Active teacher (should not count)
			await ctx.db.insert('users', {
				authId: 'active-teacher',
				name: 'Active Teacher',
				role: 'teacher',
				status: 'active'
			});
		});

		const count = await t.query(api.users.getPendingCount, {});
		expect(count).toBe(2);
	});

	it('returns 0 when pending users are only deactivated staff or students', async () => {
		const t = await convexTest(schema, modules);

		await t.run(async (ctx) => {
			await ctx.db.insert('users', {
				authId: 'deactivated-staff',
				name: 'Deactivated Staff',
				role: 'teacher',
				status: 'pending',
				deactivatedAt: Date.now() - 50000
			});
			await ctx.db.insert('users', {
				authId: 'pending-student',
				name: 'Pending Student',
				role: 'student',
				status: 'pending'
			});
		});

		const count = await t.query(api.users.getPendingCount, {});
		expect(count).toBe(0);
	});
});

describe('users.seedPendingUser', () => {
	it('creates a new pending teacher and increases getPendingCount', async () => {
		const t = await convexTest(schema, modules);

		const result = await t.mutation(api.users.seedPendingUser, { name: 'Test New Teacher' });
		expect(result.success).toBe(true);
		expect(result.name).toBe('Test New Teacher');

		const count = await t.query(api.users.getPendingCount, {});
		expect(count).toBe(1);
	});
});

describe('users.deleteUserAfter5Years', () => {
	afterEach(() => {
		setTestAuthRole('admin');
		vi.restoreAllMocks();
	});

	it('deletes a user disabled for more than 5 years', async () => {
		setTestAuthRole('super');
		const t = await convexTest(schema, modules);
		const fiveYearsAndOneDay = 5 * 365.25 * 24 * 60 * 60 * 1000 + 86400000;

		const userId = await t.run(async (ctx) => {
			return await ctx.db.insert('users', {
				authId: 'old-deleted-teacher',
				name: 'Old Deleted Teacher',
				role: 'teacher',
				status: 'pending',
				deactivatedAt: Date.now() - fiveYearsAndOneDay
			});
		});

		await t.mutation(api.users.deleteUserAfter5Years, { userId });

		const user = await t.run(async (ctx) => ctx.db.get(userId));
		expect(user).toBeNull();
	});

	it('rejects deletion of a user disabled for less than 5 years', async () => {
		setTestAuthRole('super');
		const t = await convexTest(schema, modules);

		const userId = await t.run(async (ctx) => {
			return await ctx.db.insert('users', {
				authId: 'recent-deleted-teacher',
				name: 'Recent Deleted Teacher',
				role: 'teacher',
				status: 'pending',
				deactivatedAt: Date.now() - 1000
			});
		});

		await expect(t.mutation(api.users.deleteUserAfter5Years, { userId })).rejects.toThrow(
			/5 years/
		);
	});

	it('rejects deletion of a non-disabled user', async () => {
		setTestAuthRole('super');
		const t = await convexTest(schema, modules);

		const userId = await t.run(async (ctx) => {
			return await ctx.db.insert('users', {
				authId: 'active-teacher',
				name: 'Active Teacher',
				role: 'teacher',
				status: 'active'
			});
		});

		await expect(t.mutation(api.users.deleteUserAfter5Years, { userId })).rejects.toThrow(
			/not disabled/
		);
	});

	it('rejects deletion by non-super admin', async () => {
		const t = await convexTest(schema, modules);
		setTestAuthRole('admin');

		const userId = await t.run(async (ctx) => {
			return await ctx.db.insert('users', {
				authId: 'old-teacher',
				name: 'Old Teacher',
				role: 'teacher',
				status: 'pending',
				deactivatedAt: Date.now() - 5 * 365.25 * 24 * 60 * 60 * 1000 - 1
			});
		});

		await expect(t.mutation(api.users.deleteUserAfter5Years, { userId })).rejects.toThrow(
			/Forbidden: Super role required/
		);
	});
});

describe('users.unassignNonAssignableTeachers', () => {
	afterEach(() => vi.restoreAllMocks());

	it('idempotently clears ESL and homeroom class assignments only for non-assignable accounts', async () => {
		const t = await convexTest(schema, modules);
		const mock = createMockAdapter([
			{ id: 'BaDevSuper_CaseSensitive', email: 'steve.stevechen@gmail.com', name: 'Dev Super' },
			{ id: 'ba-school-super', email: 'steve@hwhs.tc.edu.tw', name: 'School Super' }
		]);
		vi.spyOn(authComponent, 'adapter').mockImplementation(() => {
			return (() => Promise.resolve(mock.adapter)) as never;
		});

		const {
			devSuperEslClassId,
			devSuperHomeroomClassId,
			schoolSuperEslClassId,
			teacherHomeroomClassId,
			schoolSuperId,
			teacherId
		} = await t.run(async (ctx) => {
			const devSuperId = await ctx.db.insert('users', {
				authId: 'BaDevSuper_CaseSensitive',
				name: 'Dev Super',
				role: 'super',
				status: 'active',
				departmentRoles: {}
			});
			const schoolSuper = await ctx.db.insert('users', {
				authId: 'ba-school-super',
				name: 'School Super',
				role: 'super',
				status: 'active'
			});
			const teacher = await ctx.db.insert('users', {
				authId: 'regular-teacher',
				name: 'Regular Teacher',
				role: 'teacher',
				status: 'active'
			});

			const cohortId = await ctx.db.insert('esl_cohorts', {
				year: '2026-2027',
				grade: 7,
				level: 'Basic',
				classNumber: '1',
				status: 'active',
				createdAt: Date.now()
			});

			const devEsl = await ctx.db.insert('esl_classes', {
				cohortId,
				type: 'CLIL',
				name: 'G7 Basic 1 CLIL',
				teacherId: devSuperId,
				status: 'active',
				createdAt: Date.now()
			});
			const schoolEsl = await ctx.db.insert('esl_classes', {
				cohortId,
				type: 'Comm',
				name: 'G7 Basic 1 Comm',
				teacherId: schoolSuper,
				status: 'active',
				createdAt: Date.now()
			});

			const devHomeroom = await ctx.db.insert('classes', {
				grade: 7,
				class: '1',
				homeroomTeacherId: devSuperId
			});
			const teacherHomeroom = await ctx.db.insert('classes', {
				grade: 7,
				class: '2',
				homeroomTeacherId: teacher
			});

			return {
				devSuperEslClassId: devEsl,
				devSuperHomeroomClassId: devHomeroom,
				schoolSuperEslClassId: schoolEsl,
				teacherHomeroomClassId: teacherHomeroom,
				schoolSuperId: schoolSuper,
				teacherId: teacher
			};
		});

		const firstRun = await t.mutation(internal.users.unassignNonAssignableTeachers, {});
		expect(firstRun).toEqual({
			matchedUsers: 1,
			eslClassesCleared: 1,
			homeroomClassesCleared: 1
		});

		const afterFirst = await t.run(async (ctx) => ({
			devEsl: await ctx.db.get(devSuperEslClassId),
			devHomeroom: await ctx.db.get(devSuperHomeroomClassId),
			schoolEsl: await ctx.db.get(schoolSuperEslClassId),
			teacherHomeroom: await ctx.db.get(teacherHomeroomClassId)
		}));

		expect(afterFirst.devEsl?.teacherId).toBeUndefined();
		expect(afterFirst.devHomeroom?.homeroomTeacherId).toBeUndefined();
		expect(afterFirst.schoolEsl?.teacherId).toBe(schoolSuperId);
		expect(afterFirst.teacherHomeroom?.homeroomTeacherId).toBe(teacherId);

		const secondRun = await t.mutation(internal.users.unassignNonAssignableTeachers, {});
		expect(secondRun).toEqual({
			matchedUsers: 1,
			eslClassesCleared: 0,
			homeroomClassesCleared: 0
		});
	});
});
