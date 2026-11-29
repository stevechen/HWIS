import { page } from 'vite-plus/test/browser';
import { describe, it, expect, vi, beforeEach } from 'vite-plus/test';
import { render } from 'vitest-browser-svelte';
import { createConvexQueryRouter, queryResult } from '../../mocks/convex';

const mockUseQuery = vi.fn();

vi.mock('convex-svelte', () => ({
	useQuery: (...args: unknown[]) => mockUseQuery(...args),
	useConvexClient: vi.fn(() => ({
		mutation: vi.fn().mockResolvedValue(undefined),
		query: vi.fn().mockResolvedValue({})
	}))
}));

vi.mock('@mmailaender/convex-better-auth-svelte/svelte', () => ({
	useAuth: vi.fn(() => ({
		isLoading: false,
		isAuthenticated: true,
		data: { user: { name: 'Test Admin', role: 'admin' } }
	}))
}));

import AdminDashboard from '$src/routes/admin/+page.svelte';

function setPendingCount(count: number) {
	mockUseQuery.mockImplementation(
		createConvexQueryRouter(
			{ 'users:getPendingCount': queryResult(count) },
			queryResult({ role: 'admin' })
		)
	);
}

describe('Admin Dashboard', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		setPendingCount(0);
	});

	it('renders core navigation links and expands settings section on click', async () => {
		await render(AdminDashboard);
		await expect
			.element(page.getByRole('link', { name: 'Student Management' }))
			.toBeInTheDocument();
		await expect.element(page.getByRole('link', { name: 'Categories' })).toBeInTheDocument();
		await expect.element(page.getByRole('link', { name: 'User Accounts' })).toBeInTheDocument();
		await expect.element(page.getByRole('link', { name: 'All Evaluations' })).toBeInTheDocument();
		await expect.element(page.getByRole('link', { name: 'Weekly Reports' })).toBeInTheDocument();

		await page.getByRole('button', { name: 'Settings' }).click();
		await expect.element(page.getByRole('link', { name: 'Backup' })).toBeInTheDocument();
		await expect.element(page.getByRole('link', { name: 'Audit Log' })).toBeInTheDocument();
		await expect.element(page.getByRole('link', { name: 'Archive & Reset' })).toBeInTheDocument();
	});

	it('does not display badge when pending users count is 0', async () => {
		setPendingCount(0);
		await render(AdminDashboard);
		await expect
			.element(page.getByTestId('admin-dashboard.pending-users-badge'))
			.not.toBeInTheDocument();
	});

	it('displays badge with pending count when new users are awaiting approval', async () => {
		setPendingCount(3);
		await render(AdminDashboard);
		const badge = page.getByTestId('admin-dashboard.pending-users-badge');
		await expect.element(badge).toBeInTheDocument();
		await expect.element(badge).toMatchTextContent('3 new');
	});
});
