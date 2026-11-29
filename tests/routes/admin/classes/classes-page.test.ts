import { page } from 'vite-plus/test/browser';
import { describe, it, expect, vi, beforeEach } from 'vite-plus/test';
import { render } from 'vitest-browser-svelte';
import { createConvexQueryRouter, queryResult } from '../../../mocks/convex';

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

import ClassesPage from '$src/routes/admin/classes/+page.svelte';

const mockClassWithStudents = [
	{
		_id: 'c1',
		_creationTime: 0,
		grade: 7,
		class: '1',
		homeroomTeacherId: undefined,
		homeroomTeacherName: null,
		studentCount: 1,
		students: [{ _id: 's1', name: 'Alice', studentId: 'S001', status: 'Enrolled' }]
	},
	{
		_id: 'c2',
		_creationTime: 0,
		grade: 7,
		class: '2',
		homeroomTeacherId: undefined,
		homeroomTeacherName: null,
		studentCount: 0,
		students: []
	}
];

function setClassesQuery(result: ReturnType<typeof queryResult>) {
	mockUseQuery.mockImplementation(createConvexQueryRouter({}, result));
}

describe('Classes Page', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		setClassesQuery(queryResult([]));
	});

	describe('Grade Filtering', () => {
		it('shows only grade 7 by default and toggles grades via checkboxes', async () => {
			await render(ClassesPage);

			await expect.element(page.getByRole('checkbox', { name: '7' })).toBeChecked();
			await expect.element(page.getByText('G7')).toBeInTheDocument();

			for (const grade of [8, 9, 10, 11, 12]) {
				await expect.element(page.getByRole('checkbox', { name: String(grade) })).not.toBeChecked();
				await expect.element(page.getByText(`G${grade}`)).not.toBeInTheDocument();
			}

			await page.getByRole('checkbox', { name: '7' }).click();
			await expect.element(page.getByText('G7')).not.toBeInTheDocument();

			await page.getByRole('checkbox', { name: '11' }).click();
			await expect.element(page.getByAltText('IB')).toBeInTheDocument();
		});
	});

	describe('Error State', () => {
		it('renders error message when classes query fails', async () => {
			setClassesQuery(queryResult(null, { error: new Error('Failed to load') }));

			await render(ClassesPage);
			await expect.element(page.getByText('Error loading classes')).toBeInTheDocument();
		});
	});

	describe('Accordion', () => {
		it('collapses and expands student list when class header is clicked', async () => {
			setClassesQuery(queryResult(mockClassWithStudents));

			await render(ClassesPage);

			const student = page.getByText('Alice');
			await expect.element(student).toBeInTheDocument();

			const region = page.getByRole('region', { name: 'Class 7-1' });
			await region.getByRole('button').first().click();
			await expect.element(student).not.toBeInTheDocument();

			await region.getByRole('button').first().click();
			await expect.element(student).toBeInTheDocument();
		});
	});

	describe('Move Dialog', () => {
		it('does not open dialog when student is clicked outside select mode', async () => {
			setClassesQuery(queryResult(mockClassWithStudents));

			await render(ClassesPage);

			await page.getByRole('button', { name: /Move Alice/ }).click();

			await expect.element(page.getByText('Move Alice')).not.toBeInTheDocument();
			await expect.element(page.getByText(/Currently in/)).not.toBeInTheDocument();
		});
	});
});
