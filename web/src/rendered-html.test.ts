import { test } from "node:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";

import { imageProxyURL, renderedDescription, rewriteRendered } from "./rendered-html.ts";

const window = new Window();
const SITE = "https://ridge.atlassian.net";

function rewritten(html: string, siteUrl = SITE): Element {
  const root = window.document.createElement("div");
  root.innerHTML = html;
  rewriteRendered(root as unknown as Element, 3, siteUrl);

  return root as unknown as Element;
}

test("imageProxyURL encodes the src into the instance's image route", () => {
  assert.equal(
    imageProxyURL(3, "/a b?x=1&y=2"),
    "/api/instances/3/image?src=%2Fa%20b%3Fx%3D1%26y%3D2",
  );
});

test("an image is routed through the proxy", () => {
  const root = rewritten('<img src="/secure/attachment/1/a.png">');
  assert.equal(
    root.querySelector("img")?.getAttribute("src"),
    "/api/instances/3/image?src=%2Fsecure%2Fattachment%2F1%2Fa.png",
  );
});

test("an image keeps no srcset", () => {
  const root = rewritten('<img src="/a.png" srcset="https://evil.test/a.png 2x">');
  assert.equal(root.querySelector("img")?.getAttribute("srcset"), null);
});

test("an image without a src is removed", () => {
  const root = rewritten('<p>x<img alt="gone"></p>');
  assert.equal(root.querySelector("img") === null, true);
});

test("a relative link resolves against the site and opens in a new tab", () => {
  const a = rewritten('<a href="/browse/NW-1">NW-1</a>').querySelector("a");
  assert.equal(a?.getAttribute("href"), "https://ridge.atlassian.net/browse/NW-1");
  assert.equal(a?.getAttribute("target"), "_blank");
  assert.equal(a?.getAttribute("rel"), "noopener");
});

test("a relative link with no site becomes its text", () => {
  const root = rewritten('<p><a href="/browse/NW-1">NW-1</a> end</p>', "");
  assert.equal(root.querySelector("a") === null, true);
  assert.equal(root.textContent, "NW-1 end");
});

test("mailto stays, other schemes become text", () => {
  const root = rewritten(
    '<a href="mailto:x@y.z">m</a><a href="ftp://x">f</a><a href="javascript:1">j</a>',
  );
  const hrefs = Array.from(root.querySelectorAll("a")).map((a) => a.getAttribute("href"));
  assert.deepEqual(hrefs, ["mailto:x@y.z"]);
  assert.equal(root.textContent, "mfj");
});

test("without setHTML the description is its text, with no elements", (t) => {
  const w = new Window();
  const saved = {
    document: globalThis.document,
    DOMParser: globalThis.DOMParser,
    Element: globalThis.Element,
  };
  Object.assign(globalThis, { document: w.document, DOMParser: w.DOMParser, Element: w.Element });
  t.after(() => Object.assign(globalThis, saved));
  const fragment = renderedDescription("<p>Hello <b>there</b></p>", 3, SITE);
  assert.equal(fragment.textContent, "Hello there");
  assert.equal(fragment.childNodes.length, 1);
  assert.equal(fragment.firstChild?.nodeType, 3);
});
