/**
 * Pure bulk import/export parser and validator for Review Games question sets.
 *
 * Shared between the browser (live preview before upload) and Convex mutations
 * (authoritative re-validation before write), mirroring `esl_import.ts`.
 */

import { MAX_QUESTION_TIME_LIMIT_SEC, MIN_QUESTION_TIME_LIMIT_SEC } from './types';

export type ImportedQuestionInput =
	| {
			kind: 'multiple_choice';
			prompt: string;
			options: string[];
			correctIndices: number[];
			keepOptionOrder?: boolean;
			timeLimitSec?: number;
	  }
	| {
			kind: 'open_prompt';
			prompt: string;
			modelAnswer: string;
			timeLimitSec?: number;
	  };

export type ImportDetectedFormat = 'kahoot' | 'mc_table' | 'open_table' | 'mixed';

export type ImportRowError = {
	rowNumber: number;
	message: string;
};

export type SpreadsheetParseResult = {
	detectedFormat: ImportDetectedFormat;
	valid: ImportedQuestionInput[];
	errors: ImportRowError[];
};

export type ExportedQuestionSetV1 = {
	version: 1;
	set: {
		title: string;
		description?: string;
		grade?: 'G7' | 'G8' | 'G9' | 'G10';
		track?: 'CLIL' | 'Comm' | 'G9' | 'H10' | 'General';
		unit?: string;
		units?: number[];
		tags: string[];
	};
	questions: ImportedQuestionInput[];
};

export const MAX_BULK_IMPORT_ROWS = 200;

const MAX_PROMPT_LENGTH = 500;
const MAX_OPTION_LENGTH = 200;
const MAX_MODEL_ANSWER_LENGTH = 500;
const MIN_MC_OPTIONS = 2;
const MAX_MC_OPTIONS = 4;

const LETTER_INDEX: Record<string, number> = {
	a: 0,
	b: 1,
	c: 2,
	d: 3
};

function cellToString(value: unknown): string {
	if (value === null || value === undefined) return '';
	if (typeof value === 'string') return value.trim();
	if (typeof value === 'number') return Number.isFinite(value) ? String(value).trim() : '';
	if (typeof value === 'boolean') return String(value);
	if (value instanceof Date) return value.toISOString();
	return JSON.stringify(value) ?? '';
}

function isRowEffectivelyEmpty(row: readonly unknown[], startCol = 0): boolean {
	for (let i = startCol; i < row.length; i += 1) {
		if (cellToString(row[i]).length > 0) return false;
	}
	return true;
}

function validateTimeLimitSec(timeLimitSec: number | undefined): string | null {
	if (timeLimitSec === undefined) return null;
	if (
		!Number.isInteger(timeLimitSec) ||
		timeLimitSec < MIN_QUESTION_TIME_LIMIT_SEC ||
		timeLimitSec > MAX_QUESTION_TIME_LIMIT_SEC
	) {
		return `Time limit must be a whole number from ${MIN_QUESTION_TIME_LIMIT_SEC} to ${MAX_QUESTION_TIME_LIMIT_SEC} seconds (0 = Off).`;
	}
	return null;
}

function parseOptionalTimeLimitSec(raw: string): { value: number | undefined } | { error: string } {
	const cleaned = raw.trim();
	if (!cleaned) return { value: undefined };
	const match = /^(\d+)\s*(?:s|sec|secs|seconds?)?$/i.exec(cleaned);
	if (!match) {
		return {
			error: `Invalid time limit "${cleaned}". Use a whole number from ${MIN_QUESTION_TIME_LIMIT_SEC} to ${MAX_QUESTION_TIME_LIMIT_SEC} seconds (0 = Off).`
		};
	}
	const value = Number.parseInt(match[1], 10);
	const err = validateTimeLimitSec(value);
	if (err) return { error: err };
	return { value };
}

