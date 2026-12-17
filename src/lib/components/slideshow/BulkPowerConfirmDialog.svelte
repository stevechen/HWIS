<script lang="ts">
	import * as Dialog from '$lib/components/ui/dialog';
	import { Button } from '$lib/components/ui/button';

	type Props = {
		open: boolean;
		action: 'on' | 'off' | null;
		activeDisplayCount: number;
		isSubmitting: boolean;
		onConfirm: () => void | Promise<void>;
	};

	let {
		open = $bindable(false),
		action,
		activeDisplayCount,
		isSubmitting,
		onConfirm
	}: Props = $props();

	const isOn = $derived(action === 'on');
	const verb = $derived(isOn ? 'Turn On' : 'Turn Off');
</script>

<Dialog.Root bind:open>
	<Dialog.Content>
		<Dialog.Header>
			<Dialog.Title>{isOn ? 'Turn on all TVs?' : 'Turn off all TVs?'}</Dialog.Title>
			<Dialog.Description>
				This will send a {verb} command to all {activeDisplayCount} active display(s), including displays
				set to Manual Only.
			</Dialog.Description>
		</Dialog.Header>
		<Dialog.Footer class="gap-2">
			<Button
				variant="outline"
				disabled={isSubmitting}
				onclick={() => {
					open = false;
				}}
			>
				Cancel
			</Button>
			<Button
				variant={isOn ? 'default' : 'destructive'}
				disabled={isSubmitting}
				onclick={() => void onConfirm()}
			>
				{isSubmitting ? 'Sending...' : isOn ? 'Turn All TVs On' : 'Turn All TVs Off'}
			</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
