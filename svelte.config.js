import fs from 'node:fs';
import path from 'node:path';
import adapter from '@sveltejs/adapter-vercel';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

/**
 * Recursively copy only `.webp` and `.mp3` files without creating empty directories.
 * @param {string} srcDir
 * @param {string} dstDir
 * @returns {number}
 */
function copyPrivateMediaFiles(srcDir, dstDir) {
	let copied = 0;
	for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
		const srcPath = path.join(srcDir, entry.name);
		const dstPath = path.join(dstDir, entry.name);
		if (entry.isDirectory()) {
			copied += copyPrivateMediaFiles(srcPath, dstPath);
		} else if (entry.isFile() && (entry.name.endsWith('.webp') || entry.name.endsWith('.mp3'))) {
			fs.mkdirSync(dstDir, { recursive: true });
			fs.copyFileSync(srcPath, dstPath);
			copied += 1;
		}
	}
	return copied;
}

const vercelAdapter = adapter();

/** @type {import('@sveltejs/kit').Adapter} */
const vercelWithPrivateGameAssets = {
	...vercelAdapter,
	async adapt(builder) {
		await vercelAdapter.adapt(builder);

		const sourceDir = path.resolve('private/games/brawl-arena');
		const routeFuncPath = path.resolve(
			'.vercel/output/functions/api/esl/game-assets/[...path].func'
		);
		const fallbackFuncPath = path.resolve('.vercel/output/functions/![-]/catchall.func');
		const targetFuncDir = fs.existsSync(routeFuncPath)
			? fs.realpathSync(routeFuncPath)
			: fallbackFuncPath;

		if (!fs.existsSync(sourceDir) || !fs.existsSync(targetFuncDir)) {
			throw new Error(
				`Failed to bundle private Brawl Arena assets: missing ${sourceDir} or ${targetFuncDir}`
			);
		}

		const destDir = path.join(targetFuncDir, 'private', 'games', 'brawl-arena');
		const copied = copyPrivateMediaFiles(sourceDir, destDir);
		if (copied === 0) {
			throw new Error(`No private Brawl Arena media assets found in ${sourceDir}`);
		}
		builder.log.minor(`Bundled ${copied} private Brawl Arena assets into serverless function`);
	}
};

/** @type {import('@sveltejs/kit').Config} */
const config = {
	// Consult https://svelte.dev/docs/kit/integrations
	// for more information about preprocessors
	preprocess: vitePreprocess(),

	kit: {
		// adapter-auto only supports some environments, see https://svelte.dev/docs/kit/adapter-auto for a list.
		// If your environment is not supported, or you settled on a specific environment, switch out the adapter.
		// See https://svelte.dev/docs/kit/adapters for more information about adapters.
		adapter: vercelWithPrivateGameAssets,
		alias: {
			$convex: './src/convex',
			$src: './src',
			$static: './static',
			'@/*': './src/lib/*'
		}
	}
};

export default config;
