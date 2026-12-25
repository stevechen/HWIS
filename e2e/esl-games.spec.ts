import { test, expect } from './fixtures';
import { getTestSuffix } from './helpers';
import { cleanupByTag } from './convex-client';

/**
 * End-to-end ESL Review Games journey:
 * Question Set authoring + bulk CSV import -> share -> Launch Wizard ->
 * full-viewport Brawl Arena gameplay (hiding ESL nav) -> mini-game ->
 * manual override + Undo -> reload persistence -> Victory Podium -> Play Again.
 */
test.describe('ESL Review Games @esl', () => {
	test.use({ role: 'esladmin' });

	let suffix: string;
	let e2eTag: string;
	let setTitle: string;

	test.beforeEach(async ({ page }) => {
		suffix = getTestSuffix('esl-games');
		e2eTag = `e2e-test_${suffix}`;
		setTitle = `E2E_Games_Set_${suffix}`;
		await page.goto(`/esl/games?e2eTag=${encodeURIComponent(e2eTag)}`);
		await page.waitForSelector('body.hydrated');
	});

	test.afterEach(async () => {
		await cleanupByTag('esl', e2eTag);
	});

	test('creates and shares a set, bulk-imports questions, plays Brawl Arena fullscreen, resumes after reload, and replays', async ({
		page
	}) => {
		await expect(page.getByTestId('esl.nav.games')).toBeVisible();
		await expect(page.getByTestId('esl-games.title')).toBeVisible();

		// 1. Create a new Question Set with a Curriculum Book tag pill + Units 1 & 2
		await page.getByTestId('esl-games.new-set').click();
		await expect(page).toHaveURL(/\/esl\/games\/sets\/new/);
		await page.getByLabel('Title').fill(setTitle);
		await page.getByTestId('book-pill-oxford-discover-3').click();
		await page.getByTestId('unit-checkbox-1').check();
		await page.getByTestId('unit-checkbox-2').check();

		// 2. Bulk-import 2 MC questions with locked order (Option A is always right)
		await page.getByTestId('set-editor.bulk-import').click();
		await page
			.getByTestId('bulk-import.textarea')
			.fill(
				[
					'Question,A,B,C,Correct,Keep Order',
					'Synonym for happy?,joyful,angry,tired,A,yes',
					'Past tense of go?,went,goed,going,A,yes'
				].join('\n')
			);
		await expect(page.getByTestId('bulk-import.preview')).toBeVisible();
		await page.getByTestId('bulk-import.confirm').click();
		await expect(page.getByText('Questions (2)')).toBeVisible();

		// 3. Add 1 Open Prompt and toggle Shared visibility in the draft, then save atomically
		await page.getByTestId('set-editor.add-open').click();
		await expect(page.getByText('Questions (3)')).toBeVisible();
		await page.getByRole('button', { name: 'Share with ESL' }).click();
		await expect(page.getByText('Shared with ESL')).toBeVisible();
		await page.getByTestId('set-editor.save-top').click();
		await expect(page).toHaveURL(/\/esl\/games\/sets\/(?!new)/);
		await expect(page.getByText('Questions (3)')).toBeVisible();
		await expect(page.getByText('Shared with ESL')).toBeVisible();

		// 4. Launch Brawl Arena from this set
		await page.getByTestId('set-editor.play-set').click();
		await expect(page).toHaveURL(/\/esl\/games\/launch\?setId=/);
		await expect(page.getByTestId('launch.question-count')).toContainText('3 compatible questions');

		// Keep only Mystery Boxes enabled for deterministic single-click mini-game flow
		for (const label of [
			'Spin the Wheel',
			'4×4 Minesweeper',
			'Soccer Shot',
			'Bounty Posters',
			'Cast Your Line',
			'Basketball Shot',
			'Stepping Stones'
		]) {
			await page.getByLabel(label).uncheck();
		}
		await page.getByTestId('launch.submit').click();
		await expect(page).toHaveURL(/\/esl\/games\/play\//);

		// 5. Fullscreen play mode hides the ESL nav bar
		await expect(page.getByTestId('esl.nav')).toBeHidden();
		await expect(page.getByTestId('brawl.board')).toBeVisible();
		await expect
			.poll(async () => {
				const imgs = await page
					.locator('img[src^="/api/esl/game-assets/brawl-arena/"]')
					.evaluateAll((nodes) =>
						nodes.map((node) => {
							if (!(node instanceof HTMLImageElement)) {
								return { complete: false, width: 0 };
							}
							return { complete: node.complete, width: node.naturalWidth };
						})
					);
				return imgs.length > 0 && imgs.every((img) => img.complete && img.width > 0);
			})
			.toBe(true);
		await expect(page.getByText('3/3 tiles left')).toBeVisible();

		// 6. Open tile 1 and answer correctly (works whether MC or Open Prompt was shuffled to tile 1)
		await page.getByTestId('brawl.tile-1').click();
		await expect(page.getByTestId('brawl.question-stage')).toBeVisible();
		if (await page.getByTestId('brawl.judge-correct').isVisible()) {
			await page.getByTestId('brawl.reveal-answer').click();
			await expect(page.getByTestId('brawl.model-answer')).toBeVisible();
			await page.getByTestId('brawl.judge-correct').click();
		} else {
			await page.getByTestId('brawl.option-0').click();
		}

		// 7. Play Mystery Boxes and return to the board
		await expect(page.getByTestId('minigame.mystery-boxes')).toBeVisible();
		await page.getByTestId('mystery-box-0').click();
		const skipSwap = page.getByTestId('brawl.skip-swap');
		const continueBtn = page.getByTestId('minigame.continue');
		await expect(skipSwap.or(continueBtn)).toBeVisible();
		if (await skipSwap.isVisible()) {
			await skipSwap.click();
		}
		await continueBtn.click();
		await expect(page.getByTestId('brawl.board')).toBeVisible();
		await expect(page.getByText('2/3 tiles left')).toBeVisible();

		// 8. Exercise manual score override + Undo, then reload to verify persistence
		await page.getByRole('button', { name: 'Add 10 points to Red Sharks' }).click();
		await page.getByTestId('brawl.undo').click();
		await page.reload();
		await page.waitForSelector('body.hydrated');
		await expect(page.getByTestId('brawl.board')).toBeVisible();
		await expect(page.getByText('2/3 tiles left')).toBeVisible();

		// 9. Finish early to Victory Podium and Play Again
		await page.getByTestId('brawl.finish-game').click();
		await expect(page.getByTestId('brawl.podium')).toBeVisible();
		await page.getByTestId('brawl.play-again').click();
		await expect(page.getByTestId('brawl.board')).toBeVisible();
		await expect(page.getByText('3/3 tiles left')).toBeVisible();
	});

	test('auth-gates Brawl Arena media assets behind active ESL staff login', async ({
		page,
		browser
	}) => {
		const url = (path: string) => new URL(path, page.url()).toString();

		// Old public static path must be gone
		const legacyRes = await page.request.get(url('/games/brawl-arena/brand/logo.webp'));
		expect(legacyRes.status()).toBe(404);

		// Unauthenticated callers get 401 for both real and non-existent paths (no enumeration)
		const unauthContext = await browser.newContext({
			storageState: { cookies: [], origins: [] }
		});
		try {
			const unauthReal = await unauthContext.request.get(
				url('/api/esl/game-assets/brawl-arena/brand/logo.webp')
			);
			expect(unauthReal.status()).toBe(401);
			expect(unauthReal.headers()['cache-control']).toBe('no-store');

			const unauthFake = await unauthContext.request.get(
				url('/api/esl/game-assets/brawl-arena/does-not-exist.webp')
			);
			expect(unauthFake.status()).toBe(401);
		} finally {
			await unauthContext.close();
		}

		// International-only teacher (not ESL staff) gets 403
		const intlContext = await browser.newContext({
			storageState: 'e2e/.auth/teacher.json'
		});
		try {
			const intlRes = await intlContext.request.get(
				url('/api/esl/game-assets/brawl-arena/brand/logo.webp')
			);
			expect(intlRes.status()).toBe(403);
		} finally {
			await intlContext.close();
		}

		// Active ESL staff gets 200 with private immutable cache headers
		const logoRes = await page.request.get(url('/api/esl/game-assets/brawl-arena/brand/logo.webp'));
		expect(logoRes.status()).toBe(200);
		expect(logoRes.headers()['content-type']).toBe('image/webp');
		expect(logoRes.headers()['cache-control']).toBe('private, max-age=2592000, immutable');
		expect(logoRes.headers()['vary']).toContain('Cookie');
		expect((await logoRes.body()).byteLength).toBeGreaterThan(0);

		// Range requests return 206 partial content for MP3 audio
		const audioRes = await page.request.get(
			url('/api/esl/game-assets/brawl-arena/sfx/correct.mp3'),
			{ headers: { Range: 'bytes=0-63' } }
		);
		expect(audioRes.status()).toBe(206);
		expect(audioRes.headers()['content-type']).toBe('audio/mpeg');
		expect(audioRes.headers()['content-range']).toMatch(/^bytes 0-63\/\d+$/);
		expect((await audioRes.body()).byteLength).toBe(64);
	});
});
