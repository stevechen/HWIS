import { httpRouter } from 'convex/server';
import { httpAction } from './_generated/server';
import { internal } from './_generated/api';
import { authComponent, createAuth } from './auth';

const http = httpRouter();

authComponent.registerRoutes(http, createAuth);

function extractBearerToken(req: Request): string | null {
	const authHeader = req.headers.get('authorization')?.trim() ?? '';
	const match = authHeader.match(/^Bearer\s+(.+)$/i);
	const token = match?.[1]?.trim();
	return token || null;
}

function jsonResponse(
	payload: unknown,
	status: number,
	extraHeaders?: Record<string, string>
): Response {
	return new Response(JSON.stringify(payload), {
		status,
		headers: {
			'Content-Type': 'application/json',
			...extraHeaders
		}
	});
}

function matchesImageMagicBytes(bytes: Uint8Array, mediaType: 'image/jpeg' | 'image/png'): boolean {
	if (mediaType === 'image/png') {
		return (
			bytes.length >= 8 &&
			bytes[0] === 0x89 &&
			bytes[1] === 0x50 &&
			bytes[2] === 0x4e &&
			bytes[3] === 0x47 &&
			bytes[4] === 0x0d &&
			bytes[5] === 0x0a &&
			bytes[6] === 0x1a &&
			bytes[7] === 0x0a
		);
	}
	return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

const MAX_URL_THUMBNAIL_UPLOAD_BYTES = 2 * 1024 * 1024;

/**
 * Read-only playlist media manifest for the Raspberry Pi local media sync daemon.
 * Authenticated strictly via `Authorization: Bearer <displayToken>`.
 */
http.route({
	path: '/api/display/manifest',
	method: 'GET',
	handler: httpAction(async (ctx, req) => {
		const displayToken = extractBearerToken(req);
		if (!displayToken) {
			return jsonResponse({ error: 'Unauthorized' }, 401);
		}

		const manifest = await ctx.runQuery(internal.slideshow.getManifestForDisplay, {
			displayToken
		});
		if (!manifest) {
			return jsonResponse({ error: 'Unauthorized' }, 401);
		}

		return jsonResponse(manifest, 200, { 'Cache-Control': 'no-store' });
	})
});

/**
 * Accepts a 1920x1080 Chromium screenshot thumbnail uploaded by a paired Raspberry Pi 5
 * for a Web URL slide referenced by that display's active manifest.
 */
http.route({
	path: '/api/display/url-thumbnail',
	method: 'POST',
	handler: httpAction(async (ctx, req) => {
		const displayToken = extractBearerToken(req);
		if (!displayToken) {
			return jsonResponse({ error: 'Unauthorized' }, 401);
		}

		const rawUrlId = req.headers.get('x-slideshow-url-id')?.trim();
		if (!rawUrlId) {
			return jsonResponse({ error: 'Missing X-Slideshow-Url-Id header' }, 400);
		}

		const contentType = req.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
		if (contentType !== 'image/jpeg' && contentType !== 'image/png') {
			return jsonResponse({ error: 'Content-Type must be image/jpeg or image/png' }, 415);
		}

		const contentLengthHeader = Number(req.headers.get('content-length') ?? '0');
		if (
			Number.isFinite(contentLengthHeader) &&
			contentLengthHeader > MAX_URL_THUMBNAIL_UPLOAD_BYTES
		) {
			return jsonResponse({ error: 'Thumbnail exceeds 2MB limit' }, 413);
		}

		const authCheck = await ctx.runQuery(internal.slideshow.getUrlForDisplayThumbnailUpload, {
			displayToken,
			urlId: rawUrlId
		});
		if (!authCheck.allowed || !authCheck.urlId) {
			return jsonResponse({ error: 'Forbidden' }, 403);
		}

		const rawBytes = new Uint8Array(await req.arrayBuffer());
		if (rawBytes.byteLength === 0) {
			return jsonResponse({ error: 'Empty image payload' }, 400);
		}
		if (rawBytes.byteLength > MAX_URL_THUMBNAIL_UPLOAD_BYTES) {
			return jsonResponse({ error: 'Thumbnail exceeds 2MB limit' }, 413);
		}
		if (!matchesImageMagicBytes(rawBytes, contentType)) {
			return jsonResponse({ error: 'Invalid image signature' }, 400);
		}

		const rawExpected = req.headers.get('x-slideshow-url-updated-at')?.trim();
		const parsedExpected = rawExpected ? Number(rawExpected) : Number.NaN;
		const expectedUpdatedAt = Number.isFinite(parsedExpected)
			? parsedExpected
			: authCheck.updatedAt;

		const storageId = await ctx.storage.store(new Blob([rawBytes], { type: contentType }));
		const result = await ctx.runMutation(internal.slideshow.saveUrlThumbnailInternal, {
			urlId: authCheck.urlId,
			storageId,
			source: 'pi_snapshot',
			...(expectedUpdatedAt !== undefined ? { expectedUpdatedAt } : {})
		});

		return jsonResponse({ ok: true, saved: result.saved }, 200, { 'Cache-Control': 'no-store' });
	})
});

export default http;
