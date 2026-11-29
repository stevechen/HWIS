import { page } from 'vite-plus/test/browser';
import { describe, it, expect, vi, beforeEach } from 'vite-plus/test';
import { render } from 'vitest-browser-svelte';
import InlineHolidayImport from '$lib/components/esl/wizard/InlineHolidayImport.svelte';

const actionMock = vi.fn();

vi.mock('convex-svelte', () => ({
	useQuery: vi.fn(() => ({ data: undefined, isLoading: false, error: null })),
	useConvexClient: vi.fn(() => ({ action: actionMock }))
}));

const PREVIEW_RESULT = {
	years: [{ rocYear: '115', fileName: '115.csv', status: 'ok', days: 4, holidays: 2 }],
	days: [
		{ date: '2026-09-28', name: "Teacher's Day", needsReview: false },
		{ date: '2026-10-10', name: 'National Day', needsReview: false },
		{ date: '2026-12-31', name: '農曆除夕', needsReview: true }
	],
	skippedTaken: 0,
	outOfRange: 0,
	plainWeekends: 0,
	weekendHolidays: 0
} as const;

describe('InlineHolidayImport — draft holiday staging', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		actionMock.mockResolvedValue(structuredClone(PREVIEW_RESULT));
	});

	it('auto-checks ROC years from semesterUploadYears (S1 = 2 years)', async () => {
		await render(InlineHolidayImport, {
			term: 'S1',
			startDate: '2026-08-31',
			schoolYear: '2026-2027'
		});

		await expect.element(page.getByTestId('wizard.step-2-holiday.gov-year-115')).toBeChecked();
		await expect.element(page.getByTestId('wizard.step-2-holiday.gov-year-116')).toBeChecked();
	});

	it('auto-checks ROC years from semesterUploadYears (S2 = 1 year)', async () => {
		await render(InlineHolidayImport, {
			term: 'S2',
			startDate: '2026-02-11',
			schoolYear: '2025-2026'
		});

		await expect.element(page.getByTestId('wizard.step-2-holiday.gov-year-115')).toBeChecked();
		await expect
			.element(page.getByTestId('wizard.step-2-holiday.gov-year-116'))
			.not.toBeInTheDocument();
	});

	it('automatically stages all official holidays with source names when translation needs review', async () => {
		const onImported = vi.fn();
		await render(InlineHolidayImport, {
			term: 'S1',
			startDate: '2026-08-31',
			schoolYear: '2026-2027',
			autoImport: true,
			onImported
		});

		await vi.waitFor(() => expect(onImported).toHaveBeenCalledOnce());
		expect(onImported).toHaveBeenCalledWith([
			{ date: '2026-09-28', name: "Teacher's Day" },
			{ date: '2026-10-10', name: 'National Day' },
			{ date: '2026-12-31', name: '農曆除夕' }
		]);
		expect(actionMock.mock.calls[0]?.[1]).toMatchObject({
			draft: { year: '2026-2027', term: 'S1', startDate: '2026-08-31' },
			rocYears: ['115', '116']
		});
	});

	it('auto-imports ROC 116 holidays for 2026-2027 S2', async () => {
		const onImported = vi.fn();
		actionMock.mockReset().mockResolvedValue({
			years: [{ rocYear: '116', fileName: '116.csv', status: 'ok', days: 365, holidays: 24 }],
			days: [
				{ date: '2027-03-01', name: 'Peace Memorial Day', needsReview: false },
				{ date: '2027-04-05', name: 'Children’s Day / Tomb Sweeping Day', needsReview: false },
				{ date: '2027-06-09', name: 'Dragon Boat Festival', needsReview: false }
			],
			skippedTaken: 0,
			outOfRange: 0,
			plainWeekends: 0,
			weekendHolidays: 1
		});
		await render(InlineHolidayImport, {
			term: 'S2',
			startDate: '2027-02-11',
			schoolYear: '2026-2027',
			autoImport: true,
			onImported
		});

		await vi.waitFor(() => expect(onImported).toHaveBeenCalledOnce());
		expect(actionMock.mock.calls[0]?.[1]).toMatchObject({
			draft: { year: '2026-2027', term: 'S2', startDate: '2027-02-11' },
			rocYears: ['116']
		});
		expect(onImported).toHaveBeenCalledWith([
			{ date: '2027-03-01', name: 'Peace Memorial Day' },
			{ date: '2027-04-05', name: 'Children’s Day / Tomb Sweeping Day' },
			{ date: '2027-06-09', name: 'Dragon Boat Festival' }
		]);
	});

	it('keeps the flow blocked after import errors and offers retry', async () => {
		const onImported = vi.fn();
		actionMock.mockReset();
		actionMock.mockRejectedValueOnce(new Error('Government calendar unavailable'));
		actionMock.mockResolvedValue(PREVIEW_RESULT);
		await render(InlineHolidayImport, {
			term: 'S1',
			startDate: '2026-08-31',
			schoolYear: '2026-2027',
			autoImport: true,
			onImported
		});

		await expect.element(page.getByTestId('wizard.step-2-holiday.gov-error')).toBeInTheDocument();
		await expect.element(page.getByTestId('wizard.step-2-holiday.retry')).toBeInTheDocument();
		expect(onImported).not.toHaveBeenCalled();

		await page.getByTestId('wizard.step-2-holiday.retry').click();
		await vi.waitFor(() => expect(onImported).toHaveBeenCalledOnce());
	});

	it('does not treat unpublished government years as a successful empty import', async () => {
		const onImported = vi.fn();
		actionMock.mockReset().mockResolvedValue({
			...PREVIEW_RESULT,
			years: [{ rocYear: '116', fileName: null, status: 'missing', days: 0, holidays: 0 }],
			days: []
		});
		await render(InlineHolidayImport, {
			term: 'S1',
			startDate: '2026-08-31',
			schoolYear: '2026-2027',
			autoImport: true,
			onImported
		});

		await expect
			.element(page.getByTestId('wizard.step-2-holiday.gov-error'))
			.toMatchTextContent('Official holiday data is unavailable for ROC year 116');
		await expect.element(page.getByTestId('wizard.step-2-holiday.retry')).toBeInTheDocument();
		expect(onImported).not.toHaveBeenCalled();
	});

	it('shows preview when preview button is clicked and stages days on import', async () => {
		const onImported = vi.fn();
		await render(InlineHolidayImport, {
			term: 'S1',
			startDate: '2026-08-31',
			schoolYear: '2026-2027',
			onImported
		});

		await page.getByTestId('wizard.step-2-holiday.gov-preview').click();

		await expect
			.element(page.getByTestId('wizard.step-2-holiday.gov-preview-result'))
			.toMatchTextContent("Teacher's Day");

		await page.getByTestId('wizard.step-2-holiday.gov-import').click();
		await expect
			.element(page.getByTestId('wizard.step-2-holiday.gov-staged'))
			.toMatchTextContent('3 off days staged');
		expect(onImported).toHaveBeenCalledOnce();
	});

	it('shows loading state during preview', async () => {
		let resolvePreview: (value: typeof PREVIEW_RESULT) => void;
		const previewPromise = new Promise<typeof PREVIEW_RESULT>((resolve) => {
			resolvePreview = resolve;
		});
		actionMock.mockImplementationOnce(() => previewPromise);

		await render(InlineHolidayImport, {
			term: 'S1',
			startDate: '2026-08-31',
			schoolYear: '2026-2027'
		});

		await page.getByTestId('wizard.step-2-holiday.gov-preview').click();

		await expect
			.element(page.getByTestId('wizard.step-2-holiday.gov-preview'))
			.toMatchTextContent('Reading…');

		resolvePreview!(PREVIEW_RESULT);
		await vi.waitFor(() => {
			expect(actionMock.mock.calls.length).toBe(1);
		});
	});

	it('disables preview when no years are checked', async () => {
		await render(InlineHolidayImport, {
			term: 'S1',
			startDate: '2026-08-31',
			schoolYear: '2026-2027'
		});

		for (const rocYear of ['115', '116']) {
			(
				page.getByTestId(`wizard.step-2-holiday.gov-year-${rocYear}`).element() as HTMLInputElement
			).click();
		}

		await expect.element(page.getByTestId('wizard.step-2-holiday.gov-preview')).toBeDisabled();
	});

	it('clears preview when year selection changes', async () => {
		await render(InlineHolidayImport, {
			term: 'S1',
			startDate: '2026-08-31',
			schoolYear: '2026-2027'
		});

		await page.getByTestId('wizard.step-2-holiday.gov-preview').click();
		await expect
			.element(page.getByTestId('wizard.step-2-holiday.gov-preview-result'))
			.toBeInTheDocument();

		(page.getByTestId('wizard.step-2-holiday.gov-year-115').element() as HTMLInputElement).click();

		await expect
			.element(page.getByTestId('wizard.step-2-holiday.gov-preview-result'))
			.not.toBeInTheDocument();
	});
});
