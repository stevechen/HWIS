import { test, expect } from './fixtures';
import type { Page, Browser } from '@playwright/test';
import {
	useRole,
	setEslRoleByEmail,
	cleanupTestData,
	createEslCohort,
	setEslClassSchedule,
	assignEslTeacher,
	createEslSemester,
	createEslEvent
} from './convex-client';
import type { EslWeekday } from '../src/lib/e2e-utils';
import { getTestSuffix } from './helpers';

/**
 * Full wizard flow (ticket #225, spec #215): admin drives the streamlined
 * single-screen semester setup wizard to create a semester, then a teacher
 * sees the events in the list and calendar views.
 *
 * Date strategy: the wizard flow NEVER hardcodes dates — the suggested
 * term/year are read from the dates dialog and every pick targets enabled
 * calendar cells (gates are refuse-by-construction, so any enabled pick is
 * valid). The edit-wizard probe uses a fixed far-future year so wall-clock
 * independence holds by construction there too.
 *
 * Run targeted: `bun run test:ai -- e2e/wizard-flow.spec.ts`
 */

test.describe('ESL Semester Setup Wizard - Admin to Teacher Flow @esl-wizard @sequential @hwis @esl', () => {
	test.describe.configure({ timeout: 120_000 });

	test.use({ role: 'admin' });

	let testE2eTag: string | null = null;
	const adminEmail = 'admin@hwis.test';
	const teacherEmail = 'teacher@hwis.test';

	test.beforeEach(async () => {
		testE2eTag = null;
		expect(useRole('admin')).toBe(true);
		await setEslRoleByEmail(adminEmail, 'admin');
		await setEslRoleByEmail(teacherEmail, 'teacher');
	});

	test.afterEach(async () => {
		try {
			if (testE2eTag) {
				await cleanupTestData(testE2eTag);
			}
		} catch {
			// Ignore cleanup errors
		}
	});

	function stepCalendarCells(page: Page, prefix: string) {
		return page.locator(`[data-testid^="${prefix}.date-"]:not([disabled])`);
	}

	/**
	 * Ensure an exam range is set in Step3Panel, picking the `fraction`al enabled
	 * start (0 = earliest block, 1 = latest). Skips slots that are already set.
	 * Relies on Step3Panel's auto-advance when the slot is already active.
	 */
	async function ensureExam(page: Page, slot: 'exam-1' | 'exam-2' | 'final', fraction: number) {
		if ((await page.getByTestId(`wizard.step-3-exam-${slot}`).count()) > 0) return;
		const tab = page.getByTestId(`wizard.step-3-tab-${slot}`);
		if (slot === 'final' && (await tab.getAttribute('disabled')) !== null) return;
		if ((await tab.getAttribute('aria-pressed')) !== 'true') {
			await tab.click();
		}

		const cells = stepCalendarCells(page, 'wizard.step-3-calendar');
		await expect(cells.first()).toBeVisible({ timeout: 10000 });
		const count = await cells.count();
		expect(count).toBeGreaterThan(0);
		await cells.nth(Math.min(count - 1, Math.floor(count * fraction))).click();

		// Placing Exam 2 completes all 3 exams (Final is auto-suggested), so
		// SemesterSetupFlow immediately unmounts Step3Panel and opens Step5Panel.
		if (slot === 'exam-2') return;
		const row = page.getByTestId(`wizard.step-3-exam-${slot}`);
		await expect(row).toBeVisible({ timeout: 5000 });
		const commas = ((await row.textContent()) ?? '').split(',').length - 1;
		expect(commas).toBe(slot === 'final' ? 2 : 1);
		if (slot === 'exam-1') {
			// Setting Exam 1 auto-advances directly to Exam 2 without scrolling back up.
			await expect(page.getByTestId('wizard.step-3-tab-exam-2')).toHaveAttribute(
				'aria-pressed',
				'true'
			);
		}
	}

	/**
	 * Arm an unconfigured placeholder or optional school event in the Step 5 dock and
	 * click the first enabled calendar date that accepts it.
	 */
	async function placeStep5Event(page: Page, title: string, pickFraction = 0.25) {
		const dock = page.getByTestId('wizard.step-5-dock');
		const trigger = dock.getByRole('button', { name: title, exact: true });
		await expect(trigger).toBeVisible({ timeout: 5000 });
		await trigger.click();

		const cells = stepCalendarCells(page, 'wizard.step-5-calendar');
		await expect(cells.first()).toBeVisible({ timeout: 10000 });
		const count = await cells.count();
		expect(count).toBeGreaterThan(0);
		const startIdx = Math.min(count - 1, Math.floor(count * pickFraction));
		// Try the preferred offset first, then scan outward (forward then backward) so
		// later events (e.g. G9 Mock 2) stay near their target region instead of jumping to idx 0.
		const indices: number[] = [startIdx];
		for (let offset = 1; indices.length < Math.min(count, 40); offset++) {
			if (startIdx + offset < count) indices.push(startIdx + offset);
			if (startIdx - offset >= 0) indices.push(startIdx - offset);
		}
		for (const idx of indices) {
			await cells.nth(idx).click();
			const placed =
				(await trigger.count()) === 0 || (await trigger.getAttribute('aria-pressed')) === 'false';
			if (!placed) continue;
			if (/^G9 Mock \d+$/.test(title)) {
				// Placing an unplaced G9 Mock auto-opens the per-day periods dialog; save to confirm.
				const popover = page.getByTestId('wizard.step-5-edit-popover');
				await expect(popover).toBeVisible({ timeout: 5000 });
				await popover.getByRole('button', { name: 'Save changes' }).click();
				await expect(popover).not.toBeVisible({ timeout: 5000 });
			}
			return;
		}
		throw new Error(`Could not place "${title}" on Step 5 calendar`);
	}

	test('Admin creates semester via wizard → Teacher sees events in list and calendar', async ({
		page,
		browser
	}: {
		page: Page;
		browser: Browser;
	}) => {
		const tag = `e2e-wizard-s2-${getTestSuffix('wizardFlow')}`;
		testE2eTag = tag;

		// --- Admin: Open single-screen wizard & confirm dates dialog ---
		const term = 'S2';
		let schoolYear = '';
		await test.step('Admin confirms semester dates', async () => {
			await page.goto(`/esl/admin/semesters/new/wizard?e2eTag=${tag}`);
			await page.waitForSelector('body.hydrated');
			await expect(page.getByTestId('wizard.root')).toBeVisible();
			await expect(page.getByTestId('wizard.title')).toHaveText('Semester setup');

			const dialog = page.getByTestId('wizard.semester-dates-dialog');
			await expect(dialog).toBeVisible();

			// Pick S2 so the wizard uses real official ROC 116 holidays without colliding
			// with a persistent dev S1 semester in the same school year.
			await dialog.getByTestId('wizard.step-1-term-S2').click();
			schoolYear = (
				(await dialog.getByTestId('wizard.step-1-school-year').textContent()) ?? ''
			).trim();
			expect(schoolYear).toMatch(/^\d{4}-\d{4}$/);

			const startDateText = await dialog.getByTestId('wizard.step-1-start-date').textContent();
			expect(startDateText).not.toContain('—');
			const endDateText = await dialog.getByTestId('wizard.step-2-end-summary').textContent();
			expect(endDateText).not.toContain('—');

			await dialog.getByTestId('wizard.semester-dates-save').click();
			await expect(dialog).not.toBeVisible();
		});

		// --- Holiday auto-import finishes and Step 3 exam selection appears ---
		await test.step('Choose Exam 1 and Exam 2 dates (Final auto-suggested)', async () => {
			await expect(page.getByRole('heading', { name: 'Choose exam dates' })).toBeVisible({
				timeout: 30000
			});
			await ensureExam(page, 'exam-1', 0.25);
			await ensureExam(page, 'exam-2', 0.5);
			await expect(page.getByTestId('wizard.step-5-panel')).toBeVisible({ timeout: 10000 });
		});

		// --- Single-screen calendar editor: place remaining required events, inline edit, save ---
		let semesterId = '';
		const mockCount = 2;
		await test.step('Place remaining events, edit Sports Day note, and save semester', async () => {
			const calendar = page.getByTestId('wizard.step-5-calendar');
			await expect(calendar).toContainText('Start of school');
			await expect(calendar).toContainText('Exam 1');
			await expect(calendar).toContainText('Exam 2');
			await expect(calendar).toContainText('Quiz 1');
			await expect(calendar).toContainText('Quiz 2');
			await expect(calendar).toContainText('Quiz 3');
			await expect(calendar).toContainText('Quiz 5');
			await expect(calendar).toContainText('Passport Check');
			await expect(calendar).toContainText('Workbook Check');

			// Place G9 mocks and Sports Day (quizzes and end-of-term checks auto-select from exams).
			for (let m = 1; m <= mockCount; m++) {
				await placeStep5Event(page, `G9 Mock ${m}`, m * 0.2);
			}
			await placeStep5Event(page, 'Sports Day', 0.2);

			await expect(calendar).toContainText('G9 Mock 1');

			// Inline edit: change Sports Day note and verify it persists in popover.
			await calendar.getByRole('button', { name: 'Edit Sports Day' }).click();
			await expect(page.getByTestId('wizard.step-5-edit-popover')).toBeVisible();
			await page.getByPlaceholder('Optional detail').fill('E2E field day');
			await page.getByRole('button', { name: 'Save changes' }).click();
			await calendar.getByRole('button', { name: 'Edit Sports Day' }).click();
			await expect(page.getByPlaceholder('Optional detail')).toHaveValue('E2E field day');
			await page
				.getByTestId('wizard.step-5-edit-popover')
				.getByRole('button', { name: 'Cancel', exact: true })
				.click();

			const saveButton = page.getByTestId('wizard.step-5-save');
			await expect(saveButton).toBeEnabled({ timeout: 5000 });
			await saveButton.click();
			await expect(page.getByTestId('wizard.step-5-save-success')).toBeVisible({
				timeout: 30000
			});
			const href = await page.getByTestId('wizard.step-5-semester-link').getAttribute('href');
			expect(href).toMatch(/\/esl\/admin\/semesters\/(.+)/);
			semesterId = href!.split('/').pop()!;
		});
		expect(semesterId).not.toBe('');

		// --- Teacher setup: CLIL from cohort 1 + Comm from cohort 2 ---
		await test.step('Give the teacher two classes in the new semester year', async () => {
			const teacher = (await setEslRoleByEmail(teacherEmail, 'teacher')) as unknown as {
				userId: string;
			};
			const fullWeek: { day: EslWeekday; period: number }[] = [
				{ day: 'Monday', period: 1 },
				{ day: 'Wednesday', period: 2 },
				{ day: 'Friday', period: 3 }
			];
			const shortWeek: { day: EslWeekday; period: number }[] = [
				{ day: 'Tuesday', period: 5 },
				{ day: 'Thursday', period: 6 }
			];
			const candidates: { grade: number; level: string; classNumber: string }[] = [];
			for (const grade of [7, 8]) {
				for (const level of ['Advanced', 'Intermediate', 'Elementary', 'Pre-Elementary', 'Basic']) {
					for (const classNumber of ['1', '2', '3', '4', '5', '6', '7']) {
						candidates.push({ grade, level, classNumber });
					}
				}
			}
			let cursor = 0;
			async function createUnusedCohort() {
				while (cursor < candidates.length) {
					const candidate = candidates[cursor++]!;
					try {
						return await createEslCohort({
							year: schoolYear,
							grade: candidate.grade,
							level: candidate.level,
							classNumber: candidate.classNumber,
							e2eTag: tag
						});
					} catch (cause) {
						if (cause instanceof Error && /already exists/.test(cause.message)) continue;
						throw cause;
					}
				}
				throw new Error(`No unused G7/G8 cohort slot available in ${schoolYear}`);
			}
			for (const want of ['CLIL', 'Comm'] as const) {
				const cohort = await createUnusedCohort();
				for (const classId of cohort.classIds) {
					let kind: 'CLIL' | 'Comm';
					try {
						await setEslClassSchedule({ classId, year: schoolYear, meetings: fullWeek });
						kind = 'CLIL';
					} catch (cause) {
						if (!(cause instanceof Error) || !/2 periods a week/.test(cause.message)) {
							throw cause;
						}
						await setEslClassSchedule({ classId, year: schoolYear, meetings: shortWeek });
						kind = 'Comm';
					}
					if (kind === want) {
						await assignEslTeacher({ classId, teacherId: teacher.userId });
					}
				}
			}
		});

		// --- Teacher verification in a separate authenticated context ---
		await test.step('Teacher sees events in list and calendar', async () => {
			const teacherContext = await browser.newContext({
				storageState: 'e2e/.auth/teacher.json'
			});
			const teacherPage = await teacherContext.newPage();
			try {
				await teacherPage.goto('/esl/schedule');
				await teacherPage.waitForSelector('body.hydrated');
				const semesterPicker = teacherPage.getByTestId('esl-schedule.semester');
				if ((await semesterPicker.count()) > 0) {
					await semesterPicker.selectOption({ label: `${schoolYear} ${term}` });
				}
				const rows = teacherPage.getByTestId('esl-schedule.row');
				await expect(rows.first()).toBeVisible({ timeout: 15000 });
				expect(await rows.count()).toBeGreaterThan(0);
				const banners = teacherPage.getByTestId('esl-schedule.banner');
				expect(await banners.count()).toBeGreaterThanOrEqual(2);
				await expect(teacherPage.getByText('Exam 1').first()).toBeVisible();
				await expect(teacherPage.getByText('Exam 2').first()).toBeVisible();
				await expect(teacherPage.getByText(/Quiz 1/).first()).toBeVisible();

				await teacherPage.goto('/esl/schedule/calendar');
				await teacherPage.waitForSelector('body.hydrated');
				// During Taipei daytime (00:00–16:59) when no period is live, TeacherCalendar
				// auto-opens a "There is no class now" modal whose backdrop intercepts clicks.
				const noClassDialog = teacherPage.getByRole('dialog', {
					name: 'There is no class now'
				});
				await teacherPage.addLocatorHandler(noClassDialog, async () => {
					await noClassDialog.getByRole('button', { name: /^(Stay|Close)$/ }).click();
				});
				await expect(teacherPage.getByTestId('teacher-calendar.root')).toBeVisible({
					timeout: 15000
				});
				const calendarSemesterPicker = teacherPage.getByTestId('teacher-calendar.semester-picker');
				if ((await calendarSemesterPicker.count()) > 0) {
					await calendarSemesterPicker.selectOption({ label: `${schoolYear} ${term}` });
				}
				// Calendar shows one class at a time; Quiz 1 targets CLIL, so select a CLIL class.
				const classMenuTrigger = teacherPage.locator('button[aria-haspopup="menu"]');
				await expect(classMenuTrigger).toBeVisible({ timeout: 15000 });
				await classMenuTrigger.click();
				await teacherPage.getByRole('menuitemradio', { name: /CLIL/ }).first().click();
				await expect(classMenuTrigger).toContainText('CLIL');
				await expect(teacherPage.getByText('Exam 1').first()).toBeVisible();
				await expect(teacherPage.getByText(/Quiz 1/).first()).toBeVisible();
			} finally {
				await teacherContext.close();
			}
		});
	});

	test('Edit wizard loads saved events for the semester slug', async ({ page }: { page: Page }) => {
		expect(useRole('admin')).toBe(true);
		const tag = `e2e-wizard-exammove-${getTestSuffix('examMove')}`;
		testE2eTag = tag;

		const year = '2099-2100';
		const created = (await createEslSemester({
			year,
			term: 'S1',
			startDate: '2099-08-31',
			eslRoomLimit: 'E',
			e2eTag: tag
		})) as unknown as string;
		await createEslEvent({
			semesterId: created,
			type: 'exam',
			title: 'Final Exam',
			target: 'all',
			date: '2100-01-18',
			e2eTag: tag
		});

		await page.goto(`/esl/admin/semesters/${year}-S1`);
		await page.waitForSelector('body.hydrated');
		const calendar = page.getByTestId('wizard.step-5-calendar');
		await expect(calendar).toBeVisible({ timeout: 20000 });
		await expect(calendar.getByRole('button', { name: 'Edit Final' })).toBeVisible({
			timeout: 15000
		});
	});

	test('S2 setup skips classroom config and exposes 3 mocks, 3 due pairs, and optional school events', async ({
		page
	}: {
		page: Page;
	}) => {
		const tag = `e2e-wizard-s2-${getTestSuffix('s2Flow')}`;
		testE2eTag = tag;

		await createEslSemester({
			year: '2097-2098',
			term: 'S1',
			startDate: '2097-08-31',
			eslRoomLimit: 'E',
			e2eTag: tag
		});

		await page.goto(`/esl/admin/semesters/new/wizard?e2eTag=${tag}`);
		await page.waitForSelector('body.hydrated');

		const dialog = page.getByTestId('wizard.semester-dates-dialog');
		await expect(dialog).toBeVisible();
		await dialog.getByTestId('wizard.step-1-term-S2').click();
		await expect(dialog.getByText('No classroom setup is needed for S2.')).toBeVisible();
		await dialog.getByTestId('wizard.semester-dates-save').click();

		await expect(page.getByRole('heading', { name: 'Choose exam dates' })).toBeVisible({
			timeout: 30000
		});
		await ensureExam(page, 'exam-1', 0.25);
		await ensureExam(page, 'exam-2', 0.5);

		const calendar = page.getByTestId('wizard.step-5-calendar');
		const dock = page.getByTestId('wizard.step-5-dock');
		await expect(calendar).toBeVisible({ timeout: 10000 });
		await expect(dock).toContainText('G9 Mock 1');
		await expect(dock).toContainText('G9 Mock 2');
		await expect(dock).not.toContainText('G9 Mock 3');
		await expect(calendar).toContainText('Passport Due 1');
		await expect(calendar).toContainText('Passport Due 2');
		await expect(calendar).toContainText('Passport Due 3');
		await expect(calendar).toContainText('Recording Due 1');
		await expect(calendar).toContainText('Recording Due 2');
		await expect(calendar).toContainText('Recording Due 3');
		await expect(dock).toContainText('School Anniversary');
	});
});
