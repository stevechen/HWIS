import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { convexTest, mockAuthUser, modules, seedEslStaff, seedUser } from '../test.setup';
import { api, internal } from '../_generated/api';
import schema from '../schema';
import { buildSnapshot, ESL_SNAPSHOT_TABLES } from '../shared/backup_snapshot';
import { applyEslRestore } from '../shared/restore_plan';

afterEach(() => {
	vi.restoreAllMocks();
});

async function setupWorld() {
	const t = await convexTest(schema, modules);
	const teacherAId = await seedEslStaff(t, {
		authId: 'esl-teacher-a',
		name: 'Alice Teacher',
		eslRole: 'teacher',
		signIn: true
	});
	const teacherBId = await seedEslStaff(t, {
		authId: 'esl-teacher-b',
		name: 'Bob Teacher',
		eslRole: 'teacher',
		signIn: false
	});
	const adminId = await seedEslStaff(t, {
		authId: 'esl-admin',
		name: 'Carol Admin',
		eslRole: 'admin',
		signIn: false
	});
	const intlId = await seedUser(t, {
		authId: 'intl-teacher',
		name: 'Dan Intl',
		role: 'teacher',
		status: 'active',
		departmentRoles: { international: 'teacher' }
	});
	return { t, teacherAId, teacherBId, adminId, intlId };
}

