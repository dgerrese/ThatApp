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
            colourSlot: 0,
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

const PEOPLE = [
  { accountId: "5b10ac8d82e05b22cc7d4ef5", displayName: "Mark Jansen" },
  { accountId: "acct-sanne", displayName: "Sanne de Vries" },
  { accountId: "acct-omar", displayName: "Omar Haddad" },
  { accountId: "5b10ac8d82e05b22cc7d4ef5", displayName: "Mark Jansen" },
  { accountId: "acct-li", displayName: "Li Wei" },
];
const NOW = Date.parse("2026-12-09T12:00:00Z");

/** Comment n of a thread: n hours before a fixed instant, so a higher n is newer. Times are never asserted: the real clock decides their words. */
const cmt = (n: number, over: Record<string, unknown> = {}) => ({
  id: String(10000 + n),
  author: PEOPLE[n % PEOPLE.length],
  created: new Date(NOW - (100 - n) * 3600_000).toISOString(),
  bodyHtml: `<p>Comment ${n}</p>`,
  ...over,
});
/** Newest first, as Jira's page is. */
const thread = (from: number, to: number) =>
  Array.from({ length: from - to + 1 }, (_, i) => cmt(from - i));
const pageOf = (startAt: number, total: number, comments: unknown[]): Answer => ({
  status: 200,
  json: { startAt, total, comments },
});

/** Each request takes the next answer, the last repeats. Returns the startAt of every request. */
async function commentsRoute(page: Page, key: string, ...answers: Answer[]): Promise<number[]> {
  const starts: number[] = [];
  await page.route(`**/api/issues/1/${key}/comments**`, async (route) => {
    const answer = answers[Math.min(starts.length, answers.length - 1)];
    starts.push(Number(new URL(route.request().url()).searchParams.get("startAt") ?? "0"));
    if (answer === undefined) throw new Error("no answer");
    await answer.hold?.promise;
    await route.fulfill({ status: answer.status, json: answer.json });
  });

  return starts;
}

async function openWithComments(
  page: Page,
  ...answers: Answer[]
): Promise<{ m: Locator; starts: number[] }> {
  await detailsRoute(page, "NW-812", ok("NW-812", { descriptionHtml: LONG_HTML }));
  const starts = await commentsRoute(page, "NW-812", ...answers);
  await page.goto("/today");
  await key(page, "NW-812").click();

  return { m: modal(page, "NW-812"), starts };
}

const LONG_HTML = Array.from(
  { length: 60 },
  (_, i) => `<p>Paragraph ${i} of a long description.</p>`,
).join("");

