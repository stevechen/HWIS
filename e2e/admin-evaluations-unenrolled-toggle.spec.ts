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

// ============================================
// EDGE CASE TESTS
// ============================================

test.describe('Unenrolled Toggle - Edge Cases @edge-cases @sequential @hwis', () => {
	test.use({ role: 'admin' });

	let suffix: string;
	let e2eTag: string;
	let testEntity = false;
	let student1Name: string;
	let student2Name: string;
	let student1Id: string;
	let student2Id: string;
	let evalsPage: AdminEvaluationsPage;

	test.beforeEach(async ({ page }) => {
		evalsPage = new AdminEvaluationsPage(page);
		suffix = getTestSuffix('edgeAllEnrolled');
		e2eTag = `e2e-test_${suffix}`;
		student1Name = `Student1_${suffix}`;
		student2Name = `Student2_${suffix}`;
		student1Id = `SE_STUDENT1_${suffix}`;
		student2Id = `SE_STUDENT2_${suffix}`;

		await createStudentWithEvaluations({
			studentId: student1Id,
			englishName: student1Name,
			chineseName: '學生1',
			grade: 10,
			status: 'Enrolled',
			e2eTag
		});

		await createStudentWithEvaluations({
			studentId: student2Id,
			englishName: student2Name,
			chineseName: '學生2',
			grade: 11,
			status: 'Enrolled',
			e2eTag
		});

		testEntity = true;

		await evalsPage.goto();
		await evalsPage.expectLoadingHidden();
	});

	test.afterEach(async () => {
		if (testEntity) await cleanupByTag('all', e2eTag);
	});

	test('all students enrolled shows all regardless of toggle state', async () => {
		const student1Card = evalsPage.getAllCards().filter({
			has: evalsPage.page.locator(`text="${student1Name}"`)
		});
		const student2Card = evalsPage.getAllCards().filter({
			has: evalsPage.page.locator(`text="${student2Name}"`)
		});

		await expect(student1Card).toBeVisible();
		await expect(student2Card).toBeVisible();

		const toggle = evalsPage.page.getByTestId('admin-evaluations.unenrolled');
		await toggle.click();
		await expect(student1Card).toBeVisible();
		await expect(student2Card).toBeVisible();

		await toggle.click();
		await expect(student1Card).toBeVisible();
		await expect(student2Card).toBeVisible();
	});
});

// ============================================
// TEACHER NAME TOGGLE TESTS
// ============================================

test.describe('Admin Evaluations - Teacher Name Toggle @admin-evaluations @sequential @hwis', () => {
	test.use({ role: 'admin' });

	let suffix: string;
	let e2eTag: string;
	let testEntity = false;
	let studentName: string;
	let evalsPage: AdminEvaluationsPage;

	test.beforeEach(async ({ page }) => {
		evalsPage = new AdminEvaluationsPage(page);
		suffix = getTestSuffix('teacherNameToggle');
		e2eTag = `e2e-test_${suffix}`;
		studentName = `Student_${suffix}`;
		const studentId = `SE_STUDENT_${suffix}`;

		await createStudentWithEvaluations({
			studentId,
			englishName: studentName,
			chineseName: 'Student',
			grade: 10,
			status: 'Enrolled',
			e2eTag
		});
		testEntity = true;

		await evalsPage.goto();
		await evalsPage.expectLoadingHidden();
		await evalsPage.expectTimelineVisible();
	});

	test.afterEach(async () => {
		if (testEntity) await cleanupByTag('all', e2eTag);
	});

	test('toggles teacher name visibility on evaluation cards and updates aria-label', async () => {
		const toggleButton = evalsPage.page.getByTestId('admin-evaluations.toggle-teacher-name');
		const studentCard = evalsPage.getAllCards().filter({
			has: evalsPage.page.locator(`text="${studentName}"`)
		});
		await expect(studentCard).toBeVisible();
		// Teacher name renders in the timeline entry's metadata column (first child of the row grid),
		// while the card itself renders the student's User icon.
		const timelineRow = evalsPage.page.locator('.grid').filter({ has: studentCard }).first();
		const teacherMetaIcon = timelineRow.locator('> div').first().locator('.lucide-user');

		// Hidden by default
		await expect(toggleButton).toHaveAttribute('aria-label', 'Show teacher name');
		await expect(teacherMetaIcon).toHaveCount(0);

		// Show teacher names on timeline entries
		await toggleButton.click();
		await expect(toggleButton).toHaveAttribute('aria-label', 'Hide teacher name');
		await expect(teacherMetaIcon).toBeVisible();

		// Hide teacher names again
		await toggleButton.click();
		await expect(toggleButton).toHaveAttribute('aria-label', 'Show teacher name');
		await expect(teacherMetaIcon).toHaveCount(0);
	});
});
