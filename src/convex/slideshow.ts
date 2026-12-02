import {
	internalMutation,
	internalQuery,
	mutation,
	query,
	type MutationCtx,
	type QueryCtx
} from './_generated/server';
import { v } from 'convex/values';
import type { Id } from './_generated/dataModel';
import { getEnvValue, requireAdminRole } from './auth';
import { verifyActiveDisplayToken } from './displays';
import { generateRandomHex } from './shared/display_pairing';
import { parseDriveFolderId } from './shared/slideshow_drive';
import {
	MAX_PLAYLIST_SLIDES,
	validateScheduleWindow,
	validateSlideDuration,
	type SlideshowSlide
} from './shared/slideshow';

const DRIVE_FOLDER_SETTINGS_KEY = 'slideshow.driveFolderId';
const DRIVE_LAST_SYNC_SETTINGS_KEY = 'slideshow.driveLastSyncedAt';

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

/** Admin playlist view with current leaderboard enabled flags and missing-source warnings. */
export const getAdminState = query({
	args: {},
	handler: async (ctx) => {
		await requireAdminRole(ctx);
		const [playlist, boards, mediaRows, lastSyncRow] = await Promise.all([
			readPlaylistRow(ctx),
			readBoardFlags(ctx),
			ctx.db.query('slideshow_media').take(200),
			ctx.db
				.query('settings')
				.withIndex('by_key', (q) => q.eq('key', DRIVE_LAST_SYNC_SETTINGS_KEY))
				.first()
		]);
		const syncedIds = new Set(mediaRows.map((m) => m.driveFileId));
		const hasSynced = Boolean(lastSyncRow?.value);
		const slides = (playlist?.slides ?? []).map((slide) => ({
			...slide,
			sourceMissing:
				hasSynced &&
				(slide.kind === 'image' || slide.kind === 'video') &&
				Boolean(slide.driveFileId) &&
				!syncedIds.has(slide.driveFileId!)
		}));
		return {
			slides,
			updatedAt: playlist?.updatedAt ?? 0,
			boards
		};
	}
});

/** Admin view of configured Google Drive folder and media service account email. */
export const getDriveConfig = query({
	args: {},
	handler: async (ctx) => {
		await requireAdminRole(ctx);
		const [folderRow, syncRow] = await Promise.all([
			ctx.db
				.query('settings')
				.withIndex('by_key', (q) => q.eq('key', DRIVE_FOLDER_SETTINGS_KEY))
				.first(),
			ctx.db
				.query('settings')
				.withIndex('by_key', (q) => q.eq('key', DRIVE_LAST_SYNC_SETTINGS_KEY))
				.first()
		]);
		const lastSyncedAt = syncRow?.value ? Number(syncRow.value) : null;
		return {
			folderId: folderRow?.value || null,
			lastSyncedAt: Number.isFinite(lastSyncedAt) ? lastSyncedAt : null,
			serviceAccountEmail: getEnvValue('GOOGLE_TV_MEDIA_SERVICE_ACCOUNT_EMAIL') ?? null
		};
	}
});

/**
 * Admin saves or updates the school Google Drive folder URL/ID for the Media Library.
 * Cost: 1 indexed read (`settings.by_key`) + 2 writes (`settings` patch/insert, `audit_logs` insert).
 */
