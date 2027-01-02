import { type MutationCtx, type QueryCtx } from '../_generated/server';
import { v } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import {
	assertCanReadSet,
	attachMediaRefs,
	canReadSet,
	releaseMediaRefsAndSweep,
	type GameAccess,
	gameMutation,
	gameQuery
} from './_auth';
import {
	bossBattleActionValidator,
	gameConfigValidator,
	gameTemplateIdValidator,
	roadRunnerActionValidator,
	teamSetupValidator,
	teamRosterValidator
} from './_validators';
import { isEslAdmin } from '../shared/authorization';
import { isValidEslDate } from '../shared/esl_dates';
import { resolveSemesterForDate } from '../shared/esl_classroom';
import { resolveRosterStudentCharacters } from '../shared/esl_classroom_characters';
import {
	createInitialGameState,
	filterCompatibleQuestions,
	getGameTemplate,
	validateGameConfig
} from '../shared/games/registry';
import {
	applyTeacherOverride,
	computePodiumStandings,
	judgeOpenAnswer,
	MAX_TEAMS,
	MIN_TEAMS,
	playMiniGameStep,
	resolveWrongAnswer,
	revealOpenAnswer,
	selectTile,
	submitMcAnswer,
	type BrawlMiniGameStepAction
} from '../shared/games/brawl_arena';
import {
	applyRoadRunnerTeacherOverride,
	judgeRoadRunnerOpenAnswer,
	playRoadRunnerAction,
	resolveRoadRunnerWrongAnswer,
	revealRoadRunnerOpenAnswer,
	submitRoadRunnerMcAnswer
} from '../shared/games/road_runner';
import {
	applyBossBattleTeacherOverride,
	judgeBossBattleOpenAnswer,
	playBossBattleAction,
	resolveBossBattleWrongAnswer,
	revealBossBattleOpenAnswer,
	submitBossBattleMcAnswer
} from '../shared/games/boss_battle';
import {
	isBossBattleConfig,
	isBossBattleState,
	isBrawlArenaConfig,
	isBrawlArenaState,
	isRoadRunnerConfig,
	isRoadRunnerState,
	type GameState,
	type QuestionSnapshot
} from '../shared/games/types';

async function assertSessionOwner(
	ctx: QueryCtx | MutationCtx,
	access: GameAccess,
	sessionId: Id<'game_sessions'>
): Promise<Doc<'game_sessions'>> {
	const session = await ctx.db.get(sessionId);
	if (
		!session ||
		session.department !== access.department ||
		session.ownerId !== access.viewer._id
	) {
		throw new Error('Game session not found.');
	}
	return session;
}

async function patchSessionState(
	ctx: MutationCtx,
	sessionId: Id<'game_sessions'>,
	nextState: GameState
): Promise<void> {
	await ctx.db.patch(sessionId, {
		state: nextState,
		status: nextState.phase.kind === 'podium' ? 'finished' : 'active',
		updatedAt: Date.now()
	});
}

async function collectSnapshotsFromSets(
	ctx: MutationCtx,
	access: GameAccess,
	setIds: readonly Id<'game_sets'>[],
	requireAllReadable: boolean
): Promise<{
	snapshots: QuestionSnapshot[];
	storageIds: Id<'_storage'>[];
	firstSetTitle?: string;
	firstE2eTag?: string;
}> {
	const snapshots: QuestionSnapshot[] = [];
	const storageIds: Id<'_storage'>[] = [];
	let firstSetTitle: string | undefined;
	let firstE2eTag: string | undefined;

	for (const setId of setIds) {
		const set = requireAllReadable
			? await assertCanReadSet(ctx, access, setId)
			: await ctx.db.get(setId);
		if (!set || !canReadSet(access, set)) continue;
		if (firstSetTitle === undefined) firstSetTitle = set.title;
		if (firstE2eTag === undefined && set.e2eTag) firstE2eTag = set.e2eTag;

		const rows = await ctx.db
			.query('game_questions')
			.withIndex('by_setId_order', (q) => q.eq('setId', set._id))
			.collect();

		for (const row of rows) {
			if (row.imageStorageId) storageIds.push(row.imageStorageId);
			snapshots.push({
				sourceQuestionId: row._id,
				kind: row.kind,
				prompt: row.prompt,
				...(row.options !== undefined ? { options: [...row.options] } : {}),
				...(row.correctIndices !== undefined ? { correctIndices: [...row.correctIndices] } : {}),
				...(row.keepOptionOrder !== undefined ? { keepOptionOrder: row.keepOptionOrder } : {}),
				...(row.modelAnswer !== undefined ? { modelAnswer: row.modelAnswer } : {}),
				...(row.imageStorageId !== undefined ? { imageStorageId: row.imageStorageId } : {}),
				...(row.timeLimitSec !== undefined ? { timeLimitSec: row.timeLimitSec } : {})
			});
		}
	}

	return { snapshots, storageIds, firstSetTitle, firstE2eTag };
}

