import { describe, it, expect } from 'vite-plus/test';
import {
	VIEWPORTS,
	ROUTE_GROUPS,
	parseVerifyArgs,
	parseViewport,
	resolveVerifyTargets,
	routeToSlug,
	hasVerifyFailure,
	formatVerifySummary
} from './verify-app';

describe('verify-app CLI helpers', () => {
	it('parses viewport presets and explicit WxH values', () => {
		expect(parseViewport('desktop')).toEqual(VIEWPORTS.desktop);
		expect(parseViewport('mobile')).toEqual(VIEWPORTS.mobile);
		expect(parseViewport('tv')).toEqual(VIEWPORTS.tv);
		expect(parseViewport('1280x720')).toEqual({ name: '1280x720', width: 1280, height: 720 });
		expect(() => parseViewport('ultrawide')).toThrow('Invalid viewport');
		expect(() => parseViewport('0x720')).toThrow('positive');
	});

	it('parses flags, repeatable routes, comma-separated routes, and defaults', () => {
		const opts = parseVerifyArgs(
			[
				'--browser',
				'webkit',
				'--viewport',
				'mobile',
				'--role',
				'teacher',
				'--route',
				'evaluations',
				'--routes',
				'/esl/schedule,/admin',
				'--no-screenshot',
				'--snapshot',
				'--strict',
				'--json',
				'--wait-for',
				'[data-testid="ready"]'
			],
			{ PLAYWRIGHT_BASE_URL: 'http://127.0.0.1:4173/' }
		);
		expect(opts.browser).toBe('webkit');
		expect(opts.viewport).toEqual(VIEWPORTS.mobile);
		expect(opts.roleOverride).toBe('teacher');
		expect(opts.routes).toEqual(['/evaluations', '/esl/schedule', '/admin']);
		expect(opts.screenshot).toBe(false);
		expect(opts.snapshot).toBe(true);
		expect(opts.strict).toBe(true);
		expect(opts.json).toBe(true);
		expect(opts.waitFor).toBe('[data-testid="ready"]');
		expect(opts.baseUrl).toBe('http://127.0.0.1:4173/');
	});

	it('validates unknown flags and invalid enum values', () => {
		expect(() => parseVerifyArgs(['--role', 'wizard'])).toThrow('Invalid role');
		expect(() => parseVerifyArgs(['--browser', 'firefox'])).toThrow('Invalid browser');
		expect(() => parseVerifyArgs(['--group', 'bogus'])).toThrow('Invalid group');
		expect(() => parseVerifyArgs(['--unknown'])).toThrow('Unknown option');
	});

	it('expands route groups, applies role overrides, and deduplicates targets', () => {
		const webkitTargets = resolveVerifyTargets(parseVerifyArgs(['--group', 'webkit-sensitive']));
		expect(webkitTargets).toEqual(ROUTE_GROUPS['webkit-sensitive']);

		const overridden = resolveVerifyTargets(
			parseVerifyArgs(['--group', 'displays', '--role', 'admin', '--route', '/leaderboard/houses'])
		);
		expect(overridden).toHaveLength(ROUTE_GROUPS.displays.length);
		expect(overridden.every((t) => t.role === 'admin')).toBe(true);

		const allTargets = resolveVerifyTargets(parseVerifyArgs(['--group', 'all']));
		expect(allTargets.length).toBeGreaterThanOrEqual(40);
		expect(() => resolveVerifyTargets(parseVerifyArgs([]))).toThrow('Specify at least one');
	});

	it('formats slugs, failure checks, and summary tables', () => {
		expect(routeToSlug('/esl/admin/classes', 'esladmin', 'webkit')).toBe(
			'webkit__esladmin__esl_admin_classes'
		);
		expect(routeToSlug('/', 'anon', 'chromium')).toBe('chromium__anon__root');

		const ok = {
			route: '/login',
			finalUrl: 'http://localhost:5173/login',
			role: 'anon' as const,
			browser: 'chromium' as const,
			httpStatus: 200,
			consoleErrors: [],
			pageErrors: [],
			screenshotPath: '.verify-artifacts/a.png',
			snapshotPath: null,
			error: null
		};
		const bad = { ...ok, route: '/admin', consoleErrors: ['boom'] };

		expect(hasVerifyFailure(ok)).toBe(false);
		expect(hasVerifyFailure(bad)).toBe(true);

		const summary = formatVerifySummary([ok, bad]);
		expect(summary).toContain('/login | anon | chromium | 200 | 0 | 0');
		expect(summary).toContain('2 route(s) checked, 1 with issues.');
	});
});
