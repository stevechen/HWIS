import { describe, expect, it } from 'vite-plus/test';
import {
	applyBossBattleTeacherOverride,
	BOSS_BATTLE_HERO_IDS,
	BOSS_BATTLE_STAGES,
	computeBossMaxHp,
	computeBossStageHps,
	computeComboMultiplier,
	createBossBattleState,
	DEFAULT_BOSS_BATTLE_CONFIG,
	getTeamWardIds,
	hasTeamWard,
	judgeBossBattleOpenAnswer,
	playBossBattleAction,
	previewMoveDamage,
	resolveBossBattleHeroId,
	resolveBossBattleWrongAnswer,
	revealBossBattleOpenAnswer,
	submitBossBattleMcAnswer,
	validateBossBattleConfig
} from './boss_battle';
import type { BossBattleConfig, QuestionSnapshot, TeamSetup } from './types';

const TEAMS: TeamSetup[] = [
	{ id: 't1', name: 'Red Sharks', mascotId: 'aegis', color: '#2563eb' },
	{ id: 't2', name: 'Starlight Squad', mascotId: 'lyra', color: '#7c3aed' }
];

const MC_Q: QuestionSnapshot = {
	kind: 'multiple_choice',
	prompt: 'Pick A',
	options: ['Right', 'Wrong'],
	correctIndices: [0],
	keepOptionOrder: true
};

const OPEN_Q: QuestionSnapshot = {
	kind: 'open_prompt',
	prompt: 'Define brave.',
	modelAnswer: 'Showing courage.'
};

function makeConfig(overrides: Partial<BossBattleConfig> = {}): BossBattleConfig {
	return { ...DEFAULT_BOSS_BATTLE_CONFIG, ...overrides };
}

describe('Boss Battle config & formulas', () => {
	it('validates config boundaries', () => {
		expect(validateBossBattleConfig(DEFAULT_BOSS_BATTLE_CONFIG)).toBeNull();
		expect(validateBossBattleConfig(makeConfig({ defaultTeamCount: 1 }))).toMatch(/Team count/i);
		expect(validateBossBattleConfig(makeConfig({ defaultTeamCount: 17 }))).toMatch(/Team count/i);
		expect(validateBossBattleConfig(makeConfig({ timerSec: 45 as 30 }))).toMatch(/Timer/i);
	});

	it('scales Boss HP to deck length and splits cleanly into 3 escalating stages', () => {
		expect(computeBossMaxHp('quick', 4, false)).toBe(400);
		expect(computeBossStageHps(400)).toEqual([100, 150, 150]);
		expect(computeBossStageHps(800)).toEqual([200, 300, 300]);
		expect(computeBossStageHps(1200)).toEqual([300, 400, 500]);
		expect(computeBossStageHps(1600)).toEqual([400, 550, 650]);
	});

	it('resolves valid Boss Battle hero IDs and falls back round-robin for legacy mascots', () => {
		expect(BOSS_BATTLE_HERO_IDS).toEqual(['aegis', 'lyra', 'kael', 'freya', 'ren', 'sora']);
		expect(resolveBossBattleHeroId('freya', 0)).toBe('freya');
		expect(resolveBossBattleHeroId('blaze', 1)).toBe('lyra');
		expect(resolveBossBattleHeroId(undefined, 7)).toBe('lyra');
	});

	it('caps combo multiplier at 1.75x and applies 1.25x enrage damage', () => {
		expect(computeComboMultiplier(0)).toBe(1);
		expect(computeComboMultiplier(1)).toBe(1);
		expect(computeComboMultiplier(2)).toBe(1.15);
		expect(computeComboMultiplier(6)).toBe(1.75);
		expect(computeComboMultiplier(20)).toBe(1.75);
		expect(previewMoveDamage('strike', 1, false).expected).toBe(100);
		expect(previewMoveDamage('strike', 1, true).expected).toBe(125);
		expect(previewMoveDamage('crit', 1, false)).toEqual({ min: 45, max: 180, expected: 133 });
	});
});

