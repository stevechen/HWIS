import { page } from 'vite-plus/test/browser';
import { describe, it, expect, vi, beforeEach } from 'vite-plus/test';
import { render } from 'vitest-browser-svelte';
import { createConvexQueryRouter, queryResult } from '../../../mocks/convex';

const mockUseQuery = vi.fn();
const mockMutation = vi.fn().mockResolvedValue(undefined);
const mockQuery = vi.fn().mockResolvedValue({});

vi.mock('convex-svelte', () => ({
	setupConvex: vi.fn(),
	useQuery: (...args: unknown[]) => mockUseQuery(...args),
	useConvexClient: vi.fn(() => ({
		mutation: mockMutation,
		query: mockQuery
	}))
}));

vi.mock('@mmailaender/convex-better-auth-svelte/svelte', () => ({
	createSvelteAuthClient: vi.fn(),
	useAuth: vi.fn(() => ({
		isLoading: false,
		isAuthenticated: true,
		data: { user: { name: 'Test User' } }
	}))
}));

vi.mock('$app/navigation', () => ({
	goto: vi.fn()
}));

import HousesPage from '$src/routes/admin/houses/+page.svelte';

function setupConvexMocks(
	options: {
		data?: unknown;
		isLoading?: boolean;
		error?: Error | null;
		customMutation?: (...args: unknown[]) => unknown;
	} = {}
) {
	mockUseQuery.mockImplementation(
		createConvexQueryRouter(
			{},
			queryResult(options.data ?? [], {
				isLoading: options.isLoading ?? false,
				error: options.error ?? null
			})
		)
	);
	if (options.customMutation) {
		mockMutation.mockImplementation(options.customMutation);
	}
	return { useQuery: mockUseQuery, mutation: mockMutation, query: mockQuery };
}