export function validateImportedQuestion(input: ImportedQuestionInput): string | null {
	const prompt = input.prompt.trim();
	if (prompt.length === 0) return 'Question prompt is empty.';
	if (prompt.length > MAX_PROMPT_LENGTH) {
		return `Question prompt exceeds ${MAX_PROMPT_LENGTH} characters.`;
	}

	const timeError = validateTimeLimitSec(input.timeLimitSec);
	if (timeError) return timeError;

	if (input.kind === 'multiple_choice') {
		if (input.options.length < MIN_MC_OPTIONS || input.options.length > MAX_MC_OPTIONS) {
			return `Multiple choice questions require ${MIN_MC_OPTIONS}–${MAX_MC_OPTIONS} options.`;
		}
		for (let i = 0; i < input.options.length; i += 1) {
			const opt = input.options[i].trim();
			if (opt.length === 0) return `Option ${i + 1} is empty.`;
			if (opt.length > MAX_OPTION_LENGTH) {
				return `Option ${i + 1} exceeds ${MAX_OPTION_LENGTH} characters.`;
			}
		}
		const uniqueCorrect = [...new Set(input.correctIndices)];
		if (uniqueCorrect.length === 0) return 'Missing correct answer.';
		for (const idx of uniqueCorrect) {
			if (!Number.isInteger(idx) || idx < 0 || idx >= input.options.length) {
				return `Correct answer index ${idx + 1} does not match the available options.`;
			}
		}
		return null;
	}

	const modelAnswer = input.modelAnswer.trim();
	if (modelAnswer.length === 0) return 'Model answer is empty.';
	if (modelAnswer.length > MAX_MODEL_ANSWER_LENGTH) {
		return `Model answer exceeds ${MAX_MODEL_ANSWER_LENGTH} characters.`;
	}
	return null;
}

function parseCorrectIndices(raw: string, optionCount: number): number[] | { error: string } {
	const cleaned = raw.trim();
	if (!cleaned) return { error: 'Missing correct answer.' };

	const tokens = cleaned
		.split(/[,;/\s]+/)
		.map((t) => t.trim())
		.filter(Boolean);

	if (tokens.length === 0) return { error: 'Missing correct answer.' };

	const indices = new Set<number>();
	for (const token of tokens) {
		const lower = token.toLowerCase();
		if (lower in LETTER_INDEX) {
			const idx = LETTER_INDEX[lower];
			if (idx >= optionCount) {
				return { error: `Correct answer "${token}" exceeds ${optionCount} options.` };
			}
			indices.add(idx);
			continue;
		}
		const num = Number(token);
		if (Number.isInteger(num) && num >= 1 && num <= optionCount) {
			indices.add(num - 1);
			continue;
		}
		return { error: `Invalid correct answer "${token}". Use 1–${optionCount} or A–D.` };
	}

	return [...indices].sort((a, b) => a - b);
}

type DetectedHeader =
	| {
			format: 'kahoot';
			headerRowIndex: number;
			promptCol: number;
			optionCols: number[];
			correctCol: number;
			timeLimitCol: number;
	  }
	| {
			format: 'mc_table';
			headerRowIndex: number;
			typeCol: number;
			promptCol: number;
			optionCols: number[];
			correctCol: number;
			modelAnswerCol: number;
			keepOrderCol: number;
			timeLimitCol: number;
	  }
	| {
			format: 'open_table';
			headerRowIndex: number;
			promptCol: number;
			modelAnswerCol: number;
			timeLimitCol: number;
	  };

