import { describe, expect, it } from 'vite-plus/test';
import {
	ESL_EVENT_TITLES,
	ESL_EVENT_TYPES,
	ESL_EVENT_TYPE_LABELS,
	ESL_EXAM_TITLES,
	ESL_G9_MOCK_DEFAULT_CLASS_PERIODS,
	ESL_LOCKED_REMINDER_TARGETS,
	ESL_RANGED_EVENT_TYPES,
	ESL_REMINDER_KINDS,
	ESL_REMINDER_TITLES,
	ESL_PARTIAL_TITLES,
	ESL_START_SCHOOL_CLASS_PERIODS,
	ESL_START_SCHOOL_TITLE,
	assertEventSetExclusivity,
	assertValidEslEvent,
	assertValidEslTarget,
	assertValidEslTitle,
	classPeriodsFromMockPeriods,
	classPeriodsFromOffPeriods,
	defaultTargetForEventType,
	describeEslEventError,
	dueWindowDates,
	eslTargetsOverlap,
	eventReachesClass,
	findEventExclusivityError,
	formatCompactPeriodRanges,
	formatMockBarPeriods,
	formatMockTooltipPeriods,
	formatPeriodRanges,
	g9MockDates,
	g9MockDefaultClassPeriods,
	g9MockOffPeriods,
	isEslEventType,
	isEslReminderKind,
	isProtectedSeedEvent,
	isRangedEventType,
	lockedTargetForReminderKind,
	offPeriodsFromClassPeriods,
	type EslEventType
} from './esl_events';
import { migrateLegacyEslEvent, migrateToReminderEslEvent } from './esl_legacy_migrations';

/**
 * Ticket #216: the 7-type event union with the consolidated `reminder` type.
 * Every event row carries an explicit `title` (chip/banner text) plus a
 * separate `note` (detail line) — the two are never derived from each other.
 * Quiz/task-kind reminders take a free-text title; every other type (and
 * locked reminder kind) has a locked title.
 */
