export type GameTemplateId = 'brawl_arena' | 'road_runner' | 'boss_battle';

export type BossBattleDifficulty = 'quick' | 'standard' | 'epic';

export type BossBattleShieldMax = 0 | 3 | 5 | 7;

export type BossBattleMoveId = 'strike' | 'crit' | 'shield';

export type BossBattleHeroId = 'aegis' | 'lyra' | 'kael' | 'freya' | 'ren' | 'sora';

export type BossBattleStageId = 'cinderjaw' | 'glacius' | 'malakor';

export type BossBattleBossAttackKind = 'crush_charge' | 'meteor_rain' | 'energy_beam';

export type BossBattleOutcome =
	| 'boss_defeated'
	| 'party_defeated'
	| 'deck_completed'
	| 'teacher_ended';

export type RoadRunnerTrapLimit = 0 | 4 | 6 | 8;

export type RoadRunnerDiceColor = 'green' | 'pink' | 'cyan';

export type RoadRunnerGameClockMin = 0 | 5 | 10 | 15 | 20;

export type RoadRunnerItemVisual =
	| 'taco'
	| 'burrito'
	| 'crate'
	| 'can_beans'
	| 'can_soup'
	| 'can_meatballs'
	| 'can_ham'
	| 'can_empty'
	| 'can_pineapple'
	| 'taco_bonus';

export type RoadRunnerRevealOutcomeKind =
	| 'empty'
	| 'points'
	| 'geyser_crate'
	| 'anvil_trap'
	| 'grenade_trap'
	| 'taco_time_result';

export type QuestionKind = 'multiple_choice' | 'open_prompt';

export const DEFAULT_QUESTION_TIME_LIMIT_SEC: Record<QuestionKind, number> = {
	multiple_choice: 20,
	open_prompt: 30
};

export const MIN_QUESTION_TIME_LIMIT_SEC = 0; // 0 = no timer for this question
export const MAX_QUESTION_TIME_LIMIT_SEC = 300;

export type BrawlTimerOverrideSec = 0 | 15 | 30 | 60;

export type QuestionSnapshot = {
	sourceQuestionId?: string;
	kind: QuestionKind;
	prompt: string;
	options?: string[];
	correctIndices?: number[];
	keepOptionOrder?: boolean;
	modelAnswer?: string;
	imageStorageId?: string;
	timeLimitSec?: number;
};

export type TeamSetup = {
	id: string;
	name: string;
	mascotId: string;
	color: string;
};

export type TeamState = TeamSetup & {
	score: number;
	memberTurnIndex?: number;
};

export const ALL_BRAWL_MINI_GAME_IDS = [
	'mystery_boxes',
	'spin_wheel',
	'minesweeper',
	'soccer_shot',
	'bounty_posters',
	'fishing',
	'basketball_shot',
	'stepping_stones'
] as const;

export type BrawlMiniGameId = (typeof ALL_BRAWL_MINI_GAME_IDS)[number];

export type BrawlMiniGameMeta = {
	id: BrawlMiniGameId;
	label: string;
	description: string;
};

export const BRAWL_MINI_GAME_META: Record<BrawlMiniGameId, BrawlMiniGameMeta> = {
	mystery_boxes: {
		id: 'mystery_boxes',
		label: 'Mystery Boxes',
		description: 'Pick 1 of 3 chests for points, team bonuses, or chaos events.'
	},
	spin_wheel: {
		id: 'spin_wheel',
		label: 'Spin the Wheel',
		description: '8-wedge arcade prize wheel with instant rewards.'
	},
	minesweeper: {
		id: 'minesweeper',
		label: '4×4 Minesweeper',
		description: 'Pick 4 of 16 cells (A1–D4) and sum gems, trophy, and bombs.'
	},
	soccer_shot: {
		id: 'soccer_shot',
		label: 'Soccer Shot',
		description: 'Aim Left, Center, or Right against a diving goalie.'
	},
	bounty_posters: {
		id: 'bounty_posters',
		label: 'Bounty Posters',
		description: 'Pick 3 of 7 wanted posters and sum hidden bounties.'
	},
	fishing: {
		id: 'fishing',
		label: 'Cast Your Line',
		description: 'Cast into 1 of 7 spots for fish, boxes, or sea mines.'
	},
	basketball_shot: {
		id: 'basketball_shot',
		label: 'Basketball Shot',
		description: 'Pick 1 of 3 shots for a +100 swish or rim-out.'
	},
	stepping_stones: {
		id: 'stepping_stones',
		label: 'Stepping Stones',
		description: 'Cross 3 safe stones out of 7 while avoiding 2 hidden traps.'
	}
};

