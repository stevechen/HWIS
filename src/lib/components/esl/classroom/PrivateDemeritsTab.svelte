<script lang="ts">
	import {
		AlertCircle,
		AlertTriangle,
		Check,
		Plus,
		Printer,
		RotateCcw,
		Save,
		ShieldAlert
	} from '@lucide/svelte';
	import { useConvexClient } from 'convex-svelte';
	import { SvelteMap, SvelteSet } from 'svelte/reactivity';
	import { api } from '$convex/_generated/api';
	import type { Id } from '$convex/_generated/dataModel';
	import {
		DEFAULT_CLASSROOM_SETTINGS,
		computeUnconsumedMissDates,
		formatEslMonthDay
	} from '$convex/shared/esl_classroom';
	import { deriveHomeroom } from '$convex/shared/esl_cohorts';
	import type { EslDay } from '$convex/shared/esl_timetable';
	import {
		computeViolationSequenceNumbers,
		formatSlipDate,
		formatViolationReasonLabel,
		resolveViolationReasons,
		type CustomViolationReasonPreset,
		type ScheduledClassSlot
	} from '$convex/shared/esl_violations';
	import CreateViolationDialog from '$lib/components/esl/slips/CreateViolationDialog.svelte';
	import type { SlipClassOption } from '$lib/components/esl/slips/types';
	import { studentDisplayName, type SeatingStudent } from '$lib/components/esl/seating/types';
	import { Badge } from '$lib/components/ui/badge';
	import { Button } from '$lib/components/ui/button';
	import { useEslQuery } from '$lib/esl/auth.svelte';
	import {
		hasActiveStudentFilter,
		matchesStudentMultiFilter
	} from '$lib/esl/private-workspace-search';

	type Trigger = 'noBook' | 'noHw';

	interface QueueItem {
		key: string;
		student: SeatingStudent;
		trigger: Trigger;
		unconsumedDates: string[];
		threshold: number;
		nextTierLabel: string;
		nextKind: 'point' | 'official';
	}

	interface Props {
		classId: Id<'esl_classes'>;
		className?: string;
		cohortGrade?: number;
		meetings?: readonly { day: EslDay; period: number }[];
		scheduledSlots?: readonly ScheduledClassSlot[];
		teacherName?: string;
		viewerId?: string;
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
		cohortGrade = 7,
		meetings = [],
		scheduledSlots = [],
		teacherName = '',
		viewerId = '',
		semesterId,
		todayDate,
		orderedStudents,
		searchQuery,
		labelByStudentId,
		canEdit
	}: Props = $props();

	const client = useConvexClient();

	const settingsQuery = useEslQuery(api.esl.classroom.getSettings, () => ({ classId }));
	const prefsQuery = useEslQuery(api.esl.classroom.getTeacherPreferences, () => ({}));
	const demeritsQuery = useEslQuery(api.esl.classroom.listDemerits, () =>
		semesterId ? { classId, semesterId } : 'skip'
	);
	const priorQuery = useEslQuery(api.esl.classroom.getPriorSemesterSummary, () =>
		semesterId ? { classId, semesterId, beforeDate: todayDate } : 'skip'
	);
	const todaySessionQuery = useEslQuery(api.esl.classroom.getSession, () => ({
		classId,
		date: todayDate
	}));

	const settings = $derived(settingsQuery.data ?? DEFAULT_CLASSROOM_SETTINGS);

	let customPresetsOverride = $state<CustomViolationReasonPreset[] | null>(null);
	const customPresets = $derived(
		customPresetsOverride ?? prefsQuery.data?.customViolationReasons ?? []
	);

	let draftThresholdM = $state<number | null>(null);
	let draftThresholdW = $state<number | null>(null);
	let draftPointCap = $state<number | null>(null);

	const thresholdM = $derived(draftThresholdM ?? settings.thresholdM);
	const thresholdW = $derived(draftThresholdW ?? settings.thresholdW);
	const demeritPointCap = $derived(draftPointCap ?? settings.demeritPointCap);
	const settingsDirty = $derived(
		draftThresholdM !== null || draftThresholdW !== null || draftPointCap !== null
	);

	const studentById = $derived.by(() => {
		const map = new SvelteMap<Id<'esl_students'>, SeatingStudent>();
		for (const student of orderedStudents) {
			map.set(student._id, student);
		}
		return map;
	});

	function matchesSearch(student: SeatingStudent | undefined, note?: string): boolean {
		if (!hasActiveStudentFilter(searchQuery)) return true;
		return matchesStudentMultiFilter(searchQuery, [
			note,
			student ? studentDisplayName(student, labelByStudentId) : undefined,
			student?.englishName,
			student?.chineseName,
			student?.schoolStudentId
		]);
	}

	const todayFlagsByStudent = $derived.by(() => {
		const map = new SvelteMap<Id<'esl_students'>, { noBook: boolean; noHw: boolean }>();
		for (const entry of todaySessionQuery.data?.entries ?? []) {
			if (entry.noBook || entry.noHw) {
				map.set(entry.studentId, {
					noBook: Boolean(entry.noBook),
					noHw: Boolean(entry.noHw)
				});
			}
		}
		return map;
	});

	const activeDemeritPointsByStudent = $derived.by(() => {
		const map = new SvelteMap<Id<'esl_students'>, number>();
		for (const demerit of demeritsQuery.data ?? []) {
			if (demerit.revokedAt !== undefined || demerit.kind !== 'point') continue;
			map.set(demerit.studentId, (map.get(demerit.studentId) ?? 0) + 1);
		}
		return map;
	});

	const sequenceById = $derived(computeViolationSequenceNumbers(demeritsQuery.data ?? []));

	const queuedCountForClass = $derived(
		(demeritsQuery.data ?? []).filter(
			(d) => d.revokedAt === undefined && d.kind === 'point' && d.printStatus === 'queued'
		).length
	);

	const dialogClassOption = $derived<SlipClassOption>({
		_id: classId,
		name: className,
		semesterId,
		thresholdM: settings.thresholdM,
		thresholdW: settings.thresholdW,
		demeritPointCap: settings.demeritPointCap,
		teacherName,
		meetings,
		scheduledSlots,
		students: orderedStudents.map((s) => ({
			_id: s._id,
			chineseName: s.chineseName,
			...(s.englishName ? { englishName: s.englishName } : {}),
			schoolStudentId: s.schoolStudentId,
			homeroom: s.chineseClass ? deriveHomeroom(cohortGrade, s.chineseClass) : null,
			activeViolationCount: activeDemeritPointsByStudent.get(s._id) ?? 0
		}))
	});

	const queueItems = $derived.by((): QueueItem[] => {
		if (!semesterId || !priorQuery.data) return [];
		const prior = priorQuery.data;
		const liveDemerits = demeritsQuery.data ?? [];
		const items: QueueItem[] = [];

		for (const student of orderedStudents) {
			if (!matchesSearch(student)) continue;
			const todayFlags = todayFlagsByStudent.get(student._id);
			const activePoints = activeDemeritPointsByStudent.get(student._id) ?? 0;
			const nextKind: 'point' | 'official' =
				activePoints < settings.demeritPointCap ? 'point' : 'official';
			const nextTierLabel =
				nextKind === 'point'
					? `Violation ${activePoints + 1}/${settings.demeritPointCap}`
					: 'Official Warning';

			const triggers: ReadonlyArray<{ trigger: Trigger; threshold: number }> = [
				{ trigger: 'noBook', threshold: settings.thresholdM },
				{ trigger: 'noHw', threshold: settings.thresholdW }
			];

			for (const { trigger, threshold } of triggers) {
				const priorDates =
					trigger === 'noBook'
						? (prior.noBookDatesByStudent[student._id] ?? [])
						: (prior.noHwDatesByStudent[student._id] ?? []);
				const missDates = [...priorDates];
				if (todayFlags?.[trigger]) {
					missDates.push(todayDate);
				}

				const consumed = new SvelteSet<string>(
					trigger === 'noBook'
						? (prior.consumedBookDatesByStudent[student._id] ?? [])
						: (prior.consumedHwDatesByStudent[student._id] ?? [])
				);
				for (const demerit of liveDemerits) {
					if (
						demerit.studentId === student._id &&
						demerit.trigger === trigger &&
						demerit.revokedAt === undefined
					) {
						for (const date of demerit.consumedDates) consumed.add(date);
					}
				}

				const unconsumedDates = computeUnconsumedMissDates(missDates, consumed);
				if (unconsumedDates.length >= threshold) {
					items.push({
						key: `${student._id}:${trigger}`,
						student,
						trigger,
						unconsumedDates,
						threshold,
						nextTierLabel,
						nextKind
					});
				}
			}
		}

		return items;
	});

	const filteredDemerits = $derived.by(() => {
		const list = demeritsQuery.data ?? [];
		if (!hasActiveStudentFilter(searchQuery)) return list;
		return list.filter((demerit) => {
			const student = studentById.get(demerit.studentId);
			if (matchesStudentMultiFilter(searchQuery, [demerit.schoolStudentId])) return true;
			const reasonsText = resolveViolationReasons(demerit)
				.map((r) => `${r.en} ${r.zh ?? ''}`)
				.join(' ');
			return matchesSearch(student, `${demerit.note ?? ''} ${reasonsText}`);
		});
	});

	const noteDrafts = new SvelteMap<string, string>();
	let showCreateDialog = $state(false);
	let statusMessage = $state<string | null>(null);
	let errorMessage = $state<string | null>(null);
	let savingSettings = $state(false);
	let settingsSavedAt = $state<number | null>(null);
	let issuingKey = $state<string | null>(null);
	let revokingId = $state<Id<'esl_demerits'> | null>(null);
	let updatingPrintId = $state<Id<'esl_demerits'> | null>(null);

	function toErrorMessage(error: unknown): string {
		return error instanceof Error ? error.message : 'Something went wrong. Please try again.';
	}

	function parseThreshold(value: string, fallback: number): number {
		const parsed = Number.parseInt(value, 10);
		if (!Number.isFinite(parsed)) return fallback;
		return Math.min(10, Math.max(1, parsed));
	}

	async function handleSaveSettings() {
		if (!canEdit || savingSettings) return;
		errorMessage = null;
		const nextM = thresholdM;
		const nextW = thresholdW;
		const nextCap = demeritPointCap;
		for (const n of [nextM, nextW, nextCap]) {
			if (!Number.isInteger(n) || n < 1 || n > 10) {
				errorMessage = 'Thresholds and violation cap must be integers between 1 and 10.';
				return;
			}
		}
		savingSettings = true;
		try {
			await client.mutation(api.esl.classroom.saveSettings, {
				classId,
				thresholdM: nextM,
				thresholdW: nextW,
				demeritPointCap: nextCap,
				showDisruptorsOnProjector: settings.showDisruptorsOnProjector,
				showMissBadgesOnProjector: settings.showMissBadgesOnProjector,
				...(settings.bellCurveMean !== undefined ? { bellCurveMean: settings.bellCurveMean } : {}),
				...(settings.bellCurveSd !== undefined ? { bellCurveSd: settings.bellCurveSd } : {}),
				...(settings.bellCurveMin !== undefined ? { bellCurveMin: settings.bellCurveMin } : {}),
				...(settings.bellCurveMax !== undefined ? { bellCurveMax: settings.bellCurveMax } : {}),
				...(settings.bellCurveWeightM !== undefined
					? { bellCurveWeightM: settings.bellCurveWeightM }
					: {}),
				...(settings.bellCurveWeightW !== undefined
					? { bellCurveWeightW: settings.bellCurveWeightW }
					: {}),
				...(settings.bellCurveWeightLate !== undefined
					? { bellCurveWeightLate: settings.bellCurveWeightLate }
					: {})
			});
			draftThresholdM = null;
			draftThresholdW = null;
			draftPointCap = null;
			settingsSavedAt = Date.now();
		} catch (error) {
			errorMessage = toErrorMessage(error);
		} finally {
			savingSettings = false;
		}
	}

	async function handleIssueDemerit(item: QueueItem) {
		if (!canEdit || !semesterId || issuingKey !== null) return;
		errorMessage = null;
		statusMessage = null;
		issuingKey = item.key;
		const trimmedNote = (noteDrafts.get(item.key) ?? '').trim();
		try {
			const res = await client.mutation(api.esl.classroom.issueDemerit, {
				classId,
				semesterId,
				studentId: item.student._id,
				trigger: item.trigger,
				incidentDate: todayDate,
				...(trimmedNote ? { note: trimmedNote } : {})
			});
			noteDrafts.delete(item.key);
			statusMessage =
				res?.kind === 'official'
					? 'Official Warning (4th+) recorded (excluded from Violation Slips — separate sheet later).'
					: 'Violation recorded and slip queued for printing.';
		} catch (error) {
			errorMessage = toErrorMessage(error);
		} finally {
			issuingKey = null;
		}
	}

	async function handleRevokeDemerit(demeritId: Id<'esl_demerits'>) {
		if (!canEdit || revokingId !== null) return;
		errorMessage = null;
		statusMessage = null;
		revokingId = demeritId;
		try {
			await client.mutation(api.esl.classroom.revokeDemerit, { demeritId });
		} catch (error) {
			errorMessage = toErrorMessage(error);
		} finally {
			revokingId = null;
		}
	}

	async function handlePrintStatus(demeritId: Id<'esl_demerits'>, action: 'queue' | 'dismiss') {
		if (!canEdit || updatingPrintId !== null) return;
		errorMessage = null;
		statusMessage = null;
		updatingPrintId = demeritId;
		try {
			await client.mutation(api.esl.classroom.setViolationPrintStatus, {
				demeritIds: [demeritId],
				action
			});
			statusMessage =
				action === 'queue'
					? 'Slip added to the Print Slips queue.'
					: 'Slip removed from the print queue.';
		} catch (error) {
			errorMessage = toErrorMessage(error);
		} finally {
			updatingPrintId = null;
		}
	}
