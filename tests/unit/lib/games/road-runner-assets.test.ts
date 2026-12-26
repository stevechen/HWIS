import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import {
	ROAD_RUNNER_ASSETS,
	ROAD_RUNNER_ASSET_URL_PREFIX,
	getRoadRunnerDiceFaceUrl,
	getRoadRunnerItemSpriteUrl,
	listRoadRunnerAssetUrls,
	type RoadRunnerDiceColor,
	type RoadRunnerItemVisual
} from '$lib/games/road-runner-assets';

function assetUrlToDisk(url: string): string {
	const prefix = `${ROAD_RUNNER_ASSET_URL_PREFIX}/`;
	expect(url.startsWith(prefix), `Unexpected asset URL prefix: ${url}`).toBe(true);
	const relativePath = url.slice(prefix.length);
	return join(process.cwd(), 'private', 'games', 'road-runner', relativePath);
}

describe('Road Runner auth-gated asset manifest', () => {
	it('keeps Road Runner assets completely out of public static/', () => {
		expect(existsSync(join(process.cwd(), 'static', 'games', 'road-runner'))).toBe(false);
	});

	it('lists 79 unique private asset URLs and every one exists on disk', () => {
		const urls = listRoadRunnerAssetUrls();
		expect(urls).toHaveLength(79);
		expect(new Set(urls).size).toBe(79);

		for (const url of urls) {
			expect(url.startsWith(`${ROAD_RUNNER_ASSET_URL_PREFIX}/`)).toBe(true);
			const diskPath = assetUrlToDisk(url);
			expect(existsSync(diskPath), `Missing asset file: ${url}`).toBe(true);
			expect(statSync(diskPath).size, `Empty asset file: ${url}`).toBeGreaterThan(0);
		}
	});

	it('matches the expected category counts', () => {
		expect(Object.keys(ROAD_RUNNER_ASSETS.backgrounds)).toHaveLength(4);
		expect(Object.keys(ROAD_RUNNER_ASSETS.characters)).toHaveLength(12);
		expect(Object.keys(ROAD_RUNNER_ASSETS.items)).toHaveLength(9);
		expect(Object.keys(ROAD_RUNNER_ASSETS.fx)).toHaveLength(9);
		expect(ROAD_RUNNER_ASSETS.dice.green).toHaveLength(6);
		expect(ROAD_RUNNER_ASSETS.dice.pink).toHaveLength(6);
		expect(ROAD_RUNNER_ASSETS.dice.cyan).toHaveLength(6);
		expect(Object.keys(ROAD_RUNNER_ASSETS.sfx)).toHaveLength(27);
	});

	it('resolves dice faces 1..6 for every color and clamps out-of-range faces', () => {
		const colors: RoadRunnerDiceColor[] = ['green', 'pink', 'cyan'];
		for (const color of colors) {
			for (let face = 1; face <= 6; face += 1) {
				const url = getRoadRunnerDiceFaceUrl(color, face);
				expect(url).toBe(`${ROAD_RUNNER_ASSET_URL_PREFIX}/dice/${color}-${face}.webp`);
				expect(existsSync(assetUrlToDisk(url))).toBe(true);
			}
			expect(getRoadRunnerDiceFaceUrl(color, 0)).toBe(ROAD_RUNNER_ASSETS.dice[color][0]);
			expect(getRoadRunnerDiceFaceUrl(color, -5)).toBe(ROAD_RUNNER_ASSETS.dice[color][0]);
			expect(getRoadRunnerDiceFaceUrl(color, 7)).toBe(ROAD_RUNNER_ASSETS.dice[color][5]);
			expect(getRoadRunnerDiceFaceUrl(color, 99)).toBe(ROAD_RUNNER_ASSETS.dice[color][5]);
			expect(getRoadRunnerDiceFaceUrl(color, Number.NaN)).toBe(ROAD_RUNNER_ASSETS.dice[color][0]);
		}
	});

	it('maps all 10 item visuals including taco_bonus to existing sprites', () => {
		const cases: Array<[RoadRunnerItemVisual, string]> = [
			['taco', ROAD_RUNNER_ASSETS.items.taco],
			['burrito', ROAD_RUNNER_ASSETS.items.burrito],
			['crate', ROAD_RUNNER_ASSETS.items.crate],
			['can_beans', ROAD_RUNNER_ASSETS.items.canBeans],
			['can_soup', ROAD_RUNNER_ASSETS.items.canSoup],
			['can_meatballs', ROAD_RUNNER_ASSETS.items.canMeatballs],
			['can_ham', ROAD_RUNNER_ASSETS.items.canHam],
			['can_empty', ROAD_RUNNER_ASSETS.items.canEmpty],
			['can_pineapple', ROAD_RUNNER_ASSETS.items.canPineapple],
			['taco_bonus', ROAD_RUNNER_ASSETS.fx.tacoTime]
		];

		expect(cases).toHaveLength(10);
		for (const [visual, expectedUrl] of cases) {
			const url = getRoadRunnerItemSpriteUrl(visual);
			expect(url).toBe(expectedUrl);
			expect(existsSync(assetUrlToDisk(url)), `Missing sprite for ${visual}: ${url}`).toBe(true);
		}
		expect(getRoadRunnerItemSpriteUrl('taco_bonus')).toBe(
			`${ROAD_RUNNER_ASSET_URL_PREFIX}/fx/taco-time.webp`
		);
	});
});
