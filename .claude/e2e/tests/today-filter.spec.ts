import { expect, test, type Locator, type Page } from "@playwright/test";

/**
 * #25: the Filter menu on Today. Narrows the assigned cards by status, instance and "Logged
 * today"; the choice lives in localStorage["thatapp.filter.today"]. Pins, entries, issues and the
 * timer are stubbed, because the e2e stack shares the dev database.
 */

const DAY = "2026-12-09";
const KEY = "thatapp.filter.today";
const NAMES = ["Alpha", "Bravo", "Charlie", "Delta", "Echo"];
const WIDE = { width: 1920, height: 900 };
const NARROW = { width: 1100, height: 900 };
const UNPAINTED = "rgba(0, 0, 0, 0)";
const LOGGED_ONLY = '{"statuses":[],"instances":[],"loggedToday":true}';
const IN_REVIEW = '{"statuses":["in review"],"instances":[],"loggedToday":false}';

interface StubIssue {
  key: string;
  summary: string;
  status: string;
  url: string;
}
interface StubGroup {
  id: number;
  name: string;
  colourSlot: number;
  issues: StubIssue[];
  error: { message: string } | null;
}
interface StubPin extends StubIssue {
  id: number;
  instanceId: number;
  instanceName: string;
  instancePosition: number;
  instanceColourSlot: number;
  error: null;
}
interface StubEntry {
  id: number;
  instanceId: number;
  instanceName: string;
  instancePosition: number;
  instanceColourSlot: number;
  issueKey: string;
  day: string;
  startedAt: string;
  seconds: number;
  comment: string;
  pushState: "unpushed";
}

function issue(key: string, status = "To Do"): StubIssue {
  return { key, summary: `Summary of ${key}`, status, url: `https://jira.example/browse/${key}` };
}

function group(id: number, issues: StubIssue[], error: string | null = null): StubGroup {
  return {
    id,
    name: NAMES[id - 1] ?? `Instance ${id}`,
    colourSlot: id - 1,
    issues,
    error: error === null ? null : { message: error },
  };
}

/** The ticket's fixture: five instances, one failing, one empty, one whose only issue is pinned. */
function fixture(): StubGroup[] {
  return [
    group(1, [issue("ALPHA-1"), issue("ALPHA-2", "In Review"), issue("ALPHA-3", "In Progress")]),
    group(2, [issue("BRAVO-1", "in review"), issue("BRAVO-2")]),
    group(3, [], "Charlie could not be reached"),
    group(4, []),
    group(5, [issue("ECHO-1")]),
  ];
}

/** One group per argument, all To Do: Alpha holds ALPHA-1…ALPHA-n, and so on. */
function instances(...rowCounts: number[]): StubGroup[] {
  return rowCounts.map((rows, index) =>
    group(
      index + 1,
      Array.from({ length: rows }, (_, row) => issue(`${(NAMES[index] ?? "X").toUpperCase()}-${row + 1}`)),
    ),
  );
}

function pin(id: number, instanceId: number, key: string): StubPin {
  return {
    id,
    instanceId,
    instanceName: NAMES[instanceId - 1] ?? "",
    instancePosition: instanceId - 1,
    instanceColourSlot: instanceId - 1,
    ...issue(key),
    error: null,
  };
}

function entry(id: number, instanceId: number, key: string, seconds: number): StubEntry {
  return {
    id,
    instanceId,
    instanceName: NAMES[instanceId - 1] ?? "",
    instancePosition: instanceId - 1,
    instanceColourSlot: instanceId - 1,
    issueKey: key,
    day: DAY,
    startedAt: `${DAY}T09:00:00Z`,
    seconds,
    comment: "",
    pushState: "unpushed",
  };
}

interface Store {
  entries: StubEntry[];
  pins: StubPin[];
  running: { instanceId: number; issueKey: string; startedAt: string } | null;
  /** The timer read answers once this resolves. */
  timerGate: Promise<void> | null;
  entriesDelayMs: number;
  entriesStatus: number;
  /** The stop answers "kept no time" and announces no entry. */
  discardStop: boolean;
}

