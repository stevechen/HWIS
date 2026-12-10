import { page } from 'vite-plus/test/browser';
import { describe, it, expect, vi, beforeEach } from 'vite-plus/test';
import { render } from 'vitest-browser-svelte';
import { getFunctionName, type FunctionReference } from 'convex/server';
import { DISPLAY_TOKEN_STORAGE_KEY } from '$lib/display-storage';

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
});
