import { readFileSync } from 'node:fs';
import path from 'node:path';
import { definePlugin, defineRule } from 'vite-plus/lint/plugins';

const SIZE_VALUE_RE = /^(?:\d+(?:\.\d+)?|\d+\/\d+|px|full|auto|min|max|fit|\[.+\])$/;
const TEST_ONLY_MODULE_RE =
	/(?:^|\/)(?:testLifecycle|testE2E|testSetup|testData)(?:\.[cm]?[jt]s|\/|$)/;
const ALLOWED_TEST_IMPL_FILE_RE =
	/^(?:src\/convex\/test[^/]*\.ts|src\/convex\/dataFactory\.ts|src\/lib\/e2e-utils\.ts)$/;
const FORBIDDEN_ANCHORED_TW_RE = /^(?:border|shadow|ring)(?:$|-)/;

/** @param {string} filePath */
function toPosix(filePath) {
	return filePath.replace(/\\/g, '/');
}

/**
 * @param {string} filename
 * @param {string} [repoRoot]
 */
export function normalizeRepoRelativePath(filename, repoRoot = process.cwd()) {
	return toPosix(path.relative(path.resolve(repoRoot), path.resolve(filename)));
}

/** @param {string} relPath */
function isTestFile(relPath) {
	return /\.(?:test|spec)\.[cm]?[jt]s$/.test(relPath);
}

/**
 * @param {string} relFile
 * @param {string} specifier
 * @param {string} repoRoot
 */
function resolveRelativeTarget(relFile, specifier, repoRoot) {
	const baseDir = path.dirname(path.resolve(repoRoot, relFile));
	const resolved = path.resolve(baseDir, specifier);
	return toPosix(path.relative(path.resolve(repoRoot), resolved));
}

/**
 * @param {string} repoRelFile
 * @param {string} specifier
 * @param {string} [repoRoot]
 * @returns {string | null}
 */
export function checkImportBoundary(repoRelFile, specifier, repoRoot = process.cwd()) {
	if (!repoRelFile || !specifier || isTestFile(repoRelFile)) return null;
	const relFile = toPosix(repoRelFile);

	// 1. Convex backend must never import frontend ($lib, $app, routes)
	if (relFile.startsWith('src/convex/')) {
		if (
			specifier === '$lib' ||
			specifier.startsWith('$lib/') ||
			specifier === '$app' ||
			specifier.startsWith('$app/') ||
			specifier === '$src/lib' ||
			specifier.startsWith('$src/lib/') ||
			specifier === '$src/routes' ||
			specifier.startsWith('$src/routes/')
		) {
			return `Convex file "${relFile}" must not import "${specifier}". Move shared constants/types into src/convex/shared/ and import them from both sides.`;
		}
		if (specifier.startsWith('.')) {
			const target = resolveRelativeTarget(relFile, specifier, repoRoot);
			if (
				target === 'src/lib' ||
				target.startsWith('src/lib/') ||
				target === 'src/routes' ||
				target.startsWith('src/routes/')
			) {
				return `Convex file "${relFile}" must not import "${specifier}" (resolves to "${target}"). Move shared constants/types into src/convex/shared/.`;
			}
		}
	}

	// 2. Non-test src/ files must not import test-only lifecycle/e2e helpers
	if (relFile.startsWith('src/') && !ALLOWED_TEST_IMPL_FILE_RE.test(relFile)) {
		if (TEST_ONLY_MODULE_RE.test(specifier)) {
			return `Production file "${relFile}" must not import test-only module "${specifier}".`;
		}
		if (
			specifier === '$lib/e2e-utils' ||
			specifier.startsWith('$lib/e2e-utils.') ||
			specifier === '$src/lib/e2e-utils' ||
			specifier.startsWith('$src/lib/e2e-utils.')
		) {
			return `Production file "${relFile}" must not import test-only module "${specifier}".`;
		}
		if (specifier.startsWith('.')) {
			const target = resolveRelativeTarget(relFile, specifier, repoRoot);
			if (
				TEST_ONLY_MODULE_RE.test(target) ||
				target === 'src/lib/e2e-utils' ||
				/^src\/lib\/e2e-utils\.[cm]?[jt]s$/.test(target)
			) {
				return `Production file "${relFile}" must not import test-only module "${specifier}" (resolves to "${target}").`;
			}
		}
	}

	// 3. Frontend (routes/lib) may only import $convex/_generated/* or $convex/shared/*
	if (relFile.startsWith('src/routes/') || relFile.startsWith('src/lib/')) {
		let convexSubpath = null;
		if (specifier.startsWith('$convex/')) {
			convexSubpath = specifier.slice('$convex/'.length);
		} else if (specifier.startsWith('$src/convex/')) {
			convexSubpath = specifier.slice('$src/convex/'.length);
		} else if (specifier.startsWith('.')) {
			const target = resolveRelativeTarget(relFile, specifier, repoRoot);
			if (target === 'src/convex' || target.startsWith('src/convex/')) {
				convexSubpath = target.slice('src/convex/'.length);
			}
		}
		if (
			convexSubpath !== null &&
			convexSubpath !== '_generated' &&
			!convexSubpath.startsWith('_generated/') &&
			convexSubpath !== 'shared' &&
			!convexSubpath.startsWith('shared/')
		) {
			return `Client file "${relFile}" must not import Convex server module "${specifier}". Move shared types/constants to src/convex/shared/ or use $convex/_generated/*.`;
		}
	}

	return null;
}

