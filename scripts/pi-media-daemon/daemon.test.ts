import { describe, it, expect, afterEach, vi } from 'vite-plus/test';
import { mkdtemp, rm, readdir, readFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
	createMediaDaemon,
	type MediaDaemonHandle,
	type ManifestFile,
	type ManifestUrl
} from './server';
import { isCapturableShowcaseUrl } from './screenshot';
import {
	createSystemCecController,
	type CecCommandResult,
	type CecController,
	type CecExecFileImpl,
	type CecStatusResult
} from './power';
import {
	DEFAULT_WEEKLY_POWER_SCHEDULE,
	POWER_COMMAND_TTL_MS,
	POWER_DAEMON_VERSION,
	cloneWeeklyPowerSchedule,
	taipeiDateTimeToEpochMs,
	type DisplayPowerCommand,
	type DisplayPowerConfigPayload,
	type ReportedPowerState
} from './power-schedule';

function toUrlString(input: Parameters<typeof fetch>[0]): string {
	if (typeof input === 'string') return input;
	if (input instanceof URL) return input.toString();
	return input.url;
}

describe('Raspberry Pi local media sync daemon (#307)', () => {
	const tempDirs: string[] = [];
	const handles: MediaDaemonHandle[] = [];

	afterEach(async () => {
		while (handles.length > 0) {
			const h = handles.pop();
			if (h) await h.close();
		}
		while (tempDirs.length > 0) {
			const dir = tempDirs.pop();
			if (dir) await rm(dir, { recursive: true, force: true });
		}
	});

	async function makeTempDir(): Promise<string> {
		const dir = await mkdtemp(join(tmpdir(), 'hwis-pi-media-'));
		tempDirs.push(dir);
		return dir;
	}

	it('downloads referenced files once atomically, skips unchanged checksums, serves Range + CORS on 127.0.0.1, and prunes removed files', async () => {
		const cacheDir = await makeTempDir();
		let manifestFiles: ManifestFile[] = [
			{
				driveFileId: 'file_alpha_1234',
				mimeType: 'video/mp4',
				modifiedTime: '2026-12-01T10:00:00Z',
				md5Checksum: 'hash-alpha-v1'
			},
			{
				driveFileId: 'file_beta_5678',
				mimeType: 'image/png',
				modifiedTime: '2026-12-01T10:00:00Z',
				md5Checksum: 'hash-beta-v1'
			}
		];

		const driveDownloads: string[] = [];
		const alphaPayload = Buffer.from('0123456789ABCDEF');
		const betaPayload = Buffer.from('PNG_BYTES_HELLO');

		const fetchStub: typeof fetch = async (input, init) => {
			const url = toUrlString(input);
			if (url === 'https://hwis.convex.site/api/display/manifest') {
				const auth = (init?.headers as Record<string, string>)?.Authorization;
				if (auth !== 'Bearer tv-display-token') {
					return new Response('Unauthorized', { status: 401 });
				}
				return new Response(JSON.stringify({ updatedAt: 1, files: manifestFiles }), {
					status: 200,
					headers: { 'Content-Type': 'application/json' }
				});
			}
			if (url.includes('file_alpha_1234')) {
				driveDownloads.push('file_alpha_1234');
				return new Response(alphaPayload, { status: 200 });
			}
			if (url.includes('file_beta_5678')) {
				driveDownloads.push('file_beta_5678');
				return new Response(betaPayload, { status: 200 });
			}
			return new Response('Not found', { status: 404 });
		};

		const daemon = await createMediaDaemon({
			cacheDir,
			manifestUrl: 'https://hwis.convex.site/api/display/manifest',
			displayToken: 'tv-display-token',
			allowedOrigin: 'https://hwis.vercel.app',
			port: 0,
			getDriveAccessToken: async () => 'drive-access-token',
			fetchImpl: fetchStub
		});
		handles.push(daemon);

		expect(daemon.host).toBe('127.0.0.1');

		// 1. Initial sync downloads both files once
		const firstSync = await daemon.syncOnce();
		expect(firstSync).toEqual({ downloaded: 2, skipped: 0, pruned: 0, failed: 0 });
		expect(driveDownloads).toEqual(['file_alpha_1234', 'file_beta_5678']);

		// 2. Second sync with identical checksums performs zero Drive downloads
		const secondSync = await daemon.syncOnce();
		expect(secondSync).toEqual({ downloaded: 0, skipped: 2, pruned: 0, failed: 0 });
		expect(driveDownloads).toHaveLength(2);

		// 3. Full GET includes Content-Type, Accept-Ranges, and restricted CORS
		const fullRes = await fetch(`${daemon.baseUrl}/media/file_alpha_1234`);
		expect(fullRes.status).toBe(200);
		expect(fullRes.headers.get('content-type')).toBe('video/mp4');
		expect(fullRes.headers.get('accept-ranges')).toBe('bytes');
		expect(fullRes.headers.get('access-control-allow-origin')).toBe('https://hwis.vercel.app');
		expect(Buffer.from(await fullRes.arrayBuffer()).toString()).toBe('0123456789ABCDEF');

		// 4. Range GET returns 206 Partial Content with exact byte slice
		const rangeRes = await fetch(`${daemon.baseUrl}/media/file_alpha_1234`, {
			headers: { Range: 'bytes=4-9' }
		});
		expect(rangeRes.status).toBe(206);
		expect(rangeRes.headers.get('content-range')).toBe('bytes 4-9/16');
		expect(rangeRes.headers.get('content-length')).toBe('6');
		expect(await rangeRes.text()).toBe('456789');

		// 5. Out-of-bounds range returns 416
		const badRangeRes = await fetch(`${daemon.baseUrl}/media/file_alpha_1234`, {
			headers: { Range: 'bytes=999-1000' }
		});
		expect(badRangeRes.status).toBe(416);

		// 6. Missing file returns 404; path traversal returns 400
		const missingRes = await fetch(`${daemon.baseUrl}/media/nonexistent_9999`);
		expect(missingRes.status).toBe(404);
		const traversalRes = await fetch(`${daemon.baseUrl}/media/..%2Fetc%2Fpasswd`);
		expect(traversalRes.status).toBe(400);

		// 7. Removing beta from manifest prunes it from disk
		manifestFiles = [manifestFiles[0]];
		const thirdSync = await daemon.syncOnce();
		expect(thirdSync).toEqual({ downloaded: 0, skipped: 1, pruned: 1, failed: 0 });

		const prunedRes = await fetch(`${daemon.baseUrl}/media/file_beta_5678`);
		expect(prunedRes.status).toBe(404);
		const entries = await readdir(cacheDir);
		expect(entries).not.toContain('file_beta_5678');
	});

	it('returns HTTP 503 with Retry-After while a file is actively downloading', async () => {
		const cacheDir = await makeTempDir();
		let releaseDownload!: () => void;
		const downloadGate = new Promise<void>((resolve) => {
			releaseDownload = resolve;
		});
		let downloadStarted!: () => void;
		const startedPromise = new Promise<void>((resolve) => {
			downloadStarted = resolve;
		});

		const fetchStub: typeof fetch = async (input) => {
			const url = toUrlString(input);
			if (url.endsWith('/manifest')) {
				return new Response(
					JSON.stringify({
						updatedAt: 1,
						files: [
							{
								driveFileId: 'slow_video_1234',
								mimeType: 'video/mp4',
								modifiedTime: '2026-12-01T10:00:00Z',
								md5Checksum: 'slow-1'
							}
						]
					}),
					{ status: 200, headers: { 'Content-Type': 'application/json' } }
				);
			}
			downloadStarted();
			await downloadGate;
			return new Response(Buffer.from('VIDEO_DATA'), { status: 200 });
		};

		const daemon = await createMediaDaemon({
			cacheDir,
			manifestUrl: 'https://hwis.convex.site/api/display/manifest',
			displayToken: 'token',
			allowedOrigin: 'https://hwis.vercel.app',
			port: 0,
			getDriveAccessToken: async () => 'drive-token',
			fetchImpl: fetchStub
		});
		handles.push(daemon);

		const syncPromise = daemon.syncOnce();
		await startedPromise;

		const inFlightRes = await fetch(`${daemon.baseUrl}/media/slow_video_1234`);
		expect(inFlightRes.status).toBe(503);
		expect(inFlightRes.headers.get('retry-after')).toBeTruthy();

		releaseDownload();
		await syncPromise;

		const readyRes = await fetch(`${daemon.baseUrl}/media/slow_video_1234`);
		expect(readyRes.status).toBe(200);
		expect(await readyRes.text()).toBe('VIDEO_DATA');
	});

	it('accepts a paired display token over loopback POST /token and clears it on DELETE /token', async () => {
		const cacheDir = await makeTempDir();
		let seenAuth = '';
		const fetchStub: typeof fetch = async (input, init) => {
			const url = toUrlString(input);
			if (url.endsWith('/manifest')) {
				seenAuth = (init?.headers as Record<string, string>)?.Authorization ?? '';
				return new Response(JSON.stringify({ updatedAt: 1, files: [] }), {
					status: 200,
					headers: { 'Content-Type': 'application/json' }
				});
			}
			return new Response('Not found', { status: 404 });
		};

		const daemon = await createMediaDaemon({
			cacheDir,
			manifestUrl: 'https://hwis.convex.site/api/display/manifest',
			allowedOrigin: 'https://hwis.vercel.app',
			port: 0,
			getDriveAccessToken: async () => 'drive-token',
			fetchImpl: fetchStub
		});
		handles.push(daemon);

		// Starts unpaired
		const healthBefore = (await (await fetch(`${daemon.baseUrl}/health`)).json()) as {
			paired: boolean;
		};
		expect(healthBefore.paired).toBe(false);

		// Reject wrong Origin and non-JSON Content-Type on POST /token
		const evilOriginRes = await fetch(`${daemon.baseUrl}/token`, {
			method: 'POST',
			headers: {
				Origin: 'https://evil.example',
				'Content-Type': 'application/json'
			},
			body: JSON.stringify({ displayToken: 'evil-token-1234567890' })
		});
		expect(evilOriginRes.status).toBe(403);

		const plainTextRes = await fetch(`${daemon.baseUrl}/token`, {
			method: 'POST',
			headers: {
				Origin: 'https://hwis.vercel.app',
				'Content-Type': 'text/plain'
			},
			body: JSON.stringify({ displayToken: 'plain-token-1234567890' })
		});
		expect(plainTextRes.status).toBe(415);

		// Browser pushes newly paired displayToken over loopback
		const postRes = await fetch(`${daemon.baseUrl}/token`, {
			method: 'POST',
			headers: {
				Origin: 'https://hwis.vercel.app',
				'Content-Type': 'application/json'
			},
			body: JSON.stringify({ displayToken: 'paired-token-abcdef123456' })
		});
		expect(postRes.status).toBe(200);

		await daemon.syncOnce();
		expect(seenAuth).toBe('Bearer paired-token-abcdef123456');

		// Revocation clears the token
		const delRes = await fetch(`${daemon.baseUrl}/token`, {
			method: 'DELETE',
			headers: { Origin: 'https://hwis.vercel.app' }
		});
		expect(delRes.status).toBe(200);
		const healthAfter = (await (await fetch(`${daemon.baseUrl}/health`)).json()) as {
			paired: boolean;
		};
		expect(healthAfter.paired).toBe(false);
	});

	it('continues downloading remaining files and pruning when one Drive file returns 404', async () => {
		const cacheDir = await makeTempDir();
		let manifestFiles: ManifestFile[] = [
			{
				driveFileId: 'stale_file_1111',
				mimeType: 'image/png',
				modifiedTime: '2026-12-01T08:00:00Z',
				md5Checksum: 'stale-1'
			}
		];

		const fetchStub: typeof fetch = async (input) => {
			const url = toUrlString(input);
			if (url.endsWith('/manifest')) {
				return new Response(JSON.stringify({ updatedAt: 1, files: manifestFiles }), {
					status: 200,
					headers: { 'Content-Type': 'application/json' }
				});
			}
			if (url.includes('missing_file_2222')) {
				return new Response('Not Found', { status: 404 });
			}
			return new Response(Buffer.from('OK_BYTES'), { status: 200 });
		};

		const daemon = await createMediaDaemon({
			cacheDir,
			manifestUrl: 'https://hwis.convex.site/api/display/manifest',
			displayToken: 'valid-token',
			allowedOrigin: 'https://hwis.vercel.app',
			port: 0,
			getDriveAccessToken: async () => 'drive-token',
			fetchImpl: fetchStub
		});
		handles.push(daemon);

		await daemon.syncOnce();

		// Replace stale_file_1111 with a missing file + a healthy file
		manifestFiles = [
			{ driveFileId: 'missing_file_2222', mimeType: 'image/png', md5Checksum: 'm1' },
			{ driveFileId: 'healthy_file_3333', mimeType: 'image/png', md5Checksum: 'h1' }
		];

		const stats = await daemon.syncOnce();
		expect(stats).toEqual({ downloaded: 1, skipped: 0, pruned: 1, failed: 1 });

		const healthyRes = await fetch(`${daemon.baseUrl}/media/healthy_file_3333`);
		expect(healthyRes.status).toBe(200);
		const staleRes = await fetch(`${daemon.baseUrl}/media/stale_file_1111`);
		expect(staleRes.status).toBe(404);
	});

	it('immediately downloads newly added manifest files on loopback POST /sync with Origin and JSON guards', async () => {
		const cacheDir = await makeTempDir();
		let manifestFiles: ManifestFile[] = [];

		const fetchStub: typeof fetch = async (input) => {
			const url = toUrlString(input);
			if (url.endsWith('/manifest')) {
				return new Response(JSON.stringify({ updatedAt: 1, files: manifestFiles }), {
					status: 200,
					headers: { 'Content-Type': 'application/json' }
				});
			}
			if (url.includes('sync_added_1234')) {
				return new Response(Buffer.from('SYNCED_BYTES'), { status: 200 });
			}
			return new Response('Not found', { status: 404 });
		};

		const daemon = await createMediaDaemon({
			cacheDir,
			manifestUrl: 'https://hwis.convex.site/api/display/manifest',
			displayToken: 'tv-display-token',
			allowedOrigin: 'https://hwis.vercel.app',
			port: 0,
			getDriveAccessToken: async () => 'drive-token',
			fetchImpl: fetchStub
		});
		handles.push(daemon);

		// Same Origin guard as POST /token
		const evilOriginRes = await fetch(`${daemon.baseUrl}/sync`, {
			method: 'POST',
			headers: {
				Origin: 'https://evil.example',
				'Content-Type': 'application/json'
			},
			body: '{}'
		});
		expect(evilOriginRes.status).toBe(403);

		// Same JSON Content-Type guard as POST /token
		const plainTextRes = await fetch(`${daemon.baseUrl}/sync`, {
			method: 'POST',
			headers: {
				Origin: 'https://hwis.vercel.app',
				'Content-Type': 'text/plain'
			},
			body: '{}'
		});
		expect(plainTextRes.status).toBe(415);

		// Only POST is allowed
		const getRes = await fetch(`${daemon.baseUrl}/sync`);
		expect(getRes.status).toBe(405);

		// A new manifest file is downloaded immediately instead of waiting for the poll interval
		manifestFiles = [
			{ driveFileId: 'sync_added_1234', mimeType: 'image/png', md5Checksum: 'sync-1' }
		];
		const syncRes = await fetch(`${daemon.baseUrl}/sync`, {
			method: 'POST',
			headers: {
				Origin: 'https://hwis.vercel.app',
				'Content-Type': 'application/json'
			},
			body: '{}'
		});
		expect(syncRes.status).toBe(200);
		expect(await syncRes.json()).toEqual({
			ok: true,
			downloaded: 1,
			skipped: 0,
			pruned: 0,
			failed: 0
		});

		const mediaRes = await fetch(`${daemon.baseUrl}/media/sync_added_1234`);
		expect(mediaRes.status).toBe(200);
		expect(await mediaRes.text()).toBe('SYNCED_BYTES');
	});

	it('runs one trailing follow-up pass when a POST /sync arrives while a download is in flight', async () => {
		const cacheDir = await makeTempDir();
		let manifestFiles: ManifestFile[] = [
			{ driveFileId: 'sync_file_a_1111', mimeType: 'image/png', md5Checksum: 'a1' }
		];

		let releaseFirstDownload!: () => void;
		const downloadGate = new Promise<void>((resolve) => {
			releaseFirstDownload = resolve;
		});
		let firstDownloadStarted!: () => void;
		const firstDownloadStartedPromise = new Promise<void>((resolve) => {
			firstDownloadStarted = resolve;
		});

		const fetchStub: typeof fetch = async (input) => {
			const url = toUrlString(input);
			if (url.endsWith('/manifest')) {
				return new Response(JSON.stringify({ updatedAt: 1, files: manifestFiles }), {
					status: 200,
					headers: { 'Content-Type': 'application/json' }
				});
			}
			if (url.includes('sync_file_a_1111')) {
				firstDownloadStarted();
				await downloadGate;
				return new Response(Buffer.from('FILE_A_BYTES'), { status: 200 });
			}
			if (url.includes('sync_file_b_2222')) {
				return new Response(Buffer.from('FILE_B_BYTES'), { status: 200 });
			}
			return new Response('Not found', { status: 404 });
		};

		const daemon = await createMediaDaemon({
			cacheDir,
			manifestUrl: 'https://hwis.convex.site/api/display/manifest',
			displayToken: 'tv-display-token',
			allowedOrigin: 'https://hwis.vercel.app',
			port: 0,
			getDriveAccessToken: async () => 'drive-token',
			fetchImpl: fetchStub
		});
		handles.push(daemon);

		const initialSync = daemon.syncOnce();
		await firstDownloadStartedPromise;

		// The daemon is mid-download when the display saves a playlist and asks for an immediate sync.
		const postPromise = fetch(`${daemon.baseUrl}/sync`, {
			method: 'POST',
			headers: {
				Origin: 'https://hwis.vercel.app',
				'Content-Type': 'application/json'
			},
			body: '{}'
		});

		// Wait until the loopback POST queues a trailing sync before the in-flight download completes.
		await vi.waitFor(() => expect(daemon.hasPendingSync()).toBe(true));

		manifestFiles = [
			...manifestFiles,
			{ driveFileId: 'sync_file_b_2222', mimeType: 'image/png', md5Checksum: 'b1' }
		];
		releaseFirstDownload();

		const [initialStats, postRes] = await Promise.all([initialSync, postPromise]);
		const expectedStats = { downloaded: 2, skipped: 1, pruned: 0, failed: 0 };
		expect(initialStats).toEqual(expectedStats);
		expect(postRes.status).toBe(200);
		expect(await postRes.json()).toEqual({ ok: true, ...expectedStats });

		const fileBRes = await fetch(`${daemon.baseUrl}/media/sync_file_b_2222`);
		expect(fileBRes.status).toBe(200);
		expect(await fileBRes.text()).toBe('FILE_B_BYTES');
	});

	it('grants Private Network Access preflight only for the normalized allowedOrigin', async () => {
		const cacheDir = await makeTempDir();
		const daemon = await createMediaDaemon({
			cacheDir,
			manifestUrl: 'https://hwis.convex.site/api/display/manifest',
			allowedOrigin: 'https://hwis.vercel.app/',
			port: 0,
			getDriveAccessToken: async () => 'drive-token',
			fetchImpl: async () => new Response('Not found', { status: 404 })
		});
		handles.push(daemon);

		for (const path of ['/token', '/media/file_alpha_1234']) {
			const allowedRes = await fetch(`${daemon.baseUrl}${path}`, {
				method: 'OPTIONS',
				headers: {
					Origin: 'https://hwis.vercel.app',
					'Access-Control-Request-Private-Network': 'true'
				}
			});
			expect(allowedRes.status).toBe(204);
			expect(allowedRes.headers.get('access-control-allow-origin')).toBe('https://hwis.vercel.app');
			expect(allowedRes.headers.get('access-control-allow-private-network')).toBe('true');
			expect(allowedRes.headers.get('vary')).toContain('Access-Control-Request-Private-Network');
		}

		const untrustedRes = await fetch(`${daemon.baseUrl}/token`, {
			method: 'OPTIONS',
			headers: {
				Origin: 'https://evil.example',
				'Access-Control-Request-Private-Network': 'true'
			}
		});
		expect(untrustedRes.status).toBe(204);
		expect(untrustedRes.headers.get('access-control-allow-private-network')).toBeNull();
	});

	it('captures 1920x1080 Web URL screenshots atomically, serves 503 while capturing, uploads thumbnails, re-captures on updatedAt bump, and prunes removed URLs', async () => {
		const cacheDir = await makeTempDir();
		let releaseFirstCapture!: () => void;
		const captureGate = new Promise<void>((resolve) => {
			releaseFirstCapture = resolve;
		});
		let firstCaptureStarted!: () => void;
		const firstCaptureStartedPromise = new Promise<void>((resolve) => {
			firstCaptureStarted = resolve;
		});

		let manifestUrls: ManifestUrl[] = [
			{
				cacheKey: 'url_coffee_1',
				urlId: 'coffee_1',
				url: 'https://newtonespresso.co.nz/',
				updatedAt: 1000,
				needsThumbnail: true
			},
			{
				cacheKey: 'url_slang_2',
				urlId: 'slang_2',
				url: 'https://greensdictofslang.com/',
				updatedAt: 1000,
				needsThumbnail: false
			}
		];

		const capturedUrls: string[] = [];
		const uploadedThumbnails: Array<{
			urlId: string | null;
			updatedAt: string | null;
			contentType: string | null;
			size: number;
		}> = [];
		let closedSessions = 0;

		const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
		const jpegHeader = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);

		const fetchStub: typeof fetch = async (input, init) => {
			const url = toUrlString(input);
			if (url.endsWith('/api/display/manifest')) {
				return new Response(JSON.stringify({ updatedAt: 1000, files: [], urls: manifestUrls }), {
					status: 200,
					headers: { 'Content-Type': 'application/json' }
				});
			}
			if (url.endsWith('/api/display/url-thumbnail')) {
				const headers = new Headers(init?.headers);
				const raw = init?.body instanceof Uint8Array ? init.body.byteLength : 0;
				uploadedThumbnails.push({
					urlId: headers.get('x-slideshow-url-id'),
					updatedAt: headers.get('x-slideshow-url-updated-at'),
					contentType: headers.get('content-type'),
					size: raw
				});
				return new Response(JSON.stringify({ ok: true, saved: true }), {
					status: 200,
					headers: { 'Content-Type': 'application/json' }
				});
			}
			return new Response('Not found', { status: 404 });
		};

		const daemon = await createMediaDaemon({
			cacheDir,
			manifestUrl: 'https://hwis.convex.site/api/display/manifest',
			displayToken: 'tv-display-token',
			allowedOrigin: 'https://hwis.vercel.app',
			port: 0,
			getDriveAccessToken: async () => 'drive-token',
			createScreenshotSession: () => ({
				capture: async (url) => {
					capturedUrls.push(url);
					if (url === 'https://newtonespresso.co.nz/' && capturedUrls.length === 1) {
						firstCaptureStarted();
						await captureGate;
					}
					if (url.includes('broken')) {
						throw new Error('Navigation failed');
					}
					return {
						png: Buffer.concat([pngHeader, Buffer.from(url)]),
						thumbnailJpeg: Buffer.concat([jpegHeader, Buffer.from(url)])
					};
				},
				close: async () => {
					closedSessions += 1;
				}
			}),
			fetchImpl: fetchStub
		});
		handles.push(daemon);

		// Start first sync and verify 503 while screenshot is in flight
		const syncPromise = daemon.syncOnce();
		await firstCaptureStartedPromise;
		const pendingRes = await fetch(`${daemon.baseUrl}/media/url_coffee_1`);
		expect(pendingRes.status).toBe(503);
		expect(pendingRes.headers.get('retry-after')).toBe('5');

		releaseFirstCapture();
		const firstStats = await syncPromise;
		expect(firstStats).toEqual({ downloaded: 2, skipped: 0, pruned: 0, failed: 0 });
		expect(closedSessions).toBe(1);
		expect(capturedUrls).toEqual([
			'https://newtonespresso.co.nz/',
			'https://greensdictofslang.com/'
		]);
		expect(uploadedThumbnails).toEqual([
			{
				urlId: 'coffee_1',
				updatedAt: '1000',
				contentType: 'image/jpeg',
				size: jpegHeader.length + 'https://newtonespresso.co.nz/'.length
			}
		]);

		// Serve cached PNG via /media/<cacheKey>
		const served = await fetch(`${daemon.baseUrl}/media/url_coffee_1`);
		expect(served.status).toBe(200);
		expect(served.headers.get('content-type')).toBe('image/png');
		expect(Buffer.from(await served.arrayBuffer())).toEqual(
			Buffer.concat([pngHeader, Buffer.from('https://newtonespresso.co.nz/')])
		);

		// Second sync with unchanged updatedAt skips capture & upload
		const secondStats = await daemon.syncOnce();
		expect(secondStats).toEqual({ downloaded: 0, skipped: 2, pruned: 0, failed: 0 });
		expect(capturedUrls).toHaveLength(2);
		expect(uploadedThumbnails).toHaveLength(1);

		// Bump updatedAt on url_coffee_1, remove url_slang_2, add failing URL -> re-captures coffee, prunes slang, isolates failure
		manifestUrls = [
			{
				cacheKey: 'url_coffee_1',
				urlId: 'coffee_1',
				url: 'https://newtonespresso.co.nz/',
				updatedAt: 2000,
				needsThumbnail: true
			},
			{
				cacheKey: 'url_broken_3',
				urlId: 'broken_3',
				url: 'https://broken.example.com/',
				updatedAt: 2000,
				needsThumbnail: true
			}
		];
		const thirdStats = await daemon.syncOnce();
		expect(thirdStats).toEqual({ downloaded: 1, skipped: 0, pruned: 1, failed: 1 });
		expect(closedSessions).toBe(2);

		const prunedRes = await fetch(`${daemon.baseUrl}/media/url_slang_2`);
		expect(prunedRes.status).toBe(404);
		const metaEntries = await readdir(join(cacheDir, '.meta'));
		expect(metaEntries).not.toContain('url_slang_2.json');
		expect(metaEntries).not.toContain('url_slang_2.jpg');

		expect(isCapturableShowcaseUrl('https://newtonespresso.co.nz/')).toBe(true);
		expect(isCapturableShowcaseUrl('http://newtonespresso.co.nz/')).toBe(false);
		expect(isCapturableShowcaseUrl('https://127.0.0.1/test')).toBe(false);
		expect(isCapturableShowcaseUrl('https://192.168.1.10/admin')).toBe(false);
		expect(isCapturableShowcaseUrl('https://localhost./')).toBe(false);
	});
});

