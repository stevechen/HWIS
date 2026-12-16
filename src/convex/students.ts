import { query, mutation } from './_generated/server';
import { v } from 'convex/values';
import { paginationOptsValidator } from 'convex/server';
import type { Id, Doc } from './_generated/dataModel';
import {
	requireAdminForSensitiveOperation,
	requireSuperForSensitiveOperation,
	getAuthenticatedUser,
	isStudentEmail,
	isTestRuntime,
	isProdDeployment,
	getEnvValue,
	requireInternationalStaffForSensitiveOperation
} from './auth';
import { hasApplicationAccess } from './shared/authorization';
import { resolveStudentFromEmail } from './shared/student';
import {
	GRADES,
	countClassesByGrade,
	getDisplayName,
	classSortPriority
} from './shared/class_roster';
import { assertUniqueStudentId } from './shared/student';
import {
	HOUSES,
	buildTotalsMapFromEvaluations,
	deleteStudentPointTotal,
	projectClassStats,
	projectHouseStats,
	requestBoardRefresh,
	type ClassStats,
	type HousesStats
} from './board_rollups';
import { displayStaffName } from './shared/staff_name';
import { verifyActiveDisplayToken } from './displays';
import type { MutationCtx, QueryCtx } from './_generated/server';

// Validate studentId is a 6- or 7-digit number
function validateStudentId(studentId: string): void {
	if (isTestRuntime) return;
	if (!/^\d{6,7}$/.test(studentId)) {
		throw new Error('Student ID must be a 6- or 7-digit number');
	}
}

// Get or create a class based on grade and class name
// className: "default", "IB", "1", "2", etc.
async function getOrCreateClass(
	ctx: MutationCtx,
	grade: number,
	className: string
): Promise<Id<'classes'>> {
	if (grade < 7 || grade > 12) {
		throw new Error('Grade must be between 7 and 12');
	}

	const existingClass = await ctx.db
		.query('classes')
		.withIndex('by_grade_class', (q) => q.eq('grade', grade).eq('class', className))
		.first();

	if (existingClass) {
		return existingClass._id;
	}

	return await ctx.db.insert('classes', {
		grade,
		class: className
	});
}

export const list = query({
	args: {
		search: v.optional(v.string()),
		status: v.optional(v.union(v.literal('Enrolled'), v.literal('Not Enrolled'))),
		classId: v.optional(v.id('classes')),
		_trigger: v.optional(v.number())
	},
	handler: async (ctx, args) => {
		try {
			await requireInternationalStaffForSensitiveOperation(ctx);
		} catch (e) {
			const msg = e instanceof Error ? e.message : String(e);
			if (msg === 'Unauthorized') {
				return [];
			}
			throw e;
		}

		let students;
		let statusIndexUsed = false;
		if (args.classId !== undefined) {
			students = await ctx.db
				.query('students')
				.withIndex('by_classId', (q) => q.eq('classId', args.classId!))
				.take(200);
		} else if (args.status !== undefined) {
			students = await ctx.db
				.query('students')
				.withIndex('by_status', (q) => q.eq('status', args.status as 'Enrolled' | 'Not Enrolled'))
				.take(400);
			statusIndexUsed = true;
		} else {
			students = await ctx.db.query('students').take(200);
		}

		const filtered = students.filter((s) => {
			if (!statusIndexUsed && args.status !== undefined && s.status !== args.status) return false;
			if (args.search) {
				const search = args.search.toLowerCase();
				const matchesSearch =
					s.englishName.toLowerCase().includes(search) ||
					s.chineseName.includes(search) ||
					s.studentId.toLowerCase().includes(search);
				if (!matchesSearch) return false;
			}
			return true;
		});

		// Enrich with class info from classes table
		const classIds = [
			...new Set(
				filtered.map((s) => s.classId).filter((id): id is Id<'classes'> => id !== undefined)
			)
		];
		const classRecords = await Promise.all(classIds.map((id) => ctx.db.get(id)));
		const classMap = new Map(classRecords.filter(Boolean).map((c) => [c!._id, c!]));

		// Enrich with teacher names
		const teacherIds = [
			...new Set(
				classRecords
					.filter(Boolean)
					.map((c) => c!.homeroomTeacherId)
					.filter((id): id is Id<'users'> => id !== undefined)
			)
		];
		const teachers = await Promise.all(teacherIds.map((id) => ctx.db.get(id)));
		const teacherMap = new Map(
			teachers.filter(Boolean).map((t) => [t!._id, displayStaffName(t!.name)])
		);

		const result = filtered.map((s) => {
			const classInfo = s.classId ? classMap.get(s.classId) || null : null;
			const homeroomTeacherName = classInfo?.homeroomTeacherId
				? teacherMap.get(classInfo.homeroomTeacherId) || null
				: null;
			return {
				...s,
				classInfo: classInfo ? { ...classInfo, homeroomTeacherName } : null
			};
		});

		return result.sort((a, b) => a.englishName.localeCompare(b.englishName));
	}
});

