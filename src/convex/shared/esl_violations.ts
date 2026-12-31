import type { ScheduleDayRow } from './esl_schedule_join';
import type { EslDay } from './esl_timetable';

export interface ScheduledClassSlot {
	date: string;
	period: number;
	weekday: EslDay;
}

export interface ViolationReasonItem {
	code?: string;
	en: string;
	zh?: string;
}

export interface CustomViolationReasonPreset {
	id: string;
	en: string;
	zh?: string;
}

export type ViolationTrigger = 'noBook' | 'noHw' | 'manual';
export type ViolationPrintStatus = 'queued' | 'printed';

export const SLIPS_PER_B5_PAGE = 4;
export const MAX_CUSTOM_VIOLATION_PRESETS = 20;
export const MAX_VIOLATION_REASON_LENGTH = 120;
export const MAX_VIOLATION_NOTE_LENGTH = 240;
export const MAX_REASONS_PER_VIOLATION = 8;

export const BUILT_IN_VIOLATION_PRESETS: readonly ViolationReasonItem[] = [
	{ en: 'Sleep in class', zh: '上課睡覺' },
	{ en: 'Absentminded', zh: '上課不專心' },
	{ en: 'Class Disturbance', zh: '上課不守秩序' },
	{ en: 'Littering', zh: '亂丟垃圾' },
	{ en: 'Late for class', zh: '遲進教室' },
	{ en: 'Vandalism', zh: '破壞公物' }
] as const;

const CHINESE_NUMERALS: Record<number, string> = {
	1: '一',
	2: '二',
	3: '三',
	4: '四',
	5: '五',
	6: '六',
	7: '七',
	8: '八',
	9: '九',
	10: '十'
};

export function toChineseCount(n: number): string {
	return CHINESE_NUMERALS[n] ?? String(n);
}

export function buildNoBookReason(count: number): ViolationReasonItem {
	const safeCount = Math.max(1, Math.floor(count));
	return {
		code: 'M',
		en: `Missing materials x ${safeCount}`,
		zh: `${toChineseCount(safeCount)}次未帶上課用品`
	};
}

export function buildNoHwReason(count: number): ViolationReasonItem {
	const safeCount = Math.max(1, Math.floor(count));
	return {
		code: 'W',
		en: `Didn't do homework x ${safeCount}`,
		zh: `${toChineseCount(safeCount)}次未寫作業`
	};
}

export function normalizeViolationReason(reason: ViolationReasonItem): ViolationReasonItem {
	const code = reason.code?.trim();
	const en = reason.en.trim();
	const zh = reason.zh?.trim();
	return {
		...(code ? { code } : {}),
		en,
		...(zh ? { zh } : {})
	};
}

export function resolveViolationReasons(doc: {
	trigger: ViolationTrigger;
	reasons?: readonly ViolationReasonItem[];
	consumedDates: readonly string[];
}): ViolationReasonItem[] {
	if (doc.reasons && doc.reasons.length > 0) {
		return doc.reasons.map(normalizeViolationReason);
	}
	const count = doc.consumedDates.length > 0 ? doc.consumedDates.length : 1;
	if (doc.trigger === 'noBook') return [buildNoBookReason(count)];
	if (doc.trigger === 'noHw') return [buildNoHwReason(count)];
	return [{ en: 'Other', zh: '其他' }];
}

export function validateViolationReasons(reasons: readonly ViolationReasonItem[]): string | null {
	if (reasons.length === 0) {
		return 'Select or enter at least one violation reason.';
	}
	if (reasons.length > MAX_REASONS_PER_VIOLATION) {
		return `You can include at most ${MAX_REASONS_PER_VIOLATION} reasons on a single violation.`;
	}
	for (const reason of reasons) {
		const en = reason.en.trim();
		const zh = reason.zh?.trim() ?? '';
		if (!en && !zh) {
			return 'Each violation reason must include English or Chinese text.';
		}
		if (en.length > MAX_VIOLATION_REASON_LENGTH || zh.length > MAX_VIOLATION_REASON_LENGTH) {
			return `Each violation reason must be at most ${MAX_VIOLATION_REASON_LENGTH} characters.`;
		}
		if (reason.code && reason.code.trim().length > 16) {
			return 'Violation reason code is too long.';
		}
	}
	return null;
}

