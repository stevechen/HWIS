<script lang="ts">
	import { Settings2, Sparkles, ThumbsDown, X } from '@lucide/svelte';
	import { untrack } from 'svelte';
	import {
		MAX_BEHAVIOR_LABEL_LENGTH,
		MAX_CUSTOM_BEHAVIOR_POINTS,
		MIN_CUSTOM_BEHAVIOR_POINTS,
		defaultCustomBehaviorLabel,
		type ClassroomBehaviorPolarity,
		type ClassroomBehaviorPreset
	} from '$convex/shared/esl_classroom';
	import { formatShortcutKeycap } from '$lib/esl/classroom-shortcuts';

	interface Props {
		open: boolean;
		polarity: ClassroomBehaviorPolarity;
		targetLabels: readonly string[];
		behaviors: readonly ClassroomBehaviorPreset[];
		doubleTapBehaviorId?: string | null;
		canManage?: boolean;
		busy?: boolean;
		onSelectPreset: (preset: ClassroomBehaviorPreset) => void | Promise<void>;
		onSubmitCustom: (points: number, label: string) => void | Promise<void>;
		onOpenManage?: () => void;
		onClose: () => void;
	}

	let {
		open,
		polarity,
		targetLabels,
		behaviors,
		doubleTapBehaviorId = null,
		canManage = false,
		busy = false,
		onSelectPreset,
		onSubmitCustom,
		onOpenManage,
		onClose
	}: Props = $props();

	const QUICK_POINT_CHIPS = [1, 2, 3, 5] as const;

	let customPoints = $state<number | string | null>(1);
	let customReason = $state('');
	let customError = $state<string | null>(null);
	let pointsInputEl = $state<HTMLInputElement | null>(null);

	let wasOpen = false;
	let lastPolarity = untrack(() => polarity);
	$effect(() => {
		const isOpen = open;
		const currentPolarity = polarity;
		if (isOpen && (!wasOpen || currentPolarity !== lastPolarity)) {
			untrack(() => {
				customPoints = currentPolarity === 'positive' ? 2 : 1;
				customReason = '';
				customError = null;
			});
		}
		wasOpen = isOpen;
		lastPolarity = currentPolarity;
	});

	const isPositive = $derived(polarity === 'positive');
	const activePresets = $derived(behaviors.filter((preset) => preset.polarity === polarity));

	const targetSummary = $derived.by(() => {
		if (targetLabels.length === 0) return 'Selected students';
		if (targetLabels.length <= 3) return targetLabels.join(', ');
		return `${targetLabels.slice(0, 3).join(', ')} +${targetLabels.length - 3} more`;
	});

	function isTextEditableTarget(target: EventTarget | null): boolean {
		if (!(target instanceof HTMLElement)) return false;
		if (target.isContentEditable) return true;
		const tag = target.tagName;
		return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
	}

	function focusCustomPoints() {
		pointsInputEl?.focus();
		pointsInputEl?.select();
	}

	function handleWindowKeydown(event: KeyboardEvent) {
		if (!open) return;
		if (event.code === 'Escape') {
			event.preventDefault();
			event.stopPropagation();
			onClose();
			return;
		}
		if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
		if (isTextEditableTarget(event.target)) return;

		if (event.code === 'Space') {
			event.preventDefault();
			event.stopPropagation();
			focusCustomPoints();
			return;
		}

		const match = activePresets.find((preset) => preset.shortcutCode === event.code);
		if (match && !busy) {
			event.preventDefault();
			event.stopPropagation();
			void onSelectPreset(match);
		}
	}

	function submitCustom(event: SubmitEvent) {
		event.preventDefault();
		if (busy) return;
		const rawPoints = customPoints == null ? '' : String(customPoints).trim();
		const parsed = rawPoints === '' ? Number.NaN : Number(rawPoints);
		if (
			!Number.isInteger(parsed) ||
			parsed < MIN_CUSTOM_BEHAVIOR_POINTS ||
			parsed > MAX_CUSTOM_BEHAVIOR_POINTS
		) {
			customError = `Enter a whole number from ${MIN_CUSTOM_BEHAVIOR_POINTS} to ${MAX_CUSTOM_BEHAVIOR_POINTS}.`;
			pointsInputEl?.focus();
			return;
		}
		const trimmedReason = customReason.trim();
		if (trimmedReason.length > MAX_BEHAVIOR_LABEL_LENGTH) {
			customError = `Keep the reason within ${MAX_BEHAVIOR_LABEL_LENGTH} characters.`;
			return;
		}
		customError = null;
		void onSubmitCustom(parsed, trimmedReason || defaultCustomBehaviorLabel(polarity));
	}
