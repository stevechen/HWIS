import { mutation, query } from '../_generated/server';
import { v } from 'convex/values';
import { assertCanReadSet, canReadSet, requireGameAccess } from './_auth';
import { gameConfigValidator, gameTemplateIdValidator } from './_validators';
import { validateGameConfig } from '../shared/games/registry';

export const listMyPresets = query({
	args: {},
	handler: async (ctx) => {
		const access = await requireGameAccess(ctx);
		const rows = await ctx.db
			.query('game_presets')
			.withIndex('by_department_owner', (q) =>
				q.eq('department', access.department).eq('ownerId', access.viewer._id)
			)
			.collect();

		const sorted = rows.sort((a, b) => b.updatedAt - a.updatedAt);
		const results = [];
		for (const preset of sorted) {
			const sets = [];
			let totalQuestions = 0;
			let missingCount = 0;
			for (const setId of preset.setIds) {
				const doc = await ctx.db.get(setId);
				if (!doc || !canReadSet(access, doc)) {
					missingCount += 1;
					sets.push({ _id: setId, title: 'Unavailable set', questionCount: 0, missing: true });
				} else {
					totalQuestions += doc.questionCount;
					sets.push({
						_id: doc._id,
						title: doc.title,
						questionCount: doc.questionCount,
						missing: false
					});
				}
			}
			results.push({
				_id: preset._id,
				title: preset.title,
				templateId: preset.templateId,
				setIds: preset.setIds,
				sets,
				totalQuestions,
				missingCount,
				config: preset.config,
				createdAt: preset.createdAt,
				updatedAt: preset.updatedAt
			});
		}
		return results;
	}
});

export const createPreset = mutation({
	args: {
		title: v.string(),
		templateId: gameTemplateIdValidator,
		setIds: v.array(v.id('game_sets')),
		config: gameConfigValidator,
		e2eTag: v.optional(v.string())
	},
	handler: async (ctx, args) => {
		const access = await requireGameAccess(ctx);
		const title = args.title.trim();
		if (!title) throw new Error('Saved game title is required.');
		if (title.length > 120) throw new Error('Title must be at most 120 characters.');
		const uniqueSetIds = [...new Set(args.setIds)];
		if (uniqueSetIds.length === 0) {
			throw new Error('Select at least one question set.');
		}
		let firstE2eTag: string | undefined;
		for (const setId of uniqueSetIds) {
			const set = await assertCanReadSet(ctx, access, setId);
			if (firstE2eTag === undefined && set.e2eTag) firstE2eTag = set.e2eTag;
		}
		if (args.config.templateId !== args.templateId) {
			throw new Error('Config template must match the preset template.');
		}
		const configError = validateGameConfig(args.config);
		if (configError) throw new Error(configError);

		const e2eTag = args.e2eTag ?? firstE2eTag;
		const now = Date.now();
		return await ctx.db.insert('game_presets', {
			department: access.department,
			ownerId: access.viewer._id,
			title,
			templateId: args.templateId,
			setIds: uniqueSetIds,
			config: args.config,
			createdAt: now,
			updatedAt: now,
			...(e2eTag ? { e2eTag } : {})
		});
	}
});

export const updatePreset = mutation({
	args: {
		presetId: v.id('game_presets'),
		title: v.optional(v.string()),
		setIds: v.optional(v.array(v.id('game_sets'))),
		config: v.optional(gameConfigValidator)
	},
	handler: async (ctx, args) => {
		const access = await requireGameAccess(ctx);
		const existing = await ctx.db.get(args.presetId);
		if (
			!existing ||
			existing.department !== access.department ||
			existing.ownerId !== access.viewer._id
		) {
			throw new Error('Saved game not found.');
		}

		const nextTitle = (args.title ?? existing.title).trim();
		if (!nextTitle) throw new Error('Saved game title is required.');
		if (nextTitle.length > 120) throw new Error('Title must be at most 120 characters.');

		const nextSetIds = args.setIds ? [...new Set(args.setIds)] : existing.setIds;
		if (nextSetIds.length === 0) throw new Error('Select at least one question set.');
		for (const setId of nextSetIds) {
			await assertCanReadSet(ctx, access, setId);
		}

		const nextConfig = args.config ?? existing.config;
		if (nextConfig.templateId !== existing.templateId) {
			throw new Error('Config template must match the preset template.');
		}
		const configError = validateGameConfig(nextConfig);
		if (configError) throw new Error(configError);

		await ctx.db.patch(existing._id, {
			title: nextTitle,
			setIds: nextSetIds,
			config: nextConfig,
			updatedAt: Date.now()
		});
		return existing._id;
	}
});

export const deletePreset = mutation({
	args: {
		presetId: v.id('game_presets')
	},
	handler: async (ctx, args) => {
		const access = await requireGameAccess(ctx);
		const existing = await ctx.db.get(args.presetId);
		if (
			!existing ||
			existing.department !== access.department ||
			existing.ownerId !== access.viewer._id
		) {
			throw new Error('Saved game not found.');
		}
		await ctx.db.delete(existing._id);
		return { deleted: true };
	}
});
