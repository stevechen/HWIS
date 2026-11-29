<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import type { Snippet } from 'svelte';
	import { useViewer } from '$lib/viewer.svelte';
	import { setEslAuthContext } from '$lib/esl/auth.svelte';

	let { children }: { children: Snippet } = $props();

	const session = useViewer();

	const loaded = $derived(session.status !== 'loading' && session.status !== 'signedOut');
	// Mirrors the backend's `requireEslAdmin`: an active session holding the
	// department's admin role (Super passes via the shared policy).
	const allowed = $derived(session.status === 'active' && session.isEslAdmin);

	const sections = [
		{ href: '/esl/admin', testId: 'esl-admin.nav.overview', label: 'Overview' },
		{ href: '/esl/admin/semesters', testId: 'esl-admin.nav.semesters', label: 'Semesters' },
		{ href: '/esl/admin/classes', testId: 'esl-admin.nav.classes', label: 'Classes' },
		{ href: '/esl/admin/students', testId: 'esl-admin.nav.students', label: 'Students' },
		{ href: '/esl/admin/users', testId: 'esl-admin.nav.users', label: 'Users' },
		{ href: '/esl/admin/backup', testId: 'esl-admin.nav.backup', label: 'Backup' }
	] as const;

	setEslAuthContext('admin', {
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
	<div class="bg-background min-h-screen">
		<nav
			aria-label="ESL administration"
			data-testid="esl-admin.nav"
			class="bg-card border-b border-emerald-200 dark:border-emerald-800"
		>
			<div class="mx-auto flex h-12 max-w-6xl items-center gap-1 px-4">
				<span
					data-testid="esl-admin.nav-badge"
					class="mr-2 rounded bg-emerald-700 px-2 py-0.5 text-xs font-bold tracking-wide text-white"
					>Admin</span
				>
				{#each sections as section (section.href)}
					{@const active =
						page.url.pathname === section.href ||
						(section.href !== '/esl/admin' && page.url.pathname.startsWith(`${section.href}/`))}
					<a
						href={section.href}
						data-testid={section.testId}
						aria-current={active ? 'page' : undefined}
						class="rounded px-3 py-1.5 text-sm font-medium {active
							? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-100'
							: 'text-emerald-800 hover:bg-emerald-50 dark:text-emerald-200 dark:hover:bg-emerald-950/30'}"
						>{section.label}</a
					>
				{/each}
				<a
					href="/esl"
					data-testid="esl-admin.nav.back"
					class="ml-auto rounded px-3 py-1.5 text-sm font-medium text-emerald-800 hover:bg-emerald-50 dark:text-emerald-200 dark:hover:bg-emerald-950/30"
					>Back to ESL</a
				>
			</div>
		</nav>
		{@render children()}
	</div>
{/if}