async function attachUsedSessionMediaRefs(
	ctx: MutationCtx,
	state: GameState,
	candidateStorageIds: readonly Id<'_storage'>[],
	sessionId: Id<'game_sessions'>,
	e2eTag?: string
): Promise<void> {
	const questions =
		isRoadRunnerState(state) || isBossBattleState(state)
			? state.questions
			: state.tiles.map((tile) => tile.question);
	const usedStorageIds = new Set<string>();
	for (const question of questions) {
		if (question.imageStorageId) usedStorageIds.add(question.imageStorageId);
	}
	const typedUsed = candidateStorageIds.filter((id) => usedStorageIds.has(id));
	if (typedUsed.length > 0) {
		await attachMediaRefs(ctx, typedUsed, 'session', sessionId, e2eTag);
	}
}

export const listMySessions = gameQuery({
	args: {},
	handler: async (ctx) => {
		const access = ctx.gameAccess;
		const rows = await ctx.db
			.query('game_sessions')
			.withIndex('by_department_owner_updatedAt', (q) =>
				q.eq('department', access.department).eq('ownerId', access.viewer._id)
			)
			.order('desc')
			.take(20);

		return rows.map((session) => {
			let totalTiles: number;
			let tilesRemaining: number;
			let roadRunnerFields: { trapsTriggered: number; trapLimit: number } | undefined;
			let bossBattleFields:
				| { bossHp: number; bossMaxHp: number; bossStageIndex: number; bossStageCount: number }
				| undefined;
			if (isBossBattleState(session.state)) {
				totalTiles = session.state.questions.length;
				tilesRemaining =
					session.state.questionIndex >= session.state.questions.length &&
					isBossBattleConfig(session.config) &&
					session.config.recycleQuestions
						? session.state.questions.length
						: Math.max(0, session.state.questions.length - session.state.questionIndex);
				bossBattleFields = {
					bossHp: session.state.bossHp,
					bossMaxHp: session.state.bossMaxHp,
					bossStageIndex: session.state.bossStageIndex ?? 0,
					bossStageCount: session.state.bossStageCount ?? 1
				};
			} else if (isRoadRunnerState(session.state)) {
				totalTiles = session.state.questions.length;
				tilesRemaining =
					session.state.questionIndex >= session.state.questions.length &&
					isRoadRunnerConfig(session.config) &&
					session.config.recycleQuestions
						? session.state.questions.length
						: Math.max(0, session.state.questions.length - session.state.questionIndex);
				roadRunnerFields = {
					trapsTriggered: session.state.trapsTriggered,
					trapLimit: isRoadRunnerConfig(session.config) ? session.config.trapLimit : 0
				};
			} else {
				totalTiles = session.state.tiles.length;
				tilesRemaining = session.state.tiles.filter((t) => !t.used).length;
			}
			const standings = computePodiumStandings(session.state.teams);
			const leader = standings[0]?.team;
			return {
				_id: session._id,
				title: session.title,
				templateId: session.templateId,
				classLabel: session.classLabel,
				status: session.status,
				totalTiles,
				tilesRemaining,
				...roadRunnerFields,
				...bossBattleFields,
				teamCount: session.state.teams.length,
				leaderName: leader?.name,
				leaderScore: leader?.score ?? 0,
				createdAt: session.createdAt,
				updatedAt: session.updatedAt
			};
		});
	}
});

