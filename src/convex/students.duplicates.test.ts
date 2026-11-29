import { expect, test, describe, afterEach, vi } from 'vite-plus/test';
import { convexTest, modules, mockAuthUser, seedUser } from './test.setup';
import schema from './schema';
import { api } from './_generated/api';

type ImportStudent = {
	studentId: string;
	englishName: string;
	chineseName: string;
	grade: number;
	class?: string;
	note?: string;
};

async function setupAdmin() {
	const t = await convexTest(schema, modules);
	await seedUser(t, { authId: 'import-admin', name: 'Import Admin', role: 'admin' });
	mockAuthUser({ authId: 'import-admin', name: 'Import Admin', role: 'admin', status: 'active' });
	return t;
}

describe('checkStudentIdExists query', () => {
	afterEach(() => vi.restoreAllMocks());

	test('returns { exists: true } for existing student ID and { exists: false } when absent', async () => {
		const t = await setupAdmin();

		await t.mutation(api.students.create, {
			englishName: 'Test Student',
			chineseName: '測試學生',
			studentId: '7001001',
			grade: 9,
			status: 'Enrolled'
		});

		await expect(
			t.query(api.students.checkStudentIdExists, { studentId: '7001001' })
		).resolves.toEqual({ exists: true });

		await expect(
			t.query(api.students.checkStudentIdExists, { studentId: '7009999' })
		).resolves.toEqual({ exists: false });
	});

	test('excludes the student being edited via excludeId', async () => {
		const t = await setupAdmin();

		const studentId = await t.mutation(api.students.create, {
			englishName: 'Edit Test',
			chineseName: '編輯測試',
			studentId: '7001002',
			grade: 10,
			status: 'Enrolled'
		});

		await expect(
			t.query(api.students.checkStudentIdExists, {
				studentId: '7001002',
				excludeId: studentId
			})
		).resolves.toEqual({ exists: false });
	});
});

describe('bulkImportWithDuplicateCheck mutation', () => {
	afterEach(() => vi.restoreAllMocks());

	test('imports new students when no duplicates exist and persists note defaults', async () => {
		const t = await setupAdmin();

		const result = await t.mutation(api.students.bulkImportWithDuplicateCheck, {
			mode: 'halt',
			students: [
				{
					studentId: '7001234',
					englishName: 'Note Test',
					chineseName: '註記測試',
					grade: 7,
					class: '1',
					note: 'Special accommodations required'
				},
				{
					studentId: '7001235',
					englishName: 'No Note Test',
					chineseName: '無註記測試',
					grade: 7,
					class: '1'
				}
			]
		});

		expect(result.created).toEqual(['7001234', '7001235']);
		expect(result.skipped).toEqual([]);
		expect(result.updated).toEqual([]);

		const students = await t.run((ctx) => ctx.db.query('students').collect());
		expect(students).toHaveLength(2);
		expect(students.find((s) => s.studentId === '7001234')?.note).toBe(
			'Special accommodations required'
		);
		expect(students.find((s) => s.studentId === '7001235')?.note).toBe('');
	});

	test('detects duplicates within the same batch and skips them in skip mode', async () => {
		const t = await setupAdmin();

		const batch: ImportStudent[] = [
			{ studentId: '7002001', englishName: 'First', chineseName: '一', grade: 8 },
			{ studentId: '7002002', englishName: 'Second', chineseName: '二', grade: 8 },
			{ studentId: '7002001', englishName: 'Dup First', chineseName: '重一', grade: 8 }
		];

		const result = await t.mutation(api.students.bulkImportWithDuplicateCheck, {
			mode: 'skip',
			students: batch
		});

		expect(result.created).toEqual(['7002002']);
		expect(result.skipped).toEqual(['7002001']);
	});

	test('skips existing DB students in skip mode and updates them in update mode', async () => {
		const t = await setupAdmin();

		await t.mutation(api.students.create, {
			englishName: 'Existing Student',
			chineseName: '現有學生',
			studentId: '7003001',
			grade: 11,
			status: 'Enrolled'
		});

		const incoming: ImportStudent[] = [
			{ studentId: '7003001', englishName: 'Updated Name', chineseName: '更新學生', grade: 11 },
			{ studentId: '7003002', englishName: 'Brand New', chineseName: '新學生', grade: 11 }
		];

		const skipRes = await t.mutation(api.students.bulkImportWithDuplicateCheck, {
			mode: 'skip',
			students: incoming
		});
		expect(skipRes.created).toEqual(['7003002']);
		expect(skipRes.skipped).toEqual(['7003001']);

		const updateRes = await t.mutation(api.students.bulkImportWithDuplicateCheck, {
			mode: 'update',
			students: [
				{ studentId: '7003001', englishName: 'Updated Name', chineseName: '更新學生', grade: 11 }
			]
		});
		expect(updateRes.updated).toEqual(['7003001']);

		const students = await t.run((ctx) => ctx.db.query('students').collect());
		expect(students.find((s) => s.studentId === '7003001')?.englishName).toBe('Updated Name');
	});
});
