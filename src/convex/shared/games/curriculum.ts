/**
 * Canonical ESL curriculum book tag presets and unit range (1–12),
 * sourced from `HWIS-ESL/90-System/Docs/Curriculum Book Map.md` and
 * `ESL Program Guide - Instructional Materials.md`.
 */

import { normalizeEslLevel, type EslClassType, type EslLevel } from '../esl_cohorts';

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
	},
	{
		label: 'Senior (G10)',
		// Voices! is self-published material.
		books: ['Voices!']
	}
] as const;

export const LEGACY_G10_BOOK_TAG = 'american english file 1';
export const CURRENT_G10_BOOK_TAG = 'voices!';

const JUNIOR_BOOK_BY_TRACK_AND_LEVEL: Readonly<Record<string, Readonly<Record<EslLevel, string>>>> =
	{
		'7:CLIL': {
			'Pre-Elementary': 'Starlight 1 & 2',
			Elementary: 'Oxford Discover 1',
			Basic: 'Oxford Discover 2',
			Intermediate: 'Oxford Discover 3',
			Advanced: 'Oxford Discover 4'
		},
		'7:Comm': {
			'Pre-Elementary': 'Phonics A & B',
			Elementary: 'Speak Beginner 3',
			Basic: 'Speak 1',
			Intermediate: 'Active Intro',
			Advanced: 'Active 1'
		},
		'8:CLIL': {
			'Pre-Elementary': 'Oxford Discover 1',
			Elementary: 'Oxford Discover 2',
			Basic: 'Oxford Discover 3',
			Intermediate: 'Oxford Discover 4',
			Advanced: 'Oxford Discover 5'
		},
		'8:Comm': {
			'Pre-Elementary': 'Speak Beginner 3',
			Elementary: 'Speak 1',
			Basic: 'Active Intro',
			Intermediate: 'Active 1',
			Advanced: 'Active 2'
		},
		'9:G9': {
			'Pre-Elementary': 'Active Intro',
			Elementary: 'Stretch Starter',
			Basic: 'Stretch 1',
			Intermediate: 'Stretch 2',
			Advanced: 'Stretch 3'
		}
	};

/**
 * Resolves the canonical textbook title for an ESL class per
 * `Curriculum Book Map.md` & `ESL Program Guide - Instructional Materials.md`,
 * or `null` when the grade/level/type combination has no mapped book.
 */
export function curriculumBookForClass(args: {
	grade: number;
	level?: string | null;
	classType: EslClassType;
}): string | null {
	if (args.grade === 10 || args.classType === 'H10A' || args.classType === 'H10B') {
		return 'Voices!';
	}
	const level = args.level ? normalizeEslLevel(args.level) : null;
	if (!level) return null;

	const key =
		args.grade === 9 || args.classType === 'G9' ? '9:G9' : `${args.grade}:${args.classType}`;
	return JUNIOR_BOOK_BY_TRACK_AND_LEVEL[key]?.[level] ?? null;
}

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

export const PRESET_TOPIC_LABELS = ['Grammar', 'Vocab', 'Writing/Word Study'] as const;

export const PRESET_TOPIC_TAGS: readonly string[] = PRESET_TOPIC_LABELS.map((label) =>
	label.toLowerCase()
);

const PRESET_TOPIC_LABEL_MAP = new Map<string, string>(
	PRESET_TOPIC_LABELS.map((label) => [label.toLowerCase(), label] as const)
);

export function isPresetTopicTag(tag: string): boolean {
	return PRESET_TOPIC_LABEL_MAP.has(tag.trim().toLowerCase());
}

/**
 * Formats a normalized tag for display: preset curriculum books and topic tags
 * render with their canonical title casing; custom tags render prefixed with `#`.
 */
export function formatTagLabel(tag: string): string {
	const cleaned = tag.trim().toLowerCase();
	return PRESET_TAG_LABEL_MAP.get(cleaned) ?? PRESET_TOPIC_LABEL_MAP.get(cleaned) ?? `#${cleaned}`;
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
