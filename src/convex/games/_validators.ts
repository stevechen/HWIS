import { v } from 'convex/values';
import { isPresetBookTag, normalizeUnits } from '../shared/games/curriculum';
import { MAX_QUESTION_TIME_LIMIT_SEC, MIN_QUESTION_TIME_LIMIT_SEC } from '../shared/games/types';

export const GAME_GRADE_VALUES = ['G7', 'G8', 'G9', 'G10'] as const;
export const GAME_TRACK_VALUES = ['CLIL', 'Comm', 'G9', 'H10', 'General'] as const;
export const GAME_VISIBILITY_VALUES = ['private', 'shared'] as const;
export const GAME_QUESTION_KIND_VALUES = ['multiple_choice', 'open_prompt'] as const;

export type GameGrade = (typeof GAME_GRADE_VALUES)[number];
export type GameTrack = (typeof GAME_TRACK_VALUES)[number];
export type GameVisibility = (typeof GAME_VISIBILITY_VALUES)[number];
export type GameQuestionKind = (typeof GAME_QUESTION_KIND_VALUES)[number];

export const gameGradeValidator = v.union(
	v.literal('G7'),
	v.literal('G8'),
	v.literal('G9'),
	v.literal('G10')
);

export const gameTrackValidator = v.union(
	v.literal('CLIL'),
	v.literal('Comm'),
	v.literal('G9'),
	v.literal('H10'),
	v.literal('General')
);

export const gameVisibilityValidator = v.union(v.literal('private'), v.literal('shared'));

export const gameQuestionKindValidator = v.union(
	v.literal('multiple_choice'),
	v.literal('open_prompt')
);

export const gameTemplateIdValidator = v.union(
	v.literal('brawl_arena'),
	v.literal('road_runner'),
	v.literal('boss_battle')
);

export const bossBattleDifficultyValidator = v.union(
	v.literal('quick'),
	v.literal('standard'),
	v.literal('epic')
);

export const bossBattleShieldMaxValidator = v.union(
	v.literal(0),
	v.literal(3),
	v.literal(5),
	v.literal(7)
);

export const bossBattleMoveIdValidator = v.union(
	v.literal('strike'),
	v.literal('crit'),
	v.literal('shield')
);

export const bossBattleOutcomeValidator = v.union(
	v.literal('boss_defeated'),
	v.literal('party_defeated'),
	v.literal('deck_completed'),
	v.literal('teacher_ended')
);

export const roadRunnerTrapLimitValidator = v.union(
	v.literal(0),
	v.literal(4),
	v.literal(6),
	v.literal(8)
);

export const roadRunnerDiceColorValidator = v.union(
	v.literal('green'),
	v.literal('pink'),
	v.literal('cyan')
);

export const roadRunnerGameClockMinValidator = v.union(
	v.literal(0),
	v.literal(5),
	v.literal(10),
	v.literal(15),
	v.literal(20)
);

export const roadRunnerItemVisualValidator = v.union(
	v.literal('taco'),
	v.literal('burrito'),
	v.literal('crate'),
	v.literal('can_beans'),
	v.literal('can_soup'),
	v.literal('can_meatballs'),
	v.literal('can_ham'),
	v.literal('can_empty'),
	v.literal('can_pineapple'),
	v.literal('taco_bonus')
);

export const brawlMiniGameIdValidator = v.union(
	v.literal('mystery_boxes'),
	v.literal('spin_wheel'),
	v.literal('minesweeper'),
	v.literal('soccer_shot'),
	v.literal('bounty_posters'),
	v.literal('fishing'),
	v.literal('basketball_shot'),
	v.literal('stepping_stones')
);

export const brawlRewardEffectValidator = v.union(
	v.object({
		kind: v.literal('points'),
		delta: v.number(),
		label: v.string()
	}),
	v.object({
		kind: v.literal('all_teams'),
		delta: v.number(),
		label: v.string()
	}),
	v.object({
		kind: v.literal('lose_all'),
		label: v.string()
	}),
	v.object({
		kind: v.literal('switch_points'),
		label: v.string()
	})
);

