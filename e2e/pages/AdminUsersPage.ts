import { expect, type Page } from '@playwright/test';

export class AdminUsersPage {
	constructor(public page: Page) {}

	async goto() {
		await this.page.goto('/admin/users');
		await this.page.waitForSelector('body.hydrated');
		await expect(this.page.getByTestId('admin-users.root')).toBeVisible();
	}

	async goToTab(tab: 'Pending' | 'Deactivated' | 'Active') {
		await this.page.getByRole('tab', { name: new RegExp(`^${tab}`) }).click();
	}

	enabledRoleDropdowns() {
		return this.page.getByRole('combobox', { name: /select role for/i, disabled: false });
	}
}
