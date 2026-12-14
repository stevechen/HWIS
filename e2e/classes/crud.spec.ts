import { test, expect } from '../fixtures';
import { getTestSuffix, getUniqueTag } from '../helpers';
import { cleanupByTag, createStudent, createClass } from '../convex-client';
import { AdminClassesPage } from '../pages';

test.describe('Classes CRUD @hwis', () => {
	test.use({ role: 'admin' });

	let e2eTag: string;
	let testDataCreated = false;
	let classesPage: AdminClassesPage;

	test.beforeEach(async ({ page }) => {
		classesPage = new AdminClassesPage(page);
		e2eTag = getUniqueTag('classCrud');
		testDataCreated = false;
		await classesPage.goto();
		await expect(classesPage.page.getByText('G7', { exact: true })).toBeVisible();
	});

	test.afterEach(async () => {
		if (testDataCreated) {
			await cleanupByTag('all', e2eTag);
		}
	});

	test('can add and delete a new class in a grade', async () => {
		const initialClasses = await classesPage.page.getByRole('region', { name: /Class 7/ }).count();
		const addButton = classesPage.page
			.locator('button[aria-label*="Add class to grade 7"]')
			.first();
		await expect(addButton).toBeVisible();
		await addButton.click();

		const dialog = classesPage.page.getByRole('dialog');
		await expect(dialog).toBeVisible();
		await dialog.getByRole('button', { name: /add class/i }).click();
		await expect(dialog).not.toBeVisible();

		const newClassCard = classesPage.page.getByRole('region', { name: 'Class 7-2', exact: true });
		await expect(newClassCard).toBeVisible();
		const newClasses = await classesPage.page.getByRole('region', { name: /Class 7/ }).count();
		expect(newClasses).toBeGreaterThan(initialClasses);

		// Clean up the newly added class so it does not leak into subsequent tests
		await newClassCard.locator('button').click();
		const confirmDialog = classesPage.page.getByRole('dialog');
		await expect(confirmDialog).toBeVisible();
		await confirmDialog.getByRole('button', { name: /delete/i }).click();
		await expect(newClassCard).not.toBeVisible();
	});

	test('class with enrolled students shows warning dialog when attempting deletion', async () => {
		const className = `9${Date.now().toString().slice(-4)}`;
		await createClass({ grade: 7, class: className, e2eTag });
		const suffix = getTestSuffix('classDelTest');
		await createStudent({
			studentId: `7${Date.now().toString().slice(-6)}`,
			englishName: `TestStudent_${suffix}`,
			grade: 7,
			class: className,
			e2eTag
		});
		testDataCreated = true;

		const classCard = classesPage.page.getByRole('region', {
			name: `Class 7-${className}`
		});
		await expect(classCard).toBeVisible();
		await expect(classCard.getByText(`TestStudent_${suffix}`)).toBeVisible();
		const deleteButton = classCard.locator('button');
		await deleteButton.click();
		await expect(
			classesPage.page.getByRole('heading', { name: 'Cannot Delete Class' })
		).toBeVisible();
		await expect(
			classesPage.page.getByText(
				'To delete this class, please first remove or reassign these students to another class.'
			)
		).toBeVisible();
	});
});
