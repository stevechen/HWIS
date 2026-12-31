import {
	ALL_BRAWL_MINI_GAME_IDS,
	DEFAULT_QUESTION_TIME_LIMIT_SEC,
	type BrawlArenaConfig,
	type BrawlArenaState,
	type BrawlMiniGameId,
	type BrawlMiniGameState,
	type BrawlTile,
	type BrawlTimerOverrideSec,
	type BrawlUndoFrame,
	type MinesweeperCell,
	type PodiumStanding,
	type QuestionKind,
	type QuestionSnapshot,
	type RewardEffect,
	type TeamSetup,
	type TeamState
} from './types';

export function getDefaultQuestionTimeLimitSec(kind: QuestionKind): number {
	return DEFAULT_QUESTION_TIME_LIMIT_SEC[kind];
}

export function resolveQuestionTimerSec(
	question: Pick<QuestionSnapshot, 'kind' | 'timeLimitSec'>,
	configTimerSec?: BrawlTimerOverrideSec
): number {
	if (configTimerSec === 0) return 0;
	if (configTimerSec !== undefined) return configTimerSec;
	if (question.timeLimitSec !== undefined) {
		return Math.max(0, Math.round(question.timeLimitSec));
	}
	return DEFAULT_QUESTION_TIME_LIMIT_SEC[question.kind];
}

/**
 * All 8 playable Brawl Arena mini-games (Ticket 4 #326).
 */
export const AVAILABLE_BRAWL_MINI_GAMES: readonly BrawlMiniGameId[] = ALL_BRAWL_MINI_GAME_IDS;

export const MAX_UNDO_FRAMES = 15;
export const MIN_TEAMS = 2;
export const MAX_TEAMS = 16;
export const MIN_BOARD_SIZE = 1;
export const MAX_BOARD_SIZE = 36;
export const DEFAULT_FAIR_BOARD_TARGET = 20;

/**
 * Computes a fair default board size that is a multiple of `teamCount`,
 * picking the largest multiple <= min(availableQuestions, DEFAULT_FAIR_BOARD_TARGET)
 * so every team gets an equal number of turns within a classroom-length game.
 *
 * - When `availableQuestions` is omitted or <= 0 (e.g. before any sets are
 *   selected), picks the largest multiple of `teamCount` <= `DEFAULT_FAIR_BOARD_TARGET`.
 * - When `0 < availableQuestions < teamCount`, falls back to `availableQuestions`
 *   (clamped to [MIN_BOARD_SIZE, MAX_BOARD_SIZE]).
 */
export function computeFairDefaultBoardSize(
	teamCount: number,
	availableQuestions?: number
): number {
	const safeTeams = Math.min(MAX_TEAMS, Math.max(MIN_TEAMS, Math.trunc(teamCount) || MIN_TEAMS));
	const hasAvailable = availableQuestions !== undefined && availableQuestions > 0;
	const cap = hasAvailable
		? Math.min(Math.trunc(availableQuestions), DEFAULT_FAIR_BOARD_TARGET)
		: DEFAULT_FAIR_BOARD_TARGET;
	if (cap < safeTeams) {
		return Math.max(MIN_BOARD_SIZE, cap);
	}
	return Math.floor(cap / safeTeams) * safeTeams;
}

/**
 * Clamps a requested board size into `[MIN_BOARD_SIZE, min(MAX_BOARD_SIZE, availableQuestions)]`,
 * rounding fractional sizes and falling back to `MIN_BOARD_SIZE` when no questions are available.
 */
export function clampBoardSize(boardSize: number, availableQuestions: number): number {
	const upperBound = Math.min(
		MAX_BOARD_SIZE,
		Math.max(MIN_BOARD_SIZE, Math.trunc(availableQuestions) || MIN_BOARD_SIZE)
	);
	return Math.min(Math.max(MIN_BOARD_SIZE, Math.round(boardSize)), upperBound);
}

export const DEFAULT_BRAWL_CONFIG: BrawlArenaConfig = {
	templateId: 'brawl_arena',
	boardSize: DEFAULT_FAIR_BOARD_TARGET,
	tileLabelMode: 'numbers',
	enabledMiniGames: [...AVAILABLE_BRAWL_MINI_GAMES],
	chaosEnabled: true,
	defaultTeamCount: 4
};

export type Rng = () => number;

function clampScore(score: number): number {
	return Math.max(0, Math.round(score));
}

function shuffle<T>(items: readonly T[], rng: Rng): T[] {
	const copy = [...items];
	for (let i = copy.length - 1; i > 0; i -= 1) {
		const j = Math.floor(rng() * (i + 1));
		[copy[i], copy[j]] = [copy[j], copy[i]];
	}
	return copy;
}

function cloneMiniGameState(miniGame: BrawlMiniGameState): BrawlMiniGameState {
	switch (miniGame.kind) {
		case 'mystery_boxes':
			return { ...miniGame, boxes: miniGame.boxes.map((b) => ({ ...b })) };
		case 'spin_wheel':
			return { ...miniGame, wedges: miniGame.wedges.map((w) => ({ ...w })) };
		case 'minesweeper':
			return {
				...miniGame,
				cells: miniGame.cells.map((c) => ({ ...c })),
				pickedIndices: [...miniGame.pickedIndices]
			};
		case 'soccer_shot':
			return { ...miniGame };
		case 'bounty_posters':
			return {
				...miniGame,
				values: [...miniGame.values],
				pickedIndices: [...miniGame.pickedIndices]
			};
		case 'fishing':
			return { ...miniGame, spots: miniGame.spots.map((s) => ({ ...s })) };
		case 'basketball_shot':
			return { ...miniGame, shots: miniGame.shots.map((s) => ({ ...s })) };
		case 'stepping_stones':
			return {
				...miniGame,
				trapIndices: [...miniGame.trapIndices],
				pickedIndices: [...miniGame.pickedIndices]
			};
	}
}

