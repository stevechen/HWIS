import {
	ESL_LOCKED_NOTES,
	ESL_START_SCHOOL_TITLE,
	EXAM_SEED_WEEKDAYS,
	expandExamDays,
	isChecklistDraftEvent,
	isEslEventTarget,
	type EslEventTarget,
	type EslEventType,
	type EslReminderKind
} from '$convex/shared/esl_events';
import { addDays, CLIL_CLASS_WEEKDAYS, isWeekend, weekdayOf, type Term } from './wizard-dates';
import type {
	WizardCustomEvent,
	WizardExamRange,
	WizardExtraOff,
	WizardOffDay,
	WizardState
} from './wizard-state';

/**
 * Saved semester → WizardState reverse mapping (ticket #254, spec #252).
 *
 * Folds a semester row plus its `events.listBySemester` rows back into one
 * `WizardState` for the single-screen edit wizard:
 * - exams grouped by `examGroup` (title fallback), re-fanned with `expandExamDays`;
 * - singles matched by `ESL_LOCKED_NOTES`;
 * - checklist drafts consumed silently so reconcile preserves them untouched;
 * - mock pairs paired by adjacent dates;
 * - quiz/due/check windows ordered by first date with skip-filtered interiors;
 * - contiguous multi-day no-school runs sharing a note grouped as extras;
 * - remaining task/partial/no_class rows mapped to custom events.
 */

/** The semester fields the reverse mapping reads. */
export interface WizardSemesterSource {
	/** School year `YYYY-YYYY`. */
	year: string;
	term: Term;
	startDate: string;
	/** S1 owns the year-wide room setup. */
	eslRoomLimit?: 'D' | 'E' | 'F' | 'G';
	eslCustomRooms?: string[];
	/** The real `_id`, echoed into `state.semesterId` when present. */
	id?: string;
}

/**
 * The event fields the reverse mapping reads — a structural slice of an
 * `esl_events` row, so callers can pass query results straight through.
 */
export interface WizardEventSource {
	_id?: string;
	id?: string;
	type: EslEventType;
	title: string;
	target: string;
	date: string;
	endDate?: string;
	note?: string;
	reminderKind?: EslReminderKind;
	examGroup?: string;
	classPeriods?: number[];
}

export interface WizardLoadResult {
	state: WizardState;
}

const QUIZ_SLOTS = ['q1', 'q2', 'q3', 'q4', 'q5', 'q6'] as const;
const PASSPORT_SLOTS = ['pd1', 'pd2', 'pd3'] as const;
const RECORDING_SLOTS = ['rd1', 'rd2', 'rd3'] as const;
const MOCK_SLOTS = ['mock1', 'mock2', 'mock3'] as const;

type RangeKey =
	| (typeof QUIZ_SLOTS)[number]
	| (typeof PASSPORT_SLOTS)[number]
	| (typeof RECORDING_SLOTS)[number]
	| 'pcheck'
	| 'wcheck';
type MockSlot = (typeof MOCK_SLOTS)[number];

/** Backend exam title → Step 3 slot label (`Final Exam` loads as `Final`). */
const EXAM_LABELS: Record<string, 'Exam 1' | 'Exam 2' | 'Final'> = {
	'Exam 1': 'Exam 1',
	'Exam 2': 'Exam 2',
	'Final Exam': 'Final'
};

/** The note strings singles recover from (locked at save). */
const LOCKED_SINGLE_NOTES = new Set<string>(Object.values(ESL_LOCKED_NOTES));

function isLoaderTarget(value: string): value is EslEventTarget {
	return isEslEventTarget(value);
}

/** Whether a leftover row cannot become a custom banner/meeting. */
function isInvalidCustomLeftover(row: WizardEventSource): boolean {
	if ((row.note ?? row.title).trim() === '') return true;
	return row.type !== 'reminder' && LOCKED_SINGLE_NOTES.has(row.note ?? '');
}

/**
 * The interior dates of a saved reminder window: the skip-filtered days
 * between its stored endpoints. Endpoints always survive so a hand-shaped
 * window still re-saves at its stored dates.
 */