type StatusReport = { auth: string | null; body: Record<string, unknown> };

type MockCecController = CecController & {
	calls: Array<'on' | 'off' | 'status'>;
	setPower: (next: ReportedPowerState) => void;
	setAvailable: (next: boolean) => void;
};

function createMockCec(
	options: {
		power?: ReportedPowerState;
		available?: boolean;
		failTurnOn?: string;
		failTurnOff?: string;
		failStatus?: string;
		adapter?: string;
	} = {}
): MockCecController {
	const calls: Array<'on' | 'off' | 'status'> = [];
	let power: ReportedPowerState = options.power ?? 'unknown';
	let available = options.available ?? true;
	const adapter = options.adapter ?? 'mock-cec';
	return {
		calls,
		setPower(next: ReportedPowerState) {
			power = next;
		},
		setAvailable(next: boolean) {
			available = next;
		},
		turnOn: async (): Promise<CecCommandResult> => {
			calls.push('on');
			if (options.failTurnOn) return { ok: false, error: options.failTurnOn };
			power = 'on';
			return { ok: true, adapter };
		},
		turnOff: async (): Promise<CecCommandResult> => {
			calls.push('off');
			if (options.failTurnOff) return { ok: false, error: options.failTurnOff };
			power = 'standby';
			return { ok: true, adapter };
		},
		queryPowerStatus: async (): Promise<CecStatusResult> => {
			calls.push('status');
			if (options.failStatus) {
				return { ok: false, power: 'unknown', cecAvailable: false, error: options.failStatus };
			}
			return { ok: true, power, cecAvailable: available, adapter };
		}
	};
}

