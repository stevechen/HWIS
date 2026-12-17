import {
	internalMutation,
	mutation,
	query,
	type MutationCtx,
	type QueryCtx
} from './_generated/server';
import { v } from 'convex/values';
import type { Doc, Id } from './_generated/dataModel';
import { requireAdminRole } from './auth';
import { verifyActiveDisplayToken } from './displays';
import { generateRandomHex } from './shared/display_pairing';
import {
	DEFAULT_WEEKLY_POWER_SCHEDULE,
	MAX_POWER_OVERRIDES,
	POWER_COMMAND_TTL_MS,
	addTaipeiCalendarDays,
	buildDisplayPowerPayload,
	cloneWeeklyPowerSchedule,
	findPowerOverrideOverlap,
	toTaipeiDateParts,
	validatePowerOverrideInput,
	validateWeeklyPowerSchedule,
	type DisplayPowerCommand,
	type DisplayPowerConfigPayload,
	type DisplayPowerOverrideCommand,
	type PowerCommandAction,
	type PowerOverrideRule,
	type WeeklyPowerSchedule
} from './shared/display_power';

const dayPowerWindowValidator = v.object({
	enabled: v.boolean(),
	onTime: v.string(),
	offTime: v.string()
});

const weeklyPowerScheduleValidator = v.object({
	mon: dayPowerWindowValidator,
	tue: dayPowerWindowValidator,
	wed: dayPowerWindowValidator,
	thu: dayPowerWindowValidator,
	fri: dayPowerWindowValidator,
	sat: dayPowerWindowValidator,
	sun: dayPowerWindowValidator
});

const powerCommandActionValidator = v.union(
	v.literal('on'),
	v.literal('off'),
	v.literal('refresh')
);

const overrideKindValidator = v.union(v.literal('off'), v.literal('custom'));
const overrideTargetScopeValidator = v.union(v.literal('all'), v.literal('displays'));

function defaultGlobalDays(): WeeklyPowerSchedule {
	return cloneWeeklyPowerSchedule(DEFAULT_WEEKLY_POWER_SCHEDULE);
}

/**
 * Builds the compact power payload delivered to a paired display.
 * Free-Quota Impact: 1 indexed lookup on `display_power_schedules.by_key` +
 * 1 indexed lookup on `display_power_configs.by_displayId` + bounded
 * `.take(MAX_POWER_OVERRIDES)` on `display_power_overrides.by_endDate`.
 * Never reads `display_power_states` or `display_heartbeats` (ADR-0021).
 */
export async function buildPowerPayloadForDisplay(
	ctx: QueryCtx,
	display: Doc<'displays'>,
	nowMs: number = Date.now()
): Promise<DisplayPowerConfigPayload> {
	const dateStr = toTaipeiDateParts(nowMs).dateStr;
	const minEndDate = addTaipeiCalendarDays(dateStr, -1);

	const [globalRow, config, overrideRows] = await Promise.all([
		ctx.db
			.query('display_power_schedules')
			.withIndex('by_key', (q) => q.eq('key', 'default'))
			.first(),
		ctx.db
			.query('display_power_configs')
			.withIndex('by_displayId', (q) => q.eq('displayId', display._id))
			.first(),
		ctx.db
			.query('display_power_overrides')
			.withIndex('by_endDate', (q) => q.gte('endDate', minEndDate))
			.take(MAX_POWER_OVERRIDES)
	]);

	const overrides: PowerOverrideRule[] = overrideRows
		.filter(
			(row) =>
				row.endDate >= minEndDate &&
				(row.targetScope === 'all' || row.displayIds.includes(display._id))
		)
		.map((row) => ({
			id: row._id,
			startDate: row.startDate,
			endDate: row.endDate,
			kind: row.kind,
			...(row.onTime !== undefined ? { onTime: row.onTime } : {}),
			...(row.offTime !== undefined ? { offTime: row.offTime } : {}),
			...(row.label !== undefined ? { label: row.label } : {}),
			targetScope: row.targetScope,
			displayIds: row.displayIds
		}));

	return buildDisplayPowerPayload({
		displayId: display._id,
		globalEnabled: globalRow?.enabled ?? false,
		globalDays: globalRow?.days ?? null,
		globalUpdatedAt: globalRow?.updatedAt ?? 0,
		config: config ?? null,
		overrides
	});
}

