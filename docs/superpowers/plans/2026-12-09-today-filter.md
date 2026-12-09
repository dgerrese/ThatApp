# #25 — Today: filter the issue list: Implementation Plan

**Date:** 2026-12-09
**Supersedes:** nothing
**Superseded by:** nothing

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A "Filter" button beside Refresh opens a menu that narrows Today's assigned-issue cards by status, instance and "Logged today". The choice is kept in `localStorage` and always visible as a cue, and the cards repack when it changes.

**Architecture:**
- **Pure first.** `web/src/today-filter.ts` holds the filter, the counts, the options, the stored choice and the tally text. It has no DOM, and table-driven node tests cover it.
- **Placement.** `placementArgs` in `web/src/card-stacks.ts` decides what `placeInStacks` gets: the visible cards only, and an empty memory when the filter changed.
- **The menu.** `that-filter-menu` is a light-DOM element. It is a thin shell over `web/src/filter-menu.ts` (`mountFilterMenu`), which paints the button, the menu, the cue and a live region, and handles the keyboard. happy-dom tests cover it. The element dispatches the new choice. It never stores anything.
- **Today.** `today.ts` owns the choice (`regions.filter`). It writes the choice to storage, builds only the matching rows in each card, hides cards, paints "n of m issues", and shows the nothing-matches line. A filter change redraws through `renderResponse(…, { restack: true })`.

**Tech Stack:** Vanilla TypeScript (strict, `noUncheckedIndexedAccess`), Tailwind v4, `node --test` with happy-dom, Playwright (Firefox and Chromium).

**Spec:** GitHub issue #25 (`gh issue view 25`). Its body holds the owner's design session of 2026-11-04, the builder's calls and the acceptance criteria. The one comment holds the refinement decisions the body already carries.
- **The drawing of record** is `/home/dion/Projects/personal/ThatApp/.superpowers/brainstorm/48100-1793790116/content/today-filter-menu-v3.html`. It is git-ignored, read-only and live.
  - Its first `<style>` block (lines 15–44) holds every `m-*` rule this plan cites.
  - The markup is at lines 456–463, and the behaviour is the last `<script>` (lines 839–925).
  - The `.m-chip*` and `.m-forms` rules belong to the chip form the owner rejected. Ignore them.
- **Background:** `docs/superpowers/specs/2026-09-03-today-and-week-design.md` (Layout decision 2, Today), `docs/superpowers/specs/2026-08-20-visual-design-language.md`, and the prototype `docs/superpowers/prototypes/2026-09-03-app-prototype.html`.
- **Stacking.** This branch is stacked on #34 → #14 → #27. `today.ts` already carries #27's estimate bars and #14's `details-position`.

## OPEN QUESTIONS

None. The ticket and the drawing settle everything that changes what gets built. The gaps are filled by the builder's calls below, and Task 9 reports each one to the owner as a reading.

## Builder's calls (the most conservative reading; the owner can reverse any)

These are in addition to the calls the ticket body already records.

- **Rows are built, not hidden.** A card builds only its matching rows. `renderResponse` rebuilds every card already (on a pin, Refresh, or an undone mark), so this adds no new path. It also keeps three existing rules right without more code: the last-row hairline (`.that-tbl tbody > :last-child td`), arrow-key row movement (`table-keys`), and the key-column measurement. The drawing sets `tr.hidden` instead, and on screen the two look the same.
- **Instances are stored by id and statuses by lower-cased name.** The stored value is `localStorage["thatapp.filter.today"]` = `{"statuses":["in review"],"instances":[2],"loggedToday":true}`. The key follows `thatapp.sort.<id>`. An empty choice removes the key.
- **Status labels.** The four known statuses use the drawing's spelling: "To Do", "In Progress", "In Review", "Blocked". Matching ignores case. Any other status uses the spelling of its first row in instance order, then row order. "Any others" are listed in that first-seen order, after the four.
- **"Logged today"** means the row's figure is above zero (`regions.totals`, the same number the row shows), or the row's ticket has the running timer.
- **"In the list" for instances** means an instance with at least one row after Pinned takes its tickets. An error card and an empty card add no instance choice. A stored choice for such an instance is ignored and kept, like a stale status.
- **An error card and nothing matching.** Error cards stay in their stacks, and the "No assigned issues match the filter." line shows under the stacks. "Shown" counts rows only, so an error card does not stop the line.
- **The re-apply that runs on a change of run.** The filter re-applies on an entries change. It also re-applies when a run **starts or switches ticket**, because that can only add a row. A stop never re-applies through the timer: `stopTimerNow` fires `TIMER_CHANGED` (`setRunning(null)`) before `announceEntriesChanged`, so a timer-side re-apply would read the old totals and the cards would jump twice. A row leaves through the entries path instead. A stop that keeps no time announces no entries change, so that row stays until the next one (an owner reading). The filter never re-applies on a tick. No `runIdentity` move is needed: Today keeps the last running ticket's `totalKey` and compares it.
- **"Logged today" waits for the totals.** `Regions.totalsRead` turns true on the first successful entries read. Until then, and for as long as the entries read has failed, a stored "Logged today" is treated as not applicable, the way a stale choice is: it is kept, not applied, not counted on the button, and the Today section is left out of the menu. It is never read as "nothing matches". The first paint announces nothing.
- **A re-apply restacks only when the set of visible cards changed.** That is the ticket's "shows or hides a card". A re-apply that changes only the rows inside visible cards keeps placement.
- **The menu is a disclosure, not an ARIA menu.**
  - The button carries `aria-expanded` and `aria-controls`, without the drawing's `aria-haspopup="true"`. That attribute announces a `role="menu"`, which arrow-key navigation would then have to honour.
  - Each section is `role="group"` labelled by its heading.
  - Each choice is a native check box inside its `<label>`.
  - Focus stays on the button when the menu opens. Tab goes into the menu, which follows the button in DOM order, and Space toggles a box.
  - Escape anywhere in the widget closes the menu and focuses the button.
  - The menu closes when focus leaves the widget (the `focusout` rule of `that-issue-search`).
  - The menu stays open while boxes are toggled, as in the drawing. Counts update in place, so the focused box survives.
