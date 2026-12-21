import { mutation, query, type MutationCtx, type QueryCtx } from '../_generated/server';
import { v } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import {
	assertCanReadSet,
	attachMediaRefs,
	canReadSet,
	releaseMediaRefsAndSweep,
	requireGameAccess,
	type GameAccess
} from './_auth';
import {
	brawlArenaConfigValidator,
	gameTemplateIdValidator,
	teamSetupValidator
} from './_validators';
import { filterCompatibleQuestions, getGameTemplate } from '../shared/games/registry';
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
import type { BrawlArenaState, QuestionSnapshot } from '../shared/games/types';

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
	nextState: BrawlArenaState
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
				...(row.imageStorageId !== undefined ? { imageStorageId: row.imageStorageId } : {})
			});
		}
	}

	return { snapshots, storageIds, firstSetTitle, firstE2eTag };
}

async function attachUsedSessionMediaRefs(
	ctx: MutationCtx,
	state: BrawlArenaState,
	candidateStorageIds: readonly Id<'_storage'>[],
	sessionId: Id<'game_sessions'>,
	e2eTag?: string
): Promise<void> {
	const usedStorageIds = new Set(
		state.tiles
			.map((t) => t.question.imageStorageId)
			.filter((id): id is string => typeof id === 'string')
	);
	const typedUsed = candidateStorageIds.filter((id) => usedStorageIds.has(id));
	if (typedUsed.length > 0) {
		await attachMediaRefs(ctx, typedUsed, 'session', sessionId, e2eTag);
	}
}

export const listMySessions = query({
	args: {},
	handler: async (ctx) => {
		const access = await requireGameAccess(ctx);
		const rows = await ctx.db
			.query('game_sessions')
			.withIndex('by_department_owner_updatedAt', (q) =>
				q.eq('department', access.department).eq('ownerId', access.viewer._id)
			)
			.order('desc')
			.take(20);

		return rows.map((session) => {
			const totalTiles = session.state.tiles.length;
			const tilesRemaining = session.state.tiles.filter((t) => !t.used).length;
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
				teamCount: session.state.teams.length,
				leaderName: leader?.name,
				leaderScore: leader?.score ?? 0,
				createdAt: session.createdAt,
				updatedAt: session.updatedAt
			};
		});
	}
});

export const getSession = query({
	args: {
		sessionId: v.id('game_sessions')
	},
	handler: async (ctx, args) => {
		const access = await requireGameAccess(ctx);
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
			imageUrls,
			createdAt: session.createdAt,
			updatedAt: session.updatedAt
		};
	}
});

export const launchSession = mutation({
	args: {
		title: v.optional(v.string()),
		templateId: gameTemplateIdValidator,
		sourceSetIds: v.array(v.id('game_sets')),
		presetId: v.optional(v.id('game_presets')),
		eslClassId: v.optional(v.id('esl_classes')),
		config: brawlArenaConfigValidator,
		teams: v.array(teamSetupValidator),
		e2eTag: v.optional(v.string())
	},
	handler: async (ctx, args) => {
		const access = await requireGameAccess(ctx);
		const uniqueSetIds = [...new Set(args.sourceSetIds)];
		if (uniqueSetIds.length === 0) {
			throw new Error('Select at least one question set to launch.');
		}
		if (args.teams.length < MIN_TEAMS || args.teams.length > MAX_TEAMS) {
			throw new Error(`Configure between ${MIN_TEAMS} and ${MAX_TEAMS} teams.`);
		}

		const sanitizedTeams = args.teams.map((t, idx) => ({
			id: t.id.trim() || `team-${idx + 1}`,
			name: t.name.trim() || `Team ${idx + 1}`,
			mascotId: t.mascotId.trim() || 'blaze',
			color: t.color.trim() || '#3b82f6'
		}));

		const template = getGameTemplate(args.templateId);
		const configError = template.validateConfig(args.config);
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
		const initialState = template.createInitialState(compatible, sanitizedTeams, args.config);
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
			createdAt: now,
			updatedAt: now,
			...(e2eTag ? { e2eTag } : {})
		});

		await attachUsedSessionMediaRefs(ctx, initialState, storageIds, sessionId, e2eTag);

		return sessionId;
	}
});

export const selectTileMutation = mutation({
	args: {
		sessionId: v.id('game_sessions'),
		tileIndex: v.number()
	},
	handler: async (ctx, args) => {
		const access = await requireGameAccess(ctx);
		const session = await assertSessionOwner(ctx, access, args.sessionId);
		const nextState = selectTile(session.state, args.tileIndex);
		await patchSessionState(ctx, session._id, nextState);
	}
});

