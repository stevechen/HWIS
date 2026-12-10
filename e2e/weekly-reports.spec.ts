import { test, expect } from './fixtures';
import {
	createWeeklyReportTestData,
	cleanupWeeklyReportTestData,
	createStudent,
	createCategory
} from './convex-client';
import { getTestSuffix, getUniqueTag } from './helpers';
import { AdminWeeklyReportsPage } from './pages';

test.describe('Weekly Reports - Data Display @weekly @sequential @hwis', () => {
	test.use({ role: 'admin' });

	let e2eTag: string;
	let testData = false;
	let reportsPage: AdminWeeklyReportsPage;

	test.beforeEach(async ({ page }) => {
		reportsPage = new AdminWeeklyReportsPage(page);
		e2eTag = getUniqueTag('weekly-report');
		await cleanupWeeklyReportTestData(e2eTag);
		const createResult = await createWeeklyReportTestData(e2eTag);
		if (!createResult || (typeof createResult === 'object' && 'error' in createResult)) {
			throw new Error(`Failed to create weekly report test data: ${JSON.stringify(createResult)}`);
		}
		testData = true;

		await reportsPage.goto();
		await reportsPage.waitForReportsToLoad();
	});

	test.afterEach(async () => {
		if (testData) await cleanupWeeklyReportTestData(e2eTag);
	});

	test('displays real Convex data with 5 weeks of reports', async () => {
		await reportsPage.expectTableVisible();

		const rowCount = await reportsPage.getRowCount();
		expect(rowCount).toBeGreaterThanOrEqual(5);
	});
});

test.describe('Weekly Reports - Dialog Interactions @weekly @sequential @hwis', () => {
	test.use({ role: 'admin' });

	let e2eTag: string;
	let testData = false;
	let reportsPage: AdminWeeklyReportsPage;

	test.beforeEach(async ({ page }) => {
		reportsPage = new AdminWeeklyReportsPage(page);
		e2eTag = getUniqueTag('weekly-report');
		await cleanupWeeklyReportTestData(e2eTag);
		const createResult = await createWeeklyReportTestData(e2eTag);
		if (!createResult || (typeof createResult === 'object' && 'error' in createResult)) {
			throw new Error(`Failed to create weekly report test data: ${JSON.stringify(createResult)}`);
		}
		testData = true;

		await reportsPage.goto();
		await reportsPage.waitForReportsToLoad();

		await reportsPage.openFirstReport();
	});

	test.afterEach(async () => {
		if (testData) await cleanupWeeklyReportTestData(e2eTag);
	});

	test('opens report dialog, filters students, sorts columns, and exports CSV', async ({
		page
	}) => {
		await reportsPage.expectDialogVisible();
		await expect(reportsPage.page.getByTestId('weekly-reports.dialog.title')).toContainText(
			'Report'
		);

		const studentRows = page.locator(
			'[data-testid="weekly-reports.dialog.student-table"] tbody tr'
		);
		await expect(studentRows.first()).toBeVisible();
		const initialCount = await studentRows.count();
		expect(initialCount).toBeGreaterThan(0);

		// Name filter narrows rows to matching student and shows empty state on non-match
		const firstStudentName = (await studentRows.first().locator('td').nth(2).textContent())?.trim();
		expect(firstStudentName).toBeTruthy();

		const nameFilter = page.getByTestId('weekly-reports.dialog.filter-name');
		await nameFilter.fill('ZZZ_NoSuchStudent_9999');
		await expect(page.getByTestId('weekly-reports.dialog.empty')).toBeVisible();

		await nameFilter.fill(firstStudentName!);
		await expect(studentRows.first()).toContainText(firstStudentName!);
		await nameFilter.fill('');
		await expect(studentRows).toHaveCount(initialCount);

		// Grade filter narrows rows to the selected grade
		const gradeFilter = page.getByTestId('weekly-reports.dialog.filter-grade');
		const optionValue = await gradeFilter.evaluate((select: HTMLSelectElement) => {
			const option = Array.from(select.options).find((o) => o.value && o.value !== '');
			return option?.value ?? '';
		});
		expect(optionValue).toBeTruthy();
		await gradeFilter.selectOption(optionValue);
		const filteredGrades = await studentRows.locator('td:nth-child(2)').allTextContents();
		expect(filteredGrades.length).toBeGreaterThan(0);
		for (const g of filteredGrades) {
			expect(g.trim()).toBe(optionValue);
		}
		await gradeFilter.selectOption('');

		// Sorting by Name toggles asc -> desc and reverses row order when >1 student
		const namesAsc = (await studentRows.locator('td:nth-child(3)').allTextContents()).map((s) =>
			s.trim()
		);
		await reportsPage.sortByName();
		const namesDesc = (await studentRows.locator('td:nth-child(3)').allTextContents()).map((s) =>
			s.trim()
		);
		if (namesAsc.length > 1 && new Set(namesAsc).size > 1) {
			expect(namesDesc).toEqual([...namesAsc].reverse());
		}

		// Sorting by Grade shows sort indicator on grade button
		await reportsPage.sortByGrade();
		await expect(page.getByTestId('weekly-reports.dialog.sort-grade').locator('svg')).toBeVisible();

		// Export triggers a real CSV download
		const exportButton = page.getByTestId('weekly-reports.dialog.export-button');
		const [download] = await Promise.all([page.waitForEvent('download'), exportButton.click()]);
		expect(download.suggestedFilename()).toMatch(/^weekly-report-.*\.csv$/);
	});

	test('closes dialog via close button, X button, and Escape key', async () => {
		await reportsPage.closeWithCloseButton();
		await reportsPage.expectDialogHidden();

		await reportsPage.openFirstReport();
		await reportsPage.closeWithXButton();
		await reportsPage.expectDialogHidden();

		await reportsPage.openFirstReport();
		await reportsPage.closeWithEscape();
		await reportsPage.expectDialogHidden();
	});
});