export const listPaginated = query({
	args: {
		paginationOpts: paginationOptsValidator,
		search: v.optional(v.string()),
		status: v.optional(v.union(v.literal('Enrolled'), v.literal('Not Enrolled'))),
		grade: v.optional(v.number()),
		class: v.optional(v.string()),
		house: v.optional(
			v.union(
				v.literal('Heracles'),
				v.literal('Wukong'),
				v.literal('Ixbalam'),
				v.literal('Setna'),
				v.literal('__unassigned')
			)
		),
		sortBy: v.union(
			v.literal('studentId'),
			v.literal('englishName'),
			v.literal('chineseName'),
			v.literal('grade'),
			v.literal('house')
		),
		sortDirection: v.union(v.literal('asc'), v.literal('desc'))
	},
	handler: async (ctx, args) => {
		await requireAdminForSensitiveOperation(ctx);

		// Index path (single implementation, no legacy fallback).
		return await listPaginatedIndexed(ctx, args);
	}
});

/**
 * Super-only system status: row counts and environment flags. Cheap — safe to
 * call on every page load.
 */
export const getSystemStatus = query({
	args: {},
	handler: async (ctx) => {
		await requireSuperForSensitiveOperation(ctx);

		const environment = {
			deployment: getEnvValue('CONVEX_DEPLOYMENT') ?? 'unknown',
			isProd: isProdDeployment,
			nodeEnv: getEnvValue('NODE_ENV') ?? 'unknown'
		};

		const all = await ctx.db.query('students').take(5000);
		const byHouse: Record<string, number> = {};
		for (const s of all) {
			const h = s.house ?? '__unassigned';
			byHouse[h] = (byHouse[h] ?? 0) + 1;
		}
		const counts = {
			total: all.length,
			enrolled: all.filter((s) => s.status === 'Enrolled').length,
			notEnrolled: all.filter((s) => s.status === 'Not Enrolled').length,
			byHouse
		};

		return { environment, counts };
	}
});

