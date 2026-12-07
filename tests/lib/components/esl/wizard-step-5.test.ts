import { page } from 'vite-plus/test/browser';
import { describe, it, expect, vi, beforeEach } from 'vite-plus/test';
import { render } from 'vitest-browser-svelte';
import type { WizardState } from '$lib/components/esl/wizard/wizard-state';
import { buildPreviewSections } from '$lib/components/esl/wizard/wizard-blocks';
import { buildPreviewRows } from '$lib/components/esl/wizard/wizard-save';

const actionMock = vi.fn();
const gotoMock = vi.fn();

vi.mock('$app/navigation', () => ({
	goto: (...args: unknown[]) => gotoMock(...args)
}));

vi.mock('convex-svelte', () => ({
	useConvexClient: vi.fn(() => ({
		mutation: actionMock
	}))
}));

import Step5Panel from '$lib/components/esl/wizard/Step5Panel.svelte';

const mockState: WizardState = {
	currentStep: 5 as const,
	semesterId: null,
	step1: {
		term: 'S1' as const,
		schoolYear: '2026-2027',
		startDate: '2026-08-31',
		eslRoomLimit: 'E' as const,
		eslCustomRooms: []
	},
	step2: {
		endDate: '2027-01-20',
		offDays: [
			{ date: '2026-10-09', name: 'National Day' },
			{ date: '2026-10-10', name: 'Double Ten Day' }
		],
		holidaysImported: true
	},
	step3: {
		exams: [
			{ label: 'Exam 1' as const, dates: ['2026-10-05', '2026-10-06'] },
			{ label: 'Exam 2' as const, dates: ['2026-11-02', '2026-11-03'] },
			{
				label: 'Final' as const,
				dates: ['2027-01-18', '2027-01-19', '2027-01-20']
			}
		]
	},
	step4: {
		singles: {
			anniv: null,
			makeup: null,
			sports: '2026-10-07',
			grad: null,
			bbq: null
		},
		pairs: { mock1: ['2026-10-12', '2026-10-13'], mock2: null, mock3: null, g8FieldTrip: null },
		ranges: {
			q1: ['2026-10-19', '2026-10-20', '2026-10-21'],
			q2: null,
			q3: null,
			q4: null,
			q5: null,
			q6: null,
			pd1: null,
			pd2: null,
			pd3: null,
			rd1: null,
			rd2: null,
			rd3: null,
			pcheck: null,
			wcheck: null
		},
		sportsOn: true,
		extras: []
	},
	step5: {
		customEvents: [],
		eventEdits: []
	}
};

const mockUpdate = vi.fn((mutate) => mutate(mockState));
const initialMockState = structuredClone(mockState);

