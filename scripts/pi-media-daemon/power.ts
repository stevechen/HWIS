// HDMI-CEC power controller and offline schedule executor for the Pi daemon.
//
// Uses only Node built-ins and a relative `.ts` import so `scripts/pi-media-daemon/`
// can be copied standalone via `scp -r` to `/opt/hwis-media-daemon/`.

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
	POWER_DAEMON_VERSION,
	evaluateEffectivePowerState,
	isCommandExpired,
	type CommandExecutionStatus,
	type DisplayPowerCommand,
	type DisplayPowerConfigPayload,
	type PowerCommandAction,
	type ReportedPowerState
} from './power-schedule.ts';

export type CecCommandResult = {
	ok: boolean;
	error?: string;
	adapter?: string;
};

export type CecStatusResult = {
	ok: boolean;
	power: ReportedPowerState;
	cecAvailable: boolean;
	adapter?: string;
	error?: string;
};

export type CecController = {
	turnOn(): Promise<CecCommandResult>;
	turnOff(): Promise<CecCommandResult>;
	queryPowerStatus(): Promise<CecStatusResult>;
};

export type CecExecFileOptions = {
	input?: string;
	timeoutMs?: number;
};

export type CecExecFileResult = {
	stdout: string;
	stderr: string;
};

export type CecExecFileImpl = (
	file: string,
	args: readonly string[],
	options?: CecExecFileOptions
) => Promise<CecExecFileResult>;

const CEC_COMMAND_TIMEOUT_MS = 5000;

function createSerialQueue() {
	let queue: Promise<void> = Promise.resolve();
	return function runExclusive<T>(task: () => Promise<T>): Promise<T> {
		const run = queue.then(task, task);
		queue = run.then(
			() => undefined,
			() => undefined
		);
		return run;
	};
}

function errorMessage(err: unknown): string {
	return err instanceof Error ? err.message : String(err);
}

function defaultExecFile(
	file: string,
	args: readonly string[],
	options?: CecExecFileOptions
): Promise<CecExecFileResult> {
	return new Promise((resolve, reject) => {
		const child = spawn(file, [...args], { stdio: ['pipe', 'pipe', 'pipe'] });
		let stdout = '';
		let stderr = '';
		let settled = false;
		const timeoutMs = options?.timeoutMs ?? CEC_COMMAND_TIMEOUT_MS;
		const timer = setTimeout(() => {
			if (settled) return;
			settled = true;
			child.kill('SIGKILL');
			reject(new Error(`${file} timed out after ${timeoutMs}ms`));
		}, timeoutMs);

		child.stdout.setEncoding('utf8');
		child.stdout.on('data', (chunk: string) => {
			stdout += chunk;
		});
		child.stderr.setEncoding('utf8');
		child.stderr.on('data', (chunk: string) => {
			stderr += chunk;
		});
		child.on('error', (err) => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			reject(err);
		});
		child.on('close', (code) => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			if (code === 0) {
				resolve({ stdout, stderr });
			} else {
				reject(new Error(stderr.trim() || `${file} exited with code ${code ?? 'unknown'}`));
			}
		});
		child.stdin.on('error', () => {
			// Child may exit before stdin is closed; the exit code reports the failure.
		});
		child.stdin.end(options?.input ?? '');
	});
}

function resolveCecDevices(explicitDevice?: string): string[] {
	const configured = explicitDevice?.trim() || process.env.HWIS_CEC_DEVICE?.trim();
	if (configured) return [configured];
	return ['/dev/cec0', '/dev/cec1'].filter((candidate) => existsSync(candidate));
}