test.beforeEach(async ({ page }) => {
  page.on("pageerror", (error) => {
    throw error;
  });
  await stubToday(page);
  await page.route("**/api/issues/1/*/comments**", (route) =>
    route.fulfill({ status: 200, json: { startAt: 0, total: 0, comments: [] } }),
  );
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

test("the dialog's line height is 1.5 times its font size, as in the drawing", async ({ page }) => {
  await detailsRoute(page, "NW-812", ok("NW-812"));
  await page.goto("/today");
  await key(page, "NW-812").click();
  const m = modal(page, "NW-812");
  await expect(m).toContainText("Description of NW-812");
  const [lineHeight, fontSize] = await m.evaluate((e) => {
    const style = getComputedStyle(e);

    return [parseFloat(style.lineHeight), parseFloat(style.fontSize)];
  });
  expect(lineHeight / fontSize).toBeCloseTo(1.5, 5);
});

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

/** Opens NW-812 on Today with the given description and returns its modal. */
async function openWith(page: Page, descriptionHtml: string): Promise<Locator> {
  await detailsRoute(page, "NW-812", ok("NW-812", { descriptionHtml }));
  await page.goto("/today");
  await key(page, "NW-812").click();
  const m = modal(page, "NW-812");
  await expect(m.locator("[data-details-body]")).not.toContainText("Loading…");

  return m;
}

const LONG = Array.from({ length: 60 }, (_, i) => `<p>Paragraph ${i} of a long description.</p>`).join("");

test("two clicks before the chunk arrives open one modal", async ({ page }) => {
  await detailsRoute(page, "NW-812", ok("NW-812"));
  await page.goto("/today");
  await key(page, "NW-812").evaluate((a) => {
    a.click();
    a.click();
  });
  await expect(modal(page, "NW-812")).toBeVisible();
  await page.waitForTimeout(300);
  await expect(page.locator("that-ticket-details")).toHaveCount(1);
});

test("the layout toggle switches, and the choice is remembered", async ({ page }) => {
  const m = await openWith(page, "<p>Body</p>");
  const toggle = m.getByRole("button", { name: "show details beside" });
  expect((await m.boundingBox())?.width).toBe(680);
  const row = m.locator("dl").locator("xpath=..");
  const rowBox = await row.boundingBox();
  const toggleBox = await toggle.boundingBox();
  if (rowBox === null || toggleBox === null) throw new Error("no boxes");
  expect(Math.abs(toggleBox.x + toggleBox.width - (rowBox.x + rowBox.width))).toBeLessThanOrEqual(8);

  await toggle.click();
  const beside = m.getByRole("button", { name: "show details above" });
  await expect(beside).toBeVisible();
  expect((await m.boundingBox())?.width).toBe(920);
  const aside = m.locator("aside");
  const asideBox = await aside.boundingBox();
  const besideBox = await beside.boundingBox();
  if (asideBox === null || besideBox === null) throw new Error("no boxes");
  expect(asideBox.width).toBe(260);
  expect(besideBox.y - asideBox.y).toBeLessThan(16);
  expect(asideBox.x + asideBox.width - (besideBox.x + besideBox.width)).toBeLessThan(16);

  await page.reload();
  await key(page, "NW-812").click();
  await expect(modal(page, "NW-812").locator("aside")).toBeVisible();
  expect((await modal(page, "NW-812").boundingBox())?.width).toBe(920);
});

for (const layout of ["above", "beside"] as const) {
  test(`the toggle's tooltip is fully visible in details ${layout === "above" ? "above" : "beside"}`, async ({
    page,
  }) => {
    await page.addInitScript((l) => localStorage.setItem("ticket-details-layout", l), layout);
    const m = await openWith(page, LONG);
    const toggle = m.locator("[data-details-body] button[aria-label^='show details']");
    await toggle.hover();
    const tip = m.locator("that-tooltip").filter({ hasText: /^show details/ });
    await expect(tip).toBeVisible();
    const tipBox = await tip.boundingBox();
    const toggleBox = await toggle.boundingBox();
    const view = page.viewportSize();
    if (tipBox === null || toggleBox === null || view === null) throw new Error("no boxes");
    expect(tipBox.x).toBeGreaterThanOrEqual(0);
    expect(tipBox.x + tipBox.width).toBeLessThanOrEqual(view.width);
    expect(tipBox.y).toBeGreaterThanOrEqual(toggleBox.y + toggleBox.height - 1);
    expect(tipBox.y + tipBox.height).toBeLessThanOrEqual(view.height);
    // pointer-events: none keeps it out of elementsFromPoint; the top layer is what stops clipping.
    expect(await tip.evaluate((e) => e.matches(":popover-open"))).toBe(true);
  });
}

test("in details beside, the text scrolls and the details stay", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("ticket-details-layout", "beside"));
  const m = await openWith(page, LONG);
  const aside = m.locator("aside");
  const column = m.locator("[data-details-body] > div").first();
  const before = (await aside.boundingBox())?.y;
  await column.evaluate((e) => e.scrollBy(0, 400));
  expect(await column.evaluate((e) => e.scrollTop)).toBeGreaterThan(0);
  expect((await aside.boundingBox())?.y).toBe(before);
});

test("the modal stops at the window's height", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 700 });
  const m = await openWith(page, LONG);
  expect((await m.boundingBox())?.height).toBeLessThanOrEqual(700 - 64);
  const scroller = m.locator("[data-details-body]");
  expect(await scroller.evaluate((e) => e.scrollHeight > e.clientHeight)).toBe(true);
});

test("strong is bold and em is italic without rules of their own", async ({ page }) => {
  const m = await openWith(page, "<p><strong>s</strong><em>e</em></p>");
  const style = (sel: string, prop: "fontWeight" | "fontStyle") =>
    m.locator(sel).evaluate((e, p) => getComputedStyle(e)[p], prop);
  expect(await style(".that-rich strong", "fontWeight")).toBe("700");
  expect(await style(".that-rich em", "fontStyle")).toBe("italic");
});

test("code blocks keep their line breaks", async ({ page }) => {
  const m = await openWith(page, "<pre><code>a\nb</code></pre>");
  const pre = m.locator(".that-rich pre");
  expect(await pre.evaluate((e) => getComputedStyle(e).whiteSpace)).toMatch(/^pre/);
  const lineHeight = await pre.evaluate((e) => parseFloat(getComputedStyle(e).lineHeight));
  expect((await pre.boundingBox())?.height).toBeGreaterThan(lineHeight * 1.5);
});

/** Opens NW-812 with `html` as the description or as the one comment's body, and returns the modal and that rich element. */
async function openRich(
  page: Page,
  target: "description" | "comment",
  html: string,
): Promise<{ m: Locator; rich: Locator }> {
  if (target === "description") {
    const m = await openWith(page, html);

    return { m, rich: m.locator(".that-rich:not(.that-comment)") };
  }
  await detailsRoute(page, "NW-812", ok("NW-812", { descriptionHtml: "<p>d</p>" }));
  await commentsRoute(page, "NW-812", pageOf(0, 1, [cmt(1, { bodyHtml: html })]));
  await page.goto("/today");
  await key(page, "NW-812").click();
  const m = modal(page, "NW-812");
  await expect(m.locator(ITEMS)).toHaveCount(1);

  return { m, rich: m.locator("[data-comment-id] .that-comment") };
}

