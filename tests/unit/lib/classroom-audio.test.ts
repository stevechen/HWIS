import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';

interface MockAudioParam {
	setValueAtTime: ReturnType<typeof vi.fn>;
	exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
}

interface MockOscillator {
	type: OscillatorType;
	frequency: MockAudioParam;
	connect: ReturnType<typeof vi.fn>;
	start: ReturnType<typeof vi.fn>;
	stop: ReturnType<typeof vi.fn>;
}

interface MockGain {
	gain: MockAudioParam;
	connect: ReturnType<typeof vi.fn>;
}

interface MockFilter {
	type: BiquadFilterType;
	frequency: MockAudioParam;
	Q: MockAudioParam;
	connect: ReturnType<typeof vi.fn>;
}

function makeParam(): MockAudioParam {
	return {
		setValueAtTime: vi.fn(),
		exponentialRampToValueAtTime: vi.fn()
	};
}

function installMockAudioContext(state: AudioContextState = 'running') {
	const oscillators: MockOscillator[] = [];
	const gains: MockGain[] = [];
	const filters: MockFilter[] = [];
	const resume = vi.fn().mockResolvedValue(undefined);

	const mockCtx = {
		currentTime: 10,
		state,
		destination: {},
		resume,
		createOscillator: vi.fn(() => {
			const osc: MockOscillator = {
				type: 'sine',
				frequency: makeParam(),
				connect: vi.fn(),
				start: vi.fn(),
				stop: vi.fn()
			};
			oscillators.push(osc);
			return osc;
		}),
		createGain: vi.fn(() => {
			const gain: MockGain = {
				gain: makeParam(),
				connect: vi.fn()
			};
			gains.push(gain);
			return gain;
		}),
		createBiquadFilter: vi.fn(() => {
			const filter: MockFilter = {
				type: 'lowpass',
				frequency: makeParam(),
				Q: makeParam(),
				connect: vi.fn()
			};
			filters.push(filter);
			return filter;
		})
	};

	const AudioContextCtor = vi.fn(function () {
		return mockCtx;
	});

	vi.stubGlobal('window', { AudioContext: AudioContextCtor });

	return { oscillators, gains, filters, resume, AudioContextCtor };
}

describe('playClassroomSfx', () => {
	beforeEach(() => {
		vi.resetModules();
	});

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('plays cheerful rising chimes for positive and fuller fanfare for positive_big', async () => {
		const mock = installMockAudioContext('suspended');
		const { playClassroomSfx } = await import('$lib/esl/classroom-characters/audio');

		playClassroomSfx('positive');
		expect(mock.resume).toHaveBeenCalledTimes(1);
		expect(mock.oscillators.length).toBeGreaterThanOrEqual(5);
		expect(mock.filters).toHaveLength(0);
		const posFreqs = mock.oscillators.map((osc) => osc.frequency.setValueAtTime.mock.calls[0]?.[0]);
		expect(posFreqs).toContain(523.25);
		expect(posFreqs).toContain(1046.5);

		const beforeBig = mock.oscillators.length;
		playClassroomSfx('positive_big');
		const bigCount = mock.oscillators.length - beforeBig;
		expect(bigCount).toBeGreaterThan(9);
		const bigFreqs = mock.oscillators
			.slice(beforeBig)
			.map((osc) => osc.frequency.setValueAtTime.mock.calls[0]?.[0]);
		expect(bigFreqs).toContain(1567.98);
	});

	it('plays a downtrodden filtered trombone glide for negative points', async () => {
		const mock = installMockAudioContext();
		const { playClassroomSfx } = await import('$lib/esl/classroom-characters/audio');

		playClassroomSfx('negative');
		expect(mock.filters).toHaveLength(3);
		for (const filter of mock.filters) {
			expect(filter.type).toBe('lowpass');
			expect(filter.frequency.exponentialRampToValueAtTime).toHaveBeenCalledWith(
				380,
				expect.any(Number)
			);
		}
		const lastOsc = mock.oscillators[mock.oscillators.length - 1];
		expect(lastOsc.frequency.exponentialRampToValueAtTime).toHaveBeenCalledWith(
			233.08,
			expect.any(Number)
		);
	});

	it('plays redeem and swap cues cleanly', async () => {
		const mock = installMockAudioContext();
		const { playClassroomSfx } = await import('$lib/esl/classroom-characters/audio');

		playClassroomSfx('redeem');
		expect(mock.oscillators.length).toBeGreaterThanOrEqual(6);
		const afterRedeem = mock.oscillators.length;

		playClassroomSfx('swap');
		expect(mock.oscillators.length - afterRedeem).toBeGreaterThanOrEqual(3);
	});

	it('no-ops safely when AudioContext is missing or throws', async () => {
		vi.stubGlobal('window', {});
		const { playClassroomSfx } = await import('$lib/esl/classroom-characters/audio');
		expect(() => playClassroomSfx('positive')).not.toThrow();

		vi.resetModules();
		vi.stubGlobal('window', {
			AudioContext: vi.fn(function () {
				throw new Error('blocked');
			})
		});
		const mod2 = await import('$lib/esl/classroom-characters/audio');
		expect(() => mod2.playClassroomSfx('negative')).not.toThrow();
	});
});
