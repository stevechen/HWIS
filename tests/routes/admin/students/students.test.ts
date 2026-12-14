import { page } from 'vite-plus/test/browser';
import { describe, it, expect, vi, beforeEach } from 'vite-plus/test';
import { render } from 'vitest-browser-svelte';
import { createConvexQueryRouter, queryResult } from '../../../mocks/convex';
import { selectOption } from '../../../lib/select';

const mockUseQuery = vi.fn();

vi.mock('convex-svelte', () => ({
	useQuery: (...args: unknown[]) => mockUseQuery(...args),
	useConvexClient: vi.fn(() => ({
		mutation: vi.fn().mockResolvedValue(undefined),
		query: vi.fn().mockResolvedValue({})
	}))
}));

vi.mock('@mmailaender/convex-better-auth-svelte/svelte', () => ({
	useAuth: vi.fn(() => ({
		isLoading: false,
		isAuthenticated: true,
		data: { user: { name: 'Test Admin', role: 'admin' } }
	}))
}));

import StudentsPage from '$src/routes/admin/students/+page.svelte';

const MOCK_CLASSES = [
	{ _id: 'c1', grade: 7, class: '1' },
	{ _id: 'c2', grade: 11, class: 'IB' }
];

const MOCK_STUDENTS = [
	{
		_id: 's1',
		studentId: '7001001',
		englishName: 'Alice Lin',
		chineseName: '林愛麗',
		grade: 7,
		classInfo: { grade: 7, class: '1' },
		status: 'Enrolled',
		note: ''
	},
	{
		_id: 's2',
		studentId: '1101002',
		englishName: 'Bob Wang',
		chineseName: '王鮑勃',
		grade: 11,
		classInfo: { grade: 11, class: 'IB' },
		status: 'Not Enrolled',
		note: ''
	}
];

function mockStudentsQueries(overrides?: {
	students?: ReturnType<typeof queryResult>;
	classes?: ReturnType<typeof queryResult>;
}) {
	mockUseQuery.mockImplementation(
		createConvexQueryRouter(
			{
				'classes:list': overrides?.classes ?? queryResult(MOCK_CLASSES),
				'students:list': overrides?.students ?? queryResult(MOCK_STUDENTS),
				'students:listPaginated':
					overrides?.students ??
					queryResult({
						page: MOCK_STUDENTS,
						isDone: true,
						continueCursor: 'done'
					})
			},
			queryResult([])
		)
	);
}

describe('Students Page', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockStudentsQueries();
	});

	it('renders action controls and filter dropdowns', async () => {
		await render(StudentsPage);
		await expect
			.element(page.getByRole('button', { name: 'Import students from file' }))
			.toBeInTheDocument();
		await expect.element(page.getByRole('button', { name: 'Add new student' })).toBeInTheDocument();
		await expect
			.element(page.getByPlaceholder('Search by name or student ID...'))
			.toBeInTheDocument();
		await expect
			.element(page.getByRole('combobox', { name: /filter by grade/i }))
			.toBeInTheDocument();
		await expect.element(page.getByRole('combobox', { name: /filter by class/i })).toHaveValue('');
		await expect
			.element(page.getByRole('combobox', { name: /filter by status/i }))
			.toBeInTheDocument();
	});

	it('shows empty state when no students exist', async () => {
		mockStudentsQueries({
			students: queryResult({ page: [], isDone: true, continueCursor: 'done' })
		});
		await render(StudentsPage);
		await expect
			.element(page.getByText('No students yet. Add one or import from Excel!'))
			.toBeInTheDocument();
	});

	it('shows filtered empty state when search or class filter matches no results', async () => {
		mockStudentsQueries({
			students: queryResult({ page: [], isDone: true, continueCursor: 'done' })
		});
		await render(StudentsPage);

		const searchInput = page.getByPlaceholder('Search by name or student ID...');
		await searchInput.fill('nonexistent');
		await expect.element(page.getByText('No students match your filters')).toBeInTheDocument();

		await searchInput.fill('');
		await selectOption(page.getByRole('combobox', { name: /filter by class/i }), 'IB');
		await expect.element(page.getByText('No students match your filters')).toBeInTheDocument();
	});

	it('renders error state when the students query fails', async () => {
		mockStudentsQueries({
			students: queryResult(null, { error: new Error('Failed to load') })
		});

		await render(StudentsPage);
		await expect.element(page.getByText(/Error loading students/)).toBeInTheDocument();
	});
});
