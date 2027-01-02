import { always, eventually, now, type Formula } from '@antithesishq/bombadil';
import { isAction, type ActionGenerator } from '@antithesishq/bombadil/actions';
import {
	actions,
	extract,
	registerCustomAction,
	weighted,
	type ActionTemplate,
	type Fingerprint
} from '@antithesishq/bombadil/browser';
import { back, clicks, forward } from '@antithesishq/bombadil/browser/defaults/actions';

export const PUBLIC_PATHS = ['/login', '/privacy', '/terms', '/display/slideshow'] as const;

export function isPublicPath(path: string): boolean {
	return (
		path === '/privacy' ||
		path === '/terms' ||
		path === '/display/slideshow' ||
		path.startsWith('/display/slideshow/')
	);
}

export const DISPLAY_ROUTES = [
	'/leaderboard/houses?theme=default',
	'/leaderboard/houses',
	'/leaderboard/houses?theme=cny',
	'/leaderboard/houses?theme=christmas',
	'/leaderboard/houses?theme=halloween',
	'/leaderboard/houses?theme=thanksgiving-1',
	'/leaderboard/houses?theme=thanksgiving-2',
	'/leaderboard/classes',
	'/display/proto-seasonal-themes'
] as const;

export const HWIS_ADMIN_ROUTES = [
	'/admin',
	'/admin/students',
	'/admin/classes',
	'/admin/categories',
	'/admin/evaluations',
	'/admin/houses',
	'/admin/house-events',
	'/admin/users',
	'/admin/weekly-reports',
	'/admin/leaderboards',
	'/admin/slideshow',
	'/admin/backup',
	'/admin/academic',
	'/admin/diagnostics'
] as const;

export const ESL_TEACHER_ROUTES = [
	'/esl',
	'/esl/schedule',
	'/esl/schedule/calendar',
	'/esl/slips',
	'/esl/games'
] as const;

export const ESL_ADMIN_ROUTES = [
	'/esl/admin',
	'/esl/admin/semesters',
	'/esl/admin/classes',
	'/esl/admin/students',
	'/esl/admin/users',
	'/esl/admin/backup'
] as const;

export const pathname = extract((state) => state.window.location.pathname);
export const search = extract((state) => state.window.location.search);
export const fullPath = extract(
	(state) => `${state.window.location.pathname}${state.window.location.search}`
);
export const hydrated = extract(
	(state) => state.document.body?.classList.contains('hydrated') ?? false
);
export const authBootstrapped = extract(
	(state) => state.window.localStorage.getItem('e2eSessionToken') !== null
);
export const authReady = extract(
	(state) =>
		(state.document.body?.classList.contains('hydrated') ?? false) &&
		state.window.localStorage.getItem('e2eSessionToken') !== null
);
export const isLoading = extract(
	(state) => state.document.querySelector('[role="status"][aria-label="Loading"]') !== null
);
export const bodyText = extract((state) => state.document.body?.innerText ?? '');
export const liveDomNodes = extract((state) => state.document.getElementsByTagName('*').length);
export const eventListeners = extract((state) => state.resources.js_event_listeners);
export const hasSameOriginBack = extract((state) => {
	const backEntries = state.navigationHistory.back;
	if (backEntries.length === 0) return false;
	const prev = backEntries[backEntries.length - 1];
	return prev.url.startsWith(state.window.location.origin);
});
export const isProtectedDomPresent = extract(
	(state) =>
		state.document.querySelector(
			'[data-testid="admin-users.root"], [data-testid="audit.table"], [data-testid="esl.nav"], [data-testid="esl-admin.nav"]'
		) !== null
);

export const appHydrates: Formula = always(
	now(() => !hydrated.current).implies(eventually(() => hydrated.current).within(10, 'seconds'))
);

export const authAppHydrates: Formula = always(
	now(() => authBootstrapped.current && !hydrated.current).implies(
		eventually(() => hydrated.current).within(10, 'seconds')
	)
);

export const staysAuthenticated: Formula = always(
	() => !authBootstrapped.current || pathname.current !== '/login'
);

export const waitForHydration: ActionGenerator<ActionTemplate> = actions(() =>
	hydrated.current ? [] : ['Wait']
);

export const waitForAuthHydration: ActionGenerator<ActionTemplate> = actions(() =>
	authBootstrapped.current && !hydrated.current ? ['Wait'] : []
);

