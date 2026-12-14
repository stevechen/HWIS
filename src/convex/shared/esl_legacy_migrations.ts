/**
 * Quarantined one-off ESL data repair and event-migration planners.
 *
 * Retained only until the ESL branch merges to production cleanly, then
 * scheduled for removal.
 */

import {
	grade10BaseClass,
	grade10ClassName,
	isEslLevel,
	normalizeEslLevel,
	type EslLevel
} from './esl_cohorts';
import {
	ESL_EVENT_TITLES,
	ESL_EXAM_TITLES,
	ESL_REMINDER_TITLES,
	type EslEventType,
	type EslReminderKind
} from './esl_events';

/** Pre-v3 event types and where they land in the current union (#210, #216). */
const V3_TYPE_MIGRATION: Record<string, EslEventType> = {
	// A pre-v3 first-day row is a partial with its P1–P2 window (#293).
	start_school: 'partial',
	quiz: 'reminder',
	no_school: 'no_school',
	off: 'no_school',
	no_class: 'no_class',
	partial: 'partial',
	exam: 'exam',
	passport_due: 'reminder',
	recording_due: 'reminder',
	task: 'reminder',
	task_due: 'reminder',
	homework_due: 'reminder',
	g9_mock: 'g9_mock'
};

/** The v3 due-type behind each pre-reminder row (#216). */
const V3_REMINDER_KIND_MIGRATION: Record<string, EslReminderKind> = {
	quiz: 'quiz',
	passport_due: 'passport',
	recording_due: 'recording',
	task: 'task',
	task_due: 'task',
	homework_due: 'task'
};

/** Canonicalise a legacy exam title onto the locked set, case-insensitively. */
function canonicalExamTitle(raw: string): string | null {
	const found = ESL_EXAM_TITLES.find((locked) => locked.toLowerCase() === raw.trim().toLowerCase());
	return found ?? null;
}

/**
 * Map one pre-v3 event row onto the current model, or null when its type is
 * unknown. `homework_due`/`task_due` rows become `reminder` kind=task,
 * `quiz` becomes kind=quiz, `passport_due`/`recording_due` their kinds,
 * `off` becomes `no_school`; the legacy display text becomes the explicit
 * `title` — locked per type, with displaced text preserved in `note`
 * (quiz/task-kind reminders keep their free-text title).
 *
 * Pure so the migration mutation stays a thin applier and the mapping stays
 * unit-testable.
 */
export function migrateLegacyEslEvent(input: { type: string; label: string; note?: string }):
	| { type: EslEventType; title: string; note?: string }
	| {
			type: 'reminder';
			title: string;
			note?: string;
			reminderKind: EslReminderKind;
			isBanner: true;
	  }
	| null {
	const mappedType = V3_TYPE_MIGRATION[input.type];
	if (mappedType === undefined) return null;
	const rawLabel = input.label.trim();
	if (mappedType === 'reminder') {
		const kind = V3_REMINDER_KIND_MIGRATION[input.type] ?? ('task' as EslReminderKind);
		if (kind === 'quiz' || kind === 'task') {
			return {
				type: mappedType,
				title: rawLabel === '' ? ESL_REMINDER_TITLES[kind] : rawLabel,
				note: input.note,
				reminderKind: kind,
				isBanner: true as const
			};
		}
		const locked = ESL_REMINDER_TITLES[kind];
		if (rawLabel === locked || rawLabel === '')
			return {
				type: mappedType,
				title: locked,
				note: input.note,
				reminderKind: kind,
				isBanner: true as const
			};
		return {
			type: mappedType,
			title: locked,
			note: `${rawLabel}${input.note ? ` — ${input.note}` : ''}`,
			reminderKind: kind,
			isBanner: true as const
		};
	}
	if (mappedType === 'exam') {
		const canonical = canonicalExamTitle(rawLabel);
		if (canonical !== null) return { type: mappedType, title: canonical, note: input.note };
		return {
			type: mappedType,
			title: 'Exam 1',
			note: rawLabel === '' ? input.note : `${rawLabel}${input.note ? ` — ${input.note}` : ''}`
		};
	}
	const locked: string = ESL_EVENT_TITLES[mappedType];
	if (rawLabel === locked) return { type: mappedType, title: locked, note: input.note };
	return {
		type: mappedType,
		title: locked,
		note: rawLabel === '' ? input.note : `${rawLabel}${input.note ? ` — ${input.note}` : ''}`
	};
}

/**
 * Map one v3 due row (`quiz`/`passport_due`/`recording_due`/`task`) onto
 * the consolidated `reminder` model (#216), or null when its type is not a
 * legacy due-type. The legacy title rides through (free-text kinds keep
 * it; locked kinds keep theirs, blank falls back to the kind's title) and
 * `isBanner` stamps true.
 *
 * Pure so the `migrateToReminder` mutation stays a thin applier.
 */
