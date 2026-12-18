import { describe, it, expect } from 'vite-plus/test';
import { buildSavePayload } from '$lib/components/esl/wizard/wizard-save';
import {
	loadWizardState,
	type WizardEventSource,
	type WizardSemesterSource
} from '$lib/components/esl/wizard/wizard-load';
import type { Term } from '$lib/components/esl/wizard/wizard-dates';
import {
	ESL_EVENT_TITLES,
	ESL_LOCKED_NOTES,
	ESL_REMINDER_TITLES,
	ESL_START_SCHOOL_CLASS_PERIODS,
	ESL_START_SCHOOL_TITLE
} from '$convex/shared/esl_events';

/**
 * Pure reverse-mapping unit tests for `loadWizardState`.
 * Full DB round-trips (`buildSavePayload` → `api.esl.wizards.saveSemester` →
 * `listBySemester` → `loadWizardState` → `updateSemester`) live in
 * `src/convex/esl/wizards.test.ts` and `src/convex/esl/wizards.reconcile.test.ts`.
 */

function semesterSource(term: Term = 'S1'): WizardSemesterSource {
	return { id: 'sem-254', year: '2026-2027', term, startDate: '2026-08-31' };
}

function row(
	input: Partial<WizardEventSource> & Pick<WizardEventSource, 'type' | 'title' | 'date'>
): WizardEventSource {
	return { id: `evt-${input.date}-${input.title}`, target: 'all', ...input };
}

function startRow(date = '2026-08-31'): WizardEventSource {
	return row({
		type: 'partial',
		title: ESL_START_SCHOOL_TITLE,
		date,
		classPeriods: [...ESL_START_SCHOOL_CLASS_PERIODS]
	});
}

