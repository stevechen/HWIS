import { describe, expect, it } from 'vite-plus/test';
import {
	buildImpactEntries,
	buildRoomOptions,
	buildScheduleChips,
	cellBlockReasons,
	computeDivergentSlots,
	evaluateDraftProblems,
	findRoomBusy,
	isAvailabilityBlocked,
	seedScheduleDraft,
	solveDraftSchedule,
	toggleDraftSlot,
	type ScheduleDraftClass,
	type ScheduleDraftContext,
	type ScheduleDraftPartner
} from '$lib/esl/schedule-draft';
import { connectedBandComponent } from '$convex/shared/esl_cohorts';

function makeClass(overrides: Partial<ScheduleDraftClass> = {}): ScheduleDraftClass {
	return {
		classId: 'cls_1',
		name: 'G7 Basic 1 CLIL',
		type: 'CLIL',
		cohortId: 'coh_1',
		teacherId: 'teacher_1',
		room: 'ESL A',
		meetings: [],
		...overrides
	};
}

function makeContext(overrides: Partial<ScheduleDraftContext> = {}): ScheduleDraftContext {
	return {
		classRecord: makeClass(),
		partner: null,
		neighbours: [],
		availabilityByTeacher: {},
		...overrides
	};
}

describe('schedule-draft engine', () => {
	it('seeds drafts from own + partner union without duplicates and toggles slots per day', () => {
		const seeded = seedScheduleDraft(
			[
				{ day: 'Monday', period: 1 },
				{ day: 'Wednesday', period: 2 }
			],
			[
				{ day: 'Wednesday', period: 2 },
				{ day: 'Friday', period: 3 }
			]
		);
		expect(seeded).toEqual([
			{ day: 'Monday', period: 1 },
			{ day: 'Wednesday', period: 2 },
			{ day: 'Friday', period: 3 }
		]);

		// Clicking another period on Monday moves Monday's slot; clicking Monday P4 again clears it.
		const moved = toggleDraftSlot(seeded, { day: 'Monday', period: 4 });
		expect(moved).toContainEqual({ day: 'Monday', period: 4 });
		expect(moved.filter((m) => m.day === 'Monday')).toHaveLength(1);
		const cleared = toggleDraftSlot(moved, { day: 'Monday', period: 4 });
		expect(cleared.filter((m) => m.day === 'Monday')).toHaveLength(0);
	});

	it('builds sorted chips with conflict tooltips and empty placeholders up to required count', () => {
		const chips = buildScheduleChips([{ day: 'Friday', period: 3 }], 3, [
			{
				kind: 'room',
				day: 'Friday',
				period: 3,
				message: 'ESL A is taken by G8 Basic 1 CLIL'
			}
		]);
		expect(chips).toHaveLength(3);
		expect(chips[0]).toMatchObject({
			label: 'Fr P3',
			state: 'conflict',
			title: 'Fr P3 — ESL A is taken by G8 Basic 1 CLIL'
		});
		expect(chips[1]).toMatchObject({ label: '?', state: 'empty' });
		expect(chips[2]).toMatchObject({ label: '?', state: 'empty' });
	});

	it('deduplicates room options in department -> custom -> homeroom order', () => {
		expect(buildRoomOptions(['ESL A', 'ESL B'], ['Library', 'ESL B'], ['J101', 'Library'])).toEqual(
			[
				{ value: 'ESL A', kind: 'department' },
				{ value: 'ESL B', kind: 'department' },
				{ value: 'Library', kind: 'custom' },
				{ value: 'J101', kind: 'homeroom' }
			]
		);
	});

	it('evaluates G10 pair intra-group room/teacher collisions and neighbour clashes through findGroupScheduleProblems', () => {
		const classRecord = makeClass({
			classId: 'h101a',
			name: 'H101A',
			type: 'H10A',
			cohortId: 'coh_a',
			teacherId: 'teacher_1',
			room: 'ESL A'
		});
		const partner: ScheduleDraftPartner = {
			classId: 'h101b',
			name: 'H101B',
			cohortId: 'coh_b',
			teacherId: 'teacher_1',
			room: 'ESL A',
			meetings: [{ day: 'Monday', period: 1 }]
		};
		const ctx = makeContext({
			classRecord,
			partner,
			availabilityByTeacher: {
				teacher_1: [{ day: 'Tuesday', period: 2, note: 'Prep' }]
			}
		});

		const problems = evaluateDraftProblems(ctx, [{ day: 'Monday', period: 1 }], 'ESL A');
		expect(problems.map((p) => p.kind)).toEqual(['room', 'cohort-teacher']);
		expect(problems[0].message).toContain('H101A and H101B both meet in ESL A');
		expect(isAvailabilityBlocked(ctx, 'Tuesday', 2)).toBe(true);
		expect(findRoomBusy(ctx, [{ day: 'Monday', period: 1 }], 'ESL A')).toEqual({
			holder: 'H101B'
		});
	});

	it('solves conflict-free slots while preserving valid partial picks and avoiding busy slots', () => {
		const ctx = makeContext({
			neighbours: [
				{
					classId: 'other',
					className: 'G8 Basic 1 CLIL',
					cohortId: 'coh_2',
					room: 'ESL A',
					meetings: [{ day: 'Monday', period: 1 }]
				}
			]
		});
		const draft = [
			{ day: 'Monday' as const, period: 1 }, // blocked by neighbour
			{ day: 'Wednesday' as const, period: 5 } // valid partial pick
		];
		expect(cellBlockReasons(ctx, draft, 'ESL A', 'Monday', 1)).toHaveLength(1);

		const solved = solveDraftSchedule(ctx, draft, 'ESL A');
		expect(solved).toHaveLength(3);
		expect(solved).toContainEqual({ day: 'Wednesday', period: 5 });
		expect(solved).not.toContainEqual({ day: 'Monday', period: 1 });
		expect(evaluateDraftProblems(ctx, solved, 'ESL A')).toEqual([]);
	});

	it('reports G10 divergent slots and dropped partner slots in impact entries', () => {
		const classRecord = makeClass({
			name: 'H101A',
			type: 'H10A',
			meetings: [{ day: 'Monday', period: 1 }]
		});
		const partner: ScheduleDraftPartner = {
			classId: 'h101b',
			name: 'H101B',
			cohortId: 'coh_b',
			meetings: [{ day: 'Tuesday', period: 2 }]
		};
		const divergent = computeDivergentSlots(classRecord.meetings, partner);
		expect([...divergent]).toEqual(['Monday 1', 'Tuesday 2']);

		const entries = buildImpactEntries({
			classRecord,
			partner,
			draft: [{ day: 'Monday', period: 1 }],
			draftProblems: [],
			divergentSlots: divergent
		});
		expect(entries).toEqual([
			'Mo P1 — only on H101A; saving aligns the pair.',
			'Tu P2 — only on H101B; saving removes it.'
		]);
	});
});

describe('connectedBandComponent', () => {
	it('walks transitive homeroom overlaps and keeps empty-roster cohorts isolated', () => {
		const map = new Map<string, string[]>([
			['c1', ['J101', 'J102']],
			['c2', ['J102', 'J103']],
			['c3', ['J103']],
			['c4', ['J104']],
			['c5', []]
		]);
		expect([...connectedBandComponent('c1', map)].sort()).toEqual(['c1', 'c2', 'c3']);
		expect([...connectedBandComponent('c4', map)]).toEqual(['c4']);
		expect([...connectedBandComponent('c5', map)]).toEqual(['c5']);
	});
});
