import { page } from 'vite-plus/test/browser';
import { describe, it, expect, vi, beforeEach } from 'vite-plus/test';
import { render } from 'vitest-browser-svelte';

const mockMutation = vi.fn().mockResolvedValue(undefined);
const mockQuery = vi.fn().mockResolvedValue([]);

type MockBackup = {
	_id: string;
	name?: string;
	filename: string;
	department?: 'international' | 'esl';
	creatorId?: string;
	creatorName?: string;
	creatorRole?: 'super' | 'admin' | 'teacher';
	source?: string;
	createdAt: number;
	data: { students?: unknown[] };
};

let mockBackups: MockBackup[] = [];
let mockIsLoading = false;
let mockViewer: {
	viewer: {
		_id: string;
		role: 'super' | 'admin' | 'teacher';
		name: string;
		status: 'active';
		departmentRoles?: { international?: 'admin' | 'teacher'; esl?: 'admin' | 'teacher' };
	};
	isAdmin: boolean;
	status: string;
} = {
	viewer: {
		_id: 'user-esl-admin',
		role: 'teacher',
		name: 'Eve ESL',
		status: 'active',
		departmentRoles: { esl: 'admin' }
	},
	isAdmin: true,
	status: 'active'
};

vi.mock('convex-svelte', () => ({
	useQuery: vi.fn(() => ({
		data: mockBackups,
		isLoading: mockIsLoading,
		error: null
	})),
	useConvexClient: vi.fn(() => ({
		mutation: mockMutation,
		query: mockQuery
	}))
}));

vi.mock('$lib/viewer.svelte', () => ({
	useViewer: vi.fn(() => mockViewer)
}));

import { api } from '$convex/_generated/api';
import BackupHarness from './backup.harness.svelte';

function eslBackup(overrides: Partial<MockBackup> = {}): MockBackup {
	return {
		_id: 'backup-esl',
		name: 'ESL Snapshot',
		filename: 'backup-esl.json',
		department: 'esl',
		creatorId: 'user-esl-admin',
		creatorName: 'Eve ESL',
		creatorRole: 'admin',
		source: 'manual',
		createdAt: Date.now(),
		data: { students: [] },
		...overrides
	};
}

