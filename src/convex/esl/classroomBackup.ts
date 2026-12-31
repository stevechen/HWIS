import { mutation, query, type MutationCtx, type QueryCtx } from '../_generated/server';
import { v } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import { requireEslAdmin } from '../auth';

const classTypeValidator = v.union(
	v.literal('CLIL'),
	v.literal('Comm'),
	v.literal('G9'),
	v.literal('H10A'),
	v.literal('H10B')
);

const classNaturalKeyValidator = v.object({
	year: v.string(),
	grade: v.number(),
	level: v.optional(v.string()),
	classNumber: v.string(),
	type: classTypeValidator
});

const attendanceEntryBackupValidator = v.object({
	schoolStudentId: v.string(),
	att: v.optional(
		v.union(v.literal('present'), v.literal('absent'), v.literal('late'), v.literal('excused_late'))
	),
	lateAt: v.optional(v.number()),
	plus: v.optional(v.number()),
	minus: v.optional(v.number()),
	game: v.optional(v.number()),
	redeemed: v.optional(v.number()),
	noBook: v.optional(v.boolean()),
	noHw: v.optional(v.boolean())
});

const groupSeatBackupValidator = v.object({
	seatId: v.string(),
	schoolStudentId: v.string(),
	x: v.number(),
	y: v.number()
});

const groupTeamBackupValidator = v.object({
	id: v.string(),
	name: v.string(),
	color: v.string(),
	memberSchoolStudentIds: v.array(v.string())
});

const behaviorPolarityBackupValidator = v.union(v.literal('positive'), v.literal('negative'));

const behaviorPresetBackupValidator = v.object({
	id: v.string(),
	polarity: behaviorPolarityBackupValidator,
	label: v.string(),
	points: v.number(),
	shortcutCode: v.string()
});

const rewardPresetBackupValidator = v.object({
	id: v.string(),
	label: v.string(),
	points: v.number(),
	shortcutCode: v.string()
});

const behaviorEventBackupValidator = v.object({
	eventId: v.string(),
	opId: v.string(),
	schoolStudentId: v.string(),
	polarity: behaviorPolarityBackupValidator,
	points: v.number(),
	behaviorId: v.optional(v.string()),
	offense: v.optional(v.union(v.literal('noBook'), v.literal('noHw'))),
	label: v.string(),
	isTemp: v.boolean(),
	at: v.number(),
	reversedAt: v.optional(v.number())
});

const redemptionEventBackupValidator = v.object({
	eventId: v.string(),
	opId: v.string(),
	schoolStudentId: v.string(),
	points: v.number(),
	rewardId: v.optional(v.string()),
	label: v.string(),
	isTemp: v.boolean(),
	prevCharacterId: v.optional(v.string()),
	newCharacterId: v.optional(v.string()),
	swapWithSchoolStudentId: v.optional(v.string()),
	at: v.number(),
	reversedAt: v.optional(v.number())
});

const sessionBackupRecordValidator = v.object({
	table: v.literal('esl_classroom_sessions'),
	classKey: classNaturalKeyValidator,
	date: v.string(),
	attendanceTakenAt: v.optional(v.number()),
	entries: v.array(attendanceEntryBackupValidator),
	groups: v.optional(
		v.object({
			kind: v.union(v.literal('pairs'), v.literal('n_groups'), v.literal('size_k')),
			teams: v.array(groupTeamBackupValidator),
			seats: v.optional(v.array(groupSeatBackupValidator))
		})
	),
	behaviorEvents: v.optional(v.array(behaviorEventBackupValidator)),
	redemptionEvents: v.optional(v.array(redemptionEventBackupValidator))
});

const groupPresetBackupRecordValidator = v.object({
	table: v.literal('esl_group_presets'),
	classKey: classNaturalKeyValidator,
	name: v.string(),
	kind: v.union(v.literal('pairs'), v.literal('n_groups'), v.literal('size_k')),
	teams: v.array(groupTeamBackupValidator),
	seats: v.optional(v.array(groupSeatBackupValidator))
});

const violationReasonBackupValidator = v.object({
	code: v.optional(v.string()),
	en: v.string(),
	zh: v.optional(v.string())
});

const customViolationReasonBackupValidator = v.object({
	id: v.string(),
	en: v.string(),
	zh: v.optional(v.string())
});

const demeritBackupRecordValidator = v.object({
	table: v.literal('esl_demerits'),
	classKey: classNaturalKeyValidator,
	schoolStudentId: v.string(),
	trigger: v.union(v.literal('noBook'), v.literal('noHw'), v.literal('manual')),
	kind: v.union(v.literal('point'), v.literal('official')),
	consumedDates: v.array(v.string()),
	reasons: v.optional(v.array(violationReasonBackupValidator)),
	incidentDate: v.optional(v.string()),
	period: v.optional(v.number()),
	note: v.optional(v.string()),
	printStatus: v.optional(v.union(v.literal('queued'), v.literal('printed'))),
	printedAt: v.optional(v.number()),
	issuedAt: v.number(),
	revokedAt: v.optional(v.number()),
	revokeReason: v.optional(v.string())
});

const whiteSlipBackupRecordValidator = v.object({
	table: v.literal('esl_communication_slips'),
	classKey: classNaturalKeyValidator,
	schoolStudentId: v.string(),
	assignmentCode: v.union(
		v.literal('recording'),
		v.literal('passport'),
		v.literal('workbook'),
		v.literal('exam'),
		v.literal('speech'),
		v.literal('worksheet'),
		v.literal('custom')
	),
	assignmentEn: v.string(),
	assignmentZh: v.string(),
	statusCode: v.union(v.literal('0'), v.literal('1')),
	assignedDate: v.string(),
	dueDate: v.string(),
	lateDate: v.string(),
	printStatus: v.union(v.literal('queued'), v.literal('printed')),
	printedAt: v.optional(v.number()),
	createdAt: v.number()
});

const gradeBackupRecordValidator = v.object({
	table: v.literal('esl_grades'),
	classKey: classNaturalKeyValidator,
	examAnchor: v.string(),
	scheme: v.union(v.literal('clil'), v.literal('comm'), v.literal('g10')),
	rows: v.array(
		v.object({
			schoolStudentId: v.string(),
			scores: v.record(v.string(), v.number())
		})
	)
});

