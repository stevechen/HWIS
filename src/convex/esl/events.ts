import { mutation, query, type MutationCtx } from '../_generated/server';
import { v } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import { requireEslAdmin, requireEslStaff } from '../auth';
import {
	EXAM_SEED_WEEKDAYS,
	expandExamDays,
	findEventExclusivityError,
	g9MockDates,
	isEslEventType,
	isNoteHiddenForEventType,
	isProtectedSeedEvent,
	validateEslEventWrite,
	type EslEventTarget,
	type EslEventType,
	type EslReminderKind
} from '../shared/esl_events';
import { migrateLegacyEslEvent, migrateToReminderEslEvent } from '../shared/esl_legacy_migrations';
import { ESL_PERIOD_NUMBERS } from '../shared/esl_timetable';
import { eslEventTargetValidator } from './_validators';

const typeValidator = v.union(
	v.literal('reminder'),
	v.literal('no_school'),
	v.literal('no_class'),
	v.literal('partial'),
	v.literal('exam'),
	v.literal('g9_mock')
);

const reminderKindValidator = v.union(
	v.literal('quiz'),
	v.literal('passport'),
	v.literal('recording'),
	v.literal('task'),
	v.literal('passport_check'),
	v.literal('workbook_check')
);

const targetValidator = eslEventTargetValidator;

/**
 * Refuse a write that would break the views' exclusivity or one-partial-per-date
 * invariant: no-school and exam days are exclusive (including against ranged
 * reminder endpoints; interior dates allow no-school but refuse exams), and at
 * most one partial may sit on any date.
 *
 * cost: 1 indexed take of the semester's events (tens of rows), checked in
 * memory through `findEventExclusivityError` so ranged endpoints are checked
 * symmetrically in both directions.
 */
export async function assertExclusive(
	ctx: MutationCtx,
	args: {
		semesterId: Doc<'esl_semesters'>['_id'];
		type: EslEventType;
		title?: string;
		target?: EslEventTarget;
		date: string;
		endDate?: string;
		/** The row being edited — its own dates never collide with itself. */
		excludeId?: Id<'esl_events'>;
	}
): Promise<void> {
	const existing = await ctx.db
		.query('esl_events')
		.withIndex('by_semester', (q) => q.eq('semesterId', args.semesterId))
		.collect();
	const others =
		args.excludeId === undefined
			? existing
			: existing.filter((event) => event._id !== args.excludeId);
	const error = findEventExclusivityError(
		{
			type: args.type,
			title: args.title ?? args.type,
			...(args.target === undefined ? {} : { target: args.target }),
			date: args.date,
			...(args.endDate === undefined ? {} : { endDate: args.endDate })
		},
		others
	);
	if (error !== null) throw new Error(error);
}

/**
 * The exam groups a semester already holds, keyed by `examGroup` with a
 * title fallback for rows written before the field existed. One group per
 * locked title is the invariant: the titles bound the groups at three, so a
 * fourth create necessarily duplicates — and refuses as either a duplicate
 * title or a fourth group, whichever the admin hit first.
 */
function examGroupsOf(
	events: readonly { type: string; title: string; date: string; examGroup?: string }[]
) {
	const groups = new Map<string, string[]>();
	for (const event of events) {
		if (event.type !== 'exam') continue;
		const key = event.examGroup ?? event.title;
		const dates = groups.get(key) ?? [];
		dates.push(event.date);
		groups.set(key, dates);
	}
	return groups;
}

/**
 * Refuse an exam write that would break the one-group-per-title invariant:
 * a title that already holds days, or a fourth group past the locked three.
 * `knownDates` names the existing days of a duplicated title so the refusal
 * points at what to move instead.
 */
