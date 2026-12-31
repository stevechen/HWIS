import type { EslClassType } from './esl_cohorts';
import { eventReachesClass } from './esl_events';
import type { ScheduleEventInput } from './esl_schedule_join';

export const WHITE_SLIPS_PER_B5_PAGE = 3;
export const MAX_WHITE_SLIP_LABEL_LENGTH = 80;
export const MAX_WHITE_SLIP_DATE_LENGTH = 10;

export const WHITE_SLIP_STATUS_CODES = ['0', '1'] as const;
export type WhiteSlipStatusCode = (typeof WHITE_SLIP_STATUS_CODES)[number];

export interface WhiteSlipStatusDefinition {
	readonly code: WhiteSlipStatusCode;
	readonly en: string;
	readonly zh: string;
}

export const WHITE_SLIP_STATUSES: Readonly<Record<WhiteSlipStatusCode, WhiteSlipStatusDefinition>> =
	{
		'0': {
			code: '0',
			en: "hasn't been submitted",
			zh: '未繳交'
		},
		'1': {
			code: '1',
			en: "wasn't completed",
			zh: '完成度不佳'
		}
	};

export const WHITE_SLIP_ASSIGNMENT_CODES = [
	'recording',
	'passport',
	'workbook',
	'exam',
	'speech',
	'worksheet',
	'custom'
] as const;
export type WhiteSlipAssignmentCode = (typeof WHITE_SLIP_ASSIGNMENT_CODES)[number];
export type WhiteSlipPresetAssignmentCode = Exclude<WhiteSlipAssignmentCode, 'custom'>;

export interface WhiteSlipAssignmentPreset {
	readonly code: WhiteSlipPresetAssignmentCode;
	readonly en: string;
	readonly zh: string;
}

export const WHITE_SLIP_ASSIGNMENT_PRESETS: readonly WhiteSlipAssignmentPreset[] = [
	{ code: 'recording', en: 'Recording', zh: '錄影/錄音' },
	{ code: 'passport', en: 'Passport', zh: '英文護照' },
	{ code: 'workbook', en: 'Workbook', zh: '作業本' },
	{ code: 'exam', en: 'Oral Exam', zh: '期中/末考口試' },
	{ code: 'speech', en: 'Speech Practice', zh: '演講練習' },
	{ code: 'worksheet', en: 'Worksheet', zh: '學習單' }
] as const;

const PRESET_BY_CODE: Readonly<Record<WhiteSlipPresetAssignmentCode, WhiteSlipAssignmentPreset>> = {
	recording: WHITE_SLIP_ASSIGNMENT_PRESETS[0],
	passport: WHITE_SLIP_ASSIGNMENT_PRESETS[1],
	workbook: WHITE_SLIP_ASSIGNMENT_PRESETS[2],
	exam: WHITE_SLIP_ASSIGNMENT_PRESETS[3],
	speech: WHITE_SLIP_ASSIGNMENT_PRESETS[4],
	worksheet: WHITE_SLIP_ASSIGNMENT_PRESETS[5]
};

const ASSIGNMENT_CODES_BY_CLASS_TYPE: Readonly<
	Record<EslClassType, readonly WhiteSlipPresetAssignmentCode[]>
> = {
	Comm: ['recording', 'passport', 'workbook', 'exam', 'speech'],
	G9: ['recording', 'passport', 'exam'],
	CLIL: ['workbook', 'speech', 'worksheet'],
	H10A: ['exam', 'recording', 'speech', 'worksheet'],
	H10B: ['exam', 'recording', 'speech', 'worksheet']
};

export function whiteSlipAssignmentOptionsForClassType(
	type: EslClassType
): readonly WhiteSlipAssignmentPreset[] {
	return ASSIGNMENT_CODES_BY_CLASS_TYPE[type].map((code) => PRESET_BY_CODE[code]);
}

