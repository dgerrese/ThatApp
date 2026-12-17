import "../components/that-alert";
import "../components/that-button";
import "../components/that-card";
import "../components/that-estimate-mini";
import "../components/that-filter-menu";
import "../components/that-issue-search";
import "../components/that-table";
import "../components/that-ticket-row";
import "../components/that-timer";
import { alignKeyColumn } from "../key-column";
import {
  moveIntoStack,
  placeInStacks,
  placementArgs,
  showsTwoStacks,
  type Stack,
} from "../card-stacks";

import { alertFor, messageOf } from "../alert";
import { clearButton, FILTER_CHOICE } from "../filter-menu";
import {
  applyFilter,
  countChoices,
  diffFilter,
  filterOptions,
  isLoggedToday,
  issueCountText,
  NO_FILTER,
  parseFilterChoice,
  serializeFilterChoice,
  type CardFilter,
  type FilterChoice,
  type FilterInstance,
  type FilterResult,
} from "../today-filter";
import {
  createPin,
  deletePin,
  listEntries,
  listEstimates,
  listIssues,
  listPins,
  lookUpIssue,
} from "../api";
import type { EntryTicket } from "../components/that-entry-dialog";
import { openEntryDialog } from "../components/that-entry-dialog";
import type { ThatFilterMenu } from "../components/that-filter-menu";
import type { IssueSearchConfig, ThatIssueSearch } from "../components/that-issue-search";
import type { ThatTable } from "../components/that-table";
import { LOG_TIME, PIN, UNPIN } from "../components/that-ticket-row";
import { onEntriesChanged } from "../entries-changed";
import { estimateFor } from "../estimate";
import { clockTime, totalFigure } from "../format";
import { paintInstanceDot } from "../instance-hue";
import { offListIssuesFrom, type OffListIssue } from "../instance-order";
import { openSettings } from "../open-settings";
import { pageHeading } from "../page-heading";
import { countsInTotals } from "../push-marks";
import { pushReportLines, showPushReport } from "../push-report";
import { onPushReported } from "../push-reported";
import { setRailPeriod, TODAY_PERIOD } from "../rail";
import type { RegisterTeardown } from "../router";
import { enableRowArrowKeys } from "../table-keys";
import { currentTimer, elapsedSeconds, isRunningTicket, onTimerChanged } from "../timer-state";
import { toast } from "../toast";
import { toolbarButton } from "../toolbar-button";
import type {
  Entry,
  InstanceIssues,
  Issue,
  TicketEstimate,
  IssueHit,
  IssuesResponse,
  Pin,
} from "../types";

/**
 * What an off-list row needs beyond what `Entry` already carries. Resolved
 * either from the search hit that created the entry (no request) or from
 * `GET /api/issues/search?q=<key>` on a cold load — see the design's
 * "Where the off-list row's summary comes from" subsection under decision 2.
 * `null` is a settled answer too: the lookup ran and found nothing, which
 * must not read as "still loading" forever after.
 */
interface OffListInfo {
  summary: string;
  status: string;
  url: string;
}

/** An instance card as the stacks hold it: its section, and the instance it shows. */
interface StackCard {
  id: number;
  element: HTMLElement;
}

/**
 * The regions that outlive a fetch, plus the two caches (pins, the last issues
 * response) needed to re-render them without a new request. All of it is
 * threaded through this object rather than held at module scope: router.ts
 * reuses one persistent mount point and has no navigation cancellation, so
 * module state would let a stale fetch write into a live view.
 */
interface Regions {
  /** The two-column region holding pinnedSection permanently in its left
   *  half — see decision 2 of the 2026-09-10 design. offListSection is
   *  appended into it only while it has rows. */
  layoutGrid: HTMLElement;
  pinnedSection: HTMLElement;
  pinnedList: HTMLElement;
  /** So refreshPins can repaint an open panel's already-rendered rows after a
   *  pin or unpin lands, with no new search — see ThatIssueSearch.repaint. */
  search: ThatIssueSearch;
  /** "Logged today, not on your list" — entries against an issue that is
   *  neither assigned nor pinned, so it has no row anywhere else. */
  offListSection: HTMLElement;
  assignedSection: HTMLElement;
  refresh: HTMLElement;
  results: HTMLElement;
  /** The two column stacks inside `results` that the instance cards go into (CB#144). Detached
   *  while `results` shows a message instead of cards. */
  stacks: [HTMLElement, HTMLElement];
  /** The instance cards last rendered, in instance position order. */
  cards: StackCard[];
  /** Each instance's stack, kept across every redraw so that none moves a card. Empty when Today
   *  opens, and emptied by Refresh and by a filter change — the only three moments placement
   *  starts over. At two columns a hidden card drops out of it, so a card shown again is placed
   *  fresh; at one column nothing is placed and it is left as it was. */
  stackOf: Map<number, Stack>;
  /** Whether the cards were last arranged in two stacks, so a resize acts only on a crossing. */
  twoStacks: boolean;
  /** One banner above both lists, per the design spec's singular "the
   *  warning" — not one per list. See renderCombinedStale. */
  stale: HTMLElement;
  pins: Pin[];
  lastIssues: IssuesResponse | null;
  /** Today's entries as last read, kept (not just folded into totals) because
   *  renderOffListSection needs to know which issues they belong to, not only
   *  how long. */
  entries: Entry[];
  /** Settled per distinct off-list issue — present (object or null) once
   *  resolved, absent while unknown. Populated two ways: directly from a
   *  search hit at the moment it is logged (no request), or from
   *  fetchOffListInfo on a cold load. Never cleared: an issue that leaves the
   *  section (pinned, or its entries gone) and comes back within the same
   *  session should not pay for the lookup twice. */
  offListInfo: Map<string, OffListInfo | null>;
  /** Ids currently being looked up, so renderOffListSection's repeated calls
   *  (one per pins/entries/assigned refresh) fire the request once per issue
   *  rather than once per call. */
  offListPending: Set<string>;
  /** Aborts every in-flight offListInfo lookup on teardown, so a slow
   *  response cannot repaint a view the router has already left. */
  offListSignal: AbortSignal;
  pinsCachedAt: Date | null;
  issuesCachedAt: Date | null;
  /** Whether the last issues read failed. Its alert in `results` is the only report of the
   *  failure, so no redraw may replace it until a read succeeds (CB#305). */
  issuesFailed: boolean;
  /** True once the assigned read (refreshResults) has settled at least once,
   *  success or failure. The three mount reads (entries, pins, assigned) are
   *  concurrent and entries is local and fast, so before this the assigned
   *  keys renderOffListSection would judge against are not yet known — not
   *  "none", unknown. Gates renderOffListSection so it neither renders nor
   *  fetches on that guess. Never reset once true: refreshEverything's later
   *  passes always have an assigned answer to compare against, even a stale
   *  one. */
  assignedSettled: boolean;
  /** Today's logged seconds per row, keyed by instance and issue. */
  totals: Map<string, number>;
  /** Bumped per totals refresh, so a slow read cannot overwrite a newer one. */
  totalsEpoch: number;
  /** The store's estimate figures, one per ticket the store has read. */
  estimates: TicketEstimate[];
  /** Bumped per estimates refresh, as totalsEpoch is for totals. */
  estimatesEpoch: number;
  /** The stored choice, kept whole: a status or instance no longer in the list stays in it. */
  filter: FilterChoice;
  filterMenu: ThatFilterMenu;
  /** The last result applied, which `reapplyFilter` compares the next one against. */
  filtered: FilterResult | null;
  /** "No assigned issues match the filter." with its Clear button, under the cards. */
  noMatch: HTMLElement;
  /** False until the first successful entries read: "Logged today" cannot be judged before it. */
  totalsRead: boolean;
}

