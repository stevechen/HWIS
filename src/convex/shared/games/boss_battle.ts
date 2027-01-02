import { shuffleQuestionOptions, type Rng, type TeacherOverrideAction } from './brawl_arena';
import type {
	BossBattleAction,
	BossBattleBossAttackKind,
	BossBattleConfig,
	BossBattleDifficulty,
	BossBattleHeroId,
	BossBattleMoveId,
	BossBattleOutcome,
	BossBattlePhase,
	BossBattleStageId,
	BossBattleState,
	BossBattleUndoFrame,
	QuestionSnapshot,
	TeamSetup,
	TeamState
} from './types';

export const BOSS_BATTLE_HERO_IDS: readonly BossBattleHeroId[] = [
	'aegis',
	'lyra',
	'kael',
	'freya',
	'ren',
	'sora'
];

export type BossBattleHeroMeta = {
	id: BossBattleHeroId;
	name: string;
	title: string;
	gender: 'male' | 'female';
	color: string;
	accent: string;
	weaponLabel: string;
};

export const BOSS_BATTLE_HERO_META: Record<BossBattleHeroId, BossBattleHeroMeta> = {
	aegis: {
		id: 'aegis',
		name: 'Sir Aegis',
		title: 'Arcane Knight',
		gender: 'male',
		color: '#2563eb',
		accent: '#38bdf8',
		weaponLabel: 'Rune Broadsword'
	},
	lyra: {
		id: 'lyra',
		name: 'Lyra',
		title: 'Starlight Mage',
		gender: 'female',
		color: '#7c3aed',
		accent: '#e879f9',
		weaponLabel: 'Crescent Star Staff'
	},
	kael: {
		id: 'kael',
		name: 'Kael',
		title: 'Emerald Ranger',
		gender: 'male',
		color: '#0f766e',
		accent: '#2dd4bf',
		weaponLabel: 'Crystal Shortbow'
	},
	freya: {
		id: 'freya',
		name: 'Freya',
		title: 'Sun Valkyrie',
		gender: 'female',
		color: '#dc2626',
		accent: '#fbbf24',
		weaponLabel: 'Sun Halberd'
	},
	ren: {
		id: 'ren',
		name: 'Ren',
		title: 'Storm Shinobi',
		gender: 'male',
		color: '#4f46e5',
		accent: '#22d3ee',
		weaponLabel: 'Dual Storm Katanas'
	},
	sora: {
		id: 'sora',
		name: 'Sora',
		title: 'Ember Mage',
		gender: 'female',
		color: '#ea580c',
		accent: '#fde047',
		weaponLabel: 'Solar Flame Staff'
	}
};

export function isBossBattleHeroId(value: string | undefined): value is BossBattleHeroId {
	return (
		value === 'aegis' ||
		value === 'lyra' ||
		value === 'kael' ||
		value === 'freya' ||
		value === 'ren' ||
		value === 'sora'
	);
}

export function resolveBossBattleHeroId(
	mascotId: string | undefined,
	teamIndex: number
): BossBattleHeroId {
	if (isBossBattleHeroId(mascotId)) return mascotId;
	const safeIdx = Math.max(0, Math.floor(teamIndex));
	return BOSS_BATTLE_HERO_IDS[safeIdx % BOSS_BATTLE_HERO_IDS.length];
}

export type BossBattleStageMeta = {
	id: BossBattleStageId;
	name: string;
	subtitle: string;
	element: 'fire' | 'ice' | 'void';
	defaultAttackOrder: readonly BossBattleBossAttackKind[];
	attackNames: Record<BossBattleBossAttackKind, string>;
};

export const BOSS_BATTLE_STAGES: readonly BossBattleStageMeta[] = [
	{
		id: 'cinderjaw',
		name: 'Cinderjaw',
		subtitle: 'Volcanic Golem',
		element: 'fire',
		defaultAttackOrder: ['crush_charge', 'meteor_rain', 'energy_beam'],
		attackNames: {
			crush_charge: 'Magma Crush',
			meteor_rain: 'Ember Meteor',
			energy_beam: 'Inferno Beam'
		}
	},
	{
		id: 'glacius',
		name: 'Glacius',
		subtitle: 'Frostbound Titan',
		element: 'ice',
		defaultAttackOrder: ['meteor_rain', 'crush_charge', 'energy_beam'],
		attackNames: {
			crush_charge: 'Glacier Charge',
			meteor_rain: 'Icicle Barrage',
			energy_beam: 'Permafrost Ray'
		}
	},
	{
		id: 'malakor',
		name: 'Malakor',
		subtitle: 'Void Dragon-Lord',
		element: 'void',
		defaultAttackOrder: ['energy_beam', 'crush_charge', 'meteor_rain'],
		attackNames: {
			crush_charge: 'Oblivion Cleave',
			meteor_rain: 'Void Comets',
			energy_beam: 'Darkstar Beam'
		}
	}
] as const;

