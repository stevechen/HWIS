import '$src/app.css';
import { page } from 'vite-plus/test/browser';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { render } from 'vitest-browser-svelte';
import type { Id } from '$convex/_generated/dataModel';
import { ARCADE_MASCOTS } from '$lib/games/mascots';
import { createConvexQueryRouter, queryResult } from '../../../mocks/convex';

const mockUseQuery = vi.fn();
const mockMutation = vi.fn();
const mockGoto = vi.fn();

vi.mock('$app/navigation', () => ({
	goto: (...args: unknown[]) => mockGoto(...args)
}));

vi.mock('convex-svelte', () => ({
	useQuery: (...args: unknown[]) => mockUseQuery(...args),
	useConvexClient: vi.fn(() => ({
		mutation: (...args: unknown[]) => mockMutation(...args),
		query: vi.fn()
	}))
}));

import GamesDrawerOverlay from '$lib/components/esl/classroom/GamesDrawerOverlay.svelte';

const CLASS_ID = 'cls_g8' as Id<'esl_classes'>;
const ACTIVE_GROUPS = [
	{
		id: 'g1',
		name: 'Red Sharks',
		color: '#ef4444',
		studentIds: ['stu_1' as Id<'esl_students'>]
	},
	{
		id: 'g2',
		name: 'Blue Bolts',
		color: '#3b82f6',
		studentIds: ['stu_2' as Id<'esl_students'>]
	},
	{
		id: 'g3',
		name: 'Green Owls',
		color: '#10b981',
		studentIds: ['stu_3' as Id<'esl_students'>]
	}
];
const LABELS = new Map<Id<'esl_students'>, string>([
	['stu_1' as Id<'esl_students'>, 'Alice'],
	['stu_2' as Id<'esl_students'>, 'Bob'],
	['stu_3' as Id<'esl_students'>, 'Cara']
]);

function makeQueries(overrides: Record<string, unknown> = {}) {
	return createConvexQueryRouter({
		'games/sets:listMySets': queryResult([
			{
				_id: 'set_5',
				title: 'Five Q Set',
				tags: ['oxford discover 2'],
				units: [1],
				questionCount: 5
			}
		]),
		'games/sets:listLibrarySets': queryResult([]),
		'games/presets:listMyPresets': queryResult([]),
		'games/sessions:listSessionsForClass': queryResult([]),
		...overrides
	});
}

function renderDrawer(activeGroups: typeof ACTIVE_GROUPS | null = ACTIVE_GROUPS) {
	return render(GamesDrawerOverlay, {
		props: {
			classId: CLASS_ID,
			className: 'G8 Elementary CLIL',
			classType: 'CLIL',
			cohortGrade: 8,
			cohortLevel: 'Elementary',
			activeGroups,
			labelByStudentId: LABELS,
			onClose: vi.fn()
		}
	});
}

