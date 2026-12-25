# ADR-0034: ESL Review Games Architecture

## Status

Accepted

## Context

ESL teachers run whole-class review games using static PowerPoint decks (such as a ~70 MB, 60-slide Brawl Stars template locked to 28 fixed multiple-choice slides, manual digit-click scoreboards, fixed tile-to-reward mappings, and copyrighted artwork). Teachers need to author reusable questions once, share and remix sets with ESL colleagues, mix multiple sets for unit/midterm reviews, run full-viewport projector games with automated turn and score tracking, and eventually plug the same Question Bank into additional game templates (e.g., card-based or board-race templates).

HWIS already separates International (`international`) and ESL (`esl`) departments via `users.departmentRoles` and `requireEslStaff`, uses department-scoped backup/restore allowlists (`ESL_SNAPSHOT_TABLES`), and isolates E2E teardown via `e2eTag`.

## Decisions

1. **Department-ready `game_*` tables, ESL-only access for v1**:
   Tables (`game_sets`, `game_questions`, `game_media_refs`, `game_presets`, `game_sessions`) use neutral `game_*` names and store `department: 'esl'`. All backend access passes through one centralized seam (`requireGameAccess`, wrapping `requireEslStaff` with `isEslAdmin` moderator rights for shared sets). Opening the module to International later requires relaxing that seam and routing without migrating tables.

2. **Explicit exclusion from `ESL_SNAPSHOT_TABLES`**:
   All `game_*` tables stay outside `ESL_SNAPSHOT_TABLES` so rolling back an ESL roster or schedule import never wipes teacher-authored Question Sets, presets, or live games. Portable per-set JSON export/import provides teacher-controlled backups, and `e2eTag` indexes + `testLifecycle.ts` teardown clean up E2E fixtures.

3. **Decoupled `GameTemplate` contract & template-agnostic Question Bank**:
   `game_sets` and `game_questions` hold zero template-specific fields. A typed `GameTemplateDefinition<TConfig, TState>` registry declares compatible question kinds, sizing rules, and setup/play renderers. **Brawl Arena** is the sole playable v1 template. Persisted template configs and states use strongly typed discriminated unions with zero `v.any()`.

4. **O(1) reference-counted image storage (`game_media_refs`)**:
   Remixed Question Sets and snapshotted Live Sessions share existing Convex `_storage` IDs instead of duplicating blobs. Deleting a question, set, or session removes its `game_media_refs` rows and calls `ctx.storage.delete(storageId)` only when no reference row remains for that `storageId`.

5. **Launch-time Live Session snapshots & compact Undo stack**:
   `game_presets` (Saved Games) store live `setIds` so typo fixes flow into future launches. `game_sessions` (Live Sessions) snapshot drawn questions (with MC option display order frozen once at launch unless `keepOptionOrder` is set), media references, and assigned mini-games so mid-game set edits or deletions never break paused multi-period sessions. Undo frames store only team scores, active turn index, used tile indices, and a short description (capped at 15 frames) to prevent document bloat.

6. **Single-mutation gameplay & client-side animations / synthesized audio**:
   Each teacher/player click runs one atomic Convex mutation that determines the deterministic outcome. Smooth animations (wheel spin, goalie dive, hoop shot, river hops, confetti) run purely client-side so refreshes never lose state or double-score. Original Brawl-inspired SVG vector mascots (13) and a Web Audio API SFX synthesizer replace all copyrighted Supercell artwork and audio assets.

## Consequences

- Zero copyrighted Supercell assets and zero new runtime dependencies (reuses existing `xlsx` for Kahoot/spreadsheet import).
- ESL roster/schedule restores remain isolated from teacher-authored games.
- Future templates (e.g., Exploding Kittens-style or Board Race) plug into the registry without changing `game_sets` or `game_questions`.
- Opening the module to International later requires updating one auth helper, route gating, and department filters rather than migrating database tables.