export function getBossBattleStage(stageIndex?: number): BossBattleStageMeta {
	const safe = Math.max(0, Math.min(BOSS_BATTLE_STAGES.length - 1, Math.floor(stageIndex ?? 0)));
	return BOSS_BATTLE_STAGES[safe];
}

/**
 * Split total raid HP into 3 escalating stage HPs rounded to 50, summing cleanly to total.
 */
export function computeBossStageHps(totalHp: number): [number, number, number] {
	const safeTotal = Math.max(300, Math.round(totalHp / 50) * 50);
	const stage1 = Math.max(100, Math.round((safeTotal * 0.25) / 50) * 50);
	const stage2 = Math.max(100, Math.round((safeTotal * 0.35) / 50) * 50);
	const stage3 = Math.max(100, safeTotal - stage1 - stage2);
	return [stage1, stage2, stage3];
}

export const BOSS_BATTLE_MIN_TEAMS = 2;
export const BOSS_BATTLE_MAX_TEAMS = 16;
export const BOSS_BATTLE_MAX_QUESTIONS = 200;
export const MAX_UNDO_FRAMES = 15;

export const DEFAULT_BOSS_BATTLE_CONFIG: BossBattleConfig = {
	templateId: 'boss_battle',
	difficulty: 'standard',
	shieldMax: 5,
	enrageEnabled: true,
	recycleQuestions: false,
	defaultTeamCount: 4
};

export const BOSS_DIFFICULTY_TARGET_HITS: Record<BossBattleDifficulty, number> = {
	quick: 8,
	standard: 12,
	epic: 16
};

export const BOSS_MOVE_BASE_DAMAGE = {
	strike: 100,
	critHit: 180,
	critGlance: 45,
	shield: 60
} as const;

export const BOSS_CRIT_CHANCE = 0.65;
export const BOSS_ENRAGE_DAMAGE_MULTIPLIER = 1.25;
export const BOSS_SLAM_TEAM_PENALTY = 25;
export const BOSS_ENRAGED_SLAM_TEAM_PENALTY = 50;
export const BOSS_FULL_SHIELD_BONUS_POINTS = 100;

const VALID_DIFFICULTIES: readonly string[] = ['quick', 'standard', 'epic'];
const VALID_SHIELD_MAX: readonly number[] = [0, 3, 5, 7];
const VALID_TIMER_OVERRIDES: readonly number[] = [0, 15, 30, 60];

export function validateBossBattleConfig(config: BossBattleConfig): string | null {
	if (!VALID_DIFFICULTIES.includes(config.difficulty)) {
		return 'Difficulty must be quick, standard, or epic.';
	}
	if (!VALID_SHIELD_MAX.includes(config.shieldMax)) {
		return 'Party shields must be Off (0), 3, 5, or 7.';
	}
	if (
		!Number.isInteger(config.defaultTeamCount) ||
		config.defaultTeamCount < BOSS_BATTLE_MIN_TEAMS ||
		config.defaultTeamCount > BOSS_BATTLE_MAX_TEAMS
	) {
		return `Team count must be between ${BOSS_BATTLE_MIN_TEAMS} and ${BOSS_BATTLE_MAX_TEAMS}.`;
	}
	if (config.timerSec !== undefined && !VALID_TIMER_OVERRIDES.includes(config.timerSec)) {
		return 'Timer must be Per-question, Off, 15s, 30s, or 60s.';
	}
	return null;
}

export function computeBossMaxHp(
	difficulty: BossBattleDifficulty,
	questionCount: number,
	recycleQuestions: boolean
): number {
	const targetHits = BOSS_DIFFICULTY_TARGET_HITS[difficulty];
	const hits = recycleQuestions
		? targetHits
		: Math.max(4, Math.min(targetHits, Math.ceil(Math.max(1, questionCount) * 0.8)));
	return hits * 100;
}

export function computeComboMultiplier(combo: number): number {
	const bonusSteps = Math.min(Math.max(0, Math.floor(combo) - 1), 5);
	return Number((1 + bonusSteps * 0.15).toFixed(2));
}

function scaleAttackDamage(base: number, combo: number, bossEnraged: boolean): number {
	const comboMult = computeComboMultiplier(combo);
	const enrageMult = bossEnraged ? BOSS_ENRAGE_DAMAGE_MULTIPLIER : 1;
	return Math.max(1, Math.round(base * comboMult * enrageMult));
}

