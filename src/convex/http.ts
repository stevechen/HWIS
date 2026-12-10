import { httpRouter } from 'convex/server';
import { httpAction } from './_generated/server';
import { internal } from './_generated/api';
import { authComponent, createAuth } from './auth';

const http = httpRouter();

authComponent.registerRoutes(http, createAuth);

/**
 * Read-only playlist media manifest for the Raspberry Pi local media sync daemon.
 * Authenticated strictly via `Authorization: Bearer <displayToken>`.
 */
http.route({
	path: '/api/display/manifest',
	method: 'GET',
	handler: httpAction(async (ctx, req) => {
		const authHeader = req.headers.get('authorization')?.trim() ?? '';
		const match = authHeader.match(/^Bearer\s+(.+)$/i);
		const displayToken = match?.[1]?.trim();
		if (!displayToken) {
			return new Response(JSON.stringify({ error: 'Unauthorized' }), {
				status: 401,
				headers: { 'Content-Type': 'application/json' }
			});
		}

		const manifest = await ctx.runQuery(internal.slideshow.getManifestForDisplay, {
			displayToken
		});
		if (!manifest) {
			return new Response(JSON.stringify({ error: 'Unauthorized' }), {
				status: 401,
				headers: { 'Content-Type': 'application/json' }
			});
		}

		return new Response(JSON.stringify(manifest), {
			status: 200,
			headers: {
				'Content-Type': 'application/json',
				'Cache-Control': 'no-store'
			}
		});
	})
});

export default http;