function extractCecCtlOutputError(output: string): string | null {
	if (/adapter is unconfigured/i.test(output)) {
		return 'CEC adapter is unconfigured';
	}
	if (/physical address\s*:\s*f\.f\.f\.f/i.test(output)) {
		return 'HDMI display disconnected (Physical Address f.f.f.f)';
	}
	if (/tx,\s*(?:not acknowledged|max retries|error|arbitration lost)/i.test(output)) {
		return 'TV did not acknowledge HDMI-CEC command (check TV CEC setting or HDMI port)';
	}
	if (/(?:timed out waiting for reply|rx,\s*timeout)/i.test(output)) {
		return 'Timed out waiting for HDMI-CEC reply from TV';
	}
	if (/feature_abort/i.test(output)) {
		return 'TV rejected HDMI-CEC command (FEATURE_ABORT)';
	}
	return null;
}

function parsePowerStatusOutput(output: string): ReportedPowerState {
	const normalized = output.toLowerCase();
	const stateMatch = /(?:pwr-state|power\s+status)\s*[:=]\s*([^\r\n]+)/.exec(normalized);
	if (stateMatch) {
		const raw = stateMatch[1].trim();
		if (/^on(?:\b|\s|\()/.test(raw)) return 'on';
		if (/^standby(?:\b|\s|\()/.test(raw)) return 'standby';
		if (/^(?:to-on|in[- ]transition(?:[- ]from)?[- ]standby[- ]to[- ]on)\b/.test(raw)) {
			return 'on';
		}
		if (/^(?:to-standby|in[- ]transition(?:[- ]from[- ]on)?[- ]to[- ]standby)\b/.test(raw)) {
			return 'standby';
		}
		return 'unknown';
	}
	if (/\bstandby\b/.test(normalized)) return 'standby';
	if (/\bon\b/.test(normalized)) return 'on';
	return 'unknown';
}

function parsePhysAddr(output: string): string | null {
	const match =
		/phys(?:ical)?[\s-]*(?:addr(?:ess)?)?\s*[:=]\s*([0-9a-fA-F](?:\.[0-9a-fA-F]){3})/i.exec(output);
	if (match) return match[1].toLowerCase();
	const bare = /\b([0-9a-fA-F]\.[0-9a-fA-F]\.[0-9a-fA-F]\.[0-9a-fA-F])\b/.exec(output);
	return bare ? bare[1].toLowerCase() : null;
}

/**
 * Creates a system HDMI-CEC controller that serializes every CEC operation
 * behind one promise queue (mutex) so concurrent calls never contend on
 * `/dev/cec*`. Prefers `cec-ctl` and falls back to `cec-client` with stdin
 * payloads (never a shell).
 */
export function createSystemCecController(
	options: {
		cecDevice?: string;
		execFileImpl?: CecExecFileImpl;
	} = {}
): CecController {
	const exec = options.execFileImpl ?? defaultExecFile;
	const serialize = createSerialQueue();
	const configuredDevices = new Set<string>();

	async function runCecCtl(device: string, args: readonly string[]) {
		return exec('cec-ctl', ['-d', device, ...args], {
			timeoutMs: CEC_COMMAND_TIMEOUT_MS
		});
	}

	async function ensureCecCtlConfigured(device: string, force = false): Promise<void> {
		if (!force && configuredDevices.has(device)) return;
		// Claim the playback logical address once per adapter; some kernels reject
		// subsequent CEC transmissions with "Adapter is unconfigured" otherwise.
		try {
			await runCecCtl(device, ['--playback']);
		} catch {
			// Best-effort: the command below surfaces any concrete adapter failure.
		}
		configuredDevices.add(device);
	}

	async function runCecCtlCommand(
		device: string,
		args: readonly string[]
	): Promise<CecExecFileResult> {
		await ensureCecCtlConfigured(device);
		const first = await runCecCtl(device, args);
		if (/adapter is unconfigured/i.test(`${first.stdout}\n${first.stderr}`)) {
			await ensureCecCtlConfigured(device, true);
			return await runCecCtl(device, args);
		}
		return first;
	}

	type CecCtlAttempt<T> = { result: T; busError: boolean };

	function isCecCtlUnavailableError(err: unknown): boolean {
		if (
			typeof err === 'object' &&
			err !== null &&
			'code' in err &&
			(err as { code?: unknown }).code === 'ENOENT'
		) {
			return true;
		}
		return /not found|enoent|no such file|permission denied|eacces|failed to open/i.test(
			errorMessage(err)
		);
	}

	async function runCecClient(input: string) {
		return exec('cec-client', ['-s', '-d', '1'], {
			input,
			timeoutMs: CEC_COMMAND_TIMEOUT_MS
		});
	}

	async function cecCtlTurnOn(device: string): Promise<CecCtlAttempt<CecCommandResult>> {
		try {
			const res = await runCecCtlCommand(device, ['--to', '0', '--image-view-on']);
			const outputErr = extractCecCtlOutputError(`${res.stdout}\n${res.stderr}`);
			if (outputErr) {
				return { result: { ok: false, adapter: 'cec-ctl', error: outputErr }, busError: true };
			}
		} catch (err) {
			return {
				result: { ok: false, adapter: 'cec-ctl', error: errorMessage(err) },
				busError: !isCecCtlUnavailableError(err)
			};
		}
		// Broadcast Active Source so the TV switches to this HDMI input; failure
		// is non-fatal because Image View On already woke the display.
		try {
			const phys = await runCecCtl(device, ['--phys-addr']);
			const addr = parsePhysAddr(`${phys.stdout}\n${phys.stderr}`);
			if (addr) {
				await runCecCtl(device, ['--to', '0', '--active-source', `phys-addr=${addr}`]);
			}
		} catch {
			// Best-effort
		}
		return { result: { ok: true, adapter: 'cec-ctl' }, busError: false };
	}

	async function cecCtlTurnOff(device: string): Promise<CecCtlAttempt<CecCommandResult>> {
		try {
			const res = await runCecCtlCommand(device, ['--to', '0', '--standby']);
			const outputErr = extractCecCtlOutputError(`${res.stdout}\n${res.stderr}`);
			if (outputErr) {
				return { result: { ok: false, adapter: 'cec-ctl', error: outputErr }, busError: true };
			}
			return { result: { ok: true, adapter: 'cec-ctl' }, busError: false };
		} catch (err) {
			return {
				result: { ok: false, adapter: 'cec-ctl', error: errorMessage(err) },
				busError: !isCecCtlUnavailableError(err)
			};
		}
	}

	async function cecCtlQueryPowerStatus(device: string): Promise<CecCtlAttempt<CecStatusResult>> {
		try {
			const result = await runCecCtlCommand(device, ['--to', '0', '--give-device-power-status']);
			const combined = `${result.stdout}\n${result.stderr}`;
			const outputErr = extractCecCtlOutputError(combined);
			if (outputErr) {
				return {
					result: {
						ok: false,
						power: 'unknown',
						cecAvailable: false,
						adapter: 'cec-ctl',
						error: outputErr
					},
					busError: true
				};
			}
			const power = parsePowerStatusOutput(combined);
			return {
				result: { ok: true, power, cecAvailable: true, adapter: 'cec-ctl' },
				busError: false
			};
		} catch (err) {
			return {
				result: {
					ok: false,
					power: 'unknown',
					cecAvailable: false,
					adapter: 'cec-ctl',
					error: errorMessage(err)
				},
				busError: !isCecCtlUnavailableError(err)
			};
		}
	}

	async function cecClientTurnOn(): Promise<CecCommandResult> {
		try {
			await runCecClient('on 0\n');
		} catch (err) {
			return { ok: false, adapter: 'cec-client', error: errorMessage(err) };
		}
		try {
			await runCecClient('as\n');
		} catch {
			// Best-effort Active Source
		}
		return { ok: true, adapter: 'cec-client' };
	}

	async function cecClientTurnOff(): Promise<CecCommandResult> {
		try {
			await runCecClient('standby 0\n');
			return { ok: true, adapter: 'cec-client' };
		} catch (err) {
			return { ok: false, adapter: 'cec-client', error: errorMessage(err) };
		}
	}

	async function cecClientQueryPowerStatus(): Promise<CecStatusResult> {
		try {
			const result = await runCecClient('pow 0\n');
			const power = parsePowerStatusOutput(`${result.stdout}\n${result.stderr}`);
			return { ok: true, power, cecAvailable: true, adapter: 'cec-client' };
		} catch (err) {
			return {
				ok: false,
				power: 'unknown',
				cecAvailable: false,
				adapter: 'cec-client',
				error: errorMessage(err)
			};
		}
	}

	async function withCecFallback<T extends { ok: boolean; error?: string }>(
		runCtl: (device: string) => Promise<CecCtlAttempt<T>>,
		runClient: () => Promise<T>,
		makeUnavailable: (error: string) => T
	): Promise<T> {
		const devices = resolveCecDevices(options.cecDevice);
		const errors: string[] = [];
		let sawBusError = false;
		if (devices.length > 0) {
			for (const device of devices) {
				const attempt = await runCtl(device);
				if (attempt.result.ok) return attempt.result;
				sawBusError = sawBusError || attempt.busError;
				errors.push(`cec-ctl (${device}): ${attempt.result.error ?? 'failed'}`);
			}
		} else {
			errors.push('no /dev/cec adapter found');
		}
		// Never run cec-client after a cec-ctl TV/bus error: cec-client clears
		// /dev/cec* logical addresses on exit, leaving subsequent cec-ctl calls unconfigured.
		if (sawBusError) {
			return makeUnavailable(`HDMI-CEC unavailable (${errors.join('; ')})`);
		}
		const client = await runClient();
		if (client.ok) return client;
		errors.push(`cec-client: ${client.error ?? 'failed'}`);
		return makeUnavailable(`HDMI-CEC unavailable (${errors.join('; ')})`);
	}

	return {
		turnOn: () =>
			serialize(() =>
				withCecFallback(cecCtlTurnOn, cecClientTurnOn, (error) => ({ ok: false, error }))
			),
		turnOff: () =>
			serialize(() =>
				withCecFallback(cecCtlTurnOff, cecClientTurnOff, (error) => ({ ok: false, error }))
			),
		queryPowerStatus: () =>
			serialize(() =>
				withCecFallback(cecCtlQueryPowerStatus, cecClientQueryPowerStatus, (error) => ({
					ok: false,
					power: 'unknown',
					cecAvailable: false,
					error
				}))
			)
	};
}

/** Epoch guard: unprimed Pi clocks (before 2025) must never misfire power commands. */
export const MIN_SYNCED_EPOCH_MS = Date.UTC(2025, 0, 1);
export const DEFAULT_STATUS_REPORT_INTERVAL_MS = 5 * 60 * 1000;
const POWER_STATE_FILENAME = '.power-state.json';

export type PersistedPowerState = {
	config: DisplayPowerConfigPayload | null;
	lastExecutedCommandId: string | null;
	lastCommandStatus: CommandExecutionStatus | null;
	lastCommandError: string | null;
	lastAppliedDesiredState: 'on' | 'off' | null;
	lastTickMs: number | null;
};

export type PowerManagerOptions = {
	cacheDir: string;
	cecController: CecController;
	getDisplayToken: () => string;
	onTokenRevoked?: () => Promise<void>;
	powerStatusUrl?: string;
	fetchImpl?: typeof fetch;
	now?: () => number;
	statusReportIntervalMs?: number;
};

export type PowerCommandExecutionResult = {
	deduped: boolean;
	executed: boolean;
	status: CommandExecutionStatus | null;
};

export type BootReconcileResult = {
	reconciled: boolean;
	desiredState?: 'on' | 'off';
	ok?: boolean;
};

export type ScheduleTickResult = {
	transitioned: boolean;
	desiredState?: 'on' | 'off';
	ok?: boolean;
};

export type CecPollResult = {
	reportedPower: ReportedPowerState;
	cecAvailable: boolean;
	cecAdapter?: string;
	cecError?: string;
	reported: boolean;
};

export type PowerHealthSnapshot = {
	cecAvailable: boolean;
	cecAdapter: string | undefined;
	cecError: string | undefined;
	reportedPower: ReportedPowerState;
	powerScheduleMode: DisplayPowerConfigPayload['scheduleMode'] | null;
	lastAppliedDesiredState: 'on' | 'off' | null;
	daemonVersion: number;
};

export type PowerManager = {
	applyManifestPower(
		power: DisplayPowerConfigPayload | undefined
	): Promise<PowerCommandExecutionResult>;
	executeCommand(command: DisplayPowerCommand): Promise<PowerCommandExecutionResult>;
	reconcileOnBoot(): Promise<BootReconcileResult>;
	tickSchedule(): Promise<ScheduleTickResult>;
	pollCecStatus(options?: { forceReport?: boolean }): Promise<CecPollResult>;
	clearState(): Promise<void>;
	getHealthSnapshot(): PowerHealthSnapshot;
};

function createEmptyState(): PersistedPowerState {
	return {
		config: null,
		lastExecutedCommandId: null,
		lastCommandStatus: null,
		lastCommandError: null,
		lastAppliedDesiredState: null,
		lastTickMs: null
	};
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isCommandStatus(value: unknown): value is CommandExecutionStatus {
	return (
		value === 'pending' || value === 'succeeded' || value === 'failed' || value === 'timed_out'
	);
}

function parsePersistedConfig(value: unknown): DisplayPowerConfigPayload | null {
	if (!isRecord(value)) return null;
	if (typeof value.displayId !== 'string') return null;
	if (
		value.scheduleMode !== 'inherit' &&
		value.scheduleMode !== 'custom' &&
		value.scheduleMode !== 'manual'
	) {
		return null;
	}
	if (typeof value.globalEnabled !== 'boolean' || !isRecord(value.globalDays)) {
		return null;
	}
	if (!Array.isArray(value.overrides) || typeof value.scheduleUpdatedAt !== 'number') {
		return null;
	}
	return value as DisplayPowerConfigPayload;
}

export function createPowerManager(options: PowerManagerOptions): PowerManager {
	const fetchImpl = options.fetchImpl ?? fetch;
	const now = options.now ?? (() => Date.now());
	const statusReportIntervalMs =
		options.statusReportIntervalMs ?? DEFAULT_STATUS_REPORT_INTERVAL_MS;
	const statePath = join(options.cacheDir, POWER_STATE_FILENAME);
	const tmpStatePath = `${statePath}.tmp`;

	let state: PersistedPowerState = createEmptyState();
	let stateLoaded = false;
	let pendingBootReconcile = false;
	let lastReportedPower: ReportedPowerState = 'unknown';
	let lastCecAvailable = false;
	let lastCecAdapter: string | undefined;
	let lastCecError: string | undefined;
	let lastReportedAt: number | null = null;

	const runExclusive = createSerialQueue();

	async function loadStateIfNeeded(): Promise<void> {
		if (stateLoaded) return;
		stateLoaded = true;
		try {
			const raw = await readFile(statePath, 'utf8');
			const parsed: unknown = JSON.parse(raw);
			if (!isRecord(parsed)) return;
			const config = parsePersistedConfig(parsed.config);
			const lastExecutedCommandId =
				typeof parsed.lastExecutedCommandId === 'string' ? parsed.lastExecutedCommandId : null;
			const lastCommandStatus = isCommandStatus(parsed.lastCommandStatus)
				? parsed.lastCommandStatus
				: null;
			const lastCommandError =
				typeof parsed.lastCommandError === 'string' ? parsed.lastCommandError : null;
			const lastAppliedDesiredState =
				parsed.lastAppliedDesiredState === 'on' || parsed.lastAppliedDesiredState === 'off'
					? parsed.lastAppliedDesiredState
					: null;
			const lastTickMs =
				typeof parsed.lastTickMs === 'number' && Number.isFinite(parsed.lastTickMs)
					? parsed.lastTickMs
					: null;
			state = {
				config,
				lastExecutedCommandId,
				lastCommandStatus,
				lastCommandError,
				lastAppliedDesiredState,
				lastTickMs
			};
		} catch {
			// Missing or corrupt state file: start fresh
		}
	}

	async function persistState(): Promise<void> {
		await mkdir(options.cacheDir, { recursive: true });
		await writeFile(tmpStatePath, JSON.stringify(state), { encoding: 'utf8', mode: 0o600 });
		await rename(tmpStatePath, statePath);
	}

	function buildStatusPayload(): Record<string, unknown> {
		const payload: Record<string, unknown> = {
			reportedPower: lastReportedPower,
			cecAvailable: lastCecAvailable,
			daemonVersion: POWER_DAEMON_VERSION
		};
		if (lastCecAdapter !== undefined) payload.cecAdapter = lastCecAdapter;
		if (lastCecError !== undefined) payload.cecError = lastCecError;
		if (state.lastExecutedCommandId !== null) {
			payload.lastCommandId = state.lastExecutedCommandId;
		}
		if (state.lastCommandStatus !== null) {
			payload.lastCommandStatus = state.lastCommandStatus;
		}
		if (state.lastCommandError !== null) {
			payload.lastCommandError = state.lastCommandError;
		}
		return payload;
	}

	async function postStatusReport(): Promise<boolean> {
		const token = options.getDisplayToken().trim();
		const url = options.powerStatusUrl?.trim();
		if (!token || !url) return false;
		try {
			const res = await fetchImpl(url, {
				method: 'POST',
				headers: {
					Authorization: `Bearer ${token}`,
					'Content-Type': 'application/json'
				},
				body: JSON.stringify(buildStatusPayload())
			});
			if (res.status === 401) {
				if (options.onTokenRevoked) {
					await options.onTokenRevoked();
				} else {
					await clearStateUnlocked();
				}
				return false;
			}
			if (!res.ok) {
				console.warn(
					`[hwis-media-daemon] Power status report failed (HTTP ${res.status}) for ${url}`
				);
				return false;
			}
			lastReportedAt = now();
			return true;
		} catch (err) {
			console.warn('[hwis-media-daemon] Power status report failed:', errorMessage(err));
			return false;
		}
	}

	function applyCommandResultToRuntime(
		action: Exclude<PowerCommandAction, 'refresh'>,
		res: CecCommandResult
	): void {
		lastCecAdapter = res.adapter;
		if (res.ok) {
			lastCecAvailable = true;
			lastCecError = undefined;
			lastReportedPower = action === 'on' ? 'on' : 'standby';
		} else {
			lastCecAvailable = res.adapter !== undefined;
			lastCecError = res.error ?? 'CEC command failed';
		}
	}

	function applyStatusToRuntime(status: CecStatusResult): void {
		lastReportedPower = status.power;
		lastCecAvailable = status.cecAvailable;
		lastCecAdapter = status.adapter;
		lastCecError = status.error;
	}

	async function executeCommandUnlocked(
		command: DisplayPowerCommand
	): Promise<PowerCommandExecutionResult> {
		await loadStateIfNeeded();
		const nowMs = now();
		if (command.commandId === state.lastExecutedCommandId) {
			return { deduped: true, executed: false, status: state.lastCommandStatus };
		}

		if (nowMs >= MIN_SYNCED_EPOCH_MS) {
			const expired = state.config
				? isCommandExpired(command, state.config, nowMs)
				: nowMs > command.expiresAt;
			if (expired) {
				state.lastExecutedCommandId = command.commandId;
				state.lastCommandStatus = 'timed_out';
				state.lastCommandError = 'Timed out (Display offline)';
				await persistState();
				await postStatusReport();
				return { deduped: false, executed: false, status: 'timed_out' };
			}
		}

		let res: CecCommandResult;
		if (command.action === 'on') {
			res = await options.cecController.turnOn();
			state.lastAppliedDesiredState = 'on';
			state.lastTickMs = nowMs;
			applyCommandResultToRuntime('on', res);
		} else if (command.action === 'off') {
			res = await options.cecController.turnOff();
			state.lastAppliedDesiredState = 'off';
			state.lastTickMs = nowMs;
			applyCommandResultToRuntime('off', res);
		} else {
			const status = await options.cecController.queryPowerStatus();
			applyStatusToRuntime(status);
			res = status.ok
				? { ok: true, ...(status.adapter !== undefined ? { adapter: status.adapter } : {}) }
				: {
						ok: false,
						error: status.error ?? 'CEC status query failed',
						...(status.adapter !== undefined ? { adapter: status.adapter } : {})
					};
		}

		state.lastExecutedCommandId = command.commandId;
		state.lastCommandStatus = res.ok ? 'succeeded' : 'failed';
		state.lastCommandError = res.ok ? null : (res.error ?? 'CEC command failed');
		console.log(
			`[hwis-media-daemon] Power command ${command.action} (${command.commandId}) -> ${state.lastCommandStatus}`
		);
		await persistState();
		await postStatusReport();
		return { deduped: false, executed: true, status: state.lastCommandStatus };
	}

	function powerScheduleSignature(config: DisplayPowerConfigPayload | null): string {
		if (!config) return '';
		return JSON.stringify({
			scheduleMode: config.scheduleMode,
			globalEnabled: config.globalEnabled,
			scheduleUpdatedAt: config.scheduleUpdatedAt,
			globalDays: config.globalDays,
			customDays: config.customDays,
			overrides: config.overrides
		});
	}

	async function applyManifestPowerUnlocked(
		power: DisplayPowerConfigPayload | undefined
	): Promise<PowerCommandExecutionResult> {
		await loadStateIfNeeded();
		const prevConfig = state.config;
		const prevSig = powerScheduleSignature(prevConfig);
		const nextConfig = power ?? null;
		state.config = nextConfig;
		// If a schedule edit was saved before the daemon synced and local ticks already
		// moved past `scheduleUpdatedAt`, roll `lastTickMs` back just before the edit so
		// the next tick catches any newly crossed transition.
		if (
			prevSig !== '' &&
			nextConfig &&
			powerScheduleSignature(nextConfig) !== prevSig &&
			nextConfig.scheduleUpdatedAt > (prevConfig?.scheduleUpdatedAt ?? 0) &&
			state.lastTickMs !== null &&
			state.lastTickMs >= nextConfig.scheduleUpdatedAt
		) {
			state.lastTickMs = Math.max(0, nextConfig.scheduleUpdatedAt - 1);
		}
		await persistState();
		if (power?.lastCommand && power.lastCommand.commandId !== state.lastExecutedCommandId) {
			return executeCommandUnlocked(power.lastCommand);
		}
		return { deduped: false, executed: false, status: state.lastCommandStatus };
	}

	async function applyCecTarget(target: 'on' | 'off', nowMs: number): Promise<{ ok: boolean }> {
		const res =
			target === 'on'
				? await options.cecController.turnOn()
				: await options.cecController.turnOff();
		state.lastAppliedDesiredState = target;
		state.lastTickMs = nowMs;
		applyCommandResultToRuntime(target, res);
		console.log(`[hwis-media-daemon] Power schedule transition -> ${target} (cecOk=${res.ok})`);
		await persistState();
		await postStatusReport();
		return { ok: res.ok };
	}

	async function reconcileOnBootUnlocked(): Promise<BootReconcileResult> {
		await loadStateIfNeeded();
		const nowMs = now();
		if (nowMs < MIN_SYNCED_EPOCH_MS || !state.config) {
			pendingBootReconcile = true;
			return { reconciled: false };
		}
		pendingBootReconcile = false;
		if (state.config.scheduleMode === 'manual' && !state.config.lastPowerCommand) {
			return { reconciled: false };
		}
		const effective = evaluateEffectivePowerState(state.config, nowMs, { context: 'boot' });
		if (effective.source === 'manual_only') {
			return { reconciled: false };
		}
		const { ok } = await applyCecTarget(effective.desiredState, nowMs);
		return { reconciled: true, desiredState: effective.desiredState, ok };
	}

	async function tickScheduleUnlocked(): Promise<ScheduleTickResult> {
		await loadStateIfNeeded();
		const nowMs = now();
		if (nowMs < MIN_SYNCED_EPOCH_MS || !state.config) {
			return { transitioned: false };
		}
		if (pendingBootReconcile) {
			const bootRes = await reconcileOnBootUnlocked();
			if (bootRes.reconciled) {
				return {
					transitioned: true,
					desiredState: bootRes.desiredState,
					ok: bootRes.ok
				};
			}
		}
		const prevTick = state.lastTickMs ?? nowMs;
		const prevEff = evaluateEffectivePowerState(state.config, prevTick, {
			context: 'live',
			lastAppliedDesiredState: state.lastAppliedDesiredState
		});
		const currEff = evaluateEffectivePowerState(state.config, nowMs, {
			context: 'live',
			lastAppliedDesiredState: state.lastAppliedDesiredState
		});
		const crossedNext = prevEff.nextTransition !== null && prevEff.nextTransition.at <= nowMs;
		const becameSchedule =
			currEff.source === 'schedule' && prevEff.source === 'pending_next_transition';
		const shouldTransition =
			(crossedNext || becameSchedule) && currEff.source !== 'pending_next_transition';

		if (shouldTransition) {
			const { ok } = await applyCecTarget(currEff.desiredState, nowMs);
			return { transitioned: true, desiredState: currEff.desiredState, ok };
		}

		if (state.lastTickMs === null || nowMs > state.lastTickMs) {
			state.lastTickMs = nowMs;
			await persistState();
		}
		return { transitioned: false };
	}

	async function pollCecStatusUnlocked(pollOptions?: {
		forceReport?: boolean;
	}): Promise<CecPollResult> {
		await loadStateIfNeeded();
		const nowMs = now();
		const previousPower = lastReportedPower;
		const previousAvailable = lastCecAvailable;
		const previousError = lastCecError;
		const status = await options.cecController.queryPowerStatus();
		applyStatusToRuntime(status);
		const changed =
			lastReportedPower !== previousPower ||
			lastCecAvailable !== previousAvailable ||
			lastCecError !== previousError;
		const due =
			pollOptions?.forceReport === true ||
			changed ||
			lastReportedAt === null ||
			nowMs - lastReportedAt >= statusReportIntervalMs;
		let reported = false;
		if (due) {
			reported = await postStatusReport();
		}
		return {
			reportedPower: lastReportedPower,
			cecAvailable: lastCecAvailable,
			...(lastCecAdapter !== undefined ? { cecAdapter: lastCecAdapter } : {}),
			...(lastCecError !== undefined ? { cecError: lastCecError } : {}),
			reported
		};
	}

	async function clearStateUnlocked(): Promise<void> {
		stateLoaded = true;
		pendingBootReconcile = false;
		await rm(statePath, { force: true }).catch(() => {});
		await rm(tmpStatePath, { force: true }).catch(() => {});
		state = createEmptyState();
		lastReportedPower = 'unknown';
		lastCecAvailable = false;
		lastCecAdapter = undefined;
		lastCecError = undefined;
		lastReportedAt = null;
	}

	return {
		applyManifestPower: (power) => runExclusive(() => applyManifestPowerUnlocked(power)),
		executeCommand: (command) => runExclusive(() => executeCommandUnlocked(command)),
		reconcileOnBoot: () => runExclusive(reconcileOnBootUnlocked),
		tickSchedule: () => runExclusive(tickScheduleUnlocked),
		pollCecStatus: (pollOptions) => runExclusive(() => pollCecStatusUnlocked(pollOptions)),
		clearState: () => runExclusive(clearStateUnlocked),
		getHealthSnapshot: () => ({
			cecAvailable: lastCecAvailable,
			cecAdapter: lastCecAdapter,
			cecError: lastCecError,
			reportedPower: lastReportedPower,
			powerScheduleMode: state.config?.scheduleMode ?? null,
			lastAppliedDesiredState: state.lastAppliedDesiredState,
			daemonVersion: POWER_DAEMON_VERSION
		})
	};
}
