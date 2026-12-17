import test from "node:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";

import {
  gripButton,
  mountInstanceReorder,
  reorderMessage,
  type Reorder,
  type ReorderNews,
} from "./instance-reorder.ts";

const dom = new Window();
Object.assign(globalThis, {
  window: dom,
  document: dom.document,
  Node: dom.Node,
  Element: dom.Element,
  HTMLElement: dom.HTMLElement,
  HTMLInputElement: dom.HTMLInputElement,
  CustomEvent: dom.CustomEvent,
  KeyboardEvent: dom.KeyboardEvent,
  FocusEvent: dom.FocusEvent,
  MouseEvent: dom.MouseEvent,
  PointerEvent: dom.PointerEvent,
});

const ORIGINAL = ["Ridgeline", "Northwind", "Lakeside", "Harbour"];

interface Fixture {
  live: HTMLElement;
  reorder: Reorder;
  saves: number[][];
  saved: { count: number };
  failures: unknown[];
}

function fixture(save: (ids: number[]) => Promise<void> = () => Promise.resolve()): Fixture {
  document.body.innerHTML = "";
  const list = document.createElement("ul");
  ORIGINAL.forEach((name, index) => {
    const row = document.createElement("li");
    row.dataset["instanceId"] = String(index + 1);
    const label = document.createElement("span");
    label.dataset["rowName"] = "";
    label.textContent = name;
    row.append(...gripButton(index + 1), label);
    list.append(row);
  });
  const live = document.createElement("p");
  document.body.append(list, live);

  const saves: number[][] = [];
  const saved = { count: 0 };
  const failures: unknown[] = [];
  const reorder = mountInstanceReorder(list, live, {
    save: (ids) => {
      saves.push(ids);
      return save(ids);
    },
    saved: () => {
      saved.count++;
    },
    failed: (error) => {
      failures.push(error);
    },
  });
  return { live, reorder, saves, saved, failures };
}

function grip(id: number): HTMLElement {
  const found = document.getElementById(`that-instance-move-${String(id)}`);
  if (!found) throw new Error(`no grip ${String(id)}`);
  return found;
}

function keyClick(id: number): void {
  grip(id).focus();
  grip(id).dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 0 }));
}

function press(key: string): boolean {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
  document.activeElement?.dispatchEvent(event);
  return event.defaultPrevented;
}

function names(): string[] {
  return [...document.querySelectorAll("li[data-instance-id] [data-row-name]")].map(
    (n) => n.textContent,
  );
}

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

test("reorderMessage gives the ticket's copy", () => {
  const cases: [ReorderNews, string][] = [
    [
      { kind: "lift", position: 3 },
      "Lakeside lifted, position 3 of 4. Arrow keys move it, Space or Enter drops it, Escape cancels.",
    ],
    [{ kind: "move", position: 1 }, "Lakeside moved to position 1 of 4."],
    [{ kind: "first" }, "Lakeside is already first."],
    [{ kind: "last" }, "Lakeside is already last."],
    [{ kind: "drop", position: 2 }, "Lakeside dropped at position 2 of 4."],
    [{ kind: "cancel", position: 3 }, "Lakeside back at position 3 of 4. Nothing changed."],
  ];
  for (const [news, want] of cases) {
    assert.equal(reorderMessage("Lakeside", news, 4), want);
  }
});

test("a keyboard click lifts; a mouse click does not", () => {
  const { live } = fixture();
  grip(3).dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
  assert.equal(document.querySelector("[data-lifted]") === null, true);

  keyClick(3);
  assert.equal(document.querySelector("[data-lifted]")?.getAttribute("data-instance-id"), "3");
  assert.equal(live.textContent, reorderMessage("Lakeside", { kind: "lift", position: 3 }, 4));
});

test("arrows do nothing before a lift", () => {
  const { live } = fixture();
  grip(3).focus();
  assert.equal(press("ArrowUp"), false);
  assert.deepEqual(names(), ORIGINAL);
  assert.equal(live.textContent, "");
});

