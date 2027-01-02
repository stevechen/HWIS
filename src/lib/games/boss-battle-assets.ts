import type {
	BossBattleHeroId,
	BossBattleMoveId,
	BossBattleStageId
} from '$convex/shared/games/types';

export const BOSS_BATTLE_ASSET_PREFIX = '/games/boss-battle';
const BASE = BOSS_BATTLE_ASSET_PREFIX;

export type BossBattleSpriteSheetSpec = {
	url: string;
	frameSize: readonly [number, number];
	anchor: readonly [number, number];
	frameCount: number;
	durationsMs: readonly number[];
	loop: boolean;
	events?: Readonly<Record<string, number>>;
};

export type BossBattleHeroAssetPack = {
	master: string;
	idle: BossBattleSpriteSheetSpec;
	attacks?: Record<BossBattleMoveId, BossBattleSpriteSheetSpec>;
	/**
	 * 6-pose action strip used by Heroes without individual 8-frame attack sheets:
	 * [0] ready, [1] lunge/attack, [2] airborne leap wind-up, [3] plunging finisher,
	 * [4] skyward ward/channel cast, [5] hurt/stagger recoil.
	 */
	actions?: BossBattleSpriteSheetSpec;
};

export type BossBattleBossAssetPack = {
	master: string;
	idle: BossBattleSpriteSheetSpec;
	attack: BossBattleSpriteSheetSpec;
	hurt: BossBattleSpriteSheetSpec;
	defeat: BossBattleSpriteSheetSpec;
};

/**
 * Original Fine Hi-Bit pixel-art assets (192px heroes / 243px bosses, 128-color palette)
 * stored under `static/games/boss-battle/`. All frames are 1x lossless RGBA WebP sprite sheets
 * rendered with high-quality smoothing so fractional scales and small thumbnails stay crisp.
 *
 * - Heroes `aegis`, `lyra`, `kael`, `freya`, and `ren` are generated via ASF / Gemini Helium.
 * - Hero `sora` (Ember Mage) and Boss stages `glacius` & `malakor` currently use crisp
 *   material-aware palette-remapped pixel sheets due to image-generation quota reset;
 *   each has its own WebP paths so painted sheets can be dropped in later with zero code edits.
 */
