<script lang="ts">
	import { SvelteMap, SvelteSet } from 'svelte/reactivity';
	import { CalendarPlus, CornerDownRight, Filter, Move, Plus, Trash2, X } from '@lucide/svelte';
	import { goto } from '$app/navigation';
	import { useConvexClient } from 'convex-svelte';
	import { api } from '$convex/_generated/api';
	import {
		ESL_EVENT_TARGETS,
		G8_FIELD_TRIP_DEFAULT_DAYS,
		classPeriodsFromMockPeriods,
		eslTargetLabel,
		eslTargetShortLabel,
		eslTargetsOverlap,
		formatMockBarPeriods,
		formatMockTooltipPeriods,
		formatPeriodRanges,
		g8FieldTripDates,
		g8FieldTripRange,
		g9MockDates,
		g9MockDefaultClassPeriods,
		g9MockOffPeriods,
		isNoteHiddenForEventType,
		offPeriodsFromClassPeriods,
		type EslEventTarget
	} from '$convex/shared/esl_events';
	import { weekdayOfDate } from '$convex/shared/esl_dates';
	import { ESL_PERIOD_NUMBERS } from '$convex/shared/esl_timetable';
	import type { ReconcileSummary } from '$convex/shared/esl_wizard_types';
	import type { Id } from '$convex/_generated/dataModel';
	import { Button } from '$lib/components/ui/button';
	import { e2eTagFromUrl } from '$lib/e2e-tag';
	import PeriodPicker from './PeriodPicker.svelte';
	import WizardCursorLabel from './WizardCursorLabel.svelte';
	import { EVEN_QUIZ_KEYS, evenQuizDefaults, type EvenQuizKey } from './even-quiz';
	import { applyExamDerivedDefaults } from './exam-defaults';
	import {
		STEP5_TOGGLEABLE_LAYERS,
		blockBandsForSemester,
		blockForDate,
		blockSegmentsForWeek,
		dayMonthBoundary,
		eventCategory,
		eventVisual,
		formatCalendarDayLabel,
		isMultiDayEvent,
		layoutWeekBars,
		monthSegmentsForWeek,
		targetDisplayLabel,
		type Step5EventCategory,
		type WeekBlockSegment
	} from './step5-calendar';
	import { evaluateStep5Placement } from './wizard-placement';
	import {
		EXAM_SLOT_CLASS_DAYS,
		addDays,
		buildPreviewWeeks,
		collectClassDays,
		examOrderViolation,
		isWeekend,
		mondayOfWeek,
		monthRuns,
		quizWeekDates,
		schoolWeekDates,
		type ExamSlot,
		type MockOffDay,
		type PreviewWeek
	} from './wizard-dates';
	import { buildPreviewRows, buildSavePayload, type PreviewRow } from './wizard-save';
	import { formatPreviewDateRange, formatShortDate } from './wizard-blocks';
	import {
		clearWizardState,
		type G9MockSlot,
		type WizardEventEdit,
		type WizardMode,
		type WizardState
	} from './wizard-state';

	let {
		state: wizardState,
		update,
		mode = 'create',
		markSaved = () => {}
	}: {
		state: WizardState;
		update: (mutate: (draft: WizardState) => void) => void;
		/** Edit (#255): dry-run reconcile, change summary, removal confirm. */
		mode?: WizardMode;
		/** Edit (#255): disarm the shell's unsaved guard once the save lands. */
		markSaved?: () => void;
	} = $props();

	const client = useConvexClient();

	// Derived data from previous steps
	const startDate = $derived(wizardState.step1.startDate);
	const endDate = $derived(wizardState.step2?.endDate);
	const offDays: MockOffDay[] = $derived(wizardState.step2?.offDays ?? []);
	const exams = $derived(wizardState.step3?.exams ?? []);
	const unavailableDates = $derived(
		new Set([...offDays.map((day) => day.date), ...exams.flatMap((exam) => exam.dates)])
	);
	/** The block structure (and its even quizzes) waits for all three exams. */
	const examsComplete = $derived(
		(['Exam 1', 'Exam 2', 'Final'] as const).every(
			(label) => (exams.find((exam) => exam.label === label)?.dates.length ?? 0) > 0
		)
	);
	const evenQuizDerived = $derived(
		evenQuizDefaults(
			startDate,
			exams,
			offDays.map((day) => day.date)
		)
	);

	/**
	 * Create mode only: fill exam-derived defaults (dues, even/odd quizzes,
	 * Passport/Workbook Checks) whenever all three exam ranges are present.
	 * Edit mode never writes on open, so a saved semester's windows stay as loaded.
	 */
	let examDefaultsSyncSignature = '';
	$effect(() => {
		if (mode === 'edit' || !examsComplete) return;
		const signature = [...exams]
			.map((exam) => `${exam.label}:${exam.dates.join(',')}`)
			.sort()
			.join('|');
		if (signature === examDefaultsSyncSignature) return;
		examDefaultsSyncSignature = signature;
		update((draft) => applyExamDerivedDefaults(draft, draft.step3.exams));
	});

	type OptionalSchoolEvent =
		| {
				kind: 'single';
				key: 'annivOn' | 'bbqOn' | 'sportsOn';
				id: 'anniv' | 'bbq' | 'sports';
				eventKey: `step4:singles:${'anniv' | 'bbq' | 'sports'}`;
				label: string;
		  }
		| {
				kind: 'pair';
				key: 'g8FieldTripOn';
				id: 'g8FieldTrip';
				eventKey: 'step4:pairs:g8FieldTrip';
				label: string;
		  };

	const BASE_OPTIONAL_SCHOOL_EVENTS: readonly OptionalSchoolEvent[] = [
		{
			kind: 'single',
			key: 'annivOn',
			id: 'anniv',
			eventKey: 'step4:singles:anniv',
			label: 'School Anniversary'
		},
		{
			kind: 'single',
			key: 'bbqOn',
			id: 'bbq',
			eventKey: 'step4:singles:bbq',
			label: 'BBQ'
		},
		{
			kind: 'single',
			key: 'sportsOn',
			id: 'sports',
			eventKey: 'step4:singles:sports',
			label: 'Sports Day'
		}
	];
	const G8_FIELD_TRIP_SCHOOL_EVENT: OptionalSchoolEvent = {
		kind: 'pair',
		key: 'g8FieldTripOn',
		id: 'g8FieldTrip',
		eventKey: 'step4:pairs:g8FieldTrip',
		label: 'G8 Field Trip'
	};
	const ALL_OPTIONAL_SCHOOL_EVENTS: readonly OptionalSchoolEvent[] = [
		...BASE_OPTIONAL_SCHOOL_EVENTS,
		G8_FIELD_TRIP_SCHOOL_EVENT
	];
	const optionalSchoolEvents = $derived<readonly OptionalSchoolEvent[]>(
		wizardState.step1.term === 'S2' ? ALL_OPTIONAL_SCHOOL_EVENTS : BASE_OPTIONAL_SCHOOL_EVENTS
	);

	// Preview rows (Steps 1–5, edits applied) share one builder with the
	// save payload, so calendar display and saved events can never disagree.
	const unifiedEvents = $derived(buildPreviewRows(wizardState));

	function isOptionalSchoolEventOn(item: OptionalSchoolEvent): boolean {
		if (item.kind === 'pair') {
			return wizardState.step4.g8FieldTripOn ?? wizardState.step1.term === 'S2';
		}
		return wizardState.step4[item.key] ?? false;
	}

	function optionalSchoolEventDates(item: OptionalSchoolEvent): string[] {
		if (item.kind === 'pair') {
			return wizardState.step4.pairs.g8FieldTrip ?? [];
		}
		const date = wizardState.step4.singles[item.id];
		return date ? [date] : [];
	}

	const unconfiguredSchoolEvents = $derived(
		optionalSchoolEvents.filter(
			(item) => !unifiedEvents.some((event) => event.key === item.eventKey)
		)
	);

	const setupPlaceholders = $derived.by(() => {
		const configured = new Set(unifiedEvents.map((event) => event.key));
		const mocks =
			wizardState.step1.term === 'S2'
				? [
						{ key: 'step4:pairs:mock1', title: 'G9 Mock 1', block: 'block-1' },
						{ key: 'step4:pairs:mock2', title: 'G9 Mock 2', block: 'block-2' }
					]
				: [
						{ key: 'step4:pairs:mock1', title: 'G9 Mock 1', block: 'block-1' },
						{ key: 'step4:pairs:mock2', title: 'G9 Mock 2', block: 'block-3' }
					];
		const groups = [
			{ block: 'block-1', beforeEvenQuiz: ['q1'], mock: mocks[0], afterEvenQuiz: ['q2'] },
			{
				block: 'block-2',
				beforeEvenQuiz: ['q3'],
				mock: wizardState.step1.term === 'S2' ? mocks[1] : undefined,
				afterEvenQuiz: ['q4']
			},
			{
				block: 'block-3',
				beforeEvenQuiz: ['q5'],
				mock: wizardState.step1.term === 'S2' ? undefined : mocks[1],
				afterEvenQuiz: ['q6'],
				checks: [
					{ key: 'step4:ranges:pcheck', title: 'Passport Check' },
					{ key: 'step4:ranges:wcheck', title: 'Workbook Check' }
				]
			}
		];
		return groups.flatMap((group) => {
			const quizzes = [
				...group.beforeEvenQuiz.map((id) => ({
					key: `step4:ranges:${id}`,
					title: `Quiz ${id.slice(1)}`,
					block: group.block
				})),
				...group.afterEvenQuiz.map((id) => ({
					key: `step4:ranges:${id}`,
					title: `Quiz ${id.slice(1)}`,
					block: group.block
				}))
			];
			const items = [
				...quizzes.slice(0, 1),
				...(group.mock === undefined ? [] : [group.mock]),
				...(group.checks ?? []).map((check) => ({ ...check, block: group.block })),
				...quizzes.slice(1)
			];
			return items.filter((item) => !configured.has(item.key));
		});
	});

	const evenQuizPlaceholderKeys = new Set<string>(
		EVEN_QUIZ_KEYS.map((key) => `step4:ranges:${key}`)
	);
	const displayedPlaceholders = $derived(
		examsComplete
			? setupPlaceholders
			: setupPlaceholders.filter((item) => evenQuizPlaceholderKeys.has(item.key))
	);
	const requiredEventsComplete = $derived(
		setupPlaceholders.length === 0 &&
			unconfiguredSchoolEvents.every(
				(item) => !isOptionalSchoolEventOn(item) || optionalSchoolEventDates(item).length > 0
			)
	);

	// Exclusive single-layer solo filter: Exams and Off days are always visible.
	let selectedLayer = $state<Exclude<Step5EventCategory, 'exam' | 'off'> | null>(null);
	const visibleEvents = $derived(
		selectedLayer === null
			? unifiedEvents
			: unifiedEvents.filter((event) => {
					const cat = eventCategory(event);
					return cat === 'exam' || cat === 'off' || cat === selectedLayer;
				})
	);

	const multiDayEvents = $derived(visibleEvents.filter((event) => isMultiDayEvent(event)));
	const noSchoolDates = $derived.by(() => {
		const dates = new SvelteSet<string>(offDays.map((day) => day.date));
		for (const event of unifiedEvents) {
			if (event.type !== 'no_school' || !event.date) continue;
			const end = event.endDate ?? event.date;
			for (let d = event.date; d <= end; d = addDays(d, 1)) {
				dates.add(d);
			}
		}
		return dates;
	});
	const singleDayEventsByDate = $derived.by(() => {
		const map = new SvelteMap<string, PreviewRow[]>();
		for (const event of visibleEvents) {
			if (isMultiDayEvent(event) || !event.date) continue;
			const list = map.get(event.date);
			if (list) list.push(event);
			else map.set(event.date, [event]);
		}
		return map;
	});

	function toggleLayer(cat: Exclude<Step5EventCategory, 'exam' | 'off'>) {
		selectedLayer = selectedLayer === cat ? null : cat;
	}

	// Calendar grid derivations
	const weeks: PreviewWeek[] = $derived(
		startDate && endDate
			? buildPreviewWeeks(
					startDate,
					endDate,
					offDays,
					exams.map((exam) => ({ label: exam.label, dates: exam.dates }))
				)
			: []
	);
	const runs = $derived(monthRuns(weeks));
	const blockBands = $derived(blockBandsForSemester(startDate, endDate ?? null, exams));

	const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'] as const;

	function shortBlockCode(label: string): string {
		if (label.startsWith('Block ')) return `B${label.slice(6)}`;
		if (label === 'After Final') return 'AF';
		return label;
	}

	function weekBlockTooltip(weekIndex: number, segments: readonly WeekBlockSegment[]): string {
		if (segments.length === 0) return `Week ${weekIndex}`;
		if (segments.length === 1) return `Week ${weekIndex} · ${segments[0]!.band.label}`;
		const detail = segments.map((seg) => `${seg.band.label} (${seg.days}d)`).join(' → ');
		return `Week ${weekIndex} · ${detail}`;
	}

	function isCleanWeekBoundary(rowIndex: number): boolean {
		if (rowIndex === 0) return false;
		const prevSegs = blockSegmentsForWeek(weeks[rowIndex - 1]!, blockBands);
		const currSegs = blockSegmentsForWeek(weeks[rowIndex]!, blockBands);
		const prevEnd = prevSegs.at(-1)?.band.key;
		const currStart = currSegs[0]?.band.key;
		return prevEnd !== undefined && currStart !== undefined && prevEnd !== currStart;
	}

	// Placement / arming & hover state
	let hoveredEventKey = $state<string | null>(null);
	let armedEventKey = $state<string | null>(null);
	let hoveredCalendarDate = $state<string | null>(null);
	let cursorPos = $state<{ x: number; y: number } | null>(null);
	let lastPointerType = 'mouse';
	let selectionNotice = $state('');
	const hasDockTopRow = $derived(
		displayedPlaceholders.length > 0 ||
			unconfiguredSchoolEvents.length > 0 ||
			armedEventKey !== null ||
			selectionNotice !== ''
	);

	function datesForEventKey(activeKey: string | null): string[] {
		if (activeKey === null) return [];
		const event = unifiedEvents.find((candidate) => candidate.key === activeKey);
		if (event === undefined) {
			const optional = ALL_OPTIONAL_SCHOOL_EVENTS.find((item) => item.eventKey === activeKey);
			return optional ? optionalSchoolEventDates(optional) : [];
		}
		const end = event.endDate ?? event.date;
		const dates: string[] = [];
		for (let date = event.date; date <= end && dates.length < 80; date = addDays(date, 1)) {
			dates.push(date);
		}
		return dates;
	}

	const hoveredEventDates = $derived(datesForEventKey(hoveredEventKey ?? armedEventKey));
	const armedExistingDates = $derived(datesForEventKey(armedEventKey));
	const armedEventTitle = $derived(armedEventKey !== null ? eventTitle(armedEventKey) : null);
	const armedHoverResult = $derived(
		armedEventKey !== null && hoveredCalendarDate !== null
			? evaluateStep5Placement({
					eventKey: armedEventKey,
					date: hoveredCalendarDate,
					wizardState,
					unifiedEvents
				})
			: null
	);
	const armedCursorInvalidReason = $derived(
		armedHoverResult !== null && !armedHoverResult.ok ? armedHoverResult.reason : null
	);
	const highlightedDates = $derived(
		new Set(
			armedEventKey !== null && armedHoverResult !== null
				? armedHoverResult.ok
					? armedHoverResult.dates
					: []
				: hoveredEventDates
		)
	);
	const oldHighlightedDates = $derived(
		new Set(armedEventKey !== null && armedHoverResult !== null ? armedExistingDates : [])
	);

	function disarmEvent(clearNotice = true) {
		armedEventKey = null;
		hoveredCalendarDate = null;
		cursorPos = null;
		if (clearNotice) selectionNotice = '';
	}

	$effect(() => {
		if (typeof window === 'undefined') return;
		const trackPointerType = (event: PointerEvent) => {
			lastPointerType = event.pointerType;
			if (event.pointerType === 'touch') cursorPos = null;
		};
		window.addEventListener('pointerdown', trackPointerType, { passive: true });
		return () => {
			window.removeEventListener('pointerdown', trackPointerType);
		};
	});

	$effect(() => {
		if (typeof window === 'undefined' || armedEventKey === null) return;
		const onPointerMove = (event: PointerEvent) => {
			lastPointerType = event.pointerType;
			if (event.pointerType === 'touch') {
				cursorPos = null;
				return;
			}
			cursorPos = { x: event.clientX, y: event.clientY };
		};
		const onLeaveWindow = () => {
			cursorPos = null;
		};
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key === 'Escape') {
				event.preventDefault();
				disarmEvent();
			}
		};
		window.addEventListener('pointermove', onPointerMove);
		document.addEventListener('pointerleave', onLeaveWindow);
		window.addEventListener('blur', onLeaveWindow);
		window.addEventListener('keydown', onKeyDown);
		return () => {
			window.removeEventListener('pointermove', onPointerMove);
			document.removeEventListener('pointerleave', onLeaveWindow);
			window.removeEventListener('blur', onLeaveWindow);
			window.removeEventListener('keydown', onKeyDown);
		};
	});

	type CustomGroupRow = {
		rowId: number;
		target: EslEventTarget;
		mode: 'partial' | 'no_class';
		classPeriods: number[];
		periodWarning: boolean;
		useCustomNote: boolean;
		note: string;
	};

	const GROUP_TARGET_FALLBACK_ORDER: readonly EslEventTarget[] = [
		'Junior',
		'H1',
		'G7',
		'G8',
		'G9',
		'CLIL',
		'Comm',
		'all'
	];

	function nextNonOverlappingTarget(usedTargets: readonly EslEventTarget[]): EslEventTarget {
		if (usedTargets.length === 0) return 'all';
		const found = GROUP_TARGET_FALLBACK_ORDER.find((candidate) =>
			usedTargets.every((existing) => !eslTargetsOverlap(candidate, existing))
		);
		return found ?? 'H1';
	}

	// Custom modal & edit dialog state
	let showCustomModal = $state(false);
	let customTab = $state<'no_class' | 'reminder'>('no_class');
	let customDate = $state('');
	let customNote = $state('');
	let nextGroupRowId = $state(2);
	let customGroups = $state<CustomGroupRow[]>([
		{
			rowId: 1,
			target: 'all',
			mode: 'partial',
			classPeriods: [],
			periodWarning: false,
			useCustomNote: false,
			note: ''
		}
	]);
	let reminderTarget = $state<EslEventTarget>('all');
	let reminderStartDate = $state('');
	let reminderEndDate = $state('');
	let reminderText = $state('');

	let editingEvent = $state<PreviewRow | null>(null);
	let editDate = $state('');
	let editPrevDate = $state('');
	let editEndDate = $state('');
	let editNote = $state('');
	let editTarget = $state<EslEventTarget>('all');
	let editClassPeriods = $state<number[]>([]);
	let editPeriodWarning = $state(false);
	let editPopoverError = $state<string | null>(null);
	let editMockDay1Off = $state<number[]>([]);
	let editMockDay2Off = $state<number[]>([]);
	let editMockPendingPlacement = $state<{
		slot: G9MockSlot;
		prevDeletedIds: string[] | undefined;
	} | null>(null);
	let saveStatus: 'idle' | 'saving' | 'success' | 'error' = $state('idle');
	let saveError = $state<string | null>(null);

	const editingMockSlot = $derived(editingEvent ? g9MockSlotByKey(editingEvent.key) : null);
	const editMockDay2Date = $derived(
		/^\d{4}-\d{2}-\d{2}$/.test(editDate) ? addDays(editDate, 1) : ''
	);
	const editMockDateValidation = $derived.by(
		():
			| {
					ok: true;
					dates: string[];
			  }
			| {
					ok: false;
					reason: string;
			  }
			| null => {
			if (editingEvent === null || editingMockSlot === null) return null;
			if (!/^\d{4}-\d{2}-\d{2}$/.test(editDate)) {
				return { ok: false, reason: 'invalid date' };
			}
			return evaluateStep5Placement({
				eventKey: editingEvent.key,
				date: editDate,
				wizardState,
				unifiedEvents
			});
		}
	);
	const editMockDateError = $derived(
		editMockDateValidation === null || editMockDateValidation.ok
			? null
			: `Choose a valid Day 1 weekday (${editMockDateValidation.reason}).`
	);
	const editMockPeriodsMissing = $derived(
		editingMockSlot !== null && (editMockDay1Off.length === 0 || editMockDay2Off.length === 0)
	);

	const existingPartialsOnCustomDate = $derived(
		customDate === ''
			? []
			: unifiedEvents.filter((event) => event.type === 'partial' && event.date === customDate)
	);

	const customPartialConflict = $derived.by((): string | null => {
		if (customTab !== 'no_class' || customDate === '') return null;
		const partialRows = customGroups.filter((row) => row.mode === 'partial');
		for (const row of partialRows) {
			for (const existing of existingPartialsOnCustomDate) {
				if (eslTargetsOverlap(row.target, existing.target)) {
					return `${formatShortDate(customDate)} already has a partial day for ${eslTargetLabel(existing.target)}, which overlaps with ${eslTargetLabel(row.target)}.`;
				}
			}
		}
		for (let i = 0; i < partialRows.length; i += 1) {
			for (let j = i + 1; j < partialRows.length; j += 1) {
				const a = partialRows[i];
				const b = partialRows[j];
				if (eslTargetsOverlap(a.target, b.target)) {
					return `${eslTargetLabel(a.target)} and ${eslTargetLabel(b.target)} overlap — partial groups on the same date cannot share classes.`;
				}
			}
		}
		return null;
	});

	const canAddCustom = $derived.by((): boolean => {
		if (customTab === 'no_class') {
			if (!customDate || customGroups.length === 0 || customPartialConflict !== null) return false;
			return customGroups.every((row) => {
				const effectiveNote = (row.useCustomNote ? row.note : customNote).trim();
				if (effectiveNote === '') return false;
				if (row.mode === 'partial' && row.classPeriods.length === 0) return false;
				return true;
			});
		}
		if (!reminderStartDate || reminderText.trim() === '') return false;
		if (reminderEndDate !== '' && reminderEndDate < reminderStartDate) return false;
		return true;
	});

	const editPartialConflict = $derived.by((): string | null => {
		if (!editingEvent || editingEvent.type !== 'partial' || editDate === '') return null;
		const target = editingEvent.customId !== undefined ? editTarget : editingEvent.target;
		for (const other of unifiedEvents) {
			if (other.key === editingEvent.key) continue;
			if (other.type !== 'partial' || other.date !== editDate) continue;
			if (eslTargetsOverlap(target, other.target)) {
				return `${formatShortDate(editDate)} already has a partial day for ${eslTargetLabel(other.target)}, which overlaps with ${eslTargetLabel(target)}.`;
			}
		}
		return null;
	});

	function openCustomModal(tab: 'no_class' | 'reminder' = 'no_class', prefillDate = '') {
		disarmEvent();
		customTab = tab;
		customDate = prefillDate;
		customNote = '';
		const existingTargets =
			prefillDate === ''
				? []
				: unifiedEvents
						.filter((event) => event.type === 'partial' && event.date === prefillDate)
						.map((event) => event.target);
		const initialTarget = nextNonOverlappingTarget(existingTargets);
		nextGroupRowId = 2;
		customGroups = [
			{
				rowId: 1,
				target: initialTarget,
				mode: 'partial',
				classPeriods: [],
				periodWarning: false,
				useCustomNote: false,
				note: ''
			}
		];
		reminderTarget = 'all';
		reminderStartDate = prefillDate;
		reminderEndDate = '';
		reminderText = '';
		showCustomModal = true;
	}

	function addCustomGroupRow() {
		const usedTargets = [
			...existingPartialsOnCustomDate.map((event) => event.target),
			...customGroups.filter((row) => row.mode === 'partial').map((row) => row.target)
		];
		// If the only row so far was still defaulting to 'all', flip it to 'Junior'
		// so adding a second group naturally sets up Junior + Senior (G10).
		if (
			customGroups.length === 1 &&
			customGroups[0].target === 'all' &&
			existingPartialsOnCustomDate.length === 0
		) {
			customGroups[0].target = 'Junior';
			usedTargets.splice(0, usedTargets.length, 'Junior');
		}
		const target = nextNonOverlappingTarget(usedTargets);
		customGroups = [
			...customGroups,
			{
				rowId: nextGroupRowId++,
				target,
				mode: 'partial',
				classPeriods: [],
				periodWarning: false,
				useCustomNote: false,
				note: ''
			}
		];
	}

	function removeCustomGroupRow(rowId: number) {
		if (customGroups.length <= 1) return;
		customGroups = customGroups.filter((row) => row.rowId !== rowId);
	}

	function closeCustomModal() {
		showCustomModal = false;
	}

	function setOptionalSchoolEvent(
		event: 'annivOn' | 'bbqOn' | 'sportsOn' | 'g8FieldTripOn',
		checked: boolean
	) {
		update((draft) => {
			draft.step4[event] = checked;
		});
	}

	function optionalSchoolEventByKey(eventKey: string): OptionalSchoolEvent | undefined {
		return ALL_OPTIONAL_SCHOOL_EVENTS.find((item) => item.eventKey === eventKey);
	}

	function g9MockSlotByKey(eventKey: string): G9MockSlot | null {
		if (eventKey === 'step4:pairs:mock1') return 'mock1';
		if (eventKey === 'step4:pairs:mock2') return 'mock2';
		if (eventKey === 'step4:pairs:mock3') return 'mock3';
		return null;
	}

	function canDeleteEvent(event: PreviewRow): boolean {
		return (
			optionalSchoolEventByKey(event.key) !== undefined ||
			g9MockSlotByKey(event.key) !== null ||
			event.customId !== undefined
		);
	}

	function markLoadedIdsDeleted(draft: WizardState, eventKeys: readonly string[]): void {
		const loaded = draft.step5.loadedEventIds;
		if (loaded === undefined) return;
		const toAdd = eventKeys.flatMap((key) => loaded[key] ?? []);
		if (toAdd.length === 0) return;
		draft.step5.deletedEventIds = [...new Set([...(draft.step5.deletedEventIds ?? []), ...toAdd])];
	}

	function unmarkLoadedIdsDeleted(draft: WizardState, eventKeys: readonly string[]): void {
		const current = draft.step5.deletedEventIds;
		const loaded = draft.step5.loadedEventIds;
		if (current === undefined || current.length === 0 || loaded === undefined) return;
		const toRestore = new Set(eventKeys.flatMap((key) => loaded[key] ?? []));
		if (toRestore.size === 0) return;
		const remaining = current.filter((id) => !toRestore.has(id));
		if (remaining.length === 0) {
			delete draft.step5.deletedEventIds;
		} else {
			draft.step5.deletedEventIds = remaining;
		}
	}

	function cancelSchoolEvent(item: OptionalSchoolEvent) {
		update((draft) => {
			if (item.kind === 'pair') {
				draft.step4.g8FieldTripOn = false;
				draft.step4.pairs.g8FieldTrip = null;
				draft.step5.eventEdits = draft.step5.eventEdits.filter(
					(edit) => edit.eventKey !== item.eventKey
				);
				markLoadedIdsDeleted(draft, [item.eventKey]);
				return;
			}
			draft.step4[item.key] = false;
			draft.step4.singles[item.id] = null;
			if (item.id === 'anniv') {
				draft.step4.singles.makeup = null;
				draft.step5.eventEdits = draft.step5.eventEdits.filter(
					(edit) =>
						edit.eventKey !== 'step4:singles:anniv' && edit.eventKey !== 'step4:singles:makeup'
				);
				markLoadedIdsDeleted(draft, ['step4:singles:anniv', 'step4:singles:makeup']);
				return;
			}
			draft.step5.eventEdits = draft.step5.eventEdits.filter(
				(edit) => edit.eventKey !== item.eventKey
			);
			markLoadedIdsDeleted(draft, [item.eventKey]);
		});
		if (armedEventKey === item.eventKey) disarmEvent(false);
		if (editingEvent?.key === item.eventKey) closeEditPopover();
		selectionNotice = `${item.label} cancelled for this semester.`;
	}

	function deleteG9Mock(slot: G9MockSlot) {
		const eventKey = `step4:pairs:${slot}`;
		const title = eventTitle(eventKey);
		update((draft) => {
			draft.step4.pairs[slot] = null;
			if (draft.step4.mockPeriods !== undefined) {
				delete draft.step4.mockPeriods[slot];
				if (Object.keys(draft.step4.mockPeriods).length === 0) delete draft.step4.mockPeriods;
			}
			draft.step5.eventEdits = draft.step5.eventEdits.filter((edit) => edit.eventKey !== eventKey);
			markLoadedIdsDeleted(draft, [eventKey]);
		});
		if (armedEventKey === eventKey) disarmEvent(false);
		if (editingEvent?.key === eventKey) closeEditPopover();
		selectionNotice = `${title} removed from calendar.`;
	}

	function validG8FieldTripRange(start: string, end: string): string[] | null {
		if (
			wizardState.step1.term !== 'S2' ||
			!startDate ||
			!endDate ||
			!/^\d{4}-\d{2}-\d{2}$/.test(start) ||
			!/^\d{4}-\d{2}-\d{2}$/.test(end) ||
			start < startDate ||
			end > endDate ||
			end < start
		) {
			return null;
		}
		const dates = g8FieldTripRange(start, end);
		if (
			dates.length === 0 ||
			dates.some((d) => isWeekend(d) || unavailableDates.has(d) || d < startDate || d > endDate)
		) {
			return null;
		}
		return dates;
	}

	function validG8FieldTripFromStart(start: string, dayCount: number): string[] | null {
		if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || dayCount < 1) return null;
		const dates = g8FieldTripDates(start, dayCount);
		const last = dates.at(-1);
		if (last === undefined) return null;
		return validG8FieldTripRange(start, last);
	}

	function handleEditDateInput() {
		if (editingEvent?.key !== 'step4:pairs:g8FieldTrip') return;
		if (
			/^\d{4}-\d{2}-\d{2}$/.test(editPrevDate) &&
			/^\d{4}-\d{2}-\d{2}$/.test(editDate) &&
			/^\d{4}-\d{2}-\d{2}$/.test(editEndDate) &&
			editEndDate >= editPrevDate
		) {
			const spanDays = Math.round(
				(new Date(`${editEndDate}T12:00:00Z`).getTime() -
					new Date(`${editPrevDate}T12:00:00Z`).getTime()) /
					86_400_000
			);
			editEndDate = addDays(editDate, spanDays);
		}
		editPrevDate = editDate;
	}

	function blockWindowForEvent(key: string) {
		if (!startDate || !endDate) return null;
		const exam1 = exams.find((exam) => exam.label === 'Exam 1')?.dates ?? [];
		const exam2 = exams.find((exam) => exam.label === 'Exam 2')?.dates ?? [];
		const final = exams.find((exam) => exam.label === 'Final')?.dates ?? [];
		const block = key.match(/(?:q[1-6]|pd[1-3]|rd[1-3]|pcheck|wcheck)$/)?.[0];
		if (!block) return null;
		const blockNumber =
			block === 'pcheck' || block === 'wcheck'
				? 3
				: block.startsWith('q')
					? Math.floor((Number(block.slice(1)) - 1) / 2) + 1
					: Number(block.slice(2));
		const e1First = exam1[0];
		const e1Last = exam1.at(-1);
		const e2First = exam2[0];
		const e2Last = exam2.at(-1);
		const finalFirst = final[0];
		if (!e1First || !e1Last || !e2First || !e2Last || !finalFirst) return null;
		if (blockNumber === 1) return { start: startDate, end: addDays(e1First, -1) };
		if (blockNumber === 2) return { start: addDays(e1Last, 1), end: addDays(e2First, -1) };
		if (blockNumber === 3) return { start: addDays(e2Last, 1), end: addDays(finalFirst, -1) };
		return null;
	}

	function weekEventDates(key: string, date: string): string[] {
		const block = blockWindowForEvent(key);
		if (!block) return [];
		const currentWeek = schoolWeekDates(date, unavailableDates).filter(
			(day) => day >= block.start && day <= block.end
		);
		if (currentWeek.length === 0) return [];
		if (currentWeek.length > 3) return currentWeek;
		return [...schoolWeekDates(addDays(mondayOfWeek(date), -7), unavailableDates), ...currentWeek];
	}

	function rangeFits(key: string, dates: string[]): boolean {
		const first = dates[0];
		const last = dates.at(-1);
		if (!first || !last || !startDate || !endDate || first < startDate || last > endDate)
			return false;
		const block = blockWindowForEvent(key);
		const group = key.match(/step4:ranges:(q|pd|rd)(\d+)/);
		if (group?.[1] === 'q' && block && (first < block.start || last > block.end)) return false;
		if (group?.[1] === 'pd' || group?.[1] === 'rd') {
			const currentWeek = dates.filter(
				(day) => day >= (block?.start ?? '') && day <= (block?.end ?? '')
			);
			if (!block || currentWeek.length === 0 || currentWeek.at(-1)! > block.end) return false;
		}
		if (group) {
			const siblings = Object.entries(wizardState.step4.ranges).filter(
				([siblingKey, siblingDates]) =>
					siblingKey !== group[1] + group[2] &&
					siblingKey.startsWith(group[1]) &&
					siblingDates !== null
			);
			for (const [, siblingDates] of siblings) {
				if (siblingDates === null) continue;
				const siblingFirst = siblingDates[0];
				const siblingLast = siblingDates.at(-1);
				if (siblingFirst && siblingLast && first <= siblingLast && siblingFirst <= last)
					return false;
			}
		}
		return true;
	}

	function replaceEventEdit(eventKey: string, date: string, endDate?: string) {
		update((draft) => {
			const index = draft.step5.eventEdits.findIndex((edit) => edit.eventKey === eventKey);
			const previous = draft.step5.eventEdits[index];
			const edit: WizardEventEdit = {
				...previous,
				eventKey,
				date,
				...(endDate ? { endDate } : {})
			};
			if (index >= 0) draft.step5.eventEdits[index] = edit;
			else draft.step5.eventEdits.push(edit);
		});
	}

	function armEvent(eventKey: string, event?: MouseEvent) {
		if (eventKey === 'step1:startDate' || eventKey.startsWith('step2:offDays:')) return;
		const evenQuizKey = EVEN_QUIZ_KEYS.find((key) => eventKey === `step4:ranges:${key}`);
		if (evenQuizKey !== undefined && !examsComplete) return;
		if (armedEventKey === eventKey) {
			disarmEvent();
			return;
		}
		armedEventKey = eventKey;
		hoveredCalendarDate = null;
		selectionNotice = `Choose a date on the calendar for ${eventTitle(eventKey)}.`;
		if (
			event !== undefined &&
			lastPointerType !== 'touch' &&
			(event.detail !== 0 || event.clientX !== 0 || event.clientY !== 0)
		) {
			cursorPos = { x: event.clientX, y: event.clientY };
		} else {
			cursorPos = null;
		}
		closeEditPopover();
	}

	function evenQuizPlaceholderState(key: EvenQuizKey): 'pending' | 'no-room' {
		if (!examsComplete) return 'pending';
		return evenQuizDerived[key].length === 0 ? 'no-room' : 'pending';
	}

	function eventTitle(eventKey: string) {
		const configured = unifiedEvents.find((event) => event.key === eventKey);
		if (configured) return configured.title;
		const placeholder = setupPlaceholders.find((event) => event.key === eventKey);
		if (placeholder) return placeholder.title;
		const optional = optionalSchoolEventByKey(eventKey);
		if (optional) return optional.label;
		return eventKey;
	}

	function placeStep4Event(eventKey: string, date: string): boolean {
		const parts = eventKey.split(':');
		if (parts[0] !== 'step4' || !startDate || !endDate || date < startDate || date > endDate)
			return false;
		if (parts[1] === 'singles') {
			const id = parts[2] as keyof WizardState['step4']['singles'] | undefined;
			if (!id || !date || isWeekend(date) || unavailableDates.has(date)) return false;
			if (date < (startDate ?? '') || date > (endDate ?? '')) return false;
			if (id === 'makeup' && wizardState.step4.singles.anniv === null) return false;
			if (id === 'anniv' && wizardState.step4.singles.makeup === date) return false;
			if (id === 'makeup' && wizardState.step4.singles.anniv === date) return false;
			const exam2Last = exams.find((exam) => exam.label === 'Exam 2')?.dates.at(-1);
			if (id === 'grad' && exam2Last && date <= exam2Last) return false;
			update((draft) => {
				draft.step4.singles[id] = date;
				if (id === 'anniv') draft.step4.annivOn = true;
				if (id === 'bbq') draft.step4.bbqOn = true;
				if (id === 'sports') draft.step4.sportsOn = true;
				if (id === 'anniv') {
					let next = addDays(date, 1);
					while (next <= (endDate ?? next) && (isWeekend(next) || unavailableDates.has(next))) {
						next = addDays(next, 1);
					}
					draft.step4.singles.makeup = next <= (endDate ?? next) ? next : null;
				}
				unmarkLoadedIdsDeleted(
					draft,
					id === 'anniv' && draft.step4.singles.makeup !== null
						? ['step4:singles:anniv', 'step4:singles:makeup']
						: [eventKey]
				);
			});
			return true;
		}
		if (parts[1] === 'pairs') {
			const id = parts[2] as keyof WizardState['step4']['pairs'] | undefined;
			if (id === 'g8FieldTrip') {
				const dayCount = wizardState.step4.pairs.g8FieldTrip?.length ?? G8_FIELD_TRIP_DEFAULT_DAYS;
				const dates = validG8FieldTripFromStart(date, dayCount);
				if (dates === null) return false;
				update((draft) => {
					draft.step4.pairs.g8FieldTrip = dates;
					draft.step4.g8FieldTripOn = true;
					draft.step5.eventEdits = draft.step5.eventEdits.filter(
						(edit) => edit.eventKey !== 'step4:pairs:g8FieldTrip'
					);
					unmarkLoadedIdsDeleted(draft, ['step4:pairs:g8FieldTrip']);
				});
				return true;
			}
			if (!id || isWeekend(date) || unavailableDates.has(date)) return false;
			const dates = g9MockDates(date);
			const wasUnplaced = wizardState.step4.pairs[id] === null;
			if (
				dates.length !== 2 ||
				dates.some((d) => isWeekend(d) || unavailableDates.has(d) || d > endDate)
			) {
				return false;
			}
			const mockNumber = Number(id.slice(4));
			for (const [siblingId, siblingDates] of Object.entries(wizardState.step4.pairs)) {
				if (
					siblingId === id ||
					!siblingId.startsWith('mock') ||
					siblingDates === null ||
					siblingDates.length === 0
				) {
					continue;
				}
				const siblingNumber = Number(siblingId.slice(4));
				if (siblingNumber < mockNumber && dates[0] <= siblingDates.at(-1)!) return false;
				if (siblingNumber > mockNumber && dates.at(-1)! >= siblingDates[0]) return false;
			}
			update((draft) => {
				draft.step4.pairs[id] = dates;
				if (wasUnplaced) {
					draft.step4.mockPeriods = {
						...draft.step4.mockPeriods,
						[id]: g9MockDefaultClassPeriods()
					};
				}
				draft.step5.eventEdits = draft.step5.eventEdits.filter(
					(edit) => edit.eventKey !== eventKey
				);
				unmarkLoadedIdsDeleted(draft, [eventKey]);
			});
			return true;
		}
		if (parts[1] !== 'ranges') return false;
		const id = parts[2] as keyof WizardState['step4']['ranges'] | undefined;
		if (!id || isWeekend(date) || unavailableDates.has(date)) return false;
		let dates: string[] = [];
		if (id.startsWith('q')) {
			const block = blockWindowForEvent(eventKey);
			dates = block ? quizWeekDates(date, unavailableDates, block) : [];
		} else {
			dates = weekEventDates(eventKey, date);
		}
		if (!rangeFits(eventKey, dates)) return false;
		update((draft) => {
			draft.step4.ranges[id] = dates;
			draft.step5.eventEdits = draft.step5.eventEdits.filter((edit) => edit.eventKey !== eventKey);
		});
		return true;
	}

	function placeExam(eventKey: string, date: string): boolean {
		const label = eventKey.slice('step3:exams:'.length) as ExamSlot;
		if (
			!(label in EXAM_SLOT_CLASS_DAYS) ||
			!startDate ||
			!endDate ||
			date < startDate ||
			date > endDate
		) {
			return false;
		}
		const blocked = new SvelteSet([
			...offDays.map((day) => day.date),
			...exams.filter((exam) => exam.label !== label).flatMap((exam) => exam.dates)
		]);
		if (isWeekend(date) || blocked.has(date)) return false;
		const dates = collectClassDays(date, EXAM_SLOT_CLASS_DAYS[label], blocked);
		if (dates.length !== EXAM_SLOT_CLASS_DAYS[label] || dates.at(-1)! > endDate) return false;
		const others = exams
			.filter((exam) => exam.label !== label && exam.dates.length > 0)
			.map((exam) => ({
				label: exam.label,
				first: exam.dates[0],
				last: exam.dates.at(-1)!
			}));
		if (examOrderViolation(label, dates[0], dates.at(-1)!, others) !== null) return false;
		update((draft) => {
			const previousExams = draft.step3.exams;
			draft.step3.exams = [
				...previousExams.filter((exam) => exam.label !== label),
				{ label, dates }
			].sort((a, b) => a.dates[0].localeCompare(b.dates[0]));
			draft.step5.eventEdits = draft.step5.eventEdits.filter((edit) => edit.eventKey !== eventKey);
			applyExamDerivedDefaults(draft, previousExams);
		});
		return true;
	}

	function placeSelectedEvent(date: string) {
		if (!armedEventKey) return false;
		if (armedEventKey.startsWith('step3:exams:')) return placeExam(armedEventKey, date);
		if (armedEventKey.startsWith('step4:extra:')) {
			const event = unifiedEvents.find((candidate) => candidate.key === armedEventKey);
			if (!event || date < (startDate ?? '') || date > (endDate ?? '')) return false;
			const duration = event.endDate
				? Math.round(
						(new Date(`${event.endDate}T12:00:00Z`).getTime() -
							new Date(`${event.date}T12:00:00Z`).getTime()) /
							86_400_000
					)
				: 0;
			replaceEventEdit(event.key, date, duration > 0 ? addDays(date, duration) : undefined);
			return true;
		}
		if (armedEventKey.startsWith('step4:')) return placeStep4Event(armedEventKey, date);
		const event = unifiedEvents.find((candidate) => candidate.key === armedEventKey);
		if (!event || date < (startDate ?? '') || date > (endDate ?? '')) return false;
		const duration = event.endDate
			? Math.round(
					(new Date(`${event.endDate}T12:00:00Z`).getTime() -
						new Date(`${event.date}T12:00:00Z`).getTime()) /
						86_400_000
				)
			: 0;
		replaceEventEdit(event.key, date, duration > 0 ? addDays(date, duration) : undefined);
		return true;
	}

	function addCustomEvent() {
		if (!canAddCustom) return;
		const maxId = Math.max(
			0,
			...wizardState.step5.customEvents.map((c) => {
				const m = c.id.match(/custom-(\d+)/);
				return m ? Number(m[1]) : 0;
			})
		);
		if (customTab === 'no_class') {
			update((draft) => {
				customGroups.forEach((row, index) => {
					const id = `custom-${maxId + 1 + index}`;
					const effectiveNote = (row.useCustomNote ? row.note : customNote).trim();
					draft.step5.customEvents.push({
						id,
						type: 'meeting',
						date: customDate,
						target: row.target,
						subType: row.mode,
						note: effectiveNote,
						...(row.mode === 'partial' && row.classPeriods.length > 0
							? { classPeriods: [...row.classPeriods] }
							: {})
					});
				});
			});
		} else {
			const id = `custom-${maxId + 1}`;
			const text = reminderText.trim();
			const isMultiDay = reminderEndDate !== '' && reminderEndDate > reminderStartDate;
			update((draft) => {
				if (isMultiDay) {
					draft.step5.customEvents.push({
						id,
						type: 'banner',
						target: reminderTarget,
						startDate: reminderStartDate,
						endDate: reminderEndDate,
						bannerText: text
					});
				} else {
					draft.step5.customEvents.push({
						id,
						type: 'meeting',
						date: reminderStartDate,
						target: reminderTarget,
						subType: 'task',
						note: text
					});
				}
			});
		}
		closeCustomModal();
	}

	function openCalendarEdit(date: string) {
		if (armedEventKey !== null) {
			const title = eventTitle(armedEventKey);
			const armedKey = armedEventKey;
			const mockSlot = g9MockSlotByKey(armedKey);
			const wasUnplacedMock = mockSlot !== null && wizardState.step4.pairs[mockSlot] === null;
			const prevDeletedIds = wizardState.step5.deletedEventIds
				? [...wizardState.step5.deletedEventIds]
				: undefined;
			if (placeSelectedEvent(date)) {
				selectionNotice = `${title} dates set to ${formatShortDate(date)}.`;
				disarmEvent(false);
				if (wasUnplacedMock && mockSlot !== null) {
					const placedRow = buildPreviewRows(wizardState).find(
						(candidate) => candidate.key === armedKey
					);
					if (placedRow !== undefined) {
						openEditPopover(placedRow, { slot: mockSlot, prevDeletedIds });
					}
				}
			} else {
				selectionNotice = `That date does not fit ${title}. Choose another date.`;
			}
			return;
		}
		const row = visibleEvents.find(
			(candidate) => candidate.date <= date && date <= (candidate.endDate ?? candidate.date)
		);
		if (row === undefined || row.source === 'step2' || row.key === 'step1:startDate') return;
		openEditPopover(row);
	}

	function handleCalendarEventClick(event: PreviewRow, e: MouseEvent) {
		e.stopPropagation();
		if (armedEventKey !== null) {
			openCalendarEdit(event.date);
			return;
		}
		if (event.source === 'step2' || event.key === 'step1:startDate') return;
		openEditPopover(event);
	}

	function formatMockDayHeading(dayNumber: 1 | 2, date: string): string {
		const weekday = /^\d{4}-\d{2}-\d{2}$/.test(date) ? weekdayOfDate(date) : null;
		if (weekday === null) return `Day ${dayNumber}`;
		return `Day ${dayNumber} · ${weekday.slice(0, 3)}, ${formatShortDate(date)}`;
	}

	function toggleMockDayAllDay(day: 1 | 2) {
		const current = day === 1 ? editMockDay1Off : editMockDay2Off;
		const next = current.length === ESL_PERIOD_NUMBERS.length ? [] : [...ESL_PERIOD_NUMBERS];
		if (day === 1) editMockDay1Off = next;
		else editMockDay2Off = next;
	}

	function openEditPopover(
		event: PreviewRow,
		pendingPlacement: { slot: G9MockSlot; prevDeletedIds: string[] | undefined } | null = null
	) {
		if (!event.editable) return;
		disarmEvent(false);
		editingEvent = event;
		editMockPendingPlacement = pendingPlacement;
		editDate = event.date;
		editPrevDate = event.date;
		editEndDate = event.endDate ?? (event.key === 'step4:pairs:g8FieldTrip' ? event.date : '');
		editNote = event.note ?? '';
		editTarget = event.target;
		editClassPeriods = event.classPeriods ? [...event.classPeriods] : [];
		editPeriodWarning = false;
		editPopoverError = null;
		const mockSlot = g9MockSlotByKey(event.key);
		if (mockSlot !== null) {
			editMockDay1Off = g9MockOffPeriods(event.dayClassPeriods?.[0]);
			editMockDay2Off = g9MockOffPeriods(event.dayClassPeriods?.[1]);
		} else {
			editMockDay1Off = [];
			editMockDay2Off = [];
		}
	}

	function closeEditPopover() {
		editingEvent = null;
		editMockPendingPlacement = null;
		editPopoverError = null;
	}

	function cancelEditPopover() {
		const pending = editMockPendingPlacement;
		if (pending !== null) {
			const { slot, prevDeletedIds } = pending;
			update((draft) => {
				draft.step4.pairs[slot] = null;
				if (draft.step4.mockPeriods !== undefined) {
					delete draft.step4.mockPeriods[slot];
					if (Object.keys(draft.step4.mockPeriods).length === 0) delete draft.step4.mockPeriods;
				}
				draft.step5.eventEdits = draft.step5.eventEdits.filter(
					(edit) => edit.eventKey !== `step4:pairs:${slot}`
				);
				if (prevDeletedIds === undefined) {
					delete draft.step5.deletedEventIds;
				} else {
					draft.step5.deletedEventIds = [...prevDeletedIds];
				}
			});
			selectionNotice = '';
		}
		closeEditPopover();
	}

	$effect(() => {
		if (editingEvent === null) return;
		const onKeydown = (event: KeyboardEvent) => {
			if (event.key !== 'Escape') return;
			event.preventDefault();
			cancelEditPopover();
		};
		window.addEventListener('keydown', onKeydown);
		return () => window.removeEventListener('keydown', onKeydown);
	});

	function saveEdit() {
		const key = editingEvent?.key;
		if (key === undefined) return;
		if (editingMockSlot !== null) {
			if (editMockDateValidation === null || !editMockDateValidation.ok) {
				editPopoverError = editMockDateError;
				return;
			}
			const d1 = classPeriodsFromMockPeriods(editMockDay1Off);
			const d2 = classPeriodsFromMockPeriods(editMockDay2Off);
			if (d1 === null || d2 === null) {
				editPopoverError = 'Select at least 1 mock period for both days.';
				return;
			}
			update((draft) => {
				draft.step4.pairs[editingMockSlot] = editMockDateValidation.dates;
				draft.step4.mockPeriods = {
					...draft.step4.mockPeriods,
					[editingMockSlot]: [d1, d2]
				};
				draft.step5.eventEdits = draft.step5.eventEdits.filter((e) => e.eventKey !== key);
			});
			editMockPendingPlacement = null;
			closeEditPopover();
			return;
		}
		if (editPartialConflict !== null) {
			editPopoverError = editPartialConflict;
			return;
		}
		if (
			editingEvent?.type === 'partial' &&
			key !== 'step1:startDate' &&
			key !== 'step4:singles:bbq' &&
			editClassPeriods.length === 0
		) {
			editPopoverError = 'Select 1–7 periods with no class.';
			return;
		}
		if (key === 'step4:pairs:g8FieldTrip') {
			const dates = validG8FieldTripRange(editDate, editEndDate || editDate);
			if (dates === null) {
				editPopoverError =
					'Choose consecutive weekdays within the semester that are free of holidays and exams (end date on or after start date).';
				return;
			}
			update((draft) => {
				draft.step4.pairs.g8FieldTrip = dates;
				draft.step4.g8FieldTripOn = true;
				draft.step5.eventEdits = draft.step5.eventEdits.filter((e) => e.eventKey !== key);
			});
			closeEditPopover();
			return;
		}
		const targetOverride =
			editingEvent?.customId !== undefined && editTarget !== editingEvent.target
				? editTarget
				: undefined;
		update((draft) => {
			const existingIndex = draft.step5.eventEdits.findIndex((e) => e.eventKey === key);
			const edit: WizardEventEdit = {
				eventKey: key,
				date: editDate || undefined,
				endDate: editEndDate || undefined,
				note: editNote || undefined,
				classPeriods: editClassPeriods.length > 0 ? [...editClassPeriods] : undefined,
				...(targetOverride !== undefined ? { target: targetOverride } : {})
			};
			if (existingIndex >= 0) {
				draft.step5.eventEdits[existingIndex] = edit;
			} else {
				draft.step5.eventEdits.push(edit);
			}
		});
		closeEditPopover();
	}

	function removeCustomEvent(customId: string) {
		const eventKey = `custom:${customId}`;
		const title = eventTitle(eventKey);
		update((draft) => {
			draft.step5.customEvents = draft.step5.customEvents.filter((c) => c.id !== customId);
			draft.step5.eventEdits = draft.step5.eventEdits.filter((e) => e.eventKey !== eventKey);
			markLoadedIdsDeleted(draft, [eventKey]);
		});
		if (armedEventKey === eventKey) disarmEvent(false);
		if (editingEvent?.customId === customId) closeEditPopover();
		selectionNotice = `${title} deleted.`;
	}

	function deleteEvent(event: PreviewRow) {
		const optional = optionalSchoolEventByKey(event.key);
		if (optional !== undefined) {
			cancelSchoolEvent(optional);
			return;
		}
		const mockSlot = g9MockSlotByKey(event.key);
		if (mockSlot !== null) {
			deleteG9Mock(mockSlot);
			return;
		}
		if (event.customId !== undefined) {
			removeCustomEvent(event.customId);
		}
	}

	let savedSemesterId = $state<string | null>(null);
	const savedSlug = $derived(
		wizardState.step1.schoolYear !== null && wizardState.step1.term !== null
			? `${wizardState.step1.schoolYear}-${wizardState.step1.term}`
			: null
	);

	async function saveSemester() {
		saveStatus = 'saving';
		saveError = null;
		savedSemesterId = null;

		try {
			const payload = buildSavePayload(wizardState, e2eTagFromUrl());
			const result = await client.mutation(api.esl.wizards.saveSemester, payload);

			const storage = typeof window !== 'undefined' ? window.sessionStorage : null;
			clearWizardState(storage);

			savedSemesterId = result.semesterId;
			saveStatus = 'success';
		} catch (err) {
			saveStatus = 'error';
			saveError = err instanceof Error ? err.message : 'Failed to save semester';
		}
	}

	function cancelWizard() {
		const storage = typeof window !== 'undefined' ? window.sessionStorage : null;
		clearWizardState(storage);
		goto('/esl/admin/semesters');
	}

	// ---- Edit mode (ticket #255): dry-run reconcile → summary → confirm → real save ----
	let editStatus: 'idle' | 'checking' | 'review' | 'saving' | 'success' | 'error' = $state('idle');
	let editSummary = $state<ReconcileSummary | null>(null);
	let editError = $state<string | null>(null);

	const removing = $derived(editSummary === null ? null : editSummary.removed);

	type EditActionPayload = ReturnType<typeof buildSavePayload> & {
		semesterId: Id<'esl_semesters'>;
		deleteEventIds?: Id<'esl_events'>[];
	};

	function editPayload(semesterId: Id<'esl_semesters'>): EditActionPayload {
		const payload = buildSavePayload(wizardState, e2eTagFromUrl());
		const deletedIds = wizardState.step5.deletedEventIds;
		return {
			...payload,
			semesterId,
			...(deletedIds !== undefined && deletedIds.length > 0
				? { deleteEventIds: deletedIds as Id<'esl_events'>[] }
				: {})
		};
	}

	function loadedSemesterId(): Id<'esl_semesters'> | null {
		const id = wizardState.semesterId;
		return id === null ? null : (id as Id<'esl_semesters'>);
	}

	async function startSave() {
		const semesterId = loadedSemesterId();
		if (semesterId === null) {
			editStatus = 'error';
			editError = 'No loaded semester to update — reopen the semester from the list.';
			return;
		}
		editStatus = 'checking';
		editError = null;
		try {
			editSummary = await client.mutation(api.esl.wizards.updateSemester, {
				...editPayload(semesterId),
				dryRun: true
			});
			editStatus = 'review';
		} catch (err) {
			editStatus = 'error';
			editError = err instanceof Error ? err.message : 'Failed to check the save.';
		}
	}

	async function applySave() {
		const semesterId = loadedSemesterId();
		if (semesterId === null) {
			editStatus = 'error';
			editError = 'No loaded semester to update — reopen the semester from the list.';
			return;
		}
		editStatus = 'saving';
		editError = null;
		try {
			await client.mutation(api.esl.wizards.updateSemester, {
				...editPayload(semesterId),
				dryRun: false
			});
			markSaved();
			const storage = typeof window !== 'undefined' ? window.sessionStorage : null;
			clearWizardState(storage);
			editStatus = 'success';
			await goto('/esl/admin/semesters');
		} catch (err) {
			editStatus = 'error';
			editError = err instanceof Error ? err.message : 'Failed to save semester';
		}
	}

	function keepEditing() {
		editSummary = null;
		editStatus = 'idle';
		editError = null;
	}
