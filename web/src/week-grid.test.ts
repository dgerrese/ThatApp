import { test } from "node:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";

import type { EntryTicket } from "./components/that-entry-dialog.ts";
import type { TicketEstimate, WeekCell, WeekDay, WeekRollup, WeekRow } from "./types.ts";
import { failuresIn, noFailures, ticketKey, weekGrid, weekendHasTime } from "./week-grid.ts";

// The renderer builds through the global `document`, which node lacks. node --test
// runs every file in its own process, so this global reaches no other suite.
// HTMLAnchorElement too (CB#143): week-grid.ts's own keyTooltip tells a link
// from a plain span with `instanceof HTMLAnchorElement`, and that check is
// only meaningful against the same window `document` came from — a class
// from a different realm never matches, in happy-dom same as a real browser.
const dom = new Window();
Object.assign(globalThis, { document: dom.document, HTMLAnchorElement: dom.HTMLAnchorElement });

const DAYS = [
  "2026-09-07",
  "2026-09-08",
  "2026-09-09",
  "2026-09-10",
  "2026-09-11",
  "2026-09-12",
  "2026-09-13",
];

const EMPTY_CELL: WeekCell = { seconds: 0, pushState: null };

function row(overrides: Partial<WeekRow> & { byDay?: Record<number, WeekCell> } = {}): WeekRow {
  const { byDay = {}, ...rest } = overrides;
  const cells = DAYS.map((_, index) => byDay[index] ?? EMPTY_CELL);

  return {
    instanceId: 1,
    instanceName: "Acme",
    instancePosition: 0,
    instanceColourSlot: 0,
    issueKey: "ABC-1",
    url: "https://acme.atlassian.net/browse/ABC-1",
    summary: "",
    cells,
    seconds: cells.reduce((sum, cell) => sum + cell.seconds, 0),
    ...rest,
  };
}

function rollup(rows: WeekRow[], byDay: Record<number, Partial<WeekDay>> = {}): WeekRollup {
  const days = DAYS.map((day, index): WeekDay => {
    const seconds = rows.reduce((sum, r) => sum + (r.cells[index]?.seconds ?? 0), 0);

    return { day, seconds, pushState: seconds > 0 ? "pushed" : null, ...byDay[index] };
  });

  return {
    start: "2026-09-07",
    end: "2026-09-13",
    prevStart: "2026-08-31",
    nextStart: "2026-09-14",
    weekNumber: 37,
    days,
    rows,
    seconds: rows.reduce((sum, r) => sum + r.seconds, 0),
  };
}

function noop(): void {}

/** The day cell's button for one row and day — tds only, since the key cell is a th. */
function cellButton(grid: HTMLElement, rowIndex: number, dayIndex: number): HTMLButtonElement {
  const rows = grid.querySelectorAll("tbody tr");
  const cells = rows[rowIndex]?.querySelectorAll("td");
  const button = cells?.[dayIndex]?.querySelector("button");
  assert.ok(button, `no cell button at row ${String(rowIndex)}, day ${String(dayIndex)}`);

  return button;
}

function summaryOf(grid: HTMLElement, rowIndex: number): HTMLElement {
  const tr = grid.querySelectorAll("tbody tr")[rowIndex];
  const line = tr?.querySelector<HTMLElement>('th span[id^="that-week-summary-"]');
  assert.ok(line, `no summary line at row ${String(rowIndex)}`);

  return line;
}

function footCells(grid: HTMLElement): HTMLTableCellElement[] {
  return [...grid.querySelectorAll<HTMLTableCellElement>("tfoot td")];
}

test("an empty week draws the message and a way to Today, not a table", () => {
  const grid = weekGrid(rollup([]), noFailures(), noop);

  assert.equal(grid.querySelector("table") === null, true, "empty week drew a table");
  assert.equal(grid.querySelector("p")?.textContent, "Nothing logged this week.");
  const link = grid.querySelector("a");
  assert.equal(link?.getAttribute("href"), "/today");
  assert.equal(link?.hasAttribute("data-route"), true);
});

test("the header names every column by weekday and date", () => {
  const grid = weekGrid(rollup([row()]), noFailures(), noop);
  const headings = [...grid.querySelectorAll("thead th")].map((th) => th.textContent);

  assert.deepEqual(headings, [
    "Ticket",
    "Mon 7",
    "Tue 8",
    "Wed 9",
    "Thu 10",
    "Fri 11",
    "Sat 12",
    "Sun 13",
    "Total",
  ]);
});