async function listPaginatedIndexed(
	ctx: QueryCtx,
	args: {
		paginationOpts: { cursor: string | null; numItems: number };
		search?: string;
		status?: 'Enrolled' | 'Not Enrolled';
		grade?: number;
		class?: string;
		house?: 'Heracles' | 'Wukong' | 'Ixbalam' | 'Setna' | '__unassigned';
		sortBy: 'studentId' | 'englishName' | 'chineseName' | 'grade' | 'house';
		sortDirection: 'asc' | 'desc';
	}
) {
	// Determine which index to use for the initial scan. Each branch collects
	// directly, because a Convex `QueryInitializer` cannot be reassigned to the
	// `Query` returned by `.withIndex()`.
	let students: Doc<'students'>[] = [];
	let indexUsed = false;

	// Priority: status + classId > status + house > status > house > full scan
	if (args.status !== undefined && args.class !== undefined) {
		// Need to resolve class name to classId first
		const classRecord = await ctx.db
			.query('classes')
			.withIndex('by_grade_class', (q) => q.eq('grade', args.grade || 0).eq('class', args.class!))
			.first();
		if (classRecord) {
			students = await ctx.db
				.query('students')
				.withIndex('by_status_classId', (q) =>
					q.eq('status', args.status!).eq('classId', classRecord._id)
				)
				.collect();
			indexUsed = true;
		}
	} else if (
		args.status !== undefined &&
		args.house !== undefined &&
		args.house !== '__unassigned'
	) {
		const houseValue = args.house as 'Heracles' | 'Wukong' | 'Ixbalam' | 'Setna';
		students = await ctx.db
			.query('students')
			.withIndex('by_status_house', (q) => q.eq('status', args.status!).eq('house', houseValue))
			.collect();
		indexUsed = true;
	} else if (args.status !== undefined) {
		students = await ctx.db
			.query('students')
			.withIndex('by_status', (q) => q.eq('status', args.status!))
			.collect();
		indexUsed = true;
	} else if (args.house !== undefined && args.house !== '__unassigned') {
		const houseValue = args.house as 'Heracles' | 'Wukong' | 'Ixbalam' | 'Setna';
		students = await ctx.db
			.query('students')
			.withIndex('by_house', (q) => q.eq('house', houseValue))
			.collect();
		indexUsed = true;
	}

	// Collect the full candidate set. The index (when used) already narrows the
	// candidate set; post-filters (search, grade, house unassigned) and pagination
	// must run over the entire candidate set, so we must NOT truncate here.
	if (!indexUsed) {
		students = await ctx.db.query('students').collect();
	}

	// Hydrate with class info
	const classIds = [...new Set(students.map((s) => s.classId))];
	const classRecords = await Promise.all(classIds.map((id) => ctx.db.get(id)));
	const validClassRecords = classRecords.filter((c): c is NonNullable<typeof c> => c != null);
	const classMap = new Map(validClassRecords.map((c) => [c._id, c]));
	const teacherIds = [
		...new Set(
			validClassRecords
				.map((c) => c.homeroomTeacherId)
				.filter((id): id is Id<'users'> => id !== undefined)
		)
	];
	const teachers = await Promise.all(teacherIds.map((id) => ctx.db.get(id)));
	const validTeachers = teachers.filter((t): t is NonNullable<typeof t> => t != null);
	const teacherMap = new Map(validTeachers.map((t) => [t._id, displayStaffName(t.name)]));

	const hydrated = students.map((student) => {
		const classInfo = classMap.get(student.classId) || null;
		return {
			...student,
			classInfo: classInfo
				? {
						...classInfo,
						homeroomTeacherName: classInfo.homeroomTeacherId
							? teacherMap.get(classInfo.homeroomTeacherId) || 'Unknown Teacher'
							: null
					}
				: null
		};
	});

	// Apply remaining filters (grade, class name, house unassigned, search)
	const search = args.search?.toLowerCase();
	const filtered = hydrated.filter((student) => {
		if (args.grade !== undefined && student.classInfo?.grade !== args.grade) return false;
		if (args.class !== undefined && student.classInfo?.class !== args.class) return false;
		if (args.house === '__unassigned' && student.house !== undefined) return false;
		if (args.house !== undefined && args.house !== '__unassigned' && student.house !== args.house)
			return false;
		if (search) {
			if (
				!student.englishName.toLowerCase().includes(search) &&
				!student.chineseName.includes(search) &&
				!student.studentId.toLowerCase().includes(search)
			)
				return false;
		}
		return true;
	});

	// Sort. The index is only used to narrow the candidate set above; the final
	// ordering must always come from an explicit JS sort so the result is identical
	// to the legacy path. (Relying on index order was unsound: e.g. a status filter
	// selects the by_status index, which is ordered by status, not by the requested
	// sort key like house.)
	const compare = (a: (typeof filtered)[number], b: (typeof filtered)[number]) => {
		if (args.sortBy === 'house') {
			const houseA = a.house ?? '';
			const houseB = b.house ?? '';
			if (houseA !== houseB) {
				if (!houseA) return -1;
				if (!houseB) return 1;
				return houseA.localeCompare(houseB);
			}
		} else if (args.sortBy !== 'grade') {
			const fieldA = a[args.sortBy];
			const fieldB = b[args.sortBy];
			if (fieldA !== fieldB) return String(fieldA).localeCompare(String(fieldB));
		}
		return a._id.localeCompare(b._id);
	};
	const sorted: typeof filtered = [...filtered].sort((a, b) => {
		if (args.sortBy === 'grade') {
			const direction = args.sortDirection === 'asc' ? 1 : -1;
			const gradeDiff = (a.classInfo?.grade ?? 0) - (b.classInfo?.grade ?? 0);
			if (gradeDiff !== 0) return gradeDiff * direction;
			const classDiff =
				classSortPriority(a.classInfo?.class ?? '') - classSortPriority(b.classInfo?.class ?? '');
			if (classDiff !== 0) return classDiff;
			return a._id.localeCompare(b._id);
		}
		const result = compare(a, b);
		return args.sortDirection === 'asc' ? result : -result;
	});

	// Paginate
	const offset = args.paginationOpts.cursor ? Number(args.paginationOpts.cursor) : 0;
	const page = sorted.slice(offset, offset + args.paginationOpts.numItems);
	const nextOffset = offset + page.length;
	const result = {
		page,
		isDone: nextOffset >= sorted.length,
		continueCursor: String(nextOffset)
	};

	return result;
}

