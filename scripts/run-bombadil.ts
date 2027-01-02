import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { StorageState } from '../e2e/session';
import { CONVEX_JWT_COOKIE_NAME, E2E_SESSION_TOKEN_KEY } from '../src/lib/e2e/session-keys';

export type BombadilRole = 'anon' | 'teacher' | 'admin' | 'super' | 'esladmin';
export type BombadilMode = 'test' | 'fuzz';
export type BombadilSuiteName =
	| 'displays'
	| 'anon'
	| 'teacher'
	| 'admin'
	| 'super'
	| 'esladmin'
	| 'esl-games'
	| 'esl-classroom'
	| 'esl-wizard';

export type BombadilSuiteContext = {
	startPath?: string;
	routes?: string[];
};

export type SuiteConfig = {
	name: BombadilSuiteName;
	role: BombadilRole;
	startPath: string;
	specPath: string;
};

export const SUITE_CONFIGS: Record<BombadilSuiteName, SuiteConfig> = {
	displays: {
		name: 'displays',
		role: 'admin',
		startPath: '/leaderboard/houses?theme=default',
		specPath: 'bombadil/specs/displays.ts'
	},
	anon: {
		name: 'anon',
		role: 'anon',
		startPath: '/login',
		specPath: 'bombadil/specs/role-anon.ts'
	},
	teacher: {
		name: 'teacher',
		role: 'teacher',
		startPath: '/evaluations',
		specPath: 'bombadil/specs/role-teacher.ts'
	},
	admin: {
		name: 'admin',
		role: 'admin',
		startPath: '/admin',
		specPath: 'bombadil/specs/role-admin.ts'
	},
	super: {
		name: 'super',
		role: 'super',
		startPath: '/admin/audit',
		specPath: 'bombadil/specs/role-super.ts'
	},
	esladmin: {
		name: 'esladmin',
		role: 'esladmin',
		startPath: '/esl/admin',
		specPath: 'bombadil/specs/role-esladmin.ts'
	},
	'esl-games': {
		name: 'esl-games',
		role: 'esladmin',
		startPath: '/esl/games',
		specPath: 'bombadil/specs/esl-games.ts'
	},
	'esl-classroom': {
		name: 'esl-classroom',
		role: 'esladmin',
		startPath: '/esl/classroom',
		specPath: 'bombadil/specs/esl-classroom.ts'
	},
	'esl-wizard': {
		name: 'esl-wizard',
		role: 'esladmin',
		startPath: '/esl/admin/semesters/new/wizard',
		specPath: 'bombadil/specs/esl-wizard.ts'
	}
};

export const PHASE1_SUITE_NAMES: readonly BombadilSuiteName[] = [
	'displays',
	'anon',
	'teacher',
	'admin',
	'super',
	'esladmin'
];

export const PHASE2_SUITE_NAMES: readonly BombadilSuiteName[] = [
	'esl-games',
	'esl-classroom',
	'esl-wizard'
];

export const ALL_SUITE_NAMES: readonly BombadilSuiteName[] = PHASE1_SUITE_NAMES;

export function formatContextCookieHeader(context: BombadilSuiteContext): string {
	return `hwis_bombadil_context=${encodeURIComponent(JSON.stringify(context))}; Path=/`;
}

export type BombadilOptions = {
	help: boolean;
	suites: string[];
	mode: BombadilMode;
	timeLimit: string;
	timeLimitRun: string;
	parallelism: number;
	headed: boolean;
	noSandbox: boolean;
	noScreenshots: boolean;
	exitOnViolation: boolean;
	instrumentJavascript: string;
	outDir: string;
	baseUrl: string;
	skipSeed: boolean;
};

export type ChromeConfig = {
	chromePath: string | null;
	variant: 'headless-shell' | null;
};

export type SuiteResult = {
	suite: BombadilSuiteName;
	role: BombadilRole;
	exitCode: number;
	tracePath: string;
	inspectPaths?: string[];
	durationMs: number;
};