export function previewMoveDamage(
	moveId: BossBattleMoveId,
	combo: number,
	bossEnraged: boolean
): { min: number; max: number; expected: number } {
	if (moveId === 'strike') {
		const dmg = scaleAttackDamage(BOSS_MOVE_BASE_DAMAGE.strike, combo, bossEnraged);
		return { min: dmg, max: dmg, expected: dmg };
	}
	if (moveId === 'shield') {
		const dmg = scaleAttackDamage(BOSS_MOVE_BASE_DAMAGE.shield, combo, bossEnraged);
		return { min: dmg, max: dmg, expected: dmg };
	}
	const min = scaleAttackDamage(BOSS_MOVE_BASE_DAMAGE.critGlance, combo, bossEnraged);
	const max = scaleAttackDamage(BOSS_MOVE_BASE_DAMAGE.critHit, combo, bossEnraged);
	const expected = Math.round(min * (1 - BOSS_CRIT_CHANCE) + max * BOSS_CRIT_CHANCE);
	return { min, max, expected };
}

function clampScore(score: number): number {
	return Math.max(0, Math.round(score));
}

function clamp01(value: number): number {
	if (!Number.isFinite(value)) return 0;
	return Math.min(0.999999999, Math.max(0, value));
}

function shuffle<T>(items: readonly T[], rng: Rng): T[] {
	const copy = [...items];
	for (let i = copy.length - 1; i > 0; i -= 1) {
		const j = Math.floor(clamp01(rng()) * (i + 1));
		[copy[i], copy[j]] = [copy[j], copy[i]];
	}
	return copy;
}

function nextTeamIndex(current: number, teamCount: number): number {
	if (teamCount <= 0) return 0;
	return (current + 1) % teamCount;
}

function advanceTeamMemberTurn(teams: readonly TeamState[], teamIndex: number): TeamState[] {
	return teams.map((team, idx) =>
		idx === teamIndex ? { ...team, memberTurnIndex: (team.memberTurnIndex ?? 0) + 1 } : { ...team }
	);
}

function applyScoreDelta(
	teams: readonly TeamState[],
	teamIndex: number,
	delta: number
): TeamState[] {
	return teams.map((team, idx) =>
		idx === teamIndex ? { ...team, score: clampScore(team.score + delta) } : { ...team }
	);
}

function clonePhase(phase: BossBattlePhase): BossBattlePhase {
	if (phase.kind === 'question') {
		return {
			...phase,
			eliminatedOptionIndices: [...phase.eliminatedOptionIndices]
		};
	}
	return { ...phase };
}

export function getTeamWardIds(
	state: Pick<BossBattleState, 'teams' | 'wardActive' | 'wardTeamIds'>
): string[] {
	if (state.wardTeamIds !== undefined) {
		return [...state.wardTeamIds];
	}
	return state.wardActive ? state.teams.map((team) => team.id) : [];
}

export function hasTeamWard(
	state: Pick<BossBattleState, 'teams' | 'wardActive' | 'wardTeamIds'>,
	teamIndex: number
): boolean {
	const team = state.teams[teamIndex];
	if (!team) return false;
	if (state.wardTeamIds !== undefined) {
		return state.wardTeamIds.includes(team.id);
	}
	return state.wardActive;
}

function pushUndoFrame(
	state: BossBattleState,
	description: string,
	phase?: BossBattlePhase
): BossBattleUndoFrame[] {
	const frame: BossBattleUndoFrame = {
		teams: state.teams.map((team) => ({ ...team })),
		activeTeamIndex: state.activeTeamIndex,
		bossHp: state.bossHp,
		bossMaxHp: state.bossMaxHp,
		bossStageIndex: state.bossStageIndex ?? 0,
		bossAttackCount: state.bossAttackCount ?? 0,
		bossEnraged: state.bossEnraged,
		partyShield: state.partyShield,
		wardActive: state.wardActive,
		wardTeamIds: getTeamWardIds(state),
		combo: state.combo,
		maxCombo: state.maxCombo,
		totalDamageDealt: state.totalDamageDealt,
		questionIndex: state.questionIndex,
		questionsAnsweredCount: state.questionsAnsweredCount,
		...(phase ? { phase: clonePhase(phase) } : {}),
		description
	};
	return [...state.undoStack.slice(-(MAX_UNDO_FRAMES - 1)), frame];
}

