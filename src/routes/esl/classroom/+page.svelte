<script lang="ts">
	import { ArrowRight, CalendarClock, LayoutGrid, MapPin, Radio, Users } from '@lucide/svelte';
	import { api } from '$convex/_generated/api';
	import { formatEslMonthDay } from '$convex/shared/esl_classroom';
	import * as Card from '$lib/components/ui/card';
	import { Badge } from '$lib/components/ui/badge';
	import { Button } from '$lib/components/ui/button';
	import { useEslQuery } from '$lib/esl/auth.svelte';
	import { formatReadableMeetingsSummary } from '$lib/esl/format-meetings';
	import { taipeiDate, taipeiNow, toMinutes } from '$lib/esl/time';

	let scope = $state<'mine' | 'all'>('mine');
	let includeArchived = $state(false);
	let now = $state(new Date());

	$effect(() => {
		const timer = setInterval(() => {
			now = new Date();
		}, 30_000);
		return () => clearInterval(timer);
	});

	const todayDate = $derived(taipeiDate(now));
	const minutesNow = $derived(taipeiNow(now).minutes);

	const hubStatus = useEslQuery(api.esl.classroom.getHubScheduleStatus, () => ({
		todayDate,
		minutesNow
	}));
	const currentClass = $derived(hubStatus.data?.currentClass ?? null);
	const currentClassStartingSoon = $derived(
		currentClass?.startTime ? minutesNow < toMinutes(currentClass.startTime) : false
	);
	const nextClass = $derived(hubStatus.data?.nextClass ?? null);

	const classesQuery = useEslQuery(api.esl.seating.listClassroomClasses, () => ({
		scope,
		includeArchived
	}));

	const classes = $derived(classesQuery.data?.classes ?? []);
	const loading = $derived(classesQuery.isLoading);
</script>

