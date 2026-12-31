<script lang="ts">
	import { useConvexClient } from 'convex-svelte';
	import { api } from '$convex/_generated/api';
	import type { Id } from '$convex/_generated/dataModel';
	import {
		filterEligibleSlides,
		formatTaipeiDateTimeDisplay,
		resolveActivePlaylistForDisplay,
		type ResolvedDisplaySchedule
	} from '$convex/shared/slideshow';
	import {
		buildDisplayPowerPayload,
		classifyDisplayPowerHealth,
		evaluateEffectivePowerState,
		toTaipeiDateParts,
		type DayKey,
		type DisplayPowerConfigPayload,
		type DisplayPowerHealth,
		type EffectivePowerState,
		type PowerCommandAction,
		type PowerScheduleTransition,
		type WeeklyPowerSchedule
	} from '$convex/shared/display_power';
	import { humanConvexErrorMessage } from '$lib/convex-error';
	import { Button } from '$lib/components/ui/button';
	import * as Card from '$lib/components/ui/card';
	import { Badge } from '$lib/components/ui/badge';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { Power, PowerOff, RefreshCw, ShieldOff, Tv } from '@lucide/svelte';
	import BulkPowerConfirmDialog from './BulkPowerConfirmDialog.svelte';
	import CustomPowerScheduleDialog from './CustomPowerScheduleDialog.svelte';
	import PowerScheduleCard from './PowerScheduleCard.svelte';
	import {
		createEmptyAdminPowerState,
		type AdminDisplay,
		type AdminPlaylist,
		type AdminPowerState,
		type AdminSchedule,
		type BoardFlags
	} from './types';

	type Props = {
		displays: readonly AdminDisplay[];
		playlists: readonly AdminPlaylist[];
		schedules: readonly AdminSchedule[];
		boards: BoardFlags;
		isLoading: boolean;
		nowMs: number;
		onFeedback: (result: { error?: string; success?: string }) => void;
		powerState?: AdminPowerState;
		powerLoading?: boolean;
		powerError?: string | null;
	};

	let {
		displays,
		playlists,
		schedules,
		boards,
		isLoading,
		nowMs,
		onFeedback,
		powerState,
		powerLoading = false,
		powerError = null
	}: Props = $props();

	const client = useConvexClient();

	const adminPower = $derived(powerState ?? createEmptyAdminPowerState());
	const activeDisplays = $derived(displays.filter((d) => d.status === 'active'));

	const DAY_SHORT_LABEL: Record<DayKey, string> = {
		mon: 'Mon',
		tue: 'Tue',
		wed: 'Wed',
		thu: 'Thu',
		fri: 'Fri',
		sat: 'Sat',
		sun: 'Sun'
	};

	let pairingCode = $state('');
	let displayName = $state('');
	let isApproving = $state(false);
	let revokingId = $state<Id<'displays'> | null>(null);
	let updatingDisplayId = $state<Id<'displays'> | null>(null);
	let updatingPowerScheduleId = $state<Id<'displays'> | null>(null);
	let sendingCommand = $state<{ displayId: Id<'displays'>; action: PowerCommandAction } | null>(
		null
	);

	let bulkDialogOpen = $state(false);
	let bulkAction = $state<'on' | 'off' | null>(null);
	let isBulkSubmitting = $state(false);

	let customDialogOpen = $state(false);
	let customDialogDisplay = $state<AdminDisplay | null>(null);
	let isSavingCustom = $state(false);

	const playlistById = $derived(new Map(playlists.map((p) => [p._id, p])));
	const globalDefault = $derived(playlists.find((p) => p.isDefault) ?? playlists[0] ?? null);
	const powerConfigByDisplayId = $derived(
		new Map(adminPower.configs.map((config) => [config.displayId, config]))
	);
	const powerStateByDisplayId = $derived(
		new Map(adminPower.states.map((state) => [state.displayId, state]))
	);

	const customDialogDays = $derived.by<WeeklyPowerSchedule>(() => {
		const display = customDialogDisplay;
		if (!display) return adminPower.globalSchedule.days;
		const config = powerConfigByDisplayId.get(display._id);
		return config?.customDays ?? adminPower.globalSchedule.days;
	});

	const resolvedSchedules = $derived.by<ResolvedDisplaySchedule[]>(() => {
		const list: ResolvedDisplaySchedule[] = [];
		for (const s of schedules) {
			const pl = playlistById.get(s.playlistId);
			if (!pl) continue;
			list.push({
				id: s._id,
				playlistId: pl._id,
				playlistName: pl.name,
				targetScope: s.targetScope,
				displayIds: s.displayIds,
				startAt: s.startAt,
				endAt: s.endAt,
				slides: pl.slides
			});
		}
		return list;
	});

	function formatTimestamp(ms: number | null | undefined): string {
		if (!ms) return 'Never';
		return new Date(ms).toLocaleString();
	}

	function formatTaipeiClock(ms: number): string {
		return formatTaipeiDateTimeDisplay(ms).slice(11, 16);
	}

	function formatTaipeiTimeLabel(ms: number): string {
		const { dayKey } = toTaipeiDateParts(ms);
		return `${DAY_SHORT_LABEL[dayKey]} ${formatTaipeiClock(ms)}`;
	}

	function buildPowerPayload(display: AdminDisplay): DisplayPowerConfigPayload {
		const config = powerConfigByDisplayId.get(display._id) ?? null;
		return buildDisplayPowerPayload({
			displayId: display._id,
			globalEnabled: adminPower.globalSchedule.enabled,
			globalDays: adminPower.globalSchedule.days,
			globalUpdatedAt: adminPower.globalSchedule.updatedAt,
			config,
			overrides: adminPower.overrides.map((row) => ({
				id: row._id,
				startDate: row.startDate,
				endDate: row.endDate,
				kind: row.kind,
				...(row.onTime !== undefined ? { onTime: row.onTime } : {}),
				...(row.offTime !== undefined ? { offTime: row.offTime } : {}),
				...(row.label !== undefined ? { label: row.label } : {}),
				targetScope: row.targetScope,
				displayIds: row.displayIds
			}))
		});
	}

	function powerHealthFor(display: AdminDisplay): DisplayPowerHealth {
		const config = powerConfigByDisplayId.get(display._id) ?? null;
		return classifyDisplayPowerHealth({
			status: display.status,
			lastSeenAt: display.lastSeenAt,
			powerState: powerStateByDisplayId.get(display._id) ?? null,
			lastCommand: config?.lastCommand ?? null,
			payload: buildPowerPayload(display),
			nowMs
		});
	}

	function effectivePowerFor(display: AdminDisplay): EffectivePowerState {
		return evaluateEffectivePowerState(buildPowerPayload(display), nowMs, { context: 'live' });
	}

	function manualOnBadgeLabel(effective: EffectivePowerState): string {
		const cutoff =
			effective.overrideUntil !== null ? formatTaipeiClock(effective.overrideUntil) : 'Manual';
		return `Manual On · Auto-off ${cutoff}`;
	}

	function manualOffBadgeLabel(effective: EffectivePowerState): string {
		const resume =
			effective.overrideUntil !== null
				? formatTaipeiDateTimeDisplay(effective.overrideUntil)
				: 'Manual';
		return `Manual Off · Resumes ${resume}`;
	}

	function nextTransitionBadgeLabel(transition: PowerScheduleTransition): string {
		return `Next ${transition.target === 'on' ? 'On' : 'Off'} ${formatTaipeiTimeLabel(transition.at)}`;
	}

	function commandFailureLabel(health: DisplayPowerHealth): string {
		return `Command failed: ${health.commandError ?? 'Unknown error'}`;
	}

	function describeCurrentlyPlaying(display: AdminDisplay): {
		label: string;
		variant: 'schedule' | 'default' | 'standby';
	} {
		const assigned = display.defaultPlaylistId
			? (playlistById.get(display.defaultPlaylistId) ?? globalDefault)
			: globalDefault;
		const resolved = resolveActivePlaylistForDisplay({
			displayId: display._id,
			defaultPlaylist: assigned
				? {
						playlistId: assigned._id,
						playlistName: assigned.name,
						slides: assigned.slides
					}
				: null,
			schedules: resolvedSchedules,
			nowMs
		});
		const eligibleSlides = filterEligibleSlides(resolved.slides, boards);
		if (eligibleSlides.length === 0) {
			return {
				label: 'Standby (No active slides)',
				variant: 'standby'
			};
		}
		if (resolved.source === 'schedule' && resolved.activeSchedule) {
			return {
				label: `Playing: ${resolved.playlistName} (Scheduled until ${formatTaipeiDateTimeDisplay(resolved.activeSchedule.endAt)})`,
				variant: 'schedule'
			};
		}
		if (resolved.source === 'default' && resolved.playlistName) {
			return {
				label: `Playing: ${resolved.playlistName} (Default)`,
				variant: 'default'
			};
		}
		return {
			label: 'Standby (No active slides)',
			variant: 'standby'
		};
	}

	async function handleApprovePairing(event: SubmitEvent) {
		event.preventDefault();
		onFeedback({});

		const code = pairingCode.trim();
		const name = displayName.trim();
		if (!code || !name) {
			onFeedback({ error: 'Enter both the 6-digit pairing code and a display name.' });
			return;
		}

		isApproving = true;
		try {
			const result = await client.mutation(api.displays.approvePairing, { code, name });
			onFeedback({ success: `Paired "${result.name}". The screen will connect automatically.` });
			pairingCode = '';
			displayName = '';
		} catch (err) {
			onFeedback({
				error:
					err instanceof Error ? humanConvexErrorMessage(err) : 'Failed to approve pairing code.'
			});
		} finally {
			isApproving = false;
		}
	}

	async function handleChangeDefaultPlaylist(display: AdminDisplay, rawValue: string) {
		onFeedback({});
		const nextPlaylistId = rawValue ? (rawValue as Id<'slideshow_playlists'>) : null;
		updatingDisplayId = display._id;
		try {
			await client.mutation(api.displays.setDefaultPlaylist, {
				displayId: display._id,
				playlistId: nextPlaylistId
			});
			const label = nextPlaylistId
				? (playlistById.get(nextPlaylistId)?.name ?? 'selected playlist')
				: `Global Default (${globalDefault?.name ?? 'Default Playlist'})`;
			onFeedback({ success: `Updated "${display.name}" default playlist to "${label}".` });
		} catch (err) {
			onFeedback({
				error:
					err instanceof Error
						? humanConvexErrorMessage(err)
						: 'Failed to update display default playlist.'
			});
		} finally {
			updatingDisplayId = null;
		}
	}

	async function handleRevoke(displayId: Id<'displays'>, name: string) {
		onFeedback({});
		revokingId = displayId;
		try {
			await client.mutation(api.displays.revoke, { displayId });
			onFeedback({ success: `Revoked "${name}". The screen has been disconnected.` });
		} catch (err) {
			onFeedback({
				error: err instanceof Error ? humanConvexErrorMessage(err) : 'Failed to revoke display.'
			});
		} finally {
			revokingId = null;
		}
	}

	async function handleSendCommand(display: AdminDisplay, action: PowerCommandAction) {
		onFeedback({});
		sendingCommand = { displayId: display._id, action };
		try {
			await client.mutation(api.displayPower.sendCommand, { displayId: display._id, action });
			const label = action === 'on' ? 'Turn On' : action === 'off' ? 'Turn Off' : 'Refresh Status';
			onFeedback({ success: `${label} command sent to "${display.name}".` });
		} catch (err) {
			onFeedback({
				error: err instanceof Error ? humanConvexErrorMessage(err) : 'Failed to send power command.'
			});
		} finally {
			sendingCommand = null;
		}
	}

	function isCommandPendingFor(displayId: Id<'displays'>, action: PowerCommandAction): boolean {
		return sendingCommand?.displayId === displayId && sendingCommand?.action === action;
	}

	function openBulkDialog(action: 'on' | 'off') {
		bulkAction = action;
		bulkDialogOpen = true;
	}

	async function handleConfirmBulk() {
		if (!bulkAction) return;
		const action = bulkAction;
		onFeedback({});
		isBulkSubmitting = true;
		try {
			const result = await client.mutation(api.displayPower.sendBulkCommand, { action });
			bulkDialogOpen = false;
			onFeedback({
				success: `Sent Turn ${action === 'on' ? 'On' : 'Off'} to ${result.count} active display(s).`
			});
		} catch (err) {
			onFeedback({
				error:
					err instanceof Error ? humanConvexErrorMessage(err) : 'Failed to send bulk power command.'
			});
		} finally {
			isBulkSubmitting = false;
		}
	}

	function openCustomScheduleDialog(display: AdminDisplay) {
		customDialogDisplay = display;
		customDialogOpen = true;
	}

	async function handleScheduleModeChange(display: AdminDisplay, action: 'inherit' | 'manual') {
		onFeedback({});
		updatingPowerScheduleId = display._id;
		try {
			await client.mutation(api.displayPower.setDisplaySchedule, {
				displayId: display._id,
				mode: action
			});
			onFeedback({
				success: `Updated "${display.name}" power schedule to ${
					action === 'manual' ? 'Manual Only' : 'Inherit Global Default'
				}.`
			});
		} catch (err) {
			onFeedback({
				error:
					err instanceof Error
						? humanConvexErrorMessage(err)
						: 'Failed to update display power schedule.'
			});
		} finally {
			updatingPowerScheduleId = null;
		}
	}

	function handlePowerSelectChange(display: AdminDisplay, selectEl: HTMLSelectElement) {
		const value = selectEl.value;
		if (value === 'custom') {
			selectEl.value = powerConfigByDisplayId.get(display._id)?.scheduleMode ?? 'inherit';
			openCustomScheduleDialog(display);
			return;
		}
		if (value === 'inherit' || value === 'manual') {
			void handleScheduleModeChange(display, value);
		}
	}

	async function handleSaveCustomSchedule(days: WeeklyPowerSchedule) {
		const display = customDialogDisplay;
		if (!display) return;
		onFeedback({});
		isSavingCustom = true;
		try {
			await client.mutation(api.displayPower.setDisplaySchedule, {
				displayId: display._id,
				mode: 'custom',
				customDays: days
			});
			customDialogOpen = false;
			onFeedback({ success: `Saved custom power schedule for "${display.name}".` });
		} catch (err) {
			onFeedback({
				error:
					err instanceof Error
						? humanConvexErrorMessage(err)
						: 'Failed to save custom power schedule.'
			});
		} finally {
			isSavingCustom = false;
		}
	}
