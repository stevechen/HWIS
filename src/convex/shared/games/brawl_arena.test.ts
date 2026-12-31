import { describe, expect, it } from 'vite-plus/test';
import {
	applyTeacherOverride,
	assignMiniGamesToTiles,
	AVAILABLE_BRAWL_MINI_GAMES,
	clampBoardSize,
	computeFairDefaultBoardSize,
	computePodiumStandings,
	createBrawlArenaState,
	createMiniGameState,
	DEFAULT_BRAWL_CONFIG,
	DEFAULT_FAIR_BOARD_TARGET,
	generateTileLabels,
	getDefaultQuestionTimeLimitSec,
	judgeOpenAnswer,
	MAX_TEAMS,
	MAX_UNDO_FRAMES,
	playMiniGameStep,
	resolveQuestionTimerSec,
	resolveWrongAnswer,
	revealOpenAnswer,
	selectTile,
	shuffleQuestionOptions,
	submitMcAnswer,
	validateBrawlConfig
} from './brawl_arena';
import type { BrawlArenaConfig, BrawlArenaState, QuestionSnapshot, TeamSetup } from './types';

function makeRng(sequence: number[]) {
	let idx = 0;
	return () => {
		const val = sequence[idx % sequence.length];
		idx += 1;
		return val;
	};
}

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
		keepOptionOrder: false
	},
	{
		kind: 'multiple_choice',
		prompt: 'All of the above?',
		options: ['Yes', 'No', 'All of the above'],
		correctIndices: [2],
		keepOptionOrder: true
	},
	{
		kind: 'open_prompt',
		prompt: 'Give a synonym for fast.',
		modelAnswer: 'quick'
	},
	{
		kind: 'open_prompt',
		prompt: 'Give an antonym for cold.',
		modelAnswer: 'hot'
	}
];