/**
 * @param {string} text
 * @param {RegExp} regex
 */
function maskKeepingNewlines(text, regex) {
	return text.replace(regex, (/** @type {string} */ match) => match.replace(/[^\n]/g, ' '));
}

/**
 * @param {string} text
 * @param {number} offset
 */
function lineOfOffset(text, offset) {
	let line = 1;
	for (let i = 0; i < offset; i++) {
		if (text.charCodeAt(i) === 10) line++;
	}
	return line;
}

/**
 * @param {string} rawText
 * @param {string} scriptText
 */
function shouldCheckFullSvelteFile(rawText, scriptText) {
	const firstScriptMatch = rawText.match(/<script\b[^>]*>([\s\S]*?)<\/script>/i);
	if (!firstScriptMatch) return false;
	return scriptText === firstScriptMatch[1] || scriptText.trim() === firstScriptMatch[1].trim();
}

/** @param {string} token */
export function splitVariantPrefix(token) {
	let depth = 0;
	let lastColon = -1;
	for (let i = 0; i < token.length; i++) {
		const ch = token[i];
		if (ch === '[') depth++;
		else if (ch === ']' && depth > 0) depth--;
		else if (ch === ':' && depth === 0) lastColon = i;
	}
	if (lastColon === -1) return { prefix: '', utility: token };
	return { prefix: token.slice(0, lastColon + 1), utility: token.slice(lastColon + 1) };
}

/** @param {string} rawSvelte */
export function findMissingScriptLangTs(rawSvelte) {
	const masked = maskKeepingNewlines(rawSvelte, /<!--[\s\S]*?-->/g);
	const violations = [];
	const scriptRe = /<script\b([^>]*)>/gi;
	let match;
	while ((match = scriptRe.exec(masked)) !== null) {
		const attrs = match[1] ?? '';
		if (!/\blang\s*=\s*(?:"ts"|'ts')/i.test(attrs)) {
			violations.push({
				line: lineOfOffset(masked, match.index),
				message: `L${lineOfOffset(masked, match.index)}: <script> tag in .svelte component must specify lang="ts".`
			});
		}
	}
	return violations;
}

/** @param {string} rawSvelte */
export function findEqualWidthHeightPairs(rawSvelte) {
	let masked = maskKeepingNewlines(rawSvelte, /<!--[\s\S]*?-->/g);
	masked = maskKeepingNewlines(masked, /<script\b[^>]*>[\s\S]*?<\/script>/gi);
	masked = maskKeepingNewlines(masked, /<style\b[^>]*>[\s\S]*?<\/style>/gi);

	const violations = [];
	const classRe = /\bclass\s*=\s*(?:"([^"{}]*)"|'([^'{}]*)')/g;
	let match;
	while ((match = classRe.exec(masked)) !== null) {
		const classValue = match[1] ?? match[2] ?? '';
		const tokens = classValue.split(/\s+/).filter(Boolean);
		const widths = new Map();
		const heights = new Map();
		for (const token of tokens) {
			const { prefix, utility } = splitVariantPrefix(token);
			if (utility.startsWith('w-')) {
				const value = utility.slice(2);
				if (SIZE_VALUE_RE.test(value)) {
					widths.set(`${prefix}\0${value}`, { prefix, value, token });
				}
			} else if (utility.startsWith('h-')) {
				const value = utility.slice(2);
				if (SIZE_VALUE_RE.test(value)) {
					heights.set(`${prefix}\0${value}`, { prefix, value, token });
				}
			}
		}
		for (const [key, wInfo] of widths.entries()) {
			const hInfo = heights.get(key);
			if (!hInfo) continue;
			const line = lineOfOffset(masked, match.index);
			const replacement = `${wInfo.prefix}size-${wInfo.value}`;
			violations.push({
				line,
				message: `L${line}: Use "${replacement}" instead of equal "${wInfo.token}" and "${hInfo.token}".`
			});
		}
	}
	return violations;
}

