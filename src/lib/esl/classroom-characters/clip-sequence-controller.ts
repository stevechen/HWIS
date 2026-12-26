import type * as ThreeTypes from 'three';
import type { ThreeModule } from './procedural-models';

export interface ClipBeat {
	readonly clip: string;
	readonly durationSec: number;
	readonly timeScale: number;
	readonly fadeSec: number;
	/** Root-holder hover / glide height in metres. 0 = grounded. */
	readonly lift: number;
}

export interface ClipSequenceView {
	readonly beatIndex: number;
	readonly previousBeatIndex: number;
	/** Eased 0..1 crossfade weight toward beatIndex. 1 when settled. */
	readonly blend: number;
	readonly beatElapsed: number;
	readonly beatProgress: number;
	/** Eased 0..1 start/stop envelope for root motion. 1 while playing. */
	readonly gain: number;
}

export interface QuirkyClipMotion {
	readonly view: ClipSequenceView;
	readonly sequence: readonly ClipBeat[];
}

export const QUIRKY_CLIP_SEQUENCES: Readonly<Record<string, readonly ClipBeat[]>> = {
	sparrow: [
		{ clip: 'Idle_A', durationSec: 0.55, timeScale: 0.7, fadeSec: 0.2, lift: 0 },
		{ clip: 'Fly', durationSec: 2.65, timeScale: 0.72, fadeSec: 0.22, lift: 0.32 },
		{ clip: 'Idle_A', durationSec: 0.85, timeScale: 0.62, fadeSec: 0.26, lift: 0 }
	],
	taipan: [
		{ clip: 'Idle_A', durationSec: 1.3, timeScale: 0.55, fadeSec: 0.24, lift: 0 },
		{ clip: 'Swim', durationSec: 2.2, timeScale: 0.6, fadeSec: 0.24, lift: 0 },
		{ clip: 'Walk', durationSec: 1.3, timeScale: 0.55, fadeSec: 0.24, lift: 0 }
	],
	herring: [
		{ clip: 'Swim', durationSec: 2.1, timeScale: 0.65, fadeSec: 0.26, lift: 0.08 },
		{ clip: 'Idle_A', durationSec: 1.6, timeScale: 0.52, fadeSec: 0.24, lift: 0.11 }
	],
	inkfish: [
		// Exact integer multiples of the 0.4167s (10/24s) clip cycle at 0.5x speed (0.8333s/stroke).
		{ clip: 'Swim', durationSec: 2.5, timeScale: 0.5, fadeSec: 0.2, lift: 0.085 },
		{ clip: 'Idle_A', durationSec: 1.667, timeScale: 0.5, fadeSec: 0.2, lift: 0.06 }
	],
	pudu: [
		{ clip: 'Idle_A', durationSec: 1.45, timeScale: 0.58, fadeSec: 0.22, lift: 0 },
		{ clip: 'Walk', durationSec: 1.5, timeScale: 0.55, fadeSec: 0.24, lift: 0 },
		{ clip: 'Eat', durationSec: 1.65, timeScale: 0.5, fadeSec: 0.26, lift: 0 }
	],
	muskrat: [
		{ clip: 'Idle_A', durationSec: 1.45, timeScale: 0.6, fadeSec: 0.22, lift: 0 },
		{ clip: 'Walk', durationSec: 1.35, timeScale: 0.5, fadeSec: 0.24, lift: 0 },
		{ clip: 'Eat', durationSec: 1.55, timeScale: 0.44, fadeSec: 0.26, lift: 0 }
	],
	colobus: [
		{ clip: 'Idle_C', durationSec: 1.4, timeScale: 0.52, fadeSec: 0.22, lift: 0 },
		{ clip: 'Walk', durationSec: 1.5, timeScale: 0.55, fadeSec: 0.24, lift: 0 },
		{ clip: 'Sit', durationSec: 1.7, timeScale: 0.5, fadeSec: 0.26, lift: 0 }
	],
	quirky_gecko: [
		{ clip: 'Idle_A', durationSec: 1.3, timeScale: 0.6, fadeSec: 0.2, lift: 0 },
		{ clip: 'Walk', durationSec: 1.4, timeScale: 0.52, fadeSec: 0.22, lift: 0 },
		{ clip: 'Idle_C', durationSec: 1.5, timeScale: 0.48, fadeSec: 0.24, lift: 0 }
	]
};

