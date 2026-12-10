import { describe, expect, it, test, vi, beforeEach, afterEach } from 'vite-plus/test';
import { convexTest, modules, createStudentWithClass, mockAuthUser, seedUser } from './test.setup';
import schema from './schema';
import { api } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { generateUniqueStudentId } from '../../tests/fixtures/server-test-helpers';

test('listAllEvaluationsPaginated returns paginated results', async () => {
	const t = await convexTest(schema, modules);

	// Create admin user for authentication
	await t.run(async (ctx) => {
		await ctx.db.insert('users', {
			authId: 'test-auth-id',
			name: 'Admin User',
			role: 'admin',
			status: 'active'
		});
	});

	const { studentId } = await createStudentWithClass(t, {
		englishName: 'Paginated Student',
		chineseName: '分頁學生',
		studentId: 'STU-PAG-001',
		grade: 10,
		classNum: '1',
		status: 'Enrolled'
	});

	const teacherId = await t.run(async (ctx) => {
		return await ctx.db.insert('users', {
			authId: 'teacher-paginated',
			name: 'Teacher Paginated',
			role: 'teacher',
			status: 'active'
		});
	});

	// Create categories for testing
	const categoryIds: Id<'point_categories'>[] = [];
	for (let i = 0; i < 5; i++) {
		const catId = await t.run(async (ctx) => {
			return await ctx.db.insert('point_categories', {
				name: `Category ${i}`
			});
		});
		categoryIds.push(catId);
	}

	// Create multiple evaluations
	const now = Date.now();
	for (let i = 0; i < 5; i++) {
		await t.run(async (ctx) => {
			await ctx.db.insert('evaluations', {
				studentId,
				teacherId,
				value: i + 1,
				categoryId: categoryIds[i],
				details: `Details ${i}`,
				timestamp: now + i * 1000,
				semesterId: '2025-H1'
			});
		});
	}

	// Test pagination with limit of 2
	const result = await t.query(api.evaluations.listAllEvaluationsPaginated, {
		showUnenrolled: false,
		sortAscending: false,
		paginationOpts: { numItems: 2, cursor: null }
	});

	expect(result.page).toHaveLength(2);
	expect(result.isDone).toBe(false);
	expect(result.continueCursor).toBeDefined();
	// Most recent first (descending order)
	expect(result.page[0].category).toBe('Category 4');
	expect(result.page[1].category).toBe('Category 3');
});

test('listAllEvaluationsPaginated respects sortAscending', async () => {
	const t = await convexTest(schema, modules);

	// Create admin user for authentication
	await t.run(async (ctx) => {
		await ctx.db.insert('users', {
			authId: 'test-auth-id-sort',
			name: 'Admin User Sort',
			role: 'admin',
			status: 'active'
		});
	});

	const { studentId } = await createStudentWithClass(t, {
		englishName: 'Sort Student',
		chineseName: '排序學生',
		studentId: 'STU-SORT-001',
		grade: 10,
		classNum: '1',
		status: 'Enrolled'
	});

	const teacherId = await t.run(async (ctx) => {
		return await ctx.db.insert('users', {
			authId: 'teacher-sort',
			name: 'Teacher Sort',
			role: 'teacher',
			status: 'active'
		});
	});

	// Create categories for testing
	const categoryIds: Id<'point_categories'>[] = [];
	for (let i = 0; i < 3; i++) {
		const catId = await t.run(async (ctx) => {
			return await ctx.db.insert('point_categories', {
				name: `SortCat ${i}`
			});
		});
		categoryIds.push(catId);
	}

	// Create multiple evaluations
	const now = Date.now();
	for (let i = 0; i < 3; i++) {
		await t.run(async (ctx) => {
			await ctx.db.insert('evaluations', {
				studentId,
				teacherId,
				value: i + 1,
				categoryId: categoryIds[i],
				details: `Details ${i}`,
				timestamp: now + i * 1000,
				semesterId: '2025-H1'
			});
		});
	}

	// Test ascending order
	const resultAsc = await t.query(api.evaluations.listAllEvaluationsPaginated, {
		showUnenrolled: false,
		sortAscending: true,
		paginationOpts: { numItems: 10, cursor: null }
	});

	expect(resultAsc.page).toHaveLength(3);
	// Oldest first (ascending order)
	expect(resultAsc.page[0].category).toBe('SortCat 0');
	expect(resultAsc.page[2].category).toBe('SortCat 2');
});

test('listAllEvaluationsPaginated filters by showUnenrolled', async () => {
	const t = await convexTest(schema, modules);

	// Create admin user for authentication
	await t.run(async (ctx) => {
		await ctx.db.insert('users', {
			authId: 'test-auth-id-unenrolled',
			name: 'Admin User Unenrolled',
			role: 'admin',
			status: 'active'
		});
	});

	// Create enrolled student
	const { studentId: enrolledStudentId } = await createStudentWithClass(t, {
		englishName: 'Enrolled Student',
		chineseName: '在學學生',
		studentId: 'STU-ENR-001',
		grade: 10,
		classNum: '1',
		status: 'Enrolled'
	});

	// Create unenrolled student
	const { studentId: unenrolledStudentId } = await createStudentWithClass(t, {
		englishName: 'Unenrolled Student',
		chineseName: '離校學生',
		studentId: 'STU-UNENR-001',
		grade: 10,
		classNum: '1',
		status: 'Not Enrolled'
	});

	const teacherId = await t.run(async (ctx) => {
		return await ctx.db.insert('users', {
			authId: 'teacher-unenrolled',
			name: 'Teacher Unenrolled',
			role: 'teacher',
			status: 'active'
		});
	});

	// Create categories
	const enrolledCategoryId = await t.run(async (ctx) => {
		return await ctx.db.insert('point_categories', {
			name: 'Enrolled Cat'
		});
	});

	const unenrolledCategoryId = await t.run(async (ctx) => {
		return await ctx.db.insert('point_categories', {
			name: 'Unenrolled Cat'
		});
	});

	// Create evaluations for both students
	await t.run(async (ctx) => {
		await ctx.db.insert('evaluations', {
			studentId: enrolledStudentId,
			teacherId,
			value: 1,
			categoryId: enrolledCategoryId,
			details: 'Enrolled student evaluation',
			timestamp: Date.now(),
			semesterId: '2025-H1'
		});
		await ctx.db.insert('evaluations', {
			studentId: unenrolledStudentId,
			teacherId,
			value: 2,
			categoryId: unenrolledCategoryId,
			details: 'Unenrolled student evaluation',
			timestamp: Date.now() + 1000,
			semesterId: '2025-H1'
		});
	});

	// Test with showUnenrolled = false (default)
	const resultHidden = await t.query(api.evaluations.listAllEvaluationsPaginated, {
		showUnenrolled: false,
		sortAscending: false,
		paginationOpts: { numItems: 10, cursor: null }
	});

	expect(resultHidden.page).toHaveLength(1);
	expect(resultHidden.page[0].category).toBe('Enrolled Cat');

	// Test with showUnenrolled = true
	const resultShown = await t.query(api.evaluations.listAllEvaluationsPaginated, {
		showUnenrolled: true,
		sortAscending: false,
		paginationOpts: { numItems: 10, cursor: null }
	});

	expect(resultShown.page).toHaveLength(2);
});