const FILTER_STORAGE_KEY = "thatapp.filter.today";

/** Storage that throws leaves the filter working for the visit and keeps nothing, as the sort does. */
function readStoredFilter(): FilterChoice {
  try {
    return parseFilterChoice(localStorage.getItem(FILTER_STORAGE_KEY));
  } catch {
    return NO_FILTER;
  }
}

function saveFilter(choice: FilterChoice): void {
  try {
    const text = serializeFilterChoice(choice);
    if (text === null) localStorage.removeItem(FILTER_STORAGE_KEY);
    else localStorage.setItem(FILTER_STORAGE_KEY, text);
  } catch {
    // Not kept; the filter still applies to this visit.
  }
}

/** Named so each section can point its own label at its heading, and so the
 *  two ids cannot drift apart from the elements that carry them. */
const PINNED_HEADING_ID = "today-pinned";
const ASSIGNED_HEADING_ID = "today-assigned";
const OFFLIST_HEADING_ID = "today-offlist";

/** A search hit read as the ticket the entry dialog and a pin both need. No
 *  `day`, which is what leaves the server's own "day absent means today"
 *  default in charge — a search result has no day of its own to name, the
 *  same reason a plain row's ticket never carries one either. */
function ticketFromHit(hit: IssueHit): EntryTicket {
  return {
    instanceId: hit.instanceId,
    instanceName: hit.instanceName,
    issueKey: hit.key,
    summary: hit.summary,
    status: hit.status,
  };
}

/** True when a search hit names the same (instance, key) pair as one of
 *  `keys` — `pinnedKeysOf`'s own format, so a hit and a pin agree on what
 *  counts as "the same issue" without either side reaching into the other's
 *  shape. */
function hitIsPinned(hit: IssueHit, keys: Set<string>): boolean {
  return keys.has(totalKey(hit.instanceId, hit.key));
}

/**
 * What Today configures the search panel with. Its two controls dispatch the
 * same LOG_TIME, PIN and UNPIN events a ticket row's own controls do,
 * straight at `container` — the listeners registered on it in render() do not
 * care which of the three raised them, so logging or pinning from a result
 * reuses that wiring rather than repeating it.
 *
 * `offListInfo` is the same Map `regions` ends up holding — passed in here
 * rather than waiting for `regions` to exist, because `search.config` has to
 * be set before the element connects (see render()). The duration control
 * writes straight into it: "the summary travels with the selection" from the
 * design's 2026-09-10 addendum to decision 2, so a row built from this entry
 * never has to ask for what a click already told it.
 *
 * `pinnedKeys` is read afresh on every call, not captured once, for the same
 * reason: it is `regions.pins` under a different shape, and `regions` itself
 * does not exist yet when this function first runs (see render()) — a plain
 * value captured here would be permanently empty. Reading it live is also
 * what settles the review finding of 2026-09-10: a result already pinned now
 * renders the filled pin mark exactly as a row in the list does, and pressing
 * it unpins, rather than sending a request the server can only refuse.
 */
function issueSearchConfig(
  container: HTMLElement,
  offListInfo: Map<string, OffListInfo | null>,
  pinnedKeys: () => Set<string>,
): IssueSearchConfig {
  return {
    placeholder: "Search all instances",
    footer: "Searching all instances by key and summary. Not limited to issues assigned to you.",
    controls: [
      // CB#84's own body: "a result row carries the same duration control as a
      // real row" — this is that control, not a stand-in for one.
      {
        kind: "duration",
        label: (hit) => `Log time against ${hit.key}`,
        onPress: (hit) => {
          offListInfo.set(totalKey(hit.instanceId, hit.key), {
            summary: hit.summary,
            status: hit.status,
            url: hit.url,
          });
          container.dispatchEvent(
            new CustomEvent<EntryTicket>(LOG_TIME, { detail: ticketFromHit(hit) }),
          );
        },
      },
      {
        kind: "icon",
        icon: (hit) => (hitIsPinned(hit, pinnedKeys()) ? "pin-off" : "pin"),
        tooltip: (hit) => (hitIsPinned(hit, pinnedKeys()) ? "unpin ticket" : "pin ticket"),
        label: (hit) => (hitIsPinned(hit, pinnedKeys()) ? `Unpin ${hit.key}` : `Pin ${hit.key}`),
        onPress: (hit) => {
          const eventName = hitIsPinned(hit, pinnedKeys()) ? UNPIN : PIN;
          container.dispatchEvent(
            new CustomEvent<EntryTicket>(eventName, { detail: ticketFromHit(hit) }),
          );
        },
      },
    ],
  };
}

