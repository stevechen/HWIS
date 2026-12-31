<script lang="ts">
	import { useConvexClient } from 'convex-svelte';
	import { api } from '$convex/_generated/api';
	import type { Id } from '$convex/_generated/dataModel';
	import {
		classifyScheduleStatus,
		formatTaipeiDateTimeDisplay,
		formatTaipeiDateTimeLocal,
		parseTaipeiDateTimeLocal,
		type ScheduleTargetScope
	} from '$convex/shared/slideshow';
	import { humanConvexErrorMessage } from '$lib/convex-error';
	import { Button } from '$lib/components/ui/button';
	import * as Card from '$lib/components/ui/card';
	import { Badge } from '$lib/components/ui/badge';
	import { Label } from '$lib/components/ui/label';
	import {
		CalendarClock,
		ChevronDown,
		ChevronRight,
		Pencil,
		RotateCcw,
		Trash2
	} from '@lucide/svelte';
	import type { AdminDisplay, AdminPlaylist, AdminSchedule } from './types';

	type Props = {
		playlists: readonly AdminPlaylist[];
		schedules: readonly AdminSchedule[];
		displays: readonly AdminDisplay[];
		nowMs: number;
		onFeedback: (result: { error?: string; success?: string }) => void;
	};

	let { playlists, schedules, displays, nowMs, onFeedback }: Props = $props();

	const client = useConvexClient();

	const activeDisplays = $derived(displays.filter((d) => d.status === 'active'));
	const playlistById = $derived(new Map(playlists.map((p) => [p._id, p])));
	const displayById = $derived(new Map(displays.map((d) => [d._id, d])));

	let editingScheduleId = $state<Id<'slideshow_schedules'> | null>(null);
	let formPlaylistId = $state<string>('');
	let formTargetScope = $state<ScheduleTargetScope>('all');
	let formDisplayIds = $state<Id<'displays'>[]>([]);
	let formStartLocal = $state('');
	let formEndLocal = $state('');
	let isSubmitting = $state(false);
	let deletingId = $state<Id<'slideshow_schedules'> | null>(null);
	let pastExpanded = $state(false);

	// Initialize default playlist selection when playlists load
	$effect(() => {
		if (!formPlaylistId && playlists.length > 0) {
			const firstNonEmpty = playlists.find((p) => p.slides.length > 0) ?? playlists[0];
			formPlaylistId = firstNonEmpty._id;
		}
	});

	const liveAndUpcomingSchedules = $derived(
		schedules.filter((s) => classifyScheduleStatus(s, nowMs) !== 'past')
	);
	const pastSchedules = $derived(
		schedules
			.filter((s) => classifyScheduleStatus(s, nowMs) === 'past')
			.sort((a, b) => b.endAt - a.endAt)
	);

	function resetForm() {
		editingScheduleId = null;
		const firstNonEmpty = playlists.find((p) => p.slides.length > 0) ?? playlists[0];
		formPlaylistId = firstNonEmpty?._id ?? '';
		formTargetScope = 'all';
		formDisplayIds = [];
		formStartLocal = '';
		formEndLocal = '';
	}

	function toggleDisplayTarget(displayId: Id<'displays'>) {
		if (formDisplayIds.includes(displayId)) {
			formDisplayIds = formDisplayIds.filter((id) => id !== displayId);
		} else {
			formDisplayIds = [...formDisplayIds, displayId];
		}
	}

	function startEdit(schedule: AdminSchedule) {
		editingScheduleId = schedule._id;
		formPlaylistId = schedule.playlistId;
		formTargetScope = schedule.targetScope;
		formDisplayIds = schedule.displayIds.filter((id) => activeDisplays.some((d) => d._id === id));
		formStartLocal = formatTaipeiDateTimeLocal(schedule.startAt);
		formEndLocal = formatTaipeiDateTimeLocal(schedule.endAt);
		onFeedback({});
	}

	function startReschedule(schedule: AdminSchedule) {
		const durationMs = Math.max(30 * 60 * 1000, schedule.endAt - schedule.startAt);
		const nextStart = nowMs + 60 * 60 * 1000;
		editingScheduleId = null;
		formPlaylistId = schedule.playlistId;
		formTargetScope = schedule.targetScope;
		formDisplayIds = schedule.displayIds.filter((id) => activeDisplays.some((d) => d._id === id));
		formStartLocal = formatTaipeiDateTimeLocal(nextStart);
		formEndLocal = formatTaipeiDateTimeLocal(nextStart + durationMs);
		onFeedback({});
	}

	function formatTargets(schedule: AdminSchedule): string {
		if (schedule.targetScope === 'all') return 'All Displays';
		const names = schedule.displayIds.map((id) => displayById.get(id)?.name ?? 'Unknown Display');
		return names.length > 0 ? names.join(', ') : 'Specific Displays';
	}

	async function handleSubmit(event: SubmitEvent) {
		event.preventDefault();
		onFeedback({});

		if (!formPlaylistId) {
			onFeedback({ error: 'Select a playlist to schedule.' });
			return;
		}
		if (formTargetScope === 'displays' && formDisplayIds.length === 0) {
			onFeedback({ error: 'Select at least one active display for a display-specific schedule.' });
			return;
		}

		let startAt: number;
		let endAt: number;
		try {
			startAt = parseTaipeiDateTimeLocal(formStartLocal);
			endAt = parseTaipeiDateTimeLocal(formEndLocal);
		} catch (err) {
			onFeedback({
				error: err instanceof Error ? err.message : 'Enter valid start and end dates.'
			});
			return;
		}

		isSubmitting = true;
		try {
			const payload = {
				playlistId: formPlaylistId as Id<'slideshow_playlists'>,
				targetScope: formTargetScope,
				displayIds: formTargetScope === 'displays' ? formDisplayIds : [],
				startAt,
				endAt
			};
			if (editingScheduleId) {
				await client.mutation(api.slideshow.updateSchedule, {
					scheduleId: editingScheduleId,
					...payload
				});
				onFeedback({ success: 'Updated playlist schedule.' });
			} else {
				await client.mutation(api.slideshow.createSchedule, payload);
				onFeedback({ success: 'Added playlist schedule.' });
			}
			resetForm();
		} catch (err) {
			onFeedback({
				error: err instanceof Error ? humanConvexErrorMessage(err) : 'Failed to save schedule.'
			});
		} finally {
			isSubmitting = false;
		}
	}

	async function handleDelete(scheduleId: Id<'slideshow_schedules'>) {
		onFeedback({});
		deletingId = scheduleId;
		try {
			await client.mutation(api.slideshow.deleteSchedule, { scheduleId });
			if (editingScheduleId === scheduleId) {
				resetForm();
			}
			onFeedback({ success: 'Deleted schedule.' });
		} catch (err) {
			onFeedback({
				error: err instanceof Error ? humanConvexErrorMessage(err) : 'Failed to delete schedule.'
			});
		} finally {
			deletingId = null;
		}
	}
