import { page } from 'vite-plus/test/browser';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { render } from 'vitest-browser-svelte';
import { createConvexQueryRouter, queryResult } from '$src/../tests/mocks/convex';
import { signatureStorageKey } from '$lib/esl/violation-signature';
import { printOnlyDraftsStorageKey } from '$lib/esl/violation-print-drafts';

const mockUseQuery = vi.fn();
const mockMutation = vi.fn();
const mockGoto = vi.fn();
const mockUrl = { value: new URL('http://localhost/esl/slips') };

vi.mock('convex-svelte', () => ({
	useQuery: (...args: unknown[]) => mockUseQuery(...args),
	useConvexClient: vi.fn(() => ({
		mutation: (...args: unknown[]) => mockMutation(...args),
		query: vi.fn().mockResolvedValue({})
	}))
}));

vi.mock('$app/state', () => ({
	page: {
		get url() {
			return mockUrl.value;
		}
	}
}));

vi.mock('$app/navigation', () => ({
	goto: (...args: unknown[]) => {
		const target = args[0];
		if (typeof target === 'string') {
			mockUrl.value = new URL(target, 'http://localhost');
		}
		return mockGoto(...args);
	}
}));

import SlipsPage from '$src/routes/esl/slips/+page.svelte';

function makeSlip(index: number, classId = 'class_a', className = 'G7 Ele 1 Comm') {
	return {
		demeritId: `dem_${index}`,
		classId,
		className,
		semesterId: 'sem_1',
		studentId: `stu_${index}`,
		chineseName: `學生${index}`,
		englishName: `Student${index}`,
		schoolStudentId: `115000${index}`,
		homeroom: 'J101',
		teacherName: 'Ms. Lin',
		trigger: 'manual' as const,
		reasons: [{ en: 'Sleep in class', zh: '上課睡覺' }],
		consumedDates: [],
		incidentDate: '2026-12-29',
		period: 4,
		note: `Note ${index}`,
		timesRecorded: 1,
		pointCap: 3,
		issuedAt: 1_700_000_000_000 + index * 1000,
		printStatus: 'queued' as const
	};
}

function makeWhiteSlip(index: number, overrides: Record<string, unknown> = {}) {
	return {
		slipId: `wslip_${index}`,
		classId: 'class_a',
		className: 'G7 Ele 1 Comm',
		classType: 'Comm' as const,
		semesterId: 'sem_1',
		studentId: `stu_${index}`,
		chineseName: `學生${index}`,
		englishName: `Student${index}`,
		schoolStudentId: `115000${index}`,
		homeroom: 'J101',
		teacherName: 'Ms. Lin',
		assignmentCode: 'recording' as const,
		assignmentEn: 'Recording',
		assignmentZh: '錄影/錄音',
		statusCode: '0' as const,
		assignedDate: '12/22',
		dueDate: '12/29',
		lateDate: '1/5',
		printStatus: 'queued' as const,
		createdAt: 1_700_000_000_000 + index * 1000,
		updatedAt: 1_700_000_000_000 + index * 1000,
		...overrides
	};
}

