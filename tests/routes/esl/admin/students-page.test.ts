import { page } from 'vite-plus/test/browser';
import { describe, it, expect, vi, beforeEach } from 'vite-plus/test';
import { render } from 'vitest-browser-svelte';
import { useQuery } from 'convex-svelte';
import {
	createConvexQueryRouter,
	queryResult,
	type QueryResolver
} from '$src/../tests/mocks/convex';
import { selectOption } from '../../../lib/select';

const mockMutation = vi.fn().mockResolvedValue(undefined);

vi.mock('convex-svelte', () => ({
	useQuery: vi.fn(() => ({ data: null, isLoading: false, error: null })),
	useConvexClient: vi.fn(() => ({
		mutation: mockMutation,
		query: vi.fn().mockResolvedValue({})
	}))
}));

vi.mock('@mmailaender/convex-better-auth-svelte/svelte', () => ({
	useAuth: vi.fn(() => ({ isLoading: false, isAuthenticated: true }))
}));

vi.mock('$app/state', () => ({
	page: {
		url: new URL('http://localhost/esl/admin/students?year=2026-2027')
	}
}));

import { api } from '$convex/_generated/api';
import StudentsPage from '$src/routes/esl/admin/students/+page.svelte';

const YEAR = '2026-2027';

const OVERVIEW_CONFIRMED = {
	years: [YEAR, '2025-2026'],
	hasRoster: true,
	confirmed: true,
	confirmedReason: 'signoff' as const,
	confirmedBy: 'ESL Admin',
	confirmedAt: new Date('2026-08-20T00:00:00Z').getTime()
};

const OVERVIEW_NO_ROSTER = {
	years: [YEAR],
	hasRoster: false,
	confirmed: false,
	confirmedReason: null,
	confirmedBy: null,
	confirmedAt: null
};

const OVERVIEW_UNCONFIRMED = {
	years: [YEAR],
	hasRoster: true,
	confirmed: false,
	confirmedReason: null,
	confirmedBy: null,
	confirmedAt: null
};

const READINESS = {
	activeStudents: 42,
	canConfirm: true,
	grades: [{ grade: 7, activeStudents: 42, cohorts: 2 }],
	blockers: [],
	warnings: []
};

const ACTIVE_HIT = {
	_id: 'student_alice',
	englishName: 'Alice Chan',
	chineseName: '陳小美',
	schoolStudentId: '1150001',
	chineseClass: '01',
	homeroom: 'J101',
	cohortId: 'cohort_g7_a',
	cohortLabel: 'G7 Basic 1',
	grade: 7,
	status: 'active' as const,
	cohortStatus: 'active' as const
};

const DISABLED_HIT = {
	_id: 'student_bob',
	englishName: 'Bob Lee',
	chineseName: '李大文',
	schoolStudentId: '1150002',
	chineseClass: '01',
	homeroom: 'J101',
	cohortId: 'cohort_g7_a',
	cohortLabel: 'G7 Basic 1',
	grade: 7,
	status: 'disabled' as const,
	cohortStatus: 'active' as const,
	statusReason: 'Transferred to Kaohsiung'
};

const COHORT_A = {
	_id: 'cohort_g7_a',
	year: YEAR,
	grade: 7,
	level: 'Basic',
	classNumber: '1',
	status: 'active' as const
};

const COHORT_B = {
	_id: 'cohort_g7_b',
	year: YEAR,
	grade: 7,
	level: 'Advanced',
	classNumber: '2',
	status: 'active' as const
};

const ENROLLMENT_OPTIONS = {
	chineseClasses: ['J101', 'J102'],
	cohortsByChineseClass: [
		{
			chineseClass: 'J101',
			cohorts: [{ cohortId: 'cohort_g7_a', label: 'G7 Basic 1' }]
		},
		{
			chineseClass: 'J102',
			cohorts: [{ cohortId: 'cohort_g7_b', label: 'G7 Advanced 2' }]
		}
	]
};

