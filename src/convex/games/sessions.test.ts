import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { convexTest, mockAuthUser, modules, seedEslStaff } from '../test.setup';
import { api } from '../_generated/api';
import type { Id } from '../_generated/dataModel';
import schema from '../schema';
import { ESL_SNAPSHOT_TABLES } from '../shared/backup_snapshot';
import {
	isBossBattleState,
	isBrawlArenaState,
	isRoadRunnerState,
	type BossBattleState,
	type BrawlArenaState,
	type RoadRunnerConfig,
	type RoadRunnerState
} from '../shared/games/types';

function expectBossBattleState(state: unknown): BossBattleState {
	if (!isBossBattleState(state)) throw new Error('Expected Boss Battle state');
	return state;
}

function expectBrawlState(state: unknown): BrawlArenaState {
	if (!isBrawlArenaState(state)) throw new Error('Expected Brawl Arena state');
	return state;
}

function expectRoadRunnerState(state: unknown): RoadRunnerState {
	if (!isRoadRunnerState(state)) throw new Error('Expected Road Runner state');
	return state;
}

afterEach(() => {
	vi.restoreAllMocks();
});

async function setupSessionWorld() {
	const t = await convexTest(schema, modules);
	await seedEslStaff(t, { authId: 'teacher-a', name: 'Alice', eslRole: 'teacher', signIn: true });
	await seedEslStaff(t, { authId: 'teacher-b', name: 'Bob', eslRole: 'teacher', signIn: false });

	const storageId = await t.run((ctx) =>
		ctx.storage.store(new Blob(['img-bytes'], { type: 'image/webp' }))
	);

	const setA = await t.mutation(api.games.sets.createSet, {
		title: 'Unit 1 Vocab',
		visibility: 'shared'
	});
	await t.mutation(api.games.questions.createQuestion, {
		setId: setA,
		kind: 'multiple_choice',
		prompt: 'Capital of Japan?',
		options: ['Tokyo', 'Osaka', 'Kyoto'],
		correctIndices: [0],
		keepOptionOrder: true,
		imageStorageId: storageId
	});

	const setB = await t.mutation(api.games.sets.createSet, {
		title: 'Unit 2 Speaking',
		visibility: 'private'
	});
	await t.mutation(api.games.questions.createQuestion, {
		setId: setB,
		kind: 'open_prompt',
		prompt: 'Name one season.',
		modelAnswer: 'Summer'
	});

	return { t, setA, setB, storageId };
}

