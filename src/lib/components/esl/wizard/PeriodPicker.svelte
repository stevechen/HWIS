<script lang="ts">
	import {
		classPeriodsFromOffPeriods,
		formatPeriodRanges,
		offPeriodsFromClassPeriods
	} from '$convex/shared/esl_events';
	import { ESL_PERIOD_NUMBERS } from '$convex/shared/esl_timetable';

	/**
	 * Reusable P1–P8 partial-day period picker.
	 *
	 * The admin selects the periods with NO class (highlighted amber); the bound
	 * `periods` prop stays in the stored `classPeriods` representation (the
	 * periods that still meet, 1–7). When `selectedOffPeriods` is bound, the
	 * picker reads and writes that list directly and `allowAllDay` lets all
	 * eight periods be marked off.
	 */
	let {
		periods = $bindable<number[]>([]),
		warning = $bindable(false),
		selectedOffPeriods = $bindable<number[] | undefined>(undefined),
		allowAllDay = false,
		selectedLabel = 'Off',
		emptyHint,
		gapClass = 'gap-1.5',
		disabled = false
	}: {
		periods?: number[];
		warning?: boolean;
		selectedOffPeriods?: number[] | undefined;
		allowAllDay?: boolean;
		selectedLabel?: string;
		emptyHint?: string;
		gapClass?: string;
		disabled?: boolean;
	} = $props();

	const MORNING = [1, 2, 3, 4] as const;
	const AFTERNOON = [5, 6, 7, 8] as const;

	const offPeriods = $derived.by(() => {
		const selected = selectedOffPeriods;
		return selected !== undefined
			? ESL_PERIOD_NUMBERS.filter((p) => selected.includes(p))
			: offPeriodsFromClassPeriods(periods);
	});
	const activeClassPeriods = $derived(ESL_PERIOD_NUMBERS.filter((p) => !offPeriods.includes(p)));
	const offSummary = $derived(formatPeriodRanges(offPeriods));
	const classSummary = $derived(
		selectedOffPeriods !== undefined
			? formatPeriodRanges(activeClassPeriods)
			: formatPeriodRanges(periods)
	);

	function applyOffPeriods(nextOff: number[]) {
		const sorted = ESL_PERIOD_NUMBERS.filter((p) => nextOff.includes(p));
		if (!allowAllDay && sorted.length >= 8) {
			warning = true;
			return;
		}
		warning = false;
		if (selectedOffPeriods !== undefined) {
			selectedOffPeriods = sorted;
		} else {
			periods = classPeriodsFromOffPeriods(sorted);
		}
	}

	function toggleGroup(group: readonly number[]) {
		const hasAll = group.every((p) => offPeriods.includes(p));
		if (hasAll) {
			applyOffPeriods(offPeriods.filter((p) => !group.includes(p)));
			return;
		}
		const next = [...new Set([...offPeriods, ...group])].sort((a, b) => a - b);
		applyOffPeriods(next);
	}

	function togglePeriod(p: number) {
		const idx = offPeriods.indexOf(p);
		if (idx >= 0) {
			applyOffPeriods(offPeriods.toSpliced(idx, 1));
		} else {
			applyOffPeriods([...offPeriods, p].sort((a, b) => a - b));
		}
	}

	function isGroupActive(group: readonly number[]): boolean {
		if (allowAllDay) return group.every((p) => offPeriods.includes(p));
		return offPeriods.length === group.length && group.every((p) => offPeriods.includes(p));
	}
</script>

<div class="space-y-1.5">
	<div class="grid grid-cols-5 {gapClass}">
		<button
			type="button"
			{disabled}
			aria-pressed={isGroupActive(MORNING)}
			onclick={() => toggleGroup(MORNING)}
			class="rounded border px-1.5 py-1 text-[11px] font-medium transition-colors {isGroupActive(
				MORNING
			)
				? 'border-amber-600 bg-amber-600 text-white dark:border-amber-500 dark:bg-amber-600'
				: 'border-border bg-card text-foreground hover:border-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/30'}"
		>
			Morning
		</button>
		{#each MORNING as p (p)}
			{const isOff = $derived(offPeriods.includes(p))}
			<button
				type="button"
				{disabled}
				aria-pressed={isOff}
				aria-label={`Period ${p} no class`}
				onclick={() => togglePeriod(p)}
				class="rounded border px-1 py-1 text-[11px] font-semibold transition-colors {isOff
					? 'border-amber-600 bg-amber-600 text-white dark:border-amber-500 dark:bg-amber-600'
					: 'border-border bg-card text-foreground hover:border-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/30'}"
			>
				P{p}
			</button>
		{/each}
		<button
			type="button"
			{disabled}
			aria-pressed={isGroupActive(AFTERNOON)}
			onclick={() => toggleGroup(AFTERNOON)}
			class="rounded border px-1.5 py-1 text-[11px] font-medium transition-colors {isGroupActive(
				AFTERNOON
			)
				? 'border-amber-600 bg-amber-600 text-white dark:border-amber-500 dark:bg-amber-600'
				: 'border-border bg-card text-foreground hover:border-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/30'}"
		>
			Afternoon
		</button>
		{#each AFTERNOON as p (p)}
			{const isOff = $derived(offPeriods.includes(p))}
			<button
				type="button"
				{disabled}
				aria-pressed={isOff}
				aria-label={`Period ${p} no class`}
				onclick={() => togglePeriod(p)}
				class="rounded border px-1 py-1 text-[11px] font-semibold transition-colors {isOff
					? 'border-amber-600 bg-amber-600 text-white dark:border-amber-500 dark:bg-amber-600'
					: 'border-border bg-card text-foreground hover:border-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/30'}"
			>
				P{p}
			</button>
		{/each}
	</div>
	<div class="min-h-4 text-[11px] leading-snug">
		{#if warning}
			<span class="font-medium text-red-600 dark:text-red-400" role="alert">
				For all 8 periods, use All day instead.
			</span>
		{:else if offPeriods.length === ESL_PERIOD_NUMBERS.length && allowAllDay}
			<span class="font-medium text-amber-700 dark:text-amber-400"
				>{selectedLabel}: All day (P1–P8)</span
			>
		{:else if offPeriods.length > 0}
			<span class="font-medium text-amber-700 dark:text-amber-400"
				>{selectedLabel}: {offSummary}</span
			>
			<span class="text-muted-foreground"> · Class: {classSummary}</span>
		{:else if allowAllDay}
			<span class="font-medium text-red-600 dark:text-red-400" role="alert"
				>{emptyHint ?? 'Select at least 1 period'}</span
			>
		{:else}
			<span class="text-muted-foreground">{emptyHint ?? 'Select 1–7 periods with no class'}</span>
		{/if}
	</div>
</div>