async function stubToday(
  page: Page,
  options: Partial<Store> & { groups?: StubGroup[] } = {},
): Promise<Store> {
  const store: Store = {
    entries: [entry(1, 1, "ALPHA-3", 1800)],
    pins: [pin(1, 1, "ALPHA-9"), pin(2, 5, "ECHO-1")],
    running: null,
    timerGate: null,
    entriesDelayMs: 0,
    entriesStatus: 200,
    discardStop: false,
    ...options,
  };
  const groups = options.groups ?? fixture();
  let nextId = 700;

  await page.route("**/api/issues", (route) => route.fulfill({ status: 200, json: { instances: groups } }));
  await page.route("**/api/pins**", async (route) => {
    const request = route.request();
    if (request.method() === "POST") {
      const body = request.postDataJSON() as { instanceId: number; issueKey: string };
      const created = pin(nextId++, body.instanceId, body.issueKey);
      store.pins.push(created);
      await route.fulfill({ status: 201, json: created });
    } else if (request.method() === "DELETE") {
      const id = Number(new URL(request.url()).pathname.split("/").pop());
      store.pins = store.pins.filter((candidate) => candidate.id !== id);
      await route.fulfill({ status: 204 });
    } else {
      await route.fulfill({ status: 200, json: store.pins });
    }
  });
  await page.route("**/api/entries**", async (route) => {
    const request = route.request();
    if (request.method() === "POST") {
      const body = request.postDataJSON() as { instanceId: number; issueKey: string; seconds: number };
      const created = entry(nextId++, body.instanceId, body.issueKey, body.seconds);
      store.entries.push(created);
      await route.fulfill({ status: 201, json: created });
      return;
    }
    if (store.entriesDelayMs > 0) await new Promise((resolve) => setTimeout(resolve, store.entriesDelayMs));
    if (store.entriesStatus !== 200) {
      await route.fulfill({ status: store.entriesStatus, json: { code: "internal", message: "down" } });
      return;
    }
    await route.fulfill({ status: 200, json: { today: DAY, entries: store.entries } });
  });
  await page.route("**/api/timer", async (route) => {
    if (store.timerGate) await store.timerGate;
    const run = store.running;
    await route.fulfill({
      status: 200,
      json: {
        running: run && {
          instanceId: run.instanceId,
          instanceName: NAMES[run.instanceId - 1] ?? "",
          instancePosition: run.instanceId - 1,
          instanceColourSlot: run.instanceId - 1,
          issueKey: run.issueKey,
          startedAt: run.startedAt,
        },
        stopped: null,
      },
    });
  });
  await page.route("**/api/timer/stop", async (route) => {
    const run = store.running;
    store.running = null;
    if (!run) {
      await route.fulfill({ status: 200, json: { stopped: null, discarded: true } });
      return;
    }
    if (store.discardStop) {
      await route.fulfill({ status: 200, json: { stopped: null, discarded: true } });
      return;
    }
    const stopped = entry(nextId++, run.instanceId, run.issueKey, 900);
    store.entries.push(stopped);
    await route.fulfill({ status: 200, json: { stopped, discarded: false } });
  });

  return store;
}

function runningSince(instanceId: number, issueKey: string): NonNullable<Store["running"]> {
  return { instanceId, issueKey, startedAt: new Date(Date.now() - 20 * 60_000).toISOString() };
}

async function seed(page: Page, value: string): Promise<void> {
  await page.addInitScript(
    ([key, stored]) => {
      if (localStorage.getItem(key as string) === null) localStorage.setItem(key as string, stored as string);
    },
    [KEY, value],
  );
}

async function stubSearch(page: Page, key: string, instanceId: number): Promise<void> {
  await page.unroute("**/api/issues/search**");
  await page.route("**/api/issues/search**", (route) =>
    route.fulfill({
      status: 200,
      json: {
        results: [
          {
            instanceId,
            instanceName: NAMES[instanceId - 1],
            instancePosition: instanceId - 1,
            instanceColourSlot: instanceId - 1,
            ...issue(key),
          },
        ],
        errors: [],
      },
    }),
  );
}

const card = (page: Page, name: string): Locator => page.getByRole("region", { name, exact: true });
const filterButton = (page: Page): Locator => page.getByRole("button", { name: /^Filter/ });
const panel = (page: Page): Locator => page.locator("that-filter-menu span[id^='filter-panel-']");
const cue = (page: Page): Locator => page.locator("that-filter-menu > span:nth-child(2)");
const box = (page: Page, name: RegExp): Locator => page.getByRole("checkbox", { name });
const optionCount = (page: Page, name: RegExp): Locator =>
  page.locator("label", { hasText: name }).locator(".font-mono");
const stored = (page: Page): Promise<string | null> => page.evaluate((key) => localStorage.getItem(key), KEY);

function shownKeys(page: Page): Promise<(string | null)[]> {
  return page
    .locator("section[aria-labelledby^='today-instance-'] that-ticket-row")
    .evaluateAll((rows) => rows.map((row) => row.getAttribute("key")));
}

async function openToday(page: Page, viewport = WIDE, ready = "Alpha"): Promise<void> {
  await page.setViewportSize(viewport);
  await page.goto("/today");
  await expect(card(page, ready)).toBeVisible();
}

