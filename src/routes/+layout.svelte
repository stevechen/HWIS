<script lang="ts">
	import '../app.css';
	import favicon from '$lib/assets/logo.svg';
	import logo from '$lib/assets/logo.svg';
	import { browser } from '$app/environment';
	import { createSvelteAuthClient } from '@mmailaender/convex-better-auth-svelte/svelte';
	import { authClient } from '$lib/auth-client';
	import { setupConvex } from 'convex-svelte';
	import { PUBLIC_CONVEX_URL } from '$env/static/public';
	import { goto } from '$app/navigation';
	import { page } from '$app/stores';
	import { computeAuthRedirect, toAuthState } from '$lib/auth-guard';
	import {
		canAccessEsl,
		computeRootRedirect,
		ESL_HOME,
		INTERNATIONAL_HOME,
		readLastDepartment,
		resolveDepartmentFromPath,
		showDepartmentSwitcher,
		storeLastDepartment,
		type Department
	} from '$lib/department';
	import DepartmentSwitcher from '$lib/components/DepartmentSwitcher.svelte';
	import { getExternalSession } from '$lib/e2e/external-session';
	import { ArrowLeft, PowerOff } from '@lucide/svelte';
	import { Button } from '$lib/components/ui/button';
	import { ThemeToggle } from '$lib/components/ui/theme-toggle';
	import {
		headerTitleOverride,
		headerHouseBadge,
		headerTeacherScope,
		headerTeacherScopeVisible
	} from '$lib/stores/header';
	import { theme } from '$lib/stores/theme';
	import type { Snippet } from 'svelte';
	import { onMount } from 'svelte';
	import { useViewer } from '$lib/viewer.svelte';

	// House colors for theming - matching the houses page
	const houseColors: Record<string, { text: string }> = {
		Heracles: { text: 'bg-red-400' },
		Wukong: { text: 'bg-amber-400' },
		Ixbalam: { text: 'bg-teal-400' },
		Setna: { text: 'bg-purple-400' }
	};

	// Initialize Convex client - must be called before any useQuery() calls
	setupConvex(PUBLIC_CONVEX_URL);

	let { children }: { children: Snippet } = $props();

	if (browser) {
		createSvelteAuthClient({ authClient, externalSession: getExternalSession() });
	}

	const session = useViewer();

	const status = $derived(session.status);

	const activeDepartment = $derived(
		resolveDepartmentFromPath($page.url.pathname) ?? 'international'
	);

	function switchDepartment(department: Department) {
		void goto(department === 'esl' ? ESL_HOME : INTERNATIONAL_HOME);
	}

	onMount(() => {
		document.body.classList.add('hydrated');
		theme.init();
	});

	async function handleReload() {
		await authClient.signOut();
		void goto('/login');
	}

	async function signOut() {
		await authClient.signOut();
		void goto('/login');
	}

	const viewer = $derived(session.viewer);

	const isRouteForbidden = $derived.by(() => {
		const path = $page.url.pathname;
		if (!path || path === '/login' || path === '/') {
			return false;
		}
		if (status === 'loading' || !viewer) {
			return false;
		}
		const isAdminPage = path === '/admin' || path.startsWith('/admin/');
		const isEvaluationsPage = path === '/evaluations' || path.startsWith('/evaluations/');

		// /admin pages: only active admins/super users
		// /evaluations pages: active staff, except students (who reach only their own page)
		if (isAdminPage) {
			return !session.isAdmin;
		}
		if (isEvaluationsPage) {
			const isStudentEvaluationPage = path.startsWith('/evaluations/student/');
			const isActiveInternational =
				(session.isAdmin || session.isTeacher) && session.isInternationalStaff;
			return (
				!isActiveInternational &&
				!(isStudentEvaluationPage && session.isStudent && session.isEnrolled)
			);
		}
		const isSlideshowPath = path === '/display/slideshow' || path.startsWith('/display/slideshow/');
		if (isSlideshowPath) {
			return false;
		}
		const isDisplayPath =
			path.startsWith('/leaderboard/') || path === '/display' || path.startsWith('/display/');
		if (isDisplayPath) {
			return !session.isApproved;
		}
		// /esl/admin pages: only active ESL admins (Super included).
		const isEslAdminPage = path === '/esl/admin' || path.startsWith('/esl/admin/');
		if (isEslAdminPage) {
			return !(session.status === 'active' && session.isEslAdmin);
		}
		// /esl pages: only active ESL staff (Super included).
		const isEslPage = path === '/esl' || path.startsWith('/esl/');
		if (isEslPage) {
			return !canAccessEsl(session);
		}
		return false;
	});

	const crossRoleRedirectTarget = $derived.by(() => {
		if (!isRouteForbidden || status !== 'active' || !session.isApproved) return null;
		const target = computeRootRedirect(session, readLastDepartment());
		if (!target || target === $page.url.pathname) return null;
		return target;
	});

	// Show the sign-in-again modal only when account access itself is pending/revoked
	// (or no valid home redirect exists), never transiently for active cross-role navigation.
	const shouldShowModal = $derived(isRouteForbidden && crossRoleRedirectTarget === null);

	$effect(() => {
		const target = computeAuthRedirect($page.url, toAuthState(status));
		if (target) void goto(target);
	});

	$effect(() => {
		if (crossRoleRedirectTarget) {
			void goto(crossRoleRedirectTarget, { replaceState: true });
		}
	});

	// Keep the stored last-visited department in sync with the URL so hybrid
	// staff land back where they last worked. Non-department paths (/admin,
	// /leaderboard, ...) resolve to null and never clobber storage.
	$effect(() => {
		const department = resolveDepartmentFromPath($page.url.pathname);
		if (department && !isRouteForbidden) storeLastDepartment(department);
	});

	const isAdmin = $derived(session.isAdmin);

	const backLabel = $derived.by(() => {
		const path = $page.url.pathname;
		if (path === '/' || path === '/login' || path === '/admin') return '';
		if (path === '/esl' || path.startsWith('/esl/')) return '';
		if (path.startsWith('/admin/')) return 'Back to Admin';
		if (path.startsWith('/evaluations/student')) return 'Back to Evaluations';
		if (path === '/evaluations/new') return 'Back';
		if (path === '/evaluations' && isAdmin) return 'Back to Admin';
		if (path === '/evaluations' && !isAdmin) return '';
		return 'Back';
	});

	const backTarget = $derived.by(() => {
		const path = $page.url.pathname;
		if (path.startsWith('/admin/')) return '/admin';
		if (path === '/evaluations/new') return '/evaluations';
		if (path === '/evaluations' && isAdmin) return '/admin';
		// For student evaluation pages, return to the actual previous page
		// (My Evaluations for teachers, All Evaluations for admins) via history.
		return '';
	});

	const titleFromPath = $derived.by(() => {
		const path = $page.url.pathname;
		if (path === '/') return 'HWIS';
		if (path === '/admin') return 'Admin Dashboard';
		if (path === '/admin/students') return 'Student Management';
		if (path === '/admin/classes') return 'Class Management';
		if (path === '/admin/houses') return 'House Management';
		if (path === '/admin/house-events') return 'House Events';
		if (path === '/admin/audit') return 'Audit Log';
		if (path === '/admin/categories') return 'Categories';
		if (path === '/admin/users') return 'Manage Users';
		if (path === '/admin/backup') return 'Backup Management';
		if (path === '/admin/academic') return 'Year-End Reset';
		if (path === '/admin/weekly-reports') return 'Weekly Reports';
		if (path === '/admin/slideshow') return 'Slideshow Display';
		if (path === '/admin/evaluations') return 'All Evaluations';
		if (path === '/evaluations') return 'My Evaluations';
		if (path === '/evaluations/new') return 'New Evaluation';
		if (path.startsWith('/evaluations/student')) return 'My Evaluation';
		if (path === '/esl') return 'ESL Department';
		if (path === '/esl/classroom' || path.startsWith('/esl/classroom/')) return 'ESL Classes';
		if (path === '/esl/schedule' || path.startsWith('/esl/schedule/')) return 'ESL Schedule';
		if (path === '/esl/slips') return 'ESL Slips';
		if (path === '/esl/games') return 'ESL Review Games';
		if (path.startsWith('/esl/games/sets/')) return 'Question Set Editor';
		if (path === '/esl/games/launch') return 'Launch Review Game';
		if (path === '/esl/admin') return 'ESL Admin';
		if (path.startsWith('/esl/admin/semesters')) return 'ESL Semesters';
		if (path.startsWith('/esl/admin/classes')) return 'ESL Classes Admin';
		if (path.startsWith('/esl/admin/students')) return 'ESL Students Admin';
		if (path.startsWith('/esl/admin/users')) return 'ESL Staff Admin';
		if (path.startsWith('/esl/admin/backup')) return 'ESL Backup';
		return 'HWIS';
	});

	const headerTitle = $derived.by(() => $headerTitleOverride || titleFromPath);
	const isDisplayPage = $derived(
		($page.url.pathname as string).startsWith('/leaderboard') ||
			($page.url.pathname as string).startsWith('/display')
	);
	const isFullscreenGamePage = $derived(
		($page.url.pathname as string).startsWith('/esl/games/play/')
	);

	function handleBack() {
		if (backTarget) {
			void goto(backTarget);
			return;
		}
		if (browser && window.history.length > 1) {
			window.history.back();
		} else {
			void goto('/');
		}
	}
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
	<title>{headerTitle ? `${headerTitle} — HWIS CAS` : 'HWIS CAS'}</title>
