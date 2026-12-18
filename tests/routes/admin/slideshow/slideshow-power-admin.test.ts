import '$src/app.css';
import { page } from 'vite-plus/test/browser';
import { describe, it, expect, vi, beforeEach } from 'vite-plus/test';
import { render } from 'vitest-browser-svelte';
import { getFunctionName, type FunctionReference } from 'convex/server';
import {
	DEFAULT_WEEKLY_POWER_SCHEDULE,
	cloneWeeklyPowerSchedule,
	taipeiDateTimeToEpochMs
} from '$convex/shared/display_power';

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
import type {
	AdminDisplay,
	AdminDisplayPowerConfig,
	AdminDisplayPowerState,
	AdminPowerOverride,
	AdminPowerState
} from '$lib/components/slideshow/types';
import AdminSlideshowPage from '$src/routes/admin/slideshow/+page.svelte';
import DisplaysTab from '$lib/components/slideshow/DisplaysTab.svelte';
import PowerScheduleCard from '$lib/components/slideshow/PowerScheduleCard.svelte';

function fnName(fn: unknown): string {
	return getFunctionName(fn as FunctionReference<'mutation'>);
}

/** Thursday 2026-12-17, 20:00 Asia/Taipei — outside the Mon–Fri 07:30–17:30 window. */
const NOW = taipeiDateTimeToEpochMs('2026-12-17', '20:00');
const TEN_MINUTES_MS = 10 * 60 * 1000;

function makeDisplay(
	id: string,
	name: string,
	overrides: Partial<AdminDisplay> = {}
): AdminDisplay {
	return {
		_id: id as Id<'displays'>,
		name,
		status: 'active',
		defaultPlaylistId: null,
		createdAt: NOW - 86_400_000,
		revokedAt: null,
		lastSeenAt: NOW - 60_000,
		...overrides
	};
}

function makeConfig(
	displayId: string,
	overrides: Partial<AdminDisplayPowerConfig> = {}
): AdminDisplayPowerConfig {
	return {
		_id: `cfg-${displayId}` as Id<'display_power_configs'>,
		displayId: displayId as Id<'displays'>,
		scheduleMode: 'inherit',
		scheduleUpdatedAt: 0,
		updatedAt: NOW - 60_000,
		...overrides
	};
}

function makeStateRow(
	displayId: string,
	overrides: Partial<AdminDisplayPowerState> = {}
): AdminDisplayPowerState {
	return {
		_id: `state-${displayId}` as Id<'display_power_states'>,
		displayId: displayId as Id<'displays'>,
		reportedPower: 'on',
		cecAvailable: true,
		daemonVersion: 2,
		reportedAt: NOW - 60_000,
		...overrides
	};
}

function makeOverride(id: string, overrides: Partial<AdminPowerOverride> = {}): AdminPowerOverride {
	return {
		_id: id as Id<'display_power_overrides'>,
		startDate: '2026-12-21',
		endDate: '2026-12-23',
		kind: 'off',
		targetScope: 'all',
		displayIds: [],
		createdAt: NOW - 3_600_000,
		updatedAt: NOW - 3_600_000,
		...overrides
	};
}

function makePowerState(overrides: Partial<AdminPowerState> = {}): AdminPowerState {
	return {
		globalSchedule: {
			enabled: true,
			days: cloneWeeklyPowerSchedule(DEFAULT_WEEKLY_POWER_SCHEDULE),
			updatedAt: 0
		},
		overrides: [],
		configs: [],
		states: [],
		...overrides
	};
}

function renderDisplays(displays: AdminDisplay[], powerState: AdminPowerState) {
	return render(DisplaysTab, {
		displays,
		playlists: [],
		schedules: [],
		boards: { housesEnabled: true, classesEnabled: true },
		isLoading: false,
		nowMs: NOW,
		powerState,
		powerLoading: false,
		onFeedback: () => {}
	});
}

