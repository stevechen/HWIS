import { describe, it, expect, vi, beforeEach, afterEach } from 'vite-plus/test';
import type { RequestEvent } from '@sveltejs/kit';

const { mockEnv, mockDriveCreate, mockConvexQuery, mockGetConvexUrl } = vi.hoisted(() => ({
	mockEnv: {} as Record<string, string | undefined>,
	mockDriveCreate: vi.fn(),
	mockConvexQuery: vi.fn(),
	mockGetConvexUrl: vi.fn()
}));

vi.mock('$env/dynamic/private', () => ({
	env: mockEnv
}));

vi.mock('googleapis', () => ({
	google: {
		auth: {
			OAuth2: class {
				setCredentials = vi.fn();
			}
		},
		drive: vi.fn(() => ({
			files: {
				create: (...args: unknown[]) => mockDriveCreate(...args)
			}
		}))
	}
}));

vi.mock('@mmailaender/convex-better-auth-svelte/sveltekit', () => ({
	createConvexHttpClient: vi.fn(() => ({
		query: (...args: unknown[]) => mockConvexQuery(...args)
	}))
}));

vi.mock('$lib/server/convex-url', () => ({
	getConvexUrlFromToken: (...args: unknown[]) => mockGetConvexUrl(...args)
}));

import { GET } from '$src/routes/api/cron-backup/+server';

const SAMPLE_BACKUP = {
	exportedAt: '2026-10-01T00:00:00.000Z',
	version: '1',
	students: [{ _id: 's1' }],
	evaluations: [{ _id: 'e1' }, { _id: 'e2' }],
	users: [{ _id: 'u1' }],
	categories: [{ _id: 'c1' }],
	classes: [{ _id: 'cl1' }],
	houseEvents: []
};

function makeEvent(opts?: { authHeader?: string; token?: string }): RequestEvent {
	const headers = new Headers();
	if (opts?.authHeader) headers.set('authorization', opts.authHeader);
	return {
		request: new Request('https://hwis.example/api/cron-backup', { headers }),
		locals: { token: opts?.token }
	} as unknown as RequestEvent;
}

function setProdEnv() {
	mockEnv.BACKUP_DEPLOYMENT = 'prod:hwis-prod';
	mockEnv.GOOGLE_DRIVE_FOLDER_ID = 'folder_prod_123';
	mockEnv.GOOGLE_CLIENT_ID = 'client-id';
	mockEnv.GOOGLE_CLIENT_SECRET = 'client-secret';
	mockEnv.GOOGLE_REFRESH_TOKEN = 'refresh-token';
	mockEnv.CRON_SECRET = 'super-secret-cron';
	mockEnv.CONVEX_URL = 'https://prod.convex.cloud';
}

