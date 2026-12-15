import { action } from './_generated/server';
import { api, internal } from './_generated/api';
import { v } from 'convex/values';
import { canAccessAdminArea, type AccessSubject } from './shared/authorization';
import { isLoopbackHost } from './shared/slideshow';

const HTML_FETCH_TIMEOUT_MS = 8_000;
const IMAGE_FETCH_TIMEOUT_MS = 8_000;
const MAX_HTML_CHARS = 262_144;
const MAX_THUMBNAIL_BYTES = 2 * 1024 * 1024;
const IMAGE_META_KEYS = new Set([
	'og:image',
	'og:image:secure_url',
	'twitter:image',
	'twitter:image:src'
]);

function extractMetaImageUrl(html: string, baseUrl: string): string | null {
	const metaTags = html.match(/<meta\b[^>]*>/gi) ?? [];
	for (const tag of metaTags) {
		const keyMatch = tag.match(/\b(?:property|name)\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
		const key = (keyMatch?.[1] ?? keyMatch?.[2] ?? '').trim().toLowerCase();
		if (!IMAGE_META_KEYS.has(key)) continue;

		const contentMatch = tag.match(/\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
		const rawContent = (contentMatch?.[1] ?? contentMatch?.[2] ?? '')
			.replace(/&amp;/gi, '&')
			.trim();
		if (!rawContent) continue;

		try {
			const resolved = new URL(rawContent, baseUrl);
			if (resolved.protocol !== 'https:' && resolved.protocol !== 'http:') continue;
			if (resolved.username || resolved.password) continue;
			if (isLoopbackHost(resolved.hostname)) continue;
			return resolved.href;
		} catch {
			// Skip invalid image URL and try remaining tags
		}
	}
	return null;
}

/**
 * Best-effort V8 action that fetches Open Graph / Twitter image metadata for a saved
 * `slideshow_urls` entry so the Admin library displays an immediate preview card before
 * the Raspberry Pi 5 uploads a real 1920x1080 Chromium screenshot.
 */
export const fetchMetadataThumbnail = action({
	args: {
		urlId: v.id('slideshow_urls')
	},
	handler: async (ctx, args): Promise<{ updated: boolean }> => {
		const profile = (await ctx.runQuery(api.users.profile, {})) as {
			user: AccessSubject | null;
		};
		if (!profile?.user || !canAccessAdminArea(profile.user)) {
			throw new Error('Forbidden: Admin or super role required');
		}

		const doc = await ctx.runQuery(internal.slideshow.getUrlByIdInternal, {
			urlId: args.urlId
		});
		if (!doc) {
			return { updated: false };
		}
		if (doc.thumbnailSource === 'pi_snapshot' && (doc.thumbnailUpdatedAt ?? 0) >= doc.updatedAt) {
			return { updated: false };
		}

		try {
			const pageRes = await fetch(doc.url, {
				headers: { 'User-Agent': 'Mozilla/5.0 (compatible; HWIS-Preview/1.0)' },
				signal: AbortSignal.timeout(HTML_FETCH_TIMEOUT_MS)
			});
			if (!pageRes.ok) return { updated: false };
			const html = (await pageRes.text()).slice(0, MAX_HTML_CHARS);
			const imageUrl = extractMetaImageUrl(html, pageRes.url || doc.url);
			if (!imageUrl) return { updated: false };

			const imgRes = await fetch(imageUrl, {
				signal: AbortSignal.timeout(IMAGE_FETCH_TIMEOUT_MS)
			});
			if (!imgRes.ok) return { updated: false };
			const contentType = imgRes.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
			if (!contentType || !contentType.startsWith('image/')) {
				return { updated: false };
			}
			const bytes = await imgRes.arrayBuffer();
			if (bytes.byteLength === 0 || bytes.byteLength > MAX_THUMBNAIL_BYTES) {
				return { updated: false };
			}

			const storageId = await ctx.storage.store(new Blob([bytes], { type: contentType }));
			const saved = await ctx.runMutation(internal.slideshow.saveUrlThumbnailInternal, {
				urlId: args.urlId,
				storageId,
				source: 'og_image',
				expectedUpdatedAt: doc.updatedAt
			});
			return { updated: saved.saved };
		} catch {
			return { updated: false };
		}
	}
});
