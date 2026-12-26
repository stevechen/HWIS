import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';

const { mockEnv, mockConvexQuery, mockGetConvexUrl } = vi.hoisted(() => ({
	mockEnv: {} as Record<string, string | undefined>,
	mockConvexQuery: vi.fn(),
	mockGetConvexUrl: vi.fn()
}));

vi.mock('$env/dynamic/private', () => ({
	env: mockEnv
}));

vi.mock('@mmailaender/convex-better-auth-svelte/sveltekit', () => ({
	createConvexHttpClient: vi.fn(() => ({
		query: (...args: unknown[]) => mockConvexQuery(...args)
	}))
}));

vi.mock('$lib/server/convex-url', () => ({
	getConvexUrlFromToken: (...args: unknown[]) => mockGetConvexUrl(...args)
}));

import {
	clearBrawlAssetServerCache,
	ALLOWED_BRAWL_ASSET_PATHS,
	ALLOWED_ROAD_RUNNER_ASSET_PATHS,
	readPrivateGameAsset,
	type GameAssetTemplateSlug
} from '$lib/server/brawl-arena-assets';
import { clearEslStaffAuthCache } from '$lib/server/esl-staff-auth';
import { GET, HEAD } from '$src/routes/api/esl/game-assets/[...path]/+server';

function makeEvent(
	path: string,
	opts?: { token?: string; headers?: Record<string, string> }
): Parameters<typeof GET>[0] {
	const headers = new Headers(opts?.headers);
	return {
		params: { path },
		request: new Request(`https://hwis.example/api/esl/game-assets/${path}`, { headers }),
		locals: { token: opts?.token }
	} as unknown as Parameters<typeof GET>[0];
}

const ACTIVE_ESL_TEACHER = {
	user: { role: 'teacher', status: 'active', departmentRoles: { esl: 'teacher' } }
};

