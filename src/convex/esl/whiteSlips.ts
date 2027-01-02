import {
	eslStaffMutation,
	eslStaffQuery,
	type AuthenticatedMutationCtx,
	type AuthenticatedQueryCtx
} from '../functions';
import { v } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import { isEslAdmin } from '../shared/authorization';
import { resolveSemesterForDate, schemeForClassType } from '../shared/esl_classroom';
import { compareEslStudents, deriveHomeroom } from '../shared/esl_cohorts';
import { isValidEslDate } from '../shared/esl_dates';
import { deriveEffectiveSemesterEnd } from '../shared/esl_events';
import { buildTeacherDayRows, type ScheduleEventInput } from '../shared/esl_schedule_join';
import type { EslDay } from '../shared/esl_timetable';
import { extractScheduledClassSlots } from '../shared/esl_violations';
import {
	MAX_WHITE_SLIP_DATE_LENGTH,
	extractWhiteSlipReminderOptions,
	resolveWhiteSlipAssignment,
	validateWhiteSlipAssignment
} from '../shared/esl_white_slips';
import { displayStaffName } from '../shared/staff_name';

type Ctx = AuthenticatedQueryCtx | AuthenticatedMutationCtx;

const MAX_CREATE_ENTRIES = 200;
const MAX_COHORT_STUDENTS = 500;
const MAX_CLASS_SLIPS = 500;
const MAX_RECENT_PRINTED = 100;

const assignmentCodeValidator = v.union(
	v.literal('recording'),
	v.literal('passport'),
	v.literal('workbook'),
	v.literal('exam'),
	v.literal('speech'),
	v.literal('worksheet'),
	v.literal('custom')
);

const statusCodeValidator = v.union(v.literal('0'), v.literal('1'));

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
			'Forbidden: only the assigned teacher or an ESL admin can access communication slips for this class.'
		);
	}
	return { viewer, classRecord };
}

function validateAndTrimDateField(raw: string, label: string): string {
	const trimmed = raw.trim();
	if (trimmed.length > MAX_WHITE_SLIP_DATE_LENGTH) {
		throw new Error(`${label} must be at most ${MAX_WHITE_SLIP_DATE_LENGTH} characters.`);
	}
	return trimmed;
}

function buildGradeBlocksPayload(
	gradeDocs: readonly Doc<'esl_grades'>[],
	classType: Doc<'esl_classes'>['type']
) {
	const fallbackScheme = schemeForClassType(classType);
	return gradeDocs
		.map((doc) => {
			const scoresByStudent: Record<string, Record<string, number>> = {};
			for (const row of doc.rows) {
				scoresByStudent[row.studentId] = { ...row.scores };
			}
			return {
				examAnchor: doc.examAnchor,
				scheme: doc.scheme ?? fallbackScheme,
				scoresByStudent,
				updatedAt: doc.updatedAt
			};
		})
		.sort((a, b) => b.updatedAt - a.updatedAt || a.examAnchor.localeCompare(b.examAnchor));
}

export interface EnrichedWhiteSlip {
	slipId: Id<'esl_communication_slips'>;
	classId: Id<'esl_classes'>;
	className: string;
	classType: Doc<'esl_classes'>['type'];
	semesterId: Id<'esl_semesters'>;
	studentId: Id<'esl_students'>;
	chineseName: string;
	englishName?: string;
	schoolStudentId: string;
	homeroom: string | null;
	teacherName: string;
	assignmentCode: Doc<'esl_communication_slips'>['assignmentCode'];
	assignmentEn: string;
	assignmentZh: string;
	statusCode: Doc<'esl_communication_slips'>['statusCode'];
	assignedDate: string;
	dueDate: string;
	lateDate: string;
	printStatus: Doc<'esl_communication_slips'>['printStatus'];
	printedAt?: number;
	createdAt: number;
	updatedAt: number;
}