function renderPowerScheduleCard(displays: AdminDisplay[], powerState: AdminPowerState) {
	return render(PowerScheduleCard, {
		displays,
		powerState,
		nowMs: NOW,
		onFeedback: () => {}
	});
}

function mockQueries(
	options: { displays?: unknown[]; powerState?: AdminPowerState; powerError?: Error } = {}
) {
	mockUseQuery.mockImplementation((fn: unknown) => {
		const name = getFunctionName(fn as FunctionReference<'query'>);
		if (name === 'displays:list') {
			return { data: options.displays ?? [], isLoading: false, error: undefined };
		}
		if (name === 'slideshow:getAdminState') {
			return {
				data: {
					playlists: [],
					schedules: [],
					boards: { housesEnabled: true, classesEnabled: true },
					boardThumbnails: { houses: null, classes: null }
				},
				isLoading: false,
				error: undefined
			};
		}
		if (name === 'slideshow:getDriveConfig') {
			return {
				data: {
					folderId: null,
					lastSyncedAt: null,
					serviceAccountEmail: null,
					credentialsConfigured: true
				},
				isLoading: false,
				error: undefined
			};
		}
		if (name === 'slideshow:listMediaLibrary') {
			return { data: { folderId: null, lastSyncedAt: null, items: [] }, isLoading: false };
		}
		if (name === 'slideshow:listUrlLibrary') {
			return { data: [], isLoading: false };
		}
		if (name === 'displayPower:getAdminPowerState') {
			if (options.powerError) {
				return { data: undefined, isLoading: false, error: options.powerError };
			}
			return { data: options.powerState ?? makePowerState(), isLoading: false, error: undefined };
		}
		return { data: undefined, isLoading: false, error: undefined };
	});
}

