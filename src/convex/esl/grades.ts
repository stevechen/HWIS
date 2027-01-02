import {
	eslStaffMutation,
	eslStaffQuery,
	type AuthenticatedMutationCtx,
	type AuthenticatedQueryCtx
} from '../functions';
import { v } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import { isEslAdmin } from '../shared/authorization';
import {
	formatAllowedValuesError,
	getGradeColumn,
	isAllowedScoreForColumn,
	schemeForClassType
} from '../shared/esl_classroom';
import { isValidEslDate } from '../shared/esl_dates';

type Ctx = AuthenticatedQueryCtx | AuthenticatedMutationCtx;
type GradeRow = Doc<'esl_grades'>['rows'][number];

export type BlockBehaviorSummary = {
	plus: number;
	minus: number;
	game: number;
	noBookCount: number;
	noHwCount: number;
	lateCount: number;
	excusedLateCount: number;
	absentCount: number;
	sessionCount: number;
};

export type HistoricalGradeStudent = {
	_id: Id<'esl_students'>;
	schoolStudentId: string;
	englishName?: string;
	chineseName: string;
	status: 'active' | 'disabled';
	transferredOut: true;
};

const MAX_EXAM_ANCHOR_LENGTH = 80;
const MAX_BLOCK_SESSIONS = 200;
const MAX_COHORT_STUDENTS = 500;

async function requireAssignedTeacherOrEslAdmin(
	ctx: Ctx,
	classId: Id<'esl_classes'>,
	options: { allowArchived?: boolean } = {}
) {
	const viewer = ctx.user;
	const classRecord = await ctx.db.get(classId);
	if (!classRecord) throw new Error('Class not found');
	if (classRecord.status !== 'active' && !options.allowArchived) {
		throw new Error('Archived classes are read-only.');
	}
	if (classRecord.teacherId !== viewer._id && !isEslAdmin(viewer)) {
		throw new Error(
			'Forbidden: only the assigned teacher or an ESL admin can access this gradebook.'
		);
	}
	return { viewer, classRecord };
}

function normalizeExamAnchor(value: string): string {
	const trimmed = value.trim();
	if (!trimmed || trimmed.length > MAX_EXAM_ANCHOR_LENGTH) {
		throw new Error(`examAnchor must be between 1 and ${MAX_EXAM_ANCHOR_LENGTH} characters.`);
	}
	return trimmed;
}

function roundScore(value: number): number {
	return Math.round(value * 100) / 100;
}

function assertValidScore(value: number): void {
	if (!Number.isFinite(value) || value < 0 || value > 100) {
		throw new Error('Grade score must be between 0 and 100.');
	}
}

function emptyBehaviorSummary(): BlockBehaviorSummary {
	return {
		plus: 0,
		minus: 0,
		game: 0,
		noBookCount: 0,
		noHwCount: 0,
		lateCount: 0,
		excusedLateCount: 0,
		absentCount: 0,
		sessionCount: 0
	};
}

function cloneRowsToMap(rows: readonly GradeRow[]): Map<Id<'esl_students'>, GradeRow> {
	const rowMap = new Map<Id<'esl_students'>, GradeRow>();
	for (const row of rows) {
		rowMap.set(row.studentId, {
			studentId: row.studentId,
			schoolStudentId: row.schoolStudentId,
			scores: { ...row.scores }
		});
	}
	return rowMap;
}

/**
 * Load a single exam-anchor gradebook doc plus raw classroom behavior sums for
 * `[blockStartDate, blockEndDate]` and any transferred-out students who still
 * have grades or session entries in that block.
 *
 * cost: 1 class get + 1 indexed grade first + 1 indexed session take (<=200)
 * + 1 indexed cohort take (<=500) + 1 get per historical student.
 */
