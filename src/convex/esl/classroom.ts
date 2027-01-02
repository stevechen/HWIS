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
import { isValidEslDate, nextEslDate } from '../shared/esl_dates';
import {
	DEFAULT_CLASSROOM_SETTINGS,
	DEFAULT_CLASSROOM_VIEW_MODE,
	DEFAULT_SHORTCUT_CODES,
	MAX_BEHAVIOR_LABEL_LENGTH,
	MAX_CUSTOM_BEHAVIOR_POINTS,
	MAX_PRESET_BEHAVIOR_POINTS,
	MAX_REWARD_LABEL_LENGTH,
	MAX_REWARD_POINTS,
	MIN_CUSTOM_BEHAVIOR_POINTS,
	MIN_PRESET_BEHAVIOR_POINTS,
	MIN_REWARD_POINTS,
	RESERVED_SHORTCUT_CODES,
	classWindowForPeriod,
	cloneDefaultClassroomBehaviors,
	cloneDefaultClassroomRewards,
	computeProtectedSeatStudentIds,
	defaultCustomBehaviorLabel,
	defaultCustomRewardLabel,
	ensureSystemBehaviors,
	isChangeSeatsRewardId,
	isDefaultClassroomEntry,
	normalizeTeacherShortcuts,
	offenseForBehaviorId,
	resolveSemesterForDate,
	validateClassroomBehaviors,
	validateClassroomRewards,
	type ClassroomBehaviorPreset,
	type ClassroomRewardPreset
} from '../shared/esl_classroom';
import {
	assignMissingStudentCharacters,
	isValidClassroomCharacterId,
	rerollAllStudentCharacters,
	resolveCharacterAssignmentChange
} from '../shared/esl_classroom_characters';
import {
	buildTeacherDayRows,
	type ScheduleDayRow,
	type ScheduleEventInput,
	type ScheduleMeetingInput
} from '../shared/esl_schedule_join';
import { deriveEffectiveSemesterEnd } from '../shared/esl_events';
import { compareEslStudents, deriveHomeroom } from '../shared/esl_cohorts';
import {
	MAX_VIOLATION_NOTE_LENGTH,
	buildNoBookReason,
	buildNoHwReason,
	computeViolationSequenceNumbers,
	extractScheduledClassSlots,
	normalizeViolationReason,
	resolveViolationReasons,
	validateCustomViolationPresets,
	validateViolationReasons
} from '../shared/esl_violations';
import { eslPeriodTimes, type EslDay } from '../shared/esl_timetable';
import { displayStaffName } from '../shared/staff_name';

type Ctx = AuthenticatedQueryCtx | AuthenticatedMutationCtx;
async function requireAssignedTeacherOrEslAdmin(
	ctx: Ctx,
	classId: Id<'esl_classes'>,
	options: { allowArchived?: boolean } = {}
) {
	const viewer = ctx.user;
	const classRecord = await ctx.db.get(classId);
	if (!classRecord) throw new Error('Class not found');
	if (classRecord.status !== 'active' && !options.allowArchived)
		throw new Error('Archived classes are read-only.');
	if (classRecord.teacherId !== viewer._id && !isEslAdmin(viewer))
		throw new Error(
			'Forbidden: only the assigned teacher or an ESL admin can access this classroom.'
		);
	return { viewer, classRecord };
}

export const getSession = eslStaffQuery({
	args: { classId: v.id('esl_classes'), date: v.string() },
	handler: async (ctx, args) => {
		await requireAssignedTeacherOrEslAdmin(ctx, args.classId, { allowArchived: true });
		if (!isValidEslDate(args.date)) throw new Error('Date must be YYYY-MM-DD.');
		return await ctx.db
			.query('esl_classroom_sessions')
			.withIndex('by_class_date', (q) => q.eq('classId', args.classId).eq('date', args.date))
			.first();
	}
});

const attendanceValidator = v.union(
	v.literal('present'),
	v.literal('absent'),
	v.literal('late'),
	v.literal('excused_late')
);

const seatPlacementValidator = v.object({
	seatId: v.string(),
	studentId: v.id('esl_students'),
	x: v.number(),
	y: v.number()
});

const groupKindValidator = v.union(v.literal('pairs'), v.literal('n_groups'), v.literal('size_k'));

const groupTeamValidator = v.object({
	id: v.string(),
	name: v.string(),
	color: v.string(),
	studentIds: v.array(v.id('esl_students'))
});

const MAX_GROUP_PRESET_NAME_LENGTH = 80;

function validateGroupSeatsForCohort(
	cohortStudentIds: ReadonlySet<Id<'esl_students'>>,
	seats: readonly { seatId: string; studentId: Id<'esl_students'>; x: number; y: number }[]
) {
	const seenStudents = new Set<Id<'esl_students'>>();
	const seenCoords = new Set<string>();
	for (const seat of seats) {
		if (!cohortStudentIds.has(seat.studentId)) {
			throw new Error('All seated students must belong to this class cohort.');
		}
		if (seenStudents.has(seat.studentId)) {
			throw new Error('A student cannot occupy more than one seat.');
		}
		seenStudents.add(seat.studentId);
		if (!Number.isInteger(seat.x) || !Number.isInteger(seat.y) || seat.x < 0 || seat.y < 0) {
			throw new Error('Seat coordinates must be non-negative integers.');
		}
		const key = `${seat.x},${seat.y}`;
		if (seenCoords.has(key)) {
			throw new Error('Two students cannot occupy the same seat.');
		}
		seenCoords.add(key);
	}
}

export const saveSessionGroups = eslStaffMutation({
	args: {
		classId: v.id('esl_classes'),
		semesterId: v.id('esl_semesters'),
		date: v.string(),
		kind: groupKindValidator,
		teams: v.array(groupTeamValidator),
		seats: v.optional(v.array(seatPlacementValidator)),
		e2eTag: v.optional(v.string())
	},
	handler: async (ctx, args) => {
		const { viewer, classRecord } = await requireAssignedTeacherOrEslAdmin(ctx, args.classId);
		if (!isValidEslDate(args.date)) throw new Error('Date must be YYYY-MM-DD.');
		const students = await ctx.db
			.query('esl_students')
			.withIndex('by_cohortId', (q) => q.eq('cohortId', classRecord.cohortId))
			.take(1000);
		const cohortStudentIds = new Set(students.map((s) => s._id));
		if (args.teams.some((team) => team.studentIds.some((id) => !cohortStudentIds.has(id))))
			throw new Error('All grouped students must belong to this class cohort.');
		if (args.seats) {
			validateGroupSeatsForCohort(cohortStudentIds, args.seats);
		}
		const existing = await ctx.db
			.query('esl_classroom_sessions')
			.withIndex('by_class_date', (q) => q.eq('classId', args.classId).eq('date', args.date))
			.first();
		const groups = {
			kind: args.kind,
			teams: args.teams,
			...(args.seats !== undefined ? { seats: args.seats } : {})
		};
		const now = Date.now();
		if (existing)
			await ctx.db.patch(existing._id, {
				groups,
				updatedAt: now,
				updatedBy: viewer._id
			});
		else
			await ctx.db.insert('esl_classroom_sessions', {
				classId: args.classId,
				semesterId: args.semesterId,
				date: args.date,
				entries: [],
				groups,
				updatedAt: now,
				updatedBy: viewer._id,
				...(args.e2eTag ? { e2eTag: args.e2eTag } : {})
			});
	}
});

export const listGroupPresets = eslStaffQuery({
	args: { classId: v.id('esl_classes') },
	handler: async (ctx, args) => {
		await requireAssignedTeacherOrEslAdmin(ctx, args.classId, { allowArchived: true });
		const presets = await ctx.db
			.query('esl_group_presets')
			.withIndex('by_classId', (q) => q.eq('classId', args.classId))
			.take(100);
		return presets.sort((a, b) => b.updatedAt - a.updatedAt);
	}
});

export const saveGroupPreset = eslStaffMutation({
	args: {
		classId: v.id('esl_classes'),
		presetId: v.optional(v.id('esl_group_presets')),
		name: v.string(),
		kind: groupKindValidator,
		teams: v.array(groupTeamValidator),
		seats: v.optional(v.array(seatPlacementValidator)),
		e2eTag: v.optional(v.string())
	},
	handler: async (ctx, args) => {
		const { viewer, classRecord } = await requireAssignedTeacherOrEslAdmin(ctx, args.classId);
		const name = args.name.trim();
		if (!name || name.length > MAX_GROUP_PRESET_NAME_LENGTH) {
			throw new Error(
				`Group preset name must be between 1 and ${MAX_GROUP_PRESET_NAME_LENGTH} characters.`
			);
		}
		const students = await ctx.db
			.query('esl_students')
			.withIndex('by_cohortId', (q) => q.eq('cohortId', classRecord.cohortId))
			.take(1000);
		const cohortStudentIds = new Set(students.map((s) => s._id));
		if (args.teams.some((team) => team.studentIds.some((id) => !cohortStudentIds.has(id)))) {
			throw new Error('All grouped students must belong to this class cohort.');
		}
		if (args.seats) {
			validateGroupSeatsForCohort(cohortStudentIds, args.seats);
		}
		const now = Date.now();
		if (args.presetId) {
			const existing = await ctx.db.get(args.presetId);
			if (!existing || existing.classId !== args.classId) {
				throw new Error('Group preset not found.');
			}
			await ctx.db.patch(existing._id, {
				name,
				kind: args.kind,
				teams: args.teams,
				seats: args.seats,
				updatedBy: viewer._id,
				updatedAt: now,
				...(args.e2eTag === undefined ? {} : { e2eTag: args.e2eTag })
			});
			return existing._id;
		}
		return await ctx.db.insert('esl_group_presets', {
			classId: args.classId,
			name,
			kind: args.kind,
			teams: args.teams,
			...(args.seats !== undefined ? { seats: args.seats } : {}),
			createdBy: viewer._id,
			updatedBy: viewer._id,
			createdAt: now,
			updatedAt: now,
			...(args.e2eTag === undefined ? {} : { e2eTag: args.e2eTag })
		});
	}
});

export const renameGroupPreset = eslStaffMutation({
	args: {
		presetId: v.id('esl_group_presets'),
		name: v.string()
	},
	handler: async (ctx, args) => {
		const existing = await ctx.db.get(args.presetId);
		if (!existing) throw new Error('Group preset not found.');
		const { viewer } = await requireAssignedTeacherOrEslAdmin(ctx, existing.classId);
		const name = args.name.trim();
		if (!name || name.length > MAX_GROUP_PRESET_NAME_LENGTH) {
			throw new Error(
				`Group preset name must be between 1 and ${MAX_GROUP_PRESET_NAME_LENGTH} characters.`
			);
		}
		await ctx.db.patch(existing._id, {
			name,
			updatedBy: viewer._id,
			updatedAt: Date.now()
		});
		return existing._id;
	}
});

export const deleteGroupPreset = eslStaffMutation({
	args: { presetId: v.id('esl_group_presets') },
	handler: async (ctx, args) => {
		const existing = await ctx.db.get(args.presetId);
		if (!existing) throw new Error('Group preset not found.');
		await requireAssignedTeacherOrEslAdmin(ctx, existing.classId);
		await ctx.db.delete(existing._id);
		return null;
	}
});

export const clearSessionGroups = eslStaffMutation({
	args: { classId: v.id('esl_classes'), date: v.string() },
	handler: async (ctx, args) => {
		const { viewer } = await requireAssignedTeacherOrEslAdmin(ctx, args.classId);
		if (!isValidEslDate(args.date)) throw new Error('Date must be YYYY-MM-DD.');
		const existing = await ctx.db
			.query('esl_classroom_sessions')
			.withIndex('by_class_date', (q) => q.eq('classId', args.classId).eq('date', args.date))
			.first();
		if (existing)
			await ctx.db.patch(existing._id, {
				groups: undefined,
				updatedAt: Date.now(),
				updatedBy: viewer._id
			});
	}
});
const behaviorPolarityValidator = v.union(v.literal('positive'), v.literal('negative'));

const behaviorPresetValidator = v.object({
	id: v.string(),
	polarity: behaviorPolarityValidator,
	label: v.string(),
	points: v.number(),
	shortcutCode: v.string()
});

const rewardPresetValidator = v.object({
	id: v.string(),
	label: v.string(),
	points: v.number(),
	shortcutCode: v.string()
});

function adjustStudentPoints(
	entry: Doc<'esl_classroom_sessions'>['entries'][number],
	polarity: 'positive' | 'negative',
	delta: number
) {
	if (polarity === 'positive') {
		const next = Math.max(0, (entry.plus ?? 0) + delta);
		if (next === 0) delete entry.plus;
		else entry.plus = next;
	} else {
		const next = Math.max(0, (entry.minus ?? 0) + delta);
		if (next === 0) delete entry.minus;
		else entry.minus = next;
	}
}

function adjustStudentRedeemed(
	entry: Doc<'esl_classroom_sessions'>['entries'][number],
	delta: number
) {
	const next = Math.max(0, (entry.redeemed ?? 0) + delta);
	if (next === 0) delete entry.redeemed;
	else entry.redeemed = next;
}

async function revertCharacterRedemptionIfApplicable(
	ctx: MutationCtx,
	classId: Id<'esl_classes'>,
	studentId: Id<'esl_students'>,
	prevCharacterId: string | undefined,
	newCharacterId: string | undefined,
	viewerId: Id<'users'>,
	now: number
) {
	if (!newCharacterId) return;
	const settings = await ctx.db
		.query('esl_classroom_settings')
		.withIndex('by_classId', (q) => q.eq('classId', classId))
		.first();
	if (!settings?.studentCharacters) return;
	if (settings.studentCharacters[studentId] !== newCharacterId) return;
	const nextCharacters: Record<string, string> = { ...settings.studentCharacters };
	if (prevCharacterId && isValidClassroomCharacterId(prevCharacterId)) {
		nextCharacters[studentId] = prevCharacterId;
	} else {
		delete nextCharacters[studentId];
	}
	await ctx.db.patch(settings._id, {
		studentCharacters: nextCharacters,
		updatedAt: now,
		updatedBy: viewerId
	});
}

