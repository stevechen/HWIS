import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
	CLASSROOM_CHARACTERS,
	CLASSROOM_CHARACTER_ASSET_PREFIX
} from '$convex/shared/esl_classroom_characters';

export type ClassroomAssetContentType = 'model/gltf-binary';

export type ResolvedClassroomAsset = {
	relativePath: string;
	contentType: ClassroomAssetContentType;
};

export type CachedPrivateClassroomAsset = {
	bytes: Uint8Array<ArrayBuffer>;
	etag: string;
};

const URL_STRIP_PREFIX = `${CLASSROOM_CHARACTER_ASSET_PREFIX}/`;

function collectAllowedRelativePaths(): ReadonlySet<string> {
	const allowed = new Set<string>();
	for (const character of CLASSROOM_CHARACTERS) {
		if (character.modelPath?.startsWith(URL_STRIP_PREFIX)) {
			allowed.add(character.modelPath.slice(URL_STRIP_PREFIX.length));
		}
	}
	return allowed;
}

export const ALLOWED_CLASSROOM_ASSET_PATHS: ReadonlySet<string> = collectAllowedRelativePaths();

const assetCache = new Map<string, CachedPrivateClassroomAsset>();

export function clearClassroomAssetServerCache(): void {
	assetCache.clear();
}

export function resolveAllowedClassroomAssetPath(routePath: string): ResolvedClassroomAsset | null {
	if (
		!routePath ||
		routePath.includes('..') ||
		routePath.includes('\\') ||
		routePath.includes('\0')
	) {
		return null;
	}
	if (!ALLOWED_CLASSROOM_ASSET_PATHS.has(routePath)) return null;
	if (!routePath.endsWith('.glb')) return null;
	return { relativePath: routePath, contentType: 'model/gltf-binary' };
}

export async function readPrivateClassroomAsset(
	relativePath: string
): Promise<CachedPrivateClassroomAsset> {
	const cached = assetCache.get(relativePath);
	if (cached) return cached;

	const raw = await readFile(join(process.cwd(), 'private', 'classroom', relativePath));
	const bytes = new Uint8Array(raw.byteLength);
	bytes.set(raw);
	const etag = `"${createHash('sha256').update(bytes).digest('hex').slice(0, 16)}"`;
	const entry: CachedPrivateClassroomAsset = { bytes, etag };
	assetCache.set(relativePath, entry);
	return entry;
}
