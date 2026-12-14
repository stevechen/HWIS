/**
 * Pure schedule-draft engine for `ScheduleCell.svelte`.
 *
 * Houses all timetable draft state transitions, multi-class group gating
 * (delegating to `findGroupScheduleProblems` from `$convex/shared/esl_timetable`),
 * greedy slot solving, room-busy checks, pair divergence flags, and impact lines
 * so they can be verified directly in Node unit tests without booting Chromium.
 */

import {
	ESL_DAYS,
	ESL_PERIODS,
	eslMeetingLabel,
	eslMeetingsPerWeek,
	findGroupScheduleProblems,
	flattenGroupScheduleProblems,
	type EslDay,
	type EslMeetingInput,
	type EslScheduleGroupMember,
	type EslScheduleNeighbour,
	type EslScheduleProblemDetail,
	type EslUnavailableSlot
} from '$convex/shared/esl_timetable';
import type { EslClassType } from '$convex/shared/esl_cohorts';

export type ScheduleDraftClass = {
	classId: string;
	name: string;
	type: EslClassType;
	cohortId: string;
	teacherId?: string;
	room?: string;
	meetings: readonly EslMeetingInput[];
	problems?: readonly EslScheduleProblemDetail[];
};

export type ScheduleDraftPartner = {
	classId: string;
	name: string;
	cohortId: string;
	meetings?: readonly EslMeetingInput[];
	room?: string;
	teacherId?: string;
};

export type ScheduleChipState = 'valid' | 'conflict' | 'empty';

export type ScheduleChip = {
	key: string;
	label: string;
	state: ScheduleChipState;
	title: string;
};

export type ScheduleRoomOption = {
	value: string;
	kind: 'department' | 'custom' | 'homeroom';
};

export type ScheduleDraftContext = {
	classRecord: ScheduleDraftClass;
	partner: ScheduleDraftPartner | null;
	neighbours: readonly (EslScheduleNeighbour & { cohortId: string })[];
	availabilityByTeacher: Record<string, EslUnavailableSlot[]>;
};

/** Seed a draft from the class's meetings unioned with any G10 partner's saved week. */
export function seedScheduleDraft(
	ownMeetings: readonly EslMeetingInput[],
	partnerMeetings: readonly EslMeetingInput[] = []
): EslMeetingInput[] {
	const union = ownMeetings.map((m) => ({ day: m.day, period: m.period }));
	const keys = new Set(union.map((m) => `${m.day} ${m.period}`));
	for (const m of partnerMeetings) {
		const key = `${m.day} ${m.period}`;
		if (!keys.has(key)) {
			keys.add(key);
			union.push({ day: m.day, period: m.period });
		}
	}
	return union;
}

/** Sort saved meetings in Mon–Fri, P1–P8 order. */
export function sortScheduleMeetings(meetings: readonly EslMeetingInput[]): EslMeetingInput[] {
	return [...meetings].sort(
		(a, b) => ESL_DAYS.indexOf(a.day) - ESL_DAYS.indexOf(b.day) || a.period - b.period
	);
}

/** Build the card's fixed-count meeting chips (valid, conflict, or empty placeholder). */
export function buildScheduleChips(
	meetings: readonly EslMeetingInput[],
	required: number,
	problems: readonly EslScheduleProblemDetail[] = []
): ScheduleChip[] {
	const sorted = sortScheduleMeetings(meetings);
	const out: ScheduleChip[] = sorted.map((meeting) => {
		const label = eslMeetingLabel(meeting);
		const clash =
			problems.find(
				(candidate) => candidate.day === meeting.day && candidate.period === meeting.period
			) ?? null;
		return {
			key: `${meeting.day}-${meeting.period}`,
			label,
			state: clash !== null ? 'conflict' : 'valid',
			title: clash !== null ? `${label} — ${clash.message}` : label
		};
	});
	for (let index = out.length; index < required; index += 1) {
		out.push({ key: `empty-${index}`, label: '?', state: 'empty', title: 'Not yet assigned' });
	}
	return out;
}

/** Toggle a slot in a draft: clicking an already-picked slot clears it; clicking another period on the same day moves it. */
export function toggleDraftSlot(
	draft: readonly EslMeetingInput[],
	meeting: EslMeetingInput
): EslMeetingInput[] {
	const alreadyPicked = draft.some((m) => m.day === meeting.day && m.period === meeting.period);
	return draft.filter((m) => m.day !== meeting.day).concat(alreadyPicked ? [] : [meeting]);
}

