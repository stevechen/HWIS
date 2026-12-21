<script lang="ts">
	import { goto } from '$app/navigation';
	import { useConvexClient } from 'convex-svelte';
	import { api } from '$convex/_generated/api';
	import type { Id } from '$convex/_generated/dataModel';
	import type { FunctionReturnType } from 'convex/server';
	import {
		Bookmark,
		Copy,
		Globe,
		Lock,
		Pencil,
		Play,
		Plus,
		Search,
		Trash2,
		Gamepad2
	} from '@lucide/svelte';
	import { useEslQuery } from '$lib/esl/auth.svelte';
	import { e2eTagFromUrl } from '$lib/e2e-tag';
	import { Button } from '$lib/components/ui/button';
	import * as Card from '$lib/components/ui/card';
	import { Badge } from '$lib/components/ui/badge';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import * as Dialog from '$lib/components/ui/dialog';

	type SetSummary = FunctionReturnType<typeof api.games.sets.listMySets>[number];
	type GradeFilter = '' | 'G7' | 'G8' | 'G9' | 'G10';
	type TrackFilter = '' | 'CLIL' | 'Comm' | 'G9' | 'H10' | 'General';

	const client = useConvexClient();

	let activeTab = $state<'mine' | 'library' | 'saved'>('mine');
	let search = $state('');
	let gradeFilter = $state<GradeFilter>('');
	let trackFilter = $state<TrackFilter>('');
	let tagFilter = $state('');

	let createDialogOpen = $state(false);
	let newTitle = $state('');
	let newDescription = $state('');
	let newGrade = $state<GradeFilter>('');
	let newTrack = $state<TrackFilter>('');
	let newUnit = $state('');
	let newTags = $state('');
	let newVisibility = $state<'private' | 'shared'>('private');
	let creating = $state(false);
	let formError = $state('');

	let pendingDelete = $state<SetSummary | null>(null);
	let deleting = $state(false);
	let actionError = $state('');

	const mySetsQuery = useEslQuery(api.games.sets.listMySets, () => ({
		...(search.trim() ? { search: search.trim() } : {}),
		...(gradeFilter ? { grade: gradeFilter } : {}),
		...(trackFilter ? { track: trackFilter } : {}),
		...(tagFilter.trim() ? { tag: tagFilter.trim() } : {})
	}));

	const librarySetsQuery = useEslQuery(api.games.sets.listLibrarySets, () => ({
		...(search.trim() ? { search: search.trim() } : {}),
		...(gradeFilter ? { grade: gradeFilter } : {}),
		...(trackFilter ? { track: trackFilter } : {}),
		...(tagFilter.trim() ? { tag: tagFilter.trim() } : {})
	}));

	const sessionsQuery = useEslQuery(api.games.sessions.listMySessions, () => ({}));
	const presetsQuery = useEslQuery(api.games.presets.listMyPresets, () => ({}));

	const sessions = $derived(sessionsQuery.data ?? []);
	const activeSessions = $derived(sessions.filter((s) => s.status === 'active'));
	const finishedSessions = $derived(sessions.filter((s) => s.status === 'finished'));
	const presets = $derived(presetsQuery.data ?? []);

	const displayedSets = $derived(
		activeTab === 'mine' ? (mySetsQuery.data ?? []) : (librarySetsQuery.data ?? [])
	);
	const isLoading = $derived(
		activeTab === 'mine' ? mySetsQuery.isLoading : librarySetsQuery.isLoading
	);

	function parseTags(raw: string): string[] {
		return raw
			.split(',')
			.map((t) => t.trim().toLowerCase())
			.filter(Boolean);
	}

	function resetCreateForm() {
		newTitle = '';
		newDescription = '';
		newGrade = '';
		newTrack = '';
		newUnit = '';
		newTags = '';
		newVisibility = 'private';
		formError = '';
	}

	async function handleCreateSet(event: SubmitEvent) {
		event.preventDefault();
		formError = '';
		if (!newTitle.trim()) {
			formError = 'Please enter a title for the question set.';
			return;
		}
		creating = true;
		try {
			const e2eTag = e2eTagFromUrl();
			const setId = await client.mutation(api.games.sets.createSet, {
				title: newTitle.trim(),
				...(newDescription.trim() ? { description: newDescription.trim() } : {}),
				visibility: newVisibility,
				...(newGrade ? { grade: newGrade } : {}),
				...(newTrack ? { track: newTrack } : {}),
				...(newUnit.trim() ? { unit: newUnit.trim() } : {}),
				tags: parseTags(newTags),
				...(e2eTag ? { e2eTag } : {})
			});
			createDialogOpen = false;
			resetCreateForm();
			await goto(`/esl/games/sets/${setId}`);
		} catch (err) {
			formError = err instanceof Error ? err.message : 'Failed to create question set.';
		} finally {
			creating = false;
		}
	}

	async function handleToggleVisibility(set: SetSummary) {
		actionError = '';
		try {
			await client.mutation(api.games.sets.updateSet, {
				setId: set._id,
				visibility: set.visibility === 'shared' ? 'private' : 'shared'
			});
		} catch (err) {
			actionError = err instanceof Error ? err.message : 'Failed to update sharing setting.';
		}
	}

	async function handleDuplicate(setId: Id<'game_sets'>) {
		actionError = '';
		try {
			const e2eTag = e2eTagFromUrl();
			const copyId = await client.mutation(api.games.sets.duplicateSet, {
				setId,
				...(e2eTag ? { e2eTag } : {})
			});
			await goto(`/esl/games/sets/${copyId}`);
		} catch (err) {
			actionError = err instanceof Error ? err.message : 'Failed to duplicate question set.';
		}
	}

	async function handleDeleteSession(sessionId: Id<'game_sessions'>) {
		actionError = '';
		try {
			await client.mutation(api.games.sessions.deleteSession, { sessionId });
		} catch (err) {
			actionError = err instanceof Error ? err.message : 'Failed to delete session.';
		}
	}

	async function handleDeletePreset(presetId: Id<'game_presets'>) {
		actionError = '';
		try {
			await client.mutation(api.games.presets.deletePreset, { presetId });
		} catch (err) {
			actionError = err instanceof Error ? err.message : 'Failed to delete saved game.';
		}
	}

	async function confirmDelete() {
		if (!pendingDelete) return;
		deleting = true;
		actionError = '';
		try {
			await client.mutation(api.games.sets.deleteSet, { setId: pendingDelete._id });
			pendingDelete = null;
		} catch (err) {
			actionError = err instanceof Error ? err.message : 'Failed to delete question set.';
		} finally {
			deleting = false;
		}
	}
