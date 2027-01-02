import { getAuthAdapter } from './auth';
import { sensitiveAdminMutation } from './functions';

export const clearJwks = sensitiveAdminMutation({
	args: {},
	handler: async (ctx) => {
		const adapter = await getAuthAdapter(ctx);

		const jwks = await adapter.findMany({
			model: 'jwks',
			where: []
		});

		if (jwks.length === 0) {
			return { message: 'No JWKS entries to clear.', cleared: 0 };
		}

		await adapter.deleteMany({
			model: 'jwks',
			where: []
		});

		return { message: `Cleared ${jwks.length} JWKS entries.`, cleared: jwks.length };
	}
});
