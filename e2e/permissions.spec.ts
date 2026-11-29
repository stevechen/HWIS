import { test, expect } from './fixtures';

test.describe('Permission Tests @smoke @hwis', () => {
	test('unauthenticated user is redirected to login for admin route', async ({ page }) => {
		await page.goto('/admin/students');
		await page.waitForSelector('body.hydrated');
		await page.waitForURL(/\/login/);
		await expect(page).toHaveURL(/\/login/);
		await expect(page.getByRole('button', { name: 'Sign in with Google' })).toBeVisible();
	});

	test.describe('Teacher user redirect from admin routes', () => {
		test.use({ role: 'teacher' });

		test('redirects root / to evaluations when authenticated as teacher', async ({ page }) => {
			await page.goto('/');
			await page.waitForSelector('body.hydrated');
			await expect(page).toHaveURL(/\/evaluations/);
			await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
		});

		const adminRoutes = [
			'/admin/students',
			'/admin/categories',
			'/admin/evaluations',
			'/admin/users',
			'/admin/audit',
			'/admin/classes',
			'/admin/houses',
			'/admin/house-events',
			'/admin/weekly-reports'
		];

		for (const route of adminRoutes) {
			test(`teacher is redirected from ${route} to evaluations`, async ({ page }) => {
				await page.goto(route);
				await page.waitForSelector('body.hydrated');
				await expect(page).toHaveURL(/\/evaluations/);
			});
		}
	});

	test.describe('Admin user redirect from root', () => {
		test.use({ role: 'admin' });

		test('redirects root / to admin when authenticated as admin', async ({ page }) => {
			await page.goto('/');
			await page.waitForSelector('body.hydrated');
			await expect(page).toHaveURL(/\/admin/);
			await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
		});
	});
});
