import { page } from 'vite-plus/test/browser';
import { describe, it, expect, vi, beforeEach } from 'vite-plus/test';
import { render } from 'vitest-browser-svelte';
import Step3Harness from '$src/../tests/lib/components/esl/wizard-step-3.harness.svelte';
import type { WizardState } from '$lib/components/esl/wizard/wizard-state';
import { createInitialWizardState } from '$lib/components/esl/wizard/wizard-state';

// Mock the Convex hooks that the shell might use
vi.mock('convex-svelte', () => ({
	useQuery: vi.fn(() => ({ data: null, isLoading: false })),
	useConvexClient: vi.fn(() => ({ mutation: vi.fn(), query: vi.fn() }))
}));

type StateOverrides = Omit<Partial<WizardState>, 'step1'> & {
	step1?: Partial<WizardState['step1']>;
};

function makeState(overrides: StateOverrides = {}): WizardState {
	const base = createInitialWizardState('2026-08-15');
	return {
		...base,
		...overrides,
		step1: { ...base.step1, ...overrides.step1 },
		step2: { ...base.step2, ...overrides.step2 },
		step3: { ...base.step3, ...overrides.step3 }
	} as WizardState;
}

describe('Step 3: Exam Dates', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it('renders step 3 sticky toolbar with exam slot buttons and active prompt', async () => {
		const initialState = makeState({
			step1: { term: 'S1', schoolYear: '2026-2027', startDate: '2026-08-31' },
			step2: { endDate: '2027-01-20', offDays: [], holidaysImported: false },
			step3: { exams: [] }
		});
		await render(Step3Harness, { initialState });

		await expect.element(page.getByTestId('wizard.step-3-panel')).toBeInTheDocument();
		await expect.element(page.getByTestId('wizard.step-3-toolbar')).toBeInTheDocument();
		await expect
			.element(page.getByTestId('wizard.step-3-tab-exam-1'))
			.toHaveAttribute('aria-pressed', 'true');
		await expect
			.element(page.getByTestId('wizard.step-3-tab-exam-2'))
			.toHaveAttribute('aria-pressed', 'false');
		await expect
			.element(page.getByTestId('wizard.step-3-tab-final'))
			.toHaveAttribute('aria-pressed', 'false');
		await expect
			.element(page.getByTestId('wizard.step-3-active-prompt'))
			.toMatchTextContent('Click a class day to place Exam 1 (2 class days)');
	});

	it('highlights N class days on hover with active exam badge, skipping weekends and off days', async () => {
		const offDays = [
			{ date: '2026-09-07', name: 'Labor Day' }, // Monday off
			{ date: '2026-10-12', name: 'Columbus Day' } // Monday off
		];
		const initialState = makeState({
			step1: { term: 'S1', schoolYear: '2026-2027', startDate: '2026-08-31' },
			step2: { endDate: '2027-01-20', offDays, holidaysImported: true },
			step3: { exams: [] }
		});
		await render(Step3Harness, { initialState });

		// Friday Sep 4 + Monday Sep 7 (off) -> 2 class days = Fri Sep 4 and Tue Sep 8
		const friCell = page.getByTestId('wizard.step-3-calendar.date-2026-09-04');
		await friCell.hover();

		await expect.element(friCell).toHaveClass(/ring-emerald-600/);
		await expect
			.element(page.getByTestId('wizard.step-3-calendar.date-2026-09-04.preview-label'))
			.toHaveTextContent('Exam 1');
		await expect
			.element(page.getByTestId('wizard.step-3-calendar.date-2026-09-08'))
			.toHaveClass(/ring-emerald-600/);
		await expect
			.element(page.getByTestId('wizard.step-3-calendar.date-2026-09-08.preview-label'))
			.toHaveTextContent('Exam 1');
		await expect
			.element(page.getByTestId('wizard.step-3-calendar.date-2026-09-07'))
			.not.toHaveClass(/ring-emerald-600/);
	});

	it('places Exam 1 immediately on click without a dialog, auto-advances to Exam 2, and shows handoff notice', async () => {
		let latestState: WizardState | null = null;
		const initialState = makeState({
			step1: { term: 'S1', schoolYear: '2026-2027', startDate: '2026-08-31' },
			step2: { endDate: '2027-01-20', offDays: [], holidaysImported: true },
			step3: { exams: [] }
		});
		await render(Step3Harness, {
			initialState,
			onUpdate: (next: WizardState) => {
				latestState = next;
			}
		});

		await page.getByTestId('wizard.step-3-calendar.date-2026-10-05').click();

		// Dialog-free placement
		await expect.element(page.getByTestId('wizard.step-3-confirm-dialog')).not.toBeInTheDocument();

		// Exam 1 is saved and active slot auto-advanced to Exam 2
		expect(latestState!.step3.exams).toContainEqual({
			label: 'Exam 1',
			dates: ['2026-10-05', '2026-10-06']
		});
		await expect
			.element(page.getByTestId('wizard.step-3-tab-exam-2'))
			.toHaveAttribute('aria-pressed', 'true');
		await expect
			.element(page.getByTestId('wizard.step-3-handoff-notice'))
			.toMatchTextContent('Exam 1 set (Mon Oct 5 – Tue Oct 6) → Now placing Exam 2');

		// Days on or before Exam 1 are immediately disabled for Exam 2
		await expect.element(page.getByTestId('wizard.step-3-calendar.date-2026-10-02')).toBeDisabled();

		// Hovering a later day now shows the Exam 2 preview badge
		await page.getByTestId('wizard.step-3-calendar.date-2026-11-02').hover();
		await expect
			.element(page.getByTestId('wizard.step-3-calendar.date-2026-11-02.preview-label'))
			.toHaveTextContent('Exam 2');

		// Clicking sets Exam 2 without needing to click any tab, and does not advance to already-set Final
		await page.getByTestId('wizard.step-3-calendar.date-2026-11-02').click();
		expect(latestState!.step3.exams).toContainEqual({
			label: 'Exam 2',
			dates: ['2026-11-02', '2026-11-03']
		});
		await expect
			.element(page.getByTestId('wizard.step-3-tab-exam-2'))
			.toHaveAttribute('aria-pressed', 'true');
		await expect.element(page.getByTestId('wizard.step-3-handoff-notice')).not.toBeInTheDocument();
	});

	it('initializes active slot to Exam 2 when Exam 1 is already set in a restored draft', async () => {
		const initialState = makeState({
			step1: { term: 'S1', schoolYear: '2026-2027', startDate: '2026-08-31' },
			step2: { endDate: '2027-01-20', offDays: [], holidaysImported: true },
			step3: { exams: [{ label: 'Exam 1', dates: ['2026-10-05', '2026-10-06'] }] }
		});
		await render(Step3Harness, { initialState });

		await expect
			.element(page.getByTestId('wizard.step-3-tab-exam-2'))
			.toHaveAttribute('aria-pressed', 'true');
		await expect
			.element(page.getByTestId('wizard.step-3-exam-exam-2-empty'))
			.toHaveAttribute('data-active', 'true');
	});

	it('re-placing Exam 1 while Exam 2 is unset auto-advances back to Exam 2', async () => {
		let latestState: WizardState | null = null;
		const initialState = makeState({
			step1: { term: 'S1', schoolYear: '2026-2027', startDate: '2026-08-31' },
			step2: { endDate: '2027-01-20', offDays: [], holidaysImported: true },
			step3: { exams: [{ label: 'Exam 1', dates: ['2026-10-05', '2026-10-06'] }] }
		});
		await render(Step3Harness, {
			initialState,
			onUpdate: (next: WizardState) => {
				latestState = next;
			}
		});

		// Click Exam 1 in the sidebar to switch back and move it
		await page.getByTestId('wizard.step-3-exam-exam-1-select').click();
		await expect
			.element(page.getByTestId('wizard.step-3-tab-exam-1'))
			.toHaveAttribute('aria-pressed', 'true');
		await expect
			.element(page.getByTestId('wizard.step-3-exam-exam-1'))
			.toHaveAttribute('data-active', 'true');

		await page.getByTestId('wizard.step-3-calendar.date-2026-10-08').click();

		expect(latestState!.step3.exams).toContainEqual({
			label: 'Exam 1',
			dates: ['2026-10-08', '2026-10-09']
		});
		await expect
			.element(page.getByTestId('wizard.step-3-tab-exam-2'))
			.toHaveAttribute('aria-pressed', 'true');
		await expect
			.element(page.getByTestId('wizard.step-3-handoff-notice'))
			.toMatchTextContent('Exam 1 set (Thu Oct 8 – Fri Oct 9) → Now placing Exam 2');
	});

	it('retains imported holidays after setting Exam 1 and Exam 2', async () => {
		const offDays = [
			{ date: '2026-09-07', name: 'Teachers’ Day' },
			{ date: '2026-09-28', name: 'Confucius Birthday' }
		];
		let latestState: WizardState | null = null;
		const initialState = makeState({
			step1: { term: 'S1', schoolYear: '2026-2027', startDate: '2026-08-31' },
			step2: { endDate: '2027-01-20', offDays, holidaysImported: true },
			step3: { exams: [] }
		});
		await render(Step3Harness, {
			initialState,
			onUpdate: (next: WizardState) => {
				latestState = next;
			}
		});

		await page.getByTestId('wizard.step-3-calendar.date-2026-08-31').click();
		await page.getByTestId('wizard.step-3-calendar.date-2026-10-05').click();

		expect(latestState!.step2.offDays).toEqual(offDays);
		await expect
			.element(page.getByTestId('wizard.step-3-calendar.date-2026-09-07'))
			.toHaveAttribute('title', 'Teachers’ Day');
	});

	it('does not substitute mock holidays after a successful empty import', async () => {
		const initialState = makeState({
			step1: { term: 'S1', schoolYear: '2026-2027', startDate: '2026-08-31' },
			step2: { endDate: '2027-01-20', offDays: [], holidaysImported: true },
			step3: { exams: [] }
		});
		await render(Step3Harness, { initialState });

		await expect
			.element(page.getByTestId('wizard.step-3-calendar.date-2026-09-09'))
			.toHaveAttribute('title', '2026-09-09');
	});

	it('enforces order gate: Exam 1 < Exam 2 < Final', async () => {
		const onUpdate = vi.fn();
		const initialState = makeState({
			step1: { term: 'S1', schoolYear: '2026-2027', startDate: '2026-08-31' },
			step2: { endDate: '2027-01-20', offDays: [], holidaysImported: false },
			step3: { exams: [{ label: 'Exam 2', dates: ['2026-10-12', '2026-10-13'] }] }
		});
		await render(Step3Harness, { initialState, onUpdate });

		// Exam 1 is unset so it is active by default
		await expect
			.element(page.getByTestId('wizard.step-3-tab-exam-1'))
			.toHaveAttribute('aria-pressed', 'true');

		// A date after Exam 2 violates order and is disabled
		const dateCell = page.getByTestId('wizard.step-3-calendar.date-2026-10-14');
		await expect.element(dateCell).toBeDisabled();

		const initialCalls = onUpdate.mock.calls.length;
		await dateCell.click({ force: true });
		expect(onUpdate).toHaveBeenCalledTimes(initialCalls);
	});

	it('shows live exam dates on right panel', async () => {
		const initialState = makeState({
			step1: { term: 'S1', schoolYear: '2026-2027', startDate: '2026-08-31' },
			step2: { endDate: '2027-01-20', offDays: [], holidaysImported: false },
			step3: { exams: [{ label: 'Exam 1', dates: ['2026-08-31', '2026-09-01'] }] }
		});
		await render(Step3Harness, { initialState });

		await expect.element(page.getByTestId('wizard.step-3-exam-list')).toBeInTheDocument();
		await expect
			.element(page.getByTestId('wizard.step-3-exam-exam-1'))
			.toMatchTextContent('Exam 1');
		await expect
			.element(page.getByTestId('wizard.step-3-exam-exam-1'))
			.toMatchTextContent('2026-08-31');
		await expect
			.element(page.getByTestId('wizard.step-3-exam-exam-1'))
			.toMatchTextContent('2026-09-01');
	});

	it('enables Confirm button when all required exams are set', async () => {
		const initialState = makeState({
			step1: { term: 'S1', schoolYear: '2026-2027', startDate: '2026-08-31' },
			step2: { endDate: '2027-01-20', offDays: [], holidaysImported: false },
			step3: {
				exams: [
					{ label: 'Exam 1', dates: ['2026-08-31', '2026-09-01'] },
					{ label: 'Exam 2', dates: ['2026-10-12', '2026-10-13'] },
					{ label: 'Final', dates: ['2027-01-18', '2027-01-19', '2027-01-20'] }
				]
			}
		});
		await render(Step3Harness, { initialState });

		const confirmButton = page.getByTestId('wizard.step-3-confirm');
		await expect.element(confirmButton).not.toBeDisabled();
	});

	it('disables Confirm button when required exams are missing', async () => {
		const initialState = makeState({
			step1: { term: 'S1', schoolYear: '2026-2027', startDate: '2026-08-31' },
			step2: { endDate: '2027-01-20', offDays: [], holidaysImported: false },
			step3: { exams: [{ label: 'Exam 1', dates: ['2026-08-31', '2026-09-01'] }] }
		});
		await render(Step3Harness, { initialState });

		const confirmButton = page.getByTestId('wizard.step-3-confirm');
		await expect.element(confirmButton).toBeDisabled();
	});

	it('overflow start dates are disabled (fan-out would exceed endDate)', async () => {
		const onUpdate = vi.fn();
		const initialState = makeState({
			step1: { term: 'S1', schoolYear: '2026-2027', startDate: '2026-08-31' },
			step2: { endDate: '2027-01-20', offDays: [], holidaysImported: false },
			step3: { exams: [] }
		});
		await render(Step3Harness, { initialState, onUpdate });

		const dateCell = page.getByTestId('wizard.step-3-calendar.date-2027-01-20');
		await expect.element(dateCell).toBeDisabled();

		const initialCalls = onUpdate.mock.calls.length;
		await dateCell.click({ force: true });
		expect(onUpdate).toHaveBeenCalledTimes(initialCalls);
	});

	it('clearing or removing an exam switches the active slot to that cleared exam', async () => {
		let latestState: WizardState | null = null;
		const initialState = makeState({
			step1: { term: 'S1', schoolYear: '2026-2027', startDate: '2026-08-31' },
			step2: { endDate: '2027-01-20', offDays: [], holidaysImported: true },
			step3: { exams: [{ label: 'Exam 1', dates: ['2026-08-31', '2026-09-01'] }] }
		});
		await render(Step3Harness, {
			initialState,
			onUpdate: (next: WizardState) => {
				latestState = next;
			}
		});

		// Initially active on Exam 2 (first unset slot)
		await expect
			.element(page.getByTestId('wizard.step-3-tab-exam-2'))
			.toHaveAttribute('aria-pressed', 'true');

		// Clicking Remove on Exam 1 removes it and switches active slot to Exam 1
		await page.getByTestId('wizard.step-3-exam-exam-1-remove').click();
		expect(latestState!.step3.exams.some((exam) => exam.label === 'Exam 1')).toBe(false);
		await expect
			.element(page.getByTestId('wizard.step-3-tab-exam-1'))
			.toHaveAttribute('aria-pressed', 'true');

		// Selecting Final and clicking the sticky toolbar's Clear button removes Final and keeps Final active
		await page.getByTestId('wizard.step-3-tab-final').click();
		await page.getByTestId('wizard.step-3-clear-active').click();
		expect(latestState!.step3.exams.some((exam) => exam.label === 'Final')).toBe(false);
		await expect
			.element(page.getByTestId('wizard.step-3-tab-final'))
			.toHaveAttribute('aria-pressed', 'true');
	});

	it('shows a cursor-following label inside the calendar, flags invalid cells, and hides on leave', async () => {
		const initialState = makeState({
			step1: { term: 'S1', schoolYear: '2026-2027', startDate: '2026-08-31' },
			step2: {
				endDate: '2027-01-20',
				offDays: [{ date: '2026-09-07', name: 'Labor Day' }],
				holidaysImported: true
			},
			step3: { exams: [{ label: 'Exam 1', dates: ['2026-10-05', '2026-10-06'] }] }
		});
		await render(Step3Harness, { initialState });

		const cursorLabel = page.getByTestId('wizard.step-3-cursor-label');
		await expect.element(cursorLabel).not.toBeInTheDocument();

		// Hovering a valid day for Exam 2 shows the emerald cursor label
		const validCell = page.getByTestId('wizard.step-3-calendar.date-2026-11-02');
		await validCell.hover();
		await expect.element(cursorLabel).toBeInTheDocument();
		await expect.element(cursorLabel).toHaveTextContent('Setting: Exam 2');
		await expect.element(cursorLabel).toHaveAttribute('data-invalid', 'false');

		// Moving pointer onto a disabled cell (Exam 1's date) switches to red invalid state
		const exam1Cell = page.getByTestId('wizard.step-3-calendar.date-2026-10-05').element();
		const exam1Rect = exam1Cell.getBoundingClientRect();
		const monthCol = page.getByTestId('wizard.step-3-calendar.month-col').element();
		monthCol.dispatchEvent(
			new PointerEvent('pointermove', {
				bubbles: true,
				clientX: exam1Rect.left + exam1Rect.width / 2,
				clientY: exam1Rect.top + exam1Rect.height / 2,
				pointerType: 'mouse'
			})
		);
		await expect.element(cursorLabel).toHaveAttribute('data-invalid', 'true');
		await expect.element(cursorLabel).toMatchTextContent('Setting: Exam 2 · taken by Exam 1');

		// Moving the pointer outside the calendar hides the cursor label
		await page.getByTestId('wizard.step-3-tab-exam-2').hover();
		await expect.element(cursorLabel).not.toBeInTheDocument();
	});
});
