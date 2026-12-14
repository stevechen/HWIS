<script lang="ts">
	import { useConvexClient, useQuery } from 'convex-svelte';
	import { useViewer } from '$lib/viewer.svelte';
	import { api } from '$convex/_generated/api';
	import {
		Database,
		GraduationCap,
		Users,
		FileText,
		Tags,
		ShieldAlert,
		CloudBackup,
		History,
		Settings,
		ChevronDown,
		ChevronRight,
		Home,
		Trophy,
		Tv
	} from '@lucide/svelte';
	import * as Card from '$lib/components/ui/card';
	import { Badge } from '$lib/components/ui/badge';

	const client = useConvexClient();
	const session = useViewer();
	const isSuper = $derived(session.viewer?.role === 'super');
	const pendingUsersQuery = useQuery(api.users.getPendingCount, () => ({}));
	const pendingCount = $derived(pendingUsersQuery.data ?? 0);

	let seeding = $state(false);
	let seedMessage = $state('');
	let showSettings = $state(false);

	async function handleSeed() {
		seeding = true;
		seedMessage = 'Seeding data...';
		try {
			await client.mutation(api.categories.seed, {});
			await client.mutation(api.students.seed, {});
			seedMessage = 'Success! Students and categories seeded.';
		} catch (err) {
			seedMessage = 'Error: ' + (err as Error).message;
		} finally {
			seeding = false;
		}
	}
</script>