for (const target of ["description", "comment"] as const) {
  test(`the ${target} is sanitised`, async ({ page }) => {
    const evil: string[] = [];
    page.on("request", (r) => {
      if (/evil\.test|jira\.example\.test\/(secure|f)/.test(r.url())) evil.push(r.url());
    });
    // A 404 makes the probe image fail, so a surviving onerror would run.
    await page.route("**/api/instances/1/image**", (route) =>
      route.fulfill({ status: 404, body: "" }),
    );
    await page.goto("/today");
    expect(await page.evaluate(() => typeof Element.prototype.setHTML)).toBe("function");

    const { rich, m } = await openRich(
      page,
      target,
      '<p id="keep">ok</p><script>window.__p="script"</script>' +
        '<img src="/secure/attachment/10/a.png" alt="shot" onerror="window.__p=\'onerror\'">' +
        '<a id="js" href="javascript:window.__p=\'js\'">j-link</a>' +
        '<iframe src="https://evil.test/f"></iframe>' +
        '<b id="b" onclick="window.__p=\'onclick\'">bold</b>' +
        '<svg><circle r="1"></circle></svg><math><mi>x</mi></math>',
    );
    await rich.locator("b").click();
    await rich.getByText("j-link").click();
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => (window as unknown as { __p?: string }).__p)).toBeUndefined();
    await expect(rich.locator("script")).toHaveCount(0);
    await expect(rich.locator("iframe")).toHaveCount(0);
    await expect(rich.locator("svg, math")).toHaveCount(0);
    expect(await rich.evaluate((e) => e.querySelectorAll("[onerror],[onclick]").length)).toBe(0);
    expect(await rich.evaluate((e) => e.innerHTML.includes("javascript:"))).toBe(false);
    await expect(rich).toContainText("j-link");
    // A legitimate image survives, pointing at the proxy.
    await expect(rich.locator("img")).toHaveAttribute(
      "src",
      "/api/instances/1/image?src=%2Fsecure%2Fattachment%2F10%2Fa.png",
    );
    expect(evil).toEqual([]);
  });

  test(`data attributes do not survive the sanitiser, so a ${target} cannot open a details modal`, async ({
    page,
  }) => {
    const { rich, m } = await openRich(
      page,
      target,
      '<span id="trap" data-details-key="X-1">x</span>',
    );
    await expect(rich).toContainText("x");
    await expect(m.locator("[data-details-key]")).toHaveCount(0);
    await rich.getByText("x", { exact: true }).click();
    await expect(page.locator("that-ticket-details")).toHaveCount(1);
  });

  test(`elements the sanitiser does not know keep their text in a ${target}`, async ({ page }) => {
    const { rich, m } = await openRich(
      page,
      target,
      '<font color="red">f-text</font><time>t-text</time><details><summary>s-text</summary>d-text</details>',
    );
    for (const word of ["f-text", "t-text", "s-text", "d-text"])
      await expect(rich).toContainText(word);
  });
}

test("an image renders inline through the endpoint and never from Jira", async ({ page }) => {
  // The raw src is relative: before the rewrite it would resolve against the app or the site.
  const raw: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/secure/")) raw.push(r.url());
  });
  const proxied: string[] = [];
  await page.route("**/api/instances/1/image**", (route) => {
    proxied.push(new URL(route.request().url()).searchParams.get("src") ?? "");
    return route.fulfill({ status: 200, contentType: "image/png", body: PNG });
  });
  const m = await openWith(
    page,
    '<p><img src="/secure/attachment/10001/shot.png" srcset="/secure/attachment/10001/big.png 2x" alt="shot"></p>',
  );
  const img = m.locator(".that-rich img");
  await expect.poll(() => img.evaluate((e: HTMLImageElement) => e.naturalWidth)).toBe(1);
  expect(proxied).toContain("/secure/attachment/10001/shot.png");
  expect(raw).toEqual([]);

  // A repaint must keep the loaded image: a rebuilt <img> is not complete for a frame in Firefox.
  const kept = await page.evaluate(() => {
    document.querySelector<HTMLElement>("dialog button[aria-label='show details beside']")?.click();
    const shown = document.querySelector<HTMLImageElement>("dialog .that-rich img");

    return shown?.complete === true && shown.naturalWidth === 1;
  });
  expect(kept).toBe(true);
  expect(proxied).toHaveLength(1);
});

