import type { Id } from '$convex/_generated/dataModel';
import type { GradeScheme } from '$convex/shared/esl_classroom';
import type { EslClassType } from '$convex/shared/esl_cohorts';
import type { EslDay } from '$convex/shared/esl_timetable';
import type {
	ScheduledClassSlot,
	ViolationReasonItem,
	ViolationTrigger
} from '$convex/shared/esl_violations';
import type {
	WhiteSlipAssignmentCode,
	WhiteSlipReminderOption,
	WhiteSlipStatusCode
} from '$convex/shared/esl_white_slips';

export interface SlipStudentOption {
	_id: Id<'esl_students'>;
	chineseName: string;
	englishName?: string;
	schoolStudentId: string;
	homeroom: string | null;
	activeViolationCount: number;
}

export interface SlipClassOption {
	_id: Id<'esl_classes'>;
	name: string;
	semesterId: Id<'esl_semesters'> | null;
	thresholdM: number;
	thresholdW: number;
	demeritPointCap: number;
	teacherName: string;
	meetings: readonly { day: EslDay; period: number }[];
	scheduledSlots?: readonly ScheduledClassSlot[];
	students: readonly SlipStudentOption[];
}

export type PrintableViolationSlip =
	| {
			source: 'ledger';
			key: string;
			demeritId: Id<'esl_demerits'>;
			classId: Id<'esl_classes'>;
			className: string;
			studentId: Id<'esl_students'>;
			chineseName: string;
			englishName?: string;
			schoolStudentId: string;
			homeroom: string | null;
			teacherName: string;
			trigger: ViolationTrigger;
			reasons: readonly ViolationReasonItem[];
			consumedDates: readonly string[];
			incidentDate?: string;
			period?: number;
			note?: string;
			timesRecorded: number;
			pointCap: number;
			issuedAt: number;
	  }
	| {
			source: 'print_only';
			key: string;
			draftId: string;
			classId: string;
			className: string;
			studentId: string;
			chineseName: string;
			englishName?: string;
			schoolStudentId: string;
			homeroom: string | null;
			teacherName: string;
			reasons: readonly ViolationReasonItem[];
			incidentDate: string;
			period?: number;
			note?: string;
			timesRecorded: number;
			pointCap: number;
			createdAt: number;
	  };

export interface WhiteSlipStudentOption {
	_id: Id<'esl_students'>;
	chineseName: string;
	englishName?: string;
	schoolStudentId: string;
	homeroom: string | null;
}

export interface WhiteSlipGradeBlock {
	examAnchor: string;
	scheme: GradeScheme;
	scoresByStudent: Readonly<Record<string, Readonly<Record<string, number>>>>;
	updatedAt?: number;
}

export interface WhiteSlipClassOption {
	_id: Id<'esl_classes'>;
	name: string;
	type: EslClassType;
	grade: number;
	semesterId: Id<'esl_semesters'> | null;
	teacherName: string;
	meetings: readonly { day: EslDay; period: number }[];
	scheduledSlots?: readonly ScheduledClassSlot[];
	reminderOptions?: readonly WhiteSlipReminderOption[];
	gradeBlocks?: readonly WhiteSlipGradeBlock[];
	students: readonly WhiteSlipStudentOption[];
}

export interface PrintableWhiteSlip {
	slipId: Id<'esl_communication_slips'>;
	classId: Id<'esl_classes'>;
	className: string;
	classType: EslClassType;
	semesterId: Id<'esl_semesters'>;
	studentId: Id<'esl_students'>;
	chineseName: string;
	englishName?: string;
	schoolStudentId: string;
	homeroom: string | null;
	teacherName: string;
	assignmentCode: WhiteSlipAssignmentCode;
	assignmentEn: string;
	assignmentZh: string;
	statusCode: WhiteSlipStatusCode;
	assignedDate: string;
	dueDate: string;
	lateDate: string;
	printStatus: 'queued' | 'printed';
	printedAt?: number;
	createdAt: number;
	updatedAt: number;
}

export interface ExistingWhiteSlipRef {
	classId: Id<'esl_classes'>;
	studentId: Id<'esl_students'>;
	assignmentCode: WhiteSlipAssignmentCode;
	assignmentEn: string;
	dueDate: string;
}
