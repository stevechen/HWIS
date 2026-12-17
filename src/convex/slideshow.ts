import {
	internalMutation,
	internalQuery,
	mutation,
	query,
	type MutationCtx,
	type QueryCtx
} from './_generated/server';
import { v } from 'convex/values';
import type { Doc, Id } from './_generated/dataModel';
import { getEnvValue, requireAdminRole } from './auth';
import { verifyActiveDisplayToken } from './displays';
import { buildPowerPayloadForDisplay } from './displayPower';
import { generateRandomHex } from './shared/display_pairing';
import { parseDriveFolderId, resolveMediaDriveCredential } from './shared/slideshow_drive';
import {
	DEFAULT_BLOCKED_DISPLAY_ORIGINS,
	DEFAULT_PLAYLIST_NAME,
	MAX_MEDIA_LIBRARY_ITEMS,
	MAX_PLAYLISTS,
	MAX_SCHEDULES,
	MAX_SLIDESHOW_URL_NOTE_LENGTH,
	MAX_SLIDESHOW_URL_TITLE_LENGTH,
	MAX_URL_LIBRARY_ITEMS,
	findSameScopeScheduleConflict,
	formatTaipeiDateTimeDisplay,
	migrateLegacySlides,
	normalizePlaylistSlides,
	normalizeShowcaseUrl,
	pickUrlSlideFields,
	urlSlideCacheKey,
	type ResolvedDisplaySchedule,
	type ScheduleTargetScope,
	type SlideshowSlide
} from './shared/slideshow';
import type { DisplayPowerConfigPayload } from './shared/display_power';

const DRIVE_FOLDER_SETTINGS_KEY = 'slideshow.driveFolderId';
const DRIVE_LAST_SYNC_SETTINGS_KEY = 'slideshow.driveLastSyncedAt';

const slideKindValidator = v.union(
	v.literal('image'),
	v.literal('video'),
	v.literal('url'),
	v.literal('leaderboard_houses'),
	v.literal('leaderboard_classes')
);

const slideDraftValidator = v.object({
	id: v.optional(v.string()),
	kind: slideKindValidator,
	title: v.string(),
	driveFileId: v.optional(v.string()),
	mimeType: v.optional(v.string()),
	url: v.optional(v.string()),
	urlId: v.optional(v.id('slideshow_urls')),
	durationSec: v.number()
});

type StoredPlaylistSlide = Doc<'slideshow_playlists'>['slides'][number];

function getBlockedDisplayOrigins(): string[] {
	const origins = new Set<string>(DEFAULT_BLOCKED_DISPLAY_ORIGINS);
	const siteUrl = getEnvValue('SITE_URL')?.trim();
	if (siteUrl) {
		try {
			origins.add(new URL(siteUrl).origin);
		} catch {
			// Ignore malformed SITE_URL env
		}
	}
	return Array.from(origins);
}

function toStoredSlides(
	slides: readonly SlideshowSlide<Id<'slideshow_urls'>>[]
): StoredPlaylistSlide[] {
	return slides.map((slide) => ({
		id: slide.id,
		kind: slide.kind,
		title: slide.title,
		...(slide.driveFileId ? { driveFileId: slide.driveFileId } : {}),
		...(slide.mimeType ? { mimeType: slide.mimeType } : {}),
		...pickUrlSlideFields(slide.kind, slide.url, slide.urlId),
		durationSec: slide.durationSec,
		enabled: slide.enabled
	}));
}

function matchesUrlSlide(
	slide: Pick<StoredPlaylistSlide, 'kind' | 'urlId' | 'url'>,
	urlId: Id<'slideshow_urls'>,
	legacyUrl: string
): boolean {
	return (
		slide.kind === 'url' && (slide.urlId === urlId || (!slide.urlId && slide.url === legacyUrl))
	);
}

function validateUrlLibraryInput(input: { title: string; url: string; note?: string }): {
	title: string;
	url: string;
	note?: string;
} {
	const title = input.title.trim();
	if (!title) {
		throw new Error('Title is required');
	}
	if (title.length > MAX_SLIDESHOW_URL_TITLE_LENGTH) {
		throw new Error(`Title must be ${MAX_SLIDESHOW_URL_TITLE_LENGTH} characters or fewer`);
	}

	const url = normalizeShowcaseUrl(input.url, {
		blockedOrigins: getBlockedDisplayOrigins()
	});

	const note = input.note?.trim();
	if (note && note.length > MAX_SLIDESHOW_URL_NOTE_LENGTH) {
		throw new Error(`Note must be ${MAX_SLIDESHOW_URL_NOTE_LENGTH} characters or fewer`);
	}

	return {
		title,
		url,
		...(note ? { note } : {})
	};
}

type BoardTheme =
	| 'default'
	| 'thanksgiving-1'
	| 'thanksgiving-2'
	| 'christmas'
	| 'cny'
	| 'halloween';

const VALID_BOARD_THEMES = new Set<string>([
	'default',
	'thanksgiving-1',
	'thanksgiving-2',
	'christmas',
	'cny',
	'halloween'
]);