test("description links open in a new tab, and a relative link without a site is text", async ({
  page,
}) => {
  const m = await openWith(
    page,
    '<p><a href="https://other.example.test/x">abs</a> <a href="/browse/NW-1">rel</a></p>',
  );
  const abs = m.locator(".that-rich a", { hasText: "abs" });
  await expect(abs).toHaveAttribute("target", "_blank");
  await expect(abs).toHaveAttribute("rel", "noopener");
  await expect(m.locator(".that-rich a", { hasText: "rel" })).toHaveAttribute(
    "href",
    "https://jira.example.test/browse/NW-1",
  );

  await page.keyboard.press("Escape");
  await detailsRoute(
    page,
    "NW-806",
    ok("NW-806", { siteUrl: "", descriptionHtml: '<p><a href="/browse/NW-1">rel-text</a></p>' }),
  );
  await key(page, "NW-806").click();
  const second = modal(page, "NW-806");
  await expect(second.locator(".that-rich")).toContainText("rel-text");
  await expect(second.locator(".that-rich a")).toHaveCount(0);
});

test("opened from a Today card, the header carries the instance's dot, and the key cell none", async ({
  page,
}) => {
  const m = await openWith(page, "<p>Body</p>");
  const headerDot = m.locator("> div:first-child i");
  await expect(headerDot).toHaveCount(1);
  const colour = (l: Locator) => l.evaluate((e) => getComputedStyle(e).backgroundColor);
  const cardDot = page.locator("section[aria-labelledby='today-instance-1'] > div > span").first();
  expect(await colour(headerDot)).toBe(await colour(cardDot));
  // No holder span around the key: the dot sits in the card heading, not the key cell.
  expect(await key(page, "NW-812").evaluate((e) => e.parentElement?.localName)).toBe("td");
});

// Task 10: every other key opens the modal too.
const headerDot = (m: Locator): Locator => m.locator("> div:first-child i");

// Position 1 paints hue 175, position 0 hue 265 (instance-hue.ts); the dot is the one in the header.
async function expectHeaderDot(m: Locator, hue = 175): Promise<void> {
  await expect(headerDot(m)).toHaveCount(1);
  await expect(headerDot(m)).toHaveAttribute("style", new RegExp(`--h:\\s*${hue}\\b`));
}

/** The aria-label of the dialog on top at the middle of m. */
async function dialogOnTopAtCentreOf(page: Page, m: Locator): Promise<string> {
  const box = await m.boundingBox();
  if (box === null) throw new Error("the modal has no box");

  return page.evaluate(
    ([x, y]) => {
      if (x === undefined || y === undefined) return "";

      return document.elementFromPoint(x, y)?.closest("dialog")?.ariaLabel ?? "";
    },
    [box.x + box.width / 2, box.y + box.height / 2],
  );
}

const WEEK = "2026-09-07";
const DAYS = ["07", "08", "09", "10", "11", "12", "13"].map((d) => `2026-09-${d}`);

async function stubWeek(page: Page, url = "https://jira.example.test/browse/NW-812"): Promise<void> {
  await page.route("**/api/week**", (route) =>
    route.fulfill({
      status: 200,
      json: {
        start: WEEK,
        end: DAYS[6],
        prevStart: "2026-08-31",
        nextStart: "2026-09-14",
        weekNumber: 37,
        days: DAYS.map((day) => ({ day, seconds: 0, pushState: null })),
        rows: [
          {
            instanceId: 1,
            instanceName: "Ridgeline",
            instancePosition: 1,
            instanceColourSlot: 1,
            issueKey: "NW-812",
            url,
            summary: "Export drops a day",
            cells: DAYS.map(() => ({ seconds: 0, pushState: null })),
            seconds: 0,
          },
        ],
        seconds: 0,
      },
    }),
  );
}

test.describe("Week key", () => {
  test("a plain click opens the modal with the instance dot", async ({ page }) => {
    await stubWeek(page);
    await detailsRoute(page, "NW-812", ok("NW-812"));
    await page.goto("/week");
    await key(page, "NW-812").click();
    await expect(modal(page, "NW-812")).toBeVisible();
    await expectHeaderDot(modal(page, "NW-812"));
  });

  test("Ctrl-click opens Jira, not the modal", async ({ page, context }) => {
    await stubWeek(page);
    await page.goto("/week");
    const opened = context.waitForEvent("page");
    await key(page, "NW-812").click({ modifiers: ["ControlOrMeta"] });
    await opened;
    await expect(page.locator("dialog[open]")).toHaveCount(0);
  });

  test("middle-click opens Jira, not the modal", async ({ page, context }) => {
    await stubWeek(page);
    await page.goto("/week");
    const opened = context.waitForEvent("page");
    await key(page, "NW-812").click({ button: "middle" });
    await opened;
    await expect(page.locator("dialog[open]")).toHaveCount(0);
  });

  test("a key with no site is a button and still opens the modal", async ({ page }) => {
    await stubWeek(page, "");
    await detailsRoute(page, "NW-812", ok("NW-812", { siteUrl: "" }));
    await page.goto("/week");
    await page.getByRole("button", { name: "NW-812", exact: true }).click();
    await expect(modal(page, "NW-812")).toBeVisible();
  });
});