describe('Step 5 Panel', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		Object.assign(mockState, structuredClone(initialMockState));
	});

	it('renders the panel wrapper with correct test id', async () => {
		await render(Step5Panel, { state: mockState, update: mockUpdate });
		await expect.element(page.getByTestId('wizard.step-5-panel')).toBeInTheDocument();
	});

	it('shows calendar preview and event list side by side', async () => {
		await render(Step5Panel, { state: mockState, update: mockUpdate });

		// Calendar preview should be present
		await expect.element(page.getByTestId('wizard.step-5-calendar')).toBeInTheDocument();

		// Event list should be present
		await expect.element(page.getByTestId('wizard.step-5-event-list')).toBeInTheDocument();
	});

	it('shows events from all previous steps in the list', async () => {
		await render(Step5Panel, { state: mockState, update: mockUpdate });

		// Start of school event (short date, weekday dropped: "8/31")
		await expect.element(page.getByText('Start of school')).toBeInTheDocument();
		await expect.element(page.getByTestId('wizard.step-5-event-list')).toMatchTextContent('8/31');

		// Off days and exams, scoped to the event list (the calendar
		// shows the same names on its day chips). Notes are no longer
		// printed on the row — only the title and its date.
		const list = page.getByTestId('wizard.step-5-event-list');
		await expect.element(list).toMatchTextContent('10/9');
		await expect.element(list).toMatchTextContent('10/10');
		await expect.element(list).toMatchTextContent('Exam 1');
		await expect.element(list).toMatchTextContent('Exam 2');
		await expect.element(list).toMatchTextContent('Final');
	});

	it('orders the list by block and date and drops weekday text', async () => {
		await render(Step5Panel, { state: mockState, update: mockUpdate });

		const list = page.getByTestId('wizard.step-5-event-list');
		const text = list.element().textContent ?? '';
		const order = ['Block 1', 'Exam 1', 'Block 2', 'Exam 2', 'Block 3', 'Final'];
		const positions = order.map((label) => text.indexOf(label));
		expect(positions.every((position) => position >= 0)).toBe(true);
		expect([...positions].sort((a, b) => a - b)).toEqual(positions);

		// Weekday text is gone from the list (the calendar keeps its headers).
		expect(text).not.toMatch(/\b(Mon|Tue|Wed|Thu|Fri)\b/);
	});

	it('labels an incomplete semester save as a draft', async () => {
		await render(Step5Panel, { state: mockState, update: mockUpdate });

		await expect
			.element(page.getByRole('button', { name: 'Save semester draft' }))
			.toBeInTheDocument();
		await expect.element(page.getByTestId('wizard.step-5-cancel')).toBeInTheDocument();
	});

	it('shows Add Custom Event button', async () => {
		await render(Step5Panel, { state: mockState, update: mockUpdate });

		await expect
			.element(page.getByRole('button', { name: 'Add custom event' }))
			.toBeInTheDocument();
	});

	it('opens custom event modal when Add Custom Event is clicked', async () => {
		await render(Step5Panel, { state: mockState, update: mockUpdate });

		await page.getByRole('button', { name: 'Add custom event' }).click();

		await expect.element(page.getByTestId('wizard.step-5-custom-modal')).toBeInTheDocument();
		await expect.element(page.getByText('Meeting-specific')).toBeInTheDocument();
		await expect.element(page.getByRole('button', { name: 'Banner' })).toBeInTheDocument();
	});

	it('shows the event details popover from the Details action', async () => {
		await render(Step5Panel, { state: mockState, update: mockUpdate });

		await page.getByRole('button', { name: 'Edit details for Exam 1' }).click();

		// Popover should appear
		await expect.element(page.getByTestId('wizard.step-5-edit-popover')).toBeInTheDocument();
	});

	it('sets an exam range by selecting its row and clicking the shared calendar', async () => {
		await render(Step5Panel, { state: mockState, update: mockUpdate });

		await page.getByRole('button', { name: 'Set or move dates for Exam 1' }).click();
		await expect.element(page.getByRole('status')).toMatchTextContent('Choose a date');
		await page.getByTestId('wizard.step-5-calendar.date-2026-09-02').click();

		expect(mockState.step3.exams.find((exam) => exam.label === 'Exam 1')?.dates).toEqual([
			'2026-09-02',
			'2026-09-03'
		]);
		await expect.element(page.getByRole('status')).toMatchTextContent('dates set to 9/2');
		await expect.element(page.getByTestId('wizard.step-5-edit-popover')).not.toBeInTheDocument();
	});

	it('sets an odd quiz window from its placeholder row using three CLIL class days', async () => {
		await render(Step5Panel, { state: mockState, update: mockUpdate });

		// Quiz 3 closes Block 2 (10/7 – 11/1), so click a week inside it.
		await page.getByRole('button', { name: 'Quiz 3', exact: true }).click();
		await page.getByTestId('wizard.step-5-calendar.date-2026-10-14').click();

		expect(mockState.step4.ranges.q3).toEqual(['2026-10-12', '2026-10-14', '2026-10-16']);
		await expect.element(page.getByRole('status')).toMatchTextContent('Quiz 3 dates set');
	});

	it('refuses G9 Mock starts whose second consecutive day lands on a weekend or exam/off day', async () => {
		// In mockState: Mock 1 is Mon 10/12–Tue 10/13, Exam 2 is Mon 11/2–Tue 11/3.
		// Add a Wed 10/28 off day so Tue 10/27's second day collides with an off day.
		mockState.step2.offDays.push({ date: '2026-10-28', name: 'School Holiday' });
		await render(Step5Panel, { state: mockState, update: mockUpdate });

		await page.getByRole('button', { name: 'G9 Mock 2', exact: true }).click();
		// Friday 10/16 → second consecutive calendar day is Saturday 10/17: refused.
		await page.getByTestId('wizard.step-5-calendar.date-2026-10-16').click();
		expect(mockState.step4.pairs.mock2).toBeNull();

		// Tuesday 10/27 → second consecutive calendar day is off day 10/28: refused.
		await page.getByTestId('wizard.step-5-calendar.date-2026-10-27').click();
		expect(mockState.step4.pairs.mock2).toBeNull();

		// Tuesday 10/20 → Tue 10/20 + Wed 10/21 are both clear weekdays: accepted.
		await page.getByTestId('wizard.step-5-calendar.date-2026-10-20').click();
		expect(mockState.step4.pairs.mock2).toEqual(['2026-10-20', '2026-10-21']);
	});

	it('saves through the saveSemester action and links the semester', async () => {
		actionMock.mockResolvedValue({
			semesterId: 'sem123',
			eventIds: ['e1', 'e2']
		});
		await render(Step5Panel, { state: mockState, update: mockUpdate });

		await page.getByRole('button', { name: 'Save semester draft' }).click();

		await expect.element(page.getByTestId('wizard.step-5-save-success')).toBeInTheDocument();
		await expect
			.element(page.getByTestId('wizard.step-5-semester-link'))
			.toHaveAttribute('href', '/esl/admin/semesters/2026-2027-S1');

		expect(actionMock).toHaveBeenCalledTimes(1);
		const payload = actionMock.mock.calls[0]?.[1] as Record<string, unknown>;
		expect(payload).toMatchObject({
			year: '2026-2027',
			term: 'S1',
			startDate: '2026-08-31'
		});
		expect(payload.exams).toHaveLength(3);
	});

	it('opens the edit popover from a calendar date', async () => {
		await render(Step5Panel, { state: mockState, update: mockUpdate });

		// Exam 1 covers Mon 2026-10-05 on the preview calendar.
		await page.getByTestId('wizard.step-5-calendar.date-2026-10-05').click();

		await expect.element(page.getByTestId('wizard.step-5-edit-popover')).toBeInTheDocument();
	});

	it('keeps imported holidays and semester start read-only on the calendar', async () => {
		await render(Step5Panel, { state: mockState, update: mockUpdate });

		const eventList = page.getByTestId('wizard.step-5-event-list');
		await expect.element(eventList).toMatchTextContent('National Day');
		await expect.element(eventList).toMatchTextContent('Double Ten Day');
		await page.getByTestId('wizard.step-5-calendar.date-2026-10-09').click();
		await expect.element(page.getByTestId('wizard.step-5-edit-popover')).not.toBeInTheDocument();
		await page.getByTestId('wizard.step-5-calendar.date-2026-08-31').click();
		await expect.element(page.getByTestId('wizard.step-5-edit-popover')).not.toBeInTheDocument();
	});

	it('moves a dated School Event into its corresponding block', async () => {
		await render(Step5Panel, { state: mockState, update: mockUpdate });

		const eventList = page.getByTestId('wizard.step-5-event-list');
		await expect.element(eventList).toMatchTextContent('School Events');
		await page.getByRole('button', { name: 'School Anniversary' }).click();
		await page.getByTestId('wizard.step-5-calendar.date-2026-09-02').click();

		expect(mockState.step4.singles.anniv).toBe('2026-09-02');
		expect(mockState.step4.annivOn).toBe(true);
		const sections = buildPreviewSections(
			buildPreviewRows(mockState),
			mockState.step3.exams,
			mockState.step1.startDate,
			mockState.step2.endDate
		);
		expect(sections.sections.find((section) => section.key === 'block-1')?.events).toContainEqual(
			expect.objectContaining({
				key: 'step4:singles:anniv',
				date: '2026-09-02'
			})
		);
		await expect.element(eventList).toMatchTextContent('School Events');
	});

	it('moves an existing custom event from its list row while preserving its duration', async () => {
		mockState.step5.customEvents.push({
			id: 'custom-1',
			type: 'banner',
			startDate: '2026-10-20',
			endDate: '2026-10-23',
			bannerText: 'Conference',
			target: 'all'
		});
		await render(Step5Panel, { state: mockState, update: mockUpdate });

		await page.getByRole('button', { name: 'Set or move dates for Conference' }).click();
		await page.getByTestId('wizard.step-5-calendar.date-2026-10-27').click();

		expect(mockState.step5.eventEdits).toContainEqual({
			eventKey: 'custom:custom-1',
			date: '2026-10-27',
			endDate: '2026-10-30'
		});
	});

	it('offers the ticket target list with a required text on custom events', async () => {
		await render(Step5Panel, { state: mockState, update: mockUpdate });

		await page.getByRole('button', { name: 'Add custom event' }).click();
		// Both modes carry the ticket target list (meeting shown by default).
		for (const testId of [
			'wizard.step-5-custom-target-meeting',
			'wizard.step-5-custom-target-banner'
		] as const) {
			if (testId.endsWith('-banner')) {
				await page.getByRole('button', { name: 'Banner' }).click();
			}
			const target = page.getByTestId(testId);
			await expect.element(target).toBeInTheDocument();
			// Native options are not in the accessibility tree until opened —
			// read them off the DOM node (the ticket's target list, nothing more).
			const select = target.element() as HTMLSelectElement;
			expect(Array.from(select.options).map((option) => option.value)).toEqual([
				'all',
				'CLIL',
				'Comm',
				'G7',
				'G8',
				'G9',
				'H1'
			]);
		}
		await page.getByRole('button', { name: 'Meeting-specific' }).click();

		// Meeting with a date but no text keeps Add disabled (text is required).
		await expect.element(page.getByRole('button', { name: 'Add event' })).toBeDisabled();
	});

	it('shows an inline error when saving fails', async () => {
		actionMock.mockRejectedValueOnce(new Error('Semester explode'));
		await render(Step5Panel, { state: mockState, update: mockUpdate });

		await page.getByRole('button', { name: 'Save semester draft' }).click();

		await expect.element(page.getByText(/Semester explode/)).toBeInTheDocument();
		await expect.element(page.getByTestId('wizard.step-5-save-success')).not.toBeInTheDocument();
	});
});

