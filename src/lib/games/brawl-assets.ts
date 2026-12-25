import type { BrawlMiniGameId, MinesweeperCell, RewardEffect } from '$convex/shared/games/types';

/**
 * PRIVATE AUTH-GATED ASSETS — files under `private/games/brawl-arena/` were
 * extracted from `Brawl Stars Template copy.pptx` for internal school ESL
 * classroom use only and are NEVER placed in public `static/`. They are served
 * exclusively to authenticated active ESL staff via
 * `src/routes/api/esl/game-assets/[...path]/+server.ts`. Replace those `.webp`
 * artwork files and `sfx/*.mp3` audio files in place with original assets
 * before any public or external release; no component edits are needed because
 * every image and sound path flows through this manifest.
 * See `private/games/brawl-arena/ASSET_SWAP_GUIDE.md`.
 */
export const BRAWL_ASSET_URL_PREFIX = '/api/esl/game-assets/brawl-arena';
const BASE = BRAWL_ASSET_URL_PREFIX;

export const BRAWL_ASSETS = {
	brand: {
		logo: `${BASE}/brand/logo.webp`,
		wordmark: `${BASE}/brand/wordmark.webp`
	},
	mascots: {
		blaze: `${BASE}/mascots/mascot-01.webp`,
		nova: `${BASE}/mascots/mascot-02.webp`,
		pip: `${BASE}/mascots/mascot-03.webp`,
		volt: `${BASE}/mascots/mascot-04.webp`,
		roxy: `${BASE}/mascots/mascot-05.webp`,
		rex: `${BASE}/mascots/mascot-06.webp`,
		tank: `${BASE}/mascots/mascot-07.webp`,
		koi: `${BASE}/mascots/mascot-08.webp`,
		jinx: `${BASE}/mascots/mascot-09.webp`,
		rocket: `${BASE}/mascots/mascot-10.webp`,
		milo: `${BASE}/mascots/mascot-11.webp`,
		echo: `${BASE}/mascots/mascot-12.webp`,
		zest: `${BASE}/mascots/mascot-13.webp`
	} as Record<string, string>,
	backgrounds: {
		board: `${BASE}/backgrounds/board.webp`,
		podium: `${BASE}/backgrounds/podium.webp`,
		questions: [
			`${BASE}/backgrounds/question-01.webp`,
			`${BASE}/backgrounds/question-02.webp`,
			`${BASE}/backgrounds/question-03.webp`,
			`${BASE}/backgrounds/question-04.webp`,
			`${BASE}/backgrounds/question-05.webp`,
			`${BASE}/backgrounds/question-06.webp`
		],
		miniGames: {
			mystery_boxes: `${BASE}/backgrounds/minigame-mystery.webp`,
			spin_wheel: `${BASE}/backgrounds/minigame-wheel.webp`,
			minesweeper: `${BASE}/backgrounds/minigame-minesweeper.webp`,
			soccer_shot: `${BASE}/backgrounds/minigame-soccer.webp`,
			bounty_posters: `${BASE}/backgrounds/minigame-bounty.webp`,
			fishing: `${BASE}/backgrounds/minigame-fishing.webp`,
			basketball_shot: `${BASE}/backgrounds/minigame-basketball.webp`,
			stepping_stones: `${BASE}/backgrounds/minigame-stones.webp`
		} satisfies Record<BrawlMiniGameId, string>
	},
	tileBadges: [
		`${BASE}/tiles/badge-01.webp`,
		`${BASE}/tiles/badge-02.webp`,
		`${BASE}/tiles/badge-03.webp`,
		`${BASE}/tiles/badge-04.webp`,
		`${BASE}/tiles/badge-05.webp`,
		`${BASE}/tiles/badge-06.webp`,
		`${BASE}/tiles/badge-07.webp`,
		`${BASE}/tiles/badge-08.webp`,
		`${BASE}/tiles/badge-09.webp`,
		`${BASE}/tiles/badge-10.webp`,
		`${BASE}/tiles/badge-11.webp`,
		`${BASE}/tiles/badge-12.webp`,
		`${BASE}/tiles/badge-13.webp`,
		`${BASE}/tiles/badge-14.webp`,
		`${BASE}/tiles/badge-15.webp`,
		`${BASE}/tiles/badge-16.webp`
	],
	posters: [
		`${BASE}/sprites/poster-01.webp`,
		`${BASE}/sprites/poster-02.webp`,
		`${BASE}/sprites/poster-03.webp`,
		`${BASE}/sprites/poster-04.webp`,
		`${BASE}/sprites/poster-05.webp`,
		`${BASE}/sprites/poster-06.webp`,
		`${BASE}/sprites/poster-07.webp`
	],
	stones: [
		`${BASE}/sprites/stone-01.webp`,
		`${BASE}/sprites/stone-02.webp`,
		`${BASE}/sprites/stone-03.webp`,
		`${BASE}/sprites/stone-04.webp`,
		`${BASE}/sprites/stone-05.webp`
	],
	sprites: {
		safeClosed: `${BASE}/sprites/safe-closed.webp`,
		safeLocked: `${BASE}/sprites/safe-locked.webp`,
		coins: `${BASE}/sprites/coins.webp`,
		gemGreen: `${BASE}/sprites/gem-green.webp`,
		gemPurple: `${BASE}/sprites/gem-purple.webp`,
		gemBag: `${BASE}/sprites/gem-bag.webp`,
		trophy: `${BASE}/sprites/trophy.webp`,
		boxPurple: `${BASE}/sprites/box-purple.webp`,
		boxYellow: `${BASE}/sprites/box-yellow.webp`,
		bombTick: `${BASE}/sprites/bomb-tick.webp`,
		poison: `${BASE}/sprites/poison.webp`,
		explosionGreen: `${BASE}/sprites/explosion-green.webp`,
		explosionFire: `${BASE}/sprites/explosion-fire.webp`,
		dynamite1: `${BASE}/sprites/dynamite-1.webp`,
		dynamite2: `${BASE}/sprites/dynamite-2.webp`,
		dynamite3: `${BASE}/sprites/dynamite-3.webp`,
		soccerBall: `${BASE}/sprites/soccer-ball.webp`,
		cryPin: `${BASE}/sprites/cry-pin.webp`,
		crySpike: `${BASE}/sprites/cry-spike.webp`,
		fish: `${BASE}/sprites/fish.webp`,
		mineSpiky: `${BASE}/sprites/mine-spiky.webp`,
		mineCluster: `${BASE}/sprites/mine-cluster.webp`,
		torpedo: `${BASE}/sprites/torpedo.webp`,
		fishingRod: `${BASE}/sprites/fishing-rod.webp`,
		basketball: `${BASE}/sprites/basketball.webp`,
		burntMark: `${BASE}/sprites/burnt-mark.webp`
	},
	sfx: {
		tile: `${BASE}/sfx/tile.mp3`,
		correct: `${BASE}/sfx/correct.mp3`,
		wrong: `${BASE}/sfx/wrong.mp3`,
		miss: `${BASE}/sfx/miss.mp3`,
		tick: `${BASE}/sfx/tick.mp3`,
		wheelSpin: `${BASE}/sfx/wheel-spin.mp3`,
		reward: `${BASE}/sfx/reward.mp3`,
		bomb: `${BASE}/sfx/bomb.mp3`,
		loseAll: `${BASE}/sfx/lose-all.mp3`,
		mineBlast: `${BASE}/sfx/mine-blast.mp3`,
		stoneTrap: `${BASE}/sfx/stone-trap.mp3`,
		swap: `${BASE}/sfx/swap.mp3`,
		timerWarn: `${BASE}/sfx/timer-warn.mp3`,
		victory: `${BASE}/sfx/victory.mp3`,
		splash: `${BASE}/sfx/splash.mp3`,
		kick: `${BASE}/sfx/kick.mp3`,
		goal: `${BASE}/sfx/goal.mp3`,
		swish: `${BASE}/sfx/swish.mp3`,
		rimOut: `${BASE}/sfx/rim-out.mp3`,
		hop: `${BASE}/sfx/hop.mp3`,
		posterFlip: `${BASE}/sfx/poster-flip.mp3`
	}
} as const;