</script>

<div class="space-y-6" data-testid="admin-slideshow.schedules-tab">
	<!-- Schedule Form -->
	<Card.Root>
		<Card.Header>
			<div class="flex items-center gap-2">
				<CalendarClock class="text-primary size-5" />
				<Card.Title>{editingScheduleId ? 'Edit Schedule' : 'Schedule a Playlist'}</Card.Title>
			</div>
			<Card.Description>
				All times use <strong>Asia/Taipei</strong>. Display-specific schedules temporarily override
				All Displays schedules during an overlap; same-scope overlaps are blocked.
			</Card.Description>
		</Card.Header>
		<Card.Content>
			<form onsubmit={handleSubmit} class="space-y-4">
				<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
					<div class="space-y-1.5">
						<Label for="schedule-playlist">Playlist</Label>
						<select
							id="schedule-playlist"
							aria-label="Schedule playlist"
							bind:value={formPlaylistId}
							class="border-input bg-background flex h-9 w-full rounded-md border px-3 py-1 text-sm shadow-xs"
						>
							{#if playlists.length === 0}
								<option value="">No saved playlists yet</option>
							{:else}
								{#each playlists as pl (pl._id)}
									<option value={pl._id} disabled={pl.slides.length === 0}>
										{pl.name}{pl.slides.length === 0 ? ' (Empty)' : ` (${pl.slides.length} items)`}
									</option>
								{/each}
							{/if}
						</select>
					</div>

					<div class="space-y-1.5">
						<Label for="schedule-target-scope">Target Displays</Label>
						<select
							id="schedule-target-scope"
							aria-label="Target displays"
							bind:value={formTargetScope}
							class="border-input bg-background flex h-9 w-full rounded-md border px-3 py-1 text-sm shadow-xs"
						>
							<option value="all">All Displays</option>
							<option value="displays">Specific Displays</option>
						</select>
					</div>
				</div>

				{#if formTargetScope === 'displays'}
					<div class="space-y-2 rounded-lg border p-3">
						<p class="text-xs font-medium">Choose Active Display(s)</p>
						{#if activeDisplays.length === 0}
							<p class="text-muted-foreground text-xs">
								No active paired displays yet. Pair a display in the Displays &amp; Power tab first.
							</p>
						{:else}
							<div class="flex flex-wrap gap-3">
								{#each activeDisplays as display (display._id)}
									<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
										<input
											type="checkbox"
											checked={formDisplayIds.includes(display._id)}
											onchange={() => toggleDisplayTarget(display._id)}
											class="border-input text-primary size-4 rounded"
										/>
										<span>{display.name}</span>
									</label>
								{/each}
							</div>
						{/if}
					</div>
				{/if}

				<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
					<div class="space-y-1.5">
						<Label for="schedule-start">Start (Asia/Taipei)</Label>
						<input
							id="schedule-start"
							type="datetime-local"
							aria-label="Start date and time (Asia/Taipei)"
							bind:value={formStartLocal}
							required
							class="border-input bg-background flex h-9 w-full rounded-md border px-3 py-1 text-sm shadow-xs"
						/>
					</div>

					<div class="space-y-1.5">
						<Label for="schedule-end">End (Asia/Taipei)</Label>
						<input
							id="schedule-end"
							type="datetime-local"
							aria-label="End date and time (Asia/Taipei)"
							bind:value={formEndLocal}
							required
							class="border-input bg-background flex h-9 w-full rounded-md border px-3 py-1 text-sm shadow-xs"
						/>
					</div>
				</div>

				<div class="flex flex-wrap items-center gap-2">
					<Button type="submit" size="sm" disabled={isSubmitting || playlists.length === 0}>
						{isSubmitting ? 'Saving...' : editingScheduleId ? 'Update Schedule' : 'Add Schedule'}
					</Button>
					{#if editingScheduleId}
						<Button type="button" variant="outline" size="sm" onclick={resetForm}>
							Cancel Edit
						</Button>
					{/if}
				</div>
			</form>
		</Card.Content>
	</Card.Root>

	<!-- Live & Upcoming Schedules -->
	<Card.Root data-testid="admin-slideshow.active-schedules">
		<Card.Header>
			<Card.Title class="text-base">
				Active &amp; Upcoming Schedules ({liveAndUpcomingSchedules.length})
			</Card.Title>
			<Card.Description>
				TVs switch immediately when a scheduled window opens and return to their Default Active
				playlist when it closes.
			</Card.Description>
		</Card.Header>
		<Card.Content>
			{#if liveAndUpcomingSchedules.length === 0}
				<p class="text-muted-foreground py-6 text-center text-sm">
					No active or upcoming schedules. Displays are playing their Default Active playlist.
				</p>
			{:else}
				<div class="divide-y">
					{#each liveAndUpcomingSchedules as schedule (schedule._id)}
						{const status = $derived(classifyScheduleStatus(schedule, nowMs))}
						{const playlistName = $derived(
							playlistById.get(schedule.playlistId)?.name ?? 'Unknown Playlist'
						)}
						<div
							class="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between"
							data-testid="admin-slideshow.schedule-row"
						>
							<div class="space-y-1">
								<div class="flex flex-wrap items-center gap-2">
									<span class="font-medium">{playlistName}</span>
									{#if status === 'live'}
										<Badge class="border-transparent bg-emerald-600 text-white">Live Now</Badge>
									{:else}
										<Badge variant="secondary">Upcoming</Badge>
									{/if}
									<Badge variant="outline">{formatTargets(schedule)}</Badge>
								</div>
								<p class="text-muted-foreground text-xs">
									{formatTaipeiDateTimeDisplay(schedule.startAt)} &rarr; {formatTaipeiDateTimeDisplay(
										schedule.endAt
									)} (Asia/Taipei)
								</p>
							</div>
							<div class="flex items-center gap-1.5">
								<Button
									variant="outline"
									size="sm"
									aria-label={`Edit schedule for ${playlistName}`}
									onclick={() => startEdit(schedule)}
								>
									<Pencil class="size-4" />
								</Button>
								<Button
									variant="destructive"
									size="sm"
									disabled={deletingId === schedule._id}
									aria-label={`Delete schedule for ${playlistName}`}
									onclick={() => void handleDelete(schedule._id)}
								>
									<Trash2 class="size-4" />
								</Button>
							</div>
						</div>
					{/each}
				</div>
			{/if}
		</Card.Content>
	</Card.Root>

	<!-- Collapsible Past Schedules -->
	{#if pastSchedules.length > 0}
		<Card.Root data-testid="admin-slideshow.past-schedules">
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
						Past Schedules ({pastSchedules.length})
					</span>
					<span class="text-muted-foreground text-xs">
						{pastExpanded ? 'Hide' : 'Show'}
					</span>
				</button>
			</Card.Header>
			{#if pastExpanded}
				<Card.Content class="pt-0">
					<div class="divide-y">
						{#each pastSchedules as schedule (schedule._id)}
							{const playlistName = $derived(
								playlistById.get(schedule.playlistId)?.name ?? 'Unknown Playlist'
							)}
							<div class="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
								<div class="space-y-1">
									<div class="flex flex-wrap items-center gap-2">
										<span class="text-muted-foreground font-medium">{playlistName}</span>
										<Badge variant="outline">Ended</Badge>
										<Badge variant="outline">{formatTargets(schedule)}</Badge>
									</div>
									<p class="text-muted-foreground text-xs">
										{formatTaipeiDateTimeDisplay(schedule.startAt)} &rarr; {formatTaipeiDateTimeDisplay(
											schedule.endAt
										)} (Asia/Taipei)
									</p>
								</div>
								<div class="flex items-center gap-1.5">
									<Button variant="outline" size="sm" onclick={() => startReschedule(schedule)}>
										<RotateCcw class="mr-1.5 size-3.5" />
										Re-schedule
									</Button>
									<Button
										variant="destructive"
										size="sm"
										disabled={deletingId === schedule._id}
										aria-label={`Delete past schedule for ${playlistName}`}
										onclick={() => void handleDelete(schedule._id)}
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