describe('Review Games presets & live sessions', () => {
	it('excludes game_presets and game_sessions from ESL_SNAPSHOT_TABLES', () => {
		const snapshotTables: readonly string[] = ESL_SNAPSHOT_TABLES;
		expect(snapshotTables).not.toContain('game_presets');
		expect(snapshotTables).not.toContain('game_sessions');
	});

	it('manages private Saved Games presets and flags deleted sets gracefully', async () => {
		const { t, setA, setB } = await setupSessionWorld();
		const presetId = await t.mutation(api.games.presets.createPreset, {
			title: 'G8 Midterm Pack',
			templateId: 'brawl_arena',
			setIds: [setA, setB],
			config: {
				templateId: 'brawl_arena',
				boardSize: 4,
				tileLabelMode: 'numbers',
				enabledMiniGames: ['mystery_boxes', 'spin_wheel'],
				chaosEnabled: true,
				timerSec: 30,
				defaultTeamCount: 3
			}
		});

		// Teacher B cannot see or delete Teacher A's preset
		mockAuthUser({ authId: 'teacher-b' });
		expect(await t.query(api.games.presets.listMyPresets, {})).toEqual([]);
		await expect(t.mutation(api.games.presets.deletePreset, { presetId })).rejects.toThrow();

		// Deleting setB leaves preset readable with missingCount = 1
		mockAuthUser({ authId: 'teacher-a' });
		await t.mutation(api.games.sets.deleteSet, { setId: setB });
		const presets = await t.query(api.games.presets.listMyPresets, {});
		expect(presets).toHaveLength(1);
		expect(presets[0].missingCount).toBe(1);
	});

	it('snapshots multi-set questions and keeps image blobs alive after source set deletion', async () => {
		const { t, setA, setB, storageId } = await setupSessionWorld();

		const sessionId = await t.mutation(api.games.sessions.launchSession, {
			title: 'Period 2 Review',
			templateId: 'brawl_arena',
			sourceSetIds: [setA, setB],
			config: {
				templateId: 'brawl_arena',
				boardSize: 2,
				tileLabelMode: 'numbers',
				enabledMiniGames: ['mystery_boxes'],
				chaosEnabled: true,
				defaultTeamCount: 2
			},
			teams: [
				{ id: 't1', name: 'Rockets', mascotId: 'blaze', color: '#ef4444' },
				{ id: 't2', name: 'Sharks', mascotId: 'nova', color: '#3b82f6' }
			]
		});

		// Teacher B cannot view or mutate Teacher A's session
		mockAuthUser({ authId: 'teacher-b' });
		await expect(t.query(api.games.sessions.getSession, { sessionId })).rejects.toThrow();
		await expect(
			t.mutation(api.games.sessions.selectTileMutation, { sessionId, tileIndex: 0 })
		).rejects.toThrow();

		// Source sets deleted after launch -> session snapshot and image URL stay intact
		mockAuthUser({ authId: 'teacher-a' });
		await t.mutation(api.games.sets.deleteSet, { setId: setA });
		await t.mutation(api.games.sets.deleteSet, { setId: setB });

		const loaded = await t.query(api.games.sessions.getSession, { sessionId });
		expect(expectBrawlState(loaded.state).tiles).toHaveLength(2);
		expect(loaded.imageUrls[storageId]).toBeTruthy();

		// Play Again still works using existing snapshot & preserves image blob
		await t.mutation(api.games.sessions.playAgain, { sessionId });
		const afterReplay = await t.query(api.games.sessions.getSession, { sessionId });
		expect(afterReplay.status).toBe('active');
		expect(afterReplay.imageUrls[storageId]).toBeTruthy();

		// Deleting the session releases the last media ref and sweeps the blob
		await t.mutation(api.games.sessions.deleteSession, { sessionId });
		expect(await t.run((ctx) => ctx.storage.getUrl(storageId))).toBeNull();
	});

	it('drives gameplay mutations through question answer, mini-game, Undo, Finish, and summary projection', async () => {
		const { t, setA } = await setupSessionWorld();
		const sessionId = await t.mutation(api.games.sessions.launchSession, {
			templateId: 'brawl_arena',
			sourceSetIds: [setA],
			config: {
				templateId: 'brawl_arena',
				boardSize: 1,
				tileLabelMode: 'grid',
				enabledMiniGames: ['mystery_boxes'],
				chaosEnabled: false,
				defaultTeamCount: 2
			},
			teams: [
				{ id: 't1', name: 'Alpha', mascotId: 'blaze', color: '#ef4444' },
				{ id: 't2', name: 'Beta', mascotId: 'nova', color: '#3b82f6' }
			]
		});

		await t.mutation(api.games.sessions.selectTileMutation, { sessionId, tileIndex: 0 });
		await t.mutation(api.games.sessions.submitMcAnswerMutation, { sessionId, optionIndex: 0 });
		let session = await t.query(api.games.sessions.getSession, { sessionId });
		expect(session.state.phase.kind).toBe('minigame');

		await t.mutation(api.games.sessions.playMiniGameStepMutation, {
			sessionId,
			action: { kind: 'pick_box', boxIndex: 0 }
		});
		await t.mutation(api.games.sessions.playMiniGameStepMutation, {
			sessionId,
			action: { kind: 'continue' }
		});
		session = await t.query(api.games.sessions.getSession, { sessionId });
		expect(session.status).toBe('finished');
		expect(session.state.phase.kind).toBe('podium');

		await t.mutation(api.games.sessions.teacherOverrideMutation, {
			sessionId,
			action: { kind: 'undo' }
		});
		session = await t.query(api.games.sessions.getSession, { sessionId });
		expect(session.status).toBe('active');
		expect(session.state.phase.kind).toBe('board');

		const list = await t.query(api.games.sessions.listMySessions, {});
		expect(list).toHaveLength(1);
		expect(list[0].tilesRemaining).toBe(1);
		expect('state' in list[0]).toBe(false);
	});

	it('drives all 6 Ticket 4 mini-games cleanly through Convex mutations', async () => {
		const { t, setA } = await setupSessionWorld();
		const miniGameIds = [
			'minesweeper',
			'soccer_shot',
			'bounty_posters',
			'fishing',
			'basketball_shot',
			'stepping_stones'
		] as const;

		for (const mgId of miniGameIds) {
			const sessionId = await t.mutation(api.games.sessions.launchSession, {
				templateId: 'brawl_arena',
				sourceSetIds: [setA],
				config: {
					templateId: 'brawl_arena',
					boardSize: 1,
					tileLabelMode: 'numbers',
					enabledMiniGames: [mgId],
					chaosEnabled: false,
					defaultTeamCount: 2
				},
				teams: [
					{ id: 't1', name: 'A', mascotId: 'blaze', color: '#ef4444' },
					{ id: 't2', name: 'B', mascotId: 'nova', color: '#3b82f6' }
				]
			});
			await t.mutation(api.games.sessions.selectTileMutation, { sessionId, tileIndex: 0 });
			await t.mutation(api.games.sessions.submitMcAnswerMutation, { sessionId, optionIndex: 0 });

			if (mgId === 'minesweeper') {
				for (let i = 0; i < 4; i += 1) {
					await t.mutation(api.games.sessions.playMiniGameStepMutation, {
						sessionId,
						action: { kind: 'pick_mine_cell', cellIndex: i }
					});
				}
			} else if (mgId === 'soccer_shot') {
				await t.mutation(api.games.sessions.playMiniGameStepMutation, {
					sessionId,
					action: { kind: 'kick_soccer', directionIndex: 1 }
				});
			} else if (mgId === 'bounty_posters') {
				for (let i = 0; i < 3; i += 1) {
					await t.mutation(api.games.sessions.playMiniGameStepMutation, {
						sessionId,
						action: { kind: 'pick_bounty', posterIndex: i }
					});
				}
			} else if (mgId === 'fishing') {
				await t.mutation(api.games.sessions.playMiniGameStepMutation, {
					sessionId,
					action: { kind: 'cast_line', spotIndex: 0 }
				});
			} else if (mgId === 'basketball_shot') {
				await t.mutation(api.games.sessions.playMiniGameStepMutation, {
					sessionId,
					action: { kind: 'shoot_basketball', shotIndex: 0 }
				});
			} else if (mgId === 'stepping_stones') {
				const sess = await t.query(api.games.sessions.getSession, { sessionId });
				if (
					sess.state.phase.kind === 'minigame' &&
					sess.state.phase.miniGame.kind === 'stepping_stones'
				) {
					const traps = new Set(sess.state.phase.miniGame.trapIndices);
					const safe = [0, 1, 2, 3, 4, 5, 6].filter((i) => !traps.has(i));
					for (let i = 0; i < 3; i += 1) {
						await t.mutation(api.games.sessions.playMiniGameStepMutation, {
							sessionId,
							action: { kind: 'step_stone', stoneIndex: safe[i] }
						});
					}
				}
			}

			const done = await t.query(api.games.sessions.getSession, { sessionId });
			expect(done.state.phase.kind).toBe('minigame');
			if (done.state.phase.kind === 'minigame') {
				expect(done.state.phase.outcomeLabel).toBeTruthy();
			}
		}
	});

	it('links classroom teamRosters, lists sessions by class, awards winners idempotently, and enforces authz/cohort checks', async () => {
		const t = await convexTest(schema, modules);
		await seedEslStaff(t, { authId: 'game-admin', name: 'Admin', eslRole: 'admin', signIn: true });
		const teacherAId = await seedEslStaff(t, {
			authId: 'teacher-a',
			name: 'Alice',
			eslRole: 'teacher',
			signIn: false
		});
		await seedEslStaff(t, {
			authId: 'teacher-b',
			name: 'Bob',
			eslRole: 'teacher',
			signIn: false
		});

		const semesterId = await t.mutation(api.esl.semesters.create, {
			year: '2025-2026',
			term: 'S1',
			startDate: '2025-09-01',
			eslRoomLimit: 'E'
		});
		const { cohortId, classIds } = await t.mutation(api.esl.cohorts.create, {
			year: '2025-2026',
			grade: 7,
			level: 'Elementary',
			classNumber: '1'
		});
		const [classA, classB] = classIds;
		await t.mutation(api.esl.classes.assignTeacher, { id: classA, teacherId: teacherAId });

		const otherCohort = await t.mutation(api.esl.cohorts.create, {
			year: '2025-2026',
			grade: 8,
			level: 'Elementary',
			classNumber: '2'
		});

		const studentIds: Id<'esl_students'>[] = [];
		for (const [schoolStudentId, englishName] of [
			['10001', 'Mia'],
			['10002', 'Leo'],
			['10003', 'Zoe']
		] as const) {
			studentIds.push(
				await t.run((ctx) =>
					ctx.db.insert('esl_students', {
						cohortId,
						schoolStudentId,
						englishName,
						chineseName: englishName,
						chineseClass: '01',
						status: 'active',
						enrolledAt: Date.now()
					})
				)
			);
		}
		const foreignStudentId = await t.run((ctx) =>
			ctx.db.insert('esl_students', {
				cohortId: otherCohort.cohortId,
				schoolStudentId: '20001',
				englishName: 'Foreign',
				chineseName: 'Foreign',
				chineseClass: '02',
				status: 'active',
				enrolledAt: Date.now()
			})
		);

		mockAuthUser({ authId: 'teacher-a' });
		const setA = await t.mutation(api.games.sets.createSet, {
			title: 'G7 CLIL Review',
			visibility: 'shared',
			grade: 'G7',
			track: 'CLIL'
		});
		await t.mutation(api.games.questions.createQuestion, {
			setId: setA,
			kind: 'multiple_choice',
			prompt: 'Pick A',
			options: ['A', 'B'],
			correctIndices: [0]
		});

		const baseConfig = {
			templateId: 'brawl_arena' as const,
			boardSize: 1,
			tileLabelMode: 'numbers' as const,
			enabledMiniGames: ['mystery_boxes' as const],
			chaosEnabled: false,
			defaultTeamCount: 2
		};
		const teams = [
			{ id: 't1', name: 'Red', mascotId: 'blaze', color: '#ef4444' },
			{ id: 't2', name: 'Blue', mascotId: 'nova', color: '#3b82f6' }
		];

		// Reject mismatched teamRosters (unknown teamId or length mismatch)
		await expect(
			t.mutation(api.games.sessions.launchSession, {
				templateId: 'brawl_arena',
				sourceSetIds: [setA],
				eslClassId: classA,
				config: baseConfig,
				teams,
				teamRosters: [
					{ teamId: 'unknown', memberStudentIds: [studentIds[0]], memberNames: ['Mia'] }
				]
			})
		).rejects.toThrow(/team rosters/i);
		await expect(
			t.mutation(api.games.sessions.launchSession, {
				templateId: 'brawl_arena',
				sourceSetIds: [setA],
				eslClassId: classA,
				config: baseConfig,
				teams,
				teamRosters: [
					{
						teamId: 't1',
						memberStudentIds: [studentIds[0], studentIds[1]],
						memberNames: ['Mia']
					}
				]
			})
		).rejects.toThrow(/team rosters/i);

		const teamRosters = [
			{
				teamId: 't1',
				memberStudentIds: [studentIds[0], studentIds[1]],
				memberNames: ['Mia', 'Leo']
			},
			{
				teamId: 't2',
				memberStudentIds: [studentIds[2]],
				memberNames: ['Zoe']
			}
		];

		const classASessionWithRosters = await t.mutation(api.games.sessions.launchSession, {
			title: 'Class A With Rosters',
			templateId: 'brawl_arena',
			sourceSetIds: [setA],
			eslClassId: classA,
			config: baseConfig,
			teams,
			teamRosters
		});
		const classASessionNoRosters = await t.mutation(api.games.sessions.launchSession, {
			title: 'Class A No Rosters',
			templateId: 'brawl_arena',
			sourceSetIds: [setA],
			eslClassId: classA,
			config: baseConfig,
			teams
		});
		await t.mutation(api.games.sessions.launchSession, {
			title: 'Class B Session',
			templateId: 'brawl_arena',
			sourceSetIds: [setA],
			eslClassId: classB,
			config: baseConfig,
			teams
		});
		await t.mutation(api.games.sessions.launchSession, {
			title: 'Unlinked Session',
			templateId: 'brawl_arena',
			sourceSetIds: [setA],
			config: baseConfig,
			teams
		});

		// Teacher B launches a session linked to Class A (should not appear in Teacher A's list and cannot award)
		mockAuthUser({ authId: 'teacher-b' });
		const teacherBSession = await t.mutation(api.games.sessions.launchSession, {
			title: 'Teacher B Session',
			templateId: 'brawl_arena',
			sourceSetIds: [setA],
			eslClassId: classA,
			config: baseConfig,
			teams,
			teamRosters
		});
		await expect(
			t.mutation(api.games.sessions.awardClassroomWinners, {
				sessionId: teacherBSession,
				teamIds: ['t1'],
				points: 1,
				date: '2025-09-02'
			})
		).rejects.toThrow(/Forbidden/i);

		// Verify top-level teamRosters & absence from undoStack frames
		mockAuthUser({ authId: 'teacher-a' });
		await t.mutation(api.games.sessions.selectTileMutation, {
			sessionId: classASessionWithRosters,
			tileIndex: 0
		});
		await t.mutation(api.games.sessions.teacherOverrideMutation, {
			sessionId: classASessionWithRosters,
			action: { kind: 'adjust_score', teamIndex: 0, delta: 10 }
		});
		await t.mutation(api.games.sessions.teacherOverrideMutation, {
			sessionId: classASessionWithRosters,
			action: { kind: 'set_team_member_turn', teamIndex: 0, memberIndex: 1 }
		});
		const loaded = await t.query(api.games.sessions.getSession, {
			sessionId: classASessionWithRosters
		});
		expect(loaded.teamRosters).toEqual(teamRosters);
		expect(loaded.state.teams[0].memberTurnIndex).toBe(1);
		expect(loaded.classroomAward).toBeNull();
		expect(loaded.state.undoStack.length).toBeGreaterThan(0);
		expect('teamRosters' in loaded.state.undoStack[0]).toBe(false);

		// Sessions without teamRosters return empty studentCharacters
		const noRosterLoaded = await t.query(api.games.sessions.getSession, {
			sessionId: classASessionNoRosters
		});
		expect(noRosterLoaded.studentCharacters).toEqual({});

		// Team-connected sessions get deterministic non-colliding fallback characters
		const fallbackChars = loaded.studentCharacters;
		expect(Object.keys(fallbackChars).sort()).toEqual(
			[studentIds[0], studentIds[1], studentIds[2]].sort()
		);
		expect(new Set(Object.values(fallbackChars)).size).toBe(3);

		// Live character sync: updating classroom character immediately reflects in getSession
		await t.mutation(api.esl.classroom.setStudentCharacter, {
			classId: classA,
			studentId: studentIds[0],
			characterId: 'panda'
		});
		await t.mutation(api.esl.classroom.setStudentCharacter, {
			classId: classA,
			studentId: studentIds[2],
			characterId: 'mini_knight'
		});
		const afterCharChange = await t.query(api.games.sessions.getSession, {
			sessionId: classASessionWithRosters
		});
		expect(afterCharChange.teamRosters).toEqual(teamRosters);
		expect(afterCharChange.studentCharacters[studentIds[0]]).toBe('panda');
		expect(afterCharChange.studentCharacters[studentIds[2]]).toBe('mini_knight');
		expect(afterCharChange.studentCharacters[studentIds[1]]).toBeTruthy();
		expect(afterCharChange.studentCharacters[studentIds[1]]).not.toBe('panda');
		expect(afterCharChange.studentCharacters[studentIds[1]]).not.toBe('mini_knight');

		// Verify listSessionsForClass scoping & hasRosters
		const listed = await t.query(api.games.sessions.listSessionsForClass, { eslClassId: classA });
		expect(listed.map((s) => s._id).sort()).toEqual(
			[classASessionWithRosters, classASessionNoRosters].sort()
		);
		expect(listed.find((s) => s._id === classASessionWithRosters)?.hasRosters).toBe(true);
		expect(listed.find((s) => s._id === classASessionNoRosters)?.hasRosters).toBe(false);

		// Pre-populate student 0 entry and verify tie award preserves existing fields
		await t.run(async (ctx) => {
			await ctx.db.insert('esl_classroom_sessions', {
				classId: classA,
				semesterId,
				date: '2025-09-02',
				entries: [
					{
						studentId: studentIds[0],
						schoolStudentId: '10001',
						plus: 3,
						att: 'present'
					}
				],
				updatedAt: Date.now(),
				updatedBy: teacherAId
			});
		});

		const awardResult = await t.mutation(api.games.sessions.awardClassroomWinners, {
			sessionId: classASessionWithRosters,
			teamIds: ['t1', 't2'],
			points: 2,
			date: '2025-09-02'
		});
		expect(awardResult).toEqual({ awardedStudentCount: 3, points: 2 });

		const classSession = await t.query(api.esl.classroom.getSession, {
			classId: classA,
			date: '2025-09-02'
		});
		expect(classSession?.entries.find((e) => e.studentId === studentIds[0])).toMatchObject({
			plus: 3,
			att: 'present',
			game: 2
		});
		expect(classSession?.entries.find((e) => e.studentId === studentIds[1])?.game).toBe(2);
		expect(classSession?.entries.find((e) => e.studentId === studentIds[2])?.game).toBe(2);

		const awardedGame = await t.query(api.games.sessions.getSession, {
			sessionId: classASessionWithRosters
		});
		expect(awardedGame.classroomAward).toMatchObject({
			classId: classA,
			date: '2025-09-02',
			teamIds: ['t1', 't2'],
			points: 2
		});

		// Double award is refused without incrementing points
		await expect(
			t.mutation(api.games.sessions.awardClassroomWinners, {
				sessionId: classASessionWithRosters,
				teamIds: ['t1'],
				points: 1,
				date: '2025-09-02'
			})
		).rejects.toThrow(/already awarded/i);
		const afterRefusal = await t.query(api.esl.classroom.getSession, {
			classId: classA,
			date: '2025-09-02'
		});
		expect(afterRefusal?.entries.find((e) => e.studentId === studentIds[0])?.game).toBe(2);

		// playAgain preserves teamRosters and clears classroomAward
		await t.mutation(api.games.sessions.playAgain, { sessionId: classASessionWithRosters });
		const replayed = await t.query(api.games.sessions.getSession, {
			sessionId: classASessionWithRosters
		});
		expect(replayed.teamRosters).toEqual(teamRosters);
		expect(replayed.classroomAward).toBeNull();

		// Cohort check rejects students from another cohort
		const foreignSession = await t.mutation(api.games.sessions.launchSession, {
			title: 'Foreign Student Roster',
			templateId: 'brawl_arena',
			sourceSetIds: [setA],
			eslClassId: classA,
			config: baseConfig,
			teams,
			teamRosters: [
				{
					teamId: 't1',
					memberStudentIds: [foreignStudentId],
					memberNames: ['Foreign']
				}
			]
		});
		await expect(
			t.mutation(api.games.sessions.awardClassroomWinners, {
				sessionId: foreignSession,
				teamIds: ['t1'],
				points: 1,
				date: '2025-09-02'
			})
		).rejects.toThrow(/cohort/i);

		// Supports launching & awarding winners with 10 teams, while rejecting 17 teams
		const tenTeams = Array.from({ length: 10 }, (_, idx) => ({
			id: `ten-${idx + 1}`,
			name: `Team ${idx + 1}`,
			mascotId: 'blaze',
			color: '#ef4444'
		}));
		const tenSession = await t.mutation(api.games.sessions.launchSession, {
			title: 'Ten Team Session',
			templateId: 'brawl_arena',
			sourceSetIds: [setA],
			eslClassId: classA,
			config: { ...baseConfig, defaultTeamCount: 10 },
			teams: tenTeams,
			teamRosters: [
				{ teamId: 'ten-1', memberStudentIds: [studentIds[0]], memberNames: ['Mia'] },
				{ teamId: 'ten-10', memberStudentIds: [studentIds[2]], memberNames: ['Zoe'] }
			]
		});
		const tenLoaded = await t.query(api.games.sessions.getSession, { sessionId: tenSession });
		expect(tenLoaded.state.teams).toHaveLength(10);
		expect(
			await t.mutation(api.games.sessions.awardClassroomWinners, {
				sessionId: tenSession,
				teamIds: ['ten-10'],
				points: 1,
				date: '2025-09-03'
			})
		).toEqual({ awardedStudentCount: 1, points: 1 });

		const seventeenTeams = Array.from({ length: 17 }, (_, idx) => ({
			id: `sev-${idx + 1}`,
			name: `Team ${idx + 1}`,
			mascotId: 'blaze',
			color: '#ef4444'
		}));
		await expect(
			t.mutation(api.games.sessions.launchSession, {
				title: 'Too Many Teams',
				templateId: 'brawl_arena',
				sourceSetIds: [setA],
				config: { ...baseConfig, defaultTeamCount: 16 },
				teams: seventeenTeams
			})
		).rejects.toThrow(/2 and 16/i);
	});

	it('snapshots per-question timeLimitSec, accepts timerSec: 0 (Off), and refreshes timeLimitSec on playAgain', async () => {
		const { t, setA, setB } = await setupSessionWorld();
		const qCustom = await t.mutation(api.games.questions.createQuestion, {
			setId: setA,
			kind: 'multiple_choice',
			prompt: 'Custom 18s MC',
			options: ['One', 'Two'],
			correctIndices: [0],
			timeLimitSec: 18
		});

		const sessionId = await t.mutation(api.games.sessions.launchSession, {
			title: 'Timed Snapshot Session',
			templateId: 'brawl_arena',
			sourceSetIds: [setA, setB],
			config: {
				templateId: 'brawl_arena',
				boardSize: 3,
				tileLabelMode: 'numbers',
				enabledMiniGames: ['mystery_boxes'],
				chaosEnabled: false,
				defaultTeamCount: 2
			},
			teams: [
				{ id: 't1', name: 'Red', mascotId: 'blaze', color: '#ef4444' },
				{ id: 't2', name: 'Blue', mascotId: 'nova', color: '#3b82f6' }
			]
		});

		const loaded = await t.query(api.games.sessions.getSession, { sessionId });
		expect(loaded.config.timerSec).toBeUndefined();
		const customTile = expectBrawlState(loaded.state).tiles.find(
			(tile) => tile.question.sourceQuestionId === qCustom
		);
		const defaultTile = expectBrawlState(loaded.state).tiles.find(
			(tile) => tile.question.prompt === 'Capital of Japan?'
		);
		expect(customTile?.question.timeLimitSec).toBe(18);
		expect(defaultTile?.question.timeLimitSec).toBeUndefined();

		const offSessionId = await t.mutation(api.games.sessions.launchSession, {
			title: 'Untimed Override Session',
			templateId: 'brawl_arena',
			sourceSetIds: [setA],
			config: {
				templateId: 'brawl_arena',
				boardSize: 2,
				tileLabelMode: 'numbers',
				enabledMiniGames: ['mystery_boxes'],
				chaosEnabled: false,
				timerSec: 0,
				defaultTeamCount: 2
			},
			teams: [
				{ id: 't1', name: 'Red', mascotId: 'blaze', color: '#ef4444' },
				{ id: 't2', name: 'Blue', mascotId: 'nova', color: '#3b82f6' }
			]
		});
		const offLoaded = await t.query(api.games.sessions.getSession, { sessionId: offSessionId });
		expect(offLoaded.config.timerSec).toBe(0);

		// Update question timeLimitSec and verify playAgain refreshes live snapshot
		await t.mutation(api.games.questions.updateQuestion, {
			questionId: qCustom,
			timeLimitSec: 25
		});
		await t.mutation(api.games.sessions.playAgain, { sessionId });
		const replayed = await t.query(api.games.sessions.getSession, { sessionId });
		const replayedCustom = expectBrawlState(replayed.state).tiles.find(
			(tile) => tile.question.sourceQuestionId === qCustom
		);
		expect(replayedCustom?.question.timeLimitSec).toBe(25);
	});

	const RR_CONFIG: RoadRunnerConfig = {
		templateId: 'road_runner',
		trapLimit: 6,
		tacoTimeEnabled: true,
		recycleQuestions: false,
		diceColor: 'green',
		gameClockMin: 0,
		defaultTeamCount: 2
	};

	const RR_TEAMS = [
		{ id: 't1', name: 'Red', mascotId: 'blaze', color: '#ef4444' },
		{ id: 't2', name: 'Blue', mascotId: 'nova', color: '#3b82f6' }
	];

	const BRAWL_TEST_CONFIG = {
		templateId: 'brawl_arena' as const,
		boardSize: 1,
		tileLabelMode: 'numbers' as const,
		enabledMiniGames: ['mystery_boxes' as const],
		chaosEnabled: false,
		defaultTeamCount: 2
	};

	describe('Road Runner sessions', () => {
		it('creates, updates, and launches Road Runner presets with template validation', async () => {
			const { t, setA } = await setupSessionWorld();
			const presetId = await t.mutation(api.games.presets.createPreset, {
				title: 'Road Runner Pack',
				templateId: 'road_runner',
				setIds: [setA],
				config: RR_CONFIG
			});
			const presets = await t.query(api.games.presets.listMyPresets, {});
			expect(presets.find((preset) => preset._id === presetId)).toMatchObject({
				templateId: 'road_runner',
				config: { templateId: 'road_runner', trapLimit: 6 }
			});

			await expect(
				t.mutation(api.games.presets.createPreset, {
					title: 'Mismatched Pack',
					templateId: 'road_runner',
					setIds: [setA],
					config: BRAWL_TEST_CONFIG
				})
			).rejects.toThrow(/match/i);
			await expect(
				t.mutation(api.games.presets.updatePreset, {
					presetId,
					config: BRAWL_TEST_CONFIG
				})
			).rejects.toThrow(/match/i);
			await t.mutation(api.games.presets.updatePreset, {
				presetId,
				config: { ...RR_CONFIG, trapLimit: 4 }
			});
			const updated = await t.query(api.games.presets.listMyPresets, {});
			expect(updated.find((preset) => preset._id === presetId)?.config).toMatchObject({
				templateId: 'road_runner',
				trapLimit: 4
			});

			const sessionId = await t.mutation(api.games.sessions.launchSession, {
				title: 'RR Launch',
				templateId: 'road_runner',
				sourceSetIds: [setA],
				config: { ...RR_CONFIG, trapLimit: 4 },
				teams: RR_TEAMS
			});
			const loaded = await t.query(api.games.sessions.getSession, { sessionId });
			expect(loaded.templateId).toBe('road_runner');
			expect(loaded.config).toMatchObject({ templateId: 'road_runner', trapLimit: 4 });
			const state = expectRoadRunnerState(loaded.state);
			expect(state.templateId).toBe('road_runner');
			expect(state.questions).toHaveLength(1);
			expect(state.items).toHaveLength(10);
			expect(state.roadRunnerNode).toBe(1);
			expect(state.phase).toEqual({ kind: 'board' });

			const list = await t.query(api.games.sessions.listMySessions, {});
			expect(list.find((row) => row._id === sessionId)).toMatchObject({
				templateId: 'road_runner',
				totalTiles: 1,
				tilesRemaining: 1,
				trapsTriggered: 0,
				trapLimit: 4
			});

			await expect(
				t.mutation(api.games.sessions.selectTileMutation, { sessionId, tileIndex: 0 })
			).rejects.toThrow(/Brawl Arena/i);
			await expect(
				t.mutation(api.games.sessions.launchSession, {
					title: 'Bad Config',
					templateId: 'road_runner',
					sourceSetIds: [setA],
					config: BRAWL_TEST_CONFIG,
					teams: RR_TEAMS
				})
			).rejects.toThrow(/match/i);

			const brawlSessionId = await t.mutation(api.games.sessions.launchSession, {
				title: 'Brawl Guard',
				templateId: 'brawl_arena',
				sourceSetIds: [setA],
				config: BRAWL_TEST_CONFIG,
				teams: RR_TEAMS
			});
			await expect(
				t.mutation(api.games.sessions.playRoadRunnerActionMutation, {
					sessionId: brawlSessionId,
					action: { kind: 'free_roll' }
				})
			).rejects.toThrow(/Road Runner/i);
		});

		it('drives Road Runner MC wrong/steal/correct, roll, move, and deck exhaustion', async () => {
			const { t, setA } = await setupSessionWorld();
			const sessionId = await t.mutation(api.games.sessions.launchSession, {
				title: 'RR MC Flow',
				templateId: 'road_runner',
				sourceSetIds: [setA],
				config: { ...RR_CONFIG, recycleQuestions: false },
				teams: RR_TEAMS
			});

			await t.mutation(api.games.sessions.playRoadRunnerActionMutation, {
				sessionId,
				action: { kind: 'ask_question' }
			});
			let state = expectRoadRunnerState(
				(await t.query(api.games.sessions.getSession, { sessionId })).state
			);
			expect(state.phase.kind).toBe('question');
			const question = state.questions[state.questionIndex];
			expect(question.kind).toBe('multiple_choice');
			const correct = question.correctIndices?.[0] ?? 0;
			const wrong = correct === 0 ? 1 : 0;

			await t.mutation(api.games.sessions.submitMcAnswerMutation, {
				sessionId,
				optionIndex: wrong
			});
			state = expectRoadRunnerState(
				(await t.query(api.games.sessions.getSession, { sessionId })).state
			);
			if (state.phase.kind !== 'question') throw new Error('Expected question phase');
			expect(state.phase.pendingWrongChoice).toBe(true);
			expect(state.phase.eliminatedOptionIndices).toEqual([wrong]);

			await t.mutation(api.games.sessions.resolveWrongAnswerMutation, {
				sessionId,
				resolution: { kind: 'steal', teamIndex: 1 }
			});
			state = expectRoadRunnerState(
				(await t.query(api.games.sessions.getSession, { sessionId })).state
			);
			if (state.phase.kind !== 'question') throw new Error('Expected question phase');
			expect(state.phase.isStealAttempt).toBe(true);
			expect(state.phase.attemptingTeamIndex).toBe(1);
			expect(state.phase.pendingWrongChoice).toBe(false);

			await t.mutation(api.games.sessions.submitMcAnswerMutation, {
				sessionId,
				optionIndex: correct
			});
			state = expectRoadRunnerState(
				(await t.query(api.games.sessions.getSession, { sessionId })).state
			);
			expect(state.phase).toEqual({ kind: 'ready_to_roll', consumedQuestion: true });
			expect(state.activeTeamIndex).toBe(1);
			expect(state.questionIndex).toBe(1);
			expect(state.questionsAnsweredCount).toBe(1);

			await t.mutation(api.games.sessions.playRoadRunnerActionMutation, {
				sessionId,
				action: { kind: 'roll_dice' }
			});
			state = expectRoadRunnerState(
				(await t.query(api.games.sessions.getSession, { sessionId })).state
			);
			if (state.phase.kind !== 'moving') throw new Error('Expected moving phase');
			expect(state.phase.diceRoll).toBeGreaterThanOrEqual(1);
			expect(state.phase.diceRoll).toBeLessThanOrEqual(6);
			expect(state.phase.reachableNodes.length).toBeGreaterThan(0);
			const targetNodeId = state.phase.reachableNodes[0];

			await t.mutation(api.games.sessions.playRoadRunnerActionMutation, {
				sessionId,
				action: { kind: 'move_to_node', targetNodeId }
			});
			state = expectRoadRunnerState(
				(await t.query(api.games.sessions.getSession, { sessionId })).state
			);
			if (state.phase.kind === 'taco_time') {
				await t.mutation(api.games.sessions.playRoadRunnerActionMutation, {
					sessionId,
					action: { kind: 'pick_taco', optionIndex: 0 }
				});
				state = expectRoadRunnerState(
					(await t.query(api.games.sessions.getSession, { sessionId })).state
				);
			}
			if (state.phase.kind !== 'reveal') throw new Error('Expected reveal phase');
			expect(state.phase.consumedQuestion).toBe(true);

			await t.mutation(api.games.sessions.playRoadRunnerActionMutation, {
				sessionId,
				action: { kind: 'continue_after_reveal' }
			});
			const finished = await t.query(api.games.sessions.getSession, { sessionId });
			expect(finished.status).toBe('finished');
			const finishedState = expectRoadRunnerState(finished.state);
			expect(finishedState.phase).toEqual({ kind: 'podium', endedByTraps: false });

			const list = await t.query(api.games.sessions.listMySessions, {});
			expect(list.find((row) => row._id === sessionId)).toMatchObject({
				totalTiles: 1,
				tilesRemaining: 0,
				status: 'finished'
			});
		});

		it('drives Road Runner open answers and recycles the deck when enabled', async () => {
			const { t, setB } = await setupSessionWorld();
			const sessionId = await t.mutation(api.games.sessions.launchSession, {
				title: 'RR Open Recycle',
				templateId: 'road_runner',
				sourceSetIds: [setB],
				config: { ...RR_CONFIG, recycleQuestions: true },
				teams: RR_TEAMS
			});
			await t.mutation(api.games.sessions.playRoadRunnerActionMutation, {
				sessionId,
				action: { kind: 'ask_question' }
			});
			let state = expectRoadRunnerState(
				(await t.query(api.games.sessions.getSession, { sessionId })).state
			);
			expect(state.phase.kind).toBe('question');
			expect(state.questions[state.questionIndex].kind).toBe('open_prompt');

			await t.mutation(api.games.sessions.revealOpenAnswerMutation, { sessionId });
			state = expectRoadRunnerState(
				(await t.query(api.games.sessions.getSession, { sessionId })).state
			);
			if (state.phase.kind !== 'question') throw new Error('Expected question phase');
			expect(state.phase.answerRevealed).toBe(true);

			await t.mutation(api.games.sessions.judgeOpenAnswerMutation, {
				sessionId,
				correct: false
			});
			state = expectRoadRunnerState(
				(await t.query(api.games.sessions.getSession, { sessionId })).state
			);
			if (state.phase.kind !== 'question') throw new Error('Expected question phase');
			expect(state.phase.pendingWrongChoice).toBe(true);

			await t.mutation(api.games.sessions.judgeOpenAnswerMutation, {
				sessionId,
				correct: true
			});
			state = expectRoadRunnerState(
				(await t.query(api.games.sessions.getSession, { sessionId })).state
			);
			expect(state.phase).toEqual({ kind: 'ready_to_roll', consumedQuestion: true });
			expect(state.questionIndex).toBe(1);
			expect(state.questionsAnsweredCount).toBe(1);

			await t.mutation(api.games.sessions.playRoadRunnerActionMutation, {
				sessionId,
				action: { kind: 'roll_dice' }
			});
			state = expectRoadRunnerState(
				(await t.query(api.games.sessions.getSession, { sessionId })).state
			);
			if (state.phase.kind !== 'moving') throw new Error('Expected moving phase');
			const target = state.phase.reachableNodes[0];
			await t.mutation(api.games.sessions.playRoadRunnerActionMutation, {
				sessionId,
				action: { kind: 'move_to_node', targetNodeId: target }
			});
			state = expectRoadRunnerState(
				(await t.query(api.games.sessions.getSession, { sessionId })).state
			);
			if (state.phase.kind === 'taco_time') {
				await t.mutation(api.games.sessions.playRoadRunnerActionMutation, {
					sessionId,
					action: { kind: 'pick_taco', optionIndex: 0 }
				});
				state = expectRoadRunnerState(
					(await t.query(api.games.sessions.getSession, { sessionId })).state
				);
			}
			await t.mutation(api.games.sessions.playRoadRunnerActionMutation, {
				sessionId,
				action: { kind: 'continue_after_reveal' }
			});
			const recycled = await t.query(api.games.sessions.getSession, { sessionId });
			const recycledState = expectRoadRunnerState(recycled.state);
			expect(recycled.status).toBe('active');
			expect(recycledState.phase).toEqual({ kind: 'board' });
			expect(recycledState.questionIndex).toBe(1);
			expect(recycledState.questions).toHaveLength(1);
			const list = await t.query(api.games.sessions.listMySessions, {});
			expect(list.find((row) => row._id === sessionId)).toMatchObject({
				tilesRemaining: 1,
				status: 'active'
			});

			await t.mutation(api.games.sessions.playRoadRunnerActionMutation, {
				sessionId,
				action: { kind: 'ask_question' }
			});
			const nextRoundState = expectRoadRunnerState(
				(await t.query(api.games.sessions.getSession, { sessionId })).state
			);
			expect(nextRoundState.phase.kind).toBe('question');
			expect(nextRoundState.questionIndex).toBe(0);
		});

		it('resets on a trap, replenishes items, and restores snapshots via Undo and teacher overrides', async () => {
			const { t, setA } = await setupSessionWorld();
			const sessionId = await t.mutation(api.games.sessions.launchSession, {
				title: 'RR Trap Undo',
				templateId: 'road_runner',
				sourceSetIds: [setA],
				config: { ...RR_CONFIG, trapLimit: 4 },
				teams: RR_TEAMS
			});
			const loaded = await t.query(api.games.sessions.getSession, { sessionId });
			const initial = expectRoadRunnerState(loaded.state);
			const trapItem = {
				id: 'trap-test',
				nodeId: 2,
				visual: 'crate' as const,
				payload: { kind: 'trap' as const, trapKind: 'anvil' as const, penalty: -10 }
			};
			await t.run(async (ctx) => {
				await ctx.db.patch(sessionId, {
					state: {
						...initial,
						teams: initial.teams.map((team, idx) =>
							idx === 0 ? { ...team, score: 20 } : { ...team }
						),
						items: [trapItem],
						nextItemSeq: 2,
						phase: { kind: 'ready_to_roll', consumedQuestion: true }
					}
				});
			});

			await t.mutation(api.games.sessions.playRoadRunnerActionMutation, {
				sessionId,
				action: { kind: 'roll_dice' }
			});
			let state = expectRoadRunnerState(
				(await t.query(api.games.sessions.getSession, { sessionId })).state
			);
			if (state.phase.kind !== 'moving') throw new Error('Expected moving phase');
			expect(state.phase.reachableNodes).toContain(2);
			await t.mutation(api.games.sessions.playRoadRunnerActionMutation, {
				sessionId,
				action: { kind: 'move_to_node', targetNodeId: 2 }
			});
			state = expectRoadRunnerState(
				(await t.query(api.games.sessions.getSession, { sessionId })).state
			);
			if (state.phase.kind !== 'reveal') throw new Error('Expected reveal phase');
			expect(state.phase.outcomeKind).toBe('anvil_trap');
			expect(state.phase.delta).toBe(-10);
			expect(state.phase.resetToStart).toBe(true);
			expect(state.roadRunnerNode).toBe(1);
			expect(state.trapsTriggered).toBe(1);
			expect(state.teams[0].score).toBe(10);
			expect(state.items).toHaveLength(10);
			expect(state.items.some((item) => item.nodeId === 2)).toBe(false);

			await t.mutation(api.games.sessions.teacherOverrideMutation, {
				sessionId,
				action: { kind: 'undo' }
			});
			state = expectRoadRunnerState(
				(await t.query(api.games.sessions.getSession, { sessionId })).state
			);
			expect(state.phase).toEqual({ kind: 'board' });
			expect(state.roadRunnerNode).toBe(1);
			expect(state.trapsTriggered).toBe(0);
			expect(state.teams[0].score).toBe(20);
			expect(state.items).toEqual([trapItem]);

			await t.mutation(api.games.sessions.teacherOverrideMutation, {
				sessionId,
				action: { kind: 'adjust_score', teamIndex: 1, delta: 7 }
			});
			await t.mutation(api.games.sessions.teacherOverrideMutation, {
				sessionId,
				action: { kind: 'set_team_member_turn', teamIndex: 0, memberIndex: 2 }
			});
			state = expectRoadRunnerState(
				(await t.query(api.games.sessions.getSession, { sessionId })).state
			);
			expect(state.teams[1].score).toBe(7);
			expect(state.teams[0].memberTurnIndex).toBe(2);

			await t.mutation(api.games.sessions.teacherOverrideMutation, {
				sessionId,
				action: { kind: 'finish_game' }
			});
			const finished = await t.query(api.games.sessions.getSession, { sessionId });
			expect(finished.status).toBe('finished');
			expect(expectRoadRunnerState(finished.state).phase).toEqual({
				kind: 'podium',
				endedByTraps: false
			});
		});

		it('replays Road Runner from deleted-set snapshots and awards classroom winners', async () => {
			const { t, setA, storageId } = await setupSessionWorld();
			const sessionId = await t.mutation(api.games.sessions.launchSession, {
				title: 'RR Replay',
				templateId: 'road_runner',
				sourceSetIds: [setA],
				config: RR_CONFIG,
				teams: RR_TEAMS
			});
			const launched = await t.query(api.games.sessions.getSession, { sessionId });
			expect(launched.imageUrls[storageId]).toBeTruthy();
			await t.mutation(api.games.sessions.teacherOverrideMutation, {
				sessionId,
				action: { kind: 'adjust_score', teamIndex: 0, delta: 12 }
			});
			await t.mutation(api.games.sets.deleteSet, { setId: setA });

			await t.mutation(api.games.sessions.playAgain, { sessionId });
			const replayed = await t.query(api.games.sessions.getSession, { sessionId });
			expect(replayed.status).toBe('active');
			expect(replayed.imageUrls[storageId]).toBeTruthy();
			const replayedState = expectRoadRunnerState(replayed.state);
			expect(replayedState.phase).toEqual({ kind: 'board' });
			expect(replayedState.questionIndex).toBe(0);
			expect(replayedState.questions).toHaveLength(1);
			expect(replayedState.questions[0].imageStorageId).toBe(storageId);
			expect(replayedState.teams.every((team) => team.score === 0)).toBe(true);
			expect(replayedState.items).toHaveLength(10);

			// Classroom award path works for Road Runner sessions too
			const t2 = await convexTest(schema, modules);
			await seedEslStaff(t2, {
				authId: 'game-admin',
				name: 'Admin',
				eslRole: 'admin',
				signIn: true
			});
			await t2.mutation(api.esl.semesters.create, {
				year: '2025-2026',
				term: 'S1',
				startDate: '2025-09-01',
				eslRoomLimit: 'E'
			});
			const { cohortId, classIds } = await t2.mutation(api.esl.cohorts.create, {
				year: '2025-2026',
				grade: 7,
				level: 'Elementary',
				classNumber: '1'
			});
			const classId = classIds[0];
			const teacherId = await seedEslStaff(t2, {
				authId: 'teacher-a',
				name: 'Alice',
				eslRole: 'teacher',
				signIn: false
			});
			await t2.mutation(api.esl.classes.assignTeacher, { id: classId, teacherId });
			mockAuthUser({ authId: 'teacher-a' });
			const studentId = await t2.run((ctx) =>
				ctx.db.insert('esl_students', {
					cohortId,
					schoolStudentId: '30001',
					englishName: 'Mia',
					chineseName: 'Mia',
					chineseClass: '01',
					status: 'active',
					enrolledAt: Date.now()
				})
			);
			const awardSet = await t2.mutation(api.games.sets.createSet, {
				title: 'RR Award Set',
				visibility: 'shared'
			});
			await t2.mutation(api.games.questions.createQuestion, {
				setId: awardSet,
				kind: 'multiple_choice',
				prompt: '2 + 2?',
				options: ['4', '5'],
				correctIndices: [0]
			});
			const classSessionId = await t2.mutation(api.games.sessions.launchSession, {
				title: 'RR Class Session',
				templateId: 'road_runner',
				sourceSetIds: [awardSet],
				eslClassId: classId,
				config: RR_CONFIG,
				teams: RR_TEAMS,
				teamRosters: [{ teamId: 't1', memberStudentIds: [studentId], memberNames: ['Mia'] }]
			});
			const awarded = await t2.mutation(api.games.sessions.awardClassroomWinners, {
				sessionId: classSessionId,
				teamIds: ['t1'],
				points: 2,
				date: '2025-09-02'
			});
			expect(awarded).toEqual({ awardedStudentCount: 1, points: 2 });
			const classSession = await t2.query(api.esl.classroom.getSession, {
				classId,
				date: '2025-09-02'
			});
			expect(classSession?.entries.find((entry) => entry.studentId === studentId)?.game).toBe(2);
			const awardedGame = await t2.query(api.games.sessions.getSession, {
				sessionId: classSessionId
			});
			expect(awardedGame.classroomAward).toMatchObject({
				classId,
				date: '2025-09-02',
				teamIds: ['t1'],
				points: 2
			});
		});
	});

	describe('Boss Battle sessions', () => {
		it('runs launch -> ask_question -> submit MC -> choose_move -> continue -> wrong -> boss_turn -> undo -> playAgain', async () => {
			const t = await convexTest(schema, modules);
			await seedEslStaff(t, {
				authId: 'teacher-bb',
				name: 'Boss Teacher',
				eslRole: 'teacher',
				signIn: true
			});

			const setId = await t.mutation(api.games.sets.createSet, {
				title: 'Boss Vocab',
				visibility: 'private'
			});
			await t.mutation(api.games.questions.createQuestion, {
				setId,
				kind: 'multiple_choice',
				prompt: 'Pick right',
				options: ['Right', 'Wrong'],
				correctIndices: [0],
				keepOptionOrder: true
			});
			await t.mutation(api.games.questions.createQuestion, {
				setId,
				kind: 'multiple_choice',
				prompt: 'Pick right 2',
				options: ['Right', 'Wrong'],
				correctIndices: [0],
				keepOptionOrder: true
			});

			const sessionId = await t.mutation(api.games.sessions.launchSession, {
				title: 'G8 Boss Raid',
				templateId: 'boss_battle',
				sourceSetIds: [setId],
				config: {
					templateId: 'boss_battle',
					difficulty: 'quick',
					shieldMax: 5,
					enrageEnabled: true,
					recycleQuestions: true,
					defaultTeamCount: 2
				},
				teams: [
					{ id: 't1', name: 'Red Sharks', mascotId: 'blaze', color: '#ef4444' },
					{ id: 't2', name: 'Blue Bolts', mascotId: 'nova', color: '#3b82f6' }
				]
			});

			const listed = await t.query(api.games.sessions.listMySessions, {});
			const summary = listed.find((s) => s._id === sessionId);
			expect(summary).toMatchObject({
				templateId: 'boss_battle',
				bossHp: 200,
				bossMaxHp: 200,
				bossStageIndex: 0,
				bossStageCount: 3
			});

			// Ask -> correct MC -> Power Strike -> continue
			await t.mutation(api.games.sessions.playBossBattleActionMutation, {
				sessionId,
				action: { kind: 'ask_question' }
			});
			await t.mutation(api.games.sessions.submitMcAnswerMutation, {
				sessionId,
				optionIndex: 0
			});
			await t.mutation(api.games.sessions.playBossBattleActionMutation, {
				sessionId,
				action: { kind: 'choose_move', moveId: 'strike' }
			});
			let loaded = await t.query(api.games.sessions.getSession, { sessionId });
			let state = expectBossBattleState(loaded.state);
			expect(state.bossHp).toBe(100);
			expect(state.bossStageIndex).toBe(0);
			expect(state.teams[0].score).toBe(100);
			await t.mutation(api.games.sessions.playBossBattleActionMutation, {
				sessionId,
				action: { kind: 'continue_after_resolve' }
			});

			// Ask -> wrong MC -> end_turn (boss slam!) -> undo
			await t.mutation(api.games.sessions.playBossBattleActionMutation, {
				sessionId,
				action: { kind: 'ask_question' }
			});
			await t.mutation(api.games.sessions.submitMcAnswerMutation, {
				sessionId,
				optionIndex: 1
			});
			await t.mutation(api.games.sessions.resolveWrongAnswerMutation, {
				sessionId,
				resolution: { kind: 'end_turn' }
			});
			loaded = await t.query(api.games.sessions.getSession, { sessionId });
			state = expectBossBattleState(loaded.state);
			expect(state.bossEnraged).toBe(true);
			expect(state.partyShield).toBe(3);
			expect(state.phase.kind).toBe('boss_turn');

			await t.mutation(api.games.sessions.teacherOverrideMutation, {
				sessionId,
				action: { kind: 'undo' }
			});
			loaded = await t.query(api.games.sessions.getSession, { sessionId });
			state = expectBossBattleState(loaded.state);
			expect(state.partyShield).toBe(5);

			// playAgain resets boss HP, stage index, and shields cleanly
			await t.mutation(api.games.sessions.playAgain, { sessionId });
			loaded = await t.query(api.games.sessions.getSession, { sessionId });
			state = expectBossBattleState(loaded.state);
			expect(state.bossHp).toBe(200);
			expect(state.bossMaxHp).toBe(200);
			expect(state.bossStageIndex).toBe(0);
			expect(state.partyShield).toBe(5);
			expect(state.phase.kind).toBe('arena');
		});
	});
});