function enrichSlip(args: {
	doc: Doc<'esl_communication_slips'>;
	className: string;
	classType: Doc<'esl_classes'>['type'];
	cohortGrade: number;
	teacherName: string;
	student: Doc<'esl_students'> | undefined;
}): EnrichedWhiteSlip {
	const { doc, className, classType, cohortGrade, teacherName, student } = args;
	const homeroom = student?.chineseClass ? deriveHomeroom(cohortGrade, student.chineseClass) : null;
	return {
		slipId: doc._id,
		classId: doc.classId,
		className,
		classType,
		semesterId: doc.semesterId,
		studentId: doc.studentId,
		chineseName: student?.chineseName ?? doc.schoolStudentId,
		...(student?.englishName ? { englishName: student.englishName } : {}),
		schoolStudentId: doc.schoolStudentId,
		homeroom,
		teacherName,
		assignmentCode: doc.assignmentCode,
		assignmentEn: doc.assignmentEn,
		assignmentZh: doc.assignmentZh,
		statusCode: doc.statusCode,
		assignedDate: doc.assignedDate,
		dueDate: doc.dueDate,
		lateDate: doc.lateDate,
		printStatus: doc.printStatus,
		...(doc.printedAt !== undefined ? { printedAt: doc.printedAt } : {}),
		createdAt: doc.createdAt,
		updatedAt: doc.updatedAt
	};
}