describe('/api/esl/game-assets/[...path]', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		clearEslStaffAuthCache();
		clearBrawlAssetServerCache();
		mockEnv.CONVEX_URL = 'https://hwis.convex.cloud';
		mockGetConvexUrl.mockResolvedValue('https://hwis.convex.cloud');
		mockConvexQuery.mockResolvedValue(ACTIVE_ESL_TEACHER);
	});

	it('allowlists exactly 106 private Brawl Arena media files', () => {
		expect(ALLOWED_BRAWL_ASSET_PATHS.size).toBe(106);
	});

	it('allowlists exactly 79 private Road Runner media files', () => {
		expect(ALLOWED_ROAD_RUNNER_ASSET_PATHS.size).toBe(79);
	});

	it('returns 401 with no-store when unauthenticated even for invalid paths', async () => {
		const validPathRes = await GET(makeEvent('brawl-arena/brand/logo.webp'));
		expect(validPathRes.status).toBe(401);
		expect(validPathRes.headers.get('cache-control')).toBe('no-store');

		const bogusPathRes = await GET(makeEvent('../package.json'));
		expect(bogusPathRes.status).toBe(401);
		expect(bogusPathRes.headers.get('cache-control')).toBe('no-store');
		expect(mockConvexQuery).not.toHaveBeenCalled();
	});

	it('returns 403 for students, pending users, and non-ESL staff', async () => {
		const cases = [
			{
				token: 'tok-student',
				profile: { user: { role: 'student', status: 'active', enrollmentStatus: 'Enrolled' } }
			},
			{
				token: 'tok-pending',
				profile: {
					user: { role: 'teacher', status: 'pending', departmentRoles: { esl: 'teacher' } }
				}
			},
			{
				token: 'tok-intl',
				profile: {
					user: { role: 'teacher', status: 'active', departmentRoles: { international: 'teacher' } }
				}
			}
		];

		for (const item of cases) {
			mockConvexQuery.mockResolvedValueOnce(item.profile);
			const res = await GET(makeEvent('brawl-arena/brand/logo.webp', { token: item.token }));
			expect(res.status).toBe(403);
			expect(res.headers.get('cache-control')).toBe('no-store');
		}
	});

	it('serves webp and mp3 assets to active ESL teacher, ESL admin, and super with private cache headers', async () => {
		const roles = [
			{
				token: 'tok-esl-teacher',
				profile: ACTIVE_ESL_TEACHER
			},
			{
				token: 'tok-esl-admin',
				profile: { user: { role: 'teacher', status: 'active', departmentRoles: { esl: 'admin' } } }
			},
			{
				token: 'tok-super',
				profile: { user: { role: 'super', status: 'active' } }
			}
		];

		const expectedLogo = readFileSync(
			join(process.cwd(), 'private', 'games', 'brawl-arena', 'brand', 'logo.webp')
		);
		for (const r of roles) {
			mockConvexQuery.mockResolvedValueOnce(r.profile);
			const res = await GET(makeEvent('brawl-arena/brand/logo.webp', { token: r.token }));
			expect(res.status).toBe(200);
			expect(res.headers.get('content-type')).toBe('image/webp');
			expect(res.headers.get('cache-control')).toBe('private, max-age=2592000, immutable');
			expect(res.headers.get('vary')).toBe('Cookie');
			expect(res.headers.get('accept-ranges')).toBe('bytes');
			expect(res.headers.get('etag')).toMatch(/^"[a-f0-9]{16}"$/);
			expect(res.headers.get('x-content-type-options')).toBe('nosniff');
			expect(res.headers.get('cross-origin-resource-policy')).toBe('same-origin');
			expect(res.headers.get('content-length')).toBe(String(expectedLogo.byteLength));
			expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array(expectedLogo));
		}

		const mp3Res = await GET(makeEvent('brawl-arena/sfx/goal.mp3', { token: 'tok-esl-teacher' }));
		expect(mp3Res.status).toBe(200);
		expect(mp3Res.headers.get('content-type')).toBe('audio/mpeg');
		expect((await mp3Res.arrayBuffer()).byteLength).toBeGreaterThan(0);
	});

	it('serves Road Runner webp and mp3 assets to active ESL staff', async () => {
		const expectedMap = readFileSync(
			join(process.cwd(), 'private', 'games', 'road-runner', 'backgrounds', 'map.webp')
		);
		const mapRes = await GET(makeEvent('road-runner/backgrounds/map.webp', { token: 'tok-esl' }));
		expect(mapRes.status).toBe(200);
		expect(mapRes.headers.get('content-type')).toBe('image/webp');
		expect(mapRes.headers.get('cache-control')).toBe('private, max-age=2592000, immutable');
		expect(mapRes.headers.get('etag')).toMatch(/^"[a-f0-9]{16}"$/);
		expect(mapRes.headers.get('content-length')).toBe(String(expectedMap.byteLength));
		expect(new Uint8Array(await mapRes.arrayBuffer())).toEqual(new Uint8Array(expectedMap));

		const expectedMp3 = readFileSync(
			join(process.cwd(), 'private', 'games', 'road-runner', 'sfx', 'meep-meep.mp3')
		);
		const mp3Res = await GET(makeEvent('road-runner/sfx/meep-meep.mp3', { token: 'tok-esl' }));
		expect(mp3Res.status).toBe(200);
		expect(mp3Res.headers.get('content-type')).toBe('audio/mpeg');
		expect(mp3Res.headers.get('content-length')).toBe(String(expectedMp3.byteLength));
		expect(new Uint8Array(await mp3Res.arrayBuffer())).toEqual(new Uint8Array(expectedMp3));
	});

	it('enforces auth first for Road Runner assets (401 unauthenticated, 403 forbidden)', async () => {
		const unauthRes = await GET(makeEvent('road-runner/backgrounds/map.webp'));
		expect(unauthRes.status).toBe(401);
		expect(unauthRes.headers.get('cache-control')).toBe('no-store');
		expect(mockConvexQuery).not.toHaveBeenCalled();

		mockConvexQuery.mockResolvedValueOnce({
			user: { role: 'student', status: 'active', enrollmentStatus: 'Enrolled' }
		});
		const forbiddenRes = await GET(
			makeEvent('road-runner/sfx/meep-meep.mp3', { token: 'tok-student' })
		);
		expect(forbiddenRes.status).toBe(403);
		expect(forbiddenRes.headers.get('cache-control')).toBe('no-store');
	});

	it('rejects disallowed Road Runner paths and traversal with 404', async () => {
		const disallowed = [
			'road-runner/ASSET_SWAP_GUIDE.md',
			'road-runner/backgrounds/../backgrounds/map.webp',
			'road-runner/backgrounds\\map.webp',
			'road-runner/../brawl-arena/brand/logo.webp',
			'road-runner/backgrounds/map.svg',
			'road-runner/backgrounds/missing.webp',
			'road-runner/dice/green-7.webp',
			'road-runner/sfx/road-runner-bgm.wav'
		];

		for (const badPath of disallowed) {
			const res = await GET(makeEvent(badPath, { token: 'tok-esl' }));
			expect(res.status, `Expected 404 for ${badPath}`).toBe(404);
			expect(res.headers.get('cache-control')).toBe('no-store');
		}
	});

	it('readPrivateGameAsset rejects traversal and non-allowlisted files', async () => {
		const badReads: Array<[GameAssetTemplateSlug, string]> = [
			['road-runner', '../brawl-arena/brand/logo.webp'],
			['road-runner', 'backgrounds/../backgrounds/map.webp'],
			['road-runner', 'backgrounds\\map.webp'],
			['road-runner', 'ASSET_SWAP_GUIDE.md'],
			['road-runner', 'backgrounds/map.svg'],
			['brawl-arena', '../road-runner/backgrounds/map.webp']
		];
		for (const [slug, relativePath] of badReads) {
			await expect(readPrivateGameAsset(slug, relativePath)).rejects.toThrow();
		}
	});

	it('caches the ESL staff auth decision per token so Convex profile is queried once', async () => {
		const res1 = await GET(makeEvent('brawl-arena/brand/logo.webp', { token: 'tok-cached' }));
		const res2 = await GET(makeEvent('brawl-arena/brand/wordmark.webp', { token: 'tok-cached' }));
		expect(res1.status).toBe(200);
		expect(res2.status).toBe(200);
		expect(mockConvexQuery).toHaveBeenCalledTimes(1);
	});

	it('rejects path traversal and non-allowlisted files with 404', async () => {
		const disallowed = [
			'../package.json',
			'brawl-arena/ASSET_SWAP_GUIDE.md',
			'brawl-arena/brand/../brand/logo.webp',
			'brawl-arena/brand\\logo.webp',
			'other-game/logo.webp',
			'brawl-arena/brand/logo.svg'
		];

		for (const badPath of disallowed) {
			const res = await GET(makeEvent(badPath, { token: 'tok-esl' }));
			expect(res.status, `Expected 404 for ${badPath}`).toBe(404);
			expect(res.headers.get('cache-control')).toBe('no-store');
		}
	});

	it('supports HTTP Range (206), unsatisfiable Range (416), ETag (304), and HEAD', async () => {
		const goalBytes = readFileSync(
			join(process.cwd(), 'private', 'games', 'brawl-arena', 'sfx', 'goal.mp3')
		);

		const partialRes = await GET(
			makeEvent('brawl-arena/sfx/goal.mp3', {
				token: 'tok-esl',
				headers: { range: 'bytes=0-15' }
			})
		);
		expect(partialRes.status).toBe(206);
		expect(partialRes.headers.get('content-range')).toBe(`bytes 0-15/${goalBytes.byteLength}`);
		expect(partialRes.headers.get('content-length')).toBe('16');
		expect(new Uint8Array(await partialRes.arrayBuffer())).toEqual(
			new Uint8Array(goalBytes.subarray(0, 16))
		);

		const oobRes = await GET(
			makeEvent('brawl-arena/sfx/goal.mp3', {
				token: 'tok-esl',
				headers: { range: 'bytes=999999-1000000' }
			})
		);
		expect(oobRes.status).toBe(416);
		expect(oobRes.headers.get('content-range')).toBe(`bytes */${goalBytes.byteLength}`);

		const headRes = await HEAD(makeEvent('brawl-arena/sfx/goal.mp3', { token: 'tok-esl' }));
		expect(headRes.status).toBe(200);
		expect(headRes.headers.get('content-length')).toBe(String(goalBytes.byteLength));
		expect((await headRes.arrayBuffer()).byteLength).toBe(0);

		const etag = headRes.headers.get('etag');
		expect(etag).toBeTruthy();

		const notModRes = await GET(
			makeEvent('brawl-arena/sfx/goal.mp3', {
				token: 'tok-esl',
				headers: { 'if-none-match': etag as string }
			})
		);
		expect(notModRes.status).toBe(304);
		expect((await notModRes.arrayBuffer()).byteLength).toBe(0);
	});
});
