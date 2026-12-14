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
	import { humanConvexErrorMessage } from '$lib/convex-error';
	import { Button } from '$lib/components/ui/button';
	import * as Card from '$lib/components/ui/card';
	import { Badge } from '$lib/components/ui/badge';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { ShieldOff, Tv } from '@lucide/svelte';
	import type { AdminDisplay, AdminPlaylist, AdminSchedule, BoardFlags } from './types';

	type Props = {
		displays: readonly AdminDisplay[];
		playlists: readonly AdminPlaylist[];
		schedules: readonly AdminSchedule[];
		boards: BoardFlags;
		isLoading: boolean;
		nowMs: number;
		onFeedback: (result: { error?: string; success?: string }) => void;
	};

	let { displays, playlists, schedules, boards, isLoading, nowMs, onFeedback }: Props = $props();

	const client = useConvexClient();

	let pairingCode = $state('');
	let displayName = $state('');
	let isApproving = $state(false);
	let revokingId = $state<Id<'displays'> | null>(null);
	let updatingDisplayId = $state<Id<'displays'> | null>(null);

	const playlistById = $derived(new Map(playlists.map((p) => [p._id, p])));
	const globalDefault = $derived(playlists.find((p) => p.isDefault) ?? playlists[0] ?? null);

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
				Assign each display its own Default Active playlist or inherit the Global Default. Revoking
				a display immediately disconnects it and returns the TV to the pairing screen.
			</Card.Description>
		</Card.Header>
		<Card.Content>
			{#if isLoading}
				<p class="text-muted-foreground py-6 text-center text-sm">Loading paired displays...</p>
			{:else if displays.length === 0}
				<p class="text-muted-foreground py-6 text-center text-sm">
					No displays have been paired yet.
				</p>
			{:else}
				<div class="divide-y">
					{#each displays as display (display._id)}
						<div
							class="flex flex-col gap-3 py-4 lg:flex-row lg:items-center lg:justify-between"
							data-testid="admin-slideshow.display-row"
						>
							<div class="space-y-1.5">
								<div class="flex flex-wrap items-center gap-2">
									<span class="font-medium">{display.name}</span>
									{#if display.status === 'active'}
										{@const playing = describeCurrentlyPlaying(display)}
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
													disabled={pl.slides.length === 0 && display.defaultPlaylistId !== pl._id}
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
					{/each}
				</div>
			{/if}
		</Card.Content>
	</Card.Root>
</div>
