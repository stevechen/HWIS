<script lang="ts">
	import { untrack } from 'svelte';
	import { useConvexClient } from 'convex-svelte';
	import { api } from '$convex/_generated/api';
	import type { Id } from '$convex/_generated/dataModel';
	import {
		MAX_POWER_OVERRIDE_LABEL_LENGTH,
		cloneWeeklyPowerSchedule,
		toTaipeiDateParts,
		validatePowerOverrideInput,
		validateWeeklyPowerSchedule,
		type PowerOverrideKind,
		type PowerOverrideTargetScope,
		type WeeklyPowerSchedule
	} from '$convex/shared/display_power';
	import { humanConvexErrorMessage } from '$lib/convex-error';
	import { Button } from '$lib/components/ui/button';
	import * as Card from '$lib/components/ui/card';
	import { Badge } from '$lib/components/ui/badge';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { CalendarClock, ChevronDown, ChevronRight, Pencil, Trash2 } from '@lucide/svelte';
	import WeeklyPowerScheduleEditor from './WeeklyPowerScheduleEditor.svelte';
	import type {
		AdminDisplay,
		AdminPowerOverride,
		AdminPowerState,
		AdminDisplayPowerConfig
	} from './types';

	type Props = {
		displays: readonly AdminDisplay[];
		powerState: AdminPowerState;
		nowMs: number;
		onFeedback: (result: { error?: string; success?: string }) => void;
	};

	let { displays, powerState, nowMs, onFeedback }: Props = $props();

	const client = useConvexClient();

	// --- Global Default schedule editor ---
	let globalEnabled = $state(untrack(() => powerState.globalSchedule.enabled));
	let globalDays = $state<WeeklyPowerSchedule>(
		untrack(() => cloneWeeklyPowerSchedule(powerState.globalSchedule.days))
	);
	let globalError = $state('');
	let isSavingGlobal = $state(false);
	let lastSyncedUpdatedAt = $state(untrack(() => powerState.globalSchedule.updatedAt));

	$effect(() => {
		if (powerState.globalSchedule.updatedAt !== lastSyncedUpdatedAt) {
			lastSyncedUpdatedAt = powerState.globalSchedule.updatedAt;
			globalEnabled = powerState.globalSchedule.enabled;
			globalDays = cloneWeeklyPowerSchedule(powerState.globalSchedule.days);
		}
	});

	async function handleSaveGlobal() {
		globalError = '';
		onFeedback({});
		let validated: WeeklyPowerSchedule;
		try {
			validated = validateWeeklyPowerSchedule(globalDays);
		} catch (err) {
			globalError =
				err instanceof Error ? err.message : 'Enter valid power hours for every enabled day.';
			return;
		}
		isSavingGlobal = true;
		try {
			await client.mutation(api.displayPower.saveGlobalSchedule, {
				enabled: globalEnabled,
				days: validated
			});
			onFeedback({
				success: globalEnabled
					? 'Saved and enabled Global Default TV power schedule.'
					: 'Saved Global Default TV power schedule (currently disabled — check Enable to activate).'
			});
		} catch (err) {
			onFeedback({
				error:
					err instanceof Error
						? humanConvexErrorMessage(err)
						: 'Failed to save global power schedule.'
			});
		} finally {
			isSavingGlobal = false;
		}
	}

	// --- Date overrides ---
	const todayTaipeiDateStr = $derived(toTaipeiDateParts(nowMs).dateStr);
	const displayById = $derived(new Map(displays.map((d) => [d._id, d])));
	const configByDisplayId = $derived(
		new Map<string, AdminDisplayPowerConfig>(powerState.configs.map((c) => [c.displayId, c]))
	);
	const activeDisplays = $derived(displays.filter((d) => d.status === 'active'));
	const targetableDisplays = $derived(
		activeDisplays.filter(
			(d) => (configByDisplayId.get(d._id)?.scheduleMode ?? 'inherit') !== 'manual'
		)
	);
	const manualOnlyDisplays = $derived(
		activeDisplays.filter((d) => configByDisplayId.get(d._id)?.scheduleMode === 'manual')
	);

	const activeOverrides = $derived(
		powerState.overrides
			.filter((o) => o.endDate >= todayTaipeiDateStr)
			.sort((a, b) => a.startDate.localeCompare(b.startDate))
	);
	const pastOverrides = $derived(
		powerState.overrides
			.filter((o) => o.endDate < todayTaipeiDateStr)
			.sort((a, b) => b.startDate.localeCompare(a.startDate))
	);

	let editingOverrideId = $state<Id<'display_power_overrides'> | null>(null);
	let formStartDate = $state('');
	let formEndDate = $state('');
	let formKind = $state<PowerOverrideKind>('off');
	let formOnTime = $state('08:00');
	let formOffTime = $state('12:00');
	let formLabel = $state('');
	let formTargetScope = $state<PowerOverrideTargetScope>('all');
	let formDisplayIds = $state<Id<'displays'>[]>([]);
	let overrideError = $state('');
	let isSubmittingOverride = $state(false);
	let deletingOverrideId = $state<Id<'display_power_overrides'> | null>(null);
	let pastExpanded = $state(false);

	function handleKindChange(value: string) {
		if (value === 'off' || value === 'custom') formKind = value;
	}

	function handleTargetScopeChange(value: string) {
		if (value === 'all' || value === 'displays') formTargetScope = value;
	}

	function toggleOverrideDisplay(displayId: Id<'displays'>) {
		if (formDisplayIds.includes(displayId)) {
			formDisplayIds = formDisplayIds.filter((id) => id !== displayId);
		} else {
			formDisplayIds = [...formDisplayIds, displayId];
		}
	}

	function resetOverrideForm() {
		editingOverrideId = null;
		formStartDate = '';
		formEndDate = '';
		formKind = 'off';
		formOnTime = '08:00';
		formOffTime = '12:00';
		formLabel = '';
		formTargetScope = 'all';
		formDisplayIds = [];
		overrideError = '';
	}

	function startEditOverride(override: AdminPowerOverride) {
		editingOverrideId = override._id;
		formStartDate = override.startDate;
		formEndDate = override.endDate;
		formKind = override.kind;
		formOnTime = override.onTime ?? '08:00';
		formOffTime = override.offTime ?? '12:00';
		formLabel = override.label ?? '';
		formTargetScope = override.targetScope;
		formDisplayIds = override.displayIds.filter((id) =>
			targetableDisplays.some((d) => d._id === id)
		);
		overrideError = '';
		onFeedback({});
	}

	function overrideTitle(override: AdminPowerOverride): string {
		return override.label?.trim() || (override.kind === 'off' ? 'Stay Off' : 'Custom Hours');
	}

	function overrideWindowLabel(override: AdminPowerOverride): string {
		if (override.kind === 'off') return 'Stay Off';
		if (override.onTime && override.offTime) return `${override.onTime}–${override.offTime}`;
		return 'Custom Hours';
	}

	function overrideTargetLabel(override: AdminPowerOverride): string {
		if (override.targetScope === 'all') return 'All Scheduled Displays';
		const names = override.displayIds.map((id) => displayById.get(id)?.name ?? 'Unknown Display');
		return names.length > 0 ? names.join(', ') : 'Specific Displays';
	}

	async function handleSubmitOverride(event: SubmitEvent) {
		event.preventDefault();
		overrideError = '';
		onFeedback({});

		const raw = {
			startDate: formStartDate,
			endDate: formEndDate,
			kind: formKind,
			...(formKind === 'custom' ? { onTime: formOnTime, offTime: formOffTime } : {}),
			...(formLabel.trim() ? { label: formLabel.trim() } : {}),
			targetScope: formTargetScope,
			displayIds: formTargetScope === 'displays' ? formDisplayIds : []
		};

		let validated;
		try {
			validated = validatePowerOverrideInput(raw);
		} catch (err) {
			overrideError =
				err instanceof Error ? err.message : 'Enter valid dates and hours for this override.';
			return;
		}

		isSubmittingOverride = true;
		try {
			if (editingOverrideId) {
				await client.mutation(api.displayPower.updateOverride, {
					overrideId: editingOverrideId,
					...validated
				});
				onFeedback({ success: 'Updated TV power date override.' });
			} else {
				await client.mutation(api.displayPower.createOverride, validated);
				onFeedback({ success: 'Added TV power date override.' });
			}
			resetOverrideForm();
		} catch (err) {
			onFeedback({
				error: err instanceof Error ? humanConvexErrorMessage(err) : 'Failed to save date override.'
			});
		} finally {
			isSubmittingOverride = false;
		}
	}

	async function handleDeleteOverride(overrideId: Id<'display_power_overrides'>) {
		overrideError = '';
		onFeedback({});
		deletingOverrideId = overrideId;
		try {
			await client.mutation(api.displayPower.deleteOverride, { overrideId });
			if (editingOverrideId === overrideId) resetOverrideForm();
			onFeedback({ success: 'Deleted TV power date override.' });
		} catch (err) {
			onFeedback({
				error:
					err instanceof Error ? humanConvexErrorMessage(err) : 'Failed to delete date override.'
			});
		} finally {
			deletingOverrideId = null;
		}
	}
