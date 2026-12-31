import { describe, expect, it } from 'vite-plus/test';
import {
	WHITE_SLIPS_PER_B5_PAGE,
	assignmentCodeForGradeColumn,
	buildWhiteSlipDuplicateKey,
	chunkWhiteSlipsIntoPages,
	compareMonthDays,
	computeBulkWhiteSlipPatch,
	defaultWhiteSlipAssignmentCode,
	defaultWhiteSlipDates,
	extractWhiteSlipReminderOptions,
	formatWhiteSlipClassLine,
	formatWhiteSlipStudentLine,
	isValidMonthDay,
	isoDateToMonthDay,
	prefillWhiteSlipSelectionsFromGrades,
	resolveWhiteSlipAssignment,
	summarizeWhiteSlipsForBulkEdit,
	validateWhiteSlipAssignment,
	validateWhiteSlipsPrintReadiness,
	whiteSlipAssignmentOptionsForClassType
} from '$convex/shared/esl_white_slips';

describe('esl_white_slips domain helpers', () => {
	it('maps class types to allowed assignment options and defaults (Comm & G9 default to Recording)', () => {
		expect(defaultWhiteSlipAssignmentCode('Comm')).toBe('recording');
		expect(defaultWhiteSlipAssignmentCode('G9')).toBe('recording');
		expect(defaultWhiteSlipAssignmentCode('CLIL')).toBe('workbook');
		expect(defaultWhiteSlipAssignmentCode('H10A')).toBe('exam');
		expect(defaultWhiteSlipAssignmentCode('H10B')).toBe('exam');

		expect(whiteSlipAssignmentOptionsForClassType('Comm').map((o) => o.code)).toEqual([
			'recording',
			'passport',
			'workbook',
			'exam',
			'speech'
		]);
		expect(whiteSlipAssignmentOptionsForClassType('G9').map((o) => o.code)).toEqual([
			'recording',
			'passport',
			'exam'
		]);
		expect(whiteSlipAssignmentOptionsForClassType('CLIL').map((o) => o.code)).toEqual([
			'workbook',
			'speech',
			'worksheet'
		]);
		expect(whiteSlipAssignmentOptionsForClassType('H10A').map((o) => o.code)).toEqual([
			'exam',
			'recording',
			'speech',
			'worksheet'
		]);
	});

	it('resolves and validates preset and custom assignments', () => {
		expect(resolveWhiteSlipAssignment('recording')).toEqual({
			en: 'Recording',
			zh: '錄影/錄音'
		});
		expect(validateWhiteSlipAssignment({ assignmentCode: 'recording' })).toBeNull();
		expect(
			validateWhiteSlipAssignment({ assignmentCode: 'custom', assignmentEn: ' ', assignmentZh: '' })
		).not.toBeNull();
		expect(
			validateWhiteSlipAssignment({
				assignmentCode: 'custom',
				assignmentEn: 'Unit 5 Reading',
				assignmentZh: '第五單元閱讀'
			})
		).toBeNull();
		expect(resolveWhiteSlipAssignment('custom', '  Unit 5  ', ' 第五單元 ')).toEqual({
			en: 'Unit 5',
			zh: '第五單元'
		});
	});

	it('validates and compares M/D dates including Dec/Jan wrap-around', () => {
		expect(isValidMonthDay('12/29')).toBe(true);
		expect(isValidMonthDay('2/29')).toBe(true);
		expect(isValidMonthDay('2/30')).toBe(false);
		expect(isValidMonthDay('4/31')).toBe(false);
		expect(isValidMonthDay('')).toBe(false);
		expect(isValidMonthDay('2026-12-29')).toBe(false);

		expect(compareMonthDays('12/28', '1/4')).toBeLessThan(0);
		expect(compareMonthDays('1/4', '12/28')).toBeGreaterThan(0);
		expect(compareMonthDays('3/10', '3/17')).toBeLessThan(0);
		expect(compareMonthDays('5/5', '5/5')).toBe(0);

		expect(isoDateToMonthDay('2026-12-29')).toBe('12/29');
		expect(isoDateToMonthDay('2026-02-30')).toBe('');

		expect(defaultWhiteSlipDates('2026-12-29')).toEqual({
			assignedDate: '',
			dueDate: '12/29',
			lateDate: '1/5'
		});
	});

	it('extracts reminder quick-picks matching class type and grade', () => {
		const events = [
			{
				type: 'reminder' as const,
				reminderKind: 'recording' as const,
				title: 'Recording 1 Due',
				target: 'Comm' as const,
				date: '2026-12-22',
				endDate: '2026-12-26'
			},
			{
				type: 'reminder' as const,
				reminderKind: 'workbook_check' as const,
				title: 'WB Check',
				target: 'CLIL' as const,
				date: '2026-12-24'
			},
			{
				type: 'reminder' as const,
				reminderKind: 'passport_check' as const,
				title: 'Passport Check',
				target: 'Comm' as const,
				date: '2026-12-28'
			}
		];

		const commOptions = extractWhiteSlipReminderOptions(events, 'Comm', 7);
		expect(commOptions.map((o) => o.assignmentCode)).toEqual(['recording', 'passport']);
		expect(commOptions[0].endDateMd).toBe('12/26');

		const g9Options = extractWhiteSlipReminderOptions(events, 'G9', 9);
		expect(g9Options.map((o) => o.assignmentCode)).toEqual(['recording', 'passport']);

		const clilOptions = extractWhiteSlipReminderOptions(events, 'CLIL', 8);
		expect(clilOptions.map((o) => o.assignmentCode)).toEqual(['workbook']);
	});

	it('prefills student selections from gradebook scores and toggles blanks', () => {
		expect(assignmentCodeForGradeColumn('passport')).toBe('passport');
		expect(assignmentCodeForGradeColumn('recording')).toBe('recording');
		expect(assignmentCodeForGradeColumn('oral_exam')).toBe('exam');
		expect(assignmentCodeForGradeColumn('wb1')).toBe('workbook');
		expect(assignmentCodeForGradeColumn('wb2')).toBe('workbook');
		expect(assignmentCodeForGradeColumn('speaking')).toBe('speech');
		expect(assignmentCodeForGradeColumn('attitude')).toBeNull();

		const students = [
			{ _id: 's0' },
			{ _id: 's50' },
			{ _id: 's60' },
			{ _id: 's100' },
			{ _id: 'sb' }
		];
		const scores = { s0: 0, s50: 50, s60: 60, s100: 100, sb: undefined };

		expect(
			prefillWhiteSlipSelectionsFromGrades({
				students,
				scoreByStudentId: scores,
				includeBlanks: false
			})
		).toEqual([
			{ studentId: 's0', statusCode: '0' },
			{ studentId: 's50', statusCode: '1' }
		]);

		expect(
			prefillWhiteSlipSelectionsFromGrades({
				students,
				scoreByStudentId: scores,
				includeBlanks: true
			})
		).toEqual([
			{ studentId: 's0', statusCode: '0' },
			{ studentId: 's50', statusCode: '1' },
			{ studentId: 'sb', statusCode: '0' }
		]);
	});

	it('validates print readiness with non-blocking cautions and blocks empty selection', () => {
		expect(validateWhiteSlipsPrintReadiness([], 'data:image/png;base64,abc')).toEqual({
			isInvalid: true,
			hasCaution: false,
			missingItems: []
		});

		const ready = validateWhiteSlipsPrintReadiness(
			[
				{
					assignedDate: '12/20',
					dueDate: '12/29',
					lateDate: '1/5',
					chineseName: '王小明',
					englishName: 'Daniel',
					schoolStudentId: '1150001',
					homeroom: 'J101'
				}
			],
			'data:image/png;base64,abc'
		);
		expect(ready.isInvalid).toBe(false);
		expect(ready.hasCaution).toBe(false);
		expect(ready.missingItems).toEqual([]);

		const cautions = validateWhiteSlipsPrintReadiness(
			[
				{
					assignedDate: '12/30',
					dueDate: '12/29',
					lateDate: '12/28',
					chineseName: '王小明',
					englishName: '',
					schoolStudentId: '1150001',
					homeroom: null
				}
			],
			null
		);
		expect(cautions.isInvalid).toBe(false);
		expect(cautions.hasCaution).toBe(true);
		expect(cautions.missingItems).toContain('Teacher signature');
		expect(cautions.missingItems).toContain('Assigned date must be before Due date');
		expect(cautions.missingItems).toContain('Make up date must be after Due date');
		expect(cautions.missingItems).toContain('Student English name');
		expect(cautions.missingItems).toContain('Student homeroom class');
	});

	it('formats missing student/homeroom fields cleanly without stray slashes and chunks 3/page', () => {
		expect(formatWhiteSlipStudentLine('王小明', 'Daniel', '1150001')).toBe(
			'王小明 / Daniel (1150001)'
		);
		expect(formatWhiteSlipStudentLine('王小明', '', '1150001')).toBe('王小明 (1150001)');
		expect(formatWhiteSlipClassLine('G7 Elementary 1 Comm', 'J101')).toBe(
			'G7 Elementary 1 Comm / J101'
		);
		expect(formatWhiteSlipClassLine('G7 Elementary 1 Comm', null)).toBe('G7 Elementary 1 Comm');

		expect(WHITE_SLIPS_PER_B5_PAGE).toBe(3);
		expect(chunkWhiteSlipsIntoPages([1, 2, 3, 4]).map((p) => p.length)).toEqual([3, 1]);

		expect(
			buildWhiteSlipDuplicateKey({
				studentId: 's1',
				assignmentCode: 'recording',
				assignmentEn: 'Recording ',
				dueDate: '12/29'
			})
		).toBe('s1|recording|recording|12/29');
	});

	it('summarizes white slips for bulk edit and builds safe partial patches', () => {
		const mixedSummary = summarizeWhiteSlipsForBulkEdit([
			{
				classId: 'cls_a',
				classType: 'Comm',
				assignmentCode: 'recording',
				assignmentEn: 'Recording',
				assignmentZh: '錄影/錄音',
				statusCode: '0',
				assignedDate: '12/20',
				dueDate: '12/29',
				lateDate: '1/5'
			},
			{
				classId: 'cls_a',
				classType: 'Comm',
				assignmentCode: 'passport',
				assignmentEn: 'Passport',
				assignmentZh: '英文護照',
				statusCode: '1',
				assignedDate: '12/22',
				dueDate: '12/29',
				lateDate: '1/5'
			}
		]);
		expect(mixedSummary.sharedClassId).toBe('cls_a');
		expect(mixedSummary.sharedClassType).toBe('Comm');
		expect(mixedSummary.assignedDate).toEqual({ mixed: true, sharedValue: '' });
		expect(mixedSummary.dueDate).toEqual({ mixed: false, sharedValue: '12/29' });
		expect(mixedSummary.lateDate).toEqual({ mixed: false, sharedValue: '1/5' });
		expect(mixedSummary.sharedAssignmentCode).toBeNull();
		expect(mixedSummary.sharedStatusCode).toBeNull();

		// No changes -> empty patch
		expect(
			computeBulkWhiteSlipPatch(mixedSummary, {
				assignmentMode: 'keep',
				customEn: '',
				customZh: '',
				statusMode: 'keep',
				assignedDate: '',
				clearAssigned: false,
				dueDate: '12/29',
				clearDue: false,
				lateDate: '1/5',
				clearLate: false
			})
		).toEqual({ patch: {}, hasChanges: false });

		// Change only Due date & clear mixed Assigned date -> leaves assignment, status, and Make up untouched
		expect(
			computeBulkWhiteSlipPatch(mixedSummary, {
				assignmentMode: 'keep',
				customEn: '',
				customZh: '',
				statusMode: 'keep',
				assignedDate: '',
				clearAssigned: true,
				dueDate: '12/30',
				clearDue: false,
				lateDate: '1/5',
				clearLate: false
			})
		).toEqual({
			patch: { assignedDate: '', dueDate: '12/30' },
			hasChanges: true
		});

		// Multi-class slips have null sharedClassId and sharedClassType
		const crossClassSummary = summarizeWhiteSlipsForBulkEdit([
			{
				classId: 'cls_a',
				classType: 'Comm',
				assignmentCode: 'recording',
				assignmentEn: 'Recording',
				assignmentZh: '錄影/錄音',
				statusCode: '0',
				assignedDate: '',
				dueDate: '12/29',
				lateDate: '1/5'
			},
			{
				classId: 'cls_b',
				classType: 'CLIL',
				assignmentCode: 'workbook',
				assignmentEn: 'Workbook',
				assignmentZh: '作業本',
				statusCode: '0',
				assignedDate: '',
				dueDate: '12/29',
				lateDate: '1/5'
			}
		]);
		expect(crossClassSummary.sharedClassId).toBeNull();
		expect(crossClassSummary.sharedClassType).toBeNull();
		expect(crossClassSummary.sharedStatusCode).toBe('0');
	});
});
