import { page } from 'vite-plus/test/browser';
import { describe, it, expect, vi, beforeEach } from 'vite-plus/test';
import { render } from 'vitest-browser-svelte';
import type { EvaluationEntry } from '$lib/components/timeline/types';
import { createMockEvaluation } from '../../../fixtures/evaluations';

// Mock convex-svelte with proper data structure for both queries
const mockMutation = vi.fn().mockResolvedValue(undefined);
const mockQuery = vi.fn();
let currentEvals: EvaluationEntry[] = [];

// The admin evaluations page uses two queries:
// 1. nonPaginatedQuery - returns an array directly
// 2. paginatedQuery - returns { page: [...], isDone: boolean, continueCursor: string | null }
// We need to mock both properly by making data both an array and an object with page property

// Create a mock data structure that works for both query types
const createMockQueryData = (items: EvaluationEntry[] = []) => {
	const data = [...items] as EvaluationEntry[] & {
		page: EvaluationEntry[];
		isDone: boolean;
		continueCursor: null;
	};
	data.page = items;
	data.isDone = true;
	data.continueCursor = null;
	return data;
};

vi.mock('convex-svelte', () => ({
	useQuery: vi.fn((_queryFn: unknown, argsFn?: unknown) => ({
		get data() {
			const args = typeof argsFn === 'function' ? (argsFn as () => unknown)() : argsFn;
			if (args === 'skip') return undefined;
			return createMockQueryData(currentEvals);
		},
		isLoading: false,
		error: null
	})),
	useConvexClient: vi.fn(() => ({
		mutation: mockMutation,
		query: mockQuery
	}))
}));

// Import after mocks
import { getFunctionName } from 'convex/server';
import { useQuery } from 'convex-svelte';
import { api } from '$convex/_generated/api';
import AdminEvaluationsPage from '$src/routes/admin/evaluations/+page.svelte';

