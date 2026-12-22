import { test, expect } from './fixtures';
import { getTestSuffix } from './helpers';

test.describe('HDTV Slideshow Pairing, Multi-Playlist Rotation, and Revocation @sequential', () => {
	test.use({ role: 'admin' });

	test('pairs an unauthenticated TV, builds & assigns a playlist via checklist + Save, rotates live, and disconnects on revoke', async ({
		page: adminPage,
		browser
	}) => {
		const suffix = getTestSuffix('slideshow');
		const tvName = `E2E Lobby TV ${suffix}`;
		const playlistName = `E2E Playlist ${suffix}`;

		// Unauthenticated browser context representing the Raspberry Pi behind the HDTV
		const tvContext = await browser.newContext({ viewport: { width: 1280, height: 720 } });
		const tvPage = await tvContext.newPage();

		try {
			// 1. Unpaired TV opens /display/slideshow without any Google login
			await tvPage.goto('/display/slideshow');
			await tvPage.waitForSelector('body.hydrated');

			const codeLocator = tvPage.getByTestId('slideshow.pairing-code');
			await expect(codeLocator).toBeVisible({ timeout: 15_000 });
			const pairingCode = ((await codeLocator.textContent()) ?? '').trim();
			expect(pairingCode).toMatch(/^\d{3}-\d{3}$/);

			// 2. Admin builds a dedicated playlist in the Playlists tab (unified checklist + explicit Save)
			await adminPage.goto('/admin/slideshow');
			await adminPage.waitForSelector('body.hydrated');

			await adminPage.getByRole('button', { name: 'New Playlist' }).click();
			await adminPage.getByLabel('Playlist name').fill(playlistName);
			await adminPage.getByLabel('Include House Points').click();
			await adminPage.getByLabel('Include Class Leaderboard').click();
			await adminPage.getByLabel('Duration in seconds for House Points').fill('3');
			await adminPage.getByLabel('Duration in seconds for Class Leaderboard').fill('3');
			await adminPage.getByRole('button', { name: 'Save Playlist' }).click();
			await expect(adminPage.getByText(`Saved playlist "${playlistName}"`)).toBeVisible({
				timeout: 10_000
			});

			// 3. Admin approves pairing code and assigns the new playlist to this display
			await adminPage.getByRole('tab', { name: /Displays & Power/ }).click();
			await adminPage.getByLabel('6-Digit Pairing Code').fill(pairingCode);
			await adminPage.getByLabel('Display Name').fill(tvName);
			await adminPage.getByRole('button', { name: 'Approve Display' }).click();
			await expect(adminPage.getByText(`Paired "${tvName}"`)).toBeVisible({ timeout: 10_000 });

			const defaultPicker = adminPage.getByLabel(`Default playlist for ${tvName}`);
			await expect(defaultPicker).toBeVisible({ timeout: 10_000 });
			await defaultPicker.selectOption({ label: playlistName });
			await expect(adminPage.getByRole('status')).toContainText(playlistName, {
				timeout: 10_000
			});

			// 4. TV receives its assigned playlist reactively and rotates House Points -> Class Leaderboard
			const activeSlide = tvPage.getByTestId('slideshow.active-slide').last();
			await expect(activeSlide).toHaveAttribute('data-slide-kind', 'leaderboard_houses', {
				timeout: 15_000
			});
			await expect(activeSlide).toHaveAttribute('data-slide-kind', 'leaderboard_classes', {
				timeout: 15_000
			});

			// 5. Admin revokes the paired display -> TV immediately returns to pairing screen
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
			// Clean up temporary E2E playlist (only possible if it is not Global Default)
			if (!adminPage.isClosed()) {
				try {
					await adminPage.getByRole('tab', { name: /Playlists/ }).click();
					const selector = adminPage.getByLabel('Select playlist');
					const option = selector.locator('option', { hasText: playlistName }).first();
					const optValue = await option.getAttribute('value').catch(() => null);
					if (optValue) {
						await selector.selectOption(optValue);
						const actionsTrigger = adminPage.getByRole('button', { name: 'Playlist actions' });
						if (await actionsTrigger.isVisible().catch(() => false)) {
							await actionsTrigger.click();
							const deleteBtn = adminPage.getByRole('button', {
								name: `Delete playlist ${playlistName}`
							});
							if (await deleteBtn.isVisible().catch(() => false)) {
								await deleteBtn.click();
								await expect(adminPage.getByText(`Deleted playlist "${playlistName}"`))
									.toBeVisible({ timeout: 5_000 })
									.catch(() => {});
							}
						}
					}
				} catch {
					// Ignore cleanup errors if test exited before playlist creation
				}
			}
			await tvContext.close();
		}
	});
});
