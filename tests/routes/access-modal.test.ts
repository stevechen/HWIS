import { page } from 'vite-plus/test/browser';
import { describe, it, expect, beforeEach, vi } from 'vite-plus/test';
import { render } from 'vitest-browser-svelte';
import { createConvexQueryRouter, queryResult } from '../mocks/convex';

const mockPagePath = { pathname: '/evaluations' };
const mockUseQuery = vi.fn();

vi.mock('convex-svelte', () => ({
	setupConvex: vi.fn(),
	useQuery: (...args: unknown[]) => mockUseQuery(...args),
	useConvexClient: vi.fn(() => ({
		mutation: vi.fn().mockResolvedValue(undefined),
		query: vi.fn().mockResolvedValue({})
	}))
}));

vi.mock('@mmailaender/convex-better-auth-svelte/svelte', () => ({
	createSvelteAuthClient: vi.fn(),
	useAuth: vi.fn(() => ({
		isLoading: false,
		isAuthenticated: true,
		data: { user: { name: 'Test Pending', role: 'teacher', status: 'pending' } }
	}))
}));

vi.mock('$app/stores', async () => {
	const actual = await vi.importActual('$app/stores');
	return {
		...actual,
		page: {
			subscribe: (callback: (value: unknown) => void) => {
				callback({ url: mockPagePath });
				return () => {};
			}
		}
	};
});

vi.mock('$lib/auth-client', () => ({
	authClient: {
		signOut: vi.fn().mockResolvedValue({ error: null })
	}
}));

vi.mock('$app/navigation', () => ({
	goto: vi.fn()
}));

const pendingUser = {
	role: 'teacher',
	status: 'pending',
	name: 'Test Pending'
} as const;

import Layout from '$src/routes/+layout.svelte';

describe('access modal', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockPagePath.pathname = '/evaluations';
		mockUseQuery.mockImplementation(
			createConvexQueryRouter(
				{},
				queryResult({ user: pendingUser, actor: { kind: 'staff' }, capabilities: {} })
			)
		);
	});

	it('renders the Access Restricted modal with message and Sign In Again action for pending users', async () => {
		await render(Layout);
		await expect
			.element(page.getByRole('heading', { name: 'Access Restricted' }))
			.toBeInTheDocument();
		await expect
			.element(page.getByText('Your account access has been changed. Please sign in again.'))
			.toBeInTheDocument();
		await expect.element(page.getByRole('button', { name: 'Sign In Again' })).toBeVisible();
	});
});
