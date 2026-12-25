export type ParsedWholeNumber = { ok: true; value: number } | { ok: false };

export function parseWholeNumberInRange(raw: string, min: number, max: number): ParsedWholeNumber {
	const cleaned = raw.trim();
	if (!/^\d+$/.test(cleaned)) return { ok: false };
	const value = Number(cleaned);
	if (!Number.isInteger(value) || value < min || value > max) return { ok: false };
	return { ok: true, value };
}