export const brawlArenaConfigValidator = v.object({
	templateId: v.literal('brawl_arena'),
	boardSize: v.number(),
	tileLabelMode: v.union(v.literal('numbers'), v.literal('grid')),
	enabledMiniGames: v.array(brawlMiniGameIdValidator),
	chaosEnabled: v.boolean(),
	timerSec: v.optional(v.union(v.literal(0), v.literal(15), v.literal(30), v.literal(60))),
	defaultTeamCount: v.number()
});

export const roadRunnerConfigValidator = v.object({
	templateId: v.literal('road_runner'),
	trapLimit: roadRunnerTrapLimitValidator,
	tacoTimeEnabled: v.boolean(),
	recycleQuestions: v.boolean(),
	timerSec: v.optional(v.union(v.literal(0), v.literal(15), v.literal(30), v.literal(60))),
	diceColor: roadRunnerDiceColorValidator,
	gameClockMin: roadRunnerGameClockMinValidator,
	defaultTeamCount: v.number()
});

export const bossBattleConfigValidator = v.object({
	templateId: v.literal('boss_battle'),
	difficulty: bossBattleDifficultyValidator,
	shieldMax: bossBattleShieldMaxValidator,
	enrageEnabled: v.boolean(),
	recycleQuestions: v.boolean(),
	timerSec: v.optional(v.union(v.literal(0), v.literal(15), v.literal(30), v.literal(60))),
	defaultTeamCount: v.number()
});

export const gameConfigValidator = v.union(
	brawlArenaConfigValidator,
	roadRunnerConfigValidator,
	bossBattleConfigValidator
);

export const teamSetupValidator = v.object({
	id: v.string(),
	name: v.string(),
	mascotId: v.string(),
	color: v.string()
});

export const teamRosterValidator = v.object({
	teamId: v.string(),
	memberStudentIds: v.array(v.id('esl_students')),
	memberNames: v.array(v.string())
});

export const classroomAwardValidator = v.object({
	classId: v.id('esl_classes'),
	date: v.string(),
	teamIds: v.array(v.string()),
	points: v.number(),
	awardedAt: v.number(),
	awardedBy: v.id('users')
});

export const teamStateValidator = v.object({
	id: v.string(),
	name: v.string(),
	mascotId: v.string(),
	color: v.string(),
	score: v.number(),
	memberTurnIndex: v.optional(v.number())
});

export const questionSnapshotValidator = v.object({
	sourceQuestionId: v.optional(v.string()),
	kind: gameQuestionKindValidator,
	prompt: v.string(),
	options: v.optional(v.array(v.string())),
	correctIndices: v.optional(v.array(v.number())),
	keepOptionOrder: v.optional(v.boolean()),
	modelAnswer: v.optional(v.string()),
	imageStorageId: v.optional(v.string()),
	timeLimitSec: v.optional(v.number())
});

export const brawlMiniGameStateValidator = v.union(
	v.object({
		kind: v.literal('mystery_boxes'),
		boxes: v.array(brawlRewardEffectValidator),
		pickedIndex: v.optional(v.number())
	}),
	v.object({
		kind: v.literal('spin_wheel'),
		wedges: v.array(brawlRewardEffectValidator),
		targetIndex: v.optional(v.number()),
		spun: v.boolean()
	}),
	v.object({
		kind: v.literal('minesweeper'),
		cells: v.array(
			v.object({
				label: v.string(),
				value: v.number(),
				kind: v.union(
					v.literal('trophy'),
					v.literal('purple_gem'),
					v.literal('green_gem'),
					v.literal('bomb')
				)
			})
		),
		pickedIndices: v.array(v.number()),
		totalDelta: v.number(),
		completed: v.boolean()
	}),
	v.object({
		kind: v.literal('soccer_shot'),
		goalieDive: v.number(),
		chosenIndex: v.optional(v.number()),
		scored: v.optional(v.boolean())
	}),
	v.object({
		kind: v.literal('bounty_posters'),
		values: v.array(v.number()),
		pickedIndices: v.array(v.number()),
		totalDelta: v.number(),
		completed: v.boolean()
	}),
	v.object({
		kind: v.literal('fishing'),
		spots: v.array(brawlRewardEffectValidator),
		pickedIndex: v.optional(v.number())
	}),
	v.object({
		kind: v.literal('basketball_shot'),
		shots: v.array(
			v.object({
				made: v.boolean(),
				label: v.string(),
				delta: v.number()
			})
		),
		pickedIndex: v.optional(v.number())
	}),
	v.object({
		kind: v.literal('stepping_stones'),
		trapIndices: v.array(v.number()),
		pickedIndices: v.array(v.number()),
		status: v.union(v.literal('playing'), v.literal('cleared'), v.literal('failed'))
	})
);