function cloneBrawlPhase(phase: BrawlArenaState['phase']): BrawlArenaState['phase'] {
	if (phase.kind === 'board') return { kind: 'board' };
	if (phase.kind === 'podium') return { kind: 'podium' };
	if (phase.kind === 'question') {
		return {
			...phase,
			eliminatedOptionIndices: [...phase.eliminatedOptionIndices]
		};
	}
	return {
		...phase,
		miniGame: cloneMiniGameState(phase.miniGame)
	};
}

function pushUndoFrame(
	state: BrawlArenaState,
	description: string,
	phase?: BrawlArenaState['phase']
): BrawlUndoFrame[] {
	const frame: BrawlUndoFrame = {
		teams: state.teams.map((t) => ({ ...t })),
		activeTeamIndex: state.activeTeamIndex,
		usedTileIndices: state.tiles.map((t, idx) => (t.used ? idx : -1)).filter((idx) => idx >= 0),
		...(phase ? { phase: cloneBrawlPhase(phase) } : {}),
		description
	};
	return [...state.undoStack, frame].slice(-MAX_UNDO_FRAMES);
}

function nextTeamIndex(current: number, teamCount: number): number {
	if (teamCount <= 0) return 0;
	return (current + 1) % teamCount;
}

function advanceTeamMemberTurn(teams: readonly TeamState[], teamIndex: number): TeamState[] {
	return teams.map((t, idx) =>
		idx === teamIndex ? { ...t, memberTurnIndex: (t.memberTurnIndex ?? 0) + 1 } : { ...t }
	);
}

function allTilesUsed(tiles: readonly BrawlTile[]): boolean {
	return tiles.every((t) => t.used);
}

export function validateBrawlConfig(config: BrawlArenaConfig): string | null {
	if (
		!Number.isInteger(config.boardSize) ||
		config.boardSize < MIN_BOARD_SIZE ||
		config.boardSize > MAX_BOARD_SIZE
	) {
		return `Board size must be between ${MIN_BOARD_SIZE} and ${MAX_BOARD_SIZE}.`;
	}
	if (
		!Number.isInteger(config.defaultTeamCount) ||
		config.defaultTeamCount < MIN_TEAMS ||
		config.defaultTeamCount > MAX_TEAMS
	) {
		return `Team count must be between ${MIN_TEAMS} and ${MAX_TEAMS}.`;
	}
	if (config.enabledMiniGames.length === 0) {
		return 'Enable at least one reward mini-game.';
	}
	const availableSet = new Set<BrawlMiniGameId>(AVAILABLE_BRAWL_MINI_GAMES);
	for (const id of config.enabledMiniGames) {
		if (!availableSet.has(id)) {
			return `Mini-game "${id}" is not yet available.`;
		}
	}
	if (
		config.timerSec !== undefined &&
		config.timerSec !== 0 &&
		config.timerSec !== 15 &&
		config.timerSec !== 30 &&
		config.timerSec !== 60
	) {
		return 'Timer must be Per-question, Off, 15s, 30s, or 60s.';
	}
	return null;
}

/**
 * Generates sequential tile labels (`1..N`) or grid coordinates (`A1..D7` style).
 */
export function generateTileLabels(count: number, mode: 'numbers' | 'grid'): string[] {
	if (mode === 'numbers') {
		return Array.from({ length: count }, (_, idx) => String(idx + 1));
	}
	const cols = count <= 12 ? 4 : count <= 20 ? 5 : count <= 28 ? 7 : 6;
	const rowLetters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
	return Array.from({ length: count }, (_, idx) => {
		const row = Math.floor(idx / cols);
		const col = (idx % cols) + 1;
		return `${rowLetters[row % rowLetters.length]}${col}`;
	});
}

/**
 * Shuffles multiple-choice options once at session launch (unless `keepOptionOrder`
 * is true), remapping `correctIndices` to follow the moved options.
 */
export function shuffleQuestionOptions(
	question: QuestionSnapshot,
	rng: Rng = Math.random
): QuestionSnapshot {
	if (
		question.kind !== 'multiple_choice' ||
		!question.options ||
		!question.correctIndices ||
		question.keepOptionOrder
	) {
		return {
			...question,
			...(question.options ? { options: [...question.options] } : {}),
			...(question.correctIndices ? { correctIndices: [...question.correctIndices] } : {})
		};
	}

	const correctSet = new Set(question.correctIndices);
	const indexed = question.options.map((text, idx) => ({
		text,
		isCorrect: correctSet.has(idx)
	}));
	const shuffled = shuffle(indexed, rng);
	return {
		...question,
		options: shuffled.map((item) => item.text),
		correctIndices: shuffled
			.map((item, idx) => (item.isCorrect ? idx : -1))
			.filter((idx) => idx >= 0)
	};
}

/**
 * Assigns enabled mini-games across `count` tiles with balanced coverage so
 * every enabled mini-game appears at least once when `count >= enabled.length`.
 */
