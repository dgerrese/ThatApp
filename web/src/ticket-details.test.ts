import { test } from "node:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";

import type { DetailsTicket, IssueDetails } from "./types.ts";
import { paintBody, paintHeader, type DetailsState } from "./ticket-details.ts";

const dom = new Window();
Object.assign(globalThis, { document: dom.document });
const doc = dom.document as unknown as Document;

const TICKET: DetailsTicket = {
  instanceId: 1,
  issueKey: "NW-812",
  instanceName: "Northwind",
  instanceColourSlot: 0,
  summary: "Export drops a day",
};

function details(over: Partial<IssueDetails> = {}): IssueDetails {
  return {
    instanceId: 1,
    issueKey: "NW-812",
    summary: "Export drops the last day",
    status: "In Progress",
    priority: "High",
    reporter: { accountId: "acct-1", displayName: "Mark Jansen" },
    descriptionHtml: "<p>x</p>",
    siteUrl: "https://nw.example",
    url: "https://nw.example/browse/NW-812",
    ...over,
  };
}

function fragment(html: string): DocumentFragment {
  const t = doc.createElement("template");
  t.innerHTML = html;

  return t.content;
}

function loaded(over: Partial<IssueDetails> = {}, html = "<p>Body text</p>"): DetailsState {
  return { kind: "loaded", details: details(over), description: fragment(html) };
}

const noop = { retry: () => {}, toggle: () => {} };

function painted(state: DetailsState, layout: "above" | "beside", on = noop) {
  const dialog = doc.createElement("dialog") as unknown as HTMLDialogElement;
  const { host } = paintBody(dialog, state, layout, on);

  return { dialog, host };
}

const dts = (root: ParentNode) => Array.from(root.querySelectorAll("dt")).map((e) => e.textContent);
const text = (root: ParentNode, selector: string) =>
  root.querySelector(selector)?.textContent ?? null;

test("loading: a Loading line, no toggle, no estimate host", () => {
  const { dialog, host } = painted({ kind: "loading" }, "above");
  assert.equal((dialog.textContent ?? "").includes("Loading…"), true);
  assert.equal(dialog.querySelector("button") === null, true);
  assert.equal(host === null, true);
});

test("failed: the alert carries the message and Retry calls back", () => {
  let retried = 0;
  const message = "Could not read NW-812: the Jira site could not be reached";
  const { dialog, host } = painted({ kind: "failed", message }, "above", {
    ...noop,
    retry: () => retried++,
  });
  assert.equal(dialog.querySelector("that-alert")?.getAttribute("message"), message);
  assert.equal(dialog.querySelector("that-alert")?.getAttribute("tone"), "error");
  const retry = dialog.querySelector("that-button");
  assert.equal(retry?.getAttribute("label"), "Retry");
  retry?.dispatchEvent(new dom.Event("click") as unknown as Event);
  assert.equal(retried, 1);
  assert.equal(host === null, true);
});

test("loaded in A: details row above the description, toggle offers beside", () => {
  const { dialog, host } = painted(loaded(), "above");
  assert.equal(dialog.dataset["layout"], "above");
  assert.deepEqual(dts(dialog), ["Status", "Reporter", "Priority", "Estimate"]);
  assert.equal(dialog.querySelector("aside") === null, true);
  assert.equal(host?.tagName.toLowerCase(), "that-estimate");
  assert.equal(host?.closest("dd") !== null, true);
  const toggle = dialog.querySelector("button[aria-label]");
  assert.equal(toggle?.getAttribute("aria-label"), "show details beside");
  const scroll = dialog.querySelector("dl")?.closest(".overflow-y-auto");
  assert.equal(scroll?.querySelector(".that-rich")?.textContent, "Body text");
  assert.equal(text(dialog, "section h3"), "Description");
});

test("loaded in B: details in the aside, description in the other column", () => {
  const { dialog } = painted(loaded(), "beside");
  assert.equal(dialog.dataset["layout"], "beside");
  const aside = dialog.querySelector("aside");
  assert.deepEqual(dts(aside as unknown as ParentNode), [
    "Status",
    "Reporter",
    "Priority",
    "Estimate",
  ]);
  assert.equal((aside?.querySelector(".that-rich") ?? null) === null, true);
  assert.equal(dialog.querySelector(".that-rich")?.textContent, "Body text");
  const column = dialog.querySelector(".that-rich")?.closest(".overflow-y-auto");
  assert.equal((column?.querySelector("dl") ?? null) === null, true);
  assert.equal(
    dialog.querySelector("button[aria-label]")?.getAttribute("aria-label"),
    "show details above",
  );
});

test("the toggle calls back", () => {
  let toggled = 0;
  const { dialog } = painted(loaded(), "above", { ...noop, toggle: () => toggled++ });
  dialog
    .querySelector("button[aria-label]")
    ?.dispatchEvent(new dom.Event("click") as unknown as Event);
  assert.equal(toggled, 1);
});

