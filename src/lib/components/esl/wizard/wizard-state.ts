/**
 * Wizard shell state and its sessionStorage round-trip (ticket #218, spec #215).
 *
 * State shape lives here. Gate logic delegates to the `wizard-adapter`
 * (candidate deepening). Storage adapter delegates to the same adapter.
 *
 * Steps own their content; this module owns state, storage, and gates via
 * seams. Only `WizardState` itself is reactive; every write goes through
 * the shell's `update()`, so one place decides when the session copy is
 * refreshed.
 */

import {
	defaultEndDate,
	defaultStartDate,
	schoolYearForTerm,
	suggestSemester,
	type ExamSlot,
	type Term
} from './wizard-dates';
import { isEslEventTarget, type EslEventTarget } from '$convex/shared/esl_events';
import { isEslRoomLimit } from '$convex/shared/esl_rooms';
import { ESL_PERIOD_NUMBERS } from '$convex/shared/esl_timetable';

export type WizardStepNumber = 1 | 2 | 3 | 4 | 5;

/** The three placed G9 mock slots (two consecutive days each). */
export type G9MockSlot = 'mock1' | 'mock2' | 'mock3';

/**
 * What the shell is hosting: `create` walks a new semester with sequential
 * gating and session resume; `edit` opens a loaded semester (initialState),
 * keeps every step freely navigable, and never touches sessionStorage until
 * a successful save clears it.
 */
export type WizardMode = 'create' | 'edit';

/**
 * Versioned key so a shape change starts a fresh wizard instead of feeding
 * an old payload into a new parser.
 */
export const WIZARD_STORAGE_KEY = 'hwis:esl-wizard';
export const WIZARD_STATE_VERSION = 2;

/** The three storage calls the wizard needs — `window.sessionStorage` fits. */
export type WizardStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** What a step panel gets handed when it renders. */
export interface WizardStepApi {
	state: WizardState;
	step: WizardStepNumber;
	/** Create walks a new semester; edit reconciles a loaded one (Step 5). */
	mode?: WizardMode;
	/**
	 * Apply a change to the wizard state and persist it. Steps never
	 * mutate `state` directly — going through here is what keeps the
	 * sessionStorage copy and the screen in step.
	 */
	update: (mutate: (draft: WizardState) => void) => void;
	/**
	 * Edit mode only: disarm the unsaved-changes guards after a save landed.
	 * Without it the success redirect back to the semester list would be
	 * vetoed by the guard, because the state still differs from what the
	 * loader recovered. A no-op in create mode.
	 */
	markSaved?: () => void;
}

export interface WizardOffDay {
	date: string;
	name: string;
}

export interface WizardExamRange {
	label: ExamSlot;
	dates: string[];
}

/** Step 1 — term, school year and the first day of school. */
export interface WizardStep1State {
	term: Term | null;
	schoolYear: string | null;
	startDate: string | null;
	/** Highest generated ESL room letter, required for S1. */
	eslRoomLimit: 'D' | 'E' | 'F' | 'G' | null;
	/** Custom rooms for the school year, edited from S1 setup. */
	eslCustomRooms: string[];
}

/** Step 2 — term boundary plus the imported holiday off days. */
export interface WizardStep2State {
	endDate: string | null;
	offDays: WizardOffDay[];
	holidaysImported: boolean;
}

/** Step 3 — the three exam ranges (Exam 1/2 = 2 class days, Final = 3). */
export interface WizardStep3State {
	exams: WizardExamRange[];
}

/** Step 4 — School and ESL event rows (ticket #222, seed starters #229). */
export interface WizardStep4State {
	/** Single-date school events (date or null). */
	singles: {
		anniv: string | null;
		makeup: string | null;
		sports: string | null;
		grad: string | null;
		/** BBQ afternoon (S1 only starter, folded from the seed #229). */
		bbq: string | null;
	};
	/** Two-consecutive-weekday school events (G9 Mocks and S2 G8 Field Trip). */
	pairs: {
		mock1: string[] | null;
		mock2: string[] | null;
		mock3: string[] | null;
		g8FieldTrip: string[] | null;
	};
	/** Ranged ESL reminder events (arrays of class-day dates). */
	ranges: {
		q1: string[] | null;
		q2: string[] | null;
		q3: string[] | null;
		q4: string[] | null;
		q5: string[] | null;
		q6: string[] | null;
		pd1: string[] | null;
		pd2: string[] | null;
		pd3: string[] | null;
		rd1: string[] | null;
		rd2: string[] | null;
		rd3: string[] | null;
		pcheck: string[] | null;
		wcheck: string[] | null;
	};
	/** Sports Day on/off (default true). */
	sportsOn: boolean;
	/** Optional current-semester choices; missing legacy values infer from their saved dates. */
	annivOn?: boolean;
	bbqOn?: boolean;
	g8FieldTripOn?: boolean;
	/** Optional per-day surviving G9 mock class periods (day 1, day 2), omitted when unset. */
	mockPeriods?: Partial<Record<G9MockSlot, [number[], number[]]>>;
	/**
	 * Named extra no-school days (folded from the seed #229): spring-break
	 * ranges (expanded per calendar day at save), ad-hoc days off, and
	 * explicit lunar fallbacks when the gov import has no row. Lunar
	 * auto-resolution stays with the Step 2 gov import. Optional — the
	 * Step 4 gate never requires entries here.
	 */
	extras: WizardExtraOff[];
}

