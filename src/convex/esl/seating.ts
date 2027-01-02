import { type MutationCtx } from '../_generated/server';
import {
	eslStaffMutation,
	eslStaffQuery,
	type AuthenticatedMutationCtx,
	type AuthenticatedQueryCtx
} from '../functions';
import { v } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import { isEslAdmin } from '../shared/authorization';
import { cohortLabel, compareEslStudents } from '../shared/esl_cohorts';
import { deriveEffectiveSemesterEnd } from '../shared/esl_events';
import {
	DEFAULT_GRID_LAYOUT,
	DEFAULT_SEATING_COLS,
	DEFAULT_SEATING_ROWS,
	MAX_CHART_NAME_LENGTH,
	MAX_NAME_SUFFIX_LENGTH,
	formatWeeklyMeetingsSummary,
	type SeatingLayout
} from '../shared/esl_seating';
import { displayStaffName } from '../shared/staff_name';
import type { EslDay } from '../shared/esl_timetable';
import { resolveSemesterForDate } from '../shared/esl_classroom';

const seatingLayoutValidator = v.union(
	v.object({
		kind: v.literal('grid'),
		cols: v.number(),
		rows: v.number(),
		blackboardSide: v.literal('front')
	}),
	v.object({
		kind: v.literal('freeform'),
		width: v.number(),
		height: v.number(),
		blackboardSide: v.literal('front')
	})
);

const seatPlacementValidator = v.object({
	seatId: v.string(),
	studentId: v.id('esl_students'),
	x: v.number(),
	y: v.number()
});

const avoidGroupValidator = v.object({
	id: v.string(),
	studentIds: v.array(v.id('esl_students'))
});

const nameSuffixValidator = v.object({
	studentId: v.id('esl_students'),
	suffix: v.string()
});

type SeatingCtx = AuthenticatedQueryCtx | AuthenticatedMutationCtx;

function canEditSeating(viewer: Doc<'users'>, classRecord: Doc<'esl_classes'>): boolean {
	if (classRecord.status === 'archived') return false;
	if (isEslAdmin(viewer)) return true;
	return classRecord.teacherId === viewer._id;
}

async function requireEditableClass(ctx: SeatingCtx, classId: Id<'esl_classes'>) {
	const viewer = ctx.user;
	const classRecord = await ctx.db.get(classId);
	if (!classRecord) throw new Error('Class not found');
	if (classRecord.status === 'archived') {
		throw new Error('Archived classes are read-only.');
	}
	if (!canEditSeating(viewer, classRecord)) {
		throw new Error(
			'Forbidden: only the assigned teacher or an ESL admin can edit this seating chart.'
		);
	}
	return { viewer, classRecord };
}

function validateChartName(rawName: string): string {
	const name = rawName.trim();
	if (name.length === 0) {
		throw new Error('Seating plan name cannot be empty.');
	}
	if (name.length > MAX_CHART_NAME_LENGTH) {
		throw new Error(`Seating plan name must be at most ${MAX_CHART_NAME_LENGTH} characters.`);
	}
	return name;
}

function validateLayout(layout: SeatingLayout): SeatingLayout {
	if (layout.kind === 'grid') {
		if (
			!Number.isInteger(layout.cols) ||
			!Number.isInteger(layout.rows) ||
			layout.cols < 1 ||
			layout.rows < 1 ||
			layout.cols > 12 ||
			layout.rows > 12
		) {
			throw new Error('Invalid grid seating layout dimensions.');
		}
		return layout;
	}
	if (
		!Number.isFinite(layout.width) ||
		!Number.isFinite(layout.height) ||
		layout.width <= 0 ||
		layout.height <= 0
	) {
		throw new Error('Invalid freeform seating layout dimensions.');
	}
	return layout;
}

