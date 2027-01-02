import { always, eventually, now } from '@antithesishq/bombadil';
import { extract, weighted } from '@antithesishq/bombadil/browser';
import { scroll, waitOnce } from '@antithesishq/bombadil/browser/defaults/actions';
import {
	authBootstrapped,
	authReady,
	createAuthBootstrap,
	createRouteProber,
	HWIS_ADMIN_ROUTES,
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

const hasAdminOrEslControls = extract(
	(state) =>
		state.document.querySelector(
			'[data-testid="admin-evaluations.unenrolled"], [data-testid="evaluations.unenrolled"], [data-testid="admin-evaluations.toggle-teacher-name"], [data-testid="admin-users.root"], [data-testid="audit.table"], [data-testid="esl.nav"], [data-testid="esl-admin.nav"], input[placeholder*="Filter by teacher"]'
		) !== null
);

export const authBootstrap = createAuthBootstrap('/evaluations');

export const forbiddenRoutesRedirectToEvaluations = always(
	now(
		() =>
			authBootstrapped.current &&
			(pathname.current === '/' ||
				pathname.current === '/admin' ||
				pathname.current.startsWith('/admin/') ||
				pathname.current === '/esl' ||
				pathname.current.startsWith('/esl/'))
	).implies(
		eventually(
			() => pathname.current === '/evaluations' || pathname.current.startsWith('/evaluations/')
		).within(10, 'seconds')
	)
);

export const neverRendersAdminOrEslControls = always(
	() => !authBootstrapped.current || !hasAdminOrEslControls.current
);

export const teacherActions = weighted([
	[
		40,
		createRouteProber([
			'/',
			'/evaluations',
			'/evaluations/new',
			...HWIS_ADMIN_ROUTES,
			'/admin/audit',
			'/esl',
			'/esl/admin'
		])
	],
	[30, safeClicks],
	[15, scroll],
	[10, spaNavigation],
	[5, waitOnce]
]).when(authReady);