test("each push state draws its own marker, and pushed draws none", async (t) => {
  const cases: { state: WeekCell["pushState"]; marker: string | null; words: string }[] = [
    { state: "unpushed", marker: "text-pending", words: "not pushed" },
    { state: "dirty", marker: "text-dirty", words: "edited since it was pushed" },
    { state: "pushed", marker: null, words: "pushed" },
  ];

  for (const { state, marker, words } of cases) {
    await t.test(String(state), () => {
      const grid = weekGrid(
        rollup([row({ byDay: { 0: { seconds: 3600, pushState: state } } })]),
        noFailures(),
        noop,
      );
      const button = cellButton(grid, 0, 0);
      const mark = button.querySelector("span[aria-hidden='true']");

      if (marker === null) {
        assert.equal(mark === null, true, "pushed cell drew a marker");
      } else {
        assert.ok(mark?.classList.contains(marker), `marker lacks ${marker}`);
        assert.ok(mark?.classList.contains("size-[7px]"), `${String(state)} marker is not 7px`);
      }
      assert.equal(
        button.getAttribute("aria-label"),
        `ABC-1, Mon 7, 1h 00m, ${words}, click to edit`,
      );
    });
  }
});

test("a day total's mark is a tab stop named for its state, with the app's tooltip saying the same", () => {
  const unpushedMonday = (): WeekRollup =>
    rollup([row({ byDay: { 0: { seconds: 3600, pushState: "unpushed" } } })], {
      0: { pushState: "unpushed" },
    });
  const monday = footCells(weekGrid(unpushedMonday(), noFailures(), noop))[0];
  const mark = monday?.querySelector<HTMLElement>("[role='img']");

  assert.equal(mark?.getAttribute("aria-label"), "not pushed");
  assert.equal(mark?.tabIndex, 0);
  assert.equal(mark?.hasAttribute("title"), false, "the mark still carries a native title");
  assert.ok(mark?.classList.contains("size-[7px]"), "day total's marker is not 7px");
  assert.equal(monday?.querySelector(".sr-only"), null, "the sr-only words would be heard twice");

  const tooltip = monday?.querySelector("that-tooltip");
  assert.ok(mark?.id, "the mark has no id for its tooltip to find");
  assert.equal(tooltip?.getAttribute("for"), mark?.id);
  assert.equal(tooltip?.textContent, "not pushed");

  // Week navigation rebuilds the grid: a second mount must not reuse the id.
  const again = footCells(weekGrid(unpushedMonday(), noFailures(), noop))[0]?.querySelector(
    "[role='img']",
  );
  assert.notEqual(again?.id, mark?.id);
});

test("a failed push marks its own cell and day, outranking the rollup's state", () => {
  const failures = failuresIn([
    {
      day: "2026-09-08",
      results: [
        { entryId: 1, issueKey: "ABC-1", instanceId: 1, status: "failed" },
        { entryId: 2, issueKey: "ABC-2", instanceId: 1, status: "pushed" },
      ],
    },
  ]);
  const unpushed: WeekCell = { seconds: 1800, pushState: "unpushed" };
  const grid = weekGrid(
    rollup([row({ byDay: { 1: unpushed } }), row({ issueKey: "ABC-2", byDay: { 1: unpushed } })], {
      1: { pushState: "unpushed" },
    }),
    failures,
    noop,
  );

  const failed = cellButton(grid, 0, 1);
  assert.ok(
    failed.querySelector("span[aria-hidden='true']")?.classList.contains("text-failed"),
    "failed cell lacks its failed marker",
  );
  assert.match(failed.getAttribute("aria-label") ?? "", /push failed/);

  const pushed = cellButton(grid, 1, 1);
  assert.ok(
    pushed.querySelector("span[aria-hidden='true']")?.classList.contains("text-pending"),
    "unfailed cell lacks its unpushed marker",
  );

  const tuesday = footCells(grid)[1];
  assert.equal(tuesday?.querySelector("[role='img']")?.getAttribute("aria-label"), "push failed");
  assert.equal(tuesday?.querySelector("that-tooltip")?.textContent, "push failed");
});