function isMcChoiceCorrect(question: QuestionSnapshot, optionIndex: number): boolean {
	if (question.kind !== 'multiple_choice' || !question.options || !question.correctIndices) {
		return false;
	}
	if (optionIndex < 0 || optionIndex >= question.options.length) return false;
	return question.correctIndices.includes(optionIndex);
}

function advanceQuestionPointers(
	state: BossBattleState,
	consumedQuestion: boolean,
	recycleQuestions: boolean
): { questionIndex: number; questionsAnsweredCount: number; deckExhausted: boolean } {
	if (!consumedQuestion) {
		return {
			questionIndex: state.questionIndex,
			questionsAnsweredCount: state.questionsAnsweredCount,
			deckExhausted: false
		};
	}
	const questionsAnsweredCount = state.questionsAnsweredCount + 1;
	const nextIndex = state.questionIndex + 1;
	if (nextIndex >= state.questions.length) {
		if (recycleQuestions && state.questions.length > 0) {
			return { questionIndex: 0, questionsAnsweredCount, deckExhausted: false };
		}
		return {
			questionIndex: state.questions.length,
			questionsAnsweredCount,
			deckExhausted: true
		};
	}
	return { questionIndex: nextIndex, questionsAnsweredCount, deckExhausted: false };
}

export function createBossBattleState(
	questions: readonly QuestionSnapshot[],
	teams: readonly TeamSetup[],
	config: BossBattleConfig,
	rng: Rng = Math.random
): BossBattleState {
	const configError = validateBossBattleConfig(config);
	if (configError) throw new Error(configError);
	if (questions.length === 0) throw new Error('At least one compatible question is required.');
	if (teams.length < BOSS_BATTLE_MIN_TEAMS || teams.length > BOSS_BATTLE_MAX_TEAMS) {
		throw new Error(
			`Configure between ${BOSS_BATTLE_MIN_TEAMS} and ${BOSS_BATTLE_MAX_TEAMS} teams.`
		);
	}

	const shuffledQuestions = shuffle(questions, rng).map((q) => shuffleQuestionOptions(q, rng));
	const totalRaidHp = computeBossMaxHp(
		config.difficulty,
		shuffledQuestions.length,
		config.recycleQuestions
	);
	const stageHps = computeBossStageHps(totalRaidHp);
	const firstStage = getBossBattleStage(0);
	const initialTeams: TeamState[] = teams.map((team) => ({
		...team,
		score: 0,
		memberTurnIndex: 0
	}));

	return {
		templateId: 'boss_battle',
		teams: initialTeams,
		activeTeamIndex: 0,
		bossHp: stageHps[0],
		bossMaxHp: stageHps[0],
		bossStageIndex: 0,
		bossStageCount: BOSS_BATTLE_STAGES.length,
		bossStageMaxHps: stageHps,
		bossAttackCount: 0,
		bossEnraged: false,
		partyShield: config.shieldMax,
		partyShieldMax: config.shieldMax,
		wardActive: false,
		wardTeamIds: [],
		combo: 0,
		maxCombo: 0,
		totalDamageDealt: 0,
		questions: shuffledQuestions,
		questionIndex: 0,
		questionsAnsweredCount: 0,
		phase: { kind: 'arena' },
		undoStack: [],
		lastBanner: `${initialTeams[0]?.name ?? 'Team 1'} vs ${firstStage.name} (Stage 1/3) — Ready!`
	};
}

export function submitBossBattleMcAnswer(
	state: BossBattleState,
	optionIndex: number
): BossBattleState {
	if (state.phase.kind !== 'question') return state;
	const question = state.questions[state.questionIndex];
	if (!question || question.kind !== 'multiple_choice' || !question.options) return state;
	if (
		state.phase.pendingWrongChoice ||
		state.phase.eliminatedOptionIndices.includes(optionIndex) ||
		optionIndex < 0 ||
		optionIndex >= question.options.length
	) {
		return state;
	}

	if (isMcChoiceCorrect(question, optionIndex)) {
		const actingTeamIndex = state.phase.attemptingTeamIndex;
		const teamName = state.teams[actingTeamIndex]?.name ?? 'Team';
		return {
			...state,
			undoStack: pushUndoFrame(state, `${teamName} answered correctly`, state.phase),
			phase: {
				kind: 'choose_action',
				actingTeamIndex,
				consumedQuestion: true
			},
			lastBanner: `${teamName} struck true! Choose an RPG move.`
		};
	}

	const letter = String.fromCharCode(65 + optionIndex);
	return {
		...state,
		phase: {
			...state.phase,
			eliminatedOptionIndices: [...state.phase.eliminatedOptionIndices, optionIndex],
			pendingWrongChoice: true,
			wrongFeedback: `${letter} is wrong — let another team steal or face Cinderjaw's slam!`
		},
		lastBanner: `Missed! Option ${letter} eliminated.`
	};
}