export function migrateToReminderEslEvent(input: { type: string; title: string; note?: string }): {
	type: 'reminder';
	title: string;
	note?: string;
	reminderKind: EslReminderKind;
	isBanner: true;
} | null {
	const kind = V3_REMINDER_KIND_MIGRATION[input.type];
	if (kind === undefined) return null;
	const rawTitle = input.title.trim();
	if (kind === 'quiz' || kind === 'task') {
		return {
			type: 'reminder',
			title: rawTitle === '' ? ESL_REMINDER_TITLES[kind] : rawTitle,
			note: input.note,
			reminderKind: kind,
			isBanner: true as const
		};
	}
	const locked = ESL_REMINDER_TITLES[kind];
	return {
		type: 'reminder',
		title: locked,
		note:
			rawTitle === '' || rawTitle === locked
				? input.note
				: `${rawTitle}${input.note ? ` — ${input.note}` : ''}`,
		reminderKind: kind,
		isBanner: true as const
	};
}

/**
 * A cohort row carrying a level written before the official level names were
 * adopted, when the vocabulary was `Pre-Ele`/`Ele`/`Int`/`Adv`.
 */
export type LegacyLevelCohortRow = {
	_id: string;
	level?: string;
};

/** The writes that move a cohort's level onto the official name. */
export type LegacyLevelRepair = {
	cohorts: { id: string; level: EslLevel }[];
};

/**
 * Plan the rewrite of cohort levels stored under the old short vocabulary.
 *
 * Levels were originally stored as `Pre-Ele`/`Ele`/`Basic`/`Int`/`Adv`. The
 * department's official names are now the stored vocabulary, so a cohort still
 * on a short code would be excluded from level-filtered reads and would sort
 * last under `compareEslCohorts`, because neither function knows the short form.
 *
 * A level that resolves to an official name is rewritten to it; a level that
 * resolves to nothing is left untouched and reported by the caller, since
 * guessing a level would silently misfile a roster. Idempotent: a cohort
 * already on an official name plans no write.
 *
 * Pure so the plan is testable without a database and the mutation stays a
 * thin applier, matching `planLegacyGrade10Repair`.
 */
export function planLegacyLevelRepair(cohorts: readonly LegacyLevelCohortRow[]): LegacyLevelRepair {
	const patches: LegacyLevelRepair['cohorts'] = [];
	for (const cohort of cohorts) {
		if (cohort.level === undefined) continue;
		if (isEslLevel(cohort.level)) continue;
		const normalized = normalizeEslLevel(cohort.level);
		if (normalized === null) continue;
		patches.push({ id: cohort._id, level: normalized });
	}
	return { cohorts: patches };
}

/**
 * A class row as read for repair, tolerating the pre-correction `type`. */
export type LegacyClassRow = {
	_id: string;
	cohortId: string;
	type: string;
	name: string;
};

/** A cohort row as read for repair, tolerating a level on grade 10. */
export type LegacyCohortRow = {
	_id: string;
	grade: number;
	classNumber: string;
	level?: string;
};

/** The writes that put the pre-correction rows into the current model. */
export type LegacyGrade10Repair = {
	cohorts: { id: string; level: undefined; classNumber: string }[];
	classes: { id: string; type: 'H10A'; name: string }[];
};

/**
 * Plan the repair for rows written before the grade 10 model was corrected.
 *
 * The old model had one `H10` class type and a level on every cohort. Grade 10
 * is not levelled and is taught by two sections, so a legacy `H10` class becomes
 * the cohort's `A` section — renamed to the `H1nnA` form — and the cohort drops
 * its level. The matching `B` section has to be created by hand.
 *
 * Pure so the plan is testable without a database, and so the mutation stays a
 * thin applier. Idempotent: rows already in the new shape plan no writes.
 */
export function planLegacyGrade10Repair(
	cohorts: readonly LegacyCohortRow[],
	classes: readonly LegacyClassRow[]
): LegacyGrade10Repair {
	const cohortPatches: LegacyGrade10Repair['cohorts'] = [];
	for (const cohort of cohorts) {
		if (cohort.grade !== 10) continue;
		// The level is meaningless for grade 10, so drop it. `classNumber` is
		// normalised to the zero-padded base class the current code expects.
		if (cohort.level !== undefined) {
			cohortPatches.push({
				id: cohort._id,
				level: undefined,
				classNumber: grade10BaseClass(cohort.classNumber)
			});
		}
	}

	const classPatches: LegacyGrade10Repair['classes'] = [];
	for (const row of classes) {
		if (row.type !== 'H10') continue;
		const cohort = cohorts.find((c) => c._id === row.cohortId);
		classPatches.push({
			id: row._id,
			type: 'H10A',
			name: cohort ? grade10ClassName(grade10BaseClass(cohort.classNumber), 'H10A') : row.name
		});
	}

	return { cohorts: cohortPatches, classes: classPatches };
}

/**
 * Sort key for cohorts: grade, then level difficulty, then class number.
 *
 * Grade 10 has no level, so its cohorts sort by class number alone — the codes
 * are zero-padded, so comparing them keeps H101 before H102.
 */
