import { page } from 'vite-plus/test/browser';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vite-plus/test';
import { render } from 'vitest-browser-svelte';
import BrawlArenaPlay from '$lib/components/games/brawl/BrawlArenaPlay.svelte';
import { BRAWL_ASSETS } from '$lib/games/brawl-assets';
import type { BrawlArenaConfig, BrawlArenaState } from '$convex/shared/games/types';

const CONFIG: BrawlArenaConfig = {
	templateId: 'brawl_arena',
	boardSize: 2,
	tileLabelMode: 'numbers',
	enabledMiniGames: ['mystery_boxes', 'spin_wheel'],
	chaosEnabled: true,
	timerSec: 30,
	defaultTeamCount: 2
};

const BASE_TEAMS = [
	{ id: 't1', name: 'Red Sharks', mascotId: 'blaze', color: '#ef4444', score: 40 },
	{ id: 't2', name: 'Blue Bolts', mascotId: 'nova', color: '#3b82f6', score: 10 }
];

const TILES = [
	{
		label: '1',
		used: false,
		miniGameId: 'mystery_boxes' as const,
		question: {
			kind: 'multiple_choice' as const,
			prompt: 'Capital of Taiwan?',
			options: ['Taipei', 'Kaohsiung'],
			correctIndices: [0]
		}
	},
	{
		label: '2',
		used: false,
		miniGameId: 'spin_wheel' as const,
		question: {
			kind: 'open_prompt' as const,
			prompt: 'Say hello!',
			modelAnswer: 'Hello!'
		}
	}
];

function makeCallbacks() {
	return {
		onSelectTile: vi.fn(),
		onSubmitMc: vi.fn(),
		onRevealOpen: vi.fn(),
		onJudgeOpen: vi.fn(),
		onResolveWrong: vi.fn(),
		onMiniGameStep: vi.fn(),
		onOverride: vi.fn(),
		onPlayAgain: vi.fn(),
		onExit: vi.fn()
	};
}

