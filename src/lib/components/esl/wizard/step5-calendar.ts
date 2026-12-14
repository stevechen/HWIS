import {
	eslTargetLabel,
	eslTargetShortLabel,
	formatPeriodRanges,
	offPeriodsFromClassPeriods,
	type EslEventTarget
} from '$convex/shared/esl_events';
import { addDays, type ExamSlot, type PreviewWeek } from './wizard-dates';
import type { PreviewRow } from './wizard-save';

export type Step5EventCategory = 'exam' | 'off' | 'quiz' | 'due' | 'school' | 'mock' | 'custom';

export interface Step5LayerOption {
	id: Exclude<Step5EventCategory, 'exam' | 'off'>;
	label: string;
	dotClass: string;
}

/**
 * Toggleable layer pills for the Step 5 calendar.
 * Exams and Off days are always visible on the calendar and intentionally omitted.
 */
export const STEP5_TOGGLEABLE_LAYERS: readonly Step5LayerOption[] = [
	{ id: 'quiz', label: 'Quizzes', dotClass: 'bg-indigo-600' },
	{ id: 'due', label: 'Dues & Checks', dotClass: 'bg-cyan-600' },
	{ id: 'school', label: 'School events', dotClass: 'bg-amber-500' },
	{ id: 'mock', label: 'G9 Mocks', dotClass: 'bg-orange-500' },
	{ id: 'custom', label: 'Custom', dotClass: 'bg-purple-600' }
] as const;

export function eventCategory(event: PreviewRow): Step5EventCategory {
	if (event.customId !== undefined) return 'custom';
	if (event.type === 'exam') return 'exam';
	if (event.type === 'no_school') return 'off';
	if (event.type === 'g9_mock') return 'mock';
	if (event.type === 'reminder') {
		return event.reminderKind === 'quiz' ? 'quiz' : 'due';
	}
	return 'school';
}

export interface Step5EventVisual {
	category: Step5EventCategory;
	barClass: string;
	chipClass: string;
	dotClass: string;
	shortTitle: string;
	categoryLabel: string;
}

