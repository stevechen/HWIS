<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { fade } from 'svelte/transition';
	import { VolumeX } from '@lucide/svelte';
	import {
		filterEligibleSlides,
		urlSlideCacheKey,
		type ActivePlaylistResolution,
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
		/** Bumped by the display route when the Pi daemon downloaded new media files. */
		mediaSyncNonce?: number;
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
		resolveMediaUrl,
		mediaSyncNonce = 0
	}: Props = $props();

	let nowMs = $state(Date.now());
	let activeIndex = $state(0);
	let failedSlideIds = $state<string[]>([]);
	let replayNonce = $state(0);
	// Media URL version per slide. A sync only bumps the version for slides that are not
	// on screen, so the slide currently playing keeps the exact `src` it mounted with:
	// its element is never reloaded and its countdown is never restarted mid-play.
	let mediaVersions = $state<Record<string, number>>({});
	// Version every slide was mounted with when the playlist signature last changed.
	// A sync that arrives mid-play bumps `mediaVersions` for off-screen slides only, so
	// `baselineMediaVersion` keeps the visible slide's already-mounted `?v=` URL stable.
	let baselineMediaVersion = $state(0);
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

	// `nowMs` ticks every second. Reduce it to the primitive ID of the winning schedule
	// so downstream derived state only invalidates when a schedule boundary is actually
	// crossed, instead of producing fresh arrays/objects on every clock tick.
	const activeScheduleId = $derived.by<string | null>(() => {
		let allMatch: string | null = null;
		for (const schedule of schedules) {
			if (nowMs < schedule.startAt || nowMs >= schedule.endAt) continue;
			if (schedule.targetScope === 'displays' && schedule.displayIds.includes(displayId)) {
				return schedule.id;
			}
			if (schedule.targetScope === 'all' && !allMatch) {
				allMatch = schedule.id;
			}
		}
		return allMatch;
	});

	const activeSchedule = $derived(
		activeScheduleId
			? (schedules.find((schedule) => schedule.id === activeScheduleId) ?? null)
			: null
	);

	// Mirrors `resolveActivePlaylistForDisplay` precedence (display-specific > all displays >
	// non-empty default playlist > none) without reading `nowMs` directly, in sync
	// with #314's immediate schedule switching behavior.
	const resolvedPlaylist: ActivePlaylistResolution = $derived.by(() => {
		if (activeSchedule) {
			return {
				source: 'schedule',
				playlistId: activeSchedule.playlistId,
				playlistName: activeSchedule.playlistName,
				slides: activeSchedule.slides,
				activeSchedule
			};
		}
		if (slides.length > 0) {
			return {
				source: 'default',
				playlistId,
				playlistName,
				slides,
				activeSchedule: null
			};
		}
		return {
			source: 'none',
			playlistId,
			playlistName,
			slides: [],
			activeSchedule: null
		};
	});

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
			eligibleSlides
				.map((s) => `${s.id}:${s.kind}:${s.driveFileId ?? ''}:${s.url ?? ''}:${s.durationSec}`)
				.join('|')
	);
	let lastSignature = '';
	$effect(() => {
		if (playlistSignature !== lastSignature) {
			lastSignature = playlistSignature;
			const currentNonce = untrack(() => mediaSyncNonce);
			baselineMediaVersion = currentNonce;
			failedSlideIds = [];
			activeIndex = 0;
			mediaVersions = {};
		}
	});

	const playableSlides = $derived(eligibleSlides.filter((s) => !failedSlideIds.includes(s.id)));

	const safeIndex = $derived(playableSlides.length > 0 ? activeIndex % playableSlides.length : 0);
	const currentSlide = $derived<SlideshowSlide | null>(playableSlides[safeIndex] ?? null);

	// Primitive projections of the current player state. Timer effects depend on these
	// instead of arrays/objects so 1s schedule clock ticks cannot restart their timers.
	const playableSlideCount = $derived(playableSlides.length);
	const failedSlideCount = $derived(failedSlideIds.length);
	const currentSlideId = $derived(currentSlide?.id ?? null);
	const currentSlideKind = $derived(currentSlide?.kind ?? null);
	const currentSlideDurationSec = $derived(currentSlide?.durationSec ?? 0);
	const allEligibleFailed = $derived(eligibleSlides.length > 0 && playableSlideCount === 0);
	// The media version the visible slide actually mounted with. A `mediaSyncNonce` bump
	// only raises this once the slide leaves the screen (see `advanceSlide`), so a
	// single-image playlist can refresh its file in place without remounting mid-play.
	const currentSlideMediaVersion = $derived(
		currentSlideId !== null ? (mediaVersions[currentSlideId] ?? baselineMediaVersion) : 0
	);
	// A single image or cached URL snapshot whose file was just updated still needs to
	// rotate to pick up the new `?v=` URL, otherwise it would stay on the stale `src` forever.
	const currentSlideNeedsMediaRefresh = $derived(
		(currentSlideKind === 'image' || currentSlideKind === 'url') &&
			currentSlideMediaVersion < mediaSyncNonce
	);
	// A single primitive for "does the current slide still have somewhere to advance to?".
	// Kept primitive (and index-free) so recovering a failed earlier slide, which shifts
	// `safeIndex` behind the playing slide, does not restart the active slide's timer.
	const shouldAutoAdvance = $derived(
		playableSlideCount > 1 || failedSlideCount > 0 || currentSlideNeedsMediaRefresh
	);

	function getMediaUrl(driveFileId: string | undefined, version = 0): string {
		if (!driveFileId) return '';
		if (resolveMediaUrl) {
			return resolveMediaUrl(driveFileId, localMediaBaseUrl);
		}
		const base = localMediaBaseUrl.replace(/\/+$/, '');
		const url = `${base}/media/${encodeURIComponent(driveFileId)}`;
		// Cache-bust only after a media sync so existing version-0 URLs stay identical.
		return version > 0 ? `${url}?v=${version}` : url;
	}

	function advanceSlide() {
		if (playableSlides.length === 0) return;
		// The slide is leaving the screen, so it may now adopt the newest media version.
		// If its Drive file was overwritten in place while playing, it finishes smoothly
		// on the `src` it mounted with and picks up the fresh `?v=` URL on the next loop.
		const leavingId = currentSlideId;
		if (
			leavingId !== null &&
			(mediaVersions[leavingId] ?? baselineMediaVersion) !== mediaSyncNonce
		) {
			mediaVersions = { ...mediaVersions, [leavingId]: mediaSyncNonce };
		}
		const nextIndex = safeIndex + 1;
		if (nextIndex >= playableSlides.length) {
			// Completed one full cycle: retry any slides that failed/were downloading earlier.
			failedSlideIds = [];
			activeIndex = 0;
			if (leavingId !== null && currentSlideId === leavingId) {
				if (playableSlides.length > 1) {
					activeIndex = 1;
				} else {
					replayNonce += 1;
				}
			}
		} else {
			activeIndex = nextIndex;
		}
	}

	function handleSlideError(slideId: string, mountNonce?: number) {
		if (slideId !== currentSlideId || (mountNonce !== undefined && mountNonce !== replayNonce))
			return;
		if (!failedSlideIds.includes(slideId)) {
			failedSlideIds = [...failedSlideIds, slideId];
		}
		// The failing slide is no longer on screen, so let its retry pick up the newest media
		// version instead of a URL it may have cached before the file was re-downloaded.
		if ((mediaVersions[slideId] ?? baselineMediaVersion) !== mediaSyncNonce) {
			mediaVersions = { ...mediaVersions, [slideId]: mediaSyncNonce };
		}
		// `playableSlides` has already shrunk reactively after marking `slideId` failed,
		// so the next slide now sits at `activeIndex`; only wrap when past the end.
		if (activeIndex >= playableSlides.length) {
			activeIndex = 0;
		}
	}

	function handleVideoEnded(event: Event, slideId: string, mountNonce: number) {
		if (
			slideId !== currentSlideId ||
			mountNonce !== replayNonce ||
			(activeVideoEl !== null && event.currentTarget !== activeVideoEl)
		)
			return;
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
	function monitorVideoPlayback(
		node: HTMLVideoElement,
		params: { slideId: string; mountNonce: number }
	) {
		let stallTimer: ReturnType<typeof setTimeout> | null = null;
		let destroyed = false;
		activeVideoEl = node;

		const clearStallTimer = () => {
			if (stallTimer !== null) {
				clearTimeout(stallTimer);
				stallTimer = null;
			}
		};

		const onStalled = () => {
			if (destroyed || activeVideoEl !== node) return;
			clearStallTimer();
			stallTimer = setTimeout(() => {
				if (destroyed || activeVideoEl !== node) return;
				handleSlideError(params.slideId, params.mountNonce);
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
			if (destroyed || activeVideoEl !== node) return;
			autoplayMutedFallback = true;
			node.muted = true;
			const mutedPlayPromise = node.play?.();
			if (!mutedPlayPromise || typeof mutedPlayPromise.catch !== 'function') return;
			mutedPlayPromise.catch((err: unknown) => {
				if (destroyed || activeVideoEl !== node) return;
				if (getErrorName(err) === 'AbortError') return;
				handleSlideError(params.slideId, params.mountNonce);
			});
		};

		const playPromise = node.play?.();
		if (playPromise && typeof playPromise.catch === 'function') {
			playPromise.catch((err: unknown) => {
				if (destroyed || activeVideoEl !== node) return;
				const name = getErrorName(err);
				// Ignore AbortError caused by normal slide transition / unmount
				if (name === 'AbortError') return;
				// Unmuted autoplay is commonly blocked before the viewer interacts with
				// the page; play muted instead of dropping the slide to standby.
				if (name === 'NotAllowedError' && !node.muted) {
					retryMuted();
					return;
				}
				handleSlideError(params.slideId, params.mountNonce);
			});
		}

		return {
			destroy() {
				destroyed = true;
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
		// Read primitives only: restarting on array/object identity would let the 1s
		// schedule clock cancel this timer before it ever fires.
		const slideId = currentSlideId;
		const slideKind = currentSlideKind;
		const durationSec = currentSlideDurationSec;
		const autoAdvance = shouldAutoAdvance;
		const nonce = replayNonce;
		if (slideId === null || slideKind === null) return;
		if (slideKind === 'video') return;
		if (!autoAdvance) return;
		const delayMs = Math.max(1, durationSec) * 1000;
		const timer = setTimeout(() => {
			// Ignore a stale timer if the player already moved to another slide.
			if (currentSlideId !== slideId || replayNonce !== nonce) return;
			advanceSlide();
		}, delayMs);
		return () => clearTimeout(timer);
	});

	// If every eligible slide errored (e.g. Pi daemon still downloading initial media),
	// show standby and periodically clear failedSlideIds to retry.
	$effect(() => {
		if (!allEligibleFailed) return;
		const timer = setTimeout(() => {
			failedSlideIds = [];
			activeIndex = 0;
		}, ALL_FAILED_RETRY_MS);
		return () => clearTimeout(timer);
	});

	// New media finished downloading on the Pi. Clear failed markers so slides that 404'd
	// (including the all-failed standby) become playable immediately. Everything except the
	// nonce is read untracked so this only runs when `mediaSyncNonce` actually changes, and
	// the currently playing slide stays pinned so clearing failures before it cannot yank
	// the TV back to an earlier slide mid-play.
	$effect(() => {
		const nonce = mediaSyncNonce;
		if (nonce <= 0) return;
		const eligible = untrack(() => eligibleSlides);
		const activeId = untrack(() => currentSlideId);
		// Bump the URL version of every slide that is not on screen so it reloads the
		// freshly downloaded file next time it mounts; the visible slide keeps its version
		// so its element is not reloaded (and its timer is not restarted) mid-play.
		const previousVersions = untrack(() => mediaVersions);
		const baseline = untrack(() => baselineMediaVersion);
		mediaVersions = Object.fromEntries(
			eligible.map((slide) => [
				slide.id,
				slide.id === activeId ? (previousVersions[slide.id] ?? baseline) : nonce
			])
		);
		if (untrack(() => failedSlideIds).length === 0) return;
		const activeIdx = activeId === null ? -1 : eligible.findIndex((slide) => slide.id === activeId);
		failedSlideIds = [];
		if (activeIdx >= 0) {
			activeIndex = activeIdx;
		}
	});
</script>

{#snippet cachedMediaSlide(
	mediaUrl: string,
	slideTitle: string,
	slideId: string,
	mountNonce: number,
	testId: string
)}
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
			data-testid={testId}
			onerror={() => handleSlideError(slideId, mountNonce)}
		/>
	</div>
{/snippet}

<div class="relative h-screen w-full overflow-hidden bg-[#050716]" data-testid="slideshow.player">
	{#if !currentSlide}
		<SlideshowStandby
			{displayName}
			message={eligibleSlides.length > 0
				? 'Syncing media files to this display...'
				: 'Waiting for active slideshow items from HWIS Admin.'}
		/>
	{:else}
		{#key `${currentSlide.id}:${currentSlide.url ?? ''}:${replayNonce}`}
			{const slideId = $derived(currentSlide.id)}
			{const slideKind = $derived(currentSlide.kind)}
			{const slideTitle = $derived(currentSlide.title)}
			{const slideDriveFileId = $derived(currentSlide.driveFileId)}
			{const slideUrl = $derived(currentSlide.url)}
			{const mountNonce = $derived(replayNonce)}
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
					{const mediaUrl = $derived(
						getMediaUrl(slideDriveFileId, mediaVersions[slideId] ?? baselineMediaVersion)
					)}
					{@render cachedMediaSlide(
						mediaUrl,
						slideTitle,
						slideId,
						mountNonce,
						'slideshow.image-slide'
					)}
				{:else if slideKind === 'video'}
					{const mediaUrl = $derived(
						getMediaUrl(slideDriveFileId, mediaVersions[slideId] ?? baselineMediaVersion)
					)}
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
							use:monitorVideoPlayback={{ slideId, mountNonce }}
							class="relative z-10 size-full object-contain"
							data-testid="slideshow.video-slide"
							onended={(event) => handleVideoEnded(event, slideId, mountNonce)}
							onerror={() => handleSlideError(slideId, mountNonce)}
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
				{:else if slideKind === 'url' && slideUrl}
					{const mediaUrl = $derived(
						getMediaUrl(
							urlSlideCacheKey({ urlId: currentSlide.urlId, url: slideUrl }),
							mediaVersions[slideId] ?? baselineMediaVersion
						)
					)}
					{@render cachedMediaSlide(
						mediaUrl,
						slideTitle,
						slideId,
						mountNonce,
						'slideshow.url-slide'
					)}
				{/if}
			</div>
		{/key}
	{/if}
</div>
