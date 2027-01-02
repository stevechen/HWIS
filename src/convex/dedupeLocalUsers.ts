import { sensitiveAdminMutation } from './functions';

export const dedupe = sensitiveAdminMutation({
	args: {},
	handler: async (ctx) => {
		// quota-ok: admin one-off user deduplication script
		const allUsers = await ctx.db.query('users').collect();

		const byAuthId = new Map<string, (typeof allUsers)[0][]>();
		for (const user of allUsers) {
			const authId = user.authId;
			if (!authId) continue;
			const list = byAuthId.get(authId) ?? [];
			list.push(user);
			byAuthId.set(authId, list);
		}

		let deleted = 0;
		let kept = 0;
		for (const [, users] of byAuthId) {
			if (users.length <= 1) {
				kept++;
				continue;
			}
			users.sort((a, b) => a._creationTime - b._creationTime);
			kept++;
			for (const user of users.slice(1)) {
				await ctx.db.delete(user._id);
				deleted++;
			}
		}

		return { deleted, kept, totalUnique: byAuthId.size };
	}
});
