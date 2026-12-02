<script lang="ts">
	import { useConvexClient, useQuery } from 'convex-svelte';
	import { api } from '$convex/_generated/api';
	import type { Id } from '$convex/_generated/dataModel';
	import { Button } from '$lib/components/ui/button';
	import * as Card from '$lib/components/ui/card';
	import { Badge } from '$lib/components/ui/badge';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { ArrowLeft, ExternalLink, ShieldOff, Tv } from '@lucide/svelte';

	const client = useConvexClient();
	const displaysQuery = useQuery(api.displays.list, () => ({}));
	const displays = $derived(displaysQuery.data ?? []);

	let pairingCode = $state('');
	let displayName = $state('');
	let isApproving = $state(false);
	let revokingId = $state<Id<'displays'> | null>(null);
	let feedbackError = $state('');
	let feedbackSuccess = $state('');

	function formatTimestamp(ms: number | null): string {
		if (!ms) return 'Never';
		return new Date(ms).toLocaleString();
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
					Pair lobby HDTVs securely without signing an Admin or Google account into the Raspberry
					Pi.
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
