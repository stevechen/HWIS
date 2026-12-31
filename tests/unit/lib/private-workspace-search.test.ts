import { describe, expect, it } from 'vite-plus/test';
import {
	hasActiveStudentFilter,
	isEditableTargetForEscape,
	isFreeTextTarget,
	matchesStudentMultiFilter,
	normalizeStudentFilterQuery,
	resolvePrivateWindowKeyAction
} from '$lib/esl/private-workspace-search';

describe('normalizeStudentFilterQuery & hasActiveStudentFilter', () => {
	it('replaces full-width Chinese commas with ASCII commas', () => {
		expect(normalizeStudentFilterQuery('Alice，Bob，陳愛麗')).toBe('Alice,Bob,陳愛麗');
	});

	it('detects whether any comma-separated term is non-empty', () => {
		expect(hasActiveStudentFilter('')).toBe(false);
		expect(hasActiveStudentFilter('   ')).toBe(false);
		expect(hasActiveStudentFilter(',,,')).toBe(false);
		expect(hasActiveStudentFilter(' , ， ')).toBe(false);
		expect(hasActiveStudentFilter('alice')).toBe(true);
		expect(hasActiveStudentFilter(' , bob, ')).toBe(true);
		expect(hasActiveStudentFilter('陳愛麗，')).toBe(true);
	});
});

describe('matchesStudentMultiFilter', () => {
	const alice = ['Alice', 'Alice Chen', '陳愛麗', '100003'];
	const bob = ['Bob', 'Bob Wu', '吳鮑伯', '100004'];
	const jason = ['Jason L.', 'Jason Lin', '林傑森', '100001'];

	it('matches everything when filter is empty or contains only commas/whitespace', () => {
		expect(matchesStudentMultiFilter('', alice)).toBe(true);
		expect(matchesStudentMultiFilter('   ', alice)).toBe(true);
		expect(matchesStudentMultiFilter(', , ，', alice)).toBe(true);
	});

	it('matches single and comma-separated multiple terms across fields case-insensitively', () => {
		expect(matchesStudentMultiFilter('ALICE', alice)).toBe(true);
		expect(matchesStudentMultiFilter('alice, bob', alice)).toBe(true);
		expect(matchesStudentMultiFilter('alice, bob', bob)).toBe(true);
		expect(matchesStudentMultiFilter('alice, bob', jason)).toBe(false);
	});

	it('supports mixed name and student ID terms, trailing commas, and full-width commas', () => {
		expect(matchesStudentMultiFilter('alice, 100004', bob)).toBe(true);
		expect(matchesStudentMultiFilter('陳愛麗，吳鮑伯', alice)).toBe(true);
		expect(matchesStudentMultiFilter('陳愛麗，吳鮑伯', bob)).toBe(true);
		expect(matchesStudentMultiFilter('陳愛麗，吳鮑伯', jason)).toBe(false);
		expect(matchesStudentMultiFilter('bob,', bob)).toBe(true);
		expect(matchesStudentMultiFilter('bob,', alice)).toBe(false);
	});

	it('ignores null/undefined/empty fields safely', () => {
		expect(matchesStudentMultiFilter('alice', [null, undefined, ''])).toBe(false);
		expect(matchesStudentMultiFilter('alice', [null, undefined, '', 'Alice Chen'])).toBe(true);
	});
});

