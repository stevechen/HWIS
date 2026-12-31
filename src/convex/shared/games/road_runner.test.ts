import { describe, expect, it } from 'vite-plus/test';
import {
	BLACK_ROAD_SVG_PATH,
	computeReachableNodes,
	findShortestSimplePath,
	ROAD_NODE_ADJACENCY,
	ROAD_RUNNER_MAP_HEIGHT,
	ROAD_RUNNER_MAP_WIDTH,
	ROAD_RUNNER_NODES,
	ROAD_RUNNER_START_NODE
} from './road_runner_map';
import {
	applyRoadRunnerTeacherOverride,
	continueRoadRunnerAfterReveal,
	createRoadRunnerState,
	DEFAULT_ROAD_RUNNER_CONFIG,
	judgeRoadRunnerOpenAnswer,
	moveRoadRunnerToNode,
	pickRoadRunnerTaco,
	playRoadRunnerAction,
	resolveRoadRunnerWrongAnswer,
	revealRoadRunnerOpenAnswer,
	rollRoadRunnerDice,
	ROAD_RUNNER_MAX_QUESTIONS,
	ROAD_RUNNER_MAX_TEAMS,
	ROAD_RUNNER_MIN_TEAMS,
	ROAD_RUNNER_SAFE_POINTS_POOL,
	ROAD_RUNNER_TACO_TIME_OPTION_POOLS,
	startRoadRunnerFreeRoll,
	startRoadRunnerQuestion,
	submitRoadRunnerMcAnswer,
	TARGET_ACTIVE_ITEMS,
	validateRoadRunnerConfig
} from './road_runner';
import type {
	QuestionSnapshot,
	RoadRunnerBoardItem,
	RoadRunnerConfig,
	RoadRunnerState,
	TeamSetup
} from './types';

const TEAMS: TeamSetup[] = [
	{ id: 't1', name: 'Red', mascotId: 'blaze', color: '#ef4444' },
	{ id: 't2', name: 'Blue', mascotId: 'nova', color: '#3b82f6' },
	{ id: 't3', name: 'Green', mascotId: 'pip', color: '#10b981' }
];

const QUESTIONS: QuestionSnapshot[] = [
	{
		kind: 'multiple_choice',
		prompt: 'Past tense of go?',
		options: ['goed', 'went', 'gone', 'going'],
		correctIndices: [1],
		keepOptionOrder: true
	},
	{
		kind: 'multiple_choice',
		prompt: 'Capital of Japan?',
		options: ['Osaka', 'Tokyo', 'Kyoto'],
		correctIndices: [1],
		keepOptionOrder: true
	},
	{
		kind: 'open_prompt',
		prompt: 'Give a synonym for fast.',
		modelAnswer: 'quick'
	}
];

function makeItem(
	nodeId: number,
	visual: RoadRunnerBoardItem['visual'],
	payload: RoadRunnerBoardItem['payload'],
	id = `test-item-${nodeId}`
): RoadRunnerBoardItem {
	return { id, nodeId, visual, payload };
}

function makeState(overrides: Partial<RoadRunnerState> = {}): RoadRunnerState {
	const base = createRoadRunnerState(QUESTIONS, TEAMS, DEFAULT_ROAD_RUNNER_CONFIG, () => 0.42);
	return { ...base, ...overrides };
}

function movingFromStartWithItems(
	items: RoadRunnerBoardItem[],
	config: RoadRunnerConfig = DEFAULT_ROAD_RUNNER_CONFIG,
	overrides: Partial<RoadRunnerState> = {}
): RoadRunnerState {
	const base = makeState();
	return {
		...base,
		items,
		nextItemSeq: 20,
		roadRunnerNode: 1,
		phase: {
			kind: 'moving',
			diceRoll: 1,
			reachableNodes: computeReachableNodes(1, 1),
			consumedQuestion: true
		},
		...overrides
	};
}

