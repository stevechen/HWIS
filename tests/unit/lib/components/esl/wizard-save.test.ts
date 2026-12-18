import { describe, it, expect } from 'vite-plus/test';
import { buildPreviewRows, buildSavePayload } from '$lib/components/esl/wizard/wizard-save';
import type { WizardState } from '$lib/components/esl/wizard/wizard-state';

/**
 * Save/preview mapping for Step 5 (ticket #223). Every expectation is a
 * hand-worked literal — titles, targets and kinds come from the backend
 * validators (`shared/esl`), never recomputed through the builder.
 */
function s1State(): WizardState {
	return {
		currentStep: 5,
		semesterId: null,
		step1: {
			term: 'S1',
			schoolYear: '2026-2027',
			startDate: '2026-08-31',
			eslRoomLimit: null,
			eslCustomRooms: []
		},
		step2: {
			endDate: '2027-01-20',
			offDays: [{ date: '2026-11-10', name: 'National Day' }],
			holidaysImported: true
		},
		step3: {
			exams: [
				{ label: 'Exam 1', dates: ['2026-11-02', '2026-11-03'] },
				{ label: 'Exam 2', dates: ['2026-12-07', '2026-12-08'] },
				{ label: 'Final', dates: ['2027-01-18', '2027-01-19', '2027-01-20'] }
			]
		},
		step4: {
			singles: { anniv: null, makeup: null, sports: '2026-10-07', grad: null, bbq: null },
			pairs: { mock1: ['2026-10-12', '2026-10-13'], mock2: null, mock3: null, g8FieldTrip: null },
			ranges: {
				q1: ['2026-10-05', '2026-10-06', '2026-10-07'],
				q2: null,
				q3: null,
				q4: null,
				q5: null,
				q6: null,
				pd1: ['2026-10-05', '2026-10-06', '2026-10-07'],
				pd2: null,
				pd3: null,
				rd1: null,
				rd2: null,
				rd3: null,
				pcheck: ['2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08'],
				wcheck: null
			},
			sportsOn: true,
			extras: []
		},
		step5: { customEvents: [], eventEdits: [] }
	};
}