export function defaultWhiteSlipAssignmentCode(type: EslClassType): WhiteSlipPresetAssignmentCode {
	switch (type) {
		case 'Comm':
		case 'G9':
			return 'recording';
		case 'CLIL':
			return 'workbook';
		case 'H10A':
		case 'H10B':
			return 'exam';
	}
}

export function resolveWhiteSlipAssignment(
	code: WhiteSlipAssignmentCode,
	customEn?: string,
	customZh?: string
): { en: string; zh: string } {
	if (code !== 'custom') {
		const preset = PRESET_BY_CODE[code];
		return { en: preset.en, zh: preset.zh };
	}
	return {
		en: (customEn ?? '').trim(),
		zh: (customZh ?? '').trim()
	};
}

export function validateWhiteSlipAssignment(input: {
	assignmentCode: WhiteSlipAssignmentCode;
	assignmentEn?: string;
	assignmentZh?: string;
}): string | null {
	if (input.assignmentCode !== 'custom') {
		return null;
	}
	const en = (input.assignmentEn ?? '').trim();
	const zh = (input.assignmentZh ?? '').trim();
	if (!en && !zh) {
		return 'Enter an English or Chinese label for the custom assignment.';
	}
	if (en.length > MAX_WHITE_SLIP_LABEL_LENGTH || zh.length > MAX_WHITE_SLIP_LABEL_LENGTH) {
		return `Custom assignment labels must be at most ${MAX_WHITE_SLIP_LABEL_LENGTH} characters.`;
	}
	return null;
}

const MONTH_DAY_REGEX =
	/^((0?[13578]|1[02])\/(0?[1-9]|[12][0-9]|3[01])|(0?[469]|11)\/(0?[1-9]|[12][0-9]|30)|(0?2)\/(0?[1-9]|1[0-9]|2[0-9]))$/;

export function isValidMonthDay(dateStr: string | null | undefined): boolean {
	if (!dateStr) return false;
	return MONTH_DAY_REGEX.test(dateStr.trim());
}

/**
 * Compares two M/D date strings, treating Nov/Dec vs Jan as a year wrap-around.
 * Returns negative if d1 < d2, positive if d1 > d2, 0 if equal.
 */
export function compareMonthDays(d1: string, d2: string): number {
	const [m1, day1] = d1.trim().split('/').map(Number);
	const [m2, day2] = d2.trim().split('/').map(Number);

	if ((m1 === 11 || m1 === 12) && m2 === 1) return -1;
	if (m1 === 1 && (m2 === 11 || m2 === 12)) return 1;

	if (m1 !== m2) return m1 - m2;
	return day1 - day2;
}

export function isoDateToMonthDay(isoDate: string): string {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return '';
	const year = Number(isoDate.slice(0, 4));
	const month = Number(isoDate.slice(5, 7));
	const day = Number(isoDate.slice(8, 10));
	const utc = new Date(Date.UTC(year, month - 1, day));
	if (
		utc.getUTCFullYear() !== year ||
		utc.getUTCMonth() !== month - 1 ||
		utc.getUTCDate() !== day
	) {
		return '';
	}
	return `${month}/${day}`;
}

export function defaultWhiteSlipDates(todayIsoDate: string): {
	assignedDate: string;
	dueDate: string;
	lateDate: string;
} {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(todayIsoDate)) {
		return { assignedDate: '', dueDate: '', lateDate: '' };
	}
	const year = Number(todayIsoDate.slice(0, 4));
	const month = Number(todayIsoDate.slice(5, 7));
	const day = Number(todayIsoDate.slice(8, 10));
	const utc = new Date(Date.UTC(year, month - 1, day));
	if (
		utc.getUTCFullYear() !== year ||
		utc.getUTCMonth() !== month - 1 ||
		utc.getUTCDate() !== day
	) {
		return { assignedDate: '', dueDate: '', lateDate: '' };
	}
	const lateUtc = new Date(Date.UTC(year, month - 1, day + 7));
	return {
		assignedDate: '',
		dueDate: `${month}/${day}`,
		lateDate: `${lateUtc.getUTCMonth() + 1}/${lateUtc.getUTCDate()}`
	};
}

