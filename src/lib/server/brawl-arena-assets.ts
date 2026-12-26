import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { BRAWL_ASSETS, BRAWL_ASSET_URL_PREFIX } from '$lib/games/brawl-assets';
import {
	ROAD_RUNNER_ASSET_URL_PREFIX,
	listRoadRunnerAssetUrls
} from '$lib/games/road-runner-assets';

export type BrawlAssetContentType = 'image/webp' | 'audio/mpeg';

export type GameAssetTemplateSlug = 'brawl-arena' | 'road-runner';

export type ResolvedBrawlAsset = {
	relativePath: string;
	contentType: BrawlAssetContentType;
};

export type ResolvedGameAsset = {
	templateSlug: GameAssetTemplateSlug;
	relativePath: string;
	contentType: BrawlAssetContentType;
};

export type CachedPrivateAsset = {
	bytes: Uint8Array<ArrayBuffer>;
	etag: string;
};

function collectAllowedRelativePaths(
	urls: readonly string[],
	urlPrefix: string
): ReadonlySet<string> {
	const stripPrefix = `${urlPrefix}/`;
	const allowed = new Set<string>();
	for (const url of urls) {
		if (url.startsWith(stripPrefix)) {
			allowed.add(url.slice(stripPrefix.length));
		}
	}
	return allowed;
}

function collectBrawlUrls(): string[] {
	return [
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
}

export const ALLOWED_BRAWL_ASSET_PATHS: ReadonlySet<string> = collectAllowedRelativePaths(
	collectBrawlUrls(),
	BRAWL_ASSET_URL_PREFIX
);

export const ALLOWED_ROAD_RUNNER_ASSET_PATHS: ReadonlySet<string> = collectAllowedRelativePaths(
	listRoadRunnerAssetUrls(),
	ROAD_RUNNER_ASSET_URL_PREFIX
);

const GAME_ASSET_ALLOWLISTS: Record<GameAssetTemplateSlug, ReadonlySet<string>> = {
	'brawl-arena': ALLOWED_BRAWL_ASSET_PATHS,
	'road-runner': ALLOWED_ROAD_RUNNER_ASSET_PATHS
};

const GAME_ASSET_TEMPLATE_SLUGS: readonly GameAssetTemplateSlug[] = ['brawl-arena', 'road-runner'];

const assetCache = new Map<string, CachedPrivateAsset>();

export function clearBrawlAssetServerCache(): void {
	assetCache.clear();
}

function hasUnsafeRelativePathChars(value: string): boolean {
	return value.includes('..') || value.includes('\\') || value.includes('\0');
}

function isAllowedAssetExtension(relativePath: string): boolean {
	return relativePath.endsWith('.webp') || relativePath.endsWith('.mp3');
}

function contentTypeFor(relativePath: string): BrawlAssetContentType | null {
	if (relativePath.endsWith('.webp')) return 'image/webp';
	if (relativePath.endsWith('.mp3')) return 'audio/mpeg';
	return null;
}

export function resolveAllowedGameAssetPath(routePath: string): ResolvedGameAsset | null {
	if (hasUnsafeRelativePathChars(routePath)) return null;

	for (const templateSlug of GAME_ASSET_TEMPLATE_SLUGS) {
		const routeSegmentPrefix = `${templateSlug}/`;
		if (!routePath.startsWith(routeSegmentPrefix)) continue;

		const relativePath = routePath.slice(routeSegmentPrefix.length);
		if (!isAllowedAssetExtension(relativePath)) return null;
		if (!GAME_ASSET_ALLOWLISTS[templateSlug].has(relativePath)) return null;

		const contentType = contentTypeFor(relativePath);
		if (!contentType) return null;

		return { templateSlug, relativePath, contentType };
	}

	return null;
}

export function resolveAllowedBrawlAssetPath(routePath: string): ResolvedBrawlAsset | null {
	const resolved = resolveAllowedGameAssetPath(routePath);
	if (!resolved || resolved.templateSlug !== 'brawl-arena') return null;
	return { relativePath: resolved.relativePath, contentType: resolved.contentType };
}

export async function readPrivateGameAsset(
	templateSlug: GameAssetTemplateSlug,
	relativePath: string
): Promise<CachedPrivateAsset> {
	const allowlist: ReadonlySet<string> | undefined = GAME_ASSET_ALLOWLISTS[templateSlug];
	if (
		!allowlist ||
		hasUnsafeRelativePathChars(relativePath) ||
		!isAllowedAssetExtension(relativePath) ||
		!allowlist.has(relativePath)
	) {
		throw new Error(`Disallowed private game asset path: ${templateSlug}/${relativePath}`);
	}

	const cacheKey = `${templateSlug}/${relativePath}`;
	const cached = assetCache.get(cacheKey);
	if (cached) return cached;

	// Read from `private/games/<templateSlug>/` via `node:fs/promises` (never Vite
	// asset imports, which SvelteKit copies into public `_app/immutable/assets/`).
	// `svelte.config.js` bundles these `.webp`/`.mp3` files into the Vercel
	// serverless `.func` bundle so `process.cwd()` resolves them in dev, tests,
	// and Vercel production alike.
	const raw = await readFile(join(process.cwd(), 'private', 'games', templateSlug, relativePath));
	const bytes = new Uint8Array(raw.byteLength);
	bytes.set(raw);
	const etag = `"${createHash('sha256').update(bytes).digest('hex').slice(0, 16)}"`;
	const entry: CachedPrivateAsset = { bytes, etag };
	assetCache.set(cacheKey, entry);
	return entry;
}

export async function readPrivateBrawlAsset(relativePath: string): Promise<CachedPrivateAsset> {
	return readPrivateGameAsset('brawl-arena', relativePath);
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