export function assignMiniGamesToTiles(
	count: number,
	enabledMiniGames: readonly BrawlMiniGameId[],
	rng: Rng = Math.random
): BrawlMiniGameId[] {
	const pool =
		enabledMiniGames.length > 0 ? [...enabledMiniGames] : [...AVAILABLE_BRAWL_MINI_GAMES];
	const assigned: BrawlMiniGameId[] = [];
	while (assigned.length < count) {
		const batch = shuffle(pool, rng);
		for (const id of batch) {
			if (assigned.length < count) assigned.push(id);
		}
	}
	return shuffle(assigned, rng);
}

function buildMysteryBoxPool(chaosEnabled: boolean): RewardEffect[] {
	const base: RewardEffect[] = [
		{ kind: 'points', delta: 10, label: '+10 pts' },
		{ kind: 'points', delta: 25, label: '+25 pts' },
		{ kind: 'points', delta: 50, label: '+50 pts' },
		{ kind: 'points', delta: 100, label: '+100 pts' },
		{ kind: 'points', delta: -10, label: '-10 pts' },
		{ kind: 'points', delta: -25, label: '-25 pts' },
		{ kind: 'all_teams', delta: 10, label: 'All Teams +10!' }
	];
	if (chaosEnabled) {
		base.push({ kind: 'switch_points', label: 'Switch Points!' });
		base.push({ kind: 'lose_all', label: 'Lose All Points!' });
	}
	return base;
}

function buildSpinWheelWedges(chaosEnabled: boolean): RewardEffect[] {
	return [
		{ kind: 'points', delta: 10, label: '+10' },
		{ kind: 'points', delta: 25, label: '+25' },
		{ kind: 'points', delta: 100, label: '+100' },
		{ kind: 'points', delta: -10, label: '-10' },
		{ kind: 'all_teams', delta: 10, label: 'All +10' },
		chaosEnabled
			? { kind: 'switch_points', label: 'Switch!' }
			: { kind: 'all_teams', delta: 10, label: 'All +10' },
		{ kind: 'points', delta: 50, label: '+50' },
		{ kind: 'points', delta: 25, label: '+25' }
	];
}

function buildMinesweeperCells(rng: Rng): MinesweeperCell[] {
	const deck: Array<Omit<MinesweeperCell, 'label'>> = [
		{ value: 100, kind: 'trophy' },
		...Array.from({ length: 5 }, () => ({ value: 10, kind: 'purple_gem' as const })),
		...Array.from({ length: 5 }, () => ({ value: 5, kind: 'green_gem' as const })),
		{ value: -5, kind: 'bomb' },
		{ value: -5, kind: 'bomb' },
		{ value: -10, kind: 'bomb' },
		{ value: -10, kind: 'bomb' },
		{ value: -25, kind: 'bomb' }
	];
	const labels = Array.from({ length: 16 }, (_, idx) => {
		const row = 'ABCD'[Math.floor(idx / 4)];
		const col = (idx % 4) + 1;
		return `${row}${col}`;
	});
	return shuffle(deck, rng).map((cell, idx) => ({
		...cell,
		label: labels[idx]
	}));
}

function buildFishingSpots(chaosEnabled: boolean, rng: Rng): RewardEffect[] {
	const deck: RewardEffect[] = [
		{ kind: 'points', delta: 50, label: 'Fish +50!' },
		{ kind: 'points', delta: 50, label: 'Fish +50!' },
		{ kind: 'all_teams', delta: 10, label: 'Yellow Box: All +10!' },
		{ kind: 'points', delta: -10, label: 'Mine -10' },
		{ kind: 'points', delta: -25, label: 'Mine -25' },
		{ kind: 'points', delta: -50, label: 'Big Mine -50' },
		chaosEnabled
			? { kind: 'switch_points', label: 'Purple Box: Switch!' }
			: { kind: 'points', delta: 75, label: 'Golden Fish +75!' }
	];
	return shuffle(deck, rng);
}

export function createMiniGameState(
	miniGameId: BrawlMiniGameId,
	chaosEnabled: boolean,
	rng: Rng = Math.random
): BrawlMiniGameState {
	switch (miniGameId) {
		case 'spin_wheel':
			return {
				kind: 'spin_wheel',
				wedges: buildSpinWheelWedges(chaosEnabled),
				spun: false
			};
		case 'minesweeper':
			return {
				kind: 'minesweeper',
				cells: buildMinesweeperCells(rng),
				pickedIndices: [],
				totalDelta: 0,
				completed: false
			};
		case 'soccer_shot':
			return {
				kind: 'soccer_shot',
				goalieDive: Math.floor(rng() * 3)
			};
		case 'bounty_posters':
			return {
				kind: 'bounty_posters',
				values: shuffle([5, 15, 20, 25, 30, 35, 50], rng),
				pickedIndices: [],
				totalDelta: 0,
				completed: false
			};
		case 'fishing':
			return {
				kind: 'fishing',
				spots: buildFishingSpots(chaosEnabled, rng)
			};
		case 'basketball_shot':
			return {
				kind: 'basketball_shot',
				shots: shuffle(
					[
						{ made: true, label: 'SWISH! +100 pts', delta: 100 },
						{ made: true, label: 'SWISH! +100 pts', delta: 100 },
						{ made: false, label: 'Rim Out! 0 pts', delta: 0 }
					],
					rng
				)
			};
		case 'stepping_stones': {
			const trapIndices = shuffle([0, 1, 2, 3, 4, 5, 6], rng)
				.slice(0, 2)
				.sort((a, b) => a - b);
			return {
				kind: 'stepping_stones',
				trapIndices,
				pickedIndices: [],
				status: 'playing'
			};
		}
		case 'mystery_boxes':
		default: {
			const pool = buildMysteryBoxPool(chaosEnabled);
			const chosen = shuffle(pool, rng).slice(0, 3);
			return {
				kind: 'mystery_boxes',
				boxes: chosen
			};
		}
	}
}