export const getSession = gameQuery({
	args: {
		sessionId: v.id('game_sessions')
	},
	handler: async (ctx, args) => {
		const access = ctx.gameAccess;
		const session = await assertSessionOwner(ctx, access, args.sessionId);

		// Media refs store typed `Id<'_storage'>` values so URL resolution avoids casts.
		const refs = await ctx.db
			.query('game_media_refs')
			.withIndex('by_ref', (q) => q.eq('refKind', 'session').eq('refId', session._id))
			.collect();
		const imageUrls: Record<string, string> = {};
		const seen = new Set<Id<'_storage'>>();
		for (const ref of refs) {
			if (seen.has(ref.storageId)) continue;
			seen.add(ref.storageId);
			const url = await ctx.storage.getUrl(ref.storageId);
			if (url) imageUrls[ref.storageId] = url;
		}

		let studentCharacters: Record<string, string> = {};
		if (session.teamRosters?.length) {
			const eslClassId = session.eslClassId;
			const settings = eslClassId
				? await ctx.db
						.query('esl_classroom_settings')
						.withIndex('by_classId', (q) => q.eq('classId', eslClassId))
						.first()
				: null;
			studentCharacters = resolveRosterStudentCharacters({
				studentIds: session.teamRosters.flatMap((r) => r.memberStudentIds),
				persisted: settings?.studentCharacters
			});
		}

		return {
			_id: session._id,
			title: session.title,
			templateId: session.templateId,
			presetId: session.presetId,
			sourceSetIds: session.sourceSetIds,
			eslClassId: session.eslClassId,
			classLabel: session.classLabel,
			status: session.status,
			config: session.config,
			state: session.state,
			teamRosters: session.teamRosters ?? null,
			studentCharacters,
			classroomAward: session.classroomAward ?? null,
			imageUrls,
			createdAt: session.createdAt,
			updatedAt: session.updatedAt
		};
	}
});

export const launchSession = gameMutation({
	args: {
		title: v.optional(v.string()),
		templateId: gameTemplateIdValidator,
		sourceSetIds: v.array(v.id('game_sets')),
		presetId: v.optional(v.id('game_presets')),
		eslClassId: v.optional(v.id('esl_classes')),
		config: gameConfigValidator,
		teams: v.array(teamSetupValidator),
		teamRosters: v.optional(v.array(teamRosterValidator)),
		e2eTag: v.optional(v.string())
	},
	handler: async (ctx, args) => {
		const access = ctx.gameAccess;
		const uniqueSetIds = [...new Set(args.sourceSetIds)];
		if (uniqueSetIds.length === 0) {
			throw new Error('Select at least one question set to launch.');
		}
		if (args.teams.length < MIN_TEAMS || args.teams.length > MAX_TEAMS) {
			throw new Error(`Configure between ${MIN_TEAMS} and ${MAX_TEAMS} teams.`);
		}
		if (
			args.teamRosters?.some(
				(roster) =>
					!args.teams.some((team) => team.id === roster.teamId) ||
					roster.memberStudentIds.length !== roster.memberNames.length
			)
		) {
			throw new Error(
				'Team rosters must match configured teams and have paired member IDs and names.'
			);
		}

		const sanitizedTeams = args.teams.map((t, idx) => ({
			id: t.id.trim() || `team-${idx + 1}`,
			name: t.name.trim() || `Team ${idx + 1}`,
			mascotId: t.mascotId.trim() || 'blaze',
			color: t.color.trim() || '#3b82f6'
		}));

		if (args.config.templateId !== args.templateId) {
			throw new Error('Config template must match the game template.');
		}
		const template = getGameTemplate(args.templateId);
		const configError = validateGameConfig(args.config);
		if (configError) throw new Error(configError);

		const { snapshots, storageIds, firstSetTitle, firstE2eTag } = await collectSnapshotsFromSets(
			ctx,
			access,
			uniqueSetIds,
			true
		);
		const compatible = filterCompatibleQuestions(template, snapshots);
		if (compatible.length === 0) {
			throw new Error('Selected sets contain no compatible questions for this game template.');
		}

		let classLabel: string | undefined;
		if (args.eslClassId) {
			const eslClass = await ctx.db.get(args.eslClassId);
			if (eslClass) classLabel = eslClass.name;
		}

		const title = (args.title?.trim() || firstSetTitle || 'Review Game').slice(0, 120);
		const e2eTag = args.e2eTag ?? firstE2eTag;
		const initialState = createInitialGameState(compatible, sanitizedTeams, args.config);
		const now = Date.now();

		const sessionId = await ctx.db.insert('game_sessions', {
			department: access.department,
			ownerId: access.viewer._id,
			...(args.presetId ? { presetId: args.presetId } : {}),
			sourceSetIds: uniqueSetIds,
			title,
			...(args.eslClassId ? { eslClassId: args.eslClassId } : {}),
			...(classLabel ? { classLabel } : {}),
			templateId: args.templateId,
			status: 'active',
			config: args.config,
			state: initialState,
			...(args.teamRosters ? { teamRosters: args.teamRosters } : {}),
			createdAt: now,
			updatedAt: now,
			...(e2eTag ? { e2eTag } : {})
		});

		await attachUsedSessionMediaRefs(ctx, initialState, storageIds, sessionId, e2eTag);

		return sessionId;
	}
});