export type WhiteSlipReminderKind = 'recording' | 'passport' | 'workbook_check' | 'passport_check';

export interface WhiteSlipReminderOption {
	title: string;
	reminderKind: WhiteSlipReminderKind;
	assignmentCode: WhiteSlipPresetAssignmentCode;
	isoDate: string;
	dateMd: string;
	endDateMd?: string;
}

const REMINDER_TO_ASSIGNMENT: Readonly<
	Partial<Record<NonNullable<ScheduleEventInput['reminderKind']>, WhiteSlipPresetAssignmentCode>>
> = {
	recording: 'recording',
	passport: 'passport',
	passport_check: 'passport',
	workbook_check: 'workbook'
};

export function extractWhiteSlipReminderOptions(
	events: readonly ScheduleEventInput[],
	classType: EslClassType,
	cohortGrade: number
): WhiteSlipReminderOption[] {
	const results: WhiteSlipReminderOption[] = [];
	for (const event of events) {
		if (event.type !== 'reminder' || !event.reminderKind) continue;
		const assignmentCode = REMINDER_TO_ASSIGNMENT[event.reminderKind];
		if (!assignmentCode) continue;
		if (!eventReachesClass(event.target, classType, cohortGrade)) continue;
		const dateMd = isoDateToMonthDay(event.date);
		if (!dateMd) continue;
		const endDateMd = event.endDate ? isoDateToMonthDay(event.endDate) : '';
		results.push({
			title: event.title,
			reminderKind: event.reminderKind as WhiteSlipReminderKind,
			assignmentCode,
			isoDate: event.date,
			dateMd,
			...(endDateMd ? { endDateMd } : {})
		});
	}
	return results.sort(
		(a, b) => a.isoDate.localeCompare(b.isoDate) || a.title.localeCompare(b.title)
	);
}

export function assignmentCodeForGradeColumn(colKey: string): WhiteSlipPresetAssignmentCode | null {
	switch (colKey) {
		case 'passport':
			return 'passport';
		case 'recording':
			return 'recording';
		case 'oral_exam':
			return 'exam';
		case 'wb1':
		case 'wb2':
			return 'workbook';
		case 'speaking':
			return 'speech';
		default:
			return null;
	}
}

export function prefillWhiteSlipSelectionsFromGrades(args: {
	students: readonly { _id: string }[];
	scoreByStudentId: Readonly<Record<string, number | undefined>>;
	includeBlanks: boolean;
}): { studentId: string; statusCode: WhiteSlipStatusCode }[] {
	const selections: { studentId: string; statusCode: WhiteSlipStatusCode }[] = [];
	for (const student of args.students) {
		const score = args.scoreByStudentId[student._id];
		if (score === undefined || !Number.isFinite(score)) {
			if (args.includeBlanks) {
				selections.push({ studentId: student._id, statusCode: '0' });
			}
			continue;
		}
		if (score === 0) {
			selections.push({ studentId: student._id, statusCode: '0' });
		} else if (score > 0 && score < 60) {
			selections.push({ studentId: student._id, statusCode: '1' });
		}
	}
	return selections;
}

export function buildWhiteSlipDuplicateKey(input: {
	studentId: string;
	assignmentCode: WhiteSlipAssignmentCode;
	assignmentEn: string;
	dueDate: string;
}): string {
	return [
		input.studentId.trim(),
		input.assignmentCode,
		input.assignmentEn.trim().toLowerCase(),
		input.dueDate.trim()
	].join('|');
}

export interface WhiteSlipPrintValidationInput {
	assignedDate: string;
	dueDate: string;
	lateDate: string;
	chineseName: string;
	englishName?: string | null;
	schoolStudentId: string;
	homeroom?: string | null;
}

export interface WhiteSlipPrintValidationState {
	isInvalid: boolean;
	hasCaution: boolean;
	missingItems: string[];
}

