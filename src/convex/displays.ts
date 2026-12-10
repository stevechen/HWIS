import { mutation, query, type MutationCtx, type QueryCtx } from './_generated/server';
import { v } from 'convex/values';
import type { Doc, Id } from './_generated/dataModel';
import { requireAdminRole } from './auth';
import { migrateLegacySlides } from './shared/slideshow';
import {
	generateRandomHex,
	generateSixDigitCode,
	HEARTBEAT_THROTTLE_MS,
	isValidPairingCode,
	normalizePairingCode,
	PAIRING_CODE_TTL_MS,
	sha256Hex
} from './shared/display_pairing';

type DisplayCtx = QueryCtx | MutationCtx;

/**
 * Verifies a plaintext display token against the hashed active display registry.
 * Free-Quota Impact: 1 indexed lookup on `displays.by_tokenHash`.
 */
export async function verifyActiveDisplayToken(
	ctx: DisplayCtx,
	displayToken?: string
): Promise<Doc<'displays'> | null> {
	const trimmed = displayToken?.trim();
	if (!trimmed) return null;
	const tokenHash = await sha256Hex(trimmed);
	const display = await ctx.db
		.query('displays')
		.withIndex('by_tokenHash', (q) => q.eq('tokenHash', tokenHash))
		.first();
	if (!display || display.status !== 'active' || !display.tokenHash) {
		return null;
	}
	return display;
}

async function upsertDisplayHeartbeat(ctx: MutationCtx, displayId: Id<'displays'>, now: number) {
	const existing = await ctx.db
		.query('display_heartbeats')
		.withIndex('by_displayId', (q) => q.eq('displayId', displayId))
		.first();
	if (existing) {
		await ctx.db.patch(existing._id, { lastSeenAt: now });
	} else {
		await ctx.db.insert('display_heartbeats', { displayId, lastSeenAt: now });
	}
}

/**
 * Unpaired TV initiates a 6-digit pairing request valid for 10 minutes.
 * Returns a one-time `claimSecret` kept only in the TV's memory until claimed.
 */
export const requestPairing = mutation({
	args: {},
	handler: async (ctx) => {
		const now = Date.now();
		let code = '';
		for (let attempt = 0; attempt < 8; attempt++) {
			const candidate = generateSixDigitCode();
			const existing = await ctx.db
				.query('display_pairing_requests')
				.withIndex('by_code', (q) => q.eq('code', candidate))
				.order('desc')
				.first();
			if (!existing || existing.status !== 'pending' || existing.expiresAt <= now) {
				code = candidate;
				break;
			}
		}
		if (!code) {
			throw new Error('Unable to generate a unique pairing code; please retry.');
		}

		const claimSecret = generateRandomHex(32);
		const claimSecretHash = await sha256Hex(claimSecret);
		const expiresAt = now + PAIRING_CODE_TTL_MS;

		const requestId = await ctx.db.insert('display_pairing_requests', {
			code,
			claimSecretHash,
			status: 'pending',
			createdAt: now,
			expiresAt
		});

		return { requestId, code, claimSecret, expiresAt };
	}
});

/**
 * Waiting TV subscribes to its pairing request status without reading wall clock.
 * Free-Quota Impact: 1 point-get on `display_pairing_requests`.
 */
export const watchPairingStatus = query({
	args: {
		requestId: v.id('display_pairing_requests'),
		claimSecret: v.string()
	},
	handler: async (ctx, args) => {
		const req = await ctx.db.get(args.requestId);
		if (!req) {
			return { status: 'invalid' as const, expiresAt: 0 };
		}
		const secretHash = await sha256Hex(args.claimSecret);
		if (secretHash !== req.claimSecretHash) {
			return { status: 'invalid' as const, expiresAt: 0 };
		}
		return {
			status: req.status,
			expiresAt: req.expiresAt
		};
	}
});

/**
 * Waiting TV exchanges an approved pairing request for a fresh plaintext token once.
 * Only the SHA-256 hash is stored on the `displays` row.
 */
