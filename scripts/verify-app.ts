import { mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, webkit, type Browser, type Page } from 'playwright';

export type VerifyRole = 'anon' | 'teacher' | 'admin' | 'super' | 'esladmin';
export type VerifyBrowser = 'chromium' | 'webkit';
export type ViewportSize = { width: number; height: number; name: string };
export type RouteTarget = { route: string; role: VerifyRole };

export type RouteGroupName =
	| 'public'
	| 'teacher'
	| 'admin'
	| 'displays'
	| 'esl-teacher'
	| 'esl-admin'
	| 'games'
	| 'webkit-sensitive'
	| 'all';

export const VIEWPORTS: Record<'desktop' | 'mobile' | 'tv', ViewportSize> = {
	desktop: { name: 'desktop', width: 1440, height: 900 },
	mobile: { name: 'mobile', width: 390, height: 844 },
	tv: { name: 'tv', width: 1920, height: 1080 }
};

export const ROUTE_GROUPS: Record<Exclude<RouteGroupName, 'all'>, readonly RouteTarget[]> = {
	public: [
		{ route: '/login', role: 'anon' },
		{ route: '/rejected', role: 'anon' },
		{ route: '/privacy', role: 'anon' },
		{ route: '/terms', role: 'anon' },
		{ route: '/setup', role: 'anon' },
		{ route: '/admin-setup', role: 'anon' }
	],
	teacher: [
		{ route: '/evaluations', role: 'teacher' },
		{ route: '/evaluations/new', role: 'teacher' }
	],
	admin: [
		{ route: '/admin', role: 'admin' },
		{ route: '/admin/evaluations', role: 'admin' },
		{ route: '/admin/students', role: 'admin' },
		{ route: '/admin/classes', role: 'admin' },
		{ route: '/admin/categories', role: 'admin' },
		{ route: '/admin/houses', role: 'admin' },
		{ route: '/admin/house-events', role: 'admin' },
		{ route: '/admin/users', role: 'admin' },
		{ route: '/admin/weekly-reports', role: 'admin' },
		{ route: '/admin/leaderboards', role: 'admin' },
		{ route: '/admin/slideshow', role: 'admin' },
		{ route: '/admin/audit', role: 'super' },
		{ route: '/admin/backup', role: 'admin' },
		{ route: '/admin/academic', role: 'admin' },
		{ route: '/admin/diagnostics', role: 'admin' }
	],
	displays: [
		{ route: '/leaderboard/houses', role: 'anon' },
		{ route: '/leaderboard/classes', role: 'anon' },
		{ route: '/display/slideshow', role: 'anon' },
		{ route: '/display/proto-seasonal-themes', role: 'anon' }
	],
	'esl-teacher': [
		{ route: '/esl', role: 'teacher' },
		{ route: '/esl/classroom', role: 'teacher' },
		{ route: '/esl/schedule', role: 'teacher' },
		{ route: '/esl/schedule/calendar', role: 'teacher' },
		{ route: '/esl/slips', role: 'teacher' }
	],
	'esl-admin': [
		{ route: '/esl/admin', role: 'esladmin' },
		{ route: '/esl/admin/classes', role: 'esladmin' },
		{ route: '/esl/admin/students', role: 'esladmin' },
		{ route: '/esl/admin/users', role: 'esladmin' },
		{ route: '/esl/admin/semesters', role: 'esladmin' },
		{ route: '/esl/admin/semesters/new/wizard', role: 'esladmin' },
		{ route: '/esl/admin/backup', role: 'esladmin' }
	],
	games: [
		{ route: '/esl/games', role: 'teacher' },
		{ route: '/esl/games/launch', role: 'teacher' },
		{ route: '/esl/games/sets/new', role: 'teacher' }
	],
	'webkit-sensitive': [
		{ route: '/esl/admin/classes', role: 'esladmin' },
		{ route: '/esl/schedule/calendar', role: 'teacher' },
		{ route: '/esl/admin/semesters/new/wizard', role: 'esladmin' }
	]
};

const VALID_ROLES = new Set<VerifyRole>(['anon', 'teacher', 'admin', 'super', 'esladmin']);
const VALID_BROWSERS = new Set<VerifyBrowser>(['chromium', 'webkit']);
const VALID_GROUPS = new Set<RouteGroupName>([
	'public',
	'teacher',
	'admin',
	'displays',
	'esl-teacher',
	'esl-admin',
	'games',
	'webkit-sensitive',
	'all'
]);

