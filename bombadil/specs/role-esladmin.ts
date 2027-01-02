import { always, eventually, now } from '@antithesishq/bombadil';
import { extract, weighted } from '@antithesishq/bombadil/browser';
import { scroll, waitOnce } from '@antithesishq/bombadil/browser/defaults/actions';
import {
	authBootstrapped,
	authReady,
	createAuthBootstrap,
	createRouteProber,
	ESL_ADMIN_ROUTES,
	ESL_TEACHER_ROUTES,
	pathname,
	safeClicks,
	spaNavigation
} from '../lib/common.ts';

export {
	noConsoleErrors,
	noHttpErrorCodes,
	noUncaughtExceptions,
	noUnhandledPromiseRejections
} from '@antithesishq/bombadil/browser/defaults/properties';
export { authAppHydrates, staysAuthenticated, waitForAuthHydration } from '../lib/common.ts';

const hasHwisAdminDom = extract(
	(state) =>
		state.document.querySelector(
			'[data-testid="admin-users.root"], [data-testid="audit.table"], [data-testid="admin-evaluations.unenrolled"]'
		) !== null
);

export const authBootstrap = createAuthBootstrap('/esl/admin');

export const forbiddenHwisRoutesRedirectToEsl = always(
	now(
		() =>
			authBootstrapped.current &&
			(pathname.current === '/admin' ||
				pathname.current.startsWith('/admin/') ||
				pathname.current === '/evaluations' ||
				pathname.current.startsWith('/evaluations/'))
	).implies(
		eventually(() => pathname.current === '/esl' || pathname.current.startsWith('/esl/')).within(
			10,
			'seconds'
		)
	)
);

export const neverRendersHwisAdminDom = always(
	() => !authBootstrapped.current || !hasHwisAdminDom.current
);

export const eslAdminActions = weighted([
	[
		35,
		createRouteProber([
			...ESL_ADMIN_ROUTES,
			...ESL_TEACHER_ROUTES,
			'/admin',
			'/admin/students',
			'/admin/users',
			'/admin/backup',
			'/evaluations'
		])
	],
	[35, safeClicks],
	[15, scroll],
	[10, spaNavigation],
	[5, waitOnce]
]).when(authReady);
