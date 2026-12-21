import { mutation, query, type QueryCtx } from '../_generated/server';
import { v } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import { displayStaffName } from '../shared/staff_name';
import { serializeSetExportJson, type ImportedQuestionInput } from '../shared/games/import_export';
import { formatUnitsSummary } from '../shared/games/curriculum';
import {
	assertCanEditSet,
	assertCanReadSet,
	attachMediaRefs,
	canEditSet,
	releaseMediaRefsAndSweep,
	requireGameAccess,
	type GameAccess
} from './_auth';
import {
	gameGradeValidator,
	gameTrackValidator,
	gameVisibilityValidator,
	normalizeSetMetadata
} from './_validators';

type SetFilters = {
	search?: string;
	tag?: string;
	unit?: number;
};

function matchesSetFilters(set: Doc<'game_sets'>, filters: SetFilters): boolean {
	if (filters.unit !== undefined && !(set.units ?? []).includes(filters.unit)) return false;
	if (filters.tag) {
		const targetTag = filters.tag.trim().toLowerCase();
		if (targetTag && !set.tags.includes(targetTag)) return false;
	}
	if (filters.search) {
		const needle = filters.search.trim().toLowerCase();
		if (needle) {
			const unitTokens = (set.units ?? []).flatMap((u) => [`unit ${u}`, `u${u}`]);
			const haystacks = [
				set.title,
				set.description ?? '',
				formatUnitsSummary(set.units),
				...unitTokens,
				...set.tags
			];
			if (!haystacks.some((h) => h.toLowerCase().includes(needle))) return false;
		}
	}
	return true;
}

async function resolveAuthorNames(
	ctx: QueryCtx,
	ownerIds: readonly Id<'users'>[]
): Promise<Map<Id<'users'>, string>> {
	const names = new Map<Id<'users'>, string>();
	const uniqueIds = [...new Set(ownerIds)];
	for (const id of uniqueIds) {
		const user = await ctx.db.get(id);
		names.set(id, displayStaffName(user?.name));
	}
	return names;
}

function projectSetSummary(set: Doc<'game_sets'>, access: GameAccess, authorName: string) {
	return {
		_id: set._id,
		title: set.title,
		description: set.description,
		visibility: set.visibility,
		units: set.units ?? [],
		tags: set.tags,
		questionCount: set.questionCount,
		ownerId: set.ownerId,
		authorName,
		forkedFromSetId: set.forkedFromSetId,
		forkedFromAuthorName: set.forkedFromAuthorName,
		canEdit: canEditSet(access, set),
		isOwner: set.ownerId === access.viewer._id,
		createdAt: set.createdAt,
		updatedAt: set.updatedAt
	};
}

export const listMySets = query({
	args: {
		search: v.optional(v.string()),
		tag: v.optional(v.string()),
		unit: v.optional(v.number())
	},
	handler: async (ctx, args) => {
		const access = await requireGameAccess(ctx);
		const rows = await ctx.db
			.query('game_sets')
			.withIndex('by_department_owner', (q) =>
				q.eq('department', access.department).eq('ownerId', access.viewer._id)
			)
			.collect();

		const filtered = rows
			.filter((row) => matchesSetFilters(row, args))
			.sort((a, b) => b.updatedAt - a.updatedAt);

		const authorName = displayStaffName(access.viewer.name);
		return filtered.map((row) => projectSetSummary(row, access, authorName));
	}
});

export const listLibrarySets = query({
	args: {
		search: v.optional(v.string()),
		tag: v.optional(v.string()),
		unit: v.optional(v.number())
	},
	handler: async (ctx, args) => {
		const access = await requireGameAccess(ctx);
		const rows = await ctx.db
			.query('game_sets')
			.withIndex('by_department_visibility', (q) =>
				q.eq('department', access.department).eq('visibility', 'shared')
			)
			.collect();

		const filtered = rows
			.filter((row) => matchesSetFilters(row, args))
			.sort((a, b) => b.updatedAt - a.updatedAt);

		const authorNames = await resolveAuthorNames(
			ctx,
			filtered.map((row) => row.ownerId)
		);
		return filtered.map((row) =>
			projectSetSummary(row, access, authorNames.get(row.ownerId) ?? 'Unknown teacher')
		);
	}
});