export const getSettings = eslStaffQuery({
	args: { classId: v.id('esl_classes') },
	handler: async (ctx, args) => {
		await requireAssignedTeacherOrEslAdmin(ctx, args.classId, { allowArchived: true });
		const saved = await ctx.db
			.query('esl_classroom_settings')
			.withIndex('by_classId', (q) => q.eq('classId', args.classId))
			.first();
		return {
			...DEFAULT_CLASSROOM_SETTINGS,
			...saved,
			behaviors: ensureSystemBehaviors(saved?.behaviors ?? cloneDefaultClassroomBehaviors()),
			hasCustomBehaviors: saved?.behaviors !== undefined,
			doubleTapBehaviorId: saved?.doubleTapBehaviorId ?? null,
			rewards: saved?.rewards ?? cloneDefaultClassroomRewards(),
			hasCustomRewards: saved?.rewards !== undefined,
			studentCharacters: saved?.studentCharacters ?? {}
		};
	}
});

export const saveClassRewards = eslStaffMutation({
	args: {
		classId: v.id('esl_classes'),
		rewards: v.union(v.array(rewardPresetValidator), v.null()),
		e2eTag: v.optional(v.string())
	},
	handler: async (ctx, args) => {
		const { viewer } = await requireAssignedTeacherOrEslAdmin(ctx, args.classId);
		const existing = await ctx.db
			.query('esl_classroom_settings')
			.withIndex('by_classId', (q) => q.eq('classId', args.classId))
			.first();
		const now = Date.now();
		if (args.rewards === null) {
			if (existing) {
				await ctx.db.patch(existing._id, {
					rewards: undefined,
					updatedAt: now,
					updatedBy: viewer._id,
					...(args.e2eTag === undefined ? {} : { e2eTag: args.e2eTag })
				});
			}
			return null;
		}
		const normalized: ClassroomRewardPreset[] = args.rewards.map((preset) => ({
			id: preset.id.trim(),
			label: preset.label.trim(),
			points: preset.points,
			shortcutCode: preset.shortcutCode.trim()
		}));
		const validationError = validateClassroomRewards(normalized);
		if (validationError) throw new Error(validationError);
		if (existing) {
			await ctx.db.patch(existing._id, {
				rewards: normalized,
				updatedAt: now,
				updatedBy: viewer._id,
				...(args.e2eTag === undefined ? {} : { e2eTag: args.e2eTag })
			});
		} else {
			await ctx.db.insert('esl_classroom_settings', {
				classId: args.classId,
				...DEFAULT_CLASSROOM_SETTINGS,
				rewards: normalized,
				updatedAt: now,
				updatedBy: viewer._id,
				...(args.e2eTag === undefined ? {} : { e2eTag: args.e2eTag })
			});
		}
		return null;
	}
});

export const copyClassRewards = eslStaffMutation({
	args: {
		sourceClassId: v.id('esl_classes'),
		targetClassIds: v.array(v.id('esl_classes')),
		e2eTag: v.optional(v.string())
	},
	handler: async (ctx, args) => {
		const { viewer, classRecord: sourceClass } = await requireAssignedTeacherOrEslAdmin(
			ctx,
			args.sourceClassId,
			{ allowArchived: true }
		);
		if (!sourceClass.teacherId) {
			throw new Error('Rewards can only be copied between classes assigned to the same teacher.');
		}
		const uniqueTargets = [...new Set(args.targetClassIds)].filter(
			(targetId) => targetId !== args.sourceClassId
		);
		for (const targetId of uniqueTargets) {
			const { classRecord: targetClass } = await requireAssignedTeacherOrEslAdmin(ctx, targetId);
			if (targetClass.teacherId !== sourceClass.teacherId) {
				throw new Error('Rewards can only be copied between classes assigned to the same teacher.');
			}
		}
		const sourceSettings = await ctx.db
			.query('esl_classroom_settings')
			.withIndex('by_classId', (q) => q.eq('classId', args.sourceClassId))
			.first();
		const sourceRewards = sourceSettings?.rewards;
		const now = Date.now();
		for (const targetId of uniqueTargets) {
			const existing = await ctx.db
				.query('esl_classroom_settings')
				.withIndex('by_classId', (q) => q.eq('classId', targetId))
				.first();
			const cloned = sourceRewards ? sourceRewards.map((preset) => ({ ...preset })) : undefined;
			if (existing) {
				await ctx.db.patch(existing._id, {
					rewards: cloned,
					updatedAt: now,
					updatedBy: viewer._id,
					...(args.e2eTag === undefined ? {} : { e2eTag: args.e2eTag })
				});
			} else if (cloned !== undefined) {
				await ctx.db.insert('esl_classroom_settings', {
					classId: targetId,
					...DEFAULT_CLASSROOM_SETTINGS,
					rewards: cloned,
					updatedAt: now,
					updatedBy: viewer._id,
					...(args.e2eTag === undefined ? {} : { e2eTag: args.e2eTag })
				});
			}
		}
		return { copiedCount: uniqueTargets.length };
	}
});

export const saveClassBehaviors = eslStaffMutation({
	args: {
		classId: v.id('esl_classes'),
		behaviors: v.union(v.array(behaviorPresetValidator), v.null()),
		doubleTapBehaviorId: v.optional(v.union(v.string(), v.null())),
		e2eTag: v.optional(v.string())
	},
	handler: async (ctx, args) => {
		const { viewer } = await requireAssignedTeacherOrEslAdmin(ctx, args.classId);
		const existing = await ctx.db
			.query('esl_classroom_settings')
			.withIndex('by_classId', (q) => q.eq('classId', args.classId))
			.first();
		const now = Date.now();
		if (args.behaviors === null) {
			const defaults = cloneDefaultClassroomBehaviors();
			let nextDoubleTapId: string | undefined;
			if (args.doubleTapBehaviorId === null) {
				nextDoubleTapId = undefined;
			} else if (typeof args.doubleTapBehaviorId === 'string') {
				const trimmed = args.doubleTapBehaviorId.trim();
				if (trimmed && !defaults.some((preset) => preset.id === trimmed)) {
					throw new Error('Double-tap behavior must match one of the configured behaviors.');
				}
				nextDoubleTapId = trimmed || undefined;
			} else {
				nextDoubleTapId =
					existing?.doubleTapBehaviorId &&
					defaults.some((preset) => preset.id === existing.doubleTapBehaviorId)
						? existing.doubleTapBehaviorId
						: undefined;
			}
			if (existing) {
				await ctx.db.patch(existing._id, {
					behaviors: undefined,
					doubleTapBehaviorId: nextDoubleTapId,
					updatedAt: now,
					updatedBy: viewer._id,
					...(args.e2eTag === undefined ? {} : { e2eTag: args.e2eTag })
				});
			} else if (nextDoubleTapId !== undefined) {
				await ctx.db.insert('esl_classroom_settings', {
					classId: args.classId,
					...DEFAULT_CLASSROOM_SETTINGS,
					doubleTapBehaviorId: nextDoubleTapId,
					updatedAt: now,
					updatedBy: viewer._id,
					...(args.e2eTag === undefined ? {} : { e2eTag: args.e2eTag })
				});
			}
			return null;
		}
		const normalized: ClassroomBehaviorPreset[] = args.behaviors.map((preset) => ({
			id: preset.id.trim(),
			polarity: preset.polarity,
			label: preset.label.trim(),
			points: preset.points,
			shortcutCode: preset.shortcutCode.trim()
		}));
		const validationError = validateClassroomBehaviors(normalized);
		if (validationError) throw new Error(validationError);
		let nextDoubleTapId: string | undefined;
		if (args.doubleTapBehaviorId === null) {
			nextDoubleTapId = undefined;
		} else if (typeof args.doubleTapBehaviorId === 'string') {
			const trimmed = args.doubleTapBehaviorId.trim();
			if (trimmed && !normalized.some((preset) => preset.id === trimmed)) {
				throw new Error('Double-tap behavior must match one of the configured behaviors.');
			}
			nextDoubleTapId = trimmed || undefined;
		} else {
			nextDoubleTapId =
				existing?.doubleTapBehaviorId &&
				normalized.some((preset) => preset.id === existing.doubleTapBehaviorId)
					? existing.doubleTapBehaviorId
					: undefined;
		}
		if (existing) {
			await ctx.db.patch(existing._id, {
				behaviors: normalized,
				doubleTapBehaviorId: nextDoubleTapId,
				updatedAt: now,
				updatedBy: viewer._id,
				...(args.e2eTag === undefined ? {} : { e2eTag: args.e2eTag })
			});
		} else {
			await ctx.db.insert('esl_classroom_settings', {
				classId: args.classId,
				...DEFAULT_CLASSROOM_SETTINGS,
				behaviors: normalized,
				doubleTapBehaviorId: nextDoubleTapId,
				updatedAt: now,
				updatedBy: viewer._id,
				...(args.e2eTag === undefined ? {} : { e2eTag: args.e2eTag })
			});
		}
		return null;
	}
});

export const saveDoubleTapBehavior = eslStaffMutation({
	args: {
		classId: v.id('esl_classes'),
		behaviorId: v.union(v.string(), v.null()),
		e2eTag: v.optional(v.string())
	},
	handler: async (ctx, args) => {
		const { viewer } = await requireAssignedTeacherOrEslAdmin(ctx, args.classId);
		const existing = await ctx.db
			.query('esl_classroom_settings')
			.withIndex('by_classId', (q) => q.eq('classId', args.classId))
			.first();
		const availableBehaviors = ensureSystemBehaviors(
			existing?.behaviors ?? cloneDefaultClassroomBehaviors()
		);
		const trimmed = args.behaviorId === null ? null : args.behaviorId.trim();
		if (trimmed !== null && !availableBehaviors.some((preset) => preset.id === trimmed)) {
			throw new Error('Double-tap behavior must match one of the configured behaviors.');
		}
		const nextValue = trimmed === null ? undefined : trimmed;
		const now = Date.now();
		if (existing) {
			await ctx.db.patch(existing._id, {
				doubleTapBehaviorId: nextValue,
				updatedAt: now,
				updatedBy: viewer._id,
				...(args.e2eTag === undefined ? {} : { e2eTag: args.e2eTag })
			});
		} else if (nextValue !== undefined) {
			await ctx.db.insert('esl_classroom_settings', {
				classId: args.classId,
				...DEFAULT_CLASSROOM_SETTINGS,
				doubleTapBehaviorId: nextValue,
				updatedAt: now,
				updatedBy: viewer._id,
				...(args.e2eTag === undefined ? {} : { e2eTag: args.e2eTag })
			});
		}
		return null;
	}
});

export const copyClassBehaviors = eslStaffMutation({
	args: {
		sourceClassId: v.id('esl_classes'),
		targetClassIds: v.array(v.id('esl_classes')),
		e2eTag: v.optional(v.string())
	},
	handler: async (ctx, args) => {
		const { viewer, classRecord: sourceClass } = await requireAssignedTeacherOrEslAdmin(
			ctx,
			args.sourceClassId,
			{ allowArchived: true }
		);
		if (!sourceClass.teacherId) {
			throw new Error('Behaviors can only be copied between classes assigned to the same teacher.');
		}
		const uniqueTargets = [...new Set(args.targetClassIds)].filter(
			(targetId) => targetId !== args.sourceClassId
		);
		for (const targetId of uniqueTargets) {
			const { classRecord: targetClass } = await requireAssignedTeacherOrEslAdmin(ctx, targetId);
			if (targetClass.teacherId !== sourceClass.teacherId) {
				throw new Error(
					'Behaviors can only be copied between classes assigned to the same teacher.'
				);
			}
		}
		const sourceSettings = await ctx.db
			.query('esl_classroom_settings')
			.withIndex('by_classId', (q) => q.eq('classId', args.sourceClassId))
			.first();
		const sourceBehaviors = sourceSettings?.behaviors;
		const sourceDoubleTapId = sourceSettings?.doubleTapBehaviorId;
		const now = Date.now();
		for (const targetId of uniqueTargets) {
			const existing = await ctx.db
				.query('esl_classroom_settings')
				.withIndex('by_classId', (q) => q.eq('classId', targetId))
				.first();
			const cloned = sourceBehaviors ? sourceBehaviors.map((preset) => ({ ...preset })) : undefined;
			if (existing) {
				await ctx.db.patch(existing._id, {
					behaviors: cloned,
					doubleTapBehaviorId: sourceDoubleTapId,
					updatedAt: now,
					updatedBy: viewer._id,
					...(args.e2eTag === undefined ? {} : { e2eTag: args.e2eTag })
				});
			} else if (cloned !== undefined || sourceDoubleTapId !== undefined) {
				await ctx.db.insert('esl_classroom_settings', {
					classId: targetId,
					...DEFAULT_CLASSROOM_SETTINGS,
					behaviors: cloned,
					doubleTapBehaviorId: sourceDoubleTapId,
					updatedAt: now,
					updatedBy: viewer._id,
					...(args.e2eTag === undefined ? {} : { e2eTag: args.e2eTag })
				});
			}
		}
		return { copiedCount: uniqueTargets.length };
	}
});

