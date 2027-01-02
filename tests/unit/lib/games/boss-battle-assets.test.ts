import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import {
	BOSS_BATTLE_ASSETS,
	BOSS_BATTLE_ASSET_PREFIX,
	BOSS_BATTLE_BOSS_ASSETS,
	BOSS_BATTLE_HERO_ASSETS,
	listBossBattleAssetPaths,
	listBossBattleSfxPaths,
	type BossBattleSpriteSheetSpec
} from '$lib/games/boss-battle-assets';

function readWebpSize(filePath: string): [number, number] {
	const buf = readFileSync(filePath);
	expect(buf.toString('ascii', 0, 4)).toBe('RIFF');
	expect(buf.toString('ascii', 8, 12)).toBe('WEBP');
	const chunkType = buf.toString('ascii', 12, 16);
	if (chunkType === 'VP8X') {
		const width = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
		const height = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
		return [width, height];
	}
	if (chunkType === 'VP8L') {
		const bits = buf.readUInt32LE(21);
		const width = (bits & 0x3fff) + 1;
		const height = ((bits >> 14) & 0x3fff) + 1;
		return [width, height];
	}
	if (chunkType === 'VP8 ') {
		const width = buf.readUInt16LE(26) & 0x3fff;
		const height = buf.readUInt16LE(28) & 0x3fff;
		return [width, height];
	}
	throw new Error(`Unsupported WebP chunk type ${chunkType} in ${filePath}`);
}

function publicUrlToDisk(url: string): string {
	expect(url.startsWith(`${BOSS_BATTLE_ASSET_PREFIX}/`)).toBe(true);
	return join(process.cwd(), 'static', url.slice(1));
}

describe('Boss Battle static asset manifest', () => {
	it('lists 36 unique assets under static/games/boss-battle/ and every file exists', () => {
		const paths = listBossBattleAssetPaths();
		expect(paths).toHaveLength(36);
		expect(new Set(paths).size).toBe(paths.length);
		for (const url of paths) {
			const diskPath = publicUrlToDisk(url);
			expect(existsSync(diskPath), `Missing asset: ${url}`).toBe(true);
			expect(statSync(diskPath).size, `Empty asset: ${url}`).toBeGreaterThan(0);
		}
	});

	it('matches exact 16:9 backdrop dimensions (1440x810)', () => {
		expect(readWebpSize(publicUrlToDisk(BOSS_BATTLE_ASSETS.backdrop))).toEqual([1440, 810]);
	});

	it('matches frameSize * frameCount x frameHeight for every boss and hero sprite sheet', () => {
		const sheets: BossBattleSpriteSheetSpec[] = [];
		for (const boss of Object.values(BOSS_BATTLE_BOSS_ASSETS)) {
			sheets.push(boss.idle, boss.attack, boss.hurt, boss.defeat);
		}
		for (const hero of Object.values(BOSS_BATTLE_HERO_ASSETS)) {
			sheets.push(hero.idle);
			if (hero.attacks) {
				sheets.push(hero.attacks.strike, hero.attacks.crit, hero.attacks.shield);
			}
			if (hero.actions) {
				sheets.push(hero.actions);
			}
		}
		for (const sheet of sheets) {
			expect(sheet.durationsMs).toHaveLength(sheet.frameCount);
			const [w, h] = readWebpSize(publicUrlToDisk(sheet.url));
			expect([w, h], sheet.url).toEqual([
				sheet.frameSize[0] * sheet.frameCount,
				sheet.frameSize[1]
			]);
		}
	});

	it('lists 24 unique non-empty MP3 SFX files under static/games/boss-battle/sfx/', () => {
		const paths = listBossBattleSfxPaths();
		expect(paths).toHaveLength(24);
		expect(new Set(paths).size).toBe(paths.length);
		for (const url of paths) {
			expect(url.startsWith(`${BOSS_BATTLE_ASSET_PREFIX}/sfx/`)).toBe(true);
			expect(url.endsWith('.mp3')).toBe(true);
			const diskPath = publicUrlToDisk(url);
			expect(existsSync(diskPath), `Missing SFX asset: ${url}`).toBe(true);
			expect(statSync(diskPath).size, `Empty SFX asset: ${url}`).toBeGreaterThan(0);
		}
	});
});
