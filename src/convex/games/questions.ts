import { mutation } from '../_generated/server';
import { v } from 'convex/values';
import type { Id } from '../_generated/dataModel';
import {
	assertCanEditSet,
	attachMediaRefs,
	releaseMediaRefsAndSweep,
	requireGameAccess
} from './_auth';
import { gameQuestionKindValidator, validateQuestionPayload } from './_validators';
import { MAX_BULK_IMPORT_ROWS } from '../shared/games/import_export';

export const createQuestion = mutation({
	args: {
		setId: v.id('game_sets'),
		kind: gameQuestionKindValidator,
		prompt: v.string(),
		options: v.optional(v.array(v.string())),
		correctIndices: v.optional(v.array(v.number())),
		keepOptionOrder: v.optional(v.boolean()),
		modelAnswer: v.optional(v.string()),
		imageStorageId: v.optional(v.id('_storage')),
		timeLimitSec: v.optional(v.number()),
		e2eTag: v.optional(v.string())
	},
	handler: async (ctx, args) => {
		const access = await requireGameAccess(ctx);
		const set = await assertCanEditSet(ctx, access, args.setId);
		const validated = validateQuestionPayload(args);

		const existingQuestions = await ctx.db
			.query('game_questions')
			.withIndex('by_setId_order', (q) => q.eq('setId', set._id))
			.collect();
		const nextOrder = existingQuestions.length;
		const now = Date.now();
		const e2eTag = args.e2eTag ?? set.e2eTag;

		const questionId = await ctx.db.insert('game_questions', {
			setId: set._id,
			department: access.department,
			order: nextOrder,
			kind: validated.kind,
			prompt: validated.prompt,
			...(validated.kind === 'multiple_choice'
				? {
						options: validated.options,
						correctIndices: validated.correctIndices,
						keepOptionOrder: validated.keepOptionOrder
					}
				: {
						modelAnswer: validated.modelAnswer
					}),
			...(args.imageStorageId !== undefined ? { imageStorageId: args.imageStorageId } : {}),
			...(validated.timeLimitSec !== undefined ? { timeLimitSec: validated.timeLimitSec } : {}),
			createdAt: now,
			updatedAt: now,
			...(e2eTag ? { e2eTag } : {})
		});

		if (args.imageStorageId) {
			await attachMediaRefs(ctx, [args.imageStorageId], 'question', questionId, e2eTag);
		}

		await ctx.db.patch(set._id, {
			questionCount: existingQuestions.length + 1,
			updatedAt: now
		});

		return questionId;
	}
});

export const updateQuestion = mutation({
	args: {
		questionId: v.id('game_questions'),
		kind: v.optional(gameQuestionKindValidator),
		prompt: v.optional(v.string()),
		options: v.optional(v.array(v.string())),
		correctIndices: v.optional(v.array(v.number())),
		keepOptionOrder: v.optional(v.boolean()),
		modelAnswer: v.optional(v.string()),
		imageStorageId: v.optional(v.id('_storage')),
		clearImage: v.optional(v.boolean()),
		timeLimitSec: v.optional(v.number()),
		clearTimeLimitSec: v.optional(v.boolean())
	},
	handler: async (ctx, args) => {
		const access = await requireGameAccess(ctx);
		const existing = await ctx.db.get(args.questionId);
		if (!existing || existing.department !== access.department) {
			throw new Error('Question not found.');
		}
		const set = await assertCanEditSet(ctx, access, existing.setId);

		const nextKind = args.kind ?? existing.kind;
		const nextTimeLimitSec = args.clearTimeLimitSec
			? undefined
			: (args.timeLimitSec ?? existing.timeLimitSec);
		const validated = validateQuestionPayload({
			kind: nextKind,
			prompt: args.prompt ?? existing.prompt,
			options: args.options ?? existing.options,
			correctIndices: args.correctIndices ?? existing.correctIndices,
			keepOptionOrder: args.keepOptionOrder ?? existing.keepOptionOrder,
			modelAnswer: args.modelAnswer ?? existing.modelAnswer,
			timeLimitSec: nextTimeLimitSec
		});

		const nextImageId: Id<'_storage'> | undefined = args.clearImage
			? undefined
			: (args.imageStorageId ?? existing.imageStorageId);
		const imageChanged = nextImageId !== existing.imageStorageId;

		const now = Date.now();
		await ctx.db.patch(existing._id, {
			kind: validated.kind,
			prompt: validated.prompt,
			options: validated.kind === 'multiple_choice' ? validated.options : undefined,
			correctIndices: validated.kind === 'multiple_choice' ? validated.correctIndices : undefined,
			keepOptionOrder: validated.kind === 'multiple_choice' ? validated.keepOptionOrder : undefined,
			modelAnswer: validated.kind === 'open_prompt' ? validated.modelAnswer : undefined,
			imageStorageId: nextImageId,
			timeLimitSec: validated.timeLimitSec,
			updatedAt: now
		});

		if (imageChanged) {
			await releaseMediaRefsAndSweep(ctx, 'question', existing._id);
			if (nextImageId) {
				await attachMediaRefs(ctx, [nextImageId], 'question', existing._id, existing.e2eTag);
			}
		}

		await ctx.db.patch(set._id, { updatedAt: now });
		return existing._id;
	}
});