describe('GamesDrawerOverlay fair default board sizing', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockMutation.mockResolvedValue('sess_drawer');
		mockUseQuery.mockImplementation(makeQueries());
	});

	it('auto-computes fair boardSize from active classroom groups when playing a single set', async () => {
		renderDrawer();

		await page.getByRole('button', { name: 'Play' }).click();

		await vi.waitFor(() => {
			expect(mockMutation).toHaveBeenCalledTimes(1);
			expect(mockMutation.mock.calls[0][1].config).toMatchObject({
				boardSize: 3,
				defaultTeamCount: 3
			});
		});
	});

	it('auto-computes fair boardSize from active classroom groups when launching multiple selected sets', async () => {
		mockUseQuery.mockImplementation(
			makeQueries({
				'games/sets:listMySets': queryResult([
					{
						_id: 'set_12',
						title: 'Twelve Q Set',
						tags: ['oxford discover 2'],
						units: [1],
						questionCount: 12
					},
					{
						_id: 'set_8',
						title: 'Eight Q Set',
						tags: ['oxford discover 2'],
						units: [2],
						questionCount: 8
					}
				])
			})
		);

		renderDrawer();

		await page.getByLabelText(/Twelve Q Set/).click();
		await page.getByLabelText(/Eight Q Set/).click();
		await page.getByRole('button', { name: 'Launch Brawl Arena (2 sets)' }).click();

		await vi.waitFor(() => {
			expect(mockMutation).toHaveBeenCalledTimes(1);
			expect(mockMutation.mock.calls[0][1].config).toMatchObject({
				boardSize: 18,
				defaultTeamCount: 3
			});
		});
	});

	it('auto-computes fair boardSize from standalone team count when classroom groups are disabled', async () => {
		mockUseQuery.mockImplementation(
			makeQueries({
				'games/sets:listMySets': queryResult([
					{
						_id: 'set_16',
						title: 'Sixteen Q Set',
						tags: ['oxford discover 2'],
						units: [3],
						questionCount: 16
					}
				])
			})
		);

		renderDrawer();

		await page.getByTestId('classroom.games.use-groups').click();
		await page.getByRole('button', { name: 'Increase team count' }).click();
		await page.getByRole('button', { name: 'Play' }).click();

		await vi.waitFor(() => {
			expect(mockMutation).toHaveBeenCalledTimes(1);
			expect(mockMutation.mock.calls[0][1].config).toMatchObject({
				boardSize: 15,
				defaultTeamCount: 5
			});
		});
	});

	it('auto-computes fair boardSize from standalone team count when classroom groups are absent', async () => {
		mockUseQuery.mockImplementation(
			makeQueries({
				'games/sets:listMySets': queryResult([
					{
						_id: 'set_16',
						title: 'Sixteen Q Set',
						tags: ['oxford discover 2'],
						units: [3],
						questionCount: 16
					}
				])
			})
		);

		renderDrawer(null);

		await page.getByRole('button', { name: 'Increase team count' }).click();
		await page.getByRole('button', { name: 'Play' }).click();

		await vi.waitFor(() => {
			expect(mockMutation).toHaveBeenCalledTimes(1);
			expect(mockMutation.mock.calls[0][1].config).toMatchObject({
				boardSize: 15,
				defaultTeamCount: 5
			});
		});
	});

	it('falls back to totalQuestions when fewer questions than teams exist', async () => {
		mockUseQuery.mockImplementation(
			makeQueries({
				'games/sets:listMySets': queryResult([
					{
						_id: 'set_3',
						title: 'Three Q Set',
						tags: ['oxford discover 2'],
						units: [1],
						questionCount: 3
					}
				])
			})
		);

		renderDrawer();

		await page.getByTestId('classroom.games.use-groups').click();
		await page.getByRole('button', { name: 'Play' }).click();

		await vi.waitFor(() => {
			expect(mockMutation).toHaveBeenCalledTimes(1);
			expect(mockMutation.mock.calls[0][1].config).toMatchObject({
				boardSize: 3,
				defaultTeamCount: 4
			});
		});
	});

	it('preserves saved preset boardSize and clamps only when available questions shrank', async () => {
		mockUseQuery.mockImplementation(
			makeQueries({
				'games/presets:listMyPresets': queryResult([
					{
						_id: 'preset_keep',
						title: 'Preset Keep',
						templateId: 'brawl_arena',
						setIds: ['set_a'],
						totalQuestions: 20,
						missingCount: 0,
						config: {
							templateId: 'brawl_arena',
							boardSize: 14,
							tileLabelMode: 'numbers',
							enabledMiniGames: ['mystery_boxes'],
							chaosEnabled: true,
							defaultTeamCount: 4
						}
					},
					{
						_id: 'preset_clamp',
						title: 'Preset Clamp',
						templateId: 'brawl_arena',
						setIds: ['set_b'],
						totalQuestions: 10,
						missingCount: 1,
						config: {
							templateId: 'brawl_arena',
							boardSize: 16,
							tileLabelMode: 'numbers',
							enabledMiniGames: ['mystery_boxes'],
							chaosEnabled: true,
							defaultTeamCount: 4
						}
					}
				])
			})
		);

		renderDrawer();

		const launchButtons = page.getByRole('button', { name: 'Launch' });
		await launchButtons.nth(0).click();

		await vi.waitFor(() => {
			expect(mockMutation).toHaveBeenCalledTimes(1);
			expect(mockMutation.mock.calls[0][1].config).toMatchObject({
				boardSize: 14,
				defaultTeamCount: 3
			});
		});

		await launchButtons.nth(1).click();

		await vi.waitFor(() => {
			expect(mockMutation).toHaveBeenCalledTimes(2);
			expect(mockMutation.mock.calls[1][1].config).toMatchObject({
				boardSize: 10,
				defaultTeamCount: 3
			});
		});
	});
});

