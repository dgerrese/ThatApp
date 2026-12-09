import { afterEach, test } from "node:test";
import assert from "node:assert/strict";

import { detailsLayout, setDetailsLayout } from "./details-layout.ts";

function stubStorage(store: Partial<Storage>) {
  Object.defineProperty(globalThis, "localStorage", { value: store, configurable: true });
}

function memoryStorage(initial?: string): Partial<Storage> {
  const data = new Map<string, string>();
  if (initial !== undefined) data.set("ticket-details-layout", initial);
  return {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
  };
}

afterEach(() => {
  Reflect.deleteProperty(globalThis, "localStorage");
});

test("absent means above", () => {
  stubStorage(memoryStorage());
  assert.equal(detailsLayout(), "above");
});

test("a stored beside comes back", () => {
  stubStorage(memoryStorage());
  setDetailsLayout("beside");
  assert.equal(detailsLayout(), "beside");
});

test("a stored above comes back after beside", () => {
  stubStorage(memoryStorage());
  setDetailsLayout("beside");
  setDetailsLayout("above");
  assert.equal(detailsLayout(), "above");
});

test("junk means above", () => {
  stubStorage(memoryStorage("sideways"));
  assert.equal(detailsLayout(), "above");
});

test("storage that throws means above, and setting does not throw", () => {
  const boom = () => {
    throw new Error("denied");
  };
  stubStorage({ getItem: boom, setItem: boom });
  assert.equal(detailsLayout(), "above");
  setDetailsLayout("beside");
});
