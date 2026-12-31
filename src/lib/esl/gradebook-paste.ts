export type MathPreviewResult =
	| { kind: 'valid'; value: number }
	| { kind: 'out_of_range'; value: number }
	| { kind: 'div_by_zero' }
	| null;

type MathToken =
	| { kind: 'number'; value: number }
	| { kind: 'op'; op: '+' | '-' | '*' | '/' }
	| { kind: 'lparen' }
	| { kind: 'rparen' };

type MathEvalResult = { ok: true; value: number } | { ok: false; kind: 'syntax' | 'div_by_zero' };

const MAX_MATH_DEPTH = 64;
const NUMBER_LITERAL_RE = /^(?:\d+(?:\.\d+)?|\.\d+)$/;

export function hasMathSyntax(raw: string): boolean {
	const trimmed = raw.trim();
	if (trimmed === '' || trimmed === '-') return false;
	if (trimmed.startsWith('=')) return true;
	if (trimmed.includes('(') || trimmed.includes(')')) return true;
	if (/^[*/×÷]/.test(trimmed)) return true;
	return /[+\-*/×÷]/.test(trimmed.slice(1));
}

function tokenizeMathExpression(input: string): MathToken[] | null {
	const tokens: MathToken[] = [];
	let pos = 0;

	while (pos < input.length) {
		const ch = input[pos];
		if (/\s/.test(ch)) {
			pos += 1;
			continue;
		}
		if (ch === '(') {
			tokens.push({ kind: 'lparen' });
			pos += 1;
			continue;
		}
		if (ch === ')') {
			tokens.push({ kind: 'rparen' });
			pos += 1;
			continue;
		}
		if (ch === '+' || ch === '-' || ch === '*' || ch === '/') {
			tokens.push({ kind: 'op', op: ch });
			pos += 1;
			continue;
		}
		if (ch === '×') {
			tokens.push({ kind: 'op', op: '*' });
			pos += 1;
			continue;
		}
		if (ch === '÷') {
			tokens.push({ kind: 'op', op: '/' });
			pos += 1;
			continue;
		}
		if ((ch >= '0' && ch <= '9') || ch === '.') {
			const start = pos;
			while (
				pos < input.length &&
				((input[pos] >= '0' && input[pos] <= '9') || input[pos] === '.')
			) {
				pos += 1;
			}
			const literal = input.slice(start, pos);
			if (!NUMBER_LITERAL_RE.test(literal)) return null;
			const value = Number(literal);
			if (!Number.isFinite(value)) return null;
			tokens.push({ kind: 'number', value });
			continue;
		}
		return null;
	}

	return tokens;
}