async function validateSeatsForClass(
	ctx: MutationCtx,
	classRecord: Doc<'esl_classes'>,
	layout: SeatingLayout,
	seats: { seatId: string; studentId: Id<'esl_students'>; x: number; y: number }[]
) {
	const cohortStudents = await ctx.db
		.query('esl_students')
		.withIndex('by_cohortId', (q) => q.eq('cohortId', classRecord.cohortId))
		.take(500);
	const validStudentIds = new Set(cohortStudents.map((s) => s._id));

	const seenStudents = new Set<Id<'esl_students'>>();
	const seenGridCoords = new Set<string>();

	for (const seat of seats) {
		if (!validStudentIds.has(seat.studentId)) {
			throw new Error('One or more seated students do not belong to this class.');
		}
		if (seenStudents.has(seat.studentId)) {
			throw new Error('A student cannot occupy more than one seat.');
		}
		seenStudents.add(seat.studentId);

		if (layout.kind === 'grid') {
			if (
				!Number.isInteger(seat.x) ||
				!Number.isInteger(seat.y) ||
				seat.x < 0 ||
				seat.x >= layout.cols ||
				seat.y < 0 ||
				seat.y >= layout.rows
			) {
				throw new Error('Seat coordinates fall outside the classroom grid.');
			}
			const coordKey = `${seat.x},${seat.y}`;
			if (seenGridCoords.has(coordKey)) {
				throw new Error('Two students cannot occupy the same seat.');
			}
			seenGridCoords.add(coordKey);
		} else {
			if (!Number.isFinite(seat.x) || !Number.isFinite(seat.y)) {
				throw new Error('Seat coordinates must be finite numbers.');
			}
		}
	}

	return seats;
}

async function clearActiveFlagForClass(
	ctx: MutationCtx,
	classId: Id<'esl_classes'>,
	exceptChartId?: Id<'esl_seating_charts'>
) {
	const activeCharts = await ctx.db
		.query('esl_seating_charts')
		.withIndex('by_classId_isActive', (q) => q.eq('classId', classId).eq('isActive', true))
		.take(50);
	for (const chart of activeCharts) {
		if (exceptChartId && chart._id === exceptChartId) continue;
		await ctx.db.patch(chart._id, { isActive: false });
	}
}

/**
 * Classroom hub listing: defaults to the signed-in teacher's assigned classes
 * (`scope: 'mine'`), or lists all ESL classes (`scope: 'all'`) for ESL admins
 * and covering teachers.
 *
 * cost: bounded indexed take on `esl_classes` (`by_teacherId` for `mine`, or
 * bounded take for `all`) + batched cohort/teacher/chart/meeting/student reads.
 */
