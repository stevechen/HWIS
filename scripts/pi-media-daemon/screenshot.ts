import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export type UrlCaptureResult = {
	png: Buffer;
	thumbnailJpeg?: Buffer;
};

export type UrlScreenshotSession = {
	capture: (url: string) => Promise<UrlCaptureResult>;
	close: () => Promise<void>;
};

export type ChromiumSessionOptions = {
	startupTimeoutMs?: number;
	loadTimeoutMs?: number;
	settleDelayMs?: number;
};

const DEFAULT_STARTUP_TIMEOUT_MS = 15_000;
const DEFAULT_LOAD_TIMEOUT_MS = 12_000;
const DEFAULT_SETTLE_DELAY_MS = 1_500;
const VIEWPORT_WIDTH = 1920;
const VIEWPORT_HEIGHT = 1080;

function isPrivateOrLoopbackHost(hostname: string): boolean {
	const host = hostname.toLowerCase().replace(/\.+$/, '');
	if (
		host === 'localhost' ||
		host.endsWith('.localhost') ||
		host === '0.0.0.0' ||
		host === '::1' ||
		host === '[::1]' ||
		host === '::' ||
		host === '[::]'
	) {
		return true;
	}
	if (
		host.startsWith('127.') ||
		host.startsWith('10.') ||
		host.startsWith('192.168.') ||
		host.startsWith('169.254.')
	) {
		return true;
	}
	const ipv4Match = host.match(/^172\.(\d+)\./);
	if (ipv4Match) {
		const secondOctet = Number(ipv4Match[1]);
		if (secondOctet >= 16 && secondOctet <= 31) return true;
	}
	if (
		/^\[::ffff:(?:7f[\da-f]{0,2}:[\da-f]{1,4}|127\.|10\.|192\.168\.|169\.254\.|0:0)\]$/.test(
			host
		) ||
		/^\[f[cd][\da-f]{2}:/i.test(host) ||
		/^\[fe80:/i.test(host)
	) {
		return true;
	}
	return false;
}

/** Ensures the Pi screenshot worker only visits public `https://` URLs with no credentials. */
export function isCapturableShowcaseUrl(raw: string): boolean {
	const trimmed = raw.trim();
	if (!trimmed) return false;
	let parsed: URL;
	try {
		parsed = new URL(trimmed);
	} catch {
		return false;
	}
	if (parsed.protocol !== 'https:') return false;
	if (parsed.username || parsed.password) return false;
	if (isPrivateOrLoopbackHost(parsed.hostname)) return false;
	return true;
}

/**
 * Creates a reusable headless Chromium CDP session that captures 1920x1080 PNG
 * screenshots (plus a compact JPEG thumbnail for the Admin library) over native
 * WebSocket with zero external npm dependencies.
 */
export function createChromiumScreenshotSession(
	chromiumBin: string,
	options?: ChromiumSessionOptions
): UrlScreenshotSession {
	const startupTimeoutMs = options?.startupTimeoutMs ?? DEFAULT_STARTUP_TIMEOUT_MS;
	const loadTimeoutMs = options?.loadTimeoutMs ?? DEFAULT_LOAD_TIMEOUT_MS;
	const settleDelayMs = options?.settleDelayMs ?? DEFAULT_SETTLE_DELAY_MS;

	let proc: ChildProcess | null = null;
	let profileDir: string | null = null;
	let debugOrigin: string | null = null;
	let launchPromise: Promise<string> | null = null;
	let closed = false;

	async function ensureLaunched(): Promise<string> {
		if (closed) {
			throw new Error('Screenshot session is closed');
		}
		if (debugOrigin && proc && proc.exitCode === null) {
			return debugOrigin;
		}
		if (launchPromise) {
			return launchPromise;
		}

		launchPromise = (async () => {
			const dir = await mkdtemp(join(tmpdir(), 'hwis-url-shot-'));
			profileDir = dir;
			const child = spawn(
				chromiumBin,
				[
					'--headless=new',
					'--no-sandbox',
					'--disable-gpu',
					'--disable-dev-shm-usage',
					'--hide-scrollbars',
					'--disable-background-networking',
					'--no-first-run',
					'--mute-audio',
					'--remote-debugging-port=0',
					`--user-data-dir=${dir}`,
					'about:blank'
				],
				{ stdio: ['ignore', 'ignore', 'pipe'] }
			);
			proc = child;

			const wsUrl = await new Promise<string>((resolve, reject) => {
				let stderrTail = '';
				const timer = setTimeout(() => {
					cleanup();
					reject(new Error(`Timed out starting headless Chromium (${startupTimeoutMs}ms)`));
				}, startupTimeoutMs);

				const onData = (chunk: Buffer | string) => {
					stderrTail = (stderrTail + chunk.toString('utf8')).slice(-4096);
					const match = stderrTail.match(/DevTools listening on (ws:\/\/[^\s]+)/);
					if (match) {
						cleanup();
						resolve(match[1]);
					}
				};
				const onExit = (code: number | null) => {
					cleanup();
					reject(new Error(`Headless Chromium exited (${code}): ${stderrTail.slice(-300)}`));
				};
				const onError = (err: Error) => {
					cleanup();
					reject(err);
				};
				const cleanup = () => {
					clearTimeout(timer);
					child.stderr?.off('data', onData);
					child.off('exit', onExit);
					child.off('error', onError);
				};

				child.stderr?.on('data', onData);
				child.once('exit', onExit);
				child.once('error', onError);
			});

			child.once('exit', () => {
				if (proc === child) {
					proc = null;
					debugOrigin = null;
					launchPromise = null;
				}
			});

			const origin = wsUrl.replace(/^ws:\/\//, 'http://').replace(/\/devtools\/.*$/, '');
			debugOrigin = origin;
			return origin;
		})().catch(async (err) => {
			await close();
			throw err;
		});

		return launchPromise;
	}

	async function capture(url: string): Promise<UrlCaptureResult> {
		if (!isCapturableShowcaseUrl(url)) {
			throw new Error(`Refusing non-public or non-https URL: ${url}`);
		}
		const origin = await ensureLaunched();
		const targetRes = await fetch(`${origin}/json/new?about:blank`, { method: 'PUT' });
		if (!targetRes.ok) {
			throw new Error(`Failed to open DevTools target (HTTP ${targetRes.status})`);
		}
		const target = (await targetRes.json()) as { id: string; webSocketDebuggerUrl: string };
		const ws = new WebSocket(target.webSocketDebuggerUrl);

		await new Promise<void>((resolve, reject) => {
			const timer = setTimeout(
				() => reject(new Error('DevTools WebSocket connect timeout')),
				5_000
			);
			ws.onopen = () => {
				clearTimeout(timer);
				resolve();
			};
			ws.onerror = () => {
				clearTimeout(timer);
				reject(new Error('DevTools WebSocket connection error'));
			};
		});

		let nextId = 1;
		const pending = new Map<
			number,
			{ resolve: (value: Record<string, unknown>) => void; reject: (err: Error) => void }
		>();
		let resolveLoad: (() => void) | null = null;

		ws.onmessage = (ev) => {
			const raw = typeof ev.data === 'string' ? ev.data : String(ev.data);
			const msg = JSON.parse(raw) as {
				id?: number;
				method?: string;
				result?: Record<string, unknown>;
				error?: { message?: string };
			};
			if (typeof msg.id === 'number' && pending.has(msg.id)) {
				const entry = pending.get(msg.id)!;
				pending.delete(msg.id);
				if (msg.error) {
					entry.reject(new Error(msg.error.message ?? 'CDP command failed'));
				} else {
					entry.resolve(msg.result ?? {});
				}
				return;
			}
			if (msg.method === 'Page.loadEventFired' && resolveLoad) {
				const fn = resolveLoad;
				resolveLoad = null;
				fn();
			}
		};

		const send = (method: string, params: Record<string, unknown> = {}) =>
			new Promise<Record<string, unknown>>((resolve, reject) => {
				const id = nextId++;
				const timer = setTimeout(() => {
					pending.delete(id);
					reject(new Error(`CDP timeout on ${method}`));
				}, 15_000);
				pending.set(id, {
					resolve: (val) => {
						clearTimeout(timer);
						resolve(val);
					},
					reject: (err) => {
						clearTimeout(timer);
						reject(err);
					}
				});
				ws.send(JSON.stringify({ id, method, params }));
			});

		try {
			await send('Page.enable');
			await send('Emulation.setDeviceMetricsOverride', {
				width: VIEWPORT_WIDTH,
				height: VIEWPORT_HEIGHT,
				deviceScaleFactor: 1,
				mobile: false
			});

			let loadTimer: ReturnType<typeof setTimeout> | null = null;
			const loadDone = new Promise<void>((resolve) => {
				resolveLoad = () => {
					if (loadTimer) clearTimeout(loadTimer);
					resolve();
				};
				loadTimer = setTimeout(() => {
					resolveLoad = null;
					resolve();
				}, loadTimeoutMs);
			});

			const navRes = await send('Page.navigate', { url });
			if (typeof navRes.errorText === 'string' && navRes.errorText) {
				if (loadTimer) clearTimeout(loadTimer);
				throw new Error(`Navigation failed: ${navRes.errorText}`);
			}
			await loadDone;
			if (settleDelayMs > 0) {
				await new Promise((resolve) => setTimeout(resolve, settleDelayMs));
			}

			const pngRes = await send('Page.captureScreenshot', { format: 'png' });
			const pngBase64 = typeof pngRes.data === 'string' ? pngRes.data : '';
			if (!pngBase64) {
				throw new Error('Chromium returned empty PNG screenshot');
			}
			const png = Buffer.from(pngBase64, 'base64');

			const jpegRes = await send('Page.captureScreenshot', { format: 'jpeg', quality: 75 });
			const jpegBase64 = typeof jpegRes.data === 'string' ? jpegRes.data : '';
			const thumbnailJpeg = jpegBase64 ? Buffer.from(jpegBase64, 'base64') : undefined;

			return { png, thumbnailJpeg };
		} finally {
			for (const entry of pending.values()) {
				entry.reject(new Error('CDP session closed'));
			}
			pending.clear();
			ws.close();
			await fetch(`${origin}/json/close/${encodeURIComponent(target.id)}`).catch(() => {});
		}
	}

	async function close(): Promise<void> {
		closed = true;
		const child = proc;
		proc = null;
		debugOrigin = null;
		launchPromise = null;
		if (child && child.exitCode === null) {
			try {
				child.kill('SIGKILL');
			} catch {
				// Ignore already exited
			}
		}
		if (profileDir) {
			const dir = profileDir;
			profileDir = null;
			await rm(dir, { recursive: true, force: true }).catch(() => {});
		}
	}

	return { capture, close };
}