export type VerifyOptions = {
	help: boolean;
	roleOverride: VerifyRole | null;
	browser: VerifyBrowser;
	viewport: ViewportSize;
	routes: string[];
	group: RouteGroupName | null;
	baseUrl: string;
	outDir: string;
	screenshot: boolean;
	snapshot: boolean;
	waitFor: string | null;
	refreshAuth: boolean;
	strict: boolean;
	json: boolean;
};

export type RouteVerifyResult = {
	route: string;
	finalUrl: string;
	role: VerifyRole;
	browser: VerifyBrowser;
	httpStatus: number | null;
	consoleErrors: string[];
	pageErrors: string[];
	screenshotPath: string | null;
	snapshotPath: string | null;
	error: string | null;
};

export function parseViewport(raw: string): ViewportSize {
	const key = raw.trim().toLowerCase();
	if (key === 'desktop' || key === 'mobile' || key === 'tv') {
		return VIEWPORTS[key];
	}
	const match = /^(\d+)x(\d+)$/.exec(key);
	if (!match) {
		throw new Error(`Invalid viewport "${raw}". Use desktop, mobile, tv, or WxH (e.g. 1280x720).`);
	}
	const width = Number(match[1]);
	const height = Number(match[2]);
	if (width <= 0 || height <= 0) {
		throw new Error(`Invalid viewport dimensions "${raw}". Width and height must be positive.`);
	}
	return { name: `${width}x${height}`, width, height };
}

function normalizeRoute(route: string): string {
	const trimmed = route.trim();
	if (!trimmed) throw new Error('Route path cannot be empty.');
	return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

export function defaultOutDir(now: Date = new Date()): string {
	const stamp = now.toISOString().replace(/[:.]/g, '-');
	return path.join('.verify-artifacts', stamp);
}

export function parseVerifyArgs(
	argv: readonly string[],
	env: NodeJS.ProcessEnv = process.env
): VerifyOptions {
	const options: VerifyOptions = {
		help: false,
		roleOverride: null,
		browser: 'chromium',
		viewport: VIEWPORTS.desktop,
		routes: [],
		group: null,
		baseUrl: env.PLAYWRIGHT_BASE_URL || 'http://localhost:5173',
		outDir: defaultOutDir(),
		screenshot: true,
		snapshot: false,
		waitFor: null,
		refreshAuth: false,
		strict: false,
		json: false
	};

	function takeValue(index: number, flag: string): string {
		const value = argv[index + 1];
		if (value === undefined) {
			throw new Error(`Flag ${flag} requires a value.`);
		}
		return value;
	}

	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i];
		if (arg === '--help' || arg === '-h') {
			options.help = true;
		} else if (arg === '--role') {
			const val = takeValue(i++, arg) as VerifyRole;
			if (!VALID_ROLES.has(val)) {
				throw new Error(`Invalid role "${val}". Use: ${Array.from(VALID_ROLES).join(', ')}.`);
			}
			options.roleOverride = val;
		} else if (arg === '--browser') {
			const val = takeValue(i++, arg) as VerifyBrowser;
			if (!VALID_BROWSERS.has(val)) {
				throw new Error(`Invalid browser "${val}". Use chromium or webkit.`);
			}
			options.browser = val;
		} else if (arg === '--viewport') {
			options.viewport = parseViewport(takeValue(i++, arg));
		} else if (arg === '--route') {
			options.routes.push(normalizeRoute(takeValue(i++, arg)));
		} else if (arg === '--routes') {
			const rawList = takeValue(i++, arg);
			for (const entry of rawList.split(',')) {
				if (entry.trim()) options.routes.push(normalizeRoute(entry));
			}
		} else if (arg === '--group') {
			const val = takeValue(i++, arg) as RouteGroupName;
			if (!VALID_GROUPS.has(val)) {
				throw new Error(`Invalid group "${val}". Use: ${Array.from(VALID_GROUPS).join(', ')}.`);
			}
			options.group = val;
		} else if (arg === '--base-url') {
			options.baseUrl = takeValue(i++, arg).replace(/\/+$/, '');
		} else if (arg === '--out') {
			options.outDir = takeValue(i++, arg);
		} else if (arg === '--screenshot') {
			options.screenshot = true;
		} else if (arg === '--no-screenshot') {
			options.screenshot = false;
		} else if (arg === '--snapshot') {
			options.snapshot = true;
		} else if (arg === '--wait-for') {
			options.waitFor = takeValue(i++, arg);
		} else if (arg === '--refresh-auth') {
			options.refreshAuth = true;
		} else if (arg === '--strict') {
			options.strict = true;
		} else if (arg === '--json') {
			options.json = true;
		} else {
			throw new Error(`Unknown option "${arg}". Run with --help for usage.`);
		}
	}

	return options;
}