/**
 * Token-authenticated compact power payload for a paired display's live player.
 * Free-Quota Impact: 1 indexed lookup on `displays.by_tokenHash` +
 * `buildPowerPayloadForDisplay` (3 bounded indexed reads).
 */
export const getForDisplay = query({
	args: {
		displayToken: v.string()
	},
	handler: async (ctx, args): Promise<DisplayPowerConfigPayload | null> => {
		const display = await verifyActiveDisplayToken(ctx, args.displayToken);
		if (!display) return null;
		return await buildPowerPayloadForDisplay(ctx, display);
	}
});

/** Admin snapshot of global schedule, overrides, per-display configs, and reported status. */
export const getAdminPowerState = query({
	args: {},
	handler: async (ctx) => {
		await requireAdminRole(ctx);
		const [globalRow, overrides, configs, states] = await Promise.all([
			ctx.db
				.query('display_power_schedules')
				.withIndex('by_key', (q) => q.eq('key', 'default'))
				.first(),
			ctx.db.query('display_power_overrides').take(MAX_POWER_OVERRIDES),
			ctx.db.query('display_power_configs').take(200),
			ctx.db.query('display_power_states').take(200)
		]);
		return {
			globalSchedule: {
				enabled: globalRow?.enabled ?? false,
				days: globalRow?.days ? cloneWeeklyPowerSchedule(globalRow.days) : defaultGlobalDays(),
				updatedAt: globalRow?.updatedAt ?? 0
			},
			overrides,
			configs,
			states
		};
	}
});

async function writePowerCommandForExisting(
	ctx: MutationCtx,
	display: Doc<'displays'>,
	existing: Doc<'display_power_configs'> | null,
	action: PowerCommandAction,
	adminId: Id<'users'>,
	now: number
): Promise<DisplayPowerCommand> {
	const command: DisplayPowerCommand = {
		commandId: generateRandomHex(12),
		action,
		issuedAt: now,
		expiresAt: now + POWER_COMMAND_TTL_MS
	};

	const powerPatch: { lastPowerCommand?: DisplayPowerOverrideCommand } =
		action === 'refresh'
			? {}
			: {
					lastPowerCommand: {
						commandId: command.commandId,
						action,
						issuedAt: command.issuedAt,
						expiresAt: command.expiresAt
					}
				};

	if (existing) {
		await ctx.db.patch(existing._id, {
			lastCommand: command,
			...powerPatch,
			updatedAt: now,
			updatedBy: adminId
		});
	} else {
		await ctx.db.insert('display_power_configs', {
			displayId: display._id,
			scheduleMode: 'inherit',
			scheduleUpdatedAt: 0,
			lastCommand: command,
			...powerPatch,
			updatedAt: now,
			updatedBy: adminId
		});
	}

	return command;
}

/**
 * Issues one remote power command (`on`, `off`, or `refresh`) to an active display.
 * `refresh` updates `lastCommand` only and never overwrites `lastPowerCommand`.
 * Cost: 1 point-get (`displays`) + 1 indexed lookup (`display_power_configs.by_displayId`) +
 * 2 writes (`display_power_configs` upsert, `audit_logs` insert).
 */
export const sendCommand = mutation({
	args: {
		displayId: v.id('displays'),
		action: powerCommandActionValidator
	},
	handler: async (ctx, args): Promise<DisplayPowerCommand> => {
		const admin = await requireAdminRole(ctx);
		const display = await ctx.db.get(args.displayId);
		if (!display) {
			throw new Error('Display not found');
		}
		if (display.status !== 'active') {
			throw new Error('Cannot send power commands to a revoked display');
		}

		const now = Date.now();
		const existing = await ctx.db
			.query('display_power_configs')
			.withIndex('by_displayId', (q) => q.eq('displayId', display._id))
			.first();
		const command = await writePowerCommandForExisting(
			ctx,
			display,
			existing,
			args.action,
			admin._id,
			now
		);

		await ctx.db.insert('audit_logs', {
			action: 'display_power_command',
			performerId: admin._id,
			targetTable: 'displays',
			targetId: display._id,
			newValue: {
				displayName: display.name,
				commandId: command.commandId,
				action: command.action,
				expiresAt: command.expiresAt
			},
			timestamp: now
		});

		return command;
	}
});