/**
 * @param {string} expr
 * @returns {string[]}
 */
function extractStringLiterals(expr) {
	const literals = [];
	let i = 0;
	while (i < expr.length) {
		const ch = expr[i];
		if (ch === "'" || ch === '"') {
			let j = i + 1;
			let buf = '';
			while (j < expr.length) {
				if (expr[j] === '\\' && j + 1 < expr.length) {
					buf += expr[j + 1];
					j += 2;
					continue;
				}
				if (expr[j] === ch) break;
				buf += expr[j];
				j++;
			}
			literals.push(buf);
			i = j + 1;
			continue;
		}
		if (ch === '`') {
			let j = i + 1;
			let buf = '';
			while (j < expr.length && expr[j] !== '`') {
				if (expr[j] === '\\' && j + 1 < expr.length) {
					buf += expr[j + 1];
					j += 2;
					continue;
				}
				if (expr[j] === '$' && expr[j + 1] === '{') {
					if (buf) literals.push(buf);
					buf = '';
					j += 2;
					let braceDepth = 1;
					const subStart = j;
					while (j < expr.length && braceDepth > 0) {
						if (expr[j] === '{') braceDepth++;
						else if (expr[j] === '}') braceDepth--;
						if (braceDepth > 0) j++;
					}
					literals.push(...extractStringLiterals(expr.slice(subStart, j)));
					j++;
					continue;
				}
				buf += expr[j];
				j++;
			}
			if (buf) literals.push(buf);
			i = j + 1;
			continue;
		}
		i++;
	}
	return literals;
}

/**
 * @param {string} attrs
 * @param {string} attrName
 */
function extractAttrRawValue(attrs, attrName) {
	const re = new RegExp(`(?:^|\\s)${attrName}\\s*=\\s*`);
	const match = re.exec(attrs);
	if (!match) return null;
	let i = match.index + match[0].length;
	const ch = attrs[i];
	if (ch === '"' || ch === "'") {
		let j = i + 1;
		while (j < attrs.length) {
			if (attrs[j] === '\\' && j + 1 < attrs.length) {
				j += 2;
				continue;
			}
			if (attrs[j] === ch) break;
			j++;
		}
		return { raw: attrs.slice(i + 1, j), isExpression: false };
	}
	if (ch === '{') {
		let depth = 1;
		let j = i + 1;
		let quote = null;
		while (j < attrs.length && depth > 0) {
			const c = attrs[j];
			if (quote) {
				if (c === '\\') {
					j += 2;
					continue;
				}
				if (c === quote) quote = null;
			} else if (c === '"' || c === "'" || c === '`') {
				quote = c;
			} else if (c === '{') {
				depth++;
			} else if (c === '}') {
				depth--;
			}
			if (depth > 0) j++;
		}
		return { raw: attrs.slice(i + 1, j), isExpression: true };
	}
	return null;
}

/**
 * @param {string} attrs
 * @returns {string[]}
 */
function extractClassStringsFromAttrs(attrs) {
	const value = extractAttrRawValue(attrs, 'class');
	if (!value) return [];
	if (!value.isExpression) {
		// Static attribute may still contain Svelte {expr} interpolations inside quotes
		if (!value.raw.includes('{')) return [value.raw];
		const parts = [];
		let i = 0;
		let buf = '';
		while (i < value.raw.length) {
			if (value.raw[i] === '{') {
				if (buf) parts.push(buf);
				buf = '';
				let depth = 1;
				i++;
				const start = i;
				while (i < value.raw.length && depth > 0) {
					if (value.raw[i] === '{') depth++;
					else if (value.raw[i] === '}') depth--;
					if (depth > 0) i++;
				}
				parts.push(...extractStringLiterals(value.raw.slice(start, i)));
				i++;
				continue;
			}
			buf += value.raw[i];
			i++;
		}
		if (buf) parts.push(buf);
		return parts;
	}
	return extractStringLiterals(value.raw);
}