test("Week: Escape closes the modal and focus returns to the Week key", async ({ page }) => {
  await stubWeek(page);
  await detailsRoute(page, "NW-812", ok("NW-812"));
  await page.goto("/week");
  await key(page, "NW-812").click();
  await expect(modal(page, "NW-812")).toContainText("Description of NW-812");
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await expect(key(page, "NW-812")).toBeFocused();
});

test("Today middle-click on a key opens Jira, not the modal", async ({ page, context }) => {
  await page.goto("/today");
  const opened = context.waitForEvent("page");
  await key(page, "NW-812").click({ button: "middle" });
  await opened;
  await expect(page.locator("dialog[open]")).toHaveCount(0);
});

test.describe("search key", () => {
  test("a click opens the modal with the instance dot; the row does not double-fire", async ({
    page,
  }) => {
    await page.route("**/api/issues/search**", (route) =>
      route.fulfill({
        status: 200,
        json: {
          results: [
            {
              instanceId: 1,
              instanceName: "Ridgeline",
              instancePosition: 1,
              instanceColourSlot: 1,
              key: "SRCH-1",
              summary: "Found it",
              status: "To Do",
              url: "https://jira.example.test/browse/SRCH-1",
            },
          ],
          errors: [],
        },
      }),
    );
    await detailsRoute(page, "SRCH-1", ok("SRCH-1"));
    await page.goto("/today");
    await page.getByRole("textbox", { name: "Search all instances" }).fill("srch");
    await key(page, "SRCH-1").click();
    const m = modal(page, "SRCH-1");
    await expect(m).toBeVisible();
    await expectHeaderDot(m);
    await expect(page.locator("dialog[open]")).toHaveCount(1);
  });

  test("Escape closes the modal; the search panel has closed, so focus returns to the search field", async ({ page }) => {
    await page.route("**/api/issues/search**", (route) =>
      route.fulfill({
        status: 200,
        json: {
          results: [
            {
              instanceId: 1,
              instanceName: "Ridgeline",
              instancePosition: 1,
              instanceColourSlot: 1,
              key: "SRCH-1",
              summary: "Found it",
              status: "To Do",
              url: "https://jira.example.test/browse/SRCH-1",
            },
          ],
          errors: [],
        },
      }),
    );
    await detailsRoute(page, "SRCH-1", ok("SRCH-1"));
    await page.goto("/today");
    const field = page.getByRole("textbox", { name: "Search all instances" });
    await field.fill("srch");
    await key(page, "SRCH-1").click();
    await expect(modal(page, "SRCH-1")).toContainText("Description of SRCH-1");
    await page.keyboard.press("Escape");
    await expect(page.locator("dialog[open]")).toHaveCount(0);
    // The panel closed on focusout when the modal took focus, so the key is gone: the field takes
    // focus, and the panel stays closed.
    await expect(key(page, "SRCH-1")).toHaveCount(0);
    await expect(field).toBeFocused();
  });

  test("Ctrl-click opens Jira, not the modal", async ({ page, context }) => {
    await page.route("**/api/issues/search**", (route) =>
      route.fulfill({
        status: 200,
        json: {
          results: [
            {
              instanceId: 1,
              instanceName: "Ridgeline",
              instancePosition: 1,
              instanceColourSlot: 1,
              key: "SRCH-1",
              summary: "Found it",
              status: "To Do",
              url: "https://jira.example.test/browse/SRCH-1",
            },
          ],
          errors: [],
        },
      }),
    );
    await page.goto("/today");
    await page.getByRole("textbox", { name: "Search all instances" }).fill("srch");
    const opened = context.waitForEvent("page");
    await key(page, "SRCH-1").click({ modifiers: ["ControlOrMeta"] });
    await opened;
    await expect(page.locator("dialog[open]")).toHaveCount(0);
  });
});

async function openEntryDialog(page: Page): Promise<Locator> {
  await detailsRoute(page, "NW-812", ok("NW-812"));
  await page.goto("/today");
  await page.getByRole("button", { name: /Log time against NW-812/ }).click();
  const entry = page.locator("that-entry-dialog dialog");
  await expect(entry).toBeVisible();

  return entry;
}