test.describe('Weekly Reports - Create Report @weekly @sequential @hwis', () => {
	test.use({ role: 'admin' });

	let suffix: string;
	let studentId: string;
	let e2eTag: string;
	let testData = false;
	let reportsPage: AdminWeeklyReportsPage;

	test.beforeEach(async ({ page }) => {
		reportsPage = new AdminWeeklyReportsPage(page);
		suffix = getTestSuffix('createReport');
		studentId = `WR_${suffix}`;
		e2eTag = getUniqueTag('weekly-report');
		// Create a student and category for evaluation
		await createStudent({
			studentId,
			englishName: `WeeklyReport_${suffix}`,
			chineseName: '週報測試',
			grade: 10,
			status: 'Enrolled',
			e2eTag
		});

		// Create category
		const categoryName = `TestCategory_${suffix}`;
		await createCategory({
			name: categoryName,
			e2eTag
		});

		// Seed completed weeks so the list has content to compare against.
		await createWeeklyReportTestData(e2eTag);

		testData = true;
	});

	test.afterEach(async () => {
		if (testData) await cleanupWeeklyReportTestData(e2eTag);
	});

	test('does not add an in-progress week to the report list', async ({ page }) => {
		await reportsPage.goto();
		await reportsPage.waitForReportsToLoad();

		const weekIdsBefore = await page
			.locator('[data-testid^="weekly-reports.row."]')
			.evaluateAll((rows) => rows.map((row) => row.getAttribute('data-testid')));
		expect(weekIdsBefore.length).toBeGreaterThanOrEqual(5);

		// Navigate to evaluations page to create an evaluation
		const evalPage = await reportsPage.gotoNewEvaluation();

		// Search for and select the student
		await evalPage.searchStudent(`WeeklyReport_${suffix}`.toLowerCase());
		const studentRow = page.getByTestId(`evaluations-new.student-row-WeeklyReport_${suffix}`);
		await expect(studentRow).toBeVisible();
		await studentRow.click();
		await evalPage.expectStudentSelected(`WeeklyReport_${suffix}`);

		// Select category
		const categoryName = `TestCategory_${suffix}`;
		await evalPage.selectCategory(categoryName);

		// Submit the evaluation
		await evalPage.submit();

		// Should redirect to evaluations page after successful submission
		await expect(page).toHaveURL('/evaluations');
		await page.waitForSelector('body.hydrated');

		// Now navigate to weekly reports: the current (in-progress) week must not
		// appear, so every previously listed week is unchanged.
		await reportsPage.goto();
		await reportsPage.waitForReportsToLoad();
		await reportsPage.openFirstReport();

		const weekIdsAfter = await page
			.locator('[data-testid^="weekly-reports.row."]')
			.evaluateAll((rows) => rows.map((row) => row.getAttribute('data-testid')));
		expect(weekIdsAfter).toEqual(weekIdsBefore);
	});
});

