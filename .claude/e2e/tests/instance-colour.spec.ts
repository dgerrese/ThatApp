import { expect, test, type Locator, type Page } from "@playwright/test";

/**
 * #33: the owner chooses an instance's hue on a slider in the Settings instance
 * form. The list dot previews it, and a saved hue reaches every surface.
 */
const DAY = "2026-12-17";
const HUE_NOTE = "Ticks mark the other instances. The app sets the lightness for each theme.";

interface Stored {
  id: number;
  name: string;
  slot: number;
  hue?: number;
}

// No slot equals its list position, so a hue read from the index paints
// Northwind 265 and Harbour 205. nextColourSlot is 5, not the count of 4.
const world = (): Stored[] => [
  { id: 2, name: "Northwind", slot: 1 },
  { id: 1, name: "Ridgeline", slot: 0 },
  { id: 3, name: "Lakeside", slot: 3, hue: 10 },
  { id: 4, name: "Harbour", slot: 4 },
];

type Body = Record<string, unknown>;

const instanceOf = (instance: Stored) => ({
  id: instance.id,
  name: instance.name,
  siteUrl: `https://${instance.name.toLowerCase()}.atlassian.net`,
  apiBaseUrl: "https://api.atlassian.com/ex/jira/abc",
  email: "dion@this.nl",
  createdAt: "2026-09-01T09:00:00Z",
  colourSlot: instance.slot,
  ...(instance.hue === undefined ? {} : { colourHue: instance.hue }),
});

async function stubColourWorld(
  page: Page,
  // The DELETE holds its answer until this settles; the instance is gone at once.
  deleteAnswered?: Promise<void>,
): Promise<{ posts: Body[]; patches: Body[] }> {
  const stub = { posts: [] as Body[], patches: [] as Body[] };
  let instances = world();
  let nextColourSlot = 5;

  await page.route("**/api/instances", (route) => {
    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON() as Body;
      stub.posts.push(body);
      const added: Stored = { id: 5, name: String(body["name"]), slot: nextColourSlot++ };
      if (typeof body["colourHue"] === "number") added.hue = body["colourHue"];
      instances = [...instances, added];

      return route.fulfill({ status: 201, json: instanceOf(added) });
    }

    return route.fulfill({
      status: 200,
      json: { instances: instances.map(instanceOf), nextColourSlot },
    });
  });
  await page.route("**/api/instances/*", async (route) => {
    const id = Number(new URL(route.request().url()).pathname.split("/").pop());
    const method = route.request().method();
    if (method === "DELETE") {
      instances = instances.filter((instance) => instance.id !== id);
      await deleteAnswered;

      return route.fulfill({ status: 204 });
    }
    if (method !== "PATCH") return route.fallback();
    const body = route.request().postDataJSON() as Body;
    stub.patches.push(body);
    instances = instances.map((instance) => {
      if (instance.id !== id) return instance;
      const next = { ...instance, name: String(body["name"]) };
      if ("colourHue" in body) next.hue = Number(body["colourHue"]);

      return next;
    });
    const saved = instances.find((instance) => instance.id === id);

    return saved
      ? route.fulfill({ status: 200, json: instanceOf(saved) })
      : route.fulfill({ status: 404, json: { code: "not_found", message: "no such instance" } });
  });
  await page.route("**/api/issues", (route) =>
    route.fulfill({
      status: 200,
      json: {
        instances: instances.map((instance) => ({
          id: instance.id,
          name: instance.name,
          colourSlot: instance.slot,
          ...(instance.hue === undefined ? {} : { colourHue: instance.hue }),
          issues: [
            {
              key: `${instance.name.toUpperCase()}-1`,
              summary: `${instance.name} work`,
              status: "In Progress",
              url: "",
            },
          ],
          error: null,
        })),
      },
    }),
  );
  await page.route("**/api/entries**", (route) =>
    route.fulfill({
      status: 200,
      json: {
        today: DAY,
        entries: instances.map((instance, position) => ({
          id: instance.id,
          instanceId: instance.id,
          instanceName: instance.name,
          instancePosition: position,
          instanceColourSlot: instance.slot,
          ...(instance.hue === undefined ? {} : { instanceColourHue: instance.hue }),
          issueKey: `${instance.name.toUpperCase()}-1`,
          day: DAY,
          startedAt: `${DAY}T09:00:00+01:00`,
          seconds: 1800,
          comment: "",
          pushState: "unpushed",
        })),
      },
    }),
  );
  await page.route("**/api/pins**", (route) => route.fulfill({ status: 200, json: [] }));
  await page.route("**/api/timer", (route) => {
    if (route.request().method() !== "GET") return route.fallback();

    return route.fulfill({ status: 200, json: { running: null, stopped: null } });
  });

  return stub;
}

