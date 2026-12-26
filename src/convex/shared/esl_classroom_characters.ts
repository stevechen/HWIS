export type ClassroomCharacterCategory = 'animal' | 'monster' | 'hero';
export type ClassroomCharacterTier = 'standard' | 'unlockable';
export type ClassroomCharacterSource = 'polygrove' | 'fab' | 'procedural';

export interface ClassroomCharacterSpec {
	id: string;
	name: string;
	category: ClassroomCharacterCategory;
	tier: ClassroomCharacterTier;
	unlockCost?: number;
	source: ClassroomCharacterSource;
	accentColor: string;
	modelPath?: string;
	yawOffset?: number;
	thumbnailPath: string;
}

export interface ClassroomCharacterCredit {
	title: string;
	attribution: string;
	license: string;
	url: string;
}

export const CLASSROOM_CHARACTER_CREDITS: readonly ClassroomCharacterCredit[] = [
	{
		title: 'Low Poly Blocky Animals — Free Pack',
		attribution:
			'Low Poly Blocky Animals — Free Pack by POLYGROVE Studio — fab.com/sellers/POLYGROVE (CC BY 4.0)',
		license: 'CC BY 4.0',
		url: 'https://creativecommons.org/licenses/by/4.0/'
	},
	{
		title: 'Quirky Series — FREE Animals Pack',
		attribution:
			'Quirky Series — FREE Animals Pack by Omabuarts Studio, used internally for school classroom display.',
		license: 'Quirky Series Free (internal use)',
		url: 'https://omabuarts.com/'
	},
	{
		title: 'Unlockable Hero Models',
		attribution:
			'Special hero models sourced from Fab.com and Sketchfab for internal school classroom use only.',
		license: 'Fab / Sketchfab Standard (internal use)',
		url: 'https://www.fab.com/'
	}
] as const;

export const CLASSROOM_CHARACTER_ASSET_PREFIX = '/api/esl/classroom-assets';

function polygroveAnimal(id: string, name: string, accentColor: string): ClassroomCharacterSpec {
	return {
		id,
		name,
		category: 'animal',
		tier: 'standard',
		source: 'polygrove',
		accentColor,
		modelPath: `/classroom/models/${id}.glb`,
		thumbnailPath: `/classroom/thumbnails/${id}.webp`
	};
}

function proceduralChar(
	id: string,
	name: string,
	category: 'animal' | 'monster',
	accentColor: string
): ClassroomCharacterSpec {
	return {
		id,
		name,
		category,
		tier: 'standard',
		source: 'procedural',
		accentColor,
		thumbnailPath: `/classroom/thumbnails/${id}.webp`
	};
}

function unlockableHero(
	id: string,
	name: string,
	accentColor: string,
	unlockCost = 30
): ClassroomCharacterSpec {
	return {
		id,
		name,
		category: 'hero',
		tier: 'unlockable',
		unlockCost,
		source: 'fab',
		accentColor,
		modelPath: `${CLASSROOM_CHARACTER_ASSET_PREFIX}/models/${id}.glb`,
		thumbnailPath: `/classroom/thumbnails/${id}.webp`
	};
}

/**
 * 63 unique classroom characters:
 * - 9 converted POLYGROVE CC BY 4.0 blocky animals
 * - 15 procedural blocky animals
 * - 12 procedural blocky monsters/critters
 * - 27 unlockable special/hero models (never randomly auto-assigned)
 */
