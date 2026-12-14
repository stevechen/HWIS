import { expect, type Page } from '@playwright/test';

export class TeacherEvaluationsPage {
	constructor(public page: Page) {}

	async goto() {
		await this.page.goto('/evaluations');
		await this.page.waitForSelector('body.hydrated');
		await expect(this.page.getByTestId('evaluations.filter-student')).toBeVisible();
	}
}
