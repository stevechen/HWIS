<script lang="ts">
	import { onMount } from 'svelte';
	import { useConvexClient, useQuery } from 'convex-svelte';
	import { api } from '$convex/_generated/api';
	import type { Id } from '$convex/_generated/dataModel';
	import {
		DEFAULT_IMAGE_DURATION_SEC,
		DEFAULT_LEADERBOARD_DURATION_SEC,
		taiwanDateString,
		type SlideshowSlide
	} from '$convex/shared/slideshow';
	import { formatBytes } from '$convex/shared/slideshow_drive';
	import { Button } from '$lib/components/ui/button';
	import * as Card from '$lib/components/ui/card';
	import { Badge } from '$lib/components/ui/badge';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import {
		AlertTriangle,
		ArrowDown,
		ArrowLeft,
		ArrowUp,
		ExternalLink,
		Eye,
		EyeOff,
		Film,
		FolderSync,
		Image as ImageIcon,
		Plus,
		RefreshCw,
		ShieldOff,
		Trash2,
		Trophy,
		Tv
	} from '@lucide/svelte';

	type AdminSlide = SlideshowSlide & { sourceMissing?: boolean };

	type MediaLibraryItem = {
		_id: Id<'slideshow_media'>;
		driveFileId: string;
		name: string;
		mimeType: string;
		mediaKind: 'image' | 'video';
		sizeBytes: number;
		modifiedTime: string;
		thumbnailUrl?: string;
	};

	const client = useConvexClient();
	const displaysQuery = useQuery(api.displays.list, () => ({}));
	const playlistQuery = useQuery(api.slideshow.getAdminState, () => ({}));
	const driveConfigQuery = useQuery(api.slideshow.getDriveConfig, () => ({}));
	const mediaLibraryQuery = useQuery(api.slideshow.listMediaLibrary, () => ({}));

	const displays = $derived(displaysQuery.data ?? []);
	const slides = $derived<AdminSlide[]>(playlistQuery.data?.slides ?? []);
	const boards = $derived(
		playlistQuery.data?.boards ?? { housesEnabled: true, classesEnabled: true }
	);
	const driveConfig = $derived(driveConfigQuery.data);
	const mediaItems = $derived<MediaLibraryItem[]>(mediaLibraryQuery.data?.items ?? []);
	let nowMs = $state(Date.now());
	const taiwanToday = $derived(taiwanDateString(nowMs));

	onMount(() => {
		const id = setInterval(() => {
			nowMs = Date.now();
		}, 60_000);
		return () => clearInterval(id);
	});

	let failedThumbnails = $state<Record<string, boolean>>({});

	let pairingCode = $state('');
	let displayName = $state('');
	let folderInput = $state('');
	let folderInitialized = $state(false);
	let isApproving = $state(false);
	let revokingId = $state<Id<'displays'> | null>(null);
	let busySlideId = $state<string | null>(null);
	let isAddingBoard = $state(false);
	let addingMediaId = $state<string | null>(null);
	let isSavingFolder = $state(false);
	let isSyncingDrive = $state(false);
	let feedbackError = $state('');
	let feedbackSuccess = $state('');

	$effect(() => {
		if (!folderInitialized && driveConfig?.folderId) {
			folderInput = driveConfig.folderId;
			folderInitialized = true;
		}
	});

	function formatTimestamp(ms: number | null | undefined): string {
		if (!ms) return 'Never';
		return new Date(ms).toLocaleString();
	}

	function slideKindLabel(kind: SlideshowSlide['kind']): string {
		switch (kind) {
			case 'leaderboard_houses':
				return 'House Points';
			case 'leaderboard_classes':
				return 'Class Leaderboard';
			case 'image':
				return 'Image';
			case 'video':
				return 'Video';
		}
	}

	function slideStatusBadge(slide: AdminSlide): {
		label: string;
		variant: 'active' | 'muted' | 'warn';
	} {
		if (slide.sourceMissing) return { label: 'Source Missing in Drive', variant: 'warn' };
		if (!slide.enabled) return { label: 'Paused', variant: 'muted' };
		if (slide.kind === 'leaderboard_houses' && !boards.housesEnabled) {
			return { label: 'Board Disabled', variant: 'warn' };
		}
		if (slide.kind === 'leaderboard_classes' && !boards.classesEnabled) {
			return { label: 'Board Disabled', variant: 'warn' };
		}
		if (slide.startDate && taiwanToday < slide.startDate) {
			return { label: `Starts ${slide.startDate}`, variant: 'muted' };
		}
		if (slide.endDate && taiwanToday > slide.endDate) {
			return { label: `Expired ${slide.endDate}`, variant: 'warn' };
		}
		return { label: 'Active', variant: 'active' };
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
			feedbackError = err instanceof Error ? err.message : 'Failed to save Google Drive folder.';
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
			feedbackError = err instanceof Error ? err.message : 'Failed to sync Google Drive folder.';
		} finally {
			isSyncingDrive = false;
		}
	}

	async function handleAddMediaItem(item: MediaLibraryItem) {
		feedbackError = '';
		feedbackSuccess = '';
		addingMediaId = item.driveFileId;
		try {
			await client.mutation(api.slideshow.addSlide, {
				kind: item.mediaKind,
				title: item.name,
				driveFileId: item.driveFileId,
				mimeType: item.mimeType,
				durationSec: item.mediaKind === 'video' ? 0 : DEFAULT_IMAGE_DURATION_SEC
			});
			feedbackSuccess = `Added "${item.name}" to the slideshow playlist.`;
		} catch (err) {
			feedbackError = err instanceof Error ? err.message : 'Failed to add media item.';
		} finally {
			addingMediaId = null;
		}
	}

	async function handleApprovePairing(event: SubmitEvent) {
		event.preventDefault();
		feedbackError = '';
		feedbackSuccess = '';

		const code = pairingCode.trim();
		const name = displayName.trim();
		if (!code || !name) {
			feedbackError = 'Enter both the 6-digit pairing code and a display name.';
			return;
		}

		isApproving = true;
		try {
			const result = await client.mutation(api.displays.approvePairing, { code, name });
			feedbackSuccess = `Paired "${result.name}". The screen will connect automatically.`;
			pairingCode = '';
			displayName = '';
		} catch (err) {
			feedbackError = err instanceof Error ? err.message : 'Failed to approve pairing code.';
		} finally {
			isApproving = false;
		}
	}

	async function handleRevoke(displayId: Id<'displays'>, name: string) {
		feedbackError = '';
		feedbackSuccess = '';
		revokingId = displayId;
		try {
			await client.mutation(api.displays.revoke, { displayId });
			feedbackSuccess = `Revoked "${name}". The screen has been disconnected.`;
		} catch (err) {
			feedbackError = err instanceof Error ? err.message : 'Failed to revoke display.';
		} finally {
			revokingId = null;
		}
	}

	async function handleAddLeaderboard(kind: 'leaderboard_houses' | 'leaderboard_classes') {
		feedbackError = '';
		feedbackSuccess = '';
		isAddingBoard = true;
		const title = kind === 'leaderboard_houses' ? 'House Points' : 'Class Leaderboard';
		try {
			await client.mutation(api.slideshow.addSlide, {
				kind,
				title,
				durationSec: DEFAULT_LEADERBOARD_DURATION_SEC
			});
			feedbackSuccess = `Added "${title}" to the slideshow playlist.`;
		} catch (err) {
			feedbackError = err instanceof Error ? err.message : 'Failed to add slide.';
		} finally {
			isAddingBoard = false;
		}
	}

	async function handleToggleSlide(slide: AdminSlide) {
		feedbackError = '';
		feedbackSuccess = '';
		busySlideId = slide.id;
		try {
			await client.mutation(api.slideshow.updateSlide, {
				slideId: slide.id,
				enabled: !slide.enabled
			});
		} catch (err) {
			feedbackError = err instanceof Error ? err.message : 'Failed to update slide.';
		} finally {
			busySlideId = null;
		}
	}

	async function handleUpdateDuration(slide: AdminSlide, rawValue: string) {
		const parsed = Number.parseInt(rawValue, 10);
		if (!Number.isInteger(parsed) || parsed === slide.durationSec) return;
		feedbackError = '';
		feedbackSuccess = '';
		busySlideId = slide.id;
		try {
			await client.mutation(api.slideshow.updateSlide, {
				slideId: slide.id,
				durationSec: parsed
			});
		} catch (err) {
			feedbackError = err instanceof Error ? err.message : 'Failed to update slide duration.';
		} finally {
			busySlideId = null;
		}
	}

	async function handleUpdateDate(
		slide: AdminSlide,
		field: 'startDate' | 'endDate',
		rawValue: string
	) {
		feedbackError = '';
		feedbackSuccess = '';
		busySlideId = slide.id;
		try {
			await client.mutation(api.slideshow.updateSlide, {
				slideId: slide.id,
				[field]: rawValue.trim() ? rawValue.trim() : null
			});
		} catch (err) {
			feedbackError = err instanceof Error ? err.message : 'Failed to update slide schedule.';
		} finally {
			busySlideId = null;
		}
	}

	async function handleMoveSlide(index: number, delta: -1 | 1) {
		const targetIndex = index + delta;
		if (targetIndex < 0 || targetIndex >= slides.length) return;
		const nextOrder = slides.map((s) => s.id);
		const [moved] = nextOrder.splice(index, 1);
		nextOrder.splice(targetIndex, 0, moved);

		feedbackError = '';
		feedbackSuccess = '';
		busySlideId = moved;
		try {
			await client.mutation(api.slideshow.reorderSlides, { slideIds: nextOrder });
		} catch (err) {
			feedbackError = err instanceof Error ? err.message : 'Failed to reorder slides.';
		} finally {
			busySlideId = null;
		}
	}

	async function handleRemoveSlide(slide: AdminSlide) {
		feedbackError = '';
		feedbackSuccess = '';
		busySlideId = slide.id;
		try {
			await client.mutation(api.slideshow.removeSlide, { slideId: slide.id });
			feedbackSuccess = `Removed "${slide.title}" from the playlist.`;
		} catch (err) {
			feedbackError = err instanceof Error ? err.message : 'Failed to remove slide.';
		} finally {
			busySlideId = null;
		}
	}
