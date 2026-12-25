import { describe, expect, it } from 'vite-plus/test';
import {
	areGridSeatsAdjacent,
	buildClassBlockSchedules,
	buildPaperSheetTitle,
	buildPaperStudentNames,
	extractStudentFirstName,
	findSeatingConflicts,
	formatCompactMeetDate,
	formatWeeklyMeetingsSummary,
	frontPackedGridSlots,
	gridDisplayAxes,
	gridSeatId,
	pickUpcomingBlockKey,
	placeOrSwapSeat,
	randomizeFrontPackedSeats,
	splitCompactMeetDate,
	suggestGroupedSeats,
	unseatStudent
} from '$convex/shared/esl_seating';

function createSeededRng(seed: number): () => number {
	let state = seed >>> 0;
	return () => {
		state = (1664525 * state + 1013904223) >>> 0;
		return state / 0x100000000;
	};
}

describe('esl_seating pure domain logic', () => {
	describe('frontPackedGridSlots', () => {
		it('packs full rows from y=0 upward and centers partial final rows', () => {
			expect(frontPackedGridSlots(0)).toEqual([]);
			expect(frontPackedGridSlots(2)).toEqual([
				{ x: 2, y: 0 },
				{ x: 3, y: 0 }
			]);
			expect(frontPackedGridSlots(3)).toEqual([
				{ x: 1, y: 0 },
				{ x: 2, y: 0 },
				{ x: 3, y: 0 }
			]);
			expect(frontPackedGridSlots(4)).toEqual([
				{ x: 1, y: 0 },
				{ x: 2, y: 0 },
				{ x: 3, y: 0 },
				{ x: 4, y: 0 }
			]);

			const slots21 = frontPackedGridSlots(21);
			expect(slots21).toHaveLength(21);
			// Rows 0, 1, 2 full (18 seats), row 3 centered at x = 1, 2, 3
			expect(slots21.filter((s) => s.y === 0)).toHaveLength(6);
			expect(slots21.filter((s) => s.y === 1)).toHaveLength(6);
			expect(slots21.filter((s) => s.y === 2)).toHaveLength(6);
			expect(slots21.filter((s) => s.y === 3)).toEqual([
				{ x: 1, y: 3 },
				{ x: 2, y: 3 },
				{ x: 3, y: 3 }
			]);
		});

		it('caps at 30 seats when student count exceeds grid capacity', () => {
			expect(frontPackedGridSlots(35)).toHaveLength(30);
		});
	});

	describe('gridDisplayAxes', () => {
		it('puts blackboard at bottom in teacher view and rotates 180° in student view', () => {
			const teacher = gridDisplayAxes('teacher', 6, 5);
			expect(teacher.blackboardPosition).toBe('bottom');
			expect(teacher.rowIndices).toEqual([4, 3, 2, 1, 0]);
			expect(teacher.colIndices).toEqual([0, 1, 2, 3, 4, 5]);

			const student = gridDisplayAxes('student', 6, 5);
			expect(student.blackboardPosition).toBe('top');
			expect(student.rowIndices).toEqual([0, 1, 2, 3, 4]);
			expect(student.colIndices).toEqual([5, 4, 3, 2, 1, 0]);
		});
	});

	describe('adjacency and conflict detection', () => {
		it('detects 8-way adjacency including diagonals and ignores self or distant seats', () => {
			expect(areGridSeatsAdjacent({ x: 2, y: 2 }, { x: 2, y: 2 })).toBe(false);
			expect(areGridSeatsAdjacent({ x: 2, y: 2 }, { x: 3, y: 2 })).toBe(true);
			expect(areGridSeatsAdjacent({ x: 2, y: 2 }, { x: 3, y: 3 })).toBe(true);
			expect(areGridSeatsAdjacent({ x: 2, y: 2 }, { x: 1, y: 1 })).toBe(true);
			expect(areGridSeatsAdjacent({ x: 2, y: 2 }, { x: 4, y: 2 })).toBe(false);
			expect(areGridSeatsAdjacent({ x: 2, y: 2 }, { x: 2, y: 4 })).toBe(false);
		});

		it('deduplicates conflicting pairs across overlapping groups', () => {
			const seats = [
				{ seatId: gridSeatId(0, 0), studentId: 's1', x: 0, y: 0 },
				{ seatId: gridSeatId(1, 1), studentId: 's2', x: 1, y: 1 },
				{ seatId: gridSeatId(5, 4), studentId: 's3', x: 5, y: 4 }
			];
			const conflicts = findSeatingConflicts(seats, [
				{ id: 'g1', studentIds: ['s1', 's2', 's3'] },
				{ id: 'g2', studentIds: ['s2', 's1'] }
			]);
			expect(conflicts).toEqual([{ groupId: 'g1', studentA: 's1', studentB: 's2' }]);
		});
	});

	describe('randomizeFrontPackedSeats', () => {
		it('finds 0-conflict front-packed layouts when constraints are satisfiable', () => {
			const studentIds = Array.from({ length: 21 }, (_, i) => `s${i + 1}`);
			const avoidGroups = [
				{ id: 'g1', studentIds: ['s1', 's2', 's3'] },
				{ id: 'g2', studentIds: ['s4', 's5'] },
				{ id: 'g3', studentIds: ['s6', 's7'] }
			];

			const result = randomizeFrontPackedSeats({
				studentIds,
				avoidGroups,
				rng: createSeededRng(42)
			});

			expect(result.seats).toHaveLength(21);
			expect(result.unseatedIds).toEqual([]);
			expect(result.conflicts).toEqual([]);
			expect(new Set(result.seats.map((s) => s.studentId)).size).toBe(21);
		});

		it('optimizes best-effort and reports remaining conflicts when zero-conflict is impossible', () => {
			// 4 students packed into 4 centered seats on row 0: x = 1, 2, 3, 4.
			// All 4 cannot be mutually separated; minimum possible conflicts for a 4-clique on a 4-path is 3.
			const studentIds = ['a', 'b', 'c', 'd'];
			const result = randomizeFrontPackedSeats({
				studentIds,
				avoidGroups: [{ id: 'clique', studentIds }],
				rng: createSeededRng(7)
			});
			expect(result.seats).toHaveLength(4);
			expect(result.conflicts.length).toBe(3);
		});

		it('produces distinct layouts on repeated randomizations with different RNG streams', () => {
			const studentIds = Array.from({ length: 18 }, (_, i) => `s${i + 1}`);
			const avoidGroups = [{ id: 'g1', studentIds: ['s1', 's2'] }];

			const first = randomizeFrontPackedSeats({
				studentIds,
				avoidGroups,
				rng: createSeededRng(101)
			});
			const second = randomizeFrontPackedSeats({
				studentIds,
				avoidGroups,
				rng: createSeededRng(202)
			});

			expect(first.conflicts).toEqual([]);
			expect(second.conflicts).toEqual([]);
			expect(first.seats.map((s) => s.studentId)).not.toEqual(second.seats.map((s) => s.studentId));
		});

		it('returns overflow students in unseatedIds when > 30 students exist', () => {
			const studentIds = Array.from({ length: 32 }, (_, i) => `s${i + 1}`);
			const result = randomizeFrontPackedSeats({
				studentIds,
				avoidGroups: [],
				rng: createSeededRng(1)
			});
			expect(result.seats).toHaveLength(30);
			expect(result.unseatedIds).toHaveLength(2);
		});

		it('minimizes seat overlap against 1 or 2 prior saved plans while still honoring separation rules', () => {
			const studentIds = Array.from({ length: 18 }, (_, i) => `s${i + 1}`);
			const slots = frontPackedGridSlots(studentIds.length);
			const plan1 = studentIds.map((studentId, i) => ({
				seatId: gridSeatId(slots[i].x, slots[i].y),
				studentId,
				x: slots[i].x,
				y: slots[i].y
			}));
			const plan2 = studentIds.map((studentId, i) => {
				const shifted = slots[(i + 1) % slots.length];
				return {
					seatId: gridSeatId(shifted.x, shifted.y),
					studentId,
					x: shifted.x,
					y: shifted.y
				};
			});

			const result = randomizeFrontPackedSeats({
				studentIds,
				avoidGroups: [
					{ id: 'g1', studentIds: ['s1', 's2'] },
					{ id: 'g2', studentIds: ['s3', 's4', 's5'] }
				],
				avoidPriorPlans: [plan1, plan2],
				rng: createSeededRng(99)
			});

			expect(result.conflicts).toEqual([]);
			expect(result.overlappingStudentIds).toEqual([]);
			for (const seat of result.seats) {
				const prior1 = plan1.find((p) => p.studentId === seat.studentId)!;
				const prior2 = plan2.find((p) => p.studentId === seat.studentId)!;
				expect(`${seat.x},${seat.y}`).not.toBe(`${prior1.x},${prior1.y}`);
				expect(`${seat.x},${seat.y}`).not.toBe(`${prior2.x},${prior2.y}`);
			}
		});

		it('reports unavoidable repeat seats when 0 overlap is impossible', () => {
			const studentIds = ['a', 'b'];
			const slots = frontPackedGridSlots(2); // (2,0) and (3,0)
			const plan1 = [
				{
					seatId: gridSeatId(slots[0].x, slots[0].y),
					studentId: 'a',
					x: slots[0].x,
					y: slots[0].y
				},
				{ seatId: gridSeatId(slots[1].x, slots[1].y), studentId: 'b', x: slots[1].x, y: slots[1].y }
			];
			const plan2 = [
				{
					seatId: gridSeatId(slots[1].x, slots[1].y),
					studentId: 'a',
					x: slots[1].x,
					y: slots[1].y
				},
				{ seatId: gridSeatId(slots[0].x, slots[0].y), studentId: 'b', x: slots[0].x, y: slots[0].y }
			];

			const result = randomizeFrontPackedSeats({
				studentIds,
				avoidGroups: [],
				avoidPriorPlans: [plan1, plan2],
				rng: createSeededRng(3)
			});

			expect(result.seats).toHaveLength(2);
			expect(result.overlappingStudentIds).toHaveLength(2);
		});
	});

	describe('suggestGroupedSeats', () => {
		function isFourWayConnected(coords: { x: number; y: number }[]): boolean {
			if (coords.length <= 1) return true;
			const key = (c: { x: number; y: number }) => `${c.x},${c.y}`;
			const all = new Set(coords.map(key));
			const seen = new Set<string>([key(coords[0])]);
			const queue = [coords[0]];
			while (queue.length > 0) {
				const cur = queue.shift()!;
				for (const [dx, dy] of [
					[1, 0],
					[-1, 0],
					[0, 1],
					[0, -1]
				]) {
					const next = { x: cur.x + dx, y: cur.y + dy };
					const k = key(next);
					if (all.has(k) && !seen.has(k)) {
						seen.add(k);
						queue.push(next);
					}
				}
			}
			return seen.size === coords.length;
		}

		it('places teams into contiguous 4-way clusters and minimizes cross-team avoid conflicts', () => {
			const teams = [
				{ id: 't1', studentIds: ['a1', 'a2', 'a3', 'a4'] },
				{ id: 't2', studentIds: ['b1', 'b2', 'b3', 'b4'] },
				{ id: 't3', studentIds: ['c1', 'c2', 'c3', 'c4'] }
			];
			const avoidGroups = [
				{ id: 'av1', studentIds: ['a1', 'b1'] },
				{ id: 'av2', studentIds: ['b2', 'c2'] }
			];

			const result = suggestGroupedSeats({
				teams,
				avoidGroups,
				cols: 6,
				rows: 5,
				rng: createSeededRng(7)
			});

			expect(result.seats).toHaveLength(12);
			expect(result.unseatedIds).toEqual([]);
			expect(result.conflicts).toEqual([]);
			for (const team of teams) {
				const coords = result.seats
					.filter((s) => team.studentIds.includes(s.studentId))
					.map((s) => ({ x: s.x, y: s.y }));
				expect(isFourWayConnected(coords)).toBe(true);
			}
		});

		it('handles unavoidable same-team avoid pairs gracefully and reports overflow in unseatedIds', () => {
			const teams = [
				{ id: 't1', studentIds: ['a1', 'a2'] },
				{ id: 't2', studentIds: ['b1', 'b2'] }
			];
			const sameTeamConflict = suggestGroupedSeats({
				teams,
				avoidGroups: [{ id: 'same', studentIds: ['a1', 'a2'] }],
				cols: 2,
				rows: 2,
				rng: createSeededRng(11)
			});
			expect(sameTeamConflict.seats).toHaveLength(4);
			expect(sameTeamConflict.conflicts).toHaveLength(1);

			const overflow = suggestGroupedSeats({
				teams: [{ id: 'big', studentIds: ['s1', 's2', 's3', 's4', 's5'] }],
				avoidGroups: [],
				cols: 2,
				rows: 2,
				rng: createSeededRng(13)
			});
			expect(overflow.seats).toHaveLength(4);
			expect(overflow.unseatedIds).toEqual(['s5']);
		});

		function boundingBoxFor(coords: { x: number; y: number }[]) {
			const xs = coords.map((c) => c.x);
			const ys = coords.map((c) => c.y);
			return {
				w: Math.max(...xs) - Math.min(...xs) + 1,
				h: Math.max(...ys) - Math.min(...ys) + 1
			};
		}

		function makeTeams(total: number, sizes: readonly number[]) {
			const teams: { id: string; studentIds: string[] }[] = [];
			let cursor = 1;
			for (let t = 0; t < sizes.length; t++) {
				const studentIds: string[] = [];
				for (let k = 0; k < sizes[t] && cursor <= total; k++) {
					studentIds.push(`s${cursor}`);
					cursor += 1;
				}
				teams.push({ id: `t${t + 1}`, studentIds });
			}
			return teams;
		}

		it('builds tight compact 2D clusters without 1×4 flat strips across realistic class sizes', () => {
			// 16 students into 4 teams of 4 -> four 2×2 blocks
			const teams16 = makeTeams(16, [4, 4, 4, 4]);
			const res16 = suggestGroupedSeats({
				teams: teams16,
				avoidGroups: [],
				cols: 6,
				rows: 5,
				rng: createSeededRng(101)
			});
			expect(res16.seats).toHaveLength(16);
			expect(res16.conflicts).toEqual([]);
			for (const team of teams16) {
				const coords = res16.seats
					.filter((s) => team.studentIds.includes(s.studentId))
					.map((s) => ({ x: s.x, y: s.y }));
				expect(isFourWayConnected(coords)).toBe(true);
				const box = boundingBoxFor(coords);
				expect(box.w).toBeLessThanOrEqual(2);
				expect(box.h).toBeLessThanOrEqual(2);
			}

			// 20 students into 5 teams of 4 -> five 2×2 blocks
			const teams20 = makeTeams(20, [4, 4, 4, 4, 4]);
			const res20 = suggestGroupedSeats({
				teams: teams20,
				avoidGroups: [],
				cols: 6,
				rows: 5,
				rng: createSeededRng(202)
			});
			expect(res20.seats).toHaveLength(20);
			expect(res20.conflicts).toEqual([]);
			for (const team of teams20) {
				const coords = res20.seats
					.filter((s) => team.studentIds.includes(s.studentId))
					.map((s) => ({ x: s.x, y: s.y }));
				expect(isFourWayConnected(coords)).toBe(true);
				const box = boundingBoxFor(coords);
				expect(box.w).toBeLessThanOrEqual(2);
				expect(box.h).toBeLessThanOrEqual(2);
			}

			// 24 students into 4 teams of 6 -> four 3×2 blocks
			const teams24 = makeTeams(24, [6, 6, 6, 6]);
			const res24 = suggestGroupedSeats({
				teams: teams24,
				avoidGroups: [],
				cols: 6,
				rows: 5,
				rng: createSeededRng(303)
			});
			expect(res24.seats).toHaveLength(24);
			expect(res24.conflicts).toEqual([]);
			for (const team of teams24) {
				const coords = res24.seats
					.filter((s) => team.studentIds.includes(s.studentId))
					.map((s) => ({ x: s.x, y: s.y }));
				expect(isFourWayConnected(coords)).toBe(true);
				const box = boundingBoxFor(coords);
				expect(Math.max(box.w, box.h)).toBeLessThanOrEqual(3);
				expect(Math.min(box.w, box.h)).toBeLessThanOrEqual(2);
			}

			// 25 students into 5 teams of 5 -> connected, max bbox dim <= 3
			const teams25 = makeTeams(25, [5, 5, 5, 5, 5]);
			const res25 = suggestGroupedSeats({
				teams: teams25,
				avoidGroups: [],
				cols: 6,
				rows: 5,
				rng: createSeededRng(404)
			});
			expect(res25.seats).toHaveLength(25);
			expect(res25.conflicts).toEqual([]);
			for (const team of teams25) {
				const coords = res25.seats
					.filter((s) => team.studentIds.includes(s.studentId))
					.map((s) => ({ x: s.x, y: s.y }));
				expect(isFourWayConnected(coords)).toBe(true);
				const box = boundingBoxFor(coords);
				expect(Math.max(box.w, box.h)).toBeLessThanOrEqual(3);
			}

			// 30 students into 6 teams of 5 (100% full grid) -> all seated, connected, 0 conflicts
			const teams30 = makeTeams(30, [5, 5, 5, 5, 5, 5]);
			const res30 = suggestGroupedSeats({
				teams: teams30,
				avoidGroups: [],
				cols: 6,
				rows: 5,
				rng: createSeededRng(505)
			});
			expect(res30.seats).toHaveLength(30);
			expect(res30.unseatedIds).toEqual([]);
			expect(res30.conflicts).toEqual([]);
			for (const team of teams30) {
				const coords = res30.seats
					.filter((s) => team.studentIds.includes(s.studentId))
					.map((s) => ({ x: s.x, y: s.y }));
				expect(isFourWayConnected(coords)).toBe(true);
			}

			// 20 students into 10 pairs -> every pair 4-way adjacent, 0 conflicts
			const pairs20 = makeTeams(20, [2, 2, 2, 2, 2, 2, 2, 2, 2, 2]);
			const resPairs = suggestGroupedSeats({
				teams: pairs20,
				avoidGroups: [],
				cols: 6,
				rows: 5,
				rng: createSeededRng(606)
			});
			expect(resPairs.seats).toHaveLength(20);
			expect(resPairs.conflicts).toEqual([]);
			for (const team of pairs20) {
				const coords = resPairs.seats
					.filter((s) => team.studentIds.includes(s.studentId))
					.map((s) => ({ x: s.x, y: s.y }));
				expect(isFourWayConnected(coords)).toBe(true);
			}
		});

		it('resolves multiple cross-team avoid groups while keeping all clusters connected', () => {
			// Put each keep-apart pair in separate teams across 20 students / 5 teams.
			const teams = makeTeams(20, [4, 4, 4, 4, 4]);
			const avoidGroups = [
				{ id: 'av1', studentIds: ['s1', 's5'] },
				{ id: 'av2', studentIds: ['s2', 's9'] },
				{ id: 'av3', studentIds: ['s6', 's13'] },
				{ id: 'av4', studentIds: ['s10', 's17'] }
			];
			const result = suggestGroupedSeats({
				teams,
				avoidGroups,
				cols: 6,
				rows: 5,
				rng: createSeededRng(707)
			});
			expect(result.seats).toHaveLength(20);
			expect(result.conflicts).toEqual([]);
			for (const team of teams) {
				const coords = result.seats
					.filter((s) => team.studentIds.includes(s.studentId))
					.map((s) => ({ x: s.x, y: s.y }));
				expect(isFourWayConnected(coords)).toBe(true);
			}
		});
	});

	describe('placeOrSwapSeat & unseatStudent', () => {
		it('moves into empty seats, swaps occupied seats, and unseats cleanly', () => {
			const initial = [
				{ seatId: 'r0c0', studentId: 's1', x: 0, y: 0 },
				{ seatId: 'r0c1', studentId: 's2', x: 1, y: 0 }
			];

			// Move s1 to empty seat (2, 1)
			const moved = placeOrSwapSeat(initial, 's1', { x: 2, y: 1 });
			expect(moved.find((s) => s.studentId === 's1')).toEqual({
				seatId: 'r1c2',
				studentId: 's1',
				x: 2,
				y: 1
			});

			// Swap s1 and s2
			const swapped = placeOrSwapSeat(initial, 's1', { x: 1, y: 0 });
			expect(swapped.find((s) => s.studentId === 's1')).toMatchObject({ x: 1, y: 0 });
			expect(swapped.find((s) => s.studentId === 's2')).toMatchObject({ x: 0, y: 0 });

			// Place unseated s3 onto occupied (0, 0) bumps s1 to unseated
			const replaced = placeOrSwapSeat(initial, 's3', { x: 0, y: 0 });
			expect(replaced.find((s) => s.studentId === 's3')).toMatchObject({ x: 0, y: 0 });
			expect(replaced.find((s) => s.studentId === 's1')).toBeUndefined();

			// Unseat s2
			expect(unseatStudent(initial, 's2').map((s) => s.studentId)).toEqual(['s1']);
		});
	});

	describe('paper sheet helpers', () => {
		it('builds title with room, student count, and Mon-Fri sorted meetings', () => {
			expect(
				buildPaperSheetTitle({
					className: 'G8 Elementary Comm',
					room: 'E201',
					activeStudentCount: 21,
					meetings: [
						{ day: 'Thursday', period: 4 },
						{ day: 'Tuesday', period: 8 }
					]
				})
			).toBe('G8 Elementary Comm (E201) SS:21 Tue/8 Thu/4');

			expect(
				formatWeeklyMeetingsSummary([
					{ day: 'Friday', period: 2 },
					{ day: 'Monday', period: 5 }
				])
			).toBe('Mon/5 Fri/2');
		});

		it('uses first name only, detects duplicates, applies suffix, and sorts alphabetically', () => {
			expect(extractStudentFirstName({ englishName: 'Jason Lin', chineseName: '林小明' })).toBe(
				'Jason'
			);
			expect(extractStudentFirstName({ englishName: '  ', chineseName: '王小華' })).toBe('王小華');

			const students = [
				{ _id: 's1', englishName: 'Zoe Wu', chineseName: '吳柔', schoolStudentId: '1001' },
				{ _id: 's2', englishName: 'Jason Lin', chineseName: '林傑森', schoolStudentId: '1002' },
				{ _id: 's3', englishName: 'jason wang', chineseName: '王傑森', schoolStudentId: '1003' },
				{ _id: 's4', englishName: 'Aiden', chineseName: '陳艾登', schoolStudentId: '1004' }
			];

			const result = buildPaperStudentNames(
				students,
				new Map([
					['s2', 'Z.'],
					['s3', 'A.']
				])
			);

			// Paper roster sorts alphabetically by final display name...
			expect(result.rows.map((r) => r.displayName)).toEqual([
				'Aiden',
				'jason A.',
				'Jason Z.',
				'Zoe'
			]);
			// ...while duplicateGroups stays stably sorted by schoolStudentId so typing a letter never jumps rows.
			expect(result.duplicateGroups).toHaveLength(1);
			expect(result.duplicateGroups[0].students.map((s) => s.studentId)).toEqual(['s2', 's3']);
		});

		it('formats and splits compact meet dates without leading zeros', () => {
			expect(formatCompactMeetDate('2026-12-01')).toBe('12/1');
			expect(formatCompactMeetDate('2026-12-31')).toBe('12/31');
			expect(splitCompactMeetDate('2026-09-05')).toEqual({ month: '9', day: '5' });
		});

		it('builds exam-anchored blocks skipping holidays and auto-suggests the upcoming block', () => {
			const blocks = buildClassBlockSchedules({
				classId: 'c1',
				classType: 'Comm',
				cohortGrade: 8,
				meetings: [
					{ day: 'Tuesday', period: 8 },
					{ day: 'Thursday', period: 4 }
				],
				events: [
					{ type: 'no_school', title: 'Holiday', target: 'all', date: '2026-09-10' },
					{ type: 'exam', title: 'Exam 1', target: 'all', date: '2026-09-17' },
					{ type: 'exam', title: 'Exam 2', target: 'all', date: '2026-10-01' }
				],
				semesterStart: '2026-09-01',
				semesterEnd: '2026-10-01',
				term: 'S1'
			});

			expect(blocks.map((b) => b.label)).toEqual(['Block 1', 'Block 2']);
			// Block 1 (9/1..9/17): Tue 9/1, Thu 9/3, Tue 9/8, (Thu 9/10 holiday skipped), Tue 9/15, (Thu 9/17 exam skipped)
			expect(blocks[0].meetDates).toEqual(['2026-09-01', '2026-09-03', '2026-09-08', '2026-09-15']);
			// Block 2 (9/18..10/1): Tue 9/22, Thu 9/24, Tue 9/29, (Thu 10/1 exam skipped)
			expect(blocks[1].meetDates).toEqual(['2026-09-22', '2026-09-24', '2026-09-29']);

			// Before Block 1 finishes -> Block 1
			expect(pickUpcomingBlockKey(blocks, '2026-09-10')).toBe('block-1');
			// On Exam 1 day (after Block 1's last meet 9/15) -> auto-suggests Block 2!
			expect(pickUpcomingBlockKey(blocks, '2026-09-17')).toBe('block-2');
			// Past all blocks -> falls back to last block
			expect(pickUpcomingBlockKey(blocks, '2026-11-01')).toBe('block-2');
		});
	});
});