describe('Road Runner map geometry & graph', () => {
	it('extracts all 44 nodes within the 1600x900 map and valid safe item bounds', () => {
		expect(ROAD_RUNNER_MAP_WIDTH).toBe(1600);
		expect(ROAD_RUNNER_MAP_HEIGHT).toBe(900);
		expect(ROAD_RUNNER_START_NODE).toBe(1);
		expect(ROAD_RUNNER_NODES).toHaveLength(44);
		const ids = ROAD_RUNNER_NODES.map((node) => node.id);
		expect(ids).toEqual(Array.from({ length: 44 }, (_, idx) => idx + 1));
		for (const node of ROAD_RUNNER_NODES) {
			expect(node.x).toBeGreaterThanOrEqual(0);
			expect(node.x).toBeLessThanOrEqual(1600);
			expect(node.y).toBeGreaterThanOrEqual(0);
			expect(node.y).toBeLessThanOrEqual(900);
			if (node.id >= 2) {
				expect(typeof node.itemX).toBe('number');
				expect(typeof node.itemY).toBe('number');
				expect(node.itemX!).toBeGreaterThanOrEqual(48);
				expect(node.itemX!).toBeLessThanOrEqual(1552);
				expect(node.itemY!).toBeGreaterThanOrEqual(48);
				expect(node.itemY!).toBeLessThanOrEqual(852);
			}
		}
	});

	it('extracts the Black Road SVG path with move, line, and cubic bezier commands', () => {
		expect(BLACK_ROAD_SVG_PATH.startsWith('M ')).toBe(true);
		expect(BLACK_ROAD_SVG_PATH).toContain(' L ');
		expect(BLACK_ROAD_SVG_PATH).toContain(' C ');
		expect(BLACK_ROAD_SVG_PATH).not.toMatch(/NaN|undefined/);
	});

	it('keeps adjacency symmetric with verified intersections at R2, R10, and R23', () => {
		expect(ROAD_NODE_ADJACENCY[2]).toEqual([1, 3, 32, 33]);
		expect(ROAD_NODE_ADJACENCY[10]).toEqual([9, 11, 42, 43]);
		expect(ROAD_NODE_ADJACENCY[23]).toEqual([22, 24, 44]);
		for (const [key, neighbors] of Object.entries(ROAD_NODE_ADJACENCY)) {
			const nodeId = Number(key);
			for (const neighbor of neighbors) {
				expect(ROAD_NODE_ADJACENCY[neighbor]).toContain(nodeId);
			}
		}
	});

	it('computes reachable nodes and shortest simple paths correctly', () => {
		expect(computeReachableNodes(1, 0)).toEqual([]);
		expect(computeReachableNodes(1, 1)).toEqual([2]);
		expect(computeReachableNodes(2, 1)).toEqual([1, 3, 32, 33]);
		expect(computeReachableNodes(2, 2)).toEqual([1, 3, 4, 31, 32, 33, 34].sort((a, b) => a - b));

		expect(findShortestSimplePath(1, 1, 6)).toBeNull();
		expect(findShortestSimplePath(1, 2, 1)).toEqual([1, 2]);
		expect(findShortestSimplePath(1, 2, 0)).toBeNull();
		expect(findShortestSimplePath(2, 10, 20)).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10]);
		expect(findShortestSimplePath(2, 10, 3)).toBeNull();
		expect(findShortestSimplePath(2, 10, 10)).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10]);
		expect(findShortestSimplePath(33, 42, 20)).toEqual([33, 34, 35, 36, 37, 38, 39, 40, 41, 42]);
	});
});

describe('Road Runner configuration & spawning', () => {
	it('validates configs', () => {
		expect(validateRoadRunnerConfig(DEFAULT_ROAD_RUNNER_CONFIG)).toBeNull();
		expect(
			validateRoadRunnerConfig({ ...DEFAULT_ROAD_RUNNER_CONFIG, defaultTeamCount: 1 })
		).toBeTruthy();
		expect(
			validateRoadRunnerConfig({ ...DEFAULT_ROAD_RUNNER_CONFIG, defaultTeamCount: 17 })
		).toBeTruthy();
		expect(validateRoadRunnerConfig({ ...DEFAULT_ROAD_RUNNER_CONFIG, trapLimit: 0 })).toBeNull();
		expect(
			validateRoadRunnerConfig({ ...DEFAULT_ROAD_RUNNER_CONFIG, diceColor: 'pink' })
		).toBeNull();
		expect(
			validateRoadRunnerConfig({ ...DEFAULT_ROAD_RUNNER_CONFIG, gameClockMin: 20 })
		).toBeNull();
		expect(ROAD_RUNNER_MIN_TEAMS).toBe(2);
		expect(ROAD_RUNNER_MAX_TEAMS).toBe(16);
		expect(ROAD_RUNNER_MAX_QUESTIONS).toBe(200);
	});

	it('spawns 10 unique active items with hidden traps, optional taco bonus, and valid payloads', () => {
		const state = createRoadRunnerState(QUESTIONS, TEAMS, DEFAULT_ROAD_RUNNER_CONFIG, () => 0.31);
		expect(state.templateId).toBe('road_runner');
		expect(state.roadRunnerNode).toBe(ROAD_RUNNER_START_NODE);
		expect(state.items).toHaveLength(TARGET_ACTIVE_ITEMS);
		expect(new Set(state.items.map((item) => item.nodeId)).size).toBe(TARGET_ACTIVE_ITEMS);
		expect(state.items.some((item) => item.nodeId === ROAD_RUNNER_START_NODE)).toBe(false);
		expect(state.items.filter((item) => item.payload.kind === 'taco_time')).toHaveLength(1);
		expect(state.items.filter((item) => item.payload.kind === 'trap').length).toBeLessThanOrEqual(
			2
		);
		for (const item of state.items) {
			expect(ROAD_RUNNER_NODES.some((node) => node.id === item.nodeId)).toBe(true);
		}

		const noTaco = createRoadRunnerState(
			QUESTIONS,
			TEAMS,
			{ ...DEFAULT_ROAD_RUNNER_CONFIG, tacoTimeEnabled: false },
			() => 0.31
		);
		expect(noTaco.items.some((item) => item.payload.kind === 'taco_time')).toBe(false);
		expect(noTaco.items).toHaveLength(TARGET_ACTIVE_ITEMS);
	});

	it('keeps 10 items after pickup and never places one on the current or start node', () => {
		const item = makeItem(2, 'taco', { kind: 'points', points: 3 });
		const state = movingFromStartWithItems([item]);
		const moved = moveRoadRunnerToNode(state, 2, DEFAULT_ROAD_RUNNER_CONFIG, () => 0);
		expect(moved.items).toHaveLength(TARGET_ACTIVE_ITEMS);
		expect(moved.items.some((entry) => entry.nodeId === 2)).toBe(false);
		expect(moved.items.some((entry) => entry.nodeId === 1)).toBe(false);
		expect(new Set(moved.items.map((entry) => entry.nodeId)).size).toBe(TARGET_ACTIVE_ITEMS);
		expect(
			moved.items.filter((entry) => entry.payload.kind === 'taco_time').length
		).toBeLessThanOrEqual(1);
	});
});