export function revealBossBattleOpenAnswer(state: BossBattleState): BossBattleState {
	if (state.phase.kind !== 'question') return state;
	const question = state.questions[state.questionIndex];
	if (!question || question.kind !== 'open_prompt' || state.phase.answerRevealed) return state;
	return {
		...state,
		phase: {
			...state.phase,
			answerRevealed: true
		}
	};
}

export function judgeBossBattleOpenAnswer(
	state: BossBattleState,
	correct: boolean
): BossBattleState {
	if (state.phase.kind !== 'question') return state;
	const question = state.questions[state.questionIndex];
	if (!question || question.kind !== 'open_prompt' || state.phase.pendingWrongChoice) return state;

	if (correct) {
		const actingTeamIndex = state.phase.attemptingTeamIndex;
		const teamName = state.teams[actingTeamIndex]?.name ?? 'Team';
		return {
			...state,
			undoStack: pushUndoFrame(state, `${teamName} answered correctly`, state.phase),
			phase: {
				kind: 'choose_action',
				actingTeamIndex,
				consumedQuestion: true
			},
			lastBanner: `${teamName} answered right! Choose an RPG move.`
		};
	}

	return {
		...state,
		phase: {
			...state.phase,
			pendingWrongChoice: true,
			wrongFeedback: 'Not quite — let another team steal or face Cinderjaw!'
		},
		lastBanner: 'Missed! Cinderjaw is winding up...'
	};
}

export function resolveBossBattleWrongAnswer(
	state: BossBattleState,
	resolution: { kind: 'end_turn' } | { kind: 'steal'; teamIndex: number },
	_config: BossBattleConfig
): BossBattleState {
	if (state.phase.kind !== 'question') return state;

	if (resolution.kind === 'steal') {
		if (
			resolution.teamIndex < 0 ||
			resolution.teamIndex >= state.teams.length ||
			resolution.teamIndex === state.phase.attemptingTeamIndex
		) {
			return state;
		}
		const stealerName = state.teams[resolution.teamIndex]?.name ?? 'Team';
		return {
			...state,
			phase: {
				...state.phase,
				attemptingTeamIndex: resolution.teamIndex,
				isStealAttempt: true,
				pendingWrongChoice: false,
				wrongFeedback: undefined
			},
			lastBanner: `${stealerName} steps up to steal!`
		};
	}

	const targetTeamIndex = state.activeTeamIndex;
	const teamName = state.teams[targetTeamIndex]?.name ?? 'Team';
	const stage = getBossBattleStage(state.bossStageIndex);
	const attackCount = state.bossAttackCount ?? 0;
	const bossAttackKind = stage.defaultAttackOrder[attackCount % stage.defaultAttackOrder.length];
	const attackName = stage.attackNames[bossAttackKind].toUpperCase();
	const undoStack = pushUndoFrame(
		state,
		`Before ${stage.name} ${stage.attackNames[bossAttackKind]}`,
		state.phase
	);

	if (hasTeamWard(state, targetTeamIndex)) {
		const targetTeamId = state.teams[targetTeamIndex]?.id;
		const currentWardTeamIds = getTeamWardIds(state);
		const nextWardTeamIds = currentWardTeamIds.filter((id) => id !== targetTeamId);
		return {
			...state,
			wardActive: nextWardTeamIds.length > 0,
			wardTeamIds: nextWardTeamIds,
			bossAttackCount: attackCount + 1,
			undoStack,
			phase: {
				kind: 'boss_turn',
				targetTeamIndex,
				blockedByWard: true,
				shieldDamage: 0,
				teamPenalty: 0,
				partyDefeated: false,
				bossAttackKind,
				consumedQuestion: true,
				label: `AEGIS WARD BLOCKED ${attackName}!`
			},
			lastBanner: `${teamName}'s Ward absorbed ${stage.name}'s ${stage.attackNames[bossAttackKind]}! Combo (${state.combo}×) saved!`
		};
	}

	const shieldDamage = state.partyShieldMax > 0 ? (state.bossEnraged ? 2 : 1) : 0;
	const nextShield = Math.max(0, state.partyShield - shieldDamage);
	const teamPenalty = state.bossEnraged ? BOSS_ENRAGED_SLAM_TEAM_PENALTY : BOSS_SLAM_TEAM_PENALTY;
	const nextTeams = applyScoreDelta(state.teams, targetTeamIndex, -teamPenalty);
	const partyDefeated = state.partyShieldMax > 0 && nextShield === 0;
	const enragedPrefix = state.bossEnraged ? 'ENRAGED ' : '';

	return {
		...state,
		teams: nextTeams,
		partyShield: nextShield,
		bossAttackCount: attackCount + 1,
		combo: 0,
		undoStack,
		phase: {
			kind: 'boss_turn',
			targetTeamIndex,
			blockedByWard: false,
			shieldDamage,
			teamPenalty,
			partyDefeated,
			bossAttackKind,
			consumedQuestion: true,
			label: partyDefeated
				? 'SHIELDS SHATTERED! DEFEAT!'
				: `${enragedPrefix}${attackName}! -${teamPenalty} pts${shieldDamage > 0 ? ` · -${shieldDamage} shield` : ''}`
		},
		lastBanner: partyDefeated
			? `${stage.name} shattered the party's final shield!`
			: `${stage.name} hit ${teamName} with ${stage.attackNames[bossAttackKind]} (-${teamPenalty} pts). Combo reset!`
	};
}

