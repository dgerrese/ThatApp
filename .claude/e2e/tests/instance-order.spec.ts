import { expect, test, type Locator, type Page } from "@playwright/test";

/**
 * #28: the owner sets the order of the instances in Settings, by pointer or by
 * keyboard. The order is saved at once and every list on Today follows it.
 */
const DAY = "2026-12-17";

interface Named {
  id: number;
  name: string;
  slot: number;
  key: string;
}

const RIDGELINE: Named = { id: 1, name: "Ridgeline", slot: 0, key: "RID" };
const NORTHWIND: Named = { id: 2, name: "Northwind", slot: 1, key: "NOR" };
const LAKESIDE: Named = { id: 3, name: "Lakeside", slot: 2, key: "LAK" };
const HARBOUR: Named = { id: 4, name: "Harbour", slot: 3, key: "HAR" };
const FOUR = [RIDGELINE, NORTHWIND, LAKESIDE, HARBOUR];
const ORIGINAL = FOUR.map((instance) => instance.name);

const instanceOf = (instance: Named) => ({
  id: instance.id,
  name: instance.name,
  siteUrl: `https://${instance.name.toLowerCase()}.atlassian.net`,
  apiBaseUrl: "https://api.atlassian.com/ex/jira/abc",
  email: "dion@this.nl",
  createdAt: "2026-09-01T09:00:00Z",
  colourSlot: instance.slot,
});

const entryOf = (instance: Named, position: number, id: number, issueKey: string) => ({
  id,
  instanceId: instance.id,
  instanceName: instance.name,
  instancePosition: position,
  instanceColourSlot: instance.slot,
  issueKey,
  day: DAY,
  startedAt: `${DAY}T09:00:00+01:00`,
  seconds: 1800,
  comment: "",
  pushState: "unpushed",
});

interface Stub {
  puts: number[][];
  order: Named[];
}