export const create = mutation({
	args: {
		englishName: v.string(),
		chineseName: v.string(),
		studentId: v.string(), // Must be 6- or 7-digit number
		grade: v.number(), // Grade (7-12) - will get or create class
		class: v.optional(v.string()), // Class number (e.g., "1", "2"), defaults to "1"
		status: v.union(v.literal('Enrolled'), v.literal('Not Enrolled')),
		note: v.optional(v.string()),
		house: v.optional(
			v.union(v.literal('Heracles'), v.literal('Wukong'), v.literal('Ixbalam'), v.literal('Setna'))
		),
		upsert: v.optional(v.boolean())
	},
	handler: async (ctx, args) => {
		await requireAdminForSensitiveOperation(ctx);

		validateStudentId(args.studentId);

		const className = args.class || 'default';
		const classId = await getOrCreateClass(ctx, args.grade, className);

		const existing = await ctx.db
			.query('students')
			.withIndex('by_studentId', (q) => q.eq('studentId', args.studentId))
			.first();

		if (existing) {
			if (args.upsert) {
				await ctx.db.patch(existing._id, {
					englishName: args.englishName,
					chineseName: args.chineseName,
					classId,
					status: args.status,
					note: args.note ?? '',
					house: args.house
				});
				await requestBoardRefresh(ctx);
				return existing._id;
			}
			throw new Error('Student ID already exists');
		}

		const id = await ctx.db.insert('students', {
			englishName: args.englishName,
			chineseName: args.chineseName,
			studentId: args.studentId,
			classId,
			status: args.status,
			note: args.note ?? '',
			house: args.house
		});
		await requestBoardRefresh(ctx);
		return id;
	}
});

export const update = mutation({
	args: {
		id: v.id('students'),
		englishName: v.string(),
		chineseName: v.string(),
		studentId: v.string(), // Must be 6- or 7-digit number
		grade: v.number(), // Grade (7-12) - will get or create class
		class: v.optional(v.string()), // Class name: "default", "IB", "1", "2", etc. - defaults to "default"
		status: v.union(v.literal('Enrolled'), v.literal('Not Enrolled')),
		note: v.optional(v.string()),
		house: v.optional(
			v.union(v.literal('Heracles'), v.literal('Wukong'), v.literal('Ixbalam'), v.literal('Setna'))
		)
	},
	handler: async (ctx, args) => {
		await requireAdminForSensitiveOperation(ctx);

		validateStudentId(args.studentId);

		const className = args.class || 'default';
		const classId = await getOrCreateClass(ctx, args.grade, className);

		const existing = await ctx.db.get(args.id);
		if (!existing) throw new Error('Student not found');

		await assertUniqueStudentId(ctx.db, args.studentId, args.id);

		const updateData: {
			englishName: string;
			chineseName: string;
			studentId: string;
			classId: Id<'classes'>;
			status: 'Enrolled' | 'Not Enrolled';
			note?: string;
			house?: Doc<'students'>['house'];
		} = {
			englishName: args.englishName,
			chineseName: args.chineseName,
			studentId: args.studentId,
			classId,
			status: args.status
		};

		if (args.note !== undefined) {
			updateData.note = args.note ?? '';
		}

		if (args.house !== undefined) {
			updateData.house = args.house;
		}

		await ctx.db.patch(args.id, updateData);
		await requestBoardRefresh(ctx);
	}
});

export const remove = mutation({
	args: {
		id: v.id('students')
	},
	handler: async (ctx, args) => {
		await requireAdminForSensitiveOperation(ctx);
		const evaluations = await ctx.db
			.query('evaluations')
			.withIndex('by_studentId', (q) => q.eq('studentId', args.id))
			.take(1);

		if (evaluations.length > 0) {
			throw new Error('Cannot delete student with existing evaluations');
		}

		await ctx.db.delete(args.id);
		await requestBoardRefresh(ctx);
	}
});

export const removeWithCascade = mutation({
	args: {
		id: v.id('students')
	},
	handler: async (ctx, args) => {
		await requireAdminForSensitiveOperation(ctx);
		const student = await ctx.db.get(args.id);
		if (!student) throw new Error('Student not found');

		const evaluations = await ctx.db
			.query('evaluations')
			.withIndex('by_studentId', (q) => q.eq('studentId', args.id))
			.collect();

		for (const evaluation of evaluations) {
			await ctx.db.delete(evaluation._id);
		}

		await ctx.db.delete(args.id);
		await deleteStudentPointTotal(ctx, args.id);

		return {
			deletedStudent: student.englishName,
			deletedEvaluations: evaluations.length
		};
	}
});

export const changeStatus = mutation({
	args: {
		id: v.id('students'),
		status: v.union(v.literal('Enrolled'), v.literal('Not Enrolled'))
	},
	handler: async (ctx, args) => {
		await requireAdminForSensitiveOperation(ctx);
		await ctx.db.patch(args.id, { status: args.status });
		await requestBoardRefresh(ctx);
	}
});

