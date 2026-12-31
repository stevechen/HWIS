<script lang="ts">
	import { History, Undo2, X } from '@lucide/svelte';
	import type { Doc, Id } from '$convex/_generated/dataModel';
	import { formatEslMonthDay } from '$convex/shared/esl_classroom';
	import { studentDisplayName, type SeatingStudent } from '$lib/components/esl/seating/types';

	type BehaviorEvent = NonNullable<Doc<'esl_classroom_sessions'>['behaviorEvents']>[number];
	type RedemptionEvent = NonNullable<Doc<'esl_classroom_sessions'>['redemptionEvents']>[number];

	type ActivityRow =
		| { kind: 'behavior'; event: BehaviorEvent }
		| { kind: 'redemption'; event: RedemptionEvent };

	interface Props {
		events: readonly BehaviorEvent[];
		redemptionEvents?: readonly RedemptionEvent[];
		studentsById: ReadonlyMap<Id<'esl_students'>, SeatingStudent>;
		labelByStudentId: ReadonlyMap<Id<'esl_students'>, string>;
		viewingDate: string;
		canEdit: boolean;
		onReverseEvent: (eventId: string) => void | Promise<void>;
		onReverseRedemption?: (eventId: string) => void | Promise<void>;
		onClose: () => void;
	}

	let {
		events,
		redemptionEvents = [],
		studentsById,
		labelByStudentId,
		viewingDate,
		canEdit,
		onReverseEvent,
		onReverseRedemption,
		onClose
	}: Props = $props();

	let reversingId = $state<string | null>(null);

	const timeFormatter = new Intl.DateTimeFormat('en-US', {
		timeZone: 'Asia/Taipei',
		hour: '2-digit',
		minute: '2-digit',
		hour12: false
	});

	const sortedEvents = $derived<ActivityRow[]>(
		[
			...events.map((event): ActivityRow => ({ kind: 'behavior', event })),
			...redemptionEvents.map((event): ActivityRow => ({ kind: 'redemption', event }))
		].sort((a, b) => b.event.at - a.event.at || b.event.eventId.localeCompare(a.event.eventId))
	);

	function formatTime(at: number): string {
		const raw = timeFormatter.format(new Date(at));
		return raw.startsWith('24:') ? `00:${raw.slice(3)}` : raw;
	}

	function studentName(studentId: Id<'esl_students'>, schoolStudentId: string): string {
		const student = studentsById.get(studentId);
		return student ? studentDisplayName(student, labelByStudentId) : schoolStudentId;
	}

	async function handleReverse(row: ActivityRow) {
		if (!canEdit || reversingId !== null) return;
		reversingId = row.event.eventId;
		try {
			if (row.kind === 'redemption') {
				await onReverseRedemption?.(row.event.eventId);
			} else {
				await onReverseEvent(row.event.eventId);
			}
		} finally {
			reversingId = null;
		}
	}

	function handleWindowKeydown(event: KeyboardEvent) {
		if (event.code === 'Escape') {
			event.preventDefault();
			event.stopPropagation();
			onClose();
		}
	}
</script>

<svelte:window onkeydown={handleWindowKeydown} />

<div class="fixed inset-0 z-60 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
	<button
		type="button"
		class="absolute inset-0 cursor-default"
		aria-label="Close recent activity"
		tabindex="-1"
		onclick={onClose}
	></button>
	<div
		class="border-border bg-background animate-behavior-modal-in relative flex max-h-[85vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border shadow-2xl"
		role="dialog"
		aria-modal="true"
		aria-labelledby="activity-dialog-title"
		data-testid="classroom.activity-dialog"
	>
		<header class="border-border flex items-center justify-between gap-3 border-b px-5 py-4">
			<div class="flex flex-col gap-0.5">
				<h2 id="activity-dialog-title" class="flex items-center gap-2 text-lg font-bold">
					<History class="size-5" aria-hidden="true" />
					Recent Activity · {formatEslMonthDay(viewingDate)}
				</h2>
				<p class="text-muted-foreground text-xs">
					Reverse any individual behavior award or reward redemption out of order.
				</p>
			</div>
			<button
				type="button"
				class="text-muted-foreground hover:bg-muted hover:text-foreground inline-flex size-9 items-center justify-center rounded-lg"
				aria-label="Close"
				onclick={onClose}
			>
				<X class="size-4" aria-hidden="true" />
			</button>
		</header>

		<div class="flex-1 overflow-y-auto p-4">
			{#if sortedEvents.length === 0}
				<p class="text-muted-foreground py-8 text-center text-sm">
					No behavior awards or redemptions recorded for this class date yet.
				</p>
			{:else}
				<ul class="flex flex-col gap-2">
					{#each sortedEvents as row (`${row.kind}:${row.event.eventId}`)}
						{const ev = $derived(row.event)}
						{const reversed = $derived(ev.reversedAt !== undefined)}
						{const isRedemption = $derived(row.kind === 'redemption')}
						{const isPositive = $derived(
							row.kind === 'behavior' && row.event.polarity === 'positive'
						)}
						<li
							data-testid={`classroom.activity.row.${ev.eventId}`}
							class={[
								'border-border flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-sm',
								reversed ? 'bg-muted/40 opacity-65' : 'bg-card'
							]}
						>
							<div class="flex min-w-0 flex-1 items-center gap-2.5">
								<span class="text-muted-foreground shrink-0 font-mono text-xs tabular-nums">
									{formatTime(ev.at)}
								</span>
								<span
									class={[
										'shrink-0 rounded-full px-2 py-0.5 text-xs font-extrabold tabular-nums',
										reversed
											? 'bg-muted text-muted-foreground line-through'
											: isRedemption
												? 'bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-100'
												: isPositive
													? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-100'
													: 'bg-rose-100 text-rose-800 dark:bg-rose-900 dark:text-rose-100'
									]}
								>
									{isPositive ? '+' : '−'}{ev.points}
								</span>
								<div class={['min-w-0 flex-1', reversed && 'line-through']}>
									<span class="font-semibold">
										{studentName(ev.studentId, ev.schoolStudentId)}
									</span>
									<span class="text-muted-foreground">
										· {ev.label}{#if row.kind === 'redemption' && row.event.swapWithStudentId}
											(with {studentName(
												row.event.swapWithStudentId,
												row.event.swapWithSchoolStudentId ?? ''
											)}){/if}</span
									>
								</div>
								{#if isRedemption}
									<span
										class="shrink-0 rounded-full border border-amber-500/40 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 uppercase dark:bg-amber-950/60 dark:text-amber-200"
									>
										Redeem
									</span>
								{/if}
								{#if ev.isTemp}
									<span
										class="border-border bg-muted text-muted-foreground shrink-0 rounded-full border px-1.5 py-0.5 text-[10px] font-semibold uppercase"
									>
										Temp
									</span>
								{/if}
							</div>

							{#if reversed}
								<span
									class="text-muted-foreground border-border shrink-0 rounded-full border px-2 py-0.5 text-xs font-medium"
								>
									Reversed
								</span>
							{:else if canEdit}
								<button
									type="button"
									disabled={reversingId !== null}
									data-testid={`classroom.activity.reverse.${ev.eventId}`}
									class="border-border hover:bg-muted inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold disabled:opacity-50"
									onclick={() => {
										void handleReverse(row);
									}}
								>
									<Undo2 class="size-3.5" aria-hidden="true" />
									Reverse
								</button>
							{/if}
						</li>
					{/each}
				</ul>
			{/if}
		</div>
	</div>
</div>
