<script lang="ts">
	import { AlertCircle, Check, Pencil, Plus, Printer, RotateCcw, Trash2 } from '@lucide/svelte';
	import { useConvexClient } from 'convex-svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { api } from '$convex/_generated/api';
	import type { Id } from '$convex/_generated/dataModel';
	import { deriveHomeroom, type EslClassType } from '$convex/shared/esl_cohorts';
	import type { ScheduleEventInput } from '$convex/shared/esl_schedule_join';
	import type { EslDay } from '$convex/shared/esl_timetable';
	import type { ScheduledClassSlot } from '$convex/shared/esl_violations';
	import {
		WHITE_SLIP_STATUSES,
		extractWhiteSlipReminderOptions
	} from '$convex/shared/esl_white_slips';
	import BulkEditWhiteSlipsDialog from '$lib/components/esl/slips/BulkEditWhiteSlipsDialog.svelte';
	import CreateWhiteSlipsDialog from '$lib/components/esl/slips/CreateWhiteSlipsDialog.svelte';
	import EditWhiteSlipDialog from '$lib/components/esl/slips/EditWhiteSlipDialog.svelte';
	import type {
		ExistingWhiteSlipRef,
		PrintableWhiteSlip,
		WhiteSlipClassOption
	} from '$lib/components/esl/slips/types';
	import { studentDisplayName, type SeatingStudent } from '$lib/components/esl/seating/types';
	import { Badge } from '$lib/components/ui/badge';
	import { Button } from '$lib/components/ui/button';
	import { useEslQuery } from '$lib/esl/auth.svelte';
	import {
		hasActiveStudentFilter,
		matchesStudentMultiFilter
	} from '$lib/esl/private-workspace-search';

	interface Props {
		classId: Id<'esl_classes'>;
		className?: string;
		classType?: EslClassType;
		cohortGrade?: number;
		meetings?: readonly { day: EslDay; period: number }[];
		scheduledSlots?: readonly ScheduledClassSlot[];
		semesterEvents?: readonly ScheduleEventInput[];
		teacherName?: string;
		semesterId: Id<'esl_semesters'> | null;
		todayDate: string;
		orderedStudents: readonly SeatingStudent[];
		searchQuery: string;
		labelByStudentId: ReadonlyMap<Id<'esl_students'>, string>;
		canEdit: boolean;
	}

	let {
		classId,
		className = 'Class',
		classType = 'Comm',
		cohortGrade = 7,
		meetings = [],
		scheduledSlots = [],
		semesterEvents = [],
		teacherName = '',
		semesterId,
		todayDate,
		orderedStudents,
		searchQuery,
		labelByStudentId,
		canEdit
	}: Props = $props();

	const client = useConvexClient();

	const slipsQuery = useEslQuery(api.esl.whiteSlips.listClassWhiteSlips, () =>
		semesterId ? { classId, semesterId } : 'skip'
	);

	let showCreateDialog = $state(false);
	let showBulkEdit = $state(false);
	let showBulkDeleteConfirm = $state(false);
	let editingSlip = $state<PrintableWhiteSlip | null>(null);
	let mutatingId = $state<Id<'esl_communication_slips'> | null>(null);
	let bulkMutating = $state(false);
	let statusMessage = $state<string | null>(null);
	let errorMessage = $state<string | null>(null);

	const selectedSlipIds = new SvelteSet<Id<'esl_communication_slips'>>();

	const allSlips = $derived<PrintableWhiteSlip[]>(slipsQuery.data?.slips ?? []);
	const gradeBlocks = $derived(slipsQuery.data?.gradeBlocks ?? []);
	const queuedCount = $derived(allSlips.filter((slip) => slip.printStatus === 'queued').length);

	const filteredSlips = $derived.by(() => {
		if (!hasActiveStudentFilter(searchQuery)) return allSlips;
		const studentById = new Map(orderedStudents.map((s) => [s._id, s]));
		return allSlips.filter((slip) => {
			const student = studentById.get(slip.studentId);
			return matchesStudentMultiFilter(searchQuery, [
				student ? studentDisplayName(student, labelByStudentId) : slip.chineseName,
				slip.englishName,
				slip.chineseName,
				slip.schoolStudentId,
				slip.assignmentEn,
				slip.assignmentZh
			]);
		});
	});

	const reminderOptions = $derived(
		extractWhiteSlipReminderOptions(semesterEvents, classType, cohortGrade)
	);

	const dialogClassOption = $derived<WhiteSlipClassOption>({
		_id: classId,
		name: className,
		type: classType,
		grade: cohortGrade,
		semesterId,
		teacherName,
		meetings,
		scheduledSlots,
		reminderOptions,
		gradeBlocks,
		students: orderedStudents.map((student) => ({
			_id: student._id,
			chineseName: student.chineseName,
			...(student.englishName ? { englishName: student.englishName } : {}),
			schoolStudentId: student.schoolStudentId,
			homeroom: student.chineseClass ? deriveHomeroom(cohortGrade, student.chineseClass) : null
		}))
	});

	const existingRefs = $derived<ExistingWhiteSlipRef[]>(
		allSlips.map((slip) => ({
			classId: slip.classId,
			studentId: slip.studentId,
			assignmentCode: slip.assignmentCode,
			assignmentEn: slip.assignmentEn,
			dueDate: slip.dueDate
		}))
	);

	async function handlePrintStatus(
		slipId: Id<'esl_communication_slips'>,
		action: 'mark_printed' | 'queue'
	) {
		if (!canEdit || mutatingId) return;
		errorMessage = null;
		mutatingId = slipId;
		try {
			await client.mutation(api.esl.whiteSlips.setWhiteSlipPrintStatus, {
				slipIds: [slipId],
				action
			});
			statusMessage =
				action === 'queue' ? 'White slip re-queued for printing.' : 'White slip marked as printed.';
		} catch (error) {
			errorMessage = error instanceof Error ? error.message : 'Could not update print status.';
		} finally {
			mutatingId = null;
		}
	}

	const visibleQueuedSlips = $derived(
		filteredSlips.filter((slip) => slip.printStatus === 'queued')
	);
	const visibleSelectedSlips = $derived(
		filteredSlips.filter((slip) => selectedSlipIds.has(slip.slipId))
	);
	const allVisibleSelected = $derived(
		filteredSlips.length > 0 && visibleSelectedSlips.length === filteredSlips.length
	);
	const someVisibleSelected = $derived(visibleSelectedSlips.length > 0);

	function toggleSlipSelected(slipId: Id<'esl_communication_slips'>) {
		if (selectedSlipIds.has(slipId)) selectedSlipIds.delete(slipId);
		else selectedSlipIds.add(slipId);
	}

	function toggleAllVisible() {
		if (allVisibleSelected) {
			for (const slip of filteredSlips) {
				selectedSlipIds.delete(slip.slipId);
			}
		} else {
			for (const slip of filteredSlips) {
				selectedSlipIds.add(slip.slipId);
			}
		}
	}

	function selectQueuedVisible() {
		selectedSlipIds.clear();
		for (const slip of visibleQueuedSlips) {
			selectedSlipIds.add(slip.slipId);
		}
	}

	function clearSelected() {
		selectedSlipIds.clear();
	}

	async function handleBulkDeleteConfirm() {
		if (!canEdit || bulkMutating || visibleSelectedSlips.length === 0) return;
		errorMessage = null;
		bulkMutating = true;
		try {
			const ids = visibleSelectedSlips.map((slip) => slip.slipId);
			const result = await client.mutation(api.esl.whiteSlips.bulkDeleteWhiteSlips, {
				slipIds: ids
			});
			for (const id of ids) {
				selectedSlipIds.delete(id);
			}
			showBulkDeleteConfirm = false;
			statusMessage = `Deleted ${result.deletedCount} white ${result.deletedCount === 1 ? 'slip' : 'slips'}.`;
		} catch (error) {
			errorMessage =
				error instanceof Error ? error.message : 'Could not delete selected white slips.';
		} finally {
			bulkMutating = false;
		}
	}

	async function handleDelete(slipId: Id<'esl_communication_slips'>) {
		if (!canEdit || mutatingId) return;
		errorMessage = null;
		mutatingId = slipId;
		try {
			await client.mutation(api.esl.whiteSlips.deleteWhiteSlip, { slipId });
			selectedSlipIds.delete(slipId);
			statusMessage = 'Deleted white slip.';
		} catch (error) {
			errorMessage = error instanceof Error ? error.message : 'Could not delete white slip.';
		} finally {
			mutatingId = null;
		}
	}

	function formatDatesLine(slip: PrintableWhiteSlip): string {
		const parts: string[] = [];
		if (slip.assignedDate) parts.push(`Assigned ${slip.assignedDate}`);
		if (slip.dueDate) parts.push(`Due ${slip.dueDate}`);
		if (slip.lateDate) parts.push(`Make up ${slip.lateDate}`);
		return parts.join(' · ') || '—';
	}
