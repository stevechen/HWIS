import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import { requireEslStaff } from '../auth';
import { createCustomMutation, createCustomQuery } from '../functions';
import { isEslAdmin, type Department } from '../shared/authorization';

export type GameAccess = {
	viewer: Doc<'users'>;
	department: Department;
	isModerator: boolean;
};

export type GameQueryCtx = QueryCtx & { user: Doc<'users'>; gameAccess: GameAccess };
export type GameMutationCtx = MutationCtx & { user: Doc<'users'>; gameAccess: GameAccess };

/**
 * Centralized authorization seam for the Review Games module (ADR-0034).
 * Currently ESL-only: wraps `requireEslStaff` and stamps `department: 'esl'`.
 * Opening to International later only requires widening this helper and routing.
 */
export async function requireGameAccess(ctx: QueryCtx | MutationCtx): Promise<GameAccess> {
	const viewer = await requireEslStaff(ctx);
	return {
		viewer,
		department: 'esl',
		isModerator: isEslAdmin(viewer)
	};
}

export const gameQuery = createCustomQuery(async (ctx) => {
	const gameAccess = await requireGameAccess(ctx);
	return { user: gameAccess.viewer, gameAccess };
});

export const gameMutation = createCustomMutation(async (ctx) => {
	const gameAccess = await requireGameAccess(ctx);
	return { user: gameAccess.viewer, gameAccess };
});

export function canReadSet(access: GameAccess, set: Doc<'game_sets'>): boolean {
	if (set.department !== access.department) return false;
	if (set.ownerId === access.viewer._id) return true;
	if (set.visibility === 'shared') return true;
	return access.isModerator;
}

export function canEditSet(access: GameAccess, set: Doc<'game_sets'>): boolean {
	if (set.department !== access.department) return false;
	if (set.ownerId === access.viewer._id) return true;
	return access.isModerator;
}

export async function assertCanReadSet(
	ctx: QueryCtx | MutationCtx,
	access: GameAccess,
	setId: Id<'game_sets'>
): Promise<Doc<'game_sets'>> {
	const set = await ctx.db.get(setId);
	if (!set || set.department !== access.department) {
		throw new Error('Question set not found.');
	}
	if (!canReadSet(access, set)) {
		throw new Error('Forbidden: you do not have access to this question set.');
	}
	return set;
}

export async function assertCanEditSet(
	ctx: QueryCtx | MutationCtx,
	access: GameAccess,
	setId: Id<'game_sets'>
): Promise<Doc<'game_sets'>> {
	const set = await ctx.db.get(setId);
	if (!set || set.department !== access.department) {
		throw new Error('Question set not found.');
	}
	if (!canEditSet(access, set)) {
		throw new Error('Forbidden: only the owner or an ESL admin can modify this question set.');
	}
	return set;
}

export type GameMediaRefKind = 'question' | 'session';

/**
 * Adds reference rows for stored image IDs without duplicating blobs in `_storage`.
 */
export async function attachMediaRefs(
	ctx: MutationCtx,
	storageIds: readonly Id<'_storage'>[],
	refKind: GameMediaRefKind,
	refId: string,
	e2eTag?: string
): Promise<void> {
	const uniqueIds = [...new Set(storageIds)];
	for (const storageId of uniqueIds) {
		await ctx.db.insert('game_media_refs', {
			storageId,
			refKind,
			refId,
			...(e2eTag ? { e2eTag } : {})
		});
	}
}

/**
 * Removes all media references owned by `(refKind, refId)` and deletes any
 * underlying `_storage` blob that now has zero remaining references.
 */
export async function releaseMediaRefsAndSweep(
	ctx: MutationCtx,
	refKind: GameMediaRefKind,
	refId: string
): Promise<void> {
	const refs = await ctx.db
		.query('game_media_refs')
		.withIndex('by_ref', (q) => q.eq('refKind', refKind).eq('refId', refId))
		.collect();

	if (refs.length === 0) return;

	const candidateStorageIds = new Set<Id<'_storage'>>();
	for (const ref of refs) {
		candidateStorageIds.add(ref.storageId);
		await ctx.db.delete(ref._id);
	}

	for (const storageId of candidateStorageIds) {
		const remaining = await ctx.db
			.query('game_media_refs')
			.withIndex('by_storageId', (q) => q.eq('storageId', storageId))
			.first();
		if (!remaining) {
			await ctx.storage.delete(storageId);
		}
	}
}