export function eventVisual(event: PreviewRow): Step5EventVisual {
	const category = eventCategory(event);

	if (event.key === 'step1:startDate') {
		return {
			category: 'school',
			barClass:
				'bg-emerald-600 text-white border-emerald-700 dark:bg-emerald-700 dark:border-emerald-500',
			chipClass:
				'bg-emerald-100 text-emerald-950 border-emerald-300 dark:bg-emerald-900/50 dark:text-emerald-100 dark:border-emerald-700',
			dotClass: 'bg-emerald-600',
			shortTitle: 'Start of school',
			categoryLabel: 'School'
		};
	}

	switch (category) {
		case 'exam':
			return {
				category,
				barClass: 'bg-red-600 text-white border-red-700 dark:bg-red-700 dark:border-red-500',
				chipClass:
					'bg-red-100 text-red-950 border-red-300 dark:bg-red-900/50 dark:text-red-100 dark:border-red-700',
				dotClass: 'bg-red-600',
				shortTitle: event.title,
				categoryLabel: 'Exam'
			};
		case 'off':
			return {
				category,
				barClass:
					'bg-stone-600 text-white border-stone-700 dark:bg-stone-700 dark:border-stone-500',
				chipClass:
					'bg-stone-200/80 text-stone-900 border-stone-300 dark:bg-stone-800 dark:text-stone-100 dark:border-stone-600',
				dotClass: 'bg-stone-500',
				shortTitle: event.title.replace('Mock: ', ''),
				categoryLabel: 'Off day'
			};
		case 'quiz':
			return {
				category,
				barClass:
					'bg-indigo-600 text-white border-indigo-700 dark:bg-indigo-600 dark:border-indigo-400',
				chipClass:
					'bg-indigo-100 text-indigo-950 border-indigo-300 dark:bg-indigo-950/70 dark:text-indigo-100 dark:border-indigo-700',
				dotClass: 'bg-indigo-600',
				shortTitle: event.title,
				categoryLabel: 'CLIL Quiz'
			};
		case 'due': {
			const isCheck =
				event.reminderKind === 'passport_check' || event.reminderKind === 'workbook_check';
			const isRecording = event.reminderKind === 'recording';
			if (isCheck) {
				return {
					category,
					barClass: 'bg-blue-600 text-white border-blue-700 dark:bg-blue-700 dark:border-blue-500',
					chipClass:
						'bg-blue-100 text-blue-950 border-blue-300 dark:bg-blue-950/70 dark:text-blue-100 dark:border-blue-700',
					dotClass: 'bg-blue-600',
					shortTitle: event.title
						.replace('Passport Check', 'Pass. Check')
						.replace('Workbook Check', 'Wkbk. Check'),
					categoryLabel: 'Term Check'
				};
			}
			if (isRecording) {
				return {
					category,
					barClass: 'bg-teal-600 text-white border-teal-700 dark:bg-teal-700 dark:border-teal-500',
					chipClass:
						'bg-teal-100 text-teal-950 border-teal-300 dark:bg-teal-950/70 dark:text-teal-100 dark:border-teal-700',
					dotClass: 'bg-teal-600',
					shortTitle: event.title.replace('Recording Due', 'Rec. Due'),
					categoryLabel: 'Comm Due'
				};
			}
			return {
				category,
				barClass: 'bg-cyan-600 text-white border-cyan-700 dark:bg-cyan-700 dark:border-cyan-500',
				chipClass:
					'bg-cyan-100 text-cyan-950 border-cyan-300 dark:bg-cyan-950/70 dark:text-cyan-100 dark:border-cyan-700',
				dotClass: 'bg-cyan-600',
				shortTitle: event.title.replace('Passport Due', 'Pass. Due'),
				categoryLabel: 'Comm Due'
			};
		}
		case 'mock':
			return {
				category,
				barClass:
					'bg-orange-500 text-white border-orange-600 dark:bg-orange-600 dark:border-orange-400',
				chipClass:
					'bg-orange-100 text-orange-950 border-orange-300 dark:bg-orange-950/70 dark:text-orange-100 dark:border-orange-700',
				dotClass: 'bg-orange-500',
				shortTitle: event.title,
				categoryLabel: 'G9 Mock'
			};
		case 'custom': {
			let shortTitle = event.title;
			let categoryLabel = 'Custom';
			if (event.type === 'partial') {
				const offLabel = formatPeriodRanges(offPeriodsFromClassPeriods(event.classPeriods ?? []));
				const targetLabel = eslTargetShortLabel(event.target);
				shortTitle = offLabel ? `${targetLabel} · off ${offLabel}` : `${targetLabel} · Partial`;
				categoryLabel = 'Partial Day';
			} else if (event.type === 'no_class') {
				const targetLabel = eslTargetShortLabel(event.target);
				shortTitle = event.target === 'all' ? 'No class' : `${targetLabel} · No class`;
				categoryLabel = 'No class';
			}
			return {
				category,
				barClass:
					'bg-purple-600 text-white border-purple-700 dark:bg-purple-700 dark:border-purple-500',
				chipClass:
					'bg-purple-100 text-purple-950 border-purple-300 dark:bg-purple-950/70 dark:text-purple-100 dark:border-purple-700',
				dotClass: 'bg-purple-600',
				shortTitle,
				categoryLabel
			};
		}
		case 'school':
		default:
			if (event.type === 'partial') {
				return {
					category: 'school',
					barClass: 'bg-sky-600 text-white border-sky-700 dark:bg-sky-700 dark:border-sky-500',
					chipClass:
						'bg-sky-100 text-sky-950 border-sky-300 dark:bg-sky-950/70 dark:text-sky-100 dark:border-sky-700',
					dotClass: 'bg-sky-600',
					shortTitle: event.title,
					categoryLabel: 'Partial Day'
				};
			}
			return {
				category: 'school',
				barClass:
					'bg-amber-500 text-amber-950 border-amber-600 dark:bg-amber-600 dark:text-white dark:border-amber-500',
				chipClass:
					'bg-amber-100 text-amber-950 border-amber-300 dark:bg-amber-950/70 dark:text-amber-100 dark:border-amber-700',
				dotClass: 'bg-amber-500',
				shortTitle: event.title,
				categoryLabel: 'School Event'
			};
	}
}

export function isMultiDayEvent(event: PreviewRow): boolean {
	return event.endDate !== undefined && event.endDate > event.date;
}

export interface WeekSpanningBar {
	event: PreviewRow;
	/** 1-based column inside the 5 weekday columns (1 = Mon .. 5 = Fri). */
	colStart: number;
	/** Number of weekday columns spanned (1..5). */
	colSpan: number;
	/** Stacked lane index (0-based). */
	lane: number;
	continuesLeft: boolean;
	continuesRight: boolean;
}

/**
 * Compute non-overlapping horizontal spanning bars for multi-day events
 * intersecting a single school week (Mon–Fri).
 */