export type LeaderboardBoard = 'houses' | 'classes';

export type LeaderboardAdminClient = {
	listBoards: () => Promise<Array<{ board: LeaderboardBoard; enabled: boolean }>>;
	setBoardEnabled: (board: LeaderboardBoard, enabled: boolean) => Promise<void>;
};

export async function ensureLeaderboardsEnabled(
	client: LeaderboardAdminClient
): Promise<LeaderboardBoard[]> {
	const configs = await client.listBoards();
	const disabledBoards: LeaderboardBoard[] = [];
	for (const config of configs) {
		if (!config.enabled) {
			await client.setBoardEnabled(config.board, true);
			disabledBoards.push(config.board);
		}
	}
	return disabledBoards;
}

function escapeRegExp(value: string): string {
	return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function resolveWrittenTraces(tracePath: string, mode: BombadilMode): string[] {
	if (mode !== 'fuzz') return [tracePath];
	const dir = path.dirname(tracePath);
	if (!existsSync(dir)) return [tracePath];

	const ext = path.extname(tracePath);
	const stem = path.basename(tracePath, ext);
	const pattern = new RegExp(`^${escapeRegExp(stem)}-(\\d+)${escapeRegExp(ext)}$`);

	let entries: string[];
	try {
		entries = readdirSync(dir);
	} catch {
		return [tracePath];
	}

	const matches = entries
		.map((name) => {
			const match = pattern.exec(name);
			return match?.[1] ? { name, index: Number(match[1]) } : null;
		})
		.filter((item): item is { name: string; index: number } => item !== null)
		.sort((a, b) => a.index - b.index);

	if (matches.length === 0) return [tracePath];
	return matches.map((m) => path.join(dir, m.name));
}

export function defaultOutDir(now: Date = new Date()): string {
	const stamp = now.toISOString().replace(/[:.]/g, '-');
	return path.join('.bombadil-artifacts', stamp);
}

export function parseBombadilArgs(
	argv: readonly string[],
	env: NodeJS.ProcessEnv = process.env,
	platform: NodeJS.Platform = process.platform
): BombadilOptions {
	const suites: string[] = [];
	const options: BombadilOptions = {
		help: false,
		suites,
		mode: 'test',
		timeLimit: '20s',
		timeLimitRun: '20s',
		parallelism: 1,
		headed: false,
		noSandbox: Boolean(env.CI) && platform === 'linux',
		noScreenshots: false,
		exitOnViolation: true,
		instrumentJavascript: '',
		outDir: defaultOutDir(),
		baseUrl: (env.PLAYWRIGHT_BASE_URL || 'http://localhost:5173').replace(/\/+$/, ''),
		skipSeed: false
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
		} else if (arg === '--suite') {
			const raw = takeValue(i++, arg);
			for (const entry of raw.split(',')) {
				const trimmed = entry.trim();
				if (trimmed) suites.push(trimmed);
			}
		} else if (arg === '--mode') {
			const val = takeValue(i++, arg);
			if (val !== 'test' && val !== 'fuzz') {
				throw new Error(`Invalid mode "${val}". Use "test" or "fuzz".`);
			}
			options.mode = val;
		} else if (arg === '--time-limit') {
			options.timeLimit = takeValue(i++, arg);
		} else if (arg === '--time-limit-run') {
			options.timeLimitRun = takeValue(i++, arg);
		} else if (arg === '--parallelism') {
			const raw = takeValue(i++, arg);
			const parsed = Number(raw);
			if (!Number.isInteger(parsed) || parsed <= 0) {
				throw new Error(`Invalid parallelism "${raw}". Expected a positive integer.`);
			}
			options.parallelism = parsed;
		} else if (arg === '--headed') {
			options.headed = true;
		} else if (arg === '--no-sandbox') {
			options.noSandbox = true;
		} else if (arg === '--no-screenshots') {
			options.noScreenshots = true;
		} else if (arg === '--exit-on-violation') {
			options.exitOnViolation = true;
		} else if (arg === '--no-exit-on-violation') {
			options.exitOnViolation = false;
		} else if (arg === '--instrument-javascript') {
			options.instrumentJavascript = takeValue(i++, arg);
		} else if (arg === '--out') {
			options.outDir = takeValue(i++, arg);
		} else if (arg === '--base-url') {
			options.baseUrl = takeValue(i++, arg).replace(/\/+$/, '');
		} else if (arg === '--skip-seed') {
			options.skipSeed = true;
		} else {
			throw new Error(`Unknown option "${arg}". Run with --help for usage.`);
		}
	}

	if (suites.length === 0) {
		suites.push('all');
	}

	return options;
}