/**
 * Even quizzes (ticket #298): Quiz 2/4/6 derive their window from the exam
 * that closes their block. Expectations are hand-worked literals from the
 * spec, never recomputed through the helper under test.
 */
describe('Step 5 Panel (even quizzes)', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		Object.assign(mockState, structuredClone(initialMockState));
	});

	it('shows even quizzes as set from exam dates while the exams are unset', async () => {
		mockState.step3.exams = [];
		await render(Step5Panel, { state: mockState, update: mockUpdate });

		for (const key of ['q2', 'q4', 'q6'] as const) {
			await expect
				.element(page.getByTestId(`wizard.step-5-even-quiz-${key}-status`))
				.toMatchTextContent('Set from exam dates');
			await expect
				.element(page.getByRole('button', { name: `Quiz ${key.slice(1)}`, exact: true }))
				.toBeDisabled();
		}
	});

	it('derives Quiz 2, 4 and 6 from the exam dates on open', async () => {
		await render(Step5Panel, { state: mockState, update: mockUpdate });

		await vi.waitFor(() => {
			expect(mockState.step4.ranges.q2).toEqual([
				'2026-09-28',
				'2026-09-29',
				'2026-09-30',
				'2026-10-01',
				'2026-10-02'
			]);
			expect(mockState.step4.ranges.q4).toEqual([
				'2026-10-26',
				'2026-10-27',
				'2026-10-28',
				'2026-10-29',
				'2026-10-30'
			]);
			expect(mockState.step4.ranges.q6).toEqual([
				'2027-01-11',
				'2027-01-12',
				'2027-01-13',
				'2027-01-14',
				'2027-01-15'
			]);
		});
	});

	it('renders a derived window as an ordinary row and highlights its class days', async () => {
		// The derived values become ordinary ranges, so seed them to render
		// the same row a saved semester would show (the test harness state is
		// not reactive; the mount sync still runs and keeps these values).
		mockState.step4.ranges.q2 = [
			'2026-09-28',
			'2026-09-29',
			'2026-09-30',
			'2026-10-01',
			'2026-10-02'
		];
		await render(Step5Panel, { state: mockState, update: mockUpdate });

		const list = page.getByTestId('wizard.step-5-event-list');
		await expect.element(list).toMatchTextContent('9/28–10/2');

		await page.getByRole('button', { name: 'Set or move dates for Quiz 2' }).hover();

		for (const date of ['2026-09-28', '2026-09-29', '2026-09-30', '2026-10-01', '2026-10-02']) {
			await expect
				.element(page.getByTestId(`wizard.step-5-calendar.date-${date}`))
				.toHaveClass(/ring-emerald-600/);
		}
		// No exam day leaks into the quiz window.
		await expect
			.element(page.getByTestId('wizard.step-5-calendar.date-2026-10-05'))
			.not.toHaveClass(/ring-emerald-600/);
	});

	it('extends a mid-week exam quiz through the exam week days before it', async () => {
		mockState.step3.exams = [
			{ label: 'Exam 1', dates: ['2026-09-30', '2026-10-01'] },
			{ label: 'Exam 2', dates: ['2026-11-02', '2026-11-03'] },
			{ label: 'Final', dates: ['2027-01-18', '2027-01-19', '2027-01-20'] }
		];
		await render(Step5Panel, { state: mockState, update: mockUpdate });

		await vi.waitFor(() =>
			expect(mockState.step4.ranges.q2).toEqual([
				'2026-09-21',
				'2026-09-22',
				'2026-09-23',
				'2026-09-24',
				'2026-09-25',
				'2026-09-28',
				'2026-09-29'
			])
		);
	});

	it('re-derives an untouched quiz when its exam moves, skipping off days', async () => {
		await render(Step5Panel, { state: mockState, update: mockUpdate });
		await vi.waitFor(() =>
			expect(mockState.step4.ranges.q2).toEqual([
				'2026-09-28',
				'2026-09-29',
				'2026-09-30',
				'2026-10-01',
				'2026-10-02'
			])
		);

		// Move Exam 1 to Wed 10-14: the window grows into the exam week and
		// drops National Day (10-09) from the stored class days.
		await page.getByRole('button', { name: 'Set or move dates for Exam 1' }).click();
		await page.getByTestId('wizard.step-5-calendar.date-2026-10-14').click();

		expect(mockState.step4.ranges.q2).toEqual([
			'2026-10-05',
			'2026-10-06',
			'2026-10-07',
			'2026-10-08',
			'2026-10-12',
			'2026-10-13'
		]);
	});

	it('keeps a hand-placed quiz when its exam moves', async () => {
		mockState.step4.ranges.q2 = ['2026-09-14', '2026-09-16', '2026-09-18'];
		await render(Step5Panel, { state: mockState, update: mockUpdate });
		await vi.waitFor(() => expect(mockUpdate).toHaveBeenCalled());

		await page.getByRole('button', { name: 'Set or move dates for Exam 1' }).click();
		await page.getByTestId('wizard.step-5-calendar.date-2026-09-30').click();

		expect(mockState.step4.ranges.q2).toEqual(['2026-09-14', '2026-09-16', '2026-09-18']);
	});

	it('lets the admin override a derived quiz by arming and clicking a week', async () => {
		// Seed the derived window so the row is present, then replace it with
		// the same manual three-CLIL-class window odd quizzes use.
		mockState.step4.ranges.q2 = [
			'2026-09-28',
			'2026-09-29',
			'2026-09-30',
			'2026-10-01',
			'2026-10-02'
		];
		await render(Step5Panel, { state: mockState, update: mockUpdate });

		await page.getByRole('button', { name: 'Set or move dates for Quiz 2' }).click();
		await page.getByTestId('wizard.step-5-calendar.date-2026-09-16').click();

		expect(mockState.step4.ranges.q2).toEqual(['2026-09-14', '2026-09-16', '2026-09-18']);
	});

	it('leaves the quiz unset with a notice when the block has no room', async () => {
		// Exam 1 ends Fri 10-30 and Exam 2 starts Mon 11-02, so Block 2 is
		// one weekend long: no class day remains for Quiz 4.
		mockState.step3.exams = [
			{ label: 'Exam 1', dates: ['2026-10-29', '2026-10-30'] },
			{ label: 'Exam 2', dates: ['2026-11-02', '2026-11-03'] },
			{ label: 'Final', dates: ['2027-01-18', '2027-01-19', '2027-01-20'] }
		];
		await render(Step5Panel, { state: mockState, update: mockUpdate });
		await vi.waitFor(() => expect(mockUpdate).toHaveBeenCalled());

		expect(mockState.step4.ranges.q4).toBeNull();
		await expect
			.element(page.getByTestId('wizard.step-5-even-quiz-q4-status'))
			.toMatchTextContent('No room before this exam — place it manually');
	});

	it('does not rewrite saved quiz windows when an edit-mode semester opens', async () => {
		await render(Step5Panel, {
			state: { ...mockState, semesterId: 'sem_s1' },
			update: mockUpdate,
			mode: 'edit'
		});
		await expect.element(page.getByTestId('wizard.step-5-panel')).toBeInTheDocument();

		expect(mockUpdate).not.toHaveBeenCalled();
		expect(mockState.step4.ranges.q2).toBeNull();
		expect(mockState.step4.ranges.q3).toBeNull();
		expect(mockState.step4.ranges.q4).toBeNull();
		expect(mockState.step4.ranges.q5).toBeNull();
		expect(mockState.step4.ranges.q6).toBeNull();
		expect(mockState.step4.ranges.pcheck).toBeNull();
		expect(mockState.step4.ranges.wcheck).toBeNull();
	});

	it('derives odd quizzes and Passport/Workbook Checks on open while preserving existing values', async () => {
		await render(Step5Panel, { state: mockState, update: mockUpdate });

		await vi.waitFor(() => {
			// Pre-populated q1 in mockState is preserved untouched.
			expect(mockState.step4.ranges.q1).toEqual(['2026-10-19', '2026-10-20', '2026-10-21']);
			// Empty odd quizzes derive to the school-day-equalizing week in their blocks.
			expect(mockState.step4.ranges.q3).toEqual([
				'2026-10-12',
				'2026-10-13',
				'2026-10-14',
				'2026-10-15',
				'2026-10-16'
			]);
			expect(mockState.step4.ranges.q5).toEqual([
				'2026-12-07',
				'2026-12-08',
				'2026-12-09',
				'2026-12-10',
				'2026-12-11'
			]);
			// Passport Check = 3 weeks before Final (Jan 18), Workbook Check = 2 weeks before Final.
			expect(mockState.step4.ranges.pcheck).toEqual([
				'2026-12-28',
				'2026-12-29',
				'2026-12-30',
				'2026-12-31',
				'2027-01-01'
			]);
			expect(mockState.step4.ranges.wcheck).toEqual([
				'2027-01-04',
				'2027-01-05',
				'2027-01-06',
				'2027-01-07',
				'2027-01-08'
			]);
		});
	});

	it('re-derives untouched odd quizzes and checks when an exam moves, but not when an even quiz is moved manually', async () => {
		mockState.step4.ranges.q1 = null;
		mockState.step4.ranges.q2 = [
			'2026-09-28',
			'2026-09-29',
			'2026-09-30',
			'2026-10-01',
			'2026-10-02'
		];
		await render(Step5Panel, { state: mockState, update: mockUpdate });

		await vi.waitFor(() => {
			expect(mockState.step4.ranges.q1).toEqual([
				'2026-09-07',
				'2026-09-08',
				'2026-09-09',
				'2026-09-10',
				'2026-09-11'
			]);
		});

		// Manually moving Quiz 2 leaves Quiz 1 anchored where it is.
		await page.getByRole('button', { name: 'Set or move dates for Quiz 2' }).click();
		await page.getByTestId('wizard.step-5-calendar.date-2026-09-23').click();
		expect(mockState.step4.ranges.q2).toEqual(['2026-09-21', '2026-09-23', '2026-09-25']);
		expect(mockState.step4.ranges.q1).toEqual([
			'2026-09-07',
			'2026-09-08',
			'2026-09-09',
			'2026-09-10',
			'2026-09-11'
		]);

		// Moving Exam 1 later to Wed Oct 14 shifts Block 1's odd quiz from Sep 7–11 to Sep 14–18.
		await page.getByRole('button', { name: 'Set or move dates for Exam 1' }).click();
		await page.getByTestId('wizard.step-5-calendar.date-2026-10-14').click();

		expect(mockState.step4.ranges.q1).toEqual([
			'2026-09-14',
			'2026-09-15',
			'2026-09-16',
			'2026-09-17',
			'2026-09-18'
		]);

		// Moving Final earlier to Mon Jan 11 shifts Passport Check and Workbook Check back 1 week.
		await page.getByRole('button', { name: 'Set or move dates for Final' }).click();
		await page.getByTestId('wizard.step-5-calendar.date-2027-01-11').click();

		expect(mockState.step4.ranges.pcheck).toEqual([
			'2026-12-21',
			'2026-12-22',
			'2026-12-23',
			'2026-12-24',
			'2026-12-25'
		]);
		expect(mockState.step4.ranges.wcheck).toEqual([
			'2026-12-28',
			'2026-12-29',
			'2026-12-30',
			'2026-12-31',
			'2027-01-01'
		]);
	});
});

