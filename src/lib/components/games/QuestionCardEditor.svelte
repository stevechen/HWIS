<script lang="ts">
	import type { Id } from '$convex/_generated/dataModel';
	import { getDefaultQuestionTimeLimitSec } from '$convex/shared/games/brawl_arena';
	import { MAX_QUESTION_TIME_LIMIT_SEC } from '$convex/shared/games/types';
	import { parseQuestionTimeLimit, type DraftQuestion } from '$lib/games/set-editor-draft';
	import { ArrowDown, ArrowUp, ImagePlus, Plus, Timer, Trash2, X } from '@lucide/svelte';
	import { Button } from '$lib/components/ui/button';
	import * as Card from '$lib/components/ui/card';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { Badge } from '$lib/components/ui/badge';

	export type { DraftQuestion };

	let {
		draft = $bindable<DraftQuestion>(),
		index,
		total,
		canEdit,
		validationError,
		onDelete,
		onMove,
		onUploadImage,
		onUploadStateChange
	}: {
		draft: DraftQuestion;
		index: number;
		total: number;
		canEdit: boolean;
		validationError?: string;
		onDelete: () => void;
		onMove: (index: number, direction: -1 | 1) => void;
		onUploadImage: (file: File) => Promise<{ storageId: Id<'_storage'>; previewUrl: string }>;
		onUploadStateChange?: (uploading: boolean) => void;
	} = $props();

	let uploading = $state(false);
	let dragOver = $state(false);
	let uploadError = $state('');

	const defaultTimeSec = $derived(getDefaultQuestionTimeLimitSec(draft.kind));
	const normalizedTimeInput = $derived(draft.timeLimitInput.trim());
	const previewTimeLabel = $derived.by(() => {
		const parsed = parseQuestionTimeLimit(draft.timeLimitInput);
		if (!parsed.ok) return 'Invalid timer';
		if (parsed.value === undefined) return `${defaultTimeSec}s`;
		return parsed.value === 0 ? 'No timer' : `${parsed.value}s`;
	});

	const OPTION_LETTERS = ['A', 'B', 'C', 'D'];

	function toggleCorrect(idx: number) {
		if (draft.correctIndices.includes(idx)) {
			if (draft.correctIndices.length > 1) {
				draft = {
					...draft,
					correctIndices: draft.correctIndices.filter((c) => c !== idx)
				};
			}
		} else {
			draft = {
				...draft,
				correctIndices: [...draft.correctIndices, idx].sort((a, b) => a - b)
			};
		}
	}

	function addOption() {
		if (draft.options.length < 4) {
			draft = { ...draft, options: [...draft.options, ''] };
		}
	}

	function removeOption(idx: number) {
		if (draft.options.length <= 2) return;
		const nextCorrect = draft.correctIndices
			.filter((c) => c !== idx)
			.map((c) => (c > idx ? c - 1 : c));
		draft = {
			...draft,
			options: draft.options.filter((_, i) => i !== idx),
			correctIndices: nextCorrect.length > 0 ? nextCorrect : [0]
		};
	}

	function setOption(idx: number, value: string) {
		const nextOptions = [...draft.options];
		nextOptions[idx] = value;
		draft = { ...draft, options: nextOptions };
	}

	async function handleImageFile(file: File | undefined) {
		if (!file || !canEdit) return;
		uploadError = '';
		uploading = true;
		onUploadStateChange?.(true);
		try {
			const { storageId, previewUrl } = await onUploadImage(file);
			draft = { ...draft, imageStorageId: storageId, imageUrl: previewUrl };
		} catch (err) {
			uploadError = err instanceof Error ? err.message : 'Image upload failed.';
		} finally {
			uploading = false;
			onUploadStateChange?.(false);
		}
	}

	async function handlePaste(event: ClipboardEvent) {
		if (!canEdit) return;
		const items = event.clipboardData?.items;
		if (!items) return;
		for (const item of items) {
			if (item.type.startsWith('image/')) {
				const file = item.getAsFile();
				if (file) {
					event.preventDefault();
					await handleImageFile(file);
				}
				return;
			}
		}
	}

	async function handleDrop(event: DragEvent) {
		event.preventDefault();
		dragOver = false;
		if (!canEdit) return;
		const file = event.dataTransfer?.files?.[0];
		if (file) await handleImageFile(file);
	}

	function handleRemoveImage() {
		draft = { ...draft, imageStorageId: undefined, imageUrl: undefined };
	}
</script>

<div
	role="region"
	aria-label={`Question ${index + 1}`}
	data-testid="question-card"
	onpaste={handlePaste}
	ondragover={(e) => {
		if (canEdit) {
			e.preventDefault();
			dragOver = true;
		}
	}}
	ondragleave={() => (dragOver = false)}
	ondrop={handleDrop}