export function layoutWeekBars(
	week: PreviewWeek,
	multiDayEvents: readonly PreviewRow[]
): { bars: WeekSpanningBar[]; laneCount: number } {
	const weekdays = week.days.filter((day) => !day.isWeekend);
	const mon = weekdays[0]?.date;
	const fri = weekdays[weekdays.length - 1]?.date;
	if (!mon || !fri) return { bars: [], laneCount: 0 };

	const rawSegments: Omit<WeekSpanningBar, 'lane'>[] = [];

	for (const event of multiDayEvents) {
		if (!event.date) continue;
		const end = event.endDate ?? event.date;
		if (event.date > fri || end < mon) continue;

		let firstIdx = -1;
		let lastIdx = -1;
		for (let i = 0; i < weekdays.length; i++) {
			const d = weekdays[i]?.date;
			if (d !== undefined && d >= event.date && d <= end) {
				if (firstIdx === -1) firstIdx = i;
				lastIdx = i;
			}
		}
		if (firstIdx === -1 || lastIdx === -1) continue;

		rawSegments.push({
			event,
			colStart: firstIdx + 1,
			colSpan: lastIdx - firstIdx + 1,
			continuesLeft: event.date < mon,
			continuesRight: end > fri
		});
	}

	rawSegments.sort((a, b) => {
		const aExam = a.event.type === 'exam' ? 0 : 1;
		const bExam = b.event.type === 'exam' ? 0 : 1;
		if (aExam !== bExam) return aExam - bExam;
		if (a.colStart !== b.colStart) return a.colStart - b.colStart;
		if (a.colSpan !== b.colSpan) return b.colSpan - a.colSpan;
		return a.event.key.localeCompare(b.event.key);
	});

	const laneMasks: number[] = [];
	const bars: WeekSpanningBar[] = [];

	for (const seg of rawSegments) {
		let mask = 0;
		for (let c = seg.colStart; c < seg.colStart + seg.colSpan; c++) {
			mask |= 1 << c;
		}
		let assignedLane = -1;
		for (let lane = 0; lane < laneMasks.length; lane++) {
			if (((laneMasks[lane] ?? 0) & mask) === 0) {
				assignedLane = lane;
				laneMasks[lane] = (laneMasks[lane] ?? 0) | mask;
				break;
			}
		}
		if (assignedLane === -1) {
			assignedLane = laneMasks.length;
			laneMasks.push(mask);
		}
		bars.push({ ...seg, lane: assignedLane });
	}

	return { bars, laneCount: laneMasks.length };
}

export type BlockKey = 'block-1' | 'block-2' | 'block-3' | 'after-final';

export interface BlockBandInfo {
	key: BlockKey;
	label: string;
	accentBg: string;
	accentText: string;
	borderLeftClass: string;
	start: string;
	end: string;
}

export function blockBandsForSemester(
	startDate: string | null,
	endDate: string | null,
	exams: readonly { label: ExamSlot; dates: readonly string[] }[]
): BlockBandInfo[] {
	if (!startDate) return [];
	const e1 = [...(exams.find((e) => e.label === 'Exam 1')?.dates ?? [])].sort();
	const e2 = [...(exams.find((e) => e.label === 'Exam 2')?.dates ?? [])].sort();
	const fin = [...(exams.find((e) => e.label === 'Final')?.dates ?? [])].sort();
	const e1Last = e1.at(-1);
	const e2Last = e2.at(-1);
	const finLast = fin.at(-1);
	if (!e1Last || !e2Last || !finLast) return [];

	const bands: BlockBandInfo[] = [
		{
			key: 'block-1',
			label: 'Block 1',
			accentBg: 'bg-emerald-600',
			accentText: 'text-emerald-700 dark:text-emerald-300',
			borderLeftClass: 'border-l-emerald-500',
			start: startDate,
			end: e1Last
		},
		{
			key: 'block-2',
			label: 'Block 2',
			accentBg: 'bg-sky-600',
			accentText: 'text-sky-700 dark:text-sky-300',
			borderLeftClass: 'border-l-sky-500',
			start: addDays(e1Last, 1),
			end: e2Last
		},
		{
			key: 'block-3',
			label: 'Block 3',
			accentBg: 'bg-amber-500',
			accentText: 'text-amber-700 dark:text-amber-300',
			borderLeftClass: 'border-l-amber-500',
			start: addDays(e2Last, 1),
			end: finLast
		}
	];
	if (endDate && addDays(finLast, 1) <= endDate) {
		bands.push({
			key: 'after-final',
			label: 'After Final',
			accentBg: 'bg-zinc-500',
			accentText: 'text-zinc-600 dark:text-zinc-400',
			borderLeftClass: 'border-l-zinc-400',
			start: addDays(finLast, 1),
			end: endDate
		});
	}
	return bands.filter((band) => band.start <= band.end);
}

export interface WeekBlockSegment {
	band: BlockBandInfo;
	/** Number of in-range weekdays in this week belonging to `band`. */
	days: number;
}