/**
 * Edit mode (ticket #255): "Save changes" runs a dry-run reconcile first,
 * shows the change summary, confirms when rows are removed, then writes.
 * Success clears the session wizard state and returns to the semesters list.
 */
describe('Step 5 Panel (edit mode)', () => {
	const SUMMARY_NO_REMOVAL = {
		added: 1,
		changed: 2,
		removed: 0,
		startDateChanged: false,
		dryRun: true,
		addedEvents: [{ type: 'reminder', title: 'Quiz 2', date: '2026-11-10' }],
		changedEvents: [
			{ eventId: 'e7', title: 'Quiz 1', date: '2026-10-19' },
			{ eventId: 'e9', title: 'Start of school', date: '2026-08-31' }
		],
		removedEvents: []
	};

	const SUMMARY_WITH_REMOVAL = {
		added: 0,
		changed: 1,
		removed: 2,
		startDateChanged: false,
		dryRun: true,
		addedEvents: [],
		changedEvents: [{ eventId: 'e7', title: 'Quiz 1', date: '2026-10-19' }],
		removedEvents: [
			{ eventId: 'e1', title: 'Quiz 2', date: '2026-11-10' },
			{ eventId: 'e2', title: 'Custom banner', date: '2026-12-01' }
		]
	};

	beforeEach(() => {
		vi.clearAllMocks();
		Object.assign(mockState, structuredClone(initialMockState));
	});

	function editState() {
		return { ...mockState, semesterId: 'sem_s1' };
	}

	it('Save changes runs dry-run first and shows the change summary', async () => {
		actionMock.mockResolvedValue(SUMMARY_NO_REMOVAL);
		await render(Step5Panel, {
			state: editState(),
			update: mockUpdate,
			mode: 'edit'
		});

		await page.getByRole('button', { name: 'Save changes' }).click();

		await expect.element(page.getByTestId('wizard.step-5-edit-summary')).toBeInTheDocument();
		expect(actionMock).toHaveBeenCalledTimes(1);
		const args = actionMock.mock.calls[0]?.[1] as Record<string, unknown>;
		expect(args).toMatchObject({
			semesterId: 'sem_s1',
			dryRun: true,
			year: '2026-2027',
			term: 'S1',
			startDate: '2026-08-31'
		});
		await expect.element(page.getByTestId('wizard.step-5-summary-added')).toMatchTextContent('1');
		await expect.element(page.getByTestId('wizard.step-5-summary-changed')).toMatchTextContent('2');
		await expect.element(page.getByTestId('wizard.step-5-summary-removed')).toMatchTextContent('0');
		// Nothing removed — no removal confirm.
		await expect.element(page.getByTestId('wizard.step-5-confirm')).not.toBeInTheDocument();
	});

	it('applies the real save right from the summary when nothing is removed', async () => {
		actionMock
			.mockResolvedValueOnce(SUMMARY_NO_REMOVAL) // dry-run
			.mockResolvedValueOnce(SUMMARY_NO_REMOVAL); // real save
		sessionStorage.setItem('hwis:esl-wizard', '{"stale":"draft"}');
		const markSaved = vi.fn();
		await render(Step5Panel, {
			state: editState(),
			update: mockUpdate,
			mode: 'edit',
			markSaved
		});

		await page.getByRole('button', { name: 'Save changes' }).click();
		await page.getByTestId('wizard.step-5-apply').click();

		await expect.element(page.getByTestId('wizard.step-5-save-success')).toBeInTheDocument();
		expect(actionMock).toHaveBeenCalledTimes(2);
		const realArgs = actionMock.mock.calls[1]?.[1] as Record<string, unknown>;
		expect(realArgs).toMatchObject({ semesterId: 'sem_s1', dryRun: false });
		// Session wizard state is cleared and the route returns to the list.
		expect(sessionStorage.getItem('hwis:esl-wizard')).toBeNull();
		// The guard is disarmed before routing, or the redirect would be vetoed.
		expect(markSaved).toHaveBeenCalledTimes(1);
		await vi.waitFor(() => {
			expect(gotoMock).toHaveBeenCalledWith('/esl/admin/semesters');
		});
	});

	it('confirms before saving when the dry-run reports removals', async () => {
		actionMock
			.mockResolvedValueOnce(SUMMARY_WITH_REMOVAL) // dry-run
			.mockResolvedValueOnce(SUMMARY_WITH_REMOVAL); // real save
		await render(Step5Panel, {
			state: editState(),
			update: mockUpdate,
			mode: 'edit'
		});

		await page.getByRole('button', { name: 'Save changes' }).click();
		await expect.element(page.getByTestId('wizard.step-5-edit-summary')).toBeInTheDocument();

		const confirm = page.getByTestId('wizard.step-5-confirm');
		await expect.element(confirm).toBeInTheDocument();
		await expect.element(confirm).toMatchTextContent('Quiz 2');
		await expect.element(confirm).toMatchTextContent('Custom banner');
		await expect.element(page.getByTestId('wizard.step-5-summary-removed')).toMatchTextContent('2');

		// No real save happens before the confirm click.
		expect(actionMock).toHaveBeenCalledTimes(1);
		await page.getByTestId('wizard.step-5-apply').click();
		await expect.element(page.getByTestId('wizard.step-5-save-success')).toBeInTheDocument();
		expect(actionMock).toHaveBeenCalledTimes(2);
		const secondCall = actionMock.mock.calls[1];
		expect(secondCall).toBeDefined();
		if (secondCall === undefined) return;
		expect((secondCall[1] as Record<string, unknown>).dryRun).toBe(false);
		await vi.waitFor(() => {
			expect(gotoMock).toHaveBeenCalledWith('/esl/admin/semesters');
		});
	});

	it('Keep editing abandons the review without touching the backend', async () => {
		actionMock.mockResolvedValue(SUMMARY_WITH_REMOVAL);
		await render(Step5Panel, {
			state: editState(),
			update: mockUpdate,
			mode: 'edit'
		});

		await page.getByRole('button', { name: 'Save changes' }).click();
		await expect.element(page.getByTestId('wizard.step-5-edit-summary')).toBeInTheDocument();

		await page.getByRole('button', { name: 'Keep editing' }).click();

		await expect.element(page.getByTestId('wizard.step-5-edit-summary')).not.toBeInTheDocument();
		expect(actionMock).toHaveBeenCalledTimes(1);
		expect(gotoMock).not.toHaveBeenCalled();
	});

	it('shows the backend refusal as the standard error region', async () => {
		actionMock.mockRejectedValueOnce(
			new Error('Exam rows cannot be removed — move the exam in Step 3 instead.')
		);
		await render(Step5Panel, {
			state: editState(),
			update: mockUpdate,
			mode: 'edit'
		});

		await page.getByRole('button', { name: 'Save changes' }).click();

		await expect.element(page.getByText(/Exam rows cannot be removed/)).toBeInTheDocument();
		expect(actionMock).toHaveBeenCalledTimes(1);
		await expect.element(page.getByTestId('wizard.step-5-save-success')).not.toBeInTheDocument();
		expect(gotoMock).not.toHaveBeenCalled();
	});
});