export const getWhiteSlipsWorkspace = eslStaffQuery({
	args: {
		todayDate: v.string(),
		scope: v.optional(v.union(v.literal('mine'), v.literal('all')))
	},
	handler: async (ctx, args) => {
		const viewer = ctx.user;
		if (!isValidEslDate(args.todayDate)) {
			throw new Error('Date must be YYYY-MM-DD.');
		}
		const admin = isEslAdmin(viewer);
		const effectiveScope: 'mine' | 'all' = admin && args.scope === 'all' ? 'all' : 'mine';

		const rawClasses =
			effectiveScope === 'mine'
				? await ctx.db
						.query('esl_classes')
						.withIndex('by_teacherId', (q) => q.eq('teacherId', viewer._id))
						.take(200)
				: await ctx.db.query('esl_classes').take(500);

		const activeClasses = rawClasses.filter((cls) => cls.status === 'active');
		const uniqueCohortIds = [...new Set(activeClasses.map((cls) => cls.cohortId))];
		const uniqueTeacherIds = [
			...new Set(
				activeClasses
					.map((cls) => cls.teacherId)
					.filter((id): id is Id<'users'> => id !== undefined)
			)
		];

		const [cohortDocs, teacherDocs, studentLists] = await Promise.all([
			Promise.all(uniqueCohortIds.map((id) => ctx.db.get(id))),
			Promise.all(uniqueTeacherIds.map((id) => ctx.db.get(id))),
			Promise.all(
				uniqueCohortIds.map((cohortId) =>
					ctx.db
						.query('esl_students')
						.withIndex('by_cohortId', (q) => q.eq('cohortId', cohortId))
						.take(MAX_COHORT_STUDENTS)
				)
			)
		]);

		const cohortById = new Map<Id<'esl_cohorts'>, Doc<'esl_cohorts'>>();
		uniqueCohortIds.forEach((id, idx) => {
			const doc = cohortDocs[idx];
			if (doc && doc.status === 'active') cohortById.set(id, doc);
		});

		const teacherById = new Map<Id<'users'>, Doc<'users'>>();
		uniqueTeacherIds.forEach((id, idx) => {
			const doc = teacherDocs[idx];
			if (doc) teacherById.set(id, doc);
		});

		const studentsByCohort = new Map<Id<'esl_cohorts'>, Doc<'esl_students'>[]>();
		uniqueCohortIds.forEach((id, idx) => {
			studentsByCohort.set(id, studentLists[idx]);
		});

		const visibleClasses = activeClasses
			.filter((cls) => cohortById.has(cls.cohortId))
			.sort((a, b) => {
				const ca = cohortById.get(a.cohortId)!;
				const cb = cohortById.get(b.cohortId)!;
				return (
					cb.year.localeCompare(ca.year) || ca.grade - cb.grade || a.name.localeCompare(b.name)
				);
			});

		const uniqueYears = [
			...new Set(visibleClasses.map((cls) => cohortById.get(cls.cohortId)!.year))
		];
		const semesterLists = await Promise.all(
			uniqueYears.map((year) =>
				ctx.db
					.query('esl_semesters')
					.withIndex('by_year_term', (q) => q.eq('year', year))
					.take(20)
			)
		);
		const semesterByYear = new Map<string, Doc<'esl_semesters'> | null>();
		uniqueYears.forEach((year, idx) => {
			semesterByYear.set(year, resolveSemesterForDate(semesterLists[idx], args.todayDate));
		});

		const uniqueSemesterIds = [
			...new Set(
				[...semesterByYear.values()]
					.filter((s): s is Doc<'esl_semesters'> => s !== null)
					.map((s) => s._id)
			)
		];
		const semesterEventLists = await Promise.all(
			uniqueSemesterIds.map((semesterId) =>
				ctx.db
					.query('esl_events')
					.withIndex('by_semester', (q) => q.eq('semesterId', semesterId))
					.take(500)
			)
		);
		const eventsBySemesterId = new Map<Id<'esl_semesters'>, ScheduleEventInput[]>();
		uniqueSemesterIds.forEach((semesterId, idx) => {
			const events: ScheduleEventInput[] = semesterEventLists[idx].map((e) => ({
				type: e.type,
				title: e.title,
				target: e.target,
				date: e.date,
				...(e.endDate ? { endDate: e.endDate } : {}),
				...(e.note ? { note: e.note } : {}),
				...(e.classPeriods ? { classPeriods: e.classPeriods } : {}),
				...(e.reminderKind ? { reminderKind: e.reminderKind } : {}),
				...(e.isBanner === undefined ? {} : { isBanner: e.isBanner })
			}));
			eventsBySemesterId.set(semesterId, events);
		});

		const classDetails = await Promise.all(
			visibleClasses.map(async (cls) => {
				const cohort = cohortById.get(cls.cohortId)!;
				const semester = semesterByYear.get(cohort.year) ?? null;
				const [rawMeetings, gradeDocs, classSlips] = await Promise.all([
					ctx.db
						.query('esl_class_meetings')
						.withIndex('by_classId', (q) => q.eq('classId', cls._id))
						.take(50),
					semester
						? ctx.db
								.query('esl_grades')
								.withIndex('by_class_semester', (q) =>
									q.eq('classId', cls._id).eq('semesterId', semester._id)
								)
								.take(20)
						: Promise.resolve([]),
					semester
						? ctx.db
								.query('esl_communication_slips')
								.withIndex('by_class_semester', (q) =>
									q.eq('classId', cls._id).eq('semesterId', semester._id)
								)
								.take(MAX_CLASS_SLIPS)
						: Promise.resolve([])
				]);
				return { cls, cohort, semester, rawMeetings, gradeDocs, classSlips };
			})
		);

		const viewerName = displayStaffName(viewer.name);
		const queuedSlips: EnrichedWhiteSlip[] = [];
		const recentPrintedSlips: EnrichedWhiteSlip[] = [];

		const classes = classDetails.map(
			({ cls, cohort, semester, rawMeetings, gradeDocs, classSlips }) => {
				const assignedTeacher = cls.teacherId ? teacherById.get(cls.teacherId) : undefined;
				const teacherName = cls.teacherId ? displayStaffName(assignedTeacher?.name) : viewerName;
				const cohortStudents = studentsByCohort.get(cls.cohortId) ?? [];
				const studentById = new Map(cohortStudents.map((s) => [s._id, s]));

				if (semester) {
					for (const doc of classSlips) {
						const enriched = enrichSlip({
							doc,
							className: cls.name,
							classType: cls.type,
							cohortGrade: cohort.grade,
							teacherName,
							student: studentById.get(doc.studentId)
						});
						if (doc.printStatus === 'queued') {
							queuedSlips.push(enriched);
						} else {
							recentPrintedSlips.push(enriched);
						}
					}
				}

				const activeStudents = cohortStudents
					.filter((s) => s.status === 'active')
					.sort(compareEslStudents)
					.map((s) => ({
						_id: s._id,
						chineseName: s.chineseName,
						...(s.englishName ? { englishName: s.englishName } : {}),
						schoolStudentId: s.schoolStudentId,
						homeroom: s.chineseClass ? deriveHomeroom(cohort.grade, s.chineseClass) : null
					}));

				const meetings = rawMeetings
					.filter((m) => m.year === cohort.year)
					.map((m) => ({ day: m.day as EslDay, period: m.period }));

				const semesterEvents = semester ? (eventsBySemesterId.get(semester._id) ?? []) : [];
				const derivedEnd = semester
					? deriveEffectiveSemesterEnd(semester.term, semesterEvents)
					: null;
				const effectiveEnd =
					semester && derivedEnd && derivedEnd >= semester.startDate
						? derivedEnd
						: semester && args.todayDate >= semester.startDate
							? args.todayDate
							: (semester?.startDate ?? args.todayDate);

				const scheduledSlots =
					semester && meetings.length > 0
						? extractScheduledClassSlots(
								buildTeacherDayRows({
									meetings: meetings.map((m) => ({
										classId: cls._id,
										type: cls.type,
										cohortGrade: cohort.grade,
										day: m.day,
										period: m.period
									})),
									events: semesterEvents,
									semesterStart: semester.startDate,
									semesterEnd: effectiveEnd,
									term: semester.term,
									fromDate: semester.startDate,
									toDate: effectiveEnd
								})
							)
						: [];

				const reminderOptions = extractWhiteSlipReminderOptions(
					semesterEvents,
					cls.type,
					cohort.grade
				);

				return {
					_id: cls._id,
					name: cls.name,
					type: cls.type,
					grade: cohort.grade,
					year: cohort.year,
					teacherName,
					semesterId: semester?._id ?? null,
					meetings,
					scheduledSlots,
					reminderOptions,
					gradeBlocks: buildGradeBlocksPayload(gradeDocs, cls.type),
					students: activeStudents
				};
			}
		);

		queuedSlips.sort((a, b) => b.createdAt - a.createdAt || a.slipId.localeCompare(b.slipId));
		recentPrintedSlips.sort(
			(a, b) =>
				(b.printedAt ?? b.createdAt) - (a.printedAt ?? a.createdAt) ||
				a.slipId.localeCompare(b.slipId)
		);

		return {
			viewerId: viewer._id,
			viewerName,
			isEslAdmin: admin,
			scope: effectiveScope,
			classes,
			queuedSlips,
			recentPrintedSlips: recentPrintedSlips.slice(0, MAX_RECENT_PRINTED)
		};
	}
});

