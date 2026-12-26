import { env } from '$env/dynamic/private';
import { matchesIfNoneMatch, parseByteRange } from '$lib/server/brawl-arena-assets';
import {
	readPrivateClassroomAsset,
	resolveAllowedClassroomAssetPath
} from '$lib/server/classroom-assets';
import { verifyActiveEslStaffToken } from '$lib/server/esl-staff-auth';
import type { RequestEvent, RequestHandler } from './$types';

const NO_STORE_HEADERS = {
	'Cache-Control': 'no-store',
	'X-Content-Type-Options': 'nosniff'
} as const;

async function handleAssetRequest(event: RequestEvent, isHead: boolean): Promise<Response> {
	// Auth first so unauthenticated callers cannot probe which filenames exist.
	const token = event.locals.token;
	if (!token) {
		return new Response('Unauthorized', { status: 401, headers: NO_STORE_HEADERS });
	}

	const allowed = await verifyActiveEslStaffToken(token, env.CONVEX_URL || env.PUBLIC_CONVEX_URL);
	if (!allowed) {
		return new Response('Forbidden', { status: 403, headers: NO_STORE_HEADERS });
	}

	const resolved = resolveAllowedClassroomAssetPath(event.params.path ?? '');
	if (!resolved) {
		return new Response('Not found', { status: 404, headers: NO_STORE_HEADERS });
	}

	let asset;
	try {
		asset = await readPrivateClassroomAsset(resolved.relativePath);
	} catch {
		return new Response('Not found', { status: 404, headers: NO_STORE_HEADERS });
	}

	const baseHeaders: Record<string, string> = {
		'Content-Type': resolved.contentType,
		'Cache-Control': 'private, max-age=2592000, immutable',
		Vary: 'Cookie',
		'Accept-Ranges': 'bytes',
		ETag: asset.etag,
		'X-Content-Type-Options': 'nosniff',
		'Cross-Origin-Resource-Policy': 'same-origin'
	};

	if (matchesIfNoneMatch(event.request.headers.get('if-none-match'), asset.etag)) {
		return new Response(null, { status: 304, headers: baseHeaders });
	}

	const total = asset.bytes.byteLength;
	const range = parseByteRange(event.request.headers.get('range'), total);
	if (range === 'unsatisfiable') {
		return new Response(null, {
			status: 416,
			headers: {
				'Content-Range': `bytes */${total}`,
				...NO_STORE_HEADERS
			}
		});
	}

	if (range) {
		const chunkLength = range.end - range.start + 1;
		const chunk = asset.bytes.slice(range.start, range.end + 1);
		return new Response(isHead ? null : chunk, {
			status: 206,
			headers: {
				...baseHeaders,
				'Content-Range': `bytes ${range.start}-${range.end}/${total}`,
				'Content-Length': String(chunkLength)
			}
		});
	}

	return new Response(isHead ? null : asset.bytes, {
		status: 200,
		headers: {
			...baseHeaders,
			'Content-Length': String(total)
		}
	});
}

export const GET: RequestHandler = (event) => handleAssetRequest(event, false);
export const HEAD: RequestHandler = (event) => handleAssetRequest(event, true);