export type RewardEffect =
	| { kind: 'points'; delta: number; label: string }
	| { kind: 'all_teams'; delta: number; label: string }
	| { kind: 'lose_all'; label: string }
	| { kind: 'switch_points'; label: string };

export type BrawlArenaConfig = {
	templateId: 'brawl_arena';
	boardSize: number;
	tileLabelMode: 'numbers' | 'grid';
	enabledMiniGames: BrawlMiniGameId[];
	chaosEnabled: boolean;
	timerSec?: BrawlTimerOverrideSec;
	defaultTeamCount: number;
};

export type MysteryBoxesState = {
	kind: 'mystery_boxes';
	boxes: RewardEffect[];
	pickedIndex?: number;
};

export type SpinWheelState = {
	kind: 'spin_wheel';
	wedges: RewardEffect[];
	targetIndex?: number;
	spun: boolean;
};

export type MinesweeperCell = {
	label: string;
	value: number;
	kind: 'trophy' | 'purple_gem' | 'green_gem' | 'bomb';
};

export type MinesweeperState = {
	kind: 'minesweeper';
	cells: MinesweeperCell[];
	pickedIndices: number[];
	totalDelta: number;
	completed: boolean;
};

export type SoccerShotState = {
	kind: 'soccer_shot';
	goalieDive: number;
	chosenIndex?: number;
	scored?: boolean;
};

export type BountyPostersState = {
	kind: 'bounty_posters';
	values: number[];
	pickedIndices: number[];
	totalDelta: number;
	completed: boolean;
};

export type FishingState = {
	kind: 'fishing';
	spots: RewardEffect[];
	pickedIndex?: number;
};

export type BasketballShotState = {
	kind: 'basketball_shot';
	shots: Array<{ made: boolean; label: string; delta: number }>;
	pickedIndex?: number;
};

export type SteppingStonesState = {
	kind: 'stepping_stones';
	trapIndices: number[];
	pickedIndices: number[];
	status: 'playing' | 'cleared' | 'failed';
};

export type BrawlMiniGameState =
	| MysteryBoxesState
	| SpinWheelState
	| MinesweeperState
	| SoccerShotState
	| BountyPostersState
	| FishingState
	| BasketballShotState
	| SteppingStonesState;

export type BrawlTile = {
	label: string;
	used: boolean;
	miniGameId: BrawlMiniGameId;
	question: QuestionSnapshot;
};

export type BrawlUndoFrame = {
	teams: TeamState[];
	activeTeamIndex: number;
	usedTileIndices: number[];
	phase?: BrawlArenaPhase;
	description: string;
};

export type BrawlArenaPhase =
	| { kind: 'board' }
	| {
			kind: 'question';
			tileIndex: number;
			eliminatedOptionIndices: number[];
			answerRevealed: boolean;
			pendingWrongChoice: boolean;
			attemptingTeamIndex: number;
			isStealAttempt: boolean;
			wrongFeedback?: string;
	  }
	| {
			kind: 'minigame';
			tileIndex: number;
			miniGame: BrawlMiniGameState;
			awaitingSwap: boolean;
			swapSkipped?: boolean;
			outcomeLabel?: string;
			outcomeDelta?: number;
	  }
	| { kind: 'podium' };

export type BrawlArenaState = {
	teams: TeamState[];
	activeTeamIndex: number;
	phase: BrawlArenaPhase;
	tiles: BrawlTile[];
	undoStack: BrawlUndoFrame[];
	lastBanner?: string;
};

