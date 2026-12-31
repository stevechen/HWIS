<script lang="ts">
	import EslAdminPageHeader from '$lib/components/esl/EslAdminPageHeader.svelte';
	import EslSetupChecklist from '$lib/components/esl/EslSetupChecklist.svelte';
	import * as Card from '$lib/components/ui/card';
</script>

<div class="mx-auto w-full max-w-6xl space-y-6 p-6 sm:p-8">
	<EslAdminPageHeader
		title="ESL Administration"
		titleTestId="esl-admin.title"
		description="Follow the setup steps below at the start of each school year, or jump straight to any section."
		descriptionTestId="esl-admin.subtitle"
	/>

	<EslSetupChecklist />

	<nav aria-label="ESL administration sections" class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
		<a href="/esl/admin/semesters" data-testid="esl-admin.overview.semesters" class="block">
			<Card.Root
				class="hover:border-primary/50 h-full cursor-pointer transition-all hover:shadow-md"
			>
				<Card.Header>
					<Card.Title class="text-lg">Semesters</Card.Title>
					<Card.Description>
						Plan S1 and S2 terms, holidays, exams, and assessment dates.
					</Card.Description>
				</Card.Header>
			</Card.Root>
		</a>
		<a href="/esl/admin/classes" data-testid="esl-admin.overview.classes" class="block">
			<Card.Root
				class="hover:border-primary/50 h-full cursor-pointer transition-all hover:shadow-md"
			>
				<Card.Header>
					<Card.Title class="text-lg">Classes</Card.Title>
					<Card.Description>
						Assign teachers, classrooms, and weekly meeting schedules.
					</Card.Description>
				</Card.Header>
			</Card.Root>
		</a>
		<a href="/esl/admin/students" data-testid="esl-admin.overview.students" class="block">
			<Card.Root
				class="hover:border-primary/50 h-full cursor-pointer transition-all hover:shadow-md"
			>
				<Card.Header>
					<Card.Title class="text-lg">Students</Card.Title>
					<Card.Description>
						Import rosters from CSV/TSV, confirm readiness, and record transfers.
					</Card.Description>
				</Card.Header>
			</Card.Root>
		</a>
		<a href="/esl/admin/users" data-testid="esl-admin.overview.users" class="block">
			<Card.Root
				class="hover:border-primary/50 h-full cursor-pointer transition-all hover:shadow-md"
			>
				<Card.Header>
					<Card.Title class="text-lg">Staff</Card.Title>
					<Card.Description
						>Assign ESL Admin and ESL Teacher roles to school staff.</Card.Description
					>
				</Card.Header>
			</Card.Root>
		</a>
		<a href="/esl/admin/backup" data-testid="esl-admin.overview.backup" class="block">
			<Card.Root
				class="hover:border-primary/50 h-full cursor-pointer transition-all hover:shadow-md"
			>
				<Card.Header>
					<Card.Title class="text-lg">Backup &amp; Restore</Card.Title>
					<Card.Description>Create and restore snapshots of ESL department data.</Card.Description>
				</Card.Header>
			</Card.Root>
		</a>
	</nav>
</div>
