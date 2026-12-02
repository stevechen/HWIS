import { page } from 'vite-plus/test/browser';
import { describe, it, expect, vi, beforeEach } from 'vite-plus/test';
import { render } from 'vitest-browser-svelte';
import { getFunctionName, type FunctionReference } from 'convex/server';

const mockUseQuery = vi.fn();
const mockMutation = vi.fn();

vi.mock('convex-svelte', () => ({
	useQuery: (...args: unknown[]) => mockUseQuery(...args),
	useConvexClient: vi.fn(() => ({
		mutation: (...args: unknown[]) => mockMutation(...args),
		query: vi.fn()
	}))
}));

import AdminSlideshowPage from '$src/routes/admin/slideshow/+page.svelte';

function fnName(fn: unknown): string {
	return getFunctionName(fn as FunctionReference<'mutation'>);
}

describe('/admin/slideshow paired displays management (#303)', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it('approves a 6-digit pairing code with a display name', async () => {
		mockUseQuery.mockReturnValue({ data: [], isLoading: false, error: undefined });
		mockMutation.mockResolvedValue({ displayId: 'disp-1', name: 'Main Lobby TV' });

		render(AdminSlideshowPage);

		await page.getByLabelText('6-Digit Pairing Code').fill('482-917');
		await page.getByLabelText('Display Name').fill('Main Lobby TV');
		await page.getByRole('button', { name: 'Approve Display' }).click();

		await expect.element(page.getByText(/Paired "Main Lobby TV"/)).toBeVisible();
		expect(mockMutation).toHaveBeenCalledTimes(1);
		expect(fnName(mockMutation.mock.calls[0][0])).toBe('displays:approvePairing');
		expect(mockMutation.mock.calls[0][1]).toEqual({
			code: '482-917',
			name: 'Main Lobby TV'
		});
	});

	it('lists paired displays and revokes an active display in one click', async () => {
		mockUseQuery.mockReturnValue({
			data: [
				{
					_id: 'disp-active',
					name: 'Main Lobby TV',
					status: 'active',
					createdAt: 1700000000000,
					revokedAt: null,
					lastSeenAt: 1700000100000
				},
				{
					_id: 'disp-old',
					name: 'Old Hallway TV',
					status: 'revoked',
					createdAt: 1690000000000,
					revokedAt: 1695000000000,
					lastSeenAt: null
				}
			],
			isLoading: false,
			error: undefined
		});
		mockMutation.mockResolvedValue({ revoked: true });

		render(AdminSlideshowPage);

		await expect.element(page.getByText('Main Lobby TV')).toBeVisible();
		await expect.element(page.getByText('Old Hallway TV')).toBeVisible();

		await page.getByRole('button', { name: 'Revoke' }).click();

		await expect.element(page.getByText(/Revoked "Main Lobby TV"/)).toBeVisible();
		expect(mockMutation).toHaveBeenCalledTimes(1);
		expect(fnName(mockMutation.mock.calls[0][0])).toBe('displays:revoke');
		expect(mockMutation.mock.calls[0][1]).toEqual({ displayId: 'disp-active' });
	});
});
