import { describe, it, expect, afterEach } from 'vite-plus/test';
import { mkdtemp, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createMediaDaemon, type MediaDaemonHandle, type ManifestFile } from './server';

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

		// Let the loopback POST reach the daemon before the in-flight download completes.
		await new Promise((resolve) => setTimeout(resolve, 100));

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
});