/**
 * One named extra no-school entry: a single day when `end` is null, else
 * the inclusive range expanded per calendar day at save.
 */
export interface WizardExtraOff {
	id: string;
	name: string;
	start: string;
	end: string | null;
}

/**
 * Step 5 — preview & save state.
 * Stores custom events created by the admin and inline edits to any event.
 */
export interface WizardCustomEvent {
	id: string; // client-generated temp ID (e.g., "custom-1")
	type: 'meeting' | 'banner';
	// Meeting-specific fields
	date?: string;
	target?: EslEventTarget;
	subType?: 'partial' | 'no_class' | 'task';
	note?: string;
	/** Periods that still meet, for partial-day events (#293). */
	classPeriods?: number[];
	// Banner-specific fields
	startDate?: string;
	endDate?: string;
	bannerText?: string;
}

export interface WizardEventEdit {
	eventKey: string; // e.g., "step1:startDate", "step2:offDays:0", "step3:exams:Exam 1:0", "step4:school:anniv", "custom:custom-1"
	date?: string;
	note?: string;
	endDate?: string; // for banner range
	classPeriods?: number[];
	target?: EslEventTarget; // custom events only — programmed rows keep their fixed targets
}

/** Step 5 state: custom events and inline edits. */

export interface WizardStep5State {
	customEvents: WizardCustomEvent[];
	eventEdits: WizardEventEdit[];
	/** Edit mode: loaded DB row IDs keyed by preview event key (for explicit delete). */
	loadedEventIds?: Record<string, string[]>;
	/** Edit mode: DB row IDs explicitly marked for deletion on save. */
	deletedEventIds?: string[];
}

export interface WizardState {
	/** The step on screen — persisted so a refresh lands where the admin left off. */
	currentStep: WizardStepNumber;
	/** Create flow only: dates are staged until the admin confirms the combined date dialog. */
	setupDatesConfirmed?: boolean;
	/** Optional semester ID when editing an existing semester (set after Step 5 save). */
	semesterId: string | null;
	step1: WizardStep1State;
	step2: WizardStep2State;
	step3: WizardStep3State;
	step4: WizardStep4State;
	step5: WizardStep5State;
}

/**
 * A fresh wizard, seeded with the suggested term, the school year derived for
 * that term, and default start/end dates.
 */
export function createInitialWizardState(today: string): WizardState {
	const suggestion = suggestSemester(today);
	const schoolYear = schoolYearForTerm(suggestion.term, today);
	return {
		currentStep: 1,
		setupDatesConfirmed: false,
		semesterId: null,
		step1: {
			term: suggestion.term,
			schoolYear,
			startDate: defaultStartDate(suggestion.term, schoolYear),
			eslRoomLimit: null,
			eslCustomRooms: []
		},
		step2: {
			endDate: defaultEndDate(suggestion.term, schoolYear),
			offDays: [],
			holidaysImported: false
		},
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
			sportsOn: true,
			annivOn: false,
			bbqOn: false,
			g8FieldTripOn: suggestion.term === 'S2',
			extras: []
		},
		step5: {
			customEvents: [],
			eventEdits: []
		}
	};
}

interface WizardEnvelope {
	version: number;
	state: WizardState;
}

/** The exact payload a state serializes to — the storage comparison unit. */
export function serializeWizardState(state: WizardState): string {
	const envelope: WizardEnvelope = { version: WIZARD_STATE_VERSION, state };
	return JSON.stringify(envelope);
}

export function writeWizardState(storage: WizardStorage | null, state: WizardState): void {
	if (storage === null) return;
	try {
		storage.setItem(WIZARD_STORAGE_KEY, serializeWizardState(state));
	} catch {
		// Private browsing or a full quota: the wizard keeps working in memory.
	}
}