describe('buildPreviewRows', () => {
	it('shows start, off days and one row per exam label', () => {
		const rows = buildPreviewRows(s1State());
		const byKey = new Map(rows.map((row) => [row.key, row]));

		expect(byKey.get('step1:startDate')).toMatchObject({
			type: 'partial',
			title: 'Start of school',
			date: '2026-08-31',
			target: 'all',
			classPeriods: [3, 4, 5, 6, 7, 8]
		});
		expect(byKey.get('step2:offDays:0')).toMatchObject({
			type: 'no_school',
			title: '🎉 National Day',
			date: '2026-11-10',
			note: 'National Day'
		});
		expect(byKey.get('step3:exams:Exam 1')).toMatchObject({
			type: 'exam',
			title: 'Exam 1',
			date: '2026-11-02',
			endDate: '2026-11-03'
		});
		expect(byKey.get('step3:exams:Final')).toMatchObject({
			title: 'Final',
			date: '2027-01-18',
			endDate: '2027-01-20'
		});
	});

	it('maps school rows to canonical titles and targets', () => {
		const rows = buildPreviewRows(s1State());
		const byKey = new Map(rows.map((row) => [row.key, row]));

		expect(byKey.get('step4:singles:sports')).toMatchObject({
			type: 'no_class',
			title: 'Sports Day',
			target: 'all',
			date: '2026-10-07'
		});
		expect(byKey.get('step4:pairs:mock1')).toMatchObject({
			type: 'g9_mock',
			title: 'G9 Mock 1',
			target: 'G9',
			date: '2026-10-12',
			endDate: '2026-10-13'
		});
		// S1 has no Anniversary pair and no Graduation.
		expect(byKey.has('step4:singles:anniv')).toBe(false);
		expect(byKey.has('step4:singles:grad')).toBe(false);
		// Unset rows never render.
		expect(byKey.has('step4:ranges:q2')).toBe(false);
	});

	it('turning off Anniversary also omits its paired makeup day', () => {
		const state = s1State();
		state.step4.singles.anniv = '2026-11-16';
		state.step4.singles.makeup = '2026-11-17';
		state.step4.annivOn = false;

		const rows = buildPreviewRows(state);
		expect(rows.some((row) => row.key === 'step4:singles:anniv')).toBe(false);
		expect(rows.some((row) => row.key === 'step4:singles:makeup')).toBe(false);
		expect(buildSavePayload(state).singles.anniv).toBe(null);
	});

	it('maps S2 G8 Field Trip to a multi-day or single-day G8 no_class row and omits it in S1 or when off', () => {
		const s2 = s1State();
		s2.step1.term = 'S2';
		s2.step4.g8FieldTripOn = true;
		s2.step4.pairs.g8FieldTrip = ['2027-04-14', '2027-04-15', '2027-04-16'];

		const rows = buildPreviewRows(s2);
		expect(rows.find((row) => row.key === 'step4:pairs:g8FieldTrip')).toMatchObject({
			type: 'no_class',
			title: 'G8 Field Trip',
			note: 'G8 Field Trip',
			target: 'G8',
			date: '2027-04-14',
			endDate: '2027-04-16'
		});
		expect(buildSavePayload(s2).pairs.g8FieldTrip).toEqual([
			'2027-04-14',
			'2027-04-15',
			'2027-04-16'
		]);

		// Single-day duration also maps cleanly without endDate.
		s2.step4.pairs.g8FieldTrip = ['2027-04-14'];
		const singleRow = buildPreviewRows(s2).find((row) => row.key === 'step4:pairs:g8FieldTrip');
		expect(singleRow).toMatchObject({ date: '2027-04-14', target: 'G8' });
		expect(singleRow?.endDate).toBeUndefined();
		expect(buildSavePayload(s2).pairs.g8FieldTrip).toEqual(['2027-04-14']);

		// Unchecked in S2 omits it from preview and payload.
		s2.step4.g8FieldTripOn = false;
		expect(buildPreviewRows(s2).some((row) => row.key === 'step4:pairs:g8FieldTrip')).toBe(false);
		expect(buildSavePayload(s2).pairs.g8FieldTrip).toBeNull();

		// S1 always omits G8 Field Trip even if dates were staged.
		const s1 = s1State();
		s1.step4.g8FieldTripOn = true;
		s1.step4.pairs.g8FieldTrip = ['2026-10-14', '2026-10-15', '2026-10-16'];
		expect(buildPreviewRows(s1).some((row) => row.key === 'step4:pairs:g8FieldTrip')).toBe(false);
		expect(buildSavePayload(s1).pairs.g8FieldTrip).toBeNull();
	});

	it('maps reminder rows to locked kinds, targets and display titles', () => {
		const rows = buildPreviewRows(s1State());
		const byKey = new Map(rows.map((row) => [row.key, row]));

		expect(byKey.get('step4:ranges:q1')).toMatchObject({
			type: 'reminder',
			reminderKind: 'quiz',
			target: 'CLIL',
			title: 'Quiz 1'
		});
		expect(byKey.get('step4:ranges:pd1')).toMatchObject({
			reminderKind: 'passport',
			target: 'Comm',
			title: 'Passport Due 1'
		});
		expect(byKey.get('step4:ranges:pcheck')).toMatchObject({
			reminderKind: 'passport_check',
			target: 'Comm',
			title: 'Passport Check',
			date: '2027-01-04',
			endDate: '2027-01-08'
		});
	});

	it('applies a single-date edit directly', () => {
		const state = s1State();
		state.step5.eventEdits = [{ eventKey: 'step4:singles:sports', date: '2026-10-14' }];
		const rows = buildPreviewRows(state);
		expect(rows.find((row) => row.key === 'step4:singles:sports')).toMatchObject({
			date: '2026-10-14'
		});
	});

	it('shifts a range edit preserving shape', () => {
		const state = s1State();
		state.step5.eventEdits = [{ eventKey: 'step4:ranges:q1', date: '2026-10-12' }];
		const rows = buildPreviewRows(state);
		const quiz = rows.find((row) => row.key === 'step4:ranges:q1');
		expect(quiz).toMatchObject({ date: '2026-10-12', endDate: '2026-10-14' });
	});

	it('re-anchors an exam date edit by re-fanning', () => {
		const state = s1State();
		state.step5.eventEdits = [{ eventKey: 'step3:exams:Exam 1', date: '2026-10-05' }];
		const rows = buildPreviewRows(state);
		const exam = rows.find((row) => row.key === 'step3:exams:Exam 1');
		// 2 class days from Mon Oct 5, skipping nothing in range.
		expect(exam).toMatchObject({ date: '2026-10-05', endDate: '2026-10-06' });
	});
});

