import type {
	BrawlArenaConfig,
	BrawlArenaState,
	BrawlMiniGameId,
	BrawlMiniGameState,
	BrawlTile,
	BrawlUndoFrame,
	PodiumStanding,
	QuestionSnapshot,
	RewardEffect,
	TeamSetup,
	TeamState
} from './types';

/**
 * Mini-games currently playable in Brawl Arena.
 * Expanded from 2 → all 8 in Ticket 4 (#326).
 */
export const AVAILABLE_BRAWL_MINI_GAMES: readonly BrawlMiniGameId[] = [
	'mystery_boxes',
	'spin_wheel'
] as const;

export const MAX_UNDO_FRAMES = 15;
export const MIN_TEAMS = 2;
export const MAX_TEAMS = 6;
export const MIN_BOARD_SIZE = 1;
export const MAX_BOARD_SIZE = 36;

export const DEFAULT_BRAWL_CONFIG: BrawlArenaConfig = {
	templateId: 'brawl_arena',
	boardSize: 16,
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

function pushUndoFrame(state: BrawlArenaState, description: string): BrawlUndoFrame[] {
	const frame: BrawlUndoFrame = {
		teams: state.teams.map((t) => ({ ...t })),
		activeTeamIndex: state.activeTeamIndex,
		usedTileIndices: state.tiles.map((t, idx) => (t.used ? idx : -1)).filter((idx) => idx >= 0),
		description
	};
	return [...state.undoStack, frame].slice(-MAX_UNDO_FRAMES);
}

function nextTeamIndex(current: number, teamCount: number): number {
	if (teamCount <= 0) return 0;
	return (current + 1) % teamCount;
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
		config.timerSec !== 15 &&
		config.timerSec !== 30 &&
		config.timerSec !== 60
	) {
		return 'Timer must be Off, 15s, 30s, or 60s.';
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

export function createMiniGameState(
	miniGameId: BrawlMiniGameId,
	chaosEnabled: boolean,
	rng: Rng = Math.random
): BrawlMiniGameState {
	if (miniGameId === 'spin_wheel') {
		return {
			kind: 'spin_wheel',
			wedges: buildSpinWheelWedges(chaosEnabled),
			spun: false
		};
	}
	const pool = buildMysteryBoxPool(chaosEnabled);
	const chosen = shuffle(pool, rng).slice(0, 3);
	return {
		kind: 'mystery_boxes',
		boxes: chosen
	};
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
		teams: teams.map((t) => ({ ...t, score: 0 })),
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
		return enterMiniGameForCorrectAnswer(
			state,
			state.phase.tileIndex,
			state.phase.attemptingTeamIndex,
			config,
			rng
		);
	}

	return {
		...state,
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
	if (correct) {
		return enterMiniGameForCorrectAnswer(
			state,
			state.phase.tileIndex,
			state.phase.attemptingTeamIndex,
			config,
			rng
		);
	}
	return {
		...state,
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
	return {
		...state,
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
	| { kind: 'select_swap_target'; targetTeamIndex: number }
	| { kind: 'skip_swap' }
	| { kind: 'continue' };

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

		const undoStack = pushUndoFrame(state, `Tile ${tile.label} Mystery Box (${effect.label})`);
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
				miniGame: { ...miniGame, pickedIndex: action.boxIndex },
				awaitingSwap: applied.awaitingSwap,
				outcomeLabel: applied.outcomeLabel,
				outcomeDelta: applied.outcomeDelta
			},
			lastBanner: `${state.teams[state.activeTeamIndex].name}: ${applied.outcomeLabel}`
		};
	}

	if (action.kind === 'spin_wheel') {
		if (miniGame.kind !== 'spin_wheel') throw new Error('Current mini-game is not Spin the Wheel.');
		if (miniGame.spun) throw new Error('The wheel has already been spun.');
		const targetIndex = Math.floor(rng() * miniGame.wedges.length);
		const effect = miniGame.wedges[targetIndex];
		const undoStack = pushUndoFrame(state, `Tile ${tile.label} Spin (${effect.label})`);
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
				miniGame: { ...miniGame, targetIndex, spun: true },
				awaitingSwap: applied.awaitingSwap,
				outcomeLabel: applied.outcomeLabel,
				outcomeDelta: applied.outcomeDelta
			},
			lastBanner: `${state.teams[state.activeTeamIndex].name}: ${applied.outcomeLabel}`
		};
	}

	throw new Error('Unsupported mini-game action.');
}

export type TeacherOverrideAction =
	| { kind: 'set_active_team'; teamIndex: number }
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
			phase: { kind: 'board' },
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
