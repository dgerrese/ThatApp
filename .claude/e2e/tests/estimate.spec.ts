import { expect, test, type Locator, type Page } from "@playwright/test";

const DAY = "2026-08-22";
const H = 3600;

interface Figures {
  instanceId: number;
  issueKey: string;
  estimateSeconds: number | null;
  inJiraSeconds: number;
  notPushedSeconds: number;
}

const figures = (jira: number, unpushed: number, estimate: number | null = 8 * H): Figures => ({
  instanceId: 1,
  issueKey: "WORK-412",
  estimateSeconds: estimate,
  inJiraSeconds: jira,
  notPushedSeconds: unpushed,
});

const entryOf = (pushState: string, seconds = 2700) => ({
  id: 7,
  instanceId: 1,
  instanceName: "Ridgeline",
  instancePosition: 0,
  issueKey: "WORK-412",
  day: DAY,
  startedAt: `${DAY}T09:15:00+02:00`,
  seconds,
  comment: "",
  pushState,
});

interface Stub {
  /** What GET /api/estimates answers; read at request time. */
  estimates: () => Figures[];
  /** Resolves when set, to hold the estimates route. */
  hold?: Promise<void>;
  estimatesStatus?: number;
  entries?: ReturnType<typeof entryOf>[];
  onPost?: () => void;
}

async function stub(page: Page, options: Stub): Promise<void> {
  await page.route("**/api/estimates", async (route) => {
    await options.hold;
    if (options.estimatesStatus !== undefined) {
      await route.fulfill({ status: options.estimatesStatus, json: { code: "x", message: "no" } });

      return;
    }
    await route.fulfill({ status: 200, json: { estimates: options.estimates() } });
  });
  await page.route("**/api/pins**", (route) => route.fulfill({ status: 200, json: [] }));
  await page.route("**/api/issues", (route) =>
    route.fulfill({
      status: 200,
      json: {
        instances: [
          {
            id: 1,
            name: "Ridgeline",
            error: null,
            issues: [
              {
                key: "WORK-412",
                summary: "Fix the CSV export encoding",
                status: "In Progress",
                url: "https://work.atlassian.net/browse/WORK-412",
              },
            ],
          },
        ],
      },
    }),
  );
  await page.route("**/api/entries**", async (route) => {
    const method = route.request().method();
    if (method === "POST") {
      options.onPost?.();
      await route.fulfill({ status: 201, json: entryOf("unpushed", 5400) });

      return;
    }
    await route.fulfill({ status: 200, json: { today: DAY, entries: options.entries ?? [] } });
  });
}

async function openFromToday(page: Page): Promise<void> {
  await page.goto("/today");
  await page.getByRole("button", { name: /Log time against WORK-412/ }).click();
}

/** Mounts a dialog for a ticket without a summary, scoped to a day, as the Week view does. */
async function openWithoutSummary(page: Page): Promise<void> {
  await page.goto("/today");
  await page.evaluate(async (day) => {
    await customElements.whenDefined("that-entry-dialog");
    const element = document.createElement("that-entry-dialog") as unknown as { ticket: unknown };
    element.ticket = {
      instanceId: 1,
      instanceName: "Ridgeline",
      issueKey: "WORK-412",
      summary: "",
      status: "",
      day,
    };
    document.body.append(element);
  }, DAY);
}

const dialog = (page: Page): Locator => page.locator("that-entry-dialog dialog");
const line = (page: Page): Locator => dialog(page).locator("that-estimate [data-line]");
const duration = (page: Page): Locator => dialog(page).getByLabel("Duration");
const wrap = (page: Page): Locator => dialog(page).locator("that-estimate [tabindex='0']");

async function top(locator: Locator): Promise<{ top: number; bottom: number }> {
  const box = await locator.boundingBox();
  if (box === null) throw new Error("no box");

  return { top: box.y, bottom: box.y + box.height };
}