export function resolveBombadilSuites(suiteArgs: readonly string[]): SuiteConfig[] {
	const results: SuiteConfig[] = [];
	const seen = new Set<BombadilSuiteName>();

	function pushSuite(name: BombadilSuiteName) {
		if (seen.has(name)) return;
		seen.add(name);
		results.push(SUITE_CONFIGS[name]);
	}

	for (const raw of suiteArgs) {
		const token = raw.trim();
		if (!token) continue;
		if (token === 'all') {
			for (const name of PHASE1_SUITE_NAMES) pushSuite(name);
			continue;
		}
		if (token === 'phase2') {
			for (const name of PHASE2_SUITE_NAMES) pushSuite(name);
			continue;
		}
		if (token === 'every') {
			for (const name of [...PHASE1_SUITE_NAMES, ...PHASE2_SUITE_NAMES]) pushSuite(name);
			continue;
		}
		if (token in SUITE_CONFIGS) {
			pushSuite(token as BombadilSuiteName);
			continue;
		}
		throw new Error(
			`Unknown suite "${token}". Valid suites: all, phase2, every, ${[...PHASE1_SUITE_NAMES, ...PHASE2_SUITE_NAMES].join(', ')}.`
		);
	}

	if (results.length === 0) {
		throw new Error(
			`Specify at least one suite. Valid suites: all, phase2, every, ${[...PHASE1_SUITE_NAMES, ...PHASE2_SUITE_NAMES].join(', ')}.`
		);
	}

	return results;
}

export function formatCookieHeader(
	cookie: StorageState['cookies'][number],
	baseUrl: string
): string {
	const parts = [`${cookie.name}=${cookie.value}`, `Path=${cookie.path || '/'}`];
	if (cookie.httpOnly) {
		parts.push('HttpOnly');
	}
	if (cookie.secure && baseUrl.startsWith('https://')) {
		parts.push('Secure');
	}
	return parts.join('; ');
}

export function buildRoleCookieHeaders(state: StorageState, baseUrl: string): string[] {
	const headers = state.cookies.map((cookie) => formatCookieHeader(cookie, baseUrl));
	const sessionEntry = state.origins
		.flatMap((origin) => origin.localStorage)
		.find((entry) => entry.name === E2E_SESSION_TOKEN_KEY);
	if (sessionEntry?.value) {
		headers.push(`hwis_bombadil_token=${encodeURIComponent(sessionEntry.value)}; Path=/`);
	}
	return headers;
}

function findPlaywrightBinary(
	cacheDir: string,
	dirPrefix: string,
	relativeCandidates: readonly string[]
): string | null {
	if (!existsSync(cacheDir)) return null;
	const entries = readdirSync(cacheDir)
		.filter((name) => name.startsWith(dirPrefix))
		.sort()
		.reverse();
	for (const entry of entries) {
		const entryDir = path.join(cacheDir, entry);
		let subDirs: string[];
		try {
			subDirs = readdirSync(entryDir).sort().reverse();
		} catch {
			continue;
		}
		for (const subDir of subDirs) {
			for (const rel of relativeCandidates) {
				const candidate = path.join(entryDir, subDir, rel);
				if (existsSync(candidate)) return candidate;
			}
		}
	}
	return null;
}

