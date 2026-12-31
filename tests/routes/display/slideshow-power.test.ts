import { page } from 'vite-plus/test/browser';
import { describe, it, expect, vi, beforeEach } from 'vite-plus/test';
import { flushSync, tick } from 'svelte';
import { render } from 'vitest-browser-svelte';
import { getFunctionName, type FunctionReference } from 'convex/server';
import { SvelteMap } from 'svelte/reactivity';
import { DISPLAY_TOKEN_STORAGE_KEY } from '$lib/display-storage';
import {
	cloneWeeklyPowerSchedule,
	DEFAULT_WEEKLY_POWER_SCHEDULE,
	toTaipeiDateParts,
	type DayKey,
	type DisplayPowerConfigPayload
} from '$convex/shared/display_power';

type MockDisplayPlaylist = {
	displayId: string;
	playlistId: string | null;
	playlistName: string | null;
	slides: unknown[];
	schedules: unknown[];
	updatedAt: number;
	driveLastSyncedAt: number | null;
	boards: { housesEnabled: boolean; classesEnabled: boolean };
};

type MockSession = { valid: boolean; displayId?: string; name?: string };

type FetchRecord = { url: string; init?: RequestInit };

async function flushReactiveWork(): Promise<void> {
	flushSync();
	await tick();
	await Promise.resolve();
}

const mockUseQuery = vi.fn();
const mockMutation = vi.fn();

vi.mock('convex-svelte', () => ({
	useQuery: (...args: unknown[]) => mockUseQuery(...args),
	useConvexClient: vi.fn(() => ({
		mutation: (...args: unknown[]) => mockMutation(...args),
		query: vi.fn()
	}))
}));

import SlideshowPage from '$src/routes/display/slideshow/+page.svelte';

function fnName(fn: unknown): string {
	return getFunctionName(fn as FunctionReference<'query'>);
}

function requestUrl(input: RequestInfo | URL): string {
	if (typeof input === 'string') return input;
	if (input instanceof URL) return input.toString();
	return input.url;
}

function requestJsonBody(call: FetchRecord | undefined): Record<string, unknown> {
	const body = call?.init?.body;
	if (typeof body !== 'string') throw new Error('Expected JSON string request body');
	return JSON.parse(body) as Record<string, unknown>;
}

