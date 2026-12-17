# #33 — An instance's colour can be chosen in Settings: Implementation Plan

**Date:** 2026-12-17
**Supersedes:** nothing
**Superseded by:** nothing

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The owner picks each instance's hue on a slider in the Settings instance form. The app keeps lightness and chroma per theme and per surface, so any hue works in both themes. A chosen hue overrides #28's colour slot everywhere an instance colour is painted. An instance whose hue was never chosen keeps its slot colour.

**Architecture:**
- **Store.** One migration adds a nullable `instances.colour_hue`, with a CHECK that admits only multiples of 5 from 0 to 355. `Instance` and `InstanceInput` gain `ColourHue *int`. `nil` means no hue was chosen. Hue 0 is a real choice, so nothing reads a hue by truthiness.
- **Server.** POST and PATCH accept an optional `colourHue`. Absent means "no hue" on create and "keep the stored hue" on update. Any value that is not a JSON integer that is a multiple of 5 from 0 to 355 gets a 400. A PATCH that changes only the colour returns before `apiBaseForSite` and `verifyJiraCredentials`, so it contacts nothing. Every DTO that carries a colour slot also carries the hue, as `colourHue` / `instanceColourHue`, with `omitempty` on a `*int`.
- **Client.** One colour function, `instanceHue(slot, chosenHue)`, returns the chosen hue when it is set and the ramp's hue for the slot otherwise. Its second parameter is required (`number | undefined`), so `tsc` names every caller that has not been threaded. Lightness and chroma stay in CSS, unchanged, per surface. The slider is its own module, `web/src/colour-field.ts`. It holds the pure helpers (hue names, circular distance, the closest instance) and the field's DOM, so node tests can import it. `settings-dialog.ts` mounts the field and drives the list-dot preview.

**Tech Stack:** Go (stdlib, `modernc.org/sqlite`), vanilla TypeScript (strict, `noUncheckedIndexedAccess`), Tailwind v4 plus one unlayered rule in `styles.css`, `node --test` with happy-dom, Playwright (Firefox and Chromium).

**Spec:** GitHub issue #33 (`gh issue view 33`). **The body is authoritative.** Its one comment (2026-11-04, a free `<input type="color">`) is older than the body, and the design session reversed it. Ignore that comment.
- **The drawing of record** is `/home/dion/Projects/personal/ThatApp/.superpowers/brainstorm/48100-1793790116/content/instance-colour-context.html`. It is git-ignored, read-only and live.
  - Lines 16–17: `--m-pick`, the thumb and preview colour. Dark is `oklch(0.72 0.12 40)`, light is `oklch(0.60 0.13 40)`.
  - Lines 22–32: the field's rules.
    - `.m-hue` (22): `margin-top: 14px`.
    - `.m-trackwrap` (24): padding `6px 0 12px`.
    - `.m-track` (25–27): 12px high, fully rounded. The dark gradient is at `.70 .12` (26) and the light one at `.60 .13` (27), with stops every 60° from 0 to 360.
    - `.m-thumb` (28–29): 22×22, `top: -5px`, a 2px `--ink` border, filled with `--m-pick`.
    - `.m-tick` (30): `top: 15px`, 2×7, radius 1, `--ink-muted`.
    - `.m-huenote` (31) is 12px muted with line height 1.4, and `.m-huenote.warn` (32) is `--fail`.
  - Line 494: the Settings list, where Harbour's dot is `var(--m-pick)`. This is the preview.
  - Line 505: the field markup. The Colour field comes after `.tnote` and before `.ifacts` (line 506). It is a `label`, then the track with three ticks and the thumb, then the note "Ticks mark the other instances. The app sets the lightness for each theme."
- **Background only:** `instance-colour.html` in the same folder.
  - Line 368: `.m-warn` is `--fail`.
  - Lines 380–381: the "B, warned" state. The warning "Close to Northwind — hard to tell apart." **stands in place of** the note.
- **Also read:**
  - `docs/superpowers/specs/2026-08-12-settings-view-design.md`. Its "Superseded by" line is line 5, `## Frontend` is line 151, and `## Instance order (#28)` is line 178.
  - `docs/superpowers/specs/2026-08-20-visual-design-language.md`, `## Instance identity` (line 131): the per-surface values at lines 139–140, the ramp at line 142, and the 25° rule at lines 147–149.
  - The prototype, `docs/superpowers/prototypes/2026-09-03-app-prototype.html`. Its #28 rules are at lines 460–474, the instance form at lines 595–607 (`.tnote` 603, `.ifacts` 604), and the form script at lines 896–917.
- **Stacking.** This branch, `issue-33-instance-colour`, was cut from `issue-28-instance-order` at 09be37c. #28 is PR #104, not merged. The pull request for this branch targets `issue-28-instance-order`, not `main`.

## OPEN QUESTIONS

None. The ticket and the drawing settle everything that changes what gets built, and the builder's calls below fill the gaps. The one disagreement between them, the dark track's lightness, is settled by the ticket and recorded under Forced differences.

## Readings for the owner (these go into the PR body)

- **What "a save that changes only the colour" means.** The form always posts `name`, `siteUrl` and `email`, and it posts `token` only when that field is filled (`settings-dialog.ts` `save()`, `draft`). A PATCH is colour-only when all of these hold:
  - it carries a `colourHue`;
  - it carries no token, or an empty one;
  - its name and email, trimmed, equal the stored ones;
  - its site URL, normalised by `atlassian.NormalizeSiteURL`, equals the stored `site_url`.

  So a form that resends unchanged fields still counts as colour-only. That path contacts nothing: no tenant-info request, no `/myself`. It writes only the hue and keeps the stored API base and token. Any other PATCH, including one with no hue at all, checks the credentials as before.
- **A typed token is always a change**, even when it equals the stored one. The plan does not decrypt the stored token to compare it, because typing a token reads as intent to check it.
- **A PATCH without `colourHue` keeps the stored hue.** No request clears a hue, which matches "there is no reset to default control".
- **`null` is a 400, not "no hue".** The ticket says the API accepts multiples of 5 from 0 to 355 only. Absence is the one way to send no hue.
- **A migrated instance with no site URL cannot save a colour.** Its form posts an empty site URL, which `NormalizeSiteURL` has refused with a 400 since CB#4. The row's warning already tells the owner to add a URL. This ticket does not change that.
- **"A unit test on the colour function, in both themes."** The colour function returns a hue. The theme does not reach it: lightness and chroma are CSS `light-dark()` per surface (`styles.css` `.that-dot`, `.that-rail .that-dot`, `.that-split-bar > span`). The proof therefore comes in two parts:
  - a node test on `instanceHue` covers the chosen hue and the slot fallback;
  - an e2e reads the computed `background-color` of a chosen-hue dot in light and dark. Card dots must be `oklch(0.6 0.13 40)` in light and `oklch(0.72 0.12 40)` in dark. The rail dot and the split bar must be `oklch(0.7 0.13 40)` in both.
