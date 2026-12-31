<script lang="ts">
	import BackupManager from '$lib/components/backup/BackupManager.svelte';
	import EslAdminPageHeader from '$lib/components/esl/EslAdminPageHeader.svelte';
	import { useEslAuth } from '$lib/esl/auth.svelte';

	// The ESL department's own gate, provided by `/esl/admin/+layout.svelte`.
	// Deliberately not the International `adminAuth`: an ESL admin reaches this
	// page through the department guard, and the manager reads the query gate
	// from here.
	const eslAdminAuth = useEslAuth('admin');

	const auth = {
		get loaded() {
			return eslAdminAuth.loaded;
		},
		get isAdmin() {
			return eslAdminAuth.allowed;
		}
	};
</script>

<div class="mx-auto w-full max-w-6xl space-y-6 p-6 sm:p-8">
	<EslAdminPageHeader
		title="Backup & Restore"
		titleTestId="esl-admin-backup.title"
		description="Create snapshots of ESL department data and restore from a previous backup."
		descriptionTestId="esl-admin-backup.subtitle"
	/>
	<BackupManager department="esl" {auth} />
</div>
