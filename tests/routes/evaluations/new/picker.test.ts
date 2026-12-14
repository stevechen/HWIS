import { page } from 'vite-plus/test/browser';
import { describe, it, expect, vi, beforeEach } from 'vite-plus/test';
import { render } from 'vitest-browser-svelte';
import type { Id } from '$convex/_generated/dataModel';

const mockStudents = [
	{
		_id: 'student-003',
		studentId: 'SE2024003',
		englishName: 'Alice Wonder',
		chineseName: '王五',
		classInfo: null,
		status: 'Enrolled' as const
	},
	{
		_id: 'student-002',
		studentId: 'SE2024002',
		englishName: 'Jane Smith',
		chineseName: '李四',
		classInfo: null,
		status: 'Enrolled' as const
	},
	{
		_id: 'student-001',
		studentId: 'SE2024001',
		englishName: 'John Doe',
		chineseName: '張三',
		classInfo: null,
		status: 'Enrolled' as const
	}
];

const mockCategories = [{ _id: 'cat-001' as const, name: 'Academic' }];

const { mockGoto, mockMutation } = vi.hoisted(() => ({
	mockGoto: vi.fn(),
	mockMutation: vi.fn().mockResolvedValue(undefined)
}));

vi.mock('$app/navigation', () => ({
	goto: mockGoto
}));

vi.mock('convex-svelte', () => ({
	useQuery: vi.fn(() => ({
		data: [],
		isLoading: false,
		isStale: false,
		error: undefined
	})),
	useConvexClient: vi.fn(() => ({
		mutation: mockMutation,
		query: vi.fn().mockResolvedValue({})
	}))
}));

import EvaluationFormPage from '$src/routes/evaluations/new/+page.svelte';
import StudentPicker from '$lib/components/StudentPicker.svelte';
import type { PickerStudent } from '$lib/components/student-picker.svelte';