describe('loadWizardState — recovery rules', () => {
	it('recovers exams from examGroup, falling back to title when absent, and re-fans around off days', () => {
		const rows = [
			startRow(),
			row({ type: 'no_school', title: 'Off', date: '2026-10-09', note: 'National Day' }),
			// Exam 1 anchored on Thu 10-08 spans Fri 10-09 (off) → Mon 10-12.
			row({ type: 'exam', title: 'Exam 1', date: '2026-10-08' }),
			row({ type: 'exam', title: 'Exam 1', date: '2026-10-12' }),
			row({ type: 'exam', title: 'Final Exam', examGroup: 'Final Exam', date: '2027-01-18' }),
			row({ type: 'exam', title: 'Final Exam', examGroup: 'Final Exam', date: '2027-01-19' }),
			row({ type: 'exam', title: 'Final Exam', examGroup: 'Final Exam', date: '2027-01-20' })
		];
		const loaded = loadWizardState(semesterSource(), rows);
		expect(loaded.state.step3.exams).toEqual([
			{ label: 'Exam 1', dates: ['2026-10-08', '2026-10-12'] },
			{ label: 'Final', dates: ['2027-01-18', '2027-01-19', '2027-01-20'] }
		]);
		expect(loaded.state.step2.endDate).toBe('2027-01-20');
	});

	it('recovers locked singles and sets sportsOn only when the locked Sports Day row exists', () => {
		const withSingles = loadWizardState(semesterSource(), [
			startRow(),
			row({
				type: 'no_class',
				title: 'No class',
				date: '2026-10-07',
				note: ESL_LOCKED_NOTES.sportsDay
			}),
			row({
				type: 'no_class',
				title: 'No class',
				date: '2026-11-12',
				note: ESL_LOCKED_NOTES.anniversary
			}),
			row({
				type: 'no_school',
				title: 'Off',
				date: '2026-11-13',
				note: ESL_LOCKED_NOTES.anniversaryMakeup
			}),
			row({
				type: 'partial',
				title: 'Partial day',
				date: '2026-09-25',
				classPeriods: [1, 2, 3, 4],
				note: ESL_LOCKED_NOTES.bbq
			}),
			row({
				type: 'no_class',
				title: 'No class',
				target: 'G9',
				date: '2027-06-11',
				note: ESL_LOCKED_NOTES.graduation
			})
		]);
		expect(withSingles.state.step4.sportsOn).toBe(true);
		expect(withSingles.state.step4.singles).toEqual({
			anniv: '2026-11-12',
			makeup: '2026-11-13',
			sports: '2026-10-07',
			grad: '2027-06-11',
			bbq: '2026-09-25'
		});

		const withoutSports = loadWizardState(semesterSource(), [startRow()]);
		expect(withoutSports.state.step4.sportsOn).toBe(false);
		expect(withoutSports.state.step4.singles.sports).toBeNull();
	});

	it('pairs adjacent G9 mock rows two at a time and ignores stray singletons', () => {
		const rows = [
			startRow(),
			row({ type: 'g9_mock', title: 'G9 Mock Exam', target: 'G9', date: '2026-10-12' }),
			row({ type: 'g9_mock', title: 'G9 Mock Exam', target: 'G9', date: '2026-10-13' }),
			row({ type: 'g9_mock', title: 'G9 Mock Exam', target: 'G9', date: '2026-10-14' }),
			row({ type: 'g9_mock', title: 'G9 Mock Exam', target: 'G9', date: '2026-10-15' }),
			// Stray unpartnered mock day is skipped safely.
			row({ type: 'g9_mock', title: 'G9 Mock Exam', target: 'G9', date: '2026-11-20' })
		];
		const loaded = loadWizardState(semesterSource(), rows);
		expect(loaded.state.step4.pairs).toEqual({
			mock1: ['2026-10-12', '2026-10-13'],
			mock2: ['2026-10-14', '2026-10-15'],
			mock3: null,
			g8FieldTrip: null
		});
	});

	it('loads per-day G9 mock classPeriods into step4.mockPeriods pairs', () => {
		const rows = [
			startRow(),
			row({
				type: 'g9_mock',
				title: 'G9 Mock Exam',
				target: 'G9',
				date: '2026-10-12',
				classPeriods: [8]
			}),
			row({
				type: 'g9_mock',
				title: 'G9 Mock Exam',
				target: 'G9',
				date: '2026-10-13',
				classPeriods: [5, 6, 7, 8]
			}),
			// Mixed: day 1 is all day (no stored classPeriods), day 2 teaches P5–P8.
			row({ type: 'g9_mock', title: 'G9 Mock Exam', target: 'G9', date: '2026-10-19' }),
			row({
				type: 'g9_mock',
				title: 'G9 Mock Exam',
				target: 'G9',
				date: '2026-10-20',
				classPeriods: [5, 6, 7, 8]
			})
		];
		const loaded = loadWizardState(semesterSource(), rows);
		expect(loaded.state.step4.pairs.mock1).toEqual(['2026-10-12', '2026-10-13']);
		expect(loaded.state.step4.pairs.mock2).toEqual(['2026-10-19', '2026-10-20']);
		expect(loaded.state.step4.mockPeriods).toEqual({
			mock1: [[8], [5, 6, 7, 8]],
			mock2: [[], [5, 6, 7, 8]]
		});
	});

	it('omits mockPeriods when every mock day is all day', () => {
		const rows = [
			startRow(),
			row({ type: 'g9_mock', title: 'G9 Mock Exam', target: 'G9', date: '2026-10-12' }),
			row({ type: 'g9_mock', title: 'G9 Mock Exam', target: 'G9', date: '2026-10-13' })
		];
		const loaded = loadWizardState(semesterSource(), rows);
		expect(loaded.state.step4.pairs.mock1).toEqual(['2026-10-12', '2026-10-13']);
		expect(loaded.state.step4.mockPeriods).toBeUndefined();
		expect('mockPeriods' in loaded.state.step4).toBe(false);
	});

	it('recovers variable-length S2 G8 Field Trip runs and leaves g8FieldTripOn false when absent', () => {
		const withThreeDayTrip = loadWizardState(semesterSource('S2'), [
			startRow('2027-02-15'),
			row({
				type: 'no_class',
				title: 'No class',
				target: 'G8',
				date: '2027-04-14',
				note: 'G8 Field Trip'
			}),
			row({
				type: 'no_class',
				title: 'No class',
				target: 'G8',
				date: '2027-04-15',
				note: 'G8 Field Trip'
			}),
			row({
				type: 'no_class',
				title: 'No class',
				target: 'G8',
				date: '2027-04-16',
				note: 'G8 Field Trip'
			})
		]);
		expect(withThreeDayTrip.state.step4.g8FieldTripOn).toBe(true);
		expect(withThreeDayTrip.state.step4.pairs.g8FieldTrip).toEqual([
			'2027-04-14',
			'2027-04-15',
			'2027-04-16'
		]);
		expect(withThreeDayTrip.state.step5.customEvents).toEqual([]);

		const withOneDayTrip = loadWizardState(semesterSource('S2'), [
			startRow('2027-02-15'),
			row({
				type: 'no_class',
				title: 'No class',
				target: 'G8',
				date: '2027-04-14',
				note: 'G8 Field Trip'
			})
		]);
		expect(withOneDayTrip.state.step4.g8FieldTripOn).toBe(true);
		expect(withOneDayTrip.state.step4.pairs.g8FieldTrip).toEqual(['2027-04-14']);

		const withoutTrip = loadWizardState(semesterSource('S2'), [startRow('2027-02-15')]);
		expect(withoutTrip.state.step4.g8FieldTripOn).toBe(false);
		expect(withoutTrip.state.step4.pairs.g8FieldTrip).toBeNull();
	});

	it('orders quiz/due windows by date and caps at the six quiz slots', () => {
		const rows = [
			startRow(),
			// Out-of-order titles: loader assigns slots q1, q2 by first-date order.
			row({
				type: 'reminder',
				reminderKind: 'quiz',
				title: 'Quiz 2',
				target: 'CLIL',
				date: '2026-09-28',
				endDate: '2026-10-02'
			}),
			row({
				type: 'reminder',
				reminderKind: 'quiz',
				title: 'Unit 3 Vocab Quiz',
				target: 'CLIL',
				date: '2026-10-19',
				endDate: '2026-10-23'
			}),
			row({
				type: 'reminder',
				reminderKind: 'passport_check',
				title: ESL_REMINDER_TITLES.passport_check,
				target: 'Comm',
				date: '2026-12-14',
				endDate: '2026-12-18'
			})
		];
		const loaded = loadWizardState(semesterSource(), rows);
		expect(loaded.state.step4.ranges.q1).toEqual(['2026-09-28', '2026-09-30', '2026-10-02']);
		expect(loaded.state.step4.ranges.q2).toEqual(['2026-10-19', '2026-10-21', '2026-10-23']);
		expect(loaded.state.step4.ranges.pcheck).toEqual([
			'2026-12-14',
			'2026-12-15',
			'2026-12-16',
			'2026-12-17',
			'2026-12-18'
		]);
	});

	it('groups multi-day named no_school runs into extras and keeps single days as offDays', () => {
		const rows = [
			startRow(),
			row({ type: 'no_school', title: 'Off', date: '2026-10-09', note: 'National Day' }),
			...['2026-12-21', '2026-12-22', '2026-12-23'].map((date) =>
				row({ type: 'no_school', title: 'Off', date, note: 'Spring festival' })
			),
			...['2027-01-11', '2027-01-12'].map((date) =>
				row({ type: 'no_school', title: 'Off', date, note: 'Spring festival' })
			)
		];
		const loaded = loadWizardState(semesterSource(), rows);
		expect(loaded.state.step2.offDays).toEqual([{ date: '2026-10-09', name: 'National Day' }]);
		expect(loaded.state.step4.extras).toEqual([
			{ id: 'extra-1', name: 'Spring festival', start: '2026-12-21', end: '2026-12-23' },
			{ id: 'extra-2', name: 'Spring festival', start: '2027-01-11', end: '2027-01-12' }
		]);
	});

	it('maps non-locked no_class/partial/task rows into custom events', () => {
		const rows = [
			startRow(),
			row({
				type: 'no_class',
				title: 'No class',
				date: '2026-10-07',
				note: 'Sports Day (rain date)'
			}),
			row({
				type: 'reminder',
				reminderKind: 'task',
				title: 'Book fair',
				date: '2026-10-12',
				endDate: '2026-10-16',
				note: 'Book fair'
			}),
			row({
				type: 'partial',
				title: 'Partial day',
				target: 'G8',
				date: '2026-10-20',
				classPeriods: [1, 2, 3],
				note: 'Field trip'
			})
		];
		const loaded = loadWizardState(semesterSource(), rows);
		expect(loaded.state.step4.sportsOn).toBe(false);
		expect(loaded.state.step5.customEvents).toEqual([
			{ id: 'custom-1', type: 'meeting', date: '2026-10-07', note: 'Sports Day (rain date)' },
			{
				id: 'custom-2',
				type: 'banner',
				startDate: '2026-10-12',
				endDate: '2026-10-16',
				bannerText: 'Book fair'
			},
			{
				id: 'custom-3',
				type: 'meeting',
				date: '2026-10-20',
				subType: 'partial',
				note: 'Field trip',
				classPeriods: [1, 2, 3],
				target: 'G8'
			}
		]);
	});

	it('records loadedEventIds using _id with id fallback only for deletable loaded events', () => {
		const rows: WizardEventSource[] = [
			startRow(),
			row({
				_id: 'convex-off-1',
				type: 'no_school',
				title: 'Off',
				date: '2026-10-09',
				note: 'National Day'
			}),
			row({ _id: 'convex-exam-1', type: 'exam', title: 'Exam 1', date: '2026-11-02' }),
			row({ _id: 'convex-exam-2', type: 'exam', title: 'Exam 1', date: '2026-11-03' }),
			row({
				_id: 'convex-q1',
				type: 'reminder',
				reminderKind: 'quiz',
				title: 'Quiz 1',
				target: 'CLIL',
				date: '2026-09-28',
				endDate: '2026-10-02'
			}),
			row({
				_id: 'convex-anniv',
				type: 'no_class',
				title: 'No class',
				date: '2026-11-12',
				note: ESL_LOCKED_NOTES.anniversary
			}),
			row({
				id: 'fallback-makeup',
				type: 'no_school',
				title: 'Off',
				date: '2026-11-13',
				note: ESL_LOCKED_NOTES.anniversaryMakeup
			}),
			row({
				_id: 'convex-sports',
				type: 'no_class',
				title: 'No class',
				date: '2026-10-07',
				note: ESL_LOCKED_NOTES.sportsDay
			}),
			row({
				_id: 'convex-bbq',
				type: 'partial',
				title: 'Partial day',
				date: '2026-09-25',
				classPeriods: [1, 2, 3, 4],
				note: ESL_LOCKED_NOTES.bbq
			}),
			row({
				_id: 'convex-grad',
				type: 'no_class',
				title: 'No class',
				target: 'G9',
				date: '2027-06-11',
				note: ESL_LOCKED_NOTES.graduation
			}),
			row({
				_id: 'convex-trip-1',
				type: 'no_class',
				title: 'No class',
				target: 'G8',
				date: '2027-04-14',
				note: ESL_LOCKED_NOTES.g8FieldTrip
			}),
			row({
				_id: 'convex-trip-2',
				type: 'no_class',
				title: 'No class',
				target: 'G8',
				date: '2027-04-15',
				note: ESL_LOCKED_NOTES.g8FieldTrip
			}),
			row({
				_id: 'convex-mock1-a',
				type: 'g9_mock',
				title: 'G9 Mock Exam',
				target: 'G9',
				date: '2027-03-10'
			}),
			row({
				_id: 'convex-mock1-b',
				type: 'g9_mock',
				title: 'G9 Mock Exam',
				target: 'G9',
				date: '2027-03-11'
			}),
			row({
				id: 'fallback-mock2-a',
				type: 'g9_mock',
				title: 'G9 Mock Exam',
				target: 'G9',
				date: '2027-04-20'
			}),
			row({
				id: 'fallback-mock2-b',
				type: 'g9_mock',
				title: 'G9 Mock Exam',
				target: 'G9',
				date: '2027-04-21'
			}),
			row({
				_id: 'convex-mock3-a',
				type: 'g9_mock',
				title: 'G9 Mock Exam',
				target: 'G9',
				date: '2027-05-11'
			}),
			row({
				_id: 'convex-mock3-b',
				type: 'g9_mock',
				title: 'G9 Mock Exam',
				target: 'G9',
				date: '2027-05-12'
			}),
			row({
				_id: 'convex-custom-noclass',
				type: 'no_class',
				title: 'No class',
				date: '2027-03-03',
				note: 'Assembly'
			}),
			row({
				_id: 'convex-custom-partial',
				type: 'partial',
				title: 'Partial day',
				target: 'G7',
				date: '2027-03-17',
				classPeriods: [1, 2],
				note: 'Rehearsal'
			}),
			row({
				_id: 'convex-custom-task',
				type: 'reminder',
				reminderKind: 'task',
				title: 'Collect slips',
				date: '2027-03-24',
				note: 'Collect slips'
			}),
			row({
				id: 'fallback-custom-banner',
				type: 'reminder',
				reminderKind: 'task',
				title: 'Book fair',
				date: '2027-04-05',
				endDate: '2027-04-09',
				note: 'Book fair'
			}),
			row({
				_id: 'draft-unit-1',
				type: 'reminder',
				reminderKind: 'task',
				title: 'Unit 1',
				date: '2027-03-01',
				endDate: '2027-03-05'
			})
		];

		const loaded = loadWizardState(semesterSource('S2'), rows);
		expect(loaded.state.step5.loadedEventIds).toEqual({
			'step4:singles:anniv': ['convex-anniv'],
			'step4:singles:makeup': ['fallback-makeup'],
			'step4:singles:sports': ['convex-sports'],
			'step4:singles:bbq': ['convex-bbq'],
			'step4:pairs:g8FieldTrip': ['convex-trip-1', 'convex-trip-2'],
			'step4:pairs:mock1': ['convex-mock1-a', 'convex-mock1-b'],
			'step4:pairs:mock2': ['fallback-mock2-a', 'fallback-mock2-b'],
			'step4:pairs:mock3': ['convex-mock3-a', 'convex-mock3-b'],
			'custom:custom-1': ['convex-custom-noclass'],
			'custom:custom-2': ['convex-custom-partial'],
			'custom:custom-3': ['convex-custom-task'],
			'custom:custom-4': ['fallback-custom-banner']
		});
		expect(loaded.state.step5.loadedEventIds).not.toHaveProperty('step4:singles:grad');
		expect(loaded.state.step5.loadedEventIds).not.toHaveProperty('step3:exams:Exam 1');
		expect(loaded.state.step5.loadedEventIds).not.toHaveProperty('step4:ranges:q1');
		expect(loaded.state.step5.loadedEventIds).not.toHaveProperty('step2:offDays:0');
	});
});