export const deleteQuestion = mutation({
	args: {
		questionId: v.id('game_questions')
	},
	handler: async (ctx, args) => {
		const access = await requireGameAccess(ctx);
		const existing = await ctx.db.get(args.questionId);
		if (!existing || existing.department !== access.department) {
			throw new Error('Question not found.');
		}
		const set = await assertCanEditSet(ctx, access, existing.setId);

		await releaseMediaRefsAndSweep(ctx, 'question', existing._id);
		await ctx.db.delete(existing._id);

		const remaining = await ctx.db
			.query('game_questions')
			.withIndex('by_setId_order', (q) => q.eq('setId', set._id))
			.collect();
		for (let i = 0; i < remaining.length; i += 1) {
			if (remaining[i].order !== i) {
				await ctx.db.patch(remaining[i]._id, { order: i });
			}
		}

		await ctx.db.patch(set._id, {
			questionCount: remaining.length,
			updatedAt: Date.now()
		});
		return { questionCount: remaining.length };
	}
});

export const reorderQuestions = mutation({
	args: {
		setId: v.id('game_sets'),
		orderedQuestionIds: v.array(v.id('game_questions'))
	},
	handler: async (ctx, args) => {
		const access = await requireGameAccess(ctx);
		const set = await assertCanEditSet(ctx, access, args.setId);
		const existing = await ctx.db
			.query('game_questions')
			.withIndex('by_setId_order', (q) => q.eq('setId', set._id))
			.collect();

		if (existing.length !== args.orderedQuestionIds.length) {
			throw new Error('Reorder list must include every question in the set exactly once.');
		}
		const existingIds = new Set(existing.map((q) => q._id));
		const seen = new Set<Id<'game_questions'>>();
		for (const id of args.orderedQuestionIds) {
			if (!existingIds.has(id) || seen.has(id)) {
				throw new Error('Reorder list contains invalid or duplicate question IDs.');
			}
			seen.add(id);
		}

		for (let i = 0; i < args.orderedQuestionIds.length; i += 1) {
			const id = args.orderedQuestionIds[i];
			await ctx.db.patch(id, { order: i });
		}
		await ctx.db.patch(set._id, { updatedAt: Date.now() });
		return { count: args.orderedQuestionIds.length };
	}
});

export const bulkImportQuestions = mutation({
	args: {
		setId: v.id('game_sets'),
		questions: v.array(
			v.object({
				kind: gameQuestionKindValidator,
				prompt: v.string(),
				options: v.optional(v.array(v.string())),
				correctIndices: v.optional(v.array(v.number())),
				keepOptionOrder: v.optional(v.boolean()),
				modelAnswer: v.optional(v.string()),
				timeLimitSec: v.optional(v.number())
			})
		)
	},
	handler: async (ctx, args) => {
		const access = await requireGameAccess(ctx);
		const set = await assertCanEditSet(ctx, access, args.setId);

		if (args.questions.length === 0) {
			throw new Error('No questions provided to import.');
		}
		if (args.questions.length > MAX_BULK_IMPORT_ROWS) {
			throw new Error(`Cannot import more than ${MAX_BULK_IMPORT_ROWS} questions at once.`);
		}

		const validated = args.questions.map((item, idx) => {
			try {
				return validateQuestionPayload(item);
			} catch (err) {
				const msg = err instanceof Error ? err.message : 'Invalid question.';
				throw new Error(`Question ${idx + 1}: ${msg}`);
			}
		});

		const existing = await ctx.db
			.query('game_questions')
			.withIndex('by_setId_order', (q) => q.eq('setId', set._id))
			.collect();
		const baseOrder = existing.length;
		const now = Date.now();

		for (let i = 0; i < validated.length; i += 1) {
			const item = validated[i];
			await ctx.db.insert('game_questions', {
				setId: set._id,
				department: access.department,
				order: baseOrder + i,
				kind: item.kind,
				prompt: item.prompt,
				...(item.kind === 'multiple_choice'
					? {
							options: item.options,
							correctIndices: item.correctIndices,
							keepOptionOrder: item.keepOptionOrder
						}
					: {
							modelAnswer: item.modelAnswer
						}),
				...(item.timeLimitSec !== undefined ? { timeLimitSec: item.timeLimitSec } : {}),
				createdAt: now,
				updatedAt: now,
				...(set.e2eTag ? { e2eTag: set.e2eTag } : {})
			});
		}

		const questionCount = baseOrder + validated.length;
		await ctx.db.patch(set._id, {
			questionCount,
			updatedAt: now
		});
		return { importedCount: validated.length, questionCount };
	}
});