- **Where focus goes after a clear.** "Clear" in the cue and "Clear the filter" in the results both focus the Filter button, because the control that was pressed goes away. "Clear all" stays in the open menu and keeps focus.
- **The announcement.** A visually hidden `role="status"` region inside the widget reads "Showing {n} of {m} assigned issues". It is written when the shown count changes while a filter is active, and on the change that clears one. It is not written at the first paint.
- **The filter is shown exactly when the cards are.** It is hidden while loading, with no instances, and while the issues read has failed. In that last case Refresh shows beside the alert, but the filter has nothing to act on.
- **Menu elevation.** The menu uses `shadow-popover`, the recipe every popover in the app uses (`that-issue-search`'s panel). The drawing writes `0 12px 30px -10px rgba(0,0,0,.6)` in both themes. Task 9 reports this as a forced difference.
- **The funnel is 16px**, as drawn. `toolbarButton` gains an optional `size` (default 17), and Refresh stays 17.
- **"n of m issues".** The noun follows m: "1 of 1 issue", "2 of 4 issues". While a filter is active the tally reads "n of m" on every visible card, even when n = m ("4 of 4 issues"), as the drawing does. With no filter, the tally is unchanged.
- **Storage that throws.** The filter still works in the page for the visit. Nothing is kept, and nothing throws. This is `that-table`'s rule for the sort.

## Global Constraints

- Docker only. There is no Go, Node or npm on the host.
  - The worktree is `/home/dion/Projects/personal/ThatApp-autopilot`, on branch `issue-25-today-filter`. Its `.env` sets `COMPOSE_PROJECT_NAME=thatapp-autopilot` and `THAT_PORT=8091`.
  - Web unit tests: `docker compose run --build --rm --no-deps web node --test src/<file>.test.ts`
  - e2e: `make test-e2e E2E_ARGS="tests/<spec>.ts"`
  - The gate: `make verify`, then `make test-e2e`.
- TypeScript rules:
  - Vanilla TypeScript with `strict` and `noUncheckedIndexedAccess`.
  - No `any`, no `as any`, no non-null assertion.
  - Light DOM only.
  - No `*.test.ts` imports a file that calls `customElements.define`.
  - A node test asserts on values read from an element, never on the element itself (CB#206).
- Tailwind v4 utilities. `vocabulary.test.ts` forbids `rounded-[…]` literals in `.ts`.
- **Show and hide with the `hidden` attribute (`element.hidden`).** The repo already does this beside `display` utilities: Refresh is `inline-flex` with `.hidden = true` (asserted hidden in `today.spec.ts:141`), and the search panel is `flex` with `panel.hidden`. Do not toggle a `hidden` class.
- **TDD with mutation.**
  - RED fails on an assertion, never on a compile error. Each test task first adds the exported names with stub bodies that return zero values, then quotes the failing assertion.
  - Every assertion is proven by a hand mutation that turns it red, and the task report names the mutation.
- Copy, exactly:
  - The button: "Filter", or "Filter · {k}" while k choices are active.
  - The section headings: "Status", "Instance", "Today".
  - The Today choice: "Logged today".
  - The menu foot: "Clear all".
  - The cue: "Showing {n} of {m} · Clear".
  - The empty line: "No assigned issues match the filter." with the button "Clear the filter".
  - The card tally: "{n} of {m} issues · {time}".
  - The live region: "Showing {n} of {m} assigned issues".
  - The middot is the typed character `·` with a space on each side.
- Commits: subagents commit and never push. If signing fails, run `git -c commit.gpgsign=false commit …`. Every message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- **Measure against the drawing's render, not against the build.** The #14 ledger's lesson: frame the drawing in the companion frame (`frame-template.html`) and read both sides' computed styles.
- Accessibility is never traded for a match with the drawing. A change to the keyboard model goes to the owner as a reading.

## Review Focus

1. **The focused check box survives a toggle.** If the menu rebuilt its boxes on every change, the focused box would be removed. Its `focusout` would then close the menu under the keyboard user. Pinned in Task 5 (the test "toggling a box keeps focus on it and the menu open") and in Task 6's keyboard e2e.
2. **A stale choice must not blank the list in silence.** Store `In Review`, pin the last In Review ticket, then reload. The list shows unfiltered, the button reads "Filter", and the storage still holds `in review`. Pinned in Task 1 (the row "a stored status not in the list is ignored") and in Task 6's e2e "in the list means after Pinned".
3. **A failure is never hidden.** A filter on one instance must leave another instance's error card on screen. Pinned in Task 1 ("an error card stays visible under every filter") and in Task 6's e2e.
4. **Storage that throws on read or write.** The list shows unfiltered, the menu still filters for the visit, and the page logs no error. Pinned in Task 2 (`parseFilterChoice` rows) and in Task 6's e2e (an `addInitScript` makes `localStorage.getItem` and `setItem` throw, and the test asserts no `pageerror`).
5. **Search is untouched.** With a filter hiding BRAVO-1, searching for "BRAVO-1" still lists it. Pinned in Task 6's e2e.

---

### Task 1: The pure filter and the options

**Files:**
- Create: `web/src/today-filter.ts`, `web/src/today-filter.test.ts`

**Interfaces:**
- Produces (`today-filter.ts`):
```ts
export interface FilterRow { key: string; status: string; loggedToday: boolean }
export interface FilterInstance { id: number; name: string; failed: boolean; rows: FilterRow[] }
export interface FilterChoice { statuses: string[]; instances: number[]; loggedToday: boolean }
export interface StatusOption { key: string; label: string }
export interface FilterOptions { statuses: StatusOption[]; instances: { id: number; name: string }[] }
export interface CardFilter { visible: boolean; shownKeys: string[]; total: number }
export interface FilterResult { active: number; shown: number; total: number; cards: Map<number, CardFilter> }
export const NO_FILTER: FilterChoice; // { statuses: [], instances: [], loggedToday: false }
export function statusKey(status: string): string;                 // status.toLowerCase()
export function filterOptions(instances: readonly FilterInstance[]): FilterOptions;
export function applyFilter(instances: readonly FilterInstance[], choice: FilterChoice): FilterResult;
```
- **The semantics** (the tests pin each one):
  - `filterOptions` lists only statuses and instances that occur in `rows`. Statuses come in the order To Do, In Progress, In Review, Blocked, then others by first sighting. Instances come in input order.
  - In `applyFilter`, a section's effective choice is the stored choice limited to `filterOptions`. An empty effective section does not constrain.
  - Choices inside a section combine with OR. Sections combine with AND.
  - `active` is the number of effective choices, counting "Logged today" as one.
  - `shownKeys` keeps row order.
  - `total` is the instance's row count. `FilterResult.total` and `shown` are summed over all instances.
  - `visible` is `failed || active === 0 || shownKeys.length > 0`.

- [ ] **Step 1: Write the failing tests.** Write `void test("applyFilter", …)` as one table of cases, in `card-stacks.test.ts`'s style. Each case gives `instances`, `choice`, and the expected `active`, `shown`, `total`, and per card `[id, visible, shownKeys]`. The fixture:
  - Alpha (id 1): ALPHA-1 "To Do", ALPHA-2 "In Review" (logged), ALPHA-3 "In Progress"
  - Bravo (id 2): BRAVO-1 "in review", BRAVO-2 "To Do" (logged)
  - Charlie (id 3): failed, no rows
  - Delta (id 4): no rows

  The cases:
  - "nothing chosen shows all": `active` 0, `shown` 5, `total` 5, and every card visible, including Delta's empty card and Charlie's error card.
  - "status alone": `["in review"]` gives ALPHA-2 and BRAVO-1. Alpha and Bravo are visible, Delta is hidden, Charlie is visible.
  - "status case is ignored": the row "in review" matches the choice `in review`. The options list one "In Review" (asserted in the `filterOptions` table).
  - "OR inside a section": `["to do","in progress"]` gives ALPHA-1, ALPHA-3 and BRAVO-2.
  - "instance alone": `[2]` gives BRAVO-1 and BRAVO-2. Alpha is hidden.
  - "logged today alone" gives ALPHA-2 and BRAVO-2.
  - "AND across sections": `in review` + instance 2 gives BRAVO-1 only, with `active` 2.
  - "a stored status not in the list is ignored": `["blocked"]` gives `active` 0 and all 5 shown. The input `choice` object is unchanged (`deepEqual` against a copy taken before).
  - "a stored instance not in the list is ignored": `[9]` and `[4]` (Delta has no rows) both give `active` 0.
  - "a stale choice beside a live one in the same section": `["blocked","to do"]` gives `active` 1 and the To Do rows.
  - "nothing matches": `in progress` + logged gives `shown` 0. Alpha and Bravo are hidden, Charlie stays visible.
  - "an error card stays visible under every filter": loop over every non-empty choice above and assert Charlie is visible in each.
  - "a running timer counts as logged today": the caller sets `loggedToday`, so this is one row whose `loggedToday: true` came from the timer. Task 6 builds rows through `isRunningTicket`. Its e2e covers the wiring.

  Write `void test("filterOptions", …)` as a second table:
  - Statuses come in the order To Do, In Progress, In Review, Blocked, then "Waiting", "QA", given rows in the order QA, Blocked, Waiting.
  - Two spellings of one status give one option, with the canonical label for a known status and the first-seen label for an unknown one.
  - The instances are Alpha and Bravo only (no failed or empty instance).
- [ ] **Step 2: Stub, then watch them fail.**
  - The stubs: `filterOptions` returns `{statuses:[],instances:[]}`, and `applyFilter` returns `{active:0,shown:0,total:0,cards:new Map()}`.
  - Run: `docker compose run --build --rm --no-deps web node --test src/today-filter.test.ts`.
  - Expected: FAIL on "nothing chosen shows all" `shown` (`0 !== 5`).
- [ ] **Step 3: Implement.** Write the four known labels as one `const KNOWN_STATUSES = ["To Do","In Progress","In Review","Blocked"]`. Compute presence in `applyFilter` from `filterOptions(instances)`, so that the two cannot disagree.
- [ ] **Step 4: Watch them pass**, then run `make lint tsc`. Mutations, restoring after each:
  - Drop the presence limit. The stale rows fail.
  - Join sections with OR. "AND across sections" fails.
  - Drop `failed ||`. The error-card row fails.
  - Compare statuses case-sensitively. The case row fails.
- [ ] **Step 5: Commit**: `git add web/src/today-filter.ts web/src/today-filter.test.ts && git commit -m "feat(web): the Today filter as a pure function (#25)"`

---

### Task 2: The counts, the toggle, the stored choice and the tally text

**Files:**
- Modify: `web/src/today-filter.ts`, `web/src/today-filter.test.ts`

**Interfaces:**
- Consumes: Task 1's types and the presence rule.
- Produces:
```ts
export interface ChoiceCounts { statuses: Map<string, number>; instances: Map<number, number>; loggedToday: number }
export type ChoiceChange = { section: "status"; key: string } | { section: "instance"; id: number } | { section: "loggedToday" };
export function countChoices(instances: readonly FilterInstance[], choice: FilterChoice): ChoiceCounts;
export function toggleChoice(choice: FilterChoice, change: ChoiceChange, on: boolean): FilterChoice;
export function parseFilterChoice(stored: string | null): FilterChoice;
export function serializeFilterChoice(choice: FilterChoice): string | null;
export function issueCountText(shown: number, total: number, filtered: boolean): string;
export function isLoggedToday(seconds: number | undefined, running: boolean): boolean; // (seconds ?? 0) > 0 || running
export type FilterRedraw = "cards" | "rows" | "counts";
export function diffFilter(prev: FilterResult | null, next: FilterResult): FilterRedraw;
```
- **The semantics:**
  - A section's count for an option is the number of rows that would show if that option alone were chosen in the section, with the other sections' effective choices applied. The section's own choice is ignored. That is the drawing's `passes(card, tr, except)`.
  - Every option in `filterOptions` has an entry, and 0 is reported as 0.
  - `loggedToday` is the number of logged rows under the status and instance choices.
  - `toggleChoice` returns a new object. It never drops stale entries, never duplicates, and lower-cases status keys.
  - `parseFilterChoice` returns `NO_FILTER` for `null`, bad JSON or a non-object. It keeps only string statuses (lower-cased), finite integer instance ids, and a boolean `loggedToday` (anything else is `false`).
  - `serializeFilterChoice` returns `null` for an empty choice.
  - `diffFilter` returns "cards" when `prev` is null or the set of visible card ids differs, "rows" when only some card's `shownKeys` differ (order included), and "counts" otherwise.
  - `issueCountText(n, m, false)` is "{m} issue(s)". `issueCountText(n, m, true)` is "{n} of {m} issue(s)". The noun is plural unless m is 1.

- [ ] **Step 1: Write the failing tests** on Task 1's fixture.
  - `countChoices` table:
    - "nothing chosen": statuses to do 2, in progress 1, in review 2; instances 1→3, 2→2; loggedToday 2.
    - "a section's counts ignore its own choice": `in review` chosen. The status counts are unchanged from "nothing chosen", the instance counts are 1→1 and 2→1, and loggedToday is 1.
    - "counts follow the other sections": instance 2 chosen gives to do 1, in progress **0** (present in the map as 0), in review 1, and loggedToday 1.
    - "logged today narrows the others": gives to do 1, in review 1, in progress 0, and instances 1→1, 2→1.
    - "a stale choice does not narrow": `blocked` chosen gives the "nothing chosen" counts.
  - `toggleChoice` table: on/off for each section; an off on a stale status keeps the other stale ones; "In Review" on stores `in review`; turning on twice stores it once.
  - `parseFilterChoice` / `serializeFilterChoice` table: `null`, `"{"`, `"[]"`, `"7"`, `{"statuses":[1,"QA"],"instances":["2",3,1.5],"loggedToday":"yes"}` gives `{statuses:["qa"],instances:[3],loggedToday:false}`, and the round trip of a full choice. Serialize `NO_FILTER` gives `null`.
  - `isLoggedToday` table: `(undefined,false)` false; `(0,false)` false; `(1,false)` true; `(0,true)` true; `(undefined,true)` true.
  - `diffFilter` table: null prev → "cards"; a card shown → "cards"; a card hidden → "cards"; same cards, one row added → "rows"; same cards, rows reordered → "rows"; identical → "counts".
  - `issueCountText` table: `(4,4,false)` "4 issues"; `(1,1,false)` "1 issue"; `(1,4,true)` "1 of 4 issues"; `(4,4,true)` "4 of 4 issues"; `(1,1,true)` "1 of 1 issue".
- [ ] **Step 2: Stub** (empty maps, `choice` returned unchanged, `NO_FILTER`, `null`, `""`) **and watch them fail.** Expected: FAIL on "nothing chosen" status `to do` (`undefined !== 2`).
- [ ] **Step 3: Implement.** Reuse Task 1's single predicate. Give it an `except` section rather than a second copy of the matching rule.
- [ ] **Step 4: Watch them pass**, then run `make lint tsc`. Mutations:
  - Apply the section's own choice to its counts. "ignore its own choice" fails.
  - Skip zero entries. The "0" row fails.
  - Drop the lower-casing in `toggleChoice`. Its row fails.
  - Drop `|| running`. The `isLoggedToday` row fails.
  - Compare only the card ids in `diffFilter`. The "one row added" row fails.
  - Accept non-integer ids. The parse row fails.
- [ ] **Step 5: Commit**: `git add web/src/today-filter.ts web/src/today-filter.test.ts && git commit -m "feat(web): the filter's counts and its stored choice (#25)"`

---

### Task 3: What placement is given

**Files:**
- Modify: `web/src/card-stacks.ts`, `web/src/card-stacks.test.ts`, `web/src/views/today.ts` (`arrangeCards`, `renderResponse`, the `stackOf` comment)

**Interfaces:**
- Produces:
```ts
export interface StackedCard extends CardHeight { hidden: boolean }
export function placementArgs(
  cards: readonly StackedCard[],
  remembered: ReadonlyMap<number, Stack>,
  restart: boolean,
): { cards: CardHeight[]; remembered: ReadonlyMap<number, Stack> };
```
  It returns the visible cards only (`{id, height}`) in input order, and `new Map()` when `restart` is set, otherwise a copy of `remembered`. The return type of `remembered` is `Map<number, Stack>`.
- `today.ts`:
  - `renderResponse(regions, response, options?: { restack?: boolean })` passes `restack` to `arrangeCards(regions, restart = false)`.
  - `arrangeCards` computes `args = placementArgs(…)` (heights from `offsetHeight + gap`, `hidden` from `card.element.hidden`) and assigns `regions.stackOf = args.remembered` **before** its `if (!regions.twoStacks) return;`. A restart at one column must still empty the memory, or a later widening reuses the old stacks. Above the breakpoint it then calls `placeInStacks(args.cards, args.remembered)`. Refresh's own `regions.stackOf = new Map()` in `refreshResults` stays as it is: its comment explains why it sits there.
  - The `Regions.stackOf` comment names the three moments: Today opening, Refresh, and a filter change. It also says that a hidden card drops out of `stackOf`, so a card shown again is placed fresh.
  - The resize observer still calls `arrangeCards(regions)` without a restart.

- [ ] **Step 1: Write the failing tests.** Add `void test("placementArgs", …)` as a table:
  - "a filter change starts over": the remembered `[[1,"right"]]` with restart gives an empty `remembered`.
  - "any other redraw keeps it": the same input without restart gives `remembered` with `1 → "right"`.
  - "a hidden card is not placed": cards 1 (hidden), 2 and 3 give ids `[2,3]`.
  - "order is kept".

  Also add one combined case through `placeInStacks`. Under a filter that hides card 1 of heights 400, 150 and 60, with restart, the result is 2 → left and 3 → right.
- [ ] **Step 2: Stub** (`{ cards: [], remembered: new Map() }`) **and watch them fail.** Expected: FAIL on "any other redraw keeps it" (`undefined !== "right"`).
- [ ] **Step 3: Implement**, and wire it into `arrangeCards`. Behaviour is unchanged until Task 6, because no card is hidden yet.
- [ ] **Step 4: Watch them pass.** Run `make test-web lint tsc`, then `make test-e2e E2E_ARGS="tests/instance-stacks.spec.ts"` (it must stay green). Mutations:
  - Ignore `restart`. "starts over" fails.
  - Keep hidden cards. "a hidden card is not placed" fails.
- [ ] **Step 5: Commit**: `git add web/src/card-stacks.ts web/src/card-stacks.test.ts web/src/views/today.ts && git commit -m "refactor(web): placement is given the visible cards and a restart (#25)"`

---

### Task 4: The menu's paint

**Files:**
- Create: `web/src/filter-menu.ts`, `web/src/filter-menu.test.ts`
- Modify: `web/src/icons.ts` (add `"filter"`), `web/src/icons.test.ts` (add `"filter"` to "the marks the listing views need"), `web/src/toolbar-button.ts` (`size?: number`, default 17)

**Interfaces:**
- Consumes: `FilterOptions`, `ChoiceCounts`, `FilterChoice`, `statusKey` (Tasks 1–2), `toolbarButton`, `iconMarkup`.
- Produces:
```ts
export interface FilterMenuModel {
  options: FilterOptions; counts: ChoiceCounts; choice: FilterChoice;
  active: number; shown: number; total: number;
}
export interface FilterMenuParts {
  button: HTMLButtonElement; label: HTMLSpanElement; panel: HTMLElement;
  cue: HTMLElement; live: HTMLElement;
}
export function buildFilterMenu(host: HTMLElement): FilterMenuParts; // appends wrapper + cue + live to host
export function paintFilterMenu(parts: FilterMenuParts, model: FilterMenuModel): void;
```
- The `filter` icon path is the drawing's, verbatim: `<path d="M4 5.5h16l-6.2 7.3v5.4l-3.6 1.8v-7.2Z"/>`.
- **Measurements from the drawing** (lines 15–44 and 124–125). These are the classes to use:
  - **The host and wrapper** (`.m-filter`): `ml-1 inline-flex flex-none items-center gap-2 whitespace-nowrap`. The menu's anchor (`.m-menu`) is `relative inline-block`.
  - **The button**: `toolbarButton({ icon: "filter", label: "Filter", size: 16 })`. That is the drawing's `.tbtn`: 36px high, padding 0 12px, gap 8px, 14px bold `text-ink-muted`, radius 4, `hover:bg-hover hover:text-ink`.
    - It carries `aria-expanded` and `aria-controls` (the panel id), and `flex-none whitespace-nowrap`.
    - While `active > 0`, it adds `bg-primary/16 text-ink hover:bg-primary/16`. That is `.m-menu .tbtn.m-active`: `color-mix(in oklab, var(--pri) 16%, transparent)`. The drawing's rule beats `.tbtn:hover`, so the tint holds on hover.
    - The label span reads "Filter" or "Filter · {active}".
  - **The panel** (`.m-pop`): `border-edge bg-raised shadow-popover absolute top-[calc(100%+6px)] left-0 z-30 flex min-w-[220px] flex-col rounded-md border p-1.5`, closed through the `hidden` attribute, and `tabindex="-1"` so that a mousedown on a label's text or count moves focus to the panel, inside the host, rather than to `<body>`.
  - **The section heading** (`.m-sect`): `px-2.5 pt-2 pb-1 text-[11.5px] font-bold tracking-[0.14em] uppercase text-ink-muted`. Every heading after the first also gets `mt-1 border-t border-edge pt-2.5`.
    - Each section is a `div role="group"` labelled by its heading id.
    - The headings read "Status", "Instance" and "Today".
    - A section with no options is left out. The Today section always shows.
  - **A choice** (`.m-pop label`): `flex cursor-pointer items-center gap-2.5 rounded-sm px-2.5 py-2 text-base hover:bg-hover`, plus `opacity-50` when its count is 0 (`.m-zero`). It holds a native `<input type="checkbox">` with `data-section` and `data-value`, the label text, and the count.
    - The count (`.m-n`) is `ml-auto font-mono text-sm text-ink-muted`.
    - A zero-count box stays enabled.
  - **The foot** (`.m-popfoot`): `mt-1 flex justify-end border-t border-edge px-1 pt-1.5 pb-0.5`. It holds the "Clear all" button.
  - **The text buttons** (`.m-clear`), shared by "Clear all", the cue's "Clear" and Today's "Clear the filter": `cursor-pointer px-1 text-sm font-bold text-primary`. Export them as `clearButton(text: string): HTMLButtonElement`.
  - **The cue** (`.m-cue`): `flex-none text-sm whitespace-nowrap text-ink-muted`. While active it reads "Showing {n} of {m} · " plus `clearButton("Clear")`. While inactive it is empty and `hidden`.
  - **The live region**: `sr-only`, `role="status"`. Task 5 writes it.

- [ ] **Step 1: Write the failing tests** on a happy-dom host, with the model built from Task 1's fixture and `countChoices`:
  - inactive: the label reads "Filter", the button has no `bg-primary/16`, the cue is hidden and empty, and the panel is hidden.
  - the headings in order are `["Status","Instance","Today"]`, the status labels are `["To Do","In Progress","In Review"]`, and the instance labels are `["Alpha","Bravo"]`. The counts read off `.font-mono` are `["2","1","2"]`.
  - a choice of instance 2: the "In Progress" label has `opacity-50`, its count reads "0", and its box is not disabled.
  - a choice of `in review`: that box is checked, the label reads "Filter · 1", the button has `bg-primary/16`, and the cue's text is "Showing 2 of 5 · Clear".
  - a stale `blocked` choice with `active` 0: no box carries `data-value="blocked"`, and the label reads "Filter".
  - the button's `aria-controls` equals the panel's id, and each group's `aria-labelledby` resolves to its heading's text.
  - there is one "Clear all" button in the panel.
- [ ] **Step 2: Stub** (`buildFilterMenu` returns bare elements, and `paintFilterMenu` does nothing) **and watch them fail.** Expected: FAIL on the headings (`[] !== ["Status",…]`).
- [ ] **Step 3: Implement.** Paint the panel by rebuilding its children. Task 5 then turns a same-options repaint into an in-place update.
- [ ] **Step 4: Watch them pass**, then run `make test-web lint tsc`. Mutations:
  - Drop `opacity-50`. The zero row fails.
  - Disable zero boxes. The "not disabled" assertion fails.
  - Count stale choices in the label. The stale row fails.
- [ ] **Step 5: Commit**: `git add web/src/filter-menu.ts web/src/filter-menu.test.ts web/src/icons.ts web/src/icons.test.ts web/src/toolbar-button.ts && git commit -m "feat(web): paint the filter button, menu and cue (#25)"`

---

### Task 5: The menu's behaviour and `that-filter-menu`

**Files:**
- Modify: `web/src/filter-menu.ts`, `web/src/filter-menu.test.ts`
- Create: `web/src/components/that-filter-menu.ts`

**Interfaces:**
- Consumes: Task 4's parts and paint, plus `toggleChoice` and `NO_FILTER`.
- Produces:
```ts
export const FILTER_CHOICE = "that-filter-choice"; // CustomEvent<FilterChoice>, bubbles, dispatched on host
export function mountFilterMenu(host: HTMLElement): { paint(model: FilterMenuModel): void; focusButton(): void };
// components/that-filter-menu.ts
export class ThatFilterMenu extends HTMLElement { set model(m: FilterMenuModel); focusButton(): void }
customElements.define("that-filter-menu", ThatFilterMenu);
```
  **There is one way in and one way out.** Data goes in only through the element's `model` setter, and a choice comes out only as the `FILTER_CHOICE` event. Today never calls `mountFilterMenu` or `paint`. Only the element and `filter-menu.test.ts` do. `focusButton()` is the element's one method, and it carries no data.
  The element builds once, in `connectedCallback`, and only if it has not built yet. It keeps a no-op `connectedMoveCallback`, because a header never moves. It paints the last model it was given.
- **The behaviour:**
  - A click on the button toggles the panel and `aria-expanded`.
  - Escape on any element in the host, while the panel is open, closes it, focuses the button and calls `preventDefault`. With the panel closed, Escape is left alone (not prevented, not stopped), so an enclosing handler still gets it.
  - A `focusout` whose `relatedTarget` is outside the host, or null, closes the panel. The panel's `tabindex="-1"` (Task 4) is what keeps a mouse click on a label's text from reading as a null `relatedTarget`: without it, the mousedown blurs the button to `<body>` and the menu closes under the click.
  - A box change dispatches `FILTER_CHOICE` with `toggleChoice(model.choice, change, box.checked)`. "Clear all" and the cue's "Clear" dispatch `NO_FILTER`, and the cue's Clear then focuses the button.
  - The model gains `loggedKnown: boolean`. While it is false, the Today section is left out.
  - `paint` updates the boxes in place (checked state, count text, `opacity-50`) when the option list is the same as last time, so the focused box stays. When the list differs, it rebuilds. If focus was inside the panel, focus goes back to the box with the same `data-section`/`data-value`, or to the button. A flag guards the rebuild's own `focusout`.
  - `paint` writes the live region "Showing {shown} of {total} assigned issues" when `shown` differs from the last painted value and the model is active or was active last time. It never writes on the first paint.

- [ ] **Step 1: Write the failing tests**, on a host attached to `document.body`:
  - a button click opens the panel (`hidden === false`, `aria-expanded === "true"`), and a second click closes it.
  - Escape on a box closes the panel, and `document.activeElement` is the button (compare ids). Escape on the button with the panel closed has `defaultPrevented === false`.
  - a `focusout` to an outside button closes the panel. A `focusout` to a box inside, or to the panel itself, does not.
  - the panel has `tabIndex === -1`.
  - "toggling a box keeps focus on it and the menu open": focus the "In Review" box, click it, and catch the event's `detail`, which deep-equals `{statuses:["in review"],instances:[],loggedToday:false}`. Repaint with that choice. The active element is still that box (by `data-value`), the panel is not hidden, and the box is checked.
  - a repaint with an option removed rebuilds, and focus falls back to the button.
  - "Clear all" dispatches `NO_FILTER`. The cue's "Clear" dispatches `NO_FILTER` and the active element is the button.
  - the live region is empty after the first paint, reads "Showing 2 of 5 assigned issues" after a paint with `active` 1 and `shown` 2, reads "Showing 5 of 5 assigned issues" after the clearing paint, and is unchanged by a paint with `active` 0 that changes `shown` (a Refresh with no filter).
- [ ] **Step 2: Stub** (`mountFilterMenu` builds and paints but wires nothing) **and watch them fail.** Expected: FAIL on the click (`"false" !== "true"`).
- [ ] **Step 3: Implement**, then the element shell. Lazy loading is Today's concern: Today is already split, so the element arrives with it.
- [ ] **Step 4: Watch them pass**, then run `make test-web lint tsc`. Mutations:
  - Always rebuild in `paint`. "keeps focus" fails.
  - Drop the focus on Escape. Its row fails.
  - Write the live region on the first paint. Its row fails.
- [ ] **Step 5: Commit**: `git add web/src/filter-menu.ts web/src/filter-menu.test.ts web/src/components/that-filter-menu.ts && git commit -m "feat(web): that-filter-menu opens, closes and reports a choice (#25)"`

---

### Task 6: Today filters its cards

**Files:**
- Modify: `web/src/views/today.ts`
- Create: `.claude/e2e/tests/today-filter.spec.ts`

**Interfaces:**
- Consumes: everything above, plus `isRunningTicket` and `regions.totals`.
- `today.ts` changes:
  - **`Regions` gains:**
    - `filter: FilterChoice`, read at mount with `parseFilterChoice` inside try/catch (a throw gives `NO_FILTER`)
    - `filterMenu: ThatFilterMenu`
    - `filtered: FilterResult | null`, the last result applied
    - `noMatch: HTMLElement`
    - `totalsRead: boolean`, false until `refreshTotals` stores its first successful read
  - **`const FILTER_STORAGE_KEY = "thatapp.filter.today"`**, written in `saveFilter(choice)`: `serializeFilterChoice`, then `setItem` or `removeItem`, inside try/catch.
  - **`unpinnedIssues(group: InstanceIssues, pins: Pin[]): Issue[]`** is the one pin dedupe. `instanceSection` uses it in place of its inline `pinnedKeys`/`visible`, and `filterInstances` uses it too.
  - **`filterInstances(regions: Regions, response: IssuesResponse): FilterInstance[]`** builds the rows from `unpinnedIssues`. `loggedToday` is `isLoggedToday(regions.totals.get(totalKey(id, key)), isRunningTicket(id, key))`.
  - **The effective choice** passed to `applyFilter` and `countChoices` is `{ ...regions.filter, loggedToday: regions.filter.loggedToday && regions.totalsRead }`. The model's `loggedKnown` is `regions.totalsRead`.
  - **The header.** `<that-filter-menu>` goes after Refresh and before `searchWrap`. Its `hidden` follows the cards: false in `renderResponse` with instances, true with none and in the failure branch of `refreshResults`.
  - **`renderResponse`:**
    - It computes `regions.filtered = applyFilter(…)` and hands each card its `CardFilter`.
    - `instanceSection` builds only the `shownKeys` rows, sets `section.hidden = !visible`, and sets `tally.dataset["instanceOf"] = String(total)` while `active > 0`.
    - It paints the menu model: `filterOptions`, `countChoices`, `regions.filter`, and the result's numbers.
    - It shows `regions.noMatch` when `active > 0 && shown === 0`.
  - **`regions.noMatch`** is a `<p>` after `results` inside `assignedSection`: `px-1 py-3.5 text-base text-ink-muted` (`.m-none`: padding 14px 4px, 14px). It reads "No assigned issues match the filter. " followed by `clearButton("Clear the filter")`. It starts `hidden`, and it hides wherever the menu hides: the no-instances branch, the `issuesFailed` early return in `renderResponse`, and the catch in `refreshResults`. It sits outside `results`, so nothing else clears it.
  - **`paintInstanceTallies`** uses `issueCountText(rows.length, total, "instanceOf" in tally.dataset)`, then " · " and the time.
  - **On `FILTER_CHOICE`:** set `regions.filter`, call `saveFilter`, then `renderResponse(regions, regions.lastIssues, { restack: true })` when `lastIssues` exists. "Clear the filter" does the same with `NO_FILTER`, then calls `filterMenu.focusButton()`.
- **The e2e fixture**, in the shape of `instance-stacks.spec.ts`'s stubs. Pins and entries are stubbed explicitly.
  - Alpha (id 1): ALPHA-1 To Do, ALPHA-2 In Review, ALPHA-3 In Progress
  - Bravo (id 2): BRAVO-1 "in review", BRAVO-2 To Do
  - Charlie (id 3): `error: {message: "Charlie could not be reached"}`
  - Delta (id 4): no issues ("No issues assigned.")
  - Echo (id 5): ECHO-1 only, which is pinned ("All assigned issues are pinned above.")
  - Pinned: ALPHA-9 To Do, ECHO-1 To Do
  - One entry today on ALPHA-3 (1800s)

- [ ] **Step 1: Write the failing e2e tests** in `today-filter.spec.ts`. Each runs in both projects.
  - "In Review shows the In Review tickets only, and says so":
    - open the menu and check "In Review", whose count reads 2
    - the rows are ALPHA-2 and BRAVO-1
    - the button reads "Filter · 1", and its computed background is not transparent
    - the cue reads "Showing 2 of 5 · Clear"
    - Alpha's tally starts "1 of 3 issues ·" and Bravo's starts "1 of 2 issues ·"
    - Pinned still shows ALPHA-9
    - Charlie's alert is visible
  - "the choice survives a reload and a visit to Week": reload, and the same rows and cue show. Go to Week and back, and they still show.
  - "sections combine": "In Review" plus instance "Bravo" gives BRAVO-1 only, and the "In Progress" choice's label has opacity 0.5 and a count of "0". Then "Logged today" alone gives ALPHA-3.
  - "an empty card hides under a filter": with no filter, Delta's "No issues assigned." and Echo's "All assigned issues are pinned above." show. With "To Do" chosen, both cards are hidden.
  - "an error card stays under an instance filter": tick "Alpha", and Charlie's alert is still visible.
  - "the key column stays aligned across visible cards": after choosing "In Review", the key cells of ALPHA-2 and BRAVO-1 have equal widths (`boundingBox`), as `instance-stacks.spec.ts`'s "cards in both stacks share one key column" measures.
  - "Escape with the menu closed is not consumed": focus Filter with the menu closed, add a `document` `keydown` listener through `page.evaluate` that records `defaultPrevented`, press Escape, and it recorded `false`.
  - "a stored Logged today waits for the entries": seed `{"statuses":[],"instances":[],"loggedToday":true}` and delay `/api/entries` by 1500 ms.
    - Before the entries land, all 5 rows show, the button reads "Filter", and the live region is empty.
    - After they land, only ALPHA-3 shows and the button reads "Filter · 1".
    - With `/api/entries` answering 500 instead, all 5 rows show and the line "No assigned issues match the filter." never shows.
  - "nothing matching shows one line and Clear the filter restores the list": "In Progress" plus "Bravo" leaves no rows, the line "No assigned issues match the filter." shows, and Pinned still shows ALPHA-9. Clicking "Clear the filter" brings back all 5 rows, and the cue and the line go away. `localStorage.getItem("thatapp.filter.today")` is null, and the Filter button is focused.
  - "Clear and Clear all clear the filter": one test for each, each asserting the 5 rows and the null storage.
  - "in the list means after Pinned": choose "In Review", then pin ALPHA-2 and BRAVO-1 (`stubPinStore`), then reload. All the remaining rows show, the button reads "Filter", there is no cue, and the storage still holds `in review`.
  - "a stale status is ignored and kept": seed the storage with `{"statuses":["blocked"],"instances":[],"loggedToday":false}` through `addInitScript`. Then all 5 rows show, the button reads "Filter", there is no cue, and the storage is unchanged.
  - "with storage unavailable the list shows unfiltered and nothing throws": an `addInitScript` makes `Storage.prototype.getItem` and `setItem` throw. Then 5 rows show, and filtering by "In Review" still shows 2. No `pageerror` events are seen.
  - "the filter never hides a search result": filter "In Review" and stub `**/api/issues/search**` to return BRAVO-2. Type "BRAVO-2" in the search, and the results panel lists BRAVO-2.
  - "a filter change repacks, any other redraw keeps the places":
    - The viewport is 1920×900, with the stubs `instances(1,3,3,1)` (all To Do). The filter hides Alpha through the Instance section: tick Bravo, Charlie and Delta.
    - Before the filter, record `stackOf`, which is copied from `instance-stacks.spec.ts`.
    - Before the filter: Alpha left, Bravo right, Charlie left, Delta right. After it, the cards are repacked from scratch: Bravo left, Charlie right, Delta left.
    - Pin one visible ticket. No card changes stack.
    - Clear the filter, and the placement equals a fresh first draw.
  - "the menu works by keyboard":
    - focus Filter, press Enter, and `aria-expanded` is "true"
    - press Tab, and the first box ("To Do") is focused; press Space, and it is checked and the rows narrow
    - press Escape, and the panel is hidden and Filter is focused
    - a mouse click on the page heading "Assigned issues" closes an open menu
    - "a click on a choice's text keeps the menu open": with the menu opened by mouse, click the "In Review" label's text, then its count (`.font-mono`). Each time the panel is still visible and the box's checked state has flipped. `check()` clicks the box itself, so it cannot catch this.
  - "a filter change at one column restarts placement": at 1100×900 with `instances(1,3,3,1)`, tick Bravo, Charlie and Delta, then clear, then widen to 1920. The placement equals a fresh first draw: Alpha left, Bravo right, Charlie left, Delta right. Mutation: drop the assignment before the one-column return, and this fails.
  - "a change in the shown count is announced": after checking "In Review", `getByRole("status")` inside the filter has the text "Showing 2 of 5 assigned issues".
- [ ] **Step 2: Run them and watch them fail.** Run `make test-e2e E2E_ARGS="tests/today-filter.spec.ts"`. Expected: FAIL on the first locator (`getByRole("button", { name: "Filter" })` not found) in both projects.
- [ ] **Step 3: Implement** the `today.ts` changes listed above.
- [ ] **Step 4: Watch them pass.** Run `make test-e2e E2E_ARGS="tests/today-filter.spec.ts tests/today.spec.ts tests/instance-stacks.spec.ts tests/pins.spec.ts tests/search.spec.ts tests/table-keys.spec.ts tests/keyboard-audit.spec.ts"` and `make verify`.
  - If `keyboard-audit` lists Today's tab stops, it gains Filter after Refresh. Record that as a keyboard reading for the owner, not a silent edit.
  - Mutations, restoring after each:
    - Drop `restack: true` from the choice handler. The repack test fails.
    - Let `instanceSection` build every row. The first test fails.
    - Leave the storage write out. The reload test fails.
    - Hide failed cards. The Charlie assertion fails.
    - Apply a stored `loggedToday` before `totalsRead`. The "waits for the entries" test fails.
- [ ] **Step 5: Commit**: `git add web/src/views/today.ts .claude/e2e/tests/today-filter.spec.ts && git commit -m "feat(web): Today filters its assigned cards (#25)"`

---

### Task 7: The filter re-applies when entries change or a run starts

**Files:**
- Modify: `web/src/views/today.ts`, `.claude/e2e/tests/today-filter.spec.ts`

**Interfaces:**
- Consumes: `diffFilter`, `isLoggedToday` (Task 2), `filterInstances` (Task 6), `currentTimer`.
- `today.ts`:
  - **`reapplyFilter(regions: Regions): void`.**
    - Without `lastIssues`, or while `issuesFailed`, it returns.
    - It computes `next = applyFilter(filterInstances(…), effective choice)` and switches on `diffFilter(regions.filtered, next)`.
    - "cards" calls `renderResponse(…, { restack: true })`. "rows" calls `renderResponse` without a restack. "counts" only repaints the menu model.
    - It carries a `ponytail:` comment: a row change rebuilds every card, not just the one whose rows changed. The cost is losing focus inside an assigned card. The upgrade path is a per-card rebuild, if that ever bites.
  - **The callers.**
    - `refreshTotals` sets `regions.totalsRead = true` and calls it after `paintTotals`.
    - An `onTimerChanged` subscription in `render` (with its own teardown) keeps `lastRun`, the running ticket's `totalKey` or `""`. It calls `reapplyFilter` only when the run is non-empty and differs from `lastRun`, which is a start or a switch. It always updates `lastRun`, so a stop sets it to `""` and a restart on the same ticket re-applies. A stop is left to the entries path (see the builder's call).

- [ ] **Step 1: Write the failing e2e tests**, using `today-sort-timer.spec.ts`'s timer stubs:
  - "a run that starts on a hidden ticket shows it": with "To Do" and "Logged today" chosen, nothing in Alpha shows. Start the timer on ALPHA-1 from the rail or the search panel's control, whichever exists. If neither can start a timer, start it with no filter and then choose the filter. ALPHA-1 shows, Alpha's tally reads "1 of 3 issues ·", and the cue reads "Showing 1 of 5 · Clear".
  - "stopping a timer that logs time keeps the row and moves no card": the viewport is wide, "Logged today" is chosen, and the timer runs on BRAVO-1, so BRAVO-1 shows. Record every card's `stackOf`. Stop the timer from BRAVO-1's row, with the stop stubbed as `stopped: true` and `/api/entries` then returning an entry on BRAVO-1. BRAVO-1 is still shown, and no card changes stack. A `MutationObserver` on the results records at most one rebuild of the stacks' children.
  - "logging time re-applies the filter and moves the cards only when a card appears": the viewport is wide, "Logged today" is chosen, and only Alpha is visible.
    - Log time on BRAVO-1. Stub `POST /api/entries` and let `/api/entries` return the new entry. Bravo appears, and placement starts over: Alpha left, Bravo right.
    - Log time on BRAVO-2. Its row appears in Bravo, and no card changes stack.
  - "a counts-only change rebuilds no card": with "In Review" chosen, mark ALPHA-2's row element (`el.dataset.probe = "1"` through `evaluate`), then log time on ALPHA-2. The menu's "Logged today" count goes from 1 to 2, and ALPHA-2's row still carries `data-probe`.
  - "a re-apply that rebuilds the cards keeps focus outside them": seed a stored `loggedToday: true` and delay `/api/entries` by 1500 ms.
    - Focus Pinned ALPHA-9's pin control before the entries land. Once they land, the cards narrow to ALPHA-3, and the same control is still focused (by `aria-label`).
    - In a second run, type "BRAVO" in the search, with `**/api/issues/search**` stubbed, before the entries land. Afterwards the results panel is still open and the search input is focused.
  - "a tick does not re-apply": with the timer running and "Logged today" chosen, watch Alpha's card with a `MutationObserver` for 3 seconds. No `that-ticket-row` is added or removed.
- [ ] **Step 2: Watch them fail.** Run `make test-e2e E2E_ARGS="tests/today-filter.spec.ts"`. Expected: "a run that starts…", "logging time…" and "a counts-only change" FAIL on the row count or the count text. The others are guards, and their mutations in Step 4 are what prove them. The report says so.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Watch them pass.** Run `make test-e2e E2E_ARGS="tests/today-filter.spec.ts tests/today-sort-timer.spec.ts tests/timer.spec.ts tests/entries.spec.ts tests/pins.spec.ts tests/search.spec.ts"` and `make verify`. Mutations, restoring after each:
  - Call `reapplyFilter` on every timer change. The tick test fails, and so does "stopping a timer…" (two rebuilds).
  - Always restack. The "no card changes stack" assertions fail.
  - Treat "counts" as "rows". The counts-only test fails.
  - Rebuild Pinned in `reapplyFilter`. The focus test fails.
- [ ] **Step 5: Commit**: `git add web/src/views/today.ts .claude/e2e/tests/today-filter.spec.ts && git commit -m "feat(web): the Today filter follows logged time and a starting timer (#25)"`

---

### Task 8: The design of record draws the filter

**Files:**
- Modify: `docs/superpowers/specs/2026-09-03-today-and-week-design.md`, `docs/superpowers/specs/2026-08-20-visual-design-language.md`, `docs/superpowers/prototypes/2026-09-03-app-prototype.html`

- [ ] **Step 1: The today-and-week design.**
  - In *Layout* decision 2, change "Placement is computed again only when Today is opened or Refresh is pressed" to name three moments: Today opening, Refresh, and a filter change (including a clear, and a re-apply that shows or hides a card). A filter-hidden card takes no place.
  - Add "#25" to the "Superseded by" line's amendments.
  - In *Today*, add a bullet after "The search is a lookup":
    - **The filter narrows the assigned cards only.** It covers the button, the three sections and their AND/OR, the counts, "Clear all", the cue, "n of m issues", the nothing-matches line, the stored choice and stale choices, that error cards never hide, and the re-apply on entries and on a change of run.
    - Add the builder's calls from this plan's header that the owner should see.
  - Add the matching line to *Acceptance criteria*.
- [ ] **Step 2: The visual language.** Under the toolbar-button rule (Decision 12), add one sentence: a toolbar button that holds a choice in force takes a 16% primary ground and full ink, and keeps it on hover. The filter is the first.
- [ ] **Step 3: The prototype.** Never add a doctype.
  - Copy the drawing's `.m-filter`, `.m-menu`, `.m-pop`, `.m-sect`, `.m-menu .tbtn.m-active`, `.m-pop label…`, `.m-popfoot`, `.m-clear`, `.m-cue` and `.m-none` rules (lines 16–42, without the chip and `.m-forms` rules). Give the menu form as the default rather than through `#m-filter.form-menu`.
  - Copy the markup (lines 456–463, without `.m-chips`) after the prototype's Today Refresh (line 502).
  - Copy the behaviour script (lines 839–925), with the load handler's `form-menu` line removed.
  - Copy the empty card text "No assigned issues match the filter." unchanged.
  - Make the panel use the prototype's popover shadow, to match the build.
- [ ] **Step 4: Look at the prototype** in the companion frame, in both themes, with the menu open and with a filter active, using a throwaway capture spec as #14's Task 11 Step 4 did. It writes to `/scratch/shots-25/prototype-*.png`, it is never `git add`ed, and it is deleted after. Look at the images.
- [ ] **Step 5: Commit**: `git add docs/superpowers/specs/2026-09-03-today-and-week-design.md docs/superpowers/specs/2026-08-20-visual-design-language.md docs/superpowers/prototypes/2026-09-03-app-prototype.html && git commit -m "docs: the Today filter in the design and the prototype (#25)"`

---

### Task 9: Compare with the drawing, take screenshots, run the gate

**Files:** none committed.

- [ ] **Step 1: Compare the build with the drawing**, in dark and in light.
  - **Set-up.** Frame `today-filter-menu-v3.html` in the companion frame, and switch its theme with `#lm-toggle`. Stub the app with the drawing's four instances, rows and statuses: Ridgeline, Northwind and the two others, read from its `#v-today` markup.
  - **Method.** Read computed styles from both sides with a throwaway spec, and report each value with the drawing's number beside the build's.
  - **Values to compare:**
    - the button: height 36, padding 12, gap 8, 14px/700, colour, and the active ground (primary 16%) at rest and on hover; the funnel at 16 against Refresh at 17; the 4px margin before the wrapper and the 8px gap to the cue
    - the panel: top offset 6, min-width 220, padding 6, radius 8, border, background, and shadow
    - the section heading: 11.5px/700, tracking .14em, padding 8/10/4, the divider and its 4px margin and 10px top padding
    - a choice: padding 8/10, gap 10, 14px, radius 4, the hover ground, the count's mono 13px muted, and the zero opacity .5
    - the foot: its border, padding 6/4/2, and the "Clear all" style (primary, 13px/700, padding 0 4)
    - the cue: 13px muted, and its Clear
    - the tally: "1 of 4 issues"
    - the nothing-matches line: padding 14/4, 14px muted
  - **Forced differences and owner readings** (they go in the PR body):
    - the menu shadow (`shadow-popover` against the drawing's literal)
    - no `aria-haspopup`
    - rows built rather than hidden (the same on screen)
    - "1 of 1 issue": the noun follows m
    - the nothing-matches line beside a visible error card
    - the zero-count opacity (.5, as drawn): measure the dimmed label's and count's contrast against `--color-raised` in both themes, and report the ratio against the 4.5:1 text floor
    - the key column's width changes with the filter, because it is measured over the visible rows only
    - a stop that keeps no time leaves its row under "Logged today" until the next entries change
    - a stored "Logged today" is not applied until the entries are read, and not at all while that read fails
    - Filter added to the keyboard tab order after Refresh, if `keyboard-audit` changed
  - **What no drawing shows, settled by the builder's calls:** the live region, focus after a clear, the filter hidden while loading or failed, and storage that throws.
- [ ] **Step 2: Screenshots, light and dark.** Use a throwaway spec against the e2e app, with the theme set as `theme.spec.ts` sets it. It writes:
  - `/scratch/shots-25/closed-filtered-{dark,light}.png` (closed, with "In Review" active: the cue, the tint and "n of m" on the cards)
  - `/scratch/shots-25/menu-open-{dark,light}.png`
  - `/scratch/shots-25/nothing-matches-{dark,light}.png`

  Delete the spec and commit no image. The PR attaches the images with `.claude/tools/pr-attach.sh`.
- [ ] **Step 3: The full gate.** Run `make verify && make test-e2e`. Both must be green in Firefox and Chromium. Paste the tail of each into the report.
- [ ] **Step 4: The controller, not a subagent, ticks the acceptance criteria** on #25 that these runs prove. Leave the screenshots criterion for the PR. The PR body lists the forced differences and the owner readings from Step 1.