function assertExamGroupAllowed(
	groups: Map<string, string[]>,
	title: string,
	knownDates: readonly string[]
): void {
	if (groups.size >= 3) {
		throw new Error(
			`This semester already holds three exam groups (${[...groups.keys()].join(', ')}). Move one of them instead of adding another.`
		);
	}
	if (groups.has(title)) {
		throw new Error(
			`${title} already has its days (${knownDates.join(', ')}). Move them instead — one group per exam.`
		);
	}
}

/**
 * Fan one exam start out to its teaching-day rows, each sharing the title
 * as its `examGroup`. Exams and their groups are locked together: the title
 * is the group key, so a duplicate title or a fourth group refuses before
 * anything is written, and every generated day runs the same exclusivity
 * an off landing on an exam day would hit from the other side.
 *
 * cost: 1 indexed take of the semester's events (tens of rows) + 1
 * exclusivity lookup per generated day + 1 insert per day.
 */
async function createExamGroup(
	ctx: MutationCtx,
	semesterId: Doc<'esl_semesters'>['_id'],
	args: { title: string; startDate: string; e2eTag?: string }
): Promise<Id<'esl_events'>[]> {
	const existing = await ctx.db
		.query('esl_events')
		.withIndex('by_semester', (q) => q.eq('semesterId', semesterId))
		.collect();

	const groups = examGroupsOf(existing);
	assertExamGroupAllowed(groups, args.title, groups.get(args.title) ?? []);

	const offDates = new Set(
		existing.filter((event) => event.type === 'no_school').map((event) => event.date)
	);
	const days = expandExamDays({
		startDate: args.startDate,
		dayCount: EXAM_SEED_WEEKDAYS[args.title] ?? 2,
		offDates
	});

	for (const date of days) {
		await assertExclusive(ctx, { semesterId, type: 'exam', date });
	}

	const ids: Id<'esl_events'>[] = [];
	for (const date of days) {
		ids.push(
			await ctx.db.insert('esl_events', {
				semesterId,
				type: 'exam',
				title: args.title,
				target: 'all',
				date,
				examGroup: args.title,
				...(args.e2eTag === undefined ? {} : { e2eTag: args.e2eTag })
			})
		);
	}
	return ids;
}

/**
 * Fan one G9 mock start out to its two consecutive single-date rows (#217):
 * the fixed two-day pair written as two dates rather than as a range,
 * because a mock is never exam-typed — it anchors no term boundary and
 * shares no `examGroup`. Not exclusive itself, so it still runs the same
 * guard every write runs and refuses against an off or an exam day.
 *
 * cost: 1 exclusivity lookup per day + 1 insert per day.
 */
async function createG9MockGroup(
	ctx: MutationCtx,
	semesterId: Doc<'esl_semesters'>['_id'],
	args: {
		title: string;
		target: EslEventTarget;
		startDate: string;
		classPeriods?: number[];
		e2eTag?: string;
	}
): Promise<Id<'esl_events'>[]> {
	const dates = g9MockDates(args.startDate);
	const rawPeriods = args.classPeriods ?? [];
	const classPeriods =
		rawPeriods.length === 0
			? undefined
			: ESL_PERIOD_NUMBERS.filter((period) => rawPeriods.includes(period));
	for (const date of dates) {
		await assertExclusive(ctx, { semesterId, type: 'g9_mock', date });
	}

	const ids: Id<'esl_events'>[] = [];
	for (const date of dates) {
		ids.push(
			await ctx.db.insert('esl_events', {
				semesterId,
				type: 'g9_mock',
				title: args.title,
				target: args.target,
				date,
				...(classPeriods === undefined ? {} : { classPeriods }),
				...(args.e2eTag === undefined ? {} : { e2eTag: args.e2eTag })
			})
		);
	}
	return ids;
}