test("rows, days and the week are totalled, and a zero total is an em dash", () => {
  const grid = weekGrid(
    rollup([
      row({
        byDay: {
          0: { seconds: 3600, pushState: "pushed" },
          1: { seconds: 1800, pushState: "pushed" },
        },
      }),
      row({ issueKey: "ABC-2" }),
    ]),
    noFailures(),
    noop,
  );
  const rows = grid.querySelectorAll("tbody tr");
  const rowTotal = (index: number): Element | null | undefined =>
    rows[index]?.querySelector("td:last-child");

  assert.equal(rowTotal(0)?.textContent, "1h 30m");
  assert.equal(rowTotal(1)?.textContent, "—");
  assert.ok(rowTotal(1)?.classList.contains("text-ink-muted"), "zero row total isn't muted");

  const foot = footCells(grid).map((td) => td.textContent);
  assert.deepEqual(foot, ["1h 00m", "0h 30m", "—", "—", "—", "—", "—", "1h 30m"]);
});

test("an empty cell is an em dash that still opens the dialog", () => {
  const grid = weekGrid(rollup([row()]), noFailures(), noop);
  const button = cellButton(grid, 0, 2);

  assert.equal(button.textContent, "—");
  assert.equal(button.getAttribute("aria-label"), "ABC-1, Wed 9, no time logged, click to add");
});

test("the key links to Jira, or is plain text with no site to link to", async (t) => {
  await t.test("with a url", () => {
    const grid = weekGrid(rollup([row()]), noFailures(), noop);
    const link = grid.querySelector("tbody th a.that-key");

    assert.equal(link?.getAttribute("href"), "https://acme.atlassian.net/browse/ABC-1");
    assert.equal(link?.getAttribute("target"), "_blank");
    assert.equal(link?.getAttribute("rel"), "noopener");
    assert.equal(link?.textContent, "ABC-1");
  });

  await t.test("without one", () => {
    const grid = weekGrid(rollup([row({ url: "" })]), noFailures(), noop);

    assert.equal(
      grid.querySelector("tbody th a") === null,
      true,
      "a ticket with no url still drew a link",
    );
    assert.equal(grid.querySelector("tbody th span.that-key")?.textContent, "ABC-1");
  });
});

test("a cell opens the entries dialog for its own ticket and day", () => {
  const opened: EntryTicket[] = [];
  const grid = weekGrid(rollup([row({ summary: "Ship the thing" })]), noFailures(), (ticket) => {
    opened.push(ticket);
  });

  cellButton(grid, 0, 1).click();

  assert.deepEqual(opened, [
    {
      instanceId: 1,
      instanceName: "Acme",
      instanceColourSlot: 0,
      issueKey: "ABC-1",
      summary: "Ship the thing",
      status: "",
      day: "2026-09-08",
    },
  ]);
});

test("a cell holding a pending delete wears the slashed ring beside its figure", () => {
  const grid = weekGrid(
    rollup([row({ byDay: { 1: { seconds: 5400, pushState: "deleted" } } })]),
    noFailures(),
    noop,
  );
  const button = cellButton(grid, 0, 1);
  const mark = button.querySelector("span[aria-hidden='true']");

  assert.ok(mark?.classList.contains("text-dirty"), "the mark is not in dirty's hue");
  assert.ok(mark?.querySelector("svg circle"), "the mark is not the slashed ring");
  assert.equal(button.textContent, "1h 30m");
  assert.equal(
    button.getAttribute("aria-label"),
    "ABC-1, Tue 8, 1h 30m, deleted at next push, click to edit",
  );
  assert.equal(
    button.parentElement?.querySelector("that-tooltip")?.textContent,
    "1h 30m · deleted at next push · click to edit",
  );
});

test("a cell whose only entries wait to be deleted keeps its dash and wears the mark", () => {
  const grid = weekGrid(
    rollup([row({ byDay: { 2: { seconds: 0, pushState: "deleted" } } })]),
    noFailures(),
    noop,
  );
  const button = cellButton(grid, 0, 2);

  assert.ok(button.querySelector("span[aria-hidden='true'] svg"), "the emptied cell lost its mark");
  assert.equal(button.textContent, "—");
  assert.equal(button.querySelector(".text-ink-muted")?.textContent, "—", "the dash is not muted");
  assert.equal(
    button.getAttribute("aria-label"),
    "ABC-1, Wed 9, no time logged, deleted at next push, click to edit",
  );
  assert.equal(
    button.parentElement?.querySelector("that-tooltip")?.textContent,
    "No time logged · deleted at next push · click to edit",
  );
});

test("a day whose only entries wait to be deleted shows a muted dash wearing the mark", () => {
  const grid = weekGrid(
    rollup([row({ byDay: { 2: { seconds: 0, pushState: "deleted" } } })], {
      2: { pushState: "deleted" },
    }),
    noFailures(),
    noop,
  );
  const wednesday = footCells(grid)[2];
  const mark = wednesday?.querySelector("[role='img']");

  assert.equal(mark?.getAttribute("aria-label"), "deleted at next push");
  assert.ok(mark?.querySelector("svg"), "the day's mark is not the slashed ring");
  assert.ok(wednesday?.classList.contains("text-ink-muted"), "the emptied day is not muted");
  assert.equal(wednesday?.lastChild?.textContent, "—");
});

