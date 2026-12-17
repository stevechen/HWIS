import type { Id } from '$convex/_generated/dataModel';
import {
	DEFAULT_WEEKLY_POWER_SCHEDULE,
	cloneWeeklyPowerSchedule,
	type CommandExecutionStatus,
	type DisplayPowerCommand,
	type DisplayPowerOverrideCommand,
	type PowerOverrideKind,
	type PowerOverrideTargetScope,
	type PowerScheduleMode,
	type ReportedPowerState,
	type WeeklyPowerSchedule
} from '$convex/shared/display_power';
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

/**
 * Admin-facing TV power snapshot mirroring `api.displayPower.getAdminPowerState`.
 * Kept structurally in sync with the Convex query so components can be rendered
 * with plain fixtures in component tests.
 */
export type AdminGlobalPowerSchedule = {
	enabled: boolean;
	days: WeeklyPowerSchedule;
	updatedAt: number;
};

export type AdminDisplayPowerConfig = {
	_id: Id<'display_power_configs'>;
	displayId: Id<'displays'>;
	scheduleMode: PowerScheduleMode;
	customDays?: WeeklyPowerSchedule;
	scheduleUpdatedAt: number;
	lastCommand?: DisplayPowerCommand;
	lastPowerCommand?: DisplayPowerOverrideCommand;
	updatedAt: number;
};

export type AdminDisplayPowerState = {
	_id: Id<'display_power_states'>;
	displayId: Id<'displays'>;
	reportedPower: ReportedPowerState;
	cecAvailable: boolean;
	cecAdapter?: string;
	cecError?: string;
	daemonVersion?: number;
	lastCommandId?: string;
	lastCommandStatus?: CommandExecutionStatus;
	lastCommandError?: string;
	lastCommandAt?: number;
	reportedAt: number;
};

export type AdminPowerOverride = {
	_id: Id<'display_power_overrides'>;
	startDate: string;
	endDate: string;
	kind: PowerOverrideKind;
	onTime?: string;
	offTime?: string;
	label?: string;
	targetScope: PowerOverrideTargetScope;
	displayIds: Id<'displays'>[];
	createdAt: number;
	updatedAt: number;
};

export type AdminPowerState = {
	globalSchedule: AdminGlobalPowerSchedule;
	overrides: AdminPowerOverride[];
	configs: AdminDisplayPowerConfig[];
	states: AdminDisplayPowerState[];
};

export function createEmptyAdminPowerState(): AdminPowerState {
	return {
		globalSchedule: {
			enabled: false,
			days: cloneWeeklyPowerSchedule(DEFAULT_WEEKLY_POWER_SCHEDULE),
			updatedAt: 0
		},
		overrides: [],
		configs: [],
		states: []
	};
}
