import { getFunctionName, type FunctionReference } from 'convex/server';
import { vi } from 'vite-plus/test';

export interface MockQueryResult<T = unknown> {
	data: T | undefined;
	isLoading: boolean;
	error: Error | null;
	isStale?: boolean;
}

export function queryResult<T>(
	data: T | undefined,
	overrides?: { isLoading?: boolean; error?: Error | null; isStale?: boolean }
): MockQueryResult<T> {
	return {
		data,
		isLoading: overrides?.isLoading ?? false,
		error: overrides?.error ?? null,
		isStale: overrides?.isStale ?? false
	};
}

export type QueryResolver = (args: unknown) => MockQueryResult;

/**
 * Dispatches mocked `convex-svelte` `useQuery(reference, args)` calls by the
 * Convex function name (`getFunctionName(reference)`), so tests are never
 * coupled to the call order of queries inside a component.
 */
export function createConvexQueryRouter(
	handlers: Record<string, MockQueryResult | QueryResolver>,
	fallback: MockQueryResult = queryResult(undefined)
) {
	return vi.fn((reference: FunctionReference<'query'>, args?: unknown) => {
		const name = getFunctionName(reference);
		const entry = handlers[name];
		if (!entry) return fallback;
		const resolve = (): MockQueryResult => {
			const resolvedArgs = typeof args === 'function' ? (args as () => unknown)() : args;
			if (resolvedArgs === 'skip') return queryResult(undefined);
			return typeof entry === 'function' ? entry(resolvedArgs) : entry;
		};
		// Expose reactive getters so Svelte `$derived` tracks signals read inside `args()`
		// when a query transitions between `'skip'` and active args after mount.
		return {
			get data() {
				return resolve().data;
			},
			get isLoading() {
				return resolve().isLoading;
			},
			get error() {
				return resolve().error;
			},
			get isStale() {
				return resolve().isStale ?? false;
			}
		};
	});
}