export const listClassWhiteSlips = eslStaffQuery({
	args: {
		classId: v.id('esl_classes'),
		semesterId: v.id('esl_semesters')
	},
	handler: async (ctx, args) => {
		const { viewer, classRecord } = await requireAssignedTeacherOrEslAdmin(ctx, args.classId, {
			allowArchived: true
		});
		const cohort = await ctx.db.get(classRecord.cohortId);
		if (!cohort) {
			return { slips: [], gradeBlocks: [] };
		}

		const [teacherDoc, cohortStudents, slips, gradeDocs] = await Promise.all([
			classRecord.teacherId ? ctx.db.get(classRecord.teacherId) : Promise.resolve(null),
			ctx.db
				.query('esl_students')
				.withIndex('by_cohortId', (q) => q.eq('cohortId', classRecord.cohortId))
				.take(MAX_COHORT_STUDENTS),
			ctx.db
				.query('esl_communication_slips')
				.withIndex('by_class_semester', (q) =>
					q.eq('classId', args.classId).eq('semesterId', args.semesterId)
				)
				.take(MAX_CLASS_SLIPS),
			ctx.db
				.query('esl_grades')
				.withIndex('by_class_semester', (q) =>
					q.eq('classId', args.classId).eq('semesterId', args.semesterId)
				)
				.take(20)
		]);

		const teacherName = classRecord.teacherId
			? displayStaffName(teacherDoc?.name)
			: displayStaffName(viewer.name);
		const studentById = new Map(cohortStudents.map((s) => [s._id, s]));

		const enriched = slips
			.map((doc) =>
				enrichSlip({
					doc,
					className: classRecord.name,
					classType: classRecord.type,
					cohortGrade: cohort.grade,
					teacherName,
					student: studentById.get(doc.studentId)
				})
			)
			.sort((a, b) => b.createdAt - a.createdAt || a.slipId.localeCompare(b.slipId));

		return {
			slips: enriched,
			gradeBlocks: buildGradeBlocksPayload(gradeDocs, classRecord.type)
		};
	}
});

