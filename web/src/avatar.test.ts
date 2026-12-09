import { test } from "node:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";

import { avatarHue, initials, paintAvatar } from "./avatar.ts";

test("avatarHue is stable and one of twelve hues", () => {
  const id = "5b10ac8d82e05b22cc7d4ef5";
  const hue = avatarHue(id);
  assert.equal(avatarHue(id), hue);
  assert.ok(hue % 30 === 0 && hue >= 0 && hue <= 330, `${hue}`);
});

test("avatarHue spreads twelve ids over at least six hues", () => {
  const hues = new Set(Array.from({ length: 12 }, (_, i) => avatarHue(`acct-${i}`)));
  assert.ok(hues.size >= 6, `${hues.size} distinct`);
});

test("avatarHue pins FNV-1a over UTF-16 code units", () => {
  assert.equal(avatarHue("acct-0"), 210);
  assert.equal(avatarHue("acct-4"), 330);
});

test("initials", () => {
  const cases: [string, string][] = [
    ["Mark Jansen", "MJ"],
    ["Sanne de Vries", "SV"],
    ["Cher", "C"],
    ["  ", "?"],
    ["", "?"],
    ["Émile Zola", "ÉZ"],
    ["𝒜lice Bob", "𝒜B"],
  ];
  for (const [name, want] of cases) assert.equal(initials(name), want, name);
});

test("paintAvatar sets class, hue, text and hides itself from assistive tech", () => {
  const el = new Window().document.createElement("span");
  paintAvatar(el as unknown as HTMLElement, "acct-0", "Mark Jansen");
  assert.equal(el.classList.contains("that-avatar"), true);
  assert.equal(el.style.getPropertyValue("--h"), "210");
  assert.equal(el.textContent, "MJ");
  assert.equal(el.getAttribute("aria-hidden"), "true");
});