/**
 * Broadcasts `on` or `off` to every active display, including Manual Only screens.
 * Each display receives its own command ID and 15-minute expiry.
 * Cost: 1 indexed take of N active `displays` + batch read of N `display_power_configs` +
 * N parallel config writes + 1 `audit_logs` insert.
 */
export const sendBulkCommand = mutation({
	args: {
		action: v.union(v.literal('on'), v.literal('off'))
	},
	handler: async (ctx, args): Promise<{ count: number; displayIds: Id<'displays'>[] }> => {
		const admin = await requireAdminRole(ctx);
		const now = Date.now();
		const activeDisplays = await ctx.db
			.query('displays')
			.withIndex('by_status', (q) => q.eq('status', 'active'))
			.take(100);

		const existingConfigs = await Promise.all(
			activeDisplays.map((display) =>
				ctx.db
					.query('display_power_configs')
					.withIndex('by_displayId', (q) => q.eq('displayId', display._id))
					.first()
			)
		);
		await Promise.all(
			activeDisplays.map((display, index) =>
				writePowerCommandForExisting(
					ctx,
					display,
					existingConfigs[index] ?? null,
					args.action,
					admin._id,
					now
				)
			)
		);
		const displayIds = activeDisplays.map((display) => display._id);

		await ctx.db.insert('audit_logs', {
			action: 'bulk_display_power_command',
			performerId: admin._id,
			targetTable: 'displays',
			targetId: 'all',
			newValue: {
				action: args.action,
				count: displayIds.length,
				displayIds
			},
			timestamp: now
		});

		return { count: displayIds.length, displayIds };
	}
});

/**
 * Upserts the singleton Global Default weekly power schedule.
 * Cost: 1 indexed lookup (`display_power_schedules.by_key`) + 2 writes
 * (`display_power_schedules` upsert, `audit_logs` insert).
 */
export const saveGlobalSchedule = mutation({
	args: {
		enabled: v.boolean(),
		days: weeklyPowerScheduleValidator
	},
	handler: async (
		ctx,
		args
	): Promise<{ enabled: boolean; days: WeeklyPowerSchedule; updatedAt: number }> => {
		const admin = await requireAdminRole(ctx);
		const days = validateWeeklyPowerSchedule(args.days);
		const now = Date.now();
		const existing = await ctx.db
			.query('display_power_schedules')
			.withIndex('by_key', (q) => q.eq('key', 'default'))
			.first();

		let scheduleId: Id<'display_power_schedules'>;
		if (existing) {
			await ctx.db.patch(existing._id, {
				enabled: args.enabled,
				days,
				updatedAt: now,
				updatedBy: admin._id
			});
			scheduleId = existing._id;
		} else {
			scheduleId = await ctx.db.insert('display_power_schedules', {
				key: 'default',
				enabled: args.enabled,
				days,
				updatedAt: now,
				updatedBy: admin._id
			});
		}

		await ctx.db.insert('audit_logs', {
			action: 'update_global_power_schedule',
			performerId: admin._id,
			targetTable: 'display_power_schedules',
			targetId: scheduleId,
			oldValue: existing
				? { enabled: existing.enabled, days: existing.days }
				: { enabled: false, days: DEFAULT_WEEKLY_POWER_SCHEDULE },
			newValue: { enabled: args.enabled, days },
			timestamp: now
		});

		return { enabled: args.enabled, days, updatedAt: now };
	}
});

/**
 * Sets a paired active display's schedule mode and optional Custom Schedule days.
 * Cost: 1 point-get (`displays`) + 1 indexed lookup (`display_power_configs.by_displayId`) +
 * 2 writes (`display_power_configs` upsert, `audit_logs` insert).
 */
