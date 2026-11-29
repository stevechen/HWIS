import { page } from 'vite-plus/test/browser';
import { describe, it, expect, vi, beforeEach } from 'vite-plus/test';
import { render } from 'vitest-browser-svelte';
import { createRawSnippet } from 'svelte';
import { buildViewerSession, type ViewerSessionConfig } from '../mocks/route-mocks';

const mockPageUrl = { pathname: '/', search: '' };
const gotoMock = vi.fn();

vi.mock('convex-svelte', () => ({
	setupConvex: vi.fn(),
	useQuery: vi.fn(),
	useConvexClient: vi.fn(() => ({
		mutation: vi.fn().mockResolvedValue(undefined),
		query: vi.fn().mockResolvedValue({})
	}))
}));

vi.mock('$lib/auth-client', () => ({
	authClient: {
		useSession: vi.fn(() => ({
			subscribe(run: (value: { isPending: boolean; data: unknown }) => void) {
				run({ isPending: false, data: null });
				return () => {};
			}
		})),
		signOut: vi.fn().mockResolvedValue(undefined)
	}
}));

vi.mock('@mmailaender/convex-better-auth-svelte/svelte', () => ({
	createSvelteAuthClient: vi.fn()
}));

vi.mock('$app/navigation', () => ({
	goto: (...args: unknown[]) => gotoMock(...args)
}));

vi.mock('$app/stores', async () => {
	const actual = await vi.importActual('$app/stores');
	return {
		...actual,
		page: {
			subscribe: vi.fn((callback: (value: { url: { pathname: string } }) => void) => {
				callback({ url: mockPageUrl });
				return () => {};
			})
		}
	};
});

vi.mock('$app/environment', () => ({
	browser: true
}));

vi.mock('$lib/stores/theme', () => {
	function subscribe(run: (value: 'light' | 'dark') => void) {
		run('light');
		return () => {};
	}
	return {
		theme: {
			subscribe,
			init: vi.fn(),
			toggle: vi.fn(),
			setTheme: vi.fn()
		}
	};
});

vi.mock('$lib/viewer.svelte', () => ({
	useViewer: vi.fn()
}));

import Layout from '$src/routes/+layout.svelte';

function viewerFor(config: ViewerSessionConfig) {
	return buildViewerSession(config);
}

function hybridSession() {
	return viewerFor({
		role: 'teacher',
		status: 'active',
		departmentRoles: { international: 'teacher', esl: 'teacher' }
	});
}

function renderLayout() {
	return render(Layout, {
		props: { children: createRawSnippet(() => ({ render: () => '<span>CHILD</span>' })) }
	});
}

const switcher = () => page.getByRole('group', { name: 'Department switcher' });

describe('root layout department switcher', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		localStorage.clear();
		mockPageUrl.pathname = '/evaluations';
		mockPageUrl.search = '';
	});

	it('renders the HWIS/ESL pill for hybrid staff, persists current department, and navigates on switch', async () => {
		const { useViewer } = await import('$lib/viewer.svelte');
		vi.mocked(useViewer).mockReturnValue(hybridSession());
		await renderLayout();
		await expect.element(switcher()).toBeInTheDocument();
		await expect.element(page.getByRole('button', { name: 'HWIS' })).toBeInTheDocument();
		await vi.waitFor(() => {
			expect(localStorage.getItem('hwis:last-department')).toBe('international');
		});

		await page.getByRole('button', { name: 'ESL' }).click();
		expect(gotoMock).toHaveBeenCalledWith('/esl');
	});

	it('hides the department switcher for single-department staff', async () => {
		const { useViewer } = await import('$lib/viewer.svelte');
		vi.mocked(useViewer).mockReturnValue(viewerFor({ role: 'teacher', status: 'active' }));
		await renderLayout();
		await expect.element(switcher()).not.toBeInTheDocument();
	});
});
