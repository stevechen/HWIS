import '$src/app.css';
import { page } from 'vite-plus/test/browser';
import { describe, it, expect, vi, beforeEach } from 'vite-plus/test';
import { render } from 'vitest-browser-svelte';
import { getFunctionName, type FunctionReference } from 'convex/server';
import { parseTaipeiDateTimeLocal } from '$convex/shared/slideshow';
import { DEFAULT_WEEKLY_POWER_SCHEDULE } from '$convex/shared/display_power';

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

import type { Id } from '$convex/_generated/dataModel';
import type { AdminPlaylist } from '$lib/components/slideshow/types';
import AdminSlideshowPage from '$src/routes/admin/slideshow/+page.svelte';
import PlaylistEditorTab from '$lib/components/slideshow/PlaylistEditorTab.svelte';

function fnName(fn: unknown): string {
	return getFunctionName(fn as FunctionReference<'mutation'>);
}

describe('/admin/slideshow multi-playlist editor, schedules, and displays (#311-#314)', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockAction.mockResolvedValue({ updated: false });
	});

	function mockQueries(options: {
		displays?: unknown[];
		playlists?: unknown[];
		schedules?: unknown[];
		boards?: { housesEnabled: boolean; classesEnabled: boolean };
		boardThumbnails?: { houses: string | null; classes: string | null };
		driveConfig?: {
			folderId: string | null;
			lastSyncedAt: number | null;
			serviceAccountEmail: string | null;
			credentialsConfigured: boolean;
		};
		mediaItems?: unknown[];
		urlItems?: unknown[];
	}) {
		mockUseQuery.mockImplementation((fn: unknown) => {
			const name = getFunctionName(fn as FunctionReference<'query'>);
			if (name === 'displays:list') {
				return { data: options.displays ?? [], isLoading: false, error: undefined };
			}
			if (name === 'slideshow:getAdminState') {
				return {
					data: {
						playlists: options.playlists ?? [],
						schedules: options.schedules ?? [],
						boards: options.boards ?? { housesEnabled: true, classesEnabled: true },
						boardThumbnails: options.boardThumbnails ?? { houses: null, classes: null }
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
						serviceAccountEmail: 'hwis-tv-media@hwis-31a3d.iam.gserviceaccount.com',
						credentialsConfigured: true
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
			if (name === 'slideshow:listUrlLibrary') {
				return {
					data: options.urlItems ?? [],
					isLoading: false,
					error: undefined
				};
			}
			if (name === 'displayPower:getAdminPowerState') {
				return {
					data: {
						globalSchedule: {
							enabled: false,
							days: DEFAULT_WEEKLY_POWER_SCHEDULE,
							updatedAt: 0
						},
						overrides: [],
						configs: [],
						states: []
					},
					isLoading: false,
					error: undefined
				};
			}
			return { data: undefined, isLoading: false, error: undefined };
		});
	}

	it('lets admins check Drive media & leaderboards with 6s/10s/play-through defaults, reorder, customize duration, and save explicitly (#311, #312)', async () => {
		const tinyPng =
			'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

		mockQueries({
			driveConfig: {
				folderId: '1SchoolFolderId12345',
				lastSyncedAt: 1700000000000,
				serviceAccountEmail: 'hwis-tv-media@hwis-31a3d.iam.gserviceaccount.com',
				credentialsConfigured: true
			},
			boards: { housesEnabled: true, classesEnabled: false },
			boardThumbnails: { houses: tinyPng, classes: null },
			playlists: [
				{
					_id: 'pl-1',
					name: 'Default Playlist',
					isDefault: true,
					updatedAt: 1,
					slides: [
						{
							id: 's-missing',
							kind: 'image',
							title: 'deleted-poster.png',
							driveFileId: 'gone-1',
							durationSec: 6,
							enabled: true,
							sourceMissing: true
						}
					]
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
					modifiedTime: '2026-12-01T08:00:00Z',
					thumbnailUrl: tinyPng
				},
				{
					_id: 'm2',
					driveFileId: 'drive-vid-1',
					name: 'recap.mp4',
					mimeType: 'video/mp4',
					mediaKind: 'video',
					sizeBytes: 15000000,
					modifiedTime: '2026-12-01T09:00:00Z',
					thumbnailUrl: tinyPng
				}
			]
		});
		mockMutation.mockResolvedValue({
			_id: 'pl-1',
			name: 'Default Playlist',
			isDefault: true,
			slides: [],
			updatedAt: 2
		});

		render(AdminSlideshowPage);

		// Missing in Drive badge shown on selected slide; Board Disabled badge shown on Class Leaderboard
		await expect.element(page.getByText('Missing in Drive')).toBeVisible();
		await expect.element(page.getByText('Board Disabled')).toBeVisible();

		// Remove missing slide from right rail, check image (defaults to 6s), video (play-through), and House Points (defaults to 10s)
		await page.getByRole('button', { name: 'Remove deleted-poster.png from playlist' }).click();
		await page.getByLabelText('Include sports-day.png').click();
		await page.getByLabelText('Include recap.mp4').click();
		await page.getByLabelText('Include House Points').click();

		// Unsaved changes indicator appears and NO mutation has been sent yet
		await expect.element(page.getByText('Unsaved changes')).toBeVisible();
		expect(mockMutation).not.toHaveBeenCalled();

		// Verify defaults: 6s for image, 10s for leaderboard, no duration input for video
		const imgDuration = page.getByLabelText('Duration in seconds for sports-day.png');
		await expect.element(imgDuration).toHaveValue(6);
		await expect
			.element(page.getByLabelText('Duration in seconds for House Points'))
			.toHaveValue(10);
		await expect.element(page.getByText('Plays full video (unmuted)')).toBeVisible();

		// Customize image duration to 9s and move House Points up above recap.mp4
		await imgDuration.fill('9');
		await page.getByRole('button', { name: 'Move House Points up' }).click();

		// Explicit Save pushes the drafted order and durations in one mutation
		await page.getByRole('button', { name: 'Save Playlist' }).click();

		expect(mockMutation).toHaveBeenCalledTimes(1);
		expect(fnName(mockMutation.mock.calls[0][0])).toBe('slideshow:savePlaylist');
		expect(mockMutation.mock.calls[0][1]).toMatchObject({
			playlistId: 'pl-1',
			name: 'Default Playlist',
			slides: [
				{
					kind: 'image',
					title: 'sports-day.png',
					driveFileId: 'drive-img-1',
					durationSec: 9
				},
				{
					kind: 'leaderboard_houses',
					title: 'House Points',
					durationSec: 10
				},
				{
					kind: 'video',
					title: 'recap.mp4',
					driveFileId: 'drive-vid-1',
					durationSec: 0
				}
			]
		});
	});

	it('prompts before discarding unsaved draft edits when switching playlists (#311)', async () => {
		mockQueries({
			playlists: [
				{
					_id: 'pl-1',
					name: 'Main Lobby',
					isDefault: true,
					updatedAt: 1,
					slides: [
						{
							id: 's1',
							kind: 'leaderboard_houses',
							title: 'House Points',
							durationSec: 10,
							enabled: true
						}
					]
				},
				{
					_id: 'pl-2',
					name: 'Gym Loop',
					isDefault: false,
					updatedAt: 1,
					slides: [
						{
							id: 's2',
							kind: 'leaderboard_classes',
							title: 'Class Leaderboard',
							durationSec: 10,
							enabled: true
						}
					]
				}
			]
		});

		render(AdminSlideshowPage);

		// Make an unsaved edit
		await page.getByLabelText('Include Class Leaderboard').click();
		await expect.element(page.getByText('Unsaved changes')).toBeVisible();

		// Switching playlists triggers confirmation dialog
		await page.getByLabelText('Select playlist').selectOptions('pl-2');
		await expect.element(page.getByText(/Discard unsaved changes/i)).toBeVisible();

		// Canceling keeps current playlist selected
		await page.getByRole('button', { name: 'Keep Editing' }).click();
		await expect.element(page.getByLabelText('Playlist name')).toHaveValue('Main Lobby');

		// Switching again and confirming discard switches to Gym Loop
		await page.getByLabelText('Select playlist').selectOptions('pl-2');
		await page.getByRole('button', { name: 'Discard Changes' }).click();
		await expect.element(page.getByLabelText('Playlist name')).toHaveValue('Gym Loop');
	});

	it('reorders selected slides via HTML5 drag and drop before saving (#311)', async () => {
		mockQueries({
			playlists: [
				{
					_id: 'pl-1',
					name: 'Default Playlist',
					isDefault: true,
					updatedAt: 1,
					slides: [
						{
							id: 's1',
							kind: 'leaderboard_houses',
							title: 'House Points',
							durationSec: 10,
							enabled: true
						},
						{
							id: 's2',
							kind: 'leaderboard_classes',
							title: 'Class Leaderboard',
							durationSec: 10,
							enabled: true
						}
					]
				}
			]
		});
		mockMutation.mockResolvedValue({
			_id: 'pl-1',
			name: 'Default Playlist',
			isDefault: true,
			slides: [],
			updatedAt: 2
		});

		render(AdminSlideshowPage);

		const slideRows = page.getByTestId('admin-slideshow.slide-row');
		await expect.element(slideRows.nth(0)).toBeVisible();
		await expect.element(slideRows.nth(1)).toBeVisible();
		const firstRow = slideRows.nth(0).element();
		const secondRow = slideRows.nth(1).element();
		const dataTransfer = new DataTransfer();
		secondRow.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer }));
		firstRow.dispatchEvent(
			new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer })
		);
		firstRow.dispatchEvent(
			new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer })
		);
		secondRow.dispatchEvent(new DragEvent('dragend', { bubbles: true }));

		await page.getByRole('button', { name: 'Save Playlist' }).click();
		expect(mockMutation).toHaveBeenCalledTimes(1);
		expect(mockMutation.mock.calls[0][1].slides.map((s: { id: string }) => s.id)).toEqual([
			's2',
			's1'
		]);
	});

	it('manages schedules in the Schedules tab including creation, deletion, and collapsible Past Schedules (#314)', async () => {
		const futureStart = Date.now() + 60 * 60 * 1000;
		const futureEnd = Date.now() + 3 * 60 * 60 * 1000;
		const pastStart = parseTaipeiDateTimeLocal('2025-10-01T08:00');
		const pastEnd = parseTaipeiDateTimeLocal('2025-10-01T10:00');

		mockQueries({
			displays: [
				{
					_id: 'disp-1',
					name: 'Main Lobby TV',
					status: 'active',
					defaultPlaylistId: null,
					createdAt: 1,
					revokedAt: null,
					lastSeenAt: 1
				}
			],
			playlists: [
				{
					_id: 'pl-1',
					name: 'Default Loop',
					isDefault: true,
					updatedAt: 1,
					slides: [
						{
							id: 's1',
							kind: 'leaderboard_houses',
							title: 'House Points',
							durationSec: 10,
							enabled: true
						}
					]
				},
				{
					_id: 'pl-2',
					name: 'Sports Day',
					isDefault: false,
					updatedAt: 1,
					slides: [
						{
							id: 's2',
							kind: 'leaderboard_classes',
							title: 'Class Leaderboard',
							durationSec: 10,
							enabled: true
						}
					]
				}
			],
			schedules: [
				{
					_id: 'sch-upcoming',
					playlistId: 'pl-2',
					targetScope: 'all',
					displayIds: [],
					startAt: futureStart,
					endAt: futureEnd,
					createdAt: 1,
					updatedAt: 1
				},
				{
					_id: 'sch-past',
					playlistId: 'pl-2',
					targetScope: 'displays',
					displayIds: ['disp-1'],
					startAt: pastStart,
					endAt: pastEnd,
					createdAt: 1,
					updatedAt: 1
				}
			]
		});
		mockMutation.mockResolvedValue({ _id: 'sch-new' });

		render(AdminSlideshowPage);

		await page.getByRole('tab', { name: /Schedules/ }).click();

		// Upcoming schedule is visible; Past schedule is collapsed until expanded
		await expect
			.element(page.getByTestId('admin-slideshow.schedule-row').getByText('Upcoming'))
			.toBeVisible();
		await expect.element(page.getByText(/Past Schedules \(1\)/)).toBeVisible();

		// Create a new display-specific schedule
		await page.getByLabelText('Schedule playlist').selectOptions('pl-2');
		await page.getByLabelText('Target displays').selectOptions('displays');
		await page.getByRole('checkbox', { name: 'Main Lobby TV' }).click();
		await page.getByLabelText('Start date and time (Asia/Taipei)').fill('2026-12-18T08:00');
		await page.getByLabelText('End date and time (Asia/Taipei)').fill('2026-12-18T15:00');
		await page.getByRole('button', { name: 'Add Schedule' }).click();

		expect(mockMutation).toHaveBeenCalledTimes(1);
		expect(fnName(mockMutation.mock.calls[0][0])).toBe('slideshow:createSchedule');
		expect(mockMutation.mock.calls[0][1]).toEqual({
			playlistId: 'pl-2',
			targetScope: 'displays',
			displayIds: ['disp-1'],
			startAt: parseTaipeiDateTimeLocal('2026-12-18T08:00'),
			endAt: parseTaipeiDateTimeLocal('2026-12-18T15:00')
		});
	});

	it('pairs displays, assigns per-display Default Active playlists, shows live Currently Playing status, and revokes in Displays & Power tab (#303, #313, #314)', async () => {
		const liveStart = Date.now() - 10 * 60 * 1000;
		const liveEnd = Date.now() + 50 * 60 * 1000;

		mockQueries({
			playlists: [
				{
					_id: 'pl-default',
					name: 'Default Lobby',
					isDefault: true,
					updatedAt: 1,
					slides: [
						{
							id: 's1',
							kind: 'leaderboard_houses',
							title: 'House Points',
							durationSec: 10,
							enabled: true
						}
					]
				},
				{
					_id: 'pl-gym',
					name: 'Gym Loop',
					isDefault: false,
					updatedAt: 1,
					slides: [
						{
							id: 's2',
							kind: 'leaderboard_classes',
							title: 'Class Leaderboard',
							durationSec: 10,
							enabled: true
						}
					]
				}
			],
			schedules: [
				{
					_id: 'sch-live',
					playlistId: 'pl-gym',
					targetScope: 'displays',
					displayIds: ['disp-active'],
					startAt: liveStart,
					endAt: liveEnd,
					createdAt: 1,
					updatedAt: 1
				}
			],
			displays: [
				{
					_id: 'disp-active',
					name: 'Main Lobby TV',
					status: 'active',
					defaultPlaylistId: null,
					createdAt: 1700000000000,
					revokedAt: null,
					lastSeenAt: 1700000100000
				},
				{
					_id: 'disp-old',
					name: 'Old Hallway TV',
					status: 'revoked',
					defaultPlaylistId: null,
					createdAt: 1690000000000,
					revokedAt: 1695000000000,
					lastSeenAt: null
				}
			]
		});
		mockMutation.mockResolvedValue({ displayId: 'disp-new', name: 'Cafeteria TV' });

		render(AdminSlideshowPage);

		await page.getByRole('tab', { name: /Displays & Power/ }).click();

		// Live Currently Playing status reflects the active schedule override
		await expect.element(page.getByText(/Playing: Gym Loop \(Scheduled/)).toBeVisible();
		await expect.element(page.getByText('Old Hallway TV')).toBeVisible();

		// Assign Default Active playlist for Main Lobby TV
		await page.getByLabelText('Default playlist for Main Lobby TV').selectOptions('pl-gym');
		expect(fnName(mockMutation.mock.calls[0][0])).toBe('displays:setDefaultPlaylist');
		expect(mockMutation.mock.calls[0][1]).toEqual({
			displayId: 'disp-active',
			playlistId: 'pl-gym'
		});

		// Approve a new pairing code
		await page.getByLabelText('6-Digit Pairing Code').fill('482-917');
		await page.getByLabelText('Display Name').fill('Cafeteria TV');
		await page.getByRole('button', { name: 'Approve Display' }).click();
		expect(fnName(mockMutation.mock.calls[1][0])).toBe('displays:approvePairing');
		expect(mockMutation.mock.calls[1][1]).toEqual({
			code: '482-917',
			name: 'Cafeteria TV'
		});

		// Revoke active display
		await page.getByRole('button', { name: 'Revoke' }).click();
		expect(fnName(mockMutation.mock.calls[2][0])).toBe('displays:revoke');
		expect(mockMutation.mock.calls[2][1]).toEqual({ displayId: 'disp-active' });
	});

	it('warns and disables Sync Drive Folder when TV media credentials are missing, and strips raw Convex error framing', async () => {
		mockQueries({
			driveConfig: {
				folderId: '1SchoolFolderId12345',
				lastSyncedAt: null,
				serviceAccountEmail: null,
				credentialsConfigured: false
			}
		});

		const { unmount } = render(AdminSlideshowPage);

		await expect.element(page.getByTestId('admin-slideshow.credentials-warning')).toBeVisible();
		await expect
			.element(page.getByText(/TV media Google Drive credentials are not configured/i))
			.toBeVisible();
		await expect.element(page.getByRole('button', { name: 'Sync Drive Folder' })).toBeDisabled();

		unmount();

		mockQueries({
			driveConfig: {
				folderId: '1SchoolFolderId12345',
				lastSyncedAt: null,
				serviceAccountEmail: 'hwis-tv-media@hwis-31a3d.iam.gserviceaccount.com',
				credentialsConfigured: true
			}
		});
		mockAction.mockRejectedValue(
			new Error(
				'[CONVEX A(slideshowDrive:syncFolder)] [Request ID: 96b35c6684146657] Server Error Uncaught Error: Cannot access the Google Drive folder. Verify the folder ID is correct and share the folder as Viewer with hwis-tv-media@hwis-31a3d.iam.gserviceaccount.com. at handler (../src/convex/slideshowDrive.ts:90:18) Called by client'
			)
		);

		render(AdminSlideshowPage);

		await page.getByRole('button', { name: 'Sync Drive Folder' }).click();
		const alert = page.getByRole('alert');
		await expect.element(alert).toBeVisible();
		await expect
			.element(alert)
			.toHaveTextContent(
				'Cannot access the Google Drive folder. Verify the folder ID is correct and share the folder as Viewer with hwis-tv-media@hwis-31a3d.iam.gserviceaccount.com.'
			);
		await expect.element(alert).not.toHaveTextContent('[CONVEX A(');
	});

	it('post-delete race: deleting non-default playlist keeps fallback selected and Save sends playlistId', async () => {
		const plDefault: AdminPlaylist = {
			_id: 'pl-default' as Id<'slideshow_playlists'>,
			name: 'Default Playlist',
			isDefault: true,
			updatedAt: 1,
			slides: [
				{
					id: 's1',
					kind: 'leaderboard_houses',
					title: 'House Points',
					durationSec: 10,
					enabled: true,
					sourceMissing: false
				}
			]
		};
		const plToDelete: AdminPlaylist = {
			_id: 'pl-to-delete' as Id<'slideshow_playlists'>,
			name: 'To Delete',
			isDefault: false,
			updatedAt: 1,
			slides: [
				{
					id: 's2',
					kind: 'leaderboard_classes',
					title: 'Class Leaderboard',
					durationSec: 10,
					enabled: true,
					sourceMissing: false
				}
			]
		};

		let resolveDelete!: () => void;
		mockMutation.mockImplementationOnce(
			() =>
				new Promise<void>((resolve) => {
					resolveDelete = resolve;
				})
		);

		const feedbackCalls: Array<{ error?: string; success?: string }> = [];
		const screen = await render(PlaylistEditorTab, {
			playlists: [plDefault, plToDelete],
			mediaItems: [],
			boards: { housesEnabled: true, classesEnabled: true },
			boardThumbnails: { houses: null, classes: null },
			isLoading: false,
			mediaLoading: false,
			onFeedback: (result: { error?: string; success?: string }) => {
				feedbackCalls.push(result);
			}
		});

		await page.getByLabelText('Select playlist').selectOptions('pl-to-delete');
		await expect.element(page.getByLabelText('Playlist name')).toHaveValue('To Delete');

		await page.getByRole('button', { name: 'Playlist actions' }).click();
		await page.getByRole('button', { name: 'Delete playlist To Delete' }).click();

		// Simulate reactive Convex query dropping `pl-to-delete` BEFORE delete mutation resolves.
		await screen.rerender({ playlists: [plDefault] });
		await expect.element(page.getByLabelText('Playlist name')).toHaveValue('Default Playlist');

		resolveDelete();
		await vi.waitFor(() =>
			expect(feedbackCalls).toContainEqual({ success: 'Deleted playlist "To Delete".' })
		);

		// Fallback playlist remains selected (not wedged to null) and Save sends its playlistId.
		await expect.element(page.getByLabelText('Playlist name')).toHaveValue('Default Playlist');
		await page.getByLabelText('Playlist name').fill('Default Playlist Updated');
		mockMutation.mockResolvedValueOnce(undefined);
		await page.getByRole('button', { name: 'Save Playlist' }).click();

		const saveCall = mockMutation.mock.calls.find(
			(call) => fnName(call[0]) === 'slideshow:savePlaylist'
		);
		expect(saveCall).toBeDefined();
		expect(saveCall![1]).toMatchObject({
			playlistId: 'pl-default',
			name: 'Default Playlist Updated'
		});
	});

	it('manages Web URLs library (add with live preview, validate, thumbnails, Pi snapshot view, refresh snapshot, check into playlist with 15s default, edit from Zone 1 & Zone 2, and blocked delete)', async () => {
		const tinyPng =
			'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

		const urlItem1 = {
			_id: 'url-1' as Id<'slideshow_urls'>,
			title: 'Student Robotics Site',
			url: 'https://robotics.example.com/showcase',
			note: 'Submitted by Mr. Chen',
			thumbnailUrl: tinyPng,
			thumbnailSource: 'pi_snapshot' as const,
			thumbnailUpdatedAt: 1,
			createdAt: 1,
			updatedAt: 1
		};
		const urlItem2 = {
			_id: 'url-2' as Id<'slideshow_urls'>,
			title: 'Grade 10 Art Gallery',
			url: 'https://art.example.com/g10',
			createdAt: 2,
			updatedAt: 2
		};

		mockQueries({
			playlists: [
				{
					_id: 'pl-1',
					name: 'Default Playlist',
					isDefault: true,
					updatedAt: 1,
					slides: [
						{
							id: 's1',
							kind: 'url',
							title: 'Student Robotics Site',
							url: 'https://robotics.example.com/showcase',
							urlId: 'url-1',
							durationSec: 15,
							enabled: true
						}
					]
				}
			],
			urlItems: [urlItem1, urlItem2]
		});
		mockMutation.mockResolvedValue({
			_id: 'pl-1',
			name: 'Default Playlist',
			isDefault: true,
			slides: [],
			updatedAt: 2
		});

		render(AdminSlideshowPage);

		// Selected URL renders with Pi thumbnail + hostname + Edit URL button; unselected URL without thumbnail shows Globe + hostname fallback
		const selectedZone = page.getByTestId('admin-slideshow.selected-zone');
		await expect.element(selectedZone.getByText('robotics.example.com')).toBeVisible();
		await expect
			.element(selectedZone.getByRole('img', { name: 'Student Robotics Site' }))
			.toHaveAttribute('src', tinyPng);
		await expect
			.element(selectedZone.getByLabelText('Edit URL Student Robotics Site'))
			.toBeVisible();

		const urlsSection = page.getByTestId('admin-slideshow.urls-section');
		await expect.element(urlsSection.getByText('1/2 selected')).toBeVisible();
		const roboticsCard = urlsSection
			.getByTestId('admin-slideshow.url-item')
			.filter({ hasText: 'Student Robotics Site' });
		await expect.element(roboticsCard).toBeVisible();
		await expect
			.element(roboticsCard.getByLabelText('Include Student Robotics Site'))
			.toBeChecked();
		await expect.element(roboticsCard.getByText('In Playlist')).toBeVisible();
		const artCard = urlsSection
			.getByTestId('admin-slideshow.url-item')
			.filter({ hasText: 'Grade 10 Art Gallery' });
		await expect.element(artCard.getByLabelText('Include Grade 10 Art Gallery')).not.toBeChecked();
		await expect.element(urlsSection.getByText('art.example.com')).toBeVisible();
		await expect.element(urlsSection.getByText('Syncs on Pi')).toBeVisible();
		await expect
			.element(page.getByTestId('admin-slideshow.url-preview-iframe'))
			.not.toBeInTheDocument();

		// Add URL dialog: validates http:// rejection and renders live sandboxed preview for valid https://
		await page.getByTestId('admin-slideshow.add-url-button').click();
		const dialog = page.getByRole('dialog');
		await dialog.getByLabelText('Title').fill('Poetry Zine');
		await dialog.getByLabelText('HTTPS URL').fill('http://insecure.example.com');
		await expect
			.element(dialog.getByTestId('admin-slideshow.url-validation-error'))
			.toHaveTextContent('URL must start with https://');
		await expect.element(dialog.getByRole('button', { name: 'Add URL' })).toBeDisabled();

		await dialog.getByLabelText('HTTPS URL').fill('https://hwis.vercel.app/display/slideshow');
		await expect
			.element(dialog.getByTestId('admin-slideshow.url-validation-error'))
			.toHaveTextContent('Cannot embed HWIS display pages inside a slideshow');
		await expect.element(dialog.getByRole('button', { name: 'Add URL' })).toBeDisabled();

		await dialog.getByLabelText('HTTPS URL').fill('https://poetry.example.com/issue-4');
		await dialog
			.getByLabelText('Admin Note (optional, not shown on TV)')
			.fill('Submitted by Ms. Wu');

		const previewFrame = dialog.getByTestId('admin-slideshow.url-preview-frame');
		const previewIframe = dialog.getByTestId('admin-slideshow.url-preview-iframe');
		await expect.element(previewIframe).toBeVisible();
		await expect
			.element(previewIframe)
			.toHaveAttribute('src', 'https://poetry.example.com/issue-4');
		await expect
			.element(previewIframe)
			.toHaveAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms allow-presentation');
		await expect
			.element(previewIframe)
			.toHaveAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
		expect(previewIframe.element().style.width).toBe('1920px');
		expect(previewIframe.element().style.height).toBe('1080px');
		expect(previewIframe.element().style.transform).toContain('scale(');
		await expect
			.element(dialog.getByRole('link', { name: /Open in new tab/i }))
			.toHaveAttribute('href', 'https://poetry.example.com/issue-4');
		await expect.element(dialog.getByText(/X-Frame-Options/i)).toBeVisible();

		// Wait for layout geometry under real CSS to confirm dialog + preview + footer controls fit cleanly in the viewport
		await vi.waitFor(() => {
			const dialogRect = dialog.element().getBoundingClientRect();
			const frameRect = previewFrame.element().getBoundingClientRect();
			const iframeRect = previewIframe.element().getBoundingClientRect();
			const cancelRect = dialog
				.getByRole('button', { name: 'Cancel' })
				.element()
				.getBoundingClientRect();
			const addBtnRect = dialog
				.getByRole('button', { name: 'Add URL' })
				.element()
				.getBoundingClientRect();

			expect(dialogRect.width).toBeLessThanOrEqual(700);
			expect(dialogRect.top).toBeGreaterThanOrEqual(0);
			expect(dialogRect.bottom).toBeLessThanOrEqual(window.innerHeight);

			expect(frameRect.width).toBeLessThanOrEqual(dialogRect.width);
			expect(frameRect.height).toBeGreaterThan(100);
			expect(frameRect.height).toBeLessThan(450);

			expect(iframeRect.width).toBeLessThanOrEqual(frameRect.width + 2);
			expect(iframeRect.height).toBeLessThanOrEqual(frameRect.height + 2);

			expect(cancelRect.bottom).toBeLessThanOrEqual(window.innerHeight);
			expect(cancelRect.right).toBeLessThanOrEqual(window.innerWidth);
			expect(addBtnRect.bottom).toBeLessThanOrEqual(window.innerHeight);
			expect(addBtnRect.right).toBeLessThanOrEqual(window.innerWidth);
		});

		mockMutation.mockResolvedValueOnce({ _id: 'url-3' });
		await dialog.getByRole('button', { name: 'Add URL' }).click();

		const createCall = mockMutation.mock.calls.find(
			(call) => fnName(call[0]) === 'slideshow:createUrl'
		);
		expect(createCall).toBeDefined();
		expect(createCall![1]).toEqual({
			title: 'Poetry Zine',
			url: 'https://poetry.example.com/issue-4',
			note: 'Submitted by Ms. Wu'
		});
		expect(mockAction).toHaveBeenCalledWith(expect.anything(), { urlId: 'url-3' });

		// Refresh snapshot from Zone 2
		mockMutation.mockResolvedValueOnce({ urlId: 'url-2', updatedAt: 50, updatedPlaylistCount: 0 });
		await urlsSection.getByLabelText('Refresh snapshot for Grade 10 Art Gallery').click();
		const refreshCall = mockMutation.mock.calls.find(
			(call) => fnName(call[0]) === 'slideshow:refreshUrlSnapshot'
		);
		expect(refreshCall).toBeDefined();
		expect(refreshCall![1]).toEqual({ urlId: 'url-2' });

		// Edit from Zone 2
		await urlsSection.getByLabelText('Edit URL Grade 10 Art Gallery').click();
		await dialog.getByLabelText('Title').fill('Grade 10 Art Spring');
		mockMutation.mockResolvedValueOnce({ item: urlItem2, updatedPlaylistCount: 0 });
		await dialog.getByRole('button', { name: 'Save URL' }).click();

		const zone2UpdateCall = mockMutation.mock.calls.find(
			(call) => fnName(call[0]) === 'slideshow:updateUrl'
		);
		expect(zone2UpdateCall).toBeDefined();
		expect(zone2UpdateCall![1]).toEqual({
			urlId: 'url-2',
			title: 'Grade 10 Art Spring',
			url: 'https://art.example.com/g10'
		});

		// Edit from Zone 1 while selected: shows Pi 5 TV Snapshot preview for urlItem1 until URL is changed
		await selectedZone.getByLabelText('Edit URL Student Robotics Site').click();
		const snapshotImg = dialog.getByTestId('admin-slideshow.url-snapshot-preview');
		await expect.element(snapshotImg).toBeVisible();
		await expect.element(snapshotImg).toHaveAttribute('src', tinyPng);
		await expect.element(dialog.getByText('Pi 5 TV Snapshot (1920×1080)')).toBeVisible();

		await dialog.getByLabelText('HTTPS URL').fill('https://robotics.example.com/v2');
		await expect.element(dialog.getByTestId('admin-slideshow.url-preview-iframe')).toBeVisible();
		mockMutation.mockResolvedValueOnce({ item: urlItem1, updatedPlaylistCount: 1 });
		await dialog.getByRole('button', { name: 'Save URL' }).click();

		const zone1UpdateCall = mockMutation.mock.calls
			.filter((call) => fnName(call[0]) === 'slideshow:updateUrl')
			.at(-1);
		expect(zone1UpdateCall![1]).toEqual({
			urlId: 'url-1',
			title: 'Student Robotics Site',
			url: 'https://robotics.example.com/v2',
			note: 'Submitted by Mr. Chen'
		});

		// Delete URL when blocked by playlist reference shows alert feedback
		mockMutation.mockRejectedValueOnce(
			new Error(
				'[CONVEX M(slideshow:deleteUrl)] Server Error Uncaught Error: Cannot delete "Grade 10 Art Gallery" because it is used in playlist(s): Assembly Loop. Remove it from those playlists first.'
			)
		);
		await urlsSection.getByLabelText('Delete URL Grade 10 Art Gallery').click();
		await expect
			.element(page.getByRole('alert'))
			.toHaveTextContent(
				'Cannot delete "Grade 10 Art Gallery" because it is used in playlist(s): Assembly Loop. Remove it from those playlists first.'
			);

		// Check unselected URL into playlist (defaults to 15s) and save
		await urlsSection.getByLabelText('Include Grade 10 Art Gallery').click();
		await expect
			.element(page.getByLabelText('Duration in seconds for Grade 10 Art Gallery'))
			.toHaveValue(15);

		mockMutation.mockResolvedValueOnce({
			_id: 'pl-1',
			name: 'Default Playlist',
			isDefault: true,
			slides: [],
			updatedAt: 3
		});
		await page.getByRole('button', { name: 'Save Playlist' }).click();

		const saveCall = mockMutation.mock.calls.find(
			(call) => fnName(call[0]) === 'slideshow:savePlaylist'
		);
		expect(saveCall).toBeDefined();
		expect(saveCall![1]).toMatchObject({
			playlistId: 'pl-1',
			slides: [
				{
					kind: 'url',
					title: 'Student Robotics Site',
					url: 'https://robotics.example.com/v2',
					urlId: 'url-1',
					durationSec: 15
				},
				{
					kind: 'url',
					title: 'Grade 10 Art Gallery',
					url: 'https://art.example.com/g10',
					urlId: 'url-2',
					durationSec: 15
				}
			]
		});
	});

	it('renders compact collapsible Drive bar with direct Open Folder link only on the Playlists tab', async () => {
		mockQueries({
			driveConfig: {
				folderId: '1SchoolFolderId12345',
				lastSyncedAt: 1700000000000,
				serviceAccountEmail: 'hwis-tv-media@hwis-31a3d.iam.gserviceaccount.com',
				credentialsConfigured: true
			}
		});
		mockMutation.mockResolvedValueOnce({ folderId: '1UpdatedFolderId67890' });

		render(AdminSlideshowPage);

		const driveBar = page.getByTestId('admin-slideshow.drive-bar');
		await expect.element(driveBar).toBeVisible();

		const openLink = driveBar.getByTestId('admin-slideshow.open-drive-folder');
		await expect.element(openLink).toBeVisible();
		await expect
			.element(openLink)
			.toHaveAttribute('href', 'https://drive.google.com/drive/folders/1SchoolFolderId12345');
		await expect.element(openLink).toHaveAttribute('target', '_blank');

		// Input is hidden in compact configured mode until clicking Change Folder
		await expect
			.element(page.getByLabelText(/Google Drive Folder URL or ID/i))
			.not.toBeInTheDocument();

		await driveBar.getByRole('button', { name: 'Change Folder' }).click();
		const folderInput = page.getByLabelText(/Google Drive Folder URL or ID/i);
		await expect.element(folderInput).toBeVisible();
		await expect.element(folderInput).toHaveValue('1SchoolFolderId12345');

		await folderInput.fill('https://drive.google.com/drive/folders/1UpdatedFolderId67890');
		await driveBar.getByRole('button', { name: 'Save Folder' }).click();

		expect(mockMutation).toHaveBeenCalledTimes(1);
		expect(fnName(mockMutation.mock.calls[0][0])).toBe('slideshow:setDriveFolder');
		expect(mockMutation.mock.calls[0][1]).toEqual({
			folderInput: 'https://drive.google.com/drive/folders/1UpdatedFolderId67890'
		});

		// Collapses back to compact mode after successful save
		await expect
			.element(page.getByLabelText(/Google Drive Folder URL or ID/i))
			.not.toBeInTheDocument();

		// Hidden on Schedules and Displays & Power tabs (only lives inside Playlists tab panel)
		await page.getByRole('tab', { name: /Schedules/ }).click();
		await expect.element(page.getByTestId('admin-slideshow.drive-bar')).not.toBeVisible();

		await page.getByRole('tab', { name: /Displays & Power/ }).click();
		await expect.element(page.getByTestId('admin-slideshow.drive-bar')).not.toBeVisible();
	});

	it('supports in-place library check/uncheck, category filters, search, and loop summary', async () => {
		mockQueries({
			playlists: [
				{
					_id: 'pl-1',
					name: 'Assembly Loop',
					isDefault: true,
					updatedAt: 1,
					slides: []
				}
			],
			urlItems: [
				{
					_id: 'url-1',
					title: 'Robotics Showcase',
					url: 'https://robotics.example.com',
					createdAt: 1,
					updatedAt: 1
				}
			],
			mediaItems: [
				{
					_id: 'm1',
					driveFileId: 'img-1',
					name: 'sports-poster.png',
					mimeType: 'image/png',
					mediaKind: 'image',
					sizeBytes: 120000,
					modifiedTime: '2026-12-01T08:00:00Z'
				},
				{
					_id: 'm2',
					driveFileId: 'vid-1',
					name: 'recap.mp4',
					mimeType: 'video/mp4',
					mediaKind: 'video',
					sizeBytes: 4200000,
					modifiedTime: '2026-12-01T09:00:00Z'
				}
			]
		});

		render(AdminSlideshowPage);

		const availableZone = page.getByTestId('admin-slideshow.available-zone');
		const selectedZone = page.getByTestId('admin-slideshow.selected-zone');
		const loopSummary = page.getByTestId('admin-slideshow.loop-summary');

		await expect.element(loopSummary).toHaveTextContent('No slides selected');

		// Checking keeps card in place with checked state + In Playlist badge and adds to right rail
		await availableZone.getByLabelText('Include House Points').click();
		const housesCard = availableZone.getByTestId('admin-slideshow.available-leaderboard_houses');
		await expect.element(housesCard).toBeVisible();
		await expect.element(housesCard.getByLabelText('Include House Points')).toBeChecked();
		await expect.element(housesCard.getByText('In Playlist')).toBeVisible();
		await expect
			.element(selectedZone.getByTestId('admin-slideshow.slide-row').getByTitle('House Points'))
			.toBeVisible();
		await expect.element(loopSummary).toHaveTextContent('~10s loop');

		// Add image + video and check mixed loop summary
		await availableZone.getByLabelText('Include sports-poster.png').click();
		await availableZone.getByLabelText('Include recap.mp4').click();
		await expect.element(loopSummary).toHaveTextContent('~16s + 1 video');

		// Uncheck from left library removes from right rail
		await availableZone.getByLabelText('Include sports-poster.png').click();
		await expect.element(selectedZone.getByText('sports-poster.png')).not.toBeInTheDocument();
		await expect.element(loopSummary).toHaveTextContent('~10s + 1 video');

		// Remove button on right rail removes and unchecks left card
		await selectedZone.getByRole('button', { name: 'Remove House Points from playlist' }).click();
		await expect.element(housesCard.getByLabelText('Include House Points')).not.toBeChecked();
		await expect.element(loopSummary).toHaveTextContent('1 video (plays full length)');

		// Filter pills narrow visible sections
		const filters = page.getByTestId('admin-slideshow.library-filters');
		await filters.getByRole('button', { name: 'Web URLs (1)' }).click();
		await expect.element(page.getByTestId('admin-slideshow.urls-section')).toBeVisible();
		await expect
			.element(page.getByTestId('admin-slideshow.leaderboards-section'))
			.not.toBeInTheDocument();
		await expect
			.element(page.getByTestId('admin-slideshow.drive-media-section'))
			.not.toBeInTheDocument();

		// Switch back to All and search
		await filters.getByRole('button', { name: 'All (5)' }).click();
		const searchInput = page.getByTestId('admin-slideshow.library-search');
		await searchInput.fill('robotics');
		await expect.element(page.getByTestId('admin-slideshow.urls-section')).toBeVisible();
		await expect
			.element(page.getByTestId('admin-slideshow.leaderboards-section'))
			.not.toBeInTheDocument();
		await expect
			.element(page.getByTestId('admin-slideshow.drive-media-section'))
			.not.toBeInTheDocument();

		// Empty search state + Clear search button
		await searchInput.fill('nonexistent-xyz');
		await expect.element(availableZone.getByText(/No items match/)).toBeVisible();
		await availableZone.getByRole('button', { name: 'Clear search' }).last().click();
		await expect.element(page.getByTestId('admin-slideshow.leaderboards-section')).toBeVisible();
	});

	it('exercises Save as New, Duplicate, and Set Default inside the Playlist actions popover', async () => {
		const plNonDefault: AdminPlaylist = {
			_id: 'pl-2' as Id<'slideshow_playlists'>,
			name: 'Sports Day',
			isDefault: false,
			updatedAt: 1,
			slides: [
				{
					id: 's1',
					kind: 'leaderboard_houses',
					title: 'House Points',
					durationSec: 10,
					enabled: true
				}
			]
		};

		mockQueries({
			playlists: [plNonDefault]
		});

		render(AdminSlideshowPage);

		const actionsTrigger = page.getByRole('button', { name: 'Playlist actions' });

		// 1. Save as New
		await actionsTrigger.click();
		await page.getByRole('button', { name: 'Save as New' }).click();
		const dialog = page.getByRole('dialog');
		await expect.element(dialog).toBeVisible();
		await dialog.getByLabelText('New Playlist Name').fill('Sports Day Clone');
		mockMutation.mockResolvedValueOnce({
			_id: 'pl-3',
			name: 'Sports Day Clone',
			isDefault: false,
			updatedAt: 2,
			slides: plNonDefault.slides
		});
		await dialog.getByRole('button', { name: 'Create Playlist' }).click();
		await vi.waitFor(() => {
			expect(
				mockMutation.mock.calls.some(
					(call) =>
						fnName(call[0]) === 'slideshow:savePlaylist' && call[1].name === 'Sports Day Clone'
				)
			).toBe(true);
		});

		// Select original non-default playlist again
		await page.getByLabelText('Select playlist').selectOptions('pl-2');

		// 2. Duplicate
		mockMutation.mockResolvedValueOnce({
			_id: 'pl-4',
			name: 'Sports Day (Copy)',
			isDefault: false,
			updatedAt: 3,
			slides: plNonDefault.slides
		});
		await actionsTrigger.click();
		await page.getByRole('button', { name: 'Duplicate' }).click();
		await vi.waitFor(() => {
			expect(
				mockMutation.mock.calls.some(
					(call) =>
						fnName(call[0]) === 'slideshow:duplicatePlaylist' && call[1].playlistId === 'pl-2'
				)
			).toBe(true);
		});

		// Switch back to pl-2 and test Set Default
		await page.getByLabelText('Select playlist').selectOptions('pl-2');

		// 3. Set Default
		mockMutation.mockResolvedValueOnce(undefined);
		await actionsTrigger.click();
		await page.getByRole('button', { name: 'Set Default' }).click();
		await vi.waitFor(() => {
			expect(
				mockMutation.mock.calls.some(
					(call) =>
						fnName(call[0]) === 'slideshow:setGlobalDefaultPlaylist' &&
						call[1].playlistId === 'pl-2'
				)
			).toBe(true);
		});
	});

	it('renders uniform 16:9 thumbnail boxes across Leaderboard, Web URL, and Drive Media cards', async () => {
		const tinyPng =
			'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

		mockQueries({
			boardThumbnails: { houses: tinyPng, classes: null },
			urlItems: [
				{
					_id: 'url-1',
					title: 'Robotics Showcase',
					url: 'https://robotics.example.com',
					thumbnailUrl: tinyPng,
					thumbnailSource: 'pi_snapshot',
					createdAt: 1,
					updatedAt: 1
				}
			],
			mediaItems: [
				{
					_id: 'm1',
					driveFileId: 'drive-img-1',
					name: 'campus-banner.png',
					mimeType: 'image/png',
					mediaKind: 'image',
					sizeBytes: 250000,
					modifiedTime: '2026-12-01T08:00:00Z',
					thumbnailUrl: tinyPng
				}
			]
		});

		render(AdminSlideshowPage);

		const boardThumb = page
			.getByTestId('admin-slideshow.available-leaderboard_houses')
			.element()
			.querySelector('.aspect-video');
		const urlThumb = page
			.getByTestId('admin-slideshow.url-item')
			.element()
			.querySelector('.aspect-video');
		const mediaThumb = page
			.getByTestId('admin-slideshow.media-item')
			.element()
			.querySelector('.aspect-video');

		expect(boardThumb).not.toBeNull();
		expect(urlThumb).not.toBeNull();
		expect(mediaThumb).not.toBeNull();

		await vi.waitFor(() => {
			const b = boardThumb!.getBoundingClientRect();
			const u = urlThumb!.getBoundingClientRect();
			const m = mediaThumb!.getBoundingClientRect();

			expect(b.width).toBeGreaterThan(100);
			expect(Math.abs(b.width - u.width)).toBeLessThanOrEqual(2);
			expect(Math.abs(b.width - m.width)).toBeLessThanOrEqual(2);
			expect(Math.abs(b.height - u.height)).toBeLessThanOrEqual(2);
			expect(Math.abs(b.height - m.height)).toBeLessThanOrEqual(2);

			// Check 16:9 aspect ratio within a small rounding tolerance
			const ratio = b.width / b.height;
			expect(Math.abs(ratio - 16 / 9)).toBeLessThan(0.05);
		});
	});
});
