import test from "node:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";

import {
  buildFilterMenu,
  FILTER_CHOICE,
  mountFilterMenu,
  paintFilterMenu,
  type FilterMenuModel,
} from "./filter-menu.ts";
import {
  countChoices,
  filterOptions,
  NO_FILTER,
  type FilterChoice,
  type FilterInstance,
} from "./today-filter.ts";

const dom = new Window();
Object.assign(globalThis, {
  document: dom.document,
  Node: dom.Node,
  Element: dom.Element,
  HTMLElement: dom.HTMLElement,
  HTMLInputElement: dom.HTMLInputElement,
  CustomEvent: dom.CustomEvent,
  KeyboardEvent: dom.KeyboardEvent,
  FocusEvent: dom.FocusEvent,
});

const instances: FilterInstance[] = [
  {
    id: 1,
    name: "Alpha",
    failed: false,
    rows: [
      { key: "ALPHA-1", status: "To Do", loggedToday: false },
      { key: "ALPHA-2", status: "In Review", loggedToday: true },
      { key: "ALPHA-3", status: "In Progress", loggedToday: false },
    ],
  },
  {
    id: 2,
    name: "Bravo",
    failed: false,
    rows: [
      { key: "BRAVO-1", status: "in review", loggedToday: false },
      { key: "BRAVO-2", status: "To Do", loggedToday: true },
    ],
  },
];

function modelFor(choice: FilterChoice, active: number, shown: number): FilterMenuModel {
  return {
    options: filterOptions(instances),
    counts: countChoices(instances, choice),
    choice,
    active,
    shown,
    total: 5,
    loggedKnown: true,
  };
}

function painted(model: FilterMenuModel) {
  const host = document.createElement("div");
  document.body.append(host);
  const parts = buildFilterMenu(host);
  paintFilterMenu(parts, model);
  return { host, parts };
}

function texts(nodes: Iterable<Element>): string[] {
  return [...nodes].map((n) => n.textContent.trim());
}

function group(panel: HTMLElement, heading: string): HTMLElement {
  const found = [...panel.querySelectorAll<HTMLElement>('[role="group"]')].find(
    (g) => g.querySelector("[id]")?.textContent.trim() === heading,
  );
  assert.ok(found, `a ${heading} group`);
  return found;
}

function labelFor(panel: HTMLElement, value: string): HTMLElement {
  const box = panel.querySelector<HTMLInputElement>(`input[data-value="${value}"]`);
  const label = box?.closest("label");
  assert.ok(label, `a label for ${value}`);
  return label;
}

void test("an inactive menu", () => {
  const { parts } = painted(modelFor(NO_FILTER, 0, 5));
  assert.equal(parts.label.textContent, "Filter");
  assert.equal(parts.button.classList.contains("bg-primary/16"), false);
  assert.equal(parts.button.classList.contains("text-ink-muted"), true);
  assert.equal(parts.cue.hidden, true);
  assert.equal(parts.cue.textContent, "");
  assert.equal(parts.panel.hidden, true);
});

void test("the sections, their choices and their counts", () => {
  const { parts } = painted(modelFor(NO_FILTER, 0, 5));
  const panel = parts.panel;
  assert.deepEqual(texts(panel.querySelectorAll('[role="group"] > [id]')), [
    "Status",
    "Instance",
    "Today",
  ]);
  const labelsOf = (heading: string) =>
    texts(group(panel, heading).querySelectorAll("label")).map((t) => t.replace(/\d+$/, ""));
  assert.deepEqual(labelsOf("Status"), ["To Do", "In Progress", "In Review"]);
  assert.deepEqual(labelsOf("Instance"), ["Alpha", "Bravo"]);
  assert.deepEqual(texts(group(panel, "Status").querySelectorAll(".font-mono")), ["2", "1", "2"]);
});

void test("a choice with a count of zero is dimmed and still enabled", () => {
  const { parts } = painted(modelFor({ ...NO_FILTER, instances: [2] }, 1, 2));
  const label = labelFor(parts.panel, "in progress");
  assert.equal(
    label.classList.contains("opacity-50"),
    false,
    "50% opacity fails the text contrast floor",
  );
  assert.equal(label.classList.contains("text-ink-muted"), true);
  assert.equal(label.querySelector(".font-mono")?.textContent, "0");
  assert.equal(label.querySelector("input")?.disabled, false);
  assert.equal(labelFor(parts.panel, "to do").classList.contains("text-ink-muted"), false);
});

void test("an active choice tints the button and fills the cue", () => {
  const { parts } = painted(modelFor({ ...NO_FILTER, statuses: ["in review"] }, 1, 2));
  assert.equal(labelFor(parts.panel, "in review").querySelector("input")?.checked, true);
  assert.equal(parts.label.textContent, "Filter · 1");
  assert.equal(parts.button.classList.contains("bg-primary/16"), true);
  // Two text-colour utilities on one element: the stylesheet's order decides, so only one may stay.
  assert.equal(parts.button.classList.contains("text-ink"), true);
  assert.equal(parts.button.classList.contains("text-ink-muted"), false);
  assert.equal(parts.cue.hidden, false);
  assert.equal(parts.cue.textContent, "Showing 2 of 5 · Clear");
});