export const selectTileMutation = gameMutation({
	args: {
		sessionId: v.id('game_sessions'),
		tileIndex: v.number()
	},
	handler: async (ctx, args) => {
		const access = ctx.gameAccess;
		const session = await assertSessionOwner(ctx, access, args.sessionId);
		if (!isBrawlArenaState(session.state) || !isBrawlArenaConfig(session.config)) {
			throw new Error('This action is only available for Brawl Arena sessions.');
		}
		const nextState = selectTile(session.state, args.tileIndex);
		await patchSessionState(ctx, session._id, nextState);
	}
});

export const submitMcAnswerMutation = gameMutation({
	args: {
		sessionId: v.id('game_sessions'),
		optionIndex: v.number()
	},
	handler: async (ctx, args) => {
		const access = ctx.gameAccess;
		const session = await assertSessionOwner(ctx, access, args.sessionId);
		let nextState: GameState;
		if (isBossBattleState(session.state) && isBossBattleConfig(session.config)) {
			nextState = submitBossBattleMcAnswer(session.state, args.optionIndex);
		} else if (isRoadRunnerState(session.state) && isRoadRunnerConfig(session.config)) {
			nextState = submitRoadRunnerMcAnswer(session.state, args.optionIndex);
		} else if (isBrawlArenaState(session.state) && isBrawlArenaConfig(session.config)) {
			nextState = submitMcAnswer(session.state, args.optionIndex, session.config);
		} else {
			throw new Error('Session template configuration is invalid.');
		}
		await patchSessionState(ctx, session._id, nextState);
	}
});

export const revealOpenAnswerMutation = gameMutation({
	args: {
		sessionId: v.id('game_sessions')
	},
	handler: async (ctx, args) => {
		const access = ctx.gameAccess;
		const session = await assertSessionOwner(ctx, access, args.sessionId);
		let nextState: GameState;
		if (isBossBattleState(session.state) && isBossBattleConfig(session.config)) {
			nextState = revealBossBattleOpenAnswer(session.state);
		} else if (isRoadRunnerState(session.state) && isRoadRunnerConfig(session.config)) {
			nextState = revealRoadRunnerOpenAnswer(session.state);
		} else if (isBrawlArenaState(session.state) && isBrawlArenaConfig(session.config)) {
			nextState = revealOpenAnswer(session.state);
		} else {
			throw new Error('Session template configuration is invalid.');
		}
		await patchSessionState(ctx, session._id, nextState);
	}
});