test.describe("entry dialog key, stacked", () => {
  test("opens above the dialog, Escape closes only the modal and focus returns to the key", async ({
    page,
  }) => {
    const entry = await openEntryDialog(page);
    const k = entry.locator(".that-key");
    await k.click();
    const m = modal(page, "NW-812");
    await expect(m).toBeVisible();
    await expectHeaderDot(m, 265);
    expect(await dialogOnTopAtCentreOf(page, m)).toBe("NW-812 details");

    await page.keyboard.press("Escape");
    await expect(m).toHaveCount(0);
    await expect(entry).toHaveAttribute("open", "");
    await expect(k).toBeFocused();
  });

  test("a tooltip open on the modal's toggle takes the first Escape", async ({ page }) => {
    const entry = await openEntryDialog(page);
    await entry.locator(".that-key").click();
    const m = modal(page, "NW-812");
    await expect(m).toContainText("Description of NW-812");
    const toggle = m.getByRole("button", { name: "show details beside" });
    await toggle.hover();
    const tip = page.locator("that-tooltip:popover-open");
    await expect(tip).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(tip).toHaveCount(0);
    await expect(m).toBeVisible();
  });

  test("Enter on the focused key opens the modal", async ({ page }) => {
    const entry = await openEntryDialog(page);
    await entry.locator(".that-key").focus();
    await page.keyboard.press("Enter");
    await expect(modal(page, "NW-812")).toBeVisible();
  });
});

async function stubRunning(page: Page): Promise<void> {
  await page.route("**/api/timer", (route) =>
    route.fulfill({
      status: 200,
      json: {
        running: {
          instanceId: 1,
          instanceName: "Ridgeline",
          instancePosition: 1,
          instanceColourSlot: 1,
          issueKey: "NW-812",
          startedAt: new Date(Date.now() - 600_000).toISOString(),
        },
        stopped: null,
      },
    }),
  );
}

test("the rail's key opens the modal; its loading header has the key and instance, no h2", async ({
  page,
}) => {
  await stubRunning(page);
  const hold = gate();
  await detailsRoute(page, "NW-812", ok("NW-812", {}, hold));
  await page.goto("/today");
  await page.locator("#rail-timer [tabindex='0']").first().click();
  const m = modal(page, "NW-812");
  await expect(m).toContainText("NW-812");
  await expect(m).toContainText("Ridgeline");
  await expect(m.locator("h2")).toHaveCount(0);
  await expectHeaderDot(m);
  hold.release();
  await expect(m).toContainText("Description of NW-812");
});

test("the stop dialog's key opens the modal above it, and Escape closes only the modal", async ({
  page,
}) => {
  await stubRunning(page);
  await detailsRoute(page, "NW-812", ok("NW-812"));
  await page.goto("/today");
  await page.locator("#rail-timer").getByRole("button", { name: "stop timer" }).click();
  const stop = page.locator("that-stop-dialog dialog");
  await expect(stop).toBeVisible();
  const k = stop.locator(".that-key");
  await k.click();
  const m = modal(page, "NW-812");
  await expect(m).toBeVisible();
  await expectHeaderDot(m);
  expect(await dialogOnTopAtCentreOf(page, m)).toBe("NW-812 details");
  await page.keyboard.press("Escape");
  await expect(m).toHaveCount(0);
  await expect(stop).toHaveAttribute("open", "");
  await expect(k).toBeFocused();
});

const ITEMS = "[data-comment-id]";
const heading = (m: Locator): Locator => m.locator("h3", { hasText: "Comments" });
const older = (m: Locator): Locator => m.locator("[data-older]");

test("the latest 10 comments, newest first, with the count and the older button", async ({
  page,
}) => {
  const { m, starts } = await openWithComments(page, pageOf(0, 14, thread(14, 5)));
  await expect(heading(m)).toHaveText("Comments 10 of 14");
  await expect(m.locator(ITEMS)).toHaveCount(10);
  await expect(m.locator(ITEMS).first()).toHaveAttribute("data-comment-id", "10014");
  await expect(m.locator(ITEMS).last()).toHaveAttribute("data-comment-id", "10005");
  await expect(older(m)).toHaveText("Show 4 older comments");
  expect(starts).toEqual([0]);
  // The drawing's gap from the word to the count: a space plus the count's 6px margin.
  const gap = await heading(m).evaluate((h) => {
    const word = document.createRange();
    word.setStart(h.firstChild!, 0);
    word.setEnd(h.firstChild!, "Comments".length);

    return h.querySelector("span")!.getBoundingClientRect().left - word.getBoundingClientRect().right;
  });
  expect(gap).toBeGreaterThan(9.5);
  expect(gap).toBeLessThan(10.5);
});

