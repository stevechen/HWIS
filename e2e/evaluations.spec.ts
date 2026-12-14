import { test, expect } from './fixtures';
import { getTestSuffix } from './helpers';
import {
	createStudent,
	createStudentWithEvaluations,
	createCategory,
	cleanupByTag
} from './convex-client';
import { NewEvaluationPage, TeacherEvaluationsPage } from './pages';

test.describe('Evaluations - Select Student @hwis', () => {
	test.use({ role: 'teacher' });

	let suffix: string;
	let e2eTag: string;
	let studentId: string;
	let studentName: string;
	let testStudent = false;
	let evalsPage: NewEvaluationPage;

	test.beforeEach(async ({ page }) => {
		evalsPage = new NewEvaluationPage(page);
		testStudent = false;
		suffix = getTestSuffix('selectStudent');
		e2eTag = `e2e-test_${suffix}`;
		studentId = `SE_${suffix}`;
		studentName = `SelectMe_${suffix}`;

		await createStudent({
			studentId,
			englishName: studentName,
			chineseName: ' seçme',
			grade: 10,
			status: 'Enrolled',
			e2eTag
		});
		testStudent = true;

		await evalsPage.goto();
		await expect(evalsPage.page.getByText('Loading students...')).not.toBeVisible();
		await expect(evalsPage.page.getByRole('list', { name: 'Students' })).toBeVisible();
		await expect(evalsPage.page.getByText('1. Select Students')).toBeVisible();

		await evalsPage.searchStudent(studentName.toLowerCase());
		const studentRow = evalsPage.page.getByRole('button', {
			name: new RegExp(studentName, 'i')
		});
		await expect(studentRow).toBeVisible();
	});

	test.afterEach(async () => {
		if (testStudent) await cleanupByTag('all', e2eTag);
	});

	test('allows selecting a student', async () => {
		const studentRow = evalsPage.page.getByRole('button', {
			name: new RegExp(studentName, 'i')
		});
		await expect(studentRow).toBeVisible();

		await studentRow.click();

		await evalsPage.expectStudentSelected(studentName);
	});
});

test.describe('Evaluations - Submit Success @hwis', () => {
	test.use({ role: 'teacher' });

	let suffix: string;
	let e2eTag: string;
	let studentId: string;
	let secondStudentId: string;
	let categoryName: string;
	let studentName: string;
	let secondStudentName: string;
	let testData = false;
	let evalsPage: NewEvaluationPage;

	test.beforeEach(async ({ page }) => {
		evalsPage = new NewEvaluationPage(page);
		testData = false;
		suffix = getTestSuffix('submit');
		e2eTag = `e2e-test_${suffix}`;
		studentId = `SE_${suffix}`;
		secondStudentId = `SE2_${suffix}`;
		categoryName = `TestCategory_${suffix}`;
		studentName = `Submit_${suffix}`;
		secondStudentName = `SubmitTwo_${suffix}`;

		await createCategory({
			name: categoryName,
			e2eTag
		});

		await createStudent({
			studentId,
			englishName: studentName,
			chineseName: ' gönder',
			grade: 10,
			status: 'Enrolled',
			e2eTag
		});
		await createStudent({
			studentId: secondStudentId,
			englishName: secondStudentName,
			chineseName: ' gönder2',
			grade: 10,
			status: 'Enrolled',
			e2eTag
		});
		testData = true;

		await evalsPage.goto();
		await expect(evalsPage.page.getByText('Loading students...')).not.toBeVisible();

		await evalsPage.searchStudent(studentName.toLowerCase());
	});

	test.afterEach(async () => {
		if (testData) await cleanupByTag('all', e2eTag);
	});

	test('successfully submits evaluation @smoke', async () => {
		const studentRow = evalsPage.page.getByRole('button', { name: studentName });
		await studentRow.click();
		await evalsPage.expectStudentSelected(studentName);

		await evalsPage.selectCategory(categoryName);
		await evalsPage.submit();

		await evalsPage.expectSubmitSuccess();
	});

	test('submits a bulk evaluation for multiple selected students', async () => {
		await evalsPage.searchStudent(suffix.toLowerCase());
		await evalsPage.selectStudent(studentName);
		await evalsPage.selectStudent(secondStudentName);
		await evalsPage.expectStudentSelected(studentName);
		await evalsPage.expectStudentSelected(secondStudentName);

		await evalsPage.selectCategory(categoryName);
		await evalsPage.selectPoint(2);
		await evalsPage.submit();

		await evalsPage.expectSubmitSuccess();
		await expect(
			evalsPage.page.getByRole('button', { name: `Evaluation for ${studentName}` })
		).toBeVisible();
		await expect(
			evalsPage.page.getByRole('button', { name: `Evaluation for ${secondStudentName}` })
		).toBeVisible();
	});
});

test.describe('Evaluations - UI Controls @sequential @hwis', () => {
	test.use({ role: 'teacher' });

	let suffix: string;
	let e2eTag: string;
	let studentId: string;
	let englishName: string;
	let testData = false;
	let evalsPage: TeacherEvaluationsPage;

	test.beforeEach(async ({ page }) => {
		evalsPage = new TeacherEvaluationsPage(page);
		testData = false;
		suffix = getTestSuffix('evalUI');
		e2eTag = `e2e-test_${suffix}`;
		studentId = `STU_${suffix}`;
		englishName = `UIName_${suffix}`;

		await createStudentWithEvaluations({
			studentId,
			englishName,
			chineseName: ' ogrenci',
			grade: 10,
			status: 'Enrolled',
			e2eTag
		});
		testData = true;

		await evalsPage.goto();
		await expect(evalsPage.page.getByText('Loading history...')).not.toBeVisible();
		await expect(evalsPage.page.getByRole('region', { name: 'Evaluations' })).toBeVisible();
	});

	test.afterEach(async () => {
		if (testData) await cleanupByTag('all', e2eTag);
	});

	test('can navigate to student detail by clicking card', async () => {
		const card = evalsPage.page.getByRole('button', {
			name: `Evaluation for ${englishName}`
		});
		await expect(card).toBeVisible();

		await card.click();

		await expect(evalsPage.page).toHaveURL(/.*evaluations\/student\/.*/);
	});
});