const settings = (page: Page): Locator => page.getByRole("dialog", { name: "Settings" });
const slider = (page: Page): Locator => page.getByRole("slider", { name: "Colour" });
const note = (page: Page): Locator => page.locator("#that-settings-colour-note");
const rowOf = (page: Page, name: string): Locator =>
  settings(page).locator("li[data-instance-id]", { hasText: name });
const hueOf = (locator: Locator): Promise<string> =>
  locator.evaluate((el) => (el instanceof HTMLElement ? el.style.getPropertyValue("--h") : ""));
const rowDotHue = (page: Page, name: string): Promise<string> =>
  hueOf(rowOf(page, name).locator("[data-row-dot]"));

async function editRow(page: Page, name: string): Promise<void> {
  await page.getByRole("button", { name: `Edit ${name}`, exact: true }).click();
  await expect(page.getByRole("heading", { name: `Edit ${name}` })).toBeVisible();
}

async function openSettings(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1000, height: 900 });
  await page.goto("/");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(settings(page).locator("li[data-instance-id]")).toHaveCount(4);
}

async function boxOf(locator: Locator): Promise<{ x: number; y: number; width: number; height: number }> {
  const box = await locator.boundingBox();
  if (!box) throw new Error("no box: the element is not rendered");

  return box;
}

test("the Colour field sits below the token note and above the buttons, on add and on edit", async ({
  page,
}) => {
  await stubColourWorld(page);
  await openSettings(page);

  for (const [open, primary] of [
    [() => page.getByRole("button", { name: "Add an instance" }).click(), "Add instance"],
    [() => editRow(page, "Harbour"), "Save changes"],
  ] as const) {
    await open();
    const form = settings(page).locator("[data-instance-form]");
    const tokenNote = await boxOf(form.locator("[data-token-note]"));
    const field = await boxOf(form.locator("[data-colour-field]"));
    const button = await boxOf(form.getByRole("button", { name: primary }));
    expect(tokenNote.y + tokenNote.height).toBeLessThanOrEqual(field.y);
    expect(field.y + field.height).toBeLessThanOrEqual(button.y);
    await expect(form.locator("[data-colour-field] label")).toHaveText("Colour");
    await expect(note(page)).toHaveText(HUE_NOTE);
  }
});

