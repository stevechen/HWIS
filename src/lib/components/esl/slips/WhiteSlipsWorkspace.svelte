<script lang="ts">
	import type { Snippet } from 'svelte';
	import {
		AlertTriangle,
		CheckCheck,
		ChevronDown,
		ChevronUp,
		Pencil,
		Printer,
		RotateCcw,
		Trash2
	} from '@lucide/svelte';
	import { useConvexClient } from 'convex-svelte';
	import { SvelteMap, SvelteSet } from 'svelte/reactivity';
	import { api } from '$convex/_generated/api';
	import type { Id } from '$convex/_generated/dataModel';
	import {
		WHITE_SLIPS_PER_B5_PAGE,
		WHITE_SLIP_STATUSES,
		validateWhiteSlipsPrintReadiness
	} from '$convex/shared/esl_white_slips';
	import { Badge } from '$lib/components/ui/badge';
	import { Button } from '$lib/components/ui/button';
	import BulkEditWhiteSlipsDialog from './BulkEditWhiteSlipsDialog.svelte';
	import EditWhiteSlipDialog from './EditWhiteSlipDialog.svelte';
	import WhiteSlipSheetPreview from './WhiteSlipSheetPreview.svelte';
	import type { PrintableWhiteSlip, WhiteSlipClassOption } from './types';

	interface Props {
		classes: readonly WhiteSlipClassOption[];
		queuedSlips: readonly PrintableWhiteSlip[];
		recentPrintedSlips: readonly PrintableWhiteSlip[];
		selectedClassFilter: Id<'esl_classes'> | 'all';
		signatureSrc: string | null;
		loading?: boolean;
		signatureCard?: Snippet;
		onSelectClassFilter: (classId: Id<'esl_classes'> | 'all') => void;
		onStatus: (message: string) => void;
		onError: (message: string | null) => void;
	}

	let {
		classes,
		queuedSlips,
		recentPrintedSlips,
		selectedClassFilter,
		signatureSrc,
		loading = false,
		signatureCard,
		onSelectClassFilter,
		onStatus,
		onError
	}: Props = $props();

	const client = useConvexClient();

	const deselectedIds = new SvelteSet<string>();
	let showRecent = $state(false);
	let showAfterPrintPrompt = $state(false);
	let showPrintWarning = $state(false);
	let showBulkEdit = $state(false);
	let showBulkDeleteConfirm = $state(false);
	let editingSlip = $state<PrintableWhiteSlip | null>(null);
	let mutating = $state(false);

	const visibleQueueSlips = $derived(
		selectedClassFilter === 'all'
			? queuedSlips
			: queuedSlips.filter((slip) => slip.classId === selectedClassFilter)
	);

	const selectedSlips = $derived(
		visibleQueueSlips.filter((slip) => !deselectedIds.has(slip.slipId))
	);
	const selectedSlipIds = $derived(selectedSlips.map((slip) => slip.slipId));

	const allVisibleSelected = $derived(
		visibleQueueSlips.length > 0 && selectedSlips.length === visibleQueueSlips.length
	);
	const someVisibleSelected = $derived(selectedSlips.length > 0);

	const singleSelectedClassOption = $derived.by((): WhiteSlipClassOption | null => {
		if (selectedSlips.length === 0) return null;
		const firstClassId = selectedSlips[0].classId;
		if (!selectedSlips.every((slip) => slip.classId === firstClassId)) return null;
		return classes.find((cls) => cls._id === firstClassId) ?? null;
	});

	const sheetCount = $derived(
		selectedSlips.length === 0 ? 0 : Math.ceil(selectedSlips.length / WHITE_SLIPS_PER_B5_PAGE)
	);
	const openSlotsOnLastSheet = $derived(
		selectedSlips.length === 0
			? 0
			: (WHITE_SLIPS_PER_B5_PAGE - (selectedSlips.length % WHITE_SLIPS_PER_B5_PAGE)) %
					WHITE_SLIPS_PER_B5_PAGE
	);

	const classesWithQueuedCounts = $derived.by(() => {
		const counts = new SvelteMap<string, number>();
		for (const slip of queuedSlips) {
			counts.set(slip.classId, (counts.get(slip.classId) ?? 0) + 1);
		}
		return classes
			.map((cls) => ({ _id: cls._id, name: cls.name, count: counts.get(cls._id) ?? 0 }))
			.filter((entry) => entry.count > 0);
	});

	const recentSlips = $derived(
		selectedClassFilter === 'all'
			? recentPrintedSlips
			: recentPrintedSlips.filter((slip) => slip.classId === selectedClassFilter)
	);

	const printValidation = $derived(validateWhiteSlipsPrintReadiness(selectedSlips, signatureSrc));

	$effect(() => {
		const handleAfterPrint = () => {
			if (selectedSlipIds.length > 0) {
				showAfterPrintPrompt = true;
			}
		};
		window.addEventListener('afterprint', handleAfterPrint);
		return () => window.removeEventListener('afterprint', handleAfterPrint);
	});

	function toggleSelected(slipId: Id<'esl_communication_slips'>) {
		if (deselectedIds.has(slipId)) deselectedIds.delete(slipId);
		else deselectedIds.add(slipId);
	}

	function toggleAllVisible() {
		if (allVisibleSelected) {
			for (const slip of visibleQueueSlips) {
				deselectedIds.add(slip.slipId);
			}
		} else {
			for (const slip of visibleQueueSlips) {
				deselectedIds.delete(slip.slipId);
			}
		}
	}

	function handlePrintClick() {
		if (printValidation.isInvalid) return;
		if (printValidation.hasCaution) {
			showPrintWarning = true;
			return;
		}
		window.print();
	}

	function handlePrintAnyway() {
		showPrintWarning = false;
		window.print();
	}

	async function handleMarkSelectedPrinted() {
		if (mutating || selectedSlipIds.length === 0) return;
		onError(null);
		mutating = true;
		try {
			const count = selectedSlipIds.length;
			await client.mutation(api.esl.whiteSlips.setWhiteSlipPrintStatus, {
				slipIds: selectedSlipIds,
				action: 'mark_printed'
			});
			for (const id of selectedSlipIds) {
				deselectedIds.delete(id);
			}
			showAfterPrintPrompt = false;
			onStatus(`Marked ${count} white ${count === 1 ? 'slip' : 'slips'} as printed.`);
		} catch (error) {
			onError(error instanceof Error ? error.message : 'Could not mark white slips as printed.');
		} finally {
			mutating = false;
		}
	}

	async function handleBulkDeleteConfirm() {
		if (mutating || selectedSlipIds.length === 0) return;
		onError(null);
		mutating = true;
		try {
			const ids = [...selectedSlipIds];
			const result = await client.mutation(api.esl.whiteSlips.bulkDeleteWhiteSlips, {
				slipIds: ids
			});
			for (const id of ids) {
				deselectedIds.delete(id);
			}
			showBulkDeleteConfirm = false;
			onStatus(
				`Deleted ${result.deletedCount} white ${result.deletedCount === 1 ? 'slip' : 'slips'}.`
			);
		} catch (error) {
			onError(error instanceof Error ? error.message : 'Could not delete selected white slips.');
		} finally {
			mutating = false;
		}
	}

	async function handleRequeueSlip(slipId: Id<'esl_communication_slips'>) {
		if (mutating) return;
		onError(null);
		mutating = true;
		try {
			await client.mutation(api.esl.whiteSlips.setWhiteSlipPrintStatus, {
				slipIds: [slipId],
				action: 'queue'
			});
			deselectedIds.delete(slipId);
			onStatus('Re-queued white slip for printing.');
		} catch (error) {
			onError(error instanceof Error ? error.message : 'Could not re-queue white slip.');
		} finally {
			mutating = false;
		}
	}

	async function handleDeleteSlip(slipId: Id<'esl_communication_slips'>) {
		if (mutating) return;
		onError(null);
		mutating = true;
		try {
			await client.mutation(api.esl.whiteSlips.deleteWhiteSlip, { slipId });
			deselectedIds.delete(slipId);
			onStatus('Deleted white slip.');
		} catch (error) {
			onError(error instanceof Error ? error.message : 'Could not delete white slip.');
		} finally {
			mutating = false;
		}
	}

	function describeDates(slip: PrintableWhiteSlip): string {
		const parts: string[] = [];
		if (slip.assignedDate) parts.push(`Assigned: ${slip.assignedDate}`);
		if (slip.dueDate) parts.push(`Due: ${slip.dueDate}`);
		if (slip.lateDate) parts.push(`Make up: ${slip.lateDate}`);
		return parts.join(' · ');
	}
