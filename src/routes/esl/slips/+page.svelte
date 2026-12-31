<script lang="ts">
	import {
		AlertTriangle,
		CheckCheck,
		ChevronDown,
		ChevronUp,
		Plus,
		Printer,
		RotateCcw,
		Trash2,
		X
	} from '@lucide/svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { useConvexClient } from 'convex-svelte';
	import { SvelteMap, SvelteSet } from 'svelte/reactivity';
	import { api } from '$convex/_generated/api';
	import type { Id } from '$convex/_generated/dataModel';
	import {
		SLIPS_PER_B5_PAGE,
		formatSlipDate,
		formatSlipMissedDates,
		formatViolationReasonLabel,
		type CustomViolationReasonPreset
	} from '$convex/shared/esl_violations';
	import CreateViolationDialog from '$lib/components/esl/slips/CreateViolationDialog.svelte';
	import CreateWhiteSlipsDialog from '$lib/components/esl/slips/CreateWhiteSlipsDialog.svelte';
	import SignatureUploadCard from '$lib/components/esl/slips/SignatureUploadCard.svelte';
	import ViolationSlipSheetPreview from '$lib/components/esl/slips/ViolationSlipSheetPreview.svelte';
	import WhiteSlipsWorkspace from '$lib/components/esl/slips/WhiteSlipsWorkspace.svelte';
	import type {
		ExistingWhiteSlipRef,
		PrintableViolationSlip,
		PrintableWhiteSlip,
		SlipClassOption,
		WhiteSlipClassOption
	} from '$lib/components/esl/slips/types';
	import { Badge } from '$lib/components/ui/badge';
	import { Button } from '$lib/components/ui/button';
	import { useEslQuery } from '$lib/esl/auth.svelte';
	import { taipeiDate } from '$lib/esl/time';
	import {
		loadPrintOnlyDrafts,
		savePrintOnlyDrafts,
		type PrintOnlySlipDraft
	} from '$lib/esl/violation-print-drafts';
	import {
		clearCachedSignature,
		loadCachedSignature,
		saveCachedSignature
	} from '$lib/esl/violation-signature';

	type SlipsTab = 'violations' | 'white';

	const client = useConvexClient();
	const todayDate = taipeiDate(new Date());

	const activeTab = $derived<SlipsTab>(
		page.url.searchParams.get('tab') === 'white' ? 'white' : 'violations'
	);

	let scope = $state<'mine' | 'all'>('mine');
	let selectedClassFilter = $state<Id<'esl_classes'> | 'all'>('all');
	let whiteClassFilter = $state<Id<'esl_classes'> | 'all'>('all');
	let signatureSrc = $state<string | null>(null);
	let loadedSignatureForUser = $state<string | null>(null);
	let printOnlyDrafts = $state<PrintOnlySlipDraft[]>([]);
	let loadedDraftsForUser = $state<string | null>(null);

	const deselectedKeys = new SvelteSet<string>();
	let showCreateDialog = $state(false);
	let showCreateWhiteDialog = $state(false);
	let showRecent = $state(false);
	let showAfterPrintPrompt = $state(false);
	let statusMessage = $state<string | null>(null);
	let errorMessage = $state<string | null>(null);
	let mutating = $state(false);
	let customPresetsOverride = $state<CustomViolationReasonPreset[] | null>(null);

	const workspaceQuery = useEslQuery(api.esl.classroom.getViolationSlipsWorkspace, () => ({
		todayDate,
		scope
	}));
	const whiteWorkspaceQuery = useEslQuery(api.esl.whiteSlips.getWhiteSlipsWorkspace, () => ({
		todayDate,
		scope
	}));

	const workspace = $derived(workspaceQuery.data ?? null);
	const whiteWorkspace = $derived(whiteWorkspaceQuery.data ?? null);
	const viewerId = $derived(workspace?.viewerId ?? whiteWorkspace?.viewerId ?? null);
	const isEslAdmin = $derived(Boolean(workspace?.isEslAdmin || whiteWorkspace?.isEslAdmin));

	$effect(() => {
		if (!viewerId) return;
		if (loadedSignatureForUser !== viewerId) {
			signatureSrc = loadCachedSignature(viewerId);
			loadedSignatureForUser = viewerId;
		}
		if (loadedDraftsForUser !== viewerId) {
			printOnlyDrafts = loadPrintOnlyDrafts(viewerId);
			loadedDraftsForUser = viewerId;
		}
	});

	$effect(() => {
		const handleAfterPrint = () => {
			if (activeTab === 'violations' && selectedLedgerIds.length > 0) {
				showAfterPrintPrompt = true;
			}
		};
		window.addEventListener('afterprint', handleAfterPrint);
		return () => window.removeEventListener('afterprint', handleAfterPrint);
	});

	const customPresets = $derived(customPresetsOverride ?? workspace?.customViolationReasons ?? []);

	const classOptions = $derived<SlipClassOption[]>(
		(workspace?.classes ?? []).map((cls) => ({
			_id: cls._id,
			name: cls.name,
			semesterId: cls.semesterId,
			thresholdM: cls.thresholdM,
			thresholdW: cls.thresholdW,
			demeritPointCap: cls.demeritPointCap,
			teacherName: cls.teacherName,
			meetings: cls.meetings,
			scheduledSlots: cls.scheduledSlots,
			students: cls.students
		}))
	);

	const whiteClassOptions = $derived<WhiteSlipClassOption[]>(
		(whiteWorkspace?.classes ?? []).map((cls) => ({
			_id: cls._id,
			name: cls.name,
			type: cls.type,
			grade: cls.grade,
			semesterId: cls.semesterId,
			teacherName: cls.teacherName,
			meetings: cls.meetings,
			scheduledSlots: cls.scheduledSlots,
			reminderOptions: cls.reminderOptions,
			gradeBlocks: cls.gradeBlocks,
			students: cls.students
		}))
	);

	const whiteQueuedSlips = $derived<PrintableWhiteSlip[]>(whiteWorkspace?.queuedSlips ?? []);
	const whiteRecentSlips = $derived<PrintableWhiteSlip[]>(whiteWorkspace?.recentPrintedSlips ?? []);
	const existingWhiteSlipRefs = $derived<ExistingWhiteSlipRef[]>(
		[...whiteQueuedSlips, ...whiteRecentSlips].map((slip) => ({
			classId: slip.classId,
			studentId: slip.studentId,
			assignmentCode: slip.assignmentCode,
			assignmentEn: slip.assignmentEn,
			dueDate: slip.dueDate
		}))
	);

	const allQueueSlips = $derived.by((): PrintableViolationSlip[] => {
		const ledger: PrintableViolationSlip[] = (workspace?.queuedSlips ?? []).map((item) => ({
			source: 'ledger',
			key: `ledger:${item.demeritId}`,
			demeritId: item.demeritId,
			classId: item.classId,
			className: item.className,
			studentId: item.studentId,
			chineseName: item.chineseName,
			...(item.englishName ? { englishName: item.englishName } : {}),
			schoolStudentId: item.schoolStudentId,
			homeroom: item.homeroom,
			teacherName: item.teacherName,
			trigger: item.trigger,
			reasons: item.reasons,
			consumedDates: item.consumedDates,
			...(item.incidentDate ? { incidentDate: item.incidentDate } : {}),
			...(item.period !== undefined ? { period: item.period } : {}),
			...(item.note ? { note: item.note } : {}),
			timesRecorded: item.timesRecorded,
			pointCap: item.pointCap,
			issuedAt: item.issuedAt
		}));

		const drafts: PrintableViolationSlip[] = printOnlyDrafts.map((draft) => ({
			source: 'print_only',
			key: `draft:${draft.id}`,
			draftId: draft.id,
			classId: draft.classId,
			className: draft.className,
			studentId: draft.studentId,
			chineseName: draft.chineseName,
			...(draft.englishName ? { englishName: draft.englishName } : {}),
			schoolStudentId: draft.schoolStudentId,
			homeroom: draft.homeroom,
			teacherName: draft.teacherName,
			reasons: draft.reasons,
			incidentDate: draft.incidentDate,
			...(draft.period !== undefined ? { period: draft.period } : {}),
			...(draft.note ? { note: draft.note } : {}),
			timesRecorded: draft.timesRecorded,
			pointCap: draft.pointCap,
			createdAt: draft.createdAt
		}));

		return [...ledger, ...drafts];
	});

	const visibleQueueSlips = $derived(
		selectedClassFilter === 'all'
			? allQueueSlips
			: allQueueSlips.filter((slip) => slip.classId === selectedClassFilter)
	);

	const selectedSlips = $derived(visibleQueueSlips.filter((slip) => !deselectedKeys.has(slip.key)));

	const selectedLedgerIds = $derived(
		selectedSlips
			.filter((slip): slip is Extract<PrintableViolationSlip, { source: 'ledger' }> => {
				return slip.source === 'ledger';
			})
			.map((slip) => slip.demeritId)
	);

	const sheetCount = $derived(
		selectedSlips.length === 0 ? 0 : Math.ceil(selectedSlips.length / SLIPS_PER_B5_PAGE)
	);
	const openSlotsOnLastSheet = $derived(
		selectedSlips.length === 0
			? 0
			: (SLIPS_PER_B5_PAGE - (selectedSlips.length % SLIPS_PER_B5_PAGE)) % SLIPS_PER_B5_PAGE
	);

	const classesWithQueuedCounts = $derived.by(() => {
		const counts = new SvelteMap<string, number>();
		for (const slip of allQueueSlips) {
			counts.set(slip.classId, (counts.get(slip.classId) ?? 0) + 1);
		}
		return classOptions
			.map((cls) => ({ _id: cls._id, name: cls.name, count: counts.get(cls._id) ?? 0 }))
			.filter((entry) => entry.count > 0);
	});

	const recentSlips = $derived(
		selectedClassFilter === 'all'
			? (workspace?.recentPrintedSlips ?? [])
			: (workspace?.recentPrintedSlips ?? []).filter((item) => item.classId === selectedClassFilter)
	);

	function switchTab(nextTab: SlipsTab) {
		if (nextTab === activeTab) return;
		errorMessage = null;
		statusMessage = null;
		const url = new URL(page.url);
		url.searchParams.set('tab', nextTab);
		void goto(`${url.pathname}${url.search}`, {
			replaceState: true,
			noScroll: true,
			keepFocus: true
		});
	}

	function handleSignatureChange(dataUrl: string | null) {
		if (!viewerId) return;
		errorMessage = null;
		if (dataUrl === null) {
			clearCachedSignature(viewerId);
			signatureSrc = null;
			statusMessage = 'Signature removed from this browser.';
			return;
		}
		const saved = saveCachedSignature(viewerId, dataUrl);
		if (!saved.ok) {
			errorMessage = saved.error;
			return;
		}
		signatureSrc = dataUrl;
		statusMessage = 'Signature saved in this browser and applied to all slips.';
	}

	function toggleSlipSelected(key: string) {
		if (deselectedKeys.has(key)) deselectedKeys.delete(key);
		else deselectedKeys.add(key);
	}

	function selectAllVisible() {
		for (const slip of visibleQueueSlips) {
			deselectedKeys.delete(slip.key);
		}
	}

	function deselectAllVisible() {
		for (const slip of visibleQueueSlips) {
			deselectedKeys.add(slip.key);
		}
	}

	function updateDraftCount(draftId: string, raw: string, pointCap: number) {
		if (!viewerId) return;
		const parsed = Number.parseInt(raw, 10);
		if (!Number.isInteger(parsed)) return;
		const clamped = Math.min(pointCap, Math.max(1, parsed));
		const next = printOnlyDrafts.map((d) =>
			d.id === draftId ? { ...d, timesRecorded: clamped } : d
		);
		printOnlyDrafts = next;
		savePrintOnlyDrafts(viewerId, next);
	}

	function removeDraft(draftId: string) {
		if (!viewerId) return;
		const next = printOnlyDrafts.filter((d) => d.id !== draftId);
		printOnlyDrafts = next;
		savePrintOnlyDrafts(viewerId, next);
		deselectedKeys.delete(`draft:${draftId}`);
	}

	async function handleDismissLedgerSlip(demeritId: Id<'esl_demerits'>) {
		if (mutating) return;
		errorMessage = null;
		mutating = true;
		try {
			await client.mutation(api.esl.classroom.setViolationPrintStatus, {
				demeritIds: [demeritId],
				action: 'dismiss'
			});
			deselectedKeys.delete(`ledger:${demeritId}`);
			statusMessage = 'Removed slip from print queue (record kept in Violation Ledger).';
		} catch (error) {
			errorMessage = error instanceof Error ? error.message : 'Could not update print queue.';
		} finally {
			mutating = false;
		}
	}

	async function handleMarkSelectedPrinted() {
		if (mutating || selectedLedgerIds.length === 0) return;
		errorMessage = null;
		mutating = true;
		try {
			const count = selectedLedgerIds.length;
			await client.mutation(api.esl.classroom.setViolationPrintStatus, {
				demeritIds: selectedLedgerIds,
				action: 'mark_printed'
			});
			for (const id of selectedLedgerIds) {
				deselectedKeys.delete(`ledger:${id}`);
			}
			showAfterPrintPrompt = false;
			statusMessage = `Marked ${count} ${count === 1 ? 'slip' : 'slips'} as printed.`;
		} catch (error) {
			errorMessage = error instanceof Error ? error.message : 'Could not mark slips as printed.';
		} finally {
			mutating = false;
		}
	}

	async function handleRequeueSlip(demeritId: Id<'esl_demerits'>) {
		if (mutating) return;
		errorMessage = null;
		mutating = true;
		try {
			await client.mutation(api.esl.classroom.setViolationPrintStatus, {
				demeritIds: [demeritId],
				action: 'queue'
			});
			deselectedKeys.delete(`ledger:${demeritId}`);
			statusMessage = 'Re-queued slip for printing.';
		} catch (error) {
			errorMessage = error instanceof Error ? error.message : 'Could not re-queue slip.';
		} finally {
			mutating = false;
		}
	}

	function handlePrint() {
		if (selectedSlips.length === 0) return;
		window.print();
	}

	function describeSlipMeta(slip: PrintableViolationSlip): string {
		const parts: string[] = [];
		if (slip.incidentDate) parts.push(formatSlipDate(slip.incidentDate, slip.period));
		if (slip.source === 'ledger' && slip.consumedDates.length > 0) {
			parts.push(`Missed: ${formatSlipMissedDates(slip.consumedDates)}`);
		}
		if (slip.note) parts.push(slip.note);
		return parts.join(' · ');
	}
