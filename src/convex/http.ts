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
const MAX_POWER_STATUS_BODY_BYTES = 8192;

type PowerStatusPayload = {
	reportedPower: 'on' | 'standby' | 'unknown';
	cecAvailable: boolean;
	cecAdapter?: string;
	cecError?: string;
	daemonVersion?: number;
	lastCommandId?: string;
	lastCommandStatus?: 'pending' | 'succeeded' | 'failed' | 'timed_out';
	lastCommandError?: string;
};

type PowerStatusParseResult =
	| { ok: true; payload: PowerStatusPayload }
	| { ok: false; error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parsePowerStatusJson(rawText: string): PowerStatusParseResult {
	let parsed: unknown;
	try {
		parsed = JSON.parse(rawText);
	} catch {
		return { ok: false, error: 'Invalid JSON body' };
	}
	if (!isRecord(parsed)) {
		return { ok: false, error: 'JSON body must be an object' };
	}

	let reportedPower: 'on' | 'standby' | 'unknown';
	if (
		parsed.reportedPower === 'on' ||
		parsed.reportedPower === 'standby' ||
		parsed.reportedPower === 'unknown'
	) {
		reportedPower = parsed.reportedPower;
	} else {
		return { ok: false, error: 'reportedPower must be on, standby, or unknown' };
	}

	if (typeof parsed.cecAvailable !== 'boolean') {
		return { ok: false, error: 'cecAvailable must be a boolean' };
	}

	const optionalStrings: Array<'cecAdapter' | 'cecError' | 'lastCommandId' | 'lastCommandError'> = [
		'cecAdapter',
		'cecError',
		'lastCommandId',
		'lastCommandError'
	];
	const stringFields: Partial<
		Pick<PowerStatusPayload, 'cecAdapter' | 'cecError' | 'lastCommandId' | 'lastCommandError'>
	> = {};
	for (const field of optionalStrings) {
		const value = parsed[field];
		if (value === undefined) continue;
		if (typeof value !== 'string') {
			return { ok: false, error: `${field} must be a string` };
		}
		stringFields[field] = value;
	}

	let daemonVersion: number | undefined;
	if (parsed.daemonVersion !== undefined) {
		if (typeof parsed.daemonVersion !== 'number' || !Number.isFinite(parsed.daemonVersion)) {
			return { ok: false, error: 'daemonVersion must be a finite number' };
		}
		daemonVersion = parsed.daemonVersion;
	}

	let lastCommandStatus: PowerStatusPayload['lastCommandStatus'];
	if (parsed.lastCommandStatus !== undefined) {
		if (
			parsed.lastCommandStatus === 'pending' ||
			parsed.lastCommandStatus === 'succeeded' ||
			parsed.lastCommandStatus === 'failed' ||
			parsed.lastCommandStatus === 'timed_out'
		) {
			lastCommandStatus = parsed.lastCommandStatus;
		} else {
			return {
				ok: false,
				error: 'lastCommandStatus must be pending, succeeded, failed, or timed_out'
			};
		}
	}

	return {
		ok: true,
		payload: {
			reportedPower,
			cecAvailable: parsed.cecAvailable,
			...stringFields,
			...(daemonVersion !== undefined ? { daemonVersion } : {}),
			...(lastCommandStatus !== undefined ? { lastCommandStatus } : {})
		}
	};
}

/**
 * Paired Raspberry Pi reports real HDMI-CEC power state, CEC diagnostics, daemon
 * version, and command acknowledgement. Refreshes the display's heartbeat so
 * headless Pis stay online while status writes remain isolated (ADR-0021).
 */
http.route({
	path: '/api/display/power-status',
	method: 'POST',
	handler: httpAction(async (ctx, req) => {
		const displayToken = extractBearerToken(req);
		if (!displayToken) {
			return jsonResponse({ error: 'Unauthorized' }, 401);
		}

		const contentLengthHeader = req.headers.get('content-length');
		if (contentLengthHeader !== null) {
			const contentLength = Number(contentLengthHeader);
			if (Number.isFinite(contentLength) && contentLength > MAX_POWER_STATUS_BODY_BYTES) {
				return jsonResponse({ error: 'Status payload exceeds 8192 bytes' }, 413);
			}
		}

		const rawBytes = new Uint8Array(await req.arrayBuffer());
		if (rawBytes.byteLength > MAX_POWER_STATUS_BODY_BYTES) {
			return jsonResponse({ error: 'Status payload exceeds 8192 bytes' }, 413);
		}
		if (rawBytes.byteLength === 0) {
			return jsonResponse({ error: 'Empty status payload' }, 400);
		}

		const rawText = new TextDecoder().decode(rawBytes);
		const parsed = parsePowerStatusJson(rawText);
		if (!parsed.ok) {
			return jsonResponse({ error: parsed.error }, 400);
		}

		const result = await ctx.runMutation(internal.displayPower.reportPowerStatusInternal, {
			displayToken,
			...parsed.payload
		});
		if (!result.ok) {
			return jsonResponse({ error: 'Unauthorized' }, 401);
		}

		return jsonResponse({ ok: true }, 200, { 'Cache-Control': 'no-store' });
	})
});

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