</script>

<div class="flex flex-col gap-6" data-testid="private-demerits.root">
	{#if errorMessage}
		<div
			role="alert"
			data-testid="private-demerits.error"
			class="border-destructive/40 bg-destructive/10 text-destructive flex items-start justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-sm"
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
			class="flex items-center justify-between gap-3 rounded-lg border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-100"
		>
			<span>{statusMessage}</span>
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
				data-testid="private-demerits.new-violation-btn"
				onclick={() => {
					showCreateDialog = true;
				}}
			>
				<Plus class="size-3.5" />
				New Violation / Slip
			</Button>
			<a
				href="/esl/slips"
				data-testid="private-demerits.print-slips-link"
				class="border-border bg-background hover:bg-muted inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-xs font-medium transition-colors"
			>
				<Printer class="size-3.5" />
				<span>Print Slips</span>
				{#if queuedCountForClass > 0}
					<Badge variant="secondary" class="ml-0.5 text-[10px]">
						{queuedCountForClass} queued
					</Badge>
				{/if}
			</a>
		</div>
	</div>

	<section class="border-border bg-card rounded-lg border p-4">
		<div class="flex flex-wrap items-end justify-between gap-4">
			<div class="flex flex-wrap items-end gap-4">
				<label class="flex flex-col gap-1 text-xs font-medium">
					<span class="text-muted-foreground">M threshold (No Book)</span>
					<input
						type="number"
						min="1"
						max="10"
						step="1"
						value={thresholdM}
						disabled={!canEdit || savingSettings}
						data-testid="private-demerits.threshold-m"
						class="border-input bg-background h-9 w-24 rounded-md border px-2.5 text-sm tabular-nums disabled:opacity-60"
						oninput={(event) => {
							draftThresholdM = parseThreshold(event.currentTarget.value, settings.thresholdM);
							settingsSavedAt = null;
						}}
					/>
				</label>

				<label class="flex flex-col gap-1 text-xs font-medium">
					<span class="text-muted-foreground">W threshold (No HW)</span>
					<input
						type="number"
						min="1"
						max="10"
						step="1"
						value={thresholdW}
						disabled={!canEdit || savingSettings}
						data-testid="private-demerits.threshold-w"
						class="border-input bg-background h-9 w-24 rounded-md border px-2.5 text-sm tabular-nums disabled:opacity-60"
						oninput={(event) => {
							draftThresholdW = parseThreshold(event.currentTarget.value, settings.thresholdW);
							settingsSavedAt = null;
						}}
					/>
				</label>

				<label class="flex flex-col gap-1 text-xs font-medium">
					<span class="text-muted-foreground">Violation cap / sem</span>
					<input
						type="number"
						min="1"
						max="10"
						step="1"
						value={demeritPointCap}
						disabled={!canEdit || savingSettings}
						data-testid="private-demerits.point-cap"
						class="border-input bg-background h-9 w-24 rounded-md border px-2.5 text-sm tabular-nums disabled:opacity-60"
						oninput={(event) => {
							draftPointCap = parseThreshold(event.currentTarget.value, settings.demeritPointCap);
							settingsSavedAt = null;
						}}
					/>
				</label>
			</div>

			<div class="flex items-center gap-3">
				{#if settingsSavedAt !== null && !settingsDirty}
					<span
						class="inline-flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-300"
					>
						<Check class="size-3.5" />
						Saved
					</span>
				{/if}
				<Button
					size="sm"
					data-testid="private-demerits.save-settings"
					disabled={!canEdit || savingSettings || !settingsDirty}
					onclick={handleSaveSettings}
				>
					<Save class="size-3.5" />
					{savingSettings ? 'Saving…' : 'Save thresholds'}
				</Button>
			</div>
		</div>
	</section>

	{#if !semesterId}
		<div
			class="border-border bg-card text-muted-foreground rounded-lg border border-dashed p-8 text-center text-sm"
		>
			No semester resolved for this class date, so violations cannot be loaded.
		</div>
	{:else}
		<section class="flex flex-col gap-3" data-testid="private-demerits.queue">
			<div class="flex items-center justify-between gap-2">
				<h3 class="flex items-center gap-2 text-sm font-semibold">
					<AlertTriangle class="size-4 text-amber-600 dark:text-amber-400" />
					Action Needed
					{#if queueItems.length > 0}
						<Badge variant="secondary">{queueItems.length}</Badge>
					{/if}
				</h3>
				<span class="text-muted-foreground text-xs">
					Combines prior misses and today minus non-revoked consumed dates.
				</span>
			</div>

			{#if priorQuery.isLoading || demeritsQuery.isLoading}
				<p class="text-muted-foreground text-sm">Checking unconsumed misses…</p>
			{:else if queueItems.length === 0}
				<div
					class="border-border bg-card text-muted-foreground rounded-lg border border-dashed p-6 text-center text-sm"
				>
					No students are currently at or above the miss threshold.
				</div>
			{:else}
				<div class="grid gap-3">
					{#each queueItems as item (item.key)}
						<div
							data-testid={`private-demerits.queue-item.${item.key}`}
							class="border-border bg-card flex flex-col gap-3 rounded-lg border p-4 sm:flex-row sm:items-center sm:justify-between"
						>
							<div class="space-y-1">
								<div class="flex flex-wrap items-center gap-2">
									<span class="font-semibold">
										{studentDisplayName(item.student, labelByStudentId)}
									</span>
									<span class="text-muted-foreground text-xs">
										{item.student.schoolStudentId}
									</span>
									<Badge variant="outline">
										{item.trigger === 'noBook' ? 'No Book (M)' : 'No HW (W)'}
									</Badge>
									<Badge variant={item.nextKind === 'official' ? 'destructive' : 'secondary'}>
										{item.nextTierLabel}
									</Badge>
								</div>
								<p class="text-muted-foreground text-xs">
									{item.unconsumedDates.length} unconsumed (threshold {item.threshold}):
									<span class="text-foreground font-medium">
										{item.unconsumedDates.map((d) => formatEslMonthDay(d)).join(', ')}
									</span>
								</p>
							</div>

							<div class="flex flex-wrap items-center gap-2">
								<input
									type="text"
									placeholder="Optional note…"
									aria-label={`Optional violation note for ${studentDisplayName(item.student, labelByStudentId)}`}
									value={noteDrafts.get(item.key) ?? ''}
									disabled={!canEdit || issuingKey === item.key}
									class="border-input bg-background placeholder:text-muted-foreground h-8 w-44 rounded-md border px-2.5 text-xs disabled:opacity-60"
									oninput={(event) => {
										noteDrafts.set(item.key, event.currentTarget.value);
									}}
								/>
								<Button
									size="sm"
									variant={item.nextKind === 'official' ? 'destructive' : 'default'}
									disabled={!canEdit || issuingKey !== null}
									data-testid={`private-demerits.issue.${item.key}`}
									onclick={() => {
										void handleIssueDemerit(item);
									}}
								>
									<ShieldAlert class="size-3.5" />
									{issuingKey === item.key ? 'Issuing…' : 'Issue & Reset'}
								</Button>
							</div>
						</div>
					{/each}
				</div>
			{/if}
		</section>

		<section class="flex flex-col gap-3" data-testid="private-demerits.ledger">
			<h3 class="text-sm font-semibold">Violation Ledger</h3>

			<div class="border-border bg-card overflow-x-auto rounded-lg border">
				{#if demeritsQuery.isLoading}
					<p class="text-muted-foreground p-6 text-sm">Loading violation ledger…</p>
				{:else if filteredDemerits.length === 0}
					<p class="text-muted-foreground p-6 text-sm">
						{hasActiveStudentFilter(searchQuery)
							? 'No violation records match your search.'
							: 'No violations issued yet this semester.'}
					</p>
				{:else}
					<table class="w-full min-w-[780px] border-collapse text-sm">
						<thead>
							<tr
								class="border-border bg-muted/50 text-muted-foreground border-b text-left text-xs"
							>
								<th class="px-3 py-2.5 font-medium">Student</th>
								<th class="px-3 py-2.5 font-medium">Tier</th>
								<th class="px-3 py-2.5 font-medium">Reason</th>
								<th class="px-3 py-2.5 font-medium">Dates / Period</th>
								<th class="px-3 py-2.5 font-medium">Note</th>
								<th class="px-3 py-2.5 text-right font-medium">Slip / Action</th>
							</tr>
						</thead>
						<tbody class="divide-border divide-y">
							{#each filteredDemerits as demerit (demerit._id)}
								{const student = $derived(studentById.get(demerit.studentId))}
								{const revoked = $derived(demerit.revokedAt !== undefined)}
								{const seq = $derived(sequenceById.get(demerit._id))}
								{const reasons = $derived(resolveViolationReasons(demerit))}
								<tr
									data-testid={`private-demerits.row.${demerit._id}`}
									class={revoked ? 'bg-muted/30 opacity-65' : 'hover:bg-muted/30 transition-colors'}
								>
									<td class="px-3 py-2.5">
										<div class="font-medium">
											{student
												? studentDisplayName(student, labelByStudentId)
												: demerit.schoolStudentId}
										</div>
										<div class="text-muted-foreground text-xs">{demerit.schoolStudentId}</div>
									</td>
									<td class="px-3 py-2.5">
										<div class="flex flex-wrap items-center gap-1.5">
											<Badge variant={demerit.kind === 'official' ? 'destructive' : 'secondary'}>
												{#if demerit.kind === 'official'}
													Official Warning
												{:else if seq !== undefined}
													Violation {seq}/{settings.demeritPointCap}
												{:else}
													Violation
												{/if}
											</Badge>
											{#if revoked}
												<Badge variant="outline">Revoked</Badge>
											{/if}
										</div>
									</td>
									<td class="max-w-60 px-3 py-2.5 text-xs">
										<span class="break-words">
											{reasons.map(formatViolationReasonLabel).join('； ')}
										</span>
									</td>
									<td class="px-3 py-2.5 text-xs">
										{#if demerit.consumedDates.length > 0}
											{demerit.consumedDates.map((d) => formatEslMonthDay(d)).join(', ')}
										{:else if demerit.incidentDate}
											{formatSlipDate(demerit.incidentDate, demerit.period)}
										{:else}
											<span class="text-muted-foreground italic">—</span>
										{/if}
									</td>
									<td class="text-muted-foreground max-w-44 px-3 py-2.5 text-xs">
										{#if demerit.note}
											<span class="break-words">{demerit.note}</span>
										{:else}
											<span class="italic">—</span>
										{/if}
									</td>
									<td class="px-3 py-2.5 text-right">
										{#if revoked}
											<span class="text-muted-foreground text-xs">Revoked</span>
										{:else}
											<div class="inline-flex flex-wrap items-center justify-end gap-1.5">
												{#if demerit.kind === 'official'}
													<Badge variant="outline" class="text-[10px]">Official sheet (4th+)</Badge>
												{:else if demerit.printStatus === 'queued'}
													<Badge variant="secondary" class="text-[10px]">Queued</Badge>
													<Button
														variant="outline"
														size="sm"
														disabled={!canEdit || updatingPrintId !== null}
														data-testid={`private-demerits.dismiss-slip.${demerit._id}`}
														onclick={() => {
															void handlePrintStatus(demerit._id, 'dismiss');
														}}
													>
														Remove from queue
													</Button>
												{:else}
													<Button
														variant="outline"
														size="sm"
														disabled={!canEdit || updatingPrintId !== null}
														data-testid={`private-demerits.queue-slip.${demerit._id}`}
														onclick={() => {
															void handlePrintStatus(demerit._id, 'queue');
														}}
													>
														<Printer class="size-3.5" />
														{demerit.printStatus === 'printed' ? 'Reprint' : 'Queue Slip'}
													</Button>
												{/if}

												<Button
													variant="outline"
													size="sm"
													disabled={!canEdit || revokingId !== null}
													data-testid={`private-demerits.revoke.${demerit._id}`}
													onclick={() => {
														void handleRevokeDemerit(demerit._id);
													}}
												>
													<RotateCcw class="size-3.5" />
													{revokingId === demerit._id ? 'Revoking…' : 'Revoke'}
												</Button>
											</div>
										{/if}
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				{/if}
			</div>
		</section>
	{/if}
</div>

{#if showCreateDialog}
	<CreateViolationDialog
		classes={[dialogClassOption]}
		initialClassId={classId}
		lockClass={true}
		{todayDate}
		{customPresets}
		viewerId={viewerId || 'local'}
		fallbackTeacherName={teacherName}
		onClose={() => {
			showCreateDialog = false;
		}}
		onRecorded={({ queuedCount, officialCount }) => {
			if (officialCount > 0 && queuedCount > 0) {
				statusMessage = `Recorded ${queuedCount} violation slip(s) queued + ${officialCount} Official Warning(s) excluded from slips.`;
			} else if (officialCount > 0) {
				statusMessage = `Recorded ${officialCount} Official Warning(s) (excluded from Violation Slips — separate sheet later).`;
			} else {
				statusMessage = `Recorded ${queuedCount} violation ${queuedCount === 1 ? 'slip' : 'slips'} and added to Print Slips queue.`;
			}
		}}
		onPrintOnlyAdded={(_, addedCount) => {
			statusMessage = `Added ${addedCount} print-only ${addedCount === 1 ? 'slip' : 'slips'} — open Print Slips to preview and print.`;
		}}
		onCustomPresetsChange={(presets) => {
			customPresetsOverride = presets;
		}}
	/>
{/if}
