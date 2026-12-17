#!/usr/bin/env node
/**
 * HWIS Raspberry Pi Local Media Sync Daemon
 *
 * Zero-external-dependency daemon for Raspberry Pi OS (64-bit) using Node 20+
 * built-in APIs (`node:http`, `node:fs`, `node:crypto`, `fetch`).
 *
 * Environment variables:
 *   HWIS_MANIFEST_URL         Convex HTTP manifest URL (e.g. https://<app>.convex.site/api/display/manifest)
 *   HWIS_DISPLAY_TOKEN        Paired display token (or set HWIS_DISPLAY_TOKEN_FILE)
 *   HWIS_DISPLAY_TOKEN_FILE   Path to 0600 file containing the paired display token
 *   GOOGLE_TV_MEDIA_KEY_FILE  Path to 0600 JSON key for the read-only hwis-tv-media service account
 *   HWIS_ALLOWED_ORIGIN       HWIS web origin for CORS (default: https://hwis.vercel.app)
 *   HWIS_CACHE_DIR            Local media cache directory (default: /var/lib/hwis-media)
 *   HWIS_MEDIA_PORT           Loopback port (default: 8787)
 *   HWIS_POLL_INTERVAL_MS     Manifest poll interval in ms (default: 120000 = 2 minutes)
 *   HWIS_CHROMIUM_BIN         Path to Chromium binary for capturing Web URL slides (auto-detected)
 *   HWIS_CEC_DEVICE           HDMI-CEC device path override (default: auto-detect /dev/cec0 or /dev/cec1)
 */

import { createSign } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createSystemCecController } from './power.ts';
import { createMediaDaemon } from './server.ts';
import { createChromiumScreenshotSession } from './screenshot.ts';

const DRIVE_READONLY_SCOPE = 'https://www.googleapis.com/auth/drive.readonly';
const GOOGLE_TOKEN_URI = 'https://oauth2.googleapis.com/token';

type ServiceAccountKey = {
	client_email: string;
	private_key: string;
	token_uri?: string;
};

