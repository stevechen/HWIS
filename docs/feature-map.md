# HWIS Feature Map

User-facing inventory of every active route, role gate, interactive surface, and verification proof criterion. Used by humans and agents to navigate the app and run targeted UI reviews with `bun run verify:ui`.

## Quick Usage

```bash
# Single route (default: chromium, desktop 1440x900, screenshot enabled)
bun run verify:ui -- --route /evaluations --role teacher --snapshot

# Route group across Chromium or WebKit
bun run verify:ui -- --group admin --strict
bun run verify:ui -- --group webkit-sensitive --browser webkit --snapshot

# TV displays at 1920x1080
bun run verify:ui -- --group displays --viewport tv

# Mobile check on teacher evaluation flow
bun run verify:ui -- --group teacher --viewport mobile --snapshot

# Re-mint e2e/.auth/*.json before capturing authenticated routes
bun run verify:ui -- --refresh-auth --group all --strict

# See all flags
bun run verify:ui -- --help
```

Artifacts are written to `.verify-artifacts/<timestamp>/` (gitignored and lint-ignored).

---

## Public & Auth (`--group public`)

| Route          | Role   | How Users Reach It                               | Key Interactive Surfaces                                                       | Proof Criteria                                                              |
| -------------- | ------ | ------------------------------------------------ | ------------------------------------------------------------------------------ | --------------------------------------------------------------------------- |
| `/`            | `anon` | Direct visit or root redirect                    | Role-aware landing redirect into `/login`, `/evaluations`, `/esl`, or `/admin` | Redirects cleanly without console errors; no flash of wrong department      |
| `/login`       | `anon` | Signed-out redirect or Sign In link              | Google OAuth sign-in button, brand mark (`size-5` Google icon)                 | Card centered on desktop & mobile, button clickable, domain notice readable |
| `/rejected`    | `anon` | Unauthorized/pending OAuth redirect              | Status explanation, sign-out / retry link                                      | Clear message, zero layout overflow                                         |
| `/privacy`     | `anon` | Footer / login link                              | Static privacy policy content                                                  | Readable typography on desktop & mobile                                     |
| `/terms`       | `anon` | Footer / login link                              | Static terms of service content                                                | Readable typography on desktop & mobile                                     |
| `/setup`       | `anon` | First-run onboarding                             | Initial account setup flow                                                     | Renders state clearly without unhandled errors                              |
| `/admin-setup` | `anon` | First-run admin bootstrap                        | Admin bootstrap confirmation                                                   | Renders state clearly without unhandled errors                              |
| `/test-auth`   | `anon` | Manual diagnostic route (not linked in main nav) | Connection, auth endpoint, and role-access diagnostic buttons                  | Loads env status panel cleanly; dev/QA only                                 |

## International Teacher Evaluations (`--group teacher`)

| Route                              | Role      | How Users Reach It                                   | Key Interactive Surfaces                                                                                 | Proof Criteria                                                                       |
| ---------------------------------- | --------- | ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `/evaluations`                     | `teacher` | Default landing for International staff              | Teacher evaluation history, filter/search controls, timeline, quick-new link                             | Shows 10× display scale points (ADR-0027), filters responsive, no clipping on mobile |
| `/evaluations/new`                 | `teacher` | Header nav / "New Evaluation" CTA                    | Student selector, category picker, merit/demerit point buttons (`+/-10`, `+/-20`), details input, submit | Buttons accessible with canonical `point-*` test IDs, clear validation states        |
| `/evaluations/student/[studentId]` | `teacher` | Clicking a student from `/evaluations` or admin list | Student point timeline, summary metrics, edit/delete dialogs (locked after Monday 00:00 per ADR-0001)    | Timeline readable, locked-week state unambiguous, error state renders cleanly        |

## International Admin (`--group admin`)