describe('esl event types v4 reminder (#216)', () => {
	it('exposes exactly the six types, with the old due-types gone', () => {
		expect([...ESL_EVENT_TYPES].sort()).toEqual(
			['exam', 'g9_mock', 'no_class', 'no_school', 'partial', 'reminder'].sort()
		);
		expect(ESL_EVENT_TYPES).not.toContain('start_school');
		expect(ESL_EVENT_TYPES).not.toContain('quiz');
		expect(ESL_EVENT_TYPES).not.toContain('passport_due');
		expect(ESL_EVENT_TYPES).not.toContain('recording_due');
		expect(ESL_EVENT_TYPES).not.toContain('task');
		expect(ESL_EVENT_TYPES).not.toContain('homework_due');
		expect(ESL_EVENT_TYPES).not.toContain('task_due');
		expect(ESL_EVENT_TYPES).not.toContain('off');
	});

	it('recognises only current types', () => {
		expect(isEslEventType('reminder')).toBe(true);
		expect(isEslEventType('no_school')).toBe(true);
		expect(isEslEventType('g9_mock')).toBe(true);
		expect(isEslEventType('quiz')).toBe(false);
		expect(isEslEventType('passport_due')).toBe(false);
		expect(isEslEventType('task')).toBe(false);
		expect(isEslEventType('homework_due')).toBe(false);
	});

	it('exposes the six reminder kinds with per-kind titles', () => {
		expect([...ESL_REMINDER_KINDS].sort()).toEqual(
			['passport', 'passport_check', 'quiz', 'recording', 'task', 'workbook_check'].sort()
		);
		expect(isEslReminderKind('quiz')).toBe(true);
		expect(isEslReminderKind('task')).toBe(true);
		expect(ESL_REMINDER_TITLES).toMatchObject({
			passport: 'Passport due',
			recording: 'Recording due',
			passport_check: 'Passport check',
			workbook_check: 'Workbook check'
		});
	});

	it('locks the ticket-specified title per type', () => {
		expect(ESL_EVENT_TITLES).toMatchObject({
			no_school: 'Off',
			no_class: 'No class',
			partial: 'No class',
			g9_mock: 'G9 Mock Exam'
		});
		expect([...ESL_EXAM_TITLES]).toEqual(['Exam 1', 'Exam 2', 'Final Exam']);
	});

	it('labels every type for the form dropdown from one shared map', () => {
		expect(ESL_EVENT_TYPE_LABELS).toMatchObject({
			reminder: 'Reminder',
			no_school: 'No school',
			no_class: 'No class',
			partial: 'Partial day',
			exam: 'Exam',
			g9_mock: 'G9 mock'
		});
		for (const type of ESL_EVENT_TYPES) {
			expect(typeof ESL_EVENT_TYPE_LABELS[type]).toBe('string');
		}
	});

	it('treats reminder as the only ranged type', () => {
		expect([...ESL_RANGED_EVENT_TYPES]).toEqual(['reminder']);
		expect(isRangedEventType('reminder')).toBe(true);
		expect(isRangedEventType('exam')).toBe(false);
		expect(isRangedEventType('no_school')).toBe(false);
		expect(isRangedEventType('g9_mock')).toBe(false);
	});

	it('requires a free-text title on quiz/task-kind reminders and nothing else', () => {
		expect(assertValidEslTitle('reminder', 'Passport Unit 3 due', 'task')).toBeNull();
		expect(assertValidEslTitle('reminder', '   ', 'task')).toMatchObject({ kind: 'emptyTitle' });
		expect(assertValidEslTitle('reminder', 'Unit 1 Quiz Due', 'quiz')).toBeNull();
		expect(assertValidEslTitle('reminder', '   ', 'quiz')).toMatchObject({ kind: 'emptyTitle' });
		const error = assertValidEslTitle('reminder', '   ', 'task');
		expect(error && describeEslEventError(error)).toMatch(/title/i);
		const quizError = assertValidEslTitle('reminder', '   ', 'quiz');
		expect(quizError && describeEslEventError(quizError)).toMatch(/quiz/i);
	});

	it('refuses a reminder without a kind', () => {
		expect(assertValidEslTitle('reminder', 'Unit 1 Quiz Due')).toMatchObject({
			kind: 'missingReminderKind'
		});
		expect(assertValidEslTarget('reminder', 'all')).toMatchObject({
			kind: 'missingReminderKind'
		});
	});

	it('accepts only the locked title per fixed type and locked reminder kind', () => {
		const cases: [EslEventType, string][] = [
			['no_school', 'Off'],
			['no_class', 'No class'],
			['g9_mock', 'G9 Mock Exam']
		];
		for (const [type, title] of cases) {
			expect(assertValidEslTitle(type, title)).toBeNull();
		}
		expect(assertValidEslTitle('reminder', 'Passport due', 'passport')).toBeNull();
		expect(assertValidEslTitle('reminder', 'Recording due', 'recording')).toBeNull();
		expect(assertValidEslTitle('reminder', 'Passport check', 'passport_check')).toBeNull();
		expect(assertValidEslTitle('reminder', 'Workbook check', 'workbook_check')).toBeNull();
		expect(assertValidEslTitle('no_school', 'Typhoon day')).toMatchObject({
			kind: 'lockedTitle'
		});
		expect(assertValidEslTitle('reminder', 'Unit 1 Quiz Due', 'quiz')).toBeNull();
		// A partial takes either ordinary title — the first day keeps its own.
		expect(ESL_PARTIAL_TITLES).toEqual(['No class', ESL_START_SCHOOL_TITLE]);
		expect(assertValidEslTitle('partial', 'No class')).toBeNull();
		expect(assertValidEslTitle('partial', ESL_START_SCHOOL_TITLE)).toBeNull();
		expect(assertValidEslTitle('partial', 'Late start')).toMatchObject({ kind: 'lockedTitle' });
		const locked = assertValidEslTitle('no_school', 'Typhoon day');
		expect(locked && describeEslEventError(locked)).toMatch(/Off/);
	});

	it('locks reminder targets per kind', () => {
		expect(lockedTargetForReminderKind('quiz')).toBe('CLIL');
		expect(lockedTargetForReminderKind('passport')).toBe('Comm');
		expect(lockedTargetForReminderKind('recording')).toBe('Comm');
		expect(lockedTargetForReminderKind('passport_check')).toBe('Comm');
		expect(lockedTargetForReminderKind('workbook_check')).toBe('CLIL');
		expect(lockedTargetForReminderKind('task')).toBeNull();
		expect(ESL_LOCKED_REMINDER_TARGETS.task).toBeNull();
		expect(defaultTargetForEventType('reminder', 'quiz')).toBe('CLIL');
		expect(defaultTargetForEventType('reminder', 'task')).toBe('all');
	});

	it('restricts exams to the three locked exam titles', () => {
		for (const title of ESL_EXAM_TITLES) {
			expect(assertValidEslTitle('exam', title)).toBeNull();
		}
		expect(assertValidEslTitle('exam', 'Final exam')).toMatchObject({ kind: 'lockedTitle' });
		expect(assertValidEslTitle('exam', 'Midterm')).toMatchObject({ kind: 'lockedTitle' });
	});

	it('still protects exams and the G9 ceremony (matched on title or note)', () => {
		expect(isProtectedSeedEvent({ type: 'exam', title: 'Exam 1' })).toBe(true);
		expect(
			isProtectedSeedEvent({
				type: 'no_class',
				title: 'No class',
				target: 'G9',
				note: 'Graduation ceremony'
			})
		).toBe(true);
		expect(isProtectedSeedEvent({ type: 'no_class', title: 'No class' })).toBe(false);
		expect(isProtectedSeedEvent({ type: 'reminder', title: 'Passport Unit 1 due' })).toBe(false);
		expect(isProtectedSeedEvent({ type: 'no_school', title: 'Off', note: 'Moon Festival' })).toBe(
			false
		);
	});
});