export const brawlArenaPhaseValidator = v.union(
	v.object({ kind: v.literal('board') }),
	v.object({
		kind: v.literal('question'),
		tileIndex: v.number(),
		eliminatedOptionIndices: v.array(v.number()),
		answerRevealed: v.boolean(),
		pendingWrongChoice: v.boolean(),
		attemptingTeamIndex: v.number(),
		isStealAttempt: v.boolean(),
		wrongFeedback: v.optional(v.string())
	}),
	v.object({
		kind: v.literal('minigame'),
		tileIndex: v.number(),
		miniGame: brawlMiniGameStateValidator,
		awaitingSwap: v.boolean(),
		swapSkipped: v.optional(v.boolean()),
		outcomeLabel: v.optional(v.string()),
		outcomeDelta: v.optional(v.number())
	}),
	v.object({ kind: v.literal('podium') })
);

export const brawlArenaStateValidator = v.object({
	teams: v.array(teamStateValidator),
	activeTeamIndex: v.number(),
	phase: brawlArenaPhaseValidator,
	tiles: v.array(
		v.object({
			label: v.string(),
			used: v.boolean(),
			miniGameId: brawlMiniGameIdValidator,
			question: questionSnapshotValidator
		})
	),
	undoStack: v.array(
		v.object({
			teams: v.array(teamStateValidator),
			activeTeamIndex: v.number(),
			usedTileIndices: v.array(v.number()),
			phase: v.optional(brawlArenaPhaseValidator),
			description: v.string()
		})
	),
	lastBanner: v.optional(v.string())
});

export const roadRunnerItemPayloadValidator = v.union(
	v.object({
		kind: v.literal('points'),
		points: v.number(),
		isGeyserCrate: v.optional(v.boolean())
	}),
	v.object({
		kind: v.literal('trap'),
		trapKind: v.union(v.literal('anvil'), v.literal('grenade')),
		penalty: v.number()
	}),
	v.object({
		kind: v.literal('taco_time')
	})
);

export const roadRunnerBoardItemValidator = v.object({
	id: v.string(),
	nodeId: v.number(),
	visual: roadRunnerItemVisualValidator,
	payload: roadRunnerItemPayloadValidator
});

export const roadRunnerRevealOutcomeKindValidator = v.union(
	v.literal('empty'),
	v.literal('points'),
	v.literal('geyser_crate'),
	v.literal('anvil_trap'),
	v.literal('grenade_trap'),
	v.literal('taco_time_result')
);

export const roadRunnerPhaseValidator = v.union(
	v.object({ kind: v.literal('board') }),
	v.object({
		kind: v.literal('question'),
		eliminatedOptionIndices: v.array(v.number()),
		answerRevealed: v.boolean(),
		pendingWrongChoice: v.boolean(),
		attemptingTeamIndex: v.number(),
		isStealAttempt: v.boolean(),
		wrongFeedback: v.optional(v.string())
	}),
	v.object({
		kind: v.literal('ready_to_roll'),
		consumedQuestion: v.boolean()
	}),
	v.object({
		kind: v.literal('moving'),
		diceRoll: v.number(),
		reachableNodes: v.array(v.number()),
		consumedQuestion: v.boolean()
	}),
	v.object({
		kind: v.literal('taco_time'),
		targetNodeId: v.number(),
		path: v.array(v.number()),
		options: v.array(v.number()),
		consumedQuestion: v.boolean()
	}),
	v.object({
		kind: v.literal('reveal'),
		outcomeKind: roadRunnerRevealOutcomeKindValidator,
		path: v.array(v.number()),
		targetNodeId: v.number(),
		visual: v.optional(roadRunnerItemVisualValidator),
		delta: v.number(),
		label: v.string(),
		resetToStart: v.boolean(),
		gameOverByTraps: v.boolean(),
		consumedQuestion: v.boolean()
	}),
	v.object({
		kind: v.literal('podium'),
		endedByTraps: v.boolean()
	})
);

