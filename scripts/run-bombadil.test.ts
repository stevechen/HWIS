import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vite-plus/test';
import {
	ALL_SUITE_NAMES,
	PHASE2_SUITE_NAMES,
	SUITE_CONFIGS,
	buildBombadilCommandArgs,
	buildRoleCookieHeaders,
	ensureLeaderboardsEnabled,
	formatContextCookieHeader,
	formatCookieHeader,
	formatSummary,
	parseBombadilArgs,
	resolveBombadilSuites,
	resolveWrittenTraces
} from './run-bombadil';

describe('run-bombadil helpers', () => {
	describe('parseBombadilArgs', () => {
		it('applies defaults when no arguments are passed', () => {
			const parsed = parseBombadilArgs([], {}, 'darwin');
			expect(parsed.help).toBe(false);
			expect(parsed.suites).toEqual(['all']);
			expect(parsed.mode).toBe('test');
			expect(parsed.timeLimit).toBe('20s');
			expect(parsed.timeLimitRun).toBe('20s');
			expect(parsed.parallelism).toBe(1);
			expect(parsed.headed).toBe(false);
			expect(parsed.noSandbox).toBe(false);
			expect(parsed.noScreenshots).toBe(false);
			expect(parsed.exitOnViolation).toBe(true);
			expect(parsed.instrumentJavascript).toBe('');
			expect(parsed.baseUrl).toBe('http://localhost:5173');
			expect(parsed.skipSeed).toBe(false);
		});

		it('parses repeated and comma-separated flags', () => {
			const parsed = parseBombadilArgs(
				[
					'--suite',
					'displays,anon',
					'--suite',
					'admin',
					'--mode',
					'fuzz',
					'--time-limit',
					'5m',
					'--time-limit-run',
					'30s',
					'--parallelism',
					'2',
					'--headed',
					'--no-screenshots',
					'--no-exit-on-violation',
					'--instrument-javascript',
					'files,inline',
					'--out',
					'/tmp/bombadil',
					'--base-url',
					'http://localhost:5173/',
					'--skip-seed'
				],
				{}
			);
			expect(parsed.suites).toEqual(['displays', 'anon', 'admin']);
			expect(parsed.mode).toBe('fuzz');
			expect(parsed.timeLimit).toBe('5m');
			expect(parsed.timeLimitRun).toBe('30s');
			expect(parsed.parallelism).toBe(2);
			expect(parsed.headed).toBe(true);
			expect(parsed.noScreenshots).toBe(true);
			expect(parsed.exitOnViolation).toBe(false);
			expect(parsed.instrumentJavascript).toBe('files,inline');
			expect(parsed.outDir).toBe('/tmp/bombadil');
			expect(parsed.baseUrl).toBe('http://localhost:5173');
			expect(parsed.skipSeed).toBe(true);
		});

		it('enables --no-sandbox by default only on Linux CI or when explicitly passed', () => {
			expect(parseBombadilArgs([], { CI: 'true' }, 'linux').noSandbox).toBe(true);
			expect(parseBombadilArgs([], { CI: 'true' }, 'darwin').noSandbox).toBe(false);
			expect(parseBombadilArgs(['--no-sandbox'], {}, 'darwin').noSandbox).toBe(true);
		});

		it('rejects invalid mode, parallelism, and unknown flags', () => {
			expect(() => parseBombadilArgs(['--mode', 'invalid'], {})).toThrow(/Invalid mode/);
			expect(() => parseBombadilArgs(['--parallelism', '0'], {})).toThrow(/Invalid parallelism/);
			expect(() => parseBombadilArgs(['--bogus'], {})).toThrow(/Unknown option/);
		});
	});

	describe('resolveBombadilSuites', () => {
		it('expands all, phase2, every, and deduplicates explicit suites', () => {
			expect(resolveBombadilSuites(['all']).map((s) => s.name)).toEqual([...ALL_SUITE_NAMES]);
			expect(resolveBombadilSuites(['phase2']).map((s) => s.name)).toEqual([...PHASE2_SUITE_NAMES]);
			expect(resolveBombadilSuites(['every']).map((s) => s.name)).toEqual([
				...ALL_SUITE_NAMES,
				...PHASE2_SUITE_NAMES
			]);
			expect(
				resolveBombadilSuites(['esl-games', 'esl-classroom', 'esl-wizard']).map((s) => s.name)
			).toEqual(['esl-games', 'esl-classroom', 'esl-wizard']);
			expect(resolveBombadilSuites(['displays', 'admin', 'displays']).map((s) => s.name)).toEqual([
				'displays',
				'admin'
			]);
		});

		it('throws for unknown or empty suite names', () => {
			expect(() => resolveBombadilSuites(['missing'])).toThrow(/Unknown suite/);
			expect(() => resolveBombadilSuites(['   '])).toThrow(/Specify at least one suite/);
		});
	});

	describe('formatCookieHeader', () => {
		const baseCookie = {
			name: 'better-auth.session_token',
			value: 'abc.sig',
			domain: 'localhost',
			path: '/',
			expires: -1,
			httpOnly: true,
			secure: true,
			sameSite: 'Lax' as const
		};

		it('omits Secure on http:// origins', () => {
			const header = formatCookieHeader(baseCookie, 'http://localhost:5173');
			expect(header).toBe('better-auth.session_token=abc.sig; Path=/; HttpOnly');
		});

		it('includes Secure on https:// origins', () => {
			const header = formatCookieHeader(baseCookie, 'https://hwis.vercel.app');
			expect(header).toBe('better-auth.session_token=abc.sig; Path=/; HttpOnly; Secure');
		});
	});

	describe('formatContextCookieHeader', () => {
		it('encodes dynamic Phase 2 context JSON as a path-scoped cookie header', () => {
			const header = formatContextCookieHeader({
				startPath: '/esl/games/play/abc123',
				routes: ['/esl/games/play/abc123', '/esl/games/play/def456']
			});
			expect(header.startsWith('hwis_bombadil_context=')).toBe(true);
			expect(header.endsWith('; Path=/')).toBe(true);
			const encoded = header.slice('hwis_bombadil_context='.length, -'; Path=/'.length);
			expect(JSON.parse(decodeURIComponent(encoded))).toEqual({
				startPath: '/esl/games/play/abc123',
				routes: ['/esl/games/play/abc123', '/esl/games/play/def456']
			});
		});
	});

	describe('buildRoleCookieHeaders', () => {
		it('appends non-HttpOnly hwis_bombadil_token when e2eSessionToken exists in localStorage', () => {
			const headers = buildRoleCookieHeaders(
				{
					cookies: [
						{
							name: 'better-auth.session_token',
							value: 'abc.sig',
							domain: 'localhost',
							path: '/',
							expires: -1,
							httpOnly: true,
							secure: false,
							sameSite: 'Lax'
						}
					],
					origins: [
						{
							origin: 'http://localhost:5173',
							localStorage: [{ name: 'e2eSessionToken', value: 'tok/123+abc' }]
						}
					]
				},
				'http://localhost:5173'
			);
			expect(headers).toEqual([
				'better-auth.session_token=abc.sig; Path=/; HttpOnly',
				'hwis_bombadil_token=tok%2F123%2Babc; Path=/'
			]);
		});

		it('omits hwis_bombadil_token when localStorage has no e2eSessionToken', () => {
			const headers = buildRoleCookieHeaders(
				{
					cookies: [],
					origins: [{ origin: 'http://localhost:5173', localStorage: [] }]
				},
				'http://localhost:5173'
			);
			expect(headers).toEqual([]);
		});
	});

	describe('buildBombadilCommandArgs', () => {
		it('builds test mode args with headless-shell without redundant --headless', () => {
			const options = parseBombadilArgs(['--time-limit', '15s', '--no-screenshots'], {});
			const args = buildBombadilCommandArgs({
				suite: SUITE_CONFIGS.admin,
				options,
				cookies: ['a=1; Path=/'],
				tracePath: '.bombadil-artifacts/test/admin.bin',
				chromeVariant: 'headless-shell'
			});
			expect(args).toEqual([
				'browser',
				'test',
				'--chrome-variant',
				'headless-shell',
				'--time-limit',
				'15s',
				'--exit-on-violation',
				'--no-screenshots',
				'--instrument-javascript=',
				'--cookie',
				'a=1; Path=/',
				'--output-path',
				'.bombadil-artifacts/test/admin.bin',
				'--output-path-overwrite',
				'http://localhost:5173/admin',
				'bombadil/specs/role-admin.ts'
			]);
		});

		it('builds fuzz mode args with --headless when not using headless-shell', () => {
			const options = parseBombadilArgs(
				[
					'--mode',
					'fuzz',
					'--time-limit',
					'5m',
					'--time-limit-run',
					'30s',
					'--parallelism',
					'2',
					'--no-exit-on-violation',
					'--instrument-javascript',
					'files,inline'
				],
				{}
			);
			const args = buildBombadilCommandArgs({
				suite: SUITE_CONFIGS.anon,
				options,
				cookies: [],
				tracePath: '.bombadil-artifacts/test/anon.bin',
				chromeVariant: null
			});
			expect(args).toEqual([
				'browser',
				'fuzz',
				'--headless',
				'--time-limit-fuzz',
				'5m',
				'--time-limit-run',
				'30s',
				'--parallelism',
				'2',
				'--instrument-javascript=files,inline',
				'--output-path',
				'.bombadil-artifacts/test/anon.bin',
				'--output-path-overwrite',
				'http://localhost:5173/login',
				'bombadil/specs/role-anon.ts'
			]);
		});

		it('omits --headless when --headed is passed', () => {
			const options = parseBombadilArgs(['--headed'], {}, 'darwin');
			const args = buildBombadilCommandArgs({
				suite: SUITE_CONFIGS.displays,
				options,
				cookies: [],
				tracePath: '.bombadil-artifacts/test/displays.bin',
				chromeVariant: null
			});
			expect(args).not.toContain('--headless');
			expect(args).not.toContain('--chrome-variant');
			expect(args).not.toContain('--no-sandbox');
		});

		it('includes --no-sandbox when enabled in options', () => {
			const options = parseBombadilArgs(['--no-sandbox'], {}, 'darwin');
			const args = buildBombadilCommandArgs({
				suite: SUITE_CONFIGS.displays,
				options,
				cookies: [],
				tracePath: '.bombadil-artifacts/test/displays.bin',
				chromeVariant: 'headless-shell'
			});
			expect(args).toContain('--no-sandbox');
		});
	});

	describe('SUITE_CONFIGS', () => {
		it('pins the displays suite start path to the default theme', () => {
			expect(SUITE_CONFIGS.displays.startPath).toBe('/leaderboard/houses?theme=default');
		});
	});

	describe('resolveWrittenTraces', () => {
		it('returns the base trace path unchanged in test mode', () => {
			expect(resolveWrittenTraces('/tmp/out/displays.bin', 'test')).toEqual([
				'/tmp/out/displays.bin'
			]);
		});

		it('returns numerically sorted sibling traces in fuzz mode', () => {
			const dir = mkdtempSync(path.join(os.tmpdir(), 'bombadil-traces-'));
			try {
				writeFileSync(path.join(dir, 'displays-10.bin'), '');
				writeFileSync(path.join(dir, 'displays-2.bin'), '');
				writeFileSync(path.join(dir, 'displays-0.bin'), '');
				writeFileSync(path.join(dir, 'displays-notes.bin'), '');
				writeFileSync(path.join(dir, 'admin-0.bin'), '');

				expect(resolveWrittenTraces(path.join(dir, 'displays.bin'), 'fuzz')).toEqual([
					path.join(dir, 'displays-0.bin'),
					path.join(dir, 'displays-2.bin'),
					path.join(dir, 'displays-10.bin')
				]);
			} finally {
				rmSync(dir, { recursive: true, force: true });
			}
		});

		it('falls back to the base path in fuzz mode when no sibling traces exist', () => {
			const dir = mkdtempSync(path.join(os.tmpdir(), 'bombadil-traces-empty-'));
			try {
				const tracePath = path.join(dir, 'displays.bin');
				expect(resolveWrittenTraces(tracePath, 'fuzz')).toEqual([tracePath]);
			} finally {
				rmSync(dir, { recursive: true, force: true });
			}
		});
	});

	describe('ensureLeaderboardsEnabled', () => {
		it('enables only disabled boards and returns those board names', async () => {
			const setBoardEnabled = vi.fn().mockResolvedValue(undefined);
			const restored = await ensureLeaderboardsEnabled({
				listBoards: async () => [
					{ board: 'houses', enabled: false },
					{ board: 'classes', enabled: true }
				],
				setBoardEnabled
			});
			expect(restored).toEqual(['houses']);
			expect(setBoardEnabled).toHaveBeenCalledTimes(1);
			expect(setBoardEnabled).toHaveBeenCalledWith('houses', true);
		});

		it('does not call setBoardEnabled when all boards are already enabled', async () => {
			const setBoardEnabled = vi.fn().mockResolvedValue(undefined);
			const restored = await ensureLeaderboardsEnabled({
				listBoards: async () => [
					{ board: 'houses', enabled: true },
					{ board: 'classes', enabled: true }
				],
				setBoardEnabled
			});
			expect(restored).toEqual([]);
			expect(setBoardEnabled).not.toHaveBeenCalled();
		});
	});

	describe('formatSummary', () => {
		it('formats pass/violation/error rows and prints inspect commands for failures', () => {
			const summary = formatSummary([
				{
					suite: 'displays',
					role: 'admin',
					exitCode: 0,
					tracePath: 'out/displays.bin',
					durationMs: 12300
				},
				{
					suite: 'admin',
					role: 'admin',
					exitCode: 2,
					tracePath: 'out/admin.bin',
					inspectPaths: ['out/admin-0.bin', 'out/admin-1.bin'],
					durationMs: 8400
				},
				{
					suite: 'super',
					role: 'super',
					exitCode: 1,
					tracePath: 'out/super.bin',
					durationMs: 1500
				}
			]);
			expect(summary).toContain('displays | admin | PASS | 0 | 12.3s | out/displays.bin');
			expect(summary).toContain(
				'admin | admin | VIOLATION | 2 | 8.4s | out/admin-0.bin, out/admin-1.bin'
			);
			expect(summary).toContain('super | super | ERROR | 1 | 1.5s | out/super.bin');
			expect(summary).toContain('bunx bombadil browser inspect out/admin-0.bin');
			expect(summary).toContain('bunx bombadil browser inspect out/admin-1.bin');
			expect(summary).toContain('bunx bombadil browser inspect out/super.bin');
			expect(summary).not.toContain('bunx bombadil browser inspect out/admin.bin');
			expect(summary).toContain('Summary: 1/3 suite(s) passed.');
		});
	});
});
