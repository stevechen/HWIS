import { expect, type Page } from '@playwright/test';

export class AdminClassesPage {
	constructor(public page: Page) {}

	async goto() {
		await this.page.goto('/admin/classes');
		await this.page.waitForSelector('body.hydrated');
		await expect(this.page.getByTestId('admin-classes.grade-7.add-button')).toBeVisible();
	}

	getClassRegion(name: string) {
		return this.page.getByRole('region', { name });
	}

	async simulateDragAndDrop(sourceLabel: string, targetLabel: string) {
		return this.page.evaluate(
			({ sourceLabel, targetLabel }: { sourceLabel: string; targetLabel: string }) => {
				const source = Array.from(document.querySelectorAll('[role="button"]')).find(
					(el) =>
						el.textContent?.includes(sourceLabel) && el.getAttribute('aria-label')?.includes('Move')
				) as HTMLElement | undefined;
				const target = Array.from(document.querySelectorAll('[role="region"]')).find(
					(el) => el.getAttribute('aria-label') === targetLabel
				) as HTMLElement | undefined;
				if (!source || !target) return false;

				const dt = new DataTransfer();

				source.dispatchEvent(
					new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt })
				);

				target.dispatchEvent(
					new DragEvent('dragenter', { bubbles: true, cancelable: true, dataTransfer: dt })
				);

				target.dispatchEvent(
					new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt })
				);

				target.dispatchEvent(
					new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt })
				);

				source.dispatchEvent(
					new DragEvent('dragend', { bubbles: true, cancelable: true, dataTransfer: dt })
				);

				return true;
			},
			{ sourceLabel, targetLabel }
		);
	}
}