test('listAllEvaluationsPaginated filters by student name', async () => {
	const t = await convexTest(schema, modules);

	// Create admin user for authentication
	await t.run(async (ctx) => {
		await ctx.db.insert('users', {
			authId: 'test-auth-id-filter',
			name: 'Admin User Filter',
			role: 'admin',
			status: 'active'
		});
	});

	const { studentId: student1Id } = await createStudentWithClass(t, {
		englishName: 'Alice Smith',
		chineseName: '愛麗絲',
		studentId: 'STU-ALICE',
		grade: 10,
		classNum: '1',
		status: 'Enrolled'
	});

	const { studentId: student2Id } = await createStudentWithClass(t, {
		englishName: 'Bob Jones',
		chineseName: '鮑伯',
		studentId: 'STU-BOB',
		grade: 11,
		classNum: '1',
		status: 'Enrolled'
	});

	const teacherId = await t.run(async (ctx) => {
		return await ctx.db.insert('users', {
			authId: 'teacher-filter',
			name: 'Teacher Filter',
			role: 'teacher',
			status: 'active'
		});
	});

	// Create categories
	const aliceCategoryId = await t.run(async (ctx) => {
		return await ctx.db.insert('point_categories', {
			name: 'Alice Category'
		});
	});

	const bobCategoryId = await t.run(async (ctx) => {
		return await ctx.db.insert('point_categories', {
			name: 'Bob Category'
		});
	});

	// Create evaluations for both students
	await t.run(async (ctx) => {
		await ctx.db.insert('evaluations', {
			studentId: student1Id,
			teacherId,
			value: 1,
			categoryId: aliceCategoryId,
			details: 'Alice evaluation',
			timestamp: Date.now(),
			semesterId: '2025-H1'
		});
		await ctx.db.insert('evaluations', {
			studentId: student2Id,
			teacherId,
			value: 2,
			categoryId: bobCategoryId,
			details: 'Bob evaluation',
			timestamp: Date.now() + 1000,
			semesterId: '2025-H1'
		});
	});

	// Filter by student name "Alice"
	const result = await t.query(api.evaluations.listAllEvaluationsPaginated, {
		studentFilter: 'Alice',
		showUnenrolled: false,
		sortAscending: false,
		paginationOpts: { numItems: 10, cursor: null }
	});

	expect(result.page).toHaveLength(1);
	expect(result.page[0].englishName).toBe('Alice Smith');
	expect(result.page[0].category).toBe('Alice Category');
});

test('listAllEvaluationsPaginated filters by teacher name', async () => {
	const t = await convexTest(schema, modules);

	// Create admin user for authentication
	await t.run(async (ctx) => {
		await ctx.db.insert('users', {
			authId: 'test-auth-id-teacher-filter',
			name: 'Admin User TeacherFilter',
			role: 'admin',
			status: 'active'
		});
	});

	const { studentId } = await createStudentWithClass(t, {
		englishName: 'Filter Student',
		chineseName: '過濾學生',
		studentId: 'STU-FILTER',
		grade: 10,
		classNum: '1',
		status: 'Enrolled'
	});

	const teacher1Id = await t.run(async (ctx) => {
		return await ctx.db.insert('users', {
			authId: 'teacher-1-filter',
			name: 'Ms. Anderson',
			role: 'teacher',
			status: 'active'
		});
	});

	const teacher2Id = await t.run(async (ctx) => {
		return await ctx.db.insert('users', {
			authId: 'teacher-2-filter',
			name: 'Mr. Brown',
			role: 'teacher',
			status: 'active'
		});
	});

	// Create categories
	const andersonCategoryId = await t.run(async (ctx) => {
		return await ctx.db.insert('point_categories', {
			name: 'Anderson Category'
		});
	});

	const brownCategoryId = await t.run(async (ctx) => {
		return await ctx.db.insert('point_categories', {
			name: 'Brown Category'
		});
	});

	// Create evaluations from both teachers
	await t.run(async (ctx) => {
		await ctx.db.insert('evaluations', {
			studentId,
			teacherId: teacher1Id,
			value: 1,
			categoryId: andersonCategoryId,
			details: 'Anderson evaluation',
			timestamp: Date.now(),
			semesterId: '2025-H1'
		});
		await ctx.db.insert('evaluations', {
			studentId,
			teacherId: teacher2Id,
			value: 2,
			categoryId: brownCategoryId,
			details: 'Brown evaluation',
			timestamp: Date.now() + 1000,
			semesterId: '2025-H1'
		});
	});

	// Filter by teacher name "Anderson"
	const result = await t.query(api.evaluations.listAllEvaluationsPaginated, {
		teacherFilter: 'Anderson',
		showUnenrolled: false,
		sortAscending: false,
		paginationOpts: { numItems: 10, cursor: null }
	});

	expect(result.page).toHaveLength(1);
	expect(result.page[0].teacherName).toBe('Ms. Anderson');
	expect(result.page[0].category).toBe('Anderson Category');
});