describe('Brawl Arena Play stage', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it('renders board tiles, scoreboard overrides, and Undo/Finish controls', async () => {
		const cb = makeCallbacks();
		const state: BrawlArenaState = {
			teams: BASE_TEAMS,
			activeTeamIndex: 0,
			phase: { kind: 'board' },
			tiles: TILES,
			undoStack: [
				{ teams: BASE_TEAMS, activeTeamIndex: 0, usedTileIndices: [], description: 'Score +10' }
			]
		};

		render(BrawlArenaPlay, {
			props: {
				title: 'G8 Review',
				classLabel: 'G8 Comm-1',
				config: CONFIG,
				state,
				imageUrls: {},
				...cb
			}
		});

		await expect
			.element(page.getByTestId('brawl.stage-bg'))
			.toHaveAttribute('src', BRAWL_ASSETS.backgrounds.board);

		const teamAvatarImg = page.getByTestId('brawl.team-0').element().querySelector('img');
		expect(teamAvatarImg).not.toBeNull();
		expect(teamAvatarImg?.getAttribute('src')).toBe(BRAWL_ASSETS.mascots.blaze);

		await page.getByTestId('brawl.tile-1').click();
		expect(cb.onSelectTile).toHaveBeenCalledWith(0);

		await page.getByRole('button', { name: 'Add 10 points to Red Sharks' }).click();
		expect(cb.onOverride).toHaveBeenCalledWith({ kind: 'adjust_score', teamIndex: 0, delta: 10 });

		await page.getByRole('button', { name: 'Set Blue Bolts as active team' }).click();
		expect(cb.onOverride).toHaveBeenCalledWith({ kind: 'set_active_team', teamIndex: 1 });

		await page.getByTestId('brawl.undo').click();
		expect(cb.onOverride).toHaveBeenCalledWith({ kind: 'undo' });

		await page.getByTestId('brawl.finish-game').click();
		expect(cb.onOverride).toHaveBeenCalledWith({ kind: 'finish_game' });
	});

	it('supports Pass/Steal after a wrong MC answer', async () => {
		const cb = makeCallbacks();
		const state: BrawlArenaState = {
			teams: BASE_TEAMS,
			activeTeamIndex: 0,
			phase: {
				kind: 'question',
				tileIndex: 0,
				eliminatedOptionIndices: [1],
				answerRevealed: false,
				pendingWrongChoice: true,
				attemptingTeamIndex: 0,
				isStealAttempt: false,
				wrongFeedback: '"Kaohsiung" is not correct.'
			},
			tiles: TILES,
			undoStack: []
		};

		render(BrawlArenaPlay, {
			props: { title: 'G8 Review', config: CONFIG, state, imageUrls: {}, ...cb }
		});

		await page.getByTestId('brawl.pass-steal').click();
		await page
			.getByTestId('brawl.wrong-actions')
			.getByRole('button', { name: 'Blue Bolts' })
			.click();
		expect(cb.onResolveWrong).toHaveBeenCalledWith({ kind: 'steal', teamIndex: 1 });
	});

	it('handles Mystery Boxes, Switch Points + Skip Swap, and Victory Podium Play Again', async () => {
		const cb = makeCallbacks();
		const mgState: BrawlArenaState = {
			teams: BASE_TEAMS,
			activeTeamIndex: 0,
			phase: {
				kind: 'minigame',
				tileIndex: 0,
				miniGame: {
					kind: 'mystery_boxes',
					boxes: [
						{ kind: 'switch_points', label: 'Switch Points!' },
						{ kind: 'points', delta: 25, label: '+25 pts' },
						{ kind: 'all_teams', delta: 10, label: 'All Teams +10!' }
					],
					pickedIndex: 0
				},
				awaitingSwap: true,
				outcomeLabel: 'Switch Points!'
			},
			tiles: TILES,
			undoStack: []
		};

		const view = render(BrawlArenaPlay, {
			props: { title: 'G8 Review', config: CONFIG, state: mgState, imageUrls: {}, ...cb }
		});

		await expect.element(page.getByTestId('brawl.switch-overlay')).toBeInTheDocument();
		await page.getByTestId('brawl.skip-swap').click();
		expect(cb.onMiniGameStep).toHaveBeenCalledWith({ kind: 'skip_swap' });

		await page.getByTestId('brawl.swap-target-1').click();
		expect(cb.onMiniGameStep).toHaveBeenCalledWith({
			kind: 'select_swap_target',
			targetTeamIndex: 1
		});

		view.unmount();

		render(BrawlArenaPlay, {
			props: {
				title: 'G8 Review',
				config: CONFIG,
				state: { ...mgState, phase: { kind: 'podium' } },
				imageUrls: {},
				...cb
			}
		});

		await expect.element(page.getByTestId('brawl.podium')).toBeInTheDocument();
		await expect
			.element(page.getByTestId('brawl.stage-bg'))
			.toHaveAttribute('src', BRAWL_ASSETS.backgrounds.podium);
		await page.getByTestId('brawl.play-again').click();
		expect(cb.onPlayAgain).toHaveBeenCalledTimes(1);
	});

	it('renders 12 teams cleanly across the 2-row scoreboard dock and Victory Podium', async () => {
		const cb = makeCallbacks();
		const twelveTeams = Array.from({ length: 12 }, (_, idx) => ({
			id: `t${idx + 1}`,
			name: `Team ${idx + 1}`,
			mascotId: 'blaze',
			color: '#ef4444',
			score: (12 - idx) * 10
		}));
		const boardState: BrawlArenaState = {
			teams: twelveTeams,
			activeTeamIndex: 0,
			phase: { kind: 'board' },
			tiles: TILES,
			undoStack: []
		};
		const view = render(BrawlArenaPlay, {
			props: {
				title: 'G8 12-Team Review',
				config: { ...CONFIG, defaultTeamCount: 12 },
				state: boardState,
				imageUrls: {},
				...cb
			}
		});

		for (let i = 0; i < 12; i += 1) {
			await expect.element(page.getByTestId(`brawl.team-${i}`)).toBeInTheDocument();
		}
		view.unmount();

		render(BrawlArenaPlay, {
			props: {
				title: 'G8 12-Team Review',
				config: { ...CONFIG, defaultTeamCount: 12 },
				state: { ...boardState, phase: { kind: 'podium' } },
				imageUrls: {},
				...cb
			}
		});

		await expect.element(page.getByTestId('brawl.podium')).toBeInTheDocument();
		await expect
			.poll(() => page.getByTestId('brawl.podium').element().textContent ?? '')
			.toContain('Team 12');
		await expect.element(page.getByTestId('brawl.play-again')).toBeInTheDocument();
	});

	it('lists all group members as pills, shows rotating active speaker on HUD & QuestionStage, and supports manual speaker override', async () => {
		const cb = makeCallbacks();
		const rosters = [
			{ teamId: 't1', memberStudentIds: ['s1', 's2', 's3'], memberNames: ['Alice', 'Bob', 'Cara'] },
			{ teamId: 't2', memberStudentIds: ['s4', 's5'], memberNames: ['Dan', 'Eve'] }
		];
		const state: BrawlArenaState = {
			teams: [
				{ ...BASE_TEAMS[0], memberTurnIndex: 0 },
				{ ...BASE_TEAMS[1], memberTurnIndex: 1 }
			],
			activeTeamIndex: 0,
			phase: { kind: 'board' },
			tiles: TILES,
			undoStack: []
		};
		const view = render(BrawlArenaPlay, {
			props: {
				title: 'G8 Rotation',
				config: CONFIG,
				state,
				teamRosters: rosters,
				imageUrls: {},
				...cb
			}
		});

		await expect.element(page.getByTestId('brawl.turn-indicator')).not.toBeInTheDocument();
		await expect
			.poll(() => page.getByTestId('brawl.team-roster-0').element().textContent ?? '')
			.toContain('Alice');
		await expect
			.poll(() => page.getByTestId('brawl.team-roster-0').element().textContent ?? '')
			.toContain('Cara');
		await page.getByRole('button', { name: 'Set Bob as next speaker for Red Sharks' }).click();
		expect(cb.onOverride).toHaveBeenCalledWith({
			kind: 'set_team_member_turn',
			teamIndex: 0,
			memberIndex: 1
		});
		view.unmount();

		render(BrawlArenaPlay, {
			props: {
				title: 'G8 Rotation',
				config: CONFIG,
				state: {
					...state,
					teams: [
						{ ...BASE_TEAMS[0], memberTurnIndex: 2 },
						{ ...BASE_TEAMS[1], memberTurnIndex: 1 }
					],
					phase: {
						kind: 'question',
						tileIndex: 0,
						eliminatedOptionIndices: [],
						answerRevealed: false,
						pendingWrongChoice: false,
						attemptingTeamIndex: 0,
						isStealAttempt: false
					}
				},
				teamRosters: rosters,
				imageUrls: {},
				...cb
			}
		});
		await expect
			.poll(() => page.getByTestId('brawl.active-speaker').element().textContent ?? '')
			.toContain('Cara');
		expect(page.getByTestId('brawl.active-speaker').element().textContent ?? '').not.toContain(
			'Answering'
		);
		await expect.element(page.getByTestId('brawl.challenger-stage')).toBeInTheDocument();
	});

	it('displays live student avatars across HUD, scoreboard speaker chip only, steal picker, 3D challenger spotlight, celebration beat, and podium', async () => {
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
		const cb = makeCallbacks();
		const rosters = [
			{ teamId: 't1', memberStudentIds: ['s1', 's2', 's3'], memberNames: ['Alice', 'Bob', 'Cara'] },
			{ teamId: 't2', memberStudentIds: ['s4', 's5'], memberNames: ['Dan', 'Eve'] }
		];
		const studentCharacters = {
			s1: 'fox',
			s2: 'panda',
			s3: 'cat',
			s4: 'frog',
			s5: 'owl'
		};
		const state: BrawlArenaState = {
			teams: [
				{ ...BASE_TEAMS[0], memberTurnIndex: 0 },
				{ ...BASE_TEAMS[1], memberTurnIndex: 1 }
			],
			activeTeamIndex: 0,
			phase: { kind: 'board' },
			tiles: TILES,
			undoStack: []
		};

		// Board: top turn pill removed; scoreboard keeps Brawl Stars mascot + speaker-only mini avatar
		const view = render(BrawlArenaPlay, {
			props: {
				title: 'Avatar Review',
				config: CONFIG,
				state,
				teamRosters: rosters,
				studentCharacters,
				imageUrls: {},
				...cb
			}
		});
		await expect.element(page.getByTestId('brawl.turn-indicator')).not.toBeInTheDocument();

		const team0El = page.getByTestId('brawl.team-0').element();
		expect(team0El.querySelector('[data-mascot="blaze"]')).not.toBeNull();
		const roster0 = page.getByTestId('brawl.team-roster-0').element();
		const aliceBtn = roster0.querySelector('button[data-current-speaker="true"]');
		expect(aliceBtn?.querySelector('[data-character-id="fox"]')).not.toBeNull();
		expect(roster0.querySelectorAll('[data-character-id]')).toHaveLength(1);
		view.unmount();

		// Question: left 3D Challenger Spotlight + celebration beat on correct answer
		const qView = render(BrawlArenaPlay, {
			props: {
				title: 'Avatar Review',
				config: CONFIG,
				state: {
					...state,
					phase: {
						kind: 'question',
						tileIndex: 0,
						eliminatedOptionIndices: [],
						answerRevealed: false,
						pendingWrongChoice: false,
						attemptingTeamIndex: 0,
						isStealAttempt: false
					}
				},
				teamRosters: rosters,
				studentCharacters,
				imageUrls: {},
				...cb
			}
		});
		const spotlight = page.getByTestId('brawl.active-speaker').element();
		expect(spotlight.getAttribute('data-character-id')).toBe('fox');
		expect(spotlight.querySelector('[data-mascot="blaze"]')).not.toBeNull();
		expect(spotlight.textContent ?? '').toContain('Alice');
		expect(spotlight.textContent ?? '').not.toContain('Answering');
		expect(spotlight.textContent ?? '').not.toContain('Fox');
		expect(page.getByTestId('brawl.question-stage').element().textContent ?? '').not.toContain(
			'Tile 1'
		);
		expect(spotlight.querySelector('[data-testid="brawl.timer"]')).not.toBeNull();
		expect(
			spotlight.querySelector('[data-testid="brawl.timer-remaining"]')?.textContent?.trim()
		).toBe('30s');
		await expect.element(page.getByTestId('brawl.challenger-stage')).toBeInTheDocument();
		await expect.element(page.getByTestId('brawl.challenger-fallback')).toBeInTheDocument();

		// Wrong answer submits immediately (no delay)
		await page.getByTestId('brawl.option-1').click();
		expect(cb.onSubmitMc).toHaveBeenCalledWith(1);
		cb.onSubmitMc.mockClear();

		// Correct answer waits for ~850ms celebration beat and locks buttons
		await page.getByTestId('brawl.option-0').click();
		expect(cb.onSubmitMc).not.toHaveBeenCalled();
		await expect.element(page.getByTestId('brawl.option-0')).toBeDisabled();
		await vi.advanceTimersByTimeAsync(850);
		expect(cb.onSubmitMc).toHaveBeenCalledWith(0);
		qView.unmount();

		// Team-connected question with timerSec: 0 omits timer inside Challenger nameplate
		const untimedQView = render(BrawlArenaPlay, {
			props: {
				title: 'Avatar Review Untimed',
				config: { ...CONFIG, timerSec: 0 },
				state: {
					...state,
					phase: {
						kind: 'question',
						tileIndex: 0,
						eliminatedOptionIndices: [],
						answerRevealed: false,
						pendingWrongChoice: false,
						attemptingTeamIndex: 0,
						isStealAttempt: false
					}
				},
				teamRosters: rosters,
				studentCharacters,
				imageUrls: {},
				...cb
			}
		});
		expect(
			page
				.getByTestId('brawl.active-speaker')
				.element()
				.querySelector('[data-testid="brawl.timer"]')
		).toBeNull();
		untimedQView.unmount();

		// Steal picker shows eligible team speaker avatar + name, and active steal updates HUD + spotlight
		const stealView = render(BrawlArenaPlay, {
			props: {
				title: 'Avatar Review',
				config: CONFIG,
				state: {
					...state,
					phase: {
						kind: 'question',
						tileIndex: 0,
						eliminatedOptionIndices: [1],
						answerRevealed: false,
						pendingWrongChoice: true,
						attemptingTeamIndex: 0,
						isStealAttempt: false,
						wrongFeedback: 'Wrong!'
					}
				},
				teamRosters: rosters,
				studentCharacters,
				imageUrls: {},
				...cb
			}
		});
		await page.getByTestId('brawl.pass-steal').click();
		const stealBtn = page
			.getByTestId('brawl.wrong-actions')
			.getByRole('button', { name: 'Blue Bolts · Eve' });
		await expect.element(stealBtn).toBeInTheDocument();
		expect(stealBtn.element().querySelector('[data-character-id="owl"]')).not.toBeNull();
		stealView.unmount();

		const activeStealView = render(BrawlArenaPlay, {
			props: {
				title: 'Avatar Review',
				config: CONFIG,
				state: {
					...state,
					phase: {
						kind: 'question',
						tileIndex: 0,
						eliminatedOptionIndices: [1],
						answerRevealed: false,
						pendingWrongChoice: false,
						attemptingTeamIndex: 1,
						isStealAttempt: true
					}
				},
				teamRosters: rosters,
				studentCharacters,
				imageUrls: {},
				...cb
			}
		});
		await expect.element(page.getByTestId('brawl.turn-indicator')).not.toBeInTheDocument();
		expect(
			page.getByTestId('brawl.active-speaker').element().getAttribute('data-character-id')
		).toBe('owl');
		activeStealView.unmount();

		// Mini-game keeps winning team's speaker avatar in scoreboard dock (top pill removed)
		const mgView = render(BrawlArenaPlay, {
			props: {
				title: 'Avatar Review',
				config: CONFIG,
				state: {
					...state,
					activeTeamIndex: 1,
					phase: {
						kind: 'minigame',
						tileIndex: 0,
						miniGame: {
							kind: 'mystery_boxes',
							boxes: [
								{ kind: 'points', delta: 10, label: '+10 pts' },
								{ kind: 'points', delta: 25, label: '+25 pts' },
								{ kind: 'all_teams', delta: 10, label: 'All +10!' }
							]
						},
						awaitingSwap: false
					}
				},
				teamRosters: rosters,
				studentCharacters,
				imageUrls: {},
				...cb
			}
		});
		await expect.element(page.getByTestId('brawl.turn-indicator')).not.toBeInTheDocument();
		expect(
			page
				.getByTestId('brawl.team-roster-1')
				.element()
				.querySelector('button[data-current-speaker="true"] [data-character-id="owl"]')
		).not.toBeNull();
		mgView.unmount();

		// Podium keeps Brawl Stars mascots and renders student avatars on Top 3 and 4th+ rows
		const fourTeams = [
			{ id: 't1', name: 'Team 1', mascotId: 'blaze', color: '#ef4444', score: 40 },
			{ id: 't2', name: 'Team 2', mascotId: 'nova', color: '#3b82f6', score: 30 },
			{ id: 't3', name: 'Team 3', mascotId: 'pip', color: '#10b981', score: 20 },
			{ id: 't4', name: 'Team 4', mascotId: 'volt', color: '#f59e0b', score: 10 }
		];
		const fourRosters = [
			{ teamId: 't1', memberStudentIds: ['s1', 's2'], memberNames: ['Alice', 'Bob'] },
			{ teamId: 't2', memberStudentIds: ['s3'], memberNames: ['Cara'] },
			{ teamId: 't3', memberStudentIds: ['s4'], memberNames: ['Dan'] },
			{ teamId: 't4', memberStudentIds: ['s5'], memberNames: ['Eve'] }
		];
		render(BrawlArenaPlay, {
			props: {
				title: 'Avatar Podium',
				config: { ...CONFIG, defaultTeamCount: 4 },
				state: { ...state, teams: fourTeams, phase: { kind: 'podium' } },
				teamRosters: fourRosters,
				studentCharacters,
				imageUrls: {},
				...cb
			}
		});
		const podiumEl = page.getByTestId('brawl.podium').element();
		expect(podiumEl.querySelector('[data-mascot="blaze"]')).not.toBeNull();
		expect(podiumEl.querySelector('[data-mascot="volt"]')).not.toBeNull();
		expect(
			page
				.getByTestId('brawl.podium-roster-t1')
				.element()
				.querySelector('[data-character-id="fox"]')
		).not.toBeNull();
		expect(
			page
				.getByTestId('brawl.podium-roster-t1')
				.element()
				.querySelector('[data-character-id="panda"]')
		).not.toBeNull();
		expect(
			page
				.getByTestId('brawl.podium-roster-t4')
				.element()
				.querySelector('[data-character-id="owl"]')
		).not.toBeNull();
	});

	it('resolves per-question default countdowns (20s MC, 30s Open), custom timeLimitSec, and Off overrides', async () => {
		const cb = makeCallbacks();
		const perQuestionConfig: BrawlArenaConfig = {
			templateId: 'brawl_arena',
			boardSize: 2,
			tileLabelMode: 'numbers',
			enabledMiniGames: ['mystery_boxes', 'spin_wheel'],
			chaosEnabled: true,
			defaultTeamCount: 2
		};
		const questionPhase = (tileIndex: number) => ({
			kind: 'question' as const,
			tileIndex,
			eliminatedOptionIndices: [],
			answerRevealed: false,
			pendingWrongChoice: false,
			attemptingTeamIndex: 0,
			isStealAttempt: false
		});

		// Default MC -> 20s
		let view = render(BrawlArenaPlay, {
			props: {
				title: 'Timer Defaults',
				config: perQuestionConfig,
				state: {
					teams: BASE_TEAMS,
					activeTeamIndex: 0,
					phase: questionPhase(0),
					tiles: TILES,
					undoStack: []
				},
				imageUrls: {},
				...cb
			}
		});
		await expect.element(page.getByTestId('brawl.timer-remaining')).toHaveTextContent('20s');
		view.unmount();

		// Default Open Prompt -> 30s
		view = render(BrawlArenaPlay, {
			props: {
				title: 'Timer Defaults',
				config: perQuestionConfig,
				state: {
					teams: BASE_TEAMS,
					activeTeamIndex: 0,
					phase: questionPhase(1),
					tiles: TILES,
					undoStack: []
				},
				imageUrls: {},
				...cb
			}
		});
		await expect.element(page.getByTestId('brawl.timer-remaining')).toHaveTextContent('30s');
		view.unmount();

		// Custom timeLimitSec: 15
		const customTiles = [
			{ ...TILES[0], question: { ...TILES[0].question, timeLimitSec: 15 } },
			{ ...TILES[1], question: { ...TILES[1].question, timeLimitSec: 0 } }
		];
		view = render(BrawlArenaPlay, {
			props: {
				title: 'Timer Defaults',
				config: perQuestionConfig,
				state: {
					teams: BASE_TEAMS,
					activeTeamIndex: 0,
					phase: questionPhase(0),
					tiles: customTiles,
					undoStack: []
				},
				imageUrls: {},
				...cb
			}
		});
		await expect.element(page.getByTestId('brawl.timer-remaining')).toHaveTextContent('15s');
		view.unmount();

		// Per-question off (timeLimitSec: 0) hides timer
		view = render(BrawlArenaPlay, {
			props: {
				title: 'Timer Defaults',
				config: perQuestionConfig,
				state: {
					teams: BASE_TEAMS,
					activeTeamIndex: 0,
					phase: questionPhase(1),
					tiles: customTiles,
					undoStack: []
				},
				imageUrls: {},
				...cb
			}
		});
		await expect.element(page.getByTestId('brawl.timer')).not.toBeInTheDocument();
		view.unmount();

		// Session override timerSec: 0 hides timer even when question specifies 15s
		render(BrawlArenaPlay, {
			props: {
				title: 'Timer Defaults',
				config: { ...perQuestionConfig, timerSec: 0 },
				state: {
					teams: BASE_TEAMS,
					activeTeamIndex: 0,
					phase: questionPhase(0),
					tiles: customTiles,
					undoStack: []
				},
				imageUrls: {},
				...cb
			}
		});
		await expect.element(page.getByTestId('brawl.timer')).not.toBeInTheDocument();
	});

	it("shows Time's Up! at 0s without auto-failing controls and pauses on pendingWrongChoice/answerRevealed", async () => {
		vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
		const cb = makeCallbacks();
		const perQuestionConfig: BrawlArenaConfig = {
			templateId: 'brawl_arena',
			boardSize: 2,
			tileLabelMode: 'numbers',
			enabledMiniGames: ['mystery_boxes', 'spin_wheel'],
			chaosEnabled: true,
			defaultTeamCount: 2
		};

		const view = render(BrawlArenaPlay, {
			props: {
				title: 'Countdown Expiry',
				config: perQuestionConfig,
				state: {
					teams: BASE_TEAMS,
					activeTeamIndex: 0,
					phase: {
						kind: 'question',
						tileIndex: 0,
						eliminatedOptionIndices: [],
						answerRevealed: false,
						pendingWrongChoice: false,
						attemptingTeamIndex: 0,
						isStealAttempt: false
					},
					tiles: TILES,
					undoStack: []
				},
				imageUrls: {},
				...cb
			}
		});

		await expect.element(page.getByTestId('brawl.timer-remaining')).toHaveTextContent('20s');
		await expect.element(page.getByTestId('brawl.time-up')).not.toBeInTheDocument();

		await vi.advanceTimersByTimeAsync(20_000);
		await expect.element(page.getByTestId('brawl.timer-remaining')).toHaveTextContent('0s');
		await expect.element(page.getByTestId('brawl.time-up')).toHaveTextContent("Time's Up!");

		// Timeout shows End Turn and Pass / Steal while MC options remain clickable
		await expect.element(page.getByTestId('brawl.wrong-actions')).toBeInTheDocument();
		await page.getByTestId('brawl.end-turn').click();
		expect(cb.onResolveWrong).toHaveBeenCalledWith({ kind: 'end_turn' });
		await page.getByTestId('brawl.pass-steal').click();
		await page
			.getByTestId('brawl.wrong-actions')
			.getByRole('button', { name: 'Blue Bolts' })
			.click();
		expect(cb.onResolveWrong).toHaveBeenCalledWith({ kind: 'steal', teamIndex: 1 });

		// Options remain clickable so the teacher stays in control
		await page.getByTestId('brawl.option-0').click();
		expect(cb.onSubmitMc).toHaveBeenCalledWith(0);
		view.unmount();

		// Team-connected Open Prompt timeout puts Time's Up! inside Challenger nameplate with Correct!, End Turn, and Pass / Steal
		cb.onResolveWrong.mockClear();
		const openTimeoutView = render(BrawlArenaPlay, {
			props: {
				title: 'Open Prompt Timeout',
				config: perQuestionConfig,
				state: {
					teams: [
						{ ...BASE_TEAMS[0], memberTurnIndex: 0 },
						{ ...BASE_TEAMS[1], memberTurnIndex: 1 }
					],
					activeTeamIndex: 0,
					phase: {
						kind: 'question',
						tileIndex: 1,
						eliminatedOptionIndices: [],
						answerRevealed: false,
						pendingWrongChoice: false,
						attemptingTeamIndex: 0,
						isStealAttempt: false
					},
					tiles: TILES,
					undoStack: []
				},
				teamRosters: [
					{ teamId: 't1', memberStudentIds: ['s1'], memberNames: ['Alice'] },
					{ teamId: 't2', memberStudentIds: ['s4', 's5'], memberNames: ['Dan', 'Eve'] }
				],
				studentCharacters: { s1: 'fox', s4: 'frog', s5: 'owl' },
				imageUrls: {},
				...cb
			}
		});
		await vi.advanceTimersByTimeAsync(30_000);
		const spotlightEl = page.getByTestId('brawl.active-speaker').element();
		expect(spotlightEl.querySelector('[data-testid="brawl.time-up"]')?.textContent?.trim()).toBe(
			"Time's Up!"
		);
		await expect.element(page.getByTestId('brawl.wrong-actions')).toBeInTheDocument();
		await expect.element(page.getByTestId('brawl.judge-correct')).toBeInTheDocument();
		await page.getByTestId('brawl.pass-steal').click();
		const stealTeamBtn = page
			.getByTestId('brawl.wrong-actions')
			.getByRole('button', { name: 'Blue Bolts · Eve' });
		await expect.element(stealTeamBtn).toBeInTheDocument();
		expect(stealTeamBtn.element().querySelector('[data-character-id="owl"]')).not.toBeNull();
		await stealTeamBtn.click();
		expect(cb.onResolveWrong).toHaveBeenCalledWith({ kind: 'steal', teamIndex: 1 });
		openTimeoutView.unmount();

		// Paused on pendingWrongChoice
		const pausedWrong = render(BrawlArenaPlay, {
			props: {
				title: 'Paused Wrong',
				config: perQuestionConfig,
				state: {
					teams: BASE_TEAMS,
					activeTeamIndex: 0,
					phase: {
						kind: 'question',
						tileIndex: 0,
						eliminatedOptionIndices: [1],
						answerRevealed: false,
						pendingWrongChoice: true,
						attemptingTeamIndex: 0,
						isStealAttempt: false,
						wrongFeedback: 'Wrong!'
					},
					tiles: TILES,
					undoStack: []
				},
				imageUrls: {},
				...cb
			}
		});
		await expect.element(page.getByTestId('brawl.timer-remaining')).toHaveTextContent('20s');
		await vi.advanceTimersByTimeAsync(5_000);
		await expect.element(page.getByTestId('brawl.timer-remaining')).toHaveTextContent('20s');
		pausedWrong.unmount();

		// Paused on answerRevealed
		render(BrawlArenaPlay, {
			props: {
				title: 'Paused Reveal',
				config: perQuestionConfig,
				state: {
					teams: BASE_TEAMS,
					activeTeamIndex: 0,
					phase: {
						kind: 'question',
						tileIndex: 1,
						eliminatedOptionIndices: [],
						answerRevealed: true,
						pendingWrongChoice: false,
						attemptingTeamIndex: 0,
						isStealAttempt: false
					},
					tiles: TILES,
					undoStack: []
				},
				imageUrls: {},
				...cb
			}
		});
		await expect.element(page.getByTestId('brawl.timer-remaining')).toHaveTextContent('30s');
		await vi.advanceTimersByTimeAsync(5_000);
		await expect.element(page.getByTestId('brawl.timer-remaining')).toHaveTextContent('30s');
	});

	it('renders a side-by-side question image with lightbox zoom on Multiple Choice', async () => {
		const cb = makeCallbacks();
		const imageTiles = [
			{
				...TILES[0],
				question: { ...TILES[0].question, imageStorageId: 'mc-image' }
			},
			TILES[1]
		];

		render(BrawlArenaPlay, {
			props: {
				title: 'Image MC',
				config: CONFIG,
				state: {
					teams: BASE_TEAMS,
					activeTeamIndex: 0,
					phase: {
						kind: 'question',
						tileIndex: 0,
						eliminatedOptionIndices: [],
						answerRevealed: false,
						pendingWrongChoice: false,
						attemptingTeamIndex: 0,
						isStealAttempt: false
					},
					tiles: imageTiles,
					undoStack: []
				},
				imageUrls: { 'mc-image': '/test-question.svg' },
				...cb
			}
		});

		await expect.element(page.getByText('Capital of Taiwan?')).toBeInTheDocument();
		await expect.element(page.getByTestId('brawl.option-0')).toBeInTheDocument();
		await expect.element(page.getByTestId('brawl.option-1')).toBeInTheDocument();
		await expect.element(page.getByTestId('brawl.question-image-trigger')).toBeInTheDocument();
		await expect.element(page.getByTestId('brawl.image-lightbox')).not.toBeInTheDocument();

		await page.getByTestId('brawl.question-image-trigger').click();
		await expect.element(page.getByTestId('brawl.image-lightbox')).toBeInTheDocument();

		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
		await expect.element(page.getByTestId('brawl.image-lightbox')).not.toBeInTheDocument();

		await page.getByTestId('brawl.question-image-trigger').click();
		await expect.element(page.getByTestId('brawl.image-lightbox')).toBeInTheDocument();
		await page.getByRole('button', { name: 'Close enlarged image' }).click();
		await expect.element(page.getByTestId('brawl.image-lightbox')).not.toBeInTheDocument();
	});

	it('renders a side-by-side question image with lightbox zoom on Open Prompt', async () => {
		const cb = makeCallbacks();
		const imageTiles = [
			TILES[0],
			{
				...TILES[1],
				question: { ...TILES[1].question, imageStorageId: 'open-image' }
			}
		];

		render(BrawlArenaPlay, {
			props: {
				title: 'Image Open Prompt',
				config: CONFIG,
				state: {
					teams: BASE_TEAMS,
					activeTeamIndex: 0,
					phase: {
						kind: 'question',
						tileIndex: 1,
						eliminatedOptionIndices: [],
						answerRevealed: false,
						pendingWrongChoice: false,
						attemptingTeamIndex: 0,
						isStealAttempt: false
					},
					tiles: imageTiles,
					undoStack: []
				},
				imageUrls: { 'open-image': '/test-open.svg' },
				...cb
			}
		});

		await expect.element(page.getByText('Say hello!')).toBeInTheDocument();
		await expect.element(page.getByTestId('brawl.question-image-trigger')).toBeInTheDocument();

		await page.getByTestId('brawl.question-image-trigger').click();
		await expect.element(page.getByTestId('brawl.image-lightbox')).toBeInTheDocument();

		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
		await expect.element(page.getByTestId('brawl.image-lightbox')).not.toBeInTheDocument();
	});

	it('shows inline Undo during pendingWrongChoice when undoStack is non-empty and emits undo override', async () => {
		const cb = makeCallbacks();
		const questionPhase = {
			kind: 'question' as const,
			tileIndex: 0,
			eliminatedOptionIndices: [],
			answerRevealed: false,
			pendingWrongChoice: false,
			attemptingTeamIndex: 0,
			isStealAttempt: false
		};

		const noUndoView = render(BrawlArenaPlay, {
			props: {
				title: 'No Undo',
				config: CONFIG,
				state: {
					teams: BASE_TEAMS,
					activeTeamIndex: 0,
					phase: {
						...questionPhase,
						eliminatedOptionIndices: [1],
						pendingWrongChoice: true,
						wrongFeedback: 'Wrong!'
					},
					tiles: TILES,
					undoStack: []
				},
				imageUrls: {},
				...cb
			}
		});
		await expect.element(page.getByTestId('brawl.undo-choice')).not.toBeInTheDocument();
		noUndoView.unmount();

		const withUndoView = render(BrawlArenaPlay, {
			props: {
				title: 'With Undo',
				config: CONFIG,
				state: {
					teams: BASE_TEAMS,
					activeTeamIndex: 0,
					phase: {
						...questionPhase,
						eliminatedOptionIndices: [1],
						pendingWrongChoice: true,
						wrongFeedback: 'Wrong!'
					},
					tiles: TILES,
					undoStack: [
						{
							teams: BASE_TEAMS,
							activeTeamIndex: 0,
							usedTileIndices: [],
							phase: questionPhase,
							description: 'Wrong choice'
						}
					]
				},
				imageUrls: {},
				...cb
			}
		});
		await expect.element(page.getByTestId('brawl.undo-choice')).toBeInTheDocument();
		await page.getByTestId('brawl.undo-choice').click();
		expect(cb.onOverride).toHaveBeenCalledWith({ kind: 'undo' });
		withUndoView.unmount();
	});
});