export const CLASSROOM_CHARACTERS: readonly ClassroomCharacterSpec[] = [
	// 9 POLYGROVE CC BY 4.0 animals
	polygroveAnimal('cat', 'Cat', '#f59e0b'),
	polygroveAnimal('cow', 'Cow', '#94a3b8'),
	polygroveAnimal('flamingo', 'Flamingo', '#f472b6'),
	polygroveAnimal('fox', 'Fox', '#f97316'),
	polygroveAnimal('llama', 'Llama', '#d6d3d1'),
	polygroveAnimal('monkey', 'Monkey', '#b45309'),
	polygroveAnimal('owl', 'Owl', '#a16207'),
	polygroveAnimal('penguin', 'Penguin', '#38bdf8'),
	polygroveAnimal('rabbit', 'Rabbit', '#fbcfe8'),

	// 15 procedural blocky animals
	proceduralChar('panda', 'Panda', 'animal', '#64748b'),
	proceduralChar('shiba', 'Shiba', 'animal', '#f59e0b'),
	proceduralChar('frog', 'Frog', 'animal', '#22c55e'),
	proceduralChar('duck', 'Duck', 'animal', '#facc15'),
	proceduralChar('capybara', 'Capybara', 'animal', '#a16207'),
	proceduralChar('bear', 'Bear', 'animal', '#92400e'),
	proceduralChar('red_panda', 'Red Panda', 'animal', '#ea580c'),
	proceduralChar('axolotl', 'Axolotl', 'animal', '#fb7185'),
	proceduralChar('dino', 'Dino', 'animal', '#10b981'),
	proceduralChar('shark', 'Shark', 'animal', '#0ea5e9'),
	proceduralChar('octopus', 'Octopus', 'animal', '#a855f7'),
	proceduralChar('bee', 'Bee', 'animal', '#eab308'),
	proceduralChar('koala', 'Koala', 'animal', '#9ca3af'),
	proceduralChar('turtle', 'Turtle', 'animal', '#16a34a'),
	proceduralChar('whale', 'Whale', 'animal', '#2563eb'),

	// 12 procedural blocky monsters / critters
	proceduralChar('slime', 'Slime', 'monster', '#34d399'),
	proceduralChar('dragon', 'Dragon', 'monster', '#ef4444'),
	proceduralChar('ghost', 'Ghost', 'monster', '#cbd5e1'),
	proceduralChar('yeti', 'Yeti', 'monster', '#7dd3fc'),
	proceduralChar('robot', 'Robot', 'monster', '#60a5fa'),
	proceduralChar('alien', 'Alien', 'monster', '#84cc16'),
	proceduralChar('cyclops', 'Cyclops', 'monster', '#8b5cf6'),
	proceduralChar('mushroom', 'Mushroom', 'monster', '#f43f5e'),
	proceduralChar('cactus', 'Cactus', 'monster', '#15803d'),
	proceduralChar('golem', 'Golem', 'monster', '#78716c'),
	proceduralChar('kitsune', 'Kitsune', 'monster', '#f97316'),
	proceduralChar('pumpkin', 'Pumpkin', 'monster', '#fb923c'),

	// 28 unlockable heroes / special models (never randomly auto-assigned)
	unlockableHero('mini_knight', 'Mini Knight', '#3b82f6'),
	unlockableHero('scout_bot', 'Scout Bot', '#06b6d4'),
	unlockableHero('spooky_cat', 'Spooky Cat', '#cbd5e1'),
	unlockableHero('mocha_cat', 'Mocha Cat', '#d97706'),

	// Quirky Series animated animals (8)
	unlockableHero('colobus', 'Colobus', '#475569'),
	unlockableHero('quirky_gecko', 'Gecko', '#65a30d'),
	unlockableHero('herring', 'Herring', '#0284c7'),
	unlockableHero('inkfish', 'Squid', '#7c3aed'),
	unlockableHero('muskrat', 'Muskrat', '#d97706'),
	unlockableHero('pudu', 'Pudu', '#92400e'),
	unlockableHero('sparrow', 'Sparrow', '#a16207'),
	unlockableHero('taipan', 'Taipan', '#dc2626'),

	// Additional unlockable heroes, critters & bots (16)
	unlockableHero('cyber_bot', 'Cyber Bot', '#f97316'),
	unlockableHero('samurai', 'Samurai', '#14b8a6'),
	unlockableHero('retro_bot', 'Retro Bot', '#64748b'),
	unlockableHero('mecha_boss', 'Mecha Bot', '#eab308'),
	unlockableHero('blue_monster', 'Blue Monster', '#22d3ee'),
	unlockableHero('skeleton', 'Skeleton', '#e7e5e4'),
	unlockableHero('royal_slime', 'Royal Slime', '#22c55e'),
	unlockableHero('rig_bot', 'Vintage Bot', '#38bdf8'),
	unlockableHero('mini_robo', 'Mini Robo', '#06b6d4'),
	unlockableHero('space_alien', 'Space Alien', '#4ade80'),
	unlockableHero('max_bot', 'Max Bot', '#94a3b8'),
	unlockableHero('spider_bot', 'Spider Bot', '#0ea5e9'),
	unlockableHero('boo_ghost', 'Boo', '#f1f5f9'),
	unlockableHero('goofy_green', 'UFO Alien', '#84cc16'),
	unlockableHero('guard_bot', 'Guard Bot', '#a855f7'),
	unlockableHero('utility_robot', 'Utility Bot', '#eab308')
] as const;

