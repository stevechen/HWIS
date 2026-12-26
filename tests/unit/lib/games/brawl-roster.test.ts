import { describe, expect, it } from 'vite-plus/test';
import {
	deterministicCharacterForStudent,
	resolveRosterStudentCharacters
} from '$convex/shared/esl_classroom_characters';
import {
	resolveCurrentSpeaker,
	resolveRosterMembers,
	speakerIndexForTeam
} from '$lib/games/brawl-roster';
import type { TeamState } from '$convex/shared/games/types';

const TEAM_A: TeamState = {
	id: 't1',
	name: 'Red Sharks',
	mascotId: 'blaze',
	color: '#ef4444',
	score: 20,
	memberTurnIndex: 0
};

describe('brawl roster & student character resolution', () => {
	it('preserves valid persisted characters, skips invalid IDs, and avoids fallback collisions', () => {
		const stu1Fallback = deterministicCharacterForStudent('stu_1');
		const resolved = resolveRosterStudentCharacters({
			studentIds: ['stu_1', 'stu_2', 'stu_3', 'stu_1'],
			persisted: {
				stu_1: 'mini_knight',
				stu_2: 'not_a_real_character',
				other_class_student: stu1Fallback
			}
		});

		expect(resolved.stu_1).toBe('mini_knight');
		expect(resolved.stu_2).not.toBe('not_a_real_character');
		expect(resolved.stu_2).not.toBe('mini_knight');
		expect(resolved.stu_2).not.toBe(stu1Fallback);
		expect(resolved.stu_3).not.toBe(resolved.stu_2);
		expect(Object.keys(resolved).sort()).toEqual(['stu_1', 'stu_2', 'stu_3']);

		// Deterministic when called again with same inputs
		const resolvedAgain = resolveRosterStudentCharacters({
			studentIds: ['stu_1', 'stu_2', 'stu_3'],
			persisted: {
				stu_1: 'mini_knight',
				stu_2: 'not_a_real_character',
				other_class_student: stu1Fallback
			}
		});
		expect(resolvedAgain).toEqual(resolved);
	});

	it('resolves speaker index with modulo wraparound and handles empty rosters', () => {
		expect(speakerIndexForTeam(TEAM_A, 0)).toBe(-1);
		expect(speakerIndexForTeam({ ...TEAM_A, memberTurnIndex: 0 }, 3)).toBe(0);
		expect(speakerIndexForTeam({ ...TEAM_A, memberTurnIndex: 4 }, 3)).toBe(1);
		expect(speakerIndexForTeam({ ...TEAM_A, memberTurnIndex: -1 }, 3)).toBe(2);
	});

	it('resolves roster members with explicit studentCharacters and deterministic fallback', () => {
		const roster = {
			teamId: 't1',
			memberStudentIds: ['s1', 's2'],
			memberNames: ['Alice', 'Bob']
		};
		const members = resolveRosterMembers(roster, { s1: 'fox' });
		expect(members).toHaveLength(2);
		expect(members[0]).toMatchObject({ index: 0, studentId: 's1', name: 'Alice' });
		expect(members[0].character.id).toBe('fox');
		expect(members[1]).toMatchObject({ index: 1, studentId: 's2', name: 'Bob' });
		expect(members[1].character.id).toBe(deterministicCharacterForStudent('s2'));

		expect(resolveRosterMembers(undefined, { s1: 'fox' })).toEqual([]);
	});

	it('resolves the current speaker for a team across turn indices', () => {
		const rosters = [
			{ teamId: 't1', memberStudentIds: ['s1', 's2', 's3'], memberNames: ['Alice', 'Bob', 'Cara'] }
		];
		const speaker = resolveCurrentSpeaker({ ...TEAM_A, memberTurnIndex: 2 }, rosters, {
			s3: 'panda'
		});
		expect(speaker?.name).toBe('Cara');
		expect(speaker?.character.id).toBe('panda');

		expect(resolveCurrentSpeaker({ ...TEAM_A, id: 'missing' }, rosters, {})).toBeNull();
		expect(resolveCurrentSpeaker(TEAM_A, null, {})).toBeNull();
		expect(resolveCurrentSpeaker(undefined, rosters, {})).toBeNull();
	});
});