export const judgeOpenAnswerMutation = gameMutation({
	args: {
		sessionId: v.id('game_sessions'),
		correct: v.boolean()
	},
	handler: async (ctx, args) => {
		const access = ctx.gameAccess;
		const session = await assertSessionOwner(ctx, access, args.sessionId);
		let nextState: GameState;
		if (isBossBattleState(session.state) && isBossBattleConfig(session.config)) {
			nextState = judgeBossBattleOpenAnswer(session.state, args.correct);
		} else if (isRoadRunnerState(session.state) && isRoadRunnerConfig(session.config)) {
			nextState = judgeRoadRunnerOpenAnswer(session.state, args.correct);
		} else if (isBrawlArenaState(session.state) && isBrawlArenaConfig(session.config)) {
			nextState = judgeOpenAnswer(session.state, args.correct, session.config);
		} else {
			throw new Error('Session template configuration is invalid.');
		}
		await patchSessionState(ctx, session._id, nextState);
	}
});

export const resolveWrongAnswerMutation = gameMutation({
	args: {
		sessionId: v.id('game_sessions'),
		resolution: v.union(
			v.object({ kind: v.literal('end_turn') }),
			v.object({ kind: v.literal('steal'), teamIndex: v.number() })
		)
	},
	handler: async (ctx, args) => {
		const access = ctx.gameAccess;
		const session = await assertSessionOwner(ctx, access, args.sessionId);
		let nextState: GameState;
		if (isBossBattleState(session.state) && isBossBattleConfig(session.config)) {
			nextState = resolveBossBattleWrongAnswer(session.state, args.resolution, session.config);
		} else if (isRoadRunnerState(session.state) && isRoadRunnerConfig(session.config)) {
			nextState = resolveRoadRunnerWrongAnswer(session.state, args.resolution, session.config);
		} else if (isBrawlArenaState(session.state) && isBrawlArenaConfig(session.config)) {
			nextState = resolveWrongAnswer(session.state, args.resolution);
		} else {
			throw new Error('Session template configuration is invalid.');
		}
		await patchSessionState(ctx, session._id, nextState);
	}
});

const miniGameStepValidator = v.union(
	v.object({ kind: v.literal('pick_box'), boxIndex: v.number() }),
	v.object({ kind: v.literal('spin_wheel') }),
	v.object({ kind: v.literal('pick_mine_cell'), cellIndex: v.number() }),
	v.object({ kind: v.literal('kick_soccer'), directionIndex: v.number() }),
	v.object({ kind: v.literal('pick_bounty'), posterIndex: v.number() }),
	v.object({ kind: v.literal('cast_line'), spotIndex: v.number() }),
	v.object({ kind: v.literal('shoot_basketball'), shotIndex: v.number() }),
	v.object({ kind: v.literal('step_stone'), stoneIndex: v.number() }),
	v.object({ kind: v.literal('select_swap_target'), targetTeamIndex: v.number() }),
	v.object({ kind: v.literal('skip_swap') }),
	v.object({ kind: v.literal('continue') })
);

export const playMiniGameStepMutation = gameMutation({
	args: {
		sessionId: v.id('game_sessions'),
		action: miniGameStepValidator
	},
	handler: async (ctx, args) => {
		const access = ctx.gameAccess;
		const session = await assertSessionOwner(ctx, access, args.sessionId);
		if (!isBrawlArenaState(session.state) || !isBrawlArenaConfig(session.config)) {
			throw new Error('This action is only available for Brawl Arena sessions.');
		}
		const action: BrawlMiniGameStepAction = args.action;
		const nextState = playMiniGameStep(session.state, action);
		await patchSessionState(ctx, session._id, nextState);
	}
});

export const playRoadRunnerActionMutation = gameMutation({
	args: {
		sessionId: v.id('game_sessions'),
		action: roadRunnerActionValidator
	},
	handler: async (ctx, args) => {
		const access = ctx.gameAccess;
		const session = await assertSessionOwner(ctx, access, args.sessionId);
		if (!isRoadRunnerState(session.state) || !isRoadRunnerConfig(session.config)) {
			throw new Error('This action is only available for Road Runner sessions.');
		}
		const nextState = playRoadRunnerAction(session.state, args.action, session.config);
		await patchSessionState(ctx, session._id, nextState);
	}
});

