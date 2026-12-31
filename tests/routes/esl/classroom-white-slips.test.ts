import { page } from 'vite-plus/test/browser';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { render } from 'vitest-browser-svelte';
import { createConvexQueryRouter, queryResult } from '$src/../tests/mocks/convex';
import type { Id } from '$convex/_generated/dataModel';
import type { SeatingStudent } from '$lib/components/esl/seating/types';

const mockUseQuery = vi.fn();
const mockMutation = vi.fn();

vi.mock('convex-svelte', () => ({
	useQuery: (...args: unknown[]) => mockUseQuery(...args),
	useConvexClient: vi.fn(() => ({
		mutation: (...args: unknown[]) => mockMutation(...args),
		query: vi.fn().mockResolvedValue({})
	}))
}));

import PrivateGradesTab from '$lib/components/esl/classroom/PrivateGradesTab.svelte';
import PrivateWorkspaceShell from '$lib/components/esl/classroom/PrivateWorkspaceShell.svelte';

const STUDENTS: SeatingStudent[] = [
	{
		_id: 'stu_1' as Id<'esl_students'>,
		englishName: 'Daniel',
		chineseName: '王小明',
		schoolStudentId: '1150001',
		chineseClass: '01',
		status: 'active'
	},
	{
		_id: 'stu_2' as Id<'esl_students'>,
		englishName: 'Grace',
		chineseName: '林小華',
		schoolStudentId: '1150002',
		chineseClass: '02',
		status: 'active'
	},
	{
		_id: 'stu_3' as Id<'esl_students'>,
		englishName: 'Amy',
		chineseName: '張小美',
		schoolStudentId: '1150003',
		chineseClass: '03',
		status: 'active'
	}
];

const LABEL_MAP = new Map<Id<'esl_students'>, string>([
	['stu_1' as Id<'esl_students'>, 'Daniel'],
	['stu_2' as Id<'esl_students'>, 'Grace'],
	['stu_3' as Id<'esl_students'>, 'Amy']
]);

const SEMESTER = {
	_id: 'sem_1' as Id<'esl_semesters'>,
	year: '2026-2027',
	term: 'S1' as const,
	startDate: '2026-09-01',
	derivedEnd: '2026-12-31'
};

