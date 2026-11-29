<script lang="ts">
	import { useConvexClient } from 'convex-svelte';
	import { api } from '$convex/_generated/api';
	import type { Id } from '$convex/_generated/dataModel';
	import { useEslQuery } from '$lib/esl/auth.svelte';
	import { deriveGradeForSchoolYear, normalizeSchoolStudentId } from '$convex/shared/esl_import';
	import { Button } from '$lib/components/ui/button';
	import * as Dialog from '$lib/components/ui/dialog';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import * as NativeSelect from '$lib/components/ui/native-select/index.js';

	let {
		open = $bindable(false),
		year,
		confirmed,
		onEnrolled
	}: {
		open?: boolean;
		year: string;
		confirmed: boolean;
		onEnrolled: (result: { studentName: string; schoolStudentId: string }) => void;
	} = $props();

	const client = useConvexClient();

	let schoolStudentId = $state('');
	let chineseName = $state('');
	let englishName = $state('');
	let chineseClass = $state('');
	let enrollmentCohortId = $state<Id<'esl_cohorts'> | ''>('');
	let enrolling = $state(false);
	let enrollmentError = $state('');

	const validSchoolStudentId = $derived(normalizeSchoolStudentId(schoolStudentId));
	const gradePlacement = $derived(
		validSchoolStudentId
			? deriveGradeForSchoolYear(year, [validSchoolStudentId])
			: { kind: 'unknown' as const }
	);
	const enrollmentGrade = $derived(gradePlacement.kind === 'grade' ? gradePlacement.grade : null);

	const enrollmentOptionsQuery = useEslQuery(
		api.esl.enrollment.options,
		() => (open && enrollmentGrade !== null ? { year, grade: enrollmentGrade } : 'skip'),
		'admin'
	);
	const enrollmentOptions = $derived(enrollmentOptionsQuery.data ?? null);
	const eligibleEslClasses = $derived(
		enrollmentOptions?.cohortsByChineseClass.find((option) => option.chineseClass === chineseClass)
			?.cohorts ?? []
	);

	function reset() {
		schoolStudentId = '';
		chineseName = '';
		englishName = '';
		chineseClass = '';
		enrollmentCohortId = '';
		enrollmentError = '';
	}

	function handleOpenChange(next: boolean) {
		if (!next) {
			if (enrolling) return;
			reset();
		}
		open = next;
	}

	function requestClose() {
		handleOpenChange(false);
	}

	function updateStudentId(value: string) {
		const nextId = normalizeSchoolStudentId(value);
		const nextGrade = nextId ? deriveGradeForSchoolYear(year, [nextId]) : null;
		const nextGradeValue = nextGrade?.kind === 'grade' ? nextGrade.grade : null;
		if (nextGradeValue !== enrollmentGrade) {
			chineseClass = '';
			enrollmentCohortId = '';
		}
		schoolStudentId = value;
	}

	async function submitEnrollment(event: SubmitEvent) {
		event.preventDefault();
		enrollmentError = '';
		if (!confirmed) {
			enrollmentError = 'Confirm roster readiness before enrolling a student';
			return;
		}
		if (!validSchoolStudentId || enrollmentGrade === null || !chineseClass || !enrollmentCohortId) {
			enrollmentError = 'Enter a valid student ID and choose both classes';
			return;
		}
		const cohortId = enrollmentCohortId;
		const studentId = validSchoolStudentId;
		const trimmedChinese = chineseName.trim();
		const trimmedEnglish = englishName.trim();
		enrolling = true;
		try {
			await client.mutation(api.esl.students.create, {
				cohortId,
				schoolStudentId: studentId,
				chineseName: trimmedChinese,
				englishName: trimmedEnglish,
				chineseClass
			});
			reset();
			open = false;
			onEnrolled({
				studentName: trimmedEnglish || trimmedChinese,
				schoolStudentId: studentId
			});
		} catch (cause) {
			enrollmentError = cause instanceof Error ? cause.message : 'Could not enrol this student';
		} finally {
			enrolling = false;
		}
	}