test("an untouched slider sends no hue, on add and on edit", async ({ page }) => {
  const stub = await stubColourWorld(page);
  await openSettings(page);

  await editRow(page, "Northwind");
  await page.getByLabel("Name", { exact: true }).fill("Northwind North");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(rowOf(page, "Northwind North")).toBeVisible();
  expect(stub.patches).toHaveLength(1);
  expect(stub.patches[0]).not.toHaveProperty("colourHue");
  expect(await rowDotHue(page, "Northwind North")).toBe("175");

  await page.getByRole("button", { name: "Add an instance" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Seaview");
  await page.getByLabel("Site URL").fill("https://seaview.atlassian.net");
  await page.getByLabel("Account email").fill("dion@this.nl");
  await page.getByLabel("API token").fill("secret");
  await page.getByRole("button", { name: "Add instance" }).click();
  await expect(rowOf(page, "Seaview")).toBeVisible();
  expect(stub.posts).toHaveLength(1);
  expect(stub.posts[0]).not.toHaveProperty("colourHue");
});

test("the add form starts at the next slot's hue; the edit form at the instance's colour", async ({
  page,
}) => {
  await stubColourWorld(page);
  await openSettings(page);

  await page.getByRole("button", { name: "Add an instance" }).click();
  await expect(slider(page)).toHaveValue("235");
  await expect(slider(page)).toHaveAttribute("aria-valuetext", "blue, 235 degrees");
  await expect(page.locator("[data-hue-tick]")).toHaveCount(4);

  await editRow(page, "Lakeside");
  await expect(slider(page)).toHaveValue("10");
  await expect(page.locator("[data-hue-tick]")).toHaveCount(3);

  await editRow(page, "Northwind");
  await expect(slider(page)).toHaveValue("175");
});

/** Opens Add while the first list read is held, then lets `act` run before releasing it. */
async function addBeforeTheFirstRead(page: Page, act: () => Promise<void>): Promise<void> {
  let answer = (): void => undefined;
  const firstRead = new Promise<void>((resolve) => {
    answer = resolve;
  });
  await stubColourWorld(page);
  // Registered last, so it holds the first GET before the stub answers it.
  let held = false;
  await page.route("**/api/instances", async (route) => {
    if (route.request().method() === "GET" && !held) {
      held = true;
      await firstRead;
    }
    await route.fallback();
  });
  await page.setViewportSize({ width: 1000, height: 900 });
  await page.goto("/");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Add an instance" }).click();
  await expect(slider(page)).toHaveValue("265");
  await act();
  answer();
  await expect(settings(page).locator("li[data-instance-id]")).toHaveCount(4);
}

test("an untouched add form opened before the first list read moves to the next slot when it lands", async ({
  page,
}) => {
  await addBeforeTheFirstRead(page, async () => {
    await page.getByLabel("Name", { exact: true }).fill("Seaview");
    await slider(page).focus();
  });
  await expect(slider(page)).toHaveValue("235");
  await expect(slider(page)).toHaveAttribute("aria-valuetext", "blue, 235 degrees");
  await expect(page.locator("[data-hue-tick]")).toHaveCount(4);
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Seaview");
  await expect(slider(page)).toBeFocused();
});

test("a moved add slider keeps its hue when the first list read lands", async ({ page }) => {
  await addBeforeTheFirstRead(page, async () => {
    await slider(page).fill("40");
  });
  await expect(slider(page)).toHaveValue("40");
});

test("the keyboard moves the slider in 5-degree steps and names the colour", async ({ page }) => {
  await stubColourWorld(page);
  await openSettings(page);
  await editRow(page, "Harbour");
  await slider(page).focus();

  await page.keyboard.press("ArrowRight");
  await expect(slider(page)).toHaveValue("120");
  await expect(slider(page)).toHaveAttribute("aria-valuetext", "lime, 120 degrees");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await expect(slider(page)).toHaveValue("110");
  await page.keyboard.press("Home");
  await expect(slider(page)).toHaveValue("0");
  await expect(slider(page)).toHaveAttribute("aria-valuetext", "pink, 0 degrees");
  await page.keyboard.press("End");
  await expect(slider(page)).toHaveValue("355");
  await expect(slider(page)).toHaveAttribute("aria-valuetext", "pink, 355 degrees");
});

test("ticks mark the other instances, where the thumb sits at their hue", async ({ page }) => {
  await stubColourWorld(page);
  await openSettings(page);
  await editRow(page, "Harbour");

  const ticks = page.locator("[data-hue-tick]");
  await expect(ticks).toHaveCount(3);
  const track = await boxOf(slider(page));
  for (const tick of await ticks.all()) {
    const want = Number(await tick.getAttribute("data-hue"));
    const at = await boxOf(tick);
    await page.mouse.click(at.x + at.width / 2, track.y + track.height / 2);
    // The tick sits where the thumb is at that hue, so the step under the pointer is exact.
    await expect(slider(page)).toHaveValue(String(want));
  }
});

test("the warning appears within 20 degrees, names the instance, and does not block the save", async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem("theme", "light"));
  const stub = await stubColourWorld(page);
  await openSettings(page);
  await editRow(page, "Harbour");

  await slider(page).fill("160");
  await expect(note(page)).toHaveText("Close to Northwind — hard to tell apart.");
  await expect(note(page)).toHaveCSS("color", "oklch(0.49 0.19 25)");
  await slider(page).fill("155");
  await expect(note(page)).toHaveText("Close to Northwind — hard to tell apart.");
  await slider(page).fill("150");
  await expect(note(page)).toHaveText(HUE_NOTE);
  await slider(page).fill("355");
  await expect(note(page)).toHaveText("Close to Lakeside — hard to tell apart.");

  await slider(page).fill("160");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(settings(page).locator("[data-instance-form]")).toHaveCount(0);
  expect(stub.patches).toEqual([expect.objectContaining({ colourHue: 160 })]);
});