</script>

<div data-testid="wizard.step-5-panel" class="relative space-y-2.5">
	<!-- Header with actions -->
	<div class="flex flex-wrap items-center justify-between gap-2">
		<div class="flex items-baseline gap-2">
			<h2 class="text-foreground text-base font-semibold">
				{wizardState.step1.schoolYear ?? ''}
				{wizardState.step1.term ?? ''} Semester Calendar
			</h2>
			<span class="text-muted-foreground text-xs tabular-nums">
				{unifiedEvents.length} events
			</span>
		</div>
		<div class="flex items-center gap-2">
			<Button
				size="sm"
				variant="outline"
				onclick={() => openCustomModal()}
				data-testid="wizard.step-5-add-custom"
			>
				<CalendarPlus class="mr-1.5 size-3.5" />
				Add custom event
			</Button>
			<Button size="sm" variant="outline" onclick={cancelWizard} data-testid="wizard.step-5-cancel">
				Cancel
			</Button>
			{#if mode === 'edit'}
				<Button
					size="sm"
					disabled={editStatus === 'checking' || editStatus === 'saving' || editStatus === 'review'}
					onclick={startSave}
					data-testid="wizard.step-5-save"
					aria-busy={editStatus === 'checking' || editStatus === 'saving'}
				>
					{editStatus === 'checking' || editStatus === 'saving' ? 'Saving…' : 'Save changes'}
				</Button>
			{:else}
				<Button
					size="sm"
					disabled={saveStatus === 'saving' || unifiedEvents.length === 0}
					onclick={saveSemester}
					data-testid="wizard.step-5-save"
					aria-busy={saveStatus === 'saving'}
				>
					{saveStatus === 'saving'
						? 'Saving…'
						: requiredEventsComplete
							? 'Save semester'
							: 'Save semester draft'}
				</Button>
			{/if}
		</div>
	</div>

	<!-- Save status messages (create path) -->
	{#if mode === 'create' && saveStatus === 'success'}
		<div
			data-testid="wizard.step-5-save-success"
			class="rounded border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-900 dark:border-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-100"
			role="alert"
		>
			Semester saved successfully.
			{#if savedSemesterId !== null && savedSlug !== null}
				<a
					href={`/esl/admin/semesters/${savedSlug}`}
					data-testid="wizard.step-5-semester-link"
					class="ml-1 font-medium underline"
				>
					Open the semester
				</a>
			{/if}
		</div>
	{/if}

	<!-- Edit save flow: summary → (confirm if removals) → real save -->
	{#if mode === 'edit' && editSummary !== null && (editStatus === 'review' || editStatus === 'saving')}
		<div
			data-testid="wizard.step-5-edit-summary"
			aria-label="Save summary"
			class="space-y-3 rounded border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-100"
		>
			<h3 class="font-semibold">Save summary</h3>
			<p data-testid="wizard.step-5-summary-text">
				This save would add
				<span data-testid="wizard.step-5-summary-added">{editSummary.added}</span>
				row{editSummary.added === 1 ? '' : 's'}, change
				<span data-testid="wizard.step-5-summary-changed">{editSummary.changed}</span>
				row{editSummary.changed === 1 ? '' : 's'}, and remove
				<span data-testid="wizard.step-5-summary-removed">{editSummary.removed}</span>
				row{editSummary.removed === 1 ? '' : 's'}.
			</p>
			{#if editSummary.startDateChanged}
				<p>Start of school moves — classes shift with it.</p>
			{/if}
			{#if removing !== null && removing > 0}
				<div
					data-testid="wizard.step-5-confirm"
					role="alert"
					class="rounded border border-red-300 bg-red-50 px-3 py-2 text-red-900 dark:border-red-700 dark:bg-red-950/30 dark:text-red-100"
				>
					<p class="font-medium">
						{removing} event row{removing === 1 ? '' : 's'} will be removed from the saved semester:
					</p>
					<ul class="list-disc pl-5">
						{#each editSummary.removedEvents as row (row.eventId)}
							<li>{row.title} on {row.date}</li>
						{/each}
					</ul>
				</div>
			{/if}
			<div class="flex items-center gap-2">
				<Button
					data-testid="wizard.step-5-apply"
					onclick={applySave}
					disabled={editStatus === 'saving'}
				>
					{removing !== null && removing > 0 ? 'Confirm & save' : 'Apply changes'}
				</Button>
				<Button variant="outline" onclick={keepEditing} disabled={editStatus === 'saving'}>
					Keep editing
				</Button>
			</div>
		</div>
	{/if}

	{#if mode === 'edit' && editStatus === 'success'}
		<div
			data-testid="wizard.step-5-save-success"
			class="rounded border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-900 dark:border-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-100"
			role="alert"
		>
			Semester updated.
		</div>
	{/if}

	{#if (mode === 'create' && saveStatus === 'error') || (mode === 'edit' && editStatus === 'error')}
		<div
			class="rounded border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-900 dark:border-red-700 dark:bg-red-950/30 dark:text-red-100"
			role="alert"
		>
			{mode === 'create' ? saveError : (editError ?? 'Failed to save semester')}
		</div>
	{/if}

	<!-- Sticky Unplaced & School Events Dock + Layer Filter Bar -->
	<div
		data-testid="wizard.step-5-dock"
		class="bg-muted/40 sticky top-14 z-20 space-y-1.5 rounded-lg border px-2.5 py-1.5 backdrop-blur"
	>
		<!-- Needs placement & optional school events (auto-collapses once everything is placed) -->
		{#if hasDockTopRow}
			<div class="flex flex-wrap items-center gap-1.5">
				{#if displayedPlaceholders.length > 0 || unconfiguredSchoolEvents.length > 0}
					<span class="text-muted-foreground text-[11px] font-semibold tracking-wider uppercase">
						Needs placement ({displayedPlaceholders.length + unconfiguredSchoolEvents.length}):
					</span>

					{#each displayedPlaceholders as item (item.key)}
						{const evenQuizKey = $derived(
							EVEN_QUIZ_KEYS.find((key) => item.key === `step4:ranges:${key}`)
						)}
						{const evenQuizState = $derived(
							evenQuizKey ? evenQuizPlaceholderState(evenQuizKey) : null
						)}
						<div
							class="inline-flex items-center gap-1 rounded-full border border-dashed px-2 py-0.5 text-xs transition-all {armedEventKey ===
							item.key
								? 'border-emerald-600 bg-emerald-600 text-white shadow-sm'
								: 'border-orange-400 bg-orange-50 text-orange-900 dark:border-orange-600 dark:bg-orange-950/40 dark:text-orange-100'}"
						>
							<button
								type="button"
								onclick={(e) => armEvent(item.key, e)}
								disabled={evenQuizKey !== undefined && !examsComplete}
								aria-pressed={armedEventKey === item.key}
								class="inline-flex items-center gap-1 font-medium enabled:hover:underline disabled:opacity-60"
							>
								<Plus class="size-3" />
								{item.title}
							</button>
							{#if evenQuizState === 'pending'}
								<span
									data-testid={`wizard.step-5-even-quiz-${evenQuizKey}-status`}
									class="text-[10px] opacity-80"
								>
									· Set from exam dates
								</span>
							{:else if evenQuizState === 'no-room'}
								<span
									data-testid={`wizard.step-5-even-quiz-${evenQuizKey}-status`}
									class="text-[10px] opacity-80"
								>
									· No room before this exam — place it manually
								</span>
							{/if}
						</div>
					{/each}

					{#each unconfiguredSchoolEvents as optionalEvent (optionalEvent.key)}
						{const dates = $derived(optionalSchoolEventDates(optionalEvent))}
						{const isOn = $derived(isOptionalSchoolEventOn(optionalEvent))}
						<div
							role="group"
							aria-label={optionalEvent.label}
							aria-current={armedEventKey === optionalEvent.eventKey ? 'true' : undefined}
							onmouseenter={() => (hoveredEventKey = optionalEvent.eventKey)}
							onmouseleave={() => {
								if (hoveredEventKey === optionalEvent.eventKey) hoveredEventKey = null;
							}}
							class="inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs transition-all {armedEventKey ===
							optionalEvent.eventKey
								? 'border-emerald-600 bg-emerald-600 text-white'
								: 'bg-card border-border text-foreground'}"
						>
							<input
								type="checkbox"
								checked={isOn}
								onchange={(event) =>
									setOptionalSchoolEvent(optionalEvent.key, event.currentTarget.checked)}
								aria-label={`${optionalEvent.label} happens this semester`}
							/>
							<button
								type="button"
								onclick={(e) => armEvent(optionalEvent.eventKey, e)}
								aria-pressed={armedEventKey === optionalEvent.eventKey}
								class="font-medium hover:underline"
							>
								{optionalEvent.label}
							</button>
							{#if dates.length > 0}
								<span class="text-[10px] tabular-nums opacity-75">
									{formatPreviewDateRange(dates[0], dates.at(-1))}
								</span>
							{/if}
							{#if isOn}
								<button
									type="button"
									class="ml-0.5 text-[10px] underline opacity-80 hover:opacity-100"
									aria-label={`Cancel ${optionalEvent.label} for this semester`}
									onclick={() => cancelSchoolEvent(optionalEvent)}
								>
									Cancel
								</button>
							{/if}
						</div>
					{/each}
				{/if}

				{#if armedEventKey}
					<p
						role="status"
						class="ml-auto flex items-center gap-2 rounded-full bg-emerald-600 px-2.5 py-0.5 text-xs font-medium text-white"
					>
						<span>{selectionNotice}</span>
						<button type="button" onclick={() => disarmEvent()} class="underline">Cancel</button>
						<span class="text-[10px] opacity-80">(Esc)</span>
					</p>
				{:else if selectionNotice}
					<p role="status" class="text-muted-foreground ml-auto text-xs">{selectionNotice}</p>
				{/if}
			</div>
		{/if}

		<!-- Exclusive single-layer toggle strip + Block legend -->
		<div
			data-testid="wizard.step-5-layers"
			class="flex flex-wrap items-center gap-1.5 {hasDockTopRow ? 'border-t pt-1.5' : ''}"
		>
			<span
				class="text-muted-foreground mr-1 inline-flex items-center gap-1 text-[11px] font-medium"
			>
				<Filter class="size-3" />
				Layers:
			</span>
			<button
				type="button"
				onclick={() => (selectedLayer = null)}
				aria-pressed={selectedLayer === null}
				data-testid="wizard.step-5-layer-all"
				class="inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors {selectedLayer ===
				null
					? 'border-emerald-700 bg-emerald-700 text-white'
					: 'bg-card border-border text-muted-foreground hover:text-foreground'}"
			>
				All
			</button>
			{#each STEP5_TOGGLEABLE_LAYERS as cat (cat.id)}
				{const selected = $derived(selectedLayer === cat.id)}
				{const dimmed = $derived(selectedLayer !== null && !selected)}
				<button
					type="button"
					onclick={() => toggleLayer(cat.id)}
					aria-pressed={selected}
					data-testid={`wizard.step-5-layer-${cat.id}`}
					class="inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium transition-all {selected
						? 'border-emerald-600 bg-emerald-50 text-emerald-950 ring-1 ring-emerald-600 dark:border-emerald-500 dark:bg-emerald-950/60 dark:text-emerald-100'
						: dimmed
							? 'border-border/60 text-muted-foreground bg-transparent opacity-55 hover:opacity-100'
							: 'bg-card border-border text-foreground hover:bg-muted/60'}"
				>
					<span class="size-2 rounded-full {cat.dotClass}"></span>
					{cat.label}
				</button>
			{/each}

			{#if blockBands.length > 0}
				<div class="ml-auto flex items-center gap-3 text-[11px]">
					{#each blockBands as band (band.key)}
						<span class="inline-flex items-center gap-1 font-medium {band.accentText}">
							<span class="h-2.5 w-1 rounded-full {band.accentBg}"></span>
							{band.label}
						</span>
					{/each}
				</div>
			{/if}
		</div>
	</div>

	<!-- Full-width Calendar Grid with Spanning Bars -->
	<div
		data-testid="wizard.step-5-calendar"
		class="bg-card overflow-x-auto rounded-lg border shadow-xs"
	>
		<div class="min-w-[740px]" data-testid="wizard.step-5-calendar.month-col">
			<!-- Header row -->
			<div
				class="bg-muted/50 text-muted-foreground grid grid-cols-[2.75rem_3rem_repeat(5,minmax(0,1fr))] border-b text-[11px] font-bold tracking-wider uppercase"
			>
				<div class="flex items-center justify-center py-1.5">MTH</div>
				<div class="flex items-center justify-center border-r py-1.5">WK</div>
				{#each WEEKDAYS as day (day)}
					<div class="border-r px-2 py-1.5 text-right last:border-r-0">{day}</div>
				{/each}
			</div>

			<!-- Calendar Body: single outer grid so month bands merge cleanly -->
			<div class="grid grid-cols-[2.75rem_3rem_minmax(0,1fr)]">
				<!-- Centered Month Labels Overlay -->
				{#each runs as run (run.label)}
					<div
						data-testid={`wizard.step-5-calendar.month-${run.label}`}
						style="grid-column: 1; grid-row: {run.startRow + 1} / span {run.rows};"
						class="pointer-events-none z-10 flex items-center justify-center text-[10px] font-bold tracking-widest {run.outOfRange
							? 'text-muted-foreground'
							: 'text-foreground'}"
					>
						{run.label}
					</div>
				{/each}

				<!-- Week Rows -->
				{#each weeks as week, rowIdx (week.monday)}
					{const weekdays = $derived(week.days.filter((d) => !d.isWeekend))}
					{const weekLayout = $derived(layoutWeekBars(week, multiDayEvents))}
					{const weekBlockSegments = $derived(blockSegmentsForWeek(week, blockBands))}
					{const weekMonthSegments = $derived(monthSegmentsForWeek(week))}
					{const nextWeekFirstMonth = $derived(
						rowIdx < weeks.length - 1
							? (monthSegmentsForWeek(weeks[rowIdx + 1]!)[0]?.monthKey ?? null)
							: null
					)}
					{const boundary = $derived(isCleanWeekBoundary(rowIdx))}
					{const isSplitWeek = $derived(weekBlockSegments.length > 1)}
					{const isLastWeek = $derived(rowIdx === weeks.length - 1)}

					<!-- Month Gutter Cell with Proportional Divider on Straddle Weeks -->
					<div
						data-testid={`wizard.step-5-calendar.week-${week.weekIndex}-month-cell`}
						style="grid-column: 1; grid-row: {rowIdx + 1};"
						class="flex flex-col border-r"
					>
						{#each weekMonthSegments as seg, segIdx (seg.monthKey)}
							{const hasDarkBottom = $derived(
								segIdx < weekMonthSegments.length - 1 ||
									(!isLastWeek &&
										nextWeekFirstMonth !== null &&
										nextWeekFirstMonth !== seg.monthKey)
							)}
							<div
								data-month-segment={seg.label}
								data-month-days={seg.days}
								data-month-divider-bottom={hasDarkBottom ? 'true' : undefined}
								style="flex-grow: {seg.days};"
								title={seg.label}
								class="w-full {seg.outOfRange ? 'bg-muted/60' : 'bg-muted/30'} {hasDarkBottom
									? 'border-b border-b-slate-600 dark:border-b-slate-300'
									: ''}"
							></div>
						{/each}
					</div>

					<!-- Week Number Gutter Cell with Proportional Block Bar -->
					<div
						data-testid={`wizard.step-5-calendar.week-${week.weekIndex}-number`}
						style="grid-column: 2; grid-row: {rowIdx + 1};"
						class="relative flex flex-col items-center justify-center border-r bg-emerald-950 pl-1 text-white {isLastWeek
							? 'border-b-0'
							: 'border-b'} {boundary ? 'border-t-foreground/30 border-t-2' : ''}"
						title={weekBlockTooltip(week.weekIndex, weekBlockSegments)}
					>
						{#if weekBlockSegments.length > 0}
							<div
								data-testid={`wizard.step-5-calendar.week-${week.weekIndex}-block-bar`}
								class="absolute inset-y-0 left-0 flex w-1.5 flex-col overflow-hidden"
							>
								{#each weekBlockSegments as seg (seg.band.key)}
									<span
										data-block-segment={seg.band.key}
										data-block-days={seg.days}
										class="w-full {seg.band.accentBg}"
										style="flex-grow: {seg.days};"
									></span>
								{/each}
							</div>
						{/if}
						<span class="text-xs font-extrabold">{week.weekIndex}</span>
						{#if isSplitWeek}
							<span class="text-[8px] font-semibold tracking-tight uppercase opacity-85">
								{weekBlockSegments.map((s) => shortBlockCode(s.band.label)).join('/')}
							</span>
						{:else if boundary && weekBlockSegments[0]}
							<span class="text-[8px] font-semibold tracking-wider uppercase opacity-80">
								{shortBlockCode(weekBlockSegments[0].band.label)}
							</span>
						{/if}
					</div>

					<!-- Mon–Fri Week Canvas -->
					<div
						style="grid-column: 3; grid-row: {rowIdx + 1};"
						class="relative {boundary ? 'border-t-foreground/30 border-t-2' : ''}"
					>
						<!-- Layer 1: Day Cell Backdrops & Single-day Event Chips -->
						<div class="grid grid-cols-5">
							{#each weekdays as day, colIdx (day.date)}
								{const isHighlighted = $derived(highlightedDates.has(day.date))}
								{const isOldHighlighted = $derived(oldHighlightedDates.has(day.date))}
								{const dayEvents = $derived(singleDayEventsByDate.get(day.date) ?? [])}
								{const isOffDay = $derived(day.offName !== null || noSchoolDates.has(day.date))}
								{const prevDay = $derived(colIdx > 0 ? weekdays[colIdx - 1] : null)}
								{const dayBand = $derived(day.inRange ? blockForDate(day.date, blockBands) : null)}
								{const prevDayBand = $derived(
									prevDay && prevDay.inRange ? blockForDate(prevDay.date, blockBands) : null
								)}
								{const isMidWeekBlockSplit = $derived(
									dayBand !== null && prevDayBand !== null && dayBand.key !== prevDayBand.key
								)}
								{const monthEdge = $derived(dayMonthBoundary(weeks, rowIdx, colIdx))}
								<div
									role="button"
									tabindex={day.inRange ? 0 : -1}
									aria-label={day.date}
									data-testid={`wizard.step-5-calendar.date-${day.date}`}
									data-date={day.date}
									data-off-day={isOffDay ? 'true' : undefined}
									data-month-boundary-right={monthEdge.right ? 'true' : undefined}
									data-month-boundary-bottom={monthEdge.bottom ? 'true' : undefined}
									onclick={() => day.inRange && openCalendarEdit(day.date)}
									onkeydown={(e) => {
										if (day.inRange && (e.key === 'Enter' || e.key === ' ')) {
											e.preventDefault();
											openCalendarEdit(day.date);
										}
									}}
									onmouseenter={() => (hoveredCalendarDate = day.date)}
									onmouseleave={() => {
										if (hoveredCalendarDate === day.date) hoveredCalendarDate = null;
									}}
									class="group relative flex min-h-9 flex-col transition-colors {colIdx === 4
										? 'border-r-0'
										: monthEdge.right
											? 'border-r border-r-slate-600 dark:border-r-slate-300'
											: 'border-r'} {isLastWeek
										? 'border-b-0'
										: monthEdge.bottom
											? 'border-b border-b-slate-600 dark:border-b-slate-300'
											: 'border-b'} {isMidWeekBlockSplit && dayBand
										? `border-l-2 ${dayBand.borderLeftClass}`
										: ''} {day.inRange
										? isHighlighted
											? 'bg-emerald-100/80 ring-2 ring-emerald-600 ring-inset dark:bg-emerald-900/40'
											: isOldHighlighted
												? 'bg-emerald-50/70 ring-1 ring-emerald-200 ring-inset dark:bg-emerald-950/30 dark:ring-emerald-800'
												: isOffDay
													? 'text-muted-foreground bg-stone-200/75 dark:bg-stone-800/70'
													: 'bg-card hover:bg-muted/30'
										: 'bg-muted/50 text-muted-foreground/40'} {day.inRange
										? armedEventKey
											? 'cursor-crosshair'
											: 'cursor-pointer'
										: 'cursor-default'}"
								>
									<!-- Date Number Header -->
									<div class="flex items-center justify-between px-1.5 pt-0.5">
										{#if isHighlighted && armedEventTitle}
											<span
												class="truncate rounded bg-emerald-600/20 px-1 text-[9px] leading-4 font-bold text-emerald-900 dark:text-emerald-100"
											>
												{armedEventTitle}
											</span>
										{:else}
											<span></span>
										{/if}
										<span
											class="text-[11px] leading-4 tabular-nums {day.inRange
												? day.date.endsWith('-01')
													? 'text-foreground font-bold'
													: 'text-foreground/80 font-semibold'
												: 'text-muted-foreground/40 font-semibold'}"
										>
											{formatCalendarDayLabel(day.date)}
										</span>
									</div>

									<!-- Spacer matching the week's spanning bar lanes -->
									{#if weekLayout.laneCount > 0}
										<div style="height: {weekLayout.laneCount * 20 + 3}px;"></div>
									{/if}

									<!-- Single-day event chips (omitted when empty to keep rows compact) -->
									{#if dayEvents.length > 0}
										<div
											class="mt-auto flex flex-col gap-0.5 px-1 pb-1 {weekLayout.laneCount === 0
												? 'pt-0.5'
												: ''} {armedEventKey ? 'pointer-events-none' : ''}"
										>
											{#each dayEvents as ev (ev.key)}
												{const vis = $derived(eventVisual(ev))}
												{const readOnly = $derived(
													ev.source === 'step2' || ev.key === 'step1:startDate'
												)}
												<button
													type="button"
													data-event-key={ev.key}
													onclick={(e) => handleCalendarEventClick(ev, e)}
													onmouseenter={() => (hoveredEventKey = ev.key)}
													onmouseleave={() => {
														if (hoveredEventKey === ev.key) hoveredEventKey = null;
													}}
													aria-label={readOnly
														? `${ev.title} on ${formatShortDate(ev.date)}`
														: `Edit ${ev.title}`}
													class="flex h-[18px] w-full items-center gap-1 rounded border px-1.5 text-left text-[10px] leading-normal font-medium transition-all {vis.chipClass} {readOnly
														? 'cursor-default'
														: 'cursor-pointer hover:brightness-95'} {editingEvent?.key === ev.key ||
													hoveredEventKey === ev.key
														? 'ring-2 ring-emerald-500'
														: ''}"
													title={ev.type === 'partial' && ev.customId !== undefined
														? `${vis.shortTitle}${ev.note ? ` — ${ev.note}` : ''}`
														: `${ev.title}${ev.note && ev.note !== ev.title ? ` — ${ev.note}` : ''}`}
												>
													<span class="size-1.5 shrink-0 rounded-full {vis.dotClass}"></span>
													<span class="truncate">{vis.shortTitle}</span>
												</button>
											{/each}
										</div>
									{/if}
								</div>
							{/each}
						</div>

						<!-- Layer 2: Multi-day Spanning Bars overlaid right below the date numbers -->
						{#if weekLayout.bars.length > 0}
							<div
								class="pointer-events-none absolute inset-x-0 top-[19px] grid grid-cols-5 gap-y-0.5"
							>
								{#each weekLayout.bars as bar (`${bar.event.key}-${bar.lane}`)}
									{const vis = $derived(eventVisual(bar.event))}
									{const isHighlighted = $derived(
										editingEvent?.key === bar.event.key || hoveredEventKey === bar.event.key
									)}
									<button
										type="button"
										data-event-key={bar.event.key}
										style="grid-column: {bar.colStart} / span {bar.colSpan}; grid-row: {bar.lane +
											1};"
										onclick={(e) => handleCalendarEventClick(bar.event, e)}
										onmouseenter={() => (hoveredEventKey = bar.event.key)}
										onmouseleave={() => {
											if (hoveredEventKey === bar.event.key) hoveredEventKey = null;
										}}
										aria-label={`Edit ${bar.event.title}`}
										class="{armedEventKey
											? 'pointer-events-none'
											: 'pointer-events-auto'} flex h-[18px] items-center gap-1 overflow-hidden border px-1.5 text-left text-[10px] leading-normal font-semibold shadow-2xs transition-all {vis.barClass} {bar.continuesLeft
											? 'ml-0 rounded-l-none border-l-0'
											: 'ml-1 rounded-l'} {bar.continuesRight
											? 'mr-0 rounded-r-none border-r-0'
											: 'mr-1 rounded-r'} {isHighlighted
											? 'z-10 ring-2 ring-emerald-400 ring-offset-1'
											: 'hover:brightness-105'}"
										title={bar.event.type === 'g9_mock'
											? `${bar.event.title} (${formatPreviewDateRange(bar.event.date, bar.event.endDate)}) · ${formatMockTooltipPeriods(bar.event.dayClassPeriods)}`
											: `${bar.event.title} (${formatPreviewDateRange(bar.event.date, bar.event.endDate)}) · ${targetDisplayLabel(bar.event.target)}`}
									>
										{#if bar.continuesLeft}
											<CornerDownRight class="size-2.5 shrink-0 opacity-85" aria-hidden="true" />
										{/if}
										<span class="truncate">{bar.event.title}</span>
										{#if bar.colSpan >= 2 && !bar.continuesLeft}
											<span class="ml-auto shrink-0 text-[9px] opacity-80">
												{bar.event.type === 'g9_mock'
													? formatMockBarPeriods(bar.event.dayClassPeriods)
													: targetDisplayLabel(bar.event.target)}
											</span>
										{/if}
									</button>
								{/each}
							</div>
						{/if}
					</div>
				{/each}
			</div>
		</div>
	</div>

	<!-- Custom Event Modal -->
	{#if showCustomModal}
		<div
			role="dialog"
			aria-modal="true"
			aria-label="Add custom event"
			data-testid="wizard.step-5-custom-modal"
			class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
		>
			<div
				class="bg-card max-h-[90vh] w-full max-w-lg space-y-4 overflow-y-auto rounded-lg border p-6 shadow-xl"
			>
				<div class="flex items-center justify-between gap-2">
					<h3 class="text-lg font-semibold text-emerald-900 dark:text-emerald-100">
						Add custom event
					</h3>
					<button
						type="button"
						class="text-muted-foreground hover:text-foreground rounded p-1"
						onclick={closeCustomModal}
						aria-label="Close"
					>
						<X class="size-4" />
					</button>
				</div>

				<div class="grid grid-cols-2 gap-2" role="tablist" aria-label="Custom event type">
					<button
						type="button"
						role="tab"
						aria-selected={customTab === 'no_class'}
						class="rounded border px-3 py-2 text-left transition-colors {customTab === 'no_class'
							? 'border-amber-600 bg-amber-600 text-white'
							: 'border-border bg-card text-foreground hover:bg-muted'}"
						onclick={() => (customTab = 'no_class')}
					>
						<span class="block text-sm font-medium">No class / Partial</span>
						<span
							class="block text-[11px] {customTab === 'no_class'
								? 'text-amber-100'
								: 'text-muted-foreground'}">Cancel all or some periods</span
						>
					</button>
					<button
						type="button"
						role="tab"
						aria-selected={customTab === 'reminder'}
						class="rounded border px-3 py-2 text-left transition-colors {customTab === 'reminder'
							? 'border-emerald-700 bg-emerald-700 text-white'
							: 'border-border bg-card text-foreground hover:bg-muted'}"
						onclick={() => (customTab = 'reminder')}
					>
						<span class="block text-sm font-medium">Reminder</span>
						<span
							class="block text-[11px] {customTab === 'reminder'
								? 'text-emerald-100'
								: 'text-muted-foreground'}">Day note or week banner</span
						>
					</button>
				</div>

				{#if customTab === 'no_class'}
					<div class="space-y-3">
						<div>
							<label for="custom-date" class="text-foreground mb-1 block text-sm font-medium"
								>Date</label
							>
							<input
								id="custom-date"
								type="date"
								bind:value={customDate}
								class="border-border bg-background w-full rounded border px-3 py-2 text-sm outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500"
							/>
						</div>

						{#if existingPartialsOnCustomDate.length > 0}
							<div
								data-testid="wizard.step-5-custom-existing-partials"
								class="rounded border border-amber-300/80 bg-amber-50 px-3 py-2 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-100"
							>
								<span class="font-medium">Already on {formatShortDate(customDate)}:</span>
								{#each existingPartialsOnCustomDate as existing, i (existing.key)}
									{const off = $derived(
										formatPeriodRanges(offPeriodsFromClassPeriods(existing.classPeriods ?? []))
									)}
									{#if i > 0},
									{/if}
									{eslTargetShortLabel(existing.target)}{off ? ` (off ${off})` : ''}
								{/each}
							</div>
						{/if}

						<div>
							<label for="custom-note" class="text-foreground mb-1 block text-sm font-medium"
								>Note</label
							>
							<input
								id="custom-note"
								type="text"
								bind:value={customNote}
								class="border-border bg-background w-full rounded border px-3 py-2 text-sm outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500"
								placeholder="Reason shown on schedules (e.g. Assembly, Rehearsal)"
							/>
						</div>

						<div class="space-y-2.5">
							<div class="flex items-center justify-between">
								<span class="text-foreground text-sm font-medium">Groups</span>
								<button
									type="button"
									onclick={addCustomGroupRow}
									data-testid="wizard.step-5-add-group"
									class="inline-flex items-center gap-1 rounded border border-amber-600/40 bg-amber-50 px-2 py-1 text-xs font-medium text-amber-900 transition-colors hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200 dark:hover:bg-amber-950/70"
								>
									<Plus class="size-3.5" />
									Add another group
								</button>
							</div>

							{#each customGroups as group, idx (group.rowId)}
								<div
									data-testid={`wizard.step-5-group-row-${idx}`}
									class="bg-muted/30 space-y-2.5 rounded-lg border p-3"
								>
									<div class="flex flex-wrap items-center gap-2">
										<select
											aria-label={`Group ${idx + 1} target`}
											bind:value={group.target}
											data-testid={idx === 0
												? 'wizard.step-5-custom-target-meeting'
												: `wizard.step-5-custom-target-${idx}`}
											class="border-border bg-background min-w-36 flex-1 rounded border px-2.5 py-1.5 text-sm outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500"
										>
											{#each ESL_EVENT_TARGETS as option (option)}
												<option value={option}>{eslTargetLabel(option)}</option>
											{/each}
										</select>

										<div
											class="border-border bg-background inline-flex rounded border p-0.5 text-xs"
											role="group"
											aria-label={`Group ${idx + 1} scope`}
										>
											<button
												type="button"
												aria-pressed={group.mode === 'partial'}
												onclick={() => (group.mode = 'partial')}
												class="rounded px-2 py-1 font-medium transition-colors {group.mode ===
												'partial'
													? 'bg-amber-600 text-white'
													: 'text-muted-foreground hover:text-foreground'}"
											>
												Partial
											</button>
											<button
												type="button"
												aria-pressed={group.mode === 'no_class'}
												onclick={() => {
													group.mode = 'no_class';
													group.classPeriods = [];
													group.periodWarning = false;
												}}
												class="rounded px-2 py-1 font-medium transition-colors {group.mode ===
												'no_class'
													? 'bg-amber-600 text-white'
													: 'text-muted-foreground hover:text-foreground'}"
											>
												All day
											</button>
										</div>

										{#if customGroups.length > 1}
											<button
												type="button"
												onclick={() => removeCustomGroupRow(group.rowId)}
												aria-label={`Remove group ${idx + 1}`}
												class="text-muted-foreground hover:text-destructive rounded p-1"
											>
												<Trash2 class="size-3.5" />
											</button>
										{/if}
									</div>

									{#if group.mode === 'partial'}
										<div>
											<span class="text-muted-foreground mb-1 block text-xs font-medium"
												>No-class periods</span
											>
											<PeriodPicker
												bind:periods={group.classPeriods}
												bind:warning={group.periodWarning}
											/>
										</div>
									{:else}
										<p class="text-muted-foreground text-xs">
											All periods cancelled for {eslTargetLabel(group.target)}.
										</p>
									{/if}

									{#if customGroups.length > 1}
										{#if group.useCustomNote}
											<div class="flex items-center gap-2">
												<input
													type="text"
													aria-label={`Group ${idx + 1} note`}
													bind:value={group.note}
													placeholder="Custom note for this group"
													class="border-border bg-background flex-1 rounded border px-2.5 py-1 text-xs outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500"
												/>
												<button
													type="button"
													onclick={() => {
														group.useCustomNote = false;
														group.note = '';
													}}
													class="text-muted-foreground hover:text-foreground text-[11px] underline"
												>
													Use shared note
												</button>
											</div>
										{:else}
											<button
												type="button"
												onclick={() => {
													group.useCustomNote = true;
													group.note = customNote;
												}}
												class="text-muted-foreground hover:text-foreground text-[11px] underline"
											>
												Different note for this group
											</button>
										{/if}
									{/if}
								</div>
							{/each}
						</div>

						{#if customPartialConflict}
							<p
								data-testid="wizard.step-5-custom-conflict"
								role="alert"
								class="rounded border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-800 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200"
							>
								{customPartialConflict}
							</p>
						{/if}
					</div>
				{:else}
					<div class="space-y-3">
						<div>
							<label
								for="custom-reminder-target"
								class="text-foreground mb-1 block text-sm font-medium">Target</label
							>
							<select
								id="custom-reminder-target"
								bind:value={reminderTarget}
								data-testid="wizard.step-5-custom-target-banner"
								class="border-border bg-background w-full rounded border px-3 py-2 text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500"
							>
								{#each ESL_EVENT_TARGETS as option (option)}
									<option value={option}>{eslTargetLabel(option)}</option>
								{/each}
							</select>
						</div>
						<div class="grid grid-cols-2 gap-3">
							<div>
								<label
									for="custom-reminder-start"
									class="text-foreground mb-1 block text-sm font-medium">Date</label
								>
								<input
									id="custom-reminder-start"
									type="date"
									bind:value={reminderStartDate}
									class="border-border bg-background w-full rounded border px-3 py-2 text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500"
								/>
							</div>
							<div>
								<label
									for="custom-reminder-end"
									class="text-foreground mb-1 block text-sm font-medium"
									>End date <span class="text-muted-foreground font-normal">(optional)</span></label
								>
								<input
									id="custom-reminder-end"
									type="date"
									bind:value={reminderEndDate}
									min={reminderStartDate || undefined}
									class="border-border bg-background w-full rounded border px-3 py-2 text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500"
								/>
							</div>
						</div>
						<p class="text-muted-foreground text-xs">
							Leave end date blank for a single-day note, or add an end date to span a banner across
							the week. Classes still run as usual.
						</p>
						<div>
							<label
								for="custom-reminder-text"
								class="text-foreground mb-1 block text-sm font-medium">Reminder text</label
							>
							<input
								id="custom-reminder-text"
								type="text"
								bind:value={reminderText}
								data-testid="wizard.step-5-custom-text"
								class="border-border bg-background w-full rounded border px-3 py-2 text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500"
								placeholder="e.g. Speech contest week, Collect permission slips"
							/>
						</div>
					</div>
				{/if}

				<div class="flex justify-end gap-2 pt-2">
					<Button variant="outline" onclick={closeCustomModal}>Cancel</Button>
					<Button
						disabled={!canAddCustom}
						onclick={addCustomEvent}
						data-testid="wizard.step-5-custom-add"
					>
						{customTab === 'no_class' && customGroups.length > 1
							? `Add ${customGroups.length} events`
							: 'Add event'}
					</Button>
				</div>
			</div>
		</div>
	{/if}

	<!-- Event Edit Dialog -->
	{#if editingEvent}
		{const vis = $derived(eventVisual(editingEvent))}
		<div
			class="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4"
			role="dialog"
			aria-modal="true"
			aria-label="Edit event"
			data-testid="wizard.step-5-edit-popover"
		>
			<div
				class="bg-card max-h-[90vh] w-full max-w-md space-y-3 overflow-y-auto rounded-xl border p-5 shadow-2xl"
			>
				<div class="flex items-start justify-between gap-2">
					<div class="space-y-1">
						<div class="flex items-center gap-2">
							<span class="size-2.5 rounded-full {vis.dotClass}"></span>
							<span class="text-muted-foreground text-xs font-medium">{vis.categoryLabel}</span>
							<span class="bg-muted rounded px-1.5 py-0.5 text-[10px] font-medium">
								{targetDisplayLabel(editingEvent.target)}
							</span>
						</div>
						<h4 class="text-foreground text-base font-semibold">{editingEvent.title}</h4>
					</div>
					<button
						type="button"
						class="text-muted-foreground hover:text-foreground rounded p-1"
						onclick={cancelEditPopover}
						aria-label="Close"
					>
						<X class="size-4" />
					</button>
				</div>

				<!-- Direct calendar re-placement action -->
				<div class="flex flex-wrap items-center gap-2 border-y py-2.5">
					<Button
						size="sm"
						variant="outline"
						onclick={(e) => {
							if (editingEvent === null) return;
							const pending = editMockPendingPlacement;
							const key = editingEvent.key;
							if (pending !== null) {
								cancelEditPopover();
								armEvent(key, e);
							} else {
								armEvent(key, e);
							}
						}}
						aria-label={`Set or move dates for ${editingEvent.title}`}
					>
						<Move class="mr-1.5 size-3.5" />
						Move on calendar
					</Button>
					{#if editingEvent.customId !== undefined && (editingEvent.type === 'partial' || editingEvent.type === 'no_class')}
						<Button
							size="sm"
							variant="outline"
							data-testid="wizard.step-5-edit-add-group"
							onclick={() => {
								const dateToReuse = editDate || editingEvent?.date || '';
								closeEditPopover();
								openCustomModal('no_class', dateToReuse);
							}}
						>
							<Plus class="mr-1.5 size-3.5" />
							Add group on date
						</Button>
					{/if}
					{#if canDeleteEvent(editingEvent) && editMockPendingPlacement === null}
						<Button
							size="sm"
							variant="outline"
							class="text-destructive ml-auto"
							data-testid="wizard.step-5-edit-delete"
							aria-label={`Delete ${editingEvent.title}`}
							onclick={() => editingEvent && deleteEvent(editingEvent)}
						>
							<Trash2 class="mr-1.5 size-3.5" />
							Delete
						</Button>
					{/if}
				</div>

				{#if editingMockSlot !== null}
					<div>
						<label
							for="edit-event-date"
							class="text-muted-foreground mb-1 block text-xs font-medium">Day 1</label
						>
						<input
							id="edit-event-date"
							type="date"
							bind:value={editDate}
							oninput={handleEditDateInput}
							class="border-border bg-background w-full rounded border px-2 py-1.5 text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500"
						/>
						<p class="text-muted-foreground mt-1 text-xs">
							Day 2: {editMockDay2Date ? formatShortDate(editMockDay2Date) : '—'}
						</p>
					</div>
				{:else}
					<div>
						<label
							for="edit-event-date"
							class="text-muted-foreground mb-1 block text-xs font-medium">Date</label
						>
						<input
							id="edit-event-date"
							type="date"
							bind:value={editDate}
							oninput={handleEditDateInput}
							class="border-border bg-background w-full rounded border px-2 py-1.5 text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500"
						/>
					</div>
				{/if}
				{#if editingMockSlot === null && (editingEvent.endDate || editingEvent.type === 'reminder' || editingEvent.key === 'step4:pairs:g8FieldTrip')}
					<div>
						<label
							for="edit-event-end-date"
							class="text-muted-foreground mb-1 block text-xs font-medium"
							>End date (for ranged events)</label
						>
						<input
							id="edit-event-end-date"
							type="date"
							bind:value={editEndDate}
							class="border-border bg-background w-full rounded border px-2 py-1.5 text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500"
						/>
					</div>
				{/if}
				{#if !isNoteHiddenForEventType(editingEvent.type, editingEvent.reminderKind) && editingEvent.key !== 'step4:pairs:g8FieldTrip'}
					<div>
						<label
							for="edit-event-note"
							class="text-muted-foreground mb-1 block text-xs font-medium">Note</label
						>
						<textarea
							id="edit-event-note"
							bind:value={editNote}
							rows={2}
							class="border-border bg-background w-full rounded border px-2 py-1.5 text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500"
							placeholder="Optional detail"></textarea>
					</div>
				{/if}
				{#if editMockDateError || editPartialConflict || editPopoverError}
					<p class="text-destructive text-xs" role="alert">
						{editMockDateError ?? editPartialConflict ?? editPopoverError}
					</p>
				{/if}
				{#if editingEvent.customId !== undefined}
					<div>
						<label
							for="edit-event-target"
							class="text-muted-foreground mb-1 block text-xs font-medium">Target</label
						>
						<select
							id="edit-event-target"
							bind:value={editTarget}
							class="border-border bg-background w-full rounded border px-2 py-1.5 text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500"
						>
							{#each ESL_EVENT_TARGETS as option (option)}
								<option value={option}>{eslTargetLabel(option)}</option>
							{/each}
						</select>
					</div>
				{/if}
				{#if editingMockSlot !== null}
					<div class="space-y-2">
						<div
							data-testid="wizard.step-5-mock-day-1"
							class="border-border bg-background space-y-1.5 rounded-lg border p-2.5"
						>
							<div class="flex items-center justify-between gap-2">
								<span class="text-foreground text-xs font-semibold">
									{formatMockDayHeading(1, editDate)}
								</span>
								<button
									type="button"
									data-testid="wizard.step-5-mock-day-1-all-day"
									aria-pressed={editMockDay1Off.length === ESL_PERIOD_NUMBERS.length}
									onclick={() => toggleMockDayAllDay(1)}
									class="rounded border px-2 py-0.5 text-[11px] font-medium transition-colors {editMockDay1Off.length ===
									ESL_PERIOD_NUMBERS.length
										? 'border-amber-600 bg-amber-600 text-white dark:border-amber-500 dark:bg-amber-600'
										: 'border-border bg-card text-foreground hover:border-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/30'}"
								>
									All day
								</button>
							</div>
							<PeriodPicker
								bind:selectedOffPeriods={editMockDay1Off}
								allowAllDay
								selectedLabel="Mock"
								emptyHint="Select at least 1 mock period"
								gapClass="gap-1"
							/>
						</div>
						<div
							data-testid="wizard.step-5-mock-day-2"
							class="border-border bg-background space-y-1.5 rounded-lg border p-2.5"
						>
							<div class="flex items-center justify-between gap-2">
								<span class="text-foreground text-xs font-semibold">
									{formatMockDayHeading(2, editMockDay2Date)}
								</span>
								<button
									type="button"
									data-testid="wizard.step-5-mock-day-2-all-day"
									aria-pressed={editMockDay2Off.length === ESL_PERIOD_NUMBERS.length}
									onclick={() => toggleMockDayAllDay(2)}
									class="rounded border px-2 py-0.5 text-[11px] font-medium transition-colors {editMockDay2Off.length ===
									ESL_PERIOD_NUMBERS.length
										? 'border-amber-600 bg-amber-600 text-white dark:border-amber-500 dark:bg-amber-600'
										: 'border-border bg-card text-foreground hover:border-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/30'}"
								>
									All day
								</button>
							</div>
							<PeriodPicker
								bind:selectedOffPeriods={editMockDay2Off}
								allowAllDay
								selectedLabel="Mock"
								emptyHint="Select at least 1 mock period"
								gapClass="gap-1"
							/>
						</div>
					</div>
				{/if}
				{#if editingEvent.type === 'partial' && editingEvent.key !== 'step1:startDate' && editingEvent.key !== 'step4:singles:bbq'}
					<div>
						<span class="text-muted-foreground mb-1 block text-xs font-medium"
							>No-class periods</span
						>
						<PeriodPicker
							bind:periods={editClassPeriods}
							bind:warning={editPeriodWarning}
							gapClass="gap-1"
						/>
					</div>
				{/if}
				<div class="flex justify-end gap-2 pt-1">
					<Button variant="outline" size="sm" onclick={cancelEditPopover}>Cancel</Button>
					<Button
						size="sm"
						disabled={editMockDateError !== null ||
							editMockPeriodsMissing ||
							editPartialConflict !== null ||
							(editingEvent.type === 'partial' &&
								editingEvent.key !== 'step1:startDate' &&
								editingEvent.key !== 'step4:singles:bbq' &&
								editClassPeriods.length === 0)}
						onclick={saveEdit}
					>
						Save changes
					</Button>
				</div>
			</div>
		</div>
	{/if}

	<WizardCursorLabel
		label={armedEventTitle}
		invalidReason={armedCursorInvalidReason}
		x={cursorPos?.x ?? null}
		y={cursorPos?.y ?? null}
		testId="wizard.step-5-cursor-label"
	/>
</div>