describe('GamesDrawerOverlay topic quick-toggle pills', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockMutation.mockResolvedValue('sess_drawer');
		mockUseQuery.mockImplementation(
			makeQueries({
				'games/sets:listMySets': queryResult([
					{
						_id: 'set_grammar',
						title: 'Grammar Set',
						tags: ['oxford discover 2', 'grammar'],
						units: [1],
						questionCount: 4
					},
					{
						_id: 'set_vocab',
						title: 'Vocab Set',
						tags: ['oxford discover 2', 'vocab'],
						units: [1],
						questionCount: 4
					},
					{
						_id: 'set_both',
						title: 'Both Set',
						tags: ['oxford discover 2', 'grammar', 'vocab'],
						units: [2],
						questionCount: 4
					},
					{
						_id: 'set_other',
						title: 'Stretch Grammar',
						tags: ['stretch 1', 'grammar'],
						units: [1],
						questionCount: 4
					}
				])
			})
		);
	});

	it('combines topic pills with the book filter and restores book-matching sets when toggled off', async () => {
		renderDrawer();

		const grammarPill = page.getByTestId('classroom.games.topic-grammar');
		const vocabPill = page.getByTestId('classroom.games.topic-vocab');

		await expect.element(page.getByText('Grammar Set')).toBeInTheDocument();
		await expect.element(page.getByText('Vocab Set')).toBeInTheDocument();
		await expect.element(page.getByText('Both Set')).toBeInTheDocument();
		await expect.element(page.getByText('Stretch Grammar')).not.toBeInTheDocument();
		await expect
			.element(page.getByRole('button', { name: 'Writing/Word Study' }))
			.toBeInTheDocument();

		await grammarPill.click();
		await expect.element(grammarPill).toHaveAttribute('aria-pressed', 'true');
		await expect.element(page.getByText('Grammar Set')).toBeInTheDocument();
		await expect.element(page.getByText('Both Set')).toBeInTheDocument();
		await expect.element(page.getByText('Vocab Set')).not.toBeInTheDocument();

		await vocabPill.click();
		await expect.element(vocabPill).toHaveAttribute('aria-pressed', 'true');
		await expect.element(page.getByText('Both Set')).toBeInTheDocument();
		await expect.element(page.getByText('Grammar Set')).not.toBeInTheDocument();
		await expect.element(page.getByText('Vocab Set')).not.toBeInTheDocument();

		await grammarPill.click();
		await expect.element(grammarPill).toHaveAttribute('aria-pressed', 'false');
		await expect.element(vocabPill).toHaveAttribute('aria-pressed', 'true');
		await expect.element(page.getByText('Vocab Set')).toBeInTheDocument();
		await expect.element(page.getByText('Both Set')).toBeInTheDocument();
		await expect.element(page.getByText('Grammar Set')).not.toBeInTheDocument();

		await vocabPill.click();
		await expect.element(vocabPill).toHaveAttribute('aria-pressed', 'false');
		await expect.element(page.getByText('Grammar Set')).toBeInTheDocument();
		await expect.element(page.getByText('Vocab Set')).toBeInTheDocument();
		await expect.element(page.getByText('Both Set')).toBeInTheDocument();
		await expect.element(page.getByText('Stretch Grammar')).not.toBeInTheDocument();
	});
});