const bootstrapAuth = registerCustomAction(
	'bootstrapAuth',
	async (document, window, startPath: string) => {
		const match = /(?:^|;\s*)hwis_bombadil_token=([^;]+)/.exec(document.cookie);
		if (!match?.[1]) {
			throw new Error('Missing hwis_bombadil_token cookie for Bombadil auth bootstrap');
		}
		window.localStorage.setItem('e2eSessionToken', decodeURIComponent(match[1]));
		window.location.assign(startPath);
	}
);

export function createAuthBootstrap(startPath: string): ActionGenerator<ActionTemplate> {
	return actions(() => (authBootstrapped.current ? [] : [bootstrapAuth(startPath)]));
}

export function createDomNodeLeakProperty(growthLimit = 2000, windowSeconds = 5): Formula {
	return always(
		now(() => {
			if (!hydrated.current) return true;
			const baseline = liveDomNodes.current;
			return always(
				() => !hydrated.current || liveDomNodes.current - baseline <= growthLimit
			).within(windowSeconds, 'seconds');
		})
	);
}

export function createEventListenerLeakProperty(growthLimit = 400, windowSeconds = 10): Formula {
	return always(
		now(() => {
			if (!hydrated.current) return true;
			const baseline = eventListeners.current;
			return always(
				() => !hydrated.current || eventListeners.current - baseline <= growthLimit
			).within(windowSeconds, 'seconds');
		})
	);
}

const navigateTo = registerCustomAction(
	'navigateTo',
	async (document, _window, targetPath: string) => {
		const link = document.createElement('a');
		link.href = targetPath;
		link.style.display = 'none';
		document.body.appendChild(link);
		link.click();
		link.remove();
	}
);

export function createRouteProber(routes: readonly string[]): ActionGenerator<ActionTemplate> {
	return actions(() =>
		routes.filter((route) => route !== fullPath.current).map((route) => navigateTo(route))
	).when(hydrated);
}

export const spaNavigation: ActionGenerator<ActionTemplate> = weighted([
	[5, back.when(hasSameOriginBack)],
	[5, forward]
]).when(hydrated);

const AUTH_EXIT_LABEL_RE = /\b(sign out|log ?out|sign in with google|sign in again)\b/i;
const DESTRUCTIVE_LABEL_RE =
	/\b(restore|force backup|clear data|delete|remove access|deactivate|reactivate|revoke|approve|reject|save|create|add class|add student|submit|confirm|migrate|advance|reset db|wipe|upload|import|export|sync now|sync drive)\b/i;
const DESTRUCTIVE_TEST_ID_RE =
	/\b(clear-data|delete|submit|save|create|confirm|restore|remove|revoke|export|import|upload)\b/i;

function isAllowedHref(href: string): boolean {
	if (href.startsWith('mailto:') || href.startsWith('tel:')) return false;
	if (
		(href.startsWith('http://') || href.startsWith('https://')) &&
		!href.startsWith('http://localhost:5173')
	) {
		return false;
	}
	return true;
}

function isSafeFingerprint(
	fingerprint: Fingerprint,
	currentPath: string,
	canGoBackSameOrigin: boolean
): boolean {
	if (fingerprint.inputType === 'file') return false;
	if (fingerprint.href && !isAllowedHref(fingerprint.href)) return false;

	if (
		fingerprint.testId === 'layout.back-button' &&
		(currentPath === '/admin' || !canGoBackSameOrigin)
	) {
		return false;
	}

	// Allow opening role dropdowns on /admin/users without mutating user roles.
	if (currentPath === '/admin/users' && fingerprint.role === 'option') return false;

	// Avoid mutating persisted leaderboard theme/enabled config during exploration.
	if (
		currentPath === '/admin/leaderboards' &&
		(fingerprint.role === 'button' ||
			fingerprint.role === 'switch' ||
			Boolean(fingerprint.testId?.startsWith('admin-leaderboards.')))
	) {
		return false;
	}

	const label = `${fingerprint.accessibleName ?? ''} ${fingerprint.textContent ?? ''}`.trim();
	if (label && (AUTH_EXIT_LABEL_RE.test(label) || DESTRUCTIVE_LABEL_RE.test(label))) {
		return false;
	}

	if (fingerprint.testId && DESTRUCTIVE_TEST_ID_RE.test(fingerprint.testId)) {
		return false;
	}

	return true;
}

export const safeClicks: ActionGenerator<ActionTemplate> = clicks
	.filter((action) => {
		if (!isAction(action, 'Click')) return true;
		return isSafeFingerprint(action.Click.fingerprint, pathname.current, hasSameOriginBack.current);
	})
	.when(hydrated);