test("the bar sits beneath the summary and moves as the duration changes", async ({ page }) => {
  await stub(page, { estimates: () => [figures(4.5 * H, H)] });
  await openFromToday(page);

  await duration(page).fill("1:30");
  await expect(line(page)).toHaveText("1h 00m left of the 8h 00m estimate");
  await page.getByRole("button", { name: "Fifteen minutes more" }).click();
  await page.getByRole("button", { name: "Fifteen minutes more" }).click();
  await expect(line(page)).toHaveText("0h 30m left of the 8h 00m estimate");
  await duration(page).fill("3:30");
  await expect(line(page)).toHaveText("1h 00m over the 8h 00m estimate");

  const summary = await top(dialog(page).locator("#that-entry-dialog-summary"));
  const bar = await top(dialog(page).locator("that-estimate"));
  expect(bar.top).toBeGreaterThanOrEqual(summary.bottom);
});

test("with no summary the bar sits beneath the header line", async ({ page }) => {
  await stub(page, { estimates: () => [] });
  await openWithoutSummary(page);

  await expect(dialog(page).locator("that-estimate")).toHaveText("No estimate read from Jira yet.");
  const day = await top(dialog(page).locator("#that-entry-dialog-day"));
  const bar = await top(dialog(page).locator("that-estimate"));
  expect(bar.top).toBeGreaterThanOrEqual(day.bottom);
});

for (const [state, jira, unpushed, legend] of [
  ["unpushed", 4.5 * H, H, "4h 30m in Jira, 0h 15m not pushed, 0h 45m this entry"],
  ["pushed", 4.5 * H, H, "3h 45m in Jira, 1h 00m not pushed, 0h 45m this entry"],
  ["dirty", 4.5 * H, 2 * H, "4h 30m in Jira, 1h 15m not pushed, 0h 45m this entry"],
] as const) {
  test(`editing a ${state} entry swaps its old contribution for this entry`, async ({ page }) => {
    await stub(page, { estimates: () => [figures(jira, unpushed)], entries: [entryOf(state)] });
    await openFromToday(page);
    await expect(wrap(page)).toBeVisible();
    await dialog(page).getByRole("button", { name: "Edit the 09:15 entry" }).click();
    await expect(wrap(page)).toHaveAttribute("aria-label", `Time logged: ${legend}.`);
  });
}

test("never read, and no estimate, each show their line and no bar", async ({ page }) => {
  await stub(page, { estimates: () => [] });
  await openFromToday(page);
  await expect(dialog(page).locator("that-estimate")).toHaveText("No estimate read from Jira yet.");
  await expect(dialog(page).locator("that-estimate [tabindex='0']")).toHaveCount(0);

  const second = await page.context().newPage();
  await stub(second, { estimates: () => [figures(H, 0, null)] });
  await openFromToday(second);
  await expect(dialog(second).locator("that-estimate")).toHaveText("No original estimate in Jira.");
  await expect(dialog(second).locator("that-estimate [tabindex='0']")).toHaveCount(0);
});

test("nothing shows before the figures land", async ({ page }) => {
  let release = (): void => undefined;
  const hold = new Promise<void>((resolve) => {
    release = resolve;
  });
  await stub(page, { estimates: () => [figures(H, 0)], hold });
  await openFromToday(page);

  await expect(dialog(page)).toBeVisible();
  await expect(dialog(page).locator("that-estimate")).toHaveText("");
  release();
  await expect(line(page)).toHaveText("7h 00m left of the 8h 00m estimate");
});

