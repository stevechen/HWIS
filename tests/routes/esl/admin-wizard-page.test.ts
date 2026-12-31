import { page } from 'vite-plus/test/browser';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vite-plus/test';
import { render } from 'vitest-browser-svelte';

const gotoMock = vi.fn();
const beforeNavigateMock = vi.fn();
const actionMock = vi.fn();

vi.mock('$app/navigation', () => ({
	goto: (...args: unknown[]) => gotoMock(...args),
	beforeNavigate: (...args: unknown[]) => beforeNavigateMock(...args)
}));

vi.mock('convex-svelte', () => ({
	useQuery: vi.fn(() => ({ data: undefined, isLoading: false, error: null })),
	useConvexClient: vi.fn(() => ({
		action: (...args: unknown[]) => actionMock(...args),
		mutation: vi.fn(),
		query: vi.fn()
	}))
}));

import WizardPage from '$src/routes/esl/admin/semesters/new/wizard/+page.svelte';

const STORAGE_KEY = 'hwis:esl-wizard';

function stored(): string | null {
	return sessionStorage.getItem(STORAGE_KEY);
}

/** S1 is deterministic because Date is pinned to August (S1 window). */
async function chooseRoomLimit(): Promise<void> {
	const select = page.getByTestId('wizard.step-1-room-limit');
	await expect.element(select).toBeVisible();
	await select.selectOptions('E');
}

describe('ESL semester wizard route', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		sessionStorage.clear();
		actionMock.mockResolvedValue({
			years: [{ rocYear: '115', fileName: '115.csv', status: 'ok', days: 2, holidays: 1 }],
			days: [{ date: '2026-10-09', name: 'National Day', needsReview: false }],
			skippedTaken: 0,
			outOfRange: 0,
			plainWeekends: 0,
			weekendHolidays: 0
		});
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(new Date('2026-08-15T12:00:00Z'));
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it('renders the single-screen wizard shell and opens the semester dates dialog', async () => {
		await render(WizardPage);

		await expect.element(page.getByTestId('wizard.root')).toBeInTheDocument();
		await expect.element(page.getByTestId('wizard.semester-setup-flow')).toBeInTheDocument();
		await expect.element(page.getByTestId('wizard.semester-dates-dialog')).toBeInTheDocument();
		await expect.element(page.getByTestId('wizard.progress')).not.toBeInTheDocument();
		await expect.element(page.getByTestId('wizard.step-1-tab')).not.toBeInTheDocument();
	});

	it('hands the seeded S1 state down into the semester dates dialog', async () => {
		await render(WizardPage);

		const dialog = page.getByTestId('wizard.semester-dates-dialog');
		await expect.element(dialog.getByTestId('wizard.step-1-term-S1')).toBeInTheDocument();
		await expect
			.element(dialog.getByTestId('wizard.step-1-school-year'))
			.toMatchTextContent('2026-2027');
		await expect
			.element(dialog.getByTestId('wizard.step-1-start-date'))
			.toMatchTextContent('2026-08-31');
		await expect.element(dialog.getByTestId('wizard.step-1-picker.row-1')).toBeInTheDocument();
		await expect.element(dialog.getByTestId('wizard.step-2-end-picker')).toBeInTheDocument();
	});

	it('requires ESL room limit for S1 before saving dates and persists confirmed state', async () => {
		await render(WizardPage);

		const saveButton = page.getByTestId('wizard.semester-dates-save');
		await expect.element(saveButton).toBeDisabled();
		await expect.element(page.getByTestId('wizard.room-limit-hint')).toBeInTheDocument();
		await expect.element(page.getByRole('alert')).not.toBeInTheDocument();

		await chooseRoomLimit();
		await expect.element(saveButton).toBeEnabled();

		await page.getByTestId('wizard.step-1-room-limit').selectOptions('');
		await expect.element(saveButton).toBeDisabled();
		await expect.element(page.getByRole('alert')).toBeInTheDocument();

		await chooseRoomLimit();
		await expect.element(saveButton).toBeEnabled();
		await saveButton.click();

		await expect.element(page.getByTestId('wizard.semester-dates-dialog')).not.toBeInTheDocument();
		await expect
			.element(page.getByRole('heading', { name: 'Choose exam dates' }))
			.toBeInTheDocument();
		await vi.waitFor(() => {
			expect(stored()).toContain('"setupDatesConfirmed":true');
		});
	});

	it('allows saving S2 dates without classroom setup', async () => {
		await render(WizardPage);

		await page.getByTestId('wizard.step-1-term-S2').click();
		await expect
			.element(page.getByText('No classroom setup is needed for S2.'))
			.toBeInTheDocument();
		await expect.element(page.getByTestId('wizard.semester-dates-save')).toBeEnabled();
	});

	it('resumes confirmed wizard state after a refresh without reopening the dates dialog', async () => {
		const first = await render(WizardPage);
		await chooseRoomLimit();
		await page.getByTestId('wizard.semester-dates-save').click();
		await expect
			.element(page.getByRole('heading', { name: 'Choose exam dates' }))
			.toBeInTheDocument();
		await first.unmount();

		await render(WizardPage);

		await expect.element(page.getByTestId('wizard.resumed')).toBeInTheDocument();
		await expect.element(page.getByTestId('wizard.semester-dates-dialog')).not.toBeInTheDocument();
		await expect
			.element(page.getByRole('heading', { name: 'Choose exam dates' }))
			.toBeInTheDocument();
	});

	it('cancels by discarding the stored state and leaving the wizard', async () => {
		await render(WizardPage);
		await chooseRoomLimit();
		await page.getByTestId('wizard.semester-dates-save').click();
		await vi.waitFor(() => {
			expect(stored()).toContain('"setupDatesConfirmed":true');
		});

		await page.getByRole('button', { name: 'Cancel' }).click();

		await vi.waitFor(() => {
			expect(gotoMock).toHaveBeenCalledWith('/esl/admin/semesters');
		});
		expect(stored()).toBeNull();
	});

	it('renders one start recalculate hint on override and manages S1 custom rooms without duplicates', async () => {
		await render(WizardPage);

		const dialog = page.getByTestId('wizard.semester-dates-dialog');
		await dialog.getByTestId('wizard.step-1-picker.date-2026-09-07').click();
		await expect
			.element(dialog.getByTestId('wizard.step-1-start-date'))
			.toMatchTextContent('2026-09-07');
		expect(dialog.getByTestId('wizard.step-1-recalculate').elements()).toHaveLength(1);
		await dialog.getByTestId('wizard.step-1-recalculate-button').click();
		await expect
			.element(dialog.getByTestId('wizard.step-1-start-date'))
			.toMatchTextContent('2026-08-31');

		await dialog.getByTestId('wizard.step-1-custom-room-input').fill('Library');
		await dialog.getByRole('button', { name: 'Add room' }).click();
		await expect.element(dialog.getByText('Library')).toBeInTheDocument();

		await dialog.getByTestId('wizard.step-1-custom-room-input').fill('esl a');
		await dialog.getByRole('button', { name: 'Add room' }).click();
		await expect.element(dialog.getByText('That room is already listed.')).toBeInTheDocument();

		await dialog.getByRole('button', { name: 'Remove Library' }).click();
		await expect.element(dialog.getByText('Library')).not.toBeInTheDocument();
	});
});