describe('esl legacy migration (#210, #216)', () => {
	it('unifies homework_due and task_due rows into task-kind reminders, keeping free text', () => {
		expect(migrateLegacyEslEvent({ type: 'homework_due', label: 'Workbook p.42' })).toMatchObject({
			type: 'reminder',
			reminderKind: 'task',
			title: 'Workbook p.42',
			isBanner: true
		});
		expect(migrateLegacyEslEvent({ type: 'task_due', label: 'Passport check' })).toMatchObject({
			type: 'reminder',
			reminderKind: 'task',
			title: 'Passport check'
		});
	});

	it('renames off rows to no_school with the locked title, preserving detail in note', () => {
		expect(
			migrateLegacyEslEvent({ type: 'off', label: 'Typhoon day', note: 'Stay home' })
		).toMatchObject({ type: 'no_school', title: 'Off', note: 'Typhoon day — Stay home' });
	});

	it('keeps already-locked titles untouched', () => {
		expect(migrateLegacyEslEvent({ type: 'off', label: 'Off' })).toMatchObject({
			type: 'no_school',
			title: 'Off',
			note: undefined
		});
	});

	it('canonicalises legacy exam titles onto the locked set', () => {
		expect(migrateLegacyEslEvent({ type: 'exam', label: 'Final exam' })).toMatchObject({
			type: 'exam',
			title: 'Final Exam'
		});
		expect(migrateLegacyEslEvent({ type: 'exam', label: 'Exam 1' })).toMatchObject({
			type: 'exam',
			title: 'Exam 1'
		});
	});

	it('parks unknown exam text in the note under a locked default', () => {
		expect(migrateLegacyEslEvent({ type: 'exam', label: 'Midterm' })).toMatchObject({
			type: 'exam',
			title: 'Exam 1',
			note: 'Midterm'
		});
	});

	it('returns null for unknown types', () => {
		expect(migrateLegacyEslEvent({ type: 'assembly', label: 'Gathering' })).toBeNull();
	});
});

describe('esl reminder consolidation (#216)', () => {
	it('maps v3 quiz rows to quiz-kind reminders', () => {
		expect(migrateToReminderEslEvent({ type: 'quiz', title: 'Unit 1 Quiz Due' })).toMatchObject({
			type: 'reminder',
			reminderKind: 'quiz',
			title: 'Unit 1 Quiz Due',
			isBanner: true
		});
	});

	it('maps v3 passport/recording dues to locked-kind reminders', () => {
		expect(
			migrateToReminderEslEvent({ type: 'passport_due', title: 'Passport due' })
		).toMatchObject({
			type: 'reminder',
			reminderKind: 'passport',
			title: 'Passport due',
			isBanner: true
		});
		expect(
			migrateToReminderEslEvent({ type: 'recording_due', title: 'Recording due' })
		).toMatchObject({ type: 'reminder', reminderKind: 'recording', isBanner: true });
	});

	it('maps v3 task rows to task-kind reminders keeping free text', () => {
		expect(migrateToReminderEslEvent({ type: 'task', title: 'Workbook p.42' })).toMatchObject({
			type: 'reminder',
			reminderKind: 'task',
			title: 'Workbook p.42'
		});
	});

	it('returns null for non-due types', () => {
		expect(migrateToReminderEslEvent({ type: 'exam', title: 'Exam 1' })).toBeNull();
		expect(migrateToReminderEslEvent({ type: 'reminder', title: 'Anything' })).toBeNull();
	});
});

