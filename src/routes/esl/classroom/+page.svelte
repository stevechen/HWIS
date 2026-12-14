<script lang="ts">
	import { CalendarClock, LayoutGrid, MapPin, Users } from '@lucide/svelte';
	import { api } from '$convex/_generated/api';
	import * as Card from '$lib/components/ui/card';
	import { Badge } from '$lib/components/ui/badge';
	import { Button } from '$lib/components/ui/button';
	import { useEslQuery } from '$lib/esl/auth.svelte';

	let scope = $state<'mine' | 'all'>('mine');
	let includeArchived = $state(false);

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
				Classroom
			</h1>
			<p class="text-muted-foreground mt-1 text-sm">
				Open a class to arrange seats, project Student View, or print an A4 block sheet.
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
									SS:{cls.activeStudentCount}
								</span>
							</Card.Description>
						</Card.Header>
						<Card.Content class="space-y-2 pt-0 text-xs">
							{#if cls.meetingsSummary}
								<div class="text-muted-foreground flex items-center gap-1.5">
									<CalendarClock class="size-3.5 shrink-0" />
									<span>{cls.meetingsSummary}</span>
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
									<span class="text-muted-foreground italic">No seating plan yet</span>
								{/if}
							</div>
						</Card.Content>
					</Card.Root>
				</a>
			{/each}
		</div>
	{/if}
</div>
