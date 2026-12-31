import { defineSchema, defineTable } from 'convex/server';
import { v } from 'convex/values';
import { departmentValidator } from './shared/departments';
import {
	gameConfigValidator,
	gameGradeValidator,
	gameQuestionKindValidator,
	gameStateValidator,
	gameTemplateIdValidator,
	gameTrackValidator,
	gameVisibilityValidator
} from './games/_validators';

export default defineSchema({
	users: defineTable({
		authId: v.optional(v.string()),
		name: v.optional(v.string()),
		role: v.optional(
			v.union(v.literal('super'), v.literal('admin'), v.literal('teacher'), v.literal('student'))
		),
		status: v.optional(v.union(v.literal('pending'), v.literal('active'))),
		/**
		 * Per-department staff assignment. Absent on legacy rows, which fall back
		 * to `{ international: role }` through `resolveDepartmentRoles`. Super
		 * users keep universal access whatever this field holds.
		 */
		departmentRoles: v.optional(
			v.object({
				international: v.optional(v.union(v.literal('admin'), v.literal('teacher'))),
				esl: v.optional(v.union(v.literal('admin'), v.literal('teacher')))
			})
		),
		/** Registration timestamp (ms) — set once when the profile is created. */
		createdAt: v.optional(v.number()),
		/** Set when an active user's access is removed (status -> 'pending'); cleared on restore. */
		deactivatedAt: v.optional(v.number()),
		e2eTag: v.optional(v.string())
	})
		.index('by_authId', ['authId'])
		.index('by_e2eTag', ['e2eTag']),

	sessions: defineTable({
		userId: v.id('users'),
		token: v.string(),
		expiresAt: v.number(),
		ipAddress: v.optional(v.string()),
		userAgent: v.optional(v.string()),
		createdAt: v.number(),
		updatedAt: v.number()
	}).index('token', ['token']),
	/**
	 * Heartbeat written by a successful Drive backup, read by the freshness
	 * watchdog and the admin banner.
	 *
	 * The watchdog deliberately reads this table rather than listing the Drive
	 * folder. A check that needed the Drive credential would fail for the same
	 * reason the backup failed — an expired refresh token — and could not tell
	 * "the archive is stale" from "I cannot see anything". Reading our own table
	 * keeps detection working exactly when Drive is what is broken.
	 *
	 * Rows are appended, not upserted, so the table doubles as a record of which
	 * nights actually succeeded. They are small and there is one per night, so
	 * no pruning is scheduled; revisit if the deployment ever needs to retain
	 * this table through a long-lived restore drill.
	 */
	backupHeartbeats: defineTable({
		completedAt: v.number(),
		filename: v.string(),
		environment: v.string(),
		/**
		 * Which department's archive this heartbeat proves. Absent on rows
		 * written before the HWIS/ESL split; those read as `international`.
		 * Each nightly cron writes its own row, so the watchdog can judge both
		 * archives independently.
		 */
		department: v.optional(departmentValidator),
		fileId: v.optional(v.string())
	})
		.index('by_completedAt', ['completedAt'])
		.index('by_environment', ['environment'])
		.index('by_department_completedAt', ['department', 'completedAt']),

	accounts: defineTable({
		userId: v.id('users'),
		accountId: v.string(),
		providerId: v.string(),
		accessToken: v.optional(v.string()),
		refreshToken: v.optional(v.string()),
		idToken: v.optional(v.string()),
		expiresAt: v.optional(v.number()),
		password: v.optional(v.string()),
		createdAt: v.number(),
		updatedAt: v.number()
	}).index('provider_account', ['providerId', 'accountId']),

	verifications: defineTable({
		identifier: v.string(),
		value: v.string(),
		expiresAt: v.number(),
		createdAt: v.number()
	}),

	classes: defineTable({
		grade: v.number(),
		class: v.string(),
		homeroomTeacherId: v.optional(v.id('users')),
		e2eTag: v.optional(v.string())
	})
		.index('by_grade_class', ['grade', 'class'])
		.index('by_teacher', ['homeroomTeacherId'])
		.index('by_e2eTag', ['e2eTag']),

	students: defineTable({
		englishName: v.string(),
		chineseName: v.string(),
		studentId: v.string(),
		classId: v.id('classes'),
		status: v.union(v.literal('Enrolled'), v.literal('Not Enrolled')),
		note: v.optional(v.string()),
		e2eTag: v.optional(v.string()),
		house: v.optional(
			v.union(v.literal('Heracles'), v.literal('Wukong'), v.literal('Ixbalam'), v.literal('Setna'))
		)
	})
		.index('by_studentId', ['studentId'])
		.index('by_classId', ['classId'])
		.index('by_status', ['status'])
		.index('by_e2eTag', ['e2eTag'])
		.index('by_house', ['house'])
		.index('by_status_classId', ['status', 'classId'])
		.index('by_status_house', ['status', 'house']),

	audit_logs: defineTable({
		action: v.string(),
		performerId: v.id('users'),
		targetTable: v.string(),
		targetId: v.string(),
		oldValue: v.optional(v.any()),
		newValue: v.optional(v.any()),
		timestamp: v.number(),
		e2eTag: v.optional(v.string())
	})
		.index('by_timestamp', ['timestamp'])
		.index('by_performerId', ['performerId'])
		.index('by_target', ['targetTable', 'targetId'])
		.index('by_e2eTag', ['e2eTag']),

	point_categories: defineTable({
		name: v.string(),
		meritCriteria: v.optional(v.array(v.string())),
		demeritCriteria: v.optional(v.array(v.string())),
		casAlignment: v.optional(
			v.array(v.union(v.literal('Creativity'), v.literal('Activity'), v.literal('Service')))
		),
		e2eTag: v.optional(v.string())
	}).index('by_e2eTag', ['e2eTag']),

	evaluations: defineTable({
		studentId: v.id('students'),
		teacherId: v.id('users'),
		value: v.number(),
		categoryId: v.id('point_categories'),
		details: v.string(),
		timestamp: v.number(),
		semesterId: v.string(),
		// Groups evaluations awarded together in one call. Rows created before
		// this column existed fall back to a derived key on the client.
		batchId: v.optional(v.string()),
		e2eTag: v.optional(v.string())
	})
		.index('by_studentId', ['studentId'])
		.index('by_studentId_teacherId', ['studentId', 'teacherId'])
		.index('by_teacherId', ['teacherId'])
		.index('by_timestamp', ['timestamp'])
		.index('by_categoryId', ['categoryId'])
		.index('by_e2eTag', ['e2eTag']),

	backups: defineTable({
		name: v.optional(v.string()),
		filename: v.string(),
		creatorId: v.optional(v.id('users')),
		creatorName: v.optional(v.string()),
		creatorRole: v.optional(
			v.union(v.literal('super'), v.literal('admin'), v.literal('teacher'), v.literal('student'))
		),
		source: v.optional(
			v.union(
				v.literal('manual'),
				v.literal('system_migration'),
				v.literal('system_safety'),
				v.literal('system_cron')
			)
		),
		data: v.optional(v.any()),
		chunkCount: v.optional(v.number()),
		studentsCount: v.optional(v.number()),
		/**
		 * Which department this snapshot belongs to. Absent on rows written
		 * before the HWIS/ESL split; those read as `international`.
		 */
		department: v.optional(departmentValidator),
		createdAt: v.number(),
		e2eTag: v.optional(v.string())
	})
		.index('by_createdAt', ['createdAt'])
		.index('by_creatorId', ['creatorId'])
		.index('by_department_createdAt', ['department', 'createdAt'])
		.index('by_e2eTag', ['e2eTag']),

	backup_chunks: defineTable({
		backupId: v.id('backups'),
		chunkIndex: v.number(),
		data: v.string()
	})
		.index('by_backupId', ['backupId'])
		.index('by_backupId_chunkIndex', ['backupId', 'chunkIndex']),

	settings: defineTable({
		key: v.string(),
		value: v.string(),
		updatedAt: v.number(),
		updatedBy: v.optional(v.id('users'))
	}).index('by_key', ['key']),

	/**
	 * Admin-only board preview screenshots. Deliberately a separate table from
	 * `settings`: the live TV boards subscribe to `settings['leaderboard.<board>']`
	 * for their enabled/theme flags, so base64 screenshots must never live in that
	 * row — reading them on every board load (and on every capture write) burned
	 * most of the free-tier database I/O budget. See ADR-0019.
	 */
	leaderboard_thumbnails: defineTable({
		board: v.union(v.literal('houses'), v.literal('classes')),
		theme: v.union(
			v.literal('default'),
			v.literal('thanksgiving-1'),
			v.literal('thanksgiving-2'),
			v.literal('christmas'),
			v.literal('cny'),
			v.literal('halloween')
		),
		url: v.string(),
		updatedAt: v.number()
	})
		.index('by_board_theme', ['board', 'theme'])
		.index('by_board', ['board']),

	/**
	 * Precomputed leaderboard stats, refreshed by cron (ADR-0020). The public
	 * boards used to call fetchHouseStats/fetchClassStats on every page load,
	 * which full-scanned `evaluations` each time and burned the free-tier
	 * database I/O budget. Boards now subscribe to the precomputed snapshot
	 * instead; the cron recomputes only when evaluations actually changed.
	 */
	leaderboard_snapshots: defineTable({
		board: v.union(v.literal('houses'), v.literal('classes')),
		stats: v.string(), // JSON payload mirroring the live fetch*Stats return shape
		generatedAt: v.number(),
		watermark: v.number() // legacy timestamp (set to generatedAt under incremental rollups)
	}).index('by_board', ['board']),

	/**
	 * Per-student incremental point totals feeding `board_snapshots:refreshAll`
	 * (ADR-0020 amendment). Maintained by O(1) deltas on evaluation writes and
	 * reconciled weekly via chunked pagination. `pointsByCategory` is keyed by
	 * `point_categories` ID string so category renames need no rollup rewrites.
	 */
	student_point_totals: defineTable({
		studentId: v.id('students'),
		totalPoints: v.number(),
		pointsByCategory: v.record(v.string(), v.number()),
		updatedAt: v.number()
	}).index('by_studentId', ['studentId']),

	/**
	 * Singleton coordination state for `leaderboard_snapshots` coalescing and
	 * chunked backfill/reconciliation.
	 */
	board_snapshot_state: defineTable({
		key: v.literal('default'),
		status: v.union(v.literal('uninitialized'), v.literal('backfilling'), v.literal('ready')),
		refreshScheduled: v.boolean(),
		dirty: v.boolean(),
		backfillGeneration: v.number(),
		backfillStartedAt: v.number(),
		lastEvalWriteAt: v.number(),
		backfillRetries: v.number(),
		lastRefreshedAt: v.number()
	}).index('by_key', ['key']),

	/**
	 * Materialized weekly report counts (ADR-0022). One row per evaluation week
	 * so the admin list reads a handful of small documents instead of scanning
	 * every evaluation in the window. `weekStart` is Monday 00:00 Asia/Taipei,
	 * the same value the list has always exposed as `fridayDate`.
	 *
	 * A row exists for every week in the materialized span, including weeks with
	 * zero evaluations, so "row missing" keeps meaning "not computed yet" and
	 * the read path can fall back to a bounded live count.
	 */
	weekly_report_weeks: defineTable({
		weekStart: v.number(),
		studentCount: v.number(),
		generatedAt: v.number()
	}).index('by_weekStart', ['weekStart']),

	house_events: defineTable({
		title: v.string(),
		startDate: v.number(),
		endDate: v.number(),
		housePoints: v.optional(
			v.object({
				Heracles: v.optional(v.number()),
				Wukong: v.optional(v.number()),
				Ixbalam: v.optional(v.number()),
				Setna: v.optional(v.number())
			})
		),
		e2eTag: v.optional(v.string())
	})
		.index('by_startDate', ['startDate'])
		.index('by_e2eTag', ['e2eTag']),

	// ---------------------------------------------------------------------
	// ESL department (bounded context, isolated from International)
	// ---------------------------------------------------------------------
	// ESL students have no houses, no CAS tags and no point evaluations, so
	// they live in their own tables rather than in the International
	// `students`/`classes`/`evaluations` graph (ADR-0012).

	/**
	 * A student cohort: the group of ESL students who move through the
	 * programme together. Cohorts own the roster (`esl_students`) and the
	 * classes that teach them (`esl_classes`).
	 *
	 * A cohort is shared by two classes that draw the same roster: G7/G8 by
	 * their CLIL and Comm classes, G10 by the A and B sections of one base
	 * class (H101 → H101A, H101B). G9 is taught by a single class. Sharing is
	 * what `esl/classes.getRoster` relies on.
	 *
	 * Levelled grades identify a cohort by level + number; grade 10 is not
	 * levelled and identifies it by base-class number alone, so its `level`
	 * is absent.
	 */
	esl_cohorts: defineTable({
		/** School year in `YYYY-YYYY` form, e.g. `2025-2026`. */
		year: v.string(),
		/** Grade the cohort belongs to (7-10). */
		grade: v.number(),
		/**
		 * Ability level within the grade. Absent for grade 10, which is not
		 * levelled — its cohorts are the base classes H101…H110, split into
		 * A/B sections rather than ability bands.
		 */
		level: v.optional(v.string()),
		/**
		 * Cohort number within its grade: `1`/`2` for the levelled grades, and a
		 * base-class number for grade 10 — however many the school runs that
		 * year, so this is not a fixed set. Stored zero-padded for grade 10 so
		 * that lexical comparison orders it numerically.
		 */
		classNumber: v.string(),
		/**
		 * Set only by end-to-end runs, so a test's cohorts can be removed
		 * afterwards on the same tag pattern the other tables use. Absent in
		 * every real import.
		 */
		e2eTag: v.optional(v.string()),

		/** `archived` cohorts are read-only history; only `active` accepts new students. */
		status: v.union(v.literal('active'), v.literal('archived')),
		createdAt: v.number()
	})
		.index('by_year', ['year'])
		.index('by_year_grade', ['year', 'grade'])
		.index('by_status', ['status'])
		.index('by_year_grade_level_classNumber', ['year', 'grade', 'level', 'classNumber'])
		.index('by_e2eTag', ['e2eTag']),

	/**
	 * A class that teaches a cohort. G7/G8 cohorts are shared by their `CLIL`
	 * and `Comm` classes and G10 cohorts by their `H10A`/`H10B` sections — both
	 * halves point at the same cohort, so they share one roster. A `G9` cohort
	 * is taught by a single class.
	 */
	esl_classes: defineTable({
		cohortId: v.id('esl_cohorts'),
		type: v.union(
			v.literal('CLIL'),
			v.literal('Comm'),
			v.literal('G9'),
			v.literal('H10A'),
			v.literal('H10B')
		),
		name: v.string(),
		teacherId: v.optional(v.id('users')),
		/**
		 * The department room this class meets in, for all of its days.
		 *
		 * One room per class rather than one per meeting: ADR-0027 considered and
		 * rejected a class that moves rooms mid-week, so if that ever changes this
		 * field moves onto `esl_class_meetings` and the ADR is amended.
		 *
		 * Optional because a room is genuinely undecidable until the year's
		 * timetable exists — `cohorts.create` writes no room, so a freshly
		 * imported year starts unscheduled and unroomed.
		 */
		room: v.optional(v.string()),
		/** `archived` classes are kept for history but hidden from active lists. */
		status: v.union(v.literal('active'), v.literal('archived')),
		createdAt: v.number()
	})
		.index('by_cohortId', ['cohortId'])
		.index('by_teacherId', ['teacherId']),

	/**
	 * One weekly meeting of an ESL class: the day and period it meets.
	 *
	 * Meetings are rows rather than an array on the class because conflict
	 * detection needs them indexed, and a meeting is a genuine fact with its own
	 * identity — it is what a clash is *about* (ADR-0027). Convex cannot index
	 * into an array, so an inline array would full-scan in the teacher-timetable
	 * query on every subscription push.
	 *
	 * Three rows per G7/G8 `CLIL` class and two per everything else, across a few
	 * hundred classes a year, so the table is small.
	 */
	esl_class_meetings: defineTable({
		classId: v.id('esl_classes'),
		/**
		 * The class's school year, e.g. `2025-2026`.
		 *
		 * Stored rather than derived — ADR-0027's one named exception. A meeting's
		 * year is two joins away (meeting → class → cohort → year), and the
		 * conflict check needs every meeting in a year indexed by
		 * `(year, day, period)`, which an index without a stored year cannot
		 * serve. It cannot drift: a meeting's class is never repointed, and
		 * `advanceGrade` creates new rows rather than moving existing ones.
		 */
		year: v.string(),
		/** Monday to Friday. A day carries at most one ESL period. */
		day: v.union(
			v.literal('Monday'),
			v.literal('Tuesday'),
			v.literal('Wednesday'),
			v.literal('Thursday'),
			v.literal('Friday')
		),
		/** Period number, 1–8, against the school's bell schedule. */
		period: v.number(),
		/**
		 * Copied from the class's cohort at write time, so end-to-end teardown is
		 * one indexed read rather than a per-meeting hop through class and cohort.
		 * Absent in every real write. Cannot drift, for the same reason `year`
		 * cannot: a meeting's class is never repointed.
		 */
		e2eTag: v.optional(v.string())
	})
		.index('by_classId', ['classId'])
		.index('by_year_day_period', ['year', 'day', 'period'])
		.index('by_e2eTag', ['e2eTag']),

	/**
	 * A `(day, period)` a teacher cannot teach.
	 *
	 * **Blocked slots, not available ones.** Availability is the default, so a
	 * teacher with no rows is available everywhere — which is the correct state for
	 * every teacher until someone says otherwise, and cannot be wrong by omission.
	 * The alternative would need a row per teacher per slot (35 a year), where a
	 * missing row would silently mean "unavailable".
	 *
	 * Per year, because availability follows a timetable: next year's part-time load
	 * is not this year's.
	 *
	 * No class on the row. Availability is a property of the *person*, so it holds
	 * whether or not any class is assigned to them yet — which is what lets the
	 * scheduler refuse a slot before a timetable exists.
	 */
	esl_teacher_availability: defineTable({
		teacherId: v.id('users'),
		/** The school year the block applies to, e.g. `2025-2026`. */
		year: v.string(),
		/** Monday to Friday, as on a meeting. */
		day: v.union(
			v.literal('Monday'),
			v.literal('Tuesday'),
			v.literal('Wednesday'),
			v.literal('Thursday'),
			v.literal('Friday')
		),
		/** Period number, 1–8, against the school's bell schedule. */
		period: v.number(),
		/**
		 * Optional free text, so an admin can say *why* — "lunch duty", "part-time".
		 * The rule does not read it; it is for the human reading the picker.
		 */
		note: v.optional(v.string()),
		/**
		 * Copied from the same tag scheme as every other ESL table, so end-to-end
		 * teardown stays one indexed read.
		 */
		e2eTag: v.optional(v.string())
	})
		.index('by_teacher_year', ['teacherId', 'year'])
		.index('by_year', ['year'])
		.index('by_e2eTag', ['e2eTag']),

	/**
	 * A semester term: S1 or S2 of a school year.
	 *
	 * Explicit startDate only — the end is derived at read time as the max
	 * date of exam-type events (null until the first final is entered, when
	 * views clamp to startDate..today). Pass dates as YYYY-MM-DD strings;
	 * never take wall-clock reads in queries (pre-existing schoolYearOf
	 * local-vs-Taipei drift is out of scope and must not widen).
	 */
	esl_semesters: defineTable({
		/** School year in `YYYY-YYYY` form, e.g. `2025-2026`. */
		year: v.string(),
		/** Which half of the year. */
		term: v.union(v.literal('S1'), v.literal('S2')),
		/** First day of the term, `YYYY-MM-DD`. */
		startDate: v.string(),
		/** S1 room range for the school year. S2 reads the S1 record. */
		eslRoomLimit: v.optional(
			v.union(v.literal('D'), v.literal('E'), v.literal('F'), v.literal('G'))
		),
		/** Additional named rooms shared by both semesters in this school year. */
		eslCustomRooms: v.optional(v.array(v.string())),
		/**
		 * Set only by end-to-end runs, so a test's semesters can be removed
		 * afterwards on the same tag pattern the other tables use. Absent in
		 * every real write.
		 */
		e2eTag: v.optional(v.string())
	})
		.index('by_year_term', ['year', 'term'])
		.index('by_e2eTag', ['e2eTag']),

	/**
	 * A typed school event inside a semester: no-school vs no-class vs
	 * partial vs exam vs dues, each with the schedule effect the teacher
	 * views assume. Every row carries an explicit `title` (chip/banner text)
	 * plus a separate `note` (detail line) — never derived from each other.
	 */
	esl_events: defineTable({
		semesterId: v.id('esl_semesters'),
		type: v.union(
			v.literal('reminder'),
			v.literal('no_school'),
			v.literal('no_class'),
			v.literal('partial'),
			v.literal('exam'),
			v.literal('g9_mock')
		),
		/**
		 * What a `reminder` row reminds about (#216): quiz/passport/
		 * recording/task/passport_check/workbook_check. Absent on every
		 * non-reminder row.
		 */
		reminderKind: v.optional(
			v.union(
				v.literal('quiz'),
				v.literal('passport'),
				v.literal('recording'),
				v.literal('task'),
				v.literal('passport_check'),
				v.literal('workbook_check')
			)
		),
		/**
		 * Week-banner flag (#216): true on reminders (the views render them
		 * as week banners). Absent on every non-reminder row.
		 */
		isBanner: v.optional(v.boolean()),
		/** Explicit chip/banner title: locked per type, free text on quiz/task-kind reminders. */
		title: v.string(),
		/**
		 * Which classes this event affects. `all` reaches every teacher;
		 * `G7`/`G8` reach that grade's classes, `H1` the grade 10 classes
		 * (which have no target of their own and otherwise see `all`
		 * events only). `CLIL` and `Comm` name the *lessons*, not a class
		 * type: `Comm` reaches a G7/G8 cohort's `Comm` class and a G9
		 * cohort's single `G9` class, both being communication lessons
		 * (ADR-0030). Per-type gating (#212, #216) locks most types to one
		 * target; only Partial and task-kind reminders take a picked value.
		 */
		target: v.union(
			v.literal('all'),
			v.literal('Junior'),
			v.literal('CLIL'),
			v.literal('Comm'),
			v.literal('G7'),
			v.literal('G8'),
			v.literal('G9'),
			v.literal('H1')
		),
		/** The date (`YYYY-MM-DD`), or the range start for reminders. */
		date: v.string(),
		/**
		 * The exam group this day belongs to (#212): every day of one exam
		 * create shares its title (`Exam 1`, `Exam 2`, `Final Exam`), so a
		 * multi-day exam is N rows with one group. Absent on every
		 * non-exam row — and on exam rows written before the field existed,
		 * which read back through their title.
		 */
		examGroup: v.optional(v.string()),
		/**
		 * Inclusive range end, reminders only. Absent on every single-date type.
		 */
		endDate: v.optional(v.string()),
		/** Free-form note, e.g. BBQ logistics or collection reminders. */
		note: v.optional(v.string()),
		/**
		 * Periods that still have class on a `partial` day (#293) and on a
		 * `g9_mock` day: a first day schooled from P3 carries `[3…8]`, a BBQ
		 * ending at P4 `[1…4]`, and a G9 mock day teaches only the periods
		 * listed (the rest are mocked). Absent or empty means the whole day:
		 * partial teaches its normal meetings while a G9 mock covers all
		 * periods. Each number validated 1–8.
		 */
		classPeriods: v.optional(v.array(v.number())),
		/**
		 * Lunar provenance: how a seeded Moon Festival / Dragon Boat date was
		 * resolved (`holiday_api` vs `admin_typed`), and whether the
		 * admin-typed fallback is still unverified.
		 */
		provenance: v.optional(v.union(v.literal('holiday_api'), v.literal('admin_typed'))),
		unverified: v.optional(v.boolean()),
		/**
		 * Set only by end-to-end runs, on the same tag pattern as every other
		 * ESL table, so teardown stays one indexed read.
		 */
		e2eTag: v.optional(v.string())
	})
		.index('by_semester', ['semesterId'])
		.index('by_semester_date', ['semesterId', 'date'])
		.index('by_e2eTag', ['e2eTag']),

	/**
	 * A teacher's private per-meeting note, keyed by class and date: free
	 * text for progress/prep/history, last-write-wins, no history, no edit
	 * cutoff. The read gate is strictly the assigned teacher — no staff, no
	 * admin, no covering teacher, no override path — so the gate lives in
	 * `esl/notes` (assigned-teacher match), not in `requireEslStaff`.
	 *
	 * Surfaces on the calendar only, never the list. Pass dates as
	 * `YYYY-MM-DD` strings, like every other ESL table.
	 */
	teacher_notes: defineTable({
		/** The class the note belongs to. */
		classId: v.id('esl_classes'),
		/** The meeting date (`YYYY-MM-DD`) the note is about. */
		date: v.string(),
		/** The owning teacher: the class's assigned teacher at write time. */
		teacherId: v.id('users'),
		/** The note text. */
		text: v.string(),
		/** Wall-clock millis of the last write. */
		updatedAt: v.number(),
		/** Who last wrote (always the owner, by the gate). */
		updatedBy: v.id('users'),
		/**
		 * Set only by end-to-end runs, on the same tag pattern as every other
		 * ESL table, so teardown stays one indexed read.
		 */
		e2eTag: v.optional(v.string())
	})
		.index('by_class_teacher_date', ['classId', 'teacherId', 'date'])
		.index('by_teacher', ['teacherId'])
		.index('by_e2eTag', ['e2eTag']),

	/**
	 * Year-keyed Taiwan-Calendar day rows, written by the gov-import and CSV
	 * upload paths (`esl/holidays`, `esl/holidayWrites`) and read at setup
	 * time to resolve lunar off days — never at teacher-view time (t185 §3).
	 *
	 * One ~85KB GET per calendar year per deployment; every later seed is
	 * served from here. Rows are replaced wholesale on refetch, so a stale
	 * provisional year (e.g. 2027 before the Executive Yuan publishes) is
	 * refreshed rather than merged.
	 */
	esl_holiday_cache: defineTable({
		/** Calendar year, e.g. `2026` — not the `YYYY-YYYY` school year. */
		year: v.string(),
		/** Day in the API's `YYYYMMDD` form, e.g. `20260619`. */
		date: v.string(),
		isHoliday: v.boolean(),
		/** Festival caption, e.g. `中秋節`, `端午節`, `補假` — empty otherwise. */
		caption: v.string(),
		/**
		 * True when `caption` is outside the cleaned translation map, so a
		 * human still owes it an English label (#208: stored verbatim,
		 * flagged for manual translation). Absent on rows written before
		 * the flag existed.
		 */
		needsTranslation: v.optional(v.boolean()),
		/** When the row was fetched (ms), for staleness reads. */
		fetchedAt: v.number()
	})
		.index('by_year', ['year'])
		.index('by_year_date', ['year', 'date']),

	/**
	 * An ESL student, enrolled into exactly one cohort. Transfer status is
	 * tracked in place (`active` ⇄ `disabled` with a reason) rather than by
	 * moving rows between cohorts, so the history of a cohort stays stable.
	 */
	esl_students: defineTable({
		cohortId: v.id('esl_cohorts'),
		/**
		 * Absent when the student has no English name yet.
		 *
		 * A G7 intake arrives before the English names are filled in, and the
		 * workbook's column is empty for a whole grade. Requiring one would mean
		 * refusing the September import or inventing a name, so the column is
		 * optional and the name is added afterwards. Manual entry accepts a
		 * blank too: the roster is the school's, not the English department's.
		 */
		englishName: v.optional(v.string()),
		chineseName: v.string(),
		/** School student ID — 6 or 7 digits. */
		schoolStudentId: v.string(),
		/**
		 * The student's Chinese homeroom, as the two-digit class number only —
		 * `01` in a grade 7 cohort is `J101`.
		 *
		 * The `J1`/`J2`/`J3`/`H1` marker is derivable from the cohort's grade, so
		 * it is rebuilt by `chineseClassCode` on read rather than stored
		 * redundantly against a rule the school can change (ADR-0025).
		 *
		 * Optional, and required everywhere a value is actually known: the roster
		 * import refuses a file with no Chinese-class column and rejects a blank
		 * cell, and manual entry demands one. The only rows that may lack it are
		 * those `advanceGrade` creates, because next year's homeroom number is the
		 * Chinese department's September decision and is unknowable when a year is
		 * carried forward. Grade 10 has no such path — `advancementTargetGrade`
		 * returns null for grades 9 and 10 — so the apply enforces presence there.
		 */
		chineseClass: v.optional(v.string()),
		status: v.union(v.literal('active'), v.literal('disabled')),
		enrolledAt: v.number(),
		disabledAt: v.optional(v.number()),
		/** Why the student is disabled (required when disabling). */
		statusReason: v.optional(v.string()),
		/**
		 * Google Drive file ID of the student's photo in the shared ESL photos
		 * folder, synced by matching `<schoolStudentId>.<ext>`. Stores only the ID
		 * string (no image bytes in Convex).
		 */
		photoDriveFileId: v.optional(v.string()),
		/**
		 * Set only by end-to-end runs, so a test's roster can be removed
		 * afterwards on the same tag pattern the other tables use. Absent in
		 * every real import.
		 */
		e2eTag: v.optional(v.string())
	})
		.index('by_cohortId', ['cohortId'])
		.index('by_cohortId_schoolStudentId', ['cohortId', 'schoolStudentId'])
		.index('by_schoolStudentId', ['schoolStudentId'])
		.index('by_status', ['status'])
		.index('by_e2eTag', ['e2eTag']),

	/**
	 * An admin's confirmation that a school year's ESL roster is complete.
	 *
	 * The readiness checklist is computed from `esl_cohorts` and `esl_students`
	 * on every read; this row only records the human decision. Absent means
	 * unconfirmed, so the Classes page stays behind its gate. An unconfirmed
	 * year that already has meeting rows is treated as confirmed for the gate,
	 * so introducing the gate does not lock a running year out.
	 */
	esl_year_signoffs: defineTable({
		/** School year in `YYYY-YYYY` form. */
		year: v.string(),
		confirmedAt: v.number(),
		confirmedBy: v.id('users')
	}).index('by_year', ['year']),

	/**
	 * A level or Chinese-homeroom move recorded after the student was enrolled.
	 *
	 * `esl_students.cohortId` and `chineseClass` hold the current state; this
	 * table keeps the from → to history so a mid-year move stays readable. It
	 * is separate from the `active`/`disabled` transfer-out flow, which is
	 * history on the student row.
	 */
	esl_student_transfers: defineTable({
		studentId: v.id('esl_students'),
		year: v.string(),
		kind: v.union(v.literal('level'), v.literal('homeroom')),
		fromCohortId: v.optional(v.id('esl_cohorts')),
		toCohortId: v.optional(v.id('esl_cohorts')),
		fromChineseClass: v.optional(v.string()),
		toChineseClass: v.optional(v.string()),
		/** Why the move happened, when the admin supplied one. */
		reason: v.optional(v.string()),
		movedBy: v.id('users'),
		movedAt: v.number()
	})
		.index('by_studentId', ['studentId'])
		.index('by_year', ['year']),

	/**
	 * A named classroom seating plan owned by an ESL class.
	 *
	 * Classes can keep multiple historical plans on file across a semester with
	 * one marked `isActive` (loaded by default on `/esl/classroom` and by the
	 * upcoming ClassDojo in-class overlay). `layout` is a discriminated union so
	 * v1 runs a 6×5 grid while keeping the document shape open for future
	 * non-grid/freeform layouts without a breaking migration.
	 */
	esl_seating_charts: defineTable({
		classId: v.id('esl_classes'),
		name: v.string(),
		isActive: v.boolean(),
		layout: v.union(
			v.object({
				kind: v.literal('grid'),
				cols: v.number(),
				rows: v.number(),
				blackboardSide: v.literal('front')
			}),
			v.object({
				kind: v.literal('freeform'),
				width: v.number(),
				height: v.number(),
				blackboardSide: v.literal('front')
			})
		),
		seats: v.array(
			v.object({
				seatId: v.string(),
				studentId: v.id('esl_students'),
				x: v.number(),
				y: v.number()
			})
		),
		createdBy: v.id('users'),
		updatedBy: v.id('users'),
		createdAt: v.number(),
		updatedAt: v.number(),
		e2eTag: v.optional(v.string())
	})
		.index('by_classId', ['classId'])
		.index('by_classId_isActive', ['classId', 'isActive'])
		.index('by_e2eTag', ['e2eTag']),

	/**
	 * Per-class seating preferences: separation ("keep apart") groups of 2+
	 * students that carry across shuffles/plans, plus optional first-name
	 * disambiguation suffixes for the A4 paper view when students share a name.
	 */
	esl_seating_rules: defineTable({
		classId: v.id('esl_classes'),
		avoidGroups: v.array(
			v.object({
				id: v.string(),
				studentIds: v.array(v.id('esl_students'))
			})
		),
		nameSuffixes: v.optional(
			v.array(
				v.object({
					studentId: v.id('esl_students'),
					suffix: v.string()
				})
			)
		),
		/** Students highlighted in Edit Mode so teachers can visually spot noisy clusters. */
		noisyStudentIds: v.optional(v.array(v.id('esl_students'))),
		updatedBy: v.id('users'),
		updatedAt: v.number(),
		e2eTag: v.optional(v.string())
	})
		.index('by_classId', ['classId'])
		.index('by_e2eTag', ['e2eTag']),

	/**
	 * Short-lived 6-digit TV pairing requests (10-minute TTL).
	 * Only hashes of claim secrets are persisted; plaintext tokens are never stored.
	 */
	display_pairing_requests: defineTable({
		code: v.string(),
		claimSecretHash: v.string(),
		status: v.union(v.literal('pending'), v.literal('approved'), v.literal('claimed')),
		createdAt: v.number(),
		expiresAt: v.number(),
		displayId: v.optional(v.id('displays'))
	})
		.index('by_code', ['code'])
		.index('by_claimSecretHash', ['claimSecretHash']),

	/**
	 * Paired HDTV displays authenticated with a revocable read-only display token.
	 * Heartbeats live in `display_heartbeats` so live TV subscriptions do not
	 * re-run on heartbeat writes (ADR-0021).
	 */
	displays: defineTable({
		name: v.string(),
		tokenHash: v.optional(v.string()),
		status: v.union(v.literal('active'), v.literal('revoked')),
		defaultPlaylistId: v.optional(v.id('slideshow_playlists')),
		createdAt: v.number(),
		createdBy: v.id('users'),
		revokedAt: v.optional(v.number()),
		revokedBy: v.optional(v.id('users'))
	})
		.index('by_tokenHash', ['tokenHash'])
		.index('by_status', ['status'])
		.index('by_defaultPlaylistId', ['defaultPlaylistId']),

	/** Throttled display last-seen heartbeats, isolated from `displays`. */
	display_heartbeats: defineTable({
		displayId: v.id('displays'),
		lastSeenAt: v.number()
	}).index('by_displayId', ['displayId']),

	/**
	 * Compact shared HDTV slideshow playlist library (ADR-0019 / ADR-0021).
	 * Deliberately carries zero thumbnails or blobs so live TV subscriptions stay tiny.
	 * Legacy single-row records (`key: 'default'`) migrate transparently into named rows.
	 */
	slideshow_playlists: defineTable({
		key: v.optional(v.string()),
		name: v.optional(v.string()),
		isDefault: v.optional(v.boolean()),
		slides: v.array(
			v.object({
				id: v.string(),
				kind: v.union(
					v.literal('image'),
					v.literal('video'),
					v.literal('url'),
					v.literal('leaderboard_houses'),
					v.literal('leaderboard_classes')
				),
				title: v.string(),
				driveFileId: v.optional(v.string()),
				mimeType: v.optional(v.string()),
				url: v.optional(v.string()),
				urlId: v.optional(v.id('slideshow_urls')),
				durationSec: v.number(),
				enabled: v.boolean(),
				startDate: v.optional(v.string()),
				endDate: v.optional(v.string())
			})
		),
		updatedAt: v.number(),
		updatedBy: v.optional(v.id('users'))
	})
		.index('by_key', ['key'])
		.index('by_isDefault', ['isDefault']),

	/**
	 * Reusable web URLs for student work showcases in slideshow playlists.
	 * Admin-managed in `/admin/slideshow`; URLs are copied onto playlist slides
	 * on save/edit so live TV `getForDisplay` reads zero rows from this table (ADR-0019/0021).
	 */
	slideshow_urls: defineTable({
		title: v.string(),
		url: v.string(),
		note: v.optional(v.string()),
		thumbnailStorageId: v.optional(v.id('_storage')),
		thumbnailSource: v.optional(v.union(v.literal('pi_snapshot'), v.literal('og_image'))),
		thumbnailUpdatedAt: v.optional(v.number()),
		createdAt: v.number(),
		createdBy: v.optional(v.id('users')),
		updatedAt: v.number(),
		updatedBy: v.optional(v.id('users'))
	})
		.index('by_url', ['url'])
		.index('by_updatedAt', ['updatedAt']),

	/**
	 * Admin Media Library metadata synced on demand from the school Admin's shared
	 * Google Drive folder (ADR-0019 / ADR-0021). Live TVs never subscribe to this
	 * table; thumbnails and Drive file metadata stay strictly in the Admin surface.
	 */
	slideshow_media: defineTable({
		driveFileId: v.string(),
		name: v.string(),
		mimeType: v.string(),
		mediaKind: v.union(v.literal('image'), v.literal('video')),
		sizeBytes: v.number(),
		modifiedTime: v.string(),
		md5Checksum: v.optional(v.string()),
		thumbnailUrl: v.optional(v.string()),
		thumbnailStorageId: v.optional(v.id('_storage')),
		syncedAt: v.number()
	})
		.index('by_driveFileId', ['driveFileId'])
		.index('by_syncedAt', ['syncedAt']),

	/**
	 * Playlist-level schedules in UTC epoch ms (entered in Asia/Taipei wall-clock time).
	 * Display-specific schedules override "All Displays" schedules on that display;
	 * same-scope overlaps are blocked on write.
	 */
	slideshow_schedules: defineTable({
		playlistId: v.id('slideshow_playlists'),
		targetScope: v.union(v.literal('all'), v.literal('displays')),
		displayIds: v.array(v.id('displays')),
		startAt: v.number(),
		endAt: v.number(),
		createdAt: v.number(),
		createdBy: v.optional(v.id('users')),
		updatedAt: v.number(),
		updatedBy: v.optional(v.id('users'))
	})
		.index('by_playlistId', ['playlistId'])
		.index('by_playlistId_endAt', ['playlistId', 'endAt'])
		.index('by_endAt', ['endAt']),

	/**
	 * Singleton Global Default TV power schedule (Asia/Taipei wall-clock
	 * windows). Starts disabled on rollout with the Mon-Fri template so
	 * deploying power control never turns live displays off unexpectedly.
	 */
	display_power_schedules: defineTable({
		key: v.literal('default'),
		enabled: v.boolean(),
		days: v.object({
			mon: v.object({ enabled: v.boolean(), onTime: v.string(), offTime: v.string() }),
			tue: v.object({ enabled: v.boolean(), onTime: v.string(), offTime: v.string() }),
			wed: v.object({ enabled: v.boolean(), onTime: v.string(), offTime: v.string() }),
			thu: v.object({ enabled: v.boolean(), onTime: v.string(), offTime: v.string() }),
			fri: v.object({ enabled: v.boolean(), onTime: v.string(), offTime: v.string() }),
			sat: v.object({ enabled: v.boolean(), onTime: v.string(), offTime: v.string() }),
			sun: v.object({ enabled: v.boolean(), onTime: v.string(), offTime: v.string() })
		}),
		updatedAt: v.number(),
		updatedBy: v.optional(v.id('users'))
	}).index('by_key', ['key']),

	/**
	 * Per-display power schedule mode, optional Custom Schedule days, and the
	 * last issued command(s). `lastCommand` includes `refresh`; `lastPowerCommand`
	 * stores only `on`/`off` so status refreshes never cancel a manual override.
	 * Isolated from `displays` so live playlist reads do not re-run on power
	 * command writes (ADR-0021).
	 */
	display_power_configs: defineTable({
		displayId: v.id('displays'),
		scheduleMode: v.union(v.literal('inherit'), v.literal('custom'), v.literal('manual')),
		customDays: v.optional(
			v.object({
				mon: v.object({ enabled: v.boolean(), onTime: v.string(), offTime: v.string() }),
				tue: v.object({ enabled: v.boolean(), onTime: v.string(), offTime: v.string() }),
				wed: v.object({ enabled: v.boolean(), onTime: v.string(), offTime: v.string() }),
				thu: v.object({ enabled: v.boolean(), onTime: v.string(), offTime: v.string() }),
				fri: v.object({ enabled: v.boolean(), onTime: v.string(), offTime: v.string() }),
				sat: v.object({ enabled: v.boolean(), onTime: v.string(), offTime: v.string() }),
				sun: v.object({ enabled: v.boolean(), onTime: v.string(), offTime: v.string() })
			})
		),
		scheduleUpdatedAt: v.number(),
		lastCommand: v.optional(
			v.object({
				commandId: v.string(),
				action: v.union(v.literal('on'), v.literal('off'), v.literal('refresh')),
				issuedAt: v.number(),
				expiresAt: v.number()
			})
		),
		lastPowerCommand: v.optional(
			v.object({
				commandId: v.string(),
				action: v.union(v.literal('on'), v.literal('off')),
				issuedAt: v.number(),
				expiresAt: v.number()
			})
		),
		updatedAt: v.number(),
		updatedBy: v.optional(v.id('users'))
	}).index('by_displayId', ['displayId']),

	/**
	 * Manual date-specific power overrides (`Stay Off` or `Custom Hours`) in
	 * Asia/Taipei calendar dates. Indexed by `endDate` for bounded active-window
	 * reads; same-scope overlaps are blocked on write.
	 */
	display_power_overrides: defineTable({
		startDate: v.string(),
		endDate: v.string(),
		kind: v.union(v.literal('off'), v.literal('custom')),
		onTime: v.optional(v.string()),
		offTime: v.optional(v.string()),
		label: v.optional(v.string()),
		targetScope: v.union(v.literal('all'), v.literal('displays')),
		displayIds: v.array(v.id('displays')),
		createdAt: v.number(),
		createdBy: v.optional(v.id('users')),
		updatedAt: v.number(),
		updatedBy: v.optional(v.id('users'))
	}).index('by_endDate', ['endDate']),

	/**
	 * Volatile CEC power/command telemetry reported by paired Pi displays.
	 * Isolated from `displays`, `display_power_configs`, and `display_heartbeats`
	 * so live TV subscriptions do not re-run on status polls (ADR-0021).
	 */
	display_power_states: defineTable({
		displayId: v.id('displays'),
		reportedPower: v.union(v.literal('on'), v.literal('standby'), v.literal('unknown')),
		cecAvailable: v.boolean(),
		cecAdapter: v.optional(v.string()),
		cecError: v.optional(v.string()),
		daemonVersion: v.optional(v.number()),
		lastCommandId: v.optional(v.string()),
		lastCommandStatus: v.optional(
			v.union(
				v.literal('pending'),
				v.literal('succeeded'),
				v.literal('failed'),
				v.literal('timed_out')
			)
		),
		lastCommandError: v.optional(v.string()),
		lastCommandAt: v.optional(v.number()),
		reportedAt: v.number()
	}).index('by_displayId', ['displayId']),

	// ---------------------------------------------------------------------
	// Review Games module (department-ready; ESL-only in v1, ADR-0034)
	// ---------------------------------------------------------------------
	// Explicitly excluded from ESL_SNAPSHOT_TABLES so ESL roster/schedule
	// restores never wipe teacher-authored games.

	game_sets: defineTable({
		department: departmentValidator,
		ownerId: v.id('users'),
		title: v.string(),
		description: v.optional(v.string()),
		visibility: gameVisibilityValidator,
		grade: v.optional(gameGradeValidator),
		track: v.optional(gameTrackValidator),
		unit: v.optional(v.string()),
		units: v.optional(v.array(v.number())),
		tags: v.array(v.string()),
		questionCount: v.number(),
		forkedFromSetId: v.optional(v.id('game_sets')),
		forkedFromAuthorName: v.optional(v.string()),
		createdAt: v.number(),
		updatedAt: v.number(),
		e2eTag: v.optional(v.string())
	})
		.index('by_department_owner', ['department', 'ownerId'])
		.index('by_department_visibility', ['department', 'visibility'])
		.index('by_e2eTag', ['e2eTag']),

	game_questions: defineTable({
		setId: v.id('game_sets'),
		department: departmentValidator,
		order: v.number(),
		kind: gameQuestionKindValidator,
		prompt: v.string(),
		options: v.optional(v.array(v.string())),
		correctIndices: v.optional(v.array(v.number())),
		keepOptionOrder: v.optional(v.boolean()),
		modelAnswer: v.optional(v.string()),
		imageStorageId: v.optional(v.id('_storage')),
		timeLimitSec: v.optional(v.number()),
		createdAt: v.number(),
		updatedAt: v.number(),
		e2eTag: v.optional(v.string())
	})
		.index('by_setId_order', ['setId', 'order'])
		.index('by_e2eTag', ['e2eTag']),

	game_media_refs: defineTable({
		storageId: v.id('_storage'),
		refKind: v.union(v.literal('question'), v.literal('session')),
		refId: v.string(),
		e2eTag: v.optional(v.string())
	})
		.index('by_storageId', ['storageId'])
		.index('by_ref', ['refKind', 'refId'])
		.index('by_e2eTag', ['e2eTag']),

	game_presets: defineTable({
		department: departmentValidator,
		ownerId: v.id('users'),
		title: v.string(),
		templateId: gameTemplateIdValidator,
		setIds: v.array(v.id('game_sets')),
		config: gameConfigValidator,
		createdAt: v.number(),
		updatedAt: v.number(),
		e2eTag: v.optional(v.string())
	})
		.index('by_department_owner', ['department', 'ownerId'])
		.index('by_e2eTag', ['e2eTag']),

	esl_classroom_sessions: defineTable({
		classId: v.id('esl_classes'),
		semesterId: v.id('esl_semesters'),
		date: v.string(),
		attendanceTakenAt: v.optional(v.number()),
		entries: v.array(
			v.object({
				studentId: v.id('esl_students'),
				schoolStudentId: v.string(),
				att: v.optional(
					v.union(
						v.literal('present'),
						v.literal('absent'),
						v.literal('late'),
						v.literal('excused_late')
					)
				),
				lateAt: v.optional(v.number()),
				plus: v.optional(v.number()),
				minus: v.optional(v.number()),
				game: v.optional(v.number()),
				redeemed: v.optional(v.number()),
				noBook: v.optional(v.boolean()),
				noHw: v.optional(v.boolean())
			})
		),
		groups: v.optional(
			v.object({
				kind: v.union(v.literal('pairs'), v.literal('n_groups'), v.literal('size_k')),
				teams: v.array(
					v.object({
						id: v.string(),
						name: v.string(),
						color: v.string(),
						studentIds: v.array(v.id('esl_students'))
					})
				),
				seats: v.optional(
					v.array(
						v.object({
							seatId: v.string(),
							studentId: v.id('esl_students'),
							x: v.number(),
							y: v.number()
						})
					)
				)
			})
		),
		behaviorEvents: v.optional(
			v.array(
				v.object({
					eventId: v.string(),
					opId: v.string(),
					studentId: v.id('esl_students'),
					schoolStudentId: v.string(),
					polarity: v.union(v.literal('positive'), v.literal('negative')),
					points: v.number(),
					behaviorId: v.optional(v.string()),
					offense: v.optional(v.union(v.literal('noBook'), v.literal('noHw'))),
					label: v.string(),
					isTemp: v.boolean(),
					at: v.number(),
					by: v.id('users'),
					reversedAt: v.optional(v.number()),
					reversedBy: v.optional(v.id('users'))
				})
			)
		),
		redemptionEvents: v.optional(
			v.array(
				v.object({
					eventId: v.string(),
					opId: v.string(),
					studentId: v.id('esl_students'),
					schoolStudentId: v.string(),
					points: v.number(),
					rewardId: v.optional(v.string()),
					label: v.string(),
					isTemp: v.boolean(),
					prevCharacterId: v.optional(v.string()),
					newCharacterId: v.optional(v.string()),
					swapWithStudentId: v.optional(v.id('esl_students')),
					swapWithSchoolStudentId: v.optional(v.string()),
					at: v.number(),
					by: v.id('users'),
					reversedAt: v.optional(v.number()),
					reversedBy: v.optional(v.id('users'))
				})
			)
		),
		recentOps: v.optional(
			v.array(
				v.object({
					opId: v.string(),
					description: v.string(),
					at: v.number(),
					by: v.id('users'),
					prevAttendanceTakenAt: v.optional(v.union(v.number(), v.null())),
					prevEntries: v.array(
						v.object({
							studentId: v.id('esl_students'),
							schoolStudentId: v.string(),
							att: v.optional(
								v.union(
									v.literal('present'),
									v.literal('absent'),
									v.literal('late'),
									v.literal('excused_late')
								)
							),
							lateAt: v.optional(v.number()),
							plus: v.optional(v.number()),
							minus: v.optional(v.number()),
							game: v.optional(v.number()),
							redeemed: v.optional(v.number()),
							noBook: v.optional(v.boolean()),
							noHw: v.optional(v.boolean())
						})
					)
				})
			)
		),
		updatedAt: v.number(),
		updatedBy: v.id('users'),
		e2eTag: v.optional(v.string())
	})
		.index('by_class_date', ['classId', 'date'])
		.index('by_class_semester_date', ['classId', 'semesterId', 'date'])
		.index('by_semester', ['semesterId'])
		.index('by_e2eTag', ['e2eTag']),
	esl_group_presets: defineTable({
		classId: v.id('esl_classes'),
		name: v.string(),
		kind: v.union(v.literal('pairs'), v.literal('n_groups'), v.literal('size_k')),
		teams: v.array(
			v.object({
				id: v.string(),
				name: v.string(),
				color: v.string(),
				studentIds: v.array(v.id('esl_students'))
			})
		),
		seats: v.optional(
			v.array(
				v.object({
					seatId: v.string(),
					studentId: v.id('esl_students'),
					x: v.number(),
					y: v.number()
				})
			)
		),
		createdBy: v.id('users'),
		updatedBy: v.id('users'),
		createdAt: v.number(),
		updatedAt: v.number(),
		e2eTag: v.optional(v.string())
	})
		.index('by_classId', ['classId'])
		.index('by_e2eTag', ['e2eTag']),
	esl_demerits: defineTable({
		classId: v.id('esl_classes'),
		semesterId: v.id('esl_semesters'),
		studentId: v.id('esl_students'),
		schoolStudentId: v.string(),
		trigger: v.union(v.literal('noBook'), v.literal('noHw'), v.literal('manual')),
		kind: v.union(v.literal('point'), v.literal('official')),
		consumedDates: v.array(v.string()),
		reasons: v.optional(
			v.array(
				v.object({
					code: v.optional(v.string()),
					en: v.string(),
					zh: v.optional(v.string())
				})
			)
		),
		incidentDate: v.optional(v.string()),
		period: v.optional(v.number()),
		note: v.optional(v.string()),
		printStatus: v.optional(v.union(v.literal('queued'), v.literal('printed'))),
		printedAt: v.optional(v.number()),
		issuedAt: v.number(),
		issuedBy: v.id('users'),
		revokedAt: v.optional(v.number()),
		revokedBy: v.optional(v.id('users')),
		revokeReason: v.optional(v.string()),
		e2eTag: v.optional(v.string())
	})
		.index('by_class_semester', ['classId', 'semesterId'])
		.index('by_class_semester_student', ['classId', 'semesterId', 'studentId'])
		.index('by_class_printStatus', ['classId', 'printStatus'])
		.index('by_semester', ['semesterId'])
		.index('by_e2eTag', ['e2eTag']),
	esl_communication_slips: defineTable({
		classId: v.id('esl_classes'),
		semesterId: v.id('esl_semesters'),
		studentId: v.id('esl_students'),
		schoolStudentId: v.string(),
		assignmentCode: v.union(
			v.literal('recording'),
			v.literal('passport'),
			v.literal('workbook'),
			v.literal('exam'),
			v.literal('speech'),
			v.literal('worksheet'),
			v.literal('custom')
		),
		assignmentEn: v.string(),
		assignmentZh: v.string(),
		statusCode: v.union(v.literal('0'), v.literal('1')),
		assignedDate: v.string(),
		dueDate: v.string(),
		lateDate: v.string(),
		printStatus: v.union(v.literal('queued'), v.literal('printed')),
		printedAt: v.optional(v.number()),
		createdAt: v.number(),
		createdBy: v.id('users'),
		updatedAt: v.number(),
		updatedBy: v.id('users'),
		e2eTag: v.optional(v.string())
	})
		.index('by_class_semester', ['classId', 'semesterId'])
		.index('by_class_semester_student', ['classId', 'semesterId', 'studentId'])
		.index('by_class_printStatus', ['classId', 'printStatus'])
		.index('by_semester', ['semesterId'])
		.index('by_e2eTag', ['e2eTag']),
	esl_classroom_settings: defineTable({
		classId: v.id('esl_classes'),
		thresholdM: v.number(),
		thresholdW: v.number(),
		demeritPointCap: v.number(),
		showDisruptorsOnProjector: v.boolean(),
		showMissBadgesOnProjector: v.boolean(),
		bellCurveMean: v.optional(v.number()),
		bellCurveSd: v.optional(v.number()),
		bellCurveMin: v.optional(v.number()),
		bellCurveMax: v.optional(v.number()),
		bellCurveWeightM: v.optional(v.number()),
		bellCurveWeightW: v.optional(v.number()),
		bellCurveWeightLate: v.optional(v.number()),
		behaviors: v.optional(
			v.array(
				v.object({
					id: v.string(),
					polarity: v.union(v.literal('positive'), v.literal('negative')),
					label: v.string(),
					points: v.number(),
					shortcutCode: v.string()
				})
			)
		),
		doubleTapBehaviorId: v.optional(v.string()),
		rewards: v.optional(
			v.array(
				v.object({
					id: v.string(),
					label: v.string(),
					points: v.number(),
					shortcutCode: v.string()
				})
			)
		),
		studentCharacters: v.optional(v.record(v.string(), v.string())),
		updatedAt: v.number(),
		updatedBy: v.id('users'),
		e2eTag: v.optional(v.string())
	})
		.index('by_classId', ['classId'])
		.index('by_e2eTag', ['e2eTag']),
	esl_grades: defineTable({
		classId: v.id('esl_classes'),
		semesterId: v.id('esl_semesters'),
		examAnchor: v.string(),
		scheme: v.union(v.literal('clil'), v.literal('comm'), v.literal('g10')),
		rows: v.array(
			v.object({
				studentId: v.id('esl_students'),
				schoolStudentId: v.string(),
				scores: v.record(v.string(), v.number())
			})
		),
		updatedAt: v.number(),
		updatedBy: v.id('users'),
		e2eTag: v.optional(v.string())
	})
		.index('by_class_semester_anchor', ['classId', 'semesterId', 'examAnchor'])
		.index('by_class_semester', ['classId', 'semesterId'])
		.index('by_semester', ['semesterId'])
		.index('by_e2eTag', ['e2eTag']),
	esl_teacher_preferences: defineTable({
		userId: v.id('users'),
		shortcuts: v.record(v.string(), v.string()),
		classroomViewMode: v.optional(v.union(v.literal('3d'), v.literal('grid'))),
		customViolationReasons: v.optional(
			v.array(
				v.object({
					id: v.string(),
					en: v.string(),
					zh: v.optional(v.string())
				})
			)
		),
		updatedAt: v.number(),
		e2eTag: v.optional(v.string())
	})
		.index('by_userId', ['userId'])
		.index('by_e2eTag', ['e2eTag']),

	game_sessions: defineTable({
		department: departmentValidator,
		ownerId: v.id('users'),
		presetId: v.optional(v.id('game_presets')),
		sourceSetIds: v.array(v.id('game_sets')),
		title: v.string(),
		eslClassId: v.optional(v.id('esl_classes')),
		classLabel: v.optional(v.string()),
		templateId: gameTemplateIdValidator,
		status: v.union(v.literal('active'), v.literal('finished')),
		config: gameConfigValidator,
		state: gameStateValidator,
		teamRosters: v.optional(
			v.array(
				v.object({
					teamId: v.string(),
					memberStudentIds: v.array(v.id('esl_students')),
					memberNames: v.array(v.string())
				})
			)
		),
		classroomAward: v.optional(
			v.object({
				classId: v.id('esl_classes'),
				date: v.string(),
				teamIds: v.array(v.string()),
				points: v.number(),
				awardedAt: v.number(),
				awardedBy: v.id('users')
			})
		),
		createdAt: v.number(),
		updatedAt: v.number(),
		e2eTag: v.optional(v.string())
	})
		.index('by_department_owner_updatedAt', ['department', 'ownerId', 'updatedAt'])
		.index('by_e2eTag', ['e2eTag'])
});