export const submitMcAnswerMutation = mutation({
	args: {
		sessionId: v.id('game_sessions'),
		optionIndex: v.number()
	},
	handler: async (ctx, args) => {
		const access = await requireGameAccess(ctx);
		const session = await assertSessionOwner(ctx, access, args.sessionId);
		const nextState = submitMcAnswer(session.state, args.optionIndex, session.config);
		await patchSessionState(ctx, session._id, nextState);
	}
});

export const revealOpenAnswerMutation = mutation({
	args: {
		sessionId: v.id('game_sessions')
	},
	handler: async (ctx, args) => {
		const access = await requireGameAccess(ctx);
		const session = await assertSessionOwner(ctx, access, args.sessionId);
		const nextState = revealOpenAnswer(session.state);
		await patchSessionState(ctx, session._id, nextState);
	}
});

export const judgeOpenAnswerMutation = mutation({
	args: {
		sessionId: v.id('game_sessions'),
		correct: v.boolean()
	},
	handler: async (ctx, args) => {
		const access = await requireGameAccess(ctx);
		const session = await assertSessionOwner(ctx, access, args.sessionId);
		const nextState = judgeOpenAnswer(session.state, args.correct, session.config);
		await patchSessionState(ctx, session._id, nextState);
	}
});

export const resolveWrongAnswerMutation = mutation({
	args: {
		sessionId: v.id('game_sessions'),
		resolution: v.union(
			v.object({ kind: v.literal('end_turn') }),
			v.object({ kind: v.literal('steal'), teamIndex: v.number() })
		)
	},
	handler: async (ctx, args) => {
		const access = await requireGameAccess(ctx);
		const session = await assertSessionOwner(ctx, access, args.sessionId);
		const nextState = resolveWrongAnswer(session.state, args.resolution);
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

export const playMiniGameStepMutation = mutation({
	args: {
		sessionId: v.id('game_sessions'),
		action: miniGameStepValidator
	},
	handler: async (ctx, args) => {
		const access = await requireGameAccess(ctx);
		const session = await assertSessionOwner(ctx, access, args.sessionId);
		const action: BrawlMiniGameStepAction = args.action;
		const nextState = playMiniGameStep(session.state, action);
		await patchSessionState(ctx, session._id, nextState);
	}
});

export const teacherOverrideMutation = mutation({
	args: {
		sessionId: v.id('game_sessions'),
		action: v.union(
			v.object({ kind: v.literal('set_active_team'), teamIndex: v.number() }),
			v.object({ kind: v.literal('adjust_score'), teamIndex: v.number(), delta: v.number() }),
			v.object({ kind: v.literal('undo') }),
			v.object({ kind: v.literal('finish_game') })
		)
	},
	handler: async (ctx, args) => {
		const access = await requireGameAccess(ctx);
		const session = await assertSessionOwner(ctx, access, args.sessionId);
		const nextState = applyTeacherOverride(session.state, args.action);
		await patchSessionState(ctx, session._id, nextState);
	}
});

export const playAgain = mutation({
	args: {
		sessionId: v.id('game_sessions')
	},
	handler: async (ctx, args) => {
		const access = await requireGameAccess(ctx);
		const session = await assertSessionOwner(ctx, access, args.sessionId);
		const template = getGameTemplate(session.templateId);

		// Re-draw from live source sets if still readable; otherwise reshuffle the existing snapshot.
		const live = await collectSnapshotsFromSets(ctx, access, session.sourceSetIds, false);
		const liveCompatible = filterCompatibleQuestions(template, live.snapshots);
		const questionPool =
			liveCompatible.length > 0
				? liveCompatible
				: session.state.tiles.map((t) => ({
						...t.question,
						...(t.question.options ? { options: [...t.question.options] } : {}),
						...(t.question.correctIndices ? { correctIndices: [...t.question.correctIndices] } : {})
					}));

		const nextState = template.createInitialState(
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
		return session._id;
	}
});

export const deleteSession = mutation({
	args: {
		sessionId: v.id('game_sessions')
	},
	handler: async (ctx, args) => {
		const access = await requireGameAccess(ctx);
		const session = await assertSessionOwner(ctx, access, args.sessionId);
		await releaseMediaRefsAndSweep(ctx, 'session', session._id);
		await ctx.db.delete(session._id);
		return { deleted: true };
	}
});
