import { createHash } from 'node:crypto';
import { createConvexHttpClient } from '@mmailaender/convex-better-auth-svelte/sveltekit';
import { api } from '$convex/_generated/api';
import { isActiveEslStaff } from '$convex/shared/authorization';
import { getConvexUrlFromToken } from '$lib/server/convex-url';

const STAFF_AUTH_TTL_MS = 60 * 1000;
const MAX_AUTH_CACHE_ENTRIES = 128;

type CachedAuthDecision = {
	allowed: boolean;
	expiresAt: number;
};

const staffAuthCache = new Map<string, CachedAuthDecision>();
const pendingAuthChecks = new Map<string, Promise<boolean>>();

export function clearEslStaffAuthCache(): void {
	staffAuthCache.clear();
	pendingAuthChecks.clear();
}

export function hashAuthToken(token: string): string {
	return createHash('sha256').update(token).digest('hex');
}

export async function isCachedActiveEslStaff(
	token: string,
	verify: () => Promise<boolean>,
	now = Date.now()
): Promise<boolean> {
	const key = hashAuthToken(token);
	const cached = staffAuthCache.get(key);
	if (cached && cached.expiresAt > now) {
		return cached.allowed;
	}

	const pending = pendingAuthChecks.get(key);
	if (pending) {
		return pending;
	}

	const promise = (async () => {
		try {
			const allowed = await verify();
			if (staffAuthCache.size >= MAX_AUTH_CACHE_ENTRIES) {
				staffAuthCache.clear();
			}
			staffAuthCache.set(key, {
				allowed,
				expiresAt: now + STAFF_AUTH_TTL_MS
			});
			return allowed;
		} finally {
			pendingAuthChecks.delete(key);
		}
	})();

	pendingAuthChecks.set(key, promise);
	return promise;
}

export async function verifyActiveEslStaffToken(
	token: string,
	fallbackConvexUrl?: string
): Promise<boolean> {
	return isCachedActiveEslStaff(token, async () => {
		try {
			const convexUrl = await getConvexUrlFromToken(token, fallbackConvexUrl);
			const client = createConvexHttpClient({ token, convexUrl });
			const profile = await client.query(api.users.profile, {});
			return profile?.user ? isActiveEslStaff(profile.user) : false;
		} catch {
			return false;
		}
	});
}