function evaluateMathExpression(raw: string): MathEvalResult {
	const trimmed = raw.trim();
	const exprText = trimmed.startsWith('=') ? trimmed.slice(1).trim() : trimmed;
	if (exprText === '') return { ok: false, kind: 'syntax' };

	const tokens = tokenizeMathExpression(exprText);
	if (!tokens || tokens.length === 0) return { ok: false, kind: 'syntax' };

	let pos = 0;

	function parsePrimary(depth: number): MathEvalResult {
		const token = tokens?.[pos];
		if (!token) return { ok: false, kind: 'syntax' };
		if (token.kind === 'number') {
			pos += 1;
			return { ok: true, value: token.value };
		}
		if (token.kind === 'lparen') {
			pos += 1;
			const inner = parseExpr(depth + 1);
			if (!inner.ok) return inner;
			if (tokens?.[pos]?.kind !== 'rparen') return { ok: false, kind: 'syntax' };
			pos += 1;
			return inner;
		}
		return { ok: false, kind: 'syntax' };
	}

	function parseUnsignedTerm(depth: number): MathEvalResult {
		let left = parsePrimary(depth);
		if (!left.ok) return left;
		while (true) {
			const token = tokens?.[pos];
			if (!token || token.kind !== 'op' || (token.op !== '*' && token.op !== '/')) break;
			const op = token.op;
			pos += 1;
			const right = parsePrimary(depth);
			if (!right.ok) return right;
			if (op === '/' && right.value === 0) return { ok: false, kind: 'div_by_zero' };
			left = { ok: true, value: op === '*' ? left.value * right.value : left.value / right.value };
		}
		return left;
	}

	function parseSignedTerm(depth: number): MathEvalResult {
		let sign = 1;
		const token = tokens?.[pos];
		if (token && token.kind === 'op' && (token.op === '+' || token.op === '-')) {
			if (token.op === '-') sign = -1;
			pos += 1;
		}
		const term = parseUnsignedTerm(depth);
		if (!term.ok) return term;
		return { ok: true, value: sign * term.value };
	}

	function parseExpr(depth: number): MathEvalResult {
		if (depth > MAX_MATH_DEPTH) return { ok: false, kind: 'syntax' };
		let left = parseSignedTerm(depth);
		if (!left.ok) return left;
		while (true) {
			const token = tokens?.[pos];
			if (!token || token.kind !== 'op' || (token.op !== '+' && token.op !== '-')) break;
			const op = token.op;
			pos += 1;
			const right = parseUnsignedTerm(depth);
			if (!right.ok) return right;
			left = { ok: true, value: op === '+' ? left.value + right.value : left.value - right.value };
		}
		return left;
	}

	const result = parseExpr(0);
	if (!result.ok) return result;
	if (pos !== tokens.length) return { ok: false, kind: 'syntax' };
	return result;
}

function normalizeScoreNumber(rawVal: number): { snapped: number; normalized: number } {
	const snapped = Math.abs(rawVal) < 1e-12 ? 0 : Math.abs(rawVal - 100) < 1e-12 ? 100 : rawVal;
	const rounded = Math.round(snapped * 100) / 100;
	return { snapped, normalized: rounded === 0 ? 0 : rounded };
}

export function evaluateScorePreview(raw: string): MathPreviewResult {
	if (!hasMathSyntax(raw)) return null;
	const result = evaluateMathExpression(raw);
	if (!result.ok) {
		return result.kind === 'div_by_zero' ? { kind: 'div_by_zero' } : null;
	}
	if (!Number.isFinite(result.value)) return null;
	const { snapped, normalized } = normalizeScoreNumber(result.value);
	if (snapped < 0 || snapped > 100) {
		return { kind: 'out_of_range', value: normalized };
	}
	return { kind: 'valid', value: normalized };
}

export function parseScoreInput(
	raw: string,
	allowedValues?: readonly number[]
): { ok: true; value: number | null } | { ok: false; error: string } {
	const trimmed = raw.trim();
	if (trimmed === '' || trimmed === '-') {
		return { ok: true, value: null };
	}
	if (allowedValues) {
		const num = Number(trimmed);
		if (!Number.isFinite(num) || !allowedValues.includes(num)) {
			return { ok: false, error: `Score must be one of ${allowedValues.join(', ')}.` };
		}
		return { ok: true, value: num };
	}
	if (!hasMathSyntax(trimmed)) {
		const num = Number(trimmed);
		if (!Number.isFinite(num) || num < 0 || num > 100) {
			return { ok: false, error: 'Score must be between 0 and 100.' };
		}
		const rounded = Math.round(num * 100) / 100;
		return { ok: true, value: rounded === 0 ? 0 : rounded };
	}
	const evaluated = evaluateMathExpression(trimmed);
	if (!evaluated.ok) {
		return {
			ok: false,
			error:
				evaluated.kind === 'div_by_zero' ? 'Cannot divide by zero.' : 'Invalid math expression.'
		};
	}
	if (!Number.isFinite(evaluated.value)) {
		return { ok: false, error: 'Score must be between 0 and 100.' };
	}
	const { snapped, normalized } = normalizeScoreNumber(evaluated.value);
	if (snapped < 0 || snapped > 100) {
		return { ok: false, error: `Result (${normalized}) must be between 0 and 100.` };
	}
	return { ok: true, value: normalized };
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