describe('GET /api/cron-backup', () => {
	const originalFetch = globalThis.fetch;

	beforeEach(() => {
		vi.clearAllMocks();
		for (const key of Object.keys(mockEnv)) delete mockEnv[key];
		mockGetConvexUrl.mockResolvedValue('https://prod.convex.cloud');
		mockDriveCreate.mockResolvedValue({ data: { id: 'drive_file_1' } });
	});

	afterEach(() => {
		globalThis.fetch = originalFetch;
	});

	it('skips Drive upload on unknown or non-prod deployments without touching Convex or Drive', async () => {
		mockEnv.BACKUP_DEPLOYMENT = 'dev:local';
		mockEnv.GOOGLE_DRIVE_FOLDER_ID = 'folder_prod_123';

		const res = await GET(makeEvent({ authHeader: 'Bearer anything' }));
		const body = await res.json();

		expect(res.status).toBe(200);
		expect(body).toMatchObject({ success: false, skipped: true, environment: 'dev' });
		expect(mockDriveCreate).not.toHaveBeenCalled();
		expect(mockConvexQuery).not.toHaveBeenCalled();
	});

	it('returns 500 when Google OAuth credentials are missing in prod', async () => {
		setProdEnv();
		delete mockEnv.GOOGLE_REFRESH_TOKEN;

		const res = await GET(makeEvent({ authHeader: 'Bearer super-secret-cron' }));
		const body = await res.json();

		expect(res.status).toBe(500);
		expect(body).toEqual({ success: false, error: 'Missing Google credentials' });
		expect(mockDriveCreate).not.toHaveBeenCalled();
	});

	it('returns 401 when neither a valid CRON_SECRET nor an admin session is supplied', async () => {
		setProdEnv();

		const res = await GET(makeEvent({ authHeader: 'Bearer wrong-secret' }));
		const body = await res.json();

		expect(res.status).toBe(401);
		expect(body).toEqual({ success: false, error: 'Unauthorized' });
		expect(mockDriveCreate).not.toHaveBeenCalled();
	});

	it('rejects authenticated non-admin users (teachers) with 401', async () => {
		setProdEnv();
		mockConvexQuery.mockResolvedValueOnce({
			user: { role: 'teacher', status: 'active' }
		});

		const res = await GET(makeEvent({ token: 'teacher-jwt' }));
		const body = await res.json();

		expect(res.status).toBe(401);
		expect(body).toEqual({ success: false, error: 'Unauthorized' });
		expect(mockDriveCreate).not.toHaveBeenCalled();
	});

	it('exports via cron endpoint and uploads to Drive when Bearer CRON_SECRET matches', async () => {
		setProdEnv();
		const fetchSpy = vi.fn().mockResolvedValue(
			new Response(JSON.stringify(SAMPLE_BACKUP), {
				status: 200,
				headers: { 'Content-Type': 'application/json' }
			})
		);
		globalThis.fetch = fetchSpy as unknown as typeof fetch;

		const res = await GET(makeEvent({ authHeader: 'Bearer super-secret-cron' }));
		const body = await res.json();

		expect(res.status).toBe(200);
		expect(body.success).toBe(true);
		expect(body.fileId).toBe('drive_file_1');
		expect(body.filename).toMatch(/^backup-prod-\d{4}-\d{2}-\d{2}\.json$/);
		expect(body.stats).toEqual({
			students: 1,
			evaluations: 2,
			users: 1,
			categories: 1,
			classes: 1,
			houseEvents: 0
		});
		expect(fetchSpy).toHaveBeenCalledWith(
			'https://prod.convex.cloud/api/query/backup.js:exportDataForCron',
			expect.objectContaining({
				method: 'POST',
				body: JSON.stringify({ args: { cronSecret: 'super-secret-cron' } })
			})
		);
		expect(mockDriveCreate).toHaveBeenCalledWith(
			expect.objectContaining({
				requestBody: expect.objectContaining({
					name: body.filename,
					parents: ['folder_prod_123']
				})
			})
		);
	});

	it('exports via admin client and uploads to Drive for an authenticated admin session', async () => {
		setProdEnv();
		mockConvexQuery
			.mockResolvedValueOnce({ user: { role: 'admin', status: 'active' } })
			.mockResolvedValueOnce(SAMPLE_BACKUP);

		const res = await GET(makeEvent({ token: 'admin-jwt' }));
		const body = await res.json();

		expect(res.status).toBe(200);
		expect(body.success).toBe(true);
		expect(body.fileId).toBe('drive_file_1');
		expect(mockDriveCreate).toHaveBeenCalledOnce();
	});

	it('returns 500 without uploading when the Convex cron export query fails', async () => {
		setProdEnv();
		globalThis.fetch = vi
			.fn()
			.mockResolvedValue(new Response('Forbidden', { status: 403 })) as unknown as typeof fetch;

		const res = await GET(makeEvent({ authHeader: 'Bearer super-secret-cron' }));
		const body = await res.json();

		expect(res.status).toBe(500);
		expect(body.success).toBe(false);
		expect(body.error).toContain('Convex query failed: 403');
		expect(mockDriveCreate).not.toHaveBeenCalled();
	});
});
