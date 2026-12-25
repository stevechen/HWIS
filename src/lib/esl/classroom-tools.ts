export const GROUP_PALETTE = [
	'#059669',
	'#2563eb',
	'#d97706',
	'#9333ea',
	'#e11d48',
	'#0891b2',
	'#65a30d',
	'#c026d3',
	'#ea580c',
	'#4f46e5'
] as const;

export type GeneratedGroup<T extends string = string> = {
	id: string;
	name: string;
	color: string;
	studentIds: T[];
};

export function formatClockDuration(totalSeconds: number): string {
	const safe = Number.isFinite(totalSeconds) && totalSeconds > 0 ? Math.floor(totalSeconds) : 0;
	const minutes = Math.floor(safe / 60);
	const seconds = safe % 60;
	return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function playWebAudioChime(): boolean {
	if (
		typeof globalThis === 'undefined' ||
		!('AudioContext' in globalThis) ||
		typeof globalThis.AudioContext !== 'function'
	) {
		return false;
	}
	try {
		const ctx = new globalThis.AudioContext();
		const now = ctx.currentTime;
		const gain = ctx.createGain();
		gain.gain.setValueAtTime(0.16, now);
		gain.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
		gain.connect(ctx.destination);

		const first = ctx.createOscillator();
		first.type = 'sine';
		first.frequency.setValueAtTime(880, now);
		first.connect(gain);
		first.start(now);
		first.stop(now + 0.25);

		const second = ctx.createOscillator();
		second.type = 'sine';
		second.frequency.setValueAtTime(660, now + 0.25);
		second.connect(gain);
		second.start(now + 0.25);
		second.stop(now + 0.55);

		return true;
	} catch {
		return false;
	}
}

export function generateBalancedGroups<T extends string>(args: {
	studentIds: readonly T[];
	mode: 'pairs' | 'n_groups' | 'size_k';
	value: number;
	avoidGroups: readonly { studentIds: readonly T[] }[];
	noisyStudentIds?: readonly T[];
	respectAvoid: boolean;
	rng?: () => number;
}): GeneratedGroup<T>[] {
	const unique = Array.from(new Set(args.studentIds));
	if (unique.length === 0) return [];

	const rng = args.rng ?? Math.random;
	const shuffled = unique.slice();
	for (let i = shuffled.length - 1; i > 0; i--) {
		const j = Math.floor(rng() * (i + 1));
		const tmp = shuffled[i];
		shuffled[i] = shuffled[j];
		shuffled[j] = tmp;
	}

	let numGroups: number;
	if (args.mode === 'pairs') {
		numGroups = Math.max(1, Math.ceil(shuffled.length / 2));
	} else if (args.mode === 'size_k') {
		numGroups = Math.max(1, Math.ceil(shuffled.length / Math.max(2, Math.floor(args.value))));
	} else {
		numGroups = Math.max(1, Math.min(shuffled.length, Math.floor(args.value)));
	}

	const buckets: T[][] = Array.from({ length: numGroups }, () => []);

	const avoidMap = new Map<T, Set<T>>();
	if (args.respectAvoid) {
		for (const group of args.avoidGroups) {
			for (const a of group.studentIds) {
				let set = avoidMap.get(a);
				if (!set) {
					set = new Set<T>();
					avoidMap.set(a, set);
				}
				for (const b of group.studentIds) {
					if (a !== b) set.add(b);
				}
			}
		}
	}
	const noisySet = new Set<T>(args.respectAvoid ? (args.noisyStudentIds ?? []) : []);

	for (const student of shuffled) {
		const avoid = avoidMap.get(student);
		const isNoisy = noisySet.has(student);
		let bestIndex = 0;
		let bestScore = Number.POSITIVE_INFINITY;
		for (let idx = 0; idx < buckets.length; idx++) {
			const bucket = buckets[idx];
			let avoidConflicts = 0;
			if (avoid) {
				for (const member of bucket) {
					if (avoid.has(member)) avoidConflicts++;
				}
			}
			let noisyConflicts = 0;
			if (isNoisy) {
				for (const member of bucket) {
					if (noisySet.has(member)) noisyConflicts++;
				}
			}
			const score = avoidConflicts * 100 + noisyConflicts * 10 + bucket.length;
			if (score < bestScore) {
				bestScore = score;
				bestIndex = idx;
			}
		}
		buckets[bestIndex].push(student);
	}

	return buckets.map((ids, idx) => ({
		id: 'grp-' + (idx + 1),
		name: args.mode === 'pairs' ? 'Pair ' + (idx + 1) : 'Team ' + (idx + 1),
		color: GROUP_PALETTE[idx % GROUP_PALETTE.length],
		studentIds: ids
	}));
}
