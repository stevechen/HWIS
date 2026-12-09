import { page } from 'vite-plus/test/browser';
import { describe, it, expect, vi, beforeEach } from 'vite-plus/test';
import { render } from 'vitest-browser-svelte';
import { useQuery } from 'convex-svelte';

const gotoMock = vi.fn();
const mutationMock = vi.fn().mockResolvedValue(undefined);

vi.mock('$app/navigation', () => ({
	goto: (...args: unknown[]) => gotoMock(...args),
	beforeNavigate: vi.fn()
}));

vi.mock('convex-svelte', () => ({
	useQuery: vi.fn(() => ({ data: [], isLoading: false, error: null })),
	useConvexClient: vi.fn(() => ({
		mutation: mutationMock,
		query: vi.fn().mockResolvedValue({})
	}))
}));

// Mutable route params — set per test before render (vi.hoisted so the
// mocked $app/state factory can close over it despite hoisting).
const routeParams = vi.hoisted(() => ({}) as { slug?: string });
vi.mock('$app/state', () => ({
	get page() {
		return { params: routeParams };
	}
}));

import { getFunctionName } from 'convex/server';
import { api } from '$convex/_generated/api';
import EditPage from '$src/routes/esl/admin/semesters/[slug]/+page.svelte';

const SEMESTER = {
	_id: 'sem_s1',
	year: '2026-2027',
	term: 'S1',
	startDate: '2026-08-31',
	eslRoomLimit: 'E',
	eslCustomRooms: ['Library'],
	derivedEnd: '2027-01-20'
};

/** The saved rows a wizard-built semester carries; `loadWizardState` folds
 * these back into the wizard state the shell mounts from. */
const EVENTS = [
	{
		_id: 'evt_start',
		semesterId: 'sem_s1',
		type: 'partial',
		title: 'Start at P3',
		target: 'all',
		date: '2026-08-31',
		note: '',
		classPeriods: [3, 4, 5, 6, 7, 8],
		unverified: false
	},
	{
		_id: 'evt_off',
		semesterId: 'sem_s1',
		type: 'no_school',
		title: 'Mid-Autumn Festival',
		target: 'all',
		date: '2026-09-25',
		note: 'Mid-Autumn Festival',
		unverified: false
	},
	{
		_id: 'evt_exam1',
		semesterId: 'sem_s1',
		type: 'exam',
		title: 'Exam 1',
		target: 'all',
		date: '2026-11-02',
		note: '',
		examGroup: 'Exam 1',
		unverified: false
	},
	{
		_id: 'evt_stray',
		semesterId: 'sem_s1',
		type: 'reminder',
		reminderKind: 'task',
		title: 'Stray note',
		target: 'all',
		date: '2026-12-04',
		note: '',
		unverified: false
	}
];

/** Dispatch the queries the edit page makes. `api` is a Proxy
 * (`anyApi`) that mints a fresh reference object per access, so identity
 * comparison can never match — the stable function name can. */
function mockQueries() {
	vi.mocked(useQuery).mockImplementation(((query: unknown) => {
		const name = getFunctionName(query as never);
		if (name === 'esl/semesters:list') {
			return { data: [SEMESTER], isLoading: false, error: null };
		}
		if (name === 'esl/events:listBySemester') {
			return { data: EVENTS, isLoading: false, error: null };
		}
		return { data: null, isLoading: false, error: null };
	}) as never);
}