void test("a stale choice has no box and is not counted", () => {
  const { parts } = painted(modelFor({ ...NO_FILTER, statuses: ["blocked"] }, 0, 5));
  assert.equal(parts.panel.querySelector('input[data-value="blocked"]'), null);
  assert.equal(parts.label.textContent, "Filter");
});

void test("the button controls the panel and each group is named by its heading", () => {
  const { parts } = painted(modelFor(NO_FILTER, 0, 5));
  assert.equal(parts.button.getAttribute("aria-controls"), parts.panel.id);
  assert.notEqual(parts.panel.id, "");
  assert.equal(parts.button.getAttribute("aria-expanded"), "false");
  for (const g of parts.panel.querySelectorAll('[role="group"]')) {
    const id = g.getAttribute("aria-labelledby") ?? "";
    assert.equal(
      g.querySelector(`[id="${id}"]`)?.textContent.trim() !== "",
      true,
      "the label resolves to text",
    );
  }
});

void test("one Clear all, in the panel", () => {
  const { parts } = painted(modelFor(NO_FILTER, 0, 5));
  const clears = [...parts.panel.querySelectorAll("button")].filter(
    (b) => b.textContent === "Clear all",
  );
  assert.equal(clears.length, 1);
});

function mounted(model: FilterMenuModel) {
  const host = document.createElement("div");
  document.body.append(host);
  const menu = mountFilterMenu(host);
  menu.paint(model);
  const button = host.querySelector("button");
  assert.ok(button, "the button");
  const panel = host.querySelector<HTMLElement>('[id^="filter-panel-"]');
  assert.ok(panel, "the panel");
  const chosen: FilterChoice[] = [];
  host.addEventListener(FILTER_CHOICE, (event) => {
    chosen.push((event as CustomEvent<FilterChoice>).detail);
  });
  const box = (value: string) => {
    const found = panel.querySelector<HTMLInputElement>(`input[data-value="${value}"]`);
    assert.ok(found, `a box for ${value}`);
    return found;
  };
  const live = () => host.querySelector('[role="status"]')?.textContent ?? "";
  return { host, menu, button, panel, chosen, box, live };
}

function key(target: Element, name: string): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event;
}

function focusLeaves(from: Element, to: Element | null): void {
  from.dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: to }));
}

const inReview: FilterChoice = { ...NO_FILTER, statuses: ["in review"] };

void test("the button opens and closes the panel", () => {
  const { button, panel } = mounted(modelFor(NO_FILTER, 0, 5));
  button.click();
  assert.equal(panel.hidden, false);
  assert.equal(button.getAttribute("aria-expanded"), "true");
  button.click();
  assert.equal(panel.hidden, true);
  assert.equal(button.getAttribute("aria-expanded"), "false");
});

void test("Escape in the open menu closes it and returns focus to the button", () => {
  const { button, panel, box } = mounted(modelFor(NO_FILTER, 0, 5));
  button.click();
  const first = box("to do");
  first.focus();
  const event = key(first, "Escape");
  assert.equal(panel.hidden, true);
  assert.equal(event.defaultPrevented, true);
  assert.equal(document.activeElement === button, true);
});

void test("Escape with the menu closed is left for an enclosing handler", () => {
  const { button } = mounted(modelFor(NO_FILTER, 0, 5));
  assert.equal(key(button, "Escape").defaultPrevented, false);
});

void test("focus leaving the widget closes the menu, focus moving inside does not", () => {
  const { host, button, panel, box } = mounted(modelFor(NO_FILTER, 0, 5));
  const outside = document.createElement("button");
  document.body.append(outside);
  button.click();
  focusLeaves(box("to do"), box("in review"));
  focusLeaves(box("to do"), panel);
  focusLeaves(button, button);
  assert.equal(panel.hidden, false, "movement inside keeps it open");
  focusLeaves(box("to do"), outside);
  assert.equal(panel.hidden, true);
  button.click();
  focusLeaves(box("to do"), null);
  assert.equal(panel.hidden, true, "a null target closes it too");
  assert.equal(host.contains(outside), false);
});

void test("the panel can take focus, so a click on a label's text stays inside the widget", () => {
  const { panel } = mounted(modelFor(NO_FILTER, 0, 5));
  assert.equal(panel.tabIndex, -1);
});

