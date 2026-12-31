<script lang="ts">
	import { AlertTriangle, Check, Plus, Printer, Search, Trash2, X } from '@lucide/svelte';
	import { untrack } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { useConvexClient } from 'convex-svelte';
	import { api } from '$convex/_generated/api';
	import type { Id } from '$convex/_generated/dataModel';
	import {
		BUILT_IN_VIOLATION_PRESETS,
		MAX_VIOLATION_NOTE_LENGTH,
		buildNoBookReason,
		buildNoHwReason,
		detectScheduledPeriodForDate,
		encodeScheduledSlotKey,
		formatScheduledSlotLabel,
		formatViolationReasonLabel,
		normalizeViolationReason,
		parseScheduledSlotKey,
		partitionScheduledClassSlots,
		pickDefaultScheduledSlot,
		validateViolationReasons,
		type CustomViolationReasonPreset,
		type ViolationReasonItem
	} from '$convex/shared/esl_violations';
	import { Badge } from '$lib/components/ui/badge';
	import { Button } from '$lib/components/ui/button';
	import { appendPrintOnlyDrafts, type PrintOnlySlipDraft } from '$lib/esl/violation-print-drafts';
	import type { SlipClassOption } from './types';

	interface Props {
		classes: readonly SlipClassOption[];
		initialClassId?: Id<'esl_classes'> | null;
		lockClass?: boolean;
		todayDate: string;
		customPresets: readonly CustomViolationReasonPreset[];
		viewerId: string;
		fallbackTeacherName?: string;
		onClose: () => void;
		onRecorded?: (result: {
			queuedCount: number;
			officialCount: number;
			classId: Id<'esl_classes'>;
		}) => void;
		onPrintOnlyAdded?: (allDrafts: PrintOnlySlipDraft[], addedCount: number) => void;
		onCustomPresetsChange?: (presets: CustomViolationReasonPreset[]) => void;
	}

	let {
		classes,
		initialClassId = null,
		lockClass = false,
		todayDate,
		customPresets,
		viewerId,
		fallbackTeacherName = '',
		onClose,
		onRecorded,
		onPrintOnlyAdded,
		onCustomPresetsChange
	}: Props = $props();

	const client = useConvexClient();

	const CUSTOM_SLOT_VALUE = '__custom__';

	const startingClassId = untrack(() => initialClassId ?? classes[0]?._id ?? null);
	let selectedClassId = $state<Id<'esl_classes'> | null>(startingClassId);
	const selectedClass = $derived(
		classes.find((cls) => cls._id === selectedClassId) ?? classes[0] ?? null
	);

	const startingClass = untrack(
		() => classes.find((c) => c._id === startingClassId) ?? classes[0] ?? null
	);
	const startingDefaultSlot = untrack(() =>
		startingClass ? pickDefaultScheduledSlot(startingClass.scheduledSlots ?? [], todayDate) : null
	);

	let slotSelection = $state<string>(
		startingDefaultSlot ? encodeScheduledSlotKey(startingDefaultSlot) : CUSTOM_SLOT_VALUE
	);
	let incidentDate = $state(untrack(() => startingDefaultSlot?.date ?? todayDate));
	let periodValue = $state<string>(
		untrack(() => {
			if (startingDefaultSlot) return String(startingDefaultSlot.period);
			const detected = startingClass
				? detectScheduledPeriodForDate(startingClass.meetings, todayDate)
				: null;
			return detected !== null ? String(detected) : '';
		})
	);

	const availableSlots = $derived(selectedClass?.scheduledSlots ?? []);
	const partitionedSlots = $derived(partitionScheduledClassSlots(availableSlots, todayDate));
	let note = $state('');
	let mode = $state<'record' | 'print_only'>('record');
	let printOnlyCountOverride = $state<string>('');
	let studentSearch = $state('');

	const selectedStudentIds = new SvelteSet<Id<'esl_students'>>();
	const selectedPresetKeys = new SvelteSet<string>();

	let inlineReasons = $state<ViolationReasonItem[]>([]);
	let customEn = $state('');
	let customZh = $state('');
	let saveAsPreset = $state(false);
	let savingPreset = $state(false);
	let submitting = $state(false);
	let errorMessage = $state<string | null>(null);

	function makeId(prefix: string): string {
		const suffix =
			typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
				? crypto.randomUUID().slice(0, 8)
				: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
		return `${prefix}-${suffix}`;
	}

	function handleClassChange(nextClassId: Id<'esl_classes'>) {
		selectedClassId = nextClassId;
		selectedStudentIds.clear();
		const nextCls = classes.find((c) => c._id === nextClassId);
		const nextDefault = nextCls
			? pickDefaultScheduledSlot(nextCls.scheduledSlots ?? [], todayDate)
			: null;
		if (nextDefault) {
			slotSelection = encodeScheduledSlotKey(nextDefault);
			incidentDate = nextDefault.date;
			periodValue = String(nextDefault.period);
		} else {
			slotSelection = CUSTOM_SLOT_VALUE;
			incidentDate = todayDate;
			const detected = nextCls ? detectScheduledPeriodForDate(nextCls.meetings, todayDate) : null;
			periodValue = detected !== null ? String(detected) : '';
		}
		errorMessage = null;
	}

	function handleSlotSelectionChange(value: string) {
		slotSelection = value;
		if (value === CUSTOM_SLOT_VALUE) return;
		const parsed = parseScheduledSlotKey(value);
		if (!parsed) return;
		incidentDate = parsed.date;
		periodValue = String(parsed.period);
		errorMessage = null;
	}

	function handleDateChange(nextDate: string) {
		incidentDate = nextDate;
		const detected = selectedClass
			? detectScheduledPeriodForDate(selectedClass.meetings, nextDate)
			: null;
		periodValue = detected !== null ? String(detected) : '';
	}

	const filteredStudents = $derived.by(() => {
		const list = selectedClass?.students ?? [];
		const q = studentSearch.trim().toLowerCase();
		if (!q) return list;
		return list.filter((s) =>
			[s.chineseName, s.englishName ?? '', s.schoolStudentId, s.homeroom ?? ''].some((value) =>
				value.toLowerCase().includes(q)
			)
		);
	});

	const selectedStudents = $derived(
		(selectedClass?.students ?? []).filter((s) => selectedStudentIds.has(s._id))
	);

	const pointCap = $derived(selectedClass?.demeritPointCap ?? 3);

	const atCapStudents = $derived(
		selectedStudents.filter((s) => s.activeViolationCount >= pointCap)
	);

	const dynamicThresholdPresets = $derived.by(() => {
		const mCount = selectedClass?.thresholdM ?? 3;
		const wCount = selectedClass?.thresholdW ?? 3;
		return [
			{ key: 'mw:noBook', item: buildNoBookReason(mCount) },
			{ key: 'mw:noHw', item: buildNoHwReason(wCount) }
		];
	});

	const builtInPresets = $derived(
		BUILT_IN_VIOLATION_PRESETS.map((item) => ({ key: `builtin:${item.code ?? item.en}`, item }))
	);

	function toggleStudent(id: Id<'esl_students'>) {
		if (selectedStudentIds.has(id)) selectedStudentIds.delete(id);
		else selectedStudentIds.add(id);
		errorMessage = null;
	}

	function selectAllVisibleStudents() {
		for (const student of filteredStudents) {
			selectedStudentIds.add(student._id);
		}
		errorMessage = null;
	}

	function clearStudents() {
		selectedStudentIds.clear();
	}

	function togglePreset(key: string) {
		if (selectedPresetKeys.has(key)) selectedPresetKeys.delete(key);
		else selectedPresetKeys.add(key);
		errorMessage = null;
	}

	async function persistCustomPresets(nextPresets: CustomViolationReasonPreset[]) {
		savingPreset = true;
		try {
			const saved = await client.mutation(api.esl.classroom.saveCustomViolationReasons, {
				customViolationReasons: nextPresets
			});
			onCustomPresetsChange?.(saved);
			return true;
		} catch (error) {
			errorMessage = error instanceof Error ? error.message : 'Could not save custom preset.';
			return false;
		} finally {
			savingPreset = false;
		}
	}

	function presetSlug(text: string): string {
		return text
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/^-|-$/g, '');
	}

	async function handleAddInlineReason() {
		const en = customEn.trim();
		const zh = customZh.trim();
		if (!en && !zh) {
			errorMessage = 'Enter English or Chinese text for the custom reason.';
			return;
		}
		errorMessage = null;
		inlineReasons = [...inlineReasons, normalizeViolationReason({ en, ...(zh ? { zh } : {}) })];
		if (saveAsPreset) {
			const newPreset: CustomViolationReasonPreset = {
				id: makeId('cv'),
				en,
				...(zh ? { zh } : {})
			};
			const ok = await persistCustomPresets([...customPresets, newPreset]);
			if (!ok) return;
		}
		customEn = '';
		customZh = '';
		saveAsPreset = false;
	}

	function removeInlineReason(index: number) {
		inlineReasons = inlineReasons.filter((_, i) => i !== index);
	}

	async function handleDeleteCustomPreset(presetId: string) {
		if (savingPreset) return;
		errorMessage = null;
		const nextPresets = customPresets.filter((p) => p.id !== presetId);
		const ok = await persistCustomPresets(nextPresets);
		if (ok) {
			selectedPresetKeys.delete(`custom:${presetId}`);
		}
	}

	function collectReasons(): {
		reasons: ViolationReasonItem[];
		pendingCustom: { en: string; zh: string } | null;
	} {
		const reasons: ViolationReasonItem[] = [];
		for (const preset of builtInPresets) {
			if (selectedPresetKeys.has(preset.key)) reasons.push(preset.item);
		}
		for (const preset of dynamicThresholdPresets) {
			if (selectedPresetKeys.has(preset.key)) reasons.push(preset.item);
		}
		for (const preset of customPresets) {
			if (selectedPresetKeys.has(`custom:${preset.id}`)) {
				reasons.push(
					normalizeViolationReason({
						en: preset.en,
						...(preset.zh ? { zh: preset.zh } : {})
					})
				);
			}
		}
		for (const item of inlineReasons) {
			reasons.push(item);
		}
		const en = customEn.trim();
		const zh = customZh.trim();
		let pendingCustom: { en: string; zh: string } | null = null;
		if (en || zh) {
			reasons.push(normalizeViolationReason({ en, ...(zh ? { zh } : {}) }));
			pendingCustom = { en, zh };
		}
		return { reasons, pendingCustom };
	}

	function parsePeriod(): number | undefined {
		const trimmed = periodValue.trim();
		if (!trimmed) return undefined;
		const parsed = Number.parseInt(trimmed, 10);
		if (!Number.isInteger(parsed) || parsed < 1 || parsed > 8) return undefined;
		return parsed;
	}

	async function handleSubmit(event: SubmitEvent) {
		event.preventDefault();
		if (!selectedClass || submitting) return;
		errorMessage = null;

		if (selectedStudents.length === 0) {
			errorMessage = 'Select at least one student.';
			return;
		}
		if (!/^\d{4}-\d{2}-\d{2}$/.test(incidentDate)) {
			errorMessage = 'Enter a valid date (YYYY-MM-DD).';
			return;
		}
		const { reasons, pendingCustom } = collectReasons();
		const reasonError = validateViolationReasons(reasons);
		if (reasonError) {
			errorMessage = reasonError;
			return;
		}
		const trimmedNote = note.trim();
		if (trimmedNote.length > MAX_VIOLATION_NOTE_LENGTH) {
			errorMessage = `Note must be at most ${MAX_VIOLATION_NOTE_LENGTH} characters.`;
			return;
		}

		const period = parsePeriod();
		submitting = true;
		try {
			if (pendingCustom && saveAsPreset) {
				const newPreset: CustomViolationReasonPreset = {
					id: makeId('cv'),
					en: pendingCustom.en,
					...(pendingCustom.zh ? { zh: pendingCustom.zh } : {})
				};
				await persistCustomPresets([...customPresets, newPreset]);
			}

			if (mode === 'record') {
				if (!selectedClass.semesterId) {
					errorMessage = 'No semester resolved for this class, so violations cannot be recorded.';
					return;
				}
				const response = await client.mutation(api.esl.classroom.issueManualViolations, {
					classId: selectedClass._id,
					semesterId: selectedClass.semesterId,
					studentIds: selectedStudents.map((s) => s._id),
					reasons,
					incidentDate,
					...(period !== undefined ? { period } : {}),
					...(trimmedNote ? { note: trimmedNote } : {})
				});
				const results = response?.results ?? [];
				const queuedCount = results.filter((r) => r.kind === 'point').length;
				const officialCount = results.filter((r) => r.kind === 'official').length;
				onRecorded?.({ queuedCount, officialCount, classId: selectedClass._id });
				onClose();
				return;
			}

			const overrideParsed = Number.parseInt(printOnlyCountOverride, 10);
			const hasOverride =
				Number.isInteger(overrideParsed) && overrideParsed >= 1 && overrideParsed <= pointCap;
			const now = Date.now();
			const drafts: PrintOnlySlipDraft[] = selectedStudents.map((student, idx) => ({
				id: makeId(`po-${idx}`),
				classId: selectedClass._id,
				className: selectedClass.name,
				studentId: student._id,
				chineseName: student.chineseName,
				...(student.englishName ? { englishName: student.englishName } : {}),
				schoolStudentId: student.schoolStudentId,
				homeroom: student.homeroom,
				teacherName: selectedClass.teacherName || fallbackTeacherName,
				reasons: reasons.map((r) => ({ ...r })),
				incidentDate,
				...(period !== undefined ? { period } : {}),
				...(trimmedNote ? { note: trimmedNote } : {}),
				timesRecorded: hasOverride
					? overrideParsed
					: Math.min(pointCap, Math.max(1, student.activeViolationCount + 1)),
				pointCap,
				createdAt: now + idx
			}));
			const merged = appendPrintOnlyDrafts(viewerId, drafts);
			onPrintOnlyAdded?.(merged, drafts.length);
			onClose();
		} catch (error) {
			errorMessage = error instanceof Error ? error.message : 'Failed to create violation.';
		} finally {
			submitting = false;
		}
	}

	function handleKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape' && !submitting) {
			event.preventDefault();
			onClose();
		}
	}