describe('isFreeTextTarget & isEditableTargetForEscape', () => {
	it('treats free-text fields, search input, contenteditable, and modals as free-text targets', () => {
		expect(isFreeTextTarget({ tagName: 'INPUT', type: 'text' })).toBe(true);
		expect(isFreeTextTarget({ tagName: 'INPUT', type: '' })).toBe(true);
		expect(isFreeTextTarget({ tagName: 'INPUT', type: 'search' })).toBe(true);
		expect(isFreeTextTarget({ tagName: 'TEXTAREA' })).toBe(true);
		expect(isFreeTextTarget({ tagName: 'DIV', isContentEditable: true })).toBe(true);
		expect(isFreeTextTarget({ tagName: 'INPUT', type: 'number', isSearchInput: true })).toBe(true);
		expect(isFreeTextTarget({ tagName: 'BODY', inModalDialog: true })).toBe(true);
	});

	it('allows interception on unfocused elements, buttons, selects, and numeric inputs/grade cells', () => {
		expect(isFreeTextTarget(null)).toBe(false);
		expect(isFreeTextTarget({ tagName: 'BODY' })).toBe(false);
		expect(isFreeTextTarget({ tagName: 'BUTTON' })).toBe(false);
		expect(isFreeTextTarget({ tagName: 'SELECT' })).toBe(false);
		expect(isFreeTextTarget({ tagName: 'INPUT', type: 'number' })).toBe(false);
		expect(isFreeTextTarget({ tagName: 'INPUT', type: 'checkbox' })).toBe(false);
		expect(isFreeTextTarget({ tagName: 'INPUT', type: 'text', inputMode: 'decimal' })).toBe(false);
		expect(isFreeTextTarget({ tagName: 'INPUT', type: 'text', inputMode: 'numeric' })).toBe(false);
		expect(
			isFreeTextTarget({
				tagName: 'INPUT',
				type: 'text',
				inputMode: 'text',
				isGradeMathInput: true
			})
		).toBe(false);
	});

	it('protects editable and numeric inputs from Escape clearing the filter', () => {
		expect(
			isEditableTargetForEscape({ tagName: 'INPUT', type: 'text', inputMode: 'decimal' })
		).toBe(true);
		expect(isEditableTargetForEscape({ tagName: 'INPUT', type: 'number' })).toBe(true);
		expect(isEditableTargetForEscape({ tagName: 'TEXTAREA' })).toBe(true);
		expect(isEditableTargetForEscape({ tagName: 'INPUT', isSearchInput: true })).toBe(true);
		expect(isEditableTargetForEscape({ tagName: 'DIV', isContentEditable: true })).toBe(true);
		expect(isEditableTargetForEscape({ tagName: 'BODY', inModalDialog: true })).toBe(true);

		expect(isEditableTargetForEscape(null)).toBe(false);
		expect(isEditableTargetForEscape({ tagName: 'BODY' })).toBe(false);
		expect(isEditableTargetForEscape({ tagName: 'BUTTON' })).toBe(false);
		expect(isEditableTargetForEscape({ tagName: 'SELECT' })).toBe(false);
		expect(isEditableTargetForEscape({ tagName: 'INPUT', type: 'checkbox' })).toBe(false);
	});
});

