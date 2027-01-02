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
 * Original 16-bit pixel-art assets stored under `static/games/boss-battle/`.
 * All frames are 1x lossless RGBA WebP sprite sheets rendered with nearest-neighbor
 * scaling (`imageSmoothingEnabled = false`).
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
			frameSize: [51, 74],
			anchor: [20, 72],
			frameCount: 2,
			durationsMs: [620, 520],
			loop: true
		},
		attacks: {
			strike: {
				url: `${BASE}/hero-strike-sheet.webp`,
				frameSize: [108, 75],
				anchor: [43, 74],
				frameCount: 8,
				durationsMs: [67, 66, 117, 67, 200, 133, 100, 67],
				loop: false,
				events: { windup: 2, hit: 4 }
			},
			crit: {
				url: `${BASE}/hero-crit-sheet.webp`,
				frameSize: [80, 89],
				anchor: [34, 88],
				frameCount: 8,
				durationsMs: [67, 100, 100, 166, 67, 233, 134, 66],
				loop: false,
				events: { windup: 1, apex: 3, hit: 5 }
			},
			shield: {
				url: `${BASE}/hero-shield-sheet.webp`,
				frameSize: [88, 112],
				anchor: [25, 111],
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
			frameSize: [72, 74],
			anchor: [31, 73],
			frameCount: 2,
			durationsMs: [620, 520],
			loop: true
		},
		actions: {
			url: `${BASE}/hero-lyra-actions-sheet.webp`,
			frameSize: [92, 84],
			anchor: [35, 83],
			frameCount: 6,
			durationsMs: [100, 140, 160, 180, 180, 180],
			loop: false
		}
	},
	kael: {
		master: `${BASE}/hero-kael-master.webp`,
		idle: {
			url: `${BASE}/hero-kael-idle-sheet.webp`,
			frameSize: [70, 74],
			anchor: [32, 73],
			frameCount: 2,
			durationsMs: [620, 520],
			loop: true
		},
		actions: {
			url: `${BASE}/hero-kael-actions-sheet.webp`,
			frameSize: [86, 83],
			anchor: [33, 82],
			frameCount: 6,
			durationsMs: [100, 140, 160, 180, 180, 180],
			loop: false
		}
	},
	freya: {
		master: `${BASE}/hero-freya-master.webp`,
		idle: {
			url: `${BASE}/hero-freya-idle-sheet.webp`,
			frameSize: [82, 74],
			anchor: [28, 73],
			frameCount: 2,
			durationsMs: [620, 520],
			loop: true
		},
		actions: {
			url: `${BASE}/hero-freya-actions-sheet.webp`,
			frameSize: [119, 100],
			anchor: [46, 99],
			frameCount: 6,
			durationsMs: [100, 140, 160, 180, 180, 180],
			loop: false
		}
	},
	ren: {
		master: `${BASE}/hero-ren-master.webp`,
		idle: {
			url: `${BASE}/hero-ren-idle-sheet.webp`,
			frameSize: [68, 74],
			anchor: [25, 73],
			frameCount: 2,
			durationsMs: [620, 520],
			loop: true
		},
		actions: {
			url: `${BASE}/hero-ren-actions-sheet.webp`,
			frameSize: [112, 88],
			anchor: [42, 87],
			frameCount: 6,
			durationsMs: [100, 140, 160, 180, 180, 180],
			loop: false
		}
	},
	sora: {
		master: `${BASE}/hero-sora-master.webp`,
		idle: {
			url: `${BASE}/hero-sora-idle-sheet.webp`,
			frameSize: [72, 74],
			anchor: [31, 73],
			frameCount: 2,
			durationsMs: [620, 520],
			loop: true
		},
		actions: {
			url: `${BASE}/hero-sora-actions-sheet.webp`,
			frameSize: [92, 84],
			anchor: [35, 83],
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
			frameSize: [88, 92],
			anchor: [36, 91],
			frameCount: 9,
			durationsMs: [50, 250, 150, 50, 150, 300, 50, 100, 200],
			loop: true
		},
		attack: {
			url: `${BASE}/${prefix}-attack-sheet.webp`,
			frameSize: [128, 104],
			anchor: [54, 103],
			frameCount: 8,
			durationsMs: [167, 100, 166, 200, 50, 267, 167, 133],
			loop: false,
			events: { windup: 2, apex: 3, hit: 5 }
		},
		hurt: {
			url: `${BASE}/${prefix}-hurt-sheet.webp`,
			frameSize: [106, 93],
			anchor: [45, 92],
			frameCount: 8,
			durationsMs: [67, 66, 100, 117, 100, 83, 84, 66],
			loop: false
		},
		defeat: {
			url: `${BASE}/${prefix}-defeat-sheet.webp`,
			frameSize: [109, 97],
			anchor: [47, 96],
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
