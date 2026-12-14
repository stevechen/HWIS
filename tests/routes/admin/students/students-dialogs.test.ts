import { page } from 'vite-plus/test/browser';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vite-plus/test';
import { render } from 'vitest-browser-svelte';
import { createConvexQueryRouter, queryResult } from '../../../mocks/convex';

const mockStudent = {
	_id: 'student-001',
	studentId: 'S12345',
	englishName: 'John Doe',
	chineseName: '張三',
	grade: 10,
	classInfo: { grade: 10, class: '1' },
	status: 'Enrolled' as const,
	note: ''
};

const mockUseQuery = vi.fn();
const mockMutation = vi.fn().mockResolvedValue(undefined);
const mockClientQuery = vi.fn().mockResolvedValue({ hasEvaluations: false, count: 0 });

vi.mock('convex-svelte', () => ({
	useQuery: (...args: unknown[]) => mockUseQuery(...args),
	useConvexClient: vi.fn(() => ({
		mutation: mockMutation,
		query: mockClientQuery
	}))
}));

vi.mock('@mmailaender/convex-better-auth-svelte/svelte', () => ({
	useAuth: vi.fn(() => ({
		isLoading: false,
		isAuthenticated: true,
		data: { user: { name: 'Test Admin' } }
	}))
}));

import StudentsPage from '$src/routes/admin/students/+page.svelte';

describe('Students Page - Edit and Delete Dialogs', () => {
	let defaultViewport = { width: 0, height: 0 };

	beforeEach(async () => {
		vi.clearAllMocks();
		mockMutation.mockResolvedValue(undefined);
		mockClientQuery.mockResolvedValue({ hasEvaluations: false, count: 0 });
		mockUseQuery.mockImplementation(
			createConvexQueryRouter(
				{
					'classes:list': queryResult([{ _id: 'c1', grade: 10, class: '1' }]),
					'students:list': queryResult([mockStudent]),
					'students:listPaginated': queryResult({
						page: [mockStudent],
						isDone: true,
						continueCursor: 'done'
					})
				},
				queryResult([])
			)
		);
		defaultViewport = { width: window.innerWidth, height: window.innerHeight };
		await page.viewport(1280, 720);
	});

	afterEach(async () => {
		if (defaultViewport.width > 0 && defaultViewport.height > 0) {
			await page.viewport(defaultViewport.width, defaultViewport.height);
		}
	});

	it('opens edit dialog pre-filled with student data and submits update mutation', async () => {
		await render(StudentsPage);
		await expect.element(page.getByText('John Doe')).toBeInTheDocument();
		await page.getByRole('button', { name: 'Edit S12345' }).click();

		await expect.element(page.getByRole('heading', { name: 'Edit Student' })).toBeInTheDocument();
		await expect
			.element(page.getByRole('textbox', { name: 'Student ID' }))
			.toHaveValue(mockStudent.studentId);
		const englishNameInput = page.getByRole('textbox', { name: 'English Name' });
		await expect.element(englishNameInput).toHaveValue(mockStudent.englishName);
		await expect
			.element(page.getByRole('textbox', { name: 'Chinese Name' }))
			.toHaveValue(mockStudent.chineseName);

		await englishNameInput.fill('John Updated');
		await page.getByRole('button', { name: 'Update student' }).click();

		await vi.waitFor(() =>
			expect(mockMutation).toHaveBeenCalledWith(
				expect.anything(),
				expect.objectContaining({
					id: 'student-001',
					englishName: 'John Updated'
				})
			)
		);
	});

	it('opens delete confirmation dialog and calls delete mutation on confirm', async () => {
		await render(StudentsPage);
		await expect.element(page.getByText('John Doe')).toBeInTheDocument();
		await page.getByRole('button', { name: 'Delete S12345' }).click();

		await expect.element(page.getByRole('heading', { name: 'Delete Student' })).toBeInTheDocument();
		await page.getByRole('button', { name: 'Delete', exact: true }).click();

		await vi.waitFor(() =>
			expect(mockMutation).toHaveBeenCalledWith(
				expect.anything(),
				expect.objectContaining({ id: 'student-001' })
			)
		);
	});
});
