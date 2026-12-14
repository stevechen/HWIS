import { env } from '$env/dynamic/private';
import { createConvexHttpClient } from '@mmailaender/convex-better-auth-svelte/sveltekit';
import { api } from '$convex/_generated/api';
import { isActiveEslStaff } from '$convex/shared/authorization';
import { isValidDriveFileId } from '$convex/shared/esl_student_photos';
import { getConvexUrlFromToken } from '$lib/server/convex-url';
import {
	fetchDriveStudentPhoto,
	getDrivePhotoAccessToken,
	isCachedActiveEslStaff
} from '$lib/server/drive-student-photo';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async (event) => {
	const fileId = event.params.fileId;
	if (!isValidDriveFileId(fileId)) {
		return new Response('Invalid photo file ID', { status: 400 });
	}

	const token = event.locals.token;
	if (!token) {
		return new Response('Unauthorized', { status: 401 });
	}

	const allowed = await isCachedActiveEslStaff(token, async () => {
		try {
			const convexUrl = await getConvexUrlFromToken(token, env.CONVEX_URL || env.PUBLIC_CONVEX_URL);
			const client = createConvexHttpClient({ token, convexUrl });
			const profile = await client.query(api.users.profile, {});
			return profile?.user ? isActiveEslStaff(profile.user) : false;
		} catch {
			return false;
		}
	});

	if (!allowed) {
		return new Response('Forbidden', { status: 403 });
	}

	const folderId = env.GOOGLE_DRIVE_STUDENT_PHOTOS_FOLDER_ID?.trim();
	if (!folderId || !isValidDriveFileId(folderId)) {
		return new Response('Student photo folder is not configured', { status: 503 });
	}

	let accessToken: string;
	try {
		accessToken = await getDrivePhotoAccessToken({
			GOOGLE_DRIVE_STUDENT_PHOTOS_FOLDER_ID: folderId,
			GOOGLE_SERVICE_ACCOUNT_EMAIL: env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
			GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY: env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY,
			GOOGLE_CLIENT_ID: env.GOOGLE_CLIENT_ID,
			GOOGLE_CLIENT_SECRET: env.GOOGLE_CLIENT_SECRET,
			GOOGLE_REFRESH_TOKEN: env.GOOGLE_REFRESH_TOKEN
		});
	} catch {
		return new Response('Google Drive credentials are not configured', { status: 503 });
	}

	const result = await fetchDriveStudentPhoto({
		fileId,
		allowedFolderId: folderId,
		accessToken
	});

	if (!result.ok) {
		return new Response(result.message, { status: result.status });
	}

	return new Response(result.body, {
		status: 200,
		headers: {
			'Content-Type': result.contentType,
			'Cache-Control': 'private, max-age=2592000, immutable',
			'X-Content-Type-Options': 'nosniff'
		}
	});
};
