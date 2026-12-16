import { mutation } from './_generated/server';
import { authComponent, requireAdminForSensitiveOperation } from './auth';
import { resetRollupsToEmptyInDb, scheduleImmediateRefreshIfReady } from './board_rollups';

type BetterAuthUser = {
	id: string;
	email?: string;
};

export const resetDatabase = mutation({
	args: {},
	handler: async (ctx) => {
		await requireAdminForSensitiveOperation(ctx);
		const adapter = await authComponent.adapter(ctx)({
			user: { fields: undefined }
		});

		// Get all Better Auth users
		const adapterUsers = (await adapter.findMany({
			model: 'user',
			where: []
		})) as BetterAuthUser[];

		// Delete test users (@hwis.test emails)
		let deletedUsers = 0;
		for (const user of adapterUsers) {
			if (user.email && (user.email.includes('hwis.test') || user.email.includes('test'))) {
				await adapter.deleteMany({
					model: 'session',
					where: [{ field: 'userId', value: user.id }]
				});
				await adapter.deleteMany({
					model: 'account',
					where: [{ field: 'userId', value: user.id }]
				});
				await adapter.deleteMany({ model: 'user', where: [{ field: 'id', value: user.id }] });
				deletedUsers++;
			}
		}

		// Delete all Convex users table entries except real users
		const allUsers = await ctx.db.query('users').collect();
		let deletedConvexUsers = 0;
		for (const user of allUsers) {
			const existingUser = adapterUsers.find((u) => u.id === user.authId);
			if (!existingUser) {
				await ctx.db.delete(user._id);
				deletedConvexUsers++;
			}
		}

		// Delete all students
		const students = await ctx.db.query('students').collect();
		for (const s of students) {
			await ctx.db.delete(s._id);
		}

		// Delete all evaluations
		const evaluations = await ctx.db.query('evaluations').collect();
		for (const e of evaluations) {
			await ctx.db.delete(e._id);
		}
		await resetRollupsToEmptyInDb(ctx.db);

		// Delete all audit logs
		const auditLogs = await ctx.db.query('audit_logs').collect();
		for (const a of auditLogs) {
			await ctx.db.delete(a._id);
		}

		// Delete all point categories so reseeding is idempotent.
		const existingCategories = await ctx.db.query('point_categories').collect();
		for (const cat of existingCategories) {
			await ctx.db.delete(cat._id);
		}

		// Re-seed default categories
		const categoryNames = [
			'Responsibility',
			'Excellence',
			'Service',
			'Persistence',
			'Enthusiasm',
			'Collaboration',
			'Timeliness'
		];
		for (const name of categoryNames) {
			await ctx.db.insert('point_categories', {
				name
			});
		}

		// Re-seed default students
		// First create classes for each grade
		const classMap: Record<number, import('./_generated/dataModel').Id<'classes'>> = {};
		for (const grade of [9, 10, 11, 12]) {
			const classId = await ctx.db.insert('classes', {
				grade,
				class: '1'
			});
			classMap[grade] = classId;
		}

		const defaultStudents = [
			{
				englishName: 'Alice Smith',
				chineseName: '史艾莉',
				studentId: 'S1001',
				status: 'Enrolled' as const,
				classId: classMap[9]
			},
			{
				englishName: 'Bob Jones',
				chineseName: '張博博',
				studentId: 'S1002',
				status: 'Enrolled' as const,
				classId: classMap[10]
			},
			{
				englishName: 'Charlie Brown',
				chineseName: '布查理',
				studentId: 'S1003',
				status: 'Enrolled' as const,
				classId: classMap[11]
			},
			{
				englishName: 'David Wilson',
				chineseName: '魏大維',
				studentId: 'S1004',
				status: 'Not Enrolled' as const,
				classId: classMap[12]
			},
			{
				englishName: 'Eve Davis',
				chineseName: '戴伊芙',
				studentId: 'S1005',
				status: 'Not Enrolled' as const,
				classId: classMap[9]
			}
		];
		for (const student of defaultStudents) {
			await ctx.db.insert('students', { ...student, note: '' });
		}

		await scheduleImmediateRefreshIfReady(ctx);

		return {
			message: 'Database reset complete',
			deletedUsers,
			deletedConvexUsers,
			categoriesSeeded: categoryNames.length,
			studentsSeeded: defaultStudents.length
		};
	}
});
