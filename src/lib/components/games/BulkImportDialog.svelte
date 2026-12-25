<script lang="ts">
	import { FileSpreadsheet, Upload, AlertCircle, CheckCircle2 } from '@lucide/svelte';
	import {
		MAX_BULK_IMPORT_ROWS,
		parseDelimitedText,
		type ImportDetectedFormat,
		type ImportRowError,
		type ImportedQuestionInput
	} from '$convex/shared/games/import_export';
	import { parseQuestionImportFile } from '$lib/games/xlsx-parse';
	import { Button } from '$lib/components/ui/button';
	import { Badge } from '$lib/components/ui/badge';
	import * as Dialog from '$lib/components/ui/dialog';

	let {
		open = $bindable(false),
		onImport
	}: {
		open: boolean;
		onImport: (questions: ImportedQuestionInput[]) => Promise<void>;
	} = $props();

	let mode = $state<'paste' | 'file'>('paste');
	let pasteText = $state('');
	let detectedFormat = $state<ImportDetectedFormat | 'json_v1' | null>(null);
	let validQuestions = $state<ImportedQuestionInput[]>([]);
	let rowErrors = $state<ImportRowError[]>([]);
	let fileName = $state('');
	let parsing = $state(false);
	let importing = $state(false);
	let submitError = $state('');

	const FORMAT_LABELS: Record<ImportDetectedFormat | 'json_v1', string> = {
		kahoot: 'Kahoot Excel Template',
		mc_table: 'Multiple Choice Table',
		open_table: 'Open Prompt Table',
		mixed: 'Mixed Questions',
		json_v1: 'Question Set JSON v1'
	};

	const overLimit = $derived(validQuestions.length > MAX_BULK_IMPORT_ROWS);

	function resetPreview() {
		detectedFormat = null;
		validQuestions = [];
		rowErrors = [];
		fileName = '';
		submitError = '';
	}

	function handleParsePaste() {
		submitError = '';
		if (!pasteText.trim()) {
			resetPreview();
			return;
		}
		const result = parseDelimitedText(pasteText);
		detectedFormat = result.detectedFormat;
		validQuestions = result.valid;
		rowErrors = result.errors;
	}

	async function handleFileChange(file: File | undefined) {
		if (!file) return;
		parsing = true;
		submitError = '';
		fileName = file.name;
		try {
			const result = await parseQuestionImportFile(file);
			detectedFormat = result.detectedFormat;
			validQuestions = result.valid;
			rowErrors = result.errors;
		} catch (err) {
			detectedFormat = null;
			validQuestions = [];
			rowErrors = [
				{ rowNumber: 1, message: err instanceof Error ? err.message : 'Failed to parse file.' }
			];
		} finally {
			parsing = false;
		}
	}

	async function handleConfirmImport() {
		if (validQuestions.length === 0 || overLimit) return;
		importing = true;
		submitError = '';
		try {
			await onImport(validQuestions);
			open = false;
			pasteText = '';
			resetPreview();
		} catch (err) {
			submitError = err instanceof Error ? err.message : 'Bulk import failed.';
		} finally {
			importing = false;
		}
	}
</script>

<Dialog.Root
	bind:open
	onOpenChange={(next) => {
		if (!next) {
			submitError = '';
		}
	}}