const settingsBackupRecordValidator = v.object({
	table: v.literal('esl_classroom_settings'),
	classKey: classNaturalKeyValidator,
	thresholdM: v.number(),
	thresholdW: v.number(),
	demeritPointCap: v.number(),
	showDisruptorsOnProjector: v.boolean(),
	showMissBadgesOnProjector: v.boolean(),
	bellCurveMean: v.optional(v.number()),
	bellCurveSd: v.optional(v.number()),
	bellCurveMin: v.optional(v.number()),
	bellCurveMax: v.optional(v.number()),
	bellCurveWeightM: v.optional(v.number()),
	bellCurveWeightW: v.optional(v.number()),
	bellCurveWeightLate: v.optional(v.number()),
	behaviors: v.optional(v.array(behaviorPresetBackupValidator)),
	doubleTapBehaviorId: v.optional(v.string()),
	rewards: v.optional(v.array(rewardPresetBackupValidator)),
	studentCharacters: v.optional(v.record(v.string(), v.string()))
});

const teacherPrefsBackupRecordValidator = v.object({
	table: v.literal('esl_teacher_preferences'),
	userAuthId: v.optional(v.string()),
	shortcuts: v.record(v.string(), v.string()),
	classroomViewMode: v.optional(v.union(v.literal('3d'), v.literal('grid'))),
	customViolationReasons: v.optional(v.array(customViolationReasonBackupValidator))
});

const classroomBackupRecordValidator = v.union(
	sessionBackupRecordValidator,
	groupPresetBackupRecordValidator,
	demeritBackupRecordValidator,
	whiteSlipBackupRecordValidator,
	gradeBackupRecordValidator,
	settingsBackupRecordValidator,
	teacherPrefsBackupRecordValidator
);

const classroomBackupTableValidator = v.union(
	v.literal('esl_classroom_sessions'),
	v.literal('esl_group_presets'),
	v.literal('esl_demerits'),
	v.literal('esl_communication_slips'),
	v.literal('esl_grades'),
	v.literal('esl_classroom_settings'),
	v.literal('esl_teacher_preferences')
);

type ClassNaturalKey = {
	year: string;
	grade: number;
	level?: string;
	classNumber: string;
	type: Doc<'esl_classes'>['type'];
};

type ClassroomBackupRecord =
	| {
			table: 'esl_classroom_sessions';
			classKey: ClassNaturalKey;
			date: string;
			attendanceTakenAt?: number;
			entries: {
				schoolStudentId: string;
				att?: 'present' | 'absent' | 'late' | 'excused_late';
				lateAt?: number;
				plus?: number;
				minus?: number;
				game?: number;
				redeemed?: number;
				noBook?: boolean;
				noHw?: boolean;
			}[];
			groups?: {
				kind: 'pairs' | 'n_groups' | 'size_k';
				teams: {
					id: string;
					name: string;
					color: string;
					memberSchoolStudentIds: string[];
				}[];
				seats?: {
					seatId: string;
					schoolStudentId: string;
					x: number;
					y: number;
				}[];
			};
			behaviorEvents?: {
				eventId: string;
				opId: string;
				schoolStudentId: string;
				polarity: 'positive' | 'negative';
				points: number;
				behaviorId?: string;
				offense?: 'noBook' | 'noHw';
				label: string;
				isTemp: boolean;
				at: number;
				reversedAt?: number;
			}[];
			redemptionEvents?: {
				eventId: string;
				opId: string;
				schoolStudentId: string;
				points: number;
				rewardId?: string;
				label: string;
				isTemp: boolean;
				prevCharacterId?: string;
				newCharacterId?: string;
				swapWithSchoolStudentId?: string;
				at: number;
				reversedAt?: number;
			}[];
	  }
	| {
			table: 'esl_group_presets';
			classKey: ClassNaturalKey;
			name: string;
			kind: 'pairs' | 'n_groups' | 'size_k';
			teams: {
				id: string;
				name: string;
				color: string;
				memberSchoolStudentIds: string[];
			}[];
			seats?: {
				seatId: string;
				schoolStudentId: string;
				x: number;
				y: number;
			}[];
	  }
	| {
			table: 'esl_demerits';
			classKey: ClassNaturalKey;
			schoolStudentId: string;
			trigger: 'noBook' | 'noHw' | 'manual';
			kind: 'point' | 'official';
			consumedDates: string[];
			reasons?: { code?: string; en: string; zh?: string }[];
			incidentDate?: string;
			period?: number;
			note?: string;
			printStatus?: 'queued' | 'printed';
			printedAt?: number;
			issuedAt: number;
			revokedAt?: number;
			revokeReason?: string;
	  }
	| {
			table: 'esl_communication_slips';
			classKey: ClassNaturalKey;
			schoolStudentId: string;
			assignmentCode:
				| 'recording'
				| 'passport'
				| 'workbook'
				| 'exam'
				| 'speech'
				| 'worksheet'
				| 'custom';
			assignmentEn: string;
			assignmentZh: string;
			statusCode: '0' | '1';
			assignedDate: string;
			dueDate: string;
			lateDate: string;
			printStatus: 'queued' | 'printed';
			printedAt?: number;
			createdAt: number;
	  }
	| {
			table: 'esl_grades';
			classKey: ClassNaturalKey;
			examAnchor: string;
			scheme: 'clil' | 'comm' | 'g10';
			rows: { schoolStudentId: string; scores: Record<string, number> }[];
	  }
	| {
			table: 'esl_classroom_settings';
			classKey: ClassNaturalKey;
			thresholdM: number;
			thresholdW: number;
			demeritPointCap: number;
			showDisruptorsOnProjector: boolean;
			showMissBadgesOnProjector: boolean;
			bellCurveMean?: number;
			bellCurveSd?: number;
			bellCurveMin?: number;
			bellCurveMax?: number;
			bellCurveWeightM?: number;
			bellCurveWeightW?: number;
			bellCurveWeightLate?: number;
			behaviors?: {
				id: string;
				polarity: 'positive' | 'negative';
				label: string;
				points: number;
				shortcutCode: string;
			}[];
			doubleTapBehaviorId?: string;
			rewards?: {
				id: string;
				label: string;
				points: number;
				shortcutCode: string;
			}[];
			studentCharacters?: Record<string, string>;
	  }
	| {
			table: 'esl_teacher_preferences';
			userAuthId?: string;
			shortcuts: Record<string, string>;
			classroomViewMode?: '3d' | 'grid';
			customViolationReasons?: { id: string; en: string; zh?: string }[];
	  };