/** Deduplicated room button options in grid order: department, custom, homerooms. */
export function buildRoomOptions(
	departmentRooms: readonly string[],
	customRooms: readonly string[],
	homerooms: readonly string[]
): ScheduleRoomOption[] {
	const seen = new Set<string>();
	const options: ScheduleRoomOption[] = [];
	for (const name of departmentRooms) {
		if (seen.has(name)) continue;
		seen.add(name);
		options.push({ value: name, kind: 'department' });
	}
	for (const name of customRooms) {
		if (seen.has(name)) continue;
		seen.add(name);
		options.push({ value: name, kind: 'custom' });
	}
	for (const name of homerooms) {
		if (seen.has(name)) continue;
		seen.add(name);
		options.push({ value: name, kind: 'homeroom' });
	}
	return options;
}

function unavailableFor(
	availabilityByTeacher: Record<string, EslUnavailableSlot[]>,
	teacherId: string | undefined
): EslUnavailableSlot[] {
	if (teacherId === undefined || teacherId === '') return [];
	return availabilityByTeacher[teacherId] ?? [];
}

/** Whether either this class's teacher or its G10 partner's teacher is marked NA at `(day, period)`. */
export function isAvailabilityBlocked(
	ctx: Pick<ScheduleDraftContext, 'classRecord' | 'partner' | 'availabilityByTeacher'>,
	day: EslDay,
	period: number
): boolean {
	const teacherIds = [ctx.classRecord.teacherId, ctx.partner?.teacherId].filter(
		(id): id is string => id !== undefined && id !== ''
	);
	return teacherIds.some((teacherId) =>
		(ctx.availabilityByTeacher[teacherId] ?? []).some(
			(slot) => slot.day === day && slot.period === period
		)
	);
}

/**
 * Run the shared multi-class department gate (`findGroupScheduleProblems`) against
 * a proposed draft week + room. Identical to `classes.ts:setSchedule` for both
 * single classes and G10 pairs.
 */
export function evaluateDraftProblems(
	ctx: ScheduleDraftContext,
	meetings: readonly EslMeetingInput[],
	room: string | undefined
): EslScheduleProblemDetail[] {
	const normalizedRoom = room === '' ? undefined : room;
	const members: EslScheduleGroupMember[] = [
		{
			classId: ctx.classRecord.classId,
			name: ctx.classRecord.name,
			type: ctx.classRecord.type,
			cohortId: ctx.classRecord.cohortId,
			teacherId: ctx.classRecord.teacherId,
			room: normalizedRoom,
			unavailable: unavailableFor(ctx.availabilityByTeacher, ctx.classRecord.teacherId)
		}
	];
	if (ctx.partner !== null) {
		members.push({
			classId: ctx.partner.classId,
			name: ctx.partner.name,
			type: ctx.classRecord.type,
			cohortId: ctx.partner.cohortId,
			teacherId: ctx.partner.teacherId,
			room: ctx.partner.room,
			unavailable: unavailableFor(ctx.availabilityByTeacher, ctx.partner.teacherId)
		});
	}
	const evaluated = findGroupScheduleProblems({
		members,
		meetings,
		neighbours: ctx.neighbours,
		memberNoun: 'sections'
	});
	return flattenGroupScheduleProblems(evaluated);
}

/** Reasons why picking `(day, period)` in the draft would be refused at that slot. */
export function cellBlockReasons(
	ctx: ScheduleDraftContext,
	draft: readonly EslMeetingInput[],
	draftRoom: string,
	day: EslDay,
	period: number
): string[] {
	const candidate = [...draft.filter((m) => m.day !== day), { day, period }];
	return evaluateDraftProblems(ctx, candidate, draftRoom === '' ? undefined : draftRoom)
		.filter((problem) => problem.day === day && problem.period === period)
		.map((problem) => problem.message);
}

/**
 * Greedily find a conflict-free week preserving valid existing draft picks.
 * Returns `[]` if no complete valid week exists.
 */