async function openMenu(page: Page): Promise<void> {
  if ((await filterButton(page).getAttribute("aria-expanded")) !== "true") await filterButton(page).click();
  await expect(panel(page)).toBeVisible();
}

async function choose(page: Page, ...names: RegExp[]): Promise<void> {
  await openMenu(page);
  for (const name of names) await box(page, name).check();
}

/** Which half of the Assigned issues section a card's left edge sits in. */
async function placement(page: Page, ...names: string[]): Promise<string[]> {
  const section = await page.getByRole("region", { name: "Assigned issues" }).boundingBox();
  const out: string[] = [];
  for (const name of names) {
    const bounds = await card(page, name).boundingBox();
    if (!section || !bounds) throw new Error("not laid out");
    out.push(`${name}:${bounds.x < section.x + section.width / 2 ? "left" : "right"}`);
  }
  return out;
}

const ALL = ["ALPHA-1", "ALPHA-2", "ALPHA-3", "BRAVO-1", "BRAVO-2"];

test.beforeEach(async ({ page }) => {
  // Never a real Jira call: an unstubbed search would reach the shared dev stack.
  await page.route("**/api/issues/search**", (route) =>
    route.fulfill({ status: 200, json: { results: [], errors: [] } }),
  );
});

test("In Review shows the In Review tickets only, and says so", async ({ page }) => {
  await stubToday(page);
  await openToday(page);
  await expect.poll(() => shownKeys(page)).toEqual(ALL);

  await openMenu(page);
  await expect(optionCount(page, /^In Review/)).toHaveText("2");
  await box(page, /^In Review/).check();

  await expect.poll(() => shownKeys(page)).toEqual(["ALPHA-2", "BRAVO-1"]);
  await expect(filterButton(page)).toHaveText("Filter · 1");
  expect(await filterButton(page).evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe(UNPAINTED);
  // Two text-colour utilities sit on the button, so the stylesheet's order would decide: full ink is what Refresh shows on hover.
  const refresh = page.getByRole("button", { name: /^Refresh/ });
  await refresh.hover();
  const ink = await refresh.evaluate((el) => getComputedStyle(el).color);
  await expect.poll(() => filterButton(page).evaluate((el) => getComputedStyle(el).color)).toBe(ink);
  await expect(cue(page)).toHaveText("Showing 2 of 5 · Clear");
  await expect(card(page, "Alpha").locator("[data-instance-tally]")).toContainText("1 of 3 issues ·");
  await expect(card(page, "Bravo").locator("[data-instance-tally]")).toContainText("1 of 2 issues ·");
  await expect(page.locator("that-ticket-row[key='ALPHA-9']")).toBeVisible();
  await expect(card(page, "Charlie").getByText("Charlie could not be reached")).toBeVisible();
  await expect(page.locator("that-filter-menu").getByRole("status")).toHaveText("Showing 2 of 5 assigned issues");
});

test("the choice survives a reload and a visit to Week", async ({ page }) => {
  await stubToday(page);
  await openToday(page);
  await choose(page, /^In Review/);
  await expect.poll(() => shownKeys(page)).toEqual(["ALPHA-2", "BRAVO-1"]);
  expect(await stored(page)).toBe(IN_REVIEW);

  await page.reload();
  await expect.poll(() => shownKeys(page)).toEqual(["ALPHA-2", "BRAVO-1"]);
  await expect(cue(page)).toHaveText("Showing 2 of 5 · Clear");
  // The first paint of a stored choice announces nothing.
  await expect(page.locator("that-filter-menu").getByRole("status")).toHaveText("");

  await page.getByRole("link", { name: "Week" }).first().click();
  await expect(page).toHaveURL(/\/week/);
  await page.getByRole("link", { name: "Today" }).first().click();
  await expect.poll(() => shownKeys(page)).toEqual(["ALPHA-2", "BRAVO-1"]);
  await expect(cue(page)).toHaveText("Showing 2 of 5 · Clear");
});

test("sections combine, and an option with nothing to show is dimmed", async ({ page }) => {
  await stubToday(page);
  await openToday(page);
  await choose(page, /^In Review/, /^Bravo/);
  await expect.poll(() => shownKeys(page)).toEqual(["BRAVO-1"]);
  // Dimmed by colour, never by opacity: 50% of either ink falls under the 4.5:1 text floor.
  const progress = page.locator("label", { hasText: /^In Progress/ });
  const muted = await page
    .getByRole("button", { name: /^Refresh/ })
    .evaluate((el) => getComputedStyle(el).color);
  await expect(progress).toHaveCSS("opacity", "1");
  await expect(progress).toHaveCSS("color", muted);
  await expect(progress.locator(".font-mono")).toHaveCSS("color", muted);
  await expect(optionCount(page, /^In Progress/)).toHaveText("0");

  await box(page, /^In Review/).uncheck();
  await box(page, /^Bravo/).uncheck();
  await box(page, /^Logged today/).check();
  await expect.poll(() => shownKeys(page)).toEqual(["ALPHA-3"]);
});

test("an empty card hides under a filter", async ({ page }) => {
  await stubToday(page);
  await openToday(page);
  await expect(page.getByText("No issues assigned.")).toBeVisible();
  await expect(page.getByText("All assigned issues are pinned above.")).toBeVisible();

  await choose(page, /^To Do/);
  await expect(card(page, "Delta")).toBeHidden();
  await expect(card(page, "Echo")).toBeHidden();
});

test("an error card stays under an instance filter", async ({ page }) => {
  await stubToday(page);
  await openToday(page);
  await choose(page, /^Alpha/);
  await expect.poll(() => shownKeys(page)).toEqual(["ALPHA-1", "ALPHA-2", "ALPHA-3"]);
  await expect(card(page, "Charlie").getByText("Charlie could not be reached")).toBeVisible();
  await expect(card(page, "Bravo")).toBeHidden();
});

test("the key column stays aligned across visible cards", async ({ page }) => {
  await stubToday(page, {
    groups: [group(1, [issue("A-1", "In Review")]), group(2, [issue("PLATFORM-4821", "In Review")])],
  });
  await openToday(page);
  await choose(page, /^In Review/);
  const offsets = await page
    .locator("section[aria-labelledby^='today-instance-'] that-table")
    .evaluateAll((tables) =>
      tables.map((table) => {
        const summary = table.querySelector("tbody td.c-sum");
        return summary instanceof HTMLElement
          ? Math.round(summary.getBoundingClientRect().left - table.getBoundingClientRect().left)
          : null;
      }),
    );
  expect(offsets).toHaveLength(2);
  expect(new Set(offsets).size).toBe(1);
});

test("Escape with the menu closed is not consumed", async ({ page }) => {
  await stubToday(page);
  await openToday(page);
  await page.evaluate(() => {
    Object.assign(window, { escapePrevented: null });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") Object.assign(window, { escapePrevented: event.defaultPrevented });
    });
  });
  await filterButton(page).focus();
  await page.keyboard.press("Escape");
  expect(
    await page.evaluate(() => (window as unknown as { escapePrevented: boolean | null }).escapePrevented),
  ).toBe(false);
});

