import { expect, test, type Locator, type Page } from "@playwright/test";

/**
 * CB#259: no instance dot carries a native title; the ticket-row and Week dots
 * get the app's own hover-only tooltip. A dot is not focusable, so its
 * tooltip opens on pointer alone and the dot is never a Tab stop.
 */
const DAY = "2026-09-10";

const issue = {
  key: "WORK-412",
  summary: "Fix the CSV export encoding",
  status: "In Progress",
  url: "https://work.atlassian.net/browse/WORK-412",
};

const pinned = {
  id: 1,
  instanceId: 1,
  instanceName: "Ridgeline",
  instancePosition: 0,
  instanceColourSlot: 0,
  key: "SHARED-12",
  summary: "Weekly standup",
  status: "In Progress",
  url: "https://ridgeline.atlassian.net/browse/SHARED-12",
  error: null,
};

const hit = {
  instanceId: 1,
  instanceName: "Ridgeline",
  instancePosition: 0,
  instanceColourSlot: 0,
  key: "RIDGE-5140",
  summary: "Capacity planning spreadsheet is out of date",
  status: "To Do",
  url: "https://ridgeline.atlassian.net/browse/RIDGE-5140",
};

async function stubToday(page: Page): Promise<void> {
  await page.route("**/api/entries**", (route) =>
    route.fulfill({ status: 200, json: { today: DAY, entries: [] } }),
  );
  await page.route("**/api/pins**", (route) => {
    if (route.request().method() !== "GET") return route.fallback();

    return route.fulfill({ status: 200, json: [pinned] });
  });
  await page.route("**/api/issues", (route) =>
    route.fulfill({
      status: 200,
      json: {
        instances: [{ id: 1, name: "Ridgeline", colourSlot: 0, issues: [issue], error: null }],
      },
    }),
  );
  await page.route("**/api/issues/search**", (route) =>
    route.fulfill({ status: 200, json: { results: [hit], errors: [] } }),
  );
  await page.route("**/api/instances", (route) =>
    route.fulfill({
      status: 200,
      json: {
        instances: [
          {
            id: 1,
            name: "Ridgeline",
            siteUrl: "https://ridgeline.atlassian.net",
            apiBaseUrl: "https://api.atlassian.com/ex/jira/abc",
            email: "dion@this.nl",
            createdAt: "2026-09-01T09:00:00Z",
            colourSlot: 0,
          },
        ],
        nextColourSlot: 1,
      },
    }),
  );
}

const WEEK_START = "2026-09-07";

async function stubWeek(page: Page): Promise<void> {
  const days = [7, 8, 9, 10, 11, 12, 13].map((d) => `2026-09-${String(d).padStart(2, "0")}`);
  const cells = days.map((_, i) =>
    i === 0 ? { seconds: 3600, pushState: "pushed" } : { seconds: 0, pushState: null },
  );
  await page.route("**/api/week**", (route) =>
    route.fulfill({
      status: 200,
      json: {
        start: WEEK_START,
        end: "2026-09-13",
        prevStart: "2026-08-31",
        nextStart: "2026-09-14",
        weekNumber: 37,
        days: days.map((day, i) => ({
          day,
          seconds: i === 0 ? 3600 : 0,
          pushState: i === 0 ? "pushed" : null,
        })),
        rows: [
          {
            instanceId: 1,
            instanceName: "Ridgeline",
            instancePosition: 0,
            instanceColourSlot: 0,
            issueKey: "RIDGE-1",
            summary: "Summary of RIDGE-1",
            url: "https://ridgeline.atlassian.net/browse/RIDGE-1",
            cells,
            seconds: 3600,
          },
        ],
        seconds: 3600,
      },
    }),
  );
}

async function expectNoTitledDot(page: Page): Promise<void> {
  expect(await page.locator(".that-dot").count()).toBeGreaterThan(0);
  await expect(page.locator(".that-dot[title]")).toHaveCount(0);
}

async function openTooltips(page: Page): Promise<number> {
  return page.locator("that-tooltip:popover-open").count();
}

async function openSearch(page: Page): Promise<Locator> {
  await page.getByRole("textbox", { name: "Search all instances" }).fill("capacity");
  const panel = page.locator("that-issue-search");
  await expect(panel.getByText("RIDGE-5140")).toBeVisible();

  return panel;
}

