<script lang="ts">
	import { onMount } from 'svelte';
	import { useConvexClient, useQuery } from 'convex-svelte';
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
	import * as Card from '$lib/components/ui/card';
	import * as Tabs from '$lib/components/ui/tabs';
	import { Badge } from '$lib/components/ui/badge';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { AlertTriangle, ArrowLeft, ExternalLink, FolderSync, RefreshCw } from '@lucide/svelte';

	const client = useConvexClient();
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
	const driveConfig = $derived(driveConfigQuery.data);
	const driveCredentialsConfigured = $derived(Boolean(driveConfig?.credentialsConfigured));
	const driveCredentialsMissing = $derived(
		!driveConfigQuery.isLoading && driveConfig !== undefined && !driveConfig.credentialsConfigured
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
	let folderInput = $state('');
	let folderInitialized = $state(false);
	let isSavingFolder = $state(false);
	let isSyncingDrive = $state(false);
	let feedbackError = $state('');
	let feedbackSuccess = $state('');

	onMount(() => {
		const id = setInterval(() => {
			nowMs = Date.now();
		}, 15_000);
		return () => clearInterval(id);
	});

	$effect(() => {
		if (!folderInitialized && driveConfig?.folderId) {
			folderInput = driveConfig.folderId;
			folderInitialized = true;
		}
	});

	const activeDisplayCount = $derived(displays.filter((d) => d.status === 'active').length);
	const activeScheduleCount = $derived(
		schedules.filter((s) => classifyScheduleStatus(s, nowMs) !== 'past').length
	);

	function formatTimestamp(ms: number | null | undefined): string {
		if (!ms) return 'Never';
		return new Date(ms).toLocaleString();
	}

	function handleFeedback(result: { error?: string; success?: string }) {
		feedbackError = result.error ?? '';
		feedbackSuccess = result.success ?? '';
	}

	async function handleSaveDriveFolder(event: SubmitEvent) {
		event.preventDefault();
		feedbackError = '';
		feedbackSuccess = '';
		if (!folderInput.trim()) {
			feedbackError = 'Enter a Google Drive folder URL or folder ID.';
			return;
		}
		isSavingFolder = true;
		try {
			const result = await client.mutation(api.slideshow.setDriveFolder, {
				folderInput: folderInput.trim()
			});
			folderInput = result.folderId;
			folderInitialized = true;
			feedbackSuccess = `Saved Google Drive folder (${result.folderId}). Click "Sync Drive Folder" to load files.`;
		} catch (err) {
			feedbackError =
				err instanceof Error ? humanConvexErrorMessage(err) : 'Failed to save Google Drive folder.';
		} finally {
			isSavingFolder = false;
		}
	}

	async function handleSyncDrive() {
		feedbackError = '';
		feedbackSuccess = '';
		isSyncingDrive = true;
		try {
			const res = await client.action(api.slideshowDrive.syncFolder, {});
			const skippedSuffix =
				res.skippedCount > 0 ? ` (${res.skippedCount} unsupported file(s) ignored)` : '';
			feedbackSuccess = `Synced ${res.syncedCount} media item(s) from Google Drive${skippedSuffix}.`;
		} catch (err) {
			feedbackError =
				err instanceof Error ? humanConvexErrorMessage(err) : 'Failed to sync Google Drive folder.';
		} finally {
			isSyncingDrive = false;
		}
	}
</script>

<svelte:head>
	<title>Slideshow Display - HWIS Admin</title>
</svelte:head>

<div class="mx-auto max-w-6xl space-y-6 p-6 md:p-8" data-testid="admin-slideshow.root">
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

	<!-- Compact Google Drive Sync Bar -->
	<Card.Root data-testid="admin-slideshow.drive-bar">
		<Card.Content class="space-y-3 pt-5">
			{#if driveCredentialsMissing}
				<div
					class="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
					data-testid="admin-slideshow.credentials-warning"
				>
					<AlertTriangle class="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden="true" />
					<div class="space-y-1">
						<p class="font-medium">TV media Google Drive credentials are not configured.</p>
						<p class="text-xs text-amber-800">
							{#if driveConfig?.serviceAccountEmail}
								<code class="rounded bg-amber-100 px-1 py-0.5"
									>GOOGLE_TV_MEDIA_SERVICE_ACCOUNT_EMAIL</code
								>
								is set, but
								<code class="rounded bg-amber-100 px-1 py-0.5"
									>GOOGLE_TV_MEDIA_SERVICE_ACCOUNT_PRIVATE_KEY</code
								>
								is missing on this Convex deployment.
							{:else}
								Configure
								<code class="rounded bg-amber-100 px-1 py-0.5"
									>GOOGLE_TV_MEDIA_SERVICE_ACCOUNT_EMAIL</code
								>
								and
								<code class="rounded bg-amber-100 px-1 py-0.5"
									>GOOGLE_TV_MEDIA_SERVICE_ACCOUNT_PRIVATE_KEY</code
								>
								on this Convex deployment (separate from backup credentials; see
								<code class="rounded bg-amber-100 px-1 py-0.5">docs/raspberry-pi-kiosk.md</code>).
							{/if}
						</p>
					</div>
				</div>
			{/if}

			<div class="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
				<form
					onsubmit={handleSaveDriveFolder}
					class="flex flex-1 flex-col gap-2 sm:flex-row sm:items-end"
				>
					<div class="flex-1 space-y-1">
						<Label for="drive-folder-input" class="flex items-center gap-1.5 text-xs">
							<FolderSync class="text-primary size-3.5" aria-hidden="true" />
							<span>Google Drive Folder URL or ID</span>
							{#if driveConfig?.serviceAccountEmail}
								<span class="text-muted-foreground font-normal">
									(share as Viewer with
									<code class="bg-muted rounded px-1 py-0.5 text-[11px]"
										>{driveConfig.serviceAccountEmail}</code
									>)
								</span>
							{/if}
						</Label>
						<Input
							id="drive-folder-input"
							bind:value={folderInput}
							placeholder="https://drive.google.com/drive/folders/..."
						/>
					</div>
					<Button type="submit" variant="outline" size="sm" disabled={isSavingFolder}>
						{isSavingFolder ? 'Saving...' : 'Save Folder'}
					</Button>
				</form>

				<div class="flex flex-wrap items-center gap-3">
					{#if driveConfig?.lastSyncedAt}
						<span class="text-muted-foreground text-xs">
							Last synced: {formatTimestamp(driveConfig.lastSyncedAt)}
						</span>
					{/if}
					<Button
						size="sm"
						disabled={isSyncingDrive || !driveConfig?.folderId || !driveCredentialsConfigured}
						onclick={() => void handleSyncDrive()}
					>
						<RefreshCw class="mr-1.5 size-4 {isSyncingDrive ? 'animate-spin' : ''}" />
						{isSyncingDrive ? 'Syncing...' : 'Sync Drive Folder'}
					</Button>
				</div>
			</div>
		</Card.Content>
	</Card.Root>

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
