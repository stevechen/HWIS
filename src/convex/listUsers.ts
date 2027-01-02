import { getAuthAdapter } from './auth';
import { sensitiveAdminQuery } from './functions';

type BetterAuthUser = {
	_id?: string;
	id?: string;
	email?: string;
	name?: string;
};

export const listAllBAUsers = sensitiveAdminQuery({
	args: {},
	handler: async (ctx) => {
		const adapter = await getAuthAdapter(ctx);

		const users = (await adapter.findMany({ model: 'user', where: [] })) as BetterAuthUser[];
		return users.map((u) => ({
			id: u._id || u.id,
			email: u.email,
			name: u.name
		}));
	}
});
