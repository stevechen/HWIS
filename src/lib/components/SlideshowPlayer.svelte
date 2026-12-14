<script lang="ts">
	import { onMount } from 'svelte';
	import { fade } from 'svelte/transition';
	import { VolumeX } from '@lucide/svelte';
	import {
		filterEligibleSlides,
		resolveActivePlaylistForDisplay,
		type ResolvedDisplaySchedule,
		type SlideshowSlide
	} from '$convex/shared/slideshow';
	import { DEFAULT_LOCAL_MEDIA_BASE_URL } from '$lib/display-storage';
	import HouseLeaderboardBoard from '$lib/components/HouseLeaderboardBoard.svelte';
	import ClassLeaderboardBoard from '$lib/components/ClassLeaderboardBoard.svelte';
	import SlideshowStandby from '$lib/components/SlideshowStandby.svelte';

	type Props = {
		displayToken: string;
		displayId?: string;
		displayName?: string;
		playlistId?: string | null;
		playlistName?: string | null;
		slides: readonly SlideshowSlide[];
		schedules?: readonly ResolvedDisplaySchedule[];
		boards: {
			housesEnabled: boolean;
			classesEnabled: boolean;
		};
		/** Configurable local Pi media server URL (defaults to http://127.0.0.1:8787). */
		localMediaBaseUrl?: string;
		/** Optional test/preview seam to customize media URL resolution. */
		resolveMediaUrl?: (driveFileId: string, baseUrl: string) => string;
	};

	const ALL_FAILED_RETRY_MS = 10_000;
	const SCHEDULE_TICK_MS = 1_000;

	let {
		displayToken,
		displayId = '',
		displayName,
		playlistId = null,
		playlistName = null,
		slides,
		schedules = [],
		boards,
		localMediaBaseUrl = DEFAULT_LOCAL_MEDIA_BASE_URL,
		resolveMediaUrl
	}: Props = $props();

	let nowMs = $state(Date.now());
	let activeIndex = $state(0);
	let failedSlideIds = $state<string[]>([]);
	let replayNonce = $state(0);
	// Browsers block unmuted autoplay until the viewer interacts with the page.
	// When that happens we fall back to muted playback and offer an unmute prompt.
	let autoplayMutedFallback = $state(false);
	let activeVideoEl: HTMLVideoElement | null = null;

	onMount(() => {
		const clock = setInterval(() => {
			nowMs = Date.now();
		}, SCHEDULE_TICK_MS);
		return () => clearInterval(clock);
	});

	const resolvedPlaylist = $derived(
		resolveActivePlaylistForDisplay({
			displayId,
			defaultPlaylist: {
				playlistId,
				playlistName,
				slides
			},
			schedules,
			nowMs
		})
	);

	const eligibleSlides = $derived(
		filterEligibleSlides(resolvedPlaylist.slides, {
			housesEnabled: boards.housesEnabled,
			classesEnabled: boards.classesEnabled
		})
	);

	// Reset failed markers whenever the active playlist or slide composition changes so
	// scheduled switches and newly saved playlists take effect immediately.
	const playlistSignature = $derived(
		`${resolvedPlaylist.source}:${resolvedPlaylist.playlistId ?? ''}:${resolvedPlaylist.activeSchedule?.id ?? ''}::` +
			eligibleSlides.map((s) => `${s.id}:${s.driveFileId ?? ''}:${s.durationSec}`).join('|')
	);
	let lastSignature = '';
	$effect(() => {
		if (playlistSignature !== lastSignature) {
			lastSignature = playlistSignature;
			failedSlideIds = [];
			activeIndex = 0;
		}
	});

	const playableSlides = $derived(eligibleSlides.filter((s) => !failedSlideIds.includes(s.id)));

	const safeIndex = $derived(playableSlides.length > 0 ? activeIndex % playableSlides.length : 0);
	const currentSlide = $derived<SlideshowSlide | null>(playableSlides[safeIndex] ?? null);

	function getMediaUrl(driveFileId: string | undefined): string {
		if (!driveFileId) return '';
		if (resolveMediaUrl) {
			return resolveMediaUrl(driveFileId, localMediaBaseUrl);
		}
		const base = localMediaBaseUrl.replace(/\/+$/, '');
		return `${base}/media/${encodeURIComponent(driveFileId)}`;
	}

	function advanceSlide() {
		if (playableSlides.length === 0) return;
		const nextIndex = safeIndex + 1;
		if (nextIndex >= playableSlides.length) {
			// Completed one full cycle: retry any slides that failed/were downloading earlier.
			failedSlideIds = [];
			activeIndex = 0;
			if (playableSlides.length === 1) {
				replayNonce += 1;
			}
		} else {
			activeIndex = nextIndex;
		}
	}

	function handleSlideError(slideId: string) {
		if (!failedSlideIds.includes(slideId)) {
			failedSlideIds = [...failedSlideIds, slideId];
		}
		// `playableSlides` has already shrunk reactively after marking `slideId` failed,
		// so the next slide now sits at `activeIndex`; only wrap when past the end.
		if (activeIndex >= playableSlides.length) {
			activeIndex = 0;
		}
	}

	function handleVideoEnded() {
		advanceSlide();
	}

	function getErrorName(err: unknown): string {
		if (err instanceof Error) return err.name;
		if (typeof err === 'object' && err !== null && 'name' in err) {
			const name = err.name;
			return typeof name === 'string' ? name : '';
		}
		return '';
	}

	function handleUnmute() {
		autoplayMutedFallback = false;
		const video = activeVideoEl;
		if (!video) return;
		video.muted = false;
		if (!video.paused) return;
		const playPromise = video.play?.();
		if (playPromise && typeof playPromise.catch === 'function') {
			playPromise.catch((err: unknown) => {
				if (getErrorName(err) === 'AbortError') return;
				// Still blocked (e.g. programmatic click without user activation): stay muted.
				autoplayMutedFallback = true;
				video.muted = true;
			});
		}
	}

	const VIDEO_STALL_TIMEOUT_MS = 15_000;

	/**
	 * Starts unmuted playback and guards against rejected play() promises or
	 * permanently stalled streams so a broken video never freezes the TV.
	 */
	function monitorVideoPlayback(node: HTMLVideoElement, slideId: string) {
		let stallTimer: ReturnType<typeof setTimeout> | null = null;
		activeVideoEl = node;

		const clearStallTimer = () => {
			if (stallTimer !== null) {
				clearTimeout(stallTimer);
				stallTimer = null;
			}
		};

		const onStalled = () => {
			clearStallTimer();
			stallTimer = setTimeout(() => {
				handleSlideError(slideId);
			}, VIDEO_STALL_TIMEOUT_MS);
		};

		node.addEventListener('stalled', onStalled);
		node.addEventListener('playing', clearStallTimer);
		node.addEventListener('timeupdate', clearStallTimer);

		/**
		 * Fall back to muted playback when the browser blocks unmuted autoplay.
		 * A rejection of the muted retry (other than AbortError) fails the slide.
		 */
		const retryMuted = () => {
			autoplayMutedFallback = true;
			node.muted = true;
			const mutedPlayPromise = node.play?.();
			if (!mutedPlayPromise || typeof mutedPlayPromise.catch !== 'function') return;
			mutedPlayPromise.catch((err: unknown) => {
				if (getErrorName(err) === 'AbortError') return;
				handleSlideError(slideId);
			});
		};

		const playPromise = node.play?.();
		if (playPromise && typeof playPromise.catch === 'function') {
			playPromise.catch((err: unknown) => {
				const name = getErrorName(err);
				// Ignore AbortError caused by normal slide transition / unmount
				if (name === 'AbortError') return;
				// Unmuted autoplay is commonly blocked before the viewer interacts with
				// the page; play muted instead of dropping the slide to standby.
				if (name === 'NotAllowedError' && !node.muted) {
					retryMuted();
					return;
				}
				handleSlideError(slideId);
			});
		}

		return {
			destroy() {
				clearStallTimer();
				node.removeEventListener('stalled', onStalled);
				node.removeEventListener('playing', clearStallTimer);
				node.removeEventListener('timeupdate', clearStallTimer);
				if (activeVideoEl === node) {
					activeVideoEl = null;
				}
			}
		};
	}

	// Timed advancement for images and leaderboards (videos advance strictly on `ended`).
	$effect(() => {
		if (!currentSlide) return;
		if (currentSlide.kind === 'video') return;
		if (playableSlides.length <= 1 && failedSlideIds.length === 0) return;
		const delayMs = Math.max(1, currentSlide.durationSec) * 1000;
		const timer = setTimeout(() => {
			advanceSlide();
		}, delayMs);
		return () => clearTimeout(timer);
	});

	// If every eligible slide errored (e.g. Pi daemon still downloading initial media),
	// show standby and periodically clear failedSlideIds to retry.
	$effect(() => {
		if (eligibleSlides.length === 0 || playableSlides.length > 0) return;
		const timer = setTimeout(() => {
			failedSlideIds = [];
			activeIndex = 0;
		}, ALL_FAILED_RETRY_MS);
		return () => clearTimeout(timer);
	});