function detectHeader(rows: readonly (readonly unknown[])[]): DetectedHeader | null {
	const scanLimit = Math.min(rows.length, 16);
	for (let r = 0; r < scanLimit; r += 1) {
		const normalized = rows[r].map((c) => cellToString(c).toLowerCase());
		const promptCol = normalized.findIndex((h) => /\bquestion\b|\bprompt\b/.test(h));
		if (promptCol === -1) continue;

		const answer1Col = normalized.findIndex((h) => /^(answer|option)\s*1\b|^a$/.test(h));
		const answer2Col = normalized.findIndex((h) => /^(answer|option)\s*2\b|^b$/.test(h));
		const answer3Col = normalized.findIndex((h) => /^(answer|option)\s*3\b|^c$/.test(h));
		const answer4Col = normalized.findIndex((h) => /^(answer|option)\s*4\b|^d$/.test(h));
		const correctCol = normalized.findIndex((h) => /correct(\s*answer)?/.test(h));
		const modelAnswerCol = normalized.findIndex((h) => /model\s*answer|^answer$/.test(h));
		const typeCol = normalized.findIndex((h) => /^type$|^kind$/.test(h));
		const keepOrderCol = normalized.findIndex((h) =>
			/keep\s*(option\s*)?order|lock\s*order/.test(h)
		);
		const timeLimitCol = normalized.findIndex((h) =>
			/time\s*limit|^timer$|^countdown\b|\bseconds?\b/.test(h)
		);

		const isKahootHeader =
			answer1Col !== -1 &&
			answer2Col !== -1 &&
			correctCol !== -1 &&
			normalized.some((h) => /time\s*limit/.test(h) || /max\s*120/.test(h));

		if (isKahootHeader) {
			const optionCols = [answer1Col, answer2Col, answer3Col, answer4Col].filter((i) => i !== -1);
			return {
				format: 'kahoot',
				headerRowIndex: r,
				promptCol,
				optionCols,
				correctCol,
				timeLimitCol
			};
		}

		if (answer1Col !== -1 && answer2Col !== -1 && correctCol !== -1) {
			const optionCols = [answer1Col, answer2Col, answer3Col, answer4Col].filter((i) => i !== -1);
			return {
				format: 'mc_table',
				headerRowIndex: r,
				typeCol,
				promptCol,
				optionCols,
				correctCol,
				modelAnswerCol,
				keepOrderCol,
				timeLimitCol
			};
		}

		if (modelAnswerCol !== -1) {
			return {
				format: 'open_table',
				headerRowIndex: r,
				promptCol,
				modelAnswerCol,
				timeLimitCol
			};
		}
	}
	return null;
}

function parseBoolFlag(raw: string): boolean {
	return /^(true|yes|1|y)$/i.test(raw.trim());
}

function parseMcOptionRow(
	rawOptions: readonly string[],
	rawCorrect: string,
	keepOptionOrder?: boolean
): { question: ImportedQuestionInput } | { error: string } {
	const parsed = parseCorrectIndices(rawCorrect, rawOptions.length);
	if ('error' in parsed) return parsed;

	const options: string[] = [];
	const oldToNew = new Map<number, number>();
	for (let i = 0; i < rawOptions.length; i += 1) {
		const trimmed = rawOptions[i].trim();
		if (trimmed.length === 0) continue;
		oldToNew.set(i, options.length);
		options.push(trimmed);
	}

	const remappedCorrect: number[] = [];
	for (const oldIdx of parsed) {
		const mapped = oldToNew.get(oldIdx);
		if (mapped === undefined) {
			return { error: `Correct answer ${oldIdx + 1} points to an empty option.` };
		}
		remappedCorrect.push(mapped);
	}

	return {
		question: {
			kind: 'multiple_choice',
			prompt: '',
			options,
			correctIndices: remappedCorrect.sort((a, b) => a - b),
			...(keepOptionOrder !== undefined ? { keepOptionOrder } : {})
		}
	};
}

function recordValidatedRow(
	rowNumber: number,
	candidate: ImportedQuestionInput,
	valid: ImportedQuestionInput[],
	errors: ImportRowError[]
): boolean {
	const err = validateImportedQuestion(candidate);
	if (err) {
		errors.push({ rowNumber, message: err });
		return false;
	}
	valid.push(candidate);
	return true;
}

/**
 * Parses 2D spreadsheet rows (from `xlsx` `sheet_to_json({ header: 1 })` or CSV/TSV)
 * into validated Review Games questions with row-level error reporting.
 */
