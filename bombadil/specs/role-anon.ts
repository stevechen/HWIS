import { always, eventually, now } from '@antithesishq/bombadil';
import { extract, weighted } from '@antithesishq/bombadil/browser';
import { waitOnce } from '@antithesishq/bombadil/browser/defaults/actions';
import {
	createRouteProber,
	hydrated,
	isProtectedDomPresent,
	isPublicPath,
	pathname,
	PUBLIC_PATHS,
	safeClicks,
	spaNavigation
} from '../lib/common.ts';

export {
	noConsoleErrors,
	noHttpErrorCodes,
	noUncaughtExceptions,
	noUnhandledPromiseRejections
} from '@antithesishq/bombadil/browser/defaults/properties';
export { appHydrates, waitForHydration } from '../lib/common.ts';

const pairingCode = extract(
	(state) =>
		state.document.querySelector('[data-testid="slideshow.pairing-code"]')?.textContent?.trim() ??
		null
);

export const protectedRoutesRedirectToLogin = always(
	now(
		() =>
			pathname.current !== '/login' && pathname.current !== '/' && !isPublicPath(pathname.current)
	).implies(eventually(() => pathname.current === '/login').within(10, 'seconds'))
);

export const neverRendersProtectedDom = always(() => !isProtectedDomPresent.current);

export const slideshowKioskShowsPairingCode = always(
	now(() => pathname.current === '/display/slideshow').implies(
		eventually(
			() =>
				pathname.current !== '/display/slideshow' ||
				(pairingCode.current !== null && /^\d{3}-\d{3}$/.test(pairingCode.current))
		).within(10, 'seconds')
	)
);

export const anonActions = weighted([
	[
		45,
		createRouteProber([
			...PUBLIC_PATHS,
			'/',
			'/admin',
			'/admin/students',
			'/admin/categories',
			'/admin/users',
			'/admin/evaluations',
			'/admin/audit',
			'/admin/backup',
			'/evaluations',
			'/evaluations/new',
			'/esl',
			'/esl/admin',
			'/leaderboard/houses',
			'/leaderboard/classes'
		])
	],
	[25, safeClicks],
	[15, spaNavigation],
	[15, waitOnce]
]).when(hydrated);
