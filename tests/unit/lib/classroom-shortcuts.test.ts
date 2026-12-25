import { describe, expect, it } from 'vite-plus/test';
import {
	formatShortcutKeycap,
	isReservedShortcutCode,
	resolveShortcutAction,
	shouldIgnoreShortcutEvent,
	validateShortcutBinding
} from '$lib/esl/classroom-shortcuts';

describe('isReservedShortcutCode', () => {
	it('returns true for reserved codes', () => {
		expect(isReservedShortcutCode('Escape')).toBe(true);
		expect(isReservedShortcutCode('Slash')).toBe(true);
		expect(isReservedShortcutCode('Tab')).toBe(true);
		expect(isReservedShortcutCode('Enter')).toBe(true);
	});

	it('returns false for non-reserved codes', () => {
		expect(isReservedShortcutCode('KeyQ')).toBe(false);
		expect(isReservedShortcutCode('Digit4')).toBe(false);
		expect(isReservedShortcutCode('Space')).toBe(false);
	});
});

describe('formatShortcutKeycap', () => {
	it('formats key codes into keycap labels', () => {
		expect(formatShortcutKeycap('KeyQ')).toBe('Q');
		expect(formatShortcutKeycap('Digit4')).toBe('4');
		expect(formatShortcutKeycap('Slash')).toBe('?');
		expect(formatShortcutKeycap('Equal')).toBe('+');
		expect(formatShortcutKeycap('Minus')).toBe('-');
		expect(formatShortcutKeycap('NumpadAdd')).toBe('Num+');
		expect(formatShortcutKeycap('NumpadSubtract')).toBe('Num-');
		expect(formatShortcutKeycap('Space')).toBe('Space');
	});

	it('returns the code unchanged when unknown', () => {
		expect(formatShortcutKeycap('F5')).toBe('F5');
	});
});

describe('validateShortcutBinding', () => {
	const bindings = { plus: 'NumpadAdd', minus: 'Minus' };

	it('rejects reserved codes', () => {
		expect(validateShortcutBinding(bindings, 'plus', 'Escape')).toBe(
			'Escape is reserved and cannot be bound.'
		);
		expect(validateShortcutBinding(bindings, 'plus', 'Slash')).toBe(
			'? is reserved and cannot be bound.'
		);
	});

	it('rejects duplicate bindings owned by another action', () => {
		expect(validateShortcutBinding(bindings, 'plus', 'Minus')).toBe(
			'- is already bound to "minus".'
		);
	});

	it('allows rebinding an action to its own code', () => {
		expect(validateShortcutBinding(bindings, 'plus', 'NumpadAdd')).toBeNull();
	});

	it('allows binding a unique code', () => {
		expect(validateShortcutBinding(bindings, 'plus', 'KeyQ')).toBeNull();
	});

	it('ignores help when checking duplicates', () => {
		expect(validateShortcutBinding({ help: 'KeyQ' }, 'plus', 'KeyQ')).toBeNull();
	});
});

describe('shouldIgnoreShortcutEvent', () => {
	const base = { ctrlKey: false, metaKey: false, altKey: false };

	it('ignores events with modifiers held', () => {
		expect(shouldIgnoreShortcutEvent({ ...base, target: null, ctrlKey: true })).toBe(true);
		expect(shouldIgnoreShortcutEvent({ ...base, target: null, metaKey: true })).toBe(true);
		expect(shouldIgnoreShortcutEvent({ ...base, target: null, altKey: true })).toBe(true);
	});

	it('ignores events targeting input-like or editable elements', () => {
		expect(shouldIgnoreShortcutEvent({ ...base, target: { tagName: 'INPUT' } })).toBe(true);
		expect(shouldIgnoreShortcutEvent({ ...base, target: { tagName: 'TEXTAREA' } })).toBe(true);
		expect(shouldIgnoreShortcutEvent({ ...base, target: { tagName: 'SELECT' } })).toBe(true);
		expect(shouldIgnoreShortcutEvent({ ...base, target: { tagName: 'input' } })).toBe(true);
		expect(
			shouldIgnoreShortcutEvent({ ...base, target: { tagName: 'DIV', isContentEditable: true } })
		).toBe(true);
	});

	it('allows events targeting other elements or null', () => {
		expect(shouldIgnoreShortcutEvent({ ...base, target: { tagName: 'DIV' } })).toBe(false);
		expect(shouldIgnoreShortcutEvent({ ...base, target: { tagName: 'BUTTON' } })).toBe(false);
		expect(shouldIgnoreShortcutEvent({ ...base, target: null })).toBe(false);
	});
});

describe('resolveShortcutAction', () => {
	const bindings = { plus: 'NumpadAdd', minus: 'Minus' };

	it('maps Escape to escape', () => {
		expect(resolveShortcutAction(bindings, 'Escape', false)).toBe('escape');
	});

	it('maps Shift+Slash to help', () => {
		expect(resolveShortcutAction(bindings, 'Slash', true)).toBe('help');
	});

	it('does not map plain Slash', () => {
		expect(resolveShortcutAction(bindings, 'Slash', false)).toBeNull();
	});

	it('maps NumpadAdd and Equal to plus', () => {
		expect(resolveShortcutAction(bindings, 'NumpadAdd', false)).toBe('plus');
		expect(resolveShortcutAction(bindings, 'Equal', false)).toBe('plus');
	});

	it('maps NumpadSubtract and Minus to minus', () => {
		expect(resolveShortcutAction(bindings, 'NumpadSubtract', false)).toBe('minus');
		expect(resolveShortcutAction(bindings, 'Minus', false)).toBe('minus');
	});

	it('resolves physical KeyQ regardless of IME or keyboard layout', () => {
		expect(resolveShortcutAction({ toggle: 'KeyQ' }, 'KeyQ', false)).toBe('toggle');
		expect(resolveShortcutAction({ toggle: 'KeyQ' }, 'KeyQ', true)).toBe('toggle');
	});

	it('returns null for unknown codes', () => {
		expect(resolveShortcutAction(bindings, 'KeyZ', false)).toBeNull();
	});
});