describe('Review Games question sets & access control', () => {
	it('saves an empty set and creates validated mixed questions with attached media', async () => {
		const { t } = await setupWorld();
		const empty = await t.mutation(api.games.sets.saveSetWithQuestions, {
			title: 'Empty Draft',
			visibility: 'private',
			tags: [],
			questions: []
		});
		expect(empty.questionCount).toBe(0);

		const imageStorageId = await t.run((ctx) =>
			ctx.storage.store(new Blob(['image'], { type: 'image/png' }))
		);
		const created = await t.mutation(api.games.sets.saveSetWithQuestions, {
			title: 'Mixed Draft',
			visibility: 'shared',
			tags: ['vocab'],
			questions: [
				{ kind: 'multiple_choice', prompt: 'Pick one', options: ['A', 'B'], correctIndices: [1] },
				{ kind: 'open_prompt', prompt: 'Describe it', modelAnswer: 'A red ball.', imageStorageId }
			]
		});
		const loaded = await t.query(api.games.sets.getSetWithQuestions, { setId: created.setId });
		expect(loaded.questions).toHaveLength(2);
		expect(loaded.questions[0].options).toEqual(['A', 'B']);
		expect(loaded.questions[1].imageUrl).toBeTruthy();
		const refs = await t.run((ctx) => ctx.db.query('game_media_refs').collect());
		expect(refs.some((ref) => ref.storageId === imageStorageId)).toBe(true);
	});

	it('atomically edits questions, media, order, and shared media references', async () => {
		const { t } = await setupWorld();
		const oldImage = await t.run((ctx) => ctx.storage.store(new Blob(['old'])));
		const replacementImage = await t.run((ctx) => ctx.storage.store(new Blob(['new'])));
		const sharedImage = await t.run((ctx) => ctx.storage.store(new Blob(['shared'])));
		const source = await t.mutation(api.games.sets.saveSetWithQuestions, {
			title: 'Source',
			visibility: 'shared',
			tags: [],
			questions: [
				{
					kind: 'open_prompt',
					prompt: 'Keep and replace',
					modelAnswer: 'Answer',
					imageStorageId: oldImage
				},
				{ kind: 'open_prompt', prompt: 'Remove', modelAnswer: 'Answer' },
				{
					kind: 'open_prompt',
					prompt: 'Shared image',
					modelAnswer: 'Answer',
					imageStorageId: sharedImage
				}
			]
		});
		mockAuthUser({ authId: 'esl-teacher-b' });
		const remixId = await t.mutation(api.games.sets.duplicateSet, { setId: source.setId });
		mockAuthUser({ authId: 'esl-teacher-a' });
		const before = await t.query(api.games.sets.getSetWithQuestions, { setId: source.setId });
		const edited = await t.mutation(api.games.sets.saveSetWithQuestions, {
			setId: source.setId,
			title: 'Edited',
			visibility: 'shared',
			tags: ['updated'],
			questions: [
				{
					questionId: before.questions[2]._id,
					kind: 'open_prompt',
					prompt: 'Shared image',
					modelAnswer: 'Answer',
					imageStorageId: sharedImage
				},
				{
					questionId: before.questions[0]._id,
					kind: 'open_prompt',
					prompt: 'Keep and replace',
					modelAnswer: 'Edited answer',
					imageStorageId: replacementImage
				},
				{ kind: 'multiple_choice', prompt: 'New', options: ['Yes', 'No'], correctIndices: [0] }
			]
		});
		expect(edited.questionCount).toBe(3);
		const after = await t.query(api.games.sets.getSetWithQuestions, { setId: source.setId });
		expect(after.questions.map((q) => q.prompt)).toEqual([
			'Shared image',
			'Keep and replace',
			'New'
		]);
		expect(await t.run((ctx) => ctx.storage.getUrl(oldImage))).toBeTruthy();
		expect(await t.run((ctx) => ctx.storage.getUrl(replacementImage))).toBeTruthy();
		expect(await t.run((ctx) => ctx.storage.getUrl(sharedImage))).toBeTruthy();
		mockAuthUser({ authId: 'esl-teacher-b' });
		await t.mutation(api.games.sets.saveSetWithQuestions, {
			setId: remixId,
			title: 'Remove shared image',
			visibility: 'private',
			tags: [],
			questions: (await t.query(api.games.sets.getSetWithQuestions, { setId: remixId })).questions
				.filter((q) => q.imageStorageId !== oldImage)
				.map((q) => ({
					questionId: q._id,
					kind: q.kind,
					prompt: q.prompt,
					modelAnswer: q.modelAnswer
				}))
		});
		expect(await t.run((ctx) => ctx.storage.getUrl(oldImage))).toBeNull();
		expect(await t.run((ctx) => ctx.storage.getUrl(sharedImage))).toBeTruthy();
	});

	it('enforces edit authorization and rolls back invalid payloads and IDs', async () => {
		const { t } = await setupWorld();
		const created = await t.mutation(api.games.sets.saveSetWithQuestions, {
			title: 'Stable',
			visibility: 'shared',
			tags: [],
			questions: [{ kind: 'open_prompt', prompt: 'Question', modelAnswer: 'Answer' }]
		});
		const original = await t.query(api.games.sets.getSetWithQuestions, { setId: created.setId });
		mockAuthUser({ authId: 'esl-teacher-b' });
		await expect(
			t.mutation(api.games.sets.saveSetWithQuestions, {
				setId: created.setId,
				title: 'Unauthorized',
				visibility: 'shared',
				tags: [],
				questions: []
			})
		).rejects.toThrow();
		mockAuthUser({ authId: 'esl-admin' });
		await t.mutation(api.games.sets.saveSetWithQuestions, {
			setId: created.setId,
			title: 'Admin edit',
			visibility: 'shared',
			tags: [],
			questions: original.questions.map((q) => ({
				questionId: q._id,
				kind: q.kind,
				prompt: q.prompt,
				modelAnswer: q.modelAnswer
			}))
		});
		const afterAdmin = await t.query(api.games.sets.getSetWithQuestions, { setId: created.setId });
		await expect(
			t.mutation(api.games.sets.saveSetWithQuestions, {
				setId: created.setId,
				title: 'Broken',
				visibility: 'shared',
				tags: [],
				questions: [
					{ kind: 'open_prompt', prompt: 'Valid', modelAnswer: 'Fine' },
					{ kind: 'open_prompt', prompt: 'Invalid', modelAnswer: '  ' }
				]
			})
		).rejects.toThrow('Question 2:');
		await expect(
			t.mutation(api.games.sets.saveSetWithQuestions, {
				setId: created.setId,
				title: 'Two books',
				visibility: 'shared',
				tags: ['oxford discover 2', 'stretch 1'],
				questions: []
			})
		).rejects.toThrow('at most one book tag');
		await expect(
			t.mutation(api.games.sets.saveSetWithQuestions, {
				title: 'Bad ID',
				visibility: 'private',
				tags: [],
				questions: [
					{
						questionId: afterAdmin.questions[0]._id,
						kind: 'open_prompt',
						prompt: 'Q',
						modelAnswer: 'A'
					}
				]
			})
		).rejects.toThrow('cannot include existing question IDs');
		await expect(
			t.mutation(api.games.sets.saveSetWithQuestions, {
				setId: created.setId,
				title: 'Duplicate',
				visibility: 'shared',
				tags: [],
				questions: [
					{
						questionId: afterAdmin.questions[0]._id,
						kind: 'open_prompt',
						prompt: 'Q1',
						modelAnswer: 'A'
					},
					{
						questionId: afterAdmin.questions[0]._id,
						kind: 'open_prompt',
						prompt: 'Q2',
						modelAnswer: 'A'
					}
				]
			})
		).rejects.toThrow('unique');
		const final = await t.query(api.games.sets.getSetWithQuestions, { setId: created.setId });
		expect(final.set.title).toBe('Admin edit');
		expect(final.questions.map((q) => q._id)).toEqual(afterAdmin.questions.map((q) => q._id));
	});

	it('blocks anonymous, pending, and international-only callers and allows ESL staff + super', async () => {
		const { t } = await setupWorld();
		await seedUser(t, {
			authId: 'pending-esl',
			role: 'teacher',
			status: 'pending',
			departmentRoles: { esl: 'teacher' }
		});
		await seedUser(t, {
			authId: 'super-user',
			role: 'super',
			status: 'active'
		});

		mockAuthUser(null);
		await expect(t.query(api.games.sets.listMySets, {})).rejects.toThrow();

		mockAuthUser({ authId: 'pending-esl' });
		await expect(t.query(api.games.sets.listMySets, {})).rejects.toThrow();

		mockAuthUser({ authId: 'intl-teacher' });
		await expect(t.query(api.games.sets.listMySets, {})).rejects.toThrow();

		mockAuthUser({ authId: 'esl-teacher-a' });
		expect(await t.query(api.games.sets.listMySets, {})).toEqual([]);

		mockAuthUser({ authId: 'super-user' });
		expect(await t.query(api.games.sets.listMySets, {})).toEqual([]);
	});

	it('enforces private vs shared visibility, duplicate/remix ownership, and ESL admin moderation', async () => {
		const { t } = await setupWorld();

		// Teacher A creates a private set
		const setId = await t.mutation(api.games.sets.createSet, {
			title: 'G8 Unit 3 Vocab',
			description: 'Weather and climate words',
			units: [3, 1, 3],
			tags: ['Oxford Discover 4', 'weather', 'oxford discover 4']
		});

		await t.mutation(api.games.questions.createQuestion, {
			setId,
			kind: 'multiple_choice',
			prompt: 'Which words describe heavy rain?',
			options: ['Drizzle', 'Downpour', 'Cloudburst', 'Breeze'],
			correctIndices: [1, 2],
			keepOptionOrder: true
		});

		// Teacher B cannot read or edit private set
		mockAuthUser({ authId: 'esl-teacher-b' });
		await expect(t.query(api.games.sets.getSetWithQuestions, { setId })).rejects.toThrow();
		await expect(
			t.mutation(api.games.sets.updateSet, { setId, title: 'Hijacked' })
		).rejects.toThrow();
		expect(await t.query(api.games.sets.listLibrarySets, {})).toEqual([]);

		// Teacher A shares the set
		mockAuthUser({ authId: 'esl-teacher-a' });
		await t.mutation(api.games.sets.updateSet, { setId, visibility: 'shared' });

		// Teacher B discovers it via filters, reads it, cannot edit/delete, and remixes a private copy
		mockAuthUser({ authId: 'esl-teacher-b' });
		const byBookAndUnit = await t.query(api.games.sets.listLibrarySets, {
			tag: 'oxford discover 4',
			unit: 3,
			search: 'climate'
		});
		expect(byBookAndUnit).toHaveLength(1);
		expect(byBookAndUnit[0].tags).toEqual(['oxford discover 4', 'weather']);
		expect(byBookAndUnit[0].units).toEqual([1, 3]);
		expect(byBookAndUnit[0].canEdit).toBe(false);
		expect(byBookAndUnit[0].authorName).toBe('Alice Teacher');

		expect(await t.query(api.games.sets.listLibrarySets, { unit: 9 })).toHaveLength(0);
		await expect(
			t.mutation(api.games.sets.createSet, { title: 'Bad Unit', units: [13] })
		).rejects.toThrow('1 to 12');
		await expect(t.mutation(api.games.sets.updateSet, { setId, title: 'Nope' })).rejects.toThrow();
		await expect(t.mutation(api.games.sets.deleteSet, { setId })).rejects.toThrow();

		const copyId = await t.mutation(api.games.sets.duplicateSet, { setId });
		const copy = await t.query(api.games.sets.getSetWithQuestions, { setId: copyId });
		expect(copy.set.visibility).toBe('private');
		expect(copy.set.canEdit).toBe(true);
		expect(copy.set.units).toEqual([1, 3]);
		expect(copy.set.forkedFromSetId).toBe(setId);
		expect(copy.set.forkedFromAuthorName).toBe('Alice Teacher');
		expect(copy.questions).toHaveLength(1);
		expect(copy.questions[0].correctIndices).toEqual([1, 2]);
		expect(copy.questions[0].keepOptionOrder).toBe(true);

		// ESL admin can moderate (edit and delete) teacher A's shared set
		mockAuthUser({ authId: 'esl-admin' });
		await t.mutation(api.games.sets.updateSet, { setId, title: 'G8 Unit 3 Vocab (Reviewed)' });
		const updated = await t.query(api.games.sets.getSetWithQuestions, { setId });
		expect(updated.set.title).toBe('G8 Unit 3 Vocab (Reviewed)');
		await t.mutation(api.games.sets.deleteSet, { setId });

		await expect(t.query(api.games.sets.getSetWithQuestions, { setId })).rejects.toThrow();
	});

	it('supports MC + open prompt authoring, validation, reordering, and transactional counts', async () => {
		const { t } = await setupWorld();
		const setId = await t.mutation(api.games.sets.createSet, { title: 'Unit 4 Mixed' });

		await expect(
			t.mutation(api.games.questions.createQuestion, {
				setId,
				kind: 'multiple_choice',
				prompt: 'Bad options',
				options: ['Only one'],
				correctIndices: [0]
			})
		).rejects.toThrow();

		await expect(
			t.mutation(api.games.questions.createQuestion, {
				setId,
				kind: 'multiple_choice',
				prompt: 'No correct answer',
				options: ['A', 'B'],
				correctIndices: []
			})
		).rejects.toThrow();

		await expect(
			t.mutation(api.games.questions.createQuestion, {
				setId,
				kind: 'open_prompt',
				prompt: 'Describe the picture',
				modelAnswer: '   '
			})
		).rejects.toThrow();

		const q1 = await t.mutation(api.games.questions.createQuestion, {
			setId,
			kind: 'multiple_choice',
			prompt: 'Past tense of go?',
			options: ['goed', 'went', 'gone'],
			correctIndices: [1]
		});
		const q2 = await t.mutation(api.games.questions.createQuestion, {
			setId,
			kind: 'open_prompt',
			prompt: 'Make a sentence with "usually".',
			modelAnswer: 'I usually walk to school.'
		});

		let loaded = await t.query(api.games.sets.getSetWithQuestions, { setId });
		expect(loaded.set.questionCount).toBe(2);
		expect(loaded.questions.map((q) => q._id)).toEqual([q1, q2]);

		await t.mutation(api.games.questions.reorderQuestions, {
			setId,
			orderedQuestionIds: [q2, q1]
		});
		loaded = await t.query(api.games.sets.getSetWithQuestions, { setId });
		expect(loaded.questions.map((q) => q._id)).toEqual([q2, q1]);

		await expect(
			t.mutation(api.games.questions.reorderQuestions, {
				setId,
				orderedQuestionIds: [q1, q1]
			})
		).rejects.toThrow();

		await t.mutation(api.games.questions.deleteQuestion, { questionId: q2 });
		loaded = await t.query(api.games.sets.getSetWithQuestions, { setId });
		expect(loaded.set.questionCount).toBe(1);
		expect(loaded.questions[0]._id).toBe(q1);
		expect(loaded.questions[0].order).toBe(0);
	});

	it('reference-counts image blobs across remixed copies and sweeps only when unreferenced', async () => {
		const { t } = await setupWorld();
		const storageId = await t.run((ctx) =>
			ctx.storage.store(new Blob(['fake-image-bytes'], { type: 'image/webp' }))
		);

		const setId = await t.mutation(api.games.sets.createSet, {
			title: 'Picture Prompts',
			visibility: 'shared'
		});
		await t.mutation(api.games.questions.createQuestion, {
			setId,
			kind: 'open_prompt',
			prompt: 'What is happening?',
			modelAnswer: 'A cat is sleeping.',
			imageStorageId: storageId
		});

		// Referenced upload cannot be discarded
		expect(await t.mutation(api.games.media.discardUnusedUpload, { storageId })).toEqual({
			deleted: false
		});

		// Teacher B duplicates the shared set — blob now has 2 refs
		mockAuthUser({ authId: 'esl-teacher-b' });
		const copyId = await t.mutation(api.games.sets.duplicateSet, { setId });

		// Teacher A deletes the original set — blob stays alive for Teacher B's copy
		mockAuthUser({ authId: 'esl-teacher-a' });
		await t.mutation(api.games.sets.deleteSet, { setId });
		const stillAliveUrl = await t.run((ctx) => ctx.storage.getUrl(storageId));
		expect(stillAliveUrl).toBeTruthy();

		// Teacher B deletes the remix — last ref removed, blob swept from _storage
		mockAuthUser({ authId: 'esl-teacher-b' });
		await t.mutation(api.games.sets.deleteSet, { setId: copyId });
		const deletedUrl = await t.run((ctx) => ctx.storage.getUrl(storageId));
		expect(deletedUrl).toBeNull();

		// Unreferenced upload is deleted cleanly
		const orphanId = await t.run((ctx) =>
			ctx.storage.store(new Blob(['orphan'], { type: 'image/png' }))
		);
		expect(await t.mutation(api.games.media.discardUnusedUpload, { storageId: orphanId })).toEqual({
			deleted: true
		});
		expect(await t.run((ctx) => ctx.storage.getUrl(orphanId))).toBeNull();
	});

	it('keeps game tables excluded from ESL_SNAPSHOT_TABLES and intact across ESL restores', async () => {
		const { t } = await setupWorld();
		const snapshotTables: readonly string[] = ESL_SNAPSHOT_TABLES;
		expect(snapshotTables).not.toContain('game_sets');
		expect(snapshotTables).not.toContain('game_questions');
		expect(snapshotTables).not.toContain('game_media_refs');

		const emptySnapshot = await t.run((ctx) => buildSnapshot(ctx, 'esl'));

		const setId = await t.mutation(api.games.sets.createSet, { title: 'Survives Restore' });
		await t.mutation(api.games.questions.createQuestion, {
			setId,
			kind: 'open_prompt',
			prompt: 'Say hello!',
			modelAnswer: 'Hello!'
		});

		await t.run((ctx) => applyEslRestore(ctx, emptySnapshot));

		const afterRestore = await t.query(api.games.sets.getSetWithQuestions, { setId });
		expect(afterRestore.set.title).toBe('Survives Restore');
		expect(afterRestore.questions).toHaveLength(1);
	});

	it('bulk-imports validated questions, enforces edit authz + 200-row cap, and exports JSON v1', async () => {
		const { t } = await setupWorld();
		const setId = await t.mutation(api.games.sets.createSet, {
			title: 'Bulk Test Set',
			visibility: 'shared',
			units: [2, 4],
			tags: ['oxford discover 2', 'bulk']
		});

		// Teacher B cannot bulk-import into Teacher A's shared set
		mockAuthUser({ authId: 'esl-teacher-b' });
		await expect(
			t.mutation(api.games.questions.bulkImportQuestions, {
				setId,
				questions: [{ kind: 'open_prompt', prompt: 'Hi?', modelAnswer: 'Hello' }]
			})
		).rejects.toThrow();

		// Teacher A bulk-imports MC + Open Prompt
		mockAuthUser({ authId: 'esl-teacher-a' });
		const res = await t.mutation(api.games.questions.bulkImportQuestions, {
			setId,
			questions: [
				{
					kind: 'multiple_choice',
					prompt: 'Choose vowels',
					options: ['A', 'B', 'E'],
					correctIndices: [0, 2],
					keepOptionOrder: true
				},
				{ kind: 'open_prompt', prompt: 'Opposite of tall?', modelAnswer: 'short' }
			]
		});
		expect(res).toEqual({ importedCount: 2, questionCount: 2 });

		// Server re-validates rows
		await expect(
			t.mutation(api.games.questions.bulkImportQuestions, {
				setId,
				questions: [
					{
						kind: 'multiple_choice',
						prompt: 'Broken row',
						options: ['Only one'],
						correctIndices: [0]
					}
				]
			})
		).rejects.toThrow('Question 1');

		// Caps batch at 200
		const tooMany = Array.from({ length: 201 }, (_, i) => ({
			kind: 'open_prompt' as const,
			prompt: `Q${i}`,
			modelAnswer: `A${i}`
		}));
		await expect(
			t.mutation(api.games.questions.bulkImportQuestions, { setId, questions: tooMany })
		).rejects.toThrow('200');

		// Teacher B can export readable shared set as JSON v1
		mockAuthUser({ authId: 'esl-teacher-b' });
		const exported = await t.query(api.games.sets.exportSetJson, { setId });
		expect(exported.version).toBe(1);
		expect(exported.set.title).toBe('Bulk Test Set');
		expect(exported.questions).toHaveLength(2);
	});

	it('persists, clears, duplicates, exports, and validates per-question timeLimitSec', async () => {
		const { t } = await setupWorld();
		const setId = await t.mutation(api.games.sets.createSet, {
			title: 'Timed Set',
			visibility: 'shared'
		});

		await expect(
			t.mutation(api.games.questions.createQuestion, {
				setId,
				kind: 'multiple_choice',
				prompt: 'Negative time',
				options: ['A', 'B'],
				correctIndices: [0],
				timeLimitSec: -1
			})
		).rejects.toThrow('0 to 300');

		await expect(
			t.mutation(api.games.questions.createQuestion, {
				setId,
				kind: 'open_prompt',
				prompt: 'Too long',
				modelAnswer: 'Ans',
				timeLimitSec: 301
			})
		).rejects.toThrow('0 to 300');

		await expect(
			t.mutation(api.games.questions.createQuestion, {
				setId,
				kind: 'open_prompt',
				prompt: 'Fractional',
				modelAnswer: 'Ans',
				timeLimitSec: 12.5
			})
		).rejects.toThrow('0 to 300');

		const q1 = await t.mutation(api.games.questions.createQuestion, {
			setId,
			kind: 'multiple_choice',
			prompt: 'Custom MC',
			options: ['Yes', 'No'],
			correctIndices: [0],
			timeLimitSec: 15
		});
		const q2 = await t.mutation(api.games.questions.createQuestion, {
			setId,
			kind: 'open_prompt',
			prompt: 'Untimed Open',
			modelAnswer: 'Free response',
			timeLimitSec: 0
		});
		await t.mutation(api.games.questions.bulkImportQuestions, {
			setId,
			questions: [
				{
					kind: 'multiple_choice',
					prompt: 'Imported timed',
					options: ['1', '2'],
					correctIndices: [1],
					timeLimitSec: 25
				}
			]
		});

		let loaded = await t.query(api.games.sets.getSetWithQuestions, { setId });
		expect(loaded.questions.map((q) => q.timeLimitSec)).toEqual([15, 0, 25]);

		const exported = await t.query(api.games.sets.exportSetJson, { setId });
		expect(exported.questions.map((q) => q.timeLimitSec)).toEqual([15, 0, 25]);

		const copyId = await t.mutation(api.games.sets.duplicateSet, { setId });
		const copy = await t.query(api.games.sets.getSetWithQuestions, { setId: copyId });
		expect(copy.questions.map((q) => q.timeLimitSec)).toEqual([15, 0, 25]);

		await t.mutation(api.games.questions.updateQuestion, {
			questionId: q1,
			clearTimeLimitSec: true
		});
		await t.mutation(api.games.questions.updateQuestion, {
			questionId: q2,
			timeLimitSec: 45
		});
		loaded = await t.query(api.games.sets.getSetWithQuestions, { setId });
		expect(loaded.questions[0].timeLimitSec).toBeUndefined();
		expect(loaded.questions[1].timeLimitSec).toBe(45);
	});

	it('rejects multiple book tags on createSet and tag updates', async () => {
		const { t } = await setupWorld();

		await expect(
			t.mutation(api.games.sets.createSet, {
				title: 'Two Books',
				tags: ['Oxford Discover 2', 'Stretch 1']
			})
		).rejects.toThrow('at most one book tag');

		const setId = await t.mutation(api.games.sets.createSet, {
			title: 'One Book',
			tags: ['oxford discover 2', 'vocab']
		});

		await expect(
			t.mutation(api.games.sets.updateSet, {
				setId,
				tags: ['oxford discover 2', 'stretch 1']
			})
		).rejects.toThrow('at most one book tag');

		const loaded = await t.query(api.games.sets.getSetWithQuestions, { setId });
		expect(loaded.set.tags).toEqual(['oxford discover 2', 'vocab']);
	});

	it('allows non-tag updates on legacy sets with multiple book tags', async () => {
		const { t, teacherAId } = await setupWorld();
		mockAuthUser({ authId: 'esl-teacher-a' });

		const now = Date.now();
		const legacySetId = await t.run((ctx) =>
			ctx.db.insert('game_sets', {
				department: 'esl',
				ownerId: teacherAId,
				title: 'Legacy Two Books',
				visibility: 'private',
				units: [1],
				tags: ['oxford discover 2', 'stretch 1'],
				questionCount: 0,
				createdAt: now,
				updatedAt: now
			})
		);

		await t.mutation(api.games.sets.updateSet, {
			setId: legacySetId,
			visibility: 'shared'
		});

		const shared = await t.query(api.games.sets.getSetWithQuestions, { setId: legacySetId });
		expect(shared.set.visibility).toBe('shared');
		expect(shared.set.tags).toEqual(['oxford discover 2', 'stretch 1']);

		await expect(
			t.mutation(api.games.sets.updateSet, {
				setId: legacySetId,
				tags: ['oxford discover 2', 'stretch 1']
			})
		).rejects.toThrow('at most one book tag');
	});

	it('combines book, topic, unit, and tag filters on my and library listings', async () => {
		const { t } = await setupWorld();
		mockAuthUser({ authId: 'esl-teacher-a' });

		const matchId = await t.mutation(api.games.sets.createSet, {
			title: 'Filter Match',
			visibility: 'shared',
			units: [3],
			tags: ['oxford discover 2', 'vocab', 'midterm']
		});
		await t.mutation(api.games.sets.createSet, {
			title: 'Wrong Unit',
			visibility: 'shared',
			units: [4],
			tags: ['oxford discover 2', 'vocab', 'midterm']
		});
		await t.mutation(api.games.sets.createSet, {
			title: 'Missing Topic',
			visibility: 'shared',
			units: [3],
			tags: ['oxford discover 2', 'midterm']
		});
		await t.mutation(api.games.sets.createSet, {
			title: 'Wrong Book',
			visibility: 'shared',
			units: [3],
			tags: ['stretch 1', 'vocab', 'midterm']
		});

		const filters = {
			book: 'Oxford Discover 2',
			topic: 'Vocab',
			unit: 3,
			tag: 'midterm'
		};

		const mine = await t.query(api.games.sets.listMySets, filters);
		expect(mine.map((s) => s._id)).toEqual([matchId]);

		const relaxedMine = await t.query(api.games.sets.listMySets, {
			book: 'oxford discover 2',
			unit: 3
		});
		expect(relaxedMine).toHaveLength(2);

		mockAuthUser({ authId: 'esl-teacher-b' });
		const library = await t.query(api.games.sets.listLibrarySets, filters);
		expect(library.map((s) => s._id)).toEqual([matchId]);

		const wrongTopic = await t.query(api.games.sets.listLibrarySets, {
			...filters,
			topic: 'grammar'
		});
		expect(wrongTopic).toHaveLength(0);
	});

	it('migrates legacy G10 book tags idempotently across game sets', async () => {
		const { t, teacherAId } = await setupWorld();
		const now = Date.now();

		const legacyOnlyId = await t.run((ctx) =>
			ctx.db.insert('game_sets', {
				department: 'esl',
				ownerId: teacherAId,
				title: 'Legacy Only',
				visibility: 'private',
				tags: ['american english file 1', 'vocab', 'midterm'],
				questionCount: 0,
				createdAt: now,
				updatedAt: now
			})
		);
		const bothOrderOneId = await t.run((ctx) =>
			ctx.db.insert('game_sets', {
				department: 'esl',
				ownerId: teacherAId,
				title: 'Legacy First',
				visibility: 'shared',
				tags: ['american english file 1', 'grammar', 'voices!'],
				questionCount: 0,
				createdAt: now,
				updatedAt: now
			})
		);
		const bothOrderTwoId = await t.run((ctx) =>
			ctx.db.insert('game_sets', {
				department: 'esl',
				ownerId: teacherAId,
				title: 'Current First',
				visibility: 'shared',
				tags: ['voices!', 'grammar', 'american english file 1'],
				questionCount: 0,
				createdAt: now,
				updatedAt: now
			})
		);
		const untouchedId = await t.run((ctx) =>
			ctx.db.insert('game_sets', {
				department: 'esl',
				ownerId: teacherAId,
				title: 'Unrelated',
				visibility: 'private',
				tags: ['oxford discover 2', 'vocab'],
				questionCount: 0,
				createdAt: now,
				updatedAt: now
			})
		);

		expect(await t.mutation(internal.games.sets.migrateLegacyG10BookTag, {})).toEqual({
			scanned: 4,
			updated: 3
		});

		const rows = await t.run((ctx) => ctx.db.query('game_sets').collect());
		const byId = new Map(rows.map((row) => [row._id, row.tags]));
		expect(byId.get(legacyOnlyId)).toEqual(['voices!', 'vocab', 'midterm']);
		expect(byId.get(bothOrderOneId)).toEqual(['voices!', 'grammar']);
		expect(byId.get(bothOrderTwoId)).toEqual(['voices!', 'grammar']);
		expect(byId.get(untouchedId)).toEqual(['oxford discover 2', 'vocab']);

		expect(await t.mutation(internal.games.sets.migrateLegacyG10BookTag, {})).toEqual({
			scanned: 4,
			updated: 0
		});
	});
});
