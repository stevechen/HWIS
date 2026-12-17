<script lang="ts">
	import {
		cloneWeeklyPowerSchedule,
		type DayKey,
		type DayPowerWindow,
		type WeeklyPowerSchedule
	} from '$convex/shared/display_power';
	import { Button } from '$lib/components/ui/button';

	type Props = {
		days: WeeklyPowerSchedule;
		onChange: (next: WeeklyPowerSchedule) => void;
	};

	let { days, onChange }: Props = $props();

	const DAY_ROWS: readonly { key: DayKey; label: string }[] = [
		{ key: 'mon', label: 'Monday' },
		{ key: 'tue', label: 'Tuesday' },
		{ key: 'wed', label: 'Wednesday' },
		{ key: 'thu', label: 'Thursday' },
		{ key: 'fri', label: 'Friday' },
		{ key: 'sat', label: 'Saturday' },
		{ key: 'sun', label: 'Sunday' }
	];

	function updateDay(key: DayKey, patch: Partial<DayPowerWindow>) {
		onChange({ ...days, [key]: { ...days[key], ...patch } });
	}

	function applyMondayToWeekdays() {
		const next = cloneWeeklyPowerSchedule(days);
		const monday = { ...next.mon };
		next.tue = { ...monday };
		next.wed = { ...monday };
		next.thu = { ...monday };
		next.fri = { ...monday };
		onChange(next);
	}
</script>

<div class="space-y-3">
	<div class="space-y-2">
		{#each DAY_ROWS as row (row.key)}
			<div class="flex flex-wrap items-center gap-3 rounded-md border px-3 py-2">
				<label class="flex w-28 items-center gap-2 text-sm font-medium">
					<input
						type="checkbox"
						aria-label={`${row.label} enabled`}
						checked={days[row.key].enabled}
						onchange={(e) => updateDay(row.key, { enabled: e.currentTarget.checked })}
						class="border-input text-primary size-4 rounded"
					/>
					<span>{row.label}</span>
				</label>
				<label class="flex items-center gap-1.5 text-xs">
					<span class="text-muted-foreground">On</span>
					<input
						type="time"
						aria-label={`${row.label} on time`}
						value={days[row.key].onTime}
						oninput={(e) => updateDay(row.key, { onTime: e.currentTarget.value })}
						class="border-input bg-background h-8 rounded-md border px-2 text-xs"
					/>
				</label>
				<label class="flex items-center gap-1.5 text-xs">
					<span class="text-muted-foreground">Off</span>
					<input
						type="time"
						aria-label={`${row.label} off time`}
						value={days[row.key].offTime}
						oninput={(e) => updateDay(row.key, { offTime: e.currentTarget.value })}
						class="border-input bg-background h-8 rounded-md border px-2 text-xs"
					/>
				</label>
			</div>
		{/each}
	</div>

	<Button type="button" variant="outline" size="sm" onclick={applyMondayToWeekdays}>
		Apply to Mon–Fri
	</Button>
</div>