</script>

<div class="space-y-6" data-testid="admin-slideshow.displays-tab">
	<!-- Pair New Display Section -->
	<Card.Root>
		<Card.Header>
			<div class="flex items-center gap-2">
				<Tv class="text-primary size-5" />
				<Card.Title>Pair a New Display</Card.Title>
			</div>
			<Card.Description>
				Open <code class="bg-muted rounded px-1.5 py-0.5 text-xs">/display/slideshow</code> on the Raspberry
				Pi and enter the 6-digit code shown on screen.
			</Card.Description>
		</Card.Header>
		<Card.Content>
			<form onsubmit={handleApprovePairing} class="grid grid-cols-1 gap-4 md:grid-cols-3">
				<div class="space-y-1.5">
					<Label for="pairing-code">6-Digit Pairing Code</Label>
					<Input
						id="pairing-code"
						bind:value={pairingCode}
						placeholder="e.g. 482-917"
						autocomplete="off"
						required
					/>
				</div>
				<div class="space-y-1.5">
					<Label for="display-name">Display Name</Label>
					<Input
						id="display-name"
						bind:value={displayName}
						placeholder="e.g. Main Lobby TV"
						required
					/>
				</div>
				<div class="flex items-end">
					<Button type="submit" disabled={isApproving} class="w-full">
						{isApproving ? 'Approving...' : 'Approve Display'}
					</Button>
				</div>
			</form>
		</Card.Content>
	</Card.Root>

	<!-- Paired Displays Section -->
	<Card.Root>
		<Card.Header>
			<Card.Title>Paired Displays</Card.Title>
			<Card.Description>
				Assign each display its own Default Active playlist or inherit the Global Default. Control
				TV power remotely, choose each display's power schedule, and revoke displays when retired.
			</Card.Description>
		</Card.Header>
		<Card.Content>
			{#if activeDisplays.length > 0}
				<div
					class="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3"
					data-testid="admin-slideshow.bulk-power-controls"
				>
					<div class="space-y-0.5">
						<p class="text-xs font-medium">Bulk TV Power</p>
						<p class="text-muted-foreground text-xs">
							Broadcasts to all {activeDisplays.length} active display(s), including displays set to Manual
							Only.
						</p>
					</div>
					<div class="flex flex-wrap items-center gap-2">
						<Button variant="outline" size="sm" onclick={() => openBulkDialog('on')}>
							<Power class="mr-1.5 size-4" />
							All TVs On
						</Button>
						<Button variant="outline" size="sm" onclick={() => openBulkDialog('off')}>
							<PowerOff class="mr-1.5 size-4" />
							All TVs Off
						</Button>
					</div>
				</div>
			{/if}
			{#if powerLoading}
				<p class="text-muted-foreground mb-2 text-xs">Loading TV power status...</p>
			{/if}
			{#if powerError}
				<div
					class="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
					role="alert"
					data-testid="admin-slideshow.power-error"
				>
					<p class="font-medium">Unable to load TV power status from Convex.</p>
					<p class="mt-1 text-xs text-red-700">
						{powerError} — If you recently updated the app, make sure the latest Convex backend functions
						are deployed.
					</p>
				</div>
			{/if}
			{#if isLoading}
				<p class="text-muted-foreground py-6 text-center text-sm">Loading paired displays...</p>
			{:else if displays.length === 0}
				<p class="text-muted-foreground py-6 text-center text-sm">
					No displays have been paired yet.
				</p>
			{:else}
				<div class="divide-y">
					{#each displays as display (display._id)}
						{const health = $derived(powerHealthFor(display))}
						{const effective = $derived(effectivePowerFor(display))}
						{const powerStateRow = $derived(powerStateByDisplayId.get(display._id))}
						{const powerConfig = $derived(powerConfigByDisplayId.get(display._id))}
						<div class="flex flex-col gap-3 py-4" data-testid="admin-slideshow.display-row">
							<div class="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
								<div class="space-y-1.5">
									<div class="flex flex-wrap items-center gap-2">
										<span class="font-medium">{display.name}</span>
										{#if display.status === 'active'}
											{const playing = $derived(describeCurrentlyPlaying(display))}
											<Badge class="border-transparent bg-emerald-600 text-white">Active</Badge>
											{#if playing.variant === 'schedule'}
												<Badge class="border-transparent bg-indigo-600 text-white">
													{playing.label}
												</Badge>
											{:else if playing.variant === 'default'}
												<Badge variant="outline">{playing.label}</Badge>
											{:else}
												<Badge variant="secondary">{playing.label}</Badge>
											{/if}
										{:else}
											<Badge variant="secondary">Revoked</Badge>
										{/if}
									</div>

									{#if display.status === 'active' && !powerError}
										<div
											class="flex flex-wrap items-center gap-1.5"
											data-testid="admin-slideshow.display-power-badges"
										>
											{#if health.offline}
												<Badge
													variant="secondary"
													class="border-transparent bg-amber-100 text-amber-900">Offline</Badge
												>
											{:else if health.daemonUpdateNeeded}
												<Badge
													variant="secondary"
													class="border-transparent bg-amber-100 text-amber-900"
													>Daemon update needed</Badge
												>
											{:else if !health.cecAvailable}
												<Badge
													variant="secondary"
													class="border-transparent bg-amber-100 text-amber-900"
													>CEC Unavailable</Badge
												>
											{:else if health.reportedPower === 'on'}
												<Badge class="border-transparent bg-emerald-600 text-white">TV On</Badge>
											{:else if health.reportedPower === 'standby'}
												<Badge variant="secondary">Standby</Badge>
											{:else}
												<Badge variant="outline">Power Unknown</Badge>
											{/if}

											{#if effective.source === 'manual_only'}
												<Badge variant="outline">Manual Only</Badge>
											{:else if effective.overrideActive && effective.desiredState === 'on'}
												<Badge variant="outline">{manualOnBadgeLabel(effective)}</Badge>
											{:else if effective.overrideActive && effective.desiredState === 'off'}
												<Badge variant="outline">{manualOffBadgeLabel(effective)}</Badge>
											{:else if effective.source === 'pending_next_transition'}
												<Badge variant="secondary">
													Schedule updated · Pending next transition
												</Badge>
											{:else if effective.nextTransition}
												<Badge variant="outline">
													{nextTransitionBadgeLabel(effective.nextTransition)}
												</Badge>
											{/if}
										</div>

										{#if !health.offline && health.daemonUpdateNeeded}
											<p class="text-muted-foreground text-xs">
												Re-run <code class="bg-muted rounded px-1 py-0.5 text-[11px]"
													>setup-pi-kiosk.sh</code
												> on this display to enable CEC power control.
											</p>
										{:else if !health.offline && !health.cecAvailable && powerStateRow?.cecError}
											<p class="text-xs text-amber-700">{powerStateRow.cecError}</p>
										{/if}

										{#if health.commandStatus === 'pending'}
											<p class="text-muted-foreground text-xs">Sending command...</p>
										{:else if health.commandStatus === 'succeeded'}
											<p class="text-xs text-emerald-700">Command succeeded</p>
										{:else if health.commandStatus === 'timed_out'}
											<p class="text-xs text-amber-700">Timed out (Display offline)</p>
										{:else if health.commandStatus === 'failed'}
											<p class="text-xs text-red-700">{commandFailureLabel(health)}</p>
										{/if}
									{/if}

									<p class="text-muted-foreground text-xs">
										Paired: {formatTimestamp(display.createdAt)} · Last seen: {formatTimestamp(
											display.lastSeenAt
										)}
									</p>
								</div>

								{#if display.status === 'active'}
									<div class="flex flex-wrap items-center gap-2">
										<label class="flex items-center gap-2 text-xs">
											<span class="text-muted-foreground">Default Playlist:</span>
											<select
												aria-label={`Default playlist for ${display.name}`}
												value={display.defaultPlaylistId ?? ''}
												disabled={updatingDisplayId === display._id}
												onchange={(e) =>
													void handleChangeDefaultPlaylist(display, e.currentTarget.value)}
												class="border-input bg-background h-8 rounded-md border px-2.5 text-xs"
											>
												<option value="">
													Inherit Global Default ({globalDefault?.name ?? 'Default Playlist'})
												</option>
												{#each playlists as pl (pl._id)}
													<option
														value={pl._id}
														disabled={pl.slides.length === 0 &&
															display.defaultPlaylistId !== pl._id}
													>
														{pl.name}{pl.slides.length === 0 ? ' (Empty)' : ''}
													</option>
												{/each}
											</select>
										</label>

										<Button
											variant="destructive"
											size="sm"
											disabled={revokingId === display._id}
											onclick={() => void handleRevoke(display._id, display.name)}
										>
											<ShieldOff class="mr-1.5 size-4" />
											{revokingId === display._id ? 'Revoking...' : 'Revoke'}
										</Button>
									</div>
								{/if}
							</div>

							{#if display.status === 'active'}
								<div
									class="flex flex-wrap items-center gap-2 border-t pt-3"
									data-testid="admin-slideshow.display-power-controls"
								>
									<Button
										variant="outline"
										size="sm"
										aria-label={`Turn On ${display.name}`}
										disabled={isCommandPendingFor(display._id, 'on')}
										onclick={() => void handleSendCommand(display, 'on')}
									>
										<Power class="mr-1.5 size-4" />
										Turn On
									</Button>
									<Button
										variant="outline"
										size="sm"
										aria-label={`Turn Off ${display.name}`}
										disabled={isCommandPendingFor(display._id, 'off')}
										onclick={() => void handleSendCommand(display, 'off')}
									>
										<PowerOff class="mr-1.5 size-4" />
										Turn Off
									</Button>
									<Button
										variant="outline"
										size="sm"
										aria-label={`Refresh power status for ${display.name}`}
										disabled={isCommandPendingFor(display._id, 'refresh')}
										onclick={() => void handleSendCommand(display, 'refresh')}
									>
										<RefreshCw class="size-4" />
										Refresh Status
									</Button>

									<label class="flex items-center gap-2 text-xs">
										<span class="text-muted-foreground">Power Schedule:</span>
										<select
											aria-label={`Power schedule for ${display.name}`}
											value={powerConfig?.scheduleMode ?? 'inherit'}
											disabled={updatingPowerScheduleId === display._id}
											onchange={(e) => handlePowerSelectChange(display, e.currentTarget)}
											class="border-input bg-background h-8 rounded-md border px-2.5 text-xs"
										>
											<option value="inherit">Inherit Global Default</option>
											<option value="custom">Custom Schedule</option>
											<option value="manual">Manual Only</option>
										</select>
									</label>

									{#if (powerConfig?.scheduleMode ?? 'inherit') === 'custom'}
										<Button
											variant="ghost"
											size="sm"
											aria-label={`Edit hours for ${display.name}`}
											onclick={() => openCustomScheduleDialog(display)}
										>
											Edit Hours
										</Button>
									{/if}
								</div>
							{/if}
						</div>
					{/each}
				</div>
			{/if}
		</Card.Content>
	</Card.Root>

	<PowerScheduleCard {displays} powerState={adminPower} {nowMs} {onFeedback} />
</div>

<BulkPowerConfirmDialog
	bind:open={bulkDialogOpen}
	action={bulkAction}
	activeDisplayCount={activeDisplays.length}
	isSubmitting={isBulkSubmitting}
	onConfirm={handleConfirmBulk}
/>

<CustomPowerScheduleDialog
	bind:open={customDialogOpen}
	displayName={customDialogDisplay?.name ?? ''}
	initialDays={customDialogDays}
	isSaving={isSavingCustom}
	onSave={handleSaveCustomSchedule}
/>
