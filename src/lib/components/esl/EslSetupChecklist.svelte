<script lang="ts">
	import { ArrowRight, CheckCircle2, Circle, Clock } from '@lucide/svelte';
	import { api } from '$convex/_generated/api';
	import { useEslQuery } from '$lib/esl/auth.svelte';
	import { schoolYearOf } from '$lib/esl/time';
	import { useViewer } from '$lib/viewer.svelte';

	interface Props {
		compact?: boolean;
	}

	let { compact = false }: Props = $props();

	const session = useViewer();
	const isAdmin = $derived(session.status === 'active' && session.isEslAdmin);
	const currentYear = schoolYearOf(new Date());

	const staffQuery = useEslQuery(
		api.esl.staff.listAssignable,
		() => (isAdmin ? {} : 'skip'),
		'admin'
	);
	const overviewQuery = useEslQuery(
		api.esl.yearStatus.overview,
		() => (isAdmin ? { year: currentYear } : 'skip'),
		'admin'
	);
	const cohortsQuery = useEslQuery(api.esl.cohorts.list, () => (isAdmin ? {} : 'skip'), 'admin');
	const semestersQuery = useEslQuery(
		api.esl.semesters.list,
		() => (isAdmin ? {} : 'skip'),
		'admin'
	);

	const assignableStaff = $derived(staffQuery.data ?? []);
	const overview = $derived(overviewQuery.data ?? null);
	const cohorts = $derived(cohortsQuery.data ?? []);
	const semesters = $derived(semestersQuery.data ?? []);

	const targetYear = $derived.by(() => {
		if (cohorts.some((c) => c.year === currentYear)) return currentYear;
		const years = [...new Set(cohorts.map((c) => c.year))].sort().reverse();
		return years[0] ?? currentYear;
	});

	const classStats = $derived.by(() => {
		let total = 0;
		let assigned = 0;
		for (const cohort of cohorts) {
			if (cohort.year !== targetYear) continue;
			for (const cls of cohort.classes) {
				total += 1;
				if (cls.teacherId != null) assigned += 1;
			}
		}
		return { total, assigned };
	});

	const relevantSemesters = $derived(semesters.filter((s) => s.year >= currentYear));

	type StepStatus = 'done' | 'in_progress' | 'todo';

	interface SetupStep {
		num: number;
		title: string;
		detail: string;
		href: string;
		status: StepStatus;
		cta: string;
		testId: string;
	}

	const steps = $derived.by((): SetupStep[] => {
		const staffCount = assignableStaff.length;
		const staffStatus: StepStatus = staffCount > 0 ? 'done' : 'todo';

		const rosterStatus: StepStatus = overview?.confirmed
			? 'done'
			: overview?.hasRoster
				? 'in_progress'
				: 'todo';
		const rosterDetail = overview?.confirmed
			? `Confirmed for ${overview.year}`
			: overview?.hasRoster
				? `Imported for ${overview.year} — needs sign-off`
				: `Not imported for ${currentYear}`;

		const classesStatus: StepStatus =
			classStats.total > 0 && classStats.assigned === classStats.total
				? 'done'
				: classStats.assigned > 0
					? 'in_progress'
					: 'todo';
		const classesDetail =
			classStats.total > 0
				? `${classStats.assigned} of ${classStats.total} assigned (${targetYear})`
				: `No classes yet for ${targetYear}`;

		const latestSemester = [...relevantSemesters].sort((a, b) =>
			b.startDate.localeCompare(a.startDate)
		)[0];
		const semesterStatus: StepStatus = latestSemester ? 'done' : 'todo';
		const semesterDetail = latestSemester
			? `${latestSemester.year} ${latestSemester.term} ready`
			: 'No current or upcoming semester yet';

		return [
			{
				num: 1,
				title: 'Add ESL staff',
				detail: staffCount === 0 ? 'No ESL teachers added yet' : `${staffCount} ESL staff`,
				href: '/esl/admin/users',
				status: staffStatus,
				cta: staffCount > 0 ? 'Manage' : 'Add staff',
				testId: 'esl-admin.setup-step.staff'
			},
			{
				num: 2,
				title: 'Import & confirm roster',
				detail: rosterDetail,
				href: '/esl/admin/students',
				status: rosterStatus,
				cta: rosterStatus === 'done' ? 'View' : 'Open',
				testId: 'esl-admin.setup-step.roster'
			},
			{
				num: 3,
				title: 'Assign teachers & schedules',
				detail: classesDetail,
				href: '/esl/admin/classes',
				status: classesStatus,
				cta: classesStatus === 'done' ? 'View' : 'Assign',
				testId: 'esl-admin.setup-step.classes'
			},
			{
				num: 4,
				title: 'Set up semester calendar',
				detail: semesterDetail,
				href: '/esl/admin/semesters',
				status: semesterStatus,
				cta: semesterStatus === 'done' ? 'View' : 'Create',
				testId: 'esl-admin.setup-step.semesters'
			}
		];
	});

	const doneCount = $derived(steps.filter((s) => s.status === 'done').length);
	const loading = $derived(
		staffQuery.isLoading ||
			overviewQuery.isLoading ||
			cohortsQuery.isLoading ||
			semestersQuery.isLoading
	);
</script>

{#if isAdmin}
	<section
		aria-label="Start-of-year setup checklist"
		data-testid="esl-admin.setup-checklist"
		class="border-border bg-card rounded-xl border p-4 shadow-xs sm:p-5"
	>
		<div class="flex flex-wrap items-center justify-between gap-2">
			<div>
				<h2 class="text-sm font-semibold text-emerald-900 dark:text-emerald-100">
					Setup Checklist ({currentYear})
				</h2>
				{#if !compact}
					<p class="text-muted-foreground mt-0.5 text-xs">
						Complete these four steps in order before teachers start the semester.
					</p>
				{/if}
			</div>
			<span
				class="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-900 dark:bg-emerald-900/50 dark:text-emerald-100"
			>
				{loading ? 'Checking…' : `${doneCount} of 4 complete`}
			</span>
		</div>

		<ol class="mt-3 grid gap-2 {compact ? 'sm:grid-cols-2 lg:grid-cols-4' : 'sm:grid-cols-2'}">
			{#each steps as step (step.num)}
				<li>
					<a
						href={step.href}
						data-testid={step.testId}
						class="border-border hover:bg-muted/50 flex h-full items-start gap-2.5 rounded-lg border p-3 transition-colors"
					>
						{#if step.status === 'done'}
							<CheckCircle2
								class="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400"
								aria-hidden="true"
							/>
						{:else if step.status === 'in_progress'}
							<Clock
								class="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400"
								aria-hidden="true"
							/>
						{:else}
							<Circle class="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden="true" />
						{/if}
						<div class="min-w-0 flex-1">
							<div class="flex items-center justify-between gap-2">
								<span class="text-xs font-semibold">
									{step.num}. {step.title}
								</span>
								<span
									class="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300"
								>
									{step.cta}
									<ArrowRight class="size-3" aria-hidden="true" />
								</span>
							</div>
							<p class="text-muted-foreground mt-0.5 text-xs">{step.detail}</p>
						</div>
					</a>
				</li>
			{/each}
		</ol>
	</section>
{/if}