export function createBrawlArenaState(
	questions: readonly QuestionSnapshot[],
	teams: readonly TeamSetup[],
	config: BrawlArenaConfig,
	rng: Rng = Math.random
): BrawlArenaState {
	if (questions.length === 0) {
		throw new Error('Select at least one question before launching.');
	}
	if (teams.length < MIN_TEAMS || teams.length > MAX_TEAMS) {
		throw new Error(`Configure between ${MIN_TEAMS} and ${MAX_TEAMS} teams.`);
	}
	const tileCount = Math.min(config.boardSize, questions.length);
	const selectedQuestions = shuffle(questions, rng).slice(0, tileCount);
	const labels = generateTileLabels(tileCount, config.tileLabelMode);
	const miniGames = assignMiniGamesToTiles(tileCount, config.enabledMiniGames, rng);

	const tiles: BrawlTile[] = selectedQuestions.map((question, idx) => ({
		label: labels[idx],
		used: false,
		miniGameId: miniGames[idx],
		question: shuffleQuestionOptions(question, rng)
	}));

	return {
		teams: teams.map((t) => ({ ...t, score: 0, memberTurnIndex: 0 })),
		activeTeamIndex: 0,
		phase: { kind: 'board' },
		tiles,
		undoStack: []
	};
}

export function selectTile(state: BrawlArenaState, tileIndex: number): BrawlArenaState {
	if (state.phase.kind !== 'board') {
		throw new Error('Return to the board before selecting another tile.');
	}
	const tile = state.tiles[tileIndex];
	if (!tile || tile.used) {
		throw new Error('That tile is unavailable.');
	}
	return {
		...state,
		phase: {
			kind: 'question',
			tileIndex,
			eliminatedOptionIndices: [],
			answerRevealed: false,
			pendingWrongChoice: false,
			attemptingTeamIndex: state.activeTeamIndex,
			isStealAttempt: false
		},
		lastBanner: undefined
	};
}

export function applyRewardEffect(
	state: BrawlArenaState,
	teamIndex: number,
	effect: RewardEffect
): { teams: TeamState[]; awaitingSwap: boolean; outcomeLabel: string; outcomeDelta: number } {
	const teams = state.teams.map((t) => ({ ...t }));
	if (effect.kind === 'points') {
		const before = teams[teamIndex].score;
		const after = clampScore(before + effect.delta);
		teams[teamIndex].score = after;
		return {
			teams,
			awaitingSwap: false,
			outcomeLabel: effect.label,
			outcomeDelta: after - before
		};
	}
	if (effect.kind === 'all_teams') {
		for (const team of teams) {
			team.score = clampScore(team.score + effect.delta);
		}
		return {
			teams,
			awaitingSwap: false,
			outcomeLabel: effect.label,
			outcomeDelta: effect.delta
		};
	}
	if (effect.kind === 'lose_all') {
		const before = teams[teamIndex].score;
		teams[teamIndex].score = 0;
		return {
			teams,
			awaitingSwap: false,
			outcomeLabel: effect.label,
			outcomeDelta: -before
		};
	}
	return {
		teams,
		awaitingSwap: true,
		outcomeLabel: effect.label,
		outcomeDelta: 0
	};
}

function enterMiniGameForCorrectAnswer(
	state: BrawlArenaState,
	tileIndex: number,
	winnerTeamIndex: number,
	config: BrawlArenaConfig,
	rng: Rng
): BrawlArenaState {
	const tile = state.tiles[tileIndex];
	const miniGame = createMiniGameState(tile.miniGameId, config.chaosEnabled, rng);
	return {
		...state,
		activeTeamIndex: winnerTeamIndex,
		phase: {
			kind: 'minigame',
			tileIndex,
			miniGame,
			awaitingSwap: false
		},
		lastBanner: `${state.teams[winnerTeamIndex].name} got it right!`
	};
}

export function submitMcAnswer(
	state: BrawlArenaState,
	optionIndex: number,
	config: BrawlArenaConfig,
	rng: Rng = Math.random
): BrawlArenaState {
	if (state.phase.kind !== 'question') {
		throw new Error('No question is currently active.');
	}
	if (state.phase.pendingWrongChoice) {
		throw new Error('Choose End Turn or Pass / Steal first.');
	}
	const tile = state.tiles[state.phase.tileIndex];
	if (tile.question.kind !== 'multiple_choice' || !tile.question.options) {
		throw new Error('Current question is not multiple choice.');
	}
	if (optionIndex < 0 || optionIndex >= tile.question.options.length) {
		throw new Error('Selected option is out of range.');
	}
	if (state.phase.eliminatedOptionIndices.includes(optionIndex)) {
		throw new Error('That option was already eliminated.');
	}

	const isCorrect = (tile.question.correctIndices ?? []).includes(optionIndex);
	if (isCorrect) {
		const undoStack = pushUndoFrame(
			state,
			`Tile ${tile.label}: answered "${tile.question.options[optionIndex]}"`,
			state.phase
		);
		const next = enterMiniGameForCorrectAnswer(
			state,
			state.phase.tileIndex,
			state.phase.attemptingTeamIndex,
			config,
			rng
		);
		return { ...next, undoStack };
	}

	const undoStack = pushUndoFrame(
		state,
		`Tile ${tile.label}: wrong choice "${tile.question.options[optionIndex]}"`,
		state.phase
	);
	return {
		...state,
		undoStack,
		phase: {
			...state.phase,
			eliminatedOptionIndices: [...state.phase.eliminatedOptionIndices, optionIndex],
			pendingWrongChoice: true,
			wrongFeedback: `"${tile.question.options[optionIndex]}" is not correct.`
		}
	};
}