test("the legend opens on hover and on keyboard focus", async ({ page }) => {
  await stub(page, { estimates: () => [figures(4.5 * H, H)] });
  await openFromToday(page);
  const tip = dialog(page).locator("that-estimate that-tooltip");

  await expect(wrap(page)).toHaveAttribute(
    "aria-label",
    "Time logged: 4h 30m in Jira, 1h 00m not pushed, 0h 00m this entry.",
  );
  await wrap(page).hover();
  await expect(tip).toBeVisible();
  await expect(tip).toContainText("4h 30m in Jira");
  await expect(tip).toContainText("1h 00m not pushed");
  await expect(tip).toContainText("0h 00m this entry");

  const trigger = await wrap(page).boundingBox();
  const shown = await tip.boundingBox();
  expect(Math.abs((shown?.x ?? -99) - (trigger?.x ?? 99))).toBeLessThanOrEqual(1);

  await page.mouse.move(0, 0);
  await expect(tip).toBeHidden();
  await duration(page).focus();
  for (let i = 0; i < 8 && !(await wrap(page).evaluate((el) => el === document.activeElement)); i++)
    await page.keyboard.press("Shift+Tab");
  await expect(wrap(page)).toBeFocused();
  await expect(tip).toBeVisible();
  await expect(tip).toContainText("4h 30m in Jira");
});

test("saving re-reads the figures", async ({ page }) => {
  let posted = false;
  await stub(page, {
    estimates: () => [figures(4.5 * H, posted ? 3 * H : H)],
    onPost: () => {
      posted = true;
    },
  });
  await openFromToday(page);
  await expect(line(page)).toHaveText("2h 30m left of the 8h 00m estimate");
  await duration(page).fill("1:30");
  await dialog(page).getByRole("button", { name: "Add entry" }).click();
  await expect(line(page)).toHaveText("0h 30m left of the 8h 00m estimate");
});

test("the entries draw while the figures are held, and when they fail", async ({ page }) => {
  let release = (): void => undefined;
  const hold = new Promise<void>((resolve) => {
    release = resolve;
  });
  await stub(page, { estimates: () => [], hold, entries: [entryOf("unpushed")] });
  await openFromToday(page);
  await expect(dialog(page).locator("ul > li")).toHaveCount(1);
  release();

  const failing = await page.context().newPage();
  await stub(failing, { estimates: () => [], estimatesStatus: 500, entries: [entryOf("unpushed")] });
  await openFromToday(failing);
  await expect(dialog(failing).locator("ul > li")).toHaveCount(1);
  await expect(dialog(failing).locator("that-estimate")).toHaveText("");
  await expect(dialog(failing).locator("that-alert")).toHaveCount(0);
});

