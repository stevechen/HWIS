'use node';

import { JWT } from 'google-auth-library';
import { action } from '../_generated/server';
import { internal } from '../_generated/api';
import type { Id } from '../_generated/dataModel';
import {
	describeMissingDriveCredential,
	DRIVE_SERVICE_ACCOUNT_SCOPES,
	resolveDriveCredential
} from '../shared/drive_backup_target';
import {
	buildPhotoSyncPlan,
	isValidDriveFileId,
	type DrivePhotoFileEntry,
	type StudentPhotoRecord
} from '../shared/esl_student_photos';

const DRIVE_LIST_PAGE_SIZE = 1000;
const MAX_DRIVE_LIST_PAGES = 20;
const STUDENT_QUERY_PAGE_SIZE = 500;
const PATCH_BATCH_SIZE = 200;

function readEnv(key: string): string | undefined {
	const value = process.env[key]?.trim();
	return value ? value : undefined;
}

async function getDriveReadAccessToken(): Promise<string> {
	const credential = resolveDriveCredential({
		GOOGLE_SERVICE_ACCOUNT_EMAIL: readEnv('GOOGLE_SERVICE_ACCOUNT_EMAIL'),
		GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY: readEnv('GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY'),
		GOOGLE_CLIENT_ID: readEnv('GOOGLE_CLIENT_ID'),
		GOOGLE_CLIENT_SECRET: readEnv('GOOGLE_CLIENT_SECRET'),
		GOOGLE_REFRESH_TOKEN: readEnv('GOOGLE_REFRESH_TOKEN')
	});

	if (!credential) {
		throw new Error(
			describeMissingDriveCredential({
				GOOGLE_SERVICE_ACCOUNT_EMAIL: readEnv('GOOGLE_SERVICE_ACCOUNT_EMAIL'),
				GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY: readEnv('GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY')
			})
		);
	}

	if (credential.kind === 'service_account') {
		const auth = new JWT({
			email: credential.email,
			key: credential.privateKey,
			scopes: DRIVE_SERVICE_ACCOUNT_SCOPES
		});
		await auth.authorize();
		const result = await auth.getAccessToken();
		const token = typeof result === 'string' ? result : result?.token;
		if (!token) {
			throw new Error('Failed to get access token for the Drive service account.');
		}
		return token;
	}

	const response = await fetch('https://oauth2.googleapis.com/token', {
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
	if (!data.access_token) {
		throw new Error('Failed to refresh Google Drive access token.');
	}
	return data.access_token;
}

async function listFlatDriveFolderFiles(
	accessToken: string,
	folderId: string
): Promise<DrivePhotoFileEntry[]> {
	const files: DrivePhotoFileEntry[] = [];
	let pageToken: string | undefined;

	for (let page = 0; page < MAX_DRIVE_LIST_PAGES; page += 1) {
		const params = new URLSearchParams({
			q: `'${folderId}' in parents and trashed = false`,
			fields: 'nextPageToken,files(id,name,mimeType,modifiedTime)',
			pageSize: String(DRIVE_LIST_PAGE_SIZE),
			supportsAllDrives: 'true',
			includeItemsFromAllDrives: 'true'
		});
		if (pageToken) {
			params.set('pageToken', pageToken);
		}

		const response = await fetch(`https://www.googleapis.com/drive/v3/files?${params.toString()}`, {
			headers: {
				Authorization: `Bearer ${accessToken}`
			}
		});

		if (!response.ok) {
			const errorText = await response.text();
			throw new Error(
				`Google Drive folder listing failed (${response.status}): ${errorText.slice(0, 300)}`
			);
		}

		const data = (await response.json()) as {
			nextPageToken?: string;
			files?: DrivePhotoFileEntry[];
		};

		if (Array.isArray(data.files)) {
			files.push(...data.files);
		}

		if (!data.nextPageToken) {
			break;
		}
		pageToken = data.nextPageToken;
	}

	return files;
}

export type SyncPhotosResult = {
	totalDriveImages: number;
	matchedCount: number;
	updatedCount: number;
	clearedCount: number;
	unmatchedCount: number;
	unmatchedSample: string[];
};

/**
 * Scan the flat Google Drive student-photos folder and store each matched
 * `photoDriveFileId` on `esl_students`. Stores only the file ID string —
 * zero image bytes are stored in Convex.
 */
export const syncFromDrive = action({
	args: {},
	handler: async (ctx): Promise<SyncPhotosResult> => {
		await ctx.runQuery(internal.esl.studentPhotos.requirePhotoSyncActor, {});

		const folderId = readEnv('GOOGLE_DRIVE_STUDENT_PHOTOS_FOLDER_ID');
		if (!folderId || !isValidDriveFileId(folderId)) {
			throw new Error(
				'GOOGLE_DRIVE_STUDENT_PHOTOS_FOLDER_ID is not configured on this Convex deployment.'
			);
		}

		const accessToken = await getDriveReadAccessToken();
		const driveFiles = await listFlatDriveFolderFiles(accessToken, folderId);

		const students: StudentPhotoRecord<Id<'esl_students'>>[] = [];
		let cursor: string | null = null;
		let isDone = false;

		while (!isDone) {
			const pageResult: {
				page: StudentPhotoRecord<Id<'esl_students'>>[];
				isDone: boolean;
				continueCursor: string;
			} = await ctx.runQuery(internal.esl.studentPhotos.listStudentsPageForPhotoSync, {
				paginationOpts: { numItems: STUDENT_QUERY_PAGE_SIZE, cursor }
			});
			students.push(...pageResult.page);
			isDone = pageResult.isDone;
			cursor = pageResult.continueCursor;
		}

		const plan = buildPhotoSyncPlan(students, driveFiles);

		for (let i = 0; i < plan.updates.length; i += PATCH_BATCH_SIZE) {
			const chunk = plan.updates.slice(i, i + PATCH_BATCH_SIZE);
			await ctx.runMutation(internal.esl.studentPhotos.applyPhotoSyncBatch, {
				updates: chunk
			});
		}

		return {
			totalDriveImages: plan.totalDriveImages,
			matchedCount: plan.matchedCount,
			updatedCount: plan.updatedCount,
			clearedCount: plan.clearedCount,
			unmatchedCount: plan.unmatchedFilenames.length,
			unmatchedSample: plan.unmatchedFilenames.slice(0, 10)
		};
	}
});
