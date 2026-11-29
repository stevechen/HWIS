import { page } from 'vite-plus/test/browser';
import { describe, it, expect, vi, beforeEach } from 'vite-plus/test';
import { render } from 'vitest-browser-svelte';
import type { Id } from '$convex/_generated/dataModel';
import { createConvexQueryRouter, queryResult } from '../../../mocks/convex';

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

const { mockGoto } = vi.hoisted(() => ({
	mockGoto: vi.fn()
}));

vi.mock('$app/navigation', () => ({
	goto: mockGoto
}));

const mockUseQuery = vi.fn();

vi.mock('convex-svelte', () => ({
	useQuery: (...args: unknown[]) => mockUseQuery(...args),
	useConvexClient: vi.fn(() => ({
		mutation: vi.fn().mockResolvedValue(undefined),
		query: vi.fn().mockResolvedValue({})
	}))
}));

import EvaluationFormPage from '$src/routes/evaluations/new/+page.svelte';

describe('Evaluation Form', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		const router = createConvexQueryRouter({
			'categories:list': queryResult(mockCategories),
			'students:list': queryResult(mockStudents)
		});
		mockUseQuery.mockImplementation(router);
	});

	it('shows lock notice at the top of the Evaluation Details card, before the Submit button', async () => {
		await render(EvaluationFormPage);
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

	describe('Submit Validation', () => {
		it('shows validation error when no student is selected', async () => {
			await render(EvaluationFormPage);

			await page.getByRole('button', { name: 'Submit evaluation' }).click();

			await expect
				.element(page.getByText('Please select at least one student'))
				.toBeInTheDocument();
			expect(mockGoto).not.toHaveBeenCalled();
		});

		it('shows validation error when no category is selected', async () => {
			await render(EvaluationFormPage);

			await page.getByRole('button', { name: 'Select John Doe' }).click();
			await page.getByRole('button', { name: 'Submit evaluation' }).click();

			await expect.element(page.getByText('Please select a category')).toBeInTheDocument();
			expect(mockGoto).not.toHaveBeenCalled();
		});
	});
});
