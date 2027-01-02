import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';

vi.mock('$app/environment', () => ({ browser: true }));

type Listener = () => void;

class MockAudio {
	static instances: MockAudio[] = [];

	src: string;
	preload = '';
	volume = 1;
	loop = false;
	currentTime = 0;
	load = vi.fn();
	play = vi.fn<() => Promise<void>>(() => Promise.resolve());
	pause = vi.fn(() => {
		this.emit('pause');
	});
	private listeners = new Map<string, Set<Listener>>();

	constructor(src = '') {
		this.src = src;
		MockAudio.instances.push(this);
	}

	addEventListener(type: string, listener: Listener, options?: { once?: boolean }): void {
		const wrapped = options?.once
			? () => {
					this.removeEventListener(type, wrapped);
					listener();
				}
			: listener;
		let set = this.listeners.get(type);
		if (!set) {
			set = new Set();
			this.listeners.set(type, set);
		}
		set.add(wrapped);
	}

	removeEventListener(type: string, listener: Listener): void {
		this.listeners.get(type)?.delete(listener);
	}

	emit(type: string): void {
		for (const listener of this.listeners.get(type) ?? []) {
			listener();
		}
	}
}

describe('Brawl Arena MP3 audio player', () => {
	const storageMap = new Map<string, string>();
	const mockLocalStorage = {
		getItem: vi.fn((key: string) => storageMap.get(key) ?? null),
		setItem: vi.fn((key: string, value: string) => {
			storageMap.set(key, value);
		}),
		removeItem: vi.fn((key: string) => {
			storageMap.delete(key);
		}),
		clear: vi.fn(() => {
			storageMap.clear();
		})
	};

	beforeEach(() => {
		vi.resetModules();
		MockAudio.instances = [];
		storageMap.clear();
		vi.clearAllMocks();
		vi.stubGlobal('Audio', MockAudio);
		vi.stubGlobal('localStorage', mockLocalStorage);
	});

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('plays the mapped MP3 URL at the configured volume', async () => {
		const { BRAWL_ASSETS } = await import('$lib/games/brawl-assets');
		const { playSfx, saveAudioSettings } = await import('$lib/games/audio');

		saveAudioSettings({ muted: false, volume: 0.45 });
		playSfx('goal');

		expect(MockAudio.instances).toHaveLength(1);
		const instance = MockAudio.instances[0];
		expect(instance.src).toBe(BRAWL_ASSETS.sfx.goal);
		expect(instance.volume).toBe(0.45);
		expect(instance.play).toHaveBeenCalledTimes(1);
	});

	it('updates active volume live, pauses immediately on mute, and suppresses new playback', async () => {
		const { playSfx, saveAudioSettings } = await import('$lib/games/audio');

		saveAudioSettings({ muted: false, volume: 0.8 });
		playSfx('victory');
		const victory = MockAudio.instances[0];
		expect(victory.volume).toBe(0.8);

		saveAudioSettings({ muted: false, volume: 0.3 });
		expect(victory.volume).toBe(0.3);
		expect(victory.pause).not.toHaveBeenCalled();

		saveAudioSettings({ muted: true, volume: 0.3 });
		expect(victory.pause).toHaveBeenCalledTimes(1);
		expect(victory.currentTime).toBe(0);

		playSfx('goal');
		expect(MockAudio.instances).toHaveLength(1);
	});

	it('stops only matching clips in stopSfx and clears all clips in stopAllSfx', async () => {
		const { playSfx, stopAllSfx, stopSfx } = await import('$lib/games/audio');

		playSfx('wheelSpin');
		playSfx('timerWarn');
		playSfx('goal');

		const [wheel, timer, goal] = MockAudio.instances;
		stopSfx('wheelSpin');
		expect(wheel.pause).toHaveBeenCalledTimes(1);
		expect(timer.pause).not.toHaveBeenCalled();
		expect(goal.pause).not.toHaveBeenCalled();

		stopAllSfx();
		expect(timer.pause).toHaveBeenCalledTimes(1);
		expect(goal.pause).toHaveBeenCalledTimes(1);
	});

	it('preloads each unique SFX URL once', async () => {
		const { BRAWL_ASSETS } = await import('$lib/games/brawl-assets');
		const { preloadSfx } = await import('$lib/games/audio');

		const uniqueCount = new Set(Object.values(BRAWL_ASSETS.sfx)).size;
		preloadSfx();
		expect(MockAudio.instances).toHaveLength(uniqueCount);
		expect(
			MockAudio.instances.every((a) => a.preload === 'auto' && a.load.mock.calls.length === 1)
		).toBe(true);

		preloadSfx();
		expect(MockAudio.instances).toHaveLength(uniqueCount);
	});

	it('preloads arbitrary audio URLs once and skips duplicates', async () => {
		const { preloadAudioUrls } = await import('$lib/games/audio');

		preloadAudioUrls(['/a.mp3', '/b.mp3', '/a.mp3']);
		expect(MockAudio.instances).toHaveLength(2);
		expect(MockAudio.instances.map((a) => a.src)).toEqual(['/a.mp3', '/b.mp3']);
		expect(
			MockAudio.instances.every((a) => a.preload === 'auto' && a.load.mock.calls.length === 1)
		).toBe(true);

		preloadAudioUrls(['/b.mp3', '/c.mp3']);
		expect(MockAudio.instances).toHaveLength(3);
		expect(MockAudio.instances[2].src).toBe('/c.mp3');
	});

	it('plays and stops keyed audio clips with loop and volumeScale options', async () => {
		const { playAudioClip, saveAudioSettings, stopAudioClip, stopAllSfx } =
			await import('$lib/games/audio');

		saveAudioSettings({ muted: false, volume: 0.5 });
		playAudioClip('sfx', '/clip.mp3', { loop: true, volumeScale: 0.4 });
		const clip = MockAudio.instances[0];
		expect(clip.src).toBe('/clip.mp3');
		expect(clip.loop).toBe(true);
		expect(clip.volume).toBeCloseTo(0.2, 5);
		expect(clip.play).toHaveBeenCalledTimes(1);

		saveAudioSettings({ muted: false, volume: 0.8 });
		expect(clip.volume).toBeCloseTo(0.32, 5);

		playAudioClip('other', '/other.mp3');
		const other = MockAudio.instances[1];
		expect(other.loop).toBe(false);
		expect(other.volume).toBeCloseTo(0.8, 5);

		stopAudioClip('sfx');
		expect(clip.pause).toHaveBeenCalledTimes(1);
		expect(clip.currentTime).toBe(0);
		expect(other.pause).not.toHaveBeenCalled();

		playAudioClip('sfx', '/clip-2.mp3');
		const clip2 = MockAudio.instances[2];
		stopAllSfx();
		expect(other.pause).toHaveBeenCalledTimes(1);
		expect(clip2.pause).toHaveBeenCalledTimes(1);
	});

	it('starts, live-updates, and stops looping BGM respecting mute', async () => {
		const { isBgmPlaying, saveAudioSettings, startBgm, stopBgm } = await import('$lib/games/audio');

		expect(isBgmPlaying()).toBe(false);
		saveAudioSettings({ muted: false, volume: 0.75 });
		startBgm('/bgm.mp3');
		expect(isBgmPlaying()).toBe(true);
		expect(MockAudio.instances).toHaveLength(1);
		const bgm = MockAudio.instances[0];
		expect(bgm.src).toBe('/bgm.mp3');
		expect(bgm.loop).toBe(true);
		expect(bgm.volume).toBeCloseTo(0.24, 5);
		expect(bgm.play).toHaveBeenCalledTimes(1);

		// Calling startBgm again for the active URL is idempotent.
		startBgm('/bgm.mp3');
		expect(MockAudio.instances).toHaveLength(1);

		saveAudioSettings({ muted: false, volume: 0.5 });
		expect(bgm.volume).toBeCloseTo(0.16, 5);
		expect(bgm.pause).not.toHaveBeenCalled();

		saveAudioSettings({ muted: true, volume: 0.5 });
		expect(bgm.pause).toHaveBeenCalledTimes(1);
		expect(bgm.currentTime).toBe(0);
		expect(isBgmPlaying()).toBe(false);

		// Unmuting does not auto-start BGM without another startBgm call.
		saveAudioSettings({ muted: false, volume: 0.5 });
		expect(MockAudio.instances).toHaveLength(1);
		expect(isBgmPlaying()).toBe(false);

		// Muted or zero-volume calls to startBgm do not create/play audio.
		saveAudioSettings({ muted: true, volume: 0.5 });
		startBgm('/bgm-muted.mp3');
		expect(MockAudio.instances).toHaveLength(1);
		expect(isBgmPlaying()).toBe(false);

		saveAudioSettings({ muted: false, volume: 0 });
		startBgm('/bgm-zero.mp3');
		expect(MockAudio.instances).toHaveLength(1);
		expect(isBgmPlaying()).toBe(false);

		saveAudioSettings({ muted: false, volume: 0.4 });
		startBgm('/bgm-2.mp3');
		expect(isBgmPlaying()).toBe(true);
		const bgm2 = MockAudio.instances[1];
		expect(bgm2.volume).toBeCloseTo(0.128, 5);
		stopBgm();
		expect(bgm2.pause).toHaveBeenCalledTimes(1);
		expect(bgm2.currentTime).toBe(0);
		expect(isBgmPlaying()).toBe(false);
		stopBgm();
	});

	it('preloads and plays/stops Road Runner SFX through its manifest', async () => {
		const { ROAD_RUNNER_ASSETS } = await import('$lib/games/road-runner-assets');
		const { playRoadRunnerSfx, preloadRoadRunnerSfx, saveAudioSettings, stopRoadRunnerSfx } =
			await import('$lib/games/audio');

		saveAudioSettings({ muted: false, volume: 0.6 });
		playRoadRunnerSfx('meepMeep');
		const meep = MockAudio.instances[0];
		expect(meep.src).toBe(ROAD_RUNNER_ASSETS.sfx.meepMeep);
		expect(meep.volume).toBeCloseTo(0.6, 5);
		stopRoadRunnerSfx('meepMeep');
		expect(meep.pause).toHaveBeenCalledTimes(1);

		playRoadRunnerSfx('dice');
		playRoadRunnerSfx('explosion');
		const dice = MockAudio.instances[1];
		const explosion = MockAudio.instances[2];
		expect(dice.src).toBe(ROAD_RUNNER_ASSETS.sfx.dice);
		expect(explosion.src).toBe(ROAD_RUNNER_ASSETS.sfx.explosion);
		stopRoadRunnerSfx('dice');
		expect(dice.pause).toHaveBeenCalledTimes(1);
		expect(explosion.pause).not.toHaveBeenCalled();
		stopRoadRunnerSfx();
		expect(explosion.pause).toHaveBeenCalledTimes(1);

		const before = MockAudio.instances.length;
		const uniqueCount = new Set(Object.values(ROAD_RUNNER_ASSETS.sfx)).size;
		expect(uniqueCount).toBe(27);
		preloadRoadRunnerSfx();
		expect(MockAudio.instances.length - before).toBe(uniqueCount - 1);
		expect(
			MockAudio.instances.slice(before).some((a) => a.src === ROAD_RUNNER_ASSETS.sfx.roadRunnerBgm)
		).toBe(false);
		preloadRoadRunnerSfx();
		expect(MockAudio.instances.length - before).toBe(uniqueCount - 1);
	});

	it('reuses idle preloaded HTMLAudioElements and creates extra elements for polyphony', async () => {
		const { BRAWL_ASSETS } = await import('$lib/games/brawl-assets');
		const { playSfx, preloadSfx } = await import('$lib/games/audio');

		preloadSfx();
		const preloadCount = MockAudio.instances.length;
		const goalUrl = BRAWL_ASSETS.sfx.goal;
		const preloadedGoal = MockAudio.instances.find((a) => a.src === goalUrl);
		expect(preloadedGoal).toBeDefined();

		// First play reuses the idle preloaded element
		playSfx('goal');
		expect(MockAudio.instances).toHaveLength(preloadCount);
		expect(preloadedGoal?.play).toHaveBeenCalledTimes(1);

		// Concurrent second play creates a new element for polyphony
		playSfx('goal');
		expect(MockAudio.instances).toHaveLength(preloadCount + 1);
		const overlapGoal = MockAudio.instances[preloadCount];
		expect(overlapGoal.src).toBe(goalUrl);
		expect(overlapGoal.play).toHaveBeenCalledTimes(1);

		// Once the preloaded element finishes, it becomes reusable again
		preloadedGoal?.emit('ended');
		playSfx('goal');
		expect(MockAudio.instances).toHaveLength(preloadCount + 1);
		expect(preloadedGoal?.play).toHaveBeenCalledTimes(2);
	});
});

