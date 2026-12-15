import { page } from 'vite-plus/test/browser';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vite-plus/test';
import { render } from 'vitest-browser-svelte';
import { getFunctionName, type FunctionReference } from 'convex/server';
import { parseTaipeiDateTimeLocal } from '$convex/shared/slideshow';

const mockUseQuery = vi.fn();

vi.mock('convex-svelte', () => ({
	useQuery: (...args: unknown[]) => mockUseQuery(...args),
	useConvexClient: vi.fn(() => ({ mutation: vi.fn(), query: vi.fn() }))
}));

vi.mock('$lib/viewer.svelte', async () => {
	const actual = await vi.importActual('$lib/viewer.svelte');
	return {
		...actual,
		useViewer: vi.fn(() => ({
			status: 'signedOut',
			isApproved: false,
			isAdmin: false,
			viewer: null
		}))
	};
});

vi.mock('$lib/components/RadarChart.svelte', async () => {
	const Mock = await import('../../mocks/MockRadarChart.svelte');
	return { default: Mock.default };
});
vi.mock('$lib/components/LogoHeracles.svelte', async () => {
	const Mock = await import('../../mocks/MockLogoHeracles.svelte');
	return { default: Mock.default };
});
vi.mock('$lib/components/LogoWukong.svelte', async () => {
	const Mock = await import('../../mocks/MockLogoWukong.svelte');
	return { default: Mock.default };
});
vi.mock('$lib/components/LogoIxbalam.svelte', async () => {
	const Mock = await import('../../mocks/MockLogoIxbalam.svelte');
	return { default: Mock.default };
});
vi.mock('$lib/components/LogoSetna.svelte', async () => {
	const Mock = await import('../../mocks/MockLogoSetna.svelte');
	return { default: Mock.default };
});

import SlideshowPlayer from '$lib/components/SlideshowPlayer.svelte';

function fnName(fn: unknown): string {
	return getFunctionName(fn as FunctionReference<'query'>);
}