test("no instance dot carries a title, on Today, search, Week, the entry dialog and Settings", async ({
  page,
}) => {
  await stubToday(page);
  await page.goto("/today");
  await expect(page.getByRole("region", { name: "Pinned" }).getByText("SHARED-12")).toBeVisible();
  await expectNoTitledDot(page);

  await page.getByRole("button", { name: /Log time against WORK-412/ }).click();
  await expect(page.locator("that-entry-dialog dialog .that-dot")).toBeVisible();
  await expectNoTitledDot(page);
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(page.locator("[data-row-dot]")).toBeVisible();
  await expectNoTitledDot(page);
  await page.keyboard.press("Escape");

  await openSearch(page);
  await expectNoTitledDot(page);

  await stubWeek(page);
  await page.goto("/week");
  await expect(page.locator("tbody tr", { hasText: "RIDGE-1" })).toBeVisible();
  await expectNoTitledDot(page);
});

test("every role=img dot still names its instance by aria-label", async ({ page }) => {
  await stubToday(page);
  await page.goto("/today");
  await expect(page.getByRole("region", { name: "Pinned" }).getByText("SHARED-12")).toBeVisible();
  await openSearch(page);

  const bare = page.locator(".that-dot[role='img']:not([aria-label='Ridgeline'])");
  await expect(bare).toHaveCount(0);
  expect(await page.locator(".that-dot[role='img']").count()).toBeGreaterThan(0);

  await stubWeek(page);
  await page.goto("/week");
  const dot = page.locator("tbody tr", { hasText: "RIDGE-1" }).locator(".that-dot");
  await expect(dot).toHaveAttribute("aria-label", "Ridgeline");
});

test("hovering a ticket row's dot opens a tooltip naming the instance", async ({ page }) => {
  await stubToday(page);
  await page.goto("/today");
  const card = page.getByRole("region", { name: "Pinned" });
  const dot = card.locator(".that-dot");
  await expect(dot).toBeVisible();

  const tip = card.locator("that-tooltip:popover-open");
  await expect(tip).toHaveCount(0);
  await dot.hover();
  await expect(tip).toHaveCount(1);
  await expect(tip).toHaveText("Ridgeline");
  await expect(dot).not.toHaveAttribute("tabindex");
});

test("hovering a Week row's dot opens a tooltip naming the instance", async ({ page }) => {
  await stubToday(page);
  await stubWeek(page);
  await page.goto("/week");
  const row = page.locator("tbody tr", { hasText: "RIDGE-1" });
  const dot = row.locator(".that-dot");
  await expect(dot).toBeVisible();

  const tip = row.locator("th that-tooltip:popover-open");
  await expect(tip).toHaveCount(0);
  await dot.hover();
  await expect(tip).toHaveCount(1);
  await expect(tip).toHaveText("Ridgeline");
});

test("the other four dots open no tooltip when hovered", async ({ page }) => {
  await stubToday(page);
  await page.goto("/today");
  await expect(page.getByRole("region", { name: "Pinned" }).getByText("SHARED-12")).toBeVisible();

  const heading = page.getByRole("heading", { name: "Ridgeline" }).locator("..").locator(".that-dot");
  await expect(heading).toBeVisible();
  await heading.hover();
  expect(await openTooltips(page)).toBe(0);

  await page.getByRole("button", { name: /Log time against WORK-412/ }).click();
  const entryDot = page.locator("that-entry-dialog dialog .that-dot");
  await expect(entryDot).toBeVisible();
  await entryDot.hover();
  expect(await openTooltips(page)).toBe(0);
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const rowDot = page.locator("[data-row-dot]");
  await expect(rowDot).toBeVisible();
  await rowDot.hover();
  expect(await openTooltips(page)).toBe(0);
  await page.keyboard.press("Escape");

  const panel = await openSearch(page);
  const searchDot = panel.locator(".that-dot").first();
  await searchDot.hover();
  expect(await openTooltips(page)).toBe(0);
});

async function focusTrail(page: Page, presses: number): Promise<string[]> {
  const trail: string[] = [];
  for (let i = 0; i < presses; i++) {
    await page.keyboard.press("Tab");
    trail.push(
      await page.evaluate(() => {
        const el = document.activeElement;
        if (!el) return "none";

        return `${el.tagName.toLowerCase()}|${el.getAttribute("aria-label") ?? el.textContent?.trim().slice(0, 24) ?? ""}`;
      }),
    );
  }

  return trail;
}