/**
 * Create a typed event on a semester.
 *
 * Writes sit behind `requireEslAdmin`; reads are teacher-visible. Ranges live
 * on due-types only, partial bounds on partials and the first day only, one
 * partial per date, targets behind the per-type gate — each refused with the
 * admin-facing sentence from `describeEslEventError`.
 *
 * Exams and G9 mocks fan out: the date is the group's start, and the create
 * writes one row per day (2 for Exam 1/2, 3 for the Final, 2 consecutive
 * single dates for a mock), pushing past weekends and off days, every exam row
 * sharing the title as its `examGroup`. A duplicate title or a fourth group
 * refuses; an off landing on an exam day refuses through the same exclusivity
 * every other write runs.
 *
 * cost: field validation (no reads) + exclusivity lookups + 1 insert per
 * row (1 for every type but exam and g9_mock).
 */
export const create = mutation({
	args: {
		semesterId: v.id('esl_semesters'),
		type: typeValidator,
		reminderKind: v.optional(reminderKindValidator),
		isBanner: v.optional(v.boolean()),
		title: v.string(),
		target: v.optional(targetValidator),
		date: v.string(),
		endDate: v.optional(v.string()),
		note: v.optional(v.string()),
		classPeriods: v.optional(v.array(v.number())),
		provenance: v.optional(v.union(v.literal('holiday_api'), v.literal('admin_typed'))),
		unverified: v.optional(v.boolean()),
		e2eTag: v.optional(v.string())
	},
	handler: async (ctx, args) => {
		await requireEslAdmin(ctx);

		const semester = await ctx.db.get(args.semesterId);
		if (!semester) throw new Error('Semester not found');

		const { title, target } = validateEslEventWrite({
			type: args.type,
			title: args.title,
			target: args.target,
			date: args.date,
			endDate: args.endDate,
			...(args.classPeriods === undefined ? {} : { classPeriods: args.classPeriods }),
			...(args.reminderKind === undefined ? {} : { reminderKind: args.reminderKind }),
			...(args.isBanner === undefined ? {} : { isBanner: args.isBanner })
		});

		// Banner-only types carry no note (#211, #216) — a client-supplied note is
		// dropped, never stored. Task-kind reminders keep their optional note.
		const note = isNoteHiddenForEventType(args.type, args.reminderKind)
			? undefined
			: args.note?.trim();

		if (args.type === 'exam') {
			return await createExamGroup(ctx, args.semesterId, {
				title,
				startDate: args.date,
				...(args.e2eTag === undefined ? {} : { e2eTag: args.e2eTag })
			});
		}

		if (args.type === 'g9_mock') {
			return await createG9MockGroup(ctx, args.semesterId, {
				title,
				target,
				startDate: args.date,
				...(args.classPeriods === undefined ? {} : { classPeriods: args.classPeriods }),
				...(args.e2eTag === undefined ? {} : { e2eTag: args.e2eTag })
			});
		}

		await assertExclusive(ctx, {
			semesterId: args.semesterId,
			type: args.type,
			target,
			date: args.date,
			endDate: args.endDate
		});

		// A reminder is the only ranged type, and its window stays optional:
		// a due with one date reads `due` in the views while a window reads
		// `due window X–Y`. Every occupied date runs the exclusivity guard,
		// so a window can never straddle an exam or an off day (#217) — a
		// wizard that wants N school days past an exam builds the window with
		// `dueWindowDates` rather than hoping the write lands.
		return await ctx.db.insert('esl_events', {
			semesterId: args.semesterId,
			type: args.type,
			...(args.reminderKind === undefined ? {} : { reminderKind: args.reminderKind }),
			...(args.type === 'reminder' ? { isBanner: args.isBanner ?? true } : {}),
			title,
			target,
			date: args.date,
			...(args.endDate === undefined ? {} : { endDate: args.endDate }),
			...(note === undefined || note === '' ? {} : { note }),
			...(args.classPeriods === undefined ? {} : { classPeriods: args.classPeriods }),
			...(args.provenance === undefined ? {} : { provenance: args.provenance }),
			...(args.unverified === undefined ? {} : { unverified: args.unverified }),
			...(args.e2eTag === undefined ? {} : { e2eTag: args.e2eTag })
		});
	}
});

