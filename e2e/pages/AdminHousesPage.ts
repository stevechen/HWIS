import { expect, type Page } from '@playwright/test';

export class AdminHousesPage {
	constructor(public page: Page) {}

	async goto() {
		await this.page.goto('/admin/houses');
		await this.page.waitForSelector('body.hydrated');
		await expect(this.page.getByTestId('admin-houses.root')).toBeVisible();
	}

	getHouseColumn(house: 'Heracles' | 'Wukong' | 'Ixbalam' | 'Setna') {
		return this.page.getByTestId(`admin-houses.house-${house}`);
	}

	getOrphanedColumn() {
		return this.page.getByTestId('admin-houses.orphaned');
	}

	async enterSelectionMode() {
		await this.page.getByTestId('admin-houses.select-toggle').click();
		await expect(this.page.getByTestId('admin-houses.bulk-targets')).toBeVisible();
	}

	async selectStudent(studentName: string) {
		const student = this.page.getByTestId(`admin-houses.student-${studentName}`);
		const checkbox = student.getByTestId(`admin-houses.student-${studentName}.checkbox`);
		await checkbox.check();
	}
}
