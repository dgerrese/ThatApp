import test from "node:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";

import {
  closestInstance,
  colourField,
  HUE_NOTE,
  hueDistance,
  hueName,
  hueValueText,
  type ColourField,
} from "./colour-field.ts";

const dom = new Window();
Object.assign(globalThis, {
  window: dom,
  document: dom.document,
  Node: dom.Node,
  Element: dom.Element,
  HTMLElement: dom.HTMLElement,
  HTMLInputElement: dom.HTMLInputElement,
  Event: dom.Event,
});

test("hueName follows the builder's-call table, both ends inclusive", () => {
  const rows: Array<[number, string]> = [
    [0, "pink"],
    [15, "pink"],
    [20, "red"],
    [25, "red"],
    [30, "red"],
    [35, "orange"],
    [40, "orange"],
    [60, "orange"],
    [65, "amber"],
    [85, "amber"],
    [90, "amber"],
    [95, "yellow"],
    [110, "yellow"],
    [115, "lime"],
    [130, "lime"],
    [135, "green"],
    [150, "green"],
    [160, "green"],
    [165, "teal"],
    [175, "teal"],
    [190, "teal"],
    [195, "cyan"],
    [205, "cyan"],
    [220, "cyan"],
    [225, "blue"],
    [265, "blue"],
    [270, "blue"],
    [275, "violet"],
    [295, "violet"],
    [310, "violet"],
    [315, "magenta"],
    [330, "magenta"],
    [345, "magenta"],
    [350, "pink"],
    [355, "pink"],
  ];
  for (const [hue, name] of rows) assert.equal(hueName(hue), name, `hue ${hue}`);
});

test("hueValueText names the colour and the degrees, hue 0 included", () => {
  assert.equal(hueValueText(40), "orange, 40 degrees");
  assert.equal(hueValueText(0), "pink, 0 degrees");
});

test("hueDistance goes the short way round the wheel", () => {
  assert.equal(hueDistance(160, 175), 15);
  assert.equal(hueDistance(355, 10), 15);
  assert.equal(hueDistance(10, 355), 15);
  assert.equal(hueDistance(0, 180), 180);
  assert.equal(hueDistance(40, 40), 0);
});

test("closestInstance warns at 15 and 20 degrees, not at 25", () => {
  const others = [{ name: "Northwind", hue: 175 }];
  assert.equal(closestInstance(160, others)?.name, "Northwind");
  assert.equal(closestInstance(155, others)?.name, "Northwind");
  assert.equal(closestInstance(150, others), undefined);
});

test("closestInstance measures across 0/360", () => {
  const others = [{ name: "Lakeside", hue: 10 }];
  assert.equal(closestInstance(355, others)?.name, "Lakeside");
  assert.equal(closestInstance(335, others), undefined);
});

test("closestInstance names the nearest, and the first in order on a tie", () => {
  assert.equal(
    closestInstance(175, [
      { name: "A", hue: 180 },
      { name: "B", hue: 170 },
    ])?.name,
    "A",
  );
  assert.equal(
    closestInstance(175, [
      { name: "A", hue: 190 },
      { name: "B", hue: 170 },
    ])?.name,
    "B",
  );
});

const NEIGHBOURS = [
  { name: "Ridgeline", hue: 265 },
  { name: "Northwind", hue: 175 },
  { name: "Lakeside", hue: 10 },
];

interface Mounted {
  field: ColourField;
  calls: number[];
  note: () => HTMLElement | null;
}

function mount(start: number, others: typeof NEIGHBOURS): Mounted {
  document.body.innerHTML = "";
  const calls: number[] = [];
  const field = colourField(start, others, (hue) => calls.push(hue));
  document.body.append(field.wrapper);
  return { field, calls, note: () => document.getElementById("that-settings-colour-note") };
}

function slide(field: ColourField, hue: number): void {
  field.input.value = String(hue);
  field.input.dispatchEvent(new Event("input", { bubbles: true }));
}

test("the field opens at the start hue, unmoved, with the note and a tick per neighbour", () => {
  const { field, calls, note } = mount(205, NEIGHBOURS);
  const input = field.input;
  assert.equal(input.value, "205");
  assert.equal(input.getAttribute("min"), "0");
  assert.equal(input.getAttribute("max"), "355");
  assert.equal(input.getAttribute("step"), "5");
  assert.equal(input.getAttribute("type"), "range");
  assert.equal(input.getAttribute("aria-valuetext"), "cyan, 205 degrees");
  assert.equal(input.getAttribute("aria-describedby"), "that-settings-colour-note");
  assert.equal(input.style.getPropertyValue("--h"), "205");
  assert.equal(document.querySelector('label[for="that-settings-colour"]')?.textContent, "Colour");
  assert.equal(note()?.textContent, HUE_NOTE);
  assert.equal(note()?.getAttribute("aria-live"), "polite");
  assert.equal(note()?.hasAttribute("data-warning"), false);
  assert.equal(field.chosenHue(), undefined);
  assert.equal(calls.length, 0);

  const ticks = [...field.wrapper.querySelectorAll<HTMLElement>("[data-hue-tick]")];
  assert.deepEqual(
    ticks.map((t) => t.dataset.tickFor),
    ["Ridgeline", "Northwind", "Lakeside"],
  );
  assert.deepEqual(
    ticks.map((t) => t.getAttribute("aria-hidden")),
    ["true", "true", "true"],
  );
  assert.equal(ticks[0]?.dataset.hue, "265");
  assert.match(ticks[0]?.style.left ?? "", /\*\s*265\s*\/\s*355/);
});

test("moving the slider names the colour, warns within 20 degrees and reports the hue", () => {
  const { field, calls, note } = mount(205, NEIGHBOURS);

  slide(field, 160);
  assert.equal(note()?.textContent, "Close to Northwind — hard to tell apart.");
  assert.equal(note()?.hasAttribute("data-warning"), true);
  assert.equal(field.input.getAttribute("aria-valuetext"), "green, 160 degrees");
  assert.equal(field.input.style.getPropertyValue("--h"), "160");
  assert.equal(field.chosenHue(), 160);
  assert.deepEqual(calls, [160]);

  // The note is a live region: an unchanged text must not be rewritten, or it is spoken again.
  const before = note()?.firstChild;
  slide(field, 155);
  assert.equal(note()?.textContent, "Close to Northwind — hard to tell apart.");
  assert.equal(note()?.firstChild === before, true);

  slide(field, 150);
  assert.equal(note()?.textContent, HUE_NOTE);
  assert.equal(note()?.hasAttribute("data-warning"), false);

  slide(field, 355);
  assert.equal(note()?.textContent, "Close to Lakeside — hard to tell apart.");

  slide(field, 0);
  assert.equal(field.chosenHue(), 0);
  assert.equal(note()?.textContent, "Close to Lakeside — hard to tell apart.");
  assert.deepEqual(calls, [160, 155, 150, 355, 0]);

  // Moved away and back to the start is still a choice.
  slide(field, 205);
  assert.equal(field.chosenHue(), 205);
});

test("opening at a close hue warns at once", () => {
  const { note } = mount(170, [{ name: "Northwind", hue: 175 }]);
  assert.equal(note()?.textContent, "Close to Northwind — hard to tell apart.");
  assert.equal(note()?.hasAttribute("data-warning"), true);
});