describe('SlideshowPlayer leaderboard rotation (#304)', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockUseQuery.mockImplementation((fn: unknown, argsFn: () => unknown) => ({
			get data() {
				const args = argsFn();
				if (args === 'skip') return undefined;
				const name = fnName(fn);
				if (name === 'leaderboards:getPublicConfig') {
					const board = (args as { board: string }).board;
					return { board, enabled: true, theme: 'default', updatedAt: 1 };
				}
				if (name === 'board_snapshots:getHouseStats') {
					return {
						houses: [
							{
								house: 'Heracles',
								totalPoints: 50,
								rank: 1,
								pointsByCategory: { Creativity: 50 },
								topContributors: [{ studentId: 'S1', englishName: 'Alice', totalPoints: 50 }],
								growthOpportunities: []
							}
						],
						categories: ['Creativity']
					};
				}
				if (name === 'board_snapshots:getClassStats') {
					return {
						classes: [
							{
								classId: 'c1',
								displayName: '10-1',
								grade: 10,
								class: '1',
								studentCount: 20,
								totalPoints: 30,
								rank: 1,
								pointsByCategory: { Creativity: 30 }
							}
						],
						categories: ['Creativity']
					};
				}
				return [];
			},
			isLoading: false,
			error: undefined
		}));
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it('rotates between active leaderboard slides on their configured durations', async () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-12-02T12:00:00Z'));

		render(SlideshowPlayer, {
			displayToken: 'tv-token-1',
			displayName: 'Main Lobby TV',
			boards: { housesEnabled: true, classesEnabled: true },
			slides: [
				{
					id: 'slide-houses',
					kind: 'leaderboard_houses',
					title: 'House Points',
					durationSec: 5,
					enabled: true
				},
				{
					id: 'slide-classes',
					kind: 'leaderboard_classes',
					title: 'Class Leaderboard',
					durationSec: 5,
					enabled: true
				}
			]
		});

		await expect
			.element(page.getByTestId('slideshow.active-slide'))
			.toHaveAttribute('data-slide-id', 'slide-houses');

		vi.advanceTimersByTime(5000);

		await expect
			.element(page.getByTestId('slideshow.active-slide').last())
			.toHaveAttribute('data-slide-id', 'slide-classes');
	});

	it('automatically skips disabled boards instead of showing the disabled notice', async () => {
		render(SlideshowPlayer, {
			displayToken: 'tv-token-1',
			displayName: 'Main Lobby TV',
			boards: { housesEnabled: false, classesEnabled: true },
			slides: [
				{
					id: 'slide-houses',
					kind: 'leaderboard_houses',
					title: 'House Points',
					durationSec: 10,
					enabled: true
				},
				{
					id: 'slide-classes',
					kind: 'leaderboard_classes',
					title: 'Class Leaderboard',
					durationSec: 10,
					enabled: true
				}
			]
		});

		await expect
			.element(page.getByTestId('slideshow.active-slide'))
			.toHaveAttribute('data-slide-id', 'slide-classes');
	});

	it('renders the HWIS standby screen when all slides are paused or disabled', async () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-12-02T12:00:00Z'));

		render(SlideshowPlayer, {
			displayToken: 'tv-token-1',
			displayName: 'Main Lobby TV',
			boards: { housesEnabled: true, classesEnabled: false },
			slides: [
				{
					id: 'paused',
					kind: 'leaderboard_houses',
					title: 'Paused Houses',
					durationSec: 10,
					enabled: false
				},
				{
					id: 'disabled-board',
					kind: 'leaderboard_classes',
					title: 'Disabled Classes',
					durationSec: 10,
					enabled: true
				}
			]
		});

		await expect.element(page.getByTestId('slideshow.standby')).toBeVisible();
		await expect.element(page.getByText('Connected as Main Lobby TV')).toBeVisible();
	});

	it('renders image slides with blurred backdrop and object-contain, advancing after configured seconds (#306)', async () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-12-02T12:00:00Z'));

		const tinyPng =
			'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

		render(SlideshowPlayer, {
			displayToken: 'tv-token-1',
			displayName: 'Main Lobby TV',
			localMediaBaseUrl: 'http://127.0.0.1:8787',
			resolveMediaUrl: () => tinyPng,
			boards: { housesEnabled: true, classesEnabled: true },
			slides: [
				{
					id: 'slide-img-1',
					kind: 'image',
					title: 'Sports Day Poster',
					driveFileId: 'drive-img-1',
					mimeType: 'image/png',
					durationSec: 6,
					enabled: true
				},
				{
					id: 'slide-houses',
					kind: 'leaderboard_houses',
					title: 'House Points',
					durationSec: 10,
					enabled: true
				}
			]
		});

		const img = page.getByTestId('slideshow.image-slide');
		await expect.element(img).toBeVisible();
		await expect.element(img).toHaveClass(/object-contain/);
		await expect.element(page.getByTestId('slideshow.backdrop')).toBeInTheDocument();

		vi.advanceTimersByTime(6000);

		await expect
			.element(page.getByTestId('slideshow.active-slide').last())
			.toHaveAttribute('data-slide-id', 'slide-houses');
	});

	it('plays video slides unmuted and advances on the ended event (#306)', async () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-12-02T12:00:00Z'));

		render(SlideshowPlayer, {
			displayToken: 'tv-token-1',
			displayName: 'Main Lobby TV',
			localMediaBaseUrl: 'http://127.0.0.1:8787',
			boards: { housesEnabled: true, classesEnabled: true },
			slides: [
				{
					id: 'slide-vid-1',
					kind: 'video',
					title: 'Assembly Highlight',
					driveFileId: 'drive-vid-1',
					mimeType: 'video/mp4',
					durationSec: 0,
					enabled: true
				},
				{
					id: 'slide-houses',
					kind: 'leaderboard_houses',
					title: 'House Points',
					durationSec: 10,
					enabled: true
				}
			]
		});

		const videoLocator = page.getByTestId('slideshow.video-slide');
		await expect.element(videoLocator).toBeInTheDocument();
		await expect.element(videoLocator).toHaveClass(/object-contain/);
		const videoEl = document.querySelector(
			'[data-testid="slideshow.video-slide"]'
		) as HTMLVideoElement;
		expect(videoEl).not.toBeNull();
		expect(videoEl.muted).toBe(false);
		expect(videoEl.getAttribute('src')).toBe('http://127.0.0.1:8787/media/drive-vid-1');

		// Video does NOT cut off on a short timer before ended fires
		vi.advanceTimersByTime(30_000);
		await expect
			.element(page.getByTestId('slideshow.active-slide').last())
			.toHaveAttribute('data-slide-id', 'slide-vid-1');

		// Advancing happens when video finishes playing
		videoEl.dispatchEvent(new Event('ended'));

		await expect
			.element(page.getByTestId('slideshow.active-slide').last())
			.toHaveAttribute('data-slide-id', 'slide-houses');
	});

	it('auto-skips media slides that fail to load (e.g. 404/503 downloading) and falls back to standby if all fail (#306)', async () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-12-02T12:00:00Z'));

		render(SlideshowPlayer, {
			displayToken: 'tv-token-1',
			displayName: 'Main Lobby TV',
			localMediaBaseUrl: 'http://127.0.0.1:8787',
			boards: { housesEnabled: true, classesEnabled: true },
			slides: [
				{
					id: 'slide-broken',
					kind: 'image',
					title: 'Downloading Poster',
					driveFileId: 'still-downloading',
					mimeType: 'image/png',
					durationSec: 10,
					enabled: true
				},
				{
					id: 'slide-classes',
					kind: 'leaderboard_classes',
					title: 'Class Leaderboard',
					durationSec: 10,
					enabled: true
				}
			]
		});

		// Simulate HTTP 404/503 image error
		const imgEl = document.querySelector('[data-testid="slideshow.image-slide"]');
		expect(imgEl).not.toBeNull();
		imgEl?.dispatchEvent(new Event('error'));

		// Player immediately skips to the next healthy slide
		await expect
			.element(page.getByTestId('slideshow.active-slide').last())
			.toHaveAttribute('data-slide-id', 'slide-classes');
	});

	it('shows standby and retries periodically when every slide fails to load (#306)', async () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-12-02T12:00:00Z'));

		render(SlideshowPlayer, {
			displayToken: 'tv-token-1',
			displayName: 'Main Lobby TV',
			localMediaBaseUrl: 'http://127.0.0.1:8787',
			boards: { housesEnabled: true, classesEnabled: true },
			slides: [
				{
					id: 'only-broken',
					kind: 'image',
					title: 'Only Broken Poster',
					driveFileId: 'broken-1',
					mimeType: 'image/png',
					durationSec: 10,
					enabled: true
				}
			]
		});

		const imgEl = document.querySelector('[data-testid="slideshow.image-slide"]');
		imgEl?.dispatchEvent(new Event('error'));

		await expect.element(page.getByTestId('slideshow.standby')).toBeVisible();

		// Periodic recovery retries failed slides after 10 seconds
		vi.advanceTimersByTime(10_000);
		await expect
			.element(page.getByTestId('slideshow.active-slide').last())
			.toHaveAttribute('data-slide-id', 'only-broken');
	});

	it('switches immediately from Default Active into a scheduled playlist at startAt, honors display-specific override, and falls back at endAt (#314)', async () => {
		vi.useFakeTimers();
		const scheduleStart = parseTaipeiDateTimeLocal('2026-12-18T08:00');
		const overrideStart = parseTaipeiDateTimeLocal('2026-12-18T08:01');
		const overrideEnd = parseTaipeiDateTimeLocal('2026-12-18T08:02');
		const scheduleEnd = parseTaipeiDateTimeLocal('2026-12-18T08:03');

		// 30 seconds before schedule starts
		vi.setSystemTime(new Date(scheduleStart - 30_000));

		render(SlideshowPlayer, {
			displayToken: 'tv-token-1',
			displayId: 'disp-gym',
			displayName: 'Gym TV',
			playlistId: 'pl-default',
			playlistName: 'Default Gym',
			boards: { housesEnabled: true, classesEnabled: true },
			slides: [
				{
					id: 'slide-default-vid',
					kind: 'video',
					title: 'Long Video',
					driveFileId: 'drv-long-vid',
					mimeType: 'video/mp4',
					durationSec: 0,
					enabled: true
				}
			],
			schedules: [
				{
					id: 'sch-all',
					playlistId: 'pl-all',
					playlistName: 'School Week',
					targetScope: 'all',
					displayIds: [],
					startAt: scheduleStart,
					endAt: scheduleEnd,
					slides: [
						{
							id: 'slide-all-houses',
							kind: 'leaderboard_houses',
							title: 'House Points',
							durationSec: 10,
							enabled: true
						}
					]
				},
				{
					id: 'sch-gym',
					playlistId: 'pl-gym-special',
					playlistName: 'Gym Special',
					targetScope: 'displays',
					displayIds: ['disp-gym'],
					startAt: overrideStart,
					endAt: overrideEnd,
					slides: [
						{
							id: 'slide-gym-classes',
							kind: 'leaderboard_classes',
							title: 'Class Leaderboard',
							durationSec: 10,
							enabled: true
						}
					]
				}
			]
		});

		// Starts on Default Active video
		await expect
			.element(page.getByTestId('slideshow.active-slide').last())
			.toHaveAttribute('data-slide-id', 'slide-default-vid');

		// At 08:00 -> immediately interrupts video and switches to All Displays schedule
		vi.advanceTimersByTime(30_000);
		await expect
			.element(page.getByTestId('slideshow.active-slide').last())
			.toHaveAttribute('data-slide-id', 'slide-all-houses');

		// At 08:01 -> display-specific schedule overrides All Displays on Gym TV
		vi.advanceTimersByTime(60_000);
		await expect
			.element(page.getByTestId('slideshow.active-slide').last())
			.toHaveAttribute('data-slide-id', 'slide-gym-classes');

		// At 08:02 -> display-specific ends, returns to All Displays schedule
		vi.advanceTimersByTime(60_000);
		await expect
			.element(page.getByTestId('slideshow.active-slide').last())
			.toHaveAttribute('data-slide-id', 'slide-all-houses');

		// At 08:03 -> All Displays ends, falls back to Default Active playlist
		vi.advanceTimersByTime(60_000);
		await expect
			.element(page.getByTestId('slideshow.active-slide').last())
			.toHaveAttribute('data-slide-id', 'slide-default-vid');
	});
});