export const listClassBehaviorSets = eslStaffQuery({
	args: {
		classId: v.id('esl_classes'),
		includeArchived: v.optional(v.boolean())
	},
	handler: async (ctx, args) => {
		const { viewer, classRecord } = await requireAssignedTeacherOrEslAdmin(ctx, args.classId, {
			allowArchived: true
		});
		const assignedTeacherId = classRecord.teacherId;
		if (!assignedTeacherId) {
			return { classes: [] };
		}
		const includeArchived = args.includeArchived ?? false;
		const rawClasses = await ctx.db
			.query('esl_classes')
			.withIndex('by_teacherId', (q) => q.eq('teacherId', assignedTeacherId))
			.take(200);
		const filtered = includeArchived
			? rawClasses
			: rawClasses.filter((cls) => cls.status === 'active');

		const uniqueCohortIds = [...new Set(filtered.map((cls) => cls.cohortId))];
		const [cohorts, settingsDocs] = await Promise.all([
			Promise.all(uniqueCohortIds.map((cohortId) => ctx.db.get(cohortId))),
			Promise.all(
				filtered.map((cls) =>
					ctx.db
						.query('esl_classroom_settings')
						.withIndex('by_classId', (q) => q.eq('classId', cls._id))
						.first()
				)
			)
		]);
		const cohortById = new Map<Id<'esl_cohorts'>, Doc<'esl_cohorts'>>();
		uniqueCohortIds.forEach((id, idx) => {
			const doc = cohorts[idx];
			if (doc) cohortById.set(id, doc);
		});

		const classes = filtered
			.map((cls, idx) => {
				const cohort = cohortById.get(cls.cohortId);
				if (!includeArchived && cohort && cohort.status !== 'active') return null;
				const saved = settingsDocs[idx];
				return {
					classId: cls._id,
					name: cls.name,
					type: cls.type,
					cohortYear: cohort?.year ?? '',
					status: cls.status,
					canEditTarget:
						cls.status === 'active' && (cls.teacherId === viewer._id || isEslAdmin(viewer)),
					hasCustomBehaviors: saved?.behaviors !== undefined,
					behaviors: ensureSystemBehaviors(saved?.behaviors ?? cloneDefaultClassroomBehaviors()),
					doubleTapBehaviorId: saved?.doubleTapBehaviorId ?? null,
					hasCustomRewards: saved?.rewards !== undefined,
					rewards: saved?.rewards ?? cloneDefaultClassroomRewards()
				};
			})
			.filter((item): item is NonNullable<typeof item> => item !== null)
			.sort((a, b) => {
				if (a.status !== b.status) return a.status === 'active' ? -1 : 1;
				const yearCmp = b.cohortYear.localeCompare(a.cohortYear);
				if (yearCmp !== 0) return yearCmp;
				return a.name.localeCompare(b.name);
			});

		return { classes };
	}
});
export const listDemerits = eslStaffQuery({
	args: { classId: v.id('esl_classes'), semesterId: v.id('esl_semesters') },
	handler: async (ctx, args) => {
		await requireAssignedTeacherOrEslAdmin(ctx, args.classId, { allowArchived: true });
		return (
			await ctx.db
				.query('esl_demerits')
				.withIndex('by_class_semester', (q) =>
					q.eq('classId', args.classId).eq('semesterId', args.semesterId)
				)
				.take(500)
		).sort((a, b) => b.issuedAt - a.issuedAt);
	}
});
export const getTeacherPreferences = eslStaffQuery({
	args: {},
	handler: async (ctx) => {
		const viewer = ctx.user;
		const doc = await ctx.db
			.query('esl_teacher_preferences')
			.withIndex('by_userId', (q) => q.eq('userId', viewer._id))
			.first();
		return {
			shortcuts: normalizeTeacherShortcuts(doc?.shortcuts),
			classroomViewMode: doc?.classroomViewMode ?? DEFAULT_CLASSROOM_VIEW_MODE,
			customViolationReasons: doc?.customViolationReasons ?? []
		};
	}
});

const violationReasonValidator = v.object({
	code: v.optional(v.string()),
	en: v.string(),
	zh: v.optional(v.string())
});

const customViolationReasonValidator = v.object({
	id: v.string(),
	en: v.string(),
	zh: v.optional(v.string())
});

export const saveCustomViolationReasons = eslStaffMutation({
	args: {
		customViolationReasons: v.array(customViolationReasonValidator),
		e2eTag: v.optional(v.string())
	},
	handler: async (ctx, args) => {
		const viewer = ctx.user;
		const normalized = args.customViolationReasons.map((preset) => {
			const id = preset.id.trim();
			const en = preset.en.trim();
			const zh = preset.zh?.trim();
			return { id, en, ...(zh ? { zh } : {}) };
		});
		const validationError = validateCustomViolationPresets(normalized);
		if (validationError) throw new Error(validationError);

		const existing = await ctx.db
			.query('esl_teacher_preferences')
			.withIndex('by_userId', (q) => q.eq('userId', viewer._id))
			.first();
		const now = Date.now();
		if (existing) {
			await ctx.db.patch(existing._id, {
				customViolationReasons: normalized,
				updatedAt: now,
				...(args.e2eTag === undefined ? {} : { e2eTag: args.e2eTag })
			});
		} else {
			await ctx.db.insert('esl_teacher_preferences', {
				userId: viewer._id,
				shortcuts: normalizeTeacherShortcuts(undefined),
				customViolationReasons: normalized,
				updatedAt: now,
				...(args.e2eTag === undefined ? {} : { e2eTag: args.e2eTag })
			});
		}
		return normalized;
	}
});

export const saveClassroomViewMode = eslStaffMutation({
	args: {
		classroomViewMode: v.union(v.literal('3d'), v.literal('grid')),
		e2eTag: v.optional(v.string())
	},
	handler: async (ctx, args) => {
		const viewer = ctx.user;
		const existing = await ctx.db
			.query('esl_teacher_preferences')
			.withIndex('by_userId', (q) => q.eq('userId', viewer._id))
			.first();
		const now = Date.now();
		if (existing) {
			await ctx.db.patch(existing._id, {
				classroomViewMode: args.classroomViewMode,
				updatedAt: now,
				...(args.e2eTag === undefined ? {} : { e2eTag: args.e2eTag })
			});
		} else {
			await ctx.db.insert('esl_teacher_preferences', {
				userId: viewer._id,
				shortcuts: normalizeTeacherShortcuts(undefined),
				classroomViewMode: args.classroomViewMode,
				updatedAt: now,
				...(args.e2eTag === undefined ? {} : { e2eTag: args.e2eTag })
			});
		}
		return null;
	}
});

export const ensureStudentCharacters = eslStaffMutation({
	args: {
		classId: v.id('esl_classes'),
		e2eTag: v.optional(v.string())
	},
	handler: async (ctx, args) => {
		const { viewer, classRecord } = await requireAssignedTeacherOrEslAdmin(ctx, args.classId);
		const students = await ctx.db
			.query('esl_students')
			.withIndex('by_cohortId', (q) => q.eq('cohortId', classRecord.cohortId))
			.take(500);
		const activeIds = students.filter((s) => s.status === 'active').map((s) => s._id);
		const existingSettings = await ctx.db
			.query('esl_classroom_settings')
			.withIndex('by_classId', (q) => q.eq('classId', args.classId))
			.first();
		const { next, changed } = assignMissingStudentCharacters({
			studentIds: activeIds,
			existing: existingSettings?.studentCharacters ?? {}
		});
		if (changed) {
			const now = Date.now();
			if (existingSettings) {
				await ctx.db.patch(existingSettings._id, {
					studentCharacters: next,
					updatedAt: now,
					updatedBy: viewer._id,
					...(args.e2eTag === undefined ? {} : { e2eTag: args.e2eTag })
				});
			} else {
				await ctx.db.insert('esl_classroom_settings', {
					classId: args.classId,
					...DEFAULT_CLASSROOM_SETTINGS,
					studentCharacters: next,
					updatedAt: now,
					updatedBy: viewer._id,
					...(args.e2eTag === undefined ? {} : { e2eTag: args.e2eTag })
				});
			}
		}
		return { studentCharacters: next, changed };
	}
});

export const setStudentCharacter = eslStaffMutation({
	args: {
		classId: v.id('esl_classes'),
		studentId: v.id('esl_students'),
		characterId: v.string(),
		allowSwap: v.optional(v.boolean()),
		e2eTag: v.optional(v.string())
	},
	handler: async (ctx, args) => {
		const { viewer, classRecord } = await requireAssignedTeacherOrEslAdmin(ctx, args.classId);
		const students = await ctx.db
			.query('esl_students')
			.withIndex('by_cohortId', (q) => q.eq('cohortId', classRecord.cohortId))
			.take(500);
		const student = students.find((s) => s._id === args.studentId);
		if (!student) {
			throw new Error('Student does not belong to this cohort.');
		}
		const activeIds = students.filter((s) => s.status === 'active').map((s) => s._id);
		const existingSettings = await ctx.db
			.query('esl_classroom_settings')
			.withIndex('by_classId', (q) => q.eq('classId', args.classId))
			.first();
		const result = resolveCharacterAssignmentChange({
			existing: existingSettings?.studentCharacters ?? {},
			activeStudentIds: activeIds,
			studentId: args.studentId,
			characterId: args.characterId,
			mode: args.allowSwap ? 'allow_swap' : 'strict_unique'
		});
		if (!result.ok) {
			throw new Error(result.error);
		}
		const now = Date.now();
		if (existingSettings) {
			await ctx.db.patch(existingSettings._id, {
				studentCharacters: result.next,
				updatedAt: now,
				updatedBy: viewer._id,
				...(args.e2eTag === undefined ? {} : { e2eTag: args.e2eTag })
			});
		} else {
			await ctx.db.insert('esl_classroom_settings', {
				classId: args.classId,
				...DEFAULT_CLASSROOM_SETTINGS,
				studentCharacters: result.next,
				updatedAt: now,
				updatedBy: viewer._id,
				...(args.e2eTag === undefined ? {} : { e2eTag: args.e2eTag })
			});
		}
		return {
			studentCharacters: result.next,
			swappedWithStudentId: result.swappedWithStudentId as Id<'esl_students'> | null
		};
	}
});

export const rerollClassCharacters = eslStaffMutation({
	args: {
		classId: v.id('esl_classes'),
		e2eTag: v.optional(v.string())
	},
	handler: async (ctx, args) => {
		const { viewer, classRecord } = await requireAssignedTeacherOrEslAdmin(ctx, args.classId);
		const students = await ctx.db
			.query('esl_students')
			.withIndex('by_cohortId', (q) => q.eq('cohortId', classRecord.cohortId))
			.take(500);
		const activeIds = students.filter((s) => s.status === 'active').map((s) => s._id);
		const next = rerollAllStudentCharacters({ studentIds: activeIds });
		const existingSettings = await ctx.db
			.query('esl_classroom_settings')
			.withIndex('by_classId', (q) => q.eq('classId', args.classId))
			.first();
		const now = Date.now();
		if (existingSettings) {
			await ctx.db.patch(existingSettings._id, {
				studentCharacters: next,
				updatedAt: now,
				updatedBy: viewer._id,
				...(args.e2eTag === undefined ? {} : { e2eTag: args.e2eTag })
			});
		} else {
			await ctx.db.insert('esl_classroom_settings', {
				classId: args.classId,
				...DEFAULT_CLASSROOM_SETTINGS,
				studentCharacters: next,
				updatedAt: now,
				updatedBy: viewer._id,
				...(args.e2eTag === undefined ? {} : { e2eTag: args.e2eTag })
			});
		}
		return { studentCharacters: next };
	}
});
export const getSemesterBalances = eslStaffQuery({
	args: { classId: v.id('esl_classes'), semesterId: v.id('esl_semesters') },
	handler: async (ctx, args) => {
		await requireAssignedTeacherOrEslAdmin(ctx, args.classId, { allowArchived: true });
		const sessions = await ctx.db
			.query('esl_classroom_sessions')
			.withIndex('by_class_semester_date', (q) =>
				q.eq('classId', args.classId).eq('semesterId', args.semesterId)
			)
			.take(500);
		const balances: Record<string, { earned: number; redeemed: number; spendable: number }> = {};
		for (const session of sessions) {
			for (const entry of session.entries) {
				const earnedDelta = (entry.plus ?? 0) + (entry.game ?? 0) - (entry.minus ?? 0);
				const redeemedDelta = entry.redeemed ?? 0;
				if (earnedDelta === 0 && redeemedDelta === 0) continue;
				const current = (balances[entry.studentId] ??= {
					earned: 0,
					redeemed: 0,
					spendable: 0
				});
				current.earned += earnedDelta;
				current.redeemed += redeemedDelta;
				current.spendable = current.earned - current.redeemed;
			}
		}
		return balances;
	}
});
export const saveRollCall = eslStaffMutation({
	args: {
		classId: v.id('esl_classes'),
		semesterId: v.id('esl_semesters'),
		date: v.string(),
		opId: v.string(),
		updates: v.array(
			v.object({
				studentId: v.id('esl_students'),
				att: attendanceValidator,
				lateAt: v.optional(v.number())
			})
		),
		e2eTag: v.optional(v.string())
	},
	handler: async (ctx, args) => {
		const { viewer, classRecord } = await requireAssignedTeacherOrEslAdmin(ctx, args.classId);
		if (!isValidEslDate(args.date)) throw new Error('Date must be YYYY-MM-DD.');
		const existing = await ctx.db
			.query('esl_classroom_sessions')
			.withIndex('by_class_date', (q) => q.eq('classId', args.classId).eq('date', args.date))
			.first();
		if (existing?.recentOps?.some((o) => o.opId === args.opId)) {
			return { sessionId: existing._id, applied: false };
		}
		const students = await ctx.db
			.query('esl_students')
			.withIndex('by_cohortId', (q) => q.eq('cohortId', classRecord.cohortId))
			.take(500);
		const studentById = new Map(students.map((s) => [s._id, s]));
		const entries = existing?.entries ?? [];
		const byStudent = new Map(entries.map((e) => [e.studentId, { ...e }]));
		for (const update of args.updates) {
			if (!studentById.has(update.studentId) && !byStudent.has(update.studentId)) {
				throw new Error('Students do not belong to this cohort.');
			}
		}
		const now = Date.now();
		const prevEntries = args.updates.map(
			(u) =>
				byStudent.get(u.studentId) ?? {
					studentId: u.studentId,
					schoolStudentId: studentById.get(u.studentId)?.schoolStudentId ?? ''
				}
		);
		for (const update of args.updates) {
			const prev = byStudent.get(update.studentId);
			const next: Doc<'esl_classroom_sessions'>['entries'][number] = prev
				? { ...prev }
				: {
						studentId: update.studentId,
						schoolStudentId: studentById.get(update.studentId)?.schoolStudentId ?? ''
					};
			next.att = update.att;
			if (update.att === 'late' || update.att === 'excused_late') {
				next.lateAt = update.lateAt ?? prev?.lateAt ?? now;
			} else {
				delete next.lateAt;
			}
			byStudent.set(update.studentId, next);
		}
		const recentOps = [
			...(existing?.recentOps ?? []),
			{
				opId: args.opId,
				description: 'Roll call',
				at: now,
				by: viewer._id,
				prevAttendanceTakenAt: existing?.attendanceTakenAt ?? null,
				prevEntries
			}
		].slice(-20);
		const nextEntries = [...byStudent.values()].filter((e) => !isDefaultClassroomEntry(e));
		const doc = {
			classId: args.classId,
			semesterId: args.semesterId,
			date: args.date,
			entries: nextEntries,
			attendanceTakenAt: now,
			recentOps,
			updatedAt: now,
			updatedBy: viewer._id,
			...(args.e2eTag === undefined ? {} : { e2eTag: args.e2eTag })
		};
		const sessionId = existing ? existing._id : await ctx.db.insert('esl_classroom_sessions', doc);
		if (existing) await ctx.db.patch(existing._id, doc);
		return { sessionId, applied: true };
	}
});
export const saveTeacherPreferences = eslStaffMutation({
	args: { shortcuts: v.record(v.string(), v.string()), e2eTag: v.optional(v.string()) },
	handler: async (ctx, args) => {
		const viewer = ctx.user;
		const activeKeys = new Set(Object.keys(DEFAULT_SHORTCUT_CODES));
		const filteredEntries = Object.entries(args.shortcuts).filter(([action]) =>
			activeKeys.has(action)
		);
		const codes = filteredEntries.filter(([action]) => action !== 'help').map(([, code]) => code);
		if (codes.some((code) => (RESERVED_SHORTCUT_CODES as readonly string[]).includes(code)))
			throw new Error('Shortcut code is reserved.');
		if (new Set(codes).size !== codes.length) throw new Error('Shortcut codes must be unique.');
		const normalized = normalizeTeacherShortcuts(Object.fromEntries(filteredEntries));
		const existing = await ctx.db
			.query('esl_teacher_preferences')
			.withIndex('by_userId', (q) => q.eq('userId', viewer._id))
			.first();
		const fields = {
			shortcuts: normalized,
			updatedAt: Date.now(),
			...(args.e2eTag === undefined ? {} : { e2eTag: args.e2eTag })
		};
		if (existing) await ctx.db.patch(existing._id, fields);
		else await ctx.db.insert('esl_teacher_preferences', { userId: viewer._id, ...fields });
		return null;
	}
});
export const saveSettings = eslStaffMutation({
	args: {
		classId: v.id('esl_classes'),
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
		e2eTag: v.optional(v.string())
	},
	handler: async (ctx, args) => {
		const { viewer } = await requireAssignedTeacherOrEslAdmin(ctx, args.classId);
		for (const n of [args.thresholdM, args.thresholdW, args.demeritPointCap])
			if (!Number.isInteger(n) || n < 1 || n > 10)
				throw new Error('Thresholds and demerit cap must be integers from 1 to 10.');
		for (const n of [args.bellCurveMean, args.bellCurveMin, args.bellCurveMax])
			if (n !== undefined && (n < 0 || n > 100))
				throw new Error('Bell curve scores must be between 0 and 100.');
		for (const n of [
			args.bellCurveSd,
			args.bellCurveWeightM,
			args.bellCurveWeightW,
			args.bellCurveWeightLate
		])
			if (n !== undefined && n < 0) throw new Error('Bell curve values cannot be negative.');
		const { classId, e2eTag, ...settings } = args;
		const existing = await ctx.db
			.query('esl_classroom_settings')
			.withIndex('by_classId', (q) => q.eq('classId', classId))
			.first();
		const fields = {
			...settings,
			updatedAt: Date.now(),
			updatedBy: viewer._id,
			...(e2eTag === undefined ? {} : { e2eTag })
		};
		if (existing) await ctx.db.patch(existing._id, fields);
		else await ctx.db.insert('esl_classroom_settings', { classId, ...fields });
		return null;
	}
});