export async function render(root: HTMLElement, registerTeardown: RegisterTeardown): Promise<void> {
  setRailPeriod(TODAY_PERIOD);

  // Assigned below, once its own dependencies exist — but issueSearchConfig
  // needs a way to read its pins after that point, since the search's config
  // is built (and must be, for the element to upgrade correctly) before
  // regions does. The closure below reads this binding, not a value copied
  // out of it, so it sees whatever regions.pins holds by the time a press
  // actually happens rather than the empty array that exists right now.
  let regions: Regions;

  const container = document.createElement("div");
  container.className = "space-y-5";

  const stale = document.createElement("div");
  // Hidden while empty, not merely childless: the container's space-y-5 gives
  // every non-last child a bottom margin, so an empty box here would open the
  // view with 20px of dead space above the Pinned section. A display:none box
  // contributes none.
  stale.hidden = true;

  // Pinned and Assigned issues are two sections of one list, so Pinned is a
  // page heading level with the other rather than a card with a label inside
  // it — the prototype's two .pageh blocks, lines 329 and 331.
  const pinnedList = document.createElement("div");
  pinnedList.append(cardHolding(loadingLine()));

  const pinnedSection = document.createElement("section");
  pinnedSection.setAttribute("aria-labelledby", PINNED_HEADING_ID);
  pinnedSection.append(pageHeading("Pinned", PINNED_HEADING_ID).box, pinnedList);

  const offListSection = document.createElement("section");
  offListSection.setAttribute("aria-labelledby", OFFLIST_HEADING_ID);

  // The prototype's .instgrid, transcribed: one column, then `1fr 1fr` once
  // the content column itself (not the window) clears 80rem. Pinned is
  // appended now and stays for good — it owns the left half permanently, per
  // decision 2 of the design, so nothing here may resize it. offListSection
  // joins only when it has rows: an empty grid cell draws nothing, which is
  // what leaves the right half truly blank rather than an empty card
  // "announcing nothing happened".
  const layoutGrid = document.createElement("div");
  layoutGrid.className = "grid grid-cols-1 gap-4 @min-[80rem]:grid-cols-2";
  layoutGrid.append(pinnedSection);

  const header = pageHeading("Assigned issues", ASSIGNED_HEADING_ID).box;
  // A header control acting on the whole view, so it carries the toolbar
  // shape rather than appendIconButton's icon-and-tooltip one — Decision 12
  // of the visual language.
  const refresh = toolbarButton({ icon: "refresh", label: "Refresh" });
  header.append(refresh);
  const filterMenu = document.createElement("that-filter-menu") as ThatFilterMenu;
  filterMenu.hidden = true;
  header.append(filterMenu);

  // The heading itself is drawn from the first frame — both .pageh blocks,
  // the prototype's lines 329 and 331. Only the refresh control waits: there
  // is nothing to refresh yet, and with no instances configured it stays
  // hidden for good.
  refresh.hidden = true;

  // ml-auto on the wrapper, not the component: the prototype's own spacer
  // (its bare `<span class="sp">`) is Today's layout to own, not something
  // that-issue-search should assume every host wants — Week mounts the same
  // component with its own placement.
  const searchWrap = document.createElement("span");
  searchWrap.className = "ml-auto";
  const search = document.createElement("that-issue-search") as ThatIssueSearch;
  // Declared here rather than read off regions: that-issue-search upgrades
  // (and reads config) the moment it connects below, which is before regions
  // exists. The same Map becomes regions.offListInfo further down — sharing
  // the reference is what lets a search-logged row skip the lookup.
  const offListInfo = new Map<string, OffListInfo | null>();
  search.config = issueSearchConfig(container, offListInfo, () => pinnedKeysOf(regions));
  searchWrap.append(search);
  header.append(searchWrap);

  // One controller for every off-list lookup this view starts, aborted on
  // teardown so a response arriving after a navigation away cannot repaint a
  // view the router has already left.
  const offListAbort = new AbortController();
  registerTeardown(() => {
    offListAbort.abort();
  });

  const results = document.createElement("div");
  // One column of cards, two stacks from the point the content column can
  // hold two without taking it out of the summary. Never three: see the
  // design's layout decision 2. The breakpoint is a container query against
  // the region in index.html, not the window, so the rail costs the grid
  // nothing — and this class is the one place it is written: showsTwoStacks
  // reads the grid's verdict.
  results.className = "grid grid-cols-1 gap-4 @min-[80rem]:grid-cols-2";
  results.append(cardHolding(loadingLine()));
  // Stacks rather than a grid of cards (CB#144): a grid row is as tall as its
  // tallest card, which left a hole beside a tall card that a short one fitted.
  const stacks: [HTMLElement, HTMLElement] = [cardStack(false), cardStack(true)];

  const assignedSection = document.createElement("section");
  assignedSection.setAttribute("aria-labelledby", ASSIGNED_HEADING_ID);
  const noMatch = document.createElement("p");
  noMatch.className = "px-1 py-3.5 text-base text-ink-muted";
  noMatch.hidden = true;
  noMatch.append("No assigned issues match the filter. ", clearButton("Clear the filter"));
  assignedSection.append(header, results, noMatch);

  container.append(stale, layoutGrid, assignedSection);
  root.append(container);

  // One listener for every table this view holds — Pinned, each instance section and the
  // off-list section all rebuild their rows in place, so a listener per table would have to be
  // re-wired on every repaint. enableRowArrowKeys reads the DOM fresh on each keypress instead.
  registerTeardown(enableRowArrowKeys(container, "that-ticket-row"));

  regions = {
    layoutGrid,
    pinnedSection,
    pinnedList,
    search,
    offListSection,
    assignedSection,
    refresh,
    results,
    stacks,
    cards: [],
    stackOf: new Map(),
    twoStacks: false,
    stale,
    pins: [],
    lastIssues: null,
    entries: [],
    offListInfo,
    offListPending: new Set(),
    offListSignal: offListAbort.signal,
    pinsCachedAt: null,
    issuesCachedAt: null,
    issuesFailed: false,
    assignedSettled: false,
    totals: new Map(),
    totalsEpoch: 0,
    estimates: [],
    estimatesEpoch: 0,
    filter: readStoredFilter(),
    filterMenu,
    filtered: null,
    noMatch,
    totalsRead: false,
  };
  const changeFilter = (choice: FilterChoice): void => {
    regions.filter = choice;
    saveFilter(choice);
    if (regions.lastIssues) renderResponse(regions, regions.lastIssues, { restack: true });
  };
  filterMenu.addEventListener(FILTER_CHOICE, (event) => {
    changeFilter((event as CustomEvent<FilterChoice>).detail);
  });
  noMatch.querySelector("button")?.addEventListener("click", () => {
    changeFilter(NO_FILTER);
    filterMenu.focusButton();
  });
  // A container query fires no event, so the results grid's own column count
  // is watched instead. A frame later: moving cards inside the callback would
  // resize the element it observes and trip ResizeObserver's loop limit.
  const breakpointWatch = new ResizeObserver(() => {
    requestAnimationFrame(() => {
      if (showsTwoStacks(results) !== regions.twoStacks) arrangeCards(regions);
    });
  });
  breakpointWatch.observe(results);
  registerTeardown(() => {
    breakpointWatch.disconnect();
  });
  refresh.addEventListener("click", () => {
    void refreshEverything(regions, { restack: true });
  });

  // "online" fires when the *network* comes back. A server that restarts while
  // the network never dropped fires nothing, so coming back to the app — the
  // tab turning visible, the window regaining focus — re-checks too (CB#71).
  // Only while stale: every refresh fans out to Jira, and an ordinary tab
  // switch must not cost that. navigator.onLine is not trustworthy either (a
  // captive portal reports "online"); in every case the fetch, not the event,
  // decides whether the stale banner clears.
  const handleOnline = (): void => {
    void refreshEverything(regions);
  };
  // Refresh stays disabled for exactly as long as refreshEverything runs, so
  // focus and visibilitychange arriving together start one refresh, not two.
  const handleReturn = (): void => {
    if (regions.stale.hidden || document.visibilityState !== "visible") return;
    if (regions.refresh.hasAttribute("disabled")) return;
    void refreshEverything(regions);
  };
  window.addEventListener("online", handleOnline);
  document.addEventListener("visibilitychange", handleReturn);
  window.addEventListener("focus", handleReturn);
  // Registered now, not after the fan-out below resolves: the router can
  // only unwire a listener it already knows about, and a navigation away
  // while refreshResults is still in flight must find this here.
  registerTeardown(() => {
    window.removeEventListener("online", handleOnline);
    document.removeEventListener("visibilitychange", handleReturn);
    window.removeEventListener("focus", handleReturn);
  });

  // Caught here rather than in the row, which knows its ticket but not where a
  // dialog should live. The host is the view root: Today re-renders its lists
  // wholesale, so a dialog nested in a row would be destroyed mid-edit.
  container.addEventListener(LOG_TIME, (event) => {
    const request = (event as CustomEvent<EntryTicket>).detail;
    openEntryDialog(root, {
      ...request,
      ...instanceColourOf(regions, request.instanceId),
    });
  });

  // Every row carries its own pin control now, in both sections, and the row
  // has already flipped its own mark by the time this runs — it knows its
  // ticket, and this knows where a pin is kept. A request that fails puts the
  // mark back rather than leaving the row claiming something the server never
  // agreed to.
  container.addEventListener(PIN, (event) => {
    void pinTicket(regions, (event as CustomEvent<EntryTicket>).detail);
  });
  container.addEventListener(UNPIN, (event) => {
    void unpinTicket(regions, (event as CustomEvent<EntryTicket>).detail);
  });

  // The listener is on document, which outlives this view. It used to retire
  // itself on the first wake-up that found the view detached, because the
  // router had no unsubscribe hook; this ticket added one, and it runs before
  // the next view mounts — so the detached wake-up cannot happen at all.
  let entriesAnnounced = false;
  const stopListening = onEntriesChanged((entries) => {
    entriesAnnounced = true;
    void refreshTotals(regions, entries);
    void refreshEstimates(regions);
  });
  registerTeardown(stopListening);

  // The rail triggers the push; this only renders what it hears. Same
  // outlives-the-view reasoning as the subscription above, and the same
  // teardown so a navigation away cannot leave it painting a detached view.
  const stopPushListening = onPushReported((responses, unanswered) => {
    showPushReport(pushReportLines(responses, unanswered));
  });
  registerTeardown(stopPushListening);

  // The rail repaints its own total/split off every tick via the same event
  // (rail.ts's paintFigures); the instance tallies need the same treatment,
  // since paintTotals otherwise only runs off an entries read and a tick is
  // neither a start, a stop nor a switch.
  // Any change of run re-applies the filter, but never synchronously: `setRunning` lands before
  // the entries announcement, so a re-apply here would read the old totals (a stop or a switch
  // keeps seconds that have not reached them yet) and the cards would move twice. A microtask
  // lets the stop's own synchronous announcement go first; a start or a run that kept no time
  // announces nothing, so the re-apply then runs by itself.
  const runKey = (): string => {
    const run = currentTimer();
    return run ? totalKey(run.instanceId, run.issueKey) : "";
  };
  let lastRun = runKey();
  const stopTimerListening = onTimerChanged(() => {
    paintInstanceTallies(regions);
    const run = runKey();
    if (run === lastRun) return;
    lastRun = run;
    entriesAnnounced = false;
    queueMicrotask(() => {
      if (!entriesAnnounced) reapplyFilter(regions);
    });
  });
  registerTeardown(stopTimerListening);

  // Independent on purpose: the Pinned card paints from the store alone and
  // must not wait on a fan-out that may be slow or failing.
  void refreshPins(regions);
  void refreshTotals(regions);
  void refreshEstimates(regions);
  await refreshResults(regions);
}

