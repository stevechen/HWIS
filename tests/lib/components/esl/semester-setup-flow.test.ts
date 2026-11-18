import { page } from 'vite-plus/test/browser';
import { describe, expect, it, vi } from 'vite-plus/test';
import { render } from 'vitest-browser-svelte';
import SemesterSetupFlow from '$lib/components/esl/wizard/SemesterSetupFlow.svelte';
import { createInitialWizardState } from '$lib/components/esl/wizard/wizard-state';

const mutationMock = vi.fn();
const actionMock = vi.fn();

vi.mock('convex-svelte', () => ({
	useQuery: vi.fn(() => ({ data: [], isLoading: false, error: null })),
	useConvexClient: vi.fn(() => ({
		mutation: mutationMock,
		query: vi.fn().mockResolvedValue({}),
		action: actionMock
	}))
}));

describe('semester setup flow', () => {
	it('starts with the combined date dialog and no semester calendar', async () => {
		const state = createInitialWizardState('2026-08-01');
		await render(SemesterSetupFlow, {
			state,
			update: (mutate: (draft: typeof state) => void) => mutate(state)
		});

		await expect
			.element(page.getByRole('heading', { name: 'Set semester dates' }))
			.toBeInTheDocument();
		await expect.element(page.getByTestId('wizard.semester-dates-save')).toBeInTheDocument();
		await expect.element(page.getByTestId('wizard.step-5-calendar')).not.toBeInTheDocument();
	});

	it('shows only the block-divided calendar after exams and lists Final once', async () => {
		const state = createInitialWizardState('2026-08-01');
		state.setupDatesConfirmed = true;
		state.step1.eslRoomLimit = 'E';
		state.step2.holidaysImported = true;
		state.step3.exams = [
			{ label: 'Exam 1', dates: ['2026-10-05', '2026-10-06'] },
			{ label: 'Exam 2', dates: ['2026-11-02', '2026-11-03'] },
			{ label: 'Final', dates: ['2027-01-18', '2027-01-19', '2027-01-20'] }
		];
		await render(SemesterSetupFlow, {
			state,
			update: (mutate: (draft: typeof state) => void) => mutate(state)
		});

		await expect.element(page.getByTestId('wizard.step-5-calendar')).toBeInTheDocument();
		await expect.element(page.getByTestId('wizard.step-3-calendar')).not.toBeInTheDocument();
		const eventList = page.getByTestId('wizard.step-5-event-list');
		await expect
			.element(eventList.getByRole('button', { name: 'Set or move dates for Final' }))
			.toBeInTheDocument();
		await expect.element(eventList).not.toMatchTextContent('End of school');
		await expect
			.element(page.getByTestId('wizard.event-date-setup-toggle'))
			.not.toBeInTheDocument();
	});
});
