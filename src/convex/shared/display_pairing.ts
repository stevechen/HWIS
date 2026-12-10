export const PAIRING_CODE_TTL_MS = 10 * 60 * 1000;
export const HEARTBEAT_THROTTLE_MS = 5 * 60 * 1000;

export function normalizePairingCode(raw: string): string {
	return raw.replace(/[\s-]+/g, '').trim();
}

export function isValidPairingCode(code: string): boolean {
	return /^\d{6}$/.test(code);
}

export function formatPairingCode(code: string): string {
	const normalized = normalizePairingCode(code);
	if (normalized.length !== 6) return normalized;
	return `${normalized.slice(0, 3)}-${normalized.slice(3)}`;
}

export function generateRandomHex(byteLength: number): string {
	const bytes = new Uint8Array(byteLength);
	crypto.getRandomValues(bytes);
	return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function generateSixDigitCode(): string {
	const limit = 1_000_000;
	const maxUnbiased = Math.floor(0x1_0000_0000 / limit) * limit;
	const buf = new Uint32Array(1);
	let value = 0;
	do {
		crypto.getRandomValues(buf);
		value = buf[0];
	} while (value >= maxUnbiased);
	return String(value % limit).padStart(6, '0');
}

export async function sha256Hex(value: string): Promise<string> {
	const encoded = new TextEncoder().encode(value);
	const digest = await crypto.subtle.digest('SHA-256', encoded);
	return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}