/**
 * Repaints every row's duration cell from today's logged time — the list the
 * announcement carried when it carried one, a read of its own otherwise (the
 * mount, and the fallback for an announcer whose own read failed).
 *
 * The rows are found in the DOM rather than re-rendered: a re-render would
 * throw away an open search panel's results and the assigned cards
 * mid-scroll to change one number on each row.
 *
 * A failure leaves the last known totals on screen. A row that cannot be told
 * what was logged should keep saying what it last knew rather than claim zero,
 * which is the one wrong answer that looks like a real one.
 */
async function refreshTotals(regions: Regions, fresh?: Entry[]): Promise<void> {
  const mine = ++regions.totalsEpoch;

  let entries = fresh;
  if (!entries) {
    try {
      ({ entries } = await listEntries());
    } catch {
      reapplyFilter(regions);
      return;
    }
    if (mine !== regions.totalsEpoch) return;
  }

  regions.entries = entries;
  regions.totals = new Map();
  for (const entry of entries) {
    if (!countsInTotals(entry)) continue;
    const id = totalKey(entry.instanceId, entry.issueKey);
    regions.totals.set(id, (regions.totals.get(id) ?? 0) + entry.seconds);
  }

  regions.totalsRead = true;
  paintTotals(regions);
  reapplyFilter(regions);
  renderOffListSection(regions);
}

function totalKey(instanceId: number, issueKey: string): string {
  return `${instanceId}:${issueKey}`;
}

/** Writes the totals onto whatever rows are on screen right now. */
function paintTotals(regions: Regions): void {
  for (const row of document.querySelectorAll("that-ticket-row")) {
    const instanceId = Number(row.getAttribute("instance-id") ?? "0");
    const issueKey = row.getAttribute("key") ?? "";
    row.setAttribute("seconds", String(regions.totals.get(totalKey(instanceId, issueKey)) ?? 0));
  }

  paintInstanceTallies(regions);
  paintEstimates(regions);
}

/** A failure keeps the last figures on screen, as refreshTotals does for totals. */
async function refreshEstimates(regions: Regions): Promise<void> {
  const mine = ++regions.estimatesEpoch;
  let estimates: TicketEstimate[];
  try {
    estimates = await listEstimates();
  } catch {
    return;
  }
  if (mine !== regions.estimatesEpoch) return;

  regions.estimates = estimates;
  paintEstimates(regions);
}

/** Sets each row's estimate and the time logged against it; a ticket with no figure, or no estimate, loses its bar. */
function paintEstimates(regions: Regions): void {
  for (const row of document.querySelectorAll("that-ticket-row")) {
    const figures = estimateFor(
      regions.estimates,
      Number(row.getAttribute("instance-id") ?? "0"),
      row.getAttribute("key") ?? "",
    );
    if (figures === null || figures.estimateSeconds === null) {
      row.removeAttribute("estimate");
      row.removeAttribute("logged");
      continue;
    }
    row.setAttribute("estimate", String(figures.estimateSeconds));
    row.setAttribute("logged", String(figures.inJiraSeconds + figures.notPushedSeconds));
  }
}

/**
 * What each instance's card holds, and what has gone against it today, beside
 * its name. The issue count is still the rows the card shows: the pin dedupe
 * has already moved the rest into Pinned above, and a count claiming rows it
 * is not showing would be wrong, not merely inconsistent. The time is not
 * summed from those rows any more — it comes from `regions.totals`, added up
 * over every entry whose instanceId matches this section's, the same set the
 * rail's split slices. That is what lets "3 issues · 6h 45m" carry more time
 * than its three visible rows add up to: a pinned ticket's time still counts,
 * because it is still the instance's day, even once its row moves elsewhere.
 *
 * Called from paintTotals because the totals it reads are what paintTotals
 * has just written, and from the onTimerChanged subscription at mount, which
 * is what keeps it current on a tick alone — a running timer's row can sit in
 * Pinned rather than this card, but its instance's whole day still counts
 * here, so the elapsed time is added by instance id regardless of where the
 * row is. `tally.textContent` is only written on change, the same guard
 * rail.ts's own paintFigures uses, so a tick that does not cross a minute
 * touches no DOM.
 */
function paintInstanceTallies(regions: Regions): void {
  const running = currentTimer();

  for (const tally of document.querySelectorAll<HTMLElement>("[data-instance-tally]")) {
    const section = tally.closest("section");
    if (!section) continue;

    const instanceId = instanceIdOf(section);
    if (instanceId === null) continue;

    const rows = section.querySelectorAll("that-ticket-row");

    let seconds = 0;
    for (const [key, value] of regions.totals) {
      if (instanceIdOfTotalKey(key) === instanceId) seconds += value;
    }
    if (running?.instanceId === instanceId) seconds += elapsedSeconds();

    // A middot between two facts is typography, not an icon — the one place
    // the language says a typed character stays a typed character.
    const filtered = "instanceOf" in tally.dataset;
    const total = filtered ? Number(tally.dataset["instanceOf"]) : rows.length;
    const text = `${issueCountText(rows.length, total, filtered)} · ${totalFigure(seconds)}`;
    if (tally.textContent !== text) tally.textContent = text;
  }
}

/** The instance a section's heading names, read from the id `instanceSection`
 *  built it with (`today-instance-<id>`) rather than tracked a second way. */
function instanceIdOf(section: Element): number | null {
  const match = /^today-instance-(\d+)$/.exec(section.getAttribute("aria-labelledby") ?? "");

  return match ? Number(match[1]) : null;
}

function instanceIdOfTotalKey(key: string): number {
  return Number(key.slice(0, key.indexOf(":")));
}