function setupQueries(overrides: Record<string, unknown> = {}) {
	const data: Record<string, unknown> = {
		'esl/yearStatus:overview': OVERVIEW_CONFIRMED,
		'esl/yearStatus:readiness': READINESS,
		'esl/transfers:search': [ACTIVE_HIT],
		'esl/transfers:history': [],
		'esl/enrollment:options': ENROLLMENT_OPTIONS,
		'esl/bands:bandCohorts': [COHORT_A, COHORT_B],
		...overrides
	};
	const routes = Object.fromEntries(
		Object.entries(data).map(([key, value]) => [
			key,
			typeof value === 'function' ? (value as QueryResolver) : queryResult(value)
		])
	);
	vi.mocked(useQuery).mockImplementation(createConvexQueryRouter(routes) as never);
}

async function runSearch(term = 'Alice') {
	await page.getByTestId('esl-admin-students.search').fill(term);
	await page.getByRole('button', { name: 'Search', exact: true }).click();
}

describe('ESL admin students page', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockMutation.mockResolvedValue(undefined);
		setupQueries();
	});

	describe('search and inactive records', () => {
		it('prompts to search before loading student rows', async () => {
			await render(StudentsPage);

			await expect.element(page.getByText('Search to load matching students.')).toBeInTheDocument();
			await expect
				.element(page.getByTestId('esl-admin-students.search-result'))
				.not.toBeInTheDocument();
		});

		it('renders matching students after search', async () => {
			await render(StudentsPage);
			await runSearch('Alice');

			const row = page.getByTestId('esl-admin-students.search-result').first();
			await expect.element(row).toBeInTheDocument();
			await expect.element(row).toMatchTextContent('Alice Chan');
			await expect.element(row).toMatchTextContent('1150001');
			await expect.element(row).toMatchTextContent('G7 Basic 1');
		});

		it('shows empty message when no students match the search', async () => {
			setupQueries({ 'esl/transfers:search': [] });
			await render(StudentsPage);
			await runSearch('Nobody');

			await expect
				.element(page.getByText(`No student in ${YEAR} matches “Nobody”.`))
				.toBeInTheDocument();
		});

		it('includes inactive students only when toggled on and reactivates from the row menu', async () => {
			const seenSearchArgs: Array<{ includeDisabled?: boolean; query?: string }> = [];
			setupQueries({
				'esl/transfers:search': (args: unknown) => {
					const typed = args as { includeDisabled?: boolean; query?: string };
					seenSearchArgs.push(typed);
					return queryResult(typed.includeDisabled ? [DISABLED_HIT] : []);
				}
			});
			await render(StudentsPage);
			await runSearch('Bob');

			// Default search passes includeDisabled: false, so Bob is hidden.
			await expect
				.element(page.getByText(`No student in ${YEAR} matches “Bob”.`))
				.toBeInTheDocument();
			expect(seenSearchArgs.at(-1)).toMatchObject({ query: 'Bob', includeDisabled: false });

			// Toggling the checkbox re-queries with includeDisabled: true and surfaces Bob.
			await page.getByLabelText('Include inactive students and archived classes').click();
			await expect.element(page.getByText('Transferred to Kaohsiung')).toBeInTheDocument();
			expect(seenSearchArgs.at(-1)).toMatchObject({ query: 'Bob', includeDisabled: true });

			await page.getByLabelText('More actions for Bob Lee').click();
			await page.getByRole('button', { name: 'Reactivate student' }).click();

			await vi.waitFor(() =>
				expect(mockMutation).toHaveBeenCalledWith(api.esl.students.updateStatus, {
					id: 'student_bob',
					status: 'active'
				})
			);
		});
	});

	describe('enrollment dialog', () => {
		it('blocks enrollment until the year roster is confirmed', async () => {
			setupQueries({ 'esl/yearStatus:overview': OVERVIEW_NO_ROSTER });
			await render(StudentsPage);

			await expect.element(page.getByTestId('esl-admin-students.enroll')).toBeDisabled();
			await expect
				.element(
					page.getByText('Enrollment opens after this year’s roster is imported and confirmed.')
				)
				.toBeInTheDocument();
		});

		it('derives grade from the student ID and submits enrollment', async () => {
			await render(StudentsPage);

			await page.getByTestId('esl-admin-students.enroll').click();
			const dialog = page.getByRole('dialog');
			await expect.element(dialog).toBeInTheDocument();

			await dialog.getByLabelText(/Student ID/).fill('1150234');
			await expect.element(dialog.getByText('Grade 7')).toBeInTheDocument();
			await dialog.getByLabelText(/Chinese name/).fill('何家明');
			await dialog.getByLabelText(/English name/).fill('Carol Ho');
			await selectOption(dialog.getByLabelText(/Chinese class/), 'J101');
			await selectOption(dialog.getByLabelText(/ESL class/), 'cohort_g7_a');
			await dialog.getByRole('button', { name: 'Enroll student' }).click();

			await vi.waitFor(() =>
				expect(mockMutation).toHaveBeenCalledWith(api.esl.students.create, {
					cohortId: 'cohort_g7_a',
					schoolStudentId: '1150234',
					chineseName: '何家明',
					englishName: 'Carol Ho',
					chineseClass: 'J101'
				})
			);
			await expect
				.element(page.getByTestId('esl-admin-students.notice'))
				.toMatchTextContent('Enrolled Carol Ho');
		});

		it('surfaces a rejected enrollment inside the dialog', async () => {
			mockMutation.mockRejectedValueOnce(
				new Error('Student 1150234 is already enrolled in this class')
			);
			await render(StudentsPage);

			await page.getByTestId('esl-admin-students.enroll').click();
			const dialog = page.getByRole('dialog');
			await dialog.getByLabelText(/Student ID/).fill('1150234');
			await dialog.getByLabelText(/Chinese name/).fill('何家明');
			await selectOption(dialog.getByLabelText(/Chinese class/), 'J101');
			await selectOption(dialog.getByLabelText(/ESL class/), 'cohort_g7_a');
			await dialog.getByRole('button', { name: 'Enroll student' }).click();

			await expect
				.element(dialog.getByRole('alert'))
				.toMatchTextContent('already enrolled in this class');
		});

		it('reports when a student ID does not belong in the selected year and resets on cancel', async () => {
			await render(StudentsPage);

			await page.getByTestId('esl-admin-students.enroll').click();
			const dialog = page.getByRole('dialog');
			await dialog.getByLabelText(/Student ID/).fill('1110001');
			await expect
				.element(dialog.getByText(`This ID does not belong in ${YEAR}`))
				.toBeInTheDocument();

			await dialog.getByRole('button', { name: 'Cancel' }).click();
			await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();

			await page.getByTestId('esl-admin-students.enroll').click();
			await expect.element(page.getByRole('dialog').getByLabelText(/Student ID/)).toHaveValue('');
		});
	});

	describe('transfer out', () => {
		it('enables Transfer out once an active student is selected and submits with reason', async () => {
			await render(StudentsPage);
			await expect.element(page.getByTestId('esl-admin-students.transfer-selected')).toBeDisabled();

			await runSearch('Alice');
			await page.getByLabelText('Select Alice Chan for transfer').click();
			const transferBtn = page.getByTestId('esl-admin-students.transfer-selected');
			await expect.element(transferBtn).toBeEnabled();
			await expect.element(transferBtn).toMatchTextContent('Transfer out · Alice Chan');

			await transferBtn.click();
			const dialog = page.getByRole('dialog');
			await expect.element(dialog.getByRole('button', { name: 'Record transfer' })).toBeDisabled();

			await dialog.getByLabelText(/Reason/).fill('Transferred to Kaohsiung');
			await dialog.getByRole('button', { name: 'Record transfer' }).click();

			await vi.waitFor(() =>
				expect(mockMutation).toHaveBeenCalledWith(
					api.esl.students.updateStatus,
					expect.objectContaining({
						id: 'student_alice',
						status: 'disabled',
						statusReason: 'Transferred to Kaohsiung'
					})
				)
			);
		});
	});

	describe('class moves', () => {
		beforeEach(() => {
			mockMutation.mockResolvedValue({ success: true, bandChanged: false });
		});

		it('moves a student to another ESL class from the row menu', async () => {
			await render(StudentsPage);
			await runSearch('Alice');

			await page.getByLabelText('More actions for Alice Chan').click();
			await page.getByRole('button', { name: 'Move ESL class' }).click();

			const dialog = page.getByRole('dialog');
			await selectOption(dialog.getByLabelText('New ESL class'), 'cohort_g7_b');
			await dialog.getByLabelText(/Reason/).fill('Re-levelled');
			await dialog.getByRole('button', { name: 'Save change' }).click();

			await vi.waitFor(() =>
				expect(mockMutation).toHaveBeenCalledWith(api.esl.transfers.transferLevel, {
					studentId: 'student_alice',
					toCohortId: 'cohort_g7_b',
					reason: 'Re-levelled'
				})
			);
		});

		it('moves a student to another Chinese class from the row menu', async () => {
			await render(StudentsPage);
			await runSearch('Alice');

			await page.getByLabelText('More actions for Alice Chan').click();
			await page.getByRole('button', { name: 'Move Chinese class' }).click();

			const dialog = page.getByRole('dialog');
			await selectOption(dialog.getByLabelText('New Chinese class'), 'J102');
			await dialog.getByRole('button', { name: 'Save change' }).click();

			await vi.waitFor(() =>
				expect(mockMutation).toHaveBeenCalledWith(api.esl.transfers.transferHomeroom, {
					studentId: 'student_alice',
					chineseClass: 'J102'
				})
			);
		});

		it('formats grade 10 target cohorts with zero-padded class numbers via cohortLabel', async () => {
			const g10Hit = {
				...ACTIVE_HIT,
				_id: 'student_g10',
				englishName: 'Grace Wu',
				chineseName: '吳佳',
				schoolStudentId: '511001',
				chineseClass: '02',
				homeroom: 'H102',
				cohortId: 'cohort_g10_2a',
				cohortLabel: `${YEAR} G10 H102A`,
				grade: 10
			};
			setupQueries({
				'esl/transfers:search': [g10Hit],
				'esl/bands:bandCohorts': [
					{
						_id: 'cohort_g10_2a',
						year: YEAR,
						grade: 10,
						level: 'A',
						classNumber: '2',
						status: 'active' as const
					},
					{
						_id: 'cohort_g10_2b',
						year: YEAR,
						grade: 10,
						level: 'B',
						classNumber: '2',
						status: 'active' as const
					}
				]
			});
			await render(StudentsPage);
			await runSearch('Grace');

			await page.getByLabelText('More actions for Grace Wu').click();
			await page.getByRole('button', { name: 'Move ESL class' }).click();

			const dialog = page.getByRole('dialog');
			const select = dialog.getByLabelText('New ESL class');
			await expect.element(select).toMatchTextContent(`${YEAR} G10 H102B`);

			await selectOption(select, 'cohort_g10_2b');
			await dialog.getByRole('button', { name: 'Save change' }).click();

			await expect
				.element(page.getByTestId('esl-admin-students.notice'))
				.toMatchTextContent(`Grace Wu moved to ${YEAR} G10 H102B`);
		});
	});

	describe('roster import and readiness confirmation', () => {
		it('toggles the workbook importer on an unimported year', async () => {
			setupQueries({ 'esl/yearStatus:overview': OVERVIEW_NO_ROSTER });
			await render(StudentsPage);

			const toggle = page.getByTestId('esl-admin-students.import.toggle');
			await expect.element(toggle).toMatchTextContent('Import roster');
			await expect.element(page.getByTestId('esl-import.year')).not.toBeInTheDocument();

			await toggle.click();

			await expect.element(page.getByTestId('esl-import.year')).toBeInTheDocument();
		});

		it('reviews readiness counts and confirms the year roster', async () => {
			setupQueries({ 'esl/yearStatus:overview': OVERVIEW_UNCONFIRMED });
			await render(StudentsPage);

			await page.getByRole('button', { name: 'Review counts & exceptions' }).click();
			await expect.element(page.getByText('42 students · 2 ESL classes')).toBeInTheDocument();

			await page.getByTestId('esl-admin-students.readiness.confirm').click();
			await vi.waitFor(() =>
				expect(mockMutation).toHaveBeenCalledWith(api.esl.yearStatus.confirm, { year: YEAR })
			);
		});

		it('allows withdrawing roster confirmation on a signed-off year', async () => {
			await render(StudentsPage);

			await page.getByText(`Roster history · ${YEAR} confirmed`).click();
			await page.getByRole('button', { name: 'Undo roster confirmation' }).click();

			await vi.waitFor(() =>
				expect(mockMutation).toHaveBeenCalledWith(api.esl.yearStatus.unconfirm, { year: YEAR })
			);
		});
	});
});