describe('ESL admin semester edit wizard ([slug] route)', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mutationMock.mockResolvedValue(undefined);
		mockQueries();
		sessionStorage.clear();
		delete routeParams.slug;
	});

	it('resolves a friendly slug and lands the edit wizard on the single-screen editor', async () => {
		routeParams.slug = '2026-2027-S1';
		await render(EditPage);

		await expect.element(page.getByTestId('wizard.root')).toBeInTheDocument();
		await expect.element(page.getByTestId('wizard.title')).toMatchTextContent('Edit semester');
		await expect.element(page.getByTestId('wizard.edit-mode')).toBeInTheDocument();
		await expect.element(page.getByTestId('wizard.step-5-panel')).toBeInTheDocument();
		// Single-screen edit mode omits the multi-step stepper and progress indicator.
		await expect.element(page.getByTestId('wizard.progress')).not.toBeInTheDocument();
		await expect.element(page.getByTestId('wizard.step-1-tab')).not.toBeInTheDocument();
	});

	it('renders the loaded semester data directly on the Step 5 calendar', async () => {
		routeParams.slug = '2026-2027-S1';
		await render(EditPage);

		const calendar = page.getByTestId('wizard.step-5-calendar');
		await expect
			.element(calendar.getByTestId('wizard.step-5-calendar.date-2026-08-31'))
			.toMatchTextContent('Start of school');
		await expect
			.element(calendar.getByTestId('wizard.step-5-calendar.date-2026-09-25'))
			.toMatchTextContent('🎉 Mid-Autumn Festival');
	});

	it('opens the delete confirmation dialog and deletes the semester on confirm', async () => {
		routeParams.slug = '2026-2027-S1';
		await render(EditPage);

		await page.getByTestId('esl-admin-semester-detail.delete').click();
		const dialog = page.getByTestId('esl-admin-semester-detail.delete-dialog');
		await expect.element(dialog).toBeInTheDocument();
		await expect.element(dialog).toMatchTextContent('2026-2027');

		await page.getByTestId('esl-admin-semester-detail.delete-confirm').click();

		await vi.waitFor(() =>
			expect(mutationMock).toHaveBeenCalledWith(api.esl.semesters.remove, {
				semesterId: 'sem_s1'
			})
		);
		await vi.waitFor(() => expect(gotoMock).toHaveBeenCalledWith('/esl/admin/semesters'));
	});

	it('keeps the semester when cancelling the delete dialog', async () => {
		routeParams.slug = '2026-2027-S1';
		await render(EditPage);

		await page.getByTestId('esl-admin-semester-detail.delete').click();
		await expect
			.element(page.getByTestId('esl-admin-semester-detail.delete-dialog'))
			.toBeInTheDocument();

		await page.getByRole('button', { name: 'Keep semester' }).click();
		await expect
			.element(page.getByTestId('esl-admin-semester-detail.delete-dialog'))
			.not.toBeInTheDocument();
		expect(mutationMock).not.toHaveBeenCalled();
	});

	it('surfaces a delete error inside the confirmation dialog', async () => {
		mutationMock.mockRejectedValueOnce(new Error('Cannot delete active semester'));
		routeParams.slug = '2026-2027-S1';
		await render(EditPage);

		await page.getByTestId('esl-admin-semester-detail.delete').click();
		await page.getByTestId('esl-admin-semester-detail.delete-confirm').click();

		await expect
			.element(page.getByRole('alert'))
			.toMatchTextContent('Cannot delete active semester');
		expect(gotoMock).not.toHaveBeenCalled();
	});

	it('warns when the semester is currently running', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(new Date('2026-10-15T12:00:00Z'));
		try {
			routeParams.slug = '2026-2027-S1';
			await render(EditPage);

			const warning = page.getByTestId('esl-admin-semester-detail.status-warning');
			await expect.element(warning).toBeInTheDocument();
			await expect.element(warning).toMatchTextContent(/currently running/);
		} finally {
			vi.useRealTimers();
		}
	});

	it('warns when the semester is already closed', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(new Date('2027-02-01T12:00:00Z'));
		try {
			routeParams.slug = '2026-2027-S1';
			await render(EditPage);

			const warning = page.getByTestId('esl-admin-semester-detail.status-warning');
			await expect.element(warning).toBeInTheDocument();
			await expect.element(warning).toMatchTextContent(/already closed/);
		} finally {
			vi.useRealTimers();
		}
	});

	it('shows no warn banner for an upcoming semester', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(new Date('2026-08-01T12:00:00Z'));
		try {
			routeParams.slug = '2026-2027-S1';
			await render(EditPage);

			await expect
				.element(page.getByTestId('esl-admin-semester-detail.status-warning'))
				.not.toBeInTheDocument();
		} finally {
			vi.useRealTimers();
		}
	});

	it('still resolves a legacy Convex id (old bookmarks, e2e links)', async () => {
		routeParams.slug = 'sem_s1';
		await render(EditPage);
		await expect.element(page.getByTestId('wizard.root')).toBeInTheDocument();
	});

	it('reports a missing semester for an unknown slug', async () => {
		routeParams.slug = '1999-2000-S9';
		await render(EditPage);
		await expect.element(page.getByTestId('esl-admin-semester-detail.missing')).toBeInTheDocument();
	});
});
