import test from "node:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";

import { instanceHue, paintInstanceDot } from "./instance-hue.ts";

const dom = new Window();
Object.assign(globalThis, { document: dom.document, HTMLElement: dom.HTMLElement });

// The theme never reaches the hue: lightness and chroma are CSS light-dark()
// per surface, so the light and dark halves are proven in instance-dot.spec.ts.
const cases: [slot: number, chosen: number | undefined, want: number][] = [
  [0, undefined, 265],
  [1, undefined, 175],
  [7, undefined, 175],
  [1, 40, 40],
  [1, 0, 0],
  [0, 355, 355],
];
for (const [slot, chosen, want] of cases) {
  test(`instanceHue(${String(slot)}, ${String(chosen)}) is ${String(want)}`, () => {
    assert.equal(instanceHue(slot, chosen), want);
  });
}

for (const [chosen, want] of [
  [40, "40"],
  [undefined, "175"],
  [0, "0"],
] as const) {
  test(`paintInstanceDot with slot 1 and hue ${String(chosen)} paints ${want}`, () => {
    const dot = document.createElement("span");
    paintInstanceDot(dot, 1, chosen, "Northwind");
    assert.equal(dot.style.getPropertyValue("--h"), want);
    assert.equal(dot.getAttribute("aria-label"), "Northwind");
  });
}