describe('buildSavePayload', () => {
	it('passes semester fields, slices and customs through with edits applied', () => {
		const state = s1State();
		state.step5.customEvents = [
			{
				id: 'custom-1',
				type: 'banner',
				startDate: '2026-09-14',
				endDate: '2026-09-18',
				bannerText: 'Club week'
			}
		];
		const payload = buildSavePayload(state, 'tag-1');

		expect(payload).toMatchObject({
			year: '2026-2027',
			term: 'S1',
			startDate: '2026-08-31',
			e2eTag: 'tag-1'
		});
		// Exam labels pass through unmapped (the backend maps Final).
		expect(payload.exams).toEqual([
			{ label: 'Exam 1', dates: ['2026-11-02', '2026-11-03'] },
			{ label: 'Exam 2', dates: ['2026-12-07', '2026-12-08'] },
			{ label: 'Final', dates: ['2027-01-18', '2027-01-19', '2027-01-20'] }
		]);
		expect(payload.singles.sports).toBe('2026-10-07');
		expect(payload.pairs.mock1).toEqual(['2026-10-12', '2026-10-13']);
		expect(payload.ranges.q1).toEqual(['2026-10-05', '2026-10-06', '2026-10-07']);
		expect(payload.customs).toHaveLength(1);
	});

	it('omits e2eTag when not given and honours a start-date edit', () => {
		const state = s1State();
		state.step5.eventEdits = [{ eventKey: 'step1:startDate', date: '2026-09-01' }];
		const payload = buildSavePayload(state);

		expect(payload.e2eTag).toBeUndefined();
		expect(payload.startDate).toBe('2026-09-01');
	});

	it('re-anchors an edited exam at save time', () => {
		const state = s1State();
		state.step5.eventEdits = [{ eventKey: 'step3:exams:Exam 1', date: '2026-10-19' }];
		const payload = buildSavePayload(state);

		expect(payload.exams[0]).toEqual({
			label: 'Exam 1',
			dates: ['2026-10-19', '2026-10-20']
		});
	});

	it('refuses re-anchoring an exam directly onto an existing reminder window', () => {
		const state = s1State();
		state.step5.eventEdits = [{ eventKey: 'step3:exams:Exam 1', date: '2026-10-05' }];
		expect(() => buildSavePayload(state)).toThrow(/Quiz 1 window crosses 2026-10-05/);
	});

	it('lets a reminder window step over an off day', () => {
		const state = s1State();
		// Spans Tue Nov 10 (National Day off) to reach its third class.
		state.step4.ranges.q1 = ['2026-11-09', '2026-11-10', '2026-11-11'];
		const payload = buildSavePayload(state);
		expect(payload.ranges.q1).toEqual(['2026-11-09', '2026-11-10', '2026-11-11']);
	});

	it('accepts a quiz window that steps over an observed holiday', () => {
		const state = s1State();
		state.step2.offDays = [{ date: '2026-10-09', name: 'National Day (observed)' }];
		// Friday Oct 9 is off, so the window reaches Mon Oct 12 for its third class.
		state.step4.ranges.q2 = ['2026-10-05', '2026-10-07', '2026-10-12'];
		const payload = buildSavePayload(state);
		expect(payload.ranges.q2).toEqual(['2026-10-05', '2026-10-07', '2026-10-12']);
	});

	it('refuses a reminder window straddling an exam', () => {
		const state = s1State();
		// Exam 1 runs Nov 2–3.
		state.step4.ranges.q1 = ['2026-10-30', '2026-11-02', '2026-11-04'];
		expect(() => buildSavePayload(state)).toThrow(/Quiz 1 window crosses 2026-11-02/);
	});

	it('refuses a reminder window starting on an off day', () => {
		const state = s1State();
		state.step4.ranges.q1 = ['2026-11-10', '2026-11-11', '2026-11-12'];
		expect(() => buildSavePayload(state)).toThrow(/Quiz 1 window crosses 2026-11-10/);
	});

	it('accepts windows clear of off days', () => {
		const state = s1State();
		state.step4.ranges.q1 = ['2026-11-04', '2026-11-05', '2026-11-06'];
		const payload = buildSavePayload(state);
		expect(payload.ranges.q1).toEqual(['2026-11-04', '2026-11-05', '2026-11-06']);
	});
});