describe('Admin Evaluations Page', () => {
	function invokeQueryArgsFor(queryFn: unknown): unknown {
		const calls = vi.mocked(useQuery).mock.calls;
		const address = getFunctionName(queryFn as never);
		const call = calls.find(([apiFn]) => getFunctionName(apiFn as never) === address);
		expect(call, `expected useQuery to be called for ${address}`).toBeDefined();
		const argsClosure = call![1] as () => unknown;
		return argsClosure();
	}

	beforeEach(() => {
		vi.clearAllMocks();
		currentEvals = [];
	});

	describe('Query Gating', () => {
		it('skips the non-paginated query when no filters are active', async () => {
			await render(AdminEvaluationsPage);

			const args = invokeQueryArgsFor(api.evaluations.listAllEvaluations);
			expect(args).toBe('skip');
		});

		it('skips the paginated query when filters are active', async () => {
			await render(AdminEvaluationsPage);
			const studentFilter = page.getByRole('textbox', { name: 'Filter by student name' });
			await studentFilter.fill('Alice');

			const args = invokeQueryArgsFor(api.evaluations.listAllEvaluationsPaginated);
			expect(args).toBe('skip');
		});

		it('uses real args for the paginated query when no filters are active', async () => {
			await render(AdminEvaluationsPage);

			const args = invokeQueryArgsFor(api.evaluations.listAllEvaluationsPaginated);
			expect(args).not.toBe('skip');
		});

		it('uses real args for the non-paginated query when filters are active', async () => {
			await render(AdminEvaluationsPage);
			const teacherFilter = page.getByRole('textbox', { name: 'Filter by teacher' });
			await teacherFilter.fill('Johnson');

			const args = invokeQueryArgsFor(api.evaluations.listAllEvaluations);
			expect(args).not.toBe('skip');
		});
	});

	describe('Filter & Toggle Controls', () => {
		it('accepts filter text in student and teacher inputs', async () => {
			await render(AdminEvaluationsPage);
			const studentFilter = page.getByRole('textbox', { name: 'Filter by student name' });
			const teacherFilter = page.getByRole('textbox', { name: 'Filter by teacher' });
			await studentFilter.fill('Alice');
			await teacherFilter.fill('Johnson');
			await expect.element(studentFilter).toHaveValue('Alice');
			await expect.element(teacherFilter).toHaveValue('Johnson');
		});

		it('sort toggle changes aria-label', async () => {
			await render(AdminEvaluationsPage);
			const sortButton = page.getByRole('button', { name: 'Newest First' });
			await sortButton.click();
			await expect.element(page.getByRole('button', { name: 'Oldest First' })).toBeInTheDocument();
		});

		it('show unenrolled toggle changes aria-label', async () => {
			await render(AdminEvaluationsPage);
			const toggleButton = page.getByRole('button', { name: 'Show unenrolled students' });
			await toggleButton.click();
			await expect
				.element(page.getByRole('button', { name: 'Hide unenrolled students' }))
				.toBeInTheDocument();
		});

		it('show details toggle changes aria-label', async () => {
			await render(AdminEvaluationsPage);
			const detailsButton = page.getByRole('button', { name: 'Show Details' });
			await detailsButton.click();
			await expect.element(page.getByRole('button', { name: 'Hide Details' })).toBeInTheDocument();
		});
	});

	describe('Rendered Timeline Toggles', () => {
		it('toggles teacher name visibility on evaluation cards and updates aria-label', async () => {
			currentEvals = [
				createMockEvaluation({
					_id: 'eval-1',
					englishName: 'Alice Chen',
					teacherName: 'Ms. Johnson',
					status: 'Enrolled'
				})
			];

			await render(AdminEvaluationsPage);

			await expect.element(page.getByText('Alice Chen')).toBeVisible();
			const toggleButton = page.getByTestId('admin-evaluations.toggle-teacher-name');
			await expect.element(toggleButton).toHaveAttribute('aria-label', 'Show teacher name');
			await expect.element(page.getByText('Ms. Johnson')).not.toBeInTheDocument();

			await toggleButton.click();
			await expect.element(toggleButton).toHaveAttribute('aria-label', 'Hide teacher name');
			await expect.element(page.getByText('Ms. Johnson')).toBeVisible();

			await toggleButton.click();
			await expect.element(toggleButton).toHaveAttribute('aria-label', 'Show teacher name');
			await expect.element(page.getByText('Ms. Johnson')).not.toBeInTheDocument();
		});

		it('keeps all enrolled students visible across unenrolled toggle states', async () => {
			currentEvals = [
				createMockEvaluation({
					_id: 'eval-enrolled-1',
					englishName: 'Alice Chen',
					status: 'Enrolled'
				}),
				createMockEvaluation({
					_id: 'eval-enrolled-2',
					englishName: 'Bob Wang',
					status: 'Enrolled'
				})
			];

			await render(AdminEvaluationsPage);

			await expect.element(page.getByText('Alice Chen')).toBeVisible();
			await expect.element(page.getByText('Bob Wang')).toBeVisible();
			const toggle = page.getByTestId('admin-evaluations.unenrolled');
			await expect.element(toggle).toHaveAttribute('aria-label', 'Show unenrolled students');
			expect(invokeQueryArgsFor(api.evaluations.listAllEvaluationsPaginated)).toEqual(
				expect.objectContaining({ showUnenrolled: false })
			);

			await toggle.click();
			await expect.element(toggle).toHaveAttribute('aria-label', 'Hide unenrolled students');
			await expect.element(page.getByText('Alice Chen')).toBeVisible();
			await expect.element(page.getByText('Bob Wang')).toBeVisible();
			expect(invokeQueryArgsFor(api.evaluations.listAllEvaluationsPaginated)).toEqual(
				expect.objectContaining({ showUnenrolled: true })
			);

			await toggle.click();
			await expect.element(toggle).toHaveAttribute('aria-label', 'Show unenrolled students');
			await expect.element(page.getByText('Alice Chen')).toBeVisible();
			await expect.element(page.getByText('Bob Wang')).toBeVisible();
			expect(invokeQueryArgsFor(api.evaluations.listAllEvaluationsPaginated)).toEqual(
				expect.objectContaining({ showUnenrolled: false })
			);
		});
	});

	describe('Empty State', () => {
		it('shows empty state when no evaluations', async () => {
			await render(AdminEvaluationsPage);
			await expect.element(page.getByText(/No evaluations found/)).toBeInTheDocument();
		});
	});

	describe('Error State', () => {
		it('renders error state when the paginated query fails', async () => {
			const { useQuery } = await import('convex-svelte');
			vi.mocked(useQuery)
				.mockReturnValueOnce({
					data: createMockQueryData(),
					isLoading: false,
					error: null
				} as unknown as ReturnType<typeof useQuery>)
				.mockReturnValueOnce({
					data: null,
					isLoading: false,
					error: new Error('Failed to load')
				} as unknown as ReturnType<typeof useQuery>);

			await render(AdminEvaluationsPage);
			await expect.element(page.getByText(/Error loading evaluations/)).toBeInTheDocument();
		});
	});
});
