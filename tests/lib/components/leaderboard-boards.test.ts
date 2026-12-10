import { page } from 'vite-plus/test/browser';
import { describe, it, expect, vi, beforeEach } from 'vite-plus/test';
import { render } from 'vitest-browser-svelte';
import '$src/app.css';

const mockUseQuery = vi.fn();

vi.mock('convex-svelte', () => ({
	useQuery: (...args: unknown[]) => mockUseQuery(...args),
	useConvexClient: vi.fn(() => ({ mutation: vi.fn(), query: vi.fn() }))
}));

const mockViewerState = {
	status: 'signedOut' as 'loading' | 'signedOut' | 'pending' | 'active',
	isApproved: false,
	isAdmin: false,
	viewer: null
};

vi.mock('$lib/viewer.svelte', async () => {
	const actual = await vi.importActual('$lib/viewer.svelte');
	return {
		...actual,
		useViewer: vi.fn(() => mockViewerState)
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

import { getFunctionName, type FunctionReference } from 'convex/server';
import HouseLeaderboardBoard from '$lib/components/HouseLeaderboardBoard.svelte';
import ClassLeaderboardBoard from '$lib/components/ClassLeaderboardBoard.svelte';

function fnName(fn: unknown): string {
	return getFunctionName(fn as FunctionReference<'query'>);
}

describe('Embeddable Leaderboard Board Components', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockViewerState.status = 'signedOut';
		mockViewerState.isApproved = false;
	});

	it('renders HouseLeaderboardBoard with a displayToken while signed out', async () => {
		const observedArgs: Array<{ name: string; args: unknown }> = [];
		mockUseQuery.mockImplementation((fn: unknown, argsFn: () => unknown) => {
			const name = fnName(fn);
			const args = argsFn();
			observedArgs.push({ name, args });
			if (name === 'leaderboards:getPublicConfig') {
				return {
					data: { board: 'houses', enabled: true, theme: 'default', updatedAt: 1 },
					isLoading: false,
					error: undefined
				};
			}
			if (name === 'board_snapshots:getHouseStats') {
				return {
					data: {
						houses: [
							{
								house: 'Heracles',
								totalPoints: 42,
								rank: 1,
								pointsByCategory: { Creativity: 42 },
								topContributors: [{ studentId: 'S1', englishName: 'Alice', totalPoints: 42 }],
								growthOpportunities: []
							}
						],
						categories: ['Creativity']
					},
					isLoading: false,
					error: undefined
				};
			}
			return { data: [], isLoading: false, error: undefined };
		});

		await page.viewport(1280, 720);
		render(HouseLeaderboardBoard, {
			displayToken: 'tv-token-123',
			embedded: true
		});

		await expect.element(page.getByText('420', { exact: true })).toBeVisible();
		await expect.element(page.getByText('Alice')).toBeVisible();

		const statsCall = observedArgs.find((c) => c.name === 'board_snapshots:getHouseStats');
		const activityCall = observedArgs.find((c) => c.name === 'board_snapshots:getRecentActivity');
		expect(statsCall?.args).toEqual({ displayToken: 'tv-token-123' });
		expect(activityCall?.args).toEqual({ displayToken: 'tv-token-123' });
	});

	it('renders ClassLeaderboardBoard with a displayToken while signed out', async () => {
		const observedArgs: Array<{ name: string; args: unknown }> = [];
		mockUseQuery.mockImplementation((fn: unknown, argsFn: () => unknown) => {
			const name = fnName(fn);
			const args = argsFn();
			observedArgs.push({ name, args });
			if (name === 'leaderboards:getPublicConfig') {
				return {
					data: { board: 'classes', enabled: true, theme: 'default', updatedAt: 1 },
					isLoading: false,
					error: undefined
				};
			}
			if (name === 'board_snapshots:getClassStats') {
				return {
					data: {
						classes: [
							{
								classId: 'c1',
								displayName: '10-1',
								grade: 10,
								class: '1',
								studentCount: 20,
								totalPoints: 35,
								rank: 1,
								pointsByCategory: { Creativity: 35 }
							}
						],
						categories: ['Creativity']
					},
					isLoading: false,
					error: undefined
				};
			}
			return { data: [], isLoading: false, error: undefined };
		});

		await page.viewport(1280, 720);
		render(ClassLeaderboardBoard, {
			displayToken: 'tv-token-456',
			embedded: true
		});

		await expect.element(page.getByText('10-1')).toBeVisible();
		await expect.element(page.getByText('350', { exact: true })).toBeVisible();

		const statsCall = observedArgs.find((c) => c.name === 'board_snapshots:getClassStats');
		const activityCall = observedArgs.find((c) => c.name === 'board_snapshots:getRecentActivity');
		expect(statsCall?.args).toEqual({ displayToken: 'tv-token-456' });
		expect(activityCall?.args).toEqual({ displayToken: 'tv-token-456' });
	});

	it('skips board queries when signed out and no displayToken is passed', async () => {
		const observedArgs: Array<{ name: string; args: unknown }> = [];
		mockUseQuery.mockImplementation((fn: unknown, argsFn: () => unknown) => {
			observedArgs.push({ name: fnName(fn), args: argsFn() });
			return { data: undefined, isLoading: false, error: undefined };
		});

		render(HouseLeaderboardBoard);

		const statsCall = observedArgs.find((c) => c.name === 'board_snapshots:getHouseStats');
		const activityCall = observedArgs.find((c) => c.name === 'board_snapshots:getRecentActivity');
		expect(statsCall?.args).toBe('skip');
		expect(activityCall?.args).toBe('skip');
	});
});