export function detectChromeConfig(options: {
	headed: boolean;
	envChrome?: string;
	homeDir?: string;
	platform?: NodeJS.Platform;
}): ChromeConfig {
	const { headed, envChrome, homeDir = os.homedir(), platform = process.platform } = options;

	if (envChrome) {
		return {
			chromePath: envChrome,
			variant: envChrome.includes('headless-shell') && !headed ? 'headless-shell' : null
		};
	}

	const cacheDir =
		platform === 'darwin'
			? path.join(homeDir, 'Library', 'Caches', 'ms-playwright')
			: path.join(homeDir, '.cache', 'ms-playwright');

	if (!headed) {
		const headlessShell = findPlaywrightBinary(cacheDir, 'chromium_headless_shell-', [
			'chrome-headless-shell',
			'headless_shell'
		]);
		if (headlessShell) {
			return { chromePath: headlessShell, variant: 'headless-shell' };
		}
	}

	if (platform === 'darwin') {
		const systemChrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
		if (existsSync(systemChrome)) {
			return { chromePath: systemChrome, variant: null };
		}
		const playwrightChromium = findPlaywrightBinary(cacheDir, 'chromium-', [
			path.join('Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing')
		]);
		if (playwrightChromium) {
			return { chromePath: playwrightChromium, variant: null };
		}
	} else {
		const playwrightChromium = findPlaywrightBinary(cacheDir, 'chromium-', ['chrome']);
		if (playwrightChromium) {
			return { chromePath: playwrightChromium, variant: null };
		}
	}

	return { chromePath: null, variant: null };
}

export function buildBombadilCommandArgs(params: {
	suite: SuiteConfig;
	options: BombadilOptions;
	cookies: readonly string[];
	tracePath: string;
	chromeVariant: 'headless-shell' | null;
}): string[] {
	const { suite, options, cookies, tracePath, chromeVariant } = params;
	const args: string[] = ['browser', options.mode];

	if (chromeVariant === 'headless-shell') {
		args.push('--chrome-variant', 'headless-shell');
	} else if (!options.headed) {
		args.push('--headless');
	}

	if (options.noSandbox) {
		args.push('--no-sandbox');
	}

	if (options.mode === 'fuzz') {
		args.push(
			'--time-limit-fuzz',
			options.timeLimit,
			'--time-limit-run',
			options.timeLimitRun,
			'--parallelism',
			String(options.parallelism)
		);
	} else {
		args.push('--time-limit', options.timeLimit);
	}

	if (options.exitOnViolation) {
		args.push('--exit-on-violation');
	}
	if (options.noScreenshots) {
		args.push('--no-screenshots');
	}
	args.push(`--instrument-javascript=${options.instrumentJavascript}`);

	for (const cookie of cookies) {
		args.push('--cookie', cookie);
	}

	args.push(
		'--output-path',
		tracePath,
		'--output-path-overwrite',
		`${options.baseUrl}${suite.startPath}`,
		suite.specPath
	);

	return args;
}

export function formatSummary(results: readonly SuiteResult[]): string {
	const lines = [
		'SUITE | ROLE | STATUS | EXIT | DURATION | TRACE',
		'--- | --- | --- | --- | --- | ---'
	];
	const failed: Array<{ result: SuiteResult; paths: string[] }> = [];
	for (const r of results) {
		const status = r.exitCode === 0 ? 'PASS' : r.exitCode === 2 ? 'VIOLATION' : 'ERROR';
		const paths = r.inspectPaths && r.inspectPaths.length > 0 ? r.inspectPaths : [r.tracePath];
		if (r.exitCode !== 0) failed.push({ result: r, paths });
		lines.push(
			`${r.suite} | ${r.role} | ${status} | ${r.exitCode} | ${(r.durationMs / 1000).toFixed(1)}s | ${paths.join(', ')}`
		);
	}
	if (failed.length > 0) {
		lines.push('', 'Inspect failed traces:');
		for (const { paths } of failed) {
			for (const trace of paths) {
				lines.push(`  bunx bombadil browser inspect ${trace}`);
			}
		}
	}
	const passedCount = results.length - failed.length;
	lines.push('', `Summary: ${passedCount}/${results.length} suite(s) passed.`);
	return lines.join('\n');
}

