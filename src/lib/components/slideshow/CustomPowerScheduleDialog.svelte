<script lang="ts">
	import { untrack } from 'svelte';
	import * as Dialog from '$lib/components/ui/dialog';
	import { Button } from '$lib/components/ui/button';
	import WeeklyPowerScheduleEditor from './WeeklyPowerScheduleEditor.svelte';
	import {
		cloneWeeklyPowerSchedule,
		validateWeeklyPowerSchedule,
		type WeeklyPowerSchedule
	} from '$convex/shared/display_power';

	type Props = {
		open: boolean;
		displayName: string;
		initialDays: WeeklyPowerSchedule;
		isSaving: boolean;
		onSave: (days: WeeklyPowerSchedule) => void | Promise<void>;
	};

	let { open = $bindable(false), displayName, initialDays, isSaving, onSave }: Props = $props();

	let days = $state<WeeklyPowerSchedule>(untrack(() => cloneWeeklyPowerSchedule(initialDays)));
	let error = $state('');
	let wasOpen = $state(false);

	$effect(() => {
		if (open && !wasOpen) {
			days = cloneWeeklyPowerSchedule(initialDays);
			error = '';
		}
		wasOpen = open;
	});

	async function handleSave() {
		error = '';
		let validated: WeeklyPowerSchedule;
		try {
			validated = validateWeeklyPowerSchedule(days);
		} catch (err) {
			error = err instanceof Error ? err.message : 'Enter valid power hours for every enabled day.';
			return;
		}
		await onSave(validated);
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="flex max-h-[90vh] flex-col overflow-hidden sm:max-w-xl">
		<Dialog.Header class="shrink-0">
			<Dialog.Title>Custom Power Schedule for {displayName}</Dialog.Title>
			<Dialog.Description>
				All times use <strong>Asia/Taipei</strong>. Each enabled day turns the TV on at its On Time
				and off at its Off Time (Off Time must be later the same day).
			</Dialog.Description>
		</Dialog.Header>

		<div class="min-h-0 flex-1 space-y-3 overflow-y-auto py-2">
			<p class="text-muted-foreground text-xs">Mon–Sun weekly windows</p>

			<WeeklyPowerScheduleEditor
				{days}
				onChange={(next) => {
					days = next;
				}}
			/>

			{#if error}
				<p
					class="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
					role="alert"
					data-testid="admin-slideshow.custom-power-error"
				>
					{error}
				</p>
			{/if}
		</div>

		<Dialog.Footer class="shrink-0 gap-2 border-t pt-3">
			<Button
				type="button"
				variant="outline"
				disabled={isSaving}
				onclick={() => {
					open = false;
				}}
			>
				Cancel
			</Button>
			<Button type="button" disabled={isSaving} onclick={() => void handleSave()}>
				{isSaving ? 'Saving...' : 'Save Schedule'}
			</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
