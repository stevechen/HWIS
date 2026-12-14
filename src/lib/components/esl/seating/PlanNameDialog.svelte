<script lang="ts">
	import * as Dialog from '$lib/components/ui/dialog';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { MAX_CHART_NAME_LENGTH } from '$convex/shared/esl_seating';

	interface Props {
		open: boolean;
		title: string;
		description: string;
		confirmLabel: string;
		initialName: string;
		submitting?: boolean;
		onConfirm: (name: string) => Promise<void> | void;
		onOpenChange: (open: boolean) => void;
	}

	let {
		open,
		title,
		description,
		confirmLabel,
		initialName,
		submitting = false,
		onConfirm,
		onOpenChange
	}: Props = $props();

	let name = $state('');

	$effect(() => {
		if (open) {
			name = initialName;
		}
	});

	async function handleSubmit(event: SubmitEvent) {
		event.preventDefault();
		const trimmed = name.trim();
		if (!trimmed) return;
		await onConfirm(trimmed);
	}
</script>

<Dialog.Root {open} {onOpenChange}>
	<Dialog.Content class="sm:max-w-md">
		<Dialog.Header>
			<Dialog.Title>{title}</Dialog.Title>
			<Dialog.Description>{description}</Dialog.Description>
		</Dialog.Header>
		<form onsubmit={handleSubmit} class="space-y-4">
			<div class="space-y-2">
				<Label for="seating-plan-name">Plan name</Label>
				<Input
					id="seating-plan-name"
					data-testid="seating.plan-name-input"
					bind:value={name}
					maxlength={MAX_CHART_NAME_LENGTH}
					placeholder="e.g. Block 2 Regular"
					required
				/>
			</div>
			<Dialog.Footer>
				<Button type="button" variant="outline" onclick={() => onOpenChange(false)}>Cancel</Button>
				<Button
					type="submit"
					data-testid="seating.plan-name-submit"
					disabled={submitting || name.trim().length === 0}
				>
					{submitting ? 'Saving…' : confirmLabel}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