export const listSessionDates = eslStaffQuery({
	args: { classId: v.id('esl_classes'), semesterId: v.id('esl_semesters') },
	handler: async (ctx, args) => {
		await requireAssignedTeacherOrEslAdmin(ctx, args.classId, { allowArchived: true });
		return (
			await ctx.db
				.query('esl_classroom_sessions')
				.withIndex('by_class_semester_date', (q) =>
					q.eq('classId', args.classId).eq('semesterId', args.semesterId)
				)
				.take(500)
		)
			.map((x) => x.date)
			.sort((a, b) => b.localeCompare(a));
	}
});

export const getPriorSemesterSummary = eslStaffQuery({
	args: {
		classId: v.id('esl_classes'),
		semesterId: v.id('esl_semesters'),
		beforeDate: v.string()
	},
	handler: async (ctx, args) => {
		await requireAssignedTeacherOrEslAdmin(ctx, args.classId, { allowArchived: true });
		if (!isValidEslDate(args.beforeDate)) throw new Error('Date must be YYYY-MM-DD.');
		const sessions = await ctx.db
			.query('esl_classroom_sessions')
			.withIndex('by_class_semester_date', (q) =>
				q.eq('classId', args.classId).eq('semesterId', args.semesterId).lt('date', args.beforeDate)
			)
			.take(500);
		const demerits = await ctx.db
			.query('esl_demerits')
			.withIndex('by_class_semester', (q) =>
				q.eq('classId', args.classId).eq('semesterId', args.semesterId)
			)
			.take(500);

		const noBookDatesByStudent: Record<string, string[]> = {};
		const noHwDatesByStudent: Record<string, string[]> = {};
		const consumedBookDatesByStudent: Record<string, string[]> = {};
		const consumedHwDatesByStudent: Record<string, string[]> = {};

		for (const s of sessions) {
			for (const e of s.entries) {
				if (e.noBook) {
					(noBookDatesByStudent[e.studentId] ??= []).push(s.date);
				}
				if (e.noHw) {
					(noHwDatesByStudent[e.studentId] ??= []).push(s.date);
				}
			}
		}
		for (const d of demerits) {
			if (d.revokedAt !== undefined) continue;
			if (d.trigger !== 'noBook' && d.trigger !== 'noHw') continue;
			const target = d.trigger === 'noBook' ? consumedBookDatesByStudent : consumedHwDatesByStudent;
			const list = (target[d.studentId] ??= []);
			for (const date of d.consumedDates) {
				list.push(date);
			}
		}
		for (const map of [
			noBookDatesByStudent,
			noHwDatesByStudent,
			consumedBookDatesByStudent,
			consumedHwDatesByStudent
		]) {
			for (const k of Object.keys(map)) {
				map[k] = [...new Set(map[k])].sort();
			}
		}
		const latest = [...sessions].sort((a, b) => b.date.localeCompare(a.date))[0];
		return {
			priorDates: [...new Set(sessions.map((x) => x.date))].sort((a, b) => b.localeCompare(a)),
			mostRecentPrior: latest
				? {
						date: latest.date,
						attendanceTakenAt: latest.attendanceTakenAt ?? null,
						absentStudentIds: latest.entries
							.filter((e) => e.att === 'absent')
							.map((e) => e.studentId)
					}
				: null,
			noBookDatesByStudent,
			noHwDatesByStudent,
			consumedBookDatesByStudent,
			consumedHwDatesByStudent
		};
	}
});

export const applyOps = eslStaffMutation({
	args: {
		classId: v.id('esl_classes'),
		semesterId: v.id('esl_semesters'),
		date: v.string(),
		opId: v.string(),
		action: v.union(
			v.literal('plus'),
			v.literal('minus'),
			v.literal('present'),
			v.literal('absent'),
			v.literal('late'),
			v.literal('excused_late'),
			v.literal('noBook'),
			v.literal('noHw'),
			v.literal('markRemainingPresent')
		),
		studentIds: v.array(v.id('esl_students')),
		e2eTag: v.optional(v.string())
	},
	handler: async (ctx, args) => {
		const { viewer, classRecord } = await requireAssignedTeacherOrEslAdmin(ctx, args.classId);
		if (!isValidEslDate(args.date)) throw new Error('Date must be YYYY-MM-DD.');
		const existing = await ctx.db
			.query('esl_classroom_sessions')
			.withIndex('by_class_date', (q) => q.eq('classId', args.classId).eq('date', args.date))
			.first();
		if (existing?.recentOps?.some((o) => o.opId === args.opId))
			return { sessionId: existing._id, applied: false };
		const students = await ctx.db
			.query('esl_students')
			.withIndex('by_cohortId', (q) => q.eq('cohortId', classRecord.cohortId))
			.take(500);
		const active = students.filter((s) => s.status === 'active');
		const entries = existing?.entries ?? [];
		const targets =
			args.action === 'markRemainingPresent'
				? active.filter((s) => !entries.find((e) => e.studentId === s._id)?.att).map((s) => s._id)
				: args.studentIds;
		if (
			targets.some(
				(id) => !students.some((s) => s._id === id) && !entries.some((e) => e.studentId === id)
			)
		)
			throw new Error('Students do not belong to this cohort.');
		const selected = targets.map((id) => entries.find((e) => e.studentId === id));
		const field =
			args.action === 'absent' || args.action === 'late' || args.action === 'excused_late'
				? 'att'
				: args.action === 'noBook'
					? 'noBook'
					: args.action === 'noHw'
						? 'noHw'
						: null;
		const off = Boolean(
			field &&
			targets.length &&
			selected.every((e) => (field === 'att' ? e?.att === args.action : e?.[field] === true))
		);
		const byStudent = new Map(entries.map((e) => [e.studentId, { ...e }]));
		const prevEntries = targets.map(
			(id) =>
				byStudent.get(id) ?? {
					studentId: id,
					schoolStudentId:
						students.find((s) => s._id === id)?.schoolStudentId ??
						entries.find((e) => e.studentId === id)?.schoolStudentId ??
						''
				}
		);
		const now = Date.now();
		for (const id of targets) {
			const e = byStudent.get(id) ?? {
				studentId: id,
				schoolStudentId: students.find((s) => s._id === id)?.schoolStudentId ?? ''
			};
			if (args.action === 'plus') e.plus = (e.plus ?? 0) + 1;
			else if (args.action === 'minus') e.minus = (e.minus ?? 0) + 1;
			else if (args.action === 'noBook') e.noBook = !off;
			else if (args.action === 'noHw') e.noHw = !off;
			else if (args.action === 'absent') {
				e.att = off ? 'present' : 'absent';
				delete e.lateAt;
			} else if (args.action === 'late' || args.action === 'excused_late') {
				if (off) {
					e.att = 'present';
					delete e.lateAt;
				} else {
					e.att = args.action;
					e.lateAt = e.lateAt ?? now;
				}
			} else if (args.action === 'present' || args.action === 'markRemainingPresent') {
				e.att = 'present';
				delete e.lateAt;
			}
			byStudent.set(id, e);
		}
		const recentOps = [
			...(existing?.recentOps ?? []),
			{
				opId: args.opId,
				description: args.action,
				at: now,
				by: viewer._id,
				prevAttendanceTakenAt: existing?.attendanceTakenAt ?? null,
				prevEntries
			}
		].slice(-20);
		const doc = {
			classId: args.classId,
			semesterId: args.semesterId,
			date: args.date,
			entries: [...byStudent.values()].filter((e) => !isDefaultClassroomEntry(e)),
			attendanceTakenAt: [
				'present',
				'absent',
				'late',
				'excused_late',
				'markRemainingPresent'
			].includes(args.action)
				? now
				: existing?.attendanceTakenAt,
			recentOps,
			updatedAt: now,
			updatedBy: viewer._id,
			...(args.e2eTag ? { e2eTag: args.e2eTag } : {})
		};
		const sessionId = existing ? existing._id : await ctx.db.insert('esl_classroom_sessions', doc);
		if (existing) await ctx.db.patch(existing._id, doc);
		return { sessionId, applied: true, toggledOff: off };
	}
});

export const awardBehavior = eslStaffMutation({
	args: {
		classId: v.id('esl_classes'),
		semesterId: v.id('esl_semesters'),
		date: v.string(),
		opId: v.string(),
		studentIds: v.array(v.id('esl_students')),
		polarity: behaviorPolarityValidator,
		points: v.number(),
		behaviorId: v.optional(v.string()),
		label: v.optional(v.string()),
		isTemp: v.boolean(),
		e2eTag: v.optional(v.string())
	},
	handler: async (ctx, args) => {
		const { viewer, classRecord } = await requireAssignedTeacherOrEslAdmin(ctx, args.classId);
		if (!isValidEslDate(args.date)) throw new Error('Date must be YYYY-MM-DD.');
		const targets = [...new Set(args.studentIds)];
		if (targets.length === 0) throw new Error('Select at least one student.');
		const maxPoints = args.isTemp ? MAX_CUSTOM_BEHAVIOR_POINTS : MAX_PRESET_BEHAVIOR_POINTS;
		const minPoints = args.isTemp ? MIN_CUSTOM_BEHAVIOR_POINTS : MIN_PRESET_BEHAVIOR_POINTS;
		if (!Number.isInteger(args.points) || args.points < minPoints || args.points > maxPoints) {
			throw new Error(`Points must be an integer from ${minPoints} to ${maxPoints}.`);
		}
		const trimmedLabel = (args.label ?? '').trim();
		if (!trimmedLabel && !args.isTemp) {
			throw new Error('Behavior label cannot be empty.');
		}
		const resolvedLabel = trimmedLabel || defaultCustomBehaviorLabel(args.polarity);
		if (resolvedLabel.length > MAX_BEHAVIOR_LABEL_LENGTH) {
			throw new Error(`Behavior label must be at most ${MAX_BEHAVIOR_LABEL_LENGTH} characters.`);
		}

		const existing = await ctx.db
			.query('esl_classroom_sessions')
			.withIndex('by_class_date', (q) => q.eq('classId', args.classId).eq('date', args.date))
			.first();
		if (
			existing?.recentOps?.some((o) => o.opId === args.opId) ||
			existing?.behaviorEvents?.some((ev) => ev.opId === args.opId)
		) {
			return {
				sessionId: existing._id,
				applied: false,
				eventIds: [],
				label: resolvedLabel,
				skippedStudentIds: [] as Id<'esl_students'>[]
			};
		}

		const students = await ctx.db
			.query('esl_students')
			.withIndex('by_cohortId', (q) => q.eq('cohortId', classRecord.cohortId))
			.take(500);
		const studentById = new Map(students.map((s) => [s._id, s]));
		const entries = existing?.entries ?? [];
		const byStudent = new Map(entries.map((e) => [e.studentId, { ...e }]));
		for (const id of targets) {
			if (!studentById.has(id) && !byStudent.has(id)) {
				throw new Error('Students do not belong to this cohort.');
			}
		}

		const offense = offenseForBehaviorId(args.behaviorId);
		const eligibleTargets: Id<'esl_students'>[] = [];
		const skippedStudentIds: Id<'esl_students'>[] = [];
		for (const id of targets) {
			if (offense !== null && byStudent.get(id)?.[offense] === true) {
				skippedStudentIds.push(id);
			} else {
				eligibleTargets.push(id);
			}
		}
		if (eligibleTargets.length === 0) {
			return {
				sessionId: existing?._id ?? null,
				applied: false,
				eventIds: [],
				label: resolvedLabel,
				skippedStudentIds
			};
		}

		const now = Date.now();
		const prevEntries = eligibleTargets.map(
			(id) =>
				byStudent.get(id) ?? {
					studentId: id,
					schoolStudentId: studentById.get(id)?.schoolStudentId ?? ''
				}
		);
		const newEvents: NonNullable<Doc<'esl_classroom_sessions'>['behaviorEvents']> = [];
		const eventIds: string[] = [];

		eligibleTargets.forEach((id, idx) => {
			const existingEntry = byStudent.get(id);
			const schoolStudentId =
				existingEntry?.schoolStudentId ?? studentById.get(id)?.schoolStudentId ?? '';
			const entry = existingEntry ? { ...existingEntry } : { studentId: id, schoolStudentId };
			adjustStudentPoints(entry, args.polarity, args.points);
			if (offense !== null) {
				entry[offense] = true;
			}
			byStudent.set(id, entry);

			const eventId = `${args.opId}:${idx}`;
			eventIds.push(eventId);
			newEvents.push({
				eventId,
				opId: args.opId,
				studentId: id,
				schoolStudentId,
				polarity: args.polarity,
				points: args.points,
				...(args.behaviorId ? { behaviorId: args.behaviorId } : {}),
				...(offense !== null ? { offense } : {}),
				label: resolvedLabel,
				isTemp: args.isTemp,
				at: now,
				by: viewer._id
			});
		});

		const sign = args.polarity === 'positive' ? '+' : '−';
		const recentOps = [
			...(existing?.recentOps ?? []),
			{
				opId: args.opId,
				description: `${sign}${args.points} ${resolvedLabel}`,
				at: now,
				by: viewer._id,
				prevAttendanceTakenAt: existing?.attendanceTakenAt ?? null,
				prevEntries
			}
		].slice(-20);
		const nextEntries = [...byStudent.values()].filter((e) => !isDefaultClassroomEntry(e));
		const nextBehaviorEvents = [...(existing?.behaviorEvents ?? []), ...newEvents];

		let sessionId: Id<'esl_classroom_sessions'>;
		if (existing) {
			await ctx.db.patch(existing._id, {
				semesterId: args.semesterId,
				entries: nextEntries,
				behaviorEvents: nextBehaviorEvents,
				recentOps,
				updatedAt: now,
				updatedBy: viewer._id,
				...(args.e2eTag === undefined ? {} : { e2eTag: args.e2eTag })
			});
			sessionId = existing._id;
		} else {
			sessionId = await ctx.db.insert('esl_classroom_sessions', {
				classId: args.classId,
				semesterId: args.semesterId,
				date: args.date,
				entries: nextEntries,
				behaviorEvents: nextBehaviorEvents,
				recentOps,
				updatedAt: now,
				updatedBy: viewer._id,
				...(args.e2eTag === undefined ? {} : { e2eTag: args.e2eTag })
			});
		}

		return { sessionId, applied: true, eventIds, label: resolvedLabel, skippedStudentIds };
	}
});

