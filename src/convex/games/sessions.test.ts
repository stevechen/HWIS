import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { convexTest, mockAuthUser, modules, seedEslStaff } from '../test.setup';
import { api } from '../_generated/api';
import schema from '../schema';
import { ESL_SNAPSHOT_TABLES } from '../shared/backup_snapshot';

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
		expect(loaded.state.tiles).toHaveLength(2);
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
});