export const importFromExcel = mutation({
	args: {
		students: v.array(
			v.object({
				englishName: v.string(),
				chineseName: v.string(),
				studentId: v.string(), // Must be 6- or 7-digit number
				grade: v.number(), // Grade (7-12) - will get or create class
				class: v.optional(v.string()), // Class number (e.g., "1", "2"), defaults to "1"
				status: v.union(v.literal('Enrolled'), v.literal('Not Enrolled')),
				note: v.optional(v.string()),
				house: v.optional(
					v.union(
						v.literal('Heracles'),
						v.literal('Wukong'),
						v.literal('Ixbalam'),
						v.literal('Setna')
					)
				)
			})
		)
	},
	handler: async (ctx, args) => {
		await requireAdminForSensitiveOperation(ctx);
		const results = [];

		for (const student of args.students) {
			try {
				validateStudentId(student.studentId);

				const className = student.class || 'default';
				const classId = await getOrCreateClass(ctx, student.grade, className);

				const existing = await ctx.db
					.query('students')
					.withIndex('by_studentId', (q) => q.eq('studentId', student.studentId))
					.first();

				if (existing) {
					await ctx.db.patch(existing._id, {
						englishName: student.englishName,
						chineseName: student.chineseName,
						classId,
						status: student.status,
						note: student.note ?? '',
						house: student.house
					});
					results.push({ studentId: student.studentId, success: true, action: 'updated' });
				} else {
					await ctx.db.insert('students', {
						englishName: student.englishName,
						chineseName: student.chineseName,
						studentId: student.studentId,
						classId,
						status: student.status,
						note: student.note ?? '',
						house: student.house
					});
					results.push({ studentId: student.studentId, success: true, action: 'created' });
				}
			} catch (e) {
				const error = e instanceof Error ? e.message : String(e);
				results.push({ studentId: student.studentId, success: false, error });
			}
		}

		if (results.some((r) => r.success)) await requestBoardRefresh(ctx);

		return results;
	}
});

export const seed = mutation({
	args: {},
	handler: async (ctx) => {
		await requireAdminForSensitiveOperation(ctx);
		const existing = await ctx.db.query('students').first();
		if (existing) return { message: 'Students already seeded', count: 0 };

		// First, seed default classes
		const grades = GRADES;
		const classCounts = ['1', '2', '3'];
		const classIdMap = new Map<string, Id<'classes'>>();

		for (const grade of grades) {
			for (const classNum of classCounts) {
				const existingClass = await ctx.db
					.query('classes')
					.withIndex('by_grade_class', (q) => q.eq('grade', grade).eq('class', classNum))
					.first();

				if (!existingClass) {
					const id = await ctx.db.insert('classes', {
						grade,
						class: classNum
					});
					classIdMap.set(`${grade}-${classNum}`, id);
				} else {
					classIdMap.set(`${grade}-${classNum}`, existingClass._id);
				}
			}
		}

		// Seed students with 7-digit IDs
		const students = [
			{
				englishName: 'Alice Smith',
				chineseName: '史艾莉',
				studentId: '7001001', // 7-digit: 7(grade)001(sequence)
				classId: classIdMap.get('9-1')!,
				status: 'Enrolled' as const,
				note: 'Top performer'
			},
			{
				englishName: 'Bob Jones',
				chineseName: '張博博',
				studentId: '8002002', // 8(grade)002(sequence)
				classId: classIdMap.get('10-2')!,
				status: 'Enrolled' as const,
				note: ''
			},
			{
				englishName: 'Charlie Brown',
				chineseName: '布查理',
				studentId: '9003003', // 9(grade)003(sequence)
				classId: classIdMap.get('11-3')!,
				status: 'Enrolled' as const,
				note: ''
			},
			{
				englishName: 'David Wilson',
				chineseName: '魏大維',
				studentId: '1001004', // 10(grade)004(sequence)
				classId: classIdMap.get('12-1')!,
				status: 'Not Enrolled' as const,
				note: ''
			},
			{
				englishName: 'Eve Davis',
				chineseName: '戴伊芙',
				studentId: '1102005', // 11(grade)005(sequence)
				classId: classIdMap.get('9-2')!,
				status: 'Not Enrolled' as const,
				note: ''
			}
		];

		for (const s of students) {
			await ctx.db.insert('students', s);
		}

		await requestBoardRefresh(ctx);

		return { message: 'Seeded students', count: students.length };
	}
});

export const getById = query({
	args: {
		id: v.id('students')
	},
	handler: async (ctx, args) => {
		await requireAdminForSensitiveOperation(ctx);

		const student = await ctx.db.get(args.id);
		if (!student) return null;

		const evaluations = await ctx.db
			.query('evaluations')
			.withIndex('by_studentId', (q) => q.eq('studentId', args.id))
			.take(200);

		return { ...student, evaluationCount: evaluations.length };
	}
});

// Get student by studentId code (used for student authentication)
export const getByStudentId = query({
	args: {
		studentId: v.string()
	},
	handler: async (ctx, args) => {
		await requireAdminForSensitiveOperation(ctx);

		const student = await ctx.db
			.query('students')
			.withIndex('by_studentId', (q) => q.eq('studentId', args.studentId))
			.first();

		return student;
	}
});

