import { mutation, query, type MutationCtx, type QueryCtx } from './_generated/server';
import { v } from 'convex/values';
import type { Id } from './_generated/dataModel';
import { requireAdminRole } from './auth';
import { verifyActiveDisplayToken } from './displays';
import { generateRandomHex } from './shared/display_pairing';
import {
	validateScheduleWindow,
	validateSlideDuration,
	type SlideshowSlide
} from './shared/slideshow';

const slideKindValidator = v.union(
	v.literal('image'),
	v.literal('video'),
	v.literal('leaderboard_houses'),
	v.literal('leaderboard_classes')
);

function parseBoardEnabled(raw: string | undefined): boolean {
	if (!raw) return true;
	try {
		const parsed = JSON.parse(raw) as Record<string, unknown>;
		return typeof parsed.enabled === 'boolean' ? parsed.enabled : true;
	} catch {
		return true;
	}
}

async function readBoardFlags(ctx: QueryCtx | MutationCtx) {
	const [housesRow, classesRow] = await Promise.all([
		ctx.db
			.query('settings')
			.withIndex('by_key', (q) => q.eq('key', 'leaderboard.houses'))
			.first(),
		ctx.db
			.query('settings')
			.withIndex('by_key', (q) => q.eq('key', 'leaderboard.classes'))
			.first()
	]);
	return {
		housesEnabled: parseBoardEnabled(housesRow?.value),
		classesEnabled: parseBoardEnabled(classesRow?.value)
	};
}

async function readPlaylistRow(ctx: QueryCtx | MutationCtx) {
	return ctx.db
		.query('slideshow_playlists')
		.withIndex('by_key', (q) => q.eq('key', 'default'))
		.first();
}

async function writePlaylist(
	ctx: MutationCtx,
	adminId: Id<'users'>,
	slides: SlideshowSlide[],
	summary: Record<string, unknown>
) {
	const now = Date.now();
	const existing = await readPlaylistRow(ctx);
	let targetId: string;
	if (existing) {
		await ctx.db.patch(existing._id, {
			slides,
			updatedAt: now,
			updatedBy: adminId
		});
		targetId = existing._id;
	} else {
		targetId = await ctx.db.insert('slideshow_playlists', {
			key: 'default',
			slides,
			updatedAt: now,
			updatedBy: adminId
		});
	}
	await ctx.db.insert('audit_logs', {
		action: 'update_slideshow_playlist',
		performerId: adminId,
		targetTable: 'slideshow_playlists',
		targetId,
		newValue: summary,
		timestamp: now
	});
}

/**
 * Compact reactive slideshow payload for paired HDTVs.
 * Free-Quota Impact: 1 indexed lookup on `displays.by_tokenHash` + 1 indexed lookup on
 * `slideshow_playlists.by_key` + 2 indexed lookups on `settings.by_key` (O(1), no blobs).
 */
export const getForDisplay = query({
	args: {
		displayToken: v.string()
	},
	handler: async (ctx, args) => {
		const display = await verifyActiveDisplayToken(ctx, args.displayToken);
		if (!display) {
			throw new Error('Unauthorized: Invalid or revoked display token');
		}
		const [playlist, boards] = await Promise.all([readPlaylistRow(ctx), readBoardFlags(ctx)]);
		return {
			slides: playlist?.slides ?? [],
			updatedAt: playlist?.updatedAt ?? 0,
			boards
		};
	}
});

/** Admin playlist view with current leaderboard enabled flags. */
export const getAdminState = query({
	args: {},
	handler: async (ctx) => {
		await requireAdminRole(ctx);
		const [playlist, boards] = await Promise.all([readPlaylistRow(ctx), readBoardFlags(ctx)]);
		return {
			slides: playlist?.slides ?? [],
			updatedAt: playlist?.updatedAt ?? 0,
			boards
		};
	}
});

export const addSlide = mutation({
	args: {
		kind: slideKindValidator,
		title: v.string(),
		driveFileId: v.optional(v.string()),
		mimeType: v.optional(v.string()),
		durationSec: v.number(),
		enabled: v.optional(v.boolean()),
		startDate: v.optional(v.string()),
		endDate: v.optional(v.string())
	},
	handler: async (ctx, args) => {
		const admin = await requireAdminRole(ctx);
		const title = args.title.trim();
		if (!title) {
			throw new Error('Slide title is required');
		}
		if ((args.kind === 'image' || args.kind === 'video') && !args.driveFileId?.trim()) {
			throw new Error('Media slides require a Google Drive file ID');
		}
		const durationSec = validateSlideDuration(args.kind, args.durationSec);
		const startDate = args.startDate?.trim() || undefined;
		const endDate = args.endDate?.trim() || undefined;
		validateScheduleWindow(startDate, endDate);

		const slide: SlideshowSlide = {
			id: `slide_${generateRandomHex(8)}`,
			kind: args.kind,
			title,
			...(args.driveFileId?.trim() ? { driveFileId: args.driveFileId.trim() } : {}),
			...(args.mimeType?.trim() ? { mimeType: args.mimeType.trim() } : {}),
			durationSec,
			enabled: args.enabled ?? true,
			...(startDate ? { startDate } : {}),
			...(endDate ? { endDate } : {})
		};

		const existing = await readPlaylistRow(ctx);
		const slides = [...(existing?.slides ?? []), slide];
		await writePlaylist(ctx, admin._id, slides, {
			operation: 'add',
			slideId: slide.id,
			kind: slide.kind,
			title: slide.title
		});
		return slide;
	}
});