/**
 * Ticket #217: the write rules the semester-setup wizard depends on — the
 * first day's period window, the fixed two-day G9 mock, and the due windows
 * that may never straddle an exam day.
 */
describe('esl wizard write rules (#217)', () => {
	it('carries the first day of school as a partial that starts at P3', () => {
		expect(ESL_START_SCHOOL_TITLE).toBe('Start at P3');
		expect([...ESL_START_SCHOOL_CLASS_PERIODS]).toEqual([3, 4, 5, 6, 7, 8]);
		expect(
			assertValidEslEvent({
				type: 'partial',
				date: '2025-09-01',
				classPeriods: [...ESL_START_SCHOOL_CLASS_PERIODS]
			})
		).toBeNull();
	});

	it('validates picked periods but refuses a period outside P1–P8', () => {
		expect(
			assertValidEslEvent({ type: 'partial', date: '2025-09-01', classPeriods: [1, 2] })
		).toBeNull();
		expect(
			assertValidEslEvent({ type: 'partial', date: '2025-09-01', classPeriods: [3, 9] })
		).toMatchObject({ kind: 'badPeriod', period: 9 });
	});

	it('refuses a partial with 0 or 8 periods', () => {
		expect(
			assertValidEslEvent({ type: 'partial', date: '2025-09-01', classPeriods: [] })
		).toMatchObject({ kind: 'badPeriodCount', count: 0 });
		expect(
			assertValidEslEvent({
				type: 'partial',
				date: '2025-09-01',
				classPeriods: [1, 2, 3, 4, 5, 6, 7, 8]
			})
		).toMatchObject({ kind: 'badPeriodCount', count: 8 });
		expect(
			assertValidEslEvent({
				type: 'partial',
				date: '2025-09-01',
				classPeriods: [1, 2, 3, 4, 5, 6, 7]
			})
		).toBeNull();
	});

	it('spreads a G9 mock over two consecutive single dates', () => {
		expect(g9MockDates('2025-09-05')).toEqual(['2025-09-05', '2025-09-06']);
		expect(g9MockDates('2025-12-31')).toEqual(['2025-12-31', '2026-01-01']);
	});

	it('runs a due window over teaching days, past weekends', () => {
		expect(
			dueWindowDates({ startDate: '2025-10-17', dayCount: 3, blockedDates: new Set() })
		).toEqual(['2025-10-17', '2025-10-20', '2025-10-21']);
		// A weekend click snaps forward to the first teaching day.
		expect(
			dueWindowDates({ startDate: '2025-10-18', dayCount: 2, blockedDates: new Set() })
		).toEqual(['2025-10-20', '2025-10-21']);
	});

	it('stops a due window short of a blocked day', () => {
		// Wed 10/22 is an exam day: the window ends the teaching day before it,
		// so the range never straddles one.
		expect(
			dueWindowDates({
				startDate: '2025-10-20',
				dayCount: 5,
				blockedDates: new Set(['2025-10-22'])
			})
		).toEqual(['2025-10-20', '2025-10-21']);
		// No blocked day in the way: the full five days run to Friday.
		expect(
			dueWindowDates({
				startDate: '2025-10-20',
				dayCount: 5,
				blockedDates: new Set(['2025-10-29'])
			})
		).toEqual(['2025-10-20', '2025-10-21', '2025-10-22', '2025-10-23', '2025-10-24']);
		// Past the blocked day the window fills again from the next teaching day.
		expect(
			dueWindowDates({
				startDate: '2025-10-23',
				dayCount: 5,
				blockedDates: new Set(['2025-10-22'])
			})
		).toEqual(['2025-10-23', '2025-10-24', '2025-10-27', '2025-10-28', '2025-10-29']);
	});

	it('never lets a due window straddle a blocked day', () => {
		const blocked = new Set(['2025-10-22']);
		for (const startDate of ['2025-10-17', '2025-10-20', '2025-10-21']) {
			const days = dueWindowDates({ startDate, dayCount: 5, blockedDates: blocked });
			expect(days.length).toBeGreaterThan(0);
			expect(days.every((date) => !blocked.has(date))).toBe(true);
			expect(days.every((date) => date < '2025-10-22')).toBe(true);
		}
		// A start on the blocked day itself has no room: the window is empty
		// and the caller places it on the next teaching day instead.
		expect(dueWindowDates({ startDate: '2025-10-22', dayCount: 5, blockedDates: blocked })).toEqual(
			[]
		);
	});

	it('reaches all junior high grades (G7-G9) with Junior target and excludes grade 10', () => {
		expect(eventReachesClass('Junior', 'CLIL', 7)).toBe(true);
		expect(eventReachesClass('Junior', 'Comm', 7)).toBe(true);
		expect(eventReachesClass('Junior', 'CLIL', 8)).toBe(true);
		expect(eventReachesClass('Junior', 'Comm', 8)).toBe(true);
		expect(eventReachesClass('Junior', 'G9', 9)).toBe(true);
		expect(eventReachesClass('Junior', 'H10A', 10)).toBe(false);
		expect(eventReachesClass('Junior', 'H10B', 10)).toBe(false);
	});

	it('detects overlapping vs disjoint event targets from eventReachesClass', () => {
		// Disjoint pairs
		expect(eslTargetsOverlap('Junior', 'H1')).toBe(false);
		expect(eslTargetsOverlap('G7', 'G8')).toBe(false);
		expect(eslTargetsOverlap('G7', 'G9')).toBe(false);
		expect(eslTargetsOverlap('G8', 'H1')).toBe(false);
		expect(eslTargetsOverlap('CLIL', 'Comm')).toBe(false);
		expect(eslTargetsOverlap('CLIL', 'G9')).toBe(false);
		expect(eslTargetsOverlap('Comm', 'H1')).toBe(false);

		// Overlapping pairs
		expect(eslTargetsOverlap('all', 'H1')).toBe(true);
		expect(eslTargetsOverlap('all', 'Junior')).toBe(true);
		expect(eslTargetsOverlap('Junior', 'G7')).toBe(true);
		expect(eslTargetsOverlap('Junior', 'G9')).toBe(true);
		expect(eslTargetsOverlap('Junior', 'CLIL')).toBe(true);
		expect(eslTargetsOverlap('Junior', 'Comm')).toBe(true);
		expect(eslTargetsOverlap('Comm', 'G9')).toBe(true);
		expect(eslTargetsOverlap('G7', 'CLIL')).toBe(true);
		expect(eslTargetsOverlap('H1', 'H1')).toBe(true);
	});

	it('allows disjoint partial days on the same date and refuses overlapping ones', () => {
		const juniorPartial = {
			type: 'partial' as const,
			title: 'No class',
			target: 'Junior' as const,
			date: '2026-12-16'
		};
		const seniorPartial = {
			type: 'partial' as const,
			title: 'No class',
			target: 'H1' as const,
			date: '2026-12-16'
		};
		const g7Partial = {
			type: 'partial' as const,
			title: 'No class',
			target: 'G7' as const,
			date: '2026-12-16'
		};

		expect(findEventExclusivityError(seniorPartial, [juniorPartial])).toBeNull();
		expect(() => assertEventSetExclusivity([juniorPartial, seniorPartial])).not.toThrow();

		expect(findEventExclusivityError(g7Partial, [juniorPartial])).toMatch(/overlaps/i);
		expect(() => assertEventSetExclusivity([juniorPartial, g7Partial])).toThrow(/overlaps/i);
	});

	it('converts between off periods and stored classPeriods and formats ranges compactly', () => {
		expect(offPeriodsFromClassPeriods([])).toEqual([]);
		expect(offPeriodsFromClassPeriods([4, 5, 6, 7, 8])).toEqual([1, 2, 3]);
		expect(offPeriodsFromClassPeriods([1, 5, 6, 7, 8])).toEqual([2, 3, 4]);

		expect(classPeriodsFromOffPeriods([])).toEqual([]);
		expect(classPeriodsFromOffPeriods([1, 2, 3])).toEqual([4, 5, 6, 7, 8]);
		expect(classPeriodsFromOffPeriods([2, 3, 4])).toEqual([1, 5, 6, 7, 8]);
		expect(classPeriodsFromOffPeriods([1, 2, 3, 4, 5, 6, 7, 8])).toEqual([]);

		expect(formatPeriodRanges([])).toBe('');
		expect(formatPeriodRanges([1, 2, 3])).toBe('P1–P3');
		expect(formatPeriodRanges([1, 5, 6, 7, 8])).toBe('P1, P5–P8');
		expect(formatPeriodRanges([2, 3, 4])).toBe('P2–P4');
		expect(formatPeriodRanges([5])).toBe('P5');
	});
});

