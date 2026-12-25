import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { ARCADE_MASCOTS } from '$lib/games/mascots';
import {
	BRAWL_ASSETS,
	BRAWL_ASSET_URL_PREFIX,
	getFishingSpriteUrl,
	getMascotImageUrl,
	getMinesweeperSpriteUrl,
	getQuestionBackgroundUrl,
	getRewardSpriteUrl,
	getTileBadgeUrl
} from '$lib/games/brawl-assets';

function assetUrlToDisk(url: string): string {
	const prefix = `${BRAWL_ASSET_URL_PREFIX}/`;
	expect(url.startsWith(prefix), `Unexpected asset URL prefix: ${url}`).toBe(true);
	const relativePath = url.slice(prefix.length);
	return join(process.cwd(), 'private', 'games', 'brawl-arena', relativePath);
}

describe('Brawl Arena auth-gated asset manifest', () => {
	it('keeps Brawl Arena assets completely out of public static/', () => {
		expect(existsSync(join(process.cwd(), 'static', 'games', 'brawl-arena'))).toBe(false);
		expect(existsSync(join(process.cwd(), 'static', 'games'))).toBe(false);
	});

	it('maps every mascot ID in ARCADE_MASCOTS to an existing private mascot WebP asset', () => {
		for (const mascot of ARCADE_MASCOTS) {
			const url = getMascotImageUrl(mascot.id);
			expect(url).toMatch(/^\/api\/esl\/game-assets\/brawl-arena\/mascots\/mascot-\d{2}\.webp$/);
			expect(existsSync(assetUrlToDisk(url)), `Missing asset for ${mascot.id}: ${url}`).toBe(true);
		}
		expect(getMascotImageUrl('unknown-id')).toBe(BRAWL_ASSETS.mascots.blaze);
	});

	it('references existing files under private/games/brawl-arena for every manifest slot', () => {
		const allUrls: string[] = [
			BRAWL_ASSETS.brand.logo,
			BRAWL_ASSETS.brand.wordmark,
			...Object.values(BRAWL_ASSETS.mascots),
			BRAWL_ASSETS.backgrounds.board,
			BRAWL_ASSETS.backgrounds.podium,
			...BRAWL_ASSETS.backgrounds.questions,
			...Object.values(BRAWL_ASSETS.backgrounds.miniGames),
			...BRAWL_ASSETS.tileBadges,
			...BRAWL_ASSETS.posters,
			...BRAWL_ASSETS.stones,
			...Object.values(BRAWL_ASSETS.sprites)
		];

		expect(allUrls.length).toBe(85);
		for (const url of allUrls) {
			expect(existsSync(assetUrlToDisk(url)), `Missing asset file: ${url}`).toBe(true);
		}
	});

	it('maps every SFX cue in BRAWL_ASSETS.sfx to an existing non-empty private MP3 file', () => {
		const entries = Object.entries(BRAWL_ASSETS.sfx);
		expect(entries.length).toBe(21);
		for (const [name, url] of entries) {
			expect(url).toMatch(/^\/api\/esl\/game-assets\/brawl-arena\/sfx\/[a-z0-9-]+\.mp3$/);
			const diskPath = assetUrlToDisk(url);
			expect(existsSync(diskPath), `Missing SFX file for ${name}: ${url}`).toBe(true);
			expect(statSync(diskPath).size, `Empty SFX file for ${name}: ${url}`).toBeGreaterThan(0);
		}
	});

	it('wraps tile badges and question backgrounds deterministically', () => {
		expect(getTileBadgeUrl(0)).toBe(BRAWL_ASSETS.tileBadges[0]);
		expect(getTileBadgeUrl(BRAWL_ASSETS.tileBadges.length)).toBe(BRAWL_ASSETS.tileBadges[0]);
		expect(getQuestionBackgroundUrl(0)).toBe(BRAWL_ASSETS.backgrounds.questions[0]);
		expect(getQuestionBackgroundUrl(BRAWL_ASSETS.backgrounds.questions.length)).toBe(
			BRAWL_ASSETS.backgrounds.questions[0]
		);
	});

	it('resolves reward, fishing, and minesweeper sprites for every outcome variant', () => {
		expect(getRewardSpriteUrl({ kind: 'lose_all', label: 'Lose All' })).toBe(
			BRAWL_ASSETS.sprites.poison
		);
		expect(getRewardSpriteUrl({ kind: 'switch_points', label: 'Switch' })).toBe(
			BRAWL_ASSETS.sprites.boxPurple
		);
		expect(getRewardSpriteUrl({ kind: 'all_teams', delta: 10, label: 'All +10' })).toBe(
			BRAWL_ASSETS.sprites.boxYellow
		);
		expect(getRewardSpriteUrl({ kind: 'points', delta: -10, label: '-10' })).toBe(
			BRAWL_ASSETS.sprites.bombTick
		);
		expect(getRewardSpriteUrl({ kind: 'points', delta: 100, label: '+100' })).toBe(
			BRAWL_ASSETS.sprites.trophy
		);
		expect(getRewardSpriteUrl({ kind: 'points', delta: 50, label: '+50' })).toBe(
			BRAWL_ASSETS.sprites.gemPurple
		);
		expect(getRewardSpriteUrl({ kind: 'points', delta: 25, label: '+25' })).toBe(
			BRAWL_ASSETS.sprites.gemBag
		);
		expect(getRewardSpriteUrl({ kind: 'points', delta: 10, label: '+10' })).toBe(
			BRAWL_ASSETS.sprites.coins
		);

		expect(getFishingSpriteUrl({ kind: 'switch_points', label: 'Switch' })).toBe(
			BRAWL_ASSETS.sprites.boxPurple
		);
		expect(getFishingSpriteUrl({ kind: 'all_teams', delta: 10, label: 'All' })).toBe(
			BRAWL_ASSETS.sprites.boxYellow
		);
		expect(getFishingSpriteUrl({ kind: 'points', delta: -50, label: '-50' })).toBe(
			BRAWL_ASSETS.sprites.torpedo
		);
		expect(getFishingSpriteUrl({ kind: 'points', delta: -25, label: '-25' })).toBe(
			BRAWL_ASSETS.sprites.mineCluster
		);
		expect(getFishingSpriteUrl({ kind: 'points', delta: -10, label: '-10' })).toBe(
			BRAWL_ASSETS.sprites.mineSpiky
		);
		expect(getFishingSpriteUrl({ kind: 'points', delta: 50, label: '+50' })).toBe(
			BRAWL_ASSETS.sprites.fish
		);

		expect(getMinesweeperSpriteUrl({ label: 'A1', kind: 'trophy', value: 100 })).toBe(
			BRAWL_ASSETS.sprites.trophy
		);
		expect(getMinesweeperSpriteUrl({ label: 'A2', kind: 'purple_gem', value: 10 })).toBe(
			BRAWL_ASSETS.sprites.gemPurple
		);
		expect(getMinesweeperSpriteUrl({ label: 'A3', kind: 'green_gem', value: 5 })).toBe(
			BRAWL_ASSETS.sprites.gemGreen
		);
		expect(getMinesweeperSpriteUrl({ label: 'B1', kind: 'bomb', value: -25 })).toBe(
			BRAWL_ASSETS.sprites.dynamite3
		);
		expect(getMinesweeperSpriteUrl({ label: 'B2', kind: 'bomb', value: -10 })).toBe(
			BRAWL_ASSETS.sprites.dynamite2
		);
		expect(getMinesweeperSpriteUrl({ label: 'B3', kind: 'bomb', value: -5 })).toBe(
			BRAWL_ASSETS.sprites.dynamite1
		);
	});
});