for (const scheme of ["dark", "light"] as const) {
  test(`the bar matches the drawing in ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await stub(page, { estimates: () => [figures(6 * H, H)] });
    await openFromToday(page);
    await duration(page).fill("2:30");
    await expect(line(page)).toContainText("over the 8h 00m estimate");
    await page.mouse.move(0, 0);

    const host = dialog(page).locator("that-estimate");
    const read = (selector: string, props: string[]) =>
      host.locator(selector).first().evaluate(
        (el, names) => {
          const s = getComputedStyle(el);
          const box = el.getBoundingClientRect();

          return {
            ...Object.fromEntries(names.map((n) => [n, s.getPropertyValue(n)])),
            h: box.height,
            w: box.width,
          };
        },
        props,
      );

    const bar = await read(".est-bar", ["border-radius", "background-color"]);
    expect(bar.h).toBe(9);
    expect(bar["border-radius"]).toBe("9999px");
    const outline = await read(".est-outline", ["border-top-width", "border-top-left-radius", "border-top-right-radius", "border-top-color"]);
    expect(outline.h).toBe(15);
    expect(outline["border-top-width"]).toBe("2px");
    expect(outline["border-top-left-radius"]).toBe("0px");
    expect(outline["border-top-right-radius"]).toBe("6px");
    expect(outline["border-top-color"]).toBe(
      scheme === "dark" ? "oklch(0.72 0.17 25)" : "oklch(0.49 0.19 25)",
    );
    const mark = await read(".est-mark", ["width", "background-color"]);
    expect([mark.w, mark.h]).toEqual([2, 19]);
    expect(mark["background-color"]).toBe(
      scheme === "dark" ? "oklch(0.962 0.005 70)" : "oklch(0.195 0.009 55)",
    );
    const text = await read("[data-line]", ["font-size", "line-height", "color"]);
    expect(text["font-size"]).toBe("13px");
    expect(text["line-height"]).toBe("normal");
    expect(text.color).toBe(scheme === "dark" ? "oklch(0.725 0.012 55)" : "oklch(0.465 0.01 55)");
    const over = await read(".est-over", ["font-weight", "color"]);
    expect(over["font-weight"]).toBe("700");
    expect(over.color).toBe(outline["border-top-color"]);

    const hostBox = await host.boundingBox();
    const wrapBox = await wrap(page).boundingBox();
    const lineBox = await line(page).boundingBox();
    const summary = await dialog(page).locator("#that-entry-dialog-summary").boundingBox();
    expect(Math.round((hostBox?.y ?? 0) - ((summary?.y ?? 0) + (summary?.height ?? 0)))).toBe(10);
    expect(Math.round((lineBox?.y ?? 0) - ((wrapBox?.y ?? 0) + (wrapBox?.height ?? 0)))).toBe(6);

    const segments = await host.locator(".est-seg").evaluateAll((els) =>
      els.map((el) => [el.getAttribute("data-part"), getComputedStyle(el).backgroundColor]),
    );
    expect([...new Set(segments.map(([part]) => part))]).toEqual(["jira", "unpushed", "this"]);
    for (const [, colour] of segments) expect(colour).not.toBe("rgba(0, 0, 0, 0)");
  });
}

test("the outline starts at the estimate, covers the excess and runs 2px past the bar", async ({
  page,
}) => {
  await stub(page, { estimates: () => [figures(6 * H, H)] });
  await openFromToday(page);
  await duration(page).fill("2:30");
  await expect(line(page)).toContainText("over the 8h 00m estimate");

  const host = dialog(page).locator("that-estimate");
  const bar = await host.locator(".est-bar").boundingBox();
  const outline = await host.locator(".est-outline").boundingBox();
  if (bar === null || outline === null) throw new Error("no box");
  const total = 9.5;
  expect(outline.x - bar.x).toBeCloseTo((8 / total) * bar.width, 0);
  expect(outline.width).toBeCloseTo((1.5 / total) * bar.width + 2, 0);
  expect(outline.y - bar.y).toBe(-3);
  expect(outline.height).toBe(15);
});

const stopFigures = (instanceId: number, estimate: number | null, jira: number, unpushed: number) => ({
  instanceId,
  issueKey: "NW-812",
  estimateSeconds: estimate,
  inJiraSeconds: jira,
  notPushedSeconds: unpushed,
});

async function openStopDialog(
  page: Page,
  options: { runSeconds: number; estimates: Figures[] },
): Promise<void> {
  const startedAt = new Date(Date.now() - options.runSeconds * 1000).toISOString();
  await page.route("**/api/timer", (route) =>
    route.fulfill({
      status: 200,
      json: {
        running: {
          instanceId: 2,
          instanceName: "Northwind",
          instancePosition: 1,
          issueKey: "NW-812",
          startedAt,
        },
        stopped: null,
      },
    }),
  );
  await page.route("**/api/estimates", (route) =>
    route.fulfill({ status: 200, json: { estimates: options.estimates } }),
  );
  await page.route("**/api/pins**", (route) => route.fulfill({ status: 200, json: [] }));
  await page.route("**/api/issues", (route) =>
    route.fulfill({ status: 200, json: { instances: [] } }),
  );
  await page.route("**/api/entries**", (route) =>
    route.fulfill({ status: 200, json: { today: DAY, entries: [] } }),
  );
  await page.goto("/today");
  await page.locator("#rail-timer").getByRole("button", { name: "stop timer" }).click();
}

const stopDialog = (page: Page): Locator => page.locator("that-stop-dialog dialog");
const stopBar = (page: Page): Locator => stopDialog(page).locator("that-estimate");
const thirdPart = (page: Page): Locator => stopBar(page).locator("[data-key]").nth(2);
const both = [stopFigures(1, H, 0, 0), stopFigures(2, 8 * H, 4.5 * H, H)];

test.describe("the stop dialog's bar", () => {
  test("the bar uses the running timer's instance", async ({ page }) => {
    await openStopDialog(page, { runSeconds: 1200, estimates: both });
    await expect(stopBar(page).locator("[data-line]")).toHaveText(
      "2h 00m left of the 8h 00m estimate",
    );
  });

  test("it shows the primary amount and follows the other Log button", async ({ page }) => {
    await openStopDialog(page, { runSeconds: 1200, estimates: both });
    await expect(thirdPart(page)).toHaveText("0h 30m this run");

    await stopDialog(page).getByRole("button", { name: "Log 0:15" }).hover();
    await expect(thirdPart(page)).toHaveText("0h 15m this run");
    await page.mouse.move(0, 0);
    await expect(thirdPart(page)).toHaveText("0h 30m this run");

    await stopDialog(page).getByRole("button", { name: "Log 0:15" }).focus();
    await expect(thirdPart(page)).toHaveText("0h 15m this run");
  });

  test("Discard run leaves the bar on the primary", async ({ page }) => {
    await openStopDialog(page, { runSeconds: 420, estimates: both });
    await expect(thirdPart(page)).toHaveText("0h 15m this run");
    await stopDialog(page).getByRole("button", { name: "Discard run" }).hover();
    await expect(thirdPart(page)).toHaveText("0h 15m this run");
  });

  test("its line has the drawing's 13px, normal leading", async ({ page }) => {
    await openStopDialog(page, { runSeconds: 1200, estimates: both });
    const style = await stopBar(page)
      .locator("[data-line]")
      .evaluate((el) => ({ size: getComputedStyle(el).fontSize, leading: getComputedStyle(el).lineHeight }));
    expect(style).toEqual({ size: "13px", leading: "normal" });
  });

  test("it sits beneath the run line", async ({ page }) => {
    await openStopDialog(page, { runSeconds: 1200, estimates: both });
    await expect(thirdPart(page)).toHaveText("0h 30m this run");
    const ran = await top(stopDialog(page).getByText(/ran/).first());
    const bar = await top(stopBar(page));
    expect(bar.top).toBeGreaterThanOrEqual(ran.bottom);
  });

  test("never read and no estimate: the line only", async ({ page }) => {
    await openStopDialog(page, { runSeconds: 1200, estimates: [] });
    await expect(stopBar(page)).toHaveText("No estimate read from Jira yet.");
    await expect(stopBar(page).locator("[tabindex='0']")).toHaveCount(0);
  });
});

const rowOf = (page: Page, key: string): Locator =>
  page.locator(`that-ticket-row[key="${key}"]`).first();
const miniOf = (page: Page, key: string): Locator =>
  rowOf(page, key).locator("that-estimate-mini [tabindex='0']");
const miniTip = (page: Page, key: string): Locator =>
  rowOf(page, key).locator("that-estimate-mini that-tooltip");

const forTicket = (
  key: string,
  estimate: number | null,
  jira: number,
  unpushed: number,
): Figures => ({
  instanceId: 1,
  issueKey: key,
  estimateSeconds: estimate,
  inJiraSeconds: jira,
  notPushedSeconds: unpushed,
});

const pinOf = (key: string) => ({
  id: 501,
  instanceId: 1,
  instanceName: "Ridgeline",
  instancePosition: 0,
  key,
  summary: "Roll the on-call schedule forward",
  status: "To Do",
  url: `https://work.atlassian.net/browse/${key}`,
  error: null,
});