export function solveDraftSchedule(
	ctx: ScheduleDraftContext,
	draft: readonly EslMeetingInput[],
	draftRoom: string
): EslMeetingInput[] {
	const required = eslMeetingsPerWeek(ctx.classRecord.type);
	const room = draftRoom === '' ? undefined : draftRoom;
	const chosen: EslMeetingInput[] = [];
	for (const meeting of draft) {
		if (evaluateDraftProblems(ctx, [...chosen, meeting], room).length === 0) {
			chosen.push(meeting);
		}
	}
	for (const day of ESL_DAYS) {
		if (chosen.length === required) break;
		if (chosen.some((m) => m.day === day)) continue;
		for (const slot of ESL_PERIODS) {
			const candidate = { day, period: slot.period };
			if (evaluateDraftProblems(ctx, [...chosen, candidate], room).length > 0) continue;
			chosen.push(candidate);
			break;
		}
	}
	return chosen.length === required ? chosen : [];
}

/** First class holding `room` at the drafted slots, or `null` when the room is free. */
export function findRoomBusy(
	ctx: ScheduleDraftContext,
	draft: readonly EslMeetingInput[],
	room: string
): { holder: string; slot?: string } | null {
	const clashes = evaluateDraftProblems(ctx, draft, room === '' ? undefined : room).filter(
		(problem) => problem.kind === 'room'
	);
	const first = clashes.find((problem) => problem.otherName !== undefined);
	if (first?.otherName === undefined) return null;
	if (first.day === undefined || first.period === undefined) {
		return { holder: first.otherName };
	}
	return {
		holder: first.otherName,
		slot: eslMeetingLabel({ day: first.day, period: first.period })
	};
}

/** Slot keys (`"Monday 1"`) present on exactly one section of a G10 pair. */
export function computeDivergentSlots(
	ownMeetings: readonly EslMeetingInput[],
	partner: ScheduleDraftPartner | null
): Set<string> {
	if (partner === null) return new Set();
	const own = new Set(ownMeetings.map((m) => `${m.day} ${m.period}`));
	const other = new Set((partner.meetings ?? []).map((m) => `${m.day} ${m.period}`));
	const out = new Set<string>();
	for (const key of own) if (!other.has(key)) out.add(key);
	for (const key of other) if (!own.has(key)) out.add(key);
	return out;
}

/** Which G10 section owns a divergent slot, or `null` if aligned / not a pair. */
export function divergentSlotOwner(
	classRecord: Pick<ScheduleDraftClass, 'name' | 'meetings'>,
	partner: ScheduleDraftPartner | null,
	divergentSlots: ReadonlySet<string>,
	day: EslDay,
	period: number
): string | null {
	const key = `${day} ${period}`;
	if (!divergentSlots.has(key) || partner === null) return null;
	const onOwn = classRecord.meetings.some((m) => m.day === day && m.period === period);
	return onOwn ? classRecord.name : partner.name;
}

/** Compact single-line problem summary for the picker's persistent impact line. */
export function shortScheduleProblem(problem: EslScheduleProblemDetail): string {
	const slot =
		problem.day !== undefined && problem.period !== undefined
			? `${eslMeetingLabel({ day: problem.day, period: problem.period })} - `
			: '';
	if (problem.kind === 'teacher-availability') return `${slot}unavailable`;
	const where = problem.other?.room ? ` @${problem.other.room}` : '';
	return `${slot}${problem.otherName ?? 'Teacher'}${where}`;
}

/** Build the persistent impact entries (gate problems + G10 pair alignment side effects). */
export function buildImpactEntries(args: {
	classRecord: Pick<ScheduleDraftClass, 'name' | 'meetings'>;
	partner: ScheduleDraftPartner | null;
	draft: readonly EslMeetingInput[];
	draftProblems: readonly EslScheduleProblemDetail[];
	divergentSlots: ReadonlySet<string>;
}): string[] {
	const entries: string[] = args.draftProblems.map(shortScheduleProblem);
	if (args.partner !== null) {
		const drafted = new Set(args.draft.map((m) => `${m.day} ${m.period}`));
		for (const meeting of args.draft) {
			const owner = divergentSlotOwner(
				args.classRecord,
				args.partner,
				args.divergentSlots,
				meeting.day,
				meeting.period
			);
			if (owner !== null) {
				entries.push(`${eslMeetingLabel(meeting)} — only on ${owner}; saving aligns the pair.`);
			}
		}
		for (const meeting of args.partner.meetings ?? []) {
			if (!drafted.has(`${meeting.day} ${meeting.period}`)) {
				entries.push(
					`${eslMeetingLabel(meeting)} — only on ${args.partner.name}; saving removes it.`
				);
			}
		}
	}
	return entries;
}
