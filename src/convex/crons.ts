import { cronJobs } from 'convex/server';
import { internal } from './_generated/api';

const crons = cronJobs();

// Every department has its own nightly archive and its own heartbeat. They are
// separate cron entries rather than one run that does both, so a failure in one
// department cannot suppress or mislabel the other's snapshot.
crons.daily(
	'daily-drive-backup-hwis',
	{ hourUTC: 20, minuteUTC: 0 },
	internal.driveBackup.scheduledBackup,
	{ department: 'international' }
);

// NOTE: `daily-drive-backup-esl` is intentionally paused while ESL is pre-launch
// and holds no live production data. Manual backups remain available at
// `/esl/admin/backup`. Re-enable this cron (and add `'esl'` back to
// `WATCHED_DEPARTMENTS` in `backupWatchdog.ts`) once ESL goes live.

crons.daily(
	'daily-retention-prune',
	{ hourUTC: 21, minuteUTC: 0 },
	internal.backup.runPruneExpiredBackups,
	{}
);

// Watchdog for the Drive archive (issue #151). Runs at 23:17 UTC — hours after the
// 20:00 backup — so a nightly run has had time to finish or fail before this
// judges it. Off the top of the hour to avoid the busiest minute. Throws when no
// backup has succeeded within the stale window, which surfaces in the dashboard
// logs view; the admin banner is the primary signal.
crons.daily(
	'backup-freshness-watchdog',
	{ hourUTC: 23, minuteUTC: 17 },
	internal.backupWatchdog.checkBackupFreshness,
	{}
);
// Weekly chunked reconciliation (ADR-0020 amendment): heals any drift from
// direct DB edits outside app mutations without daily full-table scans.
crons.weekly(
	'leaderboard-rollup-reconcile',
	{ dayOfWeek: 'sunday', hourUTC: 21, minuteUTC: 30 },
	internal.board_snapshots.startReconcile,
	{}
);

// Weekly report counts (ADR-0022). The event-driven refresh skips itself when
// the audit trail shows nothing newer than the stored rows, so this cron runs
// unconditionally: it refreshes the recent three weeks (healing writes that
// bypass the app inside that window, such as cascades or restores) and
// bootstraps a full chunked backfill when any completed week is missing. Weeks
// outside the recent window heal on the nightly rebuild below.
crons.interval(
	'weekly-report-snapshot-refresh',
	{ minutes: 30 },
	internal.weekly_report_snapshots.cronRefresh,
	{}
);

// Nightly self-heal for the rolling 52-week window. Chained in bounded slices
// so a single execution never approaches the document-read ceiling.
crons.daily(
	'weekly-report-snapshot-rebuild',
	{ hourUTC: 21, minuteUTC: 45 },
	internal.weekly_report_snapshots.startRebuild,
	{}
);

export default crons;