export const getSetWithQuestions = query({
	args: {
		setId: v.id('game_sets')
	},
	handler: async (ctx, args) => {
		const access = await requireGameAccess(ctx);
		const set = await assertCanReadSet(ctx, access, args.setId);
		const owner = await ctx.db.get(set.ownerId);
		const questions = await ctx.db
			.query('game_questions')
			.withIndex('by_setId_order', (q) => q.eq('setId', set._id))
			.collect();

		const uniqueStorageIds = [
			...new Set(
				questions
					.map((q) => q.imageStorageId)
					.filter((id): id is Id<'_storage'> => id !== undefined)
			)
		];
		const urlByStorageId = new Map<Id<'_storage'>, string>();
		for (const storageId of uniqueStorageIds) {
			const url = await ctx.storage.getUrl(storageId);
			if (url) urlByStorageId.set(storageId, url);
		}

		return {
			set: projectSetSummary(set, access, displayStaffName(owner?.name)),
			questions: questions.map((q) => ({
				_id: q._id,
				order: q.order,
				kind: q.kind,
				prompt: q.prompt,
				options: q.options,
				correctIndices: q.correctIndices,
				keepOptionOrder: q.keepOptionOrder,
				modelAnswer: q.modelAnswer,
				imageStorageId: q.imageStorageId,
				imageUrl: q.imageStorageId ? urlByStorageId.get(q.imageStorageId) : undefined,
				updatedAt: q.updatedAt
			}))
		};
	}
});

export const createSet = mutation({
	args: {
		title: v.string(),
		description: v.optional(v.string()),
		visibility: v.optional(gameVisibilityValidator),
		grade: v.optional(gameGradeValidator),
		track: v.optional(gameTrackValidator),
		unit: v.optional(v.string()),
		units: v.optional(v.array(v.number())),
		tags: v.optional(v.array(v.string())),
		e2eTag: v.optional(v.string())
	},
	handler: async (ctx, args) => {
		const access = await requireGameAccess(ctx);
		const meta = normalizeSetMetadata(args);
		const now = Date.now();
		return await ctx.db.insert('game_sets', {
			department: access.department,
			ownerId: access.viewer._id,
			title: meta.title,
			...(meta.description !== undefined ? { description: meta.description } : {}),
			visibility: args.visibility ?? 'private',
			...(args.grade !== undefined ? { grade: args.grade } : {}),
			...(args.track !== undefined ? { track: args.track } : {}),
			...(meta.unit !== undefined ? { unit: meta.unit } : {}),
			...(meta.units.length > 0 ? { units: meta.units } : {}),
			tags: meta.tags,
			questionCount: 0,
			createdAt: now,
			updatedAt: now,
			...(args.e2eTag ? { e2eTag: args.e2eTag } : {})
		});
	}
});

export const updateSet = mutation({
	args: {
		setId: v.id('game_sets'),
		title: v.optional(v.string()),
		description: v.optional(v.string()),
		clearDescription: v.optional(v.boolean()),
		visibility: v.optional(gameVisibilityValidator),
		grade: v.optional(gameGradeValidator),
		clearGrade: v.optional(v.boolean()),
		track: v.optional(gameTrackValidator),
		clearTrack: v.optional(v.boolean()),
		unit: v.optional(v.string()),
		clearUnit: v.optional(v.boolean()),
		units: v.optional(v.array(v.number())),
		tags: v.optional(v.array(v.string()))
	},
	handler: async (ctx, args) => {
		const access = await requireGameAccess(ctx);
		const existing = await assertCanEditSet(ctx, access, args.setId);

		const meta = normalizeSetMetadata({
			title: args.title ?? existing.title,
			description: args.clearDescription ? '' : (args.description ?? existing.description),
			unit: args.clearUnit ? '' : (args.unit ?? existing.unit),
			units: args.units ?? existing.units,
			tags: args.tags ?? existing.tags
		});

		await ctx.db.patch(existing._id, {
			title: meta.title,
			description: meta.description,
			unit: meta.unit,
			units: meta.units.length > 0 ? meta.units : undefined,
			tags: meta.tags,
			visibility: args.visibility ?? existing.visibility,
			grade: args.clearGrade ? undefined : (args.grade ?? existing.grade),
			track: args.clearTrack ? undefined : (args.track ?? existing.track),
			updatedAt: Date.now()
		});
		return existing._id;
	}
});