</script>

<div
	class="mx-auto flex w-full max-w-[1440px] flex-col gap-4 p-4 sm:p-6 print:m-0 print:block print:w-[182mm] print:max-w-[182mm] print:p-0"
	data-testid="violation-slips.page"
>
	<header class="flex flex-wrap items-start justify-between gap-4 print:hidden">
		<div>
			<h1
				class="text-2xl font-bold text-emerald-900 dark:text-emerald-100"
				data-testid="violation-slips.title"
			>
				{activeTab === 'violations' ? 'Violation Slips' : 'White Slips'}
			</h1>
			<p class="text-muted-foreground mt-1 text-sm">
				{#if activeTab === 'violations'}
					Batch and print Violation Slips across classes. Violations logged in a class's Private
					Records queue here automatically.
				{:else}
					Batch and print bilingual White Slips for parent and homeroom communication across your
					classes.
				{/if}
			</p>
		</div>

		<div class="flex flex-wrap items-center gap-2">
			{#if isEslAdmin}
				<div role="group" aria-label="Class scope" class="bg-muted inline-flex rounded-lg p-1">
					<button
						type="button"
						data-testid="violation-slips.scope-mine"
						class={[
							'rounded-md px-3 py-1 text-xs font-medium transition-colors',
							scope === 'mine'
								? 'bg-background text-foreground shadow-xs'
								: 'text-muted-foreground hover:text-foreground'
						]}
						onclick={() => {
							scope = 'mine';
							selectedClassFilter = 'all';
							whiteClassFilter = 'all';
						}}
					>
						My Classes
					</button>
					<button
						type="button"
						data-testid="violation-slips.scope-all"
						class={[
							'rounded-md px-3 py-1 text-xs font-medium transition-colors',
							scope === 'all'
								? 'bg-background text-foreground shadow-xs'
								: 'text-muted-foreground hover:text-foreground'
						]}
						onclick={() => {
							scope = 'all';
							selectedClassFilter = 'all';
							whiteClassFilter = 'all';
						}}
					>
						All Classes
					</button>
				</div>
			{/if}

			{#if activeTab === 'violations'}
				<Button
					size="sm"
					disabled={classOptions.length === 0}
					data-testid="violation-slips.new-btn"
					onclick={() => {
						showCreateDialog = true;
					}}
				>
					<Plus class="size-4" />
					New Violation / Slip
				</Button>
			{:else}
				<Button
					size="sm"
					disabled={whiteClassOptions.length === 0}
					data-testid="white-slips.new-btn"
					onclick={() => {
						showCreateWhiteDialog = true;
					}}
				>
					<Plus class="size-4" />
					New White Slips
				</Button>
			{/if}
		</div>
	</header>

	<div
		role="tablist"
		aria-label="Slip type"
		class="bg-muted inline-flex w-fit rounded-lg p-1 print:hidden"
	>
		<button
			type="button"
			role="tab"
			aria-selected={activeTab === 'violations'}
			data-testid="slips.tab.violations"
			class={[
				'inline-flex items-center gap-2 rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors',
				activeTab === 'violations'
					? 'bg-background text-foreground shadow-xs'
					: 'text-muted-foreground hover:text-foreground'
			]}
			onclick={() => switchTab('violations')}
		>
			<span>Violation Slips</span>
			{#if allQueueSlips.length > 0}
				<Badge variant="secondary" data-testid="slips.tab.violations-count" class="text-[10px]">
					{allQueueSlips.length}
				</Badge>
			{/if}
		</button>
		<button
			type="button"
			role="tab"
			aria-selected={activeTab === 'white'}
			data-testid="slips.tab.white"
			class={[
				'inline-flex items-center gap-2 rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors',
				activeTab === 'white'
					? 'bg-background text-foreground shadow-xs'
					: 'text-muted-foreground hover:text-foreground'
			]}
			onclick={() => switchTab('white')}
		>
			<span>White Slips</span>
			{#if whiteQueuedSlips.length > 0}
				<Badge variant="secondary" data-testid="slips.tab.white-count" class="text-[10px]">
					{whiteQueuedSlips.length}
				</Badge>
			{/if}
		</button>
	</div>

	{#if errorMessage}
		<div
			role="alert"
			class="border-destructive/40 bg-destructive/10 text-destructive flex items-center justify-between gap-2 rounded-lg border px-4 py-2.5 text-sm print:hidden"
		>
			<span>{errorMessage}</span>
			<button
				type="button"
				class="text-xs font-medium underline"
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
			class="flex items-center justify-between gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-2 text-xs text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-100 print:hidden"
		>
			<span>{statusMessage}</span>
			<button
				type="button"
				aria-label="Dismiss status"
				class="opacity-70 hover:opacity-100"
				onclick={() => {
					statusMessage = null;
				}}
			>
				<X class="size-3.5" />
			</button>
		</div>
	{/if}

	{#snippet signatureCard()}
		<SignatureUploadCard {signatureSrc} disabled={!viewerId} onChange={handleSignatureChange} />
	{/snippet}

	{#if activeTab === 'violations'}
		<div
			class="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_182mm] print:block print:w-[182mm] print:gap-0"
			data-testid="violation-slips.layout"
		>
			<!-- Left column: Queue, Signature, Recent Slips -->
			<div
				class="flex min-w-0 flex-col gap-4 xl:sticky xl:top-16 xl:max-h-[calc(100dvh-5rem)] xl:overflow-y-auto xl:pr-1 print:hidden"
			>
				{#if showAfterPrintPrompt && selectedLedgerIds.length > 0}
					<div
						data-testid="violation-slips.after-print-banner"
						class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-400 bg-amber-50 px-4 py-2.5 text-sm text-amber-950 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100"
					>
						<span>
							Finished printing? Clear the {selectedLedgerIds.length} printed
							{selectedLedgerIds.length === 1 ? 'slip' : 'slips'} from your queue so they aren't printed
							twice.
						</span>
						<div class="flex items-center gap-2">
							<Button
								size="sm"
								disabled={mutating}
								onclick={() => void handleMarkSelectedPrinted()}
							>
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

				{#if workspaceQuery.isLoading}
					<p class="text-muted-foreground text-sm">Loading violation slips queue…</p>
				{:else}
					<!-- Queue Controls -->
					<section
						class="border-border bg-card flex flex-col gap-3 rounded-lg border p-4"
						data-testid="violation-slips.queue"
					>
						<div class="flex flex-wrap items-center justify-between gap-2">
							<div class="flex flex-wrap items-center gap-2">
								<h2 class="text-sm font-semibold">Print Queue</h2>
								<Badge variant="secondary">{selectedSlips.length} selected</Badge>
								{#if sheetCount > 0}
									<span
										class="text-muted-foreground text-xs"
										data-testid="violation-slips.sheet-summary"
									>
										{sheetCount} JIS B5 {sheetCount === 1 ? 'sheet' : 'sheets'} (4/sheet)
										{#if openSlotsOnLastSheet > 0}
											· {openSlotsOnLastSheet} open {openSlotsOnLastSheet === 1 ? 'slot' : 'slots'} on
											last sheet
										{/if}
									</span>
								{/if}
							</div>

							<div class="flex flex-wrap items-center gap-2">
								{#if visibleQueueSlips.length > 0}
									<button
										type="button"
										class="text-xs font-medium text-emerald-700 hover:underline dark:text-emerald-300"
										onclick={selectAllVisible}
									>
										Select all
									</button>
									<button
										type="button"
										class="text-muted-foreground hover:text-foreground text-xs hover:underline"
										onclick={deselectAllVisible}
									>
										Clear
									</button>
								{/if}
							</div>
						</div>

						<div class="flex flex-wrap items-center gap-2">
							<Button
								variant="outline"
								size="sm"
								disabled={mutating || selectedLedgerIds.length === 0}
								data-testid="violation-slips.mark-printed-btn"
								onclick={() => void handleMarkSelectedPrinted()}
							>
								<CheckCheck class="size-3.5" />
								Mark Selected Printed
							</Button>
							<Button
								size="sm"
								disabled={selectedSlips.length === 0}
								data-testid="violation-slips.print-btn"
								onclick={handlePrint}
							>
								<Printer class="size-3.5" />
								Print B5 Slips ({selectedSlips.length})
							</Button>
						</div>

						{#if !signatureSrc && selectedSlips.length > 0}
							<p
								class="flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-300"
								data-testid="violation-slips.no-signature-warning"
							>
								<AlertTriangle class="size-3.5 shrink-0" />
								No signature uploaded — the ESL Teacher signature box will print blank for signing by
								hand.
							</p>
						{/if}

						{#if classesWithQueuedCounts.length > 1}
							<div class="flex flex-wrap gap-1.5" role="group" aria-label="Filter by class">
								<button
									type="button"
									class={[
										'rounded-full border px-2.5 py-0.5 text-xs transition-colors',
										selectedClassFilter === 'all'
											? 'border-emerald-600 bg-emerald-600 font-medium text-white'
											: 'border-border bg-background hover:bg-muted'
									]}
									onclick={() => {
										selectedClassFilter = 'all';
									}}
								>
									All Classes ({allQueueSlips.length})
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
										onclick={() => {
											selectedClassFilter = item._id;
										}}
									>
										{item.name} ({item.count})
									</button>
								{/each}
							</div>
						{/if}

						{#if visibleQueueSlips.length === 0}
							<div
								class="text-muted-foreground space-y-3 rounded-md border border-dashed p-6 text-center text-xs"
							>
								<p>
									No violation slips are currently queued. Log violations from a class's Private →
									Violations tab or create one directly here.
								</p>
								<div class="flex flex-wrap items-center justify-center gap-2">
									<Button
										size="sm"
										variant="outline"
										disabled={classOptions.length === 0}
										onclick={() => {
											showCreateDialog = true;
										}}
									>
										<Plus class="size-3.5" />
										New Violation / Slip
									</Button>
									<Button size="sm" variant="ghost" href="/esl/classroom">Open Classes</Button>
								</div>
							</div>
						{:else}
							<ul class="divide-border divide-y rounded-md border">
								{#each visibleQueueSlips as slip (slip.key)}
									{const checked = $derived(!deselectedKeys.has(slip.key))}
									{const metaText = $derived(describeSlipMeta(slip))}
									<li
										data-testid={`violation-slips.queue-item.${slip.key}`}
										class="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs"
									>
										<label class="flex min-w-0 flex-1 cursor-pointer items-start gap-2.5">
											<input
												type="checkbox"
												{checked}
												class="mt-0.5 size-4 shrink-0"
												onchange={() => toggleSlipSelected(slip.key)}
											/>
											<div class="min-w-0 space-y-0.5">
												<div class="flex flex-wrap items-center gap-1.5">
													<span class="font-semibold">
														{slip.chineseName}
														{#if slip.englishName}
															/ {slip.englishName}
														{/if}
													</span>
													<span class="text-muted-foreground">({slip.schoolStudentId})</span>
													<Badge variant="outline" class="text-[10px]">
														{slip.homeroom ? `${slip.homeroom} · ` : ''}{slip.className}
													</Badge>
													<Badge variant="secondary" class="text-[10px]">
														#{slip.timesRecorded}/{slip.pointCap}
													</Badge>
													{#if slip.source === 'print_only'}
														<Badge
															variant="outline"
															class="border-amber-500 text-[10px] text-amber-800 dark:text-amber-200"
														>
															Print only
														</Badge>
													{/if}
												</div>
												<p class="font-medium">
													{slip.reasons.map(formatViolationReasonLabel).join('； ')}
												</p>
												{#if metaText}
													<p class="text-muted-foreground">{metaText}</p>
												{/if}
											</div>
										</label>

										<div class="flex shrink-0 items-center gap-2">
											{#if slip.source === 'print_only'}
												<label class="text-muted-foreground flex items-center gap-1 text-[11px]">
													<span>Count</span>
													<select
														aria-label={`Times recorded for ${slip.chineseName}`}
														value={String(slip.timesRecorded)}
														class="border-input bg-background h-7 rounded border px-1.5 text-xs"
														onchange={(e) =>
															updateDraftCount(slip.draftId, e.currentTarget.value, slip.pointCap)}
													>
														{#each Array.from({ length: slip.pointCap }, (_, idx) => idx + 1) as n (n)}
															<option value={String(n)}>{n}</option>
														{/each}
													</select>
												</label>
												<Button
													variant="ghost"
													size="sm"
													aria-label={`Delete print-only slip for ${slip.chineseName}`}
													data-testid={`violation-slips.delete-draft.${slip.draftId}`}
													onclick={() => removeDraft(slip.draftId)}
												>
													<Trash2 class="size-3.5" />
												</Button>
											{:else}
												<Button
													variant="outline"
													size="sm"
													disabled={mutating}
													data-testid={`violation-slips.dismiss.${slip.demeritId}`}
													onclick={() => void handleDismissLedgerSlip(slip.demeritId)}
												>
													Remove
												</Button>
											{/if}
										</div>
									</li>
								{/each}
							</ul>
						{/if}
					</section>
				{/if}

				{@render signatureCard()}

				{#if !workspaceQuery.isLoading}
					<!-- Recent Printed / Legacy Slips (Reprint) -->
					<section
						class="border-border bg-card rounded-lg border"
						data-testid="violation-slips.recent"
					>
						<button
							type="button"
							class="flex w-full items-center justify-between px-4 py-3 text-left text-sm font-semibold"
							aria-expanded={showRecent}
							data-testid="violation-slips.recent-toggle"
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
										No past printed violations yet this semester.
									</p>
								{:else}
									<ul class="divide-border divide-y">
										{#each recentSlips as item (item.demeritId)}
											<li
												class="flex flex-wrap items-center justify-between gap-2 px-2 py-2 text-xs"
											>
												<div class="min-w-0 space-y-0.5">
													<div class="flex flex-wrap items-center gap-1.5">
														<span class="font-medium">
															{item.chineseName}
															{#if item.englishName}
																/ {item.englishName}
															{/if}
														</span>
														<span class="text-muted-foreground">({item.schoolStudentId})</span>
														<Badge variant="outline" class="text-[10px]">{item.className}</Badge>
														<Badge variant="secondary" class="text-[10px]">
															#{item.timesRecorded}/{item.pointCap}
														</Badge>
													</div>
													<p class="text-muted-foreground">
														{item.reasons.map(formatViolationReasonLabel).join('； ')}
													</p>
												</div>
												<Button
													variant="outline"
													size="sm"
													disabled={mutating}
													data-testid={`violation-slips.requeue.${item.demeritId}`}
													onclick={() => void handleRequeueSlip(item.demeritId)}
												>
													<RotateCcw class="size-3.5" />
													Re-queue
												</Button>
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
				<ViolationSlipSheetPreview slips={selectedSlips} {signatureSrc} />
			</div>
		</div>
	{:else}
		<WhiteSlipsWorkspace
			classes={whiteClassOptions}
			queuedSlips={whiteQueuedSlips}
			recentPrintedSlips={whiteRecentSlips}
			selectedClassFilter={whiteClassFilter}
			{signatureSrc}
			loading={whiteWorkspaceQuery.isLoading}
			{signatureCard}
			onSelectClassFilter={(classId) => {
				whiteClassFilter = classId;
			}}
			onStatus={(msg) => {
				statusMessage = msg;
			}}
			onError={(msg) => {
				errorMessage = msg;
			}}
		/>
	{/if}
</div>

{#if showCreateDialog && viewerId}
	<CreateViolationDialog
		classes={classOptions}
		initialClassId={selectedClassFilter === 'all' ? null : selectedClassFilter}
		{todayDate}
		{customPresets}
		{viewerId}
		fallbackTeacherName={workspace?.viewerName ?? ''}
		onClose={() => {
			showCreateDialog = false;
		}}
		onRecorded={({ queuedCount, officialCount }) => {
			if (officialCount > 0 && queuedCount > 0) {
				statusMessage = `Recorded ${queuedCount} violation slip(s) queued + ${officialCount} Official Warning(s) excluded from slips.`;
			} else if (officialCount > 0) {
				statusMessage = `Recorded ${officialCount} Official Warning(s) in the ledger (excluded from Violation Slips — separate sheet later).`;
			} else {
				statusMessage = `Queued ${queuedCount} violation ${queuedCount === 1 ? 'slip' : 'slips'} for printing.`;
			}
		}}
		onPrintOnlyAdded={(allDrafts, addedCount) => {
			printOnlyDrafts = allDrafts;
			statusMessage = `Added ${addedCount} print-only ${addedCount === 1 ? 'slip' : 'slips'} to preview (not recorded in ledger).`;
		}}
		onCustomPresetsChange={(presets) => {
			customPresetsOverride = presets;
		}}
	/>
{/if}

{#if showCreateWhiteDialog && whiteClassOptions.length > 0}
	<CreateWhiteSlipsDialog
		classes={whiteClassOptions}
		initialClassId={whiteClassFilter === 'all' ? null : whiteClassFilter}
		{todayDate}
		existingSlips={existingWhiteSlipRefs}
		onClose={() => {
			showCreateWhiteDialog = false;
		}}
		onCreated={({ createdCount }) => {
			statusMessage = `Queued ${createdCount} white ${createdCount === 1 ? 'slip' : 'slips'} for printing.`;
		}}
	/>
{/if}
