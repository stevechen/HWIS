import { page } from 'vite-plus/test/browser';
import { describe, it, expect, vi, beforeEach } from 'vite-plus/test';
import { render } from 'vitest-browser-svelte';
import { buildViewerSession, type ViewerSessionConfig } from '../mocks/route-mocks';

const mockPagePath = { pathname: '/evaluations', search: '' };
const gotoMock = vi.fn();

vi.mock('convex-svelte', () => ({
	setupConvex: vi.fn(),
	useQuery: vi.fn(),
	useConvexClient: vi.fn(() => ({
		mutation: vi.fn().mockResolvedValue(undefined),
		query: vi.fn().mockResolvedValue({})
	}))
}));

vi.mock('@mmailaender/convex-better-auth-svelte/svelte', () => ({
	createSvelteAuthClient: vi.fn()
}));

vi.mock('$app/navigation', () => ({
	goto: (...args: unknown[]) => gotoMock(...args)
}));

vi.mock('$app/environment', () => ({
	browser: true
}));

vi.mock('$app/stores', async () => {
	const actual = await vi.importActual('$app/stores');
	return {
		...actual,
		page: {
			subscribe: vi.fn((callback) => {
				callback({ url: mockPagePath });
				return () => {};
			})
		}
	};
});

vi.mock('$lib/viewer.svelte', () => ({
	useViewer: vi.fn()
}));

function viewerFor(config: ViewerSessionConfig) {
	return buildViewerSession(config);
}

import Layout from '$src/routes/+layout.svelte';

describe('access control', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		localStorage.clear();
		mockPagePath.pathname = '/evaluations';
		mockPagePath.search = '';
	});

	it('active admin can access /admin - page content visible and back button hidden', async () => {
		mockPagePath.pathname = '/admin';
		const { useViewer } = await import('$lib/viewer.svelte');
		vi.mocked(useViewer).mockReturnValue(viewerFor({ role: 'admin', status: 'active' }));

		await render(Layout);
		// The Layout renders the header with title "Admin Dashboard" when on /admin
		await expect.element(page.getByText('Admin Dashboard')).toBeInTheDocument();
		await expect.element(page.getByTestId('layout.back-button')).not.toBeInTheDocument();
	});

	it('active admin on /admin/users sees the Back to Admin button', async () => {
		mockPagePath.pathname = '/admin/users';
		const { useViewer } = await import('$lib/viewer.svelte');
		vi.mocked(useViewer).mockReturnValue(viewerFor({ role: 'admin', status: 'active' }));

		await render(Layout);
		await expect.element(page.getByTestId('layout.back-button')).toBeVisible();
		await expect.element(page.getByTestId('layout.back-button')).toHaveTextContent('Back to Admin');
	});

	it('pending user sees modal on /admin', async () => {
		mockPagePath.pathname = '/admin';
		const { useViewer } = await import('$lib/viewer.svelte');
		vi.mocked(useViewer).mockReturnValue(viewerFor({ role: 'teacher', status: 'pending' }));

		await render(Layout);
		await expect.element(page.getByText('Access Restricted')).toBeVisible();
	});

	it('active teacher on /admin redirects to /evaluations without Access Restricted modal', async () => {
		mockPagePath.pathname = '/admin';
		const { useViewer } = await import('$lib/viewer.svelte');
		vi.mocked(useViewer).mockReturnValue(viewerFor({ role: 'teacher', status: 'active' }));

		await render(Layout);
		await vi.waitFor(() => {
			expect(gotoMock).toHaveBeenCalledWith('/evaluations', { replaceState: true });
		});
		await expect.element(page.getByText('Access Restricted')).not.toBeInTheDocument();
	});

	it('active international-only admin on /esl redirects to /admin without Access Restricted modal', async () => {
		mockPagePath.pathname = '/esl';
		const { useViewer } = await import('$lib/viewer.svelte');
		vi.mocked(useViewer).mockReturnValue(viewerFor({ role: 'admin', status: 'active' }));

		await render(Layout);
		await vi.waitFor(() => {
			expect(gotoMock).toHaveBeenCalledWith('/admin', { replaceState: true });
		});
		await expect.element(page.getByText('Access Restricted')).not.toBeInTheDocument();
	});

	it('active ESL admin on /evaluations redirects to /esl without Access Restricted modal', async () => {
		mockPagePath.pathname = '/evaluations';
		const { useViewer } = await import('$lib/viewer.svelte');
		vi.mocked(useViewer).mockReturnValue(
			viewerFor({ role: 'teacher', status: 'active', departmentRoles: { esl: 'admin' } })
		);

		await render(Layout);
		await vi.waitFor(() => {
			expect(gotoMock).toHaveBeenCalledWith('/esl', { replaceState: true });
		});
		await expect.element(page.getByText('Access Restricted')).not.toBeInTheDocument();
	});

	it('active ESL teacher on /esl/admin redirects to /esl without Access Restricted modal', async () => {
		mockPagePath.pathname = '/esl/admin';
		const { useViewer } = await import('$lib/viewer.svelte');
		vi.mocked(useViewer).mockReturnValue(
			viewerFor({ role: 'teacher', status: 'active', departmentRoles: { esl: 'teacher' } })
		);

		await render(Layout);
		await vi.waitFor(() => {
			expect(gotoMock).toHaveBeenCalledWith('/esl', { replaceState: true });
		});
		await expect.element(page.getByText('Access Restricted')).not.toBeInTheDocument();
	});
});