export const roadRunnerStateValidator = v.object({
	templateId: v.literal('road_runner'),
	teams: v.array(teamStateValidator),
	activeTeamIndex: v.number(),
	roadRunnerNode: v.number(),
	trapsTriggered: v.number(),
	items: v.array(roadRunnerBoardItemValidator),
	nextItemSeq: v.number(),
	questions: v.array(questionSnapshotValidator),
	questionIndex: v.number(),
	questionsAnsweredCount: v.number(),
	phase: roadRunnerPhaseValidator,
	undoStack: v.array(
		v.object({
			teams: v.array(teamStateValidator),
			activeTeamIndex: v.number(),
			roadRunnerNode: v.number(),
			trapsTriggered: v.number(),
			questionIndex: v.number(),
			questionsAnsweredCount: v.number(),
			items: v.array(roadRunnerBoardItemValidator),
			phase: v.optional(roadRunnerPhaseValidator),
			description: v.string()
		})
	),
	lastBanner: v.optional(v.string())
});

export const roadRunnerActionValidator = v.union(
	v.object({ kind: v.literal('ask_question') }),
	v.object({ kind: v.literal('free_roll') }),
	v.object({ kind: v.literal('roll_dice') }),
	v.object({ kind: v.literal('move_to_node'), targetNodeId: v.number() }),
	v.object({ kind: v.literal('pick_taco'), optionIndex: v.number() }),
	v.object({ kind: v.literal('continue_after_reveal') })
);

export const bossBattleBossAttackKindValidator = v.union(
	v.literal('crush_charge'),
	v.literal('meteor_rain'),
	v.literal('energy_beam')
);

export const bossBattlePhaseValidator = v.union(
	v.object({ kind: v.literal('arena') }),
	v.object({
		kind: v.literal('question'),
		eliminatedOptionIndices: v.array(v.number()),
		answerRevealed: v.boolean(),
		pendingWrongChoice: v.boolean(),
		attemptingTeamIndex: v.number(),
		isStealAttempt: v.boolean(),
		wrongFeedback: v.optional(v.string())
	}),
	v.object({
		kind: v.literal('choose_action'),
		actingTeamIndex: v.number(),
		consumedQuestion: v.boolean()
	}),
	v.object({
		kind: v.literal('action_resolve'),
		actingTeamIndex: v.number(),
		moveId: bossBattleMoveIdValidator,
		damageDealt: v.number(),
		pointsAwarded: v.number(),
		isCrit: v.boolean(),
		isGlancing: v.boolean(),
		shieldRestored: v.number(),
		wardGranted: v.boolean(),
		triggeredEnrage: v.boolean(),
		bossDefeated: v.boolean(),
		stageCleared: v.optional(v.boolean()),
		nextBossStageIndex: v.optional(v.number()),
		consumedQuestion: v.boolean(),
		label: v.string()
	}),
	v.object({
		kind: v.literal('boss_turn'),
		targetTeamIndex: v.number(),
		blockedByWard: v.boolean(),
		shieldDamage: v.number(),
		teamPenalty: v.number(),
		partyDefeated: v.boolean(),
		bossAttackKind: v.optional(bossBattleBossAttackKindValidator),
		consumedQuestion: v.boolean(),
		label: v.string()
	}),
	v.object({
		kind: v.literal('podium'),
		outcome: bossBattleOutcomeValidator
	})
);

