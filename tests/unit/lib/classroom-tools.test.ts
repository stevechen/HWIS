import { describe, expect, it } from 'vite-plus/test';
import {
	GROUP_PALETTE,
	formatClockDuration,
	generateBalancedGroups,
	playWebAudioChime
} from '$lib/esl/classroom-tools';

describe('formatClockDuration', () => {
	it('formats whole seconds as zero-padded MM:SS', () => {
		expect(formatClockDuration(0)).toBe('00:00');
		expect(formatClockDuration(65)).toBe('01:05');
		expect(formatClockDuration(600)).toBe('10:00');
	});

	it('clamps negative and NaN values to zero', () => {
		expect(formatClockDuration(-5)).toBe('00:00');
		expect(formatClockDuration(NaN)).toBe('00:00');
	});
});

describe('generateBalancedGroups', () => {
	const zeroRng = () => 0;

	it('returns an empty array for empty input', () => {
		expect(
			generateBalancedGroups({
				studentIds: [],
				mode: 'pairs',
				value: 2,
				avoidGroups: [],
				respectAvoid: true,
				rng: zeroRng
			})
		).toEqual([]);
	});

	it('produces balanced pairs with Pair labels', () => {
		const groups = generateBalancedGroups({
			studentIds: ['a', 'b', 'c', 'd', 'e'],
			mode: 'pairs',
			value: 0,
			avoidGroups: [],
			respectAvoid: false,
			rng: zeroRng
		});
		expect(groups).toHaveLength(3);
		expect(groups.map((g) => g.name)).toEqual(['Pair 1', 'Pair 2', 'Pair 3']);
		expect(groups.map((g) => g.studentIds.length).sort((a, b) => a - b)).toEqual([1, 2, 2]);
		expect(groups.map((g) => g.color)).toEqual([
			GROUP_PALETTE[0],
			GROUP_PALETTE[1],
			GROUP_PALETTE[2]
		]);
	});

	it('produces the exact group count with all unique students preserved', () => {
		const groups = generateBalancedGroups({
			studentIds: ['a', 'b', 'c', 'd', 'e', 'f', 'a', 'b'],
			mode: 'n_groups',
			value: 4,
			avoidGroups: [],
			respectAvoid: false,
			rng: zeroRng
		});
		expect(groups).toHaveLength(4);
		expect(groups.map((g) => g.name)).toEqual(['Team 1', 'Team 2', 'Team 3', 'Team 4']);
		const all = groups.flatMap((g) => g.studentIds);
		expect(all).toHaveLength(6);
		expect(new Set(all)).toEqual(new Set(['a', 'b', 'c', 'd', 'e', 'f']));
	});

	it('produces buckets of expected size for size_k', () => {
		const groups = generateBalancedGroups({
			studentIds: ['a', 'b', 'c', 'd', 'e', 'f', 'g'],
			mode: 'size_k',
			value: 3,
			avoidGroups: [],
			respectAvoid: false,
			rng: zeroRng
		});
		expect(groups).toHaveLength(3);
		expect(groups.map((g) => g.studentIds.length).sort((a, b) => a - b)).toEqual([2, 2, 3]);
		expect(groups.flatMap((g) => g.studentIds).sort()).toEqual(['a', 'b', 'c', 'd', 'e', 'f', 'g']);
	});

	it('separates avoidGroups pairs when respectAvoid is true', () => {
		const groups = generateBalancedGroups({
			studentIds: ['a', 'b', 'c', 'd'],
			mode: 'n_groups',
			value: 2,
			avoidGroups: [{ studentIds: ['a', 'b'] }],
			respectAvoid: true,
			rng: zeroRng
		});
		const groupOf = (id: 'a' | 'b' | 'c' | 'd') =>
			groups.findIndex((g) => g.studentIds.includes(id));
		expect(groupOf('a')).not.toBe(groupOf('b'));
		expect(groups).toHaveLength(2);
	});

	it('spreads noisy students across distinct groups when enough groups exist', () => {
		const groups = generateBalancedGroups({
			studentIds: ['n1', 'n2', 'n3', 'a', 'b', 'c'],
			mode: 'n_groups',
			value: 3,
			avoidGroups: [],
			noisyStudentIds: ['n1', 'n2', 'n3'],
			respectAvoid: true,
			rng: zeroRng
		});
		expect(groups).toHaveLength(3);
		const noisyGroups = groups
			.map((g, idx) => (g.studentIds.some((id) => id.startsWith('n')) ? idx : -1))
			.filter((idx) => idx >= 0);
		expect(noisyGroups).toHaveLength(3);
		expect(new Set(noisyGroups).size).toBe(3);
	});

	it('ignores avoidGroups and noisy students when respectAvoid is false', () => {
		const groups = generateBalancedGroups({
			studentIds: ['a', 'b'],
			mode: 'n_groups',
			value: 1,
			avoidGroups: [{ studentIds: ['a', 'b'] }],
			noisyStudentIds: ['a'],
			respectAvoid: false,
			rng: zeroRng
		});
		expect(groups).toHaveLength(1);
		expect(groups[0].studentIds.sort()).toEqual(['a', 'b']);
	});
});

describe('playWebAudioChime', () => {
	it('returns a boolean without throwing in Node', () => {
		const result = playWebAudioChime();
		expect(typeof result).toBe('boolean');
	});
});
