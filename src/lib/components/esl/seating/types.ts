import type { Id } from '$convex/_generated/dataModel';
import {
	extractStudentFirstName,
	type AvoidGroup,
	type NameSuffixEntry,
	type SeatPlacement,
	type SeatingLayout
} from '$convex/shared/esl_seating';

export type SeatingViewMode = 'classroom' | 'private' | 'edit' | 'student' | 'paper';

export type SeatingStudent = {
	_id: Id<'esl_students'>;
	englishName?: string;
	chineseName: string;
	schoolStudentId: string;
	chineseClass?: string;
	status: 'active' | 'disabled';
	photoDriveFileId?: string;
};

export function studentPhotoUrl(photoDriveFileId: string | undefined): string | null {
	if (!photoDriveFileId) return null;
	return `/api/esl/student-photo/${encodeURIComponent(photoDriveFileId)}`;
}

export type SeatingChartRecord = {
	_id: Id<'esl_seating_charts'>;
	classId: Id<'esl_classes'>;
	name: string;
	isActive: boolean;
	layout: SeatingLayout;
	seats: SeatPlacement<Id<'esl_students'>>[];
	createdAt: number;
	updatedAt: number;
};

export type SeatingAvoidGroup = AvoidGroup<Id<'esl_students'>>;
export type SeatingNameSuffix = NameSuffixEntry<Id<'esl_students'>>;

/**
 * Classroom display name: first name only (plus teacher-added suffix when first names collide).
 * Falls back to `chineseName` only if a student has no English name recorded yet.
 */
export function studentDisplayName(
	student: Pick<SeatingStudent, '_id' | 'englishName' | 'chineseName'>,
	labelByStudentId?: ReadonlyMap<Id<'esl_students'>, string>
): string {
	return labelByStudentId?.get(student._id) ?? extractStudentFirstName(student);
}