export const createWhiteSlips = eslStaffMutation({
	args: {
		classId: v.id('esl_classes'),
		semesterId: v.id('esl_semesters'),
		assignmentCode: assignmentCodeValidator,
		assignmentEn: v.optional(v.string()),
		assignmentZh: v.optional(v.string()),
		assignedDate: v.string(),
		dueDate: v.string(),
		lateDate: v.string(),
		entries: v.array(
			v.object({
				studentId: v.id('esl_students'),
				statusCode: statusCodeValidator
			})
		),
		e2eTag: v.optional(v.string())
	},
	handler: async (ctx, args) => {
		const { viewer, classRecord } = await requireAssignedTeacherOrEslAdmin(ctx, args.classId);
		const semester = await ctx.db.get(args.semesterId);
		if (!semester) throw new Error('Semester not found.');

		if (args.entries.length === 0) {
			throw new Error('Select at least one student to create a white slip.');
		}
		if (args.entries.length > MAX_CREATE_ENTRIES) {
			throw new Error(`You can create at most ${MAX_CREATE_ENTRIES} white slips at once.`);
		}

		const assignmentError = validateWhiteSlipAssignment({
			assignmentCode: args.assignmentCode,
			assignmentEn: args.assignmentEn,
			assignmentZh: args.assignmentZh
		});
		if (assignmentError) throw new Error(assignmentError);
		const resolvedAssignment = resolveWhiteSlipAssignment(
			args.assignmentCode,
			args.assignmentEn,
			args.assignmentZh
		);

		const assignedDate = validateAndTrimDateField(args.assignedDate, 'Assigned date');
		const dueDate = validateAndTrimDateField(args.dueDate, 'Due date');
		const lateDate = validateAndTrimDateField(args.lateDate, 'Make up date');

		const uniqueEntries = new Map<
			Id<'esl_students'>,
			Doc<'esl_communication_slips'>['statusCode']
		>();
		for (const entry of args.entries) {
			uniqueEntries.set(entry.studentId, entry.statusCode);
		}

		const studentDocs = await Promise.all(
			[...uniqueEntries.keys()].map((studentId) => ctx.db.get(studentId))
		);
		const validStudents = new Map<Id<'esl_students'>, Doc<'esl_students'>>();
		[...uniqueEntries.keys()].forEach((studentId, idx) => {
			const doc = studentDocs[idx];
			if (!doc || doc.cohortId !== classRecord.cohortId || doc.status !== 'active') {
				throw new Error('Student does not belong to this active class cohort.');
			}
			validStudents.set(studentId, doc);
		});

		const now = Date.now();
		const slipIds: Id<'esl_communication_slips'>[] = [];
		for (const [studentId, statusCode] of uniqueEntries) {
			const student = validStudents.get(studentId)!;
			const slipId = await ctx.db.insert('esl_communication_slips', {
				classId: args.classId,
				semesterId: args.semesterId,
				studentId,
				schoolStudentId: student.schoolStudentId,
				assignmentCode: args.assignmentCode,
				assignmentEn: resolvedAssignment.en,
				assignmentZh: resolvedAssignment.zh,
				statusCode,
				assignedDate,
				dueDate,
				lateDate,
				printStatus: 'queued',
				createdAt: now,
				createdBy: viewer._id,
				updatedAt: now,
				updatedBy: viewer._id,
				...(args.e2eTag !== undefined ? { e2eTag: args.e2eTag } : {})
			});
			slipIds.push(slipId);
		}

		return { createdCount: slipIds.length, slipIds };
	}
});