describe('SlideshowPlayer schedule clock reactivity', () => {
	const tinyPng =
		'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
	const secondPng =
		'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAQAAABKvcsnAAAAEklEQVR42mNk+M/wn4EIwDiqEAAA6BcH+2nCQ3sAAAAASUVORK5CYII=';

	beforeEach(() => {
		vi.clearAllMocks();
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it('advances from slide 1 to slide 2 when the 1-second schedule clock ticks', async () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-12-02T12:00:00Z'));

		const urls: Record<string, string> = {
			'drive-img-1': tinyPng,
			'drive-img-2': secondPng
		};

		render(SlideshowPlayer, {
			displayToken: 'tv-token-1',
			displayName: 'Main Lobby TV',
			localMediaBaseUrl: 'http://127.0.0.1:8787',
			resolveMediaUrl: (driveFileId: string) => urls[driveFileId] ?? tinyPng,
			boards: { housesEnabled: true, classesEnabled: true },
			slides: [
				{
					id: 'slide-img-1',
					kind: 'image',
					title: 'Sports Day Poster',
					driveFileId: 'drive-img-1',
					mimeType: 'image/png',
					durationSec: 6,
					enabled: true
				},
				{
					id: 'slide-img-2',
					kind: 'image',
					title: 'Science Fair Poster',
					driveFileId: 'drive-img-2',
					mimeType: 'image/png',
					durationSec: 6,
					enabled: true
				}
			]
		});

		await expect
			.element(page.getByTestId('slideshow.active-slide').last())
			.toHaveAttribute('data-slide-id', 'slide-img-1');

		// Flush the reactive effects between every schedule tick, like a real browser does.
		for (let tick = 0; tick < 6; tick++) {
			await vi.advanceTimersByTimeAsync(1000);
		}

		await expect
			.element(page.getByTestId('slideshow.active-slide').last())
			.toHaveAttribute('data-slide-id', 'slide-img-2');
	});

	it('fires the 10-second all-failed retry when the 1-second schedule clock ticks', async () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-12-02T12:00:00Z'));

		render(SlideshowPlayer, {
			displayToken: 'tv-token-1',
			displayName: 'Main Lobby TV',
			localMediaBaseUrl: 'http://127.0.0.1:8787',
			resolveMediaUrl: () => tinyPng,
			boards: { housesEnabled: true, classesEnabled: true },
			slides: [
				{
					id: 'only-broken',
					kind: 'image',
					title: 'Only Broken Poster',
					driveFileId: 'broken-1',
					mimeType: 'image/png',
					durationSec: 10,
					enabled: true
				}
			]
		});

		const imgEl = document.querySelector('[data-testid="slideshow.image-slide"]');
		expect(imgEl).not.toBeNull();
		imgEl?.dispatchEvent(new Event('error'));

		await expect.element(page.getByTestId('slideshow.standby')).toBeVisible();

		// Flush the reactive effects between every schedule tick, like a real browser does.
		for (let tick = 0; tick < 10; tick++) {
			await vi.advanceTimersByTimeAsync(1000);
		}

		await expect.element(page.getByTestId('slideshow.standby')).not.toBeInTheDocument();
		await expect
			.element(page.getByTestId('slideshow.active-slide').last())
			.toHaveAttribute('data-slide-id', 'only-broken');
	});
});