export function validateWhiteSlipsPrintReadiness(
	slips: readonly WhiteSlipPrintValidationInput[],
	signatureSrc: string | null | undefined
): WhiteSlipPrintValidationState {
	if (slips.length === 0) {
		return {
			isInvalid: true,
			hasCaution: false,
			missingItems: []
		};
	}

	const items = new Set<string>();
	if (!signatureSrc) {
		items.add('Teacher signature');
	}

	for (const slip of slips) {
		const isAssignedValid = isValidMonthDay(slip.assignedDate);
		const isDueValid = isValidMonthDay(slip.dueDate);
		const isLateValid = isValidMonthDay(slip.lateDate);

		if (!isAssignedValid) items.add('Assigned date');
		if (!isDueValid) items.add('Due date');
		if (!isLateValid) items.add('Make up date');

		if (isAssignedValid && isDueValid && compareMonthDays(slip.assignedDate, slip.dueDate) >= 0) {
			items.add('Assigned date must be before Due date');
		}
		if (isDueValid && isLateValid && compareMonthDays(slip.lateDate, slip.dueDate) <= 0) {
			items.add('Make up date must be after Due date');
		}

		if (!slip.chineseName.trim() || !slip.schoolStudentId.trim()) {
			items.add('Student name or ID');
		}
		if (!slip.englishName?.trim()) {
			items.add('Student English name');
		}
		if (!slip.homeroom?.trim()) {
			items.add('Student homeroom class');
		}
	}

	const missingItems = [...items];
	return {
		isInvalid: false,
		hasCaution: missingItems.length > 0,
		missingItems
	};
}

export function formatWhiteSlipStudentLine(
	chineseName: string,
	englishName: string | null | undefined,
	schoolStudentId: string
): string {
	const eng = englishName?.trim();
	if (eng) {
		return `${chineseName} / ${eng} (${schoolStudentId})`;
	}
	return `${chineseName} (${schoolStudentId})`;
}

export function formatWhiteSlipClassLine(
	className: string,
	homeroom: string | null | undefined
): string {
	const room = homeroom?.trim();
	if (room) {
		return `${className} / ${room}`;
	}
	return className;
}

export function chunkWhiteSlipsIntoPages<T>(
	slips: readonly T[],
	perPage: number = WHITE_SLIPS_PER_B5_PAGE
): T[][] {
	const safePerPage = Math.max(1, Math.floor(perPage));
	const pages: T[][] = [];
	for (let i = 0; i < slips.length; i += safePerPage) {
		pages.push(slips.slice(i, i + safePerPage));
	}
	return pages;
}

export interface WhiteSlipDateFieldSummary {
	mixed: boolean;
	sharedValue: string;
}

export interface WhiteSlipBulkEditSummary {
	count: number;
	sharedClassId: string | null;
	sharedClassType: EslClassType | null;
	assignedDate: WhiteSlipDateFieldSummary;
	dueDate: WhiteSlipDateFieldSummary;
	lateDate: WhiteSlipDateFieldSummary;
	sharedAssignmentCode: WhiteSlipAssignmentCode | null;
	sharedAssignmentEn: string | null;
	sharedAssignmentZh: string | null;
	sharedStatusCode: WhiteSlipStatusCode | null;
}

function summarizeStringField(values: readonly string[]): WhiteSlipDateFieldSummary {
	if (values.length === 0) return { mixed: false, sharedValue: '' };
	const first = values[0];
	const allEqual = values.every((value) => value === first);
	return allEqual ? { mixed: false, sharedValue: first } : { mixed: true, sharedValue: '' };
}

export interface WhiteSlipBulkEditSource {
	classId: string;
	classType: EslClassType;
	assignmentCode: WhiteSlipAssignmentCode;
	assignmentEn: string;
	assignmentZh: string;
	statusCode: WhiteSlipStatusCode;
	assignedDate: string;
	dueDate: string;
	lateDate: string;
}

