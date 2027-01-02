import '$src/app.css';
import { getFunctionName, type FunctionReference } from 'convex/server';
import { page } from 'vite-plus/test/browser';
import {
	afterAll,
	afterEach,
	beforeAll,
	beforeEach,
	describe,
	expect,
	it,
	vi
} from 'vite-plus/test';
import { render } from 'vitest-browser-svelte';
import { createConvexQueryRouter, queryResult } from '$src/../tests/mocks/convex';
import type { Id } from '$convex/_generated/dataModel';
import {
	cloneDefaultClassroomBehaviors,
	cloneDefaultClassroomRewards,
	DEFAULT_SHORTCUT_CODES
} from '$convex/shared/esl_classroom';
import type { BrawlArenaConfig, BrawlArenaState } from '$convex/shared/games/types';
import type { SeatingStudent } from '$lib/components/esl/seating/types';

const mockUseQuery = vi.fn();
const mockMutation = vi.fn();

vi.mock('convex-svelte', () => ({
	useQuery: (...args: unknown[]) => mockUseQuery(...args),
	useConvexClient: vi.fn(() => ({
		mutation: (...args: unknown[]) => mockMutation(...args),
		action: vi.fn().mockResolvedValue({}),
		query: vi.fn().mockResolvedValue({})
	}))
}));