/** @param {string} markup */
function scanOpeningTags(markup) {
	const tags = [];
	let i = 0;
	while (i < markup.length) {
		const idx = markup.indexOf('<', i);
		if (idx === -1) break;
		const next = markup[idx + 1];
		if (!next || !/[A-Za-z]/.test(next)) {
			i = idx + 1;
			continue;
		}
		let j = idx + 1;
		while (j < markup.length && /[A-Za-z0-9_.:-]/.test(markup[j])) j++;
		const name = markup.slice(idx + 1, j);
		const attrStart = j;
		let quote = null;
		let braceDepth = 0;
		while (j < markup.length) {
			const c = markup[j];
			if (quote) {
				if (c === '\\') {
					j += 2;
					continue;
				}
				if (c === quote) quote = null;
			} else if (c === '"' || c === "'" || c === '`') {
				quote = c;
			} else if (c === '{') {
				braceDepth++;
			} else if (c === '}' && braceDepth > 0) {
				braceDepth--;
			} else if (c === '>' && braceDepth === 0) {
				break;
			}
			j++;
		}
		let attrs = markup.slice(attrStart, j);
		if (attrs.endsWith('/')) attrs = attrs.slice(0, -1);
		tags.push({ name, attrs, offset: idx });
		i = j + 1;
	}
	return tags;
}

/** @param {string} token */
export function isForbiddenAnchoredTwToken(token) {
	const { utility: rawUtility } = splitVariantPrefix(token);
	const utility = rawUtility.startsWith('!') ? rawUtility.slice(1) : rawUtility;
	if (!utility || utility.startsWith('[')) return false;
	return FORBIDDEN_ANCHORED_TW_RE.test(utility);
}

/** @param {string} rawSvelte */
function extractPositionTryClassNames(rawSvelte) {
	const classNames = new Set();
	const styleRe = /<style\b[^>]*>([\s\S]*?)<\/style>/gi;
	let styleMatch;
	while ((styleMatch = styleRe.exec(rawSvelte)) !== null) {
		const css = styleMatch[1] ?? '';
		if (!css.includes('position-try-fallbacks')) continue;
		const ruleRe = /([^{}]+)\{([^{}]*position-try-fallbacks[^{}]*)\}/g;
		let ruleMatch;
		while ((ruleMatch = ruleRe.exec(css)) !== null) {
			const selector = ruleMatch[1] ?? '';
			const classRe = /\.([A-Za-z_-][A-Za-z0-9_-]*)/g;
			let cm;
			while ((cm = classRe.exec(selector)) !== null) {
				classNames.add(cm[1]);
			}
		}
	}
	return classNames;
}

/** @param {string} rawSvelte */
export function findAnchoredPopoverTwViolations(rawSvelte) {
	const noComments = maskKeepingNewlines(rawSvelte, /<!--[\s\S]*?-->/g);
	const anchoredClasses = extractPositionTryClassNames(noComments);

	let markup = maskKeepingNewlines(noComments, /<script\b[^>]*>[\s\S]*?<\/script>/gi);
	markup = maskKeepingNewlines(markup, /<style\b[^>]*>[\s\S]*?<\/style>/gi);

	const violations = [];
	for (const tag of scanOpeningTags(markup)) {
		const classChunks = extractClassStringsFromAttrs(tag.attrs);
		const classTokens = classChunks.flatMap((chunk) => chunk.split(/\s+/).filter(Boolean));
		const styleAttr = extractAttrRawValue(tag.attrs, 'style');
		const hasInlineAnchor = styleAttr ? /position-anchor\s*:/.test(styleAttr.raw) : false;
		const matchesAnchoredClass =
			anchoredClasses.size > 0 && classTokens.some((tok) => anchoredClasses.has(tok));
		if (tag.name !== 'AnchoredPanel' && !hasInlineAnchor && !matchesAnchoredClass) {
			continue;
		}
		for (const token of classTokens) {
			if (isForbiddenAnchoredTwToken(token)) {
				const line = lineOfOffset(markup, tag.offset);
				violations.push({
					line,
					token,
					message: `L${line}: Anchored popover utility "${token}" uses @property-registered --tw-* vars that WebKit drops during @position-try (ADR-0031). Use arbitrary properties like [border:1px_solid_var(--border)] and [box-shadow:...].`
				});
			}
		}
	}
	return violations;
}

