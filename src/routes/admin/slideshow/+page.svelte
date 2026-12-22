<script lang="ts">
	import { onMount } from 'svelte';
	import { useQuery } from 'convex-svelte';
	import { api } from '$convex/_generated/api';
	import { classifyScheduleStatus } from '$convex/shared/slideshow';
	import { humanConvexErrorMessage } from '$lib/convex-error';
	import PlaylistEditorTab from '$lib/components/slideshow/PlaylistEditorTab.svelte';
	import SchedulesTab from '$lib/components/slideshow/SchedulesTab.svelte';
	import DisplaysTab from '$lib/components/slideshow/DisplaysTab.svelte';
	import {
		createEmptyAdminPowerState,
		type AdminDisplay,
		type AdminMediaItem,
		type AdminPlaylist,
		type AdminPowerState,
		type AdminSchedule,
		type AdminUrlItem
	} from '$lib/components/slideshow/types';
	import { Button } from '$lib/components/ui/button';
	import * as Tabs from '$lib/components/ui/tabs';
	import { Badge } from '$lib/components/ui/badge';
	import { ArrowLeft, ExternalLink } from '@lucide/svelte';

	const displaysQuery = useQuery(api.displays.list, () => ({}));
	const adminStateQuery = useQuery(api.slideshow.getAdminState, () => ({}));
	const driveConfigQuery = useQuery(api.slideshow.getDriveConfig, () => ({}));
	const mediaLibraryQuery = useQuery(api.slideshow.listMediaLibrary, () => ({}));
	const urlLibraryQuery = useQuery(api.slideshow.listUrlLibrary, () => ({}));
	const powerStateQuery = useQuery(api.displayPower.getAdminPowerState, () => ({}));

	const displays = $derived<AdminDisplay[]>(displaysQuery.data ?? []);
	const playlists = $derived<AdminPlaylist[]>(adminStateQuery.data?.playlists ?? []);
	const schedules = $derived<AdminSchedule[]>(adminStateQuery.data?.schedules ?? []);
	const boards = $derived(
		adminStateQuery.data?.boards ?? { housesEnabled: true, classesEnabled: true }
	);
	const boardThumbnails = $derived(
		adminStateQuery.data?.boardThumbnails ?? { houses: null, classes: null }
	);
	const mediaItems = $derived<AdminMediaItem[]>(mediaLibraryQuery.data?.items ?? []);
	const urlItems = $derived<AdminUrlItem[]>(urlLibraryQuery.data ?? []);
	const powerState = $derived<AdminPowerState>(
		powerStateQuery.data ?? createEmptyAdminPowerState()
	);
	const powerError = $derived(
		powerStateQuery.error
			? humanConvexErrorMessage(
					powerStateQuery.error instanceof Error
						? powerStateQuery.error
						: new Error(String(powerStateQuery.error))
				)
			: null
	);

	let nowMs = $state(Date.now());
	let activeTab = $state('playlists');
	let feedbackError = $state('');
	let feedbackSuccess = $state('');

	onMount(() => {
		const id = setInterval(() => {
			nowMs = Date.now();
		}, 15_000);
		return () => clearInterval(id);
	});

	const activeDisplayCount = $derived(displays.filter((d) => d.status === 'active').length);
	const activeScheduleCount = $derived(
		schedules.filter((s) => classifyScheduleStatus(s, nowMs) !== 'past').length
	);

	function handleFeedback(result: { error?: string; success?: string }) {
		feedbackError = result.error ?? '';
		feedbackSuccess = result.success ?? '';
	}
</script>

<svelte:head>
	<title>Slideshow Display - HWIS Admin</title>
</svelte:head>

<div class="mx-auto max-w-7xl space-y-6 p-6 md:p-8" data-testid="admin-slideshow.root">
	<!-- Page Header -->
	<div class="flex flex-wrap items-center justify-between gap-4">
		<div class="flex items-center gap-3">
			<Button href="/admin" variant="outline" size="sm">
				<ArrowLeft class="mr-1.5 size-4" />
				Back to Admin
			</Button>
			<div>
				<h1 class="text-2xl font-bold tracking-tight">Slideshow Display</h1>
				<p class="text-muted-foreground text-sm">
					Manage reusable playlists, per-display defaults, Asia/Taipei schedules, and paired HDTVs.
				</p>
			</div>
		</div>
		<Button
			href="/display/slideshow"
			target="_blank"
			rel="noopener noreferrer"
			variant="outline"
			size="sm"
		>
			<ExternalLink class="mr-1.5 size-4" />
			Open Display Page
		</Button>
	</div>

	{#if feedbackError}
		<div
			class="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
			role="alert"
		>
			{feedbackError}
		</div>
	{/if}

	{#if feedbackSuccess}
		<div
			class="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
			role="status"
		>
			{feedbackSuccess}
		</div>
	{/if}

	<!-- Three-Tab Workspace -->
	<Tabs.Root bind:value={activeTab} class="space-y-4">
		<Tabs.List class="grid w-full grid-cols-3 md:inline-grid md:w-auto">
			<Tabs.Trigger value="playlists" class="gap-2">
				<span>Playlists</span>
				<Badge variant="secondary" class="px-1.5 py-0 text-xs">{playlists.length}</Badge>
			</Tabs.Trigger>
			<Tabs.Trigger value="schedules" class="gap-2">
				<span>Schedules</span>
				<Badge variant="secondary" class="px-1.5 py-0 text-xs">{activeScheduleCount}</Badge>
			</Tabs.Trigger>
			<Tabs.Trigger value="displays" class="gap-2">
				<span>Displays &amp; Power</span>
				<Badge variant="secondary" class="px-1.5 py-0 text-xs">{activeDisplayCount}</Badge>
			</Tabs.Trigger>
		</Tabs.List>

		<Tabs.Content value="playlists">
			<PlaylistEditorTab
				{playlists}
				{mediaItems}
				{urlItems}
				{boards}
				{boardThumbnails}
				isLoading={adminStateQuery.isLoading}
				mediaLoading={mediaLibraryQuery.isLoading}
				urlsLoading={urlLibraryQuery.isLoading}
				driveConfig={driveConfigQuery.data}
				driveLoading={driveConfigQuery.isLoading}
				onFeedback={handleFeedback}
			/>
		</Tabs.Content>

		<Tabs.Content value="schedules">
			<SchedulesTab {playlists} {schedules} {displays} {nowMs} onFeedback={handleFeedback} />
		</Tabs.Content>

		<Tabs.Content value="displays">
			<DisplaysTab
				{displays}
				{playlists}
				{schedules}
				{boards}
				isLoading={displaysQuery.isLoading}
				{nowMs}
				{powerState}
				powerLoading={powerStateQuery.isLoading}
				{powerError}
				onFeedback={handleFeedback}
			/>
		</Tabs.Content>
	</Tabs.Root>
</div>
