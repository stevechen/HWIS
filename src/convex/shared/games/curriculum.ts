/**
 * Canonical ESL curriculum book tag presets and unit range (1–12),
 * sourced from `HWIS-ESL/90-System/Docs/Curriculum Book Map.md`.
 */

export type CurriculumBookGroup = {
	label: string;
	books: readonly string[];
};

export const CURRICULUM_BOOK_GROUPS: readonly CurriculumBookGroup[] = [
	{
		label: 'CLIL',
		books: [
			'Oxford Discover 1',
			'Oxford Discover 2',
			'Oxford Discover 3',
			'Oxford Discover 4',
			'Oxford Discover 5',
			'Starlight 1 & 2'
		]
	},
	{
		label: 'Communication (G7–G8)',
		books: ['Phonics A & B', 'Speak Beginner 3', 'Speak 1', 'Active Intro', 'Active 1', 'Active 2']
	},
	{
		label: 'Stretch (G9)',
		books: ['Stretch Starter', 'Stretch 1', 'Stretch 2', 'Stretch 3']
	}
] as const;

export const CURRICULUM_UNITS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;

export const PRESET_BOOK_TAGS: readonly string[] = CURRICULUM_BOOK_GROUPS.flatMap((group) =>
	group.books.map((book) => book.toLowerCase())
);

const PRESET_TAG_LABEL_MAP = new Map<string, string>(
	CURRICULUM_BOOK_GROUPS.flatMap((group) =>
		group.books.map((book) => [book.toLowerCase(), book] as const)
	)
);

export function isPresetBookTag(tag: string): boolean {
	return PRESET_TAG_LABEL_MAP.has(tag.trim().toLowerCase());
}

/**
 * Formats a normalized tag for display: preset curriculum books render with
 * their canonical title casing; custom tags render prefixed with `#`.
 */
export function formatTagLabel(tag: string): string {
	const cleaned = tag.trim().toLowerCase();
	return PRESET_TAG_LABEL_MAP.get(cleaned) ?? `#${cleaned}`;
}

/**
 * Validates, deduplicates, and sorts multi-selected unit numbers (1–12).
 */
export function normalizeUnits(raw?: readonly number[]): number[] {
	if (!raw || raw.length === 0) return [];
	const seen = new Set<number>();
	for (const value of raw) {
		if (!Number.isInteger(value) || value < 1 || value > 12) {
			throw new Error(`Unit "${value}" must be a whole number from 1 to 12.`);
		}
		seen.add(value);
	}
	return [...seen].sort((a, b) => a - b);
}

/**
 * Formats a sorted list of unit numbers compactly (e.g. `Unit 3`, `Units 1–3`,
 * `Units 1–2, 5–6`).
 */
export function formatUnitsSummary(units?: readonly number[]): string {
	if (!units || units.length === 0) return '';
	const sorted = [...new Set(units)].sort((a, b) => a - b);
	if (sorted.length === 1) return `Unit ${sorted[0]}`;

	const ranges: string[] = [];
	let start = sorted[0];
	let end = sorted[0];
	for (let i = 1; i < sorted.length; i += 1) {
		if (sorted[i] === end + 1) {
			end = sorted[i];
		} else {
			ranges.push(start === end ? `${start}` : `${start}–${end}`);
			start = sorted[i];
			end = sorted[i];
		}
	}
	ranges.push(start === end ? `${start}` : `${start}–${end}`);
	return `Units ${ranges.join(', ')}`;
}