export const redeemReward = eslStaffMutation({
	args: {
		classId: v.id('esl_classes'),
		semesterId: v.id('esl_semesters'),
		date: v.string(),
		opId: v.string(),
		studentIds: v.array(v.id('esl_students')),
		points: v.number(),
		rewardId: v.optional(v.string()),
		label: v.optional(v.string()),
		isTemp: v.boolean(),
		e2eTag: v.optional(v.string())
	},
	handler: async (ctx, args) => {
		const { viewer, classRecord } = await requireAssignedTeacherOrEslAdmin(ctx, args.classId);
		if (!isValidEslDate(args.date)) throw new Error('Date must be YYYY-MM-DD.');
		if (isChangeSeatsRewardId(args.rewardId)) {
			throw new Error('Use seat exchange to redeem Change seats.');
		}
		const targets = [...new Set(args.studentIds)];
		if (targets.length === 0) throw new Error('Select at least one student.');
		if (
			!Number.isInteger(args.points) ||
			args.points < MIN_REWARD_POINTS ||
			args.points > MAX_REWARD_POINTS
		) {
			throw new Error(
				`Points must be an integer from ${MIN_REWARD_POINTS} to ${MAX_REWARD_POINTS}.`
			);
		}
		const trimmedLabel = (args.label ?? '').trim();
		if (!trimmedLabel && !args.isTemp) {
			throw new Error('Reward label cannot be empty.');
		}
		const resolvedLabel = trimmedLabel || defaultCustomRewardLabel();
		if (resolvedLabel.length > MAX_REWARD_LABEL_LENGTH) {
			throw new Error(`Reward label must be at most ${MAX_REWARD_LABEL_LENGTH} characters.`);
		}

		const existing = await ctx.db
			.query('esl_classroom_sessions')
			.withIndex('by_class_date', (q) => q.eq('classId', args.classId).eq('date', args.date))
			.first();
		if (
			existing?.recentOps?.some((o) => o.opId === args.opId) ||
			existing?.redemptionEvents?.some((ev) => ev.opId === args.opId)
		) {
			return { sessionId: existing._id, applied: false, eventIds: [], label: resolvedLabel };
		}

		const students = await ctx.db
			.query('esl_students')
			.withIndex('by_cohortId', (q) => q.eq('cohortId', classRecord.cohortId))
			.take(500);
		const studentById = new Map(students.map((s) => [s._id, s]));
		const entries = existing?.entries ?? [];
		const byStudent = new Map(entries.map((e) => [e.studentId, { ...e }]));
		for (const id of targets) {
			if (!studentById.has(id) && !byStudent.has(id)) {
				throw new Error('Students do not belong to this cohort.');
			}
		}

		// Compute true semester spendable balance server-side before allowing redemption.
		const semesterSessions = await ctx.db
			.query('esl_classroom_sessions')
			.withIndex('by_class_semester_date', (q) =>
				q.eq('classId', args.classId).eq('semesterId', args.semesterId)
			)
			.take(500);
		const spendableByStudent = new Map<Id<'esl_students'>, number>();
		for (const session of semesterSessions) {
			for (const entry of session.entries) {
				const delta =
					(entry.plus ?? 0) + (entry.game ?? 0) - (entry.minus ?? 0) - (entry.redeemed ?? 0);
				if (delta !== 0) {
					spendableByStudent.set(
						entry.studentId,
						(spendableByStudent.get(entry.studentId) ?? 0) + delta
					);
				}
			}
		}
		for (const id of targets) {
			const balance = spendableByStudent.get(id) ?? 0;
			if (balance < args.points) {
				const student = studentById.get(id);
				const name = student?.englishName?.trim() || student?.chineseName || 'Student';
				throw new Error(
					`${name} only has ${balance} spendable points (needs ${args.points} for "${resolvedLabel}").`
				);
			}
		}

		const now = Date.now();
		const prevEntries = targets.map(
			(id) =>
				byStudent.get(id) ?? {
					studentId: id,
					schoolStudentId: studentById.get(id)?.schoolStudentId ?? ''
				}
		);
		const newEvents: NonNullable<Doc<'esl_classroom_sessions'>['redemptionEvents']> = [];
		const eventIds: string[] = [];

		targets.forEach((id, idx) => {
			const existingEntry = byStudent.get(id);
			const schoolStudentId =
				existingEntry?.schoolStudentId ?? studentById.get(id)?.schoolStudentId ?? '';
			const entry = existingEntry ? { ...existingEntry } : { studentId: id, schoolStudentId };
			adjustStudentRedeemed(entry, args.points);
			byStudent.set(id, entry);

			const eventId = `${args.opId}:r${idx}`;
			eventIds.push(eventId);
			newEvents.push({
				eventId,
				opId: args.opId,
				studentId: id,
				schoolStudentId,
				points: args.points,
				...(args.rewardId ? { rewardId: args.rewardId } : {}),
				label: resolvedLabel,
				isTemp: args.isTemp,
				at: now,
				by: viewer._id
			});
		});

		const recentOps = [
			...(existing?.recentOps ?? []),
			{
				opId: args.opId,
				description: `Redeemed ${args.points} ${resolvedLabel}`,
				at: now,
				by: viewer._id,
				prevAttendanceTakenAt: existing?.attendanceTakenAt ?? null,
				prevEntries
			}
		].slice(-20);
		const nextEntries = [...byStudent.values()].filter((e) => !isDefaultClassroomEntry(e));
		const nextRedemptionEvents = [...(existing?.redemptionEvents ?? []), ...newEvents];

		let sessionId: Id<'esl_classroom_sessions'>;
		if (existing) {
			await ctx.db.patch(existing._id, {
				semesterId: args.semesterId,
				entries: nextEntries,
				redemptionEvents: nextRedemptionEvents,
				recentOps,
				updatedAt: now,
				updatedBy: viewer._id,
				...(args.e2eTag === undefined ? {} : { e2eTag: args.e2eTag })
			});
			sessionId = existing._id;
		} else {
			sessionId = await ctx.db.insert('esl_classroom_sessions', {
				classId: args.classId,
				semesterId: args.semesterId,
				date: args.date,
				entries: nextEntries,
				redemptionEvents: nextRedemptionEvents,
				recentOps,
				updatedAt: now,
				updatedBy: viewer._id,
				...(args.e2eTag === undefined ? {} : { e2eTag: args.e2eTag })
			});
		}

		return { sessionId, applied: true, eventIds, label: resolvedLabel };
	}
});

export const redeemCharacterChange = eslStaffMutation({
	args: {
		classId: v.id('esl_classes'),
		semesterId: v.id('esl_semesters'),
		date: v.string(),
		opId: v.string(),
		studentId: v.id('esl_students'),
		points: v.number(),
		rewardId: v.optional(v.string()),
		label: v.optional(v.string()),
		isTemp: v.boolean(),
		characterId: v.string(),
		e2eTag: v.optional(v.string())
	},
	handler: async (ctx, args) => {
		const { viewer, classRecord } = await requireAssignedTeacherOrEslAdmin(ctx, args.classId);
		if (!isValidEslDate(args.date)) throw new Error('Date must be YYYY-MM-DD.');
		if (!isValidClassroomCharacterId(args.characterId)) {
			throw new Error('Unknown character ID.');
		}
		if (
			!Number.isInteger(args.points) ||
			args.points < MIN_REWARD_POINTS ||
			args.points > MAX_REWARD_POINTS
		) {
			throw new Error(
				`Points must be an integer from ${MIN_REWARD_POINTS} to ${MAX_REWARD_POINTS}.`
			);
		}
		const trimmedLabel = (args.label ?? '').trim();
		if (!trimmedLabel && !args.isTemp) {
			throw new Error('Reward label cannot be empty.');
		}
		const resolvedLabel = trimmedLabel || defaultCustomRewardLabel();
		if (resolvedLabel.length > MAX_REWARD_LABEL_LENGTH) {
			throw new Error(`Reward label must be at most ${MAX_REWARD_LABEL_LENGTH} characters.`);
		}

		const existing = await ctx.db
			.query('esl_classroom_sessions')
			.withIndex('by_class_date', (q) => q.eq('classId', args.classId).eq('date', args.date))
			.first();
		const existingSettings = await ctx.db
			.query('esl_classroom_settings')
			.withIndex('by_classId', (q) => q.eq('classId', args.classId))
			.first();
		if (
			existing?.recentOps?.some((o) => o.opId === args.opId) ||
			existing?.redemptionEvents?.some((ev) => ev.opId === args.opId)
		) {
			return {
				sessionId: existing._id,
				applied: false,
				eventIds: [],
				label: resolvedLabel,
				studentCharacters: existingSettings?.studentCharacters ?? {}
			};
		}

		const students = await ctx.db
			.query('esl_students')
			.withIndex('by_cohortId', (q) => q.eq('cohortId', classRecord.cohortId))
			.take(500);
		const student = students.find((s) => s._id === args.studentId);
		if (!student) {
			throw new Error('Student does not belong to this cohort.');
		}
		const activeIds = students.filter((s) => s.status === 'active').map((s) => s._id);

		const existingCharacters = existingSettings?.studentCharacters ?? {};
		const prevCharacterId =
			existingCharacters[args.studentId] &&
			isValidClassroomCharacterId(existingCharacters[args.studentId])
				? existingCharacters[args.studentId]
				: undefined;
		const changeResult = resolveCharacterAssignmentChange({
			existing: existingCharacters,
			activeStudentIds: activeIds,
			studentId: args.studentId,
			characterId: args.characterId,
			mode: 'strict_unique'
		});
		if (!changeResult.ok) {
			throw new Error(changeResult.error);
		}

		// Compute true semester spendable balance server-side before allowing redemption.
		const semesterSessions = await ctx.db
			.query('esl_classroom_sessions')
			.withIndex('by_class_semester_date', (q) =>
				q.eq('classId', args.classId).eq('semesterId', args.semesterId)
			)
			.take(500);
		let spendable = 0;
		for (const session of semesterSessions) {
			for (const entry of session.entries) {
				if (entry.studentId !== args.studentId) continue;
				spendable +=
					(entry.plus ?? 0) + (entry.game ?? 0) - (entry.minus ?? 0) - (entry.redeemed ?? 0);
			}
		}
		if (spendable < args.points) {
			const name = student.englishName?.trim() || student.chineseName || 'Student';
			throw new Error(
				`${name} only has ${spendable} spendable points (needs ${args.points} for "${resolvedLabel}").`
			);
		}

		const now = Date.now();
		const entries = existing?.entries ?? [];
		const byStudent = new Map(entries.map((e) => [e.studentId, { ...e }]));
		const existingEntry = byStudent.get(args.studentId);
		const prevEntries = [
			existingEntry ?? {
				studentId: args.studentId,
				schoolStudentId: student.schoolStudentId
			}
		];
		const entry = existingEntry
			? { ...existingEntry }
			: { studentId: args.studentId, schoolStudentId: student.schoolStudentId };
		adjustStudentRedeemed(entry, args.points);
		byStudent.set(args.studentId, entry);

		const eventId = `${args.opId}:r0`;
		const newEvent: NonNullable<Doc<'esl_classroom_sessions'>['redemptionEvents']>[number] = {
			eventId,
			opId: args.opId,
			studentId: args.studentId,
			schoolStudentId: student.schoolStudentId,
			points: args.points,
			...(args.rewardId ? { rewardId: args.rewardId } : {}),
			label: resolvedLabel,
			isTemp: args.isTemp,
			...(prevCharacterId !== undefined ? { prevCharacterId } : {}),
			newCharacterId: args.characterId,
			at: now,
			by: viewer._id
		};

		const recentOps = [
			...(existing?.recentOps ?? []),
			{
				opId: args.opId,
				description: `Redeemed ${args.points} ${resolvedLabel}`,
				at: now,
				by: viewer._id,
				prevAttendanceTakenAt: existing?.attendanceTakenAt ?? null,
				prevEntries
			}
		].slice(-20);
		const nextEntries = [...byStudent.values()].filter((e) => !isDefaultClassroomEntry(e));
		const nextRedemptionEvents = [...(existing?.redemptionEvents ?? []), newEvent];

		let sessionId: Id<'esl_classroom_sessions'>;
		if (existing) {
			await ctx.db.patch(existing._id, {
				semesterId: args.semesterId,
				entries: nextEntries,
				redemptionEvents: nextRedemptionEvents,
				recentOps,
				updatedAt: now,
				updatedBy: viewer._id,
				...(args.e2eTag === undefined ? {} : { e2eTag: args.e2eTag })
			});
			sessionId = existing._id;
		} else {
			sessionId = await ctx.db.insert('esl_classroom_sessions', {
				classId: args.classId,
				semesterId: args.semesterId,
				date: args.date,
				entries: nextEntries,
				redemptionEvents: nextRedemptionEvents,
				recentOps,
				updatedAt: now,
				updatedBy: viewer._id,
				...(args.e2eTag === undefined ? {} : { e2eTag: args.e2eTag })
			});
		}

		if (existingSettings) {
			await ctx.db.patch(existingSettings._id, {
				studentCharacters: changeResult.next,
				updatedAt: now,
				updatedBy: viewer._id,
				...(args.e2eTag === undefined ? {} : { e2eTag: args.e2eTag })
			});
		} else {
			await ctx.db.insert('esl_classroom_settings', {
				classId: args.classId,
				...DEFAULT_CLASSROOM_SETTINGS,
				studentCharacters: changeResult.next,
				updatedAt: now,
				updatedBy: viewer._id,
				...(args.e2eTag === undefined ? {} : { e2eTag: args.e2eTag })
			});
		}

		return {
			sessionId,
			applied: true,
			eventIds: [eventId],
			label: resolvedLabel,
			studentCharacters: changeResult.next
		};
	}
});

