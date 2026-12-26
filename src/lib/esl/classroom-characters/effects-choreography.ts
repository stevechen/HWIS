import {
	NEGATIVE_NOTE_OFFSETS_SEC,
	POSITIVE_BIG_NOTE_OFFSETS_SEC,
	POSITIVE_NOTE_OFFSETS_SEC
} from './audio';

export const CHEERFUL_PARTICLE_PALETTE = [
	0xfacc15, 0x34d399, 0x38bdf8, 0xf472b6, 0xfb923c, 0xa78bfa, 0xa3e635, 0xfef08a
] as const;

export const RAIN_DROP_COLORS = [0x38bdf8, 0x60a5fa, 0x93c5fd] as const;

export const BADGE_CANVAS_WIDTH = 320;
export const BADGE_CANVAS_HEIGHT = 220;
export const BADGE_CANVAS_ASPECT = BADGE_CANVAS_WIDTH / BADGE_CANVAS_HEIGHT;

export type ParticleShape = 'star' | 'ribbon' | 'orb';
export type BadgeTone = 'top' | 'pos' | 'neg';

export interface ParticleWaveSpec {
	delaySec: number;
	originY: number;
	count: number;
	colors: readonly number[];
	shapes: readonly ParticleShape[];
	speed: number;
	gravity: number;
	spreadRadius: number;
	ringColors: readonly number[];
	badgePulse: boolean;
}

export interface NegativeStormBeatSpec {
	delaySec: number;
	cloudScale: number;
	rainCount: number;
	mistCount: number;
	lightningFlash: boolean;
	badgeDip: boolean;
}

export interface FloatingBadgeLayout {
	offsetX: number;
	baseY: number;
	offsetZ: number;
	width: number;
	height: number;
	inkWidth: number;
	tone: BadgeTone;
}

function getScaleMultiplier(batchSize = 1, lowPower = false): number {
	const batchScale = batchSize > 10 ? 0.45 : batchSize > 4 ? 0.65 : 1;
	const powerScale = lowPower ? 0.5 : 1;
	return batchScale * powerScale;
}

export function buildPositiveParticleWaves(options: {
	big: boolean;
	batchSize?: number;
	lowPower?: boolean;
}): ParticleWaveSpec[] {
	const scale = getScaleMultiplier(options.batchSize, options.lowPower);
	const scaleCount = (n: number) => Math.max(2, Math.round(n * scale));

	if (options.big) {
		return [
			{
				delaySec: POSITIVE_BIG_NOTE_OFFSETS_SEC[0],
				originY: 0.85,
				count: scaleCount(6),
				colors: [0xfacc15, 0xa3e635, 0xfef08a],
				shapes: ['star', 'orb', 'ribbon'],
				speed: 3.1,
				gravity: 5.1,
				spreadRadius: 0.2,
				ringColors: [],
				badgePulse: false
			},
			{
				delaySec: POSITIVE_BIG_NOTE_OFFSETS_SEC[1],
				originY: 1.08,
				count: scaleCount(6),
				colors: [0x34d399, 0x38bdf8, 0xfef08a],
				shapes: ['star', 'orb', 'ribbon'],
				speed: 3.4,
				gravity: 4.8,
				spreadRadius: 0.26,
				ringColors: [],
				badgePulse: false
			},
			{
				delaySec: POSITIVE_BIG_NOTE_OFFSETS_SEC[2],
				originY: 1.3,
				count: scaleCount(6),
				colors: [0xf472b6, 0xfb923c, 0xfacc15],
				shapes: ['star', 'orb', 'ribbon'],
				speed: 3.8,
				gravity: 4.4,
				spreadRadius: 0.3,
				ringColors: [],
				badgePulse: false
			},
			{
				delaySec: POSITIVE_BIG_NOTE_OFFSETS_SEC[3],
				originY: 1.5,
				count: scaleCount(6),
				colors: [0xa78bfa, 0x38bdf8, 0xf472b6],
				shapes: ['star', 'orb', 'ribbon'],
				speed: 4.2,
				gravity: 4.0,
				spreadRadius: 0.34,
				ringColors: [],
				badgePulse: false
			},
			{
				delaySec: POSITIVE_BIG_NOTE_OFFSETS_SEC[4],
				originY: 1.66,
				count: scaleCount(24),
				colors: CHEERFUL_PARTICLE_PALETTE,
				shapes: ['ribbon', 'star', 'orb'],
				speed: 5.0,
				gravity: 3.4,
				spreadRadius: 0.42,
				ringColors: [0xfacc15, 0x34d399],
				badgePulse: true
			}
		];
	}

	return [
		{
			delaySec: POSITIVE_NOTE_OFFSETS_SEC[0],
			originY: 0.88,
			count: scaleCount(6),
			colors: [0xfacc15, 0xa3e635, 0xfef08a],
			shapes: ['star', 'orb'],
			speed: 3.1,
			gravity: 5.2,
			spreadRadius: 0.22,
			ringColors: [],
			badgePulse: false
		},
		{
			delaySec: POSITIVE_NOTE_OFFSETS_SEC[1],
			originY: 1.14,
			count: scaleCount(6),
			colors: [0x34d399, 0x38bdf8, 0xfef08a],
			shapes: ['star', 'ribbon'],
			speed: 3.5,
			gravity: 4.8,
			spreadRadius: 0.28,
			ringColors: [],
			badgePulse: false
		},
		{
			delaySec: POSITIVE_NOTE_OFFSETS_SEC[2],
			originY: 1.38,
			count: scaleCount(6),
			colors: [0xf472b6, 0xfb923c, 0xa78bfa],
			shapes: ['star', 'ribbon'],
			speed: 3.8,
			gravity: 4.5,
			spreadRadius: 0.32,
			ringColors: [],
			badgePulse: false
		},
		{
			delaySec: POSITIVE_NOTE_OFFSETS_SEC[3],
			originY: 1.56,
			count: scaleCount(16),
			colors: CHEERFUL_PARTICLE_PALETTE,
			shapes: ['ribbon', 'star', 'orb'],
			speed: 4.4,
			gravity: 3.8,
			spreadRadius: 0.36,
			ringColors: [0xfacc15],
			badgePulse: true
		}
	];
}