function makeWhiteWorkspace(overrides: Record<string, unknown> = {}) {
	return {
		viewerId: 'user_t1',
		viewerName: 'Ms. Lin',
		isEslAdmin: false,
		scope: 'mine',
		classes: [
			{
				_id: 'class_a',
				name: 'G7 Ele 1 Comm',
				type: 'Comm' as const,
				grade: 7,
				year: '2026-2027',
				teacherName: 'Ms. Lin',
				semesterId: 'sem_1',
				meetings: [{ day: 'Tuesday', period: 4 }],
				scheduledSlots: [{ date: '2026-12-22', period: 4, weekday: 'Tuesday' as const }],
				reminderOptions: [
					{
						title: 'Recording 1 Due',
						reminderKind: 'recording' as const,
						assignmentCode: 'recording' as const,
						isoDate: '2026-12-29',
						dateMd: '12/29'
					}
				],
				gradeBlocks: [
					{
						examAnchor: 'Exam 1',
						scheme: 'comm' as const,
						scoresByStudent: {
							stu_1: { passport: 0, recording: 40 },
							stu_2: { passport: 50, recording: 90 },
							stu_3: { passport: 100 }
						}
					}
				],
				students: [
					{
						_id: 'stu_1',
						chineseName: '王小明',
						englishName: 'Daniel',
						schoolStudentId: '1150001',
						homeroom: 'J101'
					},
					{
						_id: 'stu_2',
						chineseName: '林小華',
						englishName: '',
						schoolStudentId: '1150002',
						homeroom: null
					},
					{
						_id: 'stu_3',
						chineseName: '張小美',
						englishName: 'Amy',
						schoolStudentId: '1150003',
						homeroom: 'J103'
					}
				]
			},
			{
				_id: 'class_b',
				name: 'G8 Basic 1 CLIL',
				type: 'CLIL' as const,
				grade: 8,
				year: '2026-2027',
				teacherName: 'Ms. Lin',
				semesterId: 'sem_1',
				meetings: [{ day: 'Wednesday', period: 2 }],
				scheduledSlots: [],
				reminderOptions: [],
				gradeBlocks: [],
				students: [
					{
						_id: 'stu_b1',
						chineseName: '陳大安',
						englishName: 'Ben',
						schoolStudentId: '1140001',
						homeroom: 'J201'
					}
				]
			}
		],
		queuedSlips: [
			makeWhiteSlip(1),
			makeWhiteSlip(2),
			makeWhiteSlip(3),
			makeWhiteSlip(4, { classId: 'class_b', className: 'G8 Basic 1 CLIL', classType: 'CLIL' })
		],
		recentPrintedSlips: [
			makeWhiteSlip(9, { printStatus: 'printed', printedAt: 1_700_000_009_000 })
		],
		...overrides
	};
}

function makeWorkspace(overrides: Record<string, unknown> = {}) {
	return {
		viewerId: 'user_t1',
		viewerName: 'Ms. Lin',
		isEslAdmin: false,
		scope: 'mine',
		customViolationReasons: [{ id: 'cv_1', en: 'Using phone', zh: '上課滑手機' }],
		classes: [
			{
				_id: 'class_a',
				name: 'G7 Ele 1 Comm',
				type: 'Comm',
				grade: 7,
				year: '2026-2027',
				teacherName: 'Ms. Lin',
				semesterId: 'sem_1',
				thresholdM: 3,
				thresholdW: 3,
				demeritPointCap: 3,
				meetings: [{ day: 'Tuesday', period: 4 }],
				scheduledSlots: [
					{ date: '2026-12-22', period: 4, weekday: 'Tuesday' as const },
					{ date: '2026-12-29', period: 4, weekday: 'Tuesday' as const }
				],
				students: [
					{
						_id: 'stu_1',
						chineseName: '王小明',
						englishName: 'Daniel',
						schoolStudentId: '1150001',
						homeroom: 'J101',
						activeViolationCount: 1
					},
					{
						_id: 'stu_cap',
						chineseName: '林小華',
						englishName: 'Grace',
						schoolStudentId: '1150002',
						homeroom: 'J102',
						activeViolationCount: 3
					}
				]
			},
			{
				_id: 'class_b',
				name: 'G8 Basic 1 CLIL',
				type: 'CLIL',
				grade: 8,
				year: '2026-2027',
				teacherName: 'Ms. Lin',
				semesterId: 'sem_1',
				thresholdM: 3,
				thresholdW: 3,
				demeritPointCap: 3,
				meetings: [{ day: 'Wednesday', period: 2 }],
				scheduledSlots: [
					{ date: '2026-12-23', period: 2, weekday: 'Wednesday' as const },
					{ date: '2026-12-30', period: 2, weekday: 'Wednesday' as const }
				],
				students: [
					{
						_id: 'stu_b1',
						chineseName: '陳大安',
						englishName: 'Ben',
						schoolStudentId: '1140001',
						homeroom: 'J201',
						activeViolationCount: 0
					}
				]
			}
		],
		queuedSlips: [
			makeSlip(1, 'class_a', 'G7 Ele 1 Comm'),
			makeSlip(2, 'class_a', 'G7 Ele 1 Comm'),
			makeSlip(3, 'class_b', 'G8 Basic 1 CLIL'),
			makeSlip(4, 'class_b', 'G8 Basic 1 CLIL'),
			makeSlip(5, 'class_b', 'G8 Basic 1 CLIL')
		],
		recentPrintedSlips: [
			{
				...makeSlip(9, 'class_a', 'G7 Ele 1 Comm'),
				printStatus: 'printed' as const,
				printedAt: 1_700_000_009_000
			}
		],
		...overrides
	};
}

