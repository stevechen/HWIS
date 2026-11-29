<script lang="ts">
	/**
	 * Reusable P1–P8 partial-day period picker (with Morning / Afternoon toggles)
	 * enforcing the 1–7 period limit (not 0 or 8).
	 */
	let {
		periods = $bindable<number[]>([]),
		warning = $bindable(false),
		gapClass = 'gap-2'
	}: {
		periods?: number[];
		warning?: boolean;
		gapClass?: string;
	} = $props();

	const MORNING = [1, 2, 3, 4] as const;
	const AFTERNOON = [5, 6, 7, 8] as const;

	function toggleGroup(group: readonly number[]) {
		const hasAll = group.every((p) => periods.includes(p));
		if (hasAll) {
			periods = periods.filter((p) => !group.includes(p));
			warning = false;
			return;
		}
		const next = [...new Set([...periods, ...group])].sort((a, b) => a - b);
		if (next.length <= 7) {
			periods = next;
			warning = false;
		} else {
			warning = true;
		}
	}

	function togglePeriod(p: number) {
		const idx = periods.indexOf(p);
		if (idx >= 0) {
			periods = periods.toSpliced(idx, 1);
			warning = false;
		} else if (periods.length < 7) {
			periods = [...periods, p].sort((a, b) => a - b);
			warning = false;
		} else {
			warning = true;
		}
	}

	function isGroupActive(group: readonly number[]): boolean {
		return periods.length === group.length && group.every((p) => periods.includes(p));
	}
</script>

<div class="grid grid-cols-5 {gapClass}">
	<button
		type="button"
		onclick={() => toggleGroup(MORNING)}
		class="rounded border px-1.5 py-0.5 text-[10px] font-medium {isGroupActive(MORNING)
			? 'border-emerald-700 bg-emerald-700 text-white'
			: 'border-border bg-card text-foreground hover:bg-emerald-50 dark:hover:bg-emerald-950/30'}"
	>
		Morning
	</button>
	{#each MORNING as p (p)}
		<button
			type="button"
			onclick={() => togglePeriod(p)}
			class="rounded border px-1 py-0.5 text-[10px] font-semibold {periods.includes(p)
				? 'border-emerald-700 bg-emerald-700 text-white'
				: 'border-border bg-card text-foreground hover:bg-muted'}"
		>
			P{p}
		</button>
	{/each}
	<button
		type="button"
		onclick={() => toggleGroup(AFTERNOON)}
		class="rounded border px-1.5 py-0.5 text-[10px] font-medium {isGroupActive(AFTERNOON)
			? 'border-emerald-700 bg-emerald-700 text-white'
			: 'border-border bg-card text-foreground hover:bg-emerald-50 dark:hover:bg-emerald-950/30'}"
	>
		Afternoon
	</button>
	{#each AFTERNOON as p (p)}
		<button
			type="button"
			onclick={() => togglePeriod(p)}
			class="rounded border px-1 py-0.5 text-[10px] font-semibold {periods.includes(p)
				? 'border-emerald-700 bg-emerald-700 text-white'
				: 'border-border bg-card text-foreground hover:bg-muted'}"
		>
			P{p}
		</button>
	{/each}
</div>
<div class="mt-1 flex gap-1">
	{#if warning}
		<span class="text-[10px] text-red-600">A partial day needs 1–7 periods (not 0 or 8).</span>
	{/if}
</div>