export const setDisplaySchedule = mutation({
	args: {
		displayId: v.id('displays'),
		mode: v.union(v.literal('inherit'), v.literal('custom'), v.literal('manual')),
		customDays: v.optional(weeklyPowerScheduleValidator)
	},
	handler: async (ctx, args) => {
		const admin = await requireAdminRole(ctx);
		const display = await ctx.db.get(args.displayId);
		if (!display) {
			throw new Error('Display not found');
		}
		if (display.status !== 'active') {
			throw new Error('Cannot update the power schedule of a revoked display');
		}

		let validatedCustomDays: WeeklyPowerSchedule | undefined;
		if (args.mode === 'custom') {
			if (!args.customDays) {
				throw new Error('Custom Schedule requires customDays for every day of the week');
			}
			validatedCustomDays = validateWeeklyPowerSchedule(args.customDays);
		}

		const now = Date.now();
		const existing = await ctx.db
			.query('display_power_configs')
			.withIndex('by_displayId', (q) => q.eq('displayId', display._id))
			.first();

		let configId: Id<'display_power_configs'>;
		if (existing) {
			await ctx.db.patch(existing._id, {
				scheduleMode: args.mode,
				customDays: validatedCustomDays,
				scheduleUpdatedAt: now,
				updatedAt: now,
				updatedBy: admin._id
			});
			configId = existing._id;
		} else {
			configId = await ctx.db.insert('display_power_configs', {
				displayId: display._id,
				scheduleMode: args.mode,
				...(validatedCustomDays ? { customDays: validatedCustomDays } : {}),
				scheduleUpdatedAt: now,
				updatedAt: now,
				updatedBy: admin._id
			});
		}

		await ctx.db.insert('audit_logs', {
			action: 'update_display_power_schedule',
			performerId: admin._id,
			targetTable: 'display_power_configs',
			targetId: configId,
			oldValue: existing
				? {
						displayId: display._id,
						displayName: display.name,
						mode: existing.scheduleMode,
						customDays: existing.customDays ?? null
					}
				: { displayId: display._id, displayName: display.name, mode: 'inherit' },
			newValue: {
				displayId: display._id,
				displayName: display.name,
				mode: args.mode,
				customDays: validatedCustomDays ?? null
			},
			timestamp: now
		});

		const saved = await ctx.db.get(configId);
		if (!saved) {
			throw new Error('Display power config not found');
		}
		return saved;
	}
});

async function validateOverrideTargets(
	ctx: MutationCtx,
	targetScope: 'all' | 'displays',
	displayIds: readonly Id<'displays'>[]
): Promise<void> {
	if (targetScope !== 'displays') return;
	const docs = await Promise.all(displayIds.map((id) => ctx.db.get(id)));
	const activeDocs = docs.map((doc) => {
		if (!doc) {
			throw new Error('Display not found');
		}
		if (doc.status !== 'active') {
			throw new Error('Overrides can only target active paired displays');
		}
		return doc;
	});
	const configs = await Promise.all(
		activeDocs.map((doc) =>
			ctx.db
				.query('display_power_configs')
				.withIndex('by_displayId', (q) => q.eq('displayId', doc._id))
				.first()
		)
	);
	for (let i = 0; i < activeDocs.length; i++) {
		if (configs[i]?.scheduleMode === 'manual') {
			throw new Error(
				`Cannot target "${activeDocs[i].name}" because it is set to Manual Only. Choose Inherit Global Default or Custom Schedule first.`
			);
		}
	}
}

async function assertNoOverrideOverlap(
	ctx: MutationCtx,
	candidate: {
		id?: Id<'display_power_overrides'>;
		startDate: string;
		endDate: string;
		targetScope: 'all' | 'displays';
		displayIds: readonly Id<'displays'>[];
	}
): Promise<void> {
	const rows = await ctx.db
		.query('display_power_overrides')
		.withIndex('by_endDate', (q) => q.gte('endDate', candidate.startDate))
		.take(MAX_POWER_OVERRIDES + 1);
	const hit = findPowerOverrideOverlap(
		candidate,
		rows.map((row) => ({
			id: row._id,
			startDate: row.startDate,
			endDate: row.endDate,
			targetScope: row.targetScope,
			displayIds: row.displayIds
		}))
	);
	if (hit) {
		const targetDescription =
			hit.conflict.targetScope === 'all'
				? 'All Scheduled Displays'
				: `Specific Displays (${hit.overlappingDisplayIds.join(', ')})`;
		throw new Error(
			`This override overlaps with an existing override (${hit.conflict.startDate} to ${hit.conflict.endDate}) targeting ${targetDescription}.`
		);
	}
}

const overrideFieldsValidator = {
	startDate: v.string(),
	endDate: v.string(),
	kind: overrideKindValidator,
	onTime: v.optional(v.string()),
	offTime: v.optional(v.string()),
	label: v.optional(v.string()),
	targetScope: overrideTargetScopeValidator,
	displayIds: v.array(v.id('displays'))
};

