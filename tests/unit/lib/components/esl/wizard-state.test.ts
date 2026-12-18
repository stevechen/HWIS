import { describe, it, expect } from 'vite-plus/test';
import {
	clearWizardState,
	createInitialWizardState,
	readWizardState,
	serializeWizardState,
	WIZARD_STATE_VERSION,
	WIZARD_STORAGE_KEY,
	writeWizardState,
	type WizardStorage
} from '$lib/components/esl/wizard/wizard-state';

/** The three storage calls the wizard makes — no browser globals needed. */
class MemoryStorage implements WizardStorage {
	private map = new Map<string, string>();

	getItem(key: string): string | null {
		return this.map.get(key) ?? null;
	}

	setItem(key: string, value: string): void {
		this.map.set(key, value);
	}

	removeItem(key: string): void {
		this.map.delete(key);
	}
}

// Oct 2026: `suggestSemester` says "next fall" (2027-2028) while the school
// year derived for that term is the current one (2026-2027) — the F8/F9 split
// the prototype had to fix. Aug 30 2026 is a Sunday, so the start rolls to
// Monday Aug 31; Jan 20 2027 is a Wednesday, so the end stays put.
const OCTOBER_SEED = '2026-10-15';
const OCTOBER_FRESH = {
	currentStep: 1,
	setupDatesConfirmed: false,
	semesterId: null,
	step1: {
		term: 'S1',
		schoolYear: '2026-2027',
		startDate: '2026-08-31',
		eslRoomLimit: null,
		eslCustomRooms: []
	},
	step2: { endDate: '2027-01-20', offDays: [], holidaysImported: false },
	step3: { exams: [] },
	step4: {
		singles: { anniv: null, makeup: null, sports: null, grad: null, bbq: null },
		pairs: { mock1: null, mock2: null, mock3: null, g8FieldTrip: null },
		ranges: {
			q1: null,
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
		annivOn: false,
		bbqOn: false,
		sportsOn: true,
		g8FieldTripOn: false,
		extras: []
	},
	step5: { customEvents: [], eventEdits: [] }
};

describe('wizardState', () => {
	describe('seeded defaults', () => {
		it('opens on step 1 with the suggested term and its derived window', () => {
			expect(createInitialWizardState(OCTOBER_SEED)).toEqual(OCTOBER_FRESH);
		});

		it('seeds an S2 spring window when today falls in the spring half', () => {
			const state = createInitialWizardState('2026-03-10');
			expect(state.step1).toEqual({
				term: 'S2',
				schoolYear: '2025-2026',
				startDate: '2026-02-11',
				eslRoomLimit: null,
				eslCustomRooms: []
			});
			expect(state.step2.endDate).toBe('2026-06-30');
			expect(state.step4.g8FieldTripOn).toBe(true);
			expect(state.step4.pairs.g8FieldTrip).toBeNull();
		});
	});

	describe('sessionStorage persistence', () => {
		it('round-trips a half-finished wizard', () => {
			const storage = new MemoryStorage();
			const state = createInitialWizardState(OCTOBER_SEED);
			state.currentStep = 3;
			state.step2.offDays = [{ date: '2026-10-10', name: 'National Day' }];
			state.step2.holidaysImported = true;
			state.step3.exams = [{ label: 'Exam 1', dates: ['2026-10-05', '2026-10-06'] }];

			writeWizardState(storage, state);

			const restored = readWizardState(storage, OCTOBER_SEED);
			expect(restored.resumed).toBe(true);
			expect(restored.state).toEqual(state);
			expect(storage.getItem(WIZARD_STORAGE_KEY)).toBe(serializeWizardState(state));
			expect(serializeWizardState(state)).toContain(`"version":${WIZARD_STATE_VERSION}`);
		});

		it('starts a fresh wizard when nothing usable is stored', () => {
			expect(readWizardState(new MemoryStorage(), OCTOBER_SEED)).toEqual({
				state: OCTOBER_FRESH,
				resumed: false
			});
			expect(readWizardState(null, OCTOBER_SEED)).toEqual({ state: OCTOBER_FRESH, resumed: false });

			const broken = new MemoryStorage();
			broken.setItem(WIZARD_STORAGE_KEY, 'not json');
			expect(readWizardState(broken, OCTOBER_SEED)).toEqual({
				state: OCTOBER_FRESH,
				resumed: false
			});
		});

		it('ignores a payload written by a different shape version', () => {
			const storage = new MemoryStorage();
			storage.setItem(
				WIZARD_STORAGE_KEY,
				JSON.stringify({ version: WIZARD_STATE_VERSION + 1, state: { currentStep: 4 } })
			);

			expect(readWizardState(storage, OCTOBER_SEED)).toEqual({
				state: OCTOBER_FRESH,
				resumed: false
			});
		});

		it('fills gaps from the seeded defaults instead of failing', () => {
			const storage = new MemoryStorage();
			storage.setItem(
				WIZARD_STORAGE_KEY,
				JSON.stringify({ version: WIZARD_STATE_VERSION, state: { step1: { term: 'S2' } } })
			);

			const restored = readWizardState(storage, OCTOBER_SEED);
			expect(restored.resumed).toBe(true);
			expect(restored.state.step1.term).toBe('S2');
			expect(restored.state.step1.startDate).toBe(OCTOBER_FRESH.step1.startDate);
			expect(restored.state.step2).toEqual(OCTOBER_FRESH.step2);
			expect(restored.state.currentStep).toBe(1);
		});

		it('drops junk entries and keeps the valid ones', () => {
			const storage = new MemoryStorage();
			storage.setItem(
				WIZARD_STORAGE_KEY,
				JSON.stringify({
					version: WIZARD_STATE_VERSION,
					state: {
						currentStep: 9,
						step1: { term: 'S3', schoolYear: 'nope', startDate: '10/05' },
						step2: {
							endDate: '2027-01-20',
							offDays: [{ date: '2026-10-10' }, 'junk'],
							holidaysImported: 'yes'
						},
						step3: {
							exams: [
								{ label: 'Midterm', dates: [] },
								{ label: 'Final', dates: ['2027-01-18', 'not-a-date'] }
							]
						}
					}
				})
			);

			const { state } = readWizardState(storage, OCTOBER_SEED);
			expect(state.currentStep).toBe(1);
			expect(state.step1.term).toBe('S1');
			expect(state.step1.startDate).toBe(OCTOBER_FRESH.step1.startDate);
			expect(state.step2.offDays).toEqual([]);
			expect(state.step2.holidaysImported).toBe(false);
			expect(state.step3.exams).toEqual([{ label: 'Final', dates: ['2027-01-18'] }]);
		});

		it('survives a storage that throws', () => {
			const state = createInitialWizardState(OCTOBER_SEED);
			const hostile: WizardStorage = {
				getItem: () => null,
				setItem: () => {
					throw new Error('quota exceeded');
				},
				removeItem: () => {}
			};

			expect(() => writeWizardState(hostile, state)).not.toThrow();
			expect(() => clearWizardState(hostile)).not.toThrow();
			expect(
				readWizardState(
					{
						getItem: () => {
							throw new Error('blocked');
						},
						setItem: () => {},
						removeItem: () => {}
					},
					OCTOBER_SEED
				).resumed
			).toBe(false);
		});

		it('clears the stored payload so Cancel discards everything', () => {
			const storage = new MemoryStorage();
			writeWizardState(storage, createInitialWizardState(OCTOBER_SEED));

			clearWizardState(storage);

			expect(storage.getItem(WIZARD_STORAGE_KEY)).toBeNull();
		});

		it('round-trips per-day G9 mock periods with the mock pair', () => {
			const storage = new MemoryStorage();
			const state = createInitialWizardState(OCTOBER_SEED);
			state.step4.pairs.mock1 = ['2026-10-12', '2026-10-13'];
			state.step4.mockPeriods = { mock1: [[8], [5, 6, 7, 8]] };

			writeWizardState(storage, state);

			const restored = readWizardState(storage, OCTOBER_SEED);
			expect(restored.resumed).toBe(true);
			expect(restored.state.step4.pairs.mock1).toEqual(['2026-10-12', '2026-10-13']);
			expect(restored.state.step4.mockPeriods).toEqual({ mock1: [[8], [5, 6, 7, 8]] });
			expect(restored.state).toEqual(state);
		});

		it('sanitizes per-day G9 mock periods and omits the field when none survive', () => {
			const storage = new MemoryStorage();
			storage.setItem(
				WIZARD_STORAGE_KEY,
				JSON.stringify({
					version: WIZARD_STATE_VERSION,
					state: {
						step4: {
							pairs: {
								mock1: ['2026-10-12', '2026-10-13'],
								mock2: null,
								mock3: ['2026-10-19', '2026-10-20']
							},
							mockPeriods: {
								// Valid periods dedupe, filter and sort; invalid periods drop.
								mock1: [
									[8, 8, 3, 99, 0],
									[5, 6, 7, 8]
								],
								// Valid shape but the mock is unplaced -> omitted.
								mock2: [[1], [2, 3]],
								// Wrong tuple shape -> omitted.
								mock3: [[1], [2], [3]]
							}
						}
					}
				})
			);
			const parsed = readWizardState(storage, OCTOBER_SEED);
			expect(parsed.state.step4.mockPeriods).toEqual({
				mock1: [
					[3, 8],
					[5, 6, 7, 8]
				]
			});

			storage.setItem(
				WIZARD_STORAGE_KEY,
				JSON.stringify({
					version: WIZARD_STATE_VERSION,
					state: {
						step4: {
							pairs: { mock1: ['2026-10-12', '2026-10-13'] },
							mockPeriods: { mock1: [[1, '9'], [2]] }
						}
					}
				})
			);
			const empty = readWizardState(storage, OCTOBER_SEED);
			expect('mockPeriods' in empty.state.step4).toBe(false);

			storage.setItem(
				WIZARD_STORAGE_KEY,
				JSON.stringify({
					version: WIZARD_STATE_VERSION,
					state: {
						step4: {
							pairs: { mock1: ['2026-10-12', '2026-10-13'] },
							// All 8 surviving periods (0 mock periods) is invalid and must drop.
							mockPeriods: {
								mock1: [
									[1, 2, 3, 4, 5, 6, 7, 8],
									[5, 6, 7, 8]
								]
							}
						}
					}
				})
			);
			const rejectedAllEight = readWizardState(storage, OCTOBER_SEED);
			expect('mockPeriods' in rejectedAllEight.state.step4).toBe(false);
		});

		it('preserves valid step5 loadedEventIds and deletedEventIds and drops invalid entries', () => {
			const storage = new MemoryStorage();
			storage.setItem(
				WIZARD_STORAGE_KEY,
				JSON.stringify({
					version: WIZARD_STATE_VERSION,
					state: {
						step5: {
							customEvents: [],
							eventEdits: [],
							loadedEventIds: {
								'step4:pairs:mock1': ['evt-1', '', 42, 'evt-2'],
								'custom:custom-1': 'not-an-array',
								'step4:singles:sports': []
							},
							deletedEventIds: ['evt-1', '', null, 'evt-3']
						}
					}
				})
			);

			const restored = readWizardState(storage, OCTOBER_SEED);
			expect(restored.state.step5.loadedEventIds).toEqual({
				'step4:pairs:mock1': ['evt-1', 'evt-2']
			});
			expect(restored.state.step5.deletedEventIds).toEqual(['evt-1', 'evt-3']);
		});
	});
});