export function buildNegativeStormWaves(options?: {
	big?: boolean;
	batchSize?: number;
	lowPower?: boolean;
}): NegativeStormBeatSpec[] {
	const scale = getScaleMultiplier(options?.batchSize, options?.lowPower);
	const scaleCount = (n: number) => Math.max(2, Math.round(n * scale));
	const big = Boolean(options?.big);
	return [
		{
			delaySec: NEGATIVE_NOTE_OFFSETS_SEC[0],
			cloudScale: 0.84,
			rainCount: 0,
			mistCount: scaleCount(3),
			lightningFlash: false,
			badgeDip: true
		},
		{
			delaySec: NEGATIVE_NOTE_OFFSETS_SEC[1],
			cloudScale: 1.06,
			rainCount: scaleCount(5),
			mistCount: 0,
			lightningFlash: false,
			badgeDip: false
		},
		{
			delaySec: NEGATIVE_NOTE_OFFSETS_SEC[2],
			cloudScale: 1.2,
			rainCount: scaleCount(big ? 16 : 12),
			mistCount: 0,
			lightningFlash: big,
			badgeDip: true
		}
	];
}

export function computeFloatingBadgeLayout(
	cellW: number,
	deskGapX: number,
	balance: number,
	topRank: boolean
): FloatingBadgeLayout {
	const deskW = Math.max(1.5, cellW - deskGapX);
	const scaleFactor = Math.min(1.16, Math.max(0.92, cellW / 2.58));
	const charCount = String(balance).length;
	const height = (charCount >= 3 ? 0.8 : 0.88) * scaleFactor;
	// Keep plane aspect ratio locked to the 320x220 canvas so numerals never stretch or squish.
	const width = height * BADGE_CANVAS_ASPECT;
	const inkRatio = charCount >= 4 ? 0.8 : charCount === 3 ? 0.76 : charCount === 2 ? 0.6 : 0.38;
	const inkWidth = width * inkRatio;
	const tone: BadgeTone = balance < 0 ? 'neg' : topRank || balance >= 10 ? 'top' : 'pos';

	// Sit cleanly to the right of the character (~0.44 half-width) while staying well clear of the next column's character.
	const minCenterX = 0.44 + inkWidth * 0.5;
	const maxCenterX = cellW * 0.5 - inkWidth * 0.5 + 0.1;
	const preferredCenterX = Math.max(0.66, deskW * 0.36);
	const offsetX = Math.max(minCenterX, Math.min(maxCenterX, preferredCenterX));

	return {
		offsetX,
		baseY: charCount >= 3 ? 1.12 : 1.04,
		offsetZ: 0.04,
		width,
		height,
		inkWidth,
		tone
	};
}
