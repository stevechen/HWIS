/**
 * PRIVATE AUTH-GATED ASSETS — files under `private/games/road-runner/` were
 * extracted from `Road Runner Template.pptx` for internal school ESL classroom
 * use only and are NEVER placed in public `static/`. They are served
 * exclusively to authenticated active ESL staff via
 * `src/routes/api/esl/game-assets/[...path]/+server.ts`. Replace those `.webp`
 * artwork files and `sfx/*.mp3` audio files in place with original assets
 * before any public or external release; no component edits are needed because
 * every image and sound path flows through this manifest.
 * See `private/games/road-runner/ASSET_SWAP_GUIDE.md`.
 */
export const ROAD_RUNNER_ASSET_URL_PREFIX = '/api/esl/game-assets/road-runner';
const BASE = ROAD_RUNNER_ASSET_URL_PREFIX;

export type RoadRunnerDiceColor = 'green' | 'pink' | 'cyan';

export type RoadRunnerItemVisual =
	| 'taco'
	| 'burrito'
	| 'crate'
	| 'can_beans'
	| 'can_soup'
	| 'can_meatballs'
	| 'can_ham'
	| 'can_empty'
	| 'can_pineapple'
	| 'taco_bonus';

export const ROAD_RUNNER_ASSETS = {
	backgrounds: {
		map: `${BASE}/backgrounds/map.webp`,
		mapTopLayer: `${BASE}/backgrounds/map-top-layer.webp`,
		question: `${BASE}/backgrounds/question.webp`,
		podium: `${BASE}/backgrounds/podium.webp`
	},
	characters: {
		roadrunnerIdle: `${BASE}/characters/roadrunner-idle.webp`,
		roadrunnerRunA: `${BASE}/characters/roadrunner-run-a.webp`,
		roadrunnerRunB: `${BASE}/characters/roadrunner-run-b.webp`,
		roadrunnerHead: `${BASE}/characters/roadrunner-head.webp`,
		coyoteQa: `${BASE}/characters/coyote-qa.webp`,
		coyoteWin: `${BASE}/characters/coyote-win.webp`,
		coyoteGrenade: `${BASE}/characters/coyote-grenade.webp`,
		coyotePropeller: `${BASE}/characters/coyote-propeller.webp`,
		coyoteRun: `${BASE}/characters/coyote-run.webp`,
		sombrero: `${BASE}/characters/sombrero.webp`,
		gameOver: `${BASE}/characters/game-over.webp`,
		tryAgain: `${BASE}/characters/try-again.webp`
	},
	items: {
		taco: `${BASE}/items/taco.webp`,
		burrito: `${BASE}/items/burrito.webp`,
		crate: `${BASE}/items/crate.webp`,
		canBeans: `${BASE}/items/can-beans.webp`,
		canSoup: `${BASE}/items/can-soup.webp`,
		canMeatballs: `${BASE}/items/can-meatballs.webp`,
		canHam: `${BASE}/items/can-ham.webp`,
		canEmpty: `${BASE}/items/can-empty.webp`,
		canPineapple: `${BASE}/items/can-pineapple.webp`
	},
	fx: {
		anvil: `${BASE}/fx/anvil.webp`,
		grenade: `${BASE}/fx/grenade.webp`,
		puddle: `${BASE}/fx/puddle.webp`,
		kaboom: `${BASE}/fx/kaboom.webp`,
		comicBlast: `${BASE}/fx/comic-blast.webp`,
		glow: `${BASE}/fx/glow.webp`,
		smoke: `${BASE}/fx/smoke.webp`,
		geyser: `${BASE}/fx/geyser.webp`,
		tacoTime: `${BASE}/fx/taco-time.webp`
	},
	dice: {
		green: [
			`${BASE}/dice/green-1.webp`,
			`${BASE}/dice/green-2.webp`,
			`${BASE}/dice/green-3.webp`,
			`${BASE}/dice/green-4.webp`,
			`${BASE}/dice/green-5.webp`,
			`${BASE}/dice/green-6.webp`
		],
		pink: [
			`${BASE}/dice/pink-1.webp`,
			`${BASE}/dice/pink-2.webp`,
			`${BASE}/dice/pink-3.webp`,
			`${BASE}/dice/pink-4.webp`,
			`${BASE}/dice/pink-5.webp`,
			`${BASE}/dice/pink-6.webp`
		],
		cyan: [
			`${BASE}/dice/cyan-1.webp`,
			`${BASE}/dice/cyan-2.webp`,
			`${BASE}/dice/cyan-3.webp`,
			`${BASE}/dice/cyan-4.webp`,
			`${BASE}/dice/cyan-5.webp`,
			`${BASE}/dice/cyan-6.webp`
		]
	},
	sfx: {
		beepTongue: `${BASE}/sfx/beep-tongue.mp3`,
		quickRun: `${BASE}/sfx/quick-run.mp3`,
		bongoFeet: `${BASE}/sfx/bongo-feet.mp3`,
		ohNo: `${BASE}/sfx/oh-no.mp3`,
		tacoBell: `${BASE}/sfx/taco-bell.mp3`,
		coyoteGeniusIntro: `${BASE}/sfx/coyote-genius-intro.mp3`,
		coyoteGenius: `${BASE}/sfx/coyote-genius.mp3`,
		jump: `${BASE}/sfx/jump.mp3`,
		dice: `${BASE}/sfx/dice.mp3`,
		thatsAllFolks: `${BASE}/sfx/thats-all-folks.mp3`,
		spawnPop: `${BASE}/sfx/spawn-pop.mp3`,
		metalWobble: `${BASE}/sfx/metal-wobble.mp3`,
		falling: `${BASE}/sfx/falling.mp3`,
		munch: `${BASE}/sfx/munch.mp3`,
		canBounce: `${BASE}/sfx/can-bounce.mp3`,
		canBounces: `${BASE}/sfx/can-bounces.mp3`,
		laugh: `${BASE}/sfx/laugh.mp3`,
		propeller: `${BASE}/sfx/propeller.mp3`,
		crateBreak: `${BASE}/sfx/crate-break.mp3`,
		crateSpawn: `${BASE}/sfx/crate-spawn.mp3`,
		waterSpray: `${BASE}/sfx/water-spray.mp3`,
		explosion: `${BASE}/sfx/explosion.mp3`,
		tongueOut: `${BASE}/sfx/tongue-out.mp3`,
		meepMeep: `${BASE}/sfx/meep-meep.mp3`,
		mexicanBgm: `${BASE}/sfx/mexican-bgm.mp3`,
		tacoTaco: `${BASE}/sfx/taco-taco.mp3`,
		roadRunnerBgm: `${BASE}/sfx/road-runner-bgm.mp3`
	}
} as const;

