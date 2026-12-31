<script lang="ts">
	import { goto } from '$app/navigation';
	import { useConvexClient } from 'convex-svelte';
	import { api } from '$convex/_generated/api';
	import type { Id } from '$convex/_generated/dataModel';
	import { useViewer } from '$lib/viewer.svelte';
	import { useEslQuery } from '$lib/esl/auth.svelte';
	import * as NativeSelect from '$lib/components/ui/native-select/index.js';
	import { Badge } from '$lib/components/ui/badge';
	import EslAdminPageHeader from '$lib/components/esl/EslAdminPageHeader.svelte';
	import UserCard from '$lib/components/users/user-card.svelte';
	import { initials } from '$lib/utils/names';

	const client = useConvexClient();
	const session = useViewer();

	const staffQuery = useEslQuery(api.esl.staff.list, () => ({}), 'admin');

	const staff = $derived(staffQuery.data ?? []);

	let search = $state('');
	let onlyEsl = $state(false);
	let busyId = $state<string | null>(null);
	let rowError = $state('');
	let notice = $state('');

	/** The ESL role each select shows, so a pending save does not snap back. */
	let overrides = $state<Record<string, 'admin' | 'teacher' | 'none'>>({});

	const visibleStaff = $derived(
		staff
			.filter((person) => {
				if (onlyEsl && person.eslRole === null) return false;
				if (!search.trim()) return true;
				return person.name.toLowerCase().includes(search.trim().toLowerCase());
			})
			.map((person) => ({
				...person,
				selected: (overrides[person._id] !== undefined
					? overrides[person._id]
					: (person.eslRole ?? 'none')) as 'admin' | 'teacher' | 'none'
			}))
	);

	const eslCount = $derived(staff.filter((person) => person.eslRole !== null).length);
	const adminCount = $derived(staff.filter((person) => person.eslRole === 'admin').length);

	function roleLabel(role: string): string {
		if (role === 'admin') return 'ESL Admin';
		if (role === 'teacher') return 'ESL Teacher';
		return 'No ESL role';
	}

	let deleteTargetId = $state<Id<'users'> | null>(null);
	let deleteTargetName = $state('');
	let deleting = $state(false);

	function confirmDelete(id: Id<'users'>, name: string) {
		deleteTargetId = id;
		deleteTargetName = name;
	}

	function cancelDelete() {
		deleteTargetId = null;
		deleteTargetName = '';
	}

	async function runDelete() {
		if (!deleteTargetId) return;
		deleting = true;
		try {
			await client.mutation(api.esl.staff.deleteUser, { userId: deleteTargetId });
			notice = `${deleteTargetName} deleted`;
		} catch (e) {
			rowError = e instanceof Error ? e.message : 'Delete failed';
		} finally {
			deleting = false;
			deleteTargetId = null;
			deleteTargetName = '';
		}
	}

	function isSelf(id: Id<'users'>): boolean {
		return session.viewer?._id === id;
	}

	function openProfile(id: Id<'users'>) {
		goto(`/esl/admin/users/${id}`);
	}

	function openProfileKey(event: KeyboardEvent, id: Id<'users'>) {
		if (event.key === 'Enter' || event.key === ' ') {
			event.preventDefault();
			openProfile(id);
		}
	}

	function eslBadgeClass(role: string): string {
		if (role === 'admin')
			return 'border-emerald-300 dark:border-emerald-700 bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300';
		if (role === 'teacher')
			return 'border-sky-300 dark:border-sky-700 bg-sky-100 dark:bg-sky-900/40 text-sky-700 dark:text-sky-300';
		return '';
	}

	function setRole(id: Id<'users'>, name: string, value: string) {
		overrides[id] = value as 'admin' | 'teacher' | 'none';
		busyId = id;
		rowError = '';
		notice = '';
		client
			.mutation(api.esl.staff.setEslRole, {
				userId: id,
				eslRole: value === 'none' ? null : (value as 'admin' | 'teacher')
			})
			.then(() => {
				notice = `${name} is now ${roleLabel(value).toLowerCase()}`;
			})
			.catch((error: unknown) => {
				rowError = error instanceof Error ? error.message : 'Could not save the role';
				delete overrides[id];
			})
			.finally(() => {
				busyId = null;
			});
	}

	function approveEslOnly(id: Id<'users'>, name: string) {
		busyId = id;
		rowError = '';
		notice = '';
		client
			.mutation(api.esl.staff.approveAsEslOnly, {
				userId: id,
				eslRole: 'teacher'
			})
			.then(() => {
				overrides[id] = 'teacher';
				notice = `${name} approved as ESL-only teacher`;
			})
			.catch((error: unknown) => {
				rowError = error instanceof Error ? error.message : 'Could not approve user';
			})
			.finally(() => {
				busyId = null;
			});
	}

	function removeInternational(id: Id<'users'>, name: string) {
		busyId = id;
		rowError = '';
		notice = '';
		client
			.mutation(api.esl.staff.setInternationalRole, {
				userId: id,
				internationalRole: null
			})
			.then(() => {
				notice = `Removed International role from ${name}`;
			})
			.catch((error: unknown) => {
				rowError = error instanceof Error ? error.message : 'Could not update International role';
			})
			.finally(() => {
				busyId = null;
			});
	}
