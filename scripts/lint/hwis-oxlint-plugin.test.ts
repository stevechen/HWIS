import { describe, it, expect } from 'vite-plus/test';
import plugin, {
	analyzeCollectCall,
	checkConvexServerImport,
	checkImportBoundary,
	findAnchoredPopoverTwViolations,
	findEqualWidthHeightPairs,
	findMissingScriptLangTs,
	hasQuotaOkAnnotation,
	isForbiddenAnchoredTwToken
} from './hwis-oxlint-plugin.mjs';

describe('hwis-oxlint-plugin helpers', () => {
	describe('checkImportBoundary', () => {
		const root = '/repo';

		it('blocks src/convex from importing $lib, $app, or relative src/lib paths', () => {
			expect(
				checkImportBoundary('src/convex/shared/houses.ts', '$lib/constants/houses', root)
			).toContain('src/convex/shared/');
			expect(checkImportBoundary('src/convex/auth.ts', '$app/environment', root)).toContain(
				'src/convex/shared/'
			);
			expect(checkImportBoundary('src/convex/shared/a.ts', '../../lib/utils', root)).toContain(
				'src/convex/shared/'
			);
			expect(
				checkImportBoundary('src/convex/shared/a.ts', '../../routes/admin/+page.svelte', root)
			).toContain('src/convex/shared/');
			expect(
				checkImportBoundary('src/convex/shared/board_rollups.ts', './houses', root)
			).toBeNull();
		});

		it('blocks client code from importing Convex server modules outside _generated and shared', () => {
			expect(
				checkImportBoundary(
					'src/lib/components/esl/wizard/Step5Panel.svelte',
					'$convex/esl/wizards',
					root
				)
			).toContain('src/convex/shared/');
			expect(
				checkImportBoundary('src/routes/admin/+page.svelte', '$src/convex/students', root)
			).toContain('src/convex/shared/');
			expect(checkImportBoundary('src/lib/foo.ts', '../convex/evaluations', root)).toContain(
				'src/convex/shared/'
			);

			expect(
				checkImportBoundary('src/routes/admin/+page.svelte', '$convex/_generated/api', root)
			).toBeNull();
			expect(checkImportBoundary('src/lib/foo.ts', '$convex/shared/esl_holidays', root)).toBeNull();
			expect(checkImportBoundary('src/lib/foo.ts', 'convex/server', root)).toBeNull();
			expect(checkImportBoundary('src/lib/foo.ts', 'convex/browser', root)).toBeNull();
		});

		it('blocks production src/ files from importing test-only modules', () => {
			expect(
				checkImportBoundary('src/routes/+page.svelte', '$convex/testLifecycle', root)
			).toContain('test-only');
			expect(checkImportBoundary('src/lib/foo.ts', '$lib/e2e-utils', root)).toContain('test-only');
			expect(checkImportBoundary('src/convex/students.ts', './testE2E', root)).toContain(
				'test-only'
			);

			expect(checkImportBoundary('src/convex/auth.ts', './testAuth', root)).toBeNull();
			expect(
				checkImportBoundary('src/routes/esl/games/+page.svelte', '$lib/e2e-tag', root)
			).toBeNull();
			expect(
				checkImportBoundary('src/routes/+layout.svelte', '$lib/e2e/external-session', root)
			).toBeNull();
			expect(
				checkImportBoundary('src/convex/students.test.ts', './testLifecycle', root)
			).toBeNull();
			expect(
				checkImportBoundary('src/convex/testLifecycle.ts', './testData/seed', root)
			).toBeNull();
		});
	});

	describe('findMissingScriptLangTs', () => {
		it('flags script blocks without lang="ts" and ignores comments', () => {
			const bad = `<!-- <script>ignored</script> -->\n<script>\n\tconst x = 1;\n</script>`;
			const violations = findMissingScriptLangTs(bad);
			expect(violations).toHaveLength(1);
			expect(violations[0].line).toBe(2);

			const good = `<script module lang="ts">\n\texport const a = 1;\n</script>\n<script lang="ts">\n\tconst b = 2;\n</script>`;
			expect(findMissingScriptLangTs(good)).toEqual([]);
		});
	});

	describe('findEqualWidthHeightPairs', () => {
		it('flags exact equal w-* and h-* pairs and ignores non-equal/dynamic/responsive pairs', () => {
			const svelte = [
				'<script lang="ts">const a = "h-5 w-5";</script>',
				'<div class="h-5 w-5"></div>',
				'<div class="md:w-8 md:h-8 flex"></div>',
				'<div class="h-4 w-4/5"></div>',
				'<div class="max-h-full w-full"></div>',
				'<div class="h-screen w-screen"></div>',
				'<div class="h-full w-full {cond}"></div>',
				'<div class="size-5"></div>'
			].join('\n');
			const violations = findEqualWidthHeightPairs(svelte);
			expect(violations).toHaveLength(2);
			expect(violations[0].line).toBe(2);
			expect(violations[0].message).toContain('size-5');
			expect(violations[1].line).toBe(3);
			expect(violations[1].message).toContain('md:size-8');
		});
	});

	describe('findAnchoredPopoverTwViolations', () => {
		it('classifies --tw-* border/shadow/ring tokens accurately', () => {
			expect(isForbiddenAnchoredTwToken('border')).toBe(true);
			expect(isForbiddenAnchoredTwToken('border-gray-200')).toBe(true);
			expect(isForbiddenAnchoredTwToken('border-[1px]')).toBe(true);
			expect(isForbiddenAnchoredTwToken('shadow-xl')).toBe(true);
			expect(isForbiddenAnchoredTwToken('dark:ring-2')).toBe(true);
			expect(isForbiddenAnchoredTwToken('[border:1px_solid_var(--border)]')).toBe(false);
			expect(isForbiddenAnchoredTwToken('[box-shadow:0_10px_15px_#0000001a]')).toBe(false);
			expect(isForbiddenAnchoredTwToken('rounded-md')).toBe(false);
		});

		it('flags AnchoredPanel and position-try-fallbacks elements while ignoring unrelated inputs', () => {
			const bad = [
				'<script lang="ts">const ok = true;</script>',
				'<AnchoredPanel class="bg-popover border shadow-md" />',
				'<div class={ok ? "preview border-gray-200" : "preview"}></div>',
				'<input class="border border-input shadow-sm" />',
				'<div style="position-anchor: --foo;" class="ring-1"></div>',
				'<style>',
				'  @supports (anchor-name: --a) {',
				'    .preview { position-try-fallbacks: --above; }',
				'  }',
				'</style>'
			].join('\n');
			const violations = findAnchoredPopoverTwViolations(bad);
			expect(violations.map((v) => `${v.line}:${v.token}`)).toEqual([
				'2:border',
				'2:shadow-md',
				'3:border-gray-200',
				'5:ring-1'
			]);

			const good = [
				'<script lang="ts">const ok = true;</script>',
				'<AnchoredPanel class="bg-popover [border:1px_solid_var(--border)] [box-shadow:0_10px_15px_#0000001a]" />',
				'<div class={ok ? "preview [border:1px_solid_var(--border)]" : "preview [border:1px_solid_red]"}></div>',
				'<style>.preview { position-try-fallbacks: --above; }</style>'
			].join('\n');
			expect(findAnchoredPopoverTwViolations(good)).toEqual([]);
		});
	});

	describe('checkConvexServerImport', () => {
		const root = '/repo';

		it('blocks raw query and mutation imports outside functions.ts and tests', () => {
			expect(
				checkConvexServerImport(
					'src/convex/esl/semesters.ts',
					'../_generated/server',
					'query',
					false,
					root
				)
			).toContain('src/convex/functions');
			expect(
				checkConvexServerImport(
					'src/convex/classes.ts',
					'./_generated/server',
					'mutation',
					false,
					root
				)
			).toContain('src/convex/functions');
		});

		it('allows functions.ts, test files, internal builders, actions, and type-only imports', () => {
			expect(
				checkConvexServerImport(
					'src/convex/functions.ts',
					'./_generated/server',
					'query',
					false,
					root
				)
			).toBeNull();
			expect(
				checkConvexServerImport(
					'src/convex/foo.test.ts',
					'./_generated/server',
					'query',
					false,
					root
				)
			).toBeNull();
			expect(
				checkConvexServerImport(
					'src/convex/classes.ts',
					'./_generated/server',
					'internalMutation',
					false,
					root
				)
			).toBeNull();
			expect(
				checkConvexServerImport(
					'src/convex/esl/holidays.ts',
					'../_generated/server',
					'action',
					false,
					root
				)
			).toBeNull();
			expect(
				checkConvexServerImport('src/convex/classes.ts', './_generated/server', 'query', true, root)
			).toBeNull();
		});
	});

	describe('analyzeCollectCall and hasQuotaOkAnnotation', () => {
		it('detects indexed and unindexed query().collect() chains', () => {
			const unindexed = {
				type: 'CallExpression',
				callee: {
					type: 'MemberExpression',
					computed: false,
					property: { type: 'Identifier', name: 'collect' },
					object: {
						type: 'CallExpression',
						callee: {
							type: 'MemberExpression',
							computed: false,
							property: { type: 'Identifier', name: 'query' },
							object: { type: 'Identifier', name: 'db' }
						},
						arguments: [{ type: 'Literal', value: 'evaluations' }],
						loc: { start: { line: 10 } }
					}
				}
			};
			expect(analyzeCollectCall(unindexed)).toMatchObject({
				isQueryCollect: true,
				tableName: 'evaluations',
				hasWithIndex: false
			});

			const indexed = {
				type: 'CallExpression',
				callee: {
					type: 'MemberExpression',
					computed: false,
					property: { type: 'Identifier', name: 'collect' },
					object: {
						type: 'CallExpression',
						callee: {
							type: 'MemberExpression',
							computed: false,
							property: { type: 'Identifier', name: 'withIndex' },
							object: unindexed.callee.object
						},
						arguments: []
					}
				}
			};
			expect(analyzeCollectCall(indexed)).toMatchObject({
				isQueryCollect: true,
				tableName: 'evaluations',
				hasWithIndex: true
			});

			const nonQuery = {
				type: 'CallExpression',
				callee: {
					type: 'MemberExpression',
					computed: false,
					property: { type: 'Identifier', name: 'collect' },
					object: { type: 'Identifier', name: 'items' }
				}
			};
			expect(analyzeCollectCall(nonQuery).isQueryCollect).toBe(false);
		});

		it('requires a non-empty reason in quota-ok comments within the window', () => {
			const good =
				'// quota-ok: admin-only one-off migration\nconst rows = await ctx.db\n  .query("users")\n  .collect();';
			expect(hasQuotaOkAnnotation(good, 2, 4)).toBe(true);

			const emptyReason = '// quota-ok:   \nconst rows = await ctx.db.query("users").collect();';
			expect(hasQuotaOkAnnotation(emptyReason, 2, 2)).toBe(false);

			const blockOk =
				'/* quota-ok: small bounded table */\nconst rows = await ctx.db.query("classes").collect();';
			expect(hasQuotaOkAnnotation(blockOk, 2, 2)).toBe(true);
		});
	});

	describe('plugin export shape', () => {
		it('exposes all seven hwis rules', () => {
			expect(plugin.meta?.name).toBe('hwis');
			expect(Object.keys(plugin.rules).sort()).toEqual([
				'import-boundaries',
				'no-anchored-popover-tw-vars',
				'no-raw-convex-functions',
				'no-test-sleep',
				'no-unbounded-collect',
				'prefer-size-utility',
				'require-script-lang-ts'
			]);
		});
	});
});