test.describe("Today's rows draw the small bar", () => {
  test("every Today row with an estimate has the bar, the others none", async ({ page }) => {
    await stub(page, {
      estimates: () => [
        forTicket("WORK-412", 8 * H, 2 * H, 0),
        forTicket("WORK-413", null, H, 0),
        forTicket("WORK-900", 4 * H, 5 * H, 0),
        forTicket("WORK-777", 3 * H, H, 0),
      ],
      entries: [{ ...entryOf("unpushed"), id: 8, issueKey: "WORK-777" }],
    });
    await page.route("**/api/pins**", (route) =>
      route.fulfill({ status: 200, json: [pinOf("WORK-900")] }),
    );
    await page.route("**/api/issues/search**", (route) =>
      route.fulfill({
        status: 200,
        json: {
          results: [{ ...pinOf("WORK-777"), instanceId: 1, summary: "Off the list", status: "To Do" }],
          failures: [],
        },
      }),
    );
    await page.route("**/api/issues", (route) =>
      route.fulfill({
        status: 200,
        json: {
          instances: [
            {
              id: 1,
              name: "Ridgeline",
              error: null,
              issues: ["WORK-412", "WORK-413", "WORK-414"].map((key) => ({
                key,
                summary: `Summary of ${key}`,
                status: "In Progress",
                url: `https://work.atlassian.net/browse/${key}`,
              })),
            },
          ],
        },
      }),
    );
    await page.goto("/today");

    await expect(rowOf(page, "WORK-777")).toBeVisible();
    for (const key of ["WORK-412", "WORK-900", "WORK-777"]) {
      await expect(miniOf(page, key)).toHaveCount(1);
    }
    await expect(miniOf(page, "WORK-900")).toHaveAttribute(
      "aria-label",
      "5h 00m logged, 1h 00m over the 4h 00m estimate.",
    );
    await expect(rowOf(page, "WORK-900").locator("[data-over]")).toHaveCount(1);
    await expect(rowOf(page, "WORK-412").locator("[data-over]")).toHaveCount(0);
    for (const key of ["WORK-413", "WORK-414"]) {
      await expect(rowOf(page, key)).toBeVisible();
      await expect(rowOf(page, key).locator("that-estimate-mini [tabindex]")).toHaveCount(0);
    }
  });

  test("the bar's tooltip and name give the logged time and the distance", async ({ page }) => {
    await stub(page, { estimates: () => [figures(4.5 * H, H)] });
    await page.goto("/today");
    const mini = miniOf(page, "WORK-412");
    const tip = miniTip(page, "WORK-412");

    await expect(mini).toHaveAttribute(
      "aria-label",
      "5h 30m logged, 2h 30m left of the 8h 00m estimate.",
    );
    await mini.hover();
    await expect(tip).toBeVisible();
    await expect(tip).toHaveText("5h 30m logged · 2h 30m left of the 8h 00m estimate");
    await page.mouse.move(0, 0);
    await expect(tip).toBeHidden();

    await mini.focus();
    await expect(tip).toBeVisible();
    await expect(tip).toHaveText("5h 30m logged · 2h 30m left of the 8h 00m estimate");
  });

  test("adding the bar leaves the row on one line", async ({ page }) => {
    await stub(page, { estimates: () => [figures(4.5 * H, H)] });
    await page.goto("/today");
    await expect(miniOf(page, "WORK-412")).toBeVisible();
    const centre = async (locator: Locator): Promise<number> => {
      const box = await locator.boundingBox();
      if (box === null) throw new Error("no box");

      return box.y + box.height / 2;
    };
    const row = rowOf(page, "WORK-412");
    const summary = await centre(row.locator("[id^='that-sum-']"));
    const figure = await centre(row.getByRole("button", { name: /Log time against/ }));
    const action = await centre(row.locator("td.c-act button").first());
    expect(Math.abs(summary - figure)).toBeLessThanOrEqual(1);
    expect(Math.abs(summary - action)).toBeLessThanOrEqual(1);
  });

  test("logging time moves the bar without a refresh", async ({ page }) => {
    let posted = false;
    await stub(page, {
      estimates: () => [figures(4.5 * H, posted ? 3 * H : H)],
      onPost: () => {
        posted = true;
      },
    });
    await page.goto("/today");
    const tip = miniTip(page, "WORK-412");
    await expect(tip).toHaveText("5h 30m logged · 2h 30m left of the 8h 00m estimate");

    const trigger = rowOf(page, "WORK-412").getByRole("button", { name: /Log time against/ });
    await trigger.click();
    await duration(page).fill("1:30");
    await dialog(page).getByRole("button", { name: "Add entry" }).click();

    await expect(tip).toHaveText("7h 30m logged · 0h 30m left of the 8h 00m estimate");
    await page.keyboard.press("Escape");
    await expect(dialog(page)).toBeHidden();
    await expect(trigger).toBeFocused();
  });
});