</svelte:head>

<div class="relative min-h-screen print:min-h-0">
	<!-- Background Logo -->
	<div
		class="pointer-events-none fixed inset-0 -z-10 flex items-center justify-center print:hidden"
	>
		<img
			src={logo}
			alt=""
			aria-hidden="true"
			class="size-auto max-h-[70vh] max-w-[70vw] opacity-3"
			loading="eager"
			decoding="async"
		/>
	</div>

	<div class="flex min-h-screen flex-col print:block print:min-h-0">
		{#if shouldShowModal}
			<div class="fixed inset-0 z-9999 flex items-center justify-center bg-black/80">
				<div class="bg-background text-foreground m-4 max-w-md rounded-lg border p-6 shadow-lg">
					<h2 class="mb-4 text-lg font-semibold">Access Restricted</h2>
					<p class="text-muted-foreground mb-6">
						Your account access has been changed. Please sign in again.
					</p>
					<Button variant="default" class="w-full cursor-pointer" onclick={handleReload}
						>Sign In Again</Button
					>
				</div>
			</div>
		{/if}
		{#if $page.url.pathname !== '/login' && $page.url.pathname !== '/privacy' && $page.url.pathname !== '/terms' && !isRouteForbidden && !isDisplayPage && !isFullscreenGamePage}
			{const houseColor = $derived(
				$headerHouseBadge ? houseColors[$headerHouseBadge.house]?.text || '' : ''
			)}
			<div
				class="sticky top-0 z-1000 print:hidden {$headerHouseBadge
					? houseColor
					: 'bg-primary'} text-primary-foreground border-b"
			>
				<div class="flex h-14 items-center justify-between gap-3 px-4">
					<div class="flex min-w-0 items-center gap-3">
						{#if backLabel}
							<Button
								variant="default"
								class="border bg-white text-blue-950 hover:bg-gray-100"
								testId="layout.back-button"
								onclick={handleBack}
							>
								<ArrowLeft class="size-4" />
								<span class="hidden sm:inline">{backLabel}</span>
							</Button>
						{/if}
						<h1
							class="text-primary-foreground flex min-w-0 items-center gap-2 font-semibold"
							data-testid="layout.header-title"
						>
							{#if $headerHouseBadge}
								{const LogoComponent = $derived($headerHouseBadge.logo)}
								<div
									class="size-12 {$headerHouseBadge
										? houseColors[$headerHouseBadge.house]?.text || ''
										: ''}"
								>
									<LogoComponent />
								</div>
							{/if}
							<span
								class="[display:-webkit-box] min-w-0 overflow-hidden text-ellipsis [-webkit-box-orient:vertical] [-webkit-line-clamp:2]"
								title={headerTitle}>{headerTitle}</span
							>
						</h1>
						{#if $headerTeacherScopeVisible}
							<div
								class="inline-flex shrink-0 overflow-hidden rounded-md border border-white/40 text-xs"
								role="group"
								aria-label="Evaluation scope"
								data-testid="layout.header.scope-toggle"
							>
								<button
									type="button"
									class="min-w-8 p-1 font-medium {$headerTeacherScope === 'all'
										? 'bg-white text-blue-950'
										: 'bg-transparent text-white hover:bg-white/20'}"
									aria-pressed={$headerTeacherScope === 'all'}
									data-testid="layout.header.scope-all"
									onclick={() => headerTeacherScope.set('all')}
								>
									All
								</button>
								<button
									type="button"
									class="min-w-8 p-1 font-medium {$headerTeacherScope === 'mine'
										? 'bg-white text-blue-950'
										: 'bg-transparent text-white hover:bg-white/20'}"
									aria-pressed={$headerTeacherScope === 'mine'}
									data-testid="layout.header.scope-mine"
									onclick={() => headerTeacherScope.set('mine')}
								>
									Mine
								</button>
							</div>
						{/if}
					</div>
					<div class="flex shrink-0 items-center gap-3">
						{#if showDepartmentSwitcher(session)}
							<DepartmentSwitcher active={activeDepartment} onSwitch={switchDepartment} />
						{/if}
						<ThemeToggle />
						<Button
							variant="default"
							class="border bg-white text-blue-950 hover:bg-gray-100"
							onclick={signOut}
							aria-label="Sign out"
						>
							<PowerOff class="size-4" />
						</Button>
					</div>
				</div>
			</div>
		{/if}
		{#if !isRouteForbidden}
			<div class="flex-1">
				{@render children?.()}
			</div>
		{/if}
	</div>
</div>
