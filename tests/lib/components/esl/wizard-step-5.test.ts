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

	it('shows the calendar and unplaced/layer dock', async () => {
		await render(Step5Panel, { state: mockState, update: mockUpdate });

		await expect.element(page.getByTestId('wizard.step-5-calendar')).toBeInTheDocument();
		await expect.element(page.getByTestId('wizard.step-5-dock')).toBeInTheDocument();
		await expect.element(page.getByTestId('wizard.step-5-layers')).toBeInTheDocument();
	});

	it('renders set events from all previous steps directly on the calendar', async () => {
		await render(Step5Panel, { state: mockState, update: mockUpdate });

		const calendar = page.getByTestId('wizard.step-5-calendar');
		await expect
			.element(calendar.getByTestId('wizard.step-5-calendar.date-2026-08-31'))
			.toMatchTextContent('Start of school');
		await expect
			.element(calendar.getByTestId('wizard.step-5-calendar.date-2026-10-09'))
			.toMatchTextContent('National Day');
		await expect
			.element(calendar.getByTestId('wizard.step-5-calendar.date-2026-10-07'))
			.toMatchTextContent('Sports Day');
		await expect.element(calendar).toMatchTextContent('Exam 1');
		await expect.element(calendar).toMatchTextContent('Exam 2');
		await expect.element(calendar).toMatchTextContent('Final');
		await expect.element(calendar).toMatchTextContent('G9 Mock 1');
		await expect.element(calendar).toMatchTextContent('Quiz 1');
	});

	it('renders proportional duo-colored vertical block bars on block-bordering weeks', async () => {
		await render(Step5Panel, { state: mockState, update: mockUpdate });

		// In mockState, Exam 1 is Mon 10/5 – Tue 10/6 (Week 6): 2d Block 1 + 3d Block 2.
		const blockBar = page.getByTestId('wizard.step-5-calendar.week-6-block-bar');
		await expect.element(blockBar).toBeInTheDocument();
		const segments = Array.from(
			blockBar.element().querySelectorAll<HTMLElement>('[data-block-segment]')
		);
		expect(
			segments.map((el) => ({
				key: el.dataset.blockSegment,
				days: el.dataset.blockDays
			}))
		).toEqual([
			{ key: 'block-1', days: '2' },
			{ key: 'block-2', days: '3' }
		]);
	});

	it('renders darker month dividing lines including mid-week vertical splits', async () => {
		await render(Step5Panel, { state: mockState, update: mockUpdate });

		// Sep 2026 ends Wed 9/30; Oct 2026 starts Thu 10/1 (same week).
		const sep30 = page.getByTestId('wizard.step-5-calendar.date-2026-09-30');
		await expect.element(sep30).toHaveAttribute('data-month-boundary-right', 'true');
		await expect.element(sep30).toHaveAttribute('data-month-boundary-bottom', 'true');
		await expect.element(sep30).toHaveClass(/border-r-slate-600/);
		await expect.element(sep30).toHaveClass(/border-b-slate-600/);
		await expect.element(sep30).not.toHaveClass(/border-r-2|border-b-2/);

		// Thu 9/24 & Fri 9/25 sit above Thu 10/1 & Fri 10/2 -> dark 1px bottom border.
		const sep24 = page.getByTestId('wizard.step-5-calendar.date-2026-09-24');
		await expect.element(sep24).toHaveAttribute('data-month-boundary-bottom', 'true');
		await expect.element(sep24).toHaveClass(/border-b-slate-600/);
		await expect.element(sep24).not.toHaveClass(/border-b-2/);

		// Thu 10/1 shows "Oct 1" and has Oct 8 below and Oct 2 to its right -> neither boundary.
		const oct1 = page.getByTestId('wizard.step-5-calendar.date-2026-10-01');
		await expect.element(oct1).toMatchTextContent('Oct 1');
		await expect.element(oct1).not.toHaveAttribute('data-month-boundary-right');
		await expect.element(oct1).not.toHaveAttribute('data-month-boundary-bottom');

		// Week 5 (Sep 28–30 + Oct 1–2) splits the month column proportionally: 3d SEP with dark divider + 2d OCT.
		const week5MonthCell = page.getByTestId('wizard.step-5-calendar.week-5-month-cell');
		const monthSegs = Array.from(
			week5MonthCell.element().querySelectorAll<HTMLElement>('[data-month-segment]')
		);
		expect(
			monthSegs.map((el) => ({
				label: el.dataset.monthSegment,
				days: el.dataset.monthDays,
				dividerBottom: el.dataset.monthDividerBottom ?? null
			}))
		).toEqual([
			{ label: 'SEP', days: '3', dividerBottom: 'true' },
			{ label: 'OCT', days: '2', dividerBottom: null }
		]);
	});

	it('solos a single layer exclusively while keeping Exams and Off days always visible', async () => {
		await render(Step5Panel, { state: mockState, update: mockUpdate });

		const layers = page.getByTestId('wizard.step-5-layers');
		// Exams and Off days are always shown and not offered as layer toggles.
		await expect.element(layers).not.toMatchTextContent('Exams');
		await expect.element(layers).not.toMatchTextContent('Off days');

		const calendar = page.getByTestId('wizard.step-5-calendar');
		await expect.element(calendar).toMatchTextContent('Quiz 1');
		await expect.element(calendar).toMatchTextContent('Sports Day');
		await expect.element(calendar).toMatchTextContent('G9 Mock 1');

		// Solo Quizzes: hides Sports Day & G9 Mock 1, keeps Quiz 1 + Exam 1 + National Day.
		await page.getByTestId('wizard.step-5-layer-quiz').click();
		await expect
			.element(page.getByTestId('wizard.step-5-layer-quiz'))
			.toHaveAttribute('aria-pressed', 'true');
		await expect.element(calendar).toMatchTextContent('Quiz 1');
		await expect.element(calendar).toMatchTextContent('Exam 1');
		await expect.element(calendar).toMatchTextContent('National Day');
		await expect.element(calendar).not.toMatchTextContent('Sports Day');
		await expect.element(calendar).not.toMatchTextContent('G9 Mock 1');

		// Clicking another layer (G9 Mocks) toggles Quizzes off and solos G9 Mocks.
		await page.getByTestId('wizard.step-5-layer-mock').click();
		await expect
			.element(page.getByTestId('wizard.step-5-layer-quiz'))
			.toHaveAttribute('aria-pressed', 'false');
		await expect
			.element(page.getByTestId('wizard.step-5-layer-mock'))
			.toHaveAttribute('aria-pressed', 'true');
		await expect.element(calendar).toMatchTextContent('G9 Mock 1');
		await expect.element(calendar).toMatchTextContent('Exam 1');
		await expect.element(calendar).not.toMatchTextContent('Quiz 1');
		await expect.element(calendar).not.toMatchTextContent('Sports Day');

		// Clicking the active layer again returns to All.
		await page.getByTestId('wizard.step-5-layer-mock').click();
		await expect
			.element(page.getByTestId('wizard.step-5-layer-all'))
			.toHaveAttribute('aria-pressed', 'true');
		await expect.element(calendar).toMatchTextContent('Quiz 1');
		await expect.element(calendar).toMatchTextContent('Sports Day');
		await expect.element(calendar).toMatchTextContent('G9 Mock 1');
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

	it('opens custom event modal with No class / Partial and Reminder tabs', async () => {
		await render(Step5Panel, { state: mockState, update: mockUpdate });

		await page.getByRole('button', { name: 'Add custom event' }).click();

		await expect.element(page.getByTestId('wizard.step-5-custom-modal')).toBeInTheDocument();
		await expect
			.element(page.getByRole('tab', { name: /No class \/ Partial/ }))
			.toBeInTheDocument();
		await expect.element(page.getByRole('tab', { name: /Reminder/ })).toBeInTheDocument();
	});

	it('opens the event edit dialog when clicking an event directly on the calendar', async () => {
		await render(Step5Panel, { state: mockState, update: mockUpdate });

		await page.getByRole('button', { name: 'Edit Exam 1' }).click();

		await expect.element(page.getByTestId('wizard.step-5-edit-popover')).toBeInTheDocument();
	});

	it('moves an exam range by clicking its calendar bar, choosing Move on calendar, and clicking a new date', async () => {
		await render(Step5Panel, { state: mockState, update: mockUpdate });

		await page.getByRole('button', { name: 'Edit Exam 1' }).click();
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

	it('sets an odd quiz window from its placeholder row using the school week', async () => {
		await render(Step5Panel, { state: mockState, update: mockUpdate });

		// Quiz 3 closes Block 2 (10/7 – 11/1), so click a week inside it.
		await page.getByRole('button', { name: 'Quiz 3', exact: true }).click();
		await page.getByTestId('wizard.step-5-calendar.date-2026-10-14').click();

		expect(mockState.step4.ranges.q3).toEqual([
			'2026-10-12',
			'2026-10-13',
			'2026-10-14',
			'2026-10-15',
			'2026-10-16'
		]);
		await expect.element(page.getByRole('status')).toMatchTextContent('Quiz 3 dates set');
	});

	it('keeps Quiz 1 anchored on 3/2 in Semester 2 when Monday 3/1 is a holiday', async () => {
		const s2State: WizardState = {
			...structuredClone(initialMockState),
			step1: {
				term: 'S2',
				schoolYear: '2026-2027',
				startDate: '2027-02-11',
				eslRoomLimit: null,
				eslCustomRooms: []
			},
			step2: {
				endDate: '2027-06-30',
				offDays: [{ date: '2027-03-01', name: 'Peace Memorial Day (observed)' }],
				holidaysImported: true
			},
			step3: {
				exams: [
					{ label: 'Exam 1', dates: ['2027-03-25', '2027-03-26'] },
					{ label: 'Exam 2', dates: ['2027-05-06', '2027-05-07'] },
					{ label: 'Final', dates: ['2027-06-28', '2027-06-29', '2027-06-30'] }
				]
			},
			step4: {
				...structuredClone(initialMockState.step4),
				ranges: {
					...structuredClone(initialMockState.step4.ranges),
					q1: ['2027-02-22', '2027-02-23', '2027-02-24', '2027-02-25', '2027-02-26']
				}
			}
		};
		const updateS2 = vi.fn((mutate: (draft: WizardState) => void) => mutate(s2State));
		await render(Step5Panel, { state: s2State, update: updateS2 });

		await page.getByRole('button', { name: 'Edit Quiz 1' }).click();
		await page.getByRole('button', { name: 'Set or move dates for Quiz 1' }).click();
		await page.getByTestId('wizard.step-5-calendar.date-2027-03-02').click();

		expect(s2State.step4.ranges.q1).toEqual([
			'2027-03-02',
			'2027-03-03',
			'2027-03-04',
			'2027-03-05'
		]);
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

		const calendar = page.getByTestId('wizard.step-5-calendar');
		await expect.element(calendar).toMatchTextContent('National Day');
		await page.getByTestId('wizard.step-5-calendar.date-2026-10-09').click();
		await expect.element(page.getByTestId('wizard.step-5-edit-popover')).not.toBeInTheDocument();
		await page.getByTestId('wizard.step-5-calendar.date-2026-08-31').click();
		await expect.element(page.getByTestId('wizard.step-5-edit-popover')).not.toBeInTheDocument();
	});

	it('places an optional School Event from the dock onto the calendar and shades Anniversary makeup as a gray off-day cell', async () => {
		const reactiveState = structuredClone(mockState);
		const holder: {
			rerender?: (props: { state: WizardState; update: typeof update }) => Promise<void>;
		} = {};
		function update(mutate: (draft: WizardState) => void) {
			mutate(reactiveState);
			void holder.rerender?.({ state: { ...reactiveState }, update });
		}
		const rendered = await render(Step5Panel, { state: reactiveState, update });
		holder.rerender = rendered.rerender;

		const dock = page.getByTestId('wizard.step-5-dock');
		await expect.element(dock).toMatchTextContent('School Anniversary');
		await page.getByRole('button', { name: 'School Anniversary' }).click();
		await page.getByTestId('wizard.step-5-calendar.date-2026-09-02').click();

		expect(reactiveState.step4.singles.anniv).toBe('2026-09-02');
		expect(reactiveState.step4.singles.makeup).toBe('2026-09-03');
		expect(reactiveState.step4.annivOn).toBe(true);

		// Anniversary makeup date (2026-09-03) is an off day -> whole cell is shaded gray.
		const makeupCell = page.getByTestId('wizard.step-5-calendar.date-2026-09-03');
		await expect.element(makeupCell).toHaveAttribute('data-off-day', 'true');
		await expect.element(makeupCell).toHaveClass(/bg-stone-200/);
		await expect.element(makeupCell).toMatchTextContent('Anniversary makeup');

		const sections = buildPreviewSections(
			buildPreviewRows(reactiveState),
			reactiveState.step3.exams,
			reactiveState.step1.startDate,
			reactiveState.step2.endDate
		);
		expect(sections.sections.find((section) => section.key === 'block-1')?.events).toContainEqual(
			expect.objectContaining({
				key: 'step4:singles:anniv',
				date: '2026-09-02'
			})
		);
	});

	it('moves an existing custom event from the calendar while preserving its duration', async () => {
		mockState.step5.customEvents.push({
			id: 'custom-1',
			type: 'banner',
			startDate: '2026-10-20',
			endDate: '2026-10-23',
			bannerText: 'Conference',
			target: 'all'
		});
		await render(Step5Panel, { state: mockState, update: mockUpdate });

		await page.getByRole('button', { name: 'Edit Conference' }).click();
		await page.getByRole('button', { name: 'Set or move dates for Conference' }).click();
		await page.getByTestId('wizard.step-5-calendar.date-2026-10-27').click();

		expect(mockState.step5.eventEdits).toContainEqual({
			eventKey: 'custom:custom-1',
			date: '2026-10-27',
			endDate: '2026-10-30'
		});
	});

	it('offers the target list including Junior (G7–G9) and requires note + periods', async () => {
		await render(Step5Panel, { state: mockState, update: mockUpdate });

		await page.getByRole('button', { name: 'Add custom event' }).click();
		for (const testId of [
			'wizard.step-5-custom-target-meeting',
			'wizard.step-5-custom-target-banner'
		] as const) {
			if (testId.endsWith('-banner')) {
				await page.getByRole('tab', { name: /Reminder/ }).click();
			}
			const target = page.getByTestId(testId);
			await expect.element(target).toBeInTheDocument();
			const select = target.element() as HTMLSelectElement;
			expect(Array.from(select.options).map((option) => option.value)).toEqual([
				'all',
				'Junior',
				'H1',
				'CLIL',
				'Comm',
				'G7',
				'G8',
				'G9'
			]);
		}
		await page.getByRole('tab', { name: /No class \/ Partial/ }).click();

		await expect.element(page.getByTestId('wizard.step-5-custom-add')).toBeDisabled();
	});

	it('adds multiple disjoint partial groups on one date (Junior off P1–P3 + Senior off P2–P4) and shows target chips', async () => {
		const screen = await render(Step5Panel, { state: mockState, update: mockUpdate });

		await page.getByRole('button', { name: 'Add custom event' }).click();
		await page.getByLabelText('Date').fill('2026-12-16');
		await page.getByLabelText('Note').fill('School activity');

		// Clicking "Add another group" flips the default All row to Junior and adds Senior (H1).
		await page.getByTestId('wizard.step-5-add-group').click();
		const row0 = page.getByTestId('wizard.step-5-group-row-0');
		const row1 = page.getByTestId('wizard.step-5-group-row-1');
		await expect.element(row0.getByLabelText('Group 1 target')).toHaveValue('Junior');
		await expect.element(row1.getByLabelText('Group 2 target')).toHaveValue('H1');

		// Group 1 (Junior): no class P1, P2, P3 -> classPeriods [4, 5, 6, 7, 8]
		await row0.getByRole('button', { name: 'Period 1 no class' }).click();
		await row0.getByRole('button', { name: 'Period 2 no class' }).click();
		await row0.getByRole('button', { name: 'Period 3 no class' }).click();
		await expect.element(row0.getByText('Off: P1–P3')).toBeInTheDocument();

		// Group 2 (Senior): no class P2, P3, P4 -> classPeriods [1, 5, 6, 7, 8]
		await row1.getByRole('button', { name: 'Period 2 no class' }).click();
		await row1.getByRole('button', { name: 'Period 3 no class' }).click();
		await row1.getByRole('button', { name: 'Period 4 no class' }).click();
		await expect.element(row1.getByText('Off: P2–P4')).toBeInTheDocument();

		await page.getByRole('button', { name: 'Add 2 events' }).click();
		await expect.element(page.getByTestId('wizard.step-5-custom-modal')).not.toBeInTheDocument();

		expect(mockState.step5.customEvents).toEqual([
			expect.objectContaining({
				date: '2026-12-16',
				target: 'Junior',
				subType: 'partial',
				note: 'School activity',
				classPeriods: [4, 5, 6, 7, 8]
			}),
			expect.objectContaining({
				date: '2026-12-16',
				target: 'H1',
				subType: 'partial',
				note: 'School activity',
				classPeriods: [1, 5, 6, 7, 8]
			})
		]);

		// Calendar renders both chips with target + off-period summary once state propagates.
		await screen.rerender({ state: structuredClone(mockState), update: mockUpdate });
		await expect.element(page.getByText('Junior · off P1–P3')).toBeInTheDocument();
		await expect.element(page.getByText('Senior · off P2–P4')).toBeInTheDocument();
	});

	it('blocks overlapping partial groups live in the modal and supports adding a group from the edit dialog', async () => {
		mockState.step5.customEvents = [
			{
				id: 'custom-1',
				type: 'meeting',
				date: '2026-12-16',
				target: 'Junior',
				subType: 'partial',
				note: 'Assembly',
				classPeriods: [4, 5, 6, 7, 8]
			}
		];
		await render(Step5Panel, { state: mockState, update: mockUpdate });

		// Open existing chip -> click "Add group on date"
		await page.getByText('Junior · off P1–P3').click();
		await expect.element(page.getByTestId('wizard.step-5-edit-popover')).toBeInTheDocument();
		await page.getByTestId('wizard.step-5-edit-add-group').click();

		// Pre-filled with Dec 16, shows existing Junior partial, and defaults target to H1 (non-overlapping).
		await expect
			.element(page.getByTestId('wizard.step-5-custom-existing-partials'))
			.toBeInTheDocument();
		await expect.element(page.getByLabelText('Group 1 target')).toHaveValue('H1');

		// Switching target to G7 triggers live overlap warning against Junior and disables submit.
		await page.getByLabelText('Group 1 target').selectOptions('G7');
		await expect
			.element(page.getByTestId('wizard.step-5-custom-conflict'))
			.toMatchTextContent(/overlaps/i);
		await expect.element(page.getByTestId('wizard.step-5-custom-add')).toBeDisabled();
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

	it('renders a derived window as a spanning bar on the calendar and highlights its class days on hover', async () => {
		mockState.step4.ranges.q2 = [
			'2026-09-28',
			'2026-09-29',
			'2026-09-30',
			'2026-10-01',
			'2026-10-02'
		];
		await render(Step5Panel, { state: mockState, update: mockUpdate });

		const calendar = page.getByTestId('wizard.step-5-calendar');
		const quiz2Bar = calendar.getByRole('button', { name: 'Edit Quiz 2' });
		await expect.element(quiz2Bar).toBeInTheDocument();

		await quiz2Bar.hover();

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
		await page.getByRole('button', { name: 'Edit Exam 1' }).click();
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

		await page.getByRole('button', { name: 'Edit Exam 1' }).click();
		await page.getByRole('button', { name: 'Set or move dates for Exam 1' }).click();
		await page.getByTestId('wizard.step-5-calendar.date-2026-09-30').click();

		expect(mockState.step4.ranges.q2).toEqual(['2026-09-14', '2026-09-16', '2026-09-18']);
	});

	it('lets the admin override a derived quiz by arming and clicking a week', async () => {
		// Seed the derived window so the row is present, then replace it by
		// clicking another school week inside the block.
		mockState.step4.ranges.q2 = [
			'2026-09-28',
			'2026-09-29',
			'2026-09-30',
			'2026-10-01',
			'2026-10-02'
		];
		await render(Step5Panel, { state: mockState, update: mockUpdate });

		await page.getByRole('button', { name: 'Edit Quiz 2' }).click();
		await page.getByRole('button', { name: 'Set or move dates for Quiz 2' }).click();
		await page.getByTestId('wizard.step-5-calendar.date-2026-09-16').click();

		expect(mockState.step4.ranges.q2).toEqual([
			'2026-09-14',
			'2026-09-15',
			'2026-09-16',
			'2026-09-17',
			'2026-09-18'
		]);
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
		await page.getByRole('button', { name: 'Edit Quiz 2' }).click();
		await page.getByRole('button', { name: 'Set or move dates for Quiz 2' }).click();
		await page.getByTestId('wizard.step-5-calendar.date-2026-09-23').click();
		expect(mockState.step4.ranges.q2).toEqual([
			'2026-09-21',
			'2026-09-22',
			'2026-09-23',
			'2026-09-24',
			'2026-09-25'
		]);
		expect(mockState.step4.ranges.q1).toEqual([
			'2026-09-07',
			'2026-09-08',
			'2026-09-09',
			'2026-09-10',
			'2026-09-11'
		]);

		// Moving Exam 1 later to Wed Oct 14 shifts Block 1's odd quiz from Sep 7–11 to Sep 14–18.
		await page.getByRole('button', { name: 'Edit Exam 1' }).click();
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
		await page.getByRole('button', { name: 'Edit Final' }).click();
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
					mock3: null,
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

	it('places 3 consecutive weekdays by default on calendar click, rejects Thu/Fri starts, and moves into its block', async () => {
		const s2 = s2State();
		await renderReactive(s2);

		await page.getByRole('button', { name: 'G8 Field Trip', exact: true }).click();
		// Thursday 2027-04-15 cannot start a 3-weekday trip (3rd day is Saturday).
		await page.getByTestId('wizard.step-5-calendar.date-2027-04-15').click();
		expect(s2.step4.pairs.g8FieldTrip).toBeNull();
		await expect.element(page.getByText(/does not fit G8 Field Trip/)).toBeInTheDocument();

		// Valid Wed 2027-04-14 sets Wed–Fri (3 days) and renders directly on the calendar.
		await page.getByTestId('wizard.step-5-calendar.date-2027-04-14').click();
		expect(s2.step4.pairs.g8FieldTrip).toEqual(['2027-04-14', '2027-04-15', '2027-04-16']);
		await expect
			.element(
				page
					.getByTestId('wizard.step-5-calendar')
					.getByRole('button', { name: 'Edit G8 Field Trip' })
			)
			.toBeInTheDocument();
		await expect.element(page.getByTestId('wizard.step-5-save')).toHaveTextContent('Save semester');
	});

	it('lets admin edit Date and End date in Edit dialog (hiding Note), validates spans, and preserves edited duration on calendar move', async () => {
		const s2 = s2State();
		s2.step4.pairs.g8FieldTrip = ['2027-04-14', '2027-04-15', '2027-04-16'];
		await renderReactive(s2);

		await page.getByRole('button', { name: 'Edit G8 Field Trip' }).click();
		const popover = page.getByTestId('wizard.step-5-edit-popover');
		await expect.element(popover).toBeInTheDocument();
		const startInput = popover.getByLabelText('Date', { exact: true });
		const endInput = popover.getByLabelText(/End date/);
		await expect.element(startInput).toBeInTheDocument();
		await expect.element(endInput).toBeInTheDocument();
		await expect.element(popover.getByLabelText('Note')).not.toBeInTheDocument();

		// Invalid range (end before start) is rejected without closing.
		await endInput.fill('2027-04-13');
		await popover.getByRole('button', { name: 'Save changes' }).click();
		await expect.element(popover).toBeInTheDocument();
		expect(s2.step4.pairs.g8FieldTrip).toEqual(['2027-04-14', '2027-04-15', '2027-04-16']);

		// Shorten duration from 3 days to 2 days (4/14–4/15).
		await endInput.fill('2027-04-15');
		await popover.getByRole('button', { name: 'Save changes' }).click();
		await expect.element(popover).not.toBeInTheDocument();
		expect(s2.step4.pairs.g8FieldTrip).toEqual(['2027-04-14', '2027-04-15']);

		// Moving on the calendar preserves the edited 2-day duration (e.g. Thu 4/22 -> Thu–Fri).
		await page.getByRole('button', { name: 'Edit G8 Field Trip' }).click();
		await page.getByRole('button', { name: 'Set or move dates for G8 Field Trip' }).click();
		await page.getByTestId('wizard.step-5-calendar.date-2027-04-22').click();
		expect(s2.step4.pairs.g8FieldTrip).toEqual(['2027-04-22', '2027-04-23']);

		// Changing start Date in Edit dialog auto-shifts End date, and End date can still be stretched to 4 days.
		await page.getByRole('button', { name: 'Edit G8 Field Trip' }).click();
		await expect.element(popover).toBeInTheDocument();
		await popover.getByLabelText('Date', { exact: true }).fill('2027-04-20');
		await expect.element(popover.getByLabelText(/End date/)).toHaveValue('2027-04-21');
		await popover.getByLabelText(/End date/).fill('2027-04-23');
		await popover.getByRole('button', { name: 'Save changes' }).click();
		await expect.element(popover).not.toBeInTheDocument();
		expect(s2.step4.pairs.g8FieldTrip).toEqual([
			'2027-04-20',
			'2027-04-21',
			'2027-04-22',
			'2027-04-23'
		]);
	});

	it('cancels G8 Field Trip back to unchecked School Events and unblocks Save semester', async () => {
		const s2 = s2State();
		s2.step4.pairs.g8FieldTrip = ['2027-04-14', '2027-04-15', '2027-04-16'];
		await renderReactive(s2);

		await page.getByRole('button', { name: 'Edit G8 Field Trip' }).click();
		await page.getByRole('button', { name: 'Delete G8 Field Trip' }).click();
		expect(s2.step4.g8FieldTripOn).toBe(false);
		expect(s2.step4.pairs.g8FieldTrip).toBeNull();
		await expect
			.element(page.getByRole('checkbox', { name: 'G8 Field Trip happens this semester' }))
			.not.toBeChecked();
		await expect.element(page.getByTestId('wizard.step-5-save')).toHaveTextContent('Save semester');
	});

	it('shows only G9 Mock 1 and G9 Mock 2 in S2 without G9 Mock 3', async () => {
		const s2 = s2State();
		s2.step4.pairs.mock1 = null;
		s2.step4.pairs.mock2 = null;
		s2.step4.pairs.mock3 = null;
		await render(Step5Panel, {
			state: s2,
			update: (mutate: (draft: WizardState) => void) => mutate(s2)
		});

		const dock = page.getByTestId('wizard.step-5-dock');
		await expect.element(dock).toMatchTextContent('G9 Mock 1');
		await expect.element(dock).toMatchTextContent('G9 Mock 2');
		await expect.element(dock).not.toMatchTextContent('G9 Mock 3');
	});

	it('shows a cursor-following label when armed, previews valid dates, flags invalid cells, and disarms on Escape or Cancel', async () => {
		await render(Step5Panel, { state: mockState, update: mockUpdate });

		const cursorLabel = page.getByTestId('wizard.step-5-cursor-label');
		await expect.element(cursorLabel).not.toBeInTheDocument();

		// Clicking Quiz 3 arms it and shows the cursor label immediately
		const quiz3Button = page.getByRole('button', { name: 'Quiz 3', exact: true });
		await quiz3Button.click();
		await expect.element(cursorLabel).toBeInTheDocument();
		await expect.element(cursorLabel).toHaveTextContent('Setting: Quiz 3');
		await expect.element(cursorLabel).toHaveAttribute('data-invalid', 'false');

		// Hovering a valid day inside Block 2 previews the full quiz week on the calendar
		await page.getByTestId('wizard.step-5-calendar.date-2026-10-14').hover();
		await expect.element(cursorLabel).toHaveAttribute('data-invalid', 'false');
		await expect
			.element(page.getByTestId('wizard.step-5-calendar.date-2026-10-12'))
			.toHaveClass(/ring-emerald-600/);
		await expect
			.element(page.getByTestId('wizard.step-5-calendar.date-2026-10-16'))
			.toHaveClass(/ring-emerald-600/);

		// Hovering a day in Block 1 switches the cursor label to red invalid with reason and clears preview highlight
		await page.getByTestId('wizard.step-5-calendar.date-2026-09-14').hover();
		await expect.element(cursorLabel).toHaveAttribute('data-invalid', 'true');
		await expect.element(cursorLabel).toMatchTextContent('Setting: Quiz 3 · outside Block 2');
		await expect
			.element(page.getByTestId('wizard.step-5-calendar.date-2026-09-14'))
			.not.toHaveClass(/ring-emerald-600/);

		// Pressing Escape disarms and hides the cursor label
		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
		await expect.element(cursorLabel).not.toBeInTheDocument();

		// Arming Sports Day from its edit dialog, hovering a new valid day washes out the old date (10/7) and highlights the new date
		await page.getByRole('button', { name: 'Edit Sports Day' }).click();
		await page.getByRole('button', { name: 'Set or move dates for Sports Day' }).click();
		await expect.element(cursorLabel).toHaveTextContent('Setting: Sports Day');
		await page.getByTestId('wizard.step-5-calendar.date-2026-10-14').hover();
		await expect
			.element(page.getByTestId('wizard.step-5-calendar.date-2026-10-14'))
			.toHaveClass(/ring-emerald-600/);
		await expect
			.element(page.getByTestId('wizard.step-5-calendar.date-2026-10-07'))
			.toHaveClass(/ring-emerald-200/);

		// Clicking Cancel in the armed status banner disarms and hides the cursor label
		await page.getByRole('status').getByRole('button', { name: 'Cancel' }).click();
		await expect.element(cursorLabel).not.toBeInTheDocument();
	});
});

describe('Step 5 Panel (delete placed events)', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		Object.assign(mockState, structuredClone(initialMockState));
	});

	async function renderReactiveState(
		initial: WizardState,
		extraProps: { mode?: 'create' | 'edit'; markSaved?: () => void } = {}
	) {
		const holder: {
			rerender?: (props: {
				state: WizardState;
				update: typeof update;
				mode?: 'create' | 'edit';
				markSaved?: () => void;
			}) => Promise<void>;
		} = {};
		function update(mutate: (draft: WizardState) => void) {
			mutate(initial);
			void holder.rerender?.({ state: { ...initial }, update, ...extraProps });
		}
		const rendered = await render(Step5Panel, { state: initial, update, ...extraProps });
		holder.rerender = rendered.rerender;
		return rendered;
	}

	function fullyPlacedS1(): WizardState {
		const state = structuredClone(initialMockState);
		state.step4.pairs.mock2 = ['2026-10-26', '2026-10-27'];
		state.step4.ranges = {
			q1: ['2026-09-14', '2026-09-16', '2026-09-18'],
			q2: ['2026-09-28', '2026-09-30', '2026-10-02'],
			q3: ['2026-10-19', '2026-10-21', '2026-10-23'],
			q4: ['2026-10-26', '2026-10-28', '2026-10-30'],
			q5: ['2026-11-16', '2026-11-18', '2026-11-20'],
			q6: ['2027-01-11', '2027-01-13', '2027-01-15'],
			pd1: ['2026-09-14', '2026-09-18'],
			pd2: ['2026-10-19', '2026-10-23'],
			pd3: ['2026-11-23', '2026-11-27'],
			rd1: ['2026-09-21', '2026-09-25'],
			rd2: ['2026-10-26', '2026-10-30'],
			rd3: ['2026-11-30', '2026-12-04'],
			pcheck: ['2026-12-28', '2026-12-31'],
			wcheck: ['2027-01-04', '2027-01-08']
		};
		return state;
	}

	it('deletes G9 Mock 1 back to Needs placement, switches Save to draft, and allows re-placing', async () => {
		const state = fullyPlacedS1();
		await renderReactiveState(state);

		await expect.element(page.getByTestId('wizard.step-5-save')).toHaveTextContent('Save semester');
		await page.getByRole('button', { name: 'Edit G9 Mock 1' }).click();

		const popover = page.getByTestId('wizard.step-5-edit-popover');
		await expect.element(popover).toBeInTheDocument();
		const deleteBtn = popover.getByTestId('wizard.step-5-edit-delete');
		await expect.element(deleteBtn).toHaveTextContent('Delete');
		await expect.element(deleteBtn).toHaveAttribute('aria-label', 'Delete G9 Mock 1');
		await deleteBtn.click();

		await expect.element(popover).not.toBeInTheDocument();
		expect(state.step4.pairs.mock1).toBeNull();
		await expect
			.element(
				page.getByTestId('wizard.step-5-calendar').getByRole('button', { name: 'Edit G9 Mock 1' })
			)
			.not.toBeInTheDocument();
		const dock = page.getByTestId('wizard.step-5-dock');
		await expect.element(dock).toMatchTextContent('Needs placement');
		await expect.element(dock.getByRole('button', { name: 'G9 Mock 1' })).toBeInTheDocument();
		await expect
			.element(page.getByTestId('wizard.step-5-save'))
			.toHaveTextContent('Save semester draft');

		// Re-place G9 Mock 1 from the dock
		await dock.getByRole('button', { name: 'G9 Mock 1' }).click();
		await page.getByTestId('wizard.step-5-calendar.date-2026-10-14').click();
		expect(state.step4.pairs.mock1).toEqual(['2026-10-14', '2026-10-15']);
		await expect
			.element(
				page.getByTestId('wizard.step-5-calendar').getByRole('button', { name: 'Edit G9 Mock 1' })
			)
			.toBeInTheDocument();
		await expect.element(page.getByTestId('wizard.step-5-save')).toHaveTextContent('Save semester');
	});

	it('deletes legacy G9 Mock 3 without adding a G9 Mock 3 placeholder to the dock', async () => {
		const state = fullyPlacedS1();
		state.step4.pairs.mock3 = ['2026-11-23', '2026-11-24'];
		await renderReactiveState(state);

		await page.getByRole('button', { name: 'Edit G9 Mock 3' }).click();
		await page.getByTestId('wizard.step-5-edit-delete').click();

		expect(state.step4.pairs.mock3).toBeNull();
		await expect
			.element(
				page.getByTestId('wizard.step-5-calendar').getByRole('button', { name: 'Edit G9 Mock 3' })
			)
			.not.toBeInTheDocument();
		const dock = page.getByTestId('wizard.step-5-dock');
		await expect.element(dock.getByRole('button', { name: 'G9 Mock 3' })).not.toBeInTheDocument();
		await expect.element(dock).toMatchTextContent('G9 Mock 3 removed from calendar.');
	});

	it('deletes Anniversary (plus Anniversary makeup), BBQ, Sports Day, and Custom events via Delete button', async () => {
		const state = fullyPlacedS1();
		state.step4.annivOn = true;
		state.step4.singles.anniv = '2026-09-02';
		state.step4.singles.makeup = '2026-09-03';
		state.step4.bbqOn = true;
		state.step4.singles.bbq = '2026-09-25';
		state.step5.customEvents = [
			{
				id: 'custom-1',
				type: 'meeting',
				date: '2026-09-09',
				target: 'G7',
				subType: 'partial',
				note: 'G7 Photos',
				classPeriods: [1, 2]
			},
			{
				id: 'custom-2',
				type: 'meeting',
				date: '2026-09-10',
				target: 'all',
				subType: 'no_class',
				note: 'Assembly'
			},
			{
				id: 'custom-3',
				type: 'meeting',
				date: '2026-09-11',
				target: 'CLIL',
				subType: 'task',
				note: 'Collect slips'
			},
			{
				id: 'custom-4',
				type: 'banner',
				target: 'all',
				startDate: '2026-12-14',
				endDate: '2026-12-18',
				bannerText: 'Spirit Week'
			}
		];
		await renderReactiveState(state);

		const calendar = page.getByTestId('wizard.step-5-calendar');

		// Anniversary removes both Anniversary and Anniversary makeup and unchecks School Anniversary
		await calendar.getByRole('button', { name: 'Edit Anniversary', exact: true }).click();
		await page.getByTestId('wizard.step-5-edit-delete').click();
		expect(state.step4.annivOn).toBe(false);
		expect(state.step4.singles.anniv).toBeNull();
		expect(state.step4.singles.makeup).toBeNull();
		await expect
			.element(calendar.getByRole('button', { name: 'Edit Anniversary makeup', exact: true }))
			.not.toBeInTheDocument();
		await expect
			.element(page.getByRole('checkbox', { name: 'School Anniversary happens this semester' }))
			.not.toBeChecked();

		// BBQ
		await calendar.getByRole('button', { name: 'Edit BBQ', exact: true }).click();
		await page.getByTestId('wizard.step-5-edit-delete').click();
		expect(state.step4.bbqOn).toBe(false);
		expect(state.step4.singles.bbq).toBeNull();
		await expect
			.element(page.getByRole('checkbox', { name: 'BBQ happens this semester' }))
			.not.toBeChecked();

		// Sports Day
		await calendar.getByRole('button', { name: 'Edit Sports Day', exact: true }).click();
		await page.getByTestId('wizard.step-5-edit-delete').click();
		expect(state.step4.sportsOn).toBe(false);
		expect(state.step4.singles.sports).toBeNull();
		await expect
			.element(page.getByRole('checkbox', { name: 'Sports Day happens this semester' }))
			.not.toBeChecked();

		// Custom events (partial, no_class, task, banner)
		for (const editName of [
			'Edit Partial day',
			'Edit No class',
			'Edit Collect slips',
			'Edit Spirit Week'
		]) {
			await calendar.getByRole('button', { name: editName, exact: true }).click();
			const delBtn = page.getByTestId('wizard.step-5-edit-delete');
			await expect.element(delBtn).toHaveTextContent('Delete');
			await delBtn.click();
		}
		expect(state.step5.customEvents).toEqual([]);
	});

	it('does not show Delete button for non-deletable events', async () => {
		const state = fullyPlacedS1();
		state.step4.annivOn = true;
		state.step4.singles.anniv = '2026-09-02';
		state.step4.singles.makeup = '2026-09-03';
		state.step4.singles.grad = '2027-01-15';
		state.step4.extras = [
			{ id: 'extra-1', name: 'Winter Break', start: '2026-12-21', end: '2026-12-22' }
		];
		await renderReactiveState(state);

		const calendar = page.getByTestId('wizard.step-5-calendar');
		const nonDeletableLabels = [
			'Edit Exam 1',
			'Edit Quiz 1',
			'Edit Passport Due 1',
			'Edit Passport Check',
			'Edit Anniversary makeup',
			'Edit Graduation',
			'Edit 🎉 Winter Break'
		];

		for (const editName of nonDeletableLabels) {
			await calendar.getByRole('button', { name: editName, exact: true }).click();
			const popover = page.getByTestId('wizard.step-5-edit-popover');
			await expect.element(popover).toBeInTheDocument();
			await expect
				.element(popover.getByTestId('wizard.step-5-edit-delete'))
				.not.toBeInTheDocument();
			await popover.getByRole('button', { name: 'Cancel', exact: true }).click();
		}
	});

	it('tracks deletedEventIds in edit mode for updateSemester and clears them when re-placed', async () => {
		const state = fullyPlacedS1();
		state.semesterId = 'sem_s1';
		state.step5.customEvents = [
			{
				id: 'custom-1',
				type: 'meeting',
				date: '2026-09-09',
				target: 'all',
				subType: 'no_class',
				note: 'Assembly'
			}
		];
		state.step5.loadedEventIds = {
			'step4:pairs:mock1': ['evt_mock1_a', 'evt_mock1_b'],
			'custom:custom-1': ['evt_custom_1']
		};

		const summary = {
			added: 0,
			changed: 0,
			removed: 3,
			startDateChanged: false,
			dryRun: true,
			addedEvents: [],
			changedEvents: [],
			removedEvents: [
				{ eventId: 'evt_mock1_a', title: 'G9 Mock Exam', date: '2026-10-12' },
				{ eventId: 'evt_mock1_b', title: 'G9 Mock Exam', date: '2026-10-13' },
				{ eventId: 'evt_custom_1', title: 'No class', date: '2026-09-09' }
			]
		};
		actionMock.mockResolvedValue(summary);

		await renderReactiveState(state, { mode: 'edit', markSaved: vi.fn() });
		const calendar = page.getByTestId('wizard.step-5-calendar');

		// Delete G9 Mock 1 then re-place it -> deletedEventIds clears
		await calendar.getByRole('button', { name: 'Edit G9 Mock 1' }).click();
		await page.getByTestId('wizard.step-5-edit-delete').click();
		expect(state.step5.deletedEventIds).toEqual(['evt_mock1_a', 'evt_mock1_b']);

		await page.getByTestId('wizard.step-5-dock').getByRole('button', { name: 'G9 Mock 1' }).click();
		await page.getByTestId('wizard.step-5-calendar.date-2026-10-14').click();
		expect(state.step5.deletedEventIds).toBeUndefined();
		// Placing an unplaced mock auto-opens the per-day periods dialog; confirm it.
		await page
			.getByTestId('wizard.step-5-edit-popover')
			.getByRole('button', { name: 'Save changes' })
			.click();

		// Delete G9 Mock 1 and custom-1 again, then save -> both sent in deleteEventIds
		await calendar.getByRole('button', { name: 'Edit G9 Mock 1' }).click();
		await page.getByTestId('wizard.step-5-edit-delete').click();
		await calendar.getByRole('button', { name: 'Edit No class' }).click();
		await page.getByTestId('wizard.step-5-edit-delete').click();

		await page.getByRole('button', { name: 'Save changes' }).click();
		await expect.element(page.getByTestId('wizard.step-5-edit-summary')).toBeInTheDocument();
		expect(actionMock.mock.calls[0]?.[1]).toMatchObject({
			semesterId: 'sem_s1',
			dryRun: true,
			deleteEventIds: ['evt_mock1_a', 'evt_mock1_b', 'evt_custom_1']
		});

		await page.getByTestId('wizard.step-5-apply').click();
		await vi.waitFor(() => expect(actionMock).toHaveBeenCalledTimes(2));
		expect(actionMock.mock.calls[1]?.[1]).toMatchObject({
			semesterId: 'sem_s1',
			dryRun: false,
			deleteEventIds: ['evt_mock1_a', 'evt_mock1_b', 'evt_custom_1']
		});
	});

	it('omits deleteEventIds in edit mode when no loaded events were deleted', async () => {
		const state = fullyPlacedS1();
		state.semesterId = 'sem_s1';
		actionMock.mockResolvedValue({
			added: 0,
			changed: 0,
			removed: 0,
			startDateChanged: false,
			dryRun: true,
			addedEvents: [],
			changedEvents: [],
			removedEvents: []
		});

		await renderReactiveState(state, { mode: 'edit', markSaved: vi.fn() });
		await page.getByRole('button', { name: 'Save changes' }).click();
		await expect.element(page.getByTestId('wizard.step-5-edit-summary')).toBeInTheDocument();
		const dryArgs = actionMock.mock.calls[0]?.[1] as Record<string, unknown>;
		expect('deleteEventIds' in dryArgs).toBe(false);
	});
});

describe('Step 5 Panel (G9 mock per-day periods)', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	function g9State(overrides?: (state: WizardState) => void): WizardState {
		const state = structuredClone(initialMockState);
		overrides?.(state);
		return state;
	}

	async function renderReactiveState(
		initial: WizardState,
		extraProps: { mode?: 'create' | 'edit'; markSaved?: () => void } = {}
	) {
		const holder: {
			rerender?: (props: {
				state: WizardState;
				update: typeof update;
				mode?: 'create' | 'edit';
				markSaved?: () => void;
			}) => Promise<void>;
		} = {};
		function update(mutate: (draft: WizardState) => void) {
			mutate(initial);
			void holder.rerender?.({ state: { ...initial }, update, ...extraProps });
		}
		const rendered = await render(Step5Panel, { state: initial, update, ...extraProps });
		holder.rerender = rendered.rerender;
		return rendered;
	}

	it('auto-opens the per-day periods dialog when placing an unplaced G9 mock', async () => {
		const state = g9State();
		await renderReactiveState(state);

		const dock = page.getByTestId('wizard.step-5-dock');
		await dock.getByRole('button', { name: 'G9 Mock 2' }).click();
		await page.getByTestId('wizard.step-5-calendar.date-2026-10-14').click();

		expect(state.step4.pairs.mock2).toEqual(['2026-10-14', '2026-10-15']);
		expect(state.step4.mockPeriods).toEqual({ mock2: [[8], [5, 6, 7, 8]] });

		const popover = page.getByTestId('wizard.step-5-edit-popover');
		await expect.element(popover).toBeInTheDocument();
		await expect
			.element(popover.getByLabelText('Day 1', { exact: true }))
			.toHaveValue('2026-10-14');
		await expect.element(popover.getByText(/^Day 2:/)).toBeInTheDocument();
		await expect.element(popover.getByLabelText(/End date/)).not.toBeInTheDocument();
		await expect.element(popover.getByTestId('wizard.step-5-edit-delete')).not.toBeInTheDocument();

		const day1 = popover.getByTestId('wizard.step-5-mock-day-1');
		const day2 = popover.getByTestId('wizard.step-5-mock-day-2');
		await expect.element(day1).toMatchTextContent('Day 1 · Wed, 10/14');
		await expect.element(day1).toMatchTextContent('Mock: P1–P7');
		await expect.element(day1).toMatchTextContent('Class: P8');
		await expect
			.element(day1.getByRole('button', { name: 'Period 7 no class' }))
			.toHaveAttribute('aria-pressed', 'true');
		await expect
			.element(day1.getByRole('button', { name: 'Period 8 no class' }))
			.toHaveAttribute('aria-pressed', 'false');
		await expect.element(day2).toMatchTextContent('Day 2 · Thu, 10/15');
		await expect.element(day2).toMatchTextContent('Mock: P1–P4');
		await expect.element(day2).toMatchTextContent('Class: P5–P8');
		await expect
			.element(day2.getByRole('button', { name: 'Period 4 no class' }))
			.toHaveAttribute('aria-pressed', 'true');
		await expect
			.element(day2.getByRole('button', { name: 'Period 5 no class' }))
			.toHaveAttribute('aria-pressed', 'false');
	});

	it('reverts a freshly placed mock on Cancel or Escape and restores edit-mode deletions', async () => {
		const state = g9State((draft) => {
			draft.semesterId = 'sem_s1';
			draft.step5.loadedEventIds = { 'step4:pairs:mock1': ['evt_mock1_a', 'evt_mock1_b'] };
		});
		await renderReactiveState(state, { mode: 'edit', markSaved: vi.fn() });
		const calendar = page.getByTestId('wizard.step-5-calendar');
		const dock = page.getByTestId('wizard.step-5-dock');
		const popover = page.getByTestId('wizard.step-5-edit-popover');

		await calendar.getByRole('button', { name: 'Edit G9 Mock 1' }).click();
		await page.getByTestId('wizard.step-5-edit-delete').click();
		expect(state.step4.pairs.mock1).toBeNull();
		expect(state.step5.deletedEventIds).toEqual(['evt_mock1_a', 'evt_mock1_b']);

		// Escape on the pending-placement dialog reverts the mock and deletions.
		await dock.getByRole('button', { name: 'G9 Mock 1' }).click();
		await page.getByTestId('wizard.step-5-calendar.date-2026-10-14').click();
		await expect.element(popover).toBeInTheDocument();
		await expect.element(popover.getByTestId('wizard.step-5-edit-delete')).not.toBeInTheDocument();
		expect(state.step4.pairs.mock1).toEqual(['2026-10-14', '2026-10-15']);
		expect(state.step5.deletedEventIds).toBeUndefined();
		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
		await expect.element(popover).not.toBeInTheDocument();
		expect(state.step4.pairs.mock1).toBeNull();
		expect(state.step4.mockPeriods).toBeUndefined();
		expect(state.step5.deletedEventIds).toEqual(['evt_mock1_a', 'evt_mock1_b']);
		await expect.element(dock).toMatchTextContent('Needs placement');

		// Cancel does the same.
		await dock.getByRole('button', { name: 'G9 Mock 1' }).click();
		await page.getByTestId('wizard.step-5-calendar.date-2026-10-14').click();
		await expect.element(popover).toBeInTheDocument();
		await popover.getByRole('button', { name: 'Cancel', exact: true }).click();
		await expect.element(popover).not.toBeInTheDocument();
		expect(state.step4.pairs.mock1).toBeNull();
		expect(state.step4.mockPeriods).toBeUndefined();
		expect(state.step5.deletedEventIds).toEqual(['evt_mock1_a', 'evt_mock1_b']);
		await expect.element(dock).toMatchTextContent('Needs placement');
	});

	it('toggles All day on a mock day, saves [[],[5,6,7,8]], and labels the spanning bar', async () => {
		const state = g9State((draft) => {
			draft.step4.mockPeriods = { mock1: [[8], [5, 6, 7, 8]] };
		});
		await renderReactiveState(state);
		await page.getByRole('button', { name: 'Edit G9 Mock 1' }).click();

		const popover = page.getByTestId('wizard.step-5-edit-popover');
		const day1 = popover.getByTestId('wizard.step-5-mock-day-1');
		const day2 = popover.getByTestId('wizard.step-5-mock-day-2');
		const allDay1 = day1.getByTestId('wizard.step-5-mock-day-1-all-day');
		const allDay2 = day2.getByTestId('wizard.step-5-mock-day-2-all-day');
		await expect.element(allDay1).toHaveAttribute('aria-pressed', 'false');
		await expect.element(allDay2).toHaveAttribute('aria-pressed', 'false');

		await allDay1.click();
		await expect.element(allDay1).toHaveAttribute('aria-pressed', 'true');
		await expect.element(day1).toMatchTextContent('Mock: All day (P1–P8)');
		await popover.getByRole('button', { name: 'Save changes' }).click();
		await expect.element(popover).not.toBeInTheDocument();
		expect(state.step4.mockPeriods).toEqual({ mock1: [[], [5, 6, 7, 8]] });

		const bar = page
			.getByTestId('wizard.step-5-calendar')
			.getByRole('button', { name: 'Edit G9 Mock 1' });
		await expect.element(bar).toMatchTextContent('All / P1–4');
		expect(bar.element().getAttribute('title')).toBe(
			'G9 Mock 1 (10/12–10/13) · Day 1: All day · Day 2: P1–P4'
		);
	});

	it('disables Save changes and shows a hint when either mock day clears all periods', async () => {
		const state = g9State((draft) => {
			draft.step4.mockPeriods = { mock1: [[8], [5, 6, 7, 8]] };
		});
		await renderReactiveState(state);
		await page.getByRole('button', { name: 'Edit G9 Mock 1' }).click();

		const popover = page.getByTestId('wizard.step-5-edit-popover');
		const save = popover.getByRole('button', { name: 'Save changes' });
		const day1 = popover.getByTestId('wizard.step-5-mock-day-1');
		const day2 = popover.getByTestId('wizard.step-5-mock-day-2');

		for (const p of [1, 2, 3, 4]) {
			await day2.getByRole('button', { name: `Period ${p} no class` }).click();
		}
		await expect.element(day2).toMatchTextContent('Select at least 1 mock period');
		await expect.element(save).toBeDisabled();

		for (const p of [1, 2, 3, 4]) {
			await day2.getByRole('button', { name: `Period ${p} no class` }).click();
		}
		await expect.element(save).not.toBeDisabled();
		for (const p of [1, 2, 3, 4, 5, 6, 7]) {
			await day1.getByRole('button', { name: `Period ${p} no class` }).click();
		}
		await expect.element(day1).toMatchTextContent('Select at least 1 mock period');
		await expect.element(save).toBeDisabled();
	});

	it('shows an inline reason and disables Save for invalid mock Day 1 dates', async () => {
		const state = g9State((draft) => {
			draft.step4.pairs.mock2 = ['2026-10-26', '2026-10-27'];
		});
		await renderReactiveState(state);
		await page.getByRole('button', { name: 'Edit G9 Mock 1' }).click();

		const popover = page.getByTestId('wizard.step-5-edit-popover');
		const input = popover.getByLabelText('Day 1', { exact: true });
		const save = popover.getByRole('button', { name: 'Save changes' });
		const alert = popover.getByRole('alert');

		for (const [date, reason] of [
			['2026-10-17', 'weekend'],
			['2026-10-09', 'off day'],
			['2026-11-02', 'exam day'],
			['2026-10-26', 'breaks mock order']
		] as const) {
			await input.fill(date);
			await expect.element(alert).toHaveTextContent(`Choose a valid Day 1 weekday (${reason}).`);
			await expect.element(save).toBeDisabled();
		}

		await input.fill('2026-10-14');
		await expect.element(alert).not.toBeInTheDocument();
		await expect.element(save).not.toBeDisabled();
	});

	it('moves an already-placed mock on the calendar, keeping its periods and keeping the dialog closed', async () => {
		const state = g9State((draft) => {
			draft.step4.pairs.mock2 = ['2026-10-26', '2026-10-27'];
			draft.step4.mockPeriods = { mock1: [[8], [5, 6, 7, 8]] };
		});
		await renderReactiveState(state);

		await page.getByRole('button', { name: 'Edit G9 Mock 1' }).click();
		const popover = page.getByTestId('wizard.step-5-edit-popover');
		await expect.element(popover).toBeInTheDocument();
		await popover.getByRole('button', { name: 'Set or move dates for G9 Mock 1' }).click();
		await expect.element(popover).not.toBeInTheDocument();

		await page.getByTestId('wizard.step-5-calendar.date-2026-10-14').click();
		expect(state.step4.pairs.mock1).toEqual(['2026-10-14', '2026-10-15']);
		expect(state.step4.mockPeriods).toEqual({ mock1: [[8], [5, 6, 7, 8]] });
		await expect.element(popover).not.toBeInTheDocument();
		const bar = page
			.getByTestId('wizard.step-5-calendar')
			.getByRole('button', { name: 'Edit G9 Mock 1' });
		await expect.element(bar).toMatchTextContent('P1–7 / P1–4');
	});
});