async function stubOrderedInstances(
  page: Page,
  {
    putStatus = 204,
    instances = FOUR,
    entries = () => [],
    putAnswered,
    deleteAnswered,
    addedDuringSave,
    runningOn,
    created,
  }: {
    putStatus?: number;
    instances?: Named[];
    entries?: (order: Named[]) => unknown[];
    // The PUT holds its answer until this settles, so a test can act mid-save.
    putAnswered?: Promise<void>;
    // The DELETE holds its answer until this settles; the instance is gone at once.
    deleteAnswered?: Promise<void>;
    // Another session adds this instance just before the PUT arrives, so the PUT names too few.
    addedDuringSave?: Named;
    // A timer runs on this instance, its position read from the current order.
    runningOn?: Named;
    // A POST stores this instance at once and holds its answer until `answered` settles.
    created?: { instance: Named; answered: Promise<void> };
  } = {},
): Promise<Stub> {
  const stub: Stub = { puts: [], order: [...instances] };

  await page.route("**/api/instances", async (route) => {
    if (route.request().method() === "POST" && created) {
      stub.order = [...stub.order, created.instance];
      await created.answered;

      return route.fulfill({ status: 201, json: instanceOf(created.instance) });
    }

    return route.fulfill({
      status: 200,
      json: { instances: stub.order.map(instanceOf), nextColourSlot: 4 },
    });
  });
  await page.route("**/api/instances/order", async (route) => {
    const { ids } = route.request().postDataJSON() as { ids: number[] };
    stub.puts.push(ids);
    if (addedDuringSave) {
      stub.order = [...stub.order, addedDuringSave];
      return route.fulfill({
        status: 400,
        json: {
          code: "invalid_order",
          message: "the order must name every instance exactly once",
        },
      });
    }
    // The server stores the order when the request arrives; only the answer is held.
    if (putStatus === 204) {
      stub.order = ids.flatMap((id) => stub.order.filter((instance) => instance.id === id));
    }
    await putAnswered;
    if (putStatus === 204) return route.fulfill({ status: 204 });

    return route.fulfill({
      status: putStatus,
      json: { code: "store_failed", message: "could not store the instance order" },
    });
  });
  await page.route("**/api/instances/*", async (route) => {
    if (route.request().method() !== "DELETE") return route.fallback();
    const id = Number(new URL(route.request().url()).pathname.split("/").pop());
    stub.order = stub.order.filter((instance) => instance.id !== id);
    await deleteAnswered;

    return route.fulfill({ status: 204 });
  });
  await page.route("**/api/issues", (route) =>
    route.fulfill({
      status: 200,
      json: {
        instances: stub.order.map((instance) => ({
          id: instance.id,
          name: instance.name,
          colourSlot: instance.slot,
          issues: [
            {
              key: `${instance.key}-1`,
              summary: `${instance.name} work`,
              status: "In Progress",
              url: `https://x.atlassian.net/browse/${instance.key}-1`,
            },
          ],
          error: null,
        })),
      },
    }),
  );
  await page.route("**/api/issues/*/*", (route) => {
    const key = new URL(route.request().url()).pathname.split("/").pop() ?? "";

    return route.fulfill({
      status: 200,
      json: {
        instanceId: LAKESIDE.id,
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
  await page.route("**/api/pins**", (route) => route.fulfill({ status: 200, json: [] }));
  await page.route("**/api/entries**", (route) =>
    route.fulfill({
      status: 200,
      json: { today: DAY, entries: entries(stub.order) },
    }),
  );
  await page.route("**/api/timer", (route) => {
    if (route.request().method() !== "GET") return route.fallback();

    const running = runningOn && {
      instanceId: runningOn.id,
      instanceName: runningOn.name,
      instancePosition: stub.order.indexOf(runningOn),
      instanceColourSlot: runningOn.slot,
      issueKey: `${runningOn.key}-1`,
      startedAt: new Date(Date.now() - 600_000).toISOString(),
    };

    return route.fulfill({ status: 200, json: { running: running ?? null, stopped: null } });
  });

  return stub;
}

const settings = (page: Page): Locator => page.getByRole("dialog", { name: "Settings" });
const list = (page: Page): Locator => settings(page).locator("ul:has(> li[data-instance-id])");
const live = (page: Page): Locator => settings(page).locator("[data-reorder-live]");
const grip = (page: Page, name: string): Locator =>
  page.getByRole("button", { name: `Move ${name}`, exact: true });
const rowOf = (page: Page, name: string): Locator =>
  settings(page).locator("li[data-instance-id]", { hasText: name });

const rowNames = (page: Page): Promise<string[]> =>
  settings(page).locator("li[data-instance-id] [data-row-name]").allTextContents();

async function openSettings(page: Page, count = 4): Promise<void> {
  await page.setViewportSize({ width: 1000, height: 900 });
  await page.goto("/");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(settings(page).locator("li[data-instance-id]")).toHaveCount(count);
}

/** Every child of the list is an instance row: putBack appends rows to it. */
async function expectOnlyRows(page: Page): Promise<void> {
  await expect(list(page).locator(":scope > :not(li[data-instance-id])")).toHaveCount(0);
}

async function boxOf(locator: Locator): Promise<{ x: number; y: number; width: number; height: number }> {
  const box = await locator.boundingBox();
  if (!box) throw new Error("no box: the element is not rendered");

  return box;
}

test("a pointer drag moves Lakeside first and saves once", async ({ page }) => {
  const stub = await stubOrderedInstances(page);
  await openSettings(page);

  const handle = await boxOf(grip(page, "Lakeside"));
  const lakesideY = (await boxOf(rowOf(page, "Lakeside"))).y;
  const harbourY = (await boxOf(rowOf(page, "Harbour"))).y;
  const ridgeline = await boxOf(rowOf(page, "Ridgeline"));

  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2 + 2);

  const gap = list(page).locator("[data-reorder-gap]");
  // The gap takes the row's old place, and the row left the flow: nothing below moved.
  expect(Math.abs((await boxOf(gap)).y - lakesideY)).toBeLessThanOrEqual(1);
  expect(Math.abs((await boxOf(rowOf(page, "Harbour"))).y - harbourY)).toBeLessThanOrEqual(1);

  await page.mouse.move(handle.x + handle.width / 2, ridgeline.y + ridgeline.height / 4, {
    steps: 8,
  });
  await expect(rowOf(page, "Lakeside")).toHaveAttribute("data-lifted", "");
  await expect(list(page).locator(":scope > li").first()).toHaveAttribute("data-reorder-gap", "");

  await page.mouse.up();
  await expect(list(page).locator("[data-lifted]")).toHaveCount(0);
  expect(await rowNames(page)).toEqual(["Lakeside", "Ridgeline", "Northwind", "Harbour"]);
  await expect(live(page)).toHaveText("Lakeside dropped at position 1 of 4.");
  expect(stub.puts).toEqual([[3, 1, 2, 4]]);
  await expectOnlyRows(page);
});

test("a click on a handle saves nothing", async ({ page }) => {
  const stub = await stubOrderedInstances(page);
  await openSettings(page);

  await grip(page, "Lakeside").click();

  await expect(list(page).locator("[data-lifted]")).toHaveCount(0);
  expect(await rowNames(page)).toEqual(ORIGINAL);
  expect(stub.puts).toEqual([]);
});

test("the keyboard moves a row and every step is announced", async ({ page }) => {
  const stub = await stubOrderedInstances(page);
  await openSettings(page);
  await expect(rowOf(page, "Lakeside").locator("[data-row-grip]")).toHaveAccessibleName(
    "Move Lakeside",
  );
  await grip(page, "Lakeside").focus();

  await page.keyboard.press("ArrowUp");
  expect(await rowNames(page)).toEqual(ORIGINAL);
  await expect(live(page)).toHaveText("");

  await page.keyboard.press("Space");
  // One press, one lift: a keydown lift as well as the click's would drop it again.
  await expect(list(page).locator("[data-lifted]")).toHaveCount(1);
  await expect(rowOf(page, "Lakeside")).toHaveAttribute("data-lifted", "");
  await expect(live(page)).toHaveText(
    "Lakeside lifted, position 3 of 4. Arrow keys move it, Space or Enter drops it, Escape cancels.",
  );

  await page.keyboard.press("ArrowUp");
  await expect(live(page)).toHaveText("Lakeside moved to position 2 of 4.");
  await page.keyboard.press("ArrowUp");
  await expect(live(page)).toHaveText("Lakeside moved to position 1 of 4.");
  await page.keyboard.press("ArrowUp");
  await expect(live(page)).toHaveText("Lakeside is already first.");

  await page.keyboard.press("Enter");
  await expect(live(page)).toHaveText("Lakeside dropped at position 1 of 4.");
  await expect(list(page).locator("[data-lifted]")).toHaveCount(0);
  expect(await rowNames(page)).toEqual(["Lakeside", "Ridgeline", "Northwind", "Harbour"]);
  expect(stub.puts).toEqual([[3, 1, 2, 4]]);
  await expect(grip(page, "Lakeside")).toBeFocused();
});

test("already last", async ({ page }) => {
  await stubOrderedInstances(page);
  await openSettings(page);
  await grip(page, "Harbour").focus();

  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowDown");

  await expect(live(page)).toHaveText("Harbour is already last.");
  expect(await rowNames(page)).toEqual(ORIGINAL);
});

test("Enter lifts and Space drops", async ({ page }) => {
  const stub = await stubOrderedInstances(page);
  await openSettings(page);
  await grip(page, "Lakeside").focus();

  await page.keyboard.press("Enter");
  await expect(list(page).locator("[data-lifted]")).toHaveCount(1);
  await expect(live(page)).toHaveText(
    "Lakeside lifted, position 3 of 4. Arrow keys move it, Space or Enter drops it, Escape cancels.",
  );

  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Space");

  await expect(live(page)).toHaveText("Lakeside dropped at position 2 of 4.");
  await expect(list(page).locator("[data-lifted]")).toHaveCount(0);
  expect(stub.puts).toEqual([[1, 3, 2, 4]]);
});

test("Escape puts the row back; a second Escape closes Settings", async ({ page }) => {
  const stub = await stubOrderedInstances(page);
  await openSettings(page);
  await grip(page, "Lakeside").focus();

  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Escape");

  await expect(live(page)).toHaveText("Lakeside back at position 3 of 4. Nothing changed.");
  expect(await rowNames(page)).toEqual(ORIGINAL);
  expect(stub.puts).toEqual([]);
  await expect(settings(page)).toBeVisible();
  await expect(grip(page, "Lakeside")).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(settings(page)).toBeHidden();
});

test("from a Tab-reached handle, one Escape cancels and a second closes Settings", async ({
  page,
}) => {
  await stubOrderedInstances(page);
  await openSettings(page);
  await page.getByRole("button", { name: "Remove Northwind" }).focus();
  // Tab gives keyboard focus, so the handle's tooltip opens, as it does for a real keyboard user.
  await page.keyboard.press("Tab");
  await expect(grip(page, "Lakeside")).toBeFocused();
  const tooltip = settings(page).locator('that-tooltip[for="that-instance-move-3"]');
  await expect(tooltip).toBeVisible();

  await page.keyboard.press("Space");
  await expect(tooltip).toBeHidden();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Escape");

  await expect(live(page)).toHaveText("Lakeside back at position 3 of 4. Nothing changed.");
  expect(await rowNames(page)).toEqual(ORIGINAL);
  await expect(settings(page)).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(settings(page)).toBeHidden();
});

test("Tab out of a lift puts the row back and moves on", async ({ page }) => {
  const stub = await stubOrderedInstances(page);
  await openSettings(page);
  await grip(page, "Lakeside").focus();
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowUp");

  await page.keyboard.press("Tab");

  await expect(list(page).locator("[data-lifted]")).toHaveCount(0);
  expect(await rowNames(page)).toEqual(ORIGINAL);
  await expect(live(page)).toHaveText("Lakeside back at position 3 of 4. Nothing changed.");
  // The next control after the handle is its own row's host line.
  await expect(rowOf(page, "Lakeside").locator("[data-row-host]")).toBeFocused();
  expect(stub.puts).toEqual([]);

  // Nothing is left lifted, so another handle lifts.
  await grip(page, "Harbour").focus();
  await page.keyboard.press("Space");
  await expect(rowOf(page, "Harbour")).toHaveAttribute("data-lifted", "");
});

// A click focuses the host line on press, and the row goes back after the release; the row
// holding the focus stays put, so the focus is not lost.
for (const clicked of ["Northwind", "Lakeside"]) {
  test(`a click on ${clicked}'s host line mid-lift puts the row back and keeps the focus`, async ({
    page,
  }) => {
    await stubOrderedInstances(page);
    await openSettings(page);
    await grip(page, "Lakeside").focus();
    await page.keyboard.press("Space");
    await page.keyboard.press("ArrowUp");

    const host = rowOf(page, clicked).locator("[data-row-host]");
    await host.click();

    await expect(live(page)).toHaveText("Lakeside back at position 3 of 4. Nothing changed.");
    expect(await rowNames(page)).toEqual(ORIGINAL);
    await expect(host).toBeFocused();
  });
}

test("a failed save puts the row back and says what failed", async ({ page }) => {
  await stubOrderedInstances(page, { putStatus: 500 });
  await openSettings(page);
  await grip(page, "Lakeside").focus();

  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");

  await expect(settings(page).locator("[data-error-slot]")).toHaveText(
    "Could not save the new order: could not store the instance order",
  );
  expect(await rowNames(page)).toEqual(ORIGINAL);
  await expect(grip(page, "Lakeside")).toBeFocused();
  await expect(list(page).locator("[data-lifted]")).toHaveCount(0);
  await expectOnlyRows(page);
});

/**
 * Removes `removed` with its DELETE answer held, drags Lakeside's handle above Ridgeline, and
 * lets the DELETE answer mid-drag, so its redraw lands while the row is lifted. A keyboard lift
 * cannot meet a redraw: every action that redraws moves focus first, which ends the lift.
 */
async function redrawMidDrag(page: Page, removed: string): Promise<void> {
  let answer = (): void => undefined;
  const deleteAnswered = new Promise<void>((resolve) => {
    answer = resolve;
  });
  await stubOrderedInstances(page, { deleteAnswered });
  await openSettings(page);
  await page.getByRole("button", { name: `Remove ${removed}` }).click();
  await page
    .getByRole("dialog", { name: /^Remove / })
    .getByRole("button", { name: "Remove instance" })
    .click();

  const handle = await boxOf(grip(page, "Lakeside"));
  const ridgeline = await boxOf(rowOf(page, "Ridgeline"));
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(handle.x + handle.width / 2, ridgeline.y + ridgeline.height / 4, {
    steps: 8,
  });
  await expect(rowOf(page, "Lakeside")).toHaveAttribute("data-lifted", "");

  answer();
  await expect(settings(page).locator("li[data-instance-id]")).toHaveCount(3);
  await page.mouse.up();
}

test("a redraw during a keyboard lift puts the row back once", async ({ page }) => {
  let answer = (): void => undefined;
  const deleteAnswered = new Promise<void>((resolve) => {
    answer = resolve;
  });
  const stub = await stubOrderedInstances(page, { deleteAnswered });
  await openSettings(page);
  await page.getByRole("button", { name: "Remove Harbour" }).click();
  await page
    .getByRole("dialog", { name: /^Remove / })
    .getByRole("button", { name: "Remove instance" })
    .click();
  await grip(page, "Lakeside").focus();
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowUp");
  await expect(rowOf(page, "Lakeside")).toHaveAttribute("data-lifted", "");

  answer();

  await expect(settings(page).locator("li[data-instance-id]")).toHaveCount(3);
  expect(await rowNames(page)).toEqual(stub.order.map((instance) => instance.name));
  expect(await rowNames(page)).toEqual(["Ridgeline", "Northwind", "Lakeside"]);
  await expect(live(page)).toHaveText("Lakeside back at position 3 of 3. Nothing changed.");
  await expect(list(page).locator("[data-lifted]")).toHaveCount(0);
  await expect(grip(page, "Lakeside")).toBeFocused();
  await expectOnlyRows(page);
});

test("a create answered during a keyboard lift keeps the server's order", async ({ page }) => {
  const SEAVIEW: Named = { id: 5, name: "Seaview", slot: 4, key: "SEA" };
  let answer = (): void => undefined;
  const answered = new Promise<void>((resolve) => {
    answer = resolve;
  });
  const stub = await stubOrderedInstances(page, { created: { instance: SEAVIEW, answered } });
  await openSettings(page);
  await page.getByRole("button", { name: "Add an instance" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Seaview");
  await page.getByLabel("Site URL").fill("https://seaview.atlassian.net");
  await page.getByLabel("Account email").fill("dion@this.nl");
  await page.getByLabel("API token", { exact: true }).fill("secret");
  await page.getByRole("button", { name: "Add instance" }).click();
  await grip(page, "Lakeside").focus();
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowUp");
  await expect(rowOf(page, "Lakeside")).toHaveAttribute("data-lifted", "");

  answer();

  await expect(settings(page).locator("li[data-instance-id]")).toHaveCount(5);
  expect(await rowNames(page)).toEqual(stub.order.map((instance) => instance.name));
  await expect(live(page)).toHaveText("Lakeside back at position 3 of 5. Nothing changed.");
  await expect(list(page).locator("[data-lifted]")).toHaveCount(0);
  await expect(grip(page, "Lakeside")).toBeFocused();
  await expectOnlyRows(page);
});

test("a redraw mid-drag puts the row back", async ({ page }) => {
  await redrawMidDrag(page, "Harbour");

  await expect(list(page).locator("[data-lifted]")).toHaveCount(0);
  expect(await rowNames(page)).toEqual(["Ridgeline", "Northwind", "Lakeside"]);
  // Counted after the redraw: Harbour is gone.
  await expect(live(page)).toHaveText("Lakeside back at position 3 of 3. Nothing changed.");
  await expectOnlyRows(page);
});

test("a redraw that removes the lifted row leaves the others where they were", async ({ page }) => {
  await redrawMidDrag(page, "Lakeside");

  expect(await rowNames(page)).toEqual(["Ridgeline", "Northwind", "Harbour"]);
  // Nothing is put back, so nothing is announced.
  await expect(live(page)).toHaveText("");
  await expect(list(page).locator("[data-lifted]")).toHaveCount(0);
  await expectOnlyRows(page);
});

test("a click elsewhere mid-lift puts the row back and still clicks", async ({ page }) => {
  await stubOrderedInstances(page);
  await openSettings(page);
  await grip(page, "Lakeside").focus();
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowUp");

  await page.getByRole("button", { name: "Remove Northwind" }).click();

  await expect(page.getByRole("dialog", { name: "Remove Northwind?" })).toBeVisible();
  expect(await rowNames(page)).toEqual(ORIGINAL);
  await expect(live(page)).toHaveText("Lakeside back at position 3 of 4. Nothing changed.");
  await expect(list(page).locator("[data-lifted]")).toHaveCount(0);
});
/** Lifts Lakeside, moves it up once, drops it, and removes `removed` while the save is held. */
async function removeDuringSave(
  page: Page,
  removed: string,
  putStatus: number,
): Promise<Stub> {
  let answer = (): void => undefined;
  const putAnswered = new Promise<void>((resolve) => {
    answer = resolve;
  });
  const stub = await stubOrderedInstances(page, { putStatus, putAnswered });
  await openSettings(page);
  await grip(page, "Lakeside").focus();
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  await expect.poll(() => stub.puts.length).toBe(1);

  await page.getByRole("button", { name: `Remove ${removed}` }).click();
  await page
    .getByRole("dialog", { name: /^Remove / })
    .getByRole("button", { name: "Remove instance" })
    .click();
  await expect(settings(page).locator("li[data-instance-id]")).toHaveCount(3);
  answer();

  return stub;
}

// putBack must not bring back a row the redraw removed, above the lifted row or below it.
for (const [removed, left] of [
  ["Ridgeline", ["Northwind", "Lakeside", "Harbour"]],
  ["Harbour", ["Ridgeline", "Northwind", "Lakeside"]],
] as const) {
  test(`a redraw during a failed save leaves no lift and no stale row: ${removed} removed`, async ({
    page,
  }) => {
    await removeDuringSave(page, removed, 500);

    await expect(settings(page).locator("[data-error-slot]")).toContainText(
      "Could not save the new order:",
    );
    expect(await rowNames(page)).toEqual(left);
    await expect(list(page).locator("[data-lifted]")).toHaveCount(0);
    await expectOnlyRows(page);
  });
}

test("an instance added during the save: the list shows it and the alert says why", async ({
  page,
}) => {
  const SEAVIEW: Named = { id: 5, name: "Seaview", slot: 4, key: "SEA" };
  await stubOrderedInstances(page, { addedDuringSave: SEAVIEW });
  await openSettings(page);
  await grip(page, "Lakeside").focus();
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");

  await expect(settings(page).locator("[data-error-slot]")).toHaveText(
    "Could not save the new order: the instances changed while it saved. The list now shows them as they are.",
  );
  await expect(settings(page).locator("li[data-instance-id]")).toHaveCount(5);
  expect(await rowNames(page)).toEqual([...ORIGINAL, "Seaview"]);
  await expectOnlyRows(page);
});

test("a redraw during a saved order shows the server's order", async ({ page }) => {
  const stub = await removeDuringSave(page, "Harbour", 204);

  await expect(live(page)).toHaveText("Lakeside dropped at position 2 of 3.");
  expect(await rowNames(page)).toEqual(stub.order.map((instance) => instance.name));
  expect(await rowNames(page)).toEqual(["Ridgeline", "Lakeside", "Northwind"]);
  await expect(list(page).locator("[data-lifted]")).toHaveCount(0);
  await expectOnlyRows(page);
});

test("one instance draws no handle", async ({ page }) => {
  await stubOrderedInstances(page, { instances: [RIDGELINE] });
  await openSettings(page, 1);

  await expect(settings(page).locator("[data-row-name]")).toHaveText("Ridgeline");
  await expect(grip(page, "Ridgeline")).toBeHidden();
  // A closed popover is never visible, so only the attribute proves the tooltip is off.
  await expect(settings(page).locator('that-tooltip[for="that-instance-move-1"]')).toHaveAttribute(
    "hidden",
    "",
  );
});

async function reorderLakesideFirst(page: Page): Promise<void> {
  await grip(page, "Lakeside").focus();
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  await expect(live(page)).toHaveText("Lakeside dropped at position 1 of 4.");
}

async function expectLakesideCardFirst(page: Page): Promise<void> {
  const card = (name: string): Locator => page.getByRole("region", { name, exact: true });
  await expect(card("Lakeside")).toBeVisible();
  const lakeside = await boxOf(card("Lakeside"));
  const ridgeline = await boxOf(card("Ridgeline"));
  expect(lakeside.y).toBeLessThan(ridgeline.y);
}

test("reorder, reload: Today places the cards in the new order", async ({ page }) => {
  await stubOrderedInstances(page);
  await openSettings(page);
  await reorderLakesideFirst(page);

  await page.reload();

  await expectLakesideCardFirst(page);
});

test("reorder, close Settings: the cards follow", async ({ page }) => {
  await stubOrderedInstances(page);
  await openSettings(page);
  await reorderLakesideFirst(page);

  await page.keyboard.press("Escape");
  await expect(settings(page)).toBeHidden();

  await expectLakesideCardFirst(page);
});

test("Today's off-list rows follow the manual order, then the natural key order", async ({
  page,
}) => {
  await stubOrderedInstances(page, {
    // Not id order, so a sort by instance id would not pass.
    instances: [LAKESIDE, RIDGELINE, NORTHWIND, HARBOUR],
    entries: (order) => {
      const position = (instance: Named): number => order.indexOf(instance);

      return [
        entryOf(LAKESIDE, position(LAKESIDE), 1, "LAK-10"),
        entryOf(LAKESIDE, position(LAKESIDE), 2, "LAK-9"),
        entryOf(RIDGELINE, position(RIDGELINE), 3, "RID-20"),
      ];
    },
  });
  await page.goto("/");

  const offList = page.getByRole("region", { name: "Logged today, not on your list" });
  const keys = offList.locator("that-ticket-row");
  await expect(keys).toHaveCount(3);
  expect(await keys.evaluateAll((rows) => rows.map((row) => row.getAttribute("key")))).toEqual([
    "LAK-9",
    "LAK-10",
    "RID-20",
  ]);
});

test("reorder, close Settings: the rail's split follows, the running timer's instance too", async ({
  page,
}) => {
  await stubOrderedInstances(page, {
    runningOn: LAKESIDE,
    entries: (order) => [entryOf(RIDGELINE, order.indexOf(RIDGELINE), 1, "RID-1")],
  });
  const split = page.locator("div:has(> [data-split-figure])");
  await openSettings(page);
  await expect(split).toHaveCount(2);
  await expect(split.first()).toContainText("Ridgeline");

  await reorderLakesideFirst(page);
  await page.keyboard.press("Escape");
  await expect(settings(page)).toBeHidden();

  await expect(split.first()).toContainText("Lakeside");
  await expect(split.nth(1)).toContainText("Ridgeline");
});