test("up moves, focus stays", () => {
  const { live } = fixture();
  keyClick(3);
  assert.equal(press("ArrowUp"), true);
  press("ArrowUp");
  assert.deepEqual(names(), ["Lakeside", "Ridgeline", "Northwind", "Harbour"]);
  assert.equal(live.textContent, "Lakeside moved to position 1 of 4.");
  assert.equal(document.activeElement?.id, "that-instance-move-3");
});

test("at an end the row stays", () => {
  const { live } = fixture();
  keyClick(3);
  press("ArrowUp");
  press("ArrowUp");
  press("ArrowUp");
  assert.equal(live.textContent, "Lakeside is already first.");
  assert.deepEqual(names(), ["Lakeside", "Ridgeline", "Northwind", "Harbour"]);

  const second = fixture();
  keyClick(4);
  press("ArrowDown");
  assert.equal(second.live.textContent, "Harbour is already last.");
  assert.deepEqual(names(), ORIGINAL);
});

test("a drop saves the new order once", async () => {
  const { live, saves, saved } = fixture();
  keyClick(3);
  press("ArrowUp");
  press("ArrowUp");
  keyClick(3);
  await settle();
  assert.deepEqual(saves, [[3, 1, 2, 4]]);
  assert.equal(saved.count, 1);
  assert.equal(live.textContent, "Lakeside dropped at position 1 of 4.");
  assert.equal(document.querySelector("[data-lifted]") === null, true);
});

test("a drop in place saves nothing", async () => {
  const { live, saves } = fixture();
  keyClick(3);
  keyClick(3);
  await settle();
  assert.equal(saves.length, 0);
  assert.equal(live.textContent, "Lakeside dropped at position 3 of 4.");
});

test("Escape cancels and keeps Settings open", async () => {
  const { live, saves } = fixture();
  keyClick(3);
  press("ArrowUp");
  assert.equal(press("Escape"), true);
  await settle();
  assert.deepEqual(names(), ORIGINAL);
  assert.equal(live.textContent, "Lakeside back at position 3 of 4. Nothing changed.");
  assert.equal(saves.length, 0);
  assert.equal(document.activeElement?.id, "that-instance-move-3");
  assert.equal(document.querySelector("[data-lifted]") === null, true);
});

test("a failed save puts the row back", async () => {
  const error = new Error("boom");
  const { live, saved, failures } = fixture(() => Promise.reject(error));
  keyClick(3);
  press("ArrowUp");
  keyClick(3);
  await settle();
  assert.deepEqual(names(), ORIGINAL);
  assert.equal(document.activeElement?.id, "that-instance-move-3");
  assert.equal(failures.length, 1);
  assert.equal(failures[0] === error, true);
  assert.equal(saved.count, 0);
  assert.equal(live.textContent, "");
});

test("no lift while a save is in flight", async () => {
  fixture(() => new Promise(() => undefined));
  keyClick(3);
  press("ArrowUp");
  keyClick(3);
  await settle();
  keyClick(2);
  assert.equal(document.querySelector("[data-lifted]") === null, true);
});

test("redraw() mid-lift keeps the order it drew, counts its rows and refocuses the handle", () => {
  const { live, reorder } = fixture();
  keyClick(3);
  press("ArrowUp");
  reorder.redraw(() => {
    // As drawList does: every row appended in the server's order, a new one last.
    const list = document.querySelector("ul");
    const added = document.createElement("li");
    added.dataset["instanceId"] = "5";
    added.innerHTML = "<span data-row-name>Seaview</span>";
    for (const id of ["1", "2", "3", "4"]) {
      const row = document.querySelector(`li[data-instance-id="${id}"]`);
      if (row) list?.append(row);
    }
    list?.append(added);
  });
  assert.deepEqual(names(), [...ORIGINAL, "Seaview"]);
  assert.equal(live.textContent, "Lakeside back at position 3 of 5. Nothing changed.");
  assert.equal(document.activeElement?.id, "that-instance-move-3");
});

