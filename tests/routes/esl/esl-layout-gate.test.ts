import { page } from 'vite-plus/test/browser';
import { describe, it, expect, vi, beforeEach } from 'vite-plus/test';
import { render } from 'vitest-browser-svelte';
import { createRawSnippet } from 'svelte';
import { buildViewerSession, type ViewerSessionConfig } from '../../mocks/route-mocks';

const mockPageState = vi.hoisted(() => ({
	url: new URL('http://localhost/esl')
}));

vi.mock('$app/state', () => ({
	page: mockPageState
}));

vi.mock('$app/navigation', () => ({
	goto: (...args: unknown[]) => gotoMock(...args)
}));

const gotoMock = vi.fn();

vi.mock('$app/environment', () => ({
	browser: true
}));

vi.mock('convex-svelte', () => ({
	setupConvex: vi.fn(),
	useQuery: vi.fn(),
	useConvexClient: vi.fn(() => ({
		mutation: vi.fn().mockResolvedValue(undefined),
		query: vi.fn().mockResolvedValue({})
	}))
}));

vi.mock('$lib/viewer.svelte', () => ({
	useViewer: vi.fn()
}));

import EslLayout from '$src/routes/esl/+layout.svelte';

function viewerFor(config: ViewerSessionConfig) {
	return buildViewerSession(config);
}

function renderEslLayout() {
	return render(EslLayout, {
		props: { children: createRawSnippet(() => ({ render: () => '<span>ESL CONTENT</span>' })) }
	});
}

describe('esl layout auth gate', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockPageState.url = new URL('http://localhost/esl');
	});

	it('shows a spinner and does not bounce while the session is still loading', async () => {
		const { useViewer } = await import('$lib/viewer.svelte');
		vi.mocked(useViewer).mockReturnValue(viewerFor({ auth: { isLoading: true } }));

		renderEslLayout();

		await expect.element(page.getByRole('status', { name: 'Loading' })).toBeInTheDocument();
		await vi.waitFor(() => {
			expect(gotoMock).not.toHaveBeenCalled();
		});
	});

	it('bounces to / once loaded and the user has no ESL access (international-only)', async () => {
		const { useViewer } = await import('$lib/viewer.svelte');
		vi.mocked(useViewer).mockReturnValue(viewerFor({ role: 'teacher', status: 'active' }));

		renderEslLayout();

		await vi.waitFor(() => {
			expect(gotoMock).toHaveBeenCalledWith('/');
		});
	});

	it('renders the ESL shell and children for an ESL admin', async () => {
		const { useViewer } = await import('$lib/viewer.svelte');
		vi.mocked(useViewer).mockReturnValue(
			viewerFor({ role: 'teacher', status: 'active', departmentRoles: { esl: 'admin' } })
		);

		renderEslLayout();

		await expect.element(page.getByTestId('esl.nav')).toBeInTheDocument();
		await expect.element(page.getByText('ESL CONTENT')).toBeInTheDocument();
		await vi.waitFor(() => {
			expect(gotoMock).not.toHaveBeenCalled();
		});
	});

	it('renders department navigation for an ESL teacher (no admin link)', async () => {
		const { useViewer } = await import('$lib/viewer.svelte');
		vi.mocked(useViewer).mockReturnValue(
			viewerFor({
				role: 'teacher',
				status: 'active',
				departmentRoles: { international: 'teacher', esl: 'teacher' }
			})
		);

		renderEslLayout();

		await expect.element(page.getByTestId('esl.nav.home')).toBeInTheDocument();
		await expect.element(page.getByTestId('esl.nav.classroom')).toBeInTheDocument();
		await expect.element(page.getByTestId('esl.nav.schedule')).toBeInTheDocument();
		await expect
			.element(page.getByTestId('esl.nav.schedule'))
			.toHaveAttribute('href', '/esl/schedule/calendar');
		await expect.element(page.getByTestId('esl.nav.calendar')).not.toBeInTheDocument();
		await expect.element(page.getByTestId('esl.nav.games')).toBeInTheDocument();
		await expect.element(page.getByTestId('esl.nav.admin')).not.toBeInTheDocument();
		await expect.element(page.getByTestId('esl.nav.home')).toHaveAttribute('aria-current', 'page');
	});

	it('marks Schedule active on nested calendar and list routes', async () => {
		const { useViewer } = await import('$lib/viewer.svelte');
		vi.mocked(useViewer).mockReturnValue(
			viewerFor({ role: 'teacher', status: 'active', departmentRoles: { esl: 'teacher' } })
		);
		mockPageState.url = new URL('http://localhost/esl/schedule/calendar');

		const view1 = renderEslLayout();

		await expect
			.element(page.getByTestId('esl.nav.schedule'))
			.toHaveAttribute('aria-current', 'page');
		await expect.element(page.getByTestId('esl.nav.home')).not.toHaveAttribute('aria-current');
		view1.unmount();

		mockPageState.url = new URL('http://localhost/esl/schedule');
		renderEslLayout();

		await expect
			.element(page.getByTestId('esl.nav.schedule'))
			.toHaveAttribute('aria-current', 'page');
	});

	it('hides the ESL navigation bar during fullscreen game play', async () => {
		const { useViewer } = await import('$lib/viewer.svelte');
		vi.mocked(useViewer).mockReturnValue(
			viewerFor({ role: 'teacher', status: 'active', departmentRoles: { esl: 'teacher' } })
		);
		mockPageState.url = new URL('http://localhost/esl/games/play/session-123');

		renderEslLayout();

		await expect.element(page.getByTestId('esl.nav')).not.toBeInTheDocument();
		await expect.element(page.getByText('ESL CONTENT')).toBeInTheDocument();
	});

	it('renders the ESL shell for a super user without explicit departmentRoles', async () => {
		const { useViewer } = await import('$lib/viewer.svelte');
		vi.mocked(useViewer).mockReturnValue(
			viewerFor({
				role: 'super',
				status: 'active'
			})
		);

		renderEslLayout();

		await expect.element(page.getByTestId('esl.nav')).toBeInTheDocument();
		await expect.element(page.getByText('ESL CONTENT')).toBeInTheDocument();
	});
});