export const STANDARD_CLASSROOM_CHARACTERS: readonly ClassroomCharacterSpec[] =
	CLASSROOM_CHARACTERS.filter((character) => character.tier === 'standard');

export const UNLOCKABLE_CLASSROOM_CHARACTERS: readonly ClassroomCharacterSpec[] =
	CLASSROOM_CHARACTERS.filter((character) => character.tier === 'unlockable');

const CHARACTER_BY_ID = new Map<string, ClassroomCharacterSpec>(
	CLASSROOM_CHARACTERS.map((character) => [character.id, character])
);

export function isValidClassroomCharacterId(id: string): boolean {
	return CHARACTER_BY_ID.has(id);
}

export function getClassroomCharacter(id?: string | null): ClassroomCharacterSpec {
	if (id) {
		const match = CHARACTER_BY_ID.get(id);
		if (match) return match;
	}
	return STANDARD_CLASSROOM_CHARACTERS[0];
}

export function effectiveCharacterRedeemCost(
	character: ClassroomCharacterSpec,
	baseCost: number
): number {
	if (character.tier === 'unlockable') {
		return Math.max(baseCost, character.unlockCost ?? baseCost);
	}
	return baseCost;
}

function fnv1aHash(input: string): number {
	let hash = 0x811c9dc5;
	for (let i = 0; i < input.length; i++) {
		hash ^= input.charCodeAt(i);
		hash = Math.imul(hash, 0x01000193);
	}
	return hash >>> 0;
}

/**
 * Stable deterministic character fallback from the standard pool (never returns unlockables).
 */
export function deterministicCharacterForStudent(
	studentId: string,
	usedIds?: ReadonlySet<string>
): string {
	const pool = STANDARD_CLASSROOM_CHARACTERS;
	const start = fnv1aHash(studentId) % pool.length;
	if (!usedIds || usedIds.size >= pool.length) {
		return pool[start].id;
	}
	for (let offset = 0; offset < pool.length; offset++) {
		const candidate = pool[(start + offset) % pool.length];
		if (!usedIds.has(candidate.id)) return candidate.id;
	}
	return pool[start].id;
}

function pickRandomIndex(length: number, rng: () => number): number {
	if (length <= 1) return 0;
	const value = rng();
	const clamped = Math.min(Math.max(value, 0), 0.9999999);
	return Math.floor(clamped * length);
}

function shuffleArray<T>(items: readonly T[], rng: () => number): T[] {
	const copy = [...items];
	for (let i = copy.length - 1; i > 0; i--) {
		const j = pickRandomIndex(i + 1, rng);
		const tmp = copy[i];
		copy[i] = copy[j];
		copy[j] = tmp;
	}
	return copy;
}

/**
 * Keeps valid existing assignments (including unlockables), drops invalid IDs,
 * and fills missing active students randomly from unused standard characters first.
 */
export function assignMissingStudentCharacters(args: {
	studentIds: readonly string[];
	existing: Readonly<Record<string, string>>;
	rng?: () => number;
}): { next: Record<string, string>; changed: boolean } {
	const rng = args.rng ?? Math.random;
	const next: Record<string, string> = {};
	let changed = false;

	for (const [studentId, characterId] of Object.entries(args.existing)) {
		if (isValidClassroomCharacterId(characterId)) {
			next[studentId] = characterId;
		} else {
			changed = true;
		}
	}

	const usedIds = new Set<string>(Object.values(next));
	const standardIds = STANDARD_CLASSROOM_CHARACTERS.map((c) => c.id);
	let availablePool = shuffleArray(
		standardIds.filter((id) => !usedIds.has(id)),
		rng
	);

	for (const studentId of args.studentIds) {
		if (next[studentId] && isValidClassroomCharacterId(next[studentId])) {
			continue;
		}
		if (availablePool.length === 0) {
			availablePool = shuffleArray(standardIds, rng);
		}
		const chosen = availablePool.pop() ?? standardIds[0];
		next[studentId] = chosen;
		usedIds.add(chosen);
		changed = true;
	}

	return { next, changed };
}

