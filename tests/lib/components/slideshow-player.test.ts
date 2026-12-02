import { page } from 'vite-plus/test/browser';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vite-plus/test';
import { render } from 'vitest-browser-svelte';
import { getFunctionName, type FunctionReference } from 'convex/server';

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

	it('renders the HWIS standby screen when all slides are paused, expired, or disabled', async () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-12-02T12:00:00Z'));

		render(SlideshowPlayer, {
			displayToken: 'tv-token-1',
			displayName: 'Main Lobby TV',
			boards: { housesEnabled: true, classesEnabled: true },
			slides: [
				{
					id: 'paused',
					kind: 'leaderboard_houses',
					title: 'Paused Houses',
					durationSec: 10,
					enabled: false
				},
				{
					id: 'expired',
					kind: 'leaderboard_classes',
					title: 'Expired Classes',
					durationSec: 10,
					enabled: true,
					endDate: '2026-12-01'
				}
			]
		});

		await expect.element(page.getByTestId('slideshow.standby')).toBeVisible();
		await expect.element(page.getByText('Connected as Main Lobby TV')).toBeVisible();
	});
});
