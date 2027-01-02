import { page } from 'vite-plus/test/browser';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { render } from 'vitest-browser-svelte';
import { createConvexQueryRouter, queryResult } from '$src/../tests/mocks/convex';

const mockUseQuery = vi.fn();
const mockMutation = vi.fn();
const mockAction = vi.fn();
const mockPhotoUrl = vi.fn<(fileId: string | undefined) => string | null>();

vi.mock('$lib/components/esl/seating/types', async (importOriginal) => {
	const actual = await importOriginal<typeof import('$lib/components/esl/seating/types')>();
	return {
		...actual,
		studentPhotoUrl: (fileId: string | undefined) =>
			mockPhotoUrl.getMockImplementation() ? mockPhotoUrl(fileId) : actual.studentPhotoUrl(fileId)
	};
});

vi.mock('convex-svelte', () => ({
	useQuery: (...args: unknown[]) => mockUseQuery(...args),
	useConvexClient: vi.fn(() => ({
		mutation: (...args: unknown[]) => mockMutation(...args),
		action: (...args: unknown[]) => mockAction(...args),
		query: vi.fn().mockResolvedValue({})
	}))
}));

vi.mock('$app/state', () => ({
	page: {
		params: { classId: 'class_g8_comm' },
		url: new URL('http://localhost/esl/classroom/class_g8_comm')
	}
}));

vi.mock('$lib/esl/classroom-characters/scene3d-engine', () => ({
	ClassroomSceneEngine: class {
		setGridSize() {}
		setPaused() {}
		syncState() {}
		triggerEffect() {}
		dispose() {}
	}
}));

vi.mock('$lib/esl/classroom-characters/picker-preview-engine', () => ({
	CharacterPickerPreviewEngine: class {
		setCharacter() {}
		triggerCelebrate() {}
		triggerWrong() {}
		dispose() {}
	}
}));

import ClassroomHubPage from '$src/routes/esl/classroom/+page.svelte';
import ClassroomDetailPage from '$src/routes/esl/classroom/[classId]/+page.svelte';

function makeWorkspaceFixture() {
	return {
		class: {
			_id: 'class_g8_comm',
			name: 'G8 Elementary Comm',
			type: 'Comm' as const,
			room: 'E201',
			status: 'active' as const,
			teacherId: 'user_teacher_1',
			teacherName: 'Teacher Alex'
		},
		cohort: {
			_id: 'cohort_1',
			year: '2026-2027',
			grade: 8,
			label: 'G8 Elementary 1',
			status: 'active' as const
		},
		canEdit: true,
		students: [
			{
				_id: 'stu_1',
				englishName: 'Jason Lin',
				chineseName: '林傑森',
				schoolStudentId: '100001',
				chineseClass: '01',
				status: 'active' as const
			},
			{
				_id: 'stu_2',
				englishName: 'Jason Wang',
				chineseName: '王傑森',
				schoolStudentId: '100002',
				chineseClass: '02',
				status: 'active' as const
			},
			{
				_id: 'stu_3',
				englishName: 'Alice Chen',
				chineseName: '陳愛麗',
				schoolStudentId: '100003',
				chineseClass: '01',
				status: 'active' as const
			},
			{
				_id: 'stu_4',
				englishName: 'Bob Wu',
				chineseName: '吳鮑伯',
				schoolStudentId: '100004',
				chineseClass: '03',
				status: 'active' as const
			},
			{
				_id: 'stu_disabled',
				englishName: 'Former Kid',
				chineseName: '轉學生',
				schoolStudentId: '100099',
				chineseClass: '01',
				status: 'disabled' as const
			}
		],
		charts: [
			{
				_id: 'chart_1',
				classId: 'class_g8_comm',
				name: 'Regular',
				isActive: true,
				layout: { kind: 'grid' as const, cols: 6, rows: 5, blackboardSide: 'front' as const },
				seats: [
					{ seatId: 'r0c0', studentId: 'stu_1', x: 0, y: 0 },
					{ seatId: 'r0c1', studentId: 'stu_2', x: 1, y: 0 },
					{ seatId: 'r0c2', studentId: 'stu_disabled', x: 2, y: 0 }
				],
				createdAt: 1000,
				updatedAt: 2000
			}
		],
		rules: {
			avoidGroups: [{ id: 'rule_1', studentIds: ['stu_1', 'stu_2'] }],
			nameSuffixes: [],
			noisyStudentIds: ['stu_1']
		},
		meetings: [
			{ day: 'Tuesday' as const, period: 8 },
			{ day: 'Thursday' as const, period: 4 }
		],
		semesters: [{ _id: 'sem_1', year: '2026-2027', term: 'S1' as const, startDate: '2026-09-01' }],
		selectedSemester: {
			_id: 'sem_1',
			year: '2026-2027',
			term: 'S1' as const,
			startDate: '2026-09-01',
			derivedEnd: '2026-10-15'
		},
		semesterEvents: [
			{ type: 'exam' as const, title: 'Exam 1', target: 'all' as const, date: '2026-09-17' },
			{ type: 'exam' as const, title: 'Exam 2', target: 'all' as const, date: '2026-10-15' }
		]
	};
}

