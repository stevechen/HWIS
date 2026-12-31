<script lang="ts">
	import {
		ArrowRight,
		CalendarClock,
		CalendarDays,
		FileText,
		Gamepad2,
		LayoutGrid,
		List,
		MapPin,
		Radio,
		Settings,
		Users
	} from '@lucide/svelte';
	import { api } from '$convex/_generated/api';
	import { formatEslMonthDay } from '$convex/shared/esl_classroom';
	import EslSetupChecklist from '$lib/components/esl/EslSetupChecklist.svelte';
	import * as Card from '$lib/components/ui/card';
	import { Button } from '$lib/components/ui/button';
	import { useEslQuery } from '$lib/esl/auth.svelte';
	import { formatReadableMeetingsSummary } from '$lib/esl/format-meetings';
	import { taipeiDate, taipeiNow, toMinutes } from '$lib/esl/time';
	import { useViewer } from '$lib/viewer.svelte';

	const session = useViewer();

	const now = new Date();
	const todayDate = taipeiDate(now);
	const minutesNow = taipeiNow(now).minutes;

	const hubStatus = useEslQuery(api.esl.classroom.getHubScheduleStatus, () => ({
		todayDate,
		minutesNow
	}));
	const myClassesQuery = useEslQuery(api.esl.seating.listClassroomClasses, () => ({
		scope: 'mine' as const,
		includeArchived: false
	}));

	const currentClass = $derived(hubStatus.data?.currentClass ?? null);
	const currentClassStartingSoon = $derived(
		currentClass?.startTime ? minutesNow < toMinutes(currentClass.startTime) : false
	);
	const nextClass = $derived(hubStatus.data?.nextClass ?? null);
	const myClasses = $derived(myClassesQuery.data?.classes ?? []);
	const previewClasses = $derived(myClasses.slice(0, 6));
</script>

