<script lang="ts">
	import { useQuery, useConvexClient } from 'convex-svelte';
	import { api } from '$convex/_generated/api';
	import { SvelteMap } from 'svelte/reactivity';
	import type { Id } from '$convex/_generated/dataModel';
	import {
		canDeleteBackup,
		canDownloadBackup,
		canRenameBackup,
		isSuper,
		type BackupSubject
	} from '$convex/shared/authorization';
	import {
		ESL_REQUIRED_ARRAYS,
		HWIS_REQUIRED_ARRAYS,
		assertEslRestorePayload,
		assertHwisRestorePayload,
		type EslRestorePayload,
		type RestorePayload
	} from '$convex/shared/restore_plan';
	import {
		Cloud,
		RotateCcw,
		Trash2,
		Download,
		Play,
		Upload,
		AlertTriangle,
		Pencil
	} from '@lucide/svelte';
	import { Button } from '$lib/components/ui/button';
	import * as Card from '$lib/components/ui/card';
	import * as Dialog from '$lib/components/ui/dialog';
	import { Input } from '$lib/components/ui/input';
	import * as Tabs from '$lib/components/ui/tabs';
	import { useViewer } from '$lib/viewer.svelte';
	import { sanitizeFilename, backupDepartmentOf, type BackupDepartment } from '$lib/utils/backup';
	import { e2eTagFromUrl } from '$lib/e2e-tag';
	import * as Calendar from '$lib/components/ui/calendar';
	import { getLocalTimeZone, today, type DateValue } from '@internationalized/date';

	// Which department's backups this manager reads and restores, and the auth
	// gate it is nested under. International pages pass the `adminAuth` context;
	// ESL pages pass `eslAdminAuth`. The manager itself never reads a context, so
	// the two admin areas cannot be wired to the wrong gate by accident.
	let {
		department,
		auth
	}: {
		department: BackupDepartment;
		auth: { loaded: boolean; isAdmin: boolean };
	} = $props();

	const client = useConvexClient();
	const session = useViewer();
	let refreshTrigger = $state(0);
	const backupsQuery = useQuery(api.backup.listBackups, () =>
		auth.loaded && auth.isAdmin ? { _trigger: refreshTrigger, department } : 'skip'
	);

	const authSubject = $derived(
		session.viewer
			? {
					...session.viewer,
					status: session.viewer.status ?? (session.status === 'active' ? 'active' : undefined)
				}
			: null
	);
	const currentUserId = $derived(authSubject?._id);
	const isSuperUser = $derived(authSubject ? isSuper(authSubject) : false);
	const departmentLabel = $derived(department === 'esl' ? 'ESL' : 'International');

	// The Danger Zone has two shapes: the International card clears HWIS entities
	// and International backups for any International admin; the ESL card clears
	// only ESL department data and is Super-only (mirrors `api.backup.clearEslData`).
	const showDangerZone = $derived(department === 'international' || isSuperUser);
	const clearButtonLabel = $derived(department === 'esl' ? 'Clear ESL Data' : 'Clear All Data');
	const clearScopeLabel = $derived(
		department === 'esl' ? 'ALL ESL department data' : 'ALL International data'
	);

	let showForceBackupDialog = $state(false);
	let customBackupName = $state('');
	let showRenameDialog = $state(false);
	let renameBackupId = $state<Id<'backups'> | null>(null);
	let renameBackupName = $state('');
	let isRenaming = $state(false);
	let showClearDialog = $state(false);
	let isForcingBackup = $state(false);
	let isRestoring = $state(false);
	let isClearing = $state(false);
	let backupResult = $state<{
		message: string;
		skippedEvaluations?: string[];
		skippedReferences?: string[];
	} | null>(null);
	let restoreConfirmText = $state('');
	let restoreTarget = $state<{ backupId: Id<'backups'>; source: 'list' | 'calendar' } | null>(null);

	// File restore states
	type ParsedBackupFile =
		| { department: 'esl'; payload: EslRestorePayload }
		| { department: 'international'; payload: RestorePayload };
	let fileInput = $state<HTMLInputElement | null>(null);
	let selectedFile = $state<File | null>(null);
	let fileError = $state<string | null>(null);
	let parsedBackup = $state<ParsedBackupFile | null>(null);
	let showFileRestoreDialog = $state(false);
	let fileRestoreConfirmText = $state('');
	let isFileRestoring = $state(false);
	let isDragging = $state(false);
	let historyTab = $state('list');
	// Two-month view defaults to the previous month + current month, since this
	// calendar is used to pick past backups to restore.
	let calendarPlaceholder = $state(today(getLocalTimeZone()).subtract({ months: 1 }));

	function isOwner(backup: { creatorId?: Id<'users'> }) {
		return Boolean(currentUserId && backup.creatorId === currentUserId);
	}

	function allowDownload(backup: BackupSubject) {
		return authSubject ? canDownloadBackup(authSubject, backup, department) : false;
	}

	function allowRename(backup: BackupSubject) {
		return authSubject ? canRenameBackup(authSubject, backup, department) : false;
	}

	function allowDelete(backup: BackupSubject) {
		return authSubject ? canDeleteBackup(authSubject, backup, department) : false;
	}

	// Every list on this page is scoped to the manager's department. Legacy rows
	// (no `department`) read as International, so they never surface on the ESL
	// page and stay on the International page exactly as before.
	const departmentBackups = $derived(
		(backupsQuery.data ?? []).filter((backup) => backupDepartmentOf(backup) === department)
	);

	const autoBackups = $derived(departmentBackups.filter((b) => b.source === 'system_cron'));

	const listBackups = $derived(
		departmentBackups.filter(
			(b) =>
				!b.source ||
				b.source === 'manual' ||
				b.source === 'system_migration' ||
				b.source === 'system_safety'
		)
	);

	const backupDaysByDate = $derived(() => {
		const map = new SvelteMap<string, typeof autoBackups>();
		for (const backup of autoBackups) {
			const date = new Date(backup.createdAt);
			const key = `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
			const existing = map.get(key) ?? [];
			existing.push(backup);
			map.set(key, existing);
		}
		return map;
	});

	function handleCalendarDayClick(day: DateValue) {
		const key = `${day.year}-${day.month - 1}-${day.day}`;
		const backupsForDay = backupDaysByDate().get(key);
		if (backupsForDay && backupsForDay.length > 0) {
			const latest = backupsForDay.reduce((a, b) => (a.createdAt > b.createdAt ? a : b));
			restoreConfirmText = '';
			restoreTarget = { backupId: latest._id, source: 'calendar' };
		}
	}

	function validateBackupPayload(
		data: unknown,
		targetDepartment: BackupDepartment
	): { valid: true; parsed: ParsedBackupFile } | { valid: false; error: string } {
		if (!data || typeof data !== 'object') {
			return { valid: false, error: 'File content must be a JSON object.' };
		}
		const record = data as Record<string, unknown>;
		const requiredArrays = targetDepartment === 'esl' ? ESL_REQUIRED_ARRAYS : HWIS_REQUIRED_ARRAYS;
		for (const key of requiredArrays) {
			if (!Array.isArray(record[key])) {
				return {
					valid: false,
					error: `Invalid backup format: missing or invalid '${key}' array.`
				};
			}
		}
		try {
			if (targetDepartment === 'esl') {
				assertEslRestorePayload(data);
				return { valid: true, parsed: { department: 'esl', payload: data } };
			}
			assertHwisRestorePayload(data);
			return { valid: true, parsed: { department: 'international', payload: data } };
		} catch (cause) {
			return {
				valid: false,
				error: cause instanceof Error ? cause.message : 'Invalid backup format.'
			};
		}
	}

	async function processFile(file: File) {
		if (!file.name.endsWith('.json') && file.type !== 'application/json' && file.type !== '') {
			fileError = 'Please select a valid .json backup file.';
			return;
		}
		fileError = null;
		try {
			const text = await file.text();
			const json: unknown = JSON.parse(text);
			const result = validateBackupPayload(json, department);
			if (!result.valid) {
				fileError = result.error;
				return;
			}
			selectedFile = file;
			parsedBackup = result.parsed;
			fileRestoreConfirmText = '';
			showFileRestoreDialog = true;
		} catch (e) {
			fileError = 'Failed to parse JSON file: ' + (e instanceof Error ? e.message : String(e));
		}
	}

	async function handleForceBackup() {
		isForcingBackup = true;
		backupResult = null;
		try {
			// The tag rides in on the URL so a test-created backup can be removed by
			// tag; it is absent from every real visit, leaving backups untagged.
			const e2eTag = e2eTagFromUrl();
			const result = await client.mutation(api.backup.createBackup, {
				name: customBackupName.trim() || undefined,
				department,
				...(e2eTag === undefined ? {} : { e2eTag })
			});
			backupResult = result;
			customBackupName = '';
			refreshTrigger++;
		} catch (e) {
			alert('Failed: ' + (e instanceof Error ? e.message : String(e)));
		} finally {
			isForcingBackup = false;
		}
	}

	function handleRenameClick(backup: { _id: Id<'backups'>; name?: string; filename: string }) {
		renameBackupId = backup._id;
		renameBackupName = backup.name || backup.filename.replace('.json', '');
		showRenameDialog = true;
	}

	async function handleRename() {
		if (!renameBackupId || !renameBackupName.trim()) return;
		isRenaming = true;
		try {
			await client.mutation(api.backup.renameBackup, {
				backupId: renameBackupId,
				name: renameBackupName.trim()
			});
			showRenameDialog = false;
			renameBackupId = null;
			renameBackupName = '';
			refreshTrigger++;
		} catch (e) {
			alert('Failed to rename: ' + (e instanceof Error ? e.message : String(e)));
		} finally {
			isRenaming = false;
		}
	}

	function handleRestoreClick(backupId: Id<'backups'>) {
		restoreConfirmText = '';
		restoreTarget = { backupId, source: 'list' };
	}

	async function handleRestore() {
		if (!restoreTarget || restoreConfirmText !== 'RESTORE') return;
		const { backupId } = restoreTarget;
		isRestoring = true;
		try {
			const res = await client.mutation(api.backup.restoreFromBackup, {
				backupId
			});
			backupResult = res;
			restoreTarget = null;
			refreshTrigger++;
		} catch (e) {
			alert('Failed: ' + (e instanceof Error ? e.message : String(e)));
		} finally {
			isRestoring = false;
		}
	}

	async function handleFileRestore() {
		if (!parsedBackup || fileRestoreConfirmText !== 'RESTORE') return;
		isFileRestoring = true;
		try {
			// The pre-restore safety snapshot is a second row this page creates, so it
			// carries the same tag the Force Backup path does.
			const e2eTag = e2eTagFromUrl();
			const res = await client.mutation(api.backup.restoreFromBackupPayload, {
				backupData: parsedBackup.payload,
				department,
				...(e2eTag === undefined ? {} : { e2eTag })
			});
			backupResult = res;
			showFileRestoreDialog = false;
			selectedFile = null;
			parsedBackup = null;
			if (fileInput) fileInput.value = '';
			refreshTrigger++;
		} catch (e) {
			alert('Failed: ' + (e instanceof Error ? e.message : String(e)));
		} finally {
			isFileRestoring = false;
		}
	}

	async function handleClearAll() {
		isClearing = true;
		try {
			if (department === 'esl') {
				await client.mutation(api.backup.clearEslData, {});
			} else {
				await client.mutation(api.backup.clearAllData, {});
			}
		} catch (e) {
			alert('Failed: ' + (e instanceof Error ? e.message : String(e)));
		} finally {
			isClearing = false;
		}
	}

	function formatDate(timestamp: number | string) {
		const d = typeof timestamp === 'number' ? new Date(timestamp) : new Date(timestamp);
		if (isNaN(d.getTime())) return String(timestamp);
		return d.toLocaleString('en-US', {
			timeZone: 'Asia/Hong_Kong',
			year: 'numeric',
			month: 'short',
			day: 'numeric',
			hour: '2-digit',
			minute: '2-digit'
		});
	}

	async function handleDownload(backup: {
		data?: unknown;
		name?: string;
		filename: string;
		_id: Id<'backups'>;
		chunkCount?: number;
	}) {
		let data = backup.data;
		if (!data && backup.chunkCount) {
			const chunks = await Promise.all(
				Array.from({ length: backup.chunkCount }, (_, chunkIndex) =>
					client.query(api.backup.getBackupChunk, {
						backupId: backup._id,
						chunkIndex
					})
				)
			);
			data = JSON.parse(chunks.map((chunk) => chunk?.data ?? '').join(''));
		}
		const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
		const url = URL.createObjectURL(blob);
		const a = document.createElement('a');
		a.href = url;
		const rawName = backup.name || backup.filename.replace('.json', '');
		a.download = `${sanitizeFilename(rawName)}.json`;
		document.body.appendChild(a);
		a.click();
		document.body.removeChild(a);
		URL.revokeObjectURL(url);
	}
</script>

<div class="grid gap-6">
	<!-- Force Backup Card -->
	<Card.Root>
		<Card.Header>
			<div class="mb-2 flex items-center gap-3">
				<div
					class="flex size-10 items-center justify-center rounded-lg bg-blue-100 dark:bg-blue-900"
				>
					<Play class="size-5 text-blue-600 dark:text-blue-400" />
				</div>
				<Card.Title>Force Backup</Card.Title>
			</div>
			<Card.Description>Manually create a backup.</Card.Description>
		</Card.Header>
		<Card.Content>
			<Button
				variant="default"
				class="w-full"
				onclick={() => {
					customBackupName = '';
					showForceBackupDialog = true;
				}}
				disabled={isForcingBackup}
			>
				{isForcingBackup ? 'Creating...' : 'Force Backup Now'}
			</Button>
			{#if backupResult}
				<div
					class="mt-4 rounded-lg bg-green-50 p-3 text-sm text-green-700 dark:bg-green-950 dark:text-green-300"
				>
					<p class="font-medium">{backupResult.message}</p>
					{#if backupResult.skippedEvaluations?.length}
						<p class="mt-1 text-xs text-amber-600 dark:text-amber-400">
							Note: {backupResult.skippedEvaluations.length} evaluation(s) were skipped due to missing
							references.
						</p>
					{/if}
					{#if backupResult.skippedReferences?.length}
						<p class="mt-1 text-xs text-amber-600 dark:text-amber-400">
							Note: {backupResult.skippedReferences.length} record(s) were skipped due to missing references.
						</p>
					{/if}
				</div>
			{/if}
		</Card.Content>
	</Card.Root>

	<!-- Restore from JSON File Card -->
	<Card.Root>
		<Card.Header>
			<div class="mb-2 flex items-center gap-3">
				<div
					class="flex size-10 items-center justify-center rounded-lg bg-purple-100 dark:bg-purple-900"
				>
					<Upload class="size-5 text-purple-600 dark:text-purple-400" />
				</div>
				<Card.Title>Restore from File</Card.Title>
			</div>
			<Card.Description>
				Upload and restore database state from a downloaded JSON backup file.
			</Card.Description>
		</Card.Header>
		<Card.Content>
			<div
				role="region"
				aria-label="Upload JSON backup file"
				class="flex flex-col items-center justify-center rounded-lg border-2 border-dashed p-6 text-center transition-colors {isDragging
					? 'border-purple-500 bg-purple-50/50 dark:bg-purple-950/20'
					: 'border-muted-foreground/25 hover:border-purple-400'}"
				ondragover={(e) => {
					e.preventDefault();
					isDragging = true;
				}}
				ondragleave={() => {
					isDragging = false;
				}}
				ondrop={(e) => {
					e.preventDefault();
					isDragging = false;
					const file = e.dataTransfer?.files?.[0];
					if (file) processFile(file);
				}}
			>
				<Upload class="text-muted-foreground mb-3 size-8" />
				<p class="text-sm font-medium">Drag and drop your backup JSON file here, or browse</p>
				<p class="text-muted-foreground mt-1 text-xs">Supports exported .json backup files</p>
				<input
					bind:this={fileInput}
					type="file"
					accept=".json,application/json"
					class="hidden"
					onchange={(e) => {
						const target = e.target as HTMLInputElement;
						const file = target.files?.[0];
						if (file) processFile(file);
					}}
				/>
				<Button
					variant="outline"
					size="sm"
					class="mt-4"
					onclick={() => fileInput?.click()}
					disabled={isFileRestoring}
				>
					Choose Backup File
				</Button>
			</div>

			{#if fileError}
				<div
					class="mt-4 flex items-center gap-2 rounded-lg bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950 dark:text-red-300"
				>
					<AlertTriangle class="size-4 shrink-0" />
					<p>{fileError}</p>
				</div>
			{/if}
		</Card.Content>
	</Card.Root>

	<!-- Backup History Card -->
	<Card.Root>
		<Card.Header>
			<div class="mb-2 flex items-center gap-3">
				<div
					class="flex size-10 items-center justify-center rounded-lg bg-green-100 dark:bg-green-900"
				>
					<Cloud class="size-5 text-green-600 dark:text-green-400" />
				</div>
				<Card.Title>Backup History</Card.Title>
			</div>
			<Card.Description>Local backups stored in the database.</Card.Description>
		</Card.Header>
		<Card.Content>
			{#if backupsQuery.isLoading}
				<p class="text-muted-foreground">Loading...</p>
			{:else if !departmentBackups.length}
				<p class="text-muted-foreground">No backups found.</p>
			{:else}
				<Tabs.Root bind:value={historyTab}>
					<Tabs.List>
						<Tabs.Trigger value="list">Snapshots</Tabs.Trigger>
						<Tabs.Trigger value="calendar">Daily</Tabs.Trigger>
					</Tabs.List>
					<Tabs.Content value="list">
						{#if listBackups.length === 0}
							<p class="text-muted-foreground">No manual or system backups found.</p>
						{:else}
							<div class="space-y-2">
								{#each listBackups as backup (backup._id)}
									{const data = $derived(backup.data)}
									<div
										class="flex flex-col gap-3 rounded-lg border p-4 sm:flex-row sm:items-center sm:justify-between"
									>
										<div class="min-w-0">
											<div class="flex flex-wrap items-center gap-2">
												<p class="truncate font-medium">{backup.name || backup.filename}</p>
												<span
													class="inline-flex items-center rounded-md bg-sky-50 px-2 py-0.5 text-xs font-medium text-sky-700 dark:bg-sky-950 dark:text-sky-300"
												>
													{departmentLabel}
												</span>
												{#if backup.source === 'system_migration'}
													<span
														class="inline-flex items-center rounded-md bg-purple-50 px-2 py-0.5 text-xs font-medium text-purple-700 dark:bg-purple-950 dark:text-purple-300"
													>
														System: Migration
													</span>
												{:else if backup.source === 'system_safety'}
													<span
														class="inline-flex items-center rounded-md bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700 dark:bg-amber-950 dark:text-amber-300"
													>
														System: Safety
													</span>
												{:else if isOwner(backup)}
													<span
														class="inline-flex items-center rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
													>
														You
													</span>
												{:else if backup.creatorRole === 'super'}
													<span
														class="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300"
													>
														Super: {backup.creatorName}
													</span>
												{:else if backup.creatorRole === 'admin'}
													<span
														class="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300"
													>
														Admin: {backup.creatorName}
													</span>
												{:else if backup.creatorName}
													<span
														class="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300"
													>
														{backup.creatorName}
													</span>
												{/if}
											</div>
											<p class="text-muted-foreground text-sm">
												{formatDate(backup.createdAt)} - {backup.studentsCount ??
													data?.students?.length ??
													0}
												students
											</p>
										</div>
										<div class="flex flex-wrap gap-2">
											{#if allowDownload(backup)}
												<Button variant="outline" size="sm" onclick={() => handleDownload(backup)}>
													<Download class="mr-1 size-4" /> Download
												</Button>
											{/if}
											{#if allowRename(backup)}
												<Button
													variant="outline"
													size="sm"
													onclick={() => handleRenameClick(backup)}
												>
													<Pencil class="mr-1 size-4" /> Rename
												</Button>
											{/if}
											<Button
												variant="outline"
												size="sm"
												onclick={() => handleRestoreClick(backup._id)}
											>
												<RotateCcw class="mr-1 size-4" /> Restore
											</Button>
											{#if allowDelete(backup)}
												<Button
													variant="ghost"
													size="sm"
													onclick={async () => {
														if (confirm('Delete this backup?')) {
															await client.mutation(api.backup.deleteBackup, {
																backupId: backup._id
															});
															refreshTrigger++;
														}
													}}
												>
													<Trash2 class="text-destructive size-4" />
													<span class="sr-only">Delete backup</span>
												</Button>
											{/if}
										</div>
									</div>
								{/each}
							</div>
						{/if}
					</Tabs.Content>
					<Tabs.Content value="calendar">
						<div class="space-y-4">
							<Calendar.Root
								type="single"
								bind:placeholder={calendarPlaceholder}
								numberOfMonths={2}
								class="mx-auto w-fit"
							>
								{#snippet day({ day: date, outsideMonth })}
									{const key = $derived(`${date.year}-${date.month - 1}-${date.day}`)}
									{const hasBackup = $derived(backupDaysByDate().has(key))}
									{const dateToday = $derived(today(getLocalTimeZone()))}
									{const isToday = $derived(
										date.year === dateToday.year &&
											date.month === dateToday.month &&
											date.day === dateToday.day
									)}
									{#if outsideMonth}
										<Calendar.Day class="pointer-events-none opacity-30">
											{date.day}
										</Calendar.Day>
									{:else if hasBackup}
										<Calendar.Day
											class="cursor-pointer bg-blue-600 font-semibold text-white shadow-sm hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-400"
											onclick={() => handleCalendarDayClick(date)}
											data-testid="backup-calendar-day"
										>
											{date.day}
										</Calendar.Day>
									{:else}
										<Calendar.Day
											class={isToday
												? 'pointer-events-none font-medium'
												: 'text-muted-foreground pointer-events-none'}
											aria-disabled="true"
										>
											{date.day}
										</Calendar.Day>
									{/if}
								{/snippet}
							</Calendar.Root>
							<p class="text-muted-foreground text-center text-xs">
								Blue-highlighted days have auto-backups. Today is ringed. Click a day to restore.
							</p>
						</div>
					</Tabs.Content>
				</Tabs.Root>
			{/if}
		</Card.Content>
	</Card.Root>

	<!-- Danger Zone Card. The International card clears HWIS entities and
	     International backups (ESL data and ESL backups survive). The ESL card
	     clears only ESL department data and is Super-only. -->
	{#if showDangerZone}
		<Card.Root class="border-destructive">
			<Card.Header>
				<div class="mb-2 flex items-center gap-3">
					<div
						class="flex size-10 items-center justify-center rounded-lg bg-red-100 dark:bg-red-900"
					>
						<Trash2 class="size-5 text-red-600" />
					</div>
					<Card.Title>Danger Zone</Card.Title>
				</div>
				<Card.Description>
					{department === 'esl'
						? 'Permanently delete all ESL department data.'
						: 'Permanently delete all data.'}
				</Card.Description>
			</Card.Header>
			<Card.Content>
				<Button
					variant="destructive"
					class="w-full"
					onclick={() => (showClearDialog = true)}
					disabled={isClearing}
					data-testid="backup.clear-data"
				>
					{isClearing ? 'Clearing...' : clearButtonLabel}
				</Button>
			</Card.Content>
		</Card.Root>
	{/if}
</div>

<!-- Force Backup Dialog -->
<Dialog.Root bind:open={showForceBackupDialog}>
	<Dialog.Content class="sm:max-w-lg">
		<Dialog.Header>
			<Dialog.Title level={2}>Force Backup</Dialog.Title>
			<Dialog.Description>
				Create a backup of all current {departmentLabel} data.
			</Dialog.Description>
		</Dialog.Header>
		<div class="py-2">
			<label for="backup-name-input" class="text-sm font-medium">Backup Name (optional)</label>
			<Input
				id="backup-name-input"
				bind:value={customBackupName}
				placeholder="Leave blank for timestamped default"
				class="mt-2"
			/>
		</div>
		<Dialog.Footer>
			<Button variant="outline" onclick={() => (showForceBackupDialog = false)}>Cancel</Button>
			<Button
				onclick={() => {
					showForceBackupDialog = false;
					handleForceBackup();
				}}>Confirm</Button
			>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>

<!-- Rename Backup Dialog -->
<Dialog.Root
	open={showRenameDialog}
	onOpenChange={(next) => {
		if (!next && isRenaming) return;
		showRenameDialog = next;
	}}
>
	<Dialog.Content class="sm:max-w-md">
		<Dialog.Header>
			<Dialog.Title level={2}>Rename Backup</Dialog.Title>
		</Dialog.Header>
		<div class="py-2">
			<label for="rename-input" class="text-sm font-medium">New Backup Name</label>
			<Input
				id="rename-input"
				bind:value={renameBackupName}
				placeholder="Enter backup name"
				class="mt-2"
			/>
		</div>
		<Dialog.Footer>
			<Button variant="outline" onclick={() => (showRenameDialog = false)} disabled={isRenaming}>
				Cancel
			</Button>
			<Button onclick={handleRename} disabled={!renameBackupName.trim() || isRenaming}>
				{isRenaming ? 'Renaming...' : 'Save'}
			</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>

<!-- Backup / Calendar Restore Dialog -->
<Dialog.Root
	open={restoreTarget !== null}
	onOpenChange={(next) => {
		if (!next) {
			if (isRestoring) return;
			restoreTarget = null;
		}
	}}
>
	<Dialog.Content class="sm:max-w-md">
		{#if restoreTarget}
			<Dialog.Header>
				<Dialog.Title level={2}>
					{restoreTarget.source === 'calendar' ? 'Restore from Calendar' : 'Restore Backup'}
				</Dialog.Title>
			</Dialog.Header>
			<div class="py-2">
				<p class="text-destructive text-sm font-medium">
					Warning: This will replace all existing {departmentLabel} data.
				</p>
				<p class="mt-2 text-sm">
					Type <code class="rounded bg-red-100 px-1 dark:bg-red-950">RESTORE</code> to confirm.
				</p>
				<Input bind:value={restoreConfirmText} placeholder="Type RESTORE" class="mt-4" />
			</div>
			<Dialog.Footer>
				<Button variant="outline" onclick={() => (restoreTarget = null)} disabled={isRestoring}>
					Cancel
				</Button>
				<Button
					variant="destructive"
					onclick={handleRestore}
					disabled={restoreConfirmText !== 'RESTORE' || isRestoring}
				>
					{isRestoring ? 'Restoring...' : 'Restore'}
				</Button>
			</Dialog.Footer>
		{/if}
	</Dialog.Content>
</Dialog.Root>

<!-- File Restore Preview & Confirmation Dialog -->
<Dialog.Root
	open={showFileRestoreDialog && parsedBackup !== null}
	onOpenChange={(next) => {
		if (!next) {
			if (isFileRestoring) return;
			showFileRestoreDialog = false;
		}
	}}
>
	<Dialog.Content class="sm:max-w-lg">
		{#if parsedBackup}
			<Dialog.Header>
				<Dialog.Title level={2}>Restore from JSON Backup</Dialog.Title>
				<Dialog.Description>
					Review the contents of <span class="text-foreground font-medium"
						>{selectedFile?.name}</span
					> before restoring.
				</Dialog.Description>
			</Dialog.Header>

			<div class="space-y-3">
				{#if parsedBackup.payload.exportedAt}
					<p class="text-muted-foreground text-xs">
						Exported at: <span class="text-foreground font-medium"
							>{formatDate(parsedBackup.payload.exportedAt)}</span
						>
						{#if parsedBackup.payload.version}
							· Version: <span class="text-foreground font-medium"
								>{parsedBackup.payload.version}</span
							>
						{/if}
					</p>
				{/if}

				<!-- Summary Grid -->
				<div class="grid grid-cols-2 gap-2 sm:grid-cols-3">
					{#if parsedBackup.department === 'esl'}
						<div class="bg-muted/50 rounded-lg border p-3 text-center">
							<p class="text-2xl font-bold">{parsedBackup.payload.eslStudents.length}</p>
							<p class="text-muted-foreground text-xs">ESL Students</p>
						</div>
						<div class="bg-muted/50 rounded-lg border p-3 text-center">
							<p class="text-2xl font-bold">{parsedBackup.payload.eslCohorts.length}</p>
							<p class="text-muted-foreground text-xs">Cohorts</p>
						</div>
						<div class="bg-muted/50 rounded-lg border p-3 text-center">
							<p class="text-2xl font-bold">{parsedBackup.payload.eslClasses.length}</p>
							<p class="text-muted-foreground text-xs">ESL Classes</p>
						</div>
						<div class="bg-muted/50 rounded-lg border p-3 text-center">
							<p class="text-2xl font-bold">{parsedBackup.payload.teacherNotes.length}</p>
							<p class="text-muted-foreground text-xs">Teacher Notes</p>
						</div>
						<div class="bg-muted/50 rounded-lg border p-3 text-center">
							<p class="text-2xl font-bold">{parsedBackup.payload.users.length}</p>
							<p class="text-muted-foreground text-xs">Users</p>
						</div>
						<div class="bg-muted/50 rounded-lg border p-3 text-center">
							<p class="text-2xl font-bold">{parsedBackup.payload.eslEvents.length}</p>
							<p class="text-muted-foreground text-xs">ESL Events</p>
						</div>
					{:else}
						<div class="bg-muted/50 rounded-lg border p-3 text-center">
							<p class="text-2xl font-bold">{parsedBackup.payload.students.length}</p>
							<p class="text-muted-foreground text-xs">Students</p>
						</div>
						<div class="bg-muted/50 rounded-lg border p-3 text-center">
							<p class="text-2xl font-bold">{parsedBackup.payload.evaluations.length}</p>
							<p class="text-muted-foreground text-xs">Evaluations</p>
						</div>
						<div class="bg-muted/50 rounded-lg border p-3 text-center">
							<p class="text-2xl font-bold">{parsedBackup.payload.classes.length}</p>
							<p class="text-muted-foreground text-xs">Classes</p>
						</div>
						<div class="bg-muted/50 rounded-lg border p-3 text-center">
							<p class="text-2xl font-bold">{parsedBackup.payload.categories.length}</p>
							<p class="text-muted-foreground text-xs">Categories</p>
						</div>
						<div class="bg-muted/50 rounded-lg border p-3 text-center">
							<p class="text-2xl font-bold">{parsedBackup.payload.users.length}</p>
							<p class="text-muted-foreground text-xs">Users</p>
						</div>
						<div class="bg-muted/50 rounded-lg border p-3 text-center">
							<p class="text-2xl font-bold">{parsedBackup.payload.houseEvents.length}</p>
							<p class="text-muted-foreground text-xs">House Events</p>
						</div>
					{/if}
				</div>

				<div
					class="rounded-lg bg-amber-50 p-3 text-xs text-amber-800 dark:bg-amber-950/50 dark:text-amber-200"
				>
					<p class="font-semibold">Safety Note:</p>
					<p class="mt-1">
						{#if department === 'esl'}
							Restoring will replace existing ESL students, cohorts, classes, teacher notes,
							sign-offs, transfers, and events. A safety snapshot of your current database will be
							saved automatically before restoring.
						{:else}
							Restoring will replace existing students, evaluations, classes, categories, and house
							events. A safety snapshot of your current database will be saved automatically before
							restoring.
						{/if}
					</p>
				</div>

				<div>
					<p class="text-sm">
						Type <code class="rounded bg-red-100 px-1 font-semibold dark:bg-red-950">RESTORE</code> to
						confirm:
					</p>
					<Input bind:value={fileRestoreConfirmText} placeholder="Type RESTORE" class="mt-2" />
				</div>
			</div>

			<Dialog.Footer>
				<Button
					variant="outline"
					onclick={() => (showFileRestoreDialog = false)}
					disabled={isFileRestoring}
				>
					Cancel
				</Button>
				<Button
					variant="destructive"
					onclick={handleFileRestore}
					disabled={fileRestoreConfirmText !== 'RESTORE' || isFileRestoring}
				>
					{isFileRestoring ? 'Restoring Data...' : 'Restore Data'}
				</Button>
			</Dialog.Footer>
		{/if}
	</Dialog.Content>
</Dialog.Root>

<!-- Clear All Data Dialog -->
<Dialog.Root bind:open={showClearDialog}>
	<Dialog.Content class="sm:max-w-md">
		<Dialog.Header>
			<Dialog.Title level={2}>Clear All Data</Dialog.Title>
		</Dialog.Header>
		<div class="py-2">
			<p class="text-destructive text-sm font-medium">
				This will permanently delete {clearScopeLabel}. This cannot be undone.
			</p>
		</div>
		<Dialog.Footer>
			<Button variant="outline" onclick={() => (showClearDialog = false)}>Cancel</Button>
			<Button
				variant="destructive"
				onclick={() => {
					showClearDialog = false;
					handleClearAll();
				}}>Confirm & Clear</Button
			>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