test("a stored Logged today waits for the entries", async ({ page }) => {
  await stubToday(page, { entriesDelayMs: 1500 });
  await seed(page, LOGGED_ONLY);
  await openToday(page);
  expect(await shownKeys(page)).toEqual(ALL);
  await expect(filterButton(page)).toHaveText("Filter");
  await expect(page.locator("that-filter-menu").getByRole("status")).toHaveText("");

  await expect.poll(() => shownKeys(page)).toEqual(["ALPHA-3"]);
  await expect(filterButton(page)).toHaveText("Filter · 1");
});

test("a stored Logged today is not read as nothing matching while the entries read fails", async ({ page }) => {
  await stubToday(page, { entriesStatus: 500 });
  await seed(page, LOGGED_ONLY);
  await openToday(page);
  expect(await shownKeys(page)).toEqual(ALL);
  await page.waitForTimeout(1000);
  await expect(page.getByText("No assigned issues match the filter.")).toBeHidden();
  await expect(filterButton(page)).toHaveText("Filter");
});

test("nothing matching shows one line, and Clear the filter restores the list", async ({ page }) => {
  await stubToday(page);
  await openToday(page);
  await choose(page, /^In Progress/, /^Bravo/);
  await expect.poll(() => shownKeys(page)).toEqual([]);
  await expect(page.getByText("No assigned issues match the filter.")).toBeVisible();
  await expect(page.locator("that-ticket-row[key='ALPHA-9']")).toBeVisible();

  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Clear the filter" }).click();
  await expect.poll(() => shownKeys(page)).toEqual(ALL);
  await expect(cue(page)).toBeHidden();
  await expect(page.getByText("No assigned issues match the filter.")).toBeHidden();
  expect(await stored(page)).toBeNull();
  await expect(filterButton(page)).toBeFocused();
});

test("Clear all clears the filter", async ({ page }) => {
  await stubToday(page);
  await openToday(page);
  await choose(page, /^In Review/);
  await expect.poll(() => shownKeys(page)).toEqual(["ALPHA-2", "BRAVO-1"]);
  await page.getByRole("button", { name: "Clear all" }).click();
  await expect.poll(() => shownKeys(page)).toEqual(ALL);
  expect(await stored(page)).toBeNull();
  await expect(panel(page)).toBeVisible();
});

