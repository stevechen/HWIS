import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';

vi.mock('$app/environment', () => ({ browser: true }));

type Listener = () => void;

class MockAudio {
	static instances: MockAudio[] = [];

	src: string;
	preload = '';
	volume = 1;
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
});
