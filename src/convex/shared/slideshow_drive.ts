export const DRIVE_READONLY_SCOPES = ['https://www.googleapis.com/auth/drive.readonly'];

export type MediaKind = 'image' | 'video';

const SUPPORTED_IMAGE_MIMES = new Set([
	'image/jpeg',
	'image/png',
	'image/webp',
	'image/gif',
	'image/avif'
]);

const SUPPORTED_VIDEO_MIMES = new Set(['video/mp4', 'video/webm', 'video/quicktime']);

export function classifyMediaMimeType(mimeType: string): MediaKind | null {
	const normalized = mimeType.trim().toLowerCase();
	if (SUPPORTED_IMAGE_MIMES.has(normalized)) return 'image';
	if (SUPPORTED_VIDEO_MIMES.has(normalized)) return 'video';
	return null;
}

const BARE_FOLDER_ID_RE = /^[A-Za-z0-9_-]{10,128}$/;

/**
 * Extracts a Google Drive folder ID from either a full Drive folder URL or a
 * bare folder ID. Returns null when the input cannot be parsed cleanly.
 */
export function parseDriveFolderId(raw: string): string | null {
	const trimmed = raw.trim();
	if (!trimmed) return null;

	if (BARE_FOLDER_ID_RE.test(trimmed)) {
		return trimmed;
	}

	let url: URL;
	try {
		url = new URL(trimmed);
	} catch {
		return null;
	}

	if (url.hostname !== 'drive.google.com') {
		return null;
	}

	const folderMatch = url.pathname.match(/\/folders\/([A-Za-z0-9_-]{10,128})/);
	if (folderMatch) {
		return folderMatch[1];
	}

	const idParam = url.searchParams.get('id')?.trim();
	if (idParam && BARE_FOLDER_ID_RE.test(idParam)) {
		return idParam;
	}

	return null;
}

export type MediaDriveCredential = {
	email: string;
	privateKey: string;
};

function cleanEnvValue(value?: string): string | undefined {
	const trimmed = value?.trim();
	if (!trimmed) return undefined;
	if (
		(trimmed.startsWith('"') && trimmed.endsWith('"')) ||
		(trimmed.startsWith("'") && trimmed.endsWith("'"))
	) {
		const unwrapped = trimmed.slice(1, -1).trim();
		return unwrapped || undefined;
	}
	return trimmed;
}

function normalizePrivateKey(key: string): string {
	return key.includes('\\n') ? key.replace(/\\n/g, '\n') : key;
}

/**
 * Resolves the dedicated read-only TV media service account credentials.
 * Deliberately ignores `GOOGLE_SERVICE_ACCOUNT_*` (used by Drive archive backups)
 * so the lobby TV pipeline stays isolated from school backups.
 */
export function resolveMediaDriveCredential(env: {
	GOOGLE_TV_MEDIA_SERVICE_ACCOUNT_EMAIL?: string;
	GOOGLE_TV_MEDIA_SERVICE_ACCOUNT_PRIVATE_KEY?: string;
}): MediaDriveCredential | null {
	const email = cleanEnvValue(env.GOOGLE_TV_MEDIA_SERVICE_ACCOUNT_EMAIL);
	const privateKey = cleanEnvValue(env.GOOGLE_TV_MEDIA_SERVICE_ACCOUNT_PRIVATE_KEY);
	if (!email || !privateKey) return null;
	return { email, privateKey: normalizePrivateKey(privateKey) };
}

export function describeMissingMediaDriveCredential(env: {
	GOOGLE_TV_MEDIA_SERVICE_ACCOUNT_EMAIL?: string;
	GOOGLE_TV_MEDIA_SERVICE_ACCOUNT_PRIVATE_KEY?: string;
}): string {
	if (cleanEnvValue(env.GOOGLE_TV_MEDIA_SERVICE_ACCOUNT_EMAIL)) {
		return 'Missing TV media Google Drive credentials: GOOGLE_TV_MEDIA_SERVICE_ACCOUNT_EMAIL is set but GOOGLE_TV_MEDIA_SERVICE_ACCOUNT_PRIVATE_KEY is empty.';
	}
	return 'Missing TV media Google Drive credentials: configure GOOGLE_TV_MEDIA_SERVICE_ACCOUNT_EMAIL and GOOGLE_TV_MEDIA_SERVICE_ACCOUNT_PRIVATE_KEY (separate from backup credentials).';
}

export function formatMediaShareGuidance(serviceAccountEmail?: string): string {
	const account = serviceAccountEmail?.trim() || 'the hwis-tv-media service account';
	return `Cannot access the Google Drive folder. Verify the folder ID is correct and share the folder as Viewer with ${account}.`;
}

export function formatBytes(bytes: number): string {
	if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
	if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
	return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