describe('Boss Battle 3-stage gauntlet state machine', () => {
	it('progresses Cinderjaw -> Glacius -> Malakor with +1 shield bonus and Undo rollback across stages', () => {
		const config = makeConfig({
			difficulty: 'quick',
			shieldMax: 5,
			enrageEnabled: true,
			recycleQuestions: true
		});
		let state = createBossBattleState([MC_Q, MC_Q, MC_Q, MC_Q], TEAMS, config, () => 0);
		expect(state.bossStageIndex).toBe(0);
		expect(state.bossStageCount).toBe(3);
		expect(state.bossStageMaxHps).toEqual([200, 300, 300]);
		expect(state.bossMaxHp).toBe(200);
		expect(state.bossHp).toBe(200);

		// Stage 1: strike 100 -> 100 (triggers Enrage below/at 50%)
		state = playBossBattleAction(state, { kind: 'ask_question' }, config, () => 0);
		state = submitBossBattleMcAnswer(state, 0);
		state = playBossBattleAction(state, { kind: 'choose_move', moveId: 'strike' }, config, () => 0);
		expect(state.bossHp).toBe(100);
		expect(state.bossEnraged).toBe(true);
		state = playBossBattleAction(state, { kind: 'continue_after_resolve' }, config);

		// Stage 1 cleared! (damage 144 clears 100 HP)
		state.partyShield = 3;
		state = playBossBattleAction(state, { kind: 'ask_question' }, config, () => 0);
		state = submitBossBattleMcAnswer(state, 0);
		state = playBossBattleAction(state, { kind: 'choose_move', moveId: 'strike' }, config, () => 0);
		expect(state.phase.kind === 'action_resolve' && state.phase.stageCleared).toBe(true);
		expect(state.phase.kind === 'action_resolve' && state.phase.bossDefeated).toBe(false);
		expect(state.phase.kind === 'action_resolve' && state.phase.nextBossStageIndex).toBe(1);
		state = playBossBattleAction(state, { kind: 'continue_after_resolve' }, config);

		// Stage 2 (Glacius) entered with +1 shield bonus & reset Enrage
		expect(state.bossStageIndex).toBe(1);
		expect(state.bossHp).toBe(300);
		expect(state.bossMaxHp).toBe(300);
		expect(state.bossEnraged).toBe(false);
		expect(state.partyShield).toBe(4);
		expect(BOSS_BATTLE_STAGES[state.bossStageIndex ?? 0].id).toBe('glacius');

		// Undo rolls cleanly back to Stage 1 before the clearing move
		state = applyBossBattleTeacherOverride(state, { kind: 'undo' });
		expect(state.bossStageIndex).toBe(0);
		expect(state.bossMaxHp).toBe(200);
		expect(state.bossHp).toBe(100);

		// Clear Stage 1 again -> Stage 2 -> clear Stage 2 -> Stage 3 (Malakor) -> final victory!
		state = playBossBattleAction(state, { kind: 'choose_move', moveId: 'strike' }, config, () => 0);
		state = playBossBattleAction(state, { kind: 'continue_after_resolve' }, config);
		expect(state.bossStageIndex).toBe(1);

		state = playBossBattleAction(state, { kind: 'ask_question' }, config, () => 0);
		state = submitBossBattleMcAnswer(state, 0);
		state = playBossBattleAction(state, { kind: 'choose_move', moveId: 'crit' }, config, () => 0.1);
		state = playBossBattleAction(state, { kind: 'continue_after_resolve' }, config);
		// Second strike finishes Glacius (300 - 234 = 66 remaining)
		state = playBossBattleAction(state, { kind: 'ask_question' }, config, () => 0);
		state = submitBossBattleMcAnswer(state, 0);
		state = playBossBattleAction(state, { kind: 'choose_move', moveId: 'strike' }, config, () => 0);
		state = playBossBattleAction(state, { kind: 'continue_after_resolve' }, config);
		expect(state.bossStageIndex).toBe(2);
		expect(BOSS_BATTLE_STAGES[state.bossStageIndex ?? 0].id).toBe('malakor');
		expect(state.bossMaxHp).toBe(300);

		state = playBossBattleAction(state, { kind: 'ask_question' }, config, () => 0);
		state = submitBossBattleMcAnswer(state, 0);
		state = playBossBattleAction(state, { kind: 'choose_move', moveId: 'crit' }, config, () => 0.1);
		state = playBossBattleAction(state, { kind: 'continue_after_resolve' }, config);
		state = playBossBattleAction(state, { kind: 'ask_question' }, config, () => 0);
		state = submitBossBattleMcAnswer(state, 0);
		state = playBossBattleAction(state, { kind: 'choose_move', moveId: 'crit' }, config, () => 0.1);
		expect(state.phase.kind === 'action_resolve' && state.phase.bossDefeated).toBe(true);
		state = playBossBattleAction(state, { kind: 'continue_after_resolve' }, config);
		expect(state.phase).toEqual({ kind: 'podium', outcome: 'boss_defeated' });
	});

	it('rotates deterministically across crush_charge, meteor_rain, and energy_beam boss attacks', () => {
		const config = makeConfig({ shieldMax: 7, enrageEnabled: false, recycleQuestions: true });
		let state = createBossBattleState([MC_Q], TEAMS, config, () => 0);

		const seen: string[] = [];
		for (let i = 0; i < 3; i += 1) {
			state = playBossBattleAction(state, { kind: 'ask_question' }, config);
			state = submitBossBattleMcAnswer(state, 1);
			state = resolveBossBattleWrongAnswer(state, { kind: 'end_turn' }, config);
			if (state.phase.kind === 'boss_turn' && state.phase.bossAttackKind) {
				seen.push(state.phase.bossAttackKind);
			}
			state = playBossBattleAction(state, { kind: 'continue_after_resolve' }, config);
		}
		expect(seen).toEqual(['crush_charge', 'meteor_rain', 'energy_beam']);
	});

	it('supports open-prompt reveal/judge, per-team Aegis Ward block, undo, and shield-break defeat', () => {
		const config = makeConfig({ shieldMax: 3, enrageEnabled: true, recycleQuestions: true });
		let state = createBossBattleState([OPEN_Q, MC_Q], TEAMS, config, () => 0);
		state.questions = [OPEN_Q, MC_Q];

		// Team 0 (t1) casts Aegis Ward — ONLY Team 0 is protected
		state = playBossBattleAction(state, { kind: 'ask_question' }, config);
		state = revealBossBattleOpenAnswer(state);
		expect(state.phase.kind === 'question' && state.phase.answerRevealed).toBe(true);
		state = judgeBossBattleOpenAnswer(state, true);
		state = playBossBattleAction(state, { kind: 'choose_move', moveId: 'shield' }, config);
		expect(state.wardActive).toBe(true);
		expect(state.wardTeamIds).toEqual(['t1']);
		expect(hasTeamWard(state, 0)).toBe(true);
		expect(hasTeamWard(state, 1)).toBe(false);
		expect(state.teams[0].score).toBe(160);
		state = playBossBattleAction(state, { kind: 'continue_after_resolve' }, config);

		// Team 1 (t2, unwarded) misses -> takes the hit; Team 0 STILL keeps its ward!
		expect(state.activeTeamIndex).toBe(1);
		state = playBossBattleAction(state, { kind: 'ask_question' }, config);
		state = submitBossBattleMcAnswer(state, 1);
		expect(
			resolveBossBattleWrongAnswer(state, { kind: 'steal', teamIndex: 1 }, config).phase.kind
		).toBe('question');
		state = resolveBossBattleWrongAnswer(state, { kind: 'end_turn' }, config);
		expect(state.phase.kind === 'boss_turn' && state.phase.blockedByWard).toBe(false);
		expect(state.partyShield).toBe(2);
		expect(state.combo).toBe(0);
		expect(getTeamWardIds(state)).toEqual(['t1']);
		expect(state.wardActive).toBe(true);
		state = playBossBattleAction(state, { kind: 'continue_after_resolve' }, config);

		// Team 0 (t1, warded) misses -> Team 0's ward blocks the hit & is consumed!
		expect(state.questionIndex).toBe(0);
		expect(state.activeTeamIndex).toBe(0);
		state = playBossBattleAction(state, { kind: 'ask_question' }, config);
		state = judgeBossBattleOpenAnswer(state, false);
		state = resolveBossBattleWrongAnswer(state, { kind: 'end_turn' }, config);
		expect(state.phase.kind === 'boss_turn' && state.phase.blockedByWard).toBe(true);
		expect(state.wardTeamIds).toEqual([]);
		expect(state.wardActive).toBe(false);
		expect(state.partyShield).toBe(2);

		// Undo restores Team 0's ward cleanly
		state = applyBossBattleTeacherOverride(state, { kind: 'undo' });
		expect(state.wardTeamIds).toEqual(['t1']);
		expect(state.wardActive).toBe(true);

		// Consume ward again, then unwarded hit drops shield to 0 -> party_defeated
		state = resolveBossBattleWrongAnswer(state, { kind: 'end_turn' }, config);
		state = playBossBattleAction(state, { kind: 'continue_after_resolve' }, config);
		state.partyShield = 1;
		state = playBossBattleAction(state, { kind: 'ask_question' }, config);
		state = submitBossBattleMcAnswer(state, 1);
		state = resolveBossBattleWrongAnswer(state, { kind: 'end_turn' }, config);
		expect(state.partyShield).toBe(0);
		expect(state.phase.kind === 'boss_turn' && state.phase.partyDefeated).toBe(true);
		expect(state.combo).toBe(0);
		state = playBossBattleAction(state, { kind: 'continue_after_resolve' }, config);
		expect(state.phase).toEqual({ kind: 'podium', outcome: 'party_defeated' });
	});

	it('supports undo, score override, and early finish', () => {
		const config = makeConfig({ difficulty: 'quick' });
		let state = createBossBattleState([MC_Q], TEAMS, config, () => 0);
		state = applyBossBattleTeacherOverride(state, {
			kind: 'adjust_score',
			teamIndex: 0,
			delta: 50
		});
		expect(state.teams[0].score).toBe(50);
		state = applyBossBattleTeacherOverride(state, { kind: 'undo' });
		expect(state.teams[0].score).toBe(0);

		state = playBossBattleAction(state, { kind: 'ask_question' }, config);
		state = submitBossBattleMcAnswer(state, 0);
		state = playBossBattleAction(state, { kind: 'choose_move', moveId: 'strike' }, config);
		state = playBossBattleAction(state, { kind: 'continue_after_resolve' }, config);
		expect(state.phase).toEqual({ kind: 'podium', outcome: 'deck_completed' });

		let ended = createBossBattleState([MC_Q], TEAMS, config, () => 0);
		ended = applyBossBattleTeacherOverride(ended, { kind: 'finish_game' });
		expect(ended.phase).toEqual({ kind: 'podium', outcome: 'teacher_ended' });
	});
});
