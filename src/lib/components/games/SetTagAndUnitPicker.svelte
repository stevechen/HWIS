<script lang="ts">
	import {
		CURRICULUM_BOOK_GROUPS,
		CURRICULUM_UNITS,
		isPresetBookTag
	} from '$convex/shared/games/curriculum';
	import { Input } from '$lib/components/ui/input';
	import { Button } from '$lib/components/ui/button';
	import { X, Plus } from '@lucide/svelte';

	let {
		tags = $bindable<string[]>([]),
		units = $bindable<number[]>([])
	}: {
		tags: string[];
		units: number[];
	} = $props();

	let customTagInput = $state('');

	const customTags = $derived(tags.filter((tag) => !isPresetBookTag(tag)));

	function toggleBookTag(bookLabel: string) {
		const key = bookLabel.toLowerCase();
		if (tags.includes(key)) {
			tags = tags.filter((t) => t !== key);
		} else {
			tags = [...tags, key];
		}
	}

	function toggleUnit(unit: number) {
		if (units.includes(unit)) {
			units = units.filter((u) => u !== unit);
		} else {
			units = [...units, unit].sort((a, b) => a - b);
		}
	}

	function addCustomTags() {
		const incoming = customTagInput
			.split(',')
			.map((t) => t.trim().toLowerCase())
			.filter(Boolean);
		if (incoming.length === 0) return;
		const next = [...tags];
		for (const tag of incoming) {
			if (!next.includes(tag)) next.push(tag);
		}
		tags = next;
		customTagInput = '';
	}

	function removeTag(tag: string) {
		tags = tags.filter((t) => t !== tag);
	}
</script>

<div class="space-y-4">
	<!-- Curriculum Book Tag Pills -->
	<div class="space-y-2">
		<span class="text-sm font-medium">Book Tags</span>
		<div class="space-y-2.5">
			{#each CURRICULUM_BOOK_GROUPS as group (group.label)}
				<div class="space-y-1">
					<p class="text-muted-foreground text-[11px] font-semibold tracking-wide uppercase">
						{group.label}
					</p>
					<div class="flex flex-wrap gap-1.5">
						{#each group.books as book (book)}
							{@const key = book.toLowerCase()}
							{@const selected = tags.includes(key)}
							<button
								type="button"
								aria-pressed={selected}
								data-testid={`book-pill-${key.replace(/[^a-z0-9]+/g, '-')}`}
								onclick={() => toggleBookTag(book)}
								class="cursor-pointer rounded-full border px-2.5 py-1 text-xs font-medium transition-colors {selected
									? 'border-emerald-600 bg-emerald-600 text-white shadow-xs'
									: 'border-border bg-background text-foreground hover:border-emerald-500/60 hover:bg-emerald-500/5'}"
							>
								{book}
							</button>
						{/each}
					</div>
				</div>
			{/each}
		</div>
	</div>

	<!-- Units 1–12 Multi-Select Checkboxes -->
	<div class="space-y-2">
		<div class="flex items-center justify-between">
			<span class="text-sm font-medium">Units (1–12)</span>
			{#if units.length > 0}
				<button
					type="button"
					class="text-muted-foreground hover:text-foreground cursor-pointer text-xs underline"
					onclick={() => (units = [])}
				>
					Clear units
				</button>
			{/if}
		</div>
		<div class="grid grid-cols-4 gap-1.5 sm:grid-cols-6">
			{#each CURRICULUM_UNITS as unit (unit)}
				{@const checked = units.includes(unit)}
				<label
					class="flex cursor-pointer items-center justify-center gap-1.5 rounded-md border px-2 py-1.5 text-xs font-medium transition-colors {checked
						? 'border-emerald-600 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200'
						: 'border-border hover:bg-muted/50'}"
				>
					<input
						type="checkbox"
						aria-label={`Unit ${unit}`}
						data-testid={`unit-checkbox-${unit}`}
						class="size-3.5 rounded border accent-emerald-600"
						{checked}
						onchange={() => toggleUnit(unit)}
					/>
					<span>U{unit}</span>
				</label>
			{/each}
		</div>
	</div>

	<!-- Extra Custom Tags -->
	<div class="space-y-1.5">
		<span class="text-sm font-medium">Extra Tags (optional)</span>
		<div class="flex gap-2">
			<Input
				type="text"
				placeholder="e.g. vocab, grammar, midterm"
				aria-label="Extra tags"
				data-testid="custom-tag-input"
				bind:value={customTagInput}
				onkeydown={(e) => {
					if (e.key === 'Enter') {
						e.preventDefault();
						addCustomTags();
					}
				}}
			/>
			<Button type="button" variant="outline" size="sm" onclick={addCustomTags}>
				<Plus class="size-3.5" />
				<span>Add</span>
			</Button>
		</div>
		{#if customTags.length > 0}
			<div class="flex flex-wrap gap-1.5 pt-1">
				{#each customTags as tag (tag)}
					<span
						class="bg-muted text-foreground inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs"
					>
						#{tag}
						<button
							type="button"
							aria-label={`Remove tag ${tag}`}
							class="hover:text-destructive cursor-pointer"
							onclick={() => removeTag(tag)}
						>
							<X class="size-3" />
						</button>
					</span>
				{/each}
			</div>
		{/if}
	</div>
</div>