export function clearWizardState(storage: WizardStorage | null): void {
	if (storage === null) return;
	try {
		storage.removeItem(WIZARD_STORAGE_KEY);
	} catch {
		// Nothing to discard if the store refuses the call.
	}
}

/**
 * Read the stored wizard. Never throws and never returns a half-parsed
 * state: an unusable payload (absent, unparseable, foreign version, wrong
 * shapes) yields the seeded state with `resumed: false`, and each field that
 * is missing or junk falls back to its seeded default while the rest of the
 * payload survives.
 */
export function readWizardState(
	storage: WizardStorage | null,
	today: string
): { state: WizardState; resumed: boolean } {
	const seeded = createInitialWizardState(today);
	if (storage === null) return { state: seeded, resumed: false };

	let raw: string | null = null;
	try {
		raw = storage.getItem(WIZARD_STORAGE_KEY);
	} catch {
		return { state: seeded, resumed: false };
	}
	if (raw === null || raw === '') return { state: seeded, resumed: false };

	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch {
		return { state: seeded, resumed: false };
	}
	if (!isRecord(parsed) || parsed.version !== WIZARD_STATE_VERSION) {
		return { state: seeded, resumed: false };
	}

	const restored = parseWizardState(parsed.state, seeded);
	if (restored === null) return { state: seeded, resumed: false };
	return { state: restored, resumed: true };
}

function parseWizardState(raw: unknown, seeded: WizardState): WizardState | null {
	if (!isRecord(raw)) return null;
	const step1 = parseStep1(raw.step1, seeded.step1);
	return {
		currentStep: parseStepNumber(raw.currentStep) ?? seeded.currentStep,
		setupDatesConfirmed:
			typeof raw.setupDatesConfirmed === 'boolean'
				? raw.setupDatesConfirmed
				: seeded.setupDatesConfirmed,
		semesterId: typeof raw.semesterId === 'string' ? raw.semesterId : seeded.semesterId,
		step1,
		step2: parseStep2(raw.step2, seeded.step2),
		step3: parseStep3(raw.step3, seeded.step3),
		step4: parseStep4(raw.step4, seeded.step4, step1.term),
		step5: parseStep5(raw.step5, seeded.step5)
	};
}

function parseStepNumber(value: unknown): WizardStepNumber | null {
	return value === 1 || value === 2 || value === 3 || value === 4 || value === 5 ? value : null;
}

function parseStep1(raw: unknown, seeded: WizardStep1State): WizardStep1State {
	if (!isRecord(raw)) return seeded;
	const roomLimit = isEslRoomLimit(raw.eslRoomLimit) ? raw.eslRoomLimit : null;
	const customRooms = Array.isArray(raw.eslCustomRooms)
		? raw.eslCustomRooms.filter((room): room is string => typeof room === 'string')
		: seeded.eslCustomRooms;
	return {
		term: raw.term === 'S1' || raw.term === 'S2' ? raw.term : seeded.term,
		schoolYear: isSchoolYear(raw.schoolYear) ? raw.schoolYear : seeded.schoolYear,
		startDate: parseDate(raw.startDate) ?? seeded.startDate,
		eslRoomLimit: roomLimit,
		eslCustomRooms: customRooms
	};
}

function parseStep2(raw: unknown, seeded: WizardStep2State): WizardStep2State {
	if (!isRecord(raw)) return seeded;
	const offDays = Array.isArray(raw.offDays)
		? raw.offDays.flatMap((day): WizardOffDay[] => {
				if (!isRecord(day)) return [];
				const date = parseDate(day.date);
				if (date === null || typeof day.name !== 'string') return [];
				return [{ date, name: day.name }];
			})
		: seeded.offDays;
	return {
		endDate: parseDate(raw.endDate) ?? seeded.endDate,
		offDays,
		holidaysImported:
			typeof raw.holidaysImported === 'boolean' ? raw.holidaysImported : seeded.holidaysImported
	};
}

function parseStep3(raw: unknown, seeded: WizardStep3State): WizardStep3State {
	if (!isRecord(raw) || !Array.isArray(raw.exams)) return seeded;
	const exams = raw.exams.flatMap((exam): WizardExamRange[] => {
		if (
			!isRecord(exam) ||
			(exam.label !== 'Exam 1' && exam.label !== 'Exam 2' && exam.label !== 'Final')
		) {
			return [];
		}
		const dates = Array.isArray(exam.dates)
			? exam.dates.flatMap((date): string[] => {
					const parsedDate = parseDate(date);
					return parsedDate === null ? [] : [parsedDate];
				})
			: [];
		if (dates.length === 0) return [];
		return [{ label: exam.label, dates }];
	});
	return { exams };
}