describe('esl G9 mock per-period selection', () => {
	it('exposes fresh default day class periods and converts to off periods', () => {
		expect(ESL_G9_MOCK_DEFAULT_CLASS_PERIODS).toEqual([[8], [5, 6, 7, 8]]);
		expect(g9MockDefaultClassPeriods()).toEqual([[8], [5, 6, 7, 8]]);
		const fresh = g9MockDefaultClassPeriods();
		fresh[0].push(2);
		expect(g9MockDefaultClassPeriods()).toEqual([[8], [5, 6, 7, 8]]);

		expect(g9MockOffPeriods(undefined)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
		expect(g9MockOffPeriods([])).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
		expect(g9MockOffPeriods([8])).toEqual([1, 2, 3, 4, 5, 6, 7]);
		expect(g9MockOffPeriods([5, 6, 7, 8])).toEqual([1, 2, 3, 4]);
		expect(g9MockOffPeriods([1, 2, 3, 4, 5, 6, 7, 8])).toEqual([]);
	});

	it('converts picked mock periods to sorted surviving class periods', () => {
		expect(classPeriodsFromMockPeriods([])).toBeNull();
		expect(classPeriodsFromMockPeriods([9])).toBeNull();
		expect(classPeriodsFromMockPeriods([8, 8])).toEqual([1, 2, 3, 4, 5, 6, 7]);
		expect(classPeriodsFromMockPeriods([7, 2])).toEqual([1, 3, 4, 5, 6, 8]);
		expect(classPeriodsFromMockPeriods([1, 2, 3, 4, 5, 6, 7, 8])).toEqual([]);
	});

	it('formats compact period ranges and mock bar/tooltip labels', () => {
		expect(formatCompactPeriodRanges([])).toBe('');
		expect(formatCompactPeriodRanges([3])).toBe('P3');
		expect(formatCompactPeriodRanges([1, 2, 3])).toBe('P1–3');
		expect(formatCompactPeriodRanges([5, 6, 7, 8])).toBe('P5–8');
		expect(formatCompactPeriodRanges([1, 5, 6, 7, 8])).toBe('P1, P5–8');
		expect(formatCompactPeriodRanges([1, 2, 3, 4, 5, 6, 7, 8])).toBe('P1–8');

		expect(formatMockBarPeriods()).toBe('All day');
		expect(formatMockBarPeriods(ESL_G9_MOCK_DEFAULT_CLASS_PERIODS)).toBe('P1–7 / P1–4');
		expect(formatMockBarPeriods([[], [5, 6, 7, 8]])).toBe('All / P1–4');
		expect(formatMockBarPeriods([[], []])).toBe('All day');

		expect(formatMockTooltipPeriods()).toBe('Day 1: All day · Day 2: All day');
		expect(formatMockTooltipPeriods(ESL_G9_MOCK_DEFAULT_CLASS_PERIODS)).toBe(
			'Day 1: P1–P7 · Day 2: P1–P4'
		);
		expect(formatMockTooltipPeriods([[8], []])).toBe('Day 1: P1–P7 · Day 2: All day');
	});

	it('validates g9_mock classPeriods as 0..7 surviving periods', () => {
		expect(assertValidEslEvent({ type: 'g9_mock', date: '2025-09-05' })).toBeNull();
		expect(
			assertValidEslEvent({ type: 'g9_mock', date: '2025-09-05', classPeriods: [] })
		).toBeNull();
		expect(
			assertValidEslEvent({ type: 'g9_mock', date: '2025-09-05', classPeriods: [8] })
		).toBeNull();
		expect(
			assertValidEslEvent({
				type: 'g9_mock',
				date: '2025-09-05',
				classPeriods: [5, 6, 7, 8]
			})
		).toBeNull();
		expect(
			assertValidEslEvent({
				type: 'g9_mock',
				date: '2025-09-05',
				classPeriods: [1, 2, 3, 4, 5, 6, 7, 8]
			})
		).toEqual({ kind: 'badPeriodCount', count: 8, type: 'g9_mock' });
		expect(assertValidEslEvent({ type: 'g9_mock', date: '2025-09-05', classPeriods: [9] })).toEqual(
			{ kind: 'badPeriod', period: 9 }
		);

		const allDayMock = assertValidEslEvent({
			type: 'g9_mock',
			date: '2025-09-05',
			classPeriods: [1, 2, 3, 4, 5, 6, 7, 8]
		});
		expect(allDayMock && describeEslEventError(allDayMock)).toBe(
			'A G9 mock day must cover at least 1 period.'
		);
		expect(describeEslEventError({ kind: 'periodsNotAllowed', type: 'no_class' })).toMatch(
			/partial/i
		);
	});
});
