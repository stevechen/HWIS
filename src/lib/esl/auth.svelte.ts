import { getContext, hasContext, setContext } from 'svelte';
import { useQuery } from 'convex-svelte';
import type { FunctionArgs, FunctionReference } from 'convex/server';

export const ESL_AUTH_CONTEXT = 'eslAuth';
export const ESL_ADMIN_AUTH_CONTEXT = 'eslAdminAuth';

export type EslAuthScope = 'staff' | 'admin';

export type EslAuthContext = {
	readonly loaded: boolean;
	readonly allowed: boolean;
};

const OPEN_AUTH: EslAuthContext = { loaded: true, allowed: true };

function contextKey(scope: EslAuthScope): string {
	return scope === 'admin' ? ESL_ADMIN_AUTH_CONTEXT : ESL_AUTH_CONTEXT;
}

export function setEslAuthContext(scope: EslAuthScope, auth: EslAuthContext): void {
	setContext(contextKey(scope), auth);
}

/**
 * Reads the nearest ESL layout auth gate (`eslAuth` or `eslAdminAuth`).
 *
 * When mounted outside an ESL layout (for example in standalone browser
 * component tests), returns an open gate so pages remain directly testable.
 * Under the real layout, signing out flips `loaded`/`allowed` to `false`
 * immediately so every gated Convex subscription switches to `'skip'`.
 */
export function useEslAuth(scope: EslAuthScope = 'staff'): EslAuthContext {
	const key = contextKey(scope);
	if (!hasContext(key)) return OPEN_AUTH;
	return getContext<EslAuthContext>(key);
}

/**
 * Subscribe to an ESL Convex query gated by the ESL layout auth seam.
 *
 * Returns `'skip'` while auth is loading, denied, or signing out so backend
 * queries enforce `requireEslStaff`/`requireEslAdmin` strictly without
 * receiving unauthenticated requests during logout transitions.
 */
export function useEslQuery<Query extends FunctionReference<'query'>>(
	query: Query,
	args: () => FunctionArgs<Query> | 'skip',
	scope: EslAuthScope = 'staff'
) {
	const auth = useEslAuth(scope);
	return useQuery(query, () => (auth.loaded && auth.allowed ? args() : 'skip'));
}