async function buildClassKey(
	ctx: QueryCtx,
	classId: Id<'esl_classes'>
): Promise<ClassNaturalKey | null> {
	const classDoc = await ctx.db.get(classId);
	if (!classDoc) return null;
	const cohort = await ctx.db.get(classDoc.cohortId);
	if (!cohort) return null;
	return {
		year: cohort.year,
		grade: cohort.grade,
		...(cohort.level !== undefined ? { level: cohort.level } : {}),
		classNumber: cohort.classNumber,
		type: classDoc.type
	};
}

async function resolveClass(
	ctx: MutationCtx,
	year: string,
	key: ClassNaturalKey
): Promise<Doc<'esl_classes'> | null> {
	const cohort = await ctx.db
		.query('esl_cohorts')
		.withIndex('by_year_grade_level_classNumber', (q) =>
			q
				.eq('year', year)
				.eq('grade', key.grade)
				.eq('level', key.level)
				.eq('classNumber', key.classNumber)
		)
		.first();
	if (!cohort) return null;
	const classes = await ctx.db
		.query('esl_classes')
		.withIndex('by_cohortId', (q) => q.eq('cohortId', cohort._id))
		.take(10);
	return classes.find((cls) => cls.type === key.type) ?? null;
}

async function resolveStudent(
	ctx: MutationCtx,
	year: string,
	cohortId: Id<'esl_cohorts'>,
	schoolStudentId: string
): Promise<Doc<'esl_students'> | null> {
	const inCohort = await ctx.db
		.query('esl_students')
		.withIndex('by_cohortId_schoolStudentId', (q) =>
			q.eq('cohortId', cohortId).eq('schoolStudentId', schoolStudentId)
		)
		.first();
	if (inCohort) return inCohort;

	// Mid-semester transfer fallback within the same school year.
	const matches = await ctx.db
		.query('esl_students')
		.withIndex('by_schoolStudentId', (q) => q.eq('schoolStudentId', schoolStudentId))
		.take(20);
	for (const candidate of matches) {
		const cohort = await ctx.db.get(candidate.cohortId);
		if (cohort?.year === year) return candidate;
	}
	return null;
}

async function resolveUser(ctx: MutationCtx, authId?: string): Promise<Doc<'users'> | null> {
	if (!authId) return null;
	return await ctx.db
		.query('users')
		.withIndex('by_authId', (q) => q.eq('authId', authId))
		.first();
}

