<script lang="ts">
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { useConvexClient } from 'convex-svelte';
	import { api } from '$convex/_generated/api';
	import type { Id } from '$convex/_generated/dataModel';
	import {
		ArrowLeft,
		Copy,
		Download,
		FileSpreadsheet,
		Globe,
		Lock,
		MessageSquare,
		ListChecks,
		Play
	} from '@lucide/svelte';
	import { useEslQuery } from '$lib/esl/auth.svelte';
	import { e2eTagFromUrl } from '$lib/e2e-tag';
	import { uploadQuestionImage } from '$lib/games/image-upload';
	import QuestionCardEditor from '$lib/components/games/QuestionCardEditor.svelte';
	import BulkImportDialog from '$lib/components/games/BulkImportDialog.svelte';
	import type { ImportedQuestionInput } from '$convex/shared/games/import_export';
	import { Button } from '$lib/components/ui/button';
	import { Badge } from '$lib/components/ui/badge';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import * as Card from '$lib/components/ui/card';

	const client = useConvexClient();
	const setId = $derived(page.params.setId as Id<'game_sets'>);

	const dataQuery = useEslQuery(api.games.sets.getSetWithQuestions, () =>
		setId ? { setId } : 'skip'
	);

	const loadedSet = $derived(dataQuery.data?.set);
	const questions = $derived(dataQuery.data?.questions ?? []);
	const canEdit = $derived(loadedSet?.canEdit ?? false);

	let metaTitle = $state('');
	let metaDescription = $state('');
	let metaGrade = $state<'' | 'G7' | 'G8' | 'G9' | 'G10'>('');
	let metaTrack = $state<'' | 'CLIL' | 'Comm' | 'G9' | 'H10' | 'General'>('');
	let metaUnit = $state('');
	let metaTags = $state('');
	let metaSaving = $state(false);
	let metaSaved = $state(false);
	let importDialogOpen = $state(false);
	let exporting = $state(false);
	let actionError = $state('');
	let initializedSetId = $state('');

	$effect(() => {
		if (loadedSet && loadedSet._id !== initializedSetId) {
			initializedSetId = loadedSet._id;
			metaTitle = loadedSet.title;
			metaDescription = loadedSet.description ?? '';
			metaGrade = loadedSet.grade ?? '';
			metaTrack = loadedSet.track ?? '';
			metaUnit = loadedSet.unit ?? '';
			metaTags = loadedSet.tags.join(', ');
		}
	});

	async function saveMetadata(event: SubmitEvent) {
		event.preventDefault();
		if (!loadedSet || !canEdit) return;
		metaSaving = true;
		actionError = '';
		try {
			await client.mutation(api.games.sets.updateSet, {
				setId: loadedSet._id,
				title: metaTitle,
				description: metaDescription,
				clearDescription: metaDescription.trim().length === 0,
				...(metaGrade ? { grade: metaGrade } : { clearGrade: true }),
				...(metaTrack ? { track: metaTrack } : { clearTrack: true }),
				unit: metaUnit,
				clearUnit: metaUnit.trim().length === 0,
				tags: metaTags
					.split(',')
					.map((t) => t.trim().toLowerCase())
					.filter(Boolean)
			});
			metaSaved = true;
			setTimeout(() => (metaSaved = false), 1500);
		} catch (err) {
			actionError = err instanceof Error ? err.message : 'Failed to save set details.';
		} finally {
			metaSaving = false;
		}
	}

	async function toggleVisibility() {
		if (!loadedSet || !canEdit) return;
		actionError = '';
		try {
			await client.mutation(api.games.sets.updateSet, {
				setId: loadedSet._id,
				visibility: loadedSet.visibility === 'shared' ? 'private' : 'shared'
			});
		} catch (err) {
			actionError = err instanceof Error ? err.message : 'Failed to update visibility.';
		}
	}

	async function duplicateCurrentSet() {
		if (!loadedSet) return;
		actionError = '';
		try {
			const e2eTag = e2eTagFromUrl();
			const copyId = await client.mutation(api.games.sets.duplicateSet, {
				setId: loadedSet._id,
				...(e2eTag ? { e2eTag } : {})
			});
			await goto(`/esl/games/sets/${copyId}`);
		} catch (err) {
			actionError = err instanceof Error ? err.message : 'Failed to remix question set.';
		}
	}

	async function addQuestion(kind: 'multiple_choice' | 'open_prompt') {
		if (!loadedSet || !canEdit) return;
		actionError = '';
		try {
			if (kind === 'multiple_choice') {
				await client.mutation(api.games.questions.createQuestion, {
					setId: loadedSet._id,
					kind: 'multiple_choice',
					prompt: 'New multiple-choice question',
					options: ['Option A', 'Option B', 'Option C'],
					correctIndices: [0]
				});
			} else {
				await client.mutation(api.games.questions.createQuestion, {
					setId: loadedSet._id,
					kind: 'open_prompt',
					prompt: 'New open prompt question',
					modelAnswer: 'Sample answer'
				});
			}
		} catch (err) {
			actionError = err instanceof Error ? err.message : 'Failed to add question.';
		}
	}

	async function handleSaveQuestion(patch: {
		questionId: Id<'game_questions'>;
		kind: 'multiple_choice' | 'open_prompt';
		prompt: string;
		options?: string[];
		correctIndices?: number[];
		keepOptionOrder?: boolean;
		modelAnswer?: string;
		imageStorageId?: Id<'_storage'>;
		clearImage?: boolean;
	}) {
		await client.mutation(api.games.questions.updateQuestion, patch);
	}

	async function handleDeleteQuestion(questionId: Id<'game_questions'>) {
		actionError = '';
		try {
			await client.mutation(api.games.questions.deleteQuestion, { questionId });
		} catch (err) {
			actionError = err instanceof Error ? err.message : 'Failed to delete question.';
		}
	}

	async function handleMoveQuestion(index: number, direction: -1 | 1) {
		if (!loadedSet) return;
		const nextIndex = index + direction;
		if (nextIndex < 0 || nextIndex >= questions.length) return;
		const ids = questions.map((q) => q._id);
		const [moved] = ids.splice(index, 1);
		ids.splice(nextIndex, 0, moved);
		actionError = '';
		try {
			await client.mutation(api.games.questions.reorderQuestions, {
				setId: loadedSet._id,
				orderedQuestionIds: ids
			});
		} catch (err) {
			actionError = err instanceof Error ? err.message : 'Failed to reorder questions.';
		}
	}

	async function handleUploadImage(file: File): Promise<Id<'_storage'>> {
		return await uploadQuestionImage(client, file);
	}

	async function handleDiscardUpload(storageId: Id<'_storage'>): Promise<void> {
		await client.mutation(api.games.media.discardUnusedUpload, { storageId });
	}

	async function handleBulkImport(imported: ImportedQuestionInput[]) {
		if (!loadedSet) return;
		await client.mutation(api.games.questions.bulkImportQuestions, {
			setId: loadedSet._id,
			questions: imported
		});
	}

	async function handleExportJson() {
		if (!loadedSet) return;
		exporting = true;
		actionError = '';
		try {
			const payload = await client.query(api.games.sets.exportSetJson, { setId: loadedSet._id });
			const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
			const url = URL.createObjectURL(blob);
			const link = document.createElement('a');
			const slug = loadedSet.title
				.toLowerCase()
				.replace(/[^a-z0-9]+/g, '-')
				.replace(/^-|-$/g, '');
			link.href = url;
			link.download = `${slug || 'question-set'}.json`;
			document.body.appendChild(link);
			link.click();
			link.remove();
			URL.revokeObjectURL(url);
		} catch (err) {
			actionError = err instanceof Error ? err.message : 'Failed to export question set.';
		} finally {
			exporting = false;
		}
	}