export const getBlockGrades = eslStaffQuery({
	args: {
		classId: v.id('esl_classes'),
		semesterId: v.id('esl_semesters'),
		examAnchor: v.string(),
		blockStartDate: v.string(),
		blockEndDate: v.string()
	},
	handler: async (ctx, args) => {
		const { classRecord } = await requireAssignedTeacherOrEslAdmin(ctx, args.classId, {
			allowArchived: true
		});
		const examAnchor = normalizeExamAnchor(args.examAnchor);
		if (!isValidEslDate(args.blockStartDate)) {
			throw new Error('blockStartDate must be YYYY-MM-DD.');
		}
		if (!isValidEslDate(args.blockEndDate)) {
			throw new Error('blockEndDate must be YYYY-MM-DD.');
		}
		if (args.blockEndDate < args.blockStartDate) {
			throw new Error('blockEndDate must be on or after blockStartDate.');
		}

		const gradeDoc = await ctx.db
			.query('esl_grades')
			.withIndex('by_class_semester_anchor', (q) =>
				q.eq('classId', args.classId).eq('semesterId', args.semesterId).eq('examAnchor', examAnchor)
			)
			.first();

		const scheme = schemeForClassType(classRecord.type);

		const sessions = await ctx.db
			.query('esl_classroom_sessions')
			.withIndex('by_class_semester_date', (q) =>
				q
					.eq('classId', args.classId)
					.eq('semesterId', args.semesterId)
					.gte('date', args.blockStartDate)
					.lte('date', args.blockEndDate)
			)
			.take(MAX_BLOCK_SESSIONS);

		const blockBehaviorByStudent: Record<string, BlockBehaviorSummary> = {};
		for (const session of sessions) {
			for (const entry of session.entries) {
				const summary = (blockBehaviorByStudent[entry.studentId] ??= emptyBehaviorSummary());
				summary.plus += entry.plus ?? 0;
				summary.minus += entry.minus ?? 0;
				summary.game += entry.game ?? 0;
				summary.noBookCount += entry.noBook ? 1 : 0;
				summary.noHwCount += entry.noHw ? 1 : 0;
				summary.lateCount += entry.att === 'late' ? 1 : 0;
				summary.excusedLateCount += entry.att === 'excused_late' ? 1 : 0;
				summary.absentCount += entry.att === 'absent' ? 1 : 0;
				summary.sessionCount += 1;
			}
		}

		const cohortStudents = await ctx.db
			.query('esl_students')
			.withIndex('by_cohortId', (q) => q.eq('cohortId', classRecord.cohortId))
			.take(MAX_COHORT_STUDENTS);
		const currentCohortIds = new Set<Id<'esl_students'>>(cohortStudents.map((s) => s._id));

		const fallbackSchoolIdByStudentId = new Map<Id<'esl_students'>, string>();
		const recordHistorical = (studentId: Id<'esl_students'>, schoolStudentId: string) => {
			if (currentCohortIds.has(studentId)) return;
			const existing = fallbackSchoolIdByStudentId.get(studentId);
			if (existing === undefined || (!existing && schoolStudentId)) {
				fallbackSchoolIdByStudentId.set(studentId, schoolStudentId);
			}
		};

		for (const row of gradeDoc?.rows ?? []) {
			recordHistorical(row.studentId, row.schoolStudentId);
		}
		for (const session of sessions) {
			for (const entry of session.entries) {
				recordHistorical(entry.studentId, entry.schoolStudentId);
			}
		}

		const historicalStudents: HistoricalGradeStudent[] = [];
		for (const [studentId, fallbackSchoolStudentId] of fallbackSchoolIdByStudentId) {
			const doc = await ctx.db.get(studentId);
			if (doc) {
				historicalStudents.push({
					_id: studentId,
					schoolStudentId: doc.schoolStudentId,
					...(doc.englishName !== undefined ? { englishName: doc.englishName } : {}),
					chineseName: doc.chineseName,
					status: doc.status,
					transferredOut: true
				});
			} else {
				historicalStudents.push({
					_id: studentId,
					schoolStudentId: fallbackSchoolStudentId,
					chineseName: 'Former student',
					status: 'disabled',
					transferredOut: true
				});
			}
		}

		return {
			gradeDocId: gradeDoc?._id ?? null,
			scheme,
			examAnchor,
			rows: gradeDoc?.rows ?? [],
			blockBehaviorByStudent,
			historicalStudents,
			updatedAt: gradeDoc?.updatedAt ?? null
		};
	}
});

/**
 * Atomically validate and merge sparse grade cell updates (blank `null` vs `0`).
 * Allows editing/clearing existing rows for transferred-out students while
 * rejecting new writes for students outside the class cohort.
 */
