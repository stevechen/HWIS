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
				<div class="mx-auto flex h-12 max-w-6xl items-center gap-1 px-4">
					<span
						data-testid="esl.nav-badge"
						class="bg-card mr-2 rounded px-2 py-0.5 text-xs font-bold tracking-wide text-emerald-900 dark:text-emerald-100"
						>ESL</span
					>
					<a
						href="/esl/classroom"
						data-testid="esl.nav.classroom"
						class="rounded px-3 py-1.5 text-sm font-medium hover:bg-white/15">Classroom</a
					>
					<a
						href="/esl/schedule"
						data-testid="esl.nav.schedule"
						class="rounded px-3 py-1.5 text-sm font-medium hover:bg-white/15">Schedule</a
					>
					<a
						href="/esl/schedule/calendar"
						data-testid="esl.nav.calendar"
						class="rounded px-3 py-1.5 text-sm font-medium hover:bg-white/15">Calendar</a
					>
					<a
						href="/esl/games"
						data-testid="esl.nav.games"
						class="rounded px-3 py-1.5 text-sm font-medium hover:bg-white/15">Games</a
					>
					{#if session.isEslAdmin}
						<a
							href="/esl/admin"
							data-testid="esl.nav.admin"
							class="rounded px-3 py-1.5 text-sm font-medium hover:bg-white/15">Admin</a
						>
					{/if}
				</div>
			</nav>
		{/if}
		{@render children()}
	</div>
{/if}