describe('Step 5 Panel (S2 G8 Field Trip)', () => {
	function s2State(): WizardState {
		return {
			currentStep: 5,
			semesterId: null,
			step1: {
				term: 'S2',
				schoolYear: '2026-2027',
				startDate: '2027-02-15',
				eslRoomLimit: null,
				eslCustomRooms: []
			},
			step2: {
				endDate: '2027-06-25',
				offDays: [{ date: '2027-04-05', name: 'Tomb Sweeping Day' }],
				holidaysImported: true
			},
			step3: {
				exams: [
					{ label: 'Exam 1', dates: ['2027-03-22', '2027-03-23'] },
					{ label: 'Exam 2', dates: ['2027-05-03', '2027-05-04'] },
					{ label: 'Final', dates: ['2027-06-21', '2027-06-22', '2027-06-23'] }
				]
			},
			step4: {
				singles: { anniv: null, makeup: null, sports: null, grad: '2027-06-11', bbq: null },
				pairs: {
					mock1: ['2027-03-01', '2027-03-02'],
					mock2: ['2027-04-12', '2027-04-13'],
					mock3: ['2027-05-17', '2027-05-18'],
					g8FieldTrip: null
				},
				ranges: {
					q1: ['2027-02-22', '2027-02-24', '2027-02-26'],
					q2: ['2027-03-15', '2027-03-17', '2027-03-19'],
					q3: ['2027-04-07', '2027-04-09'],
					q4: ['2027-04-26', '2027-04-28', '2027-04-30'],
					q5: ['2027-05-10', '2027-05-12', '2027-05-14'],
					q6: ['2027-06-14', '2027-06-16', '2027-06-18'],
					pd1: ['2027-03-01', '2027-03-05'],
					pd2: ['2027-04-12', '2027-04-16'],
					pd3: ['2027-05-24', '2027-05-28'],
					rd1: ['2027-03-08', '2027-03-12'],
					rd2: ['2027-04-19', '2027-04-23'],
					rd3: ['2027-05-31', '2027-06-04'],
					pcheck: ['2027-05-31', '2027-06-04'],
					wcheck: ['2027-06-07', '2027-06-11']
				},
				sportsOn: false,
				annivOn: false,
				bbqOn: false,
				g8FieldTripOn: true,
				extras: []
			},
			step5: { customEvents: [], eventEdits: [] }
		};
	}

	beforeEach(() => {
		vi.clearAllMocks();
	});

	it('hides G8 Field Trip in S1 and shows it checked by default in S2 School Events', async () => {
		const s1 = structuredClone(initialMockState);
		const s1Render = await render(Step5Panel, {
			state: s1,
			update: (mutate: (draft: WizardState) => void) => mutate(s1)
		});
		await expect
			.element(page.getByRole('button', { name: 'G8 Field Trip' }))
			.not.toBeInTheDocument();
		await s1Render.unmount();

		const s2 = s2State();
		await render(Step5Panel, {
			state: s2,
			update: (mutate: (draft: WizardState) => void) => mutate(s2)
		});
		const checkbox = page.getByRole('checkbox', { name: 'G8 Field Trip happens this semester' });
		await expect.element(checkbox).toBeChecked();
		// Checked but undated -> save button reads "Save semester draft".
		await expect
			.element(page.getByTestId('wizard.step-5-save'))
			.toHaveTextContent('Save semester draft');
	});

	async function renderReactive(s2: WizardState) {
		const holder: {
			rerender?: (props: { state: WizardState; update: typeof update }) => Promise<void>;
		} = {};
		function update(mutate: (draft: WizardState) => void) {
			mutate(s2);
			void holder.rerender?.({ state: { ...s2 }, update });
		}
		const rendered = await render(Step5Panel, { state: s2, update });
		holder.rerender = rendered.rerender;
		return rendered;
	}

	it('places two consecutive weekdays on calendar click, rejects Fridays/collisions, and moves into its block', async () => {
		const s2 = s2State();
		await renderReactive(s2);

		await page.getByRole('button', { name: 'G8 Field Trip', exact: true }).click();
		// Friday 2027-04-16 cannot start a 2-weekday trip.
		await page.getByTestId('wizard.step-5-calendar.date-2027-04-16').click();
		expect(s2.step4.pairs.g8FieldTrip).toBeNull();
		await expect.element(page.getByText(/does not fit G8 Field Trip/)).toBeInTheDocument();

		// Valid Wed 2027-04-14 sets Wed–Thu and moves into Block 2.
		await page.getByTestId('wizard.step-5-calendar.date-2027-04-14').click();
		expect(s2.step4.pairs.g8FieldTrip).toEqual(['2027-04-14', '2027-04-15']);
		await expect
			.element(page.getByRole('button', { name: 'Set or move dates for G8 Field Trip' }))
			.toBeInTheDocument();
		await expect
			.element(page.getByTestId('wizard.step-5-event-list'))
			.toMatchTextContent('4/14–4/15');
		await expect.element(page.getByTestId('wizard.step-5-save')).toHaveTextContent('Save semester');
	});

	it('shows Date-only in Details popover, validates start date, and shifts both days on save', async () => {
		const s2 = s2State();
		s2.step4.pairs.g8FieldTrip = ['2027-04-14', '2027-04-15'];
		await render(Step5Panel, {
			state: s2,
			update: (mutate: (draft: WizardState) => void) => mutate(s2)
		});

		await page.getByRole('button', { name: 'Edit details for G8 Field Trip' }).click();
		const popover = page.getByTestId('wizard.step-5-edit-popover');
		await expect.element(popover).toBeInTheDocument();
		await expect.element(popover.getByLabelText('Date')).toBeInTheDocument();
		await expect.element(popover.getByLabelText(/End date/)).not.toBeInTheDocument();
		await expect.element(popover.getByLabelText('Note')).not.toBeInTheDocument();

		// Friday start is rejected inside Details without closing.
		await popover.getByLabelText('Date').fill('2027-04-16');
		await popover.getByRole('button', { name: 'Save changes' }).click();
		await expect.element(popover).toBeInTheDocument();
		expect(s2.step4.pairs.g8FieldTrip).toEqual(['2027-04-14', '2027-04-15']);

		// Valid Tue 2027-04-20 shifts both days to Tue–Wed and closes.
		await popover.getByLabelText('Date').fill('2027-04-20');
		await popover.getByRole('button', { name: 'Save changes' }).click();
		await expect.element(popover).not.toBeInTheDocument();
		expect(s2.step4.pairs.g8FieldTrip).toEqual(['2027-04-20', '2027-04-21']);
	});

	it('cancels G8 Field Trip back to unchecked School Events and unblocks Save semester', async () => {
		const s2 = s2State();
		s2.step4.pairs.g8FieldTrip = ['2027-04-14', '2027-04-15'];
		await renderReactive(s2);

		await page.getByRole('button', { name: 'Cancel G8 Field Trip for this semester' }).click();
		expect(s2.step4.g8FieldTripOn).toBe(false);
		expect(s2.step4.pairs.g8FieldTrip).toBeNull();
		await expect
			.element(page.getByRole('checkbox', { name: 'G8 Field Trip happens this semester' }))
			.not.toBeChecked();
		await expect.element(page.getByTestId('wizard.step-5-save')).toHaveTextContent('Save semester');
	});
});
