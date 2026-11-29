import { page } from 'vite-plus/test/browser';
import { describe, it, expect, vi, beforeEach } from 'vite-plus/test';
import { render } from 'vitest-browser-svelte';

// Mock categories data
const mockCategories = [
	{
		_id: 'cat-001',
		name: 'Leadership',
		casAlignment: ['Service']
	},
	{
		_id: 'cat-002',
		name: 'Academic',
		casAlignment: ['Creativity']
	}
];

// Track mutation calls for verification
const mockMutation = vi.fn().mockResolvedValue(undefined);
const mockQuery = vi.fn().mockResolvedValue(5); // Default evaluation count

vi.mock('convex-svelte', () => ({
	useQuery: vi.fn(() => ({
		data: mockCategories,
		isLoading: false,
		error: null
	})),
	useConvexClient: vi.fn(() => ({
		mutation: mockMutation,
		query: mockQuery
	}))
}));

vi.mock('@mmailaender/convex-better-auth-svelte/svelte', () => ({
	useAuth: vi.fn(() => ({
		isLoading: false,
		isAuthenticated: true,
		data: { user: { name: 'Test Admin' } }
	}))
}));

import CategoriesPage from '$src/routes/admin/categories/+page.svelte';

describe('Categories Page - Dialogs', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockQuery.mockResolvedValue(5);
		mockMutation.mockResolvedValue(undefined);
	});

	it('opens delete confirmation dialog with evaluation warning and submits delete mutation', async () => {
		await render(CategoriesPage);
		await expect.element(page.getByText('Leadership')).toBeInTheDocument();
		await page.getByRole('button', { name: 'Delete' }).nth(0).click();

		await expect
			.element(page.getByRole('heading', { name: 'Delete Category' }))
			.toBeInTheDocument();
		await expect.element(page.getByText(/This category has evaluations/)).toBeInTheDocument();
		await expect.element(page.getByText(/5 evaluation/)).toBeInTheDocument();
		await expect.element(page.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();

		await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
		await vi.waitFor(() =>
			expect(mockMutation).toHaveBeenCalledWith(
				expect.anything(),
				expect.objectContaining({ id: 'cat-001' })
			)
		);
	});

	it('opens edit dialog pre-filled with category data', async () => {
		await render(CategoriesPage);
		await expect.element(page.getByText('Leadership')).toBeInTheDocument();
		await page.getByRole('button', { name: 'Edit' }).nth(0).click();

		await expect.element(page.getByRole('heading', { name: 'Edit Category' })).toBeInTheDocument();
		await expect
			.element(page.getByRole('textbox', { name: 'Category Name' }))
			.toHaveValue('Leadership');
	});

	it('opens and closes add category form', async () => {
		await render(CategoriesPage);
		await page.getByRole('button', { name: 'Add new category' }).click();

		await expect
			.element(page.getByRole('heading', { name: 'Add New Category' }))
			.toBeInTheDocument();
		await expect.element(page.getByRole('textbox', { name: 'Category Name' })).toBeInTheDocument();

		await page.getByRole('button', { name: 'Cancel' }).click();
		await expect
			.element(page.getByRole('heading', { name: 'Add New Category' }))
			.not.toBeInTheDocument();
	});
});

describe('Categories Page - Rename Toast', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockQuery.mockResolvedValue(5);
		mockMutation.mockResolvedValue(undefined);
	});

	it('shows toast with affected evaluation count when renaming category with evaluations', async () => {
		await render(CategoriesPage);
		await expect.element(page.getByText('Leadership')).toBeInTheDocument();

		await page.getByRole('button', { name: 'Edit' }).nth(0).click();
		await page.getByRole('textbox', { name: 'Category Name' }).fill('Updated Leadership');
		await page.getByRole('button', { name: 'Update' }).click();

		await expect.element(page.getByRole('alert')).toBeInTheDocument();
		await expect
			.element(page.getByText(/5 evaluation.*now display the new name/))
			.toBeInTheDocument();
	});

	it('does not show toast when category has no evaluations', async () => {
		mockQuery.mockResolvedValue(0);

		await render(CategoriesPage);
		await expect.element(page.getByText('Leadership')).toBeInTheDocument();

		await page.getByRole('button', { name: 'Edit' }).nth(0).click();
		await page.getByRole('textbox', { name: 'Category Name' }).fill('Updated Leadership');
		await page.getByRole('button', { name: 'Update' }).click();

		await expect.element(page.getByRole('alert')).not.toBeInTheDocument();
	});
});