function parseStep5(raw: unknown, seeded: WizardStep5State): WizardStep5State {
	if (!isRecord(raw)) return seeded;
	const customEvents = Array.isArray(raw.customEvents)
		? raw.customEvents.flatMap((event): WizardCustomEvent[] => {
				if (!isRecord(event)) return [];
				if (event.type !== 'meeting' && event.type !== 'banner') return [];
				const id = typeof event.id === 'string' ? event.id : `custom-${Date.now()}`;
				if (event.type === 'meeting') {
					return [
						{
							id,
							type: 'meeting',
							date: parseDate(event.date) ?? undefined,
							target:
								typeof event.target === 'string' && isEslEventTarget(event.target)
									? event.target
									: undefined,
							subType:
								typeof event.subType === 'string' &&
								['partial', 'no_class', 'task'].includes(event.subType)
									? (event.subType as 'partial' | 'no_class' | 'task')
									: undefined,
							note: typeof event.note === 'string' ? event.note : undefined,
							classPeriods: Array.isArray(event.classPeriods)
								? event.classPeriods.filter((p): p is number => typeof p === 'number')
								: undefined
						}
					];
				} else {
					return [
						{
							id,
							type: 'banner',
							startDate: parseDate(event.startDate) ?? undefined,
							endDate: parseDate(event.endDate) ?? undefined,
							bannerText: typeof event.bannerText === 'string' ? event.bannerText : undefined,
							note: typeof event.note === 'string' ? event.note : undefined,
							target:
								typeof event.target === 'string' && isEslEventTarget(event.target)
									? event.target
									: undefined
						}
					];
				}
			})
		: seeded.customEvents;
	const eventEdits = Array.isArray(raw.eventEdits)
		? raw.eventEdits.flatMap((edit): WizardEventEdit[] => {
				if (!isRecord(edit)) return [];
				const eventKey = typeof edit.eventKey === 'string' ? edit.eventKey : '';
				if (!eventKey) return [];
				return [
					{
						eventKey,
						date: parseDate(edit.date) ?? undefined,
						note: typeof edit.note === 'string' ? edit.note : undefined,
						endDate: parseDate(edit.endDate) ?? undefined,
						classPeriods: Array.isArray(edit.classPeriods)
							? edit.classPeriods.filter((p): p is number => typeof p === 'number')
							: undefined,
						target:
							typeof edit.target === 'string' && isEslEventTarget(edit.target)
								? edit.target
								: undefined
					}
				];
			})
		: seeded.eventEdits;
	let loadedEventIds: Record<string, string[]> | undefined;
	if (isRecord(raw.loadedEventIds)) {
		const parsed: Record<string, string[]> = {};
		for (const [key, value] of Object.entries(raw.loadedEventIds)) {
			if (!Array.isArray(value)) continue;
			const ids = value.filter((id): id is string => typeof id === 'string' && id !== '');
			if (ids.length > 0) parsed[key] = ids;
		}
		if (Object.keys(parsed).length > 0) loadedEventIds = parsed;
	}
	const rawDeleted = Array.isArray(raw.deletedEventIds)
		? raw.deletedEventIds.filter((id): id is string => typeof id === 'string' && id !== '')
		: [];
	const deletedEventIds = rawDeleted.length > 0 ? rawDeleted : undefined;
	return {
		customEvents,
		eventEdits,
		...(loadedEventIds === undefined ? {} : { loadedEventIds }),
		...(deletedEventIds === undefined ? {} : { deletedEventIds })
	};
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null;
}

function isSchoolYear(value: unknown): value is string {
	return typeof value === 'string' && /^\d{4}-\d{4}$/.test(value);
}

function parseDate(value: unknown): string | null {
	return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
}