export const updateWhiteSlip = eslStaffMutation({
	args: {
		slipId: v.id('esl_communication_slips'),
		assignmentCode: assignmentCodeValidator,
		assignmentEn: v.optional(v.string()),
		assignmentZh: v.optional(v.string()),
		statusCode: statusCodeValidator,
		assignedDate: v.string(),
		dueDate: v.string(),
		lateDate: v.string()
	},
	handler: async (ctx, args) => {
		const existing = await ctx.db.get(args.slipId);
		if (!existing) throw new Error('White slip not found.');
		const { viewer } = await requireAssignedTeacherOrEslAdmin(ctx, existing.classId);

		const assignmentError = validateWhiteSlipAssignment({
			assignmentCode: args.assignmentCode,
			assignmentEn: args.assignmentEn,
			assignmentZh: args.assignmentZh
		});
		if (assignmentError) throw new Error(assignmentError);
		const resolvedAssignment = resolveWhiteSlipAssignment(
			args.assignmentCode,
			args.assignmentEn,
			args.assignmentZh
		);

		const assignedDate = validateAndTrimDateField(args.assignedDate, 'Assigned date');
		const dueDate = validateAndTrimDateField(args.dueDate, 'Due date');
		const lateDate = validateAndTrimDateField(args.lateDate, 'Make up date');

		await ctx.db.patch(args.slipId, {
			assignmentCode: args.assignmentCode,
			assignmentEn: resolvedAssignment.en,
			assignmentZh: resolvedAssignment.zh,
			statusCode: args.statusCode,
			assignedDate,
			dueDate,
			lateDate,
			updatedAt: Date.now(),
			updatedBy: viewer._id
		});
		return { ok: true };
	}
});

export const deleteWhiteSlip = eslStaffMutation({
	args: {
		slipId: v.id('esl_communication_slips')
	},
	handler: async (ctx, args) => {
		const existing = await ctx.db.get(args.slipId);
		if (!existing) throw new Error('White slip not found.');
		await requireAssignedTeacherOrEslAdmin(ctx, existing.classId);
		await ctx.db.delete(args.slipId);
		return { ok: true };
	}
});

export const setWhiteSlipPrintStatus = eslStaffMutation({
	args: {
		slipIds: v.array(v.id('esl_communication_slips')),
		action: v.union(v.literal('mark_printed'), v.literal('queue'))
	},
	handler: async (ctx, args) => {
		const uniqueIds = [...new Set(args.slipIds)];
		if (uniqueIds.length === 0) return { updatedCount: 0 };

		const docs = await Promise.all(uniqueIds.map((id) => ctx.db.get(id)));
		const validDocs = docs.filter((doc): doc is Doc<'esl_communication_slips'> => doc !== null);
		const uniqueClassIds = [...new Set(validDocs.map((doc) => doc.classId))];

		const viewerIdsByClass = new Map<Id<'esl_classes'>, Id<'users'>>();
		for (const classId of uniqueClassIds) {
			const { viewer } = await requireAssignedTeacherOrEslAdmin(ctx, classId);
			viewerIdsByClass.set(classId, viewer._id);
		}

		const now = Date.now();
		for (const doc of validDocs) {
			const updatedBy = viewerIdsByClass.get(doc.classId)!;
			if (args.action === 'mark_printed') {
				await ctx.db.patch(doc._id, {
					printStatus: 'printed',
					printedAt: now,
					updatedAt: now,
					updatedBy
				});
			} else {
				await ctx.db.patch(doc._id, {
					printStatus: 'queued',
					printedAt: undefined,
					updatedAt: now,
					updatedBy
				});
			}
		}

		return { updatedCount: validDocs.length };
	}
});