test("Show older appends the next page in place", async ({ page }) => {
  // Page 2 repeats comment 5, as a comment posted in between would make it.
  const { m, starts } = await openWithComments(
    page,
    pageOf(0, 14, thread(14, 5)),
    pageOf(10, 14, thread(5, 1)),
  );
  const scroller = m.locator("[data-details-body]");
  await expect(older(m)).toBeVisible();
  await scroller.evaluate((e) => e.scrollTo(0, e.scrollHeight));
  const before = await scroller.evaluate((e) => e.scrollTop);
  expect(before).toBeGreaterThan(0);
  await older(m).focus();
  await page.keyboard.press("Enter");

  await expect(m.locator(ITEMS)).toHaveCount(14);
  await expect(m.locator('[data-comment-id="10005"]')).toHaveCount(1);
  await expect(heading(m)).toHaveText("Comments 14");
  await expect(older(m)).toHaveCount(0);
  await expect(m.locator('[data-comment-id="10004"]')).toBeFocused();
  expect(starts).toEqual([0, 10]);
  expect(await scroller.evaluate((e) => e.scrollTop)).toBeGreaterThanOrEqual(before);
});

test("with 25 comments the button stays focused and reads Show 10, then Show 5", async ({
  page,
}) => {
  const { m, starts } = await openWithComments(
    page,
    pageOf(0, 25, thread(25, 16)),
    pageOf(10, 25, thread(15, 6)),
    pageOf(20, 25, thread(5, 1)),
  );
  await expect(older(m)).toHaveText("Show 10 older comments");
  await older(m).focus();
  await page.keyboard.press("Enter");
  await expect(m.locator(ITEMS)).toHaveCount(20);
  await expect(older(m)).toHaveText("Show 5 older comments");
  await expect(older(m)).toBeFocused();
  expect(starts).toEqual([0, 10]);
});

test("a comments failure says what failed, keeps the modal working, and Retry loads them without reloading the details", async ({
  page,
}) => {
  const detailCalls: string[] = [];
  page.on("request", (r) => {
    if (r.url().endsWith("/api/issues/1/NW-812")) detailCalls.push(r.url());
  });
  const { m } = await openWithComments(
    page,
    {
      status: 502,
      json: { code: "instance_unreachable", message: "Jira did not answer" },
    },
    pageOf(0, 3, thread(3, 1)),
  );
  await expect(m).toContainText("Could not read the comments: Jira did not answer");
  await expect(m).toContainText("Paragraph 0 of a long description.");
  await expect(m.locator("that-estimate [data-line]")).toBeVisible();
  await m.getByRole("button", { name: "show details beside" }).click();
  await expect(m).toHaveAttribute("data-layout", "beside");
  await m.getByRole("button", { name: "show details above" }).click();

  const scroller = m.locator("[data-details-body]");
  await scroller.evaluate((e) => e.scrollTo(0, 300));
  const before = await scroller.evaluate((e) => e.scrollTop);
  // dispatched, not clicked: a click would scroll the button into view and hide a scroll jump
  await m.locator("that-button").dispatchEvent("click");
  await expect(m.locator(ITEMS)).toHaveCount(3);
  expect(detailCalls).toHaveLength(1);
  expect(await scroller.evaluate((e) => e.scrollTop)).toBe(before);
});