export const claimDisplayToken = mutation({
	args: {
		requestId: v.id('display_pairing_requests'),
		claimSecret: v.string()
	},
	handler: async (ctx, args) => {
		const req = await ctx.db.get(args.requestId);
		if (!req) {
			throw new Error('Pairing request not found');
		}
		const secretHash = await sha256Hex(args.claimSecret);
		if (secretHash !== req.claimSecretHash) {
			throw new Error('Unauthorized pairing claim');
		}
		if (req.status === 'claimed') {
			throw new Error('Pairing request was already claimed');
		}
		if (req.status !== 'approved' || !req.displayId) {
			throw new Error('Pairing request is not approved yet');
		}
		const now = Date.now();
		if (now > req.expiresAt) {
			throw new Error('Pairing request has expired');
		}

		const display = await ctx.db.get(req.displayId);
		if (!display || display.status !== 'active') {
			throw new Error('Display is no longer active');
		}

		const displayToken = generateRandomHex(32);
		const tokenHash = await sha256Hex(displayToken);

		await ctx.db.patch(display._id, { tokenHash });
		await ctx.db.patch(req._id, { status: 'claimed' });
		await upsertDisplayHeartbeat(ctx, display._id, now);

		return {
			displayToken,
			displayId: display._id,
			name: display.name
		};
	}
});

/**
 * Reactive session check for paired HDTVs. Flips immediately to `{ valid: false }`
 * when an admin revokes the display.
 * Free-Quota Impact: 1 indexed lookup on `displays.by_tokenHash`.
 */
export const getSession = query({
	args: {
		displayToken: v.string()
	},
	handler: async (ctx, args) => {
		const display = await verifyActiveDisplayToken(ctx, args.displayToken);
		if (!display) {
			return { valid: false as const };
		}
		return {
			valid: true as const,
			displayId: display._id,
			name: display.name
		};
	}
});

/**
 * Throttled last-seen heartbeat (writes at most once every 5 minutes per screen
 * into the isolated `display_heartbeats` table so `displays` subscribers do not
 * re-run).
 */
export const heartbeat = mutation({
	args: {
		displayToken: v.string()
	},
	handler: async (ctx, args) => {
		const display = await verifyActiveDisplayToken(ctx, args.displayToken);
		if (!display) {
			throw new Error('Unauthorized: Invalid or revoked display token');
		}
		const now = Date.now();
		const existing = await ctx.db
			.query('display_heartbeats')
			.withIndex('by_displayId', (q) => q.eq('displayId', display._id))
			.first();

		if (existing && now - existing.lastSeenAt < HEARTBEAT_THROTTLE_MS) {
			return { updated: false, lastSeenAt: existing.lastSeenAt };
		}

		await upsertDisplayHeartbeat(ctx, display._id, now);
		return { updated: true, lastSeenAt: now };
	}
});

export type AdminDisplaySummary = {
	_id: Id<'displays'>;
	name: string;
	status: 'active' | 'revoked';
	defaultPlaylistId: Id<'slideshow_playlists'> | null;
	createdAt: number;
	revokedAt: number | null;
	lastSeenAt: number | null;
};

/** Admin list of paired displays (never exposes `tokenHash`). */
export const list = query({
	args: {},
	handler: async (ctx): Promise<AdminDisplaySummary[]> => {
		await requireAdminRole(ctx);
		const displays = await ctx.db.query('displays').order('desc').take(100);
		const heartbeats = await Promise.all(
			displays.map((d) =>
				ctx.db
					.query('display_heartbeats')
					.withIndex('by_displayId', (q) => q.eq('displayId', d._id))
					.first()
			)
		);
		return displays.map((d, idx) => ({
			_id: d._id,
			name: d.name,
			status: d.status,
			defaultPlaylistId: d.defaultPlaylistId ?? null,
			createdAt: d.createdAt,
			revokedAt: d.revokedAt ?? null,
			lastSeenAt: heartbeats[idx]?.lastSeenAt ?? null
		}));
	}
});

/**
 * Admin approves a pending 6-digit pairing code and names the screen.
 * Cost: 1 indexed lookup (`display_pairing_requests.by_code`) + 3 writes
 * (`displays` insert, pairing patch, `audit_logs` insert).
 * Uses `requireAdminRole` directly (no non-prod test-token bypass) to keep
 * display pairing strictly gated to real Admin/Super sessions (ADR-0010).
 */
