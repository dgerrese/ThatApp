import { test } from "node:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";

import type { DetailsTicket } from "./types.ts";
import {
  detailsTicketOf,
  isPlainClick,
  listenForDetailsKeys,
  markDetailsKey,
} from "./ticket-key.ts";

const dom = new Window();
Object.assign(globalThis, { Element: dom.Element, HTMLElement: dom.HTMLElement });
const doc = dom.document as unknown as Document;

const TICKET: DetailsTicket = {
  instanceId: 3,
  issueKey: "NW-812",
  instanceName: "Northwind",
  instanceColourSlot: 1,
  summary: "Export drops a day",
};

function click(init: ConstructorParameters<typeof dom.MouseEvent>[1]): MouseEvent {
  return new dom.MouseEvent("click", {
    bubbles: true,
    cancelable: true,
    ...init,
  }) as unknown as MouseEvent;
}

function harness(tag: "a" | "span") {
  const el = doc.createElement(tag);
  const inner = doc.createElement("b");
  el.append(inner);
  markDetailsKey(el, TICKET);
  doc.body.replaceChildren(el);

  return { el, inner };
}

test("isPlainClick is true only for an unmodified primary click", () => {
  assert.equal(isPlainClick(click({})), true);
  for (const init of [
    { ctrlKey: true },
    { metaKey: true },
    { shiftKey: true },
    { altKey: true },
    { button: 1 },
  ]) {
    assert.equal(isPlainClick(click(init)), false, JSON.stringify(init));
  }
});

// One listener for the whole file: listenForDetailsKeys adds to the document and cannot be removed.
const opened: [DetailsTicket, HTMLElement][] = [];
listenForDetailsKeys(doc, (t, opener) => opened.push([t, opener]));

test("a plain click on a marked anchor opens once and stops the link", () => {
  opened.length = 0;
  const { el, inner } = harness("a");
  const event = click({});
  inner.dispatchEvent(event);
  assert.equal(opened.length, 1);
  assert.equal(opened[0]?.[0].issueKey, "NW-812");
  assert.equal(opened[0]?.[0].instanceId, 3);
  assert.equal(opened[0]?.[1] === (el as unknown as HTMLElement), true);
  assert.equal(event.defaultPrevented, true);
});

test("a Ctrl-click opens nothing and leaves the link alone", () => {
  opened.length = 0;
  const { inner } = harness("a");
  const event = click({ ctrlKey: true });
  inner.dispatchEvent(event);
  assert.equal(opened.length, 0);
  assert.equal(event.defaultPrevented, false);
});

test("a Meta-click opens nothing and leaves the link alone", () => {
  opened.length = 0;
  const { inner } = harness("a");
  const event = click({ metaKey: true });
  inner.dispatchEvent(event);
  assert.equal(opened.length, 0);
  assert.equal(event.defaultPrevented, false);
});

test("a middle-click (auxclick) opens nothing and leaves the link alone", () => {
  opened.length = 0;
  const { inner } = harness("a");
  const event = new dom.MouseEvent("auxclick", { bubbles: true, cancelable: true, button: 1 });
  inner.dispatchEvent(event as unknown as Event);
  assert.equal(opened.length, 0);
  assert.equal(event.defaultPrevented, false);
});

test("Enter and Space open a marked span, but Enter on an anchor does not", () => {
  const press = (target: Element, key: string) => {
    const event = new dom.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
    target.dispatchEvent(event as unknown as Event);
    return event.defaultPrevented;
  };
  opened.length = 0;
  const span = harness("span");
  assert.equal(press(span.el, "Enter"), true);
  assert.equal(press(span.el, " "), true);
  assert.equal(opened.length, 2);
  assert.equal(press(span.el, "a"), false);
  assert.equal(opened.length, 2);

  opened.length = 0;
  const anchor = harness("a");
  assert.equal(press(anchor.el, "Enter"), false);
  assert.equal(opened.length, 0);
});

test("markDetailsKey makes a span a button and leaves an anchor alone", () => {
  const span = doc.createElement("span");
  markDetailsKey(span, TICKET);
  assert.equal(span.getAttribute("role"), "button");
  assert.equal(span.getAttribute("tabindex"), "0");
  const a = doc.createElement("a");
  markDetailsKey(a, TICKET);
  assert.equal(a.getAttribute("role"), null);
  assert.equal(a.getAttribute("tabindex"), null);
});

test("detailsTicketOf round-trips a ticket with and without colour slot and summary", () => {
  const full = doc.createElement("span");
  markDetailsKey(full, TICKET);
  assert.equal(full.getAttribute("data-details-colour-slot"), "1");
  assert.deepEqual(detailsTicketOf(full), TICKET);

  const bare: DetailsTicket = { instanceId: 2, issueKey: "X-1", instanceName: "X" };
  const el = doc.createElement("span");
  markDetailsKey(el, bare);
  assert.deepEqual(detailsTicketOf(el), bare);
  assert.equal(detailsTicketOf(doc.createElement("span")), null);
});

test("a second listenForDetailsKeys call on the same document adds nothing", () => {
  const second: DetailsTicket[] = [];
  listenForDetailsKeys(doc, (t) => second.push(t));
  const before = opened.length;
  const { el } = harness("span");
  el.dispatchEvent(click({}));
  assert.equal(opened.length - before, 1);
  assert.equal(second.length, 0);
});

test("a marked key inside a row with its own click handler opens once, and the row still hears it", () => {
  const row = doc.createElement("div");
  const key = doc.createElement("span");
  markDetailsKey(key, TICKET);
  row.append(key);
  doc.body.replaceChildren(row);
  let rowClicks = 0;
  row.addEventListener("click", () => (rowClicks += 1));
  opened.length = 0;

  key.dispatchEvent(click({}));
  assert.equal(opened.length, 1);
  assert.equal(rowClicks, 1);

  opened.length = 0;
  row.dispatchEvent(click({}));
  assert.equal(opened.length, 0);
});

test("detailsTicketOf round-trips a chosen hue, 0 included, and leaves none when unset (#33)", () => {
  for (const hue of [0, 40]) {
    const el = doc.createElement("span");
    const ticket: DetailsTicket = { ...TICKET, instanceColourHue: hue };
    markDetailsKey(el, ticket);
    assert.equal(el.getAttribute("data-details-colour-hue"), String(hue));
    assert.deepEqual(detailsTicketOf(el), ticket);
  }
  const el = doc.createElement("span");
  markDetailsKey(el, TICKET);
  assert.equal(el.hasAttribute("data-details-colour-hue"), false);
});