</script>

<svelte:window onkeydown={handleWindowKeydown} />

{#if open}
	<div class="fixed inset-0 z-60 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs">
		<button
			type="button"
			class="absolute inset-0 cursor-default"
			aria-label="Close behavior menu"
			tabindex="-1"
			onclick={onClose}
		></button>
		<div
			class={[
				'bg-background animate-behavior-modal-in relative flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border-2 shadow-2xl',
				isPositive
					? 'border-emerald-500/60 shadow-emerald-950/20'
					: 'border-rose-500/60 shadow-rose-950/20'
			]}
			role="dialog"
			aria-modal="true"
			aria-labelledby="behavior-modal-title"
			data-testid="classroom.behavior-modal"
			data-polarity={polarity}
		>
			<header
				class={[
					'flex items-start justify-between gap-3 border-b px-5 py-4',
					isPositive
						? 'border-emerald-500/20 bg-emerald-500/10'
						: 'border-rose-500/20 bg-rose-500/10'
				]}
			>
				<div class="flex min-w-0 flex-col gap-1">
					<h2
						id="behavior-modal-title"
						class={[
							'flex items-center gap-2 text-lg font-extrabold tracking-tight sm:text-xl',
							isPositive
								? 'text-emerald-800 dark:text-emerald-200'
								: 'text-rose-800 dark:text-rose-200'
						]}
					>
						{#if isPositive}
							<Sparkles class="size-5 shrink-0" aria-hidden="true" />
							Positive Behavior
						{:else}
							<ThumbsDown class="size-5 shrink-0" aria-hidden="true" />
							Negative Behavior
						{/if}
					</h2>
					<p class="text-muted-foreground truncate text-sm font-medium">
						For <span class="text-foreground font-semibold">{targetSummary}</span>
					</p>
				</div>

				<div class="flex shrink-0 items-center gap-2">
					{#if canManage && onOpenManage}
						<button
							type="button"
							class="border-border bg-background/80 hover:bg-muted inline-flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors"
							data-testid="classroom.behavior-modal.manage"
							onclick={() => {
								onOpenManage?.();
							}}
						>
							<Settings2 class="size-3.5" aria-hidden="true" />
							Manage behaviors
						</button>
					{/if}
					<button
						type="button"
						class="text-muted-foreground hover:bg-muted hover:text-foreground inline-flex size-9 items-center justify-center rounded-lg transition-colors"
						aria-label="Close"
						onclick={onClose}
					>
						<X class="size-4" aria-hidden="true" />
					</button>
				</div>
			</header>

			<div class="flex flex-col gap-4 overflow-y-auto p-5">
				{#if activePresets.length === 0}
					<p class="text-muted-foreground py-4 text-center text-sm">
						No {polarity} behaviors configured yet. Use Custom below or open Manage behaviors.
					</p>
				{:else}
					<div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2 md:grid-cols-3">
						{#each activePresets as preset, index (preset.id)}
							{const sign = $derived(isPositive ? '+' : '−')}
							<button
								type="button"
								disabled={busy}
								style:animation-delay={`${Math.min(index * 18, 90)}ms`}
								data-testid={`classroom.behavior-option.${preset.id}`}
								class={[
									'animate-behavior-tile-in group flex min-h-20 touch-manipulation flex-col justify-between gap-2 rounded-xl border-2 p-3 text-left transition-all duration-100 select-none hover:-translate-y-0.5 active:scale-95 disabled:pointer-events-none disabled:opacity-50',
									isPositive
										? 'border-emerald-500/30 bg-emerald-50/70 hover:border-emerald-500 hover:bg-emerald-100/90 hover:shadow-md dark:bg-emerald-950/40 dark:hover:bg-emerald-950/75'
										: 'border-rose-500/30 bg-rose-50/70 hover:border-rose-500 hover:bg-rose-100/90 hover:shadow-md dark:bg-rose-950/40 dark:hover:bg-rose-950/75'
								]}
								onclick={() => {
									void onSelectPreset(preset);
								}}
							>
								<div class="flex w-full items-center justify-between gap-2">
									<kbd
										class={[
											'inline-flex min-w-7 items-center justify-center rounded-md border px-1.5 py-0.5 font-mono text-xs font-bold shadow-xs',
											isPositive
												? 'border-emerald-600/30 bg-white text-emerald-800 dark:border-emerald-400/30 dark:bg-emerald-900 dark:text-emerald-100'
												: 'border-rose-600/30 bg-white text-rose-800 dark:border-rose-400/30 dark:bg-rose-900 dark:text-rose-100'
										]}
									>
										{formatShortcutKeycap(preset.shortcutCode)}
									</kbd>
									<div class="flex items-center gap-1">
										{#if preset.id === doubleTapBehaviorId}
											<span
												class="rounded bg-amber-500/20 px-1 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-200"
												title="Double-tap seat quick award"
											>
												2×
											</span>
										{/if}
										<span
											class={[
												'rounded-full px-2 py-0.5 text-sm font-extrabold tabular-nums transition-transform group-hover:scale-110',
												isPositive ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'
											]}
										>
											{sign}{preset.points}
										</span>
									</div>
								</div>
								<span class="text-foreground text-sm leading-snug font-bold">{preset.label}</span>
							</button>
						{/each}
					</div>
				{/if}

				<form
					class="border-border bg-muted/40 flex flex-col gap-3 rounded-xl border p-3.5"
					data-testid="classroom.behavior-custom"
					onsubmit={submitCustom}
				>
					<div class="flex flex-wrap items-center justify-between gap-2">
						<div class="flex items-center gap-2 text-xs font-bold tracking-wide uppercase">
							<span>Custom / Temporary</span>
							<kbd
								class="border-border bg-background text-muted-foreground rounded border px-1.5 py-0.5 font-mono text-[10px]"
							>
								Space
							</kbd>
						</div>
						<div class="flex items-center gap-1">
							{#each QUICK_POINT_CHIPS as chip (chip)}
								<button
									type="button"
									class={[
										'min-w-8 rounded-md border px-2 py-1 text-xs font-bold tabular-nums transition-transform active:scale-95',
										Number(customPoints) === chip
											? isPositive
												? 'border-emerald-600 bg-emerald-600 text-white'
												: 'border-rose-600 bg-rose-600 text-white'
											: 'border-border bg-background hover:bg-muted'
									]}
									onclick={() => {
										customPoints = chip;
										customError = null;
									}}
								>
									{isPositive ? '+' : '−'}{chip}
								</button>
							{/each}
						</div>
					</div>

					<div class="flex flex-col gap-2 sm:flex-row sm:items-center">
						<label class="flex shrink-0 items-center gap-1.5 text-sm font-semibold">
							<span
								class={isPositive
									? 'text-emerald-700 dark:text-emerald-300'
									: 'text-rose-700 dark:text-rose-300'}
							>
								{isPositive ? '+' : '−'}
							</span>
							<input
								bind:this={pointsInputEl}
								type="number"
								min={MIN_CUSTOM_BEHAVIOR_POINTS}
								max={MAX_CUSTOM_BEHAVIOR_POINTS}
								step="1"
								aria-label="Custom point value"
								data-testid="classroom.behavior-custom.points"
								bind:value={customPoints}
								oninput={() => {
									customError = null;
								}}
								class="border-input bg-background focus-visible:ring-ring h-10 w-20 rounded-lg border px-2.5 text-center text-sm font-bold tabular-nums focus-visible:ring-2 focus-visible:outline-none"
							/>
						</label>

						<input
							type="text"
							maxlength={MAX_BEHAVIOR_LABEL_LENGTH}
							placeholder="Optional temp reason…"
							aria-label="Optional temporary behavior reason"
							data-testid="classroom.behavior-custom.reason"
							bind:value={customReason}
							oninput={() => {
								customError = null;
							}}
							class="border-input bg-background placeholder:text-muted-foreground focus-visible:ring-ring h-10 min-w-0 flex-1 rounded-lg border px-3 text-sm focus-visible:ring-2 focus-visible:outline-none"
						/>

						<button
							type="submit"
							disabled={busy}
							data-testid="classroom.behavior-custom.submit"
							class={[
								'inline-flex h-10 shrink-0 items-center justify-center rounded-lg px-4 text-sm font-bold text-white transition-transform active:scale-95 disabled:opacity-50',
								isPositive ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-rose-600 hover:bg-rose-700'
							]}
						>
							Apply
						</button>
					</div>

					{#if customError}
						<p class="text-destructive text-xs font-medium" role="alert">{customError}</p>
					{/if}
				</form>
			</div>

			<footer
				class="border-border text-muted-foreground flex flex-wrap items-center justify-between gap-2 border-t px-5 py-2.5 text-xs"
			>
				<span
					>Press a behavior key to award instantly · <kbd class="font-mono">Esc</kbd> to cancel</span
				>
				<span
					><kbd class="font-mono">Space</kbd> custom · <kbd class="font-mono">Enter</kbd> apply</span
				>
			</footer>
		</div>
	</div>
{/if}