function parseBoardSettings(raw: string | undefined): { enabled: boolean; theme: BoardTheme } {
	if (!raw) return { enabled: true, theme: 'default' };
	try {
		const parsed = JSON.parse(raw) as Record<string, unknown>;
		const enabled = typeof parsed.enabled === 'boolean' ? parsed.enabled : true;
		const theme =
			typeof parsed.theme === 'string' && VALID_BOARD_THEMES.has(parsed.theme)
				? (parsed.theme as BoardTheme)
				: 'default';
		return { enabled, theme };
	} catch {
		return { enabled: true, theme: 'default' };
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
	const houses = parseBoardSettings(housesRow?.value);
	const classes = parseBoardSettings(classesRow?.value);
	return {
		housesEnabled: houses.enabled,
		classesEnabled: classes.enabled,
		housesTheme: houses.theme,
		classesTheme: classes.theme
	};
}

export type NormalizedPlaylist = {
	_id: Id<'slideshow_playlists'>;
	name: string;
	isDefault: boolean;
	slides: SlideshowSlide<Id<'slideshow_urls'>>[];
	updatedAt: number;
};

export function normalizePlaylistDoc(doc: Doc<'slideshow_playlists'>): NormalizedPlaylist {
	return {
		_id: doc._id,
		name: doc.name?.trim() || DEFAULT_PLAYLIST_NAME,
		isDefault: doc.isDefault ?? doc.key === 'default',
		slides: migrateLegacySlides(doc.slides),
		updatedAt: doc.updatedAt
	};
}

export async function readGlobalDefaultPlaylist(
	ctx: QueryCtx | MutationCtx
): Promise<NormalizedPlaylist | null> {
	const explicitDefault = await ctx.db
		.query('slideshow_playlists')
		.withIndex('by_isDefault', (q) => q.eq('isDefault', true))
		.first();
	if (explicitDefault) {
		return normalizePlaylistDoc(explicitDefault);
	}
	const legacyDefault = await ctx.db
		.query('slideshow_playlists')
		.withIndex('by_key', (q) => q.eq('key', 'default'))
		.first();
	if (legacyDefault) {
		return normalizePlaylistDoc(legacyDefault);
	}
	const first = await ctx.db.query('slideshow_playlists').first();
	return first ? normalizePlaylistDoc(first) : null;
}

async function readAllPlaylists(ctx: QueryCtx | MutationCtx): Promise<NormalizedPlaylist[]> {
	const rows = await ctx.db.query('slideshow_playlists').take(MAX_PLAYLISTS + 5);
	const normalized = rows.map(normalizePlaylistDoc);
	// If playlists exist and none is explicitly marked default (edge case), treat the oldest as default
	if (normalized.length > 0 && !normalized.some((p) => p.isDefault)) {
		normalized[0] = { ...normalized[0], isDefault: true };
	}
	normalized.sort((a, b) => {
		if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
		return a.name.localeCompare(b.name);
	});
	return normalized;
}

async function resolveDisplayDefaultPlaylist(
	ctx: QueryCtx | MutationCtx,
	display: Doc<'displays'>
): Promise<NormalizedPlaylist | null> {
	if (display.defaultPlaylistId) {
		const assigned = await ctx.db.get(display.defaultPlaylistId);
		if (assigned) {
			return normalizePlaylistDoc(assigned);
		}
	}
	return readGlobalDefaultPlaylist(ctx);
}

const scheduleTargetScopeValidator = v.union(v.literal('all'), v.literal('displays'));

/**
 * Compact reactive slideshow payload for paired HDTVs.
 * Free-Quota Impact: 1 indexed lookup on `displays.by_tokenHash` + 1 point-get/indexed lookup
 * on `slideshow_playlists` + bounded `.take(MAX_SCHEDULES)` on `slideshow_schedules.by_endAt` filtering `endAt > now` + batch gets
 * for distinct referenced scheduled playlists + 3 indexed lookups on `settings.by_key`.
 * Never reads `slideshow_media` or `leaderboard_thumbnails` (ADR-0019 / ADR-0021).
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
		const now = Date.now();
		const [defaultPlaylist, boards, recentSchedules, lastSyncRow] = await Promise.all([
			resolveDisplayDefaultPlaylist(ctx, display),
			readBoardFlags(ctx),
			ctx.db
				.query('slideshow_schedules')
				.withIndex('by_endAt', (q) => q.gt('endAt', now))
				.take(MAX_SCHEDULES),
			ctx.db
				.query('settings')
				.withIndex('by_key', (q) => q.eq('key', DRIVE_LAST_SYNC_SETTINGS_KEY))
				.first()
		]);
		const parsedDriveLastSyncedAt = lastSyncRow?.value ? Number(lastSyncRow.value) : Number.NaN;

		const relevantSchedules = recentSchedules.filter(
			(s) => s.targetScope === 'all' || s.displayIds.includes(display._id)
		);

		const distinctPlaylistIds = Array.from(new Set(relevantSchedules.map((s) => s.playlistId)));
		const playlistDocs = await Promise.all(distinctPlaylistIds.map((id) => ctx.db.get(id)));
		const playlistById = new Map<Id<'slideshow_playlists'>, NormalizedPlaylist>();
		for (const doc of playlistDocs) {
			if (doc) {
				playlistById.set(doc._id, normalizePlaylistDoc(doc));
			}
		}

		const schedules: ResolvedDisplaySchedule[] = [];
		for (const schedule of relevantSchedules) {
			const pl = playlistById.get(schedule.playlistId);
			if (!pl || pl.slides.length === 0) continue;
			schedules.push({
				id: schedule._id,
				playlistId: pl._id,
				playlistName: pl.name,
				targetScope: schedule.targetScope,
				displayIds: schedule.displayIds,
				startAt: schedule.startAt,
				endAt: schedule.endAt,
				slides: pl.slides
			});
		}

		let latestUpdatedAt = defaultPlaylist?.updatedAt ?? 0;
		for (const schedule of relevantSchedules) {
			if (schedule.updatedAt > latestUpdatedAt) latestUpdatedAt = schedule.updatedAt;
			const pl = playlistById.get(schedule.playlistId);
			if (pl && pl.updatedAt > latestUpdatedAt) latestUpdatedAt = pl.updatedAt;
		}

		return {
			displayId: display._id,
			playlistId: defaultPlaylist?._id ?? null,
			playlistName: defaultPlaylist?.name ?? null,
			slides: defaultPlaylist?.slides ?? [],
			schedules,
			updatedAt: latestUpdatedAt,
			driveLastSyncedAt: Number.isFinite(parsedDriveLastSyncedAt) ? parsedDriveLastSyncedAt : null,
			boards: {
				housesEnabled: boards.housesEnabled,
				classesEnabled: boards.classesEnabled
			}
		};
	}
});

/** Admin playlist library view with current leaderboard enabled flags and missing-source warnings. */
export const getAdminState = query({
	args: {},
	handler: async (ctx) => {
		await requireAdminRole(ctx);
		const [playlists, boards, lastSyncRow, scheduleRows] = await Promise.all([
			readAllPlaylists(ctx),
			readBoardFlags(ctx),
			ctx.db
				.query('settings')
				.withIndex('by_key', (q) => q.eq('key', DRIVE_LAST_SYNC_SETTINGS_KEY))
				.first(),
			ctx.db.query('slideshow_schedules').withIndex('by_endAt').order('desc').take(MAX_SCHEDULES)
		]);
		const [housesThumb, classesThumb] = await Promise.all([
			ctx.db
				.query('leaderboard_thumbnails')
				.withIndex('by_board_theme', (q) => q.eq('board', 'houses').eq('theme', boards.housesTheme))
				.first(),
			ctx.db
				.query('leaderboard_thumbnails')
				.withIndex('by_board_theme', (q) =>
					q.eq('board', 'classes').eq('theme', boards.classesTheme)
				)
				.first()
		]);
		const hasSynced = Boolean(lastSyncRow?.value);

		// Only if Drive has been synced at least once, check for missing media references.
		let syncedIds = new Set<string>();
		if (hasSynced) {
			const driveFileIds = new Set<string>();
			for (const playlist of playlists) {
				for (const slide of playlist.slides) {
					if ((slide.kind === 'image' || slide.kind === 'video') && slide.driveFileId) {
						driveFileIds.add(slide.driveFileId);
					}
				}
			}
			const mediaRows = await Promise.all(
				Array.from(driveFileIds).map((id) =>
					ctx.db
						.query('slideshow_media')
						.withIndex('by_driveFileId', (q) => q.eq('driveFileId', id))
						.first()
				)
			);
			syncedIds = new Set(
				mediaRows.filter((m): m is Doc<'slideshow_media'> => m !== null).map((m) => m.driveFileId)
			);
		}

		const annotatedPlaylists = playlists.map((playlist) => ({
			...playlist,
			slides: playlist.slides.map((slide) => ({
				...slide,
				sourceMissing:
					hasSynced &&
					(slide.kind === 'image' || slide.kind === 'video') &&
					Boolean(slide.driveFileId) &&
					!syncedIds.has(slide.driveFileId!)
			}))
		}));

		const schedules = scheduleRows
			.map((row) => ({
				_id: row._id,
				playlistId: row.playlistId,
				targetScope: row.targetScope,
				displayIds: row.displayIds,
				startAt: row.startAt,
				endAt: row.endAt,
				createdAt: row.createdAt,
				updatedAt: row.updatedAt
			}))
			.sort((a, b) => a.startAt - b.startAt);

		return {
			playlists: annotatedPlaylists,
			schedules,
			boards: {
				housesEnabled: boards.housesEnabled,
				classesEnabled: boards.classesEnabled
			},
			boardThumbnails: {
				houses: housesThumb?.url ?? null,
				classes: classesThumb?.url ?? null
			}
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
		const serviceAccountEmail = getEnvValue('GOOGLE_TV_MEDIA_SERVICE_ACCOUNT_EMAIL') ?? null;
		const mediaCredential = resolveMediaDriveCredential({
			GOOGLE_TV_MEDIA_SERVICE_ACCOUNT_EMAIL: serviceAccountEmail ?? undefined,
			GOOGLE_TV_MEDIA_SERVICE_ACCOUNT_PRIVATE_KEY: getEnvValue(
				'GOOGLE_TV_MEDIA_SERVICE_ACCOUNT_PRIVATE_KEY'
			)
		});
		return {
			folderId: folderRow?.value || null,
			lastSyncedAt: Number.isFinite(lastSyncedAt) ? lastSyncedAt : null,
			serviceAccountEmail: mediaCredential?.email ?? serviceAccountEmail,
			credentialsConfigured: Boolean(mediaCredential)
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
			ctx.db.query('slideshow_media').take(MAX_MEDIA_LIBRARY_ITEMS),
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
		const resolvedItems = await Promise.all(
			items.map(async (item) => {
				const storageUrl = item.thumbnailStorageId
					? await ctx.storage.getUrl(item.thumbnailStorageId)
					: null;
				return {
					...item,
					thumbnailUrl: storageUrl ?? item.thumbnailUrl
				};
			})
		);
		const lastSyncedAt = syncRow?.value ? Number(syncRow.value) : null;
		return {
			folderId: folderRow?.value || null,
			lastSyncedAt: Number.isFinite(lastSyncedAt) ? lastSyncedAt : null,
			items: resolvedItems
		};
	}
});

/** Admin Web URLs library for student showcases (never subscribed to by live TVs). */
export const listUrlLibrary = query({
	args: {},
	handler: async (ctx) => {
		await requireAdminRole(ctx);
		const items = await ctx.db
			.query('slideshow_urls')
			.withIndex('by_updatedAt')
			.order('desc')
			.take(MAX_URL_LIBRARY_ITEMS);
		return await Promise.all(
			items.map(async (item) => {
				const thumbnailUrl = item.thumbnailStorageId
					? ((await ctx.storage.getUrl(item.thumbnailStorageId)) ?? undefined)
					: undefined;
				return {
					...item,
					...(thumbnailUrl ? { thumbnailUrl } : {})
				};
			})
		);
	}
});

/**
 * Adds a reusable `https://` showcase URL to the admin Web URLs library.
 * Cost: indexed duplicate lookup (`slideshow_urls.by_url`) + bounded cap check + 2 writes (`slideshow_urls` insert, `audit_logs` insert) + 1 point-get.
 */
export const createUrl = mutation({
	args: {
		title: v.string(),
		url: v.string(),
		note: v.optional(v.string())
	},
	handler: async (ctx, args) => {
		const admin = await requireAdminRole(ctx);
		const validated = validateUrlLibraryInput(args);

		const duplicate = await ctx.db
			.query('slideshow_urls')
			.withIndex('by_url', (q) => q.eq('url', validated.url))
			.first();
		if (duplicate) {
			throw new Error(`This URL is already in the Web URLs library ("${duplicate.title}").`);
		}

		const existingItems = await ctx.db.query('slideshow_urls').take(MAX_URL_LIBRARY_ITEMS);
		if (existingItems.length >= MAX_URL_LIBRARY_ITEMS) {
			throw new Error(`Web URLs library cannot exceed ${MAX_URL_LIBRARY_ITEMS} items.`);
		}

		const now = Date.now();
		const urlId = await ctx.db.insert('slideshow_urls', {
			title: validated.title,
			url: validated.url,
			...(validated.note ? { note: validated.note } : {}),
			createdAt: now,
			createdBy: admin._id,
			updatedAt: now,
			updatedBy: admin._id
		});

		await ctx.db.insert('audit_logs', {
			action: 'create_slideshow_url',
			performerId: admin._id,
			targetTable: 'slideshow_urls',
			targetId: urlId,
			newValue: {
				title: validated.title,
				url: validated.url,
				...(validated.note ? { note: validated.note } : {})
			},
			timestamp: now
		});

		return await ctx.db.get(urlId);
	}
});

/**
 * Updates a Web URL library item and propagates its updated title/URL to every playlist referencing it.
 * Cost: point-get + indexed duplicate check + bounded playlist scan + patches + `audit_logs` insert.
 */
export const updateUrl = mutation({
	args: {
		urlId: v.id('slideshow_urls'),
		title: v.string(),
		url: v.string(),
		note: v.optional(v.string())
	},
	handler: async (ctx, args) => {
		const admin = await requireAdminRole(ctx);
		const existing = await ctx.db.get(args.urlId);
		if (!existing) {
			throw new Error('Web URL not found');
		}
		const validated = validateUrlLibraryInput(args);

		const duplicate = await ctx.db
			.query('slideshow_urls')
			.withIndex('by_url', (q) => q.eq('url', validated.url))
			.first();
		if (duplicate && duplicate._id !== existing._id) {
			throw new Error(`Another library entry ("${duplicate.title}") already uses this URL.`);
		}

		const now = Date.now();
		const urlChanged = existing.url !== validated.url;
		if (urlChanged && existing.thumbnailStorageId) {
			try {
				await ctx.storage.delete(existing.thumbnailStorageId);
			} catch {
				// Ignore already-deleted blob
			}
		}
		await ctx.db.patch(existing._id, {
			title: validated.title,
			url: validated.url,
			note: validated.note,
			...(urlChanged
				? {
						thumbnailStorageId: undefined,
						thumbnailSource: undefined,
						thumbnailUpdatedAt: undefined
					}
				: {}),
			updatedAt: now,
			updatedBy: admin._id
		});

		const playlists = await ctx.db.query('slideshow_playlists').take(MAX_PLAYLISTS + 5);
		const playlistPatches: Promise<void>[] = [];
		for (const pl of playlists) {
			let changed = false;
			const updatedSlides = pl.slides.map((slide) => {
				if (matchesUrlSlide(slide, existing._id, existing.url)) {
					if (
						slide.title !== validated.title ||
						slide.url !== validated.url ||
						slide.urlId !== existing._id
					) {
						changed = true;
						return {
							...slide,
							title: validated.title,
							url: validated.url,
							urlId: existing._id
						};
					}
				}
				return slide;
			});
			if (changed) {
				playlistPatches.push(
					ctx.db.patch(pl._id, {
						slides: updatedSlides,
						updatedAt: now,
						updatedBy: admin._id
					})
				);
			}
		}
		await Promise.all(playlistPatches);
		const updatedPlaylistCount = playlistPatches.length;

		await ctx.db.insert('audit_logs', {
			action: 'update_slideshow_url',
			performerId: admin._id,
			targetTable: 'slideshow_urls',
			targetId: existing._id,
			oldValue: {
				title: existing.title,
				url: existing.url,
				note: existing.note
			},
			newValue: {
				title: validated.title,
				url: validated.url,
				note: validated.note,
				updatedPlaylistCount
			},
			timestamp: now
		});

		const item = await ctx.db.get(existing._id);
		return { item, updatedPlaylistCount };
	}
});

/**
 * Deletes an unused Web URL from the library. Blocks deletion if any playlist still references it.
 * Cost: point-get + bounded playlist scan + delete + `audit_logs` insert.
 */
export const deleteUrl = mutation({
	args: {
		urlId: v.id('slideshow_urls')
	},
	handler: async (ctx, args) => {
		const admin = await requireAdminRole(ctx);
		const existing = await ctx.db.get(args.urlId);
		if (!existing) {
			throw new Error('Web URL not found');
		}

		const playlists = await ctx.db.query('slideshow_playlists').take(MAX_PLAYLISTS + 5);
		const referencingNames: string[] = [];
		for (const pl of playlists) {
			const norm = normalizePlaylistDoc(pl);
			if (norm.slides.some((slide) => matchesUrlSlide(slide, existing._id, existing.url))) {
				referencingNames.push(norm.name);
			}
		}

		if (referencingNames.length > 0) {
			throw new Error(
				`Cannot delete "${existing.title}" because it is used in playlist(s): ${referencingNames.join(', ')}. Remove it from those playlists first.`
			);
		}

		const now = Date.now();
		if (existing.thumbnailStorageId) {
			try {
				await ctx.storage.delete(existing.thumbnailStorageId);
			} catch {
				// Ignore already-deleted blob
			}
		}
		await ctx.db.delete(existing._id);
		await ctx.db.insert('audit_logs', {
			action: 'delete_slideshow_url',
			performerId: admin._id,
			targetTable: 'slideshow_urls',
			targetId: existing._id,
			oldValue: {
				title: existing.title,
				url: existing.url,
				note: existing.note
			},
			timestamp: now
		});

		return { deleted: true };
	}
});

/**
 * Triggers a fresh Raspberry Pi screenshot capture for a Web URL library item by bumping
 * `updatedAt` on the URL row and all referencing playlists so live displays sync immediately.
 * Cost: 1 point-get + bounded playlist scan + patches + `audit_logs` insert.
 */
export const refreshUrlSnapshot = mutation({
	args: {
		urlId: v.id('slideshow_urls')
	},
	handler: async (ctx, args) => {
		const admin = await requireAdminRole(ctx);
		const existing = await ctx.db.get(args.urlId);
		if (!existing) {
			throw new Error('Web URL not found');
		}

		const now = Date.now();
		await ctx.db.patch(existing._id, {
			updatedAt: now,
			updatedBy: admin._id
		});

		const playlists = await ctx.db.query('slideshow_playlists').take(MAX_PLAYLISTS + 5);
		const playlistPatches: Promise<void>[] = [];
		for (const pl of playlists) {
			if (pl.slides.some((slide) => matchesUrlSlide(slide, existing._id, existing.url))) {
				playlistPatches.push(
					ctx.db.patch(pl._id, {
						updatedAt: now,
						updatedBy: admin._id
					})
				);
			}
		}
		await Promise.all(playlistPatches);
		const updatedPlaylistCount = playlistPatches.length;

		await ctx.db.insert('audit_logs', {
			action: 'refresh_slideshow_url',
			performerId: admin._id,
			targetTable: 'slideshow_urls',
			targetId: existing._id,
			newValue: {
				title: existing.title,
				url: existing.url,
				updatedPlaylistCount
			},
			timestamp: now
		});

		return {
			urlId: existing._id,
			updatedAt: now,
			updatedPlaylistCount
		};
	}
});

/** Internal lookup for the OG metadata thumbnail fetch action. */
export const getUrlByIdInternal = internalQuery({
	args: {
		urlId: v.id('slideshow_urls')
	},
	handler: async (ctx, args) => {
		return await ctx.db.get(args.urlId);
	}
});

/**
 * Internal write of a fetched OG preview or Raspberry Pi 5 screenshot thumbnail to `slideshow_urls`.
 * Guards against stale captures and never downgrades a fresh `pi_snapshot` to an `og_image`.
 */
export const saveUrlThumbnailInternal = internalMutation({
	args: {
		urlId: v.id('slideshow_urls'),
		storageId: v.id('_storage'),
		source: v.union(v.literal('pi_snapshot'), v.literal('og_image')),
		expectedUpdatedAt: v.optional(v.number())
	},
	handler: async (ctx, args): Promise<{ saved: boolean }> => {
		const cleanup = async () => {
			try {
				await ctx.storage.delete(args.storageId);
			} catch {
				// Ignore already-deleted blob
			}
		};

		const existing = await ctx.db.get(args.urlId);
		if (!existing) {
			await cleanup();
			return { saved: false };
		}
		if (args.expectedUpdatedAt !== undefined && existing.updatedAt > args.expectedUpdatedAt) {
			await cleanup();
			return { saved: false };
		}
		if (
			args.source === 'og_image' &&
			existing.thumbnailSource === 'pi_snapshot' &&
			(existing.thumbnailUpdatedAt ?? 0) >= existing.updatedAt
		) {
			await cleanup();
			return { saved: false };
		}

		if (existing.thumbnailStorageId && existing.thumbnailStorageId !== args.storageId) {
			try {
				await ctx.storage.delete(existing.thumbnailStorageId);
			} catch {
				// Ignore already-deleted old blob
			}
		}

		await ctx.db.patch(existing._id, {
			thumbnailStorageId: args.storageId,
			thumbnailSource: args.source,
			thumbnailUpdatedAt: Date.now()
		});
		return { saved: true };
	}
});

/** Internal lookup of existing media thumbnail cache state for incremental Drive sync. */
export const listMediaThumbnailStateInternal = internalQuery({
	args: {},
	handler: async (ctx) => {
		const rows = await ctx.db.query('slideshow_media').take(MAX_MEDIA_LIBRARY_ITEMS);
		return rows.map((row) => ({
			driveFileId: row.driveFileId,
			modifiedTime: row.modifiedTime,
			md5Checksum: row.md5Checksum,
			thumbnailStorageId: row.thumbnailStorageId
		}));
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

export type DisplayManifestUrl = {
	cacheKey: string;
	urlId?: string;
	url: string;
	updatedAt: number;
	needsThumbnail: boolean;
};

async function loadDisplayManifestPlaylists(ctx: QueryCtx, display: Doc<'displays'>) {
	const now = Date.now();
	const [defaultPlaylist, activeOrUpcomingSchedules, lastSyncRow] = await Promise.all([
		resolveDisplayDefaultPlaylist(ctx, display),
		ctx.db
			.query('slideshow_schedules')
			.withIndex('by_endAt', (q) => q.gt('endAt', now))
			.take(MAX_SCHEDULES),
		ctx.db
			.query('settings')
			.withIndex('by_key', (q) => q.eq('key', DRIVE_LAST_SYNC_SETTINGS_KEY))
			.first()
	]);
	const hasSyncedDrive = Boolean(lastSyncRow?.value);

	const relevantSchedules = activeOrUpcomingSchedules.filter(
		(s) => s.targetScope === 'all' || s.displayIds.includes(display._id)
	);

	const distinctScheduledPlaylistIds = Array.from(
		new Set(relevantSchedules.map((s) => s.playlistId))
	).filter((id) => id !== defaultPlaylist?._id);

	const scheduledDocs = await Promise.all(distinctScheduledPlaylistIds.map((id) => ctx.db.get(id)));

	const allPlaylists: NormalizedPlaylist[] = [];
	if (defaultPlaylist) allPlaylists.push(defaultPlaylist);
	for (const doc of scheduledDocs) {
		if (doc) allPlaylists.push(normalizePlaylistDoc(doc));
	}

	return {
		hasSyncedDrive,
		relevantSchedules,
		allPlaylists
	};
}

/**
 * Verifies a display token and ensures the target `slideshow_urls` item is referenced by
 * this display's active manifest before accepting a Pi 5 thumbnail upload.
 */
export const getUrlForDisplayThumbnailUpload = internalQuery({
	args: {
		displayToken: v.string(),
		urlId: v.string()
	},
	handler: async (
		ctx,
		args
	): Promise<{ allowed: boolean; urlId?: Id<'slideshow_urls'>; updatedAt?: number }> => {
		const display = await verifyActiveDisplayToken(ctx, args.displayToken);
		if (!display) return { allowed: false };
		const normalizedUrlId = ctx.db.normalizeId('slideshow_urls', args.urlId);
		if (!normalizedUrlId) return { allowed: false };

		const { allPlaylists } = await loadDisplayManifestPlaylists(ctx, display);
		const isReferenced = allPlaylists.some((pl) =>
			pl.slides.some((slide) => slide.kind === 'url' && slide.urlId === normalizedUrlId)
		);
		if (!isReferenced) return { allowed: false };

		const urlDoc = await ctx.db.get(normalizedUrlId);
		if (!urlDoc) return { allowed: false };
		return { allowed: true, urlId: urlDoc._id, updatedAt: urlDoc.updatedAt };
	}
});

/**
 * Internal manifest query for the Raspberry Pi local media sync daemon.
 * Verifies the active display token and returns deduplicated Drive file metadata and
 * referenced Web URLs across THIS display's Default Active playlist plus all active
 * and upcoming schedules targeting this display (All Displays or this display specifically).
 * Excludes expired schedules and other displays' playlists.
 */
export const getManifestForDisplay = internalQuery({
	args: {
		displayToken: v.string()
	},
	handler: async (
		ctx,
		args
	): Promise<{
		updatedAt: number;
		files: DisplayManifestFile[];
		urls: DisplayManifestUrl[];
		power: DisplayPowerConfigPayload;
	} | null> => {
		const display = await verifyActiveDisplayToken(ctx, args.displayToken);
		if (!display) return null;

		const [{ hasSyncedDrive, relevantSchedules, allPlaylists }, power] = await Promise.all([
			loadDisplayManifestPlaylists(ctx, display),
			buildPowerPayloadForDisplay(ctx, display)
		]);

		const seenDriveIds = new Set<string>();
		const seenUrlKeys = new Set<string>();
		const mediaRefs: Array<{ driveFileId: string; fallbackMimeType: string }> = [];
		const urlRefs: Array<{
			cacheKey: string;
			urlId?: Id<'slideshow_urls'>;
			url: string;
			playlistUpdatedAt: number;
		}> = [];
		let latestUpdatedAt = 0;

		for (const pl of allPlaylists) {
			if (pl.updatedAt > latestUpdatedAt) latestUpdatedAt = pl.updatedAt;
			for (const slide of pl.slides) {
				if ((slide.kind === 'image' || slide.kind === 'video') && slide.driveFileId) {
					if (seenDriveIds.has(slide.driveFileId)) continue;
					seenDriveIds.add(slide.driveFileId);
					mediaRefs.push({
						driveFileId: slide.driveFileId,
						fallbackMimeType:
							slide.mimeType ?? (slide.kind === 'video' ? 'video/mp4' : 'image/jpeg')
					});
				} else if (slide.kind === 'url' && slide.url?.trim()) {
					const trimmedUrl = slide.url.trim();
					const cacheKey = urlSlideCacheKey({ urlId: slide.urlId, url: trimmedUrl });
					if (seenUrlKeys.has(cacheKey)) continue;
					seenUrlKeys.add(cacheKey);
					urlRefs.push({
						cacheKey,
						urlId: slide.urlId,
						url: trimmedUrl,
						playlistUpdatedAt: pl.updatedAt
					});
				}
			}
		}
		for (const s of relevantSchedules) {
			if (s.updatedAt > latestUpdatedAt) latestUpdatedAt = s.updatedAt;
		}

		const distinctUrlIds = Array.from(
			new Set(
				urlRefs.map((ref) => ref.urlId).filter((id): id is Id<'slideshow_urls'> => id !== undefined)
			)
		);
		const [mediaDocs, urlDocs] = await Promise.all([
			Promise.all(
				mediaRefs.map((ref) =>
					ctx.db
						.query('slideshow_media')
						.withIndex('by_driveFileId', (q) => q.eq('driveFileId', ref.driveFileId))
						.first()
				)
			),
			Promise.all(distinctUrlIds.map((id) => ctx.db.get(id)))
		]);

		const urlDocById = new Map<Id<'slideshow_urls'>, Doc<'slideshow_urls'>>();
		for (const doc of urlDocs) {
			if (doc) urlDocById.set(doc._id, doc);
		}

		const files: DisplayManifestFile[] = [];
		for (let idx = 0; idx < mediaRefs.length; idx++) {
			const ref = mediaRefs[idx];
			const doc = mediaDocs[idx];
			// Once Drive has been synced, omit files missing from `slideshow_media` so the Pi
			// daemon prunes deleted Drive files from local disk instead of playing stale cache.
			if (hasSyncedDrive && !doc) continue;
			files.push({
				driveFileId: ref.driveFileId,
				mimeType: doc?.mimeType ?? ref.fallbackMimeType,
				...(doc?.modifiedTime ? { modifiedTime: doc.modifiedTime } : {}),
				...(doc?.md5Checksum ? { md5Checksum: doc.md5Checksum } : {})
			});
		}

		const urls: DisplayManifestUrl[] = [];
		for (const ref of urlRefs) {
			const doc = ref.urlId ? urlDocById.get(ref.urlId) : undefined;
			const updatedAt = doc?.updatedAt ?? ref.playlistUpdatedAt;
			if (updatedAt > latestUpdatedAt) latestUpdatedAt = updatedAt;
			const needsThumbnail = Boolean(
				doc &&
				(doc.thumbnailSource !== 'pi_snapshot' || (doc.thumbnailUpdatedAt ?? 0) < doc.updatedAt)
			);
			urls.push({
				cacheKey: ref.cacheKey,
				...(ref.urlId ? { urlId: ref.urlId } : {}),
				url: doc?.url ?? ref.url,
				updatedAt,
				needsThumbnail
			});
		}

		return {
			updatedAt: latestUpdatedAt,
			files,
			urls,
			power
		};
	}
});

/**
 * Internal atomic replacement of synced Media Library rows.
 * Deliberately never touches `slideshow_playlists` so live TVs are not invalidated.
 * Updating `slideshow.driveLastSyncedAt` notifies paired displays to sync.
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
				thumbnailUrl: v.optional(v.string()),
				thumbnailStorageId: v.optional(v.id('_storage'))
			})
		)
	},
	handler: async (ctx, args) => {
		const existing = await ctx.db.query('slideshow_media').take(MAX_MEDIA_LIBRARY_ITEMS + 200);
		const existingByDriveId = new Map<string, Doc<'slideshow_media'>>();
		const duplicateRowIds = new Set<Id<'slideshow_media'>>();
		for (const row of existing) {
			if (existingByDriveId.has(row.driveFileId)) {
				duplicateRowIds.add(row._id);
			} else {
				existingByDriveId.set(row.driveFileId, row);
			}
		}
		const incomingIds = new Set<string>();
		const retainedStorageIds = new Set<Id<'_storage'>>();

		for (const item of args.items) {
			incomingIds.add(item.driveFileId);
			if (item.thumbnailStorageId) {
				retainedStorageIds.add(item.thumbnailStorageId);
			}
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
					thumbnailStorageId: item.thumbnailStorageId,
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
			if (duplicateRowIds.has(row._id) || !incomingIds.has(row.driveFileId)) {
				await ctx.db.delete(row._id);
			}
			if (row.thumbnailStorageId && !retainedStorageIds.has(row.thumbnailStorageId)) {
				try {
					await ctx.storage.delete(row.thumbnailStorageId);
				} catch {
					// Ignore already-deleted storage blobs
				}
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

async function clearOtherDefaults(
	ctx: MutationCtx,
	exceptPlaylistId?: Id<'slideshow_playlists'>
): Promise<void> {
	const [explicitDefaults, legacyDefaults] = await Promise.all([
		ctx.db
			.query('slideshow_playlists')
			.withIndex('by_isDefault', (q) => q.eq('isDefault', true))
			.take(MAX_PLAYLISTS),
		ctx.db
			.query('slideshow_playlists')
			.withIndex('by_key', (q) => q.eq('key', 'default'))
			.take(MAX_PLAYLISTS)
	]);
	const seen = new Set<Id<'slideshow_playlists'>>();
	for (const row of [...explicitDefaults, ...legacyDefaults]) {
		if (row._id === exceptPlaylistId || seen.has(row._id)) continue;
		seen.add(row._id);
		await ctx.db.patch(row._id, {
			isDefault: false,
			...(row.key !== undefined ? { key: undefined } : {})
		});
	}
}

async function readPlaylistDependencies(
	ctx: MutationCtx,
	playlistId: Id<'slideshow_playlists'>,
	now: number
) {
	const [assignedRows, activeOrUpcomingSchedules, pastSchedules] = await Promise.all([
		ctx.db
			.query('displays')
			.withIndex('by_defaultPlaylistId', (q) => q.eq('defaultPlaylistId', playlistId))
			.take(100),
		ctx.db
			.query('slideshow_schedules')
			.withIndex('by_playlistId_endAt', (q) => q.eq('playlistId', playlistId).gt('endAt', now))
			.take(MAX_SCHEDULES),
		ctx.db
			.query('slideshow_schedules')
			.withIndex('by_playlistId_endAt', (q) => q.eq('playlistId', playlistId).lte('endAt', now))
			.take(MAX_SCHEDULES)
	]);
	const activeDisplays = assignedRows.filter((d) => d.status === 'active');
	const revokedDisplays = assignedRows.filter((d) => d.status !== 'active');
	return { activeDisplays, revokedDisplays, activeOrUpcomingSchedules, pastSchedules };
}

function formatScheduleSummary(
	schedules: ReadonlyArray<Pick<Doc<'slideshow_schedules'>, 'startAt' | 'endAt' | 'targetScope'>>
): string {
	return schedules
		.slice(0, 3)
		.map(
			(s) =>
				`${formatTaipeiDateTimeDisplay(s.startAt)} - ${formatTaipeiDateTimeDisplay(s.endAt)} (${s.targetScope === 'all' ? 'All Displays' : 'Specific Displays'})`
		)
		.join('; ');
}

/**
 * Creates a new playlist or saves edits to an existing playlist.
 * Enforces non-empty slides for the Global Default, assigned displays, and scheduled playlists.
 * Cost: batch point-gets on referenced `slideshow_urls` + bounded reads on playlists/displays/schedules + 2 writes (playlist + `audit_logs`).
 */
export const savePlaylist = mutation({
	args: {
		playlistId: v.optional(v.id('slideshow_playlists')),
		name: v.string(),
		slides: v.array(slideDraftValidator)
	},
	handler: async (ctx, args): Promise<NormalizedPlaylist> => {
		const admin = await requireAdminRole(ctx);
		const name = args.name.trim();
		if (!name) {
			throw new Error('Playlist name is required');
		}

		const normalizedSlides = normalizePlaylistSlides(
			args.slides,
			() => `slide_${generateRandomHex(8)}`,
			{ blockedOrigins: getBlockedDisplayOrigins() }
		);

		const urlIdsToResolve = Array.from(
			new Set(
				normalizedSlides
					.map((s) => (s.kind === 'url' && s.urlId ? s.urlId : null))
					.filter((id): id is Id<'slideshow_urls'> => id !== null)
			)
		);
		const urlDocs = await Promise.all(urlIdsToResolve.map((id) => ctx.db.get(id)));
		const urlDocById = new Map<Id<'slideshow_urls'>, Doc<'slideshow_urls'>>();
		for (const doc of urlDocs) {
			if (doc) urlDocById.set(doc._id, doc);
		}
		const resolvedSlides = normalizedSlides.map((slide) => {
			if (slide.kind !== 'url' || !slide.urlId) return slide;
			const doc = urlDocById.get(slide.urlId);
			if (!doc) {
				throw new Error('One or more selected Web URLs were deleted from the library.');
			}
			return {
				...slide,
				title: doc.title,
				url: doc.url,
				urlId: doc._id
			};
		});
		const storedSlides = toStoredSlides(resolvedSlides);

		const now = Date.now();

		if (args.playlistId) {
			const existing = await ctx.db.get(args.playlistId);
			if (!existing) {
				throw new Error('Playlist not found');
			}
			const existingNorm = normalizePlaylistDoc(existing);
			const isDefault = existingNorm.isDefault;

			if (isDefault && resolvedSlides.length === 0) {
				throw new Error('The Global Default playlist must contain at least one checked item.');
			}

			if (resolvedSlides.length === 0) {
				const deps = await readPlaylistDependencies(ctx, existing._id, now);
				if (deps.activeDisplays.length > 0) {
					const names = deps.activeDisplays.map((d) => d.name).join(', ');
					throw new Error(
						`Cannot save an empty playlist while it is the default for: ${names}. Check at least one item.`
					);
				}
				if (deps.activeOrUpcomingSchedules.length > 0) {
					const summary = formatScheduleSummary(deps.activeOrUpcomingSchedules);
					throw new Error(
						`Cannot save an empty playlist while it has active or upcoming schedule(s): ${summary}. Check at least one item.`
					);
				}
			}

			await ctx.db.patch(existing._id, {
				name,
				isDefault,
				key: undefined,
				slides: storedSlides,
				updatedAt: now,
				updatedBy: admin._id
			});

			await ctx.db.insert('audit_logs', {
				action: 'save_slideshow_playlist',
				performerId: admin._id,
				targetTable: 'slideshow_playlists',
				targetId: existing._id,
				newValue: {
					operation: 'update',
					name,
					isDefault,
					slideCount: resolvedSlides.length
				},
				timestamp: now
			});

			return {
				_id: existing._id,
				name,
				isDefault,
				slides: resolvedSlides,
				updatedAt: now
			};
		}

		const existingPlaylists = await readAllPlaylists(ctx);
		if (existingPlaylists.length >= MAX_PLAYLISTS) {
			throw new Error(`Cannot create more than ${MAX_PLAYLISTS} playlists`);
		}

		const isDefault = existingPlaylists.length === 0;
		if (isDefault && resolvedSlides.length === 0) {
			throw new Error('The Global Default playlist must contain at least one checked item.');
		}

		const playlistId = await ctx.db.insert('slideshow_playlists', {
			name,
			isDefault,
			slides: storedSlides,
			updatedAt: now,
			updatedBy: admin._id
		});

		await ctx.db.insert('audit_logs', {
			action: 'save_slideshow_playlist',
			performerId: admin._id,
			targetTable: 'slideshow_playlists',
			targetId: playlistId,
			newValue: {
				operation: 'create',
				name,
				isDefault,
				slideCount: resolvedSlides.length
			},
			timestamp: now
		});

		return {
			_id: playlistId,
			name,
			isDefault,
			slides: resolvedSlides,
			updatedAt: now
		};
	}
});

/**
 * Renames an existing playlist without modifying its slides.
 * Cost: 1 point-get (`slideshow_playlists`) + 2 writes (`slideshow_playlists` patch, `audit_logs` insert).
 */
export const renamePlaylist = mutation({
	args: {
		playlistId: v.id('slideshow_playlists'),
		name: v.string()
	},
	handler: async (ctx, args) => {
		const admin = await requireAdminRole(ctx);
		const name = args.name.trim();
		if (!name) {
			throw new Error('Playlist name is required');
		}
		const existing = await ctx.db.get(args.playlistId);
		if (!existing) {
			throw new Error('Playlist not found');
		}
		const prev = normalizePlaylistDoc(existing);
		const now = Date.now();
		await ctx.db.patch(existing._id, {
			name,
			isDefault: prev.isDefault,
			key: undefined,
			updatedAt: now,
			updatedBy: admin._id
		});
		await ctx.db.insert('audit_logs', {
			action: 'rename_slideshow_playlist',
			performerId: admin._id,
			targetTable: 'slideshow_playlists',
			targetId: existing._id,
			oldValue: { name: prev.name },
			newValue: { name },
			timestamp: now
		});
		return { _id: existing._id, name };
	}
});

/**
 * Duplicates an existing playlist into a new non-default playlist.
 * Cost: 1 point-get + bounded playlist count read + 2 writes (`slideshow_playlists` insert, `audit_logs` insert).
 */
export const duplicatePlaylist = mutation({
	args: {
		playlistId: v.id('slideshow_playlists'),
		name: v.optional(v.string())
	},
	handler: async (ctx, args): Promise<NormalizedPlaylist> => {
		const admin = await requireAdminRole(ctx);
		const source = await ctx.db.get(args.playlistId);
		if (!source) {
			throw new Error('Playlist not found');
		}
		const existingPlaylists = await readAllPlaylists(ctx);
		if (existingPlaylists.length >= MAX_PLAYLISTS) {
			throw new Error(`Cannot create more than ${MAX_PLAYLISTS} playlists`);
		}
		const sourceNorm = normalizePlaylistDoc(source);
		const name = args.name?.trim() || `${sourceNorm.name} (Copy)`;
		const slides = sourceNorm.slides.map((s) => ({
			...s,
			id: `slide_${generateRandomHex(8)}`
		}));
		const storedSlides = toStoredSlides(slides);
		const now = Date.now();
		const playlistId = await ctx.db.insert('slideshow_playlists', {
			name,
			isDefault: false,
			slides: storedSlides,
			updatedAt: now,
			updatedBy: admin._id
		});
		await ctx.db.insert('audit_logs', {
			action: 'save_slideshow_playlist',
			performerId: admin._id,
			targetTable: 'slideshow_playlists',
			targetId: playlistId,
			newValue: {
				operation: 'duplicate',
				sourcePlaylistId: source._id,
				name,
				slideCount: slides.length
			},
			timestamp: now
		});
		return {
			_id: playlistId,
			name,
			isDefault: false,
			slides,
			updatedAt: now
		};
	}
});

/**
 * Promotes a non-empty playlist to be the Global Default fallback playlist.
 * Cost: 1 point-get + indexed default lookup + 2-3 writes (playlist patches + `audit_logs` insert).
 */
export const setGlobalDefaultPlaylist = mutation({
	args: {
		playlistId: v.id('slideshow_playlists')
	},
	handler: async (ctx, args) => {
		const admin = await requireAdminRole(ctx);
		const target = await ctx.db.get(args.playlistId);
		if (!target) {
			throw new Error('Playlist not found');
		}
		const targetNorm = normalizePlaylistDoc(target);
		if (targetNorm.slides.length === 0) {
			throw new Error('Cannot set an empty playlist as Global Default. Check at least one item.');
		}
		await clearOtherDefaults(ctx, target._id);
		const now = Date.now();
		await ctx.db.patch(target._id, {
			name: targetNorm.name,
			isDefault: true,
			key: undefined,
			slides: toStoredSlides(targetNorm.slides),
			updatedAt: now,
			updatedBy: admin._id
		});
		await ctx.db.insert('audit_logs', {
			action: 'set_default_slideshow_playlist',
			performerId: admin._id,
			targetTable: 'slideshow_playlists',
			targetId: target._id,
			newValue: { name: targetNorm.name },
			timestamp: now
		});
		return { _id: target._id, name: targetNorm.name, isDefault: true };
	}
});

/**
 * Deletes a non-default, unused playlist and cleans up any expired past schedules referencing it.
 * Cost: 1 point-get + 2 indexed dependency lookups + deletes + 1 `audit_logs` insert.
 */
export const deletePlaylist = mutation({
	args: {
		playlistId: v.id('slideshow_playlists')
	},
	handler: async (ctx, args) => {
		const admin = await requireAdminRole(ctx);
		const target = await ctx.db.get(args.playlistId);
		if (!target) {
			throw new Error('Playlist not found');
		}
		const targetNorm = normalizePlaylistDoc(target);
		if (targetNorm.isDefault) {
			throw new Error(
				'Cannot delete the Global Default playlist. Set another playlist as Global Default first.'
			);
		}
		const now = Date.now();
		const deps = await readPlaylistDependencies(ctx, target._id, now);
		if (deps.activeDisplays.length > 0) {
			const names = deps.activeDisplays.map((d) => d.name).join(', ');
			throw new Error(
				`Cannot delete "${targetNorm.name}" because it is assigned as the default playlist for: ${names}.`
			);
		}
		if (deps.activeOrUpcomingSchedules.length > 0) {
			const summary = formatScheduleSummary(deps.activeOrUpcomingSchedules);
			throw new Error(
				`Cannot delete "${targetNorm.name}" because it is used by active or upcoming schedule(s): ${summary}. Delete those schedules first.`
			);
		}
		for (const revokedDisplay of deps.revokedDisplays) {
			await ctx.db.patch(revokedDisplay._id, { defaultPlaylistId: undefined });
		}
		for (const pastSchedule of deps.pastSchedules) {
			await ctx.db.delete(pastSchedule._id);
		}
		await ctx.db.delete(target._id);
		await ctx.db.insert('audit_logs', {
			action: 'delete_slideshow_playlist',
			performerId: admin._id,
			targetTable: 'slideshow_playlists',
			targetId: target._id,
			oldValue: { name: targetNorm.name, cleanedPastSchedules: deps.pastSchedules.length },
			timestamp: now
		});
		return { deleted: true };
	}
});

async function validateAndCheckSchedule(
	ctx: MutationCtx,
	args: {
		scheduleId?: Id<'slideshow_schedules'>;
		playlistId: Id<'slideshow_playlists'>;
		targetScope: ScheduleTargetScope;
		displayIds: Id<'displays'>[];
		startAt: number;
		endAt: number;
	}
): Promise<{
	playlist: NormalizedPlaylist;
	normalizedDisplayIds: Id<'displays'>[];
}> {
	if (!Number.isFinite(args.startAt) || !Number.isFinite(args.endAt)) {
		throw new Error('Schedule start and end times must be valid timestamps.');
	}
	if (args.startAt >= args.endAt) {
		throw new Error('Schedule start time must be before end time.');
	}

	const playlistDoc = await ctx.db.get(args.playlistId);
	if (!playlistDoc) {
		throw new Error('Selected playlist was not found.');
	}
	const playlist = normalizePlaylistDoc(playlistDoc);
	if (playlist.slides.length === 0) {
		throw new Error('Cannot schedule an empty playlist. Check at least one item first.');
	}

	let normalizedDisplayIds: Id<'displays'>[] = [];
	if (args.targetScope === 'displays') {
		normalizedDisplayIds = Array.from(new Set(args.displayIds));
		if (normalizedDisplayIds.length === 0) {
			throw new Error('Select at least one active display for a display-specific schedule.');
		}
		const displayDocs = await Promise.all(normalizedDisplayIds.map((id) => ctx.db.get(id)));
		for (let i = 0; i < displayDocs.length; i++) {
			const doc = displayDocs[i];
			if (!doc || doc.status !== 'active') {
				throw new Error('Schedules can only target active paired displays.');
			}
		}
	}

	// Check same-scope overlaps against schedules whose window ends after candidate startAt
	const candidateOverlaps = await ctx.db
		.query('slideshow_schedules')
		.withIndex('by_endAt', (q) => q.gt('endAt', args.startAt))
		.take(MAX_SCHEDULES);

	const conflictHit = findSameScopeScheduleConflict(
		{
			id: args.scheduleId,
			targetScope: args.targetScope,
			displayIds: normalizedDisplayIds,
			startAt: args.startAt,
			endAt: args.endAt
		},
		candidateOverlaps.map((s) => ({
			id: s._id,
			playlistId: s.playlistId,
			targetScope: s.targetScope,
			displayIds: s.displayIds,
			startAt: s.startAt,
			endAt: s.endAt
		}))
	);

	if (conflictHit) {
		const conflictPlaylistDoc = await ctx.db.get(conflictHit.conflict.playlistId);
		const conflictPlaylistName = conflictPlaylistDoc
			? normalizePlaylistDoc(conflictPlaylistDoc).name
			: 'another playlist';
		const windowLabel = `${formatTaipeiDateTimeDisplay(conflictHit.conflict.startAt)} - ${formatTaipeiDateTimeDisplay(conflictHit.conflict.endAt)} (Asia/Taipei)`;
		if (args.targetScope === 'all') {
			throw new Error(
				`Schedule conflicts with existing All Displays schedule "${conflictPlaylistName}" (${windowLabel}).`
			);
		}
		const conflictDisplayDocs = await Promise.all(
			conflictHit.overlappingDisplayIds.map((id) => ctx.db.get(id as Id<'displays'>))
		);
		const displayNames = conflictDisplayDocs
			.filter((d): d is Doc<'displays'> => d !== null)
			.map((d) => d.name)
			.join(', ');
		throw new Error(
			`Schedule conflicts on ${displayNames || 'selected display(s)'} with "${conflictPlaylistName}" (${windowLabel}).`
		);
	}

	return { playlist, normalizedDisplayIds };
}

/**
 * Creates a playlist schedule entry targeting All Displays or specific active displays.
 * Cost: bounded indexed overlap check + point-gets + 2 writes (`slideshow_schedules` insert, `audit_logs` insert).
 * Enforces a cap of MAX_SCHEDULES active/upcoming schedules and prunes ancient expired schedules.
 */
export const createSchedule = mutation({
	args: {
		playlistId: v.id('slideshow_playlists'),
		targetScope: scheduleTargetScopeValidator,
		displayIds: v.array(v.id('displays')),
		startAt: v.number(),
		endAt: v.number()
	},
	handler: async (ctx, args) => {
		const admin = await requireAdminRole(ctx);
		const now = Date.now();
		const { playlist, normalizedDisplayIds } = await validateAndCheckSchedule(ctx, args);

		// Enforce cap on active/upcoming schedules
		if (args.endAt > now) {
			const activeOrUpcoming = await ctx.db
				.query('slideshow_schedules')
				.withIndex('by_endAt', (q) => q.gt('endAt', now))
				.take(MAX_SCHEDULES);
			if (activeOrUpcoming.length >= MAX_SCHEDULES) {
				throw new Error(`Cannot have more than ${MAX_SCHEDULES} active or upcoming schedules.`);
			}
		}

		// Opportunistically prune ancient expired schedules (older than 90 days)
		const pruneCutoff = now - 90 * 24 * 60 * 60 * 1000;
		const ancientExpired = await ctx.db
			.query('slideshow_schedules')
			.withIndex('by_endAt', (q) => q.lte('endAt', pruneCutoff))
			.take(50);
		for (const row of ancientExpired) {
			await ctx.db.delete(row._id);
		}

		const scheduleId = await ctx.db.insert('slideshow_schedules', {
			playlistId: args.playlistId,
			targetScope: args.targetScope,
			displayIds: normalizedDisplayIds,
			startAt: args.startAt,
			endAt: args.endAt,
			createdAt: now,
			createdBy: admin._id,
			updatedAt: now,
			updatedBy: admin._id
		});
		await ctx.db.insert('audit_logs', {
			action: 'create_slideshow_schedule',
			performerId: admin._id,
			targetTable: 'slideshow_schedules',
			targetId: scheduleId,
			newValue: {
				playlistId: args.playlistId,
				playlistName: playlist.name,
				targetScope: args.targetScope,
				displayIds: normalizedDisplayIds,
				startAt: args.startAt,
				endAt: args.endAt
			},
			timestamp: now
		});
		return {
			_id: scheduleId,
			playlistId: args.playlistId,
			targetScope: args.targetScope,
			displayIds: normalizedDisplayIds,
			startAt: args.startAt,
			endAt: args.endAt
		};
	}
});

/**
 * Updates an existing playlist schedule entry with conflict validation.
 * Cost: bounded indexed overlap check + point-gets + 2 writes (`slideshow_schedules` patch, `audit_logs` insert).
 */
export const updateSchedule = mutation({
	args: {
		scheduleId: v.id('slideshow_schedules'),
		playlistId: v.id('slideshow_playlists'),
		targetScope: scheduleTargetScopeValidator,
		displayIds: v.array(v.id('displays')),
		startAt: v.number(),
		endAt: v.number()
	},
	handler: async (ctx, args) => {
		const admin = await requireAdminRole(ctx);
		const existing = await ctx.db.get(args.scheduleId);
		if (!existing) {
			throw new Error('Schedule not found');
		}
		const { playlist, normalizedDisplayIds } = await validateAndCheckSchedule(ctx, args);
		const now = Date.now();
		await ctx.db.patch(existing._id, {
			playlistId: args.playlistId,
			targetScope: args.targetScope,
			displayIds: normalizedDisplayIds,
			startAt: args.startAt,
			endAt: args.endAt,
			updatedAt: now,
			updatedBy: admin._id
		});
		await ctx.db.insert('audit_logs', {
			action: 'update_slideshow_schedule',
			performerId: admin._id,
			targetTable: 'slideshow_schedules',
			targetId: existing._id,
			oldValue: {
				playlistId: existing.playlistId,
				targetScope: existing.targetScope,
				displayIds: existing.displayIds,
				startAt: existing.startAt,
				endAt: existing.endAt
			},
			newValue: {
				playlistId: args.playlistId,
				playlistName: playlist.name,
				targetScope: args.targetScope,
				displayIds: normalizedDisplayIds,
				startAt: args.startAt,
				endAt: args.endAt
			},
			timestamp: now
		});
		return {
			_id: existing._id,
			playlistId: args.playlistId,
			targetScope: args.targetScope,
			displayIds: normalizedDisplayIds,
			startAt: args.startAt,
			endAt: args.endAt
		};
	}
});

/**
 * Deletes a playlist schedule entry.
 * Cost: 1 point-get (`slideshow_schedules`) + 2 writes (delete, `audit_logs` insert).
 */
export const deleteSchedule = mutation({
	args: {
		scheduleId: v.id('slideshow_schedules')
	},
	handler: async (ctx, args) => {
		const admin = await requireAdminRole(ctx);
		const existing = await ctx.db.get(args.scheduleId);
		if (!existing) {
			throw new Error('Schedule not found');
		}
		const now = Date.now();
		await ctx.db.delete(existing._id);
		await ctx.db.insert('audit_logs', {
			action: 'delete_slideshow_schedule',
			performerId: admin._id,
			targetTable: 'slideshow_schedules',
			targetId: existing._id,
			oldValue: {
				playlistId: existing.playlistId,
				targetScope: existing.targetScope,
				displayIds: existing.displayIds,
				startAt: existing.startAt,
				endAt: existing.endAt
			},
			timestamp: now
		});
		return { deleted: true };
	}
});