describe('loadWizardState — checklist drafts', () => {
	it('consumes Unit N and Unit N Quiz Due drafts silently while keeping caption-less off days in step 2', () => {
		const rows: WizardEventSource[] = [
			startRow(),
			{
				id: 'draft-unit-1',
				type: 'reminder',
				reminderKind: 'task',
				title: 'Unit 1',
				target: 'all',
				date: '2026-09-21',
				endDate: '2026-09-25'
			},
			{
				id: 'draft-quiz-1',
				type: 'reminder',
				reminderKind: 'quiz',
				title: 'Unit 1 Quiz Due',
				target: 'CLIL',
				date: '2026-09-22',
				endDate: '2026-09-24'
			},
			{
				id: 'draft-off-1',
				type: 'no_school',
				title: ESL_EVENT_TITLES.no_school,
				target: 'all',
				date: '2026-10-26'
			},
			{
				id: 'draft-off-2',
				type: 'no_school',
				title: ESL_EVENT_TITLES.no_school,
				target: 'all',
				date: '2026-10-27'
			}
		];

		const loaded = loadWizardState(semesterSource(), rows);
		expect(loaded.state.step5.customEvents).toEqual([]);
		expect(loaded.state.step4.ranges.q1).toBeNull();
		expect(loaded.state.step4.extras).toEqual([]);
		expect(loaded.state.step2.offDays).toEqual([
			{ date: '2026-10-26', name: '' },
			{ date: '2026-10-27', name: '' }
		]);
		expect(() => buildSavePayload(loaded.state)).not.toThrow();
	});
});
