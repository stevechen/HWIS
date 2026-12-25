<script lang="ts">
	import { Loader, Lock, NotebookPen, Save, X } from '@lucide/svelte';
	import { useConvexClient } from 'convex-svelte';
	import { api } from '$convex/_generated/api';
	import type { Id } from '$convex/_generated/dataModel';
	import { formatEslMonthDay } from '$convex/shared/esl_classroom';
	import { useEslQuery } from '$lib/esl/auth.svelte';

	/**
	 * Private lesson-notes side drawer for the live classroom board.
	 *
	 * Mount this component only while the drawer is open: the notes
	 * subscription lives here so the projected board never reads
	 * `api.esl.notes` list payloads while the drawer is closed.
	 */
	interface Props {
		classId: Id<'esl_classes'>;
		viewingDate: string;
		previousDate: string | null;
		nextDate?: string | null;
		isAssignedTeacher: boolean;
		onClose: () => void;
	}

	let {
		classId,
		viewingDate,
		previousDate,
		nextDate = null,
		isAssignedTeacher,
		onClose
	}: Props = $props();

	type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

	const client = useConvexClient();

	const notesQuery = useEslQuery(api.esl.notes.listByClass, () =>
		isAssignedTeacher ? { classId } : 'skip'
	);

	const savedText = $derived(
		notesQuery.data?.find((note) => note.date === viewingDate)?.text ?? ''
	);
	const previousText = $derived(
		previousDate ? (notesQuery.data?.find((note) => note.date === previousDate)?.text ?? '') : ''
	);
	const savedNextText = $derived(
		nextDate ? (notesQuery.data?.find((note) => note.date === nextDate)?.text ?? '') : ''
	);

	/** Drafts keyed by date so switching viewed dates never leaks text across dates. */
	let draft = $state<{ date: string; text: string } | null>(null);
	let nextDraft = $state<{ date: string; text: string } | null>(null);
	let saveStatus = $state<SaveStatus>('idle');
	let saveError = $state<string | null>(null);

	const text = $derived(draft?.date === viewingDate ? draft.text : savedText);
	const nextText = $derived(
		nextDate && nextDraft?.date === nextDate ? nextDraft.text : savedNextText
	);
	const isCurrentDirty = $derived(text !== savedText);
	const isNextDirty = $derived(nextDate !== null && nextText !== savedNextText);
	const isDirty = $derived(isCurrentDirty || isNextDirty);
	const isLoading = $derived(isAssignedTeacher && notesQuery.data === undefined);

	function handleInput(event: Event & { currentTarget: HTMLTextAreaElement }) {
		draft = { date: viewingDate, text: event.currentTarget.value };
		if (saveStatus !== 'saving') saveStatus = 'idle';
		saveError = null;
	}

	function handleNextInput(event: Event & { currentTarget: HTMLTextAreaElement }) {
		if (!nextDate) return;
		nextDraft = { date: nextDate, text: event.currentTarget.value };
		if (saveStatus !== 'saving') saveStatus = 'idle';
		saveError = null;
	}

	async function saveNote() {
		if (!isAssignedTeacher || saveStatus === 'saving' || !isDirty) return;
		saveStatus = 'saving';
		saveError = null;
		const saves: Promise<unknown>[] = [];
		if (isCurrentDirty) {
			saves.push(client.mutation(api.esl.notes.upsert, { classId, date: viewingDate, text }));
		}
		if (isNextDirty && nextDate) {
			saves.push(
				client.mutation(api.esl.notes.upsert, { classId, date: nextDate, text: nextText })
			);
		}
		try {
			await Promise.all(saves);
			saveStatus = 'saved';
		} catch (error) {
			saveStatus = 'error';
			saveError = error instanceof Error ? error.message : 'Could not save the note.';
		}
	}

	function handleKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape') {
			event.preventDefault();
			event.stopPropagation();
			onClose();
		}
	}
</script>

<div
	class="border-border bg-background fixed inset-y-0 right-0 z-40 flex w-full max-w-md flex-col border-l shadow-xl"
	role="dialog"
	tabindex="-1"
	aria-modal="false"
	aria-labelledby="class-notes-drawer-title"
	data-testid="classroom.notes-drawer"
	onkeydown={handleKeydown}