describe('SlideshowPlayer unmuted autoplay rejection fallback', () => {
	let swallowMediaErrors: ((event: Event) => void) | undefined;

	beforeEach(() => {
		vi.clearAllMocks();
		// The local Pi media server is not running in component tests, so the media
		// elements would fire `error` and drop the slide before we can interact with it.
		swallowMediaErrors = (event: Event) => {
			if (event.target instanceof HTMLMediaElement) event.stopPropagation();
		};
		document.addEventListener('error', swallowMediaErrors, true);
	});

	afterEach(() => {
		if (swallowMediaErrors) {
			document.removeEventListener('error', swallowMediaErrors, true);
			swallowMediaErrors = undefined;
		}
		vi.restoreAllMocks();
		vi.useRealTimers();
	});

	it('keeps the video slide active, mutes it, and offers an unmute prompt when autoplay is blocked', async () => {
		let rejectedUnmutedPlay = false;
		vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (
			this: HTMLMediaElement
		) {
			if (!this.muted && !rejectedUnmutedPlay) {
				rejectedUnmutedPlay = true;
				return Promise.reject(
					new DOMException(
						'play() failed because the user did not interact with the document first.',
						'NotAllowedError'
					)
				);
			}
			return Promise.resolve();
		});

		render(SlideshowPlayer, {
			displayToken: 'tv-token-1',
			displayName: 'Main Lobby TV',
			localMediaBaseUrl: 'http://127.0.0.1:8787',
			boards: { housesEnabled: true, classesEnabled: true },
			slides: [
				{
					id: 'slide-vid-1',
					kind: 'video',
					title: 'Assembly Highlight',
					driveFileId: 'drive-vid-1',
					mimeType: 'video/mp4',
					durationSec: 0,
					enabled: true
				}
			]
		});

		const videoEl = document.querySelector(
			'[data-testid="slideshow.video-slide"]'
		) as HTMLVideoElement;
		expect(videoEl).not.toBeNull();

		// The blocked unmuted play must not unmount the video or fall back to standby.
		await expect.element(page.getByTestId('slideshow.unmute-prompt')).toBeVisible();
		await expect
			.element(page.getByTestId('slideshow.active-slide').last())
			.toHaveAttribute('data-slide-id', 'slide-vid-1');
		await expect.element(page.getByTestId('slideshow.standby')).not.toBeInTheDocument();
		await expect.element(page.getByTestId('slideshow.video-slide')).toBeVisible();
		expect(videoEl.muted).toBe(true);
		expect(rejectedUnmutedPlay).toBe(true);

		// Clicking the prompt is a user gesture: unmute and hide the prompt.
		await page.getByTestId('slideshow.unmute-prompt').click();
		await expect.element(page.getByTestId('slideshow.unmute-prompt')).not.toBeInTheDocument();
		await vi.waitFor(() => expect(videoEl.muted).toBe(false));
		await expect
			.element(page.getByTestId('slideshow.active-slide').last())
			.toHaveAttribute('data-slide-id', 'slide-vid-1');
	});
});