</script>

<div class="space-y-6">
	<!-- Global Default TV Power Schedule -->
	<Card.Root data-testid="admin-slideshow.power-schedule-card">
		<Card.Header>
			<div class="flex flex-wrap items-center gap-2">
				<CalendarClock class="text-primary size-5" />
				<Card.Title>Global Default TV Power Schedule</Card.Title>
				{#if powerState.globalSchedule.enabled}
					<Badge class="border-transparent bg-emerald-600 text-white">Enabled</Badge>
				{:else}
					<Badge variant="secondary" class="border-transparent bg-amber-100 text-amber-900">
						Disabled
					</Badge>
				{/if}
			</div>
			<Card.Description>
				All times use <strong>Asia/Taipei</strong>. Displays set to Inherit Global Default follow
				these weekly windows. Changes made mid-day take effect at the next scheduled transition.
			</Card.Description>
		</Card.Header>
		<Card.Content class="space-y-4">
			<label class="flex items-center gap-2 text-sm font-medium">
				<input
					type="checkbox"
					aria-label="Enable Global Power Schedule (Asia/Taipei)"
					checked={globalEnabled}
					onchange={(e) => (globalEnabled = e.currentTarget.checked)}
					class="border-input text-primary size-4 rounded"
				/>
				<span>Enable Global Power Schedule (Asia/Taipei)</span>
			</label>

			{#if !globalEnabled}
				<p
					class="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900"
					data-testid="admin-slideshow.global-power-disabled-note"
				>
					Global schedule is currently disabled. Check the box above and click Save Global Schedule
					so displays set to Inherit Global Default turn on and off automatically.
				</p>
			{/if}

			<WeeklyPowerScheduleEditor
				days={globalDays}
				onChange={(next) => {
					globalDays = next;
				}}
			/>

			{#if globalError}
				<p
					class="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
					role="alert"
					data-testid="admin-slideshow.global-power-error"
				>
					{globalError}
				</p>
			{/if}

			<Button
				type="button"
				size="sm"
				disabled={isSavingGlobal}
				onclick={() => void handleSaveGlobal()}
			>
				{isSavingGlobal ? 'Saving...' : 'Save Global Schedule'}
			</Button>
		</Card.Content>
	</Card.Root>

	<!-- TV Power Date Overrides -->
	<Card.Root data-testid="admin-slideshow.power-overrides-card">
		<Card.Header>
			<div class="flex items-center gap-2">
				<CalendarClock class="text-primary size-5" />
				<Card.Title>TV Power Date Overrides</Card.Title>
			</div>
			<Card.Description>
				Override the weekly schedule for specific dates (Asia/Taipei), e.g. holidays or special
				events. Overrides target All Scheduled Displays or specific displays.
			</Card.Description>
		</Card.Header>
		<Card.Content class="space-y-5">
			<form onsubmit={handleSubmitOverride} class="space-y-4">
				<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
					<div class="space-y-1.5">
						<Label for="power-override-start">Start Date</Label>
						<input
							id="power-override-start"
							type="date"
							aria-label="Override start date"
							bind:value={formStartDate}
							required
							class="border-input bg-background flex h-9 w-full rounded-md border px-3 py-1 text-sm shadow-xs"
						/>
					</div>
					<div class="space-y-1.5">
						<Label for="power-override-end">End Date</Label>
						<input
							id="power-override-end"
							type="date"
							aria-label="Override end date"
							bind:value={formEndDate}
							required
							class="border-input bg-background flex h-9 w-full rounded-md border px-3 py-1 text-sm shadow-xs"
						/>
					</div>
				</div>

				<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
					<div class="space-y-1.5">
						<Label for="power-override-action">Action</Label>
						<select
							id="power-override-action"
							aria-label="Override action"
							value={formKind}
							onchange={(e) => handleKindChange(e.currentTarget.value)}
							class="border-input bg-background flex h-9 w-full rounded-md border px-3 py-1 text-sm shadow-xs"
						>
							<option value="off">Stay Off</option>
							<option value="custom">Custom Hours</option>
						</select>
					</div>
					<div class="space-y-1.5">
						<Label for="power-override-target-scope">Target Scope</Label>
						<select
							id="power-override-target-scope"
							aria-label="Override target scope"
							value={formTargetScope}
							onchange={(e) => handleTargetScopeChange(e.currentTarget.value)}
							class="border-input bg-background flex h-9 w-full rounded-md border px-3 py-1 text-sm shadow-xs"
						>
							<option value="all">All Scheduled Displays</option>
							<option value="displays">Specific Displays</option>
						</select>
					</div>
				</div>

				{#if formKind === 'custom'}
					<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
						<div class="space-y-1.5">
							<Label for="power-override-on">On Time</Label>
							<input
								id="power-override-on"
								type="time"
								aria-label="Override on time"
								bind:value={formOnTime}
								class="border-input bg-background flex h-9 w-full rounded-md border px-3 py-1 text-sm shadow-xs"
							/>
						</div>
						<div class="space-y-1.5">
							<Label for="power-override-off">Off Time</Label>
							<input
								id="power-override-off"
								type="time"
								aria-label="Override off time"
								bind:value={formOffTime}
								class="border-input bg-background flex h-9 w-full rounded-md border px-3 py-1 text-sm shadow-xs"
							/>
						</div>
					</div>
				{/if}

				<div class="space-y-1.5">
					<Label for="power-override-label">Label (optional)</Label>
					<Input
						id="power-override-label"
						aria-label="Override label"
						bind:value={formLabel}
						placeholder="e.g. Winter Break, Open House"
						maxlength={MAX_POWER_OVERRIDE_LABEL_LENGTH}
					/>
				</div>

				{#if formTargetScope === 'displays'}
					<div class="space-y-2 rounded-lg border p-3">
						<p class="text-xs font-medium">Choose Active Display(s)</p>
						{#if targetableDisplays.length === 0}
							<p class="text-muted-foreground text-xs">
								No scheduled active displays are available for display-specific overrides.
							</p>
						{:else}
							<div class="flex flex-wrap gap-3">
								{#each targetableDisplays as display (display._id)}
									<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
										<input
											type="checkbox"
											checked={formDisplayIds.includes(display._id)}
											onchange={() => toggleOverrideDisplay(display._id)}
											class="border-input text-primary size-4 rounded"
										/>
										<span>{display.name}</span>
									</label>
								{/each}
							</div>
						{/if}
						{#if manualOnlyDisplays.length > 0}
							<p
								class="text-muted-foreground text-xs"
								data-testid="admin-slideshow.override-manual-note"
							>
								{manualOnlyDisplays.map((d) => d.name).join(', ')}
								{manualOnlyDisplays.length === 1 ? 'is' : 'are'} set to Manual Only and cannot be targeted
								by date overrides.
							</p>
						{/if}
					</div>
				{/if}

				{#if overrideError}
					<p
						class="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
						role="alert"
					>
						{overrideError}
					</p>
				{/if}

				<div class="flex flex-wrap items-center gap-2">
					<Button type="submit" size="sm" disabled={isSubmittingOverride}>
						{isSubmittingOverride
							? 'Saving...'
							: editingOverrideId
								? 'Update Date Override'
								: 'Add Date Override'}
					</Button>
					{#if editingOverrideId}
						<Button type="button" variant="outline" size="sm" onclick={resetOverrideForm}>
							Cancel Edit
						</Button>
					{/if}
				</div>
			</form>

			<div class="space-y-3">
				<h3 class="text-sm font-semibold">
					Active &amp; Upcoming Overrides ({activeOverrides.length})
				</h3>
				{#if activeOverrides.length === 0}
					<p class="text-muted-foreground py-4 text-center text-sm">
						No active or upcoming date overrides.
					</p>
				{:else}
					<div class="divide-y">
						{#each activeOverrides as override (override._id)}
							{const title = $derived(overrideTitle(override))}
							<div
								class="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between"
								data-testid="admin-slideshow.power-override-row"
							>
								<div class="space-y-1">
									<div class="flex flex-wrap items-center gap-2">
										<span class="font-medium">{title}</span>
										<Badge variant="outline">{overrideWindowLabel(override)}</Badge>
										<Badge variant="secondary">{overrideTargetLabel(override)}</Badge>
									</div>
									<p class="text-muted-foreground text-xs">
										{override.startDate} &rarr; {override.endDate} (Asia/Taipei)
									</p>
								</div>
								<div class="flex items-center gap-1.5">
									<Button
										variant="outline"
										size="sm"
										aria-label={`Edit override ${title}`}
										onclick={() => startEditOverride(override)}
									>
										<Pencil class="size-4" />
									</Button>
									<Button
										variant="destructive"
										size="sm"
										disabled={deletingOverrideId === override._id}
										aria-label={`Delete override ${title}`}
										onclick={() => void handleDeleteOverride(override._id)}
									>
										<Trash2 class="size-4" />
									</Button>
								</div>
							</div>
						{/each}
					</div>
				{/if}
			</div>
		</Card.Content>
	</Card.Root>

	<!-- Collapsible Past Overrides -->
	{#if pastOverrides.length > 0}
		<Card.Root data-testid="admin-slideshow.past-power-overrides">
			<Card.Header class="py-3">
				<button
					type="button"
					onclick={() => (pastExpanded = !pastExpanded)}
					class="flex w-full items-center justify-between text-left"
					aria-expanded={pastExpanded}
				>
					<span class="flex items-center gap-2 text-sm font-semibold">
						{#if pastExpanded}
							<ChevronDown class="size-4" />
						{:else}
							<ChevronRight class="size-4" />
						{/if}
						Past Overrides ({pastOverrides.length})
					</span>
					<span class="text-muted-foreground text-xs">
						{pastExpanded ? 'Hide' : 'Show'}
					</span>
				</button>
			</Card.Header>
			{#if pastExpanded}
				<Card.Content class="pt-0">
					<div class="divide-y">
						{#each pastOverrides as override (override._id)}
							{const title = $derived(overrideTitle(override))}
							<div class="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
								<div class="space-y-1">
									<div class="flex flex-wrap items-center gap-2">
										<span class="text-muted-foreground font-medium">{title}</span>
										<Badge variant="outline">{overrideWindowLabel(override)}</Badge>
										<Badge variant="outline">{overrideTargetLabel(override)}</Badge>
									</div>
									<p class="text-muted-foreground text-xs">
										{override.startDate} &rarr; {override.endDate} (Asia/Taipei)
									</p>
								</div>
								<div class="flex items-center gap-1.5">
									<Button
										variant="destructive"
										size="sm"
										disabled={deletingOverrideId === override._id}
										aria-label={`Delete past override ${title}`}
										onclick={() => void handleDeleteOverride(override._id)}
									>
										<Trash2 class="size-4" />
									</Button>
								</div>
							</div>
						{/each}
					</div>
				</Card.Content>
			{/if}
		</Card.Root>
	{/if}
</div>