void test("toggling a box keeps focus on it and the menu open", () => {
  const { menu, button, panel, chosen, box } = mounted(modelFor(NO_FILTER, 0, 5));
  button.click();
  const before = box("in review");
  before.focus();
  before.click();
  assert.deepEqual(chosen, [inReview]);
  menu.paint(modelFor(inReview, 1, 2));
  assert.equal(box("in review") === before, true, "the box is updated, not replaced");
  assert.equal(document.activeElement?.getAttribute("data-value"), "in review");
  assert.equal(panel.hidden, false);
  assert.equal(box("in review").checked, true);
  assert.equal(box("in review").closest("label")?.querySelector(".font-mono")?.textContent, "2");
});

void test("an option removed rebuilds the menu and focus falls back to the button", () => {
  const { menu, button, box } = mounted(modelFor(NO_FILTER, 0, 5));
  button.click();
  box("in review").focus();
  const fewer = modelFor(NO_FILTER, 0, 5);
  fewer.options = { ...fewer.options, statuses: fewer.options.statuses.slice(0, 1) };
  menu.paint(fewer);
  assert.equal(document.activeElement === button, true);
  assert.equal(button.getAttribute("aria-expanded"), "true");
});

void test("a rebuild keeps focus on the box that survives", () => {
  const { menu, button, box } = mounted(modelFor(NO_FILTER, 0, 5));
  button.click();
  box("to do").focus();
  const fewer = modelFor(NO_FILTER, 0, 5);
  fewer.options = { ...fewer.options, statuses: fewer.options.statuses.slice(0, 1) };
  menu.paint(fewer);
  assert.equal(document.activeElement?.getAttribute("data-value"), "to do");
});

void test("Clear all and the cue's Clear each report no filter, and the cue's focuses the button", () => {
  const { host, menu, button, panel, chosen } = mounted(modelFor(inReview, 1, 2));
  button.click();
  const all = [...panel.querySelectorAll("button")].find((b) => b.textContent === "Clear all");
  assert.ok(all);
  all.click();
  assert.deepEqual(chosen, [NO_FILTER]);

  menu.paint(modelFor(inReview, 1, 2));
  const clear = [...host.querySelectorAll("button")].find((b) => b.textContent === "Clear");
  assert.ok(clear);
  clear.focus();
  clear.click();
  assert.deepEqual(chosen, [NO_FILTER, NO_FILTER]);
  assert.equal(document.activeElement === button, true);
});

void test("the Today section waits for the totals", () => {
  const { menu, panel } = mounted(modelFor(NO_FILTER, 0, 5));
  const headings = () => texts(panel.querySelectorAll('[role="group"] > [id]'));
  assert.deepEqual(headings(), ["Status", "Instance", "Today"]);
  menu.paint({ ...modelFor(NO_FILTER, 0, 5), loggedKnown: false });
  assert.deepEqual(headings(), ["Status", "Instance"]);
});

void test("the live region announces a change while filtering, never the first paint", () => {
  const { menu, live } = mounted(modelFor(NO_FILTER, 0, 5));
  assert.equal(live(), "");
  assert.equal(mounted(modelFor(inReview, 1, 2)).live(), "", "a stored filter at load is silent");
  menu.paint(modelFor(inReview, 1, 2));
  assert.equal(live(), "Showing 2 of 5 assigned issues");
  menu.paint(modelFor(NO_FILTER, 0, 5));
  assert.equal(live(), "Showing 5 of 5 assigned issues");
  menu.paint(modelFor(NO_FILTER, 0, 4));
  assert.equal(live(), "Showing 5 of 5 assigned issues", "a Refresh with no filter is silent");
});

void test("a status with a quote and a backslash is patched and keeps focus", () => {
  const odd = 'Say "hi" \\ now';
  const rows = (second: string): FilterInstance[] => [
    {
      id: 1,
      name: "Alpha",
      failed: false,
      rows: [
        { key: "A-1", status: odd, loggedToday: false },
        { key: "A-2", status: second, loggedToday: false },
      ],
    },
  ];
  const model = (list: FilterInstance[]): FilterMenuModel => ({
    options: filterOptions(list),
    counts: countChoices(list, NO_FILTER),
    choice: NO_FILTER,
    active: 0,
    shown: 2,
    total: 2,
    loggedKnown: true,
  });
  const host = document.createElement("div");
  document.body.append(host);
  const menu = mountFilterMenu(host);
  menu.paint(model(rows("To Do")));
  host.querySelector("button")?.click();
  const oddBox = () =>
    [...host.querySelectorAll<HTMLInputElement>("input[data-value]")].find(
      (box) => box.dataset["value"] === odd.toLowerCase(),
    );
  assert.ok(oddBox(), "a box for the odd status");
  oddBox()?.focus();
  menu.paint(model(rows("To Do")));
  assert.equal(document.activeElement === oddBox(), true, "patched in place");
  menu.paint(model(rows("In Review")));
  assert.equal(document.activeElement === oddBox(), true, "focus survives a rebuild");
});