export const listClassroomClasses = eslStaffQuery({
	args: {
		scope: v.union(v.literal('mine'), v.literal('all')),
		includeArchived: v.optional(v.boolean())
	},
	handler: async (ctx, args) => {
		const viewer = ctx.user;
		const includeArchived = args.includeArchived ?? false;

		const rawClasses =
			args.scope === 'mine'
				? await ctx.db
						.query('esl_classes')
						.withIndex('by_teacherId', (q) => q.eq('teacherId', viewer._id))
						.take(200)
				: await ctx.db.query('esl_classes').take(500);

		const filteredClasses = includeArchived
			? rawClasses
			: rawClasses.filter((cls) => cls.status === 'active');

		const uniqueCohortIds = [...new Set(filteredClasses.map((cls) => cls.cohortId))];
		const uniqueTeacherIds = [
			...new Set(
				filteredClasses
					.map((cls) => cls.teacherId)
					.filter((id): id is Id<'users'> => id !== undefined)
			)
		];

		const [cohortDocs, teacherDocs, cohortStudentLists, classDetails] = await Promise.all([
			Promise.all(uniqueCohortIds.map((id) => ctx.db.get(id))),
			Promise.all(uniqueTeacherIds.map((id) => ctx.db.get(id))),
			Promise.all(
				uniqueCohortIds.map((cohortId) =>
					ctx.db
						.query('esl_students')
						.withIndex('by_cohortId', (q) => q.eq('cohortId', cohortId))
						.take(100)
				)
			),
			Promise.all(
				filteredClasses.map(async (cls) => {
					const [activeChart, charts, meetings] = await Promise.all([
						ctx.db
							.query('esl_seating_charts')
							.withIndex('by_classId_isActive', (q) =>
								q.eq('classId', cls._id).eq('isActive', true)
							)
							.first(),
						ctx.db
							.query('esl_seating_charts')
							.withIndex('by_classId', (q) => q.eq('classId', cls._id))
							.take(50),
						ctx.db
							.query('esl_class_meetings')
							.withIndex('by_classId', (q) => q.eq('classId', cls._id))
							.take(20)
					]);
					return { activeChart, chartCount: charts.length, meetings };
				})
			)
		]);

		const cohortById = new Map<Id<'esl_cohorts'>, Doc<'esl_cohorts'>>();
		uniqueCohortIds.forEach((id, i) => {
			const doc = cohortDocs[i];
			if (doc) cohortById.set(id, doc);
		});

		const teacherById = new Map<Id<'users'>, Doc<'users'>>();
		uniqueTeacherIds.forEach((id, i) => {
			const doc = teacherDocs[i];
			if (doc) teacherById.set(id, doc);
		});

		const activeStudentCountByCohort = new Map<Id<'esl_cohorts'>, number>();
		uniqueCohortIds.forEach((id, i) => {
			const activeCount = cohortStudentLists[i].filter((s) => s.status === 'active').length;
			activeStudentCountByCohort.set(id, activeCount);
		});

		const items = filteredClasses
			.map((cls, index) => {
				const cohort = cohortById.get(cls.cohortId) ?? null;
				if (!includeArchived && cohort && cohort.status !== 'active') return null;
				const teacher = cls.teacherId ? (teacherById.get(cls.teacherId) ?? null) : null;
				const detail = classDetails[index];
				const yearMeetings = cohort
					? detail.meetings.filter((m) => m.year === cohort.year)
					: detail.meetings;

				return {
					_id: cls._id,
					name: cls.name,
					type: cls.type,
					room: cls.room ?? null,
					status: cls.status,
					teacherId: cls.teacherId ?? null,
					teacherName: cls.teacherId ? displayStaffName(teacher?.name) : null,
					cohortId: cls.cohortId,
					cohortLabel: cohort ? cohortLabel(cohort) : null,
					cohortGrade: cohort?.grade ?? null,
					cohortYear: cohort?.year ?? null,
					activeStudentCount: activeStudentCountByCohort.get(cls.cohortId) ?? 0,
					activeChartName: detail.activeChart?.name ?? null,
					chartCount: detail.chartCount,
					meetingsSummary: formatWeeklyMeetingsSummary(
						yearMeetings.map((m) => ({ day: m.day as EslDay, period: m.period }))
					),
					canEdit: canEditSeating(viewer, cls)
				};
			})
			.filter((item): item is NonNullable<typeof item> => item !== null)
			.sort((a, b) => {
				if (a.status !== b.status) return a.status === 'active' ? -1 : 1;
				const yearDiff = (b.cohortYear ?? '').localeCompare(a.cohortYear ?? '');
				if (yearDiff !== 0) return yearDiff;
				const gradeDiff = (a.cohortGrade ?? 0) - (b.cohortGrade ?? 0);
				if (gradeDiff !== 0) return gradeDiff;
				return a.name.localeCompare(b.name);
			});

		return {
			viewerId: viewer._id,
			isEslAdmin: isEslAdmin(viewer),
			classes: items
		};
	}
});

/**
 * Full classroom workspace for one ESL class: roster, saved seating plans,
 * separation rules, print name suffixes, weekly meetings, and semester events
 * (for A4 paper block schedules).
 *
 * cost: 3 point reads + 6 bounded indexed takes.
 */