>
	<Card.Root class={dragOver ? 'border-emerald-500 ring-2 ring-emerald-500/30' : ''}>
		<Card.Header class="flex flex-row items-center justify-between gap-2 pb-3">
			<div class="flex items-center gap-2">
				<span class="bg-muted rounded px-2 py-0.5 text-xs font-semibold">Q{index + 1}</span>
				<Badge variant="outline">
					{draft.kind === 'multiple_choice' ? 'Multiple Choice' : 'Open Prompt'}
				</Badge>
				<Badge variant="secondary" data-testid="question-card.timer-badge">
					<Timer class="mr-1 size-3" />
					{previewTimeLabel}
				</Badge>
			</div>

			{#if canEdit}
				<div class="flex items-center gap-1">
					<Button
						type="button"
						variant="ghost"
						size="icon-sm"
						aria-label={`Move question ${index + 1} up`}
						disabled={index === 0}
						onclick={() => onMove(index, -1)}
					>
						<ArrowUp class="size-4" />
					</Button>
					<Button
						type="button"
						variant="ghost"
						size="icon-sm"
						aria-label={`Move question ${index + 1} down`}
						disabled={index === total - 1}
						onclick={() => onMove(index, 1)}
					>
						<ArrowDown class="size-4" />
					</Button>
					<Button
						type="button"
						variant="ghost"
						size="icon-sm"
						class="text-destructive hover:text-destructive"
						aria-label={`Delete question ${index + 1}`}
						onclick={() => onDelete()}
					>
						<Trash2 class="size-4" />
					</Button>
				</div>
			{/if}
		</Card.Header>

		<Card.Content class="space-y-4">
			{#if canEdit}
				<div class="space-y-1.5">
					<Label for={`q-prompt-${draft.localId}`}>Prompt</Label>
					<textarea
						id={`q-prompt-${draft.localId}`}
						rows={2}
						class="border-input bg-background w-full rounded-md border px-3 py-2 text-sm"
						value={draft.prompt}
						oninput={(e) => {
							draft = { ...draft, prompt: e.currentTarget.value };
						}}></textarea>
				</div>

				<div class="flex flex-wrap items-center gap-3">
					<div class="bg-muted inline-flex rounded-md p-0.5 text-xs">
						<button
							type="button"
							class="rounded px-2.5 py-1 font-medium {draft.kind === 'multiple_choice'
								? 'bg-background text-foreground shadow-xs'
								: 'text-muted-foreground'}"
							onclick={() => (draft = { ...draft, kind: 'multiple_choice' })}
						>
							Multiple Choice
						</button>
						<button
							type="button"
							class="rounded px-2.5 py-1 font-medium {draft.kind === 'open_prompt'
								? 'bg-background text-foreground shadow-xs'
								: 'text-muted-foreground'}"
							onclick={() => (draft = { ...draft, kind: 'open_prompt' })}
						>
							Open Prompt
						</button>
					</div>

					<label
						class="text-muted-foreground hover:text-foreground inline-flex cursor-pointer items-center gap-1.5 text-xs"
					>
						<ImagePlus class="size-4" />
						<span>
							{uploading
								? 'Uploading...'
								: draft.imageUrl
									? 'Replace image'
									: 'Add image (or drop/paste)'}
						</span>
						<input
							type="file"
							accept="image/*"
							class="hidden"
							disabled={uploading}
							onchange={(e) => {
								const input = e.currentTarget as HTMLInputElement;
								void handleImageFile(input.files?.[0]);
								input.value = '';
							}}
						/>
					</label>

					<div class="flex flex-wrap items-center gap-2 sm:ml-auto">
						<Label for={`q-timer-${draft.localId}`} class="text-xs whitespace-nowrap">
							Countdown (s)
						</Label>
						<Input
							id={`q-timer-${draft.localId}`}
							type="number"
							min={0}
							max={MAX_QUESTION_TIME_LIMIT_SEC}
							step={1}
							placeholder={String(defaultTimeSec)}
							aria-label={`Question ${index + 1} countdown seconds`}
							class="h-8 w-20 text-xs"
							value={draft.timeLimitInput}
							oninput={(e) => {
								draft = { ...draft, timeLimitInput: e.currentTarget.value };
							}}
						/>
						{#if normalizedTimeInput !== ''}
							<button
								type="button"
								class="text-muted-foreground hover:text-foreground cursor-pointer text-xs underline underline-offset-2"
								onclick={() => (draft = { ...draft, timeLimitInput: '' })}
							>
								Use default ({defaultTimeSec}s)
							</button>
						{:else}
							<span class="text-muted-foreground text-xs">
								Default {defaultTimeSec}s · 0 = Off
							</span>
						{/if}
					</div>
				</div>

				{#if draft.imageUrl}
					<div class="relative inline-block">
						<img
							src={draft.imageUrl}
							alt="Question attachment"
							class="max-h-40 rounded-md border object-contain"
						/>
						<button
							type="button"
							aria-label="Remove image"
							class="bg-background/90 text-foreground hover:bg-destructive hover:text-destructive-foreground absolute top-1 right-1 flex size-6 items-center justify-center rounded-full border shadow"
							onclick={handleRemoveImage}
						>
							<X class="size-3.5" />
						</button>
					</div>
				{/if}

				{#if draft.kind === 'multiple_choice'}
					<div class="space-y-2">
						<div class="flex items-center justify-between">
							<span class="text-xs font-medium">Options (check all correct answers)</span>
							<label class="flex cursor-pointer items-center gap-1.5 text-xs">
								<input
									type="checkbox"
									class="size-3.5 rounded border"
									checked={draft.keepOptionOrder}
									onchange={(e) => {
										draft = { ...draft, keepOptionOrder: e.currentTarget.checked };
									}}
								/>
								<span>Keep option order</span>
							</label>
						</div>
						<div class="grid gap-2 sm:grid-cols-2">
							{#each draft.options as option, optIdx (optIdx)}
								<div class="flex items-center gap-2">
									<input
										type="checkbox"
										class="size-4 shrink-0 rounded border accent-emerald-600"
										aria-label={`Mark option ${OPTION_LETTERS[optIdx]} correct`}
										checked={draft.correctIndices.includes(optIdx)}
										onchange={() => toggleCorrect(optIdx)}
									/>
									<span class="text-muted-foreground w-4 text-xs font-semibold">
										{OPTION_LETTERS[optIdx]}
									</span>
									<Input
										type="text"
										aria-label={`Option ${OPTION_LETTERS[optIdx]}`}
										value={option}
										oninput={(e) => setOption(optIdx, e.currentTarget.value)}
										placeholder={`Option ${OPTION_LETTERS[optIdx]}`}
									/>
									{#if draft.options.length > 2}
										<Button
											type="button"
											variant="ghost"
											size="icon-sm"
											aria-label={`Remove option ${OPTION_LETTERS[optIdx]}`}
											onclick={() => removeOption(optIdx)}
										>
											<X class="size-3.5" />
										</Button>
									{/if}
								</div>
							{/each}
						</div>
						{#if draft.options.length < 4}
							<Button type="button" variant="outline" size="sm" onclick={addOption}>
								<Plus class="size-3.5" />
								<span>Add Option</span>
							</Button>
						{/if}
					</div>
				{:else}
					<div class="space-y-1.5">
						<Label for={`q-model-${draft.localId}`}>Model Answer (revealed on teacher click)</Label>
						<textarea
							id={`q-model-${draft.localId}`}
							rows={2}
							class="border-input bg-background w-full rounded-md border px-3 py-2 text-sm"
							value={draft.modelAnswer}
							oninput={(e) => {
								draft = { ...draft, modelAnswer: e.currentTarget.value };
							}}></textarea>
					</div>
				{/if}

				{#if validationError}
					<p role="alert" class="text-destructive text-xs">{validationError}</p>
				{/if}
				{#if uploadError}
					<p role="alert" class="text-destructive text-xs">{uploadError}</p>
				{/if}
			{:else}
				<p class="text-sm font-medium">{draft.prompt}</p>
				{#if draft.imageUrl}
					<img
						src={draft.imageUrl}
						alt="Question attachment"
						class="max-h-40 rounded-md border object-contain"
					/>
				{/if}
				{#if draft.kind === 'multiple_choice'}
					<ul class="grid gap-1.5 sm:grid-cols-2">
						{#each draft.options as opt, optIdx (optIdx)}
							<li
								class="rounded border px-3 py-1.5 text-sm {draft.correctIndices.includes(optIdx)
									? 'border-emerald-500/60 bg-emerald-500/10 font-medium'
									: 'border-border'}"
							>
								<span class="mr-1.5 font-semibold">{OPTION_LETTERS[optIdx]}.</span>
								{opt}
							</li>
						{/each}
					</ul>
				{:else if draft.modelAnswer}
					<div class="bg-muted rounded-md px-3 py-2 text-sm">
						<span class="text-muted-foreground text-xs font-medium">Model answer:</span>
						<p>{draft.modelAnswer}</p>
					</div>
				{/if}
			{/if}
		</Card.Content>
	</Card.Root>
</div>