- **An old offline cache shows the slot colour.** A body cached before the upgrade has no `colourHue`, so it paints the slot colour until the next read online. That colour is honest, and nothing is lost.
- **The add form has no list dot to follow.** Only the thumb shows the hue. If the list read failed, the add form starts at slot 0's hue (265) and draws no ticks. The unmoved slider sends no hue, so the server's slot still decides the colour.
- **Moving the slider and moving it back still sends a hue.** "Never moved" is tracked by the `input` event, not by comparing values. A hue equal to the slot's ramp hue is stored as a chosen hue, and on screen it looks the same.
- **The warning replaces the note.** The context drawing has one `.m-huenote` element with a `.warn` modifier (lines 31–32). The background drawing's warned state shows the warning where the note was (line 381). So the line reads either the note or the warning, never both.
- **The ticks carry no names.** The drawing's ticks hold `.tip below` names that no rule ever shows. Checked: the drawing reveals `.tip` only under `.m-grip:hover` (line 21), the list at lines 198–200 (`.iconbtn`, `.cog`, `.wctl`, `.cell`, `.c-key a`, `.grid .kk`, `.rrow .rk`, `.dmark`) and `.estate` (line 322); no rule names `.m-tick`. Nothing makes them visible, so the ticks are decoration (`aria-hidden`), and the warning names the close instance in words.
- **The connection verdict is still forgotten after every save**, including a colour-only one. This is unchanged behaviour (CB#89's `forgetVerdict`).

## Forced differences from the drawing (these go into the PR body)

- **The dark track is at 0.72, where the drawing shows 0.70** (line 26). The ticket says the track shows the wheel "at the current theme's lightness", and the body is authoritative. The drawing's light track (0.60) follows that rule; its dark 0.70 matches the background drawing's track and is most likely a carry-over from it. Reusing the theme's card lightness adds no new constant. The owner may reverse this: it is one number in one CSS rule (Task 5).
- **A native `<input type="range" min="0" max="355" step="5">`**, as the ticket sets it, against the drawing's `role="slider"` span with `aria-valuemax="360"`.
- **Tick positions.** The drawing places a tick at `hue / 360` of the track, with the thumb overhanging the ends. A native thumb's centre travels from 11px to `width − 11px` and stops at 355. So a tick sits at `calc(11px + (100% - 22px) * hue / 355)`, where the thumb is at that hue. Task 6 proves the match in both browsers.
- **The track gradient keeps the drawing's stops**, 0 to 360 edge to edge. Near the ends, the colour under the thumb is a few degrees off the thumb's own hue, as it is in the drawing.
- **The focus ring.** The drawing draws no focus state. The thumb takes the app's ring, `0 0 0 2px var(--color-raised), 0 0 0 4px var(--color-primary)`, the same ring `.est-wrap:focus-visible` uses.
- **The note's text size.** The note is `text-xs` (12px). The drawing's note is 12px, and the background drawing's `.m-warn` is 12.5px. The build follows the drawing of record.

## Builder's calls (the most conservative reading; the owner can reverse any)

These are in addition to the calls the ticket body already records.

- **The hue-name table for `aria-valuetext`** (`"{name}, {hue} degrees"`). The names are oklch hues, checked against the app's anchors: failed 25 red, 40 orange, not-pushed 85 amber, running 150 green, primary 330 magenta, and the ramp's 175 teal, 205 cyan, 265 blue, 295 violet. Each range below is inclusive, over multiples of 5:

  | hues | name |
  |---|---|
  | 0–15 | pink |
  | 20–30 | red |
  | 35–60 | orange |
  | 65–90 | amber |
  | 95–110 | yellow |
  | 115–130 | lime |
  | 135–160 | green |
  | 165–190 | teal |
  | 195–220 | cyan |
  | 225–270 | blue |
  | 275–310 | violet |
  | 315–345 | magenta |
  | 350–355 | pink |
- **"Within 20 degrees" includes 20.** Distance is circular: `min(d, 360 − d)` with `d = |a − b|`. So 355 against 10 is 15.
- **The warning names the closest other instance.** When two are equally close, it names the first in display order.
- **The other instances' hues are their effective hues**, the chosen hue or the slot's. On edit, "the other instances" means every instance but the one being edited. On add, it means every instance. The ticks and the warning use the list as it was when the form opened. This goes into the PR body as a reading: after a removal while the form is open, the warning can still name the removed instance, until the form is opened again.
- **The note is a polite live region** (`aria-live="polite"`), and the slider's `aria-describedby` points at it. A screen reader therefore hears the warning come and go as the slider moves.
- **Placement.** The field goes between the token note and the form's error `status` slot, so the drawn order holds: note, Colour, buttons. The status slot is empty, and takes no room, until a save fails.
- **The preview** is `regions.preview: { id: number; hue: number } | null`.
  - The slider's `input` event sets it and paints the edited row's dot.
  - `hideForm` (Cancel, Escape, a finished save) and `showForm` (opening another form) clear it, and repaint that row's dot from its stored instance.
  - `drawList` applies it again after every redraw, so a refresh mid-edit (a removal, say) does not drop it.
- **The schema refuses what the API refuses**, with a column CHECK. It costs one line and is a backstop for a hand-written row.
- **The 400** is `{"code":"invalid_colour_hue","message":"the colour must be a multiple of 5 from 0 to 355"}`. It is checked after the site URL, so an existing 400 keeps its code.
- **The slider's look is one unlayered rule** in `styles.css`: `.that-hue-slider`, with its `::-webkit-slider-*` and `::-moz-range-*` pseudo-elements. This is for the same reason `.that-dot` is a rule: `--h` must resolve on the element, and pseudo-elements cannot take utilities. Firefox's `::-moz-range-progress` is made transparent, or it would paint the filled part of the track.

## Acceptance criteria → the task that proves them

| # | Criterion (abridged) | Proven in |
|---|---|---|
| 1 | Nullable `colour_hue`; the API takes multiples of 5 from 0 to 355 on create and update, and 400s anything else; table-driven | Task 1 (`TestInstanceColourHue`), Task 2 (`TestInstanceColourHueValidation`) |
| 2 | A colour-only save succeeds with Jira unreachable and makes no Jira request; any other change still checks | Task 2 (`TestPatchInstanceColourOnly`) |
| 3 | An unmoved slider sends no hue, so the slot colour stays | Task 5 (`chosenHue()` is undefined until moved), Task 6 (e2e "an untouched slider sends no hue, on add and on edit"), Task 2 (`TestPatchWithoutAHueKeepsTheStoredHue`) |
| 4 | Every paint site uses the chosen hue, else the slot, keeping each surface's lightness and chroma; the rail keeps its formula; unit test in both themes | Task 3 (`TestChosenHueReachesEveryDTO`), Task 4 (`instance-hue.test.ts`, e2e "a chosen hue reaches every surface" and "… in both themes") |
| 5 | Colour field below the token note, as drawn, on add and on edit | Task 6 (e2e "the Colour field sits below the token note"), Task 8 Step 1 |
| 6 | Ticks for the other instances; a warning within 20°, naming the instance, not blocking; tested at 15, 20 and 25 | Task 5 (happy-dom at 15, 20, 25 and the wrap), Task 6 (e2e "ticks mark…", "the warning…") |
| 7 | The list dot follows the slider; Cancel restores it | Task 6 (e2e "the list dot follows the slider…") |
| 8 | Keyboard in 5° steps; `aria-valuetext` names the colour | Task 5 (name table), Task 6 (e2e keyboard, both browsers) |
| 9 | A saved hue survives reload and shows in Today, Week, search, pins and the rail | Task 2 (`TestPatchThenGetKeepsTheHue`), Task 4 (every surface), Task 6 (e2e "a saved hue survives a reload…") |
| 10 | Verified against the mockup; forced differences reported | Task 8 Step 1 |
| 11 | Prototype gains the field and its warning, captured in both themes; the settings design document describes the field; the visual language's 25° rule binds the ramp only | Task 7 |
| 12 | Screenshots light and dark on the PR | Task 8 Step 2 |
| 13 | `make verify` and `make test-e2e` green | Task 8 Step 3 |

## PR-body notes for #80 (OpenAPI, not on this branch)

- `POST /api/instances` and `PATCH /api/instances/{id}` take an optional `colourHue`: an integer, a multiple of 5, from 0 to 355. Anything else gets a 400 with code `invalid_colour_hue`. On PATCH, leaving it out keeps the stored hue.
- A PATCH that changes only `colourHue` makes no request to Jira or to Atlassian tenant info, and it succeeds while the site is unreachable.
- New optional fields, present only when a hue was chosen:
  - `Instance.colourHue`;
  - `instanceColourHue` on entries, the running timer, pins, search hits and week rows;
  - `colourHue` on each `/api/issues` instance group.

## Global Constraints

- Docker only. There is no Go, Node or npm on the host.
  - The worktree is `/home/dion/Projects/personal/ThatApp-autopilot`, on branch `issue-33-instance-colour`. Its `.env` sets `COMPOSE_PROJECT_NAME=thatapp-autopilot` and `THAT_PORT=8091`. Read it; never assume.
  - Go tests: `docker compose run --rm --no-deps app go test ./internal/store/ -run '<Name>' -v` (or `./internal/server/`).
  - Web unit tests: `docker compose run --build --rm --no-deps web node --test src/<file>.test.ts`
  - e2e: `make test-e2e E2E_ARGS="tests/<spec>.ts"`
  - The gate: `make verify`, then `make test-e2e`.
- Go: stdlib first (`strconv`, `encoding/json`, `sync/atomic`). Wrap errors with `%w` and say what was attempted. Use table-driven tests with `t.Run`. No test contacts a real Jira; use `jiraSiteServer`, `pointAtSite` and `seedInstanceAtSite` from `instances_test.go`.
- TypeScript rules:
  - `strict` and `noUncheckedIndexedAccess`. No `any`, no `as any`, no non-null assertion.
  - Light DOM only.
  - No `*.test.ts` imports a file that calls `customElements.define`.
  - A node test asserts on values read from an element, never on the element itself (CB#206).
- Tailwind v4 utilities. `vocabulary.test.ts` forbids `rounded-[…]` literals in `.ts`. Show and hide with the `hidden` attribute, never a `hidden` class.
- **Hue 0 is a choice.** In Go, use `*int` and `sql.NullInt64`. In TS, test with `=== undefined` or use `??`. Every task that carries the hue has a hue-0 case.
- **Fixtures must tell the sources apart.** A chosen hue is never the hue of its own slot or of its position. The standard fixture is Northwind: position 0, slot 1 (ramp 175), chosen hue 40. Ridgeline is position 1, slot 0 (265), with no hue.
- **TDD with mutation.**
  - RED fails on an assertion, never on a compile error. Add the new names with stub bodies that return zero values first, then quote the failing assertion.
  - Every assertion is proven by a hand mutation that turns it red. The task report names the mutation.
- Copy, exactly:
  - Field label: "Colour".
  - Note: "Ticks mark the other instances. The app sets the lightness for each theme."
  - Warning: "Close to {name} — hard to tell apart." The dash is U+2014.
  - `aria-valuetext`: "{name}, {hue} degrees", for example "orange, 40 degrees".
  - The 400: code `invalid_colour_hue`, message "the colour must be a multiple of 5 from 0 to 355".
- Commits: subagents commit and never push. If signing fails, run `git -c commit.gpgsign=false commit …`. Every message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- **Measure against the drawing's render, not against the build.** Frame the drawing in the companion frame (`frame-template.html`) and read the computed styles of both sides.
- Accessibility is never traded for a match with the drawing.
- **A test or fixture that a task's change breaks is fixed in that task**, and the report names it, even when this plan does not list the file. Tasks 4 and 6 end with the full `make test-e2e`.

## Review Focus

1. **Hue 0 read as "no hue".** A truthiness check (`if (hue)`, `hue || slot`) or `int` with `omitempty` drops the colour red-pink 0 back to the slot. This is pinned by the hue-0 rows in Task 1 (store), Task 2 (API), Task 3 (`TestChosenHueReachesEveryDTO`, instance B), Task 4 (`instanceHue(1, 0)`, the `ticket-key` round trip) and Task 5 (`chosenHue()` after moving to 0).
2. **The colour-only path still reaches Atlassian.** Returning before `verifyJiraCredentials` but after `apiBaseForSite` still sends a tenant-info request. This is pinned in Task 2: a counting fake must see 0 requests, and a closed fake must still give 200.
3. **A rename erases a chosen hue.** `UpdateInstance` overwrites every column, so a PATCH without a hue would write NULL. This is pinned in Task 2 (`TestPatchWithoutAHueKeepsTheStoredHue`).
4. **The preview leaks or vanishes.** The dot could stay previewed after Escape or after switching Edit to another row, or lose the preview when a removal redraws the list. This is pinned in Task 6 (one e2e per path).
5. **The rail's split keeps the old hue.** Its redraw key (`rail.ts:211`) must include the hue, or a hue saved in Settings does not reach the rail when Settings closes. This is pinned in Task 6 ("a saved hue … reaches Today and the rail when Settings closes").

---

### Task 1: Migration and store

**Files:**
- Create: `internal/store/migrations/2026-12-17_110000_instance_colour_hue.sql` (sorts after `2026-12-17_100000_instance_order.sql`)
- Modify: `internal/store/instances.go`, `internal/store/instances_test.go`

**Interfaces:**
- Produces (`store`):
```go
type Instance struct { /* existing */; ColourHue *int } // nil: never chosen
type InstanceInput struct { /* existing */; ColourHue *int }
// CreateInstance stores in.ColourHue; UpdateInstance overwrites colour_hue with in.ColourHue (nil writes NULL —
// keeping a stored hue is the handler's job).
```
- `instanceColumns` gains `colour_hue`, and `scanInstance` reads it through `sql.NullInt64`.

- [ ] **Step 1: The migration**, exactly:

```sql
ALTER TABLE instances ADD COLUMN colour_hue INTEGER
  CHECK (colour_hue IS NULL OR (colour_hue BETWEEN 0 AND 355 AND colour_hue % 5 = 0));
```

- [ ] **Step 2: Write the failing tests** in `instances_test.go`.
  - `TestInstanceColourHue`, table-driven, on a fresh store. Each case creates an instance with a given `ColourHue` and reads it back through both `Instance(id)` and `Instances()`:
    - "never chosen": `nil` → `nil`;
    - "zero is a hue": `intPtr(0)` → `0`, not `nil`;
    - "the top of the slider": `intPtr(355)` → `355`.
    - Then `UpdateInstance` with `intPtr(40)` reads back 40, and `UpdateInstance` with `nil` reads back `nil`.
    - The `*Instance` that `CreateInstance` returns carries the same hue that `Instance(id)` reads.
  - `TestInstanceColourHueOutsideTheSliderIsRefused`: `CreateInstance` with `intPtr(42)`, `intPtr(360)` and `intPtr(-5)` returns an error each time, and `Instances()` stays empty.
  - Use the package's existing `intPtr` helper (`internal/store/issue_cache_test.go:10`; the server package has its own at `internal/server/push_test.go:1204`). Do not add a new one.
- [ ] **Step 3: Stub, then watch them fail.** Add the struct fields, but do not read or write the column.
  - Run: `docker compose run --rm --no-deps app go test ./internal/store/ -run 'TestInstanceColourHue' -v`
  - Expected: FAIL. "zero is a hue" fails with `ColourHue = <nil>, want 0`, and "outside the slider" fails with `err = nil`.
- [ ] **Step 4: Implement.**
  - `CreateInstance` and `UpdateInstance` bind `in.ColourHue`. A nil `*int` passed as an `any` argument must reach SQLite as NULL, so pass `sql.NullInt64` or a nil interface, never a typed nil pointer.
  - `scanInstance` sets `ColourHue` only when the column is valid.
  - The `Instance` doc comment gains one line: a nil `ColourHue` means the hue comes from `ColourSlot`.
- [ ] **Step 5: Watch them pass**, then run `make verify`. Mutations, restoring after each:
  - Map a 0 hue to NULL on write. "zero is a hue" fails.
  - Drop the CHECK. "outside the slider" fails.
  - Leave `colour_hue` out of `UpdateInstance`. The update read-back of 40 fails.
- [ ] **Step 6: Commit**: `git add internal/store && git commit -m "feat(store): a chosen instance hue, nullable, on the slider's steps (#33)"`

---

### Task 2: The instances API takes the hue, and a colour-only save skips Jira

**Files:**
- Modify: `internal/server/instances.go` (`instanceDTO`, `dtoFromInstance`, `instanceRequest`, `instanceFields`, `decodeInstanceRequest`, `handleCreateInstance`, `handleUpdateInstance`), `internal/server/instances_test.go`
- Modify: `web/src/types.ts` (`Instance.colourHue?: number`, `InstanceDraft.colourHue?: number`)

**Interfaces:**
- Consumes: Task 1's `ColourHue` fields.
- Produces (Go):
```go
type instanceDTO struct { /* existing */; ColourHue *int `json:"colourHue,omitempty"` }
type instanceRequest struct { /* existing */; ColourHue json.RawMessage `json:"colourHue"` } // absent: len 0; null: "null"
type instanceFields struct { /* existing */; ColourHue *int }
// colourHueFrom reads the optional colourHue. Absent gives nil, true. Anything but a JSON integer that is a
// multiple of 5 from 0 to 355 (null, 40.5, 40.0, "40", true, 1e1, -5, 42, 360) gives nil, false.
func colourHueFrom(raw json.RawMessage) (*int, bool)
```
- Produces (TS): `Instance.colourHue?: number` and `InstanceDraft.colourHue?: number`.

- [ ] **Step 1: Write the failing Go tests** in `instances_test.go`.
  - `TestInstanceColourHueValidation`, table-driven. Each row is a raw JSON fragment for `colourHue` (or "absent") and whether it is accepted. Run every row, each on a fresh server pointed at an accepting `jiraSiteServer`, through **both** a POST (on `jiraSiteServer` OK) and a PATCH of a seeded instance whose stored hue is 25. `seedInstanceAtSite` cannot seed a hue: seed first, then call `db.UpdateInstance` with the seeded fields plus `intPtr(25)`.
    - Accepted: absent, `0`, `5`, `40`, `355`.
      - POST answers 201, and the stored hue is nil for absent, otherwise the value.
      - PATCH answers 200, and the stored hue is 25 for absent, otherwise the value.
    - Refused: `-5`, `2`, `42`, `357`, `360`, `40.5`, `40.0`, `1e1`, `"40"`, `null`, `true`.
      - Each answers 400 with code `invalid_colour_hue`.
      - After a refused POST, `Instances()` holds only the seeded row. After a refused PATCH, the stored hue is still 25.
  - `TestPatchInstanceColourOnly`, table-driven. The seeded instance is "Work" on site S, with no stored hue. Each case gives a body, the fake's state, the status, whether the fake saw any request, and the hue stored afterwards. Count the fake's requests with a `sync/atomic` counter around `jiraSiteServer`'s handler (a small helper `countingJiraSite(t) (*httptest.Server, *atomic.Int64)`).

    | case | body (besides `siteUrl` S) | fake | status | requests | stored hue |
    |---|---|---|---|---|---|
    | colour only, Jira unreachable | name Work, email me@example.com, `colourHue` 40 | closed (`site.Close()` after `pointAtSite`) | 200 | — | 40 |
    | colour only makes no request | the same | counting, open | 200 | 0 | 40 |
    | colour only, name with spaces | name `"  Work  "`, `colourHue` 0 | counting | 200 | 0 | 0 |
    | colour and a rename | name Renamed, `colourHue` 40 | counting | 200 | > 0 | 40 |
    | colour and a token | the same name, `token` "secret", `colourHue` 40 | counting | 200 | > 0 | 40 |
    | colour and a new email | email other@example.com, `colourHue` 40 | counting | 200 | > 0 | 40 |
    | colour and a new site | `siteUrl` a second accepting counting fake, `colourHue` 40 | counting (both) | 200 | the second fake > 0 | 40, and the stored `SiteURL` is the second fake's URL |
    | colour only, site with a trailing slash | `siteUrl` S + "/", `colourHue` 40 | counting | 200 | 0 | 40 |
    | no hue, nothing changed | name Work, email me@example.com | counting | 200 | > 0 | nil |
    | colour and a rename, Jira rejecting | name Renamed, `colourHue` 40 | `/myself` 401 | 401 | — | nil, name still Work |

    Every colour-only row also asserts that the stored `APIBaseURL` equals what was seeded. `pointAtSite` (`instances_test.go:51`) makes `apiBaseFor` answer the first fake's URL, so the new-site row asserts the stored site and the second fake's count, not the API base. `seedInstanceAtSite` stores `site.URL` for both URLs, and `NormalizeSiteURL(site.URL)` gives back `site.URL`, so the site comparison holds.
  - `TestPatchWithoutAHueKeepsTheStoredHue`: seed, set hue 40 the same way (`db.UpdateInstance` with the seeded fields plus `intPtr(40)`), then PATCH a rename with no `colourHue`. The answer is 200, and the stored hue and the DTO's `colourHue` are both 40.
  - `TestPatchThenGetKeepsTheHue`: PATCH a colour-only hue of 0 on the second of two instances, then send a separate `GET /api/instances`. The second instance's `colourHue` decodes to a non-nil 0, and the first's is nil.
  - Keep `TestPatchInstanceVerifiesEvenWhenOnlyTheNameChanges` as it is. A name change is still not colour-only.
- [ ] **Step 2: Stub, then watch them fail.** Add the fields and have `colourHueFrom` return `nil, true`. Do not set the DTO field.
  - Run `docker compose run --rm --no-deps app go test ./internal/server/ -run 'ColourHue|ColourOnly|KeepsTheStoredHue|KeepsTheHue' -v`.
  - Expected: the `357` row FAILS with `status = 201, want 400`. "colour only, Jira unreachable" FAILS with `status = 502, want 200`. `KeepsTheStoredHue` FAILS with `stored hue = <nil>, want 40`.
- [ ] **Step 3: Implement.**
  - `colourHueFrom`: `len(raw) == 0` gives `nil, true`. Otherwise run `strconv.Atoi(string(raw))`, which refuses `null`, fractions, exponents, strings and booleans, then check the range and the step. `-0` passes `Atoi` and is stored as 0. That is harmless, so add no code for it.
  - `decodeInstanceRequest` calls it after the site URL, and writes the 400 above on `false`.
  - `handleCreateInstance` passes `fields.ColourHue` into `InstanceInput`.
  - `handleUpdateInstance`, right after decoding:
    - If the request is colour-only (the reading above: hue present, token empty, and name, email and normalised site equal to `existing`'s), write `UpdateInstance` with `existing`'s name, URLs, email and `TokenEnc`, and `fields.ColourHue`. Do this before the token handling, `apiBaseForSite` and the verify.
    - Otherwise run the existing path, with `ColourHue: cmp.Or(fields.ColourHue, existing.ColourHue)`. `cmp.Or` returns the first non-zero value, and a nil pointer is the zero value.
    - Both paths share the read-back and the response.
  - Replace the "Every write that stores an instance re-verifies, with no exception" comment with the owner's one exception (#33): a colour-only change touches nothing Jira checks, so the colour can change while Jira is unreachable.
  - `dtoFromInstance` sets `ColourHue`.
- [ ] **Step 4: Watch them pass**, then run `make verify` (this task also edits `types.ts`). Mutations:
  - Move the colour-only branch after `apiBaseForSite`. "colour only, Jira unreachable" fails, and so does `requests 0`.
  - Compare the untrimmed name. "name with spaces" fails.
  - Drop the token condition. "colour and a token" fails on `requests > 0`.
  - Drop the site condition. "colour and a new site" fails on `requests > 0`, and its stored site is still S.
  - Compare the raw site instead of the normalised one. "site with a trailing slash" fails on `requests 0`.
  - Accept any multiple of 5 without the upper bound. `360` fails.
  - Replace `cmp.Or(…)` with `fields.ColourHue`. `KeepsTheStoredHue` fails.
  - Tag the DTO field `int` with `omitempty`. `TestPatchThenGetKeepsTheHue` fails on hue 0.
- [ ] **Step 5: Commit**: `git add internal/server/instances.go internal/server/instances_test.go web/src/types.ts && git commit -m "feat(server): the instances API takes a chosen hue, and a colour-only save skips Jira (#33)"`

---

### Task 3: The hue in every DTO

**Files:**
- Modify: `internal/server/entries.go:34,81`, `timer.go:28,38`, `pins.go:26,39`, `issue_search.go:34,149`, `issues.go:37,68`, `week.go:72,285`
- Test: `internal/server/colour_slot_test.go`, `issues_test.go` (`TestGetIssuesFollowsTheManualOrder`, line 292), `issue_search_test.go` (`TestSearchGroupsInTheManualOrder`, line 269)

**Interfaces:**
- Consumes: Task 1's `Instance.ColourHue`.
- Produces (JSON):
  - `InstanceColourHue *int \`json:"instanceColourHue,omitempty"\`` beside every `InstanceColourSlot`;
  - `ColourHue *int \`json:"colourHue,omitempty"\`` on `instanceIssuesDTO`.
  - Each is set from the `inst` the constructor already holds; the week rollup's comes from `instances[key.instanceID].ColourHue`.

- [ ] **Step 1: Write the failing tests.**
  - `TestChosenHueReachesEveryDTO` in `colour_slot_test.go` copies the set-up of `TestColourSlotSurvivesReorderAndDelete`: A, B and C, an entry and a pin on each, and the timer on B. Then `db.UpdateInstance` gives B hue **0** and C hue **40**, and leaves A without one. Run it over the same five endpoints, with a `huesFrom func(t, body) map[int64]*int` per endpoint. The want for each:
    - A is nil;
    - B is non-nil 0;
    - C is 40, except on `/api/timer`, which carries B only.
  - `TestGetIssuesFollowsTheManualOrder` stores hue 40 on `first`. The `first` group's `colourHue` is 40, and the `second`'s is nil.
  - `TestSearchGroupsInTheManualOrder` does the same with `instanceColourHue`.
- [ ] **Step 2: Stub, then watch them fail.** Add the fields and leave them nil.
  - Run `docker compose run --rm --no-deps app go test ./internal/server/ -run 'ChosenHueReaches|FollowsTheManualOrder|GroupsInTheManualOrder' -v`.
  - Expected: FAIL with `instance B hue = <nil>, want 0` on every endpoint, and `colourHue = <nil>, want 40`.
- [ ] **Step 3: Implement** the six assignments.
- [ ] **Step 4: Watch them pass**, then run `make verify`. Mutations: drop the assignment in each constructor in turn (entries, timer, pins, search, issues, week). That endpoint's row fails each time.
- [ ] **Step 5: Commit**: `git add internal/server && git commit -m "feat(server): every DTO that carries a colour slot carries the chosen hue (#33)"`

---

### Task 4: One colour function, threaded to every surface

**Files:**
- Create: `web/src/instance-hue.test.ts`
- Modify: `web/src/instance-hue.ts`, `web/src/types.ts`, `web/src/ticket-key.ts:7-8,27`, `web/src/ticket-details.ts:46-48`, `web/src/week-grid.ts:155,223,396`, `web/src/instance-order.ts:46,59,91,109`, `web/src/views/week.ts:385`, `web/src/rail.ts:193,211,537,559,623,640,702`, `web/src/timer-state.ts:123`, `web/src/settings-dialog.ts:492`, `web/src/components/that-stop-dialog.ts:33,81,224-233`, `web/src/views/today.ts:512,818-819,973,997-1001,1390,1435-1436,1450-1468`, `web/src/components/that-ticket-row.ts:58,431-451,524-531`, `web/src/components/that-entry-dialog.ts:33-43,242-266`, `web/src/components/that-issue-search.ts:600-633,699`
- Test: `web/src/ticket-key.test.ts`, `web/src/week-grid.test.ts`, `web/src/ticket-details.test.ts`, `.claude/e2e/tests/instance-dot.spec.ts`

**Interfaces:**
- Consumes: Task 3's JSON fields.
- Produces:
```ts
// instance-hue.ts
/** The chosen hue (#33) when set, else the ramp's hue for the stored slot (#28). */
export function instanceHue(slot: number, chosenHue: number | undefined): number;
export function paintInstanceDot(element: HTMLElement, slot: number, chosenHue: number | undefined, name: string): void;
```
  - `types.ts`: `instanceColourHue?: number` on `IssueHit`, `Entry`, `WeekRow`, `RunningTimer`, `Pin` and `DetailsTicket`; `colourHue?: number` on `InstanceIssues`. `EntryTicket` (`that-entry-dialog.ts`) gains `instanceColourHue?: number`.
  - `instance-order.ts`: `AddedRow` and `OffListIssue` gain `instanceColourHue?: number`, filled beside the slot.
  - `rail.ts`: `Slice` gains `colourHue: number | undefined`. The shape key at `:211` adds `String(slice.colourHue)`.
  - `that-stop-dialog.ts`: the property `instanceColourHue: number | undefined = undefined`. `confirmStop` takes `instanceColourHue: number | undefined` right after `instanceColourSlot`, and `timer-state.ts:123` passes `shown.instanceColourHue`.
  - Attributes and datasets, beside the slot's:
    - `that-ticket-row` gains `instance-colour-hue` and `details-colour-hue`, and adds the first to its observed attributes. Its `colourSlot(attribute)` parser is renamed `wholeNumberAttribute(attribute)`, because it now reads both.
    - `ticket-key.ts` gains the dataset key `detailsColourHue`.
    - The hue follows the slot's precedence in `detailsTicket()`: `instance-colour-hue ?? details-colour-hue`.
  - `today.ts`: `instanceColourSlotOf` becomes `instanceColourOf(regions, instanceId): { instanceColourSlot?: number; instanceColourHue?: number }`. It reads both from the group, else both from the pin, and is spread into the entry-dialog request. `instanceHeading` takes `(name, colourSlot, colourHue, headingId)`. Every attribute is set only when its value is a number, so `"undefined"` never reaches an attribute.
  - Doc comments: `instance-hue.ts`'s header says a chosen hue overrides the slot, and that the 25° rule binds the ramp only (#33).

- [ ] **Step 1: Write the failing tests.**
  - `instance-hue.test.ts` (happy-dom for the dot; the set-up copies `instance-reorder.test.ts`):
    - `instanceHue` table: `(0, undefined)` → 265; `(1, undefined)` → 175; `(7, undefined)` → 175; `(1, 40)` → 40; `(1, 0)` → 0; `(0, 355)` → 355.
    - `paintInstanceDot(dot, 1, 40, "Northwind")`: `style.getPropertyValue("--h")` is `"40"`, and `getAttribute("aria-label")` is `"Northwind"`. With `undefined` it is `"175"`. With 0 it is `"0"`.
  - `ticket-key.test.ts`: `instanceColourHue` 0 and 40 round-trip through `data-details-colour-hue`. A ticket without one leaves no attribute.
  - `week-grid.test.ts`: a row with `instancePosition` 0, `instanceColourSlot` 2 (295) and `instanceColourHue` 40 paints `--h` `"40"`.
  - `ticket-details.test.ts`: the header dot of a ticket with slot 1 and hue 40 is `"40"`.
  - `instance-dot.spec.ts`:
    - Move the body of "a dot keeps its slot's hue in a different order", after `stubReordered`, into `expectEverySurface(page, want: { northwind: string; ridgeline: string })`. Add a Week step at its end: `/week`, with the stub's `**/api/week**` serving one Northwind row and one Ridgeline row (copy `stubWeek`). Each row's `.that-dot[aria-label=…]` carries the instance's hue. From the Northwind row, open the details modal by its key (`expectDetailsDot`, "a Week row") and the entry dialog by its Monday cell (its `.that-dot` carries the hue), so `week-grid.ts:155,396` are pinned as well as `:223`.
    - `stubReordered` gains `chosen?: number`. When it is set, every Northwind object carries it: entries, the pin, the `/api/issues` group (`colourHue`), the search hits, `/api/instances`, the week row, and the timer the helper now routes (`instanceColourHue`).
    - The old test calls `expectEverySurface(page, { northwind: "175", ridgeline: "265" })`.
    - New: "a chosen hue reaches every surface": `stubReordered(page, …, 40)`, then `expectEverySurface(page, { northwind: "40", ridgeline: "265" })`. 40 is neither Northwind's slot hue (175) nor its position's (265).
    - New: "a chosen hue keeps each surface's lightness and chroma, in both themes". For `theme` in `["light", "dark"]`: run `addInitScript((t) => localStorage.setItem("theme", t), theme)` (the closure does not travel; the argument does), as `theme.spec.ts:70` sets it, then go to `/today`. Assert with `toHaveCSS("background-color", …)`:
      - Northwind's card-heading dot is `oklch(0.6 0.13 40)` in light and `oklch(0.72 0.12 40)` in dark;
      - the rail figure's dot and the first split segment are `oklch(0.7 0.13 40)` in both;
      - Ridgeline's heading dot is `oklch(0.6 0.13 265)` / `oklch(0.72 0.12 265)`.
- [ ] **Step 2: Stub, then watch them fail.** `instanceHue` gains the parameter as `_chosenHue` (the underscore keeps `noUnusedParameters` quiet) and ignores it; Step 3 renames it. Fix every call site `tsc` names (`make tsc`) by passing the hue through, but still let `instanceHue` ignore it.
  - Run `docker compose run --build --rm --no-deps web node --test src/instance-hue.test.ts src/week-grid.test.ts` and `make test-e2e E2E_ARGS="tests/instance-dot.spec.ts"`.
  - Expected: FAIL with `"175" !== "40"` (unit) and `Northwind card heading: expected "40", received "175"` (e2e).
- [ ] **Step 3: Implement** `return chosenHue ?? RAMP[…]`, and finish the threading listed above. Then check with `grep -rn "instanceColourSlot\|colourSlot" web/src --include=*.ts`: every non-test hit that reaches a paint must have its hue beside it.
- [ ] **Step 4: Watch them pass.** Run `make verify` and `make test-e2e E2E_ARGS="tests/instance-dot.spec.ts tests/ticket-details.spec.ts tests/week.spec.ts tests/timer.spec.ts tests/search.spec.ts tests/pins.spec.ts"` while working, then the full `make test-e2e` before the commit. Mutations, each named in the report with the test that fails:
  - `chosenHue || RAMP[…]`. The `(1, 0)` row fails.
  - Drop the hue from `that-ticket-row`'s `keyContent`. The pinned and off-list rows fail in "every surface".
  - Drop it from `detailsTicket()`. The details-dot steps fail.
  - Drop it from the rail's `Slice`. The rail dot and segment fail.
  - Drop it from `that-issue-search`'s group heading. The search step fails.
  - Drop it from `week-grid`. The Week step and `week-grid.test.ts` fail.
  - Drop it from `confirmStop`. The stop-dialog details step fails.
  - Drop it from the entry dialog. The entry-dialog step fails.
- [ ] **Step 5: Commit**: `git add web/src .claude/e2e/tests && git commit -m "feat(web): one colour function, the chosen hue over the slot, on every surface (#33)"`

---

### Task 5: The colour field module and its look

**Files:**
- Create: `web/src/colour-field.ts`, `web/src/colour-field.test.ts`
- Modify: `web/src/styles.css` (one rule block after `.that-split-bar > span`)

**Interfaces:**
- Consumes: Task 4's `instanceHue` (not needed inside the module; callers pass hues in).
- Produces:
```ts
export interface HueNeighbour { name: string; hue: number }
export const CLOSE_DEGREES = 20;
export const HUE_NOTE = "Ticks mark the other instances. The app sets the lightness for each theme.";
export function hueName(hue: number): string;                 // the builder's-call table
export function hueValueText(hue: number): string;            // `${hueName(hue)}, ${hue} degrees`
export function hueDistance(a: number, b: number): number;    // circular, 0..180
/** The closest of `others` within CLOSE_DEGREES (inclusive); the first in order on a tie. */
export function closestInstance(hue: number, others: readonly HueNeighbour[]): HueNeighbour | undefined;
export interface ColourField {
  wrapper: HTMLElement;
  input: HTMLInputElement;
  /** The hue to send, or undefined while the slider has never been moved. */
  chosenHue(): number | undefined;
}
export function colourField(start: number, others: readonly HueNeighbour[], onHue: (hue: number) => void): ColourField;
```
- The table, exactly:
```ts
const HUE_NAMES: ReadonlyArray<readonly [upTo: number, name: string]> = [
  [15, "pink"], [30, "red"], [60, "orange"], [90, "amber"], [110, "yellow"], [130, "lime"],
  [160, "green"], [190, "teal"], [220, "cyan"], [270, "blue"], [310, "violet"], [345, "magenta"], [355, "pink"],
];
```
- The DOM. Every number comes from the drawing, lines 22–32.
  - `wrapper`: a `div[data-colour-field]` with `mt-3.5 flex min-w-0 flex-col gap-[5px]`.
  - Its `label` (`for="that-settings-colour"`, the text "Colour") uses `field()`'s label class: `text-ink-muted text-xs font-bold tracking-[0.06em] uppercase`.
  - A track wrapper, `relative pt-px pb-[7px]`. With the 22px input, this puts the 12px track at the drawing's 6px from the top and leaves 12px below it.
  - The `input`:
    - `type="range"`, `id="that-settings-colour"`, `name="colourHue"`, `min="0"`, `max="355"`, `step="5"`, and `value` set to `start`;
    - the class `that-hue-slider block h-[22px] w-full`;
    - `--h` set inline, `aria-valuetext`, and `aria-describedby="that-settings-colour-note"`.
  - One tick per neighbour, a `span[data-hue-tick]` with `aria-hidden="true"`.
    - Its `dataset.tickFor` is the neighbour's name. Its `dataset.hue` is the neighbour's hue.
    - Its class is `bg-ink-muted pointer-events-none absolute top-[21px] h-[7px] w-[2px] -translate-x-1/2 rounded-full`.
    - Its `style.left` is `calc(11px + (100% - 22px) * ${hue} / 355)`.
  - The note: a `p#that-settings-colour-note` with `aria-live="polite"` and the class `text-xs leading-[1.4]`, plus `text-ink-muted`, or `text-failed` with `data-warning` when it warns. Its text is `HUE_NOTE` or `` `Close to ${name} — hard to tell apart.` ``.
- **Behaviour:** on open and on every `input` event, set `--h`, `aria-valuetext` and the note. On each `input`, also mark the field moved and call `onHue(hue)`. `onHue` is not called on open.
- The CSS, after `.that-split-bar > span`:
```css
/* #33: the hue slider. A rule for the reason .that-dot gives (--h resolves on the
   element), and because its parts are pseudo-elements no utility reaches. */
.that-hue-slider { appearance: none; background: transparent; margin: 0; cursor: pointer; }
.that-hue-slider::-webkit-slider-runnable-track { /* track */ }
.that-hue-slider::-moz-range-track { /* track */ }
.that-hue-slider::-moz-range-progress { background: transparent; }
.that-hue-slider::-webkit-slider-thumb { appearance: none; margin-top: -5px; /* thumb */ }
.that-hue-slider::-moz-range-thumb { /* thumb */ }
.that-hue-slider:focus-visible { outline: none; }
.that-hue-slider:focus-visible::-webkit-slider-thumb { box-shadow: 0 0 0 2px var(--color-raised), 0 0 0 4px var(--color-primary); }
.that-hue-slider:focus-visible::-moz-range-thumb { box-shadow: 0 0 0 2px var(--color-raised), 0 0 0 4px var(--color-primary); }
```
  - track: `height: 12px; border-radius: 999px; background: linear-gradient(90deg, …)`. There are seven stops, at hues 0, 60, 120, 180, 240, 300 and 360, each `light-dark(oklch(0.6 0.13 H), oklch(0.72 0.12 H))` (the dark 0.72 is a forced difference; see the header).
  - thumb: `width: 22px; height: 22px; box-sizing: border-box; border-radius: 999px; border: 2px solid var(--color-ink); background: light-dark(oklch(0.6 0.13 var(--h)), oklch(0.72 0.12 var(--h)))`.
  - The two `focus-visible` thumb rules stay **separate**, as written. A selector list that holds an unknown pseudo-element is dropped whole by the other engine, and with `outline: none` that engine would show no focus at all. Task 8 Step 2 captures the focused slider in both browsers.

- [ ] **Step 1: Write the failing tests** in `colour-field.test.ts` (happy-dom; the set-up copies `instance-reorder.test.ts`).
  - `hueName` table: 0 pink, 15 pink, 20 red, 25 red, 30 red, 35 orange, 40 orange, 60 orange, 65 amber, 85 amber, 90 amber, 95 yellow, 110 yellow, 115 lime, 130 lime, 135 green, 150 green, 160 green, 165 teal, 175 teal, 190 teal, 195 cyan, 205 cyan, 220 cyan, 225 blue, 265 blue, 270 blue, 275 violet, 295 violet, 310 violet, 315 magenta, 330 magenta, 345 magenta, 350 pink, 355 pink.
  - `hueValueText(40)` is `"orange, 40 degrees"`, and `hueValueText(0)` is `"pink, 0 degrees"`.
  - `hueDistance`: (160, 175) gives 15, (355, 10) gives 15, (10, 355) gives 15, (0, 180) gives 180, and (40, 40) gives 0.
  - `closestInstance` with `others = [{ Northwind, 175 }]`:
    - 160 (15 apart) gives Northwind;
    - 155 (20) gives Northwind;
    - 150 (25) gives undefined.
  - The same on the wrap: `[{ Lakeside, 10 }]` at 355 gives Lakeside, and at 335 (35 apart) gives undefined.
  - Tie and nearest: `[{ A, 180 }, { B, 170 }]` at 175 gives A. `[{ A, 190 }, { B, 170 }]` at 175 gives B.
  - The field, mounted in `document.body` with `colourField(205, [{Ridgeline,265},{Northwind,175},{Lakeside,10}], onHue)`:
    - The input's `value` is `"205"`, `min`/`max`/`step` are `"0"`/`"355"`/`"5"`, and `aria-valuetext` is `"cyan, 205 degrees"`.
    - `--h` is `"205"`.
    - The note reads `HUE_NOTE` and has no `data-warning`.
    - `chosenHue()` is `undefined`, and `onHue` has 0 calls.
    - The ticks' `dataset.tickFor` values are `["Ridgeline","Northwind","Lakeside"]`. Ridgeline's `dataset.hue` is `"265"`, and its `style.left` contains `* 265 / 355` (happy-dom may reformat the rest of the `calc()`, so the test reads only the hue and the divisor).
  - Set the value to 160 and dispatch `input`:
    - the note reads `"Close to Northwind — hard to tell apart."` with `data-warning` present;
    - `aria-valuetext` is `"green, 160 degrees"`;
    - `--h` is `"160"`;
    - `chosenHue()` is 160, and `onHue` was called with 160.
  - Then set 155 (the warning stays), then 150 (the note returns, and `data-warning` is gone).
  - Then 355: "Close to Lakeside — hard to tell apart.".
  - Then 0: `chosenHue()` is 0, not undefined. The distance to Lakeside is 10, so it still warns.
  - Opening at a close hue warns at once: `colourField(170, [{Northwind,175}], …)` shows the warning before any `input`.
- [ ] **Step 2: Stub** (the helpers return `""`, `0` or `undefined`, and `colourField` returns an empty wrapper) **and watch them fail.** Run `docker compose run --build --rm --no-deps web node --test src/colour-field.test.ts`. Expected: FAIL on the first name row (`"" !== "pink"`).
- [ ] **Step 3: Implement**, including the CSS.
- [ ] **Step 4: Watch them pass**, then run `make verify` (the node suite runs there). Mutations:
  - `<` instead of `<=` against `CLOSE_DEGREES`. The 20° row fails.
  - Use plain `Math.abs` for the distance. The wrap rows fail.
  - Pick the last of a tie. The A/B tie row fails.
  - Return `hue || undefined` from `chosenHue`. The 0 row fails.
  - Call `onHue` on open. The "0 calls" assertion fails.
  - Skip the note update on open. "opening at a close hue warns at once" fails.
  - Use `/ 360` in the tick position. The `/ 355` assertion fails.
- [ ] **Step 5: Commit**: `git add web/src/colour-field.ts web/src/colour-field.test.ts web/src/styles.css && git commit -m "feat(web): the hue slider field, its ticks, its warning and its colour names (#33)"`

---

### Task 6: Settings mounts the field, previews the dot, and the e2e proves it

**Files:**
- Modify: `web/src/settings-dialog.ts` (`Regions`, `showSettings`, `refresh`, `drawList`, `showForm`, `hideForm`, `instanceForm`)
- Create: `.claude/e2e/tests/instance-colour.spec.ts`

**Interfaces:**
- Consumes: Task 2's `InstanceDraft.colourHue`, Task 4's `instanceHue` and `paintInstanceDot`, and Task 5's `colourField`.
- `Regions` gains:
  - `instances: Instance[]` (initially `[]`);
  - `nextColourSlot: number` (initially 0);
  - `preview: { id: number; hue: number } | null`.

  `refresh` stores both values of the list it read.
- `instanceForm`:
  - The start hue is `instanceHue(editing.colourSlot, editing.colourHue)` when editing, else `instanceHue(regions.nextColourSlot, undefined)`.
  - The neighbours are `regions.instances` without `editing`, each `{ name, hue: instanceHue(colourSlot, colourHue) }`.
  - `onHue` is `(hue) => { if (editing) setPreview(regions, editing.id, hue); }`.
  - The order is `form.append(fields, note, colour.wrapper, status, actions)`.
  - `draft` spreads `colour.chosenHue() === undefined ? {} : { colourHue: colour.chosenHue() }`.
- The preview functions in `settings-dialog.ts`:
  - `setPreview(regions, id, hue)` stores the preview and sets `--h` on that row's `[data-row-dot]`.
  - `clearPreview(regions)` repaints that row's dot from `rowState`'s instance with `paintInstanceDot`, then nulls the preview. It does nothing to the DOM when the row is gone: removing the instance being edited redraws the list without its row before `hideForm` runs (`settings-dialog.ts:630–637`).
  - `showForm` and `hideForm` call `clearPreview` first.
  - `drawList` ends by setting `--h` again from `regions.preview` when its row still exists.

- [ ] **Step 1: Write the failing e2e** in `instance-colour.spec.ts`.
  - **The stub**, `stubColourWorld(page)`. It lists, in this order, Northwind (id 2, slot 1, 175), Ridgeline (id 1, slot 0, 265), Lakeside (id 3, slot 2, **chosen hue 10**) and Harbour (id 4, slot 4, 115). No slot equals its list position where it matters: code that reads the hue from the index would paint Northwind 265 and Harbour 205. `nextColourSlot` is **5**, which is not the count of 4, so the add form's start (235) differs from `instanceHue(4)` (115). It returns `{ posts, patches }`, the parsed bodies.
    - `GET **/api/instances` serves the current state.
    - `POST` records the body and appends an instance.
    - `PATCH **/api/instances/*` records the body, applies `name`, and applies `colourHue` only when the key is present.
    - `GET **/api/issues` serves one group per instance (`colourSlot`, plus `colourHue` when set), each with one issue.
    - `GET **/api/entries**` serves one entry per instance, with `instanceColourSlot`, plus `instanceColourHue` when set.
    - Pins are empty, and the timer is idle (`stubTimerIdle`).
    - `DELETE` removes the instance and answers 204.
  - The rig runs Playwright 1.63, whose `fill()` sets a range input's value and dispatches `input` and `change`, so `fill("160")` drives the slider.
  - Helpers: `slider(page)` is `page.getByRole("slider", { name: "Colour" })`; `rowDotHue(page, name)` reads `--h` from that row's `[data-row-dot]`; `editRow(page, name)` clicks `Edit {name}`.
  - **Tests**, in both browsers:
    - **"the Colour field sits below the token note and above the buttons, on add and on edit"**:
      - On each form, the bottom of `[data-token-note]` is ≤ the top of `[data-colour-field]`, which is ≤ the top of the primary button.
      - The label reads "Colour", and the note reads the `HUE_NOTE` copy.
    - **"an untouched slider sends no hue, on add and on edit"**:
      - Rename Northwind and save. The PATCH body has no `colourHue` key, and Northwind's row dot is still 175.
      - Add an instance through the form, with the slider untouched. The POST body has no `colourHue` key.
    - **"the add form starts at the next slot's hue; the edit form at the instance's colour"**:
      - Add: the value is `"235"`, and `aria-valuetext` is `"blue, 235 degrees"`. There are 4 ticks.
      - Edit Lakeside: `"10"`, with 3 ticks. Edit Northwind: `"175"`.
    - **"the keyboard moves the slider in 5-degree steps and names the colour"**: edit Harbour and focus the slider.
      - ArrowRight gives `"120"` / `"lime, 120 degrees"`.
      - ArrowLeft twice gives `"110"`.
      - Home gives `"0"` / `"pink, 0 degrees"`.
      - End gives `"355"` / `"pink, 355 degrees"`.
    - **"ticks mark the other instances, where the thumb sits at their hue"**: edit Harbour. For each tick, click the slider at the tick's centre x and the slider box's vertical centre. The value becomes that instance's hue: 265, 175 or 10. A native range sets the value under the pointer from the thumb-centre mapping, so this checks the tick formula against each browser's own geometry, to within one 5° step.
    - **"the warning appears within 20 degrees, names the instance, and does not block the save"**: edit Harbour.
      - `fill("160")`: the note reads "Close to Northwind — hard to tell apart.", and with the theme set to light by `addInitScript` (as `theme.spec.ts:70` does), it has `toHaveCSS("color", "oklch(0.49 0.19 25)")`, the light `--color-failed`.
      - `fill("155")`: it warns.
      - `fill("150")`: the note is back.
      - `fill("355")`: "Close to Lakeside — hard to tell apart." (355 against 10).
      - `fill("160")`, then Save changes: the PATCH carries `colourHue: 160`, and the form closes.
    - **"the list dot follows the slider, and Cancel restores it"**: edit Harbour and `fill("40")`. `rowDotHue(Harbour)` is `"40"`. Cancel gives `"115"`.
    - **"Escape restores it too"**: as above, with Escape instead of Cancel. Settings stays open.
    - **"opening another instance's form restores the first dot"**: edit Harbour, `fill("40")`, then edit Ridgeline. Harbour is `"115"`.
    - **"the preview survives a list redraw"**: edit Harbour, `fill("40")`, then remove Lakeside and confirm. Harbour's dot is still `"40"`, and the slider still reads 40.
    - **"a saved hue survives a reload, and reaches Today and the rail when Settings closes"**: edit Northwind, `fill("40")`, and save.
      - The Settings row dot is `"40"`.
      - Close Settings with Escape. Northwind's card-heading dot and its rail figure dot read `--h` `"40"`.
      - Reload. Both still read `"40"`, and the Settings row dot is `"40"`.
- [ ] **Step 2: Watch them fail.** Run `make test-e2e E2E_ARGS="tests/instance-colour.spec.ts"`. Expected: FAIL. No slider named Colour exists (`locator.…: Timeout`).
- [ ] **Step 3: Implement** the wiring above.
- [ ] **Step 4: Watch them pass.** Run `make test-e2e E2E_ARGS="tests/instance-colour.spec.ts tests/settings.spec.ts tests/keyboard-audit.spec.ts tests/table-keys.spec.ts tests/instance-order.spec.ts"` while working, then `make verify` and the full `make test-e2e` before the commit. The form gains a Tab stop between the token field and Save, so any spec that counts the form's Tab stops is fixed here, and the report names it. Mutations:
  - Always send `colourHue`. "an untouched slider" fails.
  - Start the add form at `instanceHue(regions.instances.length, …)`. The `"235"` assertion fails.
  - Leave `clearPreview` out of `hideForm`. Cancel and Escape fail.
  - Leave it out of `showForm`. "opening another instance's form" fails.
  - Drop the preview re-apply in `drawList`. "survives a list redraw" fails.
  - Drop the hue from the rail's shape key (Task 4's change). "reaches … the rail when Settings closes" fails.
- [ ] **Step 5: Commit**: `git add web/src/settings-dialog.ts .claude/e2e/tests/instance-colour.spec.ts && git commit -m "feat(web): choose an instance's colour in Settings (#33)"`

---

### Task 7: The design of record draws the field

**Files:**
- Modify: `docs/superpowers/specs/2026-08-12-settings-view-design.md`, `docs/superpowers/specs/2026-08-20-visual-design-language.md`, `docs/superpowers/prototypes/2026-09-03-app-prototype.html`

- [ ] **Step 1: The settings design document.** Add "and #33 (the instance colour)" to the "Superseded by" line (line 5). Add a section "Instance colour (#33)" after "Instance order (#28)". It covers:
  - the field: where it sits, the slider's range and step, the track, the thumb, the ticks, the note and the warning, and its `aria-valuetext` with the name table;
  - the preview, and what restores it;
  - the add form's start hue from `nextColourSlot`;
  - the API: `colourHue`, the 400, and absent meaning keep;
  - the colour-only PATCH that skips Jira, with this plan's definition;
  - the stored nullable `colour_hue`, which overrides `colour_slot`;
  - the builder's calls from this plan's header that the owner should see.
- [ ] **Step 2: The visual language.**
  - Line 142: add that a hue chosen in Settings (#33) overrides `RAMP[colour_slot % 6]`, keeping the same per-surface lightness and chroma (lines 139–140).
  - Lines 147–149: rewrite the rule so it says the 25° distance from the reserved four, and between neighbours, **binds the ramp, not a chosen hue**. A hue the owner chooses may sit on or near primary 330, running 150, not-pushed 85 or failed 25. Settings warns only when it comes within 20° of another instance.
- [ ] **Step 3: The prototype.** Never add a doctype.
  - Copy the drawing's rules: lines 16–17 (`--m-pick`) and 22–32 (`.m-hue` … `.m-huenote.warn`).
  - Put the Colour field after `.tnote` (line 603) and before `.ifacts` (line 604), with the drawing's line 505 markup, and the thumb and ticks for the prototype's four instances.
  - Extend `showForm` (line 900) so the thumb starts at the edited instance's hue.
  - A small script on the thumb's `click` toggles the warning state. It moves the thumb to within 20° of Northwind, swaps the note for "Close to Northwind — hard to tell apart." with `.warn`, and sets the edited row's dot to `--m-pick`. This draws the preview and the warning, so both states can be captured.
- [ ] **Step 4: Look at the prototype** in the companion frame in both themes, at rest and warned, with a throwaway capture spec, as #28's Task 8 Step 3 did. It writes `/scratch/shots-33/prototype-{rest,warned}-{dark,light}.png`. It is never `git add`ed, and it is deleted after. Look at the images.
- [ ] **Step 5: Commit**: `git add docs/superpowers/specs docs/superpowers/prototypes && git commit -m "docs: the instance colour in the settings design, the visual language and the prototype (#33)"`

---

### Task 8: Compare with the drawing, take screenshots, run the gate

**Files:** none committed.

- [ ] **Step 1: Compare the build with the drawing**, in dark and in light.
  - **Set-up.** Frame `instance-colour-context.html` in the companion frame. Its own toggle (`#lm-toggle`) switches the theme. Stub the app with the drawing's four instances, editing Harbour, with the slider at 40.
  - **Method.** Read computed styles from both sides with a throwaway spec, and report each value with the drawing's number beside the build's.
  - **Values to compare:**
    - the field's 14px top margin and its 5px label gap;
    - the label: 12px, bold, 0.06em, uppercase, muted;
    - the track: 12px high and fully rounded, with its 6px above and 12px below;
    - the gradient endpoints in each theme (dark 0.72 against the drawing's 0.70, a forced difference);
    - the thumb: 22×22, the 2px ink border, and its fill equal to `--m-pick` in each theme;
    - the ticks: 2×7, muted, 3px below the track;
    - the note: 12px, muted, line height 1.4. The warning is in `--fail`;
    - the order: note, field, buttons;
    - the previewed list dot equal to `--m-pick`.
  - **Report every forced difference and reading** from this plan's header in the PR body.
- [ ] **Step 2: Screenshots, light and dark.** Use a throwaway spec against the e2e app, with the theme set as `theme.spec.ts` sets it. It writes:
  - `/scratch/shots-33/edit-at-rest-{dark,light}.png` (Edit Harbour, slider untouched)
  - `/scratch/shots-33/edit-previewed-{dark,light}.png` (slider at 40, Harbour's list dot following)
  - `/scratch/shots-33/edit-warned-{dark,light}.png` (slider at 160, the Northwind warning)
  - `/scratch/shots-33/add-{dark,light}.png` (the add form at the next slot's hue)
  - `/scratch/shots-33/today-chosen-{dark,light}.png` (Today and the rail with Northwind at 40)
  - `/scratch/shots-33/slider-focused-{dark,light}-{firefox,chromium}.png` (the slider focused by Tab, showing the thumb's ring in each engine)

  Delete the spec and commit no image. The PR attaches the images with `.claude/tools/pr-attach.sh`.
- [ ] **Step 3: The full gate.** Run `make verify && make test-e2e`. Both must be green in Firefox and Chromium. Paste the tail of each into the report. Leave no `thatapp-autopilot-*` container running.
- [ ] **Step 4: The controller, not a subagent, ticks the acceptance criteria** on #33 that these runs prove. Leave the screenshots criterion for the PR. The PR targets `issue-28-instance-order`. Its body carries the readings, the forced differences and the #80 notes from this plan's header.