export const approvePairing = mutation({
	args: {
		code: v.string(),
		name: v.string()
	},
	handler: async (ctx, args) => {
		const admin = await requireAdminRole(ctx);
		const normalizedCode = normalizePairingCode(args.code);
		if (!isValidPairingCode(normalizedCode)) {
			throw new Error('Pairing code must be 6 digits');
		}
		const trimmedName = args.name.trim();
		if (!trimmedName) {
			throw new Error('Display name is required');
		}

		const req = await ctx.db
			.query('display_pairing_requests')
			.withIndex('by_code', (q) => q.eq('code', normalizedCode))
			.order('desc')
			.first();
		if (!req) {
			throw new Error('Pairing code not found');
		}
		if (req.status !== 'pending') {
			throw new Error('Pairing code was already used');
		}
		const now = Date.now();
		if (now > req.expiresAt) {
			throw new Error('Pairing code has expired');
		}

		const displayId = await ctx.db.insert('displays', {
			name: trimmedName,
			status: 'active',
			createdAt: now,
			createdBy: admin._id
		});

		await ctx.db.patch(req._id, {
			status: 'approved',
			displayId
		});

		await ctx.db.insert('audit_logs', {
			action: 'pair_display',
			performerId: admin._id,
			targetTable: 'displays',
			targetId: displayId,
			newValue: { name: trimmedName },
			timestamp: now
		});

		return { displayId, name: trimmedName };
	}
});

/**
 * Admin revokes a paired display immediately and records an audit log entry.
 * Cost: 1 point-get (`displays`) + 2 writes (`displays` patch, `audit_logs` insert).
 */
export const revoke = mutation({
	args: {
		displayId: v.id('displays')
	},
	handler: async (ctx, args) => {
		const admin = await requireAdminRole(ctx);
		const display = await ctx.db.get(args.displayId);
		if (!display) {
			throw new Error('Display not found');
		}
		if (display.status === 'revoked') {
			return { revoked: true };
		}
		const now = Date.now();
		await ctx.db.patch(display._id, {
			status: 'revoked',
			revokedAt: now,
			revokedBy: admin._id
		});
		await ctx.db.insert('audit_logs', {
			action: 'revoke_display',
			performerId: admin._id,
			targetTable: 'displays',
			targetId: display._id,
			oldValue: { name: display.name, status: display.status },
			newValue: { name: display.name, status: 'revoked' },
			timestamp: now
		});
		return { revoked: true };
	}
});

/**
 * Assigns a paired active display's Default Active playlist (`null` inherits Global Default).
 * Rejects revoked displays and empty playlists.
 * Cost: 2 point-gets (`displays`, `slideshow_playlists`) + 2 writes (`displays` patch, `audit_logs` insert).
 */
export const setDefaultPlaylist = mutation({
	args: {
		displayId: v.id('displays'),
		playlistId: v.union(v.id('slideshow_playlists'), v.null())
	},
	handler: async (ctx, args) => {
		const admin = await requireAdminRole(ctx);
		const display = await ctx.db.get(args.displayId);
		if (!display) {
			throw new Error('Display not found');
		}
		if (display.status !== 'active') {
			throw new Error('Cannot assign a playlist to a revoked display');
		}

		let targetPlaylistName: string | null = null;
		if (args.playlistId !== null) {
			const playlist = await ctx.db.get(args.playlistId);
			if (!playlist) {
				throw new Error('Playlist not found');
			}
			const slides = migrateLegacySlides(playlist.slides);
			if (slides.length === 0) {
				throw new Error(
					'Cannot assign an empty playlist as a display default. Check at least one item first.'
				);
			}
			targetPlaylistName = playlist.name?.trim() || 'Default Playlist';
		}

		const now = Date.now();
		await ctx.db.patch(display._id, {
			defaultPlaylistId: args.playlistId ?? undefined
		});

		await ctx.db.insert('audit_logs', {
			action: 'set_display_default_playlist',
			performerId: admin._id,
			targetTable: 'displays',
			targetId: display._id,
			oldValue: { defaultPlaylistId: display.defaultPlaylistId ?? null },
			newValue: {
				displayName: display.name,
				defaultPlaylistId: args.playlistId,
				playlistName: targetPlaylistName
			},
			timestamp: now
		});

		return {
			displayId: display._id,
			defaultPlaylistId: args.playlistId
		};
	}
});
