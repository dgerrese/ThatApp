# Settings view — design

**Date:** 2026-08-12
**Supersedes:** nothing
**Superseded by:** nothing. *Frontend* was amended on 2026-12-17 by [#28](https://github.com/dgerrese/ThatApp/issues/28) (the instance order) and [#33](https://github.com/dgerrese/ThatApp/issues/33) (the instance colour). *internal/server* was amended by #33 too: a colour-only `PATCH` skips the identity check.

The design for [CB#4](https://codeberg.org/DionGerrese/ThatApp/issues/4). It elaborates the ticket
sequence's fourth entry in
[`2026-08-04-thatapp-design.md`](2026-08-04-thatapp-design.md), which stays the design
of record wherever the two disagree.

The ticket arrived heavily refined: four decisions were settled when CB#21 and CB#22 were folded into
it, and its acceptance criteria are complete. This document does not restate them. It records the
design those criteria still left open — the migration's treatment of an unrecoverable site URL, the
package boundary for cloud-id resolution, and how much frontend shell the first UI ticket builds.

---

## What this ticket is

The Settings view: instance CRUD with a test-connection button. It is the first user-facing surface,
the first caller of `internal/store` from `cmd/server`, and the first frontend code beyond the
scaffolding's placeholder.

Two facts from smoke-testing CB#3 shape all of it. Basic auth fails against the site host and succeeds
against `https://api.atlassian.com/ex/jira/{cloudId}`, so an instance needs two URLs rather than one.
And `POST /rest/api/3/search/jql` answers an unauthenticated caller with `200 {"issues":[]}` rather
than a 401, so only `GET /rest/api/3/myself` can tell working credentials from rejected ones.

## Schema and migration

A new migration adds the two columns, backfills them, and drops `base_url`:

```sql
ALTER TABLE instances ADD COLUMN site_url     VARCHAR(255) CHECK (site_url     IS NULL OR site_url     <> '');
ALTER TABLE instances ADD COLUMN api_base_url VARCHAR(255) CHECK (api_base_url IS NULL OR api_base_url <> '');
UPDATE instances SET ... ;                 -- classify by host, below
ALTER TABLE instances DROP COLUMN base_url;
```

**It must not be a create-copy-drop-rename table rebuild.** `applyMigration` runs each migration
inside a transaction, and `PRAGMA foreign_keys` is a no-op inside one, so foreign keys cannot be
turned off for the rebuild. With them on, `DROP TABLE instances` performs an implicit delete of every
row first, and that fires the `ON DELETE CASCADE` on `pinned_issues`, `time_entries` and `timers`.
Verified against `modernc.org/sqlite` rather than reasoned about: the child row was gone. A rebuild
would destroy the user's logged time on upgrade.

`ADD COLUMN` with a column `CHECK`, and `DROP COLUMN`, are both supported by the driver — also
verified, including that the `CHECK` rejects an empty string.

The cost is that **the table-level `CHECK (site_url IS NOT NULL OR api_base_url IS NOT NULL)` cannot
be expressed**: `ALTER TABLE` cannot add a table-level constraint, and the only way to get one is the
rebuild that loses data. "At least one URL is present" is therefore enforced in `store`, where
`InstanceInput` is validated, and covered by a test there. Losing a constraint to the database is the
lesser harm; losing the time entries is not recoverable.

The backfill classifies the old `base_url` by host: an `api.atlassian.com` host becomes
`api_base_url`, anything else becomes `site_url`. Whichever column that leaves unfilled stays `NULL`.

**Both columns are nullable because neither can always be recovered.** `api_base_url` cannot be
resolved at migration time — that needs a network call, and a migration makes none. `site_url`
cannot be derived from a gateway URL at all: the mapping runs one way, and inverting it would itself
need an authenticated call. A row that held the gateway URL therefore migrates with its site URL
unknown, and the user supplies it once through Settings.

That is a deliberate reading of "an instance stored before this change keeps working without manual
repair". What must survive untouched is the ability to *reach Jira*, and it does — the gateway URL is
preserved exactly. What degrades is issue linking, which belongs to CB#5 and does not exist yet. The
`NOT NULL`-with-empty-string alternative was rejected: it would leave the schema unable to tell
"not set" from "set to nothing", and every reader would have to remember the convention.

**A `NULL` `api_base_url` is only ever a legacy row.** This falls out of the ticket's third decision
rather than being chosen: the save-time identity check needs the API base, so resolving the cloud id
is already part of creating an instance. Resolution-on-demand is therefore a repair path for migrated
rows, not the normal one — a much smaller surface than the criterion reads as in isolation.

## Store

`Instance` gains `SiteURL` and `APIBaseURL` as plain `string`s. `NULL` converts to `""` and back at
the single scan/insert boundary, so the database stays honest about absence while Go callers keep the
ergonomics of a zero value. The `<> ''` checks are what stop the two representations blurring into
each other.

`CreateInstance` and `UpdateInstance` take four positional strings today. Six would be unreadable at
the call site, so both move to a `store.InstanceInput` struct. One method is added,
`SetInstanceAPIBase`, for persisting a late-resolved base.

Keeping a stored token through a `PATCH` is the handler's job: it reads the row, merges, and calls
`UpdateInstance` with complete values. The store gains no nullable-token variant and stays unaware of
the distinction.

## `internal/atlassian` (new package)

```go
NormalizeSiteURL(raw string) (string, error)              // scheme and host, path and trailing slash stripped
ResolveCloudID(ctx, *http.Client, siteURL) (string, error) // GET {site}/_edge/tenant_info
APIBaseURL(cloudID string) string                          // the one gateway template
```

This exists so the gateway's URL shape has exactly one home, and it is not `internal/jira`. The
ticket's first decision requires that the client derive neither URL from the other; putting the
template beside `jira.Client` would satisfy the letter of that and lose its point. `jira.Client` is
handed an API base and uses it verbatim, exactly as it does today.

`NormalizeSiteURL` is what rejects a malformed site URL at the API boundary rather than on first use
against Jira. All three functions test against an `httptest.Server`.

## `internal/jira`

One addition: `(*Client).Myself(ctx) (*User, error)`, over the existing `do`, returning `accountId`,
`displayName` and `active`. Nothing else in the package changes, and `jira.New` keeps its signature.

## `internal/server`

`clients.go` holds the per-instance client factory: unseal the token, resolve and persist
`api_base_url` if it is null, build the client. CB#5 through CB#10 all need this sequence, which is why
it is a named type rather than a helper inside a handler.

`instances.go` holds the five handlers. Responses use an explicit DTO rather than `store.Instance`,
so that adding a field to the store struct cannot leak a token into a response by accident. The
existing `writeJSON` takes a string literal and grows into a real encoder.

Errors carry a stable `code` alongside their message:

| condition | status | code |
|---|---|---|
| missing or blank name, email, token | 400 | `invalid_name`, `invalid_email`, `missing_token` |
| malformed site URL | 400 | `invalid_site_url` |
| `/_edge/tenant_info` unreadable | 502 | `tenant_unreadable` |
| `/myself` rejects the credentials | 401 | `credentials_rejected` |
| Jira unreachable or 5xx | 502 | `instance_unreachable` |

The last two are what make a failed connection test distinguishable from an unreachable host.

**The identity check runs on every write that stores an instance.** `POST` and `PATCH` both run it,
whether or not the credentials changed. The one exception is a `PATCH` that changes only the colour (#33,
see *Instance colour (#33)*): it touches nothing Jira checks. `DELETE` does not — it removes the row, leaving nothing to
verify.

A `PATCH` that supplies no token verifies with the stored one, unsealed, so re-verification does not
force the credential to be re-entered.

The cost is accepted knowingly: renaming an instance requires Jira to be reachable, and a display
name cannot be corrected while offline. What it buys is that no write can leave a stored instance in
a state nothing has checked — the failure CB#22 was raised for. A rule with no exceptions is also
harder to erode than one carrying an "unless only the name changed" clause, which is the form this
check would most likely decay into. The owner made the one exception in #33: the colour is not a credential and
nothing in Jira checks it, so a colour-only save works while Jira is down. A name change still checks.

`cmd/server` opens the store and builds the sealer, passing both into `server.New`. This is the
store's first caller.

## Frontend

```
web/src/
  main.ts       mounts the router
  router.ts     '/' → placeholder, '/settings' → import('./views/settings')
  api.ts        typed fetch wrappers
  types.ts      hand-written mirror of the Go response structs
  components/   that-card.ts  that-button.ts  that-alert.ts
  views/        settings.ts
```

The router lands here rather than in CB#5 because `handleAsset` already falls back to the app shell for
client-side routes, so the shell promises routing that does not yet exist. `/` renders a short
placeholder linking to Settings until CB#5 brings Today.

Components are limited to what the form uses. `that-ticket-row`, `that-timer` and `that-time-entry` are
named in the design of record but belong to CB#5 through CB#8; inventing their APIs against no caller
would mean rewriting them when a real one appears.

`api.ts` throws a typed `ApiError{status, code, message}`, which is what lets the view tell a
rejected credential from an unreachable host without matching on message text. An instance whose
`site_url` is null renders in a warning state naming what is missing.

Every control is a custom element in light DOM. No shadow roots: they would stop Tailwind's
utilities reaching component internals.

## Instance order (#28)

The owner sets the order of the instances by hand, in the Settings list. Today, Settings, search,
Week and pins all follow it. The drawing is option A of the #28 design session
(`instance-order.html`), and the prototype draws it in its Settings list. The control is
`web/src/instance-reorder.ts`; `settings-dialog.ts` only mounts it.

**The handle.** A native `<button type="button">` leads each row, before the instance's dot. It is
24×36, pulled 6px left and 4px right, so it sits 6px from the row's edge and 8px from the dot (the row's 12px gap less the 4px pull). It draws a grip
of six filled circles in muted ink, with the `grab` cursor and the hover wash. Its label is
"Move {name}" and its tooltip, on the right, is "drag, or press Space to move". A lift closes the
tooltip, so the next Escape reaches the lift. With one instance the handle and its tooltip are
hidden, and a removal refocuses the first row action, never a hidden handle.

**The pointer drag.** Pressing the handle lifts the row: a 1px primary ring, `shadow-popover` and a
3px rise. The row leaves the flow and follows the pointer, and an empty row of the same height, with a
dashed edge outline, holds the place where it will land. The gap moves when the pointer crosses
another row's midpoint. Releasing drops the row into the gap. A pointer drag announces only its drop.

**The keyboard.** Space or Enter on the handle lifts the row (the same lift, without a gap: the row
itself moves, so its place is always where it lands). Up and Down move it by moving its neighbour,
so the focused handle never leaves the document. Space or Enter drops it, and Escape puts it back
without closing Settings; a second Escape closes Settings. Before a lift, the arrow keys do nothing.
Focus leaving the handle (Tab, or a click elsewhere) puts the row back, announces the cancel, and
leaves focus where it went; a click lands first, and the row goes back after it.
A live line (`role="status"`, 13px muted text) sits between the list and "Add an instance". It is
empty, and takes no room, until a move. It says:

- lift: "{name} lifted, position {p} of {n}. Arrow keys move it, Space or Enter drops it, Escape cancels."
- move: "{name} moved to position {p} of {n}." — at an end, "{name} is already first." or "{name} is already last."
- drop: "{name} dropped at position {p} of {n}."
- cancel: "{name} back at position {p} of {n}. Nothing changed."

**Saving.** A drop saves at once with `PUT /api/instances/order`, body `{"ids":[3,1,2,4]}`, answer
204. A missing, duplicate or unknown id answers 400 `invalid_order` and changes nothing. A drop at
the place it was lifted from sends nothing. No new lift starts while a save is in flight. The drop
message is written when the save succeeds. A failed save puts every row back in its lift-time order,
refocuses the handle, empties the live line, and shows "Could not save the new order: {reason}" as
an alert above the list; the next successful save clears it. On `invalid_order` (an instance came or
went while the order saved) Settings reads the list again and the alert says "Could not save the new
order: the instances changed while it saved. The list now shows them as they are." A successful
save marks Today for a redraw when Settings closes, and that redraw reads the running timer again,
so the rail's split follows the new order. A redraw mid-lift (a removal or an edit answered while a
row is lifted, by keyboard or by pointer) ends the lift before it moves any row, then puts the lifted
row back, announces the cancel with the count the redraw left, and returns focus to its handle. A
row the redraw removed is not announced, and focus follows the removal's own refocus rule.

**The list and the colour slot.** `GET /api/instances` answers
`{"instances":[…],"nextColourSlot":n}`. Each instance carries `sort_order`, which decides the
order, and `colour_slot`, which decides its dot's hue. Both were backfilled from creation order. A new
instance goes last and takes its slot from `instance_colour_counter`, a one-row counter that only
grows, so a slot is never handed out twice: deleting the instance with the highest slot and adding
another gives a new slot. A reorder or a delete therefore never recolours a dot. Week rows and pins
sort by the manual order, then by natural key order (`ABC-9` before `ABC-10`).

**Calls the owner can reverse.** A plain mouse click on the handle lifts and drops in place and
saves nothing. A keyboard lift draws no gap. An old offline cache with no colour slot draws no dot
until the next read online. The Settings panel is vertically centred, so it moves up 9.3px the first
time the live line gets text.

## Instance colour (#33)

The owner chooses each instance's hue on a slider in the instance form. The app keeps lightness and
chroma per theme and per surface, so any hue works in both themes. The drawing is
`instance-colour-context.html` from the #33 design session, and the prototype draws the field in its
Settings form. The field is `web/src/colour-field.ts`; `settings-dialog.ts` mounts it and drives the
list-dot preview.

**The field.** It sits below the token note and above the buttons, on add and on edit, 14px below the
note. Its label is "Colour" (12px, bold, 0.06em, uppercase, muted, 16px line height), 5px above the
slider. The slider is a native `<input type="range" min="0" max="355" step="5">`, 22px tall, with 1px
above and 7px below it. Its track is 12px high and fully rounded, painted with the hue wheel from 0 to
360 at the card lightness of the current theme: `oklch(0.60 0.13 H)` light, `oklch(0.72 0.12 H)` dark.
The thumb is 22×22, a 2px ink border, filled with the current hue at the same lightness. Focused, it
takes the app's ring (`0 0 0 2px raised, 0 0 0 4px primary`). Each other instance gets a tick, 2×7,
muted, 3px below the track, at the place where the thumb sits at that instance's hue:
`calc(11px + (100% - 22px) * hue / 355)`. The ticks are decoration (`aria-hidden`) and carry no names.

Below the slider, one 12px line (line height 1.4) reads "Ticks mark the other instances. The app sets
the lightness for each theme." When the hue comes within 20° of another instance, inclusive and
measured round the circle (`min(d, 360 − d)`), the line reads "Close to {name} — hard to tell apart."
in the failed colour instead. It names the closest instance, the first in display order on a tie. The
warning never blocks the save. The line is a polite live region and the slider's
`aria-describedby`; it is rewritten only when its text changes, so a screen reader does not repeat it
on every step. "The other instances" are every instance but the one being edited, with each one's
effective hue (chosen, or its slot's), as the list stood when the form opened.

The arrow keys move the slider in 5° steps. Its `aria-valuetext` is "{name}, {hue} degrees", for
example "orange, 40 degrees", with these names (inclusive, over multiples of 5):

| hues | name |
|---|---|
| 0–15, 350–355 | pink |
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

**The preview.** Moving the slider on an edit form paints the edited row's dot in the list with the
new hue. Cancel, Escape, a finished save and opening another instance's form repaint it from the
stored instance. A list redraw while the form is open (a removal, say) keeps the preview. A failed
save keeps it too, until Cancel. The add form has no row, so only the thumb shows the hue.

**Starting hue.** An edit form starts at the instance's effective hue. The add form starts at the
ramp hue of `nextColourSlot`. The start hue, like the ticks, is fixed when the form opens; a
later change to the list does not move it. If the list read failed, the add form starts at slot 0's
hue, 265, and draws no ticks. A slider that is never moved sends no hue, so the slot decides the
colour; moving it and moving it back still sends one.

**The API.** `POST /api/instances` and `PATCH /api/instances/{id}` take an optional `colourHue`: a
JSON integer, a multiple of 5, from 0 to 355. Anything else, `null` included, answers 400
`{"code":"invalid_colour_hue","message":"the colour must be a multiple of 5 from 0 to 355"}`, checked
after the site URL. Absent means no hue on `POST` and "keep the stored hue" on `PATCH`, so no request
clears a hue. Every response that carries a colour slot also carries the hue when one was chosen:
`colourHue` on an instance and on each `/api/issues` group, `instanceColourHue` on entries, the timer,
pins, search hits and week rows.

**The colour-only save.** A `PATCH` is colour-only when it carries a `colourHue`, carries no token or
an empty one, its trimmed name and email equal the stored ones, and its site URL, normalised by
`atlassian.NormalizeSiteURL`, equals the stored `site_url`. The form always resends the unchanged
fields, so that still counts. A colour-only `PATCH` returns before the tenant-info lookup and the
identity check, contacts nothing, succeeds while Jira is unreachable, and writes only the hue. Any
other `PATCH`, including one without a hue, checks the credentials as before. A typed token is always a
change, even when it equals the stored one.

**Storage.** `instances.colour_hue` is a nullable integer with a `CHECK` that admits only multiples of
5 from 0 to 355. `NULL` means no hue was chosen. A chosen hue overrides `colour_slot` everywhere an
instance colour is painted (`instanceHue(slot, chosenHue)` on the client); hue 0 is a real choice and
nothing reads it by truthiness.

**Calls the owner can reverse.**
- The dark track is at 0.72, the card lightness, where the drawing shows 0.70.
- A native range from 0 to 355 replaces the drawing's `role="slider"` with a maximum of 360. The ticks
  therefore sit where the thumb would be, not at `hue / 360` of the track. The gradient keeps the
  drawing's 0–360 stops, so near the ends the colour under the thumb is a few degrees off its hue.
- The thumb has a focus ring the drawing does not draw.
- The note is 12px, as the drawing of record has it; the background drawing's `.m-warn` is 12.5px.
- The slider's look is one unlayered rule in `styles.css`, `.that-hue-slider` with its
  `::-webkit-slider-*` and `::-moz-range-*` pseudo-elements: `--h` must resolve on the element, and
  pseudo-elements cannot take utilities.
- The warning replaces the note rather than sitting beside it.
- After a removal while the form is open, the warning can still name the removed instance until the
  form is opened again.
- A migrated instance with no site URL cannot save a colour: its form posts an empty site URL, which
  has been a 400 since CB#4.
- A body cached offline before the upgrade has no hue and paints the slot colour until the next read.
- Every save, colour-only included, forgets the connection verdict (CB#89).

## Testing

- The migration runs against a database seeded with a pre-migration row in **both** URL shapes. This
  is the table-driven test the ticket asks for, and the gateway-shaped row is the case that would
  otherwise be discovered in production.
- A migration test asserts that a pre-existing `time_entries` row **survives** the migration. That is
  the regression guarding against someone later "tidying" the migration into a table rebuild.
- Store tests cover the new columns, `InstanceInput`, `SetInstanceAPIBase`, and the rejection of an
  input carrying neither URL.
- `internal/atlassian` tests against an `httptest.Server`, including a site whose tenant info is
  unreadable.
- The `/myself` trap gets a case of its own: a stub answering `search/jql` with `200 {"issues":[]}`
  and `/myself` with `401` must make the connection test **fail**. This is the regression that CB#22
  was raised for.
- Handler tests cover the five routes, that no response carries the token, that `PATCH` without a
  token keeps the stored one and verifies with it, that a `PATCH` changing only the display name
  still runs the identity check and fails when Jira rejects it, and that deleting cascades.
- A Playwright spec adds an instance and runs a connection test, stubbing the backend with
  `page.route`.

No test contacts a real Jira instance.

## Out of scope

As the ticket has it: issue fetching, time logging, Jira Server/Data Center, scheduled re-testing of
stored credentials, and CB#19's error mapping. The connection test separates 401 from 502 with the
sentinels that exist today.
