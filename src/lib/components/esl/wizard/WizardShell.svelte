<script lang="ts">
	import { goto, beforeNavigate } from '$app/navigation';
	import { Button } from '$lib/components/ui/button';
	import {
		clearWizardState,
		readWizardState,
		serializeWizardState,
		writeWizardState,
		type WizardMode,
		type WizardState,
		type WizardStepApi,
		type WizardStorage
	} from './wizard-state';
	import type { Snippet } from 'svelte';

	let {
		children,
		initialState,
		mode = 'create'
	}: {
		children: Snippet<[WizardStepApi]>;
		/**
		 * Edit mode only: the state `loadWizardState` recovered from the saved
		 * semester. The shell clones it so draft edits never mutate the caller's copy.
		 */
		initialState?: WizardState;
		/** Create persists drafts to sessionStorage; edit guards unsaved changes. */
		mode?: WizardMode;
	} = $props();

	const CANCEL_HREF = '/esl/admin/semesters';

	const today = new Date().toISOString().slice(0, 10);
	const storage: WizardStorage | null =
		typeof window === 'undefined' ? null : window.sessionStorage;

	const edit = $derived(mode === 'edit');
	const restored = $derived.by(() => (edit ? null : readWizardState(storage, today)));

	function createInitialWizardState(): WizardState {
		const restoredState = edit ? null : readWizardState(storage, today);
		const initialStateClone =
			initialState === undefined ? undefined : structuredClone(initialState);
		return restoredState?.state ?? initialStateClone ?? readWizardState(storage, today).state;
	}

	let wizardState = $state<WizardState>(createInitialWizardState());

	function wizardDataSnapshot(state: WizardState): string {
		const { currentStep: _, ...data } = state;
		return JSON.stringify(data);
	}

	const initialSnapshot = wizardDataSnapshot(wizardState);
	let saved = $state(false);
	const hasUnsaved = $derived(
		edit && !saved && wizardDataSnapshot(wizardState) !== initialSnapshot
	);

	function markSaved(): void {
		saved = true;
	}

	let resumeDismissed = $state(false);
	let lastPersisted = serializeWizardState(wizardState);
	const step = $derived(wizardState.currentStep);

	beforeNavigate((navigation) => {
		if (!edit || !hasUnsaved) return;
		navigation.cancel();
	});
	$effect(() => {
		if (!edit || !hasUnsaved) return;
		const beforeUnload = (event: BeforeUnloadEvent): void => {
			event.preventDefault();
			event.returnValue = '';
		};
		window.addEventListener('beforeunload', beforeUnload);
		return () => {
			window.removeEventListener('beforeunload', beforeUnload);
		};
	});

	function persist(): void {
		if (edit) return;
		lastPersisted = serializeWizardState(wizardState);
		writeWizardState(storage, wizardState);
	}

	function update(mutate: (draft: WizardState) => void): void {
		mutate(wizardState);
		persist();
	}

	function cancel(): void {
		clearWizardState(storage);
		saved = true;
		void goto(CANCEL_HREF);
	}

	$effect(() => {
		if (edit) return;
		const payload = serializeWizardState(wizardState);
		if (payload === lastPersisted) return;
		lastPersisted = payload;
		writeWizardState(storage, wizardState);
	});
</script>

<div data-testid="wizard.root" class="mx-auto w-full max-w-6xl space-y-6 p-8">
	<div class="flex flex-wrap items-start justify-between gap-3">
		<div>
			<h1
				data-testid="wizard.title"
				class="text-2xl font-bold text-emerald-900 dark:text-emerald-100"
			>
				{edit ? 'Edit semester' : 'Semester setup'}
			</h1>
			{#if edit}
				<p
					data-testid="wizard.edit-mode"
					class="mt-1 text-sm text-emerald-700 dark:text-emerald-300"
				>
					Editing a saved semester — saving reconciles with what exists.
				</p>
			{/if}
		</div>
		<Button variant="outline" onclick={cancel} data-testid="wizard.cancel">Cancel</Button>
	</div>

	{#if restored?.resumed && !resumeDismissed}
		<div
			data-testid="wizard.resumed"
			class="flex flex-wrap items-center justify-between gap-2 rounded border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-100"
		>
			<span>Resumed the setup you left earlier in this browser session.</span>
			<button
				type="button"
				data-testid="wizard.resumed-dismiss"
				onclick={() => (resumeDismissed = true)}
				class="text-xs font-medium text-emerald-800 underline dark:text-emerald-200">Dismiss</button
			>
		</div>
	{/if}

	<section data-testid={`wizard.step-${step}`} class="bg-card space-y-4 rounded-lg border p-4">
		{@render children({ state: wizardState, step, update, mode, markSaved })}
	</section>
</div>
