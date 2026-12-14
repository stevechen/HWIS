<script lang="ts">
	import {
		classPeriodsFromOffPeriods,
		formatPeriodRanges,
		offPeriodsFromClassPeriods
	} from '$convex/shared/esl_events';

	/**
	 * Reusable P1–P8 partial-day period picker.
	 *
	 * The admin selects the periods with NO class (highlighted amber); the bound
	 * `periods` prop stays in the stored `classPeriods` representation (the
	 * periods that still meet, 1–7).
	 */
	let {
		periods = $bindable<number[]>([]),
		warning = $bindable(false),
		gapClass = 'gap-1.5',
		disabled = false
	}: {
		periods?: number[];
		warning?: boolean;
		gapClass?: string;
		disabled?: boolean;
	} = $props();

	const MORNING = [1, 2, 3, 4] as const;
	const AFTERNOON = [5, 6, 7, 8] as const;

	const offPeriods = $derived(offPeriodsFromClassPeriods(periods));
	const offSummary = $derived(formatPeriodRanges(offPeriods));
	const classSummary = $derived(formatPeriodRanges(periods));

	function applyOffPeriods(nextOff: number[]) {
		if (nextOff.length >= 8) {
			warning = true;
			return;
		}
		periods = classPeriodsFromOffPeriods(nextOff);
		warning = false;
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
			{@const isOff = offPeriods.includes(p)}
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
			{@const isOff = offPeriods.includes(p)}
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
		{:else if offPeriods.length > 0}
			<span class="font-medium text-amber-700 dark:text-amber-400">Off: {offSummary}</span>
			<span class="text-muted-foreground"> · Class: {classSummary}</span>
		{:else}
			<span class="text-muted-foreground">Select 1–7 periods with no class</span>
		{/if}
	</div>
</div>