test("a null reporter and priority read as a dash, an empty description as No description.", () => {
  const { dialog } = painted(loaded({ reporter: null, priority: "" }, ""), "above");
  const dds = Array.from(dialog.querySelectorAll("dd")).map((e) => e.textContent);
  assert.equal(dds[1], "—");
  assert.equal(dds[2], "—");
  assert.equal(text(dialog, ".that-rich"), null);
  assert.equal((dialog.textContent ?? "").includes("No description."), true);
});

test("the reporter gets coloured initials", () => {
  const { dialog } = painted(loaded(), "above");
  assert.equal(text(dialog, ".that-avatar"), "MJ");
});

test("a reporter without an account id shows the name and no avatar", () => {
  const { dialog } = painted(
    loaded({ reporter: { accountId: "", displayName: "Mark Jansen" } }),
    "above",
  );
  assert.equal(dialog.querySelector(".that-avatar") === null, true);
  assert.equal((dialog.textContent ?? "").includes("Mark Jansen"), true);
});

test("header: a chosen hue beats the slot on the dot (#33)", () => {
  const head = doc.createElement("div");
  paintHeader(head, { ...TICKET, instanceColourSlot: 1, instanceColourHue: 40 }, null, () => {});
  assert.equal(head.querySelector<HTMLElement>(".that-dot")?.style.getPropertyValue("--h"), "40");
});

test("header: dot only with a colour slot, Open in Jira only once loaded with a url", () => {
  const head = doc.createElement("div");
  const close = () => {};
  paintHeader(head, TICKET, null, close);
  assert.equal(head.querySelector(".that-dot") !== null, true);
  assert.equal(head.textContent?.includes("Open in Jira"), false);
  assert.equal(text(head, "h2"), "Export drops a day");

  paintHeader(head, { ...TICKET, instanceColourSlot: undefined }, null, close);
  assert.equal(head.querySelector(".that-dot") === null, true);

  paintHeader(head, TICKET, details(), close);
  assert.equal(text(head, "h2"), "Export drops the last day");
  assert.equal(head.querySelector("a")?.getAttribute("href"), "https://nw.example/browse/NW-812");
  assert.equal(head.querySelector("a")?.textContent, "Open in Jira");

  paintHeader(head, TICKET, details({ url: "" }), close);
  assert.equal(head.querySelector("a") === null, true);

  paintHeader(head, { ...TICKET, summary: undefined }, null, close);
  assert.equal(head.querySelector("h2") === null, true);
  assert.equal(text(head, ".font-mono"), "NW-812");
});

test("header: Close calls back", () => {
  const head = doc.createElement("div");
  let closed = 0;
  paintHeader(head, TICKET, null, () => closed++);
  head
    .querySelector("button[aria-label='Close']")
    ?.dispatchEvent(new dom.Event("click") as unknown as Event);
  assert.equal(closed, 1);
});

test("painting the same loaded state twice shows the description both times", () => {
  const state = loaded();
  const dialog = doc.createElement("dialog") as unknown as HTMLDialogElement;
  paintBody(dialog, state, "above", noop);
  paintBody(dialog, state, "beside", noop);
  assert.equal(text(dialog, ".that-rich"), "Body text");
});

test("a repaint moves the description's image instead of building it again", () => {
  const state = loaded({}, '<p>x<img src="/a.png"></p>');
  const dialog = doc.createElement("dialog") as unknown as HTMLDialogElement;
  paintBody(dialog, state, "above", noop);
  const first = dialog.querySelector("img");
  paintBody(dialog, state, "beside", noop);
  assert.equal(dialog.querySelector("img") === first, true);
  assert.equal(first === null, false);
});

function probe(): HTMLElement {
  const section = doc.createElement("section");
  section.setAttribute("data-probe", "");

  return section as unknown as HTMLElement;
}

test("the comments section follows the description, in the text column beside", () => {
  const above = doc.createElement("dialog") as unknown as HTMLDialogElement;
  const a = probe();
  paintBody(above, loaded(), "above", noop, a);
  assert.equal(a.previousElementSibling?.querySelector(".that-rich")?.textContent, "Body text");
  assert.equal(a.parentElement?.hasAttribute("data-details-body"), true);

  const beside = doc.createElement("dialog") as unknown as HTMLDialogElement;
  const b = probe();
  paintBody(beside, loaded(), "beside", noop, b);
  assert.equal(b.closest("aside") === null, true);
  assert.equal(b.previousElementSibling?.querySelector(".that-rich")?.textContent, "Body text");
});

test("one comments section survives a layout change", () => {
  const dialog = doc.createElement("dialog") as unknown as HTMLDialogElement;
  const p = probe();
  paintBody(dialog, loaded(), "beside", noop, p);
  paintBody(dialog, loaded(), "above", noop, p);
  assert.equal(dialog.querySelectorAll("[data-probe]").length, 1);
});
