import { matchesMultiSearch } from '$convex/shared/evaluation_utils';

export interface PrivateKeyTarget {
	tagName?: string;
	type?: string;
	inputMode?: string;
	isContentEditable?: boolean;
	isSearchInput?: boolean;
	inModalDialog?: boolean;
	isGradeMathInput?: boolean;
}

export interface PrivateKeyEventLike {
	key: string;
	ctrlKey: boolean;
	metaKey: boolean;
	altKey: boolean;
	isComposing?: boolean;
	defaultPrevented?: boolean;
	target: PrivateKeyTarget | null;
}

export type PrivateWindowKeyAction =
	| { kind: 'replace-filter'; char: string }
	| { kind: 'focus-search' }
	| { kind: 'clear-filter' }
	| null;

const FREE_TEXT_INPUT_TYPES = new Set(['', 'text', 'search', 'email', 'url', 'password', 'tel']);
const NON_EDITABLE_INPUT_TYPES = new Set(['checkbox', 'radio', 'button', 'submit', 'reset']);
const NUMERIC_INPUT_MODES = new Set(['numeric', 'decimal']);
const ASCII_LETTER_RE = /^[a-zA-Z]$/;

/** Normalizes full-width Chinese commas so comma-separated filters work in both layouts. */
export function normalizeStudentFilterQuery(filter: string): string {
	return filter.replaceAll('，', ',');
}

/** Returns true when the filter contains at least one non-empty comma-separated term. */
export function hasActiveStudentFilter(filter: string): boolean {
	return normalizeStudentFilterQuery(filter)
		.split(',')
		.some((term) => term.trim().length > 0);
}

/**
 * Matches a student/row against a comma-separated multi-term query using the
 * shared HWIS `matchesMultiSearch` helper (supporting both `,` and `，`).
 */
export function matchesStudentMultiFilter(
	filter: string,
	fields: readonly (string | null | undefined)[]
): boolean {
	if (!hasActiveStudentFilter(filter)) return true;
	const normalized = normalizeStudentFilterQuery(filter);
	return fields.some(
		(field) =>
			typeof field === 'string' && field.length > 0 && matchesMultiSearch(normalized, field)
	);
}

/**
 * Returns true when typing letters or `/` should go directly to the focused
 * target (search box, modals, contenteditable, textareas, and free-text inputs).
 * Returns false for numeric inputs (including decimal grade cells) and `<select>`.
 */
export function isFreeTextTarget(target: PrivateKeyTarget | null): boolean {
	if (!target) return false;
	if (target.isSearchInput || target.inModalDialog || target.isContentEditable) return true;
	if (target.isGradeMathInput) return false;

	const tag = (target.tagName ?? '').toUpperCase();
	if (tag === 'TEXTAREA') return true;
	if (tag !== 'INPUT') return false;

	const inputMode = (target.inputMode ?? '').toLowerCase();
	if (NUMERIC_INPUT_MODES.has(inputMode)) return false;

	const type = (target.type ?? '').toLowerCase();
	return FREE_TEXT_INPUT_TYPES.has(type);
}

/**
 * Returns true when `Escape` belongs to the focused control (e.g. cancelling a
 * grade cell draft, blurring the search input, or dismissing a modal) rather
 * than clearing the global Private workspace filter.
 */
export function isEditableTargetForEscape(target: PrivateKeyTarget | null): boolean {
	if (!target) return false;
	if (target.isSearchInput || target.inModalDialog || target.isContentEditable) return true;

	const tag = (target.tagName ?? '').toUpperCase();
	if (tag === 'TEXTAREA') return true;
	if (tag !== 'INPUT') return false;

	const type = (target.type ?? '').toLowerCase();
	return !NON_EDITABLE_INPUT_TYPES.has(type);
}

export function resolvePrivateWindowKeyAction(
	event: PrivateKeyEventLike,
	hasSearchText: boolean
): PrivateWindowKeyAction {
	if (event.defaultPrevented || event.isComposing) return null;
	if (event.ctrlKey || event.metaKey || event.altKey) return null;

	if (event.key === 'Escape') {
		return hasSearchText && !isEditableTargetForEscape(event.target)
			? { kind: 'clear-filter' }
			: null;
	}

	if (isFreeTextTarget(event.target)) return null;

	if (event.key === '/') {
		return event.target?.isGradeMathInput ? null : { kind: 'focus-search' };
	}

	if (ASCII_LETTER_RE.test(event.key)) {
		return { kind: 'replace-filter', char: event.key };
	}

	return null;
}