test('listAllEvaluationsPaginated continues with cursor', async () => {
	const t = await convexTest(schema, modules);

	// Create admin user for authentication
	await t.run(async (ctx) => {
		await ctx.db.insert('users', {
			authId: 'test-auth-id-cursor',
			name: 'Admin User Cursor',
			role: 'admin',
			status: 'active'
		});
	});

	const { studentId } = await createStudentWithClass(t, {
		englishName: 'Cursor Student',
		chineseName: '游標學生',
		studentId: 'STU-CURSOR',
		grade: 10,
		classNum: '1',
		status: 'Enrolled'
	});

	const teacherId = await t.run(async (ctx) => {
		return await ctx.db.insert('users', {
			authId: 'teacher-cursor',
			name: 'Teacher Cursor',
			role: 'teacher',
			status: 'active'
		});
	});

	// Create categories for the evaluations
	const categoryIds: Id<'point_categories'>[] = [];
	for (let i = 0; i < 5; i++) {
		const categoryId = await t.mutation(api.categories.create, {
			name: `CursorCat ${i}`
		});
		categoryIds.push(categoryId);
	}

	// Create 5 evaluations
	const now = Date.now();
	for (let i = 0; i < 5; i++) {
		await t.run(async (ctx) => {
			await ctx.db.insert('evaluations', {
				studentId,
				teacherId,
				value: i + 1,
				categoryId: categoryIds[i],
				details: `Details ${i}`,
				timestamp: now + i * 1000,
				semesterId: '2025-H1'
			});
		});
	}

	// First page
	const firstPage = await t.query(api.evaluations.listAllEvaluationsPaginated, {
		showUnenrolled: false,
		sortAscending: false,
		paginationOpts: { numItems: 2, cursor: null }
	});

	expect(firstPage.page).toHaveLength(2);
	expect(firstPage.isDone).toBe(false);

	// Second page using cursor
	const secondPage = await t.query(api.evaluations.listAllEvaluationsPaginated, {
		showUnenrolled: false,
		sortAscending: false,
		paginationOpts: { numItems: 2, cursor: firstPage.continueCursor }
	});

	expect(secondPage.page).toHaveLength(2);
	expect(secondPage.isDone).toBe(false);

	// Third page
	const thirdPage = await t.query(api.evaluations.listAllEvaluationsPaginated, {
		showUnenrolled: false,
		sortAscending: false,
		paginationOpts: { numItems: 2, cursor: secondPage.continueCursor }
	});

	expect(thirdPage.page).toHaveLength(1);
	expect(thirdPage.isDone).toBe(true);

	// Verify all evaluations were returned in correct order
	const allCategories = [
		...firstPage.page.map((e: { category: string }) => e.category),
		...secondPage.page.map((e: { category: string }) => e.category),
		...thirdPage.page.map((e: { category: string }) => e.category)
	];
	expect(allCategories).toEqual([
		'CursorCat 4',
		'CursorCat 3',
		'CursorCat 2',
		'CursorCat 1',
		'CursorCat 0'
	]);
});

// Tests for categoryId reference integrity
test('evaluation queries resolve category name from categoryId', async () => {
	const t = await convexTest(schema, modules);

	// Create admin user for authentication
	await t.run(async (ctx) => {
		await ctx.db.insert('users', {
			authId: 'test-auth-id-category-resolve',
			name: 'Admin User',
			role: 'admin',
			status: 'active'
		});
	});

	const { studentId } = await createStudentWithClass(t, {
		englishName: 'Category Test Student',
		chineseName: '類別測試學生',
		studentId: 'STU-CAT-RESOLVE',
		grade: 10,
		classNum: '1',
		status: 'Enrolled'
	});

	const teacherId = await t.run(async (ctx) => {
		return await ctx.db.insert('users', {
			authId: 'teacher-cat-resolve',
			name: 'Teacher Category',
			role: 'teacher',
			status: 'active'
		});
	});

	// Create category
	const categoryId = await t.run(async (ctx) => {
		return await ctx.db.insert('point_categories', {
			name: 'Original Category Name'
		});
	});

	// Create evaluation with categoryId reference
	await t.run(async (ctx) => {
		await ctx.db.insert('evaluations', {
			studentId,
			teacherId,
			value: 5,
			categoryId,
			details: 'Test evaluation',
			timestamp: Date.now(),
			semesterId: '2025-H1'
		});
	});

	// Query should return resolved category name
	const result = await t.query(api.evaluations.listAllEvaluationsPaginated, {
		showUnenrolled: false,
		sortAscending: false,
		paginationOpts: { numItems: 10, cursor: null }
	});

	expect(result.page).toHaveLength(1);
	expect(result.page[0].category).toBe('Original Category Name');
	expect(result.page[0].categoryId).toBe(categoryId);
});