test("Clear in the cue clears the filter", async ({ page }) => {
  await stubToday(page);
  await openToday(page);
  await choose(page, /^In Review/);
  await expect.poll(() => shownKeys(page)).toEqual(["ALPHA-2", "BRAVO-1"]);
  await cue(page).getByRole("button", { name: "Clear" }).click();
  await expect.poll(() => shownKeys(page)).toEqual(ALL);
  expect(await stored(page)).toBeNull();
  await expect(filterButton(page)).toBeFocused();
});

test("in the list means after Pinned: a status with nothing left is ignored and kept", async ({ page }) => {
  const store = await stubToday(page);
  await openToday(page);
  await choose(page, /^In Review/);
  await expect.poll(() => shownKeys(page)).toEqual(["ALPHA-2", "BRAVO-1"]);
  store.pins.push(pin(50, 1, "ALPHA-2"), pin(51, 2, "BRAVO-1"));

  await page.reload();
  await expect(card(page, "Alpha")).toBeVisible();
  await expect.poll(() => shownKeys(page)).toEqual(["ALPHA-1", "ALPHA-3", "BRAVO-2"]);
  await expect(filterButton(page)).toHaveText("Filter");
  await expect(cue(page)).toBeHidden();
  expect(await stored(page)).toBe(IN_REVIEW);
});

test("a stale status is ignored and kept", async ({ page }) => {
  await stubToday(page);
  const value = '{"statuses":["blocked"],"instances":[],"loggedToday":false}';
  await seed(page, value);
  await openToday(page);
  await expect.poll(() => shownKeys(page)).toEqual(ALL);
  await expect(filterButton(page)).toHaveText("Filter");
  await expect(cue(page)).toBeHidden();
  expect(await stored(page)).toBe(value);
});

test("with storage unavailable the list shows unfiltered, the menu still filters, and nothing throws", async ({
  page,
}) => {
  const errors: Error[] = [];
  page.on("pageerror", (error) => errors.push(error));
  await page.addInitScript(() => {
    const fail = (): never => {
      throw new Error("storage down");
    };
    Storage.prototype.getItem = fail;
    Storage.prototype.setItem = fail;
    Storage.prototype.removeItem = fail;
  });
  await stubToday(page);
  await openToday(page);
  await expect.poll(() => shownKeys(page)).toEqual(ALL);
  await choose(page, /^In Review/);
  await expect.poll(() => shownKeys(page)).toEqual(["ALPHA-2", "BRAVO-1"]);
  await page.getByRole("button", { name: "Clear all" }).click();
  await expect.poll(() => shownKeys(page)).toEqual(ALL);
  expect(errors.map((error) => error.message)).toEqual([]);
});

test("the filter never hides a search result", async ({ page }) => {
  await stubToday(page);
  await stubSearch(page, "BRAVO-2", 2);
  await openToday(page);
  await choose(page, /^In Review/);
  await expect.poll(() => shownKeys(page)).toEqual(["ALPHA-2", "BRAVO-1"]);

  await page.getByRole("textbox", { name: "Search all instances" }).fill("BRAVO-2");
  await expect(page.getByRole("link", { name: "BRAVO-2", exact: true })).toBeVisible();
});

test("a filter change repacks, any other redraw keeps the places", async ({ page }) => {
  await stubToday(page, { groups: instances(1, 3, 3, 1), entries: [], pins: [] });
  await openToday(page, WIDE, "Delta");
  expect(await placement(page, "Alpha", "Bravo", "Charlie", "Delta")).toEqual([
    "Alpha:left",
    "Bravo:right",
    "Charlie:left",
    "Delta:right",
  ]);

  await choose(page, /^Bravo/, /^Charlie/, /^Delta/);
  await expect(card(page, "Alpha")).toBeHidden();
  expect(await placement(page, "Bravo", "Charlie", "Delta")).toEqual(["Bravo:left", "Charlie:right", "Delta:left"]);

  await page.locator("that-ticket-row[key='BRAVO-1'] button[id^='that-pin-']").click();
  await expect(card(page, "Bravo").locator("that-ticket-row")).toHaveCount(2);
  expect(await placement(page, "Bravo", "Charlie", "Delta")).toEqual(["Bravo:left", "Charlie:right", "Delta:left"]);

  await openMenu(page);
  await page.getByRole("button", { name: "Clear all" }).click();
  await expect(card(page, "Alpha")).toBeVisible();
  expect(await placement(page, "Alpha", "Bravo", "Charlie", "Delta")).toEqual([
    "Alpha:left",
    "Bravo:right",
    "Charlie:left",
    "Delta:right",
  ]);
});

