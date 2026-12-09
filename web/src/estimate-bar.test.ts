import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Window } from "happy-dom";

import { paintEstimate, paintEstimateMini } from "./estimate-bar.ts";
import type { TicketEstimate } from "./types.ts";

const dom = new Window();
Object.assign(globalThis, { document: dom.document });

const H = 3600;
const figures = (estimate: number | null, jira: number, unpushed: number): TicketEstimate => ({
  instanceId: 1,
  issueKey: "A-1",
  estimateSeconds: estimate,
  inJiraSeconds: jira,
  notPushedSeconds: unpushed,
});
const host = (): HTMLElement => document.createElement("div");
const text = (el: Element): string => (el.textContent ?? "").replace(/\s+/g, " ").trim();

void test("a fresh host has empty text", () => {
  assert.equal(host().textContent, "");
});

void test("no figures read says so and draws no bar", () => {
  const el = host();
  paintEstimate(el, null);
  assert.equal(text(el), "No estimate read from Jira yet.");
  assert.equal(el.querySelector('[tabindex="0"]'), null);
});

void test("a null estimate says so and draws no bar", () => {
  const el = host();
  paintEstimate(el, figures(null, H, 0));
  assert.equal(text(el), "No original estimate in Jira.");
  assert.equal(el.querySelector('[tabindex="0"]'), null);
});

void test("under the estimate: the line says what is left, with no outline", () => {
  const el = host();
  paintEstimate(el, figures(8 * H, 4 * H, H), { seconds: H, word: "this entry" });
  assert.equal(text(el.querySelector("[data-line]") ?? el), "2h 00m left of the 8h 00m estimate");
  assert.equal(el.querySelectorAll("[data-outline]").length, 0);
  assert.equal(el.querySelectorAll("[data-mark]").length, 0);
  assert.equal(
    el.querySelector('[tabindex="0"]')?.getAttribute("aria-label"),
    "Time logged: 4h 00m in Jira, 1h 00m not pushed, 1h 00m this entry.",
  );
});

void test("over the estimate: the line says how far, with one outline and one mark", () => {
  const el = host();
  paintEstimate(el, figures(8 * H, 8 * H, 0), { seconds: 2.5 * H, word: "this entry" });
  assert.equal(text(el.querySelector("[data-line]") ?? el), "2h 30m over the 8h 00m estimate");
  assert.equal(el.querySelectorAll("[data-outline]").length, 1);
  assert.equal(el.querySelectorAll("[data-mark]").length, 1);
});

void test("without a third part the legend lists two", () => {
  const el = host();
  paintEstimate(el, figures(8 * H, H, H));
  assert.equal(el.querySelectorAll("[data-key]").length, 2);
  paintEstimate(el, figures(8 * H, H, H), { seconds: H, word: "this run" });
  assert.equal(el.querySelectorAll("[data-key]").length, 3);
});

void test("a second paint keeps the same wrapper", () => {
  const el = host();
  paintEstimate(el, figures(8 * H, H, H));
  el.querySelector('[tabindex="0"]')?.setAttribute("data-probe", "x");
  paintEstimate(el, figures(8 * H, 2 * H, H));
  assert.equal(el.querySelector('[tabindex="0"]')?.getAttribute("data-probe"), "x");
});

void test("a consumer's classes on the host survive painting", () => {
  const el = host();
  el.className = "mt-4 consumer";
  paintEstimate(el, null);
  paintEstimate(el, figures(8 * H, H, 0));
  assert.equal(el.classList.contains("consumer"), true);
  assert.equal(el.classList.contains("mt-4"), true);
  assert.equal(el.classList.contains("est-host"), true);
});

void test("the part colours are scoped to the bar's own elements", () => {
  const css = readFileSync(new URL("./styles.css", import.meta.url), "utf8");
  const selectors = [...css.matchAll(/^([^{}\n]*\[data-part="[a-z]+"\])\s*[,{]/gm)].map(
    (m) => m[1],
  );
  assert.equal(selectors.length, 6);
  for (const selector of selectors) assert.match(selector ?? "", /^\.est-(seg|swatch)\[/);
});

void test("the small bar: no estimate draws nothing", () => {
  const el = host();
  paintEstimateMini(el, null, H, "start");
  assert.equal(el.textContent, "");
  assert.equal(el.querySelector('[tabindex="0"]'), null);
});

void test("the small bar: under has no over segment, over has one", () => {
  const el = host();
  paintEstimateMini(el, 8 * H, 2 * H, "start");
  assert.equal(el.querySelectorAll("[data-over]").length, 0);
  paintEstimateMini(el, 8 * H, 9.5 * H, "start");
  assert.equal(el.querySelectorAll("[data-over]").length, 1);
  paintEstimateMini(el, 8 * H, 3 * H, "start");
  assert.equal(el.querySelectorAll("[data-over]").length, 0);
});

void test("the small bar: name and tooltip carry the exact words", () => {
  const el = host();
  paintEstimateMini(el, 8 * H, 9.5 * H, "end");
  assert.equal(
    el.querySelector('[tabindex="0"]')?.getAttribute("aria-label"),
    "9h 30m logged, 1h 30m over the 8h 00m estimate.",
  );
  const tip = el.querySelector("that-tooltip");
  assert.equal(tip?.textContent, "9h 30m logged · 1h 30m over the 8h 00m estimate");
  assert.equal(tip?.getAttribute("anchor"), "end");
  assert.equal(tip?.hasAttribute("below"), true);
});

void test("the small bar: a repaint keeps the focusable span and a cleared estimate empties it", () => {
  const el = host();
  paintEstimateMini(el, 8 * H, H, "start");
  el.querySelector('[tabindex="0"]')?.setAttribute("data-probe", "x");
  paintEstimateMini(el, 8 * H, 2 * H, "start");
  assert.equal(el.querySelector('[tabindex="0"]')?.getAttribute("data-probe"), "x");
  assert.equal(
    el.querySelector('[tabindex="0"]')?.getAttribute("aria-label"),
    "2h 00m logged, 6h 00m left of the 8h 00m estimate.",
  );
  paintEstimateMini(el, null, 0, "start");
  assert.equal(el.textContent, "");
});