export type RoadRunnerSfxName = keyof typeof ROAD_RUNNER_ASSETS.sfx;

const ROAD_RUNNER_ITEM_SPRITES: Record<RoadRunnerItemVisual, string> = {
	taco: ROAD_RUNNER_ASSETS.items.taco,
	burrito: ROAD_RUNNER_ASSETS.items.burrito,
	crate: ROAD_RUNNER_ASSETS.items.crate,
	can_beans: ROAD_RUNNER_ASSETS.items.canBeans,
	can_soup: ROAD_RUNNER_ASSETS.items.canSoup,
	can_meatballs: ROAD_RUNNER_ASSETS.items.canMeatballs,
	can_ham: ROAD_RUNNER_ASSETS.items.canHam,
	can_empty: ROAD_RUNNER_ASSETS.items.canEmpty,
	can_pineapple: ROAD_RUNNER_ASSETS.items.canPineapple,
	taco_bonus: ROAD_RUNNER_ASSETS.fx.tacoTime
};

export function getRoadRunnerDiceFaceUrl(color: RoadRunnerDiceColor, face: number): string {
	const normalized = Number.isFinite(face) ? Math.trunc(face) : 1;
	const clamped = Math.min(6, Math.max(1, normalized));
	const faces = ROAD_RUNNER_ASSETS.dice[color];
	return faces[clamped - 1] ?? faces[0];
}

export function getRoadRunnerItemSpriteUrl(visual: RoadRunnerItemVisual): string {
	return ROAD_RUNNER_ITEM_SPRITES[visual];
}

export function listRoadRunnerAssetUrls(): string[] {
	const urls = new Set<string>();
	for (const url of Object.values(ROAD_RUNNER_ASSETS.backgrounds)) urls.add(url);
	for (const url of Object.values(ROAD_RUNNER_ASSETS.characters)) urls.add(url);
	for (const url of Object.values(ROAD_RUNNER_ASSETS.items)) urls.add(url);
	for (const url of Object.values(ROAD_RUNNER_ASSETS.fx)) urls.add(url);
	for (const colorFaces of Object.values(ROAD_RUNNER_ASSETS.dice)) {
		for (const url of colorFaces) urls.add(url);
	}
	for (const url of Object.values(ROAD_RUNNER_ASSETS.sfx)) urls.add(url);
	return [...urls];
}
