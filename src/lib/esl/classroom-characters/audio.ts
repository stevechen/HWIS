export type ClassroomSfxKind = 'positive' | 'positive_big' | 'negative' | 'redeem' | 'swap';

export const POSITIVE_NOTE_OFFSETS_SEC = [0, 0.06, 0.12, 0.18] as const;
export const POSITIVE_BIG_NOTE_OFFSETS_SEC = [0, 0.05, 0.1, 0.15, 0.2] as const;
export const NEGATIVE_NOTE_OFFSETS_SEC = [0, 0.17, 0.34] as const;

let sharedCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
	if (typeof window === 'undefined') return null;
	const AudioCtor =
		window.AudioContext ??
		(window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
	if (!AudioCtor) return null;
	if (!sharedCtx) {
		try {
			sharedCtx = new AudioCtor();
		} catch {
			return null;
		}
	}
	if (sharedCtx.state === 'suspended') {
		void sharedCtx.resume().catch(() => {});
	}
	return sharedCtx;
}

function playTone(
	ctx: AudioContext,
	freq: number,
	startOffset: number,
	duration: number,
	type: OscillatorType,
	peakGain: number
) {
	const start = ctx.currentTime + startOffset;
	const osc = ctx.createOscillator();
	const gain = ctx.createGain();
	osc.type = type;
	osc.frequency.setValueAtTime(freq, start);
	gain.gain.setValueAtTime(0.0001, start);
	gain.gain.exponentialRampToValueAtTime(peakGain, start + 0.01);
	gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
	osc.connect(gain);
	gain.connect(ctx.destination);
	osc.start(start);
	osc.stop(start + duration + 0.02);
}

/**
 * Plays a warm marimba/bell chime note with an optional soft octave sparkle.
 */
function playChimeNote(
	ctx: AudioContext,
	freq: number,
	startOffset: number,
	duration: number,
	peakGain: number,
	shimmer = true
) {
	playTone(ctx, freq, startOffset, duration, 'triangle', peakGain);
	if (shimmer) {
		playTone(ctx, freq * 2, startOffset, duration * 0.8, 'sine', peakGain * 0.32);
	}
}

/**
 * Plays a playful muted-trombone downward glide through a sweeping lowpass filter.
 */
function playTromboneDip(
	ctx: AudioContext,
	startFreq: number,
	endFreq: number,
	startOffset: number,
	duration: number,
	peakGain: number
) {
	const start = ctx.currentTime + startOffset;
	const end = start + duration;

	const filter = ctx.createBiquadFilter();
	filter.type = 'lowpass';
	filter.frequency.setValueAtTime(950, start);
	filter.frequency.exponentialRampToValueAtTime(380, end);
	filter.Q.setValueAtTime(1.4, start);

	const env = ctx.createGain();
	env.gain.setValueAtTime(0.0001, start);
	env.gain.exponentialRampToValueAtTime(peakGain, start + 0.025);
	env.gain.exponentialRampToValueAtTime(peakGain * 0.82, start + duration * 0.65);
	env.gain.exponentialRampToValueAtTime(0.0001, end);

	const saw = ctx.createOscillator();
	const sawMix = ctx.createGain();
	saw.type = 'sawtooth';
	saw.frequency.setValueAtTime(startFreq, start);
	saw.frequency.exponentialRampToValueAtTime(endFreq, end);
	sawMix.gain.setValueAtTime(0.45, start);

	const tri = ctx.createOscillator();
	const triMix = ctx.createGain();
	tri.type = 'triangle';
	tri.frequency.setValueAtTime(startFreq, start);
	tri.frequency.exponentialRampToValueAtTime(endFreq, end);
	triMix.gain.setValueAtTime(0.65, start);

	saw.connect(sawMix);
	sawMix.connect(filter);
	tri.connect(triMix);
	triMix.connect(filter);
	filter.connect(env);
	env.connect(ctx.destination);

	saw.start(start);
	tri.start(start);
	saw.stop(end + 0.03);
	tri.stop(end + 0.03);
}

/**
 * Plays a synthesized Web Audio classroom cue.
 */
export function playClassroomSfx(kind: ClassroomSfxKind): void {
	const ctx = getAudioContext();
	if (!ctx) return;

	try {
		switch (kind) {
			case 'positive':
				playChimeNote(ctx, 523.25, POSITIVE_NOTE_OFFSETS_SEC[0], 0.16, 0.16); // C5
				playChimeNote(ctx, 659.25, POSITIVE_NOTE_OFFSETS_SEC[1], 0.18, 0.17); // E5
				playChimeNote(ctx, 783.99, POSITIVE_NOTE_OFFSETS_SEC[2], 0.22, 0.18); // G5
				playChimeNote(ctx, 1046.5, POSITIVE_NOTE_OFFSETS_SEC[3], 0.34, 0.2); // C6
				playTone(ctx, 1318.5, POSITIVE_NOTE_OFFSETS_SEC[3], 0.3, 'sine', 0.075); // E6 sparkle
				break;
			case 'positive_big':
				playChimeNote(ctx, 523.25, POSITIVE_BIG_NOTE_OFFSETS_SEC[0], 0.15, 0.16); // C5
				playChimeNote(ctx, 659.25, POSITIVE_BIG_NOTE_OFFSETS_SEC[1], 0.16, 0.17); // E5
				playChimeNote(ctx, 783.99, POSITIVE_BIG_NOTE_OFFSETS_SEC[2], 0.18, 0.18); // G5
				playChimeNote(ctx, 987.77, POSITIVE_BIG_NOTE_OFFSETS_SEC[3], 0.2, 0.18); // B5
				playChimeNote(ctx, 1046.5, POSITIVE_BIG_NOTE_OFFSETS_SEC[4], 0.46, 0.2); // C6
				playChimeNote(ctx, 1318.5, POSITIVE_BIG_NOTE_OFFSETS_SEC[4], 0.46, 0.14); // E6
				playChimeNote(ctx, 1567.98, POSITIVE_BIG_NOTE_OFFSETS_SEC[4], 0.46, 0.12); // G6
				break;
			case 'negative':
				playTromboneDip(ctx, 311.13, 302, NEGATIVE_NOTE_OFFSETS_SEC[0], 0.18, 0.16); // Eb4
				playTromboneDip(ctx, 293.66, 285, NEGATIVE_NOTE_OFFSETS_SEC[1], 0.18, 0.16); // D4
				playTromboneDip(ctx, 277.18, 233.08, NEGATIVE_NOTE_OFFSETS_SEC[2], 0.44, 0.18); // Db4 -> Bb3
				break;
			case 'redeem':
				playChimeNote(ctx, 987.77, 0, 0.14, 0.14); // B5
				playChimeNote(ctx, 1318.5, 0.07, 0.18, 0.16); // E6
				playChimeNote(ctx, 783.99, 0.16, 0.34, 0.12, false); // G5
				playChimeNote(ctx, 1046.5, 0.16, 0.36, 0.15); // C6
				playChimeNote(ctx, 1318.5, 0.16, 0.38, 0.12, false); // E6
				break;
			case 'swap':
				playChimeNote(ctx, 440, 0, 0.1, 0.12, false); // A4
				playChimeNote(ctx, 659.25, 0.055, 0.16, 0.14); // E5
				break;
		}
	} catch {
		// Swallow audio scheduling errors in restricted browser contexts.
	}
}