export const bossBattleStateValidator = v.object({
	templateId: v.literal('boss_battle'),
	teams: v.array(teamStateValidator),
	activeTeamIndex: v.number(),
	bossHp: v.number(),
	bossMaxHp: v.number(),
	bossStageIndex: v.optional(v.number()),
	bossStageCount: v.optional(v.number()),
	bossStageMaxHps: v.optional(v.array(v.number())),
	bossAttackCount: v.optional(v.number()),
	bossEnraged: v.boolean(),
	partyShield: v.number(),
	partyShieldMax: v.number(),
	wardActive: v.boolean(),
	wardTeamIds: v.optional(v.array(v.string())),
	combo: v.number(),
	maxCombo: v.number(),
	totalDamageDealt: v.number(),
	questions: v.array(questionSnapshotValidator),
	questionIndex: v.number(),
	questionsAnsweredCount: v.number(),
	phase: bossBattlePhaseValidator,
	undoStack: v.array(
		v.object({
			teams: v.array(teamStateValidator),
			activeTeamIndex: v.number(),
			bossHp: v.number(),
			bossMaxHp: v.optional(v.number()),
			bossStageIndex: v.optional(v.number()),
			bossAttackCount: v.optional(v.number()),
			bossEnraged: v.boolean(),
			partyShield: v.number(),
			wardActive: v.boolean(),
			wardTeamIds: v.optional(v.array(v.string())),
			combo: v.number(),
			maxCombo: v.number(),
			totalDamageDealt: v.number(),
			questionIndex: v.number(),
			questionsAnsweredCount: v.number(),
			phase: v.optional(bossBattlePhaseValidator),
			description: v.string()
		})
	),
	lastBanner: v.optional(v.string())
});

export const bossBattleActionValidator = v.union(
	v.object({ kind: v.literal('ask_question') }),
	v.object({ kind: v.literal('choose_move'), moveId: bossBattleMoveIdValidator }),
	v.object({ kind: v.literal('continue_after_resolve') })
);

export const gameStateValidator = v.union(
	brawlArenaStateValidator,
	roadRunnerStateValidator,
	bossBattleStateValidator
);

export const MAX_SET_TITLE_LENGTH = 120;
export const MAX_SET_DESCRIPTION_LENGTH = 500;
export const MAX_SET_UNIT_LENGTH = 40;
export const MAX_SET_TAGS = 10;
export const MAX_TAG_LENGTH = 32;
export const MAX_PROMPT_LENGTH = 500;
export const MAX_OPTION_LENGTH = 200;
export const MAX_MODEL_ANSWER_LENGTH = 500;
export const MIN_MC_OPTIONS = 2;
export const MAX_MC_OPTIONS = 4;

export function normalizeSetMetadata(
	input: {
		title: string;
		description?: string;
		unit?: string;
		units?: readonly number[];
		tags?: string[];
	},
	options?: { validateSingleBookTag?: boolean }
) {
	const title = input.title.trim();
	if (title.length === 0) throw new Error('Question set title is required.');
	if (title.length > MAX_SET_TITLE_LENGTH) {
		throw new Error(`Title must be at most ${MAX_SET_TITLE_LENGTH} characters.`);
	}

	const rawDescription = input.description?.trim();
	const description = rawDescription && rawDescription.length > 0 ? rawDescription : undefined;
	if (description && description.length > MAX_SET_DESCRIPTION_LENGTH) {
		throw new Error(`Description must be at most ${MAX_SET_DESCRIPTION_LENGTH} characters.`);
	}

	const rawUnit = input.unit?.trim();
	const unit = rawUnit && rawUnit.length > 0 ? rawUnit : undefined;
	if (unit && unit.length > MAX_SET_UNIT_LENGTH) {
		throw new Error(`Unit must be at most ${MAX_SET_UNIT_LENGTH} characters.`);
	}

	const units = normalizeUnits(input.units);

	const seen = new Set<string>();
	const tags: string[] = [];
	for (const rawTag of input.tags ?? []) {
		const cleaned = rawTag.trim().toLowerCase();
		if (!cleaned || seen.has(cleaned)) continue;
		if (cleaned.length > MAX_TAG_LENGTH) {
			throw new Error(`Tag "${cleaned}" must be at most ${MAX_TAG_LENGTH} characters.`);
		}
		seen.add(cleaned);
		tags.push(cleaned);
	}
	if (tags.length > MAX_SET_TAGS) {
		throw new Error(`A question set can have at most ${MAX_SET_TAGS} tags.`);
	}
	if (options?.validateSingleBookTag !== false && tags.filter(isPresetBookTag).length > 1) {
		throw new Error('A question set can have at most one book tag.');
	}

	return { title, description, unit, units, tags };
}

