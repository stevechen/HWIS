import { page } from 'vite-plus/test/browser';
import { describe, it, expect, vi, beforeEach } from 'vite-plus/test';
import { render } from 'vitest-browser-svelte';
import { createMockEvaluationSet } from '../../fixtures/evaluations';
import { buildViewerSession, type ViewerSessionConfig } from '../../mocks/route-mocks';

const mockMutation = vi.fn().mockResolvedValue(undefined);
const mockQuery = vi.fn();
const mockUseQuery = vi.fn();

vi.mock('convex-svelte', () => ({
	useQuery: (...args: unknown[]) => mockUseQuery(...args),
	useConvexClient: vi.fn(() => ({
		mutation: mockMutation,
		query: mockQuery
	}))
}));

vi.mock('$lib/viewer.svelte', () => ({
	useViewer: vi.fn()
}));

import TeacherEvaluationsPage from '$src/routes/evaluations/+page.svelte';

function viewerFor(config: ViewerSessionConfig) {
	return buildViewerSession(config);
}

describe('Teacher Evaluations Page', () => {
	beforeEach(async () => {
		vi.clearAllMocks();
		mockUseQuery.mockReturnValue({
			data: createMockEvaluationSet(),
			isLoading: false,
			error: null
		});
		const { useViewer } = await import('$lib/viewer.svelte');
		vi.mocked(useViewer).mockReturnValue(viewerFor({ role: 'teacher', status: 'active' }));
	});

	it('renders core controls and keyboard-focusable evaluation cards', async () => {
		await render(TeacherEvaluationsPage);

		await expect
			.element(page.getByRole('button', { name: 'New', exact: true }))
			.toBeInTheDocument();
		await expect.element(page.getByRole('region', { name: 'Evaluations' })).toBeInTheDocument();

		const card = page.getByRole('button', { name: /Evaluation/ }).first();
		await expect.element(card).toHaveAttribute('tabindex', '0');
	});

	it('filters visible evaluation cards when typing a student name', async () => {
		const allEvaluations = createMockEvaluationSet();
		mockUseQuery.mockImplementation((_fn: unknown, argsFn?: () => { studentFilter?: string }) => ({
			get data() {
				const filter = argsFn?.().studentFilter?.trim().toLowerCase();
				if (!filter) return allEvaluations;
				return allEvaluations.filter((e) => e.englishName?.toLowerCase().includes(filter));
			},
			isLoading: false,
			error: null
		}));

		await render(TeacherEvaluationsPage);

		await expect.element(page.getByText('Alice Chen')).toBeInTheDocument();
		await expect.element(page.getByText('Bob Wang')).toBeInTheDocument();

		const studentFilter = page.getByRole('textbox', { name: 'Filter by student' });
		await studentFilter.fill('Alice');

		await expect.element(page.getByText('Alice Chen')).toBeInTheDocument();
		await expect.element(page.getByText('Bob Wang')).not.toBeInTheDocument();
	});

	it('shows empty state when no evaluations exist', async () => {
		mockUseQuery.mockReturnValue({ data: [], isLoading: false, error: null });

		await render(TeacherEvaluationsPage);
		await expect.element(page.getByText('No evaluations found')).toBeInTheDocument();
	});

	it('renders error state when the evaluations query fails', async () => {
		mockUseQuery.mockReturnValue({
			data: null,
			isLoading: false,
			error: new Error('Failed to load')
		});

		await render(TeacherEvaluationsPage);
		await expect.element(page.getByText(/Error loading evaluations/)).toBeInTheDocument();
	});
});