test("a filter change at one column restarts placement for the next widening", async ({ page }) => {
  await stubToday(page, { groups: instances(1, 3, 3, 1), entries: [], pins: [] });
  await openToday(page, WIDE, "Delta");
  await page.setViewportSize(NARROW);
  await choose(page, /^Bravo/, /^Charlie/, /^Delta/);
  await expect(card(page, "Alpha")).toBeHidden();
  await page.setViewportSize(WIDE);
  await expect
    .poll(() => placement(page, "Bravo", "Charlie", "Delta"))
    .toEqual(["Bravo:left", "Charlie:right", "Delta:left"]);
});

test("the menu works by keyboard and by mouse", async ({ page }) => {
  await stubToday(page);
  await openToday(page);

  // The panel carries `flex`, so [hidden] alone would not be enough: it must be truly not displayed.
  await expect(panel(page)).toHaveCSS("display", "none");
  await expect(panel(page)).toBeHidden();

  await filterButton(page).focus();
  await page.keyboard.press("Enter");
  await expect(filterButton(page)).toHaveAttribute("aria-expanded", "true");
  await expect(panel(page)).toHaveCSS("display", "flex");
  await page.keyboard.press("Tab");
  await expect(box(page, /^To Do/)).toBeFocused();
  await page.keyboard.press("Space");
  await expect(box(page, /^To Do/)).toBeChecked();
  await expect.poll(() => shownKeys(page)).toEqual(["ALPHA-1", "BRAVO-2"]);
  await page.keyboard.press("Space");
  await expect(box(page, /^To Do/)).not.toBeChecked();

  await page.keyboard.press("Escape");
  await expect(panel(page)).toBeHidden();
  await expect(panel(page)).toHaveCSS("display", "none");
  await expect(filterButton(page)).toBeFocused();

  // A real Tab out of the open menu closes it.
  await page.keyboard.press("Enter");
  await expect(panel(page)).toBeVisible();
  for (let step = 0; step < 12; step += 1) {
    await page.keyboard.press("Tab");
    if (await panel(page).evaluate((el) => !el.contains(document.activeElement))) break;
  }
  await expect(panel(page)).toBeHidden();

  // The button closes an open menu.
  await filterButton(page).click();
  await expect(panel(page)).toBeVisible();
  await filterButton(page).click();
  await expect(panel(page)).toBeHidden();

  // A click elsewhere closes it.
  await filterButton(page).click();
  await expect(panel(page)).toBeVisible();
  await page.getByRole("heading", { name: "Assigned issues" }).click();
  await expect(panel(page)).toBeHidden();
});

test("a click on a choice's text or count keeps the menu open and toggles it", async ({ page }) => {
  await stubToday(page);
  await openToday(page);
  await filterButton(page).click();
  const label = page.locator("label", { hasText: /^In Review/ });
  await label.click({ position: { x: 60, y: 10 } });
  await expect(panel(page)).toBeVisible();
  await expect(box(page, /^In Review/)).toBeChecked();
  await label.locator(".font-mono").click();
  await expect(panel(page)).toBeVisible();
  await expect(box(page, /^In Review/)).not.toBeChecked();
});

test("a run the page learns of later shows its ticket under the filter", async ({ page }) => {
  let release!: () => void;
  const timerGate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const store = await stubToday(page, { timerGate });
  store.running = runningSince(1, "ALPHA-1");
  await seed(page, '{"statuses":["to do"],"instances":[],"loggedToday":true}');
  await openToday(page, WIDE, "Charlie");
  await expect(page.getByText("No assigned issues match the filter.")).toBeVisible();

  release();
  await expect.poll(() => shownKeys(page)).toEqual(["ALPHA-1"]);
  await expect(card(page, "Alpha").locator("[data-instance-tally]")).toContainText("1 of 3 issues ·");
  await expect(cue(page)).toHaveText("Showing 1 of 5 · Clear");
});

