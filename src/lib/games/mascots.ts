export type ArcadeMascot = {
	id: string;
	name: string;
	color: string;
	accent: string;
	shape:
		| 'star'
		| 'bolt'
		| 'crown'
		| 'shield'
		| 'gem'
		| 'flame'
		| 'wave'
		| 'paw'
		| 'rocket'
		| 'heart'
		| 'comet'
		| 'leaf'
		| 'sun';
};

/**
 * 13 original Brawl-inspired arcade mascots (zero copyrighted Supercell IP).
 */
export const ARCADE_MASCOTS: readonly ArcadeMascot[] = [
	{ id: 'blaze', name: 'Blaze', color: '#ef4444', accent: '#fde047', shape: 'flame' },
	{ id: 'nova', name: 'Nova', color: '#3b82f6', accent: '#a5f3fc', shape: 'star' },
	{ id: 'pip', name: 'Pip', color: '#10b981', accent: '#d9f99d', shape: 'leaf' },
	{ id: 'volt', name: 'Volt', color: '#f59e0b', accent: '#fef08a', shape: 'bolt' },
	{ id: 'roxy', name: 'Roxy', color: '#ec4899', accent: '#fbcfe8', shape: 'heart' },
	{ id: 'rex', name: 'Rex', color: '#8b5cf6', accent: '#ddd6fe', shape: 'crown' },
	{ id: 'tank', name: 'Tank', color: '#64748b', accent: '#cbd5e1', shape: 'shield' },
	{ id: 'koi', name: 'Koi', color: '#06b6d4', accent: '#cffafe', shape: 'wave' },
	{ id: 'jinx', name: 'Jinx', color: '#d946ef', accent: '#f5d0fe', shape: 'gem' },
	{ id: 'rocket', name: 'Rocket', color: '#f97316', accent: '#ffedd5', shape: 'rocket' },
	{ id: 'milo', name: 'Milo', color: '#84cc16', accent: '#ecfccb', shape: 'paw' },
	{ id: 'echo', name: 'Echo', color: '#6366f1', accent: '#c7d2fe', shape: 'comet' },
	{ id: 'zest', name: 'Zest', color: '#eab308', accent: '#fef9c3', shape: 'sun' }
] as const;

export const DEFAULT_TEAM_NAMES = [
	'Red Sharks',
	'Blue Bolts',
	'Green Foxes',
	'Gold Lions',
	'Pink Stars',
	'Purple Owls',
	'Cyan Hawks',
	'Orange Tigers',
	'Lime Frogs',
	'Indigo Wolves',
	'Coral Crabs',
	'Teal Dolphins',
	'Amber Bears',
	'Violet Bats',
	'Sky Falcons',
	'Mint Pandas'
] as const;

const MASCOT_BY_ID = new Map<string, ArcadeMascot>(ARCADE_MASCOTS.map((m) => [m.id, m]));

export function getMascot(id: string): ArcadeMascot {
	return MASCOT_BY_ID.get(id) ?? ARCADE_MASCOTS[0];
}