export const getWorkspace = eslStaffQuery({
	args: {
		classId: v.id('esl_classes'),
		semesterId: v.optional(v.id('esl_semesters')),
		today: v.optional(v.string())
	},
	handler: async (ctx, args) => {
		const viewer = ctx.user;

		const classRecord = await ctx.db.get(args.classId);
		if (!classRecord) return null;

		const cohort = await ctx.db.get(classRecord.cohortId);
		if (!cohort) return null;

		const [teacher, students, charts, rulesDoc, rawMeetings, semesters] = await Promise.all([
			classRecord.teacherId ? ctx.db.get(classRecord.teacherId) : Promise.resolve(null),
			ctx.db
				.query('esl_students')
				.withIndex('by_cohortId', (q) => q.eq('cohortId', classRecord.cohortId))
				.take(500),
			ctx.db
				.query('esl_seating_charts')
				.withIndex('by_classId', (q) => q.eq('classId', classRecord._id))
				.take(200),
			ctx.db
				.query('esl_seating_rules')
				.withIndex('by_classId', (q) => q.eq('classId', classRecord._id))
				.first(),
			ctx.db
				.query('esl_class_meetings')
				.withIndex('by_classId', (q) => q.eq('classId', classRecord._id))
				.take(50),
			ctx.db
				.query('esl_semesters')
				.withIndex('by_year_term', (q) => q.eq('year', cohort.year))
				.take(10)
		]);

		const sortedSemesters = [...semesters].sort((a, b) => a.startDate.localeCompare(b.startDate));
		const chosenSemester =
			(args.semesterId ? sortedSemesters.find((s) => s._id === args.semesterId) : undefined) ??
			(args.today && /^\d{4}-\d{2}-\d{2}$/.test(args.today)
				? resolveSemesterForDate(sortedSemesters, args.today)
				: sortedSemesters[0]) ??
			sortedSemesters[0] ??
			null;

		const rawEvents = chosenSemester
			? await ctx.db
					.query('esl_events')
					.withIndex('by_semester', (q) => q.eq('semesterId', chosenSemester._id))
					.take(500)
			: [];

		const semesterEvents = rawEvents.map((event) => ({
			type: event.type,
			title: event.title,
			target: event.target,
			date: event.date,
			...(event.endDate === undefined ? {} : { endDate: event.endDate }),
			...(event.note === undefined ? {} : { note: event.note }),
			...(event.classPeriods === undefined ? {} : { classPeriods: event.classPeriods }),
			...(event.reminderKind === undefined ? {} : { reminderKind: event.reminderKind }),
			...(event.isBanner === undefined ? {} : { isBanner: event.isBanner })
		}));

		const derivedEnd = chosenSemester
			? deriveEffectiveSemesterEnd(chosenSemester.term, semesterEvents)
			: null;

		const meetings = rawMeetings
			.filter((m) => m.year === cohort.year)
			.map((m) => ({ day: m.day as EslDay, period: m.period }));

		const sortedCharts = [...charts].sort((a, b) => {
			if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
			return b.updatedAt - a.updatedAt;
		});

		return {
			class: {
				_id: classRecord._id,
				name: classRecord.name,
				type: classRecord.type,
				room: classRecord.room ?? null,
				status: classRecord.status,
				teacherId: classRecord.teacherId ?? null,
				teacherName: classRecord.teacherId ? displayStaffName(teacher?.name) : null
			},
			cohort: {
				_id: cohort._id,
				year: cohort.year,
				grade: cohort.grade,
				level: cohort.level ?? null,
				label: cohortLabel(cohort),
				status: cohort.status
			},
			canEdit: canEditSeating(viewer, classRecord),
			students: [...students].sort(compareEslStudents),
			charts: sortedCharts,
			rules: {
				avoidGroups: rulesDoc?.avoidGroups ?? [],
				nameSuffixes: rulesDoc?.nameSuffixes ?? [],
				noisyStudentIds: rulesDoc?.noisyStudentIds ?? []
			},
			meetings,
			semesters: sortedSemesters.map((s) => ({
				_id: s._id,
				year: s.year,
				term: s.term,
				startDate: s.startDate
			})),
			selectedSemester: chosenSemester
				? {
						_id: chosenSemester._id,
						year: chosenSemester.year,
						term: chosenSemester.term,
						startDate: chosenSemester.startDate,
						derivedEnd
					}
				: null,
			semesterEvents
		};
	}
});

