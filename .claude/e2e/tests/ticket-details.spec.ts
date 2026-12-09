import { expect, test, type Locator, type Page } from "@playwright/test";

const H = 3600;

const issue = (key: string, summary: string) => ({
  key,
  summary,
  status: "In Progress",
  url: `https://jira.example.test/browse/${key}`,
});

const details = (key: string, over: Record<string, unknown> = {}) => ({
  instanceId: 1,
  issueKey: key,
  summary: `Summary of ${key}`,
  status: "In Review",
  priority: "High",
  reporter: { accountId: "5b10ac8d82e05b22cc7d4ef5", displayName: "Mark Jansen" },
  descriptionHtml: `<p>Description of ${key}</p>`,
  siteUrl: "https://jira.example.test",
  url: `https://jira.example.test/browse/${key}`,
  ...over,
});

interface Gate {
  promise: Promise<void>;
  release(): void;
}

function gate(): Gate {
  let release = (): void => undefined;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });

  return { promise, release };
}

type Answer = { status: number; json: unknown; hold?: Gate };

/** Each request to the key's route takes the next answer; the last repeats. */
async function detailsRoute(page: Page, key: string, ...answers: Answer[]): Promise<void> {
  let calls = 0;
  await page.route(`**/api/issues/1/${key}`, async (route) => {
    const answer = answers[Math.min(calls, answers.length - 1)];
    calls += 1;
    if (answer === undefined) throw new Error("no answer");
    await answer.hold?.promise;
    await route.fulfill({ status: answer.status, json: answer.json });
  });
}

const ok = (key: string, over: Record<string, unknown> = {}, hold?: Gate): Answer => ({
  status: 200,
  json: details(key, over),
  ...(hold === undefined ? {} : { hold }),
});

async function stubToday(page: Page): Promise<void> {
  await page.route("**/api/issues", (route) =>
    route.fulfill({
      status: 200,
      json: {
        instances: [
          {
            id: 1,
            name: "Ridgeline",
            error: null,
            issues: [issue("NW-812", "Export drops a day"), issue("NW-806", "Retry the push")],
          },
        ],
      },
    }),
  );
  await page.route("**/api/pins**", (route) => route.fulfill({ status: 200, json: [] }));
  await page.route("**/api/entries**", (route) =>
    route.fulfill({ status: 200, json: { today: "2026-12-09", entries: [] } }),
  );
  await page.route("**/api/estimates", (route) =>
    route.fulfill({
      status: 200,
      json: {
        estimates: [
          {
            instanceId: 1,
            issueKey: "NW-812",
            estimateSeconds: 8 * H,
            inJiraSeconds: 4.5 * H,
            notPushedSeconds: H,
          },
        ],
      },
    }),
  );
  await page.route("**/jira.example.test/**", (route) => route.fulfill({ status: 200, body: "" }));
}

/** URLs of requests the browser cancelled: closing must abort the read in flight. */
function cancelled(page: Page): string[] {
  const urls: string[] = [];
  page.on("requestfailed", (request) => urls.push(request.url()));

  return urls;
}

test.beforeEach(async ({ page }) => {
  page.on("pageerror", (error) => {
    throw error;
  });
  await stubToday(page);
});

const modal = (page: Page, key: string): Locator =>
  page.locator(`dialog[aria-label="${key} details"]`);
const key = (page: Page, k: string): Locator => page.getByRole("link", { name: k, exact: true });

test("a plain click on a Today key opens the modal with the ticket's details", async ({ page }) => {
  await detailsRoute(page, "NW-812", ok("NW-812"));
  await page.goto("/today");
  await key(page, "NW-812").click();

  const m = modal(page, "NW-812");
  await expect(m).toBeVisible();
  await expect(m).toContainText("In Review");
  await expect(m).toContainText("Mark Jansen");
  await expect(m.locator(".that-avatar")).toHaveText("MJ");
  await expect(m).toContainText("High");
  await expect(m.locator("that-estimate [data-line]")).toHaveText(
    "2h 30m left of the 8h 00m estimate",
  );
  await expect(m).toContainText("Description of NW-812");
  await expect(m.getByRole("link", { name: "Open in Jira" })).toHaveAttribute(
    "href",
    "https://jira.example.test/browse/NW-812",
  );
});

test("Ctrl-click on a Today key opens Jira, not the modal", async ({ page, context }) => {
  await page.goto("/today");
  const opened = context.waitForEvent("page");
  await key(page, "NW-812").click({ modifiers: ["ControlOrMeta"] });
  await opened;
  await expect(page.locator("dialog[open]")).toHaveCount(0);
});