export const checkStudentIdExists = query({
	args: {
		studentId: v.string(),
		excludeId: v.optional(v.id('students'))
	},
	handler: async (ctx, args) => {
		await requireAdminForSensitiveOperation(ctx);

		try {
			validateStudentId(args.studentId);
		} catch {
			return { exists: false };
		}

		const match = await ctx.db
			.query('students')
			.withIndex('by_studentId', (q) => q.eq('studentId', args.studentId))
			.first();
		const exists = match !== null && (!args.excludeId || match._id !== args.excludeId);
		return { exists };
	}
});

export const checkStudentHasEvaluations = query({
	args: {
		id: v.id('students')
	},
	handler: async (ctx, args) => {
		await requireAdminForSensitiveOperation(ctx);

		const evaluations = await ctx.db
			.query('evaluations')
			.withIndex('by_studentId', (q) => q.eq('studentId', args.id))
			.take(200);

		return {
			hasEvaluations: evaluations.length > 0,
			count: evaluations.length
		};
	}
});

export const disableStudent = mutation({
	args: {
		id: v.id('students')
	},
	handler: async (ctx, args) => {
		await requireAdminForSensitiveOperation(ctx);
		await ctx.db.patch(args.id, { status: 'Not Enrolled' });
		await requestBoardRefresh(ctx);
	}
});

export const bulkImportWithDuplicateCheck = mutation({
	args: {
		students: v.array(
			v.object({
				englishName: v.string(),
				chineseName: v.string(),
				studentId: v.string(), // Must be 6- or 7-digit number
				grade: v.number(),
				class: v.optional(v.string()),
				status: v.optional(v.union(v.literal('Enrolled'), v.literal('Not Enrolled'))),
				note: v.optional(v.string()),
				house: v.optional(
					v.union(
						v.literal('Heracles'),
						v.literal('Wukong'),
						v.literal('Ixbalam'),
						v.literal('Setna')
					)
				)
			})
		),
		mode: v.union(v.literal('halt'), v.literal('skip'), v.literal('update'))
	},
	handler: async (ctx, args) => {
		await requireAdminForSensitiveOperation(ctx);
		const results = {
			created: [] as string[],
			updated: [] as string[],
			skipped: [] as string[],
			errors: [] as { studentId: string; reason: string }[]
		};

		const seenIds = new Set<string>();
		const batchDuplicates: { studentId: string; rowNumber: number }[] = [];

		args.students.forEach((student, index) => {
			try {
				validateStudentId(student.studentId);
			} catch (e) {
				const error = e instanceof Error ? e.message : 'Invalid student ID format';
				results.errors.push({ studentId: student.studentId, reason: error });
				return;
			}

			if (seenIds.has(student.studentId)) {
				batchDuplicates.push({ studentId: student.studentId, rowNumber: index + 2 });
			}
			seenIds.add(student.studentId);
		});

		const databaseDuplicates: { studentId: string; existingName: string; newName: string }[] = [];

		for (const student of args.students) {
			const existing = await ctx.db
				.query('students')
				.withIndex('by_studentId', (q) => q.eq('studentId', student.studentId))
				.first();

			if (existing) {
				databaseDuplicates.push({
					studentId: student.studentId,
					existingName: existing.englishName,
					newName: student.englishName
				});
			}
		}

		if (args.mode === 'halt' && (batchDuplicates.length > 0 || databaseDuplicates.length > 0)) {
			let errorMessage = '';
			if (batchDuplicates.length > 0) {
				errorMessage += `Duplicate student IDs in import: ${batchDuplicates.map((d) => d.studentId).join(', ')}. `;
			}
			if (databaseDuplicates.length > 0) {
				errorMessage += `Student IDs already exist in database: ${databaseDuplicates.map((d) => d.studentId).join(', ')}. `;
			}
			throw new Error(errorMessage.trim());
		}

		if (args.mode === 'skip') {
			const skipIds = new Set(batchDuplicates.map((d) => d.studentId));
			for (const d of databaseDuplicates) {
				skipIds.add(d.studentId);
			}
			results.skipped = Array.from(skipIds);
		}

		const processedStudentIds = new Set<string>();

		for (const student of args.students) {
			// Skip if already errored
			if (results.errors.some((e) => e.studentId === student.studentId)) {
				continue;
			}

			// Skip duplicates in skip mode
			if (args.mode === 'skip' && results.skipped.includes(student.studentId)) {
				continue;
			}

			// If no explicit class provided, default to class "1" for the grade
			const className = student.class || 'default';
			const classId = await getOrCreateClass(ctx, student.grade, className);

			// Default status to 'Enrolled' if not provided
			const status = student.status ?? 'Enrolled';

			// Skip duplicates in update mode (only update existing)
			if (args.mode === 'update') {
				const existing = await ctx.db
					.query('students')
					.withIndex('by_studentId', (q) => q.eq('studentId', student.studentId))
					.first();

				if (!existing) {
					processedStudentIds.add(student.studentId);
					await ctx.db.insert('students', {
						englishName: student.englishName,
						chineseName: student.chineseName,
						studentId: student.studentId,
						classId,
						status,
						note: student.note ?? '',
						house: student.house
					});
					results.created.push(student.studentId);
				} else {
					await ctx.db.patch(existing._id, {
						englishName: student.englishName,
						chineseName: student.chineseName,
						classId,
						status,
						note: student.note ?? '',
						house: student.house
					});
					results.updated.push(student.studentId);
				}
			} else {
				// For halt and skip modes
				const isBatchDuplicate = batchDuplicates.some((d) => d.studentId === student.studentId);
				const isDbDuplicate = databaseDuplicates.some((d) => d.studentId === student.studentId);

				if (isBatchDuplicate || isDbDuplicate) {
					results.skipped.push(student.studentId);
					continue;
				}

				processedStudentIds.add(student.studentId);
				await ctx.db.insert('students', {
					englishName: student.englishName,
					chineseName: student.chineseName,
					studentId: student.studentId,
					classId,
					status,
					note: student.note ?? '',
					house: student.house
				});
				results.created.push(student.studentId);
			}
		}

		if (results.created.length > 0 || results.updated.length > 0) await requestBoardRefresh(ctx);

		return results;
	}
});

