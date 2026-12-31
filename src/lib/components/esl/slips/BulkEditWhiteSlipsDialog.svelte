<script lang="ts">
	import { AlertTriangle, Calendar, Check, X } from '@lucide/svelte';
	import { untrack } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { useConvexClient } from 'convex-svelte';
	import { api } from '$convex/_generated/api';
	import {
		MAX_WHITE_SLIP_DATE_LENGTH,
		MAX_WHITE_SLIP_LABEL_LENGTH,
		WHITE_SLIP_ASSIGNMENT_PRESETS,
		WHITE_SLIP_STATUS_CODES,
		WHITE_SLIP_STATUSES,
		compareMonthDays,
		computeBulkWhiteSlipPatch,
		isValidMonthDay,
		isoDateToMonthDay,
		summarizeWhiteSlipsForBulkEdit,
		validateWhiteSlipAssignment,
		whiteSlipAssignmentOptionsForClassType,
		type WhiteSlipAssignmentCode,
		type WhiteSlipReminderOption,
		type WhiteSlipStatusCode
	} from '$convex/shared/esl_white_slips';
	import { Button } from '$lib/components/ui/button';
	import type { PrintableWhiteSlip, WhiteSlipClassOption } from './types';

	interface Props {
		slips: readonly PrintableWhiteSlip[];
		classOption?: WhiteSlipClassOption | null;
		onClose: () => void;
		onSaved?: (updatedCount: number) => void;
	}

	let { slips, classOption = null, onClose, onSaved }: Props = $props();

	const client = useConvexClient();

	const summary = untrack(() => summarizeWhiteSlipsForBulkEdit(slips));

	let assignmentMode = $state<'keep' | WhiteSlipAssignmentCode>('keep');
	let customEn = $state('');
	let customZh = $state('');
	let statusMode = $state<'keep' | WhiteSlipStatusCode>('keep');

	let assignedDate = $state(summary.assignedDate.mixed ? '' : summary.assignedDate.sharedValue);
	let clearAssigned = $state(false);
	let dueDate = $state(summary.dueDate.mixed ? '' : summary.dueDate.sharedValue);
	let clearDue = $state(false);
	let lateDate = $state(summary.lateDate.mixed ? '' : summary.lateDate.sharedValue);
	let clearLate = $state(false);

	let saving = $state(false);
	let errorMessage = $state<string | null>(null);

	const assignmentOptions = $derived(
		summary.sharedClassType
			? whiteSlipAssignmentOptionsForClassType(summary.sharedClassType)
			: WHITE_SLIP_ASSIGNMENT_PRESETS
	);

	const computed = $derived(
		computeBulkWhiteSlipPatch(summary, {
			assignmentMode,
			customEn,
			customZh,
			statusMode,
			assignedDate,
			clearAssigned,
			dueDate,
			clearDue,
			lateDate,
			clearLate
		})
	);

	const effectiveAssigned = $derived(
		clearAssigned
			? ''
			: assignedDate.trim() || (summary.assignedDate.mixed ? '' : summary.assignedDate.sharedValue)
	);
	const effectiveDue = $derived(
		clearDue ? '' : dueDate.trim() || (summary.dueDate.mixed ? '' : summary.dueDate.sharedValue)
	);
	const effectiveLate = $derived(
		clearLate ? '' : lateDate.trim() || (summary.lateDate.mixed ? '' : summary.lateDate.sharedValue)
	);

	const hasDateOrderWarning = $derived.by(() => {
		const aOk = isValidMonthDay(effectiveAssigned);
		const dOk = isValidMonthDay(effectiveDue);
		const lOk = isValidMonthDay(effectiveLate);
		if (aOk && dOk && compareMonthDays(effectiveAssigned, effectiveDue) >= 0) return true;
		if (dOk && lOk && compareMonthDays(effectiveLate, effectiveDue) <= 0) return true;
		if (dueDate.trim() && !isValidMonthDay(dueDate)) return true;
		if (lateDate.trim() && !isValidMonthDay(lateDate)) return true;
		if (assignedDate.trim() && !isValidMonthDay(assignedDate)) return true;
		return false;
	});

	const reminderOptions = $derived(classOption?.reminderOptions ?? []);

	const quickSlotOptions = $derived.by(() => {
		const slots = classOption?.scheduledSlots ?? [];
		const seen = new SvelteSet<string>();
		const out: { label: string; dateMd: string; isoDate: string }[] = [];
		for (const slot of slots) {
			const md = isoDateToMonthDay(slot.date);
			if (!md || seen.has(md)) continue;
			seen.add(md);
			out.push({ label: `${md} (P${slot.period})`, dateMd: md, isoDate: slot.date });
		}
		return out.sort((a, b) => b.isoDate.localeCompare(a.isoDate)).slice(0, 12);
	});

	function handlePickReminder(option: WhiteSlipReminderOption) {
		dueDate = option.endDateMd ?? option.dateMd;
		clearDue = false;
		if (assignmentOptions.some((item) => item.code === option.assignmentCode)) {
			assignmentMode = option.assignmentCode;
		}
	}

	async function handleSave() {
		if (saving || !computed.hasChanges) return;
		errorMessage = null;

		if (assignmentMode === 'custom') {
			const err = validateWhiteSlipAssignment({
				assignmentCode: 'custom',
				assignmentEn: customEn,
				assignmentZh: customZh
			});
			if (err) {
				errorMessage = err;
				return;
			}
		}

		saving = true;
		try {
			const result = await client.mutation(api.esl.whiteSlips.bulkUpdateWhiteSlips, {
				slipIds: slips.map((slip) => slip.slipId),
				...computed.patch
			});
			onSaved?.(result.updatedCount);
			onClose();
		} catch (error) {
			errorMessage = error instanceof Error ? error.message : 'Could not update selected slips.';
		} finally {
			saving = false;
		}
	}