export function playBossBattleAction(
	state: BossBattleState,
	action: BossBattleAction,
	config: BossBattleConfig,
	rng: Rng = Math.random
): BossBattleState {
	if (action.kind === 'ask_question') {
		if (state.phase.kind !== 'arena') return state;
		let questionIndex = state.questionIndex;
		if (questionIndex >= state.questions.length) {
			if (config.recycleQuestions && state.questions.length > 0) {
				questionIndex = 0;
			} else {
				return {
					...state,
					phase: { kind: 'podium', outcome: 'deck_completed' },
					lastBanner: 'Question deck complete!'
				};
			}
		}
		const teamName = state.teams[state.activeTeamIndex]?.name ?? 'Team';
		return {
			...state,
			questionIndex,
			phase: {
				kind: 'question',
				eliminatedOptionIndices: [],
				answerRevealed: false,
				pendingWrongChoice: false,
				attemptingTeamIndex: state.activeTeamIndex,
				isStealAttempt: false
			},
			lastBanner: `${teamName}'s turn to strike Cinderjaw!`
		};
	}

	if (action.kind === 'choose_move') {
		if (state.phase.kind !== 'choose_action') return state;
		const { actingTeamIndex, consumedQuestion } = state.phase;
		const teamName = state.teams[actingTeamIndex]?.name ?? 'Team';
		const nextCombo = state.combo + 1;
		const nextMaxCombo = Math.max(state.maxCombo, nextCombo);

		let baseDamage: number;
		let isCrit = false;
		let isGlancing = false;
		let shieldRestored = 0;
		let wardGranted = false;
		let bonusPoints = 0;
		let nextShield = state.partyShield;
		let nextWardTeamIds = getTeamWardIds(state);

		if (action.moveId === 'strike') {
			baseDamage = BOSS_MOVE_BASE_DAMAGE.strike;
		} else if (action.moveId === 'crit') {
			if (clamp01(rng()) < BOSS_CRIT_CHANCE) {
				baseDamage = BOSS_MOVE_BASE_DAMAGE.critHit;
				isCrit = true;
			} else {
				baseDamage = BOSS_MOVE_BASE_DAMAGE.critGlance;
				isGlancing = true;
			}
		} else {
			baseDamage = BOSS_MOVE_BASE_DAMAGE.shield;
			const actingTeamId = state.teams[actingTeamIndex]?.id;
			if (actingTeamId && !nextWardTeamIds.includes(actingTeamId)) {
				nextWardTeamIds = [...nextWardTeamIds, actingTeamId];
			}
			wardGranted = true;
			if (state.partyShieldMax > 0 && state.partyShield < state.partyShieldMax) {
				nextShield = Math.min(state.partyShieldMax, state.partyShield + 1);
				shieldRestored = nextShield - state.partyShield;
			} else {
				bonusPoints = BOSS_FULL_SHIELD_BONUS_POINTS;
			}
		}
		const nextWardActive = nextWardTeamIds.length > 0;

		const damageDealt = scaleAttackDamage(baseDamage, nextCombo, state.bossEnraged);
		const pointsAwarded = damageDealt + bonusPoints;
		const nextBossHp = Math.max(0, state.bossHp - damageDealt);
		const enrageThreshold = Math.floor(state.bossMaxHp / 2);
		const triggeredEnrage =
			config.enrageEnabled && !state.bossEnraged && nextBossHp > 0 && nextBossHp <= enrageThreshold;
		const nextBossEnraged = state.bossEnraged || triggeredEnrage;
		const stageIndex = state.bossStageIndex ?? 0;
		const stageCount = state.bossStageCount ?? 1;
		const currentStage = getBossBattleStage(stageIndex);
		const stageCleared = nextBossHp === 0;
		const isFinalStage = stageIndex >= stageCount - 1;
		const bossDefeated = stageCleared && isFinalStage;
		const nextBossStageIndex = stageCleared && !isFinalStage ? stageIndex + 1 : undefined;
		const nextStage =
			nextBossStageIndex !== undefined ? getBossBattleStage(nextBossStageIndex) : undefined;
		const nextTeams = applyScoreDelta(state.teams, actingTeamIndex, pointsAwarded);
		const nextTotalDamage = state.totalDamageDealt + damageDealt;

		let label: string;
		if (bossDefeated) {
			label = `FINAL BLOW! -${damageDealt} HP`;
		} else if (stageCleared && nextStage) {
			label = `STAGE ${stageIndex + 1} CLEARED! ${currentStage.name} falls — ${nextStage.name} approaches!`;
		} else if (action.moveId === 'crit') {
			label = isCrit ? `CRITICAL HIT! -${damageDealt} HP` : `GLANCING BLOW · -${damageDealt} HP`;
		} else if (action.moveId === 'shield') {
			const extra =
				shieldRestored > 0
					? `+${shieldRestored} Shield & Ward`
					: bonusPoints > 0
						? `Ward Ready (+${bonusPoints} bonus)`
						: 'Ward Ready';
			label = `AEGIS WARD · -${damageDealt} HP · ${extra}`;
		} else {
			label = `POWER STRIKE! -${damageDealt} HP`;
		}
		if (triggeredEnrage) {
			label = `${label} · ENRAGED!`;
		}

		return {
			...state,
			teams: nextTeams,
			bossHp: nextBossHp,
			bossEnraged: nextBossEnraged,
			partyShield: nextShield,
			wardActive: nextWardActive,
			wardTeamIds: nextWardTeamIds,
			combo: nextCombo,
			maxCombo: nextMaxCombo,
			totalDamageDealt: nextTotalDamage,
			undoStack: pushUndoFrame(state, `${teamName} used ${action.moveId}`, state.phase),
			phase: {
				kind: 'action_resolve',
				actingTeamIndex,
				moveId: action.moveId,
				damageDealt,
				pointsAwarded,
				isCrit,
				isGlancing,
				shieldRestored,
				wardGranted,
				triggeredEnrage,
				bossDefeated,
				stageCleared,
				...(nextBossStageIndex !== undefined ? { nextBossStageIndex } : {}),
				consumedQuestion,
				label
			},
			lastBanner: triggeredEnrage
				? `${currentStage.name} ENRAGED below 50% HP! Attacks deal 1.25× damage!`
				: `${teamName}: ${label}`
		};
	}

	// continue_after_resolve
	if (state.phase.kind !== 'action_resolve' && state.phase.kind !== 'boss_turn') return state;

	const { consumedQuestion } = state.phase;
	const defeatedBoss = state.phase.kind === 'action_resolve' && state.phase.bossDefeated;
	const clearedStage =
		state.phase.kind === 'action_resolve' && Boolean(state.phase.stageCleared) && !defeatedBoss;
	const defeatedParty = state.phase.kind === 'boss_turn' && state.phase.partyDefeated;

	const advanced = advanceQuestionPointers(state, consumedQuestion, config.recycleQuestions);
	const nextTeams = advanceTeamMemberTurn(state.teams, state.activeTeamIndex);

	const stageIndex = state.bossStageIndex ?? 0;
	const stageCount = state.bossStageCount ?? 1;
	const currentStage = getBossBattleStage(stageIndex);

	let outcome: BossBattleOutcome | null = null;
	if (defeatedBoss) outcome = 'boss_defeated';
	else if (defeatedParty) outcome = 'party_defeated';
	else if (advanced.deckExhausted) outcome = 'deck_completed';

	if (outcome) {
		const banner =
			outcome === 'boss_defeated'
				? stageCount > 1
					? `VICTORY! All ${stageCount} Bosses defeated!`
					: `VICTORY! ${currentStage.name} has fallen!`
				: outcome === 'party_defeated'
					? `DEFEAT! ${currentStage.name} overwhelmed the party!`
					: 'All questions complete — Final standings!';
		return {
			...state,
			teams: nextTeams,
			questionIndex: advanced.questionIndex,
			questionsAnsweredCount: advanced.questionsAnsweredCount,
			phase: { kind: 'podium', outcome },
			lastBanner: banner
		};
	}

	const nextTeam = nextTeamIndex(state.activeTeamIndex, nextTeams.length);
	const nextTeamName = nextTeams[nextTeam]?.name ?? 'Team';

	if (clearedStage) {
		const nextStageIdx =
			state.phase.kind === 'action_resolve'
				? (state.phase.nextBossStageIndex ?? stageIndex + 1)
				: stageIndex + 1;
		const nextStage = getBossBattleStage(nextStageIdx);
		const nextStageHp = state.bossStageMaxHps?.[nextStageIdx] ?? state.bossMaxHp;
		const nextShield =
			state.partyShieldMax > 0
				? Math.min(state.partyShieldMax, state.partyShield + 1)
				: state.partyShield;
		return {
			...state,
			teams: nextTeams,
			activeTeamIndex: nextTeam,
			bossHp: nextStageHp,
			bossMaxHp: nextStageHp,
			bossEnraged: false,
			bossStageIndex: nextStageIdx,
			partyShield: nextShield,
			questionIndex: advanced.questionIndex,
			questionsAnsweredCount: advanced.questionsAnsweredCount,
			phase: { kind: 'arena' },
			lastBanner: `Stage ${nextStageIdx + 1}/${stageCount}: ${nextStage.name} enters the arena!`
		};
	}

	return {
		...state,
		teams: nextTeams,
		activeTeamIndex: nextTeam,
		questionIndex: advanced.questionIndex,
		questionsAnsweredCount: advanced.questionsAnsweredCount,
		phase: { kind: 'arena' },
		lastBanner: `${nextTeamName}'s turn!`
	};
}

