'use node';

import { action } from './_generated/server';
import { api, internal } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { JWT } from 'google-auth-library';
import { canAccessAdminArea, type AccessSubject } from './shared/authorization';
import {
	classifyMediaMimeType,
	describeMissingMediaDriveCredential,
	DRIVE_READONLY_SCOPES,
	formatMediaShareGuidance,
	resolveMediaDriveCredential
} from './shared/slideshow_drive';

function readEnv(key: string): string | undefined {
	const value = process.env[key]?.trim();
	return value ? value : undefined;
}

type DriveListFile = {
	id?: string;
	name?: string;
	mimeType?: string;
	size?: string;
	modifiedTime?: string;
	md5Checksum?: string;
	thumbnailLink?: string;
};

async function getMediaAccessToken(email: string, privateKey: string): Promise<string> {
	const auth = new JWT({
		email,
		key: privateKey,
		scopes: DRIVE_READONLY_SCOPES
	});
	await auth.authorize();
	const result = await auth.getAccessToken();
	const token = typeof result === 'string' ? result : result?.token;
	if (!token) {
		throw new Error('Failed to obtain Google Drive access token for TV media service account.');
	}
	return token;
}

/**
 * Admin-triggered sync of the school Google Drive folder into `slideshow_media`.
 * Uses the dedicated read-only `hwis-tv-media` service account and never polls on a cron.
 */