test("the list dot follows the slider, and Cancel restores it", async ({ page }) => {
  await stubColourWorld(page);
  await openSettings(page);
  await editRow(page, "Harbour");

  await slider(page).fill("40");
  expect(await rowDotHue(page, "Harbour")).toBe("40");
  await page.getByRole("button", { name: "Cancel" }).click();
  expect(await rowDotHue(page, "Harbour")).toBe("115");
});

test("a failed save keeps the preview, and Cancel then restores the stored colour", async ({ page }) => {
  await stubColourWorld(page);
  // Registered last, so it answers before the stub's own PATCH handler.
  await page.route("**/api/instances/*", (route) =>
    route.request().method() === "PATCH"
      ? route.fulfill({ status: 500, json: { code: "store_failed", message: "could not store the instance" } })
      : route.fallback(),
  );
  await openSettings(page);
  await editRow(page, "Harbour");

  await slider(page).fill("40");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(settings(page).locator("[data-instance-form] that-alert")).toBeVisible();
  await expect(slider(page)).toHaveValue("40");
  expect(await rowDotHue(page, "Harbour")).toBe("40");

  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(settings(page).locator("[data-instance-form]")).toHaveCount(0);
  expect(await rowDotHue(page, "Harbour")).toBe("115");
});

test("Escape restores the list dot too", async ({ page }) => {
  await stubColourWorld(page);
  await openSettings(page);
  await editRow(page, "Harbour");

  await slider(page).fill("40");
  expect(await rowDotHue(page, "Harbour")).toBe("40");
  await page.keyboard.press("Escape");
  await expect(settings(page).locator("[data-instance-form]")).toHaveCount(0);
  await expect(settings(page)).toBeVisible();
  expect(await rowDotHue(page, "Harbour")).toBe("115");
});

test("opening another instance's form restores the first dot", async ({ page }) => {
  await stubColourWorld(page);
  await openSettings(page);
  await editRow(page, "Harbour");

  await slider(page).fill("40");
  await editRow(page, "Ridgeline");
  expect(await rowDotHue(page, "Harbour")).toBe("115");
});

test("the preview survives a list redraw", async ({ page }) => {
  await stubColourWorld(page);
  await openSettings(page);
  await editRow(page, "Harbour");

  await slider(page).fill("40");
  await page.getByRole("button", { name: "Remove Lakeside", exact: true }).click();
  await page
    .getByRole("dialog", { name: /^Remove / })
    .getByRole("button", { name: "Remove instance" })
    .click();
  await expect(rowOf(page, "Lakeside")).toHaveCount(0);
  expect(await rowDotHue(page, "Harbour")).toBe("40");
  await expect(slider(page)).toHaveValue("40");
});

test("the preview survives a redraw during a keyboard lift", async ({ page }) => {
  let answer = (): void => undefined;
  const deleteAnswered = new Promise<void>((resolve) => {
    answer = resolve;
  });
  await stubColourWorld(page, deleteAnswered);
  await openSettings(page);
  await editRow(page, "Harbour");

  await slider(page).fill("40");
  await page.getByRole("button", { name: "Remove Lakeside", exact: true }).click();
  await page
    .getByRole("dialog", { name: /^Remove / })
    .getByRole("button", { name: "Remove instance" })
    .click();
  await page.getByRole("button", { name: "Move Harbour", exact: true }).focus();
  await page.keyboard.press("Space");
  await expect(rowOf(page, "Harbour")).toHaveAttribute("data-lifted", "");

  answer();

  await expect(rowOf(page, "Lakeside")).toHaveCount(0);
  await expect(settings(page).locator("[data-lifted]")).toHaveCount(0);
  expect(await rowDotHue(page, "Harbour")).toBe("40");
  await expect(slider(page)).toHaveValue("40");
});

