<script lang="ts">
	import Step3Panel from '$lib/components/esl/wizard/Step3Panel.svelte';
	import type { WizardState } from '$lib/components/esl/wizard/wizard-state';

	let {
		initialState,
		showConfirm = true,
		onUpdate
	}: {
		initialState: WizardState;
		showConfirm?: boolean;
		onUpdate?: (state: WizardState) => void;
	} = $props();

	// Same `$state` mutation pattern as WizardShell so reactive updates match production.
	// svelte-ignore state_referenced_locally
	let state = $state<WizardState>(structuredClone(initialState));

	function update(mutate: (draft: WizardState) => void): void {
		mutate(state);
		onUpdate?.(state);
	}
</script>

<Step3Panel {state} {update} {showConfirm} />
