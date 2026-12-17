# #28 — The owner sets the order of the instances by hand: Implementation Plan

**Date:** 2026-12-17
**Supersedes:** nothing
**Superseded by:** nothing

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The owner drags, or moves by keyboard, the instances in Settings into the order he wants. The order is stored on the server, and Today, Settings, search, Week and pins follow it. Each instance's colour is bound to the instance through a stored slot, so a reorder or a delete never recolours a dot.

**Architecture:**
- **Store.** One migration adds `instances.sort_order` and `instances.colour_slot`, both backfilled from the `created_at, id` order, and a one-row counter `instance_colour_counter` that only grows. `Instances` orders by `sort_order, id`. `CreateInstance` places a new instance last and takes the counter's next slot, in one transaction. `SetInstanceOrder` checks that the ids are a permutation and rewrites `sort_order`, in one transaction.
- **Server.** `PUT /api/instances/order` takes `{"ids":[…]}` and answers 204. `GET /api/instances` answers `{"instances":[…],"nextColourSlot":n}`. "Position" (`instancePositions`) keeps meaning display order. The colour slot is a new field beside it in every DTO, read from `inst.ColourSlot`. Week rows and pins sort by display position, then by natural key order (`compareIssueKeys`).
- **Client.** Every place that paints an instance colour takes the slot, not the position. `compareByInstanceThenKey` in `web/src/instance-order.ts` is the TS twin of the Go comparator, and Week's merge and Today's off-list section both use it. The reorder control is its own module, `web/src/instance-reorder.ts`, so it stays out of the 896-line `settings-dialog.ts`. `settings-dialog.ts` only mounts it and draws the handle.

**Tech Stack:** Go (stdlib, `modernc.org/sqlite`), vanilla TypeScript (strict, `noUncheckedIndexedAccess`), Tailwind v4, `node --test` with happy-dom, Playwright (Firefox and Chromium).

**Spec:** GitHub issue #28 (`gh issue view 28 --comments`). The body holds the owner's decisions of 2026-11-04, the builder's calls and the acceptance criteria. The first comment repeats the refinement decisions. The third comment records the 2026-12-09 planner's proposal to leave the next slot out of `GET /api/instances`. **That proposal is rejected: the ticket's call stands**, because #33 (next in this run) reads the next slot from `GET /api/instances`.
- **The drawing of record** is `/home/dion/Projects/personal/ThatApp/.superpowers/brainstorm/48100-1793790116/content/instance-order.html`. It is git-ignored, read-only and live. Use option A and its mid-drag state only. Option B (move-up and move-down buttons) was rejected.
  - Its last `<style>` block (lines 360–372) holds every `m-*` rule this plan cites (`.m-grip` at 364, `.m-lift` 368, `.m-gap` 369–370, `.m-live` 371). Option A is at line 404, and its mid-drag state at line 408.
- **Background:** `docs/superpowers/specs/2026-08-12-settings-view-design.md`, `docs/superpowers/specs/2026-08-20-visual-design-language.md`, the prototype `docs/superpowers/prototypes/2026-09-03-app-prototype.html` (its Settings list is at line 579), and #33 (`gh issue view 33`), which builds on this ticket.
- **Stacking.** This branch, `issue-28-instance-order`, is stacked on #25's branch. Its pull request targets `issue-25-today-filter`, not `main`.

## OPEN QUESTIONS

None. The ticket and the drawing settle everything that changes what gets built. The builder's calls below fill the gaps, and Task 9 reports the readings to the owner.

## Readings for the owner (these go into the PR body)

- **The next slot's shape.** `GET /api/instances` answers `{"instances":[…],"nextColourSlot":3}` instead of a bare array. This mirrors `/api/issues` (`{"instances":[…]}`) and `/api/estimates`. A field on each instance cannot carry the slot, because #33's add form needs it when no instance exists yet. A response header would break nothing, but it hides data from every reader of the body, so it was not chosen. The cost is that 20 e2e stubs and two Go tests change in Task 2, which the plan lists one by one.
- **"Unit test on the order passed to `placeInStacks`."** There is no client-side sort to test: Today places cards in the order `/api/issues` answers. The proof is a Go test on the `/api/issues` order after a reorder (Task 4), plus the e2e "reorder, reload, check card order" (Task 7).
- **"Survives another browser"** is proven by a Go test, PUT then GET on a fresh request (Task 2). The e2e stubs cannot prove it.
- **An old offline cache.** A `/api/issues` or `/api/pins` body that the service worker cached before the upgrade has no colour slot. Offline, until the next successful read, those rows and cards draw **no dot**. Every paint site checks for a missing slot (Task 5), so none paints a wrong hue. Nothing is lost, and the first read online repairs it.
- **The drop is announced after the save answers.** "Lakeside dropped at position 1 of 4." is written when the save succeeds, or at once for a drop that changed nothing. A failed save writes nothing to the live region, because the alert announces it.
- **A keyboard lift draws no gap.** The ticket says a keyboard lift has "the same look as a drag". It gets the lift (ring, shadow, 3px rise). But the row itself moves in the list as Up and Down are pressed, so its place is always where it will land, and there is nothing for a gap to mark.
- **A pointer drag announces only the drop.** The lift and move messages tell a keyboard user which keys to press, so they are written for a keyboard lift only.

## Forced differences from the drawing (these go into the PR body)

- **The tooltip** reads "drag, or press Space to move", as the ticket sets it. The drawing says "drag, or use arrow keys", which the owner's keyboard decision overrode.
- **The lift shadow** is `ring-1 ring-primary shadow-popover` plus a 3px lift. The drawing writes `0 10px 24px -10px rgba(0,0,0,.6)` in both themes. `shadow-popover` is the elevation every raised surface in the app uses, and it has a light-theme value.
- **The live line is 13px (`text-sm`)**, against the drawing's 12.5px. That is the mapping the app already uses for this list's 12.5px host line and health slot. There is no 12.5px token.
- **The live line's punctuation.** The drawing writes "Lakeside moved to position 1 of 4" with no full stop. The ticket's messages end in one, and the ticket wins.
- **The gap is an empty row** with the same height as the lifted row. The drawing hides a copy of a row's children. On screen the two look the same.

## Builder's calls (the most conservative reading; the owner can reverse any)

These are in addition to the calls the ticket body already records.

