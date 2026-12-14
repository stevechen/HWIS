<script lang="ts">
	import type { Snippet } from 'svelte';
	import { cn } from '$lib/utils';

	let {
		open = $bindable(false),
		anchorName,
		trigger = null,
		label,
		role = 'dialog',
		testId,
		onDismiss,
		class: className = '',
		children
	}: {
		/** Whether the panel is showing. Bound, so the trigger can toggle it. */
		open?: boolean;
		/**
		 * The `anchor-name` of the trigger this panel sits against.
		 *
		 * The trigger sets the name itself, inline, because anchor positioning
		 * addresses an element by name rather than by reference — so the two halves
		 * have to agree on a string, and passing it through one prop keeps that
		 * agreement in one place per card.
		 */
		anchorName: string;
		/** The trigger element, so dismissal can hand focus back to it. */
		trigger?: HTMLElement | null;
		/** What the panel is, for assistive tech. */
		label: string;
		/** ARIA role for the floating container (`dialog` by default; `menu` for dropdowns). */
		role?: 'dialog' | 'menu';
		testId?: string;
		onDismiss?: () => void;
		class?: string;
		children?: Snippet;
	} = $props();

	let panelEl: HTMLDivElement | null = null;

	function attachPanel(node: HTMLDivElement) {
		panelEl = node;
		return () => {
			panelEl = null;
		};
	}

	/**
	 * Close the panel, returning focus to the trigger if the panel had it.
	 *
	 * Focus has to move *before* the panel leaves the DOM. Removing a focused
	 * element drops focus to `<body>`, which strands keyboard users at the top of
	 * the document — and Save is a path that ends an edit deliberately, so it needs
	 * this as much as Escape does.
	 */
	function close() {
		if (panelEl?.contains(document.activeElement)) trigger?.focus();
		onDismiss?.();
		open = false;
	}

	/** Whether the event happened inside the trigger or the panel. */
	function inside(event: Event) {
		const target = event.target;
		if (!(target instanceof Node)) return false;
		return panelEl?.contains(target) === true || trigger?.contains(target) === true;
	}

	/**
	 * Pointerdown closes before the next element handles its click, so a press on
	 * another trigger does not land on a panel that has already closed.
	 */
	function onPointerDown(event: PointerEvent) {
		if (open && !inside(event)) close();
	}

	function onKeyDown(event: KeyboardEvent) {
		if (open && event.key === 'Escape') close();
	}
</script>

<!--
	The floating surface, shared by every anchored popover/menu across ESL so
	placement, outside-dismiss, Escape focus-return, and the WebKit ADR-0031
	guard stay in one place.

	No Tailwind utility that resolves ONLY through an `@property`-registered
	`var(--tw-*)` may appear here. Bare `border` and even `border-[1px]` set
	their style via `var(--tw-border-style)`, and every `shadow-*` / `ring-*`
	value — including arbitrary `shadow-[…]`, which gets normalized into the
	`var(--tw-*)` chain — resolves the same way. Where that registration
	lapses, those declarations drop as a set while plain `var(--…)` colors keep
	resolving, which reads as "the border and shadow vanish but the color
	stays". Arbitrary *properties* pass through verbatim, so the edge and its
	shadow are single literal declarations here — the edge in the theme's own
	border color (`--border`, the raw root var, since `@theme inline` emits no
	`--color-*` vars), now that shadows paint again and it no longer has to shout.

	The registration lapses in WebKit whenever a `@position-try` rule is active,
	so this is not cosmetic: it is why a flipped panel lost its edge. Full
	write-up, evidence and the dead ends to skip: ADR-0031.
-->
<div
	{@attach attachPanel}
	class={cn(
		'anchored-panel bg-popover text-popover-foreground w-80 rounded-md p-2 [box-shadow:0_10px_15px_-3px_#0000001a,0_4px_6px_-4px_#0000001a] [border:1px_solid_var(--border)]',
		className
	)}
	style="position-anchor: {anchorName};"
	data-testid={testId}
	{role}
	aria-label={label}
>
	{@render children?.()}
</div>

<svelte:window onpointerdown={onPointerDown} onkeydown={onKeyDown} />

<style>
	/**
	 * The floating panel, pinned under its trigger with CSS anchor positioning.
	 *
	 * Placement uses `anchor()` on the insets rather than `position-area`:
	 * `position-area` sizes the box from its position *area*, so whenever the
	 * area was shorter than the panel the room grid spilled past the painted
	 * background and rendered on the page behind it, unreadable. `anchor()`
	 * positions without touching the sizing — the box keeps its width and wraps
	 * its content, so it cannot disagree with its own background.
	 *
	 * `fixed` (not `absolute`) so the flip fallbacks measure against the
	 * viewport rather than the trigger's card: the panel is wider than a card,
	 * so against the card every position overflows and no fallback can ever win.
	 * The `relative` wrapper around the trigger is still what the no-anchor
	 * fallback below positions against.
	 *
	 * Out of flow either way, so the card's height is unchanged. Capped against
	 * the viewport in both directions, with inner scroll as the backstop for a
	 * panel taller than the screen.
	 */
	.anchored-panel {
		position: absolute;
		top: calc(100% + 0.5rem);
		left: 0;
		/*
		 * Above the sticky site header (z-1000), below blocking modals
		 * (z-9999), so a flipped panel keeps the clicks on whatever it
		 * covers.
		 */
		z-index: 1100;
		max-width: calc(100vw - 2rem);
		max-height: calc(100dvh - 2rem);
		overflow-y: auto;
	}

	.anchored-panel.warning {
		background-color: var(--color-amber-50);
		border-color: var(--color-amber-300);
	}

	@supports (anchor-name: --a) {
		.anchored-panel {
			position: fixed;
			top: anchor(bottom);
			left: anchor(left);
			margin-top: 0.5rem;
			position-try-fallbacks: --esl-panel-above-left, --esl-panel-above, --esl-panel-to-left;
		}
	}

	/*
	 * Try flipping above and aligning to the trigger's right edge together
	 * first, since rightmost cards can run out of room in both directions.
	 * The individual flips then handle either edge on its own. A fallback has
	 * to fit outright; otherwise the base position stands and the panel scrolls.
	 */
	@position-try --esl-panel-above {
		top: auto;
		bottom: anchor(top);
		margin-top: 0;
		margin-bottom: 0.5rem;
	}
	@position-try --esl-panel-to-left {
		left: auto;
		right: anchor(right);
	}
	@position-try --esl-panel-above-left {
		top: auto;
		bottom: anchor(top);
		margin-top: 0;
		margin-bottom: 0.5rem;
		left: auto;
		right: anchor(right);
	}
</style>