describe('Classroom White Slips integration', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockMutation.mockResolvedValue({ createdCount: 2, slipIds: ['ws_1', 'ws_2'] });
	});

	it('opens locked CreateWhiteSlipsDialog from PrivateGradesTab and prefills from live Passport scores', async () => {
		mockUseQuery.mockImplementation(
			createConvexQueryRouter({
				'esl/grades:getBlockGrades': queryResult({
					gradeDocId: 'g_1',
					scheme: 'comm',
					examAnchor: 'Exam 1',
					rows: [
						{
							studentId: 'stu_1',
							schoolStudentId: '1150001',
							scores: { passport: 0, recording: 80 }
						},
						{
							studentId: 'stu_2',
							schoolStudentId: '1150002',
							scores: { passport: 50, recording: 90 }
						},
						{ studentId: 'stu_3', schoolStudentId: '1150003', scores: { passport: 100 } }
					],
					blockBehaviorByStudent: {},
					historicalStudents: [],
					updatedAt: 100
				}),
				'esl/classroom:getSettings': queryResult(null)
			})
		);

		render(PrivateGradesTab, {
			classId: 'cls_comm' as Id<'esl_classes'>,
			className: 'G7 Elementary 1 Comm',
			classType: 'Comm',
			cohortGrade: 7,
			todayDate: '2026-12-29',
			semesters: [SEMESTER],
			selectedSemester: SEMESTER,
			semesterEvents: [],
			meetings: [{ day: 'Tuesday', period: 4 }],
			scheduledSlots: [{ date: '2026-12-22', period: 4, weekday: 'Tuesday' }],
			onSelectSemester: vi.fn(),
			sortMode: 'name',
			searchQuery: '',
			searchActive: false,
			orderedStudents: STUDENTS,
			filteredStudents: STUDENTS,
			labelByStudentId: LABEL_MAP,
			canEdit: true
		});

		await page.getByTestId('grades.white-slips-btn').click();
		await expect.element(page.getByTestId('create-white-slips.dialog')).toBeInTheDocument();

		// Pre-fill from Passport
		await page.getByTestId('create-white-slips.prefill-column').selectOptions('passport');
		await page.getByTestId('create-white-slips.prefill-btn').click();
		await expect
			.element(page.getByTestId('create-white-slips.prefill-status'))
			.toHaveTextContent('Selected 2 from semester · Passport (1 not submitted, 1 incomplete).');

		await page.getByTestId('create-white-slips.submit').click();
		expect(mockMutation).toHaveBeenCalledWith(
			expect.anything(),
			expect.objectContaining({
				classId: 'cls_comm',
				semesterId: 'sem_1',
				assignmentCode: 'passport',
				entries: [
					{ studentId: 'stu_1', statusCode: '0' },
					{ studentId: 'stu_2', statusCode: '1' }
				]
			})
		);
		await expect
			.element(page.getByTestId('grades.white-slips-link'))
			.toHaveAttribute('href', '/esl/slips?tab=white');
	});

	it('renders the 4th White Slips tab in PrivateWorkspaceShell with search, edit, delete, re-queue, and Print Slips link', async () => {
		mockUseQuery.mockImplementation(
			createConvexQueryRouter({
				'esl/whiteSlips:listClassWhiteSlips': queryResult({
					slips: [
						{
							slipId: 'ws_1',
							classId: 'cls_comm',
							className: 'G7 Elementary 1 Comm',
							classType: 'Comm',
							semesterId: 'sem_1',
							studentId: 'stu_1',
							chineseName: '王小明',
							englishName: 'Daniel',
							schoolStudentId: '1150001',
							homeroom: 'J101',
							teacherName: 'Ms. Lin',
							assignmentCode: 'recording',
							assignmentEn: 'Recording',
							assignmentZh: '錄影/錄音',
							statusCode: '0',
							assignedDate: '12/22',
							dueDate: '12/29',
							lateDate: '1/5',
							printStatus: 'queued',
							createdAt: 1000,
							updatedAt: 1000
						},
						{
							slipId: 'ws_2',
							classId: 'cls_comm',
							className: 'G7 Elementary 1 Comm',
							classType: 'Comm',
							semesterId: 'sem_1',
							studentId: 'stu_2',
							chineseName: '林小華',
							englishName: 'Grace',
							schoolStudentId: '1150002',
							homeroom: 'J102',
							teacherName: 'Ms. Lin',
							assignmentCode: 'passport',
							assignmentEn: 'Passport',
							assignmentZh: '英文護照',
							statusCode: '1',
							assignedDate: '',
							dueDate: '12/28',
							lateDate: '1/4',
							printStatus: 'printed',
							printedAt: 2000,
							createdAt: 900,
							updatedAt: 2000
						}
					],
					gradeBlocks: []
				})
			})
		);

		render(PrivateWorkspaceShell, {
			classId: 'cls_comm' as Id<'esl_classes'>,
			className: 'G7 Elementary 1 Comm',
			classType: 'Comm',
			cohortGrade: 7,
			meetings: [{ day: 'Tuesday', period: 4 }],
			scheduledSlots: [],
			semesterEvents: [],
			teacherName: 'Ms. Lin',
			semesterId: 'sem_1' as Id<'esl_semesters'>,
			todayDate: '2026-12-29',
			students: STUDENTS,
			labelByStudentId: LABEL_MAP,
			canEdit: true,
			isAssignedTeacher: true
		});

		await page.getByTestId('private-workspace.tab-white_slips').click();
		await expect.element(page.getByTestId('private-white-slips.root')).toBeInTheDocument();
		await expect
			.element(page.getByTestId('private-white-slips.print-slips-link'))
			.toHaveAttribute('href', '/esl/slips?tab=white');
		await expect.element(page.getByTestId('private-white-slips.row.ws_1')).toBeInTheDocument();
		await expect.element(page.getByTestId('private-white-slips.row.ws_2')).toBeInTheDocument();

		// Search filters rows
		await page.getByTestId('private-workspace.search').fill('Grace');
		await expect.element(page.getByTestId('private-white-slips.row.ws_1')).not.toBeInTheDocument();
		await expect.element(page.getByTestId('private-white-slips.row.ws_2')).toBeInTheDocument();

		// Re-queue printed slip
		await page.getByTestId('private-white-slips.requeue.ws_2').click();
		expect(mockMutation).toHaveBeenCalledWith(expect.anything(), {
			slipIds: ['ws_2'],
			action: 'queue'
		});

		// Delete slip
		await page.getByTestId('private-white-slips.delete.ws_2').click();
		expect(mockMutation).toHaveBeenCalledWith(expect.anything(), { slipId: 'ws_2' });
	});

	it('starts unchecked in Private White Slips tab and supports Select Queued, master checkbox, Bulk Edit, and Bulk Delete', async () => {
		mockMutation.mockResolvedValue({ updatedCount: 1, deletedCount: 2 });
		mockUseQuery.mockImplementation(
			createConvexQueryRouter({
				'esl/whiteSlips:listClassWhiteSlips': queryResult({
					slips: [
						{
							slipId: 'ws_1',
							classId: 'cls_comm',
							className: 'G7 Elementary 1 Comm',
							classType: 'Comm',
							semesterId: 'sem_1',
							studentId: 'stu_1',
							chineseName: '王小明',
							englishName: 'Daniel',
							schoolStudentId: '1150001',
							homeroom: 'J101',
							teacherName: 'Ms. Lin',
							assignmentCode: 'recording',
							assignmentEn: 'Recording',
							assignmentZh: '錄影/錄音',
							statusCode: '0',
							assignedDate: '12/22',
							dueDate: '12/29',
							lateDate: '1/5',
							printStatus: 'queued',
							createdAt: 1000,
							updatedAt: 1000
						},
						{
							slipId: 'ws_2',
							classId: 'cls_comm',
							className: 'G7 Elementary 1 Comm',
							classType: 'Comm',
							semesterId: 'sem_1',
							studentId: 'stu_2',
							chineseName: '林小華',
							englishName: 'Grace',
							schoolStudentId: '1150002',
							homeroom: 'J102',
							teacherName: 'Ms. Lin',
							assignmentCode: 'passport',
							assignmentEn: 'Passport',
							assignmentZh: '英文護照',
							statusCode: '1',
							assignedDate: '12/22',
							dueDate: '12/29',
							lateDate: '1/5',
							printStatus: 'printed',
							printedAt: 2000,
							createdAt: 900,
							updatedAt: 2000
						}
					],
					gradeBlocks: []
				})
			})
		);

		render(PrivateWorkspaceShell, {
			classId: 'cls_comm' as Id<'esl_classes'>,
			className: 'G7 Elementary 1 Comm',
			classType: 'Comm',
			cohortGrade: 7,
			meetings: [{ day: 'Tuesday', period: 4 }],
			scheduledSlots: [],
			semesterEvents: [],
			teacherName: 'Ms. Lin',
			semesterId: 'sem_1' as Id<'esl_semesters'>,
			todayDate: '2026-12-29',
			students: STUDENTS,
			labelByStudentId: LABEL_MAP,
			canEdit: true,
			isAssignedTeacher: true
		});

		await page.getByTestId('private-workspace.tab-white_slips').click();
		const row1Check = page
			.getByTestId('private-white-slips.select.ws_1')
			.element() as HTMLInputElement;
		const row2Check = page
			.getByTestId('private-white-slips.select.ws_2')
			.element() as HTMLInputElement;
		expect(row1Check.checked).toBe(false);
		expect(row2Check.checked).toBe(false);

		// Select Queued selects only the queued slip (ws_1)
		await page.getByTestId('private-white-slips.select-queued-btn').click();
		expect(row1Check.checked).toBe(true);
		expect(row2Check.checked).toBe(false);

		// Bulk Edit updates dueDate for queued slip only
		await page.getByTestId('private-white-slips.bulk-edit-btn').click();
		await page.getByTestId('bulk-edit-white-slips.due-date').fill('12/31');
		await page.getByTestId('bulk-edit-white-slips.save').click();
		expect(mockMutation).toHaveBeenCalledWith(expect.anything(), {
			slipIds: ['ws_1'],
			dueDate: '12/31'
		});

		// Master checkbox toggles all visible rows (including printed), then Bulk Delete confirms
		const master = page
			.getByTestId('private-white-slips.master-checkbox')
			.element() as HTMLInputElement;
		expect(master.indeterminate).toBe(true);
		await page.getByTestId('private-white-slips.master-checkbox').click();
		expect(master.checked).toBe(true);

		await page.getByTestId('private-white-slips.bulk-delete-btn').click();
		await expect
			.element(page.getByTestId('private-white-slips.bulk-delete-dialog'))
			.toBeInTheDocument();
		await page.getByTestId('private-white-slips.bulk-delete-confirm').click();
		expect(mockMutation).toHaveBeenCalledWith(expect.anything(), {
			slipIds: ['ws_1', 'ws_2']
		});
	});
});