function ease01(value: number): number {
	const t = Math.max(0, Math.min(1, value));
	return t * t * (3 - 2 * t);
}

export function normalizeClipName(name: string): string {
	const pipe = name.lastIndexOf('|');
	return (pipe >= 0 ? name.slice(pipe + 1) : name).trim().toLowerCase();
}

export function findClipByName(
	animations: readonly ThreeTypes.AnimationClip[],
	name: string
): ThreeTypes.AnimationClip | null {
	const target = normalizeClipName(name);
	for (const clip of animations) {
		if (normalizeClipName(clip.name) === target) return clip;
	}
	return null;
}

interface ResolvedBeat extends ClipBeat {
	readonly clipObject: ThreeTypes.AnimationClip;
}

export interface ClipSequenceControllerOptions {
	readonly THREE: ThreeModule;
	readonly mixer: ThreeTypes.AnimationMixer;
	readonly animations: readonly ThreeTypes.AnimationClip[];
	readonly sequence: readonly ClipBeat[];
}

export class ClipSequenceController {
	private readonly THREE: ThreeModule;
	private readonly mixer: ThreeTypes.AnimationMixer;
	private readonly actions = new Map<string, ThreeTypes.AnimationAction>();
	private beats: readonly ResolvedBeat[];

	private readonly viewState: {
		beatIndex: number;
		previousBeatIndex: number;
		blend: number;
		beatElapsed: number;
		beatProgress: number;
		gain: number;
	} = { beatIndex: 0, previousBeatIndex: -1, blend: 1, beatElapsed: 0, beatProgress: 0, gain: 0 };

	private active: ThreeTypes.AnimationAction | null = null;
	private previous: ThreeTypes.AnimationAction | null = null;
	private beatIndex = 0;
	private previousBeatIndex = -1;
	private beatElapsed = 0;
	private fadeDuration = 0;
	private fadeRemaining = 0;
	private startFadeDuration = 0;
	private startFadeElapsed = 0;
	private stopFadeDuration = 0;
	private stopFadeElapsed = 0;
	private stopGainStart = 1;
	private speedMultiplier = 1;
	private running = false;
	private reducedMotion = false;
	private disposed = false;

	private constructor(
		THREE: ThreeModule,
		mixer: ThreeTypes.AnimationMixer,
		beats: readonly ResolvedBeat[]
	) {
		this.THREE = THREE;
		this.mixer = mixer;
		this.beats = beats;
	}

	public static create(options: ClipSequenceControllerOptions): ClipSequenceController | null {
		const beats: ResolvedBeat[] = [];
		for (const beat of options.sequence) {
			const clipObject = findClipByName(options.animations, beat.clip);
			if (!clipObject) return null;
			beats.push({ ...beat, clipObject });
		}
		if (beats.length === 0) return null;
		return new ClipSequenceController(options.THREE, options.mixer, beats);
	}

	public get sequence(): readonly ClipBeat[] {
		return this.beats;
	}

	public get view(): ClipSequenceView {
		return this.viewState;
	}

	public get isRunning(): boolean {
		return this.running;
	}

	public get isActive(): boolean {
		return !this.disposed && (this.running || this.active !== null);
	}

