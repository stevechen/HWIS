import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { BRAWL_ASSETS, BRAWL_ASSET_URL_PREFIX } from '$lib/games/brawl-assets';

export type BrawlAssetContentType = 'image/webp' | 'audio/mpeg';

export type ResolvedBrawlAsset = {
	relativePath: string;
	contentType: BrawlAssetContentType;
};

export type CachedPrivateAsset = {
	bytes: Uint8Array<ArrayBuffer>;
	etag: string;
};

const ROUTE_SEGMENT_PREFIX = 'brawl-arena/';
const URL_STRIP_PREFIX = `${BRAWL_ASSET_URL_PREFIX}/`;

function collectAllowedRelativePaths(): ReadonlySet<string> {
	const urls = [
		BRAWL_ASSETS.brand.logo,
		BRAWL_ASSETS.brand.wordmark,
		...Object.values(BRAWL_ASSETS.mascots),
		BRAWL_ASSETS.backgrounds.board,
		BRAWL_ASSETS.backgrounds.podium,
		...BRAWL_ASSETS.backgrounds.questions,
		...Object.values(BRAWL_ASSETS.backgrounds.miniGames),
		...BRAWL_ASSETS.tileBadges,
		...BRAWL_ASSETS.posters,
		...BRAWL_ASSETS.stones,
		...Object.values(BRAWL_ASSETS.sprites),
		...Object.values(BRAWL_ASSETS.sfx)
	];

	const allowed = new Set<string>();
	for (const url of urls) {
		if (url.startsWith(URL_STRIP_PREFIX)) {
			allowed.add(url.slice(URL_STRIP_PREFIX.length));
		}
	}
	return allowed;
}

export const ALLOWED_BRAWL_ASSET_PATHS: ReadonlySet<string> = collectAllowedRelativePaths();

const assetCache = new Map<string, CachedPrivateAsset>();

export function clearBrawlAssetServerCache(): void {
	assetCache.clear();
}

export function resolveAllowedBrawlAssetPath(routePath: string): ResolvedBrawlAsset | null {
	if (!routePath.startsWith(ROUTE_SEGMENT_PREFIX)) return null;
	if (routePath.includes('..') || routePath.includes('\\') || routePath.includes('\0')) {
		return null;
	}

	const relativePath = routePath.slice(ROUTE_SEGMENT_PREFIX.length);
	if (!ALLOWED_BRAWL_ASSET_PATHS.has(relativePath)) return null;

	if (relativePath.endsWith('.webp')) {
		return { relativePath, contentType: 'image/webp' };
	}
	if (relativePath.endsWith('.mp3')) {
		return { relativePath, contentType: 'audio/mpeg' };
	}
	return null;
}

export async function readPrivateBrawlAsset(relativePath: string): Promise<CachedPrivateAsset> {
	const cached = assetCache.get(relativePath);
	if (cached) return cached;

	// Read from `private/games/brawl-arena/` via `node:fs/promises` (never Vite
	// asset imports, which SvelteKit copies into public `_app/immutable/assets/`).
	// `svelte.config.js` bundles these `.webp`/`.mp3` files into the Vercel
	// serverless `.func` bundle so `process.cwd()` resolves them in dev, tests,
	// and Vercel production alike.
	const raw = await readFile(join(process.cwd(), 'private', 'games', 'brawl-arena', relativePath));
	const bytes = new Uint8Array(raw.byteLength);
	bytes.set(raw);
	const etag = `"${createHash('sha256').update(bytes).digest('hex').slice(0, 16)}"`;
	const entry: CachedPrivateAsset = { bytes, etag };
	assetCache.set(relativePath, entry);
	return entry;
}

export function matchesIfNoneMatch(header: string | null, etag: string): boolean {
	if (!header) return false;
	const normalize = (value: string) => value.trim().replace(/^W\//i, '');
	const target = normalize(etag);
	for (const part of header.split(',')) {
		const token = part.trim();
		if (token === '*' || normalize(token) === target) return true;
	}
	return false;
}

export function parseByteRange(
	rangeHeader: string | null,
	totalLength: number
): { start: number; end: number } | 'unsatisfiable' | null {
	if (!rangeHeader) return null;
	const trimmed = rangeHeader.trim();
	if (!trimmed.toLowerCase().startsWith('bytes=')) return null;
	if (totalLength <= 0) return 'unsatisfiable';

	const spec = trimmed.slice(6).trim();
	// Only single byte ranges are supported.
	if (!spec || spec.includes(',')) return 'unsatisfiable';

	const dashIdx = spec.indexOf('-');
	if (dashIdx === -1) return 'unsatisfiable';

	const startStr = spec.slice(0, dashIdx).trim();
	const endStr = spec.slice(dashIdx + 1).trim();

	if (startStr === '' && endStr === '') return 'unsatisfiable';

	// Suffix range: bytes=-N
	if (startStr === '') {
		if (!/^\d+$/.test(endStr)) return 'unsatisfiable';
		const suffixLength = Number.parseInt(endStr, 10);
		if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) return 'unsatisfiable';
		const start = Math.max(0, totalLength - suffixLength);
		return { start, end: totalLength - 1 };
	}

	if (!/^\d+$/.test(startStr)) return 'unsatisfiable';
	const start = Number.parseInt(startStr, 10);
	if (!Number.isSafeInteger(start) || start < 0 || start >= totalLength) return 'unsatisfiable';

	// Open-ended range: bytes=N-
	if (endStr === '') {
		return { start, end: totalLength - 1 };
	}

	if (!/^\d+$/.test(endStr)) return 'unsatisfiable';
	const parsedEnd = Number.parseInt(endStr, 10);
	if (!Number.isSafeInteger(parsedEnd) || parsedEnd < start) return 'unsatisfiable';

	return { start, end: Math.min(parsedEnd, totalLength - 1) };
}