// House management exports
export const listByHouse = query({
	args: {},
	handler: async (ctx) => {
		await requireAdminForSensitiveOperation(ctx);

		const students = await ctx.db.query('students').take(500);

		// Enrich with class info
		const classIds = [
			...new Set(
				students.map((s) => s.classId).filter((id): id is Id<'classes'> => id !== undefined)
			)
		];
		const classRecords = await Promise.all(classIds.map((id) => ctx.db.get(id)));
		const classMap = new Map(classRecords.filter(Boolean).map((c) => [c!._id, c!]));
		const gradeCounts = countClassesByGrade(await ctx.db.query('classes').collect());

		const studentsWithClass = students.map((s) => {
			const classInfo = s.classId ? classMap.get(s.classId) || null : null;
			let classDisplay = '';
			if (classInfo) {
				// Handle special class names like the classes page does
				classDisplay = getDisplayName(
					classInfo.grade,
					classInfo.class,
					gradeCounts.get(classInfo.grade) ?? 1
				);
			}
			return {
				_id: s._id,
				englishName: s.englishName,
				chineseName: s.chineseName,
				studentId: s.studentId,
				status: s.status,
				house: s.house,
				classDisplay
			};
		});

		const houses: Record<string, typeof studentsWithClass> = {
			Heracles: [],
			Wukong: [],
			Ixbalam: [],
			Setna: []
		};
		const orphaned: typeof studentsWithClass = [];

		for (const student of studentsWithClass) {
			if (student.house && houses[student.house]) {
				houses[student.house].push(student);
			} else {
				orphaned.push(student);
			}
		}

		for (const house of Object.keys(houses)) {
			houses[house].sort((a, b) => a.englishName.localeCompare(b.englishName));
		}
		orphaned.sort((a, b) => a.englishName.localeCompare(b.englishName));

		return { houses, orphaned };
	}
});

export const bulkAssignHouses = mutation({
	args: {
		assignments: v.array(
			v.object({
				englishName: v.string(),
				house: v.union(
					v.literal('Heracles'),
					v.literal('Wukong'),
					v.literal('Ixbalam'),
					v.literal('Setna')
				)
			})
		)
	},
	handler: async (ctx, args) => {
		await requireAdminForSensitiveOperation(ctx);

		const allStudents = await ctx.db.query('students').take(500);
		const studentsByName = new Map<string, (typeof allStudents)[number]>();
		for (const s of allStudents) {
			const key = s.englishName.trim().toLowerCase();
			if (studentsByName.has(key)) {
				console.warn(`Duplicate name: ${s.englishName}`);
			}
			studentsByName.set(key, s);
		}

		let assigned = 0;
		for (const { englishName, house } of args.assignments) {
			const student = studentsByName.get(englishName.trim().toLowerCase());
			if (!student) {
				console.warn(`Student not found: ${englishName}`);
				continue;
			}
			await ctx.db.patch(student._id, { house });
			assigned++;
		}

		if (assigned > 0) await requestBoardRefresh(ctx);

		return { assigned, total: args.assignments.length };
	}
});

export const assignHouse = mutation({
	args: {
		studentId: v.id('students'),
		house: v.optional(
			v.union(v.literal('Heracles'), v.literal('Wukong'), v.literal('Ixbalam'), v.literal('Setna'))
		)
	},
	handler: async (ctx, args) => {
		await requireAdminForSensitiveOperation(ctx);

		const student = await ctx.db.get(args.studentId);
		if (!student) throw new Error('Student not found');

		await ctx.db.patch(args.studentId, { house: args.house });
		await requestBoardRefresh(ctx);
	}
});

