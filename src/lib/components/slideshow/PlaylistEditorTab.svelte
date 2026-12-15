<script lang="ts">
	import { untrack } from 'svelte';
	import { browser } from '$app/environment';
	import { useConvexClient } from 'convex-svelte';
	import { api } from '$convex/_generated/api';
	import type { Id } from '$convex/_generated/dataModel';
	import {
		DEFAULT_BLOCKED_DISPLAY_ORIGINS,
		DEFAULT_IMAGE_DURATION_SEC,
		DEFAULT_LEADERBOARD_DURATION_SEC,
		DEFAULT_PLAYLIST_NAME,
		DEFAULT_URL_DURATION_SEC,
		MAX_SLIDESHOW_URL_NOTE_LENGTH,
		MAX_SLIDESHOW_URL_TITLE_LENGTH,
		MAX_SLIDE_DURATION_SEC,
		MIN_SLIDE_DURATION_SEC,
		defaultDurationForKind,
		extractUrlHostname,
		normalizeShowcaseUrl,
		pickUrlSlideFields,
		slideUniqueKey,
		type SlideKind
	} from '$convex/shared/slideshow';
	import { formatBytes } from '$convex/shared/slideshow_drive';
	import { humanConvexErrorMessage } from '$lib/convex-error';
	import { Button } from '$lib/components/ui/button';
	import * as Card from '$lib/components/ui/card';
	import * as Dialog from '$lib/components/ui/dialog';
	import { Badge } from '$lib/components/ui/badge';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import {
		AlertTriangle,
		ArrowDown,
		ArrowUp,
		Copy,
		ExternalLink,
		Film,
		Globe,
		GripVertical,
		Image as ImageIcon,
		Pencil,
		Plus,
		RefreshCw,
		RotateCcw,
		Save,
		Star,
		Trash2,
		Trophy
	} from '@lucide/svelte';
	import type {
		AdminMediaItem,
		AdminPlaylist,
		AdminSlide,
		AdminUrlItem,
		BoardFlags,
		BoardThumbnails
	} from './types';

	type Props = {
		playlists: readonly AdminPlaylist[];
		mediaItems: readonly AdminMediaItem[];
		urlItems?: readonly AdminUrlItem[];
		boards: BoardFlags;
		boardThumbnails: BoardThumbnails;
		isLoading: boolean;
		mediaLoading: boolean;
		urlsLoading?: boolean;
		onFeedback: (result: { error?: string; success?: string }) => void;
	};

	const NEW_PLAYLIST_VALUE = '__new__';

	let {
		playlists,
		mediaItems,
		urlItems = [],
		boards,
		boardThumbnails,
		isLoading,
		mediaLoading,
		urlsLoading = false,
		onFeedback
	}: Props = $props();

	const client = useConvexClient();

	let selectedPlaylistId = $state<Id<'slideshow_playlists'> | typeof NEW_PLAYLIST_VALUE | null>(
		null
	);
	let draftName = $state(DEFAULT_PLAYLIST_NAME);
	let draftSlides = $state<AdminSlide[]>([]);
	let baselineSignature = $state('');
	let syncedPlaylistKey = $state('');

	let failedThumbnails = $state<Record<string, boolean>>({});
	let draggedIndex = $state<number | null>(null);
	let dragOverIndex = $state<number | null>(null);

	let isSaving = $state(false);
	let isBusyAction = $state(false);

	// Confirmation dialog when switching playlists with unsaved edits
	let pendingSwitchAction = $state<(() => void) | null>(null);
	let discardDialogOpen = $state(false);

	// Save-as-new dialog
	let saveAsDialogOpen = $state(false);
	let saveAsName = $state('');

	// Add / Edit Web URL dialog
	let urlDialogOpen = $state(false);
	let editingUrlItem = $state<AdminUrlItem | null>(null);
	let urlFormTitle = $state('');
	let urlFormUrl = $state('');
	let urlFormNote = $state('');
	let urlFormError = $state('');
	let isSubmittingUrl = $state(false);
	let refreshingUrlId = $state<Id<'slideshow_urls'> | null>(null);
	let previewBoxWidth = $state(0);
	let previewLoaded = $state(false);

	$effect(() => {
		void urlPreviewValidation.validUrl;
		void urlDialogOpen;
		previewLoaded = false;
	});

	function computeSignature(name: string, slides: readonly AdminSlide[]): string {
		const slideSig = slides
			.map((s) => `${slideUniqueKey(s)}:${s.durationSec}:${s.title}:${s.url ?? ''}`)
			.join('|');
		return `${name.trim()}::${slideSig}`;
	}

	const currentSignature = $derived(computeSignature(draftName, draftSlides));
	const isDirty = $derived(syncedPlaylistKey !== '' && currentSignature !== baselineSignature);

	const selectedPlaylist = $derived<AdminPlaylist | null>(
		selectedPlaylistId && selectedPlaylistId !== NEW_PLAYLIST_VALUE
			? (playlists.find((p) => p._id === selectedPlaylistId) ?? null)
			: null
	);

	const mediaByDriveId = $derived(new Map(mediaItems.map((m) => [m.driveFileId, m])));
	const urlById = $derived(new Map<string, AdminUrlItem>(urlItems.map((u) => [u._id, u])));
	const urlByUrl = $derived(new Map<string, AdminUrlItem>(urlItems.map((u) => [u.url, u])));

	const urlPreviewValidation = $derived.by(() => {
		const raw = urlFormUrl.trim();
		if (!raw) {
			return { validUrl: null as string | null, error: '' };
		}
		try {
			const blockedOrigins = [
				...DEFAULT_BLOCKED_DISPLAY_ORIGINS,
				...(browser ? [window.location.origin] : [])
			];
			const normalized = normalizeShowcaseUrl(raw, { blockedOrigins });
			return { validUrl: normalized, error: '' };
		} catch (err) {
			return {
				validUrl: null,
				error: err instanceof Error ? err.message : 'Enter a valid https:// URL'
			};
		}
	});

	function loadPlaylistIntoDraft(playlist: AdminPlaylist) {
		const slidesCopy = playlist.slides.map((s) => ({ ...s }));
		selectedPlaylistId = playlist._id;
		draftName = playlist.name;
		draftSlides = slidesCopy;
		baselineSignature = computeSignature(playlist.name, slidesCopy);
		syncedPlaylistKey = `${playlist._id}:${playlist.updatedAt}`;
	}

	function startNewPlaylistDraft(initialName = '') {
		const fallbackName =
			initialName.trim() || (playlists.length === 0 ? DEFAULT_PLAYLIST_NAME : 'New Playlist');
		selectedPlaylistId = NEW_PLAYLIST_VALUE;
		draftName = fallbackName;
		draftSlides = [];
		baselineSignature = computeSignature(fallbackName, []);
		syncedPlaylistKey = NEW_PLAYLIST_VALUE;
	}

	// Keep selection and clean drafts synchronized with reactive Convex playlist updates.
	$effect(() => {
		if (isLoading) return;
		const dirty = untrack(() => isDirty);
		const currentSel = untrack(() => selectedPlaylistId);
		const lastSync = untrack(() => syncedPlaylistKey);

		if (playlists.length === 0) {
			if (currentSel === null) {
				startNewPlaylistDraft(DEFAULT_PLAYLIST_NAME);
			}
			return;
		}

		if (currentSel === NEW_PLAYLIST_VALUE) {
			return;
		}

		const match = currentSel ? playlists.find((p) => p._id === currentSel) : null;
		const target = match ?? playlists.find((p) => p.isDefault) ?? playlists[0];
		const targetSyncKey = `${target._id}:${target.updatedAt}`;

		if (!match || (!dirty && targetSyncKey !== lastSync)) {
			loadPlaylistIntoDraft(target);
		}
	});

	const selectedKeySet = $derived(new Set(draftSlides.map((s) => slideUniqueKey(s))));

	type AvailableLeaderboard = {
		kind: 'leaderboard_houses' | 'leaderboard_classes';
		title: string;
		enabled: boolean;
		thumbnailUrl: string | null;
	};

	const availableLeaderboards = $derived.by<AvailableLeaderboard[]>(() => {
		const all: AvailableLeaderboard[] = [
			{
				kind: 'leaderboard_houses',
				title: 'House Points',
				enabled: boards.housesEnabled,
				thumbnailUrl: boardThumbnails.houses
			},
			{
				kind: 'leaderboard_classes',
				title: 'Class Leaderboard',
				enabled: boards.classesEnabled,
				thumbnailUrl: boardThumbnails.classes
			}
		];
		return all.filter((b) => !selectedKeySet.has(slideUniqueKey({ kind: b.kind })));
	});

	const availableMedia = $derived(
		mediaItems.filter(
			(item) =>
				!selectedKeySet.has(slideUniqueKey({ kind: item.mediaKind, driveFileId: item.driveFileId }))
		)
	);

	const selectedUrlSet = $derived(
		new Set(draftSlides.filter((s) => s.kind === 'url' && s.url).map((s) => s.url!))
	);

	const availableUrls = $derived(
		urlItems.filter(
			(item) =>
				!selectedKeySet.has(slideUniqueKey({ kind: 'url', urlId: item._id, url: item.url })) &&
				!selectedUrlSet.has(item.url)
		)
	);

	function requestWithUnsavedGuard(action: () => void) {
		if (!isDirty) {
			action();
			return;
		}
		pendingSwitchAction = action;
		discardDialogOpen = true;
	}

	function confirmDiscardAndContinue() {
		const action = pendingSwitchAction;
		pendingSwitchAction = null;
		discardDialogOpen = false;
		action?.();
	}

	function cancelDiscard() {
		pendingSwitchAction = null;
		discardDialogOpen = false;
	}

	function handleSelectPlaylistChange(event: Event & { currentTarget: HTMLSelectElement }) {
		const rawValue = event.currentTarget.value;
		if (rawValue === NEW_PLAYLIST_VALUE) {
			if (isDirty) {
				event.currentTarget.value = selectedPlaylistId ?? NEW_PLAYLIST_VALUE;
			}
			requestWithUnsavedGuard(() => startNewPlaylistDraft());
			return;
		}
		const target = playlists.find((p) => p._id === rawValue);
		if (!target || target._id === selectedPlaylistId) return;
		if (isDirty) {
			event.currentTarget.value = selectedPlaylistId ?? NEW_PLAYLIST_VALUE;
		}
		requestWithUnsavedGuard(() => loadPlaylistIntoDraft(target));
	}

	function handleStartNewPlaylist() {
		requestWithUnsavedGuard(() => startNewPlaylistDraft());
	}

	function handleDiscardDraft() {
		if (selectedPlaylist) {
			loadPlaylistIntoDraft(selectedPlaylist);
		} else {
			startNewPlaylistDraft(playlists.length === 0 ? DEFAULT_PLAYLIST_NAME : 'New Playlist');
		}
		onFeedback({});
	}

	function slideKindLabel(kind: SlideKind): string {
		switch (kind) {
			case 'leaderboard_houses':
				return 'House Points';
			case 'leaderboard_classes':
				return 'Class Leaderboard';
			case 'image':
				return 'Image';
			case 'video':
				return 'Video';
			case 'url':
				return 'Web URL';
		}
	}

	function resolveSlideThumbnail(slide: AdminSlide): string | null {
		if (slide.kind === 'leaderboard_houses') return boardThumbnails.houses;
		if (slide.kind === 'leaderboard_classes') return boardThumbnails.classes;
		if (slide.kind === 'url') {
			const item =
				(slide.urlId ? urlById.get(slide.urlId) : undefined) ??
				(slide.url ? urlByUrl.get(slide.url) : undefined);
			return item?.thumbnailUrl ?? null;
		}
		if (slide.driveFileId) {
			return mediaByDriveId.get(slide.driveFileId)?.thumbnailUrl ?? null;
		}
		return null;
	}

	function isBoardDisabledForSlide(slide: AdminSlide): boolean {
		if (slide.kind === 'leaderboard_houses') return !boards.housesEnabled;
		if (slide.kind === 'leaderboard_classes') return !boards.classesEnabled;
		return false;
	}

	function checkMediaItem(item: AdminMediaItem) {
		const key = slideUniqueKey({ kind: item.mediaKind, driveFileId: item.driveFileId });
		if (selectedKeySet.has(key)) return;
		draftSlides = [
			...draftSlides,
			{
				id: `draft_${item.driveFileId}_${Date.now()}`,
				kind: item.mediaKind,
				title: item.name,
				driveFileId: item.driveFileId,
				mimeType: item.mimeType,
				durationSec: defaultDurationForKind(item.mediaKind),
				enabled: true,
				sourceMissing: false
			}
		];
	}

	function checkUrlItem(item: AdminUrlItem) {
		const key = slideUniqueKey({ kind: 'url', urlId: item._id, url: item.url });
		if (selectedKeySet.has(key) || selectedUrlSet.has(item.url)) return;
		draftSlides = [
			...draftSlides,
			{
				id: `draft_url_${item._id}_${Date.now()}`,
				kind: 'url',
				title: item.title,
				url: item.url,
				urlId: item._id,
				durationSec: defaultDurationForKind('url'),
				enabled: true
			}
		];
	}

	function checkLeaderboard(board: AvailableLeaderboard) {
		const key = slideUniqueKey({ kind: board.kind });
		if (selectedKeySet.has(key)) return;
		draftSlides = [
			...draftSlides,
			{
				id: `draft_${board.kind}_${Date.now()}`,
				kind: board.kind,
				title: board.title,
				durationSec: DEFAULT_LEADERBOARD_DURATION_SEC,
				enabled: true
			}
		];
	}

	function uncheckSlide(index: number) {
		draftSlides = draftSlides.filter((_, idx) => idx !== index);
	}

	function updateSlideDuration(index: number, rawValue: string) {
		const parsed = Number.parseInt(rawValue, 10);
		if (!Number.isFinite(parsed)) return;
		const next = [...draftSlides];
		next[index] = { ...next[index], durationSec: parsed };
		draftSlides = next;
	}

	function moveSlide(fromIndex: number, toIndex: number) {
		if (
			fromIndex === toIndex ||
			fromIndex < 0 ||
			toIndex < 0 ||
			fromIndex >= draftSlides.length ||
			toIndex >= draftSlides.length
		) {
			return;
		}
		const next = [...draftSlides];
		const [moved] = next.splice(fromIndex, 1);
		next.splice(toIndex, 0, moved);
		draftSlides = next;
	}

	function handleDragStart(event: DragEvent, index: number) {
		draggedIndex = index;
		if (event.dataTransfer) {
			event.dataTransfer.effectAllowed = 'move';
			event.dataTransfer.setData('text/plain', String(index));
		}
	}

	function handleDragOver(event: DragEvent, index: number) {
		event.preventDefault();
		if (event.dataTransfer) {
			event.dataTransfer.dropEffect = 'move';
		}
		dragOverIndex = index;
	}

	function handleDrop(event: DragEvent, targetIndex: number) {
		event.preventDefault();
		const sourceIndex =
			draggedIndex !== null
				? draggedIndex
				: Number.parseInt(event.dataTransfer?.getData('text/plain') ?? '', 10);
		if (Number.isInteger(sourceIndex) && sourceIndex >= 0) {
			moveSlide(sourceIndex, targetIndex);
		}
		draggedIndex = null;
		dragOverIndex = null;
	}

	function handleDragEnd() {
		draggedIndex = null;
		dragOverIndex = null;
	}

	function toSlidePayload(slides: readonly AdminSlide[]) {
		return slides.map((slide) => ({
			id: slide.id,
			kind: slide.kind,
			title: slide.title,
			...(slide.driveFileId ? { driveFileId: slide.driveFileId } : {}),
			...(slide.mimeType ? { mimeType: slide.mimeType } : {}),
			...pickUrlSlideFields(slide.kind, slide.url, slide.urlId),
			durationSec: slide.kind === 'video' ? 0 : slide.durationSec
		}));
	}

	function preserveSourceMissing(
		savedSlides: readonly AdminSlide[],
		referenceSlides: readonly AdminSlide[]
	): AdminSlide[] {
		const missingKeys = new Set(
			referenceSlides.filter((s) => s.sourceMissing).map((s) => slideUniqueKey(s))
		);
		return savedSlides.map((s) => ({
			...s,
			sourceMissing: missingKeys.has(slideUniqueKey(s))
		}));
	}

	async function handleSavePlaylist() {
		onFeedback({});
		const trimmedName = draftName.trim();
		if (!trimmedName) {
			onFeedback({ error: 'Enter a playlist name before saving.' });
			return;
		}
		isSaving = true;
		try {
			const saved = await client.mutation(api.slideshow.savePlaylist, {
				...(selectedPlaylist ? { playlistId: selectedPlaylist._id } : {}),
				name: trimmedName,
				slides: toSlidePayload(draftSlides)
			});
			loadPlaylistIntoDraft({
				...saved,
				slides: preserveSourceMissing(saved.slides, draftSlides)
			});
			onFeedback({ success: `Saved playlist "${saved.name}".` });
		} catch (err) {
			onFeedback({
				error: err instanceof Error ? humanConvexErrorMessage(err) : 'Failed to save playlist.'
			});
		} finally {
			isSaving = false;
		}
	}

	function openSaveAsDialog() {
		saveAsName = `${draftName.trim() || 'Playlist'} (Copy)`;
		saveAsDialogOpen = true;
	}

	async function handleConfirmSaveAs(event: SubmitEvent) {
		event.preventDefault();
		onFeedback({});
		const trimmed = saveAsName.trim();
		if (!trimmed) {
			onFeedback({ error: 'Enter a name for the new playlist.' });
			return;
		}
		isSaving = true;
		try {
			const saved = await client.mutation(api.slideshow.savePlaylist, {
				name: trimmed,
				slides: toSlidePayload(draftSlides)
			});
			loadPlaylistIntoDraft({
				...saved,
				slides: preserveSourceMissing(saved.slides, draftSlides)
			});
			saveAsDialogOpen = false;
			onFeedback({ success: `Created new playlist "${saved.name}".` });
		} catch (err) {
			onFeedback({
				error: err instanceof Error ? humanConvexErrorMessage(err) : 'Failed to save new playlist.'
			});
		} finally {
			isSaving = false;
		}
	}

	async function handleDuplicatePlaylist() {
		if (!selectedPlaylist) return;
		onFeedback({});
		isBusyAction = true;
		try {
			const copy = await client.mutation(api.slideshow.duplicatePlaylist, {
				playlistId: selectedPlaylist._id
			});
			loadPlaylistIntoDraft({
				...copy,
				slides: preserveSourceMissing(copy.slides, selectedPlaylist.slides)
			});
			onFeedback({ success: `Duplicated playlist as "${copy.name}".` });
		} catch (err) {
			onFeedback({
				error: err instanceof Error ? humanConvexErrorMessage(err) : 'Failed to duplicate playlist.'
			});
		} finally {
			isBusyAction = false;
		}
	}

	async function handleSetGlobalDefault() {
		if (!selectedPlaylist) return;
		onFeedback({});
		isBusyAction = true;
		try {
			await client.mutation(api.slideshow.setGlobalDefaultPlaylist, {
				playlistId: selectedPlaylist._id
			});
			onFeedback({ success: `"${selectedPlaylist.name}" is now the Global Default playlist.` });
		} catch (err) {
			onFeedback({
				error:
					err instanceof Error
						? humanConvexErrorMessage(err)
						: 'Failed to set Global Default playlist.'
			});
		} finally {
			isBusyAction = false;
		}
	}

	async function handleDeletePlaylist() {
		if (!selectedPlaylist) return;
		onFeedback({});
		isBusyAction = true;
		try {
			const deletedId = selectedPlaylist._id;
			const deletedName = selectedPlaylist.name;
			await client.mutation(api.slideshow.deletePlaylist, {
				playlistId: deletedId
			});
			if (selectedPlaylistId === deletedId) {
				const remaining = playlists.filter((p) => p._id !== deletedId);
				const nextTarget = remaining.find((p) => p.isDefault) ?? remaining[0] ?? null;
				if (nextTarget) {
					loadPlaylistIntoDraft(nextTarget);
				} else {
					startNewPlaylistDraft(DEFAULT_PLAYLIST_NAME);
				}
			}
			onFeedback({ success: `Deleted playlist "${deletedName}".` });
		} catch (err) {
			onFeedback({
				error: err instanceof Error ? humanConvexErrorMessage(err) : 'Failed to delete playlist.'
			});
		} finally {
			isBusyAction = false;
		}
	}

	function openAddUrlDialog() {
		editingUrlItem = null;
		urlFormTitle = '';
		urlFormUrl = '';
		urlFormNote = '';
		urlFormError = '';
		urlDialogOpen = true;
	}

	function openEditUrlDialog(item: AdminUrlItem) {
		editingUrlItem = item;
		urlFormTitle = item.title;
		urlFormUrl = item.url;
		urlFormNote = item.note ?? '';
		urlFormError = '';
		urlDialogOpen = true;
	}

	async function handleSubmitUrlForm(event: SubmitEvent) {
		event.preventDefault();
		urlFormError = '';
		const title = urlFormTitle.trim();
		if (!title) {
			urlFormError = 'Title is required.';
			return;
		}

		const validUrl = urlPreviewValidation.validUrl;
		if (!validUrl) {
			urlFormError = urlPreviewValidation.error || 'Enter a valid https:// URL.';
			return;
		}
		const note = urlFormNote.trim();

		isSubmittingUrl = true;
		try {
			if (editingUrlItem) {
				const targetId = editingUrlItem._id;
				const urlChanged = editingUrlItem.url !== validUrl;
				const wasDirty = isDirty;
				await client.mutation(api.slideshow.updateUrl, {
					urlId: targetId,
					title,
					url: validUrl,
					...(note ? { note } : {})
				});
				if (urlChanged) {
					void client
						.action(api.slideshowUrl.fetchMetadataThumbnail, { urlId: targetId })
						.catch(() => {});
				}
				const nextDrafts = draftSlides.map((slide) =>
					slide.kind === 'url' && slide.urlId === targetId
						? { ...slide, title, url: validUrl }
						: slide
				);
				draftSlides = nextDrafts;
				if (!wasDirty) {
					baselineSignature = computeSignature(draftName, nextDrafts);
				}
				urlDialogOpen = false;
				onFeedback({ success: `Updated Web URL "${title}".` });
			} else {
				const created = await client.mutation(api.slideshow.createUrl, {
					title,
					url: validUrl,
					...(note ? { note } : {})
				});
				if (created?._id) {
					void client
						.action(api.slideshowUrl.fetchMetadataThumbnail, { urlId: created._id })
						.catch(() => {});
				}
				urlDialogOpen = false;
				onFeedback({ success: `Added Web URL "${title}".` });
			}
		} catch (err) {
			urlFormError =
				err instanceof Error ? humanConvexErrorMessage(err) : 'Failed to save Web URL.';
		} finally {
			isSubmittingUrl = false;
		}
	}

	async function handleRefreshUrlSnapshot(item: AdminUrlItem) {
		onFeedback({});
		refreshingUrlId = item._id;
		try {
			await client.mutation(api.slideshow.refreshUrlSnapshot, { urlId: item._id });
			void client
				.action(api.slideshowUrl.fetchMetadataThumbnail, { urlId: item._id })
				.catch(() => {});
			onFeedback({
				success: `Requested fresh Pi snapshot for "${item.title}". Paired TVs will re-capture shortly.`
			});
		} catch (err) {
			onFeedback({
				error: err instanceof Error ? humanConvexErrorMessage(err) : 'Failed to refresh snapshot.'
			});
		} finally {
			refreshingUrlId = null;
		}
	}

	async function handleDeleteUrl(item: AdminUrlItem) {
		onFeedback({});
		isBusyAction = true;
		try {
			await client.mutation(api.slideshow.deleteUrl, { urlId: item._id });
			onFeedback({ success: `Deleted Web URL "${item.title}".` });
		} catch (err) {
			onFeedback({
				error: err instanceof Error ? humanConvexErrorMessage(err) : 'Failed to delete Web URL.'
			});
		} finally {
			isBusyAction = false;
		}
	}
