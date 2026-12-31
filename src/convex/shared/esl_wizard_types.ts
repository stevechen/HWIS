import type { Id } from '../_generated/dataModel';
import type { EslEventTarget } from './esl_events';

export type WizardSaveCustom = {
	id: string;
	type: 'meeting' | 'banner';
	date?: string;
	target?: EslEventTarget;
	subType?: 'partial' | 'no_class' | 'task';
	note?: string;
	startDate?: string;
	endDate?: string;
	classPeriods?: number[];
	bannerText?: string;
};

/** The TypeScript shape of `semesterPayloadArgs`, for the shared builders. */
export type WizardSavePayload = {
	year: string;
	term: 'S1' | 'S2';
	startDate: string;
	eslRoomLimit?: 'D' | 'E' | 'F' | 'G';
	eslCustomRooms?: string[];
	offDays: { date: string; name: string }[];
	exams: { label: 'Exam 1' | 'Exam 2' | 'Final'; dates: string[] }[];
	singles: {
		anniv: string | null;
		makeup: string | null;
		sports: string | null;
		grad: string | null;
		bbq: string | null;
	};
	sportsOn: boolean;
	extras: { name: string; startDate: string; endDate?: string }[];
	pairs: {
		mock1: string[] | null;
		mock2: string[] | null;
		mock3: string[] | null;
		g8FieldTrip?: string[] | null;
	};
	mockPeriods?: {
		mock1?: number[][];
		mock2?: number[][];
		mock3?: number[][];
	};
	ranges: Record<
		| 'q1'
		| 'q2'
		| 'q3'
		| 'q4'
		| 'q5'
		| 'q6'
		| 'pd1'
		| 'pd2'
		| 'pd3'
		| 'rd1'
		| 'rd2'
		| 'rd3'
		| 'pcheck'
		| 'wcheck',
		string[] | null
	>;
	customs: WizardSaveCustom[];
};

/** The change summary the edit wizard shows before confirming a save. */
export type ReconcileSummary = {
	added: number;
	changed: number;
	removed: number;
	startDateChanged: boolean;
	dryRun: boolean;
	addedEvents: { type: string; title: string; date: string }[];
	changedEvents: { eventId: Id<'esl_events'>; title: string; date: string }[];
	removedEvents: { eventId: Id<'esl_events'>; title: string; date: string }[];
};