export function revealOpenAnswer(state: BrawlArenaState): BrawlArenaState {
	if (state.phase.kind !== 'question') {
		throw new Error('No question is currently active.');
	}
	return {
		...state,
		phase: {
			...state.phase,
			answerRevealed: true
		}
	};
}

export function judgeOpenAnswer(
	state: BrawlArenaState,
	correct: boolean,
	config: BrawlArenaConfig,
	rng: Rng = Math.random
): BrawlArenaState {
	if (state.phase.kind !== 'question') {
		throw new Error('No question is currently active.');
	}
	const tile = state.tiles[state.phase.tileIndex];
	if (correct) {
		const undoStack = pushUndoFrame(state, `Tile ${tile.label}: judged correct`, state.phase);
		const next = enterMiniGameForCorrectAnswer(
			state,
			state.phase.tileIndex,
			state.phase.attemptingTeamIndex,
			config,
			rng
		);
		return { ...next, undoStack };
	}
	const undoStack = pushUndoFrame(state, `Tile ${tile.label}: judged incorrect`, state.phase);
	return {
		...state,
		undoStack,
		phase: {
			...state.phase,
			pendingWrongChoice: true,
			wrongFeedback: `${state.teams[state.phase.attemptingTeamIndex].name} missed this prompt.`
		}
	};
}

export function resolveWrongAnswer(
	state: BrawlArenaState,
	resolution: { kind: 'end_turn' } | { kind: 'steal'; teamIndex: number }
): BrawlArenaState {
	if (state.phase.kind !== 'question') {
		throw new Error('No question is currently active.');
	}
	if (resolution.kind === 'end_turn') {
		const tileIndex = state.phase.tileIndex;
		const tile = state.tiles[tileIndex];
		const undoStack = pushUndoFrame(state, `Ended turn on tile ${tile.label}`);
		const tiles = state.tiles.map((t, idx) => (idx === tileIndex ? { ...t, used: true } : t));
		const finished = allTilesUsed(tiles);
		return {
			...state,
			teams: advanceTeamMemberTurn(state.teams, state.activeTeamIndex),
			tiles,
			undoStack,
			activeTeamIndex: nextTeamIndex(state.activeTeamIndex, state.teams.length),
			phase: finished ? { kind: 'podium' } : { kind: 'board' },
			lastBanner: `Tile ${tile.label} closed.`
		};
	}

	if (resolution.teamIndex < 0 || resolution.teamIndex >= state.teams.length) {
		throw new Error('Steal team is out of range.');
	}
	const undoStack = pushUndoFrame(
		state,
		`Passed steal to ${state.teams[resolution.teamIndex].name}`,
		state.phase
	);
	return {
		...state,
		undoStack,
		phase: {
			...state.phase,
			pendingWrongChoice: false,
			attemptingTeamIndex: resolution.teamIndex,
			isStealAttempt: true,
			wrongFeedback: undefined
		},
		lastBanner: `${state.teams[resolution.teamIndex].name} is attempting a steal!`
	};
}

export type BrawlMiniGameStepAction =
	| { kind: 'pick_box'; boxIndex: number }
	| { kind: 'spin_wheel' }
	| { kind: 'pick_mine_cell'; cellIndex: number }
	| { kind: 'kick_soccer'; directionIndex: number }
	| { kind: 'pick_bounty'; posterIndex: number }
	| { kind: 'cast_line'; spotIndex: number }
	| { kind: 'shoot_basketball'; shotIndex: number }
	| { kind: 'step_stone'; stoneIndex: number }
	| { kind: 'select_swap_target'; targetTeamIndex: number }
	| { kind: 'skip_swap' }
	| { kind: 'continue' };

function finalizeMiniGameOutcome(
	state: BrawlArenaState,
	tileIndex: number,
	nextMiniGame: BrawlMiniGameState,
	undoDescription: string,
	effect: RewardEffect
): BrawlArenaState {
	const undoStack = pushUndoFrame(state, undoDescription);
	const tiles = state.tiles.map((t, idx) => (idx === tileIndex ? { ...t, used: true } : t));
	const applied = applyRewardEffect(state, state.activeTeamIndex, effect);
	return {
		...state,
		teams: applied.teams,
		tiles,
		undoStack,
		phase: {
			kind: 'minigame',
			tileIndex,
			miniGame: nextMiniGame,
			awaitingSwap: applied.awaitingSwap,
			outcomeLabel: applied.outcomeLabel,
			outcomeDelta: applied.outcomeDelta
		},
		lastBanner: `${state.teams[state.activeTeamIndex].name}: ${applied.outcomeLabel}`
	};
}

