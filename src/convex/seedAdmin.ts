import { sensitiveAdminMutation } from './functions';

export const seedAllUsersAsAdmin = sensitiveAdminMutation({
	args: {},
	handler: async (ctx) => {
		// quota-ok: admin one-off seed script on small users table
		const allUsers = await ctx.db.query('users').collect();

		for (const user of allUsers) {
			await ctx.db.patch(user._id, {
				role: 'admin',
				status: 'active'
			});
		}

		return {
			message: `Updated ${allUsers.length} users`,
			users: allUsers.map((u) => ({
				id: u._id,
				role: 'admin',
				status: 'active'
			}))
		};
	}
});
