# #29 — Week's entry dialog shows the ticket summary: Implementation Plan

**Date:** 2026-12-08
**Supersedes:** nothing
**Superseded by:** nothing

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The entry dialog opened from a Week cell shows the ticket summary beneath the day line, as it does from Today.

**Architecture:** A new `issue_cache` table holds the last summary the server read for each `(instance_id, issue_key)`. The assigned-issues fan-out, issue search and the pin refresh upsert it, and `rollUp` joins it into `WeekRow.summary`. On the client, a row added through search keeps its hit's summary, and a row whose summary is still empty is looked up through `GET /api/issues/search` when its dialog opens. The dialog fills the summary in when the lookup answers.

**Tech Stack:** Go standard library + `modernc.org/sqlite`, vanilla TypeScript, Tailwind v4, `node --test` with happy-dom, Playwright (Firefox and Chromium).

**Spec:** GitHub issue #29 (`gh issue view 29 --comments`): its Approach and Acceptance criteria were decided with the owner on 2026-11-04 and are not reopened. Background: `docs/superpowers/specs/2026-08-04-thatapp-design.md` (Data model, API) and `docs/superpowers/specs/2026-09-03-today-and-week-design.md` (Week, The entries dialog).

Ticket: https://github.com/dgerrese/ThatApp/issues/29. Two readings this plan takes, for the owner to reverse:

