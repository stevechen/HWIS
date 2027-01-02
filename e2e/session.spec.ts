import { test, expect } from './fixtures';

/**
 * Session E2E Tests
 *
 * Logout flows stay here because Bombadil blocks sign-out during exploration.
 * Session persistence and unauthenticated redirects are verified in
 * bombadil/specs/role-{admin,teacher,anon}.ts, and server-side session
 * invalidation when user status changes is tested directly against real Convex
 * handlers in src/convex/users.sessionInvalidation.test.ts.
 */
test.describe('Session Management @session @auth-sequential @hwis', () => {
	test.describe('Admin Logout', () => {
		test.use({ role: 'admin' });

		test('admin can logout successfully', async ({ page }) => {
			await page.goto('/admin');
			await page.waitForSelector('body.hydrated');
			await expect(page.getByRole('link', { name: 'Student Management' })).toBeVisible();

			const signOutButton = page.getByRole('button', { name: /sign out|logout/i });
			await expect(signOutButton).toBeVisible();
			await signOutButton.click();

			await expect(page).toHaveURL(/\/login/);
			await expect(page.getByRole('button', { name: 'Sign in with Google' })).toBeVisible();
		});
	});

	test.describe('Teacher Logout', () => {
		test.use({ role: 'teacher' });

		test('teacher can logout successfully', async ({ page }) => {
			await page.goto('/evaluations');
			await page.waitForSelector('body.hydrated');
			await expect(page.getByRole('heading', { name: 'My Evaluations' })).toBeVisible();

			const signOutButton = page.getByRole('button', { name: /sign out|logout/i });
			await expect(signOutButton).toBeVisible();
			await signOutButton.click();

			await expect(page).toHaveURL(/\/login/);
			await expect(page.getByRole('button', { name: 'Sign in with Google' })).toBeVisible();
		});
	});
});