describe('ESL Classroom Hub & Seating Chart UI', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockMutation.mockResolvedValue('chart_new');
	});

	it('renders Classroom Hub classes and switches between My Classes and All Classes', async () => {
		mockUseQuery.mockImplementation(
			createConvexQueryRouter({
				'esl/seating:listClassroomClasses': (args) => {
					const scope =
						args && typeof args === 'object' && 'scope' in args ? String(args.scope) : 'mine';
					return queryResult({
						viewerId: 'user_teacher_1',
						isEslAdmin: false,
						classes:
							scope === 'all'
								? [
										{
											_id: 'class_g8_comm',
											name: 'G8 Elementary Comm',
											type: 'Comm',
											room: 'E201',
											status: 'active',
											teacherId: 'user_teacher_1',
											teacherName: 'Teacher Alex',
											cohortId: 'cohort_1',
											cohortLabel: 'G8 Elementary 1',
											cohortGrade: 8,
											cohortYear: '2026-2027',
											activeStudentCount: 21,
											activeChartName: 'Regular',
											chartCount: 2,
											meetingsSummary: 'Tue/8 Thu/4',
											canEdit: true
										},
										{
											_id: 'class_g7_clil',
											name: 'G7 Basic CLIL',
											type: 'CLIL',
											room: 'E101',
											status: 'active',
											teacherId: 'user_other',
											teacherName: 'Teacher Sam',
											cohortId: 'cohort_2',
											cohortLabel: 'G7 Basic 1',
											cohortGrade: 7,
											cohortYear: '2026-2027',
											activeStudentCount: 18,
											activeChartName: null,
											chartCount: 0,
											meetingsSummary: 'Mon/2 Wed/2 Fri/2',
											canEdit: false
										}
									]
								: [
										{
											_id: 'class_g8_comm',
											name: 'G8 Elementary Comm',
											type: 'Comm',
											room: 'E201',
											status: 'active',
											teacherId: 'user_teacher_1',
											teacherName: 'Teacher Alex',
											cohortId: 'cohort_1',
											cohortLabel: 'G8 Elementary 1',
											cohortGrade: 8,
											cohortYear: '2026-2027',
											activeStudentCount: 21,
											activeChartName: 'Regular',
											chartCount: 2,
											meetingsSummary: 'Tue/8 Thu/4',
											canEdit: true
										}
									]
					});
				}
			})
		);

		await render(ClassroomHubPage);
		await expect.element(page.getByTestId('esl-classroom.title')).toHaveTextContent('Classes');
		await expect.element(page.getByTestId('esl-classroom.card.class_g8_comm')).toBeVisible();
		await expect
			.element(page.getByTestId('esl-classroom.card.class_g7_clil'))
			.not.toBeInTheDocument();

		await page.getByTestId('esl-classroom.scope-all').click();
		await expect.element(page.getByTestId('esl-classroom.card.class_g7_clil')).toBeVisible();
	});

	it('opens saved classes in clean Classroom Mode and enters Edit Seating Mode via the menu button', async () => {
		mockUseQuery.mockImplementation(
			createConvexQueryRouter({
				'esl/seating:getWorkspace': queryResult(makeWorkspaceFixture())
			})
		);

		await render(ClassroomDetailPage);

		// Saved plan opens in clean Classroom Mode: blackboard at bottom, no edit/conflict/duplicate/disabled clutter
		await expect
			.element(page.getByTestId('seat-grid.classroom'))
			.toHaveAttribute('data-blackboard', 'bottom');
		await expect.element(page.getByTestId('seating.mode-switcher')).toBeVisible();
		await expect.element(page.getByTestId('seating.conflict-banner')).not.toBeInTheDocument();
		await expect.element(page.getByTestId('seating.avoid-groups')).not.toBeInTheDocument();
		await expect.element(page.getByTestId('seating.duplicate-names')).not.toBeInTheDocument();
		await expect.element(page.getByTestId('seat-cell.0.2')).not.toHaveTextContent('Former');
		// Minimal inline strip shows unseated active students
		await expect.element(page.getByTestId('seating.classroom-unseated')).toBeVisible();

		// 1-click switch to Edit Seating Mode
		await page.getByTestId('seating.mode-edit').click();

		// Blackboard at bottom in Edit Seating Mode; noisy student (stu_1) is highlighted in Edit Mode only
		await expect
			.element(page.getByTestId('seat-grid.teacher'))
			.toHaveAttribute('data-blackboard', 'bottom');
		await expect.element(page.getByTestId('seat-cell.0.0')).toHaveAttribute('data-noisy', 'true');
		await expect.element(page.getByTestId('seat-cell.0.1')).toHaveAttribute('data-noisy', 'false');

		// Toggling noisy student from the sidebar chip immediately updates the seat card and saves
		await page.getByTestId('seating.noisy-chip.stu_2').click();
		await expect.element(page.getByTestId('seat-cell.0.1')).toHaveAttribute('data-noisy', 'true');
		expect(mockMutation).toHaveBeenCalledTimes(1);
		mockMutation.mockClear();

		// stu_1 & stu_2 are adjacent at (0,0) & (1,0) and in rule_1 -> conflict banner shows (first names only before suffix)
		await expect.element(page.getByTestId('seating.conflict-banner')).toBeVisible();
		await expect
			.element(page.getByTestId('seating.conflict-banner'))
			.toHaveTextContent('1 separation rule adjacent: Jason & Jason');

		// Chinese names are not displayed on seat cards or tray chips
		await expect.element(page.getByTestId('seat-cell.0.0')).not.toHaveTextContent('林傑森');
		await expect.element(page.getByTestId('seating.unseated.stu_3')).toHaveTextContent('Alice');
		await expect
			.element(page.getByTestId('seating.unseated.stu_3'))
			.not.toHaveTextContent('陳愛麗');

		// Duplicate first-name disambiguation table shows ID -> Chinese Class -> Chinese Name -> English Name -> Letter
		await expect.element(page.getByTestId('seating.duplicate-names')).toBeVisible();
		await expect
			.element(page.getByTestId('seating.duplicate-row.stu_1'))
			.toHaveTextContent('100001J201林傑森Jason Lin');
		await page.getByTestId('seating.suffix.stu_1').fill('L.');
		await page.getByTestId('seating.suffix.stu_2').fill('W.');
		await expect.element(page.getByTestId('seat-cell.0.0')).toHaveTextContent('Jason L.');
		await expect
			.element(page.getByTestId('seating.conflict-banner'))
			.toHaveTextContent('1 separation rule adjacent: Jason L. & Jason W.');

		// Tap stu_3 in tray then tap empty seat (3, 0) to place
		await page.getByTestId('seating.unseated.stu_3').click();
		await page.getByTestId('seat-cell.0.3').click();

		await expect.element(page.getByTestId('seating.unsaved-badge')).toBeVisible();
		await expect.element(page.getByTestId('seat-cell.0.3')).toHaveTextContent('Alice');

		// Undo removes Alice back to tray
		await page.getByTestId('seating.undo').click();
		await expect.element(page.getByTestId('seating.unseated.stu_3')).toBeVisible();

		// Select the saved plan in "Avoid repeats" and randomize: resolves separation conflict and avoids repeat seats
		await page.getByTestId('seating.avoid-overlap-trigger').click();
		await page.getByTestId('seating.avoid-overlap-plan.chart_1').click();
		await expect
			.element(page.getByTestId('seating.avoid-overlap-trigger'))
			.toHaveTextContent('Avoid repeats (1)');

		await page.getByTestId('seating.randomize').click();
		await expect.element(page.getByTestId('seating.conflict-banner')).not.toBeInTheDocument();
		await expect
			.element(page.getByTestId('seating.status'))
			.toHaveTextContent(
				'Randomized seats packed to the front · 0 repeat seats vs Regular. Save when satisfied.'
			);

		// Save calls updateChart and returns to clean Classroom Mode
		await page.getByTestId('seating.save').click();
		expect(mockMutation).toHaveBeenCalledTimes(1);
		await expect.element(page.getByTestId('seat-grid.classroom')).toBeVisible();
		await expect.element(page.getByTestId('seating.avoid-groups')).not.toBeInTheDocument();
	});

	it('lets teachers start a blank new plan when a saved plan already exists', async () => {
		mockUseQuery.mockImplementation(
			createConvexQueryRouter({
				'esl/seating:getWorkspace': queryResult(makeWorkspaceFixture())
			})
		);

		await render(ClassroomDetailPage);
		await page.getByTestId('seating.mode-edit').click();

		// Click "+ New plan" -> clears grid into a fresh unsaved draft with all active students unseated
		await page.getByTestId('seating.new-plan').click();
		await expect.element(page.getByTestId('seating.new-plan-badge')).toBeVisible();
		await expect.element(page.getByTestId('seating.unseated.stu_1')).toBeVisible();
		await expect.element(page.getByTestId('seating.unseated.stu_2')).toBeVisible();

		// Randomize + Save plan opens naming dialog and calls createChart
		await page.getByTestId('seating.randomize').click();
		await page.getByTestId('seating.save').click();
		await expect.element(page.getByTestId('seating.plan-name-input')).toBeVisible();
		await page.getByTestId('seating.plan-name-input').fill('Block 2 New');
		await page.getByTestId('seating.plan-name-submit').click();

		expect(mockMutation).toHaveBeenCalledTimes(1);
		await expect.element(page.getByTestId('seat-grid.classroom')).toBeVisible();
	});

	it('opens classes with no saved seating plan directly in Edit Seating Mode', async () => {
		const emptyFixture = { ...makeWorkspaceFixture(), charts: [] };
		mockUseQuery.mockImplementation(
			createConvexQueryRouter({
				'esl/seating:getWorkspace': queryResult(emptyFixture)
			})
		);

		await render(ClassroomDetailPage);
		await expect.element(page.getByTestId('seat-grid.teacher')).toBeVisible();
		await expect.element(page.getByTestId('seating.no-saved-plans')).toBeVisible();
	});

	it('opens 180-degree Student Projection View from the Classroom menu and hides conflicts, Chinese names, and disabled students', async () => {
		mockUseQuery.mockImplementation(
			createConvexQueryRouter({
				'esl/seating:getWorkspace': queryResult(makeWorkspaceFixture())
			})
		);

		await render(ClassroomDetailPage);

		await page.getByTestId('seating.mode-student').click();

		await expect.element(page.getByTestId('seating.student-projection')).toBeVisible();
		await expect
			.element(page.getByTestId('seat-grid.student'))
			.toHaveAttribute('data-blackboard', 'top');

		// First name only, no Chinese name, and conflict banner & disabled student are hidden
		await expect.element(page.getByTestId('seat-cell.0.0')).toHaveTextContent('Jason');
		await expect.element(page.getByTestId('seat-cell.0.0')).not.toHaveTextContent('林傑森');
		await expect.element(page.getByTestId('seating.conflict-banner')).not.toBeInTheDocument();
		await expect.element(page.getByTestId('seat-cell.0.2')).not.toHaveTextContent('Former');

		// Switch back to Classroom Mode directly from the top-right mode switcher
		await page.getByTestId('seating.mode-classroom').click();
		await expect.element(page.getByTestId('seat-grid.classroom')).toBeVisible();
	});

	it('opens A4 Paper View from the Classroom menu with auto title, diagonal square date headers, and duplicate disambiguation', async () => {
		mockUseQuery.mockImplementation(
			createConvexQueryRouter({
				'esl/seating:getWorkspace': queryResult(makeWorkspaceFixture())
			})
		);

		await render(ClassroomDetailPage);
		await page.getByTestId('seating.mode-paper').click();

		await expect.element(page.getByTestId('seating.paper-sheet')).toBeVisible();
		await expect
			.element(page.getByTestId('seating.paper-sheet-title'))
			.toHaveTextContent('G8 Elementary Comm (E201) SS:4 Tue/8 Thu/4');

		// Duplicate first name prompt appears for the two Jasons
		await expect.element(page.getByTestId('seating.duplicate-names')).toBeVisible();
		await page.getByTestId('seating.suffix.stu_1').fill('L.');
		await page.getByTestId('seating.suffix.stu_2').fill('W.');

		// Both table and print seat grid reflect first-name + suffix (and non-duplicate is first name only)
		await expect
			.element(page.getByTestId('seating.paper-student.stu_1'))
			.toHaveTextContent('Jason L.');
		await expect
			.element(page.getByTestId('seating.paper-student.stu_2'))
			.toHaveTextContent('Jason W.');
		await expect
			.element(page.getByTestId('seating.paper-student.stu_3'))
			.toHaveTextContent('Alice');
		await expect.element(page.getByTestId('print-seat.0.0')).toHaveTextContent('Jason L.');

		// Notes whitespace and date grid exist by default
		await expect.element(page.getByTestId('seating.paper-notes')).toBeVisible();
		await expect.element(page.getByTestId('seating.paper-table')).toBeVisible();

		// Independent toggles hide Notes and Date Grid so the seat chart fills the A4 page
		await page.getByTestId('seating.paper-show-notes').click();
		await expect.element(page.getByTestId('seating.paper-notes')).not.toBeInTheDocument();
		await expect.element(page.getByTestId('seating.paper-table')).toBeVisible();

		await page.getByTestId('seating.paper-show-date-grid').click();
		await expect.element(page.getByTestId('seating.paper-table')).not.toBeInTheDocument();
		await expect.element(page.getByTestId('seating.paper-block')).not.toBeInTheDocument();
		await expect.element(page.getByTestId('seating.paper-extra-cols')).not.toBeInTheDocument();

		// Re-enable both toggles
		await page.getByTestId('seating.paper-show-notes').click();
		await page.getByTestId('seating.paper-show-date-grid').click();
		await expect.element(page.getByTestId('seating.paper-notes')).toBeVisible();
		await expect.element(page.getByTestId('seating.paper-table')).toBeVisible();

		// Saving duplicate labels invokes saveNameSuffixes and collapses the prompt once all duplicates are labeled
		await page.getByTestId('seating.save-suffixes').click();
		expect(mockMutation).toHaveBeenCalledTimes(1);
		await expect.element(page.getByTestId('seating.duplicate-names-collapsed')).toBeVisible();

		// Teacher can expand the list again anytime
		await page.getByTestId('seating.duplicate-names-toggle').click();
		await expect.element(page.getByTestId('seating.duplicate-names')).toBeVisible();
	});

	it('renders Drive student photos only on Edit seat cards and runs Sync photos action', async () => {
		const tinySvg =
			'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>';
		mockPhotoUrl.mockImplementation((fileId) => (fileId ? tinySvg : null));

		const fixture = makeWorkspaceFixture();
		fixture.students = fixture.students.map((student) =>
			student._id === 'stu_1' ? { ...student, photoDriveFileId: 'drivePhotoFile12345' } : student
		);
		mockAction.mockResolvedValue({
			totalDriveImages: 24,
			matchedCount: 22,
			updatedCount: 5,
			clearedCount: 0,
			unmatchedCount: 2,
			unmatchedSample: ['999991.jpg', '999992.jpg']
		});
		mockUseQuery.mockImplementation(
			createConvexQueryRouter({
				'esl/seating:getWorkspace': queryResult(fixture)
			})
		);

		await render(ClassroomDetailPage);

		// Classroom mode stays text-only (no photo element)
		await expect.element(page.getByTestId('seat-grid.classroom')).toBeVisible();
		await expect.element(page.getByTestId('seat-photo.stu_1')).not.toBeInTheDocument();

		// Student view stays text-only
		await page.getByTestId('seating.mode-student').click();
		await expect.element(page.getByTestId('seat-grid.student')).toBeVisible();
		await expect.element(page.getByTestId('seat-photo.stu_1')).not.toBeInTheDocument();

		// Paper view stays text-only
		await page.getByTestId('seating.mode-paper').click();
		await expect.element(page.getByTestId('seating.paper-sheet')).toBeVisible();
		await expect.element(page.getByTestId('seat-photo.stu_1')).not.toBeInTheDocument();

		// Edit mode renders the student photo on the seat card and calls syncFromDrive on Sync photos
		await page.getByTestId('seating.mode-edit').click();
		await expect.element(page.getByTestId('seat-grid.teacher')).toBeVisible();
		await expect.element(page.getByTestId('seat-photo.stu_1')).toBeVisible();
		expect(mockPhotoUrl).toHaveBeenCalledWith('drivePhotoFile12345');

		await page.getByTestId('seating.sync-photos').click();
		expect(mockAction).toHaveBeenCalledTimes(1);
		await expect
			.element(page.getByTestId('seating.status'))
			.toHaveTextContent('Synced 22 student photos from Drive (5 updated, 2 unmatched).');
		mockPhotoUrl.mockReset();
	});
});
