<script lang="ts">
	import { Check, X } from '@lucide/svelte';
	import { untrack } from 'svelte';
	import { useConvexClient } from 'convex-svelte';
	import { api } from '$convex/_generated/api';
	import {
		MAX_WHITE_SLIP_DATE_LENGTH,
		MAX_WHITE_SLIP_LABEL_LENGTH,
		WHITE_SLIP_STATUS_CODES,
		WHITE_SLIP_STATUSES,
		validateWhiteSlipAssignment,
		whiteSlipAssignmentOptionsForClassType,
		type WhiteSlipAssignmentCode,
		type WhiteSlipStatusCode
	} from '$convex/shared/esl_white_slips';
	import { Button } from '$lib/components/ui/button';
	import type { PrintableWhiteSlip } from './types';

	interface Props {
		slip: PrintableWhiteSlip;
		onClose: () => void;
		onSaved?: () => void;
	}

	let { slip, onClose, onSaved }: Props = $props();

	const client = useConvexClient();

	let assignmentCode = $state<WhiteSlipAssignmentCode>(untrack(() => slip.assignmentCode));
	let customEn = $state(untrack(() => (slip.assignmentCode === 'custom' ? slip.assignmentEn : '')));
	let customZh = $state(untrack(() => (slip.assignmentCode === 'custom' ? slip.assignmentZh : '')));
	let statusCode = $state<WhiteSlipStatusCode>(untrack(() => slip.statusCode));
	let assignedDate = $state(untrack(() => slip.assignedDate));
	let dueDate = $state(untrack(() => slip.dueDate));
	let lateDate = $state(untrack(() => slip.lateDate));
	let saving = $state(false);
	let errorMessage = $state<string | null>(null);

	const options = $derived(whiteSlipAssignmentOptionsForClassType(slip.classType));

	async function handleSave() {
		if (saving) return;
		errorMessage = null;
		const assignmentError = validateWhiteSlipAssignment({
			assignmentCode,
			assignmentEn: customEn,
			assignmentZh: customZh
		});
		if (assignmentError) {
			errorMessage = assignmentError;
			return;
		}
		saving = true;
		try {
			await client.mutation(api.esl.whiteSlips.updateWhiteSlip, {
				slipId: slip.slipId,
				assignmentCode,
				...(assignmentCode === 'custom'
					? { assignmentEn: customEn.trim(), assignmentZh: customZh.trim() }
					: {}),
				statusCode,
				assignedDate: assignedDate.trim(),
				dueDate: dueDate.trim(),
				lateDate: lateDate.trim()
			});
			onSaved?.();
			onClose();
		} catch (error) {
			errorMessage = error instanceof Error ? error.message : 'Could not update white slip.';
		} finally {
			saving = false;
		}
	}
</script>

<div
	role="dialog"
	aria-modal="true"
	aria-labelledby="edit-white-slip-title"
	data-testid="edit-white-slip.dialog"
	class="fixed inset-0 z-3000 flex items-center justify-center bg-black/60 p-4"