function formatUsage(): string {
	return [
		'HWIS Bombadil Runner',
		'',
		'Usage: bun run test:bombadil -- [options]',
		'',
		'Options:',
		`  --suite <name>          Comma-separated or repeatable: all | phase2 | every | ${[...PHASE1_SUITE_NAMES, ...PHASE2_SUITE_NAMES].join(' | ')} (default: all)`,
		'  --mode <mode>           test (default) | fuzz',
		'  --time-limit <dur>      Duration for test mode or total fuzz campaign (default: 20s)',
		'  --time-limit-run <dur>  Per-run duration for fuzz mode (default: 20s)',
		'  --parallelism <n>       Parallel browsers in fuzz mode (default: 1)',
		'  --headed                Run browser with a visible window',
		'  --no-sandbox            Disable Chromium sandboxing (default: on when CI is set on Linux)',
		'  --no-screenshots        Skip capturing screenshots in traces',
		'  --exit-on-violation     Stop at first property violation (default: on)',
		'  --no-exit-on-violation  Continue exploring after violations',
		'  --instrument-javascript <list>  JS instrumentation targets (default: empty to avoid Vite dev stalls)',
		'  --out <dir>             Trace output directory (default: .bombadil-artifacts/<timestamp>)',
		'  --base-url <url>        App origin (default: PLAYWRIGHT_BASE_URL or http://localhost:5173)',
		'  --skip-seed             Reuse existing DB state and e2e/.auth/*.json cookies if present',
		'  --help, -h              Show this help message'
	].join('\n');
}

type AuthenticatedRole = Exclude<BombadilRole, 'anon'>;

function readCachedStorageState(role: AuthenticatedRole): StorageState | null {
	const authPath = path.join(process.cwd(), 'e2e', '.auth', `${role}.json`);
	if (!existsSync(authPath)) return null;
	try {
		return JSON.parse(readFileSync(authPath, 'utf-8')) as StorageState;
	} catch {
		return null;
	}
}

async function prepareRoleStates(
	neededRoles: ReadonlySet<AuthenticatedRole>,
	skipSeed: boolean
): Promise<Map<AuthenticatedRole, StorageState>> {
	const states = new Map<AuthenticatedRole, StorageState>();
	const missingRoles: AuthenticatedRole[] = [];

	if (skipSeed) {
		for (const role of neededRoles) {
			const cached = readCachedStorageState(role);
			if (cached) {
				states.set(role, cached);
			} else {
				missingRoles.push(role);
			}
		}
		if (missingRoles.length === 0) {
			return states;
		}
	}

	const [{ setupTestUsers }, { buildStorageState }] = await Promise.all([
		import('../e2e/convex-client'),
		import('../e2e/session')
	]);

	const setupResult = await setupTestUsers();
	const tokenByRole: Record<AuthenticatedRole, string | undefined> = {
		teacher: setupResult?.teacherSessionToken,
		admin: setupResult?.adminSessionToken,
		super: setupResult?.superSessionToken,
		esladmin: setupResult?.eslAdminSessionToken
	};

	const rolesToBuild = skipSeed ? missingRoles : Array.from(neededRoles);
	for (const role of rolesToBuild) {
		const token = tokenByRole[role];
		if (!token) {
			throw new Error(`setupTestUsers() did not return a session token for "${role}".`);
		}
		states.set(role, await buildStorageState(token));
	}

	return states;
}