export const syncFolder = action({
	args: {},
	handler: async (
		ctx
	): Promise<{ syncedCount: number; skippedCount: number; syncedAt: number }> => {
		const profile = (await ctx.runQuery(api.users.profile, {})) as {
			user: AccessSubject | null;
		};
		if (!profile?.user || !canAccessAdminArea(profile.user)) {
			throw new Error('Forbidden: Admin or super role required');
		}

		const folderId: string | null = await ctx.runQuery(
			internal.slideshow.getDriveFolderIdInternal,
			{}
		);
		if (!folderId) {
			throw new Error('Configure a Google Drive folder URL or ID before syncing.');
		}

		const mediaEnv = {
			GOOGLE_TV_MEDIA_SERVICE_ACCOUNT_EMAIL: readEnv('GOOGLE_TV_MEDIA_SERVICE_ACCOUNT_EMAIL'),
			GOOGLE_TV_MEDIA_SERVICE_ACCOUNT_PRIVATE_KEY: readEnv(
				'GOOGLE_TV_MEDIA_SERVICE_ACCOUNT_PRIVATE_KEY'
			)
		};
		const credential = resolveMediaDriveCredential(mediaEnv);
		if (!credential) {
			throw new Error(describeMissingMediaDriveCredential(mediaEnv));
		}

		const accessToken = await getMediaAccessToken(credential.email, credential.privateKey);
		const headers = { Authorization: `Bearer ${accessToken}` };

		// Verify folder existence and permissions first so an unshared folder reports
		// clear sharing guidance instead of silently looking empty.
		const folderMetaUrl =
			`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(folderId)}` +
			'?fields=id,name,mimeType,trashed&supportsAllDrives=true&includeItemsFromAllDrives=true';
		const folderRes = await fetch(folderMetaUrl, { headers });
		if (folderRes.status === 403 || folderRes.status === 404) {
			throw new Error(formatMediaShareGuidance(credential.email));
		}
		if (!folderRes.ok) {
			throw new Error(`Google Drive folder check failed (HTTP ${folderRes.status}).`);
		}
		const folderMeta = (await folderRes.json()) as { mimeType?: string; trashed?: boolean };
		if (folderMeta.trashed || folderMeta.mimeType !== 'application/vnd.google-apps.folder') {
			throw new Error('The configured Google Drive ID is not an active folder.');
		}

		const query = `'${folderId}' in parents and trashed = false`;
		const files: DriveListFile[] = [];
		let pageToken: string | undefined;
		const MAX_PAGES = 5;
		for (let pageIndex = 0; pageIndex < MAX_PAGES; pageIndex++) {
			const params = new URLSearchParams({
				q: query,
				fields: 'nextPageToken,files(id,name,mimeType,size,modifiedTime,md5Checksum,thumbnailLink)',
				pageSize: '200',
				supportsAllDrives: 'true',
				includeItemsFromAllDrives: 'true'
			});
			if (pageToken) {
				params.set('pageToken', pageToken);
			}
			const listRes = await fetch(
				`https://www.googleapis.com/drive/v3/files?${params.toString()}`,
				{
					headers
				}
			);
			if (listRes.status === 403 || listRes.status === 404) {
				throw new Error(formatMediaShareGuidance(credential.email));
			}
			if (!listRes.ok) {
				throw new Error(`Google Drive file listing failed (HTTP ${listRes.status}).`);
			}
			const payload = (await listRes.json()) as {
				files?: DriveListFile[];
				nextPageToken?: string;
			};
			if (Array.isArray(payload.files)) {
				files.push(...payload.files);
			}
			if (!payload.nextPageToken) break;
			pageToken = payload.nextPageToken;
		}

		const existingThumbs: Array<{
			driveFileId: string;
			modifiedTime: string;
			md5Checksum?: string;
			thumbnailStorageId?: Id<'_storage'>;
		}> = await ctx.runQuery(internal.slideshow.listMediaThumbnailStateInternal, {});
		const existingByDriveId = new Map(existingThumbs.map((row) => [row.driveFileId, row]));

		const MAX_THUMBNAIL_BYTES = 2 * 1024 * 1024;
		async function fetchAndStoreThumbnail(
			thumbnailLink: string | undefined
		): Promise<Id<'_storage'> | undefined> {
			if (!thumbnailLink) return undefined;
			try {
				let res = await fetch(thumbnailLink, { headers });
				if (!res.ok && (res.status === 401 || res.status === 403)) {
					res = await fetch(thumbnailLink);
				}
				if (!res.ok) return undefined;
				const contentType = res.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
				if (contentType && !contentType.startsWith('image/')) {
					return undefined;
				}
				const bytes = await res.arrayBuffer();
				if (bytes.byteLength === 0 || bytes.byteLength > MAX_THUMBNAIL_BYTES) {
					return undefined;
				}
				const blob = new Blob([bytes], { type: contentType || 'image/jpeg' });
				return await ctx.storage.store(blob);
			} catch {
				return undefined;
			}
		}

		const supported: Array<{
			driveFileId: string;
			name: string;
			mimeType: string;
			mediaKind: 'image' | 'video';
			sizeBytes: number;
			modifiedTime: string;
			md5Checksum?: string;
			thumbnailUrl?: string;
			thumbnailStorageId?: Id<'_storage'>;
		}> = [];
		let skippedCount = 0;

		for (const file of files) {
			if (!file.id || !file.name || !file.mimeType) {
				skippedCount += 1;
				continue;
			}
			const mediaKind = classifyMediaMimeType(file.mimeType);
			if (!mediaKind) {
				skippedCount += 1;
				continue;
			}
			const parsedSize = Number(file.size ?? 0);
			const modifiedTime = file.modifiedTime ?? '';
			const existing = existingByDriveId.get(file.id);
			const isUnchanged =
				Boolean(existing?.thumbnailStorageId) &&
				(file.md5Checksum && existing?.md5Checksum
					? file.md5Checksum === existing.md5Checksum
					: Boolean(modifiedTime) && existing?.modifiedTime === modifiedTime);

			const thumbnailStorageId = isUnchanged
				? existing?.thumbnailStorageId
				: await fetchAndStoreThumbnail(file.thumbnailLink);

			supported.push({
				driveFileId: file.id,
				name: file.name,
				mimeType: file.mimeType,
				mediaKind,
				sizeBytes: Number.isFinite(parsedSize) && parsedSize >= 0 ? parsedSize : 0,
				modifiedTime,
				...(file.md5Checksum ? { md5Checksum: file.md5Checksum } : {}),
				...(file.thumbnailLink ? { thumbnailUrl: file.thumbnailLink } : {}),
				...(thumbnailStorageId ? { thumbnailStorageId } : {})
			});
		}

		const syncedAt = Date.now();
		await ctx.runMutation(internal.slideshow.replaceMediaLibrary, {
			syncedAt,
			items: supported
		});

		return {
			syncedCount: supported.length,
			skippedCount,
			syncedAt
		};
	}
});