export function resolveVerifyTargets(options: VerifyOptions): RouteTarget[] {
	const results: RouteTarget[] = [];
	const seen = new Set<string>();

	function pushTarget(target: RouteTarget) {
		const role = options.roleOverride ?? target.role;
		const key = `${role}:${target.route}`;
		if (seen.has(key)) return;
		seen.add(key);
		results.push({ route: target.route, role });
	}

	if (options.group === 'all') {
		for (const groupName of [
			'public',
			'teacher',
			'admin',
			'displays',
			'esl-teacher',
			'esl-admin',
			'games'
		] as const) {
			for (const target of ROUTE_GROUPS[groupName]) {
				pushTarget(target);
			}
		}
	} else if (options.group) {
		for (const target of ROUTE_GROUPS[options.group]) {
			pushTarget(target);
		}
	}

	for (const route of options.routes) {
		pushTarget({ route, role: options.roleOverride ?? 'anon' });
	}

	if (results.length === 0) {
		throw new Error('Specify at least one --route, --routes, or --group. Run with --help.');
	}

	return results;
}

export function routeToSlug(route: string, role: VerifyRole, browser: VerifyBrowser): string {
	const cleanRoute =
		route === '/' ? 'root' : route.replace(/^\/+/, '').replace(/[^A-Za-z0-9_-]+/g, '_');
	return `${browser}__${role}__${cleanRoute}`;
}

export function hasVerifyFailure(result: RouteVerifyResult): boolean {
	return (
		result.error !== null ||
		(result.httpStatus !== null && result.httpStatus >= 400) ||
		result.consoleErrors.length > 0 ||
		result.pageErrors.length > 0
	);
}

export function formatVerifySummary(results: readonly RouteVerifyResult[]): string {
	const lines = [
		'ROUTE | ROLE | BROWSER | HTTP | CONSOLE_ERR | PAGE_ERR | ARTIFACT',
		'--- | --- | --- | --- | --- | --- | ---'
	];
	for (const r of results) {
		const artifact = r.screenshotPath ?? r.snapshotPath ?? (r.error ? `ERR: ${r.error}` : '-');
		lines.push(
			`${r.route} | ${r.role} | ${r.browser} | ${r.httpStatus ?? '-'} | ${r.consoleErrors.length} | ${r.pageErrors.length} | ${artifact}`
		);
	}
	const failed = results.filter(hasVerifyFailure).length;
	lines.push('', `Summary: ${results.length} route(s) checked, ${failed} with issues.`);
	return lines.join('\n');
}

export function formatUsage(): string {
	return [
		'HWIS UI Verification CLI',
		'',
		'Usage: bun run verify:ui -- [options]',
		'',
		'Options:',
		'  --route <path>          Route to verify (repeatable)',
		'  --routes <a,b>          Comma-separated routes to verify',
		'  --group <name>          public | teacher | admin | displays | esl-teacher | esl-admin | games | webkit-sensitive | all',
		'  --role <role>           anon | teacher | admin | super | esladmin (overrides group default)',
		'  --browser <name>        chromium (default) | webkit',
		'  --viewport <preset>     desktop (1440x900) | mobile (390x844) | tv (1920x1080) | WxH',
		'  --base-url <url>        App origin (default: PLAYWRIGHT_BASE_URL or http://localhost:5173)',
		'  --out <dir>             Output directory (default: .verify-artifacts/<timestamp>)',
		'  --screenshot            Capture PNG screenshot (default: on)',
		'  --no-screenshot         Skip PNG screenshot capture',
		'  --snapshot              Capture ARIA accessibility snapshot (.aria.txt)',
		'  --wait-for <selector>   Wait for selector after hydration before capture',
		'  --refresh-auth          Re-mint e2e/.auth/<role>.json via test auth helpers',
		'  --strict                Exit 1 on any HTTP >= 400, console.error, or pageerror',
		'  --json                  Print JSON results after the summary table',
		'  --help, -h              Show this help message'
	].join('\n');
}

function authFileForRole(role: Exclude<VerifyRole, 'anon'>, repoRoot: string): string {
	return path.join(repoRoot, 'e2e', '.auth', `${role}.json`);
}

