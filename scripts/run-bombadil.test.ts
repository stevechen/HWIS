import { describe, expect, it } from 'vite-plus/test';
import {
	ALL_SUITE_NAMES,
	SUITE_CONFIGS,
	buildBombadilCommandArgs,
	buildRoleCookieHeaders,
	formatCookieHeader,
	formatSummary,
	parseBombadilArgs,
	resolveBombadilSuites
} from './run-bombadil';

describe('run-bombadil helpers', () => {
	describe('parseBombadilArgs', () => {
		it('applies defaults when no arguments are passed', () => {
			const parsed = parseBombadilArgs([], {});
			expect(parsed.help).toBe(false);
			expect(parsed.suites).toEqual(['all']);
			expect(parsed.mode).toBe('test');
			expect(parsed.timeLimit).toBe('20s');
			expect(parsed.timeLimitRun).toBe('20s');
			expect(parsed.parallelism).toBe(1);
			expect(parsed.headed).toBe(false);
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

		it('rejects invalid mode, parallelism, and unknown flags', () => {
			expect(() => parseBombadilArgs(['--mode', 'invalid'], {})).toThrow(/Invalid mode/);
			expect(() => parseBombadilArgs(['--parallelism', '0'], {})).toThrow(/Invalid parallelism/);
			expect(() => parseBombadilArgs(['--bogus'], {})).toThrow(/Unknown option/);
		});
	});

	describe('resolveBombadilSuites', () => {
		it('expands all and deduplicates explicit suites', () => {
			expect(resolveBombadilSuites(['all']).map((s) => s.name)).toEqual([...ALL_SUITE_NAMES]);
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
			const options = parseBombadilArgs(['--headed'], {});
			const args = buildBombadilCommandArgs({
				suite: SUITE_CONFIGS.displays,
				options,
				cookies: [],
				tracePath: '.bombadil-artifacts/test/displays.bin',
				chromeVariant: null
			});
			expect(args).not.toContain('--headless');
			expect(args).not.toContain('--chrome-variant');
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
			expect(summary).toContain('admin | admin | VIOLATION | 2 | 8.4s | out/admin.bin');
			expect(summary).toContain('super | super | ERROR | 1 | 1.5s | out/super.bin');
			expect(summary).toContain('bunx bombadil browser inspect out/admin.bin');
			expect(summary).toContain('bunx bombadil browser inspect out/super.bin');
			expect(summary).toContain('Summary: 1/3 suite(s) passed.');
		});
	});
});