describe('SlideshowPlayer live media sync cache busting', () => {
	// Valid 1x1 PNG. Assigning it aborts any real request to the (absent) local daemon so an
	// outgoing slide cannot fire a late `error` after it leaves the document, which would
	// re-fail the same slide id while the replacement element is mounting.
	const tinyPng =
		'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

	let swallowMediaErrors: ((event: Event) => void) | undefined;

	function lastImageElement(): Element | null {
		const images = document.querySelectorAll('[data-testid="slideshow.image-slide"]');
		return images[images.length - 1] ?? null;
	}

	function imageSrcs(): (string | null)[] {
		return [...document.querySelectorAll('[data-testid="slideshow.image-slide"]')].map((image) =>
			image.getAttribute('src')
		);
	}

	function lastImageSrc(): string | null {
		return lastImageElement()?.getAttribute('src') ?? null;
	}

	function failSlideElement(element: Element | null) {
		if (!(element instanceof HTMLImageElement)) {
			throw new Error('missing media element to fail');
		}
		const event = new Event('error');
		(event as Event & { manualSlideError?: boolean }).manualSlideError = true;
		element.dispatchEvent(event);
		element.src = tinyPng;
	}

	beforeEach(() => {
		vi.clearAllMocks();
		mockUseQuery.mockImplementation(() => ({
			data: undefined,
			isLoading: false,
			error: undefined
		}));
		// The local Pi media server is not running in component tests, so natural media
		// load errors would fail slides before the assertions run. Only manually
		// dispatched errors (flagged above) reach the player's onerror handlers.
		swallowMediaErrors = (event: Event) => {
			if ((event as Event & { manualSlideError?: boolean }).manualSlideError) return;
			const target = event.target;
			if (target instanceof HTMLImageElement || target instanceof HTMLMediaElement) {
				event.stopPropagation();
			}
		};
		document.addEventListener('error', swallowMediaErrors, true);
	});

	afterEach(() => {
		if (swallowMediaErrors) {
			document.removeEventListener('error', swallowMediaErrors, true);
			swallowMediaErrors = undefined;
		}
		vi.useRealTimers();
	});

	it('exits standby immediately and loads the freshly downloaded media when mediaSyncNonce bumps', async () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-12-02T12:00:00Z'));

		const screen = await render(SlideshowPlayer, {
			displayToken: 'tv-token-1',
			displayName: 'Main Lobby TV',
			localMediaBaseUrl: 'http://127.0.0.1:8787',
			mediaSyncNonce: 0,
			boards: { housesEnabled: true, classesEnabled: true },
			slides: [
				{
					id: 'only-broken',
					kind: 'image',
					title: 'Downloading Poster',
					driveFileId: 'still-downloading',
					mimeType: 'image/png',
					durationSec: 10,
					enabled: true
				}
			]
		});

		failSlideElement(document.querySelector('[data-testid="slideshow.image-slide"]'));
		await expect.element(page.getByTestId('slideshow.standby')).toBeVisible();

		// The Pi daemon reports new downloads: no 10-second retry wait, mount immediately.
		await screen.rerender({ mediaSyncNonce: 1 });
		// Let the 500ms fade-in finish so the mounted slide is visibly rendered.
		await vi.advanceTimersByTimeAsync(600);

		await expect.element(page.getByTestId('slideshow.standby')).not.toBeInTheDocument();
		await expect.element(page.getByTestId('slideshow.image-slide')).toBeVisible();
		expect(lastImageSrc()).toBe('http://127.0.0.1:8787/media/still-downloading?v=1');
	});

	it('keeps the active slide playing and rotates cleanly after mediaSyncNonce clears failed slides', async () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-12-02T12:00:00Z'));

		const screen = await render(SlideshowPlayer, {
			displayToken: 'tv-token-1',
			displayName: 'Main Lobby TV',
			localMediaBaseUrl: 'http://127.0.0.1:8787',
			mediaSyncNonce: 0,
			boards: { housesEnabled: true, classesEnabled: true },
			slides: [
				{
					id: 'slide-img-1',
					kind: 'image',
					title: 'Sports Day Poster',
					driveFileId: 'drive-img-1',
					mimeType: 'image/png',
					durationSec: 5,
					enabled: true
				},
				{
					id: 'slide-img-2',
					kind: 'image',
					title: 'Science Fair Poster',
					driveFileId: 'drive-img-2',
					mimeType: 'image/png',
					durationSec: 5,
					enabled: true
				}
			]
		});

		await expect
			.element(page.getByTestId('slideshow.active-slide').last())
			.toHaveAttribute('data-slide-id', 'slide-img-1');

		// Slide #1 404s while its file is still downloading; Slide #2 takes over.
		failSlideElement(document.querySelector('[data-testid="slideshow.image-slide"]'));
		await expect
			.element(page.getByTestId('slideshow.active-slide').last())
			.toHaveAttribute('data-slide-id', 'slide-img-2');
		await vi.advanceTimersByTimeAsync(600);
		expect(lastImageSrc()).toBe('http://127.0.0.1:8787/media/drive-img-2');

		// Pin the exact DOM node playing Slide #2 so we can prove it is never remounted.
		const slideTwoImage = lastImageElement();
		expect(slideTwoImage).toBeInstanceOf(HTMLImageElement);

		// The download finished: clearing failures must not snap the active slide back to #1,
		// nor remount/reload Slide #2 (which would restart its countdown).
		await screen.rerender({ mediaSyncNonce: 1 });
		await vi.advanceTimersByTimeAsync(600);

		await expect
			.element(page.getByTestId('slideshow.active-slide').last())
			.toHaveAttribute('data-slide-id', 'slide-img-2');
		expect(lastImageElement()).toBe(slideTwoImage);
		expect(lastImageSrc()).toBe('http://127.0.0.1:8787/media/drive-img-2');

		// Slide #2 keeps its original 5s timer: at ~4.2s it is still the very same element
		// and Slide #1 has not rotated back in yet.
		await vi.advanceTimersByTimeAsync(3_000);
		expect(lastImageElement()).toBe(slideTwoImage);
		expect(lastImageSrc()).toBe('http://127.0.0.1:8787/media/drive-img-2');
		expect(imageSrcs()).not.toContain('http://127.0.0.1:8787/media/drive-img-1?v=1');

		// At ~5.2s — Slide #2's *original* 5s mark, well before a restarted countdown could
		// elapse — Slide #1 rotates back in with the cache-busting version. These assertions
		// are synchronous on purpose: a retrying assertion would also pass if the countdown
		// had been restarted by the `mediaSyncNonce` bump.
		await vi.advanceTimersByTimeAsync(1_000);
		expect(imageSrcs()).toContain('http://127.0.0.1:8787/media/drive-img-1?v=1');
	});
});

