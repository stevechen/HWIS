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

const IMPORT_REPORT = {
	years: [
		{
			rocYear: '115',
			fileName: '115.csv',
			status: 'ok',
			days: 4,
			holidays: 2,
			cache: { inserted: 2, updated: 0, deleted: 0 }
		}
	],
	events: {
		inserted: 2,
		skippedTaken: 0,
		outOfRange: 0,
		plainWeekends: 0,
		weekendHolidays: 0,
		needsReview: []
	}
} as const;

describe('InlineHolidayImport — one-click holiday import', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		actionMock.mockImplementation(() => {
			const first = actionMock.mock.calls.length <= 1;
			return Promise.resolve(structuredClone(first ? PREVIEW_RESULT : IMPORT_REPORT));
		});
	});

	it('auto-checks ROC years from semesterUploadYears (S1 = 2 years)', async () => {
		await render(InlineHolidayImport, {
			semesterId: 's1' as never,
			term: 'S1',
			startDate: '2026-08-31'
		});

		await expect.element(page.getByTestId('wizard.step-2-holiday.gov-year-115')).toBeChecked();
		await expect.element(page.getByTestId('wizard.step-2-holiday.gov-year-116')).toBeChecked();
	});

	it('auto-checks ROC years from semesterUploadYears (S2 = 1 year)', async () => {
		await render(InlineHolidayImport, {
			semesterId: 's1' as never,
			term: 'S2',
			startDate: '2026-02-11'
		});

		await expect.element(page.getByTestId('wizard.step-2-holiday.gov-year-115')).toBeChecked();
		await expect
			.element(page.getByTestId('wizard.step-2-holiday.gov-year-116'))
			.not.toBeInTheDocument();
	});

	it('automatically stages all official holidays with source names when translation needs review', async () => {
		const onImported = vi.fn();
		await render(InlineHolidayImport, {
			semesterId: 'new',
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
			semesterId: 'new',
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
			semesterId: 'new',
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
			semesterId: 'new',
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

	it('shows preview when preview button is clicked', async () => {
		await render(InlineHolidayImport, {
			semesterId: 's1' as never,
			term: 'S1',
			startDate: '2026-08-31'
		});

		await page.getByTestId('wizard.step-2-holiday.gov-preview').click();

		await expect
			.element(page.getByTestId('wizard.step-2-holiday.gov-preview-result'))
			.toBeInTheDocument();
		await expect
			.element(page.getByTestId('wizard.step-2-holiday.gov-preview-result'))
			.toMatchTextContent(/2026-09-28/);
		await expect
			.element(page.getByTestId('wizard.step-2-holiday.gov-preview-result'))
			.toMatchTextContent("Teacher's Day");
	});

	it('shows loading spinner during preview', async () => {
		let resolvePreview: (value: typeof PREVIEW_RESULT) => void;
		const previewPromise = new Promise<typeof PREVIEW_RESULT>((resolve) => {
			resolvePreview = resolve;
		});
		actionMock.mockImplementationOnce(() => previewPromise);

		await render(InlineHolidayImport, {
			semesterId: 's1' as never,
			term: 'S1',
			startDate: '2026-08-31'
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

	it('imports holidays after preview and shows report', async () => {
		await render(InlineHolidayImport, {
			semesterId: 's1' as never,
			term: 'S1',
			startDate: '2026-08-31'
		});

		await page.getByTestId('wizard.step-2-holiday.gov-preview').click();
		await expect.element(page.getByTestId('wizard.step-2-holiday.gov-import')).toBeEnabled();

		await page.getByTestId('wizard.step-2-holiday.gov-import').click();

		await expect.element(page.getByTestId('wizard.step-2-holiday.gov-report')).toBeInTheDocument();
		await expect
			.element(page.getByTestId('wizard.step-2-holiday.gov-report'))
			.toMatchTextContent('2 off days added');
	});

	it('shows loading spinner during import', async () => {
		let resolvePreview: (value: typeof PREVIEW_RESULT) => void;
		const previewPromise = new Promise<typeof PREVIEW_RESULT>((resolve) => {
			resolvePreview = resolve;
		});
		let resolveImport: (value: typeof IMPORT_REPORT) => void;
		const importPromise = new Promise<typeof IMPORT_REPORT>((resolve) => {
			resolveImport = resolve;
		});

		let callCount = 0;
		actionMock.mockImplementation(() => {
			callCount++;
			if (callCount === 1) return previewPromise;
			return importPromise;
		});

		await render(InlineHolidayImport, {
			semesterId: 's1' as never,
			term: 'S1',
			startDate: '2026-08-31'
		});

		await page.getByTestId('wizard.step-2-holiday.gov-preview').click();

		// Wait for preview to complete
		resolvePreview!(PREVIEW_RESULT);
		await vi.waitFor(() => {
			expect(actionMock.mock.calls.length).toBe(1);
		});

		// Now click import
		await page.getByTestId('wizard.step-2-holiday.gov-import').click();

		await expect
			.element(page.getByTestId('wizard.step-2-holiday.gov-import'))
			.toMatchTextContent('Importing…');

		resolveImport!(IMPORT_REPORT);
		await vi.waitFor(() => {
			expect(actionMock.mock.calls.length).toBe(2);
		});
	});

	it('disables preview when no years are checked', async () => {
		await render(InlineHolidayImport, {
			semesterId: 's1' as never,
			term: 'S1',
			startDate: '2026-08-31'
		});

		for (const rocYear of ['115', '116']) {
			(
				page.getByTestId(`wizard.step-2-holiday.gov-year-${rocYear}`).element() as HTMLInputElement
			).click();
		}

		await expect.element(page.getByTestId('wizard.step-2-holiday.gov-preview')).toBeDisabled();
	});

	it('clears preview and report when year selection changes', async () => {
		await render(InlineHolidayImport, {
			semesterId: 's1' as never,
			term: 'S1',
			startDate: '2026-08-31'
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