export const exportClassroomPage = query({
	args: {
		semesterId: v.id('esl_semesters'),
		table: classroomBackupTableValidator,
		cursor: v.optional(v.union(v.string(), v.null())),
		numItems: v.optional(v.number())
	},
	handler: async (ctx, args) => {
		await requireEslAdmin(ctx);
		const semester = await ctx.db.get(args.semesterId);
		if (!semester) throw new Error('Semester not found.');

		const numItems = Math.max(1, Math.min(100, Math.floor(args.numItems ?? 50)));
		const cursor = args.cursor ?? null;
		const records: ClassroomBackupRecord[] = [];
		let continueCursor = '';
		let isDone = true;

		if (args.table === 'esl_classroom_sessions') {
			const page = await ctx.db
				.query('esl_classroom_sessions')
				.withIndex('by_semester', (q) => q.eq('semesterId', args.semesterId))
				.paginate({ cursor, numItems });
			continueCursor = page.continueCursor;
			isDone = page.isDone;

			for (const doc of page.page) {
				const ck = await buildClassKey(ctx, doc.classId);
				if (!ck) continue;
				const entries = doc.entries.map((entry) => ({
					schoolStudentId: entry.schoolStudentId,
					...(entry.att !== undefined ? { att: entry.att } : {}),
					...(entry.lateAt !== undefined ? { lateAt: entry.lateAt } : {}),
					...(entry.plus !== undefined ? { plus: entry.plus } : {}),
					...(entry.minus !== undefined ? { minus: entry.minus } : {}),
					...(entry.game !== undefined ? { game: entry.game } : {}),
					...(entry.redeemed !== undefined ? { redeemed: entry.redeemed } : {}),
					...(entry.noBook !== undefined ? { noBook: entry.noBook } : {}),
					...(entry.noHw !== undefined ? { noHw: entry.noHw } : {})
				}));
				let groups:
					| {
							kind: 'pairs' | 'n_groups' | 'size_k';
							teams: {
								id: string;
								name: string;
								color: string;
								memberSchoolStudentIds: string[];
							}[];
							seats?: {
								seatId: string;
								schoolStudentId: string;
								x: number;
								y: number;
							}[];
					  }
					| undefined;
				if (doc.groups) {
					const teams = [];
					for (const team of doc.groups.teams) {
						const memberSchoolStudentIds: string[] = [];
						for (const studentId of team.studentIds) {
							const student = await ctx.db.get(studentId);
							if (student) memberSchoolStudentIds.push(student.schoolStudentId);
						}
						teams.push({
							id: team.id,
							name: team.name,
							color: team.color,
							memberSchoolStudentIds
						});
					}
					let seats:
						| { seatId: string; schoolStudentId: string; x: number; y: number }[]
						| undefined;
					if (doc.groups.seats) {
						seats = [];
						for (const seat of doc.groups.seats) {
							const student = await ctx.db.get(seat.studentId);
							if (student) {
								seats.push({
									seatId: seat.seatId,
									schoolStudentId: student.schoolStudentId,
									x: seat.x,
									y: seat.y
								});
							}
						}
					}
					groups = { kind: doc.groups.kind, teams, ...(seats ? { seats } : {}) };
				}
				const behaviorEvents = doc.behaviorEvents?.map((ev) => ({
					eventId: ev.eventId,
					opId: ev.opId,
					schoolStudentId: ev.schoolStudentId,
					polarity: ev.polarity,
					points: ev.points,
					...(ev.behaviorId !== undefined ? { behaviorId: ev.behaviorId } : {}),
					...(ev.offense !== undefined ? { offense: ev.offense } : {}),
					label: ev.label,
					isTemp: ev.isTemp,
					at: ev.at,
					...(ev.reversedAt !== undefined ? { reversedAt: ev.reversedAt } : {})
				}));
				const redemptionEvents = doc.redemptionEvents
					? await Promise.all(
							doc.redemptionEvents.map(async (ev) => {
								let swapWithSchoolStudentId = ev.swapWithSchoolStudentId;
								if (!swapWithSchoolStudentId && ev.swapWithStudentId) {
									const partner = await ctx.db.get(ev.swapWithStudentId);
									swapWithSchoolStudentId = partner?.schoolStudentId;
								}
								return {
									eventId: ev.eventId,
									opId: ev.opId,
									schoolStudentId: ev.schoolStudentId,
									points: ev.points,
									...(ev.rewardId !== undefined ? { rewardId: ev.rewardId } : {}),
									label: ev.label,
									isTemp: ev.isTemp,
									...(ev.prevCharacterId !== undefined
										? { prevCharacterId: ev.prevCharacterId }
										: {}),
									...(ev.newCharacterId !== undefined ? { newCharacterId: ev.newCharacterId } : {}),
									...(swapWithSchoolStudentId !== undefined ? { swapWithSchoolStudentId } : {}),
									at: ev.at,
									...(ev.reversedAt !== undefined ? { reversedAt: ev.reversedAt } : {})
								};
							})
						)
					: undefined;
				records.push({
					table: 'esl_classroom_sessions',
					classKey: ck,
					date: doc.date,
					...(doc.attendanceTakenAt !== undefined
						? { attendanceTakenAt: doc.attendanceTakenAt }
						: {}),
					entries,
					...(groups ? { groups } : {}),
					...(behaviorEvents ? { behaviorEvents } : {}),
					...(redemptionEvents ? { redemptionEvents } : {})
				});
			}
		} else if (args.table === 'esl_group_presets') {
			const page = await ctx.db.query('esl_group_presets').paginate({ cursor, numItems });
			continueCursor = page.continueCursor;
			isDone = page.isDone;

			for (const doc of page.page) {
				const ck = await buildClassKey(ctx, doc.classId);
				if (!ck || ck.year !== semester.year) continue;
				const teams = [];
				for (const team of doc.teams) {
					const memberSchoolStudentIds: string[] = [];
					for (const studentId of team.studentIds) {
						const student = await ctx.db.get(studentId);
						if (student) memberSchoolStudentIds.push(student.schoolStudentId);
					}
					teams.push({
						id: team.id,
						name: team.name,
						color: team.color,
						memberSchoolStudentIds
					});
				}
				let seats: { seatId: string; schoolStudentId: string; x: number; y: number }[] | undefined;
				if (doc.seats) {
					seats = [];
					for (const seat of doc.seats) {
						const student = await ctx.db.get(seat.studentId);
						if (student) {
							seats.push({
								seatId: seat.seatId,
								schoolStudentId: student.schoolStudentId,
								x: seat.x,
								y: seat.y
							});
						}
					}
				}
				records.push({
					table: 'esl_group_presets',
					classKey: ck,
					name: doc.name,
					kind: doc.kind,
					teams,
					...(seats ? { seats } : {})
				});
			}
		} else if (args.table === 'esl_demerits') {
			const page = await ctx.db
				.query('esl_demerits')
				.withIndex('by_semester', (q) => q.eq('semesterId', args.semesterId))
				.paginate({ cursor, numItems });
			continueCursor = page.continueCursor;
			isDone = page.isDone;

			for (const doc of page.page) {
				const ck = await buildClassKey(ctx, doc.classId);
				if (!ck) continue;
				records.push({
					table: 'esl_demerits',
					classKey: ck,
					schoolStudentId: doc.schoolStudentId,
					trigger: doc.trigger,
					kind: doc.kind,
					consumedDates: [...doc.consumedDates],
					...(doc.reasons !== undefined
						? { reasons: doc.reasons.map((reason) => ({ ...reason })) }
						: {}),
					...(doc.incidentDate !== undefined ? { incidentDate: doc.incidentDate } : {}),
					...(doc.period !== undefined ? { period: doc.period } : {}),
					...(doc.note !== undefined ? { note: doc.note } : {}),
					...(doc.printStatus !== undefined ? { printStatus: doc.printStatus } : {}),
					...(doc.printedAt !== undefined ? { printedAt: doc.printedAt } : {}),
					issuedAt: doc.issuedAt,
					...(doc.revokedAt !== undefined ? { revokedAt: doc.revokedAt } : {}),
					...(doc.revokeReason !== undefined ? { revokeReason: doc.revokeReason } : {})
				});
			}
		} else if (args.table === 'esl_communication_slips') {
			const page = await ctx.db
				.query('esl_communication_slips')
				.withIndex('by_semester', (q) => q.eq('semesterId', args.semesterId))
				.paginate({ cursor, numItems });
			continueCursor = page.continueCursor;
			isDone = page.isDone;

			for (const doc of page.page) {
				const ck = await buildClassKey(ctx, doc.classId);
				if (!ck) continue;
				records.push({
					table: 'esl_communication_slips',
					classKey: ck,
					schoolStudentId: doc.schoolStudentId,
					assignmentCode: doc.assignmentCode,
					assignmentEn: doc.assignmentEn,
					assignmentZh: doc.assignmentZh,
					statusCode: doc.statusCode,
					assignedDate: doc.assignedDate,
					dueDate: doc.dueDate,
					lateDate: doc.lateDate,
					printStatus: doc.printStatus,
					...(doc.printedAt !== undefined ? { printedAt: doc.printedAt } : {}),
					createdAt: doc.createdAt
				});
			}
		} else if (args.table === 'esl_grades') {
			const page = await ctx.db
				.query('esl_grades')
				.withIndex('by_semester', (q) => q.eq('semesterId', args.semesterId))
				.paginate({ cursor, numItems });
			continueCursor = page.continueCursor;
			isDone = page.isDone;

			for (const doc of page.page) {
				const ck = await buildClassKey(ctx, doc.classId);
				if (!ck) continue;
				records.push({
					table: 'esl_grades',
					classKey: ck,
					examAnchor: doc.examAnchor,
					scheme: doc.scheme,
					rows: doc.rows.map((row) => ({
						schoolStudentId: row.schoolStudentId,
						scores: { ...row.scores }
					}))
				});
			}
		} else if (args.table === 'esl_classroom_settings') {
			const page = await ctx.db.query('esl_classroom_settings').paginate({ cursor, numItems });
			continueCursor = page.continueCursor;
			isDone = page.isDone;

			for (const doc of page.page) {
				const ck = await buildClassKey(ctx, doc.classId);
				if (!ck || ck.year !== semester.year) continue;
				let studentCharacters: Record<string, string> | undefined;
				if (doc.studentCharacters) {
					studentCharacters = {};
					for (const [studentId, characterId] of Object.entries(doc.studentCharacters)) {
						const student = await ctx.db.get(studentId as Id<'esl_students'>);
						if (student) {
							studentCharacters[student.schoolStudentId] = characterId;
						}
					}
				}
				records.push({
					table: 'esl_classroom_settings',
					classKey: ck,
					thresholdM: doc.thresholdM,
					thresholdW: doc.thresholdW,
					demeritPointCap: doc.demeritPointCap,
					showDisruptorsOnProjector: doc.showDisruptorsOnProjector,
					showMissBadgesOnProjector: doc.showMissBadgesOnProjector,
					...(doc.bellCurveMean !== undefined ? { bellCurveMean: doc.bellCurveMean } : {}),
					...(doc.bellCurveSd !== undefined ? { bellCurveSd: doc.bellCurveSd } : {}),
					...(doc.bellCurveMin !== undefined ? { bellCurveMin: doc.bellCurveMin } : {}),
					...(doc.bellCurveMax !== undefined ? { bellCurveMax: doc.bellCurveMax } : {}),
					...(doc.bellCurveWeightM !== undefined ? { bellCurveWeightM: doc.bellCurveWeightM } : {}),
					...(doc.bellCurveWeightW !== undefined ? { bellCurveWeightW: doc.bellCurveWeightW } : {}),
					...(doc.bellCurveWeightLate !== undefined
						? { bellCurveWeightLate: doc.bellCurveWeightLate }
						: {}),
					...(doc.behaviors !== undefined
						? { behaviors: doc.behaviors.map((preset) => ({ ...preset })) }
						: {}),
					...(doc.doubleTapBehaviorId !== undefined
						? { doubleTapBehaviorId: doc.doubleTapBehaviorId }
						: {}),
					...(doc.rewards !== undefined
						? { rewards: doc.rewards.map((preset) => ({ ...preset })) }
						: {}),
					...(studentCharacters !== undefined ? { studentCharacters } : {})
				});
			}
		} else {
			const page = await ctx.db.query('esl_teacher_preferences').paginate({ cursor, numItems });
			continueCursor = page.continueCursor;
			isDone = page.isDone;

			for (const doc of page.page) {
				const user = await ctx.db.get(doc.userId);
				records.push({
					table: 'esl_teacher_preferences',
					...(user?.authId ? { userAuthId: user.authId } : {}),
					shortcuts: { ...doc.shortcuts },
					...(doc.classroomViewMode !== undefined
						? { classroomViewMode: doc.classroomViewMode }
						: {}),
					...(doc.customViolationReasons !== undefined
						? {
								customViolationReasons: doc.customViolationReasons.map((preset) => ({
									...preset
								}))
							}
						: {})
				});
			}
		}

		return {
			semester: {
				year: semester.year,
				term: semester.term,
				startDate: semester.startDate
			},
			table: args.table,
			records,
			continueCursor,
			isDone
		};
	}
});