<div class="mx-auto w-full max-w-6xl p-8">
	<div class="flex flex-wrap items-start justify-between gap-4">
		<div>
			<h1
				data-testid="esl-classroom.title"
				class="text-2xl font-bold text-emerald-900 dark:text-emerald-100"
			>
				Classes
			</h1>
			<p class="text-muted-foreground mt-1 text-sm">
				Choose a class to run live attendance and points, check private grades, or edit seating
				plans.
			</p>
		</div>

		<div class="flex flex-wrap items-center gap-3">
			<div role="group" aria-label="Class filter" class="bg-muted inline-flex rounded-lg p-1">
				<button
					type="button"
					data-testid="esl-classroom.scope-mine"
					class={`rounded-md px-3 py-1 text-sm font-medium transition-colors ${
						scope === 'mine'
							? 'bg-background text-foreground shadow-xs'
							: 'text-muted-foreground hover:text-foreground'
					}`}
					onclick={() => {
						scope = 'mine';
					}}
				>
					My Classes
				</button>
				<button
					type="button"
					data-testid="esl-classroom.scope-all"
					class={`rounded-md px-3 py-1 text-sm font-medium transition-colors ${
						scope === 'all'
							? 'bg-background text-foreground shadow-xs'
							: 'text-muted-foreground hover:text-foreground'
					}`}
					onclick={() => {
						scope = 'all';
					}}
				>
					All Classes
				</button>
			</div>

			<label class="flex cursor-pointer items-center gap-2 text-sm">
				<input
					type="checkbox"
					data-testid="esl-classroom.show-archived"
					class="size-4 rounded border"
					bind:checked={includeArchived}
				/>
				<span>Show archived</span>
			</label>
		</div>
	</div>

	{#if currentClass}
		<a
			href={`/esl/classroom/${currentClass.classId}`}
			data-testid="esl-classroom.banner-current"
			class="mt-6 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-emerald-500/50 bg-emerald-50 p-4 text-emerald-950 shadow-sm transition-all hover:border-emerald-600 hover:bg-emerald-100/80 dark:border-emerald-500/40 dark:bg-emerald-950/50 dark:text-emerald-50 dark:hover:bg-emerald-950/80"
		>
			<div class="flex items-start gap-3">
				<span
					class="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-emerald-600 text-white dark:bg-emerald-500 dark:text-emerald-950"
				>
					<Radio class="size-4" />
				</span>
				<div class="space-y-0.5">
					<div class="flex flex-wrap items-center gap-2">
						<span
							class="text-xs font-semibold tracking-wide text-emerald-700 uppercase dark:text-emerald-300"
						>
							{currentClassStartingSoon ? 'Starting Soon' : 'Current Class'}
						</span>
						<span class="text-muted-foreground text-xs">
							P{currentClass.period}{#if currentClass.startTime && currentClass.endTime}
								· {currentClass.startTime}–{currentClass.endTime}
							{/if}
						</span>
					</div>
					<div class="text-lg leading-snug font-bold">{currentClass.className}</div>
					{#if currentClass.room}
						<div
							class="inline-flex items-center gap-1 text-xs text-emerald-800 dark:text-emerald-200"
						>
							<MapPin class="size-3" />
							{currentClass.room}
						</div>
					{/if}
				</div>
			</div>
			<span
				class="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-sm font-semibold text-white dark:bg-emerald-500 dark:text-emerald-950"
			>
				Open class
				<ArrowRight class="size-4" />
			</span>
		</a>
	{:else if nextClass}
		<a
			href={`/esl/classroom/${nextClass.classId}`}
			data-testid="esl-classroom.banner-next"
			class="border-border bg-card mt-6 flex flex-wrap items-center justify-between gap-4 rounded-xl border p-4 shadow-xs transition-all hover:border-emerald-500/60 hover:shadow-md"
		>
			<div class="flex items-start gap-3">
				<span
					class="bg-muted text-muted-foreground mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-lg"
				>
					<CalendarClock class="size-4" />
				</span>
				<div class="space-y-0.5">
					<div class="flex flex-wrap items-center gap-2">
						<span class="text-muted-foreground text-xs font-semibold tracking-wide uppercase">
							Up Next
						</span>
						<span class="text-muted-foreground text-xs">
							{#if nextClass.date !== todayDate}
								{formatEslMonthDay(nextClass.date)} ·
							{/if}
							P{nextClass.period}{#if nextClass.startTime && nextClass.endTime}
								· {nextClass.startTime}–{nextClass.endTime}
							{/if}
						</span>
					</div>
					<div class="text-base leading-snug font-semibold">{nextClass.className}</div>
					{#if nextClass.room}
						<div class="text-muted-foreground inline-flex items-center gap-1 text-xs">
							<MapPin class="size-3" />
							{nextClass.room}
						</div>
					{/if}
				</div>
			</div>
			<span
				class="inline-flex items-center gap-1.5 text-sm font-medium text-emerald-700 dark:text-emerald-300"
			>
				Open
				<ArrowRight class="size-4" />
			</span>
		</a>
	{/if}

	{#if loading}
		<p data-testid="esl-classroom.loading" class="text-muted-foreground mt-8 text-sm">
			Loading classes…
		</p>
	{:else if classes.length === 0}
		<div
			data-testid="esl-classroom.empty"
			class="border-border bg-card mt-8 flex flex-col items-center justify-center rounded-lg border border-dashed p-10 text-center"
		>
			<LayoutGrid class="text-muted-foreground size-8" />
			<p class="mt-3 text-sm font-medium">
				{#if scope === 'mine'}
					You have no {includeArchived ? '' : 'active '}assigned ESL classes yet.
				{:else}
					No {includeArchived ? '' : 'active '}ESL classes found.
				{/if}
			</p>
			{#if scope === 'mine'}
				<Button
					variant="outline"
					size="sm"
					class="mt-4"
					onclick={() => {
						scope = 'all';
					}}
				>
					Browse all ESL classes
				</Button>
			{/if}
		</div>
	{:else}
		<div data-testid="esl-classroom.grid" class="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
			{#each classes as cls (cls._id)}
				<a
					href={`/esl/classroom/${cls._id}`}
					data-testid={`esl-classroom.card.${cls._id}`}
					class="block"
				>
					<Card.Root
						class="flex h-full flex-col justify-between transition-all hover:border-emerald-500/60 hover:shadow-md"
					>
						<Card.Header class="pb-3">
							<div class="flex items-start justify-between gap-2">
								<Card.Title class="text-base leading-snug">{cls.name}</Card.Title>
								<div class="flex shrink-0 flex-wrap gap-1">
									{#if cls.status === 'archived'}
										<Badge variant="secondary">Archived</Badge>
									{:else if !cls.canEdit}
										<Badge variant="outline">Read-only</Badge>
									{/if}
								</div>
							</div>
							<Card.Description class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
								{#if cls.cohortYear}
									<span>{cls.cohortYear}</span>
								{/if}
								{#if cls.room}
									<span class="inline-flex items-center gap-1">
										<MapPin class="size-3" />
										{cls.room}
									</span>
								{/if}
								<span class="inline-flex items-center gap-1">
									<Users class="size-3" />
									{cls.activeStudentCount}
									{cls.activeStudentCount === 1 ? 'student' : 'students'}
								</span>
							</Card.Description>
						</Card.Header>
						<Card.Content class="space-y-2 pt-0 text-xs">
							{#if cls.meetingsSummary}
								<div class="text-muted-foreground flex items-center gap-1.5">
									<CalendarClock class="size-3.5 shrink-0" />
									<span>{formatReadableMeetingsSummary(cls.meetingsSummary)}</span>
								</div>
							{/if}
							{#if scope === 'all' && cls.teacherName}
								<p class="text-muted-foreground">Teacher: {cls.teacherName}</p>
							{/if}
							<div class="border-border flex items-center justify-between border-t pt-2">
								{#if cls.activeChartName}
									<span class="font-medium text-emerald-700 dark:text-emerald-300">
										Active: {cls.activeChartName}
									</span>
									<span class="text-muted-foreground">
										{cls.chartCount}
										{cls.chartCount === 1 ? 'plan' : 'plans'}
									</span>
								{:else}
									<span class="text-muted-foreground italic"
										>No seating plan yet · Open to set up</span
									>
								{/if}
							</div>
						</Card.Content>
					</Card.Root>
				</a>
			{/each}
		</div>
	{/if}
</div>