export function parseSpreadsheetRows(
	rows: readonly (readonly unknown[])[]
): SpreadsheetParseResult {
	const valid: ImportedQuestionInput[] = [];
	const errors: ImportRowError[] = [];

	const header = detectHeader(rows);

	if (header?.format === 'kahoot') {
		for (let r = header.headerRowIndex + 1; r < rows.length; r += 1) {
			const row = rows[r] ?? [];
			const prompt = cellToString(row[header.promptCol]);
			// Kahoot template ships numbered placeholder rows (e.g. [2], [3] with empty prompt & options).
			if (!prompt && isRowEffectivelyEmpty(row, header.promptCol)) continue;

			const parsedTime =
				header.timeLimitCol !== -1
					? parseOptionalTimeLimitSec(cellToString(row[header.timeLimitCol]))
					: { value: undefined };
			if ('error' in parsedTime) {
				errors.push({ rowNumber: r + 1, message: parsedTime.error });
				continue;
			}

			const rawOptions = header.optionCols.map((col) => cellToString(row[col]));
			const mc = parseMcOptionRow(rawOptions, cellToString(row[header.correctCol]));
			if ('error' in mc) {
				errors.push({ rowNumber: r + 1, message: mc.error });
				continue;
			}
			recordValidatedRow(
				r + 1,
				{
					...mc.question,
					prompt,
					...(parsedTime.value !== undefined ? { timeLimitSec: parsedTime.value } : {})
				},
				valid,
				errors
			);
		}
		return { detectedFormat: 'kahoot', valid, errors };
	}

	if (header?.format === 'mc_table') {
		let hasMc = false;
		let hasOpen = false;
		for (let r = header.headerRowIndex + 1; r < rows.length; r += 1) {
			const row = rows[r] ?? [];
			if (isRowEffectivelyEmpty(row)) continue;

			const parsedTime =
				header.timeLimitCol !== -1
					? parseOptionalTimeLimitSec(cellToString(row[header.timeLimitCol]))
					: { value: undefined };
			if ('error' in parsedTime) {
				errors.push({ rowNumber: r + 1, message: parsedTime.error });
				continue;
			}

			const prompt = cellToString(row[header.promptCol]);
			const rawType = header.typeCol !== -1 ? cellToString(row[header.typeCol]).toLowerCase() : '';
			const isOpen = rawType === 'open' || rawType === 'open_prompt';

			if (isOpen) {
				const modelAnswer =
					header.modelAnswerCol !== -1
						? cellToString(row[header.modelAnswerCol])
						: cellToString(row[header.correctCol]);
				if (
					recordValidatedRow(
						r + 1,
						{
							kind: 'open_prompt',
							prompt,
							modelAnswer,
							...(parsedTime.value !== undefined ? { timeLimitSec: parsedTime.value } : {})
						},
						valid,
						errors
					)
				) {
					hasOpen = true;
				}
				continue;
			}

			const rawOptions = header.optionCols.map((col) => cellToString(row[col]));
			const keepOrder =
				header.keepOrderCol !== -1
					? parseBoolFlag(cellToString(row[header.keepOrderCol]))
					: undefined;
			const mc = parseMcOptionRow(rawOptions, cellToString(row[header.correctCol]), keepOrder);
			if ('error' in mc) {
				errors.push({ rowNumber: r + 1, message: mc.error });
				continue;
			}
			if (
				recordValidatedRow(
					r + 1,
					{
						...mc.question,
						prompt,
						...(parsedTime.value !== undefined ? { timeLimitSec: parsedTime.value } : {})
					},
					valid,
					errors
				)
			) {
				hasMc = true;
			}
		}
		return {
			detectedFormat: hasMc && hasOpen ? 'mixed' : hasOpen ? 'open_table' : 'mc_table',
			valid,
			errors
		};
	}

	if (header?.format === 'open_table') {
		for (let r = header.headerRowIndex + 1; r < rows.length; r += 1) {
			const row = rows[r] ?? [];
			if (isRowEffectivelyEmpty(row)) continue;

			const parsedTime =
				header.timeLimitCol !== -1
					? parseOptionalTimeLimitSec(cellToString(row[header.timeLimitCol]))
					: { value: undefined };
			if ('error' in parsedTime) {
				errors.push({ rowNumber: r + 1, message: parsedTime.error });
				continue;
			}

			recordValidatedRow(
				r + 1,
				{
					kind: 'open_prompt',
					prompt: cellToString(row[header.promptCol]),
					modelAnswer: cellToString(row[header.modelAnswerCol]),
					...(parsedTime.value !== undefined ? { timeLimitSec: parsedTime.value } : {})
				},
				valid,
				errors
			);
		}
		return { detectedFormat: 'open_table', valid, errors };
	}

	// Headerless fallback: 2 columns = Open Prompt, 4–6 columns = MC (Prompt, Opts..., Correct)
	let hasMc = false;
	let hasOpen = false;
	for (let r = 0; r < rows.length; r += 1) {
		const row = rows[r] ?? [];
		if (isRowEffectivelyEmpty(row)) continue;
		const trimmed = row.map(cellToString);
		let lastNonEmpty = trimmed.length - 1;
		while (lastNonEmpty >= 0 && trimmed[lastNonEmpty] === '') lastNonEmpty -= 1;
		const cols = trimmed.slice(0, lastNonEmpty + 1);

		if (cols.length === 2) {
			if (
				recordValidatedRow(
					r + 1,
					{ kind: 'open_prompt', prompt: cols[0], modelAnswer: cols[1] },
					valid,
					errors
				)
			) {
				hasOpen = true;
			}
		} else if (cols.length >= 4 && cols.length <= 6) {
			const prompt = cols[0];
			const rawOptions = cols.slice(1, cols.length - 1);
			const mc = parseMcOptionRow(rawOptions, cols[cols.length - 1]);
			if ('error' in mc) {
				errors.push({ rowNumber: r + 1, message: mc.error });
				continue;
			}
			if (recordValidatedRow(r + 1, { ...mc.question, prompt }, valid, errors)) {
				hasMc = true;
			}
		} else {
			errors.push({
				rowNumber: r + 1,
				message: `Expected 2 columns (Open Prompt) or 4–6 columns (Multiple Choice), found ${cols.length}.`
			});
		}
	}

	return {
		detectedFormat: hasMc && hasOpen ? 'mixed' : hasOpen ? 'open_table' : 'mc_table',
		valid,
		errors
	};
}