export const setDriveFolder = mutation({
	args: {
		folderInput: v.string()
	},
	handler: async (ctx, args) => {
		const admin = await requireAdminRole(ctx);
		const folderId = parseDriveFolderId(args.folderInput);
		if (!folderId) {
			throw new Error('Enter a valid Google Drive folder URL or folder ID.');
		}
		const now = Date.now();
		const existing = await ctx.db
			.query('settings')
			.withIndex('by_key', (q) => q.eq('key', DRIVE_FOLDER_SETTINGS_KEY))
			.first();
		const oldFolderId = existing?.value ?? null;
		let targetId: string;
		if (existing) {
			await ctx.db.patch(existing._id, {
				value: folderId,
				updatedAt: now,
				updatedBy: admin._id
			});
			targetId = existing._id;
		} else {
			targetId = await ctx.db.insert('settings', {
				key: DRIVE_FOLDER_SETTINGS_KEY,
				value: folderId,
				updatedAt: now,
				updatedBy: admin._id
			});
		}
		await ctx.db.insert('audit_logs', {
			action: 'update_slideshow_drive_folder',
			performerId: admin._id,
			targetTable: 'settings',
			targetId,
			oldValue: { folderId: oldFolderId },
			newValue: { folderId },
			timestamp: now
		});
		return { folderId };
	}
});

/** Admin Media Library list synced from Google Drive (never subscribed to by live TVs). */
export const listMediaLibrary = query({
	args: {},
	handler: async (ctx) => {
		await requireAdminRole(ctx);
		const [items, folderRow, syncRow] = await Promise.all([
			ctx.db.query('slideshow_media').take(200),
			ctx.db
				.query('settings')
				.withIndex('by_key', (q) => q.eq('key', DRIVE_FOLDER_SETTINGS_KEY))
				.first(),
			ctx.db
				.query('settings')
				.withIndex('by_key', (q) => q.eq('key', DRIVE_LAST_SYNC_SETTINGS_KEY))
				.first()
		]);
		items.sort((a, b) => a.name.localeCompare(b.name));
		const lastSyncedAt = syncRow?.value ? Number(syncRow.value) : null;
		return {
			folderId: folderRow?.value || null,
			lastSyncedAt: Number.isFinite(lastSyncedAt) ? lastSyncedAt : null,
			items
		};
	}
});

/** Internal lookup for the Node Drive sync action. */
export const getDriveFolderIdInternal = internalQuery({
	args: {},
	handler: async (ctx) => {
		const row = await ctx.db
			.query('settings')
			.withIndex('by_key', (q) => q.eq('key', DRIVE_FOLDER_SETTINGS_KEY))
			.first();
		return row?.value || null;
	}
});

export type DisplayManifestFile = {
	driveFileId: string;
	mimeType: string;
	modifiedTime?: string;
	md5Checksum?: string;
};

/**
 * Internal manifest query for the Raspberry Pi local media sync daemon.
 * Verifies the active display token and returns deduplicated Drive file metadata
 * for only the media slides referenced in the playlist (bounded O(playlist) reads).
 */
export const getManifestForDisplay = internalQuery({
	args: {
		displayToken: v.string()
	},
	handler: async (
		ctx,
		args
	): Promise<{ updatedAt: number; files: DisplayManifestFile[] } | null> => {
		const display = await verifyActiveDisplayToken(ctx, args.displayToken);
		if (!display) return null;

		const playlist = await readPlaylistRow(ctx);
		const slides = playlist?.slides ?? [];

		const seen = new Set<string>();
		const mediaRefs: Array<{ driveFileId: string; fallbackMimeType: string }> = [];
		for (const slide of slides) {
			if ((slide.kind !== 'image' && slide.kind !== 'video') || !slide.driveFileId) continue;
			if (seen.has(slide.driveFileId)) continue;
			seen.add(slide.driveFileId);
			mediaRefs.push({
				driveFileId: slide.driveFileId,
				fallbackMimeType: slide.mimeType ?? (slide.kind === 'video' ? 'video/mp4' : 'image/jpeg')
			});
		}

		const mediaDocs = await Promise.all(
			mediaRefs.map((ref) =>
				ctx.db
					.query('slideshow_media')
					.withIndex('by_driveFileId', (q) => q.eq('driveFileId', ref.driveFileId))
					.first()
			)
		);

		const files: DisplayManifestFile[] = mediaRefs.map((ref, idx) => {
			const doc = mediaDocs[idx];
			return {
				driveFileId: ref.driveFileId,
				mimeType: doc?.mimeType ?? ref.fallbackMimeType,
				...(doc?.modifiedTime ? { modifiedTime: doc.modifiedTime } : {}),
				...(doc?.md5Checksum ? { md5Checksum: doc.md5Checksum } : {})
			};
		});

		return {
			updatedAt: playlist?.updatedAt ?? 0,
			files
		};
	}
});