/** Create a new named seating plan for a class. First plan automatically becomes active. */
export const createChart = eslStaffMutation({
	args: {
		classId: v.id('esl_classes'),
		name: v.string(),
		layout: v.optional(seatingLayoutValidator),
		seats: v.array(seatPlacementValidator),
		setActive: v.optional(v.boolean()),
		e2eTag: v.optional(v.string())
	},
	handler: async (ctx, args) => {
		const { viewer, classRecord } = await requireEditableClass(ctx, args.classId);
		const name = validateChartName(args.name);
		const layout = validateLayout(
			args.layout ?? {
				...DEFAULT_GRID_LAYOUT,
				cols: DEFAULT_SEATING_COLS,
				rows: DEFAULT_SEATING_ROWS
			}
		);
		const seats = await validateSeatsForClass(ctx, classRecord, layout, args.seats);

		const existingAny = await ctx.db
			.query('esl_seating_charts')
			.withIndex('by_classId', (q) => q.eq('classId', classRecord._id))
			.first();
		const shouldActivate = args.setActive ?? existingAny === null;

		if (shouldActivate) {
			await clearActiveFlagForClass(ctx, classRecord._id);
		}

		const now = Date.now();
		return await ctx.db.insert('esl_seating_charts', {
			classId: classRecord._id,
			name,
			isActive: shouldActivate,
			layout,
			seats,
			createdBy: viewer._id,
			updatedBy: viewer._id,
			createdAt: now,
			updatedAt: now,
			...(args.e2eTag === undefined ? {} : { e2eTag: args.e2eTag })
		});
	}
});

/** Update an existing seating plan's name, layout, or seat placements. */
export const updateChart = eslStaffMutation({
	args: {
		chartId: v.id('esl_seating_charts'),
		name: v.optional(v.string()),
		layout: v.optional(seatingLayoutValidator),
		seats: v.optional(v.array(seatPlacementValidator))
	},
	handler: async (ctx, args) => {
		const chart = await ctx.db.get(args.chartId);
		if (!chart) throw new Error('Seating plan not found');
		const { viewer, classRecord } = await requireEditableClass(ctx, chart.classId);

		const nextName = args.name !== undefined ? validateChartName(args.name) : chart.name;
		const nextLayout = args.layout !== undefined ? validateLayout(args.layout) : chart.layout;
		const nextSeats =
			args.seats !== undefined
				? await validateSeatsForClass(ctx, classRecord, nextLayout, args.seats)
				: chart.seats;

		await ctx.db.patch(chart._id, {
			name: nextName,
			layout: nextLayout,
			seats: nextSeats,
			updatedBy: viewer._id,
			updatedAt: Date.now()
		});
		return chart._id;
	}
});

/** Mark one saved seating plan as the class's Active chart. */
export const setActiveChart = eslStaffMutation({
	args: {
		chartId: v.id('esl_seating_charts')
	},
	handler: async (ctx, args) => {
		const chart = await ctx.db.get(args.chartId);
		if (!chart) throw new Error('Seating plan not found');
		const { viewer } = await requireEditableClass(ctx, chart.classId);

		await clearActiveFlagForClass(ctx, chart.classId, chart._id);
		await ctx.db.patch(chart._id, {
			isActive: true,
			updatedBy: viewer._id,
			updatedAt: Date.now()
		});
		return chart._id;
	}
});

