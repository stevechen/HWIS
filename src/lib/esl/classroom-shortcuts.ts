export const RESERVED_SHORTCUT_CODES = ['Escape', 'Slash', 'Tab', 'Enter'] as const;

export function isReservedShortcutCode(code: string): boolean {
	return (RESERVED_SHORTCUT_CODES as readonly string[]).includes(code);
}

export function formatShortcutKeycap(code: string): string {
	if (code.startsWith('Key')) return code.slice(3);
	if (code.startsWith('Digit')) return code.slice(5);
	if (code === 'Slash') return '?';
	if (code === 'Equal') return '+';
	if (code === 'Minus') return '-';
	if (code === 'NumpadAdd') return 'Num+';
	if (code === 'NumpadSubtract') return 'Num-';
	if (code === 'Space') return 'Space';
	return code;
}

export function validateShortcutBinding(
	bindings: Readonly<Record<string, string>>,
	action: string,
	newCode: string
): string | null {
	if (isReservedShortcutCode(newCode)) {
		return `${formatShortcutKeycap(newCode)} is reserved and cannot be bound.`;
	}

	for (const [otherAction, existingCode] of Object.entries(bindings)) {
		if (otherAction !== action && otherAction !== 'help' && existingCode === newCode) {
			return `${formatShortcutKeycap(newCode)} is already bound to "${otherAction}".`;
		}
	}

	return null;
}

export function shouldIgnoreShortcutEvent(event: {
	target: { tagName?: string; isContentEditable?: boolean } | null;
	ctrlKey: boolean;
	metaKey: boolean;
	altKey: boolean;
}): boolean {
	if (event.ctrlKey || event.metaKey || event.altKey) return true;

	if (event.target) {
		const tag = (event.target.tagName ?? '').toUpperCase();
		if (
			tag === 'INPUT' ||
			tag === 'TEXTAREA' ||
			tag === 'SELECT' ||
			event.target.isContentEditable === true
		) {
			return true;
		}
	}

	return false;
}

export function resolveShortcutAction(
	bindings: Readonly<Record<string, string>>,
	code: string,
	shiftKey: boolean
): string | null {
	if (code === 'Escape') return 'escape';
	if (code === 'Slash' && shiftKey) return 'help';
	if (code === 'NumpadAdd' || code === 'Equal') return 'plus';
	if (code === 'NumpadSubtract' || code === 'Minus') return 'minus';

	for (const [action, boundCode] of Object.entries(bindings)) {
		if (action !== 'help' && boundCode === code) return action;
	}

	return null;
}