describe('GamesDrawerOverlay Road Runner launch', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockMutation.mockResolvedValue('sess_road_runner');
		mockUseQuery.mockImplementation(
			makeQueries({
				'games/sets:listMySets': queryResult([
					{
						_id: 'set_rr_1',
						title: 'Desert Vocab',
						tags: ['oxford discover 2'],
						units: [1],
						questionCount: 6
					},
					{
						_id: 'set_rr_2',
						title: 'Desert Grammar',
						tags: ['oxford discover 2'],
						units: [2],
						questionCount: 4
					}
				])
			})
		);
	});

	it('launches selected sets with the Road Runner template, config, groups, and team rosters', async () => {
		renderDrawer();

		await page.getByLabelText(/Desert Vocab/).click();
		await page.getByLabelText(/Desert Grammar/).click();

		const templateButton = page.getByTestId('classroom.games.template-road_runner');
		await templateButton.click();
		await expect.element(templateButton).toHaveAttribute('aria-pressed', 'true');

		const launchButton = page.getByRole('button', { name: 'Launch Road Runner (2 sets)' });
		await expect.element(launchButton).toBeInTheDocument();
		await launchButton.click();

		await vi.waitFor(() => {
			expect(mockMutation).toHaveBeenCalledTimes(1);
			const launchArgs = mockMutation.mock.calls[0][1];
			expect(launchArgs.templateId).toBe('road_runner');
			expect(launchArgs.title).toBe('G8 Elementary CLIL Review (2 sets)');
			expect(launchArgs.sourceSetIds).toEqual(['set_rr_1', 'set_rr_2']);
			expect(launchArgs.eslClassId).toBe(CLASS_ID);
			expect(launchArgs.config).toEqual({
				templateId: 'road_runner',
				trapLimit: 6,
				tacoTimeEnabled: true,
				recycleQuestions: false,
				diceColor: 'green',
				gameClockMin: 0,
				defaultTeamCount: 3
			});
			expect(launchArgs.teams).toEqual([
				{
					id: 'g1',
					name: 'Red Sharks',
					mascotId: ARCADE_MASCOTS[0].id,
					color: '#ef4444'
				},
				{
					id: 'g2',
					name: 'Blue Bolts',
					mascotId: ARCADE_MASCOTS[1].id,
					color: '#3b82f6'
				},
				{
					id: 'g3',
					name: 'Green Owls',
					mascotId: ARCADE_MASCOTS[2].id,
					color: '#10b981'
				}
			]);
			expect(launchArgs.teamRosters).toEqual([
				{ teamId: 'g1', memberStudentIds: ['stu_1'], memberNames: ['Alice'] },
				{ teamId: 'g2', memberStudentIds: ['stu_2'], memberNames: ['Bob'] },
				{ teamId: 'g3', memberStudentIds: ['stu_3'], memberNames: ['Cara'] }
			]);
			expect(mockGoto).toHaveBeenCalledWith('/esl/games/play/sess_road_runner');
		});
	});

	it('applies inline Road Runner settings when launching a single set with Play', async () => {
		renderDrawer();

		await page.getByTestId('classroom.games.template-road_runner').click();
		await page.getByTestId('classroom.games.rr-trap-limit').selectOptions('4');
		await page.getByTestId('classroom.games.rr-dice-color').selectOptions('pink');
		await page.getByTestId('classroom.games.rr-clock').selectOptions('10');
		await page.getByTestId('classroom.games.rr-taco-time').click();

		await page.getByRole('button', { name: 'Play' }).first().click();

		await vi.waitFor(() => {
			expect(mockMutation).toHaveBeenCalledTimes(1);
			const launchArgs = mockMutation.mock.calls[0][1];
			expect(launchArgs.templateId).toBe('road_runner');
			expect(launchArgs.sourceSetIds).toEqual(['set_rr_1']);
			expect(launchArgs.config).toEqual({
				templateId: 'road_runner',
				trapLimit: 4,
				tacoTimeEnabled: false,
				recycleQuestions: false,
				diceColor: 'pink',
				gameClockMin: 10,
				defaultTeamCount: 3
			});
			expect(launchArgs.teamRosters).toHaveLength(3);
		});
	});

	it('overrides a saved Brawl preset template to Road Runner when Road Runner is selected', async () => {
		mockUseQuery.mockImplementation(
			makeQueries({
				'games/presets:listMyPresets': queryResult([
					{
						_id: 'preset_brawl_old',
						title: 'OD2 Unit 6 Words Review (Brawl Arena)',
						templateId: 'brawl_arena',
						setIds: ['set_rr_1', 'set_rr_2'],
						totalQuestions: 10,
						missingCount: 0,
						config: {
							templateId: 'brawl_arena',
							boardSize: 8,
							tileLabelMode: 'numbers',
							enabledMiniGames: ['mystery_boxes'],
							chaosEnabled: true,
							defaultTeamCount: 4
						}
					}
				])
			})
		);

		renderDrawer();

		await expect.element(page.getByRole('button', { name: 'Launch' })).toBeInTheDocument();
		await page.getByTestId('classroom.games.template-road_runner').click();

		const overrideButton = page.getByRole('button', { name: 'Play in Road Runner' });
		await expect.element(overrideButton).toBeInTheDocument();
		await overrideButton.click();

		await vi.waitFor(() => {
			expect(mockMutation).toHaveBeenCalledTimes(1);
			const launchArgs = mockMutation.mock.calls[0][1];
			expect(launchArgs.templateId).toBe('road_runner');
			expect(launchArgs.title).toBe('OD2 Unit 6 Words Review');
			expect(launchArgs.presetId).toBeUndefined();
			expect(launchArgs.sourceSetIds).toEqual(['set_rr_1', 'set_rr_2']);
			expect(launchArgs.config).toEqual({
				templateId: 'road_runner',
				trapLimit: 6,
				tacoTimeEnabled: true,
				recycleQuestions: false,
				diceColor: 'green',
				gameClockMin: 0,
				defaultTeamCount: 3
			});
			expect(launchArgs.teamRosters).toEqual([
				{ teamId: 'g1', memberStudentIds: ['stu_1'], memberNames: ['Alice'] },
				{ teamId: 'g2', memberStudentIds: ['stu_2'], memberNames: ['Bob'] },
				{ teamId: 'g3', memberStudentIds: ['stu_3'], memberNames: ['Cara'] }
			]);
		});
	});

	it('selects Boss Battle in the drawer, adjusts quick settings, and launches with active classroom groups', async () => {
		renderDrawer();

		await page.getByTestId('classroom.games.template-boss_battle').click();
		await page.getByTestId('classroom.games.bb-difficulty').selectOptions('quick');
		await page.getByTestId('classroom.games.bb-shields').selectOptions('7');
		await page.getByTestId('classroom.games.bb-enrage').click();
		await page.getByRole('button', { name: 'Play' }).first().click();

		await vi.waitFor(() => {
			expect(mockMutation).toHaveBeenCalledTimes(1);
			const launchArgs = mockMutation.mock.calls[0][1];
			expect(launchArgs.templateId).toBe('boss_battle');
			expect(launchArgs.config).toEqual({
				templateId: 'boss_battle',
				difficulty: 'quick',
				shieldMax: 7,
				enrageEnabled: false,
				recycleQuestions: false,
				defaultTeamCount: 3
			});
		});
	});
});