describe('/admin/slideshow Displays & Power tab (#321)', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockMutation.mockResolvedValue({});
		mockAction.mockResolvedValue({ updated: false });
	});

	it('renames the Displays tab to Displays & Power and subscribes to the admin power state (#321)', async () => {
		mockQueries();

		render(AdminSlideshowPage);

		await expect.element(page.getByRole('tab', { name: /Displays & Power/ })).toBeVisible();
		await page.getByRole('tab', { name: /Displays & Power/ }).click();
		await expect.element(page.getByTestId('admin-slideshow.displays-tab')).toBeVisible();
		expect(
			mockUseQuery.mock.calls.some(
				(call) =>
					getFunctionName(call[0] as FunctionReference<'query'>) ===
					'displayPower:getAdminPowerState'
			)
		).toBe(true);
	});

	it('surfaces displayPower query errors instead of misreporting Daemon update needed', async () => {
		mockQueries({
			displays: [makeDisplay('disp-main', 'Main Lobby TV')],
			powerError: new Error('Could not find public function displayPower:getAdminPowerState')
		});

		render(AdminSlideshowPage);

		await page.getByRole('tab', { name: /Displays & Power/ }).click();
		const powerErrorBanner = page.getByTestId('admin-slideshow.power-error');
		await expect.element(powerErrorBanner).toBeVisible();
		expect(powerErrorBanner.element().textContent ?? '').toContain(
			'Unable to load TV power status from Convex.'
		);
		expect(powerErrorBanner.element().textContent ?? '').toContain(
			'Could not find public function displayPower:getAdminPowerState'
		);
		await expect.element(page.getByText('Active', { exact: true })).toBeVisible();
		await expect
			.element(page.getByText('Daemon update needed', { exact: true }))
			.not.toBeInTheDocument();
	});

	it('renders live power & diagnostics badges per active display (#321)', async () => {
		const displays = [
			makeDisplay('disp-on', 'Lobby On TV'),
			makeDisplay('disp-standby', 'Standby TV'),
			makeDisplay('disp-offline', 'Offline TV', { lastSeenAt: NOW - 30 * 60 * 1000 }),
			makeDisplay('disp-cec', 'CEC TV'),
			makeDisplay('disp-daemon', 'Old Daemon TV'),
			makeDisplay('disp-unknown', 'Unknown TV')
		];

		renderDisplays(
			displays,
			makePowerState({
				states: [
					makeStateRow('disp-on', { reportedPower: 'on' }),
					makeStateRow('disp-standby', { reportedPower: 'standby' }),
					makeStateRow('disp-offline', { reportedPower: 'on' }),
					makeStateRow('disp-cec', { cecAvailable: false, cecError: 'CEC adapter not found' }),
					makeStateRow('disp-daemon', { daemonVersion: 1 }),
					makeStateRow('disp-unknown', { reportedPower: 'unknown' })
				]
			})
		);

		await expect.element(page.getByText('TV On', { exact: true })).toBeVisible();
		await expect.element(page.getByText('Standby', { exact: true })).toBeVisible();
		await expect.element(page.getByText('Offline', { exact: true })).toBeVisible();
		await expect.element(page.getByText('CEC Unavailable', { exact: true })).toBeVisible();
		await expect.element(page.getByText('CEC adapter not found', { exact: true })).toBeVisible();
		await expect.element(page.getByText('Daemon update needed', { exact: true })).toBeVisible();
		await expect.element(page.getByText(/setup-pi-kiosk\.sh/)).toBeVisible();
		await expect.element(page.getByText('Power Unknown', { exact: true })).toBeVisible();
	});

	it('shows pending, succeeded, timed-out, and failed command status lines (#321)', async () => {
		const displays = [
			makeDisplay('disp-pending', 'Pending TV'),
			makeDisplay('disp-succeeded', 'Succeeded TV'),
			makeDisplay('disp-timeout', 'Timeout TV'),
			makeDisplay('disp-failed', 'Failed TV')
		];

		renderDisplays(
			displays,
			makePowerState({
				configs: [
					makeConfig('disp-pending', {
						lastCommand: {
							commandId: 'cmd-pending',
							action: 'on',
							issuedAt: NOW - 60_000,
							expiresAt: NOW + TEN_MINUTES_MS
						}
					}),
					makeConfig('disp-succeeded', {
						lastCommand: {
							commandId: 'cmd-ok',
							action: 'on',
							issuedAt: NOW - 60_000,
							expiresAt: NOW + TEN_MINUTES_MS
						}
					}),
					makeConfig('disp-timeout', {
						lastCommand: {
							commandId: 'cmd-timeout',
							action: 'off',
							issuedAt: NOW - 20 * 60_000,
							expiresAt: NOW - 5 * 60_000
						}
					}),
					makeConfig('disp-failed', {
						lastCommand: {
							commandId: 'cmd-failed',
							action: 'on',
							issuedAt: NOW - 60_000,
							expiresAt: NOW + TEN_MINUTES_MS
						}
					})
				],
				states: [
					makeStateRow('disp-pending'),
					makeStateRow('disp-succeeded', {
						lastCommandId: 'cmd-ok',
						lastCommandStatus: 'succeeded'
					}),
					makeStateRow('disp-timeout', {
						lastCommandId: 'cmd-timeout',
						lastCommandStatus: 'timed_out'
					}),
					makeStateRow('disp-failed', {
						lastCommandId: 'cmd-failed',
						lastCommandStatus: 'failed',
						lastCommandError: 'CEC write failed'
					})
				]
			})
		);

		await expect.element(page.getByText('Sending command...', { exact: true })).toBeVisible();
		await expect.element(page.getByText('Command succeeded', { exact: true })).toBeVisible();
		await expect
			.element(page.getByText('Timed out (Display offline)', { exact: true }))
			.toBeVisible();
		await expect
			.element(page.getByText('Command failed: CEC write failed', { exact: true }))
			.toBeVisible();
	});

	it('shows manual override windows with auto-off cutoff and resume times (#321)', async () => {
		const displays = [
			makeDisplay('disp-manual-on', 'Manual On TV'),
			makeDisplay('disp-manual-off', 'Manual Off TV')
		];

		renderDisplays(
			displays,
			makePowerState({
				configs: [
					makeConfig('disp-manual-on', {
						lastPowerCommand: {
							commandId: 'cmd-on',
							action: 'on',
							issuedAt: NOW - 5 * 60_000,
							expiresAt: NOW + TEN_MINUTES_MS
						}
					}),
					makeConfig('disp-manual-off', {
						lastPowerCommand: {
							commandId: 'cmd-off',
							action: 'off',
							issuedAt: NOW - 5 * 60_000,
							expiresAt: NOW + TEN_MINUTES_MS
						}
					})
				],
				states: [
					makeStateRow('disp-manual-on', { reportedPower: 'on' }),
					makeStateRow('disp-manual-off', { reportedPower: 'standby' })
				]
			})
		);

		await expect
			.element(page.getByText('Manual On · Auto-off 23:59', { exact: true }))
			.toBeVisible();
		await expect
			.element(page.getByText('Manual Off · Resumes 2026-12-18 07:30', { exact: true }))
			.toBeVisible();
	});

	it('shows manual-only, pending-transition, and next-transition schedule badges (#321)', async () => {
		const displays = [
			makeDisplay('disp-manual', 'Manual Only TV'),
			makeDisplay('disp-pending', 'Pending Schedule TV'),
			makeDisplay('disp-next', 'Next Transition TV')
		];

		renderDisplays(
			displays,
			makePowerState({
				configs: [
					makeConfig('disp-manual', { scheduleMode: 'manual' }),
					makeConfig('disp-pending', { scheduleUpdatedAt: NOW - 60_000 }),
					makeConfig('disp-next')
				],
				states: [
					makeStateRow('disp-manual'),
					makeStateRow('disp-pending'),
					makeStateRow('disp-next')
				]
			})
		);

		await expect.element(page.getByText('Manual Only', { exact: true }).first()).toBeVisible();
		await expect
			.element(page.getByText('Schedule updated · Pending next transition', { exact: true }))
			.toBeVisible();
		await expect.element(page.getByText('Next On Fri 07:30', { exact: true })).toBeVisible();
	});

	it('sends one-click Turn On, Turn Off, and Refresh Status commands per display (#321)', async () => {
		const displays = [makeDisplay('disp-1', 'Main Lobby TV')];

		renderDisplays(displays, makePowerState({ states: [makeStateRow('disp-1')] }));

		await page.getByRole('button', { name: 'Turn On Main Lobby TV' }).click();
		await page.getByRole('button', { name: 'Turn Off Main Lobby TV' }).click();
		await page.getByRole('button', { name: 'Refresh power status for Main Lobby TV' }).click();

		await vi.waitFor(() => expect(mockMutation).toHaveBeenCalledTimes(3));
		expect(mockMutation.mock.calls.map((call) => [fnName(call[0]), call[1]])).toEqual([
			['displayPower:sendCommand', { displayId: 'disp-1', action: 'on' }],
			['displayPower:sendCommand', { displayId: 'disp-1', action: 'off' }],
			['displayPower:sendCommand', { displayId: 'disp-1', action: 'refresh' }]
		]);
	});

	it('switches a display to Manual Only via the Power schedule select (#321)', async () => {
		const displays = [makeDisplay('disp-1', 'Main Lobby TV')];

		renderDisplays(displays, makePowerState({ states: [makeStateRow('disp-1')] }));

		await page.getByLabelText('Power schedule for Main Lobby TV').selectOptions('manual');

		await vi.waitFor(() => expect(mockMutation).toHaveBeenCalledTimes(1));
		expect(fnName(mockMutation.mock.calls[0][0])).toBe('displayPower:setDisplaySchedule');
		expect(mockMutation.mock.calls[0][1]).toEqual({ displayId: 'disp-1', mode: 'manual' });
	});

	it('switches a display back to Inherit Global Default via the Power schedule select (#321)', async () => {
		const displays = [makeDisplay('disp-1', 'Main Lobby TV')];

		renderDisplays(
			displays,
			makePowerState({
				configs: [makeConfig('disp-1', { scheduleMode: 'manual' })],
				states: [makeStateRow('disp-1')]
			})
		);

		await page.getByLabelText('Power schedule for Main Lobby TV').selectOptions('inherit');

		await vi.waitFor(() => expect(mockMutation).toHaveBeenCalledTimes(1));
		expect(fnName(mockMutation.mock.calls[0][0])).toBe('displayPower:setDisplaySchedule');
		expect(mockMutation.mock.calls[0][1]).toEqual({ displayId: 'disp-1', mode: 'inherit' });
	});

	it('opens the Custom Schedule dialog, validates windows, and saves customDays (#321)', async () => {
		const displays = [makeDisplay('disp-1', 'Main Lobby TV')];

		renderDisplays(displays, makePowerState({ states: [makeStateRow('disp-1')] }));

		await page.getByLabelText('Power schedule for Main Lobby TV').selectOptions('custom');

		const dialog = page.getByRole('dialog');
		await expect
			.element(dialog.getByText('Custom Power Schedule for Main Lobby TV', { exact: true }))
			.toBeVisible();

		// Invalid window (off before on) blocks saving with an inline error.
		await dialog.getByLabelText('Monday off time').fill('06:00');
		await dialog.getByRole('button', { name: 'Save Schedule' }).click();
		await expect.element(dialog.getByTestId('admin-slideshow.custom-power-error')).toBeVisible();
		expect(mockMutation).not.toHaveBeenCalled();

		await dialog.getByLabelText('Monday on time').fill('06:00');
		await dialog.getByLabelText('Monday off time').fill('10:00');
		await dialog.getByRole('button', { name: 'Save Schedule' }).click();

		await vi.waitFor(() => expect(mockMutation).toHaveBeenCalledTimes(1));
		expect(fnName(mockMutation.mock.calls[0][0])).toBe('displayPower:setDisplaySchedule');
		const payload = mockMutation.mock.calls[0][1] as {
			displayId: string;
			mode: string;
			customDays: Record<string, unknown>;
		};
		expect(payload.displayId).toBe('disp-1');
		expect(payload.mode).toBe('custom');
		expect(payload.customDays.mon).toEqual({ enabled: true, onTime: '06:00', offTime: '10:00' });
		expect(Object.keys(payload.customDays).sort()).toEqual([
			'fri',
			'mon',
			'sat',
			'sun',
			'thu',
			'tue',
			'wed'
		]);
	});

	it('confirms before broadcasting bulk power commands to every active display (#321)', async () => {
		const displays = [
			makeDisplay('disp-1', 'Lobby TV'),
			makeDisplay('disp-2', 'Hallway TV'),
			makeDisplay('disp-old', 'Old TV', {
				status: 'revoked',
				revokedAt: NOW - 3_600_000,
				lastSeenAt: null
			})
		];

		renderDisplays(
			displays,
			makePowerState({ states: [makeStateRow('disp-1'), makeStateRow('disp-2')] })
		);

		await page.getByRole('button', { name: 'All TVs On' }).click();

		const dialog = page.getByRole('dialog');
		await expect.element(dialog).toBeVisible();
		await expect
			.element(
				dialog.getByText(
					'This will send a Turn On command to all 2 active display(s), including displays set to Manual Only.',
					{ exact: true }
				)
			)
			.toBeVisible();
		expect(mockMutation).not.toHaveBeenCalled();

		await dialog.getByRole('button', { name: 'Turn All TVs On' }).click();

		await vi.waitFor(() => expect(mockMutation).toHaveBeenCalledTimes(1));
		expect(fnName(mockMutation.mock.calls[0][0])).toBe('displayPower:sendBulkCommand');
		expect(mockMutation.mock.calls[0][1]).toEqual({ action: 'on' });

		// Cancelling the Turn Off confirmation never broadcasts.
		await page.getByRole('button', { name: 'All TVs Off' }).click();
		await expect
			.element(dialog.getByText(/Turn Off command to all 2 active display/))
			.toBeVisible();
		await dialog.getByRole('button', { name: 'Cancel' }).click();
		expect(mockMutation).toHaveBeenCalledTimes(1);
	});

	it('edits the Global Default schedule, applies Monday to weekdays, and saves (#321)', async () => {
		renderPowerScheduleCard(
			[makeDisplay('disp-1', 'Lobby TV')],
			makePowerState({
				globalSchedule: {
					enabled: false,
					days: cloneWeeklyPowerSchedule(DEFAULT_WEEKLY_POWER_SCHEDULE),
					updatedAt: 0
				}
			})
		);

		await expect.element(page.getByText('Disabled', { exact: true })).toBeVisible();
		await expect
			.element(page.getByTestId('admin-slideshow.global-power-disabled-note'))
			.toBeVisible();

		const enable = page.getByRole('checkbox', {
			name: 'Enable Global Power Schedule (Asia/Taipei)'
		});
		await expect.element(enable).not.toBeChecked();
		await enable.click();
		await expect
			.element(page.getByTestId('admin-slideshow.global-power-disabled-note'))
			.not.toBeInTheDocument();

		await page.getByLabelText('Monday on time').fill('06:00');
		await page.getByLabelText('Monday off time').fill('14:00');
		await page.getByRole('button', { name: 'Apply to Mon–Fri' }).click();
		await expect.element(page.getByLabelText('Tuesday on time')).toHaveValue('06:00');
		await expect.element(page.getByLabelText('Friday off time')).toHaveValue('14:00');

		await page.getByRole('button', { name: 'Save Global Schedule' }).click();

		await vi.waitFor(() => expect(mockMutation).toHaveBeenCalledTimes(1));
		expect(fnName(mockMutation.mock.calls[0][0])).toBe('displayPower:saveGlobalSchedule');
		const payload = mockMutation.mock.calls[0][1] as {
			enabled: boolean;
			days: Record<string, { enabled: boolean; onTime: string; offTime: string }>;
		};
		expect(payload.enabled).toBe(true);
		expect(payload.days.mon).toEqual({ enabled: true, onTime: '06:00', offTime: '14:00' });
		expect(payload.days.tue).toEqual({ enabled: true, onTime: '06:00', offTime: '14:00' });
		expect(payload.days.fri).toEqual({ enabled: true, onTime: '06:00', offTime: '14:00' });
		expect(payload.days.sat).toEqual({ enabled: false, onTime: '07:30', offTime: '17:30' });
	});

	it('creates Stay Off and Custom Hours date overrides, excluding Manual Only displays (#321)', async () => {
		const displays = [
			makeDisplay('disp-main', 'Main Lobby TV'),
			makeDisplay('disp-manual', 'Hallway TV')
		];

		renderPowerScheduleCard(
			displays,
			makePowerState({
				configs: [makeConfig('disp-manual', { scheduleMode: 'manual' })]
			})
		);

		await page.getByLabelText('Override start date').fill('2026-12-21');
		await page.getByLabelText('Override end date').fill('2026-12-23');
		await page.getByLabelText('Override label').fill('Winter Break');
		await page.getByRole('button', { name: 'Add Date Override' }).click();

		await vi.waitFor(() => expect(mockMutation).toHaveBeenCalledTimes(1));
		expect(fnName(mockMutation.mock.calls[0][0])).toBe('displayPower:createOverride');
		expect(mockMutation.mock.calls[0][1]).toEqual({
			startDate: '2026-12-21',
			endDate: '2026-12-23',
			kind: 'off',
			label: 'Winter Break',
			targetScope: 'all',
			displayIds: []
		});

		await page.getByLabelText('Override action').selectOptions('custom');
		await page.getByLabelText('Override start date').fill('2026-12-24');
		await page.getByLabelText('Override end date').fill('2026-12-24');
		await page.getByLabelText('Override on time').fill('09:00');
		await page.getByLabelText('Override off time').fill('11:30');
		await page.getByLabelText('Override target scope').selectOptions('displays');

		const manualNote = page.getByTestId('admin-slideshow.override-manual-note');
		await expect.element(manualNote).toBeVisible();
		expect(manualNote.element().textContent ?? '').toContain('Hallway TV');
		await expect
			.element(page.getByRole('checkbox', { name: 'Hallway TV' }))
			.not.toBeInTheDocument();

		await page.getByRole('checkbox', { name: 'Main Lobby TV' }).click();
		await page.getByRole('button', { name: 'Add Date Override' }).click();

		await vi.waitFor(() => expect(mockMutation).toHaveBeenCalledTimes(2));
		expect(mockMutation.mock.calls[1][1]).toEqual({
			startDate: '2026-12-24',
			endDate: '2026-12-24',
			kind: 'custom',
			onTime: '09:00',
			offTime: '11:30',
			targetScope: 'displays',
			displayIds: ['disp-main']
		});
	});

	it('edits, deletes, and reveals past date overrides (#321)', async () => {
		const displays = [makeDisplay('disp-main', 'Main Lobby TV')];
		const upcoming = makeOverride('ov-upcoming', {
			startDate: '2026-12-21',
			endDate: '2026-12-23',
			kind: 'off',
			label: 'Winter Break',
			targetScope: 'all',
			displayIds: []
		});
		const past = makeOverride('ov-past', {
			startDate: '2026-12-01',
			endDate: '2026-12-02',
			kind: 'custom',
			onTime: '08:00',
			offTime: '10:00',
			label: 'Open House',
			targetScope: 'displays',
			displayIds: ['disp-main' as Id<'displays'>]
		});

		renderPowerScheduleCard(displays, makePowerState({ overrides: [upcoming, past] }));

		await expect.element(page.getByText('Winter Break', { exact: true })).toBeVisible();
		await expect.element(page.getByText('08:00–10:00', { exact: true })).not.toBeInTheDocument();

		await page.getByLabelText('Edit override Winter Break').click();
		await expect.element(page.getByLabelText('Override start date')).toHaveValue('2026-12-21');
		await page.getByLabelText('Override end date').fill('2026-12-22');
		await page.getByRole('button', { name: 'Update Date Override' }).click();

		await vi.waitFor(() => expect(mockMutation).toHaveBeenCalledTimes(1));
		expect(fnName(mockMutation.mock.calls[0][0])).toBe('displayPower:updateOverride');
		expect(mockMutation.mock.calls[0][1]).toEqual({
			overrideId: 'ov-upcoming',
			startDate: '2026-12-21',
			endDate: '2026-12-22',
			kind: 'off',
			label: 'Winter Break',
			targetScope: 'all',
			displayIds: []
		});

		await page.getByLabelText('Edit override Winter Break').click();
		await page.getByRole('button', { name: 'Cancel Edit' }).click();
		await expect.element(page.getByRole('button', { name: 'Add Date Override' })).toBeVisible();

		await expect.element(page.getByText(/Past Overrides \(1\)/)).toBeVisible();
		await page.getByRole('button', { name: /Past Overrides \(1\)/ }).click();
		await expect.element(page.getByText('Open House', { exact: true })).toBeVisible();

		await page.getByLabelText('Delete past override Open House').click();
		await vi.waitFor(() => expect(mockMutation).toHaveBeenCalledTimes(2));
		expect(fnName(mockMutation.mock.calls[1][0])).toBe('displayPower:deleteOverride');
		expect(mockMutation.mock.calls[1][1]).toEqual({ overrideId: 'ov-past' });

		await page.getByLabelText('Delete override Winter Break').click();
		await vi.waitFor(() => expect(mockMutation).toHaveBeenCalledTimes(3));
		expect(mockMutation.mock.calls[2][1]).toEqual({ overrideId: 'ov-upcoming' });
	});
});
