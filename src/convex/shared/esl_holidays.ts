/**
 * Taiwan official holiday CSV decoding/parsing, caption translation,
 * lunar off-day clustering, and S1/S2 end-date suggestion helpers.
 */

import { nextEslDate, previousEslDate, shiftEslDate } from './esl_dates';

/** One Taiwan-Calendar day row, as the holiday API serves it (`YYYYMMDD`). */
export type TaiwanCalendarDayRow = {
	date: string;
	isHoliday: boolean;
	caption: string;
};

/** Read an API `YYYYMMDD` date (or an already-dashed one) as `YYYY-MM-DD`. */
function normalizeHolidayDate(date: string): string {
	const digits = date.replace(/-/g, '');
	if (/^\d{8}$/.test(digits)) {
		return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`;
	}
	return date;
}

/**
 * The off-day dates of one lunar festival with their captions: the
 * contiguous `isHoliday=true` run containing its caption.
 *
 * A cluster, not an exact caption==date lookup: when lunar 5/5 falls on a
 * Saturday (Dragon Boat 2025-05-31), the observed school off-day (Fri 05-30)
 * is captioned 補假 — but both rows share one `isHoliday` run with the
 * festival (t185 §2).
 */
export function findLunarOffDays(
	dayRows: readonly TaiwanCalendarDayRow[],
	festivalCaption: string
): { date: string; caption: string }[] {
	const normalized = dayRows
		.map((row) => ({
			date: normalizeHolidayDate(row.date),
			isHoliday: row.isHoliday,
			caption: row.caption
		}))
		.sort((a, b) => a.date.localeCompare(b.date));
	const runs: { date: string; caption: string }[][] = [];
	for (const row of normalized) {
		if (!row.isHoliday) continue;
		const current = runs[runs.length - 1];
		const previous = current?.[current.length - 1];
		if (current && previous && nextEslDate(previous.date) === row.date) {
			current.push(row);
		} else {
			runs.push([row]);
		}
	}
	return runs
		.filter((run) => run.some((row) => row.caption.includes(festivalCaption)))
		.flatMap((run) => run.map((row) => ({ date: row.date, caption: row.caption })));
}

/**
 * The off-day dates of one lunar festival (captions dropped) — the seed's
 * weekday-math seam. See `findLunarOffDays` for the cluster rule.
 */
export function findLunarOffCluster(
	dayRows: readonly TaiwanCalendarDayRow[],
	festivalCaption: string
): string[] {
	return findLunarOffDays(dayRows, festivalCaption).map((row) => row.date);
}

/**
 * How far the S1 end-date default sits before the CNY break (ticket #209):
 * two weeks (14 calendar days), revised from the earlier 3-day rule. Exact
 * calendar days — no weekend shifting — so the admin sees a stable date to
 * adjust freely.
 */
export const S1_END_CNY_LEAD_DAYS = 14;

/** Suggested S1 end date: `S1_END_CNY_LEAD_DAYS` calendar days before CNY starts. */
export function suggestedS1EndDate(cnyRunStart: string): string {
	return shiftEslDate(cnyRunStart, -S1_END_CNY_LEAD_DAYS);
}

/**
 * The proposed S2 end: July 1st of the school year's second calendar year
 * (`2025-2026` → `2026-07-01`). Pure — no cache read — so both terms share
 * one `endDateDefault` seam.
 */
export function suggestedS2EndDate(schoolYear: string): string {
	const second = schoolYear.split('-')[1] ?? schoolYear;
	return `${second}-07-01`;
}

/**
 * Official-calendar CSV upload (ticket #207): dataset 14718 rows land in
 * the year-keyed `esl_holiday_cache`, which stays the runtime source the
 * seed reads at seed time.
 *
 * The Directorate-General files arrive in two encodings — Big5 (ROC-114
 * style) or UTF-8 with BOM (ROC-115/116 style) — with headers
 * `西元日期,星期,是否放假,備註`, dates as `YYYYMMDD`, and `是否放假=2`
 * marking an off day. Every row (off or workday) is stored: the official
 * `補假` rows are authoritative, so no weekend-makeup synthesis happens
 * anywhere in this flow.
 */

/**
 * Cleaned festival-caption translations (ticket #208): one key per caption
 * (the duplicated `端午節` is merged), with `春節→Chinese New Year` kept as
 * the fallback the S1 defaults read. Captions outside this list are not
 * dropped — `translateHolidayCaption` carries them verbatim and flags them
 * for manual translation instead.
 */
export const HOLIDAY_CAPTION_TRANSLATIONS: Record<string, string> = {
	開國紀念日: "New Year's Day",
	補假: 'Compensatory day off',
	和平紀念日: 'Peace Memorial Day',
	兒童節及民族掃墓節: "Children's Day and Tomb-Sweeping Day",
	兒童節: "Children's Day",
	民族掃墓節: 'Tomb-Sweeping Day',
	清明節: 'Tomb-Sweeping Day',
	端午節: 'Dragon Boat Festival',
	中秋節: 'Moon Festival',
	國慶日: 'Double Tenth Day',
	勞動節: 'Labor Day',
	'孔子誕辰紀念日/教師節': "Teacher's Day",
	教師節: "Teacher's Day",
	臺灣光復暨金門古寧頭大捷紀念日: 'Retrocession Day',
	行憲紀念日: 'Xmas',
	小年夜: "Lunar New Year's Eve",
	農曆除夕: "Lunar New Year's Eve",
	春節: 'Chinese New Year'
};

/**
 * English label for an official-calendar caption. Known captions translate
 * through the cleaned map; unknown ones ride through verbatim with
 * `needsTranslation: true` so the cache row is flagged for a human. Empty
 * captions (workday rows) carry no note and need no flag.
 */
export function translateHolidayCaption(caption: string): {
	english: string;
	needsTranslation: boolean;
} {
	const trimmed = caption.trim();
	if (trimmed === '') return { english: '', needsTranslation: false };
	const english = HOLIDAY_CAPTION_TRANSLATIONS[trimmed];
	if (english === undefined) return { english: trimmed, needsTranslation: true };
	return { english, needsTranslation: false };
}

/** One parsed official-calendar row, in the cache's storage form. */
export type HolidayCsvRow = {
	/** Day in `YYYYMMDD` form, e.g. `20250101`. */
	date: string;
	/** True when `是否放假` is `2`. */
	isHoliday: boolean;
	/** The `備註` caption, e.g. `元旦`, `補假` — empty otherwise. */
	caption: string;
};

const HOLIDAY_REQUIRED_HEADERS = ['西元日期', '星期', '是否放假', '備註'] as const;

/**
 * Decode an uploaded calendar file: strip a UTF-8 BOM when present,
 * otherwise decode strict UTF-8 with a Big5 fallback (the ROC-114 files
 * carry no BOM, so undecodable-as-UTF-8 bytes mean Big5).
 */
export function decodeHolidayBytes(bytes: Uint8Array): string {
	let buf = bytes;
	if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
		buf = buf.subarray(3);
	}
	try {
		return new TextDecoder('utf-8', { fatal: true }).decode(buf);
	} catch {
		return new TextDecoder('big5').decode(buf);
	}
}

/** Split one CSV line, honouring double-quoted fields. */
function splitHolidayCsvLine(line: string): string[] {
	const cells: string[] = [];
	let current = '';
	let inQuotes = false;
	for (let i = 0; i < line.length; i++) {
		const char = line[i];
		if (char === '"') {
			if (inQuotes && line[i + 1] === '"') {
				current += '"';
				i++;
			} else {
				inQuotes = !inQuotes;
			}
			continue;
		}
		if (char === ',' && !inQuotes) {
			cells.push(current.trim());
			current = '';
			continue;
		}
		current += char;
	}
	cells.push(current.trim());
	return cells;
}

/** Whether an 8-digit string is a real calendar date. */
function isRealYyyymmdd(digits: string): boolean {
	const year = Number(digits.slice(0, 4));
	const month = Number(digits.slice(4, 6));
	const day = Number(digits.slice(6, 8));
	if (month < 1 || month > 12 || day < 1 || day > 31) return false;
	const check = new Date(Date.UTC(year, month - 1, day));
	return (
		check.getUTCFullYear() === year &&
		check.getUTCMonth() === month - 1 &&
		check.getUTCDate() === day
	);
}

/**
 * Parse official-calendar CSV text (already decoded) into cache rows.
 *
 * Requires the four official headers (extra columns are tolerated),
 * keeps file order, skips rows without a valid `YYYYMMDD` date, and
 * throws when the file is empty, headerless, or holds no usable row.
 */
export function parseHolidayCsv(csvText: string): HolidayCsvRow[] {
	const withoutBom = csvText.replace(/^\ufeff/, '');
	const lines = withoutBom
		.replace(/\r\n/g, '\n')
		.replace(/\r/g, '\n')
		.split('\n')
		.filter((line) => line.trim() !== '');

	if (lines.length === 0) {
		throw new Error('CSV file is empty');
	}
	const headers = splitHolidayCsvLine(lines[0] ?? '');
	for (const required of HOLIDAY_REQUIRED_HEADERS) {
		if (!headers.includes(required)) {
			throw new Error(`Missing required header: ${required}`);
		}
	}
	const dateIdx = headers.indexOf('西元日期');
	const offIdx = headers.indexOf('是否放假');
	const noteIdx = headers.indexOf('備註');
	const needed = Math.max(dateIdx, offIdx, noteIdx);

	const rows: HolidayCsvRow[] = [];
	for (const line of lines.slice(1)) {
		const cells = splitHolidayCsvLine(line);
		if (cells.length <= needed) continue;
		const digits = (cells[dateIdx] ?? '').trim();
		if (!/^\d{8}$/.test(digits) || !isRealYyyymmdd(digits)) continue;
		rows.push({
			date: digits,
			isHoliday: (cells[offIdx] ?? '').trim() === '2',
			caption: (cells[noteIdx] ?? '').trim()
		});
	}
	if (rows.length === 0) {
		throw new Error('No valid rows found in CSV');
	}
	return rows;
}

export type GovPreviewDay = {
	/** `YYYY-MM-DD` in-window date. */
	date: string;
	/** Translated English name. */
	name: string;
	needsReview: boolean;
};

export type GovYearPreview = {
	rocYear: string;
	fileName: string | null;
	status: 'ok' | 'missing' | 'unreadable';
	days: number;
	holidays: number;
};

export type GovPreviewResult = {
	years: GovYearPreview[];
	days: GovPreviewDay[];
	skippedTaken: number;
	outOfRange: number;
	plainWeekends: number;
	weekendHolidays: number;
};