/** Duplicate an existing saved seating plan under a new name (inactive by default). */
export const duplicateChart = eslStaffMutation({
	args: {
		chartId: v.id('esl_seating_charts'),
		name: v.optional(v.string()),
		e2eTag: v.optional(v.string())
	},
	handler: async (ctx, args) => {
		const chart = await ctx.db.get(args.chartId);
		if (!chart) throw new Error('Seating plan not found');
		const { viewer } = await requireEditableClass(ctx, chart.classId);

		const defaultCopyName = `${chart.name} (Copy)`.slice(0, MAX_CHART_NAME_LENGTH);
		const nextName = validateChartName(args.name ?? defaultCopyName);
		const now = Date.now();

		return await ctx.db.insert('esl_seating_charts', {
			classId: chart.classId,
			name: nextName,
			isActive: false,
			layout: chart.layout,
			seats: chart.seats,
			createdBy: viewer._id,
			updatedBy: viewer._id,
			createdAt: now,
			updatedAt: now,
			...(args.e2eTag === undefined
				? chart.e2eTag === undefined
					? {}
					: { e2eTag: chart.e2eTag }
				: { e2eTag: args.e2eTag })
		});
	}
});

/** Delete a saved seating plan; promotes the most recently updated sibling if it was active. */
export const deleteChart = eslStaffMutation({
	args: {
		chartId: v.id('esl_seating_charts')
	},
	handler: async (ctx, args) => {
		const chart = await ctx.db.get(args.chartId);
		if (!chart) throw new Error('Seating plan not found');
		await requireEditableClass(ctx, chart.classId);

		await ctx.db.delete(chart._id);

		if (chart.isActive) {
			const remaining = await ctx.db
				.query('esl_seating_charts')
				.withIndex('by_classId', (q) => q.eq('classId', chart.classId))
				.take(200);
			if (remaining.length > 0) {
				remaining.sort((a, b) => b.updatedAt - a.updatedAt);
				await ctx.db.patch(remaining[0]._id, { isActive: true });
			}
		}

		return null;
	}
});

/** Save a class's per-class separation ("keep apart") conflict groups. */
export const saveAvoidGroups = eslStaffMutation({
	args: {
		classId: v.id('esl_classes'),
		avoidGroups: v.array(avoidGroupValidator),
		e2eTag: v.optional(v.string())
	},
	handler: async (ctx, args) => {
		const { viewer, classRecord } = await requireEditableClass(ctx, args.classId);

		const cohortStudents = await ctx.db
			.query('esl_students')
			.withIndex('by_cohortId', (q) => q.eq('cohortId', classRecord.cohortId))
			.take(500);
		const validStudentIds = new Set(cohortStudents.map((s) => s._id));

		const cleanedGroups: { id: string; studentIds: Id<'esl_students'>[] }[] = [];
		for (const group of args.avoidGroups) {
			const distinctIds = [...new Set(group.studentIds)].filter((id) => validStudentIds.has(id));
			if (distinctIds.length < 2) {
				throw new Error('Each separation rule must include at least 2 students in this class.');
			}
			const id = group.id.trim();
			if (!id) throw new Error('Separation rule id cannot be empty.');
			cleanedGroups.push({ id, studentIds: distinctIds });
		}

		const existing = await ctx.db
			.query('esl_seating_rules')
			.withIndex('by_classId', (q) => q.eq('classId', classRecord._id))
			.first();

		const now = Date.now();
		if (existing) {
			await ctx.db.patch(existing._id, {
				avoidGroups: cleanedGroups,
				updatedBy: viewer._id,
				updatedAt: now
			});
			return existing._id;
		}

		return await ctx.db.insert('esl_seating_rules', {
			classId: classRecord._id,
			avoidGroups: cleanedGroups,
			updatedBy: viewer._id,
			updatedAt: now,
			...(args.e2eTag === undefined ? {} : { e2eTag: args.e2eTag })
		});
	}
});

