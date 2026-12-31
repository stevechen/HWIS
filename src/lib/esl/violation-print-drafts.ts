import type { ViolationReasonItem } from '$convex/shared/esl_violations';

export interface PrintOnlySlipDraft {
	id: string;
	classId: string;
	className: string;
	studentId: string;
	chineseName: string;
	englishName?: string;
	schoolStudentId: string;
	homeroom: string | null;
	teacherName: string;
	reasons: ViolationReasonItem[];
	incidentDate: string;
	period?: number;
	note?: string;
	timesRecorded: number;
	pointCap: number;
	createdAt: number;
}

export function printOnlyDraftsStorageKey(userId: string): string {
	return `esl:violation-print-only-drafts:v1:${userId}`;
}

export function loadPrintOnlyDrafts(userId: string): PrintOnlySlipDraft[] {
	if (typeof window === 'undefined' || !userId) return [];
	try {
		const raw = window.sessionStorage.getItem(printOnlyDraftsStorageKey(userId));
		if (!raw) return [];
		const parsed: unknown = JSON.parse(raw);
		if (!Array.isArray(parsed)) return [];
		return parsed.filter(
			(item): item is PrintOnlySlipDraft =>
				typeof item === 'object' &&
				item !== null &&
				typeof (item as PrintOnlySlipDraft).id === 'string' &&
				typeof (item as PrintOnlySlipDraft).studentId === 'string' &&
				Array.isArray((item as PrintOnlySlipDraft).reasons)
		);
	} catch {
		return [];
	}
}

export function savePrintOnlyDrafts(userId: string, drafts: readonly PrintOnlySlipDraft[]): void {
	if (typeof window === 'undefined' || !userId) return;
	try {
		if (drafts.length === 0) {
			window.sessionStorage.removeItem(printOnlyDraftsStorageKey(userId));
		} else {
			window.sessionStorage.setItem(printOnlyDraftsStorageKey(userId), JSON.stringify(drafts));
		}
	} catch {
		// Ignore storage access errors.
	}
}

export function appendPrintOnlyDrafts(
	userId: string,
	newDrafts: readonly PrintOnlySlipDraft[]
): PrintOnlySlipDraft[] {
	const merged = [...loadPrintOnlyDrafts(userId), ...newDrafts];
	savePrintOnlyDrafts(userId, merged);
	return merged;
}

export function clearPrintOnlyDrafts(userId: string): void {
	if (typeof window === 'undefined' || !userId) return;
	try {
		window.sessionStorage.removeItem(printOnlyDraftsStorageKey(userId));
	} catch {
		// Ignore storage access errors.
	}
}