/**
 * One event by id. cost: 1 point read.
 */
export const get = query({
	args: { eventId: v.id('esl_events') },
	handler: async (ctx, args) => {
		await requireEslStaff(ctx);

		const event = await ctx.db.get(args.eventId);
		if (!event) throw new Error('Event not found');
		return event;
	}
});

/**
 * Edit an event in place — the seed rows stay fill-or-edit drafts, exams
 * included ("always editable"). Re-runs every guard `create` runs: field
 * validation, one-partial-per-date, and off/exam exclusivity over the merged
 * row (the row's own dates never collide with itself).
 *
 * Clearing: an empty `note` clears it; `clearEndDate` drops the range end;
 * `clearPeriods` drops a partial's picked periods, so the day teaches its
 * normal meetings again (#293).
 *
 * cost: 1 point read + exclusivity lookups over the new span + 1 patch.
 */
export const update = mutation({
	args: {
		eventId: v.id('esl_events'),
		type: v.optional(typeValidator),
		reminderKind: v.optional(reminderKindValidator),
		clearReminderKind: v.optional(v.boolean()),
		isBanner: v.optional(v.boolean()),
		title: v.optional(v.string()),
		target: v.optional(targetValidator),
		date: v.optional(v.string()),
		endDate: v.optional(v.string()),
		clearEndDate: v.optional(v.boolean()),
		note: v.optional(v.string()),
		classPeriods: v.optional(v.array(v.number())),
		clearPeriods: v.optional(v.boolean()),
		provenance: v.optional(v.union(v.literal('holiday_api'), v.literal('admin_typed'))),
		unverified: v.optional(v.boolean())
	},
	handler: async (ctx, args) => {
		await requireEslAdmin(ctx);

		const event = await ctx.db.get(args.eventId);
		if (!event) throw new Error('Event not found');

		const type = args.type ?? event.type;
		const reminderKind =
			args.clearReminderKind === true
				? undefined
				: ((args.reminderKind ?? event.reminderKind) as EslReminderKind | undefined);
		const isBanner = args.isBanner ?? event.isBanner;
		const date = args.date ?? event.date;
		const endDate = args.clearEndDate === true ? undefined : (args.endDate ?? event.endDate);
		// A row retyped off `partial`/`g9_mock` drops its stale period list
		// instead of keeping periods the new type no longer reads. A G9 mock
		// with all periods surviving (or an empty list) is stored as an
		// all-day mock, so the field is cleared.
		const rawClassPeriods =
			(type !== 'partial' && type !== 'g9_mock') || args.clearPeriods === true
				? undefined
				: (args.classPeriods ?? event.classPeriods);

		const { title, target } = validateEslEventWrite({
			type,
			title: args.title === undefined ? event.title : args.title,
			target: args.target ?? event.target,
			date,
			endDate,
			...(rawClassPeriods === undefined ? {} : { classPeriods: rawClassPeriods }),
			...(reminderKind === undefined ? {} : { reminderKind }),
			...(type === 'reminder' && isBanner !== undefined ? { isBanner } : {})
		});

		let classPeriods: number[] | undefined;
		if (type === 'g9_mock') {
			const periods = rawClassPeriods ?? [];
			classPeriods =
				periods.length === 0
					? undefined
					: ESL_PERIOD_NUMBERS.filter((period) => periods.includes(period));
		} else {
			classPeriods = rawClassPeriods;
		}

		await assertExclusive(ctx, {
			semesterId: event.semesterId,
			type,
			title,
			target,
			date,
			endDate,
			excludeId: args.eventId
		});

		// Exam rows carry their title as the group key, and the
		// one-group-per-title invariant holds across edits too: moving a day
		// onto an occupied title (or converting a row into a fourth group)
		// refuses, while leaving the type clears the key with it.
		let examGroup: string | undefined;
		if (type === 'exam') {
			const currentKey = event.type === 'exam' ? (event.examGroup ?? event.title) : null;
			if (title !== currentKey) {
				const siblings = await ctx.db
					.query('esl_events')
					.withIndex('by_semester', (q) => q.eq('semesterId', event.semesterId))
					.collect();
				const groups = examGroupsOf(siblings.filter((other) => other._id !== args.eventId));
				assertExamGroupAllowed(groups, title, groups.get(title) ?? []);
			}
			examGroup = title;
		}

		// Banner-only types carry no note (#211, #216): the incoming note is ignored
		// and a retarget onto a hidden type clears the stored note.
		// Task-kind reminders keep their optional note.
		const note = isNoteHiddenForEventType(type, reminderKind)
			? undefined
			: args.note === undefined
				? event.note
				: args.note.trim();

		await ctx.db.patch(args.eventId, {
			type,
			title,
			target,
			date,
			...(reminderKind === undefined ? { reminderKind: undefined } : { reminderKind }),
			...(type === 'reminder'
				? { isBanner: args.isBanner ?? event.isBanner ?? true }
				: { isBanner: undefined }),
			...(examGroup === undefined ? { examGroup: undefined } : { examGroup }),
			...(endDate === undefined ? { endDate: undefined } : { endDate }),
			...(note === undefined || note === '' ? { note: undefined } : { note }),
			...(classPeriods === undefined ? { classPeriods: undefined } : { classPeriods }),
			...(args.provenance === undefined ? {} : { provenance: args.provenance }),
			...(args.unverified === undefined ? {} : { unverified: args.unverified })
		});
	}
});