describe('Brawl Arena core engine', () => {
	it('generates sequential and grid coordinate tile labels', () => {
		expect(generateTileLabels(4, 'numbers')).toEqual(['1', '2', '3', '4']);
		expect(generateTileLabels(6, 'grid')).toEqual(['A1', 'A2', 'A3', 'A4', 'B1', 'B2']);
	});

	it('shuffles MC options while preserving correct answers, and honors keepOptionOrder', () => {
		const shuffled = shuffleQuestionOptions(QUESTIONS[0], makeRng([0.1, 0.2, 0.3]));
		expect(shuffled.options).toHaveLength(4);
		expect(shuffled.correctIndices?.map((i) => shuffled.options?.[i])).toEqual(['went']);

		const locked = shuffleQuestionOptions(QUESTIONS[1], makeRng([0.1, 0.2]));
		expect(locked.options).toEqual(['Yes', 'No', 'All of the above']);
		expect(locked.correctIndices).toEqual([2]);
	});

	it('balances enabled mini-games when board size covers all enabled ids', () => {
		const assigned = assignMiniGamesToTiles(
			6,
			['mystery_boxes', 'spin_wheel'],
			makeRng([0.2, 0.8])
		);
		expect(assigned).toHaveLength(6);
		expect(assigned.filter((id) => id === 'mystery_boxes').length).toBeGreaterThanOrEqual(3);
		expect(assigned.filter((id) => id === 'spin_wheel').length).toBeGreaterThanOrEqual(3);
	});

	it('handles wrong answers with End Turn and Pass/Steal, plus Open Prompt judging', () => {
		const config: BrawlArenaConfig = {
			...DEFAULT_BRAWL_CONFIG,
			boardSize: 2,
			enabledMiniGames: ['mystery_boxes']
		};
		const state = createBrawlArenaState([QUESTIONS[1], QUESTIONS[2]], TEAMS, config, () => 0.99);

		// Open tile 0 (locked MC question with index 2 correct)
		const qIdx = state.tiles.findIndex((t) => t.question.kind === 'multiple_choice');
		let next = selectTile(state, qIdx);
		next = submitMcAnswer(next, 0, config, () => 0.5);
		expect(next.phase.kind).toBe('question');
		if (next.phase.kind !== 'question') return;
		expect(next.phase.pendingWrongChoice).toBe(true);
		expect(next.phase.eliminatedOptionIndices).toEqual([0]);

		// Pass/Steal to Team 2, who answers correctly
		next = resolveWrongAnswer(next, { kind: 'steal', teamIndex: 1 });
		next = submitMcAnswer(next, 2, config, () => 0.5);
		expect(next.phase.kind).toBe('minigame');
		expect(next.activeTeamIndex).toBe(1);

		// Continue after picking a box marks tile used and advances turn to Team 3
		next = playMiniGameStep(next, { kind: 'pick_box', boxIndex: 0 }, () => 0.5);
		expect(next.phase.kind).toBe('minigame');
		next = playMiniGameStep(next, { kind: 'continue' });
		expect(next.phase.kind).toBe('board');
		expect(next.tiles[qIdx].used).toBe(true);
		expect(next.activeTeamIndex).toBe(2);

		// Open prompt reveal -> judge wrong -> End Turn finishes game -> podium
		const openIdx = next.tiles.findIndex((t) => !t.used);
		next = selectTile(next, openIdx);
		next = revealOpenAnswer(next);
		if (next.phase.kind === 'question') expect(next.phase.answerRevealed).toBe(true);
		next = judgeOpenAnswer(next, false, config);
		next = resolveWrongAnswer(next, { kind: 'end_turn' });
		expect(next.phase.kind).toBe('podium');
	});

	it('excludes Switch Points and Lose All when Chaos Events are off, and clamps scores at 0', () => {
		const noChaos: BrawlArenaConfig = {
			...DEFAULT_BRAWL_CONFIG,
			boardSize: 2,
			chaosEnabled: false,
			enabledMiniGames: ['mystery_boxes', 'spin_wheel']
		};

		for (let seed = 0; seed < 10; seed += 1) {
			const r = makeRng([(seed * 0.13) % 1, (seed * 0.29) % 1, (seed * 0.47) % 1]);
			const state = createBrawlArenaState(QUESTIONS, TEAMS, noChaos, r);
			let next = selectTile(state, 0);
			next = judgeOpenAnswer(next, true, noChaos, r);
			if (next.phase.kind === 'minigame' && next.phase.miniGame.kind === 'mystery_boxes') {
				for (const box of next.phase.miniGame.boxes) {
					expect(box.kind).not.toBe('switch_points');
					expect(box.kind).not.toBe('lose_all');
				}
			}
			if (next.phase.kind === 'minigame' && next.phase.miniGame.kind === 'spin_wheel') {
				for (const wedge of next.phase.miniGame.wedges) {
					expect(wedge.kind).not.toBe('switch_points');
					expect(wedge.kind).not.toBe('lose_all');
				}
			}
		}

		const state = createBrawlArenaState(QUESTIONS, TEAMS, noChaos, () => 0.5);
		const clamped = applyTeacherOverride(state, { kind: 'adjust_score', teamIndex: 0, delta: -50 });
		expect(clamped.teams[0].score).toBe(0);
	});

	it('supports Switch Points swap target + Skip Swap, Spin the Wheel, Undo cap of 15, and dense Podium ties', () => {
		const config: BrawlArenaConfig = {
			...DEFAULT_BRAWL_CONFIG,
			boardSize: 4,
			chaosEnabled: true,
			enabledMiniGames: ['spin_wheel']
		};
		let state = createBrawlArenaState(QUESTIONS, TEAMS, config, () => 0.5);
		state = applyTeacherOverride(state, { kind: 'adjust_score', teamIndex: 0, delta: 80 });
		state = applyTeacherOverride(state, { kind: 'adjust_score', teamIndex: 1, delta: 20 });

		// Land on wedge 5 (index 5 = Switch Points when chaosEnabled is true: 5/8 = 0.625)
		state = selectTile(state, 0);
		state =
			state.tiles[0].question.kind === 'open_prompt'
				? judgeOpenAnswer(state, true, config)
				: submitMcAnswer(state, state.tiles[0].question.correctIndices![0], config);

		state = playMiniGameStep(state, { kind: 'spin_wheel' }, () => 0.69);
		expect(state.phase.kind).toBe('minigame');
		if (state.phase.kind === 'minigame') expect(state.phase.awaitingSwap).toBe(true);

		const skipped = playMiniGameStep(state, { kind: 'skip_swap' });
		expect(skipped.teams[0].score).toBe(80);
		expect(skipped.teams[1].score).toBe(20);

		const swapped = playMiniGameStep(state, { kind: 'select_swap_target', targetTeamIndex: 1 });
		expect(swapped.teams[0].score).toBe(20);
		expect(swapped.teams[1].score).toBe(80);

		// Undo cap stays at MAX_UNDO_FRAMES
		let many = createBrawlArenaState(QUESTIONS, TEAMS, config, () => 0.5);
		for (let i = 0; i < 20; i += 1) {
			many = applyTeacherOverride(many, { kind: 'adjust_score', teamIndex: 0, delta: 5 });
		}
		expect(many.undoStack).toHaveLength(MAX_UNDO_FRAMES);
		const undone = applyTeacherOverride(many, { kind: 'undo' });
		expect(undone.teams[0].score).toBe(95);

		// Dense tie ranking: 80, 80, 20 -> ranks 1, 1, 2
		const podium = computePodiumStandings([
			{ ...TEAMS[0], score: 80 },
			{ ...TEAMS[1], score: 20 },
			{ ...TEAMS[2], score: 80 }
		]);
		expect(podium.map((p) => [p.rank, p.team.id, p.team.score])).toEqual([
			[1, 't1', 80],
			[1, 't3', 80],
			[2, 't2', 20]
		]);
	});

	it('enables all 8 mini-games with balanced assignment and accurate rules', () => {
		expect(AVAILABLE_BRAWL_MINI_GAMES).toHaveLength(8);
		const assigned = assignMiniGamesToTiles(8, AVAILABLE_BRAWL_MINI_GAMES, () => 0.4);
		expect(new Set(assigned).size).toBe(8);

		const makeMgState = (
			miniGameId: (typeof AVAILABLE_BRAWL_MINI_GAMES)[number],
			chaos = true
		): BrawlArenaState => {
			const base = createBrawlArenaState(
				QUESTIONS,
				TEAMS,
				{ ...DEFAULT_BRAWL_CONFIG, boardSize: 2, chaosEnabled: chaos },
				() => 0.5
			);
			return {
				...base,
				phase: {
					kind: 'minigame' as const,
					tileIndex: 0,
					miniGame: createMiniGameState(miniGameId, chaos, () => 0.5),
					awaitingSwap: false
				}
			};
		};

		// Minesweeper: 4 picks summed
		let ms = makeMgState('minesweeper');
		let expectedSum = 0;
		if (ms.phase.kind === 'minigame' && ms.phase.miniGame.kind === 'minesweeper') {
			expectedSum = ms.phase.miniGame.cells.slice(0, 4).reduce((s, c) => s + c.value, 0);
		}
		for (let i = 0; i < 4; i += 1) {
			ms = playMiniGameStep(ms, { kind: 'pick_mine_cell', cellIndex: i });
		}
		expect(ms.teams[0].score).toBe(Math.max(0, expectedSum));

		// Soccer Shot: beat goalie vs saved
		let sc = makeMgState('soccer_shot');
		if (sc.phase.kind === 'minigame' && sc.phase.miniGame.kind === 'soccer_shot') {
			const winningDir = (sc.phase.miniGame.goalieDive + 1) % 3;
			sc = playMiniGameStep(sc, { kind: 'kick_soccer', directionIndex: winningDir });
			expect(sc.teams[0].score).toBe(100);
		}

		// Bounty Posters: 3 picks summed
		let bp = makeMgState('bounty_posters');
		let expectedBounty = 0;
		if (bp.phase.kind === 'minigame' && bp.phase.miniGame.kind === 'bounty_posters') {
			expectedBounty =
				bp.phase.miniGame.values[0] + bp.phase.miniGame.values[1] + bp.phase.miniGame.values[2];
		}
		bp = playMiniGameStep(bp, { kind: 'pick_bounty', posterIndex: 0 });
		bp = playMiniGameStep(bp, { kind: 'pick_bounty', posterIndex: 1 });
		bp = playMiniGameStep(bp, { kind: 'pick_bounty', posterIndex: 2 });
		expect(bp.teams[0].score).toBe(expectedBounty);

		// Fishing: Chaos OFF replaces Switch Points with Golden Fish +75
		const fishNoChaos = makeMgState('fishing', false);
		if (fishNoChaos.phase.kind === 'minigame' && fishNoChaos.phase.miniGame.kind === 'fishing') {
			expect(fishNoChaos.phase.miniGame.spots.some((s) => s.kind === 'switch_points')).toBe(false);
			expect(
				fishNoChaos.phase.miniGame.spots.some((s) => s.kind === 'points' && s.delta === 75)
			).toBe(true);
		}

		// Basketball: 2 of 3 shots make +100
		const bb = makeMgState('basketball_shot');
		if (bb.phase.kind === 'minigame' && bb.phase.miniGame.kind === 'basketball_shot') {
			expect(bb.phase.miniGame.shots.filter((s) => s.made)).toHaveLength(2);
			const makeIdx = bb.phase.miniGame.shots.findIndex((s) => s.made);
			const afterShot = playMiniGameStep(bb, { kind: 'shoot_basketball', shotIndex: makeIdx });
			expect(afterShot.teams[0].score).toBe(100);
		}

		// Stepping Stones: 3 safe = +100, trap = Wipeout (0)
		let stones = makeMgState('stepping_stones');
		if (stones.phase.kind === 'minigame' && stones.phase.miniGame.kind === 'stepping_stones') {
			const traps = new Set(stones.phase.miniGame.trapIndices);
			const safe = [0, 1, 2, 3, 4, 5, 6].filter((i) => !traps.has(i));
			stones = playMiniGameStep(stones, { kind: 'step_stone', stoneIndex: safe[0] });
			stones = playMiniGameStep(stones, { kind: 'step_stone', stoneIndex: safe[1] });
			stones = playMiniGameStep(stones, { kind: 'step_stone', stoneIndex: safe[2] });
			expect(stones.teams[0].score).toBe(100);

			const failBase = makeMgState('stepping_stones');
			if (
				failBase.phase.kind === 'minigame' &&
				failBase.phase.miniGame.kind === 'stepping_stones'
			) {
				const trapIdx = failBase.phase.miniGame.trapIndices[0];
				const wiped = playMiniGameStep(failBase, { kind: 'step_stone', stoneIndex: trapIdx });
				expect(wiped.teams[0].score).toBe(0);
				if (wiped.phase.kind === 'minigame' && wiped.phase.miniGame.kind === 'stepping_stones') {
					expect(wiped.phase.miniGame.status).toBe('failed');
				}
			}
		}
	});

	it('supports up to 16 teams (MAX_TEAMS) and rejects 1 or 17 teams', () => {
		const makeTeamSet = (count: number): TeamSetup[] =>
			Array.from({ length: count }, (_, idx) => ({
				id: `t${idx + 1}`,
				name: `Team ${idx + 1}`,
				mascotId: 'blaze',
				color: '#ef4444'
			}));
		const questions: QuestionSnapshot[] = [
			{
				kind: 'multiple_choice',
				prompt: '1+1?',
				options: ['2', '3'],
				correctIndices: [0]
			}
		];

		expect(MAX_TEAMS).toBe(16);
		expect(validateBrawlConfig({ ...DEFAULT_BRAWL_CONFIG, defaultTeamCount: 12 })).toBeNull();
		expect(validateBrawlConfig({ ...DEFAULT_BRAWL_CONFIG, defaultTeamCount: 16 })).toBeNull();
		expect(validateBrawlConfig({ ...DEFAULT_BRAWL_CONFIG, defaultTeamCount: 1 })).not.toBeNull();
		expect(validateBrawlConfig({ ...DEFAULT_BRAWL_CONFIG, defaultTeamCount: 17 })).not.toBeNull();

		const state12 = createBrawlArenaState(questions, makeTeamSet(12), {
			...DEFAULT_BRAWL_CONFIG,
			boardSize: 1,
			defaultTeamCount: 12
		});
		expect(state12.teams).toHaveLength(12);

		const state16 = createBrawlArenaState(questions, makeTeamSet(16), {
			...DEFAULT_BRAWL_CONFIG,
			boardSize: 1,
			defaultTeamCount: 16
		});
		expect(state16.teams).toHaveLength(16);

		expect(() =>
			createBrawlArenaState(questions, makeTeamSet(1), {
				...DEFAULT_BRAWL_CONFIG,
				boardSize: 1,
				defaultTeamCount: 2
			})
		).toThrow();
		expect(() =>
			createBrawlArenaState(questions, makeTeamSet(17), {
				...DEFAULT_BRAWL_CONFIG,
				boardSize: 1,
				defaultTeamCount: 16
			})
		).toThrow();
	});

	it('rotates memberTurnIndex per team on end_turn and continue, supports manual override, and rewinds on undo', () => {
		const questions: QuestionSnapshot[] = [
			{
				kind: 'multiple_choice',
				prompt: 'Q1',
				options: ['Yes', 'No'],
				correctIndices: [0],
				keepOptionOrder: true
			},
			{
				kind: 'multiple_choice',
				prompt: 'Q2',
				options: ['Yes', 'No'],
				correctIndices: [0],
				keepOptionOrder: true
			}
		];
		const config: BrawlArenaConfig = {
			...DEFAULT_BRAWL_CONFIG,
			boardSize: 2,
			enabledMiniGames: ['mystery_boxes'],
			chaosEnabled: false,
			defaultTeamCount: 2
		};
		let state = createBrawlArenaState(questions, TEAMS.slice(0, 2), config, () => 0);
		expect(state.teams[0].memberTurnIndex).toBe(0);
		expect(state.teams[1].memberTurnIndex).toBe(0);

		// Wrong answer -> End Turn advances Team 0's speaker and moves to Team 1
		state = selectTile(state, 0);
		state = submitMcAnswer(state, 1, config, () => 0);
		state = resolveWrongAnswer(state, { kind: 'end_turn' });
		expect(state.teams[0].memberTurnIndex).toBe(1);
		expect(state.teams[1].memberTurnIndex).toBe(0);
		expect(state.activeTeamIndex).toBe(1);

		// Undo rewinds Team 0's speaker back to 0
		state = applyTeacherOverride(state, { kind: 'undo' });
		expect(state.teams[0].memberTurnIndex).toBe(0);
		expect(state.activeTeamIndex).toBe(0);

		// Correct answer -> mini-game -> continue advances Team 0's speaker to 1
		state = selectTile(state, 0);
		state = submitMcAnswer(state, 0, config, () => 0);
		state = playMiniGameStep(state, { kind: 'pick_box', boxIndex: 0 }, () => 0);
		state = playMiniGameStep(state, { kind: 'continue' }, () => 0);
		expect(state.teams[0].memberTurnIndex).toBe(1);
		expect(state.activeTeamIndex).toBe(1);

		// Manual override sets Team 1's speaker index without changing phase
		state = applyTeacherOverride(state, {
			kind: 'set_team_member_turn',
			teamIndex: 1,
			memberIndex: 2
		});
		expect(state.teams[1].memberTurnIndex).toBe(2);
		expect(state.phase.kind).toBe('board');
	});

	it('resolves default and overridden question countdowns and preserves timeLimitSec on shuffle', () => {
		expect(getDefaultQuestionTimeLimitSec('multiple_choice')).toBe(20);
		expect(getDefaultQuestionTimeLimitSec('open_prompt')).toBe(30);

		const defaultMc: QuestionSnapshot = {
			kind: 'multiple_choice',
			prompt: 'Default MC',
			options: ['A', 'B'],
			correctIndices: [0]
		};
		const defaultOpen: QuestionSnapshot = {
			kind: 'open_prompt',
			prompt: 'Default Open',
			modelAnswer: 'Ans'
		};
		const customMc: QuestionSnapshot = {
			...defaultMc,
			timeLimitSec: 15
		};
		const disabledOpen: QuestionSnapshot = {
			...defaultOpen,
			timeLimitSec: 0
		};

		expect(resolveQuestionTimerSec(defaultMc, undefined)).toBe(20);
		expect(resolveQuestionTimerSec(defaultOpen, undefined)).toBe(30);
		expect(resolveQuestionTimerSec(customMc, undefined)).toBe(15);
		expect(resolveQuestionTimerSec(disabledOpen, undefined)).toBe(0);
		expect(resolveQuestionTimerSec(customMc, 0)).toBe(0);
		expect(resolveQuestionTimerSec(defaultOpen, 0)).toBe(0);
		expect(resolveQuestionTimerSec(customMc, 30)).toBe(30);
		expect(resolveQuestionTimerSec(disabledOpen, 30)).toBe(30);

		expect(validateBrawlConfig({ ...DEFAULT_BRAWL_CONFIG, timerSec: undefined })).toBeNull();
		expect(validateBrawlConfig({ ...DEFAULT_BRAWL_CONFIG, timerSec: 0 })).toBeNull();
		expect(validateBrawlConfig({ ...DEFAULT_BRAWL_CONFIG, timerSec: 15 })).toBeNull();
		expect(validateBrawlConfig({ ...DEFAULT_BRAWL_CONFIG, timerSec: 30 })).toBeNull();
		expect(validateBrawlConfig({ ...DEFAULT_BRAWL_CONFIG, timerSec: 60 })).toBeNull();
		const invalidTimerConfig: BrawlArenaConfig = JSON.parse(
			JSON.stringify({ ...DEFAULT_BRAWL_CONFIG, timerSec: 25 })
		);
		expect(validateBrawlConfig(invalidTimerConfig)).not.toBeNull();

		const shuffled = shuffleQuestionOptions(customMc, makeRng([0.1, 0.9]));
		expect(shuffled.timeLimitSec).toBe(15);
	});

	it('undoes question-stage choices (wrong MC, correct MC, open judge, steal pass) and keeps legacy frames returning to board', () => {
		const questions: QuestionSnapshot[] = [
			{
				kind: 'multiple_choice',
				prompt: 'Q1',
				options: ['Right', 'Wrong'],
				correctIndices: [0],
				keepOptionOrder: true
			},
			{
				kind: 'open_prompt',
				prompt: 'Q2',
				modelAnswer: 'Answer'
			}
		];
		const config: BrawlArenaConfig = {
			...DEFAULT_BRAWL_CONFIG,
			boardSize: 2,
			enabledMiniGames: ['mystery_boxes'],
			chaosEnabled: false,
			defaultTeamCount: 2
		};

		// Wrong MC -> undo stays on question, clears pendingWrongChoice, re-enables option
		let state = createBrawlArenaState(questions, TEAMS.slice(0, 2), config, () => 0);
		const mcTileIdx = state.tiles.findIndex((t) => t.question.kind === 'multiple_choice');
		state = selectTile(state, mcTileIdx);
		state = submitMcAnswer(state, 1, config, () => 0);
		expect(state.phase.kind).toBe('question');
		if (state.phase.kind === 'question') {
			expect(state.phase.pendingWrongChoice).toBe(true);
			expect(state.phase.eliminatedOptionIndices).toEqual([1]);
		}
		const afterUndoWrong = applyTeacherOverride(state, { kind: 'undo' });
		expect(afterUndoWrong.phase.kind).toBe('question');
		if (afterUndoWrong.phase.kind === 'question') {
			expect(afterUndoWrong.phase.pendingWrongChoice).toBe(false);
			expect(afterUndoWrong.phase.eliminatedOptionIndices).toEqual([]);
		}

		// Steal pass -> undo returns to previous team's pendingWrongChoice
		const stolen = resolveWrongAnswer(state, { kind: 'steal', teamIndex: 1 });
		expect(stolen.phase.kind).toBe('question');
		if (stolen.phase.kind === 'question') {
			expect(stolen.phase.attemptingTeamIndex).toBe(1);
			expect(stolen.phase.isStealAttempt).toBe(true);
		}
		const undoneSteal = applyTeacherOverride(stolen, { kind: 'undo' });
		expect(undoneSteal.phase.kind).toBe('question');
		if (undoneSteal.phase.kind === 'question') {
			expect(undoneSteal.phase.attemptingTeamIndex).toBe(0);
			expect(undoneSteal.phase.isStealAttempt).toBe(false);
			expect(undoneSteal.phase.pendingWrongChoice).toBe(true);
		}

		// Correct MC -> undo returns from minigame to question phase
		const answeredCorrect = submitMcAnswer(afterUndoWrong, 0, config, () => 0);
		expect(answeredCorrect.phase.kind).toBe('minigame');
		const undoneCorrect = applyTeacherOverride(answeredCorrect, { kind: 'undo' });
		expect(undoneCorrect.phase.kind).toBe('question');

		// Open prompt judge false & true -> undo restores question phase
		let openState = createBrawlArenaState(questions, TEAMS.slice(0, 2), config, () => 0);
		const openTileIdx = openState.tiles.findIndex((t) => t.question.kind === 'open_prompt');
		openState = selectTile(openState, openTileIdx);
		const judgedFalse = judgeOpenAnswer(openState, false, config, () => 0);
		expect(judgedFalse.phase.kind).toBe('question');
		if (judgedFalse.phase.kind === 'question')
			expect(judgedFalse.phase.pendingWrongChoice).toBe(true);
		const undoneJudgeFalse = applyTeacherOverride(judgedFalse, { kind: 'undo' });
		expect(undoneJudgeFalse.phase.kind).toBe('question');
		if (undoneJudgeFalse.phase.kind === 'question') {
			expect(undoneJudgeFalse.phase.pendingWrongChoice).toBe(false);
		}
		const judgedTrue = judgeOpenAnswer(openState, true, config, () => 0);
		expect(judgedTrue.phase.kind).toBe('minigame');
		expect(applyTeacherOverride(judgedTrue, { kind: 'undo' }).phase.kind).toBe('question');

		// Legacy undo frame without phase still returns to board
		const legacyState: BrawlArenaState = {
			...openState,
			undoStack: [
				{
					teams: openState.teams.map((t) => ({ ...t })),
					activeTeamIndex: 0,
					usedTileIndices: [],
					description: 'Legacy frame'
				}
			]
		};
		expect(applyTeacherOverride(legacyState, { kind: 'undo' }).phase).toEqual({ kind: 'board' });
	});

	it('computes fair default board sizes as multiples of teamCount up to min(availableQuestions, target)', () => {
		expect(DEFAULT_FAIR_BOARD_TARGET).toBe(20);
		expect(DEFAULT_BRAWL_CONFIG.boardSize).toBe(20);

		// Omitted or 0 availableQuestions uses target (20)
		expect(computeFairDefaultBoardSize(2)).toBe(20);
		expect(computeFairDefaultBoardSize(3)).toBe(18);
		expect(computeFairDefaultBoardSize(4)).toBe(20);
		expect(computeFairDefaultBoardSize(5)).toBe(20);
		expect(computeFairDefaultBoardSize(6)).toBe(18);
		expect(computeFairDefaultBoardSize(7)).toBe(14);
		expect(computeFairDefaultBoardSize(8)).toBe(16);
		expect(computeFairDefaultBoardSize(9)).toBe(18);
		expect(computeFairDefaultBoardSize(10)).toBe(20);
		expect(computeFairDefaultBoardSize(11)).toBe(11);
		expect(computeFairDefaultBoardSize(16)).toBe(16);
		expect(computeFairDefaultBoardSize(5, 0)).toBe(20);

		// Positive availableQuestions caps at min(availableQuestions, target)
		expect(computeFairDefaultBoardSize(3, 20)).toBe(18);
		expect(computeFairDefaultBoardSize(4, 20)).toBe(20);
		expect(computeFairDefaultBoardSize(5, 20)).toBe(20);
		expect(computeFairDefaultBoardSize(6, 20)).toBe(18);
		expect(computeFairDefaultBoardSize(7, 20)).toBe(14);
		expect(computeFairDefaultBoardSize(8, 20)).toBe(16);
		expect(computeFairDefaultBoardSize(5, 25)).toBe(20);
		expect(computeFairDefaultBoardSize(6, 25)).toBe(18);
		expect(computeFairDefaultBoardSize(4, 5)).toBe(4);
		expect(computeFairDefaultBoardSize(5, 16)).toBe(15);

		// Fewer questions than teams falls back to availableQuestions
		expect(computeFairDefaultBoardSize(4, 3)).toBe(3);
		expect(computeFairDefaultBoardSize(6, 2)).toBe(2);
		expect(computeFairDefaultBoardSize(4, 1)).toBe(1);

		// Out-of-range teamCount clamps to [MIN_TEAMS, MAX_TEAMS]
		expect(computeFairDefaultBoardSize(1)).toBe(20);
		expect(computeFairDefaultBoardSize(99)).toBe(16);
	});

	it('clamps board size into [MIN_BOARD_SIZE, min(MAX_BOARD_SIZE, availableQuestions)]', () => {
		// Within bounds
		expect(clampBoardSize(10, 20)).toBe(10);
		expect(clampBoardSize(20, 20)).toBe(20);

		// Below MIN_BOARD_SIZE
		expect(clampBoardSize(0, 20)).toBe(1);
		expect(clampBoardSize(-5, 20)).toBe(1);

		// Above availableQuestions
		expect(clampBoardSize(11, 5)).toBe(5);

		// Above MAX_BOARD_SIZE
		expect(clampBoardSize(40, 100)).toBe(36);
		expect(clampBoardSize(40, 36)).toBe(36);

		// Fractional rounding
		expect(clampBoardSize(10.4, 20)).toBe(10);
		expect(clampBoardSize(10.6, 20)).toBe(11);

		// Non-positive / invalid availableQuestions fall back to MIN_BOARD_SIZE
		expect(clampBoardSize(10, 0)).toBe(1);
		expect(clampBoardSize(10, -3)).toBe(1);
		expect(clampBoardSize(10, Number.NaN)).toBe(1);
	});
});
