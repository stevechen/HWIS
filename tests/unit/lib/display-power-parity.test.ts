import { describe, expect, it } from 'vite-plus/test';
import * as server from '$convex/shared/display_power';
import * as daemon from '../../../scripts/pi-media-daemon/power-schedule';

function makeWeek(
	overrides: Partial<Record<server.DayKey, Partial<server.DayPowerWindow>>> = {}
): server.WeeklyPowerSchedule {
	const day = (key: server.DayKey): server.DayPowerWindow => ({
		enabled: false,
		onTime: '07:30',
		offTime: '17:30',
		...overrides[key]
	});
	return {
		mon: day('mon'),
		tue: day('tue'),
		wed: day('wed'),
		thu: day('thu'),
		fri: day('fri'),
		sat: day('sat'),
		sun: day('sun')
	};
}

function makeOverride(overrides: Partial<server.PowerOverrideRule> = {}): server.PowerOverrideRule {
	return {
		id: 'override-1',
		startDate: '2026-12-15',
		endDate: '2026-12-15',
		kind: 'off',
		targetScope: 'all',
		displayIds: [],
		...overrides
	};
}

function makePayload(
	overrides: Partial<server.DisplayPowerConfigPayload> = {}
): server.DisplayPowerConfigPayload {
	return {
		displayId: 'display-1',
		scheduleMode: 'inherit',
		globalEnabled: true,
		globalDays: server.cloneWeeklyPowerSchedule(server.DEFAULT_WEEKLY_POWER_SCHEDULE),
		customDays: null,
		scheduleUpdatedAt: 0,
		overrides: [],
		lastCommand: null,
		lastPowerCommand: null,
		...overrides
	};
}

