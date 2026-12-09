import test from "node:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";

import { buildFilterMenu, paintFilterMenu, type FilterMenuModel } from "./filter-menu.ts";
import {
  countChoices,
  filterOptions,
  NO_FILTER,
  type FilterChoice,
  type FilterInstance,
} from "./today-filter.ts";

const dom = new Window();
Object.assign(globalThis, { document: dom.document });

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
  assert.equal(label.classList.contains("opacity-50"), true);
  assert.equal(label.querySelector(".font-mono")?.textContent, "0");
  assert.equal(label.querySelector("input")?.disabled, false);
  assert.equal(labelFor(parts.panel, "to do").classList.contains("opacity-50"), false);
});

void test("an active choice tints the button and fills the cue", () => {
  const { parts } = painted(modelFor({ ...NO_FILTER, statuses: ["in review"] }, 1, 2));
  assert.equal(labelFor(parts.panel, "in review").querySelector("input")?.checked, true);
  assert.equal(parts.label.textContent, "Filter · 1");
  assert.equal(parts.button.classList.contains("bg-primary/16"), true);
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
