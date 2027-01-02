// Pure UI toggle coverage (teacher name toggle and all-enrolled toggle edge case)
// lives in tests/routes/admin/evaluations/admin-evaluations-page.test.ts.
// This E2E spec verifies live Convex unenrolled-student query filtering for admin and teacher roles.
import { test, expect, type Locator } from './fixtures';
import { getTestSuffix } from './helpers';
import { createStudentWithEvaluations, cleanupByTag } from './convex-client';
import { AdminEvaluationsPage } from './pages';

test.describe('Admin Evaluations - Unenrolled Student Toggle @admin-evaluations @sequential @hwis', () => {
	test.use({ role: 'admin' });

	// CONSTANTS - Define at top of describe
	let suffix: string;
	let enrolledStudentName: string;
	let unenrolledStudentName: string;
	let e2eTag: string;
	let testEntity = false;
	let enrolled: Locator;
	let unEnrolled: Locator;
	let evalsPage: AdminEvaluationsPage;

	test.beforeEach(async ({ page }) => {
		evalsPage = new AdminEvaluationsPage(page);
		suffix = getTestSuffix('unenrolledToggle');
		e2eTag = `e2e-test_${suffix}`;
		enrolledStudentName = `Enrolled_${suffix}`;
		unenrolledStudentName = `Unenrolled_${suffix}`;
		const enrolledStudentId = `SE_ENROLLED_${suffix}`;
		const unenrolledStudentId = `SE_UNENROLLED_${suffix}`;

		// Create an enrolled student with evaluation
		await createStudentWithEvaluations({
			studentId: enrolledStudentId,
			englishName: enrolledStudentName,
			chineseName: '已入學',
			grade: 10,
			status: 'Enrolled',
			e2eTag
		});
		testEntity = true;

		// Create an unenrolled student with evaluation
		await createStudentWithEvaluations({
			studentId: unenrolledStudentId,
			englishName: unenrolledStudentName,
			chineseName: '未入學',
			grade: 10,
			status: 'Not Enrolled',
			e2eTag
		});

		await evalsPage.goto();
		await evalsPage.expectLoadingHidden();
		await evalsPage.expectTimelineVisible();

		// Use card testIds to find evaluation cards for each student
		enrolled = evalsPage.getAllCards().filter({
			has: page.locator(`text="${enrolledStudentName}"`)
		});
		unEnrolled = evalsPage.getAllCards().filter({
			has: page.locator(`text="${unenrolledStudentName}"`)
		});
	});

	test.afterEach(async () => {
		// Cleanup test data after each test
		if (testEntity) await cleanupByTag('all', e2eTag);
	});

	test('toggles unenrolled students on and off and updates aria-label', async () => {
		const toggleButton = evalsPage.page.getByTestId('admin-evaluations.unenrolled');

		// Default: unenrolled students hidden
		await expect(toggleButton).toHaveAttribute('aria-label', 'Show unenrolled students');
		await expect(enrolled).toBeVisible();
		await expect(unEnrolled).not.toBeVisible();

		// Show unenrolled students
		await toggleButton.click();
		await expect(toggleButton).toHaveAttribute('aria-label', 'Hide unenrolled students');
		await expect(enrolled).toBeVisible();
		await expect(unEnrolled).toBeVisible();

		// Hide unenrolled students again
		await toggleButton.click();
		await expect(toggleButton).toHaveAttribute('aria-label', 'Show unenrolled students');
		await expect(enrolled).toBeVisible();
		await expect(unEnrolled).not.toBeVisible();
	});
});

// ============================================
// TEACHER AUTHORIZATION TESTS
// ============================================

test.describe('Teacher User - Unenrolled Toggle Visibility @teacher-evaluations @sequential @hwis', () => {
	test.use({ role: 'teacher' });

	let suffix: string;
	let enrolledStudentName: string;
	let unenrolledStudentName: string;
	let e2eTag: string;
	let testEntity = false;
	let enrolled: Locator;
	let unEnrolled: Locator;
	let page: import('@playwright/test').Page;

	test.beforeEach(async ({ page: p }) => {
		page = p;
		suffix = getTestSuffix('teacherToggle');
		e2eTag = `e2e-test_${suffix}`;
		enrolledStudentName = `Enrolled_${suffix}`;
		unenrolledStudentName = `Unenrolled_${suffix}`;
		const enrolledStudentId = `SE_ENROLLED_${suffix}`;
		const unenrolledStudentId = `SE_UNENROLLED_${suffix}`;

		const enrolledResult = await createStudentWithEvaluations({
			studentId: enrolledStudentId,
			englishName: enrolledStudentName,
			chineseName: '已入學',
			grade: 10,
			status: 'Enrolled',
			e2eTag
		});
		if (enrolledResult && typeof enrolledResult === 'object' && 'error' in enrolledResult) {
			throw new Error(`Failed to create enrolled student: ${String(enrolledResult.error)}`);
		}
		testEntity = true;

		const unenrolledResult = await createStudentWithEvaluations({
			studentId: unenrolledStudentId,
			englishName: unenrolledStudentName,
			chineseName: '未入學',
			grade: 10,
			status: 'Not Enrolled',
			e2eTag
		});
		if (unenrolledResult && typeof unenrolledResult === 'object' && 'error' in unenrolledResult) {
			throw new Error(`Failed to create unenrolled student: ${String(unenrolledResult.error)}`);
		}

		await page.goto('/evaluations');
		await page.waitForSelector('body.hydrated');
		await expect(page.getByTestId('evaluations.empty')).not.toBeVisible();

		enrolled = page.locator('[data-testid^="evaluations.card-"]', {
			has: page.locator(`text="${enrolledStudentName}"`)
		});
		unEnrolled = page.locator('[data-testid^="evaluations.card-"]', {
			has: page.locator(`text="${unenrolledStudentName}"`)
		});
	});

	test.afterEach(async () => {
		if (testEntity) await cleanupByTag('all', e2eTag);
	});

	test('teacher sees only enrolled students and has no unenrolled toggle', async () => {
		await expect(page.getByTestId('evaluations.sort')).toBeVisible();
		await expect(page.getByTestId('evaluations.details')).toBeVisible();
		await expect(page.getByTestId('evaluations.unenrolled')).not.toBeVisible();

		await expect(enrolled).toBeVisible();
		await expect(unEnrolled).not.toBeVisible();
	});
});