/**
 * @param {unknown} node
 * @returns {{ type: 'Literal'; value: string } | null}
 */
function getModuleSourceNode(node) {
	if (typeof node !== 'object' || node === null) return null;
	const candidate =
		/** @type {{ source?: { type?: string; value?: unknown }; argument?: { type?: string; literal?: { type?: string; value?: unknown } } }} */ (
			node
		);
	if (candidate.source?.type === 'Literal' && typeof candidate.source.value === 'string') {
		return /** @type {{ type: 'Literal'; value: string }} */ (candidate.source);
	}
	if (
		candidate.argument?.type === 'TSLiteralType' &&
		candidate.argument.literal?.type === 'Literal' &&
		typeof candidate.argument.literal.value === 'string'
	) {
		return /** @type {{ type: 'Literal'; value: string }} */ (candidate.argument.literal);
	}
	return null;
}

/**
 * @param {import('vite-plus/lint/plugins').Context} context
 * @param {import('vite-plus/lint/plugins').ESTree.Program} node
 * @param {(rawSvelte: string) => { line: number; message: string }[]} finder
 */
function checkRawSvelteFile(context, node, finder) {
	if (!context.filename || !context.filename.endsWith('.svelte')) return;
	let raw;
	try {
		raw = readFileSync(context.filename, 'utf8');
	} catch {
		return;
	}
	if (!shouldCheckFullSvelteFile(raw, context.sourceCode.getText())) return;
	for (const violation of finder(raw)) {
		context.report({
			node,
			message: violation.message
		});
	}
}

const importBoundariesRule = defineRule({
	meta: {
		type: 'problem',
		docs: {
			description:
				'Enforce import boundaries between src/convex, client code (src/routes, src/lib), and test-only helpers.'
		}
	},
	create(context) {
		const relFile = normalizeRepoRelativePath(context.filename);
		/** @param {unknown} node */
		function checkNode(node) {
			const sourceNode = getModuleSourceNode(node);
			if (!sourceNode) return;
			const error = checkImportBoundary(relFile, sourceNode.value);
			if (error) {
				context.report({
					node: /** @type {import('vite-plus/lint/plugins').ESTree.Node} */ (
						/** @type {unknown} */ (sourceNode)
					),
					message: error
				});
			}
		}
		return {
			ImportDeclaration: checkNode,
			ExportNamedDeclaration: checkNode,
			ExportAllDeclaration: checkNode,
			ImportExpression: checkNode,
			TSImportType: checkNode
		};
	}
});

const requireScriptLangTsRule = defineRule({
	meta: {
		type: 'problem',
		docs: {
			description: 'Require lang="ts" on every <script> block in .svelte files.'
		}
	},
	create(context) {
		return {
			Program(node) {
				checkRawSvelteFile(context, node, findMissingScriptLangTs);
			}
		};
	}
});

const preferSizeUtilityRule = defineRule({
	meta: {
		type: 'suggestion',
		docs: {
			description: 'Prefer Tailwind size-* over equal w-* and h-* utility pairs.'
		}
	},
	create(context) {
		return {
			Program(node) {
				checkRawSvelteFile(context, node, findEqualWidthHeightPairs);
			}
		};
	}
});

const noAnchoredPopoverTwVarsRule = defineRule({
	meta: {
		type: 'problem',
		docs: {
			description:
				'Disallow border/shadow/ring utilities relying on --tw-* variables on anchored popovers (ADR-0031).'
		}
	},
	create(context) {
		return {
			Program(node) {
				checkRawSvelteFile(context, node, findAnchoredPopoverTwViolations);
			}
		};
	}
});

const SLEEP_MESSAGE =
	'Avoid waitForTimeout/setTimeout sleeps in tests. Use expect.element, vi.waitFor, expect.poll, flushSync + tick, vi.useFakeTimers(), or an explicit deferred barrier instead.';

const HIGH_VOLUME_TABLES = new Set(['evaluations', 'audit_logs']);
const QUOTA_OK_LINE_RE = /\/\/[^\S\r\n]*quota-ok[^\S\r\n]*:[^\S\r\n]*\S+/i;
const QUOTA_OK_BLOCK_RE = /\/\*[\s\S]*?quota-ok[^\S\r\n]*:[^\S\r\n]*(?!\*\/)\S+[\s\S]*?\*\//i;