function currentPins(regions: Regions): Pin[] {
  return regions.pins;
}

async function refreshPins(regions: Regions, options?: { refresh?: boolean }): Promise<void> {
  try {
    const { value: pins, cachedAt } = await listPins(options);
    regions.pins = pins;
    regions.pinsCachedAt = cachedAt;
    renderPinnedList(regions, regions.pins);
  } catch (error) {
    regions.pins = [];
    regions.pinsCachedAt = null;
    regions.pinnedList.replaceChildren(alertFor("error", messageOf(error)));
  }

  renderCombinedStale(regions);

  // The assigned cards may already be on screen from a fetch that finished
  // first; re-render them from the cached response so the dedupe reflects the
  // pins that just arrived, without asking the server again.
  if (regions.lastIssues) {
    renderResponse(regions, regions.lastIssues);
  } else {
    // renderResponse would otherwise be the thing that repaints this, but
    // there is no cached response yet to call it with — a newly-pinned issue
    // still has to leave the off-list section the moment the pin lands.
    renderOffListSection(regions);
  }

  // Every path through this function just changed what regions.pins answers
  // — a successful pin, an unpin, a plain Refresh discovering a change made
  // elsewhere, or even a failed read resetting it to none. The search panel's
  // own icon control reads pins live (issueSearchConfig's pinnedKeys getter),
  // but nothing re-invokes it until something rebuilds the row it is drawn
  // in. This is that rebuild — the design's "legible before the press" needs
  // it from every path here, not only the two that dispatch PIN/UNPIN, and
  // ThatIssueSearch.repaint is a no-op unless a result is actually on screen.
  regions.search.repaint();
}

function renderPinnedList(regions: Regions, pins: Pin[]): void {
  if (pins.length === 0) {
    const empty = document.createElement("p");
    empty.className = "text-sm text-ink-muted";
    empty.textContent = "Nothing pinned.";
    regions.pinnedList.replaceChildren(cardHolding(empty));

    return;
  }

  const table = document.createElement("that-table") as ThatTable;
  table.setAttribute("sort-id", "pinned");
  for (const pin of pins) {
    table.body.append(pinnedRow(pin));
  }
  regions.pinnedList.replaceChildren(table);

  // No alignKeyColumn here. Pinned is a cross-instance table whose key cell
  // carries a dot the per-instance cells do not, and the design has it
  // deliberately not aligned to them — so it neither takes the shared column
  // nor widens it. It keeps the 76px floor and its own content's width.
  //
  // Rows are built without a total and given one here, from what was last read.
  // Rendering is not the only thing that reaches this list — a pin, an unpin
  // and a Refresh all rebuild it — and every one of them would otherwise put
  // 0:00 back on a ticket with time against it.
  paintTotals(regions);
}

function pinnedRow(pin: Pin): HTMLElement {
  const row = document.createElement("that-ticket-row");
  row.setAttribute("key", pin.key);
  row.setAttribute("summary", pin.summary);
  row.setAttribute("status", pin.status);
  row.setAttribute("url", pin.url);
  // The duration cell needs both: the id to log against, the name to head the
  // dialog. A pinned row draws a dot instead of a name, so the name is carried
  // here rather than read back off the row.
  row.setAttribute("instance-id", String(pin.instanceId));
  row.setAttribute("instance-name", pin.instanceName);
  // A dot, not a name: a pinned row is one the user already recognises, so its
  // hue alone carries identity — see the restyle decision recorded in
  // docs/superpowers/specs/2026-08-20-pinned-issues-design.md's "The row"
  // section. It sits inside the key cell, which is where Pinned differs from a
  // per-instance card: this table is cross-instance and its heading cannot say
  // which Jira a row came from.
  if (pin.instanceColourSlot !== undefined) {
    row.setAttribute("instance-colour-slot", String(pin.instanceColourSlot));
  }
  if (pin.instanceColourHue !== undefined) {
    row.setAttribute("instance-colour-hue", String(pin.instanceColourHue));
  }
  // What makes the row's own control read as unpin rather than pin, and the
  // whole reason the mark can be trusted: it is set from what the server
  // answered, never from what the control was last clicked to.
  row.setAttribute("pinned", "");

  // A failed refresh must never blank a row: summary and status above stay
  // exactly as they were cached, and this is the only thing that changes.
  if (pin.error) {
    row.setAttribute("error", pin.error.message);
  }

  return row;
}

/**
 * The day's entries whose issue is neither assigned nor pinned — the set
 * decision 2 of the design puts in the right half, beside Pinned. Computed
 * fresh from regions.entries each call rather than cached, because any of
 * three independent reads (entries, the assigned response, pins) can be what
 * moves an issue in or out of it.
 *
 * `Entry` itself carries no summary, status or url — the entries table logs
 * time against an issue, not a cache of it — so those three come from
 * regions.offListInfo instead; see renderOffListSection and fetchOffListInfo.
 */
function offListIssues(regions: Regions): OffListIssue[] {
  const assignedKeys = new Set<string>();
  for (const group of regions.lastIssues?.instances ?? []) {
    for (const issue of group.issues) {
      assignedKeys.add(totalKey(group.id, issue.key));
    }
  }
  const pinnedKeys = pinnedKeysOf(regions);

  return offListIssuesFrom(regions.entries, (entry) => {
    const id = totalKey(entry.instanceId, entry.issueKey);
    return assignedKeys.has(id) || pinnedKeys.has(id);
  });
}

/**
 * Redraws "Logged today, not on your list" from regions.entries/lastIssues/
 * pins, and attaches or detaches it from layoutGrid to match — the mechanism
 * behind decision 2's "nothing at all" empty state. Always appended after
 * pinnedSection, which is layoutGrid's one permanent child, so the section
 * lands in the grid's second (right-hand) cell whenever it shows anything.
 *
 * Kicks off one lookup per issue this call finds neither resolved nor already
 * in flight, before building a single row — separated into its own pass so
 * that two issues newly appearing in the same call both get marked pending
 * before either's request actually starts, rather than racing each other
 * through renderOffListSection's own later, unrelated calls.
 *
 * Does nothing until regions.assignedSettled — see that field's comment. An
 * early call (from refreshPins or refreshTotals, both concurrent with the
 * assigned fan-out at mount) would judge every entry against an empty
 * assignedKeys, mislabelling real assigned work "not on your list" and
 * costing it a summary lookup, for however long the fan-out takes.
 */
function renderOffListSection(regions: Regions): void {
  if (!regions.assignedSettled) {
    regions.offListSection.remove();

    return;
  }

  const issues = offListIssues(regions);

  if (issues.length === 0) {
    regions.offListSection.remove();

    return;
  }

  for (const issue of issues) {
    const id = totalKey(issue.instanceId, issue.issueKey);
    if (regions.offListInfo.has(id) || regions.offListPending.has(id)) continue;

    regions.offListPending.add(id);
    void fetchOffListInfo(regions, issue, id);
  }

  const table = document.createElement("that-table") as ThatTable;
  table.setAttribute("sort-id", "off-list");
  for (const issue of issues) {
    const id = totalKey(issue.instanceId, issue.issueKey);
    table.body.append(
      offListRow(issue, regions.offListInfo.get(id), regions.offListPending.has(id)),
    );
  }
  regions.offListSection.replaceChildren(
    pageHeading("Logged today, not on your list", OFFLIST_HEADING_ID).box,
    table,
  );

  if (!regions.offListSection.isConnected) {
    regions.layoutGrid.append(regions.offListSection);
  }

  // Same reasoning as renderPinnedList's own trailing call: the rows above
  // are built with no seconds of their own, and this is what fills them in
  // from what is already known.
  paintTotals(regions);
}

