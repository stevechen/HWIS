/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as audit from "../audit.js";
import type * as auth from "../auth.js";
import type * as backup from "../backup.js";
import type * as backupWatchdog from "../backupWatchdog.js";
import type * as board_rollups from "../board_rollups.js";
import type * as board_snapshots from "../board_snapshots.js";
import type * as categories from "../categories.js";
import type * as classes from "../classes.js";
import type * as clearJwks from "../clearJwks.js";
import type * as createUser from "../createUser.js";
import type * as crons from "../crons.js";
import type * as dataFactory from "../dataFactory.js";
import type * as dedupeLocalUsers from "../dedupeLocalUsers.js";
import type * as dedupeUsers from "../dedupeUsers.js";
import type * as displayPower from "../displayPower.js";
import type * as displays from "../displays.js";
import type * as driveBackup from "../driveBackup.js";
import type * as esl__validators from "../esl/_validators.js";
import type * as esl_admin from "../esl/admin.js";
import type * as esl_availability from "../esl/availability.js";
import type * as esl_bands from "../esl/bands.js";
import type * as esl_classes from "../esl/classes.js";
import type * as esl_classroom from "../esl/classroom.js";
import type * as esl_classroomBackup from "../esl/classroomBackup.js";
import type * as esl_cohorts from "../esl/cohorts.js";
import type * as esl_enrollment from "../esl/enrollment.js";
import type * as esl_events from "../esl/events.js";
import type * as esl_grades from "../esl/grades.js";
import type * as esl_holidayWrites from "../esl/holidayWrites.js";
import type * as esl_holidays from "../esl/holidays.js";
import type * as esl_import from "../esl/import.js";
import type * as esl_notes from "../esl/notes.js";
import type * as esl_schedule from "../esl/schedule.js";
import type * as esl_seating from "../esl/seating.js";
import type * as esl_semesters from "../esl/semesters.js";
import type * as esl_staff from "../esl/staff.js";
import type * as esl_studentPhotos from "../esl/studentPhotos.js";
import type * as esl_studentPhotosNode from "../esl/studentPhotosNode.js";
import type * as esl_students from "../esl/students.js";
import type * as esl_transfers from "../esl/transfers.js";
import type * as esl_whiteSlips from "../esl/whiteSlips.js";
import type * as esl_wizards from "../esl/wizards.js";
import type * as esl_yearStatus from "../esl/yearStatus.js";
import type * as evaluations from "../evaluations.js";
import type * as functions from "../functions.js";
import type * as games__auth from "../games/_auth.js";
import type * as games__validators from "../games/_validators.js";
import type * as games_media from "../games/media.js";
import type * as games_presets from "../games/presets.js";
import type * as games_questions from "../games/questions.js";
import type * as games_sessions from "../games/sessions.js";
import type * as games_sets from "../games/sets.js";
import type * as houseEvents from "../houseEvents.js";
import type * as http from "../http.js";
import type * as leaderboards from "../leaderboards.js";
import type * as listUsers from "../listUsers.js";
import type * as onboarding from "../onboarding.js";
import type * as recoverAuth from "../recoverAuth.js";
import type * as resetDb from "../resetDb.js";
import type * as seedAdmin from "../seedAdmin.js";
import type * as shared_authorization from "../shared/authorization.js";
import type * as shared_backup_snapshot from "../shared/backup_snapshot.js";
import type * as shared_board_rollups from "../shared/board_rollups.js";
import type * as shared_class_roster from "../shared/class_roster.js";
import type * as shared_departments from "../shared/departments.js";
import type * as shared_display_pairing from "../shared/display_pairing.js";
import type * as shared_display_power from "../shared/display_power.js";
import type * as shared_drive_backup_target from "../shared/drive_backup_target.js";
import type * as shared_enrichment from "../shared/enrichment.js";
import type * as shared_esl_advancement from "../shared/esl_advancement.js";
import type * as shared_esl_classroom from "../shared/esl_classroom.js";
import type * as shared_esl_classroom_characters from "../shared/esl_classroom_characters.js";
import type * as shared_esl_cohorts from "../shared/esl_cohorts.js";
import type * as shared_esl_dates from "../shared/esl_dates.js";
import type * as shared_esl_events from "../shared/esl_events.js";
import type * as shared_esl_holidays from "../shared/esl_holidays.js";
import type * as shared_esl_import from "../shared/esl_import.js";
import type * as shared_esl_legacy_migrations from "../shared/esl_legacy_migrations.js";
import type * as shared_esl_rooms from "../shared/esl_rooms.js";
import type * as shared_esl_schedule_join from "../shared/esl_schedule_join.js";
import type * as shared_esl_seating from "../shared/esl_seating.js";
import type * as shared_esl_student_photos from "../shared/esl_student_photos.js";
import type * as shared_esl_timetable from "../shared/esl_timetable.js";
import type * as shared_esl_violations from "../shared/esl_violations.js";
import type * as shared_esl_white_slips from "../shared/esl_white_slips.js";
import type * as shared_esl_wizard_types from "../shared/esl_wizard_types.js";
import type * as shared_evaluation_read_model from "../shared/evaluation_read_model.js";
import type * as shared_evaluation_utils from "../shared/evaluation_utils.js";
import type * as shared_evaluation_week from "../shared/evaluation_week.js";
import type * as shared_games_boss_battle from "../shared/games/boss_battle.js";
import type * as shared_games_brawl_arena from "../shared/games/brawl_arena.js";
import type * as shared_games_curriculum from "../shared/games/curriculum.js";
import type * as shared_games_import_export from "../shared/games/import_export.js";
import type * as shared_games_registry from "../shared/games/registry.js";
import type * as shared_games_road_runner from "../shared/games/road_runner.js";
import type * as shared_games_road_runner_map from "../shared/games/road_runner_map.js";
import type * as shared_games_types from "../shared/games/types.js";
import type * as shared_houses from "../shared/houses.js";
import type * as shared_migration_plan from "../shared/migration_plan.js";
import type * as shared_recentActions from "../shared/recentActions.js";
import type * as shared_restore_plan from "../shared/restore_plan.js";
import type * as shared_slideshow from "../shared/slideshow.js";
import type * as shared_slideshow_drive from "../shared/slideshow_drive.js";
import type * as shared_staff_name from "../shared/staff_name.js";
import type * as shared_student from "../shared/student.js";
import type * as shared_weekly_report_read_model from "../shared/weekly_report_read_model.js";
import type * as slideshow from "../slideshow.js";
import type * as slideshowDrive from "../slideshowDrive.js";
import type * as slideshowUrl from "../slideshowUrl.js";
import type * as students from "../students.js";
import type * as testAuth from "../testAuth.js";
import type * as testData_weeklyReports from "../testData/weeklyReports.js";
import type * as testE2E from "../testE2E.js";
import type * as testLifecycle from "../testLifecycle.js";
import type * as testSetup from "../testSetup.js";
import type * as users from "../users.js";
import type * as weekly_report_snapshots from "../weekly_report_snapshots.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  audit: typeof audit;
  auth: typeof auth;
  backup: typeof backup;
  backupWatchdog: typeof backupWatchdog;
  board_rollups: typeof board_rollups;
  board_snapshots: typeof board_snapshots;
  categories: typeof categories;
  classes: typeof classes;
  clearJwks: typeof clearJwks;
  createUser: typeof createUser;
  crons: typeof crons;
  dataFactory: typeof dataFactory;
  dedupeLocalUsers: typeof dedupeLocalUsers;
  dedupeUsers: typeof dedupeUsers;
  displayPower: typeof displayPower;
  displays: typeof displays;
  driveBackup: typeof driveBackup;
  "esl/_validators": typeof esl__validators;
  "esl/admin": typeof esl_admin;
  "esl/availability": typeof esl_availability;
  "esl/bands": typeof esl_bands;
  "esl/classes": typeof esl_classes;
  "esl/classroom": typeof esl_classroom;
  "esl/classroomBackup": typeof esl_classroomBackup;
  "esl/cohorts": typeof esl_cohorts;
  "esl/enrollment": typeof esl_enrollment;
  "esl/events": typeof esl_events;
  "esl/grades": typeof esl_grades;
  "esl/holidayWrites": typeof esl_holidayWrites;
  "esl/holidays": typeof esl_holidays;
  "esl/import": typeof esl_import;
  "esl/notes": typeof esl_notes;
  "esl/schedule": typeof esl_schedule;
  "esl/seating": typeof esl_seating;
  "esl/semesters": typeof esl_semesters;
  "esl/staff": typeof esl_staff;
  "esl/studentPhotos": typeof esl_studentPhotos;
  "esl/studentPhotosNode": typeof esl_studentPhotosNode;
  "esl/students": typeof esl_students;
  "esl/transfers": typeof esl_transfers;
  "esl/whiteSlips": typeof esl_whiteSlips;
  "esl/wizards": typeof esl_wizards;
  "esl/yearStatus": typeof esl_yearStatus;
  evaluations: typeof evaluations;
  functions: typeof functions;
  "games/_auth": typeof games__auth;
  "games/_validators": typeof games__validators;
  "games/media": typeof games_media;
  "games/presets": typeof games_presets;
  "games/questions": typeof games_questions;
  "games/sessions": typeof games_sessions;
  "games/sets": typeof games_sets;
  houseEvents: typeof houseEvents;
  http: typeof http;
  leaderboards: typeof leaderboards;
  listUsers: typeof listUsers;
  onboarding: typeof onboarding;
  recoverAuth: typeof recoverAuth;
  resetDb: typeof resetDb;
  seedAdmin: typeof seedAdmin;
  "shared/authorization": typeof shared_authorization;
  "shared/backup_snapshot": typeof shared_backup_snapshot;
  "shared/board_rollups": typeof shared_board_rollups;
  "shared/class_roster": typeof shared_class_roster;
  "shared/departments": typeof shared_departments;
  "shared/display_pairing": typeof shared_display_pairing;
  "shared/display_power": typeof shared_display_power;
  "shared/drive_backup_target": typeof shared_drive_backup_target;
  "shared/enrichment": typeof shared_enrichment;
  "shared/esl_advancement": typeof shared_esl_advancement;
  "shared/esl_classroom": typeof shared_esl_classroom;
  "shared/esl_classroom_characters": typeof shared_esl_classroom_characters;
  "shared/esl_cohorts": typeof shared_esl_cohorts;
  "shared/esl_dates": typeof shared_esl_dates;
  "shared/esl_events": typeof shared_esl_events;
  "shared/esl_holidays": typeof shared_esl_holidays;
  "shared/esl_import": typeof shared_esl_import;
  "shared/esl_legacy_migrations": typeof shared_esl_legacy_migrations;
  "shared/esl_rooms": typeof shared_esl_rooms;
  "shared/esl_schedule_join": typeof shared_esl_schedule_join;
  "shared/esl_seating": typeof shared_esl_seating;
  "shared/esl_student_photos": typeof shared_esl_student_photos;
  "shared/esl_timetable": typeof shared_esl_timetable;
  "shared/esl_violations": typeof shared_esl_violations;
  "shared/esl_white_slips": typeof shared_esl_white_slips;
  "shared/esl_wizard_types": typeof shared_esl_wizard_types;
  "shared/evaluation_read_model": typeof shared_evaluation_read_model;
  "shared/evaluation_utils": typeof shared_evaluation_utils;
  "shared/evaluation_week": typeof shared_evaluation_week;
  "shared/games/boss_battle": typeof shared_games_boss_battle;
  "shared/games/brawl_arena": typeof shared_games_brawl_arena;
  "shared/games/curriculum": typeof shared_games_curriculum;
  "shared/games/import_export": typeof shared_games_import_export;
  "shared/games/registry": typeof shared_games_registry;
  "shared/games/road_runner": typeof shared_games_road_runner;
  "shared/games/road_runner_map": typeof shared_games_road_runner_map;
  "shared/games/types": typeof shared_games_types;
  "shared/houses": typeof shared_houses;
  "shared/migration_plan": typeof shared_migration_plan;
  "shared/recentActions": typeof shared_recentActions;
  "shared/restore_plan": typeof shared_restore_plan;
  "shared/slideshow": typeof shared_slideshow;
  "shared/slideshow_drive": typeof shared_slideshow_drive;
  "shared/staff_name": typeof shared_staff_name;
  "shared/student": typeof shared_student;
  "shared/weekly_report_read_model": typeof shared_weekly_report_read_model;
  slideshow: typeof slideshow;
  slideshowDrive: typeof slideshowDrive;
  slideshowUrl: typeof slideshowUrl;
  students: typeof students;
  testAuth: typeof testAuth;
  "testData/weeklyReports": typeof testData_weeklyReports;
  testE2E: typeof testE2E;
  testLifecycle: typeof testLifecycle;
  testSetup: typeof testSetup;
  users: typeof users;
  weekly_report_snapshots: typeof weekly_report_snapshots;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  betterAuth: import("@convex-dev/better-auth/_generated/component.js").ComponentApi<"betterAuth">;
};
