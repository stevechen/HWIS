import {
	deterministicCharacterForStudent,
	getClassroomCharacter,
	isValidClassroomCharacterId,
	type ClassroomCharacterSpec
} from '$convex/shared/esl_classroom_characters';
import type { TeamState } from '$convex/shared/games/types';

export type BrawlTeamRoster = {
	teamId: string;
	memberStudentIds: readonly string[];
	memberNames: readonly string[];
};

export type ResolvedRosterMember = {
	index: number;
	studentId: string;
	name: string;
	character: ClassroomCharacterSpec;
};

export function speakerIndexForTeam(team: TeamState, memberCount: number): number {
	if (memberCount <= 0) return -1;
	return (((team.memberTurnIndex ?? 0) % memberCount) + memberCount) % memberCount;
}

export function resolveRosterMembers(
	roster: BrawlTeamRoster | undefined,
	studentCharacters?: Readonly<Record<string, string>> | null
): ResolvedRosterMember[] {
	if (!roster || roster.memberNames.length === 0) return [];
	return roster.memberNames.map((name, index) => {
		const studentId = roster.memberStudentIds[index] ?? '';
		const assigned = studentId ? studentCharacters?.[studentId] : undefined;
		const characterId =
			assigned && isValidClassroomCharacterId(assigned)
				? assigned
				: deterministicCharacterForStudent(studentId || name);
		return {
			index,
			studentId,
			name,
			character: getClassroomCharacter(characterId)
		};
	});
}

export function resolveCurrentSpeaker(
	team: TeamState | undefined,
	teamRosters: readonly BrawlTeamRoster[] | null | undefined,
	studentCharacters?: Readonly<Record<string, string>> | null
): ResolvedRosterMember | null {
	if (!team || !teamRosters) return null;
	const roster = teamRosters.find((r) => r.teamId === team.id);
	const members = resolveRosterMembers(roster, studentCharacters);
	const idx = speakerIndexForTeam(team, members.length);
	return idx >= 0 ? (members[idx] ?? null) : null;
}