</script>

<div class="mx-auto w-full max-w-6xl space-y-6 p-8">
	<EslAdminPageHeader
		title="ESL Staff"
		titleTestId="esl-admin-users.title"
		description="Assign ESL Admin and ESL Teacher roles to school staff."
	>
		{#snippet meta()}
			<p data-testid="esl-admin-users.summary" class="text-muted-foreground text-xs">
				{eslCount} in the department · {adminCount} ESL admin(s) · {staff.length} staff total
			</p>
		{/snippet}
	</EslAdminPageHeader>

	<div class="flex flex-wrap items-end gap-4">
		<div class="space-y-1">
			<label class="text-sm font-medium" for="esl-users-search">Search staff</label>
			<input
				id="esl-users-search"
				type="search"
				data-testid="esl-admin-users.search"
				placeholder="Search by name…"
				bind:value={search}
				class="border-input focus-visible:border-ring focus-visible:ring-ring/50 h-9 w-64 rounded-md border bg-transparent px-3 py-1 text-sm shadow-xs outline-none focus-visible:ring-[3px]"
			/>
		</div>
		<label class="flex items-center gap-2 pb-2 text-sm">
			<input type="checkbox" data-testid="esl-admin-users.only-esl" bind:checked={onlyEsl} />
			Only ESL staff
		</label>
	</div>

	{#if rowError}
		<p
			data-testid="esl-admin-users.error"
			class="rounded border border-red-200 bg-red-50 p-2 text-sm text-red-700 dark:border-red-800 dark:bg-red-950/30 dark:text-red-300"
		>
			{rowError}
		</p>
	{/if}
	{#if notice}
		<p
			data-testid="esl-admin-users.notice"
			class="rounded border border-emerald-200 bg-emerald-50 p-2 text-sm text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200"
		>
			{notice}
		</p>
	{/if}

	{#if deleteTargetId}
		<div
			class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
			role="dialog"
			aria-modal="true"
			data-testid="esl-admin-users.delete-dialog"
		>
			<div class="bg-card max-w-sm rounded-xl border p-6 shadow-2xl">
				<h2 class="text-lg font-bold text-red-700 dark:text-red-300">Delete {deleteTargetName}?</h2>
				<p class="text-muted-foreground mt-2 text-sm">
					This will permanently remove the user and their ESL links.
				</p>
				<div class="mt-4 flex justify-end gap-2">
					<button
						onclick={cancelDelete}
						class="rounded-md border px-3 py-2 text-sm"
						data-testid="esl-admin-users.delete-dialog.cancel">Cancel</button
					>
					<button
						onclick={runDelete}
						disabled={deleting}
						class="rounded-md bg-red-600 px-3 py-2 text-sm text-white"
						data-testid="esl-admin-users.delete-dialog.delete"
						>{deleting ? 'Deleting…' : 'Delete'}</button
					>
				</div>
			</div>
		</div>
	{/if}

	{#if staffQuery.isLoading}
		<p class="text-muted-foreground py-8 text-center" data-testid="esl-admin-users.loading">
			Loading staff…
		</p>
	{:else if visibleStaff.length === 0}
		<p
			class="text-muted-foreground bg-card rounded-lg border border-dashed py-12 text-center"
			data-testid="esl-admin-users.empty"
		>
			No staff match the current filters.
		</p>
	{:else}
		<div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
			{#each visibleStaff as person (person._id)}
				<div
					role="link"
					tabindex={0}
					aria-label="View profile for {person.name}"
					data-testid="esl-admin-users.profile-link"
					data-user-id={person._id}
					class="cursor-pointer rounded-xl focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:outline-none"
					onclick={() => openProfile(person._id)}
					onkeydown={(event) => openProfileKey(event, person._id)}
				>
					<UserCard
						name={person.name}
						subtitle={person.internationalRole
							? `International · ${person.internationalRole}`
							: 'No international role'}
						active={person.status === 'active'}
						initials={initials(person.name)}
						testId="esl-admin-users.row"
					>
						{#snippet titleSuffix()}
							{#if isSelf(person._id)}
								<span class="text-muted-foreground text-xs font-normal">(you)</span>
							{/if}
						{/snippet}
						{#snippet badges()}
							<Badge variant={person.status === 'active' ? 'default' : 'secondary'}>
								{person.status}
							</Badge>
							<Badge variant="outline" class="text-[10px] {eslBadgeClass(person.selected)}">
								{roleLabel(person.selected)}
							</Badge>
							{#if person.role === 'super'}
								<Badge
									variant="outline"
									class="border-amber-300 bg-amber-100 text-[10px] text-amber-700 dark:border-amber-700 dark:bg-amber-900/40 dark:text-amber-300"
								>
									Super
								</Badge>
							{/if}
						{/snippet}
						{#snippet footer()}
							<div class="flex flex-wrap items-center gap-2">
								{#if person.status === 'pending'}
									<button
										type="button"
										disabled={busyId === person._id}
										onclick={(e) => {
											e.stopPropagation();
											approveEslOnly(person._id, person.name);
										}}
										class="rounded-md border border-emerald-600 bg-emerald-50 px-2 py-1 text-xs font-medium text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-500 dark:bg-emerald-950/40 dark:text-emerald-200"
										data-testid="esl-admin-users.approve-esl-only"
										aria-label="Approve {person.name} as ESL-only"
									>
										Approve as ESL-only
									</button>
								{/if}
								{#if session.viewer?.role === 'super' && person.role !== 'super' && !isSelf(person._id) && person.internationalRole}
									<button
										type="button"
										disabled={busyId === person._id}
										onclick={(e) => {
											e.stopPropagation();
											removeInternational(person._id, person.name);
										}}
										class="text-xs text-amber-700 underline hover:text-amber-900 disabled:opacity-50 dark:text-amber-300 dark:hover:text-amber-100"
										data-testid="esl-admin-users.remove-international"
										aria-label="Remove International role for {person.name}"
									>
										Remove International
									</button>
								{/if}
								{#if session.viewer?.role === 'super' && !person.internationalRole && !isSelf(person._id)}
									<button
										type="button"
										onclick={(e) => {
											e.stopPropagation();
											confirmDelete(person._id, person.name);
										}}
										class="text-xs text-red-600 underline hover:text-red-800 dark:hover:text-red-200"
										data-testid="esl-admin-users.delete"
										aria-label="Delete {person.name}"
									>
										Delete
									</button>
								{/if}
							</div>
							<div class="w-full [&>div]:w-full">
								<NativeSelect.Root
									aria-label="ESL role for {person.name}"
									data-testid="esl-admin-users.role"
									value={person.selected}
									disabled={busyId === person._id}
									onclick={(event) => event.stopPropagation()}
									onkeydown={(event) => event.stopPropagation()}
									onchange={(event) => setRole(person._id, person.name, event.currentTarget.value)}
								>
									<NativeSelect.Option value="none">No ESL role</NativeSelect.Option>
									<NativeSelect.Option value="teacher">ESL Teacher</NativeSelect.Option>
									<NativeSelect.Option value="admin">ESL Admin</NativeSelect.Option>
								</NativeSelect.Root>
							</div>
						{/snippet}
					</UserCard>
				</div>
			{/each}
		</div>
	{/if}
</div>
