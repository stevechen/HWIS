import { page } from 'vite-plus/test/browser';
import { describe, expect, it } from 'vite-plus/test';
import { render } from 'vitest-browser-svelte';
import SemesterSetupFlow from '$lib/components/esl/wizard/SemesterSetupFlow.svelte';
import { createInitialWizardState } from '$lib/components/esl/wizard/wizard-state';

describe('semester setup flow', () => {
	it('starts with the combined date dialog and no semester calendar', async () => {
		const state = createInitialWizardState('2026-08-01');
		await render(SemesterSetupFlow, {
			state,
			update: (mutate: (draft: typeof state) => void) => mutate(state)
		});

		await expect
			.element(page.getByRole('heading', { name: 'Set semester dates' }))
			.toBeInTheDocument();
		await expect.element(page.getByTestId('wizard.semester-dates-save')).toBeInTheDocument();
		await expect.element(page.getByTestId('wizard.step-5-calendar')).not.toBeInTheDocument();
	});
});