export function validateQuestionTimeLimitSec(timeLimitSec: number | undefined): number | undefined {
	if (timeLimitSec === undefined) return undefined;
	if (
		!Number.isInteger(timeLimitSec) ||
		timeLimitSec < MIN_QUESTION_TIME_LIMIT_SEC ||
		timeLimitSec > MAX_QUESTION_TIME_LIMIT_SEC
	) {
		throw new Error(
			`Question countdown must be a whole number from ${MIN_QUESTION_TIME_LIMIT_SEC} to ${MAX_QUESTION_TIME_LIMIT_SEC} seconds (0 = Off).`
		);
	}
	return timeLimitSec;
}

export type ValidatedQuestionPayload =
	| {
			kind: 'multiple_choice';
			prompt: string;
			options: string[];
			correctIndices: number[];
			keepOptionOrder: boolean;
			modelAnswer?: undefined;
			timeLimitSec?: number;
	  }
	| {
			kind: 'open_prompt';
			prompt: string;
			options?: undefined;
			correctIndices?: undefined;
			keepOptionOrder?: undefined;
			modelAnswer: string;
			timeLimitSec?: number;
	  };

export function validateQuestionPayload(input: {
	kind: GameQuestionKind;
	prompt: string;
	options?: string[];
	correctIndices?: number[];
	keepOptionOrder?: boolean;
	modelAnswer?: string;
	timeLimitSec?: number;
}): ValidatedQuestionPayload {
	const prompt = input.prompt.trim();
	if (prompt.length === 0) throw new Error('Question prompt is required.');
	if (prompt.length > MAX_PROMPT_LENGTH) {
		throw new Error(`Question prompt must be at most ${MAX_PROMPT_LENGTH} characters.`);
	}
	const timeLimitSec = validateQuestionTimeLimitSec(input.timeLimitSec);

	if (input.kind === 'multiple_choice') {
		const rawOptions = input.options ?? [];
		if (rawOptions.length < MIN_MC_OPTIONS || rawOptions.length > MAX_MC_OPTIONS) {
			throw new Error(
				`Multiple choice questions must have ${MIN_MC_OPTIONS}–${MAX_MC_OPTIONS} options.`
			);
		}
		const options = rawOptions.map((opt) => opt.trim());
		for (let i = 0; i < options.length; i += 1) {
			if (options[i].length === 0) {
				throw new Error(`Option ${i + 1} cannot be empty.`);
			}
			if (options[i].length > MAX_OPTION_LENGTH) {
				throw new Error(`Option ${i + 1} must be at most ${MAX_OPTION_LENGTH} characters.`);
			}
		}
		const uniqueCorrect = [...new Set(input.correctIndices ?? [])].sort((a, b) => a - b);
		if (uniqueCorrect.length === 0) {
			throw new Error('Select at least one correct answer.');
		}
		for (const idx of uniqueCorrect) {
			if (!Number.isInteger(idx) || idx < 0 || idx >= options.length) {
				throw new Error(`Correct answer index ${idx} is out of range.`);
			}
		}
		return {
			kind: 'multiple_choice',
			prompt,
			options,
			correctIndices: uniqueCorrect,
			keepOptionOrder: Boolean(input.keepOptionOrder),
			...(timeLimitSec !== undefined ? { timeLimitSec } : {})
		};
	}

	const modelAnswer = (input.modelAnswer ?? '').trim();
	if (modelAnswer.length === 0) {
		throw new Error('Model answer is required for open prompt questions.');
	}
	if (modelAnswer.length > MAX_MODEL_ANSWER_LENGTH) {
		throw new Error(`Model answer must be at most ${MAX_MODEL_ANSWER_LENGTH} characters.`);
	}
	return {
		kind: 'open_prompt',
		prompt,
		modelAnswer,
		...(timeLimitSec !== undefined ? { timeLimitSec } : {})
	};
}