describe('Web Audio API SFX engine', () => {
	class MockGainNode {
		gain = { value: 1 };
		connect = vi.fn();
		disconnect = vi.fn();
	}

	class MockBufferSource {
		buffer: unknown = null;
		loop = false;
		onended: (() => void) | null = null;
		connect = vi.fn();
		disconnect = vi.fn();
		start = vi.fn();
		stop = vi.fn(() => {
			this.onended?.();
		});
	}

	class MockAudioContext {
		static instances: MockAudioContext[] = [];
		state: 'running' | 'suspended' = 'running';
		destination = {};
		sources: MockBufferSource[] = [];
		gains: MockGainNode[] = [];
		resume = vi.fn(() => {
			this.state = 'running';
			return Promise.resolve();
		});
		decodeAudioData = vi.fn((buf: ArrayBuffer) => Promise.resolve({ byteLength: buf.byteLength }));
		createBufferSource = vi.fn(() => {
			const src = new MockBufferSource();
			this.sources.push(src);
			return src;
		});
		createGain = vi.fn(() => {
			const gain = new MockGainNode();
			this.gains.push(gain);
			return gain;
		});

		constructor() {
			MockAudioContext.instances.push(this);
		}
	}

	const storageMap = new Map<string, string>();
	const mockLocalStorage = {
		getItem: vi.fn((key: string) => storageMap.get(key) ?? null),
		setItem: vi.fn((key: string, value: string) => {
			storageMap.set(key, value);
		}),
		removeItem: vi.fn((key: string) => {
			storageMap.delete(key);
		}),
		clear: vi.fn(() => {
			storageMap.clear();
		})
	};

	const flushMicrotasks = async (turns = 40) => {
		for (let i = 0; i < turns; i += 1) {
			await Promise.resolve();
		}
	};

	beforeEach(() => {
		vi.resetModules();
		MockAudio.instances = [];
		MockAudioContext.instances = [];
		storageMap.clear();
		vi.clearAllMocks();
		vi.stubGlobal('Audio', MockAudio);
		vi.stubGlobal('AudioContext', MockAudioContext);
		vi.stubGlobal('localStorage', mockLocalStorage);
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});

	it('preloads with max concurrency 4, deduplicates URLs, and skips Road Runner BGM', async () => {
		let inFlight = 0;
		let maxInFlight = 0;
		const resolvers: Array<() => void> = [];
		const fetchedUrls: string[] = [];

		const mockFetch = vi.fn((url: string) => {
			fetchedUrls.push(url);
			inFlight += 1;
			maxInFlight = Math.max(maxInFlight, inFlight);
			return new Promise<Response>((resolve) => {
				resolvers.push(() => {
					inFlight -= 1;
					resolve(new Response(new ArrayBuffer(8), { status: 200 }));
				});
			});
		});
		vi.stubGlobal('fetch', mockFetch);

		const { ROAD_RUNNER_ASSETS } = await import('$lib/games/road-runner-assets');
		const { preloadAudioUrls, preloadRoadRunnerSfx } = await import('$lib/games/audio');

		preloadRoadRunnerSfx();
		preloadRoadRunnerSfx();
		preloadAudioUrls([ROAD_RUNNER_ASSETS.sfx.dice]);

		expect(inFlight).toBe(4);
		expect(maxInFlight).toBe(4);

		while (resolvers.length > 0) {
			resolvers.shift()?.();
			await flushMicrotasks();
		}

		expect(maxInFlight).toBe(4);
		expect(fetchedUrls).toHaveLength(26);
		expect(fetchedUrls).not.toContain(ROAD_RUNNER_ASSETS.sfx.roadRunnerBgm);
		expect(new Set(fetchedUrls).size).toBe(26);
	});

	it('plays buffered SFX synchronously when AudioContext is running and updates live gain', async () => {
		const mockFetch = vi.fn(() =>
			Promise.resolve(new Response(new ArrayBuffer(8), { status: 200 }))
		);
		vi.stubGlobal('fetch', mockFetch);

		const { playSfx, preloadSfx, saveAudioSettings, stopSfx } = await import('$lib/games/audio');

		saveAudioSettings({ muted: false, volume: 0.8 });
		preloadSfx();
		await flushMicrotasks();

		const ctx = MockAudioContext.instances[0];
		const beforeSources = ctx.sources.length;
		playSfx('goal');
		// Started synchronously without awaiting microtasks
		expect(ctx.sources.length).toBe(beforeSources + 1);
		expect(ctx.sources[beforeSources].start).toHaveBeenCalledWith(0);
		expect(ctx.gains[beforeSources].gain.value).toBeCloseTo(0.8, 5);

		saveAudioSettings({ muted: false, volume: 0.25 });
		expect(ctx.gains[beforeSources].gain.value).toBeCloseTo(0.25, 5);

		stopSfx('goal');
		expect(ctx.sources[beforeSources].stop).toHaveBeenCalledTimes(1);
	});

	it('calls ctx.resume() synchronously inside playSfx when AudioContext is suspended', async () => {
		let resolveFetch: ((res: Response) => void) | undefined;
		const mockFetch = vi.fn(
			() =>
				new Promise<Response>((resolve) => {
					resolveFetch = resolve;
				})
		);
		vi.stubGlobal('fetch', mockFetch);

		const { playSfx } = await import('$lib/games/audio');

		// Instantiate and force suspended state before play
		const origCtor = MockAudioContext;
		class SuspendedAudioContext extends origCtor {
			constructor() {
				super();
				this.state = 'suspended';
			}
		}
		vi.stubGlobal('AudioContext', SuspendedAudioContext);

		playSfx('goal');
		const ctx = MockAudioContext.instances[0];
		// Must be called synchronously before fetch resolves!
		expect(ctx.resume).toHaveBeenCalledTimes(1);

		resolveFetch?.(new Response(new ArrayBuffer(8), { status: 200 }));
		await flushMicrotasks();
		expect(ctx.sources).toHaveLength(1);
		expect(ctx.sources[0].start).toHaveBeenCalledWith(0);
	});

	it('cancels in-flight loads when muted/stopped and skips stale one-shot SFX', async () => {
		vi.useFakeTimers();
		let resolveCancelled: ((res: Response) => void) | undefined;
		let resolveStale: ((res: Response) => void) | undefined;
		let callCount = 0;
		const mockFetch = vi.fn(() => {
			callCount += 1;
			return new Promise<Response>((resolve) => {
				if (callCount === 1) resolveCancelled = resolve;
				else resolveStale = resolve;
			});
		});
		vi.stubGlobal('fetch', mockFetch);

		const { playAudioClip, saveAudioSettings, stopAudioClip } = await import('$lib/games/audio');

		// Cancel in-flight clip via stopAudioClip
		playAudioClip('cancel-me', '/cancel.mp3');
		stopAudioClip('cancel-me');
		resolveCancelled?.(new Response(new ArrayBuffer(8), { status: 200 }));
		await flushMicrotasks();
		expect(MockAudioContext.instances[0].sources).toHaveLength(0);

		// Cancel in-flight clip via mute
		playAudioClip('stale-me', '/stale.mp3');
		saveAudioSettings({ muted: true, volume: 0.7 });
		saveAudioSettings({ muted: false, volume: 0.7 });
		resolveStale?.(new Response(new ArrayBuffer(8), { status: 200 }));
		await flushMicrotasks();
		expect(MockAudioContext.instances[0].sources).toHaveLength(0);

		// Stale one-shot (> 1500ms) is skipped
		let resolveDelayed: ((res: Response) => void) | undefined;
		mockFetch.mockImplementationOnce(
			() =>
				new Promise<Response>((resolve) => {
					resolveDelayed = resolve;
				})
		);
		playAudioClip('delayed', '/delayed.mp3');
		vi.advanceTimersByTime(1600);
		resolveDelayed?.(new Response(new ArrayBuffer(8), { status: 200 }));
		await flushMicrotasks();
		expect(MockAudioContext.instances[0].sources).toHaveLength(0);
		expect(MockAudio.instances).toHaveLength(0);
	});

	it('falls back to HTMLAudioElement when decodeAudioData fails', async () => {
		const mockFetch = vi.fn(() =>
			Promise.resolve(new Response(new ArrayBuffer(8), { status: 200 }))
		);
		vi.stubGlobal('fetch', mockFetch);

		class FailingDecodeAudioContext extends MockAudioContext {
			override decodeAudioData = vi.fn(() => Promise.reject(new Error('decode failed')));
		}
		vi.stubGlobal('AudioContext', FailingDecodeAudioContext);

		const { playAudioClip } = await import('$lib/games/audio');
		playAudioClip('bad', '/bad.mp3');
		await flushMicrotasks();

		expect(MockAudioContext.instances[0].sources).toHaveLength(0);
		expect(MockAudio.instances).toHaveLength(1);
		expect(MockAudio.instances[0].src).toBe('/bad.mp3');
		expect(MockAudio.instances[0].play).toHaveBeenCalledTimes(1);

		// Subsequent calls bypass failed Web Audio decode and go straight to HTMLAudioElement
		playAudioClip('bad', '/bad.mp3');
		expect(mockFetch).toHaveBeenCalledTimes(1);
		expect(MockAudio.instances).toHaveLength(2);
	});
});