</script>

<div class="space-y-6" data-testid="admin-slideshow.playlists-tab">
	<!-- Playlist Selector & Save Bar -->
	<Card.Root>
		<Card.Header class="pb-4">
			<div class="flex flex-wrap items-center justify-between gap-3">
				<div>
					<div class="flex items-center gap-2">
						<Trophy class="text-primary size-5" />
						<Card.Title>Playlist Editor</Card.Title>
						{#if selectedPlaylist?.isDefault}
							<Badge class="border-transparent bg-emerald-600 text-white">Global Default</Badge>
						{:else if selectedPlaylistId === NEW_PLAYLIST_VALUE && playlists.length === 0}
							<Badge class="border-transparent bg-emerald-600 text-white"
								>Will be Global Default</Badge
							>
						{/if}
						{#if isDirty}
							<Badge variant="secondary" class="border-amber-300 bg-amber-100 text-amber-900">
								Unsaved changes
							</Badge>
						{/if}
					</div>
					<Card.Description>
						Check media and leaderboards below, drag selected cards into playback order, then click
						Save Playlist to push changes to TVs.
					</Card.Description>
				</div>

				<div class="flex flex-wrap items-center gap-2">
					{#if isDirty}
						<Button variant="ghost" size="sm" onclick={handleDiscardDraft} disabled={isSaving}>
							<RotateCcw class="mr-1.5 size-4" />
							Discard
						</Button>
					{/if}
					<Button
						variant="outline"
						size="sm"
						onclick={openSaveAsDialog}
						disabled={isSaving || isBusyAction}
					>
						<Copy class="mr-1.5 size-4" />
						Save as New
					</Button>
					<Button
						size="sm"
						onclick={() => void handleSavePlaylist()}
						disabled={isSaving || isBusyAction}
					>
						<Save class="mr-1.5 size-4" />
						{isSaving ? 'Saving...' : 'Save Playlist'}
					</Button>
				</div>
			</div>
		</Card.Header>
		<Card.Content class="space-y-4">
			<div class="grid grid-cols-1 gap-3 md:grid-cols-12 md:items-end">
				<div class="space-y-1.5 md:col-span-4">
					<Label for="playlist-selector">Saved Playlists</Label>
					<select
						id="playlist-selector"
						aria-label="Select playlist"
						value={selectedPlaylistId ?? NEW_PLAYLIST_VALUE}
						onchange={handleSelectPlaylistChange}
						class="border-input bg-background flex h-9 w-full rounded-md border px-3 py-1 text-sm shadow-xs"
					>
						{#each playlists as pl (pl._id)}
							<option value={pl._id}>
								{pl.name}{pl.isDefault ? ' (Global Default)' : ''} ({pl.slides.length})
							</option>
						{/each}
						{#if selectedPlaylistId === NEW_PLAYLIST_VALUE || playlists.length === 0}
							<option value={NEW_PLAYLIST_VALUE}>+ New Playlist (Unsaved)</option>
						{/if}
					</select>
				</div>

				<div class="space-y-1.5 md:col-span-4">
					<Label for="playlist-name-input">Playlist Name</Label>
					<Input
						id="playlist-name-input"
						aria-label="Playlist name"
						bind:value={draftName}
						placeholder="e.g. Main Lobby, Sports Day"
					/>
				</div>

				<div class="flex flex-wrap gap-2 md:col-span-4 md:justify-end">
					<Button
						variant="outline"
						size="sm"
						onclick={handleStartNewPlaylist}
						disabled={isSaving || isBusyAction}
					>
						<Plus class="mr-1.5 size-4" />
						New Playlist
					</Button>
					{#if selectedPlaylist}
						<Button
							variant="outline"
							size="sm"
							onclick={() => void handleDuplicatePlaylist()}
							disabled={isSaving || isBusyAction || isDirty}
							title={isDirty ? 'Save or discard changes before duplicating' : undefined}
						>
							<Copy class="mr-1.5 size-4" />
							Duplicate
						</Button>
						{#if !selectedPlaylist.isDefault}
							<Button
								variant="outline"
								size="sm"
								onclick={() => void handleSetGlobalDefault()}
								disabled={isSaving ||
									isBusyAction ||
									isDirty ||
									selectedPlaylist.slides.length === 0}
							>
								<Star class="mr-1.5 size-4" />
								Set Default
							</Button>
							<Button
								variant="destructive"
								size="sm"
								onclick={() => void handleDeletePlaylist()}
								disabled={isSaving || isBusyAction}
								aria-label={`Delete playlist ${selectedPlaylist.name}`}
							>
								<Trash2 class="size-4" />
							</Button>
						{/if}
					{/if}
				</div>
			</div>
		</Card.Content>
	</Card.Root>

	<!-- Zone 1: Selected / Playback Order -->
	<Card.Root data-testid="admin-slideshow.selected-zone">
		<Card.Header class="pb-3">
			<div class="flex items-center justify-between gap-2">
				<div>
					<Card.Title class="text-base">
						Selected / Playback Order ({draftSlides.length})
					</Card.Title>
					<Card.Description>
						Drag cards to arrange playback order, or use the up/down arrows. Uncheck an item to
						return it to the available list below.
					</Card.Description>
				</div>
			</div>
		</Card.Header>
		<Card.Content>
			{#if isLoading}
				<p class="text-muted-foreground py-6 text-center text-sm">Loading playlists...</p>
			{:else if draftSlides.length === 0}
				<p class="text-muted-foreground rounded-lg border border-dashed py-8 text-center text-sm">
					No items selected yet. Check any leaderboard or Google Drive media item below to add it to
					this playlist.
				</p>
			{:else}
				<div class="space-y-2.5" role="list">
					{#each draftSlides as slide, index (slide.id)}
						{@const thumbUrl = resolveSlideThumbnail(slide)}
						{@const boardDisabled = isBoardDisabledForSlide(slide)}
						{@const thumbKey = `${slideUniqueKey(slide)}:${thumbUrl ?? ''}`}
						<div
							role="listitem"
							draggable="true"
							ondragstart={(e) => handleDragStart(e, index)}
							ondragover={(e) => handleDragOver(e, index)}
							ondrop={(e) => handleDrop(e, index)}
							ondragend={handleDragEnd}
							class="bg-card flex flex-col gap-3 rounded-lg border p-3 transition md:flex-row md:items-center md:justify-between {dragOverIndex ===
							index
								? 'ring-primary ring-2 ring-offset-1'
								: ''} {draggedIndex === index ? 'opacity-60' : ''}"
							data-testid="admin-slideshow.slide-row"
							data-slide-id={slide.id}
						>
							<div class="flex min-w-0 items-center gap-3">
								<span
									class="text-muted-foreground cursor-grab active:cursor-grabbing"
									title="Drag to reorder"
									aria-hidden="true"
								>
									<GripVertical class="size-4" />
								</span>
								<input
									type="checkbox"
									checked={true}
									aria-label={`Include ${slide.title}`}
									onchange={() => uncheckSlide(index)}
									class="border-input text-primary size-4 rounded"
								/>
								<span class="text-muted-foreground w-6 shrink-0 font-mono text-xs font-semibold">
									#{index + 1}
								</span>

								<div
									class="bg-muted flex h-12 w-20 shrink-0 items-center justify-center overflow-hidden rounded border"
								>
									{#if thumbUrl && !failedThumbnails[thumbKey]}
										<img
											src={thumbUrl}
											alt={slide.title}
											referrerpolicy="no-referrer"
											class="size-full object-cover"
											onerror={() => {
												failedThumbnails[thumbKey] = true;
											}}
										/>
									{:else if slide.kind === 'video'}
										<Film class="text-muted-foreground size-5" aria-hidden="true" />
									{:else if slide.kind === 'image'}
										<ImageIcon class="text-muted-foreground size-5" aria-hidden="true" />
									{:else if slide.kind === 'url'}
										<Globe class="text-muted-foreground size-5" aria-hidden="true" />
									{:else}
										<Trophy class="text-muted-foreground size-5" aria-hidden="true" />
									{/if}
								</div>

								<div class="min-w-0 space-y-1">
									<div class="flex flex-wrap items-center gap-1.5">
										<span class="truncate text-sm font-medium" title={slide.title}>
											{slide.title}
										</span>
										<Badge variant="outline">{slideKindLabel(slide.kind)}</Badge>
										{#if slide.kind === 'url' && slide.url}
											<span class="text-muted-foreground truncate text-xs" title={slide.url}>
												{extractUrlHostname(slide.url)}
											</span>
										{/if}
										{#if slide.sourceMissing}
											<Badge class="border-transparent bg-amber-500 text-white">
												<AlertTriangle class="mr-1 size-3" />
												Missing in Drive
											</Badge>
										{/if}
										{#if boardDisabled}
											<Badge class="border-transparent bg-amber-500 text-white">
												Board Disabled
											</Badge>
										{/if}
									</div>

									<div class="text-xs">
										{#if slide.kind === 'video'}
											<span class="text-muted-foreground">Plays full video (unmuted)</span>
										{:else}
											<label class="inline-flex items-center gap-1.5">
												<span class="text-muted-foreground">Duration (sec):</span>
												<input
													type="number"
													min={MIN_SLIDE_DURATION_SEC}
													max={MAX_SLIDE_DURATION_SEC}
													value={slide.durationSec}
													aria-label={`Duration in seconds for ${slide.title}`}
													oninput={(e) => updateSlideDuration(index, e.currentTarget.value)}
													class="border-input bg-background w-20 rounded-md border px-2 py-0.5 text-xs"
												/>
											</label>
										{/if}
									</div>
								</div>
							</div>

							<div class="flex shrink-0 items-center gap-1.5 self-end md:self-center">
								{#if slide.kind === 'url'}
									{@const libraryUrlItem =
										(slide.urlId ? urlById.get(slide.urlId) : undefined) ??
										(slide.url ? urlByUrl.get(slide.url) : undefined)}
									{#if libraryUrlItem}
										<Button
											variant="outline"
											size="sm"
											aria-label={`Edit URL ${slide.title}`}
											onclick={() => openEditUrlDialog(libraryUrlItem)}
										>
											<Pencil class="size-4" />
										</Button>
									{/if}
								{/if}
								<Button
									variant="outline"
									size="sm"
									disabled={index === 0}
									aria-label={`Move ${slide.title} up`}
									onclick={() => moveSlide(index, index - 1)}
								>
									<ArrowUp class="size-4" />
								</Button>
								<Button
									variant="outline"
									size="sm"
									disabled={index === draftSlides.length - 1}
									aria-label={`Move ${slide.title} down`}
									onclick={() => moveSlide(index, index + 1)}
								>
									<ArrowDown class="size-4" />
								</Button>
							</div>
						</div>
					{/each}
				</div>
			{/if}
		</Card.Content>
	</Card.Root>

	<!-- Zone 2: Available Leaderboards & Google Drive Media -->
	<Card.Root data-testid="admin-slideshow.available-zone">
		<Card.Header class="pb-3">
			<Card.Title class="text-base">Available Media & Leaderboards</Card.Title>
			<Card.Description>
				Check any card to append it to Playback Order. Defaults: images {DEFAULT_IMAGE_DURATION_SEC}s,
				web URLs {DEFAULT_URL_DURATION_SEC}s, leaderboards {DEFAULT_LEADERBOARD_DURATION_SEC}s,
				videos play through.
			</Card.Description>
		</Card.Header>
		<Card.Content class="space-y-5">
			{#if availableLeaderboards.length > 0}
				<div class="space-y-2">
					<h3 class="text-muted-foreground text-xs font-semibold tracking-wider uppercase">
						Live Leaderboards
					</h3>
					<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
						{#each availableLeaderboards as board (board.kind)}
							{@const key = slideUniqueKey({ kind: board.kind })}
							<label
								class="hover:bg-accent/40 flex cursor-pointer flex-col gap-2.5 rounded-lg border p-3 transition"
								data-testid={`admin-slideshow.available-${board.kind}`}
							>
								<div
									class="bg-muted flex aspect-video items-center justify-center overflow-hidden rounded-md"
								>
									{#if board.thumbnailUrl && !failedThumbnails[key]}
										<img
											src={board.thumbnailUrl}
											alt={board.title}
											class="size-full object-cover"
											onerror={() => {
												failedThumbnails[key] = true;
											}}
										/>
									{:else}
										<Trophy class="text-muted-foreground size-8" aria-hidden="true" />
									{/if}
								</div>
								<div class="flex items-center justify-between gap-2">
									<div class="flex items-center gap-2">
										<input
											type="checkbox"
											checked={false}
											aria-label={`Include ${board.title}`}
											onchange={() => checkLeaderboard(board)}
											class="border-input text-primary size-4 rounded"
										/>
										<span class="text-sm font-medium">{board.title}</span>
									</div>
									<div class="flex items-center gap-1.5">
										{#if !board.enabled}
											<Badge class="border-transparent bg-amber-500 text-white">
												Board Disabled
											</Badge>
										{/if}
										<Badge variant="outline">{DEFAULT_LEADERBOARD_DURATION_SEC}s default</Badge>
									</div>
								</div>
							</label>
						{/each}
					</div>
				</div>
			{/if}

			<div class="space-y-2" data-testid="admin-slideshow.urls-section">
				<div class="flex flex-wrap items-center justify-between gap-2">
					<h3 class="text-muted-foreground text-xs font-semibold tracking-wider uppercase">
						Web URLs ({availableUrls.length} unselected)
					</h3>
					<Button
						variant="outline"
						size="sm"
						onclick={openAddUrlDialog}
						data-testid="admin-slideshow.add-url-button"
					>
						<Plus class="mr-1.5 size-4" />
						Add URL
					</Button>
				</div>
				{#if urlsLoading}
					<p class="text-muted-foreground py-4 text-center text-sm">Loading Web URLs...</p>
				{:else if urlItems.length === 0}
					<p class="text-muted-foreground py-4 text-center text-sm">
						No Web URLs added yet. Click "Add URL" to showcase student websites, slides, or
						interactive projects.
					</p>
				{:else if availableUrls.length === 0}
					<p class="text-muted-foreground py-4 text-center text-sm">
						All saved Web URLs are currently included in this playlist.
					</p>
				{:else}
					<div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
						{#each availableUrls as item (item._id)}
							{@const thumbKey = `${slideUniqueKey({ kind: 'url', urlId: item._id, url: item.url })}:${item.thumbnailUrl ?? ''}`}
							<div
								class="hover:bg-accent/40 flex flex-col justify-between gap-2.5 rounded-lg border p-3 transition"
								data-testid="admin-slideshow.url-item"
								data-url-id={item._id}
							>
								<label class="flex cursor-pointer flex-col gap-2.5">
									<div
										class="bg-muted relative flex aspect-video flex-col items-center justify-center gap-2 overflow-hidden rounded-md text-center"
									>
										{#if item.thumbnailUrl && !failedThumbnails[thumbKey]}
											<img
												src={item.thumbnailUrl}
												alt={item.title}
												referrerpolicy="no-referrer"
												class="size-full object-cover"
												loading="lazy"
												onerror={() => {
													failedThumbnails[thumbKey] = true;
												}}
											/>
											<span
												class="absolute bottom-1.5 left-1.5 max-w-[calc(100%-0.75rem)] truncate rounded bg-black/70 px-1.5 py-0.5 text-[11px] font-medium text-white"
											>
												{extractUrlHostname(item.url)}
											</span>
										{:else}
											<Globe class="text-muted-foreground size-8" aria-hidden="true" />
											<span
												class="text-muted-foreground max-w-full truncate px-3 text-xs font-medium"
											>
												{extractUrlHostname(item.url)}
											</span>
										{/if}
									</div>
									<div class="flex items-start gap-2">
										<input
											type="checkbox"
											checked={false}
											aria-label={`Include ${item.title}`}
											onchange={() => checkUrlItem(item)}
											class="border-input text-primary mt-0.5 size-4 shrink-0 rounded"
										/>
										<div class="min-w-0 flex-1">
											<p class="truncate text-sm font-medium" title={item.title}>{item.title}</p>
											<div class="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
												<Badge variant="outline">Web URL</Badge>
												{#if item.thumbnailSource === 'pi_snapshot'}
													<Badge variant="secondary">Pi Snapshot</Badge>
												{:else if item.thumbnailSource === 'og_image'}
													<Badge variant="secondary">Web Preview</Badge>
												{:else}
													<Badge variant="outline">Syncs on Pi</Badge>
												{/if}
												<span class="text-muted-foreground"
													>{DEFAULT_URL_DURATION_SEC}s default</span
												>
											</div>
											{#if item.note}
												<p class="text-muted-foreground mt-1 truncate text-xs" title={item.note}>
													{item.note}
												</p>
											{/if}
										</div>
									</div>
								</label>
								<div class="flex items-center justify-end gap-1.5 border-t pt-2">
									<Button
										variant="ghost"
										size="sm"
										aria-label={`Refresh snapshot for ${item.title}`}
										title="Re-capture Pi 5 TV snapshot"
										disabled={isSaving || isBusyAction || refreshingUrlId === item._id}
										onclick={() => void handleRefreshUrlSnapshot(item)}
									>
										<RefreshCw
											class="size-3.5 {refreshingUrlId === item._id ? 'animate-spin' : ''}"
											aria-hidden="true"
										/>
									</Button>
									<Button
										variant="ghost"
										size="sm"
										aria-label={`Edit URL ${item.title}`}
										disabled={isSaving || isBusyAction}
										onclick={() => openEditUrlDialog(item)}
									>
										<Pencil class="mr-1 size-3.5" />
										Edit / Preview
									</Button>
									<Button
										variant="ghost"
										size="sm"
										class="text-destructive hover:text-destructive"
										aria-label={`Delete URL ${item.title}`}
										disabled={isSaving || isBusyAction}
										onclick={() => void handleDeleteUrl(item)}
									>
										<Trash2 class="size-3.5" />
									</Button>
								</div>
							</div>
						{/each}
					</div>
				{/if}
			</div>

			<div class="space-y-2">
				<h3 class="text-muted-foreground text-xs font-semibold tracking-wider uppercase">
					Google Drive Folder Media ({availableMedia.length} unselected)
				</h3>
				{#if mediaLoading}
					<p class="text-muted-foreground py-4 text-center text-sm">Loading media library...</p>
				{:else if mediaItems.length === 0}
					<p class="text-muted-foreground py-4 text-center text-sm">
						No synced photos or videos yet. Save your shared Google Drive folder above and click
						"Sync Drive Folder".
					</p>
				{:else if availableMedia.length === 0}
					<p class="text-muted-foreground py-4 text-center text-sm">
						All synced Drive media files are currently included in this playlist.
					</p>
				{:else}
					<div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
						{#each availableMedia as item (item.driveFileId)}
							{@const thumbKey = slideUniqueKey({
								kind: item.mediaKind,
								driveFileId: item.driveFileId
							})}
							<label
								class="hover:bg-accent/40 flex cursor-pointer flex-col justify-between gap-2.5 rounded-lg border p-3 transition"
								data-testid="admin-slideshow.media-item"
								data-drive-file-id={item.driveFileId}
							>
								<div class="space-y-2">
									<div
										class="bg-muted flex aspect-video items-center justify-center overflow-hidden rounded-md"
									>
										{#if item.thumbnailUrl && !failedThumbnails[thumbKey]}
											<img
												src={item.thumbnailUrl}
												alt={item.name}
												referrerpolicy="no-referrer"
												class="size-full object-cover"
												loading="lazy"
												onerror={() => {
													failedThumbnails[thumbKey] = true;
												}}
											/>
										{:else if item.mediaKind === 'video'}
											<Film class="text-muted-foreground size-8" aria-hidden="true" />
										{:else}
											<ImageIcon class="text-muted-foreground size-8" aria-hidden="true" />
										{/if}
									</div>
									<div class="flex items-start gap-2">
										<input
											type="checkbox"
											checked={false}
											aria-label={`Include ${item.name}`}
											onchange={() => checkMediaItem(item)}
											class="border-input text-primary mt-0.5 size-4 shrink-0 rounded"
										/>
										<div class="min-w-0 flex-1">
											<p class="truncate text-sm font-medium" title={item.name}>{item.name}</p>
											<div class="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
												<Badge variant="outline">
													{item.mediaKind === 'video' ? 'Video' : 'Image'}
												</Badge>
												<span class="text-muted-foreground">
													{item.mediaKind === 'video'
														? 'Full video'
														: `${DEFAULT_IMAGE_DURATION_SEC}s default`}
												</span>
												<span class="text-muted-foreground">· {formatBytes(item.sizeBytes)}</span>
											</div>
										</div>
									</div>
								</div>
							</label>
						{/each}
					</div>
				{/if}
			</div>
		</Card.Content>
	</Card.Root>
</div>

<!-- Discard unsaved changes confirmation dialog -->
<Dialog.Root bind:open={discardDialogOpen}>
	<Dialog.Content>
		<Dialog.Header>
			<Dialog.Title>Discard unsaved changes?</Dialog.Title>
			<Dialog.Description>
				You have unsaved edits in "{draftName || 'this playlist'}". Switching now will discard those
				draft changes.
			</Dialog.Description>
		</Dialog.Header>
		<Dialog.Footer class="gap-2">
			<Button variant="outline" onclick={cancelDiscard}>Keep Editing</Button>
			<Button variant="destructive" onclick={confirmDiscardAndContinue}>Discard Changes</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>

<!-- Save as New Playlist dialog -->
<Dialog.Root bind:open={saveAsDialogOpen}>
	<Dialog.Content>
		<Dialog.Header>
			<Dialog.Title>Save as New Playlist</Dialog.Title>
			<Dialog.Description>
				Save your current selection and playback order as a separate playlist in the library.
			</Dialog.Description>
		</Dialog.Header>
		<form onsubmit={handleConfirmSaveAs} class="space-y-4">
			<div class="space-y-1.5">
				<Label for="save-as-name">New Playlist Name</Label>
				<Input
					id="save-as-name"
					bind:value={saveAsName}
					placeholder="e.g. Sports Day Loop"
					required
				/>
			</div>
			<Dialog.Footer class="gap-2">
				<Button variant="outline" type="button" onclick={() => (saveAsDialogOpen = false)}>
					Cancel
				</Button>
				<Button type="submit" disabled={isSaving}>
					{isSaving ? 'Saving...' : 'Create Playlist'}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>

<!-- Add / Edit Web URL dialog -->
<Dialog.Root bind:open={urlDialogOpen}>
	<Dialog.Content class="flex max-h-[90vh] flex-col overflow-hidden sm:max-w-2xl">
		<Dialog.Header class="shrink-0">
			<Dialog.Title>{editingUrlItem ? 'Edit Web URL' : 'Add Web URL'}</Dialog.Title>
			<Dialog.Description>
				Add an HTTPS link for student showcase slides (websites, Google Slides/Canva embeds,
				Scratch, etc.). Check the live preview below before saving.
			</Dialog.Description>
		</Dialog.Header>
		<form onsubmit={handleSubmitUrlForm} class="flex min-h-0 flex-1 flex-col gap-4">
			<div class="min-h-0 flex-1 space-y-3 overflow-y-auto px-0.5">
				{#if urlFormError}
					<div
						class="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
						role="alert"
					>
						{urlFormError}
					</div>
				{/if}
				<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
					<div class="space-y-1.5">
						<Label for="slideshow-url-title">Title</Label>
						<Input
							id="slideshow-url-title"
							bind:value={urlFormTitle}
							maxlength={MAX_SLIDESHOW_URL_TITLE_LENGTH}
							placeholder="e.g. Grade 9 Science Showcase"
							required
						/>
					</div>
					<div class="space-y-1.5">
						<Label for="slideshow-url-note">Admin Note (optional, not shown on TV)</Label>
						<Input
							id="slideshow-url-note"
							bind:value={urlFormNote}
							maxlength={MAX_SLIDESHOW_URL_NOTE_LENGTH}
							placeholder="e.g. Submitted by Ms. Lin for Dec showcase"
						/>
					</div>
				</div>
				<div class="space-y-1.5">
					<Label for="slideshow-url-input">HTTPS URL</Label>
					<Input
						id="slideshow-url-input"
						type="url"
						bind:value={urlFormUrl}
						placeholder="https://..."
						required
					/>
					{#if urlPreviewValidation.error}
						<p class="text-destructive text-xs" data-testid="admin-slideshow.url-validation-error">
							{urlPreviewValidation.error}
						</p>
					{/if}
				</div>
				{#if urlPreviewValidation.validUrl}
					{@const showPiSnapshot = Boolean(
						editingUrlItem &&
						editingUrlItem.thumbnailUrl &&
						editingUrlItem.thumbnailSource === 'pi_snapshot' &&
						editingUrlItem.url === urlPreviewValidation.validUrl
					)}
					<div class="space-y-1.5">
						<div class="flex flex-wrap items-center justify-between gap-2">
							<div class="flex items-center gap-2">
								<Label>
									{showPiSnapshot
										? 'Pi 5 TV Snapshot (1920×1080)'
										: 'Live Display Preview (1920×1080 scaled)'}
								</Label>
								{#if showPiSnapshot}
									<Badge variant="secondary">Pi Snapshot</Badge>
								{/if}
							</div>
							<div class="flex items-center gap-3">
								{#if editingUrlItem && editingUrlItem.url === urlPreviewValidation.validUrl}
									<button
										type="button"
										class="text-primary inline-flex items-center gap-1 text-xs hover:underline disabled:opacity-50"
										disabled={refreshingUrlId === editingUrlItem._id}
										onclick={() => editingUrlItem && void handleRefreshUrlSnapshot(editingUrlItem)}
									>
										<RefreshCw
											class="size-3 {refreshingUrlId === editingUrlItem._id ? 'animate-spin' : ''}"
											aria-hidden="true"
										/>
										Refresh Snapshot
									</button>
								{/if}
								<a
									href={urlPreviewValidation.validUrl}
									target="_blank"
									rel="noopener noreferrer"
									class="text-primary inline-flex items-center gap-1 text-xs hover:underline"
								>
									Open in new tab
									<ExternalLink class="size-3" aria-hidden="true" />
								</a>
							</div>
						</div>
						<div
							bind:clientWidth={previewBoxWidth}
							class="relative aspect-video w-full shrink-0 overflow-hidden rounded-md border bg-white"
							data-testid="admin-slideshow.url-preview-frame"
						>
							{#if showPiSnapshot && editingUrlItem?.thumbnailUrl}
								<img
									src={editingUrlItem.thumbnailUrl}
									alt={editingUrlItem.title}
									referrerpolicy="no-referrer"
									class="size-full bg-black object-contain"
									data-testid="admin-slideshow.url-snapshot-preview"
								/>
							{:else}
								<iframe
									src={urlPreviewValidation.validUrl}
									title={`Preview of ${urlFormTitle.trim() || 'Web URL'}`}
									sandbox="allow-scripts allow-same-origin allow-forms allow-presentation"
									referrerpolicy="strict-origin-when-cross-origin"
									tabindex="-1"
									style:width="1920px"
									style:height="1080px"
									style:color-scheme="light"
									style:transform={`scale(${(previewBoxWidth || 624) / 1920})`}
									onload={() => (previewLoaded = true)}
									class="pointer-events-none absolute top-0 left-0 origin-top-left border-0 bg-white"
									data-testid="admin-slideshow.url-preview-iframe"
								></iframe>
								{#if !previewLoaded}
									<span
										class="pointer-events-none absolute top-2 right-2 rounded bg-black/70 px-2 py-0.5 text-[11px] text-white"
									>
										Loading preview...
									</span>
								{/if}
							{/if}
						</div>
						<p class="text-muted-foreground text-xs">
							{#if showPiSnapshot}
								Captured directly by your Raspberry Pi 5 kiosk (works even when sites block browser
								iframes).
							{:else}
								Browser preview may stay blank if the site sets <code>X-Frame-Options</code> or CSP. Once
								added to a playlist, the Raspberry Pi 5 captures a 1920×1080 headless Chromium screenshot
								so it still displays on TV.
							{/if}
						</p>
					</div>
				{/if}
			</div>
			<Dialog.Footer class="shrink-0 gap-2 border-t pt-3">
				<Button variant="outline" type="button" onclick={() => (urlDialogOpen = false)}>
					Cancel
				</Button>
				<Button
					type="submit"
					disabled={isSubmittingUrl || !urlFormTitle.trim() || !urlPreviewValidation.validUrl}
				>
					{isSubmittingUrl ? 'Saving...' : editingUrlItem ? 'Save URL' : 'Add URL'}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
