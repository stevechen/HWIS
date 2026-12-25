<script lang="ts">
	import { onDestroy, untrack } from 'svelte';
	import { SvelteMap, SvelteSet } from 'svelte/reactivity';
	import { beforeNavigate, goto } from '$app/navigation';
	import { useConvexClient } from 'convex-svelte';
	import { api } from '$convex/_generated/api';
	import type { Id } from '$convex/_generated/dataModel';
	import {
		ArrowLeft,
		Check,
		Copy,
		Download,
		FileSpreadsheet,
		Globe,
		ListChecks,
		Lock,
		MessageSquare,
		Play
	} from '@lucide/svelte';
	import { e2eTagFromUrl } from '$lib/e2e-tag';
	import { uploadQuestionImage } from '$lib/games/image-upload';
	import {
		buildSaveQuestionPayload,
		createDraftQuestion,
		downloadSetJson,
		importedToDraft,
		questionToDraft,
		serializeDraftSnapshot,
		validateDraftSet,
		type DraftQuestion,
		type LoadedQuestionDetail,
		type LoadedSetDetail,
		type SetDraftMeta
	} from '$lib/games/set-editor-draft';
	import {
		formatTagLabel,
		formatUnitsSummary,
		isPresetBookTag,
		isPresetTopicTag
	} from '$convex/shared/games/curriculum';
	import type { ImportedQuestionInput } from '$convex/shared/games/import_export';
	import BulkImportDialog from '$lib/components/games/BulkImportDialog.svelte';
	import QuestionCardEditor from '$lib/components/games/QuestionCardEditor.svelte';
	import SetTagAndUnitPicker from '$lib/components/games/SetTagAndUnitPicker.svelte';
	import { Button } from '$lib/components/ui/button';
	import { Badge } from '$lib/components/ui/badge';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import * as Card from '$lib/components/ui/card';

	let {
		mode,
		initialSet,
		initialQuestions = [],
		canEdit,
		justSaved = false
	}: {
		mode: 'create' | 'edit';
		initialSet?: LoadedSetDetail;
		initialQuestions?: LoadedQuestionDetail[];
		canEdit: boolean;
		justSaved?: boolean;
	} = $props();

	const client = useConvexClient();

	let localIdCounter = 0;
	function makeLocalId(): string {
		localIdCounter += 1;
		return `draft-${localIdCounter}`;
	}

	const initialMeta: SetDraftMeta = untrack(() =>
		mode === 'create'
			? { title: '', description: '', visibility: 'private', units: [], tags: [] }
			: {
					title: initialSet?.title ?? '',
					description: initialSet?.description ?? '',
					visibility: initialSet?.visibility ?? 'private',
					units: [...(initialSet?.units ?? [])],
					tags: [...(initialSet?.tags ?? [])]
				}
	);

	const initialDraftQuestions: DraftQuestion[] = untrack(() =>
		mode === 'create'
			? []
			: [...initialQuestions].sort((a, b) => a.order - b.order).map(questionToDraft)
	);

	let title = $state(initialMeta.title);
	let description = $state(initialMeta.description);
	let visibility = $state<'private' | 'shared'>(initialMeta.visibility);
	let units = $state<number[]>([...initialMeta.units]);
	let tags = $state<string[]>([...initialMeta.tags]);
	let draftQuestions = $state<DraftQuestion[]>(initialDraftQuestions);
	let baselineSnapshot = $state(serializeDraftSnapshot(initialMeta, initialDraftQuestions));
	let initializedSetId = untrack(() => initialSet?._id ?? '');
	let lastSyncedUpdatedAt = untrack(() => initialSet?.updatedAt ?? 0);

	let saving = $state(false);
	let uploadingCount = $state(0);
	let exporting = $state(false);
	let importDialogOpen = $state(false);
	let formError = $state('');
	let questionErrors = $state<Record<string, string>>({});
	let savedNotice = $state(untrack(() => justSaved));
	let savedTimer: ReturnType<typeof setTimeout> | undefined;
	let bypassNavGuard = false;

	const pendingUploadedStorageIds = new SvelteSet<Id<'_storage'>>();
	const pendingObjectUrls = new SvelteMap<Id<'_storage'>, string>();

	const UNSAVED_CONFIRM_MESSAGE = 'You have unsaved changes. Leave without saving?';

	const currentSnapshot = $derived(
		serializeDraftSnapshot({ title, description, visibility, units, tags }, draftQuestions)
	);
	const isDirty = $derived(canEdit && currentSnapshot !== baselineSnapshot);

	function flashSaved() {
		savedNotice = true;
		if (savedTimer) clearTimeout(savedTimer);
		savedTimer = setTimeout(() => (savedNotice = false), 2500);
	}

	$effect(() => {
		if (justSaved) flashSaved();
	});

	function applyInitialData(set: LoadedSetDetail, questions: LoadedQuestionDetail[]) {
		const nextMeta: SetDraftMeta = {
			title: set.title,
			description: set.description ?? '',
			visibility: set.visibility,
			units: [...set.units],
			tags: [...set.tags]
		};
		const nextQuestions = [...questions].sort((a, b) => a.order - b.order).map(questionToDraft);
		title = nextMeta.title;
		description = nextMeta.description;
		visibility = nextMeta.visibility;
		units = nextMeta.units;
		tags = nextMeta.tags;
		draftQuestions = nextQuestions;
		baselineSnapshot = serializeDraftSnapshot(nextMeta, nextQuestions);
		initializedSetId = set._id;
		lastSyncedUpdatedAt = set.updatedAt;
		questionErrors = {};
		formError = '';
	}

	$effect(() => {
		if (mode !== 'edit' || !initialSet) return;
		const set = initialSet;
		const questions = initialQuestions;
		const dirty = isDirty;
		if (set._id !== initializedSetId || (!dirty && set.updatedAt !== lastSyncedUpdatedAt)) {
			applyInitialData(set, questions);
		}
	});

	beforeNavigate((navigation) => {
		if (!isDirty || bypassNavGuard) return;
		if (!window.confirm(UNSAVED_CONFIRM_MESSAGE)) {
			navigation.cancel();
		}
	});

	function discardUploadBestEffort(storageId: Id<'_storage'>) {
		try {
			void Promise.resolve(
				client.mutation(api.games.media.discardUnusedUpload, { storageId })
			).catch(() => {});
		} catch {
			// Best-effort cleanup must never break saving or unmounting.
		}
	}

	function cleanupPendingUploads(savedStorageIds: Set<Id<'_storage'>>) {
		for (const storageId of pendingUploadedStorageIds) {
			pendingUploadedStorageIds.delete(storageId);
			if (savedStorageIds.has(storageId)) continue;
			const url = pendingObjectUrls.get(storageId);
			if (url) {
				URL.revokeObjectURL(url);
				pendingObjectUrls.delete(storageId);
			}
			discardUploadBestEffort(storageId);
		}
	}

	onDestroy(() => {
		if (savedTimer) clearTimeout(savedTimer);
		for (const storageId of pendingUploadedStorageIds) {
			pendingUploadedStorageIds.delete(storageId);
			discardUploadBestEffort(storageId);
		}
		for (const url of pendingObjectUrls.values()) {
			URL.revokeObjectURL(url);
		}
		pendingObjectUrls.clear();
	});

	async function handleUploadImage(
		file: File
	): Promise<{ storageId: Id<'_storage'>; previewUrl: string }> {
		const storageId = await uploadQuestionImage(client, file);
		const previewUrl = URL.createObjectURL(file);
		pendingUploadedStorageIds.add(storageId);
		pendingObjectUrls.set(storageId, previewUrl);
		return { storageId, previewUrl };
	}

	function handleUploadStateChange(uploading: boolean) {
		uploadingCount = Math.max(0, uploadingCount + (uploading ? 1 : -1));
	}

	function toggleVisibility() {
		if (!canEdit) return;
		visibility = visibility === 'shared' ? 'private' : 'shared';
	}

	function addMultipleChoice() {
		if (!canEdit) return;
		draftQuestions = [
			...draftQuestions,
			createDraftQuestion('multiple_choice', {
				localId: makeLocalId(),
				prompt: 'New multiple-choice question'
			})
		];
	}

	function addOpenPrompt() {
		if (!canEdit) return;
		draftQuestions = [
			...draftQuestions,
			createDraftQuestion('open_prompt', {
				localId: makeLocalId(),
				prompt: 'New open prompt question',
				modelAnswer: 'Sample answer'
			})
		];
	}

	function moveQuestion(index: number, direction: -1 | 1) {
		const target = index + direction;
		if (target < 0 || target >= draftQuestions.length) return;
		const next = [...draftQuestions];
		const [moved] = next.splice(index, 1);
		if (!moved) return;
		next.splice(target, 0, moved);
		draftQuestions = next;
	}

	function deleteQuestion(localId: string) {
		draftQuestions = draftQuestions.filter((question) => question.localId !== localId);
		if (questionErrors[localId]) {
			const nextErrors = { ...questionErrors };
			delete nextErrors[localId];
			questionErrors = nextErrors;
		}
	}

	async function handleBulkImport(imported: ImportedQuestionInput[]) {
		const importedDrafts = imported.map((question) => importedToDraft(question, makeLocalId()));
		draftQuestions = [...draftQuestions, ...importedDrafts];
	}

	async function handleSaveAll() {
		if (!canEdit || saving || uploadingCount > 0) return;
		const validation = validateDraftSet(
			{ title, description, visibility, units, tags },
			draftQuestions
		);
		questionErrors = validation.questionErrors;
		if (validation.formError) {
			formError = validation.formError;
			return;
		}
		formError = '';

		const e2eTag = e2eTagFromUrl();
		const payloadQuestions = draftQuestions.map(buildSaveQuestionPayload);
		const payload = {
			...(mode === 'edit' && initialSet ? { setId: initialSet._id } : {}),
			title: title.trim(),
			description: description.trim(),
			visibility,
			units: [...units],
			tags: [...tags],
			questions: payloadQuestions,
			...(e2eTag ? { e2eTag } : {})
		};

		saving = true;
		try {
			const result = await client.mutation(api.games.sets.saveSetWithQuestions, payload);
			const savedStorageIds = new SvelteSet<Id<'_storage'>>();
			for (const question of payloadQuestions) {
				if (question.imageStorageId) savedStorageIds.add(question.imageStorageId);
			}
			cleanupPendingUploads(savedStorageIds);
			if (mode === 'create') {
				bypassNavGuard = true;
				const e2eQuery = e2eTag ? `&e2eTag=${encodeURIComponent(e2eTag)}` : '';
				await goto(`/esl/games/sets/${result.setId}?saved=1${e2eQuery}`);
			} else {
				baselineSnapshot = serializeDraftSnapshot(
					{ title, description, visibility, units, tags },
					draftQuestions
				);
				lastSyncedUpdatedAt = initialSet?.updatedAt ?? lastSyncedUpdatedAt;
				flashSaved();
			}
		} catch (err) {
			formError = err instanceof Error ? err.message : 'Failed to save question set.';
		} finally {
			saving = false;
		}
	}

	function confirmDiscardDirty(): boolean {
		if (!isDirty) return true;
		return window.confirm(UNSAVED_CONFIRM_MESSAGE);
	}

	async function handleRemixCopy() {
		if (!initialSet) return;
		if (!confirmDiscardDirty()) return;
		formError = '';
		try {
			const e2eTag = e2eTagFromUrl();
			const copyId = await client.mutation(api.games.sets.duplicateSet, {
				setId: initialSet._id,
				...(e2eTag ? { e2eTag } : {})
			});
			bypassNavGuard = true;
			await goto(`/esl/games/sets/${copyId}`);
		} catch (err) {
			formError = err instanceof Error ? err.message : 'Failed to remix question set.';
		}
	}

	async function handleExportJson() {
		if (!initialSet) return;
		if (!confirmDiscardDirty()) return;
		exporting = true;
		formError = '';
		try {
			const payload = await client.query(api.games.sets.exportSetJson, {
				setId: initialSet._id
			});
			downloadSetJson(initialSet.title, payload);
		} catch (err) {
			formError = err instanceof Error ? err.message : 'Failed to export question set.';
		} finally {
			exporting = false;
		}
	}
