import { page } from 'vite-plus/test/browser';
import { describe, it, expect, vi, beforeEach } from 'vite-plus/test';
import { render } from 'vitest-browser-svelte';
import { createConvexQueryRouter, queryResult } from '../../../mocks/convex';

const mockEventsData = [
	{
		_id: 'evt1',
		title: 'Sports Day',
		startDate: Date.UTC(2024, 0, 1),
		endDate: Date.UTC(2024, 0, 15),
		housePoints: { Heracles: 10, Wukong: 5, Ixbalam: 8, Setna: 3 }
	}
];

const mockUseQuery = vi.fn();
const mockMutation = vi.fn().mockResolvedValue(undefined);

vi.mock('convex-svelte', () => ({
	useQuery: (...args: unknown[]) => mockUseQuery(...args),
	useConvexClient: vi.fn(() => ({
		mutation: mockMutation,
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

import EventsPage from '$src/routes/admin/house-events/+page.svelte';

function setEventsQuery(result: ReturnType<typeof queryResult>) {
	mockUseQuery.mockImplementation(createConvexQueryRouter({}, result));
}

describe('House Events Page', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockMutation.mockResolvedValue(undefined);
		setEventsQuery(queryResult(mockEventsData));
	});

	it('renders page controls, event card details, and 10× house points', async () => {
		await render(EventsPage);
		await expect.element(page.getByRole('heading', { name: 'House Events' })).toBeInTheDocument();
		await expect.element(page.getByRole('button', { name: 'New Event' })).toBeInTheDocument();
		await expect
			.element(page.getByRole('button', { name: 'Display House Scores' }))
			.toBeInTheDocument();
		await expect.element(page.getByText('Sports Day')).toBeInTheDocument();
		await expect.element(page.getByText(/jan 2024/i)).toBeInTheDocument();
		await expect.element(page.getByText('Heracles')).toBeInTheDocument();
		// Fixture stores Heracles: 10, Wukong: 5, Ixbalam: 8, Setna: 3 (1×); UI displays 10×.
		await expect.element(page.getByText('100', { exact: true })).toBeInTheDocument();
		await expect.element(page.getByText('50', { exact: true })).toBeInTheDocument();
		await expect.element(page.getByText('80', { exact: true })).toBeInTheDocument();
		await expect.element(page.getByText('30', { exact: true })).toBeInTheDocument();
		await expect.element(page.getByRole('button', { name: 'Edit' })).toBeInTheDocument();
		await expect.element(page.getByRole('button', { name: 'Delete' })).toBeInTheDocument();
	});

	it('opens create dialog with form fields and updates date input value', async () => {
		await render(EventsPage);
		await page.getByRole('button', { name: 'New Event' }).click();
		await expect.element(page.getByRole('dialog')).toBeInTheDocument();
		await expect.element(page.getByLabelText('Event Title')).toBeInTheDocument();
		await expect.element(page.getByLabelText('Start Date')).toBeInTheDocument();
		await expect.element(page.getByLabelText('End Date')).toBeInTheDocument();

		const startDate = page.getByTestId('house-events.event-dialog.start-date');
		await startDate.fill('2024-01-01');
		await expect.element(startDate).toHaveValue('2024-01-01');
	});

	it('opens delete confirmation dialog and calls delete mutation on confirm', async () => {
		await render(EventsPage);
		await page.getByRole('button', { name: 'Delete' }).click();
		const dialog = page.getByRole('dialog');
		await expect.element(dialog).toBeInTheDocument();
		await expect.element(page.getByRole('heading', { name: 'Delete Event' })).toBeInTheDocument();
		await dialog.getByRole('button', { name: 'Delete' }).click();
		await vi.waitFor(() =>
			expect(mockMutation).toHaveBeenCalledWith(expect.anything(), { id: 'evt1' })
		);
	});

	it('renders empty state when no events exist', async () => {
		setEventsQuery(queryResult([]));
		await render(EventsPage);
		await expect.element(page.getByText('No Events Yet')).toBeInTheDocument();
	});

	it('renders error state when the events query fails', async () => {
		setEventsQuery(queryResult(null, { error: new Error('Failed to load') }));
		await render(EventsPage);
		await expect.element(page.getByText('Failed to load events')).toBeInTheDocument();
	});
});