test("a later page failure keeps the shown comments and retries that page", async ({ page }) => {
  const { m, starts } = await openWithComments(
    page,
    pageOf(0, 14, thread(14, 5)),
    { status: 502, json: { code: "instance_unreachable", message: "down" } },
    pageOf(10, 14, thread(4, 1)),
  );
  await older(m).click();
  await expect(m).toContainText("Could not read the comments: down");
  await expect(m.locator(ITEMS)).toHaveCount(10);
  await expect(older(m)).toHaveCount(0);
  await expect(m.getByRole("button", { name: "Retry" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(m.locator(ITEMS)).toHaveCount(14);
  expect(starts).toEqual([0, 10, 10]);
});

test("a page that adds nothing ends the paging", async ({ page }) => {
  const { m } = await openWithComments(page, pageOf(0, 14, thread(14, 5)), pageOf(10, 14, []));
  await older(m).click();
  await expect(older(m)).toHaveCount(0);
  await expect(heading(m)).toHaveText("Comments 10");
  await expect(m.locator(ITEMS)).toHaveCount(10);
});

test("closing while the comments load cancels them", async ({ page }) => {
  const hold = gate();
  const aborted = cancelled(page);
  const { m } = await openWithComments(page, {
    ...pageOf(0, 14, thread(14, 5)),
    hold,
  });
  await expect(m).toContainText("Loading comments…");
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await expect.poll(() => aborted.some((u) => u.includes("/comments"))).toBe(true);
  hold.release();
  await page.waitForTimeout(300);
});

test("the comments scroll with the description, above and beside", async ({ page }) => {
  const { m } = await openWithComments(page, pageOf(0, 14, thread(14, 5)));
  const list = m.locator("ul", { has: page.locator(ITEMS) });
  await expect(list).toBeVisible();
  expect(
    await list.evaluate((e) => e.closest(".overflow-y-auto")?.hasAttribute("data-details-body")),
  ).toBe(true);

  await m.getByRole("button", { name: "show details beside" }).click();
  await expect(m).toHaveAttribute("data-layout", "beside");
  expect(await list.evaluate((e) => e.closest("aside"))).toBeNull();
  expect(
    await list.evaluate((e) =>
      e.closest(".overflow-y-auto")?.parentElement?.hasAttribute("data-details-body"),
    ),
  ).toBe(true);
});

test("a comment image renders through the endpoint and is not fetched again when older comments load", async ({
  page,
}) => {
  const raw: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/secure/")) raw.push(r.url());
  });
  const proxied: string[] = [];
  await page.route("**/api/instances/1/image**", (route) => {
    proxied.push(new URL(route.request().url()).searchParams.get("src") ?? "");
    return route.fulfill({ status: 200, contentType: "image/png", body: PNG });
  });
  const first = thread(14, 5);
  first[8] = cmt(6, {
    bodyHtml: '<p><img src="/secure/attachment/10002/c.png" alt="c"></p>',
  });
  const { m } = await openWithComments(page, pageOf(0, 14, first), pageOf(10, 14, thread(4, 1)));
  const img = m.locator("[data-comment-id] img");
  await expect.poll(() => img.evaluate((e: HTMLImageElement) => e.naturalWidth)).toBe(1);
  await older(m).click();
  await expect(m.locator(ITEMS)).toHaveCount(14);
  await page.waitForTimeout(300);
  expect(proxied).toEqual(["/secure/attachment/10002/c.png"]);
  expect(raw).toEqual([]);
});

test("a comment by the reporter has the reporter's avatar colour", async ({ page }) => {
  // acct-sanne and the reporter's id hash to different hues, so a hue taken from the name or the position would show.
  const { m } = await openWithComments(
    page,
    pageOf(0, 5, [cmt(5), cmt(4), cmt(3), cmt(2), cmt(1)]),
  );
  const fill = (l: Locator) => l.evaluate((e) => getComputedStyle(e).backgroundColor);
  // PEOPLE[n % 5]: n=3 is the reporter, n=1 is acct-sanne.
  const byReporter = m.locator('[data-comment-id="10003"] .that-avatar');
  const bySanne = m.locator('[data-comment-id="10001"] .that-avatar');
  await expect(byReporter).toHaveText("MJ");
  const reporter = await fill(m.locator("dl .that-avatar"));
  expect(await fill(byReporter)).toBe(reporter);
  expect(await fill(bySanne)).not.toBe(reporter);

  const box = (l: Locator) => l.evaluate((e) => [e.clientWidth, e.clientHeight]);
  expect(await box(byReporter)).toEqual([30, 30]);
  expect(await box(m.locator("dl .that-avatar"))).toEqual([22, 22]);
});

const DOWN = { status: 502, json: { code: "instance_unreachable", message: "down" } };

test("Retry at the very bottom does not move the scroll position, while loading or after", async ({
  page,
}) => {
  const hold = gate();
  const { m } = await openWithComments(page, DOWN, { ...pageOf(0, 3, thread(3, 1)), hold });
  const scroller = m.locator("[data-details-body]");
  const retry = m.getByRole("button", { name: "Retry" });
  await expect(retry).toBeVisible();
  await scroller.evaluate((e) => e.scrollTo(0, e.scrollHeight));
  const before = await scroller.evaluate((e) => e.scrollTop);
  expect(before).toBeGreaterThan(0);

  await retry.click();
  await expect(m).toContainText("Loading comments…");
  expect(await scroller.evaluate((e) => e.scrollTop)).toBe(before);
  hold.release();
  await expect(m.locator(ITEMS)).toHaveCount(3);
  expect(await scroller.evaluate((e) => e.scrollTop)).toBe(before);
});

test("Retry pressed with Enter leaves focus in the section, on the first comment once they land", async ({
  page,
}) => {
  const hold = gate();
  const { m } = await openWithComments(page, DOWN, { ...pageOf(0, 3, thread(3, 1)), hold });
  const retry = m.getByRole("button", { name: "Retry" });
  await retry.focus();
  await page.keyboard.press("Enter");
  await expect(m).toContainText("Loading comments…");
  await expect(heading(m)).toBeFocused();
  hold.release();
  await expect(m.locator('[data-comment-id="10003"]')).toBeFocused();
});

test("pressing Show older twice while the page loads asks for it once", async ({ page }) => {
  const hold = gate();
  const { m, starts } = await openWithComments(
    page,
    pageOf(0, 14, thread(14, 5)),
    { ...pageOf(10, 14, thread(4, 1)), hold },
  );
  await older(m).focus();
  await page.keyboard.press("Enter");
  await expect(older(m)).toHaveAttribute("aria-disabled", "true");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(200);
  hold.release();
  await expect(m.locator(ITEMS)).toHaveCount(14);
  expect(starts).toEqual([0, 10]);
});
