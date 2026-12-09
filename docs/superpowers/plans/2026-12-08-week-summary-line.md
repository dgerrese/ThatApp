# #30 — Week's rows show the ticket summary: Implementation Plan

**Date:** 2026-12-08
**Supersedes:** nothing (moves #29's dialog-time lookup, `2026-12-08-week-summary.md` Task 5, to paint time)
**Superseded by:** nothing

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every Week row shows its ticket summary as a muted second line beneath the key, and a row with no cached summary is looked up once when the grid draws.

**Architecture:** `week-grid.ts` draws the summary line inside the Ticket `th` and grows body rows to 58px. It takes the set of rows whose lookup is still running, and draws "Loading…" for those. `views/week.ts` owns the lookups: a map of settled summaries and a map of in-flight promises, both living as long as the mount. `paintingFor` fills settled summaries into the rows, so a re-read never searches again and the dialog gets the same text. A dialog opened mid-lookup fills in from the same promise through #29's `showSummary`.

**Tech Stack:** vanilla TypeScript, Tailwind v4, `node --test` with happy-dom, Playwright (Firefox and Chromium).

**Spec:** GitHub issue #30 (`gh issue view 30 --comments`). Its Design and Acceptance criteria were settled with the owner on 2026-11-04 and are not reopened. The approved drawing is option A of `/home/dion/Projects/personal/ThatApp/.superpowers/brainstorm/48100-1793790116/content/week-summary-v2.html` (git-ignored, on the owner's machine; read it, never edit it). It is the second table on the page, captioned "A — summary beneath the key". Its CSS is `.m-sum` and `tr.m-two`, near line 364. Background: #29's plan `docs/superpowers/plans/2026-12-08-week-summary.md`, `docs/superpowers/specs/2026-09-03-today-and-week-design.md` (Week), `docs/superpowers/specs/2026-08-20-visual-design-language.md`, `docs/superpowers/prototypes/2026-09-03-app-prototype.html`.

Readings this plan takes where the ticket leaves a choice, for the owner to reverse:

- **An empty summary is still a Tab stop.** Today's `summarySpan` (`that-ticket-row.ts`) is a Tab stop whether or not it has text, so the Tab order never shifts with data. Week does the same. The ticket says "adds one Tab stop per row" and does not exempt empty rows.
- **The cut-text tooltip opens below** (`cutTextTooltip(id, text, true)`). The row stacks the key over the summary, the same shape as the search panel's result rows, which pass `below` for that reason (CB#143 task 7).
- **A lookup that fails or finds nothing settles as empty and is not retried while the view is mounted.** This is what `fetchOffListInfo` does. A remount (a week change or a navigation) starts with empty maps, so the lookup runs again.

## Global Constraints

- Docker only: no Go, Node or npm on the host. Use `make` targets, or `docker compose run --build --rm --no-deps web …`. The worktree's `.env` sets `COMPOSE_PROJECT_NAME=thatapp-autopilot` and `THAT_PORT=8091`. Use 8091 for the dev stack, never the default port.
- Vanilla TypeScript with `strict` and `noUncheckedIndexedAccess`. No `any`, no `as any`, no non-null assertion.
- Tailwind v4 utilities only. Light DOM only.
- A node test asserts on a value read from an element (`=== null`, `.textContent`, `getAttribute`), never on the element itself (CB#206).
- TDD with mutation. Prove every new assertion: break the code it guards, watch the test fail, then restore the code. Each task's report names every mutation and its result.
- The drawing's values, verbatim: the summary line is `display: block; max-width: 300px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; color: var(--ink-muted); margin-top: 2px; padding-left: 15px`, and a body row is `height: 58px`. The companion frame sets `box-sizing: border-box` on everything, so the 300px includes the 15px padding. Tailwind's preflight does the same, so `max-w-[300px] pl-[15px]` matches the drawing. Line height is the 1.5 the frame's body sets.
- The summary is plain text: never `innerHTML`, never a link, never a button. The key still opens Jira.
- Keep the `week-grid.ts` edits to the Ticket `th`, the row heights and `weekGrid`'s signature. #31 (weekend columns) edits the same file next. Do not build #31.
- Few comments. Remove the stale ones this ticket makes stale. Do not narrate.
- Subagents commit and never push. If `git commit` fails on signing, retry with `git -c commit.gpgsign=false commit …` and carry on.

## Review Focus

1. **A lookup lands while keyboard focus is in the grid.** Each landing replaces the whole grid, so focus on a cell, a key or the summary stop drops to `body`. Today's off-list section repaints the same way (`renderOffListSection` replaces the section), so this plan matches Today and does not build a focus restore. The window is the time one exact-key search takes. Report it to the owner as a known limit. No test.
2. **A lookup lands after a re-read failed.** The grid shows the error alert and `painted` is `null`. The landing must not paint the stale week over the alert. Pinned in Task 2 ("a lookup that lands after a failed re-read leaves the alert").
3. **A cell is opened while its row's lookup is running.** The dialog must get the summary when the lookup lands, and never "Loading…". Pinned in Task 2 ("a dialog opened mid-lookup fills in from the same lookup").
4. **A summary holding markup** (`<b>x</b>`). The grid line and the tooltip set `textContent`. Pinned in Task 2's lookup e2e, which returns markup and asserts the literal text in the row.
5. **An e2e stub row with an empty summary.** Since Task 2, such a row fires `/api/issues/search` at paint, not on click. Every spec that stubs `/api/week` must give its rows a non-empty summary, or route the search. Task 2 Step 1 greps for them.

---

### Task 1: The grid draws the summary line

**Files:**
- Modify: `web/src/week-grid.ts` (`weekGrid`, `gridTable`'s body loop, the two `h-[46px]` in `gridTable` and `ticketCell`, the one in `totalCell`)
- Test: `web/src/week-grid.test.ts`
- Test: `.claude/e2e/tests/week.spec.ts` (the 46px test near line 1387, a new `test.describe("the summary line")`)
- Test: `.claude/e2e/tests/table-keys.spec.ts` (Week block, from line 421)

**Interfaces:**
- Produces: `export function ticketKey(instanceId: number, issueKey: string): string`, moved from `views/week.ts` into `week-grid.ts` unchanged (`${instanceId}:${issueKey}`). `views/week.ts` imports it from here.
- Produces: `weekGrid(rollup: WeekRollup, failures: Failures, openEntry: (ticket: EntryTicket) => void, loading: ReadonlySet<string> = new Set()): HTMLElement`. `loading` holds the `ticketKey`s of rows whose lookup is still running.
- DOM contract that Task 2's e2e relies on: the summary line is `span[id^="that-week-summary-"]` inside the row's `th`. Its cut-text tooltip is `that-tooltip[for=<that id>]`.

- [ ] **Step 1: Write the failing unit tests** in `week-grid.test.ts`. Add a helper `summaryOf(grid, rowIndex)` that returns the row's `th span[id^="that-week-summary-"]`, and asserts it exists, as `cellButton` does.

```ts
test("the summary renders beneath the key as a Tab stop", () => {
  const grid = weekGrid(rollup([row({ summary: "Ship the thing" })]), noFailures(), noop);
  const line = summaryOf(grid, 0);
  assert.equal(line.textContent, "Ship the thing");
  assert.equal(line.getAttribute("tabindex"), "0");
  assert.equal(line.tagName, "SPAN");
  // after the dot-and-key holder, inside the same th
  assert.equal(line.previousElementSibling?.querySelector("a")?.textContent, "ABC-1");
  for (const name of ["block", "max-w-[300px]", "truncate", "pl-[15px]", "mt-[2px]", "text-sm/[1.5]", "text-ink-muted"]) {
    assert.equal(line.classList.contains(name), true, name);
  }
});

test("an empty summary renders no text and no tooltip, and stays a Tab stop", () => {
  const grid = weekGrid(rollup([row({ summary: "" })]), noFailures(), noop);
  const line = summaryOf(grid, 0);
  assert.equal(line.textContent, "");
  assert.equal(line.getAttribute("tabindex"), "0");
  assert.equal(grid.querySelector(`that-tooltip[for="${line.id}"]`), null);
});

test("a summary gets its cut-text tooltip, opening below", () => {
  const long = "Timesheet export drops the last day of the month when the month ends on a Sunday";
  const grid = weekGrid(rollup([row({ summary: long })]), noFailures(), noop);
  const line = summaryOf(grid, 0);
  const tooltip = grid.querySelector(`that-tooltip[for="${line.id}"]`);
  assert.equal(tooltip?.textContent, long);
  assert.equal(tooltip?.hasAttribute("when-cut"), true);
  assert.equal(tooltip?.hasAttribute("wrap"), true);
  assert.equal(tooltip?.hasAttribute("below"), true);
});

test("a row whose lookup is running reads Loading…, and only that row", () => {
  const grid = weekGrid(
    rollup([row({ issueKey: "ABC-1" }), row({ issueKey: "ABC-2" })]),
    noFailures(),
    noop,
    new Set(["1:ABC-1"]),
  );
  assert.equal(summaryOf(grid, 0).textContent, "Loading…");
  assert.equal(summaryOf(grid, 1).textContent, "");
});

test("each summary line has its own id", () => {
  const grid = weekGrid(rollup([row({ issueKey: "ABC-1", summary: "a" }), row({ issueKey: "ABC-2", summary: "b" })]), noFailures(), noop);
  assert.notEqual(summaryOf(grid, 0).id, summaryOf(grid, 1).id);
});
```

Also extend "a cell opens the entries dialog for its own ticket and day": draw it with `loading` holding the row's key and `summary: ""`, and assert the opened ticket's `summary` is `""`, never `"Loading…"`.

- [ ] **Step 2: Run them and watch them fail**

Run: `make test-web`
Expected: the new tests FAIL (no `that-week-summary-` span).

- [ ] **Step 3: Implement in `week-grid.ts`**

- Move `ticketKey` here and export it. Add `loading` to `weekGrid` and pass it through to `gridTable`.
- In the body loop, after `holder`, build `summaryLine(text: string): HTMLElement` as a `span` with id `that-week-summary-${++weekSummarySequence}`, `tabIndex = 0`, the classes from the test, and `textContent = text`. The text is `"Loading…"` when `loading.has(ticketKey(row.instanceId, row.issueKey))`, otherwise `row.summary`. Append `cutTextTooltip(line.id, row.summary, true)` only when the row is not loading and `row.summary !== ""`.
- An empty line must keep its line box, so the key sits where it sits on a row with a summary. Add `min-h-[1lh]` to the span. Task 1's e2e measures this. Keep the unit-test class list as written, plus this one.
- Body row height: `h-[46px]` becomes `h-[58px]` on the row's `th` (`gridTable`), on `ticketCell`'s `td`, and on `totalCell`'s non-foot branch. Tfoot is unchanged.
- `ticketCell` still passes `row.summary` to `openEntry`, never the shown text.

- [ ] **Step 4: Run them and watch them pass**

Run: `make test-web`
Expected: PASS.

- [ ] **Step 5: Write the e2e for what the unit tests cannot see** in `week.spec.ts`. Change the 46px test near line 1387 to 58, and rename it to match. Add `test.describe("the summary line")`, using `openWeek`, `rollup`, `row` and `ticketRow`. The stub rows carry option A's summaries ("Rebuild the worklog sync queue", "Timesheet export drops the last day of the month", …):

- **"the line sits beneath the key, lined up with the key text, at 13px in ink-muted"**: the summary's `getBoundingClientRect().left` equals the key link's left within 0.5px. Its top is greater than the key's bottom. Computed `font-size` is `13px`. Computed `color` equals the key link's resting colour (both are ink-muted; read it, never hard-code it). The row is 58px.
- **"a row with an empty summary keeps the two-line height and the key does not move"**: two rows, one with a summary and one with `""`. Route `**/api/issues/search**` to `{ results: [], errors: [] }`. Both rows are 58px. The two key links' offsets from their row's top are equal within 0.5px.
- **"a long summary is cut with an ellipsis, and its full text opens by pointer and by keyboard"**: use a summary of about 120 characters. `scrollWidth > clientWidth` on the line, and its width is no more than 300px. Hover it: the `that-tooltip[for=id]` is visible with the full text. Park the pointer at (0,0), focus the key link, press `Tab`: the line is focused and the tooltip is visible. Press `Tab` again: Monday's cell button is focused.
- **"a short summary opens no tooltip"**: hover "Review the Q3 capacity plan": its tooltip stays hidden (`when-cut`).
- **"the summary is plain text"**: the line has no `a` or `button` ancestor below the `th`, and no `role`. Clicking it opens no `dialog[open]` and no new page (`page.context().pages()` keeps length 1).
- No width test for the day columns. The Ticket column is content-width (`w-[1%]`, nowrap, as the drawing's `.grid th.tk { width: 1% }`), so a 300px line widens it and the day columns share what is left. The ticket says "the day columns keep their width"; Task 4 measures them against option A instead, and reports what it finds.
- **"pinned and zero-time rows draw their line too"**: a stub row with all cells empty (`seconds: 0`, as a pinned row with nothing logged arrives) shows its summary.

The existing Tab-order test near line 1739 goes from the key link with one `Tab` to the Monday trigger. It now needs two presses, key → summary → Monday. Update it, and assert the summary is focused in between.

- [ ] **Step 6: Extend `table-keys.spec.ts`'s Week block** (`weekRow` already carries a summary):

- **"Down from a summary focuses the next row's summary; Up goes back"**, locating each with `weekTicketRow(page, key).locator('[id^="that-week-summary-"]')`.
- **"Down from a key onto a Week row with no URL focuses that row's summary"**: the second row has `url: ""`, so its key is a plain span and the summary is the `th`'s first focusable.

The existing cell and key-link tests must still pass unchanged.

- [ ] **Step 7: Run the e2e**

Run: `make test-e2e E2E_ARGS='tests/week.spec.ts tests/table-keys.spec.ts'`, then `make test-e2e`. The new Tab stop and row height can reach specs beyond these two.
Expected: PASS in `firefox` and `chromium`.

- [ ] **Step 8: Mutations.** Run each one, confirm the named test fails, then restore the code:
- `pl-[15px]` → `pl-0`: "lined up with the key text" fails.
- drop `min-h-[1lh]`: "the key does not move" fails.
- `h-[58px]` → `h-[46px]` on the `th` only: the 58px test fails.
- drop `tabIndex = 0`: the unit Tab-stop test and the keyboard tooltip e2e fail.
- drop `true` (below) from `cutTextTooltip`: the unit tooltip test fails.
- `textContent = row.summary` regardless of `loading`: the Loading unit test fails.
- `openEntry` gets the shown text: the dialog-ticket unit test fails.

- [ ] **Step 9: Commit**

```bash
git add web/src/week-grid.ts web/src/week-grid.test.ts .claude/e2e/tests/week.spec.ts .claude/e2e/tests/table-keys.spec.ts web/src/views/week.ts
git commit -m "feat(week): rows draw the summary beneath the key (#30)"
```

---

### Task 2: Look up a missing summary when the grid draws

**Files:**
- Modify: `web/src/views/week.ts` (`ticketKey` import, `paintingFor`, `paintWeek`, `addTicketToWeek`, the `lookups` controller)
- Modify: `web/src/types.ts:210` (the `WeekRow.summary` comment: "Week looks it up when the grid draws.")
- Test: `.claude/e2e/tests/week.spec.ts` (#29's `test.describe("the dialog's summary")` from line 2691, rewritten)
- Possibly modify: any other `.claude/e2e/tests/*.spec.ts` that stubs `/api/week` (Step 1)

**Interfaces:**
- Consumes: `weekGrid(…, loading)` and `ticketKey` from Task 1. `lookUpIssue(instanceId, issueKey, signal): Promise<IssueHit | undefined>` from `api.ts`. `ThatEntryDialog.showSummary(summary: string): void` from #29, which is a no-op for `""`, for a disconnected dialog, or when a summary is already shown.
- Produces: nothing new for later tasks.

- [ ] **Step 1: Find the stubs that would now search at paint.** Run `grep -ln 'api/week' .claude/e2e/tests/*.spec.ts`. In each file, check that every stub Week row carries a non-empty `summary`. A row without one gets a summary in its fixture, unless the test is about the lookup. List what changed in the report.

- [ ] **Step 2: Rewrite #29's dialog-summary block as `test.describe("the summary lookup")`.** Keep its helpers and `searchHit`. These tests replace #29's:

- **"a row with a summary costs no search"** (kept from #29): count `/api/issues/search` requests through paint and a dialog open. Expect 0.
- **"a row with no cached summary reads Loading…, then its summary, matched on instance and key"**: hold the search route on a gate. Assert the row's summary line reads `Loading…`. Release the gate, answering with #29's two hits: the wrong instance, then `searchHit("RIDGE-1", "<b>Right</b> one")`. The line reads the literal `<b>Right</b> one`. `queries` equals `["RIDGE-1"]`.
- **"a re-read of the week does not search again"**: after the line has resolved, press Refresh and wait for the second `/api/week` response. The search count stays 1. The line still reads the summary.
- **"the dialog shows the same result"**: after the line has resolved, open the row's Monday cell. `#that-entry-dialog-day + #that-entry-dialog-summary` has the same text. The search count stays 1.
- **"a dialog opened mid-lookup fills in from the same lookup"**: gate the search. Open the cell while the line reads `Loading…`. The dialog has no `#that-entry-dialog-summary`, and its text never contains `Loading…`. Release the gate. The dialog's summary line and the row's line both read the hit's summary. The search count is 1.
- **"a lookup that fails or finds nothing leaves the line empty"** (from #29's loop over `fails` and `finds nothing`): the line reads `""` (not `Loading…`). The dialog opens with no summary line and still logs (keep #29's POST count).
- **"a lookup that lands after a failed re-read leaves the alert"**: gate the search. Once the line reads `Loading…`, make the next `/api/week` answer 500 and press Refresh. Wait for the alert. Release the gate. The alert is still shown and no `tbody tr` is drawn.
- **"a lookup that answers after the dialog closed adds nothing and throws nothing"** (kept from #29): keep it. Its meaning is now "a dialog opened mid-lookup and closed before the landing", and its gate already holds the lookup.
- **"a second summary does not stack on the first"** (kept from #29): unchanged.
- In the existing "a row added by search survives once logged, and disappears once abandoned" test, assert that the added row's grid line reads "Draft the onboarding checklist" before anything is logged.
- **"leaving Week mid-lookup throws nothing"**: gate the search, wait for `Loading…`, navigate to Today through the rail, release the gate. No `pageerror` fires.
- **"a row added by search with an empty summary is looked up too"**: route search so that `q=ridge` returns a hit with `summary: ""`, and `q=RIDGE-9001` returns the hit with "Draft the onboarding checklist". Add it to the week. The new row reads `Loading…`, then the summary.

- [ ] **Step 3: Run them and watch them fail**

Run: `make test-e2e E2E_ARGS='tests/week.spec.ts -g "summary lookup"'`
Expected: the Loading, re-read, mid-lookup and alert tests FAIL. Nothing looks up at paint yet.

- [ ] **Step 4: Implement in `views/week.ts`**

- Import `ticketKey` from `../week-grid`, and delete the local copy.
- Beside `lookups`, keep `const summaries = new Map<string, string>()` (settled, `""` for a miss or an error) and `const inFlight = new Map<string, Promise<string>>()`.
- `paintingFor`: for a row whose `summary` is `""` and whose key is in `summaries`, return a copy carrying the settled summary. The `painted` signature and the dialog then see it.
- `paintWeek`: before drawing, start a lookup for every row in `painting` whose `summary` is `""` and whose key is in neither map. Pass `new Set(inFlight.keys())` as `weekGrid`'s `loading`.
- One lookup is `lookUpIssue(...).then((hit) => hit?.summary ?? "", (error) => abort ? rethrow : "")`. An `AbortError` (teardown) settles nothing and repaints nothing; swallow it as #29 does. On settle, set `summaries`, delete from `inFlight`, and repaint from the last rollup unless the grid shows an alert (`painted === null`). Repaint unconditionally otherwise: a miss changes no row data, but "Loading…" must still go. Repaint the way `addTicketToWeek` already does (`paintingFor(lastRollup)`, `paintWeek`, update `painted`). Extract those three lines into one helper both call. `addTicketToWeek` keeps its own guard as it is today.
- The open callback: when `ticket.summary === ""`, take the row's in-flight promise, and if there is one, `.then((summary) => dialog.showSummary(summary), () => {})`. #29's direct `lookUpIssue` call in the callback goes.
- Update the `WeekRow.summary` comment in `types.ts`.

- [ ] **Step 5: Run them and watch them pass**

Run: `make test-e2e E2E_ARGS='tests/week.spec.ts tests/table-keys.spec.ts'`, then `make test-e2e`.
Expected: PASS in both browsers, the whole suite included, so the stub fixes from Step 1 are proven.

- [ ] **Step 6: Mutations.** Run each one, confirm the named test fails, then restore the code:
- `paintingFor` no longer fills settled summaries: "a re-read does not search again" fails, on the search count or the line text.
- drop the in-flight check in `paintWeek`: the re-read or mid-lookup search count goes to 2.
- drop the `painted === null` guard: "lands after a failed re-read" fails.
- the open callback ignores the in-flight promise: "a dialog opened mid-lookup" fails.
- pass an empty `loading` set: the Loading tests fail.
- match on `key` alone in `lookUpIssue`: the instance test fails.
- set the grid line with `innerHTML` (temporarily, in `week-grid.ts`): the markup assertion fails.

- [ ] **Step 7: Commit**

```bash
git add web/src/views/week.ts web/src/types.ts .claude/e2e/tests
git commit -m "feat(week): look up a missing summary when the grid draws (#30)"
```

---

### Task 3: The design of record draws the summary line

**Files:**
- Modify: `docs/superpowers/specs/2026-09-03-today-and-week-design.md:105-108`
- Modify: `docs/superpowers/prototypes/2026-09-03-app-prototype.html` (CSS near line 239, the Week `tbody` at line 470)

- [ ] **Step 1: Replace the design-doc lines.** Lines 105–108 (the "Week rows stay keys only." bullet and #29's bullet after it) become:

  - **Week rows show the summary beneath the key** (owner, 2026-11-04, #30; this reverses the 2026-09-03 call for keys only). It is a second line in the Ticket column, lined up with the key text, at 13px in ink-muted. Its width is capped at 300px, and longer text is cut with an ellipsis and given back by a `that-tooltip`, as on Today (CB#143). Rows are 58px, two lines, whether or not a summary is known. It is plain text and its own Tab stop (CB#236). It opens neither the dialog nor Jira.
  - Rows carry `summary` from `issue_cache`. A row added by search keeps its hit's summary. A row with nothing cached is looked up once when the grid draws, and reads "Loading…" until the lookup answers. The result is kept while the view is mounted, so a re-read does not search again, and the entries dialog shows the same result. A lookup that finds nothing or fails leaves the line empty.

- [ ] **Step 2: Draw it in the prototype.** Copy option A from the mockup:
  - Change `.grid tbody td, .grid tbody th { … height: 46px; }` to `58px`.
  - Add the mockup's rule as `.grid th.tk .m-sum { display: block; max-width: 300px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; color: var(--ink-muted); margin-top: 2px; padding-left: 15px; }`. `m-sum` collides with nothing the companion frame styles.
  - In each of the four Week rows, after the `.kw` span inside `th.tk`, add `<span class="m-sum">…</span>` with option A's text, in order: "Rebuild the worklog sync queue", "Timesheet export drops the last day of the month", "Migrate the billing cron to the new scheduler", "Review the Q3 capacity plan".
  - Never add a doctype.

- [ ] **Step 3: Capture the prototype in the companion frame, in both themes.** Substitute the prototype for `<!-- CONTENT -->` in `/home/dion/.claude/plugins/cache/claude-plugins-official/superpowers/7.0.2/skills/brainstorming/scripts/frame-template.html`, writing `.claude/e2e/test-results/proto-framed.html`, with `sed -e '/<!-- CONTENT -->/{r <prototype>' -e 'd}' <frame-template> > .claude/e2e/test-results/proto-framed.html`. A throwaway spec opens `file:///e2e/test-results/proto-framed.html` and screenshots the Week grid card dark, then light after clicking `#lm-toggle`. Write the shots to `/e2e/test-results/shots/prototype-week-summary-{dark,light}.png`. Copy them to `/tmp/claude-1001/s/088179280343/scratchpad/shots-30/` straight after the run. Delete the spec and the framed file. Commit neither. Look at both: four two-line rows, each summary lined up with its key text.

- [ ] **Step 4: Commit**

```bash
git add docs/superpowers/specs/2026-09-03-today-and-week-design.md docs/superpowers/prototypes/2026-09-03-app-prototype.html
git commit -m "docs: Week draws the summary beneath the key (#30)"
```

---

### Task 4: Verify against option A, take screenshots, run the gate

**Files:** none committed.

- [ ] **Step 1: Compare the build with option A.** Use a throwaway spec run with `make test-e2e E2E_ARGS=<spec>`, against the e2e app (no dev stack needed). Open the mockup through the companion frame, as in Task 3 Step 3, but substitute the mockup file. In a throwaway spec, stub `/api/week` with option A's four rows (keys, instances, cells and summaries as drawn) and measure both pages. Compare and report each line, with the value from each side:
  - body row height (58)
  - summary font size (13px) and colour (ink-muted, both themes)
  - summary left edge minus key text left edge (0)
  - summary top minus key bottom (`margin-top` 2px)
  - summary maximum width (300px including the 15px padding)
  - which of the four summaries is cut at 1150px content width, and where the ellipsis falls
  - the day columns' widths and the Total column's width against the mockup's
  - the dot, key and cell rendering, unchanged from the keys-only table above option A in the mockup

  List every difference. A difference the ticket forces goes to the owner as a design update, never absorbed. Name what the mockup does not draw and the build had to settle from the ticket's words: the "Loading…" row, the empty row, the summary's focus ring and its open tooltip.

- [ ] **Step 2: Screenshots, light and dark.** Use a throwaway spec against the e2e app, with the theme set as `theme.spec.ts` does (`localStorage.setItem("theme", …)` in `addInitScript`). Stub option A's four rows plus one row whose search never answers (it reads "Loading…"). Capture at rest: pointer parked, nothing focused. Then capture once with the long summary's tooltip open by keyboard focus. Write the shots to `/e2e/test-results/shots/`, named `week-summary-line-{dark,light}.png` and `week-summary-tooltip-{dark,light}.png`. Copy them, and Task 3's prototype pair, to `/tmp/claude-1001/s/088179280343/scratchpad/shots-30/`. Delete the spec. Commit no image. They are attached to the PR later with `.claude/tools/pr-attach.sh`.

- [ ] **Step 3: Run the full gate**

Run: `make verify && make test-e2e`
Expected: both green in Firefox and Chromium. Paste the tail of each run's output into the report.

- [ ] **Step 4: Tick the acceptance criteria** on issue #30 that the runs above prove. Leave the screenshot criterion for the PR.