test('changing category name reflects in evaluation queries', async () => {
	const t = await convexTest(schema, modules);

	// Create admin user for authentication
	await t.run(async (ctx) => {
		await ctx.db.insert('users', {
			authId: 'test-auth-id-name-change',
			name: 'Admin User',
			role: 'admin',
			status: 'active'
		});
	});

	const { studentId } = await createStudentWithClass(t, {
		englishName: 'Name Change Student',
		chineseName: '改名測試學生',
		studentId: 'STU-NAME-CHANGE',
		grade: 10,
		classNum: '1',
		status: 'Enrolled'
	});

	const teacherId = await t.run(async (ctx) => {
		return await ctx.db.insert('users', {
			authId: 'teacher-name-change',
			name: 'Teacher NameChange',
			role: 'teacher',
			status: 'active'
		});
	});

	// Create category
	const categoryId = await t.mutation(api.categories.create, {
		name: 'Old Category Name'
	});

	// Create evaluation with categoryId reference
	await t.run(async (ctx) => {
		await ctx.db.insert('evaluations', {
			studentId,
			teacherId,
			value: 5,
			categoryId,
			details: 'Test evaluation',
			timestamp: Date.now(),
			semesterId: '2025-H1'
		});
	});

	// Verify initial category name
	const resultBefore = await t.query(api.evaluations.listAllEvaluationsPaginated, {
		showUnenrolled: false,
		sortAscending: false,
		paginationOpts: { numItems: 10, cursor: null }
	});
	expect(resultBefore.page[0].category).toBe('Old Category Name');

	// Update category name
	await t.mutation(api.categories.update, {
		id: categoryId,
		name: 'New Category Name'
	});

	// Query should now return the new category name (no orphaning!)
	const resultAfter = await t.query(api.evaluations.listAllEvaluationsPaginated, {
		showUnenrolled: false,
		sortAscending: false,
		paginationOpts: { numItems: 10, cursor: null }
	});
	expect(resultAfter.page).toHaveLength(1);
	expect(resultAfter.page[0].category).toBe('New Category Name');
	// categoryId should remain the same
	expect(resultAfter.page[0].categoryId).toBe(categoryId);
});

describe('evaluations.update', () => {
	test('throws when evaluation does not exist', async () => {
		const t = await convexTest(schema, modules);

		// Create a real evaluation, get its ID, then delete it
		const { studentId } = await createStudentWithClass(t, {
			englishName: 'Temp Student Upd',
			chineseName: '暫時學生更新',
			studentId: generateUniqueStudentId(),
			grade: 10,
			classNum: '1',
			status: 'Enrolled'
		});

		const teacherId = await t.run(async (ctx) => {
			return ctx.db.insert('users', {
				authId: 'teacher-temp-upd',
				name: 'Temp Teacher Upd',
				role: 'teacher',
				status: 'active'
			});
		});

		const categoryId = await t.run(async (ctx) => {
			return ctx.db.insert('point_categories', {
				name: 'Temp Cat Upd'
			});
		});

		const evaluationId = await t.run(async (ctx) => {
			const id = await ctx.db.insert('evaluations', {
				studentId,
				teacherId,
				value: 1,
				categoryId,
				details: 'To be deleted',
				timestamp: Date.now(),
				semesterId: '2025-H1'
			});
			await ctx.db.delete(id);
			return id;
		});

		await expect(
			t.mutation(api.evaluations.update, { id: evaluationId, details: 'Updated' })
		).rejects.toThrow('Evaluation not found');
	});
});

describe('evaluations.getStudentEvaluationsAllByStudentIdCode', () => {
	test('returns all evaluations using studentIdCode', async () => {
		const t = await convexTest(schema, modules);

		await t.run(async (ctx) => {
			await ctx.db.insert('users', {
				authId: 'test_admin',
				name: 'Test Admin',
				role: 'admin',
				status: 'active'
			});
		});

		const { studentId } = await createStudentWithClass(t, {
			englishName: 'Code Lookup Student',
			chineseName: '碼查找學生',
			studentId: 'STU-CODE-LOOKUP',
			grade: 10,
			classNum: '1',
			status: 'Enrolled'
		});

		const categoryId = await t.mutation(api.categories.create, {
			name: 'Code Lookup Category'
		});

		const teacherId = await t.run(async (ctx) => {
			return await ctx.db.insert('users', {
				authId: 'teacher-code-lookup',
				name: 'Code Lookup Teacher',
				role: 'teacher',
				status: 'active'
			});
		});

		const timestamp = Date.now();
		await t.run(async (ctx) => {
			await ctx.db.insert('evaluations', {
				studentId,
				teacherId,
				value: 1,
				categoryId,
				details: 'Code lookup evaluation',
				timestamp: timestamp,
				semesterId: '2025-H1'
			});
		});

		const result = await t.query(api.evaluations.getStudentEvaluationsAllByStudentIdCode, {
			studentIdCode: 'STU-CODE-LOOKUP'
		});

		expect(result).toHaveLength(1);
		expect(result[0].details).toBe('Code lookup evaluation');
		expect(result[0].teacherName).toBe('Code Lookup Teacher');
		expect(result[0].englishName).toBe('Code Lookup Student');
	});

	test('returns empty array when studentIdCode not found', async () => {
		const t = await convexTest(schema, modules);

		await t.run(async (ctx) => {
			await ctx.db.insert('users', {
				authId: 'test_admin',
				name: 'Test Admin',
				role: 'admin',
				status: 'active'
			});
		});

		const result = await t.query(api.evaluations.getStudentEvaluationsAllByStudentIdCode, {
			studentIdCode: 'NONEXISTENT'
		});

		expect(result).toHaveLength(0);
	});
});

type TestCtx = Awaited<ReturnType<typeof convexTest>>;

async function seedStudent(t: TestCtx, studentIdCode: string): Promise<Id<'students'>> {
	const classId = await t.run((ctx) => ctx.db.insert('classes', { grade: 10, class: '1' }));
	return t.run((ctx) =>
		ctx.db.insert('students', {
			englishName: 'Seed Student',
			chineseName: '種子學生',
			studentId: studentIdCode,
			classId,
			status: 'Enrolled'
		})
	);
}

async function seedCategory(t: TestCtx, name = 'Test Category'): Promise<Id<'point_categories'>> {
	return t.run((ctx) => ctx.db.insert('point_categories', { name }));
}

async function seedEvaluation(
	t: TestCtx,
	args: { studentId: Id<'students'>; teacherId: Id<'users'>; categoryId: Id<'point_categories'> }
): Promise<Id<'evaluations'>> {
	return t.run((ctx) =>
		ctx.db.insert('evaluations', {
			studentId: args.studentId,
			teacherId: args.teacherId,
			value: 2,
			categoryId: args.categoryId,
			details: 'Seed evaluation',
			timestamp: Date.now(),
			semesterId: '2025-H1'
		})
	);
}

