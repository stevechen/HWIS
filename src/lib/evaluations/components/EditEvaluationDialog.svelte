<script lang="ts">
	import { useQuery, useConvexClient } from 'convex-svelte';
	import { api } from '$convex/_generated/api';
	import type { Id } from '$convex/_generated/dataModel';
	import * as Dialog from '$lib/components/ui/dialog';
	import * as Select from '$lib/components/ui/select';
	import { Button } from '$lib/components/ui/button';
	import type { EvaluationEntry } from '$lib/components/timeline/types';
	import { fromDisplayPoints, toDisplayPoints } from '$lib/utils';

	interface Props {
		open: boolean;
		evaluation: EvaluationEntry | null;
		onClose: () => void;
		onDelete: () => void;
		dialogTestId?: string;
		categoryTriggerTestId?: string;
		pointButtonTestIdPrefix?: string;
		detailsTestId?: string;
		cancelTestId?: string;
		deleteTestId?: string;
		saveTestId?: string;
	}

	let {
		open = $bindable(),
		evaluation,
		onClose,
		onDelete,
		dialogTestId,
		categoryTriggerTestId,
		pointButtonTestIdPrefix,
		detailsTestId,
		cancelTestId,
		deleteTestId,
		saveTestId
	}: Props = $props();

	const client = useConvexClient();
	const categoriesQuery = useQuery(api.categories.list, () => ({}));

	// Form state uses display points (10×)
	let editValue = $state(0);
	let editCategoryId = $state('');
	let editDetails = $state('');
	let editLoading = $state(false);

	// Sync form state when evaluation changes (convert canonical → display)
	$effect(() => {
		if (evaluation) {
			editValue = toDisplayPoints(evaluation.value);
			editCategoryId = evaluation.categoryId || '';
			editDetails = evaluation.details || '';
		}
	});

	async function handleSave(): Promise<void> {
		if (!evaluation) return;

		editLoading = true;
		try {
			await client.mutation(api.evaluations.update, {
				id: evaluation._id as Id<'evaluations'>,
				value: fromDisplayPoints(editValue),
				categoryId: editCategoryId as Id<'point_categories'>,
				details: editDetails
			});
			open = false;
		} finally {
			editLoading = false;
		}
	}

	function handlePointShortcuts(e: KeyboardEvent): void {
		const target = e.target;
		const isInputFocused =
			target instanceof HTMLInputElement ||
			target instanceof HTMLTextAreaElement ||
			target instanceof HTMLSelectElement;

		if (isInputFocused) return;

		// Display values: 10×
		if (e.key === '1' || e.key === '+') {
			e.preventDefault();
			editValue = 10;
		} else if (e.key === '2') {
			e.preventDefault();
			editValue = 20;
		} else if ((e.key === '!' && e.shiftKey) || e.key === '-') {
			e.preventDefault();
			editValue = -10;
		} else if (e.key === '@' && e.shiftKey) {
			e.preventDefault();
			editValue = -20;
		}
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content
		aria-label="Edit Evaluation"
		onkeydown={handlePointShortcuts}
		testId={dialogTestId}
	>
		<Dialog.Header>
			<Dialog.Title>Edit Evaluation</Dialog.Title>
		</Dialog.Header>

		<div class="space-y-4 py-4">
			<!-- Category -->
			<div class="space-y-2">
				<label class="text-sm font-medium" for="category-select">Category</label>
				<Select.Root type="single" bind:value={editCategoryId}>
					<Select.Trigger
						id="category-select"
						aria-label="Select category"
						testId={categoryTriggerTestId}
					>
						{#if categoriesQuery.isLoading}
							Loading...
						{:else if editCategoryId && categoriesQuery.data}
							{categoriesQuery.data.find((c) => c._id === editCategoryId)?.name ||
								'Select Category'}
						{:else}
							Select Category
						{/if}
					</Select.Trigger>
					<Select.Content>
						{#each categoriesQuery.data || [] as cat (cat._id)}
							<Select.Item value={cat._id}>{cat.name}</Select.Item>
						{/each}
					</Select.Content>
				</Select.Root>
			</div>

			<!-- Points -->
			<fieldset class="space-y-2">
				<legend class="text-sm font-medium">Points</legend>
				<div class="grid grid-cols-4 gap-2" role="group" aria-label="Point values">
					{#each [-2, -1, 1, 2] as p (p)}
						{const display = $derived(toDisplayPoints(p))}
						<Button
							type="button"
							variant="outline"
							testId={pointButtonTestIdPrefix ? pointButtonTestIdPrefix + '-' + p : undefined}
							class={[
								(editValue === display &&
									p > 0 &&
									'border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-600/90 hover:text-white dark:border-emerald-500 dark:bg-emerald-500') ||
									(editValue === display &&
										'border-red-600 bg-red-600 text-white hover:bg-red-600/90 hover:text-white dark:border-red-500 dark:bg-red-500') ||
									(p > 0 &&
										'border-emerald-300 text-emerald-700 hover:bg-emerald-50 hover:text-emerald-800 dark:border-emerald-800 dark:text-emerald-300 dark:hover:bg-emerald-950/30') ||
									'border-red-300 text-red-700 hover:bg-red-50 hover:text-red-800 dark:border-red-800 dark:text-red-300 dark:hover:bg-red-950/30'
							]}
							onclick={() => (editValue = display)}
							aria-label={p > 0 ? `Award ${display} points` : `Deduct ${Math.abs(display)} points`}
							aria-keyshortcuts={p === -2
								? 'Shift+2'
								: p === -1
									? 'Shift+1 -'
									: p === 1
										? '1 +'
										: '2'}
						>
							{(display > 0 && '+') || ''}{display}
						</Button>
					{/each}
				</div>
			</fieldset>

			<!-- Details -->
			<div class="space-y-2">
				<label class="text-sm font-medium" for="evaluation-details">Details / Comments</label>
				<textarea
					id="evaluation-details"
					bind:value={editDetails}
					placeholder="Enter specific details..."
					class="bg-background border-input w-full rounded-md border p-3 text-sm"
					rows="3"
					aria-label="Evaluation details"
					data-testid={detailsTestId}></textarea>
			</div>
		</div>

		<Dialog.Footer>
			<Button variant="outline" onclick={onClose} testId={cancelTestId}>Cancel</Button>
			<Button
				variant="destructive"
				onclick={() => {
					open = false;
					onDelete();
				}}
				testId={deleteTestId}>Delete</Button
			>
			<Button onclick={handleSave} disabled={editLoading} testId={saveTestId}>
				{editLoading ? 'Saving...' : 'Save Changes'}
			</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
