import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import {
	buildPhotoSyncPlan,
	extractStudentIdFromPhotoFilename,
	isValidDriveFileId,
	resizeDriveThumbnailLink
} from '$convex/shared/esl_student_photos';
import {
	clearDrivePhotoServerCaches,
	fetchDriveStudentPhoto,
	isCachedActiveEslStaff
} from '$lib/server/drive-student-photo';

describe('esl_student_photos pure helpers', () => {
	it('extracts student IDs from flat image filenames and ignores non-images', () => {
		expect(extractStudentIdFromPhotoFilename('115001.jpg')).toBe('115001');
		expect(extractStudentIdFromPhotoFilename('115002.JPEG')).toBe('115002');
		expect(extractStudentIdFromPhotoFilename(' 511355.PNG ')).toBe('511355');
		expect(extractStudentIdFromPhotoFilename('114010.webp')).toBe('114010');

		expect(extractStudentIdFromPhotoFilename('.DS_Store')).toBeNull();
		expect(extractStudentIdFromPhotoFilename('notes.pdf')).toBeNull();
		expect(extractStudentIdFromPhotoFilename('115001')).toBeNull();
		expect(extractStudentIdFromPhotoFilename('115001.')).toBeNull();
		expect(extractStudentIdFromPhotoFilename('.jpg')).toBeNull();
	});

	it('validates Google Drive file IDs strictly', () => {
		expect(isValidDriveFileId('1CxBevo8N9rppY8y74YkzJYW9tfCoG-iK')).toBe(true);
		expect(isValidDriveFileId('abcDEF_12345-67890')).toBe(true);

		expect(isValidDriveFileId('')).toBe(false);
		expect(isValidDriveFileId('short')).toBe(false);
		expect(isValidDriveFileId('../etc/passwd')).toBe(false);
		expect(isValidDriveFileId('1CxBevo8N9rppY8y?alt=media')).toBe(false);
	});

	it('builds a minimal diff sync plan, preferring newest duplicate and clearing removed photos', () => {
		const students = [
			{ _id: 's1', schoolStudentId: '115001', photoDriveFileId: undefined },
			{ _id: 's2', schoolStudentId: '115002', photoDriveFileId: 'driveFileSame0002' },
			{ _id: 's3', schoolStudentId: '115003', photoDriveFileId: 'driveFileRemoved03' },
			{ _id: 's4', schoolStudentId: '115004', photoDriveFileId: undefined }
		];

		const driveFiles = [
			// Duplicate files for 115001: newer modifiedTime should win
			{
				id: 'driveFileOld00001',
				name: '115001.jpg',
				mimeType: 'image/jpeg',
				modifiedTime: '2026-09-01T00:00:00Z'
			},
			{
				id: 'driveFileNew00001',
				name: '115001.png',
				mimeType: 'image/png',
				modifiedTime: '2026-10-01T00:00:00Z'
			},
			// Already synced unchanged
			{
				id: 'driveFileSame0002',
				name: '115002.JPG',
				mimeType: 'image/jpeg',
				modifiedTime: '2026-09-01T00:00:00Z'
			},
			// Unmatched student image
			{
				id: 'driveFileExtra099',
				name: '999999.jpg',
				mimeType: 'image/jpeg',
				modifiedTime: '2026-09-01T00:00:00Z'
			},
			// Folder and non-image should be ignored
			{
				id: 'driveSubfolder001',
				name: '115004.jpg',
				mimeType: 'application/vnd.google-apps.folder'
			},
			{
				id: 'driveReadmeFile01',
				name: 'README.txt',
				mimeType: 'text/plain'
			}
		];

		const plan = buildPhotoSyncPlan(students, driveFiles);

		expect(plan.totalDriveImages).toBe(4);
		expect(plan.matchedCount).toBe(2);
		expect(plan.updatedCount).toBe(1);
		expect(plan.clearedCount).toBe(1);
		expect(plan.unmatchedFilenames).toEqual(['999999.jpg']);
		expect(plan.updates).toEqual([
			{ studentId: 's1', photoDriveFileId: 'driveFileNew00001' },
			{ studentId: 's3', photoDriveFileId: null }
		]);
	});

	it('resizes Drive thumbnail links cleanly', () => {
		expect(
			resizeDriveThumbnailLink('https://lh3.googleusercontent.com/drive-storage/abc=s220', 240)
		).toBe('https://lh3.googleusercontent.com/drive-storage/abc=s240');
		expect(resizeDriveThumbnailLink('https://example.com/no-size-suffix', 240)).toBe(
			'https://example.com/no-size-suffix'
		);
	});
});