describe('evaluations.create (real handler)', () => {
	beforeEach(() => {
		mockAuthUser({ authId: 'admin-1' });
	});
	afterEach(() => vi.restoreAllMocks());

	it('creates evaluations and audit logs for the authenticated user', async () => {
		const t = await convexTest(schema, modules);

		const teacherId = await seedUser(t, { authId: 'admin-1', name: 'Admin One' });
		const studentId = await seedStudent(t, 'STU-CREATE-001');
		const categoryId = await seedCategory(t);

		const ids = await t.mutation(api.evaluations.create, {
			studentIds: [studentId],
			value: 3,
			categoryId,
			details: 'Great work',
			semesterId: '2025-H1'
		});

		expect(ids).toHaveLength(1);

		const evaluation = await t.run((ctx) => ctx.db.get(ids[0] as Id<'evaluations'>));
		expect(evaluation).toMatchObject({
			teacherId,
			studentId,
			value: 3,
			details: 'Great work'
		});

		const auditLogs = await t.run((ctx) => ctx.db.query('audit_logs').collect());
		expect(auditLogs).toHaveLength(1);
		expect(auditLogs[0]).toMatchObject({ action: 'create_evaluation', performerId: teacherId });
	});

	it('throws when the category does not exist', async () => {
		const t = await convexTest(schema, modules);

		await seedUser(t, { authId: 'admin-1', name: 'Admin One' });
		const studentId = await seedStudent(t, 'STU-CREATE-002');
		// Use a real category ID, then delete it so the row no longer exists
		const categoryId = await seedCategory(t, 'To Delete');
		await t.run((ctx) => ctx.db.delete(categoryId));

		await expect(
			t.mutation(api.evaluations.create, {
				studentIds: [studentId],
				value: 1,
				categoryId,
				details: 'x',
				semesterId: '2025-H1'
			})
		).rejects.toThrow('does not exist');
	});
});

describe('evaluations.update (real handler)', () => {
	beforeEach(() => {
		mockAuthUser({ authId: 'admin-1' });
	});
	afterEach(() => vi.restoreAllMocks());

	it('updates own evaluation and writes an audit log', async () => {
		const t = await convexTest(schema, modules);

		const teacherId = await seedUser(t, { authId: 'admin-1', name: 'Admin One' });
		const studentId = await seedStudent(t, 'STU-UPDATE-001');
		const categoryId = await seedCategory(t);
		const evaluationId = await seedEvaluation(t, { studentId, teacherId, categoryId });

		const result = await t.mutation(api.evaluations.update, {
			id: evaluationId,
			value: 5,
			details: 'Updated details'
		});

		expect(result).toEqual({ success: true });

		const evaluation = await t.run((ctx) => ctx.db.get(evaluationId));
		expect(evaluation).toMatchObject({ value: 5, details: 'Updated details' });

		const auditLogs = await t.run((ctx) => ctx.db.query('audit_logs').collect());
		expect(auditLogs).toHaveLength(1);
		expect(auditLogs[0].action).toBe('update_evaluation');
	});

	it('rejects editing an evaluation created by another teacher', async () => {
		const t = await convexTest(schema, modules);

		await seedUser(t, { authId: 'admin-1', name: 'Admin One' });
		const otherTeacher = await seedUser(t, {
			authId: 'other-teacher',
			name: 'Other Teacher',
			role: 'teacher'
		});
		const studentId = await seedStudent(t, 'STU-UPDATE-002');
		const categoryId = await seedCategory(t);
		const evaluationId = await seedEvaluation(t, {
			studentId,
			teacherId: otherTeacher,
			categoryId
		});

		await expect(
			t.mutation(api.evaluations.update, {
				id: evaluationId,
				details: 'nope'
			})
		).rejects.toThrow('Not authorized to edit this evaluation');
	});

	it("allows an active Super to correct another teacher's evaluation", async () => {
		const t = await convexTest(schema, modules);
		mockAuthUser({ authId: 'super-1' });
		const superId = await seedUser(t, { authId: 'super-1', role: 'super' });
		const otherTeacher = await seedUser(t, {
			authId: 'other-teacher-super-test',
			role: 'teacher'
		});
		const studentId = await seedStudent(t, 'STU-UPDATE-SUPER-001');
		const categoryId = await seedCategory(t);
		const evaluationId = await seedEvaluation(t, {
			studentId,
			teacherId: otherTeacher,
			categoryId
		});

		const result = await t.mutation(api.evaluations.update, {
			id: evaluationId,
			details: 'Corrected by Super'
		});

		expect(result).toEqual({ success: true });
		expect(superId).toBeDefined();
		await expect(
			t.query(api.evaluations.getEvaluation, { id: evaluationId })
		).resolves.toMatchObject({
			details: 'Corrected by Super'
		});
	});
});

describe('evaluations.remove (real handler)', () => {
	beforeEach(() => {
		mockAuthUser({ authId: 'admin-1' });
	});
	afterEach(() => vi.restoreAllMocks());

	it('removes own evaluation and writes an audit log', async () => {
		const t = await convexTest(schema, modules);

		const teacherId = await seedUser(t, { authId: 'admin-1', name: 'Admin One' });
		const studentId = await seedStudent(t, 'STU-REMOVE-001');
		const categoryId = await seedCategory(t);
		const evaluationId = await seedEvaluation(t, { studentId, teacherId, categoryId });

		await t.mutation(api.evaluations.remove, { id: evaluationId });

		const evaluation = await t.run((ctx) => ctx.db.get(evaluationId));
		expect(evaluation).toBeNull();

		const auditLogs = await t.run((ctx) => ctx.db.query('audit_logs').collect());
		expect(auditLogs).toHaveLength(1);
		expect(auditLogs[0].action).toBe('delete_evaluation');
	});

	it('rejects removing another teachers evaluation', async () => {
		const t = await convexTest(schema, modules);

		await seedUser(t, { authId: 'admin-1', name: 'Admin One' });
		const otherTeacher = await seedUser(t, {
			authId: 'other-teacher',
			name: 'Other Teacher',
			role: 'teacher'
		});
		const studentId = await seedStudent(t, 'STU-REMOVE-002');
		const categoryId = await seedCategory(t);
		const evaluationId = await seedEvaluation(t, {
			studentId,
			teacherId: otherTeacher,
			categoryId
		});

		await expect(t.mutation(api.evaluations.remove, { id: evaluationId })).rejects.toThrow(
			'Not authorized to delete this evaluation'
		);
	});

	it('throws when evaluation is locked (older than a week)', async () => {
		const t = await convexTest(schema, modules);

		const teacherId = await seedUser(t, { authId: 'admin-1', name: 'Admin One' });
		const studentId = await seedStudent(t, 'STU-REMOVE-003');
		const categoryId = await seedCategory(t);

		const oldEvaluationId = await t.run((ctx) =>
			ctx.db.insert('evaluations', {
				studentId,
				teacherId,
				value: 1,
				categoryId,
				details: 'Old evaluation',
				timestamp: Date.now() - 30 * 24 * 60 * 60 * 1000,
				semesterId: '2025-H1'
			})
		);

		await expect(t.mutation(api.evaluations.remove, { id: oldEvaluationId })).rejects.toThrow(
			'can no longer be deleted'
		);
	});
});