/**
 * @param {string} repoRelFile
 * @param {string} specifier
 * @param {string} importedName
 * @param {boolean} isTypeOnly
 * @param {string} [repoRoot]
 * @returns {string | null}
 */
export function checkConvexServerImport(
	repoRelFile,
	specifier,
	importedName,
	isTypeOnly,
	repoRoot = process.cwd()
) {
	if (!repoRelFile || !specifier || isTypeOnly || isTestFile(repoRelFile)) return null;
	const relFile = toPosix(repoRelFile);
	if (
		!relFile.startsWith('src/convex/') ||
		relFile === 'src/convex/functions.ts' ||
		relFile.startsWith('src/convex/_generated/')
	) {
		return null;
	}
	if (!specifier.startsWith('.')) return null;
	const target = resolveRelativeTarget(relFile, specifier, repoRoot);
	if (
		target !== 'src/convex/_generated/server' &&
		target !== 'src/convex/_generated/server.ts' &&
		target !== 'src/convex/_generated/server.js'
	) {
		return null;
	}
	if (importedName === 'query' || importedName === 'mutation') {
		return `Convex file "${relFile}" must not import raw "${importedName}" from "${specifier}". Use a typed wrapper from src/convex/functions (e.g., eslStaffQuery, sensitiveAdminMutation, publicQuery) or src/convex/games/_auth (gameQuery/gameMutation).`;
	}
	return null;
}

/**
 * @param {unknown} node
 * @returns {{
 *   isQueryCollect: boolean;
 *   tableName: string | null;
 *   hasWithIndex: boolean;
 *   rootNode: { loc?: { start?: { line?: number } } } | null;
 * }}
 */
export function analyzeCollectCall(node) {
	const empty = { isQueryCollect: false, tableName: null, hasWithIndex: false, rootNode: null };
	if (typeof node !== 'object' || node === null) return empty;
	const call = /** @type {{ type?: string; callee?: unknown }} */ (node);
	if (call.type !== 'CallExpression') return empty;
	const callee =
		/** @type {{ type?: string; computed?: boolean; property?: { type?: string; name?: string }; object?: unknown } | undefined} */ (
			call.callee
		);
	if (
		!callee ||
		callee.type !== 'MemberExpression' ||
		callee.computed ||
		callee.property?.type !== 'Identifier' ||
		callee.property.name !== 'collect'
	) {
		return empty;
	}

	let hasWithIndex = false;
	let cur = callee.object;
	while (typeof cur === 'object' && cur !== null) {
		const curCall =
			/** @type {{ type?: string; callee?: { type?: string; computed?: boolean; property?: { type?: string; name?: string }; object?: unknown }; arguments?: Array<{ type?: string; value?: unknown }>; loc?: { start?: { line?: number } } }} */ (
				cur
			);
		if (curCall.type !== 'CallExpression' || !curCall.callee) break;
		if (
			curCall.callee.type !== 'MemberExpression' ||
			curCall.callee.computed ||
			curCall.callee.property?.type !== 'Identifier'
		) {
			break;
		}
		const method = curCall.callee.property.name;
		if (method === 'withIndex' || method === 'withSearchIndex') {
			hasWithIndex = true;
		} else if (method === 'query') {
			const firstArg = curCall.arguments?.[0];
			const tableName =
				firstArg && firstArg.type === 'Literal' && typeof firstArg.value === 'string'
					? firstArg.value
					: null;
			return {
				isQueryCollect: true,
				tableName,
				hasWithIndex,
				rootNode: curCall
			};
		}
		cur = curCall.callee.object;
	}
	return empty;
}

/**
 * @param {string} sourceText
 * @param {number} startLine
 * @param {number} endLine
 * @returns {boolean}
 */
export function hasQuotaOkAnnotation(sourceText, startLine, endLine) {
	const lines = sourceText.split(/\r?\n/);
	const from = Math.max(0, startLine - 4);
	const to = Math.min(lines.length, Math.max(endLine, startLine));
	const windowText = lines.slice(from, to).join('\n');
	return QUOTA_OK_LINE_RE.test(windowText) || QUOTA_OK_BLOCK_RE.test(windowText);
}

