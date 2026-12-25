import * as XLSX from 'xlsx';
import {
	parseDelimitedText,
	parseSetExportJson,
	parseSpreadsheetRows,
	type ImportDetectedFormat,
	type ImportRowError,
	type ImportedQuestionInput
} from '$convex/shared/games/import_export';

export type ParsedImportFile = {
	detectedFormat: ImportDetectedFormat | 'json_v1';
	valid: ImportedQuestionInput[];
	errors: ImportRowError[];
};

/**
 * Parses an uploaded `.xlsx`, `.xls`, `.csv`, `.tsv`, or `.json` file in the browser
 * so teachers get instant row-level validation before sending questions to Convex.
 */
export async function parseQuestionImportFile(file: File): Promise<ParsedImportFile> {
	const name = file.name.toLowerCase();

	if (name.endsWith('.json')) {
		const text = await file.text();
		const result = parseSetExportJson(text);
		return {
			detectedFormat: 'json_v1',
			valid: result.valid,
			errors: result.errors
		};
	}

	if (name.endsWith('.csv') || name.endsWith('.tsv') || name.endsWith('.txt')) {
		const text = await file.text();
		return parseDelimitedText(text);
	}

	const buffer = await file.arrayBuffer();
	const workbook = XLSX.read(buffer, { type: 'array' });
	const firstSheetName = workbook.SheetNames[0];
	if (!firstSheetName) {
		return {
			detectedFormat: 'mc_table',
			valid: [],
			errors: [{ rowNumber: 1, message: 'Workbook contains no sheets.' }]
		};
	}
	const worksheet = workbook.Sheets[firstSheetName];
	const rows = XLSX.utils.sheet_to_json<unknown[]>(worksheet, { header: 1, defval: '' });
	return parseSpreadsheetRows(rows);
}