export type RoadRunnerConfig = {
	templateId: 'road_runner';
	trapLimit: RoadRunnerTrapLimit;
	tacoTimeEnabled: boolean;
	recycleQuestions: boolean;
	timerSec?: BrawlTimerOverrideSec;
	diceColor: RoadRunnerDiceColor;
	gameClockMin: RoadRunnerGameClockMin;
	defaultTeamCount: number;
};

export type RoadRunnerItemPayload =
	| { kind: 'points'; points: number; isGeyserCrate?: boolean }
	| { kind: 'trap'; trapKind: 'anvil' | 'grenade'; penalty: number }
	| { kind: 'taco_time' };

export type RoadRunnerBoardItem = {
	id: string;
	nodeId: number;
	visual: RoadRunnerItemVisual;
	payload: RoadRunnerItemPayload;
};

export type RoadRunnerUndoFrame = {
	teams: TeamState[];
	activeTeamIndex: number;
	roadRunnerNode: number;
	trapsTriggered: number;
	questionIndex: number;
	questionsAnsweredCount: number;
	items: RoadRunnerBoardItem[];
	phase?: RoadRunnerPhase;
	description: string;
};

export type RoadRunnerPhase =
	| { kind: 'board' }
	| {
			kind: 'question';
			eliminatedOptionIndices: number[];
			answerRevealed: boolean;
			pendingWrongChoice: boolean;
			attemptingTeamIndex: number;
			isStealAttempt: boolean;
			wrongFeedback?: string;
	  }
	| { kind: 'ready_to_roll'; consumedQuestion: boolean }
	| { kind: 'moving'; diceRoll: number; reachableNodes: number[]; consumedQuestion: boolean }
	| {
			kind: 'taco_time';
			targetNodeId: number;
			path: number[];
			options: number[];
			consumedQuestion: boolean;
	  }
	| {
			kind: 'reveal';
			outcomeKind: RoadRunnerRevealOutcomeKind;
			path: number[];
			targetNodeId: number;
			visual?: RoadRunnerItemVisual;
			delta: number;
			label: string;
			resetToStart: boolean;
			gameOverByTraps: boolean;
			consumedQuestion: boolean;
	  }
	| { kind: 'podium'; endedByTraps: boolean };

export type RoadRunnerState = {
	templateId: 'road_runner';
	teams: TeamState[];
	activeTeamIndex: number;
	roadRunnerNode: number;
	trapsTriggered: number;
	items: RoadRunnerBoardItem[];
	nextItemSeq: number;
	questions: QuestionSnapshot[];
	questionIndex: number;
	questionsAnsweredCount: number;
	phase: RoadRunnerPhase;
	undoStack: RoadRunnerUndoFrame[];
	lastBanner?: string;
};

export type RoadRunnerAction =
	| { kind: 'ask_question' }
	| { kind: 'free_roll' }
	| { kind: 'roll_dice' }
	| { kind: 'move_to_node'; targetNodeId: number }
	| { kind: 'pick_taco'; optionIndex: number }
	| { kind: 'continue_after_reveal' };

export type BossBattleConfig = {
	templateId: 'boss_battle';
	difficulty: BossBattleDifficulty;
	shieldMax: BossBattleShieldMax;
	enrageEnabled: boolean;
	recycleQuestions: boolean;
	timerSec?: BrawlTimerOverrideSec;
	defaultTeamCount: number;
};

export type BossBattleUndoFrame = {
	teams: TeamState[];
	activeTeamIndex: number;
	bossHp: number;
	bossMaxHp?: number;
	bossStageIndex?: number;
	bossAttackCount?: number;
	bossEnraged: boolean;
	partyShield: number;
	wardActive: boolean;
	wardTeamIds?: string[];
	combo: number;
	maxCombo: number;
	totalDamageDealt: number;
	questionIndex: number;
	questionsAnsweredCount: number;
	phase?: BossBattlePhase;
	description: string;
};