const noRawConvexFunctionsRule = defineRule({
	meta: {
		type: 'problem',
		docs: {
			description:
				'Disallow importing raw query/mutation from _generated/server outside src/convex/functions.ts.'
		}
	},
	create(context) {
		const relFile = normalizeRepoRelativePath(context.filename);
		return {
			ImportDeclaration(node) {
				if (node.importKind === 'type') return;
				const source = node.source?.value;
				if (typeof source !== 'string') return;
				for (const spec of node.specifiers ?? []) {
					if (spec.type !== 'ImportSpecifier') continue;
					const importedName =
						spec.imported?.type === 'Identifier'
							? spec.imported.name
							: String(spec.imported?.value ?? '');
					const isTypeOnly = spec.importKind === 'type';
					const error = checkConvexServerImport(relFile, source, importedName, isTypeOnly);
					if (error) {
						context.report({
							node: /** @type {import('vite-plus/lint/plugins').ESTree.Node} */ (spec),
							message: error
						});
					}
				}
			}
		};
	}
});

const noUnboundedCollectRule = defineRule({
	meta: {
		type: 'problem',
		docs: {
			description:
				'Enforce ADR-0021 by banning unbounded .collect() in publicQuery/publicMutation, on high-volume tables, or without an index.'
		}
	},
	create(context) {
		let publicDepth = 0;
		/** @param {import('vite-plus/lint/plugins').ESTree.CallExpression} node */
		function isPublicWrapperCall(node) {
			return (
				node.callee?.type === 'Identifier' &&
				(node.callee.name === 'publicQuery' || node.callee.name === 'publicMutation')
			);
		}
		return {
			CallExpression(node) {
				if (isPublicWrapperCall(node)) {
					publicDepth++;
				}
				const info = analyzeCollectCall(node);
				if (!info.isQueryCollect) return;
				const startLine = info.rootNode?.loc?.start?.line ?? node.loc?.start?.line ?? 1;
				const endLine = node.loc?.end?.line ?? startLine;
				if (hasQuotaOkAnnotation(context.sourceCode.getText(), startLine, endLine)) return;

				const inPublic = publicDepth > 0;
				const isHighVolume = info.tableName !== null && HIGH_VOLUME_TABLES.has(info.tableName);
				const isUnindexed = !info.hasWithIndex;
				if (!inPublic && !isHighVolume && !isUnindexed) return;

				const reasons = [];
				if (inPublic) reasons.push('inside publicQuery/publicMutation');
				if (isHighVolume) reasons.push(`on high-volume table "${info.tableName}"`);
				if (isUnindexed) reasons.push('without .withIndex()/.withSearchIndex()');
				context.report({
					node,
					message: `Unbounded .collect() ${reasons.join(' and ')} violates ADR-0021. Prefer .take(N) under an index, .paginate(), or add "// quota-ok: <reason>" directly above the query.`
				});
			},
			'CallExpression:exit'(node) {
				if (isPublicWrapperCall(node)) {
					publicDepth--;
				}
			}
		};
	}
});

const noTestSleepRule = defineRule({
	meta: {
		type: 'problem',
		docs: {
			description: 'Disallow arbitrary waitForTimeout and setTimeout sleeps in test files.'
		}
	},
	create(context) {
		return {
			CallExpression(node) {
				const callee = node.callee;
				if (!callee) return;
				if (callee.type === 'Identifier' && callee.name === 'setTimeout') {
					context.report({ node, message: SLEEP_MESSAGE });
					return;
				}
				if (
					callee.type === 'MemberExpression' &&
					!callee.computed &&
					callee.property?.type === 'Identifier'
				) {
					if (callee.property.name === 'waitForTimeout') {
						context.report({ node, message: SLEEP_MESSAGE });
						return;
					}
					if (
						callee.property.name === 'setTimeout' &&
						callee.object?.type === 'Identifier' &&
						(callee.object.name === 'window' ||
							callee.object.name === 'globalThis' ||
							callee.object.name === 'self')
					) {
						context.report({ node, message: SLEEP_MESSAGE });
					}
				}
			}
		};
	}
});

const plugin = definePlugin({
	meta: { name: 'hwis' },
	rules: {
		'import-boundaries': importBoundariesRule,
		'require-script-lang-ts': requireScriptLangTsRule,
		'prefer-size-utility': preferSizeUtilityRule,
		'no-anchored-popover-tw-vars': noAnchoredPopoverTwVarsRule,
		'no-test-sleep': noTestSleepRule,
		'no-raw-convex-functions': noRawConvexFunctionsRule,
		'no-unbounded-collect': noUnboundedCollectRule
	}
});

export default plugin;
