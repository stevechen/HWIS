<script lang="ts">
	import { AlertTriangle, X } from '@lucide/svelte';
	import type { DiscreteScoreOption, DiscreteScoreTone } from '$convex/shared/esl_classroom';

	interface Props {
		studentId: string;
		studentDisplayName: string;
		colKey: string;
		colLabel: string;
		options: readonly DiscreteScoreOption[];
		value: number | undefined;
		canEdit: boolean;
		rowIndex?: number;
		colIndex?: number;
		onSelect: (nextValue: number | null) => void;
		onFocusCell?: () => void;
		onKeydown?: (event: KeyboardEvent & { currentTarget: HTMLDivElement }) => void;
		onPaste?: (event: ClipboardEvent & { currentTarget: HTMLDivElement }) => void;
	}

	let {
		studentId,
		studentDisplayName,
		colKey,
		colLabel,
		options,
		value,
		canEdit,
		rowIndex,
		colIndex,
		onSelect,
		onFocusCell,
		onKeydown,
		onPaste
	}: Props = $props();

	const SELECTED_TONE_CLASSES: Readonly<Record<DiscreteScoreTone, string>> = {
		complete:
			'bg-emerald-100 text-emerald-900 shadow-2xs ring-1 ring-emerald-300/80 dark:bg-emerald-950/80 dark:text-emerald-200 dark:ring-emerald-700/80',
		partial:
			'bg-amber-400 text-amber-950 shadow-xs ring-1 ring-amber-500 dark:bg-amber-500 dark:text-amber-950 dark:ring-amber-400',
		missing:
			'bg-rose-600 text-white shadow-xs ring-1 ring-rose-700 dark:bg-rose-500 dark:text-white dark:ring-rose-400'
	};

	const isLegacyValue = $derived(
		value !== undefined && !options.some((option) => option.value === value)
	);
	const allowedValuesLabel = $derived(options.map((option) => option.label).join(', '));
</script>

<div class="flex flex-wrap items-center justify-center gap-1">
	<!-- Composite focusable gradebook cell: inner option buttons handle pointer clicks while the group handles cell shortcuts and paste. -->
	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
	<div
		role="group"
		tabindex={canEdit ? 0 : -1}
		data-testid={`grades.cell.${studentId}.${colKey}`}
		data-grade-row={rowIndex}
		data-grade-col={colIndex}
		aria-label={`${studentDisplayName} ${colLabel}`}
		aria-disabled={!canEdit}
		class="border-input bg-muted/40 inline-flex items-center gap-0.5 rounded-md border p-0.5 focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:outline-none"
		onfocusin={onFocusCell}
		onkeydown={onKeydown}
		onpaste={onPaste}
	>
		{#each options as option (option.value)}
			{const selected = $derived(value === option.value)}
			<button
				type="button"
				tabindex={-1}
				data-testid={`grades.cell.${studentId}.${colKey}.${option.value}`}
				aria-pressed={selected}
				aria-label={`${studentDisplayName} ${colLabel} ${option.label}: ${option.description}`}
				title={`${option.label}: ${option.description}`}
				disabled={!canEdit}
				class={`h-7 min-w-8 rounded px-1.5 font-mono text-xs font-semibold tabular-nums transition-colors disabled:opacity-60 ${
					selected
						? SELECTED_TONE_CLASSES[option.tone]
						: 'text-muted-foreground hover:bg-background hover:text-foreground'
				}`}
				onclick={() => {
					onSelect(selected ? null : option.value);
				}}
			>
				{option.label}
			</button>
		{/each}
	</div>

	{#if isLegacyValue}
		<span
			data-testid={`grades.cell.${studentId}.${colKey}.legacy`}
			title={`Legacy ${colLabel} score (${value}). Choose ${allowedValuesLabel} or clear.`}
			class="inline-flex items-center gap-0.5 rounded bg-amber-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-900 tabular-nums ring-1 ring-amber-300 dark:bg-amber-950/80 dark:text-amber-200 dark:ring-amber-700"
		>
			<AlertTriangle class="size-2.5 shrink-0" />
			<span>{value}</span>
			{#if canEdit}
				<button
					type="button"
					tabindex={-1}
					aria-label={`Clear legacy ${colLabel} score ${value} for ${studentDisplayName}`}
					title="Clear legacy score"
					class="ml-0.5 inline-flex size-3.5 items-center justify-center rounded-sm hover:bg-amber-200/80 dark:hover:bg-amber-900/80"
					onclick={() => {
						onSelect(null);
					}}
				>
					<X class="size-2.5" />
				</button>
			{/if}
		</span>
	{/if}
</div>
