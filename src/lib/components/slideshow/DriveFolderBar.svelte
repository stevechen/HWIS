<script lang="ts">
	import { untrack } from 'svelte';
	import { useConvexClient } from 'convex-svelte';
	import { api } from '$convex/_generated/api';
	import { humanConvexErrorMessage } from '$lib/convex-error';
	import { Button } from '$lib/components/ui/button';
	import * as Card from '$lib/components/ui/card';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { AlertTriangle, ExternalLink, FolderSync, RefreshCw } from '@lucide/svelte';
	import { buildDriveFolderUrl } from './playlist-helpers';

	type DriveConfig = {
		folderId: string | null;
		lastSyncedAt: number | null;
		serviceAccountEmail: string | null;
		credentialsConfigured: boolean;
	};

	type Props = {
		driveConfig: DriveConfig | undefined;
		driveLoading: boolean;
		onFeedback: (result: { error?: string; success?: string }) => void;
	};

	let { driveConfig, driveLoading, onFeedback }: Props = $props();

	const client = useConvexClient();

	let folderInput = $state('');
	let lastSyncedFolderId = $state<string | null>(null);
	let hasInitializedFolder = $state(false);
	let isEditingFolder = $state(false);
	let isSavingFolder = $state(false);
	let isSyncingDrive = $state(false);

	const driveCredentialsConfigured = $derived(Boolean(driveConfig?.credentialsConfigured));
	const driveCredentialsMissing = $derived(
		!driveLoading && driveConfig !== undefined && !driveConfig.credentialsConfigured
	);
	const savedFolderUrl = $derived(buildDriveFolderUrl(driveConfig?.folderId));
	const draftFolderUrl = $derived(buildDriveFolderUrl(folderInput));
	const isCompactMode = $derived(
		!isEditingFolder && Boolean(driveConfig?.folderId) && driveCredentialsConfigured
	);

	$effect(() => {
		const nextFolderId = driveConfig?.folderId ?? null;
		const initialized = untrack(() => hasInitializedFolder);
		const prevSynced = untrack(() => lastSyncedFolderId);
		const editing = untrack(() => isEditingFolder);
		const currentInput = untrack(() => folderInput);

		if (!initialized) {
			if (nextFolderId) {
				folderInput = nextFolderId;
				lastSyncedFolderId = nextFolderId;
				hasInitializedFolder = true;
			}
			return;
		}

		if (nextFolderId !== prevSynced) {
			lastSyncedFolderId = nextFolderId;
			if (!editing && currentInput === (prevSynced ?? '')) {
				folderInput = nextFolderId ?? '';
			}
		}
	});

	function formatTimestamp(ms: number | null | undefined): string {
		if (!ms) return 'Never';
		return new Date(ms).toLocaleString();
	}

	function handleStartEditFolder() {
		folderInput = driveConfig?.folderId ?? '';
		lastSyncedFolderId = driveConfig?.folderId ?? null;
		hasInitializedFolder = true;
		isEditingFolder = true;
	}

	function handleCancelEditFolder() {
		folderInput = driveConfig?.folderId ?? '';
		lastSyncedFolderId = driveConfig?.folderId ?? null;
		isEditingFolder = false;
	}

	async function handleSaveDriveFolder(event: SubmitEvent) {
		event.preventDefault();
		onFeedback({});
		if (!folderInput.trim()) {
			onFeedback({ error: 'Enter a Google Drive folder URL or folder ID.' });
			return;
		}
		isSavingFolder = true;
		try {
			const result = await client.mutation(api.slideshow.setDriveFolder, {
				folderInput: folderInput.trim()
			});
			folderInput = result.folderId;
			lastSyncedFolderId = result.folderId;
			hasInitializedFolder = true;
			isEditingFolder = false;
			onFeedback({
				success: `Saved Google Drive folder (${result.folderId}). Click "Sync Drive Folder" to load files.`
			});
		} catch (err) {
			onFeedback({
				error:
					err instanceof Error
						? humanConvexErrorMessage(err)
						: 'Failed to save Google Drive folder.'
			});
		} finally {
			isSavingFolder = false;
		}
	}

	async function handleSyncDrive() {
		onFeedback({});
		isSyncingDrive = true;
		try {
			const res = await client.action(api.slideshowDrive.syncFolder, {});
			const skippedSuffix =
				res.skippedCount > 0 ? ` (${res.skippedCount} unsupported file(s) ignored)` : '';
			onFeedback({
				success: `Synced ${res.syncedCount} media item(s) from Google Drive${skippedSuffix}.`
			});
		} catch (err) {
			onFeedback({
				error:
					err instanceof Error
						? humanConvexErrorMessage(err)
						: 'Failed to sync Google Drive folder.'
			});
		} finally {
			isSyncingDrive = false;
		}
	}
</script>

<Card.Root data-testid="admin-slideshow.drive-bar">
	<Card.Content class="space-y-3 py-3.5">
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

		{#if isCompactMode && driveConfig?.folderId}
			<div class="flex flex-wrap items-center justify-between gap-3">
				<div class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
					<div class="flex items-center gap-1.5 text-sm font-medium">
						<FolderSync class="text-primary size-4 shrink-0" aria-hidden="true" />
						<span>Google Drive Folder</span>
					</div>
					{#if savedFolderUrl}
						<Button
							href={savedFolderUrl}
							target="_blank"
							rel="noopener noreferrer"
							variant="outline"
							size="sm"
							data-testid="admin-slideshow.open-drive-folder"
						>
							<ExternalLink class="mr-1.5 size-3.5" aria-hidden="true" />
							Open Folder
						</Button>
					{/if}
					<code
						class="bg-muted text-muted-foreground max-w-[180px] truncate rounded px-1.5 py-0.5 font-mono text-xs"
						title={driveConfig.folderId}
					>
						{driveConfig.folderId}
					</code>
					<span class="text-muted-foreground text-xs">
						Last synced: {formatTimestamp(driveConfig.lastSyncedAt)}
					</span>
				</div>

				<div class="flex shrink-0 items-center gap-2">
					<Button variant="outline" size="sm" onclick={handleStartEditFolder}>Change Folder</Button>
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
		{:else}
			<div class="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
				<form
					onsubmit={handleSaveDriveFolder}
					class="flex flex-1 flex-col gap-2 sm:flex-row sm:items-end"
				>
					<div class="flex-1 space-y-1">
						<Label for="drive-folder-input" class="flex flex-wrap items-center gap-1.5 text-xs">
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
					<div class="flex flex-wrap items-center gap-2">
						<Button type="submit" variant="outline" size="sm" disabled={isSavingFolder}>
							{isSavingFolder ? 'Saving...' : 'Save Folder'}
						</Button>
						{#if draftFolderUrl}
							<Button
								href={draftFolderUrl}
								target="_blank"
								rel="noopener noreferrer"
								variant="outline"
								size="sm"
								data-testid="admin-slideshow.open-drive-folder"
							>
								<ExternalLink class="mr-1.5 size-3.5" aria-hidden="true" />
								Open Folder
							</Button>
						{/if}
						{#if driveConfig?.folderId}
							<Button type="button" variant="ghost" size="sm" onclick={handleCancelEditFolder}>
								Cancel
							</Button>
						{/if}
					</div>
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
		{/if}
	</Card.Content>
</Card.Root>