function parseStep4(raw: unknown, seeded: WizardStep4State, term: Term | null): WizardStep4State {
	if (!isRecord(raw)) return seeded;
	const singles = isRecord(raw.singles)
		? {
				anniv: parseDate(raw.singles.anniv) ?? seeded.singles.anniv,
				makeup: parseDate(raw.singles.makeup) ?? seeded.singles.makeup,
				sports: parseDate(raw.singles.sports) ?? seeded.singles.sports,
				grad: parseDate(raw.singles.grad) ?? seeded.singles.grad,
				bbq: parseDate(raw.singles.bbq) ?? seeded.singles.bbq
			}
		: seeded.singles;
	const pairs = isRecord(raw.pairs)
		? {
				mock1: parseDateArray(raw.pairs.mock1) ?? seeded.pairs.mock1,
				mock2: parseDateArray(raw.pairs.mock2) ?? seeded.pairs.mock2,
				mock3: parseDateArray(raw.pairs.mock3) ?? seeded.pairs.mock3,
				g8FieldTrip: parseDateArray(raw.pairs.g8FieldTrip) ?? seeded.pairs.g8FieldTrip
			}
		: seeded.pairs;
	const ranges = isRecord(raw.ranges)
		? {
				q1: parseDateArray(raw.ranges.q1) ?? seeded.ranges.q1,
				q2: parseDateArray(raw.ranges.q2) ?? seeded.ranges.q2,
				q3: parseDateArray(raw.ranges.q3) ?? seeded.ranges.q3,
				q4: parseDateArray(raw.ranges.q4) ?? seeded.ranges.q4,
				q5: parseDateArray(raw.ranges.q5) ?? seeded.ranges.q5,
				q6: parseDateArray(raw.ranges.q6) ?? seeded.ranges.q6,
				pd1: parseDateArray(raw.ranges.pd1) ?? seeded.ranges.pd1,
				pd2: parseDateArray(raw.ranges.pd2) ?? seeded.ranges.pd2,
				pd3: parseDateArray(raw.ranges.pd3) ?? seeded.ranges.pd3,
				rd1: parseDateArray(raw.ranges.rd1) ?? seeded.ranges.rd1,
				rd2: parseDateArray(raw.ranges.rd2) ?? seeded.ranges.rd2,
				rd3: parseDateArray(raw.ranges.rd3) ?? seeded.ranges.rd3,
				pcheck: parseDateArray(raw.ranges.pcheck) ?? seeded.ranges.pcheck,
				wcheck: parseDateArray(raw.ranges.wcheck) ?? seeded.ranges.wcheck
			}
		: seeded.ranges;
	const sportsOn = typeof raw.sportsOn === 'boolean' ? raw.sportsOn : seeded.sportsOn;
	const annivOn = typeof raw.annivOn === 'boolean' ? raw.annivOn : singles.anniv !== null;
	const bbqOn = typeof raw.bbqOn === 'boolean' ? raw.bbqOn : singles.bbq !== null;
	const g8FieldTripOn =
		typeof raw.g8FieldTripOn === 'boolean'
			? raw.g8FieldTripOn
			: pairs.g8FieldTrip !== null || term === 'S2';
	const extras = Array.isArray(raw.extras)
		? raw.extras.flatMap((e): WizardExtraOff[] => {
				if (!isRecord(e)) return [];
				const name = typeof e.name === 'string' ? e.name : '';
				if (name === '') return [];
				const start = parseDate(e.start);
				if (start === null) return [];
				const end = e.end !== undefined ? parseDate(e.end) : null;
				if (e.end !== undefined && end === null) return [];
				return [{ id: typeof e.id === 'string' ? e.id : `extra-${Date.now()}`, name, start, end }];
			})
		: seeded.extras;
	const mockPeriods = parseMockPeriods(raw.mockPeriods, pairs);
	return {
		singles,
		pairs,
		ranges,
		sportsOn,
		annivOn,
		bbqOn,
		g8FieldTripOn,
		extras,
		...(mockPeriods === undefined ? {} : { mockPeriods })
	};
}

function parseMockPeriods(
	raw: unknown,
	pairs: WizardStep4State['pairs']
): WizardStep4State['mockPeriods'] {
	if (!isRecord(raw)) return undefined;
	const parsed: Partial<Record<G9MockSlot, [number[], number[]]>> = {};
	for (const slot of ['mock1', 'mock2', 'mock3'] as const) {
		if (pairs[slot] === null) continue;
		const entry = raw[slot];
		if (!Array.isArray(entry) || entry.length !== 2) continue;
		const day1 = parseMockDayPeriods(entry[0]);
		const day2 = parseMockDayPeriods(entry[1]);
		if (day1 === null || day2 === null) continue;
		parsed[slot] = [day1, day2];
	}
	return Object.keys(parsed).length > 0 ? parsed : undefined;
}

function parseMockDayPeriods(value: unknown): number[] | null {
	if (!Array.isArray(value) || !value.every((p): p is number => typeof p === 'number')) {
		return null;
	}
	const unique = ESL_PERIOD_NUMBERS.filter((period) => value.includes(period));
	if (unique.length >= ESL_PERIOD_NUMBERS.length) return null;
	return unique;
}

function parseDateArray(value: unknown): string[] | null {
	if (!Array.isArray(value)) return null;
	const dates = value.flatMap((d): string[] => {
		const parsed = parseDate(d);
		return parsed === null ? [] : [parsed];
	});
	return dates.length > 0 ? dates : null;
}
