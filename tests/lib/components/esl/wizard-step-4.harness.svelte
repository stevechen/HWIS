<script lang="ts">
	import Step4Panel from '$lib/components/esl/wizard/Step4Panel.svelte';
	import type { WizardState } from '$lib/components/esl/wizard/wizard-state';

	let { initialState }: { initialState: WizardState } = $props();

	// Same `$state` mutation pattern as WizardShell.
	// svelte-ignore state_referenced_locally
	let state = $state<WizardState>(structuredClone(initialState));

	function update(mutate: (draft: WizardState) => void): void {
		mutate(state);
	}
</script>

<Step4Panel {state} {update} />