test.describe('Weekly Reports - Update Report @weekly @sequential @hwis', () => {
	test.use({ role: 'admin' });

	let suffix: string;
	let studentId: string;
	let categoryName: string;
	let e2eTag: string;
	let testData = false;
	let reportsPage: AdminWeeklyReportsPage;

	test.beforeEach(async ({ page }) => {
		reportsPage = new AdminWeeklyReportsPage(page);
		suffix = getTestSuffix('updateReport');
		studentId = `WR_UPDATE_${suffix}`;
		categoryName = `UpdateCategory_${suffix}`;
		e2eTag = getUniqueTag('weekly-report');
		// Create student
		await createStudent({
			studentId,
			englishName: `UpdateReport_${suffix}`,
			chineseName: '更新週報',
			grade: 11,
			status: 'Enrolled',
			e2eTag
		});

		// Create category
		await createCategory({
			name: categoryName,
			e2eTag
		});

		// Seed completed weeks: the list only shows finished weeks now.
		await createWeeklyReportTestData(e2eTag);

		testData = true;

		// Create first evaluation
		const evalPage = await reportsPage.gotoNewEvaluation();

		// Search and select student
		await evalPage.searchStudent(`UpdateReport_${suffix}`.toLowerCase());
		const studentRow = page.getByTestId(`evaluations-new.student-row-UpdateReport_${suffix}`);
		await expect(studentRow).toBeVisible();
		await studentRow.click();
		await evalPage.expectStudentSelected(`UpdateReport_${suffix}`);

		// Select category
		await evalPage.selectCategory(categoryName);

		// Submit first evaluation
		await evalPage.submit();
		await expect(page).toHaveURL('/evaluations');
	});

	test.afterEach(async () => {
		if (testData) await cleanupWeeklyReportTestData(e2eTag);
	});

	test('keeps completed reports stable while in-progress evaluations change', async ({ page }) => {
		// Navigate to weekly reports and get initial report data
		await reportsPage.goto();
		await reportsPage.waitForReportsToLoad();
		await reportsPage.openFirstReport();
		await reportsPage.expectDialogVisible();

		const studentRowBefore = page
			.locator('[data-testid="weekly-reports.dialog.student-table"] tbody tr')
			.filter({ hasText: `UpdateReport_${suffix}` });
		await expect(studentRowBefore).toBeVisible();
		await expect(studentRowBefore).toContainText('1');

		await reportsPage.closeWithEscape();
		await reportsPage.expectDialogHidden();

		// Create second evaluation for the same student (this updates the weekly report)
		const evalPage = await reportsPage.gotoNewEvaluation();
		await evalPage.searchStudent(`UpdateReport_${suffix}`.toLowerCase());
		const studentRow2 = page.getByTestId(`evaluations-new.student-row-UpdateReport_${suffix}`);
		await expect(studentRow2).toBeVisible();
		await studentRow2.click();
		await evalPage.expectStudentSelected(`UpdateReport_${suffix}`);
		await evalPage.selectCategory(categoryName);
		await evalPage.submit();
		await expect(page).toHaveURL('/evaluations');

		// Navigate back to weekly reports and verify the student's points incremented to 2
		await reportsPage.goto();
		await reportsPage.waitForReportsToLoad();
		// Open the report again: it is unchanged, and the in-progress evaluations
		// do not leak into a completed week.
		await reportsPage.openFirstReport();
		await reportsPage.expectDialogVisible();

		// Verify dialog header contains "Name" column
		await expect(
			page.getByTestId('weekly-reports.dialog').getByRole('columnheader', { name: /Name/i })
		).toBeVisible();
		await expect(
			page.getByTestId('weekly-reports.dialog').getByText(`UpdateReport_${suffix}`)
		).toHaveCount(0);
	});
});