/**
 * Creates a single or multi-day Asia/Taipei power override.
 * Cost: batch gets + batch config checks for N target displays + bounded `.take(MAX_POWER_OVERRIDES + 1)`
 * overlap/count checks + 2 writes (`display_power_overrides` insert, `audit_logs` insert).
 */
export const createOverride = mutation({
	args: overrideFieldsValidator,
	handler: async (ctx, args) => {
		const admin = await requireAdminRole(ctx);
		const validated = validatePowerOverrideInput(args);
		await validateOverrideTargets(ctx, validated.targetScope, validated.displayIds);

		const existingCount = await ctx.db
			.query('display_power_overrides')
			.take(MAX_POWER_OVERRIDES + 1);
		if (existingCount.length >= MAX_POWER_OVERRIDES) {
			throw new Error(`Cannot create more than ${MAX_POWER_OVERRIDES} power overrides`);
		}

		await assertNoOverrideOverlap(ctx, validated);

		const now = Date.now();
		const overrideId = await ctx.db.insert('display_power_overrides', {
			startDate: validated.startDate,
			endDate: validated.endDate,
			kind: validated.kind,
			...(validated.onTime !== undefined ? { onTime: validated.onTime } : {}),
			...(validated.offTime !== undefined ? { offTime: validated.offTime } : {}),
			...(validated.label !== undefined ? { label: validated.label } : {}),
			targetScope: validated.targetScope,
			displayIds: validated.displayIds,
			createdAt: now,
			createdBy: admin._id,
			updatedAt: now,
			updatedBy: admin._id
		});

		await ctx.db.insert('audit_logs', {
			action: 'create_power_override',
			performerId: admin._id,
			targetTable: 'display_power_overrides',
			targetId: overrideId,
			newValue: {
				startDate: validated.startDate,
				endDate: validated.endDate,
				kind: validated.kind,
				onTime: validated.onTime ?? null,
				offTime: validated.offTime ?? null,
				label: validated.label ?? null,
				targetScope: validated.targetScope,
				displayIds: validated.displayIds
			},
			timestamp: now
		});

		const created = await ctx.db.get(overrideId);
		if (!created) {
			throw new Error('Power override not found');
		}
		return { ...created, overrideId: created._id };
	}
});

/**
 * Updates an existing Asia/Taipei power override, excluding itself from overlap checks.
 * Cost: 1 point-get (`display_power_overrides`) + batch target checks + bounded overlap read +
 * 2 writes (`display_power_overrides` patch, `audit_logs` insert).
 */
export const updateOverride = mutation({
	args: {
		overrideId: v.id('display_power_overrides'),
		...overrideFieldsValidator
	},
	handler: async (ctx, args) => {
		const admin = await requireAdminRole(ctx);
		const existing = await ctx.db.get(args.overrideId);
		if (!existing) {
			throw new Error('Power override not found');
		}

		const validated = validatePowerOverrideInput(args);
		await validateOverrideTargets(ctx, validated.targetScope, validated.displayIds);
		await assertNoOverrideOverlap(ctx, { id: existing._id, ...validated });

		const now = Date.now();
		await ctx.db.patch(existing._id, {
			startDate: validated.startDate,
			endDate: validated.endDate,
			kind: validated.kind,
			onTime: validated.onTime,
			offTime: validated.offTime,
			label: validated.label,
			targetScope: validated.targetScope,
			displayIds: validated.displayIds,
			updatedAt: now,
			updatedBy: admin._id
		});

		await ctx.db.insert('audit_logs', {
			action: 'update_power_override',
			performerId: admin._id,
			targetTable: 'display_power_overrides',
			targetId: existing._id,
			oldValue: {
				startDate: existing.startDate,
				endDate: existing.endDate,
				kind: existing.kind,
				onTime: existing.onTime ?? null,
				offTime: existing.offTime ?? null,
				label: existing.label ?? null,
				targetScope: existing.targetScope,
				displayIds: existing.displayIds
			},
			newValue: {
				startDate: validated.startDate,
				endDate: validated.endDate,
				kind: validated.kind,
				onTime: validated.onTime ?? null,
				offTime: validated.offTime ?? null,
				label: validated.label ?? null,
				targetScope: validated.targetScope,
				displayIds: validated.displayIds
			},
			timestamp: now
		});

		const updated = await ctx.db.get(existing._id);
		if (!updated) {
			throw new Error('Power override not found');
		}
		return { ...updated, overrideId: updated._id };
	}
});