// Houses competition page - get statistics for all houses (internal shared logic).
// Exported so the snapshot cron (`board_snapshots.refreshAll`) and live admin
// query (`students.getHouseStats`) share one projection.
// cost: 4 indexed house reads on `students` + full `evaluations` scan +
// `house_events.take(200)` + `point_categories.take(100)`. Used only by admin
// queries and the cold-deploy snapshot fallback (ADR-0021).
export async function fetchHouseStats(ctx: QueryCtx): Promise<HousesStats> {
	// Use by_house index to fetch only housed students (4 indexed queries)
	const studentGroups = await Promise.all(
		HOUSES.map((house) =>
			ctx.db
				.query('students')
				.withIndex('by_house', (q) => q.eq('house', house))
				.collect()
		)
	);
	const [evaluations, houseEvents, categories] = await Promise.all([
		ctx.db.query('evaluations').collect(),
		ctx.db.query('house_events').take(200),
		ctx.db.query('point_categories').take(100)
	]);

	return projectHouseStats({
		housedStudents: studentGroups.flat(),
		totalsByStudentId: buildTotalsMapFromEvaluations(evaluations),
		categories,
		houseEvents
	});
}

export const getHouseStats = query({
	args: {},
	handler: async (ctx) => {
		await requireAdminForSensitiveOperation(ctx);
		return fetchHouseStats(ctx);
	}
});

// Auth gate shared by the public leaderboard queries (admin leaderboard pages
// use getClassStats/getHouseStats instead). Exported so board_snapshots'
// public reader applies the identical rules the old getPublic*Stats enforced.
// Accepts either an authenticated staff/enrolled-student session or a valid
// active TV display token (read-only).
export async function assertBoardViewer(ctx: QueryCtx, displayToken?: string) {
	if (displayToken !== undefined) {
		const display = await verifyActiveDisplayToken(ctx, displayToken);
		if (display) return;
		throw new Error('Unauthorized: Invalid or revoked display token');
	}

	const authUser = (await getAuthenticatedUser(ctx)) as
		| (Doc<'users'> & { email?: string })
		| ({ email?: string; role?: string; status?: string; authId?: string; id?: string } & Record<
				string,
				unknown
		  >)
		| null;
	if (!authUser) throw new Error('Unauthorized');

	const email = (authUser as { email?: string }).email?.toLowerCase();
	if (email && isStudentEmail(email)) {
		const student = await resolveStudentFromEmail(email, ctx);
		if (!student || student.status !== 'Enrolled') {
			throw new Error('Forbidden: Student not enrolled');
		}
	} else {
		// Staff path — require active staff (teacher/admin/super, status active)
		const candidate = authUser as Doc<'users'>;
		if (candidate.role && candidate.status) {
			if (!hasApplicationAccess(candidate)) {
				throw new Error('Forbidden: Active staff access required');
			}
		} else {
			const authId =
				(authUser as { authId?: string }).authId ||
				(authUser as { id?: string }).id ||
				(typeof (authUser as { _id?: string })._id === 'string'
					? (authUser as { _id?: string })._id
					: undefined);
			if (!authId) throw new Error('Unauthorized');
			const dbUser = await ctx.db
				.query('users')
				.withIndex('by_authId', (q) => q.eq('authId', authId))
				.first();
			if (!dbUser || !hasApplicationAccess(dbUser)) {
				throw new Error('Forbidden: Active staff access required');
			}
		}
	}
}

// Class leaderboard — aggregate evaluation points per class (Enrolled students only, all-time)
// Shared logic so public fallback + admin queries stay identical.
// cost: `classes.take(100)` + `point_categories.take(100)` + indexed `Enrolled`
// students read + full `evaluations` scan. Used only by admin queries and the
// cold-deploy snapshot fallback (ADR-0021).
export async function fetchClassStats(ctx: QueryCtx): Promise<ClassStats> {
	const [allClasses, categories, enrolledStudents, evaluations] = await Promise.all([
		ctx.db.query('classes').take(100),
		ctx.db.query('point_categories').take(100),
		ctx.db
			.query('students')
			.withIndex('by_status', (q) => q.eq('status', 'Enrolled'))
			.collect(),
		ctx.db.query('evaluations').collect()
	]);

	return projectClassStats({
		enrolledStudents,
		totalsByStudentId: buildTotalsMapFromEvaluations(evaluations),
		classes: allClasses,
		categories
	});
}

export const getClassStats = query({
	args: {},
	handler: async (ctx) => {
		await requireAdminForSensitiveOperation(ctx);
		return fetchClassStats(ctx);
	}
});