describe('ESL admin backup page', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockMutation.mockResolvedValue(undefined);
		mockBackups = [];
		mockIsLoading = false;
		mockViewer = {
			viewer: {
				_id: 'user-esl-admin',
				role: 'teacher',
				name: 'Eve ESL',
				status: 'active',
				departmentRoles: { esl: 'admin' }
			},
			isAdmin: true,
			status: 'active'
		};
	});

	it('renders the ESL backup manager with Restore from File and hides Super-only Danger Zone', async () => {
		await render(BackupHarness);

		await expect.element(page.getByText('Backup History')).toBeInTheDocument();
		await expect
			.element(page.getByRole('button', { name: 'Force Backup Now' }))
			.toBeInTheDocument();
		await expect.element(page.getByText('Restore from File')).toBeInTheDocument();
		await expect
			.element(page.getByRole('button', { name: 'Choose Backup File' }))
			.toBeInTheDocument();
		await expect.element(page.getByText('Danger Zone')).not.toBeInTheDocument();
		await expect
			.element(page.getByRole('button', { name: 'Clear ESL Data' }))
			.not.toBeInTheDocument();
	});

	it('shows the ESL Danger Zone clear button to super users', async () => {
		mockViewer = {
			viewer: { _id: 'user-super', role: 'super', name: 'Sam Super', status: 'active' },
			isAdmin: true,
			status: 'active'
		};

		await render(BackupHarness);

		await expect.element(page.getByText('Danger Zone')).toBeInTheDocument();
		await expect.element(page.getByRole('button', { name: 'Clear ESL Data' })).toBeInTheDocument();
	});

	it('clears ESL data via api.backup.clearEslData when a super user confirms', async () => {
		mockViewer = {
			viewer: { _id: 'user-super', role: 'super', name: 'Sam Super', status: 'active' },
			isAdmin: true,
			status: 'active'
		};

		await render(BackupHarness);

		await page.getByRole('button', { name: 'Clear ESL Data' }).click();
		await page.getByRole('button', { name: 'Confirm & Clear' }).click();

		await vi.waitFor(() => expect(mockMutation).toHaveBeenCalledWith(api.backup.clearEslData, {}));
	});

	it('lists only ESL backups and hides International rows', async () => {
		mockBackups = [
			eslBackup({ _id: 'backup-esl', name: 'ESL Snapshot' }),
			eslBackup({
				_id: 'backup-intl',
				name: 'International Snapshot',
				department: 'international'
			}),
			eslBackup({ _id: 'backup-legacy', name: 'Legacy Snapshot', department: undefined })
		];

		await render(BackupHarness);

		await expect.element(page.getByText('ESL Snapshot')).toBeInTheDocument();
		await expect.element(page.getByText('International Snapshot')).not.toBeInTheDocument();
		// A legacy row with no department reads as International.
		await expect.element(page.getByText('Legacy Snapshot')).not.toBeInTheDocument();
	});

	it('shows an ESL department badge on the backup row', async () => {
		mockBackups = [eslBackup()];

		await render(BackupHarness);

		await expect.element(page.getByText('ESL', { exact: true })).toBeInTheDocument();
	});

	it('creates an ESL backup by passing department: esl', async () => {
		await render(BackupHarness);

		await page.getByRole('button', { name: 'Force Backup Now' }).click();
		await page.getByRole('button', { name: 'Confirm' }).click();

		await vi.waitFor(() =>
			expect(mockMutation).toHaveBeenCalledWith(
				api.backup.createBackup,
				expect.objectContaining({ department: 'esl' })
			)
		);
	});

	it('allows an ESL-only admin to download, rename, and delete their own ESL backup', async () => {
		mockBackups = [eslBackup()];

		await render(BackupHarness);

		await expect.element(page.getByRole('button', { name: /download/i })).toBeInTheDocument();
		await expect.element(page.getByRole('button', { name: /rename/i })).toBeInTheDocument();
		await expect.element(page.getByRole('button', { name: /delete/i })).toBeInTheDocument();
	});

	it('validates uploaded ESL JSON payloads against ESL arrays rather than International arrays', async () => {
		await render(BackupHarness);

		const input = document.querySelector<HTMLInputElement>('input[type="file"]');
		if (!input) throw new Error('file input not found');

		const uploadJson = (name: string, payload: unknown) => {
			const dt = new DataTransfer();
			dt.items.add(new File([JSON.stringify(payload)], name, { type: 'application/json' }));
			input.files = dt.files;
			input.dispatchEvent(new Event('change', { bubbles: true }));
		};

		// International-only payload is rejected on the ESL backup page.
		uploadJson('hwis.json', {
			version: '2.0',
			students: [],
			evaluations: [],
			users: [],
			categories: [],
			classes: [],
			houseEvents: []
		});
		await expect
			.element(page.getByText(/Invalid backup format: missing or invalid 'eslCohorts' array\./))
			.toBeInTheDocument();

		// ESL-only v2.0 payload (with no International arrays) opens the preview dialog.
		uploadJson('esl.json', {
			version: '2.0',
			exportedAt: '2026-09-01T00:00:00.000Z',
			users: [],
			eslCohorts: [
				{
					_id: 'c1',
					year: '2026-2027',
					grade: 7,
					level: 'Basic',
					classNumber: '1',
					status: 'active',
					createdAt: 1
				}
			],
			eslClasses: [],
			eslClassMeetings: [],
			eslTeacherAvailability: [],
			eslSemesters: [],
			eslEvents: [],
			eslStudents: [
				{
					_id: 's1',
					cohortId: 'c1',
					chineseName: '測試',
					schoolStudentId: '1150001',
					status: 'active',
					enrolledAt: 1
				}
			],
			teacherNotes: []
		});

		const dialog = page.getByRole('dialog');
		await expect.element(dialog).toBeInTheDocument();
		await expect.element(dialog.getByText('Restore from JSON Backup')).toBeInTheDocument();
		await expect.element(dialog.getByText('esl.json')).toBeInTheDocument();
		await expect.element(dialog.getByText('ESL Students', { exact: true })).toBeInTheDocument();
	});
});
