import { test, expect } from '../fixtures';
import { getTestSuffix, getUniqueTag, getTestStudentId } from '../helpers';
import { cleanupByTag, createStudent, createClass } from '../convex-client';
import { AdminClassesPage } from '../pages';

test.describe('Drag and Drop Student Movement @hwis', () => {
	test.use({ role: 'admin' });

	let e2eTag: string;
	let testDataCreated = false;
	let classesPage: AdminClassesPage;

	test.beforeEach(async ({ page }) => {
		classesPage = new AdminClassesPage(page);
		e2eTag = getUniqueTag('dragDrop');
		testDataCreated = false;
		await classesPage.goto();
	});

	test.afterEach(async () => {
		if (testDataCreated) {
			await cleanupByTag('all', e2eTag);
		}
	});

	test('shows alert when dropping student on different grade class', async () => {
		const studentId = getTestStudentId('DD3');
		const suffix = getTestSuffix('crossGrade');
		const englishName = `CrossGrade_${suffix}`;

		await createStudent({
			studentId,
			englishName,
			grade: 7,
			class: '1',
			status: 'Enrolled',
			e2eTag
		});
		const targetClassName = `dd_target_${suffix}`;
		await createClass({ grade: 10, class: targetClassName, e2eTag });
		testDataCreated = true;

		await classesPage.page.getByRole('checkbox', { name: '10' }).check();

		await expect(classesPage.page.getByRole('button', { name: /Move.*CrossGrade/ })).toBeVisible();

		const targetLabel = `Class 10-${targetClassName}`;
		await expect(classesPage.getClassRegion(targetLabel)).toBeVisible();

		const dragged = await classesPage.simulateDragAndDrop(englishName, targetLabel);
		expect(dragged).toBe(true);

		await expect(
			classesPage.page.getByRole('heading', { name: 'Cannot Move Student' })
		).toBeVisible();
		await expect(
			classesPage.page.getByText('Moving students between different grades is not allowed here')
		).toBeVisible();
		await classesPage.page.getByRole('button', { name: 'OK' }).click();
	});
});