test("stopping a timer that logs time keeps the row and moves no card", async ({ page }) => {
  const store = await stubToday(page);
  store.running = runningSince(2, "BRAVO-1");
  await seed(page, LOGGED_ONLY);
  await openToday(page);
  await expect.poll(() => shownKeys(page)).toEqual(["ALPHA-3", "BRAVO-1"]);
  const before = await placement(page, "Alpha", "Bravo");
  await page.evaluate(() => {
    Object.assign(window, { rebuilt: 0 });
    new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (node instanceof HTMLElement && node.tagName === "SECTION") {
            Object.assign(window, { rebuilt: (window as unknown as { rebuilt: number }).rebuilt + 1 });
          }
        }
      }
    }).observe(document.querySelector("section[aria-labelledby='today-assigned']") ?? document.body, {
      childList: true,
      subtree: true,
    });
  });

  await page.locator("that-ticket-row[key='BRAVO-1']").getByRole("button", { name: "stop timer" }).click();
  await page.getByRole("dialog").getByRole("button", { name: /^Log \d/ }).first().click();
  await expect.poll(() => store.running).toBeNull();
  await expect(page.locator("that-ticket-row[key='BRAVO-1'] td.c-today")).toContainText("0:15");

  expect(await shownKeys(page)).toEqual(["ALPHA-3", "BRAVO-1"]);
  expect(await placement(page, "Alpha", "Bravo")).toEqual(before);
  expect(await page.evaluate(() => (window as unknown as { rebuilt: number }).rebuilt)).toBeLessThanOrEqual(1);
});

test("switching the run moves no card and keeps the row the stop logged", async ({ page }) => {
  const store = await stubToday(page, { groups: instances(2, 2), entries: [entry(1, 2, "BRAVO-1", 600)], pins: [] });
  store.running = runningSince(1, "ALPHA-1");
  await page.route("**/api/timer/start", async (route) => {
    const body = route.request().postDataJSON() as { instanceId: number; issueKey: string };
    const stopped = entry(900, 1, "ALPHA-1", 900);
    store.entries.push(stopped);
    store.running = runningSince(body.instanceId, body.issueKey);
    await route.fulfill({
      status: 200,
      json: {
        running: {
          instanceId: body.instanceId,
          instanceName: NAMES[body.instanceId - 1] ?? "",
          instancePosition: body.instanceId - 1,
          instanceColourSlot: body.instanceId - 1,
          issueKey: body.issueKey,
          startedAt: store.running.startedAt,
        },
        stopped,
        discarded: false,
      },
    });
  });
  await seed(page, LOGGED_ONLY);
  await openToday(page);
  await expect.poll(() => shownKeys(page)).toEqual(["ALPHA-1", "BRAVO-1"]);
  await page.evaluate(() => {
    Object.assign(window, { batches: 0 });
    new MutationObserver((records) => {
      const added = records.some((record) =>
        [...record.addedNodes].some((node) => node instanceof HTMLElement && node.tagName === "SECTION"),
      );
      if (added) Object.assign(window, { batches: (window as unknown as { batches: number }).batches + 1 });
    }).observe(document.querySelector("section[aria-labelledby='today-assigned']") ?? document.body, {
      childList: true,
      subtree: true,
    });
  });

  await page.locator("that-ticket-row[key='BRAVO-1']").getByRole("button", { name: "start timer" }).click();
  await page.getByRole("dialog").getByRole("button", { name: /^Log \d/ }).first().click();
  await expect(page.locator("that-ticket-row[key='ALPHA-1'] td.c-today")).toContainText("0:15");
  // Alpha's run stays "logged today" through the switch: no redraw may drop it and bring it back.
  expect(await page.evaluate(() => (window as unknown as { batches: number }).batches)).toBe(0);
  expect(await placement(page, "Alpha", "Bravo")).toEqual(["Alpha:left", "Bravo:right"]);
});

async function logTime(page: Page, key: string): Promise<void> {
  await page.getByRole("button", { name: new RegExp(`Log time against ${key}`) }).click();
  const dialog = page.locator("that-entry-dialog dialog");
  await dialog.getByLabel("Duration").fill("100");
  await dialog.getByLabel("Duration").press("Enter");
  await dialog.getByRole("button", { name: "Add entry" }).click();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
}

test("logging time re-applies the filter and shows the rows it adds", async ({ page }) => {
  await stubToday(page);
  await seed(page, LOGGED_ONLY);
  await openToday(page);
  await expect.poll(() => shownKeys(page)).toEqual(["ALPHA-3"]);
  const search = page.getByRole("textbox", { name: "Search all instances" });

  await stubSearch(page, "BRAVO-1", 2);
  await search.fill("BRAVO-1");
  await logTime(page, "BRAVO-1");
  await expect.poll(() => shownKeys(page)).toEqual(["ALPHA-3", "BRAVO-1"]);

  await stubSearch(page, "BRAVO-2", 2);
  await search.fill("BRAVO-2");
  await logTime(page, "BRAVO-2");
  await expect.poll(() => shownKeys(page)).toEqual(["ALPHA-3", "BRAVO-1", "BRAVO-2"]);
});

