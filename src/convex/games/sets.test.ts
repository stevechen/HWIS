import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { convexTest, mockAuthUser, modules, seedEslStaff, seedUser } from '../test.setup';
import { api } from '../_generated/api';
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
});
