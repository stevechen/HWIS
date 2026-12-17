import { describe, expect, it } from 'vite-plus/test';
import {
	DAY_KEYS,
	DEFAULT_WEEKLY_POWER_SCHEDULE,
	DISPLAY_OFFLINE_THRESHOLD_MS,
	MAX_POWER_OVERRIDE_LABEL_LENGTH,
	POWER_COMMAND_TTL_MS,
	POWER_DAEMON_VERSION,
	addTaipeiCalendarDays,
	classifyDisplayPowerHealth,
	cloneWeeklyPowerSchedule,
	computeManualOverrideUntil,
	evaluateEffectivePowerState,
	findNextScheduledTransition,
	findPowerOverrideOverlap,
	findPreviousScheduledTransition,
	isCommandExpired,
	isValidCalendarDate,
	isValidPowerTime,
	parsePowerTimeMinutes,
	resolveDayWindowForDate,
	taipeiDateTimeToEpochMs,
	toTaipeiDateParts,
	validatePowerOverrideInput,
	validateWeeklyPowerSchedule,
	type DayKey,
	type DayPowerWindow,
	type DisplayPowerCommand,
	type DisplayPowerConfigPayload,
	type DisplayPowerOverrideCommand,
	type PowerOverrideRule,
	type WeeklyPowerSchedule
} from '$convex/shared/display_power';

function makeWeek(
	overrides: Partial<Record<DayKey, Partial<DayPowerWindow>>> = {}
): WeeklyPowerSchedule {
	const week = {} as WeeklyPowerSchedule;
	for (const day of DAY_KEYS) {
		week[day] = {
			enabled: false,
			onTime: '07:30',
			offTime: '17:30',
			...overrides[day]
		};
	}
	return week;
}

function makePayload(
	overrides: Partial<DisplayPowerConfigPayload> = {}
): DisplayPowerConfigPayload {
	return {
		displayId: 'display-1',
		scheduleMode: 'inherit',
		globalEnabled: true,
		globalDays: cloneWeeklyPowerSchedule(DEFAULT_WEEKLY_POWER_SCHEDULE),
		customDays: null,
		scheduleUpdatedAt: 0,
		overrides: [],
		lastCommand: null,
		lastPowerCommand: null,
		...overrides
	};
}

function makeOverride(overrides: Partial<PowerOverrideRule> = {}): PowerOverrideRule {
	return {
		id: 'override-1',
		startDate: '2026-12-05',
		endDate: '2026-12-05',
		kind: 'off',
		targetScope: 'all',
		displayIds: [],
		...overrides
	};
}

function makePowerCommand(
	action: 'on' | 'off',
	issuedAt: number,
	overrides: Partial<DisplayPowerOverrideCommand> = {}
): DisplayPowerOverrideCommand {
	return {
		commandId: `cmd-${action}-${issuedAt}`,
		action,
		issuedAt,
		expiresAt: issuedAt + POWER_COMMAND_TTL_MS,
		...overrides
	};
}

function makeAnyCommand(
	action: 'on' | 'off' | 'refresh',
	issuedAt: number,
	overrides: Partial<DisplayPowerCommand> = {}
): DisplayPowerCommand {
	return {
		commandId: `cmd-${action}-${issuedAt}`,
		action,
		issuedAt,
		expiresAt: issuedAt + POWER_COMMAND_TTL_MS,
		...overrides
	};
}