test.describe("Today keeps its bars while the figures are in flight", () => {
  const refreshButton = (page: Page): Locator => page.getByRole("button", { name: "Refresh" });
  const A = "5h 30m logged · 2h 30m left of the 8h 00m estimate";
  const B = "7h 00m logged · 1h 00m left of the 8h 00m estimate";

  /** Answers GET /api/estimates in call order; each answer waits for its gate. */
  async function gated(page: Page, answers: Figures[][], gates: Promise<void>[]): Promise<void> {
    let call = 0;
    await page.route("**/api/estimates", async (route) => {
      const mine = call++;
      await gates[mine];
      await route.fulfill({ status: 200, json: { estimates: answers[mine] ?? [] } });
    });
  }

  test("a refresh redraws the rows without blanking their bars", async ({ page }) => {
    let release = (): void => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await stub(page, { estimates: () => [] });
    await gated(page, [[figures(4.5 * H, H)], [figures(4.5 * H, H)]], [Promise.resolve(), held]);
    await page.goto("/today");
    await expect(miniTip(page, "WORK-412")).toHaveText(A);

    await refreshButton(page).click();
    await expect(refreshButton(page)).toBeEnabled();
    await expect(miniOf(page, "WORK-412")).toHaveCount(1);
    await expect(miniTip(page, "WORK-412")).toHaveText(A);
    release();
  });

  test("an older answer that lands last does not overwrite a newer one", async ({ page }) => {
    let release = (): void => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await stub(page, { estimates: () => [] });
    await gated(page, [[figures(4.5 * H, H)], [figures(6 * H, H)]], [held, Promise.resolve()]);
    await page.goto("/today");
    await expect(rowOf(page, "WORK-412")).toBeVisible();

    await refreshButton(page).click();
    await expect(miniTip(page, "WORK-412")).toHaveText(B);
    release();
    await page.waitForTimeout(300);
    await expect(miniTip(page, "WORK-412")).toHaveText(B);
  });

  test("rows that arrive after the figures did still get their bars", async ({ page }) => {
    let release = (): void => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await stub(page, { estimates: () => [figures(4.5 * H, H)] });
    await page.route("**/api/issues", async (route) => {
      await held;
      await route.fallback();
    });
    const landed = page.waitForResponse("**/api/estimates");
    await page.goto("/today", { waitUntil: "commit" });
    await landed;
    release();
    await expect(miniTip(page, "WORK-412")).toHaveText(A);
  });
});