export const restoreClassroomBatch = mutation({
	args: {
		semesterId: v.id('esl_semesters'),
		records: v.array(classroomBackupRecordValidator),
		e2eTag: v.optional(v.string())
	},
	handler: async (ctx, args) => {
		const viewer = await requireEslAdmin(ctx);
		const semester = await ctx.db.get(args.semesterId);
		if (!semester) throw new Error('Semester not found.');
		if (args.records.length > 100) {
			throw new Error('Restore batch size cannot exceed 100 records.');
		}

		let restoredCount = 0;
		let updatedCount = 0;
		let skippedCount = 0;
		const skippedReasons: string[] = [];
		const skip = (reason: string) => {
			skippedCount += 1;
			skippedReasons.push(reason);
		};
		const now = Date.now();

		for (const rec of args.records) {
			if (rec.table === 'esl_teacher_preferences') {
				const user = await resolveUser(ctx, rec.userAuthId);
				if (!user) {
					skip(`Teacher preference user not found (${rec.userAuthId ?? 'missing authId'}).`);
					continue;
				}
				const existing = await ctx.db
					.query('esl_teacher_preferences')
					.withIndex('by_userId', (q) => q.eq('userId', user._id))
					.first();
				if (existing) {
					await ctx.db.patch(existing._id, {
						shortcuts: { ...rec.shortcuts },
						...(rec.classroomViewMode !== undefined
							? { classroomViewMode: rec.classroomViewMode }
							: {}),
						...(rec.customViolationReasons !== undefined
							? {
									customViolationReasons: rec.customViolationReasons.map((preset) => ({
										...preset
									}))
								}
							: {}),
						updatedAt: now,
						...(args.e2eTag !== undefined ? { e2eTag: args.e2eTag } : {})
					});
					updatedCount += 1;
				} else {
					await ctx.db.insert('esl_teacher_preferences', {
						userId: user._id,
						shortcuts: { ...rec.shortcuts },
						...(rec.classroomViewMode !== undefined
							? { classroomViewMode: rec.classroomViewMode }
							: {}),
						...(rec.customViolationReasons !== undefined
							? {
									customViolationReasons: rec.customViolationReasons.map((preset) => ({
										...preset
									}))
								}
							: {}),
						updatedAt: now,
						...(args.e2eTag !== undefined ? { e2eTag: args.e2eTag } : {})
					});
					restoredCount += 1;
				}
				continue;
			}

			const klass = await resolveClass(ctx, semester.year, rec.classKey);
			if (!klass) {
				skip(
					`Class not found (${semester.year} G${rec.classKey.grade} ${rec.classKey.level ?? ''} ${rec.classKey.classNumber} ${rec.classKey.type}).`
				);
				continue;
			}

			if (rec.table === 'esl_classroom_settings') {
				const existing = await ctx.db
					.query('esl_classroom_settings')
					.withIndex('by_classId', (q) => q.eq('classId', klass._id))
					.first();
				let studentCharacters: Record<string, string> | undefined;
				if (rec.studentCharacters) {
					studentCharacters = {};
					for (const [schoolStudentId, characterId] of Object.entries(rec.studentCharacters)) {
						const student = await resolveStudent(
							ctx,
							semester.year,
							klass.cohortId,
							schoolStudentId
						);
						if (student) {
							studentCharacters[student._id] = characterId;
						}
					}
				}
				const fields = {
					thresholdM: rec.thresholdM,
					thresholdW: rec.thresholdW,
					demeritPointCap: rec.demeritPointCap,
					showDisruptorsOnProjector: rec.showDisruptorsOnProjector,
					showMissBadgesOnProjector: rec.showMissBadgesOnProjector,
					...(rec.bellCurveMean !== undefined ? { bellCurveMean: rec.bellCurveMean } : {}),
					...(rec.bellCurveSd !== undefined ? { bellCurveSd: rec.bellCurveSd } : {}),
					...(rec.bellCurveMin !== undefined ? { bellCurveMin: rec.bellCurveMin } : {}),
					...(rec.bellCurveMax !== undefined ? { bellCurveMax: rec.bellCurveMax } : {}),
					...(rec.bellCurveWeightM !== undefined ? { bellCurveWeightM: rec.bellCurveWeightM } : {}),
					...(rec.bellCurveWeightW !== undefined ? { bellCurveWeightW: rec.bellCurveWeightW } : {}),
					...(rec.bellCurveWeightLate !== undefined
						? { bellCurveWeightLate: rec.bellCurveWeightLate }
						: {}),
					...(rec.behaviors !== undefined
						? { behaviors: rec.behaviors.map((preset) => ({ ...preset })) }
						: {}),
					...(rec.doubleTapBehaviorId !== undefined
						? { doubleTapBehaviorId: rec.doubleTapBehaviorId }
						: {}),
					...(rec.rewards !== undefined
						? { rewards: rec.rewards.map((preset) => ({ ...preset })) }
						: {}),
					...(studentCharacters !== undefined ? { studentCharacters } : {}),
					updatedAt: now,
					updatedBy: viewer._id
				};
				if (existing) {
					await ctx.db.patch(existing._id, fields);
					updatedCount += 1;
				} else {
					await ctx.db.insert('esl_classroom_settings', {
						classId: klass._id,
						...fields,
						...(args.e2eTag !== undefined ? { e2eTag: args.e2eTag } : {})
					});
					restoredCount += 1;
				}
				continue;
			}

			if (rec.table === 'esl_group_presets') {
				const teams = [];
				for (const team of rec.teams) {
					const studentIds: Id<'esl_students'>[] = [];
					for (const schoolId of team.memberSchoolStudentIds) {
						const student = await resolveStudent(ctx, semester.year, klass.cohortId, schoolId);
						if (student) studentIds.push(student._id);
					}
					teams.push({ id: team.id, name: team.name, color: team.color, studentIds });
				}
				let seats: NonNullable<Doc<'esl_group_presets'>['seats']> | undefined;
				if (rec.seats) {
					seats = [];
					for (const seat of rec.seats) {
						const student = await resolveStudent(
							ctx,
							semester.year,
							klass.cohortId,
							seat.schoolStudentId
						);
						if (student) {
							seats.push({
								seatId: seat.seatId,
								studentId: student._id,
								x: seat.x,
								y: seat.y
							});
						}
					}
				}
				const existingRows = await ctx.db
					.query('esl_group_presets')
					.withIndex('by_classId', (q) => q.eq('classId', klass._id))
					.take(100);
				const existing = existingRows.find((row) => row.name === rec.name);
				if (existing) {
					await ctx.db.patch(existing._id, {
						kind: rec.kind,
						teams,
						...(seats !== undefined ? { seats } : {}),
						updatedAt: now,
						updatedBy: viewer._id
					});
					updatedCount += 1;
				} else {
					await ctx.db.insert('esl_group_presets', {
						classId: klass._id,
						name: rec.name,
						kind: rec.kind,
						teams,
						...(seats !== undefined ? { seats } : {}),
						createdBy: viewer._id,
						updatedBy: viewer._id,
						createdAt: now,
						updatedAt: now,
						...(args.e2eTag !== undefined ? { e2eTag: args.e2eTag } : {})
					});
					restoredCount += 1;
				}
				continue;
			}

			if (rec.table === 'esl_classroom_sessions') {
				const entries: Doc<'esl_classroom_sessions'>['entries'] = [];
				for (const entry of rec.entries) {
					const student = await resolveStudent(
						ctx,
						semester.year,
						klass.cohortId,
						entry.schoolStudentId
					);
					if (!student) continue;
					entries.push({
						studentId: student._id,
						schoolStudentId: entry.schoolStudentId,
						...(entry.att !== undefined ? { att: entry.att } : {}),
						...(entry.lateAt !== undefined ? { lateAt: entry.lateAt } : {}),
						...(entry.plus !== undefined ? { plus: entry.plus } : {}),
						...(entry.minus !== undefined ? { minus: entry.minus } : {}),
						...(entry.game !== undefined ? { game: entry.game } : {}),
						...(entry.redeemed !== undefined ? { redeemed: entry.redeemed } : {}),
						...(entry.noBook !== undefined ? { noBook: entry.noBook } : {}),
						...(entry.noHw !== undefined ? { noHw: entry.noHw } : {})
					});
				}
				let groups: Doc<'esl_classroom_sessions'>['groups'] | undefined;
				if (rec.groups) {
					const teams = [];
					for (const team of rec.groups.teams) {
						const studentIds: Id<'esl_students'>[] = [];
						for (const schoolId of team.memberSchoolStudentIds) {
							const student = await resolveStudent(ctx, semester.year, klass.cohortId, schoolId);
							if (student) studentIds.push(student._id);
						}
						teams.push({
							id: team.id,
							name: team.name,
							color: team.color,
							studentIds
						});
					}
					let seats:
						| NonNullable<NonNullable<Doc<'esl_classroom_sessions'>['groups']>['seats']>
						| undefined;
					if (rec.groups.seats) {
						seats = [];
						for (const seat of rec.groups.seats) {
							const student = await resolveStudent(
								ctx,
								semester.year,
								klass.cohortId,
								seat.schoolStudentId
							);
							if (student) {
								seats.push({
									seatId: seat.seatId,
									studentId: student._id,
									x: seat.x,
									y: seat.y
								});
							}
						}
					}
					groups = { kind: rec.groups.kind, teams, ...(seats !== undefined ? { seats } : {}) };
				}
				let behaviorEvents: Doc<'esl_classroom_sessions'>['behaviorEvents'] | undefined;
				if (rec.behaviorEvents) {
					behaviorEvents = [];
					for (const ev of rec.behaviorEvents) {
						const student = await resolveStudent(
							ctx,
							semester.year,
							klass.cohortId,
							ev.schoolStudentId
						);
						if (!student) continue;
						behaviorEvents.push({
							eventId: ev.eventId,
							opId: ev.opId,
							studentId: student._id,
							schoolStudentId: ev.schoolStudentId,
							polarity: ev.polarity,
							points: ev.points,
							...(ev.behaviorId !== undefined ? { behaviorId: ev.behaviorId } : {}),
							...(ev.offense !== undefined ? { offense: ev.offense } : {}),
							label: ev.label,
							isTemp: ev.isTemp,
							at: ev.at,
							by: viewer._id,
							...(ev.reversedAt !== undefined
								? { reversedAt: ev.reversedAt, reversedBy: viewer._id }
								: {})
						});
					}
				}
				let redemptionEvents: Doc<'esl_classroom_sessions'>['redemptionEvents'] | undefined;
				if (rec.redemptionEvents) {
					redemptionEvents = [];
					for (const ev of rec.redemptionEvents) {
						const student = await resolveStudent(
							ctx,
							semester.year,
							klass.cohortId,
							ev.schoolStudentId
						);
						if (!student) continue;
						let swapWithStudentId: Id<'esl_students'> | undefined;
						let swapWithSchoolStudentId: string | undefined;
						if (ev.swapWithSchoolStudentId !== undefined) {
							const partner = await resolveStudent(
								ctx,
								semester.year,
								klass.cohortId,
								ev.swapWithSchoolStudentId
							);
							if (partner) {
								swapWithStudentId = partner._id;
								swapWithSchoolStudentId = ev.swapWithSchoolStudentId;
							}
						}
						redemptionEvents.push({
							eventId: ev.eventId,
							opId: ev.opId,
							studentId: student._id,
							schoolStudentId: ev.schoolStudentId,
							points: ev.points,
							...(ev.rewardId !== undefined ? { rewardId: ev.rewardId } : {}),
							label: ev.label,
							isTemp: ev.isTemp,
							...(ev.prevCharacterId !== undefined ? { prevCharacterId: ev.prevCharacterId } : {}),
							...(ev.newCharacterId !== undefined ? { newCharacterId: ev.newCharacterId } : {}),
							...(swapWithStudentId !== undefined
								? { swapWithStudentId, swapWithSchoolStudentId }
								: {}),
							at: ev.at,
							by: viewer._id,
							...(ev.reversedAt !== undefined
								? { reversedAt: ev.reversedAt, reversedBy: viewer._id }
								: {})
						});
					}
				}
				const existing = await ctx.db
					.query('esl_classroom_sessions')
					.withIndex('by_class_date', (q) => q.eq('classId', klass._id).eq('date', rec.date))
					.first();
				const fields = {
					semesterId: args.semesterId,
					entries,
					...(groups !== undefined ? { groups } : {}),
					...(behaviorEvents !== undefined ? { behaviorEvents } : {}),
					...(redemptionEvents !== undefined ? { redemptionEvents } : {}),
					...(rec.attendanceTakenAt !== undefined
						? { attendanceTakenAt: rec.attendanceTakenAt }
						: {}),
					updatedAt: now,
					updatedBy: viewer._id
				};
				if (existing) {
					await ctx.db.patch(existing._id, fields);
					updatedCount += 1;
				} else {
					await ctx.db.insert('esl_classroom_sessions', {
						classId: klass._id,
						date: rec.date,
						...fields,
						...(args.e2eTag !== undefined ? { e2eTag: args.e2eTag } : {})
					});
					restoredCount += 1;
				}
				continue;
			}

			if (rec.table === 'esl_demerits') {
				const student = await resolveStudent(
					ctx,
					semester.year,
					klass.cohortId,
					rec.schoolStudentId
				);
				if (!student) {
					skip(`Demerit student not found (${rec.schoolStudentId}).`);
					continue;
				}
				const existingRows = await ctx.db
					.query('esl_demerits')
					.withIndex('by_class_semester_student', (q) =>
						q
							.eq('classId', klass._id)
							.eq('semesterId', args.semesterId)
							.eq('studentId', student._id)
					)
					.take(500);
				const consumedKey = rec.consumedDates.join(',');
				const existing = existingRows.find(
					(d) =>
						d.trigger === rec.trigger &&
						d.issuedAt === rec.issuedAt &&
						d.consumedDates.join(',') === consumedKey
				);
				if (existing) {
					await ctx.db.patch(existing._id, {
						...(rec.reasons !== undefined
							? { reasons: rec.reasons.map((reason) => ({ ...reason })) }
							: { reasons: undefined }),
						...(rec.incidentDate !== undefined
							? { incidentDate: rec.incidentDate }
							: { incidentDate: undefined }),
						...(rec.period !== undefined ? { period: rec.period } : { period: undefined }),
						...(rec.note !== undefined ? { note: rec.note } : { note: undefined }),
						...(rec.printStatus !== undefined
							? { printStatus: rec.printStatus }
							: { printStatus: undefined }),
						...(rec.printedAt !== undefined
							? { printedAt: rec.printedAt }
							: { printedAt: undefined }),
						...(rec.revokedAt !== undefined
							? { revokedAt: rec.revokedAt, revokedBy: viewer._id }
							: { revokedAt: undefined, revokedBy: undefined }),
						...(rec.revokeReason !== undefined
							? { revokeReason: rec.revokeReason }
							: { revokeReason: undefined })
					});
					updatedCount += 1;
				} else {
					await ctx.db.insert('esl_demerits', {
						classId: klass._id,
						semesterId: args.semesterId,
						studentId: student._id,
						schoolStudentId: rec.schoolStudentId,
						trigger: rec.trigger,
						kind: rec.kind,
						consumedDates: [...rec.consumedDates],
						issuedAt: rec.issuedAt,
						issuedBy: viewer._id,
						...(rec.reasons !== undefined
							? { reasons: rec.reasons.map((reason) => ({ ...reason })) }
							: {}),
						...(rec.incidentDate !== undefined ? { incidentDate: rec.incidentDate } : {}),
						...(rec.period !== undefined ? { period: rec.period } : {}),
						...(rec.note !== undefined ? { note: rec.note } : {}),
						...(rec.printStatus !== undefined ? { printStatus: rec.printStatus } : {}),
						...(rec.printedAt !== undefined ? { printedAt: rec.printedAt } : {}),
						...(rec.revokedAt !== undefined
							? { revokedAt: rec.revokedAt, revokedBy: viewer._id }
							: {}),
						...(rec.revokeReason !== undefined ? { revokeReason: rec.revokeReason } : {}),
						...(args.e2eTag !== undefined ? { e2eTag: args.e2eTag } : {})
					});
					restoredCount += 1;
				}
				continue;
			}

			if (rec.table === 'esl_communication_slips') {
				const student = await resolveStudent(
					ctx,
					semester.year,
					klass.cohortId,
					rec.schoolStudentId
				);
				if (!student) {
					skip(`White slip student not found (${rec.schoolStudentId}).`);
					continue;
				}
				const existingRows = await ctx.db
					.query('esl_communication_slips')
					.withIndex('by_class_semester_student', (q) =>
						q
							.eq('classId', klass._id)
							.eq('semesterId', args.semesterId)
							.eq('studentId', student._id)
					)
					.take(500);
				const existing = existingRows.find(
					(s) =>
						s.createdAt === rec.createdAt &&
						s.assignmentCode === rec.assignmentCode &&
						s.dueDate === rec.dueDate
				);
				if (existing) {
					await ctx.db.patch(existing._id, {
						assignmentEn: rec.assignmentEn,
						assignmentZh: rec.assignmentZh,
						statusCode: rec.statusCode,
						assignedDate: rec.assignedDate,
						lateDate: rec.lateDate,
						printStatus: rec.printStatus,
						...(rec.printedAt !== undefined
							? { printedAt: rec.printedAt }
							: { printedAt: undefined }),
						updatedAt: now,
						updatedBy: viewer._id
					});
					updatedCount += 1;
				} else {
					await ctx.db.insert('esl_communication_slips', {
						classId: klass._id,
						semesterId: args.semesterId,
						studentId: student._id,
						schoolStudentId: rec.schoolStudentId,
						assignmentCode: rec.assignmentCode,
						assignmentEn: rec.assignmentEn,
						assignmentZh: rec.assignmentZh,
						statusCode: rec.statusCode,
						assignedDate: rec.assignedDate,
						dueDate: rec.dueDate,
						lateDate: rec.lateDate,
						printStatus: rec.printStatus,
						...(rec.printedAt !== undefined ? { printedAt: rec.printedAt } : {}),
						createdAt: rec.createdAt,
						createdBy: viewer._id,
						updatedAt: now,
						updatedBy: viewer._id,
						...(args.e2eTag !== undefined ? { e2eTag: args.e2eTag } : {})
					});
					restoredCount += 1;
				}
				continue;
			}

			const rows: Doc<'esl_grades'>['rows'] = [];
			for (const row of rec.rows) {
				const student = await resolveStudent(
					ctx,
					semester.year,
					klass.cohortId,
					row.schoolStudentId
				);
				if (!student) continue;
				rows.push({
					studentId: student._id,
					schoolStudentId: row.schoolStudentId,
					scores: { ...row.scores }
				});
			}
			const existing = await ctx.db
				.query('esl_grades')
				.withIndex('by_class_semester_anchor', (q) =>
					q
						.eq('classId', klass._id)
						.eq('semesterId', args.semesterId)
						.eq('examAnchor', rec.examAnchor)
				)
				.first();
			if (existing) {
				await ctx.db.patch(existing._id, {
					scheme: rec.scheme,
					rows,
					updatedAt: now,
					updatedBy: viewer._id
				});
				updatedCount += 1;
			} else {
				await ctx.db.insert('esl_grades', {
					classId: klass._id,
					semesterId: args.semesterId,
					examAnchor: rec.examAnchor,
					scheme: rec.scheme,
					rows,
					updatedAt: now,
					updatedBy: viewer._id,
					...(args.e2eTag !== undefined ? { e2eTag: args.e2eTag } : {})
				});
				restoredCount += 1;
			}
		}

		return { restoredCount, updatedCount, skippedCount, skippedReasons };
	}
});