describe('display power pure Taipei calendar & validation helpers', () => {
	it('exposes the 7 day keys and a Mon-Fri default schedule that starts disabled on rollout', () => {
		expect(DAY_KEYS).toEqual(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']);
		expect(DEFAULT_WEEKLY_POWER_SCHEDULE.mon).toEqual({
			enabled: true,
			onTime: '07:30',
			offTime: '17:30'
		});
		expect(DEFAULT_WEEKLY_POWER_SCHEDULE.fri).toEqual({
			enabled: true,
			onTime: '07:30',
			offTime: '17:30'
		});
		expect(DEFAULT_WEEKLY_POWER_SCHEDULE.sat).toEqual({
			enabled: false,
			onTime: '07:30',
			offTime: '17:30'
		});
		expect(DEFAULT_WEEKLY_POWER_SCHEDULE.sun.enabled).toBe(false);
	});

	it('validates and parses HH:MM power times strictly', () => {
		expect(isValidPowerTime('00:00')).toBe(true);
		expect(isValidPowerTime('23:59')).toBe(true);
		expect(isValidPowerTime('07:30')).toBe(true);
		expect(isValidPowerTime('24:00')).toBe(false);
		expect(isValidPowerTime('12:60')).toBe(false);
		expect(isValidPowerTime('7:30')).toBe(false);
		expect(isValidPowerTime('07:30:00')).toBe(false);
		expect(isValidPowerTime('')).toBe(false);
		expect(parsePowerTimeMinutes('07:30')).toBe(450);
		expect(parsePowerTimeMinutes('17:45')).toBe(1065);
		expect(() => parsePowerTimeMinutes('25:00')).toThrow(/valid|HH:MM/i);
	});

	it('validates real calendar dates including leap years and rejects impossible dates', () => {
		expect(isValidCalendarDate('2026-12-02')).toBe(true);
		expect(isValidCalendarDate('2028-02-29')).toBe(true);
		expect(isValidCalendarDate('2026-02-29')).toBe(false);
		expect(isValidCalendarDate('2026-13-01')).toBe(false);
		expect(isValidCalendarDate('2026-04-31')).toBe(false);
		expect(isValidCalendarDate('2026-4-3')).toBe(false);
	});

	it('computes Asia/Taipei date parts independent of host timezone', () => {
		const wedNightUtc = Date.UTC(2026, 11, 2, 16, 30, 15); // 2026-12-03 00:30:15 Taipei
		const parts = toTaipeiDateParts(wedNightUtc);
		expect(parts.dateStr).toBe('2026-12-03');
		expect(parts.dayKey).toBe('thu');
		expect(parts.minutesOfDay).toBe(30);

		const justBeforeMidnightTaipei = Date.UTC(2026, 11, 2, 15, 59, 0); // 2026-12-02 23:59 Taipei
		expect(toTaipeiDateParts(justBeforeMidnightTaipei)).toEqual({
			dateStr: '2026-12-02',
			dayKey: 'wed',
			minutesOfDay: 23 * 60 + 59
		});

		// Sunday mapping from getUTCDay() === 0
		const sundayNoonTaipei = taipeiDateTimeToEpochMs('2026-12-06', '12:00');
		expect(toTaipeiDateParts(sundayNoonTaipei).dayKey).toBe('sun');
	});

	it('round-trips Taipei wall-clock times through epoch milliseconds', () => {
		const ms = taipeiDateTimeToEpochMs('2026-12-02', '07:30');
		expect(new Date(ms).toISOString()).toBe('2026-12-01T23:30:00.000Z');
		expect(ms).toBe(Date.UTC(2026, 11, 2, 7, 30) - 8 * 60 * 60 * 1000);
		expect(() => taipeiDateTimeToEpochMs('2026-02-30', '07:30')).toThrow();
		expect(() => taipeiDateTimeToEpochMs('2026-12-02', '24:00')).toThrow();
	});

	it('adds and subtracts Taipei calendar days across month/year boundaries', () => {
		expect(addTaipeiCalendarDays('2026-12-31', 1)).toBe('2027-01-01');
		expect(addTaipeiCalendarDays('2027-01-01', -1)).toBe('2026-12-31');
		expect(addTaipeiCalendarDays('2028-02-28', 1)).toBe('2028-02-29');
		expect(addTaipeiCalendarDays('2026-02-28', 1)).toBe('2026-03-01');
		expect(addTaipeiCalendarDays('2026-12-02', 0)).toBe('2026-12-02');
	});

	it('validates weekly schedules and rejects onTime >= offTime only for enabled days', () => {
		const normalized = validateWeeklyPowerSchedule(DEFAULT_WEEKLY_POWER_SCHEDULE);
		expect(normalized).toEqual(DEFAULT_WEEKLY_POWER_SCHEDULE);
		expect(normalized).not.toBe(DEFAULT_WEEKLY_POWER_SCHEDULE);

		expect(() =>
			validateWeeklyPowerSchedule({
				...DEFAULT_WEEKLY_POWER_SCHEDULE,
				mon: { enabled: true, onTime: '17:30', offTime: '07:30' }
			})
		).toThrow(/before|onTime|offTime/i);
		expect(() =>
			validateWeeklyPowerSchedule({
				...DEFAULT_WEEKLY_POWER_SCHEDULE,
				tue: { enabled: true, onTime: '08:00', offTime: '08:00' }
			})
		).toThrow(/before|onTime|offTime/i);
		expect(() =>
			validateWeeklyPowerSchedule({
				...DEFAULT_WEEKLY_POWER_SCHEDULE,
				wed: { enabled: false, onTime: '25:00', offTime: '17:30' }
			})
		).toThrow(/HH:MM|valid|onTime/i);

		// Disabled days still accept onTime >= offTime because no window runs
		const disabledReversed = validateWeeklyPowerSchedule({
			...DEFAULT_WEEKLY_POWER_SCHEDULE,
			sat: { enabled: false, onTime: '18:00', offTime: '07:00' }
		});
		expect(disabledReversed.sat).toEqual({ enabled: false, onTime: '18:00', offTime: '07:00' });
	});

	it('deep-clones weekly schedules so mutations never leak', () => {
		const source = cloneWeeklyPowerSchedule(DEFAULT_WEEKLY_POWER_SCHEDULE);
		const copy = cloneWeeklyPowerSchedule(source);
		copy.mon.enabled = false;
		copy.mon.onTime = '09:00';
		expect(source.mon).toEqual({ enabled: true, onTime: '07:30', offTime: '17:30' });
		expect(copy).not.toBe(source);
		expect(copy.mon).not.toBe(source.mon);
	});
});

describe('display power override input validation and overlap detection', () => {
	it('validates custom overrides, trims labels, and ignores times for off overrides', () => {
		const custom = validatePowerOverrideInput({
			startDate: '2026-12-07',
			endDate: '2026-12-09',
			kind: 'custom',
			onTime: '09:00',
			offTime: '15:30',
			label: '  Open house  ',
			targetScope: 'all',
			displayIds: ['display-a']
		});
		expect(custom).toEqual({
			startDate: '2026-12-07',
			endDate: '2026-12-09',
			kind: 'custom',
			onTime: '09:00',
			offTime: '15:30',
			label: 'Open house',
			targetScope: 'all',
			displayIds: []
		});

		const off = validatePowerOverrideInput({
			startDate: '2026-12-07',
			endDate: '2026-12-07',
			kind: 'off',
			onTime: '09:00',
			offTime: '10:00',
			label: '   ',
			targetScope: 'displays',
			displayIds: ['display-b', 'display-a', 'display-b']
		});
		expect(off).toEqual({
			startDate: '2026-12-07',
			endDate: '2026-12-07',
			kind: 'off',
			targetScope: 'displays',
			displayIds: ['display-b', 'display-a']
		});
	});

	it('rejects invalid dates, reversed ranges, invalid custom times, and long labels', () => {
		const base = {
			startDate: '2026-12-07',
			endDate: '2026-12-07',
			kind: 'off' as const,
			targetScope: 'all' as const,
			displayIds: []
		};
		expect(() => validatePowerOverrideInput({ ...base, startDate: '2026-02-30' })).toThrow();
		expect(() =>
			validatePowerOverrideInput({ ...base, startDate: '2026-12-08', endDate: '2026-12-07' })
		).toThrow(/range|before|after|invalid/i);
		expect(() =>
			validatePowerOverrideInput({
				...base,
				kind: 'custom',
				onTime: '16:00',
				offTime: '09:00'
			})
		).toThrow(/before|onTime|offTime/i);
		expect(() =>
			validatePowerOverrideInput({
				...base,
				kind: 'custom',
				onTime: undefined,
				offTime: '09:00'
			})
		).toThrow(/onTime|offTime|required/i);
		expect(() =>
			validatePowerOverrideInput({
				...base,
				label: 'x'.repeat(MAX_POWER_OVERRIDE_LABEL_LENGTH + 1)
			})
		).toThrow(/label|characters/i);
		expect(() =>
			validatePowerOverrideInput({
				...base,
				targetScope: 'displays',
				displayIds: []
			})
		).toThrow(/display/i);
	});

	it('blocks same-scope inclusive overlaps and allows display-specific over All Scheduled Displays', () => {
		const allA = {
			id: 'a',
			startDate: '2026-12-07',
			endDate: '2026-12-09',
			targetScope: 'all' as const,
			displayIds: [] as string[]
		};
		const allB = {
			id: 'b',
			startDate: '2026-12-09',
			endDate: '2026-12-10',
			targetScope: 'all' as const,
			displayIds: [] as string[]
		};
		// Inclusive end/start boundary conflicts
		expect(findPowerOverrideOverlap(allB, [allA])?.conflict).toEqual(allA);

		// Non-overlapping dates are allowed
		expect(
			findPowerOverrideOverlap({ ...allB, startDate: '2026-12-10', endDate: '2026-12-11' }, [allA])
		).toBeNull();

		const displaysA = {
			id: 'd1',
			startDate: '2026-12-07',
			endDate: '2026-12-09',
			targetScope: 'displays' as const,
			displayIds: ['display-1', 'display-2']
		};
		const displaysShared = {
			startDate: '2026-12-08',
			endDate: '2026-12-12',
			targetScope: 'displays' as const,
			displayIds: ['display-2', 'display-3']
		};
		const sharedHit = findPowerOverrideOverlap(displaysShared, [displaysA]);
		expect(sharedHit?.conflict).toEqual(displaysA);
		expect(sharedHit?.overlappingDisplayIds).toEqual(['display-2']);

		// Disjoint displays don't conflict
		expect(
			findPowerOverrideOverlap({ ...displaysShared, displayIds: ['display-3'] }, [displaysA])
		).toBeNull();

		// Display-specific may overlap an all-scope override, and vice versa
		expect(findPowerOverrideOverlap(displaysA, [allA])).toBeNull();
		expect(findPowerOverrideOverlap(allA, [displaysA])).toBeNull();

		// Updating the same override does not conflict with itself
		expect(findPowerOverrideOverlap(displaysA, [displaysA])).toBeNull();
	});
});

describe('resolveDayWindowForDate precedence', () => {
	it('uses the global schedule for Inherit Global Default', () => {
		const payload = makePayload();
		expect(resolveDayWindowForDate(payload, '2026-12-02')).toEqual({
			scheduled: true,
			window: { onTime: '07:30', offTime: '17:30' },
			source: 'inherit'
		});
		expect(resolveDayWindowForDate(payload, '2026-12-05')).toEqual({
			scheduled: false,
			window: null,
			source: 'inherit'
		});
	});

	it('reports disabled when global schedule is off and no display-specific override applies', () => {
		const payload = makePayload({ globalEnabled: false });
		expect(resolveDayWindowForDate(payload, '2026-12-02')).toEqual({
			scheduled: false,
			window: null,
			source: 'disabled'
		});
	});

	it('treats Manual Only as always unscheduled and ignores overrides', () => {
		const payload = makePayload({
			scheduleMode: 'manual',
			overrides: [makeOverride({ targetScope: 'all' })]
		});
		expect(resolveDayWindowForDate(payload, '2026-12-02')).toEqual({
			scheduled: false,
			window: null,
			source: 'manual'
		});
	});

	it('uses custom days in Custom Schedule mode even when global is disabled, falling back to global days if null', () => {
		const customDays = makeWeek({ wed: { enabled: true, onTime: '08:00', offTime: '12:00' } });
		const customPayload = makePayload({
			scheduleMode: 'custom',
			globalEnabled: false,
			customDays
		});
		expect(resolveDayWindowForDate(customPayload, '2026-12-02')).toEqual({
			scheduled: true,
			window: { onTime: '08:00', offTime: '12:00' },
			source: 'custom'
		});
		expect(resolveDayWindowForDate(customPayload, '2026-12-03')).toEqual({
			scheduled: false,
			window: null,
			source: 'custom'
		});

		const fallbackPayload = makePayload({
			scheduleMode: 'custom',
			globalEnabled: false,
			customDays: null
		});
		expect(resolveDayWindowForDate(fallbackPayload, '2026-12-02')).toEqual({
			scheduled: true,
			window: { onTime: '07:30', offTime: '17:30' },
			source: 'custom'
		});
	});

	it('applies display-specific overrides over All Scheduled Displays and allows them when global is disabled', () => {
		const allOverride = makeOverride({
			id: 'all-off',
			startDate: '2026-12-02',
			endDate: '2026-12-02',
			kind: 'off',
			targetScope: 'all',
			displayIds: [],
			label: 'Typhoon'
		});
		const displayOverride = makeOverride({
			id: 'display-custom',
			startDate: '2026-12-02',
			endDate: '2026-12-02',
			kind: 'custom',
			onTime: '10:00',
			offTime: '14:00',
			targetScope: 'displays',
			displayIds: ['display-1'],
			label: 'Exam'
		});
		const payload = makePayload({
			overrides: [allOverride, displayOverride]
		});
		expect(resolveDayWindowForDate(payload, '2026-12-02')).toEqual({
			scheduled: true,
			window: { onTime: '10:00', offTime: '14:00' },
			source: 'override',
			overrideLabel: 'Exam'
		});

		// Other displays still get the all-scope off override
		const otherPayload = { ...payload, displayId: 'display-2' };
		expect(resolveDayWindowForDate(otherPayload, '2026-12-02')).toEqual({
			scheduled: false,
			window: null,
			source: 'override',
			overrideLabel: 'Typhoon'
		});

		// All Scheduled Displays override does NOT apply when globalEnabled is false,
		// but display-specific override still does.
		const disabledPayload = makePayload({
			globalEnabled: false,
			overrides: [allOverride]
		});
		expect(resolveDayWindowForDate(disabledPayload, '2026-12-02')).toEqual({
			scheduled: false,
			window: null,
			source: 'disabled'
		});
		const disabledWithDisplayOverride = makePayload({
			globalEnabled: false,
			overrides: [displayOverride]
		});
		expect(resolveDayWindowForDate(disabledWithDisplayOverride, '2026-12-02')).toEqual({
			scheduled: true,
			window: { onTime: '10:00', offTime: '14:00' },
			source: 'override',
			overrideLabel: 'Exam'
		});
	});

	it('only applies date overrides whose inclusive range contains the date', () => {
		const payload = makePayload({
			overrides: [
				makeOverride({
					startDate: '2026-12-04',
					endDate: '2026-12-04',
					label: 'Only Friday'
				})
			]
		});
		expect(resolveDayWindowForDate(payload, '2026-12-04')).toEqual({
			scheduled: false,
			window: null,
			source: 'override',
			overrideLabel: 'Only Friday'
		});
		expect(resolveDayWindowForDate(payload, '2026-12-03').source).toBe('inherit');
		expect(resolveDayWindowForDate(payload, '2026-12-05').source).toBe('inherit');
	});
});

describe('scheduled transitions and manual override until math', () => {
	it('finds next and previous scheduled transitions across disabled weekends and custom overrides', () => {
		const payload = makePayload();
		const fridayOff = taipeiDateTimeToEpochMs('2026-12-04', '17:30');
		expect(findNextScheduledTransition(payload, fridayOff)).toEqual({
			at: taipeiDateTimeToEpochMs('2026-12-07', '07:30'),
			target: 'on'
		});
		expect(findPreviousScheduledTransition(payload, fridayOff)).toEqual({
			at: fridayOff,
			target: 'off'
		});
		expect(findPreviousScheduledTransition(payload, fridayOff + 1)).toEqual({
			at: fridayOff,
			target: 'off'
		});
		expect(
			findNextScheduledTransition(payload, taipeiDateTimeToEpochMs('2026-12-07', '07:29'))
		).toEqual({
			at: taipeiDateTimeToEpochMs('2026-12-07', '07:30'),
			target: 'on'
		});

		const saturdayOverride = makeOverride({
			id: 'sat-open',
			startDate: '2026-12-05',
			endDate: '2026-12-05',
			kind: 'custom',
			onTime: '10:00',
			offTime: '12:00',
			targetScope: 'all'
		});
		const withOverride = makePayload({ overrides: [saturdayOverride] });
		expect(findNextScheduledTransition(withOverride, fridayOff)).toEqual({
			at: taipeiDateTimeToEpochMs('2026-12-05', '10:00'),
			target: 'on'
		});
		expect(
			findPreviousScheduledTransition(withOverride, taipeiDateTimeToEpochMs('2026-12-06', '12:00'))
		).toEqual({
			at: taipeiDateTimeToEpochMs('2026-12-05', '12:00'),
			target: 'off'
		});
	});

	it('returns null transitions when no schedule exists (manual or globally disabled inherit)', () => {
		const midnight = taipeiDateTimeToEpochMs('2026-12-02', '10:00');
		expect(findNextScheduledTransition(makePayload({ globalEnabled: false }), midnight)).toBeNull();
		expect(
			findPreviousScheduledTransition(makePayload({ globalEnabled: false }), midnight)
		).toBeNull();
		expect(
			findNextScheduledTransition(makePayload({ scheduleMode: 'manual' }), midnight)
		).toBeNull();
	});

	it('holds manual Turn Off until the next scheduled ON transition (not today’s off)', () => {
		const issuedAt = taipeiDateTimeToEpochMs('2026-12-02', '10:00');
		const payload = makePayload();
		expect(computeManualOverrideUntil(payload, makePowerCommand('off', issuedAt))).toEqual({
			until: taipeiDateTimeToEpochMs('2026-12-03', '07:30'),
			safetyCutoffApplied: false
		});

		const fridayEvening = taipeiDateTimeToEpochMs('2026-12-04', '20:00');
		expect(computeManualOverrideUntil(payload, makePowerCommand('off', fridayEvening))).toEqual({
			until: taipeiDateTimeToEpochMs('2026-12-07', '07:30'),
			safetyCutoffApplied: false
		});
	});

	it('holds manual Turn On inside a window until that window’s OFF time', () => {
		const inside = taipeiDateTimeToEpochMs('2026-12-02', '10:00');
		expect(computeManualOverrideUntil(makePayload(), makePowerCommand('on', inside))).toEqual({
			until: taipeiDateTimeToEpochMs('2026-12-02', '17:30'),
			safetyCutoffApplied: false
		});
	});

	it('caps after-hours manual Turn On at 23:59 Asia/Taipei when the next scheduled OFF is later', () => {
		const fridayEvening = taipeiDateTimeToEpochMs('2026-12-04', '18:30');
		expect(
			computeManualOverrideUntil(makePayload(), makePowerCommand('on', fridayEvening))
		).toEqual({
			until: taipeiDateTimeToEpochMs('2026-12-04', '23:59'),
			safetyCutoffApplied: true
		});

		const saturdayMorning = taipeiDateTimeToEpochMs('2026-12-05', '10:00');
		expect(
			computeManualOverrideUntil(makePayload(), makePowerCommand('on', saturdayMorning))
		).toEqual({
			until: taipeiDateTimeToEpochMs('2026-12-05', '23:59'),
			safetyCutoffApplied: true
		});

		// Turned on at 23:59:30 rolls the safety cutoff to the next day's 23:59
		const lateFriday = taipeiDateTimeToEpochMs('2026-12-04', '23:59') + 30_000;
		expect(computeManualOverrideUntil(makePayload(), makePowerCommand('on', lateFriday))).toEqual({
			until: taipeiDateTimeToEpochMs('2026-12-05', '23:59'),
			safetyCutoffApplied: true
		});
	});

	it('uses the earlier of the next scheduled OFF and 23:59 when turning on before a window', () => {
		const earlyMorning = taipeiDateTimeToEpochMs('2026-12-02', '06:00');
		expect(computeManualOverrideUntil(makePayload(), makePowerCommand('on', earlyMorning))).toEqual(
			{
				until: taipeiDateTimeToEpochMs('2026-12-02', '17:30'),
				safetyCutoffApplied: false
			}
		);
	});

	it('does not apply a 23:59 cutoff when the display has no schedule at all', () => {
		const unscheduled = makePayload({ globalEnabled: false });
		const at = taipeiDateTimeToEpochMs('2026-12-02', '18:30');
		expect(computeManualOverrideUntil(unscheduled, makePowerCommand('on', at))).toEqual({
			until: null,
			safetyCutoffApplied: false
		});
		expect(computeManualOverrideUntil(unscheduled, makePowerCommand('off', at))).toEqual({
			until: null,
			safetyCutoffApplied: false
		});

		const manual = makePayload({ scheduleMode: 'manual' });
		expect(computeManualOverrideUntil(manual, makePowerCommand('on', at))).toEqual({
			until: null,
			safetyCutoffApplied: false
		});
	});
});

describe('evaluateEffectivePowerState', () => {
	it('honours an active manual OFF override until the next scheduled ON', () => {
		const issuedAt = taipeiDateTimeToEpochMs('2026-12-02', '10:00');
		const payload = makePayload({
			lastPowerCommand: makePowerCommand('off', issuedAt)
		});
		const result = evaluateEffectivePowerState(payload, issuedAt + 5 * 60_000);
		expect(result).toEqual({
			desiredState: 'off',
			source: 'manual_override',
			overrideActive: true,
			overrideUntil: taipeiDateTimeToEpochMs('2026-12-03', '07:30'),
			safetyCutoffApplied: false,
			nextTransition: {
				at: taipeiDateTimeToEpochMs('2026-12-03', '07:30'),
				target: 'on',
				reason: 'schedule'
			}
		});

		// At the scheduled ON transition, the override is over and schedule turns it ON
		const atNextOn = taipeiDateTimeToEpochMs('2026-12-03', '07:30');
		const after = evaluateEffectivePowerState(payload, atNextOn);
		expect(after.desiredState).toBe('on');
		expect(after.source).toBe('schedule');
	});

	it('blocks manual states with safety cutoff details and falls back to OFF schedule once expired', () => {
		const issuedAt = taipeiDateTimeToEpochMs('2026-12-04', '18:30');
		const command = makePowerCommand('on', issuedAt);
		const payload = makePayload({ lastPowerCommand: command });
		const cutoff = taipeiDateTimeToEpochMs('2026-12-04', '23:59');

		const active = evaluateEffectivePowerState(payload, cutoff - 60_000);
		expect(active).toEqual({
			desiredState: 'on',
			source: 'manual_override',
			overrideActive: true,
			overrideUntil: cutoff,
			safetyCutoffApplied: true,
			nextTransition: { at: cutoff, target: 'off', reason: 'safety_cutoff' }
		});

		const expired = evaluateEffectivePowerState(payload, cutoff);
		expect(expired.desiredState).toBe('off');
		expect(expired.source).toBe('schedule');
		expect(expired.overrideActive).toBe(false);
		expect(expired.nextTransition).toEqual({
			at: taipeiDateTimeToEpochMs('2026-12-07', '07:30'),
			target: 'on',
			reason: 'schedule'
		});
	});

	it('keeps Manual Only and unscheduled displays ON (manual_only) without commands', () => {
		const now = taipeiDateTimeToEpochMs('2026-12-02', '10:00');
		expect(evaluateEffectivePowerState(makePayload({ scheduleMode: 'manual' }), now)).toEqual({
			desiredState: 'on',
			source: 'manual_only',
			overrideActive: false,
			overrideUntil: null,
			safetyCutoffApplied: false,
			nextTransition: null
		});
		expect(evaluateEffectivePowerState(makePayload({ globalEnabled: false }), now)).toEqual({
			desiredState: 'on',
			source: 'manual_only',
			overrideActive: false,
			overrideUntil: null,
			safetyCutoffApplied: false,
			nextTransition: null
		});
	});

	it('turns Manual Only OFF when an OFF command is issued and keeps it off indefinitely', () => {
		const issuedAt = taipeiDateTimeToEpochMs('2026-12-02', '10:00');
		const payload = makePayload({
			scheduleMode: 'manual',
			lastPowerCommand: makePowerCommand('off', issuedAt)
		});
		const result = evaluateEffectivePowerState(payload, issuedAt + 60_000);
		expect(result.desiredState).toBe('off');
		expect(result.source).toBe('manual_override');
		expect(result.overrideActive).toBe(true);
		expect(result.overrideUntil).toBeNull();
		expect(result.nextTransition).toBeNull();
	});

	it('evaluates normal free and in-window scheduled states', () => {
		const payload = makePayload();
		const morning = taipeiDateTimeToEpochMs('2026-12-02', '10:00');
		expect(evaluateEffectivePowerState(payload, morning)).toEqual({
			desiredState: 'on',
			source: 'schedule',
			overrideActive: false,
			overrideUntil: null,
			safetyCutoffApplied: false,
			nextTransition: {
				at: taipeiDateTimeToEpochMs('2026-12-02', '17:30'),
				target: 'off',
				reason: 'schedule'
			}
		});

		const evening = taipeiDateTimeToEpochMs('2026-12-02', '17:30');
		expect(evaluateEffectivePowerState(payload, evening)).toEqual({
			desiredState: 'off',
			source: 'schedule',
			overrideActive: false,
			overrideUntil: null,
			safetyCutoffApplied: false,
			nextTransition: {
				at: taipeiDateTimeToEpochMs('2026-12-03', '07:30'),
				target: 'on',
				reason: 'schedule'
			}
		});
	});

	it('defers mid-day schedule edits in live mode until the next transition, but reconciles immediately on boot', () => {
		const editedAt = taipeiDateTimeToEpochMs('2026-12-02', '09:00');
		const now = taipeiDateTimeToEpochMs('2026-12-02', '10:00');
		const payload = makePayload({ scheduleUpdatedAt: editedAt });

		const live = evaluateEffectivePowerState(payload, now, {
			context: 'live',
			lastAppliedDesiredState: 'off'
		});
		expect(live).toEqual({
			desiredState: 'off',
			source: 'pending_next_transition',
			overrideActive: false,
			overrideUntil: null,
			safetyCutoffApplied: false,
			nextTransition: {
				at: taipeiDateTimeToEpochMs('2026-12-02', '17:30'),
				target: 'off',
				reason: 'schedule'
			}
		});
		expect(evaluateEffectivePowerState(payload, now, { context: 'live' }).desiredState).toBe('on');

		const boot = evaluateEffectivePowerState(payload, now, { context: 'boot' });
		expect(boot.desiredState).toBe('on');
		expect(boot.source).toBe('schedule');

		// Once a scheduled transition has passed since the edit, normal evaluation resumes
		const afterTransition = evaluateEffectivePowerState(
			payload,
			taipeiDateTimeToEpochMs('2026-12-02', '17:30'),
			{
				context: 'live',
				lastAppliedDesiredState: 'on'
			}
		);
		expect(afterTransition.desiredState).toBe('off');
		expect(afterTransition.source).toBe('schedule');
	});

	it('only defers an expired manual override when it expired before the schedule edit', () => {
		const issuedAt = taipeiDateTimeToEpochMs('2026-12-02', '15:00');
		const command = makePowerCommand('on', issuedAt);
		const editedLater = taipeiDateTimeToEpochMs('2026-12-02', '18:00');
		const payload = makePayload({
			scheduleUpdatedAt: editedLater,
			lastPowerCommand: command
		});
		// Override expired at 17:30, before the 18:00 edit -> defer
		const deferred = evaluateEffectivePowerState(
			payload,
			taipeiDateTimeToEpochMs('2026-12-02', '18:30'),
			{
				context: 'live',
				lastAppliedDesiredState: 'on'
			}
		);
		expect(deferred.source).toBe('pending_next_transition');
		expect(deferred.desiredState).toBe('on');

		// Edit happened before the override expired; at expiry, apply the edited schedule
		const editedEarlier = taipeiDateTimeToEpochMs('2026-12-02', '17:00');
		const payload2 = makePayload({
			scheduleUpdatedAt: editedEarlier,
			lastPowerCommand: command,
			globalDays: makeWeek({ wed: { enabled: true, onTime: '07:30', offTime: '17:00' } })
		});
		const result = evaluateEffectivePowerState(
			payload2,
			taipeiDateTimeToEpochMs('2026-12-02', '17:10'),
			{
				context: 'live',
				lastAppliedDesiredState: 'on'
			}
		);
		expect(result.source).toBe('schedule');
		expect(result.desiredState).toBe('off');
	});
});

describe('isCommandExpired', () => {
	it('expires undelivered commands strictly after the 15-minute TTL', () => {
		const payload = makePayload();
		const issuedAt = taipeiDateTimeToEpochMs('2026-12-02', '10:00');
		const command = makeAnyCommand('on', issuedAt);
		expect(isCommandExpired(command, payload, command.expiresAt)).toBe(false);
		expect(isCommandExpired(command, payload, command.expiresAt + 1)).toBe(true);
	});

	it('expires ON/OFF commands when a scheduled transition passes, but not refresh commands', () => {
		const payload = makePayload();
		const issuedAt = taipeiDateTimeToEpochMs('2026-12-02', '17:20');
		const onCommand = makeAnyCommand('on', issuedAt);
		const refreshCommand = makeAnyCommand('refresh', issuedAt);
		const boundary = taipeiDateTimeToEpochMs('2026-12-02', '17:30');
		expect(isCommandExpired(onCommand, payload, boundary - 1)).toBe(false);
		expect(isCommandExpired(onCommand, payload, boundary)).toBe(true);
		// refresh does not expire on schedule boundary, only TTL
		expect(isCommandExpired(refreshCommand, payload, boundary)).toBe(false);
		expect(isCommandExpired(refreshCommand, payload, refreshCommand.expiresAt + 1)).toBe(true);

		const earlyOff = makeAnyCommand('off', taipeiDateTimeToEpochMs('2026-12-03', '07:20'));
		expect(
			isCommandExpired(earlyOff, payload, taipeiDateTimeToEpochMs('2026-12-03', '07:30'))
		).toBe(true);
	});

	it('expires ON commands at the 23:59 safety cutoff', () => {
		const payload = makePayload();
		const issuedAt = taipeiDateTimeToEpochMs('2026-12-04', '23:50');
		const command = makeAnyCommand('on', issuedAt);
		const cutoff = taipeiDateTimeToEpochMs('2026-12-04', '23:59');
		expect(isCommandExpired(command, payload, cutoff - 1)).toBe(false);
		expect(isCommandExpired(command, payload, cutoff)).toBe(true);
	});
});

describe('classifyDisplayPowerHealth', () => {
	const now = taipeiDateTimeToEpochMs('2026-12-02', '10:00');

	function state(
		overrides: Partial<{
			reportedPower: 'on' | 'standby' | 'unknown';
			cecAvailable: boolean;
			cecError?: string;
			daemonVersion?: number;
			lastCommandId?: string;
			lastCommandStatus?: 'pending' | 'succeeded' | 'failed' | 'timed_out';
			lastCommandError?: string;
			reportedAt: number;
		}> = {}
	) {
		return {
			reportedPower: 'on' as const,
			cecAvailable: true,
			daemonVersion: POWER_DAEMON_VERSION,
			reportedAt: now,
			...overrides
		};
	}

	it('classifies a fresh, healthy v2 display', () => {
		expect(
			classifyDisplayPowerHealth({
				status: 'active',
				lastSeenAt: now - 60_000,
				powerState: state(),
				lastCommand: null,
				payload: makePayload(),
				nowMs: now
			})
		).toEqual({
			offline: false,
			daemonUpdateNeeded: false,
			reportedPower: 'on',
			cecAvailable: true,
			commandStatus: null,
			commandError: null
		});
	});

	it('marks stale heartbeats, missing heartbeats, and revoked displays offline', () => {
		const base = {
			powerState: state(),
			lastCommand: null,
			payload: makePayload(),
			nowMs: now
		};
		expect(
			classifyDisplayPowerHealth({
				...base,
				status: 'active',
				lastSeenAt: now - DISPLAY_OFFLINE_THRESHOLD_MS
			}).offline
		).toBe(false);
		expect(
			classifyDisplayPowerHealth({
				...base,
				status: 'active',
				lastSeenAt: now - DISPLAY_OFFLINE_THRESHOLD_MS - 1
			}).offline
		).toBe(true);
		expect(
			classifyDisplayPowerHealth({ ...base, status: 'active', lastSeenAt: null }).offline
		).toBe(true);
		expect(
			classifyDisplayPowerHealth({ ...base, status: 'revoked', lastSeenAt: now }).offline
		).toBe(true);
	});

	it('flags missing or outdated daemon versions and reports unknown power when no state exists', () => {
		const base = {
			status: 'active' as const,
			lastSeenAt: now,
			lastCommand: null,
			payload: makePayload(),
			nowMs: now
		};
		const noState = classifyDisplayPowerHealth({ ...base, powerState: null });
		expect(noState).toEqual({
			offline: false,
			daemonUpdateNeeded: true,
			reportedPower: 'unknown',
			cecAvailable: false,
			commandStatus: null,
			commandError: null
		});

		expect(
			classifyDisplayPowerHealth({
				...base,
				powerState: state({ daemonVersion: POWER_DAEMON_VERSION - 1 })
			}).daemonUpdateNeeded
		).toBe(true);
		expect(
			classifyDisplayPowerHealth({
				...base,
				powerState: state({ daemonVersion: POWER_DAEMON_VERSION })
			}).daemonUpdateNeeded
		).toBe(false);
	});

	it('classifies pending, succeeded, failed, and timed-out commands with matching command ids', () => {
		const issuedAt = taipeiDateTimeToEpochMs('2026-12-02', '10:00');
		const command = makeAnyCommand('off', issuedAt);
		const payload = makePayload();

		const pending = classifyDisplayPowerHealth({
			status: 'active',
			lastSeenAt: now,
			powerState: state({ lastCommandId: 'older', lastCommandStatus: 'succeeded' }),
			lastCommand: command,
			payload,
			nowMs: issuedAt + 1_000
		});
		expect(pending.commandStatus).toBe('pending');
		expect(pending.commandError).toBeNull();

		const succeeded = classifyDisplayPowerHealth({
			status: 'active',
			lastSeenAt: now,
			powerState: state({ lastCommandId: command.commandId, lastCommandStatus: 'succeeded' }),
			lastCommand: command,
			payload,
			nowMs: issuedAt + 2_000
		});
		expect(succeeded.commandStatus).toBe('succeeded');
		expect(succeeded.commandError).toBeNull();

		const failed = classifyDisplayPowerHealth({
			status: 'active',
			lastSeenAt: now,
			powerState: state({
				cecAvailable: false,
				cecError: 'adapter busy',
				lastCommandId: command.commandId,
				lastCommandStatus: 'failed',
				lastCommandError: 'standby failed'
			}),
			lastCommand: command,
			payload,
			nowMs: issuedAt + 2_000
		});
		expect(failed.commandStatus).toBe('failed');
		expect(failed.commandError).toBe('standby failed');
		expect(failed.cecAvailable).toBe(false);

		const failedWithoutCommandError = classifyDisplayPowerHealth({
			status: 'active',
			lastSeenAt: now,
			powerState: state({
				cecAvailable: false,
				cecError: 'adapter busy',
				lastCommandId: command.commandId,
				lastCommandStatus: 'failed'
			}),
			lastCommand: command,
			payload,
			nowMs: issuedAt + 2_000
		});
		expect(failedWithoutCommandError.commandError).toBe('adapter busy');

		const timedOut = classifyDisplayPowerHealth({
			status: 'active',
			lastSeenAt: issuedAt,
			powerState: state({ lastCommandId: 'older', lastCommandStatus: 'succeeded' }),
			lastCommand: command,
			payload,
			nowMs: command.expiresAt + 1
		});
		expect(timedOut.commandStatus).toBe('timed_out');
		expect(timedOut.commandError).toBeNull();
	});

	it('treats a pending command as timed out when a schedule boundary passes', () => {
		const issuedAt = taipeiDateTimeToEpochMs('2026-12-02', '17:20');
		const command = makeAnyCommand('on', issuedAt);
		const health = classifyDisplayPowerHealth({
			status: 'active',
			lastSeenAt: issuedAt,
			powerState: state({ lastCommandId: command.commandId, lastCommandStatus: 'pending' }),
			lastCommand: command,
			payload: makePayload(),
			nowMs: taipeiDateTimeToEpochMs('2026-12-02', '17:30')
		});
		expect(health.commandStatus).toBe('timed_out');
	});
});