const TODAY_TABS = ["button|Settings","a|Today","a|Week","button|Sort by Key","button|Sort by Summary","button|Sort by Status","button|Sort by Today","a|SHARED-12","span|Weekly standup","button|Log time against SHARED-12, 0:00 today","button|start timer","button|Unpin SHARED-12","button|Refresh","button|Filter","input|Search all instances"];
const WEEK_TABS = ["button|Settings","a|Today","a|Week","button|Refresh","button|Fetch worklogs","input|Add a ticket to this week","button|Previous week","button|This week","button|Next week","button|Hide weekend","a|RIDGE-1","span|Summary of RIDGE-1","button|RIDGE-1, Mon 7, 1h 00m, pushed, click to edit","button|RIDGE-1, Tue 8, no time logged, click to add","button|RIDGE-1, Wed 9, no time logged, click to add"];

test("a dot is never a Tab stop", async ({ page }) => {
  await stubToday(page);
  await page.goto("/today");
  await expect(page.getByRole("region", { name: "Pinned" }).getByText("SHARED-12")).toBeVisible();
  await expect(page.locator(".that-dot[tabindex]")).toHaveCount(0);
  expect(await focusTrail(page, 15)).toEqual(TODAY_TABS);

  await stubWeek(page);
  await page.goto("/week");
  await expect(page.locator("tbody tr", { hasText: "RIDGE-1" })).toBeVisible();
  await expect(page.locator(".that-dot[tabindex]")).toHaveCount(0);
  expect(await focusTrail(page, 15)).toEqual(WEEK_TABS);
});

/**
 * #28: a dot's hue comes from the instance's stored colour slot, never from
 * where the instance sits in the list. Northwind is listed first but holds
 * slot 1 (175); Ridgeline is listed second and holds slot 0 (265).
 *
 * #33: a chosen hue beats the slot. 40 is neither Northwind's slot hue (175)
 * nor its position's (265).
 */
const NORTHWIND = { id: 2, name: "Northwind", position: 0, slot: 1 };
const RIDGELINE = { id: 1, name: "Ridgeline", position: 1, slot: 0 };
const CHOSEN = 40;

/** The hue fields a Northwind object carries: none, or the chosen one. */
const chosenOf = (instance: typeof NORTHWIND, chosen: number | undefined, field: string) =>
  instance === NORTHWIND && chosen !== undefined ? { [field]: chosen } : {};

function entryOf(
  instance: typeof NORTHWIND,
  id: number,
  issueKey: string,
  chosen?: number,
): Record<string, unknown> {
  return {
    id,
    instanceId: instance.id,
    instanceName: instance.name,
    instancePosition: instance.position,
    instanceColourSlot: instance.slot,
    ...chosenOf(instance, chosen, "instanceColourHue"),
    issueKey,
    day: DAY,
    startedAt: `${DAY}T09:00:00+02:00`,
    seconds: 1800,
    comment: "",
    pushState: "unpushed",
  };
}

function weekRowOf(instance: typeof NORTHWIND, issueKey: string, chosen?: number) {
  const cells = [7, 8, 9, 10, 11, 12, 13].map((_, i) =>
    i === 0 ? { seconds: 3600, pushState: "pushed" } : { seconds: 0, pushState: null },
  );

  return {
    instanceId: instance.id,
    instanceName: instance.name,
    instancePosition: instance.position,
    instanceColourSlot: instance.slot,
    ...chosenOf(instance, chosen, "instanceColourHue"),
    issueKey,
    summary: `Summary of ${issueKey}`,
    url: `https://x.atlassian.net/browse/${issueKey}`,
    cells,
    seconds: 3600,
  };
}