export const updateSlide = mutation({
	args: {
		slideId: v.string(),
		title: v.optional(v.string()),
		durationSec: v.optional(v.number()),
		enabled: v.optional(v.boolean()),
		/** Pass null to clear an existing date boundary; omit to keep unchanged. */
		startDate: v.optional(v.union(v.string(), v.null())),
		endDate: v.optional(v.union(v.string(), v.null()))
	},
	handler: async (ctx, args) => {
		const admin = await requireAdminRole(ctx);
		const existing = await readPlaylistRow(ctx);
		if (!existing) {
			throw new Error('Playlist not found');
		}
		const idx = existing.slides.findIndex((s) => s.id === args.slideId);
		if (idx === -1) {
			throw new Error('Slide not found');
		}

		const current = existing.slides[idx];
		const nextTitle = args.title !== undefined ? args.title.trim() : current.title;
		if (!nextTitle) {
			throw new Error('Slide title is required');
		}
		const nextDuration =
			args.durationSec !== undefined
				? validateSlideDuration(current.kind, args.durationSec)
				: current.durationSec;

		const nextStart =
			args.startDate === undefined
				? current.startDate
				: args.startDate === null || args.startDate.trim() === ''
					? undefined
					: args.startDate.trim();
		const nextEnd =
			args.endDate === undefined
				? current.endDate
				: args.endDate === null || args.endDate.trim() === ''
					? undefined
					: args.endDate.trim();

		validateScheduleWindow(nextStart, nextEnd);

		const updated: SlideshowSlide = {
			id: current.id,
			kind: current.kind,
			title: nextTitle,
			...(current.driveFileId ? { driveFileId: current.driveFileId } : {}),
			...(current.mimeType ? { mimeType: current.mimeType } : {}),
			durationSec: nextDuration,
			enabled: args.enabled ?? current.enabled,
			...(nextStart ? { startDate: nextStart } : {}),
			...(nextEnd ? { endDate: nextEnd } : {})
		};

		const nextSlides = [...existing.slides];
		nextSlides[idx] = updated;
		await writePlaylist(ctx, admin._id, nextSlides, {
			operation: 'update',
			slideId: updated.id,
			enabled: updated.enabled,
			durationSec: updated.durationSec
		});
		return updated;
	}
});

export const reorderSlides = mutation({
	args: {
		slideIds: v.array(v.string())
	},
	handler: async (ctx, args) => {
		const admin = await requireAdminRole(ctx);
		const existing = await readPlaylistRow(ctx);
		if (!existing) {
			throw new Error('Playlist not found');
		}
		if (args.slideIds.length !== existing.slides.length) {
			throw new Error('Reorder list must contain every slide in the playlist');
		}
		const byId = new Map(existing.slides.map((s) => [s.id, s]));
		const seen = new Set<string>();
		const reordered: SlideshowSlide[] = [];
		for (const id of args.slideIds) {
			if (seen.has(id)) {
				throw new Error('Duplicate slide ID in reorder list');
			}
			const slide = byId.get(id);
			if (!slide) {
				throw new Error(`Unknown slide ID: ${id}`);
			}
			seen.add(id);
			reordered.push(slide);
		}
		await writePlaylist(ctx, admin._id, reordered, {
			operation: 'reorder',
			count: reordered.length
		});
		return reordered;
	}
});

export const removeSlide = mutation({
	args: {
		slideId: v.string()
	},
	handler: async (ctx, args) => {
		const admin = await requireAdminRole(ctx);
		const existing = await readPlaylistRow(ctx);
		if (!existing) {
			throw new Error('Playlist not found');
		}
		const removed = existing.slides.find((s) => s.id === args.slideId);
		if (!removed) {
			throw new Error('Slide not found');
		}
		const nextSlides = existing.slides.filter((s) => s.id !== args.slideId);
		await writePlaylist(ctx, admin._id, nextSlides, {
			operation: 'remove',
			slideId: args.slideId,
			title: removed.title
		});
		return { removed: true };
	}
});