| Route                   | Role    | How Users Reach It         | Key Interactive Surfaces                                                                            | Proof Criteria                                                                       |
| ----------------------- | ------- | -------------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `/admin`                | `admin` | Top nav "Admin" link       | Section card grid linking to every admin module (`size-5` icons), seed status indicator             | All cards aligned, role-gated super cards hidden for non-super admins                |
| `/admin/evaluations`    | `admin` | `/admin` card              | Infinite-scroll timeline, student/teacher filters, show-unenrolled & show-teacher-name toggles      | Filters reset pagination cleanly, sticky/toast summary accurate                      |
| `/admin/students`       | `admin` | `/admin` card              | Search, grade/house/status/class filters, sortable table, create/edit/delete/import dialogs         | Pagination sentinel loads cleanly, house sort order matches CONTEXT.md               |
| `/admin/classes`        | `admin` | `/admin` card              | Grade/class roster table, create/edit/delete class dialogs, protected class badges (`1`, `IB`)      | Protected classes cannot be deleted; bare-grade vs numbered display matches ADR-0017 |
| `/admin/categories`     | `admin` | `/admin` card              | Category list, CAS tags, merit/demerit criteria editor, create/edit/delete dialogs                  | Toast notifications clear properly, criteria readable                                |
| `/admin/houses`         | `admin` | `/admin` card              | House roster/overview for Heracles, Wukong, Ixbalam, Setna                                          | House colors/emblems consistent across light & dark mode                             |
| `/admin/house-events`   | `admin` | `/admin` card              | Event-point ledger, add/edit/delete form (10× display input → 1× stored)                            | Form validates decimals and renders 10× without float noise                          |
| `/admin/users`          | `admin` | `/admin` card              | Pending approval queue, active/disabled users, role management (`super` promotion gated)            | Non-super admin cannot promote/demote `super`                                        |
| `/admin/weekly-reports` | `admin` | `/admin` card              | Completed-week snapshot list, detail dialog, CSV export (canonical 1× scale exception per ADR-0027) | Hides in-progress week; 1× scale clearly labeled                                     |
| `/admin/leaderboards`   | `admin` | `/admin` card              | Theme switcher, thumbnail capture/preview cards, board configuration                                | Thumbnails load cleanly without iframe thrashing                                     |
| `/admin/slideshow`      | `admin` | `/admin` card              | Playlist editor, Drive sync controls, URL slides, schedule editor, display pairing & power controls | Forms usable, paired displays status readable                                        |
| `/admin/audit`          | `super` | `/admin` card (super-only) | Audit log table, column chooser (localStorage), spinner/empty states                                | Only accessible to `super`; column toggles persist                                   |
| `/admin/backup`         | `admin` | `/admin` card              | Emergency (Tier-A) and records (Tier-B) snapshots, restore & Drive status                           | Destructive restore controls guarded with confirmation dialogs                       |
| `/admin/academic`       | `admin` | `/admin` card              | Year-end grade advancement & migration preview/trigger (ADR-0006)                                   | Preview clear, confirmation gate prominent                                           |
| `/admin/diagnostics`    | `admin` | `/admin` card              | System health / diagnostics summary                                                                 | Displays metrics cleanly with zero console errors                                    |

## TV Displays & Leaderboards (`--group displays`, recommend `--viewport tv`)

| Route                            | Role   | How Users Reach It         | Key Interactive Surfaces                                                  | Proof Criteria                                                         |
| -------------------------------- | ------ | -------------------------- | ------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `/leaderboard/houses`            | `anon` | Kiosk URL / admin preview  | TV-scaled 4-house board with active theme, activity feed, emblems         | Fills 1920×1080 with zero scrollbars, readable from classroom distance |
| `/leaderboard/classes`           | `anon` | Kiosk URL / admin preview  | TV-scaled class board sorted alphabetically with dense 1st/2nd/3rd badges | Fills 1920×1080 cleanly, all classes visible without overflow          |
| `/display/slideshow`             | `anon` | Raspberry Pi kiosk browser | Pairing code standby screen, media player, scheduled powered-off screen   | Pairing code legible at distance; no overflow (`overflow: hidden`)     |
| `/display/proto-seasonal-themes` | `anon` | Design prototype route     | Seasonal theme preview harness                                            | Renders theme variants without JS errors                               |

## ESL Teacher Workspace (`--group esl-teacher`)

| Route                      | Role      | How Users Reach It                    | Key Interactive Surfaces                                                                                                                                                                                                             | Proof Criteria                                                                     |
| -------------------------- | --------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| `/esl`                     | `teacher` | Department switcher / ESL landing     | ESL home navigation & quick links                                                                                                                                                                                                    | Department-scoped nav visible, no International clutter                            |
| `/esl/classroom`           | `teacher` | ESL nav "Classroom"                   | Class card list                                                                                                                                                                                                                      | Links open class workspace                                                         |
| `/esl/classroom/[classId]` | `teacher` | Selecting a class on `/esl/classroom` | Live board, 3D scene, character picker, random picker, group maker, games drawer, private tabs (grades, demerits, white slips). **WebKit-sensitive (ADR-0031):** `.grade-math-preview` anchored popover in `PrivateGradesTab.svelte` | Popover border/shadow intact when flipped above trigger in WebKit; overlays usable |
| `/esl/schedule`            | `teacher` | ESL nav "Schedule"                    | Weekly schedule table                                                                                                                                                                                                                | Clear period/day/room alignment                                                    |
| `/esl/schedule/calendar`   | `teacher` | ESL schedule tab                      | Teacher calendar & class selector menu. **WebKit-sensitive (ADR-0031):** `<AnchoredPanel>` class menu in `TeacherCalendar.svelte`                                                                                                    | Menu border/shadow intact when flipped in WebKit; Escape returns focus to trigger  |
| `/esl/slips`               | `teacher` | ESL nav "Slips"                       | Violation & white-slip workspace, signature upload, print sheet preview                                                                                                                                                              | Print preview aligned; drafts persist per user                                     |

