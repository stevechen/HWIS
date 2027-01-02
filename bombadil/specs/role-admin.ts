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

const usersPageCheck = extract((state) => {
	const onUsersPage = state.window.location.pathname === '/admin/users';
	if (!onUsersPage) {
		return {
			onUsersPage: false,
			superOptionVisible: false,
			hasEslAdminEmail: false,
			activeTabLoaded: false,
			hasAllHwisEmails: true
		};
	}

	const text = state.document.body?.innerText ?? '';
	const superOptionVisible = Array.from(state.document.querySelectorAll('[role="option"]')).some(
		(el) => (el.textContent ?? '').trim() === 'Super User'
	);
	const hasEslAdminEmail = text.includes('esladmin@hwis.test');
	const activeTabText =
		state.document.querySelector('[role="tab"][aria-selected="true"]')?.textContent ?? '';
	const hasRoleControls =
		state.document.querySelectorAll(
			'[data-testid="admin-users.root"] [role="combobox"], [data-testid="admin-users.root"] button[aria-haspopup="listbox"]'
		).length > 0;
	const activeTabLoaded = /Active/i.test(activeTabText) && hasRoleControls;
	const hasAllHwisEmails = ['super@hwis.test', 'admin@hwis.test', 'teacher@hwis.test'].every(
		(email) => text.includes(email)
	);

	return {
		onUsersPage: true,
		superOptionVisible,
		hasEslAdminEmail,
		activeTabLoaded,
		hasAllHwisEmails
	};
});

export const authBootstrap = createAuthBootstrap('/admin');

export const rootRedirectsToAdmin = always(
	now(() => authBootstrapped.current && pathname.current === '/').implies(
		eventually(() => pathname.current === '/admin').within(10, 'seconds')
	)
);

export const forbiddenEslRoutesRedirectAway = always(
	now(
		() =>
			authBootstrapped.current &&
			(pathname.current === '/esl' || pathname.current.startsWith('/esl/'))
	).implies(
		eventually(() => pathname.current !== '/esl' && !pathname.current.startsWith('/esl/')).within(
			10,
			'seconds'
		)
	)
);

export const adminUsersHidesSuperOption = always(
	() =>
		!authBootstrapped.current ||
		!(usersPageCheck.current.onUsersPage && usersPageCheck.current.superOptionVisible)
);

export const adminUsersHidesEslOnlyStaff = always(
	() =>
		!authBootstrapped.current ||
		!(usersPageCheck.current.onUsersPage && usersPageCheck.current.hasEslAdminEmail)
);

export const adminUsersRendersHwisEmails = always(
	() =>
		!authBootstrapped.current ||
		!usersPageCheck.current.onUsersPage ||
		!usersPageCheck.current.activeTabLoaded ||
		usersPageCheck.current.hasAllHwisEmails
);

export const adminActions = weighted([
	[35, createRouteProber(['/', ...HWIS_ADMIN_ROUTES, '/evaluations', '/esl', '/esl/admin'])],
	[35, safeClicks],
	[15, scroll],
	[10, spaNavigation],
	[5, waitOnce]
]).when(authReady);