describe('Houses Page', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockMutation.mockReset();
		mockMutation.mockResolvedValue(undefined);
		setupConvexMocks();
	});

	describe('Structure', () => {
		it('renders four house regions', async () => {
			await render(HousesPage);

			await expect
				.element(page.getByRole('region', { name: 'Heracles House' }))
				.toBeInTheDocument();
			await expect.element(page.getByRole('region', { name: 'Wukong House' })).toBeInTheDocument();
			await expect.element(page.getByRole('region', { name: 'Ixbalam House' })).toBeInTheDocument();
			await expect.element(page.getByRole('region', { name: 'Setna House' })).toBeInTheDocument();
		});

		it('renders house names in headers', async () => {
			await render(HousesPage);

			await expect.element(page.getByText('Heracles')).toBeInTheDocument();
			await expect.element(page.getByText('Wukong')).toBeInTheDocument();
			await expect.element(page.getByText('Ixbalam')).toBeInTheDocument();
			await expect.element(page.getByText('Setna')).toBeInTheDocument();
		});

		it('renders unassigned students section', async () => {
			await render(HousesPage);

			await expect
				.element(page.getByRole('region', { name: 'Unassigned Students' }))
				.toBeInTheDocument();
		});
	});

	describe('Accordion', () => {
		it('collapses and expands student list when house header is clicked', async () => {
			setupConvexMocks({
				data: {
					houses: {
						Heracles: [
							{
								_id: 's1',
								englishName: 'Alice',
								chineseName: '',
								studentId: 'S001',
								status: 'Enrolled',
								house: 'Heracles',
								classDisplay: '7-1'
							}
						],
						Wukong: [],
						Ixbalam: [],
						Setna: []
					},
					orphaned: []
				}
			});

			await render(HousesPage);

			const student = page.getByText('Alice');
			await expect.element(student).toBeInTheDocument();

			const region = page.getByRole('region', { name: 'Heracles House' });
			await region.getByRole('button').first().click();
			await expect.element(student).not.toBeInTheDocument();

			await region.getByRole('button').first().click();
			await expect.element(student).toBeInTheDocument();
		});

		it('collapses and expands orphaned section when unassigned header is clicked', async () => {
			setupConvexMocks({
				data: {
					houses: { Heracles: [], Wukong: [], Ixbalam: [], Setna: [] },
					orphaned: [
						{
							_id: 's2',
							englishName: 'Bob',
							chineseName: '',
							studentId: 'S002',
							status: 'Enrolled',
							classDisplay: '7-1'
						}
					]
				}
			});

			await render(HousesPage);

			const student = page.getByText('Bob');
			await expect.element(student).toBeInTheDocument();

			const region = page.getByRole('region', { name: 'Unassigned Students' });
			await region.getByRole('button').first().click();
			await expect.element(student).not.toBeInTheDocument();

			await region.getByRole('button').first().click();
			await expect.element(student).toBeInTheDocument();
		});
	});

	describe('Move Dialog', () => {
		it('opens dialog when student is clicked and closes on Cancel', async () => {
			setupConvexMocks({
				data: {
					houses: {
						Heracles: [
							{
								_id: 's1',
								englishName: 'Alice',
								chineseName: '',
								studentId: 'S001',
								status: 'Enrolled',
								house: 'Heracles',
								classDisplay: '7-1'
							}
						],
						Wukong: [],
						Ixbalam: [],
						Setna: []
					},
					orphaned: []
				}
			});

			await render(HousesPage);

			await page.getByRole('button', { name: 'Move Alice to another house' }).click();

			await expect.element(page.getByText('Move Alice')).toBeInTheDocument();
			await expect.element(page.getByText('Currently in Heracles')).toBeInTheDocument();

			await page.getByRole('button', { name: 'Cancel' }).click();
			await expect.element(page.getByText('Move Alice')).not.toBeInTheDocument();
		});

		it('opens dialog for unassigned students', async () => {
			setupConvexMocks({
				data: {
					houses: { Heracles: [], Wukong: [], Ixbalam: [], Setna: [] },
					orphaned: [
						{
							_id: 's2',
							englishName: 'Bob',
							chineseName: '',
							studentId: 'S002',
							status: 'Enrolled',
							classDisplay: '7-1'
						}
					]
				}
			});

			await render(HousesPage);

			await page.getByRole('button', { name: /Move Bob/ }).click();

			await expect.element(page.getByText('Move Bob')).toBeInTheDocument();
			await expect.element(page.getByText('Currently in Unassigned')).toBeInTheDocument();

			await page.getByRole('button', { name: 'Cancel' }).click();
			await expect.element(page.getByText('Move Bob')).not.toBeInTheDocument();
		});
	});

	describe('Multi-Select', () => {
		it('renders Select button', async () => {
			await render(HousesPage);

			await expect.element(page.getByRole('button', { name: 'Select' })).toBeInTheDocument();
		});

		it('enters selection mode when Select is clicked', async () => {
			await render(HousesPage);

			await page.getByRole('button', { name: 'Select' }).click();
			await expect.element(page.getByText('Cancel')).toBeInTheDocument();
		});

		it('selects and deselects a student in selection mode', async () => {
			setupConvexMocks({
				data: {
					houses: {
						Heracles: [
							{
								_id: 's1',
								englishName: 'Alice',
								chineseName: '',
								studentId: 'S001',
								status: 'Enrolled',
								house: 'Heracles',
								classDisplay: '7-1'
							}
						],
						Wukong: [],
						Ixbalam: [],
						Setna: []
					},
					orphaned: []
				}
			});

			await render(HousesPage);

			await page.getByRole('button', { name: 'Select' }).click();
			await page.getByRole('button', { name: /Select Alice/ }).click();

			// Bulk action bar should appear
			await expect.element(page.getByRole('toolbar')).toBeInTheDocument();
			await expect
				.element(page.getByRole('toolbar').getByText('Move 1 student to:'))
				.toBeInTheDocument();

			// Click again to deselect
			await page.getByRole('button', { name: /Select Alice/ }).click();
			await expect.element(page.getByRole('toolbar')).not.toBeInTheDocument();
		});

		it('does not show move dialog when clicking student in multi-select mode', async () => {
			setupConvexMocks({
				data: {
					houses: {
						Heracles: [
							{
								_id: 's1',
								englishName: 'Alice',
								chineseName: '',
								studentId: 'S001',
								status: 'Enrolled',
								house: 'Heracles',
								classDisplay: '7-1'
							},
							{
								_id: 's2',
								englishName: 'Bob',
								chineseName: '',
								studentId: 'S002',
								status: 'Enrolled',
								house: 'Heracles',
								classDisplay: '7-1'
							}
						],
						Wukong: [],
						Ixbalam: [],
						Setna: []
					},
					orphaned: []
				}
			});

			await render(HousesPage);

			const selectButton = page.getByRole('button', { name: 'Select' });
			await expect.element(selectButton).toBeVisible();
			await selectButton.click();

			const aliceButton = page.getByRole('button', { name: /Select Alice/ });
			await expect.element(aliceButton).toBeVisible();
			await aliceButton.click();

			// In multi-select mode with students selected, clicking another student should not open dialog
			const bobButton = page.getByRole('button', { name: /Select Bob/ });
			await expect.element(bobButton).toBeVisible();
			await bobButton.click();

			// No dialog should be visible - check for dialog-specific elements
			await expect.element(page.getByText('Currently in')).not.toBeInTheDocument();
			await expect.element(page.getByText(/Move Alice|Move Bob/)).not.toBeInTheDocument();

			const dialogElements = page.getByRole('dialog');
			await expect.element(dialogElements).not.toBeInTheDocument();
		});

		it('renders house action buttons in BulkActionBar when students are selected', async () => {
			setupConvexMocks({
				data: {
					houses: {
						Heracles: [
							{
								_id: 's1',
								englishName: 'Alice',
								chineseName: '',
								studentId: 'S001',
								status: 'Enrolled',
								house: 'Heracles',
								classDisplay: '7-1'
							}
						],
						Wukong: [],
						Ixbalam: [],
						Setna: []
					},
					orphaned: []
				}
			});

			await render(HousesPage);

			await page.getByRole('button', { name: 'Select' }).click();
			await page.getByRole('button', { name: /Select Alice/ }).click();

			// Bulk action bar should appear
			await expect.element(page.getByRole('toolbar')).toBeInTheDocument();

			// Source house (Heracles) should NOT appear as a target in BulkActionBar
			const toolbar = page.getByRole('toolbar');
			await expect
				.element(toolbar.getByRole('button', { name: 'Heracles', exact: true }))
				.not.toBeInTheDocument();

			// Other houses should appear as targets in BulkActionBar
			await expect
				.element(toolbar.getByRole('button', { name: 'Wukong', exact: true }))
				.toBeInTheDocument();
			await expect
				.element(toolbar.getByRole('button', { name: 'Ixbalam', exact: true }))
				.toBeInTheDocument();
			await expect
				.element(toolbar.getByRole('button', { name: 'Setna', exact: true }))
				.toBeInTheDocument();
			await expect
				.element(toolbar.getByRole('button', { name: 'Unassigned', exact: true }))
				.toBeInTheDocument();
		});

		it('shows all house buttons when students from multiple houses are selected', async () => {
			setupConvexMocks({
				data: {
					houses: {
						Heracles: [
							{
								_id: 's1',
								englishName: 'Alice',
								chineseName: '',
								studentId: 'S001',
								status: 'Enrolled',
								house: 'Heracles',
								classDisplay: '7-1'
							}
						],
						Wukong: [
							{
								_id: 's2',
								englishName: 'Bob',
								chineseName: '',
								studentId: 'S002',
								status: 'Enrolled',
								house: 'Wukong',
								classDisplay: '7-1'
							}
						],
						Ixbalam: [],
						Setna: []
					},
					orphaned: []
				}
			});

			await render(HousesPage);

			await page.getByRole('button', { name: 'Select' }).click();
			await page.getByRole('button', { name: /Select Alice/ }).click();
			await page.getByRole('button', { name: /Select Bob/ }).click();

			// All 4 house buttons should appear (no filtering since sources differ)
			const toolbar = page.getByRole('toolbar');
			await expect
				.element(toolbar.getByRole('button', { name: 'Heracles', exact: true }))
				.toBeInTheDocument();
			await expect
				.element(toolbar.getByRole('button', { name: 'Wukong', exact: true }))
				.toBeInTheDocument();
			await expect
				.element(toolbar.getByRole('button', { name: 'Ixbalam', exact: true }))
				.toBeInTheDocument();
			await expect
				.element(toolbar.getByRole('button', { name: 'Setna', exact: true }))
				.toBeInTheDocument();
			await expect
				.element(toolbar.getByRole('button', { name: 'Unassigned', exact: true }))
				.toBeInTheDocument();
		});

		it('does not show Unassigned button when all selected students are orphaned', async () => {
			setupConvexMocks({
				data: {
					houses: { Heracles: [], Wukong: [], Ixbalam: [], Setna: [] },
					orphaned: [
						{
							_id: 's1',
							englishName: 'Alice',
							chineseName: '',
							studentId: 'S001',
							status: 'Enrolled',
							classDisplay: '7-1'
						}
					]
				}
			});

			await render(HousesPage);

			await page.getByRole('button', { name: 'Select' }).click();
			await page.getByRole('button', { name: /Select Alice/ }).click();

			// All 4 house buttons should appear (orphaned has no source house to filter)
			const toolbar = page.getByRole('toolbar');
			await expect
				.element(toolbar.getByRole('button', { name: 'Heracles', exact: true }))
				.toBeInTheDocument();
			await expect
				.element(toolbar.getByRole('button', { name: 'Wukong', exact: true }))
				.toBeInTheDocument();
			await expect
				.element(toolbar.getByRole('button', { name: 'Ixbalam', exact: true }))
				.toBeInTheDocument();
			await expect
				.element(toolbar.getByRole('button', { name: 'Setna', exact: true }))
				.toBeInTheDocument();

			// Unassigned should NOT appear since students are already orphaned
			await expect
				.element(toolbar.getByRole('button', { name: 'Unassigned', exact: true }))
				.not.toBeInTheDocument();
		});
	});

	describe('Loading State', () => {
		it('renders loading message when data is loading', async () => {
			setupConvexMocks({ data: null, isLoading: true });

			await render(HousesPage);

			await expect.element(page.getByText('Loading houses...')).toBeInTheDocument();
		});
	});

	describe('Error State', () => {
		it('renders error message when query fails', async () => {
			setupConvexMocks({ data: null, error: new Error('Failed to load') });

			await render(HousesPage);

			await expect.element(page.getByText('Error loading houses')).toBeInTheDocument();
		});
	});
});