/**
 * Parses RFC-4180 CSV or tab-separated TSV text (e.g. pasted from Google Sheets / Excel).
 */
export function parseDelimitedText(text: string): SpreadsheetParseResult {
	const cleaned = text.replace(/^\uFEFF/, '');
	const firstLine = cleaned.split(/\r?\n/).find((l) => l.trim().length > 0) ?? '';
	const delimiter = firstLine.includes('\t') ? '\t' : ',';

	const rows: string[][] = [];
	let currentRow: string[] = [];
	let currentCell = '';
	let inQuotes = false;

	for (let i = 0; i < cleaned.length; i += 1) {
		const ch = cleaned[i];
		const next = cleaned[i + 1];

		if (inQuotes) {
			if (ch === '"' && next === '"') {
				currentCell += '"';
				i += 1;
			} else if (ch === '"') {
				inQuotes = false;
			} else {
				currentCell += ch;
			}
			continue;
		}

		if (ch === '"') {
			inQuotes = true;
		} else if (ch === delimiter) {
			currentRow.push(currentCell);
			currentCell = '';
		} else if (ch === '\r' && next === '\n') {
			currentRow.push(currentCell);
			rows.push(currentRow);
			currentRow = [];
			currentCell = '';
			i += 1;
		} else if (ch === '\n' || ch === '\r') {
			currentRow.push(currentCell);
			rows.push(currentRow);
			currentRow = [];
			currentCell = '';
		} else {
			currentCell += ch;
		}
	}

	if (currentCell.length > 0 || currentRow.length > 0) {
		currentRow.push(currentCell);
		rows.push(currentRow);
	}

	return parseSpreadsheetRows(rows);
}

export function serializeSetExportJson(
	set: ExportedQuestionSetV1['set'],
	questions: readonly ImportedQuestionInput[]
): ExportedQuestionSetV1 {
	return {
		version: 1,
		set: {
			title: set.title,
			...(set.description !== undefined ? { description: set.description } : {}),
			...(set.grade !== undefined ? { grade: set.grade } : {}),
			...(set.track !== undefined ? { track: set.track } : {}),
			...(set.unit !== undefined ? { unit: set.unit } : {}),
			...(set.units !== undefined && set.units.length > 0 ? { units: [...set.units] } : {}),
			tags: [...set.tags]
		},
		questions: questions.map((q) =>
			q.kind === 'multiple_choice'
				? {
						kind: 'multiple_choice',
						prompt: q.prompt,
						options: [...q.options],
						correctIndices: [...q.correctIndices],
						...(q.keepOptionOrder !== undefined ? { keepOptionOrder: q.keepOptionOrder } : {}),
						...(q.timeLimitSec !== undefined ? { timeLimitSec: q.timeLimitSec } : {})
					}
				: {
						kind: 'open_prompt',
						prompt: q.prompt,
						modelAnswer: q.modelAnswer,
						...(q.timeLimitSec !== undefined ? { timeLimitSec: q.timeLimitSec } : {})
					}
		)
	};
}

