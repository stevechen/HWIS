<script lang="ts">
	import { Gift, Settings2, X } from '@lucide/svelte';
	import { untrack } from 'svelte';
	import type { Id } from '$convex/_generated/dataModel';
	import {
		MAX_REWARD_LABEL_LENGTH,
		MAX_REWARD_POINTS,
		MIN_REWARD_POINTS,
		defaultCustomRewardLabel,
		isChangeCharacterRewardId,
		isChangeSeatsRewardId,
		type ChangeSeatsBlockReason,
		type ClassroomRewardPreset
	} from '$convex/shared/esl_classroom';
	import { formatShortcutKeycap } from '$lib/esl/classroom-shortcuts';

	interface RewardTarget {
		id: Id<'esl_students'>;
		label: string;
		balance: number;
	}

	interface Props {
		open: boolean;
		targets: readonly RewardTarget[];
		rewards: readonly ClassroomRewardPreset[];
		canManage?: boolean;
		busy?: boolean;
		changeSeatsBlockReason?: ChangeSeatsBlockReason | null;
		onSelectReward: (reward: ClassroomRewardPreset) => void | Promise<void>;
		onSubmitCustom: (points: number, label: string) => void | Promise<void>;
		onOpenManage?: () => void;
		onClose: () => void;
	}

	let {
		open,
		targets,
		rewards,
		canManage = false,
		busy = false,
		changeSeatsBlockReason = null,
		onSelectReward,
		onSubmitCustom,
		onOpenManage,
		onClose
	}: Props = $props();

	const QUICK_POINT_CHIPS = [5, 10, 15, 30, 45] as const;

	let customPoints = $state<number | string | null>(15);
	let customReason = $state('');
	let customError = $state<string | null>(null);
	let pointsInputEl = $state<HTMLInputElement | null>(null);

	let wasOpen = false;
	$effect(() => {
		const isOpen = open;
		if (isOpen && !wasOpen) {
			untrack(() => {
				customPoints = rewards[0]?.points ?? 15;
				customReason = '';
				customError = null;
			});
		}
		wasOpen = isOpen;
	});

	const SEAT_BLOCK_LABELS: Readonly<Record<ChangeSeatsBlockReason, string>> = {
		select_one: 'Select 1 student',
		not_seated: 'Must be seated',
		absent: 'Student is absent',
		no_eligible_targets: 'No eligible seats'
	};

	function rewardBlockLabel(reward: ClassroomRewardPreset): string | null {
		if (isChangeCharacterRewardId(reward.id) && targets.length !== 1) {
			return 'Select 1 student';
		}
		if (isChangeSeatsRewardId(reward.id)) {
			const reason: ChangeSeatsBlockReason | null =
				targets.length !== 1 ? 'select_one' : changeSeatsBlockReason;
			return reason ? SEAT_BLOCK_LABELS[reason] : null;
		}
		return null;
	}

	const minBalance = $derived(
		targets.length > 0 ? Math.min(...targets.map((target) => target.balance)) : 0
	);

	const targetSummary = $derived.by(() => {
		if (targets.length === 0) return 'Selected students';
		if (targets.length === 1) return `${targets[0].label} (${targets[0].balance} pts)`;
		if (targets.length <= 3) {
			return targets.map((t) => `${t.label} (${t.balance})`).join(', ');
		}
		return `${targets
			.slice(0, 3)
			.map((t) => `${t.label} (${t.balance})`)
			.join(', ')} +${targets.length - 3} more`;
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

		const match = rewards.find((reward) => reward.shortcutCode === event.code);
		const blockLabel = match ? rewardBlockLabel(match) : null;
		if (match && !busy && targets.length > 0 && blockLabel === null && minBalance >= match.points) {
			event.preventDefault();
			event.stopPropagation();
			void onSelectReward(match);
		}
	}

	function submitCustom(event: SubmitEvent) {
		event.preventDefault();
		if (busy || targets.length === 0) return;
		const rawPoints = customPoints == null ? '' : String(customPoints).trim();
		const parsed = rawPoints === '' ? Number.NaN : Number(rawPoints);
		if (!Number.isInteger(parsed) || parsed < MIN_REWARD_POINTS || parsed > MAX_REWARD_POINTS) {
			customError = `Enter a whole number from ${MIN_REWARD_POINTS} to ${MAX_REWARD_POINTS}.`;
			pointsInputEl?.focus();
			return;
		}
		if (parsed > minBalance) {
			customError = `Need ${parsed - minBalance} more spendable point${parsed - minBalance === 1 ? '' : 's'} (lowest selected balance: ${minBalance}).`;
			pointsInputEl?.focus();
			return;
		}
		const trimmedReason = customReason.trim();
		if (trimmedReason.length > MAX_REWARD_LABEL_LENGTH) {
			customError = `Keep the reward name within ${MAX_REWARD_LABEL_LENGTH} characters.`;
			return;
		}
		customError = null;
		void onSubmitCustom(parsed, trimmedReason || defaultCustomRewardLabel());
	}
</script>

<svelte:window onkeydown={handleWindowKeydown} />

{#if open}
	<div class="fixed inset-0 z-60 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs">
		<button
			type="button"
			class="absolute inset-0 cursor-default"
			aria-label="Close reward menu"
			tabindex="-1"
			onclick={onClose}
		></button>
		<div
			class="bg-background animate-behavior-modal-in relative flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border-2 border-amber-500/60 shadow-2xl shadow-amber-950/20"
			role="dialog"
			aria-modal="true"
			aria-labelledby="redeem-modal-title"
			data-testid="classroom.redeem-modal"
		>
			<header
				class="flex items-start justify-between gap-3 border-b border-amber-500/20 bg-amber-500/10 px-5 py-4"
			>
				<div class="flex min-w-0 flex-col gap-1">
					<h2
						id="redeem-modal-title"
						class="flex items-center gap-2 text-lg font-extrabold tracking-tight text-amber-900 sm:text-xl dark:text-amber-200"
					>
						<Gift class="size-5 shrink-0" aria-hidden="true" />
						Redeem Points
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
							data-testid="classroom.redeem-modal.manage"
							onclick={() => {
								onOpenManage?.();
							}}
						>
							<Settings2 class="size-3.5" aria-hidden="true" />
							Manage rewards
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
				{#if rewards.length === 0}
					<p class="text-muted-foreground py-4 text-center text-sm">
						No rewards configured yet. Use Custom below or open Manage rewards.
					</p>
				{:else}
					<div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2 md:grid-cols-3">
						{#each rewards as reward, index (reward.id)}
							{const shortage = $derived(reward.points - minBalance)}
							{const blockLabel = $derived(rewardBlockLabel(reward))}
							{const canAfford = $derived(
								targets.length > 0 && blockLabel === null && shortage <= 0
							)}
							<button
								type="button"
								disabled={busy || !canAfford}
								style:animation-delay={`${Math.min(index * 18, 90)}ms`}
								data-testid={`classroom.reward-option.${reward.id}`}
								class={[
									'animate-behavior-tile-in group flex min-h-24 touch-manipulation flex-col justify-between gap-2 rounded-xl border-2 p-3 text-left transition-all duration-100 select-none',
									canAfford
										? 'border-amber-500/35 bg-amber-50/70 hover:-translate-y-0.5 hover:border-amber-500 hover:bg-amber-100/90 hover:shadow-md active:scale-95 dark:bg-amber-950/35 dark:hover:bg-amber-950/70'
										: 'border-border bg-muted/40 cursor-not-allowed opacity-60'
								]}
								onclick={() => {
									if (canAfford) void onSelectReward(reward);
								}}
							>
								<div class="flex w-full items-center justify-between gap-2">
									<kbd
										class="inline-flex min-w-7 items-center justify-center rounded-md border border-amber-600/30 bg-white px-1.5 py-0.5 font-mono text-xs font-bold text-amber-900 shadow-xs dark:border-amber-400/30 dark:bg-amber-900 dark:text-amber-100"
									>
										{formatShortcutKeycap(reward.shortcutCode)}
									</kbd>
									<span
										class={[
											'rounded-full px-2 py-0.5 text-sm font-extrabold tabular-nums',
											canAfford
												? 'bg-amber-600 text-white'
												: 'bg-muted-foreground/20 text-muted-foreground'
										]}
									>
										−{reward.points}
									</span>
								</div>
								<div class="flex flex-col gap-0.5">
									<span class="text-foreground text-sm leading-snug font-bold">{reward.label}</span>
									{#if blockLabel !== null}
										<span class="text-xs font-medium text-amber-700 dark:text-amber-300">
											{blockLabel}
										</span>
									{:else if !canAfford && targets.length > 0}
										<span class="text-xs font-medium text-rose-600 dark:text-rose-400">
											Need {shortage} more
										</span>
									{/if}
								</div>
							</button>
						{/each}
					</div>
				{/if}

				<form
					class="border-border bg-muted/40 flex flex-col gap-3 rounded-xl border p-3.5"
					data-testid="classroom.redeem-custom"
					onsubmit={submitCustom}
				>
					<div class="flex flex-wrap items-center justify-between gap-2">
						<div class="flex items-center gap-2 text-xs font-bold tracking-wide uppercase">
							<span>Custom / One-off Reward</span>
							<kbd
								class="border-border bg-background text-muted-foreground rounded border px-1.5 py-0.5 font-mono text-[10px]"
							>
								Space
							</kbd>
						</div>
						<div class="flex flex-wrap items-center gap-1">
							{#each QUICK_POINT_CHIPS as chip (chip)}
								<button
									type="button"
									class={[
										'min-w-8 rounded-md border px-2 py-1 text-xs font-bold tabular-nums transition-transform active:scale-95',
										Number(customPoints) === chip
											? 'border-amber-600 bg-amber-600 text-white'
											: 'border-border bg-background hover:bg-muted'
									]}
									onclick={() => {
										customPoints = chip;
										customError = null;
									}}
								>
									−{chip}
								</button>
							{/each}
						</div>
					</div>

					<div class="flex flex-col gap-2 sm:flex-row sm:items-center">
						<label class="flex shrink-0 items-center gap-1.5 text-sm font-semibold">
							<span class="text-amber-700 dark:text-amber-300">−</span>
							<input
								bind:this={pointsInputEl}
								type="number"
								min={MIN_REWARD_POINTS}
								max={MAX_REWARD_POINTS}
								step="1"
								aria-label="Custom reward point cost"
								data-testid="classroom.redeem-custom.points"
								bind:value={customPoints}
								oninput={() => {
									customError = null;
								}}
								class="border-input bg-background focus-visible:ring-ring h-10 w-20 rounded-lg border px-2.5 text-center text-sm font-bold tabular-nums focus-visible:ring-2 focus-visible:outline-none"
							/>
						</label>

						<input
							type="text"
							maxlength={MAX_REWARD_LABEL_LENGTH}
							placeholder="Reward name (optional)…"
							aria-label="Optional custom reward name"
							data-testid="classroom.redeem-custom.reason"
							bind:value={customReason}
							oninput={() => {
								customError = null;
							}}
							class="border-input bg-background placeholder:text-muted-foreground focus-visible:ring-ring h-10 min-w-0 flex-1 rounded-lg border px-3 text-sm focus-visible:ring-2 focus-visible:outline-none"
						/>

						<button
							type="submit"
							disabled={busy || targets.length === 0}
							data-testid="classroom.redeem-custom.submit"
							class="inline-flex h-10 shrink-0 items-center justify-center rounded-lg bg-amber-600 px-4 text-sm font-bold text-white transition-transform hover:bg-amber-700 active:scale-95 disabled:opacity-50"
						>
							Redeem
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
				<span>Redeeming only lowers spendable balance — Attitude grades are unaffected.</span>
				<span
					><kbd class="font-mono">Space</kbd> custom · <kbd class="font-mono">Esc</kbd> close</span
				>
			</footer>
		</div>
	</div>
{/if}
