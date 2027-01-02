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

const WIZARD_BLOCKED_LABEL_RE =
	/\b(sign out|log ?out|create semester|apply changes|confirm & save)\b/i;

const wizardState = extract((state) => {
	const currentPath = state.window.location.pathname;
	const inWizard = currentPath === '/esl/admin/semesters/new/wizard';
	const hasRoot = state.document.querySelector('[data-testid="wizard.root"]') !== null;
	const hasDatesDialog =
		state.document.querySelector('[data-testid="wizard.semester-dates-dialog"]') !== null;
	const hasFlow =
		state.document.querySelector('[data-testid="wizard.semester-setup-flow"]') !== null;
	const containers = state.document.querySelectorAll(
		'[data-testid="wizard.root"], [role="dialog"]'
	);
	let enabledButtonCount = 0;
	for (const container of containers) {
		enabledButtonCount += container.querySelectorAll('button:not([disabled])').length;
	}
	const text = state.document.body?.innerText ?? '';

	return {
		pathname: currentPath,
		inWizard,
		hasRoot,
		hasDatesDialog,
		hasFlow,
		enabledButtonCount,
		text
	};
});

function isSafeWizardClick(fingerprint: Fingerprint): boolean {
	if (fingerprint.inputType === 'file') return false;
	if (fingerprint.href) {
		if (!isAllowedHref(fingerprint.href)) return false;
		if (fingerprint.tag.toLowerCase() === 'a') return false;
	}
	if (fingerprint.testId?.startsWith('wizard.step-2-holiday.gov-')) return false;
	if (fingerprint.testId === 'wizard.step-5-save' || fingerprint.testId === 'wizard.step-5-apply') {
		return false;
	}
	const label = `${fingerprint.accessibleName ?? ''} ${fingerprint.textContent ?? ''}`.trim();
	if (label && WIZARD_BLOCKED_LABEL_RE.test(label)) return false;
	return true;
}

const wizardClicks = clicks
	.filter((action) => {
		if (!isAction(action, 'Click')) return true;
		return isSafeWizardClick(action.Click.fingerprint);
	})
	.when(authReady);

const advanceDatesDialog = clicks
	.filter(
		(action) =>
			isAction(action, 'Click') && action.Click.fingerprint.testId === 'wizard.semester-dates-save'
	)
	.when(authReady);

const safeWizardInputs = inputs
	.filter((action) => !isAction(action, 'SetFileInputFiles'))
	.when(authReady);

export const authBootstrap = createContextAuthBootstrap('/esl/admin/semesters/new/wizard');

export const wizardRootMounts = always(
	now(() => authReady.current && wizardState.current.inWizard).implies(
		eventually(() => !wizardState.current.inWizard || wizardState.current.hasRoot).within(
			10,
			'seconds'
		)
	)
);

export const noNaNOrInvalidDateInWizard = always(
	() =>
		!authReady.current || !wizardState.current.inWizard || hasNoNaNText(wizardState.current.text)
);

export const neverDeadlockedInWizard = always(
	now(() => authReady.current && wizardState.current.hasRoot).implies(
		eventually(
			() => !wizardState.current.hasRoot || wizardState.current.enabledButtonCount >= 1
		).within(10, 'seconds')
	)
);

export const wizardActions = weighted([
	[52, wizardClicks],
	[15, advanceDatesDialog],
	[10, safeWizardInputs],
	[10, scroll],
	[8, viewports],
	[5, waitOnce]
]).when(authReady);

export const returnToWizard = createReturnToContextAction('/esl/admin/semesters/new/wizard');