export const redeemSeatChange = eslStaffMutation({
	args: {
		classId: v.id('esl_classes'),
		semesterId: v.id('esl_semesters'),
		date: v.string(),
		opId: v.string(),
		studentId: v.id('esl_students'),
		targetStudentId: v.id('esl_students'),
		points: v.number(),
		rewardId: v.optional(v.string()),
		label: v.optional(v.string()),
		isTemp: v.boolean(),
		e2eTag: v.optional(v.string())
	},
	handler: async (ctx, args) => {
		const { viewer, classRecord } = await requireAssignedTeacherOrEslAdmin(ctx, args.classId);
		if (!isValidEslDate(args.date)) throw new Error('Date must be YYYY-MM-DD.');
		if (args.studentId === args.targetStudentId) {
			throw new Error('Choose a different student to swap seats with.');
		}
		if (
			!Number.isInteger(args.points) ||
			args.points < MIN_REWARD_POINTS ||
			args.points > MAX_REWARD_POINTS
		) {
			throw new Error(
				`Points must be an integer from ${MIN_REWARD_POINTS} to ${MAX_REWARD_POINTS}.`
			);
		}
		const trimmedLabel = (args.label ?? '').trim();
		if (!trimmedLabel && !args.isTemp) {
			throw new Error('Reward label cannot be empty.');
		}
		const resolvedLabel = trimmedLabel || defaultCustomRewardLabel();
		if (resolvedLabel.length > MAX_REWARD_LABEL_LENGTH) {
			throw new Error(`Reward label must be at most ${MAX_REWARD_LABEL_LENGTH} characters.`);
		}

		const existing = await ctx.db
			.query('esl_classroom_sessions')
			.withIndex('by_class_date', (q) => q.eq('classId', args.classId).eq('date', args.date))
			.first();
		if (
			existing?.recentOps?.some((o) => o.opId === args.opId) ||
			existing?.redemptionEvents?.some((ev) => ev.opId === args.opId)
		) {
			return { sessionId: existing._id, applied: false, eventIds: [], label: resolvedLabel };
		}

		const students = await ctx.db
			.query('esl_students')
			.withIndex('by_cohortId', (q) => q.eq('cohortId', classRecord.cohortId))
			.take(500);
		const studentById = new Map(students.map((s) => [s._id, s]));
		const redeemer = studentById.get(args.studentId);
		const targetStudent = studentById.get(args.targetStudentId);
		if (!redeemer || !targetStudent) {
			throw new Error('Students do not belong to this cohort.');
		}
		if (redeemer.status !== 'active' || targetStudent.status !== 'active') {
			throw new Error('Both students must be active in this class.');
		}

		let activeChart = await ctx.db
			.query('esl_seating_charts')
			.withIndex('by_classId_isActive', (q) => q.eq('classId', args.classId).eq('isActive', true))
			.first();
		if (!activeChart) {
			const fallbackCharts = await ctx.db
				.query('esl_seating_charts')
				.withIndex('by_classId', (q) => q.eq('classId', args.classId))
				.take(200);
			fallbackCharts.sort((a, b) => b.updatedAt - a.updatedAt);
			activeChart = fallbackCharts[0] ?? null;
		}
		if (!activeChart) {
			throw new Error('No active seating chart found for this class.');
		}

		const isSeatInBounds = (seat: { x: number; y: number }) => {
			if (activeChart.layout.kind !== 'grid') return true;
			return (
				seat.x >= 0 &&
				seat.x < activeChart.layout.cols &&
				seat.y >= 0 &&
				seat.y < activeChart.layout.rows
			);
		};
		const redeemerSeated = activeChart.seats.some(
			(seat) => seat.studentId === args.studentId && isSeatInBounds(seat)
		);
		const targetSeated = activeChart.seats.some(
			(seat) => seat.studentId === args.targetStudentId && isSeatInBounds(seat)
		);
		if (!redeemerSeated || !targetSeated) {
			throw new Error('Both students must be seated on the active seating chart.');
		}

		const entries = existing?.entries ?? [];
		const redeemerEntry = entries.find((e) => e.studentId === args.studentId);
		if (redeemerEntry?.att === 'absent') {
			throw new Error('Absent students cannot redeem a seat change.');
		}

		const protectedIds = computeProtectedSeatStudentIds(existing?.redemptionEvents);
		if (protectedIds.has(args.targetStudentId)) {
			const targetName =
				targetStudent.englishName?.trim() || targetStudent.chineseName || 'Student';
			throw new Error(`${targetName} is protected from seat changes for this period.`);
		}

		// Compute true semester spendable balance server-side before allowing redemption.
		const semesterSessions = await ctx.db
			.query('esl_classroom_sessions')
			.withIndex('by_class_semester_date', (q) =>
				q.eq('classId', args.classId).eq('semesterId', args.semesterId)
			)
			.take(500);
		let spendable = 0;
		for (const session of semesterSessions) {
			for (const entry of session.entries) {
				if (entry.studentId !== args.studentId) continue;
				spendable +=
					(entry.plus ?? 0) + (entry.game ?? 0) - (entry.minus ?? 0) - (entry.redeemed ?? 0);
			}
		}
		if (spendable < args.points) {
			const name = redeemer.englishName?.trim() || redeemer.chineseName || 'Student';
			throw new Error(
				`${name} only has ${spendable} spendable points (needs ${args.points} for "${resolvedLabel}").`
			);
		}

		const now = Date.now();
		const byStudent = new Map(entries.map((e) => [e.studentId, { ...e }]));
		const existingEntry = byStudent.get(args.studentId);
		const prevEntries = [
			existingEntry ?? {
				studentId: args.studentId,
				schoolStudentId: redeemer.schoolStudentId
			}
		];
		const entry = existingEntry
			? { ...existingEntry }
			: { studentId: args.studentId, schoolStudentId: redeemer.schoolStudentId };
		adjustStudentRedeemed(entry, args.points);
		byStudent.set(args.studentId, entry);

		const eventId = `${args.opId}:r0`;
		const newEvent: NonNullable<Doc<'esl_classroom_sessions'>['redemptionEvents']>[number] = {
			eventId,
			opId: args.opId,
			studentId: args.studentId,
			schoolStudentId: redeemer.schoolStudentId,
			points: args.points,
			...(args.rewardId ? { rewardId: args.rewardId } : {}),
			label: resolvedLabel,
			isTemp: args.isTemp,
			swapWithStudentId: args.targetStudentId,
			swapWithSchoolStudentId: targetStudent.schoolStudentId,
			at: now,
			by: viewer._id
		};

		const recentOps = [
			...(existing?.recentOps ?? []),
			{
				opId: args.opId,
				description: `Redeemed ${args.points} ${resolvedLabel}`,
				at: now,
				by: viewer._id,
				prevAttendanceTakenAt: existing?.attendanceTakenAt ?? null,
				prevEntries
			}
		].slice(-20);
		const nextEntries = [...byStudent.values()].filter((e) => !isDefaultClassroomEntry(e));
		const nextRedemptionEvents = [...(existing?.redemptionEvents ?? []), newEvent];

		let sessionId: Id<'esl_classroom_sessions'>;
		if (existing) {
			await ctx.db.patch(existing._id, {
				semesterId: args.semesterId,
				entries: nextEntries,
				redemptionEvents: nextRedemptionEvents,
				recentOps,
				updatedAt: now,
				updatedBy: viewer._id,
				...(args.e2eTag === undefined ? {} : { e2eTag: args.e2eTag })
			});
			sessionId = existing._id;
		} else {
			sessionId = await ctx.db.insert('esl_classroom_sessions', {
				classId: args.classId,
				semesterId: args.semesterId,
				date: args.date,
				entries: nextEntries,
				redemptionEvents: nextRedemptionEvents,
				recentOps,
				updatedAt: now,
				updatedBy: viewer._id,
				...(args.e2eTag === undefined ? {} : { e2eTag: args.e2eTag })
			});
		}

		return {
			sessionId,
			applied: true,
			eventIds: [eventId],
			label: resolvedLabel
		};
	}
});

export const reverseRedemptionEvent = eslStaffMutation({
	args: {
		classId: v.id('esl_classes'),
		date: v.string(),
		eventId: v.string()
	},
	handler: async (ctx, args) => {
		const { viewer } = await requireAssignedTeacherOrEslAdmin(ctx, args.classId);
		if (!isValidEslDate(args.date)) throw new Error('Date must be YYYY-MM-DD.');
		const doc = await ctx.db
			.query('esl_classroom_sessions')
			.withIndex('by_class_date', (q) => q.eq('classId', args.classId).eq('date', args.date))
			.first();
		if (!doc) throw new Error('Session not found.');
		const events = [...(doc.redemptionEvents ?? [])];
		const idx = events.findIndex((ev) => ev.eventId === args.eventId);
		if (idx === -1) throw new Error('Redemption event not found.');
		const target = events[idx];
		if (target.reversedAt !== undefined) {
			return {
				reversed: false,
				studentId: target.studentId,
				label: target.label,
				points: target.points
			};
		}
		const now = Date.now();
		events[idx] = {
			...target,
			reversedAt: now,
			reversedBy: viewer._id
		};
		const byStudent = new Map(doc.entries.map((e) => [e.studentId, { ...e }]));
		const entry = byStudent.get(target.studentId);
		if (entry) {
			adjustStudentRedeemed(entry, -target.points);
			if (isDefaultClassroomEntry(entry)) byStudent.delete(target.studentId);
			else byStudent.set(target.studentId, entry);
		}
		await ctx.db.patch(doc._id, {
			entries: [...byStudent.values()],
			redemptionEvents: events,
			updatedAt: now,
			updatedBy: viewer._id
		});
		await revertCharacterRedemptionIfApplicable(
			ctx,
			args.classId,
			target.studentId,
			target.prevCharacterId,
			target.newCharacterId,
			viewer._id,
			now
		);
		return {
			reversed: true,
			studentId: target.studentId,
			label: target.label,
			points: target.points,
			...(target.swapWithStudentId ? { swapWithStudentId: target.swapWithStudentId } : {})
		};
	}
});

export const reverseBehaviorEvent = eslStaffMutation({
	args: {
		classId: v.id('esl_classes'),
		date: v.string(),
		eventId: v.string()
	},
	handler: async (ctx, args) => {
		const { viewer } = await requireAssignedTeacherOrEslAdmin(ctx, args.classId);
		if (!isValidEslDate(args.date)) throw new Error('Date must be YYYY-MM-DD.');
		const doc = await ctx.db
			.query('esl_classroom_sessions')
			.withIndex('by_class_date', (q) => q.eq('classId', args.classId).eq('date', args.date))
			.first();
		if (!doc) throw new Error('Session not found.');
		const events = [...(doc.behaviorEvents ?? [])];
		const idx = events.findIndex((ev) => ev.eventId === args.eventId);
		if (idx === -1) throw new Error('Behavior event not found.');
		const target = events[idx];
		if (target.reversedAt !== undefined) {
			return {
				reversed: false,
				studentId: target.studentId,
				label: target.label,
				points: target.points,
				polarity: target.polarity
			};
		}
		const now = Date.now();
		events[idx] = {
			...target,
			reversedAt: now,
			reversedBy: viewer._id
		};
		const offense = target.offense ?? offenseForBehaviorId(target.behaviorId);
		const byStudent = new Map(doc.entries.map((e) => [e.studentId, { ...e }]));
		const entry = byStudent.get(target.studentId);
		if (entry) {
			adjustStudentPoints(entry, target.polarity, -target.points);
			if (offense !== null) {
				const stillActive = events.some(
					(ev) =>
						ev.studentId === target.studentId &&
						ev.reversedAt === undefined &&
						(ev.offense ?? offenseForBehaviorId(ev.behaviorId)) === offense
				);
				if (!stillActive) delete entry[offense];
			}
			if (isDefaultClassroomEntry(entry)) byStudent.delete(target.studentId);
			else byStudent.set(target.studentId, entry);
		}
		await ctx.db.patch(doc._id, {
			entries: [...byStudent.values()],
			behaviorEvents: events,
			updatedAt: now,
			updatedBy: viewer._id
		});
		return {
			reversed: true,
			studentId: target.studentId,
			label: target.label,
			points: target.points,
			polarity: target.polarity
		};
	}
});