describe('evaluations.listRecent (real handler)', () => {
	afterEach(() => vi.restoreAllMocks());

	it('returns only evaluations from the authenticated user', async () => {
		const t = await convexTest(schema, modules);
		mockAuthUser({ authId: 'admin-1' });

		const teacherId = await seedUser(t, { authId: 'admin-1', name: 'Admin One' });
		const otherTeacherId = await seedUser(t, {
			authId: 'teacher-2',
			name: 'Other Teacher',
			role: 'teacher'
		});
		const studentId = await seedStudent(t, 'STU-RECENT-001');
		const categoryId = await seedCategory(t, 'Recent Category');
		await seedEvaluation(t, { studentId, teacherId, categoryId });
		await seedEvaluation(t, { studentId, teacherId: otherTeacherId, categoryId });

		const result = await t.query(api.evaluations.listRecent, {});
		// Unauthenticated reads return a cursor shape; this test is signed in.
		const rows = Array.isArray(result) ? result : [];

		expect(rows).toHaveLength(1);
		expect(rows[0].teacherId).toBe(teacherId);
		expect(rows[0].details).toBe('Seed evaluation');
		expect(rows[0].category).toBe('Recent Category');
	});

	it('includes admin-authored evaluations for Not Enrolled students', async () => {
		const t = await convexTest(schema, modules);
		mockAuthUser({ authId: 'admin-1' });

		const adminId = await seedUser(t, { authId: 'admin-1', name: 'Admin One', role: 'admin' });
		const classId = await t.run((ctx) => ctx.db.insert('classes', { grade: 10, class: '1' }));
		const unenrolledStudentId = await t.run((ctx) =>
			ctx.db.insert('students', {
				englishName: 'Unenrolled Student',
				chineseName: '未入學學生',
				studentId: 'STU-UNENROLLED-ADMIN-001',
				classId,
				status: 'Not Enrolled'
			})
		);

		const categoryId = await seedCategory(t);
		await seedEvaluation(t, { studentId: unenrolledStudentId, teacherId: adminId, categoryId });

		const result = await t.query(api.evaluations.listRecent, {});
		const rows = Array.isArray(result) ? result : [];

		expect(rows).toHaveLength(1);
		expect(rows[0].teacherId).toBe(adminId);
	});

	it('returns empty list when not authenticated', async () => {
		const t = await convexTest(schema, modules);
		mockAuthUser(null);

		const result = await t.query(api.evaluations.listRecent, {});

		expect(result).toEqual({ evaluations: [], cursor: null });
	});

	it('filters out unenrolled students for non-admin users', async () => {
		const t = await convexTest(schema, modules);
		mockAuthUser({ authId: 'teacher-1' });

		const teacherId = await seedUser(t, { authId: 'teacher-1', role: 'teacher' });
		const classId = await t.run((ctx) => ctx.db.insert('classes', { grade: 10, class: '1' }));

		const unenrolledStudentId = await t.run((ctx) =>
			ctx.db.insert('students', {
				englishName: 'Unenrolled Student',
				chineseName: '未入學學生',
				studentId: 'STU-UNENROLLED-001',
				classId,
				status: 'Not Enrolled'
			})
		);

		const categoryId = await seedCategory(t);
		await seedEvaluation(t, {
			studentId: unenrolledStudentId,
			teacherId,
			categoryId
		});

		const result = await t.query(api.evaluations.listRecent, {});

		expect(result).toHaveLength(0);
	});
});

describe('evaluations.getUserByAuthId (real handler)', () => {
	afterEach(() => vi.restoreAllMocks());

	it('returns the matching user role and status', async () => {
		const t = await convexTest(schema, modules);
		mockAuthUser({ authId: 'admin-1' });

		await seedUser(t, { authId: 'target-user', name: 'Target', role: 'teacher' });

		const result = await t.query(api.evaluations.getUserByAuthId, {
			authId: 'target-user'
		});

		expect(result).toEqual({ authId: 'target-user', role: 'teacher', status: 'active' });
	});

	it('returns null when not authenticated', async () => {
		const t = await convexTest(schema, modules);
		mockAuthUser(null);

		const result = await t.query(api.evaluations.getUserByAuthId, {
			authId: 'target-user'
		});

		expect(result).toBeNull();
	});
});