</script>

<div class="mx-auto w-full max-w-4xl p-6 sm:p-8">
	<div class="mb-4 flex flex-wrap items-center justify-between gap-3">
		<Button variant="ghost" size="sm" href="/esl/games">
			<ArrowLeft class="size-4" />
			<span>Back to Games</span>
		</Button>
		{#if loadedSet}
			<div class="flex flex-wrap items-center gap-2">
				<Badge variant={loadedSet.visibility === 'shared' ? 'default' : 'secondary'}>
					{#if loadedSet.visibility === 'shared'}
						<Globe class="mr-1 size-3" />
						Shared with ESL
					{:else}
						<Lock class="mr-1 size-3" />
						Private
					{/if}
				</Badge>
				{#if canEdit}
					<Button variant="outline" size="sm" onclick={toggleVisibility}>
						{loadedSet.visibility === 'shared' ? 'Make Private' : 'Share with ESL'}
					</Button>
				{/if}
				<Button variant="outline" size="sm" onclick={duplicateCurrentSet}>
					<Copy class="size-3.5" />
					<span>Remix Copy</span>
				</Button>
				<Button
					size="sm"
					testId="set-editor.play-set"
					href={`/esl/games/launch?setId=${loadedSet._id}`}
				>
					<Play class="size-3.5" />
					<span>Play This Set</span>
				</Button>
				<Button
					variant="outline"
					size="sm"
					testId="set-editor.export-json"
					disabled={exporting}
					onclick={handleExportJson}
				>
					<Download class="size-3.5" />
					<span>{exporting ? 'Exporting...' : 'Export JSON'}</span>
				</Button>
			</div>
		{/if}
	</div>

	{#if actionError}
		<div
			role="alert"
			class="bg-destructive/10 text-destructive border-destructive/30 mb-4 rounded-lg border px-4 py-2 text-sm"
		>
			{actionError}
		</div>
	{/if}

	{#if dataQuery.isLoading}
		<p class="text-muted-foreground text-sm">Loading question set...</p>
	{:else if dataQuery.error || !loadedSet}
		<div class="border-border bg-card rounded-lg border p-6 text-center">
			<p class="font-medium">Question set unavailable</p>
			<p class="text-muted-foreground mt-1 text-sm">
				{dataQuery.error?.message ?? 'This set may have been deleted or is private.'}
			</p>
		</div>
	{:else}
		<Card.Root class="mb-6">
			<Card.Content class="pt-6">
				{#if canEdit}
					<form class="space-y-4" onsubmit={saveMetadata}>
						<div class="space-y-1.5">
							<Label for="set-title">Set Title</Label>
							<Input id="set-title" bind:value={metaTitle} required />
						</div>
						<div class="space-y-1.5">
							<Label for="set-description">Description</Label>
							<textarea
								id="set-description"
								rows={2}
								class="border-input bg-background w-full rounded-md border px-3 py-2 text-sm"
								bind:value={metaDescription}></textarea>
						</div>
						<div class="grid gap-3 sm:grid-cols-4">
							<div class="space-y-1.5">
								<Label for="set-grade">Grade</Label>
								<select
									id="set-grade"
									class="border-input bg-background h-9 w-full rounded-md border px-2 text-sm"
									bind:value={metaGrade}
								>
									<option value="">Any</option>
									<option value="G7">G7</option>
									<option value="G8">G8</option>
									<option value="G9">G9</option>
									<option value="G10">G10</option>
								</select>
							</div>
							<div class="space-y-1.5">
								<Label for="set-track">Track</Label>
								<select
									id="set-track"
									class="border-input bg-background h-9 w-full rounded-md border px-2 text-sm"
									bind:value={metaTrack}
								>
									<option value="">Any</option>
									<option value="CLIL">CLIL</option>
									<option value="Comm">Comm</option>
									<option value="G9">G9</option>
									<option value="H10">H10</option>
									<option value="General">General</option>
								</select>
							</div>
							<div class="space-y-1.5">
								<Label for="set-unit">Unit</Label>
								<Input id="set-unit" placeholder="Unit 3" bind:value={metaUnit} />
							</div>
							<div class="space-y-1.5">
								<Label for="set-tags">Tags</Label>
								<Input id="set-tags" placeholder="vocab, midterm" bind:value={metaTags} />
							</div>
						</div>
						<div class="flex items-center justify-between">
							<span class="text-muted-foreground text-xs">
								{loadedSet.questionCount}
								{loadedSet.questionCount === 1 ? 'question' : 'questions'} · By {loadedSet.authorName}
							</span>
							<Button type="submit" size="sm" disabled={metaSaving}>
								{metaSaving ? 'Saving...' : metaSaved ? 'Saved!' : 'Save Details'}
							</Button>
						</div>
					</form>
				{:else}
					<div>
						<h1 class="text-2xl font-bold">{loadedSet.title}</h1>
						{#if loadedSet.description}
							<p class="text-muted-foreground mt-1 text-sm">{loadedSet.description}</p>
						{/if}
						<p class="text-muted-foreground mt-2 text-xs">
							{loadedSet.questionCount}
							{loadedSet.questionCount === 1 ? 'question' : 'questions'} · By {loadedSet.authorName}
							(read-only — click Remix Copy to edit your own copy)
						</p>
					</div>
				{/if}
			</Card.Content>
		</Card.Root>

		<div class="mb-4 flex flex-wrap items-center justify-between gap-3">
			<h2 class="text-lg font-semibold">Questions ({questions.length})</h2>
			{#if canEdit}
				<div class="flex flex-wrap gap-2">
					<Button
						size="sm"
						variant="outline"
						testId="set-editor.bulk-import"
						onclick={() => (importDialogOpen = true)}
					>
						<FileSpreadsheet class="size-4" />
						<span>Bulk Import</span>
					</Button>
					<Button
						size="sm"
						variant="outline"
						testId="set-editor.add-mc"
						onclick={() => addQuestion('multiple_choice')}
					>
						<ListChecks class="size-4" />
						<span>Add Multiple Choice</span>
					</Button>
					<Button
						size="sm"
						variant="outline"
						testId="set-editor.add-open"
						onclick={() => addQuestion('open_prompt')}
					>
						<MessageSquare class="size-4" />
						<span>Add Open Prompt</span>
					</Button>
				</div>
			{/if}
		</div>

		{#if questions.length === 0}
			<div
				data-testid="set-editor.empty"
				class="border-border bg-card rounded-lg border border-dashed p-10 text-center"
			>
				<p class="text-sm font-medium">No questions yet.</p>
				<p class="text-muted-foreground mt-1 text-xs">
					Add a Multiple Choice or Open Prompt question to get started.
				</p>
			</div>
		{:else}
			<div class="space-y-4">
				{#each questions as question, idx (question._id)}
					<QuestionCardEditor
						{question}
						index={idx}
						total={questions.length}
						{canEdit}
						onSave={handleSaveQuestion}
						onDelete={handleDeleteQuestion}
						onMove={handleMoveQuestion}
						onUploadImage={handleUploadImage}
						onDiscardUpload={handleDiscardUpload}
					/>
				{/each}
			</div>
		{/if}
	{/if}
</div>

<BulkImportDialog bind:open={importDialogOpen} onImport={handleBulkImport} />