	public start(fadeInSec = 0.16): void {
		if (this.disposed || this.beats.length === 0) return;
		if (this.previous) {
			this.previous.stop();
			this.previous = null;
		}
		this.previousBeatIndex = -1;
		this.fadeDuration = 0;
		this.fadeRemaining = 0;
		this.stopFadeDuration = 0;
		this.stopFadeElapsed = 0;

		if (this.reducedMotion) {
			this.running = false;
			this.active?.stop();
			this.active = null;
			this.viewState.gain = 0;
			this.viewState.previousBeatIndex = -1;
			this.viewState.blend = 1;
			return;
		}

		const beat = this.beats[0];
		const action = this.actionFor(beat);
		if (!action) return;
		if (this.active && this.active !== action) this.active.stop();

		this.running = true;
		this.beatIndex = 0;
		this.beatElapsed = 0;
		this.active = action;
		action.reset();
		action.setLoop(this.THREE.LoopRepeat, Infinity);
		action.clampWhenFinished = false;
		action.timeScale = beat.timeScale * this.speedMultiplier;
		action.setEffectiveWeight(1);
		const fade = Math.max(0, fadeInSec);
		if (fade > 0) action.fadeIn(fade);
		action.play();

		this.startFadeDuration = fade;
		this.startFadeElapsed = 0;
		this.viewState.beatIndex = 0;
		this.viewState.previousBeatIndex = -1;
		this.viewState.blend = 1;
		this.viewState.beatElapsed = 0;
		this.viewState.beatProgress = 0;
		this.viewState.gain = fade > 0 ? 0 : 1;
	}

	public stop(fadeOutSec = 0.18): void {
		if (this.disposed) return;
		this.running = false;
		this.startFadeDuration = 0;
		this.startFadeElapsed = 0;
		if (this.previous) {
			this.previous.stop();
			this.previous = null;
		}
		this.previousBeatIndex = -1;
		this.viewState.previousBeatIndex = -1;
		this.viewState.blend = 1;

		const fade = this.reducedMotion ? 0 : Math.max(0, fadeOutSec);
		if (!this.active || fade <= 0) {
			this.active?.stop();
			this.active = null;
			this.stopFadeDuration = 0;
			this.stopFadeElapsed = 0;
			this.viewState.gain = 0;
			return;
		}
		this.stopGainStart = Math.max(0, Math.min(1, this.viewState.gain));
		this.active.fadeOut(fade);
		this.stopFadeDuration = fade;
		this.stopFadeElapsed = 0;
	}

	public setSpeedMultiplier(multiplier: number): void {
		if (this.disposed) return;
		this.speedMultiplier = Number.isFinite(multiplier) && multiplier > 0 ? multiplier : 1;
		if (this.active) {
			const beat = this.beats[this.beatIndex] ?? this.beats[0];
			if (beat) this.active.timeScale = beat.timeScale * this.speedMultiplier;
		}
		if (this.previous && this.previousBeatIndex >= 0) {
			const beat = this.beats[this.previousBeatIndex];
			if (beat) this.previous.timeScale = beat.timeScale * this.speedMultiplier;
		}
	}

	public setReducedMotion(reduced: boolean): void {
		if (this.disposed || this.reducedMotion === reduced) return;
		this.reducedMotion = reduced;
		if (!reduced) return;
		this.running = false;
		this.previous?.stop();
		this.previous = null;
		this.active?.stop();
		this.active = null;
		this.previousBeatIndex = -1;
		this.fadeDuration = 0;
		this.fadeRemaining = 0;
		this.startFadeDuration = 0;
		this.startFadeElapsed = 0;
		this.stopFadeDuration = 0;
		this.stopFadeElapsed = 0;
		this.viewState.previousBeatIndex = -1;
		this.viewState.blend = 1;
		this.viewState.gain = 0;
	}