describe('Boss Battle MP3 & synthesized SFX engine', () => {
	function makeParam(initial = 0) {
		return {
			value: initial,
			setValueAtTime: vi.fn(),
			linearRampToValueAtTime: vi.fn(),
			exponentialRampToValueAtTime: vi.fn()
		};
	}

	class MockAudioNode {
		connect = vi.fn();
		disconnect = vi.fn();
	}

	class MockOscillator extends MockAudioNode {
		type: OscillatorType = 'sine';
		frequency = makeParam(440);
		onended: (() => void) | null = null;
		start = vi.fn();
		stop = vi.fn();
	}

	class MockGain extends MockAudioNode {
		gain = makeParam(1);
	}

	class MockBiquadFilter extends MockAudioNode {
		type: BiquadFilterType = 'lowpass';
		frequency = makeParam(1000);
		Q = makeParam(1);
	}

	class MockBufferSource extends MockAudioNode {
		buffer: unknown = null;
		onended: (() => void) | null = null;
		start = vi.fn();
		stop = vi.fn();
	}

	class MockCompressor extends MockAudioNode {
		threshold = makeParam(-24);
		knee = makeParam(30);
		ratio = makeParam(12);
		attack = makeParam(0.003);
		release = makeParam(0.25);
	}

	class MockConvolver extends MockAudioNode {
		buffer: unknown = null;
	}

	class MockWaveShaper extends MockAudioNode {
		curve: unknown = null;
		oversample: OverSampleType = 'none';
	}

	class MockAudioContextFull {
		static instances: MockAudioContextFull[] = [];
		state: 'running' | 'suspended' = 'running';
		sampleRate = 44100;
		currentTime = 10;
		destination = new MockAudioNode();
		oscillators: MockOscillator[] = [];
		bufferSources: MockBufferSource[] = [];
		filters: MockBiquadFilter[] = [];
		compressors: MockCompressor[] = [];
		convolvers: MockConvolver[] = [];
		shapers: MockWaveShaper[] = [];
		resume = vi.fn(() => {
			this.state = 'running';
			return Promise.resolve();
		});
		createBuffer = vi.fn((channels: number, length: number, sampleRate: number) => {
			const data = Array.from({ length: channels }, () => new Float32Array(length));
			return {
				duration: length / sampleRate,
				length,
				numberOfChannels: channels,
				sampleRate,
				getChannelData: (ch: number) => data[ch]
			};
		});
		createOscillator = vi.fn(() => {
			const osc = new MockOscillator();
			this.oscillators.push(osc);
			return osc;
		});
		createGain = vi.fn(() => new MockGain());
		createBiquadFilter = vi.fn(() => {
			const f = new MockBiquadFilter();
			this.filters.push(f);
			return f;
		});
		createBufferSource = vi.fn(() => {
			const s = new MockBufferSource();
			this.bufferSources.push(s);
			return s;
		});
		createDynamicsCompressor = vi.fn(() => {
			const c = new MockCompressor();
			this.compressors.push(c);
			return c;
		});
		createConvolver = vi.fn(() => {
			const c = new MockConvolver();
			this.convolvers.push(c);
			return c;
		});
		createWaveShaper = vi.fn(() => {
			const s = new MockWaveShaper();
			this.shapers.push(s);
			return s;
		});

		constructor() {
			MockAudioContextFull.instances.push(this);
		}
	}

	const storageMap = new Map<string, string>();
	const mockLocalStorage = {
		getItem: vi.fn((key: string) => storageMap.get(key) ?? null),
		setItem: vi.fn((key: string, value: string) => {
			storageMap.set(key, value);
		}),
		removeItem: vi.fn((key: string) => {
			storageMap.delete(key);
		}),
		clear: vi.fn(() => {
			storageMap.clear();
		})
	};

	const SYNTH_ONLY_SFX = ['correct', 'wrong', 'timerWarn', 'stageClear', 'partyDefeat'] as const;
	const MP3_COMBAT_SFX = [
		'dashWhoosh',
		'leapCharge',
		'swordSlash',
		'critHit',
		'glancingHit',
		'shieldWard',
		'arcaneCast',
		'arcaneHit',
		'wardBlock',
		'bossCharge',
		'bossSlam',
		'bossEnrageSlam',
		'meteorFall',
		'bossBeam',
		'bossHurt',
		'bossEnrage',
		'bossDefeat'
	] as const;

	beforeEach(() => {
		vi.resetModules();
		MockAudio.instances = [];
		MockAudioContextFull.instances = [];
		storageMap.clear();
		vi.clearAllMocks();
		vi.stubGlobal('Audio', MockAudio);
		vi.stubGlobal('AudioContext', MockAudioContextFull);
		vi.stubGlobal('localStorage', mockLocalStorage);
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});

	it('preloads all 24 unique Boss Battle MP3 SFX URLs once without duplicates', async () => {
		vi.stubGlobal('AudioContext', undefined);
		const { listBossBattleSfxPaths } = await import('$lib/games/boss-battle-assets');
		const { preloadBossBattleSfx } = await import('$lib/games/audio');

		const expected = listBossBattleSfxPaths();
		expect(expected).toHaveLength(24);
		preloadBossBattleSfx();
		expect(MockAudio.instances).toHaveLength(24);
		expect(MockAudio.instances.map((a) => a.src)).toEqual(expected);
		expect(
			MockAudio.instances.every((a) => a.preload === 'auto' && a.load.mock.calls.length === 1)
		).toBe(true);

		preloadBossBattleSfx();
		expect(MockAudio.instances).toHaveLength(24);
	});

	it('plays mapped MP3 clips for combat cues, hero/stage variants, and delaySec offsets', async () => {
		vi.stubGlobal('AudioContext', undefined);
		vi.useFakeTimers();
		const { BOSS_BATTLE_SFX_ASSETS } = await import('$lib/games/boss-battle-assets');
		const { playBossBattleSfx, resolveBossBattleSfxUrl, saveAudioSettings } =
			await import('$lib/games/audio');

		saveAudioSettings({ muted: false, volume: 0.75 });

		for (const cue of MP3_COMBAT_SFX) {
			const url = resolveBossBattleSfxUrl(cue);
			expect(url, `Expected MP3 URL for ${cue}`).not.toBeNull();
			playBossBattleSfx(cue);
		}
		expect(MockAudio.instances).toHaveLength(MP3_COMBAT_SFX.length);

		// Hero-specific swordSlash variants
		expect(resolveBossBattleSfxUrl('swordSlash', { heroId: 'aegis' })).toBe(
			BOSS_BATTLE_SFX_ASSETS.swordSlash
		);
		expect(resolveBossBattleSfxUrl('swordSlash', { heroId: 'freya' })).toBe(
			BOSS_BATTLE_SFX_ASSETS.halberdSlash
		);
		expect(resolveBossBattleSfxUrl('swordSlash', { heroId: 'ren' })).toBe(
			BOSS_BATTLE_SFX_ASSETS.shinobiSlash
		);
		expect(resolveBossBattleSfxUrl('swordSlash', { heroId: 'kael' })).toBe(
			BOSS_BATTLE_SFX_ASSETS.bowShot
		);
		expect(resolveBossBattleSfxUrl('swordSlash', { heroId: 'lyra' })).toBe(
			BOSS_BATTLE_SFX_ASSETS.magicMissile
		);
		expect(resolveBossBattleSfxUrl('swordSlash', { heroId: 'sora' })).toBe(
			BOSS_BATTLE_SFX_ASSETS.fireSpell
		);

		// Ren dashWhoosh and Malakor bossHurt variants
		expect(resolveBossBattleSfxUrl('dashWhoosh', { heroId: 'ren' })).toBe(
			BOSS_BATTLE_SFX_ASSETS.dashShinobi
		);
		expect(resolveBossBattleSfxUrl('dashWhoosh', { heroId: 'aegis' })).toBe(
			BOSS_BATTLE_SFX_ASSETS.dashWhoosh
		);
		expect(resolveBossBattleSfxUrl('bossHurt', { stageId: 'malakor' })).toBe(
			BOSS_BATTLE_SFX_ASSETS.bossHurtVoid
		);
		expect(resolveBossBattleSfxUrl('bossHurt', { stageId: 'cinderjaw' })).toBe(
			BOSS_BATTLE_SFX_ASSETS.bossHurt
		);

		// Delayed playback fires only after delaySec and respects mute before firing
		const beforeDelay = MockAudio.instances.length;
		playBossBattleSfx('bossHurt', { stageId: 'glacius', delaySec: 0.06 });
		expect(MockAudio.instances).toHaveLength(beforeDelay);
		vi.advanceTimersByTime(65);
		expect(MockAudio.instances).toHaveLength(beforeDelay + 1);
		expect(MockAudio.instances[beforeDelay].src).toBe(BOSS_BATTLE_SFX_ASSETS.bossHurt);

		playBossBattleSfx('bossHurt', { stageId: 'malakor', delaySec: 0.06 });
		saveAudioSettings({ muted: true, volume: 0.75 });
		vi.advanceTimersByTime(70);
		expect(MockAudio.instances).toHaveLength(beforeDelay + 1);
	});

	it('synthesizes musical UI/fanfare cues through the cached compressor/reverb/shaper bus', async () => {
		const { playBossBattleSfx, resolveBossBattleSfxUrl, saveAudioSettings } =
			await import('$lib/games/audio');
		saveAudioSettings({ muted: false, volume: 0.7 });

		for (const cue of SYNTH_ONLY_SFX) {
			expect(resolveBossBattleSfxUrl(cue)).toBeNull();
			const ctx = MockAudioContextFull.instances[0];
			const beforeOsc = ctx?.oscillators.length ?? 0;
			const beforeBuf = ctx?.bufferSources.length ?? 0;
			playBossBattleSfx(cue);
			const active = MockAudioContextFull.instances[0];
			expect(
				active.oscillators.length + active.bufferSources.length,
				`Expected synth cue ${cue} to schedule at least one node`
			).toBeGreaterThan(beforeOsc + beforeBuf);
		}

		const ctx = MockAudioContextFull.instances[0];
		expect(ctx.compressors).toHaveLength(1);
		expect(ctx.convolvers).toHaveLength(1);
		expect(ctx.shapers).toHaveLength(1);
		expect(ctx.createBuffer).toHaveBeenCalledTimes(3);
	});

	it('suppresses both MP3 and synth playback when muted or volume is zero', async () => {
		const { playBossBattleSfx, saveAudioSettings } = await import('$lib/games/audio');

		saveAudioSettings({ muted: true, volume: 0.8 });
		playBossBattleSfx('critHit', { heroId: 'aegis' });
		playBossBattleSfx('correct');
		expect(MockAudio.instances).toHaveLength(0);
		expect(MockAudioContextFull.instances).toHaveLength(0);

		saveAudioSettings({ muted: false, volume: 0 });
		playBossBattleSfx('swordSlash', { heroId: 'ren' });
		playBossBattleSfx('stageClear');
		expect(MockAudio.instances).toHaveLength(0);
		expect(MockAudioContextFull.instances).toHaveLength(0);
	});

	it('falls back cleanly when optional compressor, convolver, and waveshaper nodes are absent', async () => {
		class MinimalAudioContext {
			state: 'running' | 'suspended' = 'running';
			sampleRate = 44100;
			currentTime = 0;
			destination = new MockAudioNode();
			oscillators: MockOscillator[] = [];
			createOscillator = vi.fn(() => {
				const osc = new MockOscillator();
				this.oscillators.push(osc);
				return osc;
			});
			createGain = vi.fn(() => new MockGain());
			resume = vi.fn(() => Promise.resolve());
		}

		const created: MinimalAudioContext[] = [];
		vi.stubGlobal(
			'AudioContext',
			class extends MinimalAudioContext {
				constructor() {
					super();
					created.push(this);
				}
			}
		);

		const { playBossBattleSfx, saveAudioSettings } = await import('$lib/games/audio');
		saveAudioSettings({ muted: false, volume: 0.65 });
		playBossBattleSfx('correct');
		playBossBattleSfx('stageClear');

		expect(created).toHaveLength(1);
		expect(created[0].oscillators.length).toBeGreaterThan(0);
	});
});