export const patchGradeCells = eslStaffMutation({
	args: {
		classId: v.id('esl_classes'),
		semesterId: v.id('esl_semesters'),
		examAnchor: v.string(),
		patches: v.array(
			v.object({
				studentId: v.id('esl_students'),
				colKey: v.string(),
				value: v.union(v.number(), v.null())
			})
		),
		e2eTag: v.optional(v.string())
	},
	handler: async (ctx, args) => {
		const { viewer, classRecord } = await requireAssignedTeacherOrEslAdmin(ctx, args.classId);
		const examAnchor = normalizeExamAnchor(args.examAnchor);
		const scheme = schemeForClassType(classRecord.type);

		const existing = await ctx.db
			.query('esl_grades')
			.withIndex('by_class_semester_anchor', (q) =>
				q.eq('classId', args.classId).eq('semesterId', args.semesterId).eq('examAnchor', examAnchor)
			)
			.first();

		const cohortStudents = await ctx.db
			.query('esl_students')
			.withIndex('by_cohortId', (q) => q.eq('cohortId', classRecord.cohortId))
			.take(MAX_COHORT_STUDENTS);
		const cohortStudentMap = new Map(cohortStudents.map((s) => [s._id, s]));
		const rowMap = cloneRowsToMap(existing?.rows ?? []);

		for (const patch of args.patches) {
			const col = getGradeColumn(scheme, patch.colKey);
			if (!col) {
				throw new Error(`Invalid grade column "${patch.colKey}" for ${scheme} class.`);
			}
			if (patch.value !== null) {
				assertValidScore(patch.value);
				if (col.discreteOptions && !isAllowedScoreForColumn(col, patch.value)) {
					throw new Error(formatAllowedValuesError(col));
				}
			}
			if (!cohortStudentMap.has(patch.studentId) && !rowMap.has(patch.studentId)) {
				throw new Error('Student does not belong to this cohort.');
			}
		}

		for (const patch of args.patches) {
			let row = rowMap.get(patch.studentId);
			if (!row) {
				const cohortStudent = cohortStudentMap.get(patch.studentId);
				if (!cohortStudent) {
					throw new Error('Student does not belong to this cohort.');
				}
				row = {
					studentId: patch.studentId,
					schoolStudentId: cohortStudent.schoolStudentId,
					scores: {}
				};
				rowMap.set(patch.studentId, row);
			}
			if (patch.value === null) {
				delete row.scores[patch.colKey];
			} else {
				row.scores[patch.colKey] = roundScore(patch.value);
			}
		}

		const nextRows = [...rowMap.values()].filter((row) => Object.keys(row.scores).length > 0);
		const now = Date.now();
		let gradeDocId: Id<'esl_grades'>;

		if (existing) {
			await ctx.db.patch(existing._id, {
				scheme,
				rows: nextRows,
				updatedAt: now,
				updatedBy: viewer._id,
				...(args.e2eTag !== undefined ? { e2eTag: args.e2eTag } : {})
			});
			gradeDocId = existing._id;
		} else {
			gradeDocId = await ctx.db.insert('esl_grades', {
				classId: args.classId,
				semesterId: args.semesterId,
				examAnchor,
				scheme,
				rows: nextRows,
				updatedAt: now,
				updatedBy: viewer._id,
				...(args.e2eTag !== undefined ? { e2eTag: args.e2eTag } : {})
			});
		}

		return {
			gradeDocId,
			patchedCount: args.patches.length,
			updatedAt: now
		};
	}
});

/**
 * Bulk-apply suggested Attitude scores in `fill_blanks` or `overwrite_all` mode,
 * returning the previous Attitude snapshot for clean client-side undo.
 */
export const bulkSetAttitude = eslStaffMutation({
	args: {
		classId: v.id('esl_classes'),
		semesterId: v.id('esl_semesters'),
		examAnchor: v.string(),
		mode: v.union(v.literal('fill_blanks'), v.literal('overwrite_all')),
		scores: v.array(
			v.object({
				studentId: v.id('esl_students'),
				score: v.number()
			})
		),
		e2eTag: v.optional(v.string())
	},
	handler: async (ctx, args) => {
		const { viewer, classRecord } = await requireAssignedTeacherOrEslAdmin(ctx, args.classId);
		const examAnchor = normalizeExamAnchor(args.examAnchor);
		const scheme = schemeForClassType(classRecord.type);

		const existing = await ctx.db
			.query('esl_grades')
			.withIndex('by_class_semester_anchor', (q) =>
				q.eq('classId', args.classId).eq('semesterId', args.semesterId).eq('examAnchor', examAnchor)
			)
			.first();

		const cohortStudents = await ctx.db
			.query('esl_students')
			.withIndex('by_cohortId', (q) => q.eq('cohortId', classRecord.cohortId))
			.take(MAX_COHORT_STUDENTS);
		const cohortStudentMap = new Map(cohortStudents.map((s) => [s._id, s]));
		const rowMap = cloneRowsToMap(existing?.rows ?? []);

		for (const item of args.scores) {
			assertValidScore(item.score);
			if (!cohortStudentMap.has(item.studentId) && !rowMap.has(item.studentId)) {
				throw new Error('Student does not belong to this cohort.');
			}
		}

		const previousAttitude: Record<string, number | null> = {};
		let updatedCount = 0;
		let skippedCount = 0;

		for (const { studentId, score } of args.scores) {
			const existingScore = rowMap.get(studentId)?.scores.attitude;
			if (args.mode === 'fill_blanks' && existingScore !== undefined) {
				skippedCount += 1;
				continue;
			}
			if (!(studentId in previousAttitude)) {
				previousAttitude[studentId] = existingScore ?? null;
			}
			let row = rowMap.get(studentId);
			if (!row) {
				const cohortStudent = cohortStudentMap.get(studentId);
				if (!cohortStudent) {
					throw new Error('Student does not belong to this cohort.');
				}
				row = {
					studentId,
					schoolStudentId: cohortStudent.schoolStudentId,
					scores: {}
				};
				rowMap.set(studentId, row);
			}
			row.scores.attitude = roundScore(score);
			updatedCount += 1;
		}

		if (updatedCount > 0) {
			const now = Date.now();
			const nextRows = [...rowMap.values()].filter((row) => Object.keys(row.scores).length > 0);
			if (existing) {
				await ctx.db.patch(existing._id, {
					scheme,
					rows: nextRows,
					updatedAt: now,
					updatedBy: viewer._id,
					...(args.e2eTag !== undefined ? { e2eTag: args.e2eTag } : {})
				});
			} else {
				await ctx.db.insert('esl_grades', {
					classId: args.classId,
					semesterId: args.semesterId,
					examAnchor,
					scheme,
					rows: nextRows,
					updatedAt: now,
					updatedBy: viewer._id,
					...(args.e2eTag !== undefined ? { e2eTag: args.e2eTag } : {})
				});
			}
		}

		return {
			updatedCount,
			skippedCount,
			previousAttitude
		};
	}
});