describe('evaluations.getStudentByStudentIdCode (real handler)', () => {
	afterEach(() => vi.restoreAllMocks());

	it('returns student by studentId code for non-student users', async () => {
		const t = await convexTest(schema, modules);
		mockAuthUser({ authId: 'admin-1' });
		await seedUser(t, { authId: 'admin-1', role: 'admin' });

		const studentId = await seedStudent(t, 'S1001');

		const result = await t.query(api.evaluations.getStudentByStudentIdCode, {
			studentIdCode: 'S1001'
		});

		expect(result?._id).toEqual(studentId);
		expect(result?.studentId).toBe('S1001');
	});

	it('throws when not authenticated', async () => {
		const t = await convexTest(schema, modules);
		mockAuthUser(null);

		await expect(
			t.query(api.evaluations.getStudentByStudentIdCode, {
				studentIdCode: 'S1001'
			})
		).rejects.toThrow('Unauthorized');
	});

	it('rejects pending staff from student lookup', async () => {
		const t = await convexTest(schema, modules);
		mockAuthUser({ authId: 'pending-teacher' });
		await seedUser(t, { authId: 'pending-teacher', role: 'teacher', status: 'pending' });

		await expect(
			t.query(api.evaluations.getStudentByStudentIdCode, { studentIdCode: 'S1001' })
		).rejects.toThrow('International staff access required');
	});

	it('rejects ESL-only staff from student lookup', async () => {
		const t = await convexTest(schema, modules);
		mockAuthUser({ authId: 'esl-only-teacher' });
		await seedUser(t, {
			authId: 'esl-only-teacher',
			role: 'teacher',
			status: 'active',
			departmentRoles: { esl: 'teacher' }
		});

		await expect(
			t.query(api.evaluations.getStudentByStudentIdCode, { studentIdCode: 'S1001' })
		).rejects.toThrow('International staff access required');
	});
});

describe('evaluations.getStudentEvaluationsAll (real handler)', () => {
	beforeEach(() => {
		mockAuthUser({ authId: 'admin-1' });
	});
	afterEach(() => vi.restoreAllMocks());

	it('returns all evaluations for a student with teacher names', async () => {
		const t = await convexTest(schema, modules);

		const teacherId = await seedUser(t, { authId: 'admin-1', name: 'Admin One' });
		const studentId = await seedStudent(t, 'STU-ALL-001');
		const categoryId = await seedCategory(t);
		await seedEvaluation(t, { studentId, teacherId, categoryId });

		const result = await t.query(api.evaluations.getStudentEvaluationsAll, { studentId });

		expect(result).toHaveLength(1);
		expect(result[0].teacherName).toBe('Admin One');
	});
});

describe('evaluations.listAllEvaluations (real handler)', () => {
	beforeEach(() => {
		mockAuthUser({ authId: 'admin-1' });
	});
	afterEach(() => vi.restoreAllMocks());

	it('returns evaluations and hides unenrolled students by default', async () => {
		const t = await convexTest(schema, modules);

		const teacherId = await seedUser(t, { authId: 'admin-1', name: 'Admin One' });
		const categoryId = await seedCategory(t);
		const classId = await t.run((ctx) => ctx.db.insert('classes', { grade: 10, class: '1' }));

		const enrolledStudentId = await t.run((ctx) =>
			ctx.db.insert('students', {
				englishName: 'Enrolled Student',
				chineseName: '在學學生',
				studentId: 'STU-LIST-001',
				classId,
				status: 'Enrolled'
			})
		);
		const unenrolledStudentId = await t.run((ctx) =>
			ctx.db.insert('students', {
				englishName: 'Not Enrolled Student',
				chineseName: '未入學學生',
				studentId: 'STU-LIST-002',
				classId,
				status: 'Not Enrolled'
			})
		);

		await seedEvaluation(t, { studentId: enrolledStudentId, teacherId, categoryId });
		await seedEvaluation(t, { studentId: unenrolledStudentId, teacherId, categoryId });

		const result = await t.query(api.evaluations.listAllEvaluations, {});

		expect(result).toHaveLength(1);
		expect(result[0].studentId).toBe(enrolledStudentId.toString());
	});

	it('includes unenrolled students when showUnenrolled is true', async () => {
		const t = await convexTest(schema, modules);

		const teacherId = await seedUser(t, { authId: 'admin-1', name: 'Admin One' });
		const categoryId = await seedCategory(t);
		const classId = await t.run((ctx) => ctx.db.insert('classes', { grade: 10, class: '1' }));
		const unenrolledStudentId = await t.run((ctx) =>
			ctx.db.insert('students', {
				englishName: 'Not Enrolled Student',
				chineseName: '未入學學生',
				studentId: 'STU-LIST-003',
				classId,
				status: 'Not Enrolled'
			})
		);
		await seedEvaluation(t, { studentId: unenrolledStudentId, teacherId, categoryId });

		const result = await t.query(api.evaluations.listAllEvaluations, {
			showUnenrolled: true
		});

		expect(result).toHaveLength(1);
	});
});

describe('evaluations.getWeeklyReportDetail (real handler)', () => {
	beforeEach(() => {
		mockAuthUser({ authId: 'admin-1' });
	});
	afterEach(() => vi.restoreAllMocks());

	it('aggregates per-student points within the week', async () => {
		const t = await convexTest(schema, modules);

		const teacherId = await seedUser(t, { authId: 'admin-1', name: 'Admin One' });
		const studentId = await seedStudent(t, 'STU-WEEKLY-001');
		const categoryId = await seedCategory(t, 'Participation');

		// fridayDate is the Monday of the week; eval timestamps must be strictly after it
		const monday = Date.now() - 100000;

		await t.run((ctx) =>
			ctx.db.insert('evaluations', {
				studentId,
				teacherId,
				value: 2,
				categoryId,
				details: 'First',
				timestamp: monday + 1000,
				semesterId: '2025-H1'
			})
		);
		await t.run((ctx) =>
			ctx.db.insert('evaluations', {
				studentId,
				teacherId,
				value: 3,
				categoryId,
				details: 'Second',
				timestamp: monday + 2000,
				semesterId: '2025-H1'
			})
		);

		const result = await t.query(api.evaluations.getWeeklyReportDetail, {
			fridayDate: monday
		});

		expect(result).toHaveLength(1);
		expect(result[0].studentId).toBe('STU-WEEKLY-001');
		expect(result[0].totalPoints).toBe(5);
		expect(result[0].pointsByCategory).toEqual({ Participation: 5 });
	});
});