export function playMiniGameStep(
	state: BrawlArenaState,
	action: BrawlMiniGameStepAction,
	rng: Rng = Math.random
): BrawlArenaState {
	if (state.phase.kind !== 'minigame') {
		throw new Error('No mini-game is currently active.');
	}
	const { tileIndex, miniGame, awaitingSwap } = state.phase;
	const tile = state.tiles[tileIndex];

	if (action.kind === 'select_swap_target') {
		if (!awaitingSwap) throw new Error('No point swap is waiting.');
		if (
			action.targetTeamIndex < 0 ||
			action.targetTeamIndex >= state.teams.length ||
			action.targetTeamIndex === state.activeTeamIndex
		) {
			throw new Error('Choose a different team to swap points with.');
		}
		const teams = state.teams.map((t) => ({ ...t }));
		const activeScore = teams[state.activeTeamIndex].score;
		const targetScore = teams[action.targetTeamIndex].score;
		teams[state.activeTeamIndex].score = targetScore;
		teams[action.targetTeamIndex].score = activeScore;
		return {
			...state,
			teams,
			phase: {
				...state.phase,
				awaitingSwap: false,
				outcomeLabel: `Swapped with ${teams[action.targetTeamIndex].name}!`
			},
			lastBanner: `${teams[state.activeTeamIndex].name} swapped points with ${teams[action.targetTeamIndex].name}!`
		};
	}

	if (action.kind === 'skip_swap') {
		if (!awaitingSwap) throw new Error('No point swap is waiting.');
		return {
			...state,
			phase: {
				...state.phase,
				awaitingSwap: false,
				swapSkipped: true,
				outcomeLabel: 'Swap skipped by teacher'
			},
			lastBanner: 'Swap skipped.'
		};
	}

	if (action.kind === 'continue') {
		if (awaitingSwap) throw new Error('Complete or skip the point swap first.');
		const tiles = state.tiles.map((t, idx) => (idx === tileIndex ? { ...t, used: true } : t));
		const finished = allTilesUsed(tiles);
		return {
			...state,
			teams: advanceTeamMemberTurn(state.teams, state.activeTeamIndex),
			tiles,
			activeTeamIndex: nextTeamIndex(state.activeTeamIndex, state.teams.length),
			phase: finished ? { kind: 'podium' } : { kind: 'board' }
		};
	}

	if (action.kind === 'pick_box') {
		if (miniGame.kind !== 'mystery_boxes')
			throw new Error('Current mini-game is not Mystery Boxes.');
		if (miniGame.pickedIndex !== undefined) throw new Error('A box has already been picked.');
		const effect = miniGame.boxes[action.boxIndex];
		if (!effect) throw new Error('Invalid mystery box index.');

		return finalizeMiniGameOutcome(
			state,
			tileIndex,
			{ ...miniGame, pickedIndex: action.boxIndex },
			`Tile ${tile.label} Mystery Box (${effect.label})`,
			effect
		);
	}

	if (action.kind === 'spin_wheel') {
		if (miniGame.kind !== 'spin_wheel') throw new Error('Current mini-game is not Spin the Wheel.');
		if (miniGame.spun) throw new Error('The wheel has already been spun.');
		const targetIndex = Math.floor(rng() * miniGame.wedges.length);
		const effect = miniGame.wedges[targetIndex];
		return finalizeMiniGameOutcome(
			state,
			tileIndex,
			{ ...miniGame, targetIndex, spun: true },
			`Tile ${tile.label} Spin (${effect.label})`,
			effect
		);
	}

	if (action.kind === 'pick_mine_cell') {
		if (miniGame.kind !== 'minesweeper') throw new Error('Current mini-game is not Minesweeper.');
		if (miniGame.completed) throw new Error('All 4 cells have already been picked.');
		const cell = miniGame.cells[action.cellIndex];
		if (!cell) throw new Error('Invalid cell index.');
		if (miniGame.pickedIndices.includes(action.cellIndex)) {
			throw new Error('That cell was already opened.');
		}
		const pickedIndices = [...miniGame.pickedIndices, action.cellIndex];
		const totalDelta = miniGame.totalDelta + cell.value;
		const completed = pickedIndices.length >= 4;
		if (!completed) {
			return {
				...state,
				phase: {
					kind: 'minigame',
					tileIndex,
					miniGame: { ...miniGame, pickedIndices, totalDelta, completed: false },
					awaitingSwap: false
				}
			};
		}
		const sign = totalDelta >= 0 ? `+${totalDelta}` : `${totalDelta}`;
		const label = `Total: ${sign} pts`;
		const undoStack = pushUndoFrame(state, `Tile ${tile.label} Minesweeper (${sign} pts)`);
		const tiles = state.tiles.map((t, idx) => (idx === tileIndex ? { ...t, used: true } : t));
		const applied = applyRewardEffect(state, state.activeTeamIndex, {
			kind: 'points',
			delta: totalDelta,
			label
		});
		return {
			...state,
			teams: applied.teams,
			tiles,
			undoStack,
			phase: {
				kind: 'minigame',
				tileIndex,
				miniGame: { ...miniGame, pickedIndices, totalDelta, completed: true },
				awaitingSwap: false,
				outcomeLabel: applied.outcomeLabel,
				outcomeDelta: applied.outcomeDelta
			},
			lastBanner: `${state.teams[state.activeTeamIndex].name}: ${label}`
		};
	}

	if (action.kind === 'kick_soccer') {
		if (miniGame.kind !== 'soccer_shot') throw new Error('Current mini-game is not Soccer Shot.');
		if (miniGame.chosenIndex !== undefined) throw new Error('Shot already taken.');
		if (action.directionIndex < 0 || action.directionIndex > 2) {
			throw new Error('Choose Left, Center, or Right.');
		}
		const scored = action.directionIndex !== miniGame.goalieDive;
		const effect: RewardEffect = scored
			? { kind: 'points', delta: 100, label: 'GOAL! +100 pts' }
			: { kind: 'points', delta: 0, label: 'Saved! 0 pts' };
		const undoStack = pushUndoFrame(state, `Tile ${tile.label} Soccer Shot (${effect.label})`);
		const tiles = state.tiles.map((t, idx) => (idx === tileIndex ? { ...t, used: true } : t));
		const applied = applyRewardEffect(state, state.activeTeamIndex, effect);
		return {
			...state,
			teams: applied.teams,
			tiles,
			undoStack,
			phase: {
				kind: 'minigame',
				tileIndex,
				miniGame: { ...miniGame, chosenIndex: action.directionIndex, scored },
				awaitingSwap: false,
				outcomeLabel: applied.outcomeLabel,
				outcomeDelta: applied.outcomeDelta
			},
			lastBanner: `${state.teams[state.activeTeamIndex].name}: ${effect.label}`
		};
	}

	if (action.kind === 'pick_bounty') {
		if (miniGame.kind !== 'bounty_posters') {
			throw new Error('Current mini-game is not Bounty Posters.');
		}
		if (miniGame.completed) throw new Error('All 3 posters have already been picked.');
		const value = miniGame.values[action.posterIndex];
		if (value === undefined) throw new Error('Invalid poster index.');
		if (miniGame.pickedIndices.includes(action.posterIndex)) {
			throw new Error('That poster was already picked.');
		}
		const pickedIndices = [...miniGame.pickedIndices, action.posterIndex];
		const totalDelta = miniGame.totalDelta + value;
		const completed = pickedIndices.length >= 3;
		if (!completed) {
			return {
				...state,
				phase: {
					kind: 'minigame',
					tileIndex,
					miniGame: { ...miniGame, pickedIndices, totalDelta, completed: false },
					awaitingSwap: false
				}
			};
		}
		const label = `Total Bounty: +${totalDelta} pts`;
		const undoStack = pushUndoFrame(state, `Tile ${tile.label} Bounty (+${totalDelta} pts)`);
		const tiles = state.tiles.map((t, idx) => (idx === tileIndex ? { ...t, used: true } : t));
		const applied = applyRewardEffect(state, state.activeTeamIndex, {
			kind: 'points',
			delta: totalDelta,
			label
		});
		return {
			...state,
			teams: applied.teams,
			tiles,
			undoStack,
			phase: {
				kind: 'minigame',
				tileIndex,
				miniGame: { ...miniGame, pickedIndices, totalDelta, completed: true },
				awaitingSwap: false,
				outcomeLabel: applied.outcomeLabel,
				outcomeDelta: applied.outcomeDelta
			},
			lastBanner: `${state.teams[state.activeTeamIndex].name}: ${label}`
		};
	}

	if (action.kind === 'cast_line') {
		if (miniGame.kind !== 'fishing') throw new Error('Current mini-game is not Fishing.');
		if (miniGame.pickedIndex !== undefined) throw new Error('Already cast the line.');
		const effect = miniGame.spots[action.spotIndex];
		if (!effect) throw new Error('Invalid fishing spot index.');
		const undoStack = pushUndoFrame(state, `Tile ${tile.label} Fishing (${effect.label})`);
		const tiles = state.tiles.map((t, idx) => (idx === tileIndex ? { ...t, used: true } : t));
		const applied = applyRewardEffect(state, state.activeTeamIndex, effect);
		return {
			...state,
			teams: applied.teams,
			tiles,
			undoStack,
			phase: {
				kind: 'minigame',
				tileIndex,
				miniGame: { ...miniGame, pickedIndex: action.spotIndex },
				awaitingSwap: applied.awaitingSwap,
				outcomeLabel: applied.outcomeLabel,
				outcomeDelta: applied.outcomeDelta
			},
			lastBanner: `${state.teams[state.activeTeamIndex].name}: ${applied.outcomeLabel}`
		};
	}

	if (action.kind === 'shoot_basketball') {
		if (miniGame.kind !== 'basketball_shot') {
			throw new Error('Current mini-game is not Basketball Shot.');
		}
		if (miniGame.pickedIndex !== undefined) throw new Error('Shot already taken.');
		const shot = miniGame.shots[action.shotIndex];
		if (!shot) throw new Error('Invalid shot index.');
		const undoStack = pushUndoFrame(state, `Tile ${tile.label} Basketball (${shot.label})`);
		const tiles = state.tiles.map((t, idx) => (idx === tileIndex ? { ...t, used: true } : t));
		const applied = applyRewardEffect(state, state.activeTeamIndex, {
			kind: 'points',
			delta: shot.delta,
			label: shot.label
		});
		return {
			...state,
			teams: applied.teams,
			tiles,
			undoStack,
			phase: {
				kind: 'minigame',
				tileIndex,
				miniGame: { ...miniGame, pickedIndex: action.shotIndex },
				awaitingSwap: false,
				outcomeLabel: applied.outcomeLabel,
				outcomeDelta: applied.outcomeDelta
			},
			lastBanner: `${state.teams[state.activeTeamIndex].name}: ${shot.label}`
		};
	}

	if (action.kind === 'step_stone') {
		if (miniGame.kind !== 'stepping_stones') {
			throw new Error('Current mini-game is not Stepping Stones.');
		}
		if (miniGame.status !== 'playing') throw new Error('Stepping Stones round is already over.');
		if (action.stoneIndex < 0 || action.stoneIndex >= 7) {
			throw new Error('Invalid stone index.');
		}
		if (miniGame.pickedIndices.includes(action.stoneIndex)) {
			throw new Error('That stone was already stepped on.');
		}
		const pickedIndices = [...miniGame.pickedIndices, action.stoneIndex];
		const hitTrap = miniGame.trapIndices.includes(action.stoneIndex);
		if (hitTrap) {
			const undoStack = pushUndoFrame(state, `Tile ${tile.label} Stepping Stones (Wipeout)`);
			const tiles = state.tiles.map((t, idx) => (idx === tileIndex ? { ...t, used: true } : t));
			return {
				...state,
				tiles,
				undoStack,
				phase: {
					kind: 'minigame',
					tileIndex,
					miniGame: { ...miniGame, pickedIndices, status: 'failed' },
					awaitingSwap: false,
					outcomeLabel: 'BOOM! Trap stone! 0 pts',
					outcomeDelta: 0
				},
				lastBanner: `${state.teams[state.activeTeamIndex].name} hit a trap stone!`
			};
		}
		if (pickedIndices.length >= 3) {
			const undoStack = pushUndoFrame(state, `Tile ${tile.label} Stepping Stones (+100 pts)`);
			const tiles = state.tiles.map((t, idx) => (idx === tileIndex ? { ...t, used: true } : t));
			const applied = applyRewardEffect(state, state.activeTeamIndex, {
				kind: 'points',
				delta: 100,
				label: 'Safe Crossing! +100 pts'
			});
			return {
				...state,
				teams: applied.teams,
				tiles,
				undoStack,
				phase: {
					kind: 'minigame',
					tileIndex,
					miniGame: { ...miniGame, pickedIndices, status: 'cleared' },
					awaitingSwap: false,
					outcomeLabel: applied.outcomeLabel,
					outcomeDelta: applied.outcomeDelta
				},
				lastBanner: `${state.teams[state.activeTeamIndex].name}: Safe Crossing! +100 pts`
			};
		}
		return {
			...state,
			phase: {
				kind: 'minigame',
				tileIndex,
				miniGame: { ...miniGame, pickedIndices, status: 'playing' },
				awaitingSwap: false
			}
		};
	}

	throw new Error('Unsupported mini-game action.');
}