test("hue 0 is a choice: previewed, sent and kept", async ({ page }) => {
  const stub = await stubColourWorld(page);
  await openSettings(page);
  await editRow(page, "Harbour");

  await slider(page).focus();
  await page.keyboard.press("Home");
  expect(await rowDotHue(page, "Harbour")).toBe("0");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(settings(page).locator("[data-instance-form]")).toHaveCount(0);
  expect(stub.patches).toEqual([expect.objectContaining({ colourHue: 0 })]);
  expect(await rowDotHue(page, "Harbour")).toBe("0");
});

test("removing the instance being previewed closes its form", async ({ page }) => {
  await stubColourWorld(page);
  await openSettings(page);
  await editRow(page, "Harbour");

  await slider(page).fill("40");
  await page.getByRole("button", { name: "Remove Harbour", exact: true }).click();
  await page
    .getByRole("dialog", { name: /^Remove / })
    .getByRole("button", { name: "Remove instance" })
    .click();
  await expect(rowOf(page, "Harbour")).toHaveCount(0);
  await expect(settings(page).locator("[data-instance-form]")).toHaveCount(0);
});

test("a saved hue survives a reload, and reaches Today and the rail when Settings closes", async ({
  page,
}) => {
  await stubColourWorld(page);
  await openSettings(page);
  const headingDot = page
    .getByRole("heading", { name: "Northwind", exact: true })
    .locator("..")
    .locator(".that-dot");
  const railDot = page
    .locator("div:has(> [data-split-figure])", { hasText: "Northwind" })
    .locator(".that-dot");
  await expect.poll(() => hueOf(railDot), { message: "the rail before the save" }).toBe("175");

  await editRow(page, "Northwind");
  await slider(page).fill("40");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(settings(page).locator("[data-instance-form]")).toHaveCount(0);
  expect(await rowDotHue(page, "Northwind")).toBe("40");

  await page.keyboard.press("Escape");
  await expect(settings(page)).toHaveCount(0);
  await expect.poll(() => hueOf(headingDot), { message: "Today's card heading" }).toBe("40");
  await expect.poll(() => hueOf(railDot), { message: "the rail" }).toBe("40");

  await page.reload();
  await expect.poll(() => hueOf(headingDot), { message: "Today's card heading" }).toBe("40");
  await expect.poll(() => hueOf(railDot), { message: "the rail" }).toBe("40");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(settings(page).locator("li[data-instance-id]")).toHaveCount(4);
  expect(await rowDotHue(page, "Northwind")).toBe("40");
});

/** The screenshot pixel at (x, y), and the pixel a canvas paints for `colour`, as RGBA. */
async function pixelAgainst(
  page: Page,
  png: Buffer,
  x: number,
  y: number,
  colour: string,
): Promise<{ got: number[]; want: number[] }> {
  return page.evaluate(
    async ({ data, x, y, colour }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("no 2d context");
      context.drawImage(image, 0, 0);
      const got = [...context.getImageData(x, y, 1, 1).data];
      context.fillStyle = colour;
      context.fillRect(0, 0, 1, 1);
      const want = [...context.getImageData(0, 0, 1, 1).data];

      return { got, want };
    },
    { data: png.toString("base64"), x: Math.round(x), y: Math.round(y), colour },
  );
}

test("the thumb paints the chosen hue and the track the wheel, in each engine", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("theme", "light"));
  await stubColourWorld(page);
  await openSettings(page);
  await editRow(page, "Harbour");
  await slider(page).fill("40");
  await page.mouse.move(0, 0);

  const box = await boxOf(slider(page));
  const png = await page.screenshot({ clip: box });
  // The thumb is sampled 4px from its top, inside its 2px border and above the
  // 12px track (which starts at 5), so a transparent thumb cannot pass on the track.
  // The track sample sits on the 180 stop, where a 1px rounding shift moves the hue
  // about 1 degree, so it gets the wider tolerance.
  for (const [what, x, y, colour, tolerance] of [
    ["thumb at 40", 11 + ((box.width - 22) * 40) / 355, 4, "oklch(0.6 0.13 40)", 3],
    ["track at its middle", box.width / 2, box.height / 2, "oklch(0.6 0.13 180)", 6],
  ] as const) {
    const { got, want } = await pixelAgainst(page, png, x, y, colour);
    for (const [i, channel] of want.entries()) {
      expect(Math.abs((got[i] ?? -1) - channel), `${what}: ${String(got)} against ${String(want)}`).toBeLessThanOrEqual(tolerance);
    }
  }
});
