import '$src/app.css';
import { page } from 'vite-plus/test/browser';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { render } from 'vitest-browser-svelte';
import {
	createBossBattleState,
	DEFAULT_BOSS_BATTLE_CONFIG
} from '$convex/shared/games/boss_battle';
import type { QuestionSnapshot, TeamSetup } from '$convex/shared/games/types';
import BossBattlePlay from '$lib/components/games/boss-battle/BossBattlePlay.svelte';

const TEAMS: TeamSetup[] = [
	{ id: 't1', name: 'Arcane Knights', mascotId: 'aegis', color: '#2563eb' },
	{ id: 't2', name: 'Starlight Mages', mascotId: 'lyra', color: '#7c3aed' },
	{ id: 't3', name: 'Solar Valkyries', mascotId: 'freya', color: '#dc2626' }
];

const QUESTIONS: QuestionSnapshot[] = [
	{
		kind: 'multiple_choice',
		prompt: 'What is the synonym of brave?',
		options: ['courageous', 'sleepy'],
		correctIndices: [0],
		keepOptionOrder: true
	}
];

function makeBaseProps() {
	const config = {
		...DEFAULT_BOSS_BATTLE_CONFIG,
		difficulty: 'quick' as const,
		shieldMax: 5 as const
	};
	const state = createBossBattleState(QUESTIONS, TEAMS, config, () => 0);
	return {
		title: 'G8 Boss Raid',
		config,
		state,
		imageUrls: {},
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

describe('BossBattlePlay', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it('places Hero/Shield HUD on the LEFT, Boss Stage/HP HUD on the RIGHT, and uses pixel hero avatars', async () => {
		await page.viewport(1280, 720);
		const props = makeBaseProps();
		render(BossBattlePlay, { props });

		const heroHud = page.getByTestId('boss-battle.hero-hud');
		const bossHud = page.getByTestId('boss-battle.boss-hud');
		await expect.element(heroHud).toBeInTheDocument();
		await expect.element(bossHud).toBeInTheDocument();
		await expect.element(page.getByTestId('boss-battle.shields')).toBeInTheDocument();
		await expect.element(page.getByTestId('boss-battle.hp-bar')).toBeInTheDocument();
		await expect
			.element(page.getByTestId('boss-battle.stage-badge'))
			.toHaveTextContent('Stage 1/3');
		await expect.element(page.getByTestId('boss-battle.hp-text')).toHaveTextContent('100/100');

		// Confirm Hero HUD is strictly to the left of Boss HUD on desktop projector viewport
		const heroRect = heroHud.element().getBoundingClientRect();
		const bossRect = bossHud.element().getBoundingClientRect();
		expect(heroRect.left).toBeLessThan(bossRect.left);
		expect(heroHud.element().querySelector('[data-testid="boss-battle.shields"]')).not.toBeNull();
		expect(bossHud.element().querySelector('[data-testid="boss-battle.hp-bar"]')).not.toBeNull();

		// Confirm scoreboard dock uses zero Brawl Stars mascot images
		const scoreboardImgs = Array.from(
			page.getByTestId('boss-battle.scoreboard').element().querySelectorAll('img')
		);
		expect(scoreboardImgs.length).toBeGreaterThanOrEqual(3);
		for (const img of scoreboardImgs) {
			expect(img.getAttribute('src') ?? '').not.toContain('/brawl-arena/mascots/');
			expect(img.getAttribute('src') ?? '').toContain('/games/boss-battle/hero-');
		}

		await page.getByTestId('boss-battle.ask-question').click();
		expect(props.onAction).toHaveBeenCalledWith({ kind: 'ask_question' });
	});

	it('renders QuestionStage during question phase and wires MC answer', async () => {
		const props = makeBaseProps();
		props.state.phase = {
			kind: 'question',
			eliminatedOptionIndices: [],
			answerRevealed: false,
			pendingWrongChoice: false,
			attemptingTeamIndex: 0,
			isStealAttempt: false
		};
		render(BossBattlePlay, { props });

		await expect.element(page.getByText('What is the synonym of brave?')).toBeInTheDocument();
		await page.getByRole('button', { name: /courageous/i }).click();
		await vi.waitFor(
			() => {
				expect(props.onSubmitMc).toHaveBeenCalledWith(0);
			},
			{ timeout: 2500 }
		);
	});

	it('shows RPG Move Picker during choose_action and dispatches choose_move', async () => {
		const props = makeBaseProps();
		props.state.phase = {
			kind: 'choose_action',
			actingTeamIndex: 1,
			consumedQuestion: true
		};
		render(BossBattlePlay, { props });

		await expect.element(page.getByTestId('boss-battle.move-picker')).toBeInTheDocument();
		await page.getByTestId('boss-battle.move-crit').click();
		expect(props.onAction).toHaveBeenCalledWith({ kind: 'choose_move', moveId: 'crit' });
	});

	it('shows enraged badge, outcome bar, and multi-stage victory podium', async () => {
		const props = makeBaseProps();
		props.state.bossStageIndex = 2;
		props.state.bossStageCount = 3;
		props.state.bossEnraged = true;
		props.state.bossHp = 60;
		props.state.bossMaxHp = 150;
		props.state.phase = {
			kind: 'action_resolve',
			actingTeamIndex: 0,
			moveId: 'strike',
			damageDealt: 125,
			pointsAwarded: 125,
			isCrit: false,
			isGlancing: false,
			shieldRestored: 0,
			wardGranted: false,
			triggeredEnrage: true,
			bossDefeated: false,
			consumedQuestion: true,
			label: 'POWER STRIKE! -125 HP · ENRAGED!'
		};
		const view = render(BossBattlePlay, { props });
		await expect
			.element(page.getByTestId('boss-battle.stage-badge'))
			.toHaveTextContent('Stage 3/3');
		await expect
			.element(page.getByTestId('boss-battle.boss-hud').getByText('Malakor'))
			.toBeInTheDocument();
		await expect.element(page.getByTestId('boss-battle.enraged-badge')).toBeInTheDocument();
		await expect.element(page.getByTestId('boss-battle.outcome-bar')).toBeInTheDocument();
		await page.getByTestId('boss-battle.continue').click();
		expect(props.onAction).toHaveBeenCalledWith({ kind: 'continue_after_resolve' });
		view.unmount();

		const podiumProps = makeBaseProps();
		podiumProps.state.phase = { kind: 'podium', outcome: 'boss_defeated' };
		podiumProps.state.bossHp = 0;
		podiumProps.state.totalDamageDealt = 400;
		render(BossBattlePlay, { props: podiumProps });
		await expect.element(page.getByTestId('boss-battle.podium')).toBeInTheDocument();
		await expect.element(page.getByText(/All 3 Bosses defeated!/i)).toBeInTheDocument();
	});

	it('exposes distinct attack styles, boss stages, and rotating active heroes', async () => {
		const cases: Array<{
			label: string;
			bossStageIndex: number;
			expectedStage: string;
			activeTeamIndex: number;
			expectedHero: string;
			bossEnraged: boolean;
			phase: ReturnType<typeof makeBaseProps>['state']['phase'];
			expectedStyle: string;
		}> = [
			{
				label: 'POWER STRIKE! -100 HP',
				bossStageIndex: 0,
				expectedStage: 'cinderjaw',
				activeTeamIndex: 0,
				expectedHero: 'aegis',
				bossEnraged: false,
				phase: {
					kind: 'action_resolve',
					actingTeamIndex: 0,
					moveId: 'strike',
					damageDealt: 100,
					pointsAwarded: 100,
					isCrit: false,
					isGlancing: false,
					shieldRestored: 0,
					wardGranted: false,
					triggeredEnrage: false,
					bossDefeated: false,
					consumedQuestion: true,
					label: 'POWER STRIKE! -100 HP'
				},
				expectedStyle: 'strike'
			},
			{
				label: 'CRITICAL HIT! -220 HP',
				bossStageIndex: 1,
				expectedStage: 'glacius',
				activeTeamIndex: 1,
				expectedHero: 'lyra',
				bossEnraged: false,
				phase: {
					kind: 'action_resolve',
					actingTeamIndex: 1,
					moveId: 'crit',
					damageDealt: 220,
					pointsAwarded: 220,
					isCrit: true,
					isGlancing: false,
					shieldRestored: 0,
					wardGranted: false,
					triggeredEnrage: false,
					bossDefeated: false,
					consumedQuestion: true,
					label: 'CRITICAL HIT! -220 HP'
				},
				expectedStyle: 'crit-hit'
			},
			{
				label: 'GLANCING BLOW! -40 HP',
				bossStageIndex: 1,
				expectedStage: 'glacius',
				activeTeamIndex: 2,
				expectedHero: 'freya',
				bossEnraged: false,
				phase: {
					kind: 'action_resolve',
					actingTeamIndex: 2,
					moveId: 'crit',
					damageDealt: 40,
					pointsAwarded: 40,
					isCrit: false,
					isGlancing: true,
					shieldRestored: 0,
					wardGranted: false,
					triggeredEnrage: false,
					bossDefeated: false,
					consumedQuestion: true,
					label: 'GLANCING BLOW! -40 HP'
				},
				expectedStyle: 'crit-glance'
			},
			{
				label: 'AEGIS WARD! -60 HP +1 Shield',
				bossStageIndex: 0,
				expectedStage: 'cinderjaw',
				activeTeamIndex: 0,
				expectedHero: 'aegis',
				bossEnraged: false,
				phase: {
					kind: 'action_resolve',
					actingTeamIndex: 0,
					moveId: 'shield',
					damageDealt: 60,
					pointsAwarded: 60,
					isCrit: false,
					isGlancing: false,
					shieldRestored: 1,
					wardGranted: true,
					triggeredEnrage: false,
					bossDefeated: false,
					consumedQuestion: true,
					label: 'AEGIS WARD! -60 HP +1 Shield'
				},
				expectedStyle: 'shield'
			},
			{
				label: 'MAGMA CRUSH! -25 pts',
				bossStageIndex: 0,
				expectedStage: 'cinderjaw',
				activeTeamIndex: 0,
				expectedHero: 'aegis',
				bossEnraged: false,
				phase: {
					kind: 'boss_turn',
					targetTeamIndex: 0,
					blockedByWard: false,
					shieldDamage: 1,
					teamPenalty: 25,
					partyDefeated: false,
					bossAttackKind: 'crush_charge',
					consumedQuestion: true,
					label: 'MAGMA CRUSH! -25 pts'
				},
				expectedStyle: 'boss-crush-charge'
			},
			{
				label: 'ICICLE BARRAGE! -25 pts',
				bossStageIndex: 1,
				expectedStage: 'glacius',
				activeTeamIndex: 1,
				expectedHero: 'lyra',
				bossEnraged: false,
				phase: {
					kind: 'boss_turn',
					targetTeamIndex: 1,
					blockedByWard: false,
					shieldDamage: 1,
					teamPenalty: 25,
					partyDefeated: false,
					bossAttackKind: 'meteor_rain',
					consumedQuestion: true,
					label: 'ICICLE BARRAGE! -25 pts'
				},
				expectedStyle: 'boss-meteor-rain'
			},
			{
				label: 'DARKSTAR BEAM! -50 pts',
				bossStageIndex: 2,
				expectedStage: 'malakor',
				activeTeamIndex: 2,
				expectedHero: 'freya',
				bossEnraged: true,
				phase: {
					kind: 'boss_turn',
					targetTeamIndex: 2,
					blockedByWard: false,
					shieldDamage: 2,
					teamPenalty: 50,
					partyDefeated: false,
					bossAttackKind: 'energy_beam',
					consumedQuestion: true,
					label: 'DARKSTAR BEAM! -50 pts'
				},
				expectedStyle: 'boss-energy-beam'
			},
			{
				label: 'AEGIS WARD BLOCKED DARKSTAR BEAM!',
				bossStageIndex: 2,
				expectedStage: 'malakor',
				activeTeamIndex: 1,
				expectedHero: 'lyra',
				bossEnraged: true,
				phase: {
					kind: 'boss_turn',
					targetTeamIndex: 1,
					blockedByWard: true,
					shieldDamage: 0,
					teamPenalty: 0,
					partyDefeated: false,
					bossAttackKind: 'energy_beam',
					consumedQuestion: true,
					label: 'AEGIS WARD BLOCKED DARKSTAR BEAM!'
				},
				expectedStyle: 'boss-ward-block'
			}
		];

		for (const item of cases) {
			const props = makeBaseProps();
			props.state.bossStageIndex = item.bossStageIndex;
			props.state.activeTeamIndex = item.activeTeamIndex;
			props.state.bossEnraged = item.bossEnraged;
			props.state.phase = item.phase;
			const view = render(BossBattlePlay, { props });
			const arena = page.getByTestId('boss-battle.arena');
			await expect.element(arena).toHaveAttribute('data-attack-style', item.expectedStyle);
			await expect.element(arena).toHaveAttribute('data-boss-stage', item.expectedStage);
			await expect.element(arena).toHaveAttribute('data-active-hero', item.expectedHero);
			await expect
				.element(page.getByTestId('boss-battle.outcome-bar').getByText(item.label))
				.toBeInTheDocument();
			view.unmount();
		}
	});

	it('displays Aegis Ward badge and scoreboard pill only for the team that cast it', async () => {
		const ownTurnProps = makeBaseProps();
		ownTurnProps.state.wardActive = true;
		ownTurnProps.state.wardTeamIds = ['t1'];
		ownTurnProps.state.activeTeamIndex = 0;
		const view = render(BossBattlePlay, { props: ownTurnProps });
		await expect.element(page.getByTestId('boss-battle.ward-badge')).toBeInTheDocument();
		await expect.element(page.getByTestId('boss-battle.team-ward-0')).toBeInTheDocument();
		await expect.element(page.getByTestId('boss-battle.team-ward-1')).not.toBeInTheDocument();
		view.unmount();

		const otherTurnProps = makeBaseProps();
		otherTurnProps.state.wardActive = true;
		otherTurnProps.state.wardTeamIds = ['t1'];
		otherTurnProps.state.activeTeamIndex = 1;
		render(BossBattlePlay, { props: otherTurnProps });
		await expect.element(page.getByTestId('boss-battle.ward-badge')).not.toBeInTheDocument();
		await expect.element(page.getByTestId('boss-battle.team-ward-0')).toBeInTheDocument();
		await expect.element(page.getByTestId('boss-battle.team-ward-1')).not.toBeInTheDocument();
	});

	it('renders pixel hero badges instead of Brawl Stars mascots for 4th and 5th place podium teams', async () => {
		const fiveTeams: TeamSetup[] = [
			{ id: 't1', name: 'Arcane Knights', mascotId: 'aegis', color: '#2563eb' },
			{ id: 't2', name: 'Starlight Mages', mascotId: 'lyra', color: '#7c3aed' },
			{ id: 't3', name: 'Solar Valkyries', mascotId: 'freya', color: '#dc2626' },
			{ id: 't4', name: 'Verdant Rangers', mascotId: 'kael', color: '#16a34a' },
			{ id: 't5', name: 'Shadow Shinobi', mascotId: 'ren', color: '#0891b2' }
		];
		const config = {
			...DEFAULT_BOSS_BATTLE_CONFIG,
			difficulty: 'quick' as const,
			shieldMax: 5 as const
		};
		const state = createBossBattleState(QUESTIONS, fiveTeams, config, () => 0);
		state.teams = state.teams.map((team, idx) => ({ ...team, score: (5 - idx) * 100 }));
		state.phase = { kind: 'podium', outcome: 'boss_defeated' };
		state.bossHp = 0;

		render(BossBattlePlay, {
			props: {
				title: 'G8 Boss Raid',
				config,
				state,
				imageUrls: {},
				onAction: vi.fn(),
				onSubmitMc: vi.fn(),
				onRevealOpen: vi.fn(),
				onJudgeOpen: vi.fn(),
				onResolveWrong: vi.fn(),
				onOverride: vi.fn(),
				onPlayAgain: vi.fn(),
				onExit: vi.fn()
			}
		});

		const podium = page.getByTestId('boss-battle.podium');
		await expect.element(podium).toBeInTheDocument();
		for (const team of fiveTeams) {
			await expect.element(podium.getByText(team.name)).toBeInTheDocument();
		}

		const srcs = Array.from(podium.element().querySelectorAll('img')).map(
			(img) => img.getAttribute('src') ?? ''
		);
		for (const src of srcs) {
			expect(src).not.toContain('/brawl-arena/mascots/');
		}
		for (const filename of [
			'hero-master.webp',
			'hero-lyra-master.webp',
			'hero-freya-master.webp',
			'hero-kael-master.webp',
			'hero-ren-master.webp'
		]) {
			expect(srcs.some((src) => src.includes(filename))).toBe(true);
		}
	});
});
