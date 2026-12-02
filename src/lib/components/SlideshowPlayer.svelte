<script lang="ts">
	import { onMount } from 'svelte';
	import { fade } from 'svelte/transition';
	import {
		filterEligibleSlides,
		taiwanDateString,
		type SlideshowSlide
	} from '$convex/shared/slideshow';
	import HouseLeaderboardBoard from '$lib/components/HouseLeaderboardBoard.svelte';
	import ClassLeaderboardBoard from '$lib/components/ClassLeaderboardBoard.svelte';
	import SlideshowStandby from '$lib/components/SlideshowStandby.svelte';

	type Props = {
		displayToken: string;
		displayName?: string;
		slides: readonly SlideshowSlide[];
		boards: {
			housesEnabled: boolean;
			classesEnabled: boolean;
		};
	};

	let { displayToken, displayName, slides, boards }: Props = $props();

	let nowMs = $state(Date.now());
	let activeIndex = $state(0);

	onMount(() => {
		const clock = setInterval(() => {
			nowMs = Date.now();
		}, 60_000);
		return () => clearInterval(clock);
	});

	const taiwanToday = $derived(taiwanDateString(nowMs));

	const eligibleSlides = $derived(
		filterEligibleSlides(slides, {
			taiwanToday,
			housesEnabled: boards.housesEnabled,
			classesEnabled: boards.classesEnabled
		}).filter((s) => s.kind === 'leaderboard_houses' || s.kind === 'leaderboard_classes')
	);

	const safeIndex = $derived(eligibleSlides.length > 0 ? activeIndex % eligibleSlides.length : 0);
	const currentSlide = $derived<SlideshowSlide | null>(eligibleSlides[safeIndex] ?? null);

	// Advance timed slides (leaderboards and images) on their configured duration
	$effect(() => {
		if (!currentSlide || eligibleSlides.length <= 1) return;
		const delayMs = Math.max(1, currentSlide.durationSec) * 1000;
		const timer = setTimeout(() => {
			activeIndex = (safeIndex + 1) % eligibleSlides.length;
		}, delayMs);
		return () => clearTimeout(timer);
	});
</script>

<div class="relative h-screen w-full overflow-hidden bg-[#050716]" data-testid="slideshow.player">
	{#if !currentSlide}
		<SlideshowStandby {displayName} />
	{:else}
		{#key `${safeIndex}:${currentSlide.id}`}
			<div
				class="absolute inset-0 h-full w-full"
				in:fade={{ duration: 500 }}
				out:fade={{ duration: 500 }}
				data-testid="slideshow.active-slide"
				data-slide-id={currentSlide.id}
				data-slide-kind={currentSlide.kind}
			>
				{#if currentSlide.kind === 'leaderboard_houses'}
					<HouseLeaderboardBoard {displayToken} embedded={true} />
				{:else if currentSlide.kind === 'leaderboard_classes'}
					<ClassLeaderboardBoard {displayToken} embedded={true} />
				{/if}
			</div>
		{/key}
	{/if}
</div>