/**
 * Delete an event. Dues, checks, Sport's Day and every other
 * deletable seeded row go here — but exams and the graduation ceremony are
 * anchors the views derive from, so they are protected and the refusal names
 * the row.
 *
 * cost: 1 point read + 1 delete.
 */
export const remove = mutation({
	args: { eventId: v.id('esl_events') },
	handler: async (ctx, args) => {
		await requireEslAdmin(ctx);

		const event = await ctx.db.get(args.eventId);
		if (!event) throw new Error('Event not found');
		if (isProtectedSeedEvent(event)) {
			throw new Error(
				`${event.title} is protected against deletion — exams and the ceremony anchor the semester. Move it instead.`
			);
		}
		await ctx.db.delete(args.eventId);
	}
});

/**
 * A semester's events in date order, for the admin detail screen and the
 * teacher join core. cost: 1 indexed take of the semester's events (tens of
 * rows), not the table.
 */
export const listBySemester = query({
	args: { semesterId: v.id('esl_semesters') },
	handler: async (ctx, args) => {
		await requireEslStaff(ctx);

		const events = await ctx.db
			.query('esl_events')
			.withIndex('by_semester', (q) => q.eq('semesterId', args.semesterId))
			.collect();
		return events.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
	}
});

/**
 * One-time v3 migration (#210, #216): `homework_due` rows become `reminder`
 * kind=task, `task_due` becomes kind=task, `quiz`/`passport_due`/
 * `recording_due` their kinds, `off` becomes `no_school`, and every row's
 * legacy `label` becomes the explicit `title` (see `migrateLegacyEslEvent`
 * for the mapping).
 *
 * Admin-only and idempotent: re-running reports zero migrated rows.
 *
 * cost: 1 full take of `esl_events` (tens of rows per semester) + 1 patch
 * per row that still needs it.
 */