function formatHHMM(totalMinutes: number): string {
	const hours = Math.floor(totalMinutes / 60);
	const minutes = totalMinutes % 60;
	return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

function makePowerPayload(
	overrides: Partial<DisplayPowerConfigPayload> = {}
): DisplayPowerConfigPayload {
	return {
		displayId: 'disp-1',
		scheduleMode: 'manual',
		globalEnabled: false,
		globalDays: cloneWeeklyPowerSchedule(DEFAULT_WEEKLY_POWER_SCHEDULE),
		customDays: null,
		scheduleUpdatedAt: 0,
		overrides: [],
		lastCommand: null,
		lastPowerCommand: null,
		...overrides
	};
}

/** Builds a valid payload whose scheduled window is guaranteed to be in the OFF state now. */
function makeScheduledOffPayload(nowMs: number): DisplayPowerConfigPayload {
	const { dayKey, minutesOfDay } = toTaipeiDateParts(nowMs);
	const days = cloneWeeklyPowerSchedule(DEFAULT_WEEKLY_POWER_SCHEDULE);
	for (const key of Object.keys(days) as DayKey[]) {
		days[key].enabled = false;
	}
	let onMinutes: number;
	let offMinutes: number;
	if (minutesOfDay <= 21 * 60 + 59) {
		onMinutes = minutesOfDay + 60;
		offMinutes = minutesOfDay + 120;
	} else {
		onMinutes = 0;
		offMinutes = 1;
	}
	days[dayKey] = {
		enabled: true,
		onTime: formatHHMM(onMinutes),
		offTime: formatHHMM(offMinutes)
	};
	return makePowerPayload({
		scheduleMode: 'inherit',
		globalEnabled: true,
		globalDays: days
	});
}

function makePlaylist(): MockDisplayPlaylist {
	return {
		displayId: 'disp-1',
		playlistId: 'pl-1',
		playlistName: 'Lobby Loop',
		slides: [],
		schedules: [],
		updatedAt: 100,
		driveLastSyncedAt: null,
		boards: { housesEnabled: true, classesEnabled: true }
	};
}

describe('/display/slideshow live power forwarding and blanking (#320)', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		window.localStorage.clear();
	});

	it('forwards a new lastCommand to the local daemon after token handoff and dedupes command ids', async () => {
		window.localStorage.setItem(DISPLAY_TOKEN_STORAGE_KEY, 'valid-token-xyz');
		mockMutation.mockResolvedValue({ updated: true, lastSeenAt: Date.now() });

		const issuedAt = Date.now();
		const powerState = new SvelteMap<string, DisplayPowerConfigPayload>();
		powerState.set(
			'data',
			makePowerPayload({
				lastCommand: {
					commandId: 'cmd-1',
					action: 'on',
					issuedAt,
					expiresAt: issuedAt + 60_000
				}
			})
		);

		mockUseQuery.mockImplementation((fn: unknown, argsFn: () => unknown) => ({
			get data() {
				if (argsFn() === 'skip') return undefined;
				const name = fnName(fn);
				if (name === 'displays:getSession') {
					return { valid: true, displayId: 'disp-1', name: 'Main Lobby TV' };
				}
				if (name === 'displayPower:getForDisplay') {
					return powerState.get('data');
				}
				return undefined;
			},
			isLoading: false,
			error: undefined
		}));

		const fetchCalls: FetchRecord[] = [];
		const fetchSpy = vi.spyOn(window, 'fetch').mockImplementation((input, init) => {
			fetchCalls.push({ url: requestUrl(input), init });
			return Promise.resolve(
				new Response(JSON.stringify({ ok: true }), {
					status: 200,
					headers: { 'Content-Type': 'application/json' }
				})
			);
		});

		try {
			render(SlideshowPage);

			const commandCalls = () => fetchCalls.filter((call) => call.url.endsWith('/power/command'));

			await vi.waitFor(() => expect(commandCalls()).toHaveLength(1));

			const tokenIdx = fetchCalls.findIndex((call) => call.url.endsWith('/token'));
			const commandIdx = fetchCalls.findIndex((call) => call.url.endsWith('/power/command'));
			expect(tokenIdx).toBeGreaterThanOrEqual(0);
			expect(commandIdx).toBeGreaterThan(tokenIdx);

			const first = commandCalls()[0]!;
			expect(first.url).toBe('http://127.0.0.1:8787/power/command');
			expect(first.init).toMatchObject({
				method: 'POST',
				headers: { 'Content-Type': 'application/json' }
			});
			expect(requestJsonBody(first)).toMatchObject({
				commandId: 'cmd-1',
				action: 'on'
			});

			// Reactive query re-reads with the same commandId must not POST again.
			const current = powerState.get('data');
			if (!current) throw new Error('missing power state');
			powerState.set('data', { ...current, scheduleUpdatedAt: current.scheduleUpdatedAt + 1 });
			await flushReactiveWork();
			expect(commandCalls()).toHaveLength(1);

			// A genuinely new command is forwarded once.
			powerState.set('data', {
				...current,
				lastCommand: {
					commandId: 'cmd-2',
					action: 'off',
					issuedAt: Date.now(),
					expiresAt: Date.now() + 60_000
				}
			});
			await vi.waitFor(() => expect(commandCalls()).toHaveLength(2));
			expect(commandCalls().map((call) => requestJsonBody(call).commandId)).toEqual([
				'cmd-1',
				'cmd-2'
			]);
		} finally {
			fetchSpy.mockRestore();
		}
	});

	it('skips forwarding an already-expired lastCommand', async () => {
		window.localStorage.setItem(DISPLAY_TOKEN_STORAGE_KEY, 'valid-token-xyz');
		mockMutation.mockResolvedValue({ updated: true, lastSeenAt: Date.now() });

		const now = Date.now();
		const powerState = new SvelteMap<string, DisplayPowerConfigPayload>();
		powerState.set(
			'data',
			makePowerPayload({
				lastCommand: {
					commandId: 'cmd-expired',
					action: 'off',
					issuedAt: now - 20 * 60_000,
					expiresAt: now - 10 * 60_000
				}
			})
		);

		mockUseQuery.mockImplementation((fn: unknown, argsFn: () => unknown) => ({
			get data() {
				if (argsFn() === 'skip') return undefined;
				const name = fnName(fn);
				if (name === 'displays:getSession') {
					return { valid: true, displayId: 'disp-1', name: 'Main Lobby TV' };
				}
				if (name === 'displayPower:getForDisplay') {
					return powerState.get('data');
				}
				return undefined;
			},
			isLoading: false,
			error: undefined
		}));

		const fetchCalls: FetchRecord[] = [];
		const fetchSpy = vi.spyOn(window, 'fetch').mockImplementation((input, init) => {
			fetchCalls.push({ url: requestUrl(input), init });
			return Promise.resolve(
				new Response(JSON.stringify({ ok: true }), {
					status: 200,
					headers: { 'Content-Type': 'application/json' }
				})
			);
		});

		try {
			render(SlideshowPage);

			await vi.waitFor(() =>
				expect(fetchCalls.some((call) => call.url.endsWith('/token'))).toBe(true)
			);
			await flushReactiveWork();
			expect(fetchCalls.some((call) => call.url.endsWith('/power/command'))).toBe(false);
		} finally {
			fetchSpy.mockRestore();
		}
	});

	it('renders the powered-off blank screen during scheduled OFF hours and keeps heartbeating', async () => {
		window.localStorage.setItem(DISPLAY_TOKEN_STORAGE_KEY, 'valid-token-xyz');
		const heartbeats: string[] = [];
		mockMutation.mockImplementation(async (fn: unknown) => {
			const name = fnName(fn);
			if (name === 'displays:heartbeat') heartbeats.push(name);
			return { updated: true, lastSeenAt: Date.now() };
		});

		const powerState = new SvelteMap<string, DisplayPowerConfigPayload>();
		powerState.set('data', makeScheduledOffPayload(Date.now()));
		const playlist = makePlaylist();

		mockUseQuery.mockImplementation((fn: unknown, argsFn: () => unknown) => ({
			get data() {
				if (argsFn() === 'skip') return undefined;
				const name = fnName(fn);
				if (name === 'displays:getSession') {
					return { valid: true, displayId: 'disp-1', name: 'Main Lobby TV' };
				}
				if (name === 'slideshow:getForDisplay') {
					return playlist;
				}
				if (name === 'displayPower:getForDisplay') {
					return powerState.get('data');
				}
				return undefined;
			},
			isLoading: false,
			error: undefined
		}));

		const fetchSpy = vi.spyOn(window, 'fetch').mockImplementation(() =>
			Promise.resolve(
				new Response(JSON.stringify({ ok: true, downloaded: 0 }), {
					status: 200,
					headers: { 'Content-Type': 'application/json' }
				})
			)
		);

		try {
			render(SlideshowPage);

			await expect.element(page.getByTestId('slideshow.powered-off')).toBeInTheDocument();
			await expect
				.element(page.getByTestId('slideshow.powered-off'))
				.toHaveAttribute('aria-label', 'Display powered off');
			await expect.element(page.getByTestId('slideshow.player')).not.toBeInTheDocument();
			await expect.element(page.getByTestId('slideshow.standby')).not.toBeInTheDocument();
			await vi.waitFor(() => expect(heartbeats.length).toBeGreaterThanOrEqual(1));
		} finally {
			fetchSpy.mockRestore();
		}
	});

	it('renders the powered-off blank screen during a manual Turn Off override', async () => {
		window.localStorage.setItem(DISPLAY_TOKEN_STORAGE_KEY, 'valid-token-xyz');
		const mutations: string[] = [];
		mockMutation.mockImplementation(async (fn: unknown) => {
			const name = fnName(fn);
			mutations.push(name);
			return { updated: true, lastSeenAt: Date.now() };
		});

		const now = Date.now();
		const powerState = new SvelteMap<string, DisplayPowerConfigPayload>();
		powerState.set(
			'data',
			makePowerPayload({
				lastPowerCommand: {
					commandId: 'cmd-turn-off',
					action: 'off',
					issuedAt: now - 1000,
					expiresAt: now + 60_000
				}
			})
		);

		mockUseQuery.mockImplementation((fn: unknown, argsFn: () => unknown) => ({
			get data() {
				if (argsFn() === 'skip') return undefined;
				const name = fnName(fn);
				if (name === 'displays:getSession') {
					return { valid: true, displayId: 'disp-1', name: 'Main Lobby TV' };
				}
				if (name === 'displayPower:getForDisplay') {
					return powerState.get('data');
				}
				return undefined;
			},
			isLoading: false,
			error: undefined
		}));

		const fetchSpy = vi.spyOn(window, 'fetch').mockImplementation(() =>
			Promise.resolve(
				new Response(JSON.stringify({ ok: true }), {
					status: 200,
					headers: { 'Content-Type': 'application/json' }
				})
			)
		);

		try {
			render(SlideshowPage);

			await expect.element(page.getByTestId('slideshow.powered-off')).toBeInTheDocument();
			await expect.element(page.getByTestId('slideshow.standby')).not.toBeInTheDocument();
			await expect.element(page.getByTestId('slideshow.player')).not.toBeInTheDocument();
			await vi.waitFor(() => expect(mutations).toContain('displays:heartbeat'));
		} finally {
			fetchSpy.mockRestore();
		}
	});

	it('restores the player automatically when effective desired state returns to on', async () => {
		window.localStorage.setItem(DISPLAY_TOKEN_STORAGE_KEY, 'valid-token-xyz');
		mockMutation.mockResolvedValue({ updated: true, lastSeenAt: Date.now() });

		const powerState = new SvelteMap<string, DisplayPowerConfigPayload>();
		powerState.set('data', makeScheduledOffPayload(Date.now()));
		const playlist = makePlaylist();

		mockUseQuery.mockImplementation((fn: unknown, argsFn: () => unknown) => ({
			get data() {
				if (argsFn() === 'skip') return undefined;
				const name = fnName(fn);
				if (name === 'displays:getSession') {
					return { valid: true, displayId: 'disp-1', name: 'Main Lobby TV' };
				}
				if (name === 'slideshow:getForDisplay') {
					return playlist;
				}
				if (name === 'displayPower:getForDisplay') {
					return powerState.get('data');
				}
				return undefined;
			},
			isLoading: false,
			error: undefined
		}));

		const fetchSpy = vi.spyOn(window, 'fetch').mockImplementation(() =>
			Promise.resolve(
				new Response(JSON.stringify({ ok: true, downloaded: 0 }), {
					status: 200,
					headers: { 'Content-Type': 'application/json' }
				})
			)
		);

		try {
			render(SlideshowPage);

			await expect.element(page.getByTestId('slideshow.powered-off')).toBeInTheDocument();
			await expect.element(page.getByTestId('slideshow.player')).not.toBeInTheDocument();

			powerState.set('data', makePowerPayload());

			await expect.element(page.getByTestId('slideshow.player')).toBeInTheDocument();
			await expect.element(page.getByTestId('slideshow.powered-off')).not.toBeInTheDocument();
		} finally {
			fetchSpy.mockRestore();
		}
	});

	it('handles loopback fetch failures gracefully when no local daemon is running', async () => {
		window.localStorage.setItem(DISPLAY_TOKEN_STORAGE_KEY, 'valid-token-xyz');
		mockMutation.mockResolvedValue({ updated: true, lastSeenAt: Date.now() });

		const now = Date.now();
		const powerState = new SvelteMap<string, DisplayPowerConfigPayload>();
		powerState.set(
			'data',
			makePowerPayload({
				lastCommand: {
					commandId: 'cmd-no-daemon',
					action: 'refresh',
					issuedAt: now,
					expiresAt: now + 60_000
				}
			})
		);
		const playlist = makePlaylist();

		mockUseQuery.mockImplementation((fn: unknown, argsFn: () => unknown) => ({
			get data() {
				if (argsFn() === 'skip') return undefined;
				const name = fnName(fn);
				if (name === 'displays:getSession') {
					return { valid: true, displayId: 'disp-1', name: 'Main Lobby TV' };
				}
				if (name === 'slideshow:getForDisplay') {
					return playlist;
				}
				if (name === 'displayPower:getForDisplay') {
					return powerState.get('data');
				}
				return undefined;
			},
			isLoading: false,
			error: undefined
		}));

		const requestedUrls: string[] = [];
		const fetchSpy = vi.spyOn(window, 'fetch').mockImplementation((input) => {
			requestedUrls.push(requestUrl(input));
			return Promise.reject(new TypeError('Failed to fetch'));
		});

		try {
			render(SlideshowPage);

			await expect.element(page.getByTestId('slideshow.player')).toBeInTheDocument();
			await vi.waitFor(() =>
				expect(requestedUrls.some((url) => url.endsWith('/power/command'))).toBe(true)
			);
			await expect.element(page.getByTestId('slideshow.player')).toBeInTheDocument();
		} finally {
			fetchSpy.mockRestore();
		}
	});

	it('resets forwarded command dedupe state when revoked so re-pairing forwards commands again', async () => {
		window.localStorage.setItem(DISPLAY_TOKEN_STORAGE_KEY, 'valid-token-xyz');

		const sessions = new SvelteMap<string, MockSession>();
		sessions.set('valid-token-xyz', { valid: true, displayId: 'disp-1', name: 'Main Lobby TV' });
		let repairClaims = 0;

		mockMutation.mockImplementation(async (fn: unknown) => {
			const name = fnName(fn);
			if (name === 'displays:requestPairing') {
				return {
					requestId: 'req-repair-power',
					code: '313131',
					claimSecret: 'repair-secret',
					expiresAt: Date.now() + 600_000
				};
			}
			if (name === 'displays:claimDisplayToken') {
				repairClaims += 1;
				sessions.set('repair-token', { valid: true, displayId: 'disp-1', name: 'Main Lobby TV' });
				return { displayToken: 'repair-token' };
			}
			return { updated: true, lastSeenAt: Date.now() };
		});

		const now = Date.now();
		const powerState = new SvelteMap<string, DisplayPowerConfigPayload>();
		powerState.set(
			'data',
			makePowerPayload({
				lastCommand: {
					commandId: 'cmd-reuse',
					action: 'on',
					issuedAt: now,
					expiresAt: now + 600_000
				}
			})
		);

		mockUseQuery.mockImplementation((fn: unknown, argsFn: () => unknown) => ({
			get data() {
				const args = argsFn();
				if (args === 'skip') return undefined;
				const name = fnName(fn);
				if (name === 'displays:getSession') {
					return sessions.get((args as { displayToken: string }).displayToken);
				}
				if (name === 'displays:watchPairingStatus') {
					return { status: 'approved', expiresAt: Date.now() + 600_000 };
				}
				if (name === 'displayPower:getForDisplay') {
					return powerState.get('data');
				}
				return undefined;
			},
			isLoading: false,
			error: undefined
		}));

		const fetchCalls: FetchRecord[] = [];
		const fetchSpy = vi.spyOn(window, 'fetch').mockImplementation((input, init) => {
			fetchCalls.push({ url: requestUrl(input), init });
			return Promise.resolve(
				new Response(JSON.stringify({ ok: true }), {
					status: 200,
					headers: { 'Content-Type': 'application/json' }
				})
			);
		});

		try {
			render(SlideshowPage);

			const commandCalls = () => fetchCalls.filter((call) => call.url.endsWith('/power/command'));

			await vi.waitFor(() => expect(commandCalls()).toHaveLength(1));
			expect(requestJsonBody(commandCalls()[0]).commandId).toBe('cmd-reuse');

			sessions.set('valid-token-xyz', { valid: false });
			await vi.waitFor(() => expect(repairClaims).toBe(1));

			// Re-paired display receives the same command from the server and must forward it.
			await vi.waitFor(() => expect(commandCalls()).toHaveLength(2));
			expect(commandCalls().map((call) => requestJsonBody(call).commandId)).toEqual([
				'cmd-reuse',
				'cmd-reuse'
			]);
			expect(window.localStorage.getItem(DISPLAY_TOKEN_STORAGE_KEY)).toBe('repair-token');
		} finally {
			fetchSpy.mockRestore();
		}
	});

	it('blanks an off-hours screen on initial mount even after a schedule edit, while deferring mid-day edits on a live player', async () => {
		window.localStorage.setItem(DISPLAY_TOKEN_STORAGE_KEY, 'valid-token-xyz');
		mockMutation.mockResolvedValue({ updated: true, lastSeenAt: Date.now() });

		const now = Date.now();
		const offAfterEdit = makeScheduledOffPayload(now);
		offAfterEdit.scheduleUpdatedAt = now - 30_000;

		const powerState = new SvelteMap<string, DisplayPowerConfigPayload>();
		powerState.set('data', offAfterEdit);
		const playlist = makePlaylist();

		mockUseQuery.mockImplementation((fn: unknown, argsFn: () => unknown) => ({
			get data() {
				if (argsFn() === 'skip') return undefined;
				const name = fnName(fn);
				if (name === 'displays:getSession') {
					return { valid: true, displayId: 'disp-1', name: 'Main Lobby TV' };
				}
				if (name === 'slideshow:getForDisplay') {
					return playlist;
				}
				if (name === 'displayPower:getForDisplay') {
					return powerState.get('data');
				}
				return undefined;
			},
			isLoading: false,
			error: undefined
		}));

		const fetchSpy = vi.spyOn(window, 'fetch').mockImplementation(() =>
			Promise.resolve(
				new Response(JSON.stringify({ ok: true, downloaded: 0 }), {
					status: 200,
					headers: { 'Content-Type': 'application/json' }
				})
			)
		);

		try {
			render(SlideshowPage);

			// On fresh boot/mount during scheduled OFF hours (even right after a recent edit),
			// it must immediately stay powered off instead of leaking playback.
			await expect.element(page.getByTestId('slideshow.powered-off')).toBeInTheDocument();

			// Turn ON cleanly -> player mounts (`lastAppliedDesiredState` becomes 'on').
			powerState.set('data', makePowerPayload());
			await expect.element(page.getByTestId('slideshow.player')).toBeInTheDocument();

			// Mid-day schedule edit while live playing must defer until the next scheduled transition.
			powerState.set('data', {
				...makeScheduledOffPayload(Date.now()),
				scheduleUpdatedAt: Date.now()
			});
			await flushReactiveWork();
			await expect.element(page.getByTestId('slideshow.player')).toBeInTheDocument();
			await expect.element(page.getByTestId('slideshow.powered-off')).not.toBeInTheDocument();
		} finally {
			fetchSpy.mockRestore();
		}
	});

	it('triggers POST /sync immediately when power schedules or overrides change, but not for manual commands', async () => {
		window.localStorage.setItem(DISPLAY_TOKEN_STORAGE_KEY, 'valid-token-xyz');
		mockMutation.mockResolvedValue({ updated: true, lastSeenAt: Date.now() });

		const initialPower = makePowerPayload({ scheduleMode: 'inherit', globalEnabled: false });
		const powerState = new SvelteMap<string, DisplayPowerConfigPayload>();
		powerState.set('data', initialPower);
		const playlist = makePlaylist();

		mockUseQuery.mockImplementation((fn: unknown, argsFn: () => unknown) => ({
			get data() {
				if (argsFn() === 'skip') return undefined;
				const name = fnName(fn);
				if (name === 'displays:getSession') {
					return { valid: true, displayId: 'disp-1', name: 'Main Lobby TV' };
				}
				if (name === 'slideshow:getForDisplay') {
					return playlist;
				}
				if (name === 'displayPower:getForDisplay') {
					return powerState.get('data');
				}
				return undefined;
			},
			isLoading: false,
			error: undefined
		}));

		const fetchCalls: FetchRecord[] = [];
		const fetchSpy = vi.spyOn(window, 'fetch').mockImplementation((input, init) => {
			fetchCalls.push({ url: requestUrl(input), init });
			return Promise.resolve(
				new Response(JSON.stringify({ ok: true, downloaded: 0 }), {
					status: 200,
					headers: { 'Content-Type': 'application/json' }
				})
			);
		});

		try {
			render(SlideshowPage);

			const syncCalls = () => fetchCalls.filter((call) => call.url.endsWith('/sync'));
			const commandCalls = () => fetchCalls.filter((call) => call.url.endsWith('/power/command'));

			await vi.waitFor(() => expect(syncCalls()).toHaveLength(1));

			// A manual On/Off/Refresh command must forward to /power/command without triggering /sync.
			const now = Date.now();
			powerState.set('data', {
				...initialPower,
				lastCommand: {
					commandId: 'cmd-manual-only',
					action: 'off',
					issuedAt: now,
					expiresAt: now + 60_000
				}
			});
			await vi.waitFor(() => expect(commandCalls()).toHaveLength(1));
			await flushReactiveWork();
			expect(syncCalls()).toHaveLength(1);

			// Enabling the global schedule triggers an immediate /sync.
			powerState.set('data', {
				...initialPower,
				globalEnabled: true,
				scheduleUpdatedAt: now + 100
			});
			await vi.waitFor(() => expect(syncCalls()).toHaveLength(2));

			// Updating weekly hours triggers an immediate /sync.
			const editedDays = cloneWeeklyPowerSchedule(initialPower.globalDays);
			editedDays.mon = { enabled: true, onTime: '07:30', offTime: '16:30' };
			powerState.set('data', {
				...initialPower,
				globalEnabled: true,
				globalDays: editedDays,
				scheduleUpdatedAt: now + 200
			});
			await vi.waitFor(() => expect(syncCalls()).toHaveLength(3));

			// Adding a date override triggers an immediate /sync.
			powerState.set('data', {
				...initialPower,
				globalEnabled: true,
				globalDays: editedDays,
				overrides: [
					{
						id: 'ov-1',
						startDate: '2026-12-25',
						endDate: '2026-12-25',
						kind: 'off',
						targetScope: 'all',
						displayIds: []
					}
				],
				scheduleUpdatedAt: now + 300
			});
			await vi.waitFor(() => expect(syncCalls()).toHaveLength(4));
		} finally {
			fetchSpy.mockRestore();
		}
	});
});
