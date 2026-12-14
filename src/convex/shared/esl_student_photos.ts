/**
 * Pure matching and validation helpers for syncing ESL student photos stored
 * in a flat Google Drive folder (`<schoolStudentId>.<ext>`).
 */

export const SUPPORTED_PHOTO_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif']);

/** Strict allowlist for Google Drive file IDs passed in URL path segments. */
const DRIVE_FILE_ID_PATTERN = /^[A-Za-z0-9_-]{10,128}$/;

export function isValidDriveFileId(fileId: string): boolean {
	return DRIVE_FILE_ID_PATTERN.test(fileId);
}

/**
 * Extract the student ID stem from a flat Drive image filename such as
 * `115001.jpg`, `115001.PNG`, or `511355.webp`.
 *
 * Returns `null` for non-image files (e.g. `.DS_Store`, PDFs, folders, or
 * files without a valid extension/stem).
 */
export function extractStudentIdFromPhotoFilename(filename: string): string | null {
	const trimmed = filename.trim();
	const lastDot = trimmed.lastIndexOf('.');
	if (lastDot <= 0 || lastDot === trimmed.length - 1) {
		return null;
	}
	const stem = trimmed.slice(0, lastDot).trim();
	const ext = trimmed
		.slice(lastDot + 1)
		.trim()
		.toLowerCase();
	if (!stem || !SUPPORTED_PHOTO_EXTENSIONS.has(ext)) {
		return null;
	}
	return stem;
}

export type DrivePhotoFileEntry = {
	id: string;
	name: string;
	mimeType?: string;
	modifiedTime?: string;
};

export type StudentPhotoRecord<TId extends string = string> = {
	_id: TId;
	schoolStudentId: string;
	photoDriveFileId?: string;
};

export type StudentPhotoUpdate<TId extends string = string> = {
	studentId: TId;
	photoDriveFileId: string | null;
};

export type PhotoSyncPlan<TId extends string = string> = {
	totalDriveImages: number;
	matchedCount: number;
	updatedCount: number;
	clearedCount: number;
	unmatchedFilenames: string[];
	updates: StudentPhotoUpdate<TId>[];
};

function compareDriveFileRecency(a: DrivePhotoFileEntry, b: DrivePhotoFileEntry): number {
	const timeA = a.modifiedTime ?? '';
	const timeB = b.modifiedTime ?? '';
	if (timeA !== timeB) {
		return timeB.localeCompare(timeA);
	}
	return a.id.localeCompare(b.id);
}

/**
 * Build the minimal set of `esl_students.photoDriveFileId` updates needed to
 * reflect the current contents of a flat Google Drive folder.
 *
 * When multiple image files match the same `schoolStudentId` (for example both
 * `115001.jpg` and `115001.png`), the newest `modifiedTime` wins cleanly.
 */
export function buildPhotoSyncPlan<TId extends string>(
	students: readonly StudentPhotoRecord<TId>[],
	driveFiles: readonly DrivePhotoFileEntry[]
): PhotoSyncPlan<TId> {
	const bestFileByStudentId = new Map<string, DrivePhotoFileEntry>();
	const validImageFiles: { entry: DrivePhotoFileEntry; studentIdKey: string }[] = [];

	for (const file of driveFiles) {
		if (!isValidDriveFileId(file.id)) continue;
		if (file.mimeType && file.mimeType === 'application/vnd.google-apps.folder') continue;
		const studentIdKey = extractStudentIdFromPhotoFilename(file.name);
		if (!studentIdKey) continue;

		validImageFiles.push({ entry: file, studentIdKey });
		const existing = bestFileByStudentId.get(studentIdKey);
		if (!existing || compareDriveFileRecency(file, existing) < 0) {
			bestFileByStudentId.set(studentIdKey, file);
		}
	}

	const knownStudentIds = new Set(students.map((s) => s.schoolStudentId.trim()));
	const unmatchedFilenames = validImageFiles
		.filter(({ studentIdKey }) => !knownStudentIds.has(studentIdKey))
		.map(({ entry }) => entry.name)
		.sort((a, b) => a.localeCompare(b));

	const updates: StudentPhotoUpdate<TId>[] = [];
	let matchedCount = 0;
	let updatedCount = 0;
	let clearedCount = 0;

	for (const student of students) {
		const key = student.schoolStudentId.trim();
		const matchedFile = bestFileByStudentId.get(key);
		const nextFileId = matchedFile?.id ?? null;
		const currentFileId = student.photoDriveFileId ?? null;

		if (matchedFile) {
			matchedCount += 1;
		}

		if (nextFileId !== currentFileId) {
			updates.push({
				studentId: student._id,
				photoDriveFileId: nextFileId
			});
			if (nextFileId === null) {
				clearedCount += 1;
			} else {
				updatedCount += 1;
			}
		}
	}

	return {
		totalDriveImages: validImageFiles.length,
		matchedCount,
		updatedCount,
		clearedCount,
		unmatchedFilenames,
		updates
	};
}

/**
 * Resize a Drive v3 `thumbnailLink` (which typically ends in `=s220`) to a
 * compact avatar size suitable for seating-chart Edit cards.
 */
export function resizeDriveThumbnailLink(thumbnailLink: string, sizePx = 240): string {
	const clamped = Math.max(64, Math.min(512, Math.round(sizePx)));
	if (/=s\d+$/.test(thumbnailLink)) {
		return thumbnailLink.replace(/=s\d+$/, `=s${clamped}`);
	}
	return thumbnailLink;
}
