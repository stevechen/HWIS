import { page } from 'vite-plus/test/browser';
import { describe, it, expect, vi, beforeEach } from 'vite-plus/test';
import { render } from 'vitest-browser-svelte';
import type { ScheduleDayRow } from '$convex/shared/esl_schedule_join';
import TeacherCalendar from '$src/routes/esl/schedule/calendar/TeacherCalendar.svelte';
import { buildCalendarFragments } from '$src/routes/esl/schedule/calendar/calendar-weeks';

vi.mock('convex-svelte', () => ({
	useQuery: vi.fn(() => ({ data: [], isLoading: false, error: null })),
	useConvexClient: vi.fn(() => ({
		mutation: vi.fn().mockResolvedValue(undefined),
		query: vi.fn().mockResolvedValue({})
	}))
}));

const CLASSES = [
	{
		id: 'class_clil',
		name: 'G7 Elementary 1 CLIL',
		short: 'G7 Ele 1',
		type: 'CLIL',
		room: 'ESL C',
		headcount: 25
	},
	{
		id: 'class_comm',
		name: 'G7 Elementary 1 Comm',
		short: 'G7 Ele 1',
		type: 'Comm',
		room: 'ESL D',
		headcount: 24
	}
];

function row(overrides: Partial<ScheduleDayRow> & { date: string }): ScheduleDayRow {
	return {
		weekday: 'Monday',
		classId: 'class_clil',
		type: 'CLIL',
		cohortGrade: 7,
		period: 6,
		status: 'teaching',
		cause: null,
		badges: [],
		dues: [],
		count: null,
		...overrides
	} as ScheduleDayRow;
}

/**
 * Two school weeks plus a month-crossing pair, as independent literals (not
 * computed the way the component does): week 1 holds Mon/Wed/Fri meetings,
 * week 2 holds the collapsed due plus an exam, week 5 straddles Sep–Oct.
 */
const ROWS: ScheduleDayRow[] = [
	row({
		date: '2025-09-01',
		weekday: 'Monday',
		count: { position: 1, total: 5, label: 'Exam 1' }
	}),
	row({
		date: '2025-09-03',
		weekday: 'Wednesday',
		period: 3,
		count: { position: 2, total: 5, label: 'Exam 1' }
	}),
	row({
		date: '2025-09-05',
		weekday: 'Friday',
		period: 4,
		status: 'off',
		cause: 'Moon Festival',
		// Off rows still carry the previous class day's count; the calendar
		// must hide it since an off day doesn't count toward the exam.
		count: { position: 2, total: 5, label: 'Exam 1' }
	}),
	row({
		date: '2025-09-08',
		weekday: 'Monday',
		count: { position: 3, total: 5, label: 'Exam 1' },
		badges: ['due window 2025-09-01–2025-09-08'],
		dues: [
			{
				title: 'Passport 1 due',
				type: 'reminder',
				reminderKind: 'passport',
				isBanner: true,
				windowStart: '2025-09-01',
				windowEnd: '2025-09-08'
			}
		]
	}),
	row({
		date: '2025-09-10',
		weekday: 'Wednesday',
		period: 3,
		status: 'exam',
		cause: 'Exam 1',
		count: { position: 1, total: 1, label: 'Exam 1' }
	}),
	row({
		date: '2025-09-29',
		weekday: 'Monday',
		count: { position: 4, total: 5, label: 'Exam 1' }
	}),
	row({ date: '2025-10-01', weekday: 'Wednesday', period: 3 }),
	// A later week starting fresh in November: the previous row ends in
	// October, so the November strip renders between the rows.
	row({ date: '2025-11-04', weekday: 'Tuesday', period: 5 })
];

/** Wednesday 2025-09-03: Monday is past, Friday is next. */
const TODAY = '2025-09-03';

function renderCalendar(overrides: Record<string, unknown> = {}) {
	const { fragments, nextDate } = buildCalendarFragments({
		rows: ROWS,
		semesterStart: '2025-08-31',
		today: TODAY
	});
	const onSelectClass = vi.fn();
	const onSaveNote = vi.fn();
	const { unmount } = render(TeacherCalendar, {
		props: {
			classes: CLASSES,
			selectedClassId: 'class_clil',
			today: TODAY,
			fragments,
			nextDate,
			notes: { '2025-09-01': 'Finished U1 L3.' },
			onSelectClass,
			onSaveNote,
			...overrides
		}
	});
	return { onSelectClass, onSaveNote, unmount };
}

