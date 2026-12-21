<script lang="ts">
	import type { Id } from '$convex/_generated/dataModel';
	import { ArrowDown, ArrowUp, Check, ImagePlus, Plus, Trash2, X } from '@lucide/svelte';
	import { Button } from '$lib/components/ui/button';
	import * as Card from '$lib/components/ui/card';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { Badge } from '$lib/components/ui/badge';

	export type EditableQuestion = {
		_id: Id<'game_questions'>;
		order: number;
		kind: 'multiple_choice' | 'open_prompt';
		prompt: string;
		options?: string[];
		correctIndices?: number[];
		keepOptionOrder?: boolean;
		modelAnswer?: string;
		imageStorageId?: Id<'_storage'>;
		imageUrl?: string;
	};

	let {
		question,
		index,
		total,
		canEdit,
		onSave,
		onDelete,
		onMove,
		onUploadImage,
		onDiscardUpload
	}: {
		question: EditableQuestion;
		index: number;
		total: number;
		canEdit: boolean;
		onSave: (patch: {
			questionId: Id<'game_questions'>;
			kind: 'multiple_choice' | 'open_prompt';
			prompt: string;
			options?: string[];
			correctIndices?: number[];
			keepOptionOrder?: boolean;
			modelAnswer?: string;
			imageStorageId?: Id<'_storage'>;
			clearImage?: boolean;
		}) => Promise<void>;
		onDelete: (questionId: Id<'game_questions'>) => Promise<void>;
		onMove: (index: number, direction: -1 | 1) => Promise<void>;
		onUploadImage: (file: File) => Promise<Id<'_storage'>>;
		onDiscardUpload?: (storageId: Id<'_storage'>) => Promise<void>;
	} = $props();

	let kind = $state<'multiple_choice' | 'open_prompt'>('multiple_choice');
	let prompt = $state('');
	let options = $state<string[]>(['', '']);
	let correctIndices = $state<number[]>([0]);
	let keepOptionOrder = $state(false);
	let modelAnswer = $state('');
	let imageStorageId = $state<Id<'_storage'> | undefined>(undefined);
	let imageUrl = $state<string | undefined>(undefined);
	let clearImage = $state(false);
	let uploading = $state(false);
	let saving = $state(false);
	let dragOver = $state(false);
	let error = $state('');
	let savedNotice = $state(false);

	$effect(() => {
		kind = question.kind;
		prompt = question.prompt;
		options = question.options ? [...question.options] : ['', ''];
		correctIndices = question.correctIndices ? [...question.correctIndices] : [0];
		keepOptionOrder = Boolean(question.keepOptionOrder);
		modelAnswer = question.modelAnswer ?? '';
		imageStorageId = question.imageStorageId;
		imageUrl = question.imageUrl;
		clearImage = false;
	});

	const OPTION_LETTERS = ['A', 'B', 'C', 'D'];

	function toggleCorrect(idx: number) {
		if (correctIndices.includes(idx)) {
			if (correctIndices.length > 1) {
				correctIndices = correctIndices.filter((c) => c !== idx);
			}
		} else {
			correctIndices = [...correctIndices, idx].sort((a, b) => a - b);
		}
	}

	function addOption() {
		if (options.length < 4) {
			options = [...options, ''];
		}
	}

	function removeOption(idx: number) {
		if (options.length <= 2) return;
		options = options.filter((_, i) => i !== idx);
		correctIndices = correctIndices.filter((c) => c !== idx).map((c) => (c > idx ? c - 1 : c));
		if (correctIndices.length === 0) correctIndices = [0];
	}

	async function handleImageFile(file: File | undefined) {
		if (!file || !canEdit) return;
		error = '';
		uploading = true;
		try {
			const storageId = await onUploadImage(file);
			try {
				await onSave({
					questionId: question._id,
					kind,
					prompt,
					...(kind === 'multiple_choice'
						? { options, correctIndices, keepOptionOrder }
						: { modelAnswer }),
					imageStorageId: storageId
				});
				imageStorageId = storageId;
				clearImage = false;
				flashSaved();
			} catch (saveErr) {
				await onDiscardUpload?.(storageId).catch(() => {});
				throw saveErr;
			}
		} catch (err) {
			error = err instanceof Error ? err.message : 'Image upload failed.';
		} finally {
			uploading = false;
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

	function flashSaved() {
		savedNotice = true;
		setTimeout(() => (savedNotice = false), 1500);
	}

	async function handleSave() {
		error = '';
		saving = true;
		try {
			await onSave({
				questionId: question._id,
				kind,
				prompt,
				...(kind === 'multiple_choice'
					? { options, correctIndices, keepOptionOrder }
					: { modelAnswer }),
				...(clearImage ? { clearImage: true } : imageStorageId ? { imageStorageId } : {})
			});
			flashSaved();
		} catch (err) {
			error = err instanceof Error ? err.message : 'Failed to save question.';
		} finally {
			saving = false;
		}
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
					{kind === 'multiple_choice' ? 'Multiple Choice' : 'Open Prompt'}
				</Badge>
				{#if savedNotice}
					<span class="flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-300">
						<Check class="size-3.5" />
						Saved
					</span>
				{/if}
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
						onclick={() => onDelete(question._id)}
					>
						<Trash2 class="size-4" />
					</Button>
				</div>
			{/if}
		</Card.Header>

		<Card.Content class="space-y-4">
			{#if canEdit}
				<div class="space-y-1.5">
					<Label for={`q-prompt-${question._id}`}>Prompt</Label>
					<textarea
						id={`q-prompt-${question._id}`}
						rows={2}
						class="border-input bg-background w-full rounded-md border px-3 py-2 text-sm"
						bind:value={prompt}></textarea>
				</div>

				<div class="flex flex-wrap items-center gap-3">
					<div class="bg-muted inline-flex rounded-md p-0.5 text-xs">
						<button
							type="button"
							class="rounded px-2.5 py-1 font-medium {kind === 'multiple_choice'
								? 'bg-background text-foreground shadow-xs'
								: 'text-muted-foreground'}"
							onclick={() => (kind = 'multiple_choice')}
						>
							Multiple Choice
						</button>
						<button
							type="button"
							class="rounded px-2.5 py-1 font-medium {kind === 'open_prompt'
								? 'bg-background text-foreground shadow-xs'
								: 'text-muted-foreground'}"
							onclick={() => (kind = 'open_prompt')}
						>
							Open Prompt
						</button>
					</div>

					<label
						class="text-muted-foreground hover:text-foreground inline-flex cursor-pointer items-center gap-1.5 text-xs"
					>
						<ImagePlus class="size-4" />
						<span
							>{uploading
								? 'Uploading...'
								: imageUrl
									? 'Replace image'
									: 'Add image (or drop/paste)'}</span
						>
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
				</div>

				{#if imageUrl && !clearImage}
					<div class="relative inline-block">
						<img
							src={imageUrl}
							alt="Question attachment"
							class="max-h-40 rounded-md border object-contain"
						/>
						<button
							type="button"
							aria-label="Remove image"
							class="bg-background/90 text-foreground hover:bg-destructive hover:text-destructive-foreground absolute top-1 right-1 flex size-6 items-center justify-center rounded-full border shadow"
							onclick={() => {
								clearImage = true;
								imageStorageId = undefined;
								imageUrl = undefined;
							}}
						>
							<X class="size-3.5" />
						</button>
					</div>
				{/if}

				{#if kind === 'multiple_choice'}
					<div class="space-y-2">
						<div class="flex items-center justify-between">
							<span class="text-xs font-medium">Options (check all correct answers)</span>
							<label class="flex cursor-pointer items-center gap-1.5 text-xs">
								<input
									type="checkbox"
									class="size-3.5 rounded border"
									bind:checked={keepOptionOrder}
								/>
								<span>Keep option order</span>
							</label>
						</div>
						<div class="grid gap-2 sm:grid-cols-2">
							{#each options as _, optIdx (optIdx)}
								<div class="flex items-center gap-2">
									<input
										type="checkbox"
										class="size-4 shrink-0 rounded border accent-emerald-600"
										aria-label={`Mark option ${OPTION_LETTERS[optIdx]} correct`}
										checked={correctIndices.includes(optIdx)}
										onchange={() => toggleCorrect(optIdx)}
									/>
									<span class="text-muted-foreground w-4 text-xs font-semibold">
										{OPTION_LETTERS[optIdx]}
									</span>
									<Input
										type="text"
										aria-label={`Option ${OPTION_LETTERS[optIdx]}`}
										bind:value={options[optIdx]}
										placeholder={`Option ${OPTION_LETTERS[optIdx]}`}
									/>
									{#if options.length > 2}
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
						{#if options.length < 4}
							<Button type="button" variant="outline" size="sm" onclick={addOption}>
								<Plus class="size-3.5" />
								<span>Add Option</span>
							</Button>
						{/if}
					</div>
				{:else}
					<div class="space-y-1.5">
						<Label for={`q-model-${question._id}`}>Model Answer (revealed on teacher click)</Label>
						<textarea
							id={`q-model-${question._id}`}
							rows={2}
							class="border-input bg-background w-full rounded-md border px-3 py-2 text-sm"
							bind:value={modelAnswer}></textarea>
					</div>
				{/if}

				{#if error}
					<p role="alert" class="text-destructive text-xs">{error}</p>
				{/if}

				<div class="flex justify-end">
					<Button type="button" size="sm" disabled={saving || uploading} onclick={handleSave}>
						{saving ? 'Saving...' : 'Save Changes'}
					</Button>
				</div>
			{:else}
				<p class="text-sm font-medium">{question.prompt}</p>
				{#if question.imageUrl}
					<img
						src={question.imageUrl}
						alt="Question attachment"
						class="max-h-40 rounded-md border object-contain"
					/>
				{/if}
				{#if question.kind === 'multiple_choice' && question.options}
					<ul class="grid gap-1.5 sm:grid-cols-2">
						{#each question.options as opt, optIdx (optIdx)}
							<li
								class="rounded border px-3 py-1.5 text-sm {question.correctIndices?.includes(optIdx)
									? 'border-emerald-500/60 bg-emerald-500/10 font-medium'
									: 'border-border'}"
							>
								<span class="mr-1.5 font-semibold">{OPTION_LETTERS[optIdx]}.</span>
								{opt}
							</li>
						{/each}
					</ul>
				{:else if question.modelAnswer}
					<div class="bg-muted rounded-md px-3 py-2 text-sm">
						<span class="text-muted-foreground text-xs font-medium">Model answer:</span>
						<p>{question.modelAnswer}</p>
					</div>
				{/if}
			{/if}
		</Card.Content>
	</Card.Root>
</div>