describe('Pi daemon display power schedule parity', () => {
	it('exports identical constants and defaults', () => {
		expect(daemon.DAY_KEYS).toEqual(server.DAY_KEYS);
		expect(daemon.DEFAULT_WEEKLY_POWER_SCHEDULE).toEqual(server.DEFAULT_WEEKLY_POWER_SCHEDULE);
		expect(daemon.POWER_COMMAND_TTL_MS).toBe(server.POWER_COMMAND_TTL_MS);
		expect(daemon.POWER_DAEMON_VERSION).toBe(server.POWER_DAEMON_VERSION);
		expect(daemon.DAY_KEYS.length).toBe(7);
	});

	it('agrees on time, date, and Taipei calendar helpers', () => {
		const times = ['00:00', '06:00', '07:30', '17:30', '23:59', '24:00', '7:30', '12:60', 'ab:cd'];
		for (const value of times) {
			expect(daemon.isValidPowerTime(value)).toBe(server.isValidPowerTime(value));
		}
		expect(daemon.parsePowerTimeMinutes('07:30')).toBe(server.parsePowerTimeMinutes('07:30'));
		expect(daemon.parsePowerTimeMinutes('17:30')).toBe(server.parsePowerTimeMinutes('17:30'));
		expect(() => daemon.parsePowerTimeMinutes('25:00')).toThrow();
		expect(() => server.parsePowerTimeMinutes('25:00')).toThrow();

		const dates = ['2026-12-14', '2026-02-29', '2024-02-29', '2026-13-01', '2026-12-32', 'bad'];
		for (const value of dates) {
			expect(daemon.isValidCalendarDate(value)).toBe(server.isValidCalendarDate(value));
		}

		const instants = [
			Date.UTC(2026, 11, 14, 0, 0, 0),
			Date.UTC(2026, 11, 14, 23, 30, 0),
			Date.UTC(2026, 11, 18, 10, 30, 0),
			Date.UTC(2026, 11, 20, 16, 0, 0)
		];
		for (const epochMs of instants) {
			expect(daemon.toTaipeiDateParts(epochMs)).toEqual(server.toTaipeiDateParts(epochMs));
		}

		expect(daemon.taipeiDateTimeToEpochMs('2026-12-14', '07:30')).toBe(
			server.taipeiDateTimeToEpochMs('2026-12-14', '07:30')
		);
		expect(daemon.addTaipeiCalendarDays('2026-12-31', 1)).toBe(
			server.addTaipeiCalendarDays('2026-12-31', 1)
		);
		expect(daemon.addTaipeiCalendarDays('2026-03-01', -1)).toBe(
			server.addTaipeiCalendarDays('2026-03-01', -1)
		);
		expect(daemon.cloneWeeklyPowerSchedule(makeWeek({ mon: { enabled: true } }))).toEqual(
			server.cloneWeeklyPowerSchedule(makeWeek({ mon: { enabled: true } }))
		);
	});

	it('agrees on weekly schedule resolution and single/multi-day overrides', () => {
		const base = makePayload();
		for (const dateStr of ['2026-12-14', '2026-12-15', '2026-12-19', '2026-12-20']) {
			expect(daemon.resolveDayWindowForDate(base, dateStr)).toEqual(
				server.resolveDayWindowForDate(base, dateStr)
			);
		}

		const singleOff = makePayload({ overrides: [makeOverride()] });
		for (const dateStr of ['2026-12-14', '2026-12-15', '2026-12-16']) {
			expect(daemon.resolveDayWindowForDate(singleOff, dateStr)).toEqual(
				server.resolveDayWindowForDate(singleOff, dateStr)
			);
		}
		expect(server.resolveDayWindowForDate(singleOff, '2026-12-15')).toEqual({
			scheduled: false,
			window: null,
			source: 'override'
		});

		const multiCustom = makePayload({
			overrides: [
				makeOverride({
					id: 'multi',
					startDate: '2026-12-16',
					endDate: '2026-12-18',
					kind: 'custom',
					onTime: '09:00',
					offTime: '15:00',
					label: 'Weekend rehearsal',
					targetScope: 'displays',
					displayIds: ['display-1']
				})
			]
		});
		for (const dateStr of ['2026-12-15', '2026-12-16', '2026-12-18', '2026-12-19']) {
			expect(daemon.resolveDayWindowForDate(multiCustom, dateStr)).toEqual(
				server.resolveDayWindowForDate(multiCustom, dateStr)
			);
		}
		expect(server.resolveDayWindowForDate(multiCustom, '2026-12-17')).toEqual({
			scheduled: true,
			window: { onTime: '09:00', offTime: '15:00' },
			source: 'override',
			overrideLabel: 'Weekend rehearsal'
		});
	});

	it('gives display-specific overrides precedence over all-display overrides', () => {
		const payload = makePayload({
			displayId: 'display-1',
			overrides: [
				makeOverride({
					id: 'all-off',
					kind: 'off',
					label: 'All off',
					targetScope: 'all'
				}),
				makeOverride({
					id: 'display-custom',
					kind: 'custom',
					onTime: '10:00',
					offTime: '12:00',
					label: 'Display custom',
					targetScope: 'displays',
					displayIds: ['display-1']
				})
			]
		});
		const expected = {
			scheduled: true,
			window: { onTime: '10:00', offTime: '12:00' },
			source: 'override',
			overrideLabel: 'Display custom'
		};
		expect(server.resolveDayWindowForDate(payload, '2026-12-15')).toEqual(expected);
		expect(daemon.resolveDayWindowForDate(payload, '2026-12-15')).toEqual(expected);

		const otherDisplay = { ...payload, displayId: 'display-2' };
		const allOffExpected = {
			scheduled: false,
			window: null,
			source: 'override',
			overrideLabel: 'All off'
		};
		expect(server.resolveDayWindowForDate(otherDisplay, '2026-12-15')).toEqual(allOffExpected);
		expect(daemon.resolveDayWindowForDate(otherDisplay, '2026-12-15')).toEqual(allOffExpected);
	});

	it('agrees on next/previous scheduled transitions across disabled weekends', () => {
		const payload = makePayload();
		const fridayEvening = server.taipeiDateTimeToEpochMs('2026-12-18', '18:30');
		for (const at of [
			fridayEvening,
			server.taipeiDateTimeToEpochMs('2026-12-14', '06:00'),
			server.taipeiDateTimeToEpochMs('2026-12-14', '10:00'),
			server.taipeiDateTimeToEpochMs('2026-12-20', '12:00')
		]) {
			expect(daemon.findNextScheduledTransition(payload, at)).toEqual(
				server.findNextScheduledTransition(payload, at)
			);
			expect(daemon.findPreviousScheduledTransition(payload, at)).toEqual(
				server.findPreviousScheduledTransition(payload, at)
			);
		}
	});

	it('agrees on manual override hold, Friday 18:30 -> 23:59 cutoff, weekday 06:00 -> 17:30 cap, and Manual Only', () => {
		const payload = makePayload();

		const fridayOn = {
			commandId: 'fri-on',
			action: 'on' as const,
			issuedAt: server.taipeiDateTimeToEpochMs('2026-12-18', '18:30'),
			expiresAt: server.taipeiDateTimeToEpochMs('2026-12-18', '18:45')
		};
		const fridayExpected = {
			until: server.taipeiDateTimeToEpochMs('2026-12-18', '23:59'),
			safetyCutoffApplied: true
		};
		expect(server.computeManualOverrideUntil(payload, fridayOn)).toEqual(fridayExpected);
		expect(daemon.computeManualOverrideUntil(payload, fridayOn)).toEqual(fridayExpected);

		const mondayEarly = {
			commandId: 'mon-early-on',
			action: 'on' as const,
			issuedAt: server.taipeiDateTimeToEpochMs('2026-12-14', '06:00'),
			expiresAt: server.taipeiDateTimeToEpochMs('2026-12-14', '06:15')
		};
		const mondayEarlyExpected = {
			until: server.taipeiDateTimeToEpochMs('2026-12-14', '17:30'),
			safetyCutoffApplied: false
		};
		expect(server.computeManualOverrideUntil(payload, mondayEarly)).toEqual(mondayEarlyExpected);
		expect(daemon.computeManualOverrideUntil(payload, mondayEarly)).toEqual(mondayEarlyExpected);

		const mondayOff = {
			commandId: 'mon-off',
			action: 'off' as const,
			issuedAt: server.taipeiDateTimeToEpochMs('2026-12-14', '10:00'),
			expiresAt: server.taipeiDateTimeToEpochMs('2026-12-14', '10:15')
		};
		expect(daemon.computeManualOverrideUntil(payload, mondayOff)).toEqual(
			server.computeManualOverrideUntil(payload, mondayOff)
		);
		expect(server.computeManualOverrideUntil(payload, mondayOff)).toEqual({
			until: server.taipeiDateTimeToEpochMs('2026-12-15', '07:30'),
			safetyCutoffApplied: false
		});

		const manualPayload = makePayload({ scheduleMode: 'manual' });
		const manualCmd = {
			commandId: 'manual-on',
			action: 'on' as const,
			issuedAt: server.taipeiDateTimeToEpochMs('2026-12-14', '10:00'),
			expiresAt: server.taipeiDateTimeToEpochMs('2026-12-14', '10:15')
		};
		expect(daemon.computeManualOverrideUntil(manualPayload, manualCmd)).toEqual(
			server.computeManualOverrideUntil(manualPayload, manualCmd)
		);
		expect(server.computeManualOverrideUntil(manualPayload, manualCmd)).toEqual({
			until: null,
			safetyCutoffApplied: false
		});
		expect(
			daemon.evaluateEffectivePowerState(
				manualPayload,
				server.taipeiDateTimeToEpochMs('2026-12-14', '10:00')
			)
		).toEqual(
			server.evaluateEffectivePowerState(
				manualPayload,
				server.taipeiDateTimeToEpochMs('2026-12-14', '10:00')
			)
		);
		expect(
			server.evaluateEffectivePowerState(
				manualPayload,
				server.taipeiDateTimeToEpochMs('2026-12-14', '10:00')
			)
		).toMatchObject({ desiredState: 'on', source: 'manual_only', overrideActive: false });

		const overridePayload = makePayload({
			lastPowerCommand: { ...fridayOn, commandId: fridayOn.commandId }
		});
		const fridayAt1831 = server.taipeiDateTimeToEpochMs('2026-12-18', '18:31');
		const held = server.evaluateEffectivePowerState(overridePayload, fridayAt1831);
		expect(held).toMatchObject({
			desiredState: 'on',
			source: 'manual_override',
			overrideActive: true,
			overrideUntil: fridayExpected.until,
			safetyCutoffApplied: true
		});
		expect(daemon.evaluateEffectivePowerState(overridePayload, fridayAt1831)).toEqual(held);
		expect(
			daemon.evaluateEffectivePowerState(
				overridePayload,
				server.taipeiDateTimeToEpochMs('2026-12-18', '23:59')
			)
		).toEqual(
			server.evaluateEffectivePowerState(
				overridePayload,
				server.taipeiDateTimeToEpochMs('2026-12-18', '23:59')
			)
		);
	});

	it('agrees on live mid-day edit deferral vs boot reconcile', () => {
		const editedAt = server.taipeiDateTimeToEpochMs('2026-12-14', '14:00');
		const payload = makePayload({ scheduleUpdatedAt: editedAt });
		const at1410 = server.taipeiDateTimeToEpochMs('2026-12-14', '14:10');

		const liveOn = server.evaluateEffectivePowerState(payload, at1410, {
			context: 'live',
			lastAppliedDesiredState: 'on'
		});
		expect(liveOn).toMatchObject({
			desiredState: 'on',
			source: 'pending_next_transition',
			nextTransition: {
				at: server.taipeiDateTimeToEpochMs('2026-12-14', '17:30'),
				target: 'off',
				reason: 'schedule'
			}
		});
		expect(
			daemon.evaluateEffectivePowerState(payload, at1410, {
				context: 'live',
				lastAppliedDesiredState: 'on'
			})
		).toEqual(liveOn);

		const liveOff = server.evaluateEffectivePowerState(payload, at1410, {
			context: 'live',
			lastAppliedDesiredState: 'off'
		});
		expect(liveOff).toMatchObject({
			desiredState: 'off',
			source: 'pending_next_transition'
		});
		expect(
			daemon.evaluateEffectivePowerState(payload, at1410, {
				context: 'live',
				lastAppliedDesiredState: 'off'
			})
		).toEqual(liveOff);

		const boot = server.evaluateEffectivePowerState(payload, at1410, { context: 'boot' });
		expect(boot).toMatchObject({ desiredState: 'on', source: 'schedule' });
		expect(daemon.evaluateEffectivePowerState(payload, at1410, { context: 'boot' })).toEqual(boot);

		const afterOffTransition = server.taipeiDateTimeToEpochMs('2026-12-14', '17:30');
		const liveAfter = server.evaluateEffectivePowerState(payload, afterOffTransition, {
			context: 'live',
			lastAppliedDesiredState: 'on'
		});
		expect(liveAfter).toMatchObject({ desiredState: 'off', source: 'schedule' });
		expect(
			daemon.evaluateEffectivePowerState(payload, afterOffTransition, {
				context: 'live',
				lastAppliedDesiredState: 'on'
			})
		).toEqual(liveAfter);
	});

	it('agrees on command expiry TTL and schedule boundary crossing', () => {
		const payload = makePayload();
		const issuedAt = server.taipeiDateTimeToEpochMs('2026-12-14', '17:20');
		const expiresAt = issuedAt + server.POWER_COMMAND_TTL_MS;
		const offCommand = {
			commandId: 'off-1',
			action: 'off' as const,
			issuedAt,
			expiresAt
		};
		const refreshCommand = {
			commandId: 'refresh-1',
			action: 'refresh' as const,
			issuedAt,
			expiresAt
		};

		const times = [
			issuedAt,
			server.taipeiDateTimeToEpochMs('2026-12-14', '17:29'),
			server.taipeiDateTimeToEpochMs('2026-12-14', '17:30'),
			server.taipeiDateTimeToEpochMs('2026-12-14', '17:31'),
			expiresAt,
			expiresAt + 1
		];
		for (const at of times) {
			expect(daemon.isCommandExpired(offCommand, payload, at)).toBe(
				server.isCommandExpired(offCommand, payload, at)
			);
			expect(daemon.isCommandExpired(refreshCommand, payload, at)).toBe(
				server.isCommandExpired(refreshCommand, payload, at)
			);
		}

		const safeIssuedAt = server.taipeiDateTimeToEpochMs('2026-12-14', '10:00');
		const safeExpiresAt = safeIssuedAt + server.POWER_COMMAND_TTL_MS;
		const safeOffCommand = {
			commandId: 'off-safe',
			action: 'off' as const,
			issuedAt: safeIssuedAt,
			expiresAt: safeExpiresAt
		};
		expect(server.isCommandExpired(safeOffCommand, payload, safeExpiresAt)).toBe(false);
		expect(daemon.isCommandExpired(safeOffCommand, payload, safeExpiresAt)).toBe(false);
		expect(server.isCommandExpired(safeOffCommand, payload, safeExpiresAt + 1)).toBe(true);
		expect(daemon.isCommandExpired(safeOffCommand, payload, safeExpiresAt + 1)).toBe(true);
		expect(
			server.isCommandExpired(
				offCommand,
				payload,
				server.taipeiDateTimeToEpochMs('2026-12-14', '17:30')
			)
		).toBe(true);
		expect(
			daemon.isCommandExpired(
				offCommand,
				payload,
				server.taipeiDateTimeToEpochMs('2026-12-14', '17:30')
			)
		).toBe(true);
		expect(
			server.isCommandExpired(
				refreshCommand,
				payload,
				server.taipeiDateTimeToEpochMs('2026-12-14', '17:30')
			)
		).toBe(false);
		expect(server.isCommandExpired(refreshCommand, payload, expiresAt + 1)).toBe(true);
	});
});