test("the summary renders beneath the key as a Tab stop", () => {
  const grid = weekGrid(rollup([row({ summary: "Ship the thing" })]), noFailures(), noop);
  const line = summaryOf(grid, 0);
  assert.equal(line.textContent, "Ship the thing");
  assert.equal(line.getAttribute("tabindex"), "0");
  assert.equal(line.tagName, "SPAN");
  assert.equal(line.previousElementSibling?.querySelector("a")?.textContent, "ABC-1");
  for (const name of [
    "block",
    "max-w-[300px]",
    "truncate",
    "pl-[15px]",
    "mt-[2px]",
    "text-sm/[1.5]",
    "text-ink-muted",
    "min-h-[1lh]",
  ]) {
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
    { loading: new Set(["1:ABC-1"]) },
  );
  assert.equal(summaryOf(grid, 0).textContent, "Loading…");
  assert.equal(summaryOf(grid, 1).textContent, "");
});

test("each summary line has its own id", () => {
  const grid = weekGrid(
    rollup([row({ issueKey: "ABC-1", summary: "a" }), row({ issueKey: "ABC-2", summary: "b" })]),
    noFailures(),
    noop,
  );
  assert.notEqual(summaryOf(grid, 0).id, summaryOf(grid, 1).id);
});

test("a loading row's cell still opens the dialog with its real, empty summary", () => {
  const opened: EntryTicket[] = [];
  const grid = weekGrid(
    rollup([row({ summary: "" })]),
    noFailures(),
    (ticket) => {
      opened.push(ticket);
    },
    { loading: new Set(["1:ABC-1"]) },
  );

  cellButton(grid, 0, 1).click();

  assert.equal(opened[0]?.summary, "");
});

const HOUR: WeekCell = { seconds: 3600, pushState: "pushed" };

function headTexts(grid: HTMLElement): string[] {
  return [...grid.querySelectorAll("thead th")].map((th) => th.textContent);
}

function withFailureDays(...days: string[]) {
  const failures = noFailures();
  for (const day of days) failures.days.add(day);

  return failures;
}

for (const [name, build, failures, expected] of [
  ["nothing on the weekend", () => rollup([row({ byDay: { 0: HOUR } })]), noFailures(), false],
  ["a Saturday cell with time", () => rollup([row({ byDay: { 5: HOUR } })]), noFailures(), true],
  [
    "a Sunday cell holding only a pending delete",
    () => rollup([row({ byDay: { 6: { seconds: 0, pushState: "deleted" } } })]),
    noFailures(),
    true,
  ],
  [
    "a Sunday day total that is unpushed with empty cells",
    () => rollup([row()], { 6: { pushState: "unpushed" } }),
    noFailures(),
    true,
  ],
  ["a failure on Saturday", () => rollup([row()]), withFailureDays("2026-09-12"), true],
  ["a failure on a weekday only", () => rollup([row()]), withFailureDays("2026-09-08"), false],
] as const) {
  test(`weekendHasTime: ${name} is ${String(expected)}`, () => {
    assert.equal(weekendHasTime(build(), failures), expected);
  });
}

test("hidden, the weekend's header cells, row cells and day totals are gone", () => {
  const grid = weekGrid(rollup([row({ byDay: { 0: HOUR } })]), noFailures(), noop, {
    hideWeekend: true,
  });
  assert.deepEqual(headTexts(grid), [
    "Ticket",
    "Mon 7",
    "Tue 8",
    "Wed 9",
    "Thu 10",
    "Fri 11",
    "Total",
  ]);
  assert.equal(grid.querySelectorAll("tbody tr")[0]?.querySelectorAll("td").length, 6);
  assert.equal(footCells(grid).length, 6);
});

test("a week holding weekend time shows it whatever the choice", () => {
  const grid = weekGrid(rollup([row({ byDay: { 5: HOUR } })]), noFailures(), noop, {
    hideWeekend: true,
  });
  const heads = headTexts(grid);
  assert.equal(heads.includes("Sat 12"), true);
  assert.equal(heads.includes("Sun 13"), true);
  assert.equal(grid.querySelectorAll("tbody tr")[0]?.querySelectorAll("td").length, 8);
});

