import { shuffleQuestionOptions, type Rng, type TeacherOverrideAction } from './brawl_arena';
import {
	computeReachableNodes,
	findShortestSimplePath,
	ROAD_RUNNER_START_NODE,
	ROAD_RUNNER_NODES
} from './road_runner_map';
import type {
	QuestionSnapshot,
	RoadRunnerAction,
	RoadRunnerBoardItem,
	RoadRunnerConfig,
	RoadRunnerItemPayload,
	RoadRunnerItemVisual,
	RoadRunnerPhase,
	RoadRunnerRevealOutcomeKind,
	RoadRunnerState,
	RoadRunnerUndoFrame,
	TeamSetup,
	TeamState
} from './types';

export const ROAD_RUNNER_MIN_TEAMS = 2;
export const ROAD_RUNNER_MAX_TEAMS = 16;
export const ROAD_RUNNER_MAX_QUESTIONS = 200;
export const TARGET_ACTIVE_ITEMS = 10;
export const MAX_UNDO_FRAMES = 15;

export const DEFAULT_ROAD_RUNNER_CONFIG: RoadRunnerConfig = {
	templateId: 'road_runner',
	trapLimit: 6,
	tacoTimeEnabled: true,
	recycleQuestions: false,
	diceColor: 'green',
	gameClockMin: 0,
	defaultTeamCount: 4
};

export const ROAD_RUNNER_SAFE_VISUALS: readonly RoadRunnerItemVisual[] = [
	'taco',
	'burrito',
	'crate',
	'can_beans',
	'can_soup',
	'can_meatballs',
	'can_ham',
	'can_empty',
	'can_pineapple'
];

export const ROAD_RUNNER_SAFE_POINTS_POOL: readonly number[] = [1, 2, 2, 2, 3, 3, 3, 5, 5, 5];

export const ROAD_RUNNER_TACO_TIME_OPTION_POOLS: readonly (readonly number[])[] = [
	[10, 5, -5],
	[20, 1, -5],
	[10, 2, -5]
];

const ANVIL_VISUALS: readonly RoadRunnerItemVisual[] = ['crate', 'taco'];
const GRENADE_VISUALS: readonly RoadRunnerItemVisual[] = [
	'burrito',
	'can_beans',
	'can_soup',
	'can_meatballs',
	'can_ham',
	'can_empty',
	'can_pineapple'
];

const VALID_TRAP_LIMITS: readonly number[] = [0, 4, 6, 8];
const VALID_DICE_COLORS: readonly string[] = ['green', 'pink', 'cyan'];
const VALID_GAME_CLOCK_MIN: readonly number[] = [0, 5, 10, 15, 20];
const VALID_TIMER_OVERRIDES: readonly number[] = [0, 15, 30, 60];

export function validateRoadRunnerConfig(config: RoadRunnerConfig): string | null {
	if (!VALID_TRAP_LIMITS.includes(config.trapLimit)) {
		return 'Trap limit must be Off (0), 4, 6, or 8.';
	}
	if (
		!Number.isInteger(config.defaultTeamCount) ||
		config.defaultTeamCount < ROAD_RUNNER_MIN_TEAMS ||
		config.defaultTeamCount > ROAD_RUNNER_MAX_TEAMS
	) {
		return `Team count must be between ${ROAD_RUNNER_MIN_TEAMS} and ${ROAD_RUNNER_MAX_TEAMS}.`;
	}
	if (!VALID_DICE_COLORS.includes(config.diceColor)) {
		return 'Dice color must be green, pink, or cyan.';
	}
	if (!VALID_GAME_CLOCK_MIN.includes(config.gameClockMin)) {
		return 'Game clock must be Off (0), 5, 10, 15, or 20 minutes.';
	}
	if (config.timerSec !== undefined && !VALID_TIMER_OVERRIDES.includes(config.timerSec)) {
		return 'Timer must be Per-question, Off, 15s, 30s, or 60s.';
	}
	return null;
}

function clampScore(score: number): number {
	return Math.max(0, Math.round(score));
}

function clamp01(value: number): number {
	if (!Number.isFinite(value)) return 0;
	return Math.min(0.999999999, Math.max(0, value));
}

function pickIndex(length: number, rng: Rng): number {
	if (length <= 0) return 0;
	return Math.floor(clamp01(rng()) * length);
}

