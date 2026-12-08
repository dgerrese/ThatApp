import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { setWeekendHidden, weekendHidden } from "./weekend.ts";

const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");

function install(get: () => unknown): void {
  Object.defineProperty(globalThis, "localStorage", { configurable: true, get });
}

function installMap(map: Map<string, string>): void {
  const fake = {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
  };
  install(() => fake);
}

afterEach(() => {
  if (original) Object.defineProperty(globalThis, "localStorage", original);
  else Reflect.deleteProperty(globalThis, "localStorage");
});

describe("weekend choice", () => {
  it("a first visit shows the weekend", () => {
    installMap(new Map());
    assert.equal(weekendHidden(), false);
  });

  it('a stored "hidden" hides it', () => {
    installMap(new Map([["weekend", "hidden"]]));
    assert.equal(weekendHidden(), true);
  });

  it("an unrecognised value shows it", () => {
    installMap(new Map([["weekend", "yes"]]));
    assert.equal(weekendHidden(), false);
  });

  it("storage that throws on read shows the weekend", () => {
    const fake = {
      getItem: () => {
        throw new Error("SecurityError");
      },
    };
    install(() => fake);
    assert.equal(weekendHidden(), false);
  });

  it("storage that throws on access shows the weekend", () => {
    install(() => {
      throw new Error("SecurityError");
    });
    assert.equal(weekendHidden(), false);
  });

  it('hiding stores "hidden"; showing removes the key', () => {
    const map = new Map<string, string>();
    installMap(map);
    setWeekendHidden(true);
    assert.equal(map.get("weekend"), "hidden");
    setWeekendHidden(false);
    assert.equal(map.has("weekend"), false);
  });

  it("a write that throws is swallowed", () => {
    install(() => {
      throw new Error("SecurityError");
    });
    assert.doesNotThrow(() => setWeekendHidden(true));
  });
});
