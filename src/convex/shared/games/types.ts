export type GameTemplateId = 'brawl_arena';

export type QuestionKind = 'multiple_choice' | 'open_prompt';

export const DEFAULT_QUESTION_TIME_LIMIT_SEC: Record<QuestionKind, number> = {
	multiple_choice: 10,
	open_prompt: 20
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