export const playBossBattleActionMutation = gameMutation({
	args: {
		sessionId: v.id('game_sessions'),
		action: bossBattleActionValidator
	},
	handler: async (ctx, args) => {
		const access = ctx.gameAccess;
		const session = await assertSessionOwner(ctx, access, args.sessionId);
		if (!isBossBattleState(session.state) || !isBossBattleConfig(session.config)) {
			throw new Error('This action is only available for Boss Battle sessions.');
		}
		const nextState = playBossBattleAction(session.state, args.action, session.config);
		await patchSessionState(ctx, session._id, nextState);
	}
});

export const teacherOverrideMutation = gameMutation({
	args: {
		sessionId: v.id('game_sessions'),
		action: v.union(
			v.object({ kind: v.literal('set_active_team'), teamIndex: v.number() }),
			v.object({
				kind: v.literal('set_team_member_turn'),
				teamIndex: v.number(),
				memberIndex: v.number()
			}),
			v.object({ kind: v.literal('adjust_score'), teamIndex: v.number(), delta: v.number() }),
			v.object({ kind: v.literal('undo') }),
			v.object({ kind: v.literal('finish_game') })
		)
	},
	handler: async (ctx, args) => {
		const access = ctx.gameAccess;
		const session = await assertSessionOwner(ctx, access, args.sessionId);
		let nextState: GameState;
		if (isBossBattleState(session.state) && isBossBattleConfig(session.config)) {
			nextState = applyBossBattleTeacherOverride(session.state, args.action);
		} else if (isRoadRunnerState(session.state) && isRoadRunnerConfig(session.config)) {
			nextState = applyRoadRunnerTeacherOverride(session.state, args.action);
		} else if (isBrawlArenaState(session.state) && isBrawlArenaConfig(session.config)) {
			nextState = applyTeacherOverride(session.state, args.action);
		} else {
			throw new Error('Session template configuration is invalid.');
		}
		await patchSessionState(ctx, session._id, nextState);
	}
});

function cloneQuestionSnapshot(question: QuestionSnapshot): QuestionSnapshot {
	return {
		...question,
		...(question.options ? { options: [...question.options] } : {}),
		...(question.correctIndices ? { correctIndices: [...question.correctIndices] } : {})
	};
}

export const playAgain = gameMutation({
	args: {
		sessionId: v.id('game_sessions')
	},
	handler: async (ctx, args) => {
		const access = ctx.gameAccess;
		const session = await assertSessionOwner(ctx, access, args.sessionId);
		const template = getGameTemplate(session.templateId);

		// Re-draw from live source sets if still readable; otherwise reshuffle the existing snapshot.
		const live = await collectSnapshotsFromSets(ctx, access, session.sourceSetIds, false);
		const liveCompatible = filterCompatibleQuestions(template, live.snapshots);
		const snapshotPool =
			isRoadRunnerState(session.state) || isBossBattleState(session.state)
				? session.state.questions.map(cloneQuestionSnapshot)
				: session.state.tiles.map((tile) => cloneQuestionSnapshot(tile.question));
		const questionPool = liveCompatible.length > 0 ? liveCompatible : snapshotPool;

		const nextState = createInitialGameState(
			questionPool,
			session.state.teams.map((t) => ({
				id: t.id,
				name: t.name,
				mascotId: t.mascotId,
				color: t.color
			})),
			session.config
		);

		if (liveCompatible.length > 0) {
			await releaseMediaRefsAndSweep(ctx, 'session', session._id);
			await attachUsedSessionMediaRefs(
				ctx,
				nextState,
				live.storageIds,
				session._id,
				session.e2eTag
			);
		}

		await patchSessionState(ctx, session._id, nextState);
		await ctx.db.patch(session._id, {
			teamRosters: session.teamRosters,
			classroomAward: undefined
		});
		return session._id;
	}
});

export const listSessionsForClass = gameQuery({
	args: { eslClassId: v.id('esl_classes') },
	handler: async (ctx, args) => {
		const access = ctx.gameAccess;
		const sessions = await ctx.db
			.query('game_sessions')
			.withIndex('by_department_owner_updatedAt', (q) =>
				q.eq('department', access.department).eq('ownerId', access.viewer._id)
			)
			.order('desc')
			.take(100);
		return sessions
			.filter((s) => s.eslClassId === args.eslClassId)
			.sort((a, b) => b.updatedAt - a.updatedAt)
			.map((s) => ({
				_id: s._id,
				title: s.title,
				status: s.status,
				templateId: s.templateId,
				classLabel: s.classLabel,
				teamCount: s.state.teams.length,
				hasRosters: Boolean(s.teamRosters?.length),
				updatedAt: s.updatedAt
			}));
	}
});

