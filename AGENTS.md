Project guidelines:

- use bun for the package manager
- use `bun add` instead of manually editing the pagckage.json when instlaling new packages
- use modern svelte and sveltekit patterns and primitives
- avoid `as any` at all costs, try to infer types from functions as much as possible
- every svelte component should have `lang="ts"`
  = after making changes t convex, run `bun run convex:gen` to generate the new api
- use the convex service for calling convex queries, actions, and mutations from the backend
- use tailwindcss for styling whenever possible
- run `bun run lint` to check for linting errors, `bun run format`, and `bun run heck` to check for errors after making changes.
- use `bun run test:ai` instead of raw `bunx playwright test` to save tokens when analyzing e2e test results
- viteplus (`vp`) commands are available: `vp lint .`, `vp fmt .`, `vp fmt --check .`, `vp test run`, `vp test run src/convex`, `vp test run --config vitest.component.config.ts`, `vp build`, `vp preview`, `vp dev`

You are able to use the Svelte MCP server, where you have access to comprehensive Svelte 5 and SvelteKit documentation. Here's how to use the available tools effectively:

## Available MCP Tools:

### 1. list-sections

Use this FIRST to discover all available documentation sections. Returns a structured list with titles, use_cases, and paths.
When asked about Svelte or SvelteKit topics, ALWAYS use this tool at the start of the chat to find relevant sections.

### 2. get-documentation

Retrieves full documentation content for specific sections. Accepts single or multiple sections.
After calling the list-sections tool, you MUST analyze the returned documentation sections (especially the use_cases field) and then use the get-documentation tool to fetch ALL documentation sections that are relevant for the user's task.

### 3. svelte-autofixer

Analyzes Svelte code and returns issues and suggestions.
You MUST use this tool whenever writing Svelte code before sending it to the user. Keep calling it until no issues or suggestions are returned.

### 4. playground-link

Generates a Svelte Playground link with the provided code.
After completing the code, ask the user if they want a playground link. Only call this tool after user confirmation and NEVER if code was written to files in their project.

## Testing

### Pure Unit Tests (Node / Vitest)

Pure TypeScript and DOM-free unit tests live under `tests/unit/` (mirroring `lib/` and `routes/`), alongside `scripts/**/*.test.ts` and `src/convex/**/*.test.ts`. They run in Node / edge-runtime via `vitest.config.ts` without booting Chromium:

```bash
bun run test:unit
```

### Browser Component Tests (vitest-browser-svelte)

Svelte component and route tests live under `tests/` (excluding `tests/unit/`) and run in real Chromium via `vitest.component.config.ts`:

```typescript
import { page } from 'vite-plus/test/browser';
import { describe, it, expect, vi, beforeEach } from 'vite-plus/test';
import { render } from 'vitest-browser-svelte';
import { createConvexQueryRouter, queryResult } from '$src/../tests/mocks/convex';

const mockUseQuery = vi.fn();

vi.mock('convex-svelte', () => ({
	useQuery: (...args: unknown[]) => mockUseQuery(...args),
	useConvexClient: vi.fn(() => ({
		mutation: vi.fn().mockResolvedValue(undefined),
		query: vi.fn().mockResolvedValue({})
	}))
}));

import StudentsPage from '$src/routes/admin/students/+page.svelte';

describe('Students Page', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockUseQuery.mockImplementation(createConvexQueryRouter({ 'students:list': queryResult([]) }));
	});

	it('filters students and submits mutations', async () => {
		await render(StudentsPage);
		// Assert real behavior: auth gates, query wiring, filtering, dialogs, and mutations
	});
});
```

**Key principles:**

1. Use semantic locators (`getByRole()`, `getByPlaceholder()`, `getByText()`, `getByTestId()`) and await browser assertions (`await expect.element(...).toBeInTheDocument()`)
2. Test real behavior — auth gates, query routing, filtering, dialogs, and mutations — not pure "heading/button exists" static smoke checks
3. Route mocked Convex queries by function name using `createConvexQueryRouter` from `tests/mocks/convex.ts` instead of positional `mockReturnValueOnce`
4. Keep pure-TS / DOM-free tests in `tests/unit/` so they run in Node instead of Chromium
5. Prefer semantic/ARIA/state assertions over raw Tailwind utility class checks

**Running:**

```bash
bun run test:component
```

### Server Unit Tests (convex-test)

Unit tests use `convex-test` library for fast, deterministic testing of Convex functions without network calls.

```bash
# Run all unit tests
bunx vitest run

# Run only students tests
bunx vitest run src/convex/students.test.ts

# Run only categories tests
bunx vitest run src/convex/categories.test.ts
```

**Test files location:** `src/convex/{students,categories}.test.ts`

**Key patterns:**

- Each test gets a fresh mock database
- Use `t.mutation()` to call mutations
- Use `t.query()` to call queries
- Use `t.run()` to directly insert data into the mock database
- Foreign keys (like `teacherId`) need valid IDs created via `t.run()`

### E2E Tests (Playwright)

E2E tests run against a live Convex dev server.

```bash
# Run all e2e tests
bunx playwright test e2e

# Run specific test file
bunx playwright test e2e/students.spec.ts

# Run with single worker (more stable)
bunx playwright test e2e/students.spec.ts --workers=1
```

**Recommended patterns:**