</script>

<svelte:head>
	<title>Slideshow Display - HWIS Admin</title>
</svelte:head>

<div class="mx-auto max-w-5xl space-y-6 p-6 md:p-8" data-testid="admin-slideshow.root">
	<div class="flex flex-wrap items-center justify-between gap-4">
		<div class="flex items-center gap-3">
			<a href="/admin">
				<Button variant="outline" size="sm">
					<ArrowLeft class="mr-1.5 size-4" />
					Back to Admin
				</Button>
			</a>
			<div>
				<h1 class="text-2xl font-bold tracking-tight">Slideshow Display</h1>
				<p class="text-muted-foreground text-sm">
					Manage the shared lobby HDTV playlist, school Google Drive media library, and paired
					displays.
				</p>
			</div>
		</div>
		<a href="/display/slideshow" target="_blank" rel="noopener noreferrer">
			<Button variant="outline" size="sm">
				<ExternalLink class="mr-1.5 size-4" />
				Open Display Page
			</Button>
		</a>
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

	<!-- Shared Playlist Section -->
	<Card.Root data-testid="admin-slideshow.playlist-card">
		<Card.Header>
			<div class="flex flex-wrap items-center justify-between gap-3">
				<div>
					<div class="flex items-center gap-2">
						<Trophy class="text-primary size-5" />
						<Card.Title>Slideshow Playlist</Card.Title>
					</div>
					<Card.Description>
						All paired TVs mirror this playlist in real time. Schedule dates use Asia/Taipei time.
					</Card.Description>
				</div>
				<div class="flex flex-wrap gap-2">
					<Button
						size="sm"
						variant="outline"
						disabled={isAddingBoard}
						onclick={() => void handleAddLeaderboard('leaderboard_houses')}
					>
						<Plus class="mr-1.5 size-4" />
						Add House Points
					</Button>
					<Button
						size="sm"
						variant="outline"
						disabled={isAddingBoard}
						onclick={() => void handleAddLeaderboard('leaderboard_classes')}
					>
						<Plus class="mr-1.5 size-4" />
						Add Class Leaderboard
					</Button>
				</div>
			</div>
		</Card.Header>
		<Card.Content>
			{#if playlistQuery.isLoading}
				<p class="text-muted-foreground py-6 text-center text-sm">Loading playlist...</p>
			{:else if slides.length === 0}
				<p class="text-muted-foreground py-6 text-center text-sm">
					No slides in the playlist yet. Add a leaderboard slide above or add media from the Media
					Library below.
				</p>
			{:else}
				<div class="divide-y">
					{#each slides as slide, index (slide.id)}
						{@const status = slideStatusBadge(slide)}
						<div
							class="flex flex-col gap-3 py-4 md:flex-row md:items-center md:justify-between"
							data-testid="admin-slideshow.slide-row"
							data-slide-id={slide.id}
						>
							<div class="space-y-1.5">
								<div class="flex flex-wrap items-center gap-2">
									<span class="text-muted-foreground font-mono text-xs">#{index + 1}</span>
									<span class="font-medium">{slide.title}</span>
									<Badge variant="outline">{slideKindLabel(slide.kind)}</Badge>
									{#if status.variant === 'active'}
										<Badge class="border-transparent bg-emerald-600 text-white"
											>{status.label}</Badge
										>
									{:else if status.variant === 'warn'}
										<Badge class="border-transparent bg-amber-500 text-white">
											{#if slide.sourceMissing}
												<AlertTriangle class="mr-1 size-3" />
											{/if}
											{status.label}
										</Badge>
									{:else}
										<Badge variant="secondary">{status.label}</Badge>
									{/if}
								</div>

								<div class="flex flex-wrap items-center gap-3 text-xs">
									{#if slide.kind === 'video'}
										<span class="text-muted-foreground">Plays full video (unmuted)</span>
									{:else}
										<label class="flex items-center gap-1.5">
											<span class="text-muted-foreground">Duration (sec):</span>
											<input
												type="number"
												min="3"
												max="3600"
												value={slide.durationSec}
												disabled={busySlideId === slide.id}
												aria-label={`Duration in seconds for ${slide.title}`}
												onchange={(e) => void handleUpdateDuration(slide, e.currentTarget.value)}
												class="border-input bg-background w-20 rounded-md border px-2 py-1 text-xs"
											/>
										</label>
									{/if}

									<label class="flex items-center gap-1.5">
										<span class="text-muted-foreground">Start:</span>
										<input
											type="date"
											value={slide.startDate ?? ''}
											disabled={busySlideId === slide.id}
											aria-label={`Start date for ${slide.title}`}
											onchange={(e) =>
												void handleUpdateDate(slide, 'startDate', e.currentTarget.value)}
											class="border-input bg-background rounded-md border px-2 py-1 text-xs"
										/>
									</label>

									<label class="flex items-center gap-1.5">
										<span class="text-muted-foreground">End:</span>
										<input
											type="date"
											value={slide.endDate ?? ''}
											disabled={busySlideId === slide.id}
											aria-label={`End date for ${slide.title}`}
											onchange={(e) =>
												void handleUpdateDate(slide, 'endDate', e.currentTarget.value)}
											class="border-input bg-background rounded-md border px-2 py-1 text-xs"
										/>
									</label>
								</div>
							</div>

							<div class="flex items-center gap-1.5">
								<Button
									variant="outline"
									size="sm"
									disabled={index === 0 || busySlideId === slide.id}
									aria-label={`Move ${slide.title} up`}
									onclick={() => void handleMoveSlide(index, -1)}
								>
									<ArrowUp class="size-4" />
								</Button>
								<Button
									variant="outline"
									size="sm"
									disabled={index === slides.length - 1 || busySlideId === slide.id}
									aria-label={`Move ${slide.title} down`}
									onclick={() => void handleMoveSlide(index, 1)}
								>
									<ArrowDown class="size-4" />
								</Button>
								<Button
									variant="outline"
									size="sm"
									disabled={busySlideId === slide.id}
									aria-label={slide.enabled ? `Pause ${slide.title}` : `Enable ${slide.title}`}
									onclick={() => void handleToggleSlide(slide)}
								>
									{#if slide.enabled}
										<EyeOff class="size-4" />
									{:else}
										<Eye class="size-4" />
									{/if}
								</Button>
								<Button
									variant="destructive"
									size="sm"
									disabled={busySlideId === slide.id}
									aria-label={`Remove ${slide.title}`}
									onclick={() => void handleRemoveSlide(slide)}
								>
									<Trash2 class="size-4" />
								</Button>
							</div>
						</div>
					{/each}
				</div>
			{/if}
		</Card.Content>
	</Card.Root>

	<!-- Google Drive Media Library Section -->
	<Card.Root data-testid="admin-slideshow.media-library-card">
		<Card.Header>
			<div class="flex flex-wrap items-center justify-between gap-3">
				<div>
					<div class="flex items-center gap-2">
						<FolderSync class="text-primary size-5" />
						<Card.Title>Google Drive Media Library</Card.Title>
					</div>
					<Card.Description>
						Share a school Google Drive folder as Viewer with
						<code class="bg-muted rounded px-1.5 py-0.5 text-xs">
							{driveConfig?.serviceAccountEmail ?? 'hwis-tv-media service account'}
						</code>. Files stay in this library until you add them to the Playlist.
					</Card.Description>
				</div>
				<Button
					size="sm"
					disabled={isSyncingDrive || !driveConfig?.folderId}
					onclick={() => void handleSyncDrive()}
				>
					<RefreshCw class="mr-1.5 size-4 {isSyncingDrive ? 'animate-spin' : ''}" />
					{isSyncingDrive ? 'Syncing...' : 'Sync Drive Folder'}
				</Button>
			</div>
		</Card.Header>
		<Card.Content class="space-y-4">
			<form onsubmit={handleSaveDriveFolder} class="flex flex-col gap-3 sm:flex-row sm:items-end">
				<div class="flex-1 space-y-1.5">
					<Label for="drive-folder-input">Google Drive Folder URL or ID</Label>
					<Input
						id="drive-folder-input"
						bind:value={folderInput}
						placeholder="https://drive.google.com/drive/folders/..."
					/>
				</div>
				<Button type="submit" variant="outline" disabled={isSavingFolder}>
					{isSavingFolder ? 'Saving...' : 'Save Folder'}
				</Button>
			</form>

			{#if driveConfig?.lastSyncedAt}
				<p class="text-muted-foreground text-xs">
					Last synced: {formatTimestamp(driveConfig.lastSyncedAt)}
				</p>
			{/if}

			{#if mediaLibraryQuery.isLoading}
				<p class="text-muted-foreground py-4 text-center text-sm">Loading media library...</p>
			{:else if mediaItems.length === 0}
				<p class="text-muted-foreground py-4 text-center text-sm">
					No synced photos or videos yet. Save your shared folder URL above and click "Sync Drive
					Folder".
				</p>
			{:else}
				<div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
					{#each mediaItems as item (item.driveFileId)}
						<div
							class="flex flex-col justify-between gap-3 rounded-lg border p-3"
							data-testid="admin-slideshow.media-item"
							data-drive-file-id={item.driveFileId}
						>
							<div class="space-y-2">
								<div
									class="bg-muted flex aspect-video items-center justify-center overflow-hidden rounded-md"
								>
									{#if item.thumbnailUrl && !failedThumbnails[item.driveFileId]}
										<img
											src={item.thumbnailUrl}
											alt={item.name}
											referrerpolicy="no-referrer"
											class="size-full object-cover"
											loading="lazy"
											onerror={() => {
												failedThumbnails[item.driveFileId] = true;
											}}
										/>
									{:else if item.mediaKind === 'video'}
										<Film class="text-muted-foreground size-8" aria-hidden="true" />
									{:else}
										<ImageIcon class="text-muted-foreground size-8" aria-hidden="true" />
									{/if}
								</div>
								<div>
									<p class="truncate text-sm font-medium" title={item.name}>{item.name}</p>
									<div class="mt-1 flex items-center gap-2 text-xs">
										<Badge variant="outline">
											{item.mediaKind === 'video' ? 'Video' : 'Image'}
										</Badge>
										<span class="text-muted-foreground">{formatBytes(item.sizeBytes)}</span>
									</div>
								</div>
							</div>
							<Button
								size="sm"
								variant="outline"
								disabled={addingMediaId === item.driveFileId}
								onclick={() => void handleAddMediaItem(item)}
							>
								<Plus class="mr-1.5 size-4" />
								{addingMediaId === item.driveFileId ? 'Adding...' : 'Add to Playlist'}
							</Button>
						</div>
					{/each}
				</div>
			{/if}
		</Card.Content>
	</Card.Root>

	<!-- Pair New Display Section -->
	<Card.Root>
		<Card.Header>
			<div class="flex items-center gap-2">
				<Tv class="text-primary size-5" />
				<Card.Title>Pair a New Display</Card.Title>
			</div>
			<Card.Description>
				Open <code class="bg-muted rounded px-1.5 py-0.5 text-xs">/display/slideshow</code> on the Raspberry
				Pi and enter the 6-digit code shown on screen.
			</Card.Description>
		</Card.Header>
		<Card.Content>
			<form onsubmit={handleApprovePairing} class="grid grid-cols-1 gap-4 md:grid-cols-3">
				<div class="space-y-1.5">
					<Label for="pairing-code">6-Digit Pairing Code</Label>
					<Input
						id="pairing-code"
						bind:value={pairingCode}
						placeholder="e.g. 482-917"
						autocomplete="off"
						required
					/>
				</div>
				<div class="space-y-1.5">
					<Label for="display-name">Display Name</Label>
					<Input
						id="display-name"
						bind:value={displayName}
						placeholder="e.g. Main Lobby TV"
						required
					/>
				</div>
				<div class="flex items-end">
					<Button type="submit" disabled={isApproving} class="w-full">
						{isApproving ? 'Approving...' : 'Approve Display'}
					</Button>
				</div>
			</form>
		</Card.Content>
	</Card.Root>

	<!-- Paired Displays Section -->
	<Card.Root>
		<Card.Header>
			<Card.Title>Paired Displays</Card.Title>
			<Card.Description>
				Revoking a display immediately disconnects it and returns the TV to the pairing screen.
			</Card.Description>
		</Card.Header>
		<Card.Content>
			{#if displaysQuery.isLoading}
				<p class="text-muted-foreground py-6 text-center text-sm">Loading paired displays...</p>
			{:else if displays.length === 0}
				<p class="text-muted-foreground py-6 text-center text-sm">
					No displays have been paired yet.
				</p>
			{:else}
				<div class="divide-y">
					{#each displays as display (display._id)}
						<div
							class="flex flex-wrap items-center justify-between gap-4 py-3"
							data-testid="admin-slideshow.display-row"
						>
							<div class="space-y-1">
								<div class="flex items-center gap-2">
									<span class="font-medium">{display.name}</span>
									{#if display.status === 'active'}
										<Badge class="border-transparent bg-emerald-600 text-white">Active</Badge>
									{:else}
										<Badge variant="secondary">Revoked</Badge>
									{/if}
								</div>
								<p class="text-muted-foreground text-xs">
									Paired: {formatTimestamp(display.createdAt)} · Last seen: {formatTimestamp(
										display.lastSeenAt
									)}
								</p>
							</div>
							{#if display.status === 'active'}
								<Button
									variant="destructive"
									size="sm"
									disabled={revokingId === display._id}
									onclick={() => void handleRevoke(display._id, display.name)}
								>
									<ShieldOff class="mr-1.5 size-4" />
									{revokingId === display._id ? 'Revoking...' : 'Revoke'}
								</Button>
							{/if}
						</div>
					{/each}
				</div>
			{/if}
		</Card.Content>
	</Card.Root>
</div>