- The ticket names two files with stale "keys only" comments (`week-grid.ts`, `week.ts`). A third,
  `web/src/components/that-entry-dialog.ts` near line 248 ("Week's rows carry keys only and open this
  dialog with a blank one"), is just as stale. Task 4 removes it too.
- `POST /api/pins` also reads a summary from Jira (`handleCreatePin`). The ticket says "wherever it
  already learns a summary", then lists three places, and pin create is not one of them. This plan
  keeps to the three it lists. A pin created by key entry gets its summary through the client
  lookup, and that lookup's search fills the cache.

## Global Constraints

- Docker only: no Go, Node or npm on the host. Run every command through `make` or
  `docker compose run --build --rm --no-deps app|web …`. The worktree's `.env` sets
  `COMPOSE_PROJECT_NAME=thatapp-autopilot` and `THAT_PORT=8091`.
- Vanilla TypeScript, `strict` and `noUncheckedIndexedAccess`. No `any`, no `as any` and no non-null
  assertion.
- Tailwind v4 utilities only. `that-*` components use light DOM.
- Go: standard library first. Wrap errors with `%w` and context. Write table-driven tests with `t.Run`,
  and use `httptest` stand-ins for Jira. No test contacts a real Jira.
- A node test asserts on a value read from an element (`=== null`, `.textContent`,
  `getAttribute`), never on the element itself (CB#206).
- TDD with mutation: every new assertion must be proven. Break the code it guards, watch the test
  fail, then restore the code. Each task's report names the mutation it ran and its result.
- Name nothing after "summary" in the store layer. #27 adds estimate columns to `issue_cache`, so
  its type and functions are `CachedIssue`, `CacheIssues` and `CachedIssues`. The upsert names its
  columns in `ON CONFLICT … DO UPDATE SET`. Never `INSERT OR REPLACE`, which would wipe columns a
  writer does not supply.
- The lookup lives in `views/week.ts`'s open callback, not in the grid or the dialog: #30 moves it
  to paint time and should have one call site to move. Add no client memo and no loading state. The
  design draws neither, and #30 owns "kept across repaints".
- Few comments. Remove the stale ones the ticket names. Do not narrate.
- Subagents commit, and never push. If `git commit` fails on signing, retry with
  `git -c commit.gpgsign=false commit …` and carry on.

## Review Focus

1. **Jira renames an issue.** The next read must overwrite the cached summary, not keep the first
   one. Pinned in Task 1 (`TestCacheIssuesUpserts`, "a rename overwrites").
2. **The lookup answers after the dialog closed, or after Week was left.** No error is thrown, and
   no summary line appears on a dialog opened later. Pinned in Task 5: `showSummary` is a no-op on a
   disconnected element, and an e2e closes the dialog before a delayed search answers and asserts
   there was no page error. The lookup is also aborted on teardown, but no test covers that abort: a
   dropped late answer is already harmless, which the late-close e2e pins.
3. **A cache write fails while Jira answered.** The issue list, the search or the refresh still
   answers 200 with its data. The failure is logged, as `SetPinCache`'s is. This is not tested,
   because no seam can break one table's writes cheaply. The reviewer checks it by reading.
4. **Every existing e2e that opens a Week cell.** Once a row with `summary: ""` triggers a lookup,
   a spec that leaves its stub rows blank fires a real `/api/issues/search` at the e2e app. Task 4
   gives every Week stub row a non-empty `summary`. Task 5 asserts that a row with a summary sends
   no search request.
5. **A summary holding markup** (`<b>x</b>`). The dialog sets `textContent` and never `innerHTML`, on
   both the synchronous path and the late-fill path. Pinned in Task 5's e2e: the lookup returns a
   summary with markup, and the test asserts the literal text.

---

### Task 1: `issue_cache` in the store

**Files:**
- Create: `internal/store/migrations/2026-12-08_100000_issue_cache.sql`
- Create: `internal/store/issue_cache.go`
- Test: `internal/store/issue_cache_test.go`
- Modify: `internal/store/migrate_test.go` (`TestOpenCreatesEverySchemaTable`, `TestDeletingAnInstanceCascades`)
- Modify: `internal/store/instances_test.go` (`TestDeleteInstanceCascadesToChildren`)

**Interfaces:**
- Produces:
  ```go
  // CachedIssue is what the server last read from Jira about one issue.
  type CachedIssue struct {
      InstanceID int64
      IssueKey   string
      Summary    string
  }
  func (s *Store) CacheIssues(ctx context.Context, issues []CachedIssue) error // upsert, one transaction
  func (s *Store) CachedIssues(ctx context.Context) ([]CachedIssue, error)    // every row; empty, never nil
  ```

- [ ] **Step 1: Write the failing tests**
  - Add `"issue_cache"` to the table list in `TestOpenCreatesEverySchemaTable`.
  - Add an `issue_cache` child to both cascade tests:
    `INSERT INTO issue_cache (instance_id, issue_key, summary, updated_at) VALUES (?, 'AB-1', 'x', '2026-12-08T09:00:00Z')`.
  - Write `TestCacheIssuesUpserts`, table-driven, each case on a fresh `openTestStore` with two
    instances from `createTestInstance`. Each case lists writes (`[][]CachedIssue`, applied in order)
    and the `want` that `CachedIssues` returns, compared order-insensitively:
    - "one issue round-trips": `{A, "AB-1", "First"}` gives exactly that row.
    - "a rename overwrites": `{A,"AB-1","First"}` then `{A,"AB-1","Renamed"}` gives one row, "Renamed".
    - "the same key in two instances is two rows": `{A,"AB-1","Mine"}` and `{B,"AB-1","Theirs"}` give two rows.
    - "an empty write is a no-op": `[]CachedIssue{}` gives no rows and no error.
  - Write `TestCachedIssuesIsEmptyNotNil`: on a fresh store the result is non-nil and has length 0.

- [ ] **Step 2: Run the tests and confirm they fail**

Run: `docker compose run --build --rm --no-deps app go test ./internal/store/ -run 'TestOpenCreatesEverySchemaTable|Cascade|TestCacheIssues|TestCachedIssues' -v`
Expected: FAIL. `CacheIssues` is undefined, and the `issue_cache` table does not exist.

- [ ] **Step 3: Write the migration**

```sql
CREATE TABLE issue_cache (
  instance_id  INTEGER NOT NULL REFERENCES instances(id) ON DELETE CASCADE,
  issue_key    VARCHAR(20) NOT NULL,
  summary      TEXT NOT NULL,
  updated_at   DATETIME NOT NULL,
  PRIMARY KEY (instance_id, issue_key)
);
```

- [ ] **Step 4: Implement `CacheIssues` and `CachedIssues` in `internal/store/issue_cache.go`**

`CacheIssues` runs one `INSERT … ON CONFLICT(instance_id, issue_key) DO UPDATE SET summary = excluded.summary, updated_at = excluded.updated_at` per issue, inside one transaction. The shape of `CreatePin` (`createdAt` truncated to the second, in RFC3339) is the pattern to follow. It returns early on an empty slice.

- [ ] **Step 5: Run the tests and confirm they pass, then prove each assertion with a mutation**

Run the command from Step 2. Expected: PASS. Then run each mutation in turn and confirm each one fails:
- drop `ON DELETE CASCADE`: the cascade subtests fail
- `DO UPDATE SET` without `summary`: "a rename overwrites" fails
- `PRIMARY KEY (issue_key)` in the migration, with the conflict target matching it: "two instances" fails

Restore the code after each mutation.

- [ ] **Step 6: Commit**

```bash
git add internal/store/
git commit -m "feat(store): issue_cache keeps the last summary read per issue (#29)"
```

### Task 2: `GET /api/week` rows carry `summary`

**Files:**
- Modify: `internal/server/week.go` (`weekRowDTO`, `handleWeek`, `rollUp`)
- Test: `internal/server/week_test.go`

**Interfaces:**
- Consumes: `store.CachedIssue` and `(*store.Store).CachedIssues` from Task 1.
- Produces: `weekRowDTO.Summary string` with the tag `json:"summary"`, always present and `""` when
  nothing is cached. `rollUp` gains a final parameter, `cached []store.CachedIssue`. It indexes that
  parameter by `rowKey`, both halves.

- [ ] **Step 1: Write the failing table test `TestWeekRowCarriesTheCachedSummary`**

Each case calls `serverInZone(t, "Europe/Amsterdam", time.Date(2026, 9, 9, 12, 0, 0, 0, time.UTC))`, which makes `2026-09-07` the current week. A second instance comes from `seedInstance` with a fresh sealer, as in `TestWeekKeepsTheSameKeyInTwoInstancesApart`. Each case has a `seed func(t, db, first, second)` and a `want map[string]string` keyed `"<instanceName>/<issueKey>"`. The check builds the same map from `GET /api/week?start=2026-09-07` and compares the two maps for equality.

| case | seed | want |
|---|---|---|
| a cached summary | entry `WORK-1` on first; cache `{first,"WORK-1","Fix the login"}` | `Work/WORK-1: "Fix the login"` |
| no cached summary | entry `WORK-1` on first; nothing cached | `Work/WORK-1: ""` |
| one key in two instances | entries `SHARED-1` on both; cache first→"Ours", second→"Theirs" | `Work/SHARED-1: "Ours"`, `Other/SHARED-1: "Theirs"` |
| an empty pinned row in the current week | `seedPin(first, "PIN-1")`; cache `{first,"PIN-1","Pinned thing"}`; no entries | `Work/PIN-1: "Pinned thing"` |

Also assert that `"summary":""` appears in the raw body for the "no cached summary" case. The field is always sent, never omitted.

- [ ] **Step 2: Run the test and confirm it fails**

Run: `docker compose run --build --rm --no-deps app go test ./internal/server/ -run TestWeekRowCarriesTheCachedSummary -v`
Expected: FAIL to compile (`Summary` is undefined on `weekRowDTO`).

- [ ] **Step 3: Implement**

`handleWeek` reads `s.db.CachedIssues` after the entries. On an error it answers `500` `store_failed` "could not read the issue cache", and passes the result to `rollUp`. `rollUp` builds `map[rowKey]string` and sets `Summary` in the loop that builds each row. That loop already covers both logged rows and pinned rows. Update every existing `rollUp` call in tests, if there are any, to pass `nil`.

`ponytail: reads the whole cache per request; filter to the week's keys if it ever grows past a few thousand rows.`

- [ ] **Step 4: Run the tests and confirm they pass, then prove each assertion with a mutation**

Run: `docker compose run --build --rm --no-deps app go test ./internal/server/ -run TestWeek -v`. Expected: PASS. Then run each mutation in turn and confirm each one fails:
- never set `Summary`: "a cached summary" fails
- key the map on `issueKey` alone: "one key in two instances" fails
- set `Summary` only for rows that have entries: "empty pinned row" fails

Restore the code after each mutation.

- [ ] **Step 5: Commit**

```bash
git add internal/server/week.go internal/server/week_test.go
git commit -m "feat(week): rollup rows carry the cached summary (#29)"
```

### Task 3: the issue list, search and pin refresh fill the cache

**Files:**
- Modify: `internal/server/issues.go` (`issuesForInstance`)
- Modify: `internal/server/issue_search.go` (`searchOneInstance`)
- Modify: `internal/server/pins.go` (`refreshPins`)
- Test: `internal/server/issues_test.go`, `internal/server/issue_search_test.go`, `internal/server/pins_test.go`

**Interfaces:**
- Consumes: `(*store.Store).CacheIssues` from Task 1; `weekRowDTO.Summary` from Task 2.
- Produces: `func (s *Server) cacheIssues(ctx context.Context, instanceID int64, issues []jira.Issue)`.
  It lives in `issues.go`, maps the issues to `store.CachedIssue`, and on a failure only logs
  `log.Printf("caching issues of instance %d: %v", …)`. It never fails the caller's response.

- [ ] **Step 1: Write the three failing tests**

Each test seeds an entry on the instance for `day 2026-09-08`, calls the endpoint, then calls `callWeek(t, srv, "/api/week?start=2026-09-07")` and asserts the row's `Summary`. Seeding an entry is what gives the week a row to carry the summary.
- `TestGetIssuesFillsTheIssueCache` (issues_test.go): `jiraSearchServer(t, "WORK", 200, 0)`, entry `WORK-1`, `getIssues`. Want `"First thing"`.
- `TestSearchFillsTheIssueCache` (issue_search_test.go): `jiraSearchAndIssueServer(t, http.StatusOK)`, entry `WORK-1`, `searchIssues(t, srv, "WORK-1")`. The query is key-shaped, which is what the client lookup sends. Want `"Exact hit"`. Only the deduplicated hit list produces that value: caching the `SearchText` results, or caching them after the exact hit, gives `"Text hit"`.
- `TestRefreshFillsTheIssueCache` (pins_test.go): `jiraIssueServer(t, "Renamed standup", "Done", 200)`, pin `SHARED-12` with `SummaryCache: "Weekly standup"`, entry `SHARED-12`, `getPins(t, srv, "?refresh=1")`. Want `"Renamed standup"`.

- [ ] **Step 2: Run the tests and confirm they fail**

Run: `docker compose run --build --rm --no-deps app go test ./internal/server/ -run 'FillsTheIssueCache' -v`
Expected: three FAILs, each with summary `""`.

- [ ] **Step 3: Implement**

Add `cacheIssues` and call it from each place a summary arrives:
- `issuesForInstance`: after `SearchAssigned` succeeds, with `issues`.
- `searchOneInstance`: once, with the issues behind the final deduplicated `hits`, after the loop. Collect them as `[]jira.Issue` beside `hits`.
- `refreshPins`: beside `SetPinCache`, with `[]jira.Issue{*issue}`. Pass `r.Context()`, as `SetPinCache` does.

- [ ] **Step 4: Run the Go suite and confirm it passes, then prove each assertion with a mutation**

Run: `make test-go`. Expected: PASS. Then remove each call site in turn and confirm its own test fails. Also cache the raw `found` slice in search, and confirm `TestSearchFillsTheIssueCache` fails with `"Text hit"`. Restore the code after each mutation.

- [ ] **Step 5: Commit**

```bash
git add internal/server/
git commit -m "feat(server): issue list, search and pin refresh fill issue_cache (#29)"
```

### Task 4: the client carries `summary` from row to dialog

**Files:**
- Modify: `web/src/types.ts` (`WeekRow`)
- Modify: `web/src/week-grid.ts` (`ticketCell`, plus its stale doc comment near line 281)
- Modify: `web/src/views/week.ts` (`AddedRow`, `syntheticRow`, `addTicketToWeek`, plus the stale comment near line 39)
- Modify: `web/src/components/that-entry-dialog.ts` (the stale comment near line 248 only)
- Test: `web/src/week-grid.test.ts`
- Modify: every e2e spec that stubs Week rows: `.claude/e2e/tests/{week,deferred-delete,timer,table-keys,instance-dot,tab-return,fetch,search,smoke,pwa}.spec.ts`. Run `grep -ln "api/week" .claude/e2e/tests/*.ts` to confirm the list.

**Interfaces:**
- Produces: `WeekRow.summary: string` (doc comment: "Empty when the server has none cached; Week looks it up when the dialog opens."). `AddedRow.summary: string`.

- [ ] **Step 1: Write the failing unit test**

In `week-grid.test.ts`, `row()` defaults to `summary: ""`. Extend "a cell opens the entries dialog for its own ticket and day": build the row with `summary: "Ship the thing"`, and assert that the captured ticket's `summary` is `"Ship the thing"` and its `status` is `""`.

- [ ] **Step 2: Run the test and confirm it fails**

Run: `docker compose run --build --rm --no-deps web node --test src/week-grid.test.ts`
Expected: FAIL, because the summary is `""`. (`make tsc` also fails until `WeekRow.summary` exists.)

- [ ] **Step 3: Implement**

- `ticketCell` passes `summary: row.summary`.
- `AddedRow` gains `summary`, `addTicketToWeek` copies `hit.summary` into it, and `syntheticRow` carries it onto the row.
- Remove the three stale comments. The grid still draws keys only: a summary column is #30's, so add nothing to the row.
- e2e stubs: each spec's Week row builder (`StubRow`/`row()` or inline rows) gains `summary`, defaulting to the non-empty `` `Summary of ${issueKey}` ``. **From Task 5 on, a stub row with `summary: ""` triggers a real lookup, so a test sets `""` only when it also stubs `**/api/issues/search**`.** In `week.spec.ts`, the search test "a row added by search survives once logged…" builds its rows through `currentRows()`. Give those rows the summary of the hit the test chose, so the stub behaves the way the real cache would.

- [ ] **Step 4: Run the checks and confirm they pass, then prove the assertion with a mutation**

Run: `make tsc && docker compose run --build --rm --no-deps web node --test src/week-grid.test.ts`. Expected: PASS. Then set the summary back to `summary: ""` in `ticketCell`, confirm the test fails, and restore it.

- [ ] **Step 5: Commit**

```bash
git add web/src .claude/e2e/tests
git commit -m "feat(week): rows and search-added rows carry the summary to the dialog (#29)"
```

### Task 5: the lookup, the late summary line, e2e and docs

**Files:**
- Modify: `web/src/api.ts`: add `lookUpIssue`.
- Modify: `web/src/views/today.ts`: `fetchOffListInfo` uses `lookUpIssue`, with unchanged behaviour.
- Modify: `web/src/components/that-entry-dialog.ts`: add `showSummary`. `header()` calls it instead of building the subtitle inline. `openEntryDialog` returns the element.
- Modify: `web/src/views/week.ts`: the open callback in `paintWeek`, plus an `AbortController` aborted in the existing `registerTeardown`.
- Test: `.claude/e2e/tests/week.spec.ts`
- Modify: `docs/superpowers/specs/2026-08-04-thatapp-design.md`, `docs/superpowers/specs/2026-09-03-today-and-week-design.md`

**Interfaces:**
- Consumes: `WeekRow.summary` and `AddedRow.summary` from Task 4.
- Produces:
  ```ts
  // api.ts — `q=<key>` takes the server's exact-key path; the match is on instance AND key.
  export async function lookUpIssue(
    instanceId: number, issueKey: string, signal: AbortSignal,
  ): Promise<IssueHit | undefined>
  // that-entry-dialog.ts
  export function openEntryDialog(host: HTMLElement, ticket: EntryTicket): ThatEntryDialog
  /** Puts the summary line beneath the day line. A no-op for "", when one is already
   *  shown, or once the dialog is gone. */
  ThatEntryDialog.prototype.showSummary(summary: string): void
  ```

- [ ] **Step 1: Write the failing e2e tests in `week.spec.ts`, in a `test.describe("the dialog's summary")` block**

Each test uses `openWeek` and clicks a cell of the row. `#that-entry-dialog-day + #that-entry-dialog-summary` is the "beneath the day line" locator.
- **"a row's summary shows beneath the day line, and costs no search"**: a row with `summary: "Fix the login"`. Assert the locator has text `"Fix the login"`, and that no request matched `**/api/issues/search**` (count requests with `page.on("request")`).
- **"a row added through search shows the hit's summary before and after it is logged"**: extend the existing add-then-log test, or add a test that follows the same route setup. Before logging, the dialog of the added row shows the hit's summary. After the first entry is logged and the stubbed rollup returns the row with that summary, reopening shows it again.
- **"a row with no cached summary is looked up, matched on instance and key"**: a row `RIDGE-1` on instance 1 with `summary: ""`. The search stub answers `q=RIDGE-1` with two hits, **instance 2's first** (`"Wrong instance"`), then instance 1's (`"<b>Right</b> one"`). Assert the summary line's text is exactly `"<b>Right</b> one"`. That proves both the match on instance and the use of `textContent`. Assert the request's `q` was `RIDGE-1`.
- **"a failed or empty lookup leaves the summary blank and the dialog usable"**: two sub-cases, the search stub answering `500` and answering `{results:[],errors:[]}`. In both, `#that-entry-dialog-summary` has count 0, and adding an entry through the dialog's form still posts to `/api/entries`.
- **"a lookup that answers after the dialog closed adds nothing and throws nothing"**: the search stub waits for a promise the test releases. Open the dialog, close it, release the stub, then reopen the cell of a row that has a summary. Assert exactly one `#that-entry-dialog-summary`, and that `page.on("pageerror")` saw nothing.

- [ ] **Step 2: Run the tests and confirm they fail**

Run: `make test-e2e E2E_ARGS="tests/week.spec.ts -g \"dialog's summary\""`
Expected: the lookup and late-close tests FAIL, because no lookup exists yet. The first two can already pass on Task 4. Prove them with Step 5's mutations rather than with a red run.

- [ ] **Step 3: Implement**

- `lookUpIssue`: `searchIssues(issueKey, signal)`, then `results.find` on `instanceId` and `key`. Errors and aborts propagate to the caller.
- `fetchOffListInfo` calls `lookUpIssue` and keeps its own abort and `null` handling exactly as it is.
- `showSummary`: guards on `summary === ""`, `!this.isConnected`, `this.dayLine` being unset, or `#that-entry-dialog-summary` already present in `this`. It builds the same `<p id="that-entry-dialog-summary" class={SUBLINE_CLASS}>` with `textContent` and calls `this.dayLine.after(p)`. `header()` calls `this.showSummary(ticket.summary)` after appending the day line. The element is not connected while `header()` runs, so it needs a private builder shared by both paths, or a guard that `header()` passes. Pick whichever is shorter and keep exactly one place that builds the `<p>`.
- Week's open callback: `const dialog = openEntryDialog(root, ticket); if (ticket.summary === "") void lookUpIssue(ticket.instanceId, ticket.issueKey, lookups.signal).then((hit) => { if (hit) dialog.showSummary(hit.summary); }, () => {});`. `lookups` is one `AbortController` per mount, and the existing `registerTeardown` aborts it.

- [ ] **Step 4: Run the tests and confirm they pass**

Run: `make test-e2e E2E_ARGS=tests/week.spec.ts`, then `make test-e2e E2E_ARGS=tests/today.spec.ts` for the Today refactor.
Expected: PASS in both `firefox` and `chromium`.

- [ ] **Step 5: Prove each assertion with a mutation**

Run each mutation in turn, confirm the named test fails, and restore the code:
- match on `key` alone in `lookUpIssue`: the instance test fails
- look up whatever the summary is (drop the `=== ""` guard): "costs no search" fails
- `innerHTML` in the summary builder: the markup assertion fails
- drop the `isConnected` / already-present guard: the late-close test fails
- `syntheticRow` dropping `summary`: the added-row test fails
- `showSummary` inserting before the day line: the `+` locator fails

- [ ] **Step 6: Update the docs**

- `2026-08-04-thatapp-design.md`, Data model: add `issue_cache`, with a comment for each column (`summary -- last read from Jira, so Week's dialog has one without a round trip`). Add one sentence after the block: the issue list, issue search and the pin refresh upsert it, and deleting an instance removes its rows. API: the `/api/week` line reads `weekly rollup; rows carry the cached summary`.
- `2026-09-03-today-and-week-design.md`, Week: keep "Week rows stay keys only" (the grid), and add a bullet. Rows carry `summary` from `issue_cache` for the entries dialog only. A row added by search keeps its hit's summary. A row with nothing cached is looked up when its dialog opens, and a failed lookup leaves the line blank. #30 moves that lookup to paint time.

- [ ] **Step 7: Verify against the drawing, and take screenshots**

Open a Week cell and a Today row for the same ticket on the dev stack (`make up`, port `THAT_PORT=8091`). Compare the two headers, which must match: dot, instance, key, total, day line, then the summary line in the same type and colour. Report what you compared and what you found. Capture light and dark screenshots of Week's dialog for the PR (`.claude/tools/pr-attach.sh` at PR time, never committed to the branch).

- [ ] **Step 8: Run the full gate**

Run: `make verify && make test-e2e`
Expected: both green. Paste the tail of each run's output into the task report.

- [ ] **Step 9: Commit**

```bash
git add web/src .claude/e2e/tests docs/superpowers/specs
git commit -m "feat(week): look up a missing summary when the dialog opens (#29)"
```