export function applyBossBattleTeacherOverride(
	state: BossBattleState,
	action: TeacherOverrideAction
): BossBattleState {
	if (action.kind === 'set_active_team') {
		if (action.teamIndex < 0 || action.teamIndex >= state.teams.length) return state;
		return {
			...state,
			activeTeamIndex: action.teamIndex,
			lastBanner: `${state.teams[action.teamIndex]?.name ?? 'Team'}'s turn`
		};
	}
	if (action.kind === 'set_team_member_turn') {
		if (action.teamIndex < 0 || action.teamIndex >= state.teams.length) return state;
		if (!Number.isInteger(action.memberIndex) || action.memberIndex < 0) return state;
		return {
			...state,
			teams: state.teams.map((team, idx) =>
				idx === action.teamIndex ? { ...team, memberTurnIndex: action.memberIndex } : { ...team }
			)
		};
	}
	if (action.kind === 'adjust_score') {
		if (action.teamIndex < 0 || action.teamIndex >= state.teams.length) return state;
		if (!Number.isFinite(action.delta)) return state;
		const delta = Math.round(action.delta);
		const teamName = state.teams[action.teamIndex]?.name ?? 'Team';
		return {
			...state,
			teams: applyScoreDelta(state.teams, action.teamIndex, delta),
			undoStack: pushUndoFrame(
				state,
				`Adjust ${teamName} (${delta >= 0 ? '+' : ''}${delta})`,
				state.phase
			),
			lastBanner: `${teamName} ${delta >= 0 ? '+' : ''}${delta} pts`
		};
	}
	if (action.kind === 'undo') {
		if (state.undoStack.length === 0) return state;
		const previous = state.undoStack[state.undoStack.length - 1];
		return {
			...state,
			teams: previous.teams.map((team) => ({ ...team })),
			activeTeamIndex: previous.activeTeamIndex,
			bossHp: previous.bossHp,
			bossMaxHp: previous.bossMaxHp ?? state.bossMaxHp,
			bossStageIndex: previous.bossStageIndex ?? state.bossStageIndex ?? 0,
			bossAttackCount: previous.bossAttackCount ?? state.bossAttackCount ?? 0,
			bossEnraged: previous.bossEnraged,
			partyShield: previous.partyShield,
			wardActive: previous.wardActive,
			wardTeamIds: previous.wardTeamIds ? [...previous.wardTeamIds] : state.wardTeamIds,
			combo: previous.combo,
			maxCombo: previous.maxCombo,
			totalDamageDealt: previous.totalDamageDealt,
			questionIndex: previous.questionIndex,
			questionsAnsweredCount: previous.questionsAnsweredCount,
			phase: previous.phase ? clonePhase(previous.phase) : { kind: 'arena' },
			undoStack: state.undoStack.slice(0, -1),
			lastBanner: `Undid: ${previous.description}`
		};
	}
	if (action.kind === 'finish_game') {
		return {
			...state,
			phase: { kind: 'podium', outcome: 'teacher_ended' },
			lastBanner: 'Battle ended — Final standings!'
		};
	}
	return state;
}