/**
 * The one request an off-list row can cost — see the design's "Where the
 * off-list row's summary comes from" subsection. `q=<key>` is a key-shaped
 * query, which the server already resolves as an exact lookup rather than a
 * text search (internal/server/issue_search.go), so this asks for exactly
 * the one issue rather than searching for it.
 *
 * A miss (the instance gone, the issue deleted, whatever `.find` cannot
 * match) settles as `null` rather than being left unresolved — the point is
 * to stop asking, not to keep retrying an issue that will never answer.
 */
async function fetchOffListInfo(regions: Regions, issue: OffListIssue, id: string): Promise<void> {
  let resolved: OffListInfo | null;
  try {
    const hit = await lookUpIssue(issue.instanceId, issue.issueKey, regions.offListSignal);
    resolved = hit ? { summary: hit.summary, status: hit.status, url: hit.url } : null;
  } catch (error) {
    // Teardown, not a failure to report — the view this would repaint is
    // already gone, and regions.offListPending is about to go with it.
    if (error instanceof DOMException && error.name === "AbortError") return;
    resolved = null;
  }

  regions.offListInfo.set(id, resolved);
  regions.offListPending.delete(id);
  renderOffListSection(regions);
}

/**
 * `info` filled in once resolved; `pending` true while the lookup that will
 * fill it is still in flight. A pending row still names its key and still
 * carries its controls — only Summary says "Loading…", so it never reads as
 * an issue that simply has no summary (a settled, resolved-to-nothing row
 * looks exactly like that instead, which is the correct terminal state).
 */
function offListRow(
  issue: OffListIssue,
  info: OffListInfo | null | undefined,
  pending: boolean,
): HTMLElement {
  const row = document.createElement("that-ticket-row");
  row.setAttribute("key", issue.issueKey);
  row.setAttribute("instance-id", String(issue.instanceId));
  row.setAttribute("instance-name", issue.instanceName);
  // Cross-instance, like Pinned: this section can hold issues from any
  // instance, so its key cell carries the same dot Pinned's does — see
  // that-ticket-row's keyContent.
  row.setAttribute("instance-colour-slot", String(issue.instanceColourSlot));
  if (issue.instanceColourHue !== undefined) {
    row.setAttribute("instance-colour-hue", String(issue.instanceColourHue));
  }

  if (info) {
    row.setAttribute("summary", info.summary);
    row.setAttribute("status", info.status);
    row.setAttribute("url", info.url);
  } else if (pending) {
    row.setAttribute("summary", "Loading…");
  }

  return row;
}

/**
 * The instance's colour slot (#28) and chosen hue (#33), which the entries
 * dialog's dot keys its hue off. A row cannot answer this: the row knows only its own instance's
 * id and name. The assigned response carries it on each group — the same slot
 * instanceSection paints its card heading from — and a pinned ticket whose
 * instance has no assigned issues left still carries one on its pin. Both come
 * from the same source, so a group's slot is never paired with a pin's hue.
 *
 * undefined rather than a guess when neither knows: the dialog draws no dot at
 * all for that, which is honest, where a fallback of 0 would paint the first
 * instance's colour on some other instance's ticket.
 */
function instanceColourOf(
  regions: Regions,
  instanceId: number,
): { instanceColourSlot?: number; instanceColourHue?: number } {
  const group = regions.lastIssues?.instances.find((candidate) => candidate.id === instanceId);
  if (group?.colourSlot !== undefined) {
    return { instanceColourSlot: group.colourSlot, instanceColourHue: group.colourHue };
  }
  const pin = regions.pins.find((candidate) => candidate.instanceId === instanceId);

  return { instanceColourSlot: pin?.instanceColourSlot, instanceColourHue: pin?.instanceColourHue };
}

/**
 * The ticket a row's own pin control holds focus for, read before a pin or
 * unpin repaints anything — the control's own id is rebuilt fresh on every
 * repaint (pinTriggerSequence), so identity has to travel as the ticket
 * instead. `null` whenever focus is on anything else, which is what keeps
 * this from ever redirecting a press that landed somewhere unrelated.
 */
function focusedPinTicket(): { instanceId: number; key: string } | null {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || !active.id.startsWith("that-pin-")) return null;

  const row = active.closest("that-ticket-row");
  if (!row) return null;

  return {
    instanceId: Number(row.getAttribute("instance-id") ?? "0"),
    key: row.getAttribute("key") ?? "",
  };
}

/**
 * Pinning or unpinning moves a ticket's row between the Pinned table, an
 * instance card and the off-list table — renderPinnedList, renderResponse and
 * renderOffListSection all rebuild their rows from scratch rather than reuse
 * them (unlike settings-dialog.ts's reconcileList), so the pin control the keyboard
 * was just on is a different element by the time any of them return, and the
 * browser drops focus to <body>. This finds wherever the ticket's row landed
 * and puts focus back on its own pin control — a no-op once focus is
 * anywhere real, so it never steals a press that moved on in the meantime.
 */
function restorePinFocus(target: { instanceId: number; key: string } | null): void {
  if (!target || document.activeElement !== document.body) return;

  const selector =
    `that-ticket-row[instance-id="${CSS.escape(String(target.instanceId))}"]` +
    `[key="${CSS.escape(target.key)}"]`;
  const row = document.querySelector(selector);
  row?.querySelector<HTMLElement>('button[id^="that-pin-"]')?.focus();
}

/** Pins the ticket a row's own control just marked as pinned. */
async function pinTicket(regions: Regions, ticket: EntryTicket): Promise<void> {
  const toRestore = focusedPinTicket();
  try {
    await createPin(ticket.instanceId, ticket.issueKey);
  } catch (error) {
    undoOptimisticMark(regions, error);
    restorePinFocus(toRestore);

    return;
  }

  await refreshPins(regions);
  restorePinFocus(toRestore);
}

/**
 * Unpinning destroys nothing worth confirming: time_entries rows are keyed by
 * (instance_id, issue_key) with no foreign key to pinned_issues, unlike CB#29's
 * instance removal whose cascade does. So there is no confirmation dialog —
 * the row marks itself the moment it is pressed, and this puts the mark back
 * if the request does not land.
 */
async function unpinTicket(regions: Regions, ticket: EntryTicket): Promise<void> {
  const toRestore = focusedPinTicket();
  const pin = currentPins(regions).find(
    (candidate) => candidate.instanceId === ticket.instanceId && candidate.key === ticket.issueKey,
  );
  // The row is showing a pin this view has no id for, which means the pins it
  // is drawn from have already moved on. Re-rendering from them is both the
  // repair and the whole of it.
  if (!pin) {
    renderPinnedList(regions, regions.pins);
    restorePinFocus(toRestore);

    return;
  }

  try {
    await deletePin(pin.id);
  } catch (error) {
    undoOptimisticMark(regions, error);
    restorePinFocus(toRestore);

    return;
  }

  await refreshPins(regions);
  restorePinFocus(toRestore);
}

/**
 * Redraws both lists from what the server last said, so a row whose pin
 * control flipped optimistically stops claiming a change that never happened,
 * then names the failure in a toast, which no redraw can wipe.
 */