/**
 * Re-rolls every active student uniquely from the standard pool (unlockables excluded).
 */
export function rerollAllStudentCharacters(args: {
	studentIds: readonly string[];
	rng?: () => number;
}): Record<string, string> {
	const rng = args.rng ?? Math.random;
	const standardIds = STANDARD_CLASSROOM_CHARACTERS.map((c) => c.id);
	let pool = shuffleArray(standardIds, rng);
	const next: Record<string, string> = {};

	for (const studentId of args.studentIds) {
		if (pool.length === 0) {
			pool = shuffleArray(standardIds, rng);
		}
		next[studentId] = pool.pop() ?? standardIds[0];
	}

	return next;
}

export type CharacterChangeResult =
	| { ok: true; next: Record<string, string>; swappedWithStudentId: string | null }
	| { ok: false; error: string };

/**
 * Validates and resolves a single student's character change against active cohort owners.
 */
export function resolveCharacterAssignmentChange(args: {
	existing: Readonly<Record<string, string>>;
	activeStudentIds?: readonly string[];
	studentId: string;
	characterId: string;
	mode: 'strict_unique' | 'allow_swap';
	rng?: () => number;
}): CharacterChangeResult {
	if (!isValidClassroomCharacterId(args.characterId)) {
		return { ok: false, error: 'Unknown character ID.' };
	}

	const next: Record<string, string> = { ...args.existing };
	const previousCharacterId =
		next[args.studentId] && isValidClassroomCharacterId(next[args.studentId])
			? next[args.studentId]
			: undefined;

	if (previousCharacterId === args.characterId) {
		return { ok: false, error: 'Student already has this character.' };
	}

	const activeSet = args.activeStudentIds ? new Set(args.activeStudentIds) : null;
	const ownerEntry = Object.entries(next).find(
		([otherId, otherCharId]) =>
			otherId !== args.studentId &&
			otherCharId === args.characterId &&
			(activeSet === null || activeSet.has(otherId))
	);

	if (ownerEntry) {
		const [ownerId] = ownerEntry;
		if (args.mode === 'strict_unique') {
			return { ok: false, error: 'That character is already taken by another student.' };
		}
		if (previousCharacterId) {
			next[ownerId] = previousCharacterId;
		} else {
			const usedIds = new Set(Object.values(next));
			usedIds.add(args.characterId);
			const fallbackPool = STANDARD_CLASSROOM_CHARACTERS.map((c) => c.id).filter(
				(id) => !usedIds.has(id)
			);
			const rng = args.rng ?? Math.random;
			next[ownerId] =
				fallbackPool.length > 0
					? fallbackPool[pickRandomIndex(fallbackPool.length, rng)]
					: deterministicCharacterForStudent(ownerId);
		}
		next[args.studentId] = args.characterId;
		return { ok: true, next, swappedWithStudentId: ownerId };
	}

	next[args.studentId] = args.characterId;
	return { ok: true, next, swappedWithStudentId: null };
}

/**
 * Resolves live classroom character IDs for a roster of student IDs.
 * Keeps valid persisted assignments and assigns deterministic, non-colliding
 * fallbacks for unassigned students (matching the live classroom board).
 */
export function resolveRosterStudentCharacters(args: {
	studentIds: readonly string[];
	persisted?: Readonly<Record<string, string>> | null;
}): Record<string, string> {
	const persisted = args.persisted ?? {};
	const used = new Set<string>();
	for (const charId of Object.values(persisted)) {
		if (isValidClassroomCharacterId(charId)) {
			used.add(charId);
		}
	}

	const resolved: Record<string, string> = {};
	for (const studentId of args.studentIds) {
		if (resolved[studentId] !== undefined) continue;
		const assigned = persisted[studentId];
		if (assigned && isValidClassroomCharacterId(assigned)) {
			resolved[studentId] = assigned;
		} else {
			const fallback = deterministicCharacterForStudent(studentId, used);
			resolved[studentId] = fallback;
			used.add(fallback);
		}
	}
	return resolved;
}
