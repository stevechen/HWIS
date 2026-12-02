<script lang="ts">
	import { useConvexClient, useQuery } from 'convex-svelte';
	import { api } from '$convex/_generated/api';
	import type { Id } from '$convex/_generated/dataModel';
	import {
		DEFAULT_LEADERBOARD_DURATION_SEC,
		taiwanDateString,
		type SlideshowSlide
	} from '$convex/shared/slideshow';
	import { Button } from '$lib/components/ui/button';
	import * as Card from '$lib/components/ui/card';
	import { Badge } from '$lib/components/ui/badge';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import {
		ArrowDown,
		ArrowLeft,
		ArrowUp,
		ExternalLink,
		Eye,
		EyeOff,
		Plus,
		ShieldOff,
		Trash2,
		Trophy,
		Tv
	} from '@lucide/svelte';

	const client = useConvexClient();
	const displaysQuery = useQuery(api.displays.list, () => ({}));
	const playlistQuery = useQuery(api.slideshow.getAdminState, () => ({}));

	const displays = $derived(displaysQuery.data ?? []);
	const slides = $derived(playlistQuery.data?.slides ?? []);
	const boards = $derived(
		playlistQuery.data?.boards ?? { housesEnabled: true, classesEnabled: true }
	);
	const taiwanToday = $derived(taiwanDateString(Date.now()));

	let pairingCode = $state('');
	let displayName = $state('');
	let isApproving = $state(false);
	let revokingId = $state<Id<'displays'> | null>(null);
	let busySlideId = $state<string | null>(null);
	let isAddingBoard = $state(false);
	let feedbackError = $state('');
	let feedbackSuccess = $state('');

	function formatTimestamp(ms: number | null): string {
		if (!ms) return 'Never';
		return new Date(ms).toLocaleString();
	}

	function slideKindLabel(kind: SlideshowSlide['kind']): string {
		switch (kind) {
			case 'leaderboard_houses':
				return 'House Points';
			case 'leaderboard_classes':
				return 'Class Leaderboard';
			case 'image':
				return 'Image';
			case 'video':
				return 'Video';
		}
	}

	function slideStatusBadge(slide: SlideshowSlide): {
		label: string;
		variant: 'active' | 'muted' | 'warn';
	} {
		if (!slide.enabled) return { label: 'Paused', variant: 'muted' };
		if (slide.kind === 'leaderboard_houses' && !boards.housesEnabled) {
			return { label: 'Board Disabled', variant: 'warn' };
		}
		if (slide.kind === 'leaderboard_classes' && !boards.classesEnabled) {
			return { label: 'Board Disabled', variant: 'warn' };
		}
		if (slide.startDate && taiwanToday < slide.startDate) {
			return { label: `Starts ${slide.startDate}`, variant: 'muted' };
		}
		if (slide.endDate && taiwanToday > slide.endDate) {
			return { label: `Expired ${slide.endDate}`, variant: 'warn' };
		}
		return { label: 'Active', variant: 'active' };
	}

	async function handleApprovePairing(event: SubmitEvent) {
		event.preventDefault();
		feedbackError = '';
		feedbackSuccess = '';

		const code = pairingCode.trim();
		const name = displayName.trim();
		if (!code || !name) {
			feedbackError = 'Enter both the 6-digit pairing code and a display name.';
			return;
		}

		isApproving = true;
		try {
			const result = await client.mutation(api.displays.approvePairing, { code, name });
			feedbackSuccess = `Paired "${result.name}". The screen will connect automatically.`;
			pairingCode = '';
			displayName = '';
		} catch (err) {
			feedbackError = err instanceof Error ? err.message : 'Failed to approve pairing code.';
		} finally {
			isApproving = false;
		}
	}

	async function handleRevoke(displayId: Id<'displays'>, name: string) {
		feedbackError = '';
		feedbackSuccess = '';
		revokingId = displayId;
		try {
			await client.mutation(api.displays.revoke, { displayId });
			feedbackSuccess = `Revoked "${name}". The screen has been disconnected.`;
		} catch (err) {
			feedbackError = err instanceof Error ? err.message : 'Failed to revoke display.';
		} finally {
			revokingId = null;
		}
	}

	async function handleAddLeaderboard(kind: 'leaderboard_houses' | 'leaderboard_classes') {
		feedbackError = '';
		feedbackSuccess = '';
		isAddingBoard = true;
		const title = kind === 'leaderboard_houses' ? 'House Points' : 'Class Leaderboard';
		try {
			await client.mutation(api.slideshow.addSlide, {
				kind,
				title,
				durationSec: DEFAULT_LEADERBOARD_DURATION_SEC
			});
			feedbackSuccess = `Added "${title}" to the slideshow playlist.`;
		} catch (err) {
			feedbackError = err instanceof Error ? err.message : 'Failed to add slide.';
		} finally {
			isAddingBoard = false;
		}
	}

	async function handleToggleSlide(slide: SlideshowSlide) {
		feedbackError = '';
		feedbackSuccess = '';
		busySlideId = slide.id;
		try {
			await client.mutation(api.slideshow.updateSlide, {
				slideId: slide.id,
				enabled: !slide.enabled
			});
		} catch (err) {
			feedbackError = err instanceof Error ? err.message : 'Failed to update slide.';
		} finally {
			busySlideId = null;
		}
	}

	async function handleUpdateDuration(slide: SlideshowSlide, rawValue: string) {
		const parsed = Number.parseInt(rawValue, 10);
		if (!Number.isInteger(parsed) || parsed === slide.durationSec) return;
		feedbackError = '';
		feedbackSuccess = '';
		busySlideId = slide.id;
		try {
			await client.mutation(api.slideshow.updateSlide, {
				slideId: slide.id,
				durationSec: parsed
			});
		} catch (err) {
			feedbackError = err instanceof Error ? err.message : 'Failed to update slide duration.';
		} finally {
			busySlideId = null;
		}
	}

	async function handleUpdateDate(
		slide: SlideshowSlide,
		field: 'startDate' | 'endDate',
		rawValue: string
	) {
		feedbackError = '';
		feedbackSuccess = '';
		busySlideId = slide.id;
		try {
			await client.mutation(api.slideshow.updateSlide, {
				slideId: slide.id,
				[field]: rawValue.trim() ? rawValue.trim() : null
			});
		} catch (err) {
			feedbackError = err instanceof Error ? err.message : 'Failed to update slide schedule.';
		} finally {
			busySlideId = null;
		}
	}

	async function handleMoveSlide(index: number, delta: -1 | 1) {
		const targetIndex = index + delta;
		if (targetIndex < 0 || targetIndex >= slides.length) return;
		const nextOrder = slides.map((s) => s.id);
		const [moved] = nextOrder.splice(index, 1);
		nextOrder.splice(targetIndex, 0, moved);

		feedbackError = '';
		feedbackSuccess = '';
		busySlideId = moved;
		try {
			await client.mutation(api.slideshow.reorderSlides, { slideIds: nextOrder });
		} catch (err) {
			feedbackError = err instanceof Error ? err.message : 'Failed to reorder slides.';
		} finally {
			busySlideId = null;
		}
	}

	async function handleRemoveSlide(slide: SlideshowSlide) {
		feedbackError = '';
		feedbackSuccess = '';
		busySlideId = slide.id;
		try {
			await client.mutation(api.slideshow.removeSlide, { slideId: slide.id });
			feedbackSuccess = `Removed "${slide.title}" from the playlist.`;
		} catch (err) {
			feedbackError = err instanceof Error ? err.message : 'Failed to remove slide.';
		} finally {
			busySlideId = null;
		}
	}