export function validateCustomViolationPresets(
	presets: readonly CustomViolationReasonPreset[]
): string | null {
	if (presets.length > MAX_CUSTOM_VIOLATION_PRESETS) {
		return `You can save at most ${MAX_CUSTOM_VIOLATION_PRESETS} custom violation presets.`;
	}
	const seenIds = new Set<string>();
	for (const preset of presets) {
		const id = preset.id.trim();
		if (!id) return 'Each custom preset must have a non-empty ID.';
		if (seenIds.has(id)) return `Duplicate custom preset ID "${id}".`;
		seenIds.add(id);

		const en = preset.en.trim();
		const zh = preset.zh?.trim() ?? '';
		if (!en && !zh) {
			return 'Each custom preset must include English or Chinese text.';
		}
		if (en.length > MAX_VIOLATION_REASON_LENGTH || zh.length > MAX_VIOLATION_REASON_LENGTH) {
			return `Custom preset text must be at most ${MAX_VIOLATION_REASON_LENGTH} characters.`;
		}
	}
	return null;
}

export function computeViolationSequenceNumbers<
	T extends {
		_id: string;
		studentId: string;
		kind: 'point' | 'official';
		issuedAt: number;
		revokedAt?: number;
	}
>(demerits: readonly T[]): Map<string, number> {
	const activePoints = demerits
		.filter((d) => d.revokedAt === undefined && d.kind === 'point')
		.sort((a, b) => a.issuedAt - b.issuedAt || a._id.localeCompare(b._id));

	const countByStudent = new Map<string, number>();
	const sequenceById = new Map<string, number>();
	for (const doc of activePoints) {
		const next = (countByStudent.get(doc.studentId) ?? 0) + 1;
		countByStudent.set(doc.studentId, next);
		sequenceById.set(doc._id, next);
	}
	return sequenceById;
}

export function formatSlipDate(isoDate: string, period?: number | null): string {
	const base = /^\d{4}-\d{2}-\d{2}$/.test(isoDate) ? isoDate.replaceAll('-', '/') : isoDate;
	if (
		period !== undefined &&
		period !== null &&
		Number.isInteger(period) &&
		period >= 1 &&
		period <= 8
	) {
		return `${base} P${period}`;
	}
	return base;
}

export function formatSlipMissedDates(dates: readonly string[]): string {
	return dates
		.map((date) => {
			if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return date;
			const month = Number(date.slice(5, 7));
			const day = Number(date.slice(8, 10));
			return `${month}/${day}`;
		})
		.join(', ');
}

const UTC_WEEKDAY_TO_ESL_DAY: Record<number, EslDay | undefined> = {
	1: 'Monday',
	2: 'Tuesday',
	3: 'Wednesday',
	4: 'Thursday',
	5: 'Friday'
};

export function detectScheduledPeriodForDate(
	meetings: readonly { day: EslDay; period: number }[],
	isoDate: string
): number | null {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return null;
	const year = Number(isoDate.slice(0, 4));
	const month = Number(isoDate.slice(5, 7));
	const day = Number(isoDate.slice(8, 10));
	const utcDate = new Date(Date.UTC(year, month - 1, day));
	if (
		utcDate.getUTCFullYear() !== year ||
		utcDate.getUTCMonth() !== month - 1 ||
		utcDate.getUTCDate() !== day
	) {
		return null;
	}
	const eslDay = UTC_WEEKDAY_TO_ESL_DAY[utcDate.getUTCDay()];
	if (!eslDay) return null;
	const matching = meetings.filter((m) => m.day === eslDay).sort((a, b) => a.period - b.period);
	return matching[0]?.period ?? null;
}