describe('Road Runner question & turn flow', () => {
	it('supports MC wrong elimination, steal, and correct answer flow', () => {
		let state = startRoadRunnerQuestion(
			createRoadRunnerState(QUESTIONS, TEAMS, DEFAULT_ROAD_RUNNER_CONFIG, () => 0.1),
			DEFAULT_ROAD_RUNNER_CONFIG,
			() => 0.1
		);
		expect(state.phase.kind).toBe('question');
		if (state.phase.kind !== 'question') throw new Error('expected question');
		expect(state.phase.attemptingTeamIndex).toBe(0);
		const question = state.questions[state.questionIndex];
		const correct = question.correctIndices?.[0] ?? 0;
		const wrong = correct === 0 ? 1 : 0;

		state = submitRoadRunnerMcAnswer(state, wrong);
		expect(state.phase.kind).toBe('question');
		if (state.phase.kind !== 'question') throw new Error('expected question');
		expect(state.phase.pendingWrongChoice).toBe(true);
		expect(state.phase.eliminatedOptionIndices).toEqual([wrong]);
		expect(state.phase.wrongFeedback).toContain('not correct');
		expect(() => submitRoadRunnerMcAnswer(state, correct)).toThrow();

		state = resolveRoadRunnerWrongAnswer(
			state,
			{ kind: 'steal', teamIndex: 1 },
			DEFAULT_ROAD_RUNNER_CONFIG
		);
		expect(state.phase.kind).toBe('question');
		if (state.phase.kind !== 'question') throw new Error('expected question');
		expect(state.phase.isStealAttempt).toBe(true);
		expect(state.phase.attemptingTeamIndex).toBe(1);
		expect(state.phase.pendingWrongChoice).toBe(false);
		expect(state.phase.wrongFeedback).toBeUndefined();
		expect(state.questionIndex).toBe(0);

		state = submitRoadRunnerMcAnswer(state, correct);
		expect(state.phase).toEqual({ kind: 'ready_to_roll', consumedQuestion: true });
		expect(state.activeTeamIndex).toBe(1);
		expect(state.questionIndex).toBe(1);
		expect(state.questionsAnsweredCount).toBe(1);
	});

	it('ends turns on wrong answers and advances member turns', () => {
		const state = startRoadRunnerQuestion(
			createRoadRunnerState(QUESTIONS, TEAMS, DEFAULT_ROAD_RUNNER_CONFIG, () => 0.1),
			DEFAULT_ROAD_RUNNER_CONFIG,
			() => 0.1
		);
		const next = resolveRoadRunnerWrongAnswer(
			state,
			{ kind: 'end_turn' },
			DEFAULT_ROAD_RUNNER_CONFIG,
			() => 0.1
		);
		expect(next.phase).toEqual({ kind: 'board' });
		expect(next.questionIndex).toBe(1);
		expect(next.questionsAnsweredCount).toBe(1);
		expect(next.activeTeamIndex).toBe(1);
		expect(next.teams[0].memberTurnIndex).toBe(1);
		expect(next.undoStack).toHaveLength(1);
	});

	it('handles open prompt reveal, wrong judgement, and correct judgement', () => {
		const openQuestions: QuestionSnapshot[] = [QUESTIONS[2]];
		let state = startRoadRunnerQuestion(
			createRoadRunnerState(openQuestions, TEAMS, DEFAULT_ROAD_RUNNER_CONFIG, () => 0.1),
			DEFAULT_ROAD_RUNNER_CONFIG
		);
		state = revealRoadRunnerOpenAnswer(state);
		expect(state.phase.kind).toBe('question');
		if (state.phase.kind !== 'question') throw new Error('expected question');
		expect(state.phase.answerRevealed).toBe(true);
		state = judgeRoadRunnerOpenAnswer(state, false);
		if (state.phase.kind !== 'question') throw new Error('expected question');
		expect(state.phase.pendingWrongChoice).toBe(true);
		state = judgeRoadRunnerOpenAnswer(state, true);
		expect(state.phase).toEqual({ kind: 'ready_to_roll', consumedQuestion: true });
		expect(state.questionIndex).toBe(1);
		expect(state.questionsAnsweredCount).toBe(1);
	});

	it('supports free rolls that do not consume questions', () => {
		const base = createRoadRunnerState(QUESTIONS, TEAMS, DEFAULT_ROAD_RUNNER_CONFIG, () => 0.2);
		let state = startRoadRunnerFreeRoll(base);
		expect(state.phase).toEqual({ kind: 'ready_to_roll', consumedQuestion: false });
		state = rollRoadRunnerDice(state, () => 0);
		expect(state.phase.kind).toBe('moving');
		if (state.phase.kind !== 'moving') throw new Error('expected moving');
		expect(state.phase.diceRoll).toBe(1);
		expect(state.phase.reachableNodes).toEqual([2]);
		state = moveRoadRunnerToNode(state, 2, DEFAULT_ROAD_RUNNER_CONFIG, () => 0);
		if (state.phase.kind === 'taco_time') {
			state = pickRoadRunnerTaco(state, 0);
		}
		expect(state.phase.kind).toBe('reveal');
		state = continueRoadRunnerAfterReveal(state, DEFAULT_ROAD_RUNNER_CONFIG, () => 0);
		expect(state.phase).toEqual({ kind: 'board' });
		expect(state.questionIndex).toBe(0);
		expect(state.questionsAnsweredCount).toBe(0);
		expect(state.activeTeamIndex).toBe(1);
	});
});

