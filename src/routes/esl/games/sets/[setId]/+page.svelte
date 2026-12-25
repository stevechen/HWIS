<script lang="ts">
	import { page } from '$app/state';
	import { useEslQuery } from '$lib/esl/auth.svelte';
	import { api } from '$convex/_generated/api';
	import type { Id } from '$convex/_generated/dataModel';
	import { ArrowLeft } from '@lucide/svelte';
	import QuestionSetEditor from '$lib/components/games/QuestionSetEditor.svelte';
	import { Button } from '$lib/components/ui/button';

	const setId = $derived(page.params.setId as Id<'game_sets'>);

	const dataQuery = useEslQuery(api.games.sets.getSetWithQuestions, () =>
		setId ? { setId } : 'skip'
	);

	const loadedSet = $derived(dataQuery.data?.set);
	const questions = $derived(dataQuery.data?.questions ?? []);
</script>

{#if dataQuery.isLoading}
	<div class="mx-auto w-full max-w-4xl p-6 sm:p-8">
		<p class="text-muted-foreground text-sm">Loading question set...</p>
	</div>
{:else if dataQuery.error || !loadedSet}
	<div class="mx-auto w-full max-w-4xl p-6 sm:p-8">
		<Button variant="ghost" size="sm" href="/esl/games">
			<ArrowLeft class="size-4" />
			<span>Back to Games</span>
		</Button>
		<div class="border-border bg-card mt-4 rounded-lg border p-6 text-center">
			<p class="font-medium">Question set unavailable</p>
			<p class="text-muted-foreground mt-1 text-sm">
				{dataQuery.error?.message ?? 'This set may have been deleted or is private.'}
			</p>
		</div>
	</div>
{:else}
	<QuestionSetEditor
		mode="edit"
		initialSet={loadedSet}
		initialQuestions={questions}
		canEdit={loadedSet.canEdit}
		justSaved={page.url.searchParams.get('saved') === '1'}
	/>
{/if}