export const undoLastOp = eslStaffMutation({
	args: { classId: v.id('esl_classes'), date: v.string() },
	handler: async (ctx, args) => {
		const { viewer } = await requireAssignedTeacherOrEslAdmin(ctx, args.classId);
		const doc = await ctx.db
			.query('esl_classroom_sessions')
			.withIndex('by_class_date', (q) => q.eq('classId', args.classId).eq('date', args.date))
			.first();
		if (!doc?.recentOps?.length) return { undone: false, description: null, studentIds: [] };

		const remainingOps = [...doc.recentOps];
		const events = [...(doc.behaviorEvents ?? [])];
		const redemptionEvents = [...(doc.redemptionEvents ?? [])];
		const now = Date.now();

		while (remainingOps.length > 0) {
			const frame = remainingOps.pop()!;
			const hasBehaviorEvents = events.some((ev) => ev.opId === frame.opId);
			if (hasBehaviorEvents) {
				const activeIndexes = events
					.map((ev, index) => ({ ev, index }))
					.filter(({ ev }) => ev.opId === frame.opId && ev.reversedAt === undefined);
				if (activeIndexes.length === 0) {
					continue;
				}
				const byStudent = new Map(doc.entries.map((e) => [e.studentId, { ...e }]));
				const affectedIds = new Set<Id<'esl_students'>>();
				for (const { ev, index } of activeIndexes) {
					events[index] = {
						...ev,
						reversedAt: now,
						reversedBy: viewer._id
					};
					affectedIds.add(ev.studentId);
					const entry = byStudent.get(ev.studentId);
					if (entry) {
						adjustStudentPoints(entry, ev.polarity, -ev.points);
						const offense = ev.offense ?? offenseForBehaviorId(ev.behaviorId);
						if (offense !== null) {
							const stillActive = events.some(
								(other) =>
									other.studentId === ev.studentId &&
									other.reversedAt === undefined &&
									(other.offense ?? offenseForBehaviorId(other.behaviorId)) === offense
							);
							if (!stillActive) delete entry[offense];
						}
						if (isDefaultClassroomEntry(entry)) byStudent.delete(ev.studentId);
						else byStudent.set(ev.studentId, entry);
					}
				}
				await ctx.db.patch(doc._id, {
					entries: [...byStudent.values()],
					behaviorEvents: events,
					recentOps: remainingOps,
					updatedAt: now,
					updatedBy: viewer._id
				});
				return {
					undone: true,
					description: frame.description,
					studentIds: [...affectedIds]
				};
			}

			const hasRedemptionEvents = redemptionEvents.some((ev) => ev.opId === frame.opId);
			if (hasRedemptionEvents) {
				const activeIndexes = redemptionEvents
					.map((ev, index) => ({ ev, index }))
					.filter(({ ev }) => ev.opId === frame.opId && ev.reversedAt === undefined);
				if (activeIndexes.length === 0) {
					continue;
				}
				const byStudent = new Map(doc.entries.map((e) => [e.studentId, { ...e }]));
				const affectedIds = new Set<Id<'esl_students'>>();
				for (const { ev, index } of activeIndexes) {
					redemptionEvents[index] = {
						...ev,
						reversedAt: now,
						reversedBy: viewer._id
					};
					affectedIds.add(ev.studentId);
					if (ev.swapWithStudentId) {
						affectedIds.add(ev.swapWithStudentId);
					}
					const entry = byStudent.get(ev.studentId);
					if (entry) {
						adjustStudentRedeemed(entry, -ev.points);
						if (isDefaultClassroomEntry(entry)) byStudent.delete(ev.studentId);
						else byStudent.set(ev.studentId, entry);
					}
					await revertCharacterRedemptionIfApplicable(
						ctx,
						args.classId,
						ev.studentId,
						ev.prevCharacterId,
						ev.newCharacterId,
						viewer._id,
						now
					);
				}
				await ctx.db.patch(doc._id, {
					entries: [...byStudent.values()],
					redemptionEvents,
					recentOps: remainingOps,
					updatedAt: now,
					updatedBy: viewer._id
				});
				return {
					undone: true,
					description: frame.description,
					studentIds: [...affectedIds]
				};
			}

			const map = new Map(doc.entries.map((e) => [e.studentId, e]));
			for (const prev of frame.prevEntries) {
				if (isDefaultClassroomEntry(prev)) map.delete(prev.studentId);
				else map.set(prev.studentId, prev);
			}
			await ctx.db.patch(doc._id, {
				entries: [...map.values()],
				recentOps: remainingOps,
				attendanceTakenAt: frame.prevAttendanceTakenAt ?? undefined,
				updatedAt: now,
				updatedBy: viewer._id
			});
			return {
				undone: true,
				description: frame.description,
				studentIds: frame.prevEntries.map((prev) => prev.studentId)
			};
		}

		await ctx.db.patch(doc._id, {
			recentOps: [],
			updatedAt: now,
			updatedBy: viewer._id
		});
		return { undone: false, description: null, studentIds: [] };
	}
});

export const updateHistoryEntry = eslStaffMutation({
	args: {
		classId: v.id('esl_classes'),
		semesterId: v.id('esl_semesters'),
		date: v.string(),
		studentId: v.id('esl_students'),
		att: v.optional(attendanceValidator),
		plus: v.optional(v.number()),
		minus: v.optional(v.number()),
		noBook: v.optional(v.boolean()),
		noHw: v.optional(v.boolean()),
		e2eTag: v.optional(v.string())
	},
	handler: async (ctx, args) => {
		const { viewer, classRecord } = await requireAssignedTeacherOrEslAdmin(ctx, args.classId);
		if (!isValidEslDate(args.date)) throw new Error('Date must be YYYY-MM-DD.');
		for (const n of [args.plus, args.minus]) {
			if (n !== undefined && (!Number.isInteger(n) || n < 0)) {
				throw new Error('Point values must be non-negative integers.');
			}
		}
		const student = await ctx.db.get(args.studentId);
		const doc = await ctx.db
			.query('esl_classroom_sessions')
			.withIndex('by_class_date', (q) => q.eq('classId', args.classId).eq('date', args.date))
			.first();
		const existingEntry = doc?.entries.find((e) => e.studentId === args.studentId);
		if ((!student || student.cohortId !== classRecord.cohortId) && !existingEntry) {
			throw new Error('Student does not belong to this cohort.');
		}
		const now = Date.now();
		const entry: Doc<'esl_classroom_sessions'>['entries'][number] = {
			...(existingEntry ?? {
				studentId: args.studentId,
				schoolStudentId: student?.schoolStudentId ?? ''
			}),
			...(args.att !== undefined ? { att: args.att } : {}),
			...(args.plus !== undefined ? { plus: args.plus } : {}),
			...(args.minus !== undefined ? { minus: args.minus } : {}),
			...(args.noBook !== undefined ? { noBook: args.noBook } : {}),
			...(args.noHw !== undefined ? { noHw: args.noHw } : {})
		};
		if (args.att !== undefined) {
			if (args.att === 'late' || args.att === 'excused_late') {
				entry.lateAt = existingEntry?.lateAt ?? now;
			} else {
				delete entry.lateAt;
			}
		}
		const entries = (doc?.entries ?? []).filter((e) => e.studentId !== args.studentId);
		if (!isDefaultClassroomEntry(entry)) entries.push(entry);
		if (doc) {
			await ctx.db.patch(doc._id, {
				entries,
				semesterId: args.semesterId,
				...(args.att === undefined ? {} : { attendanceTakenAt: now }),
				updatedAt: now,
				updatedBy: viewer._id,
				...(args.e2eTag !== undefined ? { e2eTag: args.e2eTag } : {})
			});
		} else {
			await ctx.db.insert('esl_classroom_sessions', {
				classId: args.classId,
				semesterId: args.semesterId,
				date: args.date,
				entries,
				...(args.att === undefined ? {} : { attendanceTakenAt: now }),
				updatedAt: now,
				updatedBy: viewer._id,
				...(args.e2eTag !== undefined ? { e2eTag: args.e2eTag } : {})
			});
		}
		return null;
	}
});

export const issueDemerit = eslStaffMutation({
	args: {
		classId: v.id('esl_classes'),
		semesterId: v.id('esl_semesters'),
		studentId: v.id('esl_students'),
		trigger: v.union(v.literal('noBook'), v.literal('noHw')),
		incidentDate: v.optional(v.string()),
		note: v.optional(v.string()),
		e2eTag: v.optional(v.string())
	},
	handler: async (ctx, args) => {
		const { viewer, classRecord } = await requireAssignedTeacherOrEslAdmin(ctx, args.classId);
		if (args.incidentDate !== undefined && !isValidEslDate(args.incidentDate)) {
			throw new Error('Incident date must be YYYY-MM-DD.');
		}
		const trimmedNote = args.note?.trim();
		if (trimmedNote && trimmedNote.length > MAX_VIOLATION_NOTE_LENGTH) {
			throw new Error(`Note must be at most ${MAX_VIOLATION_NOTE_LENGTH} characters.`);
		}
		const student = await ctx.db.get(args.studentId);
		if (!student || student.cohortId !== classRecord.cohortId)
			throw new Error('Student does not belong to this cohort.');
		const saved = await ctx.db
			.query('esl_classroom_settings')
			.withIndex('by_classId', (q) => q.eq('classId', args.classId))
			.first();
		const settings = { ...DEFAULT_CLASSROOM_SETTINGS, ...saved };
		const sessions = await ctx.db
			.query('esl_classroom_sessions')
			.withIndex('by_class_semester_date', (q) =>
				q.eq('classId', args.classId).eq('semesterId', args.semesterId)
			)
			.take(500);
		const demerits = await ctx.db
			.query('esl_demerits')
			.withIndex('by_class_semester_student', (q) =>
				q
					.eq('classId', args.classId)
					.eq('semesterId', args.semesterId)
					.eq('studentId', args.studentId)
			)
			.take(500);
		const consumed = new Set(
			demerits
				.filter((d) => d.trigger === args.trigger && d.revokedAt === undefined)
				.flatMap((d) => d.consumedDates)
		);
		const dates = sessions
			.filter((s) => s.entries.some((e) => e.studentId === args.studentId && e[args.trigger]))
			.map((s) => s.date)
			.filter((d) => !consumed.has(d))
			.sort();
		const threshold = args.trigger === 'noBook' ? settings.thresholdM : settings.thresholdW;
		if (dates.length < threshold)
			throw new Error('Not enough unconsumed dates to issue a violation.');
		const consumedDates = dates.slice(0, threshold);
		const activePoints = demerits.filter(
			(d) => d.kind === 'point' && d.revokedAt === undefined
		).length;
		const kind = activePoints < settings.demeritPointCap ? 'point' : 'official';
		const reason =
			args.trigger === 'noBook'
				? buildNoBookReason(consumedDates.length)
				: buildNoHwReason(consumedDates.length);
		const incidentDate = args.incidentDate ?? consumedDates[consumedDates.length - 1];
		const demeritId = await ctx.db.insert('esl_demerits', {
			classId: args.classId,
			semesterId: args.semesterId,
			studentId: args.studentId,
			schoolStudentId: student.schoolStudentId,
			trigger: args.trigger,
			kind,
			consumedDates,
			reasons: [reason],
			...(incidentDate ? { incidentDate } : {}),
			...(trimmedNote ? { note: trimmedNote } : {}),
			...(kind === 'point' ? { printStatus: 'queued' as const } : {}),
			issuedAt: Date.now(),
			issuedBy: viewer._id,
			...(args.e2eTag ? { e2eTag: args.e2eTag } : {})
		});
		return { demeritId, kind, consumedDates };
	}
});

export const issueManualViolations = eslStaffMutation({
	args: {
		classId: v.id('esl_classes'),
		semesterId: v.id('esl_semesters'),
		studentIds: v.array(v.id('esl_students')),
		reasons: v.array(violationReasonValidator),
		incidentDate: v.string(),
		period: v.optional(v.number()),
		note: v.optional(v.string()),
		e2eTag: v.optional(v.string())
	},
	handler: async (ctx, args) => {
		const { viewer, classRecord } = await requireAssignedTeacherOrEslAdmin(ctx, args.classId);
		const semester = await ctx.db.get(args.semesterId);
		if (!semester) throw new Error('Semester not found.');
		if (!isValidEslDate(args.incidentDate)) {
			throw new Error('Incident date must be YYYY-MM-DD.');
		}
		if (
			args.period !== undefined &&
			(!Number.isInteger(args.period) || args.period < 1 || args.period > 8)
		) {
			throw new Error('Period must be an integer between 1 and 8.');
		}
		const uniqueStudentIds = [...new Set(args.studentIds)];
		if (uniqueStudentIds.length === 0) {
			throw new Error('Select at least one student.');
		}
		const normalizedReasons = args.reasons.map(normalizeViolationReason);
		const reasonError = validateViolationReasons(normalizedReasons);
		if (reasonError) throw new Error(reasonError);
		const trimmedNote = args.note?.trim();
		if (trimmedNote && trimmedNote.length > MAX_VIOLATION_NOTE_LENGTH) {
			throw new Error(`Note must be at most ${MAX_VIOLATION_NOTE_LENGTH} characters.`);
		}

		const cohortStudents = await ctx.db
			.query('esl_students')
			.withIndex('by_cohortId', (q) => q.eq('cohortId', classRecord.cohortId))
			.take(500);
		const studentById = new Map(cohortStudents.map((s) => [s._id, s]));
		for (const studentId of uniqueStudentIds) {
			if (!studentById.has(studentId)) {
				throw new Error('Student does not belong to this cohort.');
			}
		}

		const saved = await ctx.db
			.query('esl_classroom_settings')
			.withIndex('by_classId', (q) => q.eq('classId', args.classId))
			.first();
		const cap = saved?.demeritPointCap ?? DEFAULT_CLASSROOM_SETTINGS.demeritPointCap;
		const baseNow = Date.now();
		const results: Array<{
			demeritId: Id<'esl_demerits'>;
			studentId: Id<'esl_students'>;
			kind: 'point' | 'official';
			sequenceNumber: number | null;
		}> = [];

		for (let idx = 0; idx < uniqueStudentIds.length; idx++) {
			const studentId = uniqueStudentIds[idx];
			const student = studentById.get(studentId)!;
			const existing = await ctx.db
				.query('esl_demerits')
				.withIndex('by_class_semester_student', (q) =>
					q.eq('classId', args.classId).eq('semesterId', args.semesterId).eq('studentId', studentId)
				)
				.take(500);
			const activePoints = existing.filter(
				(d) => d.kind === 'point' && d.revokedAt === undefined
			).length;
			const kind: 'point' | 'official' = activePoints < cap ? 'point' : 'official';
			const demeritId = await ctx.db.insert('esl_demerits', {
				classId: args.classId,
				semesterId: args.semesterId,
				studentId,
				schoolStudentId: student.schoolStudentId,
				trigger: 'manual',
				kind,
				consumedDates: [],
				reasons: normalizedReasons,
				incidentDate: args.incidentDate,
				...(args.period !== undefined ? { period: args.period } : {}),
				...(trimmedNote ? { note: trimmedNote } : {}),
				...(kind === 'point' ? { printStatus: 'queued' as const } : {}),
				issuedAt: baseNow + idx,
				issuedBy: viewer._id,
				...(args.e2eTag ? { e2eTag: args.e2eTag } : {})
			});
			results.push({
				demeritId,
				studentId,
				kind,
				sequenceNumber: kind === 'point' ? activePoints + 1 : null
			});
		}

		return { results };
	}
});