describe('Road Runner dice, items, traps, taco time, and game over', () => {
	it('rolls 1..6 and computes reachable nodes', () => {
		const ready: RoadRunnerState = {
			...makeState(),
			phase: { kind: 'ready_to_roll', consumedQuestion: true }
		};
		const one = rollRoadRunnerDice(ready, () => 0);
		expect(one.phase.kind).toBe('moving');
		if (one.phase.kind === 'moving') {
			expect(one.phase.diceRoll).toBe(1);
			expect(one.phase.reachableNodes).toEqual(computeReachableNodes(1, 1));
		}
		const six = rollRoadRunnerDice(ready, () => 0.99);
		if (six.phase.kind === 'moving') {
			expect(six.phase.diceRoll).toBe(6);
			expect(six.phase.reachableNodes).toEqual(computeReachableNodes(1, 6));
		}
	});

	it('handles empty road, safe points, and geyser crate reveals', () => {
		const empty = moveRoadRunnerToNode(
			movingFromStartWithItems([]),
			2,
			DEFAULT_ROAD_RUNNER_CONFIG,
			() => 0
		);
		expect(empty.phase.kind).toBe('reveal');
		if (empty.phase.kind === 'reveal') {
			expect(empty.phase.outcomeKind).toBe('empty');
			expect(empty.phase.delta).toBe(0);
			expect(empty.phase.resetToStart).toBe(false);
			expect(empty.phase.gameOverByTraps).toBe(false);
		}
		expect(empty.roadRunnerNode).toBe(2);

		const pointsState = movingFromStartWithItems(
			[makeItem(2, 'taco', { kind: 'points', points: 3 })],
			DEFAULT_ROAD_RUNNER_CONFIG,
			{
				teams: TEAMS.map((team, idx) => ({
					...team,
					score: idx === 0 ? 2 : 0,
					memberTurnIndex: 0
				}))
			}
		);
		const points = moveRoadRunnerToNode(pointsState, 2, DEFAULT_ROAD_RUNNER_CONFIG, () => 0);
		expect(points.teams[0].score).toBe(5);
		expect(points.phase.kind).toBe('reveal');
		if (points.phase.kind === 'reveal') {
			expect(points.phase.outcomeKind).toBe('points');
			expect(points.phase.visual).toBe('taco');
			expect(points.phase.delta).toBe(3);
			expect(points.phase.label).toContain('+3');
		}
		expect(points.items).toHaveLength(TARGET_ACTIVE_ITEMS);

		const geyserState = movingFromStartWithItems([
			makeItem(2, 'crate', { kind: 'points', points: 5, isGeyserCrate: true })
		]);
		const geyser = moveRoadRunnerToNode(geyserState, 2, DEFAULT_ROAD_RUNNER_CONFIG, () => 0);
		expect(geyser.teams[0].score).toBe(5);
		if (geyser.phase.kind !== 'reveal') throw new Error('expected reveal');
		expect(geyser.phase.outcomeKind).toBe('geyser_crate');
		expect(geyser.phase.delta).toBe(5);
		expect(geyser.phase.visual).toBe('crate');
	});

	it('resets to start on anvil and grenade traps with clamped scores and trap counters', () => {
		const anvilState = movingFromStartWithItems(
			[makeItem(2, 'crate', { kind: 'trap', trapKind: 'anvil', penalty: -10 })],
			DEFAULT_ROAD_RUNNER_CONFIG,
			{
				teams: TEAMS.map((team, idx) => ({
					...team,
					score: idx === 0 ? 4 : 0,
					memberTurnIndex: 0
				}))
			}
		);
		const anvil = moveRoadRunnerToNode(anvilState, 2, DEFAULT_ROAD_RUNNER_CONFIG, () => 0);
		expect(anvil.roadRunnerNode).toBe(ROAD_RUNNER_START_NODE);
		expect(anvil.trapsTriggered).toBe(1);
		expect(anvil.teams[0].score).toBe(0);
		if (anvil.phase.kind !== 'reveal') throw new Error('expected reveal');
		expect(anvil.phase.outcomeKind).toBe('anvil_trap');
		expect(anvil.phase.delta).toBe(-10);
		expect(anvil.phase.resetToStart).toBe(true);
		expect(anvil.phase.gameOverByTraps).toBe(false);
		expect(anvil.items.some((item) => item.nodeId === 1)).toBe(false);

		const grenadeState = movingFromStartWithItems(
			[makeItem(2, 'burrito', { kind: 'trap', trapKind: 'grenade', penalty: -20 })],
			DEFAULT_ROAD_RUNNER_CONFIG,
			{
				teams: TEAMS.map((team, idx) => ({
					...team,
					score: idx === 0 ? 50 : 0,
					memberTurnIndex: 0
				}))
			}
		);
		const grenade = moveRoadRunnerToNode(grenadeState, 2, DEFAULT_ROAD_RUNNER_CONFIG, () => 0);
		expect(grenade.teams[0].score).toBe(30);
		expect(grenade.trapsTriggered).toBe(1);
		if (grenade.phase.kind !== 'reveal') throw new Error('expected reveal');
		expect(grenade.phase.outcomeKind).toBe('grenade_trap');
		expect(grenade.phase.delta).toBe(-20);
		expect(grenade.phase.resetToStart).toBe(true);
	});

	it('ends the game when trap limit is reached and ignores game over when trapLimit is 0', () => {
		const config: RoadRunnerConfig = { ...DEFAULT_ROAD_RUNNER_CONFIG, trapLimit: 4 };
		const state = movingFromStartWithItems(
			[makeItem(2, 'crate', { kind: 'trap', trapKind: 'anvil', penalty: -10 })],
			config,
			{ trapsTriggered: 3 }
		);
		const moved = moveRoadRunnerToNode(state, 2, config, () => 0);
		expect(moved.trapsTriggered).toBe(4);
		if (moved.phase.kind !== 'reveal') throw new Error('expected reveal');
		expect(moved.phase.gameOverByTraps).toBe(true);
		const ended = continueRoadRunnerAfterReveal(moved, config, () => 0);
		expect(ended.phase).toEqual({ kind: 'podium', endedByTraps: true });

		const noLimitConfig: RoadRunnerConfig = { ...DEFAULT_ROAD_RUNNER_CONFIG, trapLimit: 0 };
		const noLimit = moveRoadRunnerToNode(
			movingFromStartWithItems(
				[makeItem(2, 'crate', { kind: 'trap', trapKind: 'anvil', penalty: -10 })],
				noLimitConfig,
				{ trapsTriggered: 99 }
			),
			2,
			noLimitConfig,
			() => 0
		);
		if (noLimit.phase.kind !== 'reveal') throw new Error('expected reveal');
		expect(noLimit.phase.gameOverByTraps).toBe(false);
	});

	it('handles Taco Time option pools, score deltas, and continuation', () => {
		const tacoState = movingFromStartWithItems([makeItem(2, 'taco_bonus', { kind: 'taco_time' })]);
		const tacoPhase = moveRoadRunnerToNode(tacoState, 2, DEFAULT_ROAD_RUNNER_CONFIG, () => 0);
		expect(tacoPhase.phase.kind).toBe('taco_time');
		expect(tacoPhase.roadRunnerNode).toBe(2);
		if (tacoPhase.phase.kind !== 'taco_time') throw new Error('expected taco_time');
		const sortedOptions = [...tacoPhase.phase.options].sort((a, b) => a - b);
		const matchesPool = ROAD_RUNNER_TACO_TIME_OPTION_POOLS.some(
			(pool) => [...pool].sort((a, b) => a - b).join(',') === sortedOptions.join(',')
		);
		expect(matchesPool).toBe(true);
		expect(tacoPhase.items.some((item) => item.nodeId === 2)).toBe(false);
		expect(() => pickRoadRunnerTaco(tacoPhase, 99)).toThrow();

		const positiveIndex = tacoPhase.phase.options.findIndex((value) => value > 0);
		const picked = pickRoadRunnerTaco(tacoPhase, positiveIndex);
		expect(picked.teams[0].score).toBe(tacoPhase.phase.options[positiveIndex]);
		if (picked.phase.kind !== 'reveal') throw new Error('expected reveal');
		expect(picked.phase.outcomeKind).toBe('taco_time_result');
		expect(picked.phase.delta).toBe(tacoPhase.phase.options[positiveIndex]);
		expect(picked.phase.visual).toBe('taco_bonus');
		expect(picked.phase.resetToStart).toBe(false);
		expect(picked.phase.gameOverByTraps).toBe(false);

		const negativeIndex = tacoPhase.phase.options.findIndex((value) => value < 0);
		const clamped = pickRoadRunnerTaco(
			{
				...tacoPhase,
				teams: tacoPhase.teams.map((team, idx) => ({ ...team, score: idx === 0 ? 1 : 0 }))
			},
			negativeIndex
		);
		expect(clamped.teams[0].score).toBe(0);
		if (clamped.phase.kind !== 'reveal') throw new Error('expected reveal');
		expect(clamped.phase.delta).toBe(tacoPhase.phase.options[negativeIndex]);
	});

	it('safely uses the safe points pool values', () => {
		for (const value of ROAD_RUNNER_SAFE_POINTS_POOL) {
			expect([1, 2, 3, 5]).toContain(value);
		}
		expect(ROAD_RUNNER_SAFE_POINTS_POOL).toHaveLength(10);
	});
});