export function blockForDate(date: string, bands: readonly BlockBandInfo[]): BlockBandInfo | null {
	for (const band of bands) {
		if (date >= band.start && date <= band.end) return band;
	}
	return null;
}

/**
 * Proportional block segments for a school week. A week straddling an exam
 * boundary yields two segments in chronological order so the vertical block
 * bar renders duo-colored in proportion to each block's days in that week.
 */
export function blockSegmentsForWeek(
	week: PreviewWeek,
	bands: readonly BlockBandInfo[]
): WeekBlockSegment[] {
	if (bands.length === 0) return [];
	const weekdays = week.days.filter((day) => !day.isWeekend && day.inRange);
	if (weekdays.length === 0) return [];

	const segments: WeekBlockSegment[] = [];
	for (const day of weekdays) {
		const band = blockForDate(day.date, bands);
		if (band === null) continue;
		const last = segments.at(-1);
		if (last && last.band.key === band.key) {
			last.days += 1;
		} else {
			segments.push({ band, days: 1 });
		}
	}
	return segments;
}

export interface DayMonthBoundary {
	/** True when the next weekday in the same row starts a new month (draw dark right border). */
	right: boolean;
	/** True when the same weekday in the next week row belongs to a different month (draw dark bottom border). */
	bottom: boolean;
}

/**
 * Compute stair-step month divider edges for a weekday cell `(rowIdx, colIdx)`.
 * Draws a continuous dark line separating consecutive months even when a month
 * boundary falls mid-week (horizontal above the new month's days, vertical
 * between the old and new month inside the straddle week, horizontal below the
 * old month's remaining days).
 */
export function dayMonthBoundary(
	weeks: readonly PreviewWeek[],
	rowIdx: number,
	colIdx: number
): DayMonthBoundary {
	const rowWeekdays = weeks[rowIdx]?.days.filter((d) => !d.isWeekend) ?? [];
	const day = rowWeekdays[colIdx];
	if (!day) return { right: false, bottom: false };

	const month = day.date.slice(0, 7);
	const rightNeighbor = rowWeekdays[colIdx + 1];
	const nextRowWeekdays = weeks[rowIdx + 1]?.days.filter((d) => !d.isWeekend) ?? [];
	const bottomNeighbor = nextRowWeekdays[colIdx];

	return {
		right: rightNeighbor !== undefined && rightNeighbor.date.slice(0, 7) !== month,
		bottom: bottomNeighbor !== undefined && bottomNeighbor.date.slice(0, 7) !== month
	};
}

const SHORT_MONTHS = [
	'Jan',
	'Feb',
	'Mar',
	'Apr',
	'May',
	'Jun',
	'Jul',
	'Aug',
	'Sep',
	'Oct',
	'Nov',
	'Dec'
] as const;

/** Day label for a calendar cell: `Oct 1` on the 1st of a month, bare day number otherwise. */
export function formatCalendarDayLabel(date: string): string {
	const day = Number(date.slice(8, 10));
	if (day === 1) {
		const month = SHORT_MONTHS[Number(date.slice(5, 7)) - 1];
		if (month !== undefined) return `${month} 1`;
	}
	return String(day);
}

export interface WeekMonthSegment {
	/** `YYYY-MM` key, e.g. `2026-09`. */
	monthKey: string;
	/** Three-letter uppercase badge, e.g. `SEP`. */
	label: string;
	/** Number of Mon–Fri weekdays in this week belonging to `monthKey`. */
	days: number;
	/** True when every weekday in this segment falls outside the semester range. */
	outOfRange: boolean;
}

/**
 * Proportional month segments for a school week (Mon–Fri). A week straddling
 * two months yields two segments ordered chronologically so the month column
 * places its horizontal divider proportionally inside the week row.
 */
export function monthSegmentsForWeek(week: PreviewWeek): WeekMonthSegment[] {
	const weekdays = week.days.filter((day) => !day.isWeekend);
	const segments: WeekMonthSegment[] = [];
	for (const day of weekdays) {
		const monthKey = day.date.slice(0, 7);
		const monthIdx = Number(day.date.slice(5, 7)) - 1;
		const label = (SHORT_MONTHS[monthIdx] ?? '').toUpperCase();
		const last = segments.at(-1);
		if (last && last.monthKey === monthKey) {
			last.days += 1;
			last.outOfRange = last.outOfRange && !day.inRange;
		} else {
			segments.push({
				monthKey,
				label,
				days: 1,
				outOfRange: !day.inRange
			});
		}
	}
	return segments;
}

export function targetDisplayLabel(target: EslEventTarget): string {
	return eslTargetLabel(target);
}
