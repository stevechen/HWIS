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
function copyFilesByExtension(srcDir, dstDir, extensions) {
	let copied = 0;
	for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
		const srcPath = path.join(srcDir, entry.name);
		const dstPath = path.join(dstDir, entry.name);
		if (entry.isDirectory()) {
			copied += copyFilesByExtension(srcPath, dstPath, extensions);
		} else if (entry.isFile() && extensions.some((ext) => entry.name.endsWith(ext))) {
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

		const routeFuncPath = path.resolve(
			'.vercel/output/functions/api/esl/game-assets/[...path].func'
		);
		const fallbackFuncPath = path.resolve('.vercel/output/functions/![-]/catchall.func');
		const targetFuncDir = fs.existsSync(routeFuncPath)
			? fs.realpathSync(routeFuncPath)
			: fallbackFuncPath;

		for (const slug of ['brawl-arena', 'road-runner']) {
			const sourceDir = path.resolve('private/games', slug);
			if (!fs.existsSync(sourceDir) || !fs.existsSync(targetFuncDir)) {
				throw new Error(
					`Failed to bundle private ${slug} assets: missing ${sourceDir} or ${targetFuncDir}`
				);
			}

			const destDir = path.join(targetFuncDir, 'private', 'games', slug);
			const copied = copyFilesByExtension(sourceDir, destDir, ['.webp', '.mp3']);
			if (copied === 0) {
				throw new Error(`No private ${slug} media assets found in ${sourceDir}`);
			}
			builder.log.minor(`Bundled ${copied} private ${slug} assets into serverless function`);
		}

		const classroomSourceDir = path.resolve('private/classroom/models');
		if (fs.existsSync(classroomSourceDir)) {
			const classroomRouteFuncPath = path.resolve(
				'.vercel/output/functions/api/esl/classroom-assets/[...path].func'
			);
			const classroomTargetFuncDir = fs.existsSync(classroomRouteFuncPath)
				? fs.realpathSync(classroomRouteFuncPath)
				: fallbackFuncPath;
			if (!fs.existsSync(classroomTargetFuncDir)) {
				throw new Error(
					`Failed to bundle private classroom models: missing ${classroomTargetFuncDir}`
				);
			}
			const classroomDestDir = path.join(classroomTargetFuncDir, 'private', 'classroom', 'models');
			const copiedModels = copyFilesByExtension(classroomSourceDir, classroomDestDir, ['.glb']);
			builder.log.minor(
				`Bundled ${copiedModels} private classroom 3D models into serverless function`
			);
		}
	}
};

/** @type {import('@sveltejs/kit').Config} */
const config = {
	// Consult https://svelte.dev/docs/kit/integrations
	// for more information about preprocessors
	preprocess: vitePreprocess(),

	// @sveltejs/kit 2.70.4 generates `{@const Pyramid_...}` in `.svelte-kit/generated/root.svelte`.
	// Remove this once upgraded to SvelteKit 3.
	onwarn(warning, defaultHandler) {
		if (
			warning.code === 'const_tag_deprecated' &&
			warning.filename?.replaceAll('\\', '/').endsWith('.svelte-kit/generated/root.svelte')
		) {
			return;
		}
		defaultHandler(warning);
	},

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