describe('Student Picker', () => {
	async function mockQueries(students: readonly unknown[]) {
		const { useQuery } = await import('convex-svelte');
		vi.mocked(useQuery).mockReset();
		// categories first, then students (call order in the page)
		vi.mocked(useQuery).mockReturnValueOnce({
			data: mockCategories,
			isLoading: false,
			isStale: false,
			error: undefined
		});
		vi.mocked(useQuery).mockReturnValueOnce({
			data: students,
			isLoading: false,
			isStale: false,
			error: undefined
		});
	}

	beforeEach(async () => {
		vi.clearAllMocks();
		await mockQueries(mockStudents);
	});

	it('shows a selected count header that updates reactively', async () => {
		await render(EvaluationFormPage);
		await expect.element(page.getByText('0 selected')).toBeInTheDocument();

		await page.getByRole('button', { name: 'Select John Doe' }).click();
		await expect.element(page.getByText('1 selected')).toBeInTheDocument();

		await page.getByRole('button', { name: 'Select Jane Smith' }).click();
		await expect.element(page.getByText('2 selected')).toBeInTheDocument();
	});

	it('shows a removable chip for each selected student', async () => {
		await render(EvaluationFormPage);
		await page.getByRole('button', { name: 'Select John Doe' }).click();

		await expect.element(page.getByRole('button', { name: 'Remove John Doe' })).toBeInTheDocument();

		await page.getByRole('button', { name: 'Remove John Doe' }).click();
		await expect.element(page.getByText('0 selected')).toBeInTheDocument();
	});

	it('keeps selected students inline in alphabetical order with a checkmark and Deselect semantics', async () => {
		await render(EvaluationFormPage);
		await page.getByRole('button', { name: 'Select John Doe' }).click();

		// Selected row stays in place (no clumping) and keeps toggling
		const row = page.getByRole('button', { name: 'Deselect John Doe' });
		await expect.element(row).toBeInTheDocument();
		await expect
			.element(page.getByTestId('evaluations-new.student-check-John Doe'))
			.toBeInTheDocument();

		await row.click();
		await expect.element(page.getByRole('button', { name: 'Select John Doe' })).toBeInTheDocument();
		await expect
			.element(page.getByTestId('evaluations-new.student-check-John Doe'))
			.not.toBeInTheDocument();
	});

	it('renders the roster in the alphabetical order of the backing query', async () => {
		await render(EvaluationFormPage);
		// The students.list query sorts by englishName ascending; the picker
		// must preserve that order rather than clumping or re-sorting.
		const [list] = page.getByRole('list', { name: 'Students' }).elements();
		const names = Array.from(list.querySelectorAll('[role="button"]'))
			.map((el) => el.getAttribute('aria-label'))
			.filter((label): label is string => label !== null);
		expect(names).toEqual(['Select Alice Wonder', 'Select Jane Smith', 'Select John Doe']);
	});

	it('does not show Add all when the search query is empty or matches only one student', async () => {
		await render(EvaluationFormPage);
		await expect.element(page.getByTestId('evaluations-new.select-all')).not.toBeInTheDocument();

		const search = page.getByPlaceholder('Filter by names (separated by commas) or ID...');
		await search.fill('John');
		await expect.element(page.getByRole('button', { name: 'Select John Doe' })).toBeInTheDocument();
		await expect.element(page.getByTestId('evaluations-new.select-all')).not.toBeInTheDocument();
	});

	it('adds all filtered results with one tap when multiple students match an active search', async () => {
		await render(EvaluationFormPage);
		const search = page.getByPlaceholder('Filter by names (separated by commas) or ID...');
		await search.fill('SE2024');
		await page.getByRole('button', { name: 'Add all 3 results' }).click();
		await expect.element(page.getByText('3 selected')).toBeInTheDocument();
		// Search smart-clears and the select-all button disappears
		await expect.element(search).toHaveValue('');
		await expect.element(page.getByTestId('evaluations-new.select-all')).not.toBeInTheDocument();
	});

	it('keeps selected chips below the list and never selects other students on double-click of a sole match', async () => {
		render(EvaluationFormPage);
		const search = page.getByPlaceholder('Filter by names (separated by commas) or ID...');
		await search.fill('John');

		const list = page.getByRole('list', { name: 'Students' });
		await page.getByRole('button', { name: 'Select John Doe' }).click();

		await expect.element(page.getByText('1 selected')).toBeInTheDocument();
		await expect.element(page.getByTestId('evaluations-new.select-all')).not.toBeInTheDocument();

		// Selected chips render below the student list so adding/wrapping chips cannot shift the list under the cursor
		const removeChip = page.getByRole('button', { name: 'Remove John Doe' });
		await expect.element(removeChip).toBeInTheDocument();
		expect(
			list.element().compareDocumentPosition(removeChip.element()) &
				Node.DOCUMENT_POSITION_FOLLOWING
		).toBeTruthy();
	});

	it('smart-clears the search when every match is already selected', async () => {
		await render(EvaluationFormPage);
		const search = page.getByPlaceholder('Filter by names (separated by commas) or ID...');
		await search.fill('John');
		await page.getByRole('button', { name: 'Select John Doe' }).click();

		await expect.element(search).toHaveValue('');
		// Unrelated student is visible again because the query was cleared
		await expect
			.element(page.getByRole('button', { name: 'Select Jane Smith' }))
			.toBeInTheDocument();
	});

	it('shows an empty state when nothing matches', async () => {
		await render(EvaluationFormPage);
		await page
			.getByPlaceholder('Filter by names (separated by commas) or ID...')
			.fill('zzzznomatch');
		await expect.element(page.getByText('No students found')).toBeInTheDocument();
	});

	describe('Submit Behavior', () => {
		it('submits exactly the selected student IDs', async () => {
			await render(EvaluationFormPage);
			await page.getByRole('button', { name: 'Select John Doe' }).click();
			await page.getByRole('button', { name: 'Select Jane Smith' }).click();

			await page.getByRole('combobox', { name: 'Select category' }).click();
			await page.getByRole('option', { name: 'Academic' }).click();

			await page.getByRole('button', { name: 'Submit evaluation' }).click();

			expect(mockGoto).toHaveBeenCalledWith('/evaluations');
			expect(mockMutation).toHaveBeenCalledOnce();
			const args = mockMutation.mock.calls[0][1] as { studentIds: string[] };
			expect(args.studentIds).toEqual(expect.arrayContaining(['student-001', 'student-002']));
			expect(args.studentIds).not.toContain('student-003');
		});
	});

	describe('Class Filters', () => {
		const classedStudents: (PickerStudent & { status: 'Enrolled' })[] = [
			{
				_id: 's-11ib' as Id<'students'>,
				studentId: '1100001',
				englishName: 'Aaron IB',
				chineseName: '甲',
				classInfo: { grade: 11, class: 'IB', homeroomTeacherName: null },
				status: 'Enrolled'
			},
			{
				_id: 's-7-2a' as Id<'students'>,
				studentId: '0700003',
				englishName: 'Bella SevenTwo',
				chineseName: '乙',
				classInfo: { grade: 7, class: '2', homeroomTeacherName: null },
				status: 'Enrolled'
			},
			{
				_id: 's-7-1a' as Id<'students'>,
				studentId: '0700001',
				englishName: 'Charlie SevenOne',
				chineseName: '丙',
				classInfo: { grade: 7, class: '1', homeroomTeacherName: null },
				status: 'Enrolled'
			},
			{
				_id: 's-7-1b' as Id<'students'>,
				studentId: '0700002',
				englishName: 'Diana SevenOne',
				chineseName: '丁',
				classInfo: { grade: 7, class: '1', homeroomTeacherName: null },
				status: 'Enrolled'
			},
			{
				_id: 's-11-1' as Id<'students'>,
				studentId: '1100002',
				englishName: 'Evan ElevenOne',
				chineseName: '戊',
				classInfo: { grade: 11, class: '1', homeroomTeacherName: null },
				status: 'Enrolled'
			},
			{
				_id: 's-8-def' as Id<'students'>,
				studentId: '0800001',
				englishName: 'Fiona Eight',
				chineseName: '己',
				classInfo: { grade: 8, class: 'default', homeroomTeacherName: null },
				status: 'Enrolled'
			},
			{
				_id: 's-none' as Id<'students'>,
				studentId: '0900001',
				englishName: 'Gabe Unassigned',
				chineseName: '庚',
				classInfo: null,
				status: 'Enrolled'
			}
		];

		async function renderWithStudents(students: typeof classedStudents) {
			await mockQueries(students);
			render(EvaluationFormPage);
		}

		it('hides the class filter bar when fewer than 2 distinct classes exist', async () => {
			await renderWithStudents([classedStudents[2], classedStudents[3]]);
			await expect
				.element(page.getByRole('group', { name: 'Filter by class' }))
				.not.toBeInTheDocument();
		});

		it('renders All followed by sorted class labels below the search input and above the student list', async () => {
			await renderWithStudents(classedStudents);

			const group = page.getByRole('group', { name: 'Filter by class' });
			await expect.element(group).toBeInTheDocument();

			const labels = Array.from(group.element().querySelectorAll('button')).map((b) =>
				b.textContent?.trim()
			);
			expect(labels).toEqual(['All', '7-1', '7-2', '8', '11-1', '11-IB']);

			await expect
				.element(page.getByRole('button', { name: 'All', exact: true }))
				.toHaveAttribute('aria-pressed', 'true');

			const search = page.getByPlaceholder('Filter by names (separated by commas) or ID...');
			const list = page.getByRole('list', { name: 'Students' });
			expect(
				search.element().compareDocumentPosition(group.element()) & Node.DOCUMENT_POSITION_FOLLOWING
			).toBeTruthy();
			expect(
				group.element().compareDocumentPosition(list.element()) & Node.DOCUMENT_POSITION_FOLLOWING
			).toBeTruthy();
		});

		it('filters students with single-select class pills, toggle-off, and All reset', async () => {
			await renderWithStudents(classedStudents);

			// Unassigned student is visible under All
			await expect
				.element(page.getByRole('button', { name: 'Select Gabe Unassigned' }))
				.toBeInTheDocument();

			const pill71 = page.getByRole('button', { name: '7-1', exact: true });
			const pill72 = page.getByRole('button', { name: '7-2', exact: true });
			const pillAll = page.getByRole('button', { name: 'All', exact: true });

			await pill71.click();
			await expect.element(pill71).toHaveAttribute('aria-pressed', 'true');
			await expect.element(pillAll).toHaveAttribute('aria-pressed', 'false');
			await expect
				.element(page.getByRole('button', { name: 'Select Charlie SevenOne' }))
				.toBeInTheDocument();
			await expect
				.element(page.getByRole('button', { name: 'Select Diana SevenOne' }))
				.toBeInTheDocument();
			await expect
				.element(page.getByRole('button', { name: 'Select Bella SevenTwo' }))
				.not.toBeInTheDocument();
			await expect
				.element(page.getByRole('button', { name: 'Select Gabe Unassigned' }))
				.not.toBeInTheDocument();

			// Clicking another class switches straight to it
			await pill72.click();
			await expect.element(pill72).toHaveAttribute('aria-pressed', 'true');
			await expect.element(pill71).toHaveAttribute('aria-pressed', 'false');
			await expect
				.element(page.getByRole('button', { name: 'Select Bella SevenTwo' }))
				.toBeInTheDocument();
			await expect
				.element(page.getByRole('button', { name: 'Select Charlie SevenOne' }))
				.not.toBeInTheDocument();

			// Clicking the active class toggles back to All
			await pill72.click();
			await expect.element(pill72).toHaveAttribute('aria-pressed', 'false');
			await expect.element(pillAll).toHaveAttribute('aria-pressed', 'true');
			await expect
				.element(page.getByRole('button', { name: 'Select Gabe Unassigned' }))
				.toBeInTheDocument();

			// Clicking All also clears an active class filter
			await pill71.click();
			await expect.element(pill71).toHaveAttribute('aria-pressed', 'true');
			await pillAll.click();
			await expect.element(pillAll).toHaveAttribute('aria-pressed', 'true');
			await expect
				.element(page.getByRole('button', { name: 'Select Aaron IB' }))
				.toBeInTheDocument();
		});

		it('combines class filter and text search with AND, and offers Show all classes on empty state', async () => {
			await renderWithStudents(classedStudents);

			await page.getByRole('button', { name: '7-1', exact: true }).click();
			const search = page.getByPlaceholder('Filter by names (separated by commas) or ID...');
			await search.fill('Charlie');

			await expect
				.element(page.getByRole('button', { name: 'Select Charlie SevenOne' }))
				.toBeInTheDocument();
			await expect
				.element(page.getByRole('button', { name: 'Select Diana SevenOne' }))
				.not.toBeInTheDocument();

			// Searching for a student in another class shows class-specific empty state
			await search.fill('Bella');
			await expect.element(page.getByText('No students found in 7-1')).toBeInTheDocument();

			await page.getByRole('button', { name: 'Show all classes' }).click();
			await expect
				.element(page.getByRole('button', { name: 'All', exact: true }))
				.toHaveAttribute('aria-pressed', 'true');
			await expect.element(search).toHaveValue('Bella');
			await expect
				.element(page.getByRole('button', { name: 'Select Bella SevenTwo' }))
				.toBeInTheDocument();
		});

		it('unlocks Add all N in {class} for a multi-student class filter and Add all N results when search is also active', async () => {
			await renderWithStudents(classedStudents);

			// Single-student class (7-2) does not show Add all
			await page.getByRole('button', { name: '7-2', exact: true }).click();
			await expect.element(page.getByTestId('evaluations-new.select-all')).not.toBeInTheDocument();

			// Multi-student class (7-1) shows class-specific Add all label
			await page.getByRole('button', { name: '7-1', exact: true }).click();
			const addAllBtn = page.getByTestId('evaluations-new.select-all');
			await expect.element(addAllBtn).toHaveTextContent('Add all 2 in 7-1');

			// Adding a text search switches label to "Add all N results"
			const search = page.getByPlaceholder('Filter by names (separated by commas) or ID...');
			await search.fill('SevenOne');
			await expect.element(addAllBtn).toHaveTextContent('Add all 2 results');

			// Clearing text search restores class-specific label, and clicking adds all in 7-1
			await search.fill('');
			await expect.element(addAllBtn).toHaveTextContent('Add all 2 in 7-1');
			await addAllBtn.click();

			await expect.element(page.getByText('2 selected')).toBeInTheDocument();
			await expect
				.element(page.getByRole('button', { name: '7-1', exact: true }))
				.toHaveAttribute('aria-pressed', 'true');
			await expect.element(addAllBtn).not.toBeInTheDocument();
		});

		it('keeps the class filter active when text search smart-clears', async () => {
			await renderWithStudents(classedStudents);

			await page.getByRole('button', { name: '7-1', exact: true }).click();
			const search = page.getByPlaceholder('Filter by names (separated by commas) or ID...');
			await search.fill('Charlie');

			await page.getByRole('button', { name: 'Select Charlie SevenOne' }).click();

			// Search smart-clears, but class filter stays pinned on 7-1
			await expect.element(search).toHaveValue('');
			await expect
				.element(page.getByRole('button', { name: '7-1', exact: true }))
				.toHaveAttribute('aria-pressed', 'true');
			await expect
				.element(page.getByRole('button', { name: 'Select Diana SevenOne' }))
				.toBeInTheDocument();
			await expect
				.element(page.getByRole('button', { name: 'Select Bella SevenTwo' }))
				.not.toBeInTheDocument();
		});

		it('preserves selections across class switches and Clear all leaves the class filter active', async () => {
			await renderWithStudents(classedStudents);

			await page.getByRole('button', { name: '7-1', exact: true }).click();
			await page.getByRole('button', { name: 'Select Charlie SevenOne' }).click();

			await page.getByRole('button', { name: '7-2', exact: true }).click();
			await page.getByRole('button', { name: 'Select Bella SevenTwo' }).click();

			await expect.element(page.getByText('2 selected')).toBeInTheDocument();
			await expect
				.element(page.getByRole('button', { name: 'Remove Charlie SevenOne' }))
				.toBeInTheDocument();
			await expect
				.element(page.getByRole('button', { name: 'Remove Bella SevenTwo' }))
				.toBeInTheDocument();

			await page.getByRole('button', { name: 'Clear all' }).click();
			await expect.element(page.getByText('0 selected')).toBeInTheDocument();
			await expect
				.element(page.getByRole('button', { name: '7-2', exact: true }))
				.toHaveAttribute('aria-pressed', 'true');
		});

		it('resets the active class filter permanently to All if that class disappears on a roster update', async () => {
			const without72 = classedStudents.filter((s) => s._id !== ('s-7-2a' as Id<'students'>));

			const screen = render(StudentPicker, {
				students: [...classedStudents],
				selectedStudentIds: []
			});

			await page.getByRole('button', { name: '7-2', exact: true }).click();
			await expect
				.element(page.getByRole('button', { name: '7-2', exact: true }))
				.toHaveAttribute('aria-pressed', 'true');

			// Class 7-2 disappears on reactive update -> resets to All
			await screen.rerender({ students: without72, selectedStudentIds: [] });
			await expect
				.element(page.getByRole('button', { name: 'All', exact: true }))
				.toHaveAttribute('aria-pressed', 'true');
			await expect
				.element(page.getByRole('button', { name: 'Select Charlie SevenOne' }))
				.toBeInTheDocument();

			// If 7-2 returns later, filter stays on All rather than snapping back
			await screen.rerender({ students: [...classedStudents], selectedStudentIds: [] });
			await expect
				.element(page.getByRole('button', { name: 'All', exact: true }))
				.toHaveAttribute('aria-pressed', 'true');
			await expect
				.element(page.getByRole('button', { name: '7-2', exact: true }))
				.toHaveAttribute('aria-pressed', 'false');
		});
	});
});
