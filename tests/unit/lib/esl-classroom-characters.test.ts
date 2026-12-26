import { describe, expect, it } from 'vite-plus/test';
import {
	CLASSROOM_CHARACTERS,
	CLASSROOM_CHARACTER_ASSET_PREFIX,
	STANDARD_CLASSROOM_CHARACTERS,
	UNLOCKABLE_CLASSROOM_CHARACTERS,
	assignMissingStudentCharacters,
	deterministicCharacterForStudent,
	effectiveCharacterRedeemCost,
	getClassroomCharacter,
	isValidClassroomCharacterId,
	rerollAllStudentCharacters,
	resolveCharacterAssignmentChange
} from '../../../src/convex/shared/esl_classroom_characters';

describe('esl_classroom_characters', () => {
	it('defines 64 unique characters (36 standard + 28 unlockable special models)', () => {
		expect(CLASSROOM_CHARACTERS).toHaveLength(64);
		expect(STANDARD_CLASSROOM_CHARACTERS).toHaveLength(36);
		expect(UNLOCKABLE_CLASSROOM_CHARACTERS).toHaveLength(28);

		for (const removedId of ['bunny_duo', 'gecko_buddy', 'king_crab']) {
			expect(isValidClassroomCharacterId(removedId)).toBe(false);
		}

		const unlockableIds = new Set(UNLOCKABLE_CLASSROOM_CHARACTERS.map((c) => c.id));
		for (const id of [
			'mini_knight',
			'scout_bot',
			'spooky_cat',
			'mocha_cat',
			'samurai',
			'colobus',
			'mecha_boss',
			'spider_bot',
			'boo_ghost',
			'guard_bot',
			'utility_robot'
		]) {
			expect(unlockableIds.has(id)).toBe(true);
		}
		for (const character of UNLOCKABLE_CLASSROOM_CHARACTERS) {
			expect(character.modelPath?.startsWith(`${CLASSROOM_CHARACTER_ASSET_PREFIX}/models/`)).toBe(
				true
			);
		}

		const ids = new Set(CLASSROOM_CHARACTERS.map((c) => c.id));
		expect(ids.size).toBe(64);
		for (const character of CLASSROOM_CHARACTERS) {
			expect(character.thumbnailPath).toBe(`/classroom/thumbnails/${character.id}.webp`);
			expect(isValidClassroomCharacterId(character.id)).toBe(true);
		}
		expect(isValidClassroomCharacterId('nonexistent_char')).toBe(false);
		expect(getClassroomCharacter('missing_id').id).toBe(STANDARD_CLASSROOM_CHARACTERS[0].id);
	});

	it('computes effective redeem cost for standard vs unlockable characters', () => {
		const cat = getClassroomCharacter('cat');
		const knight = getClassroomCharacter('mini_knight');
		expect(effectiveCharacterRedeemCost(cat, 15)).toBe(15);
		expect(effectiveCharacterRedeemCost(knight, 15)).toBe(30);
		expect(effectiveCharacterRedeemCost(knight, 45)).toBe(45);
	});

	it('never assigns unlockables during deterministic fallback, auto-seed, or reroll', () => {
		const unlockableIds = new Set(UNLOCKABLE_CLASSROOM_CHARACTERS.map((c) => c.id));
		const studentIds = Array.from({ length: 42 }, (_, i) => `stu_${i}`);

		for (const id of studentIds) {
			expect(unlockableIds.has(deterministicCharacterForStudent(id))).toBe(false);
		}
		expect(deterministicCharacterForStudent('stu_1')).toBe(
			deterministicCharacterForStudent('stu_1')
		);

		const seeded = assignMissingStudentCharacters({
			studentIds,
			existing: { stu_0: 'mini_knight', stu_bad: 'deleted_model' },
			rng: () => 0.25
		});
		expect(seeded.changed).toBe(true);
		// Valid unlockable already owned by a student is preserved!
		expect(seeded.next.stu_0).toBe('mini_knight');
		// Invalid assignment is dropped
		expect('stu_bad' in seeded.next).toBe(false);
		// Newly assigned students never receive unlockables
		for (let i = 1; i < studentIds.length; i++) {
			expect(unlockableIds.has(seeded.next[`stu_${i}`])).toBe(false);
		}

		// Calling again with all students valid is a no-op
		const repeat = assignMissingStudentCharacters({
			studentIds,
			existing: seeded.next
		});
		expect(repeat.changed).toBe(false);

		const rerolled = rerollAllStudentCharacters({ studentIds: studentIds.slice(0, 36) });
		expect(new Set(Object.values(rerolled)).size).toBe(36);
		for (const charId of Object.values(rerolled)) {
			expect(unlockableIds.has(charId)).toBe(false);
		}
	});

	it('enforces strict uniqueness on redeem and supports 1-click swap for teachers', () => {
		const existing = {
			stu_1: 'cat',
			stu_2: 'dog_invalid',
			stu_3: 'panda'
		};

		// Same character rejected
		expect(
			resolveCharacterAssignmentChange({
				existing,
				activeStudentIds: ['stu_1', 'stu_3'],
				studentId: 'stu_1',
				characterId: 'cat',
				mode: 'strict_unique'
			})
		).toEqual({ ok: false, error: 'Student already has this character.' });

		// Taken character rejected in strict_unique mode
		expect(
			resolveCharacterAssignmentChange({
				existing,
				activeStudentIds: ['stu_1', 'stu_3'],
				studentId: 'stu_1',
				characterId: 'panda',
				mode: 'strict_unique'
			})
		).toEqual({ ok: false, error: 'That character is already taken by another student.' });

		// Inactive/former student does NOT block character reuse
		const reuseFromInactive = resolveCharacterAssignmentChange({
			existing: { stu_1: 'cat', stu_former: 'dragon' },
			activeStudentIds: ['stu_1'],
			studentId: 'stu_1',
			characterId: 'dragon',
			mode: 'strict_unique'
		});
		expect(reuseFromInactive).toEqual({
			ok: true,
			next: { stu_1: 'dragon', stu_former: 'dragon' },
			swappedWithStudentId: null
		});

		// Teacher swap exchanges both students cleanly
		const swapped = resolveCharacterAssignmentChange({
			existing: { stu_1: 'cat', stu_3: 'panda' },
			activeStudentIds: ['stu_1', 'stu_3'],
			studentId: 'stu_1',
			characterId: 'panda',
			mode: 'allow_swap'
		});
		expect(swapped).toEqual({
			ok: true,
			next: { stu_1: 'panda', stu_3: 'cat' },
			swappedWithStudentId: 'stu_3'
		});
	});
});
