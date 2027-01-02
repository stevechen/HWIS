import type {
	BossBattleConfig,
	BossBattleState,
	BrawlArenaConfig,
	BrawlArenaState,
	GameConfig,
	GameState,
	GameTemplateDefinition,
	GameTemplateId,
	QuestionSnapshot,
	RoadRunnerConfig,
	RoadRunnerState,
	TeamSetup
} from './types';
import { isBossBattleConfig, isRoadRunnerConfig } from './types';
import {
	BOSS_BATTLE_MAX_QUESTIONS,
	createBossBattleState,
	DEFAULT_BOSS_BATTLE_CONFIG,
	validateBossBattleConfig
} from './boss_battle';
import {
	createBrawlArenaState,
	DEFAULT_BRAWL_CONFIG,
	MAX_BOARD_SIZE,
	validateBrawlConfig,
	type Rng
} from './brawl_arena';
import {
	createRoadRunnerState,
	DEFAULT_ROAD_RUNNER_CONFIG,
	ROAD_RUNNER_MAX_QUESTIONS,
	validateRoadRunnerConfig
} from './road_runner';

export type AnyGameTemplateDefinition =
	| GameTemplateDefinition<BrawlArenaConfig, BrawlArenaState>
	| GameTemplateDefinition<RoadRunnerConfig, RoadRunnerState>
	| GameTemplateDefinition<BossBattleConfig, BossBattleState>;

export const BRAWL_ARENA_TEMPLATE: GameTemplateDefinition<BrawlArenaConfig, BrawlArenaState> = {
	id: 'brawl_arena',
	name: 'Brawl Arena',
	description:
		'Tile-board classroom review game with 2–16 teams, surprise reward mini-games, Chaos Events, and synthesized arcade SFX.',
	supportedQuestionKinds: ['multiple_choice', 'open_prompt'],
	minQuestions: 1,
	maxQuestions: MAX_BOARD_SIZE,
	defaultConfig: DEFAULT_BRAWL_CONFIG,
	validateConfig: validateBrawlConfig,
	createInitialState: createBrawlArenaState
};

export const ROAD_RUNNER_TEMPLATE: GameTemplateDefinition<RoadRunnerConfig, RoadRunnerState> = {
	id: 'road_runner',
	name: 'Road Runner',
	description:
		'Roll-and-move road race review game with 44 road nodes, hidden traps, Taco Time bonuses, and 2–16 teams.',
	supportedQuestionKinds: ['multiple_choice', 'open_prompt'],
	minQuestions: 1,
	maxQuestions: ROAD_RUNNER_MAX_QUESTIONS,
	defaultConfig: DEFAULT_ROAD_RUNNER_CONFIG,
	validateConfig: validateRoadRunnerConfig,
	createInitialState: createRoadRunnerState
};

export const BOSS_BATTLE_TEMPLATE: GameTemplateDefinition<BossBattleConfig, BossBattleState> = {
	id: 'boss_battle',
	name: 'Boss Battle',
	description:
		'Competitive co-op pixel RPG raid vs Cinderjaw with Strike/Crit/Shield moves, combo multipliers, and 50% HP Enrage.',
	supportedQuestionKinds: ['multiple_choice', 'open_prompt'],
	minQuestions: 1,
	maxQuestions: BOSS_BATTLE_MAX_QUESTIONS,
	defaultConfig: DEFAULT_BOSS_BATTLE_CONFIG,
	validateConfig: validateBossBattleConfig,
	createInitialState: createBossBattleState
};

export const GAME_TEMPLATES: Record<GameTemplateId, AnyGameTemplateDefinition> = {
	brawl_arena: BRAWL_ARENA_TEMPLATE,
	road_runner: ROAD_RUNNER_TEMPLATE,
	boss_battle: BOSS_BATTLE_TEMPLATE
};

export function getGameTemplate(
	id: 'brawl_arena'
): GameTemplateDefinition<BrawlArenaConfig, BrawlArenaState>;
export function getGameTemplate(
	id: 'road_runner'
): GameTemplateDefinition<RoadRunnerConfig, RoadRunnerState>;
export function getGameTemplate(
	id: 'boss_battle'
): GameTemplateDefinition<BossBattleConfig, BossBattleState>;
export function getGameTemplate(id: GameTemplateId): AnyGameTemplateDefinition;
export function getGameTemplate(id: GameTemplateId): AnyGameTemplateDefinition {
	return GAME_TEMPLATES[id];
}

export function listGameTemplates(): AnyGameTemplateDefinition[] {
	return Object.values(GAME_TEMPLATES);
}

export function validateGameConfig(config: GameConfig): string | null {
	if (isBossBattleConfig(config)) return BOSS_BATTLE_TEMPLATE.validateConfig(config);
	if (isRoadRunnerConfig(config)) return ROAD_RUNNER_TEMPLATE.validateConfig(config);
	return BRAWL_ARENA_TEMPLATE.validateConfig(config);
}

export function createInitialGameState(
	questions: readonly QuestionSnapshot[],
	teams: readonly TeamSetup[],
	config: GameConfig,
	rng: Rng = Math.random
): GameState {
	if (isBossBattleConfig(config)) return createBossBattleState(questions, teams, config, rng);
	if (isRoadRunnerConfig(config)) return createRoadRunnerState(questions, teams, config, rng);
	return createBrawlArenaState(questions, teams, config, rng);
}

export function filterCompatibleQuestions<T extends Pick<QuestionSnapshot, 'kind'>>(
	template: { supportedQuestionKinds: readonly string[] },
	questions: readonly T[]
): T[] {
	const supported = new Set(template.supportedQuestionKinds);
	return questions.filter((q) => supported.has(q.kind));
}