>
	<Dialog.Content class="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
		<Dialog.Header>
			<Dialog.Title class="flex items-center gap-2">
				<FileSpreadsheet class="size-5" />
				<span>Bulk Import Questions</span>
			</Dialog.Title>
			<Dialog.Description>
				Upload a Kahoot <code>.xlsx</code> template, CSV/TSV spreadsheet, or JSON export—or paste rows
				directly from Google Sheets or Excel.
			</Dialog.Description>
		</Dialog.Header>

		<div class="space-y-4">
			<div role="tablist" class="bg-muted inline-flex rounded-lg p-1 text-sm">
				<button
					type="button"
					role="tab"
					aria-selected={mode === 'paste'}
					class="rounded-md px-3 py-1 font-medium {mode === 'paste'
						? 'bg-background text-foreground shadow-xs'
						: 'text-muted-foreground'}"
					onclick={() => {
						mode = 'paste';
						resetPreview();
					}}
				>
					Paste CSV / TSV
				</button>
				<button
					type="button"
					role="tab"
					aria-selected={mode === 'file'}
					class="rounded-md px-3 py-1 font-medium {mode === 'file'
						? 'bg-background text-foreground shadow-xs'
						: 'text-muted-foreground'}"
					onclick={() => {
						mode = 'file';
						resetPreview();
					}}
				>
					Upload File (.xlsx / .csv / .json)
				</button>
			</div>

			{#if mode === 'paste'}
				<div class="space-y-2">
					<textarea
						rows={6}
						aria-label="Paste CSV or TSV rows"
						data-testid="bulk-import.textarea"
						placeholder={'Question,A,B,C,D,Correct\nPast tense of go?,goed,went,gone,going,B'}
						class="border-input bg-background w-full rounded-md border px-3 py-2 font-mono text-xs"
						bind:value={pasteText}
						oninput={handleParsePaste}></textarea>
					<p class="text-muted-foreground text-xs">
						Supports headers (<code>Question, A, B, C, D, Correct</code> or
						<code>Question, Model Answer</code>), optional <code>Time Limit</code> /
						<code>Countdown</code> column, multi-correct like <code>A, C</code> or <code>1,3</code>,
						or headerless rows.
					</p>
				</div>
			{:else}
				<label
					class="border-border hover:border-primary/50 flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed p-6 text-center transition-colors"
				>
					<Upload class="text-muted-foreground size-7" />
					<span class="mt-2 text-sm font-medium">
						{parsing ? 'Parsing file...' : fileName || 'Choose .xlsx, .csv, .tsv, or .json'}
					</span>
					<span class="text-muted-foreground mt-1 text-xs">
						Kahoot Excel templates (row 8 header) are auto-detected.
					</span>
					<input
						type="file"
						accept=".xlsx,.xls,.csv,.tsv,.txt,.json"
						class="hidden"
						onchange={(e) => {
							const input = e.currentTarget as HTMLInputElement;
							void handleFileChange(input.files?.[0]);
							input.value = '';
						}}
					/>
				</label>
			{/if}

			{#if detectedFormat}
				<div class="flex flex-wrap items-center gap-2">
					<Badge variant="outline" data-testid="bulk-import.format">
						{FORMAT_LABELS[detectedFormat]}
					</Badge>
					<span class="flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-300">
						<CheckCircle2 class="size-3.5" />
						{validQuestions.length} valid
					</span>
					{#if rowErrors.length > 0}
						<span class="text-destructive flex items-center gap-1 text-xs">
							<AlertCircle class="size-3.5" />
							{rowErrors.length} skipped
						</span>
					{/if}
				</div>
			{/if}

			{#if overLimit}
				<p role="alert" class="text-destructive text-xs">
					A single import is capped at {MAX_BULK_IMPORT_ROWS} questions (found {validQuestions.length}).
					Please split into smaller batches.
				</p>
			{/if}

			{#if rowErrors.length > 0}
				<div
					data-testid="bulk-import.errors"
					class="border-destructive/30 bg-destructive/5 max-h-28 overflow-y-auto rounded-md border p-3 text-xs"
				>
					<p class="text-destructive mb-1 font-medium">Skipped rows:</p>
					<ul class="space-y-0.5">
						{#each rowErrors as err, idx (idx)}
							<li>Row {err.rowNumber}: {err.message}</li>
						{/each}
					</ul>
				</div>
			{/if}

			{#if validQuestions.length > 0}
				<div
					data-testid="bulk-import.preview"
					class="border-border max-h-48 overflow-y-auto rounded-md border p-3"
				>
					<p class="mb-2 text-xs font-medium">
						Preview ({validQuestions.length}
						{validQuestions.length === 1 ? 'question' : 'questions'})
					</p>
					<ul class="space-y-2 text-xs">
						{#each validQuestions.slice(0, 10) as q, idx (idx)}
							<li class="border-b pb-2 last:border-b-0 last:pb-0">
								<div class="font-medium">
									{idx + 1}. {q.prompt}
								</div>
								{#if q.kind === 'multiple_choice'}
									<div class="text-muted-foreground mt-0.5">
										MC ({q.options.length} options) · Correct:
										{q.correctIndices
											.map((c) => q.options[c])
											.join(', ')}{#if q.timeLimitSec !== undefined}
											{' '}· {q.timeLimitSec === 0 ? 'No timer' : `${q.timeLimitSec}s`}{/if}
									</div>
								{:else}
									<div class="text-muted-foreground mt-0.5">
										Open Prompt · Answer: {q.modelAnswer}{#if q.timeLimitSec !== undefined}
											{' '}· {q.timeLimitSec === 0 ? 'No timer' : `${q.timeLimitSec}s`}{/if}
									</div>
								{/if}
							</li>
						{/each}
						{#if validQuestions.length > 10}
							<li class="text-muted-foreground italic">
								…and {validQuestions.length - 10} more questions.
							</li>
						{/if}
					</ul>
				</div>
			{/if}

			{#if submitError}
				<p role="alert" class="text-destructive text-sm">{submitError}</p>
			{/if}
		</div>

		<Dialog.Footer>
			<Button type="button" variant="outline" onclick={() => (open = false)}>Cancel</Button>
			<Button
				type="button"
				testId="bulk-import.confirm"
				disabled={importing || validQuestions.length === 0 || overLimit}
				onclick={handleConfirmImport}
			>
				{importing
					? 'Importing...'
					: `Import ${validQuestions.length} Question${validQuestions.length === 1 ? '' : 's'}`}
			</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
