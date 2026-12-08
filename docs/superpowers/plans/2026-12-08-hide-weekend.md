# #31 — Week's weekend columns can be hidden: Implementation Plan

**Date:** 2026-12-08
**Supersedes:** nothing (replaces #30's positional `loading` argument to `weekGrid` with an options object, as #30's whole-branch review advised)
**Superseded by:** nothing

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An icon toggle after Next week hides Saturday and Sunday from Week. The choice is kept per browser. A week that holds any weekend mark always shows its weekend, and the toggle then reads as forced.

**Architecture:** `web/src/weekend.ts` reads and writes the choice in `localStorage`, following the pattern in `theme.ts`. `week-grid.ts` owns the rule. `weekendHasTime(rollup, failures)` says whether the weekend holds a mark, and `weekGrid` drops the last two day columns only when asked to hide them *and* that is false. So no caller can hide weekend time. `views/week.ts` builds the toggle once per mount, outside the nav buttons that every paint replaces, and updates its attributes on each paint. It reads the choice from storage at paint time and keeps no copy.

**Tech Stack:** vanilla TypeScript, Tailwind v4, `node --test` with happy-dom, Playwright (Firefox and Chromium).

**Spec:** GitHub issue #31 (`gh issue view 31 --comments`). Its Design and Acceptance criteria were settled with the owner on 2026-11-04 and are not reopened. The approved drawing is `/home/dion/Projects/personal/ThatApp/.superpowers/brainstorm/48100-1793790116/content/weekend-icon.html`. It is git-ignored and on the owner's machine: read it, never edit it. It has three frames: shown (line 405), hidden (426) and forced (447). The `.wctl` CSS is at line 246, and the toggle sits at the end of each frame's `.ctlgroup`. `weekend-control.html` beside it is the earlier round; the owner chose its option Y, which is the drawing above. Background: `docs/superpowers/specs/2026-09-02-week-view-design.md` ("The grid"), `docs/superpowers/specs/2026-08-20-visual-design-language.md`, `docs/superpowers/prototypes/2026-09-03-app-prototype.html`, and #30's plan `docs/superpowers/plans/2026-12-08-week-summary-line.md`.

Readings this plan takes where the ticket and the drawing leave a choice. The owner can reverse any of them:

- **The ticket wins over the mockup on the accessible name.** The mockup changes `aria-label` per state ("hide weekend", "show weekend", "weekend has time this week"). The ticket fixes it: "Its accessible name stays fixed ("Hide weekend") while `aria-pressed` flips; the tooltip, which is never the name, reads …". The build and the prototype use the ticket's version.
- **Pressed and unpressed look the same.** In the mockup, `.wctl` has no `[aria-pressed]` rule. The only one is on `.m-wkd`, the round-1 labelled button. Hidden and shown therefore draw identically, apart from the tooltip. Do not add any pressed styling.
- **The forced toggle keeps the hover wash and shows `cursor: not-allowed`.** The mockup does not exempt `.wctl:hover` and draws no cursor. The visual language (line 282) says "a disabled one says `not-allowed`", and an `aria-disabled` control is disabled.
- **"Holds weekend time" also counts the day total's mark.** A Saturday or Sunday is forced when any row's cell has a push state, the day total has a push state, or `failures.days` holds that day. The ticket names the first and the last. The middle one costs one clause and means no drawn mark is ever hidden.
- **A weekend that leaves under an open dialog sends focus to the row's last day cell.** This happens when the dialog opened on a Saturday cell deletes the only weekend entry of a forced week. The re-read un-forces the week and the column goes. `refocusCell` would then land on the row total, which has no button. It falls back to the cell before the row total, which is Friday. The ticket does not say where focus goes.
- **The toggle appears only once a week has been read.** If the first read fails, the header offers only "This week", as it does now. An empty week ("Nothing logged this week.") still shows the toggle, which works but has nothing to hide.
- **`iconMarkup` adds `stroke-linejoin="round"`**, which the ticket's svg does not have. The paths have no joins, so nothing renders differently. It is listed as a difference anyway.

## Global Constraints

- Docker only: no Go, Node or npm on the host. Use `make` targets, or `docker compose run --rm --no-deps web …`. The worktree's `.env` sets `COMPOSE_PROJECT_NAME=thatapp-autopilot` and `THAT_PORT=8091`. Use 8091 for the dev stack, never the default port. One e2e spec: `make test-e2e E2E_ARGS='tests/week.spec.ts -g "weekend"'`.
- Vanilla TypeScript with `strict` and `noUncheckedIndexedAccess`. No `any`, no `as any`, no non-null assertion.
- Tailwind v4 utilities only. Light DOM only. A tooltip is a `that-tooltip`, never a `title`.
- A node test asserts on a value read from an element (`=== null`, `.textContent`, `getAttribute`), never on the element itself (CB#206).
- TDD with mutation. Prove every new assertion: break the code it guards, watch the test fail, then restore the code. Each task's report names every mutation and its result.
- Copy, verbatim: accessible name `Hide weekend`. Tooltips `hide weekend`, `show weekend`, `weekend has time this week`.
- The drawing's values, verbatim: the toggle is `.wctl.icon`: `height: 36px; width: 36px; padding: 0; border-radius: var(--r-sm); color: var(--ink-muted)`, and on hover `background: var(--hover); color: var(--ink)`. The icon is 18px. Forced: `opacity: .45` on the svg only. The tooltip is `.tip.end`, with its right edge on the control's right edge. These match `weekButton`'s existing icon-button classes, so reuse them.
- The icon, verbatim from the ticket: `<rect x="3" y="5" width="18" height="15" rx="2"/><path d="M3 10h18"/><path d="M7 13v4M10.5 13v4M14 13v4"/><path d="M17.5 13v4" stroke-dasharray="1 2.2"/>`.
- Storage: key `weekend`, value `hidden`. Anything else, absent, or unreadable storage means shown. Nothing that touches storage may throw.
- Row totals and the week total stay `row.seconds` and `rollup.seconds`. They are never re-summed from visible cells.
- Out of scope: hiding other days, a server setting, any change to the rollup or the push, the phone layout (#9). Do not resolve #30's open question about the Ticket column narrowing the day columns.
- Few comments. Remove the ones this ticket makes stale. Do not narrate.
- Subagents commit and never push. If `git commit` fails on signing, retry with `git -c commit.gpgsign=false commit …` and carry on.

## Review Focus

1. **A press must keep keyboard focus on the toggle.** Every paint replaces the week's nav buttons. A toggle rebuilt with them would lose focus to its own press, to every summary lookup that lands, and to every entries re-read. Pinned in Task 3: Space twice, and the toggle stays focused.
2. **A press after a failed re-read** must not paint the stale week over the alert. The press handler is guarded on `painted !== null`, the guard #30's lookup landing already uses. Pinned in Task 3.
3. **Storage that throws on access**, as it does in Firefox with storage disabled. The `localStorage` getter itself throws, not only `getItem`. Pinned in Task 1 (unit) and Task 3 (e2e: seven days, no `pageerror`, a press changes nothing).
4. **A forced week reached by navigation, then left.** The choice must still read "hidden" afterwards. A press on the forced toggle must not write to storage. Pinned in Task 3.
5. **The weekend leaving under an open dialog**: see the readings above. Pinned in Task 4.

---

### Task 1: The choice is kept per browser

**Files:**
- Create: `web/src/weekend.ts`
- Test: `web/src/weekend.test.ts`

**Interfaces:**
- Produces: `export function weekendHidden(): boolean`. True only when `localStorage.getItem("weekend") === "hidden"`. False when the value is absent or unrecognised, and when reading throws, whether `getItem` throws or the `localStorage` getter does.
- Produces: `export function setWeekendHidden(hidden: boolean): void`. `true` stores `"hidden"` and `false` removes the key. A throw from storage is swallowed.

- [ ] **Step 1: Write the failing tests.** Install a fake storage per test with `Object.defineProperty(globalThis, "localStorage", { configurable: true, get: () => fake })`. A `Map`-backed `getItem`/`setItem`/`removeItem` is enough. For "unavailable", use a getter that throws `new Error("SecurityError")`. Tests:
  - `a first visit shows the weekend`: empty storage, `weekendHidden() === false`.
  - `a stored "hidden" hides it`.
  - `an unrecognised value shows it`: stored `"yes"`, false.
  - `storage that throws on read shows the weekend`: `getItem` throws, false, and nothing propagates.
  - `storage that throws on access shows the weekend`: the getter throws, false.
  - `hiding stores "hidden"; showing removes the key`: after `setWeekendHidden(true)`, the map holds `weekend → hidden`. After `setWeekendHidden(false)`, `map.has("weekend") === false`.
  - `a write that throws is swallowed`: the getter throws, and `assert.doesNotThrow(() => setWeekendHidden(true))`.

- [ ] **Step 2: Run them, watch them fail.** `docker compose run --rm --no-deps web node --test src/weekend.test.ts`. Expected: FAIL, module not found.

- [ ] **Step 3: Implement `weekend.ts`** on `theme.ts`'s shape: both functions are a `try` around storage, with an empty `catch` on write.

- [ ] **Step 4: Run them, watch them pass, then mutate.** Return `true` in the catch, accept any non-null value, and drop the `removeItem`. Each must fail a test. Restore.

- [ ] **Step 5: Commit**

```bash
git add web/src/weekend.ts web/src/weekend.test.ts
git commit -m "feat(week): keep the weekend choice per browser (#31)"
```

---

### Task 2: The grid hides the weekend unless it holds time

**Files:**
- Modify: `web/src/week-grid.ts` (`weekGrid`, `gridTable`)
- Modify: `web/src/views/week.ts` (the one `weekGrid(` call, in `paintWeek`)
- Test: `web/src/week-grid.test.ts` (new tests, plus the two calls near lines 394 and 417 that pass `loading` positionally)

**Interfaces:**
- Produces: `export interface GridOptions { loading?: ReadonlySet<string>; hideWeekend?: boolean }`.
- Produces: `weekGrid(rollup: WeekRollup, failures: Failures, openEntry: (ticket: EntryTicket) => void, options: GridOptions = {}): HTMLElement`. `hideWeekend` is the owner's choice. The grid applies it only when `!weekendHasTime(rollup, failures)`.
- Produces: `export function weekendHasTime(rollup: WeekRollup, failures: Failures): boolean`. True when, for day index 5 or 6: any `row.cells[i].pushState !== null`, or `rollup.days[i].pushState !== null`, or `failures.days.has(rollup.days[i].day)`.
- DOM contract: when the weekend is hidden, the header has `Ticket`, five days and `Total`. Each body row has its `th` and six `td`s (five days and the total). The foot has its `th` and six `td`s.

- [ ] **Step 1: Write the failing tests** in `week-grid.test.ts`. Use the existing `row`/`rollup` helpers. `rollup`'s second argument can override a day's `pushState`.
  - `weekendHasTime` table (`t.test` per case). Each case is false unless it says otherwise:
    - nothing on the weekend
    - a Saturday cell with 1h pushed → true
    - a Sunday cell holding only a pending delete (`{ seconds: 0, pushState: "deleted" }`) with no day override → true. This is the ticket's "pending delete forces" test.
    - Sunday's day total `pushState: "unpushed"` with empty cells → true
    - `failures.days` holding `"2026-09-12"` → true
    - `failures.days` holding a weekday only
  - `hidden, the weekend's header cells, row cells and day totals are gone`: one row with time on Monday, `hideWeekend: true`. Header `th` texts read `["Ticket","Mon 7","Tue 8","Wed 9","Thu 10","Fri 11","Total"]`. Row `td` count is 6. `footCells(grid).length` is 6.
  - `a week holding weekend time shows it whatever the choice`: Saturday 1h, `hideWeekend: true`. The header holds `Sat 12` and `Sun 13`, and the row has 8 `td`s.
  - `row and week totals are the same hidden and shown`: Monday 1h and Friday 30m on row 1, Wednesday 2h on row 2, no weekend time. With `hideWeekend` true and then false, each row's `td:last-child` text and the foot's last cell text are equal (`"1h 30m"`, `"2h 00m"`, `"3h 30m"`).
  - `a hidden weekend's Friday cell still opens Friday`: with `hideWeekend: true`, `cellButton(grid, 0, 4).click()` hands `openEntry` `day: "2026-09-11"`.
  - Change the calls near lines 394 and 417 to `{ loading: new Set(["1:ABC-1"]) }`.

- [ ] **Step 2: Run them, watch them fail.** `docker compose run --rm --no-deps web node --test src/week-grid.test.ts`. Expected: FAIL, `weekendHasTime` not exported, and the column counts are wrong.

- [ ] **Step 3: Implement.** In `gridTable`, compute `const shown = hide ? 5 : 7`. Draw `rollup.days.slice(0, shown)` in the header and foot, and `row.cells.slice(0, shown)` in each row. Leave `totalCell` reading `row.seconds` and `rollup.seconds`. In `views/week.ts`, change the call to `weekGrid(painting, marked, openEntry, { loading: new Set(inFlight.keys()) })`. Task 3 adds `hideWeekend`.

- [ ] **Step 4: Run them, watch them pass, then mutate.** Drop each of the three clauses in `weekendHasTime` in turn, drop the `!weekendHasTime` guard in `weekGrid`, re-sum the row total from the visible cells, and slice the foot to 7 while hidden. Each must fail a test. Restore. Run `make tsc`.

- [ ] **Step 5: Commit**

```bash
git add web/src/week-grid.ts web/src/week-grid.test.ts web/src/views/week.ts
git commit -m "feat(week): the grid drops the weekend when asked and it holds no time (#31)"
```

---

### Task 3: The weekend toggle

**Files:**
- Modify: `web/src/icons.ts`, `web/src/icons.test.ts`
- Modify: `web/src/views/week.ts` (`render`'s header and `controls`, `paintWeek`, `show()`'s catch, and a new toggle builder beside `weekButton`)
- Test: `.claude/e2e/tests/week.spec.ts` (a new `test.describe("the weekend toggle")`, and the "three week controls share one height" test near line 771)
- Test: `.claude/e2e/tests/table-keys.spec.ts` (Week block, from line 405)
- Test: `.claude/e2e/tests/instance-dot.spec.ts:251` (`WEEK_TABS`)

**Interfaces:**
- Consumes: `weekendHidden`, `setWeekendHidden` (Task 1). `weekGrid(…, { loading, hideWeekend })` and `weekendHasTime` (Task 2).
- Produces: `IconName` gains `"weekend"`, with the ticket's paths.
- Produces, in `views/week.ts`: `function weekendToggle(onPress: () => void): { button: HTMLButtonElement; mark: HTMLElement; tooltip: HTMLElement }`. It uses `weekButton`'s icon-button classes plus `aria-disabled:cursor-not-allowed`. It sets `aria-label="Hide weekend"` and a sequenced id. Its tooltip has `anchor="end"`. It also produces `function paintWeekendToggle(toggle, hidden: boolean, forced: boolean): void`, which sets `aria-pressed` to `String(hidden)`, sets `aria-disabled="true"` when forced and removes it otherwise, toggles `opacity-45` on `mark`, and sets the tooltip text (forced takes precedence).
- DOM contract: `controls` holds a `contents` span of nav buttons, which `paintWeek` replaces, followed by the toggle and its tooltip. The toggle is appended on the first successful paint and never detached afterwards.

- [ ] **Step 1: Icon test first.** In `icons.test.ts`, add `weekend is transcribed from the ticket's drawing`. It asserts that `iconMarkup("weekend")` contains the four elements verbatim, including `stroke-dasharray="1 2.2"`. Run `docker compose run --rm --no-deps web node --test src/icons.test.ts`. It fails. Add `"weekend"` to `ICON_NAMES` and `PATHS`. It passes. Commit `feat(icons): the weekend toggle's mark (#31)`.

- [ ] **Step 2: Write the failing e2e tests** in `week.spec.ts`, in `test.describe("the weekend toggle")`. Use `openWeek` with `THIS_WEEK` holding no weekend time (RIDGE-1: Monday 1h pushed) and `2026-08-31` holding Saturday time (RIDGE-1: `{ at: 5, seconds: 3600, pushState: "unpushed" }`). `const toggle = page.getByRole("button", { name: "Hide weekend" })`.
  - `the toggle sits after Next week, square at the shared 36px height, and a first visit shows the weekend`: In DOM order, the toggle follows Next week (`compareDocumentPosition` via `evaluate`). The bounding box is 36×36. `aria-pressed="false"`, no `aria-disabled`. Hovering opens a tooltip reading `hide weekend`, and its right edge equals the toggle's right edge to within 1px. The header holds `Sat 12` and `Sun 13`.
  - `pressing hides the weekend and keeps focus on the toggle`: focus the toggle, press Space. `aria-pressed="true"`. The header lacks `Sat 12` and `Sun 13`. RIDGE-1's row has 6 `td`s, and the foot has 6 `td`s. The toggle is still focused, and focusing it shows the tooltip `show weekend`. Press Space again: 7 day columns, `aria-pressed="false"`, still focused.
  - `the choice survives reload and navigation; a week with weekend time forces it, and leaving that week hides it again`: hide, then `page.reload()`, and the weekend is still hidden. Click Previous week: `Sat 5` is visible, `aria-pressed="true"`, `aria-disabled="true"`, the icon span's computed `opacity` is `"0.45"`, and the toggle's own opacity is `"1"`. Hover: the tooltip reads `weekend has time this week` at computed opacity `"1"`. Click: still `Sat 5`, still `aria-pressed="true"`, and `localStorage.getItem("weekend")` is still `"hidden"`. Click Next week: `Sat 12` is gone again.
  - `with storage unavailable, all seven days show and nothing throws`: an `addInitScript` defines `window.localStorage` as a getter that throws a `DOMException("denied", "SecurityError")`. Collect `page.on("pageerror")`. Open, press the toggle, and `Sat 12` is still there. Zero page errors.
  - `a press after a failed re-read leaves the alert`: open, re-route `/api/week` to 500, click Refresh, wait for the alert, press the toggle. The alert is still there and no table is drawn. Mirror #30's `a lookup that lands after a failed re-read leaves the alert`.
  - `with the weekend hidden, a Friday cell opens its own day's dialog`: hide, then click RIDGE-1's `td` nth(4) button. The dialog opens scoped to 2026-09-11, the same assertion the existing `every cell is a control that opens the entries dialog for its ticket` makes.
  - Extend `the three week controls share one height` (near line 771) so the toggle also measures 36px.

  In `table-keys.spec.ts`, in the Week block, set `localStorage.setItem("weekend","hidden")` with `addInitScript`:
  - `with the weekend hidden, Down from Friday focuses the next row's Friday`: `weekDayCell(page,"RIDGE-1",4)` → ArrowDown → `weekDayCell(page,"RIDGE-2",4)` is focused, and ArrowUp goes back.
  - `with the weekend hidden, Tab from Friday reaches the next row's key`: `weekDayCell(page,"RIDGE-1",4)` → Tab → `weekKeyLink(page,"RIDGE-2")` is focused.
  - `with the weekend shown, Tab from Friday reaches Saturday`: no init script, Friday → Tab → `weekDayCell(page,"RIDGE-1",5)` is focused.

  In `instance-dot.spec.ts`, insert `"button|Hide weekend"` after `"button|Next week"` in `WEEK_TABS`, and raise the Week `focusTrail(page, 14)` at line 264 to 15.

- [ ] **Step 3: Run them, watch them fail.** `make test-e2e E2E_ARGS='tests/week.spec.ts tests/table-keys.spec.ts tests/instance-dot.spec.ts'`. Expected: the new tests fail, with no button named "Hide weekend".

- [ ] **Step 4: Implement in `views/week.ts`.**
  - In `render`, make `nav`, a `span` with class `contents`, and append it to `controls`. `paintWeek` does `nav.replaceChildren(...weekControls(painting))`. `show()`'s catch tests and appends to `nav`, not `controls`.
  - Build `const weekend = weekendToggle(onPress)` once. `onPress` returns early when the toggle is `aria-disabled`, when `lastRollup` is null, or when `painted === null`. Otherwise it calls `setWeekendHidden(!weekendHidden())` and `repaint(lastRollup, lastMarked)`.
  - In `paintWeek`, read `const hidden = weekendHidden()` and pass `{ loading, hideWeekend: hidden }` to `weekGrid`. Call `paintWeekendToggle(weekend, hidden, weekendHasTime(painting, marked))`. If `!weekend.button.isConnected`, append the button and tooltip to `controls`.
  - Keep no in-memory copy of the choice.

- [ ] **Step 5: Run them, watch them pass, then mutate.** Rebuild the toggle inside `weekControls` (the focus test must fail). Drop the `aria-disabled` early return (the forced press test must fail). Drop the `painted === null` guard. Set `aria-pressed` from `hidden && !forced`. Put `opacity-45` on the button instead of the mark. Remove `anchor="end"`. Each must fail a test. Restore. Then run the whole of `week.spec.ts`, `table-keys.spec.ts`, `instance-dot.spec.ts` and `keyboard-audit.spec.ts`.

- [ ] **Step 6: Commit**

```bash
git add web/src/views/week.ts .claude/e2e/tests/week.spec.ts .claude/e2e/tests/table-keys.spec.ts .claude/e2e/tests/instance-dot.spec.ts
git commit -m "feat(week): an icon toggle hides the weekend, forced when it holds time (#31)"
```

---

### Task 4: Focus survives the weekend leaving under a dialog

**Files:**
- Modify: `web/src/views/week.ts` (`refocusCell`)
- Test: `.claude/e2e/tests/week.spec.ts` (in `the weekend toggle`)

**Interfaces:**
- Consumes: Task 3's paint path.
- Produces: `refocusCell(opener)` focuses the same row's cell at the same index. If that cell has no button, it focuses the row's last day cell (`td:nth-last-child(2) button`).

- [ ] **Step 1: Write the failing e2e test** `a Saturday cell whose weekend leaves under the dialog returns focus to the row's Friday`. Set `localStorage.setItem("weekend","hidden")` in `addInitScript`. Stub a stateful week where RIDGE-1 has Monday 1h pushed and Saturday 1h unpushed (entry id 1, so the week is forced), with the entries and DELETE routes set up as the delete test near `week.spec.ts:2340-2450` does. Open RIDGE-1's Saturday cell (`td` nth(5) button). Delete the entry with `Delete the 09:00 entry` and then `Delete`. The DELETE answers 204 and the week stub switches to Monday only. Wait for the header to lose `Sat 12`. Close the dialog. Expect RIDGE-1's `td` nth(4) button to be focused.

- [ ] **Step 2: Run it, watch it fail.** Expected: focus is on `body`.

- [ ] **Step 3: Implement** the fallback in `refocusCell`: `(row?.children[cellIndex]?.querySelector("button") ?? row?.querySelector("td:nth-last-child(2) button"))?.focus()`.

- [ ] **Step 4: Run it, watch it pass, then mutate.** Remove the fallback, and the test must fail. Restore. #30's `a lookup that lands under an open dialog leaves focus on the row's cell when it closes` must still pass.

- [ ] **Step 5: Commit**

```bash
git add web/src/views/week.ts .claude/e2e/tests/week.spec.ts
git commit -m "fix(week): focus returns to Friday when the weekend leaves under the dialog (#31)"
```

---

### Task 5: The design of record draws the toggle

**Files:**
- Modify: `docs/superpowers/specs/2026-09-02-week-view-design.md` ("The grid", after its first paragraph)
- Modify: `docs/superpowers/prototypes/2026-09-03-app-prototype.html` (`<defs>`, the Week `.ctlgroup` near line 467, a new strip after `.stopdemo`'s close near line 558, the caption near line 565)

- [ ] **Step 1: Add to the design doc**, after "Columns are Monday through Sunday, then a row total. …":

  > **The weekend can be hidden** (owner, 2026-11-04, #31). An icon toggle after Next week, at the same 36px as the other week controls, hides Saturday and Sunday: their header cells, every row's two cells and the footer's two day totals go, and the five weekdays take the width. The choice is kept per browser in `localStorage`, like the theme, and the weekend shows until the owner hides it; with storage unavailable all seven days show. **A week that holds weekend time always shows its weekend**, whatever the choice: a Saturday or Sunday cell with any entry (a push state, a pending delete included), a day total with a push state, or a push failure on that day. "Forced" is per week, so the next week without weekend time hides it again. In a forced week the toggle is `aria-disabled` (not `disabled`, so its tooltip still opens), only its icon dims, and a press changes nothing. Its accessible name is always "Hide weekend" and `aria-pressed` is true while the choice is "hidden", forced weeks included; its tooltip, anchored to its right edge, reads "hide weekend", "show weekend" or "weekend has time this week". Row and week totals always sum all seven days, which is safe because a hidden weekend holds no time.

- [ ] **Step 2: Draw it in the prototype.** Never add a doctype.
  - Add `<g id="p-weekend">` with the ticket's four elements to `<defs>`, keeping the `stroke-dasharray` on the last path.
  - At the end of the Week view's `.ctlgroup`, after Next week, add `<button class="wctl icon" aria-label="Hide weekend" aria-pressed="false"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><use href="#p-weekend"/></svg><span class="tip end">hide weekend</span></button>`.
  - After `.stopdemo` closes, still inside `.pt`, add a static strip `<div class="m-wkstrip">` with three items. Each holds a caption `<p class="m-wkcap">` over a `.ctlgroup` copy (Previous week, This week, Next week, then the toggle):
    - "Weekend shown": `aria-pressed="false"`, tooltip `hide weekend`.
    - "Weekend hidden": `aria-pressed="true"`, tooltip `show weekend`.
    - "Forced: this week has weekend time": `aria-pressed="true" aria-disabled="true"`, `style="opacity:.45"` on the svg, and `<span class="tip end" style="opacity:1">weekend has time this week</span>`.
  - CSS beside `.stopdemo`: `.m-wkstrip { display: flex; gap: 28px; flex-wrap: wrap; margin-top: 28px; color: var(--ink); }` and `.m-wkcap { font-size: 13px; color: var(--ink-muted); margin: 0 0 34px; }`. The bottom margin leaves room for the open tooltip above the forced control. Neither class collides with the companion frame's.
  - Caption: "the three week controls share one 36px height" becomes "the three week controls and the weekend toggle share one 36px height". Add the sentence: "The toggle hides Saturday and Sunday; a week holding weekend time shows them anyway, and the toggle dims its icon and says why (strip below)."

- [ ] **Step 3: Capture the prototype in the companion frame, in both themes.** The capture files live in the scratchpad, which the run mounts as `/scratch`. `.claude/e2e/test-results` is root-owned and wiped at the start of a run, so do not use it.
  - `S=/tmp/claude-1001/s/088179280343/scratchpad; mkdir -p $S/shots-31; sed -e '/<!-- CONTENT -->/{r docs/superpowers/prototypes/2026-09-03-app-prototype.html' -e 'd}' /home/dion/.claude/plugins/cache/claude-plugins-official/superpowers/7.0.2/skills/brainstorming/scripts/frame-template.html > $S/proto-framed-31.html`
  - Write a throwaway spec, `.claude/e2e/tests/zz-capture-31.spec.ts`. Never `git add` it. It opens `file:///scratch/proto-framed-31.html` and screenshots the Week header with its card, then the `.m-wkstrip`, in dark. It clicks `#lm-toggle` and repeats in light. It writes `/scratch/shots-31/prototype-weekend-{week,states}-{dark,light}.png`.
  - Run: `docker compose --profile e2e run --rm -v $S:/scratch playwright sh -c 'npm ci --no-audit --no-fund && npx playwright test tests/zz-capture-31.spec.ts --project=firefox'; docker compose --profile e2e rm --stop --force app-e2e`.
  - Delete the spec. Look at all four images: one toggle in the header, three states in the strip, and the forced one dimmed with its tooltip at full strength.

- [ ] **Step 4: Commit**

```bash
git add docs/superpowers/specs/2026-09-02-week-view-design.md docs/superpowers/prototypes/2026-09-03-app-prototype.html
git commit -m "docs: Week's weekend toggle in its three states (#31)"
```

---

### Task 6: Verify against the mockup, take screenshots, run the gate

**Files:** none committed.

- [ ] **Step 1: Compare the build with the mockup.** Frame the mockup as in Task 5 Step 3, substituting `weekend-icon.html` and writing `$S/mock-framed-31.html`. In a throwaway spec run with the same `-v $S:/scratch` command, stub `/api/week` with the mockup's week (Week 36 · 31 Aug – 6 Sep, the mockup's rows, keys and summaries). Measure the mockup's three frames and the app's three states at the same content width as the mockup's `.m-frame` (1150px with 24px padding). Report each line with the value from each side:
  - the toggle's box (36×36), its gap to Next week (4px), its radius, and its rest and hover colours in both themes
  - the icon: 18px, `stroke-width` 1.9, and the four elements verbatim
  - hidden and shown draw the same at rest
  - forced: icon opacity .45, toggle opacity 1, tooltip opacity 1, the tooltip's right edge against the toggle's right edge, and the tooltip text
  - hidden grid: the header cell texts, each weekday column's width, the Total column's width and the Ticket column's width, against the mockup's hidden frame
  - the Ticket column's width hidden and shown. It must be unchanged. Note for #30's open question how much width the five day columns gain.

  List every difference. Report these as differences the ticket forces, or as readings, for the owner: the fixed accessible name against the mockup's per-state `aria-label`, `stroke-linejoin="round"`, `cursor: not-allowed` on the forced toggle, and the Friday focus fallback. Also name what the mockup does not draw and the build settled from the ticket's or the language's words: the toggle's focus ring, the forced toggle's hover, the empty week, and the failed first read.

- [ ] **Step 2: Screenshots, light and dark.** Use a throwaway spec against the e2e app, with the same mount. Set the theme as `theme.spec.ts` does (`localStorage.setItem("theme", …)` in `addInitScript`), and set `weekend` the same way. Stub the mockup's week with weekday time only, plus a second week with Saturday time for the forced state. Capture at rest: park the pointer and blur. For the forced shot, hover the toggle so its tooltip is open. Write `/scratch/shots-31/week-weekend-{shown,hidden,forced}-{dark,light}.png`. Delete the spec and commit no image. The images are attached to the PR later with `.claude/tools/pr-attach.sh`.

- [ ] **Step 3: Run the full gate**

Run: `make verify && make test-e2e`
Expected: both green, in Firefox and Chromium. Paste the tail of each run's output into the report.

- [ ] **Step 4: Tick the acceptance criteria** on issue #31 that these runs prove. Leave the screenshot criterion for the PR.