/**
 * Deletes an existing power override.
 * Cost: 1 point-get (`display_power_overrides`) + 2 writes (`display_power_overrides` delete, `audit_logs` insert).
 */
export const deleteOverride = mutation({
	args: {
		overrideId: v.id('display_power_overrides')
	},
	handler: async (ctx, args) => {
		const admin = await requireAdminRole(ctx);
		const existing = await ctx.db.get(args.overrideId);
		if (!existing) {
			throw new Error('Power override not found');
		}
		const now = Date.now();
		await ctx.db.delete(existing._id);
		await ctx.db.insert('audit_logs', {
			action: 'delete_power_override',
			performerId: admin._id,
			targetTable: 'display_power_overrides',
			targetId: existing._id,
			oldValue: {
				startDate: existing.startDate,
				endDate: existing.endDate,
				kind: existing.kind,
				label: existing.label ?? null,
				targetScope: existing.targetScope,
				displayIds: existing.displayIds
			},
			timestamp: now
		});
		return { deleted: true, overrideId: existing._id };
	}
});

/**
 * Upserts the volatile status row and refreshes the heartbeat so headless Pis stay online.
 * Cost: 1 indexed lookup (`displays.by_tokenHash`) + 2 indexed lookups (`display_power_states`,
 * `display_heartbeats`) + 2 writes (state upsert, heartbeat upsert).
 */
export const reportPowerStatusInternal = internalMutation({
	args: {
		displayToken: v.string(),
		reportedPower: v.union(v.literal('on'), v.literal('standby'), v.literal('unknown')),
		cecAvailable: v.boolean(),
		cecAdapter: v.optional(v.string()),
		cecError: v.optional(v.string()),
		daemonVersion: v.optional(v.number()),
		lastCommandId: v.optional(v.string()),
		lastCommandStatus: v.optional(
			v.union(
				v.literal('pending'),
				v.literal('succeeded'),
				v.literal('failed'),
				v.literal('timed_out')
			)
		),
		lastCommandError: v.optional(v.string())
	},
	handler: async (ctx, args): Promise<{ ok: boolean }> => {
		const display = await verifyActiveDisplayToken(ctx, args.displayToken);
		if (!display) {
			return { ok: false };
		}
		const now = Date.now();
		const existingState = await ctx.db
			.query('display_power_states')
			.withIndex('by_displayId', (q) => q.eq('displayId', display._id))
			.first();

		if (existingState) {
			await ctx.db.patch(existingState._id, {
				reportedPower: args.reportedPower,
				cecAvailable: args.cecAvailable,
				cecAdapter: args.cecAdapter,
				cecError: args.cecError,
				daemonVersion: args.daemonVersion,
				...(args.lastCommandId !== undefined
					? {
							lastCommandId: args.lastCommandId,
							lastCommandStatus: args.lastCommandStatus,
							lastCommandError: args.lastCommandError,
							lastCommandAt: now
						}
					: {}),
				reportedAt: now
			});
		} else {
			await ctx.db.insert('display_power_states', {
				displayId: display._id,
				reportedPower: args.reportedPower,
				cecAvailable: args.cecAvailable,
				...(args.cecAdapter !== undefined ? { cecAdapter: args.cecAdapter } : {}),
				...(args.cecError !== undefined ? { cecError: args.cecError } : {}),
				...(args.daemonVersion !== undefined ? { daemonVersion: args.daemonVersion } : {}),
				...(args.lastCommandId !== undefined ? { lastCommandId: args.lastCommandId } : {}),
				...(args.lastCommandStatus !== undefined
					? { lastCommandStatus: args.lastCommandStatus }
					: {}),
				...(args.lastCommandError !== undefined ? { lastCommandError: args.lastCommandError } : {}),
				...(args.lastCommandId !== undefined ? { lastCommandAt: now } : {}),
				reportedAt: now
			});
		}

		const existingHeartbeat = await ctx.db
			.query('display_heartbeats')
			.withIndex('by_displayId', (q) => q.eq('displayId', display._id))
			.first();
		if (existingHeartbeat) {
			await ctx.db.patch(existingHeartbeat._id, { lastSeenAt: now });
		} else {
			await ctx.db.insert('display_heartbeats', {
				displayId: display._id,
				lastSeenAt: now
			});
		}

		return { ok: true };
	}
});