export const setViolationPrintStatus = eslStaffMutation({
	args: {
		demeritIds: v.array(v.id('esl_demerits')),
		action: v.union(v.literal('queue'), v.literal('mark_printed'), v.literal('dismiss'))
	},
	handler: async (ctx, args) => {
		const uniqueIds = [...new Set(args.demeritIds)];
		if (uniqueIds.length === 0) return { updatedCount: 0 };

		const docs = await Promise.all(uniqueIds.map((id) => ctx.db.get(id)));
		const validDocs: Doc<'esl_demerits'>[] = [];
		for (const doc of docs) {
			if (!doc) throw new Error('Violation record not found.');
			validDocs.push(doc);
		}

		const uniqueClassIds = [...new Set(validDocs.map((doc) => doc.classId))];
		for (const classId of uniqueClassIds) {
			await requireAssignedTeacherOrEslAdmin(ctx, classId);
		}

		const now = Date.now();
		for (const doc of validDocs) {
			if (args.action === 'queue' || args.action === 'mark_printed') {
				if (doc.revokedAt !== undefined) {
					throw new Error('Revoked violations cannot be printed or queued.');
				}
				if (doc.kind !== 'point') {
					throw new Error(
						'Official Warnings (4th+) use a separate sheet and cannot be added to Violation Slips.'
					);
				}
			}
			if (args.action === 'queue') {
				await ctx.db.patch(doc._id, { printStatus: 'queued' });
			} else if (args.action === 'mark_printed') {
				await ctx.db.patch(doc._id, { printStatus: 'printed', printedAt: now });
			} else {
				await ctx.db.patch(doc._id, { printStatus: undefined });
			}
		}

		return { updatedCount: validDocs.length };
	}
});

export const revokeDemerit = eslStaffMutation({
	args: { demeritId: v.id('esl_demerits'), reason: v.optional(v.string()) },
	handler: async (ctx, args) => {
		const doc = await ctx.db.get(args.demeritId);
		if (!doc) throw new Error('Violation not found.');
		const { viewer } = await requireAssignedTeacherOrEslAdmin(ctx, doc.classId);
		if (doc.revokedAt !== undefined) throw new Error('Violation is already revoked.');
		await ctx.db.patch(doc._id, {
			revokedAt: Date.now(),
			revokedBy: viewer._id,
			revokeReason: args.reason,
			printStatus: undefined
		});
		return null;
	}
});

export const getViolationSlipsWorkspace = eslStaffQuery({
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

		const [prefsDoc, rawClasses] = await Promise.all([
			ctx.db
				.query('esl_teacher_preferences')
				.withIndex('by_userId', (q) => q.eq('userId', viewer._id))
				.first(),
			effectiveScope === 'mine'
				? ctx.db
						.query('esl_classes')
						.withIndex('by_teacherId', (q) => q.eq('teacherId', viewer._id))
						.take(200)
				: ctx.db.query('esl_classes').take(500)
		]);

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
						.take(500)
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
				const [settingsDoc, rawMeetings, classDemerits] = await Promise.all([
					ctx.db
						.query('esl_classroom_settings')
						.withIndex('by_classId', (q) => q.eq('classId', cls._id))
						.first(),
					ctx.db
						.query('esl_class_meetings')
						.withIndex('by_classId', (q) => q.eq('classId', cls._id))
						.take(50),
					semester
						? ctx.db
								.query('esl_demerits')
								.withIndex('by_class_semester', (q) =>
									q.eq('classId', cls._id).eq('semesterId', semester._id)
								)
								.take(500)
						: Promise.resolve([])
				]);
				return { cls, cohort, semester, settingsDoc, rawMeetings, classDemerits };
			})
		);

		type EnrichedSlip = {
			demeritId: Id<'esl_demerits'>;
			classId: Id<'esl_classes'>;
			className: string;
			semesterId: Id<'esl_semesters'>;
			studentId: Id<'esl_students'>;
			chineseName: string;
			englishName?: string;
			schoolStudentId: string;
			homeroom: string | null;
			teacherName: string;
			trigger: 'noBook' | 'noHw' | 'manual';
			reasons: ReturnType<typeof resolveViolationReasons>;
			consumedDates: string[];
			incidentDate?: string;
			period?: number;
			note?: string;
			timesRecorded: number;
			pointCap: number;
			issuedAt: number;
			printStatus?: 'queued' | 'printed';
			printedAt?: number;
		};

		const viewerName = displayStaffName(viewer.name);
		const queuedSlips: EnrichedSlip[] = [];
		const recentPrintedSlips: EnrichedSlip[] = [];

		const classes = classDetails.map(
			({ cls, cohort, semester, settingsDoc, rawMeetings, classDemerits }) => {
				const thresholdM = settingsDoc?.thresholdM ?? DEFAULT_CLASSROOM_SETTINGS.thresholdM;
				const thresholdW = settingsDoc?.thresholdW ?? DEFAULT_CLASSROOM_SETTINGS.thresholdW;
				const pointCap = settingsDoc?.demeritPointCap ?? DEFAULT_CLASSROOM_SETTINGS.demeritPointCap;
				const assignedTeacher = cls.teacherId ? teacherById.get(cls.teacherId) : undefined;
				const teacherName = cls.teacherId ? displayStaffName(assignedTeacher?.name) : viewerName;

				const sequenceById = computeViolationSequenceNumbers(classDemerits);
				const activeCountByStudent = new Map<Id<'esl_students'>, number>();
				for (const doc of classDemerits) {
					if (doc.revokedAt !== undefined || doc.kind !== 'point') continue;
					activeCountByStudent.set(
						doc.studentId,
						(activeCountByStudent.get(doc.studentId) ?? 0) + 1
					);
				}

				const cohortStudents = studentsByCohort.get(cls.cohortId) ?? [];
				const studentById = new Map(cohortStudents.map((s) => [s._id, s]));

				if (semester) {
					for (const doc of classDemerits) {
						if (doc.revokedAt !== undefined || doc.kind !== 'point') continue;
						const student = studentById.get(doc.studentId);
						const homeroom = student?.chineseClass
							? deriveHomeroom(cohort.grade, student.chineseClass)
							: null;
						const slip: EnrichedSlip = {
							demeritId: doc._id,
							classId: cls._id,
							className: cls.name,
							semesterId: doc.semesterId,
							studentId: doc.studentId,
							chineseName: student?.chineseName ?? doc.schoolStudentId,
							...(student?.englishName ? { englishName: student.englishName } : {}),
							schoolStudentId: doc.schoolStudentId,
							homeroom,
							teacherName,
							trigger: doc.trigger,
							reasons: resolveViolationReasons(doc),
							consumedDates: [...doc.consumedDates],
							...(doc.incidentDate ? { incidentDate: doc.incidentDate } : {}),
							...(doc.period !== undefined ? { period: doc.period } : {}),
							...(doc.note ? { note: doc.note } : {}),
							timesRecorded: sequenceById.get(doc._id) ?? 1,
							pointCap,
							issuedAt: doc.issuedAt,
							...(doc.printStatus ? { printStatus: doc.printStatus } : {}),
							...(doc.printedAt !== undefined ? { printedAt: doc.printedAt } : {})
						};
						if (doc.printStatus === 'queued') {
							queuedSlips.push(slip);
						} else {
							recentPrintedSlips.push(slip);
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
						homeroom: s.chineseClass ? deriveHomeroom(cohort.grade, s.chineseClass) : null,
						activeViolationCount: activeCountByStudent.get(s._id) ?? 0
					}));

				const meetings = rawMeetings
					.filter((m) => m.year === cohort.year)
					.map((m) => ({ day: m.day as EslDay, period: m.period }));

				const semesterEvents = semester ? (eventsBySemesterId.get(semester._id) ?? []) : [];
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
									semesterEnd: (() => {
										const derivedEnd = deriveEffectiveSemesterEnd(semester.term, semesterEvents);
										return derivedEnd && derivedEnd >= semester.startDate
											? derivedEnd
											: args.todayDate >= semester.startDate
												? args.todayDate
												: semester.startDate;
									})(),
									term: semester.term,
									fromDate: semester.startDate,
									toDate: (() => {
										const derivedEnd = deriveEffectiveSemesterEnd(semester.term, semesterEvents);
										return derivedEnd && derivedEnd >= semester.startDate
											? derivedEnd
											: args.todayDate >= semester.startDate
												? args.todayDate
												: semester.startDate;
									})()
								})
							)
						: [];

				return {
					_id: cls._id,
					name: cls.name,
					type: cls.type,
					grade: cohort.grade,
					year: cohort.year,
					teacherName,
					semesterId: semester?._id ?? null,
					thresholdM,
					thresholdW,
					demeritPointCap: pointCap,
					meetings,
					scheduledSlots,
					students: activeStudents
				};
			}
		);

		queuedSlips.sort((a, b) => b.issuedAt - a.issuedAt);
		recentPrintedSlips.sort((a, b) => (b.printedAt ?? b.issuedAt) - (a.printedAt ?? a.issuedAt));

		return {
			viewerId: viewer._id,
			viewerName,
			isEslAdmin: admin,
			scope: effectiveScope,
			customViolationReasons: prefsDoc?.customViolationReasons ?? [],
			classes,
			queuedSlips,
			recentPrintedSlips: recentPrintedSlips.slice(0, 50)
		};
	}
});

export const getHubScheduleStatus = eslStaffQuery({
	args: { todayDate: v.string(), minutesNow: v.number() },
	handler: async (ctx, args) => {
		const viewer = ctx.user;
		if (!isValidEslDate(args.todayDate)) throw new Error('Date must be YYYY-MM-DD.');

		const classes = await ctx.db
			.query('esl_classes')
			.withIndex('by_teacherId', (q) => q.eq('teacherId', viewer._id))
			.take(200);
		const valid: { cls: Doc<'esl_classes'>; cohort: Doc<'esl_cohorts'> }[] = [];
		for (const cls of classes) {
			if (cls.status !== 'active') continue;
			const cohort = await ctx.db.get(cls.cohortId);
			if (cohort?.status === 'active') valid.push({ cls, cohort });
		}

		const years = [...new Set(valid.map((x) => x.cohort.year))];
		const rangeEnd = Array.from({ length: 7 }, (_, i) => i).reduce(
			(d) => nextEslDate(d),
			args.todayDate
		);

		type Candidate = {
			row: ScheduleDayRow;
			cls: Doc<'esl_classes'>;
			window: NonNullable<ReturnType<typeof classWindowForPeriod>>;
		};
		const candidates: Candidate[] = [];

		for (const year of years) {
			const semesters = await ctx.db
				.query('esl_semesters')
				.withIndex('by_year_term', (q) => q.eq('year', year))
				.take(20);
			const semester = resolveSemesterForDate(semesters, args.todayDate);
			if (!semester) continue;

			const meetings: ScheduleMeetingInput[] = [];
			for (const { cls, cohort } of valid.filter((x) => x.cohort.year === year)) {
				const classMeetings = await ctx.db
					.query('esl_class_meetings')
					.withIndex('by_classId', (q) => q.eq('classId', cls._id))
					.take(100);
				for (const m of classMeetings) {
					if (m.year === year) {
						meetings.push({
							classId: cls._id,
							type: cls.type,
							cohortGrade: cohort.grade,
							day: m.day as ScheduleMeetingInput['day'],
							period: m.period
						});
					}
				}
			}

			const rawEvents = await ctx.db
				.query('esl_events')
				.withIndex('by_semester', (q) => q.eq('semesterId', semester._id))
				.take(500);
			const events: ScheduleEventInput[] = rawEvents.map((e) => ({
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

			const derivedEnd = deriveEffectiveSemesterEnd(semester.term, events);
			const semesterEnd =
				derivedEnd && derivedEnd >= semester.startDate
					? derivedEnd
					: rangeEnd >= semester.startDate
						? rangeEnd
						: semester.startDate;

			const rows = buildTeacherDayRows({
				meetings,
				events,
				semesterStart: semester.startDate,
				semesterEnd,
				term: semester.term,
				fromDate: args.todayDate,
				toDate: rangeEnd
			});

			for (const row of rows) {
				const isTeach =
					row.status === 'teaching' ||
					row.status === 'oral_exam' ||
					(row.status === 'partial' && !row.outOfWindow);
				if (!isTeach) continue;
				const match = valid.find((x) => x.cls._id === row.classId);
				const window = classWindowForPeriod(row.period);
				if (match && window) {
					candidates.push({ row, cls: match.cls, window });
				}
			}
		}

		const currentMatches = candidates
			.filter(
				(x) =>
					x.row.date === args.todayDate &&
					x.window.windowStartMin <= args.minutesNow &&
					args.minutesNow < x.window.windowEndMin
			)
			.sort((a, b) => {
				// Prefer an in-progress or starting-soon class over a prior period in its 5-min post-bell grace.
				const aEnded = args.minutesNow >= a.window.endMin ? 1 : 0;
				const bEnded = args.minutesNow >= b.window.endMin ? 1 : 0;
				return aEnded - bEnded || a.row.period - b.row.period;
			});
		const current = currentMatches[0] ?? null;

		const next =
			candidates
				.filter(
					(x) =>
						(!current ||
							x.cls._id !== current.cls._id ||
							x.row.date !== current.row.date ||
							x.row.period !== current.row.period) &&
						(x.row.date > args.todayDate ||
							(x.row.date === args.todayDate && x.window.startMin > args.minutesNow))
				)
				.sort((a, b) => a.row.date.localeCompare(b.row.date) || a.row.period - b.row.period)[0] ??
			null;

		const shape = (item: Candidate | null) => {
			if (!item) return null;
			const times = eslPeriodTimes(item.row.period);
			return {
				classId: item.cls._id,
				className: item.cls.name,
				room: item.cls.room ?? null,
				period: item.row.period,
				date: item.row.date,
				startTime: times?.start ?? '',
				endTime: times?.end ?? ''
			};
		};

		return { currentClass: shape(current), nextClass: shape(next) };
	}
});
