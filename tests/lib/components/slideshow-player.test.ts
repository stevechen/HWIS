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