async function refreshAuthFiles(repoRoot: string): Promise<void> {
	const [{ setupTestUsers }, { buildStorageState }] = await Promise.all([
		import('../e2e/convex-client'),
		import('../e2e/session')
	]);
	const result = await setupTestUsers();
	const tokenByRole: Record<Exclude<VerifyRole, 'anon'>, string | undefined> = {
		teacher: result?.teacherSessionToken,
		admin: result?.adminSessionToken,
		super: result?.superSessionToken,
		esladmin: result?.eslAdminSessionToken
	};
	const authDir = path.join(repoRoot, 'e2e', '.auth');
	await mkdir(authDir, { recursive: true });
	for (const role of ['teacher', 'admin', 'super', 'esladmin'] as const) {
		const token = tokenByRole[role];
		if (!token) throw new Error(`setupTestUsers() did not return a session token for "${role}".`);
		const state = await buildStorageState(token);
		await writeFile(authFileForRole(role, repoRoot), JSON.stringify(state, null, 2));
	}
}

async function captureTarget(
	browser: Browser,
	target: RouteTarget,
	options: VerifyOptions,
	repoRoot: string
): Promise<RouteVerifyResult> {
	const consoleErrors: string[] = [];
	const pageErrors: string[] = [];
	const slug = routeToSlug(target.route, target.role, options.browser);
	let storageState: string | undefined;

	if (target.role !== 'anon') {
		const authPath = authFileForRole(target.role, repoRoot);
		if (!existsSync(authPath)) {
			return {
				route: target.route,
				finalUrl: `${options.baseUrl}${target.route}`,
				role: target.role,
				browser: options.browser,
				httpStatus: null,
				consoleErrors,
				pageErrors,
				screenshotPath: null,
				snapshotPath: null,
				error: `Missing auth state file ${authPath}. Re-run with --refresh-auth.`
			};
		}
		storageState = authPath;
	}

	const context = await browser.newContext({
		viewport: { width: options.viewport.width, height: options.viewport.height },
		storageState
	});
	const page: Page = await context.newPage();

	page.on('console', (msg) => {
		if (msg.type() === 'error') consoleErrors.push(msg.text());
	});
	page.on('pageerror', (err) => {
		pageErrors.push(err.message);
	});

	let httpStatus: number | null = null;
	let screenshotPath: string | null = null;
	let snapshotPath: string | null = null;
	let error: string | null = null;

	try {
		const response = await page.goto(`${options.baseUrl}${target.route}`, {
			waitUntil: 'domcontentloaded',
			timeout: 30_000
		});
		httpStatus = response?.status() ?? null;

		try {
			await page.waitForSelector('body.hydrated', { state: 'attached', timeout: 8_000 });
		} catch {
			// Static or redirected routes may not set body.hydrated.
		}

		if (options.waitFor) {
			await page.waitForSelector(options.waitFor, { timeout: 10_000 });
		}

		if (options.screenshot) {
			screenshotPath = path.join(options.outDir, `${slug}.png`);
			await page.screenshot({ path: screenshotPath, fullPage: true });
		}

		if (options.snapshot) {
			snapshotPath = path.join(options.outDir, `${slug}.aria.txt`);
			const aria = await page.locator('body').ariaSnapshot();
			await writeFile(snapshotPath, `${aria}\n`, 'utf8');
		}
	} catch (err) {
		error = err instanceof Error ? err.message : String(err);
	} finally {
		await context.close();
	}

	return {
		route: target.route,
		finalUrl: page.url(),
		role: target.role,
		browser: options.browser,
		httpStatus,
		consoleErrors,
		pageErrors,
		screenshotPath,
		snapshotPath,
		error
	};
}

async function main(): Promise<void> {
	const options = parseVerifyArgs(process.argv.slice(2));
	if (options.help) {
		console.log(formatUsage());
		return;
	}

	const targets = resolveVerifyTargets(options);
	const repoRoot = process.cwd();

	if (options.refreshAuth) {
		await refreshAuthFiles(repoRoot);
	}

	await mkdir(options.outDir, { recursive: true });
	const launcher = options.browser === 'webkit' ? webkit : chromium;
	const browser = await launcher.launch({ headless: true });

	const results: RouteVerifyResult[] = [];
	try {
		for (const target of targets) {
			results.push(await captureTarget(browser, target, options, repoRoot));
		}
	} finally {
		await browser.close();
	}

	console.log(formatVerifySummary(results));
	if (options.json) {
		console.log(JSON.stringify(results, null, 2));
	}
	if (options.strict && results.some(hasVerifyFailure)) {
		process.exitCode = 1;
	}
}

function isDirectExecution(): boolean {
	const entry = process.argv[1];
	if (!entry) return false;
	return path.resolve(entry) === fileURLToPath(import.meta.url);
}

if (isDirectExecution()) {
	void main().catch((err) => {
		console.error(err instanceof Error ? err.message : String(err));
		process.exitCode = 1;
	});
}
