<script lang="ts">
	import { useConvexClient } from 'convex-svelte';
	import { api } from '$convex/_generated/api';
	import type { Id } from '$convex/_generated/dataModel';
	import { Button } from '$lib/components/ui/button';
	import * as Dialog from '$lib/components/ui/dialog';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';

	export type TransferStudent = {
		_id: Id<'esl_students'>;
		englishName?: string;
		chineseName: string;
		schoolStudentId: string;
	};

	let {
		student = $bindable<TransferStudent | null>(null),
		onTransferred
	}: {
		student?: TransferStudent | null;
		onTransferred: (result: { studentName: string; effectiveDate: string }) => void;
	} = $props();

	const client = useConvexClient();

	function localDateInputValue(date = new Date()): string {
		const yearPart = date.getFullYear();
		const month = String(date.getMonth() + 1).padStart(2, '0');
		const day = String(date.getDate()).padStart(2, '0');
		return `${yearPart}-${month}-${day}`;
	}

	let effectiveDate = $state(localDateInputValue());
	let transferReason = $state('');
	let transferError = $state('');
	let transferring = $state(false);

	$effect(() => {
		if (student !== null) {
			effectiveDate = localDateInputValue();
			transferReason = '';
			transferError = '';
		}
	});

	function handleOpenChange(next: boolean) {
		if (!next) {
			if (transferring) return;
			student = null;
		}
	}

	function requestClose() {
		handleOpenChange(false);
	}

	async function confirmTransfer(event: SubmitEvent) {
		event.preventDefault();
		if (student === null) return;
		transferError = '';
		if (!effectiveDate) {
			transferError = 'Choose an effective date';
			return;
		}
		const reason = transferReason.trim();
		if (!reason) {
			transferError = 'Enter a transfer reason';
			return;
		}
		const target = student;
		const chosenDate = effectiveDate;
		transferring = true;
		try {
			const [yearPart, monthPart, dayPart] = chosenDate.split('-').map(Number);
			const effectiveAt = new Date(yearPart, monthPart - 1, dayPart, 12).getTime();
			const studentName = target.englishName ?? target.chineseName;
			await client.mutation(api.esl.students.updateStatus, {
				id: target._id,
				status: 'disabled',
				statusReason: reason,
				effectiveAt
			});
			student = null;
			onTransferred({ studentName, effectiveDate: chosenDate });
		} catch (cause) {
			transferError = cause instanceof Error ? cause.message : 'Could not record the transfer';
		} finally {
			transferring = false;
		}
	}
</script>

<Dialog.Root open={student !== null} onOpenChange={handleOpenChange}>
	<Dialog.Content class="sm:max-w-md" testId="esl-admin-students.transfer.dialog">
		{#if student}
			<Dialog.Header>
				<Dialog.Title>Transfer student out</Dialog.Title>
				<Dialog.Description>
					{student.englishName ?? student.chineseName} · {student.schoolStudentId}
				</Dialog.Description>
			</Dialog.Header>

			<form class="space-y-4" onsubmit={confirmTransfer}>
				<div class="space-y-3">
					<div class="space-y-1">
						<Label for="transfer-effective-date">Effective date *</Label>
						<Input id="transfer-effective-date" type="date" bind:value={effectiveDate} required />
					</div>
					<div class="space-y-1">
						<Label for="transfer-reason">Reason *</Label>
						<Input
							id="transfer-reason"
							bind:value={transferReason}
							placeholder="Add a free-text reason"
							required
						/>
					</div>
				</div>

				{#if transferError}
					<p
						class="rounded-md border border-rose-200 bg-rose-50 p-2 text-sm text-rose-800 dark:border-rose-800 dark:bg-rose-950/30 dark:text-rose-200"
						role="alert"
					>
						{transferError}
					</p>
				{/if}

				<Dialog.Footer>
					<Button variant="outline" type="button" onclick={requestClose} disabled={transferring}>
						Cancel
					</Button>
					<Button type="submit" disabled={transferring || !transferReason.trim()}>
						{transferring ? 'Saving…' : 'Record transfer'}
					</Button>
				</Dialog.Footer>
			</form>
		{/if}
	</Dialog.Content>
</Dialog.Root>