function undoOptimisticMark(regions: Regions, error: unknown): void {
  renderPinnedList(regions, regions.pins);
  if (regions.lastIssues) {
    renderResponse(regions, regions.lastIssues);
  } else {
    // Same reasoning as refreshPins' own branch: renderResponse would
    // otherwise be what redraws this, but a pin control can be pressed
    // before the assigned response has ever arrived.
    renderOffListSection(regions);
  }

  toast("error", messageOf(error));
}

/** The pinned (instanceId, key) pairs, keyed the same way offListIssues'
 *  dedupe reads them — so a pinned issue's entries stop counting as off-list
 *  the moment the pin lands. */
function pinnedKeysOf(regions: Regions): Set<string> {
  return new Set(currentPins(regions).map((pin) => `${pin.instanceId}:${pin.key}`));
}

/** Disabling and re-enabling regions.refresh is refreshEverything's job, not
 *  this function's: the initial mount calls this alone, while the button is
 *  still hidden, and the shared Refresh must stay disabled until the pins
 *  call settles too. */
async function refreshResults(regions: Regions, options?: { restack?: boolean }): Promise<void> {
  try {
    // The cards already on screen stay put while this is in flight: a list that
    // blinks out and back is indistinguishable from one that broke.
    const { value: response, cachedAt } = await listIssues();
    regions.lastIssues = response;
    regions.issuesCachedAt = cachedAt;
    regions.assignedSettled = true;
    // Refresh is one of the two moments the cards are placed afresh (CB#144) —
    // Today opening is the other, with a fresh regions. Here, once the issues
    // are in hand rather than at the press: the pins answer may land first,
    // and its redraw from the old issues must not be what places the cards.
    if (options?.restack) regions.stackOf = new Map();
    regions.issuesFailed = false;
    renderResponse(regions, response);
  } catch (error) {
    regions.assignedSettled = true;
    regions.refresh.hidden = false;
    regions.issuesCachedAt = null;
    regions.issuesFailed = true;
    hideFilter(regions);
    regions.results.replaceChildren(alertFor("error", messageOf(error)));
    // renderResponse is what would otherwise unblock this — see its own
    // trailing call — but a failed read never reaches it. The off-list
    // section still has to judge — against pinned keys alone when nothing
    // has arrived yet, otherwise against the last response, since this
    // failure does not clear regions.lastIssues — per the ruling: logged
    // work must never stay hidden behind a fetch that never comes back.
    renderOffListSection(regions);
  }

  renderCombinedStale(regions);
}

/**
 * The one warning both lists share (Ruling 11: the design spec's acceptance
 * line names a single "the warning" above both, not one per list — and the
 * two would fail together in practice anyway, since they hit the same
 * server). Visible when either list is stale, naming the older of the two
 * moments — never a shorter outage than the data on screen has actually
 * been sitting for.
 *
 * `cachedAt` is set exactly when the worker served that response from cache
 * (task 6's `Cached<T>`) — that is the whole freshness signal, not
 * `navigator.onLine`. Both fields settling to `null` (a live fetch for each)
 * is what lets this clear itself with no manual reload.
 */
function renderCombinedStale(regions: Regions): void {
  const moments = [regions.pinsCachedAt, regions.issuesCachedAt].filter(
    (moment): moment is Date => moment !== null,
  );

  if (moments.length === 0) {
    regions.stale.replaceChildren();
    regions.stale.hidden = true;
    return;
  }

  const oldest = moments.reduce((older, moment) =>
    moment.getTime() < older.getTime() ? moment : older,
  );
  regions.stale.replaceChildren(
    alertFor(
      "warning",
      `Showing what was here at ${clockTime(oldest)} — no connection to the server.`,
    ),
  );
  regions.stale.hidden = false;
}

async function refreshEverything(regions: Regions, options?: { restack?: boolean }): Promise<void> {
  regions.refresh.setAttribute("disabled", "");
  try {
    // Settled rather than all: a failing pins refresh must not stop the assigned
    // cards updating, and each already renders its own failure.
    await Promise.allSettled([
      refreshResults(regions, options),
      refreshPins(regions, { refresh: true }),
    ]);
    void refreshEstimates(regions);
  } finally {
    regions.refresh.removeAttribute("disabled");
  }
}

function renderResponse(
  regions: Regions,
  response: IssuesResponse,
  options?: { restack?: boolean },
): void {
  if (regions.issuesFailed) {
    hideFilter(regions);
    renderOffListSection(regions);

    return;
  }
  if (response.instances.length === 0) {
    hideFilter(regions);
    // No instances means no pins either — the cascade took them with the last
    // instance — so the whole left/right layout would be two controls with
    // nothing to do. Removing layoutGrid takes offListSection with it, since
    // it is layoutGrid's child whenever it is showing anything at all.
    regions.layoutGrid.remove();
    regions.refresh.hidden = true;
    regions.results.replaceChildren(cardHolding(noInstances()));

    return;
  }

  if (!regions.layoutGrid.isConnected) {
    regions.assignedSection.before(regions.layoutGrid);
  }

  regions.refresh.hidden = false;
  const filterInstanceList = filterInstances(regions, response);
  const result = applyFilter(filterInstanceList, effectiveFilter(regions));
  regions.cards = response.instances.map((group) => ({
    id: group.id,
    element: instanceSection(group, regions.pins, result.cards.get(group.id), result.active > 0),
  }));
  const [left, right] = regions.stacks;
  left.replaceChildren(...regions.cards.map((card) => card.element));
  right.replaceChildren();
  regions.results.replaceChildren(left, right);

  // The results grid, not the whole view: one shared key column across the
  // instance cards in both stacks, which is what makes them agree with each
  // other. After insertion, not before — an element outside the document has
  // no layout, so every key in it would measure zero. And before the cards
  // are measured for their stacks, since the key column's width moves where a
  // summary wraps.
  alignKeyColumn(regions.results);
  arrangeCards(regions, options?.restack);
  paintFilter(regions, filterInstanceList, result);

  paintTotals(regions);
  renderOffListSection(regions);
}

/** The pin dedupe: what an instance's card may show, after Pinned has taken its tickets. */
function unpinnedIssues(group: InstanceIssues, pins: Pin[]): Issue[] {
  const pinnedKeys = new Set(pins.map((pin) => totalKey(pin.instanceId, pin.key)));

  return group.issues.filter((issue) => !pinnedKeys.has(totalKey(group.id, issue.key)));
}

function filterInstances(regions: Regions, response: IssuesResponse): FilterInstance[] {
  return response.instances.map((group) => ({
    id: group.id,
    name: group.name,
    failed: group.error !== null,
    rows: unpinnedIssues(group, regions.pins).map((issue) => ({
      key: issue.key,
      status: issue.status,
      loggedToday: isLoggedToday(
        regions.totals.get(totalKey(group.id, issue.key)),
        isRunningTicket(group.id, issue.key),
      ),
    })),
  }));
}

/** A stored "Logged today" is not applied until the entries have been read once. */
function effectiveFilter(regions: Regions): FilterChoice {
  return { ...regions.filter, loggedToday: regions.filter.loggedToday && regions.totalsRead };
}

function hideFilter(regions: Regions): void {
  regions.filterMenu.hidden = true;
  regions.noMatch.hidden = true;
}

function paintFilter(regions: Regions, instances: FilterInstance[], result: FilterResult): void {
  const effective = effectiveFilter(regions);
  regions.filtered = result;
  regions.filterMenu.hidden = false;
  regions.filterMenu.model = {
    options: filterOptions(instances),
    counts: countChoices(instances, effective),
    choice: regions.filter,
    active: result.active,
    shown: result.shown,
    total: result.total,
    loggedKnown: regions.totalsRead,
  };
  regions.noMatch.hidden = !(result.active > 0 && result.shown === 0);
}

