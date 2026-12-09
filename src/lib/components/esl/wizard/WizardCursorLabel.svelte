<script lang="ts">
	import { computeCursorLabelPosition } from './wizard-placement';

	/**
	 * Floating cursor-following pill shown while placing an event on the
	 * semester wizard calendar. Purely visual (`aria-hidden="true"`,
	 * `pointer-events-none`) — screen readers continue using the step's
	 * `role="status"` live region.
	 */
	let {
		label,
		invalidReason = null,
		x = null,
		y = null,
		testId = 'wizard.cursor-label'
	}: {
		label: string | null;
		invalidReason?: string | null;
		x: number | null;
		y: number | null;
		testId?: string;
	} = $props();

	let pillWidth = $state(0);
	let pillHeight = $state(0);

	const visible = $derived(label !== null && x !== null && y !== null);
	const isInvalid = $derived(invalidReason !== null && invalidReason.length > 0);

	const position = $derived.by(() => {
		if (!visible || x === null || y === null) return { left: 0, top: 0 };
		const viewportWidth = typeof window !== 'undefined' ? window.innerWidth : x + 320;
		const viewportHeight = typeof window !== 'undefined' ? window.innerHeight : y + 120;
		return computeCursorLabelPosition({
			x,
			y,
			pillWidth,
			pillHeight,
			viewportWidth,
			viewportHeight
		});
	});
</script>

{#if visible && label !== null}
	<div
		data-testid={testId}
		data-invalid={isInvalid ? 'true' : 'false'}
		aria-hidden="true"
		bind:offsetWidth={pillWidth}
		bind:offsetHeight={pillHeight}
		style="transform: translate3d({position.left}px, {position.top}px, 0);"
		class="pointer-events-none fixed top-0 left-0 z-50 rounded-full border px-2.5 py-1 text-xs font-semibold whitespace-nowrap shadow-md select-none {isInvalid
			? 'border-red-700 bg-red-600 text-white dark:border-red-400 dark:bg-red-500 dark:text-white'
			: 'border-emerald-800 bg-emerald-700 text-white dark:border-emerald-400 dark:bg-emerald-500 dark:text-emerald-950'}"
	>
		<span>Setting: {label}</span>{#if isInvalid}<span class="opacity-90"
				>{' '}· {invalidReason}</span
			>{/if}
	</div>
{/if}