export const awardClassroomWinners = gameMutation({
	args: {
		sessionId: v.id('game_sessions'),
		teamIds: v.array(v.string()),
		points: v.union(v.literal(1), v.literal(2)),
		date: v.string()
	},
	handler: async (ctx, args) => {
		const access = ctx.gameAccess;
		const session = await assertSessionOwner(ctx, access, args.sessionId);
		if (!session.eslClassId) throw new Error('Game session is not linked to a classroom.');
		const cls = await ctx.db.get(session.eslClassId);
		if (!cls || cls.status !== 'active') throw new Error('Class not found or archived.');
		if (cls.teacherId !== access.viewer._id && !isEslAdmin(access.viewer))
			throw new Error(
				'Forbidden: only the class teacher or an ESL admin can award classroom points.'
			);
		if (!isValidEslDate(args.date)) throw new Error('Date must be YYYY-MM-DD.');
		if (session.classroomAward !== undefined)
			throw new Error('Classroom points were already awarded for this game session.');
		if (!session.teamRosters?.length || args.teamIds.length === 0)
			throw new Error('Winning team rosters are required.');
		const winners = [
			...new Set(
				session.teamRosters
					.filter((r) => args.teamIds.includes(r.teamId))
					.flatMap((r) => r.memberStudentIds)
			)
		];
		if (!winners.length) throw new Error('No students found for the winning teams.');
		const cohort = await ctx.db.get(cls.cohortId);
		if (!cohort) throw new Error('Class cohort not found.');
		const semesters = await ctx.db
			.query('esl_semesters')
			.withIndex('by_year_term', (q) => q.eq('year', cohort.year))
			.take(20);
		const semester = resolveSemesterForDate(semesters, args.date);
		if (!semester) throw new Error('No semester found for this date.');
		const cohortStudents = await ctx.db
			.query('esl_students')
			.withIndex('by_cohortId', (q) => q.eq('cohortId', cohort._id))
			.take(1000);
		const schoolIds = new Map(
			cohortStudents.map((student) => [student._id, student.schoolStudentId])
		);
		const existing = await ctx.db
			.query('esl_classroom_sessions')
			.withIndex('by_class_date', (q) => q.eq('classId', cls._id).eq('date', args.date))
			.first();
		const entries = [...(existing?.entries ?? [])];
		for (const studentId of winners) {
			if (!schoolIds.has(studentId))
				throw new Error('A winning student does not belong to this class cohort.');
			const entry = entries.find((item) => item.studentId === studentId);
			if (entry) entry.game = (entry.game ?? 0) + args.points;
			else
				entries.push({ studentId, schoolStudentId: schoolIds.get(studentId)!, game: args.points });
		}
		const now = Date.now();
		if (existing)
			await ctx.db.patch(existing._id, { entries, updatedAt: now, updatedBy: access.viewer._id });
		else
			await ctx.db.insert('esl_classroom_sessions', {
				classId: cls._id,
				semesterId: semester._id,
				date: args.date,
				entries,
				updatedAt: now,
				updatedBy: access.viewer._id
			});
		await ctx.db.patch(session._id, {
			classroomAward: {
				classId: cls._id,
				date: args.date,
				teamIds: [...new Set(args.teamIds)],
				points: args.points,
				awardedAt: now,
				awardedBy: access.viewer._id
			}
		});
		return { awardedStudentCount: winners.length, points: args.points };
	}
});

export const deleteSession = gameMutation({
	args: {
		sessionId: v.id('game_sessions')
	},
	handler: async (ctx, args) => {
		const access = ctx.gameAccess;
		const session = await assertSessionOwner(ctx, access, args.sessionId);
		await releaseMediaRefsAndSweep(ctx, 'session', session._id);
		await ctx.db.delete(session._id);
		return { deleted: true };
	}
});
