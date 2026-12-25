import { mutation } from '../_generated/server';
import { v } from 'convex/values';
import { requireGameAccess } from './_auth';

export const generateUploadUrl = mutation({
	args: {},
	handler: async (ctx) => {
		await requireGameAccess(ctx);
		return await ctx.storage.generateUploadUrl();
	}
});

/**
 * Deletes a freshly uploaded image only if no question or session references it.
 */
export const discardUnusedUpload = mutation({
	args: {
		storageId: v.id('_storage')
	},
	handler: async (ctx, args) => {
		await requireGameAccess(ctx);
		const ref = await ctx.db
			.query('game_media_refs')
			.withIndex('by_storageId', (q) => q.eq('storageId', args.storageId))
			.first();
		if (ref) {
			return { deleted: false };
		}
		await ctx.storage.delete(args.storageId);
		return { deleted: true };
	}
});