function makePowerConfig(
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

function makePowerCommand(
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

function tp(dateStr: string, hhmm: string): number {
	return taipeiDateTimeToEpochMs(dateStr, hhmm);
}

function createFetchStub(getManifest: () => { status?: number; body?: unknown; error?: Error }) {
	const reports: StatusReport[] = [];
	const stub: typeof fetch = async (input, init) => {
		const url = toUrlString(input);
		if (url.endsWith('/api/display/manifest')) {
			const result = getManifest();
			if (result.error) throw result.error;
			return new Response(JSON.stringify(result.body ?? { updatedAt: 1, files: [] }), {
				status: result.status ?? 200,
				headers: { 'Content-Type': 'application/json' }
			});
		}
		if (url.endsWith('/api/display/power-status')) {
			const headers = new Headers(init?.headers);
			const rawBody = typeof init?.body === 'string' ? init.body : '';
			reports.push({
				auth: headers.get('authorization'),
				body: JSON.parse(rawBody) as Record<string, unknown>
			});
			return new Response(JSON.stringify({ ok: true }), {
				status: 200,
				headers: { 'Content-Type': 'application/json' }
			});
		}
		return new Response('Not found', { status: 404 });
	};
	return { stub, reports };
}

async function fileExists(path: string): Promise<boolean> {
	try {
		await stat(path);
		return true;
	} catch {
		return false;
	}
}

describe('Raspberry Pi HDMI-CEC power controller, schedules, and commands (#319)', () => {
	const tempDirs: string[] = [];
	const handles: MediaDaemonHandle[] = [];

	afterEach(async () => {
		while (handles.length > 0) {
			const h = handles.pop();
			if (h) await h.close();
		}
		while (tempDirs.length > 0) {
			const dir = tempDirs.pop();
			if (dir) await rm(dir, { recursive: true, force: true });
		}
	});

	async function makeTempDir(): Promise<string> {
		const dir = await mkdtemp(join(tmpdir(), 'hwis-pi-power-'));
		tempDirs.push(dir);
		return dir;
	}

	it('executes loopback power commands with Origin/JSON guards, dedupes manifest echoes, and handles refresh', async () => {
		const cacheDir = await makeTempDir();
		const t0 = tp('2026-12-14', '09:00');
		const currentNow = t0;
		const mock = createMockCec({ power: 'on' });
		let manifestBody: unknown = { updatedAt: 1, files: [], power: makePowerConfig() };
		const { stub, reports } = createFetchStub(() => ({ body: manifestBody }));

		const daemon = await createMediaDaemon({
			cacheDir,
			manifestUrl: 'https://hwis.convex.site/api/display/manifest',
			displayToken: 'tv-display-token',
			allowedOrigin: 'https://hwis.vercel.app',
			port: 0,
			getDriveAccessToken: async () => 'drive-token',
			fetchImpl: stub,
			cecController: mock,
			now: () => currentNow,
			powerStatusReportIntervalMs: 5 * 60 * 1000
		});
		handles.push(daemon);
		await daemon.syncOnce();
		expect(reports).toHaveLength(0);

		const commandEndpoint = `${daemon.baseUrl}/power/command`;
		const evilOrigin = await fetch(commandEndpoint, {
			method: 'POST',
			headers: { Origin: 'https://evil.example', 'Content-Type': 'application/json' },
			body: JSON.stringify(makePowerCommand('off', t0))
		});
		expect(evilOrigin.status).toBe(403);
		const plainText = await fetch(commandEndpoint, {
			method: 'POST',
			headers: { Origin: 'https://hwis.vercel.app', 'Content-Type': 'text/plain' },
			body: JSON.stringify(makePowerCommand('off', t0))
		});
		expect(plainText.status).toBe(415);
		const getCommand = await fetch(commandEndpoint);
		expect(getCommand.status).toBe(405);

		for (const invalidBody of [
			{ action: 'off', issuedAt: t0, expiresAt: t0 + 1000 },
			{ commandId: '', action: 'off', issuedAt: t0, expiresAt: t0 + 1000 },
			{ commandId: 'bad-action', action: 'toggle', issuedAt: t0, expiresAt: t0 + 1000 },
			{ commandId: 'bad-times', action: 'off', issuedAt: 'x', expiresAt: t0 + 1000 }
		]) {
			const invalidRes = await fetch(commandEndpoint, {
				method: 'POST',
				headers: { Origin: 'https://hwis.vercel.app', 'Content-Type': 'application/json' },
				body: JSON.stringify(invalidBody)
			});
			expect(invalidRes.status).toBe(400);
		}
		expect(mock.calls).toEqual([]);

		const offCmd = makePowerCommand('off', t0, { commandId: 'cmd-off-1' });
		const offRes = await fetch(commandEndpoint, {
			method: 'POST',
			headers: { Origin: 'https://hwis.vercel.app', 'Content-Type': 'application/json' },
			body: JSON.stringify(offCmd)
		});
		expect(offRes.status).toBe(200);
		expect(await offRes.json()).toEqual({
			ok: true,
			deduped: false,
			executed: true,
			status: 'succeeded'
		});
		expect(mock.calls).toEqual(['off']);
		expect(reports).toHaveLength(1);
		expect(reports[0].auth).toBe('Bearer tv-display-token');
		expect(reports[0].body).toMatchObject({
			reportedPower: 'standby',
			cecAvailable: true,
			cecAdapter: 'mock-cec',
			daemonVersion: POWER_DAEMON_VERSION,
			lastCommandId: 'cmd-off-1',
			lastCommandStatus: 'succeeded'
		});

		// The same command echoed by the next manifest sync must not re-run CEC
		manifestBody = {
			updatedAt: 2,
			files: [],
			power: makePowerConfig({
				lastCommand: offCmd,
				lastPowerCommand: {
					commandId: offCmd.commandId,
					action: 'off',
					issuedAt: offCmd.issuedAt,
					expiresAt: offCmd.expiresAt
				}
			})
		};
		await daemon.syncOnce();
		expect(mock.calls).toEqual(['off']);
		expect(reports).toHaveLength(1);

		// A new manifest command executes once
		const onCmd = makePowerCommand('on', t0 + 1000, { commandId: 'cmd-on-2' });
		manifestBody = { updatedAt: 3, files: [], power: makePowerConfig({ lastCommand: onCmd }) };
		await daemon.syncOnce();
		expect(mock.calls).toEqual(['off', 'on']);
		expect(reports).toHaveLength(2);
		expect(reports[1].body).toMatchObject({
			reportedPower: 'on',
			lastCommandId: 'cmd-on-2',
			lastCommandStatus: 'succeeded'
		});

		// Refresh queries CEC without changing lastAppliedDesiredState
		const refreshCmd = makePowerCommand('refresh', t0 + 2000, { commandId: 'cmd-refresh-3' });
		const refreshRes = await fetch(commandEndpoint, {
			method: 'POST',
			headers: { Origin: 'https://hwis.vercel.app', 'Content-Type': 'application/json' },
			body: JSON.stringify(refreshCmd)
		});
		expect(refreshRes.status).toBe(200);
		expect(await refreshRes.json()).toMatchObject({
			ok: true,
			status: 'succeeded',
			executed: true
		});
		expect(mock.calls).toEqual(['off', 'on', 'status']);
		const health = (await (await fetch(`${daemon.baseUrl}/health`)).json()) as Record<
			string,
			unknown
		>;
		expect(health.lastAppliedDesiredState).toBe('on');
		expect(health).toMatchObject({
			cecAvailable: true,
			cecAdapter: 'mock-cec',
			reportedPower: 'on',
			powerScheduleMode: 'inherit',
			daemonVersion: POWER_DAEMON_VERSION
		});
	});

	it('reports failed CEC commands with error details', async () => {
		const cacheDir = await makeTempDir();
		const t0 = tp('2026-12-14', '09:00');
		const mock = createMockCec({ failTurnOff: 'CEC standby failed' });
		const { stub, reports } = createFetchStub(() => ({
			body: { updatedAt: 1, files: [], power: makePowerConfig() }
		}));
		const daemon = await createMediaDaemon({
			cacheDir,
			manifestUrl: 'https://hwis.convex.site/api/display/manifest',
			displayToken: 'tv-display-token',
			allowedOrigin: 'https://hwis.vercel.app',
			port: 0,
			getDriveAccessToken: async () => 'drive-token',
			fetchImpl: stub,
			cecController: mock,
			now: () => t0
		});
		handles.push(daemon);
		await daemon.syncOnce();

		const offCmd = makePowerCommand('off', t0, { commandId: 'cmd-fail-1' });
		const res = await fetch(`${daemon.baseUrl}/power/command`, {
			method: 'POST',
			headers: { Origin: 'https://hwis.vercel.app', 'Content-Type': 'application/json' },
			body: JSON.stringify(offCmd)
		});
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({
			ok: true,
			deduped: false,
			executed: true,
			status: 'failed'
		});
		expect(mock.calls).toEqual(['off']);
		expect(reports).toHaveLength(1);
		expect(reports[0].body).toMatchObject({
			lastCommandId: 'cmd-fail-1',
			lastCommandStatus: 'failed',
			lastCommandError: 'CEC standby failed',
			cecAvailable: false,
			daemonVersion: POWER_DAEMON_VERSION
		});
	});

	it('records timed_out for stale commands and boundary-crossing commands without invoking CEC', async () => {
		const cacheDir = await makeTempDir();
		const t0 = tp('2026-12-14', '09:00');
		let currentNow = t0;
		const mock = createMockCec();
		const staleCmd: DisplayPowerCommand = {
			commandId: 'stale-1',
			action: 'off',
			issuedAt: t0 - 20 * 60 * 1000,
			expiresAt: t0 - 5 * 60 * 1000
		};
		let manifestBody: unknown = {
			updatedAt: 1,
			files: [],
			power: makePowerConfig({ lastCommand: staleCmd })
		};
		const { stub, reports } = createFetchStub(() => ({ body: manifestBody }));

		const daemon = await createMediaDaemon({
			cacheDir,
			manifestUrl: 'https://hwis.convex.site/api/display/manifest',
			displayToken: 'tv-display-token',
			allowedOrigin: 'https://hwis.vercel.app',
			port: 0,
			getDriveAccessToken: async () => 'drive-token',
			fetchImpl: stub,
			cecController: mock,
			now: () => currentNow
		});
		handles.push(daemon);
		await daemon.syncOnce();
		expect(mock.calls).toEqual([]);
		expect(reports).toHaveLength(1);
		expect(reports[0].body).toMatchObject({
			lastCommandId: 'stale-1',
			lastCommandStatus: 'timed_out',
			lastCommandError: 'Timed out (Display offline)',
			cecAvailable: false,
			reportedPower: 'unknown',
			daemonVersion: POWER_DAEMON_VERSION
		});
		await daemon.syncOnce();
		expect(reports).toHaveLength(1);

		// Within the 15-minute TTL, but the scheduled off boundary (17:30) already passed
		currentNow = tp('2026-12-14', '17:31');
		const issuedAt = tp('2026-12-14', '17:20');
		const boundaryCmd = makePowerCommand('off', issuedAt, { commandId: 'boundary-1' });
		manifestBody = {
			updatedAt: 2,
			files: [],
			power: makePowerConfig({ lastCommand: boundaryCmd })
		};
		await daemon.syncOnce();
		expect(mock.calls).toEqual([]);
		expect(reports).toHaveLength(2);
		expect(reports[1].body).toMatchObject({
			lastCommandId: 'boundary-1',
			lastCommandStatus: 'timed_out',
			lastCommandError: 'Timed out (Display offline)'
		});
	});

	it('fires offline schedule transitions while the manifest endpoint is unreachable', async () => {
		const cacheDir = await makeTempDir();
		let currentNow = tp('2026-12-14', '07:25');
		let manifestError: Error | null = null;
		const mock = createMockCec();
		const { stub, reports } = createFetchStub(() => {
			if (manifestError) return { error: manifestError };
			return { body: { updatedAt: 1, files: [], power: makePowerConfig() } };
		});
		const daemon = await createMediaDaemon({
			cacheDir,
			manifestUrl: 'https://hwis.convex.site/api/display/manifest',
			displayToken: 'tv-display-token',
			allowedOrigin: 'https://hwis.vercel.app',
			port: 0,
			getDriveAccessToken: async () => 'drive-token',
			fetchImpl: stub,
			cecController: mock,
			now: () => currentNow
		});
		handles.push(daemon);
		await daemon.syncOnce();

		const earlyTick = await daemon.tickPowerSchedule();
		expect(earlyTick.transitioned).toBe(false);
		expect(mock.calls).toEqual([]);

		currentNow = tp('2026-12-14', '07:31');
		manifestError = new Error('network unreachable');
		const morningTick = await daemon.tickPowerSchedule();
		expect(morningTick).toMatchObject({ transitioned: true, desiredState: 'on' });
		expect(mock.calls).toEqual(['on']);

		await expect(daemon.syncOnce()).rejects.toThrow('network unreachable');
		const health = (await (await fetch(`${daemon.baseUrl}/health`)).json()) as Record<
			string,
			unknown
		>;
		expect(health).toMatchObject({
			reportedPower: 'on',
			lastAppliedDesiredState: 'on',
			powerScheduleMode: 'inherit'
		});

		currentNow = tp('2026-12-14', '17:31');
		const eveningTick = await daemon.tickPowerSchedule();
		expect(eveningTick).toMatchObject({ transitioned: true, desiredState: 'off' });
		expect(mock.calls).toEqual(['on', 'off']);
		expect(reports[reports.length - 1].body).toMatchObject({
			reportedPower: 'standby'
		});
	});

	it('enforces the Friday 18:30 manual override 23:59 safety cutoff', async () => {
		const cacheDir = await makeTempDir();
		const friday1830 = tp('2026-12-18', '18:30');
		let currentNow = friday1830;
		const mock = createMockCec();
		const onCmd = makePowerCommand('on', friday1830, { commandId: 'fri-on-cmd' });
		const { stub, reports } = createFetchStub(() => ({
			body: {
				updatedAt: 1,
				files: [],
				power: makePowerConfig({
					lastCommand: onCmd,
					lastPowerCommand: {
						commandId: onCmd.commandId,
						action: 'on',
						issuedAt: onCmd.issuedAt,
						expiresAt: onCmd.expiresAt
					}
				})
			}
		}));
		const daemon = await createMediaDaemon({
			cacheDir,
			manifestUrl: 'https://hwis.convex.site/api/display/manifest',
			displayToken: 'tv-display-token',
			allowedOrigin: 'https://hwis.vercel.app',
			port: 0,
			getDriveAccessToken: async () => 'drive-token',
			fetchImpl: stub,
			cecController: mock,
			now: () => currentNow
		});
		handles.push(daemon);
		await daemon.syncOnce();
		expect(mock.calls).toEqual(['on']);

		const tickStart = await daemon.tickPowerSchedule();
		expect(tickStart.transitioned).toBe(false);

		currentNow = tp('2026-12-18', '23:58');
		const beforeCutoff = await daemon.tickPowerSchedule();
		expect(beforeCutoff.transitioned).toBe(false);
		expect(mock.calls).toEqual(['on']);

		currentNow = tp('2026-12-18', '23:59');
		const atCutoff = await daemon.tickPowerSchedule();
		expect(atCutoff).toMatchObject({ transitioned: true, desiredState: 'off' });
		expect(mock.calls).toEqual(['on', 'off']);
		expect(reports[reports.length - 1].body).toMatchObject({ reportedPower: 'standby' });
	});

	it('does not prematurely toggle live TV after a mid-day schedule edit', async () => {
		const cacheDir = await makeTempDir();
		let currentNow = tp('2026-12-14', '14:00');
		const mock = createMockCec();
		let manifestBody: unknown = { updatedAt: 1, files: [], power: makePowerConfig() };
		const { stub } = createFetchStub(() => ({ body: manifestBody }));
		const daemon = await createMediaDaemon({
			cacheDir,
			manifestUrl: 'https://hwis.convex.site/api/display/manifest',
			displayToken: 'tv-display-token',
			allowedOrigin: 'https://hwis.vercel.app',
			port: 0,
			getDriveAccessToken: async () => 'drive-token',
			fetchImpl: stub,
			cecController: mock,
			now: () => currentNow
		});
		handles.push(daemon);
		await daemon.syncOnce();
		const boot = await daemon.reconcilePowerOnBoot();
		expect(boot).toMatchObject({ reconciled: true, desiredState: 'on' });
		expect(mock.calls).toEqual(['on']);

		// Admin disables Monday at 14:01; live playback must stay on until the next transition
		const editedAt = tp('2026-12-14', '14:01');
		const editedDays = cloneWeeklyPowerSchedule(DEFAULT_WEEKLY_POWER_SCHEDULE);
		editedDays.mon = { enabled: false, onTime: '07:30', offTime: '17:30' };
		currentNow = editedAt;
		manifestBody = {
			updatedAt: 2,
			files: [],
			power: makePowerConfig({ globalDays: editedDays, scheduleUpdatedAt: editedAt })
		};
		await daemon.syncOnce();

		currentNow = tp('2026-12-14', '14:02');
		const midDayTick = await daemon.tickPowerSchedule();
		expect(midDayTick.transitioned).toBe(false);
		expect(mock.calls).toEqual(['on']);

		currentNow = tp('2026-12-14', '17:31');
		const afterOldBoundary = await daemon.tickPowerSchedule();
		expect(afterOldBoundary.transitioned).toBe(false);
		expect(mock.calls).toEqual(['on']);
		const health = (await (await fetch(`${daemon.baseUrl}/health`)).json()) as Record<
			string,
			unknown
		>;
		expect(health.lastAppliedDesiredState).toBe('on');
	});

	it('catches up a crossed schedule transition when a schedule edit syncs slightly after the boundary', async () => {
		const cacheDir = await makeTempDir();
		let currentNow = tp('2026-12-18', '07:56');
		const mock = createMockCec({ power: 'on' });
		let manifestBody: unknown = {
			updatedAt: 1,
			files: [],
			power: makePowerConfig({ globalEnabled: false, scheduleUpdatedAt: 0 })
		};
		const { stub } = createFetchStub(() => ({ body: manifestBody }));
		const daemon = await createMediaDaemon({
			cacheDir,
			manifestUrl: 'https://hwis.convex.site/api/display/manifest',
			displayToken: 'tv-display-token',
			allowedOrigin: 'https://hwis.vercel.app',
			port: 0,
			getDriveAccessToken: async () => 'drive-token',
			fetchImpl: stub,
			cecController: mock,
			now: () => currentNow
		});
		handles.push(daemon);
		await daemon.syncOnce();
		await daemon.tickPowerSchedule();

		// Local tick advances slightly past 07:58 while the daemon still has the old disabled config.
		currentNow = tp('2026-12-18', '07:58') + 5_000;
		const beforeSync = await daemon.tickPowerSchedule();
		expect(beforeSync.transitioned).toBe(false);
		expect(mock.calls).toEqual([]);

		// Admin saved an 07:58 Friday off window at 07:57; the daemon fetches it at 07:58:10.
		const editedAt = tp('2026-12-18', '07:57');
		const friDays = cloneWeeklyPowerSchedule(DEFAULT_WEEKLY_POWER_SCHEDULE);
		friDays.fri = { enabled: true, onTime: '07:30', offTime: '07:58' };
		currentNow = tp('2026-12-18', '07:58') + 10_000;
		manifestBody = {
			updatedAt: 2,
			files: [],
			power: makePowerConfig({
				globalEnabled: true,
				globalDays: friDays,
				scheduleUpdatedAt: editedAt
			})
		};
		await daemon.syncOnce();

		const catchUp = await daemon.tickPowerSchedule();
		expect(catchUp).toMatchObject({ transitioned: true, desiredState: 'off', ok: true });
		expect(mock.calls).toEqual(['off']);
	});

	it('persists power state across restarts, dedupes commands after restart, and reconciles on boot', async () => {
		const cacheDir = await makeTempDir();
		const t0 = tp('2026-12-14', '09:00');
		let currentNow = t0;
		const mock1 = createMockCec();
		const onCmd = makePowerCommand('on', t0, { commandId: 'persist-cmd-1' });
		const manifestBody = {
			updatedAt: 1,
			files: [],
			power: makePowerConfig({ lastCommand: onCmd })
		};
		const { stub: stub1 } = createFetchStub(() => ({ body: manifestBody }));
		const daemon1 = await createMediaDaemon({
			cacheDir,
			manifestUrl: 'https://hwis.convex.site/api/display/manifest',
			displayToken: 'tv-display-token',
			allowedOrigin: 'https://hwis.vercel.app',
			port: 0,
			getDriveAccessToken: async () => 'drive-token',
			fetchImpl: stub1,
			cecController: mock1,
			now: () => currentNow
		});
		await daemon1.syncOnce();
		expect(mock1.calls).toEqual(['on']);
		const persistedPath = join(cacheDir, '.power-state.json');
		expect(await fileExists(persistedPath)).toBe(true);
		const persisted = JSON.parse(await readFile(persistedPath, 'utf8')) as {
			lastExecutedCommandId?: string;
			lastCommandStatus?: string;
			lastAppliedDesiredState?: string;
			config?: DisplayPowerConfigPayload | null;
		};
		expect(persisted.lastExecutedCommandId).toBe('persist-cmd-1');
		expect(persisted.lastCommandStatus).toBe('succeeded');
		expect(persisted.lastAppliedDesiredState).toBe('on');
		expect(persisted.config?.scheduleMode).toBe('inherit');
		await daemon1.close();

		currentNow = tp('2026-12-14', '09:05');
		const mock2 = createMockCec();
		const { stub: stub2 } = createFetchStub(() => ({ body: manifestBody }));
		const daemon2 = await createMediaDaemon({
			cacheDir,
			manifestUrl: 'https://hwis.convex.site/api/display/manifest',
			displayToken: 'tv-display-token',
			allowedOrigin: 'https://hwis.vercel.app',
			port: 0,
			getDriveAccessToken: async () => 'drive-token',
			fetchImpl: stub2,
			cecController: mock2,
			now: () => currentNow
		});
		handles.push(daemon2);

		const boot = await daemon2.reconcilePowerOnBoot();
		expect(boot).toMatchObject({ reconciled: true, desiredState: 'on' });
		expect(mock2.calls).toEqual(['on']);

		await daemon2.syncOnce();
		expect(mock2.calls).toEqual(['on']);
	});

	it('skips boot reconciliation, schedule evaluation, and TTL expiry until the clock is synced (>= 2025)', async () => {
		const cacheDir = await makeTempDir();
		let currentNow = Date.UTC(2024, 5, 1, 0, 0, 0);
		const mock = createMockCec();
		const { stub } = createFetchStub(() => ({
			body: { updatedAt: 1, files: [], power: makePowerConfig() }
		}));
		const daemon = await createMediaDaemon({
			cacheDir,
			manifestUrl: 'https://hwis.convex.site/api/display/manifest',
			displayToken: 'tv-display-token',
			allowedOrigin: 'https://hwis.vercel.app',
			port: 0,
			getDriveAccessToken: async () => 'drive-token',
			fetchImpl: stub,
			cecController: mock,
			now: () => currentNow
		});
		handles.push(daemon);
		await daemon.syncOnce();

		const boot = await daemon.reconcilePowerOnBoot();
		expect(boot).toMatchObject({ reconciled: false });
		const tick = await daemon.tickPowerSchedule();
		expect(tick).toMatchObject({ transitioned: false });
		expect(mock.calls).toEqual([]);

		// An unprimed clock must not mark a command timed_out
		const staleByUnsyncedClock = makePowerCommand('off', currentNow, {
			commandId: 'unsynced-clock-cmd',
			expiresAt: currentNow - 1000
		});
		const res = await fetch(`${daemon.baseUrl}/power/command`, {
			method: 'POST',
			headers: { Origin: 'https://hwis.vercel.app', 'Content-Type': 'application/json' },
			body: JSON.stringify(staleByUnsyncedClock)
		});
		expect(await res.json()).toMatchObject({ ok: true, executed: true, status: 'succeeded' });
		expect(mock.calls).toEqual(['off']);

		currentNow = tp('2026-12-14', '09:00');
		// After NTP syncs the clock >= 2025, the 15s tick retries the deferred boot reconcile
		const recoveredTick = await daemon.tickPowerSchedule();
		expect(recoveredTick).toMatchObject({ transitioned: true, desiredState: 'on' });
		expect(mock.calls).toEqual(['off', 'on']);

		const syncedBoot = await daemon.reconcilePowerOnBoot();
		expect(syncedBoot).toMatchObject({ reconciled: true, desiredState: 'on' });
		expect(mock.calls).toEqual(['off', 'on', 'on']);
	});

	it('reports physical IR remote changes from pollPowerStatus without issuing corrective CEC commands', async () => {
		const cacheDir = await makeTempDir();
		let currentNow = tp('2026-12-14', '10:00');
		const mock = createMockCec({ power: 'on' });
		const { stub, reports } = createFetchStub(() => ({
			body: { updatedAt: 1, files: [], power: makePowerConfig() }
		}));
		const daemon = await createMediaDaemon({
			cacheDir,
			manifestUrl: 'https://hwis.convex.site/api/display/manifest',
			displayToken: 'tv-display-token',
			allowedOrigin: 'https://hwis.vercel.app',
			port: 0,
			getDriveAccessToken: async () => 'drive-token',
			fetchImpl: stub,
			cecController: mock,
			now: () => currentNow,
			powerStatusReportIntervalMs: 5 * 60 * 1000
		});
		handles.push(daemon);
		await daemon.syncOnce();

		const first = await daemon.pollPowerStatus();
		expect(first).toMatchObject({
			reportedPower: 'on',
			cecAvailable: true,
			cecAdapter: 'mock-cec',
			reported: true
		});
		expect(reports).toHaveLength(1);
		expect(reports[0].body).toMatchObject({
			reportedPower: 'on',
			cecAvailable: true,
			daemonVersion: POWER_DAEMON_VERSION
		});

		currentNow += 30_000;
		const unchanged = await daemon.pollPowerStatus();
		expect(unchanged.reported).toBe(false);
		expect(reports).toHaveLength(1);

		// Someone turns the TV off with the physical IR remote
		mock.setPower('standby');
		currentNow += 30_000;
		const remoteOff = await daemon.pollPowerStatus();
		expect(remoteOff).toMatchObject({ reportedPower: 'standby', reported: true });
		expect(reports).toHaveLength(2);
		expect(reports[1].body).toMatchObject({ reportedPower: 'standby' });
		expect(mock.calls).toEqual(['status', 'status', 'status']);

		currentNow += 1000;
		const forcedPoll = await daemon.pollPowerStatus({ forceReport: true });
		expect(forcedPoll).toMatchObject({
			reportedPower: 'standby',
			cecAvailable: true,
			reported: true
		});
		expect(reports).toHaveLength(3);
		expect(mock.calls).toEqual(['status', 'status', 'status', 'status']);
	});

	it('retries status reporting on the next poll when power-status returns non-2xx or rejects', async () => {
		const cacheDir = await makeTempDir();
		let currentNow = tp('2026-12-14', '10:00');
		const mock = createMockCec({ power: 'on' });
		const reports: Record<string, unknown>[] = [];
		let mode: '404' | 'network_error' | 'ok' = '404';
		const fetchStub: typeof fetch = async (input, init) => {
			const url = toUrlString(input);
			if (url.endsWith('/api/display/manifest')) {
				return new Response(JSON.stringify({ updatedAt: 1, files: [], power: makePowerConfig() }), {
					status: 200,
					headers: { 'Content-Type': 'application/json' }
				});
			}
			if (url.endsWith('/api/display/power-status')) {
				if (mode === '404') {
					return new Response('No matching routes found', { status: 404 });
				}
				if (mode === 'network_error') {
					throw new Error('ECONNREFUSED');
				}
				const rawBody = typeof init?.body === 'string' ? init.body : '{}';
				reports.push(JSON.parse(rawBody) as Record<string, unknown>);
				return new Response(JSON.stringify({ ok: true }), {
					status: 200,
					headers: { 'Content-Type': 'application/json' }
				});
			}
			return new Response('Not found', { status: 404 });
		};

		const daemon = await createMediaDaemon({
			cacheDir,
			manifestUrl: 'https://hwis.convex.site/api/display/manifest',
			displayToken: 'tv-display-token',
			allowedOrigin: 'https://hwis.vercel.app',
			port: 0,
			getDriveAccessToken: async () => 'drive-token',
			fetchImpl: fetchStub,
			cecController: mock,
			now: () => currentNow,
			powerStatusReportIntervalMs: 5 * 60 * 1000
		});
		handles.push(daemon);
		await daemon.syncOnce();

		// 404 must return reported: false and must NOT suppress retries for 5 minutes
		const firstAttempt = await daemon.pollPowerStatus();
		expect(firstAttempt.reported).toBe(false);
		expect(reports).toHaveLength(0);

		mode = 'network_error';
		currentNow += 1000;
		const secondAttempt = await daemon.pollPowerStatus();
		expect(secondAttempt.reported).toBe(false);
		expect(reports).toHaveLength(0);

		mode = 'ok';
		currentNow += 1000;
		const recoveredAttempt = await daemon.pollPowerStatus();
		expect(recoveredAttempt.reported).toBe(true);
		expect(reports).toHaveLength(1);
		expect(reports[0]).toMatchObject({
			reportedPower: 'on',
			cecAvailable: true,
			daemonVersion: POWER_DAEMON_VERSION
		});

		// Once a 200 succeeds, normal throttling applies within statusReportIntervalMs
		currentNow += 1000;
		const throttledAttempt = await daemon.pollPowerStatus();
		expect(throttledAttempt.reported).toBe(false);
		expect(reports).toHaveLength(1);
	});

	it('wipes persisted power state and display token on DELETE /token and HTTP 401 responses and stops CEC transitions', async () => {
		const cacheDir = await makeTempDir();
		let currentNow = tp('2026-12-14', '09:00');
		let manifestStatus = 200;
		const mock = createMockCec();
		const { stub } = createFetchStub(() => {
			if (manifestStatus === 401) {
				return { status: 401, body: { error: 'Unauthorized' } };
			}
			return { body: { updatedAt: 1, files: [], power: makePowerConfig() } };
		});
		const tokenFilePath = join(cacheDir, '.display-token');
		const daemon = await createMediaDaemon({
			cacheDir,
			manifestUrl: 'https://hwis.convex.site/api/display/manifest',
			displayToken: 'tv-display-token',
			tokenFilePath,
			allowedOrigin: 'https://hwis.vercel.app',
			port: 0,
			getDriveAccessToken: async () => 'drive-token',
			fetchImpl: stub,
			cecController: mock,
			now: () => currentNow
		});
		handles.push(daemon);
		await daemon.syncOnce();
		const statePath = join(cacheDir, '.power-state.json');
		expect(await fileExists(statePath)).toBe(true);

		const delRes = await fetch(`${daemon.baseUrl}/token`, {
			method: 'DELETE',
			headers: { Origin: 'https://hwis.vercel.app' }
		});
		expect(delRes.status).toBe(200);
		expect(await fileExists(statePath)).toBe(false);
		expect(await fileExists(tokenFilePath)).toBe(false);

		currentNow = tp('2026-12-14', '17:31');
		const tickAfterDelete = await daemon.tickPowerSchedule();
		expect(tickAfterDelete).toMatchObject({ transitioned: false });
		expect(mock.calls).toEqual([]);

		// Re-pair and sync while manifest is healthy
		const pairRes = await fetch(`${daemon.baseUrl}/token`, {
			method: 'POST',
			headers: { Origin: 'https://hwis.vercel.app', 'Content-Type': 'application/json' },
			body: JSON.stringify({ displayToken: 'tv-display-token-abcdef123456' })
		});
		expect(pairRes.status).toBe(200);
		await daemon.syncOnce();
		expect(await fileExists(statePath)).toBe(true);
		expect(await fileExists(tokenFilePath)).toBe(true);

		// A revoked token (HTTP 401) wipes both local power state and .display-token
		manifestStatus = 401;
		await expect(daemon.syncOnce()).rejects.toThrow('Manifest fetch failed (HTTP 401)');
		expect(await fileExists(statePath)).toBe(false);
		expect(await fileExists(tokenFilePath)).toBe(false);
		const healthAfter401 = (await (await fetch(`${daemon.baseUrl}/health`)).json()) as Record<
			string,
			unknown
		>;
		expect(healthAfter401.paired).toBe(false);
		currentNow = tp('2026-12-15', '07:31');
		const tickAfter401 = await daemon.tickPowerSchedule();
		expect(tickAfter401).toMatchObject({ transitioned: false });
		expect(mock.calls).toEqual([]);
	});

	describe('createSystemCecController', () => {
		type ExecCall = { file: string; args: readonly string[]; input?: string };

		function makeExec(
			handler: (
				call: ExecCall
			) => Promise<{ stdout: string; stderr: string }> | { stdout: string; stderr: string }
		) {
			const calls: ExecCall[] = [];
			const impl: CecExecFileImpl = async (file, args, options) => {
				const call: ExecCall = { file, args: [...args], input: options?.input };
				calls.push(call);
				return await handler(call);
			};
			return { impl, calls };
		}

		it('uses cec-ctl with Image View On, physical address, Active Source, standby, and status parsing', async () => {
			let statusOutput = 'pwr-state: on\n';
			const exec = makeExec(({ file, args }) => {
				if (file !== 'cec-ctl') throw new Error(`Unexpected binary ${file}`);
				if (args.includes('--phys-addr')) {
					return { stdout: 'phys-addr: 1.0.0.0\n', stderr: '' };
				}
				if (args.includes('--give-device-power-status')) {
					return { stdout: statusOutput, stderr: '' };
				}
				return { stdout: '', stderr: '' };
			});
			const controller = createSystemCecController({
				cecDevice: '/dev/cec0',
				execFileImpl: exec.impl
			});

			const onRes = await controller.turnOn();
			expect(onRes).toMatchObject({ ok: true, adapter: 'cec-ctl' });
			expect(
				exec.calls.some((call) => call.file === 'cec-ctl' && call.args.includes('--image-view-on'))
			).toBe(true);
			expect(
				exec.calls.some(
					(call) => call.args.includes('--active-source') && call.args.includes('phys-addr=1.0.0.0')
				)
			).toBe(true);

			const offRes = await controller.turnOff();
			expect(offRes).toMatchObject({ ok: true, adapter: 'cec-ctl' });
			expect(
				exec.calls.some((call) => call.args.includes('--standby') && call.args.includes('--to'))
			).toBe(true);

			const onStatus = await controller.queryPowerStatus();
			expect(onStatus).toMatchObject({
				ok: true,
				power: 'on',
				cecAvailable: true,
				adapter: 'cec-ctl'
			});
			statusOutput = 'Power Status: standby\n';
			const standbyStatus = await controller.queryPowerStatus();
			expect(standbyStatus).toMatchObject({ ok: true, power: 'standby', cecAvailable: true });
			statusOutput = 'pwr-state: in-transition-standby-to-on\n';
			const transitionStatus = await controller.queryPowerStatus();
			expect(transitionStatus).toMatchObject({ ok: true, power: 'on', cecAvailable: true });
			statusOutput = 'REPORT_POWER_STATUS (0x90):\n        pwr-state: to-on (0x02)\n';
			expect(await controller.queryPowerStatus()).toMatchObject({
				ok: true,
				power: 'on',
				cecAvailable: true
			});
			statusOutput = 'REPORT_POWER_STATUS (0x90):\n        pwr-state: to-standby (0x03)\n';
			expect(await controller.queryPowerStatus()).toMatchObject({
				ok: true,
				power: 'standby',
				cecAvailable: true
			});
			statusOutput = 'REPORT_POWER_STATUS (0x90):\n        pwr-state: on (0x00)\n';
			expect(await controller.queryPowerStatus()).toMatchObject({
				ok: true,
				power: 'on',
				cecAvailable: true
			});
			statusOutput = 'REPORT_POWER_STATUS (0x90):\n        pwr-state: standby (0x01)\n';
			expect(await controller.queryPowerStatus()).toMatchObject({
				ok: true,
				power: 'standby',
				cecAvailable: true
			});
		});

		it('still succeeds via cec-ctl when Active Source cannot be sent after Image View On', async () => {
			const exec = makeExec(({ file, args }) => {
				if (file !== 'cec-ctl') throw new Error(`Unexpected binary ${file}`);
				if (args.includes('--phys-addr')) throw new Error('phys-addr unavailable');
				if (args.includes('--active-source')) throw new Error('active-source failed');
				return { stdout: '', stderr: '' };
			});
			const controller = createSystemCecController({
				cecDevice: '/dev/cec0',
				execFileImpl: exec.impl
			});
			const res = await controller.turnOn();
			expect(res).toMatchObject({ ok: true, adapter: 'cec-ctl' });
		});

		it('falls back to cec-client with stdin payloads when cec-ctl is unavailable', async () => {
			let powOutput = 'power status: on\n';
			const exec = makeExec(({ file, input }) => {
				if (file === 'cec-ctl') throw new Error('cec-ctl: not found');
				if (file === 'cec-client') {
					if (input === 'pow 0\n') return { stdout: powOutput, stderr: '' };
					return { stdout: '', stderr: '' };
				}
				throw new Error(`Unexpected binary ${file}`);
			});
			const controller = createSystemCecController({
				cecDevice: '/dev/cec0',
				execFileImpl: exec.impl
			});

			const onRes = await controller.turnOn();
			expect(onRes).toMatchObject({ ok: true, adapter: 'cec-client' });
			const clientInputs = exec.calls
				.filter((call) => call.file === 'cec-client')
				.map((call) => call.input);
			expect(clientInputs).toEqual(expect.arrayContaining(['on 0\n', 'as\n']));

			const offRes = await controller.turnOff();
			expect(offRes).toMatchObject({ ok: true, adapter: 'cec-client' });
			expect(
				exec.calls.some((call) => call.file === 'cec-client' && call.input === 'standby 0\n')
			).toBe(true);

			const status = await controller.queryPowerStatus();
			expect(status).toMatchObject({
				ok: true,
				power: 'on',
				cecAvailable: true,
				adapter: 'cec-client'
			});
			expect(
				exec.calls.some((call) => call.file === 'cec-client' && call.input === 'pow 0\n')
			).toBe(true);

			powOutput = 'power status: in transition from standby to on\n';
			expect(await controller.queryPowerStatus()).toMatchObject({
				ok: true,
				power: 'on',
				cecAvailable: true,
				adapter: 'cec-client'
			});

			powOutput = 'power status: in transition from on to standby\n';
			expect(await controller.queryPowerStatus()).toMatchObject({
				ok: true,
				power: 'standby',
				cecAvailable: true,
				adapter: 'cec-client'
			});
		});

		it('reports unavailable CEC gracefully when neither cec-ctl nor cec-client works', async () => {
			const exec = makeExec(({ file }) => {
				throw new Error(`${file}: not found`);
			});
			const controller = createSystemCecController({
				cecDevice: '/dev/cec0',
				execFileImpl: exec.impl
			});

			const onRes = await controller.turnOn();
			expect(onRes.ok).toBe(false);
			expect(onRes.error).toBeTruthy();
			const offRes = await controller.turnOff();
			expect(offRes.ok).toBe(false);
			expect(offRes.error).toBeTruthy();
			const status = await controller.queryPowerStatus();
			expect(status.ok).toBe(false);
			expect(status.power).toBe('unknown');
			expect(status.cecAvailable).toBe(false);
			expect(status.error).toBeTruthy();
		});

		it('serializes concurrent CEC operations behind a single queue', async () => {
			let active = 0;
			let maxActive = 0;
			let calls = 0;
			let signalFirstCallStarted!: () => void;
			const firstCallStarted = new Promise<void>((resolve) => {
				signalFirstCallStarted = resolve;
			});
			let releaseFirstCall!: () => void;
			const firstCallReleased = new Promise<void>((resolve) => {
				releaseFirstCall = resolve;
			});
			const exec: CecExecFileImpl = async (file, args) => {
				if (file !== 'cec-ctl') throw new Error(`Unexpected binary ${file}`);
				calls += 1;
				active += 1;
				maxActive = Math.max(maxActive, active);
				if (calls === 1) {
					signalFirstCallStarted();
					await firstCallReleased;
				}
				active -= 1;
				if (args.includes('--phys-addr')) {
					return { stdout: 'phys-addr: 1.0.0.0\n', stderr: '' };
				}
				if (args.includes('--give-device-power-status')) {
					return { stdout: 'pwr-state: on\n', stderr: '' };
				}
				return { stdout: '', stderr: '' };
			};
			const controller = createSystemCecController({
				cecDevice: '/dev/cec0',
				execFileImpl: exec
			});
			const onPromise = controller.turnOn();
			const statusPromise = controller.queryPowerStatus();
			await firstCallStarted;
			await Promise.resolve();
			expect(active).toBe(1);
			releaseFirstCall();
			const [onRes, statusRes] = await Promise.all([onPromise, statusPromise]);
			expect(onRes.ok).toBe(true);
			expect(statusRes.ok).toBe(true);
			expect(maxActive).toBe(1);
		});

		it('claims --playback before --give-device-power-status and --standby, and recovers when cec-ctl prints unconfigured', async () => {
			let statusChecks = 0;
			const exec = makeExec(({ file, args }) => {
				if (file !== 'cec-ctl') throw new Error(`Unexpected binary ${file}`);
				if (args.includes('--give-device-power-status')) {
					statusChecks += 1;
					if (statusChecks === 1) {
						return {
							stdout: 'Adapter is unconfigured, please configure it first.\n',
							stderr: ''
						};
					}
					return { stdout: 'pwr-state: standby\n', stderr: '' };
				}
				return { stdout: '', stderr: '' };
			});
			const controller = createSystemCecController({
				cecDevice: '/dev/cec0',
				execFileImpl: exec.impl
			});

			const statusRes = await controller.queryPowerStatus();
			expect(statusRes).toMatchObject({
				ok: true,
				power: 'standby',
				cecAvailable: true,
				adapter: 'cec-ctl'
			});
			// Initial --playback + retry --playback after unconfigured output
			expect(exec.calls.filter((call) => call.args.includes('--playback'))).toHaveLength(2);
			expect(exec.calls[0].args).toContain('--playback');

			const offRes = await controller.turnOff();
			expect(offRes).toMatchObject({ ok: true, adapter: 'cec-ctl' });
			expect(exec.calls.some((call) => call.args.includes('--standby'))).toBe(true);
		});

		it('treats exit-0 cec-ctl error output as unavailable instead of reporting success', async () => {
			for (const failureOutput of [
				'Adapter is unconfigured, please configure it first.\n',
				'Tx, Not Acknowledged\n',
				'Physical Address           : f.f.f.f\n',
				'Tx, OK, Rx, Timeout\n'
			]) {
				const exec = makeExec(({ file, args }) => {
					if (file === 'cec-client') throw new Error('cec-client: not found');
					if (args.includes('--playback')) return { stdout: '', stderr: '' };
					return { stdout: failureOutput, stderr: '' };
				});
				const controller = createSystemCecController({
					cecDevice: '/dev/cec0',
					execFileImpl: exec.impl
				});

				const statusRes = await controller.queryPowerStatus();
				expect(statusRes).toMatchObject({
					ok: false,
					power: 'unknown',
					cecAvailable: false
				});
				expect(statusRes.error).toBeTruthy();

				const onRes = await controller.turnOn();
				expect(onRes.ok).toBe(false);
				expect(onRes.error).toBeTruthy();

				const offRes = await controller.turnOff();
				expect(offRes.ok).toBe(false);
				expect(offRes.error).toBeTruthy();
			}
		});

		it('does not invoke cec-client when cec-ctl fails with a TV bus error (NACK, timeout, or FEATURE_ABORT)', async () => {
			for (const busOutput of [
				'Tx, Not Acknowledged\n',
				'Tx, OK, Rx, Timeout\n',
				'Received from TV (0): FEATURE_ABORT (0x00)\n'
			]) {
				const exec = makeExec(({ file, args }) => {
					if (file === 'cec-client') {
						throw new Error('cec-client must not be called on cec-ctl bus errors');
					}
					if (args.includes('--playback')) return { stdout: '', stderr: '' };
					return { stdout: busOutput, stderr: '' };
				});
				const controller = createSystemCecController({
					cecDevice: '/dev/cec0',
					execFileImpl: exec.impl
				});

				const statusRes = await controller.queryPowerStatus();
				expect(statusRes).toMatchObject({ ok: false, power: 'unknown', cecAvailable: false });
				expect(statusRes.error).toBeTruthy();

				const onRes = await controller.turnOn();
				expect(onRes.ok).toBe(false);
				expect(onRes.error).toBeTruthy();

				const offRes = await controller.turnOff();
				expect(offRes.ok).toBe(false);
				expect(offRes.error).toBeTruthy();

				expect(exec.calls.some((call) => call.file === 'cec-client')).toBe(false);
			}
		});
	});
});