test.describe("Week's rows draw the small bar", () => {
  const START = "2026-09-07";
  const cells = (seconds: number) =>
    Array.from({ length: 7 }, (_, i) => ({
      seconds: i === 0 ? seconds : 0,
      pushState: i === 0 && seconds > 0 ? "pushed" : null,
    }));
  const weekRow = (key: string) => ({
    instanceId: 1,
    instanceName: "Ridgeline",
    instancePosition: 0,
    issueKey: key,
    summary: `Summary of ${key}`,
    url: `https://work.atlassian.net/browse/${key}`,
    cells: cells(2 * H),
    seconds: 2 * H,
  });

  async function openWeek(page: Page, estimates: () => Figures[] | number): Promise<void> {
    await page.route("**/api/estimates", (route) => {
      const answer = estimates();
      if (typeof answer === "number") {
        return route.fulfill({ status: answer, json: { code: "x", message: "no" } });
      }

      return route.fulfill({ status: 200, json: { estimates: answer } });
    });
    await page.route("**/api/entries**", (route) =>
      route.fulfill({ status: 200, json: { today: START, entries: [] } }),
    );
    await page.route("**/api/week**", (route) =>
      route.fulfill({
        status: 200,
        json: {
          start: START,
          end: "2026-09-13",
          prevStart: "2026-08-31",
          nextStart: "2026-09-14",
          weekNumber: 37,
          days: [0, 1, 2, 3, 4, 5, 6].map((i) => ({
            day: `2026-09-${String(7 + i).padStart(2, "0")}`,
            seconds: i === 0 ? 4 * H : 0,
            pushState: i === 0 ? "pushed" : null,
          })),
          rows: [weekRow("WORK-412"), weekRow("WORK-413")],
          seconds: 4 * H,
        },
      }),
    );
    await page.goto("/week");
  }

  const totalCell = (page: Page, key: string): Locator =>
    page.locator("tbody tr", { hasText: key }).locator("td").last();
  const weekMini = (page: Page, key: string): Locator =>
    totalCell(page, key).locator("that-estimate-mini [tabindex='0']");

  test("Week's bar sits beneath the row total, right-aligned with it", async ({ page }) => {
    await openWeek(page, () => [figures(4.5 * H, H)]);
    const mini = weekMini(page, "WORK-412");
    await expect(mini).toBeVisible();
    await expect(weekMini(page, "WORK-413")).toHaveCount(0);

    const cell = totalCell(page, "WORK-412");
    const figure = await cell.evaluate((td) => {
      const range = document.createRange();
      range.selectNodeContents(td.firstChild as Node);
      const box = range.getBoundingClientRect();

      return { right: box.right, bottom: box.bottom };
    });
    const bar = await cell.locator("that-estimate-mini").boundingBox();
    const row = await page.locator("tbody tr", { hasText: "WORK-412" }).boundingBox();
    if (bar === null || row === null) throw new Error("no box");
    expect(Math.abs(bar.x + bar.width - figure.right)).toBeLessThanOrEqual(1);
    expect(bar.width).toBe(72);
    expect(bar.y).toBeGreaterThanOrEqual(figure.bottom);
    expect(row.height).toBe(58);
    expect(
      await mini.evaluate((el) => {
        const s = getComputedStyle(el);

        return [s.marginTop, s.paddingTop, s.paddingBottom];
      }),
    ).toEqual(["0px", "2px", "2px"]);
    await expect(mini).toHaveAttribute(
      "aria-label",
      "5h 30m logged, 2h 30m left of the 8h 00m estimate.",
    );
  });

  test("new figures repaint the bar, and a failed read keeps the last ones", async ({ page }) => {
    let answer: Figures[] | number = [figures(4.5 * H, H)];
    await openWeek(page, () => answer);
    const mini = weekMini(page, "WORK-412");
    await expect(mini).toHaveAttribute("aria-label", /^5h 30m logged/);

    answer = [figures(5 * H, H)];
    await page.getByRole("button", { name: "Refresh" }).click();
    await expect(mini).toHaveAttribute("aria-label", /^6h 00m logged/);

    answer = 500;
    await page.getByRole("button", { name: "Refresh" }).click();
    await expect(page.getByRole("button", { name: "Refresh" })).toBeEnabled();
    await expect(mini).toHaveAttribute("aria-label", /^6h 00m logged/);
  });
});
