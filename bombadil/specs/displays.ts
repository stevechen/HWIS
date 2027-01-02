import { always, eventually, now } from '@antithesishq/bombadil';
import { extract, weighted } from '@antithesishq/bombadil/browser';
import { viewports, waitOnce } from '@antithesishq/bombadil/browser/defaults/actions';
import {
	authReady,
	createAuthBootstrap,
	createDomNodeLeakProperty,
	createEventListenerLeakProperty,
	createRouteProber,
	DISPLAY_ROUTES
} from '../lib/common.ts';

export {
	noConsoleErrors,
	noHttpErrorCodes,
	noUncaughtExceptions,
	noUnhandledPromiseRejections
} from '@antithesishq/bombadil/browser/defaults/properties';
export { authAppHydrates, staysAuthenticated, waitForAuthHydration } from '../lib/common.ts';

const boardState = extract((state) => {
	const text = state.document.body?.innerText ?? '';
	const loading = state.document.querySelector('[role="status"][aria-label="Loading"]') !== null;
	const disabled = state.document.querySelector('[data-testid="leaderboard-disabled"]') !== null;
	const loadError =
		text.includes('Failed to load house statistics') ||
		text.includes('Failed to load class statistics');
	const articleCount = state.document.querySelectorAll('article').length;
	const radarSvgs = Array.from(state.document.querySelectorAll('[data-testid="radar-chart"] svg'));
	const radarSvgCount = radarSvgs.length;
	const allRadarsHaveAxesAndLabels =
		radarSvgs.length === 4 &&
		radarSvgs.every(
			(svg) =>
				svg.querySelector('line') !== null &&
				Array.from(svg.querySelectorAll('text')).some((el) =>
					/^[A-Z]$/.test((el.textContent ?? '').trim())
				)
		);
	const hasAllRanks = ['1st', '2nd', '3rd', '4th'].every((rank) => text.includes(rank));
	const hasLanternHeading = Array.from(state.document.querySelectorAll('h1, h2, h3')).some(
		(el) => (el.textContent ?? '').trim() === 'Lantern Row'
	);
	const cnyHouseCount = ['Heracles', 'Wukong', 'Ixbalam', 'Setna'].filter(
		(house) => state.document.querySelector(`[role="img"][aria-label^="${house}:"]`) !== null
	).length;

	return {
		pathname: state.window.location.pathname,
		search: state.window.location.search,
		loading,
		disabled,
		loadError,
		articleCount,
		radarSvgCount,
		allRadarsHaveAxesAndLabels,
		hasAllRanks,
		hasLanternHeading,
		cnyHouseCount
	};
});

export const authBootstrap = createAuthBootstrap('/leaderboard/houses?theme=default');

export const noDomNodeLeak = createDomNodeLeakProperty(2000, 5);
export const noEventListenerLeak = createEventListenerLeakProperty(150, 10);

export const noBoardLoadError = always(() => !boardState.current.loadError);

export const loadingSettles = always(
	now(() => boardState.current.loading).implies(
		eventually(() => !boardState.current.loading).within(10, 'seconds')
	)
);

export const defaultHouseBoardHasFourHousesAndRadars = always(
	now(() => {
		const s = boardState.current;
		return (
			authReady.current && s.pathname === '/leaderboard/houses' && s.search === '?theme=default'
		);
	}).implies(
		eventually(() => {
			const s = boardState.current;
			return (
				s.pathname !== '/leaderboard/houses' ||
				s.search !== '?theme=default' ||
				s.disabled ||
				(s.articleCount === 4 &&
					s.hasAllRanks &&
					s.radarSvgCount === 4 &&
					s.allRadarsHaveAxesAndLabels)
			);
		}).within(10, 'seconds')
	)
);

export const defaultHouseBoardNeverPartial = always(() => {
	const s = boardState.current;
	if (!authReady.current || s.pathname !== '/leaderboard/houses' || s.search !== '?theme=default') {
		return true;
	}
	if (s.loading || s.disabled || s.articleCount === 0) return true;
	return (
		s.articleCount === 4 && s.hasAllRanks && s.radarSvgCount === 4 && s.allRadarsHaveAxesAndLabels
	);
});

export const cnyLanternRowHasFourHouses = always(
	now(() => {
		const s = boardState.current;
		return authReady.current && s.pathname === '/leaderboard/houses' && s.search === '?theme=cny';
	}).implies(
		eventually(() => {
			const s = boardState.current;
			return (
				s.pathname !== '/leaderboard/houses' ||
				s.search !== '?theme=cny' ||
				s.disabled ||
				(s.hasLanternHeading && s.cnyHouseCount === 4)
			);
		}).within(10, 'seconds')
	)
);

export const classBoardRendersClasses = always(
	now(() => authReady.current && boardState.current.pathname === '/leaderboard/classes').implies(
		eventually(() => {
			const s = boardState.current;
			return s.pathname !== '/leaderboard/classes' || s.disabled || s.articleCount >= 1;
		}).within(10, 'seconds')
	)
);

export const displayActions = weighted([
	[40, createRouteProber(DISPLAY_ROUTES)],
	[20, viewports],
	[15, waitOnce]
]).when(authReady);