export type BossBattlePhase =
	| { kind: 'arena' }
	| {
			kind: 'question';
			eliminatedOptionIndices: number[];
			answerRevealed: boolean;
			pendingWrongChoice: boolean;
			attemptingTeamIndex: number;
			isStealAttempt: boolean;
			wrongFeedback?: string;
	  }
	| {
			kind: 'choose_action';
			actingTeamIndex: number;
			consumedQuestion: boolean;
	  }
	| {
			kind: 'action_resolve';
			actingTeamIndex: number;
			moveId: BossBattleMoveId;
			damageDealt: number;
			pointsAwarded: number;
			isCrit: boolean;
			isGlancing: boolean;
			shieldRestored: number;
			wardGranted: boolean;
			triggeredEnrage: boolean;
			bossDefeated: boolean;
			stageCleared?: boolean;
			nextBossStageIndex?: number;
			consumedQuestion: boolean;
			label: string;
	  }
	| {
			kind: 'boss_turn';
			targetTeamIndex: number;
			blockedByWard: boolean;
			shieldDamage: number;
			teamPenalty: number;
			partyDefeated: boolean;
			bossAttackKind?: BossBattleBossAttackKind;
			consumedQuestion: boolean;
			label: string;
	  }
	| {
			kind: 'podium';
			outcome: BossBattleOutcome;
	  };

export type BossBattleState = {
	templateId: 'boss_battle';
	teams: TeamState[];
	activeTeamIndex: number;
	bossHp: number;
	bossMaxHp: number;
	bossStageIndex?: number;
	bossStageCount?: number;
	bossStageMaxHps?: number[];
	bossAttackCount?: number;
	bossEnraged: boolean;
	partyShield: number;
	partyShieldMax: number;
	wardActive: boolean;
	wardTeamIds?: string[];
	combo: number;
	maxCombo: number;
	totalDamageDealt: number;
	questions: QuestionSnapshot[];
	questionIndex: number;
	questionsAnsweredCount: number;
	phase: BossBattlePhase;
	undoStack: BossBattleUndoFrame[];
	lastBanner?: string;
};

export type BossBattleAction =
	| { kind: 'ask_question' }
	| { kind: 'choose_move'; moveId: BossBattleMoveId }
	| { kind: 'continue_after_resolve' };

export type GameConfig = BrawlArenaConfig | RoadRunnerConfig | BossBattleConfig;
export type GameState = BrawlArenaState | RoadRunnerState | BossBattleState;

export function isBossBattleConfig(config: unknown): config is BossBattleConfig {
	return (
		typeof config === 'object' &&
		config !== null &&
		'templateId' in config &&
		config.templateId === 'boss_battle'
	);
}

export function isBossBattleState(state: unknown): state is BossBattleState {
	return (
		typeof state === 'object' &&
		state !== null &&
		'templateId' in state &&
		state.templateId === 'boss_battle'
	);
}

export function isRoadRunnerConfig(config: unknown): config is RoadRunnerConfig {
	return (
		typeof config === 'object' &&
		config !== null &&
		'templateId' in config &&
		config.templateId === 'road_runner'
	);
}

export function isBrawlArenaConfig(config: unknown): config is BrawlArenaConfig {
	return (
		typeof config === 'object' &&
		config !== null &&
		'templateId' in config &&
		config.templateId === 'brawl_arena'
	);
}

export function isRoadRunnerState(state: unknown): state is RoadRunnerState {
	return (
		typeof state === 'object' &&
		state !== null &&
		'templateId' in state &&
		state.templateId === 'road_runner'
	);
}

export function isBrawlArenaState(state: unknown): state is BrawlArenaState {
	return typeof state === 'object' && state !== null && 'tiles' in state;
}

export type PodiumStanding = {
	rank: number;
	team: TeamState;
};

export type GameTemplateDefinition<TConfig, TState> = {
	id: GameTemplateId;
	name: string;
	description: string;
	supportedQuestionKinds: readonly QuestionKind[];
	minQuestions: number;
	maxQuestions: number;
	defaultConfig: TConfig;
	validateConfig: (config: TConfig) => string | null;
	createInitialState: (
		questions: readonly QuestionSnapshot[],
		teams: readonly TeamSetup[],
		config: TConfig,
		rng?: () => number
	) => TState;
};
