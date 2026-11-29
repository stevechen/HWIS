import { test, expect } from './fixtures';

/**
 * Session E2E Tests
 *
 * These tests verify session management behavior including:
 * - Session persistence across navigation
 * - Logout functionality
 * - Unauthenticated redirect security
 *
 * Note: Server-side session invalidation when user status changes is tested
 * directly against real Convex handlers in src/convex/users.sessionInvalidation.test.ts.
 */
test.describe('Session Management @session @auth-sequential @hwis', () => {
	test.describe('Session Persistence', () => {
		test.describe('Admin', () => {
			test.use({ role: 'admin' });

			test('admin session persists across page navigation', async ({ page }) => {
				await page.goto('/admin');
				await page.waitForSelector('body.hydrated');

				await page.goto('/admin/students');
				await page.waitForSelector('body.hydrated');
				await expect(page.getByRole('button', { name: 'Add new student' })).toBeVisible();

				await page.goto('/admin/users');
				await page.waitForSelector('body.hydrated');
				await expect(page.getByTestId('admin-users.root')).toBeVisible();
				await expect(page.getByRole('heading', { name: 'Manage Users' })).toBeVisible();
			});
		});

		test.describe('Teacher', () => {
			test.use({ role: 'teacher' });

			test('teacher session persists across page navigation', async ({ page }) => {
				await page.goto('/evaluations');
				await page.waitForSelector('body.hydrated');
				await expect(page.getByRole('heading', { name: 'My Evaluations' })).toBeVisible();

				await page.goto('/evaluations/new');
				await page.waitForSelector('body.hydrated');
				await expect(page.getByRole('heading', { name: 'New Evaluation' })).toBeVisible();

				await page.goto('/');
				await page.waitForSelector('body.hydrated');
				await expect(page).toHaveURL(/\/evaluations/);
				await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
			});
		});
	});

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

	test.describe('Session Security', () => {
		test('unauthenticated user cannot access admin pages', async ({ page }) => {
			await page.goto('/admin');
			await page.waitForSelector('body.hydrated');
			await expect(page).toHaveURL(/\/login/);
			await expect(page.getByRole('button', { name: 'Sign in with Google' })).toBeVisible();
		});

		test('unauthenticated user cannot access student pages', async ({ page }) => {
			await page.goto('/admin/students');
			await page.waitForSelector('body.hydrated');
			await expect(page).toHaveURL(/\/login/);
			await expect(page.getByRole('button', { name: 'Sign in with Google' })).toBeVisible();
		});
	});
});