	public update(dt: number): void {
		if (this.disposed || dt <= 0) return;

		if (!this.running) {
			if (!this.active) return;
			if (this.stopFadeDuration <= 0) {
				this.active.stop();
				this.active = null;
				this.viewState.gain = 0;
				return;
			}
			this.stopFadeElapsed = Math.min(this.stopFadeDuration, this.stopFadeElapsed + dt);
			const remaining = 1 - ease01(this.stopFadeElapsed / this.stopFadeDuration);
			this.viewState.gain = this.stopGainStart * remaining;
			if (this.stopFadeElapsed >= this.stopFadeDuration) {
				this.active.stop();
				this.active = null;
				this.stopFadeDuration = 0;
				this.stopFadeElapsed = 0;
				this.viewState.gain = 0;
			}
			return;
		}

		if (this.reducedMotion || this.beats.length === 0 || !this.active) return;

		if (this.startFadeDuration > 0) {
			this.startFadeElapsed = Math.min(this.startFadeDuration, this.startFadeElapsed + dt);
			this.viewState.gain = ease01(this.startFadeElapsed / this.startFadeDuration);
			if (this.startFadeElapsed >= this.startFadeDuration) {
				this.startFadeDuration = 0;
				this.startFadeElapsed = 0;
				this.viewState.gain = 1;
			}
		} else {
			this.viewState.gain = 1;
		}

		if (this.fadeDuration > 0) {
			this.fadeRemaining = Math.max(0, this.fadeRemaining - dt);
			const raw = 1 - this.fadeRemaining / this.fadeDuration;
			this.viewState.blend = ease01(raw);
			if (raw >= 1) {
				this.previous?.stop();
				this.previous = null;
				this.fadeDuration = 0;
				this.fadeRemaining = 0;
				this.previousBeatIndex = -1;
				this.viewState.previousBeatIndex = -1;
				this.viewState.blend = 1;
			}
		}

		const beat = this.beats[this.beatIndex];
		if (!beat) return;
		this.beatElapsed += dt;
		if (this.beatElapsed >= beat.durationSec) {
			const overshoot = this.beatElapsed - beat.durationSec;
			this.beginBeat((this.beatIndex + 1) % this.beats.length, overshoot);
		}
		const current = this.beats[this.beatIndex];
		if (!current) return;
		const elapsed = Math.min(this.beatElapsed, current.durationSec);
		this.viewState.beatIndex = this.beatIndex;
		this.viewState.previousBeatIndex = this.fadeDuration > 0 ? this.previousBeatIndex : -1;
		if (this.fadeDuration <= 0) this.viewState.blend = 1;
		this.viewState.beatElapsed = elapsed;
		this.viewState.beatProgress = elapsed / Math.max(0.001, current.durationSec);
	}

	private beginBeat(nextIndex: number, elapsed: number): void {
		const outgoingIndex = this.beatIndex;
		const nextBeat = this.beats[nextIndex];
		if (!nextBeat) return;
		const nextAction = this.actionFor(nextBeat);
		this.beatIndex = nextIndex;
		this.beatElapsed = Math.max(0, elapsed);
		if (this.previous) {
			this.previous.stop();
			this.previous = null;
		}
		if (!nextAction) return;

		const current = this.active;
		if (current === nextAction) {
			// Same clip on loop wrap (sparrow Idle_A -> Idle_A): keep phase, just retime.
			current.timeScale = nextBeat.timeScale * this.speedMultiplier;
			current.enabled = true;
			current.paused = false;
			current.setEffectiveWeight(1);
			if (!current.isRunning()) current.play();
			this.fadeDuration = 0;
			this.fadeRemaining = 0;
			this.previousBeatIndex = -1;
			this.viewState.previousBeatIndex = -1;
			this.viewState.blend = 1;
			this.viewState.beatIndex = nextIndex;
			return;
		}

		nextAction.reset();
		nextAction.setLoop(this.THREE.LoopRepeat, Infinity);
		nextAction.clampWhenFinished = false;
		nextAction.timeScale = nextBeat.timeScale * this.speedMultiplier;
		nextAction.setEffectiveWeight(1);
		nextAction.play();

		const fadeSec = Math.max(0, nextBeat.fadeSec);
		if (!current) {
			this.active = nextAction;
			this.fadeDuration = 0;
			this.fadeRemaining = 0;
			this.previousBeatIndex = -1;
			this.viewState.previousBeatIndex = -1;
			this.viewState.blend = 1;
			this.viewState.beatIndex = nextIndex;
			return;
		}

		if (fadeSec > 0) {
			current.crossFadeTo(nextAction, fadeSec, false);
			this.previous = current;
			this.previousBeatIndex = outgoingIndex;
			this.fadeDuration = fadeSec;
			this.fadeRemaining = fadeSec;
			this.viewState.previousBeatIndex = outgoingIndex;
			this.viewState.blend = 0;
		} else {
			current.stop();
			this.previous = null;
			this.previousBeatIndex = -1;
			this.fadeDuration = 0;
			this.fadeRemaining = 0;
			this.viewState.previousBeatIndex = -1;
			this.viewState.blend = 1;
		}
		this.active = nextAction;
		this.viewState.beatIndex = nextIndex;
	}

