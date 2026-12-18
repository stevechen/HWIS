<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { browser } from '$app/environment';
	import { page, updated } from '$app/state';
	import { useConvexClient, useQuery } from 'convex-svelte';
	import { api } from '$convex/_generated/api';
	import type { Id } from '$convex/_generated/dataModel';
	import { formatPairingCode, HEARTBEAT_THROTTLE_MS } from '$convex/shared/display_pairing';
	import {
		evaluateEffectivePowerState,
		isCommandExpired,
		type DisplayPowerConfigPayload
	} from '$convex/shared/display_power';
	import {
		clearStoredDisplayToken,
		DEFAULT_LOCAL_MEDIA_BASE_URL,
		readStoredDisplayToken,
		writeStoredDisplayToken
	} from '$lib/display-storage';
	import SlideshowStandby from '$lib/components/SlideshowStandby.svelte';
	import SlideshowPlayer from '$lib/components/SlideshowPlayer.svelte';
	import { MonitorSmartphone, RefreshCw } from '@lucide/svelte';

	type PairingRequestState = {
		requestId: Id<'display_pairing_requests'>;
		code: string;
		claimSecret: string;
		expiresAt: number;
	};

	const client = useConvexClient();

	let initialized = $state(false);
	let displayToken = $state<string | null>(null);
	let pairingRequest = $state<PairingRequestState | null>(null);
	let pairingError = $state('');
	let isRequestingCode = $state(false);
	let isClaiming = $state(false);
	let nowMs = $state(Date.now());
	// Bumped whenever the local Pi daemon downloads new media, so the player can reload
	// slides whose files were still downloading the first time it tried them.
	let mediaSyncNonce = $state(0);
	let tokenSyncPromise: Promise<void> = Promise.resolve();
	let lastTriggeredSyncKey = '';
	let lastForwardedCommandId = '';
	let lastAppliedDesiredState = $state<'on' | 'off' | null>(null);

	const pairingStatusQuery = useQuery(api.displays.watchPairingStatus, () =>
		!displayToken && pairingRequest
			? {
					requestId: pairingRequest.requestId,
					claimSecret: pairingRequest.claimSecret
				}
			: 'skip'
	);

	const sessionQuery = useQuery(api.displays.getSession, () =>
		displayToken ? { displayToken } : 'skip'
	);

	const playlistQuery = useQuery(api.slideshow.getForDisplay, () =>
		displayToken && sessionQuery.data?.valid ? { displayToken } : 'skip'
	);

	const powerQuery = useQuery(api.displayPower.getForDisplay, () =>
		displayToken && sessionQuery.data?.valid ? { displayToken } : 'skip'
	);

	const powerScheduleSyncKey = $derived.by(() => {
		const power = powerQuery.data;
		if (!power) return '';
		const overrides = power.overrides
			.map(
				(o) =>
					`${o.id}:${o.startDate}:${o.endDate}:${o.kind}:${o.onTime ?? ''}:${o.offTime ?? ''}:${o.targetScope}`
			)
			.join(',');
		return JSON.stringify({
			mode: power.scheduleMode,
			globalEnabled: power.globalEnabled,
			scheduleUpdatedAt: power.scheduleUpdatedAt,
			globalDays: power.globalDays,
			customDays: power.customDays,
			overrides
		});
	});

	// Stable identity for "the playlist + power schedule data a display should run".
	// Any playlist save, schedule/power change, or completed Drive media sync changes
	// this key so the local daemon immediately syncs without waiting for its 2-min poll.
	const displaySyncKey = $derived.by(() => {
		const data = playlistQuery.data;
		const powerKey = powerScheduleSyncKey;
		if (!data && !powerKey) return '';
		const playlistPart = data
			? `${data.playlistId ?? ''}:${data.updatedAt}:${data.driveLastSyncedAt ?? 0}:${data.schedules
					.map((s) => `${s.id}:${s.playlistId}:${s.startAt}:${s.endAt}`)
					.join(',')}`
			: '';
		return powerKey ? `${playlistPart}|${powerKey}` : playlistPart;
	});

	// Allow local loopback override via ?mediaBase= (for tests/dev); restrict to http/https + loopback/same-origin
	const localMediaBaseUrl = $derived.by(() => {
		const raw = page.url.searchParams.get('mediaBase')?.trim();
		if (!raw) return DEFAULT_LOCAL_MEDIA_BASE_URL;
		try {
			const parsed = new URL(raw);
			const isAllowedProtocol = parsed.protocol === 'http:' || parsed.protocol === 'https:';
			const isLoopback =
				parsed.hostname === '127.0.0.1' ||
				parsed.hostname === 'localhost' ||
				parsed.origin === page.url.origin;
			return isAllowedProtocol && isLoopback ? parsed.origin : DEFAULT_LOCAL_MEDIA_BASE_URL;
		} catch {
			return DEFAULT_LOCAL_MEDIA_BASE_URL;
		}
	});

	const secondsRemaining = $derived.by(() => {
		if (!pairingRequest) return 0;
		return Math.max(0, Math.ceil((pairingRequest.expiresAt - nowMs) / 1000));
	});

	const formattedCountdown = $derived.by(() => {
		const mins = Math.floor(secondsRemaining / 60);
		const secs = secondsRemaining % 60;
		return `${mins}:${String(secs).padStart(2, '0')}`;
	});

	const effectivePower = $derived.by(() => {
		const payload: DisplayPowerConfigPayload | null | undefined = powerQuery.data;
		if (!payload) return null;
		// Evaluate initial mount/boot state directly (`context: 'boot'`) so a rebooted or
		// freshly paired display aligns with the Pi daemon; once mounted, live schedule edits
		// defer until the next transition (`context: 'live'`).
		return evaluateEffectivePowerState(payload, nowMs, {
			context: lastAppliedDesiredState === null ? 'boot' : 'live',
			lastAppliedDesiredState
		});
	});

	async function startPairingRequest() {
		if (isRequestingCode) return;
		isRequestingCode = true;
		pairingError = '';
		try {
			const res = await client.mutation(api.displays.requestPairing, {});
			pairingRequest = {
				requestId: res.requestId,
				code: res.code,
				claimSecret: res.claimSecret,
				expiresAt: res.expiresAt
			};
			nowMs = Date.now();
		} catch (err) {
			pairingError = err instanceof Error ? err.message : 'Unable to start pairing request';
		} finally {
			isRequestingCode = false;
		}
	}

	async function claimApprovedToken(req: PairingRequestState) {
		if (isClaiming) return;
		isClaiming = true;
		pairingError = '';
		try {
			const claimed = await client.mutation(api.displays.claimDisplayToken, {
				requestId: req.requestId,
				claimSecret: req.claimSecret
			});
			writeStoredDisplayToken(claimed.displayToken);
			displayToken = claimed.displayToken;
			pairingRequest = null;
		} catch (err) {
			pairingError = err instanceof Error ? err.message : 'Unable to complete pairing';
			pairingRequest = null;
			void startPairingRequest();
		} finally {
			isClaiming = false;
		}
	}

	onMount(() => {
		if (!browser) return;
		document.documentElement.style.overflow = 'hidden';
		document.body.style.overflow = 'hidden';

		const saved = readStoredDisplayToken();
		displayToken = saved;
		initialized = true;
		if (!saved) {
			void startPairingRequest();
		}

		const tick = setInterval(() => {
			nowMs = Date.now();
		}, 1000);

		// Auto-reload unattended kiosks when a new Vercel build deploys so live displays
		// never stay stuck on stale frontend JS over a long-lived Convex WebSocket.
		const APP_UPDATE_POLL_MS = 5 * 60_000;
		const updateCheck = setInterval(() => {
			if (typeof updated?.check !== 'function') return;
			void updated
				.check()
				.then((hasUpdate) => {
					if (hasUpdate) {
						window.location.reload();
					}
				})
				.catch(() => {
					// Ignore transient network errors when polling version.json
				});
		}, APP_UPDATE_POLL_MS);

		return () => {
			clearInterval(tick);
			clearInterval(updateCheck);
			document.documentElement.style.overflow = '';
			document.body.style.overflow = '';
		};
	});

	// Claim the display token as soon as an Admin approves our pending code
	$effect(() => {
		if (
			!displayToken &&
			pairingRequest &&
			!isClaiming &&
			pairingStatusQuery.data?.status === 'approved'
		) {
			void claimApprovedToken(pairingRequest);
		}
	});

	// Auto-refresh expired pairing codes so an unattended TV always displays a valid code
	$effect(() => {
		if (
			initialized &&
			!displayToken &&
			pairingRequest &&
			!isRequestingCode &&
			!isClaiming &&
			nowMs >= pairingRequest.expiresAt
		) {
			pairingRequest = null;
			void startPairingRequest();
		}
	});

	// Push the active display token to the local Pi media daemon (best-effort;
	// harmless no-op when previewing in a desktop browser without the daemon).
	$effect(() => {
		if (!browser || !displayToken || !sessionQuery.data?.valid) return;
		const token = displayToken;
		const base = localMediaBaseUrl.replace(/\/+$/, '');
		tokenSyncPromise = fetch(`${base}/token`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ displayToken: token })
		})
			.then(() => undefined)
			.catch(() => {
				// Local daemon not running on this machine
			});
	});

	// Ask the local daemon to sync immediately whenever the display's playlist payload
	// changes (playlist save, schedule/default change, or a completed Drive folder sync).
	// `/sync` must never race ahead of the initial token handoff above.
	$effect(() => {
		if (!browser || !displayToken || !sessionQuery.data?.valid) return;
		const syncKey = displaySyncKey;
		if (!syncKey || syncKey === lastTriggeredSyncKey) return;
		lastTriggeredSyncKey = syncKey;
		const base = localMediaBaseUrl.replace(/\/+$/, '');
		let cancelled = false;
		void (async () => {
			try {
				await tokenSyncPromise;
				if (cancelled) return;
				const res = await fetch(`${base}/sync`, {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: '{}'
				});
				if (cancelled) return;
				if (!res.ok) return;
				const data = (await res.json()) as { downloaded?: number };
				if (cancelled) return;
				if (typeof data.downloaded === 'number' && data.downloaded > 0) {
					mediaSyncNonce += 1;
				}
			} catch {
				// Desktop browsers without a local daemon must keep working cleanly.
			}
		})();
		return () => {
			cancelled = true;
		};
	});

	// Track the last desired state applied so a mid-day schedule edit defers until the
	// next boundary without overwriting the held state while `pending_next_transition`.
	$effect(() => {
		const effective = effectivePower;
		if (!effective || effective.source === 'pending_next_transition') return;
		if (untrack(() => lastAppliedDesiredState) === effective.desiredState) return;
		lastAppliedDesiredState = effective.desiredState;
	});

	// Forward a newly issued power command to the local Pi daemon (best-effort; harmless
	// no-op when previewing in a desktop browser without the daemon). `/power/command`
	// must never race ahead of the initial token handoff above.
	$effect(() => {
		if (!browser || !displayToken || !sessionQuery.data?.valid) return;
		const payload = powerQuery.data;
		const cmd = payload?.lastCommand;
		if (!payload || !cmd) return;
		if (cmd.commandId === lastForwardedCommandId) return;
		lastForwardedCommandId = cmd.commandId;
		if (isCommandExpired(cmd, payload, Date.now())) return;
		const base = localMediaBaseUrl.replace(/\/+$/, '');
		void (async () => {
			try {
				await tokenSyncPromise;
				await fetch(`${base}/power/command`, {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify(cmd)
				});
			} catch {
				// Local daemon not running on this machine
			}
		})();
	});

	// Disconnect immediately if an Admin revokes this display
	$effect(() => {
		if (displayToken && sessionQuery.data && sessionQuery.data.valid === false) {
			const base = localMediaBaseUrl.replace(/\/+$/, '');
			void fetch(`${base}/token`, { method: 'DELETE' }).catch(() => {});
			clearStoredDisplayToken();
			displayToken = null;
			pairingRequest = null;
			// Forget what we already synced so re-pairing this same browser session
			// always re-runs the initial `POST /sync` handshake.
			lastTriggeredSyncKey = '';
			mediaSyncNonce = 0;
			lastForwardedCommandId = '';
			lastAppliedDesiredState = null;
			void startPairingRequest();
		}
	});

	// Throttled last-seen heartbeats while paired and active
	$effect(() => {
		if (!browser || !displayToken || !sessionQuery.data?.valid) return;
		const token = displayToken;
		const sendHeartbeat = () => {
			void client.mutation(api.displays.heartbeat, { displayToken: token }).catch(() => {
				// Ignore transient network errors; next interval retries
			});
		};
		sendHeartbeat();
		const id = setInterval(sendHeartbeat, HEARTBEAT_THROTTLE_MS);
		return () => clearInterval(id);
	});
