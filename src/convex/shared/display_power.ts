// TV power schedule & manual-override policy for paired Raspberry Pi displays.
//
// Pure, zero-dependency Asia/Taipei schedule math shared by the Convex backend
// (and mirrored in the Pi daemon so offline schedule execution agrees with the
// server). Asia/Taipei is a fixed UTC+8 with no DST, so shifting by
// `TAIWAN_OFFSET_MS` and reading UTC calendar fields gives exact Taipei wall
// clock time independent of the host timezone.

import { TAIWAN_OFFSET_MS } from './evaluation_week';

export const DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export type DayKey = (typeof DAY_KEYS)[number];

const WEEKDAY_KEYS: readonly DayKey[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const DAY_MS = 24 * 60 * 60 * 1000;

export type DayPowerWindow = {
	enabled: boolean;
	onTime: string;
	offTime: string;
};

export type WeeklyPowerSchedule = Record<DayKey, DayPowerWindow>;

export const DEFAULT_WEEKLY_POWER_SCHEDULE: WeeklyPowerSchedule = {
	mon: { enabled: true, onTime: '07:30', offTime: '17:30' },
	tue: { enabled: true, onTime: '07:30', offTime: '17:30' },
	wed: { enabled: true, onTime: '07:30', offTime: '17:30' },
	thu: { enabled: true, onTime: '07:30', offTime: '17:30' },
	fri: { enabled: true, onTime: '07:30', offTime: '17:30' },
	sat: { enabled: false, onTime: '07:30', offTime: '17:30' },
	sun: { enabled: false, onTime: '07:30', offTime: '17:30' }
};

export type PowerScheduleMode = 'inherit' | 'custom' | 'manual';
export type PowerOverrideKind = 'off' | 'custom';
export type PowerOverrideTargetScope = 'all' | 'displays';

export type PowerOverrideRule = {
	id: string;
	startDate: string;
	endDate: string;
	kind: PowerOverrideKind;
	onTime?: string;
	offTime?: string;
	label?: string;
	targetScope: PowerOverrideTargetScope;
	displayIds: string[];
};

export type PowerCommandAction = 'on' | 'off' | 'refresh';

export type DisplayPowerCommand = {
	commandId: string;
	action: PowerCommandAction;
	issuedAt: number;
	expiresAt: number;
};

export type DisplayPowerOverrideCommand = {
	commandId: string;
	action: 'on' | 'off';
	issuedAt: number;
	expiresAt: number;
};

export type ReportedPowerState = 'on' | 'standby' | 'unknown';
export type CommandExecutionStatus = 'pending' | 'succeeded' | 'failed' | 'timed_out';

export const POWER_COMMAND_TTL_MS = 15 * 60 * 1000;
export const DISPLAY_OFFLINE_THRESHOLD_MS = 10 * 60 * 1000;
export const MAX_POWER_OVERRIDES = 200;
export const MAX_POWER_OVERRIDE_LABEL_LENGTH = 80;
export const POWER_DAEMON_VERSION = 2;

export type DisplayPowerConfigPayload = {
	displayId: string;
	scheduleMode: PowerScheduleMode;
	globalEnabled: boolean;
	globalDays: WeeklyPowerSchedule;
	customDays: WeeklyPowerSchedule | null;
	scheduleUpdatedAt: number;
	overrides: PowerOverrideRule[];
	lastCommand: DisplayPowerCommand | null;
	lastPowerCommand: DisplayPowerOverrideCommand | null;
};

export type PowerSchedulePayload = Pick<
	DisplayPowerConfigPayload,
	'displayId' | 'scheduleMode' | 'globalEnabled' | 'globalDays' | 'customDays' | 'overrides'
>;

export type ResolvedDayWindow = {
	scheduled: boolean;
	window: { onTime: string; offTime: string } | null;
	source: 'manual' | 'disabled' | 'inherit' | 'custom' | 'override';
	overrideLabel?: string;
};

export type PowerScheduleTransition = {
	at: number;
	target: 'on' | 'off';
};

type TimedPowerTransition = {
	at: number;
	target: 'on' | 'off';
	reason: 'schedule' | 'safety_cutoff';
};

export type EffectivePowerState = {
	desiredState: 'on' | 'off';
	source: 'manual_override' | 'manual_only' | 'schedule' | 'pending_next_transition';
	overrideActive: boolean;
	overrideUntil: number | null;
	safetyCutoffApplied: boolean;
	nextTransition: TimedPowerTransition | null;
};

export type DisplayPowerHealth = {
	offline: boolean;
	daemonUpdateNeeded: boolean;
	reportedPower: ReportedPowerState;
	cecAvailable: boolean;
	commandStatus: CommandExecutionStatus | null;
	commandError: string | null;
};

type ValidationOverrideInput<T extends string = string> = {
	startDate: string;
	endDate: string;
	kind: PowerOverrideKind;
	onTime?: string;
	offTime?: string;
	label?: string;
	targetScope: PowerOverrideTargetScope;
	displayIds: readonly T[];
};

export type ValidatedPowerOverride<T extends string = string> = {
	startDate: string;
	endDate: string;
	kind: PowerOverrideKind;
	onTime?: string;
	offTime?: string;
	label?: string;
	targetScope: PowerOverrideTargetScope;
	displayIds: T[];
};

type PowerOverrideRange = {
	id?: string;
	startDate: string;
	endDate: string;
	targetScope: PowerOverrideTargetScope;
	displayIds: readonly string[];
};

function pad2(value: number): string {
	return String(value).padStart(2, '0');
}

function formatUtcDate(date: Date): string {
	return `${String(date.getUTCFullYear()).padStart(4, '0')}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

function parseCalendarDateParts(dateStr: string): { year: number; month: number; day: number } {
	const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
	if (!match) {
		throw new Error(`Invalid calendar date "${dateStr}"; expected YYYY-MM-DD.`);
	}
	const year = Number(match[1]);
	const month = Number(match[2]);
	const day = Number(match[3]);
	const probe = new Date(0);
	probe.setUTCFullYear(year, month - 1, day);
	probe.setUTCHours(0, 0, 0, 0);
	if (
		probe.getUTCFullYear() !== year ||
		probe.getUTCMonth() !== month - 1 ||
		probe.getUTCDate() !== day
	) {
		throw new Error(`Invalid calendar date "${dateStr}".`);
	}
	return { year, month, day };
}

function datePartsToUtcMs(year: number, month: number, day: number): number {
	const date = new Date(0);
	date.setUTCFullYear(year, month - 1, day);
	date.setUTCHours(0, 0, 0, 0);
	return date.getTime();
}

function dayKeyForDateStr(dateStr: string): DayKey {
	const { year, month, day } = parseCalendarDateParts(dateStr);
	const probe = new Date(datePartsToUtcMs(year, month, day));
	return WEEKDAY_KEYS[probe.getUTCDay()];
}

export function isValidPowerTime(value: string): boolean {
	const match = /^(\d{2}):(\d{2})$/.exec(value);
	if (!match) return false;
	const hours = Number(match[1]);
	const minutes = Number(match[2]);
	return hours >= 0 && hours <= 23 && minutes >= 0 && minutes <= 59;
}

export function parsePowerTimeMinutes(value: string): number {
	if (!isValidPowerTime(value)) {
		throw new Error(`Invalid power time "${value}"; expected HH:MM (24-hour).`);
	}
	const [hoursRaw, minutesRaw] = value.split(':');
	return Number(hoursRaw) * 60 + Number(minutesRaw);
}

export function isValidCalendarDate(value: string): boolean {
	try {
		parseCalendarDateParts(value);
		return true;
	} catch {
		return false;
	}
}

export function toTaipeiDateParts(epochMs: number): {
	dateStr: string;
	dayKey: DayKey;
	minutesOfDay: number;
} {
	const shifted = new Date(epochMs + TAIWAN_OFFSET_MS);
	const dateStr = formatUtcDate(shifted);
	const dayKey = WEEKDAY_KEYS[shifted.getUTCDay()];
	const minutesOfDay = shifted.getUTCHours() * 60 + shifted.getUTCMinutes();
	return { dateStr, dayKey, minutesOfDay };
}

export function taipeiDateTimeToEpochMs(dateStr: string, hhmm: string): number {
	const { year, month, day } = parseCalendarDateParts(dateStr);
	const minutes = parsePowerTimeMinutes(hhmm);
	const hours = Math.floor(minutes / 60);
	const minutePart = minutes % 60;
	const date = new Date(0);
	date.setUTCFullYear(year, month - 1, day);
	date.setUTCHours(hours, minutePart, 0, 0);
	return date.getTime() - TAIWAN_OFFSET_MS;
}

export function addTaipeiCalendarDays(dateStr: string, deltaDays: number): string {
	const { year, month, day } = parseCalendarDateParts(dateStr);
	const shifted = new Date(datePartsToUtcMs(year, month, day) + deltaDays * DAY_MS);
	return formatUtcDate(shifted);
}

function cloneDayWindow(day: DayPowerWindow): DayPowerWindow {
	return {
		enabled: day.enabled,
		onTime: day.onTime,
		offTime: day.offTime
	};
}

export function cloneWeeklyPowerSchedule(days: WeeklyPowerSchedule): WeeklyPowerSchedule {
	return {
		mon: cloneDayWindow(days.mon),
		tue: cloneDayWindow(days.tue),
		wed: cloneDayWindow(days.wed),
		thu: cloneDayWindow(days.thu),
		fri: cloneDayWindow(days.fri),
		sat: cloneDayWindow(days.sat),
		sun: cloneDayWindow(days.sun)
	};
}

export function validateWeeklyPowerSchedule(days: WeeklyPowerSchedule): WeeklyPowerSchedule {
	for (const key of DAY_KEYS) {
		const day = days[key];
		if (!day || typeof day !== 'object') {
			throw new Error(`Weekly power schedule is missing ${key}.`);
		}
		if (typeof day.enabled !== 'boolean') {
			throw new Error(`Weekly power schedule ${key} enabled must be a boolean.`);
		}
		if (!isValidPowerTime(day.onTime)) {
			throw new Error(`Weekly power schedule ${key} onTime must be a valid HH:MM time.`);
		}
		if (!isValidPowerTime(day.offTime)) {
			throw new Error(`Weekly power schedule ${key} offTime must be a valid HH:MM time.`);
		}
		if (day.enabled && parsePowerTimeMinutes(day.onTime) >= parsePowerTimeMinutes(day.offTime)) {
			throw new Error(
				`Weekly power schedule ${key} onTime must be before offTime (same-day window only).`
			);
		}
	}
	return cloneWeeklyPowerSchedule(days);
}

export function validatePowerOverrideInput<T extends string = string>(
	input: ValidationOverrideInput<T>
): ValidatedPowerOverride<T> {
	if (!isValidCalendarDate(input.startDate)) {
		throw new Error(`Invalid override startDate "${input.startDate}"; expected YYYY-MM-DD.`);
	}
	if (!isValidCalendarDate(input.endDate)) {
		throw new Error(`Invalid override endDate "${input.endDate}"; expected YYYY-MM-DD.`);
	}
	if (input.startDate > input.endDate) {
		throw new Error('Override endDate must be on or after startDate.');
	}
	if (input.kind !== 'off' && input.kind !== 'custom') {
		throw new Error('Override kind must be off or custom.');
	}
	if (input.targetScope !== 'all' && input.targetScope !== 'displays') {
		throw new Error('Override targetScope must be all or displays.');
	}

	const trimmedLabel = input.label?.trim();
	if (trimmedLabel && trimmedLabel.length > MAX_POWER_OVERRIDE_LABEL_LENGTH) {
		throw new Error(
			`Override label must be ${MAX_POWER_OVERRIDE_LABEL_LENGTH} characters or fewer.`
		);
	}

	const validated: ValidatedPowerOverride<T> = {
		startDate: input.startDate,
		endDate: input.endDate,
		kind: input.kind,
		...(trimmedLabel ? { label: trimmedLabel } : {}),
		targetScope: input.targetScope,
		displayIds: []
	};

	if (input.kind === 'custom') {
		if (!input.onTime || !isValidPowerTime(input.onTime)) {
			throw new Error('Custom override requires a valid onTime (HH:MM).');
		}
		if (!input.offTime || !isValidPowerTime(input.offTime)) {
			throw new Error('Custom override requires a valid offTime (HH:MM).');
		}
		if (parsePowerTimeMinutes(input.onTime) >= parsePowerTimeMinutes(input.offTime)) {
			throw new Error('Custom override onTime must be before offTime (same-day window only).');
		}
		validated.onTime = input.onTime;
		validated.offTime = input.offTime;
	}

	if (input.targetScope === 'displays') {
		const seen = new Set<T>();
		const deduped: T[] = [];
		for (const id of input.displayIds) {
			if (!id || seen.has(id)) continue;
			seen.add(id);
			deduped.push(id);
		}
		if (deduped.length === 0) {
			throw new Error('Select at least one display for a display-specific override.');
		}
		validated.displayIds = deduped;
	}

	return validated;
}

export function findPowerOverrideOverlap<T extends PowerOverrideRange>(
	candidate: PowerOverrideRange,
	existing: readonly T[]
): { conflict: T; overlappingDisplayIds: string[] } | null {
	for (const other of existing) {
		if (candidate.id !== undefined && other.id === candidate.id) continue;
		const datesOverlap =
			candidate.startDate <= other.endDate && other.startDate <= candidate.endDate;
		if (!datesOverlap) continue;

		if (candidate.targetScope === 'all' && other.targetScope === 'all') {
			return { conflict: other, overlappingDisplayIds: [] };
		}
		if (candidate.targetScope === 'displays' && other.targetScope === 'displays') {
			const otherIds = new Set(other.displayIds);
			const overlappingDisplayIds: string[] = [];
			for (const id of candidate.displayIds) {
				if (otherIds.has(id) && !overlappingDisplayIds.includes(id)) {
					overlappingDisplayIds.push(id);
				}
			}
			if (overlappingDisplayIds.length > 0) {
				return { conflict: other, overlappingDisplayIds };
			}
		}
	}
	return null;
}

export function resolveDayWindowForDate(
	payload: PowerSchedulePayload,
	dateStr: string
): ResolvedDayWindow {
	if (payload.scheduleMode === 'manual') {
		return { scheduled: false, window: null, source: 'manual' };
	}

	const baselineEnabled = payload.scheduleMode === 'custom' ? true : payload.globalEnabled;
	const baselineDays =
		payload.scheduleMode === 'custom'
			? (payload.customDays ?? payload.globalDays)
			: payload.globalDays;

	const matching = payload.overrides.filter(
		(override) => override.startDate <= dateStr && dateStr <= override.endDate
	);
	const displayOverride = matching.find(
		(override) =>
			override.targetScope === 'displays' && override.displayIds.includes(payload.displayId)
	);
	const allOverride = baselineEnabled
		? matching.find((override) => override.targetScope === 'all')
		: undefined;
	const winner = displayOverride ?? allOverride;

	if (winner) {
		const labelPart = winner.label ? { overrideLabel: winner.label } : {};
		if (winner.kind === 'off') {
			return {
				scheduled: false,
				window: null,
				source: 'override',
				...labelPart
			};
		}
		if (
			winner.onTime &&
			winner.offTime &&
			isValidPowerTime(winner.onTime) &&
			isValidPowerTime(winner.offTime) &&
			parsePowerTimeMinutes(winner.onTime) < parsePowerTimeMinutes(winner.offTime)
		) {
			return {
				scheduled: true,
				window: { onTime: winner.onTime, offTime: winner.offTime },
				source: 'override',
				...labelPart
			};
		}
	}

	if (!baselineEnabled) {
		return { scheduled: false, window: null, source: 'disabled' };
	}

	const dayKey = dayKeyForDateStr(dateStr);
	const day = baselineDays[dayKey];
	if (!day || !day.enabled) {
		return { scheduled: false, window: null, source: payload.scheduleMode };
	}
	return {
		scheduled: true,
		window: { onTime: day.onTime, offTime: day.offTime },
		source: payload.scheduleMode
	};
}

function dayWindowTransitions(
	payload: PowerSchedulePayload,
	dateStr: string
): { onMs: number; offMs: number } | null {
	const win = resolveDayWindowForDate(payload, dateStr);
	if (!win.scheduled || !win.window) return null;
	if (!isValidPowerTime(win.window.onTime) || !isValidPowerTime(win.window.offTime)) {
		return null;
	}
	const onMs = taipeiDateTimeToEpochMs(dateStr, win.window.onTime);
	const offMs = taipeiDateTimeToEpochMs(dateStr, win.window.offTime);
	if (onMs >= offMs) return null;
	return { onMs, offMs };
}

export function findNextScheduledTransition(
	payload: PowerSchedulePayload,
	afterMs: number
): PowerScheduleTransition | null {
	const startDate = toTaipeiDateParts(afterMs).dateStr;
	for (let offset = 0; offset < 370; offset++) {
		const dateStr = addTaipeiCalendarDays(startDate, offset);
		const transitions = dayWindowTransitions(payload, dateStr);
		if (!transitions) continue;
		if (transitions.onMs > afterMs) return { at: transitions.onMs, target: 'on' };
		if (transitions.offMs > afterMs) return { at: transitions.offMs, target: 'off' };
	}
	return null;
}

export function findPreviousScheduledTransition(
	payload: PowerSchedulePayload,
	atOrBeforeMs: number
): PowerScheduleTransition | null {
	const startDate = toTaipeiDateParts(atOrBeforeMs).dateStr;
	for (let offset = 0; offset < 370; offset++) {
		const dateStr = addTaipeiCalendarDays(startDate, -offset);
		const transitions = dayWindowTransitions(payload, dateStr);
		if (!transitions) continue;
		if (transitions.offMs <= atOrBeforeMs) return { at: transitions.offMs, target: 'off' };
		if (transitions.onMs <= atOrBeforeMs) return { at: transitions.onMs, target: 'on' };
	}
	return null;
}

function findNextTransitionWithTarget(
	payload: PowerSchedulePayload,
	afterMs: number,
	target: 'on' | 'off'
): PowerScheduleTransition | null {
	const startDate = toTaipeiDateParts(afterMs).dateStr;
	for (let offset = 0; offset < 370; offset++) {
		const dateStr = addTaipeiCalendarDays(startDate, offset);
		const transitions = dayWindowTransitions(payload, dateStr);
		if (!transitions) continue;
		if (target === 'on' && transitions.onMs > afterMs) {
			return { at: transitions.onMs, target: 'on' };
		}
		if (target === 'off' && transitions.offMs > afterMs) {
			return { at: transitions.offMs, target: 'off' };
		}
	}
	return null;
}

export function computeManualOverrideUntil(
	payload: PowerSchedulePayload,
	cmd: DisplayPowerOverrideCommand
): { until: number | null; safetyCutoffApplied: boolean } {
	if (cmd.action === 'off') {
		const nextOn = findNextTransitionWithTarget(payload, cmd.issuedAt, 'on');
		return { until: nextOn ? nextOn.at : null, safetyCutoffApplied: false };
	}

	const { dateStr } = toTaipeiDateParts(cmd.issuedAt);
	const win = resolveDayWindowForDate(payload, dateStr);
	if (win.scheduled && win.window) {
		const onMs = taipeiDateTimeToEpochMs(dateStr, win.window.onTime);
		const offMs = taipeiDateTimeToEpochMs(dateStr, win.window.offTime);
		if (onMs <= cmd.issuedAt && cmd.issuedAt < offMs) {
			return { until: offMs, safetyCutoffApplied: false };
		}
	}

	if (payload.scheduleMode === 'manual') {
		return { until: null, safetyCutoffApplied: false };
	}

	const nextAny = findNextScheduledTransition(payload, cmd.issuedAt);
	if (!nextAny) {
		return { until: null, safetyCutoffApplied: false };
	}

	let safetyCutoff = taipeiDateTimeToEpochMs(dateStr, '23:59');
	if (cmd.issuedAt >= safetyCutoff) {
		safetyCutoff = taipeiDateTimeToEpochMs(addTaipeiCalendarDays(dateStr, 1), '23:59');
	}
	const nextOff = findNextTransitionWithTarget(payload, cmd.issuedAt, 'off');
	const until = nextOff ? Math.min(safetyCutoff, nextOff.at) : safetyCutoff;
	return {
		until,
		safetyCutoffApplied: !nextOff || safetyCutoff <= nextOff.at
	};
}

const manualOnlyState: EffectivePowerState = {
	desiredState: 'on',
	source: 'manual_only',
	overrideActive: false,
	overrideUntil: null,
	safetyCutoffApplied: false,
	nextTransition: null
};

export function evaluateEffectivePowerState(
	payload: DisplayPowerConfigPayload,
	nowMs: number,
	options?: { context?: 'live' | 'boot'; lastAppliedDesiredState?: 'on' | 'off' | null }
): EffectivePowerState {
	let lastOverrideUntil: number | null = null;

	if (payload.lastPowerCommand) {
		const override = computeManualOverrideUntil(payload, payload.lastPowerCommand);
		lastOverrideUntil = override.until;
		const active =
			nowMs >= payload.lastPowerCommand.issuedAt &&
			(override.until === null || nowMs < override.until);
		if (active) {
			const nextTarget: 'on' | 'off' = payload.lastPowerCommand.action === 'on' ? 'off' : 'on';
			return {
				desiredState: payload.lastPowerCommand.action,
				source: 'manual_override',
				overrideActive: true,
				overrideUntil: override.until,
				safetyCutoffApplied: override.safetyCutoffApplied,
				nextTransition:
					override.until === null
						? null
						: {
								at: override.until,
								target: nextTarget,
								reason: override.safetyCutoffApplied ? 'safety_cutoff' : 'schedule'
							}
			};
		}
	}

	if (payload.scheduleMode === 'manual') {
		return manualOnlyState;
	}

	const today = toTaipeiDateParts(nowMs).dateStr;
	const win = resolveDayWindowForDate(payload, today);
	const inWindow =
		win.scheduled &&
		win.window !== null &&
		nowMs >= taipeiDateTimeToEpochMs(today, win.window.onTime) &&
		nowMs < taipeiDateTimeToEpochMs(today, win.window.offTime);
	const nextRaw = findNextScheduledTransition(payload, nowMs);
	const prevRaw = findPreviousScheduledTransition(payload, nowMs);

	if (win.source === 'disabled' && nextRaw === null && prevRaw === null) {
		return manualOnlyState;
	}

	const nextTransition: TimedPowerTransition | null = nextRaw
		? { ...nextRaw, reason: 'schedule' }
		: null;

	if (options?.context !== 'boot' && payload.scheduleUpdatedAt > 0) {
		const commandAllowsDeferral =
			!payload.lastPowerCommand ||
			(lastOverrideUntil !== null && lastOverrideUntil < payload.scheduleUpdatedAt);
		const beforeNextTransition = !prevRaw || prevRaw.at < payload.scheduleUpdatedAt;
		if (commandAllowsDeferral && beforeNextTransition) {
			return {
				desiredState: options?.lastAppliedDesiredState ?? 'on',
				source: 'pending_next_transition',
				overrideActive: false,
				overrideUntil: null,
				safetyCutoffApplied: false,
				nextTransition
			};
		}
	}

	return {
		desiredState: inWindow ? 'on' : 'off',
		source: 'schedule',
		overrideActive: false,
		overrideUntil: null,
		safetyCutoffApplied: false,
		nextTransition
	};
}

export function isCommandExpired(
	command: DisplayPowerCommand,
	payload: PowerSchedulePayload,
	nowMs: number
): boolean {
	if (nowMs > command.expiresAt) return true;
	if (command.action === 'refresh') return false;

	const nextTransition = findNextScheduledTransition(payload, command.issuedAt);
	if (nextTransition && nextTransition.at <= nowMs) return true;

	const override = computeManualOverrideUntil(payload, {
		commandId: command.commandId,
		action: command.action,
		issuedAt: command.issuedAt,
		expiresAt: command.expiresAt
	});
	if (override.until !== null && override.until <= nowMs) return true;
	return false;
}

export function buildDisplayPowerPayload(params: {
	displayId: string;
	globalEnabled: boolean;
	globalDays?: WeeklyPowerSchedule | null;
	globalUpdatedAt: number;
	config: {
		scheduleMode: PowerScheduleMode;
		customDays?: WeeklyPowerSchedule | null;
		scheduleUpdatedAt: number;
		lastCommand?: DisplayPowerCommand | null;
		lastPowerCommand?: DisplayPowerOverrideCommand | null;
	} | null;
	overrides: readonly PowerOverrideRule[];
}): DisplayPowerConfigPayload {
	const { displayId, globalEnabled, globalDays, globalUpdatedAt, config, overrides } = params;
	const scheduleMode = config?.scheduleMode ?? 'inherit';
	const configScheduleUpdatedAt = config?.scheduleUpdatedAt ?? 0;
	const scheduleUpdatedAt =
		scheduleMode === 'inherit'
			? Math.max(configScheduleUpdatedAt, globalUpdatedAt)
			: configScheduleUpdatedAt;

	return {
		displayId,
		scheduleMode,
		globalEnabled,
		globalDays: globalDays
			? cloneWeeklyPowerSchedule(globalDays)
			: cloneWeeklyPowerSchedule(DEFAULT_WEEKLY_POWER_SCHEDULE),
		customDays: config?.customDays ? cloneWeeklyPowerSchedule(config.customDays) : null,
		scheduleUpdatedAt,
		overrides: [...overrides],
		lastCommand: config?.lastCommand ?? null,
		lastPowerCommand: config?.lastPowerCommand ?? null
	};
}

export function classifyDisplayPowerHealth(params: {
	status: 'active' | 'revoked';
	lastSeenAt: number | null;
	powerState: {
		reportedPower: ReportedPowerState;
		cecAvailable: boolean;
		cecError?: string;
		daemonVersion?: number;
		lastCommandId?: string;
		lastCommandStatus?: CommandExecutionStatus;
		lastCommandError?: string;
		reportedAt: number;
	} | null;
	lastCommand: DisplayPowerCommand | null;
	payload: DisplayPowerConfigPayload;
	nowMs: number;
}): DisplayPowerHealth {
	const { status, lastSeenAt, powerState, lastCommand, payload, nowMs } = params;
	const offline =
		status !== 'active' || lastSeenAt === null || nowMs - lastSeenAt > DISPLAY_OFFLINE_THRESHOLD_MS;
	const daemonUpdateNeeded = (powerState?.daemonVersion ?? 0) < POWER_DAEMON_VERSION;
	const reportedPower: ReportedPowerState = powerState?.reportedPower ?? 'unknown';
	const cecAvailable = powerState?.cecAvailable ?? false;

	let commandStatus: CommandExecutionStatus | null = null;
	if (lastCommand) {
		const matchesReportedCommand =
			powerState?.lastCommandId === lastCommand.commandId &&
			powerState?.lastCommandStatus !== undefined;
		if (matchesReportedCommand && powerState?.lastCommandStatus !== undefined) {
			const reportedStatus = powerState.lastCommandStatus;
			commandStatus =
				reportedStatus === 'pending'
					? isCommandExpired(lastCommand, payload, nowMs)
						? 'timed_out'
						: 'pending'
					: reportedStatus;
		} else {
			commandStatus = isCommandExpired(lastCommand, payload, nowMs) ? 'timed_out' : 'pending';
		}
	}

	const commandError =
		commandStatus === 'failed'
			? (powerState?.lastCommandError ?? powerState?.cecError ?? null)
			: null;

	return {
		offline,
		daemonUpdateNeeded,
		reportedPower,
		cecAvailable,
		commandStatus,
		commandError
	};
}