describe('G9 mock per-day periods', () => {
	it('forwards dayClassPeriods onto the mock preview row', () => {
		const state = s1State();
		state.step4.mockPeriods = { mock1: [[8], [5, 6, 7, 8]] };

		const row = buildPreviewRows(state).find((candidate) => candidate.key === 'step4:pairs:mock1');
		expect(row).toMatchObject({
			type: 'g9_mock',
			dayClassPeriods: [[8], [5, 6, 7, 8]]
		});
	});

	it('keeps dayClassPeriods when a mock date edit shifts the pair', () => {
		const state = s1State();
		state.step4.mockPeriods = { mock1: [[8], [5, 6, 7, 8]] };
		state.step5.eventEdits = [{ eventKey: 'step4:pairs:mock1', date: '2026-10-15' }];

		const row = buildPreviewRows(state).find((candidate) => candidate.key === 'step4:pairs:mock1');
		expect(row).toMatchObject({
			date: '2026-10-15',
			endDate: '2026-10-16',
			dayClassPeriods: [[8], [5, 6, 7, 8]]
		});
	});

	it('includes mockPeriods on the save payload only for placed mocks with periods', () => {
		const state = s1State();
		state.step4.mockPeriods = {
			mock1: [[8], [5, 6, 7, 8]],
			// mock2 is unplaced, so its periods do not belong on the payload.
			mock2: [[], [5, 6, 7, 8]]
		};

		const payload = buildSavePayload(state);
		expect(payload.mockPeriods).toEqual({ mock1: [[8], [5, 6, 7, 8]] });
	});

	it('omits mockPeriods when no placed mock has per-day periods', () => {
		const payload = buildSavePayload(s1State());
		expect('mockPeriods' in payload).toBe(false);
	});
});

describe('buildSavePayload #290 classPeriods', () => {
	it('carries edit classPeriods into customs payload', () => {
		const state = s1State();
		state.step5.customEvents = [
			{
				id: 'c1',
				type: 'meeting',
				date: '2026-10-05',
				target: 'all',
				subType: 'partial',
				note: 'N',
				classPeriods: [2, 3, 4]
			}
		];
		state.step5.eventEdits = [{ eventKey: 'custom:c1', classPeriods: [1, 2, 3] }];
		const payload = buildSavePayload(state);
		expect(payload.customs[0].classPeriods).toEqual([1, 2, 3]);
	});

	it('preserves original classPeriods when edit has none', () => {
		const state = s1State();
		state.step5.customEvents = [
			{
				id: 'c1',
				type: 'meeting',
				date: '2026-10-05',
				target: 'all',
				subType: 'partial',
				note: 'N',
				classPeriods: [3, 4]
			}
		];
		state.step5.eventEdits = [];
		const payload = buildSavePayload(state);
		expect(payload.customs[0].classPeriods).toEqual([3, 4]);
	});

	it('applies inline endDate edits identically across buildPreviewRows and buildSavePayload', () => {
		const state = s1State();
		state.step4.ranges.q1 = ['2026-10-05', '2026-10-07', '2026-10-09'];
		state.step4.pairs.mock1 = ['2026-10-15', '2026-10-16'];
		state.step5.eventEdits = [
			{ eventKey: 'step4:ranges:q1', endDate: '2026-10-12' },
			{ eventKey: 'step4:pairs:mock1', endDate: '2026-10-19' }
		];

		const preview = buildPreviewRows(state);
		const payload = buildSavePayload(state);

		const q1Preview = preview.find((row) => row.key === 'step4:ranges:q1');
		expect(q1Preview?.date).toBe('2026-10-05');
		expect(q1Preview?.endDate).toBe('2026-10-12');
		expect(payload.ranges.q1).toEqual(['2026-10-05', '2026-10-07', '2026-10-12']);

		const mockPreview = preview.find((row) => row.key === 'step4:pairs:mock1');
		expect(mockPreview?.date).toBe('2026-10-15');
		expect(mockPreview?.endDate).toBe('2026-10-19');
		expect(payload.pairs.mock1).toEqual(['2026-10-15', '2026-10-19']);
	});
});
