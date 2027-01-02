import { always } from '@antithesishq/bombadil';
import { extract, weighted } from '@antithesishq/bombadil/browser';
import { scroll, waitOnce } from '@antithesishq/bombadil/browser/defaults/actions';
import {
	authBootstrapped,
	authReady,
	createAuthBootstrap,
	createRouteProber,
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

const auditColumnsConsistency = extract((state) => {
	if (state.window.location.pathname !== '/admin/audit') return true;
	const popover = state.document.querySelector('[data-testid="audit.columns-popover"]');
	const table = state.document.querySelector('[data-testid="audit.table"]');
	if (!popover || !table) return true;

	const toggles = popover.querySelectorAll<HTMLInputElement>(
		'input[type="checkbox"][data-testid^="audit.column-toggle."]'
	);
	for (const toggle of Array.from(toggles)) {
		const testId = toggle.getAttribute('data-testid');
		if (!testId) continue;
		const key = testId.slice('audit.column-toggle.'.length);
		const headerPresent =
			state.document.querySelector(`[data-testid="audit.column-header.${key}"]`) !== null;
		if (toggle.checked !== headerPresent) return false;
	}
	return true;
});

export const authBootstrap = createAuthBootstrap('/admin/audit');

export const auditColumnToggleMatchesHeaders = always(
	() => !authBootstrapped.current || auditColumnsConsistency.current
);

export const superActions = weighted([
	[30, createRouteProber(['/admin/audit', '/admin/users', '/admin', '/esl', '/esl/admin'])],
	[35, safeClicks],
	[15, scroll],
	[10, spaNavigation],
	[10, waitOnce]
]).when(authReady);
