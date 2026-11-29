import { fileURLToPath } from 'node:url';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite-plus';

const sharedAlias = {
	$src: fileURLToPath(new URL('./src', import.meta.url)),
	$lib: fileURLToPath(new URL('./src/lib', import.meta.url)),
	$convex: fileURLToPath(new URL('./src/convex', import.meta.url)),
	$components: fileURLToPath(new URL('./src/lib/components', import.meta.url))
};

export default defineConfig({
	resolve: {
		alias: sharedAlias
	},
	test: {
		expect: { requireAssertions: true },
		restoreMocks: true,
		projects: [
			{
				resolve: { alias: sharedAlias },
				test: {
					name: 'convex',
					include: ['src/convex/**/*.test.ts'],
					exclude: ['**/node_modules/**'],
					environment: 'edge-runtime',
					server: {
						deps: { inline: ['convex-test'] }
					}
				}
			},
			{
				plugins: [sveltekit()],
				resolve: {
					alias: sharedAlias,
					conditions: ['browser']
				},
				test: {
					name: 'unit',
					include: ['tests/unit/**/*.test.ts'],
					exclude: ['**/node_modules/**'],
					environment: 'node'
				}
			},
			{
				resolve: { alias: sharedAlias },
				test: {
					name: 'scripts',
					include: ['scripts/**/*.test.ts'],
					exclude: ['**/node_modules/**'],
					environment: 'node'
				}
			}
		],
		coverage: {
			provider: 'istanbul',
			include: ['src/convex/**/*.{ts,js}', 'src/lib/**/*.{ts,js}'],
			exclude: [
				'src/convex/_generated/**',
				'src/convex/**/*.test.ts',
				'src/lib/components/ui/**',
				'node_modules/**'
			],
			reportsDirectory: 'coverage/convex'
		}
	}
});