describe('drive-student-photo server helper', () => {
	const FOLDER_ID = '1CxBevo8N9rppY8y74YkzJYW9tfCoG-iK';
	const FILE_ID = '1PhotoFileIdExample12345';

	beforeEach(() => {
		clearDrivePhotoServerCaches();
	});

	it('rejects files outside the configured student photos folder', async () => {
		const mockFetch = vi.fn().mockResolvedValueOnce(
			new Response(
				JSON.stringify({
					id: FILE_ID,
					mimeType: 'image/jpeg',
					parents: ['someOtherBackupFolderId'],
					thumbnailLink: 'https://lh3.googleusercontent.com/test=s220'
				}),
				{ status: 200, headers: { 'Content-Type': 'application/json' } }
			)
		);

		const result = await fetchDriveStudentPhoto({
			fileId: FILE_ID,
			allowedFolderId: FOLDER_ID,
			accessToken: 'token-123',
			fetchFn: mockFetch as unknown as typeof fetch
		});

		expect(result).toEqual({ ok: false, status: 404, message: 'Photo not found' });
		expect(mockFetch).toHaveBeenCalledTimes(1);
	});

	it('rejects non-image files even if inside the folder', async () => {
		const mockFetch = vi.fn().mockResolvedValueOnce(
			new Response(
				JSON.stringify({
					id: FILE_ID,
					mimeType: 'application/json',
					parents: [FOLDER_ID]
				}),
				{ status: 200, headers: { 'Content-Type': 'application/json' } }
			)
		);

		const result = await fetchDriveStudentPhoto({
			fileId: FILE_ID,
			allowedFolderId: FOLDER_ID,
			accessToken: 'token-123',
			fetchFn: mockFetch as unknown as typeof fetch
		});

		expect(result).toEqual({ ok: false, status: 404, message: 'Photo not found' });
	});

	it('fetches resized thumbnail with Bearer header when file is valid', async () => {
		const bytes = new Uint8Array([1, 2, 3, 4]);
		const mockFetch = vi
			.fn()
			.mockResolvedValueOnce(
				new Response(
					JSON.stringify({
						id: FILE_ID,
						mimeType: 'image/jpeg',
						parents: [FOLDER_ID],
						thumbnailLink: 'https://lh3.googleusercontent.com/drive-storage/xyz=s220'
					}),
					{ status: 200, headers: { 'Content-Type': 'application/json' } }
				)
			)
			.mockResolvedValueOnce(
				new Response(bytes, { status: 200, headers: { 'Content-Type': 'image/jpeg' } })
			);

		const result = await fetchDriveStudentPhoto({
			fileId: FILE_ID,
			allowedFolderId: FOLDER_ID,
			accessToken: 'token-123',
			fetchFn: mockFetch as unknown as typeof fetch
		});

		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.contentType).toBe('image/jpeg');
			expect(new Uint8Array(result.body)).toEqual(bytes);
		}
		expect(mockFetch).toHaveBeenNthCalledWith(
			2,
			'https://lh3.googleusercontent.com/drive-storage/xyz=s240',
			{ headers: { Authorization: 'Bearer token-123' } }
		);
	});

	it('falls back to alt=media when thumbnailLink is absent', async () => {
		const bytes = new Uint8Array([9, 8, 7]);
		const mockFetch = vi
			.fn()
			.mockResolvedValueOnce(
				new Response(
					JSON.stringify({
						id: FILE_ID,
						mimeType: 'image/png',
						parents: [FOLDER_ID]
					}),
					{ status: 200, headers: { 'Content-Type': 'application/json' } }
				)
			)
			.mockResolvedValueOnce(
				new Response(bytes, { status: 200, headers: { 'Content-Type': 'image/png' } })
			);

		const result = await fetchDriveStudentPhoto({
			fileId: FILE_ID,
			allowedFolderId: FOLDER_ID,
			accessToken: 'token-123',
			fetchFn: mockFetch as unknown as typeof fetch
		});

		expect(result.ok).toBe(true);
		expect(mockFetch).toHaveBeenNthCalledWith(
			2,
			`https://www.googleapis.com/drive/v3/files/${FILE_ID}?alt=media&supportsAllDrives=true`,
			{ headers: { Authorization: 'Bearer token-123' } }
		);
	});

	it('caches ESL staff auth checks per token within TTL', async () => {
		const verify = vi.fn().mockResolvedValue(true);

		expect(await isCachedActiveEslStaff('jwt-token-abc', verify, 1000)).toBe(true);
		expect(await isCachedActiveEslStaff('jwt-token-abc', verify, 20_000)).toBe(true);
		expect(verify).toHaveBeenCalledTimes(1);

		// After TTL expires (60s), verifies again
		expect(await isCachedActiveEslStaff('jwt-token-abc', verify, 70_000)).toBe(true);
		expect(verify).toHaveBeenCalledTimes(2);
	});

	it('coalesces concurrent ESL staff auth checks for the same token', async () => {
		let resolveVerify: ((value: boolean) => void) | undefined;
		const verify = vi.fn(
			() =>
				new Promise<boolean>((resolve) => {
					resolveVerify = resolve;
				})
		);

		const p1 = isCachedActiveEslStaff('jwt-token-concurrent', verify, 1000);
		const p2 = isCachedActiveEslStaff('jwt-token-concurrent', verify, 1005);
		const p3 = isCachedActiveEslStaff('jwt-token-concurrent', verify, 1010);

		expect(verify).toHaveBeenCalledTimes(1);
		resolveVerify?.(true);

		expect(await Promise.all([p1, p2, p3])).toEqual([true, true, true]);
	});
});