export function chunkSlipsIntoPages<T>(
	slips: readonly T[],
	perPage: number = SLIPS_PER_B5_PAGE
): T[][] {
	const safePerPage = Math.max(1, Math.floor(perPage));
	const pages: T[][] = [];
	for (let i = 0; i < slips.length; i += safePerPage) {
		pages.push(slips.slice(i, i + safePerPage));
	}
	return pages;
}

export function formatViolationReasonLabel(reason: ViolationReasonItem): string {
	return [reason.zh, reason.en]
		.filter((part): part is string => Boolean(part && part.trim()))
		.join(' — ');
}

const WEEKDAY_SHORT_LABELS: Record<EslDay, string> = {
	Monday: 'Mon',
	Tuesday: 'Tue',
	Wednesday: 'Wed',
	Thursday: 'Thu',
	Friday: 'Fri'
};

export function encodeScheduledSlotKey(slot: Pick<ScheduledClassSlot, 'date' | 'period'>): string {
	return `${slot.date}|${slot.period}`;
}

export function parseScheduledSlotKey(key: string): { date: string; period: number } | null {
	const parts = key.split('|');
	if (parts.length !== 2) return null;
	const [date, periodStr] = parts;
	if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
	const period = Number(periodStr);
	if (!Number.isInteger(period) || period < 1 || period > 8) return null;
	return { date, period };
}

export function extractScheduledClassSlots(
	rows: readonly Pick<ScheduleDayRow, 'date' | 'period' | 'weekday' | 'status' | 'outOfWindow'>[]
): ScheduledClassSlot[] {
	const seen = new Set<string>();
	const slots: ScheduledClassSlot[] = [];
	for (const row of rows) {
		const isValid =
			row.status === 'teaching' ||
			row.status === 'oral_exam' ||
			(row.status === 'partial' && !row.outOfWindow);
		if (!isValid) continue;
		const key = encodeScheduledSlotKey(row);
		if (seen.has(key)) continue;
		seen.add(key);
		slots.push({ date: row.date, period: row.period, weekday: row.weekday });
	}
	return slots.sort((a, b) => a.date.localeCompare(b.date) || a.period - b.period);
}

export function pickDefaultScheduledSlot(
	slots: readonly ScheduledClassSlot[],
	todayDate: string
): ScheduledClassSlot | null {
	if (slots.length === 0) return null;
	const todaySlots = slots
		.filter((slot) => slot.date === todayDate)
		.sort((a, b) => a.period - b.period);
	if (todaySlots.length > 0) return todaySlots[0];

	const pastSlots = slots
		.filter((slot) => slot.date < todayDate)
		.sort((a, b) => b.date.localeCompare(a.date) || b.period - a.period);
	if (pastSlots.length > 0) return pastSlots[0];

	const upcomingSlots = slots
		.filter((slot) => slot.date > todayDate)
		.sort((a, b) => a.date.localeCompare(b.date) || a.period - b.period);
	return upcomingSlots[0] ?? null;
}

export function partitionScheduledClassSlots(
	slots: readonly ScheduledClassSlot[],
	todayDate: string
): { pastAndToday: ScheduledClassSlot[]; upcoming: ScheduledClassSlot[] } {
	const pastAndToday = slots
		.filter((slot) => slot.date <= todayDate)
		.sort((a, b) => b.date.localeCompare(a.date) || b.period - a.period);
	const upcoming = slots
		.filter((slot) => slot.date > todayDate)
		.sort((a, b) => a.date.localeCompare(b.date) || a.period - b.period);
	return { pastAndToday, upcoming };
}

export function formatScheduledSlotLabel(slot: ScheduledClassSlot, todayDate: string): string {
	const dateLabel = formatSlipDate(slot.date);
	const shortDay = WEEKDAY_SHORT_LABELS[slot.weekday];
	const suffix = slot.date === todayDate ? ' (Today)' : '';
	return `${dateLabel} (${shortDay}) · P${slot.period}${suffix}`;
}