</script>

<svelte:window onkeydown={handleKeydown} />

<div class="fixed inset-0 z-1200 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs">
	<button
		type="button"
		class="absolute inset-0 cursor-default"
		aria-label="Close new violation dialog"
		tabindex="-1"
		onclick={onClose}
	></button>

	<div
		role="dialog"
		aria-modal="true"
		aria-labelledby="create-violation-title"
		data-testid="create-violation.dialog"
		class="border-border bg-background relative flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border shadow-2xl"
	>
		<form onsubmit={handleSubmit} class="flex min-h-0 flex-1 flex-col overflow-hidden">
			<header class="border-border flex items-start justify-between gap-3 border-b px-5 py-3.5">
				<div>
					<h2 id="create-violation-title" class="text-base font-bold">New Violation / Slip</h2>
					<p class="text-muted-foreground text-xs">
						Select student(s) and reason(s) to record a violation and queue a JIS B5 slip.
					</p>
				</div>
				<button
					type="button"
					class="text-muted-foreground hover:bg-muted hover:text-foreground inline-flex size-8 items-center justify-center rounded-md"
					aria-label="Close"
					onclick={onClose}
				>
					<X class="size-4" />
				</button>
			</header>

			<div class="flex flex-col gap-4 overflow-y-auto px-5 py-4">
				{#if errorMessage}
					<div
						role="alert"
						data-testid="create-violation.error"
						class="border-destructive/40 bg-destructive/10 text-destructive rounded-md border px-3 py-2 text-xs"
					>
						{errorMessage}
					</div>
				{/if}

				<!-- Mode Toggle -->
				<div role="radiogroup" aria-label="Submission mode" class="grid grid-cols-2 gap-2">
					<button
						type="button"
						role="radio"
						aria-checked={mode === 'record'}
						data-testid="create-violation.mode-record"
						class={[
							'flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors',
							mode === 'record'
								? 'border-emerald-600 bg-emerald-50 text-emerald-900 dark:border-emerald-500 dark:bg-emerald-950/50 dark:text-emerald-100'
								: 'border-border bg-muted/40 text-muted-foreground hover:text-foreground'
						]}
						onclick={() => {
							mode = 'record';
							errorMessage = null;
						}}
					>
						<Check class="size-3.5" />
						Record &amp; queue slip
					</button>
					<button
						type="button"
						role="radio"
						aria-checked={mode === 'print_only'}
						data-testid="create-violation.mode-print-only"
						class={[
							'flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors',
							mode === 'print_only'
								? 'border-amber-600 bg-amber-50 text-amber-950 dark:border-amber-500 dark:bg-amber-950/50 dark:text-amber-100'
								: 'border-border bg-muted/40 text-muted-foreground hover:text-foreground'
						]}
						onclick={() => {
							mode = 'print_only';
							errorMessage = null;
						}}
					>
						<Printer class="size-3.5" />
						Print only (don't record)
					</button>
				</div>

				<!-- Class, Date & Period -->
				{#if availableSlots.length > 0}
					<div class="grid gap-3 sm:grid-cols-2">
						<label class="flex flex-col gap-1 text-xs font-medium">
							<span class="text-muted-foreground">Class</span>
							{#if lockClass || classes.length <= 1}
								<div
									class="border-input bg-muted/40 flex h-9 items-center rounded-md border px-2.5 text-sm font-medium"
								>
									{selectedClass?.name ?? '—'}
								</div>
							{:else}
								<select
									value={selectedClass?._id ?? ''}
									data-testid="create-violation.class-select"
									class="border-input bg-background h-9 rounded-md border px-2.5 text-sm"
									onchange={(e) => handleClassChange(e.currentTarget.value as Id<'esl_classes'>)}
								>
									{#each classes as cls (cls._id)}
										<option value={cls._id}>{cls.name}</option>
									{/each}
								</select>
							{/if}
						</label>

						<label class="flex flex-col gap-1 text-xs font-medium">
							<span class="text-muted-foreground">Date &amp; Period</span>
							<select
								value={slotSelection}
								data-testid="create-violation.date-period"
								class="border-input bg-background h-9 rounded-md border px-2.5 text-sm tabular-nums"
								onchange={(e) => handleSlotSelectionChange(e.currentTarget.value)}
							>
								{#if partitionedSlots.pastAndToday.length > 0}
									<optgroup label="Today & Past">
										{#each partitionedSlots.pastAndToday as slot (encodeScheduledSlotKey(slot))}
											<option value={encodeScheduledSlotKey(slot)}>
												{formatScheduledSlotLabel(slot, todayDate)}
											</option>
										{/each}
									</optgroup>
								{/if}
								{#if partitionedSlots.upcoming.length > 0}
									<optgroup label="Upcoming">
										{#each partitionedSlots.upcoming as slot (encodeScheduledSlotKey(slot))}
											<option value={encodeScheduledSlotKey(slot)}>
												{formatScheduledSlotLabel(slot, todayDate)}
											</option>
										{/each}
									</optgroup>
								{/if}
								<option value={CUSTOM_SLOT_VALUE}>Other date &amp; period…</option>
							</select>
						</label>
					</div>

					{#if slotSelection === CUSTOM_SLOT_VALUE}
						<div class="grid gap-3 sm:grid-cols-2">
							<label class="flex flex-col gap-1 text-xs font-medium">
								<span class="text-muted-foreground">Date</span>
								<input
									type="date"
									value={incidentDate}
									data-testid="create-violation.date"
									class="border-input bg-background h-9 rounded-md border px-2.5 text-sm"
									oninput={(e) => handleDateChange(e.currentTarget.value)}
								/>
							</label>

							<label class="flex flex-col gap-1 text-xs font-medium">
								<span class="text-muted-foreground">Period</span>
								<select
									bind:value={periodValue}
									data-testid="create-violation.period"
									class="border-input bg-background h-9 rounded-md border px-2.5 text-sm"
								>
									<option value="">None</option>
									{#each [1, 2, 3, 4, 5, 6, 7, 8] as p (p)}
										<option value={String(p)}>P{p}</option>
									{/each}
								</select>
							</label>
						</div>
					{/if}
				{:else}
					<div class="grid gap-3 sm:grid-cols-3">
						<label class="flex flex-col gap-1 text-xs font-medium">
							<span class="text-muted-foreground">Class</span>
							{#if lockClass || classes.length <= 1}
								<div
									class="border-input bg-muted/40 flex h-9 items-center rounded-md border px-2.5 text-sm font-medium"
								>
									{selectedClass?.name ?? '—'}
								</div>
							{:else}
								<select
									value={selectedClass?._id ?? ''}
									data-testid="create-violation.class-select"
									class="border-input bg-background h-9 rounded-md border px-2.5 text-sm"
									onchange={(e) => handleClassChange(e.currentTarget.value as Id<'esl_classes'>)}
								>
									{#each classes as cls (cls._id)}
										<option value={cls._id}>{cls.name}</option>
									{/each}
								</select>
							{/if}
						</label>

						<label class="flex flex-col gap-1 text-xs font-medium">
							<span class="text-muted-foreground">Date</span>
							<input
								type="date"
								value={incidentDate}
								data-testid="create-violation.date"
								class="border-input bg-background h-9 rounded-md border px-2.5 text-sm"
								oninput={(e) => handleDateChange(e.currentTarget.value)}
							/>
						</label>

						<label class="flex flex-col gap-1 text-xs font-medium">
							<span class="text-muted-foreground">Period</span>
							<select
								bind:value={periodValue}
								data-testid="create-violation.period"
								class="border-input bg-background h-9 rounded-md border px-2.5 text-sm"
							>
								<option value="">None</option>
								{#each [1, 2, 3, 4, 5, 6, 7, 8] as p (p)}
									<option value={String(p)}>P{p}</option>
								{/each}
							</select>
						</label>
					</div>
				{/if}

				{#if mode === 'print_only'}
					<label class="flex flex-col gap-1 text-xs font-medium">
						<span class="text-muted-foreground">
							Times recorded (登記次數) override — leave blank for each student's next count (1–{pointCap})
						</span>
						<select
							bind:value={printOnlyCountOverride}
							data-testid="create-violation.print-only-count"
							class="border-input bg-background h-9 w-56 rounded-md border px-2.5 text-sm"
						>
							<option value="">Auto (active count + 1)</option>
							{#each Array.from({ length: pointCap }, (_, idx) => idx + 1) as n (n)}
								<option value={String(n)}>{n} / {pointCap}</option>
							{/each}
						</select>
					</label>
				{/if}

				<!-- Student Selector -->
				<div class="flex flex-col gap-2">
					<div class="flex flex-wrap items-center justify-between gap-2">
						<span class="text-xs font-semibold">
							Students ({selectedStudents.length} selected)
						</span>
						<div class="flex items-center gap-2">
							<button
								type="button"
								class="text-xs font-medium text-emerald-700 hover:underline dark:text-emerald-300"
								onclick={selectAllVisibleStudents}
							>
								Select visible
							</button>
							<button
								type="button"
								class="text-muted-foreground hover:text-foreground text-xs hover:underline"
								onclick={clearStudents}
							>
								Clear
							</button>
						</div>
					</div>

					<div class="relative">
						<Search
							class="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2"
						/>
						<input
							type="search"
							bind:value={studentSearch}
							placeholder="Filter by Chinese/English name, ID, or homeroom…"
							aria-label="Filter students"
							data-testid="create-violation.student-search"
							class="border-input bg-background h-8 w-full rounded-md border pr-3 pl-8 text-xs"
						/>
					</div>

					<div class="border-border max-h-44 overflow-y-auto rounded-md border">
						{#if filteredStudents.length === 0}
							<p class="text-muted-foreground p-3 text-center text-xs">No matching students.</p>
						{:else}
							<ul class="divide-border divide-y">
								{#each filteredStudents as student (student._id)}
									{const checked = $derived(selectedStudentIds.has(student._id))}
									{const atCap = $derived(student.activeViolationCount >= pointCap)}
									<li>
										<label
											class={[
												'flex cursor-pointer items-center justify-between gap-2 px-3 py-2 text-xs transition-colors',
												checked ? 'bg-emerald-50/70 dark:bg-emerald-950/30' : 'hover:bg-muted/40'
											]}
										>
											<span class="flex min-w-0 items-center gap-2">
												<input
													type="checkbox"
													{checked}
													class="size-4 shrink-0"
													data-testid={`create-violation.student.${student._id}`}
													onchange={() => toggleStudent(student._id)}
												/>
												<span class="truncate font-medium">
													{student.chineseName}
													{#if student.englishName}
														/ {student.englishName}
													{/if}
												</span>
												<span class="text-muted-foreground shrink-0">{student.schoolStudentId}</span
												>
												{#if student.homeroom}
													<span class="text-muted-foreground shrink-0">· {student.homeroom}</span>
												{/if}
											</span>
											<Badge
												variant={atCap ? 'destructive' : 'outline'}
												class="shrink-0 text-[10px]"
											>
												{atCap
													? `${student.activeViolationCount}/${pointCap} → Official`
													: `${student.activeViolationCount}/${pointCap}`}
											</Badge>
										</label>
									</li>
								{/each}
							</ul>
						{/if}
					</div>
				</div>

				{#if mode === 'record' && atCapStudents.length > 0}
					<div
						data-testid="create-violation.official-warning-notice"
						class="flex items-start gap-2 rounded-md border border-amber-400 bg-amber-50 px-3 py-2 text-xs text-amber-950 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100"
					>
						<AlertTriangle class="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-300" />
						<span>
							<strong>{atCapStudents.length}</strong> selected
							{atCapStudents.length === 1 ? 'student is' : 'students are'} already at the violation cap
							({pointCap}). Recording will log an <strong>Official Warning (4th+)</strong> in the ledger
							and exclude them from Violation Slips (separate sheet coming later).
						</span>
					</div>
				{/if}

				<!-- Violation Reasons -->
				<div class="flex flex-col gap-2">
					<span class="text-xs font-semibold">Violation Reasons</span>

					<div class="flex flex-wrap gap-1.5">
						{#each builtInPresets as preset (preset.key)}
							{const active = $derived(selectedPresetKeys.has(preset.key))}
							<button
								type="button"
								aria-pressed={active}
								data-testid={`create-violation.preset.${presetSlug(preset.item.en)}`}
								class={[
									'rounded-full border px-2.5 py-1 text-xs transition-colors',
									active
										? 'border-emerald-600 bg-emerald-600 font-medium text-white'
										: 'border-border bg-background hover:bg-muted'
								]}
								onclick={() => togglePreset(preset.key)}
							>
								{formatViolationReasonLabel(preset.item)}
							</button>
						{/each}
						{#each dynamicThresholdPresets as preset (preset.key)}
							{const active = $derived(selectedPresetKeys.has(preset.key))}
							<button
								type="button"
								aria-pressed={active}
								data-testid={`create-violation.preset.${presetSlug(preset.item.en)}`}
								class={[
									'rounded-full border px-2.5 py-1 text-xs transition-colors',
									active
										? 'border-emerald-600 bg-emerald-600 font-medium text-white'
										: 'border-border bg-background hover:bg-muted'
								]}
								onclick={() => togglePreset(preset.key)}
							>
								{formatViolationReasonLabel(preset.item)}
							</button>
						{/each}
					</div>

					{#if customPresets.length > 0}
						<div class="flex flex-col gap-1">
							<span class="text-muted-foreground text-[11px]">Saved custom presets</span>
							<div class="flex flex-wrap gap-1.5">
								{#each customPresets as preset (preset.id)}
									{const key = $derived(`custom:${preset.id}`)}
									{const active = $derived(selectedPresetKeys.has(key))}
									<span
										class={[
											'inline-flex items-center overflow-hidden rounded-full border text-xs',
											active
												? 'border-emerald-600 bg-emerald-600 text-white'
												: 'border-border bg-background'
										]}
									>
										<button
											type="button"
											aria-pressed={active}
											data-testid={`create-violation.custom-preset.${preset.id}`}
											class="px-2.5 py-1 transition-colors"
											onclick={() => togglePreset(key)}
										>
											{formatViolationReasonLabel(preset)}
										</button>
										<button
											type="button"
											aria-label={`Delete preset ${preset.en || preset.zh}`}
											disabled={savingPreset}
											class={[
												'px-1.5 py-1 opacity-75 hover:opacity-100',
												active ? 'hover:bg-emerald-700' : 'hover:bg-muted'
											]}
											onclick={() => void handleDeleteCustomPreset(preset.id)}
										>
											<Trash2 class="size-3" />
										</button>
									</span>
								{/each}
							</div>
						</div>
					{/if}

					{#if inlineReasons.length > 0}
						<div class="flex flex-wrap gap-1.5">
							{#each inlineReasons as reason, idx (idx)}
								<span
									class="border-border bg-muted inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs"
								>
									{formatViolationReasonLabel(reason)}
									<button
										type="button"
										aria-label={`Remove ${reason.en || reason.zh}`}
										class="text-muted-foreground hover:text-foreground"
										onclick={() => removeInlineReason(idx)}
									>
										<X class="size-3" />
									</button>
								</span>
							{/each}
						</div>
					{/if}

					<div class="border-border bg-muted/20 flex flex-col gap-2 rounded-lg border p-3">
						<span class="text-muted-foreground text-[11px] font-medium">
							Add custom reason (Other / 其他)
						</span>
						<div class="grid gap-2 sm:grid-cols-2">
							<input
								type="text"
								bind:value={customEn}
								placeholder="English reason (e.g. Using phone)"
								aria-label="Custom reason in English"
								data-testid="create-violation.custom-en"
								class="border-input bg-background h-8 rounded-md border px-2.5 text-xs"
							/>
							<input
								type="text"
								bind:value={customZh}
								placeholder="中文原因 (例：上課滑手機)"
								aria-label="Custom reason in Chinese"
								data-testid="create-violation.custom-zh"
								class="border-input bg-background h-8 rounded-md border px-2.5 text-xs"
							/>
						</div>
						<div class="flex flex-wrap items-center justify-between gap-2">
							<label class="flex cursor-pointer items-center gap-1.5 text-xs">
								<input
									type="checkbox"
									bind:checked={saveAsPreset}
									data-testid="create-violation.save-preset"
									class="size-3.5"
								/>
								<span>Save as reusable preset</span>
							</label>
							<Button
								type="button"
								variant="outline"
								size="sm"
								disabled={savingPreset || (!customEn.trim() && !customZh.trim())}
								data-testid="create-violation.add-custom"
								onclick={() => void handleAddInlineReason()}
							>
								<Plus class="size-3.5" />
								Add reason
							</Button>
						</div>
					</div>
				</div>

				<!-- Optional Note -->
				<label class="flex flex-col gap-1 text-xs font-medium">
					<span class="text-muted-foreground">Optional note (printed on slip)</span>
					<input
						type="text"
						maxlength={MAX_VIOLATION_NOTE_LENGTH}
						bind:value={note}
						placeholder="Short detail for homeroom teacher & parents…"
						data-testid="create-violation.note"
						class="border-input bg-background h-9 rounded-md border px-2.5 text-xs"
					/>
				</label>
			</div>

			<footer class="border-border flex items-center justify-end gap-2 border-t px-5 py-3">
				<Button type="button" variant="outline" size="sm" onclick={onClose} disabled={submitting}>
					Cancel
				</Button>
				<Button
					type="submit"
					size="sm"
					disabled={submitting || !selectedClass}
					data-testid="create-violation.submit"
				>
					{#if mode === 'record'}
						<Check class="size-3.5" />
						{submitting ? 'Saving…' : 'Record & Queue Slip'}
					{:else}
						<Printer class="size-3.5" />
						{submitting ? 'Adding…' : 'Add to Print Preview'}
					{/if}
				</Button>
			</footer>
		</form>
	</div>
</div>
