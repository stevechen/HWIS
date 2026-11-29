<script lang="ts">
	import { SvelteSet } from 'svelte/reactivity';
	import { goto } from '$app/navigation';
	import { useConvexClient } from 'convex-svelte';
	import { api } from '$convex/_generated/api';
	import { g9MockDates, isNoteHiddenForEventType } from '$convex/shared/esl_events';
	import type { ReconcileSummary } from '$convex/esl/wizards';
	import type { Id } from '$convex/_generated/dataModel';
	import { Button } from '$lib/components/ui/button';
	import { e2eTagFromUrl } from '$lib/e2e-tag';
	import CalendarPreview from './CalendarPreview.svelte';
	import { EVEN_QUIZ_KEYS, evenQuizDefaults, type EvenQuizKey } from './even-quiz';
	import {
		EXAM_SLOT_CLASS_DAYS,
		addDays,
		blockDueDateDefaults,
		buildPreviewWeeks,
		clilQuizWindow,
		collectClassDays,
		examOrderViolation,
		isWeekend,
		mondayOfWeek,
		schoolWeekDates,
		type ExamSlot,
		type MockOffDay,
		type PreviewWeek
	} from './wizard-dates';
	import { buildPreviewRows, buildSavePayload, type PreviewRow } from './wizard-save';
	import {
		buildPreviewSections,
		formatPreviewDateRange,
		formatSectionRange,
		formatShortDate
	} from './wizard-blocks';
	import {
		clearWizardState,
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
	 * Create mode only: fill the even quizzes whenever all three exam ranges
	 * are present — a restored session, or the older five-step flow where the
	 * exams were placed before this panel mounted. Edit mode never writes on
	 * open, so a saved semester's windows stay exactly as loaded.
	 */
	let evenQuizSyncSignature = '';
	$effect(() => {
		if (mode === 'edit' || !examsComplete) return;
		const signature = [...exams]
			.map((exam) => `${exam.label}:${exam.dates.join(',')}`)
			.sort()
			.join('|');
		if (signature === evenQuizSyncSignature) return;
		evenQuizSyncSignature = signature;
		update((draft) => applyEvenQuizDefaults(draft, draft.step3.exams));
	});
	const optionalSchoolEvents = [
		{ key: 'annivOn', label: 'School Anniversary' },
		{ key: 'bbqOn', label: 'BBQ' },
		{ key: 'sportsOn', label: 'Sports Day' }
	] as const;

	// Preview rows (Steps 1-5, edits applied) share one builder with the
	// save payload, so preview and saved events can never disagree.
	const unifiedEvents = $derived(buildPreviewRows(wizardState));
	const listEvents = $derived(unifiedEvents);
	function optionalEventId(key: (typeof optionalSchoolEvents)[number]['key']) {
		return key === 'annivOn' ? 'anniv' : key === 'bbqOn' ? 'bbq' : 'sports';
	}
	const unconfiguredSchoolEvents = $derived(
		optionalSchoolEvents.filter(
			(item) =>
				!unifiedEvents.some((event) => event.key === `step4:singles:${optionalEventId(item.key)}`)
		)
	);
	const setupPlaceholders = $derived.by(() => {
		const configured = new Set(unifiedEvents.map((event) => event.key));
		const mocks =
			wizardState.step1.term === 'S2'
				? [
						{ key: 'step4:pairs:mock1', title: 'G9 Mock 1', block: 'block-1' },
						{ key: 'step4:pairs:mock2', title: 'G9 Mock 2', block: 'block-2' },
						{ key: 'step4:pairs:mock3', title: 'G9 Mock 3', block: 'block-3' }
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
				mock: wizardState.step1.term === 'S2' ? mocks[2] : mocks[1],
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
	/** Even quiz rows shown before the block structure can exist. */
	const evenQuizPlaceholderKeys = new Set<string>(
		EVEN_QUIZ_KEYS.map((key) => `step4:ranges:${key}`)
	);
	const requiredEventsComplete = $derived(
		setupPlaceholders.length === 0 &&
			unconfiguredSchoolEvents.every(
				(item) =>
					!wizardState.step4[item.key] ||
					wizardState.step4.singles[optionalEventId(item.key)] !== null
			)
	);
	let hoveredEventKey = $state<string | null>(null);
	let armedEventKey = $state<string | null>(null);
	let selectionNotice = $state('');
	const hoveredEventDates = $derived.by(() => {
		const activeKey = hoveredEventKey ?? armedEventKey;
		const event = unifiedEvents.find((candidate) => candidate.key === activeKey);
		if (event === undefined) {
			if (activeKey === 'step4:singles:anniv') {
				return wizardState.step4.singles.anniv ? [wizardState.step4.singles.anniv] : [];
			}
			if (activeKey === 'step4:singles:bbq') {
				return wizardState.step4.singles.bbq ? [wizardState.step4.singles.bbq] : [];
			}
			if (activeKey === 'step4:singles:sports') {
				return wizardState.step4.singles.sports ? [wizardState.step4.singles.sports] : [];
			}
			return [];
		}
		const end = event.endDate ?? event.date;
		const dates: string[] = [];
		for (let date = event.date; date <= end && dates.length < 80; date = addDays(date, 1)) {
			dates.push(date);
		}
		return dates;
	});

	// Block axis: one section per ESL block (each closes on its exam), plus a
	// tail for anything after the Final. Missing exam anchors fall back to a
	// flat date sort (see wizard-blocks).
	const previewSections = $derived(
		buildPreviewSections(listEvents, exams, startDate ?? null, endDate ?? null)
	);

	// Calendar preview weeks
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

	// UI state
	let showCustomModal = $state(false);
	let customType = $state<'meeting' | 'banner'>('meeting');
	let customDate = $state('');
	let customEndDate = $state('');
	let customTarget = $state<'all' | 'CLIL' | 'Comm' | 'G7' | 'G8' | 'G9' | 'H1'>('all');
	let customSubType = $state<'partial' | 'no_class' | 'task'>('task');
	let customNote = $state('');
	let customClassPeriods = $state<number[]>([]);
	let customPeriodWarning = $state(false);
	let customBannerText = $state('');
	let editPopover: { event: PreviewRow | null; x: number; y: number } = $state({
		event: null,
		x: 0,
		y: 0
	});
	/** The rendered popover element — measured after paint to clamp position. */
	let editPopoverEl = $state<HTMLDivElement | null>(null);
	/** Key of the row serving as the CSS anchor while the popover is open. */
	let editAnchorKey = $state<string | null>(null);
	/**
	 * CSS anchor positioning (Baseline 2026 — Chrome 125+, Firefox 147+,
	 * Safari 27+) places the popover from the stylesheet relative to the
	 * clicked row; JS measurement below only runs on older browsers, and
	 * inline `left`/`top` must not be emitted when it does, or the inline
	 * insets would override the CSS placement.
	 */
	const cssAnchor =
		typeof window !== 'undefined' &&
		typeof CSS !== 'undefined' &&
		CSS.supports('anchor-name: --esl-edit-probe');
	let editDate = $state('');
	let editEndDate = $state('');
	let editNote = $state('');
	let editTarget = $state<'all' | 'CLIL' | 'Comm' | 'G7' | 'G8' | 'G9' | 'H1'>('all');
	let editClassPeriods = $state<number[]>([]);
	let editPeriodWarning = $state(false);
	let saveStatus: 'idle' | 'saving' | 'success' | 'error' = $state('idle');
	let saveError = $state<string | null>(null);

	// ---- Block connectors (best effort, Step 5 only) -------------------
	// Four lines: one across the top, then one per block. Each block line
	// leaves the calendar at the bottom of the week that closes the block
	// (the Exam 1 / Exam 2 / Final week) and lands at the bottom of that
	// block's last event row. The two columns have different row heights, so
	// the lines slant — that slant is the grouping. Below `lg` the columns
	// stack, so the overlay is cleared.
	let panelEl = $state<HTMLElement>();
	let listEl = $state<HTMLElement>();
	let calendarEl = $state<HTMLElement>();
	let listPad = $state(0);
	let connectors = $state<{ key: string; d: string }[]>([]);
	const axisKey = $derived(
		previewSections.sections.map((section) => `${section.key}:${section.events.length}`).join('|')
	);

	type Rect = { top: number; bottom: number };

	/** Every rendered calendar day cell, in viewport coordinates. */
	function calendarRects(): Record<string, Rect> {
		const rects: Record<string, Rect> = {};
		if (panelEl === undefined) return rects;
		for (const cell of panelEl.querySelectorAll<HTMLElement>('[data-date]')) {
			const date = cell.dataset.date;
			if (date === undefined) continue;
			const rect = cell.getBoundingClientRect();
			if (rect.height <= 0) continue;
			rects[date] = { top: rect.top, bottom: rect.bottom };
		}
		return rects;
	}

	function spanForRange(rects: Record<string, Rect>, start: string, end: string): Rect | null {
		let top = Number.POSITIVE_INFINITY;
		let bottom = Number.NEGATIVE_INFINITY;
		for (const [date, rect] of Object.entries(rects)) {
			if (date < start || date > end) continue;
			if (rect.top < top) top = rect.top;
			if (rect.bottom > bottom) bottom = rect.bottom;
		}
		return top === Number.POSITIVE_INFINITY ? null : { top, bottom };
	}

	function calendarGrid(): HTMLElement | null {
		if (panelEl === undefined) return null;
		return panelEl.querySelector<HTMLElement>('[data-testid="wizard.step-5-calendar.month-col"]');
	}

	function clearAlignment() {
		if (listPad !== 0) listPad = 0;
		if (connectors.length > 0) connectors = [];
	}

	/** Nudge the list down (never up) so "above Block 1" sits level with the
	 * calendar's top edge — that makes connector 1 horizontal. */
	function measureAlignment() {
		if (!previewSections.aligned || panelEl === undefined || listEl === undefined) {
			clearAlignment();
			return;
		}
		if (typeof window === 'undefined' || !window.matchMedia('(min-width: 1024px)').matches) {
			clearAlignment();
			return;
		}
		const grid = calendarGrid();
		const firstSection = listEl.querySelector<HTMLElement>('[data-block-section]');
		if (grid === null || firstSection === null) {
			clearAlignment();
			return;
		}
		const pad = Math.max(
			0,
			Math.round(
				grid.getBoundingClientRect().top - firstSection.getBoundingClientRect().top + listPad
			)
		);
		if (pad !== listPad) listPad = pad;
		requestAnimationFrame(() => requestAnimationFrame(measureConnectors));
	}

	function measureConnectors() {
		if (!previewSections.aligned || panelEl === undefined || listEl === undefined) {
			connectors = [];
			return;
		}
		if (typeof window === 'undefined' || !window.matchMedia('(min-width: 1024px)').matches) {
			connectors = [];
			return;
		}
		const grid = calendarGrid();
		if (grid === null) {
			connectors = [];
			return;
		}
		const panelRect = panelEl.getBoundingClientRect();
		const gridRect = grid.getBoundingClientRect();
		const listRect = listEl.getBoundingClientRect();
		const x1 = Math.round(gridRect.right - panelRect.left);
		const x2 = Math.round(listRect.left - panelRect.left);
		if (x2 - x1 < 8) {
			connectors = [];
			return;
		}
		const rects = calendarRects();
		const next: { key: string; d: string }[] = [];

		// Top line starts on the corner under 'Fri': the bottom of the
		// Friday column header (right edge of the calendar, first week top).
		const firstCellTop = Object.values(rects).reduce(
			(min, r) => (r.top < min ? r.top : min),
			Number.POSITIVE_INFINITY
		);
		const topStartY =
			firstCellTop === Number.POSITIVE_INFINITY
				? Math.round(gridRect.top - panelRect.top)
				: Math.round(firstCellTop - panelRect.top);

		// 1. Calendar top → above the Block 1 header.
		const firstSection = listEl.querySelector<HTMLElement>('[data-block-section]');
		const listTop = Math.round(
			(firstSection?.getBoundingClientRect().top ?? listRect.top) - panelRect.top
		);
		const midX1 = Math.round((x1 + x2) / 2);
		next.push({
			key: 'top',
			d: `M ${x1} ${topStartY} C ${midX1} ${topStartY}, ${midX1} ${listTop}, ${x2} ${listTop}`
		});

		// 2–4. One line per block: closing week bottom → last event row bottom.
		for (const section of previewSections.sections) {
			if (section.kind !== 'block') continue;
			if (section.start === null || section.end === null || section.events.length === 0) continue;
			const span = spanForRange(rects, section.start, section.end);
			if (span === null) continue;
			const sectionEl = listEl.querySelector<HTMLElement>(`[data-block-section="${section.key}"]`);
			if (sectionEl === null) continue;
			const rows = sectionEl.querySelectorAll<HTMLElement>('[data-event-row]');
			const lastRow: Element = rows.length > 0 ? rows[rows.length - 1]! : sectionEl;
			const calBottom = section.key === 'block-3' ? gridRect.bottom : span.bottom;
			const y1 = Math.round(calBottom - panelRect.top);
			const y2 = Math.round(lastRow.getBoundingClientRect().bottom - panelRect.top);
			const midX = Math.round((x1 + x2) / 2);
			next.push({
				key: section.key,
				d: `M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`
			});
		}

		if (JSON.stringify(next) !== JSON.stringify(connectors)) connectors = next;
	}

	function connectorTone(key: string): string {
		switch (key) {
			case 'block-1':
				return 'text-emerald-500';
			case 'block-2':
				return 'text-sky-500';
			case 'block-3':
				return 'text-amber-500';
			default:
				return 'text-muted-foreground';
		}
	}

	$effect(() => {
		// Re-measure after paint whenever the block axis changes.
		if (axisKey.length === 0 && previewSections.sections.length === 0) return;
		const frame = requestAnimationFrame(() => measureAlignment());
		return () => cancelAnimationFrame(frame);
	});

	$effect(() => {
		if (typeof window === 'undefined') return;
		const remeasure = () => measureAlignment();
		window.addEventListener('resize', remeasure);
		const observer = new ResizeObserver(remeasure);
		if (calendarEl !== undefined) observer.observe(calendarEl);
		if (listEl !== undefined) observer.observe(listEl);
		if (panelEl !== undefined) observer.observe(panelEl);
		return () => {
			window.removeEventListener('resize', remeasure);
			observer.disconnect();
		};
	});

	function openCustomModal(type: 'meeting' | 'banner' = 'meeting') {
		customType = type;
		customDate = '';
		customEndDate = '';
		customTarget = 'all';
		customSubType = 'task';
		customNote = '';
		customClassPeriods = [];
		customPeriodWarning = false;
		showCustomModal = true;
	}

	function closeCustomModal() {
		showCustomModal = false;
	}

	function setOptionalSchoolEvent(event: 'annivOn' | 'bbqOn' | 'sportsOn', checked: boolean) {
		update((draft) => {
			draft.step4[event] = checked;
		});
	}

	function cancelSchoolEvent(event: 'anniv' | 'bbq' | 'sports') {
		update((draft) => {
			if (event === 'anniv') {
				draft.step4.annivOn = false;
				draft.step4.singles.anniv = null;
				draft.step4.singles.makeup = null;
				draft.step5.eventEdits = draft.step5.eventEdits.filter(
					(edit) =>
						edit.eventKey !== 'step4:singles:anniv' && edit.eventKey !== 'step4:singles:makeup'
				);
				return;
			}

			const toggle = event === 'bbq' ? 'bbqOn' : 'sportsOn';
			draft.step4[toggle] = false;
			draft.step4.singles[event] = null;
			draft.step5.eventEdits = draft.step5.eventEdits.filter(
				(edit) => edit.eventKey !== `step4:singles:${event}`
			);
		});
		if (armedEventKey === `step4:singles:${event}`) armedEventKey = null;
		selectionNotice = `${event === 'anniv' ? 'School Anniversary' : event === 'bbq' ? 'BBQ' : 'Sports Day'} cancelled for this semester.`;
	}

	function schoolEventIdFromKey(eventKey: string) {
		if (eventKey === 'step4:singles:anniv') return 'anniv';
		if (eventKey === 'step4:singles:bbq') return 'bbq';
		if (eventKey === 'step4:singles:sports') return 'sports';
		return null;
	}

	function cancelSchoolEventByKey(eventKey: string) {
		const event = schoolEventIdFromKey(eventKey);
		if (event !== null) cancelSchoolEvent(event);
	}

	/**
	 * Write the derived even quizzes, preserving hand-placed windows the same
	 * way the due dates are preserved: a row is only rewritten while it is
	 * empty or still equals the previous derivation. When a default row is
	 * re-derived, its stale edit override is dropped with it.
	 */
	function applyEvenQuizDefaults(draft: WizardState, previousExams: WizardState['step3']['exams']) {
		const start = draft.step1.startDate;
		if (!start) return;
		const offDayDates = draft.step2?.offDays.map((day) => day.date) ?? [];
		const next = evenQuizDefaults(start, draft.step3.exams, offDayDates);
		const old = evenQuizDefaults(start, previousExams, offDayDates);
		for (const key of EVEN_QUIZ_KEYS) {
			const current = draft.step4.ranges[key];
			const stillDefault =
				current === null || (old[key].length > 0 && current.join('|') === old[key].join('|'));
			if (!stillDefault) continue;
			const nextDates = next[key];
			draft.step4.ranges[key] = nextDates.length > 0 ? [...nextDates] : null;
			draft.step5.eventEdits = draft.step5.eventEdits.filter(
				(edit) => edit.eventKey !== `step4:ranges:${key}`
			);
		}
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

	function armEvent(eventKey: string) {
		if (eventKey === 'step1:startDate' || eventKey.startsWith('step2:offDays:')) return;
		// An even quiz is derived from its block's exam; before the exams
		// exist there is nothing to place around, so the row stays inert.
		const evenQuizKey = EVEN_QUIZ_KEYS.find((key) => eventKey === `step4:ranges:${key}`);
		if (evenQuizKey !== undefined && !examsComplete) return;
		armedEventKey = eventKey;
		selectionNotice = `Choose a date on the calendar for ${eventTitle(eventKey)}.`;
		closeEditPopover();
	}

	/** Placeholder status for an even quiz row: pending exams, no room, or set. */
	function evenQuizPlaceholderState(key: EvenQuizKey): 'pending' | 'no-room' {
		if (!examsComplete) return 'pending';
		return evenQuizDerived[key].length === 0 ? 'no-room' : 'pending';
	}

	function eventTitle(eventKey: string) {
		const configured = unifiedEvents.find((event) => event.key === eventKey);
		if (configured) return configured.title;
		const placeholder = setupPlaceholders.find((event) => event.key === eventKey);
		if (placeholder) return placeholder.title;
		if (eventKey === 'step4:singles:anniv') return 'School Anniversary';
		if (eventKey === 'step4:singles:bbq') return 'BBQ';
		if (eventKey === 'step4:singles:sports') return 'Sports Day';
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
			});
			return true;
		}
		if (parts[1] === 'pairs') {
			const id = parts[2] as keyof WizardState['step4']['pairs'] | undefined;
			if (!id || isWeekend(date) || unavailableDates.has(date)) return false;
			// Match `createG9MockGroup` (`g9MockDates`): two consecutive calendar weekdays,
			// neither falling on a weekend, off day, or exam day.
			const dates = g9MockDates(date);
			if (
				dates.length !== 2 ||
				dates.some((d) => isWeekend(d) || unavailableDates.has(d) || d > endDate)
			) {
				return false;
			}
			const mockNumber = Number(id.slice(4));
			for (const [siblingId, siblingDates] of Object.entries(wizardState.step4.pairs)) {
				if (siblingId === id || siblingDates === null || siblingDates.length === 0) continue;
				const siblingNumber = Number(siblingId.slice(4));
				if (siblingNumber < mockNumber && dates[0] <= siblingDates.at(-1)!) return false;
				if (siblingNumber > mockNumber && dates.at(-1)! >= siblingDates[0]) return false;
			}
			update((draft) => {
				draft.step4.pairs[id] = dates;
			});
			return true;
		}
		if (parts[1] !== 'ranges') return false;
		const id = parts[2] as keyof WizardState['step4']['ranges'] | undefined;
		if (!id || isWeekend(date) || unavailableDates.has(date)) return false;
		let dates: string[] = [];
		if (id.startsWith('q')) {
			const block = blockWindowForEvent(eventKey);
			dates = block ? clilQuizWindow(date, unavailableDates, 3, block.end) : [];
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
			if (!draft.step1.startDate) return;
			const oldDefaults = blockDueDateDefaults(
				draft.step1.startDate,
				previousExams,
				draft.step2.offDays.map((day) => day.date)
			);
			const nextDefaults = blockDueDateDefaults(
				draft.step1.startDate,
				draft.step3.exams,
				draft.step2.offDays.map((day) => day.date)
			);
			const passportKeys = ['pd1', 'pd2', 'pd3'] as const;
			const recordingKeys = ['rd1', 'rd2', 'rd3'] as const;
			for (let index = 0; index < 3; index++) {
				const passportKey = passportKeys[index];
				const recordingKey = recordingKeys[index];
				const oldDue = oldDefaults[index];
				const nextDue = nextDefaults[index];
				if (!passportKey || !recordingKey || !nextDue) continue;
				const passportEventKey = `step4:ranges:${passportKey}`;
				const recordingEventKey = `step4:ranges:${recordingKey}`;
				const currentPassport = draft.step4.ranges[passportKey];
				const currentRecording = draft.step4.ranges[recordingKey];
				if (
					currentPassport === null ||
					(oldDue && currentPassport.join('|') === oldDue.passport.join('|'))
				) {
					draft.step4.ranges[passportKey] = nextDue.passport;
					draft.step5.eventEdits = draft.step5.eventEdits.filter(
						(edit) => edit.eventKey !== passportEventKey
					);
				}
				if (
					currentRecording === null ||
					(oldDue && currentRecording.join('|') === oldDue.recording.join('|'))
				) {
					draft.step4.ranges[recordingKey] = nextDue.recording;
					draft.step5.eventEdits = draft.step5.eventEdits.filter(
						(edit) => edit.eventKey !== recordingEventKey
					);
				}
			}
			applyEvenQuizDefaults(draft, previousExams);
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
		if (customType === 'meeting') {
			if (!customDate || customNote.trim() === '') return;
			const maxId = Math.max(
				0,
				...wizardState.step5.customEvents.map((c) => {
					const m = c.id.match(/custom-(\d+)/);
					return m ? Number(m[1]) : 0;
				})
			);
			const id = `custom-${maxId + 1}`;
			update((draft) => {
				draft.step5.customEvents.push({
					id,
					type: 'meeting',
					date: customDate,
					target: customTarget,
					subType: customSubType,
					note: customNote || undefined,
					...(customSubType === 'partial' && customClassPeriods.length > 0
						? { classPeriods: [...customClassPeriods] }
						: {})
				});
			});
		} else {
			if (!customDate || !customEndDate || !customBannerText) return;
			const maxId = Math.max(
				0,
				...wizardState.step5.customEvents.map((c) => {
					const m = c.id.match(/custom-(\d+)/);
					return m ? Number(m[1]) : 0;
				})
			);
			const id = `custom-${maxId + 1}`;
			update((draft) => {
				draft.step5.customEvents.push({
					id,
					type: 'banner',
					target: customTarget,
					startDate: customDate,
					endDate: customEndDate,
					bannerText: customBannerText
				});
			});
		}
		closeCustomModal();
	}

	/** A selected event row owns the next calendar click; otherwise open the event editor. */
	function openCalendarEdit(date: string, event?: MouseEvent) {
		if (armedEventKey !== null) {
			if (placeSelectedEvent(date)) {
				selectionNotice = `${eventTitle(armedEventKey)} dates set to ${formatShortDate(date)}.`;
				armedEventKey = null;
			} else {
				selectionNotice = `That date does not fit ${eventTitle(armedEventKey)}. Choose another date.`;
			}
			return;
		}
		const row = unifiedEvents.find(
			(candidate) => candidate.date <= date && date <= (candidate.endDate ?? candidate.date)
		);
		if (row === undefined || row.source === 'step2' || row.key === 'step1:startDate') return;
		openEditPopover(row, event?.clientX ?? 0, event?.clientY ?? 0);
	}

	function openEditPopover(event: PreviewRow, clientX: number, clientY: number) {
		if (!event.editable) return;
		editAnchorKey = event.key;
		if (!cssAnchor) {
			// Seed from a rough estimate so the first paint lands near the
			// click; the measure-and-clamp effect below corrects it against
			// the real rendered size. With CSS anchor positioning this is
			// skipped — the stylesheet owns placement there.
			const popoverWidth = 300;
			const popoverHeight = 380;
			const vw = typeof window !== 'undefined' ? window.innerWidth : clientX + popoverWidth;
			const vh = typeof window !== 'undefined' ? window.innerHeight : clientY + popoverHeight;
			const x = Math.max(8, Math.min(clientX, vw - popoverWidth - 8));
			const y = Math.max(8, Math.min(clientY, vh - popoverHeight - 8));
			editPopover = { event, x, y };
		} else {
			editPopover = { event, x: 0, y: 0 };
		}
		editDate = event.date;
		editEndDate = event.endDate ?? '';
		editNote = event.note ?? '';
		editTarget = event.target;
		editClassPeriods = event.classPeriods ? [...event.classPeriods] : [];
		editPeriodWarning = false;
	}

	function closeEditPopover() {
		editPopover = { event: null, x: 0, y: 0 };
		editAnchorKey = null;
	}

	/**
	 * Fallback for browsers without CSS anchor positioning: keep the open
	 * popover inside the viewport by measuring the element after it
	 * renders. Runs whenever the popover opens or moves; settling on
	 * unchanged values ends the cycle, so it never loops.
	 */
	$effect(() => {
		if (cssAnchor || editPopover.event === null || editPopoverEl === null) return;
		const margin = 8;
		const width = editPopoverEl.offsetWidth;
		const height = editPopoverEl.offsetHeight;
		if (width === 0 || height === 0) return;
		const x = Math.max(margin, Math.min(editPopover.x, window.innerWidth - width - margin));
		const y = Math.max(margin, Math.min(editPopover.y, window.innerHeight - height - margin));
		if (x !== editPopover.x || y !== editPopover.y) {
			editPopover = { ...editPopover, x, y };
		}
	});

	function saveEdit() {
		const key = editPopover.event?.key;
		if (key === undefined) return;
		// Target is only editable on custom events (Step 5 popover); fixed
		// rows (grad = G9, exams = all) keep their programmed targets.
		const targetOverride =
			editPopover.event?.customId !== undefined && editTarget !== editPopover.event.target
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
		update((draft) => {
			draft.step5.customEvents = draft.step5.customEvents.filter((c) => c.id !== customId);
			draft.step5.eventEdits = draft.step5.eventEdits.filter(
				(e) => !e.eventKey.startsWith(`custom:${customId}`)
			);
		});
	}

	let savedSemesterId = $state<string | null>(null);
	// Friendly slug for the post-save link (`2026-2027-S1`), from the same
	// Step 1 year + term the save payload carries.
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
			const result = await client.action(api.esl.wizards.saveSemester, payload);

			// Clear wizard state on success; the notice below links onward.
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

	// ---- Edit mode (ticket #255): "Save changes" = dry-run reconcile →
	// change summary → confirm when rows are removed → real save. A save
	// that would drop a protected row (exam/graduation) throws on the
	// backend even in dry-run; that refusal surfaces in the error region.
	let editStatus: 'idle' | 'checking' | 'review' | 'saving' | 'success' | 'error' = $state('idle');
	let editSummary = $state<ReconcileSummary | null>(null);
	let editError = $state<string | null>(null);

	/** The summary's removal warning (the confirm) — always the backend's
	 * own list, so nothing we cannot remove is ever offered here. */
	const removing = $derived(editSummary === null ? null : editSummary.removed);

	type EditActionPayload = ReturnType<typeof buildSavePayload> & {
		semesterId: Id<'esl_semesters'>;
	};

	function editPayload(semesterId: Id<'esl_semesters'>): EditActionPayload {
		// `buildSavePayload` carries the Step 1 year/term verbatim, so the
		// immutable fields always match the loaded semester.
		const payload = buildSavePayload(wizardState, e2eTagFromUrl());
		return { ...payload, semesterId };
	}

	/**
	 * `WizardState.semesterId` is a plain string (it survives sessionStorage),
	 * but in edit mode it is always the loader's echo of the real `_id`, so
	 * branding it here is sound — the null check above proves presence.
	 */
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
			editSummary = await client.action(api.esl.wizards.updateSemester, {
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
			await client.action(api.esl.wizards.updateSemester, {
				...editPayload(semesterId),
				dryRun: false
			});
			// Disarm the unsaved guard before redirecting — the state still
			// differs from the loaded snapshot, so an armed guard would veto it.
			markSaved();
			// Success clears the session wizard state (create path semantics);
			// the browser then walks back to the semesters list.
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

	// Event type colors for list
	function getEventColor(event: PreviewRow): string {
		switch (event.type) {
			case 'no_school':
				return 'bg-muted text-foreground border-border';
			case 'no_class':
				return 'bg-amber-100 dark:bg-amber-900/40 text-amber-900 dark:text-amber-100 border-amber-200 dark:border-amber-800';
			case 'partial':
				// The first day of school is a partial now (#293) but keeps the
				// green it has always worn in the preview list.
				if (event.key === 'step1:startDate') {
					return 'bg-emerald-100 dark:bg-emerald-900/40 text-emerald-900 dark:text-emerald-100 border-emerald-200 dark:border-emerald-800';
				}
				return 'bg-sky-100 dark:bg-sky-900/40 text-sky-900 dark:text-sky-100 border-sky-200 dark:border-sky-800';
			case 'exam':
				return 'bg-red-100 dark:bg-red-900/40 text-red-900 dark:text-red-100 border-red-200 dark:border-red-800';
			case 'reminder':
				if (event.isBanner)
					return 'bg-purple-100 text-purple-900 dark:text-purple-100 border-purple-200 dark:border-purple-800';
				if (event.reminderKind === 'quiz')
					return 'bg-indigo-100 dark:bg-indigo-900/40 text-indigo-900 dark:text-indigo-100 border-indigo-200 dark:border-indigo-800';
				if (event.reminderKind === 'passport' || event.reminderKind === 'recording')
					return 'bg-cyan-100 text-cyan-900 dark:text-cyan-100 border-cyan-200 dark:border-cyan-800';
				if (event.reminderKind === 'task')
					return 'bg-violet-100 dark:bg-violet-900/40 text-violet-900 dark:text-violet-100 border-violet-200 dark:border-violet-800';
				return 'bg-blue-100 text-blue-900 dark:text-blue-100 border-blue-200 dark:border-blue-800';
			case 'g9_mock':
				return 'bg-orange-100 text-orange-900 dark:text-orange-100 border-orange-200 dark:border-orange-800';
			default:
				return 'bg-muted text-foreground border-border';
		}
	}

	// Target badge
	function getTargetBadge(event: PreviewRow): string {
		if (event.target === 'all') return '';
		return event.target;
	}
</script>

{#snippet eventListItem(event: PreviewRow)}
	<div
		role="group"
		aria-label={event.title}
		data-event-row
		class:esl-edit-anchor={editAnchorKey === event.key}
		class="hover:bg-muted flex flex-wrap items-center gap-x-2 gap-y-1 rounded border px-2 py-1 text-xs leading-snug transition-colors {getEventColor(
			event
		)} {armedEventKey === event.key ? 'ring-2 ring-emerald-500' : ''}"
		aria-current={armedEventKey === event.key ? 'true' : undefined}
		title={event.note ?? undefined}
		onmouseenter={() => (hoveredEventKey = event.key)}
		onmouseleave={() => {
			if (hoveredEventKey === event.key) hoveredEventKey = null;
		}}
		onfocus={() => (hoveredEventKey = event.key)}
		onblur={() => {
			if (hoveredEventKey === event.key) hoveredEventKey = null;
		}}
	>
		{#if event.source !== 'step2'}
			<input type="checkbox" checked disabled tabindex="-1" aria-hidden="true" />
		{/if}
		<button
			type="button"
			class="min-w-0 text-left font-medium hover:underline"
			onclick={() => armEvent(event.key)}
			disabled={event.source === 'step2' || event.key === 'step1:startDate'}
			aria-pressed={armedEventKey === event.key}
			aria-label={`Set or move dates for ${event.title}`}
		>
			<span class="wrap-break-words">{event.title}</span>
		</button>
		{#if event.examGroup && event.examGroup !== event.title}
			<span class="bg-card/70 rounded px-1 py-0.5 text-[10px] font-medium">{event.examGroup}</span>
		{/if}
		<!-- target badges intentionally omitted (spec: keep the list compact) -->
		{#if event.customId}
			<span class="bg-card/70 rounded px-1 py-0.5 text-[10px] font-medium">Custom</span>
		{/if}
		<span class="ml-auto shrink-0 text-[11px] tabular-nums opacity-75">
			{formatPreviewDateRange(event.date, event.endDate)}
		</span>
		{#if event.editable && event.source !== 'step2' && event.key !== 'step1:startDate'}
			<button
				type="button"
				class="text-[10px] underline"
				aria-label={`Edit details for ${event.title}`}
				onclick={(e) => {
					e.stopPropagation();
					openEditPopover(event, e.clientX, e.clientY);
				}}
			>
				Details
			</button>
		{/if}
		{#if event.customId}
			<button
				type="button"
				class="shrink-0 text-[11px] text-red-600 hover:underline"
				onclick={(e) => {
					e.stopPropagation();
					removeCustomEvent(event.customId!);
				}}
				aria-label={`Remove custom event ${event.title}`}
			>
				Remove
			</button>
		{/if}
		{#if schoolEventIdFromKey(event.key) !== null}
			<button
				type="button"
				class="shrink-0 text-[11px] underline"
				aria-label={`Cancel ${event.title} for this semester`}
				onclick={(e) => {
					e.stopPropagation();
					cancelSchoolEventByKey(event.key);
				}}
			>
				Cancel
			</button>
		{/if}
	</div>
{/snippet}

<div bind:this={panelEl} data-testid="wizard.step-5-panel" class="relative space-y-4">
	<!-- Header with actions -->
	<div class="flex flex-wrap items-center justify-between gap-3">
		<div class="flex items-center gap-2">
			<Button
				variant="outline"
				onclick={() => openCustomModal()}
				data-testid="wizard.step-5-add-custom"
			>
				Add custom event
			</Button>
			<Button variant="outline" onclick={cancelWizard} data-testid="wizard.step-5-cancel">
				Cancel
			</Button>
			{#if mode === 'edit'}
				<Button
					disabled={editStatus === 'checking' || editStatus === 'saving' || editStatus === 'review'}
					onclick={startSave}
					data-testid="wizard.step-5-save"
					aria-busy={editStatus === 'checking' || editStatus === 'saving'}
				>
					{editStatus === 'checking' || editStatus === 'saving' ? 'Saving…' : 'Save changes'}
				</Button>
			{:else}
				<Button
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

	<!-- Save status messages (create path; edit path has its own below) -->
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

	<!-- Calendar preview + Event list side by side. The calendar keeps its
		intrinsic width so the gutter (the grid gap) stays narrow enough to
		draw block connectors between the two columns. -->
	<div class="grid gap-x-10 gap-y-6 lg:grid-cols-[auto_minmax(0,1fr)]">
		<!-- Calendar Preview -->
		<div class="min-w-0" bind:this={calendarEl}>
			<h3 class="text-foreground mb-2 text-sm font-semibold">Calendar preview</h3>
			<CalendarPreview
				{weeks}
				interactive
				clickableChips
				highlighted={hoveredEventDates}
				onDateClick={openCalendarEdit}
				testId="wizard.step-5-calendar"
			/>
		</div>

		<!-- Event List -->
		<aside
			bind:this={listEl}
			data-testid="wizard.step-5-event-list"
			class="min-w-0 space-y-3 lg:max-w-65"
		>
			<h3 class="text-foreground text-sm font-semibold">
				Semester events ({listEvents.length +
					setupPlaceholders.length +
					optionalSchoolEvents.length})
			</h3>
			{#if armedEventKey}
				<p class="rounded border border-emerald-300 bg-emerald-50 px-2 py-1 text-xs" role="status">
					{selectionNotice}
					<button class="ml-2 underline" type="button" onclick={() => (armedEventKey = null)}>
						Cancel
					</button>
				</p>
			{:else if selectionNotice}
				<p class="text-muted-foreground text-xs" role="status">{selectionNotice}</p>
			{/if}

			{#if listEvents.length === 0 && setupPlaceholders.length === 0}
				<p class="text-muted-foreground text-sm">No events configured yet.</p>
			{:else}
				<!-- Ordered by block, then date (wizard-blocks). No inner scroll:
					the page grows so blocks stay on one unbroken vertical axis. -->
				<div class="space-y-3" style:padding-top={listPad > 0 ? `${listPad}px` : undefined}>
					{#each previewSections.sections as section (section.key)}
						{@const sectionPlaceholders = previewSections.aligned
							? setupPlaceholders.filter((item) => item.block === section.key)
							: section.key === 'all'
								? // Before the exams exist there are no blocks to attach
									// rows to; still show the even quizzes so the admin
									// knows they will be set from the exam dates.
									setupPlaceholders.filter((item) => evenQuizPlaceholderKeys.has(item.key))
								: []}
						{@const sectionEventCount = section.events.length + sectionPlaceholders.length}
						<section data-block-section={section.key} class="space-y-1">
							{#if section.label}
								<h4
									class="text-muted-foreground flex flex-wrap items-baseline gap-x-1.5 text-xs font-medium tracking-wide uppercase"
								>
									<span>{section.label}</span>
									{#if section.start !== null}
										<span class="text-muted-foreground font-normal tracking-normal normal-case"
											>· {formatSectionRange(section)} · {sectionEventCount}
											{sectionEventCount === 1 ? 'event' : 'events'}</span
										>
									{/if}
								</h4>
							{/if}
							{#if sectionEventCount === 0}
								<p class="text-muted-foreground px-1 text-xs">No events</p>
							{:else}
								{#each section.events as event (event.key)}
									{@render eventListItem(event)}
								{/each}
							{/if}
							{#each sectionPlaceholders as item (item.key)}
								{@const evenQuizKey = EVEN_QUIZ_KEYS.find(
									(key) => item.key === `step4:ranges:${key}`
								)}
								{@const evenQuizState = evenQuizKey ? evenQuizPlaceholderState(evenQuizKey) : null}
								<div
									class="flex items-center gap-2 rounded border border-dashed px-2 py-1 text-xs {armedEventKey ===
									item.key
										? 'ring-2 ring-emerald-500'
										: ''}"
								>
									<input type="checkbox" disabled aria-label={`${item.title} not set up`} />
									<button
										type="button"
										class="text-left font-medium hover:underline"
										onclick={() => armEvent(item.key)}
										disabled={evenQuizKey !== undefined && !examsComplete}
										aria-pressed={armedEventKey === item.key}
									>
										{item.title}
									</button>
									<span
										class="ml-auto"
										data-testid={evenQuizKey
											? `wizard.step-5-even-quiz-${evenQuizKey}-status`
											: undefined}
									>
										{#if evenQuizState === 'pending'}
											Set from exam dates
										{:else if evenQuizState === 'no-room'}
											No room before this exam — place it manually
										{:else}
											Not set up
										{/if}
									</span>
								</div>
							{/each}
						</section>
					{/each}
					{#if unconfiguredSchoolEvents.length > 0}
						<section data-block-section="outside-blocks" class="space-y-1 rounded border p-2">
							<h4 class="text-muted-foreground text-xs font-medium tracking-wide uppercase">
								School Events
							</h4>
							{#each unconfiguredSchoolEvents as optionalEvent (optionalEvent.key)}
								{@const id = optionalEventId(optionalEvent.key)}
								{@const date = wizardState.step4.singles[id]}
								<div
									role="group"
									aria-label={optionalEvent.label}
									class="flex items-center gap-2 rounded border px-2 py-1 text-xs"
									onmouseenter={() => (hoveredEventKey = `step4:singles:${id}`)}
									onmouseleave={() => (hoveredEventKey = null)}
								>
									<input
										type="checkbox"
										checked={wizardState.step4[optionalEvent.key]}
										onchange={(event) =>
											setOptionalSchoolEvent(optionalEvent.key, event.currentTarget.checked)}
										aria-label={`${optionalEvent.label} happens this semester`}
									/>
									<button
										type="button"
										class="text-left font-medium hover:underline"
										onclick={() => armEvent(`step4:singles:${id}`)}
										aria-pressed={armedEventKey === `step4:singles:${id}`}
									>
										{optionalEvent.label}
									</button>
									<span class="ml-auto tabular-nums">
										{date ? formatShortDate(date) : 'Choose date'}
									</span>
									{#if wizardState.step4[optionalEvent.key]}
										<button
											type="button"
											class="text-[11px] underline"
											aria-label={`Cancel ${optionalEvent.label} for this semester`}
											onclick={() => cancelSchoolEvent(id)}
										>
											Cancel
										</button>
									{/if}
								</div>
							{/each}
						</section>
					{/if}
				</div>
			{/if}
		</aside>
	</div>

	<!-- Block connectors: link each block's calendar span to its event group
		in the gutter, the way Kaleidoscope joins diff hunks. Decoration only. -->
	<svg
		class="pointer-events-none absolute inset-0 hidden h-full w-full lg:block"
		aria-hidden="true"
	>
		{#each connectors as connector (connector.key)}
			<path
				d={connector.d}
				fill="none"
				stroke="currentColor"
				stroke-width="1.5"
				stroke-linejoin="round"
				class={connectorTone(connector.key)}
			/>
		{/each}
	</svg>

	<!-- Custom Event Modal -->
	{#if showCustomModal}
		<div
			role="dialog"
			aria-modal="true"
			aria-label="Add custom event"
			data-testid="wizard.step-5-custom-modal"
			class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
		>
			<div class="bg-card w-full max-w-md space-y-4 rounded-lg p-6 shadow-xl">
				<h3 class="text-lg font-semibold text-emerald-900 dark:text-emerald-100">
					Add custom event
				</h3>

				<!-- Type selector -->
				<div class="flex gap-2">
					<button
						type="button"
						class="flex-1 rounded border px-3 py-2 text-sm font-medium transition-colors {customType ===
						'meeting'
							? 'border-emerald-700 bg-emerald-700 text-white'
							: 'border-border bg-card text-foreground hover:bg-muted'}"
						onclick={() => (customType = 'meeting')}
					>
						Meeting-specific
					</button>
					<button
						type="button"
						class="flex-1 rounded border px-3 py-2 text-sm font-medium transition-colors {customType ===
						'banner'
							? 'border-emerald-700 bg-emerald-700 text-white'
							: 'border-border bg-card text-foreground hover:bg-muted'}"
						onclick={() => (customType = 'banner')}
					>
						Banner
					</button>
				</div>

				<!-- Meeting-specific fields -->
				{#if customType === 'meeting'}
					<div class="space-y-3">
						<div>
							<label for="custom-date" class="text-foreground mb-1 block text-sm font-medium"
								>Date</label
							>
							<input
								id="custom-date"
								type="date"
								bind:value={customDate}
								class="border-border w-full rounded border px-3 py-2 text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500"
							/>
						</div>
						<div>
							<label for="custom-target" class="text-foreground mb-1 block text-sm font-medium"
								>Target</label
							>
							<select
								id="custom-target"
								bind:value={customTarget}
								data-testid="wizard.step-5-custom-target-meeting"
								class="border-border w-full rounded border px-3 py-2 text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500"
							>
								<option value="all">All grades</option>
								<option value="CLIL">CLIL</option>
								<option value="Comm">Communication (G7–G9)</option>
								<option value="G7">Grade 7</option>
								<option value="G8">Grade 8</option>
								<option value="G9">Grade 9</option>
								<option value="H1">Grade 10</option>
							</select>
						</div>
						<div>
							<label for="custom-type" class="text-foreground mb-1 block text-sm font-medium"
								>Type</label
							>
							<select
								id="custom-type"
								bind:value={customSubType}
								class="border-border w-full rounded border px-3 py-2 text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500"
							>
								<option value="partial">Partial day (no class for some periods)</option>
								<option value="no_class">No class (all day)</option>
								<option value="task">Task / Reminder</option>
							</select>
						</div>
						<div>
							<label for="custom-note" class="text-foreground mb-1 block text-sm font-medium"
								>Note</label
							>
							<textarea
								id="custom-note"
								bind:value={customNote}
								rows={3}
								class="border-border w-full rounded border px-3 py-2 text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500"
								placeholder="Required detail text"></textarea>
						</div>
						{#if customSubType === 'partial'}
							<!-- Period checkbox picker -->
							<div>
								<span class="text-muted-foreground mb-1 block text-xs font-medium"
									>Class Periods</span
								>
								<div class="grid grid-cols-5 gap-2">
									<button
										type="button"
										onclick={() => {
											const morning = [1, 2, 3, 4];
											const hasAll = morning.every((p) => customClassPeriods.includes(p));
											if (hasAll)
												customClassPeriods = customClassPeriods.filter((p) => !morning.includes(p));
											else {
												const next = [...new Set([...customClassPeriods, ...morning])].sort(
													(a, b) => a - b
												);
												if (next.length <= 7) {
													customClassPeriods = next;
													customPeriodWarning = false;
												} else {
													customPeriodWarning = true;
												}
											}
										}}
										class="rounded border px-1.5 py-0.5 text-[10px] font-medium {customClassPeriods.length ===
											4 && [1, 2, 3, 4].every((p) => customClassPeriods.includes(p))
											? 'border-emerald-700 bg-emerald-700 text-white'
											: 'border-border bg-card text-foreground hover:bg-emerald-50 dark:hover:bg-emerald-950/30'}"
										>Morning</button
									>
									{#each [1, 2, 3, 4] as p (p)}
										<button
											type="button"
											onclick={() => {
												const idx = customClassPeriods.indexOf(p);
												if (idx >= 0) {
													customClassPeriods = customClassPeriods.toSpliced(idx, 1);
													customPeriodWarning = false;
												} else if (customClassPeriods.length < 7) {
													customClassPeriods = [...customClassPeriods, p].sort((a, b) => a - b);
													customPeriodWarning = false;
												} else {
													customPeriodWarning = true;
												}
											}}
											class="rounded border px-1 py-0.5 text-[10px] font-semibold {customClassPeriods.includes(
												p
											)
												? 'border-emerald-700 bg-emerald-700 text-white'
												: 'border-border bg-card text-foreground hover:bg-muted'}"
										>
											P{p}
										</button>
									{/each}
									<button
										type="button"
										onclick={() => {
											const afternoon = [5, 6, 7, 8];
											const hasAll = afternoon.every((p) => customClassPeriods.includes(p));
											if (hasAll)
												customClassPeriods = customClassPeriods.filter(
													(p) => !afternoon.includes(p)
												);
											else {
												const next = [...new Set([...customClassPeriods, ...afternoon])].sort(
													(a, b) => a - b
												);
												if (next.length <= 7) {
													customClassPeriods = next;
													customPeriodWarning = false;
												} else {
													customPeriodWarning = true;
												}
											}
										}}
										class="rounded border px-1.5 py-0.5 text-[10px] font-medium {customClassPeriods.length ===
											4 && [5, 6, 7, 8].every((p) => customClassPeriods.includes(p))
											? 'border-emerald-700 bg-emerald-700 text-white'
											: 'border-border bg-card text-foreground hover:bg-emerald-50 dark:hover:bg-emerald-950/30'}"
										>Afternoon</button
									>
									{#each [5, 6, 7, 8] as p (p)}
										<button
											type="button"
											onclick={() => {
												const idx = customClassPeriods.indexOf(p);
												if (idx >= 0) {
													customClassPeriods = customClassPeriods.toSpliced(idx, 1);
													customPeriodWarning = false;
												} else if (customClassPeriods.length < 7) {
													customClassPeriods = [...customClassPeriods, p].sort((a, b) => a - b);
													customPeriodWarning = false;
												} else {
													customPeriodWarning = true;
												}
											}}
											class="rounded border px-1 py-0.5 text-[10px] font-semibold {customClassPeriods.includes(
												p
											)
												? 'border-emerald-700 bg-emerald-700 text-white'
												: 'border-border bg-card text-foreground hover:bg-muted'}"
										>
											P{p}
										</button>
									{/each}
								</div>
								<div class="mt-1 flex gap-1">
									{#if customPeriodWarning}
										<span class="text-[10px] text-red-600"
											>A partial day needs 1–7 periods (not 0 or 8).</span
										>
									{/if}
								</div>
							</div>
						{/if}
					</div>
				{:else}
					<!-- Banner fields: text doubles as the note (spec #215 story 28) -->
					<div class="space-y-3">
						<div>
							<label
								for="custom-banner-target"
								class="text-foreground mb-1 block text-sm font-medium">Target</label
							>
							<select
								id="custom-banner-target"
								bind:value={customTarget}
								data-testid="wizard.step-5-custom-target-banner"
								class="border-border w-full rounded border px-3 py-2 text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500"
							>
								<option value="all">All grades</option>
								<option value="CLIL">CLIL</option>
								<option value="Comm">Communication (G7–G9)</option>
								<option value="G7">Grade 7</option>
								<option value="G8">Grade 8</option>
								<option value="G9">Grade 9</option>
								<option value="H1">Grade 10</option>
							</select>
						</div>
						<div>
							<label
								for="custom-banner-start"
								class="text-foreground mb-1 block text-sm font-medium">Start date</label
							>
							<input
								id="custom-banner-start"
								type="date"
								bind:value={customDate}
								class="border-border w-full rounded border px-3 py-2 text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500"
							/>
						</div>
						<div>
							<label for="custom-banner-end" class="text-foreground mb-1 block text-sm font-medium"
								>End date</label
							>
							<input
								id="custom-banner-end"
								type="date"
								bind:value={customEndDate}
								class="border-border w-full rounded border px-3 py-2 text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500"
							/>
						</div>
						<div>
							<label for="custom-banner-text" class="text-foreground mb-1 block text-sm font-medium"
								>Banner text</label
							>
							<input
								id="custom-banner-text"
								type="text"
								bind:value={customBannerText}
								data-testid="wizard.step-5-custom-text"
								class="border-border w-full rounded border px-3 py-2 text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500"
								placeholder="Text to show on the week banner"
							/>
						</div>
					</div>
				{/if}

				<!-- Modal actions -->
				<div class="flex justify-end gap-2 pt-2">
					<Button variant="outline" onclick={closeCustomModal}>Cancel</Button>
					<Button
						disabled={customType === 'meeting'
							? !customDate ||
								customNote.trim() === '' ||
								(customSubType === 'partial' && customClassPeriods.length === 0)
							: !customDate || !customEndDate || !customBannerText}
						onclick={addCustomEvent}
						data-testid="wizard.step-5-custom-add"
					>
						Add event
					</Button>
				</div>
			</div>
		</div>
	{/if}

	<!-- Inline Edit Popover -->
	{#if editPopover.event}
		<div
			data-testid="wizard.step-5-edit-popover"
			class="edit-popover bg-card fixed z-50 rounded-lg p-3 [box-shadow:0_20px_25px_-5px_#0000001a,0_8px_10px_-6px_#0000001a] [border:1px_solid_var(--border)]"
			bind:this={editPopoverEl}
			style={cssAnchor ? undefined : `left: ${editPopover.x}px; top: ${editPopover.y}px;`}
			role="dialog"
			aria-label="Edit event"
		>
			<div class="min-w-70 space-y-3">
				<div class="flex items-center justify-between">
					<h4 class="text-foreground font-medium">{editPopover.event.title}</h4>
					<button
						type="button"
						class="text-muted-foreground hover:text-muted-foreground"
						onclick={closeEditPopover}
						aria-label="Close"
					>
						✕
					</button>
				</div>
				<div>
					<label for="edit-event-date" class="text-muted-foreground mb-1 block text-xs font-medium"
						>Date</label
					>
					<input
						id="edit-event-date"
						type="date"
						bind:value={editDate}
						class="border-border w-full rounded border px-2 py-1.5 text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500"
					/>
				</div>
				{#if editPopover.event.endDate || editPopover.event.type === 'reminder'}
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
							class="border-border w-full rounded border px-2 py-1.5 text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500"
						/>
					</div>
				{/if}
				{#if editPopover.event !== null && !isNoteHiddenForEventType(editPopover.event.type, editPopover.event.reminderKind)}
					<div>
						<label
							for="edit-event-note"
							class="text-muted-foreground mb-1 block text-xs font-medium">Note</label
						>
						<textarea
							id="edit-event-note"
							bind:value={editNote}
							rows={2}
							class="border-border w-full rounded border px-2 py-1.5 text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500"
							placeholder="Optional detail"></textarea>
					</div>
				{/if}
				{#if editPopover.event?.customId !== undefined}
					<div>
						<label
							for="edit-event-target"
							class="text-muted-foreground mb-1 block text-xs font-medium">Target</label
						>
						<select
							id="edit-event-target"
							bind:value={editTarget}
							class="border-border w-full rounded border px-2 py-1.5 text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500"
						>
							<option value="all">All grades</option>
							<option value="CLIL">CLIL</option>
							<option value="Comm">Communication (G7–G9)</option>
							<option value="G7">Grade 7</option>
							<option value="G8">Grade 8</option>
							<option value="G9">Grade 9</option>
							<option value="H1">Grade 10</option>
						</select>
					</div>
				{/if}
				{#if editPopover.event?.type === 'partial' && editPopover.event.key !== 'step1:startDate' && editPopover.event.key !== 'step4:singles:bbq'}
					<!-- Period checkbox picker (ticket #290). The first day's window
					     is fixed at P3 (#293), so it carries no picker. -->
					<div>
						<span class="text-muted-foreground mb-1 block text-xs font-medium">Class Periods</span>
						<div class="grid grid-cols-5 gap-1">
							<button
								type="button"
								onclick={() => {
									const morning = [1, 2, 3, 4];
									const hasAll = morning.every((p) => editClassPeriods.includes(p));
									if (hasAll)
										editClassPeriods = editClassPeriods.filter((p) => !morning.includes(p));
									else {
										const next = [...new Set([...editClassPeriods, ...morning])].sort(
											(a, b) => a - b
										);
										if (next.length <= 7) {
											editClassPeriods = next;
											editPeriodWarning = false;
										} else {
											editPeriodWarning = true;
										}
									}
								}}
								class="rounded border px-1.5 py-0.5 text-[10px] font-medium {editClassPeriods.length ===
									4 && [1, 2, 3, 4].every((p) => editClassPeriods.includes(p))
									? 'border-emerald-700 bg-emerald-700 text-white'
									: 'border-border bg-card text-foreground hover:bg-emerald-50 dark:hover:bg-emerald-950/30'}"
								>Morning</button
							>
							{#each [1, 2, 3, 4] as p (p)}
								<button
									type="button"
									onclick={() => {
										const idx = editClassPeriods.indexOf(p);
										if (idx >= 0) editClassPeriods = editClassPeriods.toSpliced(idx, 1);
										else if (editClassPeriods.length < 7)
											editClassPeriods = [...editClassPeriods, p].sort((a, b) => a - b);
									}}
									class="rounded border px-1 py-0.5 text-[10px] font-semibold {editClassPeriods.includes(
										p
									)
										? 'border-emerald-700 bg-emerald-700 text-white'
										: 'border-border bg-card text-foreground hover:bg-muted'}"
								>
									P{p}
								</button>
							{/each}
							<button
								type="button"
								onclick={() => {
									const afternoon = [5, 6, 7, 8];
									const hasAll = afternoon.every((p) => editClassPeriods.includes(p));
									if (hasAll)
										editClassPeriods = editClassPeriods.filter((p) => !afternoon.includes(p));
									else {
										const next = [...new Set([...editClassPeriods, ...afternoon])].sort(
											(a, b) => a - b
										);
										if (next.length <= 7) {
											editClassPeriods = next;
											editPeriodWarning = false;
										} else {
											editPeriodWarning = true;
										}
									}
								}}
								class="rounded border px-1.5 py-0.5 text-[10px] font-medium {editClassPeriods.length ===
									4 && [5, 6, 7, 8].every((p) => editClassPeriods.includes(p))
									? 'border-emerald-700 bg-emerald-700 text-white'
									: 'border-border bg-card text-foreground hover:bg-emerald-50 dark:hover:bg-emerald-950/30'}"
								>Afternoon</button
							>
							{#each [5, 6, 7, 8] as p (p)}
								<button
									type="button"
									onclick={() => {
										const idx = editClassPeriods.indexOf(p);
										if (idx >= 0) editClassPeriods = editClassPeriods.toSpliced(idx, 1);
										else if (editClassPeriods.length < 7)
											editClassPeriods = [...editClassPeriods, p].sort((a, b) => a - b);
									}}
									class="rounded border px-1 py-0.5 text-[10px] font-semibold {editClassPeriods.includes(
										p
									)
										? 'border-emerald-700 bg-emerald-700 text-white'
										: 'border-border bg-card text-foreground hover:bg-muted'}"
								>
									P{p}
								</button>
							{/each}
						</div>
						<div class="mt-1 flex gap-1">
							{#if editPeriodWarning}
								<span class="text-[10px] text-red-600"
									>A partial day needs 1–7 periods (not 0 or 8).</span
								>
							{/if}
						</div>
					</div>
				{/if}
				<div class="flex justify-end gap-2 pt-1">
					<Button variant="outline" size="sm" onclick={closeEditPopover}>Cancel</Button>
					<Button size="sm" onclick={saveEdit}>Save changes</Button>
				</div>
			</div>
		</div>
	{/if}
</div>

<style>
	/*
	 * Edit-popover placement via CSS anchor positioning (Baseline 2026).
	 * The clicked row takes `anchor-name`; the popover adopts it through
	 * `position-anchor` and sits below the row, horizontally centered on
	 * it. `position-try-fallbacks` flips the popover above or across when
	 * `bottom` would overflow the viewport, so it can never be clipped.
	 * (Physical + logical keyword mixes like `bottom span-inline-start`
	 * are invalid and silently drop both declarations — single-axis
	 * values plus flip keywords are the supported grammar.) A JS
	 * measure-and-clamp fallback in the script covers browsers before
	 * Firefox 147 / Safari 27.
	 */
	.esl-edit-anchor {
		anchor-name: --esl-edit-anchor;
	}

	/*
	 * The border and shadow are arbitrary PROPERTIES on the element, not
	 * `border`/`shadow-xl` utilities, because WebKit drops
	 * `@property`-registered Tailwind vars (`--tw-border-style`,
	 * `--tw-shadow`, …) while a `@position-try` rule is active — which erased
	 * the border and shadow exactly in the flipped state. See ADR-0031 and the
	 * same rule documented in src/routes/esl/admin/classes/AnchoredPanel.
	 */
	.edit-popover {
		position-anchor: --esl-edit-anchor;
		position-area: bottom;
		position-try-fallbacks:
			--esl-popover-top,
			flip-inline,
			flip-block flip-inline;
		/* Gap between the popover and its anchor row. */
		margin: 6px;
		max-height: calc(100vh - 16px);
		overflow-y: auto;
	}

	/*
	 * Flipped above the anchor. A wider bottom margin than the normal 6px gap
	 * keeps the popover clear of the row it is editing, so the shadow does not
	 * sit on top of the row's own border. (This margin was originally added to
	 * "un-clip" the shadow; that diagnosis was wrong — the border and shadow
	 * were being dropped, not clipped. See ADR-0031.)
	 */
	@position-try --esl-popover-top {
		position-area: top;
		margin-bottom: 20px;
	}
</style>