1. Import data helpers from `e2e/convex-client.ts`:
   - `createStudent()`, `createCategory()`, `cleanupTestData()`, etc.

2. Always wait for hydration:

   ```typescript
   await page.waitForSelector('body.hydrated');
   ```

3. Use web-first assertions (auto-retry for Convex reactivity):
   ```typescript
   await expect(page.getByText('New Data')).toBeVisible();
   ```

**Convex Reactivity Pattern:**

When testing mutations that create data:

1. **After creating data via UI form**, the list should update automatically via Convex reactivity:

   ```typescript
   // After submitting form and dialog closes
   await expect(page.locator('[role="dialog"]').first()).not.toBeVisible();

   // Wait for new data to appear (Convex reactivity)
   await expect(page.getByText(englishName)).toBeVisible();
   ```

2. **IMPORTANT: Reset filters** - If you previously filtered the list (e.g., by grade),
   the new student might not appear in filtered results. Clear filters first:

   ```typescript
   const searchInput = page.getByPlaceholder('Search by name or student ID...');
   await searchInput.fill('');
   const statusFilter = page.getByLabel('Filter by status');
   await statusFilter.selectOption('');
   // Now the new student will be visible
   await expect(page.getByText(englishName)).toBeVisible();
   ```

3. **When creating data via API** (convex-client.ts), the UI won't auto-update.
   Use web-first assertions to poll for the data:
   ```typescript
   await createStudent({ studentId, englishName, grade: 10 });
   // UI updates via Convex reactivity - use polling assertion
   await expect(page.getByText(englishName)).toBeVisible();
   ```

**Avoid:**

- `page.waitForTimeout()` - use web-first assertions with timeout instead
- `page.reload()` - only use if absolutely necessary; prefer web-first assertions
- `window.e2e.*` - use imports from `convex-client.ts`

## Tailwind CSS Conventions

When using Tailwind CSS for sizing, prefer the `size-*` utility classes over separate `w-*` and `h-*` classes when setting both width and height to the same value:

```html
<!-- Preferred -->
<div class="size-4">Icon</div>

<!-- Avoid -->
<div class="h-4 w-4">Icon</div>
```

This applies to icons, buttons, avatars, and any other elements where width equals height.

### Anchored popovers

Elements positioned with CSS anchor positioning that can flip via
`position-try-fallbacks` must not paint their border or shadow with
`border`/`border-*`, `shadow-*` or `ring-*` utilities. WebKit drops the
`@property`-registered `--tw-*` variables while a `@position-try` rule is
active, so the border and shadow vanish exactly in the flipped state (and look
clipped). Use arbitrary **properties** instead — `[border:1px_solid_var(--border)]`
and `[box-shadow:…]` — as `src/lib/components/esl/AnchoredPanel.svelte`
does. Arbitrary _values_ (`border-[1px]`, `shadow-[…]`) do not help. See
`docs/adr/0031-anchored-popovers-must-not-use-tw-vars.md`.

### Running All Tests

```bash
# Run browser unit tests (locator pattern, real Chromium)
bunx vitest run --config vite.config.ts

# Run server unit tests (convex-test)
bunx vitest run src/convex/*.test.ts

# Run e2e tests (requires dev server running)
bun run test:e2e

# Run unit tests then e2e tests
bun run test:all
```

<!-- BEGIN:convex-agent-rules -->

## This is NOT the Convex you know

<!-- prettier-ignore -->
This version of Convex may differ from your training data: APIs, conventions and
recommended components may all have changed. Before writing any Convex code,
read `node_modules/convex/docs/what-to-use-when.md` first, then the relevant
guide in `node_modules/convex/docs/`. They match the installed version.

`node_modules/convex/docs/index.md` lists every page.

`npx convex dev` adds this block back if it's removed, so commit it with your
work.

<!-- To turn this off, run npx convex ai-files disable. -->
<!-- END:convex-agent-rules -->

## AI Test Result Compressor

When analyzing test results, use `bun run test:ai` instead of raw Playwright commands to save tokens. This runs the full e2e suite through a compressor that strips pass/setup/cleanup noise and outputs only failures with structured details:

```
# All pass → one line
All 114 tests passed.

# Failures → compressed per-failure block with locator/timeout/expected/received
## Failures (2/114)

### suite › test name
`e2e/file.spec.ts:42`
- Error: expect(locator).toBeVisible() failed
  Locator: `getByTestId('admin-users.root')`
  Timeout: 5000ms
  at `e2e/file.spec.ts:45:18`
```

**Usage:**

```bash
# Full suite
bun run test:ai

# Targeted subset
bun run test:ai -- --project=chromium-parallel
bun run test:ai -- --grep="@smoke"
bun run test:ai -- e2e/students/ e2e/categories.spec.ts
```

**Token savings:** ~500 lines of raw output → 1–15 lines.

The compressor lives in `scripts/test-compressor.ts` and is tested via `bunx vitest run scripts/test-compressor.test.ts --config vite.config.ts`.

## Agent skills

### Issue tracker

GitHub Issues (this repo uses GitHub Issues). See `docs/agents/issue-tracker.md`.

### Triage labels

Default five-role vocabulary: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout: `CONTEXT.md` at repo root, ADRs in `docs/adr/`. See `docs/agents/domain.md`.
