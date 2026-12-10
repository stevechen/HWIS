<script lang="ts">
	import { page } from '$app/state';
	import ClassLeaderboardBoard from '$lib/components/ClassLeaderboardBoard.svelte';

	// Admin preview capture overrides the stored theme via ?theme= (see admin
	// leaderboards page) so each theme can be screenshotted without DB writes.
	const previewTheme = $derived(page.url.searchParams.get('theme'));
</script>

<svelte:head>
	<title>HWIS Class Leaderboard</title>
</svelte:head>

<ClassLeaderboardBoard themeOverride={previewTheme} />
