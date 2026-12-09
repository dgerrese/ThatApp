# Today and Week, second edition

**Date:** 2026-09-03
**Supersedes:** nothing — it applies
[`2026-09-03-visual-language-design.md`](2026-09-03-visual-language-design.md) to two views
**Superseded by:** nothing. *Layout* decision 2 was amended on 2026-10-09 by [CB#144](../../archive/codeberg/144.md) (two stacks) and on 2026-12-09 by [#25](https://github.com/dgerrese/ThatApp/issues/25) (the Today filter).

The language settles the vocabulary. This settles what Today and Week are built out of it.

**The design source is a working prototype**, committed beside this document at
[`../prototypes/2026-09-03-app-prototype.html`](../prototypes/2026-09-03-app-prototype.html). Open it
in a browser: the nav switches views, the cog opens Settings, controls hover, the pin toggles, the
search opens on focus, and every duration opens the entries dialog. It went through thirteen passes
with the owner on 2026-09-03. **Where this document and the prototype disagree, that is a bug in this
document** — the same relationship the first edition had with its canvas.

**It carries both themes as of 2026-09-04**, switched by the control above the frame. Dark is
unchanged. Light was added when the second edition was first judged on paper-white, and it brings the
elevation rule from decision 11 of the language with it. Two defects surfaced in that pass and are
fixed there — see the traps below.

Settings is **not** in this ticket. It is being redesigned under [CB#89](../../archive/codeberg/89.md).

## Layout

1. **Every view centres and names its own cap.** Listings cap at `120rem`; a form-shaped view names a
   reading measure instead. It must be written as an explicit value — `max-w-3xl` already means
   48rem, per the language's decision 8.
2. **Instance cards are one across, and two stacks from `xl`. Never three.** Two instances is the
   real case; a third column would only fill if a third Jira were added, and it would pay for it
   out of the summary. From `xl`, measured against the content column, the cards go into two column
   stacks, not a grid. Each card goes, in instance position order, to the stack that is shorter at
   that moment, and a tie goes left. A grid row is as tall as its tallest card, and with one tall
   card it left a hole beside it that a short card would have filled ([CB#144](../../archive/codeberg/144.md)). A card keeps its stack
   on every redraw: a pin added or removed, the pins arriving late, the tab returning, the network
   returning. Placement is computed again at three moments only: Today opening, Refresh, and a change of the Today filter (including a clear, and a re-apply that shows or hides a card). A card the filter hides takes no place. An
   instance with no stack yet goes to the shorter one. Document order follows the stacks, the left
   one top to bottom and then the right, so focus and reading order match the screen. Below `xl`
   the cards are one column in instance order. The Pinned / off-list grid above them holds two
   fixed sections, not a list of cards, and stays a grid.
3. On a 2560px screen this gives the rail, 1920px of content and equal margin either side. At the cap
   each of two columns measures 918px.

## The table

Both views are real tables. That is what gives a column a header to click, what makes width land on
the summary rather than on emptiness, and what gives the pin control a column instead of a corner.

**One rule governs every gap:**

```css
th + th, td + td { padding-left: 20px; }
```

No cell carries horizontal padding of its own, so a header cell and the cell beneath it cannot
disagree. **Every instance card carries the header row** — with one card headed and another not, no
two cards agree.

**Text cells align to the baseline; the action cell aligns to middle.** That is what keeps the 13px
mono key on the same line as the 15px summary while a 34px control still centres in the row. With
5px block padding on that cell the row height does not change at all.

**A control's ink meets the card edge, not its hit area.** The duration and pin controls hang outside
their cell by exactly their own padding. Every control grew its padding and gave the space straight
back as negative margin: the hit area is larger and nothing moved.

**The sort control's hover is colour only.** A padded hover box shifts its label off the column,
which is the whole thing the spacing rule exists to prevent.

## Today

- **Pinned is a page heading**, level with *Assigned issues*. They are two sections of one list.
- **Refresh is an icon button beside the title**, not a text button at the far right.
- **The key is the control**, not the summary, and it brightens to full ink on hover rather than
  underlining. This was re-confirmed on 2026-09-03 after the prototype briefly had it the other way
  round. Since #14 a plain click on it opens the ticket's details modal, and a Ctrl, Meta, Shift or
  middle click still follows the link to Jira. The tooltip reads "show details".
- **Every row carries a pin control** in a trailing column: pin when unpinned, crossed pin when
  pinned. Tooltips read exactly `pin ticket` and `unpin ticket`, and the control keeps an
  `aria-label` independent of the tooltip.
- **The Pinned table carries the instance dot inside its key cell**, 8px from the key, matching Week.
  It is a cross-instance table, so it is deliberately not aligned to the per-instance ones.
- Pinned sorts on the same columns as the assigned cards.
- **The search is a lookup, not a filter** — see CB#84. The list underneath is untouched while results
  are open.
- **The filter narrows the assigned cards only** ([#25](https://github.com/dgerrese/ThatApp/issues/25);
  drawn in `today-filter-menu-v3` on the owner's machine, and in the prototype's Today view).
  - **The control.** One *Filter* button with a 16px funnel stands after Refresh in the *Assigned
    issues* header, 4px further along, with the cue after it. It opens a menu of check boxes, each
    with its count, in three sections: *Status* (To Do, In Progress, In Review, Blocked, then any
    other status in the order first seen), *Instance* (in instance order) and *Today* (one choice,
    *Logged today*). The menu ends with *Clear all*. It is a disclosure, not an ARIA menu: the
    button carries `aria-expanded` and `aria-controls` and no `aria-haspopup`; each section is a
    labelled group; focus stays on the button when the menu opens, Tab enters it, Space toggles a
    box, Escape closes it and returns focus to the button, and it closes when focus leaves.
    It stays open while boxes are toggled.
  - **What it combines.** Choices inside a section combine with OR, sections with AND. A section
    with nothing ticked does not narrow. A count is what ticking that box would show given the other
    sections' choices, never its own; a choice at 0 is dimmed by its colour (muted ink, never opacity) and stays clickable.
    *Logged today* means the row's figure is above zero, or its ticket has the running timer.
  - **What it leaves alone.** Pinned and the search results are never filtered. An error card never
    hides under any filter, so a filter cannot hide a failure. The "No issues assigned." and "All
    assigned issues are pinned above." cards hide while a filter is active. When no row matches, one
    line, "No assigned issues match the filter.", with a *Clear the filter* button, shows under the
    stacks; an error card beside it does not stop the line.
  - **The cue.** While a choice is active the button reads "Filter · k" on a 16% primary ground with
    full ink, and "Showing n of m · Clear" follows it. Each visible card's tally reads "n of m issues"
    (the noun follows m: "1 of 1 issue"), also when n = m; its time stays the whole instance's time.
    Focus goes to the Filter button after *Clear* in the cue or in the results line; *Clear all* keeps
    it in the open menu.
  - **The choice is kept** in `localStorage["thatapp.filter.today"]`, instances by id and statuses by
    lower-cased name, and an empty choice removes the key. It survives a reload and a visit to Week.
    **A stale choice** (a status or instance not among the rows after Pinned) is ignored, not erased:
    not applied, not counted on the button, not in the menu, and applied again when it returns.
    Storage that throws leaves the filter working for the visit and keeps nothing.
  - **Live changes.** The filter re-applies when entries change and when a timer run starts or
    switches ticket (which can only add a row); never on a tick. A stored *Logged today* waits for
    the first successful entries read and is not applied at all while that read fails. The filter is
    shown exactly when the cards are: not while loading, with no instances, or while the issues read
    has failed.
  - **Announcement.** A visually hidden `role="status"` region reads "Showing n of m assigned issues"
    when the shown count changes while a filter is active, and on the change that clears one. It is
    silent at first paint.
  - **The builder's calls the owner can reverse.** Cards build only their matching rows rather than
    hiding rows (the same on screen; it keeps the last-row hairline, arrow-key movement and the key
    column right). The menu uses the app's popover shadow, not the drawing's literal. The key column
    measures over the visible rows, so its width can change with the filter.
  - **Open with the owner.** (1) A stopped run that kept no time leaves "Logged today" the moment it
    stops; one that kept time stays and is judged by the entries read. (2) A stored *Logged today*
    is not applied until the entries are read, and not at all while that read fails. (3) The
    nothing-matches line can show beside a visible error card. (4) **A forced difference from the drawing:** the drawing dims a
    zero choice with opacity .5, which measured 3.45:1 (label) and 2.26:1 (count) in light and 4.76:1
    and 2.74:1 in dark against the panel. The build and the prototype dim by colour instead: the
    label takes muted ink like the count, and both measure 6.89:1 (light) and 6.97:1 (dark) at rest,
    5.48:1 and 5.13:1 on the hover wash. (5) With a stored "Logged today" the load-time
    announcement ("Showing n of m assigned issues") is made when the list really narrows once the
    entries are read; accepted.

## Week

Structurally Week needed least: it was already a table with the right column semantics, and its cell
markers were already CSS shapes rather than characters.

- **Every cell is a control, empty ones included.** A cell opens the entries dialog for that ticket
  and that day: with a figure it edits, empty it adds. **Totals stay inert** — a total is a sum, and
  there is nothing to edit about it.
- **A cell's hover hugs its figure**, with the same padding as every other control. It does not span
  the column.
- **Each cell carries a popover** naming its value, its push state and whether clicking adds or
  edits. **The legend under the grid is gone**, replaced by those.
- **The three week controls share one 36px height** so they sit on a line.
- The failed marker went from 6×5 to 9×8; it was too small to read as a shape.
- **Unchanged on purpose:** the marker shapes, worst-wins on a cell and on a day, totals never taking
  a marker, row order by instance position then key, and the **em dash** in an empty cell.
- Week also carries the search, worded for its own job: choosing a result puts an empty row into the
  grid — it logs no time itself. See decision 3 of
  [`2026-09-10-week-rows-and-global-search-design.md`](2026-09-10-week-rows-and-global-search-design.md).
- **Week rows show the summary beneath the key** (owner, 2026-11-04, #30; this reverses the 2026-09-03 call for keys only). It is a second line in the Ticket column, lined up with the key text, at 13px in ink-muted. Its width is capped at 300px, and longer text is cut with an ellipsis and given back by a `that-tooltip`, as on Today (CB#143). Rows are 58px, two lines, whether or not a summary is known. It is plain text and its own Tab stop (CB#236). It opens neither the dialog nor Jira.
- Rows carry `summary` from `issue_cache`. A row added by search keeps its hit's summary. A row with nothing cached is looked up once when the grid draws, and reads "Loading…" until the lookup answers. The result is kept while the view is mounted, so a re-read does not search again, and the entries dialog shows the same result. A lookup that finds nothing or fails leaves the line empty.

## The entries dialog

Opened from any duration control in either view. This is the existing `that-entry-dialog`, restyled
and restructured — its *interaction* was settled by the manual-entry ticket and is not reopened.

**Header.** The instance dot, the instance name and the ticket key on one line separated by a middot,
with the ticket's total and the close control pinned right by their own auto margin. The summary is a
**subtitle** beneath: 14px, muted, wrapping the full width. The status and the day are gone from the
header.

**Rows.** Duration, comment or a muted *No comment*, a **push-state icon carrying a popover**, then
edit and delete as icon buttons. *Muted*, not faint: `--color-ink-faint` is a mark colour and fails the
text floor in both themes. The prototype used faint here until 2026-09-04. The start time is gone. Delete goes red on hover.

**Editing.** The row being edited takes an **active state** — a wash with a magenta bar down its left
edge — and the submit becomes *Save* with an icon Cancel beside it. This replaces both the mode line
and the dimming of every other row.

**The form.** The duration control is the real one: a bordered group of minus, a 64px centred tabular
field, and plus, hairline seams between the three, radius on the outside corners only, and the group
taking the focus ring rather than the input. Then the comment field, which takes all the slack, and
the submit holding the right edge. There is no explanatory line — a new entry gets an unpushed marker,
which says the same thing where it matters.

## The ticket details modal

Added by #14. The drawing is `ticket-details-modal-v6`, and the prototype carries it in both layouts:
click RIDGE-5301's key in Today's table. Comments (#34) are drawn there too, after the description.

**What it shows.** The instance dot and name, the key, "Open in Jira" and Close on one line, then the
summary as the title. Beneath: status, reporter (a 22px avatar and the name), priority, the estimate,
and the description as Jira renders it. The estimate is #27's 9px bar with its line and legend, here
reading "1h 30m left of the 8h 00m estimate". It is not the drawing's 6px two-part bar. The
description is sanitised in the browser (`Element.setHTML`, with a remove list), its links open in a
new tab, and its images load through an instance-scoped proxy that fetches only from the instance's
own site or its own gateway prefix. A browser without `setHTML` shows the description as plain text.

**Two layouts.**

| | Width | Details | Toggle |
| --- | --- | --- | --- |
| A, one column | 680px | A row of four fields above the description | The right end of the details row |
| B, details beside | 920px | A 260px column to the right, with a left border | The top-right corner of that column (`top: -6px; right: -8px`) |

The toggle is a 34px icon button, and its tooltip sits below, anchored to its end. It reads "show
details beside" in A and "show details above" in B. The choice is kept per browser in
`localStorage["ticket-details-layout"]` (A is the default), and storage that throws means the default.
The sheet is capped at the viewport height less 64px. The body scrolls inside the sheet and the header
stays put. In B the description column scrolls and the details column scrolls only if it must.

**Opening it.** Every ticket key in the app is a control that opens the modal: the Today, Week and
search keys, the keys in both dialogs and the rail's. A plain click opens it. A Ctrl, Meta, Shift, Alt or
middle click is left alone, so a key that links to Jira still opens Jira in a new tab. A key with no
URL, because the instance has no site, is a tab stop and also opens the modal with Enter or Space.
The modal stacks over the entries dialog and the stop dialog. Closing it returns focus to the key that
opened it through the browser's own return from a modal dialog, which works for the Today, Week,
entries-dialog and stop-dialog keys. The search panel closes when the modal takes focus, so its keys
are gone by then and focus rests on the page body.

**Loading and failure.** While loading, the header shows the instance, the key and the summary the
caller had (the rail has none), with no "Open in Jira" and no toggle, and the body reads "Loading…".
On failure the body shows an error alert, "Could not read {KEY}: {message}", with a Retry button.
An empty description reads "No description." and a missing reporter or priority reads "—".

**Keyboard.** The modal is a native `<dialog>` opened with `showModal()`, so Escape closes it and focus
is trapped. A tooltip that is showing, such as the toggle's, takes the first Escape and the modal the
second. Focus starts on Close. The toggle is a real button.

**Comments (#34).** The Comments section follows the description, in the same scrolling region as it: the
main column in B, so the details column does not scroll with it, and the one body scroll in A.
Jira is asked live, newest first, 10 at a time. The heading reads "Comments" and a count in regular
weight: "10 of 14" while older comments remain, "14" once all are shown, nothing for none. Each comment
is a 30px avatar (11.5px bold initials, the same hash as the reporter's) beside a head and a body. The
head is the author's name in bold and a muted 12.5px time, on one baseline. The body goes through the
description's sanitiser and image endpoint, at 14px and no width cap. Beneath the last comment, "Show n
older comments" loads the next page. The time reads "just now" under a minute (and for a future
moment), "n minutes ago" under an hour, "n hours ago" under 4 hours, "today, HH:MM", "yesterday, HH:MM",
"4 Nov, 17:15" this year and "31 Dec 2025, 09:00" before, in the browser's time zone.
States: loading shows "Loading comments…"; none shows "No comments."; a failed first page shows the error
alert "Could not read the comments: {message}" with Retry, and the rest of the modal works; a failed
later page keeps the comments shown and puts the same alert and Retry in the button's place. An author
with no account id has no avatar, and a missing author reads "Anonymous".

**Comments, builder's calls for the owner to see.**

- The count, and n in "Show n older comments", which is `min(10, remaining)` so it says what one press
  loads ("Show 1 older comment" at the end).
- Comment times are browser-local and are not ticked forward while the modal is open. 4 hours is the
  limit of "n hours ago" because it is the largest that fits the drawing's "3 hours ago" beside "today, 09:05".
- Paging is by offset. A comment posted between pages repeats one and is skipped by id. A comment
  deleted between pages can skip one older comment. A page that adds nothing ends the paging.
- While a page loads, the button is `aria-disabled` and presses are ignored. After a press focus stays
  on the button, or moves to the first new comment when the button goes, or to Retry after a failure.

**Builder's calls, for the owner to see.**

- A key with no URL shows the "show details" tooltip. This reverses the 2026-09-25 rule that an
  unlinked key has no tooltip, and Down onto a row with no URL now lands on the key. The table-key
  keyboard expectations in `table-keys.spec.ts` changed with it.
- The tooltip on every key is "show details". Nothing in the app now says that Ctrl-click reaches Jira.
- The instance dot shows in the header from every opener, including the rail and the search.
- The avatar hue is hashed from the reporter's account id, so it differs from the drawing's fixed 300.
  A reporter with no account id gets no avatar.
- The sheet is a native `<dialog>` on the browser's top layer, with the app's scrim, not the drawing's
  `.m-overlay`.

**Open with the owner (build and drawing differ).**

- Comments (#34): `<code>` in a comment is styled like the description's, where the drawing leaves it
  unstyled (an omission in the drawing).
- Comments (#34): avatar hues are hashed from the account id, not hand-set (30, 210, 120, 300, 180).
- Comments (#34): "Show older" underlines on hover, as "Open in Jira" does. The drawing has no hover.
- Comments (#34): n in "Show n older comments" is `min(10, remaining)`. The drawing shows "Show 4 older comments"
  for 14, which agrees; the two differ only while more than 10 remain, where the drawing shows no example.
- Comments (#34): Jira's `total` is unverified on a real ticket with more than 10 comments.
- The estimate bar is 9px (#27), not the drawing's 6px.
- Links in the description keep the primary colour with an underline, for accessibility. The
  prototype now underlines them too; v6 does not. The owner has not ruled on this.
- The status chip is `rounded-sm`, 4px, which equals the drawing's `--r-sm`.
- The sheet uses the app's `shadow-dialog` token. In the dark theme that is
  `0 12px 36px -12px oklch(0 0 0 / 0.75)`, where the drawing's `.sheet` has `0 14px 44px -10px`. The
  light theme matches.
- A cut summary in the entries dialog is now reached by Shift+Tab from the key, not from Close, because
  the key is a tab stop in front of it.
- In the search panel a no-site key is a button tab stop, so the first column of such a row is the key
  and not the summary, and Down from a key lands on the key of the row below.
- After a Close or Escape, the Close button's hover wash can show on first paint because focus starts
  on it.

## Acceptance criteria

- No view caps below `120rem`, and content is centred at any width.
- Instance cards are one across below `xl` and in two stacks above it, each to the shorter stack in
  instance order, never three.
- In every card, a header cell and the cells beneath it share one left edge, and every instance card
  has a header row. **Worth an end-to-end assertion rather than an eye.**
- Controls are vertically centred in their rows and the row height is unchanged from a text-only row.
- The Today filter narrows only the assigned cards, combines OR inside a section and AND across them,
  shows its choice as a cue that cannot be missed, keeps the choice and ignores a stale one, and
  places the cards afresh when it changes, never hiding an error card.
- Tooltips are not clipped by any ancestor, including inside a scrolling region.
- No typed character is used as an icon anywhere in the app; warning and failed no longer share a
  shape.
- Every one of the five screen states and the stale banner still render.
- `make verify` and `make test-e2e` are green.

## Four traps this design walked into, recorded so the build does not

Each cost a round trip during the prototype, and each looked like a layout mistake:

1. **A component name collided with the host page's.** Cards inherited a border, a pointer cursor and
   a hover lift from a stylesheet that was never ours. Namespace, or check what else owns the name.
2. **`all: unset` in a button reset outranked every component rule after it.** Icon buttons lost their
   size and alignment, Push lost its colour. A reset belongs in `:where()`, at zero specificity, so a
   component rule can never lose to it.
3. **Two copies of a stylesheet disagreed.** A stale block kept applying every property the newer one
   did not restate, so `align-items` and `display` survived from a version nobody was reading. The
   symptom was elements refusing to right-align; the cause was a file arguing with itself.

4. **A missing colour that only one theme could hide.** Both dialogs are siblings of the viewport
   rather than children of it, and the viewport was the only thing declaring an ink colour — so the
   dialogs inherited the host page's text colour instead of the app's. On the dark ground that
   inherited colour was light, the sheet was dark, and it looked exactly right. On white the same text
   nearly vanished. **A rule that is correct in one theme and wrong in the other is invisible until
   somebody switches**, which is the argument for judging both themes on the same day rather than
   treating light as a later pass. The fix is an ink colour on the app frame; the rail already sets
   its own.

Related: `[hidden]` is a user-agent rule, so any author `display:` beats it. A component that sets
`display` needs `[hidden]` restated, or things marked hidden will show.

Also related, and the reason trap 4 matters for the build rather than only for the mock: the real
dialog is a native `<dialog>` in the **top layer**, which does not inherit from the view that opened
it either. It must name its own ink for the same reason this one did.

## Out of scope

- **Settings** — [CB#89](../../archive/codeberg/89.md) redesigns it, including whether it stays a view.
- **Sorting behaviour** — [CB#83](../../archive/codeberg/83.md), built on this table.
- **The search's behaviour** — CB#84, which also removes the Pinned card's own pin form.
- **The phone** — [#9](https://github.com/dgerrese/ThatApp/issues/9). This must not regress it.
