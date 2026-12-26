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
		expect(MockAudio.instances.length - before).toBe(uniqueCount);
		preloadRoadRunnerSfx();
		expect(MockAudio.instances.length - before).toBe(uniqueCount);
	});
});
