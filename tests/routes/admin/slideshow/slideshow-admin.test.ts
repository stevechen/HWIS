import { page } from 'vite-plus/test/browser';
import { describe, it, expect, vi, beforeEach } from 'vite-plus/test';
import { render } from 'vitest-browser-svelte';
import { getFunctionName, type FunctionReference } from 'convex/server';

const mockUseQuery = vi.fn();
const mockMutation = vi.fn();
const mockAction = vi.fn();

vi.mock('convex-svelte', () => ({
	useQuery: (...args: unknown[]) => mockUseQuery(...args),
	useConvexClient: vi.fn(() => ({
		mutation: (...args: unknown[]) => mockMutation(...args),
		action: (...args: unknown[]) => mockAction(...args),
		query: vi.fn()
	}))
}));

import AdminSlideshowPage from '$src/routes/admin/slideshow/+page.svelte';

function fnName(fn: unknown): string {
	return getFunctionName(fn as FunctionReference<'mutation'>);
}

describe('/admin/slideshow paired displays and playlist management (#303, #304)', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	function mockQueries(options: {
		displays?: unknown[];
		slides?: unknown[];
		boards?: { housesEnabled: boolean; classesEnabled: boolean };
		driveConfig?: {
			folderId: string | null;
			lastSyncedAt: number | null;
			serviceAccountEmail: string | null;
		};
		mediaItems?: unknown[];
	}) {
		mockUseQuery.mockImplementation((fn: unknown) => {
			const name = getFunctionName(fn as FunctionReference<'query'>);
			if (name === 'displays:list') {
				return { data: options.displays ?? [], isLoading: false, error: undefined };
			}
			if (name === 'slideshow:getAdminState') {
				return {
					data: {
						slides: options.slides ?? [],
						updatedAt: 1,
						boards: options.boards ?? { housesEnabled: true, classesEnabled: true }
					},
					isLoading: false,
					error: undefined
				};
			}
			if (name === 'slideshow:getDriveConfig') {
				return {
					data: options.driveConfig ?? {
						folderId: null,
						lastSyncedAt: null,
						serviceAccountEmail: 'hwis-tv-media@hwis-31a3d.iam.gserviceaccount.com'
					},
					isLoading: false,
					error: undefined
				};
			}
			if (name === 'slideshow:listMediaLibrary') {
				return {
					data: {
						folderId: options.driveConfig?.folderId ?? null,
						lastSyncedAt: options.driveConfig?.lastSyncedAt ?? null,
						items: options.mediaItems ?? []
					},
					isLoading: false,
					error: undefined
				};
			}
			return { data: undefined, isLoading: false, error: undefined };
		});
	}

	it('approves a 6-digit pairing code with a display name', async () => {
		mockQueries({});
		mockMutation.mockResolvedValue({ displayId: 'disp-1', name: 'Main Lobby TV' });

		render(AdminSlideshowPage);

		await page.getByLabelText('6-Digit Pairing Code').fill('482-917');
		await page.getByLabelText('Display Name').fill('Main Lobby TV');
		await page.getByRole('button', { name: 'Approve Display' }).click();

		await expect.element(page.getByText(/Paired "Main Lobby TV"/)).toBeVisible();
		expect(mockMutation).toHaveBeenCalledTimes(1);
		expect(fnName(mockMutation.mock.calls[0][0])).toBe('displays:approvePairing');
		expect(mockMutation.mock.calls[0][1]).toEqual({
			code: '482-917',
			name: 'Main Lobby TV'
		});
	});

	it('lists paired displays and revokes an active display in one click', async () => {
		mockQueries({
			displays: [
				{
					_id: 'disp-active',
					name: 'Main Lobby TV',
					status: 'active',
					createdAt: 1700000000000,
					revokedAt: null,
					lastSeenAt: 1700000100000
				},
				{
					_id: 'disp-old',
					name: 'Old Hallway TV',
					status: 'revoked',
					createdAt: 1690000000000,
					revokedAt: 1695000000000,
					lastSeenAt: null
				}
			]
		});
		mockMutation.mockResolvedValue({ revoked: true });

		render(AdminSlideshowPage);

		await expect.element(page.getByText('Main Lobby TV')).toBeVisible();
		await expect.element(page.getByText('Old Hallway TV')).toBeVisible();

		await page.getByRole('button', { name: 'Revoke' }).click();

		await expect.element(page.getByText(/Revoked "Main Lobby TV"/)).toBeVisible();
		expect(mockMutation).toHaveBeenCalledTimes(1);
		expect(fnName(mockMutation.mock.calls[0][0])).toBe('displays:revoke');
		expect(mockMutation.mock.calls[0][1]).toEqual({ displayId: 'disp-active' });
	});

	it('adds, reorders, pauses, and removes leaderboard slides in the playlist', async () => {
		mockQueries({
			slides: [
				{
					id: 's1',
					kind: 'leaderboard_houses',
					title: 'House Points',
					durationSec: 20,
					enabled: true
				},
				{
					id: 's2',
					kind: 'leaderboard_classes',
					title: 'Class Leaderboard',
					durationSec: 15,
					enabled: true
				}
			]
		});
		mockMutation.mockResolvedValue({});

		render(AdminSlideshowPage);

		await page.getByRole('button', { name: 'Add House Points' }).click();
		expect(fnName(mockMutation.mock.calls[0][0])).toBe('slideshow:addSlide');
		expect(mockMutation.mock.calls[0][1]).toEqual({
			kind: 'leaderboard_houses',
			title: 'House Points',
			durationSec: 20
		});

		await page.getByRole('button', { name: 'Move Class Leaderboard up' }).click();
		expect(fnName(mockMutation.mock.calls[1][0])).toBe('slideshow:reorderSlides');
		expect(mockMutation.mock.calls[1][1]).toEqual({ slideIds: ['s2', 's1'] });

		await page.getByRole('button', { name: 'Pause House Points' }).click();
		expect(fnName(mockMutation.mock.calls[2][0])).toBe('slideshow:updateSlide');
		expect(mockMutation.mock.calls[2][1]).toEqual({ slideId: 's1', enabled: false });

		await page.getByRole('button', { name: 'Remove Class Leaderboard' }).click();
		expect(fnName(mockMutation.mock.calls[3][0])).toBe('slideshow:removeSlide');
		expect(mockMutation.mock.calls[3][1]).toEqual({ slideId: 's2' });
	});

	it('configures Drive folder, syncs media, adds image/video to Playlist, and flags missing files (#305)', async () => {
		mockQueries({
			driveConfig: {
				folderId: '1SchoolFolderId12345',
				lastSyncedAt: 1700000000000,
				serviceAccountEmail: 'hwis-tv-media@hwis-31a3d.iam.gserviceaccount.com'
			},
			slides: [
				{
					id: 's-missing',
					kind: 'image',
					title: 'deleted-poster.png',
					driveFileId: 'gone-1',
					durationSec: 10,
					enabled: true,
					sourceMissing: true
				}
			],
			mediaItems: [
				{
					_id: 'm1',
					driveFileId: 'drive-img-1',
					name: 'sports-day.png',
					mimeType: 'image/png',
					mediaKind: 'image',
					sizeBytes: 245000,
					modifiedTime: '2026-12-01T08:00:00Z'
				},
				{
					_id: 'm2',
					driveFileId: 'drive-vid-1',
					name: 'recap.mp4',
					mimeType: 'video/mp4',
					mediaKind: 'video',
					sizeBytes: 15000000,
					modifiedTime: '2026-12-01T09:00:00Z'
				}
			]
		});
		mockMutation.mockResolvedValue({ folderId: '1NewFolderId12345' });
		mockAction.mockResolvedValue({ syncedCount: 2, skippedCount: 1, syncedAt: Date.now() });

		render(AdminSlideshowPage);

		await expect.element(page.getByText('Source Missing in Drive')).toBeVisible();

		await page
			.getByLabelText('Google Drive Folder URL or ID')
			.fill('https://drive.google.com/drive/folders/1NewFolderId12345');
		await page.getByRole('button', { name: 'Save Folder' }).click();
		expect(fnName(mockMutation.mock.calls[0][0])).toBe('slideshow:setDriveFolder');

		await page.getByRole('button', { name: 'Sync Drive Folder' }).click();
		await expect.element(page.getByText(/Synced 2 media item\(s\)/)).toBeVisible();
		expect(fnName(mockAction.mock.calls[0][0])).toBe('slideshowDrive:syncFolder');

		// Add synced video to Playlist
		const addButtons = page.getByRole('button', { name: 'Add to Playlist' });
		await addButtons.nth(1).click();
		expect(fnName(mockMutation.mock.calls[1][0])).toBe('slideshow:addSlide');
		expect(mockMutation.mock.calls[1][1]).toEqual({
			kind: 'video',
			title: 'recap.mp4',
			driveFileId: 'drive-vid-1',
			mimeType: 'video/mp4',
			durationSec: 0
		});
	});
});
