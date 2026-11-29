import { expect, type Page } from '@playwright/test';
import { NewEvaluationPage } from './NewEvaluationPage';

export class AdminWeeklyReportsPage {
	constructor(public page: Page) {}

	async goto() {
		await this.page.goto('/admin/weekly-reports');
		await this.page.waitForSelector('body.hydrated');
		await expect(this.page.getByTestId('weekly-reports.root')).toBeVisible();
	}

	async waitForReportsToLoad() {
		await expect(this.page.getByTestId('weekly-reports.loading')).toBeHidden();
	}

	async expectTableVisible() {
		await expect(this.page.getByTestId('weekly-reports.table')).toBeVisible();
	}

	async getRowCount(): Promise<number> {
		const rows = this.page.locator('tbody tr');
		return await rows.count();
	}

	async openFirstReport() {
		await this.expectTableVisible();
		await this.page.locator('[data-testid^="weekly-reports.row."]').first().click();
		await expect(this.page.getByTestId('weekly-reports.dialog')).toBeVisible();
		await expect(this.page.getByTestId('weekly-reports.dialog.loading')).toBeHidden();
	}

	async expectDialogVisible() {
		await expect(this.page.getByTestId('weekly-reports.dialog')).toBeVisible();
	}

	async expectDialogHidden() {
		await expect(this.page.getByTestId('weekly-reports.dialog')).not.toBeVisible();
	}

	async sortByName() {
		await this.page.getByTestId('weekly-reports.dialog.sort-name').click();
	}

	async sortByGrade() {
		await this.page.getByTestId('weekly-reports.dialog.sort-grade').click();
	}

	async closeWithXButton() {
		await this.page.getByTestId('weekly-reports.dialog.close-x').click();
	}

	async closeWithCloseButton() {
		await this.page.getByTestId('weekly-reports.dialog.close-button').click();
	}

	async closeWithEscape() {
		await this.page.keyboard.press('Escape');
	}

	// Navigate to evaluation form to create an evaluation
	async gotoNewEvaluation() {
		await this.page.goto('/evaluations/new');
		await this.page.waitForSelector('body.hydrated');
		return new NewEvaluationPage(this.page);
	}
}