<div class="mx-auto w-full max-w-6xl space-y-6 p-6 sm:p-8">
	<header>
		<h1
			data-testid="esl-dashboard.title"
			class="text-2xl font-bold text-emerald-900 dark:text-emerald-100"
		>
			ESL Department
		</h1>
		<p data-testid="esl-dashboard.subtitle" class="text-muted-foreground mt-1 text-sm">
			Jump into today's classes, check your schedule, print slips, or launch a review game.
		</p>
	</header>

	<section aria-label="Today and my classes" data-testid="esl-dashboard.today" class="space-y-4">
		{#if currentClass}
			<a
				href={`/esl/classroom/${currentClass.classId}`}
				data-testid="esl-dashboard.banner-current"
				class="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-emerald-500/50 bg-emerald-50 p-4 text-emerald-950 shadow-sm transition-all hover:border-emerald-600 hover:bg-emerald-100/80 dark:border-emerald-500/40 dark:bg-emerald-950/50 dark:text-emerald-50 dark:hover:bg-emerald-950/80"
			>
				<div class="flex items-start gap-3">
					<span
						class="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-emerald-600 text-white dark:bg-emerald-500 dark:text-emerald-950"
					>
						<Radio class="size-4" aria-hidden="true" />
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
								<MapPin class="size-3" aria-hidden="true" />
								{currentClass.room}
							</div>
						{/if}
					</div>
				</div>
				<span
					class="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-sm font-semibold text-white dark:bg-emerald-500 dark:text-emerald-950"
				>
					Open class
					<ArrowRight class="size-4" aria-hidden="true" />
				</span>
			</a>
		{:else if nextClass}
			<a
				href={`/esl/classroom/${nextClass.classId}`}
				data-testid="esl-dashboard.banner-next"
				class="border-border bg-card flex flex-wrap items-center justify-between gap-4 rounded-xl border p-4 shadow-xs transition-all hover:border-emerald-500/60 hover:shadow-md"
			>
				<div class="flex items-start gap-3">
					<span
						class="bg-muted text-muted-foreground mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-lg"
					>
						<CalendarClock class="size-4" aria-hidden="true" />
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
								<MapPin class="size-3" aria-hidden="true" />
								{nextClass.room}
							</div>
						{/if}
					</div>
				</div>
				<span
					class="inline-flex items-center gap-1.5 text-sm font-medium text-emerald-700 dark:text-emerald-300"
				>
					Open class
					<ArrowRight class="size-4" aria-hidden="true" />
				</span>
			</a>
		{/if}

		{#if myClasses.length > 0}
			<div class="space-y-2.5">
				<div class="flex items-center justify-between gap-2">
					<h2 class="text-sm font-semibold text-emerald-900 dark:text-emerald-100">My Classes</h2>
					<a
						href="/esl/classroom"
						class="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:underline dark:text-emerald-300"
					>
						View all classes
						<ArrowRight class="size-3" aria-hidden="true" />
					</a>
				</div>
				<div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
					{#each previewClasses as cls (cls._id)}
						<a href={`/esl/classroom/${cls._id}`} class="block">
							<Card.Root class="h-full transition-all hover:border-emerald-500/60 hover:shadow-sm">
								<Card.Header class="p-4">
									<Card.Title class="text-sm leading-snug">{cls.name}</Card.Title>
									<Card.Description class="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
										{#if cls.room}
											<span class="inline-flex items-center gap-1">
												<MapPin class="size-3" aria-hidden="true" />
												{cls.room}
											</span>
										{/if}
										<span class="inline-flex items-center gap-1">
											<Users class="size-3" aria-hidden="true" />
											{cls.activeStudentCount}
											{cls.activeStudentCount === 1 ? 'student' : 'students'}
										</span>
									</Card.Description>
									{#if cls.meetingsSummary}
										<p class="text-muted-foreground pt-1 text-xs">
											{formatReadableMeetingsSummary(cls.meetingsSummary)}
										</p>
									{/if}
								</Card.Header>
							</Card.Root>
						</a>
					{/each}
				</div>
			</div>
		{:else if !myClassesQuery.isLoading}
			<div
				data-testid="esl-dashboard.no-classes"
				class="border-border bg-card rounded-xl border border-dashed p-5"
			>
				<h2 class="text-sm font-semibold text-emerald-900 dark:text-emerald-100">
					Start here — no classes assigned yet
				</h2>
				<p class="text-muted-foreground mt-1 text-sm">
					No classes are assigned to your account yet. Once an ESL admin assigns your classes, your
					live schedule and seating boards will appear here.
				</p>
				<div class="mt-3 flex flex-wrap gap-2">
					<Button variant="outline" size="sm" href="/esl/classroom">Browse all classes</Button>
					<Button variant="outline" size="sm" href="/esl/games">Explore Review Games</Button>
					{#if session.isEslAdmin}
						<Button size="sm" href="/esl/admin/classes">Assign classes in Admin</Button>
					{/if}
				</div>
			</div>
		{/if}
	</section>

	{#if session.isEslAdmin}
		<EslSetupChecklist compact />
	{/if}

	<section aria-label="Workspaces" class="space-y-3">
		<h2 class="text-sm font-semibold text-emerald-900 dark:text-emerald-100">Tools &amp; Views</h2>
		<nav aria-label="ESL sections" class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
			<a href="/esl/classroom" data-testid="esl-dashboard.classroom" class="block">
				<Card.Root
					class="hover:border-primary/50 h-full cursor-pointer transition-all hover:shadow-md"
				>
					<Card.Header>
						<Card.Title class="flex items-center gap-2 text-base">
							<LayoutGrid
								class="size-4 text-emerald-700 dark:text-emerald-300"
								aria-hidden="true"
							/>
							<span>Classes</span>
						</Card.Title>
						<Card.Description>
							Live seating boards, attendance, points, private gradebooks, and A4 sheets.
						</Card.Description>
					</Card.Header>
				</Card.Root>
			</a>
			<a href="/esl/schedule/calendar" data-testid="esl-dashboard.calendar" class="block">
				<Card.Root
					class="hover:border-primary/50 h-full cursor-pointer transition-all hover:shadow-md"
				>
					<Card.Header>
						<Card.Title class="flex items-center gap-2 text-base">
							<CalendarDays
								class="size-4 text-emerald-700 dark:text-emerald-300"
								aria-hidden="true"
							/>
							<span>Semester Calendar</span>
						</Card.Title>
						<Card.Description>
							Week-by-week visual calendar with exams, holidays, and class notes.
						</Card.Description>
					</Card.Header>
				</Card.Root>
			</a>
			<a href="/esl/schedule" data-testid="esl-dashboard.schedule" class="block">
				<Card.Root
					class="hover:border-primary/50 h-full cursor-pointer transition-all hover:shadow-md"
				>
					<Card.Header>
						<Card.Title class="flex items-center gap-2 text-base">
							<List class="size-4 text-emerald-700 dark:text-emerald-300" aria-hidden="true" />
							<span>Schedule (List)</span>
						</Card.Title>
						<Card.Description>
							Chronological list of class meetings, exam countdowns, and notes.
						</Card.Description>
					</Card.Header>
				</Card.Root>
			</a>
			<a href="/esl/slips" data-testid="esl-dashboard.slips" class="block">
				<Card.Root
					class="hover:border-primary/50 h-full cursor-pointer transition-all hover:shadow-md"
				>
					<Card.Header>
						<Card.Title class="flex items-center gap-2 text-base">
							<FileText class="size-4 text-emerald-700 dark:text-emerald-300" aria-hidden="true" />
							<span>Slips</span>
						</Card.Title>
						<Card.Description>
							Print Violation Slips and bilingual White Slips batched across classes.
						</Card.Description>
					</Card.Header>
				</Card.Root>
			</a>
			<a href="/esl/games" data-testid="esl-dashboard.games" class="block">
				<Card.Root
					class="hover:border-primary/50 h-full cursor-pointer transition-all hover:shadow-md"
				>
					<Card.Header>
						<Card.Title class="flex items-center gap-2 text-base">
							<Gamepad2 class="size-4 text-emerald-700 dark:text-emerald-300" aria-hidden="true" />
							<span>Review Games</span>
						</Card.Title>
						<Card.Description>
							Build or share question sets and run Brawl Arena or Road Runner.
						</Card.Description>
					</Card.Header>
				</Card.Root>
			</a>
			{#if session.isEslAdmin}
				<a href="/esl/admin" data-testid="esl-dashboard.admin" class="block">
					<Card.Root
						class="hover:border-primary/50 h-full cursor-pointer transition-all hover:shadow-md"
					>
						<Card.Header>
							<Card.Title class="flex items-center gap-2 text-base">
								<Settings
									class="size-4 text-emerald-700 dark:text-emerald-300"
									aria-hidden="true"
								/>
								<span>Admin Setup</span>
							</Card.Title>
							<Card.Description>
								Manage staff roles, student rosters, class schedules, semesters, and backups.
							</Card.Description>
						</Card.Header>
					</Card.Root>
				</a>
			{/if}
		</nav>
	</section>
</div>
