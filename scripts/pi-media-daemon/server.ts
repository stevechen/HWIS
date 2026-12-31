import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createReadStream, createWriteStream } from 'node:fs';
import { chmod, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { isCapturableShowcaseUrl, type UrlScreenshotSession } from './screenshot.ts';
import {
	createPowerManager,
	type BootReconcileResult,
	type CecController,
	type CecPollResult,
	type ScheduleTickResult
} from './power.ts';
import type { DisplayPowerCommand, DisplayPowerConfigPayload } from './power-schedule.ts';

export type ManifestFile = {
	driveFileId: string;
	mimeType: string;
	modifiedTime?: string;
	md5Checksum?: string;
};

export type ManifestUrl = {
	cacheKey: string;
	urlId?: string;
	url: string;
	updatedAt: number;
	needsThumbnail?: boolean;
};

type CachedMeta = {
	driveFileId: string;
	mimeType: string;
	modifiedTime?: string;
	md5Checksum?: string;
	url?: string;
	updatedAt?: number;
	thumbnailUploadedAt?: number;
};

export type MediaDaemonOptions = {
	cacheDir: string;
	manifestUrl: string;
	/** Optional endpoint to upload captured URL thumbnails (inferred from manifestUrl if omitted). */
	thumbnailUploadUrl?: string;
	/** Optional initial display token; may also be supplied dynamically via POST /token from the paired browser. */
	displayToken?: string;
	/** Optional 0600 file where a dynamically paired display token is persisted across reboots. */
	tokenFilePath?: string;
	allowedOrigin: string;
	port?: number;
	getDriveAccessToken: () => Promise<string>;
	/** Optional headless browser screenshot session factory for rendering Web URL slides. */
	createScreenshotSession?: () => UrlScreenshotSession;
	fetchImpl?: typeof fetch;
	/** Optional HDMI-CEC controller; defaults to a no-op stub when omitted. */
	cecController?: CecController;
	/** Optional endpoint to report HDMI-CEC power status (inferred from manifestUrl if omitted). */
	powerStatusUrl?: string;
	now?: () => number;
	powerStatusReportIntervalMs?: number;
};

export type SyncStats = {
	downloaded: number;
	skipped: number;
	pruned: number;
	failed: number;
};

export type MediaDaemonHandle = {
	host: '127.0.0.1';
	port: number;
	baseUrl: string;
	syncOnce: () => Promise<SyncStats>;
	hasPendingSync: () => boolean;
	reconcilePowerOnBoot: () => Promise<BootReconcileResult>;
	tickPowerSchedule: () => Promise<ScheduleTickResult>;
	pollPowerStatus: (options?: { forceReport?: boolean }) => Promise<CecPollResult>;
	close: () => Promise<void>;
};

const VALID_FILE_ID_RE = /^[A-Za-z0-9_-]{4,128}$/;
const MAX_URL_THUMBNAIL_UPLOAD_BYTES = 2 * 1024 * 1024;

export function isSafeDriveFileId(value: string): boolean {
	return VALID_FILE_ID_RE.test(value);
}

function resolveDefaultThumbnailUploadUrl(manifestUrl: string): string | undefined {
	if (manifestUrl.endsWith('/api/display/manifest')) {
		return manifestUrl.slice(0, -'/api/display/manifest'.length) + '/api/display/url-thumbnail';
	}
	return undefined;
}

function resolveDefaultPowerStatusUrl(manifestUrl: string): string | undefined {
	if (manifestUrl.endsWith('/api/display/manifest')) {
		return manifestUrl.slice(0, -'/api/display/manifest'.length) + '/api/display/power-status';
	}
	return undefined;
}

const unconfiguredCecController: CecController = {
	turnOn: async () => ({ ok: false, error: 'CEC controller not configured' }),
	turnOff: async () => ({ ok: false, error: 'CEC controller not configured' }),
	queryPowerStatus: async () => ({
		ok: false,
		power: 'unknown',
		cecAvailable: false,
		error: 'CEC controller not configured'
	})
};

function isJsonRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parsePowerCommandBody(body: unknown): DisplayPowerCommand | null {
	if (!isJsonRecord(body)) return null;
	const commandId = typeof body.commandId === 'string' ? body.commandId.trim() : '';
	const action = body.action;
	const issuedAt = body.issuedAt;
	const expiresAt = body.expiresAt;
	if (!commandId) return null;
	if (action !== 'on' && action !== 'off' && action !== 'refresh') return null;
	if (typeof issuedAt !== 'number' || !Number.isFinite(issuedAt)) return null;
	if (typeof expiresAt !== 'number' || !Number.isFinite(expiresAt)) return null;
	return { commandId, action, issuedAt, expiresAt };
}

function parseRangeHeader(
	header: string,
	totalSize: number
): { start: number; end: number } | 'invalid' {
	const match = header.trim().match(/^bytes=(\d*)-(\d*)$/);
	if (!match) return 'invalid';
	const [, startRaw, endRaw] = match;
	if (!startRaw && !endRaw) return 'invalid';

	if (!startRaw && endRaw) {
		const suffix = Number.parseInt(endRaw, 10);
		if (!Number.isFinite(suffix) || suffix <= 0) return 'invalid';
		const start = Math.max(0, totalSize - suffix);
		return { start, end: totalSize - 1 };
	}

	const start = Number.parseInt(startRaw, 10);
	const end = endRaw ? Number.parseInt(endRaw, 10) : totalSize - 1;
	if (
		!Number.isFinite(start) ||
		!Number.isFinite(end) ||
		start < 0 ||
		start >= totalSize ||
		end < start
	) {
		return 'invalid';
	}

	return { start, end: Math.min(end, totalSize - 1) };
}

export async function createMediaDaemon(options: MediaDaemonOptions): Promise<MediaDaemonHandle> {
	const fetchImpl = options.fetchImpl ?? fetch;
	const allowedOrigin = options.allowedOrigin.replace(/\/+$/, '');
	const thumbnailUploadUrl =
		options.thumbnailUploadUrl?.trim() || resolveDefaultThumbnailUploadUrl(options.manifestUrl);
	const metaDir = join(options.cacheDir, '.meta');
	const tmpDir = join(options.cacheDir, '.tmp');
	await mkdir(metaDir, { recursive: true });
	await mkdir(tmpDir, { recursive: true });

	const inFlight = new Set<string>();
	let activeSyncPromise: Promise<SyncStats> | null = null;
	let pendingSyncRequested = false;
	const tokenFilePath = options.tokenFilePath ?? join(options.cacheDir, '.display-token');
	let currentDisplayToken = options.displayToken?.trim() ?? '';
	if (!currentDisplayToken) {
		try {
			currentDisplayToken = (await readFile(tokenFilePath, 'utf8')).trim();
		} catch {
			// Unpaired until browser pushes a token via POST /token
		}
	}

	async function revokeLocalDisplay(): Promise<void> {
		currentDisplayToken = '';
		await rm(tokenFilePath, { force: true }).catch(() => {});
		await powerManager.clearState();
	}

	const powerManager = createPowerManager({
		cacheDir: options.cacheDir,
		cecController: options.cecController ?? unconfiguredCecController,
		getDisplayToken: () => currentDisplayToken,
		onTokenRevoked: revokeLocalDisplay,
		powerStatusUrl:
			options.powerStatusUrl?.trim() || resolveDefaultPowerStatusUrl(options.manifestUrl),
		fetchImpl,
		now: options.now,
		statusReportIntervalMs: options.powerStatusReportIntervalMs
	});

	async function readCachedMeta(driveFileId: string): Promise<CachedMeta | null> {
		try {
			const raw = await readFile(join(metaDir, `${driveFileId}.json`), 'utf8');
			return JSON.parse(raw) as CachedMeta;
		} catch {
			return null;
		}
	}

	async function isCachedAndFresh(file: ManifestFile): Promise<boolean> {
		try {
			const fileStat = await stat(join(options.cacheDir, file.driveFileId));
			if (!fileStat.isFile()) return false;
		} catch {
			return false;
		}
		const meta = await readCachedMeta(file.driveFileId);
		if (!meta) return false;
		if (file.md5Checksum && meta.md5Checksum) {
			return file.md5Checksum === meta.md5Checksum;
		}
		if (file.modifiedTime && meta.modifiedTime) {
			return file.modifiedTime === meta.modifiedTime;
		}
		return true;
	}

	async function isCachedUrlFresh(entry: ManifestUrl): Promise<boolean> {
		try {
			const fileStat = await stat(join(options.cacheDir, entry.cacheKey));
			if (!fileStat.isFile()) return false;
		} catch {
			return false;
		}
		const meta = await readCachedMeta(entry.cacheKey);
		if (!meta) return false;
		return (
			meta.url === entry.url &&
			typeof meta.updatedAt === 'number' &&
			meta.updatedAt >= entry.updatedAt
		);
	}

	async function uploadUrlThumbnail(
		entry: ManifestUrl,
		bytes: Buffer,
		contentType: 'image/jpeg' | 'image/png'
	): Promise<boolean> {
		if (!thumbnailUploadUrl || !entry.urlId || !currentDisplayToken) return false;
		if (bytes.byteLength === 0 || bytes.byteLength > MAX_URL_THUMBNAIL_UPLOAD_BYTES) return false;
		try {
			const res = await fetchImpl(thumbnailUploadUrl, {
				method: 'POST',
				headers: {
					Authorization: `Bearer ${currentDisplayToken}`,
					'Content-Type': contentType,
					'X-Slideshow-Url-Id': entry.urlId,
					'X-Slideshow-Url-Updated-At': String(entry.updatedAt)
				},
				body: new Uint8Array(bytes)
			});
			return res.ok;
		} catch (err) {
			console.warn(
				`[hwis-media-daemon] Thumbnail upload failed for ${entry.cacheKey}:`,
				err instanceof Error ? err.message : String(err)
			);
			return false;
		}
	}

	async function runSyncOnceInternal(): Promise<SyncStats> {
		if (!currentDisplayToken) {
			return { downloaded: 0, skipped: 0, pruned: 0, failed: 0 };
		}
		const manifestRes = await fetchImpl(options.manifestUrl, {
			method: 'GET',
			headers: {
				Authorization: `Bearer ${currentDisplayToken}`
			}
		});
		if (manifestRes.status === 401) {
			await revokeLocalDisplay();
			throw new Error(`Manifest fetch failed (HTTP ${manifestRes.status})`);
		}
		if (!manifestRes.ok) {
			throw new Error(`Manifest fetch failed (HTTP ${manifestRes.status})`);
		}
		const manifest = (await manifestRes.json()) as {
			files?: ManifestFile[];
			urls?: ManifestUrl[];
			power?: DisplayPowerConfigPayload;
		};
		const files = Array.isArray(manifest.files) ? manifest.files : [];
		const urls = Array.isArray(manifest.urls) ? manifest.urls : [];
		await powerManager.applyManifestPower(manifest.power);

		let downloaded = 0;
		let skipped = 0;
		let pruned = 0;
		let failed = 0;
		let cachedAccessToken: string | null = null;
		const wantedIds = new Set<string>();

		for (const file of files) {
			if (!isSafeDriveFileId(file.driveFileId)) continue;
			wantedIds.add(file.driveFileId);

			if (await isCachedAndFresh(file)) {
				skipped += 1;
				continue;
			}

			inFlight.add(file.driveFileId);
			const tmpPath = join(tmpDir, `${file.driveFileId}.${Date.now()}.part`);
			const finalPath = join(options.cacheDir, file.driveFileId);
			try {
				if (!cachedAccessToken) {
					cachedAccessToken = await options.getDriveAccessToken();
				}
				const downloadUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.driveFileId)}?alt=media&supportsAllDrives=true`;
				const res = await fetchImpl(downloadUrl, {
					method: 'GET',
					headers: { Authorization: `Bearer ${cachedAccessToken}` }
				});
				if (!res.ok || !res.body) {
					throw new Error(`Drive download failed for ${file.driveFileId} (HTTP ${res.status})`);
				}

				const nodeReadable = Readable.fromWeb(
					res.body as unknown as Parameters<typeof Readable.fromWeb>[0]
				);
				await pipeline(nodeReadable, createWriteStream(tmpPath));
				await rename(tmpPath, finalPath);
				const meta: CachedMeta = {
					driveFileId: file.driveFileId,
					mimeType: file.mimeType,
					...(file.modifiedTime ? { modifiedTime: file.modifiedTime } : {}),
					...(file.md5Checksum ? { md5Checksum: file.md5Checksum } : {})
				};
				await writeFile(join(metaDir, `${file.driveFileId}.json`), JSON.stringify(meta), 'utf8');
				downloaded += 1;
			} catch (err) {
				// Isolate per-file download errors (e.g. a deleted Drive file returning 404)
				// so remaining files still download and stale cache entries are still pruned.
				failed += 1;
				console.warn(
					`[hwis-media-daemon] Skipping ${file.driveFileId}:`,
					err instanceof Error ? err.message : String(err)
				);
			} finally {
				await rm(tmpPath, { force: true }).catch(() => {});
				inFlight.delete(file.driveFileId);
			}
		}

		// Render and cache 1920x1080 headless Chromium screenshots for Web URL slides
		let screenshotSession: UrlScreenshotSession | null = null;
		try {
			for (const entry of urls) {
				if (!isSafeDriveFileId(entry.cacheKey) || !isCapturableShowcaseUrl(entry.url)) continue;
				wantedIds.add(entry.cacheKey);

				if (await isCachedUrlFresh(entry)) {
					skipped += 1;
					const existingMeta = await readCachedMeta(entry.cacheKey);
					if (
						entry.needsThumbnail &&
						entry.urlId &&
						(existingMeta?.thumbnailUploadedAt ?? 0) < entry.updatedAt
					) {
						try {
							const thumbPath = join(metaDir, `${entry.cacheKey}.jpg`);
							const thumbBytes = await readFile(thumbPath).catch(
								async () => await readFile(join(options.cacheDir, entry.cacheKey))
							);
							const mime: 'image/jpeg' | 'image/png' =
								thumbBytes[0] === 0xff && thumbBytes[1] === 0xd8 ? 'image/jpeg' : 'image/png';
							const ok = await uploadUrlThumbnail(entry, thumbBytes, mime);
							if (ok && existingMeta) {
								await writeFile(
									join(metaDir, `${entry.cacheKey}.json`),
									JSON.stringify({ ...existingMeta, thumbnailUploadedAt: entry.updatedAt }),
									'utf8'
								);
							}
						} catch {
							// Best-effort thumbnail retry; keep cached TV slide intact
						}
					}
					continue;
				}

				if (!options.createScreenshotSession) {
					failed += 1;
					continue;
				}

				inFlight.add(entry.cacheKey);
				const tmpPath = join(tmpDir, `${entry.cacheKey}.${Date.now()}.part`);
				const finalPath = join(options.cacheDir, entry.cacheKey);
				try {
					if (!screenshotSession) {
						screenshotSession = options.createScreenshotSession();
					}
					const shot = await screenshotSession.capture(entry.url);
					await writeFile(tmpPath, shot.png);
					await rename(tmpPath, finalPath);

					const thumbPath = join(metaDir, `${entry.cacheKey}.jpg`);
					if (shot.thumbnailJpeg && shot.thumbnailJpeg.byteLength > 0) {
						await writeFile(thumbPath, shot.thumbnailJpeg);
					}

					let thumbnailUploadedAt: number | undefined;
					if (entry.needsThumbnail && entry.urlId) {
						const uploadBytes = shot.thumbnailJpeg ?? shot.png;
						const uploadType: 'image/jpeg' | 'image/png' = shot.thumbnailJpeg
							? 'image/jpeg'
							: 'image/png';
						if (await uploadUrlThumbnail(entry, uploadBytes, uploadType)) {
							thumbnailUploadedAt = entry.updatedAt;
						}
					}

					const meta: CachedMeta = {
						driveFileId: entry.cacheKey,
						mimeType: 'image/png',
						url: entry.url,
						updatedAt: entry.updatedAt,
						...(thumbnailUploadedAt !== undefined ? { thumbnailUploadedAt } : {})
					};
					await writeFile(join(metaDir, `${entry.cacheKey}.json`), JSON.stringify(meta), 'utf8');
					downloaded += 1;
				} catch (err) {
					failed += 1;
					console.warn(
						`[hwis-media-daemon] Screenshot failed for ${entry.url}:`,
						err instanceof Error ? err.message : String(err)
					);
				} finally {
					await rm(tmpPath, { force: true }).catch(() => {});
					inFlight.delete(entry.cacheKey);
				}
			}
		} finally {
			if (screenshotSession) {
				await screenshotSession.close().catch(() => {});
			}
		}

		// Prune files no longer referenced in the active playlist
		const existingEntries = await readdir(options.cacheDir);
		for (const entry of existingEntries) {
			if (entry.startsWith('.')) continue;
			if (!wantedIds.has(entry)) {
				await rm(join(options.cacheDir, entry), { force: true });
				await rm(join(metaDir, `${entry}.json`), { force: true });
				await rm(join(metaDir, `${entry}.jpg`), { force: true });
				pruned += 1;
			}
		}

		return { downloaded, skipped, pruned, failed };
	}

	async function syncOnce(): Promise<SyncStats> {
		if (activeSyncPromise) {
			// A sync (playlist save, Drive sync, or pairing handoff) arrived while a pass was
			// running. Its files may not have been in the manifest that pass fetched, so ask
			// the active sync to run exactly one trailing pass before resolving everyone.
			pendingSyncRequested = true;
			return activeSyncPromise;
		}
		activeSyncPromise = runSyncWithTrailingPass().finally(() => {
			activeSyncPromise = null;
		});
		return activeSyncPromise;
	}

	async function runSyncWithTrailingPass(): Promise<SyncStats> {
		const totals: SyncStats = { downloaded: 0, skipped: 0, pruned: 0, failed: 0 };
		let runAgain = true;
		while (runAgain) {
			pendingSyncRequested = false;
			const stats = await runSyncOnceInternal();
			totals.downloaded += stats.downloaded;
			totals.skipped += stats.skipped;
			totals.pruned += stats.pruned;
			totals.failed += stats.failed;
			runAgain = pendingSyncRequested;
		}
		return totals;
	}

	function applyCors(req: IncomingMessage, res: ServerResponse) {
		res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
		res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, POST, DELETE, OPTIONS');
		res.setHeader('Access-Control-Allow-Headers', 'Range, Content-Type');
		if (
			req.headers['access-control-request-private-network'] === 'true' &&
			req.headers.origin === allowedOrigin
		) {
			res.setHeader('Access-Control-Allow-Private-Network', 'true');
		}
		res.setHeader('Vary', 'Origin, Access-Control-Request-Private-Network');
	}

	async function readJsonBody(req: IncomingMessage, maxBytes = 4096): Promise<unknown> {
		const chunks: Buffer[] = [];
		let total = 0;
		for await (const chunk of req) {
			const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
			total += buf.length;
			if (total > maxBytes) {
				throw new Error('Request body too large');
			}
			chunks.push(buf);
		}
		return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
	}

	function enforceLoopbackPost(
		req: IncomingMessage,
		res: ServerResponse,
		options?: { allowMethods?: readonly string[]; skipMethodCheck?: boolean }
	): boolean {
		const originHeader = req.headers.origin;
		if (originHeader && originHeader !== allowedOrigin) {
			res.writeHead(403);
			res.end('Forbidden origin');
			return false;
		}
		if (!options?.skipMethodCheck && req.method !== 'POST') {
			res.writeHead(405);
			res.end('Method Not Allowed');
			return false;
		}
		if (req.method === 'POST') {
			const contentType = (req.headers['content-type'] ?? '').toLowerCase();
			if (!contentType.startsWith('application/json')) {
				res.writeHead(415);
				res.end('Content-Type must be application/json');
				return false;
			}
		}
		return true;
	}

	async function handleRequest(req: IncomingMessage, res: ServerResponse) {
		applyCors(req, res);

		if (req.method === 'OPTIONS') {
			res.writeHead(204);
			res.end();
			return;
		}

		const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');

		// Loopback-only pairing handoff from the Chromium kiosk on this Pi.
		// Enforces exact Origin (when sent by a browser) and application/json Content-Type
		// so cross-site CORS-simple POSTs cannot overwrite the display token.
		if (reqUrl.pathname === '/token') {
			if (!enforceLoopbackPost(req, res, { skipMethodCheck: true })) return;
			if (req.method === 'POST') {
				let body: unknown;
				try {
					body = await readJsonBody(req);
				} catch {
					res.writeHead(400);
					res.end('Invalid JSON');
					return;
				}
				const token =
					typeof body === 'object' &&
					body !== null &&
					typeof (body as { displayToken?: unknown }).displayToken === 'string'
						? (body as { displayToken: string }).displayToken.trim()
						: '';
				if (!token || token.length < 16 || token.length > 256) {
					res.writeHead(400);
					res.end('Invalid displayToken');
					return;
				}
				currentDisplayToken = token;
				await writeFile(tokenFilePath, `${token}\n`, { encoding: 'utf8', mode: 0o600 });
				await chmod(tokenFilePath, 0o600).catch(() => {});
				res.writeHead(200, { 'Content-Type': 'application/json' });
				res.end(JSON.stringify({ ok: true }));
				void syncOnce().catch(() => {});
				return;
			}
			if (req.method === 'DELETE') {
				await revokeLocalDisplay();
				res.writeHead(200, { 'Content-Type': 'application/json' });
				res.end(JSON.stringify({ ok: true }));
				return;
			}
			res.writeHead(405);
			res.end('Method Not Allowed');
			return;
		}

		// On-demand sync from the paired kiosk after a playlist save or Drive media sync.
		// Same loopback Origin + JSON guards as POST /token so cross-site simple requests
		// cannot spam Drive downloads.
		if (reqUrl.pathname === '/sync') {
			if (!enforceLoopbackPost(req, res)) return;
			const stats = await syncOnce();
			res.writeHead(200, { 'Content-Type': 'application/json' });
			res.end(JSON.stringify({ ok: true, ...stats }));
			return;
		}

		// Loopback-only HDMI-CEC remote power commands and status refresh.
		// Same exact Origin + application/json Content-Type guards as /token and /sync.
		if (reqUrl.pathname === '/power/command') {
			if (!enforceLoopbackPost(req, res)) return;
			let body: unknown;
			try {
				body = await readJsonBody(req);
			} catch {
				res.writeHead(400);
				res.end('Invalid JSON');
				return;
			}
			const command = parsePowerCommandBody(body);
			if (!command) {
				res.writeHead(400);
				res.end('Invalid power command');
				return;
			}
			const result = await powerManager.executeCommand(command);
			res.writeHead(200, { 'Content-Type': 'application/json' });
			res.end(JSON.stringify({ ok: true, ...result }));
			return;
		}

		if (req.method !== 'GET' && req.method !== 'HEAD') {
			res.writeHead(405);
			res.end('Method Not Allowed');
			return;
		}

		if (reqUrl.pathname === '/health') {
			const entries = (await readdir(options.cacheDir)).filter((e) => !e.startsWith('.'));
			res.writeHead(200, { 'Content-Type': 'application/json' });
			res.end(
				JSON.stringify({
					ok: true,
					paired: Boolean(currentDisplayToken),
					cachedCount: entries.length,
					inFlightCount: inFlight.size,
					...powerManager.getHealthSnapshot()
				})
			);
			return;
		}

		if (!reqUrl.pathname.startsWith('/media/')) {
			res.writeHead(404);
			res.end('Not Found');
			return;
		}

		let driveFileId: string;
		try {
			driveFileId = decodeURIComponent(reqUrl.pathname.slice('/media/'.length));
		} catch {
			res.writeHead(400);
			res.end('Invalid media ID');
			return;
		}

		if (!isSafeDriveFileId(driveFileId)) {
			res.writeHead(400);
			res.end('Invalid media ID');
			return;
		}

		if (inFlight.has(driveFileId)) {
			res.writeHead(503, { 'Retry-After': '5' });
			res.end('Media is downloading');
			return;
		}

		const filePath = join(options.cacheDir, driveFileId);
		let fileStat;
		try {
			fileStat = await stat(filePath);
			if (!fileStat.isFile()) {
				res.writeHead(404);
				res.end('Not Found');
				return;
			}
		} catch {
			res.writeHead(404);
			res.end('Not Found');
			return;
		}

		const meta = await readCachedMeta(driveFileId);
		const contentType = meta?.mimeType ?? 'application/octet-stream';
		const totalSize = fileStat.size;
		const rangeHeader = req.headers.range;

		if (rangeHeader) {
			const parsed = parseRangeHeader(rangeHeader, totalSize);
			if (parsed === 'invalid') {
				res.writeHead(416, {
					'Content-Range': `bytes */${totalSize}`
				});
				res.end();
				return;
			}
			const chunkLength = parsed.end - parsed.start + 1;
			res.writeHead(206, {
				'Content-Type': contentType,
				'Content-Range': `bytes ${parsed.start}-${parsed.end}/${totalSize}`,
				'Content-Length': String(chunkLength),
				'Accept-Ranges': 'bytes',
				'Cache-Control': 'no-cache'
			});
			if (req.method === 'HEAD') {
				res.end();
				return;
			}
			createReadStream(filePath, { start: parsed.start, end: parsed.end }).pipe(res);
			return;
		}

		res.writeHead(200, {
			'Content-Type': contentType,
			'Content-Length': String(totalSize),
			'Accept-Ranges': 'bytes',
			'Cache-Control': 'no-cache'
		});
		if (req.method === 'HEAD') {
			res.end();
			return;
		}
		createReadStream(filePath).pipe(res);
	}

	const server = createServer((req, res) => {
		void handleRequest(req, res).catch((err) => {
			if (!res.headersSent) {
				res.writeHead(500);
			}
			res.end(err instanceof Error ? err.message : 'Internal Server Error');
		});
	});

	// Always bind strictly to loopback 127.0.0.1 (never exposed to school LAN)
	const boundPort = await new Promise<number>((resolve, reject) => {
		server.once('error', reject);
		server.listen(options.port ?? 8787, '127.0.0.1', () => {
			const addr = server.address();
			if (!addr || typeof addr === 'string') {
				reject(new Error('Failed to bind local media server'));
				return;
			}
			resolve(addr.port);
		});
	});

	return {
		host: '127.0.0.1',
		port: boundPort,
		baseUrl: `http://127.0.0.1:${boundPort}`,
		syncOnce,
		hasPendingSync: () => pendingSyncRequested,
		reconcilePowerOnBoot: () => powerManager.reconcileOnBoot(),
		tickPowerSchedule: () => powerManager.tickSchedule(),
		pollPowerStatus: (pollOptions) => powerManager.pollCecStatus(pollOptions),
		close: () =>
			new Promise<void>((resolve, reject) => {
				server.close((err) => (err ? reject(err) : resolve()));
			})
	};
}
