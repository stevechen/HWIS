import { page } from 'vite-plus/test/browser';
import { describe, it, expect, vi, beforeEach } from 'vite-plus/test';
import { render } from 'vitest-browser-svelte';
import { getFunctionName, type FunctionReference } from 'convex/server';
import { SvelteMap } from 'svelte/reactivity';
import { DISPLAY_TOKEN_STORAGE_KEY } from '$lib/display-storage';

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

describe('/display/slideshow pairing and revocation (#303)', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		window.localStorage.clear();
	});

	it('requests and displays a formatted 6-digit pairing code when unpaired', async () => {
		mockMutation.mockImplementation(async (fn: unknown) => {
			if (fnName(fn) === 'displays:requestPairing') {
				return {
					requestId: 'req-1',
					code: '482917',
					claimSecret: 'secret-abc',
					expiresAt: Date.now() + 600_000
				};
			}
			return {};
		});

		mockUseQuery.mockImplementation((fn: unknown, argsFn: () => unknown) => {
			const args = argsFn();
			if (args === 'skip') return { data: undefined, isLoading: false, error: undefined };
			if (fnName(fn) === 'displays:watchPairingStatus') {
				return {
					data: { status: 'pending', expiresAt: Date.now() + 600_000 },
					isLoading: false,
					error: undefined
				};
			}
			return { data: undefined, isLoading: false, error: undefined };
		});

		render(SlideshowPage);

		await expect.element(page.getByText('Pair This Display')).toBeVisible();
		await expect.element(page.getByTestId('slideshow.pairing-code')).toHaveTextContent('482-917');
	});

	it('renders the authenticated standby screen when a valid display token is stored', async () => {
		window.localStorage.setItem(DISPLAY_TOKEN_STORAGE_KEY, 'valid-token-xyz');
		mockMutation.mockResolvedValue({ updated: true, lastSeenAt: Date.now() });

		mockUseQuery.mockImplementation((fn: unknown, argsFn: () => unknown) => ({
			get data() {
				const args = argsFn();
				if (args === 'skip') return undefined;
				if (fnName(fn) === 'displays:getSession') {
					return { valid: true, displayId: 'disp-1', name: 'Main Lobby TV' };
				}
				return undefined;
			},
			isLoading: false,
			error: undefined
		}));

		render(SlideshowPage);

		await expect.element(page.getByTestId('slideshow.standby')).toBeVisible();
		await expect.element(page.getByText('Connected as Main Lobby TV')).toBeVisible();
	});

	it('clears the stored token and returns to the pairing screen when revoked', async () => {
		window.localStorage.setItem(DISPLAY_TOKEN_STORAGE_KEY, 'revoked-token');
		mockMutation.mockImplementation(async (fn: unknown) => {
			if (fnName(fn) === 'displays:requestPairing') {
				return {
					requestId: 'req-fresh',
					code: '991122',
					claimSecret: 'fresh-secret',
					expiresAt: Date.now() + 600_000
				};
			}
			return {};
		});

		mockUseQuery.mockImplementation((fn: unknown, argsFn: () => unknown) => ({
			get data() {
				const args = argsFn();
				if (args === 'skip') return undefined;
				if (fnName(fn) === 'displays:getSession') {
					return { valid: false };
				}
				if (fnName(fn) === 'displays:watchPairingStatus') {
					return { status: 'pending', expiresAt: Date.now() + 600_000 };
				}
				return undefined;
			},
			isLoading: false,
			error: undefined
		}));

		render(SlideshowPage);

		await expect.element(page.getByTestId('slideshow.pairing-code')).toHaveTextContent('991-122');
		expect(window.localStorage.getItem(DISPLAY_TOKEN_STORAGE_KEY)).toBeNull();
	});

	it('asks the local media daemon to sync when the display playlist payload changes', async () => {
		window.localStorage.setItem(DISPLAY_TOKEN_STORAGE_KEY, 'valid-token-xyz');
		mockMutation.mockResolvedValue({ updated: true, lastSeenAt: Date.now() });

		const playlistState = new SvelteMap<string, MockDisplayPlaylist>();
		playlistState.set('data', {
			displayId: 'disp-1',
			playlistId: 'pl-1',
			playlistName: 'Lobby Loop',
			slides: [],
			schedules: [],
			updatedAt: 100,
			driveLastSyncedAt: null,
			boards: { housesEnabled: true, classesEnabled: true }
		});

		mockUseQuery.mockImplementation((fn: unknown, argsFn: () => unknown) => ({
			get data() {
				if (argsFn() === 'skip') return undefined;
				const name = fnName(fn);
				if (name === 'displays:getSession') {
					return { valid: true, displayId: 'disp-1', name: 'Main Lobby TV' };
				}
				if (name === 'slideshow:getForDisplay') {
					return playlistState.get('data');
				}
				return undefined;
			},
			isLoading: false,
			error: undefined
		}));

		const syncCalls: RequestInit[] = [];
		const fetchSpy = vi.spyOn(window, 'fetch').mockImplementation((input, init) => {
			const url =
				typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
			if (url.endsWith('/sync')) {
				syncCalls.push(init ?? {});
			}
			return Promise.resolve(
				new Response(
					JSON.stringify({ ok: true, downloaded: 0, skipped: 0, pruned: 0, failed: 0 }),
					{
						status: 200,
						headers: { 'Content-Type': 'application/json' }
					}
				)
			);
		});

		try {
			render(SlideshowPage);

			await vi.waitFor(() => expect(syncCalls).toHaveLength(1));
			expect(syncCalls[0]).toMatchObject({
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: '{}'
			});

			// Saving a playlist bumps updatedAt
			const updated = playlistState.get('data');
			if (!updated) throw new Error('missing playlist state');
			playlistState.set('data', { ...updated, updatedAt: 200 });
			await vi.waitFor(() => expect(syncCalls).toHaveLength(2));

			// A Google Drive media sync bumps driveLastSyncedAt without changing updatedAt
			const synced = playlistState.get('data');
			if (!synced) throw new Error('missing playlist state');
			playlistState.set('data', { ...synced, driveLastSyncedAt: Date.now() });
			await vi.waitFor(() => expect(syncCalls).toHaveLength(3));
		} finally {
			fetchSpy.mockRestore();
		}
	});

	it('asks the local media daemon to sync again after a revoked display is re-paired in the same session', async () => {
		window.localStorage.setItem(DISPLAY_TOKEN_STORAGE_KEY, 'valid-token-xyz');

		const sessions = new SvelteMap<string, { valid: boolean; displayId?: string; name?: string }>();
		sessions.set('valid-token-xyz', { valid: true, displayId: 'disp-1', name: 'Main Lobby TV' });
		let repairClaims = 0;

		mockMutation.mockImplementation(async (fn: unknown) => {
			const name = fnName(fn);
			if (name === 'displays:requestPairing') {
				return {
					requestId: 'req-repair',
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

		const playlistPayload: MockDisplayPlaylist = {
			displayId: 'disp-1',
			playlistId: 'pl-1',
			playlistName: 'Lobby Loop',
			slides: [],
			schedules: [],
			updatedAt: 100,
			driveLastSyncedAt: null,
			boards: { housesEnabled: true, classesEnabled: true }
		};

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
				if (name === 'slideshow:getForDisplay') {
					return playlistPayload;
				}
				return undefined;
			},
			isLoading: false,
			error: undefined
		}));

		const syncCalls: RequestInit[] = [];
		const fetchSpy = vi.spyOn(window, 'fetch').mockImplementation((input) => {
			const url =
				typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
			if (url.endsWith('/sync')) {
				syncCalls.push({});
			}
			return Promise.resolve(
				new Response(JSON.stringify({ ok: true, downloaded: 0, skipped: 0, pruned: 0 }), {
					status: 200,
					headers: { 'Content-Type': 'application/json' }
				})
			);
		});

		try {
			render(SlideshowPage);
			await vi.waitFor(() => expect(syncCalls).toHaveLength(1));

			// An Admin revokes the display; the page drops the token, starts a fresh pairing
			// request and claims it again as soon as the mock Admin approves.
			sessions.set('valid-token-xyz', { valid: false });
			await vi.waitFor(() => expect(repairClaims).toBe(1));

			// Re-pairing the same browser session must POST /sync again even though the
			// playlist payload - and therefore the sync key - never changed.
			await vi.waitFor(() => expect(syncCalls).toHaveLength(2));
			expect(window.localStorage.getItem(DISPLAY_TOKEN_STORAGE_KEY)).toBe('repair-token');
		} finally {
			fetchSpy.mockRestore();
		}
	});
});