function pickOne<T>(items: readonly T[], rng: Rng): T {
	return items[pickIndex(items.length, rng)];
}

function shuffle<T>(items: readonly T[], rng: Rng): T[] {
	const copy = [...items];
	for (let i = copy.length - 1; i > 0; i -= 1) {
		const j = pickIndex(i + 1, rng);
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

function formatDelta(delta: number): string {
	return delta >= 0 ? `+${delta}` : `${delta}`;
}

function cloneItemPayload(payload: RoadRunnerItemPayload): RoadRunnerItemPayload {
	if (payload.kind === 'points') return { ...payload };
	if (payload.kind === 'trap') return { ...payload };
	return { kind: 'taco_time' };
}

function cloneBoardItems(items: readonly RoadRunnerBoardItem[]): RoadRunnerBoardItem[] {
	return items.map((item) => ({ ...item, payload: cloneItemPayload(item.payload) }));
}

function cloneRoadRunnerPhase(phase: RoadRunnerPhase): RoadRunnerPhase {
	if (phase.kind === 'board') return { kind: 'board' };
	if (phase.kind === 'question') {
		return {
			...phase,
			eliminatedOptionIndices: [...phase.eliminatedOptionIndices]
		};
	}
	if (phase.kind === 'moving') {
		return {
			...phase,
			reachableNodes: [...phase.reachableNodes]
		};
	}
	if (phase.kind === 'taco_time') {
		return {
			...phase,
			path: [...phase.path],
			options: [...phase.options]
		};
	}
	if (phase.kind === 'reveal') {
		return {
			...phase,
			path: [...phase.path]
		};
	}
	return { ...phase };
}

function pushRoadRunnerUndoFrame(
	state: RoadRunnerState,
	description: string,
	phase?: RoadRunnerPhase
): RoadRunnerUndoFrame[] {
	const frame: RoadRunnerUndoFrame = {
		teams: state.teams.map((team) => ({ ...team })),
		activeTeamIndex: state.activeTeamIndex,
		roadRunnerNode: state.roadRunnerNode,
		trapsTriggered: state.trapsTriggered,
		questionIndex: state.questionIndex,
		questionsAnsweredCount: state.questionsAnsweredCount,
		items: cloneBoardItems(state.items),
		...(phase ? { phase: cloneRoadRunnerPhase(phase) } : {}),
		description
	};
	return [...state.undoStack, frame].slice(-MAX_UNDO_FRAMES);
}

function recycleQuestionDeck(questions: readonly QuestionSnapshot[], rng: Rng): QuestionSnapshot[] {
	return shuffle(questions, rng).map((question) => shuffleQuestionOptions(question, rng));
}

type SpawnResult = {
	items: RoadRunnerBoardItem[];
	nextItemSeq: number;
};

function makeTrapSpawn(rng: Rng): { visual: RoadRunnerItemVisual; payload: RoadRunnerItemPayload } {
	const trapKind: 'anvil' | 'grenade' = rng() < 0.5 ? 'anvil' : 'grenade';
	if (trapKind === 'anvil') {
		return {
			visual: pickOne(ANVIL_VISUALS, rng),
			payload: { kind: 'trap', trapKind: 'anvil', penalty: -10 }
		};
	}
	return {
		visual: pickOne(GRENADE_VISUALS, rng),
		payload: { kind: 'trap', trapKind: 'grenade', penalty: -20 }
	};
}

function makeSafeSpawn(rng: Rng): { visual: RoadRunnerItemVisual; payload: RoadRunnerItemPayload } {
	const visual = pickOne(ROAD_RUNNER_SAFE_VISUALS, rng);
	const points = pickOne(ROAD_RUNNER_SAFE_POINTS_POOL, rng);
	const isGeyserCrate = visual === 'crate' && rng() < 0.3;
	return {
		visual,
		payload: {
			kind: 'points',
			points,
			...(isGeyserCrate ? { isGeyserCrate: true } : {})
		}
	};
}

function spawnMissingItems(args: {
	items: readonly RoadRunnerBoardItem[];
	nextItemSeq: number;
	roadRunnerNode: number;
	trapsTriggered: number;
	config: RoadRunnerConfig;
	rng: Rng;
	initial?: boolean;
}): SpawnResult {
	const { config, rng } = args;
	const items = [...args.items];
	let nextItemSeq = args.nextItemSeq;

	const desiredTraps =
		config.trapLimit > 0 ? Math.max(0, Math.min(2, config.trapLimit - args.trapsTriggered)) : 2;
	const existingTraps = items.filter((item) => item.payload.kind === 'trap').length;
	const hasTaco = items.some((item) => item.payload.kind === 'taco_time');
	const missingTraps = Math.max(0, desiredTraps - existingTraps);

	let missingTaco = 0;
	if (config.tacoTimeEnabled && !hasTaco) {
		if (args.initial) {
			missingTaco = 1;
		} else {
			const guaranteedByPickupCount = nextItemSeq > 0 && nextItemSeq % 4 === 0;
			if (guaranteedByPickupCount || rng() < 0.35) missingTaco = 1;
		}
	}

	const capacity = Math.max(0, TARGET_ACTIVE_ITEMS - items.length);
	const trapCount = Math.min(missingTraps, capacity);
	const remainingAfterTraps = capacity - trapCount;
	const tacoCount = Math.min(missingTaco, remainingAfterTraps);
	const safeCount = remainingAfterTraps - tacoCount;

	const planned: Array<{ visual: RoadRunnerItemVisual; payload: RoadRunnerItemPayload }> = [];
	for (let i = 0; i < trapCount; i += 1) planned.push(makeTrapSpawn(rng));
	if (tacoCount > 0) {
		planned.push({ visual: 'taco_bonus', payload: { kind: 'taco_time' } });
	}
	for (let i = 0; i < safeCount; i += 1) planned.push(makeSafeSpawn(rng));

	if (planned.length === 0) return { items, nextItemSeq };

	const occupied = new Set(items.map((item) => item.nodeId));
	occupied.add(args.roadRunnerNode);
	occupied.add(ROAD_RUNNER_START_NODE);
	const freeNodes = ROAD_RUNNER_NODES.map((node) => node.id).filter((id) => !occupied.has(id));
	const chosenNodes = shuffle(freeNodes, rng).slice(0, planned.length);

	for (let idx = 0; idx < planned.length && idx < chosenNodes.length; idx += 1) {
		nextItemSeq += 1;
		const spawn = planned[idx];
		items.push({
			id: `rr-item-${nextItemSeq}`,
			nodeId: chosenNodes[idx],
			visual: spawn.visual,
			payload: cloneItemPayload(spawn.payload)
		});
	}

	items.sort((a, b) => a.nodeId - b.nodeId);
	return { items, nextItemSeq };
}

export function createRoadRunnerState(
	questions: readonly QuestionSnapshot[],
	teams: readonly TeamSetup[],
	config: RoadRunnerConfig,
	rng: Rng = Math.random
): RoadRunnerState {
	if (questions.length === 0) {
		throw new Error('Select at least one question before launching.');
	}
	if (teams.length < ROAD_RUNNER_MIN_TEAMS || teams.length > ROAD_RUNNER_MAX_TEAMS) {
		throw new Error(
			`Configure between ${ROAD_RUNNER_MIN_TEAMS} and ${ROAD_RUNNER_MAX_TEAMS} teams.`
		);
	}

	const deck = shuffle(questions, rng)
		.slice(0, ROAD_RUNNER_MAX_QUESTIONS)
		.map((question) => shuffleQuestionOptions(question, rng));
	const spawned = spawnMissingItems({
		items: [],
		nextItemSeq: 0,
		roadRunnerNode: ROAD_RUNNER_START_NODE,
		trapsTriggered: 0,
		config,
		rng,
		initial: true
	});

	return {
		templateId: 'road_runner',
		teams: teams.map((team) => ({ ...team, score: 0, memberTurnIndex: 0 })),
		activeTeamIndex: 0,
		roadRunnerNode: ROAD_RUNNER_START_NODE,
		trapsTriggered: 0,
		items: spawned.items,
		nextItemSeq: spawned.nextItemSeq,
		questions: deck,
		questionIndex: 0,
		questionsAnsweredCount: 0,
		phase: { kind: 'board' },
		undoStack: []
	};
}

export function startRoadRunnerQuestion(
	state: RoadRunnerState,
	config: RoadRunnerConfig,
	rng: Rng = Math.random
): RoadRunnerState {
	if (state.phase.kind !== 'board') {
		throw new Error('Return to the board before asking a question.');
	}
	if (state.questions.length === 0) {
		return {
			...state,
			phase: { kind: 'podium', endedByTraps: false },
			lastBanner: 'No questions available.'
		};
	}

	let questions = state.questions;
	let questionIndex = state.questionIndex;
	if (questionIndex >= questions.length) {
		if (!config.recycleQuestions) {
			return {
				...state,
				phase: { kind: 'podium', endedByTraps: false },
				lastBanner: 'All questions answered!'
			};
		}
		questions = recycleQuestionDeck(questions, rng);
		questionIndex = 0;
	}

	return {
		...state,
		questions,
		questionIndex,
		phase: {
			kind: 'question',
			eliminatedOptionIndices: [],
			answerRevealed: false,
			pendingWrongChoice: false,
			attemptingTeamIndex: state.activeTeamIndex,
			isStealAttempt: false
		},
		lastBanner: undefined
	};
}

export function startRoadRunnerFreeRoll(state: RoadRunnerState): RoadRunnerState {
	if (state.phase.kind !== 'board') {
		throw new Error('Return to the board before starting a free roll.');
	}
	return {
		...state,
		phase: { kind: 'ready_to_roll', consumedQuestion: false },
		lastBanner: `${state.teams[state.activeTeamIndex]?.name ?? 'Team'} is rolling!`
	};
}

export function submitRoadRunnerMcAnswer(
	state: RoadRunnerState,
	optionIndex: number
): RoadRunnerState {
	if (state.phase.kind !== 'question') {
		throw new Error('No question is currently active.');
	}
	if (state.phase.pendingWrongChoice) {
		throw new Error('Choose End Turn or Pass / Steal first.');
	}
	const question = state.questions[state.questionIndex];
	if (!question || question.kind !== 'multiple_choice' || !question.options) {
		throw new Error('Current question is not multiple choice.');
	}
	if (!Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex >= question.options.length) {
		throw new Error('Selected option is out of range.');
	}
	if (state.phase.eliminatedOptionIndices.includes(optionIndex)) {
		throw new Error('That option was already eliminated.');
	}

	const isCorrect = (question.correctIndices ?? []).includes(optionIndex);
	if (isCorrect) {
		const undoStack = pushRoadRunnerUndoFrame(
			state,
			`Answered "${question.options[optionIndex]}"`,
			state.phase
		);
		const teamName = state.teams[state.phase.attemptingTeamIndex]?.name ?? 'Team';
		return {
			...state,
			activeTeamIndex: state.phase.attemptingTeamIndex,
			questionIndex: state.questionIndex + 1,
			questionsAnsweredCount: state.questionsAnsweredCount + 1,
			undoStack,
			phase: { kind: 'ready_to_roll', consumedQuestion: true },
			lastBanner: `${teamName} got it right! Roll the dice!`
		};
	}

	const undoStack = pushRoadRunnerUndoFrame(
		state,
		`Wrong choice "${question.options[optionIndex]}"`,
		state.phase
	);
	return {
		...state,
		undoStack,
		phase: {
			...state.phase,
			eliminatedOptionIndices: [...state.phase.eliminatedOptionIndices, optionIndex],
			pendingWrongChoice: true,
			wrongFeedback: `"${question.options[optionIndex]}" is not correct.`
		}
	};
}

export function revealRoadRunnerOpenAnswer(state: RoadRunnerState): RoadRunnerState {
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

export function judgeRoadRunnerOpenAnswer(
	state: RoadRunnerState,
	correct: boolean
): RoadRunnerState {
	if (state.phase.kind !== 'question') {
		throw new Error('No question is currently active.');
	}
	if (correct) {
		const undoStack = pushRoadRunnerUndoFrame(state, 'Judged answer correct', state.phase);
		const teamName = state.teams[state.phase.attemptingTeamIndex]?.name ?? 'Team';
		return {
			...state,
			activeTeamIndex: state.phase.attemptingTeamIndex,
			questionIndex: state.questionIndex + 1,
			questionsAnsweredCount: state.questionsAnsweredCount + 1,
			undoStack,
			phase: { kind: 'ready_to_roll', consumedQuestion: true },
			lastBanner: `${teamName} got it right! Roll the dice!`
		};
	}
	const undoStack = pushRoadRunnerUndoFrame(state, 'Judged answer incorrect', state.phase);
	return {
		...state,
		undoStack,
		phase: {
			...state.phase,
			pendingWrongChoice: true,
			wrongFeedback: `${state.teams[state.phase.attemptingTeamIndex]?.name ?? 'Team'} missed this prompt.`
		}
	};
}

export function resolveRoadRunnerWrongAnswer(
	state: RoadRunnerState,
	resolution: { kind: 'end_turn' } | { kind: 'steal'; teamIndex: number },
	config: RoadRunnerConfig,
	_rng: Rng = Math.random
): RoadRunnerState {
	if (state.phase.kind !== 'question') {
		throw new Error('No question is currently active.');
	}

	if (resolution.kind === 'end_turn') {
		const undoStack = pushRoadRunnerUndoFrame(
			state,
			`Ended turn on question ${state.questionIndex + 1}`
		);
		const teams = advanceTeamMemberTurn(state.teams, state.activeTeamIndex);
		const activeTeamIndex = nextTeamIndex(state.activeTeamIndex, state.teams.length);
		const questionIndex = state.questionIndex + 1;
		const questionsAnsweredCount = state.questionsAnsweredCount + 1;

		if (questionIndex >= state.questions.length) {
			if (config.recycleQuestions) {
				// Defer reshuffling until `startRoadRunnerQuestion` so Undo still
				// restores the exact question that was just ended.
				return {
					...state,
					teams,
					activeTeamIndex,
					questionIndex,
					questionsAnsweredCount,
					phase: { kind: 'board' },
					undoStack,
					lastBanner: 'Deck complete — next question will recycle!'
				};
			}
			return {
				...state,
				teams,
				activeTeamIndex,
				questionIndex,
				questionsAnsweredCount,
				phase: { kind: 'podium', endedByTraps: false },
				undoStack,
				lastBanner: 'All questions answered!'
			};
		}

		return {
			...state,
			teams,
			activeTeamIndex,
			questionIndex,
			questionsAnsweredCount,
			phase: { kind: 'board' },
			undoStack,
			lastBanner: `${state.teams[activeTeamIndex]?.name ?? 'Next team'}'s turn.`
		};
	}

	if (
		!Number.isInteger(resolution.teamIndex) ||
		resolution.teamIndex < 0 ||
		resolution.teamIndex >= state.teams.length
	) {
		throw new Error('Steal team is out of range.');
	}

	const undoStack = pushRoadRunnerUndoFrame(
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

export function rollRoadRunnerDice(
	state: RoadRunnerState,
	rng: Rng = Math.random
): RoadRunnerState {
	if (state.phase.kind !== 'ready_to_roll') {
		throw new Error('Ready the dice before rolling.');
	}
	const diceRoll = 1 + pickIndex(6, rng);
	const reachableNodes = computeReachableNodes(state.roadRunnerNode, diceRoll);
	return {
		...state,
		phase: {
			kind: 'moving',
			diceRoll,
			reachableNodes,
			consumedQuestion: state.phase.consumedQuestion
		},
		lastBanner: `${state.teams[state.activeTeamIndex]?.name ?? 'Team'} rolled ${diceRoll}!`
	};
}

export function moveRoadRunnerToNode(
	state: RoadRunnerState,
	targetNodeId: number,
	config: RoadRunnerConfig,
	rng: Rng = Math.random
): RoadRunnerState {
	if (state.phase.kind !== 'moving') {
		throw new Error('Roll the dice before moving.');
	}
	const { diceRoll, reachableNodes, consumedQuestion } = state.phase;
	if (!reachableNodes.includes(targetNodeId)) {
		throw new Error('Target node is not reachable with this roll.');
	}
	const path = findShortestSimplePath(state.roadRunnerNode, targetNodeId, diceRoll);
	if (!path) {
		throw new Error('No road path to the target node.');
	}

	const picked = state.items.find((item) => item.nodeId === targetNodeId);
	const undoStack = pushRoadRunnerUndoFrame(
		state,
		picked ? `Moved to node ${targetNodeId} (${picked.visual})` : `Moved to node ${targetNodeId}`
	);

	if (!picked) {
		const label = 'Empty road.';
		return {
			...state,
			roadRunnerNode: targetNodeId,
			undoStack,
			phase: {
				kind: 'reveal',
				outcomeKind: 'empty',
				path,
				targetNodeId,
				delta: 0,
				label,
				resetToStart: false,
				gameOverByTraps: false,
				consumedQuestion
			},
			lastBanner: label
		};
	}

	const remainingItems = state.items.filter((item) => item.id !== picked.id);
	const payload = picked.payload;

	if (payload.kind === 'taco_time') {
		const pool = pickOne(ROAD_RUNNER_TACO_TIME_OPTION_POOLS, rng);
		const options = shuffle(pool, rng);
		const spawned = spawnMissingItems({
			items: remainingItems,
			nextItemSeq: state.nextItemSeq,
			roadRunnerNode: targetNodeId,
			trapsTriggered: state.trapsTriggered,
			config,
			rng
		});
		return {
			...state,
			roadRunnerNode: targetNodeId,
			items: spawned.items,
			nextItemSeq: spawned.nextItemSeq,
			undoStack,
			phase: {
				kind: 'taco_time',
				targetNodeId,
				path,
				options,
				consumedQuestion
			},
			lastBanner: 'Taco Time! Pick a taco!'
		};
	}

	if (payload.kind === 'points') {
		const delta = payload.points;
		const teams = applyScoreDelta(state.teams, state.activeTeamIndex, delta);
		const spawned = spawnMissingItems({
			items: remainingItems,
			nextItemSeq: state.nextItemSeq,
			roadRunnerNode: targetNodeId,
			trapsTriggered: state.trapsTriggered,
			config,
			rng
		});
		const isGeyser = payload.isGeyserCrate === true;
		const outcomeKind: RoadRunnerRevealOutcomeKind = isGeyser ? 'geyser_crate' : 'points';
		const label = isGeyser
			? `Geyser Crate! ${formatDelta(delta)} pts`
			: `${formatDelta(delta)} pts`;
		return {
			...state,
			teams,
			roadRunnerNode: targetNodeId,
			items: spawned.items,
			nextItemSeq: spawned.nextItemSeq,
			undoStack,
			phase: {
				kind: 'reveal',
				outcomeKind,
				path,
				targetNodeId,
				visual: picked.visual,
				delta,
				label,
				resetToStart: false,
				gameOverByTraps: false,
				consumedQuestion
			},
			lastBanner: label
		};
	}

	const delta = payload.penalty;
	const teams = applyScoreDelta(state.teams, state.activeTeamIndex, delta);
	const trapsTriggered = state.trapsTriggered + 1;
	const gameOverByTraps = config.trapLimit > 0 && trapsTriggered >= config.trapLimit;
	const spawned = spawnMissingItems({
		items: remainingItems,
		nextItemSeq: state.nextItemSeq,
		roadRunnerNode: ROAD_RUNNER_START_NODE,
		trapsTriggered,
		config,
		rng
	});
	const outcomeKind: RoadRunnerRevealOutcomeKind =
		payload.trapKind === 'anvil' ? 'anvil_trap' : 'grenade_trap';
	const trapLabel = payload.trapKind === 'anvil' ? 'Anvil Trap!' : 'Grenade Trap!';
	const label = `${trapLabel} ${formatDelta(delta)} pts`;

	return {
		...state,
		teams,
		roadRunnerNode: ROAD_RUNNER_START_NODE,
		trapsTriggered,
		items: spawned.items,
		nextItemSeq: spawned.nextItemSeq,
		undoStack,
		phase: {
			kind: 'reveal',
			outcomeKind,
			path,
			targetNodeId,
			visual: picked.visual,
			delta,
			label,
			resetToStart: true,
			gameOverByTraps,
			consumedQuestion
		},
		lastBanner: label
	};
}

export function pickRoadRunnerTaco(state: RoadRunnerState, optionIndex: number): RoadRunnerState {
	if (state.phase.kind !== 'taco_time') {
		throw new Error('No Taco Time choice is active.');
	}
	const { options, path, targetNodeId, consumedQuestion } = state.phase;
	if (!Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex >= options.length) {
		throw new Error('Choose one of the three tacos.');
	}
	const delta = options[optionIndex];
	const teams = applyScoreDelta(state.teams, state.activeTeamIndex, delta);
	const label = `Taco Time! ${formatDelta(delta)} pts`;
	return {
		...state,
		teams,
		phase: {
			kind: 'reveal',
			outcomeKind: 'taco_time_result',
			path,
			targetNodeId,
			visual: 'taco_bonus',
			delta,
			label,
			resetToStart: false,
			gameOverByTraps: false,
			consumedQuestion
		},
		lastBanner: label
	};
}

export function continueRoadRunnerAfterReveal(
	state: RoadRunnerState,
	config: RoadRunnerConfig,
	_rng: Rng = Math.random
): RoadRunnerState {
	if (state.phase.kind !== 'reveal') {
		throw new Error('Resolve the current move before continuing.');
	}
	const { gameOverByTraps, consumedQuestion } = state.phase;
	if (gameOverByTraps) {
		return {
			...state,
			phase: { kind: 'podium', endedByTraps: true },
			lastBanner: 'Game over! Trap limit reached.'
		};
	}

	const teams = advanceTeamMemberTurn(state.teams, state.activeTeamIndex);
	const activeTeamIndex = nextTeamIndex(state.activeTeamIndex, state.teams.length);

	if (consumedQuestion && state.questionIndex >= state.questions.length) {
		if (config.recycleQuestions) {
			// Defer reshuffling until `startRoadRunnerQuestion` so Undo still
			// restores the exact question deck order.
			return {
				...state,
				teams,
				activeTeamIndex,
				phase: { kind: 'board' },
				lastBanner: `${teams[activeTeamIndex]?.name ?? 'Next team'}'s turn.`
			};
		}
		return {
			...state,
			teams,
			activeTeamIndex,
			phase: { kind: 'podium', endedByTraps: false },
			lastBanner: 'All questions answered!'
		};
	}

	return {
		...state,
		teams,
		activeTeamIndex,
		phase: { kind: 'board' },
		lastBanner: `${teams[activeTeamIndex]?.name ?? 'Next team'}'s turn.`
	};
}

export type RoadRunnerTeacherOverrideAction = TeacherOverrideAction;

export function applyRoadRunnerTeacherOverride(
	state: RoadRunnerState,
	action: TeacherOverrideAction
): RoadRunnerState {
	if (action.kind === 'set_active_team') {
		if (action.teamIndex < 0 || action.teamIndex >= state.teams.length) {
			throw new Error('Team index out of range.');
		}
		if (action.teamIndex === state.activeTeamIndex) return state;
		const undoStack = pushRoadRunnerUndoFrame(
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
		const teams = state.teams.map((team, idx) =>
			idx === action.teamIndex ? { ...team, memberTurnIndex: action.memberIndex } : { ...team }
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
		const sign = formatDelta(action.delta);
		const undoStack = pushRoadRunnerUndoFrame(state, `${team.name} ${sign}`);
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
		const last = undoStack.pop();
		if (!last) return state;
		return {
			...state,
			teams: last.teams.map((team) => ({ ...team })),
			activeTeamIndex: last.activeTeamIndex,
			roadRunnerNode: last.roadRunnerNode,
			trapsTriggered: last.trapsTriggered,
			questionIndex: last.questionIndex,
			questionsAnsweredCount: last.questionsAnsweredCount,
			items: cloneBoardItems(last.items),
			phase: last.phase ? cloneRoadRunnerPhase(last.phase) : { kind: 'board' },
			undoStack,
			lastBanner: `Undid: ${last.description}`
		};
	}

	return {
		...state,
		phase: { kind: 'podium', endedByTraps: false },
		lastBanner: 'Game finished!'
	};
}

export function playRoadRunnerAction(
	state: RoadRunnerState,
	action: RoadRunnerAction,
	config: RoadRunnerConfig,
	rng: Rng = Math.random
): RoadRunnerState {
	if (action.kind === 'ask_question') {
		return startRoadRunnerQuestion(state, config, rng);
	}
	if (action.kind === 'free_roll') {
		return startRoadRunnerFreeRoll(state);
	}
	if (action.kind === 'roll_dice') {
		return rollRoadRunnerDice(state, rng);
	}
	if (action.kind === 'move_to_node') {
		return moveRoadRunnerToNode(state, action.targetNodeId, config, rng);
	}
	if (action.kind === 'pick_taco') {
		return pickRoadRunnerTaco(state, action.optionIndex);
	}
	if (action.kind === 'continue_after_reveal') {
		return continueRoadRunnerAfterReveal(state, config, rng);
	}
	throw new Error('Unsupported Road Runner action.');
}
