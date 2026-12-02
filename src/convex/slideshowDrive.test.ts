/// <reference types="vite/client" />
import { describe, it, expect, vi, beforeEach, afterEach } from 'vite-plus/test';
import { JWT } from 'google-auth-library';
import { convexTest, modules, mockAuthUser, seedUser } from './test.setup';
import { api } from './_generated/api';
import schema from './schema';
import {
	classifyMediaMimeType,
	parseDriveFolderId,
	resolveMediaDriveCredential
} from './shared/slideshow_drive';

describe('slideshow Drive sync and Media Library (#305)', () => {
	beforeEach(() => {
		vi.unstubAllEnvs();
		vi.stubEnv('GOOGLE_TV_MEDIA_SERVICE_ACCOUNT_EMAIL', undefined);
		vi.stubEnv('GOOGLE_TV_MEDIA_SERVICE_ACCOUNT_PRIVATE_KEY', undefined);
		// Backup credentials must NEVER be reused by the TV media sync
		vi.stubEnv('GOOGLE_SERVICE_ACCOUNT_EMAIL', 'hwis-backup@hwis-31a3d.iam.gserviceaccount.com');
		vi.stubEnv('GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY', 'backup-private-key');
	});

	afterEach(() => {
		vi.restoreAllMocks();
		vi.unstubAllEnvs();
	});

	async function seedAdmin(t: Awaited<ReturnType<typeof convexTest>>) {
		await seedUser(t, {
			authId: 'admin-drive',
			name: 'Drive Admin',
			role: 'admin',
			status: 'active'
		});
		mockAuthUser({
			authId: 'admin-drive',
			name: 'Drive Admin',
			role: 'admin',
			status: 'active'
		});
	}

	it('parses Google Drive folder URLs and bare IDs and rejects invalid values', () => {
		expect(
			parseDriveFolderId('https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrStUvWxYz')
		).toBe('1AbCdEfGhIjKlMnOpQrStUvWxYz');
		expect(
			parseDriveFolderId(
				'https://drive.google.com/drive/u/0/folders/1AbCdEfGhIjKlMnOpQrStUvWxYz?usp=sharing'
			)
		).toBe('1AbCdEfGhIjKlMnOpQrStUvWxYz');
		expect(parseDriveFolderId('https://drive.google.com/open?id=1AbCdEfGhIjKlMnOpQrStUvWxYz')).toBe(
			'1AbCdEfGhIjKlMnOpQrStUvWxYz'
		);
		expect(parseDriveFolderId('1AbCdEfGhIjKlMnOpQrStUvWxYz')).toBe('1AbCdEfGhIjKlMnOpQrStUvWxYz');
		expect(parseDriveFolderId('not a folder')).toBeNull();
		expect(parseDriveFolderId('https://example.com/foo')).toBeNull();
	});

	it('classifies only supported image and video MIME types', () => {
		expect(classifyMediaMimeType('image/jpeg')).toBe('image');
		expect(classifyMediaMimeType('image/png')).toBe('image');
		expect(classifyMediaMimeType('image/webp')).toBe('image');
		expect(classifyMediaMimeType('video/mp4')).toBe('video');
		expect(classifyMediaMimeType('video/webm')).toBe('video');
		expect(classifyMediaMimeType('video/quicktime')).toBe('video');
		expect(classifyMediaMimeType('application/pdf')).toBeNull();
		expect(classifyMediaMimeType('application/vnd.google-apps.folder')).toBeNull();
	});

	it('isolates media credentials from backup service account env vars', () => {
		expect(
			resolveMediaDriveCredential({
				GOOGLE_TV_MEDIA_SERVICE_ACCOUNT_EMAIL: undefined,
				GOOGLE_TV_MEDIA_SERVICE_ACCOUNT_PRIVATE_KEY: undefined
			})
		).toBeNull();
	});

	it('saves a parsed Drive folder ID and records an audit log entry', async () => {
		const t = await convexTest(schema, modules);
		await seedAdmin(t);

		const saved = await t.mutation(api.slideshow.setDriveFolder, {
			folderInput: 'https://drive.google.com/drive/folders/1SchoolLobbyFolderId12345?usp=sharing'
		});
		expect(saved.folderId).toBe('1SchoolLobbyFolderId12345');

		const config = await t.query(api.slideshow.getDriveConfig, {});
		expect(config.folderId).toBe('1SchoolLobbyFolderId12345');

		const logs = await t.run((ctx) => ctx.db.query('audit_logs').collect());
		expect(logs.some((l) => l.action === 'update_slideshow_drive_folder')).toBe(true);
	});

	it('rejects non-admin users from configuring or syncing the Drive folder', async () => {
		const t = await convexTest(schema, modules);
		await seedUser(t, {
			authId: 'teacher-drive',
			name: 'Teacher',
			role: 'teacher',
			status: 'active'
		});
		mockAuthUser({
			authId: 'teacher-drive',
			name: 'Teacher',
			role: 'teacher',
			status: 'active'
		});

		await expect(
			t.mutation(api.slideshow.setDriveFolder, {
				folderInput: '1SchoolLobbyFolderId12345'
			})
		).rejects.toThrow(/Forbidden/i);

		await expect(t.action(api.slideshowDrive.syncFolder, {})).rejects.toThrow(/Forbidden/i);
	});

	it('refuses to fall back to backup credentials when media service account env vars are missing', async () => {
		const t = await convexTest(schema, modules);
		await seedAdmin(t);

		await t.mutation(api.slideshow.setDriveFolder, {
			folderInput: '1SchoolLobbyFolderId12345'
		});

		await expect(t.action(api.slideshowDrive.syncFolder, {})).rejects.toThrow(
			/GOOGLE_TV_MEDIA_SERVICE_ACCOUNT/i
		);
	});

	it('syncs supported images/videos into the Media Library without auto-adding to Playlist and flags deleted Drive files', async () => {
		const t = await convexTest(schema, modules);
		await seedAdmin(t);

		vi.stubEnv(
			'GOOGLE_TV_MEDIA_SERVICE_ACCOUNT_EMAIL',
			'hwis-tv-media@hwis-31a3d.iam.gserviceaccount.com'
		);
		vi.stubEnv('GOOGLE_TV_MEDIA_SERVICE_ACCOUNT_PRIVATE_KEY', 'fake-pem-key');

		vi.spyOn(JWT.prototype, 'authorize').mockResolvedValue({
			access_token: 'mock-access-token'
		} as never);
		vi.spyOn(JWT.prototype, 'getAccessToken').mockResolvedValue({
			token: 'mock-access-token',
			res: null
		} as never);

		const fetchMock = vi.spyOn(globalThis, 'fetch');
		fetchMock.mockImplementation(async (input) => {
			const url = String(input);
			if (url.includes('/files/1SchoolLobbyFolderId12345?')) {
				return new Response(
					JSON.stringify({
						id: '1SchoolLobbyFolderId12345',
						name: 'Lobby TV Media',
						mimeType: 'application/vnd.google-apps.folder',
						trashed: false
					}),
					{ status: 200, headers: { 'Content-Type': 'application/json' } }
				);
			}
			return new Response(
				JSON.stringify({
					files: [
						{
							id: 'drive-img-1',
							name: 'sports-day.png',
							mimeType: 'image/png',
							size: '245000',
							modifiedTime: '2026-12-01T08:00:00Z',
							md5Checksum: 'abc123',
							thumbnailLink: 'https://lh3.googleusercontent.com/thumb-1'
						},
						{
							id: 'drive-vid-1',
							name: 'assembly-recap.mp4',
							mimeType: 'video/mp4',
							size: '15400000',
							modifiedTime: '2026-12-01T09:00:00Z',
							md5Checksum: 'def456',
							thumbnailLink: 'https://lh3.googleusercontent.com/thumb-2'
						},
						{
							id: 'drive-pdf-skip',
							name: 'handbook.pdf',
							mimeType: 'application/pdf',
							size: '500000',
							modifiedTime: '2026-12-01T09:00:00Z'
						}
					]
				}),
				{ status: 200, headers: { 'Content-Type': 'application/json' } }
			);
		});

		await t.mutation(api.slideshow.setDriveFolder, {
			folderInput: '1SchoolLobbyFolderId12345'
		});

		const syncResult = await t.action(api.slideshowDrive.syncFolder, {});
		expect(syncResult).toMatchObject({ syncedCount: 2, skippedCount: 1 });

		// Media Library contains only the 2 supported items (PDF filtered out)
		const library = await t.query(api.slideshow.listMediaLibrary, {});
		expect(library.items.map((i) => i.driveFileId)).toEqual(['drive-vid-1', 'drive-img-1']);

		// Playlist was NOT auto-modified by syncing Drive
		let adminState = await t.query(api.slideshow.getAdminState, {});
		expect(adminState.slides).toHaveLength(0);

		// Admin explicitly adds the image and video to the Playlist
		await t.mutation(api.slideshow.addSlide, {
			kind: 'image',
			title: 'sports-day.png',
			driveFileId: 'drive-img-1',
			mimeType: 'image/png',
			durationSec: 12
		});
		await t.mutation(api.slideshow.addSlide, {
			kind: 'video',
			title: 'assembly-recap.mp4',
			driveFileId: 'drive-vid-1',
			mimeType: 'video/mp4',
			durationSec: 0
		});

		// Second sync: sports-day.png was deleted from Drive
		fetchMock.mockImplementation(async (input) => {
			const url = String(input);
			if (url.includes('/files/1SchoolLobbyFolderId12345?')) {
				return new Response(
					JSON.stringify({
						id: '1SchoolLobbyFolderId12345',
						name: 'Lobby TV Media',
						mimeType: 'application/vnd.google-apps.folder',
						trashed: false
					}),
					{ status: 200, headers: { 'Content-Type': 'application/json' } }
				);
			}
			return new Response(
				JSON.stringify({
					files: [
						{
							id: 'drive-vid-1',
							name: 'assembly-recap.mp4',
							mimeType: 'video/mp4',
							size: '15400000',
							modifiedTime: '2026-12-01T09:00:00Z',
							md5Checksum: 'def456'
						}
					]
				}),
				{ status: 200, headers: { 'Content-Type': 'application/json' } }
			);
		});

		await t.action(api.slideshowDrive.syncFolder, {});

		adminState = await t.query(api.slideshow.getAdminState, {});
		const imgSlide = adminState.slides.find((s) => s.driveFileId === 'drive-img-1');
		const vidSlide = adminState.slides.find((s) => s.driveFileId === 'drive-vid-1');
		expect(imgSlide?.sourceMissing).toBe(true);
		expect(vidSlide?.sourceMissing).toBe(false);
	});

	it('returns actionable permission guidance when the Drive folder is not shared with the media service account', async () => {
		const t = await convexTest(schema, modules);
		await seedAdmin(t);

		vi.stubEnv(
			'GOOGLE_TV_MEDIA_SERVICE_ACCOUNT_EMAIL',
			'hwis-tv-media@hwis-31a3d.iam.gserviceaccount.com'
		);
		vi.stubEnv('GOOGLE_TV_MEDIA_SERVICE_ACCOUNT_PRIVATE_KEY', 'fake-pem-key');

		vi.spyOn(JWT.prototype, 'authorize').mockResolvedValue({
			access_token: 'mock-access-token'
		} as never);
		vi.spyOn(JWT.prototype, 'getAccessToken').mockResolvedValue({
			token: 'mock-access-token',
			res: null
		} as never);
		vi.spyOn(globalThis, 'fetch').mockResolvedValue(
			new Response(JSON.stringify({ error: { code: 404, message: 'File not found' } }), {
				status: 404,
				headers: { 'Content-Type': 'application/json' }
			})
		);

		await t.mutation(api.slideshow.setDriveFolder, {
			folderInput: '1UnsharedFolderId12345'
		});

		await expect(t.action(api.slideshowDrive.syncFolder, {})).rejects.toThrow(
			/hwis-tv-media@hwis-31a3d\.iam\.gserviceaccount\.com/i
		);
	});
});