/**
 * Internal atomic replacement of synced Media Library rows.
 * Deliberately never touches `slideshow_playlists` so live TVs are not invalidated.
 */
export const replaceMediaLibrary = internalMutation({
	args: {
		syncedAt: v.number(),
		items: v.array(
			v.object({
				driveFileId: v.string(),
				name: v.string(),
				mimeType: v.string(),
				mediaKind: v.union(v.literal('image'), v.literal('video')),
				sizeBytes: v.number(),
				modifiedTime: v.string(),
				md5Checksum: v.optional(v.string()),
				thumbnailUrl: v.optional(v.string())
			})
		)
	},
	handler: async (ctx, args) => {
		const existing = await ctx.db.query('slideshow_media').take(500);
		const existingByDriveId = new Map(existing.map((row) => [row.driveFileId, row]));
		const incomingIds = new Set<string>();

		for (const item of args.items) {
			incomingIds.add(item.driveFileId);
			const current = existingByDriveId.get(item.driveFileId);
			if (current) {
				await ctx.db.patch(current._id, {
					name: item.name,
					mimeType: item.mimeType,
					mediaKind: item.mediaKind,
					sizeBytes: item.sizeBytes,
					modifiedTime: item.modifiedTime,
					md5Checksum: item.md5Checksum,
					thumbnailUrl: item.thumbnailUrl,
					syncedAt: args.syncedAt
				});
			} else {
				await ctx.db.insert('slideshow_media', {
					...item,
					syncedAt: args.syncedAt
				});
			}
		}

		for (const row of existing) {
			if (!incomingIds.has(row.driveFileId)) {
				await ctx.db.delete(row._id);
			}
		}

		const syncRow = await ctx.db
			.query('settings')
			.withIndex('by_key', (q) => q.eq('key', DRIVE_LAST_SYNC_SETTINGS_KEY))
			.first();
		if (syncRow) {
			await ctx.db.patch(syncRow._id, {
				value: String(args.syncedAt),
				updatedAt: args.syncedAt
			});
		} else {
			await ctx.db.insert('settings', {
				key: DRIVE_LAST_SYNC_SETTINGS_KEY,
				value: String(args.syncedAt),
				updatedAt: args.syncedAt
			});
		}

		return { count: args.items.length };
	}
});

/**
 * Appends a slide to the shared playlist (capped at MAX_PLAYLIST_SLIDES so the
 * single subscribed document stays compact per ADR-0021).
 * Cost: 1 indexed read (`slideshow_playlists.by_key`) + 2 writes (playlist patch/insert, `audit_logs` insert).
 */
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

		const existing = await readPlaylistRow(ctx);
		if ((existing?.slides.length ?? 0) >= MAX_PLAYLIST_SLIDES) {
			throw new Error(`Playlist cannot exceed ${MAX_PLAYLIST_SLIDES} slides`);
		}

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

/**
 * Updates one slide's settings in the shared playlist.
 * Cost: 1 indexed read (`slideshow_playlists.by_key`) + 2 writes (playlist patch, `audit_logs` insert).
 */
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

/**
 * Reorders slides in the shared playlist.
 * Cost: 1 indexed read (`slideshow_playlists.by_key`) + 2 writes (playlist patch, `audit_logs` insert).
 */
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

/**
 * Removes a slide from the shared playlist.
 * Cost: 1 indexed read (`slideshow_playlists.by_key`) + 2 writes (playlist patch, `audit_logs` insert).
 */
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
