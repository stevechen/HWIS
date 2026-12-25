<script lang="ts">
	import {
		Clock,
		Maximize2,
		Minimize2,
		Pause,
		Play,
		Plus,
		RotateCcw,
		Timer,
		Volume2,
		VolumeX,
		X
	} from '@lucide/svelte';
	import { ESL_PERIODS, eslPeriodTimes } from '$convex/shared/esl_timetable';
	import { formatClockDuration, playWebAudioChime } from '$lib/esl/classroom-tools';
	import { taipeiNow, toMinutes } from '$lib/esl/time';

	interface Props {
		open: boolean;
		activePeriod?: number | null;
		onOpen: () => void;
		onClose: () => void;
	}

	let { open, activePeriod = null, onOpen, onClose }: Props = $props();

	type TimerMode = 'countdown' | 'stopwatch';

	const PRESET_MINUTES = [1, 2, 3, 5, 10] as const;
	const DEFAULT_COUNTDOWN_SECONDS = 300;
	const TICK_INTERVAL_MS = 200;

	const taipeiFormatter = new Intl.DateTimeFormat('en-US', {
		timeZone: 'Asia/Taipei',
		hour: '2-digit',
		minute: '2-digit',
		second: '2-digit',
		hour12: false
	});

	let mode = $state<TimerMode>('countdown');
	let nowMs = $state(Date.now());
	let muted = $state(false);

	// Countdown state (wall-clock anchored so background tab throttling cannot drift it)
	let configuredSeconds = $state(DEFAULT_COUNTDOWN_SECONDS);
	let remainingMs = $state(DEFAULT_COUNTDOWN_SECONDS * 1000);
	let countdownEndMs = $state<number | null>(null);
	let isFinished = $state(false);

	// Stopwatch state (wall-clock anchored)
	let stopwatchElapsedMs = $state(0);
	let stopwatchStartMs = $state<number | null>(null);

	let isRunning = $state(false);

	// Custom duration inputs
	let customMinutes = $state('5');
	let customSeconds = $state('0');

	const remainingSeconds = $derived(Math.ceil(remainingMs / 1000));
	const elapsedSeconds = $derived(Math.floor(stopwatchElapsedMs / 1000));

	const wallClockLabel = $derived.by(() => {
		const raw = taipeiFormatter.format(new Date(nowMs));
		return raw.startsWith('24:') ? `00:${raw.slice(3)}` : raw;
	});

	function taipeiSecondsOfDay(date: Date): number {
		const parts = taipeiFormatter.formatToParts(date);
		const read = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);
		return (read('hour') % 24) * 3600 + read('minute') * 60 + read('second');
	}

	const periodInfo = $derived.by(() => {
		const nowDate = new Date(nowMs);
		const { minutes } = taipeiNow(nowDate);
		const secondsNow = taipeiSecondsOfDay(nowDate);

		let periodNumber: number | null = activePeriod ?? null;
		let times: { start: string; end: string } | null =
			periodNumber !== null ? eslPeriodTimes(periodNumber) : null;

		if (times === null) {
			const matched = ESL_PERIODS.find(
				(slot) => toMinutes(slot.start) <= minutes && minutes < toMinutes(slot.end)
			);
			if (matched) {
				periodNumber = matched.period;
				times = { start: matched.start, end: matched.end };
			}
		}

		if (periodNumber === null || times === null) return null;

		const startSec = toMinutes(times.start) * 60;
		const endSec = toMinutes(times.end) * 60;
		const range = `${times.start}–${times.end}`;

		if (secondsNow >= startSec && secondsNow < endSec) {
			return {
				period: periodNumber,
				range,
				status: `${formatClockDuration(endSec - secondsNow)} left`
			};
		}
		if (secondsNow < startSec) {
			return {
				period: periodNumber,
				range,
				status: `starts in ${formatClockDuration(startSec - secondsNow)}`
			};
		}
		return {
			period: periodNumber,
			range,
			status: 'ended'
		};
	});

	const showMiniPill = $derived(
		!open &&
			(isRunning ||
				isFinished ||
				(mode === 'countdown' && remainingSeconds > 0 && remainingSeconds !== configuredSeconds) ||
				(mode === 'stopwatch' && elapsedSeconds > 0))
	);

	function tick() {
		const current = Date.now();
		nowMs = current;

		if (!isRunning) return;

		if (mode === 'countdown' && countdownEndMs !== null) {
			const left = Math.max(0, countdownEndMs - current);
			remainingMs = left;
			if (left === 0) {
				isRunning = false;
				countdownEndMs = null;
				isFinished = true;
				if (!muted) {
					playWebAudioChime();
				}
			}
		} else if (mode === 'stopwatch' && stopwatchStartMs !== null) {
			stopwatchElapsedMs = Math.max(0, current - stopwatchStartMs);
		}
	}

	$effect(() => {
		if (!open && !isRunning) return;
		tick();
		const intervalId = setInterval(tick, TICK_INTERVAL_MS);
		return () => {
			clearInterval(intervalId);
		};
	});

	function pause() {
		if (!isRunning) return;
		const current = Date.now();
		if (mode === 'countdown' && countdownEndMs !== null) {
			remainingMs = Math.max(0, countdownEndMs - current);
			countdownEndMs = null;
		} else if (mode === 'stopwatch' && stopwatchStartMs !== null) {
			stopwatchElapsedMs = Math.max(0, current - stopwatchStartMs);
			stopwatchStartMs = null;
		}
		isRunning = false;
	}

	function start() {
		const current = Date.now();
		nowMs = current;
		if (mode === 'countdown') {
			if (remainingMs <= 0) {
				remainingMs = configuredSeconds * 1000;
			}
			isFinished = false;
			countdownEndMs = current + remainingMs;
		} else {
			stopwatchStartMs = current - stopwatchElapsedMs;
		}
		isRunning = true;
	}

	function toggleRunning() {
		if (isRunning) {
			pause();
		} else {
			start();
		}
	}

	function switchMode(nextMode: TimerMode) {
		if (nextMode === mode) return;
		pause();
		mode = nextMode;
	}

	function applyCountdownSeconds(totalSeconds: number) {
		const clamped = Math.max(1, Math.min(99 * 60 + 59, Math.floor(totalSeconds)));
		pause();
		configuredSeconds = clamped;
		remainingMs = clamped * 1000;
		countdownEndMs = null;
		isFinished = false;
		customMinutes = String(Math.floor(clamped / 60));
		customSeconds = String(clamped % 60);
	}

	function selectPreset(minutes: number) {
		mode = 'countdown';
		applyCountdownSeconds(minutes * 60);
	}

	function handleCustomSubmit(event: SubmitEvent) {
		event.preventDefault();
		const mins = Number.parseInt(customMinutes, 10);
		const secs = Number.parseInt(customSeconds, 10);
		const safeMins = Number.isFinite(mins) && mins > 0 ? mins : 0;
		const safeSecs = Number.isFinite(secs) && secs > 0 ? secs : 0;
		const total = safeMins * 60 + safeSecs;
		if (total <= 0) return;
		mode = 'countdown';
		applyCountdownSeconds(total);
	}

	function addThirtySeconds() {
		const deltaMs = 30_000;
		if (mode !== 'countdown') return;
		isFinished = false;
		if (isRunning && countdownEndMs !== null) {
			countdownEndMs += deltaMs;
			remainingMs = Math.max(0, countdownEndMs - Date.now());
		} else {
			remainingMs += deltaMs;
		}
	}

	function resetTimer() {
		pause();
		if (mode === 'countdown') {
			remainingMs = configuredSeconds * 1000;
			countdownEndMs = null;
			isFinished = false;
		} else {
			stopwatchElapsedMs = 0;
			stopwatchStartMs = null;
		}
	}

	function handleWindowKeydown(event: KeyboardEvent) {
		if (!open) return;
		if (event.code === 'Escape') {
			event.preventDefault();
			onClose();
		}
	}
