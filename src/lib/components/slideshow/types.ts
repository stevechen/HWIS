import type { Id } from '$convex/_generated/dataModel';
import type { ScheduleTargetScope, SlideshowSlide } from '$convex/shared/slideshow';

export type AdminSlide = SlideshowSlide<Id<'slideshow_urls'>> & {
	sourceMissing?: boolean;
};

export type AdminPlaylist = {
	_id: Id<'slideshow_playlists'>;
	name: string;
	isDefault: boolean;
	slides: AdminSlide[];
	updatedAt: number;
};

export type AdminSchedule = {
	_id: Id<'slideshow_schedules'>;
	playlistId: Id<'slideshow_playlists'>;
	targetScope: ScheduleTargetScope;
	displayIds: Id<'displays'>[];
	startAt: number;
	endAt: number;
	createdAt: number;
	updatedAt: number;
};

export type AdminMediaItem = {
	_id: Id<'slideshow_media'>;
	driveFileId: string;
	name: string;
	mimeType: string;
	mediaKind: 'image' | 'video';
	sizeBytes: number;
	modifiedTime: string;
	thumbnailUrl?: string;
};

export type AdminUrlItem = {
	_id: Id<'slideshow_urls'>;
	title: string;
	url: string;
	note?: string;
	thumbnailUrl?: string;
	thumbnailSource?: 'pi_snapshot' | 'og_image';
	thumbnailUpdatedAt?: number;
	createdAt: number;
	updatedAt: number;
};

export type AdminDisplay = {
	_id: Id<'displays'>;
	name: string;
	status: 'active' | 'revoked';
	defaultPlaylistId: Id<'slideshow_playlists'> | null;
	createdAt: number;
	revokedAt: number | null;
	lastSeenAt: number | null;
};

export type BoardFlags = {
	housesEnabled: boolean;
	classesEnabled: boolean;
};

export type BoardThumbnails = {
	houses: string | null;
	classes: string | null;
};