</script>

<svelte:head>
	<title>HWIS Lobby Display</title>
</svelte:head>

{#if !initialized}
	<SlideshowStandby message="Initializing display..." />
{:else if displayToken && sessionQuery.isLoading}
	<SlideshowStandby message="Connecting to HWIS..." />
{:else if displayToken && sessionQuery.data?.valid}
	{#if effectivePower?.desiredState === 'off'}
		<main
			class="h-screen w-full bg-black"
			data-testid="slideshow.powered-off"
			aria-label="Display powered off"
		></main>
	{:else if playlistQuery.data}
		<SlideshowPlayer
			{displayToken}
			displayId={playlistQuery.data.displayId}
			displayName={sessionQuery.data.name}
			playlistId={playlistQuery.data.playlistId}
			playlistName={playlistQuery.data.playlistName}
			slides={playlistQuery.data.slides}
			schedules={playlistQuery.data.schedules}
			boards={playlistQuery.data.boards}
			{localMediaBaseUrl}
			{mediaSyncNonce}
		/>
	{:else}
		<SlideshowStandby displayName={sessionQuery.data.name} />
	{/if}
{:else}
	<main
		class="relative flex h-screen w-full flex-col items-center justify-center overflow-hidden bg-gradient-to-br from-[#050716] via-[#0c1230] to-[#050716] px-8 text-center text-white"
		data-testid="slideshow.pairing-screen"
	>
		<div
			class="mb-6 flex size-20 items-center justify-center rounded-3xl border border-indigo-300/20 bg-indigo-500/10 text-indigo-200"
		>
			<MonitorSmartphone class="size-10" aria-hidden="true" />
		</div>

		<p class="text-sm font-semibold tracking-[0.25em] text-indigo-300/80 uppercase">
			Hong Wen International School
		</p>
		<h1 class="mt-3 text-[clamp(2rem,3.5vw,3.75rem)] font-bold tracking-tight">
			Pair This Display
		</h1>
		<p class="mt-3 max-w-2xl text-[clamp(1rem,1.4vw,1.35rem)] text-indigo-100/75">
			Open <span class="font-semibold text-white">/admin/slideshow</span> on an Admin device and enter
			this 6-digit code to connect this screen.
		</p>

		{#if pairingRequest}
			<div
				class="mt-10 rounded-3xl border border-indigo-300/25 bg-white/5 px-12 py-8 shadow-[0_0_64px_rgba(99,102,241,0.2)] backdrop-blur"
			>
				<p
					class="font-mono text-[clamp(3.5rem,7vw,6.5rem)] leading-none font-black tracking-[0.18em] text-white"
					data-testid="slideshow.pairing-code"
				>
					{formatPairingCode(pairingRequest.code)}
				</p>
				<p class="mt-4 text-sm text-indigo-200/70" data-testid="slideshow.pairing-countdown">
					{#if isClaiming}
						Approved! Connecting display...
					{:else}
						Code refreshes automatically in {formattedCountdown}
					{/if}
				</p>
			</div>
		{:else if isRequestingCode}
			<div class="mt-10 flex items-center gap-3 text-indigo-200">
				<RefreshCw class="size-5 animate-spin" aria-hidden="true" />
				<span>Generating pairing code...</span>
			</div>
		{/if}

		{#if pairingError}
			<div
				class="mt-6 rounded-xl border border-red-400/30 bg-red-500/10 px-5 py-3 text-sm text-red-200"
				role="alert"
			>
				{pairingError}
			</div>
			<button
				type="button"
				onclick={() => void startPairingRequest()}
				class="mt-4 rounded-lg bg-white/10 px-4 py-2 text-sm font-medium text-white hover:bg-white/20"
			>
				Generate New Code
			</button>
		{/if}
	</main>
{/if}