</script>

<div
	role="dialog"
	aria-modal="true"
	aria-labelledby="bulk-edit-white-slips-title"
	data-testid="bulk-edit-white-slips.dialog"
	class="fixed inset-0 z-3000 flex items-center justify-center bg-black/60 p-4 print:hidden"
>
	<div
		class="bg-card text-foreground border-border flex max-h-[90dvh] w-full max-w-xl flex-col overflow-hidden rounded-xl border shadow-2xl"
	>
		<header class="border-border flex items-start justify-between gap-3 border-b px-5 py-3.5">
			<div>
				<h2 id="bulk-edit-white-slips-title" class="text-base font-bold">
					Bulk Edit {slips.length} White {slips.length === 1 ? 'Slip' : 'Slips'}
				</h2>
				<p class="text-muted-foreground text-xs">
					{classOption ? classOption.name : 'Multiple classes'} · Only fields you change will be updated;
					untouched values stay as-is on each slip.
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

		<div class="flex flex-1 flex-col gap-4 overflow-y-auto px-5 py-4 text-xs">
			{#if errorMessage}
				<div
					role="alert"
					data-testid="bulk-edit-white-slips.error"
					class="border-destructive/40 bg-destructive/10 text-destructive rounded-md border px-3 py-2"
				>
					{errorMessage}
				</div>
			{/if}

			<!-- Dates -->
			<div class="flex flex-col gap-2">
				<span class="text-muted-foreground font-medium">Dates (M/D)</span>
				<div class="grid grid-cols-3 gap-2.5">
					<div class="flex flex-col gap-1">
						<div class="flex items-center justify-between gap-1">
							<label for="bulk-assigned-date" class="text-muted-foreground text-[11px]">
								Assigned
							</label>
							{#if summary.assignedDate.mixed || assignedDate || clearAssigned}
								<button
									type="button"
									data-testid="bulk-edit-white-slips.clear-assigned"
									class="text-[10px] font-medium text-emerald-700 hover:underline dark:text-emerald-300"
									onclick={() => {
										if (clearAssigned) {
											clearAssigned = false;
											assignedDate = summary.assignedDate.mixed
												? ''
												: summary.assignedDate.sharedValue;
										} else {
											clearAssigned = true;
											assignedDate = '';
										}
									}}
								>
									{clearAssigned ? 'Undo' : 'Clear'}
								</button>
							{/if}
						</div>
						<input
							id="bulk-assigned-date"
							type="text"
							maxlength={MAX_WHITE_SLIP_DATE_LENGTH}
							placeholder={clearAssigned
								? 'Will clear'
								: summary.assignedDate.mixed
									? 'Mixed (keep)'
									: 'Optional'}
							data-testid="bulk-edit-white-slips.assigned-date"
							bind:value={assignedDate}
							oninput={() => {
								clearAssigned = false;
							}}
							class={[
								'bg-background h-9 rounded-md border px-2 text-center tabular-nums',
								clearAssigned
									? 'border-amber-500 text-amber-800 dark:text-amber-200'
									: 'border-input'
							]}
						/>
					</div>

					<div class="flex flex-col gap-1">
						<div class="flex items-center justify-between gap-1">
							<label for="bulk-due-date" class="text-muted-foreground text-[11px]">Due</label>
							{#if summary.dueDate.mixed || dueDate || clearDue}
								<button
									type="button"
									data-testid="bulk-edit-white-slips.clear-due"
									class="text-[10px] font-medium text-emerald-700 hover:underline dark:text-emerald-300"
									onclick={() => {
										if (clearDue) {
											clearDue = false;
											dueDate = summary.dueDate.mixed ? '' : summary.dueDate.sharedValue;
										} else {
											clearDue = true;
											dueDate = '';
										}
									}}
								>
									{clearDue ? 'Undo' : 'Clear'}
								</button>
							{/if}
						</div>
						<input
							id="bulk-due-date"
							type="text"
							maxlength={MAX_WHITE_SLIP_DATE_LENGTH}
							placeholder={clearDue ? 'Will clear' : summary.dueDate.mixed ? 'Mixed (keep)' : 'M/D'}
							data-testid="bulk-edit-white-slips.due-date"
							bind:value={dueDate}
							oninput={() => {
								clearDue = false;
							}}
							class={[
								'bg-background h-9 rounded-md border px-2 text-center tabular-nums',
								clearDue ? 'border-amber-500 text-amber-800 dark:text-amber-200' : 'border-input'
							]}
						/>
					</div>

					<div class="flex flex-col gap-1">
						<div class="flex items-center justify-between gap-1">
							<label for="bulk-late-date" class="text-muted-foreground text-[11px]">Make up</label>
							{#if summary.lateDate.mixed || lateDate || clearLate}
								<button
									type="button"
									data-testid="bulk-edit-white-slips.clear-late"
									class="text-[10px] font-medium text-emerald-700 hover:underline dark:text-emerald-300"
									onclick={() => {
										if (clearLate) {
											clearLate = false;
											lateDate = summary.lateDate.mixed ? '' : summary.lateDate.sharedValue;
										} else {
											clearLate = true;
											lateDate = '';
										}
									}}
								>
									{clearLate ? 'Undo' : 'Clear'}
								</button>
							{/if}
						</div>
						<input
							id="bulk-late-date"
							type="text"
							maxlength={MAX_WHITE_SLIP_DATE_LENGTH}
							placeholder={clearLate
								? 'Will clear'
								: summary.lateDate.mixed
									? 'Mixed (keep)'
									: 'M/D'}
							data-testid="bulk-edit-white-slips.late-date"
							bind:value={lateDate}
							oninput={() => {
								clearLate = false;
							}}
							class={[
								'bg-background h-9 rounded-md border px-2 text-center tabular-nums',
								clearLate ? 'border-amber-500 text-amber-800 dark:text-amber-200' : 'border-input'
							]}
						/>
					</div>
				</div>

				{#if hasDateOrderWarning}
					<p class="flex items-center gap-1.5 text-amber-700 dark:text-amber-300">
						<AlertTriangle class="size-3.5 shrink-0" />
						Check date format/order (Assigned &lt; Due &lt; Make up). You can still save now.
					</p>
				{/if}
			</div>

			{#if classOption && (reminderOptions.length > 0 || quickSlotOptions.length > 0)}
				<div
					class="border-border bg-muted/30 flex flex-col gap-2 rounded-lg border p-3"
					data-testid="bulk-edit-white-slips.quick-picks"
				>
					<div class="flex items-center gap-1.5 font-medium">
						<Calendar class="size-3.5 text-emerald-600 dark:text-emerald-400" />
						<span>Quick-pick from {classOption.name} schedule</span>
					</div>
					{#if reminderOptions.length > 0}
						<div class="flex flex-wrap items-center gap-1.5">
							<span class="text-muted-foreground">Reminders:</span>
							{#each reminderOptions as rem (`${rem.isoDate}-${rem.title}`)}
								<button
									type="button"
									data-testid={`bulk-edit-white-slips.reminder.${rem.isoDate}`}
									class="border-border bg-background hover:bg-muted rounded border px-2 py-0.5 text-[11px] transition-colors"
									onclick={() => handlePickReminder(rem)}
								>
									{rem.title} ({rem.endDateMd ? `${rem.dateMd}–${rem.endDateMd}` : rem.dateMd})
								</button>
							{/each}
						</div>
					{/if}
					{#if quickSlotOptions.length > 0}
						<div class="flex flex-wrap items-center gap-1.5">
							<span class="text-muted-foreground">Set Assigned date:</span>
							{#each quickSlotOptions as slot (slot.isoDate)}
								<button
									type="button"
									data-testid={`bulk-edit-white-slips.slot.${slot.isoDate}`}
									class="border-border bg-background hover:bg-muted rounded border px-2 py-0.5 text-[11px] tabular-nums transition-colors"
									onclick={() => {
										assignedDate = slot.dateMd;
										clearAssigned = false;
									}}
								>
									{slot.label}
								</button>
							{/each}
						</div>
					{/if}
				</div>
			{/if}

			<!-- Assignment -->
			<fieldset class="flex flex-col gap-2">
				<legend class="text-muted-foreground font-medium">
					Assignment
					{#if summary.sharedAssignmentEn}
						<span class="font-normal opacity-80">(currently {summary.sharedAssignmentEn})</span>
					{:else}
						<span class="font-normal opacity-80">(mixed)</span>
					{/if}
				</legend>
				<div class="flex flex-wrap gap-1.5">
					<button
						type="button"
						data-testid="bulk-edit-white-slips.assignment.keep"
						class={[
							'inline-flex items-center gap-1 rounded-full border px-2.5 py-1 font-medium transition-colors',
							assignmentMode === 'keep'
								? 'border-emerald-600 bg-emerald-600 text-white'
								: 'border-border bg-background hover:bg-muted'
						]}
						onclick={() => {
							assignmentMode = 'keep';
						}}
					>
						{#if assignmentMode === 'keep'}<Check class="size-3" />{/if}
						Keep existing
					</button>
					{#each assignmentOptions as option (option.code)}
						{const active = $derived(assignmentMode === option.code)}
						<button
							type="button"
							data-testid={`bulk-edit-white-slips.assignment.${option.code}`}
							class={[
								'inline-flex items-center gap-1 rounded-full border px-2.5 py-1 font-medium transition-colors',
								active
									? 'border-emerald-600 bg-emerald-600 text-white'
									: 'border-border bg-background hover:bg-muted'
							]}
							onclick={() => {
								assignmentMode = option.code;
							}}
						>
							{#if active}<Check class="size-3" />{/if}
							{option.en}
						</button>
					{/each}
					<button
						type="button"
						data-testid="bulk-edit-white-slips.assignment.custom"
						class={[
							'inline-flex items-center gap-1 rounded-full border px-2.5 py-1 font-medium transition-colors',
							assignmentMode === 'custom'
								? 'border-emerald-600 bg-emerald-600 text-white'
								: 'border-border bg-background hover:bg-muted'
						]}
						onclick={() => {
							assignmentMode = 'custom';
						}}
					>
						{#if assignmentMode === 'custom'}<Check class="size-3" />{/if}
						Custom
					</button>
				</div>

				{#if assignmentMode === 'custom'}
					<div class="grid gap-2 sm:grid-cols-2">
						<input
							type="text"
							maxlength={MAX_WHITE_SLIP_LABEL_LENGTH}
							placeholder="English label"
							data-testid="bulk-edit-white-slips.custom-en"
							bind:value={customEn}
							class="border-input bg-background h-8 rounded-md border px-2"
						/>
						<input
							type="text"
							maxlength={MAX_WHITE_SLIP_LABEL_LENGTH}
							placeholder="Chinese label"
							data-testid="bulk-edit-white-slips.custom-zh"
							bind:value={customZh}
							class="border-input bg-background h-8 rounded-md border px-2"
						/>
					</div>
				{/if}
			</fieldset>

			<!-- Status -->
			<label class="flex flex-col gap-1 font-medium">
				<span class="text-muted-foreground">
					Status
					{#if summary.sharedStatusCode}
						<span class="font-normal opacity-80">
							(currently {WHITE_SLIP_STATUSES[summary.sharedStatusCode].en})
						</span>
					{:else}
						<span class="font-normal opacity-80">(mixed)</span>
					{/if}
				</span>
				<select
					data-testid="bulk-edit-white-slips.status"
					bind:value={statusMode}
					class="border-input bg-background h-9 rounded-md border px-2.5 text-xs"
				>
					<option value="keep">Keep existing</option>
					{#each WHITE_SLIP_STATUS_CODES as code (code)}
						<option value={code}>
							{WHITE_SLIP_STATUSES[code].en} ({WHITE_SLIP_STATUSES[code].zh})
						</option>
					{/each}
				</select>
			</label>
		</div>

		<footer class="border-border flex items-center justify-end gap-2 border-t px-5 py-3">
			<Button variant="outline" size="sm" disabled={saving} onclick={onClose}>Cancel</Button>
			<Button
				size="sm"
				disabled={saving || !computed.hasChanges}
				data-testid="bulk-edit-white-slips.save"
				onclick={() => void handleSave()}
			>
				{saving ? 'Saving…' : `Apply to ${slips.length} ${slips.length === 1 ? 'Slip' : 'Slips'}`}
			</Button>
		</footer>
	</div>
</div>