</script>

<div class="relative h-screen w-full overflow-hidden bg-[#050716]" data-testid="slideshow.player">
	{#if !currentSlide}
		<SlideshowStandby
			{displayName}
			message={eligibleSlides.length > 0
				? 'Syncing media files to this display...'
				: 'Waiting for active slideshow items from HWIS Admin.'}
		/>
	{:else}
		{#key `${safeIndex}:${currentSlide.id}:${replayNonce}`}
			{@const slideId = currentSlide.id}
			{@const slideKind = currentSlide.kind}
			{@const slideTitle = currentSlide.title}
			{@const slideDriveFileId = currentSlide.driveFileId}
			<div
				class="absolute inset-0 size-full"
				in:fade={{ duration: 500 }}
				out:fade={{ duration: 500 }}
				data-testid="slideshow.active-slide"
				data-slide-id={slideId}
				data-slide-kind={slideKind}
			>
				{#if slideKind === 'leaderboard_houses'}
					<HouseLeaderboardBoard {displayToken} embedded={true} />
				{:else if slideKind === 'leaderboard_classes'}
					<ClassLeaderboardBoard {displayToken} embedded={true} />
				{:else if slideKind === 'image'}
					{@const mediaUrl = getMediaUrl(slideDriveFileId)}
					<div class="relative flex size-full items-center justify-center overflow-hidden bg-black">
						<img
							src={mediaUrl}
							alt=""
							aria-hidden="true"
							class="pointer-events-none absolute inset-0 size-full scale-110 object-cover opacity-40 blur-2xl"
							data-testid="slideshow.backdrop"
						/>
						<img
							src={mediaUrl}
							alt={slideTitle}
							class="relative z-10 size-full object-contain"
							data-testid="slideshow.image-slide"
							onerror={() => handleSlideError(slideId)}
						/>
					</div>
				{:else if slideKind === 'video'}
					{@const mediaUrl = getMediaUrl(slideDriveFileId)}
					<div class="relative flex size-full items-center justify-center overflow-hidden bg-black">
						<div
							aria-hidden="true"
							class="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(30,41,90,0.45)_0%,rgba(5,7,22,0.95)_75%)] blur-2xl"
							data-testid="slideshow.backdrop"
						></div>
						<!-- svelte-ignore a11y_media_has_caption -->
						<video
							src={mediaUrl}
							autoplay
							playsinline
							muted={autoplayMutedFallback}
							use:monitorVideoPlayback={slideId}
							class="relative z-10 size-full object-contain"
							data-testid="slideshow.video-slide"
							onended={handleVideoEnded}
							onerror={() => handleSlideError(slideId)}
						></video>
						{#if autoplayMutedFallback}
							<button
								type="button"
								class="absolute right-4 bottom-4 z-20 inline-flex items-center gap-2 rounded-full bg-black/70 px-4 py-2 text-sm font-medium text-white backdrop-blur-sm transition-colors hover:bg-black/85 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
								data-testid="slideshow.unmute-prompt"
								onclick={handleUnmute}
							>
								<VolumeX class="size-4" />
								Sound muted by browser — click to unmute
							</button>
						{/if}
					</div>
				{/if}
			</div>
		{/key}
	{/if}
</div>
