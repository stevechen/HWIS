import { page } from 'vite-plus/test/browser';
import { describe, it, expect, vi, beforeEach } from 'vite-plus/test';
import { render } from 'vitest-browser-svelte';
import type { Id } from '$convex/_generated/dataModel';

const mockStudents = [
	{
		_id: 'student-001' as Id<'students'>,
		studentId: 'SE2024001',
		englishName: 'John Doe',
		chineseName: '張三',
		classInfo: null,
		status: 'Enrolled' as const
	},
	{
		_id: 'student-002' as Id<'students'>,
		studentId: 'SE2024002',
		englishName: 'Jane Smith',
		chineseName: '李四',
		classInfo: null,
		status: 'Enrolled' as const
	}
];

const mockCategories = [{ _id: 'cat-001' as const, name: 'Academic' }];

const { mockGoto, mockMutation } = vi.hoisted(() => ({
	mockGoto: vi.fn(),
	mockMutation: vi.fn().mockResolvedValue(undefined)
}));

vi.mock('$app/navigation', () => ({
	goto: mockGoto
}));

vi.mock('convex-svelte', () => ({
	useQuery: vi.fn(() => ({
		data: [],
		isLoading: false,
		isStale: false,
		error: undefined
	})),
	useConvexClient: vi.fn(() => ({
		mutation: mockMutation,
		query: vi.fn().mockResolvedValue({})
	}))
}));

import EvaluationFormPage from '$src/routes/evaluations/new/+page.svelte';

