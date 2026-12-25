<script lang="ts">
	import QuestionSetEditor from '$lib/components/games/QuestionSetEditor.svelte';
</script>

<svelte:head>
	<title>New Question Set</title>
</svelte:head>

<QuestionSetEditor mode="create" canEdit={true} />
