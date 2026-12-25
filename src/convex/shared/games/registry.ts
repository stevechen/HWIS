import type {
	BrawlArenaConfig,
	BrawlArenaState,
	GameTemplateDefinition,
	GameTemplateId,
	QuestionSnapshot
} from './types';
import {
	createBrawlArenaState,
	DEFAULT_BRAWL_CONFIG,
	MAX_BOARD_SIZE,
	validateBrawlConfig
} from './brawl_arena';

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

export const GAME_TEMPLATES: Record<
	GameTemplateId,
	GameTemplateDefinition<BrawlArenaConfig, BrawlArenaState>
> = {
	brawl_arena: BRAWL_ARENA_TEMPLATE
};

export function getGameTemplate(id: GameTemplateId) {
	return GAME_TEMPLATES[id];
}

export function listGameTemplates() {
	return Object.values(GAME_TEMPLATES);
}

export function filterCompatibleQuestions<T extends Pick<QuestionSnapshot, 'kind'>>(
	template: Pick<GameTemplateDefinition<unknown, unknown>, 'supportedQuestionKinds'>,
	questions: readonly T[]
): T[] {
	const supported = new Set(template.supportedQuestionKinds);
	return questions.filter((q) => supported.has(q.kind));
}