export const migrateToV3 = mutation({
	args: {},
	handler: async (ctx) => {
		await requireEslAdmin(ctx);

		const events = await ctx.db.query('esl_events').collect();
		let migrated = 0;
		const skipped: string[] = [];
		for (const event of events) {
			// Pre-v3 rows predate the `title` field, so read the legacy shape
			// through an unknown-narrowed view rather than the v3 document.
			const legacy = event as unknown as {
				type: string;
				title?: unknown;
				label?: unknown;
				note?: unknown;
				reminderKind?: unknown;
			};
			const hasTitle = typeof legacy.title === 'string' && legacy.title.trim() !== '';
			// Rows already on the current union need nothing: v3 single-date
			// types stamp no extra fields, reminders already carry their kind.
			if (hasTitle && isEslEventType(legacy.type)) {
				if (legacy.type !== 'reminder') continue;
				if (typeof legacy.reminderKind === 'string' && legacy.reminderKind.trim() !== '') {
					continue;
				}
			}
			const rawTitle =
				typeof legacy.title === 'string' && legacy.title.trim() !== ''
					? legacy.title.trim()
					: typeof legacy.label === 'string'
						? legacy.label.trim()
						: '';
			const rawNote = typeof legacy.note === 'string' ? legacy.note : undefined;
			const mapped = migrateLegacyEslEvent({
				type: legacy.type,
				label: rawTitle,
				...(rawNote === undefined ? {} : { note: rawNote })
			});
			if (mapped === null) {
				skipped.push(`${event._id} (unknown type ${legacy.type})`);
				continue;
			}
			// The skip needs a title to already exist: a title-less row
			// whose label already reads canonical (e.g. exam "Exam 1")
			// still needs its title stamped, or a re-tightened schema
			// keeps rejecting the deployment on restart.
			const mappedKind =
				mapped.type === 'reminder'
					? (mapped as { reminderKind: EslReminderKind }).reminderKind
					: undefined;
			const currentKind = typeof legacy.reminderKind === 'string' ? legacy.reminderKind : undefined;
			if (
				hasTitle &&
				legacy.type === mapped.type &&
				rawTitle === mapped.title &&
				(rawNote ?? undefined) === (mapped.note ?? undefined) &&
				currentKind === mappedKind
			) {
				continue;
			}
			await ctx.db.patch(event._id, {
				type: mapped.type,
				title: mapped.title,
				...(mapped.note === undefined ? { note: undefined } : { note: mapped.note }),
				...(mapped.type === 'reminder'
					? {
							reminderKind: (mapped as { reminderKind: EslReminderKind }).reminderKind,
							isBanner: true
						}
					: {})
			});
			migrated += 1;
		}
		return { total: events.length, migrated, skipped };
	}
});

/**
 * One-time reminder consolidation (#216): v3 `quiz` → `reminder`
 * kind=quiz, `passport_due` → kind=passport, `recording_due` →
 * kind=recording, `task` → kind=task (titles ride through, `isBanner`
 * stamps true).
 *
 * Admin-only and idempotent: re-running reports zero migrated rows.
 *
 * cost: 1 full take of `esl_events` + 1 patch per legacy due row.
 */
export const migrateToReminder = mutation({
	args: {},
	handler: async (ctx) => {
		await requireEslAdmin(ctx);

		const events = await ctx.db.query('esl_events').collect();
		let migrated = 0;
		const skipped: string[] = [];
		for (const event of events) {
			const legacy = event as unknown as {
				type: string;
				title?: unknown;
				note?: unknown;
			};
			const rawTitle = typeof legacy.title === 'string' ? legacy.title : '';
			const rawNote = typeof legacy.note === 'string' ? legacy.note : undefined;
			const mapped = migrateToReminderEslEvent({
				type: legacy.type,
				title: rawTitle,
				...(rawNote === undefined ? {} : { note: rawNote })
			});
			if (mapped === null) continue;
			await ctx.db.patch(event._id, {
				type: mapped.type,
				title: mapped.title,
				...(mapped.note === undefined ? { note: undefined } : { note: mapped.note }),
				reminderKind: mapped.reminderKind,
				isBanner: true
			});
			migrated += 1;
		}
		return { total: events.length, migrated, skipped };
	}
});
