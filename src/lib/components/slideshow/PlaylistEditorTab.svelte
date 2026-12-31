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
	import * as Popover from '$lib/components/ui/popover';
	import { Badge } from '$lib/components/ui/badge';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import {
		AlertTriangle,
		ArrowDown,
		ArrowUp,
		Check,
		Copy,
		Ellipsis,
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
		Search,
		Star,
		Trash2,
		Trophy,
		X
	} from '@lucide/svelte';
	import DriveFolderBar from './DriveFolderBar.svelte';
	import {
		buildDriveFolderUrl,
		formatPlaylistLoopSummary,
		matchesLibrarySearch
	} from './playlist-helpers';
	import type {
		AdminMediaItem,
		AdminPlaylist,
		AdminSlide,
		AdminUrlItem,
		BoardFlags,
		BoardThumbnails
	} from './types';

	type DriveConfig = {
		folderId: string | null;
		lastSyncedAt: number | null;
		serviceAccountEmail: string | null;
		credentialsConfigured: boolean;
	};

	type LibraryFilter = 'all' | 'leaderboards' | 'urls' | 'drive';

	type Props = {
		playlists: readonly AdminPlaylist[];
		mediaItems: readonly AdminMediaItem[];
		urlItems?: readonly AdminUrlItem[];
		boards: BoardFlags;
		boardThumbnails: BoardThumbnails;
		isLoading: boolean;
		mediaLoading: boolean;
		urlsLoading?: boolean;
		driveConfig?: DriveConfig | undefined;
		driveLoading?: boolean;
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
		driveConfig = undefined,
		driveLoading = false,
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
	let actionsMenuOpen = $state(false);
	let libraryFilter = $state<LibraryFilter>('all');
	let librarySearch = $state('');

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
	const loopSummary = $derived(formatPlaylistLoopSummary(draftSlides));
	const driveFolderUrl = $derived(buildDriveFolderUrl(driveConfig?.folderId));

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
	const selectedUrlSet = $derived(
		new Set(draftSlides.filter((s) => s.kind === 'url' && s.url).map((s) => s.url!))
	);

	type AvailableLeaderboard = {
		kind: 'leaderboard_houses' | 'leaderboard_classes';
		title: string;
		enabled: boolean;
		thumbnailUrl: string | null;
	};

	const allLeaderboards = $derived<AvailableLeaderboard[]>([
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
	]);

	function isLeaderboardIncluded(board: AvailableLeaderboard): boolean {
		return selectedKeySet.has(slideUniqueKey({ kind: board.kind }));
	}

	function isUrlIncluded(item: AdminUrlItem): boolean {
		return (
			selectedKeySet.has(slideUniqueKey({ kind: 'url', urlId: item._id, url: item.url })) ||
			selectedUrlSet.has(item.url)
		);
	}

	function isMediaIncluded(item: AdminMediaItem): boolean {
		return selectedKeySet.has(
			slideUniqueKey({ kind: item.mediaKind, driveFileId: item.driveFileId })
		);
	}

	const totalLibraryCount = $derived(allLeaderboards.length + urlItems.length + mediaItems.length);
	const selectedBoardCount = $derived(
		allLeaderboards.filter((board) => isLeaderboardIncluded(board)).length
	);
	const selectedUrlCount = $derived(urlItems.filter((item) => isUrlIncluded(item)).length);
	const selectedMediaCount = $derived(mediaItems.filter((item) => isMediaIncluded(item)).length);

	const filteredLeaderboards = $derived(
		allLeaderboards.filter((board) =>
			matchesLibrarySearch(librarySearch, [
				board.title,
				board.kind === 'leaderboard_houses' ? 'house points leaderboard' : 'class leaderboard'
			])
		)
	);

	const filteredUrls = $derived(
		urlItems.filter((item) =>
			matchesLibrarySearch(librarySearch, [
				item.title,
				item.url,
				item.note,
				extractUrlHostname(item.url)
			])
		)
	);

	const filteredMedia = $derived(
		mediaItems.filter((item) =>
			matchesLibrarySearch(librarySearch, [item.name, item.mediaKind, item.mimeType])
		)
	);

	const isSearching = $derived(librarySearch.trim().length > 0);
	const showLeaderboardsSection = $derived(
		(libraryFilter === 'all' || libraryFilter === 'leaderboards') &&
			(!isSearching || filteredLeaderboards.length > 0)
	);
	const showUrlsSection = $derived(
		(libraryFilter === 'all' || libraryFilter === 'urls') &&
			(!isSearching || filteredUrls.length > 0)
	);
	const showDriveSection = $derived(
		(libraryFilter === 'all' || libraryFilter === 'drive') &&
			(!isSearching || filteredMedia.length > 0)
	);
	const hasNoSearchMatches = $derived(
		isSearching && !showLeaderboardsSection && !showUrlsSection && !showDriveSection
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

	function toggleMediaItem(item: AdminMediaItem) {
		const key = slideUniqueKey({ kind: item.mediaKind, driveFileId: item.driveFileId });
		const idx = draftSlides.findIndex((s) => slideUniqueKey(s) === key);
		if (idx >= 0) {
			uncheckSlide(idx);
		} else {
			checkMediaItem(item);
		}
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

	function toggleUrlItem(item: AdminUrlItem) {
		const key = slideUniqueKey({ kind: 'url', urlId: item._id, url: item.url });
		const idx = draftSlides.findIndex(
			(s) => slideUniqueKey(s) === key || (s.kind === 'url' && s.url === item.url)
		);
		if (idx >= 0) {
			uncheckSlide(idx);
		} else {
			checkUrlItem(item);
		}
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

	function toggleLeaderboard(board: AvailableLeaderboard) {
		const key = slideUniqueKey({ kind: board.kind });
		const idx = draftSlides.findIndex((s) => slideUniqueKey(s) === key);
		if (idx >= 0) {
			uncheckSlide(idx);
		} else {
			checkLeaderboard(board);
		}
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
		actionsMenuOpen = false;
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
		actionsMenuOpen = false;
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
		actionsMenuOpen = false;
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
		actionsMenuOpen = false;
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

	const filterOptions = $derived<Array<{ value: LibraryFilter; label: string; count: number }>>([
		{ value: 'all', label: 'All', count: totalLibraryCount },
		{ value: 'leaderboards', label: 'Leaderboards', count: allLeaderboards.length },
		{ value: 'urls', label: 'Web URLs', count: urlItems.length },
		{ value: 'drive', label: 'Drive Media', count: mediaItems.length }
	]);
</script>

<div class="space-y-4" data-testid="admin-slideshow.playlists-tab">
	{#if driveConfig !== undefined || driveLoading}
		<DriveFolderBar {driveConfig} {driveLoading} {onFeedback} />
	{/if}

	<!-- Compact Playlist Toolbar -->
	<Card.Root>
		<Card.Content class="py-3.5">
			<div class="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
				<div class="grid flex-1 grid-cols-1 gap-3 sm:grid-cols-2">
					<div class="space-y-1">
						<Label for="playlist-selector" class="text-xs">Saved Playlists</Label>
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

					<div class="space-y-1">
						<div class="flex items-center justify-between gap-2">
							<Label for="playlist-name-input" class="text-xs">Playlist Name</Label>
							{#if selectedPlaylist?.isDefault}
								<Badge class="border-transparent bg-emerald-600 px-1.5 py-0 text-[11px] text-white">
									Global Default
								</Badge>
							{:else if selectedPlaylistId === NEW_PLAYLIST_VALUE && playlists.length === 0}
								<Badge class="border-transparent bg-emerald-600 px-1.5 py-0 text-[11px] text-white">
									Will be Global Default
								</Badge>
							{/if}
						</div>
						<Input
							id="playlist-name-input"
							aria-label="Playlist name"
							bind:value={draftName}
							placeholder="e.g. Main Lobby, Sports Day"
						/>
					</div>
				</div>

				<div class="flex shrink-0 items-center gap-2">
					<Button
						variant="outline"
						size="sm"
						onclick={handleStartNewPlaylist}
						disabled={isSaving || isBusyAction}
					>
						<Plus class="mr-1.5 size-4" />
						New Playlist
					</Button>

					<Popover.Root bind:open={actionsMenuOpen}>
						<Popover.Trigger>
							{#snippet child({ props })}
								<Button
									{...props}
									variant="outline"
									size="sm"
									aria-label="Playlist actions"
									data-testid="admin-slideshow.playlist-actions-trigger"
								>
									<Ellipsis class="size-4" />
								</Button>
							{/snippet}
						</Popover.Trigger>
						<Popover.Content
							align="end"
							class="w-52 p-1.5"
							data-testid="admin-slideshow.playlist-actions-menu"
						>
							<div class="flex flex-col gap-0.5">
								<Button
									variant="ghost"
									size="sm"
									class="w-full justify-start"
									onclick={openSaveAsDialog}
									disabled={isSaving || isBusyAction}
								>
									<Copy class="mr-2 size-4" />
									Save as New
								</Button>
								{#if selectedPlaylist}
									<Button
										variant="ghost"
										size="sm"
										class="w-full justify-start"
										onclick={() => void handleDuplicatePlaylist()}
										disabled={isSaving || isBusyAction || isDirty}
										title={isDirty ? 'Save or discard changes before duplicating' : undefined}
									>
										<Copy class="mr-2 size-4" />
										Duplicate
									</Button>
									{#if !selectedPlaylist.isDefault}
										<Button
											variant="ghost"
											size="sm"
											class="w-full justify-start"
											onclick={() => void handleSetGlobalDefault()}
											disabled={isSaving ||
												isBusyAction ||
												isDirty ||
												selectedPlaylist.slides.length === 0}
										>
											<Star class="mr-2 size-4" />
											Set Default
										</Button>
										<div class="bg-border my-1 h-px"></div>
										<Button
											variant="ghost"
											size="sm"
											class="text-destructive hover:bg-destructive/10 hover:text-destructive w-full justify-start"
											onclick={() => void handleDeletePlaylist()}
											disabled={isSaving || isBusyAction}
											aria-label={`Delete playlist ${selectedPlaylist.name}`}
										>
											<Trash2 class="mr-2 size-4" />
											Delete playlist
										</Button>
									{/if}
								{/if}
							</div>
						</Popover.Content>
					</Popover.Root>
				</div>
			</div>
		</Card.Content>
	</Card.Root>

	<!-- 2-Column Split Workspace -->
	<div class="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
		<!-- Left: Available Media & Leaderboards -->
		<Card.Root class="lg:col-span-7" data-testid="admin-slideshow.available-zone">
			<Card.Header class="space-y-3 pb-3">
				<div>
					<Card.Title class="text-base">Available Media &amp; Leaderboards</Card.Title>
					<Card.Description>
						Images {DEFAULT_IMAGE_DURATION_SEC}s · Web URLs {DEFAULT_URL_DURATION_SEC}s ·
						Leaderboards {DEFAULT_LEADERBOARD_DURATION_SEC}s · Videos play full
					</Card.Description>
				</div>

				<!-- Filter Pills + Search Bar -->
				<div class="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
					<div
						class="flex flex-wrap items-center gap-1.5"
						role="group"
						aria-label="Filter available media"
						data-testid="admin-slideshow.library-filters"
					>
						{#each filterOptions as option (option.value)}
							<Button
								type="button"
								variant={libraryFilter === option.value ? 'default' : 'outline'}
								size="sm"
								class="h-7 rounded-full px-2.5 text-xs"
								aria-pressed={libraryFilter === option.value}
								onclick={() => (libraryFilter = option.value)}
							>
								{option.label} ({option.count})
							</Button>
						{/each}
					</div>

					<div class="relative w-full sm:w-56">
						<Search
							class="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2"
							aria-hidden="true"
						/>
						<Input
							type="search"
							aria-label="Search available media"
							placeholder="Search media, URLs, or boards..."
							data-testid="admin-slideshow.library-search"
							bind:value={librarySearch}
							class="h-8 pr-8 pl-8 text-xs"
						/>
						{#if librarySearch}
							<button
								type="button"
								aria-label="Clear search"
								onclick={() => (librarySearch = '')}
								class="text-muted-foreground hover:text-foreground absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5"
							>
								<X class="size-3.5" aria-hidden="true" />
							</button>
						{/if}
					</div>
				</div>
			</Card.Header>

			<Card.Content class="space-y-4">
				{#if hasNoSearchMatches}
					<div class="space-y-2 rounded-lg border border-dashed py-10 text-center">
						<p class="text-muted-foreground text-sm">
							No items match "{librarySearch.trim()}".
						</p>
						<Button variant="outline" size="sm" onclick={() => (librarySearch = '')}>
							Clear search
						</Button>
					</div>
				{:else}
					{#if showLeaderboardsSection}
						<section
							class="bg-muted/20 space-y-3 rounded-xl border p-4"
							data-testid="admin-slideshow.leaderboards-section"
						>
							<div class="flex flex-wrap items-center justify-between gap-2">
								<div class="flex items-center gap-2">
									<Trophy class="text-primary size-4 shrink-0" aria-hidden="true" />
									<h3 class="text-sm font-semibold">Live Leaderboards</h3>
									<Badge variant="secondary" class="px-1.5 py-0 text-xs">
										{selectedBoardCount}/{allLeaderboards.length} selected
									</Badge>
								</div>
							</div>

							<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
								{#each filteredLeaderboards as board (board.kind)}
									{const key = $derived(slideUniqueKey({ kind: board.kind }))}
									{const included = $derived(isLeaderboardIncluded(board))}
									<label
										class="flex cursor-pointer flex-col gap-2.5 rounded-lg border p-3 transition {included
											? 'border-primary/60 bg-primary/5 ring-primary/20 ring-1'
											: 'bg-card hover:bg-accent/40'}"
										data-testid={`admin-slideshow.available-${board.kind}`}
									>
										<div class="bg-muted relative aspect-video w-full overflow-hidden rounded-md">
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
												<div class="flex size-full items-center justify-center">
													<Trophy class="text-muted-foreground size-8" aria-hidden="true" />
												</div>
											{/if}
											{#if included}
												<Badge
													class="bg-primary text-primary-foreground absolute top-2 right-2 gap-1 border-transparent px-1.5 py-0.5 text-[11px] shadow-xs"
												>
													<Check class="size-3" aria-hidden="true" />
													In Playlist
												</Badge>
											{/if}
										</div>

										<div class="flex items-start gap-2">
											<input
												type="checkbox"
												checked={included}
												aria-label={`Include ${board.title}`}
												onchange={() => toggleLeaderboard(board)}
												class="border-input text-primary mt-0.5 size-4 shrink-0 rounded"
											/>
											<div class="min-w-0 flex-1">
												<p class="truncate text-sm font-medium">{board.title}</p>
												<div class="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
													{#if !board.enabled}
														<Badge class="border-transparent bg-amber-500 text-white">
															Board Disabled
														</Badge>
													{/if}
													<Badge variant="outline"
														>{DEFAULT_LEADERBOARD_DURATION_SEC}s default</Badge
													>
												</div>
											</div>
										</div>
									</label>
								{/each}
							</div>
						</section>
					{/if}

					{#if showUrlsSection}
						<section
							class="bg-muted/20 space-y-3 rounded-xl border p-4"
							data-testid="admin-slideshow.urls-section"
						>
							<div class="flex flex-wrap items-center justify-between gap-2">
								<div class="flex items-center gap-2">
									<Globe class="text-primary size-4 shrink-0" aria-hidden="true" />
									<h3 class="text-sm font-semibold">Web URLs</h3>
									<Badge variant="secondary" class="px-1.5 py-0 text-xs">
										{selectedUrlCount}/{urlItems.length} selected
									</Badge>
								</div>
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
							{:else}
								<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
									{#each filteredUrls as item (item._id)}
										{const thumbKey = $derived(
											`${slideUniqueKey({ kind: 'url', urlId: item._id, url: item.url })}:${item.thumbnailUrl ?? ''}`
										)}
										{const included = $derived(isUrlIncluded(item))}
										<div
											class="flex flex-col justify-between gap-2.5 rounded-lg border p-3 transition {included
												? 'border-primary/60 bg-primary/5 ring-primary/20 ring-1'
												: 'bg-card hover:bg-accent/40'}"
											data-testid="admin-slideshow.url-item"
											data-url-id={item._id}
										>
											<label class="flex cursor-pointer flex-col gap-2.5">
												<div
													class="bg-muted relative aspect-video w-full overflow-hidden rounded-md"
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
														<div
															class="flex size-full flex-col items-center justify-center gap-2 px-3 text-center"
														>
															<Globe class="text-muted-foreground size-8" aria-hidden="true" />
															<span
																class="text-muted-foreground max-w-full truncate text-xs font-medium"
															>
																{extractUrlHostname(item.url)}
															</span>
														</div>
													{/if}
													{#if included}
														<Badge
															class="bg-primary text-primary-foreground absolute top-2 right-2 gap-1 border-transparent px-1.5 py-0.5 text-[11px] shadow-xs"
														>
															<Check class="size-3" aria-hidden="true" />
															In Playlist
														</Badge>
													{/if}
												</div>

												<div class="flex items-start gap-2">
													<input
														type="checkbox"
														checked={included}
														aria-label={`Include ${item.title}`}
														onchange={() => toggleUrlItem(item)}
														class="border-input text-primary mt-0.5 size-4 shrink-0 rounded"
													/>
													<div class="min-w-0 flex-1">
														<p class="truncate text-sm font-medium" title={item.title}>
															{item.title}
														</p>
														<div class="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
															<Badge variant="outline">Web URL</Badge>
															{#if item.thumbnailSource === 'pi_snapshot'}
																<Badge variant="secondary">Pi Snapshot</Badge>
															{:else if item.thumbnailSource === 'og_image'}
																<Badge variant="secondary">Web Preview</Badge>
															{:else}
																<Badge variant="outline">Syncs on Pi</Badge>
															{/if}
															<span class="text-muted-foreground">
																{DEFAULT_URL_DURATION_SEC}s default
															</span>
														</div>
														{#if item.note}
															<p
																class="text-muted-foreground mt-1 truncate text-xs"
																title={item.note}
															>
																{item.note}
															</p>
														{/if}
													</div>
												</div>
											</label>

											<div class="flex items-center justify-end gap-1 border-t pt-2">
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
													Edit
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
						</section>
					{/if}

					{#if showDriveSection}
						<section
							class="bg-muted/20 space-y-3 rounded-xl border p-4"
							data-testid="admin-slideshow.drive-media-section"
						>
							<div class="flex flex-wrap items-center justify-between gap-2">
								<div class="flex items-center gap-2">
									<ImageIcon class="text-primary size-4 shrink-0" aria-hidden="true" />
									<h3 class="text-sm font-semibold">Google Drive Media</h3>
									<Badge variant="secondary" class="px-1.5 py-0 text-xs">
										{selectedMediaCount}/{mediaItems.length} selected
									</Badge>
								</div>
								{#if driveFolderUrl}
									<a
										href={driveFolderUrl}
										target="_blank"
										rel="noopener noreferrer"
										class="text-primary inline-flex items-center gap-1 text-xs font-medium hover:underline"
									>
										Open Drive
										<ExternalLink class="size-3" aria-hidden="true" />
									</a>
								{/if}
							</div>

							{#if mediaLoading}
								<p class="text-muted-foreground py-4 text-center text-sm">
									Loading media library...
								</p>
							{:else if mediaItems.length === 0}
								<p class="text-muted-foreground py-4 text-center text-sm">
									No synced photos or videos yet. Save your shared Google Drive folder above and
									click "Sync Drive Folder".
								</p>
							{:else}
								<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
									{#each filteredMedia as item (item.driveFileId)}
										{const thumbKey = $derived(
											slideUniqueKey({
												kind: item.mediaKind,
												driveFileId: item.driveFileId
											})
										)}
										{const included = $derived(isMediaIncluded(item))}
										<label
											class="flex cursor-pointer flex-col gap-2.5 rounded-lg border p-3 transition {included
												? 'border-primary/60 bg-primary/5 ring-primary/20 ring-1'
												: 'bg-card hover:bg-accent/40'}"
											data-testid="admin-slideshow.media-item"
											data-drive-file-id={item.driveFileId}
										>
											<div class="bg-muted relative aspect-video w-full overflow-hidden rounded-md">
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
												{:else}
													<div class="flex size-full items-center justify-center">
														{#if item.mediaKind === 'video'}
															<Film class="text-muted-foreground size-8" aria-hidden="true" />
														{:else}
															<ImageIcon class="text-muted-foreground size-8" aria-hidden="true" />
														{/if}
													</div>
												{/if}
												{#if included}
													<Badge
														class="bg-primary text-primary-foreground absolute top-2 right-2 gap-1 border-transparent px-1.5 py-0.5 text-[11px] shadow-xs"
													>
														<Check class="size-3" aria-hidden="true" />
														In Playlist
													</Badge>
												{/if}
											</div>

											<div class="flex items-start gap-2">
												<input
													type="checkbox"
													checked={included}
													aria-label={`Include ${item.name}`}
													onchange={() => toggleMediaItem(item)}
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
														<span class="text-muted-foreground"
															>· {formatBytes(item.sizeBytes)}</span
														>
													</div>
												</div>
											</div>
										</label>
									{/each}
								</div>
							{/if}
						</section>
					{/if}
				{/if}
			</Card.Content>
		</Card.Root>

		<!-- Right: Sticky Selected / Playback Order -->
		<Card.Root
			class="flex flex-col lg:sticky lg:top-4 lg:col-span-5 lg:max-h-[calc(100vh-2rem)]"
			data-testid="admin-slideshow.selected-zone"
		>
			<Card.Header class="shrink-0 space-y-2.5 border-b pb-3">
				<div class="flex flex-wrap items-center justify-between gap-2">
					<div class="flex flex-wrap items-center gap-2">
						<Card.Title class="text-base">Selected / Playback Order</Card.Title>
						<Badge variant="secondary" class="px-1.5 py-0 text-xs">{draftSlides.length}</Badge>
						{#if isDirty}
							<Badge variant="secondary" class="border-amber-300 bg-amber-100 text-amber-900">
								Unsaved changes
							</Badge>
						{/if}
					</div>
				</div>

				<div class="flex flex-wrap items-center justify-between gap-2">
					<span class="text-muted-foreground text-xs" data-testid="admin-slideshow.loop-summary">
						{loopSummary}
					</span>

					<div class="flex items-center gap-2">
						{#if isDirty}
							<Button variant="ghost" size="sm" onclick={handleDiscardDraft} disabled={isSaving}>
								<RotateCcw class="mr-1 size-3.5" />
								Discard
							</Button>
						{/if}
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

			<Card.Content class="min-h-0 flex-1 overflow-y-auto pt-3">
				{#if isLoading}
					<p class="text-muted-foreground py-6 text-center text-sm">Loading playlists...</p>
				{:else if draftSlides.length === 0}
					<p
						class="text-muted-foreground rounded-lg border border-dashed px-4 py-8 text-center text-sm"
					>
						No items selected yet. Check any leaderboard, Web URL, or Google Drive media item on the
						left to add it to this playlist.
					</p>
				{:else}
					<div class="space-y-2" role="list">
						{#each draftSlides as slide, index (slide.id)}
							{const thumbUrl = $derived(resolveSlideThumbnail(slide))}
							{const boardDisabled = $derived(isBoardDisabledForSlide(slide))}
							{const thumbKey = $derived(`${slideUniqueKey(slide)}:${thumbUrl ?? ''}`)}
							{const libraryUrlItem = $derived(
								slide.kind === 'url'
									? ((slide.urlId ? urlById.get(slide.urlId) : undefined) ??
											(slide.url ? urlByUrl.get(slide.url) : undefined))
									: undefined
							)}
							<div
								role="listitem"
								draggable="true"
								ondragstart={(e) => handleDragStart(e, index)}
								ondragover={(e) => handleDragOver(e, index)}
								ondrop={(e) => handleDrop(e, index)}
								ondragend={handleDragEnd}
								class="bg-card space-y-2 rounded-lg border p-2.5 transition {dragOverIndex === index
									? 'ring-primary ring-2 ring-offset-1'
									: ''} {draggedIndex === index ? 'opacity-60' : ''}"
								data-testid="admin-slideshow.slide-row"
								data-slide-id={slide.id}
							>
								<!-- Row 1: Handle, Rank, Thumb, Title, Remove -->
								<div class="flex items-center gap-2">
									<span
										class="text-muted-foreground shrink-0 cursor-grab active:cursor-grabbing"
										title="Drag to reorder"
										aria-hidden="true"
									>
										<GripVertical class="size-4" />
									</span>
									<span class="text-muted-foreground w-5 shrink-0 font-mono text-xs font-semibold">
										#{index + 1}
									</span>
									<div
										class="bg-muted flex aspect-video w-16 shrink-0 items-center justify-center overflow-hidden rounded border"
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
											<Film class="text-muted-foreground size-4" aria-hidden="true" />
										{:else if slide.kind === 'image'}
											<ImageIcon class="text-muted-foreground size-4" aria-hidden="true" />
										{:else if slide.kind === 'url'}
											<Globe class="text-muted-foreground size-4" aria-hidden="true" />
										{:else}
											<Trophy class="text-muted-foreground size-4" aria-hidden="true" />
										{/if}
									</div>
									<span class="min-w-0 flex-1 truncate text-sm font-medium" title={slide.title}>
										{slide.title}
									</span>
									<Button
										variant="ghost"
										size="sm"
										class="text-muted-foreground hover:text-destructive size-7 shrink-0 p-0"
										aria-label={`Remove ${slide.title} from playlist`}
										onclick={() => uncheckSlide(index)}
									>
										<X class="size-4" />
									</Button>
								</div>

								<!-- Row 2: Metadata & Duration on left, Edit/Move actions on right -->
								<div class="flex flex-wrap items-center justify-between gap-2 pl-6">
									<div class="flex min-w-0 flex-wrap items-center gap-1.5 text-xs">
										<Badge variant="outline" class="px-1.5 py-0 text-[11px]">
											{slideKindLabel(slide.kind)}
										</Badge>
										{#if slide.sourceMissing}
											<Badge
												class="border-transparent bg-amber-500 px-1.5 py-0 text-[11px] text-white"
											>
												<AlertTriangle class="mr-1 size-3" />
												Missing in Drive
											</Badge>
										{/if}
										{#if boardDisabled}
											<Badge
												class="border-transparent bg-amber-500 px-1.5 py-0 text-[11px] text-white"
											>
												Board Disabled
											</Badge>
										{/if}
										{#if slide.kind === 'url' && slide.url}
											<span class="text-muted-foreground max-w-[140px] truncate" title={slide.url}>
												{extractUrlHostname(slide.url)}
											</span>
										{/if}
										{#if slide.kind === 'video'}
											<span class="text-muted-foreground">Plays full video (unmuted)</span>
										{:else}
											<label class="inline-flex items-center gap-1">
												<input
													type="number"
													min={MIN_SLIDE_DURATION_SEC}
													max={MAX_SLIDE_DURATION_SEC}
													value={slide.durationSec}
													aria-label={`Duration in seconds for ${slide.title}`}
													oninput={(e) => updateSlideDuration(index, e.currentTarget.value)}
													class="border-input bg-background w-14 rounded-md border px-1.5 py-0.5 text-xs"
												/>
												<span class="text-muted-foreground">s</span>
											</label>
										{/if}
									</div>

									<div class="flex shrink-0 items-center gap-1">
										{#if libraryUrlItem}
											<Button
												variant="outline"
												size="sm"
												class="size-7 p-0"
												aria-label={`Edit URL ${slide.title}`}
												onclick={() => openEditUrlDialog(libraryUrlItem)}
											>
												<Pencil class="size-3.5" />
											</Button>
										{/if}
										<Button
											variant="outline"
											size="sm"
											class="size-7 p-0"
											disabled={index === 0}
											aria-label={`Move ${slide.title} up`}
											onclick={() => moveSlide(index, index - 1)}
										>
											<ArrowUp class="size-3.5" />
										</Button>
										<Button
											variant="outline"
											size="sm"
											class="size-7 p-0"
											disabled={index === draftSlides.length - 1}
											aria-label={`Move ${slide.title} down`}
											onclick={() => moveSlide(index, index + 1)}
										>
											<ArrowDown class="size-3.5" />
										</Button>
									</div>
								</div>
							</div>
						{/each}
					</div>
				{/if}
			</Card.Content>
		</Card.Root>
	</div>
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
					{const showPiSnapshot = $derived(
						Boolean(
							editingUrlItem &&
							editingUrlItem.thumbnailUrl &&
							editingUrlItem.thumbnailSource === 'pi_snapshot' &&
							editingUrlItem.url === urlPreviewValidation.validUrl
						)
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
