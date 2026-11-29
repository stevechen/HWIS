import { page } from 'vite-plus/test/browser';
import { describe, it, expect, vi, beforeEach } from 'vite-plus/test';
import { render } from 'vitest-browser-svelte';

const { mockSignIn } = vi.hoisted(() => ({
	mockSignIn: vi.fn().mockResolvedValue(undefined)
}));

vi.mock('$lib/auth-client', () => ({
	authClient: {
		useSession: vi.fn(() => ({
			subscribe: vi.fn((callback) => {
				callback({ data: null, isPending: false });
				return () => {};
			})
		})),
		signIn: {
			social: mockSignIn
		},
		signOut: vi.fn().mockResolvedValue({ error: null })
	}
}));

vi.mock('$app/navigation', () => ({
	goto: vi.fn()
}));

import LoginPage from '$src/routes/login/+page.svelte';

describe('Login Page', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it('triggers Google SSO when clicking Sign in with Google', async () => {
		await render(LoginPage);
		const button = page.getByRole('button', { name: 'Sign in with Google' });
		await expect.element(button).toBeInTheDocument();
		await button.click();
		expect(mockSignIn).toHaveBeenCalledWith({ provider: 'google' });
	});

	it('displays domain restriction note and links to public legal pages', async () => {
		await render(LoginPage);
		await expect.element(page.getByText(/Only for HWIS staffs/i)).toBeInTheDocument();
		await expect
			.element(page.getByRole('link', { name: 'Privacy Policy' }))
			.toHaveAttribute('href', '/privacy');
		await expect
			.element(page.getByRole('link', { name: 'Terms of Service' }))
			.toHaveAttribute('href', '/terms');
	});
});