>
	<header class="border-border flex items-center justify-between gap-2 border-b px-4 py-3">
		<h2 id="class-notes-drawer-title" class="flex items-center gap-2 text-base font-semibold">
			<NotebookPen class="size-4" aria-hidden="true" />
			Lesson Notes
		</h2>
		<button
			type="button"
			class="text-muted-foreground hover:bg-muted hover:text-foreground inline-flex size-9 items-center justify-center rounded-md"
			aria-label="Close notes"
			data-testid="classroom.notes-close"
			onclick={onClose}
		>
			<X class="size-4" aria-hidden="true" />
		</button>
	</header>

	{#if !isAssignedTeacher}
		<div class="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
			<Lock class="text-muted-foreground size-8" aria-hidden="true" />
			<p class="text-muted-foreground text-sm" data-testid="classroom.notes-private-notice">
				Private lesson notes are only visible to the assigned teacher.
			</p>
		</div>
	{:else}
		<div class="flex flex-1 flex-col gap-4 overflow-y-auto p-4">
			<section aria-labelledby="class-notes-previous" class="flex flex-col gap-1.5">
				<h3
					id="class-notes-previous"
					class="text-muted-foreground text-xs font-semibold tracking-wide uppercase"
				>
					Previous Class{previousDate ? ` · ${formatEslMonthDay(previousDate)}` : ''}
				</h3>
				<div
					class="border-border bg-muted/40 min-h-14 rounded-md border border-dashed p-3 text-sm whitespace-pre-wrap"
					data-testid="classroom.notes-previous"
				>
					{#if isLoading}
						<span class="text-muted-foreground">Loading…</span>
					{:else if !previousDate}
						<span class="text-muted-foreground">No earlier class this semester.</span>
					{:else if previousText}
						{previousText}
					{:else}
						<span class="text-muted-foreground">No note for this class.</span>
					{/if}
				</div>
			</section>

			<section aria-labelledby="class-notes-current" class="flex flex-1 flex-col gap-1.5">
				<label
					id="class-notes-current"
					for="class-notes-current-text"
					class="text-muted-foreground text-xs font-semibold tracking-wide uppercase"
				>
					This Class · {formatEslMonthDay(viewingDate)}
				</label>
				<textarea
					id="class-notes-current-text"
					class="border-input bg-background focus-visible:ring-ring min-h-36 flex-1 resize-y rounded-md border p-3 text-sm focus-visible:ring-2 focus-visible:outline-none"
					placeholder={isLoading ? 'Loading…' : 'What happened during this class?'}
					disabled={isLoading}
					value={text}
					oninput={handleInput}
					data-testid="classroom.notes-current"></textarea>
			</section>

			<section aria-labelledby="class-notes-next" class="flex flex-col gap-1.5">
				<label
					id="class-notes-next"
					for="class-notes-next-text"
					class="flex items-center justify-between text-xs font-semibold tracking-wide text-sky-700 uppercase dark:text-sky-300"
				>
					<span>Next Class{nextDate ? ` · ${formatEslMonthDay(nextDate)}` : ''}</span>
					{#if nextDate}
						<span class="text-muted-foreground text-[10px] font-normal normal-case">
							Synced with Calendar
						</span>
					{/if}
				</label>
				{#if nextDate}
					<textarea
						id="class-notes-next-text"
						class="border-input bg-background focus-visible:ring-ring min-h-24 resize-y rounded-md border p-3 text-sm focus-visible:ring-2 focus-visible:outline-none"
						placeholder={isLoading ? 'Loading…' : 'Quick reminder for next class…'}
						disabled={isLoading}
						value={nextText}
						oninput={handleNextInput}
						data-testid="classroom.notes-next"></textarea>
				{:else}
					<div
						class="border-border bg-muted/40 text-muted-foreground rounded-md border border-dashed p-3 text-xs"
						data-testid="classroom.notes-next-empty"
					>
						No upcoming scheduled class in this semester.
					</div>
				{/if}
			</section>
		</div>

		<footer class="border-border flex items-center justify-between gap-3 border-t px-4 py-3">
			<p
				class="min-h-5 text-sm"
				role="status"
				aria-live="polite"
				data-testid="classroom.notes-status"
			>
				{#if saveStatus === 'saving'}
					<span class="text-muted-foreground">Saving…</span>
				{:else if saveStatus === 'error'}
					<span class="text-destructive">{saveError}</span>
				{:else if isDirty}
					<span class="text-amber-600 dark:text-amber-400">Unsaved changes</span>
				{:else if saveStatus === 'saved'}
					<span class="text-emerald-600 dark:text-emerald-400">Saved</span>
				{/if}
			</p>
			<button
				type="button"
				class="bg-primary text-primary-foreground hover:bg-primary/90 inline-flex items-center gap-2 rounded-md px-4 py-2 text-sm font-medium disabled:pointer-events-none disabled:opacity-50"
				disabled={isLoading || saveStatus === 'saving' || !isDirty}
				onclick={saveNote}
				data-testid="classroom.notes-save"
			>
				{#if saveStatus === 'saving'}
					<Loader class="size-4 animate-spin" aria-hidden="true" />
				{:else}
					<Save class="size-4" aria-hidden="true" />
				{/if}
				Save note
			</button>
		</footer>
	{/if}
</div>