describe('teacher calendar', () => {
	const scrollIntoViewMock = vi.fn();

	beforeEach(() => {
		vi.clearAllMocks();
		scrollIntoViewMock.mockReset();
		vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(scrollIntoViewMock);
	});

	it('lands on the current week on mount', async () => {
		renderCalendar();

		await expect.element(page.getByTestId('teacher-calendar.week-2')).toBeInTheDocument();
		expect(scrollIntoViewMock).toHaveBeenCalled();
	});

	it('titles the class with headcount and room readouts', async () => {
		renderCalendar();

		await expect.element(page.getByRole('heading', { name: /G7 Ele 1 CLIL/ })).toBeInTheDocument();
		await expect.element(page.getByText('25', { exact: true })).toBeInTheDocument();
		await expect.element(page.getByText('ESL C', { exact: true })).toBeInTheDocument();
	});

	it('keeps headcount and room outside the class menu trigger', async () => {
		renderCalendar();

		await expect
			.element(page.getByRole('button', { name: 'G7 Ele 1 CLIL', exact: true }))
			.toBeInTheDocument();
	});

	it('opens the class menu from the title and switches class on choice', async () => {
		const { onSelectClass } = renderCalendar();

		await page.getByRole('button', { name: /G7 Ele 1 CLIL/ }).click();
		await expect.element(page.getByRole('menu', { name: 'Classes' })).toBeInTheDocument();
		await expect
			.element(page.getByRole('menuitemradio', { name: /G7 Ele 1 Comm/ }))
			.toBeInTheDocument();

		await page.getByRole('menuitemradio', { name: /G7 Ele 1 Comm/ }).click();
		expect(onSelectClass).toHaveBeenCalledWith('class_comm');
	});

	it('orders the class menu by grade, level, then class number', async () => {
		const g8 = {
			...CLASSES[0],
			id: 'class_g8',
			name: 'G8 Advanced 1 CLIL',
			short: 'G8 Adv. 1'
		};
		const g10 = { ...CLASSES[0], id: 'class_h10', name: 'H101A', short: 'H101A', type: 'H10A' };
		renderCalendar({ classes: [g10, CLASSES[1], g8, CLASSES[0]] });

		await page.getByRole('button', { name: /G7 Ele 1/ }).click();
		const items = page.getByRole('menuitemradio');
		await expect.element(items.nth(0)).toMatchTextContent('G7 Ele 1 CLIL');
		await expect.element(items.nth(1)).toMatchTextContent('G7 Ele 1 Comm');
		await expect.element(items.nth(2)).toMatchTextContent('G8 Adv. 1 CLIL');
		await expect.element(items.nth(3)).toMatchTextContent('H101A');
	});

	it('renders one card per meeting date with slash dates (weekdays in header)', async () => {
		renderCalendar();

		await expect.element(page.getByTestId('teacher-calendar.card-2025-09-01')).toBeInTheDocument();
		await expect.element(page.getByTestId('teacher-calendar.card-2025-09-10')).toBeInTheDocument();
		await expect.element(page.getByText('Sep 1', { exact: true })).toBeInTheDocument();
		await expect.element(page.getByText('10', { exact: true })).toBeInTheDocument();
	});

	it('greys cancelled meetings with their cause', async () => {
		renderCalendar();

		const card = page.getByTestId('teacher-calendar.card-2025-09-05');
		await expect.element(card.getByText('🎉 Off')).toBeInTheDocument();
		// cause is hidden for off days since chip already indicates Off
		await expect.element(card.getByText('Moon Festival')).not.toBeInTheDocument();
		// and the count-up is hidden too: an off day doesn't count toward the exam
		await expect.element(card.getByText('2 of 5')).not.toBeInTheDocument();
	});

	it('right-aligns Class k of n count-ups on teaching cards, none on exams', async () => {
		renderCalendar();

		await expect.element(page.getByText('1 of 5')).toBeInTheDocument();
		const examCard = page.getByTestId('teacher-calendar.card-2025-09-10');
		await expect.element(examCard.getByText('Exam 1', { exact: true })).toBeInTheDocument();
		await expect.element(examCard.getByText('1 of 1')).not.toBeInTheDocument();
	});

	it('marks oral-exam meetings without count-up', async () => {
		const oralRows = [
			row({
				date: '2025-09-08',
				weekday: 'Monday',
				status: 'oral_exam',
				cause: 'Oral exam ahead of Exam 1',
				badges: ['oral ahead of Exam 1'],
				count: { position: 3, total: 5, label: 'Exam 1' }
			})
		];
		const { fragments, nextDate } = buildCalendarFragments({
			rows: oralRows,
			semesterStart: '2025-08-31',
			today: TODAY
		});
		await render(TeacherCalendar, {
			props: {
				classes: CLASSES,
				selectedClassId: 'class_clil',
				today: TODAY,
				fragments,
				nextDate,
				notes: {},
				onSelectClass: vi.fn(),
				onSaveNote: vi.fn()
			}
		});

		const card = page.getByTestId('teacher-calendar.card-2025-09-08');
		await expect.element(card.getByText('Oral Exam', { exact: true })).toBeInTheDocument();
		await expect.element(card.getByText('3 of 5')).not.toBeInTheDocument();
	});

	it('spans range banners across the week row with the window', async () => {
		renderCalendar();

		await expect.element(page.getByText(/Passport 1 due/)).toBeInTheDocument();
		await expect.element(page.getByText(/9\/01.*9\/08/)).toBeInTheDocument();
	});

	it('marks Today and Next while hatching past cards', async () => {
		renderCalendar();

		const todayCard = page.getByTestId('teacher-calendar.card-2025-09-03');
		// Today's date renders in the highlighted gradient month+day pill.
		await expect.element(todayCard.getByText('Sep 3', { exact: true })).toBeInTheDocument();
		const nextCard = page.getByTestId('teacher-calendar.card-2025-09-05');
		await expect.element(nextCard.getByText('Next →')).toBeInTheDocument();
		await expect.element(page.getByTestId('teacher-calendar.past-2025-09-01')).toBeInTheDocument();
		await expect
			.element(page.getByTestId('teacher-calendar.past-2025-09-03'))
			.not.toBeInTheDocument();
	});

	it('marks month transitions with month pills and boundary dividers', async () => {
		renderCalendar();

		const octCard = page.getByTestId('teacher-calendar.card-2025-10-01');
		await expect.element(octCard.getByText('Oct 1', { exact: true })).toBeInTheDocument();
		await expect.element(octCard).toHaveClass(/month-boundary-top/);

		const novCard = page.getByTestId('teacher-calendar.card-2025-11-04');
		await expect.element(novCard.getByText('Nov 4', { exact: true })).toBeInTheDocument();
	});

	it('keeps note triggers on teaching cards only — off days have none', async () => {
		renderCalendar();

		const editButton = page.getByRole('button', { name: 'Edit note for 2025-09-01' });
		await expect.element(editButton).toBeInTheDocument();
		await expect.element(editButton).toMatchTextContent('Finished U1 L3.');
		await expect
			.element(page.getByRole('button', { name: /(Edit|Add lesson) note for 2025-09-05/ }))
			.not.toBeInTheDocument();
	});

	it('drops the note trigger on no-class days too', async () => {
		const noClassRows = [
			{
				...row({
					date: '2025-09-08',
					count: { position: 3, total: 5, label: 'Exam 1' }
				}),
				status: 'no_class' as const,
				cause: 'Assembly'
			}
		];
		const { fragments, nextDate } = buildCalendarFragments({
			rows: noClassRows,
			semesterStart: '2025-08-31',
			today: TODAY
		});
		await render(TeacherCalendar, {
			props: {
				classes: CLASSES,
				selectedClassId: 'class_clil',
				today: TODAY,
				fragments,
				nextDate,
				notes: {},
				onSelectClass: vi.fn(),
				onSaveNote: vi.fn()
			}
		});

		await expect
			.element(page.getByRole('button', { name: /(Edit|Add lesson) note for 2025-09-08/ }))
			.not.toBeInTheDocument();
	});

	it('shows partial days as a No-class chip with the note as description', async () => {
		const partialRows = [
			row({
				date: '2025-09-08',
				weekday: 'Monday',
				status: 'partial' as const,
				cause: 'BBQ from 12:00',
				count: { position: 3, total: 5, label: 'Exam 1' }
			})
		];
		const { fragments, nextDate } = buildCalendarFragments({
			rows: partialRows,
			semesterStart: '2025-08-31',
			today: TODAY
		});
		await render(TeacherCalendar, {
			props: {
				classes: CLASSES,
				selectedClassId: 'class_clil',
				today: TODAY,
				fragments,
				nextDate,
				notes: {},
				onSelectClass: vi.fn(),
				onSaveNote: vi.fn()
			}
		});

		const card = page.getByTestId('teacher-calendar.card-2025-09-08');
		await expect.element(card.getByText('No-class', { exact: true })).toBeInTheDocument();
		await expect.element(card.getByText('BBQ from 12:00')).toBeInTheDocument();
		// Partial days still teach, so the note trigger stays.
		await expect
			.element(page.getByRole('button', { name: 'Add lesson note for 2025-09-08' }))
			.toBeInTheDocument();
	});

	it('shows an Add lesson note button on teaching cards without a note', async () => {
		renderCalendar();

		await expect
			.element(page.getByRole('button', { name: 'Add lesson note for 2025-09-03' }))
			.toBeInTheDocument();
	});

	it('keeps the note trigger on exam cards too', async () => {
		renderCalendar();

		await expect
			.element(page.getByRole('button', { name: 'Add lesson note for 2025-09-10' }))
			.toBeInTheDocument();
	});

	it('opens the lesson note dialog and saves through the save seam', async () => {
		const { onSaveNote } = renderCalendar();

		await page.getByRole('button', { name: 'Add lesson note for 2025-09-03' }).click();
		const dialog = page.getByRole('dialog');
		await expect.element(dialog).toBeInTheDocument();
		await expect.element(dialog).toMatchTextContent('Lesson Note');

		const editor = dialog.element().querySelector<HTMLElement>('.tiptap');
		expect(editor).not.toBeNull();
		editor!.focus();
		editor!.innerHTML = '<p>Start L4, bring cards.</p>';
		editor!.dispatchEvent(new InputEvent('input', { bubbles: true }));

		await dialog.getByRole('button', { name: 'Save Note' }).click();
		await vi.waitFor(() =>
			expect(onSaveNote).toHaveBeenCalledWith('2025-09-03', 'Start L4, bring cards.')
		);
	});

	it('returns to the current week from the Today button', async () => {
		renderCalendar();

		scrollIntoViewMock.mockClear();
		await page.getByRole('button', { name: '● Today' }).click();
		expect(scrollIntoViewMock).toHaveBeenCalled();
	});

	it('labels the class button as upcoming when no class is on', async () => {
		renderCalendar();

		await expect.element(page.getByRole('button', { name: 'Upcoming Class' })).toBeInTheDocument();
	});

	it('degrades to add-note buttons when no notes loaded yet', async () => {
		renderCalendar({ notes: {} });

		await expect
			.element(page.getByRole('button', { name: 'Add lesson note for 2025-09-01' }))
			.toBeInTheDocument();
		await expect
			.element(page.getByRole('button', { name: 'Edit note for 2025-09-01' }))
			.not.toBeInTheDocument();
	});

	it('links to the selected class Classroom view and skips auto-jump when deep-linked', async () => {
		const view1 = renderCalendar({ selectedClassId: 'class_clil', skipInitialAutoJump: true });
		await expect
			.element(page.getByTestId('teacher-calendar.open-classroom'))
			.toHaveAttribute('href', '/esl/classroom/class_clil');
		await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
		view1.unmount();

		renderCalendar({
			selectedClassId: 'class_comm',
			allRows: ROWS,
			skipInitialAutoJump: true
		});
		await expect
			.element(page.getByTestId('teacher-calendar.open-classroom'))
			.toHaveAttribute('href', '/esl/classroom/class_comm');
		await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
	});
});