export const BOSS_BATTLE_HERO_ASSETS: Record<BossBattleHeroId, BossBattleHeroAssetPack> = {
	aegis: {
		master: `${BASE}/hero-master.webp`,
		idle: {
			url: `${BASE}/hero-idle-sheet.webp`,
			frameSize: [133, 194],
			anchor: [49, 193],
			frameCount: 2,
			durationsMs: [620, 520],
			loop: true
		},
		attacks: {
			strike: {
				url: `${BASE}/hero-strike-sheet.webp`,
				frameSize: [288, 200],
				anchor: [115, 197],
				frameCount: 8,
				durationsMs: [67, 66, 117, 67, 200, 133, 100, 67],
				loop: false,
				events: { windup: 2, hit: 4 }
			},
			crit: {
				url: `${BASE}/hero-crit-sheet.webp`,
				frameSize: [213, 237],
				anchor: [91, 235],
				frameCount: 8,
				durationsMs: [67, 100, 100, 166, 67, 233, 134, 66],
				loop: false,
				events: { windup: 1, apex: 3, hit: 5 }
			},
			shield: {
				url: `${BASE}/hero-shield-sheet.webp`,
				frameSize: [235, 299],
				anchor: [67, 296],
				frameCount: 8,
				durationsMs: [67, 100, 200, 100, 233, 167, 100, 66],
				loop: false,
				events: { channel: 2, hit: 4 }
			}
		}
	},
	lyra: {
		master: `${BASE}/hero-lyra-master.webp`,
		idle: {
			url: `${BASE}/hero-lyra-idle-sheet.webp`,
			frameSize: [188, 194],
			anchor: [78, 193],
			frameCount: 2,
			durationsMs: [620, 520],
			loop: true
		},
		actions: {
			url: `${BASE}/hero-lyra-actions-sheet.webp`,
			frameSize: [241, 221],
			anchor: [92, 220],
			frameCount: 6,
			durationsMs: [100, 140, 160, 180, 180, 180],
			loop: false
		}
	},
	kael: {
		master: `${BASE}/hero-kael-master.webp`,
		idle: {
			url: `${BASE}/hero-kael-idle-sheet.webp`,
			frameSize: [182, 194],
			anchor: [81, 193],
			frameCount: 2,
			durationsMs: [620, 520],
			loop: true
		},
		actions: {
			url: `${BASE}/hero-kael-actions-sheet.webp`,
			frameSize: [225, 217],
			anchor: [87, 216],
			frameCount: 6,
			durationsMs: [100, 140, 160, 180, 180, 180],
			loop: false
		}
	},
	freya: {
		master: `${BASE}/hero-freya-master.webp`,
		idle: {
			url: `${BASE}/hero-freya-idle-sheet.webp`,
			frameSize: [214, 194],
			anchor: [70, 193],
			frameCount: 2,
			durationsMs: [620, 520],
			loop: true
		},
		actions: {
			url: `${BASE}/hero-freya-actions-sheet.webp`,
			frameSize: [318, 264],
			anchor: [123, 263],
			frameCount: 6,
			durationsMs: [100, 140, 160, 180, 180, 180],
			loop: false
		}
	},
	ren: {
		master: `${BASE}/hero-ren-master.webp`,
		idle: {
			url: `${BASE}/hero-ren-idle-sheet.webp`,
			frameSize: [178, 194],
			anchor: [58, 193],
			frameCount: 2,
			durationsMs: [620, 520],
			loop: true
		},
		actions: {
			url: `${BASE}/hero-ren-actions-sheet.webp`,
			frameSize: [299, 230],
			anchor: [111, 229],
			frameCount: 6,
			durationsMs: [100, 140, 160, 180, 180, 180],
			loop: false
		}
	},
	sora: {
		master: `${BASE}/hero-sora-master.webp`,
		idle: {
			url: `${BASE}/hero-sora-idle-sheet.webp`,
			frameSize: [188, 194],
			anchor: [78, 193],
			frameCount: 2,
			durationsMs: [620, 520],
			loop: true
		},
		actions: {
			url: `${BASE}/hero-sora-actions-sheet.webp`,
			frameSize: [241, 221],
			anchor: [92, 220],
			frameCount: 6,
			durationsMs: [100, 140, 160, 180, 180, 180],
			loop: false
		}
	}
};

function makeBossPack(prefix: string): BossBattleBossAssetPack {
	return {
		master: `${BASE}/${prefix}-master.webp`,
		idle: {
			url: `${BASE}/${prefix}-idle-sheet.webp`,
			frameSize: [227, 245],
			anchor: [87, 244],
			frameCount: 2,
			durationsMs: [680, 560],
			loop: true
		},
		attack: {
			url: `${BASE}/${prefix}-attack-sheet.webp`,
			frameSize: [341, 277],
			anchor: [144, 275],
			frameCount: 8,
			durationsMs: [167, 100, 166, 200, 50, 267, 167, 133],
			loop: false,
			events: { windup: 2, apex: 3, hit: 5 }
		},
		hurt: {
			url: `${BASE}/${prefix}-hurt-sheet.webp`,
			frameSize: [283, 248],
			anchor: [120, 245],
			frameCount: 8,
			durationsMs: [67, 66, 100, 117, 100, 83, 84, 66],
			loop: false
		},
		defeat: {
			url: `${BASE}/${prefix}-defeat-sheet.webp`,
			frameSize: [291, 259],
			anchor: [125, 256],
			frameCount: 7,
			durationsMs: [100, 100, 133, 167, 167, 200, 400],
			loop: false
		}
	};
}

