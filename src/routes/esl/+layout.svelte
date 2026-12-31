<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import type { Snippet } from 'svelte';
	import { useViewer } from '$lib/viewer.svelte';
	import { setEslAuthContext } from '$lib/esl/auth.svelte';

	let { children }: { children: Snippet } = $props();

	const session = useViewer();

	const loaded = $derived(session.status !== 'loading' && session.status !== 'signedOut');
	const allowed = $derived(session.status === 'active' && session.isEslStaff);
	const isFullscreenGame = $derived(page.url.pathname.startsWith('/esl/games/play/'));
	const pathname = $derived(page.url.pathname);

	const navItems = $derived([
		{
			href: '/esl',
			testId: 'esl.nav.home',
			label: 'Home',
			active: pathname === '/esl'
		},
		{
			href: '/esl/classroom',
			testId: 'esl.nav.classroom',
			label: 'Classes',
			active: pathname === '/esl/classroom' || pathname.startsWith('/esl/classroom/')
		},
		{
			href: '/esl/schedule/calendar',
			testId: 'esl.nav.schedule',
			label: 'Schedule',
			active: pathname === '/esl/schedule' || pathname.startsWith('/esl/schedule/')
		},
		{
			href: '/esl/slips',
			testId: 'esl.nav.slips',
			label: 'Slips',
			active: pathname === '/esl/slips' || pathname.startsWith('/esl/slips/')
		},
		{
			href: '/esl/games',
			testId: 'esl.nav.games',
			label: 'Review Games',
			active: pathname === '/esl/games' || pathname.startsWith('/esl/games/')
		},
		...(session.isEslAdmin
			? [
					{
						href: '/esl/admin',
						testId: 'esl.nav.admin',
						label: 'Admin',
						active: pathname === '/esl/admin' || pathname.startsWith('/esl/admin/')
					}
				]
			: [])
	]);

	setEslAuthContext('staff', {
		get loaded() {
			return loaded;
		},
		get allowed() {
			return allowed;
		}
	});

	$effect(() => {
		if (loaded && !allowed) {
			goto('/');
		}
	});
</script>

{#if !loaded}
	<div class="flex min-h-screen items-center justify-center">
		<div
			class="border-primary/20 border-b-primary size-8 animate-spin rounded-full border-4"
			role="status"
			aria-label="Loading"
		></div>
	</div>
{:else if allowed}
	<div class="bg-background min-h-screen print:min-h-0">
		{#if !isFullscreenGame}
			<nav
				aria-label="ESL department"
				data-testid="esl.nav"
				class="border-b border-emerald-900 bg-emerald-700 text-white print:hidden"
			>
				<div
					class="mx-auto flex h-12 max-w-6xl items-center gap-1 overflow-x-auto px-4 whitespace-nowrap"
				>
					<a
						href="/esl"
						data-testid="esl.nav-badge"
						aria-label="ESL Home"
						class="bg-card mr-2 shrink-0 rounded px-2 py-0.5 text-xs font-bold tracking-wide text-emerald-900 transition-opacity hover:opacity-90 dark:text-emerald-100"
						>ESL</a
					>
					{#each navItems as item (item.href)}
						<a
							href={item.href}
							data-testid={item.testId}
							aria-current={item.active ? 'page' : undefined}
							class="shrink-0 rounded px-3 py-1.5 text-sm transition-colors {item.active
								? 'bg-white/20 font-semibold text-white shadow-xs'
								: 'font-medium text-emerald-50/90 hover:bg-white/15 hover:text-white'}"
							>{item.label}</a
						>
					{/each}
				</div>
			</nav>
		{/if}
		{@render children()}
	</div>
{/if}