function base64Url(input: Buffer | string): string {
	const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
	return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function createDriveTokenProvider(keyFilePath: string): Promise<() => Promise<string>> {
	const raw = await readFile(keyFilePath, 'utf8');
	const parsed = JSON.parse(raw) as Partial<ServiceAccountKey>;
	if (!parsed.client_email || !parsed.private_key) {
		throw new Error(`Invalid Google service account key JSON at ${keyFilePath}`);
	}
	const clientEmail = parsed.client_email;
	const privateKey = parsed.private_key;
	const tokenUri = parsed.token_uri || GOOGLE_TOKEN_URI;

	let cachedToken = '';
	let expiresAt = 0;

	return async () => {
		const nowSec = Math.floor(Date.now() / 1000);
		if (cachedToken && nowSec < expiresAt - 60) {
			return cachedToken;
		}

		const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
		const claimSet = base64Url(
			JSON.stringify({
				iss: clientEmail,
				scope: DRIVE_READONLY_SCOPE,
				aud: tokenUri,
				exp: nowSec + 3600,
				iat: nowSec
			})
		);
		const unsigned = `${header}.${claimSet}`;
		const signer = createSign('RSA-SHA256');
		signer.update(unsigned);
		signer.end();
		const signature = base64Url(signer.sign(privateKey));
		const assertion = `${unsigned}.${signature}`;

		const res = await fetch(tokenUri, {
			method: 'POST',
			headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
			body: new URLSearchParams({
				grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
				assertion
			})
		});
		if (!res.ok) {
			throw new Error(`Google OAuth token exchange failed (HTTP ${res.status})`);
		}
		const data = (await res.json()) as { access_token?: string; expires_in?: number };
		if (!data.access_token) {
			throw new Error('Google OAuth token exchange returned no access_token');
		}
		cachedToken = data.access_token;
		expiresAt = nowSec + (data.expires_in ?? 3600);
		return cachedToken;
	};
}

async function readOptionalDisplayToken(): Promise<string | undefined> {
	const inline = process.env.HWIS_DISPLAY_TOKEN?.trim();
	if (inline) return inline;
	const file = process.env.HWIS_DISPLAY_TOKEN_FILE?.trim();
	if (!file) return undefined;
	try {
		const contents = (await readFile(file, 'utf8')).trim();
		return contents || undefined;
	} catch {
		return undefined;
	}
}

function resolveChromiumBinary(): string | undefined {
	const configured = process.env.HWIS_CHROMIUM_BIN?.trim();
	if (configured && existsSync(configured)) return configured;
	for (const candidate of [
		'/usr/bin/chromium',
		'/usr/bin/chromium-browser',
		'/usr/bin/google-chrome'
	]) {
		if (existsSync(candidate)) return candidate;
	}
	return undefined;
}

async function main() {
	const manifestUrl = process.env.HWIS_MANIFEST_URL?.trim();
	if (!manifestUrl) {
		throw new Error('HWIS_MANIFEST_URL is required');
	}
	const keyFile = process.env.GOOGLE_TV_MEDIA_KEY_FILE?.trim();
	if (!keyFile) {
		throw new Error('GOOGLE_TV_MEDIA_KEY_FILE is required');
	}

	const displayToken = await readOptionalDisplayToken();
	const tokenFilePath = process.env.HWIS_DISPLAY_TOKEN_FILE?.trim() || undefined;
	const allowedOrigin = process.env.HWIS_ALLOWED_ORIGIN?.trim() || 'https://hwis.vercel.app';
	const cacheDir = process.env.HWIS_CACHE_DIR?.trim() || '/var/lib/hwis-media';
	const port = Number.parseInt(process.env.HWIS_MEDIA_PORT?.trim() || '8787', 10);
	const pollIntervalMs = Number.parseInt(process.env.HWIS_POLL_INTERVAL_MS?.trim() || '120000', 10);

	const getDriveAccessToken = await createDriveTokenProvider(keyFile);
	const chromiumBin = resolveChromiumBinary();
	const daemon = await createMediaDaemon({
		cacheDir,
		manifestUrl,
		displayToken,
		tokenFilePath,
		allowedOrigin,
		port,
		getDriveAccessToken,
		cecController: createSystemCecController(),
		...(chromiumBin
			? { createScreenshotSession: () => createChromiumScreenshotSession(chromiumBin) }
			: {})
	});

	console.log(`[hwis-media-daemon] Serving ${cacheDir} on ${daemon.baseUrl}`);

	let syncing = false;
	const runSync = async () => {
		if (syncing) return;
		syncing = true;
		try {
			const stats = await daemon.syncOnce();
			if (stats.downloaded > 0 || stats.pruned > 0) {
				console.log(
					`[hwis-media-daemon] Synced: downloaded=${stats.downloaded}, skipped=${stats.skipped}, pruned=${stats.pruned}`
				);
			}
		} catch (err) {
			console.error(
				'[hwis-media-daemon] Sync failed:',
				err instanceof Error ? err.message : String(err)
			);
		} finally {
			syncing = false;
		}
	};

	await runSync();
	try {
		await daemon.reconcilePowerOnBoot();
	} catch (err) {
		console.error(
			'[hwis-media-daemon] Boot power reconcile failed:',
			err instanceof Error ? err.message : String(err)
		);
	}
	try {
		await daemon.pollPowerStatus({ forceReport: true });
	} catch (err) {
		console.error(
			'[hwis-media-daemon] Initial power status poll failed:',
			err instanceof Error ? err.message : String(err)
		);
	}
	const timer = setInterval(() => void runSync(), Math.max(15_000, pollIntervalMs));
	const powerScheduleTimer = setInterval(() => {
		void daemon.tickPowerSchedule().catch((err) => {
			console.error(
				'[hwis-media-daemon] Power schedule tick failed:',
				err instanceof Error ? err.message : String(err)
			);
		});
	}, 15_000);
	const powerStatusTimer = setInterval(() => {
		void daemon.pollPowerStatus().catch((err) => {
			console.error(
				'[hwis-media-daemon] Power status poll failed:',
				err instanceof Error ? err.message : String(err)
			);
		});
	}, 60_000);

	const shutdown = async () => {
		clearInterval(timer);
		clearInterval(powerScheduleTimer);
		clearInterval(powerStatusTimer);
		await daemon.close();
		process.exit(0);
	};
	process.on('SIGINT', () => void shutdown());
	process.on('SIGTERM', () => void shutdown());
}

void main().catch((err) => {
	console.error('[hwis-media-daemon] Fatal startup error:', err);
	process.exit(1);
});