- **The handle is a native `<button type="button">`**, `aria-label="Move {name}"`, with the grip drawn by its own markup (`GRIP_SVG`). `icons.ts` draws stroked icons only, and the grip is six filled circles.
- **Space and Enter lift and drop through the button's `click` event, never `keydown`.** A native button turns Space (on keyup) and Enter (on keydown) into exactly one `click`, so one press lifts once in both browsers. A keyboard `click` has `detail === 0`. A mouse `click` (`detail > 0`) is ignored, because the pointer handlers own the mouse. A plain mouse click on the handle therefore lifts and drops at the same place, and saves nothing.
- **Pointer events with `setPointerCapture`, not HTML5 drag and drop.** Playwright's `mouse.down/move/up` drives them in both browsers. The control puts `relative` on the list `ul`, so the list is the containing block. During a drag the row is taken out of flow (`absolute inset-x-0`, its `top` set inline and following the pointer), and an empty gap row holds its place. A pointer-lifted row never carries `relative`. Two position utilities on one element resolve by stylesheet order, not class order, so `relative` would keep the row in flow. The gap moves when the pointer crosses another row's midpoint.
- **To move a row by keyboard, move its neighbour.** Up runs `row.after(previous)` and Down runs `row.before(next)`, so the focused handle never leaves the document and focus is never lost.
- **Escape while lifted calls `preventDefault()` on the `keydown`.** Without it the dialog's `cancel` closes Settings. A second Escape, with nothing lifted, closes Settings as before.
- **Up and Down call `preventDefault()` only while lifted**, so the dialog does not scroll. Before a lift, the handle has no arrow-key handler at all.
- **A drop at the place it was lifted from sends no PUT.**
- **No new lift while a save is in flight.** A lift attempt on any handle is ignored until the save answers.
- **`reconcileList` cancels any lift before it redraws** (an edit's save or a removal can redraw the list mid-lift). A cancel puts the row back and writes the cancel message.
- **A failed save puts every row back in its lift-time order, focuses the handle again, and shows `alertFor("error", …)` in `errorSlot`** (the rule from #18). The text is "Could not save the new order. {messageOf(error)}". The next successful drop clears the slot.
- **A successful save calls `markChanged(regions)`**, so closing Settings redraws Today in the new order.
- **PUT body `{"ids":[3,1,2,4]}`, answer 204.** A missing, duplicate or unknown id answers 400 `{"code":"invalid_order","message":"the order must name every instance exactly once"}` and changes nothing.
- **With one instance the handle and its tooltip are `hidden`.** `refocusAfterRemoval` focuses the first `[data-row-action]` button instead of the first `button`, or it would try to focus a hidden handle.
- **The live line** is a `<p role="status" data-reorder-live>` after the list and before "Add an instance", as drawn. It is empty until a move, and empty takes no margin.
- **Natural key order.** Split the key on its last `-`. Compare the project by code unit (byte in Go), then the issue number by value. A key with no digits-only tail sorts after every key that has one, and two such keys compare by code unit. Two keys that tie (`ABC-01` against `ABC-1`) compare by code unit too. This makes the order total and transitive. A plain whole-key fallback would cycle: `A-9` < `A-10` < `A-5x` < `A-9`. Keys are ASCII, so Go's byte order and JS's code-unit order agree. `table-sort.ts`'s `compareKey` is not reused: it uses `localeCompare`, which Go cannot match, and changing the table sort is out of scope (CB#83). It does reuse `parseKey` from there, now exported.
- **Pins sort on the server**, in `handleListPins`, before the DTOs are built, because `refreshPins` matches DTOs to pins by index. Today re-reads pins after creating one (`today.ts:1075`), so the server's order always wins.

## Acceptance criteria → the task that proves them

| # | Criterion (abridged) | Proven in |
|---|---|---|
| 1 | Migration backfills `sort_order` and slot in creation order; an existing database keeps order and colours | Task 1 (`TestInstanceOrderBackfill`) |
| 2 | New instance last, also after a delete; next counter slot; deleting the top slot and adding gives a new slot | Task 1 (`TestCreateInstancePlacesLastAndTakesTheNextSlot`) |
| 3 | `PUT /api/instances/order`: permutation accepted; missing, duplicate or unknown id is 400 and changes nothing | Task 1 (`TestSetInstanceOrder`), Task 2 (`TestPutInstanceOrder`) |
| 4 | `GET /api/instances` and `GET /api/issues` in the manual order; search groups in it | Task 2 (`TestPutThenGetInstancesKeepsTheOrder`), Task 4 (`TestGetIssuesFollowsTheManualOrder`, `TestSearchGroupsInTheManualOrder`) |
| 5 | Reordering changes no colour anywhere; deleting changes no other colour | Task 4 (`TestColourSlotSurvivesReorderAndDelete`), Task 5 (e2e "a dot keeps its slot's hue in a different order") |
| 6 | Today places cards in the manual order | Task 4 (`/api/issues` order), Task 7 (e2e reload and close-Settings) |
| 7 | Week, Pinned and off-list rows group by manual order, then natural key | Task 3 (shared case table, Go and TS), Task 4 (`TestRollUpSortsByManualOrderThenNaturalKey`, `TestGetPinsSortByManualOrderThenNaturalKey`, and the TS call sites `mergeWeekRows` and `offListIssuesFrom`) |
| 8 | Drag handle works by pointer in Firefox and Chromium | Task 7 (e2e) |
| 9 | Keyboard flow, every live message, arrows inert before a lift | Task 6 (happy-dom), Task 7 (e2e, both browsers) |
| 10 | Failed save puts the row back, alert names what failed | Task 6 (happy-dom), Task 7 (e2e) |
| 11 | One instance, no handle | Task 7 (e2e) |
| 12 | Order stored on the server, survives reload and another browser | Task 2 (Go PUT then GET), Task 7 (e2e reload) |
| 13 | Verified against the drawing; forced differences reported | Task 9 Step 1 |
| 14 | Prototype gains handle and lifted state in both themes; settings design document describes the control | Task 8 |
| 15 | Screenshots light and dark on the PR | Task 9 Step 2 |
| 16 | `make verify` and `make test-e2e` green | Task 9 Step 3 |

## PR-body notes for #80 (OpenAPI, not on this branch)

- New: `PUT /api/instances/order`, body `{"ids": integer[]}`, 204, 400 `invalid_order`.
- Changed: `GET /api/instances` answers `{"instances": Instance[], "nextColourSlot": integer}`.
- New fields: `Instance.colourSlot`; `instanceColourSlot` on entries, the timer, pins, search hits and week rows; `colourSlot` on each `/api/issues` instance group.

## Global Constraints

- Docker only. There is no Go, Node or npm on the host.
  - The worktree is `/home/dion/Projects/personal/ThatApp-autopilot`, on branch `issue-28-instance-order`. Its `.env` sets `COMPOSE_PROJECT_NAME=thatapp-autopilot` and `THAT_PORT=8091`.
  - Go tests: `docker compose run --rm --no-deps app go test ./internal/store/ -run '<Name>' -v` (or `./internal/server/`).
  - Web unit tests: `docker compose run --build --rm --no-deps web node --test src/<file>.test.ts`
  - e2e: `make test-e2e E2E_ARGS="tests/<spec>.ts"`
  - The gate: `make verify`, then `make test-e2e`.
- Go: stdlib first (`cmp`, `slices`, `strings`, `strconv`). Wrap errors with `%w` and say what was attempted. Table-driven tests with `t.Run`. No test contacts a real Jira; use the `httptest` fakes already in `issues_test.go` and `issue_search_test.go`.
- TypeScript rules:
  - `strict` and `noUncheckedIndexedAccess`. No `any`, no `as any`, no non-null assertion.
  - Light DOM only.
  - No `*.test.ts` imports a file that calls `customElements.define`.
  - A node test asserts on values read from an element, never on the element itself (CB#206).
- Tailwind v4 utilities. `vocabulary.test.ts` forbids `rounded-[…]` literals in `.ts`. Show and hide with the `hidden` attribute, never a `hidden` class.
- **TDD with mutation.**
  - RED fails on an assertion, never on a compile error. Add the new names with stub bodies that return zero values first, then quote the failing assertion.
  - Every assertion is proven by a hand mutation that turns it red. The task report names the mutation.
- Copy, exactly:
  - Handle label: "Move {name}". Tooltip: "drag, or press Space to move".
  - Lift: "{name} lifted, position {p} of {n}. Arrow keys move it, Space or Enter drops it, Escape cancels."
  - Move: "{name} moved to position {p} of {n}."
  - At an end: "{name} is already first." / "{name} is already last."
  - Drop: "{name} dropped at position {p} of {n}."
  - Cancel: "{name} back at position {p} of {n}. Nothing changed."
  - Failed save: "Could not save the new order. {messageOf(error)}"
  - Positions count from 1.
- Commits: subagents commit and never push. If signing fails, run `git -c commit.gpgsign=false commit …`. Every message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- **Measure against the drawing's render, not against the build.** Frame the drawing in the companion frame (`frame-template.html`) and read both sides' computed styles.
- Accessibility is never traded for a match with the drawing.
- **A test or fixture that a task's change breaks is fixed in that task**, and the report names it, even when this plan does not list the file. Tasks 2, 5 and 7 end with the full `make test-e2e`, because they change what every spec's stubs and selectors meet. This also covers Go tests that compare whole DTOs (entries, timer, MCP).

## Review Focus

1. **A key press must lift once, not lift and drop.** A `keydown` handler for Space plus the native button's `click` would lift and drop on one press. Pinned in Task 6 ("a keyboard click lifts; a mouse click does not") and Task 7's keyboard e2e, which asserts the lifted state after one Space in both browsers.
2. **Escape while lifted must not close Settings.** Pinned in Task 6 (`defaultPrevented` on the Escape keydown) and Task 7 ("Escape puts the row back; a second Escape closes Settings").
3. **Focus survives a move, a drop, a cancel and a failed save.** If a row were re-appended, its focused handle would blur. Pinned in Task 6 (focus asserted after each) and Task 7.
4. **Today follows a reorder without a reload.** If `markChanged` were missing, closing Settings would leave Today in the old order. Pinned in Task 7 ("reorder, close Settings, the cards follow").
5. **A slot is never handed out twice.** Delete the instance with the highest slot, then add one. `max(colour_slot)+1` would reuse it. Pinned in Task 1.

---

### Task 1: Migration and store

**Files:**
- Create: `internal/store/migrations/2026-12-17_100000_instance_order.sql`
- Modify: `internal/store/instances.go`, `internal/store/instances_test.go`, `internal/store/migrate_test.go`

**Interfaces:**
- Produces (`store`):
```go
type Instance struct { /* existing fields */; ColourSlot int }
var ErrNotAPermutation = errors.New("store: the order must name every instance exactly once")
func (s *Store) Instances(ctx context.Context) ([]Instance, error)            // ORDER BY sort_order, id
func (s *Store) CreateInstance(ctx context.Context, in InstanceInput) (*Instance, error) // last, next slot, one tx
func (s *Store) NextColourSlot(ctx context.Context) (int, error)               // SELECT next_slot
func (s *Store) SetInstanceOrder(ctx context.Context, ids []int64) error       // one tx; ErrNotAPermutation
```
- `instanceColumns` gains `colour_slot`, and `scanInstance` reads it.

- [ ] **Step 1: The migration**, exactly:

```sql
ALTER TABLE instances ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0;
ALTER TABLE instances ADD COLUMN colour_slot INTEGER NOT NULL DEFAULT 0;
UPDATE instances SET sort_order = (
  SELECT count(*) FROM instances AS earlier
   WHERE earlier.created_at < instances.created_at
      OR (earlier.created_at = instances.created_at AND earlier.id < instances.id)
);
UPDATE instances SET colour_slot = sort_order;
CREATE TABLE instance_colour_counter (
  id        INTEGER PRIMARY KEY CHECK (id = 1),
  next_slot INTEGER NOT NULL
);
INSERT INTO instance_colour_counter (id, next_slot) SELECT 1, count(*) FROM instances;
```

- [ ] **Step 2: Write the failing tests.**
  - `TestInstanceOrderBackfill` in `migrate_test.go`. Copy `TestPushedSecondsBackfill` (line 367): seed, `Open`, close, then rewind with `ALTER TABLE instances DROP COLUMN sort_order`, `… DROP COLUMN colour_slot`, `DROP TABLE instance_colour_counter`, and `DELETE FROM schema_migrations WHERE version = '2026-12-17_100000_instance_order.sql'`. Insert with the post-migration columns (`site_url`, not the seed's `base_url`, which the 2026-08-12 migration split): id 2 with `created_at` `2026-08-01T09:00:00Z` (older than the seeded id 1 at `2026-08-07T12:00:00Z`) and id 3 at `2026-08-07T12:00:00Z` (a tie with id 1). Reopen. Assert:
    - `Instances()` ids are `[2, 1, 3]`;
    - `ColourSlot` by id is `{2: 0, 1: 1, 3: 2}`;
    - `NextColourSlot()` is 3.
  - `TestOpenCreatesEverySchemaTable` lists `instance_colour_counter`.
  - Replace `TestInstancesAreOldestFirst` with `TestInstancesFollowSortOrderThenID`. Its raw inserts now set `sort_order`: id 9 order 0, id 1 order 2, id 5 order 1, and id 7 order 1 (a tie, broken by id). All four share one `created_at`. The want is `[9, 5, 7, 1]`. The old test inserted rows with every `sort_order` at 0, so after the migration it would assert id order.
  - `TestCreateInstancePlacesLastAndTakesTheNextSlot` (`instances_test.go`), on a fresh store:
    - Create A, B, C. Their slots are 0, 1, 2, and `Instances()` is `[A, B, C]`.
    - `SetInstanceOrder([C, A, B])`, delete C, and create D. `Instances()` is `[A, B, D]`, D's slot is 3, and `NextColourSlot()` is 4. Deleting the top slot (C's 2) did not free it.
    - On a second fresh store: create A, B, C, D, delete A and B, and create E. `Instances()` is `[C, D, E]`. (With `count(*)` in place of `max+1`, E would tie with C at 2 and sort before D.)
    - The returned `*Instance` from `CreateInstance` carries the same `ColourSlot` that `Instance(id)` reads back.
  - `TestSetInstanceOrder`, table-driven, on A, B, C (ids a, b, c):
    - "a permutation" `[c, a, b]`: nil, and the order is `[C, A, B]`.
    - "missing id" `[c, a]`, "duplicate id" `[c, a, a]`, "unknown id" `[c, a, 999]`, "empty" `[]`, "nil": each returns an error that `errors.Is(err, ErrNotAPermutation)`, and the order is still `[A, B, C]`.
    - "no instances, empty list": on an empty store, `[]` returns nil.
- [ ] **Step 3: Stub, then watch them fail.** The stubs: `NextColourSlot` returns `0, nil`, and `SetInstanceOrder` returns nil. Add `ColourSlot` to the struct without reading it.
  - Run: `docker compose run --rm --no-deps app go test ./internal/store/ -run 'TestInstanceOrderBackfill|TestOpenCreatesEverySchemaTable|TestInstancesFollowSortOrderThenID|TestCreateInstancePlacesLast|TestSetInstanceOrder' -v`
  - Expected: FAIL. `TestInstanceOrderBackfill` passes its order check (`created_at, id` still gives `[2 1 3]`) and fails on `ColourSlot` (`instance 1: 0, want 1`). `TestInstancesFollowSortOrderThenID` fails on the order (`[1 5 7 9]`, want `[9 5 7 1]`). `TestSetInstanceOrder` "missing id" fails on `err = nil`.
- [ ] **Step 4: Implement.**
  - `Instances`: `ORDER BY sort_order, id`. Rewrite its doc comment: the order is the owner's, and id breaks a tie.
  - `CreateInstance` in one `BeginTx`:
    - `UPDATE instance_colour_counter SET next_slot = next_slot + 1 RETURNING next_slot - 1` gives the slot.
    - The `INSERT` sets `sort_order` to `(SELECT coalesce(max(sort_order), -1) + 1 FROM instances)` and `colour_slot` to the slot.
    - Commit, and return the slot in the struct.
  - `SetInstanceOrder` in one `BeginTx`: read every id, and return `ErrNotAPermutation` (wrapped with the ids) unless the lengths match, every id is known, and none repeats. Then run `UPDATE instances SET sort_order = ? WHERE id = ?` for each index, and commit.
  - `NextColourSlot`: one `SELECT next_slot FROM instance_colour_counter`.
- [ ] **Step 5: Watch them pass**, then run `make test-go lint`. Mutations, restoring after each:
  - Order by `id` alone in `Instances`. `TestInstancesFollowSortOrderThenID` fails.
  - Use `max(colour_slot) + 1` instead of the counter. The slot assertion (3) fails, because it gives 2.
  - Replace `max(sort_order)+1` with `count(*)`. The `[C, D, E]` case fails.
  - Drop the duplicate check. "duplicate id" fails.
  - Drop the backfill `UPDATE … sort_order`. The backfill test fails on the order.
  - Seed the counter with 0. `NextColourSlot()` 3 fails.
- [ ] **Step 6: Commit**: `git add internal/store && git commit -m "feat(store): a stored instance order and a colour slot that is never reused (#28)"`

---

### Task 2: The order endpoint and the instance list's new shape

The list's shape and every consumer of it change in this one task, so the gate is never red between tasks.

**Files:**
- Modify: `internal/server/instances.go`, `internal/server/server.go:59-64`, `internal/server/instances_test.go`
- Modify: `web/src/api.ts`, `web/src/types.ts`, `web/src/settings-dialog.ts` (`refresh`, `patchRow`)
- Modify (stubs): `.claude/e2e/tests/router.spec.ts:10`, `scrim.spec.ts:70,150`, `push.spec.ts:44,77`, `keyboard-audit.spec.ts:76,113`, `today.spec.ts:137,229,271`, `theme.spec.ts:111`, `focus-accent.spec.ts:52`, `entries.spec.ts:396`, `timer.spec.ts:670`, `instance-dot.spec.ts:57`, `settings.spec.ts:27` (`stubInstancesApi`), `:127`, `:546`, `:856`, `smoke.spec.ts:38`
- Not broken, verified: `pwa.spec.ts:798` asserts only the status and the cache stamp of `/api/instances`. `settings.spec.ts:691` aborts the request.

**Interfaces:**
- Consumes: Task 1's `SetInstanceOrder`, `ErrNotAPermutation`, `NextColourSlot`, `Instance.ColourSlot`.
- Produces (Go):
```go
type instanceDTO struct { /* existing */; ColourSlot int `json:"colourSlot"` }
type instanceListDTO struct {
	Instances      []instanceDTO `json:"instances"`
	NextColourSlot int           `json:"nextColourSlot"`
}
func (s *Server) handleSetInstanceOrder(w http.ResponseWriter, r *http.Request) // PUT /api/instances/order
```
- Produces (TS, `types.ts` / `api.ts`):
```ts
export interface Instance { /* existing */; colourSlot: number }
export interface InstanceList { instances: Instance[]; nextColourSlot: number }
export function listInstances(): Promise<InstanceList>;
export function setInstanceOrder(ids: number[]): Promise<void>; // PUT /api/instances/order, body {"ids":ids}
```

- [ ] **Step 1: Write the failing Go tests** in `instances_test.go`.
  - `TestPutInstanceOrder`, table-driven, on three stored instances (ids a, b, c). Each case gives a raw body, the status, and the order read from `db.Instances` afterwards:
    - "a permutation" `{"ids":[c,a,b]}`: 204, empty body, order `[c,a,b]`.
    - "missing id" `{"ids":[c,a]}`, "duplicate id" `{"ids":[c,a,a]}`, "unknown id" `{"ids":[c,a,999]}`, "no ids" `{}`: 400, `code` `invalid_order`, order `[a,b,c]`.
    - "not JSON" `{`: 400, `code` `invalid_json`, order `[a,b,c]`.
  - `TestPutThenGetInstancesKeepsTheOrder`: PUT `[c,a,b]`, then a separate `GET /api/instances` request. Its `instances` ids are `[c,a,b]`, their `colourSlot`s are `[2,0,1]`, and `nextColourSlot` is 3. This is the "another browser" proof: the second request shares nothing with the first but the store.
  - Update `TestGetInstancesNeverReturnsTheToken` (line 193; it decodes at line 223) to decode `instanceListDTO`. Rename `TestGetInstancesReturnsAnEmptyArrayNotNull` (line 236) to `TestGetInstancesWithNoneIsAnEmptyList`, and make its want the body `{"instances":[],"nextColourSlot":0}`.
  - A POST test (extend the existing create test) asserts that the created DTO carries `colourSlot` 0 for the first instance and 1 for the second. The existing PATCH test, run on the second instance, asserts that the response carries `colourSlot` 1. `handleUpdateInstance` answers from `s.db.Instance` read back after the write, so this holds once `scanInstance` reads the column.
- [ ] **Step 2: Stub, then watch them fail.** Register the route with a handler that answers 204 without doing anything. Run `docker compose run --rm --no-deps app go test ./internal/server/ -run 'Instance' -v`. Expected: "missing id" FAILS with `status = 204, want 400`. The `GET` test fails on decoding an array into the struct.
- [ ] **Step 3: Implement.**
  - The route `s.mux.HandleFunc("PUT /api/instances/order", s.handleSetInstanceOrder)`.
  - The handler decodes `struct{ IDs []int64 \`json:"ids"\` }`. `errors.Is(err, store.ErrNotAPermutation)` gives 400 `invalid_order` with the message "the order must name every instance exactly once". Any other error gives 500 `store_failed` "could not store the instance order". Success gives `w.WriteHeader(http.StatusNoContent)`.
  - `handleListInstances` reads `NextColourSlot` after `Instances` and writes `instanceListDTO`. `dtoFromInstance` sets `ColourSlot`.
  - Update `instancePositions`' doc comment: the position is display order (`store.Instances`' `sort_order`), and colour comes from `ColourSlot`.
- [ ] **Step 4: The client.**
  - Add the `api.ts` and `types.ts` names above.
  - `settings-dialog.ts` `refresh` reads `(await listInstances()).instances`.
  - `patchRow` paints the dot from `instance.colourSlot`, not `position`. The `position` parameter of `instanceRow`, `patchRow`, and the `entries()` loop in `reconcileList` then has no reader left: remove it.
- [ ] **Step 5: The stubs.** Each `json: []` becomes `json: { instances: [], nextColourSlot: 0 }`. Each stub that serves a list of instances wraps it as `{ instances, nextColourSlot: instances.length }`, and gives each instance `colourSlot` equal to its index. `stubInstancesApi`'s POST gives the created instance `colourSlot: instances.length` before it pushes it. `smoke.spec.ts:38` expects `{ instances: [], nextColourSlot: 0 }` from the real server.
- [ ] **Step 6: Watch them pass.** Run `make test-e2e E2E_ARGS="tests/settings.spec.ts tests/smoke.spec.ts tests/keyboard-audit.spec.ts tests/instance-dot.spec.ts"` while working, then `make verify` and the full `make test-e2e` before the commit. Mutations:
  - Map `ErrNotAPermutation` to 500. "missing id" fails.
  - Drop `NextColourSlot` from the response. `TestPutThenGetInstancesKeepsTheOrder` fails on 3.
  - The settings row dot reading `colourSlot` is proven in Task 5 (its e2e reads the Settings dot of an instance whose slot differs from its index). Here, index and slot agree in every fixture, so the report says the mutation is deferred to Task 5.
- [ ] **Step 7: Commit**: `git add internal/server web/src .claude/e2e/tests && git commit -m "feat: PUT /api/instances/order, and the instance list carries the next colour slot (#28)"`

---

### Task 3: Natural key order, Go and TS, from one case table

**Files:**
- Create: `internal/server/key_order.go`, `internal/server/key_order_test.go`, `web/src/instance-order.ts`, `web/src/instance-order.test.ts`
- Modify: `web/src/table-sort.ts` (export `parseKey`, no other change)

**Interfaces:**
- Produces (Go, `key_order.go`):
```go
// compareIssueKeys orders Jira keys naturally: the project by byte, then the
// issue number by value, so ABC-9 sorts before ABC-10. A key with no numeric
// tail sorts after every key that has one; two such keys, or two keys that tie
// (ABC-01, ABC-1), compare by byte. A plain byte fallback for a mixed pair
// would not be transitive. web/src/instance-order.ts is its twin; both tests
// share one case table, and the Week merge depends on the two agreeing.
func compareIssueKeys(a, b string) int

// compareRowKeys orders by the instance's display position, then compareIssueKeys.
func compareRowKeys(positions map[int64]int, a, b rowKey) int
```
- Produces (TS, `instance-order.ts`):
```ts
export function compareIssueKeys(a: string, b: string): number;
export interface InstanceKeyed { instancePosition: number; issueKey: string }
export function compareByInstanceThenKey(a: InstanceKeyed, b: InstanceKeyed): number;
```

- [ ] **Step 1: Write the failing tests.** The case table lives in one file, `web/src/issue-key-order-cases.json`, which both tests read (sign of the result: -1, 0 or 1):

| a | b | sign | why |
|---|---|---|---|
| `ABC-9` | `ABC-10` | -1 | the number by value |
| `ABC-10` | `ABC-9` | 1 | the mirror |
| `ABC-2` | `ABD-1` | -1 | the project first |
| `AB-10` | `ABC-1` | -1 | `AB` before `ABC` |
| `X-1` | `ABC-2` | 1 | two projects |
| `ABC-1` | `ABC-1` | 0 | equal |
| `ABC-01` | `ABC-1` | -1 | a numeric tie falls back to the whole key |
| `AB_C-1` | `ABC-1` | 1 | `_` (0x5F) after `C` (0x43); `localeCompare` would say -1 |
| `ABC` | `ABC-1` | 1 | no numeric tail sorts after a key with one |
| `A-5x` | `A-10` | 1 | the same; a byte compare happens to agree here |
| `A-5x` | `A-9` | 1 | the same, where a byte compare would say -1 (the cycle `A-9` < `A-10` < `A-5x` < `A-9`) |
| `A-5x` | `ABC` | -1 | two keys with no numeric tail compare by byte |
| `A-+5` | `A-10` | 1 | a signed tail is not digits-only; `Atoi` alone would accept it |

  - Go: `TestCompareIssueKeys`, with `t.Run` per row, comparing `cmp.Compare(got, 0)` to the sign.
  - TS: `void test("compareIssueKeys", …)` with `Math.sign`.
  - Both files add one `compareByInstanceThenKey` / `compareRowKeys` table. Positions are {instance 2: 0, instance 1: 1}. Sorting `(1,"A-1")`, `(2,"Z-10")`, `(2,"Z-9")` gives `(2,"Z-9")`, `(2,"Z-10")`, `(1,"A-1")`.
- [ ] **Step 2: Stub** (both return 0) **and watch them fail.**
  - Go: `docker compose run --rm --no-deps app go test ./internal/server/ -run 'TestCompareIssueKeys|TestCompareRowKeys' -v`. Expected: FAIL on `ABC-9/ABC-10` (`0, want -1`).
  - TS: `docker compose run --build --rm --no-deps web node --test src/instance-order.test.ts`. Expected: FAIL (`0 !== -1`).
- [ ] **Step 3: Implement.**
  - Go: `strings.LastIndexByte`, a digits-only tail check, `strconv.Atoi` (an error counts as no tail), `strings.Compare`, `cmp.Compare`.
  - Both comparators carry the same limit comment, because Go's `Atoi` and TS's `Number` disagree on very long tails: `// ponytail: numeric tails past 2^53 (TS) or the int range (Go) compare differently in the two twins; real Jira issue numbers never get near that. Parse as big integers if one ever does.`
  - TS: reuse `parseKey` from `table-sort.ts`, compare the project with `<`/`>`, the number by subtraction. A key with no numeric tail goes after one that has one. Otherwise, fall back to `<`/`>` on the whole key.
- [ ] **Step 4: Watch them pass**, then run `make lint tsc`. Mutations:
  - Fall back to a byte compare for a mixed pair. The `A-5x`/`A-9` row fails (and `ABC`/`ABC-1`, `A-+5`/`A-10`).
  - Drop the digits-only tail check in Go. The `A-+5`/`A-10` row fails.
  - Compare the number as a string. Row 1 fails in both.
  - Return 0 on a numeric tie. Row 7 fails.
  - Use `localeCompare` for the project in TS. Row 8 fails.
  - Drop the position comparison. The instance table fails.
- [ ] **Step 5: Commit**: `git add internal/server/key_order.go internal/server/key_order_test.go web/src/instance-order.ts web/src/instance-order.test.ts web/src/table-sort.ts && git commit -m "feat: natural issue-key order, one case table in Go and TS (#28)"`

---

### Task 4: The colour slot in every DTO, and every list in the manual order

**Files:**
- Modify: `internal/server/entries.go:28` (`entryDTO`, `entryDTOFrom`), `timer.go:24` (`timerDTO`, `timerDTOFrom`), `pins.go:21,50-66,127-155` (`pinDTO`, `pinDTOFrom`, `handleListPins`, `pinsWithInstances`), `issue_search.go:30,143` (`issueHitDTO`, `hitFrom`), `issues.go:34,67` (`instanceIssuesDTO`, `issuesForInstance`), `week.go:69,260,288` (`weekRowDTO`, the sort, the row build)
- Test: `internal/server/week_test.go`, `pins_test.go`, `issues_test.go`, `issue_search_test.go`, and a new `internal/server/colour_slot_test.go`
- Modify (client sorts, kept in the same task as the server sorts so the two never disagree between tasks): `web/src/instance-order.ts`, `web/src/instance-order.test.ts`, `web/src/views/week.ts` (`AddedRow`, `syntheticRow`, `compareRows`, `mergeRows`, `:39-88`), `web/src/views/today.ts` (`OffListIssue`, `offListIssues`, `:833-877`)

**Interfaces:**
- Consumes: Task 1's store, Task 3's `compareRowKeys` and `compareByInstanceThenKey`.
- Produces (TS, moved into `instance-order.ts` so a node test can import them; `week.ts` and `today.ts` import components that call `customElements.define`):
```ts
export interface AddedRow { instanceId: number; instanceName: string; instancePosition: number; issueKey: string; summary: string; url: string }
export function mergeWeekRows(rows: WeekRow[], added: Map<string, AddedRow>): WeekRow[]; // was week.ts mergeRows + syntheticRow
export interface OffListIssue { instanceId: number; instanceName: string; instancePosition: number; issueKey: string }
/** The entries whose ticket `isListed` rejects, one per instance and key, in manual instance order, then natural key order. */
export function offListIssuesFrom(entries: Entry[], isListed: (entry: Entry) => boolean): OffListIssue[];
```
  - `week.ts` deletes `compareRows`, `mergeRows`, `syntheticRow` and `AddedRow`, and calls `mergeWeekRows`. `today.ts` `offListIssues` builds its listed-key sets as now, and returns `offListIssuesFrom(regions.entries, (e) => assignedKeys.has(totalKey(…)) || pinnedKeys.has(totalKey(…)))`.
- Produces (JSON): `instanceColourSlot` on entries, the timer, pins, search hits and week rows; `colourSlot` on each `/api/issues` group. `instancePosition` stays and keeps meaning display order.
- `pinsWithInstances` returns `instancePositions(instances)` instead of building its own map.

- [ ] **Step 1: Write the failing tests.**
  - `TestRollUpSortsByManualOrderThenNaturalKey` (`week_test.go`) calls `rollUp` directly. Instances 1 and 2 have positions {2: 0, 1: 1}. Entries are on (1, "ABC-10"), (1, "ABC-9"), (2, "B-1"), and (1, "AB-2"). The want row order is (2,"B-1"), (1,"AB-2"), (1,"ABC-9"), (1,"ABC-10"), and each row's `InstanceColourSlot` equals its instance's `ColourSlot` (give instance 1 slot 5 and instance 2 slot 0, so position and slot differ).
  - `TestGetPinsSortByManualOrderThenNaturalKey` (`pins_test.go`): create instances A and B, pin A/"P-10", B/"Q-1" and A/"P-9" in that order, and `SetInstanceOrder([B, A])`. `GET /api/pins` keys are `["Q-1","P-9","P-10"]`, and `instancePosition` is `[0,1,1]`.
  - `TestGetIssuesFollowsTheManualOrder` (`issues_test.go`): two instances on `jiraSearchServer` fakes, then `SetInstanceOrder([second, first])`. The groups' `id`s are `[second, first]` and their `colourSlot`s are `[1, 0]`.
  - `TestSearchGroupsInTheManualOrder` (`issue_search_test.go`): the same set-up on `jiraSearchAndIssueServer`. The hits' instance ids come in the order `[second…, first…]`, with `instanceColourSlot` `1` then `0`.
  - `TestColourSlotSurvivesReorderAndDelete` (`colour_slot_test.go`), table-driven over the endpoints that need no Jira: `/api/instances`, `/api/entries?day=…`, `/api/pins`, `/api/week?start=…`, `/api/timer`. Set-up: A, B, C, an entry and a pin on each, and a running timer on B. For each endpoint, read every instance's slot:
    1. before anything;
    2. after `PUT /api/instances/order` `[C, A, B]`;
    3. after `DELETE /api/instances/{A}`.

    At all three points B's slot is 1 and C's is 2, asserted as values, so a DTO that answers 0 fails. A's slot is 0 at the first two points.
  - TS, `instance-order.test.ts`, at the two call sites:
    - `mergeWeekRows`: the server-ordered rollup rows `ABC-9`, `ABC-10` (instance position 0), plus added `ABC-11` and `ABC-10x` (position 0) and `ABC-9` (already a real row, so skipped). The output keys are `["ABC-9","ABC-10","ABC-11","ABC-10x"]`, which is the order the Go rollup gives the same keys. `ABC-10x` has no numeric tail, so it goes last. An added `B-1` at position 1 comes after all of them.
    - `offListIssuesFrom`: entries on (position 0, `ABC-10`), (0, `ABC-9`), (0, `ABC-10`) again, (1, `XYZ-1`), and (0, `ABC-2`), where `isListed` accepts `ABC-2`. The output keys are `["ABC-9","ABC-10","XYZ-1"]`, with one `ABC-10`.
- [ ] **Step 2: Stub, then watch them fail.** Add the DTO fields, set to 0. For the TS side, move the two functions into `instance-order.ts` unchanged, so they still sort through `compareRows` and `localeCompare`. Their tests fail on `ABC-10` before `ABC-9`. Run `docker compose run --build --rm --no-deps web node --test src/instance-order.test.ts` for them. Run `docker compose run --rm --no-deps app go test ./internal/server/ -run 'RollUpSorts|GetPinsSort|FollowsTheManualOrder|GroupsInTheManualOrder|ColourSlotSurvives' -v`. Expected:
  - The rollup FAILS on order (`ABC-10` before `ABC-9`).
  - Pins FAIL on order (creation order).
  - The issues and search tests FAIL on `colourSlot` (`0, want 1`). Their order already passes, because `fanOutInstances` keeps the store's order. Say so in the report.
  - `ColourSlotSurvives` FAILS on B's slot (`0, want 1`).
- [ ] **Step 3: Implement.**
  - Each DTO constructor sets the slot from the `inst` it already holds (`inst.ColourSlot`).
  - `week.go:260`: `slices.SortFunc(keys, func(a, b rowKey) int { return compareRowKeys(positions, a, b) })`.
  - `handleListPins`: `slices.SortFunc(pins, …)` with `compareRowKeys` on `rowKey{pin.InstanceID, pin.IssueKey}`, **before** the DTO loop.
  - Rewrite the doc comments that say "created_at order" (`instancePositions`, `entryDTO`, `weekRowDTO`, `instanceIndex`, `pinsWithInstances`) to say display order, with colour from the slot.
  - `mergeWeekRows` and `offListIssuesFrom` sort with `compareByInstanceThenKey`.
- [ ] **Step 4: Watch them pass**, then run `make verify` and `make test-e2e E2E_ARGS="tests/week.spec.ts tests/today.spec.ts"`. Mutations:
  - Restore `compareRows`' byte comparison in `mergeWeekRows`. The `mergeWeekRows` test fails.
  - Restore `localeCompare` in `offListIssuesFrom`. The `offListIssuesFrom` test fails.
  - Sort pins after building the DTOs. The pins test fails, and so does `refreshPins`' per-pin error test, if one exists (name it in the report).
  - `InstanceColourSlot: position` in `entryDTOFrom`. The entries row of `ColourSlotSurvives` fails.
  - The same for `timerDTOFrom`, `pinDTOFrom`, `hitFrom`, the week row and `issuesForInstance`. Each one's test fails.
  - Restore the byte comparison in the week sort. The rollup test fails.
- [ ] **Step 5: Commit**: `git add internal/server web/src && git commit -m "feat: every instance colour comes from its slot; week, pins and off-list rows follow the manual order (#28)"`

---

### Task 5: The client paints from the slot

**Files:**
- Modify: `web/src/types.ts`, `web/src/instance-hue.ts`, `web/src/views/today.ts` (`:511`, `:817`, `:837-876`, `:991`, `:1016-1021`, `:1263-1272`, `:1465`, `:1481`), `web/src/components/that-ticket-row.ts` (`:58`, `:439-451`, `:524-531`), `web/src/ticket-key.ts:7,26`, `web/src/ticket-details.ts:46-48`, `web/src/components/that-entry-dialog.ts` (`:33-43`, `:242-266`), `web/src/components/that-issue-search.ts` (`:608`, `:633`, `:699`), `web/src/components/that-stop-dialog.ts` (`:33`, `:81`, `:224-233`), `web/src/timer-state.ts:123`, `web/src/rail.ts` (`:192-208`, `:532-558`, `:617`, `:634`, `:696`), `web/src/week-grid.ts` (`:155`, `:223`, `:396`), `web/src/views/week.ts:439`, `web/src/instance-order.ts` (`AddedRow`, `OffListIssue` gain the slot)
- Test: `web/src/estimate.test.ts`, `web/src/ticket-details.test.ts`, `web/src/ticket-key.test.ts`, `web/src/week-grid.test.ts`; e2e fixtures in `ticket-details.spec.ts:595-819`, `week.spec.ts:613-680`, `settings.spec.ts:1392`, `instance-dot.spec.ts`

**Interfaces:**
- Consumes: Task 4's JSON fields, and its `AddedRow` and `OffListIssue` in `instance-order.ts`.
- Produces:
  - `types.ts`: `instanceColourSlot: number` on `IssueHit`, `Entry`, `WeekRow` and `RunningTimer`. On `Pin` it is `instanceColourSlot?: number`, and on `InstanceIssues` it is `colourSlot?: number`, because those two are the service worker's cached reads, and a body cached before the upgrade has no slot. The type says so, so every reader must handle it. On `DetailsTicket` and `EntryTicket`, `instancePosition?: number` **becomes** `instanceColourSlot?: number`, because colour is its only reader.
  - `instance-hue.ts`: `instanceHue(slot: number)` and `paintInstanceDot(element, slot, name)`. Rename the parameter, and change the doc comment to "the instance's stored colour slot (#28)".
  - Attribute renames: `instance-position` → `instance-colour-slot` (`that-ticket-row`, `today.ts`), `details-position` → `details-colour-slot`, and the dataset key `detailsPosition` → `detailsColourSlot` (`ticket-key.ts`).
  - `today.ts`: `instancePositionOf` → `instanceColourSlotOf(regions, instanceId): number | undefined`. It returns the group's `colourSlot` from `lastIssues`, else a pin's `instanceColourSlot`. `instanceSection` and `instanceHeading` take `group.colourSlot`, not the map index, and draw no dot when it is `undefined`. The same holds for the pinned row: `paintInstanceDot` is never called with `undefined`.
  - `that-stop-dialog.ts`: the property `instancePosition` → `instanceColourSlot`, and the `confirmStop` parameter is renamed to match.
  - `rail.ts`: `Slice` gains `colourSlot: number`. Slices still sort by `position`. `--h` comes from `colourSlot`, and the redraw key at `:208` includes `colourSlot`.
  - `instance-order.ts`: `AddedRow` and `OffListIssue` gain `instanceColourSlot` (week.ts:439 and `offListIssuesFrom` fill it from the hit and the entry). Their sorting is Task 4's.
- `instancePosition` stays on the DTO types: the rail and Week still sort by it.

- [ ] **Step 1: Write the failing tests.**
  - The unit tests that build these fixtures (`estimate.test.ts`, `ticket-details.test.ts`, `ticket-key.test.ts`, `week-grid.test.ts`) use the new names. `ticket-key.test.ts` asserts the round trip of `instanceColourSlot` through `data-details-colour-slot`. `week-grid.test.ts` asserts `--h` from a row whose `instanceColourSlot` (2 → hue 295) differs from its `instancePosition` (0).
  - e2e: `instance-dot.spec.ts` gains "a dot keeps its slot's hue in a different order". Two instances are listed in the order Northwind (slot 1), Ridgeline (slot 0). Today's card heading dots, a pinned row's dot, a search hit's dot and the Settings row dot read `--h` 175 for Northwind and 265 for Ridgeline.
  - The colour-asserting fixtures (`ticket-details.spec.ts` `expectHeaderDot`, `week.spec.ts` `RIDGELINE_HUE`/`NORTHWIND_HUE`, `settings.spec.ts:1392`) add `colourSlot`/`instanceColourSlot` equal to their old position, so they keep their meaning.
  - **Every fixture gains the slot.** Three paint sites are gated, so a fixture without a slot loses its dot, not just its hue: `ticket-details.ts:46` and `that-entry-dialog.ts:263` test `!== undefined`, and `that-ticket-row`'s `position()` (`:431`) reads the attribute `"undefined"` as no slot. Hence:
    - add `instanceColourSlot` beside every `instancePosition` in the 23 e2e specs that carry one (the list is `grep -ln instancePosition .claude/e2e/tests`), with the same value;
    - add `colourSlot`, equal to the group's index, to the `/api/issues` stub groups of every spec that asserts a dot, a hue or a details header: `instance-dot`, `ticket-details`, `instance-stacks`, `today`, `pins`, `today-filter`, `instance-order`;
    - in `today.ts`, set `details-colour-slot` and `instance-colour-slot` only when the slot is a number, so a missing one never becomes the string `"undefined"`.
- [ ] **Step 2: Watch them fail.** Run `docker compose run --build --rm --no-deps web node --test src/week-grid.test.ts src/ticket-key.test.ts` and `make test-e2e E2E_ARGS="tests/instance-dot.spec.ts"`. Expected: `week-grid` FAILS with `--h` `"265" !== "295"`, and the e2e FAILS with Northwind `"265"`, want `"175"`.
- [ ] **Step 3: Implement** the renames and switches above. Then check with `grep -rn "instancePosition" web/src`: every hit left must be a display-order read (`rail.ts` slices, `week.ts`/`today.ts` comparator inputs, `types.ts` DTO fields).
- [ ] **Step 4: Watch them pass.** Run `make verify` and `make test-e2e E2E_ARGS="tests/instance-dot.spec.ts tests/ticket-details.spec.ts tests/week.spec.ts tests/settings.spec.ts tests/timer.spec.ts tests/search.spec.ts tests/pins.spec.ts"` while working, then the full `make test-e2e` before the commit. Mutations:
  - Paint the rail's dot from `position`. Name the e2e or unit test that fails. If none does, add a rail row to the new e2e.
  - `instanceSection` from the map index again. The new e2e fails on the card heading.
  - Call `paintInstanceDot` with an `undefined` `colourSlot` in `instanceHeading`. A unit or e2e case with a group stub that has no `colourSlot` must fail on a dot being present. Add that case to `instance-dot.spec.ts`: "a cached group without a slot draws no dot".
- [ ] **Step 5: Commit**: `git add web/src .claude/e2e/tests && git commit -m "feat(web): every instance colour comes from its slot (#28)"`

---

### Task 6: The reorder control as its own module

**Files:**
- Create: `web/src/instance-reorder.ts`, `web/src/instance-reorder.test.ts`

**Interfaces:**
- Produces:
```ts
export const GRIP_TOOLTIP = "drag, or press Space to move";
export type ReorderNews =
  | { kind: "lift" | "move" | "drop" | "cancel"; position: number } // 1-based
  | { kind: "first" | "last" };
export function reorderMessage(name: string, news: ReorderNews, count: number): string;
/** The handle and its tooltip. The button carries data-row-grip, id `that-instance-move-{id}`, aria-label "Move {name}". */
export function gripButton(instanceId: number): [HTMLButtonElement, HTMLElement];
export interface ReorderHooks {
  save(ids: number[]): Promise<void>;
  saved(): void;
  failed(error: unknown): void;
}
export interface Reorder { cancel(): void }
/** Listens on `list` (rows are li[data-instance-id], each with [data-row-grip] and [data-row-name]) and writes to `live`. */
export function mountInstanceReorder(list: HTMLUListElement, live: HTMLElement, hooks: ReorderHooks): Reorder;
```
- The grip markup, from the drawing:
```ts
const GRIP_SVG =
  '<svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">' +
  '<circle cx="9" cy="6.5" r="1.5"/><circle cx="15" cy="6.5" r="1.5"/>' +
  '<circle cx="9" cy="12" r="1.5"/><circle cx="15" cy="12" r="1.5"/>' +
  '<circle cx="9" cy="17.5" r="1.5"/><circle cx="15" cy="17.5" r="1.5"/></svg>';
```
- The classes. The handle (`.m-grip`, 24×36, margin `0 -4px 0 -6px`): `text-ink-muted hover:bg-hover hover:text-ink focus-visible:bg-hover focus-visible:text-ink -mr-1 -ml-1.5 inline-flex h-9 w-6 shrink-0 cursor-grab items-center justify-center rounded-sm`. The tooltip is a `that-tooltip` with `anchor="right"`. `mountInstanceReorder` adds `relative` to the list `ul`, so the list is the containing block of a dragged row. Every lifted row gets `data-lifted` and the look `z-10 -translate-y-[3px] shadow-popover ring-1 ring-primary`. A keyboard lift adds `relative`, so `z-10` applies while the row stays in flow. A pointer lift adds `absolute inset-x-0` and sets `style.top` inline, and **never** `relative`, because two position utilities resolve by stylesheet order. A drop or cancel removes all of them and clears `style.top`. The gap is an empty `li[data-reorder-gap]` with `mb-[7px] rounded-sm outline-1 outline-dashed outline-edge -outline-offset-1` and the lifted row's `offsetHeight` as its height.
- **Behaviour** (each one is a test below):
  - `click` with `detail === 0` on a grip lifts its row if nothing is lifted, and drops it if it is lifted. `click` with `detail > 0` does nothing.
  - `keydown` on the lifted grip: ArrowUp/ArrowDown move a neighbour (`preventDefault`); at an end they write first/last and move nothing. Escape (`preventDefault`) cancels. Any other key does nothing. With nothing lifted, no key is handled.
  - Drop: if the order is unchanged, write the drop message and stop. Otherwise call `hooks.save(ids)` while busy. On success, call `hooks.saved()` and write the drop message. On failure, restore the lift-time order, focus the grip, write nothing to `live`, and call `hooks.failed(error)`.
  - `pointerdown` (primary button) on a grip lifts the row, inserts the gap, and captures the pointer. `pointermove` follows the pointer and moves the gap. `pointerup` puts the row where the gap is, then runs the drop. `pointercancel` cancels. A pointer lift writes nothing to `live`.
  - While busy, a lift by click or pointer is ignored.
  - `cancel()` puts a lifted row back and writes the cancel message. With nothing lifted, it does nothing.

- [ ] **Step 1: Write the failing tests** (happy-dom; the set-up copies `filter-menu.test.ts` lines 1–30 and adds `MouseEvent`). The fixture is a `ul` of four rows: Ridgeline 1, Northwind 2, Lakeside 3, Harbour 4. Each row has a `gripButton` and a `[data-row-name]`, and is attached to `document.body`. The helpers are `press(key)` (a `KeyboardEvent` keydown on the focused grip), `keyClick()` (a `MouseEvent("click", { detail: 0 })`), and `names()` (the row names, read from the DOM).
  - `reorderMessage` table: each of the six kinds, giving the exact copy from Global Constraints.
  - "a keyboard click lifts; a mouse click does not": a `detail: 1` click leaves no `[data-lifted]`. `keyClick()` on Lakeside sets it, and `live.textContent` is the lift message for position 3 of 4.
  - "arrows do nothing before a lift": ArrowUp on Lakeside's focused grip leaves `names()` unchanged, `live` empty, and `defaultPrevented` false.
  - "up moves, focus stays": lift, then ArrowUp twice. `names()` is `[Lakeside, Ridgeline, Northwind, Harbour]`, `live` is "Lakeside moved to position 1 of 4.", and `document.activeElement?.id` is `that-instance-move-3`.
  - "at an end the row stays": once more ArrowUp gives "Lakeside is already first." with `names()` unchanged. Harbour lifted, then ArrowDown, gives "Harbour is already last."
  - "a drop saves the new order once": `keyClick()` calls `save` with `[3,1,2,4]` once, then `saved` once, and `live` is "Lakeside dropped at position 1 of 4." after the promise settles.
  - "a drop in place saves nothing": lift and drop give `save` 0 calls and the drop message for position 3.
  - "Escape cancels and keeps Settings open": lift, ArrowUp, Escape. `defaultPrevented` is true, `names()` is back to the original, `live` is "Lakeside back at position 3 of 4. Nothing changed.", `save` has 0 calls, and focus is still on the grip.
  - "a failed save puts the row back": `save` rejects. `names()` is the original, the grip is focused, `failed` has 1 call with the error, `saved` has 0, and `live` is not the drop message.
  - "no lift while a save is in flight": `save` is held. `keyClick()` on Northwind leaves no `[data-lifted]`.
  - "cancel() mid-lift": lift and ArrowUp, then `cancel()`. The order is the original, and `live` is the cancel message.
  - Pointer is not tested here: happy-dom has no layout. Task 7's e2e proves it.
- [ ] **Step 2: Stub** (`reorderMessage` returns `""`, `mountInstanceReorder` returns `{ cancel() {} }` and listens to nothing) **and watch them fail.** Run `docker compose run --build --rm --no-deps web node --test src/instance-reorder.test.ts`. Expected: FAIL on the message table (`"" !== "Lakeside lifted, …"`).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Watch them pass**, then run `make lint tsc`. Mutations, restoring after each:
  - Lift on `keydown` Space as well. The mouse-click test does not catch this, so name the e2e in Task 7 that does.
  - Ignore `detail`. "a mouse click does not" fails.
  - Move the lifted row itself (`previous.before(row)`). The focus assertion fails.
  - Drop the Escape `preventDefault`. "Escape cancels" fails.
  - Save on a drop in place. "saves nothing" fails.
  - Skip the restore on failure. "a failed save puts the row back" fails.
  - Drop the busy check. "no lift while a save is in flight" fails.
- [ ] **Step 5: Commit**: `git add web/src/instance-reorder.ts web/src/instance-reorder.test.ts && git commit -m "feat(web): the instance reorder control, by pointer and by keyboard (#28)"`

---

### Task 7: Settings mounts the control, and the e2e proves it

**Files:**
- Modify: `web/src/settings-dialog.ts` (`Regions`, `showSettings`, `reconcileList`, `instanceRow`, `patchRow`, `refocusAfterRemoval`)
- Create: `.claude/e2e/tests/instance-order.spec.ts`

**Interfaces:**
- Consumes: Task 2's `setInstanceOrder`, and Task 6's whole module.
- `Regions` gains `reorderLive: HTMLElement` and `reorder: Reorder | null`.
  - `showSettings` creates the live line (`p`, `role="status"`, `data-reorder-live`, `text-ink-muted mx-0.5 mt-1.5 text-sm empty:mt-0`) and appends `errorSlot, listSlot, reorderLive, addButton`.
  - `reconcileList` calls `regions.reorder?.cancel()` first. Where it creates the list, it mounts the control with these hooks:
    - `save: setInstanceOrder`;
    - `saved`: clear `errorSlot`, then `markChanged(regions)`;
    - `failed`: put `alertFor("error", "Could not save the new order. " + messageOf(error))` in `errorSlot`.
  - After the loop, `reconcileList` sets `hidden` on every grip and grip tooltip to `instances.length === 1`.
  - `instanceRow` puts `gripButton(instance.id)` first in `line`, before the dot.
  - `patchRow` sets the grip's `aria-label` to `Move {name}`.
  - `refocusAfterRemoval` queries `[data-row-action]`.

- [ ] **Step 1: Write the failing e2e** in `instance-order.spec.ts`.
  - **The stub.** `stubOrderedInstances(page, { putStatus = 204 })` holds `order` = Ridgeline 1 (slot 0), Northwind 2 (slot 1), Lakeside 3 (slot 2), Harbour 4 (slot 3). It returns `{ puts: number[][], order }`.
    - `GET **/api/instances` serves `{ instances: order, nextColourSlot: 4 }`.
    - `PUT **/api/instances/order` records the body's `ids`. On 204 it reorders `order`; otherwise it answers `{ code: "store_failed", message: "could not store the instance order" }` with that status.
    - `GET **/api/issues` serves `{ instances: order.map(…) }`, one issue each (`RID-1`, `NOR-1`, `LAK-1`, `HAR-1`) with `colourSlot`.
    - Pins and entries are empty, and the timer is idle (`stubTimerIdle`, as `keyboard-audit.spec.ts` does).
  - Helpers: `rowNames(page)` reads `li[data-instance-id] [data-row-name]` in DOM order, and `grip(page, name)` is `getByRole("button", { name: "Move " + name })`.
  - **Tests:**
    - "a pointer drag moves Lakeside first and saves once": drag Lakeside's grip with `page.mouse` to above Ridgeline's midpoint in 8 steps. Record Lakeside's and Harbour's `boundingBox().y` first. After `down` and a 2px move: the gap's `y` is within 1px of Lakeside's old `y`, and Harbour's `y` is unchanged within 1px (the gap really takes the row's place, and the row left the flow). Mid-drag, before `up`: `[data-lifted]` is visible and `[data-reorder-gap]` is the list's first `li`. After `up`: `rowNames` is `[Lakeside, Ridgeline, Northwind, Harbour]`, and `puts` is `[[3,1,2,4]]`.
    - "a click on a handle saves nothing": `grip.click()`, then `puts` is `[]` and no `[data-lifted]` is left.
    - "the keyboard moves a row and every step is announced": focus Lakeside's grip.
      - ArrowUp first: `rowNames` is unchanged and the live line is empty (arrows before a lift).
      - Space: the live line has the lift message, and `[data-lifted]` is on Lakeside's row (one press, one lift).
      - ArrowUp, ArrowUp: the move messages for 2 and 1.
      - ArrowUp: "Lakeside is already first."
      - Enter: "Lakeside dropped at position 1 of 4." `puts` is `[[3,1,2,4]]`, and the grip is focused.
    - "already last": Harbour, Space, ArrowDown gives "Harbour is already last."
    - "Enter lifts and Space drops": Lakeside, Enter (the lift message, `[data-lifted]` present), ArrowUp, Space (the drop message for position 2). `puts` is `[[1,3,2,4]]`. Run in both browsers, as every test here is.
    - "Escape puts the row back; a second Escape closes Settings": Space, ArrowUp, Escape. The cancel message shows, `rowNames` is the original, `puts` is `[]`, the dialog is open, and the grip is focused. Then Escape again, and the dialog is closed.
    - "a failed save puts the row back and says what failed": `putStatus: 500`. Space, ArrowUp, Enter. `rowNames` is the original, the alert in `[data-error-slot]` reads "Could not save the new order. could not store the instance order", and the grip is focused.
    - "one instance draws no handle": serve Ridgeline alone, and `grip(page, "Ridgeline")` is hidden.
    - "reorder, reload: Today places the cards in the new order": reorder Lakeside first by keyboard, reload `/`, and Lakeside's card region (`getByRole("region", { name: "Lakeside", exact: true })`) has a smaller `boundingBox().y` than Ridgeline's, at a viewport of 1000×900 (one column, below 80rem).
    - "reorder, close Settings: the cards follow": the same, but close Settings with Escape and do not reload.
- [ ] **Step 2: Watch them fail.** Run `make test-e2e E2E_ARGS="tests/instance-order.spec.ts"`. Expected: FAIL. No "Move Lakeside" button exists (`locator.focus: Timeout`).
- [ ] **Step 3: Implement** the wiring above.
- [ ] **Step 4: Watch them pass.** Run `make test-e2e E2E_ARGS="tests/instance-order.spec.ts tests/settings.spec.ts tests/keyboard-audit.spec.ts tests/table-keys.spec.ts"` (both browsers) while working, then `make verify` and the full `make test-e2e` before the commit. The grip is now the first button and the first Tab stop in every Settings row. Any spec that counts buttons or Tab presses in a row (`settings`, `keyboard-audit`, `cut-text`, `tooltip`) and breaks is fixed here, and the report names it. Mutations:
  - Drop `markChanged` from `saved`. "close Settings: the cards follow" fails.
  - Lift on `keydown` Space too. The keyboard test fails on `[data-lifted]` after one Space, in at least one browser. Name which.
  - Do not hide the grip for one instance. "one instance" fails.
  - `refocusAfterRemoval` back to `button`. `keyboard-audit`'s "removing an instance refocuses…" fails.
- [ ] **Step 5: Commit**: `git add web/src/settings-dialog.ts .claude/e2e/tests/instance-order.spec.ts && git commit -m "feat(web): reorder the instances in Settings (#28)"`

---

### Task 8: The design of record draws the control

**Files:**
- Modify: `docs/superpowers/specs/2026-08-12-settings-view-design.md`, `docs/superpowers/prototypes/2026-09-03-app-prototype.html`

- [ ] **Step 1: The settings design document.** Add "#28" to the "Superseded by" line's amendments. Add a section "Instance order (#28)" after *Frontend*. It covers:
  - the handle (where it sits, its label and tooltip, and none for one instance);
  - the pointer drag (the lift, the gap);
  - the keyboard flow and its five messages;
  - that a drop saves at once, and a failed save puts the row back with its alert;
  - `PUT /api/instances/order` and the `{instances, nextColourSlot}` list;
  - the colour slot and its counter (a slot is never reused);
  - the builder's calls from this plan's header that the owner should see.
- [ ] **Step 2: The prototype.** Never add a doctype.
  - Copy the drawing's `.m-grip`, `.m-grip:hover`, `li.m-lift` and `li.m-gap` rules (lines 364–370) and `.m-live` (line 371).
  - Put a grip before each dot in the Settings list (line 579), with the tooltip "drag, or press Space to move".
  - Draw the lifted state on a toggle: a small script on the grip's `click` toggles `m-lift` on its row and writes the lift message into an `.m-live` line after the list, so both states can be captured.
  - The lift uses the prototype's popover shadow, to match the build.
- [ ] **Step 3: Look at the prototype** in the companion frame in both themes, at rest and lifted, with a throwaway capture spec, as #25's Task 8 Step 4 did. It writes to `/scratch/shots-28/prototype-{rest,lifted}-{dark,light}.png`. It is never `git add`ed, and it is deleted after. Look at the images.
- [ ] **Step 4: Commit**: `git add docs/superpowers/specs/2026-08-12-settings-view-design.md docs/superpowers/prototypes/2026-09-03-app-prototype.html && git commit -m "docs: the instance order in the settings design and the prototype (#28)"`

---

### Task 9: Compare with the drawing, take screenshots, run the gate

**Files:** none committed.

- [ ] **Step 1: Compare the build with the drawing**, in dark and in light.
  - **Set-up.** Frame `instance-order.html` in the companion frame. Its theme button toggles `.m-theme`. Stub the app with the drawing's four instances (Ridgeline, Northwind, Lakeside, Harbour).
  - **Method.** Read computed styles from both sides with a throwaway spec. Report each value with the drawing's number beside the build's.
  - **Values to compare:**
    - the handle: 24×36, the margins −6/−4, radius 4, colour `--ink-muted`, cursor `grab`, the hover wash and ink, the svg at 17 with six circles of r 1.5;
    - the row: the 12px gap between handle and dot, which is unchanged by the handle;
    - the lifted row: the 1px primary ring, the shadow (a forced difference), translateY −3;
    - the gap: no background, the dashed edge outline at offset −1, and the same height as a row;
    - the live line: the font size (a forced difference), muted ink, the margin 6/2/0, and its place between the list and Add.
  - **Report every forced difference and reading** from this plan's header in the PR body.
- [ ] **Step 2: Screenshots, light and dark.** Use a throwaway spec against the e2e app, with the theme set as `theme.spec.ts` sets it. It writes:
  - `/scratch/shots-28/settings-rest-{dark,light}.png`
  - `/scratch/shots-28/settings-lifted-{dark,light}.png` (a keyboard lift, with the live line)
  - `/scratch/shots-28/settings-dragging-{dark,light}.png` (mouse held: the lifted row and the gap)
  - `/scratch/shots-28/save-failed-{dark,light}.png`

  Delete the spec and commit no image. The PR attaches the images with `.claude/tools/pr-attach.sh`.
- [ ] **Step 3: The full gate.** Run `make verify && make test-e2e`. Both must be green in Firefox and Chromium. Paste the tail of each into the report. Leave no `thatapp-autopilot-*` container running.
- [ ] **Step 4: The controller, not a subagent, ticks the acceptance criteria** on #28 that these runs prove. Leave the screenshots criterion for the PR. The PR targets `issue-25-today-filter`. Its body carries the readings, the forced differences and the #80 notes from this plan's header.
