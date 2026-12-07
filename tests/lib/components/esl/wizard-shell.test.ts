import { page } from 'vite-plus/test/browser';
import { describe, it, expect, vi, beforeEach } from 'vite-plus/test';
import { render } from 'vitest-browser-svelte';

const gotoMock = vi.fn();
const beforeNavigateMock = vi.fn();

vi.mock('$app/navigation', () => ({
	goto: (...args: unknown[]) => gotoMock(...args),
	beforeNavigate: (...args: unknown[]) => beforeNavigateMock(...args)
}));

vi.mock('$app/environment', () => ({
	browser: true
}));

import WizardShellHarness from './wizard-shell.harness.svelte';
import type { WizardState } from '$lib/components/esl/wizard/wizard-state';

const STORAGE_KEY = 'hwis:esl-wizard';

function stored(): string | null {
	return sessionStorage.getItem(STORAGE_KEY);
}

describe('wizard shell', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		sessionStorage.clear();
	});

	it('renders the single-screen shell without legacy stepper tabs or Back/Next chrome', async () => {
		await render(WizardShellHarness);

		await expect.element(page.getByTestId('wizard.root')).toBeInTheDocument();
		await expect.element(page.getByTestId('wizard.title')).toMatchTextContent('Semester setup');
		await expect.element(page.getByTestId('wizard.step-1')).toBeInTheDocument();
		await expect.element(page.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
		await expect.element(page.getByTestId('wizard.steps')).not.toBeInTheDocument();
		await expect.element(page.getByTestId('wizard.progress')).not.toBeInTheDocument();
	});

	it('writes an update straight through to sessionStorage', async () => {
		await render(WizardShellHarness);

		expect(stored()).toBeNull();
		await page.getByTestId('harness.set-start').click();

		await vi.waitFor(() => {
			expect(stored()).toContain('2026-09-07');
		});
	});

	it('resumes stored session state on a fresh mount and allows dismissing the notice', async () => {
		const first = await render(WizardShellHarness);
		await page.getByTestId('harness.set-start').click();
		await vi.waitFor(() => {
			expect(stored()).toContain('2026-09-07');
		});
		await first.unmount();

		await render(WizardShellHarness);

		await expect.element(page.getByTestId('harness.start-date')).toMatchTextContent('2026-09-07');
		await expect.element(page.getByTestId('wizard.resumed')).toBeInTheDocument();

		await page.getByTestId('wizard.resumed-dismiss').click();
		await expect.element(page.getByTestId('wizard.resumed')).not.toBeInTheDocument();
	});

	it('does not claim a resume when nothing was stored', async () => {
		await render(WizardShellHarness);
		await expect.element(page.getByTestId('wizard.resumed')).not.toBeInTheDocument();
	});

	it('cancels by dropping the stored state and returning to the semester list', async () => {
		await render(WizardShellHarness);
		await page.getByTestId('harness.set-start').click();
		await vi.waitFor(() => {
			expect(stored()).toContain('2026-09-07');
		});

		await page.getByRole('button', { name: 'Cancel' }).click();

		await vi.waitFor(() => {
			expect(gotoMock).toHaveBeenCalledWith('/esl/admin/semesters');
		});
		expect(stored()).toBeNull();
	});
});

describe('wizard shell (edit mode)', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		sessionStorage.clear();
	});

	function editState(): WizardState {
		return {
			currentStep: 5,
			semesterId: 'sem_s1',
			step1: {
				term: 'S1',
				schoolYear: '2026-2027',
				startDate: '2026-08-31',
				eslRoomLimit: 'E',
				eslCustomRooms: []
			},
			step2: {
				endDate: null,
				offDays: [{ date: '2026-09-25', name: 'Mid-Autumn Festival' }],
				holidaysImported: false
			},
			step3: { exams: [] },
			step4: {
				singles: { anniv: null, makeup: null, sports: null, grad: null, bbq: null },
				pairs: { mock1: null, mock2: null, mock3: null, g8FieldTrip: null },
				ranges: {
					q1: null,
					q2: null,
					q3: null,
					q4: null,
					q5: null,
					q6: null,
					pd1: null,
					pd2: null,
					pd3: null,
					rd1: null,
					rd2: null,
					rd3: null,
					pcheck: null,
					wcheck: null
				},
				sportsOn: false,
				extras: []
			},
			step5: { customEvents: [], eventEdits: [] }
		};
	}

	interface EditOptions {
		mode: 'edit';
		initialState: WizardState;
	}

	it('mounts from the loaded state, labels itself, and ignores sessionStorage', async () => {
		sessionStorage.setItem(STORAGE_KEY, '{"v":2,"resumed":"create noise"}');
		const props: EditOptions = { mode: 'edit', initialState: editState() };
		const mounted = await render(WizardShellHarness, props);

		await expect.element(page.getByTestId('wizard.title')).toMatchTextContent('Edit semester');
		await expect.element(page.getByTestId('wizard.edit-mode')).toBeInTheDocument();
		await expect.element(page.getByTestId('harness.semester-id')).toMatchTextContent('sem_s1');
		await expect.element(page.getByTestId('wizard.resumed')).not.toBeInTheDocument();
		expect(sessionStorage.getItem(STORAGE_KEY)).toBe('{"v":2,"resumed":"create noise"}');
		await mounted.unmount();
	});

	it('never writes wizard state to sessionStorage in edit mode', async () => {
		const props: EditOptions = { mode: 'edit', initialState: editState() };
		await render(WizardShellHarness, props);

		await page.getByTestId('harness.set-start').click();

		await expect.element(page.getByTestId('harness.start-date')).toMatchTextContent('2026-09-07');
		expect(stored()).toBeNull();
	});

	it('arms the unsaved guards once the state differs from the loaded one', async () => {
		const props: EditOptions = { mode: 'edit', initialState: editState() };
		await render(WizardShellHarness, props);

		expect(beforeNavigateMock).toHaveBeenCalledTimes(1);
		let beforeUnload = new Event('beforeunload', { cancelable: true });
		window.dispatchEvent(beforeUnload);
		expect(beforeUnload.defaultPrevented).toBe(false);

		await page.getByTestId('harness.set-start').click();
		await expect.element(page.getByTestId('harness.start-date')).toMatchTextContent('2026-09-07');

		const navCallback = beforeNavigateMock.mock.calls[0]?.[0] as (navigation: {
			cancel: () => void;
		}) => void;
		const navigation = { cancel: vi.fn() };
		navCallback(navigation);
		expect(navigation.cancel).toHaveBeenCalledTimes(1);

		beforeUnload = new Event('beforeunload', { cancelable: true });
		window.dispatchEvent(beforeUnload);
		expect(beforeUnload.defaultPrevented).toBe(true);
	});

	it('disarms the unsaved guards once markSaved is called', async () => {
		const props: EditOptions = { mode: 'edit', initialState: editState() };
		await render(WizardShellHarness, props);

		await page.getByTestId('harness.set-start').click();
		await expect.element(page.getByTestId('harness.start-date')).toMatchTextContent('2026-09-07');
		const navCallback = beforeNavigateMock.mock.calls[0]?.[0] as (navigation: {
			cancel: () => void;
		}) => void;

		await page.getByTestId('harness.mark-saved').click();
		const navigation = { cancel: vi.fn() };
		navCallback(navigation);
		expect(navigation.cancel).not.toHaveBeenCalled();

		const beforeUnload = new Event('beforeunload', { cancelable: true });
		window.dispatchEvent(beforeUnload);
		expect(beforeUnload.defaultPrevented).toBe(false);
	});
});
