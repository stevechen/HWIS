<script lang="ts">
	import { CalendarDays, List } from '@lucide/svelte';

	interface Props {
		active: 'list' | 'calendar';
		semesterId?: string | null;
		classId?: string | null;
	}

	let { active, semesterId = null, classId = null }: Props = $props();

	function buildHref(base: string): string {
		const params = new URLSearchParams();
		if (semesterId) params.set('semesterId', semesterId);
		if (classId) params.set('classId', classId);
		const qs = params.toString();
		return qs ? `${base}?${qs}` : base;
	}

	const calendarHref = $derived(buildHref('/esl/schedule/calendar'));
	const listHref = $derived(buildHref('/esl/schedule'));
</script>

<nav aria-label="Schedule view" class="bg-muted inline-flex shrink-0 rounded-lg p-1">
	<a
		href={calendarHref}
		data-testid="esl-schedule.view-calendar"
		aria-current={active === 'calendar' ? 'page' : undefined}
		class="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors {active ===
		'calendar'
			? 'bg-background text-foreground shadow-xs'
			: 'text-muted-foreground hover:text-foreground'}"
	>
		<CalendarDays class="size-4" aria-hidden="true" />
		<span>Calendar</span>
	</a>
	<a
		href={listHref}
		data-testid="esl-schedule.view-list"
		aria-current={active === 'list' ? 'page' : undefined}
		class="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors {active ===
		'list'
			? 'bg-background text-foreground shadow-xs'
			: 'text-muted-foreground hover:text-foreground'}"
	>
		<List class="size-4" aria-hidden="true" />
		<span>List</span>
	</a>
</nav>
