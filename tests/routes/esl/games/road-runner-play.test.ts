import '$src/app.css';
import { page } from 'vite-plus/test/browser';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { render } from 'vitest-browser-svelte';
import RoadRunnerPlay from '$lib/components/games/road-runner/RoadRunnerPlay.svelte';
import { ROAD_RUNNER_ASSETS } from '$lib/games/road-runner-assets';
import type { BrawlTeamRoster } from '$lib/games/brawl-roster';
import type {
	QuestionSnapshot,
	RoadRunnerBoardItem,
	RoadRunnerConfig,
	RoadRunnerPhase,
	RoadRunnerState,
	TeamState
} from '$convex/shared/games/types';

const audio = vi.hoisted(() => ({
	loadAudioSettings: vi.fn(() => ({ muted: false, volume: 0.7 })),
	saveAudioSettings: vi.fn(),
	playSfx: vi.fn(),
	stopSfx: vi.fn(),
	preloadRoadRunnerSfx: vi.fn(),
	playRoadRunnerSfx: vi.fn(),
	stopRoadRunnerSfx: vi.fn(),
	startBgm: vi.fn(),
	stopBgm: vi.fn()
}));

vi.mock('$lib/games/audio', () => audio);

const CONFIG: RoadRunnerConfig = {
	templateId: 'road_runner',
	trapLimit: 6,
	tacoTimeEnabled: true,
	recycleQuestions: false,
	diceColor: 'green',
	gameClockMin: 0,
	defaultTeamCount: 2
};

const TEAMS: TeamState[] = [
	{ id: 't1', name: 'Red Sharks', mascotId: 'blaze', color: '#ef4444', score: 40 },
	{ id: 't2', name: 'Blue Bolts', mascotId: 'nova', color: '#3b82f6', score: 10 }
];

const QUESTIONS: QuestionSnapshot[] = [
	{
		kind: 'multiple_choice',
		prompt: 'Capital of Taiwan?',
		options: ['Taipei', 'Kaohsiung'],
		correctIndices: [0]
	},
	{
		kind: 'open_prompt',
		prompt: 'Say hello!',
		modelAnswer: 'Hello!'
	}
];

function makeState(overrides: Partial<RoadRunnerState> = {}): RoadRunnerState {
	return {
		templateId: 'road_runner',
		teams: TEAMS,
		activeTeamIndex: 0,
		roadRunnerNode: 1,
		trapsTriggered: 0,
		items: [],
		nextItemSeq: 0,
		questions: QUESTIONS,
		questionIndex: 0,
		questionsAnsweredCount: 0,
		phase: { kind: 'board' },
		undoStack: [],
		...overrides
	};
}

function makeCallbacks() {
	return {
		onAwardWinners: vi.fn(),
		onAction: vi.fn(),
		onSubmitMc: vi.fn(),
		onRevealOpen: vi.fn(),
		onJudgeOpen: vi.fn(),
		onResolveWrong: vi.fn(),
		onOverride: vi.fn(),
		onPlayAgain: vi.fn(),
		onExit: vi.fn()
	};
}

type Callbacks = ReturnType<typeof makeCallbacks>;

function renderPlay(
	state: RoadRunnerState,
	cb: Callbacks,
	extra: {
		config?: Partial<RoadRunnerConfig>;
		teamRosters?: BrawlTeamRoster[];
		canAwardClassroom?: boolean;
		exitLabel?: string;
	} = {}
) {
	return render(RoadRunnerPlay, {
		props: {
			title: 'Desert Dash',
			classLabel: 'G8 Comm-1',
			config: { ...CONFIG, ...extra.config },
			state,
			imageUrls: {},
			teamRosters: extra.teamRosters ?? null,
			canAwardClassroom: extra.canAwardClassroom ?? false,
			exitLabel: extra.exitLabel ?? 'Back to Games',
			...cb
		}
	});
}