	private actionFor(beat: ResolvedBeat): ThreeTypes.AnimationAction | null {
		if (this.disposed) return null;
		const key = normalizeClipName(beat.clipObject.name);
		const existing = this.actions.get(key);
		if (existing) return existing;
		const action = this.mixer.clipAction(beat.clipObject);
		this.actions.set(key, action);
		return action;
	}

	public dispose(): void {
		if (this.disposed) return;
		this.disposed = true;
		this.running = false;
		this.previous?.stop();
		this.active?.stop();
		this.previous = null;
		this.active = null;
		for (const action of this.actions.values()) action.stop();
		this.actions.clear();
		this.beats = [];
		this.fadeDuration = 0;
		this.fadeRemaining = 0;
		this.viewState.gain = 0;
	}
}

export interface QuirkyRootMotion {
	offsetY: number;
	rotX: number;
	rotY: number;
	rotZ: number;
	scaleX: number;
	scaleY: number;
	scaleZ: number;
}

type QuirkyProfile = 'bird' | 'serpent' | 'fish' | 'grounded';

const QUIRKY_PROFILES: Readonly<Record<string, QuirkyProfile>> = {
	sparrow: 'bird',
	taipan: 'serpent',
	herring: 'fish',
	inkfish: 'fish',
	pudu: 'grounded',
	muskrat: 'grounded',
	colobus: 'grounded',
	quirky_gecko: 'grounded'
};

function zeroMotion(): QuirkyRootMotion {
	return { offsetY: 0, rotX: 0, rotY: 0, rotZ: 0, scaleX: 0, scaleY: 0, scaleZ: 0 };
}

export function clipSequenceViewAt(
	sequence: readonly ClipBeat[],
	elapsed: number
): ClipSequenceView {
	if (sequence.length === 0) {
		return {
			beatIndex: 0,
			previousBeatIndex: -1,
			blend: 1,
			beatElapsed: 0,
			beatProgress: 0,
			gain: 1
		};
	}
	let total = 0;
	for (const beat of sequence) total += Math.max(0.001, beat.durationSec);
	const t = ((elapsed % total) + total) % total;
	let remaining = t;
	let index = sequence.length - 1;
	for (let i = 0; i < sequence.length; i++) {
		const dur = Math.max(0.001, sequence[i].durationSec);
		if (remaining < dur) {
			index = i;
			break;
		}
		remaining -= dur;
	}
	const dur = Math.max(0.001, sequence[index].durationSec);
	const local = Math.max(0, Math.min(dur, remaining));
	return {
		beatIndex: index,
		previousBeatIndex: -1,
		blend: 1,
		beatElapsed: local,
		beatProgress: local / dur,
		gain: 1
	};
}