async function stubReordered(
  page: Page,
  slots: { northwind?: number; ridgeline?: number; pin?: number } = {
    northwind: NORTHWIND.slot,
    ridgeline: RIDGELINE.slot,
    pin: NORTHWIND.slot,
  },
  chosen?: number,
): Promise<void> {
  const group = (instance: typeof NORTHWIND, slot: number | undefined, key: string) => ({
    id: instance.id,
    name: instance.name,
    ...(slot === undefined ? {} : { colourSlot: slot }),
    ...chosenOf(instance, chosen, "colourHue"),
    issues: [{ ...issue, key, url: `https://x.atlassian.net/browse/${key}` }],
    error: null,
  });
  await page.route("**/api/entries**", (route) =>
    route.fulfill({
      status: 200,
      json: {
        today: DAY,
        entries: [
          entryOf(NORTHWIND, 1, "NW-1", chosen),
          entryOf(RIDGELINE, 2, "RIDGE-1", chosen),
          entryOf(NORTHWIND, 3, "NW-99", chosen),
        ],
      },
    }),
  );
  await page.route("**/api/pins**", (route) => {
    if (route.request().method() !== "GET") return route.fallback();

    return route.fulfill({
      status: 200,
      json: [
        {
          ...pinned,
          instanceId: NORTHWIND.id,
          instanceName: NORTHWIND.name,
          instancePosition: NORTHWIND.position,
          // undefined leaves the key out of the JSON, as in a pin cached before #28.
          instanceColourSlot: slots.pin,
          ...chosenOf(NORTHWIND, chosen, "instanceColourHue"),
          key: "NW-7",
        },
      ],
    });
  });
  await page.route("**/api/issues", (route) =>
    route.fulfill({
      status: 200,
      json: {
        instances: [
          group(NORTHWIND, slots.northwind, "NW-1"),
          group(RIDGELINE, slots.ridgeline, "RIDGE-1"),
        ],
      },
    }),
  );
  await page.route("**/api/issues/search**", (route) =>
    route.fulfill({
      status: 200,
      json: {
        results: [NORTHWIND, RIDGELINE].map((instance) => ({
          ...hit,
          instanceId: instance.id,
          instanceName: instance.name,
          instancePosition: instance.position,
          instanceColourSlot: instance.slot,
          ...chosenOf(instance, chosen, "instanceColourHue"),
          key: `${instance.name.toUpperCase()}-5140`,
        })),
        errors: [],
      },
    }),
  );
  await page.route("**/api/instances", (route) =>
    route.fulfill({
      status: 200,
      json: {
        instances: [NORTHWIND, RIDGELINE].map((instance) => ({
          id: instance.id,
          name: instance.name,
          siteUrl: `https://${instance.name.toLowerCase()}.atlassian.net`,
          apiBaseUrl: "https://api.atlassian.com/ex/jira/abc",
          email: "dion@this.nl",
          createdAt: "2026-09-01T09:00:00Z",
          colourSlot: instance.slot,
          ...chosenOf(instance, chosen, "colourHue"),
        })),
        nextColourSlot: 2,
      },
    }),
  );
  await page.route("**/api/issues/*/*", (route) => {
    const key = new URL(route.request().url()).pathname.split("/").pop() ?? "";

    return route.fulfill({
      status: 200,
      json: {
        instanceId: NORTHWIND.id,
        issueKey: key,
        summary: `Summary of ${key}`,
        status: "To Do",
        priority: "Medium",
        reporter: null,
        descriptionHtml: "<p>x</p>",
        siteUrl: "",
        url: "",
      },
    });
  });
  await page.route("**/api/issues/*/*/comments**", (route) =>
    route.fulfill({ status: 200, json: { startAt: 0, total: 0, comments: [] } }),
  );
  const days = [7, 8, 9, 10, 11, 12, 13].map((d) => `2026-09-${String(d).padStart(2, "0")}`);
  await page.route("**/api/week**", (route) =>
    route.fulfill({
      status: 200,
      json: {
        start: WEEK_START,
        end: "2026-09-13",
        prevStart: "2026-08-31",
        nextStart: "2026-09-14",
        weekNumber: 37,
        days: days.map((day, i) => ({
          day,
          seconds: i === 0 ? 7200 : 0,
          pushState: i === 0 ? "pushed" : null,
        })),
        rows: [weekRowOf(NORTHWIND, "NW-1", chosen), weekRowOf(RIDGELINE, "RIDGE-1", chosen)],
        seconds: 7200,
      },
    }),
  );
}

/** Routed only by the tests that want it: a running timer changes the rail. */
async function stubNorthwindTimer(page: Page, chosen?: number): Promise<void> {
  await page.route("**/api/timer", (route) =>
    route.fulfill({
      status: 200,
      json: {
        running: {
          instanceId: NORTHWIND.id,
          instanceName: NORTHWIND.name,
          instancePosition: NORTHWIND.position,
          instanceColourSlot: NORTHWIND.slot,
          ...chosenOf(NORTHWIND, chosen, "instanceColourHue"),
          issueKey: "NW-1",
          startedAt: new Date(Date.now() - 600_000).toISOString(),
        },
        stopped: null,
      },
    }),
  );
}

const hueOf = (dot: Locator): Promise<string> =>
  dot.evaluate((el) => (el instanceof HTMLElement ? el.style.getPropertyValue("--h") : ""));