export type TeacherOverrideAction =
	| { kind: 'set_active_team'; teamIndex: number }
	| { kind: 'set_team_member_turn'; teamIndex: number; memberIndex: number }
	| { kind: 'adjust_score'; teamIndex: number; delta: number }
	| { kind: 'undo' }
	| { kind: 'finish_game' };

export function applyTeacherOverride(
	state: BrawlArenaState,
	action: TeacherOverrideAction
): BrawlArenaState {
	if (action.kind === 'set_active_team') {
		if (action.teamIndex < 0 || action.teamIndex >= state.teams.length) {
			throw new Error('Team index out of range.');
		}
		if (action.teamIndex === state.activeTeamIndex) return state;
		const undoStack = pushUndoFrame(
			state,
			`Switched turn to ${state.teams[action.teamIndex].name}`
		);
		return {
			...state,
			activeTeamIndex: action.teamIndex,
			undoStack,
			lastBanner: `${state.teams[action.teamIndex].name}'s turn.`
		};
	}

	if (action.kind === 'set_team_member_turn') {
		if (action.teamIndex < 0 || action.teamIndex >= state.teams.length) {
			throw new Error('Team index out of range.');
		}
		if (!Number.isInteger(action.memberIndex) || action.memberIndex < 0) {
			throw new Error('Member index must be a non-negative integer.');
		}
		const teams = state.teams.map((t, idx) =>
			idx === action.teamIndex ? { ...t, memberTurnIndex: action.memberIndex } : { ...t }
		);
		return {
			...state,
			teams
		};
	}

	if (action.kind === 'adjust_score') {
		if (action.teamIndex < 0 || action.teamIndex >= state.teams.length) {
			throw new Error('Team index out of range.');
		}
		if (!Number.isFinite(action.delta) || action.delta === 0) return state;
		const team = state.teams[action.teamIndex];
		const sign = action.delta > 0 ? `+${action.delta}` : `${action.delta}`;
		const undoStack = pushUndoFrame(state, `${team.name} ${sign}`);
		const teams = state.teams.map((t, idx) =>
			idx === action.teamIndex ? { ...t, score: clampScore(t.score + action.delta) } : { ...t }
		);
		return {
			...state,
			teams,
			undoStack,
			lastBanner: `${team.name}: ${sign} pts`
		};
	}

	if (action.kind === 'undo') {
		if (state.undoStack.length === 0) return state;
		const undoStack = [...state.undoStack];
		const last = undoStack.pop()!;
		const usedSet = new Set(last.usedTileIndices);
		return {
			...state,
			teams: last.teams.map((t) => ({ ...t })),
			activeTeamIndex: last.activeTeamIndex,
			tiles: state.tiles.map((t, idx) => ({ ...t, used: usedSet.has(idx) })),
			phase: last.phase ? cloneBrawlPhase(last.phase) : { kind: 'board' },
			undoStack,
			lastBanner: `Undid: ${last.description}`
		};
	}

	return {
		...state,
		phase: { kind: 'podium' },
		lastBanner: 'Game finished!'
	};
}

/**
 * Computes dense tie-aware podium standings (`1, 1, 2, 3`).
 */
export function computePodiumStandings(teams: readonly TeamState[]): PodiumStanding[] {
	const sorted = [...teams].sort((a, b) => b.score - a.score);
	const standings: PodiumStanding[] = [];
	let currentRank = 0;
	let previousScore: number | null = null;
	for (const team of sorted) {
		if (previousScore === null || team.score !== previousScore) {
			currentRank += 1;
			previousScore = team.score;
		}
		standings.push({ rank: currentRank, team });
	}
	return standings;
}
