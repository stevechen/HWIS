import { v } from 'convex/values';
import { gameMutation } from './_auth';

export const generateUploadUrl = gameMutation({
	args: {},
	handler: async (ctx) => {
		return await ctx.storage.generateUploadUrl();
	}
});

/**
 * Deletes a freshly uploaded image only if no question or session references it.
 */
export const discardUnusedUpload = gameMutation({
	args: {
		storageId: v.id('_storage')
	},
	handler: async (ctx, args) => {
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