/** Save optional duplicate first-name disambiguation suffixes for the A4 paper view. */
export const saveNameSuffixes = eslStaffMutation({
	args: {
		classId: v.id('esl_classes'),
		nameSuffixes: v.array(nameSuffixValidator),
		e2eTag: v.optional(v.string())
	},
	handler: async (ctx, args) => {
		const { viewer, classRecord } = await requireEditableClass(ctx, args.classId);

		const cohortStudents = await ctx.db
			.query('esl_students')
			.withIndex('by_cohortId', (q) => q.eq('cohortId', classRecord.cohortId))
			.take(500);
		const validStudentIds = new Set(cohortStudents.map((s) => s._id));

		const deduped = new Map<Id<'esl_students'>, string>();
		for (const entry of args.nameSuffixes) {
			if (!validStudentIds.has(entry.studentId)) {
				throw new Error('Student does not belong to this class.');
			}
			const trimmed = entry.suffix.trim();
			if (trimmed.length > MAX_NAME_SUFFIX_LENGTH) {
				throw new Error(`Name suffix must be at most ${MAX_NAME_SUFFIX_LENGTH} characters.`);
			}
			if (trimmed.length > 0) {
				deduped.set(entry.studentId, trimmed);
			}
		}

		const cleanedSuffixes = [...deduped.entries()].map(([studentId, suffix]) => ({
			studentId,
			suffix
		}));

		const existing = await ctx.db
			.query('esl_seating_rules')
			.withIndex('by_classId', (q) => q.eq('classId', classRecord._id))
			.first();

		const now = Date.now();
		if (existing) {
			await ctx.db.patch(existing._id, {
				nameSuffixes: cleanedSuffixes,
				updatedBy: viewer._id,
				updatedAt: now
			});
			return existing._id;
		}

		return await ctx.db.insert('esl_seating_rules', {
			classId: classRecord._id,
			avoidGroups: [],
			nameSuffixes: cleanedSuffixes,
			updatedBy: viewer._id,
			updatedAt: now,
			...(args.e2eTag === undefined ? {} : { e2eTag: args.e2eTag })
		});
	}
});

/** Save the list of students marked as noisy for Edit Mode visual highlighting. */
export const saveNoisyStudents = eslStaffMutation({
	args: {
		classId: v.id('esl_classes'),
		studentIds: v.array(v.id('esl_students')),
		e2eTag: v.optional(v.string())
	},
	handler: async (ctx, args) => {
		const { viewer, classRecord } = await requireEditableClass(ctx, args.classId);

		const cohortStudents = await ctx.db
			.query('esl_students')
			.withIndex('by_cohortId', (q) => q.eq('cohortId', classRecord.cohortId))
			.take(500);
		const validStudentIds = new Set(cohortStudents.map((s) => s._id));

		const cleanedIds: Id<'esl_students'>[] = [];
		const seen = new Set<Id<'esl_students'>>();
		for (const id of args.studentIds) {
			if (!validStudentIds.has(id)) {
				throw new Error('Student does not belong to this class.');
			}
			if (!seen.has(id)) {
				seen.add(id);
				cleanedIds.push(id);
			}
		}

		const existing = await ctx.db
			.query('esl_seating_rules')
			.withIndex('by_classId', (q) => q.eq('classId', classRecord._id))
			.first();

		const now = Date.now();
		if (existing) {
			await ctx.db.patch(existing._id, {
				noisyStudentIds: cleanedIds,
				updatedBy: viewer._id,
				updatedAt: now
			});
			return existing._id;
		}

		return await ctx.db.insert('esl_seating_rules', {
			classId: classRecord._id,
			avoidGroups: [],
			noisyStudentIds: cleanedIds,
			updatedBy: viewer._id,
			updatedAt: now,
			...(args.e2eTag === undefined ? {} : { e2eTag: args.e2eTag })
		});
	}
});