async function main(): Promise<void> {
	const options = parseBombadilArgs(process.argv.slice(2));
	if (options.help) {
		console.log(formatUsage());
		return;
	}

	const suites = resolveBombadilSuites(options.suites);
	if (
		options.skipSeed &&
		suites.some((s) => s.name === 'esl-games' || s.name === 'esl-classroom')
	) {
		throw new Error(
			'Suites esl-games and esl-classroom require seeded tagged fixtures and cannot run with --skip-seed.'
		);
	}
	const neededRoles = new Set<AuthenticatedRole>();
	for (const suite of suites) {
		if (suite.role !== 'anon') neededRoles.add(suite.role);
	}
	if (!options.skipSeed) {
		neededRoles.add('admin');
	}

	const { clearAuth, cleanupByTag, createHouseEvent, seedAuditLogs, seedBaseline, setAuthToken } =
		await import('../e2e/convex-client');
	const { teardownAllTagged, teardownTestUsers } = await import('../e2e/recovery-client');

	const e2eTag = `bombadil-${Date.now()}`;
	let seededFixtures = false;
	let leaderboardClient: LeaderboardAdminClient | null = null;
	let disabledBoardsToRestore: LeaderboardBoard[] = [];
	const phase2Contexts = new Map<BombadilSuiteName, BombadilSuiteContext>();
	if (suites.some((s) => s.name === 'esl-wizard')) {
		const wizardPath = `/esl/admin/semesters/new/wizard?e2eTag=${encodeURIComponent(e2eTag)}`;
		phase2Contexts.set('esl-wizard', {
			startPath: wizardPath,
			routes: [wizardPath]
		});
	}

	try {
		if (!options.skipSeed) {
			await teardownAllTagged();
			await seedBaseline();
			await teardownTestUsers();
		}

		const roleStates = await prepareRoleStates(neededRoles, options.skipSeed);

		if (!options.skipSeed) {
			const adminState = roleStates.get('admin');
			const adminJwt = adminState?.cookies.find((c) => c.name === CONVEX_JWT_COOKIE_NAME)?.value;
			if (!adminJwt) {
				throw new Error('Missing admin Convex JWT cookie after setupTestUsers().');
			}
			setAuthToken(adminJwt);
			seededFixtures = true;
			const convexUrl = process.env.CONVEX_URL || 'http://127.0.0.1:3210';
			if (suites.some((s) => s.name === 'displays')) {
				const [{ ConvexHttpClient }, { api }] = await Promise.all([
					import('convex/browser'),
					import('../src/convex/_generated/api')
				]);
				const adminClient = new ConvexHttpClient(convexUrl, { auth: adminJwt });
				leaderboardClient = {
					listBoards: async () => {
						const configs = await adminClient.query(api.leaderboards.list, {});
						return configs.map((c) => ({ board: c.board, enabled: c.enabled }));
					},
					setBoardEnabled: async (board, enabled) => {
						await adminClient.mutation(api.leaderboards.update, { board, enabled });
					}
				};
				disabledBoardsToRestore = await ensureLeaderboardsEnabled(leaderboardClient);
			}
			if (suites.some((s) => s.name === 'esl-games' || s.name === 'esl-classroom')) {
				const eslAdminState = roleStates.get('esladmin');
				const eslAdminJwt = eslAdminState?.cookies.find(
					(c) => c.name === CONVEX_JWT_COOKIE_NAME
				)?.value;
				if (!eslAdminJwt) {
					throw new Error('Missing esladmin Convex JWT cookie after setupTestUsers().');
				}
				const [{ ConvexHttpClient }, { api }] = await Promise.all([
					import('convex/browser'),
					import('../src/convex/_generated/api')
				]);
				const eslAdminClient = new ConvexHttpClient(convexUrl, { auth: eslAdminJwt });

				if (suites.some((s) => s.name === 'esl-games')) {
					const { listGameTemplates } = await import('../src/convex/shared/games/registry');
					const { setId } = await eslAdminClient.mutation(api.games.sets.saveSetWithQuestions, {
						title: `Bombadil Fuzz Set ${e2eTag}`,
						description: 'Seeded question set for Bombadil Phase 2 fuzzing',
						visibility: 'shared',
						units: [1, 2],
						tags: ['oxford-discover-3'],
						questions: [
							...Array.from({ length: 8 }, (_, i) => ({
								kind: 'multiple_choice' as const,
								prompt: `MC Question ${i + 1}: pick the correct answer`,
								options: [`Correct ${i + 1}`, `Distractor A${i + 1}`, `Distractor B${i + 1}`],
								correctIndices: [0],
								keepOptionOrder: false
							})),
							...Array.from({ length: 4 }, (_, i) => ({
								kind: 'open_prompt' as const,
								prompt: `Open Prompt ${i + 1}: answer in a full sentence`,
								modelAnswer: `Sample model answer ${i + 1}`
							}))
						],
						e2eTag
					});
					const teams = [
						{ id: 'team-1', name: 'Red Sharks', mascotId: 'blaze', color: '#ef4444' },
						{ id: 'team-2', name: 'Blue Waves', mascotId: 'nova', color: '#3b82f6' },
						{ id: 'team-3', name: 'Green Falcons', mascotId: 'pip', color: '#10b981' },
						{ id: 'team-4', name: 'Gold Lions', mascotId: 'aegis', color: '#f59e0b' }
					];
					const templates = listGameTemplates();
					const sessionIds = await Promise.all(
						templates.map((template) => {
							const config =
								template.defaultConfig.templateId === 'brawl_arena'
									? { ...template.defaultConfig, boardSize: 12 }
									: template.defaultConfig.templateId === 'road_runner'
										? { ...template.defaultConfig, trapLimit: 4 as const, recycleQuestions: true }
										: template.defaultConfig;
							return eslAdminClient.mutation(api.games.sessions.launchSession, {
								title: `Bombadil ${template.name} ${e2eTag}`,
								templateId: template.id,
								sourceSetIds: [setId],
								config,
								teams,
								e2eTag
							});
						})
					);
					const gameRoutes = sessionIds.map((id) => `/esl/games/play/${id}`);
					if (gameRoutes.length === 0) {
						throw new Error('No game templates registered for esl-games Bombadil suite.');
					}
					phase2Contexts.set('esl-games', {
						startPath: gameRoutes[0],
						routes: gameRoutes
					});
				}

				if (suites.some((s) => s.name === 'esl-classroom')) {
					const classroomYear = '2097-2098';
					await eslAdminClient.mutation(api.esl.semesters.create, {
						year: classroomYear,
						term: 'S1',
						startDate: '2097-09-01',
						eslRoomLimit: 'E',
						e2eTag
					});
					const cohort = await eslAdminClient.mutation(api.esl.cohorts.create, {
						year: classroomYear,
						grade: 7,
						level: 'Intermediate',
						classNumber: '1',
						e2eTag
					});
					const classId = cohort.classIds[0];
					if (!classId) {
						throw new Error('Failed to create ESL class for esl-classroom Bombadil suite.');
					}
					await eslAdminClient.mutation(api.esl.classes.setSchedule, {
						classId,
						year: classroomYear,
						meetings: [
							{ day: 'Monday', period: 1 },
							{ day: 'Wednesday', period: 3 },
							{ day: 'Friday', period: 2 }
						]
					});
					const seedStudents = [
						{ englishName: 'Alex Lin', chineseName: '林亞歷', schoolStudentId: '970101' },
						{ englishName: 'Alex Chen', chineseName: '陳亞歷', schoolStudentId: '970102' },
						{ englishName: 'Bella Wu', chineseName: '吳貝拉', schoolStudentId: '970103' },
						{ englishName: 'Caleb Ho', chineseName: '何凱文', schoolStudentId: '970104' },
						{ englishName: 'Dana Tsai', chineseName: '蔡丹娜', schoolStudentId: '970105' },
						{ englishName: 'Ethan Huang', chineseName: '黃伊森', schoolStudentId: '970106' },
						{ englishName: 'Fiona Chang', chineseName: '張菲歐', schoolStudentId: '970107' },
						{ englishName: 'Grace Liu', chineseName: '劉葛蕾', schoolStudentId: '970108' }
					];
					const studentIds = [];
					for (const student of seedStudents) {
						const id = await eslAdminClient.mutation(api.esl.students.create, {
							cohortId: cohort.cohortId,
							englishName: student.englishName,
							chineseName: student.chineseName,
							schoolStudentId: student.schoolStudentId,
							chineseClass: 'J101'
						});
						studentIds.push(id);
					}
					await eslAdminClient.mutation(api.esl.seating.createChart, {
						classId,
						name: 'Bombadil Plan',
						layout: { kind: 'grid', cols: 4, rows: 3, blackboardSide: 'front' },
						seats: studentIds.map((studentId, index) => ({
							seatId: `seat-${index}`,
							studentId,
							x: index % 4,
							y: Math.floor(index / 4)
						})),
						setActive: true,
						e2eTag
					});
					const classroomPath = `/esl/classroom/${classId}`;
					phase2Contexts.set('esl-classroom', {
						startPath: classroomPath,
						routes: [classroomPath]
					});
				}
			}
			await createHouseEvent({
				title: `Bombadil Points ${e2eTag}`,
				startDate: Date.now() - 24 * 60 * 60 * 1000,
				endDate: Date.now() + 24 * 60 * 60 * 1000,
				housePoints: { Heracles: 10, Wukong: 8, Ixbalam: 6, Setna: 4 },
				e2eTag
			});
			const auditResult = await seedAuditLogs(e2eTag);
			if (!auditResult?.success) {
				throw new Error(`Failed to seed audit logs: ${auditResult?.error || 'Unknown error'}`);
			}
		}

		await mkdir(options.outDir, { recursive: true });
		const chromeConfig = detectChromeConfig({
			headed: options.headed,
			envChrome: process.env.CHROME
		});
		const results: SuiteResult[] = [];

		for (const suite of suites) {
			const tracePath = path.join(options.outDir, `${suite.name}.bin`);
			const roleState = suite.role === 'anon' ? undefined : roleStates.get(suite.role);
			const cookies = roleState ? buildRoleCookieHeaders(roleState, options.baseUrl) : [];
			const context = phase2Contexts.get(suite.name);
			const suiteForRun = context?.startPath ? { ...suite, startPath: context.startPath } : suite;
			if (context) {
				cookies.push(formatContextCookieHeader(context));
			}
			const cmdArgs = buildBombadilCommandArgs({
				suite: suiteForRun,
				options,
				cookies,
				tracePath,
				chromeVariant: chromeConfig.variant
			});

			console.log(`\n[bombadil] Running suite "${suite.name}" (${suite.role})...`);
			const start = Date.now();
			const run = spawnSync('bunx', ['bombadil', ...cmdArgs], {
				stdio: 'inherit',
				env: {
					...process.env,
					...(chromeConfig.chromePath ? { CHROME: chromeConfig.chromePath } : {})
				}
			});
			const exitCode = run.status ?? 1;
			const inspectPaths = resolveWrittenTraces(tracePath, options.mode);
			results.push({
				suite: suite.name,
				role: suite.role,
				exitCode,
				tracePath,
				inspectPaths,
				durationMs: Date.now() - start
			});
		}

		console.log(`\n${formatSummary(results)}`);

		if (results.some((r) => r.exitCode === 2)) {
			process.exitCode = 2;
		} else if (results.some((r) => r.exitCode !== 0)) {
			process.exitCode = 1;
		}
	} finally {
		if (seededFixtures) {
			const cleanupErrors: unknown[] = [];
			if (leaderboardClient && disabledBoardsToRestore.length > 0) {
				for (const board of disabledBoardsToRestore) {
					try {
						await leaderboardClient.setBoardEnabled(board, false);
					} catch (error) {
						cleanupErrors.push(error);
					}
				}
			}
			try {
				await cleanupByTag('all', e2eTag);
			} catch (error) {
				cleanupErrors.push(error);
			}
			try {
				await cleanupByTag('auditLogs', e2eTag);
			} catch (error) {
				cleanupErrors.push(error);
			}
			if (cleanupErrors.length > 0) {
				console.warn('[bombadil] Warning during tagged fixture cleanup:', cleanupErrors);
			}
		}
		clearAuth();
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