export const BOSS_BATTLE_BOSS_ASSETS: Record<BossBattleStageId, BossBattleBossAssetPack> = {
	cinderjaw: makeBossPack('boss'),
	glacius: makeBossPack('boss-glacius'),
	malakor: makeBossPack('boss-malakor')
};

export const BOSS_BATTLE_ASSETS = {
	backdrop: `${BASE}/backdrop.webp`,
	boss: BOSS_BATTLE_BOSS_ASSETS.cinderjaw,
	hero: {
		master: BOSS_BATTLE_HERO_ASSETS.aegis.master,
		idle: BOSS_BATTLE_HERO_ASSETS.aegis.idle,
		attacks: BOSS_BATTLE_HERO_ASSETS.aegis.attacks!
	}
};

export function listBossBattleAssetPaths(): string[] {
	const paths: string[] = [BOSS_BATTLE_ASSETS.backdrop];
	for (const pack of Object.values(BOSS_BATTLE_BOSS_ASSETS)) {
		paths.push(pack.master, pack.idle.url, pack.attack.url, pack.hurt.url, pack.defeat.url);
	}
	for (const pack of Object.values(BOSS_BATTLE_HERO_ASSETS)) {
		paths.push(pack.master, pack.idle.url);
		if (pack.attacks) {
			paths.push(pack.attacks.strike.url, pack.attacks.crit.url, pack.attacks.shield.url);
		}
		if (pack.actions) {
			paths.push(pack.actions.url);
		}
	}
	return paths;
}

/**
 * Combat SFX clips processed from OpenGameArt.org packs into `static/games/boss-battle/sfx/`.
 * See `static/games/boss-battle/sfx/CREDITS.txt` for full source attribution.
 */
export const BOSS_BATTLE_SFX_ASSETS = {
	dashWhoosh: `${BASE}/sfx/dash-whoosh.mp3`,
	dashShinobi: `${BASE}/sfx/dash-shinobi.mp3`,
	leapCharge: `${BASE}/sfx/leap-charge.mp3`,
	swordSlash: `${BASE}/sfx/sword-slash.mp3`,
	halberdSlash: `${BASE}/sfx/halberd-slash.mp3`,
	shinobiSlash: `${BASE}/sfx/shinobi-slash.mp3`,
	bowShot: `${BASE}/sfx/bow-shot.mp3`,
	magicMissile: `${BASE}/sfx/magic-missile.mp3`,
	fireSpell: `${BASE}/sfx/fire-spell.mp3`,
	critHit: `${BASE}/sfx/crit-hit.mp3`,
	glancingHit: `${BASE}/sfx/glancing-hit.mp3`,
	shieldWard: `${BASE}/sfx/shield-ward.mp3`,
	arcaneCast: `${BASE}/sfx/arcane-cast.mp3`,
	arcaneHit: `${BASE}/sfx/arcane-hit.mp3`,
	wardBlock: `${BASE}/sfx/ward-block.mp3`,
	bossCharge: `${BASE}/sfx/boss-charge.mp3`,
	bossSlam: `${BASE}/sfx/boss-slam.mp3`,
	bossEnrageSlam: `${BASE}/sfx/boss-enrage-slam.mp3`,
	meteorFall: `${BASE}/sfx/meteor-fall.mp3`,
	bossBeam: `${BASE}/sfx/boss-beam.mp3`,
	bossHurt: `${BASE}/sfx/boss-hurt.mp3`,
	bossHurtVoid: `${BASE}/sfx/boss-hurt-void.mp3`,
	bossEnrage: `${BASE}/sfx/boss-enrage.mp3`,
	bossDefeat: `${BASE}/sfx/boss-defeat.mp3`
} as const;

export type BossBattleSfxAssetKey = keyof typeof BOSS_BATTLE_SFX_ASSETS;

export function listBossBattleSfxPaths(): string[] {
	return Object.values(BOSS_BATTLE_SFX_ASSETS);
}
