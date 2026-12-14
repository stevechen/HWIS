import { createHash } from 'node:crypto';
import { JWT } from 'google-auth-library';
import { resolveDriveCredential } from '$convex/shared/drive_backup_target';
import { isValidDriveFileId, resizeDriveThumbnailLink } from '$convex/shared/esl_student_photos';

const DRIVE_READONLY_SCOPES = ['https://www.googleapis.com/auth/drive.readonly'];
const TOKEN_TTL_MS = 50 * 60 * 1000;
const STAFF_AUTH_TTL_MS = 60 * 1000;
const MAX_AUTH_CACHE_ENTRIES = 128;

type CachedAccessToken = {
	cacheKey: string;
	token: string;
	expiresAt: number;
};

type CachedAuthDecision = {
	allowed: boolean;
	expiresAt: number;
};

let cachedDriveToken: CachedAccessToken | null = null;
const staffAuthCache = new Map<string, CachedAuthDecision>();

export function clearDrivePhotoServerCaches() {
	cachedDriveToken = null;
	staffAuthCache.clear();
}

export function hashAuthToken(token: string): string {
	return createHash('sha256').update(token).digest('hex');
}

export async function isCachedActiveEslStaff(
	token: string,
	verify: () => Promise<boolean>,
	now = Date.now()
): Promise<boolean> {
	const key = hashAuthToken(token);
	const cached = staffAuthCache.get(key);
	if (cached && cached.expiresAt > now) {
		return cached.allowed;
	}

	const allowed = await verify();
	if (staffAuthCache.size >= MAX_AUTH_CACHE_ENTRIES) {
		staffAuthCache.clear();
	}
	staffAuthCache.set(key, {
		allowed,
		expiresAt: now + STAFF_AUTH_TTL_MS
	});
	return allowed;
}

export type DrivePhotoEnv = {
	GOOGLE_DRIVE_STUDENT_PHOTOS_FOLDER_ID?: string;
	GOOGLE_SERVICE_ACCOUNT_EMAIL?: string;
	GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY?: string;
	GOOGLE_CLIENT_ID?: string;
	GOOGLE_CLIENT_SECRET?: string;
	GOOGLE_REFRESH_TOKEN?: string;
};

export async function getDrivePhotoAccessToken(
	driveEnv: DrivePhotoEnv,
	fetchFn: typeof fetch = fetch,
	now = Date.now()
): Promise<string> {
	const credential = resolveDriveCredential(driveEnv);
	if (!credential) {
		throw new Error('Missing Google Drive credentials for student photos.');
	}

	const cacheKey =
		credential.kind === 'service_account'
			? `sa:${credential.email}`
			: `oauth:${credential.clientId}`;

	if (
		cachedDriveToken &&
		cachedDriveToken.cacheKey === cacheKey &&
		cachedDriveToken.expiresAt > now
	) {
		return cachedDriveToken.token;
	}

	let token: string | undefined;
	if (credential.kind === 'service_account') {
		const auth = new JWT({
			email: credential.email,
			key: credential.privateKey,
			scopes: DRIVE_READONLY_SCOPES
		});
		await auth.authorize();
		const result = await auth.getAccessToken();
		token = typeof result === 'string' ? result : (result?.token ?? undefined);
	} else {
		const response = await fetchFn('https://oauth2.googleapis.com/token', {
			method: 'POST',
			headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
			body: new URLSearchParams({
				client_id: credential.clientId,
				client_secret: credential.clientSecret,
				refresh_token: credential.refreshToken,
				grant_type: 'refresh_token'
			})
		});
		const data = (await response.json()) as { access_token?: string };
		token = data.access_token;
	}

	if (!token) {
		throw new Error('Failed to acquire Google Drive access token.');
	}

	cachedDriveToken = {
		cacheKey,
		token,
		expiresAt: now + TOKEN_TTL_MS
	};
	return token;
}

export type FetchDriveStudentPhotoResult =
	| { ok: true; body: ArrayBuffer; contentType: string }
	| { ok: false; status: number; message: string };

type DriveFileMetadata = {
	id?: string;
	mimeType?: string;
	parents?: string[];
	thumbnailLink?: string;
	trashed?: boolean;
};

/**
 * Fetch a student photo thumbnail from Google Drive, strictly enforcing that
 * the requested file resides inside `allowedFolderId` and has an `image/*`
 * MIME type.
 */
export async function fetchDriveStudentPhoto(options: {
	fileId: string;
	allowedFolderId: string;
	accessToken: string;
	fetchFn?: typeof fetch;
}): Promise<FetchDriveStudentPhotoResult> {
	const { fileId, allowedFolderId, accessToken } = options;
	const fetchFn = options.fetchFn ?? fetch;

	if (!isValidDriveFileId(fileId)) {
		return { ok: false, status: 400, message: 'Invalid photo file ID' };
	}

	const metaUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=id,mimeType,parents,thumbnailLink,trashed&supportsAllDrives=true`;
	const metaResponse = await fetchFn(metaUrl, {
		headers: { Authorization: `Bearer ${accessToken}` }
	});

	if (metaResponse.status === 404 || metaResponse.status === 403) {
		return { ok: false, status: 404, message: 'Photo not found' };
	}
	if (!metaResponse.ok) {
		return { ok: false, status: 502, message: 'Unable to read photo metadata from Drive' };
	}

	const meta = (await metaResponse.json()) as DriveFileMetadata;
	const inAllowedFolder = Array.isArray(meta.parents) && meta.parents.includes(allowedFolderId);
	const isImage = typeof meta.mimeType === 'string' && meta.mimeType.startsWith('image/');

	if (meta.trashed || !inAllowedFolder || !isImage) {
		return { ok: false, status: 404, message: 'Photo not found' };
	}

	// Prefer Drive's compact resized thumbnail (~10-15 KB) to keep bandwidth tiny.
	if (meta.thumbnailLink) {
		const thumbUrl = resizeDriveThumbnailLink(meta.thumbnailLink, 240);
		const thumbResponse = await fetchFn(thumbUrl, {
			headers: { Authorization: `Bearer ${accessToken}` }
		});
		if (thumbResponse.ok) {
			const headerType = thumbResponse.headers.get('content-type') ?? '';
			const contentType = headerType.startsWith('image/')
				? headerType
				: (meta.mimeType ?? 'image/jpeg');
			return {
				ok: true,
				body: await thumbResponse.arrayBuffer(),
				contentType
			};
		}
	}

	// Fallback to the full image file if Drive has not generated a thumbnailLink yet.
	const mediaUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`;
	const mediaResponse = await fetchFn(mediaUrl, {
		headers: { Authorization: `Bearer ${accessToken}` }
	});
	if (!mediaResponse.ok) {
		return {
			ok: false,
			status: mediaResponse.status === 404 ? 404 : 502,
			message: 'Unable to download photo from Drive'
		};
	}

	const mediaType = mediaResponse.headers.get('content-type') ?? '';
	const contentType = mediaType.startsWith('image/') ? mediaType : (meta.mimeType ?? 'image/jpeg');
	return {
		ok: true,
		body: await mediaResponse.arrayBuffer(),
		contentType
	};
}