vi.mock('$app/state', () => ({
	page: {
		params: { classId: 'class_g8_clil' },
		url: new URL('http://localhost/esl/classroom/class_g8_clil')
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
import PrivateGradesTab from '$lib/components/esl/classroom/PrivateGradesTab.svelte';
import PrivateWorkspaceShell from '$lib/components/esl/classroom/PrivateWorkspaceShell.svelte';
import BrawlArenaPlay from '$lib/components/games/brawl/BrawlArenaPlay.svelte';

const STUDENTS: SeatingStudent[] = [
	{
		_id: 'stu_1' as Id<'esl_students'>,
		englishName: 'Jason Lin',
		chineseName: '林傑森',
		schoolStudentId: '100001',
		chineseClass: '01',
		status: 'active'
	},
	{
		_id: 'stu_2' as Id<'esl_students'>,
		englishName: 'Jason Wang',
		chineseName: '王傑森',
		schoolStudentId: '100002',
		chineseClass: '02',
		status: 'active'
	},
	{
		_id: 'stu_3' as Id<'esl_students'>,
		englishName: 'Alice Chen',
		chineseName: '陳愛麗',
		schoolStudentId: '100003',
		chineseClass: '01',
		status: 'active'
	},
	{
		_id: 'stu_4' as Id<'esl_students'>,
		englishName: 'Bob Wu',
		chineseName: '吳鮑伯',
		schoolStudentId: '100004',
		chineseClass: '03',
		status: 'active'
	},
	{
		_id: 'stu_disabled' as Id<'esl_students'>,
		englishName: 'Former Kid',
		chineseName: '轉學生',
		schoolStudentId: '100099',
		chineseClass: '01',
		status: 'disabled'
	}
];

const LABEL_MAP = new Map<Id<'esl_students'>, string>([
	['stu_1' as Id<'esl_students'>, 'Jason L.'],
	['stu_2' as Id<'esl_students'>, 'Jason W.'],
	['stu_3' as Id<'esl_students'>, 'Alice'],
	['stu_4' as Id<'esl_students'>, 'Bob']
]);

function makeWorkspace(type: 'CLIL' | 'Comm' | 'H10A' = 'CLIL') {
	return {
		class: {
			_id: 'class_g8_clil' as Id<'esl_classes'>,
			name: `G8 Elementary ${type}`,
			type,
			room: 'E201',
			status: 'active' as const,
			teacherId: 'user_teacher_1' as Id<'users'>,
			teacherName: 'Teacher Alex'
		},
		cohort: {
			_id: 'cohort_1' as Id<'esl_cohorts'>,
			year: '2026-2027',
			grade: type === 'H10A' ? 10 : 8,
			level: type === 'H10A' ? 'A' : 'Elementary',
			label: 'G8 Elementary 1',
			status: 'active' as const
		},
		canEdit: true,
		students: STUDENTS,
		charts: [
			{
				_id: 'chart_1' as Id<'esl_seating_charts'>,
				classId: 'class_g8_clil' as Id<'esl_classes'>,
				name: 'Regular',
				isActive: true,
				layout: { kind: 'grid' as const, cols: 6, rows: 5, blackboardSide: 'front' as const },
				seats: [
					{ seatId: 'r0c0', studentId: 'stu_1' as Id<'esl_students'>, x: 0, y: 0 },
					{ seatId: 'r0c1', studentId: 'stu_2' as Id<'esl_students'>, x: 1, y: 0 },
					{ seatId: 'r0c2', studentId: 'stu_3' as Id<'esl_students'>, x: 2, y: 0 },
					{ seatId: 'r0c3', studentId: 'stu_4' as Id<'esl_students'>, x: 3, y: 0 }
				],
				createdAt: 1000,
				updatedAt: 2000
			}
		],
		rules: {
			avoidGroups: [{ id: 'rule_1', studentIds: ['stu_1', 'stu_2'] }],
			nameSuffixes: [
				{ studentId: 'stu_1' as Id<'esl_students'>, suffix: 'L.' },
				{ studentId: 'stu_2' as Id<'esl_students'>, suffix: 'W.' }
			],
			noisyStudentIds: ['stu_1']
		},
		meetings: [{ day: 'Monday' as const, period: 2 }],
		semesters: [
			{
				_id: 'sem_1' as Id<'esl_semesters'>,
				year: '2026-2027',
				term: 'S1' as const,
				startDate: '2026-09-01'
			}
		],
		selectedSemester: {
			_id: 'sem_1' as Id<'esl_semesters'>,
			year: '2026-2027',
			term: 'S1' as const,
			startDate: '2026-09-01',
			derivedEnd: '2026-12-30'
		},
		semesterEvents: [
			{ type: 'exam' as const, title: 'Exam 1', target: 'all' as const, date: '2026-10-15' }
		]
	};
}

function makeDefaultHandlers(
	overrides: Record<
		string,
		ReturnType<typeof queryResult> | ((args: unknown) => ReturnType<typeof queryResult>)
	> = {},
	classType: 'CLIL' | 'Comm' | 'H10A' = 'CLIL'
) {
	return {
		'esl/seating:getWorkspace': queryResult(makeWorkspace(classType)),
		'esl/seating:listClassroomClasses': queryResult({
			viewerId: 'user_teacher_1',
			isEslAdmin: false,
			classes: []
		}),
		'esl/classroom:getHubScheduleStatus': queryResult({ currentClass: null, nextClass: null }),
		'esl/classroom:getSession': queryResult({
			_id: 'sess_1',
			classId: 'class_g8_clil',
			semesterId: 'sem_1',
			date: '2026-09-07',
			entries: [
				{ studentId: 'stu_1', schoolStudentId: '100001', att: 'present', plus: 3, minus: 0 },
				{ studentId: 'stu_2', schoolStudentId: '100002', att: 'absent', plus: 0, minus: 2 },
				{
					studentId: 'stu_3',
					schoolStudentId: '100003',
					att: 'present',
					plus: 1,
					minus: 0,
					noBook: true
				}
			],
			updatedAt: 1000,
			updatedBy: 'user_teacher_1'
		}),
		'esl/classroom:getPriorSemesterSummary': queryResult({
			noBookDatesByStudent: { stu_3: ['2026-09-02', '2026-09-04'] },
			noHwDatesByStudent: {},
			consumedBookDatesByStudent: {},
			consumedHwDatesByStudent: {},
			mostRecentPrior: { date: '2026-09-04', absentStudentIds: ['stu_4'] }
		}),
		'esl/classroom:listSessionDates': queryResult(['2026-09-07', '2026-09-04']),
		'esl/classroom:getSettings': queryResult({
			thresholdM: 3,
			thresholdW: 3,
			demeritPointCap: 3,
			showDisruptorsOnProjector: true,
			showMissBadgesOnProjector: true,
			bellCurveMean: 85,
			bellCurveSd: 5,
			bellCurveMin: 65,
			bellCurveMax: 100,
			bellCurveWeightM: 0,
			bellCurveWeightW: 0,
			bellCurveWeightLate: 1,
			behaviors: cloneDefaultClassroomBehaviors(),
			hasCustomBehaviors: false,
			rewards: cloneDefaultClassroomRewards(),
			hasCustomRewards: false,
			studentCharacters: {
				stu_1: 'cat',
				stu_2: 'fox',
				stu_3: 'panda',
				stu_4: 'dragon'
			}
		}),
		'esl/classroom:getSemesterBalances': queryResult({
			stu_1: { earned: 30, redeemed: 0, spendable: 30 },
			stu_2: { earned: 10, redeemed: 0, spendable: 10 },
			stu_3: { earned: 20, redeemed: 0, spendable: 20 },
			stu_4: { earned: 0, redeemed: 0, spendable: 0 }
		}),
		'esl/classroom:listGroupPresets': queryResult([]),
		'esl/notes:get': queryResult(null),
		'esl/classroom:listClassBehaviorSets': queryResult({
			classes: [
				{
					classId: 'class_g8_clil',
					name: 'G8 Elementary CLIL',
					type: 'CLIL',
					cohortYear: '2026-2027',
					status: 'active',
					canEditTarget: true,
					hasCustomBehaviors: false,
					behaviors: cloneDefaultClassroomBehaviors(),
					hasCustomRewards: false,
					rewards: cloneDefaultClassroomRewards()
				},
				{
					classId: 'class_g8_comm',
					name: 'G8 Elementary Comm',
					type: 'Comm',
					cohortYear: '2026-2027',
					status: 'active',
					canEditTarget: true,
					hasCustomBehaviors: true,
					behaviors: cloneDefaultClassroomBehaviors(),
					hasCustomRewards: false,
					rewards: cloneDefaultClassroomRewards()
				}
			]
		}),
		'esl/classroom:getTeacherPreferences': queryResult({
			shortcuts: { ...DEFAULT_SHORTCUT_CODES },
			classroomViewMode: '3d' as const,
			customViolationReasons: []
		}),
		'esl/classroom:listDemerits': queryResult([
			{
				_id: 'dem_1',
				classId: 'class_g8_clil',
				semesterId: 'sem_1',
				studentId: 'stu_1',
				schoolStudentId: '100001',
				trigger: 'noBook',
				kind: 'point',
				consumedDates: ['2026-09-01', '2026-09-02', '2026-09-03'],
				note: 'First warning',
				issuedAt: 1000,
				issuedBy: 'user_teacher_1'
			}
		]),
		'esl/grades:getBlockGrades': queryResult({
			gradeDocId: 'grade_1',
			scheme: classType === 'CLIL' ? 'clil' : classType === 'H10A' ? 'g10' : 'comm',
			examAnchor: 'Exam 1',
			rows: [
				{ studentId: 'stu_1', schoolStudentId: '100001', scores: { wb1: 91, attitude: 88 } },
				{ studentId: 'stu_3', schoolStudentId: '100003', scores: { wb1: 84 } },
				{ studentId: 'stu_4', schoolStudentId: '100004', scores: { wb1: 79 } }
			],
			blockBehaviorByStudent: {
				stu_1: {
					plus: 3,
					minus: 0,
					game: 0,
					noBookCount: 0,
					noHwCount: 0,
					lateCount: 0,
					absentCount: 0,
					sessionCount: 2
				},
				stu_2: {
					plus: 1,
					minus: 1,
					game: 0,
					noBookCount: 0,
					noHwCount: 0,
					lateCount: 0,
					absentCount: 0,
					sessionCount: 2
				},
				stu_3: {
					plus: 2,
					minus: 0,
					game: 0,
					noBookCount: 1,
					noHwCount: 0,
					lateCount: 0,
					absentCount: 0,
					sessionCount: 2
				},
				stu_4: {
					plus: 0,
					minus: 0,
					game: 0,
					noBookCount: 0,
					noHwCount: 0,
					lateCount: 0,
					absentCount: 0,
					sessionCount: 0
				}
			},
			historicalStudents: [],
			updatedAt: 1000
		}),
		'games/sets:listMySets': queryResult([
			{
				_id: 'set_od2',
				title: 'OD2 Unit 3 Vocab',
				tags: ['oxford discover 2', 'vocab'],
				units: [3],
				questionCount: 5
			},
			{
				_id: 'set_untagged',
				title: 'Untagged General Set',
				tags: [],
				units: [],
				questionCount: 3
			}
		]),
		'games/sets:listLibrarySets': queryResult([
			{
				_id: 'set_od4',
				title: 'OD4 Unit 1 Review',
				tags: ['oxford discover 4'],
				units: [1],
				questionCount: 4
			}
		]),
		'games/presets:listMyPresets': queryResult([]),
		'games/sessions:listSessionsForClass': queryResult([]),
		...overrides
	};
}

function calledMutationNames(): string[] {
	return mockMutation.mock.calls.map(([ref]) =>
		getFunctionName(ref as FunctionReference<'mutation'>)
	);
}

function findMutationCall(name: string) {
	return mockMutation.mock.calls.find(
		([ref]) => getFunctionName(ref as FunctionReference<'mutation'>) === name
	);
}

describe('ESL Classroom Live & Private Workspace', () => {
	let defaultViewport = { width: 414, height: 896 };

	beforeAll(async () => {
		defaultViewport = { width: window.innerWidth, height: window.innerHeight };
		await page.viewport(1280, 800);
	});

	afterAll(async () => {
		await page.viewport(defaultViewport.width, defaultViewport.height);
	});

	beforeEach(async () => {
		vi.clearAllMocks();
		if (window.innerWidth !== 1280 || window.innerHeight !== 800) {
			await page.viewport(1280, 800);
		}
		mockMutation.mockImplementation(async (ref: FunctionReference<'mutation'>) => {
			const name = getFunctionName(ref);
			if (name === 'esl/classroom:awardBehavior') {
				return {
					sessionId: 'sess_1',
					applied: true,
					eventIds: ['ev_1'],
					label: 'Active participation',
					skippedStudentIds: []
				};
			}
			if (name === 'esl/classroom:redeemReward') {
				return {
					sessionId: 'sess_1',
					applied: true,
					eventIds: ['rew_ev_1'],
					label: 'Play a song'
				};
			}
			if (name === 'esl/classroom:reverseRedemptionEvent') {
				return {
					reversed: true,
					studentId: 'stu_1',
					label: 'Play a song',
					points: 15
				};
			}
			if (name === 'esl/classroom:saveRollCall') {
				return { sessionId: 'sess_1', applied: true };
			}
			if (name === 'esl/classroom:reverseBehaviorEvent') {
				return {
					reversed: true,
					studentId: 'stu_1',
					label: 'Great answer',
					points: 3,
					polarity: 'positive'
				};
			}
			if (name === 'esl/classroom:copyClassBehaviors') {
				return { copiedCount: 1 };
			}
			if (name === 'esl/classroom:ensureStudentCharacters') {
				return {
					studentCharacters: { stu_1: 'cat', stu_2: 'fox', stu_3: 'panda', stu_4: 'dragon' },
					changed: false
				};
			}
			if (name === 'esl/classroom:setStudentCharacter') {
				return {
					studentCharacters: { stu_1: 'panda', stu_2: 'fox', stu_3: 'cat', stu_4: 'dragon' },
					swappedWithStudentId: 'stu_3'
				};
			}
			if (name === 'esl/classroom:redeemCharacterChange') {
				return {
					sessionId: 'sess_1',
					applied: true,
					eventIds: ['rc_ev_1'],
					label: 'Unlock Mini Knight',
					studentCharacters: { stu_1: 'mini_knight', stu_2: 'fox', stu_3: 'panda', stu_4: 'dragon' }
				};
			}
			if (name === 'esl/classroom:rerollClassCharacters') {
				return {
					studentCharacters: { stu_1: 'owl', stu_2: 'bee', stu_3: 'frog', stu_4: 'yeti' }
				};
			}
			if (name === 'esl/classroom:saveClassroomViewMode') {
				return null;
			}
			if (name === 'esl/classroom:saveDoubleTapBehavior') {
				return null;
			}
			if (name === 'esl/grades:bulkFillGradeColumn') {
				return {
					updatedCount: 2,
					skippedCount: 2,
					previousValues: { stu_2: null, stu_4: null }
				};
			}
			return {
				undone: true,
				description: 'noBook',
				studentIds: ['stu_1'],
				updatedCount: 2,
				skippedCount: 1,
				previousAttitude: { stu_3: null, stu_4: null }
			};
		});
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.restoreAllMocks();
	});

	it('auto-opens Live Class during class time with 1-click Private confirm dialog, and auto-opens Private off-class', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		// Monday 2026-09-07 09:15 Asia/Taipei (Period 2: 09:10–10:00)
		vi.setSystemTime(new Date('2026-09-07T01:15:00Z'));
		mockUseQuery.mockImplementation(createConvexQueryRouter(makeDefaultHandlers()));

		const view1 = render(ClassroomDetailPage);
		await expect.element(page.getByTestId('classroom.live-board')).toBeInTheDocument();

		await page.getByTestId('seating.mode-private').click();
		await expect.element(page.getByTestId('seating.privacy-confirm-dialog')).toBeInTheDocument();

		await page.getByRole('button', { name: 'Projector is paused — Open Private' }).click();
		await expect.element(page.getByTestId('private-workspace.root')).toBeInTheDocument();
		await expect.element(page.getByTestId('private-workspace.privacy-banner')).toBeInTheDocument();
		view1.unmount();

		// Tuesday 2026-09-08 12:30 Asia/Taipei (off-class day inside active semester)
		vi.setSystemTime(new Date('2026-09-08T04:30:00Z'));
		mockUseQuery.mockImplementation(createConvexQueryRouter(makeDefaultHandlers()));
		render(ClassroomDetailPage);
		await expect.element(page.getByTestId('private-workspace.root')).toBeInTheDocument();
		await expect.element(page.getByTestId('grades.root')).toBeInTheDocument();
	});

	it('supports in-place Roll Call (C), Select All (A) skipping absent, Disruptors label, lazy Notes with NEXT CLASS + indicator dot, and past-session view', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(new Date('2026-09-07T01:15:00Z'));

		const notesListSpy = vi.fn(() =>
			queryResult([{ date: '2026-09-07', text: 'Warmup review', updatedAt: 1 }])
		);
		mockUseQuery.mockImplementation(
			createConvexQueryRouter(
				makeDefaultHandlers({
					'esl/notes:listByClass': notesListSpy,
					'esl/notes:get': queryResult('Warmup review')
				})
			)
		);

		render(ClassroomDetailPage);
		await expect.element(page.getByTestId('classroom.live-board')).toBeInTheDocument();

		// Auto-clear checkbox is removed; Disruptors heading replaces Top Disruptors
		await expect.element(page.getByTestId('classroom.auto-clear')).not.toBeInTheDocument();
		await expect.element(page.getByTestId('classroom.notes-indicator')).toBeInTheDocument();
		await expect
			.poll(() => page.getByTestId('classroom.top-performers').element().textContent ?? '')
			.toContain('Jason L.');
		const disruptorsText = page.getByTestId('classroom.top-disruptors').element().textContent ?? '';
		expect(disruptorsText).toContain('Needs Focus');
		expect(disruptorsText).not.toContain('Top Disruptors');
		expect(disruptorsText).toContain('Jason W.');

		// Semester spendable balance badge is displayed on seat cards
		await expect.element(page.getByTestId('seat-balance.stu_1')).toHaveTextContent('30');

		// Notes drawer is lazily mounted: listByClass not queried while closed
		expect(notesListSpy).not.toHaveBeenCalled();

		// Select All (A) skips absent stu_2 (selects 3 of 4 active students)
		window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyA', key: 'ㄇ', bubbles: true }));
		await expect
			.element(page.getByTestId('seat-cell.0.0').getByRole('button'))
			.toHaveAttribute('aria-pressed', 'true');
		await expect
			.element(page.getByTestId('seat-cell.0.1').getByRole('button'))
			.toHaveAttribute('aria-pressed', 'false');
		await expect
			.element(page.getByTestId('seat-cell.0.2').getByRole('button'))
			.toHaveAttribute('aria-pressed', 'true');

		// Drag Select and sound toggle buttons are removed (both are always on)
		await expect.element(page.getByTestId('classroom.paint-mode')).not.toBeInTheDocument();
		await expect.element(page.getByTestId('classroom.sfx-toggle')).not.toBeInTheDocument();

		// Enter Roll Call (C): seats select immediately via pointerdown, E marks excused late (sky-blue Late pill)
		window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyC', bubbles: true }));
		await expect.element(page.getByTestId('classroom.roll-call-banner')).toBeInTheDocument();
		await page.getByTestId('seat-cell.0.2').getByRole('button').click();
		window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyE', bubbles: true }));
		await expect.element(page.getByTestId('seat-late.stu_3')).toHaveTextContent('Late');
		expect(page.getByTestId('seat-late.stu_3').element().className).toContain('bg-sky-100');
		await page.getByTestId('classroom.roll-call.done').click();
		await vi.waitFor(() => {
			expect(findMutationCall('esl/classroom:saveRollCall')).toBeDefined();
		});
		const saveRollCall = findMutationCall('esl/classroom:saveRollCall');
		expect(saveRollCall).toBeDefined();
		expect(saveRollCall?.[1]).toMatchObject({
			classId: 'class_g8_clil',
			date: '2026-09-07'
		});
		const rcUpdates = (
			saveRollCall![1] as {
				updates: { studentId: string; att: string; lateAt?: number }[];
			}
		).updates;
		expect(rcUpdates.find((u) => u.studentId === 'stu_3')).toMatchObject({
			att: 'excused_late',
			lateAt: expect.any(Number)
		});

		// Undo button works
		await page.getByTestId('classroom.undo').click();
		expect(calledMutationNames()).toContain('esl/classroom:undoLastOp');

		// Open lazy Notes drawer and save both This Class and NEXT CLASS
		await page.getByTestId('classroom.tool.notes').click();
		await expect.element(page.getByTestId('classroom.notes-drawer')).toBeInTheDocument();
		await vi.waitFor(() => {
			expect(notesListSpy).toHaveBeenCalled();
		});
		await page.getByTestId('classroom.notes-current').fill('Finished Unit 1 dialogue');
		await page.getByTestId('classroom.notes-next').fill('Collect Unit 1 workbook');
		await page.getByTestId('classroom.notes-save').click();
		await vi.waitFor(() => {
			expect(
				mockMutation.mock.calls.filter(
					([ref]) => getFunctionName(ref as FunctionReference<'mutation'>) === 'esl/notes:upsert'
				)
			).toHaveLength(2);
		});
		await page.getByTestId('classroom.notes-close').click();

		// Session date dropdown uses "Sep. 7" / "Sep. 4" format and visiting past date shows banner
		const dateSelect = page.getByTestId('classroom.session-date');
		await expect.poll(() => dateSelect.element().textContent ?? '').toContain('Sep. 4');
		await dateSelect.selectOptions('2026-09-04');
		await expect.element(page.getByTestId('classroom.past-banner')).toBeInTheDocument();
		await expect.element(page.getByTestId('classroom.return-today')).toBeInTheDocument();
	});

	it('operates Timer mini-pill, Random Picker, Group Maker, Games Drawer, and Brawl Arena podium award', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(new Date('2026-09-07T01:15:00Z'));
		mockUseQuery.mockImplementation(createConvexQueryRouter(makeDefaultHandlers()));

		const view = render(ClassroomDetailPage);
		await expect.element(page.getByTestId('classroom.live-board')).toBeInTheDocument();

		// Timer preset -> start -> minimize -> persistent mini-pill
		await page.getByTestId('classroom.tool.timer').click();
		await expect.element(page.getByTestId('classroom.timer-overlay')).toBeInTheDocument();
		await page.getByTestId('classroom.timer.preset-1').click();
		await page.getByTestId('classroom.timer.toggle').click();
		await page.getByRole('button', { name: 'Minimize timer' }).click();
		await expect.element(page.getByTestId('classroom.timer-pill')).toBeInTheDocument();

		// Pre-select a student on Seat Board before opening Picker
		await page.getByTestId('seat-cell.0.0').getByRole('button').click();
		await expect
			.element(page.getByTestId('seat-cell.0.0').getByRole('button'))
			.toHaveAttribute('aria-pressed', 'true');

		// 1-step Random Picker auto-spins on open, skips absent students (stu_2), persists cycle, supports Q/R/Put back, and preserves Seat Board selection
		await page.getByTestId('classroom.tool.picker').click();
		await expect.element(page.getByTestId('classroom.picker-overlay')).toBeInTheDocument();
		await vi.waitFor(() => {
			expect(page.getByTestId('classroom.picker.plus').element().hasAttribute('disabled')).toBe(
				false
			);
		});
		await expect
			.poll(() => page.getByTestId('classroom.picker.result').element().textContent ?? '')
			.not.toContain('Jason W.');
		await expect
			.poll(() => page.getByTestId('classroom.picker-overlay').element().textContent ?? '')
			.toContain('Picked 1 / 3');

		// Q shortcut opens Positive Behavior modal -> KeyA awards Active participation (+2) and keeps picker open
		window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyQ', bubbles: true }));
		await expect.element(page.getByTestId('classroom.behavior-modal')).toBeInTheDocument();
		window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyA', bubbles: true }));
		await vi.waitFor(() => {
			expect(findMutationCall('esl/classroom:awardBehavior')).toBeDefined();
		});
		expect(findMutationCall('esl/classroom:awardBehavior')?.[1]).toMatchObject({
			polarity: 'positive',
			points: 2,
			behaviorId: 'pos-active',
			label: 'Active participation',
			isTemp: false
		});
		await expect.element(page.getByTestId('classroom.behavior-modal')).not.toBeInTheDocument();
		await expect.element(page.getByTestId('classroom.picker-overlay')).toBeInTheDocument();

		// Put back removes current pick from pool
		await page.getByTestId('classroom.picker.put-back').click();
		await expect
			.poll(() => page.getByTestId('classroom.picker-overlay').element().textContent ?? '')
			.toContain('Picked 0 / 3');
		await expect
			.poll(() => page.getByTestId('classroom.picker.result').element().textContent ?? '')
			.toContain('returned to pool');

		// P shortcut re-picks inside Picker (Picked 1 / 3)
		window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyP', bubbles: true }));
		await vi.waitFor(() => {
			expect(page.getByTestId('classroom.picker.plus').element().hasAttribute('disabled')).toBe(
				false
			);
		});
		await expect
			.poll(() => page.getByTestId('classroom.picker-overlay').element().textContent ?? '')
			.toContain('Picked 1 / 3');

		// Close with Escape, reopen with P -> cycle persists (Picked 2 / 3) and Seat Board selection stays intact
		window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', bubbles: true }));
		await expect.element(page.getByTestId('classroom.picker-overlay')).not.toBeInTheDocument();
		await expect
			.element(page.getByTestId('seat-cell.0.0').getByRole('button'))
			.toHaveAttribute('aria-pressed', 'true');

		window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyP', bubbles: true }));
		await expect.element(page.getByTestId('classroom.picker-overlay')).toBeInTheDocument();
		await vi.waitFor(() => {
			expect(page.getByTestId('classroom.picker.plus').element().hasAttribute('disabled')).toBe(
				false
			);
		});
		await expect
			.poll(() => page.getByTestId('classroom.picker-overlay').element().textContent ?? '')
			.toContain('Picked 2 / 3');

		await page.getByRole('button', { name: 'Close random picker' }).click();
		await expect
			.element(page.getByTestId('seat-cell.0.0').getByRole('button'))
			.toHaveAttribute('aria-pressed', 'true');

		// Group Maker -> seat chart manual grouping + automation generate -> save -> launch Brawl Arena
		await page.getByTestId('classroom.tool.groups').click();
		await expect.element(page.getByTestId('classroom.groups-overlay')).toBeInTheDocument();
		await expect.element(page.getByTestId('classroom.groups.seat-chart')).toBeInTheDocument();
		await page.getByTestId('classroom.groups.add-group').click();
		await page.getByTestId('groups.seat.0.0').click();
		await page.getByTestId('groups.seat.0.2').click();
		await expect
			.poll(() => page.getByTestId('classroom.groups.teams-panel').element().textContent ?? '')
			.toContain('Jason L.');
		await expect
			.poll(() => page.getByTestId('classroom.groups.teams-panel').element().textContent ?? '')
			.toContain('Alice');
		await page.getByTestId('classroom.groups.generate').click();
		await expect
			.element(page.getByTestId('classroom.groups.seat-chart'))
			.toHaveAttribute('data-chart-mode', 'clustered');
		// Verify every team's rendered clustered seats form a 4-way connected cluster
		const clusteredButtons = Array.from(
			document.querySelectorAll<HTMLButtonElement>('[data-testid^="groups.clustered-seat."]')
		).filter((el) => el.dataset.teamId);
		expect(clusteredButtons.length).toBeGreaterThan(0);
		const coordsByTeam = new Map<string, { x: number; y: number }[]>();
		for (const btn of clusteredButtons) {
			const teamId = btn.dataset.teamId!;
			const [, yStr, xStr] =
				btn.dataset.testid!.replace('groups.clustered-seat.', '').match(/^(\d+)\.(\d+)$/) ?? [];
			const list = coordsByTeam.get(teamId) ?? [];
			list.push({ x: Number(xStr), y: Number(yStr) });
			coordsByTeam.set(teamId, list);
		}
		for (const coords of coordsByTeam.values()) {
			if (coords.length <= 1) continue;
			const all = new Set(coords.map((c) => `${c.x},${c.y}`));
			const visited = new Set<string>([`${coords[0].x},${coords[0].y}`]);
			const queue = [coords[0]];
			while (queue.length > 0) {
				const cur = queue.shift()!;
				for (const [dx, dy] of [
					[1, 0],
					[-1, 0],
					[0, 1],
					[0, -1]
				]) {
					const key = `${cur.x + dx},${cur.y + dy}`;
					if (all.has(key) && !visited.has(key)) {
						visited.add(key);
						queue.push({ x: cur.x + dx, y: cur.y + dy });
					}
				}
			}
			expect(visited.size).toBe(coords.length);
		}
		// Inline Clustered | Regular toggle works cleanly
		await page.getByTestId('classroom.groups.chart-mode-regular').click();
		await expect
			.element(page.getByTestId('classroom.groups.seat-chart'))
			.toHaveAttribute('data-chart-mode', 'regular');
		await expect.element(page.getByTestId('groups.seat.0.0')).toBeInTheDocument();
		await page.getByTestId('classroom.groups.chart-mode-clustered').click();
		await expect
			.element(page.getByTestId('classroom.groups.seat-chart'))
			.toHaveAttribute('data-chart-mode', 'clustered');

		await page.getByTestId('classroom.groups.save').click();
		expect(calledMutationNames()).toContain('esl/classroom:saveSessionGroups');
		await page.getByTestId('classroom.groups.launch-brawl').click();
		await expect.element(page.getByTestId('classroom.games-overlay')).toBeInTheDocument();
		await expect.element(page.getByTestId('classroom.games.use-groups')).toBeChecked();

		// Defaults strictly to the class's curriculum book tag (G8 Elementary CLIL -> Oxford Discover 2)
		await expect
			.poll(() => page.getByTestId('classroom.games-overlay').element().textContent ?? '')
			.toContain('For Oxford Discover 2');
		await expect
			.poll(() => page.getByTestId('classroom.games-overlay').element().textContent ?? '')
			.toContain('OD2 Unit 3 Vocab');
		await expect
			.poll(() => page.getByTestId('classroom.games-overlay').element().textContent ?? '')
			.not.toContain('OD4 Unit 1 Review');
		await expect
			.poll(() => page.getByTestId('classroom.games-overlay').element().textContent ?? '')
			.not.toContain('Untagged General Set');

		// Show all sets reveals every set
		await page.getByTestId('classroom.games.show-all').click();
		await expect
			.poll(() => page.getByTestId('classroom.games-overlay').element().textContent ?? '')
			.toContain('OD4 Unit 1 Review');
		await expect
			.poll(() => page.getByTestId('classroom.games-overlay').element().textContent ?? '')
			.toContain('Untagged General Set');

		// Switching book dropdown filters strictly to that book
		await page.getByTestId('classroom.games.book-filter').selectOptions('oxford discover 4');
		await expect
			.poll(() => page.getByTestId('classroom.games-overlay').element().textContent ?? '')
			.toContain('OD4 Unit 1 Review');
		await expect
			.poll(() => page.getByTestId('classroom.games-overlay').element().textContent ?? '')
			.not.toContain('OD2 Unit 3 Vocab');
		await expect
			.poll(() => page.getByTestId('classroom.games-overlay').element().textContent ?? '')
			.not.toContain('Untagged General Set');
		view.unmount();

		// Brawl Arena Victory Podium roster & classroom award button
		const config: BrawlArenaConfig = {
			templateId: 'brawl_arena',
			boardSize: 2,
			tileLabelMode: 'numbers',
			enabledMiniGames: ['mystery_boxes'],
			chaosEnabled: true,
			defaultTeamCount: 2
		};
		const state: BrawlArenaState = {
			teams: [
				{ id: 't1', name: 'Red Sharks', mascotId: 'blaze', color: '#ef4444', score: 40 },
				{ id: 't2', name: 'Blue Bolts', mascotId: 'nova', color: '#3b82f6', score: 10 }
			],
			activeTeamIndex: 0,
			phase: { kind: 'podium' },
			tiles: [],
			undoStack: []
		};
		const rosters = [
			{ teamId: 't1', memberStudentIds: ['stu_1', 'stu_3'], memberNames: ['Jason L.', 'Alice'] },
			{ teamId: 't2', memberStudentIds: ['stu_4'], memberNames: ['Bob'] }
		];
		const onAwardWinners = vi.fn();
		const podiumView = render(BrawlArenaPlay, {
			props: {
				title: 'G8 Review',
				config,
				state,
				imageUrls: {},
				teamRosters: rosters,
				canAwardClassroom: true,
				onAwardWinners,
				onSelectTile: vi.fn(),
				onSubmitMc: vi.fn(),
				onRevealOpen: vi.fn(),
				onJudgeOpen: vi.fn(),
				onResolveWrong: vi.fn(),
				onMiniGameStep: vi.fn(),
				onOverride: vi.fn(),
				onPlayAgain: vi.fn(),
				onExit: vi.fn()
			}
		});
		await expect
			.poll(() => page.getByTestId('brawl.podium').element().textContent ?? '')
			.toContain('Jason L.');
		await expect
			.poll(() => page.getByTestId('brawl.podium').element().textContent ?? '')
			.toContain('Alice');
		const podiumRoster = page.getByTestId('brawl.podium-roster-t1').element();
		expect(podiumRoster.querySelectorAll('img')).toHaveLength(2);
		await page.getByTestId('brawl.award-2').click();
		expect(onAwardWinners).toHaveBeenCalledWith(['t1'], 2);
		podiumView.unmount();

		render(BrawlArenaPlay, {
			props: {
				title: 'G8 Review',
				config,
				state,
				imageUrls: {},
				teamRosters: rosters,
				canAwardClassroom: true,
				classroomAward: {
					classId: 'class_g8_clil',
					date: '2026-09-07',
					teamIds: ['t1'],
					points: 2,
					awardedAt: 1000
				},
				onAwardWinners,
				onSelectTile: vi.fn(),
				onSubmitMc: vi.fn(),
				onRevealOpen: vi.fn(),
				onJudgeOpen: vi.fn(),
				onResolveWrong: vi.fn(),
				onMiniGameStep: vi.fn(),
				onOverride: vi.fn(),
				onPlayAgain: vi.fn(),
				onExit: vi.fn()
			}
		});
		await expect.element(page.getByTestId('brawl.award-confirmed')).toBeInTheDocument();
		await expect.element(page.getByTestId('brawl.award-2')).not.toBeInTheDocument();
	});

	it('renders CLIL/Comm/G10 gradebooks, blocks filtered paste, exports Copy (ID↑) for all active students, and handles Bell-Curve fill + undo', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		// Tuesday 2026-09-08 12:30 Asia/Taipei (off-class day inside active semester)
		vi.setSystemTime(new Date('2026-09-08T04:30:00Z'));
		mockUseQuery.mockImplementation(createConvexQueryRouter(makeDefaultHandlers({}, 'CLIL')));

		const writeTextSpy = vi.fn().mockResolvedValue(undefined);
		Object.defineProperty(navigator, 'clipboard', {
			value: { writeText: writeTextSpy },
			configurable: true
		});

		const detailView = render(ClassroomDetailPage);
		await expect.element(page.getByTestId('grades.table')).toBeInTheDocument();

		// CLIL has 7 grade columns including Quiz 1 & Quiz 2
		await expect.element(page.getByTestId('grades.copy-col.wb1')).toBeInTheDocument();
		await expect.element(page.getByTestId('grades.copy-col.wb2')).toBeInTheDocument();
		await expect.element(page.getByTestId('grades.copy-col.quiz1')).toBeInTheDocument();
		await expect.element(page.getByTestId('grades.copy-col.quiz2')).toBeInTheDocument();
		await expect.element(page.getByTestId('grades.copy-col.attitude')).toBeInTheDocument();
		await expect.element(page.getByTestId('grades.copy-col.speaking')).toBeInTheDocument();
		await expect.element(page.getByTestId('grades.copy-col.exam')).toBeInTheDocument();

		// Default order is English name A–Z (Alice, Bob, Jason L., Jason W.) excluding disabled stu_disabled
		const bodyText =
			page.getByTestId('grades.table').element().querySelector('tbody')?.textContent ?? '';
		expect(bodyText.indexOf('Alice')).toBeGreaterThan(-1);
		expect(bodyText.indexOf('Alice')).toBeLessThan(bodyText.indexOf('Bob'));
		expect(bodyText.indexOf('Bob')).toBeLessThan(bodyText.indexOf('Jason L.'));
		expect(bodyText.indexOf('Jason L.')).toBeLessThan(bodyText.indexOf('Jason W.'));
		expect(bodyText).not.toContain('Former Kid');

		// Filter to "Jason" -> multi-line paste is blocked
		await page.getByTestId('private-workspace.search').fill('Jason');
		const cellInput = page.getByTestId('grades.cell.stu_1.wb1').element() as HTMLInputElement;
		const dt = new DataTransfer();
		dt.setData('text/plain', '90\n85');
		cellInput.dispatchEvent(
			new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })
		);
		await expect.element(page.getByTestId('grades.paste-blocked')).toBeInTheDocument();
		expect(findMutationCall('esl/grades:patchGradeCells')).toBeUndefined();

		// Copy (ID↑) WHILE filtered to "Jason" and sorted by Name STILL copies all 4 active students sorted by schoolStudentId (100001..100004)
		await page.getByTestId('grades.copy-col.wb1').click();
		await vi.waitFor(() => {
			expect(writeTextSpy).toHaveBeenCalledTimes(1);
		});
		expect(writeTextSpy).toHaveBeenCalledWith('91\n\n84\n79');
		await expect.element(page.getByTestId('grades.copy-toast')).toBeInTheDocument();

		// Bell-Curve fill blanks + 1-click Undo
		await page.getByTestId('grades.bell-curve-toggle').click();
		await expect.element(page.getByTestId('grades.bell-curve-panel')).toBeInTheDocument();
		await page.getByTestId('grades.bell-curve.fill-blanks').click();
		await vi.waitFor(() => {
			expect(findMutationCall('esl/grades:bulkSetAttitude')).toBeDefined();
		});
		expect(findMutationCall('esl/grades:bulkSetAttitude')?.[1]).toMatchObject({
			mode: 'fill_blanks'
		});
		await page.getByTestId('grades.bell-curve.undo').click();
		await vi.waitFor(() => {
			expect(findMutationCall('esl/grades:patchGradeCells')).toBeDefined();
		});
		detailView.unmount();

		// Verify Comm (4 cols) and G10 (2 cols)
		mockUseQuery.mockImplementation(createConvexQueryRouter(makeDefaultHandlers({}, 'Comm')));
		const commView = render(PrivateGradesTab, {
			props: {
				classId: 'class_g8_comm' as Id<'esl_classes'>,
				classType: 'Comm',
				cohortGrade: 8,
				todayDate: '2026-09-07',
				semesters: [
					{
						_id: 'sem_1' as Id<'esl_semesters'>,
						year: '2026-2027',
						term: 'S1',
						startDate: '2026-09-01'
					}
				],
				selectedSemester: {
					_id: 'sem_1' as Id<'esl_semesters'>,
					year: '2026-2027',
					term: 'S1',
					startDate: '2026-09-01',
					derivedEnd: '2026-12-30'
				},
				semesterEvents: [],
				meetings: [],
				onSelectSemester: vi.fn(),
				sortMode: 'name',
				searchQuery: '',
				searchActive: false,
				orderedStudents: STUDENTS.slice(0, 4),
				filteredStudents: STUDENTS.slice(0, 4),
				labelByStudentId: LABEL_MAP,
				canEdit: true
			}
		});
		await expect.element(page.getByTestId('grades.copy-col.passport')).toBeInTheDocument();
		await expect.element(page.getByTestId('grades.copy-col.recording')).toBeInTheDocument();
		await expect.element(page.getByTestId('grades.copy-col.attitude')).toBeInTheDocument();
		await expect.element(page.getByTestId('grades.copy-col.oral_exam')).toBeInTheDocument();
		await expect.element(page.getByTestId('grades.copy-col.wb1')).not.toBeInTheDocument();
		commView.unmount();

		mockUseQuery.mockImplementation(createConvexQueryRouter(makeDefaultHandlers({}, 'H10A')));
		render(PrivateGradesTab, {
			props: {
				classId: 'class_h10a' as Id<'esl_classes'>,
				classType: 'H10A',
				cohortGrade: 10,
				todayDate: '2026-09-07',
				semesters: [
					{
						_id: 'sem_1' as Id<'esl_semesters'>,
						year: '2026-2027',
						term: 'S1',
						startDate: '2026-09-01'
					}
				],
				selectedSemester: {
					_id: 'sem_1' as Id<'esl_semesters'>,
					year: '2026-2027',
					term: 'S1',
					startDate: '2026-09-01',
					derivedEnd: '2026-12-30'
				},
				semesterEvents: [],
				meetings: [],
				onSelectSemester: vi.fn(),
				sortMode: 'name',
				searchQuery: '',
				searchActive: false,
				orderedStudents: STUDENTS.slice(0, 4),
				filteredStudents: STUDENTS.slice(0, 4),
				labelByStudentId: LABEL_MAP,
				canEdit: true
			}
		});
		await expect.element(page.getByTestId('grades.copy-col.attitude')).toBeInTheDocument();
		await expect.element(page.getByTestId('grades.copy-col.oral_exam')).toBeInTheDocument();
		await expect.element(page.getByTestId('grades.copy-col.passport')).not.toBeInTheDocument();
		await expect.element(page.getByTestId('grades.fill-blanks.passport')).not.toBeInTheDocument();
	});

	it('renders Passport as 100/50/0 toggles with legacy badge, transferred rows, Fill 100 + Undo, and footer breakdown', async () => {
		const writeTextSpy = vi.fn().mockResolvedValue(undefined);
		Object.defineProperty(navigator, 'clipboard', {
			value: { writeText: writeTextSpy },
			configurable: true
		});

		const commGrades = {
			gradeDocId: 'grade_comm',
			scheme: 'comm' as const,
			examAnchor: 'Exam 1',
			rows: [
				{ studentId: 'stu_1', schoolStudentId: '100001', scores: { passport: 100 } },
				{ studentId: 'stu_3', schoolStudentId: '100003', scores: { passport: 50 } },
				{ studentId: 'stu_hist', schoolStudentId: '100090', scores: { passport: 80 } }
			],
			blockBehaviorByStudent: {},
			historicalStudents: [
				{
					_id: 'stu_hist' as Id<'esl_students'>,
					schoolStudentId: '100090',
					englishName: 'Hannah Old',
					chineseName: '黃舊生',
					status: 'disabled' as const,
					transferredOut: true as const
				}
			],
			updatedAt: 1000
		};

		mockUseQuery.mockImplementation(
			createConvexQueryRouter(
				makeDefaultHandlers(
					{
						'esl/grades:getBlockGrades': queryResult(commGrades)
					},
					'Comm'
				)
			)
		);

		const baseProps = {
			classId: 'class_g8_comm' as Id<'esl_classes'>,
			classType: 'Comm' as const,
			cohortGrade: 8,
			todayDate: '2026-09-07',
			semesters: [
				{
					_id: 'sem_1' as Id<'esl_semesters'>,
					year: '2026-2027',
					term: 'S1' as const,
					startDate: '2026-09-01'
				}
			],
			selectedSemester: {
				_id: 'sem_1' as Id<'esl_semesters'>,
				year: '2026-2027',
				term: 'S1' as const,
				startDate: '2026-09-01',
				derivedEnd: '2026-12-30'
			},
			semesterEvents: [],
			meetings: [],
			onSelectSemester: vi.fn(),
			sortMode: 'name' as const,
			searchQuery: '',
			searchActive: false,
			orderedStudents: STUDENTS.slice(0, 4),
			filteredStudents: STUDENTS.slice(0, 4),
			labelByStudentId: LABEL_MAP,
			canEdit: true
		};

		const view = render(PrivateGradesTab, { props: baseProps });

		// Passport cells render toggle buttons (no text input) in active and transferred tables
		const activeCell = page.getByTestId('grades.cell.stu_1.passport').element();
		expect(activeCell.querySelector('input')).toBeNull();
		await expect.element(page.getByTestId('grades.cell.stu_1.passport.100')).toBeInTheDocument();
		await expect.element(page.getByTestId('grades.cell.stu_1.passport.50')).toBeInTheDocument();
		await expect.element(page.getByTestId('grades.cell.stu_1.passport.0')).toBeInTheDocument();
		expect(
			page.getByTestId('grades.cell.stu_1.passport.100').element().getAttribute('aria-pressed')
		).toBe('true');

		// Transferred/former student row also uses segmented toggle and surfaces legacy 80 badge
		const histCell = page.getByTestId('grades.cell.stu_hist.passport').element();
		expect(histCell.querySelector('input')).toBeNull();
		await expect.element(page.getByTestId('grades.cell.stu_hist.passport.legacy')).toBeVisible();
		expect(
			page.getByTestId('grades.cell.stu_hist.passport.legacy').element().textContent
		).toContain('80');

		// Footer shows 100 / 50 / 0 breakdown counts
		const breakdown = page.getByTestId('grades.footer-breakdown.passport').element();
		expect(breakdown.textContent?.replace(/\s+/g, '')).toBe('1·1·0');

		// Copy (ID↑) exports 100 / blank / 50 / blank sorted by ID (100001..100004)
		await page.getByTestId('grades.copy-col.passport').click();
		await vi.waitFor(() => {
			expect(writeTextSpy).toHaveBeenCalledWith('100\n\n50\n');
		});

		// Clicking already-selected 100 clears to null; clicking 50 sets 50 immediately
		await page.getByTestId('grades.cell.stu_1.passport.100').click();
		await vi.waitFor(() => {
			expect(findMutationCall('esl/grades:patchGradeCells')?.[1]).toMatchObject({
				patches: [{ studentId: 'stu_1', colKey: 'passport', value: null }]
			});
		});

		await page.getByTestId('grades.cell.stu_2.passport.50').click();
		await vi.waitFor(() => {
			const calls = mockMutation.mock.calls.filter(
				([ref]) =>
					getFunctionName(ref as FunctionReference<'mutation'>) === 'esl/grades:patchGradeCells'
			);
			expect(calls.at(-1)?.[1]).toMatchObject({
				patches: [{ studentId: 'stu_2', colKey: 'passport', value: 50 }]
			});
		});

		// Fill 100 button shows blank count (stu_1 cleared, stu_4 blank -> 2) and triggers bulkFillGradeColumn + Undo
		const fillBtn = page.getByTestId('grades.fill-blanks.passport');
		await expect.element(fillBtn).toHaveTextContent('Fill 100 (2)');
		await page.getByTestId('grades.fill-blanks.passport').click();
		await vi.waitFor(() => {
			expect(findMutationCall('esl/grades:bulkFillGradeColumn')?.[1]).toMatchObject({
				colKey: 'passport',
				value: 100
			});
		});
		await expect.element(page.getByTestId('grades.bulk-fill.undo')).toBeInTheDocument();

		// Performing another action (e.g. paste) clears stale bulk-fill Undo from the status banner
		const stu1Passport = page.getByTestId('grades.cell.stu_1.passport').element() as HTMLElement;
		const singleDt = new DataTransfer();
		singleDt.setData('text/plain', '100');
		stu1Passport.dispatchEvent(
			new ClipboardEvent('paste', { clipboardData: singleDt, bubbles: true, cancelable: true })
		);
		await expect.element(page.getByTestId('grades.bulk-fill.undo')).not.toBeInTheDocument();

		// Re-open a blank cell, fill again, and verify Undo restores cleanly
		await page.getByTestId('grades.cell.stu_4.passport.100').click();
		await expect
			.element(page.getByTestId('grades.fill-blanks.passport'))
			.toHaveTextContent('Fill 100 (1)');
		await page.getByTestId('grades.fill-blanks.passport').click();
		await expect.element(page.getByTestId('grades.bulk-fill.undo')).toBeInTheDocument();
		await page.getByTestId('grades.bulk-fill.undo').click();
		await vi.waitFor(() => {
			const calls = mockMutation.mock.calls.filter(
				([ref]) =>
					getFunctionName(ref as FunctionReference<'mutation'>) === 'esl/grades:patchGradeCells'
			);
			expect(calls.at(-1)?.[1]).toMatchObject({
				patches: [
					{ studentId: 'stu_2', colKey: 'passport', value: null },
					{ studentId: 'stu_4', colKey: 'passport', value: null }
				]
			});
		});

		// Clearing legacy 80 score via its clear button sends value: null
		await page.getByRole('button', { name: 'Clear legacy Passport score 80 for Hannah' }).click();
		await vi.waitFor(() => {
			const calls = mockMutation.mock.calls.filter(
				([ref]) =>
					getFunctionName(ref as FunctionReference<'mutation'>) === 'esl/grades:patchGradeCells'
			);
			expect(calls.at(-1)?.[1]).toMatchObject({
				patches: [{ studentId: 'stu_hist', colKey: 'passport', value: null }]
			});
		});
		view.unmount();

		// Disabled when searchActive is true
		const filteredView = render(PrivateGradesTab, {
			props: { ...baseProps, searchActive: true, searchQuery: 'alice' }
		});
		await expect.element(page.getByTestId('grades.fill-blanks.passport')).toBeDisabled();
		filteredView.unmount();

		// Disabled when canEdit is false (with tooltip explaining why)
		const readOnlyView = render(PrivateGradesTab, {
			props: { ...baseProps, canEdit: false }
		});
		await expect.element(page.getByTestId('grades.fill-blanks.passport')).toBeDisabled();
		expect(page.getByTestId('grades.fill-blanks.passport').element().getAttribute('title')).toBe(
			'Read-only class — scores cannot be edited'
		);
		await expect.element(page.getByTestId('grades.cell.stu_1.passport.100')).toBeDisabled();
		readOnlyView.unmount();

		// Disabled when 0 blanks remain
		mockUseQuery.mockImplementation(
			createConvexQueryRouter(
				makeDefaultHandlers(
					{
						'esl/grades:getBlockGrades': queryResult({
							...commGrades,
							rows: STUDENTS.slice(0, 4).map((s) => ({
								studentId: s._id,
								schoolStudentId: s.schoolStudentId,
								scores: { passport: 100 }
							}))
						})
					},
					'Comm'
				)
			)
		);
		const fullView = render(PrivateGradesTab, { props: baseProps });
		await expect
			.element(page.getByTestId('grades.fill-blanks.passport'))
			.toHaveTextContent('Fill 100 (0)');
		await expect.element(page.getByTestId('grades.fill-blanks.passport')).toBeDisabled();
		fullView.unmount();

		// CLIL gradebook has no Fill 100 button and keeps <input> cells
		mockUseQuery.mockImplementation(createConvexQueryRouter(makeDefaultHandlers({}, 'CLIL')));
		render(PrivateGradesTab, {
			props: { ...baseProps, classId: 'class_g8_clil' as Id<'esl_classes'>, classType: 'CLIL' }
		});
		await expect.element(page.getByTestId('grades.fill-blanks.wb1')).not.toBeInTheDocument();
		await expect.element(page.getByTestId('grades.fill-blanks.passport')).not.toBeInTheDocument();
		expect(page.getByTestId('grades.cell.stu_1.wb1').element().tagName).toBe('INPUT');
	});

	it('supports Passport keyboard fast-path, type-to-filter jump, and strict clipboard column paste', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(new Date('2026-09-08T04:30:00Z'));

		mockUseQuery.mockImplementation(
			createConvexQueryRouter(
				makeDefaultHandlers(
					{
						'esl/grades:getBlockGrades': queryResult({
							gradeDocId: 'grade_comm',
							scheme: 'comm',
							examAnchor: 'Exam 1',
							rows: [],
							blockBehaviorByStudent: {},
							historicalStudents: [],
							updatedAt: 1000
						})
					},
					'Comm'
				)
			)
		);

		render(ClassroomDetailPage);
		await expect.element(page.getByTestId('grades.table')).toBeInTheDocument();

		const searchInput = page.getByTestId('private-workspace.search').element() as HTMLInputElement;

		// Search "alice" -> Enter focuses Alice's Passport cell
		await page.getByTestId('private-workspace.search').fill('alice');
		searchInput.dispatchEvent(
			new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
		);
		const alicePassport = page.getByTestId('grades.cell.stu_3.passport').element() as HTMLElement;
		await vi.waitFor(() => {
			expect(document.activeElement).toBe(alicePassport);
		});

		// 5 -> 50, 0 -> 0, 1 -> 100, Backspace -> null
		for (const [key, expected] of [
			['5', 50],
			['0', 0],
			['1', 100],
			['Backspace', null]
		] as const) {
			alicePassport.dispatchEvent(
				new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
			);
			await vi.waitFor(() => {
				const calls = mockMutation.mock.calls.filter(
					([ref]) =>
						getFunctionName(ref as FunctionReference<'mutation'>) === 'esl/grades:patchGradeCells'
				);
				expect(calls.at(-1)?.[1]).toMatchObject({
					patches: [{ studentId: 'stu_3', colKey: 'passport', value: expected }]
				});
			});
		}

		// Typing letter "b" jumps back to search while focused on Passport cell
		alicePassport.dispatchEvent(
			new KeyboardEvent('keydown', { key: 'b', bubbles: true, cancelable: true })
		);
		await vi.waitFor(() => {
			expect(document.activeElement).toBe(searchInput);
			expect(searchInput.value).toBe('b');
		});

		// Multi-line paste while search is active is blocked
		const bobPassport = page.getByTestId('grades.cell.stu_4.passport').element() as HTMLElement;
		const blockedDt = new DataTransfer();
		blockedDt.setData('text/plain', '100\n50');
		const beforeBlockedCount = mockMutation.mock.calls.length;
		bobPassport.dispatchEvent(
			new ClipboardEvent('paste', { clipboardData: blockedDt, bubbles: true, cancelable: true })
		);
		await expect.element(page.getByTestId('grades.paste-blocked')).toBeInTheDocument();
		expect(mockMutation.mock.calls.length).toBe(beforeBlockedCount);

		// Clear search -> ArrowDown moves to Bob, ArrowUp moves back to Alice
		await page.getByTestId('private-workspace.search').fill('');
		const aliceCell = page.getByTestId('grades.cell.stu_3.passport').element() as HTMLElement;
		const bobCell = page.getByTestId('grades.cell.stu_4.passport').element() as HTMLElement;
		aliceCell.focus();
		aliceCell.dispatchEvent(
			new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true })
		);
		await vi.waitFor(() => {
			expect(document.activeElement).toBe(bobCell);
		});
		bobCell.dispatchEvent(
			new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true })
		);
		await vi.waitFor(() => {
			expect(document.activeElement).toBe(aliceCell);
		});

		// Invalid paste "100\n80" aborts with error and zero mutation
		const invalidDt = new DataTransfer();
		invalidDt.setData('text/plain', '100\n80');
		const beforeInvalidCount = mockMutation.mock.calls.length;
		aliceCell.dispatchEvent(
			new ClipboardEvent('paste', { clipboardData: invalidDt, bubbles: true, cancelable: true })
		);
		await expect.element(page.getByTestId('grades.error')).toBeInTheDocument();
		expect(page.getByTestId('grades.error').element().textContent).toContain('100, 50, 0');
		expect(mockMutation.mock.calls.length).toBe(beforeInvalidCount);

		// Valid paste "100\n50\n0" patches 3 rows atomically (name order: Alice, Bob, Jason L.)
		const validDt = new DataTransfer();
		validDt.setData('text/plain', '100\n50\n0');
		aliceCell.dispatchEvent(
			new ClipboardEvent('paste', { clipboardData: validDt, bubbles: true, cancelable: true })
		);
		await vi.waitFor(() => {
			const calls = mockMutation.mock.calls.filter(
				([ref]) =>
					getFunctionName(ref as FunctionReference<'mutation'>) === 'esl/grades:patchGradeCells'
			);
			expect(calls.at(-1)?.[1]).toMatchObject({
				patches: [
					{ studentId: 'stu_3', colKey: 'passport', value: 100 },
					{ studentId: 'stu_4', colKey: 'passport', value: 50 },
					{ studentId: 'stu_1', colKey: 'passport', value: 0 }
				]
			});
		});
	});

	it('handles Private Violations issue/queue/revoke and History View Class Board callback', async () => {
		mockUseQuery.mockImplementation(createConvexQueryRouter(makeDefaultHandlers()));
		const onVisitDate = vi.fn();

		render(PrivateWorkspaceShell, {
			props: {
				classId: 'class_g8_clil' as Id<'esl_classes'>,
				semesterId: 'sem_1' as Id<'esl_semesters'>,
				todayDate: '2026-09-07',
				students: STUDENTS,
				labelByStudentId: LABEL_MAP,
				canEdit: true,
				isAssignedTeacher: true,
				onVisitDate
			}
		});

		await expect
			.element(page.getByTestId('private-workspace.tab-demerits'))
			.toHaveTextContent('Violations');
		await page.getByTestId('private-workspace.tab-demerits').click();
		await expect
			.element(page.getByTestId('private-demerits.queue-item.stu_3:noBook'))
			.toBeInTheDocument();
		await page.getByTestId('private-demerits.issue.stu_3:noBook').click();
		expect(findMutationCall('esl/classroom:issueDemerit')?.[1]).toMatchObject({
			studentId: 'stu_3',
			trigger: 'noBook',
			incidentDate: '2026-09-07'
		});

		await page.getByTestId('private-demerits.queue-slip.dem_1').click();
		expect(findMutationCall('esl/classroom:setViolationPrintStatus')?.[1]).toMatchObject({
			demeritIds: ['dem_1'],
			action: 'queue'
		});

		await page.getByTestId('private-demerits.revoke.dem_1').click();
		expect(findMutationCall('esl/classroom:revokeDemerit')?.[1]).toMatchObject({
			demeritId: 'dem_1'
		});

		await page.getByTestId('private-demerits.new-violation-btn').click();
		await expect.element(page.getByTestId('create-violation.dialog')).toBeInTheDocument();
		await page.getByTestId('create-violation.student.stu_1').click();
		await page.getByTestId('create-violation.preset.sleep-in-class').click();
		await page.getByTestId('create-violation.submit').click();
		await expect.element(page.getByTestId('create-violation.dialog')).not.toBeInTheDocument();
		expect(findMutationCall('esl/classroom:issueManualViolations')?.[1]).toMatchObject({
			studentIds: ['stu_1'],
			incidentDate: '2026-09-07'
		});

		await page.getByTestId('private-workspace.tab-history').click();
		await page.getByTestId('private-history.view-board').click();
		expect(onVisitDate).toHaveBeenCalledWith('2026-09-07');
	});

	it('lands in Classroom mode 10 minutes before P1 (08:00), Private outside the window, and shows Starting Soon on the hub', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		const p1Workspace = {
			...makeWorkspace(),
			meetings: [{ day: 'Monday' as const, period: 1 }]
		};

		// 07:59 Asia/Taipei (11 min before 08:10 P1) -> lands in Private
		vi.setSystemTime(new Date('2026-09-06T23:59:00Z'));
		mockUseQuery.mockImplementation(
			createConvexQueryRouter(
				makeDefaultHandlers({
					'esl/seating:getWorkspace': queryResult(p1Workspace)
				})
			)
		);
		const beforePrepView = render(ClassroomDetailPage);
		await expect.element(page.getByTestId('private-workspace.root')).toBeInTheDocument();
		beforePrepView.unmount();

		// 08:00 Asia/Taipei (10 min before 08:10 P1) -> lands in Classroom
		vi.setSystemTime(new Date('2026-09-07T00:00:00Z'));
		mockUseQuery.mockImplementation(
			createConvexQueryRouter(
				makeDefaultHandlers({
					'esl/seating:getWorkspace': queryResult(p1Workspace)
				})
			)
		);
		const prepView = render(ClassroomDetailPage);
		await expect.element(page.getByTestId('classroom.live-board')).toBeInTheDocument();
		prepView.unmount();

		// 12:30 Asia/Taipei (same day after P1 ended) -> fresh open lands in Private
		vi.setSystemTime(new Date('2026-09-07T04:30:00Z'));
		mockUseQuery.mockImplementation(
			createConvexQueryRouter(
				makeDefaultHandlers({
					'esl/seating:getWorkspace': queryResult(p1Workspace)
				})
			)
		);
		const afterEndView = render(ClassroomDetailPage);
		await expect.element(page.getByTestId('private-workspace.root')).toBeInTheDocument();
		afterEndView.unmount();

		// Classroom Hub at 08:00 Asia/Taipei with 08:10–09:00 currentClass displays Starting Soon
		vi.setSystemTime(new Date('2026-09-07T00:00:00Z'));
		mockUseQuery.mockImplementation(
			createConvexQueryRouter({
				'esl/classroom:getHubScheduleStatus': queryResult({
					currentClass: {
						classId: 'class_g8_clil',
						className: 'G8 Elementary CLIL',
						room: 'E201',
						period: 1,
						date: '2026-09-07',
						startTime: '08:10',
						endTime: '09:00'
					},
					nextClass: null
				}),
				'esl/seating:listClassroomClasses': queryResult({
					viewerId: 'user_teacher_1',
					isEslAdmin: false,
					classes: []
				})
			})
		);
		render(ClassroomHubPage);
		await expect
			.poll(() => page.getByTestId('esl-classroom.banner-current').element().textContent ?? '')
			.toContain('Starting Soon');
	});

	it('intercepts alphabetical keys and / in Private tabs, commits pending grade edits, supports comma filters, and remembers the last column', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		// Tuesday 2026-09-08 12:30 Asia/Taipei (off-class day -> lands in Private Grades)
		vi.setSystemTime(new Date('2026-09-08T04:30:00Z'));
		mockUseQuery.mockImplementation(
			createConvexQueryRouter(
				makeDefaultHandlers({
					'esl/notes:listByClass': queryResult([])
				})
			)
		);

		render(ClassroomDetailPage);
		await expect.element(page.getByTestId('grades.table')).toBeInTheDocument();

		const searchInput = page.getByTestId('private-workspace.search').element() as HTMLInputElement;
		expect(searchInput.placeholder).toBe('Type names (Amy, Bob)…');

		// Typing an alphabetical key while unfocused focuses search and filters
		document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
		await vi.waitFor(() => {
			expect(document.activeElement).toBe(searchInput);
			expect(searchInput.value).toBe('a');
		});
		await expect
			.poll(
				() => page.getByTestId('grades.table').element().querySelector('tbody')?.textContent ?? ''
			)
			.toContain('Alice');
		await expect
			.poll(
				() => page.getByTestId('grades.table').element().querySelector('tbody')?.textContent ?? ''
			)
			.not.toContain('Bob');

		// Pressing Enter in search focuses the first matching student's cell in column 0 (wb1)
		searchInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
		await vi.waitFor(() => {
			expect(document.activeElement).toBe(page.getByTestId('grades.cell.stu_3.wb1').element());
		});

		// Focus Alice's quiz1 cell, type uncommitted "92", then immediately press "b"
		// -> commits 92 before Alice's row unmounts, focuses search, replaces filter with "b"
		const aliceQuiz1 = page.getByTestId('grades.cell.stu_3.quiz1');
		await aliceQuiz1.fill('92');
		const aliceQuiz1El = aliceQuiz1.element() as HTMLInputElement;
		aliceQuiz1El.focus();
		aliceQuiz1El.dispatchEvent(
			new KeyboardEvent('keydown', { key: 'b', bubbles: true, cancelable: true })
		);

		await vi.waitFor(() => {
			expect(document.activeElement).toBe(searchInput);
			expect(searchInput.value).toBe('b');
			expect(findMutationCall('esl/grades:patchGradeCells')).toBeDefined();
		});
		expect(findMutationCall('esl/grades:patchGradeCells')?.[1]).toMatchObject({
			patches: [{ studentId: 'stu_3', colKey: 'quiz1', value: 92 }]
		});
		await expect
			.poll(
				() => page.getByTestId('grades.table').element().querySelector('tbody')?.textContent ?? ''
			)
			.toContain('Bob');
		await expect
			.poll(
				() => page.getByTestId('grades.table').element().querySelector('tbody')?.textContent ?? ''
			)
			.not.toContain('Alice');

		// Enter returns focus to Bob's quiz1 cell (remembering last-used column)
		searchInput.dispatchEvent(
			new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
		);
		const bobQuiz1El = page.getByTestId('grades.cell.stu_4.quiz1').element() as HTMLInputElement;
		await vi.waitFor(() => {
			expect(document.activeElement).toBe(bobQuiz1El);
		});

		// Modifier combos and IME composition inside a grade cell are NOT intercepted
		bobQuiz1El.dispatchEvent(
			new KeyboardEvent('keydown', { key: 'a', ctrlKey: true, bubbles: true, cancelable: true })
		);
		bobQuiz1El.dispatchEvent(
			new KeyboardEvent('keydown', { key: 'c', metaKey: true, bubbles: true, cancelable: true })
		);
		bobQuiz1El.dispatchEvent(
			new KeyboardEvent('keydown', {
				key: 'a',
				isComposing: true,
				bubbles: true,
				cancelable: true
			})
		);
		expect(document.activeElement).toBe(bobQuiz1El);
		expect(searchInput.value).toBe('b');

		// Escape inside grade cell blurs cell WITHOUT clearing filter; second Escape clears filter
		bobQuiz1El.dispatchEvent(
			new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
		);
		await vi.waitFor(() => {
			expect(document.activeElement).not.toBe(bobQuiz1El);
		});
		expect(searchInput.value).toBe('b');

		document.body.dispatchEvent(
			new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
		);
		await vi.waitFor(() => {
			expect(searchInput.value).toBe('');
		});

		// Comma-separated ASCII and full-width Chinese commas match multiple students
		await page.getByTestId('private-workspace.search').fill('alice, bob');
		await expect
			.poll(
				() => page.getByTestId('grades.table').element().querySelector('tbody')?.textContent ?? ''
			)
			.toContain('Alice');
		await expect
			.poll(
				() => page.getByTestId('grades.table').element().querySelector('tbody')?.textContent ?? ''
			)
			.toContain('Bob');
		await expect
			.poll(
				() => page.getByTestId('grades.table').element().querySelector('tbody')?.textContent ?? ''
			)
			.not.toContain('Jason L.');

		await page.getByTestId('private-workspace.search').fill('陳愛麗，吳鮑伯');
		await expect
			.poll(
				() => page.getByTestId('grades.table').element().querySelector('tbody')?.textContent ?? ''
			)
			.toContain('Alice');
		await expect
			.poll(
				() => page.getByTestId('grades.table').element().querySelector('tbody')?.textContent ?? ''
			)
			.toContain('Bob');
		await expect
			.poll(
				() => page.getByTestId('grades.table').element().querySelector('tbody')?.textContent ?? ''
			)
			.not.toContain('Jason L.');

		// / inside a numeric grade math cell does NOT jump to search (allows division); / outside still focuses and selects search input
		const aliceWb1El = page.getByTestId('grades.cell.stu_3.wb1').element() as HTMLInputElement;
		aliceWb1El.focus();
		aliceWb1El.dispatchEvent(
			new KeyboardEvent('keydown', { key: '/', bubbles: true, cancelable: true })
		);
		expect(document.activeElement).toBe(aliceWb1El);

		document.body.dispatchEvent(
			new KeyboardEvent('keydown', { key: '/', bubbles: true, cancelable: true })
		);
		await vi.waitFor(() => {
			expect(document.activeElement).toBe(searchInput);
			expect(searchInput.selectionStart).toBe(0);
			expect(searchInput.selectionEnd).toBe(searchInput.value.length);
		});

		// Interception works from Semester <select>
		const semesterSelect = page
			.getByTestId('grades.semester-select')
			.element() as HTMLSelectElement;
		semesterSelect.focus();
		semesterSelect.dispatchEvent(
			new KeyboardEvent('keydown', { key: 'j', bubbles: true, cancelable: true })
		);
		await vi.waitFor(() => {
			expect(document.activeElement).toBe(searchInput);
			expect(searchInput.value).toBe('j');
		});

		// Interception works from number inputs (Bell Curve Mean), skipping History textarea and Demerit note
		await page.getByTestId('grades.bell-curve-toggle').click();
		const meanInput = page
			.getByTestId('grades.bell-curve-panel')
			.element()
			.querySelector('input[type="number"]') as HTMLInputElement;
		meanInput.focus();
		meanInput.dispatchEvent(
			new KeyboardEvent('keydown', { key: 'b', bubbles: true, cancelable: true })
		);
		await vi.waitFor(() => {
			expect(document.activeElement).toBe(searchInput);
			expect(searchInput.value).toBe('b');
		});

		// History tab: comma filter works, Attendance <select> intercepts, Lesson note textarea does NOT
		await page.getByTestId('private-workspace.search').fill('alice, bob');
		await page.getByTestId('private-workspace.tab-history').click();
		await expect.element(page.getByTestId('private-history.row.stu_3')).toBeInTheDocument();
		await expect.element(page.getByTestId('private-history.row.stu_4')).toBeInTheDocument();
		await expect.element(page.getByTestId('private-history.row.stu_1')).not.toBeInTheDocument();

		const noteInput = page
			.getByTestId('private-history.note-input')
			.element() as HTMLTextAreaElement;
		noteInput.focus();
		noteInput.dispatchEvent(
			new KeyboardEvent('keydown', { key: 'z', bubbles: true, cancelable: true })
		);
		expect(document.activeElement).toBe(noteInput);
		expect(searchInput.value).toBe('alice, bob');

		const attSelect = page.getByLabelText('Attendance for Alice').element() as HTMLSelectElement;
		attSelect.focus();
		attSelect.dispatchEvent(
			new KeyboardEvent('keydown', { key: 'a', bubbles: true, cancelable: true })
		);
		await vi.waitFor(() => {
			expect(document.activeElement).toBe(searchInput);
			expect(searchInput.value).toBe('a');
		});

		// Demerits tab: comma filter works across queue & ledger, threshold number input intercepts, optional note does NOT
		await page.getByTestId('private-workspace.search').fill('alice, jason');
		await page.getByTestId('private-workspace.tab-demerits').click();
		await expect
			.element(page.getByTestId('private-demerits.queue-item.stu_3:noBook'))
			.toBeInTheDocument();
		await expect.element(page.getByTestId('private-demerits.row.dem_1')).toBeInTheDocument();

		const optionalNote = page
			.getByLabelText('Optional violation note for Alice')
			.element() as HTMLInputElement;
		optionalNote.focus();
		optionalNote.dispatchEvent(
			new KeyboardEvent('keydown', { key: 'x', bubbles: true, cancelable: true })
		);
		expect(document.activeElement).toBe(optionalNote);
		expect(searchInput.value).toBe('alice, jason');

		const thresholdInput = page
			.getByTestId('private-demerits.threshold-m')
			.element() as HTMLInputElement;
		thresholdInput.focus();
		thresholdInput.dispatchEvent(
			new KeyboardEvent('keydown', { key: 'j', bubbles: true, cancelable: true })
		);
		await vi.waitFor(() => {
			expect(document.activeElement).toBe(searchInput);
			expect(searchInput.value).toBe('j');
		});
		await expect
			.element(page.getByTestId('private-demerits.queue-item.stu_3:noBook'))
			.not.toBeInTheDocument();
		await expect.element(page.getByTestId('private-demerits.row.dem_1')).toBeInTheDocument();
	});

	it('supports inline math with live preview, overlay expansion, invalid-Enter focus retention, paste, and letter search jump', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(new Date('2026-09-08T04:30:00Z'));

		mockUseQuery.mockImplementation(
			createConvexQueryRouter(
				makeDefaultHandlers({
					'esl/grades:getBlockGrades': queryResult({
						gradeDocId: 'grade_clil_math',
						scheme: 'clil',
						examAnchor: 'Exam 1',
						rows: [],
						blockBehaviorByStudent: {},
						historicalStudents: [
							{
								_id: 'stu_hist' as Id<'esl_students'>,
								schoolStudentId: '100099',
								englishName: 'Hannah',
								chineseName: '陳漢娜',
								status: 'disabled',
								transferredOut: true
							}
						],
						updatedAt: 1000
					})
				})
			)
		);

		const getPatchCalls = () =>
			mockMutation.mock.calls.filter(
				([ref]) =>
					getFunctionName(ref as FunctionReference<'mutation'>) === 'esl/grades:patchGradeCells'
			);

		const clilView = render(ClassroomDetailPage);
		await expect.element(page.getByTestId('grades.table')).toBeInTheDocument();

		const searchInput = page.getByTestId('private-workspace.search').element() as HTMLInputElement;
		const aliceWb1 = page.getByTestId('grades.cell.stu_3.wb1');
		const aliceWb1El = aliceWb1.element() as HTMLInputElement;
		const bobWb1El = page.getByTestId('grades.cell.stu_4.wb1').element() as HTMLInputElement;

		expect(aliceWb1El.getAttribute('inputmode')).toBe('text');
		expect(aliceWb1El.className).toContain('w-16');

		// Typing math expands input, shows live preview, and keeps / inside the cell
		aliceWb1El.focus();
		await aliceWb1.fill('18/20*100');
		aliceWb1El.dispatchEvent(
			new KeyboardEvent('keydown', { key: '/', bubbles: true, cancelable: true })
		);
		expect(document.activeElement).toBe(aliceWb1El);
		expect(aliceWb1El.className).toContain('w-36');
		await expect.element(page.getByTestId('grades.math-preview')).toHaveTextContent('= 90');

		// Enter commits evaluated number 90 and advances to next row (Bob)
		aliceWb1El.dispatchEvent(
			new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
		);
		await vi.waitFor(() => {
			expect(getPatchCalls().at(-1)?.[1]).toMatchObject({
				patches: [{ studentId: 'stu_3', colKey: 'wb1', value: 90 }]
			});
			expect(document.activeElement).toBe(bobWb1El);
		});
		await expect.element(page.getByTestId('grades.math-preview')).not.toBeInTheDocument();

		// Incomplete expression keeps preview hidden; Enter shows error and keeps focus
		const bobWb1 = page.getByTestId('grades.cell.stu_4.wb1');
		const patchCountBeforeInvalid = getPatchCalls().length;
		await bobWb1.fill('18/');
		await expect.element(page.getByTestId('grades.math-preview')).not.toBeInTheDocument();
		bobWb1El.dispatchEvent(
			new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
		);
		await expect.element(page.getByTestId('grades.error')).toBeInTheDocument();
		expect(bobWb1El.getAttribute('aria-invalid')).toBe('true');
		expect(document.activeElement).toBe(bobWb1El);
		expect(getPatchCalls().length).toBe(patchCountBeforeInvalid);

		// Fixing expression clears invalid state, previews, commits, and advances
		const jasonWb1El = page.getByTestId('grades.cell.stu_1.wb1').element() as HTMLInputElement;
		await bobWb1.fill('18/20*100');
		expect(bobWb1El.getAttribute('aria-invalid')).toBe('false');
		await expect.element(page.getByTestId('grades.math-preview')).toHaveTextContent('= 90');
		bobWb1El.dispatchEvent(
			new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
		);
		await vi.waitFor(() => {
			expect(getPatchCalls().at(-1)?.[1]).toMatchObject({
				patches: [{ studentId: 'stu_4', colKey: 'wb1', value: 90 }]
			});
			expect(document.activeElement).toBe(jasonWb1El);
		});

		// Out-of-range warning and div-by-zero warning; Enter keeps focus; ArrowDown leaves cell invalid; Escape reverts & clears error
		const jasonWb1 = page.getByTestId('grades.cell.stu_1.wb1');
		await jasonWb1.fill('60+50');
		await expect
			.element(page.getByTestId('grades.math-preview'))
			.toHaveTextContent('= 110 · 0–100');
		jasonWb1El.dispatchEvent(
			new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
		);
		expect(document.activeElement).toBe(jasonWb1El);
		await expect.element(jasonWb1).toHaveAttribute('aria-invalid', 'true');

		await jasonWb1.fill('10/0');
		await expect.element(page.getByTestId('grades.math-preview')).toHaveTextContent("Can't ÷ 0");
		jasonWb1El.dispatchEvent(
			new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
		);
		expect(document.activeElement).toBe(jasonWb1El);
		await expect.element(jasonWb1).toHaveAttribute('aria-invalid', 'true');

		const jasonWWb1El = page.getByTestId('grades.cell.stu_2.wb1').element() as HTMLInputElement;
		jasonWb1El.dispatchEvent(
			new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true })
		);
		await vi.waitFor(() => {
			expect(document.activeElement).toBe(jasonWWb1El);
		});
		expect(jasonWb1El.getAttribute('aria-invalid')).toBe('true');

		jasonWb1El.focus();
		jasonWb1El.dispatchEvent(
			new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
		);
		await vi.waitFor(() => {
			expect(jasonWb1El.getAttribute('aria-invalid')).toBe('false');
		});
		await expect.element(page.getByTestId('grades.error')).not.toBeInTheDocument();

		// Transferred/former student numeric cell evaluates math with live preview
		const histWb1 = page.getByTestId('grades.cell.stu_hist.wb1');
		const histWb1El = histWb1.element() as HTMLInputElement;
		expect(histWb1El.getAttribute('inputmode')).toBe('text');
		histWb1El.focus();
		await histWb1.fill('=40+35');
		await expect.element(page.getByTestId('grades.math-preview')).toHaveTextContent('= 75');
		histWb1El.dispatchEvent(
			new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
		);
		await vi.waitFor(() => {
			expect(getPatchCalls().at(-1)?.[1]).toMatchObject({
				patches: [{ studentId: 'stu_hist', colKey: 'wb1', value: 75 }]
			});
		});

		// Multi-line column paste with math commits evaluated numbers
		const mathPasteDt = new DataTransfer();
		mathPasteDt.setData('text/plain', '18/20*100\n=45+40');
		aliceWb1El.dispatchEvent(
			new ClipboardEvent('paste', { clipboardData: mathPasteDt, bubbles: true, cancelable: true })
		);
		await vi.waitFor(() => {
			expect(getPatchCalls().at(-1)?.[1]).toMatchObject({
				patches: [
					{ studentId: 'stu_3', colKey: 'wb1', value: 90 },
					{ studentId: 'stu_4', colKey: 'wb1', value: 85 }
				]
			});
		});

		// Typing an ASCII letter while focused on uncommitted math commits evaluated score and jumps to search
		const aliceQuiz1 = page.getByTestId('grades.cell.stu_3.quiz1');
		const aliceQuiz1El = aliceQuiz1.element() as HTMLInputElement;
		aliceQuiz1El.focus();
		await aliceQuiz1.fill('=40+45');
		aliceQuiz1El.dispatchEvent(
			new KeyboardEvent('keydown', { key: 'b', bubbles: true, cancelable: true })
		);
		await vi.waitFor(() => {
			expect(document.activeElement).toBe(searchInput);
			expect(searchInput.value).toBe('b');
			expect(getPatchCalls().at(-1)?.[1]).toMatchObject({
				patches: [{ studentId: 'stu_3', colKey: 'quiz1', value: 85 }]
			});
		});

		clilView.unmount();

		// Discrete Passport column rejects math pasted into it
		mockUseQuery.mockImplementation(
			createConvexQueryRouter(
				makeDefaultHandlers(
					{
						'esl/grades:getBlockGrades': queryResult({
							gradeDocId: 'grade_comm_math',
							scheme: 'comm',
							examAnchor: 'Exam 1',
							rows: [],
							blockBehaviorByStudent: {},
							historicalStudents: [],
							updatedAt: 1000
						})
					},
					'Comm'
				)
			)
		);
		render(ClassroomDetailPage);
		await expect.element(page.getByTestId('grades.table')).toBeInTheDocument();
		const passportCell = page.getByTestId('grades.cell.stu_3.passport').element() as HTMLElement;
		const badPassportDt = new DataTransfer();
		badPassportDt.setData('text/plain', '50+50');
		const patchCountBeforePassport = getPatchCalls().length;
		passportCell.dispatchEvent(
			new ClipboardEvent('paste', { clipboardData: badPassportDt, bubbles: true, cancelable: true })
		);
		await expect.element(page.getByTestId('grades.error')).toBeInTheDocument();
		expect(page.getByTestId('grades.error').element().textContent).toContain('100, 50, 0');
		expect(getPatchCalls().length).toBe(patchCountBeforePassport);
	});

	it('opens Q/E behavior modals, supports Zhuyin keys, custom temp points, toast discretion, animations, and activity reversal', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		// Monday 2026-09-07 09:15 Asia/Taipei (Period 2: in class)
		vi.setSystemTime(new Date('2026-09-07T01:15:00Z'));

		const sessionWithEvents = {
			_id: 'sess_1',
			classId: 'class_g8_clil',
			semesterId: 'sem_1',
			date: '2026-09-07',
			entries: [
				{ studentId: 'stu_1', schoolStudentId: '100001', att: 'present', plus: 3, minus: 0 }
			],
			behaviorEvents: [
				{
					eventId: 'ev_1',
					opId: 'op_1',
					studentId: 'stu_1',
					schoolStudentId: '100001',
					polarity: 'positive',
					points: 3,
					behaviorId: 'pos-great',
					label: 'Great answer',
					isTemp: false,
					at: Date.parse('2026-09-07T01:12:00Z'),
					by: 'user_teacher_1'
				},
				{
					eventId: 'ev_2',
					opId: 'op_2',
					studentId: 'stu_1',
					schoolStudentId: '100001',
					polarity: 'negative',
					points: 1,
					label: 'Chatting / Talking',
					isTemp: false,
					at: Date.parse('2026-09-07T01:13:00Z'),
					by: 'user_teacher_1',
					reversedAt: Date.parse('2026-09-07T01:14:00Z'),
					reversedBy: 'user_teacher_1'
				}
			],
			updatedAt: 1000,
			updatedBy: 'user_teacher_1'
		};

		const behaviorSetsSpy = vi.fn(() =>
			queryResult({
				classes: [
					{
						classId: 'class_g8_clil',
						name: 'G8 Elementary CLIL',
						type: 'CLIL',
						cohortYear: '2026-2027',
						status: 'active',
						canEditTarget: true,
						hasCustomBehaviors: false,
						behaviors: cloneDefaultClassroomBehaviors(),
						hasCustomRewards: false,
						rewards: cloneDefaultClassroomRewards()
					},
					{
						classId: 'class_g8_comm',
						name: 'G8 Elementary Comm',
						type: 'Comm',
						cohortYear: '2026-2027',
						status: 'active',
						canEditTarget: true,
						hasCustomBehaviors: true,
						behaviors: cloneDefaultClassroomBehaviors(),
						hasCustomRewards: false,
						rewards: cloneDefaultClassroomRewards()
					}
				]
			})
		);

		mockUseQuery.mockImplementation(
			createConvexQueryRouter(
				makeDefaultHandlers({
					'esl/classroom:getSession': queryResult(sessionWithEvents),
					'esl/classroom:listClassBehaviorSets': behaviorSetsSpy
				})
			)
		);

		const view = render(ClassroomDetailPage);
		await expect.element(page.getByTestId('classroom.live-board')).toBeInTheDocument();

		// Select Jason L. and press Q -> modal opens -> press physical KeyG with Zhuyin IME key 'ㄕ'
		await page.getByTestId('seat-cell.0.0').getByRole('button').click();
		window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyQ', key: 'ㄆ', bubbles: true }));
		await expect.element(page.getByTestId('classroom.behavior-modal')).toBeInTheDocument();
		await expect
			.element(page.getByTestId('classroom.behavior-modal'))
			.toHaveAttribute('data-polarity', 'positive');
		window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyG', key: 'ㄕ', bubbles: true }));

		await vi.waitFor(() => {
			expect(findMutationCall('esl/classroom:awardBehavior')).toBeDefined();
		});
		expect(findMutationCall('esl/classroom:awardBehavior')?.[1]).toMatchObject({
			studentIds: ['stu_1'],
			polarity: 'positive',
			points: 3,
			behaviorId: 'pos-great',
			label: 'Great answer',
			isTemp: false
		});
		await expect.element(page.getByTestId('classroom.behavior-modal')).not.toBeInTheDocument();
		await expect.element(page.getByTestId('classroom.award-toast')).toBeInTheDocument();
		await expect.element(page.getByTestId('seat-pop.stu_1')).toBeInTheDocument();

		// Custom / temp award via Space -> points -> Enter (blank reason defaults) & auto-clears selection
		mockMutation.mockClear();
		await page.getByTestId('seat-cell.0.0').getByRole('button').click();
		window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Equal', bubbles: true }));
		await expect.element(page.getByTestId('classroom.behavior-modal')).toBeInTheDocument();
		window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', bubbles: true }));
		await page.getByTestId('classroom.behavior-custom.points').fill('5');
		await page.getByTestId('classroom.behavior-custom.submit').click();
		await vi.waitFor(() => {
			expect(findMutationCall('esl/classroom:awardBehavior')).toBeDefined();
		});
		expect(findMutationCall('esl/classroom:awardBehavior')?.[1]).toMatchObject({
			polarity: 'positive',
			points: 5,
			isTemp: true,
			label: 'Custom bonus'
		});
		await expect
			.element(page.getByTestId('seat-cell.0.0').getByRole('button'))
			.toHaveAttribute('aria-pressed', 'false');

		// Redeem (R) modal blocks unaffordable reward (45 pts for stu_1 with 30 pts) and allows affordable (15 pts)
		mockMutation.mockClear();
		await page.getByTestId('seat-cell.0.0').getByRole('button').click();
		window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyR', bubbles: true }));
		await expect.element(page.getByTestId('classroom.redeem-modal')).toBeInTheDocument();
		await expect.element(page.getByTestId('classroom.reward-option.rew-seats')).toBeDisabled();
		await page.getByTestId('classroom.reward-option.rew-song').click();
		await vi.waitFor(() => {
			expect(findMutationCall('esl/classroom:redeemReward')).toBeDefined();
		});
		expect(findMutationCall('esl/classroom:redeemReward')?.[1]).toMatchObject({
			studentIds: ['stu_1'],
			points: 15,
			rewardId: 'rew-song',
			label: 'Play a song'
		});

		// Recent Activity shows active & reversed events and reverses ev_1 out of order
		await page.getByTestId('classroom.activity-toggle').click();
		await expect.element(page.getByTestId('classroom.activity-dialog')).toBeInTheDocument();
		await expect
			.poll(() => page.getByTestId('classroom.activity-dialog').element().textContent ?? '')
			.toContain('Reversed');
		await page.getByTestId('classroom.activity.reverse.ev_1').click();
		await vi.waitFor(() => {
			expect(findMutationCall('esl/classroom:reverseBehaviorEvent')).toBeDefined();
		});
		expect(findMutationCall('esl/classroom:reverseBehaviorEvent')?.[1]).toMatchObject({
			eventId: 'ev_1'
		});
		window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', bubbles: true }));

		// Gear Class Setup dialog: 4 tabs (Positive, Negative, Rewards, Shortcuts), load/copy behaviors
		await page.getByTestId('classroom.settings-open').click();
		await expect.element(page.getByTestId('classroom.setup-dialog')).toBeInTheDocument();
		await expect.element(page.getByTestId('classroom.setup.tab-positive')).toBeInTheDocument();
		await expect.element(page.getByTestId('classroom.setup.tab-negative')).toBeInTheDocument();
		await expect.element(page.getByTestId('classroom.setup.tab-rewards')).toBeInTheDocument();
		await expect.element(page.getByTestId('classroom.setup.tab-shortcuts')).toBeInTheDocument();
		expect(behaviorSetsSpy).toHaveBeenCalledWith({ classId: 'class_g8_clil' });
		await page
			.getByTestId('classroom.behavior-transport.import-select')
			.selectOptions('class_g8_comm');
		await page.getByTestId('classroom.behavior-transport.load').click();
		await page.getByTestId('classroom.behavior-transport.target.class_g8_comm').click();
		await page.getByTestId('classroom.behavior-transport.copy').click();
		await vi.waitFor(() => {
			expect(findMutationCall('esl/classroom:copyClassBehaviors')).toBeDefined();
		});
		expect(findMutationCall('esl/classroom:copyClassBehaviors')?.[1]).toMatchObject({
			sourceClassId: 'class_g8_clil',
			targetClassIds: ['class_g8_comm']
		});
		window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', bubbles: true }));
		view.unmount();

		// Projector Visibility card and Disruptors eye toggle are removed; negative awards always show details even with legacy false setting
		mockMutation.mockClear();
		mockUseQuery.mockImplementation(
			createConvexQueryRouter(
				makeDefaultHandlers({
					'esl/classroom:getSettings': queryResult({
						thresholdM: 3,
						thresholdW: 3,
						demeritPointCap: 3,
						showDisruptorsOnProjector: false,
						showMissBadgesOnProjector: false,
						behaviors: cloneDefaultClassroomBehaviors(),
						hasCustomBehaviors: false
					})
				})
			)
		);
		render(ClassroomDetailPage);
		await expect
			.element(page.getByTestId('classroom.projector-visibility'))
			.not.toBeInTheDocument();
		await expect.element(page.getByTestId('classroom.disruptors-eye')).not.toBeInTheDocument();
		await page.getByTestId('seat-cell.0.0').getByRole('button').click();
		window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyE', bubbles: true }));
		await expect
			.element(page.getByTestId('classroom.behavior-modal'))
			.toHaveAttribute('data-polarity', 'negative');
		window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyC', bubbles: true }));
		await vi.waitFor(() => {
			expect(page.getByTestId('classroom.award-toast').element().textContent ?? '').toContain(
				'Jason L. −1'
			);
		});
		expect(page.getByTestId('classroom.award-toast').element().textContent ?? '').not.toContain(
			'Score updated'
		);
		expect(findMutationCall('esl/classroom:awardBehavior')?.[1]).toMatchObject({
			polarity: 'negative',
			label: 'Chatting / Talking'
		});
	});

	it('defaults off-class Live Board and Private History to last class date and awards/reverses in History', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		// Tuesday 2026-09-08 12:30 Asia/Taipei (class meets Mon P2 -> last class is Mon 2026-09-07)
		vi.setSystemTime(new Date('2026-09-08T04:30:00Z'));

		const sessionWithEvent = {
			_id: 'sess_1',
			classId: 'class_g8_clil',
			semesterId: 'sem_1',
			date: '2026-09-07',
			entries: [
				{ studentId: 'stu_3', schoolStudentId: '100003', att: 'present', plus: 2, minus: 0 }
			],
			behaviorEvents: [
				{
					eventId: 'hist_ev_1',
					opId: 'hist_op_1',
					studentId: 'stu_3',
					schoolStudentId: '100003',
					polarity: 'positive',
					points: 2,
					behaviorId: 'pos-active',
					label: 'Active participation',
					isTemp: false,
					at: Date.parse('2026-09-07T01:12:00Z'),
					by: 'user_teacher_1'
				}
			],
			updatedAt: 1000,
			updatedBy: 'user_teacher_1'
		};

		mockUseQuery.mockImplementation(
			createConvexQueryRouter(
				makeDefaultHandlers({
					'esl/classroom:getSession': queryResult(sessionWithEvent)
				})
			)
		);

		render(ClassroomDetailPage);
		// Off-class auto-lands in Private; History defaults to Last class (Sep. 7)
		await page.getByTestId('private-workspace.tab-history').click();
		await expect
			.element(page.getByTestId('private-history.date-2026-09-07'))
			.toHaveAttribute('aria-pressed', 'true');
		await expect
			.poll(() => page.getByTestId('private-history.date-2026-09-07').element().textContent ?? '')
			.toContain('Last class (Sep. 7)');

		// Expand Alice's behavior event and reverse it
		await page.getByTestId('private-history.expand.stu_3').click();
		await expect.element(page.getByTestId('private-history.event.hist_ev_1')).toBeInTheDocument();
		await page.getByTestId('private-history.reverse.hist_ev_1').click();
		await vi.waitFor(() => {
			expect(findMutationCall('esl/classroom:reverseBehaviorEvent')).toBeDefined();
		});

		// Add positive behavior via modal in History
		await page.getByTestId('private-history.add-pos.stu_3').click();
		await expect.element(page.getByTestId('classroom.behavior-modal')).toBeInTheDocument();
		await page.getByTestId('classroom.behavior-option.pos-teamwork').click();
		await vi.waitFor(() => {
			expect(findMutationCall('esl/classroom:awardBehavior')).toBeDefined();
		});
		expect(findMutationCall('esl/classroom:awardBehavior')?.[1]).toMatchObject({
			date: '2026-09-07',
			studentIds: ['stu_3'],
			points: 2,
			label: 'Teamwork'
		});

		// Switch to Live Board -> defaulted to last class with off-class banner and Switch to Today
		await page.getByTestId('seating.mode-classroom').click();
		await expect.element(page.getByTestId('classroom.past-banner')).toBeInTheDocument();
		await expect
			.poll(() => page.getByTestId('classroom.past-banner').element().textContent ?? '')
			.toContain('Outside class time · Showing last class (Sep. 7)');
		await page.getByTestId('classroom.return-today').click();
		await expect.element(page.getByTestId('classroom.past-banner')).not.toBeInTheDocument();
	});

	it('supports always-on paint-stroke drag select (ignoring right-click) and wires Group Presets + Group Seat Chart + Regular/Group toggle', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(new Date('2026-09-07T01:15:00Z'));

		const sessionWithGroupSeats = {
			_id: 'sess_1',
			classId: 'class_g8_clil',
			semesterId: 'sem_1',
			date: '2026-09-07',
			entries: [
				{ studentId: 'stu_1', schoolStudentId: '100001', att: 'present', plus: 3, minus: 0 },
				{ studentId: 'stu_3', schoolStudentId: '100003', att: 'present', plus: 1, minus: 0 }
			],
			groups: {
				kind: 'pairs' as const,
				teams: [
					{ id: 't1', name: 'Team 1', color: '#059669', studentIds: ['stu_1', 'stu_3'] },
					{ id: 't2', name: 'Team 2', color: '#2563eb', studentIds: ['stu_4'] }
				],
				seats: [
					{ seatId: 'r0c0', studentId: 'stu_1', x: 0, y: 0 },
					{ seatId: 'r0c1', studentId: 'stu_3', x: 1, y: 0 },
					{ seatId: 'r0c2', studentId: 'stu_4', x: 2, y: 0 }
				]
			},
			updatedAt: 1000,
			updatedBy: 'user_teacher_1'
		};

		mockUseQuery.mockImplementation(
			createConvexQueryRouter(
				makeDefaultHandlers({
					'esl/classroom:getSession': queryResult(sessionWithGroupSeats),
					'esl/classroom:listGroupPresets': queryResult([
						{
							_id: 'preset_1',
							classId: 'class_g8_clil',
							name: 'Speaking Pairs',
							kind: 'pairs',
							teams: sessionWithGroupSeats.groups.teams,
							seats: sessionWithGroupSeats.groups.seats,
							createdAt: 100,
							updatedAt: 200
						}
					])
				})
			)
		);

		render(ClassroomDetailPage);
		await expect.element(page.getByTestId('classroom.live-board')).toBeInTheDocument();

		// Always-on paint-stroke drag select: left pointerdown on seat 0,0 -> pointermove over seat 0,1 selects both
		const seat00 = page.getByTestId('seat-cell.0.0').getByRole('button').element();
		const seat01 = page.getByTestId('seat-cell.0.1').getByRole('button').element();
		const seat02 = page.getByTestId('seat-cell.0.2').getByRole('button').element();
		const seat01Rect = seat01.getBoundingClientRect();
		seat00.dispatchEvent(new PointerEvent('pointerdown', { button: 0, bubbles: true }));
		page
			.getByTestId('seat-grid.classroom')
			.element()
			.dispatchEvent(
				new PointerEvent('pointermove', {
					clientX: seat01Rect.left + seat01Rect.width / 2,
					clientY: seat01Rect.top + seat01Rect.height / 2,
					bubbles: true
				})
			);
		window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
		await expect
			.element(page.getByTestId('seat-cell.0.0').getByRole('button'))
			.toHaveAttribute('aria-pressed', 'true');
		await expect
			.element(page.getByTestId('seat-cell.0.1').getByRole('button'))
			.toHaveAttribute('aria-pressed', 'true');

		// Right-click pointerdown does not toggle selection
		seat02.dispatchEvent(new PointerEvent('pointerdown', { button: 2, bubbles: true }));
		window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
		await expect
			.element(page.getByTestId('seat-cell.0.2').getByRole('button'))
			.toHaveAttribute('aria-pressed', 'false');

		// 1-click Regular | Group toggle switches seating modes cleanly on the Live Board
		await expect.element(page.getByTestId('classroom.seat-mode-toggle')).toBeInTheDocument();
		await page.getByTestId('classroom.seat-mode.group').click();
		await expect
			.element(page.getByTestId('seat-grid.classroom'))
			.toHaveAttribute('data-seat-mode', 'group');

		// Opening Group Maker while Live Board is in Group mode defaults to Clustered AND preserves true regular seats
		await page.getByTestId('classroom.tool.groups').click();
		await expect.element(page.getByTestId('classroom.groups-overlay')).toBeInTheDocument();
		await expect
			.element(page.getByTestId('classroom.groups.seat-chart'))
			.toHaveAttribute('data-chart-mode', 'clustered');
		await page.getByTestId('classroom.groups.chart-mode-regular').click();
		await expect
			.poll(() => page.getByTestId('groups.seat.0.1').element().textContent ?? '')
			.toContain('Jason W.');
		await page.getByTestId('classroom.groups.chart-mode-clustered').click();
		await page.getByRole('button', { name: 'Close group maker' }).click();
		await expect.element(page.getByTestId('classroom.groups-overlay')).not.toBeInTheDocument();

		await page.getByTestId('classroom.seat-mode.regular').click();
		await expect
			.element(page.getByTestId('seat-grid.classroom'))
			.toHaveAttribute('data-seat-mode', 'regular');

		// Group Maker: load preset, save new preset, inspect Group Seat Chart + 180° Student view, save as seating plan, and apply to Today's Board
		await page.getByTestId('classroom.tool.groups').click();
		await expect.element(page.getByTestId('classroom.groups-overlay')).toBeInTheDocument();
		await page.getByTestId('classroom.groups.preset-select').selectOptions('preset_1');
		await page.getByTestId('classroom.groups.preset-name').fill('Exam Review Teams');
		await page.getByTestId('classroom.groups.preset-save').click();
		await vi.waitFor(() => {
			expect(findMutationCall('esl/classroom:saveGroupPreset')).toBeDefined();
		});

		await page.getByTestId('classroom.groups.tab-seats').click();
		await expect.element(page.getByTestId('classroom.groups.seat-chart-view')).toBeInTheDocument();
		await page.getByTestId('classroom.groups.save-seating-plan').click();
		await page.getByTestId('classroom.groups.plan-name-input').fill('Group Plan A');
		await page.getByTestId('classroom.groups.plan-name-confirm').click();
		await vi.waitFor(() => {
			expect(findMutationCall('esl/seating:createChart')).toBeDefined();
		});
		expect(findMutationCall('esl/seating:createChart')?.[1]).toMatchObject({
			classId: 'class_g8_clil',
			name: 'Group Plan A',
			setActive: false
		});

		await page.getByTestId('classroom.groups.use-today-board').click();
		await expect.element(page.getByTestId('classroom.groups-overlay')).not.toBeInTheDocument();
		await expect
			.element(page.getByTestId('seat-grid.classroom'))
			.toHaveAttribute('data-seat-mode', 'group');
	});

	it('supports 3D/Grid toggle persistence, teacher character swap, redeem unlock flow (cancel free + atomic confirm), and random picker portrait', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(new Date('2026-09-07T01:15:00Z'));
		mockUseQuery.mockImplementation(createConvexQueryRouter(makeDefaultHandlers()));

		render(ClassroomDetailPage);
		await expect.element(page.getByTestId('classroom.live-board')).toBeInTheDocument();
		await expect
			.element(page.getByTestId('classroom.view-mode.3d'))
			.toHaveAttribute('aria-pressed', 'true');

		// Switch 3D -> Grid persists preference
		await page.getByTestId('classroom.view-mode.grid').click();
		await expect
			.element(page.getByTestId('classroom.view-mode.grid'))
			.toHaveAttribute('aria-pressed', 'true');
		await vi.waitFor(() => {
			expect(findMutationCall('esl/classroom:saveClassroomViewMode')?.[1]).toMatchObject({
				classroomViewMode: 'grid'
			});
		});

		// Select 2 students -> Redeem "Change character" requires exactly 1 student
		await page.getByTestId('seat-cell.0.0').getByRole('button').click();
		await page.getByTestId('seat-cell.0.2').getByRole('button').click();
		await page.getByTestId('classroom.action.redeem').click();
		await expect.element(page.getByTestId('classroom.reward-option.rew-character')).toBeDisabled();
		await expect
			.poll(
				() => page.getByTestId('classroom.reward-option.rew-character').element().textContent ?? ''
			)
			.toContain('Select 1 student');
		window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', bubbles: true }));

		// Deselect stu_3 so only stu_1 (30 pts) is selected -> open Character Picker in free teacher mode
		await page.getByTestId('seat-cell.0.2').getByRole('button').click();
		await page.getByTestId('classroom.change-character').click();
		await expect.element(page.getByTestId('classroom.character-picker')).toBeInTheDocument();
		await expect
			.element(page.getByTestId('classroom.character-picker.preview-stage'))
			.toBeInTheDocument();
		// Move pointer off the character grid (it rests where the dock button was) so initial hover doesn't swap the preview from Cat
		await page.getByTestId('classroom.character-picker.preview-stage').hover();
		await expect
			.element(page.getByTestId('classroom.character-picker.preview-name'))
			.toHaveTextContent('Cat');
		await page.getByTestId('classroom.character-option.panda').click();
		await expect
			.element(page.getByTestId('classroom.character-picker.preview-name'))
			.toHaveTextContent('Panda');
		await page.getByTestId('classroom.character-picker.confirm').click();
		await vi.waitFor(() => {
			expect(findMutationCall('esl/classroom:setStudentCharacter')?.[1]).toMatchObject({
				classId: 'class_g8_clil',
				studentId: 'stu_1',
				characterId: 'panda',
				allowSwap: true
			});
		});

		// Redeem "Change character": cancel costs 0 pts
		mockMutation.mockClear();
		await page.getByTestId('classroom.action.redeem').click();
		await page.getByTestId('classroom.reward-option.rew-character').click();
		await expect.element(page.getByTestId('classroom.character-picker')).toBeInTheDocument();
		// Owned character (panda owned by Alice) is disabled in redeem mode
		await expect.element(page.getByTestId('classroom.character-option.panda')).toBeDisabled();
		await page.getByTestId('classroom.character-picker.cancel').click();
		expect(calledMutationNames()).not.toContain('esl/classroom:redeemCharacterChange');

		// Redeem "Unlock Mini Knight" (30 pts, affordable by stu_1) commits atomic mutation
		await page.getByTestId('classroom.action.redeem').click();
		await page.getByTestId('classroom.reward-option.rew-character').click();
		await page.getByTestId('classroom.character-picker.tab.hero').click();
		await page.getByTestId('classroom.character-option.mini_knight').click();
		await expect
			.element(page.getByTestId('classroom.character-picker.preview-name'))
			.toHaveTextContent('Mini Knight');
		await page.getByTestId('classroom.character-picker.confirm').click();
		await vi.waitFor(() => {
			expect(findMutationCall('esl/classroom:redeemCharacterChange')?.[1]).toMatchObject({
				studentId: 'stu_1',
				characterId: 'mini_knight',
				points: 30,
				label: 'Unlock Mini Knight'
			});
		});

		// Random Picker displays the picked student's character portrait
		await page.getByTestId('classroom.tool.picker').click();
		await vi.waitFor(() => {
			expect(page.getByTestId('classroom.picker.portrait').element()).toBeTruthy();
		});
		const portraitSrc =
			page.getByTestId('classroom.picker.portrait').element().getAttribute('src') ?? '';
		expect(portraitSrc).toMatch(/^\/classroom\/thumbnails\/.+\.webp$/);
	});

	it('caps Top Performers & Disruptors at 5 using today session points and fits classroom + dock cleanly on iPad viewports', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(new Date('2026-09-07T01:15:00Z'));

		const manyStudents: SeatingStudent[] = Array.from({ length: 12 }, (_, idx) => ({
			_id: `stu_${idx + 1}` as Id<'esl_students'>,
			englishName: `Student${String(idx + 1).padStart(2, '0')} Lee`,
			chineseName: `生${idx + 1}`,
			schoolStudentId: `1000${String(idx + 1).padStart(2, '0')}`,
			status: 'active' as const
		}));

		const manySeats = manyStudents.map((student, idx) => ({
			seatId: `r${Math.floor(idx / 6)}c${idx % 6}`,
			studentId: student._id,
			x: idx % 6,
			y: Math.floor(idx / 6)
		}));

		const sessionEntries = [
			...manyStudents.slice(0, 6).map((s, i) => ({
				studentId: s._id,
				schoolStudentId: s.schoolStudentId,
				att: 'present' as const,
				plus: 6 - i,
				minus: 0
			})),
			...manyStudents.slice(6).map((s, i) => ({
				studentId: s._id,
				schoolStudentId: s.schoolStudentId,
				att: 'present' as const,
				plus: 0,
				minus: 6 - i
			}))
		];

		// Semester balance puts Student12 highest overall, verifying today's session points drive Top Performers
		const balances = Object.fromEntries(
			manyStudents.map((s, i) => [
				s._id,
				{ earned: i === 11 ? 99 : 5, spent: 0, spendable: i === 11 ? 99 : 5 }
			])
		);

		const makeWideHandlers = () =>
			makeDefaultHandlers({
				'esl/seating:getWorkspace': queryResult({
					...makeWorkspace(),
					students: manyStudents,
					charts: [
						{
							_id: 'chart_wide',
							classId: 'class_g8_clil',
							name: 'Wide Plan',
							isActive: true,
							layout: { kind: 'grid', cols: 6, rows: 2 },
							seats: manySeats,
							updatedAt: 100
						}
					]
				}),
				'esl/classroom:getSession': queryResult({
					_id: 'sess_wide',
					classId: 'class_g8_clil',
					semesterId: 'sem_1',
					date: '2026-09-07',
					entries: sessionEntries,
					updatedAt: 1000,
					updatedBy: 'user_teacher_1'
				}),
				'esl/classroom:getSemesterBalances': queryResult(balances)
			});

		// iPad landscape (1024x768): rail open & ~192px wide; stage + dock fit within viewport height
		await page.viewport(1024, 768);
		mockUseQuery.mockImplementation(createConvexQueryRouter(makeWideHandlers()));
		const landscape = render(ClassroomDetailPage);
		await expect.element(page.getByTestId('classroom.rail')).toBeInTheDocument();
		await expect.element(page.getByTestId('classroom.top-performers')).toBeInTheDocument();

		const topItems = page.getByTestId('classroom.top-performers').element().querySelectorAll('li');
		const negItems = page.getByTestId('classroom.top-disruptors').element().querySelectorAll('li');
		expect(topItems).toHaveLength(5);
		expect(negItems).toHaveLength(5);
		expect(page.getByTestId('classroom.top-performers').element().textContent ?? '').not.toContain(
			'Student12'
		);

		const railWidth = page.getByTestId('classroom.rail').element().getBoundingClientRect().width;
		expect(railWidth).toBeLessThanOrEqual(200);
		expect(railWidth).toBeGreaterThanOrEqual(180);

		const landscapeDock = page.getByTestId('classroom.dock').element().getBoundingClientRect();
		const landscapeGrid = page.getByTestId('seat-grid.classroom').element().getBoundingClientRect();
		expect(landscapeGrid.bottom).toBeLessThanOrEqual(landscapeDock.top + 12);
		expect(landscapeDock.bottom).toBeLessThanOrEqual(window.innerHeight - 106);
		landscape.unmount();

		// iPad portrait (768x1024): rail defaults closed, opening it overlays without pushing dock below viewport
		await page.viewport(768, 1024);
		const portrait = render(ClassroomDetailPage);
		await expect.element(page.getByTestId('classroom.live-board')).toBeInTheDocument();
		await expect.element(page.getByTestId('classroom.rail')).not.toBeInTheDocument();
		const portraitDockBefore = page.getByTestId('classroom.dock').element().getBoundingClientRect();
		expect(portraitDockBefore.bottom).toBeLessThanOrEqual(window.innerHeight - 106);

		await page.getByTestId('classroom.rail-toggle').click();
		await expect.element(page.getByTestId('classroom.rail')).toBeInTheDocument();
		const portraitDockAfter = page.getByTestId('classroom.dock').element().getBoundingClientRect();
		expect(portraitDockAfter.bottom).toBeLessThanOrEqual(window.innerHeight - 106);
		portrait.unmount();
	});

	it('supports presenter fullscreen toggle, customizable double-tap quick award, clickable rail/team selection, empty-stage clear, returning badge, and dock selection controls', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(new Date('2026-09-07T01:15:00Z'));

		const sessionWithGroupSeats = {
			_id: 'sess_ux',
			classId: 'class_g8_clil',
			semesterId: 'sem_1',
			date: '2026-09-07',
			entries: [
				{ studentId: 'stu_1', schoolStudentId: '100001', att: 'present', plus: 3, minus: 0 },
				{ studentId: 'stu_2', schoolStudentId: '100002', att: 'absent', plus: 0, minus: 2 },
				{ studentId: 'stu_3', schoolStudentId: '100003', att: 'present', plus: 1, minus: 0 },
				{ studentId: 'stu_4', schoolStudentId: '100004', att: 'present', plus: 0, minus: 0 }
			],
			groups: {
				kind: 'pairs' as const,
				teams: [
					{ id: 't1', name: 'Team 1', color: '#059669', studentIds: ['stu_1', 'stu_2', 'stu_3'] },
					{ id: 't2', name: 'Team 2', color: '#2563eb', studentIds: ['stu_4'] }
				],
				seats: [
					{ seatId: 'r0c0', studentId: 'stu_1', x: 0, y: 0 },
					{ seatId: 'r0c1', studentId: 'stu_2', x: 1, y: 0 },
					{ seatId: 'r0c2', studentId: 'stu_3', x: 2, y: 0 },
					{ seatId: 'r0c3', studentId: 'stu_4', x: 3, y: 0 }
				]
			},
			updatedAt: 1000,
			updatedBy: 'user_teacher_1'
		};

		// 1. Default double-tap ('pos-active'), Presenter toggle, clickable rail, team bar, empty-stage clear, returning badge, dock selection pills
		mockUseQuery.mockImplementation(
			createConvexQueryRouter(
				makeDefaultHandlers({
					'esl/classroom:getSession': queryResult(sessionWithGroupSeats)
				})
			)
		);
		const view1 = render(ClassroomDetailPage);
		await expect.element(page.getByTestId('classroom.live-board')).toBeInTheDocument();

		// Consolidated selection controls live inside classroom.dock
		const dockEl = page.getByTestId('classroom.dock').element();
		expect(dockEl.contains(page.getByTestId('classroom.select-all').element())).toBe(true);
		expect(dockEl.contains(page.getByTestId('classroom.clear-selection').element())).toBe(true);
		expect(dockEl.contains(page.getByTestId('classroom.selection-count').element())).toBe(true);

		// Returning-from-absence cue: stu_4 was absent last class and is present today
		await expect.element(page.getByTestId('seat-returning.stu_4')).toBeInTheDocument();
		await expect.element(page.getByTestId('seat-returning.stu_1')).not.toBeInTheDocument();

		// Presenter / Fullscreen toggle sets data-presenter-mode="true" and toggles back
		const wrapper = page.getByTestId('classroom.live-board').element().parentElement;
		expect(wrapper?.getAttribute('data-presenter-mode')).toBe('false');
		await page.getByTestId('classroom.presenter-toggle').click();
		expect(wrapper?.getAttribute('data-presenter-mode')).toBe('true');
		await page.getByTestId('classroom.presenter-toggle').click();
		expect(wrapper?.getAttribute('data-presenter-mode')).toBe('false');

		// Clickable rail names toggle seat selection
		await page.getByTestId('classroom.rail.top-performer.stu_1').click();
		await page.getByTestId('classroom.rail.disruptor.stu_2').click();
		await page.getByTestId('classroom.rail.absent-last.stu_4').click();
		await expect
			.element(page.getByTestId('seat-cell.0.0').getByRole('button'))
			.toHaveAttribute('aria-pressed', 'true');
		await expect
			.element(page.getByTestId('seat-cell.0.1').getByRole('button'))
			.toHaveAttribute('aria-pressed', 'true');
		await expect
			.element(page.getByTestId('seat-cell.0.3').getByRole('button'))
			.toHaveAttribute('aria-pressed', 'true');

		// Tap empty stage space clears selection
		page
			.getByTestId('seat-grid.classroom')
			.element()
			.dispatchEvent(new PointerEvent('pointerdown', { button: 0, bubbles: true }));
		await expect
			.element(page.getByTestId('seat-cell.0.0').getByRole('button'))
			.toHaveAttribute('aria-pressed', 'false');
		await expect
			.element(page.getByTestId('seat-cell.0.3').getByRole('button'))
			.toHaveAttribute('aria-pressed', 'false');

		// Group mode team quick-select bar selects only non-absent members of Team 1
		await page.getByTestId('classroom.seat-mode.group').click();
		await expect.element(page.getByTestId('classroom.team-select-bar')).toBeInTheDocument();
		await page.getByTestId('classroom.team-select.t1').click();
		await expect
			.element(page.getByTestId('seat-cell.0.0').getByRole('button'))
			.toHaveAttribute('aria-pressed', 'true');
		await expect
			.element(page.getByTestId('seat-cell.0.1').getByRole('button'))
			.toHaveAttribute('aria-pressed', 'false');
		await expect
			.element(page.getByTestId('seat-cell.0.2').getByRole('button'))
			.toHaveAttribute('aria-pressed', 'true');
		await page.getByTestId('classroom.team-select.t1').click();
		await expect
			.element(page.getByTestId('seat-cell.0.0').getByRole('button'))
			.toHaveAttribute('aria-pressed', 'false');

		// Double-tapping seat 0,0 awards default 'pos-active' (Active participation, +2) and leaves seat unselected
		mockMutation.mockClear();
		const seat00Btn = page.getByTestId('seat-cell.0.0').getByRole('button').element();
		seat00Btn.dispatchEvent(new PointerEvent('pointerdown', { button: 0, bubbles: true }));
		window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
		seat00Btn.dispatchEvent(new PointerEvent('pointerdown', { button: 0, bubbles: true }));
		window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
		await vi.waitFor(() => {
			expect(findMutationCall('esl/classroom:awardBehavior')).toBeDefined();
		});
		expect(findMutationCall('esl/classroom:awardBehavior')?.[1]).toMatchObject({
			studentIds: ['stu_1'],
			polarity: 'positive',
			points: 2,
			behaviorId: 'pos-active',
			label: 'Active participation',
			isTemp: false
		});
		await expect
			.element(page.getByTestId('seat-cell.0.0').getByRole('button'))
			.toHaveAttribute('aria-pressed', 'false');

		// Appointing a different double-tap behavior via Class Setup saves via saveDoubleTapBehavior
		mockMutation.mockClear();
		await page.getByTestId('classroom.settings-open').click();
		await expect.element(page.getByTestId('classroom.setup.double-tap-select')).toBeInTheDocument();
		await page.getByTestId('classroom.setup.double-tap-select').selectOptions('pos-great');
		await page.getByRole('button', { name: 'Save' }).click();
		await vi.waitFor(() => {
			expect(findMutationCall('esl/classroom:saveDoubleTapBehavior')).toBeDefined();
		});
		expect(findMutationCall('esl/classroom:saveDoubleTapBehavior')?.[1]).toMatchObject({
			classId: 'class_g8_clil',
			behaviorId: 'pos-great'
		});
		view1.unmount();

		// 2. With custom doubleTapBehaviorId 'pos-great' & stu_4 absent today: double-tap awards Great answer (+3), Roll Call ignores double-tap, returning badge hidden when absent
		mockMutation.mockClear();
		mockUseQuery.mockImplementation(
			createConvexQueryRouter(
				makeDefaultHandlers({
					'esl/classroom:getSession': queryResult({
						...sessionWithGroupSeats,
						entries: [
							...sessionWithGroupSeats.entries.slice(0, 3),
							{ studentId: 'stu_4', schoolStudentId: '100004', att: 'absent', plus: 0, minus: 0 }
						]
					}),
					'esl/classroom:getSettings': queryResult({
						thresholdM: 3,
						thresholdW: 3,
						demeritPointCap: 3,
						showDisruptorsOnProjector: true,
						showMissBadgesOnProjector: true,
						behaviors: cloneDefaultClassroomBehaviors(),
						hasCustomBehaviors: false,
						doubleTapBehaviorId: 'pos-great'
					})
				})
			)
		);
		const view2 = render(ClassroomDetailPage);
		await expect.element(page.getByTestId('classroom.live-board')).toBeInTheDocument();
		await expect.element(page.getByTestId('seat-returning.stu_4')).not.toBeInTheDocument();

		const seat00Custom = page.getByTestId('seat-cell.0.0').getByRole('button').element();
		seat00Custom.dispatchEvent(new PointerEvent('pointerdown', { button: 0, bubbles: true }));
		window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
		seat00Custom.dispatchEvent(new PointerEvent('pointerdown', { button: 0, bubbles: true }));
		window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
		await vi.waitFor(() => {
			expect(findMutationCall('esl/classroom:awardBehavior')).toBeDefined();
		});
		expect(findMutationCall('esl/classroom:awardBehavior')?.[1]).toMatchObject({
			behaviorId: 'pos-great',
			label: 'Great answer',
			points: 3
		});

		// Roll Call mode ignores double-tap
		mockMutation.mockClear();
		await page.getByTestId('classroom.roll-call-trigger').click();
		await expect.element(page.getByTestId('classroom.roll-call-banner')).toBeInTheDocument();
		seat00Custom.dispatchEvent(new PointerEvent('pointerdown', { button: 0, bubbles: true }));
		window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
		seat00Custom.dispatchEvent(new PointerEvent('pointerdown', { button: 0, bubbles: true }));
		window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
		expect(calledMutationNames()).not.toContain('esl/classroom:awardBehavior');
		view2.unmount();
	});

	it('gates Change seats reasons, switches from Group to Regular, picks occupied/absent seats, blocks protected seats, and replays swaps in 3D and Grid views', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(new Date('2026-09-07T01:15:00Z'));

		const workspaceWithUnseated = {
			...makeWorkspace(),
			students: [
				...STUDENTS.slice(0, 4),
				{
					_id: 'stu_5' as Id<'esl_students'>,
					englishName: 'Eve Lin',
					chineseName: '林伊芙',
					schoolStudentId: '100005',
					chineseClass: '01',
					status: 'active' as const
				}
			]
		};

		const sessionBase = {
			_id: 'sess_swap',
			classId: 'class_g8_clil',
			semesterId: 'sem_1',
			date: '2026-09-07',
			entries: [
				{ studentId: 'stu_1', schoolStudentId: '100001', att: 'present', plus: 0, minus: 0 },
				{ studentId: 'stu_2', schoolStudentId: '100002', att: 'absent', plus: 0, minus: 0 },
				{ studentId: 'stu_3', schoolStudentId: '100003', att: 'present', plus: 0, minus: 0 },
				{ studentId: 'stu_4', schoolStudentId: '100004', att: 'present', plus: 0, minus: 0 },
				{ studentId: 'stu_5', schoolStudentId: '100005', att: 'present', plus: 0, minus: 0 }
			],
			groups: {
				kind: 'pairs' as const,
				teams: [{ id: 't1', name: 'Team 1', color: '#059669', studentIds: ['stu_1', 'stu_3'] }],
				seats: [
					{ seatId: 'r0c0', studentId: 'stu_3' as Id<'esl_students'>, x: 0, y: 0 },
					{ seatId: 'r0c1', studentId: 'stu_1' as Id<'esl_students'>, x: 1, y: 0 }
				]
			},
			updatedAt: 1000,
			updatedBy: 'user_teacher_1'
		};

		const richBalances = {
			stu_1: { earned: 60, redeemed: 0, spendable: 60 },
			stu_2: { earned: 60, redeemed: 0, spendable: 60 },
			stu_3: { earned: 60, redeemed: 0, spendable: 60 },
			stu_4: { earned: 10, redeemed: 0, spendable: 10 },
			stu_5: { earned: 60, redeemed: 0, spendable: 60 }
		};

		// 1. Check all block reasons + Group->Regular swap + Cancel/Esc + occupied & absent swaps
		mockMutation.mockResolvedValue({
			sessionId: 'sess_swap',
			applied: true,
			eventIds: ['ev-swap:r0'],
			label: 'Change seats'
		});
		mockUseQuery.mockImplementation(
			createConvexQueryRouter(
				makeDefaultHandlers({
					'esl/seating:getWorkspace': queryResult(workspaceWithUnseated),
					'esl/classroom:getSession': queryResult({
						...sessionBase,
						redemptionEvents: [
							{
								eventId: 'ev_prot',
								opId: 'op_prot',
								studentId: 'stu_4',
								schoolStudentId: '100004',
								points: 45,
								rewardId: 'rew-seats',
								label: 'Change seats',
								isTemp: false,
								swapWithStudentId: 'stu_3',
								swapWithSchoolStudentId: '100003',
								at: 500,
								by: 'user_teacher_1'
							}
						]
					}),
					'esl/classroom:getSemesterBalances': queryResult(richBalances)
				})
			)
		);

		const view1 = render(ClassroomDetailPage);
		await expect.element(page.getByTestId('classroom.live-board')).toBeInTheDocument();

		// Multi-select -> "Select 1 student"
		await page.getByTestId('seat-cell.0.0').getByRole('button').click();
		await page.getByTestId('seat-cell.0.1').getByRole('button').click();
		await page.getByTestId('classroom.action.redeem').click();
		await expect.element(page.getByTestId('classroom.reward-option.rew-seats')).toBeDisabled();
		await expect
			.poll(() => page.getByTestId('classroom.reward-option.rew-seats').element().textContent ?? '')
			.toContain('Select 1 student');
		window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', bubbles: true }));
		await page.getByTestId('classroom.clear-selection').click();

		// Absent student (stu_2 at 0,1) -> "Student is absent"
		await page.getByTestId('seat-cell.0.1').getByRole('button').click();
		await page.getByTestId('classroom.action.redeem').click();
		await expect.element(page.getByTestId('classroom.reward-option.rew-seats')).toBeDisabled();
		await expect
			.poll(() => page.getByTestId('classroom.reward-option.rew-seats').element().textContent ?? '')
			.toContain('Student is absent');
		window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', bubbles: true }));
		await page.getByTestId('classroom.clear-selection').click();

		// Unseated student (stu_5) -> "Must be seated"
		await page.getByTestId('classroom-unseated.stu_5').getByRole('button').click();
		await page.getByTestId('classroom.action.redeem').click();
		await expect.element(page.getByTestId('classroom.reward-option.rew-seats')).toBeDisabled();
		await expect
			.poll(() => page.getByTestId('classroom.reward-option.rew-seats').element().textContent ?? '')
			.toContain('Must be seated');
		window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', bubbles: true }));
		await page.getByTestId('classroom.clear-selection').click();

		// Low-balance student (stu_4 at 0,2 after ev_prot, 10 pts) -> "Need 35 more"
		await page.getByTestId('seat-cell.0.2').getByRole('button').click();
		await page.getByTestId('classroom.action.redeem').click();
		await expect.element(page.getByTestId('classroom.reward-option.rew-seats')).toBeDisabled();
		await expect
			.poll(() => page.getByTestId('classroom.reward-option.rew-seats').element().textContent ?? '')
			.toContain('Need 35 more');
		window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', bubbles: true }));
		await page.getByTestId('classroom.clear-selection').click();

		// Switch to Group mode, select stu_1 (60 pts), click Change seats -> switches back to Regular & opens swap banner
		await page.getByTestId('classroom.seat-mode.group').click();
		await expect
			.element(page.getByTestId('classroom.seat-mode.group'))
			.toHaveAttribute('aria-pressed', 'true');
		await page.getByTestId('seat-cell.0.1').getByRole('button').click();
		await page.getByTestId('classroom.action.redeem').click();
		await expect.element(page.getByTestId('classroom.reward-option.rew-seats')).toBeEnabled();
		await page.getByTestId('classroom.reward-option.rew-seats').click();

		await expect.element(page.getByTestId('classroom.seat-swap-banner')).toBeInTheDocument();
		await expect
			.element(page.getByTestId('classroom.seat-mode.regular'))
			.toHaveAttribute('aria-pressed', 'true');
		// After ev_prot replayed on base (stu_1@0,0, stu_2@0,1, stu_3@0,2, stu_4@0,3): stu_4 is at 0,2 (protected), stu_3 is at 0,3 (eligible)
		await expect
			.element(page.getByTestId('seat-cell.0.0').getByRole('button'))
			.toHaveAttribute('data-seat-swap-state', 'source');
		await expect
			.element(page.getByTestId('seat-cell.0.2').getByRole('button'))
			.toHaveAttribute('data-seat-swap-state', 'protected');
		await expect.element(page.getByTestId('seat-cell.0.2').getByRole('button')).toBeDisabled();
		await expect
			.element(page.getByTestId('seat-cell.0.1').getByRole('button'))
			.toHaveAttribute('data-seat-swap-state', 'eligible');
		await expect
			.element(page.getByTestId('seat-cell.0.3').getByRole('button'))
			.toHaveAttribute('data-seat-swap-state', 'eligible');
		await expect
			.element(page.getByTestId('classroom-unseated.stu_5').getByRole('button'))
			.toBeDisabled();

		// Escape cancels without calling mutation
		window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', bubbles: true }));
		await expect.element(page.getByTestId('classroom.seat-swap-banner')).not.toBeInTheDocument();
		expect(calledMutationNames()).not.toContain('esl/classroom:redeemSeatChange');

		// Re-enter swap mode and click absent target (stu_2 at 0,1)
		await page.getByTestId('seat-cell.0.0').getByRole('button').click();
		await page.getByTestId('classroom.action.redeem').click();
		await page.getByTestId('classroom.reward-option.rew-seats').click();
		await page.getByTestId('seat-cell.0.1').getByRole('button').click();
		await vi.waitFor(() => {
			expect(findMutationCall('esl/classroom:redeemSeatChange')).toBeDefined();
		});
		expect(findMutationCall('esl/classroom:redeemSeatChange')?.[1]).toMatchObject({
			studentId: 'stu_1',
			targetStudentId: 'stu_2',
			points: 45,
			rewardId: 'rew-seats',
			label: 'Change seats',
			isTemp: false
		});

		// Replayed position & shield badge visible in 3D view + RecentActivityModal shows partner & reverses
		await expect.element(page.getByTestId('seat-protected.stu_4')).toBeInTheDocument();
		await expect.element(page.getByTestId('seat-protected.stu_3')).not.toBeInTheDocument();
		await page.getByTestId('classroom.activity-toggle').click();
		await expect
			.poll(() => page.getByTestId('classroom.activity-dialog').element().textContent ?? '')
			.toContain('(with Alice)');
		await page.getByTestId('classroom.activity.reverse.ev_prot').click();
		await vi.waitFor(() => {
			expect(findMutationCall('esl/classroom:reverseRedemptionEvent')).toBeDefined();
		});
		expect(findMutationCall('esl/classroom:reverseRedemptionEvent')?.[1]).toMatchObject({
			eventId: 'ev_prot'
		});
		window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', bubbles: true }));

		// Switch to Grid view -> swapped positions & shield badge still rendered, and eligible occupied swap works
		await page.getByTestId('classroom.view-mode.grid').click();
		await expect
			.element(page.getByTestId('seat-cell.0.2'))
			.toHaveAttribute('data-student-id', 'stu_4');
		await expect
			.element(page.getByTestId('seat-cell.0.3'))
			.toHaveAttribute('data-student-id', 'stu_3');
		await expect.element(page.getByTestId('seat-protected.stu_4')).toBeInTheDocument();
		mockMutation.mockClear();
		await page.getByTestId('seat-cell.0.0').getByRole('button').click();
		await page.getByTestId('classroom.action.redeem').click();
		await page.getByTestId('classroom.reward-option.rew-seats').click();
		await page.getByTestId('seat-cell.0.3').getByRole('button').click();
		await vi.waitFor(() => {
			expect(findMutationCall('esl/classroom:redeemSeatChange')).toBeDefined();
		});
		expect(findMutationCall('esl/classroom:redeemSeatChange')?.[1]).toMatchObject({
			studentId: 'stu_1',
			targetStudentId: 'stu_3'
		});
		view1.unmount();

		// 2. When every other seated student is protected -> "No eligible seats"
		mockUseQuery.mockImplementation(
			createConvexQueryRouter(
				makeDefaultHandlers({
					'esl/classroom:getSession': queryResult({
						...sessionBase,
						entries: sessionBase.entries.slice(0, 4),
						redemptionEvents: ['stu_2', 'stu_3', 'stu_4'].map((sid, idx) => ({
							eventId: `ev_all_${idx}`,
							opId: `op_all_${idx}`,
							studentId: sid,
							schoolStudentId: `10000${idx + 2}`,
							points: 45,
							rewardId: 'rew-seats',
							label: 'Change seats',
							isTemp: false,
							swapWithStudentId: 'stu_1',
							swapWithSchoolStudentId: '100001',
							at: 100 + idx,
							by: 'user_teacher_1'
						}))
					}),
					'esl/classroom:getSemesterBalances': queryResult(richBalances)
				})
			)
		);
		const view2 = render(ClassroomDetailPage);
		await expect.element(page.getByTestId('classroom.live-board')).toBeInTheDocument();
		// After the 3 chained swaps with stu_1, present stu_1 now sits at 0,3 while absent stu_2 sits at 0,0.
		await expect
			.element(page.getByTestId('seat-cell.0.3'))
			.toHaveAttribute('data-student-id', 'stu_1');
		await page.getByTestId('seat-cell.0.3').getByRole('button').click();
		await page.getByTestId('classroom.action.redeem').click();
		await expect.element(page.getByTestId('classroom.reward-option.rew-seats')).toBeDisabled();
		await expect
			.poll(() => page.getByTestId('classroom.reward-option.rew-seats').element().textContent ?? '')
			.toContain('No eligible seats');
		view2.unmount();
	});

	it('hides Needs Focus in presenter mode and toggles button keycaps via Shortcuts popover', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(new Date('2026-09-07T01:15:00Z'));

		mockUseQuery.mockImplementation(
			createConvexQueryRouter(
				makeDefaultHandlers({
					'esl/classroom:getSession': queryResult({
						_id: 'sess_1',
						classId: 'class_g8_clil',
						semesterId: 'sem_1',
						date: '2026-09-07',
						entries: [
							{ studentId: 'stu_1', schoolStudentId: '100001', att: 'present', plus: 2, minus: 0 },
							{ studentId: 'stu_2', schoolStudentId: '100002', att: 'present', plus: 0, minus: 2 }
						],
						behaviorEvents: [],
						redemptionEvents: []
					})
				})
			)
		);

		render(ClassroomDetailPage);
		await expect.element(page.getByTestId('classroom.live-board')).toBeInTheDocument();

		// Needs Focus visible normally; hidden when presenter mode is active
		await expect.element(page.getByTestId('classroom.top-disruptors')).toBeInTheDocument();
		await expect
			.element(page.getByTestId('seating.open-calendar'))
			.toHaveAttribute('href', '/esl/schedule/calendar?semesterId=sem_1&classId=class_g8_clil');
		await page.getByTestId('classroom.presenter-toggle').click();
		await expect.element(page.getByTestId('classroom.top-disruptors')).not.toBeInTheDocument();
		await expect.element(page.getByTestId('seating.open-calendar')).not.toBeInTheDocument();
		await page.getByTestId('classroom.presenter-toggle').click();
		await expect.element(page.getByTestId('classroom.top-disruptors')).toBeInTheDocument();
		await expect.element(page.getByTestId('seating.open-calendar')).toBeInTheDocument();

		// Button keycaps are hidden by default and can be enabled from the Shortcuts popover
		expect(page.getByTestId('classroom.dock').element().querySelectorAll('kbd')).toHaveLength(0);
		await page.getByTestId('classroom.shortcuts-help').click();
		await expect
			.element(page.getByTestId('classroom.shortcuts-toggle-keycaps'))
			.toBeInTheDocument();
		await page.getByTestId('classroom.shortcuts-toggle-keycaps').click();
		await expect
			.poll(() => page.getByTestId('classroom.dock').element().querySelectorAll('kbd').length)
			.toBeGreaterThan(0);
	});
});