export const bulkUpdateWhiteSlips = eslStaffMutation({
	args: {
		slipIds: v.array(v.id('esl_communication_slips')),
		assignmentCode: v.optional(assignmentCodeValidator),
		assignmentEn: v.optional(v.string()),
		assignmentZh: v.optional(v.string()),
		statusCode: v.optional(statusCodeValidator),
		assignedDate: v.optional(v.string()),
		dueDate: v.optional(v.string()),
		lateDate: v.optional(v.string())
	},
	handler: async (ctx, args) => {
		const uniqueIds = [...new Set(args.slipIds)];
		if (uniqueIds.length === 0) return { updatedCount: 0 };
		if (uniqueIds.length > MAX_CREATE_ENTRIES) {
			throw new Error(`You can update at most ${MAX_CREATE_ENTRIES} white slips at once.`);
		}

		const hasAssignmentUpdate = args.assignmentCode !== undefined;
		const hasStatusUpdate = args.statusCode !== undefined;
		const hasAssignedDateUpdate = args.assignedDate !== undefined;
		const hasDueDateUpdate = args.dueDate !== undefined;
		const hasLateDateUpdate = args.lateDate !== undefined;

		if (
			!hasAssignmentUpdate &&
			!hasStatusUpdate &&
			!hasAssignedDateUpdate &&
			!hasDueDateUpdate &&
			!hasLateDateUpdate
		) {
			return { updatedCount: 0 };
		}

		const docs = await Promise.all(uniqueIds.map((id) => ctx.db.get(id)));
		const validDocs = docs.filter((doc): doc is Doc<'esl_communication_slips'> => doc !== null);
		if (validDocs.length === 0) return { updatedCount: 0 };

		const uniqueClassIds = [...new Set(validDocs.map((doc) => doc.classId))];
		const viewerIdsByClass = new Map<Id<'esl_classes'>, Id<'users'>>();
		for (const classId of uniqueClassIds) {
			const { viewer } = await requireAssignedTeacherOrEslAdmin(ctx, classId);
			viewerIdsByClass.set(classId, viewer._id);
		}

		const patchFields: Partial<Doc<'esl_communication_slips'>> = {};
		if (args.assignmentCode !== undefined) {
			const assignmentError = validateWhiteSlipAssignment({
				assignmentCode: args.assignmentCode,
				assignmentEn: args.assignmentEn,
				assignmentZh: args.assignmentZh
			});
			if (assignmentError) throw new Error(assignmentError);
			const resolved = resolveWhiteSlipAssignment(
				args.assignmentCode,
				args.assignmentEn,
				args.assignmentZh
			);
			patchFields.assignmentCode = args.assignmentCode;
			patchFields.assignmentEn = resolved.en;
			patchFields.assignmentZh = resolved.zh;
		}
		if (args.statusCode !== undefined) {
			patchFields.statusCode = args.statusCode;
		}
		if (args.assignedDate !== undefined) {
			patchFields.assignedDate = validateAndTrimDateField(args.assignedDate, 'Assigned date');
		}
		if (args.dueDate !== undefined) {
			patchFields.dueDate = validateAndTrimDateField(args.dueDate, 'Due date');
		}
		if (args.lateDate !== undefined) {
			patchFields.lateDate = validateAndTrimDateField(args.lateDate, 'Make up date');
		}

		const now = Date.now();
		for (const doc of validDocs) {
			await ctx.db.patch(doc._id, {
				...patchFields,
				updatedAt: now,
				updatedBy: viewerIdsByClass.get(doc.classId)!
			});
		}

		return { updatedCount: validDocs.length };
	}
});

export const bulkDeleteWhiteSlips = eslStaffMutation({
	args: {
		slipIds: v.array(v.id('esl_communication_slips'))
	},
	handler: async (ctx, args) => {
		const uniqueIds = [...new Set(args.slipIds)];
		if (uniqueIds.length === 0) return { deletedCount: 0 };
		if (uniqueIds.length > MAX_CREATE_ENTRIES) {
			throw new Error(`You can delete at most ${MAX_CREATE_ENTRIES} white slips at once.`);
		}

		const docs = await Promise.all(uniqueIds.map((id) => ctx.db.get(id)));
		const validDocs = docs.filter((doc): doc is Doc<'esl_communication_slips'> => doc !== null);
		if (validDocs.length === 0) return { deletedCount: 0 };

		const uniqueClassIds = [...new Set(validDocs.map((doc) => doc.classId))];
		for (const classId of uniqueClassIds) {
			await requireAssignedTeacherOrEslAdmin(ctx, classId);
		}

		for (const doc of validDocs) {
			await ctx.db.delete(doc._id);
		}

		return { deletedCount: validDocs.length };
	}
});