<div class="mx-auto max-w-4xl p-8">
	<div class="grid grid-cols-1 gap-6 md:grid-cols-2">
		<!-- Weekly Reports - Every week -->
		<a href="/admin/weekly-reports" class="block">
			<Card.Root class="hover:border-primary/50 cursor-pointer transition-all hover:shadow-md">
				<Card.Header>
					<div class="text-primary mb-2 flex items-center gap-3">
						<History class="h-5 w-5" />
						<Card.Title class="text-lg">Weekly Reports</Card.Title>
					</div>
					<Card.Description>Review weekly reports.</Card.Description>
				</Card.Header>
			</Card.Root>
		</a>

		<!-- Evaluation Review - A few times a week -->
		<a href="/evaluations" class="block">
			<Card.Root class="hover:border-primary/50 cursor-pointer transition-all hover:shadow-md">
				<Card.Header>
					<div class="text-primary mb-2 flex items-center gap-3">
						<FileText class="h-5 w-5" />
						<Card.Title class="text-lg">My Evaluation Review</Card.Title>
					</div>
					<Card.Description>View and review evaluation history.</Card.Description>
				</Card.Header>
			</Card.Root>
		</a>

		<!-- All Evaluation Review - Admin only -->
		<a href="/admin/evaluations" class="block">
			<Card.Root class="hover:border-primary/50 cursor-pointer transition-all hover:shadow-md">
				<Card.Header>
					<div class="text-primary mb-2 flex items-center gap-3">
						<FileText class="h-5 w-5" />
						<Card.Title class="text-lg">All Evaluations</Card.Title>
					</div>
					<Card.Description>View all evaluations by all teachers.</Card.Description>
				</Card.Header>
			</Card.Root>
		</a>

		<!-- Leaderboard Management -->
		<a href="/admin/leaderboards" class="block" data-testid="admin-dashboard.leaderboards-card">
			<Card.Root class="hover:border-primary/50 cursor-pointer transition-all hover:shadow-md">
				<Card.Header>
					<div class="text-primary mb-2 flex items-center gap-3">
						<Tv class="size-5" />
						<Card.Title class="text-lg">Leaderboard Management</Card.Title>
					</div>
					<Card.Description
						>Enable boards, switch seasonal themes, preview, and open TV displays.</Card.Description
					>
				</Card.Header>
			</Card.Root>
		</a>

		<!-- Slideshow Display -->
		<a href="/admin/slideshow" class="block" data-testid="admin-dashboard.slideshow-card">
			<Card.Root class="hover:border-primary/50 cursor-pointer transition-all hover:shadow-md">
				<Card.Header>
					<div class="text-primary mb-2 flex items-center gap-3">
						<Tv class="size-5" />
						<Card.Title class="text-lg">Slideshow Display</Card.Title>
					</div>
					<Card.Description
						>Pair lobby HDTVs, sync Google Drive media, and manage the slideshow playlist.</Card.Description
					>
				</Card.Header>
			</Card.Root>
		</a>

		<!-- House Events -->
		<a href="/admin/house-events" class="block">
			<Card.Root class="hover:border-primary/50 cursor-pointer transition-all hover:shadow-md">
				<Card.Header>
					<div class="text-primary mb-2 flex items-center gap-3">
						<Trophy class="h-5 w-5" />
						<Card.Title class="text-lg">House Events</Card.Title>
					</div>
					<Card.Description
						>Manage house competition events and award event points.</Card.Description
					>
				</Card.Header>
			</Card.Root>
		</a>

		<!-- Student Management - Beginning of year, sporadic -->
		<a href="/admin/students" class="block">
			<Card.Root class="hover:border-primary/50 cursor-pointer transition-all hover:shadow-md">
				<Card.Header>
					<div class="text-primary mb-2 flex items-center gap-3">
						<GraduationCap class="h-5 w-5" />
						<Card.Title class="text-lg">Student Management</Card.Title>
					</div>
					<Card.Description
						>Manage the student database, promote grades, or archive graduated students.</Card.Description
					>
				</Card.Header>
			</Card.Root>
		</a>

		<!-- Class Management -->
		<a href="/admin/classes" class="block">
			<Card.Root class="hover:border-primary/50 cursor-pointer transition-all hover:shadow-md">
				<Card.Header>
					<div class="text-primary mb-2 flex items-center gap-3">
						<Users class="h-5 w-5" />
						<Card.Title class="text-lg">Class Management</Card.Title>
					</div>
					<Card.Description
						>Manage classes, assign homeroom teachers, and organize students by class.</Card.Description
					>
				</Card.Header>
			</Card.Root>
		</a>

		<!-- House Management -->
		<a href="/admin/houses" class="block">
			<Card.Root class="hover:border-primary/50 cursor-pointer transition-all hover:shadow-md">
				<Card.Header>
					<div class="text-primary mb-2 flex items-center gap-3">
						<Home class="h-5 w-5" />
						<Card.Title class="text-lg">House Management</Card.Title>
					</div>
					<Card.Description
						>Manage the four houses: Heracles, Wukong, Ixbalam, and Setna.</Card.Description
					>
				</Card.Header>
			</Card.Root>
		</a>

		<!-- User Accounts - Beginning of year, very limited -->
		<a href="/admin/users" class="block">
			<Card.Root
				class="hover:border-primary/50 cursor-pointer transition-all hover:shadow-md {pendingCount >
				0
					? 'border-amber-500/50 hover:border-amber-500'
					: ''}"
			>
				<Card.Header>
					<div class="mb-2 flex items-center justify-between">
						<div class="text-primary flex items-center gap-3">
							<Users class="size-5" />
							<Card.Title class="text-lg">User Accounts</Card.Title>
						</div>
						{#if pendingCount > 0}
							<Badge
								class="border-transparent bg-amber-500 font-semibold text-white shadow-xs hover:bg-amber-600"
								data-testid="admin-dashboard.pending-users-badge"
							>
								{pendingCount} new
							</Badge>
						{/if}
					</div>
					<Card.Description
						>Review teacher registrations and assign administrative roles.</Card.Description
					>
				</Card.Header>
			</Card.Root>
		</a>

		<!-- Categories - Beginning of year -->
		<a href="/admin/categories" class="block">
			<Card.Root class="hover:border-primary/50 cursor-pointer transition-all hover:shadow-md">
				<Card.Header>
					<div class="text-primary mb-2 flex items-center gap-3">
						<Tags class="h-5 w-5" />
						<Card.Title class="text-lg">Categories</Card.Title>
					</div>
					<Card.Description
						>Manage point categories and sub-categories for evaluations.</Card.Description
					>
				</Card.Header>
			</Card.Root>
		</a>
	</div>

	<!-- Settings Section (Collapsible) -->
	<div class="mt-8">
		<button
			class="text-muted-foreground hover:text-foreground mb-4 flex items-center gap-2 text-lg font-semibold transition-colors"
			onclick={() => (showSettings = !showSettings)}
		>
			<Settings class="h-5 w-5" />
			Settings
			{#if showSettings}
				<ChevronDown class="size-4" />
			{:else}
				<ChevronRight class="size-4" />
			{/if}
		</button>

		{#if showSettings}
			<div
				class="slide-in-from-top-2 animate-in grid grid-cols-1 gap-6 duration-200 md:grid-cols-2"
			>
				<!-- Audit Log - A few times a year -->
				<a href="/admin/audit" class="block">
					<Card.Root class="hover:border-primary/50 cursor-pointer transition-all hover:shadow-md">
						<Card.Header>
							<div class="text-primary mb-2 flex items-center gap-3">
								<ShieldAlert class="h-5 w-5" />
								<Card.Title class="text-lg">Audit Log</Card.Title>
							</div>
							<Card.Description>View system activity, changes, and history.</Card.Description>
						</Card.Header>
					</Card.Root>
				</a>

				<!-- Backup - A few times a year -->
				<a href="/admin/backup" class="block">
					<Card.Root class="hover:border-primary/50 cursor-pointer transition-all hover:shadow-md">
						<Card.Header>
							<div class="text-primary mb-2 flex items-center gap-3">
								<CloudBackup class="h-5 w-5" />
								<Card.Title class="text-lg">Backup</Card.Title>
							</div>
							<Card.Description>Create backups, restore data, or clear database.</Card.Description>
						</Card.Header>
					</Card.Root>
				</a>

				<!-- Archive & Reset - Once or twice a year -->
				<a href="/admin/academic" class="block">
					<Card.Root
						class="border-destructive/50 hover:border-destructive cursor-pointer transition-all hover:shadow-md"
					>
						<Card.Header>
							<div class="text-destructive mb-2 flex items-center gap-3">
								<ShieldAlert class="h-5 w-5" />
								<Card.Title class="text-lg">Archive & Reset</Card.Title>
							</div>
							<Card.Description
								>Archive the current academic cycle and reset points for the new year.</Card.Description
							>
						</Card.Header>
					</Card.Root>
				</a>

				<!-- System Diagnostics - Super only -->
				{#if isSuper}
					<a href="/admin/diagnostics" class="block">
						<Card.Root
							class="cursor-pointer border-amber-500/50 transition-all hover:border-amber-500 hover:shadow-md"
						>
							<Card.Header>
								<div class="mb-2 flex items-center gap-3 text-amber-600">
									<Database class="h-5 w-5" />
									<Card.Title class="text-lg">System Diagnostics</Card.Title>
								</div>
								<Card.Description
									>Technical heartbeat: pagination parity, counts, deploy flags.</Card.Description
								>
							</Card.Header>
						</Card.Root>
					</a>
				{/if}

				<!-- Seed Initial Data - Testing only -->
				<button
					onclick={handleSeed}
					disabled={seeding}
					class="w-full cursor-pointer rounded-lg text-left transition-all hover:shadow-md"
				>
					<Card.Root class="pointer-events-none">
						<Card.Header>
							<div class="text-primary mb-2 flex items-center gap-3">
								<Database class="h-5 w-5" />
								<Card.Title class="text-lg">Seed Initial Data</Card.Title>
							</div>
							<Card.Description
								>Initialize the system with default categories and mock students.</Card.Description
							>
						</Card.Header>
					</Card.Root>
				</button>
				{#if seedMessage}
					<p
						class="mt-4 text-sm"
						class:text-emerald-600={seedMessage.includes('Success')}
						class:text-muted-foreground={!seedMessage.includes('Success')}
					>
						{seedMessage}
					</p>
				{/if}
			</div>
		{/if}
	</div>
</div>