## ESL Review Games (`--group games`)

| Route                         | Role      | How Users Reach It             | Key Interactive Surfaces                                                        | Proof Criteria                                                |
| ----------------------------- | --------- | ------------------------------ | ------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| `/esl/games`                  | `teacher` | ESL nav "Games"                | Question set library, create/launch buttons                                     | Cards legible, empty/populated states clear                   |
| `/esl/games/launch`           | `teacher` | Launch CTA from `/esl/games`   | Game mode selector (Brawl Arena, Road Runner), class/team setup                 | All setup controls accessible without clipping                |
| `/esl/games/sets/new`         | `teacher` | "New Set" CTA on `/esl/games`  | Question set editor, saved notice timer                                         | Inline validation & save confirmation clear                   |
| `/esl/games/sets/[setId]`     | `teacher` | Clicking a set on `/esl/games` | Question set editor & question management                                       | Edits persist cleanly, layout balanced                        |
| `/esl/games/play/[sessionId]` | `teacher` | Launching a game session       | Fullscreen board grid, question stage, mini-games, 3D spotlight, victory podium | Fits viewport cleanly (`size-full`), readable on projector/TV |

## ESL Admin & Wizard (`--group esl-admin`)

| Route                             | Role       | How Users Reach It  | Key Interactive Surfaces                                                                                                                                                            | Proof Criteria                                                                            |
| --------------------------------- | ---------- | ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `/esl/admin`                      | `esladmin` | ESL Admin nav link  | ESL admin dashboard                                                                                                                                                                 | Gated to `esladmin`; cards link cleanly                                                   |
| `/esl/admin/classes`              | `esladmin` | `/esl/admin`        | Class cards, schedule editor, availability editor, mirror confirmation. **WebKit-sensitive (ADR-0031):** `<AnchoredPanel>` in `AvailabilityDialog`, `ClassCard`, and `ScheduleCell` | All 3 anchored popovers retain borders & shadows when flipped in WebKit                   |
| `/esl/admin/students`             | `esladmin` | `/esl/admin`        | ESL student admin table, move-student dialog, roster import                                                                                                                         | Search/filter responsive, dialogs focus cleanly                                           |
| `/esl/admin/users`                | `esladmin` | `/esl/admin`        | ESL staff list & role controls                                                                                                                                                      | Role badges accurate                                                                      |
| `/esl/admin/users/[userId]`       | `esladmin` | Clicking staff row  | Individual availability & weekly schedule dialogs                                                                                                                                   | Dialog grids align cleanly                                                                |
| `/esl/admin/semesters`            | `esladmin` | `/esl/admin`        | Semester list & wizard entry CTA                                                                                                                                                    | Lists terms clearly                                                                       |
| `/esl/admin/semesters/[slug]`     | `esladmin` | Clicking a semester | Semester overview & edit entry                                                                                                                                                      | Shows dates/events cleanly                                                                |
| `/esl/admin/semesters/new/wizard` | `esladmin` | "New Semester" CTA  | 5-step semester setup wizard, inline gov holiday import, calendar preview & edit popover. **WebKit-sensitive (ADR-0031):** `Step5Panel` edit popover                                | Step progression clear; edit popover keeps border/shadow when flipped above row in WebKit |
| `/esl/admin/backup`               | `esladmin` | `/esl/admin`        | ESL backup/restore controls                                                                                                                                                         | Destructive controls guarded                                                              |

## WebKit-Sensitive Preset (`--group webkit-sensitive`)

Expands to the 4 routes with CSS anchor positioning / `@position-try` fallbacks documented in [ADR-0031](./adr/0031-anchored-popovers-must-not-use-tw-vars.md):

- `/esl/admin/classes` (`esladmin`)
- `/esl/schedule/calendar` (`teacher`)
- `/esl/admin/semesters/new/wizard` (`esladmin`)
- `/esl/classroom/[classId]` (`teacher` — pass an explicit `--route` with a real `classId` when reviewing a live class)

Note: Dynamic routes (`/evaluations/student/[studentId]`, `/esl/classroom/[classId]`, `/esl/admin/users/[userId]`, `/esl/admin/semesters/[slug]`, `/esl/games/sets/[setId]`, `/esl/games/play/[sessionId]`) are excluded from default group runs unless passed explicitly via `--route <resolved-path>`.