describe('evaluation read authorization (real handlers)', () => {
	afterEach(() => vi.restoreAllMocks());

	it('rejects pending teachers from teacher history reads', async () => {
		const t = await convexTest(schema, modules);
		mockAuthUser({ authId: 'pending-teacher' });
		await seedUser(t, { authId: 'pending-teacher', role: 'teacher', status: 'pending' });
		const studentId = await seedStudent(t, 'PENDING-READ-001');

		await expect(
			t.query(api.evaluations.getStudentEvaluationsByTeacher, { studentId })
		).rejects.toThrow('International staff access required');
	});

	it('rejects ESL-only staff from teacher history reads', async () => {
		const t = await convexTest(schema, modules);
		mockAuthUser({ authId: 'esl-only-teacher' });
		await seedUser(t, {
			authId: 'esl-only-teacher',
			role: 'teacher',
			status: 'active',
			departmentRoles: { esl: 'teacher' }
		});
		const studentId = await seedStudent(t, 'ESL-READ-001');

		await expect(
			t.query(api.evaluations.getStudentEvaluationsByTeacher, { studentId })
		).rejects.toThrow('International staff access required');
	});

	it('hides evaluations from inactive admins', async () => {
		const t = await convexTest(schema, modules);
		mockAuthUser({ authId: 'inactive-admin' });
		const adminId = await seedUser(t, {
			authId: 'inactive-admin',
			role: 'admin',
			status: 'pending'
		});
		const studentId = await seedStudent(t, 'INACTIVE-READ-001');
		const categoryId = await seedCategory(t);
		const evaluationId = await seedEvaluation(t, {
			studentId,
			teacherId: adminId,
			categoryId
		});

		const result = await t.query(api.evaluations.getEvaluation, { id: evaluationId });

		expect(result).toBeNull();
	});
});

describe('evaluations.getStudentEvaluationsAllByTeacher (real handler)', () => {
	afterEach(() => vi.restoreAllMocks());

	it('returns evaluations from ALL teachers for the student, not just the viewer', async () => {
		const t = await convexTest(schema, modules);

		mockAuthUser({ authId: 'teacher-viewer', role: 'teacher' });
		const viewerTeacherId = await seedUser(t, { authId: 'teacher-viewer', role: 'teacher' });
		const otherTeacherId = await seedUser(t, {
			authId: 'other-teacher-x',
			name: 'Other Teacher',
			role: 'teacher'
		});
		const studentId = await seedStudent(t, 'STU-XTEACHER-001');
		const categoryId = await seedCategory(t);
		await seedEvaluation(t, { studentId, teacherId: viewerTeacherId, categoryId });
		await seedEvaluation(t, { studentId, teacherId: otherTeacherId, categoryId });

		const result = await t.query(api.evaluations.getStudentEvaluationsAllByTeacher, { studentId });

		// Both teachers' evaluations are visible to a teacher in the cross-teacher scope.
		expect(result).toHaveLength(2);
		const names = result.map((e: { teacherName: string }) => e.teacherName).sort();
		expect(names).toContain('Other Teacher');
		expect(names).toHaveLength(2);
	});

	it('throws for non-teacher staff', async () => {
		const t = await convexTest(schema, modules);
		mockAuthUser({ authId: 'admin-1' });
		await seedUser(t, { authId: 'admin-1', role: 'admin' });
		const studentId = await seedStudent(t, 'STU-XTEACHER-002');

		await expect(
			t.query(api.evaluations.getStudentEvaluationsAllByTeacher, { studentId })
		).rejects.toThrow();
	});

	it('throws for students', async () => {
		const t = await convexTest(schema, modules);
		mockAuthUser({ authId: 'student-1', email: 's999001@std.hwhs.tc.edu.tw' });
		const studentId = await seedStudent(t, 'STU-XTEACHER-003');

		await expect(
			t.query(api.evaluations.getStudentEvaluationsAllByTeacher, { studentId })
		).rejects.toThrow();
	});
});

describe('evaluations.getStudentEvaluationsAnonymous (real handler)', () => {
	afterEach(() => vi.restoreAllMocks());

	it('returns anonymous evaluations for the Enrolled student matched by email', async () => {
		const t = await convexTest(schema, modules);

		const teacherId = await seedUser(t, { authId: 'teacher-1', role: 'teacher' });
		const studentId = await seedStudent(t, '999001');
		const categoryId = await seedCategory(t);

		// Authenticated via a student-domain Google email; no users profile row exists
		mockAuthUser({ authId: 'student-1', email: 's999001@std.hwhs.tc.edu.tw' });

		await seedEvaluation(t, { studentId, teacherId, categoryId });

		const result = await t.query(api.evaluations.getStudentEvaluationsAnonymous, {});

		expect(result).toHaveLength(1);
		expect(result[0]).toMatchObject({ value: 2, details: 'Seed evaluation' });
		expect(result[0]).not.toHaveProperty('teacherId');
		expect(result[0]).not.toHaveProperty('teacherName');
	});

	it('returns no evaluations for a Not Enrolled student record', async () => {
		const t = await convexTest(schema, modules);

		const studentId = await seedStudent(t, '999002');
		await t.run((ctx) => ctx.db.patch(studentId, { status: 'Not Enrolled' }));

		mockAuthUser({ authId: 'student-2', email: 's999002@std.hwhs.tc.edu.tw' });

		const result = await t.query(api.evaluations.getStudentEvaluationsAnonymous, {});

		expect(result).toEqual([]);
	});

	it('returns no evaluations when the email matches no student record', async () => {
		const t = await convexTest(schema, modules);

		mockAuthUser({ authId: 'student-3', email: 's999999@std.hwhs.tc.edu.tw' });

		const result = await t.query(api.evaluations.getStudentEvaluationsAnonymous, {});

		expect(result).toEqual([]);
	});

	it('throws for non-student users', async () => {
		const t = await convexTest(schema, modules);
		mockAuthUser({ authId: 'admin-1' });
		await seedUser(t, { authId: 'admin-1', role: 'admin' });

		await expect(t.query(api.evaluations.getStudentEvaluationsAnonymous, {})).rejects.toThrow(
			'Only students can access this endpoint'
		);
	});
});