test("a card that appears through a re-apply places the cards afresh", async ({ page }) => {
  await stubToday(page, {
    groups: instances(1, 1, 1),
    pins: [],
    entries: [entry(1, 1, "ALPHA-1", 900), entry(2, 3, "CHARLIE-1", 900)],
  });
  await seed(page, LOGGED_ONLY);
  await openToday(page, WIDE, "Charlie");
  // Alpha takes the left stack, so Charlie takes the right.
  expect(await placement(page, "Alpha", "Charlie")).toEqual(["Alpha:left", "Charlie:right"]);

  await stubSearch(page, "BRAVO-1", 2);
  await page.getByRole("textbox", { name: "Search all instances" }).fill("BRAVO-1");
  await logTime(page, "BRAVO-1");
  await expect(card(page, "Bravo")).toBeVisible();
  // Remembered, Bravo would tie into the left stack and Charlie would stay right.
  expect(await placement(page, "Alpha", "Bravo", "Charlie")).toEqual(["Alpha:left", "Bravo:right", "Charlie:left"]);
});

test("a stop that keeps no time takes its row out of Logged today", async ({ page }) => {
  const store = await stubToday(page, { discardStop: true });
  store.running = runningSince(1, "ALPHA-1");
  await seed(page, LOGGED_ONLY);
  await openToday(page);
  await expect.poll(() => shownKeys(page)).toEqual(["ALPHA-1", "ALPHA-3"]);

  await page.locator("that-ticket-row[key='ALPHA-1']").getByRole("button", { name: "stop timer" }).click();
  await page.getByRole("dialog").getByRole("button", { name: /^Log \d/ }).first().click();
  await expect.poll(() => shownKeys(page)).toEqual(["ALPHA-3"]);
});

test("rows added to a visible card move no card", async ({ page }) => {
  await stubToday(page, {
    groups: instances(1, 5, 1, 1),
    pins: [],
    entries: [entry(1, 1, "ALPHA-1", 900), entry(2, 2, "BRAVO-1", 900), entry(3, 3, "CHARLIE-1", 900), entry(4, 4, "DELTA-1", 900)],
  });
  await seed(page, LOGGED_ONLY);
  await openToday(page, WIDE, "Delta");
  const before = ["Alpha:left", "Bravo:right", "Charlie:left", "Delta:right"];
  await expect.poll(() => placement(page, "Alpha", "Bravo", "Charlie", "Delta")).toEqual(before);

  for (const key of ["BRAVO-2", "BRAVO-3", "BRAVO-4", "BRAVO-5"]) {
    await stubSearch(page, key, 2);
    await page.getByRole("textbox", { name: "Search all instances" }).fill(key);
    await logTime(page, key);
  }

  await expect(card(page, "Bravo").locator("that-ticket-row")).toHaveCount(5);
  // A fresh placement would put Delta left (Bravo is now the tallest); a redraw of rows keeps it.
  expect(await placement(page, "Alpha", "Bravo", "Charlie", "Delta")).toEqual(before);
});

test("a counts-only change rebuilds no card", async ({ page }) => {
  await stubToday(page);
  await seed(page, IN_REVIEW);
  await openToday(page);
  await expect.poll(() => shownKeys(page)).toEqual(["ALPHA-2", "BRAVO-1"]);
  await expect(optionCount(page, /^Logged today/)).toHaveText("0");
  await page.locator("that-ticket-row[key='ALPHA-2']").evaluate((row) => row.setAttribute("data-probe", "1"));

  await logTime(page, "ALPHA-2");
  await expect(optionCount(page, /^Logged today/)).toHaveText("1");
  await expect(page.locator("that-ticket-row[key='ALPHA-2']")).toHaveAttribute("data-probe", "1");
});

test("a re-apply that rebuilds the cards keeps focus in Pinned", async ({ page }) => {
  await stubToday(page, { entriesDelayMs: 1500 });
  await seed(page, LOGGED_ONLY);
  await openToday(page);
  const pinControl = page.locator("that-ticket-row[key='ALPHA-9'] button[id^='that-pin-']");
  await pinControl.focus();
  await expect(pinControl).toBeFocused();
  await expect.poll(() => shownKeys(page)).toEqual(["ALPHA-3"]);
  await expect(pinControl).toBeFocused();
});

test("a re-apply that rebuilds the cards keeps the search open and focused", async ({ page }) => {
  await stubToday(page, { entriesDelayMs: 1500 });
  await stubSearch(page, "BRAVO-2", 2);
  await seed(page, LOGGED_ONLY);
  await openToday(page);
  const field = page.getByRole("textbox", { name: "Search all instances" });
  await field.fill("BRAVO");
  await expect(page.getByRole("link", { name: "BRAVO-2", exact: true })).toBeVisible();
  await expect.poll(() => shownKeys(page)).toEqual(["ALPHA-3"]);
  await expect(page.getByRole("link", { name: "BRAVO-2", exact: true })).toBeVisible();
  await expect(field).toBeFocused();
});