export type BrawlSfxName = keyof typeof BRAWL_ASSETS.sfx;

export function getMascotImageUrl(mascotId: string): string {
	return BRAWL_ASSETS.mascots[mascotId] ?? BRAWL_ASSETS.mascots.blaze;
}

export function getTileBadgeUrl(index: number): string {
	return BRAWL_ASSETS.tileBadges[Math.abs(index) % BRAWL_ASSETS.tileBadges.length];
}

export function getQuestionBackgroundUrl(tileIndex: number): string {
	return BRAWL_ASSETS.backgrounds.questions[
		Math.abs(tileIndex) % BRAWL_ASSETS.backgrounds.questions.length
	];
}

export function getRewardSpriteUrl(effect: RewardEffect): string {
	if (effect.kind === 'lose_all') return BRAWL_ASSETS.sprites.poison;
	if (effect.kind === 'switch_points') return BRAWL_ASSETS.sprites.boxPurple;
	if (effect.kind === 'all_teams') return BRAWL_ASSETS.sprites.boxYellow;
	if (effect.delta < 0) return BRAWL_ASSETS.sprites.bombTick;
	if (effect.delta >= 100) return BRAWL_ASSETS.sprites.trophy;
	if (effect.delta >= 50) return BRAWL_ASSETS.sprites.gemPurple;
	if (effect.delta >= 25) return BRAWL_ASSETS.sprites.gemBag;
	return BRAWL_ASSETS.sprites.coins;
}

export function getFishingSpriteUrl(effect: RewardEffect): string {
	if (effect.kind === 'switch_points') return BRAWL_ASSETS.sprites.boxPurple;
	if (effect.kind === 'all_teams') return BRAWL_ASSETS.sprites.boxYellow;
	if (effect.kind === 'points' && effect.delta <= -50) return BRAWL_ASSETS.sprites.torpedo;
	if (effect.kind === 'points' && effect.delta <= -25) return BRAWL_ASSETS.sprites.mineCluster;
	if (effect.kind === 'points' && effect.delta < 0) return BRAWL_ASSETS.sprites.mineSpiky;
	return BRAWL_ASSETS.sprites.fish;
}

export function getMinesweeperSpriteUrl(cell: MinesweeperCell): string {
	if (cell.kind === 'trophy') return BRAWL_ASSETS.sprites.trophy;
	if (cell.kind === 'purple_gem') return BRAWL_ASSETS.sprites.gemPurple;
	if (cell.kind === 'green_gem') return BRAWL_ASSETS.sprites.gemGreen;
	if (cell.value <= -25) return BRAWL_ASSETS.sprites.dynamite3;
	if (cell.value <= -10) return BRAWL_ASSETS.sprites.dynamite2;
	return BRAWL_ASSETS.sprites.dynamite1;
}
