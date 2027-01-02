import { page } from 'vite-plus/test/browser';
import { describe, it, expect, vi, beforeEach } from 'vite-plus/test';
import { render } from 'vitest-browser-svelte';
import { createMockEvaluation, createMockEvaluationSet } from '../../../../fixtures/evaluations';
import {
	buildViewerSession,
	makeViewerSession,
	type ViewerSessionConfig
} from '../../../../mocks/route-mocks';

const ownTeacherEval = createMockEvaluation({
	_id: 'eval-own-teacher',
	teacherId: 'user_1',
	teacherName: 'Ms. Rivera',
	englishName: 'Alice Chen',
	category: 'Academic',
	status: 'Enrolled'
});
const mockEvalData = [ownTeacherEval, ...createMockEvaluationSet()];

vi.mock('convex-svelte', () => ({
	useQuery: vi.fn(() => ({
		data: mockEvalData,
		isLoading: false,
		isStale: false,
		error: undefined
	})),
	useConvexClient: vi.fn(() => ({
		mutation: vi.fn().mockResolvedValue(undefined),
		query: vi.fn().mockResolvedValue({})
	}))
}));

vi.mock('$lib/viewer.svelte', () => ({
	useViewer: vi.fn()
}));

import StudentEvaluationsPage from '$src/routes/evaluations/student/[studentId]/+page.svelte';
import type { Id } from '$convex/_generated/dataModel';
import { useViewer } from '$lib/viewer.svelte';

function viewerFor(config: ViewerSessionConfig) {
	return buildViewerSession(config);
}

function adminSession() {
	return viewerFor({ role: 'admin', status: 'active' });
}

function teacherSession() {
	return viewerFor({ role: 'teacher', status: 'active' });
}

function loadingSession() {
	return viewerFor({ auth: { isLoading: true } });
}

function studentSession(enrollmentStatus: 'Enrolled' | 'Not Enrolled' = 'Enrolled') {
	const config: ViewerSessionConfig = {
		role: 'student',
		status: 'active',
		enrollmentStatus,
		studentId: '888001',
		name: 'Student One'
	};
	if (enrollmentStatus === 'Not Enrolled') {
		// The real module emits an anonymous actor for a not-enrolled student
		// (pending status). The page's Access Denied branch is defensive dead
		// code in production, so reach it only via an explicit override.
		return makeViewerSession(config, {
			isStudent: true,
			isEnrolled: false,
			actor: {
				kind: 'student',
				studentId: 'student-001' as Id<'students'>,
				enrollmentStatus
			}
		});
	}
	return viewerFor(config);
}

describe('Student Evaluations Page — query gating while profile is loading', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		vi.mocked(useViewer).mockReturnValue(loadingSession());
	});

	it('does not render the page content while the session is loading', async () => {
		vi.mocked(useViewer).mockReturnValue(loadingSession());

		await render(StudentEvaluationsPage, { props: { data: {} } });

		await expect.element(page.getByText('Loading user data...')).toBeInTheDocument();
		await expect.element(page.getByRole('region', { name: 'Evaluations' })).not.toBeInTheDocument();
	});

	it('renders the timeline for an enrolled student', async () => {
		vi.mocked(useViewer).mockReturnValue(studentSession('Enrolled'));

		await render(StudentEvaluationsPage, { props: { data: {} } });

		await expect.element(page.getByRole('region', { name: 'Evaluations' })).toBeInTheDocument();
	});

	it('shows the access denied screen for a not-enrolled student', async () => {
		vi.mocked(useViewer).mockReturnValue(studentSession('Not Enrolled'));

		await render(StudentEvaluationsPage, { props: { data: {} } });

		await expect.element(page.getByRole('heading', { name: /Access Denied/i })).toBeInTheDocument();
	});

	it('renders the timeline for an admin viewer', async () => {
		vi.mocked(useViewer).mockReturnValue(adminSession());

		await render(StudentEvaluationsPage, { props: { data: {} } });

		await expect.element(page.getByRole('region', { name: 'Evaluations' })).toBeInTheDocument();
	});

	it('does not render a loading state once the session has settled', async () => {
		vi.mocked(useViewer).mockReturnValue(studentSession('Enrolled'));

		await render(StudentEvaluationsPage, { props: { data: {} } });

		await expect.element(page.getByText('Loading user data...')).not.toBeInTheDocument();
	});
});

describe('Student Evaluations Page — role-based teacher name & filter controls', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it('hides the admin teacher-name toggle while labeling the teacher’s own evaluation', async () => {
		vi.mocked(useViewer).mockReturnValue(teacherSession());

		await render(StudentEvaluationsPage, { props: { data: {} } });

		await expect
			.element(page.getByRole('separator', { name: 'Timeline divider' }))
			.toBeInTheDocument();
		await expect
			.element(page.getByTestId('evaluations-student.toggle-teacher-name'))
			.not.toBeInTheDocument();
		await expect
			.element(page.getByRole('button', { name: /Show teacher name|Hide teacher name/i }))
			.not.toBeInTheDocument();
		await expect.element(page.getByText('Ms. Rivera')).toBeVisible();
		await expect.element(page.getByText('Mr. Smith')).not.toBeInTheDocument();
	});

	it('hides the teacher filter input for teachers', async () => {
		vi.mocked(useViewer).mockReturnValue(teacherSession());

		await render(StudentEvaluationsPage, { props: { data: {} } });

		await expect.element(page.getByRole('region', { name: 'Evaluations' })).toBeInTheDocument();
		await expect
			.element(page.getByRole('textbox', { name: 'Filter by teacher' }))
			.not.toBeInTheDocument();
		await expect.element(page.getByPlaceholder('Filter by teacher(s)…')).not.toBeInTheDocument();
	});

	it('allows admins to toggle teacher name visibility', async () => {
		vi.mocked(useViewer).mockReturnValue(adminSession());

		await render(StudentEvaluationsPage, { props: { data: {} } });

		await expect
			.element(page.getByRole('separator', { name: 'Timeline divider' }))
			.toBeInTheDocument();
		const toggle = page.getByTestId('evaluations-student.toggle-teacher-name');
		await expect.element(toggle).toHaveAttribute('aria-label', 'Show teacher name');
		await expect.element(page.getByText('Ms. Rivera')).not.toBeInTheDocument();

		await toggle.click();
		await expect.element(toggle).toHaveAttribute('aria-label', 'Hide teacher name');
		await expect.element(page.getByText('Ms. Rivera')).toBeVisible();
		await expect.element(page.getByText('Mr. Smith')).toBeVisible();

		await toggle.click();
		await expect.element(toggle).toHaveAttribute('aria-label', 'Show teacher name');
		await expect.element(page.getByText('Ms. Rivera')).not.toBeInTheDocument();
	});

	it('shows and applies the teacher filter input for admins', async () => {
		vi.mocked(useViewer).mockReturnValue(adminSession());

		await render(StudentEvaluationsPage, { props: { data: {} } });

		const teacherFilter = page.getByRole('textbox', { name: 'Filter by teacher' });
		await expect.element(teacherFilter).toBeVisible();
		await expect.element(page.getByPlaceholder('Filter by teacher(s)…')).toBeVisible();

		await teacherFilter.fill('Rivera');
		await expect
			.element(page.getByTestId('evaluations-student.card-eval-own-teacher'))
			.toBeVisible();
		await expect
			.element(page.getByTestId('evaluations-student.card-eval-negative-1'))
			.not.toBeInTheDocument();
	});
});
