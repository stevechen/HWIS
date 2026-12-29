export function parseScoreInput(
	raw: string,
	allowedValues?: readonly number[]
): { ok: true; value: number | null } | { ok: false; error: string } {
	const trimmed = raw.trim();
	if (trimmed === '' || trimmed === '-') {
		return { ok: true, value: null };
	}
	const num = Number(trimmed);
	if (allowedValues) {
		if (!Number.isFinite(num) || !allowedValues.includes(num)) {
			return { ok: false, error: `Score must be one of ${allowedValues.join(', ')}.` };
		}
		return { ok: true, value: num };
	}
	if (!Number.isFinite(num) || num < 0 || num > 100) {
		return { ok: false, error: 'Score must be between 0 and 100.' };
	}
	return { ok: true, value: Math.round(num * 100) / 100 };
}

export function parsePastedScoreColumn(
	clipboardText: string,
	allowedValues?: readonly number[]
): {
	values: (number | null)[];
	invalidLines: { lineIndex: number; raw: string }[];
} {
	if (clipboardText.length === 0) {
		return { values: [], invalidLines: [] };
	}
	const lines = clipboardText.split(/\r?\n/);
	if (lines.length > 1 && lines[lines.length - 1] === '') {
		lines.pop();
	}
	const values: (number | null)[] = [];
	const invalidLines: { lineIndex: number; raw: string }[] = [];
	for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
		const line = lines[lineIndex] ?? '';
		const cell = line.split('\t')[0] ?? '';
		const parsed = parseScoreInput(cell, allowedValues);
		if (parsed.ok) {
			values.push(parsed.value);
		} else {
			values.push(null);
			invalidLines.push({ lineIndex, raw: cell });
		}
	}
	return { values, invalidLines };
}

export function computeDiscreteCounts(
	values: readonly (number | undefined | null)[],
	allowedValues: readonly number[]
): { counts: Record<number, number>; otherCount: number } {
	const counts: Record<number, number> = {};
	for (const allowed of allowedValues) {
		counts[allowed] = 0;
	}
	let otherCount = 0;
	for (const value of values) {
		if (typeof value !== 'number' || !Number.isFinite(value)) continue;
		if (value in counts) {
			counts[value] += 1;
		} else {
			otherCount += 1;
		}
	}
	return { counts, otherCount };
}

export function computeColumnStats(values: readonly (number | undefined | null)[]): {
	filled: number;
	total: number;
	average: number | null;
	min: number | null;
	max: number | null;
} {
	const nums: number[] = [];
	for (const value of values) {
		if (typeof value === 'number' && Number.isFinite(value)) {
			nums.push(value);
		}
	}
	if (nums.length === 0) {
		return { filled: 0, total: values.length, average: null, min: null, max: null };
	}
	let sum = 0;
	let min = Infinity;
	let max = -Infinity;
	for (const num of nums) {
		sum += num;
		if (num < min) min = num;
		if (num > max) max = num;
	}
	const average = Math.round((sum / nums.length) * 10) / 10;
	return { filled: nums.length, total: values.length, average, min, max };
}

export function resolveBlockExamAnchor(
	block: { key: string; endDate: string },
	events: readonly { type: string; title: string; date: string }[]
): string {
	const matches = events
		.filter(
			(event) =>
				event.type === 'exam' && event.date === block.endDate && event.title.trim().length > 0
		)
		.sort((a, b) => a.title.localeCompare(b.title));
	return matches[0]?.title.trim() || block.key;
}
