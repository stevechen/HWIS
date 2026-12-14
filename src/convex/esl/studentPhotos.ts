import { paginationOptsValidator } from 'convex/server';
import { v } from 'convex/values';
import { internalMutation, internalQuery } from '../_generated/server';
import { requireEslStaff } from '../auth';

/**
 * Authorize the caller of `studentPhotosNode.syncFromDrive` as active ESL staff.
 */
export const requirePhotoSyncActor = internalQuery({
	args: {},
	handler: async (ctx) => {
		const viewer = await requireEslStaff(ctx);
		return { viewerId: viewer._id };
	}
});

/**
 * Read one page of ESL students with only the fields needed to reconcile
 * `<schoolStudentId>.<ext>` Drive photo file IDs.
 */
export const listStudentsPageForPhotoSync = internalQuery({
	args: {
		paginationOpts: paginationOptsValidator
	},
	handler: async (ctx, args) => {
		const result = await ctx.db.query('esl_students').paginate(args.paginationOpts);
		return {
			page: result.page.map((student) => ({
				_id: student._id,
				schoolStudentId: student.schoolStudentId,
				photoDriveFileId: student.photoDriveFileId
			})),
			isDone: result.isDone,
			continueCursor: result.continueCursor
		};
	}
});

/**
 * Apply one bounded batch of `photoDriveFileId` updates computed by the Drive
 * sync action. Passing `null` clears the link when a photo is removed from Drive.
 */
export const applyPhotoSyncBatch = internalMutation({
	args: {
		updates: v.array(
			v.object({
				studentId: v.id('esl_students'),
				photoDriveFileId: v.union(v.string(), v.null())
			})
		)
	},
	handler: async (ctx, args) => {
		let patched = 0;
		for (const update of args.updates) {
			const existing = await ctx.db.get(update.studentId);
			if (!existing) continue;
			await ctx.db.patch(update.studentId, {
				photoDriveFileId: update.photoDriveFileId ?? undefined
			});
			patched += 1;
		}
		return { patched };
	}
});
