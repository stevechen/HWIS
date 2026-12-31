<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		title: string;
		titleTestId?: string;
		description?: string;
		descriptionTestId?: string;
		eyebrow?: string;
		count?: number | string;
		countTestId?: string;
		actions?: Snippet;
		meta?: Snippet;
	}

	let {
		title,
		titleTestId,
		description,
		descriptionTestId,
		eyebrow = 'ESL Administration',
		count,
		countTestId,
		actions,
		meta
	}: Props = $props();
</script>

<header class="border-border flex flex-wrap items-end justify-between gap-4 border-b pb-4">
	<div class="min-w-0 space-y-1">
		{#if eyebrow}
			<p
				class="text-xs font-semibold tracking-[0.14em] text-emerald-700 uppercase dark:text-emerald-300"
			>
				{eyebrow}
			</p>
		{/if}
		<div class="flex flex-wrap items-baseline gap-2">
			<h1
				data-testid={titleTestId}
				class="text-2xl font-bold tracking-tight text-emerald-900 dark:text-emerald-100"
			>
				{title}
			</h1>
			{#if count !== undefined}
				<span data-testid={countTestId} class="text-muted-foreground text-base font-normal">
					({count})
				</span>
			{/if}
		</div>
		{#if description}
			<p data-testid={descriptionTestId} class="text-muted-foreground text-sm">
				{description}
			</p>
		{/if}
		{#if meta}
			<div class="pt-1">
				{@render meta()}
			</div>
		{/if}
	</div>
	{#if actions}
		<div class="flex shrink-0 flex-wrap items-center gap-2">
			{@render actions()}
		</div>
	{/if}
</header>