export const duplicateSet = mutation({
	args: {
		setId: v.id('game_sets'),
		title: v.optional(v.string()),
		e2eTag: v.optional(v.string())
	},
	handler: async (ctx, args) => {
		const access = await requireGameAccess(ctx);
		const source = await assertCanReadSet(ctx, access, args.setId);
		const sourceOwner = await ctx.db.get(source.ownerId);
		const sourceQuestions = await ctx.db
			.query('game_questions')
			.withIndex('by_setId_order', (q) => q.eq('setId', source._id))
			.collect();

		const nextTitle = (args.title?.trim() || `${source.title} (Copy)`).slice(0, 120);
		const now = Date.now();
		const newSetId = await ctx.db.insert('game_sets', {
			department: access.department,
			ownerId: access.viewer._id,
			title: nextTitle,
			...(source.description !== undefined ? { description: source.description } : {}),
			visibility: 'private',
			...(source.grade !== undefined ? { grade: source.grade } : {}),
			...(source.track !== undefined ? { track: source.track } : {}),
			...(source.unit !== undefined ? { unit: source.unit } : {}),
			...(source.units !== undefined ? { units: [...source.units] } : {}),
			tags: [...source.tags],
			questionCount: sourceQuestions.length,
			forkedFromSetId: source._id,
			forkedFromAuthorName: displayStaffName(sourceOwner?.name),
			createdAt: now,
			updatedAt: now,
			...(args.e2eTag ? { e2eTag: args.e2eTag } : {})
		});

		for (const q of sourceQuestions) {
			const newQuestionId = await ctx.db.insert('game_questions', {
				setId: newSetId,
				department: access.department,
				order: q.order,
				kind: q.kind,
				prompt: q.prompt,
				...(q.options !== undefined ? { options: [...q.options] } : {}),
				...(q.correctIndices !== undefined ? { correctIndices: [...q.correctIndices] } : {}),
				...(q.keepOptionOrder !== undefined ? { keepOptionOrder: q.keepOptionOrder } : {}),
				...(q.modelAnswer !== undefined ? { modelAnswer: q.modelAnswer } : {}),
				...(q.imageStorageId !== undefined ? { imageStorageId: q.imageStorageId } : {}),
				createdAt: now,
				updatedAt: now,
				...(args.e2eTag ? { e2eTag: args.e2eTag } : {})
			});
			if (q.imageStorageId) {
				await attachMediaRefs(ctx, [q.imageStorageId], 'question', newQuestionId, args.e2eTag);
			}
		}

		return newSetId;
	}
});

export const deleteSet = mutation({
	args: {
		setId: v.id('game_sets')
	},
	handler: async (ctx, args) => {
		const access = await requireGameAccess(ctx);
		const set = await assertCanEditSet(ctx, access, args.setId);
		const questions = await ctx.db
			.query('game_questions')
			.withIndex('by_setId_order', (q) => q.eq('setId', set._id))
			.collect();

		for (const q of questions) {
			await releaseMediaRefsAndSweep(ctx, 'question', q._id);
			await ctx.db.delete(q._id);
		}
		await ctx.db.delete(set._id);
		return { deletedQuestions: questions.length };
	}
});

export const exportSetJson = query({
	args: {
		setId: v.id('game_sets')
	},
	handler: async (ctx, args) => {
		const access = await requireGameAccess(ctx);
		const set = await assertCanReadSet(ctx, access, args.setId);
		const rows = await ctx.db
			.query('game_questions')
			.withIndex('by_setId_order', (q) => q.eq('setId', set._id))
			.collect();

		const questions: ImportedQuestionInput[] = rows.map((q) =>
			q.kind === 'multiple_choice'
				? {
						kind: 'multiple_choice',
						prompt: q.prompt,
						options: q.options ?? [],
						correctIndices: q.correctIndices ?? [],
						...(q.keepOptionOrder !== undefined ? { keepOptionOrder: q.keepOptionOrder } : {})
					}
				: {
						kind: 'open_prompt',
						prompt: q.prompt,
						modelAnswer: q.modelAnswer ?? ''
					}
		);

		return serializeSetExportJson(
			{
				title: set.title,
				...(set.description !== undefined ? { description: set.description } : {}),
				...(set.grade !== undefined ? { grade: set.grade } : {}),
				...(set.track !== undefined ? { track: set.track } : {}),
				...(set.unit !== undefined ? { unit: set.unit } : {}),
				...(set.units !== undefined ? { units: [...set.units] } : {}),
				tags: set.tags
			},
			questions
		);
	}
});