test("row and week totals are the same hidden and shown", () => {
  const rows = (): WeekRow[] => [
    row({ issueKey: "ABC-1", byDay: { 0: HOUR, 4: { seconds: 1800, pushState: "pushed" } } }),
    row({ issueKey: "ABC-2", byDay: { 2: { seconds: 7200, pushState: "pushed" } } }),
  ];
  const totals = (hideWeekend: boolean): (string | null | undefined)[] => {
    const grid = weekGrid(rollup(rows()), noFailures(), noop, { hideWeekend });

    return [
      ...[...grid.querySelectorAll("tbody tr")].map(
        (tr) => tr.querySelector("td:last-child")?.textContent,
      ),
      footCells(grid).at(-1)?.textContent,
    ];
  };
  assert.deepEqual(totals(true), ["1h 30m", "2h 00m", "3h 30m"]);
  assert.deepEqual(totals(false), totals(true));
});

test("a hidden weekend's Friday cell still opens Friday", () => {
  const opened: EntryTicket[] = [];
  const grid = weekGrid(
    rollup([row()]),
    noFailures(),
    (ticket) => {
      opened.push(ticket);
    },
    { hideWeekend: true },
  );
  cellButton(grid, 0, 4).click();
  assert.equal(opened[0]?.day, "2026-09-11");
});

test("hidden, the totals are the server's figures, not a sum of the visible cells", () => {
  const grid = weekGrid(rollup([row({ byDay: { 0: HOUR }, seconds: 7200 })]), noFailures(), noop, {
    hideWeekend: true,
  });
  assert.equal(grid.querySelector("tbody td:last-child")?.textContent, "2h 00m");
  assert.equal(footCells(grid).at(-1)?.textContent, "2h 00m");
});

function figures(key: string, estimate: number | null): TicketEstimate {
  return {
    instanceId: 1,
    issueKey: key,
    estimateSeconds: estimate,
    inJiraSeconds: 7200,
    notPushedSeconds: 1800,
  };
}

test("a row's total cell carries the small bar for its own ticket, and nothing else does", () => {
  const estimates = new Map([
    [ticketKey(1, "ABC-1"), figures("ABC-1", 36000)],
    [ticketKey(1, "ABC-2"), figures("ABC-2", null)],
  ]);
  const grid = weekGrid(
    rollup([row(), row({ issueKey: "ABC-2" }), row({ issueKey: "ABC-3" })]),
    noFailures(),
    noop,
    { estimates },
  );
  const minis = [...grid.querySelectorAll("tbody tr")].map((tr) =>
    tr.querySelectorAll("td:last-child that-estimate-mini"),
  );

  assert.equal(minis[0]?.length, 1);
  const mini = minis[0]?.[0];
  assert.equal(mini?.getAttribute("estimate"), "36000");
  assert.equal(mini?.getAttribute("logged"), "9000");
  assert.equal(mini?.getAttribute("anchor"), "end");
  assert.equal(minis[1]?.length, 0, "a ticket with no estimate drew a bar");
  assert.equal(minis[2]?.length, 0, "a never-read ticket drew a bar");
  assert.equal(grid.querySelectorAll("that-estimate-mini").length, 1, "the footer drew a bar");
});

test("a row's dot and its key's details take the colour slot, not the position (#28)", () => {
  const grid = weekGrid(
    rollup([row({ instancePosition: 0, instanceColourSlot: 2 })]),
    noFailures(),
    noop,
  );

  assert.equal(
    grid.querySelector<HTMLElement>("tbody .that-dot")?.style.getPropertyValue("--h"),
    "295",
  );
  assert.equal(
    grid.querySelector("tbody [data-details-key]")?.getAttribute("data-details-colour-slot"),
    "2",
  );
});

test("a chosen hue beats the slot and the position on the dot, the key and the cell (#33)", () => {
  const opened: EntryTicket[] = [];
  const grid = weekGrid(
    rollup([row({ instancePosition: 0, instanceColourSlot: 2, instanceColourHue: 40 })]),
    noFailures(),
    (ticket) => {
      opened.push(ticket);
    },
  );

  assert.equal(
    grid.querySelector<HTMLElement>("tbody .that-dot")?.style.getPropertyValue("--h"),
    "40",
  );
  assert.equal(
    grid.querySelector("tbody [data-details-key]")?.getAttribute("data-details-colour-hue"),
    "40",
  );
  cellButton(grid, 0, 1).click();
  assert.equal(opened[0]?.instanceColourHue, 40);
});