/** The details modal's header dot, opened from `source`. */
async function expectDetailsDot(
  page: Page,
  key: string,
  source: string,
  want: string,
): Promise<void> {
  const dot = page.locator(`dialog[aria-label="${key} details"] > div:first-child i`);
  expect(await hueOf(dot), `details opened from ${source}`).toBe(want);
  await page.keyboard.press("Escape");
  await expect(dot).toHaveCount(0);
}

/** Every paint site, Northwind's and Ridgeline's hue checked against `want`. */
async function expectEverySurface(
  page: Page,
  want: { northwind: string; ridgeline: string },
  chosen?: number,
): Promise<void> {
  const pairs = [
    [NORTHWIND, want.northwind],
    [RIDGELINE, want.ridgeline],
  ] as const;
  await page.goto("/today");
  await expect(page.getByRole("region", { name: "Pinned" }).getByText("NW-7")).toBeVisible();

  for (const [instance, hue] of pairs) {
    const heading = page
      .getByRole("heading", { name: instance.name, exact: true })
      .locator("..")
      .locator(".that-dot");
    expect(await hueOf(heading), `${instance.name} card heading`).toBe(hue);

    const railDot = page
      .locator("div:has(> [data-split-figure])", { hasText: instance.name })
      .locator(".that-dot");
    expect(await hueOf(railDot), `${instance.name} rail dot`).toBe(hue);
  }
  const segments = page.locator(".that-split-bar > span");
  expect(await hueOf(segments.nth(0)), "Northwind rail segment").toBe(want.northwind);
  expect(await hueOf(segments.nth(1)), "Ridgeline rail segment").toBe(want.ridgeline);

  const pinnedDot = page.getByRole("region", { name: "Pinned" }).locator(".that-dot");
  expect(await hueOf(pinnedDot), "pinned row").toBe(want.northwind);

  const offList = page.getByRole("region", { name: "Logged today, not on your list" });
  expect(await hueOf(offList.locator(".that-dot")), "off-list row").toBe(want.northwind);

  await page.getByRole("link", { name: "NW-1", exact: true }).click();
  await expectDetailsDot(page, "NW-1", "a Today card", want.northwind);

  await page.getByRole("link", { name: "NW-7", exact: true }).click();
  await expectDetailsDot(page, "NW-7", "a pinned row", want.northwind);

  await page.getByRole("button", { name: /Log time against NW-1,/ }).click();
  const entryDot = page.locator("that-entry-dialog dialog .that-dot");
  expect(await hueOf(entryDot), "entry dialog").toBe(want.northwind);
  await page.locator("that-entry-dialog dialog .that-key").click();
  await expectDetailsDot(page, "NW-1", "the entry dialog", want.northwind);
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Settings", exact: true }).click();
  for (const [instance, hue] of pairs) {
    const rowDot = page.locator("li", { hasText: instance.name }).locator("[data-row-dot]");
    expect(await hueOf(rowDot), `${instance.name} Settings row`).toBe(hue);
  }
  await page.keyboard.press("Escape");

  const panel = page.locator("that-issue-search");
  await page.getByRole("textbox", { name: "Search all instances" }).fill("capacity");
  await expect(panel.getByText("RIDGELINE-5140")).toBeVisible();
  for (const [instance, hue] of pairs) {
    const dot = panel.locator(`.that-dot[aria-label="${instance.name}"]`);
    expect(await hueOf(dot), `${instance.name} search group`).toBe(hue);
  }
  await panel.getByRole("link", { name: "NORTHWIND-5140", exact: true }).click();
  await expectDetailsDot(page, "NORTHWIND-5140", "a search result", want.northwind);

  await page.goto("/week");
  for (const [instance, hue] of pairs) {
    const dot = page.locator(`tbody .that-dot[aria-label="${instance.name}"]`);
    expect(await hueOf(dot), `${instance.name} Week row`).toBe(hue);
  }
  const weekRow = page.locator("tbody tr", { hasText: "NW-1" });
  await weekRow.getByRole("link", { name: "NW-1", exact: true }).click();
  await expectDetailsDot(page, "NW-1", "a Week row", want.northwind);
  await weekRow.getByRole("button", { name: /^NW-1, Mon 7,/ }).click();
  expect(
    await hueOf(page.locator("that-entry-dialog dialog .that-dot")),
    "entry dialog from Week",
  ).toBe(want.northwind);
  await page.keyboard.press("Escape");

  await page.getByRole("textbox", { name: "Add a ticket to this week", exact: true }).fill("capacity");
  await page.getByRole("button", { name: "Add NORTHWIND-5140 to this week", exact: true }).click();
  const added = page.locator("tbody tr", { hasText: "NORTHWIND-5140" }).locator(".that-dot");
  expect(await hueOf(added), "Week row added through search").toBe(want.northwind);

  await stubNorthwindTimer(page, chosen);
  await page.goto("/today");
  await page.locator("#rail-timer [data-details-key]").click();
  await expectDetailsDot(page, "NW-1", "the rail's running line", want.northwind);
  await page.locator("#rail-timer").getByRole("button", { name: "stop timer" }).click();
  await page.locator("that-stop-dialog dialog .that-key").click();
  await expectDetailsDot(page, "NW-1", "the stop dialog", want.northwind);
}

