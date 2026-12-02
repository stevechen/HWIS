import { test, expect } from './fixtures';
import { getTestSuffix } from './helpers';

const TINY_PNG = Buffer.from(
	'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
	'base64'
);

test.describe('HDTV Slideshow Pairing, Rotation, and Revocation @sequential', () => {
	test.use({ role: 'admin' });

	test('pairs an unauthenticated TV via 6-digit code, rotates slides live, and disconnects immediately on revoke', async ({
		page: adminPage,
		browser
	}) => {
		const suffix = getTestSuffix('slideshow');
		const tvName = `E2E Lobby TV ${suffix}`;

		// Unauthenticated browser context representing the Raspberry Pi behind the HDTV
		const tvContext = await browser.newContext({ viewport: { width: 1280, height: 720 } });
		const tvPage = await tvContext.newPage();

		// Intercept local loopback media requests (no physical Raspberry Pi required)
		await tvPage.route('http://127.0.0.1:8787/media/**', async (route) => {
			await route.fulfill({
				status: 200,
				contentType: 'image/png',
				headers: { 'Access-Control-Allow-Origin': '*' },
				body: TINY_PNG
			});
		});

		try {
			// 1. Unpaired TV opens /display/slideshow without any Google login
			await tvPage.goto('/display/slideshow');
			await tvPage.waitForSelector('body.hydrated');

			const codeLocator = tvPage.getByTestId('slideshow.pairing-code');
			await expect(codeLocator).toBeVisible({ timeout: 15_000 });
			const pairingCode = ((await codeLocator.textContent()) ?? '').trim();
			expect(pairingCode).toMatch(/^\d{3}-\d{3}$/);

			// 2. Admin approves the pairing code from /admin/slideshow
			await adminPage.goto('/admin/slideshow');
			await adminPage.waitForSelector('body.hydrated');

			// Clear any pre-existing slides so this test controls the exact rotation
			while ((await adminPage.getByTestId('admin-slideshow.slide-row').count()) > 0) {
				await adminPage
					.getByTestId('admin-slideshow.slide-row')
					.first()
					.getByRole('button', { name: /^Remove / })
					.click();
				await expect(adminPage.getByRole('status')).toBeVisible({ timeout: 10_000 });
			}

			await adminPage.getByLabel('6-Digit Pairing Code').fill(pairingCode);
			await adminPage.getByLabel('Display Name').fill(tvName);
			await adminPage.getByRole('button', { name: 'Approve Display' }).click();
			await expect(adminPage.getByText(`Paired "${tvName}"`)).toBeVisible({ timeout: 10_000 });

			// 3. TV automatically transitions to connected standby with zero Google login
			await expect(tvPage.getByTestId('slideshow.standby')).toBeVisible({ timeout: 15_000 });
			await expect(tvPage.getByText(`Connected as ${tvName}`)).toBeVisible({ timeout: 15_000 });

			// 4. Admin adds House Points + Class Leaderboard slides with 3s duration each
			await adminPage.getByRole('button', { name: 'Add House Points' }).click();
			await expect(adminPage.getByTestId('admin-slideshow.slide-row')).toHaveCount(1, {
				timeout: 10_000
			});
			await adminPage.getByLabel('Duration in seconds for House Points').fill('3');
			await adminPage.getByLabel('Duration in seconds for House Points').blur();

			await adminPage.getByRole('button', { name: 'Add Class Leaderboard' }).click();
			await expect(adminPage.getByTestId('admin-slideshow.slide-row')).toHaveCount(2, {
				timeout: 10_000
			});
			await adminPage.getByLabel('Duration in seconds for Class Leaderboard').fill('3');
			await adminPage.getByLabel('Duration in seconds for Class Leaderboard').blur();

			// 5. TV receives playlist reactively and rotates from House Points -> Class Leaderboard
			const activeSlide = tvPage.getByTestId('slideshow.active-slide').last();
			await expect(activeSlide).toHaveAttribute('data-slide-kind', 'leaderboard_houses', {
				timeout: 15_000
			});
			await expect(activeSlide).toHaveAttribute('data-slide-kind', 'leaderboard_classes', {
				timeout: 15_000
			});

			// 6. Admin revokes the paired display -> TV immediately returns to pairing screen
			const displayRow = adminPage
				.getByTestId('admin-slideshow.display-row')
				.filter({ hasText: tvName })
				.first();
			await displayRow.getByRole('button', { name: 'Revoke' }).click();
			await expect(adminPage.getByText(`Revoked "${tvName}"`)).toBeVisible({ timeout: 10_000 });

			await expect(tvPage.getByTestId('slideshow.pairing-screen')).toBeVisible({
				timeout: 15_000
			});
			await expect(tvPage.getByTestId('slideshow.pairing-code')).toBeVisible({ timeout: 15_000 });
		} finally {
			// Clean up test playlist slides
			if (!adminPage.isClosed()) {
				const rows = adminPage.getByTestId('admin-slideshow.slide-row');
				const count = await rows.count().catch(() => 0);
				for (let i = 0; i < count; i++) {
					await rows
						.first()
						.getByRole('button', { name: /^Remove / })
						.click()
						.catch(() => {});
				}
			}
			await tvContext.close();
		}
	});
});