/**
 * Applies the filter again after the entries or the run changed what a row is. Only a change in
 * which cards show restacks them; a change in rows alone rebuilds the cards in place; a change in
 * counts alone repaints the menu.
 */
function reapplyFilter(regions: Regions): void {
  const response = regions.lastIssues;
  if (!response || regions.issuesFailed) return;

  const instances = filterInstances(regions, response);
  const next = applyFilter(instances, effectiveFilter(regions));
  const redraw = diffFilter(regions.filtered, next);
  if (redraw === "counts") {
    paintFilter(regions, instances, next);

    return;
  }
  // ponytail: a row change rebuilds every card, not only the one whose rows changed, and that
  // costs focus inside an assigned card; a per-card rebuild is the way out if that ever bites.
  renderResponse(regions, response, { restack: redraw === "cards" });
}

/**
 * Puts the instance cards into their stacks: one column in instance order below the breakpoint;
 * above it, each card in its remembered stack and every other card in the shorter one (CB#144).
 * Every card goes into the left stack first — that is the one column, and it is where a card is
 * measured at a column's width before it is placed.
 */
function arrangeCards(regions: Regions, restart = false): void {
  const [left, right] = regions.stacks;
  if (!left.isConnected) return;

  regions.twoStacks = showsTwoStacks(regions.results);
  moveIntoStack(
    left,
    regions.cards.map((card) => card.element),
  );
  // Before the one-column return: a restart at one column must still empty the memory, or a
  // later widening would reuse the old stacks.
  if (restart) regions.stackOf = new Map();
  if (!regions.twoStacks) return;

  const gap = Number.parseFloat(getComputedStyle(left).rowGap) || 0;
  const args = placementArgs(
    regions.cards.map((card) => ({
      id: card.id,
      height: card.element.offsetHeight + gap,
      hidden: card.element.hidden,
    })),
    regions.stackOf,
  );
  regions.stackOf = placeInStacks(args.cards, args.remembered);
  moveIntoStack(
    right,
    regions.cards
      .filter((card) => regions.stackOf.get(card.id) === "right")
      .map((card) => card.element),
  );
}

/**
 * One instance: its name and hue above, its issues in a card below. The
 * heading is a sibling of the card rather than something inside it — the
 * prototype's .grouph, line 335 — which is what lets the card be nothing but
 * the table every other card has to line up with.
 */
function instanceSection(
  group: InstanceIssues,
  pins: Pin[],
  filter: CardFilter | undefined,
  filtering: boolean,
): HTMLElement {
  const section = document.createElement("section");
  section.hidden = filter ? !filter.visible : false;
  const headingId = `today-instance-${String(group.id)}`;
  section.setAttribute("aria-labelledby", headingId);

  const heading = instanceHeading(group.name, group.colourSlot, group.colourHue, headingId);
  section.append(heading);

  if (group.error) {
    section.append(cardHolding(alertFor("error", group.error.message)));

    return section;
  }

  const unpinned = unpinnedIssues(group, pins);
  const shown = new Set(filter?.shownKeys ?? unpinned.map((issue) => issue.key));
  const visible = unpinned.filter((issue) => shown.has(issue.key));

  if (unpinned.length === 0) {
    const empty = document.createElement("p");
    empty.className = "text-sm text-ink-muted";
    // These are two different truths: an instance with nothing assigned, and
    // one whose only assigned issues are all pinned above and so filtered out
    // of this list. Saying "assigned" for the latter would be false, not terse.
    empty.textContent =
      group.issues.length === 0 ? "No issues assigned." : "All assigned issues are pinned above.";
    section.append(cardHolding(empty));

    return section;
  }

  // Filled by paintTotals, which is the only thing that knows what was logged
  // today. Added only where there are rows to count: "0 issues" beside a card
  // that already says why it is empty is a second answer to a settled question.
  const tally = document.createElement("span");
  tally.dataset["instanceTally"] = "";
  tally.className = "ml-auto font-normal tracking-normal normal-case opacity-75";
  if (filtering) tally.dataset["instanceOf"] = String(unpinned.length);
  heading.append(tally);

  const table = document.createElement("that-table") as ThatTable;
  table.setAttribute("sort-id", `instance-${String(group.id)}`);
  for (const issue of visible) {
    const row = document.createElement("that-ticket-row");
    row.setAttribute("key", issue.key);
    row.setAttribute("summary", issue.summary);
    row.setAttribute("status", issue.status);
    row.setAttribute("url", issue.url);
    row.setAttribute("instance-id", String(group.id));
    row.setAttribute("instance-name", group.name);
    if (group.colourSlot !== undefined) {
      row.setAttribute("details-colour-slot", String(group.colourSlot));
    }
    if (group.colourHue !== undefined) {
      row.setAttribute("details-colour-hue", String(group.colourHue));
    }
    table.body.append(row);
  }
  section.append(table);

  return section;
}

/** The instance's dot and name over its card — the prototype's .grouph. No dot
 *  without a slot: a body cached before #28 has none, and a guess would paint
 *  another instance's hue. */
function instanceHeading(
  name: string,
  colourSlot: number | undefined,
  colourHue: number | undefined,
  headingId: string,
): HTMLElement {
  const head = document.createElement("div");
  head.className =
    "text-ink-muted mx-0.5 mb-1.5 flex items-center gap-[9px] text-xs font-bold " +
    "tracking-[0.16em] uppercase";

  // The heading names the instance and nothing else: the dot beside it repeats
  // that name for a reader who cannot see the hue, and a tally that changes
  // through the day has no business in the name of a section.
  const title = document.createElement("h3");
  title.id = headingId;
  title.textContent = name;

  head.append(title);
  if (colourSlot !== undefined) {
    const dot = document.createElement("span");
    paintInstanceDot(dot, colourSlot, colourHue, name);
    head.prepend(dot);
  }

  return head;
}

function loadingLine(): HTMLElement {
  const line = document.createElement("p");
  line.className = "text-sm text-ink-muted";
  line.textContent = "Loading…";

  return line;
}

function noInstances(): HTMLElement {
  const wrapper = document.createElement("div");

  const paragraph = document.createElement("p");
  paragraph.className = "text-ink-muted";
  paragraph.textContent = "No Jira instances yet. Add one to see your assigned issues.";

  const open = document.createElement("button");
  open.type = "button";
  open.className = "text-primary mt-4 inline-block cursor-pointer font-bold hover:underline";
  open.textContent = "Open Settings";
  open.addEventListener("click", () => {
    void openSettings();
  });

  wrapper.append(paragraph, open);

  return wrapper;
}

/** The raised surface a message sits on where a table would otherwise be. */
function cardHolding(node: Node): HTMLElement {
  const card = document.createElement("that-card");
  card.append(node);

  return card;
}

/** One of the two columns the instance cards stack in. The right one hides while empty, so one
 *  column leaves no gap; the left one never does, or a lone right-stack card would auto-place into
 *  column 1 and jump left. */
function cardStack(hiddenWhenEmpty: boolean): HTMLElement {
  const stack = document.createElement("div");
  stack.className = `flex min-w-0 flex-col gap-4${hiddenWhenEmpty ? " empty:hidden" : ""}`;

  return stack;
}