</script>

<div
	class="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_182mm] print:block print:w-[182mm] print:gap-0"
	data-testid="white-slips.layout"
>
	<!-- Left column: Queue, Signature, Recent Slips -->
	<div
		class="flex min-w-0 flex-col gap-4 xl:sticky xl:top-16 xl:max-h-[calc(100dvh-5rem)] xl:overflow-y-auto xl:pr-1 print:hidden"
	>
		{#if showAfterPrintPrompt && selectedSlipIds.length > 0}
			<div
				data-testid="white-slips.after-print-banner"
				class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-400 bg-amber-50 px-4 py-2.5 text-sm text-amber-950 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100"
			>
				<span>
					Finished printing? Clear the {selectedSlipIds.length} printed white
					{selectedSlipIds.length === 1 ? 'slip' : 'slips'} from your queue so they aren't printed twice.
				</span>
				<div class="flex items-center gap-2">
					<Button size="sm" disabled={mutating} onclick={() => void handleMarkSelectedPrinted()}>
						<CheckCheck class="size-3.5" />
						Mark as printed
					</Button>
					<Button
						variant="outline"
						size="sm"
						onclick={() => {
							showAfterPrintPrompt = false;
						}}
					>
						Keep in queue
					</Button>
				</div>
			</div>
		{/if}

		{#if loading}
			<p class="text-muted-foreground text-sm">Loading white slips queue…</p>
		{:else}
			<section
				class="border-border bg-card flex flex-col gap-3 rounded-lg border p-4"
				data-testid="white-slips.queue"
			>
				<div class="flex flex-wrap items-center justify-between gap-2">
					<div class="flex flex-wrap items-center gap-2">
						<label class="flex cursor-pointer items-center gap-2">
							<input
								type="checkbox"
								data-testid="white-slips.master-checkbox"
								aria-label="Select all queued white slips"
								class="size-4 cursor-pointer"
								checked={allVisibleSelected}
								indeterminate={someVisibleSelected && !allVisibleSelected}
								disabled={visibleQueueSlips.length === 0}
								onchange={toggleAllVisible}
							/>
							<h2 class="text-sm font-semibold">Print Queue</h2>
						</label>
						<Badge variant="secondary">{selectedSlips.length} selected</Badge>
						{#if sheetCount > 0}
							<span class="text-muted-foreground text-xs" data-testid="white-slips.sheet-summary">
								{sheetCount} JIS B5 {sheetCount === 1 ? 'sheet' : 'sheets'} (3/sheet)
								{#if openSlotsOnLastSheet > 0}
									· {openSlotsOnLastSheet} open {openSlotsOnLastSheet === 1 ? 'slot' : 'slots'} on last
									sheet
								{/if}
							</span>
						{/if}
					</div>
				</div>

				<div class="flex flex-wrap items-center gap-2">
					<Button
						variant="outline"
						size="sm"
						disabled={mutating || selectedSlipIds.length === 0}
						data-testid="white-slips.bulk-edit-btn"
						onclick={() => {
							showBulkEdit = true;
						}}
					>
						<Pencil class="size-3.5" />
						Bulk Edit ({selectedSlips.length})
					</Button>
					<Button
						variant="outline"
						size="sm"
						disabled={mutating || selectedSlipIds.length === 0}
						data-testid="white-slips.bulk-delete-btn"
						onclick={() => {
							showBulkDeleteConfirm = true;
						}}
					>
						<Trash2 class="size-3.5" />
						Delete Selected ({selectedSlips.length})
					</Button>
					<Button
						variant="outline"
						size="sm"
						disabled={mutating || selectedSlipIds.length === 0}
						data-testid="white-slips.mark-printed-btn"
						onclick={() => void handleMarkSelectedPrinted()}
					>
						<CheckCheck class="size-3.5" />
						Mark Selected Printed
					</Button>
					<Button
						size="sm"
						disabled={printValidation.isInvalid}
						data-testid="white-slips.print-btn"
						onclick={handlePrintClick}
					>
						<Printer class="size-3.5" />
						Print B5 Slips ({selectedSlips.length})
					</Button>
				</div>

				{#if printValidation.hasCaution && selectedSlips.length > 0}
					<p
						class="flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-300"
						data-testid="white-slips.caution-summary"
					>
						<AlertTriangle class="size-3.5 shrink-0" />
						Missing/caution: {printValidation.missingItems.join(', ')}. Printing will confirm before
						opening the print dialog.
					</p>
				{/if}

				{#if classesWithQueuedCounts.length > 1}
					<div class="flex flex-wrap gap-1.5" role="group" aria-label="Filter white slips by class">
						<button
							type="button"
							class={[
								'rounded-full border px-2.5 py-0.5 text-xs transition-colors',
								selectedClassFilter === 'all'
									? 'border-emerald-600 bg-emerald-600 font-medium text-white'
									: 'border-border bg-background hover:bg-muted'
							]}
							onclick={() => onSelectClassFilter('all')}
						>
							All Classes ({queuedSlips.length})
						</button>
						{#each classesWithQueuedCounts as item (item._id)}
							<button
								type="button"
								class={[
									'rounded-full border px-2.5 py-0.5 text-xs transition-colors',
									selectedClassFilter === item._id
										? 'border-emerald-600 bg-emerald-600 font-medium text-white'
										: 'border-border bg-background hover:bg-muted'
								]}
								onclick={() => onSelectClassFilter(item._id)}
							>
								{item.name} ({item.count})
							</button>
						{/each}
					</div>
				{/if}

				{#if visibleQueueSlips.length === 0}
					<p class="text-muted-foreground rounded-md border border-dashed p-6 text-center text-xs">
						No white slips are currently queued. Create slips from a class's Private → Grades or
						White Slips tab, or click <strong>New White Slips</strong> above.
					</p>
				{:else}
					<ul class="divide-border divide-y rounded-md border">
						{#each visibleQueueSlips as slip (slip.slipId)}
							{const checked = $derived(!deselectedIds.has(slip.slipId))}
							{const status = $derived(WHITE_SLIP_STATUSES[slip.statusCode])}
							{const datesText = $derived(describeDates(slip))}
							<li
								data-testid={`white-slips.queue-item.${slip.slipId}`}
								class="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs"
							>
								<label class="flex min-w-0 flex-1 cursor-pointer items-start gap-2.5">
									<input
										type="checkbox"
										{checked}
										class="mt-0.5 size-4 shrink-0"
										onchange={() => toggleSelected(slip.slipId)}
									/>
									<div class="min-w-0 space-y-0.5">
										<div class="flex flex-wrap items-center gap-1.5">
											<span class="font-semibold">
												{slip.chineseName}
												{#if slip.englishName}
													/ {slip.englishName}
												{/if}
											</span>
											<span class="text-muted-foreground tabular-nums">
												({slip.schoolStudentId})
											</span>
											<Badge variant="outline" class="text-[10px]">
												{slip.homeroom ? `${slip.homeroom} · ` : ''}{slip.className}
											</Badge>
										</div>
										<p class="font-medium">
											{slip.assignmentEn}{#if slip.assignmentZh && slip.assignmentZh !== slip.assignmentEn}
												({slip.assignmentZh}){/if}
											— {status.en} ({status.zh})
										</p>
										{#if datesText}
											<p class="text-muted-foreground tabular-nums">{datesText}</p>
										{/if}
									</div>
								</label>

								<div class="flex shrink-0 items-center gap-1">
									<Button
										variant="outline"
										size="sm"
										disabled={mutating}
										data-testid={`white-slips.edit.${slip.slipId}`}
										onclick={() => {
											editingSlip = slip;
										}}
									>
										<Pencil class="size-3.5" />
										Edit
									</Button>
									<Button
										variant="ghost"
										size="sm"
										disabled={mutating}
										aria-label={`Delete white slip for ${slip.chineseName}`}
										data-testid={`white-slips.delete.${slip.slipId}`}
										onclick={() => void handleDeleteSlip(slip.slipId)}
									>
										<Trash2 class="size-3.5" />
									</Button>
								</div>
							</li>
						{/each}
					</ul>
				{/if}
			</section>
		{/if}

		{#if signatureCard}
			{@render signatureCard()}
		{/if}

		{#if !loading}
			<!-- Recent Printed Slips / Reprint -->
			<section class="border-border bg-card rounded-lg border" data-testid="white-slips.recent">
				<button
					type="button"
					class="flex w-full items-center justify-between px-4 py-3 text-left text-sm font-semibold"
					aria-expanded={showRecent}
					data-testid="white-slips.recent-toggle"
					onclick={() => {
						showRecent = !showRecent;
					}}
				>
					<span>Recent Slips / Reprint ({recentSlips.length})</span>
					{#if showRecent}
						<ChevronUp class="size-4" />
					{:else}
						<ChevronDown class="size-4" />
					{/if}
				</button>

				{#if showRecent}
					<div class="border-border border-t p-3">
						{#if recentSlips.length === 0}
							<p class="text-muted-foreground p-3 text-center text-xs">
								No printed white slips yet this semester.
							</p>
						{:else}
							<ul class="divide-border divide-y">
								{#each recentSlips as item (item.slipId)}
									{const status = $derived(WHITE_SLIP_STATUSES[item.statusCode])}
									<li class="flex flex-wrap items-center justify-between gap-2 px-2 py-2 text-xs">
										<div class="min-w-0 space-y-0.5">
											<div class="flex flex-wrap items-center gap-1.5">
												<span class="font-medium">
													{item.chineseName}
													{#if item.englishName}
														/ {item.englishName}
													{/if}
												</span>
												<span class="text-muted-foreground tabular-nums">
													({item.schoolStudentId})
												</span>
												<Badge variant="outline" class="text-[10px]">{item.className}</Badge>
											</div>
											<p class="text-muted-foreground">
												{item.assignmentEn} — {status.en}
												{#if item.dueDate}
													· Due {item.dueDate}
												{/if}
											</p>
										</div>
										<div class="flex shrink-0 items-center gap-1.5">
											<Button
												variant="outline"
												size="sm"
												disabled={mutating}
												data-testid={`white-slips.requeue.${item.slipId}`}
												onclick={() => void handleRequeueSlip(item.slipId)}
											>
												<RotateCcw class="size-3.5" />
												Re-queue
											</Button>
											<Button
												variant="ghost"
												size="sm"
												disabled={mutating}
												aria-label={`Edit white slip for ${item.chineseName}`}
												onclick={() => {
													editingSlip = item;
												}}
											>
												<Pencil class="size-3.5" />
											</Button>
											<Button
												variant="ghost"
												size="sm"
												disabled={mutating}
												aria-label={`Delete white slip for ${item.chineseName}`}
												onclick={() => void handleDeleteSlip(item.slipId)}
											>
												<Trash2 class="size-3.5" />
											</Button>
										</div>
									</li>
								{/each}
							</ul>
						{/if}
					</div>
				{/if}
			</section>
		{/if}
	</div>

	<!-- Right column: Live JIS B5 Sheet Preview (printed output) -->
	<div class="overflow-x-auto pb-4 print:m-0 print:w-[182mm] print:overflow-visible print:p-0">
		<WhiteSlipSheetPreview slips={selectedSlips} {signatureSrc} />
	</div>
</div>

{#if showPrintWarning}
	<div
		role="dialog"
		aria-modal="true"
		aria-labelledby="white-slips-print-warning-title"
		data-testid="white-slips.print-warning-dialog"
		class="fixed inset-0 z-3000 flex items-center justify-center bg-black/60 p-4 print:hidden"
	>
		<div
			class="bg-card text-foreground border-border w-full max-w-md rounded-xl border p-5 shadow-2xl"
		>
			<div class="flex items-center gap-2 text-amber-700 dark:text-amber-300">
				<AlertTriangle class="size-5 shrink-0" />
				<h3 id="white-slips-print-warning-title" class="text-base font-bold">
					Missing Information
				</h3>
			</div>
			<p class="text-muted-foreground mt-2 text-sm">
				Some information is missing or possibly incorrect. You can still print, though the slips may
				be incomplete:
			</p>
			<ul class="bg-muted/60 mt-3 list-inside list-disc space-y-1 rounded-lg p-3 text-sm">
				{#each printValidation.missingItems as item (item)}
					<li>{item}</li>
				{/each}
			</ul>
			<p class="text-muted-foreground mt-2 text-xs">
				Tip: Print on JIS B5 (182mm × 257mm) at 100% scale.
			</p>
			<div class="mt-4 flex justify-end gap-2">
				<Button
					variant="outline"
					size="sm"
					onclick={() => {
						showPrintWarning = false;
					}}
				>
					Cancel
				</Button>
				<Button size="sm" data-testid="white-slips.print-anyway-btn" onclick={handlePrintAnyway}>
					Print Anyway
				</Button>
			</div>
		</div>
	</div>
{/if}

{#if showBulkEdit && selectedSlips.length > 0}
	<BulkEditWhiteSlipsDialog
		slips={selectedSlips}
		classOption={singleSelectedClassOption}
		onClose={() => {
			showBulkEdit = false;
		}}
		onSaved={(updatedCount) => {
			onStatus(`Updated ${updatedCount} white ${updatedCount === 1 ? 'slip' : 'slips'}.`);
		}}
	/>
{/if}

{#if showBulkDeleteConfirm && selectedSlips.length > 0}
	<div
		role="dialog"
		aria-modal="true"
		aria-labelledby="white-slips-bulk-delete-title"
		data-testid="white-slips.bulk-delete-dialog"
		class="fixed inset-0 z-3000 flex items-center justify-center bg-black/60 p-4 print:hidden"
	>
		<div
			class="bg-card text-foreground border-border w-full max-w-md rounded-xl border p-5 shadow-2xl"
		>
			<h3 id="white-slips-bulk-delete-title" class="text-base font-bold">
				Delete {selectedSlips.length} White {selectedSlips.length === 1 ? 'Slip' : 'Slips'}?
			</h3>
			<p class="text-muted-foreground mt-2 text-sm">
				This permanently removes the selected queued white slips from Convex. This cannot be undone.
			</p>
			<div class="mt-4 flex justify-end gap-2">
				<Button
					variant="outline"
					size="sm"
					disabled={mutating}
					onclick={() => {
						showBulkDeleteConfirm = false;
					}}
				>
					Cancel
				</Button>
				<Button
					variant="destructive"
					size="sm"
					disabled={mutating}
					data-testid="white-slips.bulk-delete-confirm"
					onclick={() => void handleBulkDeleteConfirm()}
				>
					{mutating
						? 'Deleting…'
						: `Delete ${selectedSlips.length} ${selectedSlips.length === 1 ? 'Slip' : 'Slips'}`}
				</Button>
			</div>
		</div>
	</div>
{/if}

{#if editingSlip}
	<EditWhiteSlipDialog
		slip={editingSlip}
		onClose={() => {
			editingSlip = null;
		}}
		onSaved={() => {
			onStatus('Updated white slip.');
		}}
	/>
{/if}