</script>

<svelte:window onkeydown={handleWindowKeydown} />

{#if open}
	<div
		class="fixed inset-0 z-50 flex flex-col bg-slate-950/95 text-white backdrop-blur-sm"
		role="dialog"
		aria-modal="true"
		aria-label="Classroom Clock and Timer"
		data-testid="classroom.timer-overlay"
	>
		<!-- Top bar -->
		<header
			class="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-4 py-3 sm:px-6 sm:py-4"
		>
			<div class="flex flex-wrap items-center gap-3">
				<div class="flex items-center gap-2 rounded-lg bg-slate-900 px-3 py-1.5">
					<Clock class="size-5 text-sky-400" aria-hidden="true" />
					<span class="font-mono text-lg font-semibold tabular-nums sm:text-xl">
						{wallClockLabel}
					</span>
					<span class="text-xs font-medium text-slate-400">Taipei</span>
				</div>

				{#if periodInfo}
					<div
						class="flex items-center gap-2 rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-1.5 text-sm font-medium text-sky-100 tabular-nums"
					>
						<span>Period P{periodInfo.period}</span>
						<span class="text-sky-400/70" aria-hidden="true">·</span>
						<span>{periodInfo.range}</span>
						<span class="text-sky-400/70" aria-hidden="true">·</span>
						<span class="font-semibold text-sky-300">{periodInfo.status}</span>
					</div>
				{/if}
			</div>

			<div class="flex items-center gap-2">
				<button
					type="button"
					class="inline-flex size-10 touch-manipulation items-center justify-center rounded-lg border border-slate-700 bg-slate-900 text-slate-200 transition-colors select-none hover:bg-slate-800 hover:text-white"
					aria-label={muted ? 'Unmute chime' : 'Mute chime'}
					aria-pressed={muted}
					title={muted ? 'Unmute chime' : 'Mute chime'}
					onclick={() => (muted = !muted)}
				>
					{#if muted}
						<VolumeX class="size-5 text-rose-400" aria-hidden="true" />
					{:else}
						<Volume2 class="size-5 text-emerald-400" aria-hidden="true" />
					{/if}
				</button>

				<button
					type="button"
					class="inline-flex h-10 touch-manipulation items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3 text-sm font-medium text-slate-200 transition-colors select-none hover:bg-slate-800 hover:text-white"
					aria-label="Minimize timer"
					onclick={onClose}
				>
					<Minimize2 class="size-4" aria-hidden="true" />
					<span class="hidden sm:inline">Minimize</span>
				</button>

				<button
					type="button"
					class="inline-flex size-10 touch-manipulation items-center justify-center rounded-lg border border-slate-700 bg-slate-900 text-slate-200 transition-colors select-none hover:bg-slate-800 hover:text-white"
					aria-label="Close timer"
					onclick={onClose}
				>
					<X class="size-5" aria-hidden="true" />
				</button>
			</div>
		</header>

		<!-- Main stage -->
		<main class="flex flex-1 flex-col items-center justify-center gap-6 overflow-y-auto px-4 py-6">
			<!-- Mode switcher -->
			<div
				class="inline-flex rounded-xl border border-slate-800 bg-slate-900 p-1"
				role="tablist"
				aria-label="Timer mode"
			>
				<button
					type="button"
					role="tab"
					aria-selected={mode === 'countdown'}
					class={[
						'inline-flex touch-manipulation items-center gap-2 rounded-lg px-5 py-2.5 text-sm font-semibold transition-colors select-none sm:text-base',
						mode === 'countdown'
							? 'bg-sky-500 text-slate-950 shadow'
							: 'text-slate-300 hover:bg-slate-800 hover:text-white'
					]}
					onclick={() => switchMode('countdown')}
				>
					<Timer class="size-4" aria-hidden="true" />
					Countdown
				</button>
				<button
					type="button"
					role="tab"
					aria-selected={mode === 'stopwatch'}
					class={[
						'inline-flex touch-manipulation items-center gap-2 rounded-lg px-5 py-2.5 text-sm font-semibold transition-colors select-none sm:text-base',
						mode === 'stopwatch'
							? 'bg-sky-500 text-slate-950 shadow'
							: 'text-slate-300 hover:bg-slate-800 hover:text-white'
					]}
					onclick={() => switchMode('stopwatch')}
				>
					<Clock class="size-4" aria-hidden="true" />
					Stopwatch
				</button>
			</div>

			{#if mode === 'countdown'}
				<div
					class="flex w-full max-w-4xl flex-col items-center gap-6"
					role="tabpanel"
					aria-label="Countdown timer"
				>
					{#if isFinished}
						<div
							class="animate-pulse rounded-full border border-amber-400/60 bg-amber-500/20 px-6 py-2 text-xl font-bold tracking-wide text-amber-200 uppercase sm:text-2xl"
							role="status"
							aria-live="assertive"
						>
							Time's Up!
						</div>
					{/if}

					<!-- Huge display -->
					<div
						class={[
							'font-mono text-[clamp(4.5rem,20vw,12rem)] leading-none font-bold tracking-tight tabular-nums transition-colors select-none',
							isFinished
								? 'text-amber-400'
								: remainingSeconds <= 10 && isRunning
									? 'text-rose-400'
									: 'text-white'
						]}
						data-testid="classroom.timer.display"
					>
						{formatClockDuration(remainingSeconds)}
					</div>

					<!-- Primary controls -->
					<div class="flex flex-wrap items-center justify-center gap-3">
						<button
							type="button"
							class={[
								'inline-flex min-w-36 touch-manipulation items-center justify-center gap-2.5 rounded-2xl px-7 py-4 text-lg font-bold transition-colors select-none',
								isRunning
									? 'bg-amber-400 text-slate-950 hover:bg-amber-300'
									: 'bg-emerald-400 text-slate-950 hover:bg-emerald-300'
							]}
							onclick={toggleRunning}
							data-testid="classroom.timer.toggle"
						>
							{#if isRunning}
								<Pause class="size-6" aria-hidden="true" />
								Pause
							{:else}
								<Play class="size-6" aria-hidden="true" />
								Start
							{/if}
						</button>

						<button
							type="button"
							class="inline-flex touch-manipulation items-center justify-center gap-2 rounded-2xl border border-slate-700 bg-slate-900 px-6 py-4 text-lg font-semibold text-white transition-colors select-none hover:bg-slate-800"
							onclick={addThirtySeconds}
						>
							<Plus class="size-5" aria-hidden="true" />
							30s
						</button>

						<button
							type="button"
							class="inline-flex touch-manipulation items-center justify-center gap-2 rounded-2xl border border-slate-700 bg-slate-900 px-6 py-4 text-lg font-semibold text-slate-200 transition-colors select-none hover:bg-slate-800 hover:text-white"
							onclick={resetTimer}
						>
							<RotateCcw class="size-5" aria-hidden="true" />
							Reset
						</button>
					</div>

					<!-- Presets & custom inputs -->
					<div class="flex w-full max-w-2xl flex-col items-center gap-4 pt-2">
						<div class="flex flex-wrap items-center justify-center gap-2">
							{#each PRESET_MINUTES as mins (mins)}
								<button
									type="button"
									class={[
										'min-w-16 touch-manipulation rounded-xl border px-4 py-2.5 text-sm font-semibold tabular-nums transition-colors select-none sm:text-base',
										configuredSeconds === mins * 60 && !isRunning
											? 'border-sky-400 bg-sky-500/20 text-sky-200'
											: 'border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800 hover:text-white'
									]}
									onclick={() => selectPreset(mins)}
									data-testid={`classroom.timer.preset-${mins}`}
								>
									{mins}m
								</button>
							{/each}
						</div>

						<form
							class="flex flex-wrap items-center justify-center gap-2 rounded-xl border border-slate-800 bg-slate-900/70 px-4 py-3"
							onsubmit={handleCustomSubmit}
						>
							<label class="flex items-center gap-1.5 text-sm text-slate-300">
								<input
									type="number"
									min="0"
									max="99"
									inputmode="numeric"
									aria-label="Custom minutes"
									bind:value={customMinutes}
									class="w-16 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-center font-mono text-base text-white tabular-nums focus:border-sky-400 focus:outline-none"
								/>
								<span>min</span>
							</label>
							<span class="font-mono text-slate-500" aria-hidden="true">:</span>
							<label class="flex items-center gap-1.5 text-sm text-slate-300">
								<input
									type="number"
									min="0"
									max="59"
									inputmode="numeric"
									aria-label="Custom seconds"
									bind:value={customSeconds}
									class="w-16 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-center font-mono text-base text-white tabular-nums focus:border-sky-400 focus:outline-none"
								/>
								<span>sec</span>
							</label>
							<button
								type="submit"
								class="ml-1 inline-flex touch-manipulation items-center rounded-lg bg-slate-100 px-4 py-1.5 text-sm font-semibold text-slate-950 transition-colors select-none hover:bg-white"
							>
								Set
							</button>
						</form>
					</div>
				</div>
			{:else}
				<div
					class="flex w-full max-w-4xl flex-col items-center gap-8"
					role="tabpanel"
					aria-label="Stopwatch"
				>
					<div
						class="font-mono text-[clamp(4.5rem,20vw,12rem)] leading-none font-bold tracking-tight text-white tabular-nums select-none"
						data-testid="classroom.timer.display"
					>
						{formatClockDuration(elapsedSeconds)}
					</div>

					<div class="flex flex-wrap items-center justify-center gap-3">
						<button
							type="button"
							class={[
								'inline-flex min-w-36 touch-manipulation items-center justify-center gap-2.5 rounded-2xl px-7 py-4 text-lg font-bold transition-colors select-none',
								isRunning
									? 'bg-amber-400 text-slate-950 hover:bg-amber-300'
									: 'bg-emerald-400 text-slate-950 hover:bg-emerald-300'
							]}
							onclick={toggleRunning}
							data-testid="classroom.timer.toggle"
						>
							{#if isRunning}
								<Pause class="size-6" aria-hidden="true" />
								Pause
							{:else}
								<Play class="size-6" aria-hidden="true" />
								Start
							{/if}
						</button>

						<button
							type="button"
							class="inline-flex touch-manipulation items-center justify-center gap-2 rounded-2xl border border-slate-700 bg-slate-900 px-6 py-4 text-lg font-semibold text-slate-200 transition-colors select-none hover:bg-slate-800 hover:text-white"
							onclick={resetTimer}
						>
							<RotateCcw class="size-5" aria-hidden="true" />
							Reset
						</button>
					</div>
				</div>
			{/if}
		</main>
	</div>
{/if}

{#if showMiniPill}
	<div
		class={[
			'fixed right-4 bottom-20 z-40 flex items-center gap-2 rounded-full border px-3 py-2 text-white shadow-2xl backdrop-blur-md',
			isFinished
				? 'animate-pulse border-amber-400 bg-amber-950/95'
				: 'border-slate-700 bg-slate-950/95'
		]}
		role="status"
		aria-live="polite"
		data-testid="classroom.timer-pill"
	>
		{#if mode === 'countdown'}
			<Timer
				class={['size-4 shrink-0', isFinished ? 'text-amber-300' : 'text-sky-400']}
				aria-hidden="true"
			/>
		{:else}
			<Clock class="size-4 shrink-0 text-sky-400" aria-hidden="true" />
		{/if}

		<span class="min-w-14 font-mono text-base font-bold tabular-nums">
			{formatClockDuration(mode === 'countdown' ? remainingSeconds : elapsedSeconds)}
		</span>

		<button
			type="button"
			class="inline-flex size-8 touch-manipulation items-center justify-center rounded-full bg-slate-800 text-white transition-colors select-none hover:bg-slate-700"
			aria-label={isRunning ? 'Pause timer' : 'Start timer'}
			onclick={toggleRunning}
		>
			{#if isRunning}
				<Pause class="size-4" aria-hidden="true" />
			{:else}
				<Play class="size-4" aria-hidden="true" />
			{/if}
		</button>

		<button
			type="button"
			class="inline-flex size-8 touch-manipulation items-center justify-center rounded-full bg-slate-800 text-white transition-colors select-none hover:bg-slate-700"
			aria-label="Expand timer"
			onclick={onOpen}
		>
			<Maximize2 class="size-4" aria-hidden="true" />
		</button>

		<button
			type="button"
			class="inline-flex size-8 touch-manipulation items-center justify-center rounded-full bg-slate-800 text-slate-300 transition-colors select-none hover:bg-rose-900/70 hover:text-white"
			aria-label="Dismiss and reset timer"
			onclick={resetTimer}
		>
			<X class="size-4" aria-hidden="true" />
		</button>
	</div>
{/if}