test("redraw() with nothing lifted only draws", () => {
  const { live, reorder } = fixture();
  let drawn = false;
  reorder.redraw(() => (drawn = true));
  assert.equal(drawn, true);
  assert.equal(live.textContent, "");
});

test("down moves, focus stays", () => {
  const { live } = fixture();
  keyClick(1);
  assert.equal(press("ArrowDown"), true);
  assert.deepEqual(names(), ["Northwind", "Ridgeline", "Lakeside", "Harbour"]);
  assert.equal(live.textContent, "Ridgeline moved to position 2 of 4.");
  assert.equal(document.activeElement?.id, "that-instance-move-1");
});

function pointer(type: string, id: number): boolean {
  const event = new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    button: 0,
    pointerId: 1,
  });
  grip(id).dispatchEvent(event);
  return event.defaultPrevented;
}

test("a pointer press lifts without selecting text", () => {
  const { live } = fixture();
  assert.equal(pointer("pointerdown", 3), true);
  assert.equal(document.querySelector("[data-lifted]")?.getAttribute("data-instance-id"), "3");
  assert.equal(document.querySelector("[data-reorder-gap]") === null, false);
  assert.equal(live.textContent, "");
});

test("a lost pointer capture puts the row back", () => {
  const { live } = fixture();
  pointer("pointerdown", 3);
  pointer("pointermove", 3);
  pointer("lostpointercapture", 3);
  assert.deepEqual(names(), ORIGINAL);
  assert.equal(document.querySelector("[data-lifted]") === null, true);
  assert.equal(document.querySelector("[data-reorder-gap]") === null, true);
  assert.equal(live.textContent, "Lakeside back at position 3 of 4. Nothing changed.");
});

function held(): { save: () => Promise<void>; settle: (ok: boolean) => void } {
  let settle: (ok: boolean) => void = () => undefined;
  return {
    save: () =>
      new Promise<void>((resolve, reject) => {
        settle = (ok) => {
          if (ok) resolve();
          else reject(new Error("boom"));
        };
      }),
    settle: (ok) => {
      settle(ok);
    },
  };
}

for (const ok of [true, false]) {
  test(`a redraw during a ${ok ? "successful" : "failed"} save announces and re-appends nothing`, async () => {
    const save = held();
    const { live, failures } = fixture(save.save);
    keyClick(3);
    press("ArrowUp");
    keyClick(3);
    const before = live.textContent;
    grip(3).closest("li")?.remove();
    save.settle(ok);
    await settle();
    assert.deepEqual(names(), ["Ridgeline", "Northwind", "Harbour"]);
    assert.equal(live.textContent, ok ? before : "");
    assert.equal(failures.length, ok ? 0 : 1);
  });
}

test("focus leaving a lifted handle puts the row back and leaves focus where it went", () => {
  const { live } = fixture();
  keyClick(3);
  press("ArrowUp");
  const elsewhere = document.createElement("button");
  document.body.append(elsewhere);

  elsewhere.focus();

  assert.deepEqual(names(), ORIGINAL);
  assert.equal(document.querySelectorAll("[data-lifted]").length, 0);
  assert.equal(live.textContent, "Lakeside back at position 3 of 4. Nothing changed.");
  assert.equal(document.activeElement === elsewhere, true);
});

test("a cancelled press does not hold back a later focus leaving the handle", () => {
  fixture();
  const label = document.querySelector("[data-row-name]");
  label?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  window.dispatchEvent(new PointerEvent("pointercancel"));
  keyClick(3);
  press("ArrowUp");
  const elsewhere = document.createElement("button");
  document.body.append(elsewhere);

  elsewhere.focus();

  assert.deepEqual(names(), ORIGINAL);
  assert.equal(document.querySelectorAll("[data-lifted]").length, 0);
});