export function sampleQuirkyHeroMotion(
	characterId: string,
	elapsed: number,
	selectedAnimActive: boolean,
	clipMotion?: QuirkyClipMotion
): QuirkyRootMotion | null {
	const profile = QUIRKY_PROFILES[characterId];
	const definition = QUIRKY_CLIP_SEQUENCES[characterId];
	if (!profile || !definition || definition.length === 0) return null;

	if (!clipMotion) {
		if (!selectedAnimActive) return zeroMotion();
		return sampleSequenceMotion(
			characterId,
			profile,
			definition,
			clipSequenceViewAt(definition, elapsed),
			elapsed
		);
	}
	if (clipMotion.sequence.length === 0) return zeroMotion();
	return sampleSequenceMotion(characterId, profile, clipMotion.sequence, clipMotion.view, elapsed);
}

function sampleSequenceMotion(
	characterId: string,
	profile: QuirkyProfile,
	sequence: readonly ClipBeat[],
	view: ClipSequenceView,
	t: number
): QuirkyRootMotion {
	if (profile === 'grounded') return zeroMotion();
	const current = sequence[view.beatIndex] ?? sequence[0];
	if (!current) return zeroMotion();
	const gain = Math.max(0, Math.min(1, view.gain));
	if (gain <= 0) return zeroMotion();

	const blend = Math.max(0, Math.min(1, view.blend));
	const previous = view.previousBeatIndex >= 0 ? sequence[view.previousBeatIndex] : undefined;
	const wCur = blend;
	const wPrev = previous ? 1 - blend : 0;
	const weightOf = (match: (clip: string) => boolean): number => {
		const curW = match(current.clip) ? wCur : 0;
		const prevW = previous && match(previous.clip) ? wPrev : 0;
		return (curW + prevW) * gain;
	};

	let offsetY = (current.lift * wCur + (previous?.lift ?? 0) * wPrev) * gain;
	let rotX = 0;
	let rotY = 0;
	let rotZ = 0;

	if (profile === 'bird') {
		const inFlight = weightOf((clip) => clip.toLowerCase() === 'fly');
		offsetY += Math.sin(t * 4.6) * 0.018 * inFlight;
		rotZ = Math.sin(t * 1.8) * 0.11 * inFlight;
		rotX = (-0.06 + Math.cos(t * 2.4) * 0.022) * inFlight;
		rotY = Math.sin(t * 0.85) * 0.1 * inFlight;
	} else if (profile === 'fish') {
		const nearLift = Math.min(1, offsetY / 0.06);
		if (characterId === 'inkfish') {
			// Phase-lock vertical jet propulsion directly to the 10/24s tentacle stroke cycle.
			const strokePhase = ((view.beatElapsed * current.timeScale) / (10 / 24)) * Math.PI * 2;
			const jetAmp = current.clip.toLowerCase() === 'swim' ? 0.024 : 0.012;
			offsetY += Math.cos(strokePhase) * jetAmp * nearLift;
			rotZ = Math.sin(strokePhase * 0.5) * 0.045 * nearLift;
			rotX = Math.sin(strokePhase) * 0.025 * nearLift;
			rotY = Math.sin(t * 0.75) * 0.065 * nearLift;
		} else {
			offsetY += Math.sin(t * 1.55) * 0.012 * nearLift;
			rotZ = Math.sin(t * 1.15) * 0.05 * nearLift;
			rotX = Math.cos(t * 1.45) * 0.022 * nearLift;
			rotY = Math.sin(t * 0.8) * 0.07 * nearLift;
		}
	} else if (profile === 'serpent') {
		const inWeave = weightOf((clip) => {
			const lower = clip.toLowerCase();
			return lower === 'swim' || lower === 'walk';
		});
		rotY = Math.sin(t * 1.6) * 0.065 * inWeave;
		rotZ = Math.sin(t * 1.6 + 0.6) * 0.02 * inWeave;
	}

	return { offsetY, rotX, rotY, rotZ, scaleX: 0, scaleY: 0, scaleZ: 0 };
}