test("a dot keeps its slot's hue in a different order", async ({ page }) => {
  await stubReordered(page);
  await expectEverySurface(page, { northwind: "175", ridgeline: "265" });
});

test("a chosen hue reaches every surface", async ({ page }) => {
  await stubReordered(page, undefined, CHOSEN);
  await expectEverySurface(page, { northwind: String(CHOSEN), ridgeline: "265" }, CHOSEN);
});

test("hue 0 is a choice, not the slot, on every surface", async ({ page }) => {
  await stubReordered(page, undefined, 0);
  await expectEverySurface(page, { northwind: "0", ridgeline: "265" }, 0);
});

for (const [theme, card] of [
  ["light", "oklch(0.6 0.13"],
  ["dark", "oklch(0.72 0.12"],
] as const) {
  test(`a chosen hue keeps each surface's lightness and chroma, ${theme}`, async ({ page }) => {
    await page.addInitScript((t) => localStorage.setItem("theme", t), theme);
    await stubReordered(page, undefined, CHOSEN);
    await page.goto("/today");

    const headingDot = (name: string) =>
      page.getByRole("heading", { name, exact: true }).locator("..").locator(".that-dot");
    await expect(headingDot("Northwind")).toHaveCSS("background-color", `${card} 40)`);
    await expect(headingDot("Ridgeline")).toHaveCSS("background-color", `${card} 265)`);
    const railDot = page
      .locator("div:has(> [data-split-figure])", { hasText: "Northwind" })
      .locator(".that-dot");
    await expect(railDot).toHaveCSS("background-color", "oklch(0.7 0.13 40)");
    await expect(page.locator(".that-split-bar > span").first()).toHaveCSS(
      "background-color",
      "oklch(0.7 0.13 40)",
    );
  });
}

test("a pin and a running timer carry the hue where nothing else does", async ({ page }) => {
  // Northwind's group has no slot, so the entry dialog reads both from the pin;
  // it has no entries today, so the rail draws it from the running timer alone.
  await stubReordered(page, { ridgeline: RIDGELINE.slot, pin: NORTHWIND.slot }, CHOSEN);
  await page.route("**/api/entries**", (route) =>
    route.fulfill({
      status: 200,
      json: { today: DAY, entries: [entryOf(RIDGELINE, 2, "RIDGE-1")] },
    }),
  );
  await stubNorthwindTimer(page, CHOSEN);
  await page.goto("/today");

  const railDot = page
    .locator("div:has(> [data-split-figure])", { hasText: NORTHWIND.name })
    .locator(".that-dot");
  expect(await hueOf(railDot), "rail dot from the timer").toBe(String(CHOSEN));

  await page.getByRole("button", { name: /Log time against NW-7,/ }).click();
  const entryDot = page.locator("that-entry-dialog dialog .that-dot");
  expect(await hueOf(entryDot), "entry dialog from a pin").toBe(String(CHOSEN));
});

test("a cached group without a slot draws no dot", async ({ page }) => {
  await stubReordered(page, { ridgeline: RIDGELINE.slot });
  await page.goto("/today");
  await expect(page.getByRole("heading", { name: "Ridgeline", exact: true })).toBeVisible();

  const heading = (name: string) =>
    page.getByRole("heading", { name, exact: true }).locator("..").locator(".that-dot");
  await expect(heading("Northwind")).toHaveCount(0);
  await expect(heading("Ridgeline")).toHaveCount(1);
  await expect(page.getByRole("region", { name: "Pinned" }).getByText("NW-7")).toBeVisible();
  await expect(page.getByRole("region", { name: "Pinned" }).locator(".that-dot")).toHaveCount(0);
  await expect(
    page.locator("that-ticket-row[key='NW-1'][details-colour-slot]"),
  ).toHaveCount(0);
  await expect(
    page.locator("[instance-colour-slot='undefined'], [details-colour-slot='undefined']"),
  ).toHaveCount(0);
});