describe('ESL Slips page (/esl/slips)', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockUrl.value = new URL('http://localhost/esl/slips');
		window.localStorage.clear();
		window.sessionStorage.clear();
		mockMutation.mockResolvedValue({ updatedCount: 1, createdCount: 2, results: [] });
	});

	it('packs 5 cross-class slips into 2 JIS B5 sheets (4 + 1) and applies cached browser signature to every slip', async () => {
		const fakeSig =
			'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
		window.localStorage.setItem(signatureStorageKey('user_t1'), fakeSig);
		mockUseQuery.mockImplementation(
			createConvexQueryRouter({
				'esl/classroom:getViolationSlipsWorkspace': queryResult(makeWorkspace()),
				'esl/whiteSlips:getWhiteSlipsWorkspace': queryResult(makeWhiteWorkspace())
			})
		);

		render(SlipsPage);

		await expect.element(page.getByTestId('slips.tab.violations-count')).toHaveTextContent('5');
		await expect.element(page.getByTestId('slips.tab.white-count')).toHaveTextContent('4');

		await expect
			.element(page.getByTestId('violation-slips.sheet-summary'))
			.toHaveTextContent('2 JIS B5 sheets (4/sheet) · 3 open slots on last sheet');
		await expect.element(page.getByTestId('violation-slips.sheet.0')).toBeInTheDocument();
		await expect.element(page.getByTestId('violation-slips.sheet.1')).toBeInTheDocument();

		const sheet0Cards = page
			.getByTestId('violation-slips.sheet.0')
			.element()
			.querySelectorAll('article.violation-slip-slot');
		const sheet1Cards = page
			.getByTestId('violation-slips.sheet.1')
			.element()
			.querySelectorAll('article.violation-slip-slot');
		expect(sheet0Cards.length).toBe(4);
		expect(sheet1Cards.length).toBe(1);

		const sigImages = document.querySelectorAll('[data-testid="violation-slip.signature-img"]');
		expect(sigImages.length).toBe(5);

		await page.getByTestId('violation-slips.mark-printed-btn').click();
		expect(mockMutation).toHaveBeenCalledWith(expect.anything(), {
			demeritIds: ['dem_1', 'dem_2', 'dem_3', 'dem_4', 'dem_5'],
			action: 'mark_printed'
		});
	});

	it('shows non-blocking missing-signature warning and supports dismiss and re-queue actions', async () => {
		mockUseQuery.mockImplementation(
			createConvexQueryRouter({
				'esl/classroom:getViolationSlipsWorkspace': queryResult(
					makeWorkspace({ queuedSlips: [makeSlip(1, 'class_a', 'G7 Ele 1 Comm')] })
				),
				'esl/whiteSlips:getWhiteSlipsWorkspace': queryResult(
					makeWhiteWorkspace({ queuedSlips: [] })
				)
			})
		);

		render(SlipsPage);

		await expect
			.element(page.getByTestId('violation-slips.no-signature-warning'))
			.toBeInTheDocument();

		await page.getByTestId('violation-slips.dismiss.dem_1').click();
		expect(mockMutation).toHaveBeenCalledWith(expect.anything(), {
			demeritIds: ['dem_1'],
			action: 'dismiss'
		});

		await page.getByTestId('violation-slips.recent-toggle').click();
		await page.getByTestId('violation-slips.requeue.dem_9').click();
		expect(mockMutation).toHaveBeenCalledWith(expect.anything(), {
			demeritIds: ['dem_9'],
			action: 'queue'
		});
	});

	it('shows Official Warning exclusion notice in Record mode and adds Print-only drafts without mutating Convex', async () => {
		mockUseQuery.mockImplementation(
			createConvexQueryRouter({
				'esl/classroom:getViolationSlipsWorkspace': queryResult(makeWorkspace({ queuedSlips: [] })),
				'esl/whiteSlips:getWhiteSlipsWorkspace': queryResult(
					makeWhiteWorkspace({ queuedSlips: [] })
				)
			})
		);

		render(SlipsPage);

		await page.getByTestId('violation-slips.new-btn').click();
		await expect.element(page.getByTestId('create-violation.dialog')).toBeInTheDocument();

		await page.getByTestId('create-violation.student.stu_cap').click();
		await expect
			.element(page.getByTestId('create-violation.official-warning-notice'))
			.toBeInTheDocument();

		await page.getByTestId('create-violation.mode-print-only').click();
		await expect
			.element(page.getByTestId('create-violation.official-warning-notice'))
			.not.toBeInTheDocument();

		await page.getByTestId('create-violation.student.stu_1').click();
		await page.getByTestId('create-violation.preset.absentminded').click();
		await page.getByTestId('create-violation.submit').click();

		await expect.element(page.getByTestId('create-violation.dialog')).not.toBeInTheDocument();
		expect(mockMutation).not.toHaveBeenCalled();

		const stored = window.sessionStorage.getItem(printOnlyDraftsStorageKey('user_t1'));
		expect(stored).not.toBeNull();
		await expect.element(page.getByTestId('violation-slips.sheet.0')).toBeInTheDocument();
	});

	it('removes cached signature cleanly via SignatureUploadCard Remove button', async () => {
		const fakeSig =
			'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
		window.localStorage.setItem(signatureStorageKey('user_t1'), fakeSig);
		mockUseQuery.mockImplementation(
			createConvexQueryRouter({
				'esl/classroom:getViolationSlipsWorkspace': queryResult(
					makeWorkspace({ queuedSlips: [makeSlip(1)] })
				),
				'esl/whiteSlips:getWhiteSlipsWorkspace': queryResult(
					makeWhiteWorkspace({ queuedSlips: [] })
				)
			})
		);

		render(SlipsPage);
		await expect.element(page.getByTestId('signature-upload.preview')).toBeInTheDocument();

		await page.getByTestId('signature-upload.remove').click();
		expect(window.localStorage.getItem(signatureStorageKey('user_t1'))).toBeNull();
		await expect
			.element(page.getByTestId('violation-slips.no-signature-warning'))
			.toBeInTheDocument();
	});

	it('uses a single class-aware Date & Period selector with custom fallback', async () => {
		mockUseQuery.mockImplementation(
			createConvexQueryRouter({
				'esl/classroom:getViolationSlipsWorkspace': queryResult(makeWorkspace({ queuedSlips: [] })),
				'esl/whiteSlips:getWhiteSlipsWorkspace': queryResult(
					makeWhiteWorkspace({ queuedSlips: [] })
				)
			})
		);

		render(SlipsPage);
		await page.getByTestId('violation-slips.new-btn').click();

		const datePeriodSelect = page.getByTestId('create-violation.date-period');
		await expect.element(datePeriodSelect).toBeInTheDocument();
		await expect.element(page.getByTestId('create-violation.date')).not.toBeInTheDocument();
		await expect.element(page.getByTestId('create-violation.period')).not.toBeInTheDocument();

		const classAOptions = [...(datePeriodSelect.element() as HTMLSelectElement).options].map(
			(opt) => opt.value
		);
		expect(classAOptions).toContain('2026-12-22|4');
		expect(classAOptions).toContain('2026-12-29|4');
		expect(classAOptions).not.toContain('2026-12-23|2');

		await page.getByTestId('create-violation.class-select').selectOptions('class_b');
		const classBSelect = page
			.getByTestId('create-violation.date-period')
			.element() as HTMLSelectElement;
		const classBOptions = [...classBSelect.options].map((opt) => opt.value);
		expect(classBOptions).toContain('2026-12-23|2');
		expect(classBOptions).toContain('2026-12-30|2');
		expect(classBOptions).not.toContain('2026-12-29|4');

		await page.getByTestId('create-violation.date-period').selectOptions('__custom__');
		await expect.element(page.getByTestId('create-violation.date')).toBeInTheDocument();
		await expect.element(page.getByTestId('create-violation.period')).toBeInTheDocument();

		await page.getByTestId('create-violation.date-period').selectOptions('2026-12-23|2');
		await expect.element(page.getByTestId('create-violation.date')).not.toBeInTheDocument();

		await page.getByTestId('create-violation.student.stu_b1').click();
		await page.getByTestId('create-violation.preset.sleep-in-class').click();
		await page.getByTestId('create-violation.submit').click();

		await expect.element(page.getByTestId('create-violation.dialog')).not.toBeInTheDocument();
		expect(mockMutation).toHaveBeenCalledWith(expect.anything(), {
			classId: 'class_b',
			semesterId: 'sem_1',
			studentIds: ['stu_b1'],
			reasons: [{ en: 'Sleep in class', zh: '上課睡覺' }],
			incidentDate: '2026-12-23',
			period: 2
		});
	});

	it('renders White Slips tab from ?tab=white, packs 4 slips into 2 B5 sheets (3 + 1), shares signature, and supports edit/delete/requeue/print-anyway', async () => {
		const fakeSig =
			'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
		window.localStorage.setItem(signatureStorageKey('user_t1'), fakeSig);
		mockUrl.value = new URL('http://localhost/esl/slips?tab=white');

		const printSpy = vi.spyOn(window, 'print').mockImplementation(() => {});

		mockUseQuery.mockImplementation(
			createConvexQueryRouter({
				'esl/classroom:getViolationSlipsWorkspace': queryResult(makeWorkspace()),
				'esl/whiteSlips:getWhiteSlipsWorkspace': queryResult(
					makeWhiteWorkspace({
						queuedSlips: [
							makeWhiteSlip(1, { assignedDate: '' }),
							makeWhiteSlip(2),
							makeWhiteSlip(3),
							makeWhiteSlip(4, {
								classId: 'class_b',
								className: 'G8 Basic 1 CLIL',
								classType: 'CLIL',
								englishName: '',
								homeroom: null
							})
						]
					})
				)
			})
		);

		render(SlipsPage);

		await expect
			.element(page.getByTestId('white-slips.sheet-summary'))
			.toHaveTextContent('2 JIS B5 sheets (3/sheet) · 2 open slots on last sheet');

		const sheet0Cards = page
			.getByTestId('white-slips.sheet.0')
			.element()
			.querySelectorAll('article.white-slip-slot');
		const sheet1Cards = page
			.getByTestId('white-slips.sheet.1')
			.element()
			.querySelectorAll('article.white-slip-slot');
		expect(sheet0Cards.length).toBe(3);
		expect(sheet1Cards.length).toBe(1);
		expect(document.querySelectorAll('[data-testid="white-slip.signature-img"]').length).toBe(4);
		// Missing englishName/homeroom renders without stray slashes
		expect(page.getByTestId('white-slip-card.wslip_4').element().textContent).not.toContain(' / (');
		// English and Chinese body sentences render on two separate lines
		const bodyLines = Array.from(
			page.getByTestId('white-slip-card.wslip_1').element().querySelectorAll('.assignment-line')
		).map((el) => el.textContent?.replace(/\s+/g, ' ').trim());
		expect(bodyLines).toEqual([
			"The assignment Recording hasn't been submitted and will affect the ESL scores.",
			'貴子弟ESL課程的 錄影/錄音 未繳交，將影響ESL平時成績，請家長知悉。'
		]);

		// Caution dialog opens on missing assigned date / englishName / homeroom, then prints on Print Anyway
		await page.getByTestId('white-slips.print-btn').click();
		await expect.element(page.getByTestId('white-slips.print-warning-dialog')).toBeInTheDocument();
		await page.getByTestId('white-slips.print-anyway-btn').click();
		expect(printSpy).toHaveBeenCalledTimes(1);

		// Edit slip
		await page.getByTestId('white-slips.edit.wslip_1').click();
		await expect.element(page.getByTestId('edit-white-slip.dialog')).toBeInTheDocument();
		await page.getByTestId('edit-white-slip.status').selectOptions('1');
		await page.getByTestId('edit-white-slip.save').click();
		expect(mockMutation).toHaveBeenCalledWith(expect.anything(), {
			slipId: 'wslip_1',
			assignmentCode: 'recording',
			statusCode: '1',
			assignedDate: '',
			dueDate: '12/29',
			lateDate: '1/5'
		});

		// Delete slip
		await page.getByTestId('white-slips.delete.wslip_2').click();
		expect(mockMutation).toHaveBeenCalledWith(expect.anything(), { slipId: 'wslip_2' });

		// Mark printed & re-queue
		await page.getByTestId('white-slips.mark-printed-btn').click();
		expect(mockMutation).toHaveBeenCalledWith(expect.anything(), {
			slipIds: ['wslip_1', 'wslip_2', 'wslip_3', 'wslip_4'],
			action: 'mark_printed'
		});

		await page.getByTestId('white-slips.recent-toggle').click();
		await page.getByTestId('white-slips.requeue.wslip_9').click();
		expect(mockMutation).toHaveBeenCalledWith(expect.anything(), {
			slipIds: ['wslip_9'],
			action: 'queue'
		});

		printSpy.mockRestore();
	});

	it('defaults Comm classes to Recording, switches CLIL to Workbook, and prefills from Gradebook scores', async () => {
		mockUrl.value = new URL('http://localhost/esl/slips?tab=white');
		mockUseQuery.mockImplementation(
			createConvexQueryRouter({
				'esl/classroom:getViolationSlipsWorkspace': queryResult(makeWorkspace()),
				'esl/whiteSlips:getWhiteSlipsWorkspace': queryResult(
					makeWhiteWorkspace({ queuedSlips: [] })
				)
			})
		);

		render(SlipsPage);

		await page.getByTestId('white-slips.new-btn').click();
		await expect.element(page.getByTestId('create-white-slips.dialog')).toBeInTheDocument();

		// Pre-fill defaults to Recording for Comm (stu_1 has 40 -> status '1')
		await page.getByTestId('create-white-slips.prefill-column').selectOptions('passport');
		await page.getByTestId('create-white-slips.prefill-btn').click();
		await expect
			.element(page.getByTestId('create-white-slips.prefill-status'))
			.toHaveTextContent('Selected 2 from Exam 1 · Passport (1 not submitted, 1 incomplete).');

		// Switch to CLIL class and verify Workbook option is active
		await page.getByTestId('create-white-slips.class-select').selectOptions('class_b');
		await expect
			.element(page.getByTestId('create-white-slips.assignment.workbook'))
			.toBeInTheDocument();
		await page.getByTestId('create-white-slips.class-select').selectOptions('class_a');

		// Re-prefill passport and submit
		await page.getByTestId('create-white-slips.prefill-column').selectOptions('passport');
		await page.getByTestId('create-white-slips.prefill-btn').click();
		await page.getByTestId('create-white-slips.submit').click();

		await expect.element(page.getByTestId('create-white-slips.dialog')).not.toBeInTheDocument();
		expect(mockMutation).toHaveBeenCalledWith(
			expect.anything(),
			expect.objectContaining({
				classId: 'class_a',
				semesterId: 'sem_1',
				assignmentCode: 'passport',
				entries: [
					{ studentId: 'stu_1', statusCode: '0' },
					{ studentId: 'stu_2', statusCode: '1' }
				]
			})
		);
	});

	it('updates URL tab param when switching between Violation Slips and White Slips tabs', async () => {
		mockUseQuery.mockImplementation(
			createConvexQueryRouter({
				'esl/classroom:getViolationSlipsWorkspace': queryResult(makeWorkspace()),
				'esl/whiteSlips:getWhiteSlipsWorkspace': queryResult(makeWhiteWorkspace())
			})
		);

		render(SlipsPage);
		await expect.element(page.getByTestId('violation-slips.layout')).toBeInTheDocument();
		await page.getByTestId('slips.tab.white').click();
		expect(mockGoto).toHaveBeenCalledWith('/esl/slips?tab=white', {
			replaceState: true,
			noScroll: true,
			keepFocus: true
		});
	});

	it('uses tri-state master checkboxes in CreateWhiteSlipsDialog and Print Queue, and supports Bulk Edit & Bulk Delete', async () => {
		mockUrl.value = new URL('http://localhost/esl/slips?tab=white');
		mockMutation.mockResolvedValue({ updatedCount: 2, deletedCount: 2, createdCount: 0 });
		mockUseQuery.mockImplementation(
			createConvexQueryRouter({
				'esl/classroom:getViolationSlipsWorkspace': queryResult(makeWorkspace()),
				'esl/whiteSlips:getWhiteSlipsWorkspace': queryResult(
					makeWhiteWorkspace({
						queuedSlips: [
							makeWhiteSlip(1, {
								assignedDate: '12/20',
								dueDate: '12/29',
								lateDate: '1/5',
								statusCode: '0'
							}),
							makeWhiteSlip(2, {
								assignedDate: '12/22',
								dueDate: '12/29',
								lateDate: '1/5',
								statusCode: '1'
							})
						]
					})
				)
			})
		);

		render(SlipsPage);

		await expect.element(page.getByTestId('white-slips.layout')).toBeInTheDocument();

		// Print Queue master checkbox replaces Select all / Clear buttons
		const queueMaster = page
			.getByTestId('white-slips.master-checkbox')
			.element() as HTMLInputElement;
		expect(queueMaster.checked).toBe(true);
		expect(queueMaster.indeterminate).toBe(false);
		expect(page.getByTestId('white-slips.queue').element().textContent).not.toContain('Select all');

		// Open Bulk Edit on single-class selection -> shows quick-picks and keeps mixed/status fields untouched
		await page.getByTestId('white-slips.bulk-edit-btn').click();
		await expect.element(page.getByTestId('bulk-edit-white-slips.dialog')).toBeInTheDocument();
		await expect.element(page.getByTestId('bulk-edit-white-slips.quick-picks')).toBeInTheDocument();
		expect(
			(page.getByTestId('bulk-edit-white-slips.assigned-date').element() as HTMLInputElement)
				.placeholder
		).toBe('Mixed (keep)');
		expect(
			(page.getByTestId('bulk-edit-white-slips.due-date').element() as HTMLInputElement).value
		).toBe('12/29');
		await page.getByTestId('bulk-edit-white-slips.due-date').fill('12/31');
		await page.getByTestId('bulk-edit-white-slips.save').click();
		expect(mockMutation).toHaveBeenCalledWith(expect.anything(), {
			slipIds: ['wslip_1', 'wslip_2'],
			dueDate: '12/31'
		});

		// Bulk Delete shows confirmation modal before calling bulkDeleteWhiteSlips
		await page.getByTestId('white-slips.bulk-delete-btn').click();
		await expect.element(page.getByTestId('white-slips.bulk-delete-dialog')).toBeInTheDocument();
		await page.getByTestId('white-slips.bulk-delete-confirm').click();
		expect(mockMutation).toHaveBeenCalledWith(expect.anything(), {
			slipIds: ['wslip_1', 'wslip_2']
		});

		// CreateWhiteSlipsDialog uses tri-state master checkbox instead of Select all / Clear
		await page.getByTestId('white-slips.new-btn').click();
		const dialogMaster = page
			.getByTestId('create-white-slips.master-checkbox')
			.element() as HTMLInputElement;
		expect(dialogMaster.checked).toBe(false);
		expect(dialogMaster.indeterminate).toBe(false);
		expect(page.getByTestId('create-white-slips.dialog').element().textContent).not.toContain(
			'Select all'
		);

		await page.getByTestId('create-white-slips.student.stu_1').click();
		expect(dialogMaster.indeterminate).toBe(true);
		await page.getByTestId('create-white-slips.master-checkbox').click();
		expect(dialogMaster.checked).toBe(true);
		expect(dialogMaster.indeterminate).toBe(false);
		await page.getByTestId('create-white-slips.master-checkbox').click();
		expect(dialogMaster.checked).toBe(false);
		expect(dialogMaster.indeterminate).toBe(false);
	});
});