describe('resolvePrivateWindowKeyAction', () => {
	const base = {
		ctrlKey: false,
		metaKey: false,
		altKey: false,
		isComposing: false,
		defaultPrevented: false
	};

	it('intercepts plain ASCII letters from unfocused, select, number input, and grade cells', () => {
		expect(
			resolvePrivateWindowKeyAction({ ...base, key: 'a', target: { tagName: 'BODY' } }, false)
		).toEqual({ kind: 'replace-filter', char: 'a' });
		expect(
			resolvePrivateWindowKeyAction({ ...base, key: 'B', target: { tagName: 'SELECT' } }, true)
		).toEqual({ kind: 'replace-filter', char: 'B' });
		expect(
			resolvePrivateWindowKeyAction(
				{ ...base, key: 'c', target: { tagName: 'INPUT', type: 'number' } },
				false
			)
		).toEqual({ kind: 'replace-filter', char: 'c' });
		expect(
			resolvePrivateWindowKeyAction(
				{ ...base, key: 'b', target: { tagName: 'INPUT', type: 'text', inputMode: 'decimal' } },
				true
			)
		).toEqual({ kind: 'replace-filter', char: 'b' });
	});

	it('intercepts / from unfocused, select, numeric inputs, and grade cells', () => {
		expect(
			resolvePrivateWindowKeyAction({ ...base, key: '/', target: { tagName: 'BODY' } }, false)
		).toEqual({ kind: 'focus-search' });
		expect(
			resolvePrivateWindowKeyAction({ ...base, key: '/', target: { tagName: 'SELECT' } }, true)
		).toEqual({ kind: 'focus-search' });
		expect(
			resolvePrivateWindowKeyAction(
				{ ...base, key: '/', target: { tagName: 'INPUT', type: 'number' } },
				false
			)
		).toEqual({ kind: 'focus-search' });
		expect(
			resolvePrivateWindowKeyAction(
				{ ...base, key: '/', target: { tagName: 'INPUT', type: 'text', inputMode: 'decimal' } },
				false
			)
		).toEqual({ kind: 'focus-search' });
		expect(
			resolvePrivateWindowKeyAction(
				{
					...base,
					key: '/',
					target: { tagName: 'INPUT', type: 'text', inputMode: 'text', isGradeMathInput: true }
				},
				false
			)
		).toBeNull();
		expect(
			resolvePrivateWindowKeyAction(
				{
					...base,
					key: 'b',
					target: { tagName: 'INPUT', type: 'text', inputMode: 'text', isGradeMathInput: true }
				},
				true
			)
		).toEqual({ kind: 'replace-filter', char: 'b' });
		expect(
			resolvePrivateWindowKeyAction(
				{
					...base,
					key: 'Escape',
					target: { tagName: 'INPUT', type: 'text', inputMode: 'text', isGradeMathInput: true }
				},
				true
			)
		).toBeNull();
	});

	it('skips free-text inputs, search box, contenteditable, and modal dialogs', () => {
		for (const target of [
			{ tagName: 'INPUT', type: 'text' },
			{ tagName: 'TEXTAREA' },
			{ tagName: 'INPUT', type: 'search', isSearchInput: true },
			{ tagName: 'DIV', isContentEditable: true },
			{ tagName: 'INPUT', type: 'number', inModalDialog: true }
		]) {
			expect(resolvePrivateWindowKeyAction({ ...base, key: 'a', target }, true)).toBeNull();
			expect(resolvePrivateWindowKeyAction({ ...base, key: '/', target }, true)).toBeNull();
		}
	});

	it('skips modifiers, composing, defaultPrevented, IME keys, digits, and punctuation', () => {
		const target = { tagName: 'INPUT', type: 'text', inputMode: 'decimal' };
		expect(resolvePrivateWindowKeyAction({ ...base, ctrlKey: true, key: 'a', target }, true)).toBe(
			null
		);
		expect(resolvePrivateWindowKeyAction({ ...base, metaKey: true, key: 'c', target }, true)).toBe(
			null
		);
		expect(resolvePrivateWindowKeyAction({ ...base, altKey: true, key: 'b', target }, true)).toBe(
			null
		);
		expect(
			resolvePrivateWindowKeyAction({ ...base, isComposing: true, key: 'a', target }, true)
		).toBeNull();
		expect(
			resolvePrivateWindowKeyAction({ ...base, defaultPrevented: true, key: 'a', target }, true)
		).toBeNull();

		for (const key of ['ㄇ', 'Process', '9', ',', '-', '.', ' ', 'Backspace', 'Enter']) {
			expect(resolvePrivateWindowKeyAction({ ...base, key, target }, true)).toBeNull();
		}
	});

	it('clears filter on Escape only when search has text and focus is not editable', () => {
		expect(
			resolvePrivateWindowKeyAction({ ...base, key: 'Escape', target: { tagName: 'BODY' } }, true)
		).toEqual({ kind: 'clear-filter' });
		expect(
			resolvePrivateWindowKeyAction({ ...base, key: 'Escape', target: { tagName: 'SELECT' } }, true)
		).toEqual({ kind: 'clear-filter' });
		expect(
			resolvePrivateWindowKeyAction({ ...base, key: 'Escape', target: { tagName: 'BUTTON' } }, true)
		).toEqual({ kind: 'clear-filter' });
		expect(
			resolvePrivateWindowKeyAction({ ...base, key: 'Escape', target: { tagName: 'BODY' } }, false)
		).toBeNull();
		expect(
			resolvePrivateWindowKeyAction(
				{ ...base, key: 'Escape', defaultPrevented: true, target: { tagName: 'BODY' } },
				true
			)
		).toBeNull();
		expect(
			resolvePrivateWindowKeyAction(
				{
					...base,
					key: 'Escape',
					target: { tagName: 'INPUT', type: 'text', inputMode: 'decimal' }
				},
				true
			)
		).toBeNull();
		expect(
			resolvePrivateWindowKeyAction(
				{ ...base, key: 'Escape', target: { tagName: 'INPUT', type: 'number' } },
				true
			)
		).toBeNull();
	});
});