</script>

<Dialog.Root {open} onOpenChange={handleOpenChange}>
	<Dialog.Content class="sm:max-w-2xl" testId="esl-admin-students.enroll.dialog">
		<Dialog.Header>
			<Dialog.Title>Enroll a student</Dialog.Title>
			<Dialog.Description>
				Enter the student ID to determine grade and available classes.
			</Dialog.Description>
		</Dialog.Header>

		<form class="space-y-4" onsubmit={submitEnrollment}>
			<div class="grid gap-4 sm:grid-cols-2">
				<div class="space-y-1">
					<Label for="enroll-student-id">Student ID *</Label>
					<Input
						id="enroll-student-id"
						value={schoolStudentId}
						oninput={(event) => updateStudentId(event.currentTarget.value)}
						inputmode="numeric"
						placeholder="e.g. 1150001"
						required
					/>
				</div>
				<div class="space-y-1">
					<Label for="enroll-chinese-name">Chinese name *</Label>
					<Input
						id="enroll-chinese-name"
						bind:value={chineseName}
						placeholder="中文姓名"
						required
					/>
				</div>
				<div class="space-y-1">
					<Label for="enroll-english-name">
						English name <span class="text-muted-foreground font-normal">Optional</span>
					</Label>
					<Input
						id="enroll-english-name"
						bind:value={englishName}
						placeholder="Add when available"
					/>
				</div>
				<div class="space-y-1">
					<span class="block text-sm font-medium">Grade</span>
					<div class="bg-muted/40 flex h-10 items-center rounded-md border px-3 text-sm">
						{#if enrollmentGrade !== null}
							Grade {enrollmentGrade}
						{:else if schoolStudentId.trim()}
							This ID does not belong in {year}
						{:else}
							Enter student ID first
						{/if}
					</div>
				</div>
				<div class="space-y-1">
					<Label for="enroll-chinese-class">Chinese class *</Label>
					<NativeSelect.Root
						id="enroll-chinese-class"
						bind:value={chineseClass}
						disabled={enrollmentGrade === null || enrollmentOptionsQuery.isLoading}
						onchange={() => (enrollmentCohortId = '')}
					>
						<NativeSelect.Option value="">
							{enrollmentGrade === null ? 'Enter student ID first' : 'Select existing class'}
						</NativeSelect.Option>
						{#each enrollmentOptions?.chineseClasses ?? [] as className (className)}
							<NativeSelect.Option value={className}>{className}</NativeSelect.Option>
						{/each}
					</NativeSelect.Root>
				</div>
				<div class="space-y-1">
					<Label for="enroll-esl-class">ESL class *</Label>
					<NativeSelect.Root
						id="enroll-esl-class"
						bind:value={enrollmentCohortId}
						disabled={!chineseClass}
					>
						<NativeSelect.Option value="">
							{chineseClass ? 'Select ESL class' : 'Select Chinese class first'}
						</NativeSelect.Option>
						{#each eligibleEslClasses as cohort (cohort.cohortId)}
							<NativeSelect.Option value={cohort.cohortId}>{cohort.label}</NativeSelect.Option>
						{/each}
					</NativeSelect.Root>
					{#if chineseClass}
						<p class="text-muted-foreground text-xs">
							Only ESL classes in the selected Chinese class’s band are shown.
						</p>
					{/if}
				</div>
			</div>

			{#if enrollmentError}
				<p
					class="rounded-md border border-rose-200 bg-rose-50 p-2 text-sm text-rose-800 dark:border-rose-800 dark:bg-rose-950/30 dark:text-rose-200"
					role="alert"
				>
					{enrollmentError}
				</p>
			{/if}

			<Dialog.Footer class="border-t pt-4">
				<Button variant="outline" type="button" onclick={requestClose} disabled={enrolling}>
					Cancel
				</Button>
				<Button
					type="submit"
					disabled={enrolling || enrollmentGrade === null || !chineseClass || !enrollmentCohortId}
				>
					{enrolling ? 'Enrolling…' : 'Enroll student'}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