export function parseSetExportJson(raw: string): {
	data?: ExportedQuestionSetV1;
	valid: ImportedQuestionInput[];
	errors: ImportRowError[];
} {
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch {
		return { valid: [], errors: [{ rowNumber: 1, message: 'Invalid JSON syntax.' }] };
	}

	if (typeof parsed !== 'object' || parsed === null) {
		return { valid: [], errors: [{ rowNumber: 1, message: 'JSON root must be an object.' }] };
	}

	const record = parsed as Record<string, unknown>;
	if (record.version !== 1) {
		return {
			valid: [],
			errors: [{ rowNumber: 1, message: `Unsupported export version: ${String(record.version)}.` }]
		};
	}

	if (!Array.isArray(record.questions)) {
		return { valid: [], errors: [{ rowNumber: 1, message: 'Missing "questions" array.' }] };
	}

	const valid: ImportedQuestionInput[] = [];
	const errors: ImportRowError[] = [];
	for (let i = 0; i < record.questions.length; i += 1) {
		const item = record.questions[i];
		if (typeof item !== 'object' || item === null) {
			errors.push({ rowNumber: i + 1, message: 'Question entry must be an object.' });
			continue;
		}
		const q = item as Record<string, unknown>;
		let candidate: ImportedQuestionInput;
		if (q.kind === 'multiple_choice') {
			if (!Array.isArray(q.options) || !Array.isArray(q.correctIndices)) {
				errors.push({
					rowNumber: i + 1,
					message: 'Multiple choice question requires options and correctIndices arrays.'
				});
				continue;
			}
			candidate = {
				kind: 'multiple_choice',
				prompt: typeof q.prompt === 'string' ? q.prompt : '',
				options: q.options.map(cellToString),
				correctIndices: q.correctIndices.map(Number),
				...(typeof q.keepOptionOrder === 'boolean' ? { keepOptionOrder: q.keepOptionOrder } : {}),
				...(q.timeLimitSec !== undefined
					? { timeLimitSec: typeof q.timeLimitSec === 'number' ? q.timeLimitSec : Number.NaN }
					: {})
			};
		} else if (q.kind === 'open_prompt') {
			candidate = {
				kind: 'open_prompt',
				prompt: typeof q.prompt === 'string' ? q.prompt : '',
				modelAnswer: typeof q.modelAnswer === 'string' ? q.modelAnswer : '',
				...(q.timeLimitSec !== undefined
					? { timeLimitSec: typeof q.timeLimitSec === 'number' ? q.timeLimitSec : Number.NaN }
					: {})
			};
		} else {
			errors.push({ rowNumber: i + 1, message: `Unknown question kind: ${String(q.kind)}.` });
			continue;
		}

		const err = validateImportedQuestion(candidate);
		if (err) {
			errors.push({ rowNumber: i + 1, message: err });
		} else {
			valid.push(candidate);
		}
	}

	const setObj =
		typeof record.set === 'object' && record.set !== null
			? (record.set as Record<string, unknown>)
			: {};
	const validGrades = new Set(['G7', 'G8', 'G9', 'G10']);
	const validTracks = new Set(['CLIL', 'Comm', 'G9', 'H10', 'General']);
	const grade =
		typeof setObj.grade === 'string' && validGrades.has(setObj.grade)
			? (setObj.grade as ExportedQuestionSetV1['set']['grade'])
			: undefined;
	const track =
		typeof setObj.track === 'string' && validTracks.has(setObj.track)
			? (setObj.track as ExportedQuestionSetV1['set']['track'])
			: undefined;
	const unit =
		typeof setObj.unit === 'string' && setObj.unit.trim() ? setObj.unit.trim() : undefined;
	const units = Array.isArray(setObj.units)
		? [
				...new Set(setObj.units.map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 12))
			].sort((a, b) => a - b)
		: undefined;
	const data = serializeSetExportJson(
		{
			title:
				typeof setObj.title === 'string' && setObj.title.trim() ? setObj.title : 'Imported Set',
			...(typeof setObj.description === 'string' ? { description: setObj.description } : {}),
			...(grade !== undefined ? { grade } : {}),
			...(track !== undefined ? { track } : {}),
			...(unit !== undefined ? { unit } : {}),
			...(units !== undefined && units.length > 0 ? { units } : {}),
			tags: Array.isArray(setObj.tags) ? setObj.tags.map(cellToString).filter(Boolean) : []
		},
		valid
	);

	return { data, valid, errors };
}