</script>

<div class="flex flex-col gap-4" data-testid="private-white-slips.root">
	{#if !semesterId}
		<div
			class="border-border bg-card text-muted-foreground rounded-lg border border-dashed p-10 text-center text-sm"
		>
			No semester is available yet for this class, so white slips cannot be loaded.
		</div>
	{:else}
		{#if errorMessage}
			<div
				role="alert"
				class="border-destructive/40 bg-destructive/10 text-destructive flex items-start justify-between gap-2 rounded-lg border px-3.5 py-2.5 text-sm"
			>
				<div class="flex items-start gap-2">
					<AlertCircle class="mt-0.5 size-4 shrink-0" />
					<span>{errorMessage}</span>
				</div>
				<button
					type="button"
					class="text-xs font-medium underline underline-offset-2"
					onclick={() => {
						errorMessage = null;
					}}
				>
					Dismiss
				</button>
			</div>
		{/if}

		{#if statusMessage}
			<div
				role="status"
				class="flex items-center justify-between gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-100"
			>
				<div class="flex items-center gap-2">
					<Check class="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
					<span>{statusMessage}</span>
				</div>
				<button
					type="button"
					class="font-medium underline underline-offset-2"
					onclick={() => {
						statusMessage = null;
					}}
				>
					Dismiss
				</button>
			</div>
		{/if}

		<div class="flex flex-wrap items-center justify-between gap-3">
			<div class="flex flex-wrap items-center gap-2">
				<Button
					size="sm"
					disabled={!canEdit || orderedStudents.length === 0}
					data-testid="private-white-slips.new-btn"
					onclick={() => {
						showCreateDialog = true;
					}}
				>
					<Plus class="size-3.5" />
					New White Slips
				</Button>
				<a
					href="/esl/slips?tab=white"
					data-testid="private-white-slips.print-slips-link"
					class="border-border bg-background hover:bg-muted inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-xs font-medium transition-colors"
				>
					<Printer class="size-3.5" />
					<span>Print Slips</span>
					{#if queuedCount > 0}
						<Badge variant="secondary" class="ml-0.5 text-[10px]">
							{queuedCount} queued
						</Badge>
					{/if}
				</a>
				{#if canEdit && visibleQueuedSlips.length > 0}
					<Button
						variant="outline"
						size="sm"
						data-testid="private-white-slips.select-queued-btn"
						onclick={selectQueuedVisible}
					>
						Select Queued ({visibleQueuedSlips.length})
					</Button>
				{/if}
			</div>

			{#if canEdit && visibleSelectedSlips.length > 0}
				<div class="flex flex-wrap items-center gap-2">
					<Button
						variant="outline"
						size="sm"
						disabled={bulkMutating}
						data-testid="private-white-slips.bulk-edit-btn"
						onclick={() => {
							showBulkEdit = true;
						}}
					>
						<Pencil class="size-3.5" />
						Bulk Edit ({visibleSelectedSlips.length})
					</Button>
					<Button
						variant="outline"
						size="sm"
						disabled={bulkMutating}
						data-testid="private-white-slips.bulk-delete-btn"
						onclick={() => {
							showBulkDeleteConfirm = true;
						}}
					>
						<Trash2 class="size-3.5" />
						Delete Selected ({visibleSelectedSlips.length})
					</Button>
					<button
						type="button"
						class="text-muted-foreground hover:text-foreground text-xs hover:underline"
						onclick={clearSelected}
					>
						Clear
					</button>
				</div>
			{/if}
		</div>

		<section class="border-border bg-card overflow-hidden rounded-lg border">
			{#if slipsQuery.isLoading}
				<p class="text-muted-foreground p-6 text-center text-sm">Loading white slips…</p>
			{:else if filteredSlips.length === 0}
				<p
					class="text-muted-foreground p-8 text-center text-sm"
					data-testid="private-white-slips.empty"
				>
					{#if hasActiveStudentFilter(searchQuery)}
						No white slips match your search.
					{:else}
						No white slips recorded for this class this semester yet.
					{/if}
				</p>
			{:else}
				<div class="overflow-x-auto">
					<table class="w-full border-collapse text-xs">
						<thead class="bg-muted/60 text-left">
							<tr>
								<th class="w-10 px-3 py-2.5 text-center">
									<input
										type="checkbox"
										data-testid="private-white-slips.master-checkbox"
										aria-label="Select all visible white slips"
										class="size-4 cursor-pointer align-middle"
										checked={allVisibleSelected}
										indeterminate={someVisibleSelected && !allVisibleSelected}
										disabled={!canEdit || filteredSlips.length === 0}
										onchange={toggleAllVisible}
									/>
								</th>
								<th class="px-3 py-2.5 font-medium">Student</th>
								<th class="px-3 py-2.5 font-medium">Assignment</th>
								<th class="px-3 py-2.5 font-medium">Status</th>
								<th class="px-3 py-2.5 font-medium">Dates</th>
								<th class="px-3 py-2.5 font-medium">Print</th>
								<th class="px-3 py-2.5 text-right font-medium">Actions</th>
							</tr>
						</thead>
						<tbody class="divide-border divide-y">
							{#each filteredSlips as slip (slip.slipId)}
								{const status = $derived(WHITE_SLIP_STATUSES[slip.statusCode])}
								{const busy = $derived(mutatingId === slip.slipId)}
								{const selected = $derived(selectedSlipIds.has(slip.slipId))}
								<tr
									data-testid={`private-white-slips.row.${slip.slipId}`}
									class={selected ? 'bg-emerald-50/50 dark:bg-emerald-950/20' : ''}
								>
									<td class="px-3 py-2.5 text-center">
										<input
											type="checkbox"
											checked={selected}
											disabled={!canEdit}
											aria-label={`Select white slip for ${slip.chineseName}`}
											data-testid={`private-white-slips.select.${slip.slipId}`}
											class="size-4 cursor-pointer align-middle"
											onchange={() => toggleSlipSelected(slip.slipId)}
										/>
									</td>
									<td class="px-3 py-2.5">
										<div class="font-medium">
											{slip.chineseName}
											{#if slip.englishName}
												/ {slip.englishName}
											{/if}
										</div>
										<div class="text-muted-foreground tabular-nums">
											{slip.schoolStudentId}{slip.homeroom ? ` · ${slip.homeroom}` : ''}
										</div>
									</td>
									<td class="px-3 py-2.5 font-medium">
										{slip.assignmentEn}
										{#if slip.assignmentZh && slip.assignmentZh !== slip.assignmentEn}
											<div class="text-muted-foreground font-normal">{slip.assignmentZh}</div>
										{/if}
									</td>
									<td class="px-3 py-2.5">
										<div>{status.en}</div>
										<div class="text-muted-foreground">{status.zh}</div>
									</td>
									<td class="text-muted-foreground px-3 py-2.5 tabular-nums">
										{formatDatesLine(slip)}
									</td>
									<td class="px-3 py-2.5">
										{#if slip.printStatus === 'queued'}
											<Badge variant="secondary" class="text-[10px]">Queued</Badge>
										{:else}
											<Badge variant="outline" class="text-[10px]">Printed</Badge>
										{/if}
									</td>
									<td class="px-3 py-2.5 text-right">
										<div class="inline-flex items-center justify-end gap-1">
											{#if slip.printStatus === 'queued'}
												<Button
													variant="outline"
													size="sm"
													disabled={!canEdit || busy}
													data-testid={`private-white-slips.mark-printed.${slip.slipId}`}
													onclick={() => void handlePrintStatus(slip.slipId, 'mark_printed')}
												>
													Mark Printed
												</Button>
											{:else}
												<Button
													variant="outline"
													size="sm"
													disabled={!canEdit || busy}
													data-testid={`private-white-slips.requeue.${slip.slipId}`}
													onclick={() => void handlePrintStatus(slip.slipId, 'queue')}
												>
													<RotateCcw class="size-3.5" />
													Re-queue
												</Button>
											{/if}
											<Button
												variant="ghost"
												size="sm"
												disabled={!canEdit || busy}
												aria-label={`Edit white slip for ${slip.chineseName}`}
												data-testid={`private-white-slips.edit.${slip.slipId}`}
												onclick={() => {
													editingSlip = slip;
												}}
											>
												<Pencil class="size-3.5" />
											</Button>
											<Button
												variant="ghost"
												size="sm"
												disabled={!canEdit || busy}
												aria-label={`Delete white slip for ${slip.chineseName}`}
												data-testid={`private-white-slips.delete.${slip.slipId}`}
												onclick={() => void handleDelete(slip.slipId)}
											>
												<Trash2 class="size-3.5" />
											</Button>
										</div>
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			{/if}
		</section>
	{/if}
</div>

{#if showCreateDialog && semesterId}
	<CreateWhiteSlipsDialog
		classes={[dialogClassOption]}
		initialClassId={classId}
		lockClass={true}
		{todayDate}
		existingSlips={existingRefs}
		onClose={() => {
			showCreateDialog = false;
		}}
		onCreated={({ createdCount }) => {
			statusMessage = `Queued ${createdCount} white ${createdCount === 1 ? 'slip' : 'slips'} for printing.`;
		}}
	/>
{/if}

{#if showBulkEdit && visibleSelectedSlips.length > 0}
	<BulkEditWhiteSlipsDialog
		slips={visibleSelectedSlips}
		classOption={dialogClassOption}
		onClose={() => {
			showBulkEdit = false;
		}}
		onSaved={(updatedCount) => {
			statusMessage = `Updated ${updatedCount} white ${updatedCount === 1 ? 'slip' : 'slips'}.`;
		}}
	/>
{/if}

{#if showBulkDeleteConfirm && visibleSelectedSlips.length > 0}
	<div
		role="dialog"
		aria-modal="true"
		aria-labelledby="private-white-slips-bulk-delete-title"
		data-testid="private-white-slips.bulk-delete-dialog"
		class="fixed inset-0 z-3000 flex items-center justify-center bg-black/60 p-4"
	>
		<div
			class="bg-card text-foreground border-border w-full max-w-md rounded-xl border p-5 shadow-2xl"
		>
			<h3 id="private-white-slips-bulk-delete-title" class="text-base font-bold">
				Delete {visibleSelectedSlips.length} White
				{visibleSelectedSlips.length === 1 ? 'Slip' : 'Slips'}?
			</h3>
			<p class="text-muted-foreground mt-2 text-sm">
				This permanently removes the selected white slips from Convex. This cannot be undone.
			</p>
			<div class="mt-4 flex justify-end gap-2">
				<Button
					variant="outline"
					size="sm"
					disabled={bulkMutating}
					onclick={() => {
						showBulkDeleteConfirm = false;
					}}
				>
					Cancel
				</Button>
				<Button
					variant="destructive"
					size="sm"
					disabled={bulkMutating}
					data-testid="private-white-slips.bulk-delete-confirm"
					onclick={() => void handleBulkDeleteConfirm()}
				>
					{bulkMutating
						? 'Deleting…'
						: `Delete ${visibleSelectedSlips.length} ${visibleSelectedSlips.length === 1 ? 'Slip' : 'Slips'}`}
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
			statusMessage = 'Updated white slip.';
		}}
	/>
{/if}