describe('Road Runner Play stage', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it('renders trap tracker and question counter on the board, and emits ask_question / free_roll', async () => {
		const cb = makeCallbacks();
		renderPlay(makeState(), cb);

		const tracker = page.getByTestId('road-runner.trap-tracker');
		await expect.element(tracker).toBeInTheDocument();
		await expect.element(tracker).toMatchTextContent(/0\/6/);
		await expect.element(page.getByTestId('road-runner.progress')).toMatchTextContent('Q 1/2');
		await expect.element(page.getByText('Desert Dash')).not.toBeInTheDocument();

		await page.getByTestId('road-runner.ask-question').click();
		expect(cb.onAction).toHaveBeenCalledWith({ kind: 'ask_question' });

		await page.getByTestId('road-runner.free-roll').click();
		expect(cb.onAction).toHaveBeenCalledWith({ kind: 'free_roll' });
	});

	it('handles multiple-choice answers, Pass/Steal, open prompt Reveal/Judge, and Road Runner SFX', async () => {
		const cb = makeCallbacks();

		const mcPhase: RoadRunnerPhase = {
			kind: 'question',
			eliminatedOptionIndices: [],
			answerRevealed: false,
			pendingWrongChoice: false,
			attemptingTeamIndex: 0,
			isStealAttempt: false
		};

		// Correct MC answer plays meepMeep and submits option index.
		const mcView = renderPlay(makeState({ phase: mcPhase }), cb);
		await page.getByTestId('brawl.option-0').click();
		expect(cb.onSubmitMc).toHaveBeenCalledWith(0);
		expect(audio.playRoadRunnerSfx).toHaveBeenCalledWith('meepMeep');
		mcView.unmount();

		// Wrong MC answer plays ohNo and submits option index.
		audio.playRoadRunnerSfx.mockClear();
		cb.onSubmitMc.mockClear();
		const wrongView = renderPlay(makeState({ phase: mcPhase }), cb);
		await page.getByTestId('brawl.option-1').click();
		expect(cb.onSubmitMc).toHaveBeenCalledWith(1);
		expect(audio.playRoadRunnerSfx).toHaveBeenCalledWith('ohNo');
		wrongView.unmount();

		// Pending wrong choice offers End Turn and Pass / Steal.
		const passView = renderPlay(
			makeState({
				phase: {
					...mcPhase,
					eliminatedOptionIndices: [1],
					pendingWrongChoice: true,
					wrongFeedback: '"Kaohsiung" is not correct.'
				}
			}),
			cb
		);
		await expect.element(page.getByText('"Kaohsiung" is not correct.')).toBeInTheDocument();
		await page.getByTestId('brawl.end-turn').click();
		expect(cb.onResolveWrong).toHaveBeenCalledWith({ kind: 'end_turn' });
		await page.getByTestId('brawl.pass-steal').click();
		await page
			.getByTestId('brawl.wrong-actions')
			.getByRole('button', { name: 'Blue Bolts' })
			.click();
		expect(cb.onResolveWrong).toHaveBeenCalledWith({ kind: 'steal', teamIndex: 1 });
		passView.unmount();

		// Open prompt: reveal model answer and judge correct/incorrect.
		const openPhase: RoadRunnerPhase = {
			kind: 'question',
			eliminatedOptionIndices: [],
			answerRevealed: false,
			pendingWrongChoice: false,
			attemptingTeamIndex: 0,
			isStealAttempt: false
		};
		const revealView = renderPlay(makeState({ questionIndex: 1, phase: openPhase }), cb);
		await page.getByTestId('brawl.reveal-answer').click();
		expect(cb.onRevealOpen).toHaveBeenCalledTimes(1);
		revealView.unmount();

		audio.playRoadRunnerSfx.mockClear();
		cb.onJudgeOpen.mockClear();
		const judgeView = renderPlay(
			makeState({ questionIndex: 1, phase: { ...openPhase, answerRevealed: true } }),
			cb
		);
		await expect.element(page.getByTestId('brawl.model-answer')).toMatchTextContent(/Hello!/);
		await page.getByTestId('brawl.judge-correct').click();
		expect(cb.onJudgeOpen).toHaveBeenCalledWith(true);
		expect(audio.playRoadRunnerSfx).toHaveBeenCalledWith('meepMeep');
		await page.getByTestId('brawl.judge-wrong').click();
		expect(cb.onJudgeOpen).toHaveBeenCalledWith(false);
		expect(audio.playRoadRunnerSfx).toHaveBeenCalledWith('ohNo');
		judgeView.unmount();
	});

	it('waits for the dice tumble before rolling and moves to reachable stops or items', async () => {
		const cb = makeCallbacks();
		const readyView = renderPlay(
			makeState({ phase: { kind: 'ready_to_roll', consumedQuestion: true } }),
			cb
		);
		await page.getByTestId('road-runner.roll-dice').click();
		expect(cb.onAction).not.toHaveBeenCalled();
		await vi.waitFor(() => expect(cb.onAction).toHaveBeenCalledWith({ kind: 'roll_dice' }), {
			timeout: 2000
		});
		readyView.unmount();

		cb.onAction.mockClear();
		const item: RoadRunnerBoardItem = {
			id: 'rr-item-1',
			nodeId: 2,
			visual: 'taco',
			payload: { kind: 'points', points: 5 }
		};
		const movingView = renderPlay(
			makeState({
				items: [item],
				roadRunnerNode: 1,
				phase: {
					kind: 'moving',
					diceRoll: 2,
					reachableNodes: [2, 3],
					consumedQuestion: true
				}
			}),
			cb
		);
		await expect
			.element(page.getByTestId('road-runner.move-instruction'))
			.toMatchTextContent(/rolled 2/);
		await page.getByTestId('road-runner.node-3').click();
		expect(cb.onAction).toHaveBeenCalledWith({ kind: 'move_to_node', targetNodeId: 3 });
		await page.getByTestId('road-runner.item-2').click();
		expect(cb.onAction).toHaveBeenCalledWith({ kind: 'move_to_node', targetNodeId: 2 });
		movingView.unmount();
	});

	it('shows three mystery tacos during Taco Time and emits pick_taco', async () => {
		const cb = makeCallbacks();
		const view = renderPlay(
			makeState({
				roadRunnerNode: 2,
				phase: {
					kind: 'taco_time',
					targetNodeId: 2,
					path: [1, 2],
					options: [10, 5, -5],
					consumedQuestion: true
				}
			}),
			cb
		);

		await expect
			.element(page.getByTestId('road-runner.taco-time'), { timeout: 3000 })
			.toBeInTheDocument();
		for (let i = 0; i < 3; i += 1) {
			await expect.element(page.getByTestId(`road-runner.taco-option-${i}`)).toBeInTheDocument();
		}

		audio.playRoadRunnerSfx.mockClear();
		await page.getByTestId('road-runner.taco-option-1').click();
		expect(cb.onAction).toHaveBeenCalledWith({ kind: 'pick_taco', optionIndex: 1 });
		expect(audio.playRoadRunnerSfx).toHaveBeenCalledWith('tacoBell');
		view.unmount();
	});

	it('renders safe points and geyser crate reveal outcomes', async () => {
		const cb = makeCallbacks();
		const pointsPhase: Extract<RoadRunnerPhase, { kind: 'reveal' }> = {
			kind: 'reveal',
			outcomeKind: 'points',
			path: [1, 2],
			targetNodeId: 2,
			visual: 'taco',
			delta: 5,
			label: 'Safe taco pickup',
			resetToStart: false,
			gameOverByTraps: false,
			consumedQuestion: true
		};
		const pointsView = renderPlay(makeState({ roadRunnerNode: 2, phase: pointsPhase }), cb);
		await expect
			.element(page.getByTestId('road-runner.reveal-overlay'), { timeout: 3000 })
			.toBeInTheDocument();
		await expect.element(page.getByText('+5 pts')).toBeInTheDocument();
		await expect.element(page.getByText('Safe taco pickup')).toBeInTheDocument();
		expect(audio.playRoadRunnerSfx).toHaveBeenCalledWith('munch');
		await page.getByTestId('road-runner.continue').click();
		expect(cb.onAction).toHaveBeenCalledWith({ kind: 'continue_after_reveal' });
		pointsView.unmount();

		cb.onAction.mockClear();
		audio.playRoadRunnerSfx.mockClear();
		const geyserPhase: Extract<RoadRunnerPhase, { kind: 'reveal' }> = {
			kind: 'reveal',
			outcomeKind: 'geyser_crate',
			path: [1, 2],
			targetNodeId: 2,
			visual: 'crate',
			delta: 8,
			label: 'Geyser Crate!',
			resetToStart: false,
			gameOverByTraps: false,
			consumedQuestion: true
		};
		const geyserView = renderPlay(makeState({ roadRunnerNode: 2, phase: geyserPhase }), cb);
		await expect
			.element(page.getByTestId('road-runner.reveal-overlay'), { timeout: 3000 })
			.toBeInTheDocument();
		await expect.element(page.getByText('+8 pts')).toBeInTheDocument();
		await expect.element(page.getByText('Geyser Crate!')).toBeInTheDocument();
		expect(audio.playRoadRunnerSfx).toHaveBeenCalledWith('crateBreak');
		expect(audio.playRoadRunnerSfx).toHaveBeenCalledWith('waterSpray');
		await page.getByTestId('road-runner.continue').click();
		expect(cb.onAction).toHaveBeenCalledWith({ kind: 'continue_after_reveal' });
		geyserView.unmount();
	});

	it('renders anvil / grenade traps, final game over, and continue_after_reveal', async () => {
		const cb = makeCallbacks();

		const anvilPhase: Extract<RoadRunnerPhase, { kind: 'reveal' }> = {
			kind: 'reveal',
			outcomeKind: 'anvil_trap',
			path: [1, 2],
			targetNodeId: 2,
			visual: 'crate',
			delta: -10,
			label: 'Anvil Trap!',
			resetToStart: true,
			gameOverByTraps: false,
			consumedQuestion: true
		};
		const anvilView = renderPlay(makeState({ roadRunnerNode: 2, phase: anvilPhase }), cb);
		await expect
			.element(page.getByTestId('road-runner.reveal-overlay'), { timeout: 3000 })
			.toBeInTheDocument();
		await expect.element(page.getByText('-10 pts')).toBeInTheDocument();
		await expect.element(page.getByText('Back to Starting Line!')).toBeInTheDocument();
		await page.getByTestId('road-runner.continue').click();
		expect(cb.onAction).toHaveBeenCalledWith({ kind: 'continue_after_reveal' });
		anvilView.unmount();

		cb.onAction.mockClear();
		audio.playRoadRunnerSfx.mockClear();
		const grenadePhase: Extract<RoadRunnerPhase, { kind: 'reveal' }> = {
			kind: 'reveal',
			outcomeKind: 'grenade_trap',
			path: [1, 2],
			targetNodeId: 2,
			visual: 'can_beans',
			delta: -20,
			label: 'Grenade Trap!',
			resetToStart: true,
			gameOverByTraps: false,
			consumedQuestion: true
		};
		const grenadeView = renderPlay(makeState({ roadRunnerNode: 2, phase: grenadePhase }), cb);
		await expect
			.element(page.getByTestId('road-runner.reveal-overlay'), { timeout: 3000 })
			.toBeInTheDocument();
		await expect.element(page.getByText('-20 pts')).toBeInTheDocument();
		await expect.element(page.getByText('Back to Starting Line!')).toBeInTheDocument();
		expect(audio.playRoadRunnerSfx).toHaveBeenCalledWith('explosion');
		await page.getByTestId('road-runner.continue').click();
		expect(cb.onAction).toHaveBeenCalledWith({ kind: 'continue_after_reveal' });
		grenadeView.unmount();

		cb.onAction.mockClear();
		audio.playRoadRunnerSfx.mockClear();
		const gameOverPhase: Extract<RoadRunnerPhase, { kind: 'reveal' }> = {
			kind: 'reveal',
			outcomeKind: 'anvil_trap',
			path: [1, 2],
			targetNodeId: 2,
			visual: 'crate',
			delta: -10,
			label: 'Anvil Trap!',
			resetToStart: true,
			gameOverByTraps: true,
			consumedQuestion: true
		};
		const gameOverView = renderPlay(makeState({ roadRunnerNode: 2, phase: gameOverPhase }), cb);
		await expect
			.element(page.getByTestId('road-runner.reveal-overlay'), { timeout: 3000 })
			.toBeInTheDocument();
		await expect
			.element(page.getByTestId('road-runner.game-over'))
			.toMatchTextContent(/GAME OVER!/);
		await expect
			.element(page.getByRole('button', { name: 'View Victory Podium' }))
			.toBeInTheDocument();
		expect(audio.playRoadRunnerSfx).toHaveBeenCalledWith('propeller');
		expect(audio.playRoadRunnerSfx).toHaveBeenCalledWith('thatsAllFolks');
		await page.getByRole('button', { name: 'View Victory Podium' }).click();
		expect(cb.onAction).toHaveBeenCalledWith({ kind: 'continue_after_reveal' });
		gameOverView.unmount();
	});

	it('renders the podium with team rosters, classroom award, Play Again, and Exit', async () => {
		const cb = makeCallbacks();
		const teamRosters: BrawlTeamRoster[] = [
			{ teamId: 't1', memberStudentIds: ['s1', 's2'], memberNames: ['Alice', 'Bob'] },
			{ teamId: 't2', memberStudentIds: ['s3'], memberNames: ['Cara'] }
		];
		renderPlay(makeState({ phase: { kind: 'podium', endedByTraps: false } }), cb, {
			teamRosters,
			canAwardClassroom: true
		});

		await expect.element(page.getByTestId('road-runner.podium')).toBeInTheDocument();
		await expect.element(page.getByTestId('brawl.podium-roster-t1')).toMatchTextContent(/Alice/);
		await expect.element(page.getByTestId('brawl.podium-roster-t1')).toMatchTextContent(/Bob/);
		await expect.element(page.getByTestId('brawl.podium-roster-t2')).toMatchTextContent(/Cara/);

		await page.getByTestId('brawl.award-1').click();
		expect(cb.onAwardWinners).toHaveBeenCalledWith(['t1'], 1);
		await page.getByTestId('brawl.award-2').click();
		expect(cb.onAwardWinners).toHaveBeenCalledWith(['t1'], 2);

		await page.getByTestId('brawl.play-again').click();
		expect(cb.onPlayAgain).toHaveBeenCalledTimes(1);

		await page
			.getByTestId('road-runner.podium')
			.getByRole('button', { name: 'Back to Games' })
			.click();
		expect(cb.onExit).toHaveBeenCalledTimes(1);
	});

	it('opens and closes the Rules dialog and toggles BGM', async () => {
		const cb = makeCallbacks();
		const view = renderPlay(makeState(), cb);

		await expect.element(page.getByTestId('road-runner.rules-modal')).not.toBeInTheDocument();
		await page.getByTestId('road-runner.rules-btn').click();
		await expect.element(page.getByTestId('road-runner.rules-modal')).toBeInTheDocument();
		await expect
			.element(page.getByRole('heading', { name: 'How to Play Road Runner' }))
			.toBeInTheDocument();
		await page.getByTestId('road-runner.rules-close').click();
		await expect.element(page.getByTestId('road-runner.rules-modal')).not.toBeInTheDocument();

		const bgmToggle = page.getByTestId('road-runner.bgm-toggle');
		await expect.element(bgmToggle).toHaveAttribute('aria-pressed', 'false');
		await expect.element(bgmToggle).toHaveAttribute('aria-label', 'Turn on background music');
		expect(audio.startBgm).not.toHaveBeenCalled();

		await bgmToggle.click();
		expect(audio.startBgm).toHaveBeenCalledWith(ROAD_RUNNER_ASSETS.sfx.roadRunnerBgm);
		await expect.element(bgmToggle).toHaveAttribute('aria-pressed', 'true');
		await expect.element(bgmToggle).toHaveAttribute('aria-label', 'Turn off background music');

		await bgmToggle.click();
		expect(audio.stopBgm).toHaveBeenCalled();
		await expect.element(bgmToggle).toHaveAttribute('aria-pressed', 'false');
		view.unmount();
	});

	it('renders the game clock only when configured and emits undo / finish overrides', async () => {
		const cb = makeCallbacks();
		const clockView = renderPlay(makeState(), cb, { config: { gameClockMin: 5 } });
		await expect.element(page.getByTestId('road-runner.game-clock')).toBeInTheDocument();
		await expect
			.element(page.getByTestId('road-runner.game-clock-label'))
			.toMatchTextContent('5:00');
		clockView.unmount();

		const undoFrame: RoadRunnerState['undoStack'][number] = {
			teams: TEAMS,
			activeTeamIndex: 0,
			roadRunnerNode: 1,
			trapsTriggered: 0,
			questionIndex: 0,
			questionsAnsweredCount: 0,
			items: [],
			description: 'Score +5'
		};
		const boardView = renderPlay(makeState({ undoStack: [undoFrame] }), cb);
		await expect.element(page.getByTestId('road-runner.game-clock')).not.toBeInTheDocument();
		await page.getByTestId('road-runner.undo').click();
		expect(cb.onOverride).toHaveBeenCalledWith({ kind: 'undo' });
		await page.getByTestId('road-runner.finish').click();
		expect(cb.onOverride).toHaveBeenCalledWith({ kind: 'finish_game' });
		boardView.unmount();
	});

	it('anchors the dice and move instruction dock in the bottom-left corner without covering road stops or items', async () => {
		const defaultViewport = { width: window.innerWidth, height: window.innerHeight };
		await page.viewport(1280, 720);
		try {
			const cb = makeCallbacks();
			const items: RoadRunnerBoardItem[] = [
				{ id: 'item-18', nodeId: 18, visual: 'taco', payload: { kind: 'points', points: 3 } },
				{ id: 'item-25', nodeId: 25, visual: 'crate', payload: { kind: 'points', points: 5 } },
				{ id: 'item-30', nodeId: 30, visual: 'taco', payload: { kind: 'points', points: 2 } },
				{ id: 'item-31', nodeId: 31, visual: 'burrito', payload: { kind: 'points', points: 3 } },
				{ id: 'item-32', nodeId: 32, visual: 'can_beans', payload: { kind: 'points', points: 1 } },
				{ id: 'item-29', nodeId: 29, visual: 'crate', payload: { kind: 'points', points: 5 } }
			];
			const state = makeState({
				roadRunnerNode: 19,
				items,
				phase: {
					kind: 'moving',
					diceRoll: 6,
					reachableNodes: [18, 19, 24, 25, 29, 30, 31, 32],
					consumedQuestion: true
				}
			});
			const view = renderPlay(state, cb);

			await expect.element(page.getByTestId('road-runner.move-instruction')).toBeInTheDocument();
			const barRect = page.getByTestId('road-runner.action-bar').element().getBoundingClientRect();
			const boardRect = page.getByTestId('road-runner.board').element().getBoundingClientRect();

			const overlaps = (a: DOMRect, b: DOMRect) =>
				a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

			expect(barRect.left).toBeGreaterThanOrEqual(boardRect.left);
			expect(barRect.bottom).toBeLessThanOrEqual(boardRect.bottom);
			expect(barRect.right).toBeLessThanOrEqual(boardRect.left + boardRect.width * 0.42);

			for (const testId of [
				'road-runner.node-18',
				'road-runner.node-19',
				'road-runner.node-24',
				'road-runner.node-25',
				'road-runner.node-29',
				'road-runner.node-30',
				'road-runner.node-31',
				'road-runner.node-32',
				'road-runner.item-18',
				'road-runner.item-25',
				'road-runner.item-29',
				'road-runner.item-30',
				'road-runner.item-31',
				'road-runner.item-32'
			]) {
				const rect = page.getByTestId(testId).element().getBoundingClientRect();
				expect(overlaps(barRect, rect), `${testId} should not overlap action bar`).toBe(false);
			}
			view.unmount();
		} finally {
			await page.viewport(defaultViewport.width, defaultViewport.height);
		}
	});

	it('keeps all 4 MC option buttons stationary (<0.5px shift) across timeout, pass/steal picker, and wrong choice, and exposes inline Undo', async () => {
		vi.useFakeTimers();
		const defaultViewport = { width: window.innerWidth, height: window.innerHeight };
		await page.viewport(1280, 720);
		try {
			const cb = makeCallbacks();
			const fourOptionQuestions: QuestionSnapshot[] = [
				{
					kind: 'multiple_choice',
					prompt: 'Choose the right desert animal',
					options: ['Roadrunner', 'Penguin', 'Dolphin', 'Polar Bear'],
					correctIndices: [0]
				}
			];
			const readRects = () =>
				[0, 1, 2, 3].map((idx) => {
					const r = page.getByTestId(`brawl.option-${idx}`).element().getBoundingClientRect();
					return { top: r.top, left: r.left, width: r.width, height: r.height };
				});
			const expectNoShift = (
				base: ReturnType<typeof readRects>,
				next: ReturnType<typeof readRects>,
				label: string
			) => {
				for (let i = 0; i < 4; i += 1) {
					expect(Math.abs(next[i].top - base[i].top), `${label} option-${i} top`).toBeLessThan(0.5);
					expect(Math.abs(next[i].left - base[i].left), `${label} option-${i} left`).toBeLessThan(
						0.5
					);
					expect(
						Math.abs(next[i].width - base[i].width),
						`${label} option-${i} width`
					).toBeLessThan(0.5);
					expect(
						Math.abs(next[i].height - base[i].height),
						`${label} option-${i} height`
					).toBeLessThan(0.5);
				}
			};

			const mcPhase: RoadRunnerPhase = {
				kind: 'question',
				eliminatedOptionIndices: [],
				answerRevealed: false,
				pendingWrongChoice: false,
				attemptingTeamIndex: 0,
				isStealAttempt: false
			};

			const view = renderPlay(makeState({ questions: fourOptionQuestions, phase: mcPhase }), cb, {
				config: { timerSec: 15 }
			});
			await expect.element(page.getByTestId('brawl.stage-footer')).toBeInTheDocument();
			const initialRects = readRects();

			await vi.advanceTimersByTimeAsync(15_000);
			await expect.element(page.getByTestId('brawl.time-up')).toBeInTheDocument();
			await expect.element(page.getByTestId('brawl.wrong-actions')).toBeInTheDocument();
			expectNoShift(initialRects, readRects(), 'after timeout');

			await page.getByTestId('brawl.pass-steal').click();
			await expect.element(page.getByTestId('brawl.steal-picker')).toBeInTheDocument();
			expectNoShift(initialRects, readRects(), 'with steal picker open');
			view.unmount();

			// Pending wrong choice with undoStack shows inline Undo and keeps buttons stationary
			const undoFrame: RoadRunnerState['undoStack'][number] = {
				teams: TEAMS,
				activeTeamIndex: 0,
				roadRunnerNode: 1,
				trapsTriggered: 0,
				questionIndex: 0,
				questionsAnsweredCount: 0,
				items: [],
				phase: mcPhase,
				description: 'Wrong choice "Penguin"'
			};
			const wrongView = renderPlay(
				makeState({
					questions: fourOptionQuestions,
					phase: {
						...mcPhase,
						eliminatedOptionIndices: [1],
						pendingWrongChoice: true,
						wrongFeedback: '"Penguin" is not correct.'
					},
					undoStack: [undoFrame]
				}),
				cb,
				{ config: { timerSec: 15 } }
			);
			await expect.element(page.getByTestId('brawl.wrong-actions')).toBeInTheDocument();
			expectNoShift(initialRects, readRects(), 'on pendingWrongChoice');

			await page.getByTestId('brawl.undo-choice').click();
			expect(cb.onOverride).toHaveBeenCalledWith({ kind: 'undo' });
			wrongView.unmount();
		} finally {
			await page.viewport(defaultViewport.width, defaultViewport.height);
		}
	});
});
