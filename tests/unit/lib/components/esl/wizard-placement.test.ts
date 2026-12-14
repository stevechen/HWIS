import { describe, it, expect } from 'vite-plus/test';
import {
	computeCursorLabelPosition,
	evaluateStep5Placement,
	step3HoverInvalidReason
} from '$lib/components/esl/wizard/wizard-placement';
import { buildPreviewRows } from '$lib/components/esl/wizard/wizard-save';
import type { WizardState } from '$lib/components/esl/wizard/wizard-state';

function makeState(): WizardState {
	return {
		currentStep: 5,
		semesterId: null,
		step1: {
			term: 'S1',
			schoolYear: '2026-2027',
			startDate: '2026-08-31',
			eslRoomLimit: 'E',
			eslCustomRooms: []
		},
		step2: {
			endDate: '2027-01-20',
			offDays: [{ date: '2026-10-09', name: 'National Day' }],
			holidaysImported: true
		},
		step3: {
			exams: [
				{ label: 'Exam 1', dates: ['2026-10-05', '2026-10-06'] },
				{ label: 'Exam 2', dates: ['2026-11-02', '2026-11-03'] },
				{ label: 'Final', dates: ['2027-01-18', '2027-01-19', '2027-01-20'] }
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
			pairs: {
				mock1: ['2026-09-14', '2026-09-15'],
				mock2: null,
				mock3: null,
				g8FieldTrip: null
			},
			ranges: {
				q1: ['2026-09-21', '2026-09-22', '2026-09-23', '2026-09-24', '2026-09-25'],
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
			customEvents: [
				{
					id: 'custom-1',
					type: 'banner',
					startDate: '2026-09-07',
					endDate: '2026-09-09',
					bannerText: 'Book Fair'
				}
			],
			eventEdits: []
		}
	};
}

describe('computeCursorLabelPosition', () => {
	it('places the pill down-right of the pointer when space permits', () => {
		expect(
			computeCursorLabelPosition({
				x: 200,
				y: 300,
				pillWidth: 140,
				pillHeight: 28,
				viewportWidth: 1280,
				viewportHeight: 800
			})
		).toEqual({ left: 216, top: 318 });
	});

	it('flips horizontally and vertically near the right and bottom viewport edges', () => {
		expect(
			computeCursorLabelPosition({
				x: 1240,
				y: 785,
				pillWidth: 160,
				pillHeight: 28,
				viewportWidth: 1280,
				viewportHeight: 800
			})
		).toEqual({ left: 1064, top: 739 });
	});

	it('clamps inside viewport margins when the viewport is narrower than the offset', () => {
		expect(
			computeCursorLabelPosition({
				x: 10,
				y: 10,
				pillWidth: 200,
				pillHeight: 28,
				viewportWidth: 180,
				viewportHeight: 60
			})
		).toEqual({ left: 8, top: 8 });
	});
});

describe('step3HoverInvalidReason', () => {
	const base = {
		activeExam: 'Exam 2' as const,
		startDate: '2026-08-31',
		endDate: '2027-01-20',
		offDates: new Set(['2026-10-09']),
		exams: [
			{ label: 'Exam 1' as const, dates: ['2026-10-05', '2026-10-06'] },
			{ label: 'Final' as const, dates: ['2027-01-18', '2027-01-19', '2027-01-20'] }
		],
		overflowStarts: ['2027-01-20'],
		orderViolationDates: ['2026-10-02']
	};

	it('returns null for a valid class day', () => {
		expect(step3HoverInvalidReason({ ...base, date: '2026-11-02' })).toBeNull();
	});

	it('returns specific short reasons for each invalid cell type', () => {
		expect(step3HoverInvalidReason({ ...base, date: '2026-08-28' })).toBe('outside semester');
		expect(step3HoverInvalidReason({ ...base, date: '2026-10-05' })).toBe('taken by Exam 1');
		expect(step3HoverInvalidReason({ ...base, date: '2026-10-09' })).toBe('off day');
		expect(step3HoverInvalidReason({ ...base, date: '2026-10-02' })).toBe('breaks exam order');
		expect(step3HoverInvalidReason({ ...base, date: '2027-01-20' })).toBe('taken by Final');
		expect(
			step3HoverInvalidReason({
				...base,
				exams: [{ label: 'Exam 1', dates: ['2026-10-05', '2026-10-06'] }],
				date: '2027-01-20'
			})
		).toBe('past semester end');
	});
});

describe('evaluateStep5Placement', () => {
	it('evaluates single school events with specific reasons', () => {
		const wizardState = makeState();
		const unifiedEvents = buildPreviewRows(wizardState);

		expect(
			evaluateStep5Placement({
				eventKey: 'step4:singles:sports',
				date: '2026-10-14',
				wizardState,
				unifiedEvents
			})
		).toEqual({ ok: true, dates: ['2026-10-14'] });

		expect(
			evaluateStep5Placement({
				eventKey: 'step4:singles:sports',
				date: '2026-10-09',
				wizardState,
				unifiedEvents
			})
		).toEqual({ ok: false, reason: 'off day' });

		expect(
			evaluateStep5Placement({
				eventKey: 'step4:singles:sports',
				date: '2026-10-05',
				wizardState,
				unifiedEvents
			})
		).toEqual({ ok: false, reason: 'exam day' });

		expect(
			evaluateStep5Placement({
				eventKey: 'step4:singles:grad',
				date: '2026-10-14',
				wizardState,
				unifiedEvents
			})
		).toEqual({ ok: false, reason: 'must be after Exam 2' });
	});

	it('evaluates paired events (G9 Mock and S2 G8 Field Trip)', () => {
		const wizardState = makeState();
		const unifiedEvents = buildPreviewRows(wizardState);

		// Valid G9 Mock 2 (2 consecutive weekdays after Mock 1)
		expect(
			evaluateStep5Placement({
				eventKey: 'step4:pairs:mock2',
				date: '2026-11-16',
				wizardState,
				unifiedEvents
			})
		).toEqual({ ok: true, dates: ['2026-11-16', '2026-11-17'] });

		// Friday start spans weekend
		expect(
			evaluateStep5Placement({
				eventKey: 'step4:pairs:mock2',
				date: '2026-11-20',
				wizardState,
				unifiedEvents
			})
		).toEqual({ ok: false, reason: 'spans weekend' });

		// Before Mock 1 breaks mock order
		expect(
			evaluateStep5Placement({
				eventKey: 'step4:pairs:mock2',
				date: '2026-09-07',
				wizardState,
				unifiedEvents
			})
		).toEqual({ ok: false, reason: 'breaks mock order' });

		// G8 Field Trip rejected in S1
		expect(
			evaluateStep5Placement({
				eventKey: 'step4:pairs:g8FieldTrip',
				date: '2026-11-16',
				wizardState,
				unifiedEvents
			})
		).toEqual({ ok: false, reason: 'S2 only' });
	});

	it('evaluates block-scoped quiz and check ranges', () => {
		const wizardState = makeState();
		const unifiedEvents = buildPreviewRows(wizardState);

		// Quiz 3 belongs in Block 2 (2026-10-07 .. 2026-11-01)
		expect(
			evaluateStep5Placement({
				eventKey: 'step4:ranges:q3',
				date: '2026-10-14',
				wizardState,
				unifiedEvents
			})
		).toEqual({
			ok: true,
			dates: ['2026-10-12', '2026-10-13', '2026-10-14', '2026-10-15', '2026-10-16']
		});

		// Clicking in Block 1 rejects with block number
		expect(
			evaluateStep5Placement({
				eventKey: 'step4:ranges:q3',
				date: '2026-09-14',
				wizardState,
				unifiedEvents
			})
		).toEqual({ ok: false, reason: 'outside Block 2' });

		// Passport Check belongs in Block 3
		expect(
			evaluateStep5Placement({
				eventKey: 'step4:ranges:pcheck',
				date: '2026-09-14',
				wizardState,
				unifiedEvents
			})
		).toEqual({ ok: false, reason: 'outside Block 3' });
	});

	it('evaluates exam moves and custom multi-day banner moves', () => {
		const wizardState = makeState();
		const unifiedEvents = buildPreviewRows(wizardState);

		expect(
			evaluateStep5Placement({
				eventKey: 'step3:exams:Exam 1',
				date: '2026-09-02',
				wizardState,
				unifiedEvents
			})
		).toEqual({ ok: true, dates: ['2026-09-02', '2026-09-03'] });

		expect(
			evaluateStep5Placement({
				eventKey: 'step3:exams:Exam 1',
				date: '2026-11-02',
				wizardState,
				unifiedEvents
			})
		).toEqual({ ok: false, reason: 'taken by Exam 2' });

		expect(
			evaluateStep5Placement({
				eventKey: 'custom:custom-1',
				date: '2026-09-14',
				wizardState,
				unifiedEvents
			})
		).toEqual({ ok: true, dates: ['2026-09-14', '2026-09-15', '2026-09-16'] });
	});
});