describe('Road Runner deck exhaustion, recycle, undo, and teacher overrides', () => {
	it('reaches podium at deck exhaustion unless recycleQuestions is enabled', () => {
		const oneQuestion: QuestionSnapshot[] = [QUESTIONS[0]];
		const config: RoadRunnerConfig = { ...DEFAULT_ROAD_RUNNER_CONFIG, recycleQuestions: false };
		let state = startRoadRunnerQuestion(
			createRoadRunnerState(oneQuestion, TEAMS, config, () => 0.1),
			config,
			() => 0.1
		);
		const correct = state.questions[0].correctIndices?.[0] ?? 0;
		state = submitRoadRunnerMcAnswer(state, correct);
		expect(state.questionIndex).toBe(1);
		state = rollRoadRunnerDice(state, () => 0);
		state = moveRoadRunnerToNode(state, 2, config, () => 0);
		if (state.phase.kind === 'taco_time') state = pickRoadRunnerTaco(state, 0);
		state = continueRoadRunnerAfterReveal(state, config, () => 0);
		expect(state.phase).toEqual({ kind: 'podium', endedByTraps: false });

		const recycleConfig: RoadRunnerConfig = {
			...DEFAULT_ROAD_RUNNER_CONFIG,
			recycleQuestions: true
		};
		let recycled = startRoadRunnerQuestion(
			createRoadRunnerState(oneQuestion, TEAMS, recycleConfig, () => 0.1),
			recycleConfig,
			() => 0.1
		);
		const recycledCorrect = recycled.questions[0].correctIndices?.[0] ?? 0;
		recycled = submitRoadRunnerMcAnswer(recycled, recycledCorrect);
		recycled = rollRoadRunnerDice(recycled, () => 0);
		recycled = moveRoadRunnerToNode(recycled, 2, recycleConfig, () => 0);
		if (recycled.phase.kind === 'taco_time') recycled = pickRoadRunnerTaco(recycled, 0);
		recycled = continueRoadRunnerAfterReveal(recycled, recycleConfig, () => 0);
		expect(recycled.phase).toEqual({ kind: 'board' });
		expect(recycled.questionIndex).toBe(1);
		expect(recycled.activeTeamIndex).toBe(1);

		const nextRound = startRoadRunnerQuestion(recycled, recycleConfig, () => 0.1);
		expect(nextRound.phase.kind).toBe('question');
		expect(nextRound.questionIndex).toBe(0);
	});

	it('preserves the exact final question when undoing end_turn with recycleQuestions enabled', () => {
		const recycleConfig: RoadRunnerConfig = {
			...DEFAULT_ROAD_RUNNER_CONFIG,
			recycleQuestions: true
		};
		const base = createRoadRunnerState(QUESTIONS, TEAMS, recycleConfig, () => 0.25);
		const onLast = startRoadRunnerQuestion(
			{ ...base, questionIndex: base.questions.length - 1 },
			recycleConfig,
			() => 0.25
		);
		const finalPrompt = onLast.questions[onLast.questionIndex].prompt;

		const ended = resolveRoadRunnerWrongAnswer(
			onLast,
			{ kind: 'end_turn' },
			recycleConfig,
			() => 0.9
		);
		expect(ended.phase).toEqual({ kind: 'board' });
		expect(ended.questionIndex).toBe(onLast.questions.length);

		const undone = applyRoadRunnerTeacherOverride(ended, { kind: 'undo' });
		expect(undone.questionIndex).toBe(onLast.questions.length - 1);
		expect(undone.questions[undone.questionIndex].prompt).toBe(finalPrompt);
	});

	it('returns podium when asking after deck exhaustion without recycling', () => {
		const oneQuestion: QuestionSnapshot[] = [QUESTIONS[0]];
		const state = {
			...makeState({ questions: oneQuestion, questionIndex: 1 }),
			phase: { kind: 'board' as const }
		};
		const result = startRoadRunnerQuestion(state, DEFAULT_ROAD_RUNNER_CONFIG);
		expect(result.phase).toEqual({ kind: 'podium', endedByTraps: false });
	});

	it('restores state on undo and applies teacher overrides', () => {
		const item = makeItem(2, 'taco', { kind: 'points', points: 3 });
		const start = movingFromStartWithItems([item]);
		const moved = moveRoadRunnerToNode(start, 2, DEFAULT_ROAD_RUNNER_CONFIG, () => 0);
		expect(moved.roadRunnerNode).toBe(2);
		const undone = applyRoadRunnerTeacherOverride(moved, { kind: 'undo' });
		expect(undone.phase).toEqual({ kind: 'board' });
		expect(undone.roadRunnerNode).toBe(1);
		expect(undone.teams[0].score).toBe(0);
		expect(undone.items).toHaveLength(1);
		expect(undone.items[0].nodeId).toBe(2);
		expect(undone.undoStack).toHaveLength(0);

		let state = applyRoadRunnerTeacherOverride(moved, {
			kind: 'adjust_score',
			teamIndex: 1,
			delta: 15
		});
		expect(state.teams[1].score).toBe(15);
		state = applyRoadRunnerTeacherOverride(state, {
			kind: 'set_active_team',
			teamIndex: 2
		});
		expect(state.activeTeamIndex).toBe(2);
		state = applyRoadRunnerTeacherOverride(state, {
			kind: 'set_team_member_turn',
			teamIndex: 0,
			memberIndex: 4
		});
		expect(state.teams[0].memberTurnIndex).toBe(4);
		state = applyRoadRunnerTeacherOverride(state, { kind: 'undo' });
		expect(state.activeTeamIndex).toBe(0);
		state = applyRoadRunnerTeacherOverride(state, { kind: 'finish_game' });
		expect(state.phase).toEqual({ kind: 'podium', endedByTraps: false });
	});

	it('dispatches actions through playRoadRunnerAction', () => {
		const base = makeState({
			questions: [QUESTIONS[0]],
			items: [makeItem(2, 'taco', { kind: 'points', points: 2 })]
		});
		let state = playRoadRunnerAction(base, { kind: 'free_roll' }, DEFAULT_ROAD_RUNNER_CONFIG);
		state = playRoadRunnerAction(state, { kind: 'roll_dice' }, DEFAULT_ROAD_RUNNER_CONFIG, () => 0);
		state = playRoadRunnerAction(
			state,
			{ kind: 'move_to_node', targetNodeId: 2 },
			DEFAULT_ROAD_RUNNER_CONFIG,
			() => 0
		);
		state = playRoadRunnerAction(
			state,
			{ kind: 'continue_after_reveal' },
			DEFAULT_ROAD_RUNNER_CONFIG,
			() => 0
		);
		expect(state.phase).toEqual({ kind: 'board' });
		state = playRoadRunnerAction(
			state,
			{ kind: 'ask_question' },
			DEFAULT_ROAD_RUNNER_CONFIG,
			() => 0.1
		);
		expect(state.phase.kind).toBe('question');
	});

	it('undoes question-stage choices (wrong MC, correct MC, open judge, steal pass) and preserves legacy board undo', () => {
		const mcQuestion: QuestionSnapshot = {
			kind: 'multiple_choice',
			prompt: 'Capital of Taiwan?',
			options: ['Taipei', 'Kaohsiung'],
			correctIndices: [0],
			keepOptionOrder: true
		};
		const openQuestion: QuestionSnapshot = {
			kind: 'open_prompt',
			prompt: 'Say hello!',
			modelAnswer: 'Hello!'
		};
		let state = makeState({ questions: [mcQuestion, openQuestion], questionIndex: 0 });
		state = startRoadRunnerQuestion(state, DEFAULT_ROAD_RUNNER_CONFIG, () => 0);

		// Wrong MC -> undo stays on question, re-enables option, clears pendingWrongChoice
		const wrong = submitRoadRunnerMcAnswer(state, 1);
		expect(wrong.phase.kind).toBe('question');
		if (wrong.phase.kind === 'question') {
			expect(wrong.phase.pendingWrongChoice).toBe(true);
			expect(wrong.phase.eliminatedOptionIndices).toEqual([1]);
		}
		const undoneWrong = applyRoadRunnerTeacherOverride(wrong, { kind: 'undo' });
		expect(undoneWrong.phase.kind).toBe('question');
		if (undoneWrong.phase.kind === 'question') {
			expect(undoneWrong.phase.pendingWrongChoice).toBe(false);
			expect(undoneWrong.phase.eliminatedOptionIndices).toEqual([]);
		}

		// Steal pass -> undo restores previous attemptingTeamIndex and pendingWrongChoice
		const stolen = resolveRoadRunnerWrongAnswer(
			wrong,
			{ kind: 'steal', teamIndex: 1 },
			DEFAULT_ROAD_RUNNER_CONFIG
		);
		expect(stolen.phase.kind).toBe('question');
		if (stolen.phase.kind === 'question') {
			expect(stolen.phase.attemptingTeamIndex).toBe(1);
			expect(stolen.phase.isStealAttempt).toBe(true);
		}
		const undoneSteal = applyRoadRunnerTeacherOverride(stolen, { kind: 'undo' });
		expect(undoneSteal.phase.kind).toBe('question');
		if (undoneSteal.phase.kind === 'question') {
			expect(undoneSteal.phase.attemptingTeamIndex).toBe(0);
			expect(undoneSteal.phase.isStealAttempt).toBe(false);
			expect(undoneSteal.phase.pendingWrongChoice).toBe(true);
		}

		// Correct MC -> undo returns from ready_to_roll to question and restores counters
		const correct = submitRoadRunnerMcAnswer(stolen, 0);
		expect(correct.phase).toEqual({ kind: 'ready_to_roll', consumedQuestion: true });
		expect(correct.activeTeamIndex).toBe(1);
		expect(correct.questionIndex).toBe(1);
		expect(correct.questionsAnsweredCount).toBe(1);
		const undoneCorrect = applyRoadRunnerTeacherOverride(correct, { kind: 'undo' });
		expect(undoneCorrect.phase.kind).toBe('question');
		expect(undoneCorrect.activeTeamIndex).toBe(0);
		expect(undoneCorrect.questionIndex).toBe(0);
		expect(undoneCorrect.questionsAnsweredCount).toBe(0);

		// Open prompt judge false & true
		let openState = makeState({ questions: [openQuestion], questionIndex: 0 });
		openState = startRoadRunnerQuestion(openState, DEFAULT_ROAD_RUNNER_CONFIG, () => 0);
		const judgedFalse = judgeRoadRunnerOpenAnswer(openState, false);
		expect(judgedFalse.phase.kind).toBe('question');
		if (judgedFalse.phase.kind === 'question') {
			expect(judgedFalse.phase.pendingWrongChoice).toBe(true);
		}
		const undoneJudgeFalse = applyRoadRunnerTeacherOverride(judgedFalse, { kind: 'undo' });
		expect(undoneJudgeFalse.phase.kind).toBe('question');
		if (undoneJudgeFalse.phase.kind === 'question') {
			expect(undoneJudgeFalse.phase.pendingWrongChoice).toBe(false);
		}
		const judgedTrue = judgeRoadRunnerOpenAnswer(openState, true);
		expect(judgedTrue.phase).toEqual({ kind: 'ready_to_roll', consumedQuestion: true });
		const undoneJudgeTrue = applyRoadRunnerTeacherOverride(judgedTrue, { kind: 'undo' });
		expect(undoneJudgeTrue.phase.kind).toBe('question');
		expect(undoneJudgeTrue.questionIndex).toBe(0);
		expect(undoneJudgeTrue.questionsAnsweredCount).toBe(0);

		// Legacy undo frame without phase returns to board
		const legacyState: RoadRunnerState = {
			...openState,
			undoStack: [
				{
					teams: openState.teams.map((t) => ({ ...t })),
					activeTeamIndex: 0,
					roadRunnerNode: 1,
					trapsTriggered: 0,
					questionIndex: 0,
					questionsAnsweredCount: 0,
					items: [],
					description: 'Legacy frame'
				}
			]
		};
		expect(applyRoadRunnerTeacherOverride(legacyState, { kind: 'undo' }).phase).toEqual({
			kind: 'board'
		});
	});
});