</script>

<svelte:window
	onbeforeunload={(event) => {
		if (isDirty && !bypassNavGuard) {
			event.preventDefault();
			event.returnValue = '';
		}
	}}
/>

<div class="mx-auto w-full max-w-4xl p-6 sm:p-8" data-testid="set-editor.root">
	<div class="mb-4 flex flex-wrap items-center justify-between gap-3">
		<Button variant="ghost" size="sm" href="/esl/games">
			<ArrowLeft class="size-4" />
			<span>Back to Games</span>
		</Button>

		<div class="flex flex-wrap items-center gap-2">
			{#if isDirty}
				<Badge
					variant="outline"
					data-testid="set-editor.unsaved-badge"
					class="border-amber-500/60 bg-amber-500/10 text-amber-800 dark:text-amber-200"
				>
					Unsaved changes
				</Badge>
			{/if}
			{#if savedNotice}
				<Badge
					variant="outline"
					data-testid="set-editor.saved-notice"
					class="border-emerald-500/60 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200"
				>
					<Check class="size-3" />
					<span>Saved!</span>
				</Badge>
			{/if}
			<Badge
				variant={visibility === 'shared' ? 'default' : 'secondary'}
				data-testid="set-editor.visibility-badge"
			>
				{#if visibility === 'shared'}
					<Globe class="mr-1 size-3" />
					Shared with ESL
				{:else}
					<Lock class="mr-1 size-3" />
					Private
				{/if}
			</Badge>
			{#if canEdit}
				<Button
					variant="outline"
					size="sm"
					testId="set-editor.toggle-visibility"
					onclick={toggleVisibility}
				>
					{visibility === 'shared' ? 'Make Private' : 'Share with ESL'}
				</Button>
			{/if}
			{#if mode === 'edit' && initialSet}
				<Button variant="outline" size="sm" onclick={handleRemixCopy}>
					<Copy class="size-3.5" />
					<span>Remix Copy</span>
				</Button>
				<Button
					size="sm"
					testId="set-editor.play-set"
					href={`/esl/games/launch?setId=${initialSet._id}`}
					onclick={(event) => {
						if (isDirty) {
							if (!window.confirm(UNSAVED_CONFIRM_MESSAGE)) {
								event.preventDefault();
							} else {
								bypassNavGuard = true;
							}
						}
					}}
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
			{/if}
			{#if canEdit}
				<Button
					size="sm"
					testId="set-editor.save-top"
					disabled={saving || uploadingCount > 0}
					onclick={handleSaveAll}
				>
					{saving ? 'Saving...' : 'Save all changes'}
				</Button>
			{/if}
		</div>
	</div>

	{#if formError}
		<div
			role="alert"
			data-testid="set-editor.error"
			class="bg-destructive/10 text-destructive border-destructive/30 mb-4 rounded-lg border px-4 py-2 text-sm"
		>
			{formError}
		</div>
	{/if}

	<Card.Root class="mb-6">
		<Card.Content class="pt-6">
			{#if canEdit}
				<div class="space-y-4">
					<div class="space-y-1.5">
						<Label for="set-title">Title</Label>
						<Input id="set-title" bind:value={title} />
					</div>
					<div class="space-y-1.5">
						<Label for="set-description">Description</Label>
						<textarea
							id="set-description"
							rows={2}
							class="border-input bg-background w-full rounded-md border px-3 py-2 text-sm"
							bind:value={description}></textarea>
					</div>
					<SetTagAndUnitPicker bind:tags bind:units />
					<div class="text-muted-foreground text-xs">
						{draftQuestions.length}
						{draftQuestions.length === 1 ? 'question' : 'questions'}
						{#if mode === 'edit' && initialSet}
							· By {initialSet.authorName}
						{/if}
					</div>
				</div>
			{:else}
				<div>
					<h1 class="text-2xl font-bold">{title}</h1>
					{#if description}
						<p class="text-muted-foreground mt-1 text-sm">{description}</p>
					{/if}
					{#if units.length > 0 || tags.length > 0}
						<div class="mt-2 flex flex-wrap gap-1.5">
							{#if units.length > 0}
								<Badge variant="outline">{formatUnitsSummary(units)}</Badge>
							{/if}
							{#each tags as tag (tag)}
								{#if isPresetBookTag(tag)}
									<Badge variant="default">{formatTagLabel(tag)}</Badge>
								{:else if isPresetTopicTag(tag)}
									<Badge
										variant="secondary"
										class="border-sky-500/40 bg-sky-500/15 text-sky-900 dark:border-sky-400/40 dark:text-sky-200"
									>
										{formatTagLabel(tag)}
									</Badge>
								{:else}
									<Badge variant="secondary">{formatTagLabel(tag)}</Badge>
								{/if}
							{/each}
						</div>
					{/if}
					<p class="text-muted-foreground mt-2 text-xs">
						{draftQuestions.length}
						{draftQuestions.length === 1 ? 'question' : 'questions'}{#if initialSet}
							· By {initialSet.authorName}{/if}
						(read-only — click Remix Copy to edit your own copy)
					</p>
				</div>
			{/if}
		</Card.Content>
	</Card.Root>

	<div class="mb-4 flex flex-wrap items-center justify-between gap-3">
		<h2 class="text-lg font-semibold">Questions ({draftQuestions.length})</h2>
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
				<Button size="sm" variant="outline" testId="set-editor.add-mc" onclick={addMultipleChoice}>
					<ListChecks class="size-4" />
					<span>Add Multiple Choice</span>
				</Button>
				<Button size="sm" variant="outline" testId="set-editor.add-open" onclick={addOpenPrompt}>
					<MessageSquare class="size-4" />
					<span>Add Open Prompt</span>
				</Button>
			</div>
		{/if}
	</div>

	{#if draftQuestions.length === 0}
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
			{#each draftQuestions as draft, idx (draft.localId)}
				<QuestionCardEditor
					bind:draft={draftQuestions[idx]}
					index={idx}
					total={draftQuestions.length}
					{canEdit}
					validationError={questionErrors[draft.localId]}
					onDelete={() => deleteQuestion(draft.localId)}
					onMove={moveQuestion}
					onUploadImage={handleUploadImage}
					onUploadStateChange={handleUploadStateChange}
				/>
			{/each}
		</div>
	{/if}

	{#if canEdit}
		<div class="mt-6 flex justify-end">
			<Button
				size="sm"
				testId="set-editor.save-bottom"
				disabled={saving || uploadingCount > 0}
				onclick={handleSaveAll}
			>
				{saving ? 'Saving...' : 'Save all changes'}
			</Button>
		</div>
	{/if}
</div>

<BulkImportDialog bind:open={importDialogOpen} onImport={handleBulkImport} />