test("loading shows the known header and Loading…", async ({ page }) => {
  const hold = gate();
  await detailsRoute(page, "NW-812", ok("NW-812", {}, hold));
  await page.goto("/today");
  await key(page, "NW-812").click();

  const m = modal(page, "NW-812");
  await expect(m).toContainText("NW-812");
  await expect(m).toContainText("Export drops a day");
  await expect(m).toContainText("Loading…");
  await expect(m.getByRole("link", { name: "Open in Jira" })).toHaveCount(0);
  hold.release();
  await expect(m).toContainText("Description of NW-812");
});

test("failure says what failed, and Retry loads it", async ({ page }) => {
  await detailsRoute(
    page,
    "NW-812",
    { status: 502, json: { code: "instance_unreachable", message: "Ridgeline did not answer" } },
    ok("NW-812"),
  );
  await page.goto("/today");
  await key(page, "NW-812").click();

  const m = modal(page, "NW-812");
  await expect(m).toContainText("Could not read NW-812: Ridgeline did not answer");
  await m.getByRole("button", { name: "Retry" }).click();
  await expect(m).toContainText("Description of NW-812");
  await expect(m).not.toContainText("Could not read");
});

test("closing during the fetch ignores the answer", async ({ page }) => {
  const hold = gate();
  const aborted = cancelled(page);
  await detailsRoute(page, "NW-812", ok("NW-812", {}, hold));
  await detailsRoute(page, "NW-806", ok("NW-806"));
  await page.goto("/today");
  await key(page, "NW-812").click();
  await expect(modal(page, "NW-812")).toContainText("Loading…");
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await expect.poll(() => aborted.some((u) => u.endsWith("/api/issues/1/NW-812"))).toBe(true);

  await key(page, "NW-806").click();
  await expect(modal(page, "NW-806")).toContainText("Description of NW-806");
  hold.release();
  await page.waitForTimeout(300);
  const open = page.locator("dialog[open]");
  await expect(open).toHaveCount(1);
  await expect(open).toHaveAttribute("aria-label", "NW-806 details");
  await expect(open).not.toContainText("NW-812 ");
  await expect(open).not.toContainText("Description of NW-812");
});

// Retry only exists on a painted failure, so no read is in flight when it is pressed:
// what can still be in flight afterwards is the retry's own read, and closing must silence it.
test("a Retry answered after the modal closed paints nothing", async ({ page }) => {
  const retryHold = gate();
  const aborted = cancelled(page);
  await detailsRoute(
    page,
    "NW-812",
    { status: 502, json: { code: "instance_unreachable", message: "no answer" } },
    ok("NW-812", { descriptionHtml: "<p>late retry</p>" }, retryHold),
  );
  await detailsRoute(page, "NW-806", ok("NW-806"));
  await page.goto("/today");
  await key(page, "NW-812").click();
  await modal(page, "NW-812").getByRole("button", { name: "Retry" }).click();
  await expect(modal(page, "NW-812")).toContainText("Loading…");
  await page.keyboard.press("Escape");
  await expect.poll(() => aborted.some((u) => u.endsWith("/api/issues/1/NW-812"))).toBe(true);
  await key(page, "NW-806").click();
  await expect(modal(page, "NW-806")).toContainText("Description of NW-806");
  retryHold.release();
  await page.waitForTimeout(300);
  await expect(page.locator("dialog[open]")).toHaveCount(1);
  await expect(page.locator("dialog[open]")).not.toContainText("late retry");
});

test("focus moves into the modal, Escape closes it, and focus returns to the key", async ({
  page,
}) => {
  await detailsRoute(page, "NW-812", ok("NW-812"));
  await page.goto("/today");
  await key(page, "NW-812").click();
  const m = modal(page, "NW-812");
  await expect(m).toBeVisible();
  await expect(m.getByRole("button", { name: "Close" })).toBeFocused();
  await expect(m).toContainText("Description of NW-812");
  await expect(m.getByRole("button", { name: "Close" })).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await expect(page.locator("that-ticket-details")).toHaveCount(0);
  await expect(key(page, "NW-812")).toBeFocused();
});

test("a script and an onerror in a description do not run when the modal opens", async ({
  page,
}) => {
  await page.route("**/api/instances/1/image**", (route) => route.fulfill({ status: 404, body: "" }));
  await detailsRoute(
    page,
    "NW-812",
    ok("NW-812", {
      descriptionHtml:
        '<p>kept text</p><script>window.__ran = "script"</script>' +
        '<img src="/secure/attachment/10/a.png" alt="shot" onerror="window.__ran = \'onerror\'">',
    }),
  );
  await page.goto("/today");
  await key(page, "NW-812").click();
  const m = modal(page, "NW-812");
  await expect(m).toContainText("kept text");
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => (window as unknown as { __ran?: string }).__ran)).toBeUndefined();
  await expect(m.locator("script")).toHaveCount(0);
  await expect(m.locator("[onerror]")).toHaveCount(0);
});