</script>

<div class="mx-auto w-full max-w-6xl p-6 sm:p-8">
	<div class="flex flex-wrap items-start justify-between gap-4">
		<div>
			<h1
				data-testid="esl-games.title"
				class="flex items-center gap-2 text-2xl font-bold text-emerald-900 dark:text-emerald-100"
			>
				<Gamepad2 class="size-6" />
				<span>Review Games</span>
			</h1>
			<p class="text-muted-foreground mt-1 text-sm">
				Build reusable ESL question sets, share them with colleagues, and launch review games.
			</p>
		</div>

		<div class="flex flex-wrap items-center gap-2">
			<Button variant="outline" href="/esl/games/launch" testId="esl-games.launch">
				<Play class="size-4" />
				<span>Launch Game</span>
			</Button>
			<Button
				testId="esl-games.new-set"
				onclick={() => {
					resetCreateForm();
					createDialogOpen = true;
				}}
			>
				<Plus class="size-4" />
				<span>New Question Set</span>
			</Button>
		</div>
	</div>

	{#if activeSessions.length > 0}
		<section
			aria-label="Active sessions"
			data-testid="esl-games.active-sessions"
			class="mt-6 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4"
		>
			<div class="mb-3 flex items-center justify-between">
				<h2 class="text-sm font-semibold text-emerald-900 dark:text-emerald-200">
					Resume Active Games ({activeSessions.length})
				</h2>
			</div>
			<div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
				{#each activeSessions as session (session._id)}
					<div
						class="bg-card flex items-center justify-between gap-3 rounded-lg border p-3 shadow-xs"
					>
						<div class="min-w-0">
							<p class="truncate text-sm font-semibold">{session.title}</p>
							<p class="text-muted-foreground text-xs">
								{session.tilesRemaining}/{session.totalTiles} tiles left · {session.teamCount} teams
								{#if session.classLabel}
									· {session.classLabel}
								{/if}
							</p>
						</div>
						<div class="flex shrink-0 items-center gap-1">
							<Button size="sm" href={`/esl/games/play/${session._id}`}>
								<Play class="size-3.5" />
								<span>Resume</span>
							</Button>
							<Button
								size="icon-sm"
								variant="ghost"
								class="text-destructive"
								aria-label={`Delete session ${session.title}`}
								onclick={() => handleDeleteSession(session._id)}
							>
								<Trash2 class="size-3.5" />
							</Button>
						</div>
					</div>
				{/each}
			</div>
		</section>
	{/if}

	{#if finishedSessions.length > 0}
		<details
			data-testid="esl-games.finished-sessions"
			class="border-border bg-card mt-4 rounded-xl border p-3"
		>
			<summary class="text-muted-foreground cursor-pointer text-xs font-semibold">
				Recent Finished Games ({finishedSessions.length})
			</summary>
			<div class="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
				{#each finishedSessions as session (session._id)}
					<div class="flex items-center justify-between gap-2 rounded-lg border p-2.5 text-xs">
						<div class="min-w-0">
							<p class="truncate font-semibold">{session.title}</p>
							<p class="text-muted-foreground">
								Winner: {session.leaderName ?? '—'} ({session.leaderScore} pts)
								{#if session.classLabel}
									· {session.classLabel}{/if}
							</p>
						</div>
						<div class="flex shrink-0 items-center gap-1">
							<Button size="sm" variant="outline" href={`/esl/games/play/${session._id}`}>
								View
							</Button>
							<Button
								size="icon-sm"
								variant="ghost"
								class="text-destructive"
								aria-label={`Delete session ${session.title}`}
								onclick={() => handleDeleteSession(session._id)}
							>
								<Trash2 class="size-3.5" />
							</Button>
						</div>
					</div>
				{/each}
			</div>
		</details>
	{/if}

	{#if actionError}
		<div
			role="alert"
			class="bg-destructive/10 text-destructive border-destructive/30 mt-4 rounded-lg border px-4 py-2 text-sm"
		>
			{actionError}
		</div>
	{/if}

	<div class="mt-6 flex flex-wrap items-center justify-between gap-3">
		<div
			role="tablist"
			aria-label="Question set library"
			class="bg-muted inline-flex rounded-lg p-1"
		>
			<button
				type="button"
				role="tab"
				aria-selected={activeTab === 'mine'}
				data-testid="esl-games.tab-mine"
				class="rounded-md px-4 py-1.5 text-sm font-medium transition-colors {activeTab === 'mine'
					? 'bg-background text-foreground shadow-xs'
					: 'text-muted-foreground hover:text-foreground'}"
				onclick={() => (activeTab = 'mine')}
			>
				My Sets ({mySetsQuery.data?.length ?? 0})
			</button>
			<button
				type="button"
				role="tab"
				aria-selected={activeTab === 'library'}
				data-testid="esl-games.tab-library"
				class="rounded-md px-4 py-1.5 text-sm font-medium transition-colors {activeTab === 'library'
					? 'bg-background text-foreground shadow-xs'
					: 'text-muted-foreground hover:text-foreground'}"
				onclick={() => (activeTab = 'library')}
			>
				ESL Library ({librarySetsQuery.data?.length ?? 0})
			</button>
			<button
				type="button"
				role="tab"
				aria-selected={activeTab === 'saved'}
				data-testid="esl-games.tab-saved"
				class="rounded-md px-4 py-1.5 text-sm font-medium transition-colors {activeTab === 'saved'
					? 'bg-background text-foreground shadow-xs'
					: 'text-muted-foreground hover:text-foreground'}"
				onclick={() => (activeTab = 'saved')}
			>
				Saved Games ({presets.length})
			</button>
		</div>

		{#if activeTab !== 'saved'}
			<div class="flex flex-wrap items-center gap-2">
				<div class="relative">
					<Search
						class="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2"
					/>
					<Input
						type="search"
						placeholder="Search sets..."
						aria-label="Search question sets"
						data-testid="esl-games.search"
						class="w-48 pl-8 sm:w-56"
						bind:value={search}
					/>
				</div>
				<select
					aria-label="Filter by grade"
					data-testid="esl-games.filter-grade"
					class="border-input bg-background h-9 rounded-md border px-2.5 text-sm"
					bind:value={gradeFilter}
				>
					<option value="">All Grades</option>
					<option value="G7">G7</option>
					<option value="G8">G8</option>
					<option value="G9">G9</option>
					<option value="G10">G10</option>
				</select>
				<select
					aria-label="Filter by track"
					data-testid="esl-games.filter-track"
					class="border-input bg-background h-9 rounded-md border px-2.5 text-sm"
					bind:value={trackFilter}
				>
					<option value="">All Tracks</option>
					<option value="CLIL">CLIL</option>
					<option value="Comm">Comm</option>
					<option value="G9">G9</option>
					<option value="H10">H10</option>
					<option value="General">General</option>
				</select>
				<Input
					type="text"
					placeholder="Tag..."
					aria-label="Filter by tag"
					data-testid="esl-games.filter-tag"
					class="w-28"
					bind:value={tagFilter}
				/>
			</div>
		{/if}
	</div>

	{#if activeTab === 'saved'}
		{#if presetsQuery.isLoading}
			<p class="text-muted-foreground mt-8 text-sm">Loading saved games...</p>
		{:else if presets.length === 0}
			<div
				data-testid="esl-games.saved-empty"
				class="border-border bg-card mt-8 flex flex-col items-center justify-center rounded-lg border border-dashed p-10 text-center"
			>
				<Bookmark class="text-muted-foreground size-8" />
				<p class="mt-3 text-sm font-medium">No saved games yet.</p>
				<p class="text-muted-foreground mt-1 text-xs">
					Save a launch setup from the Launch Game screen to reuse it across multiple sections.
				</p>
			</div>
		{:else}
			<div class="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
				{#each presets as preset (preset._id)}
					<Card.Root data-testid="esl-games.preset-card" class="flex flex-col justify-between">
						<Card.Header class="pb-3">
							<Card.Title class="text-base">{preset.title}</Card.Title>
							<Card.Description class="text-xs">
								Brawl Arena · {preset.config.boardSize} tiles · {preset.config.defaultTeamCount} teams
								· {preset.config.chaosEnabled ? 'Chaos On' : 'Chaos Off'}
							</Card.Description>
							<div class="mt-2 flex flex-wrap gap-1.5">
								<Badge variant="outline">{preset.totalQuestions} questions</Badge>
								{#if preset.missingCount > 0}
									<Badge variant="destructive">
										{preset.missingCount} unavailable set{preset.missingCount === 1 ? '' : 's'}
									</Badge>
								{/if}
							</div>
						</Card.Header>
						<Card.Content class="flex items-center gap-2 pt-0">
							<Button size="sm" href={`/esl/games/launch?presetId=${preset._id}`}>
								<Play class="size-3.5" />
								<span>Launch</span>
							</Button>
							<Button
								size="icon-sm"
								variant="ghost"
								class="text-destructive ml-auto"
								aria-label={`Delete saved game ${preset.title}`}
								onclick={() => handleDeletePreset(preset._id)}
							>
								<Trash2 class="size-3.5" />
							</Button>
						</Card.Content>
					</Card.Root>
				{/each}
			</div>
		{/if}
	{:else if isLoading}
		<p data-testid="esl-games.loading" class="text-muted-foreground mt-8 text-sm">
			Loading question sets...
		</p>
	{:else if displayedSets.length === 0}
		<div
			data-testid="esl-games.empty"
			class="border-border bg-card mt-8 flex flex-col items-center justify-center rounded-lg border border-dashed p-10 text-center"
		>
			<Gamepad2 class="text-muted-foreground size-8" />
			<p class="mt-3 text-sm font-medium">
				{activeTab === 'mine'
					? 'No question sets yet.'
					: 'No shared ESL question sets match these filters.'}
			</p>
			<p class="text-muted-foreground mt-1 text-xs">
				{activeTab === 'mine'
					? 'Create your first set to start authoring multiple-choice and open-prompt questions.'
					: 'Try clearing a filter or share one of your sets with the ESL department.'}
			</p>
		</div>
	{:else}
		<div class="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
			{#each displayedSets as set (set._id)}
				<Card.Root data-testid="esl-games.set-card" class="flex flex-col justify-between">
					<Card.Header class="pb-3">
						<div class="flex items-start justify-between gap-2">
							<Card.Title class="text-base leading-snug">{set.title}</Card.Title>
							<Badge variant={set.visibility === 'shared' ? 'default' : 'secondary'}>
								{#if set.visibility === 'shared'}
									<Globe class="mr-1 size-3" />
									Shared
								{:else}
									<Lock class="mr-1 size-3" />
									Private
								{/if}
							</Badge>
						</div>
						{#if set.description}
							<Card.Description class="line-clamp-2 text-xs">{set.description}</Card.Description>
						{/if}
						<div class="mt-2 flex flex-wrap gap-1.5">
							<Badge variant="outline">
								{set.questionCount}
								{set.questionCount === 1 ? 'question' : 'questions'}
							</Badge>
							{#if set.grade}
								<Badge variant="outline">{set.grade}</Badge>
							{/if}
							{#if set.track}
								<Badge variant="outline">{set.track}</Badge>
							{/if}
							{#if set.unit}
								<Badge variant="outline">{set.unit}</Badge>
							{/if}
						</div>
						{#if set.tags.length > 0}
							<div class="mt-2 flex flex-wrap gap-1">
								{#each set.tags as tag (tag)}
									<button
										type="button"
										class="bg-muted text-muted-foreground hover:text-foreground rounded px-1.5 py-0.5 text-[11px]"
										onclick={() => (tagFilter = tag)}
									>
										#{tag}
									</button>
								{/each}
							</div>
						{/if}
						<p class="text-muted-foreground mt-2 text-xs">
							By {set.authorName}
							{#if set.forkedFromAuthorName}
								· Remixed from {set.forkedFromAuthorName}
							{/if}
						</p>
					</Card.Header>
					<Card.Content class="flex flex-wrap items-center gap-2 pt-0">
						<Button size="sm" href={`/esl/games/launch?setId=${set._id}`}>
							<Play class="size-3.5" />
							<span>Play</span>
						</Button>
						<Button variant="outline" size="sm" href={`/esl/games/sets/${set._id}`}>
							<Pencil class="size-3.5" />
							<span>{set.canEdit ? 'Edit' : 'View'}</span>
						</Button>
						<Button variant="outline" size="sm" onclick={() => handleDuplicate(set._id)}>
							<Copy class="size-3.5" />
							<span>Remix</span>
						</Button>
						{#if set.canEdit}
							<Button variant="ghost" size="sm" onclick={() => handleToggleVisibility(set)}>
								{#if set.visibility === 'shared'}
									<Lock class="size-3.5" />
									<span>Make Private</span>
								{:else}
									<Globe class="size-3.5" />
									<span>Share</span>
								{/if}
							</Button>
							<Button
								variant="ghost"
								size="sm"
								class="text-destructive hover:text-destructive ml-auto"
								aria-label={`Delete ${set.title}`}
								onclick={() => (pendingDelete = set)}
							>
								<Trash2 class="size-3.5" />
							</Button>
						{/if}
					</Card.Content>
				</Card.Root>
			{/each}
		</div>
	{/if}
</div>

<Dialog.Root bind:open={createDialogOpen}>
	<Dialog.Content class="sm:max-w-lg">
		<Dialog.Header>
			<Dialog.Title>New Question Set</Dialog.Title>
			<Dialog.Description>
				Sets start private unless you choose to share them with the ESL department.
			</Dialog.Description>
		</Dialog.Header>
		<form class="space-y-4" onsubmit={handleCreateSet}>
			<div class="space-y-1.5">
				<Label for="new-set-title">Title</Label>
				<Input
					id="new-set-title"
					placeholder="e.g. G8 Unit 3 Weather Vocab"
					required
					bind:value={newTitle}
				/>
			</div>
			<div class="space-y-1.5">
				<Label for="new-set-description">Description (optional)</Label>
				<textarea
					id="new-set-description"
					rows={2}
					class="border-input bg-background w-full rounded-md border px-3 py-2 text-sm"
					placeholder="Topics covered or teaching notes"
					bind:value={newDescription}></textarea>
			</div>
			<div class="grid grid-cols-3 gap-3">
				<div class="space-y-1.5">
					<Label for="new-set-grade">Grade</Label>
					<select
						id="new-set-grade"
						class="border-input bg-background h-9 w-full rounded-md border px-2 text-sm"
						bind:value={newGrade}
					>
						<option value="">Any</option>
						<option value="G7">G7</option>
						<option value="G8">G8</option>
						<option value="G9">G9</option>
						<option value="G10">G10</option>
					</select>
				</div>
				<div class="space-y-1.5">
					<Label for="new-set-track">Track</Label>
					<select
						id="new-set-track"
						class="border-input bg-background h-9 w-full rounded-md border px-2 text-sm"
						bind:value={newTrack}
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
					<Label for="new-set-unit">Unit</Label>
					<Input id="new-set-unit" placeholder="Unit 3" bind:value={newUnit} />
				</div>
			</div>
			<div class="space-y-1.5">
				<Label for="new-set-tags">Tags (comma-separated)</Label>
				<Input id="new-set-tags" placeholder="vocab, grammar, midterm" bind:value={newTags} />
			</div>
			<label class="flex cursor-pointer items-center gap-2 text-sm">
				<input
					type="checkbox"
					class="size-4 rounded border"
					checked={newVisibility === 'shared'}
					onchange={(e) =>
						(newVisibility = (e.currentTarget as HTMLInputElement).checked ? 'shared' : 'private')}
				/>
				<span>Share immediately with ESL colleagues</span>
			</label>
			{#if formError}
				<p role="alert" class="text-destructive text-sm">{formError}</p>
			{/if}
			<Dialog.Footer>
				<Button type="button" variant="outline" onclick={() => (createDialogOpen = false)}>
					Cancel
				</Button>
				<Button type="submit" disabled={creating}>
					{creating ? 'Creating...' : 'Create Set'}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>

<Dialog.Root
	open={pendingDelete !== null}
	onOpenChange={(open) => {
		if (!open) pendingDelete = null;
	}}
>
	<Dialog.Content class="sm:max-w-md">
		<Dialog.Header>
			<Dialog.Title>Delete question set?</Dialog.Title>
			<Dialog.Description>
				{#if pendingDelete}
					Delete <strong>{pendingDelete.title}</strong> and its {pendingDelete.questionCount}
					question{pendingDelete.questionCount === 1 ? '' : 's'}? Remixed copies and active game
					sessions keep their own snapshots and images.
				{/if}
			</Dialog.Description>
		</Dialog.Header>
		<Dialog.Footer>
			<Button type="button" variant="outline" onclick={() => (pendingDelete = null)}>Cancel</Button>
			<Button type="button" variant="destructive" disabled={deleting} onclick={confirmDelete}>
				{deleting ? 'Deleting...' : 'Delete Set'}
			</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
