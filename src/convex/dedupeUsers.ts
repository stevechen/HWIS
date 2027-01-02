import { getAuthAdapter } from './auth';
import { sensitiveAdminMutation } from './functions';
import type { Id } from './_generated/dataModel';

type User = {
	_id: Id<'users'>;
	authId: string;
	_creationTime: number;
};

type BAUser = {
	id: string;
	email?: string;
};

export const dedupeUsers = sensitiveAdminMutation({
	args: {},
	handler: async (ctx) => {
		const adapter = await getAuthAdapter(ctx);

		const baUsers = (await adapter.findMany({ model: 'user', where: [] })) as BAUser[];

		// quota-ok: admin one-off user deduplication script
		const allUsers = (await ctx.db.query('users').collect()) as User[];

		const usersByAuthId = new Map<string, User[]>();
		for (const user of allUsers) {
			const existing = usersByAuthId.get(user.authId) || [];
			existing.push(user);
			usersByAuthId.set(user.authId, existing);
		}

		let deleted = 0;
		for (const [, usersList] of usersByAuthId) {
			if (usersList.length <= 1) continue;

			usersList.sort((a: User, b: User) => b._creationTime - a._creationTime);
			usersList.shift();

			for (const user of usersList) {
				await ctx.db.delete(user._id);
				deleted++;
			}
		}

		for (const u of baUsers) {
			if (u.email && (u.email.includes('test') || u.email.includes('hwis.test'))) {
				await adapter.deleteMany({ model: 'session', where: [{ field: 'userId', value: u.id }] });
				await adapter.deleteMany({ model: 'account', where: [{ field: 'userId', value: u.id }] });
				await adapter.deleteMany({ model: 'user', where: [{ field: 'id', value: u.id }] });
			}
		}

		return { deleted };
	}
});
