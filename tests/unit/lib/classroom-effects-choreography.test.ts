import { describe, expect, it } from 'vite-plus/test';
import {
	NEGATIVE_NOTE_OFFSETS_SEC,
	POSITIVE_BIG_NOTE_OFFSETS_SEC,
	POSITIVE_NOTE_OFFSETS_SEC
} from '$lib/esl/classroom-characters/audio';
import {
	BADGE_CANVAS_ASPECT,
	CHEERFUL_PARTICLE_PALETTE,
	buildNegativeStormWaves,
	buildPositiveParticleWaves,
	computeFloatingBadgeLayout
} from '$lib/esl/classroom-characters/effects-choreography';

describe('buildPositiveParticleWaves', () => {
	it('aligns standard positive waves 1:1 with POSITIVE_NOTE_OFFSETS_SEC', () => {
		const waves = buildPositiveParticleWaves({ big: false });
		expect(waves).toHaveLength(POSITIVE_NOTE_OFFSETS_SEC.length);
		expect(waves.map((wave) => wave.delaySec)).toEqual([...POSITIVE_NOTE_OFFSETS_SEC]);

		const finale = waves[waves.length - 1];
		expect(finale.colors).toEqual(CHEERFUL_PARTICLE_PALETTE);
		expect(finale.ringColors).toHaveLength(1);
		expect(finale.badgePulse).toBe(true);
		for (const earlier of waves.slice(0, -1)) {
			expect(earlier.ringColors).toHaveLength(0);
			expect(earlier.badgePulse).toBe(false);
		}
	});

	it('aligns big positive fanfare waves 1:1 with POSITIVE_BIG_NOTE_OFFSETS_SEC and double rings', () => {
		const standard = buildPositiveParticleWaves({ big: false });
		const big = buildPositiveParticleWaves({ big: true });
		expect(big).toHaveLength(POSITIVE_BIG_NOTE_OFFSETS_SEC.length);
		expect(big.map((wave) => wave.delaySec)).toEqual([...POSITIVE_BIG_NOTE_OFFSETS_SEC]);

		const standardTotal = standard.reduce((sum, w) => sum + w.count, 0);
		const bigTotal = big.reduce((sum, w) => sum + w.count, 0);
		expect(bigTotal).toBeGreaterThan(standardTotal);

		const finale = big[big.length - 1];
		expect(finale.colors).toEqual(CHEERFUL_PARTICLE_PALETTE);
		expect(finale.ringColors).toHaveLength(2);
		expect(finale.badgePulse).toBe(true);
	});

	it('scales down particle counts gracefully for crowd awards and low-power mode while keeping every beat', () => {
		const single = buildPositiveParticleWaves({ big: true, batchSize: 1, lowPower: false });
		const mediumBatch = buildPositiveParticleWaves({ big: true, batchSize: 6, lowPower: false });
		const largeBatchLowPower = buildPositiveParticleWaves({
			big: true,
			batchSize: 18,
			lowPower: true
		});

		const sum = (waves: typeof single) => waves.reduce((acc, w) => acc + w.count, 0);
		expect(sum(mediumBatch)).toBeLessThan(sum(single));
		expect(sum(largeBatchLowPower)).toBeLessThan(sum(mediumBatch));
		expect(largeBatchLowPower).toHaveLength(POSITIVE_BIG_NOTE_OFFSETS_SEC.length);
		expect(largeBatchLowPower.every((wave) => wave.count >= 2)).toBe(true);
	});
});

describe('buildNegativeStormWaves', () => {
	it('aligns storm cloud beats 1:1 with NEGATIVE_NOTE_OFFSETS_SEC and swells progressively', () => {
		const normal = buildNegativeStormWaves({ big: false });
		expect(normal).toHaveLength(NEGATIVE_NOTE_OFFSETS_SEC.length);
		expect(normal.map((b) => b.delaySec)).toEqual([...NEGATIVE_NOTE_OFFSETS_SEC]);
		expect(normal[0].cloudScale).toBeLessThan(normal[1].cloudScale);
		expect(normal[1].cloudScale).toBeLessThan(normal[2].cloudScale);
		expect(normal[0].rainCount).toBe(0);
		expect(normal[1].rainCount).toBeGreaterThan(0);
		expect(normal[2].rainCount).toBeGreaterThan(normal[1].rainCount);
		expect(normal.every((b) => !b.lightningFlash)).toBe(true);

		const big = buildNegativeStormWaves({ big: true });
		expect(big[0].lightningFlash).toBe(false);
		expect(big[1].lightningFlash).toBe(false);
		expect(big[2].lightningFlash).toBe(true);
		expect(big[2].rainCount).toBeGreaterThan(normal[2].rainCount);
	});

	it('scales storm raindrop counts gracefully for crowd awards and low-power mode', () => {
		const single = buildNegativeStormWaves({ big: true, batchSize: 1, lowPower: false });
		const crowdLow = buildNegativeStormWaves({ big: true, batchSize: 16, lowPower: true });
		expect(crowdLow).toHaveLength(NEGATIVE_NOTE_OFFSETS_SEC.length);
		expect(crowdLow[2].rainCount).toBeLessThan(single[2].rainCount);
		expect(crowdLow[1].rainCount).toBeGreaterThanOrEqual(2);
	});
});

describe('computeFloatingBadgeLayout', () => {
	const deskGapX = 0.42;

	it('keeps enlarged frameless glyphs undistorted, clear of the student, and clear of the next column', () => {
		const widths = [2.38, 2.58, 2.9, 3.25];
		const scores = [1, 9, -5, 10, 42, -18, 100, 888, -100];
		for (const cellW of widths) {
			const oneDigit = computeFloatingBadgeLayout(cellW, deskGapX, 5, false);
			const threeDigit = computeFloatingBadgeLayout(cellW, deskGapX, 888, false);
			expect(threeDigit.baseY).toBeGreaterThan(oneDigit.baseY);
			for (const balance of scores) {
				const layout = computeFloatingBadgeLayout(cellW, deskGapX, balance, false);
				expect(layout.width / layout.height).toBeCloseTo(BADGE_CANVAS_ASPECT, 4);
				// Clear of the character's right side (~0.44 half-width).
				expect(layout.offsetX - layout.inkWidth / 2).toBeGreaterThanOrEqual(0.43);
				// Clear of the neighboring column's character (well over 0.5 units clearance).
				expect(layout.offsetX + layout.inkWidth / 2).toBeLessThan(cellW - 0.45);
			}
		}
	});

	it('assigns badge tones accurately for top, positive, and negative balances', () => {
		expect(computeFloatingBadgeLayout(2.24, deskGapX, 5, false).tone).toBe('pos');
		expect(computeFloatingBadgeLayout(2.24, deskGapX, 5, true).tone).toBe('top');
		expect(computeFloatingBadgeLayout(2.24, deskGapX, 10, false).tone).toBe('top');
		expect(computeFloatingBadgeLayout(2.24, deskGapX, -3, false).tone).toBe('neg');
		expect(computeFloatingBadgeLayout(2.24, deskGapX, -3, true).tone).toBe('neg');
	});
});