describe('SlideshowPlayer healthy+broken slide rotation and late error guards', () => {
	const tinyPng =
		'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

	let swallowMediaErrors: ((event: Event) => void) | undefined;

	function lastImageElement(): Element | null {
		const images = document.querySelectorAll('[data-testid="slideshow.image-slide"]');
		return images[images.length - 1] ?? null;
	}

	function lastImageSrc(): string | null {
		return lastImageElement()?.getAttribute('src') ?? null;
	}

	function failSlideElement(element: Element | null) {
		if (!(element instanceof HTMLImageElement)) {
			throw new Error('missing media element to fail');
		}
		const event = new Event('error');
		(event as Event & { manualSlideError?: boolean }).manualSlideError = true;
		element.dispatchEvent(event);
		element.src = tinyPng;
	}

	beforeEach(() => {
		vi.clearAllMocks();
		mockUseQuery.mockImplementation(() => ({
			data: undefined,
			isLoading: false,
			error: undefined
		}));
		swallowMediaErrors = (event: Event) => {
			if ((event as Event & { manualSlideError?: boolean }).manualSlideError) return;
			const target = event.target;
			if (target instanceof HTMLImageElement || target instanceof HTMLMediaElement) {
				event.stopPropagation();
			}
		};
		document.addEventListener('error', swallowMediaErrors, true);
	});

	afterEach(() => {
		if (swallowMediaErrors) {
			document.removeEventListener('error', swallowMediaErrors, true);
			swallowMediaErrors = undefined;
		}
		vi.useRealTimers();
	});

	it('[Healthy Slide A (5s), Broken Slide B] retries broken slide after healthy slide finishes, not frozen on healthy slide', async () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-12-02T12:00:00Z'));

		render(SlideshowPlayer, {
			displayToken: 'tv-token-1',
			displayName: 'Main Lobby TV',
			localMediaBaseUrl: 'http://127.0.0.1:8787',
			resolveMediaUrl: () => tinyPng,
			boards: { housesEnabled: true, classesEnabled: true },
			slides: [
				{
					id: 'slide-a',
					kind: 'image',
					title: 'Healthy Poster',
					driveFileId: 'drive-img-a',
					mimeType: 'image/png',
					durationSec: 5,
					enabled: true
				},
				{
					id: 'slide-b',
					kind: 'image',
					title: 'Broken Poster',
					driveFileId: 'drive-img-b',
					mimeType: 'image/png',
					durationSec: 5,
					enabled: true
				}
			]
		});

		// Starts on healthy Slide A
		await expect
			.element(page.getByTestId('slideshow.active-slide').last())
			.toHaveAttribute('data-slide-id', 'slide-a');

		// Advance to Slide B (which fails)
		vi.advanceTimersByTime(5000);
		await expect
			.element(page.getByTestId('slideshow.active-slide').last())
			.toHaveAttribute('data-slide-id', 'slide-b');

		// Slide B fails to load
		failSlideElement(document.querySelector('[data-testid="slideshow.image-slide"]'));

		// Player immediately retries Slide A (healthy) — not frozen on Slide B
		await expect
			.element(page.getByTestId('slideshow.active-slide').last())
			.toHaveAttribute('data-slide-id', 'slide-a');

		// Slide A plays its full 5s duration
		vi.advanceTimersByTime(5000);

		// After Slide A finishes, it advances to retry Slide B (not stuck on Slide A)
		await expect
			.element(page.getByTestId('slideshow.active-slide').last())
			.toHaveAttribute('data-slide-id', 'slide-b');

		// Slide B fails again — should not freeze, should cycle back to Slide A
		failSlideElement(document.querySelector('[data-testid="slideshow.image-slide"]'));
		await expect
			.element(page.getByTestId('slideshow.active-slide').last())
			.toHaveAttribute('data-slide-id', 'slide-a');

		// Continue cycling cleanly
		vi.advanceTimersByTime(5000);
		await expect
			.element(page.getByTestId('slideshow.active-slide').last())
			.toHaveAttribute('data-slide-id', 'slide-b');
	});

	it('single-image playlist in-place overwrite: keeps original src during duration, then transitions to ?v=1, then stops auto-advancing', async () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-12-02T12:00:00Z'));

		const screen = await render(SlideshowPlayer, {
			displayToken: 'tv-token-1',
			displayName: 'Main Lobby TV',
			localMediaBaseUrl: 'http://127.0.0.1:8787',
			mediaSyncNonce: 0,
			boards: { housesEnabled: true, classesEnabled: true },
			slides: [
				{
					id: 'single-image',
					kind: 'image',
					title: 'Single Poster',
					driveFileId: 'drive-img-1',
					mimeType: 'image/png',
					durationSec: 5,
					enabled: true
				}
			]
		});

		await expect
			.element(page.getByTestId('slideshow.active-slide').last())
			.toHaveAttribute('data-slide-id', 'single-image');
		expect(lastImageSrc()).toBe('http://127.0.0.1:8787/media/drive-img-1');

		const imageEl = lastImageElement();
		expect(imageEl).toBeInstanceOf(HTMLImageElement);

		// Sit idle past the initial 5s duration — single-image loop stays static with no refresh needed
		await vi.advanceTimersByTimeAsync(6_000);
		expect(lastImageElement()).toBe(imageEl);
		expect(lastImageSrc()).toBe('http://127.0.0.1:8787/media/drive-img-1');

		// Bump mediaSyncNonce to 1 (simulating Pi daemon downloaded an updated file)
		await screen.rerender({ mediaSyncNonce: 1 });
		await vi.advanceTimersByTimeAsync(4_000);

		// During the active 5s window, the visible DOM element and src stay unchanged
		expect(lastImageElement()).toBe(imageEl);
		expect(lastImageSrc()).toBe('http://127.0.0.1:8787/media/drive-img-1');

		// Once the 5s window finishes (+fade), it reloads with ?v=1 and stops auto-advancing
		await vi.advanceTimersByTimeAsync(1_600);
		expect(lastImageSrc()).toBe('http://127.0.0.1:8787/media/drive-img-1?v=1');

		const refreshedEl = lastImageElement();
		await vi.advanceTimersByTimeAsync(10_000);
		expect(lastImageElement()).toBe(refreshedEl);
		expect(lastImageSrc()).toBe('http://127.0.0.1:8787/media/drive-img-1?v=1');
	});

	it('late error event on outgoing/fading-out slide does NOT fail the newly active slide', async () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-12-02T12:00:00Z'));

		render(SlideshowPlayer, {
			displayToken: 'tv-token-1',
			displayName: 'Main Lobby TV',
			localMediaBaseUrl: 'http://127.0.0.1:8787',
			resolveMediaUrl: () => tinyPng,
			boards: { housesEnabled: true, classesEnabled: true },
			slides: [
				{
					id: 'slide-outgoing',
					kind: 'image',
					title: 'Outgoing Poster',
					driveFileId: 'drive-img-out',
					mimeType: 'image/png',
					durationSec: 5,
					enabled: true
				},
				{
					id: 'slide-incoming',
					kind: 'image',
					title: 'Incoming Poster',
					driveFileId: 'drive-img-in',
					mimeType: 'image/png',
					durationSec: 5,
					enabled: true
				}
			]
		});

		await expect
			.element(page.getByTestId('slideshow.active-slide').last())
			.toHaveAttribute('data-slide-id', 'slide-outgoing');

		const outgoingImg = lastImageElement();
		expect(outgoingImg).toBeInstanceOf(HTMLImageElement);

		// Advance to slide-incoming (outgoing starts its 500ms out:fade transition)
		await vi.advanceTimersByTimeAsync(5_000);
		await expect
			.element(page.getByTestId('slideshow.active-slide').last())
			.toHaveAttribute('data-slide-id', 'slide-incoming');

		// Dispatch a late error directly on the outgoing element DURING its 500ms fade-out window
		expect(outgoingImg?.isConnected).toBe(true);
		const lateError = new Event('error');
		(lateError as Event & { manualSlideError?: boolean }).manualSlideError = true;
		outgoingImg!.dispatchEvent(lateError);

		// Even after timers advance, slide-incoming must still be active and not standby
		await vi.advanceTimersByTimeAsync(600);
		await expect
			.element(page.getByTestId('slideshow.active-slide').last())
			.toHaveAttribute('data-slide-id', 'slide-incoming');
		await expect.element(page.getByTestId('slideshow.standby')).not.toBeInTheDocument();

		// Advance through the rest of slide-incoming's 5s duration -> rotates cleanly to slide-outgoing
		await vi.advanceTimersByTimeAsync(4_500);
		await expect
			.element(page.getByTestId('slideshow.active-slide').last())
			.toHaveAttribute('data-slide-id', 'slide-outgoing');
	});
});