/**
 * Atomically fill only blank cells for active cohort students in a column that
 * opts into bulk fill (currently Passport), returning `previousValues` for undo.
 */
export const bulkFillGradeColumn = eslStaffMutation({
	args: {
		classId: v.id('esl_classes'),
		semesterId: v.id('esl_semesters'),
		examAnchor: v.string(),
		colKey: v.string(),
		value: v.number(),
		e2eTag: v.optional(v.string())
	},
	handler: async (ctx, args) => {
		const { viewer, classRecord } = await requireAssignedTeacherOrEslAdmin(ctx, args.classId);
		const examAnchor = normalizeExamAnchor(args.examAnchor);
		const scheme = schemeForClassType(classRecord.type);
		const col = getGradeColumn(scheme, args.colKey);
		if (!col) {
			throw new Error(`Invalid grade column "${args.colKey}" for ${scheme} class.`);
		}
		if (col.bulkFillBlankValue === undefined) {
			throw new Error(`Column "${col.label}" does not support bulk fill.`);
		}
		assertValidScore(args.value);
		if (col.discreteOptions && !isAllowedScoreForColumn(col, args.value)) {
			throw new Error(formatAllowedValuesError(col));
		}
		if (args.value !== col.bulkFillBlankValue) {
			throw new Error(`Bulk fill for "${col.label}" only supports ${col.bulkFillBlankValue}.`);
		}

		const existing = await ctx.db
			.query('esl_grades')
			.withIndex('by_class_semester_anchor', (q) =>
				q.eq('classId', args.classId).eq('semesterId', args.semesterId).eq('examAnchor', examAnchor)
			)
			.first();

		const cohortStudents = await ctx.db
			.query('esl_students')
			.withIndex('by_cohortId', (q) => q.eq('cohortId', classRecord.cohortId))
			.take(MAX_COHORT_STUDENTS);
		const activeStudents = cohortStudents.filter((student) => student.status === 'active');
		const rowMap = cloneRowsToMap(existing?.rows ?? []);

		const previousValues: Record<string, null> = {};
		let updatedCount = 0;
		let skippedCount = 0;
		const roundedValue = roundScore(args.value);

		for (const student of activeStudents) {
			const existingScore = rowMap.get(student._id)?.scores[args.colKey];
			if (existingScore !== undefined) {
				skippedCount += 1;
				continue;
			}
			previousValues[student._id] = null;
			let row = rowMap.get(student._id);
			if (!row) {
				row = {
					studentId: student._id,
					schoolStudentId: student.schoolStudentId,
					scores: {}
				};
				rowMap.set(student._id, row);
			}
			row.scores[args.colKey] = roundedValue;
			updatedCount += 1;
		}

		if (updatedCount > 0) {
			const now = Date.now();
			const nextRows = [...rowMap.values()].filter((row) => Object.keys(row.scores).length > 0);
			if (existing) {
				await ctx.db.patch(existing._id, {
					scheme,
					rows: nextRows,
					updatedAt: now,
					updatedBy: viewer._id,
					...(args.e2eTag !== undefined ? { e2eTag: args.e2eTag } : {})
				});
			} else {
				await ctx.db.insert('esl_grades', {
					classId: args.classId,
					semesterId: args.semesterId,
					examAnchor,
					scheme,
					rows: nextRows,
					updatedAt: now,
					updatedBy: viewer._id,
					...(args.e2eTag !== undefined ? { e2eTag: args.e2eTag } : {})
				});
			}
		}

		return {
			updatedCount,
			skippedCount,
			previousValues
		};
	}
});