>
	<div class="bg-card text-foreground border-border w-full max-w-lg rounded-xl border shadow-2xl">
		<header class="border-border flex items-start justify-between gap-3 border-b px-5 py-3.5">
			<div>
				<h2 id="edit-white-slip-title" class="text-base font-bold">Edit White Slip</h2>
				<p class="text-muted-foreground text-xs">
					{slip.chineseName}{#if slip.englishName}
						/ {slip.englishName}{/if} ({slip.schoolStudentId}) · {slip.className}
				</p>
			</div>
			<button
				type="button"
				aria-label="Close dialog"
				class="text-muted-foreground hover:text-foreground hover:bg-muted rounded-md p-1"
				onclick={onClose}
			>
				<X class="size-4" />
			</button>
		</header>

		<div class="flex flex-col gap-4 px-5 py-4 text-xs">
			{#if errorMessage}
				<div
					role="alert"
					class="border-destructive/40 bg-destructive/10 text-destructive rounded-md border px-3 py-2"
				>
					{errorMessage}
				</div>
			{/if}

			<fieldset class="flex flex-col gap-2">
				<legend class="text-muted-foreground font-medium">Assignment</legend>
				<div class="flex flex-wrap gap-1.5">
					{#each options as option (option.code)}
						{const active = $derived(assignmentCode === option.code)}
						<button
							type="button"
							class={[
								'inline-flex items-center gap-1 rounded-full border px-2.5 py-1 font-medium transition-colors',
								active
									? 'border-emerald-600 bg-emerald-600 text-white'
									: 'border-border bg-background hover:bg-muted'
							]}
							onclick={() => {
								assignmentCode = option.code;
							}}
						>
							{#if active}<Check class="size-3" />{/if}
							{option.en}
						</button>
					{/each}
					<button
						type="button"
						class={[
							'inline-flex items-center gap-1 rounded-full border px-2.5 py-1 font-medium transition-colors',
							assignmentCode === 'custom'
								? 'border-emerald-600 bg-emerald-600 text-white'
								: 'border-border bg-background hover:bg-muted'
						]}
						onclick={() => {
							assignmentCode = 'custom';
						}}
					>
						{#if assignmentCode === 'custom'}<Check class="size-3" />{/if}
						Custom
					</button>
				</div>
				{#if assignmentCode === 'custom'}
					<div class="grid gap-2 sm:grid-cols-2">
						<input
							type="text"
							maxlength={MAX_WHITE_SLIP_LABEL_LENGTH}
							placeholder="English label"
							bind:value={customEn}
							class="border-input bg-background h-8 rounded-md border px-2"
						/>
						<input
							type="text"
							maxlength={MAX_WHITE_SLIP_LABEL_LENGTH}
							placeholder="Chinese label"
							bind:value={customZh}
							class="border-input bg-background h-8 rounded-md border px-2"
						/>
					</div>
				{/if}
			</fieldset>

			<label class="flex flex-col gap-1 font-medium">
				<span class="text-muted-foreground">Status</span>
				<select
					data-testid="edit-white-slip.status"
					bind:value={statusCode}
					class="border-input bg-background h-9 rounded-md border px-2.5 text-xs"
				>
					{#each WHITE_SLIP_STATUS_CODES as code (code)}
						<option value={code}>
							{WHITE_SLIP_STATUSES[code].en} ({WHITE_SLIP_STATUSES[code].zh})
						</option>
					{/each}
				</select>
			</label>

			<div class="grid grid-cols-3 gap-2">
				<label class="flex flex-col gap-1 font-medium">
					<span class="text-muted-foreground">Assigned</span>
					<input
						type="text"
						maxlength={MAX_WHITE_SLIP_DATE_LENGTH}
						placeholder="Optional"
						data-testid="edit-white-slip.assigned-date"
						bind:value={assignedDate}
						class="border-input bg-background h-9 rounded-md border px-2 text-center tabular-nums"
					/>
				</label>
				<label class="flex flex-col gap-1 font-medium">
					<span class="text-muted-foreground">Due</span>
					<input
						type="text"
						maxlength={MAX_WHITE_SLIP_DATE_LENGTH}
						placeholder="M/D"
						data-testid="edit-white-slip.due-date"
						bind:value={dueDate}
						class="border-input bg-background h-9 rounded-md border px-2 text-center tabular-nums"
					/>
				</label>
				<label class="flex flex-col gap-1 font-medium">
					<span class="text-muted-foreground">Make up</span>
					<input
						type="text"
						maxlength={MAX_WHITE_SLIP_DATE_LENGTH}
						placeholder="M/D"
						data-testid="edit-white-slip.late-date"
						bind:value={lateDate}
						class="border-input bg-background h-9 rounded-md border px-2 text-center tabular-nums"
					/>
				</label>
			</div>
		</div>

		<footer class="border-border flex items-center justify-end gap-2 border-t px-5 py-3">
			<Button variant="outline" size="sm" disabled={saving} onclick={onClose}>Cancel</Button>
			<Button
				size="sm"
				disabled={saving}
				data-testid="edit-white-slip.save"
				onclick={() => void handleSave()}
			>
				{saving ? 'Saving…' : 'Save Changes'}
			</Button>
		</footer>
	</div>
</div>