function windowDays(
	first: string,
	last: string,
	skip: ReadonlySet<string>,
	clilOnly: boolean
): string[] {
	if (last <= first) return [first];
	const days: string[] = [];
	for (let cursor = first; cursor <= last; cursor = addDays(cursor, 1)) {
		if (isWeekend(cursor)) continue;
		if (skip.has(cursor)) continue;
		if (clilOnly && !CLIL_CLASS_WEEKDAYS.includes(weekdayOf(cursor))) continue;
		days.push(cursor);
	}
	if (days.length === 0) return [first, last];
	if (days[0] !== first) days.unshift(first);
	if (days[days.length - 1] !== last) days.push(last);
	return days;
}

/** Maximal calendar-contiguous runs of an ascending date list. */
function contiguousRuns(dates: readonly string[]): string[][] {
	const runs: string[][] = [];
	let run: string[] = [];
	for (const date of dates) {
		const prev = run[run.length - 1];
		if (prev === undefined || addDays(prev, 1) === date) {
			run.push(date);
		} else {
			runs.push(run);
			run = [date];
		}
	}
	if (run.length > 0) runs.push(run);
	return runs;
}

export function loadWizardState(
	semester: WizardSemesterSource,
	events: readonly WizardEventSource[]
): WizardLoadResult {
	const rows = [...events].sort((a, b) => a.date.localeCompare(b.date));
	const used = new Set<WizardEventSource>();
	const use = (row: WizardEventSource): void => {
		used.add(row);
	};

	const loadedEventIds: Record<string, string[]> = {};
	const recordLoadedIds = (eventKey: string, sourceRows: readonly WizardEventSource[]): void => {
		const ids = sourceRows.flatMap((row) => {
			const id = row._id ?? row.id;
			return id ? [id] : [];
		});
		if (ids.length > 0) loadedEventIds[eventKey] = ids;
	};

	const examRows = rows.filter((row) => row.type === 'exam');
	const offRows = rows.filter((row) => row.type === 'no_school');
	const noClassRows = rows.filter((row) => row.type === 'no_class');
	const partialRows = rows.filter((row) => row.type === 'partial');
	// Checklist drafts are consumed first so reconcile leaves them untouched.
	for (const row of rows.filter(isChecklistDraftEvent)) use(row);
	const reminderRows = rows.filter((row) => row.type === 'reminder' && !used.has(row));
	const mockRows = rows.filter((row) => row.type === 'g9_mock');

	// Start-of-school partial row on the semester start date is owned by step 1.
	for (const row of rows.filter(
		(row) => row.type === 'partial' && row.title === ESL_START_SCHOOL_TITLE
	)) {
		use(row);
	}

	const offDates = new Set(offRows.map((row) => row.date));
	const examDates = new Set(examRows.map((row) => row.date));
	const skipSet = new Set([...offDates, ...examDates]);

	// Step 3: exams grouped by examGroup (title fallback), re-fanned via expandExamDays.
	const examKeyOf = (row: WizardEventSource): string => row.examGroup ?? row.title;
	const examGroups = new Map<string, WizardEventSource[]>();
	for (const row of examRows) {
		const key = examKeyOf(row);
		const group = examGroups.get(key) ?? [];
		group.push(row);
		examGroups.set(key, group);
	}
	const exams: WizardExamRange[] = [];
	for (const [groupTitle, group] of examGroups) {
		const label = EXAM_LABELS[groupTitle];
		const dayCount = EXAM_SEED_WEEKDAYS[groupTitle];
		for (const row of group) use(row);
		if (label === undefined || dayCount === undefined) continue;
		const anchor = group[0]?.date;
		if (anchor === undefined) continue;
		const skip = new Set(offDates);
		for (const row of examRows) {
			if (examKeyOf(row) !== groupTitle) skip.add(row.date);
		}
		exams.push({ label, dates: expandExamDays({ startDate: anchor, dayCount, offDates: skip }) });
	}

	// Step 4 singles: matched by ESL_LOCKED_NOTES, first row wins.
	const singles: WizardState['step4']['singles'] = {
		anniv: null,
		makeup: null,
		sports: null,
		grad: null,
		bbq: null
	};
	const takeFirst = (
		pool: readonly WizardEventSource[],
		match: (row: WizardEventSource) => boolean,
		slot: keyof typeof singles
	): void => {
		const hits = pool.filter(match);
		if (hits[0] === undefined) return;
		singles[slot] = hits[0].date;
		for (const hit of hits) use(hit);
		if (slot !== 'grad') {
			recordLoadedIds(`step4:singles:${slot}`, hits);
		}
	};
	takeFirst(noClassRows, (r) => r.note === ESL_LOCKED_NOTES.anniversary, 'anniv');
	takeFirst(offRows, (r) => r.note === ESL_LOCKED_NOTES.anniversaryMakeup, 'makeup');
	takeFirst(noClassRows, (r) => r.note === ESL_LOCKED_NOTES.sportsDay, 'sports');
	takeFirst(
		noClassRows,
		(r) => r.note === ESL_LOCKED_NOTES.graduation && r.target === 'G9',
		'grad'
	);
	takeFirst(partialRows, (r) => r.note === ESL_LOCKED_NOTES.bbq, 'bbq');
	const sportsOn = singles.sports !== null;

	// Step 4 mocks + S2 G8 Field Trip: pair row-adjacent days.
	const pairs: WizardState['step4']['pairs'] = {
		mock1: null,
		mock2: null,
		mock3: null,
		g8FieldTrip: null
	};
	const g8FieldTripRows = noClassRows.filter(
		(row) => row.target === 'G8' && row.note === ESL_LOCKED_NOTES.g8FieldTrip
	);
	for (const row of g8FieldTripRows) use(row);
	if (semester.term === 'S2' && g8FieldTripRows.length > 0) {
		const firstRun = contiguousRuns(g8FieldTripRows.map((row) => row.date))[0];
		if (firstRun !== undefined && firstRun.length > 0) {
			pairs.g8FieldTrip = firstRun;
			const firstRunDates = new Set(firstRun);
			recordLoadedIds(
				'step4:pairs:g8FieldTrip',
				g8FieldTripRows.filter((row) => firstRunDates.has(row.date))
			);
		}
	}
	const g8FieldTripOn = pairs.g8FieldTrip !== null;
	const mockPeriods: NonNullable<WizardState['step4']['mockPeriods']> = {};
	let mockIndex = 0;
	for (let i = 0; i < mockRows.length;) {
		const first = mockRows[i];
		const second = mockRows[i + 1];
		const adjacent = second !== undefined && addDays(first.date, 1) === second.date;
		const slot = MOCK_SLOTS[mockIndex] as MockSlot | undefined;
		if (adjacent && second !== undefined) {
			use(first);
			use(second);
			if (slot !== undefined) {
				pairs[slot] = [first.date, second.date];
				if (first.classPeriods !== undefined || second.classPeriods !== undefined) {
					mockPeriods[slot] = [
						first.classPeriods ? [...first.classPeriods] : [],
						second.classPeriods ? [...second.classPeriods] : []
					];
				}
				recordLoadedIds(`step4:pairs:${slot}`, [first, second]);
				mockIndex += 1;
			}
			i += 2;
		} else {
			use(first);
			i += 1;
		}
	}

	// Step 4 ranges: checks (one each) + ordered quiz/due slots.
	const ranges: Record<RangeKey, string[] | null> = {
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
	};
	const loadCheck = (kind: EslReminderKind, slot: 'pcheck' | 'wcheck'): void => {
		const hits = reminderRows.filter((row) => row.reminderKind === kind);
		if (hits[0] === undefined) return;
		ranges[slot] = windowDays(hits[0].date, hits[0].endDate ?? hits[0].date, skipSet, false);
		for (const hit of hits) use(hit);
	};
	loadCheck('passport_check', 'pcheck');
	loadCheck('workbook_check', 'wcheck');

	const loadOrdinals = (slots: readonly RangeKey[], pool: WizardEventSource[]): void => {
		pool.forEach((row, index) => {
			use(row);
			const slot = slots[index];
			if (slot === undefined) return;
			ranges[slot] = windowDays(row.date, row.endDate ?? row.date, skipSet, slot.startsWith('q'));
		});
	};
	loadOrdinals(
		QUIZ_SLOTS,
		reminderRows.filter((r) => r.reminderKind === 'quiz')
	);
	loadOrdinals(
		PASSPORT_SLOTS,
		reminderRows.filter((r) => r.reminderKind === 'passport')
	);
	loadOrdinals(
		RECORDING_SLOTS,
		reminderRows.filter((r) => r.reminderKind === 'recording')
	);

	// Step 2 off days + Step 4 multi-day extras.
	const leftoverOff = offRows.filter((row) => !used.has(row));
	const offByName = new Map<string, WizardEventSource[]>();
	for (const row of leftoverOff) {
		const key = row.note ?? '';
		const group = offByName.get(key) ?? [];
		group.push(row);
		offByName.set(key, group);
	}
	const extras: WizardExtraOff[] = [];
	const offDays: WizardOffDay[] = [];
	for (const [name, group] of offByName) {
		if (name.trim() === '') {
			for (const row of group) {
				use(row);
				offDays.push({ date: row.date, name });
			}
			continue;
		}
		for (const run of contiguousRuns(group.map((row) => row.date))) {
			const start = run[0];
			const end = run[run.length - 1];
			if (start === undefined) continue;
			for (const row of group) {
				if (row.date >= start && row.date <= end) use(row);
			}
			if (run.length >= 2) {
				extras.push({ id: '', name, start, end: end === start ? null : end });
			} else {
				offDays.push({ date: start, name });
			}
		}
	}
	offDays.sort((a, b) => a.date.localeCompare(b.date));
	extras.sort((a, b) => a.start.localeCompare(b.start));
	extras.forEach((extra, index) => {
		extra.id = `extra-${index + 1}`;
	});

	// Step 5 customs: remaining task/no_class/partial rows in date order.
	const customs: WizardCustomEvent[] = [];
	const customCandidates = [
		...reminderRows.filter((row) => row.reminderKind === 'task'),
		...noClassRows,
		...partialRows
	]
		.filter((row) => !used.has(row))
		.sort((a, b) => a.date.localeCompare(b.date));
	let customIndex = 0;
	for (const row of customCandidates) {
		use(row);
		if (isInvalidCustomLeftover(row)) continue;
		const id = `custom-${++customIndex}`;
		recordLoadedIds(`custom:${id}`, [row]);
		const target = isLoaderTarget(row.target) && row.target !== 'all' ? { target: row.target } : {};
		if (row.type === 'reminder') {
			if (row.endDate !== undefined) {
				customs.push({
					id,
					type: 'banner',
					startDate: row.date,
					endDate: row.endDate,
					bannerText: row.title,
					...(row.note !== undefined && row.note !== row.title ? { note: row.note } : {}),
					...target
				});
			} else {
				customs.push({
					id,
					type: 'meeting',
					date: row.date,
					subType: 'task',
					note: row.note ?? row.title,
					...target
				});
			}
		} else {
			customs.push({
				id,
				type: 'meeting',
				date: row.date,
				...(row.type === 'partial' ? { subType: 'partial' as const } : {}),
				note: row.note ?? row.title,
				...(row.classPeriods !== undefined ? { classPeriods: row.classPeriods } : {}),
				...target
			});
		}
	}

	const derivedEndDate = examRows.reduce<string | null>(
		(max, row) => (max === null || row.date > max ? row.date : max),
		null
	);

	const state: WizardState = {
		currentStep: 5,
		semesterId: semester.id ?? null,
		step1: {
			term: semester.term,
			schoolYear: semester.year,
			startDate: semester.startDate,
			eslRoomLimit: semester.eslRoomLimit ?? null,
			eslCustomRooms: semester.eslCustomRooms ?? []
		},
		step2: { endDate: derivedEndDate, offDays, holidaysImported: false },
		step3: { exams },
		step4: {
			singles,
			pairs,
			ranges,
			sportsOn,
			g8FieldTripOn,
			extras,
			...(Object.keys(mockPeriods).length > 0 ? { mockPeriods } : {})
		},
		step5: {
			customEvents: customs,
			eventEdits: [],
			...(Object.keys(loadedEventIds).length > 0 ? { loadedEventIds } : {})
		}
	};
	return { state };
}
