<script lang="ts">
	import { page } from '$app/state';
	import HouseLeaderboardBoard from '$lib/components/HouseLeaderboardBoard.svelte';

	// Admin preview capture overrides the stored theme via ?theme= (see admin
	// leaderboards page) so each theme can be screenshotted without DB writes.
	const previewTheme = $derived(page.url.searchParams.get('theme'));
</script>

<svelte:head>
	<title>HWIS House Points</title>
</svelte:head>

<HouseLeaderboardBoard themeOverride={previewTheme} />
