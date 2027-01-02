import { always, eventually, now } from '@antithesishq/bombadil';
import { isAction } from '@antithesishq/bombadil/actions';
import { extract, weighted, type Fingerprint } from '@antithesishq/bombadil/browser';
import {
	clicks,
	inputs,
	scroll,
	viewports,
	waitOnce
} from '@antithesishq/bombadil/browser/defaults/actions';
import {
	authReady,
	createContextAuthBootstrap,
	createDomNodeLeakProperty,
	createEventListenerLeakProperty,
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

const BLOCKED_TEST_IDS = new Set([
	'seating.paper-print-btn',
	'seating.sync-photos',
	'seating.delete-plan'
]);
const CLASSROOM_BLOCKED_LABEL_RE =
	/\b(sign out|log ?out|print|sync photos|delete plan|back to all classes|back to classroom)\b/i;
const GAMES_OVERLAY_BLOCKED_LABEL_RE = /\b(launch|play)\b/i;

const classroomReady = extract((state) => {
	const inClassroom = state.window.location.pathname.startsWith('/esl/classroom/');
	const hydratedBody = state.document.body?.classList.contains('hydrated') ?? false;
	const hasToken = state.window.localStorage.getItem('e2eSessionToken') !== null;
	const loading = state.document.querySelector('[data-testid="seating.loading"]') !== null;
	const hasShell =
		state.document.querySelector(
			'[data-testid="seating.mode-switcher"], [data-testid="classroom.dock"]'
		) !== null;
	return hydratedBody && hasToken && inClassroom && !loading && hasShell;
});

const classroomState = extract((state) => {
	const currentPath = state.window.location.pathname;
	const inClassroom = currentPath.startsWith('/esl/classroom/');
	const loading = state.document.querySelector('[data-testid="seating.loading"]') !== null;
	const notFound = state.document.querySelector('[data-testid="seating.not-found"]') !== null;
	const hasModeSwitcher =
		state.document.querySelector('[data-testid="seating.mode-switcher"]') !== null;
	const hasLiveBoard = state.document.querySelector('[data-testid="classroom.dock"]') !== null;
	const gamesOverlayOpen =
		state.document.querySelector('[data-testid="classroom.games-overlay"]') !== null;
	const text = state.document.body?.innerText ?? '';

	return {
		pathname: currentPath,
		inClassroom,
		loading,
		notFound,
		hasModeSwitcher,
		hasLiveBoard,
		gamesOverlayOpen,
		text
	};
});

function isSafeClassroomClick(fingerprint: Fingerprint, gamesOverlayOpen: boolean): boolean {
	if (fingerprint.inputType === 'file') return false;
	if (fingerprint.href) {
		if (!isAllowedHref(fingerprint.href)) return false;
		if (fingerprint.tag.toLowerCase() === 'a') return false;
	}
	if (fingerprint.testId && BLOCKED_TEST_IDS.has(fingerprint.testId)) return false;
	const label = `${fingerprint.accessibleName ?? ''} ${fingerprint.textContent ?? ''}`.trim();
	if (label && CLASSROOM_BLOCKED_LABEL_RE.test(label)) return false;
	if (gamesOverlayOpen && label && GAMES_OVERLAY_BLOCKED_LABEL_RE.test(label)) return false;
	return true;
}

const classroomClicks = clicks
	.filter((action) => {
		if (!isAction(action, 'Click')) return true;
		return isSafeClassroomClick(action.Click.fingerprint, classroomState.current.gamesOverlayOpen);
	})
	.when(authReady);

const safeClassroomInputs = inputs
	.filter((action) => !isAction(action, 'SetFileInputFiles'))
	.when(authReady);

export const authBootstrap = createContextAuthBootstrap('/esl/classroom');

export const classroomNeverNotFound = always(
	() =>
		!authReady.current || !classroomState.current.inClassroom || !classroomState.current.notFound
);

export const classroomLoadingSettles = always(
	now(() => classroomState.current.loading).implies(
		eventually(() => !classroomState.current.loading).within(10, 'seconds')
	)
);

export const classroomShellPresent = always(
	now(
		() => authReady.current && classroomState.current.inClassroom && !classroomState.current.loading
	).implies(
		eventually(
			() =>
				!classroomState.current.inClassroom ||
				classroomState.current.hasModeSwitcher ||
				classroomState.current.hasLiveBoard
		).within(10, 'seconds')
	)
);

export const noNaNInClassroom = always(
	() =>
		!authReady.current ||
		!classroomState.current.inClassroom ||
		hasNoNaNText(classroomState.current.text)
);

export const noDomNodeLeak = createDomNodeLeakProperty(2500, 5, classroomReady);
export const noEventListenerLeak = createEventListenerLeakProperty(600, 10, classroomReady);

export const classroomActions = weighted([
	[60, classroomClicks],
	[10, safeClassroomInputs],
	[12, scroll],
	[10, viewports],
	[8, waitOnce]
]).when(authReady);

export const returnToClassroom = createReturnToContextAction('/esl/classroom/');
