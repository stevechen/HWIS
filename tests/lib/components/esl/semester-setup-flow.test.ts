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

	it('refreshes a previously completed but empty holiday import before exams', async () => {
		actionMock.mockReset().mockResolvedValue({
			years: [{ rocYear: '115', fileName: '115.csv', status: 'ok', days: 4, holidays: 2 }],
			days: [{ date: '2026-09-28', name: "Teacher's Day", needsReview: false }],
			skippedTaken: 0,
			outOfRange: 0,
			plainWeekends: 0,
			weekendHolidays: 0
		});
		const state = createInitialWizardState('2026-08-01');
		state.setupDatesConfirmed = true;
		state.step1.eslRoomLimit = 'E';
		state.step2.holidaysImported = true;
		state.step2.offDays = [];
		await render(SemesterSetupFlow, {
			state,
			update: (mutate: (draft: typeof state) => void) => mutate(state)
		});

		await vi.waitFor(() =>
			expect(state.step2.offDays).toEqual([{ date: '2026-09-28', name: "Teacher's Day" }])
		);
		expect(actionMock).toHaveBeenCalledOnce();
	});

	it('shows only the block-divided calendar after exams and lists Final once', async () => {
		const state = createInitialWizardState('2026-08-01');
		state.setupDatesConfirmed = true;
		state.step1.eslRoomLimit = 'E';
		state.step2.holidaysImported = true;
		state.step2.offDays = [{ date: '2026-10-09', name: 'National Day' }];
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
		await expect.element(eventList).toMatchTextContent('National Day');
		await expect
			.element(page.getByTestId('wizard.step-5-calendar.date-2026-10-09'))
			.toMatchTextContent('National Day');
		await expect.element(eventList).not.toMatchTextContent('End of school');
		await expect
			.element(page.getByTestId('wizard.event-date-setup-toggle'))
			.not.toBeInTheDocument();
	});

	it('lays out semester choice, start/end dates, then classroom setup', async () => {
		const state = createInitialWizardState('2026-08-01');
		await render(SemesterSetupFlow, {
			state,
			update: (mutate: (draft: typeof state) => void) => mutate(state)
		});

		const dialog = page.getByTestId('wizard.semester-dates-dialog');
		await expect
			.element(dialog.getByRole('heading', { name: 'S1 / S2 decision' }))
			.toBeInTheDocument();
		await expect.element(dialog.getByTestId('wizard.step-1-term-S1')).toBeInTheDocument();
		await expect.element(dialog.getByTestId('wizard.step-1-picker')).toBeInTheDocument();
		await expect
			.element(dialog.getByTestId('wizard.step-1-picker.row-1.label'))
			.not.toBeInTheDocument();
		expect(dialog.getByTestId('wizard.step-1-picker.row-1').element().className).toContain(
			'flex-nowrap'
		);
		await expect.element(dialog.getByTestId('wizard.step-2-end-picker')).toBeInTheDocument();
		await expect
			.element(dialog.getByRole('heading', { name: 'Classroom setup' }))
			.toBeInTheDocument();

		const content = dialog.element().textContent ?? '';
		expect(content.indexOf('S1 / S2 decision')).toBeLessThan(
			content.indexOf('Pick semester start date')
		);
		expect(content.indexOf('Pick semester end date')).toBeLessThan(
			content.indexOf('Classroom setup')
		);
	});

	it('clears staged G8 Field Trip when switching from S2 to S1 and enables it when switching to S2', async () => {
		const state = createInitialWizardState('2026-03-10'); // S2
		state.step4.pairs.g8FieldTrip = ['2026-04-14', '2026-04-15'];
		state.step5.eventEdits = [{ eventKey: 'step4:pairs:g8FieldTrip', date: '2026-04-21' }];
		const rendered = await render(SemesterSetupFlow, {
			state,
			update
		});
		function update(mutate: (draft: typeof state) => void) {
			mutate(state);
			void rendered.rerender({ state: { ...state }, update });
		}

		const dialog = page.getByTestId('wizard.semester-dates-dialog');
		await dialog.getByTestId('wizard.step-1-term-S1').click();
		expect(state.step1.term).toBe('S1');
		expect(state.step4.g8FieldTripOn).toBe(false);
		expect(state.step4.pairs.g8FieldTrip).toBeNull();
		expect(state.step5.eventEdits).toEqual([]);

		await dialog.getByTestId('wizard.step-1-term-S2').click();
		expect(state.step1.term).toBe('S2');
		expect(state.step4.g8FieldTripOn).toBe(true);
		expect(state.step4.pairs.g8FieldTrip).toBeNull();
	});
});
