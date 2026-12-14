import { page } from 'vite-plus/test/browser';
import { describe, it, expect, vi, beforeEach } from 'vite-plus/test';
import { render } from 'vitest-browser-svelte';
import { createConvexQueryRouter, queryResult } from '../../mocks/convex';

const mockUseQuery = vi.fn();

vi.mock('convex-svelte', () => ({
	useQuery: (...args: unknown[]) => mockUseQuery(...args)
}));

import AuthQueryGateHarness from './auth-query-gate.harness.svelte';

describe('useEslQuery auth seam', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockUseQuery.mockImplementation(
			createConvexQueryRouter({
				'esl/semesters:list': queryResult([{ _id: 's1' }, { _id: 's2' }])
			})
		);
	});

	it('subscribes when the layout context is loaded and allowed', async () => {
		await render(AuthQueryGateHarness, { scope: 'staff', loaded: true, allowed: true });
		await expect.element(page.getByTestId('result')).toHaveTextContent('2');
	});

	it('skips subscriptions during loading or logout when layout auth is not allowed', async () => {
		await render(AuthQueryGateHarness, { scope: 'admin', loaded: false, allowed: false });
		await expect.element(page.getByTestId('result')).toHaveTextContent('skipped');
	});

	it('defaults to open outside an ESL layout for standalone tests', async () => {
		await render(AuthQueryGateHarness, { provideContext: false });
		await expect.element(page.getByTestId('result')).toHaveTextContent('2');
	});
});
