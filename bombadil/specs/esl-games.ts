import { always, eventually, now } from '@antithesishq/bombadil';
import { isAction } from '@antithesishq/bombadil/actions';
import { extract, weighted, type Fingerprint } from '@antithesishq/bombadil/browser';
import {
	clicks,
	scroll,
	viewports,
	waitOnce
} from '@antithesishq/bombadil/browser/defaults/actions';
import {
	authReady,
	createContextAuthBootstrap,
	createContextRouteProber,
	createReturnToContextAction,
	hasNoNaNText,
	isAllowedHref
} from '../lib/common.ts';

export {
	noConsoleErrors,
	noHttpErrorCodes,
	noUncaughtExceptions,
	noUnhandledPromiseRejections
} from '@antithesishq/bombadil/browser/defaults/properties';
export { authAppHydrates, staysAuthenticated, waitForAuthHydration } from '../lib/common.ts';

const EXIT_TEST_IDS = new Set(['brawl.exit', 'boss-battle.exit', 'road-runner.exit']);
const GAME_EXIT_LABEL_RE = /\b(sign out|log ?out|back to games|back to classroom|exit)\b/i;

const gameState = extract((state) => {
	const currentPath = state.window.location.pathname;
	const inPlay = currentPath.startsWith('/esl/games/play/');
	const navVisible = state.document.querySelector('[data-testid="esl.nav"]') !== null;
	const hasBrawl = state.document.querySelector('[data-testid="brawl.arena"]') !== null;
	const hasBoss = state.document.querySelector('[data-testid="boss-battle.root"]') !== null;
	const hasRoad = state.document.querySelector('[data-testid="road-runner.root"]') !== null;
	const activeRoot = state.document.querySelector(
		'[data-testid="brawl.arena"], [data-testid="boss-battle.root"], [data-testid="road-runner.root"]'
	);
	const enabledButtonCount = activeRoot
		? activeRoot.querySelectorAll('button:not([disabled])').length
		: 0;
	const rootText = activeRoot?.textContent ?? '';
	const hasBrokenGameAsset = Array.from(
		state.document.querySelectorAll('img[src^="/api/esl/game-assets/"]')
	).some((img) => img instanceof HTMLImageElement && img.complete && img.naturalWidth === 0);

	return {
		pathname: currentPath,
		inPlay,
		navVisible,
		hasBrawl,
		hasBoss,
		hasRoad,
		enabledButtonCount,
		rootText,
		hasBrokenGameAsset
	};
});

function isSafeGameClick(fingerprint: Fingerprint): boolean {
	if (fingerprint.inputType === 'file') return false;
	if (fingerprint.href) {
		if (!isAllowedHref(fingerprint.href)) return false;
		if (fingerprint.tag.toLowerCase() === 'a') {
			const normalized = fingerprint.href.replace(/^http:\/\/localhost:\d+/, '');
			if (!normalized.startsWith('/esl/games/play/')) return false;
		}
	}
	if (fingerprint.testId && EXIT_TEST_IDS.has(fingerprint.testId)) return false;
	const label = `${fingerprint.accessibleName ?? ''} ${fingerprint.textContent ?? ''}`.trim();
	if (label && GAME_EXIT_LABEL_RE.test(label)) return false;
	return true;
}

const gameClicks = clicks
	.filter((action) => {
		if (!isAction(action, 'Click')) return true;
		return isSafeGameClick(action.Click.fingerprint);
	})
	.when(authReady);

export const authBootstrap = createContextAuthBootstrap('/esl/games');

export const navHiddenDuringFullscreenPlay = always(
	() => !authReady.current || !gameState.current.inPlay || !gameState.current.navVisible
);

export const gameSurfaceMounts = always(
	now(() => authReady.current && gameState.current.inPlay).implies(
		eventually(
			() =>
				!gameState.current.inPlay ||
				gameState.current.hasBrawl ||
				gameState.current.hasBoss ||
				gameState.current.hasRoad
		).within(10, 'seconds')
	)
);

export const neverDeadlockedOnActivePlay = always(
	now(
		() =>
			authReady.current &&
			(gameState.current.hasBrawl || gameState.current.hasBoss || gameState.current.hasRoad)
	).implies(
		eventually(
			() =>
				!(gameState.current.hasBrawl || gameState.current.hasBoss || gameState.current.hasRoad) ||
				gameState.current.enabledButtonCount >= 1
		).within(10, 'seconds')
	)
);

export const noNaNInGameUi = always(
	() => !authReady.current || hasNoNaNText(gameState.current.rootText)
);

export const gameMediaNeverBroken = always(
	() => !authReady.current || !gameState.current.hasBrokenGameAsset
);

export const gameActions = weighted([
	[68, gameClicks],
	[10, createContextRouteProber()],
	[10, viewports],
	[7, scroll],
	[5, waitOnce]
]).when(authReady);

export const returnToGame = createReturnToContextAction('/esl/games/play/');