export function summarizeWhiteSlipsForBulkEdit(
	slips: readonly WhiteSlipBulkEditSource[]
): WhiteSlipBulkEditSummary {
	if (slips.length === 0) {
		return {
			count: 0,
			sharedClassId: null,
			sharedClassType: null,
			assignedDate: { mixed: false, sharedValue: '' },
			dueDate: { mixed: false, sharedValue: '' },
			lateDate: { mixed: false, sharedValue: '' },
			sharedAssignmentCode: null,
			sharedAssignmentEn: null,
			sharedAssignmentZh: null,
			sharedStatusCode: null
		};
	}

	const first = slips[0];
	const sharedClassId = slips.every((s) => s.classId === first.classId) ? first.classId : null;
	const sharedClassType = slips.every((s) => s.classType === first.classType)
		? first.classType
		: null;
	const sameAssignment = slips.every(
		(s) =>
			s.assignmentCode === first.assignmentCode &&
			s.assignmentEn === first.assignmentEn &&
			s.assignmentZh === first.assignmentZh
	);
	const sameStatus = slips.every((s) => s.statusCode === first.statusCode);

	return {
		count: slips.length,
		sharedClassId,
		sharedClassType,
		assignedDate: summarizeStringField(slips.map((s) => s.assignedDate)),
		dueDate: summarizeStringField(slips.map((s) => s.dueDate)),
		lateDate: summarizeStringField(slips.map((s) => s.lateDate)),
		sharedAssignmentCode: sameAssignment ? first.assignmentCode : null,
		sharedAssignmentEn: sameAssignment ? first.assignmentEn : null,
		sharedAssignmentZh: sameAssignment ? first.assignmentZh : null,
		sharedStatusCode: sameStatus ? first.statusCode : null
	};
}

export interface BulkWhiteSlipDraft {
	assignmentMode: 'keep' | WhiteSlipAssignmentCode;
	customEn: string;
	customZh: string;
	statusMode: 'keep' | WhiteSlipStatusCode;
	assignedDate: string;
	clearAssigned: boolean;
	dueDate: string;
	clearDue: boolean;
	lateDate: string;
	clearLate: boolean;
}

export interface BulkWhiteSlipPatch {
	assignmentCode?: WhiteSlipAssignmentCode;
	assignmentEn?: string;
	assignmentZh?: string;
	statusCode?: WhiteSlipStatusCode;
	assignedDate?: string;
	dueDate?: string;
	lateDate?: string;
}

export function computeBulkWhiteSlipPatch(
	summary: WhiteSlipBulkEditSummary,
	draft: BulkWhiteSlipDraft
): { patch: BulkWhiteSlipPatch; hasChanges: boolean } {
	const patch: BulkWhiteSlipPatch = {};

	if (draft.assignmentMode !== 'keep') {
		patch.assignmentCode = draft.assignmentMode;
		if (draft.assignmentMode === 'custom') {
			patch.assignmentEn = draft.customEn.trim();
			patch.assignmentZh = draft.customZh.trim();
		}
	}

	if (draft.statusMode !== 'keep') {
		patch.statusCode = draft.statusMode;
	}

	const applyDateField = (
		field: 'assignedDate' | 'dueDate' | 'lateDate',
		fieldSummary: WhiteSlipDateFieldSummary,
		rawValue: string,
		clear: boolean
	) => {
		if (clear) {
			patch[field] = '';
			return;
		}
		const trimmed = rawValue.trim();
		if (fieldSummary.mixed) {
			if (trimmed !== '') {
				patch[field] = trimmed;
			}
			return;
		}
		if (trimmed !== fieldSummary.sharedValue) {
			patch[field] = trimmed;
		}
	};

	applyDateField('assignedDate', summary.assignedDate, draft.assignedDate, draft.clearAssigned);
	applyDateField('dueDate', summary.dueDate, draft.dueDate, draft.clearDue);
	applyDateField('lateDate', summary.lateDate, draft.lateDate, draft.clearLate);

	return {
		patch,
		hasChanges: Object.keys(patch).length > 0
	};
}