describe('SlideshowPlayer Web URL slides', () => {
	let swallowMediaErrors: ((event: Event) => void) | undefined;

	beforeEach(() => {
		vi.clearAllMocks();
		mockUseQuery.mockImplementation(() => ({
			data: undefined,
			isLoading: false,
			error: undefined
		}));
		swallowMediaErrors = (event: Event) => {
			const target = event.target;
			if (target instanceof HTMLImageElement) {
				event.stopPropagation();
			}
		};
		document.addEventListener('error', swallowMediaErrors, true);
	});

	afterEach(() => {
		if (swallowMediaErrors) {
			document.removeEventListener('error', swallowMediaErrors, true);
			swallowMediaErrors = undefined;
		}
		vi.useRealTimers();
	});

	it('renders url slide from Pi-cached snapshot URL, skips/recovers on mediaSyncNonce, advances after configured duration, and refreshes in place', async () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-12-02T12:00:00Z'));

		const tinyPng =
			'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

		const screen = await render(SlideshowPlayer, {
			displayToken: 'tv-token-1',
			displayName: 'Main Lobby TV',
			localMediaBaseUrl: 'http://127.0.0.1:8787',
			mediaSyncNonce: 0,
			boards: { housesEnabled: true, classesEnabled: true },
			slides: [
				{
					id: 'slide-url-1',
					kind: 'url',
					title: 'Student Robotics Showcase',
					url: 'https://newtonespresso.co.nz/',
					urlId: 'url_1',
					durationSec: 15,
					enabled: true
				},
				{
					id: 'slide-img-2',
					kind: 'image',
					title: 'Fallback Poster',
					driveFileId: 'drive-img-2',
					mimeType: 'image/png',
					durationSec: 6,
					enabled: true
				}
			]
		});

		const urlImg = page.getByTestId('slideshow.url-slide');
		await expect.element(urlImg).toBeInTheDocument();
		await expect.element(urlImg).toHaveAttribute('src', 'http://127.0.0.1:8787/media/url_url_1');
		await expect.element(urlImg).toHaveAttribute('alt', 'Student Robotics Showcase');
		await expect.element(page.getByTestId('slideshow.backdrop')).toBeInTheDocument();

		// Advance 15s -> advances to next slide
		await vi.advanceTimersByTimeAsync(15_000);
		await expect
			.element(page.getByTestId('slideshow.active-slide').last())
			.toHaveAttribute('data-slide-id', 'slide-img-2');

		// Single-URL playlist uses resolveMediaUrl if overridden and bumps ?v=1 after mediaSyncNonce
		await screen.rerender({
			slides: [
				{
					id: 'slide-url-1',
					kind: 'url',
					title: 'Student Robotics Showcase v2',
					url: 'https://greensdictofslang.com/',
					urlId: 'url_1',
					durationSec: 5,
					enabled: true
				}
			]
		});

		await expect
			.element(page.getByTestId('slideshow.url-slide').last())
			.toHaveAttribute('src', 'http://127.0.0.1:8787/media/url_url_1');

		await screen.rerender({ mediaSyncNonce: 1 });
		await vi.advanceTimersByTimeAsync(5_600);
		await expect
			.element(page.getByTestId('slideshow.url-slide').last())
			.toHaveAttribute('src', 'http://127.0.0.1:8787/media/url_url_1?v=1');

		// Verify custom resolveMediaUrl seam also handles URL cache keys
		await screen.rerender({ resolveMediaUrl: () => tinyPng });
		await expect
			.element(page.getByTestId('slideshow.url-slide').last())
			.toHaveAttribute('src', tinyPng);
	});
});