</script>

<svelte:head>
	<title>Slideshow Display - HWIS Admin</title>
</svelte:head>

<div class="mx-auto max-w-5xl space-y-6 p-6 md:p-8" data-testid="admin-slideshow.root">
	<div class="flex flex-wrap items-center justify-between gap-4">
		<div class="flex items-center gap-3">
			<a href="/admin">
				<Button variant="outline" size="sm">
					<ArrowLeft class="mr-1.5 size-4" />
					Back to Admin
				</Button>
			</a>
			<div>
				<h1 class="text-2xl font-bold tracking-tight">Slideshow Display</h1>
				<p class="text-muted-foreground text-sm">
					Manage the shared lobby HDTV playlist and pair Raspberry Pi displays securely.
				</p>
			</div>
		</div>
		<a href="/display/slideshow" target="_blank" rel="noopener noreferrer">
			<Button variant="outline" size="sm">
				<ExternalLink class="mr-1.5 size-4" />
				Open Display Page
			</Button>
		</a>
	</div>

	{#if feedbackError}
		<div
			class="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
			role="alert"
		>
			{feedbackError}
		</div>
	{/if}

	{#if feedbackSuccess}
		<div
			class="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
			role="status"
		>
			{feedbackSuccess}
		</div>
	{/if}

	<!-- Shared Playlist Section -->
	<Card.Root data-testid="admin-slideshow.playlist-card">
		<Card.Header>
			<div class="flex flex-wrap items-center justify-between gap-3">
				<div>
					<div class="flex items-center gap-2">
						<Trophy class="text-primary size-5" />
						<Card.Title>Slideshow Playlist</Card.Title>
					</div>
					<Card.Description>
						All paired TVs mirror this playlist in real time. Schedule dates use Asia/Taipei time.
					</Card.Description>
				</div>
				<div class="flex flex-wrap gap-2">
					<Button
						size="sm"
						variant="outline"
						disabled={isAddingBoard}
						onclick={() => void handleAddLeaderboard('leaderboard_houses')}
					>
						<Plus class="mr-1.5 size-4" />
						Add House Points
					</Button>
					<Button
						size="sm"
						variant="outline"
						disabled={isAddingBoard}
						onclick={() => void handleAddLeaderboard('leaderboard_classes')}
					>
						<Plus class="mr-1.5 size-4" />
						Add Class Leaderboard
					</Button>
				</div>
			</div>
		</Card.Header>
		<Card.Content>
			{#if playlistQuery.isLoading}
				<p class="text-muted-foreground py-6 text-center text-sm">Loading playlist...</p>
			{:else if slides.length === 0}
				<p class="text-muted-foreground py-6 text-center text-sm">
					No slides in the playlist yet. Add a leaderboard slide above to get started.
				</p>
			{:else}
				<div class="divide-y">
					{#each slides as slide, index (slide.id)}
						{@const status = slideStatusBadge(slide)}
						<div
							class="flex flex-col gap-3 py-4 md:flex-row md:items-center md:justify-between"
							data-testid="admin-slideshow.slide-row"
							data-slide-id={slide.id}
						>
							<div class="space-y-1.5">
								<div class="flex flex-wrap items-center gap-2">
									<span class="text-muted-foreground font-mono text-xs">#{index + 1}</span>
									<span class="font-medium">{slide.title}</span>
									<Badge variant="outline">{slideKindLabel(slide.kind)}</Badge>
									{#if status.variant === 'active'}
										<Badge class="border-transparent bg-emerald-600 text-white"
											>{status.label}</Badge
										>
									{:else if status.variant === 'warn'}
										<Badge class="border-transparent bg-amber-500 text-white">{status.label}</Badge>
									{:else}
										<Badge variant="secondary">{status.label}</Badge>
									{/if}
								</div>

								<div class="flex flex-wrap items-center gap-3 text-xs">
									{#if slide.kind === 'video'}
										<span class="text-muted-foreground">Plays full video (unmuted)</span>
									{:else}
										<label class="flex items-center gap-1.5">
											<span class="text-muted-foreground">Duration (sec):</span>
											<input
												type="number"
												min="3"
												max="3600"
												value={slide.durationSec}
												disabled={busySlideId === slide.id}
												aria-label={`Duration in seconds for ${slide.title}`}
												onchange={(e) => void handleUpdateDuration(slide, e.currentTarget.value)}
												class="border-input bg-background w-20 rounded-md border px-2 py-1 text-xs"
											/>
										</label>
									{/if}

									<label class="flex items-center gap-1.5">
										<span class="text-muted-foreground">Start:</span>
										<input
											type="date"
											value={slide.startDate ?? ''}
											disabled={busySlideId === slide.id}
											aria-label={`Start date for ${slide.title}`}
											onchange={(e) =>
												void handleUpdateDate(slide, 'startDate', e.currentTarget.value)}
											class="border-input bg-background rounded-md border px-2 py-1 text-xs"
										/>
									</label>

									<label class="flex items-center gap-1.5">
										<span class="text-muted-foreground">End:</span>
										<input
											type="date"
											value={slide.endDate ?? ''}
											disabled={busySlideId === slide.id}
											aria-label={`End date for ${slide.title}`}
											onchange={(e) =>
												void handleUpdateDate(slide, 'endDate', e.currentTarget.value)}
											class="border-input bg-background rounded-md border px-2 py-1 text-xs"
										/>
									</label>
								</div>
							</div>

							<div class="flex items-center gap-1.5">
								<Button
									variant="outline"
									size="sm"
									disabled={index === 0 || busySlideId === slide.id}
									aria-label={`Move ${slide.title} up`}
									onclick={() => void handleMoveSlide(index, -1)}
								>
									<ArrowUp class="size-4" />
								</Button>
								<Button
									variant="outline"
									size="sm"
									disabled={index === slides.length - 1 || busySlideId === slide.id}
									aria-label={`Move ${slide.title} down`}
									onclick={() => void handleMoveSlide(index, 1)}
								>
									<ArrowDown class="size-4" />
								</Button>
								<Button
									variant="outline"
									size="sm"
									disabled={busySlideId === slide.id}
									aria-label={slide.enabled ? `Pause ${slide.title}` : `Enable ${slide.title}`}
									onclick={() => void handleToggleSlide(slide)}
								>
									{#if slide.enabled}
										<EyeOff class="size-4" />
									{:else}
										<Eye class="size-4" />
									{/if}
								</Button>
								<Button
									variant="destructive"
									size="sm"
									disabled={busySlideId === slide.id}
									aria-label={`Remove ${slide.title}`}
									onclick={() => void handleRemoveSlide(slide)}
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
				Revoking a display immediately disconnects it and returns the TV to the pairing screen.
			</Card.Description>
		</Card.Header>
		<Card.Content>
			{#if displaysQuery.isLoading}
				<p class="text-muted-foreground py-6 text-center text-sm">Loading paired displays...</p>
			{:else if displays.length === 0}
				<p class="text-muted-foreground py-6 text-center text-sm">
					No displays have been paired yet.
				</p>
			{:else}
				<div class="divide-y">
					{#each displays as display (display._id)}
						<div
							class="flex flex-wrap items-center justify-between gap-4 py-3"
							data-testid="admin-slideshow.display-row"
						>
							<div class="space-y-1">
								<div class="flex items-center gap-2">
									<span class="font-medium">{display.name}</span>
									{#if display.status === 'active'}
										<Badge class="border-transparent bg-emerald-600 text-white">Active</Badge>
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
								<Button
									variant="destructive"
									size="sm"
									disabled={revokingId === display._id}
									onclick={() => void handleRevoke(display._id, display.name)}
								>
									<ShieldOff class="mr-1.5 size-4" />
									{revokingId === display._id ? 'Revoking...' : 'Revoke'}
								</Button>
							{/if}
						</div>
					{/each}
				</div>
			{/if}
		</Card.Content>
	</Card.Root>
</div>