describe('Evaluation Form', () => {
	beforeEach(async () => {
		vi.clearAllMocks();
		const { useQuery } = await import('convex-svelte');
		// First query: categories
		vi.mocked(useQuery).mockReturnValueOnce({
			data: mockCategories,
			isLoading: false,
			isStale: false,
			error: undefined
		});
		// Second query: students
		vi.mocked(useQuery).mockReturnValueOnce({
			data: mockStudents,
			isLoading: false,
			isStale: false,
			error: undefined
		});
	});

	it('shows search input for filtering students', async () => {
		render(EvaluationFormPage);
		await expect
			.element(page.getByPlaceholder('Filter by names (separated by commas) or ID...'))
			.toBeInTheDocument();
	});

	it('renders submit button', async () => {
		render(EvaluationFormPage);
		await expect
			.element(page.getByRole('button', { name: 'Submit Evaluation' }))
			.toBeInTheDocument();
	});

	it('shows student count indicator', async () => {
		render(EvaluationFormPage);
		await expect.element(page.getByText('0 selected')).toBeInTheDocument();
	});

	it('shows lock notice at the top of the Evaluation Details card, before the Submit button', async () => {
		render(EvaluationFormPage);
		const lockNotice = page.getByText(/locks for edits on/i);
		const submitButton = page.getByRole('button', { name: 'Submit evaluation' });
		await expect.element(lockNotice).toBeInTheDocument();

		const lockEl = lockNotice.element();
		const submitEl = submitButton.element();
		// Lock notice should precede the Submit button in DOM order
		expect(
			lockEl.compareDocumentPosition(submitEl) & Node.DOCUMENT_POSITION_FOLLOWING
		).toBeTruthy();
	});

	describe('Submit Behavior', () => {
		it('calls goto on successful submit', async () => {
			render(EvaluationFormPage);

			// Select a student
			const student = page.getByRole('button', { name: 'Select John Doe' });
			await student.click();

			// Select a category
			await page.getByRole('button', { name: 'Select category' }).click();
			await page.getByRole('option', { name: 'Academic' }).click();

			// Submit the evaluation
			await page.getByRole('button', { name: 'Submit evaluation' }).click();

			expect(mockGoto).toHaveBeenCalledWith('/evaluations');
			// The form defaults to +10 displayed, which must store as +1 canonical.
			expect(mockMutation).toHaveBeenCalledWith(
				expect.anything(),
				expect.objectContaining({ value: 1 })
			);
		});

		it('stores canonical points for a 10× point button', async () => {
			render(EvaluationFormPage);

			await page.getByRole('button', { name: 'Select John Doe' }).click();
			await page.getByRole('button', { name: 'Select category' }).click();
			await page.getByRole('option', { name: 'Academic' }).click();

			// The button test ID stays canonical (`point-2`) but displays +20.
			await page.getByTestId('evaluations-new.point-2').click();
			await page.getByRole('button', { name: 'Submit evaluation' }).click();

			expect(mockGoto).toHaveBeenCalledWith('/evaluations');
			expect(mockMutation).toHaveBeenCalledWith(
				expect.anything(),
				expect.objectContaining({ value: 2 })
			);
		});

		it('shows validation error when no student is selected', async () => {
			render(EvaluationFormPage);

			// Submit without selecting any student
			await page.getByRole('button', { name: 'Submit evaluation' }).click();

			await expect
				.element(page.getByText('Please select at least one student'))
				.toBeInTheDocument();
			expect(mockGoto).not.toHaveBeenCalled();
		});

		it('shows the selected student count on the submit button', async () => {
			render(EvaluationFormPage);

			const submitButton = page.getByTestId('evaluations-new.submit-button');
			await expect.element(submitButton).toHaveTextContent('Submit Evaluation');

			await page.getByRole('button', { name: 'Select John Doe' }).click();
			await expect.element(submitButton).toHaveTextContent('Submit Evaluation (1 student)');

			await page.getByRole('button', { name: 'Select Jane Smith' }).click();
			await expect.element(submitButton).toHaveTextContent('Submit Evaluation (2 students)');
		});

		it('requires confirmation before submitting more than 20 students', async () => {
			const manyStudents = Array.from({ length: 21 }, (_, idx) => ({
				_id: `student-${String(idx + 1).padStart(3, '0')}` as Id<'students'>,
				studentId: `SE2024${String(idx + 1).padStart(3, '0')}`,
				englishName: `Bulk Student ${String(idx + 1).padStart(2, '0')}`,
				chineseName: `學生${idx + 1}`,
				classInfo: null,
				status: 'Enrolled' as const
			}));

			const { useQuery } = await import('convex-svelte');
			vi.mocked(useQuery).mockReset();
			vi.mocked(useQuery).mockReturnValueOnce({
				data: mockCategories,
				isLoading: false,
				isStale: false,
				error: undefined
			});
			vi.mocked(useQuery).mockReturnValueOnce({
				data: manyStudents,
				isLoading: false,
				isStale: false,
				error: undefined
			});

			render(EvaluationFormPage);

			const search = page.getByPlaceholder('Filter by names (separated by commas) or ID...');
			await search.fill('Bulk Student');
			await page.getByTestId('evaluations-new.select-all').click();
			await expect.element(page.getByText('21 selected')).toBeInTheDocument();

			await page.getByRole('button', { name: 'Select category' }).click();
			await page.getByRole('option', { name: 'Academic' }).click();

			await page.getByTestId('evaluations-new.submit-button').click();

			// Confirmation dialog appears; mutation has not fired yet
			await expect
				.element(page.getByTestId('evaluations-new.confirm-large-batch-dialog'))
				.toBeInTheDocument();
			await expect.element(page.getByText('Confirm Bulk Evaluation')).toBeInTheDocument();
			expect(mockMutation).not.toHaveBeenCalled();

			// Cancelling aborts submission
			await page.getByTestId('evaluations-new.confirm-large-batch-cancel').click();
			await expect
				.element(page.getByTestId('evaluations-new.confirm-large-batch-dialog'))
				.not.toBeInTheDocument();
			expect(mockMutation).not.toHaveBeenCalled();

			// Confirming submits all 21 students
			await page.getByTestId('evaluations-new.submit-button').click();
			await page.getByTestId('evaluations-new.confirm-large-batch-submit').click();

			expect(mockMutation).toHaveBeenCalledOnce();
			const args = mockMutation.mock.calls[0][1] as { studentIds: string[] };
			expect(args.studentIds).toHaveLength(21);
			expect(mockGoto).toHaveBeenCalledWith('/evaluations');
		});

		it('shows validation error when no category is selected', async () => {
			render(EvaluationFormPage);

			// Select a student but no category
			await page.getByRole('button', { name: 'Select John Doe' }).click();

			// Submit
			await page.getByRole('button', { name: 'Submit evaluation' }).click();

			await expect.element(page.getByText('Please select a category')).toBeInTheDocument();
			expect(mockGoto).not.toHaveBeenCalled();
		});
	});
});
