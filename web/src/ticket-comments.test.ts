import { after, test } from "node:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";

import { avatarHue } from "./avatar.ts";
import type { IssueComment } from "./types.ts";
import {
  appendPage,
  commentTime,
  countLabel,
  olderLabel,
  paintComments,
  type CommentsState,
} from "./ticket-comments.ts";

const dom = new Window();
const saved = {
  document: globalThis.document,
  DOMParser: globalThis.DOMParser,
  Element: globalThis.Element,
};
after(() => Object.assign(globalThis, saved));
Object.assign(globalThis, {
  document: dom.document,
  DOMParser: dom.DOMParser,
  Element: dom.Element,
});
const doc = dom.document as unknown as Document;

const now = new Date(2026, 11, 9, 14, 30);
const ctx = { instanceId: 1, siteUrl: "https://nw.example", now };

function c(id: string, over: Partial<IssueComment> = {}): IssueComment {
  return {
    id,
    author: { accountId: "acct-1", displayName: "Sanne de Vries" },
    created: new Date(2026, 11, 9, 12, 30).toISOString(),
    bodyHtml: "<p>Hi</p>",
    ...over,
  };
}
const ids = (from: number, to: number) =>
  Array.from({ length: from - to + 1 }, (_, i) => String(from - i));
const many = (from: number, to: number) => ids(from, to).map((id) => c(id));

function calls() {
  const n = { retry: 0, more: 0 };

  return { n, on: { retry: () => n.retry++, more: () => n.more++ } };
}

function mount() {
  const section = doc.createElement("section");
  doc.body.replaceChildren(section);

  return section;
}

function loaded(
  comments: IssueComment[],
  total: number,
  more: "idle" | "loading" | { failed: string } = "idle",
): CommentsState {
  return { kind: "loaded", comments, total, more };
}

const text = (root: ParentNode, selector: string) =>
  root.querySelector(selector)?.textContent ?? null;
const click = (el: Element | null) => el?.dispatchEvent(new dom.Event("click") as unknown as Event);

test("countLabel: shown of total while older remain, the total once all are shown", () => {
  assert.equal(countLabel(10, 14), "10 of 14");
  assert.equal(countLabel(14, 14), "14");
  assert.equal(countLabel(0, 0), "");
});

test("olderLabel: what one press loads, and nothing when all are shown", () => {
  assert.equal(olderLabel(10, 14), "Show 4 older comments");
  assert.equal(olderLabel(10, 11), "Show 1 older comment");
  assert.equal(olderLabel(10, 30), "Show 10 older comments");
  assert.equal(olderLabel(14, 14), null);
});

test("appendPage skips ids already shown", () => {
  const got = appendPage(many(13, 4), { startAt: 9, total: 14, comments: many(4, 1) });
  assert.deepEqual(
    got.comments.map((x) => x.id),
    ids(13, 1),
  );
  assert.equal(got.total, 14);
});

test("appendPage: a page that adds nothing ends the paging", () => {
  assert.equal(appendPage(many(10, 1), { startAt: 10, total: 14, comments: [] }).total, 10);
  assert.equal(appendPage(many(10, 1), { startAt: 10, total: 14, comments: many(3, 1) }).total, 10);
  assert.equal(appendPage([], { startAt: 0, total: 0, comments: [] }).total, 0);
});

test("loading: a Loading line only", () => {
  const section = mount();
  paintComments(section, { kind: "loading" }, ctx, calls().on);
  assert.equal((section.textContent ?? "").includes("Loading comments…"), true);
  assert.equal(section.querySelector("ul") === null, true);
  assert.equal(section.querySelector("[data-older]") === null, true);
});

test("failed: the alert carries the message and Retry calls back", () => {
  const section = mount();
  const { n, on } = calls();
  paintComments(section, { kind: "failed", message: "boom" }, ctx, on);
  assert.equal(
    section.querySelector("that-alert")?.getAttribute("message"),
    "Could not read the comments: boom",
  );
  assert.equal(section.querySelector("that-alert")?.getAttribute("tone"), "error");
  click(section.querySelector("that-button"));
  assert.equal(n.retry, 1);
});

test("ten of fourteen: heading with count, ten comments in order, the older button", () => {
  const section = mount();
  const { n, on } = calls();
  paintComments(section, loaded(many(14, 5), 14), ctx, on);
  assert.equal(text(section, "h3"), "Comments 10 of 14");
  assert.equal(text(section, "h3 span"), "10 of 14");
  assert.deepEqual(
    Array.from(section.querySelectorAll("li")).map((li) => li.getAttribute("data-comment-id")),
    ids(14, 5),
  );
  assert.equal(text(section, "[data-older]"), "Show 4 older comments");
  click(section.querySelector("[data-older]"));
  assert.equal(n.more, 1);
});

test("a comment: avatar, name, time and body", () => {
  const section = mount();
  const comment = c("1");
  paintComments(section, loaded([comment], 1), ctx, calls().on);
  const avatar = section.querySelector(".that-avatar");
  assert.equal(avatar?.textContent, "SV");
  assert.equal(avatar?.classList.contains("that-avatar-lg"), true);
  assert.equal(
    (avatar as unknown as HTMLElement).style.getPropertyValue("--h"),
    String(avatarHue("acct-1")),
  );
  assert.equal(text(section, "b"), "Sanne de Vries");
  assert.equal(section.querySelector("time")?.getAttribute("datetime"), comment.created);
  assert.equal(text(section, "time"), commentTime(new Date(comment.created), now));
  assert.equal(section.querySelector(".that-comment")?.classList.contains("that-rich"), true);
  assert.equal(text(section, ".that-comment"), "Hi");
  assert.equal(section.querySelector(".that-comment .that-rich") === null, true);
});

test("an author without an account id or without an author has no avatar", () => {
  const section = mount();
  paintComments(
    section,
    loaded(
      [c("2", { author: { accountId: "", displayName: "Jira Bot" } }), c("1", { author: null })],
      2,
    ),
    ctx,
    calls().on,
  );
  assert.equal(section.querySelector(".that-avatar") === null, true);
  assert.deepEqual(
    Array.from(section.querySelectorAll("b")).map((b) => b.textContent),
    ["Jira Bot", "Anonymous"],
  );
});

test("no comments: a muted line, no list, no count", () => {
  const section = mount();
  paintComments(section, loaded([], 0), ctx, calls().on);
  assert.equal(text(section, "p"), "No comments.");
  assert.equal(section.querySelector("ul") === null, true);
  assert.equal(section.querySelector("h3 span") === null, true);
});

test("a repaint moves the comments already built", () => {
  const section = mount();
  const shown = many(11, 2);
  paintComments(section, loaded(shown, 11), ctx, calls().on);
  section.querySelector("li")?.setAttribute("data-probe", "1");
  paintComments(section, loaded([...shown, c("1")], 11), ctx, calls().on);
  assert.equal(section.querySelector("li")?.getAttribute("data-probe"), "1");
});

// Ignoring the press is loadMore's guard, pinned by the double-press e2e.
test("while more loads the button is aria-disabled", () => {
  const section = mount();
  const { on } = calls();
  paintComments(section, loaded(many(14, 5), 14, "loading"), ctx, on);
  const button = section.querySelector("[data-older]");
  assert.equal(button?.getAttribute("aria-disabled"), "true");
});

test("a later page that failed: the list stays, the button is replaced by the alert and Retry", () => {
  const section = mount();
  const { n, on } = calls();
  paintComments(section, loaded(many(14, 5), 14, { failed: "down" }), ctx, on);
  assert.equal(section.querySelectorAll("li").length, 10);
  assert.equal(section.querySelector("[data-older]") === null, true);
  assert.equal(
    section.querySelector("that-alert")?.getAttribute("message"),
    "Could not read the comments: down",
  );
  click(section.querySelector("that-button"));
  assert.equal(n.more, 1);
});

test("focus on the older button stays on it while more remain", () => {
  const section = mount();
  paintComments(section, loaded(many(14, 5), 14), ctx, calls().on);
  (section.querySelector("[data-older]") as HTMLElement).focus();
  paintComments(section, loaded(many(24, 5), 25), ctx, calls().on);
  assert.equal(doc.activeElement?.getAttribute("data-older") !== null, true);
});

test("focus moves to the first new comment when the older button goes", () => {
  const section = mount();
  const first = many(14, 5);
  paintComments(section, loaded(first, 14), ctx, calls().on);
  (section.querySelector("[data-older]") as HTMLElement).focus();
  paintComments(section, loaded([...first, ...many(4, 1)], 14), ctx, calls().on);
  assert.equal(doc.activeElement?.getAttribute("data-comment-id"), "4");
});

test("commentTime words a comment's moment as the drawing does", async (t) => {
  const originalTz = process.env["TZ"];
  process.env["TZ"] = "Europe/Amsterdam";
  const at = (y: number, m: number, d: number, h: number, min: number, s = 0) =>
    new Date(y, m - 1, d, h, min, s);
  const noon = at(2026, 12, 9, 14, 30);
  const rows: [string, Date, Date, string][] = [
    ["now", at(2026, 12, 9, 14, 30), noon, "just now"],
    ["29 seconds", at(2026, 12, 9, 14, 29, 31), noon, "just now"],
    ["59 seconds", at(2026, 12, 9, 14, 29, 1), noon, "just now"],
    ["future", at(2026, 12, 9, 14, 35), noon, "just now"],
    ["1 minute", at(2026, 12, 9, 14, 29), noon, "1 minute ago"],
    ["45 minutes", at(2026, 12, 9, 13, 45), noon, "45 minutes ago"],
    ["1 hour", at(2026, 12, 9, 13, 30), noon, "1 hour ago"],
    ["3 hours floored", at(2026, 12, 9, 10, 31), noon, "3 hours ago"],
    ["3h59m", at(2026, 12, 9, 10, 31, 0), at(2026, 12, 9, 14, 30, 30), "3 hours ago"],
    ["4 hours", at(2026, 12, 9, 10, 30), noon, "today, 10:30"],
    ["earlier today", at(2026, 12, 9, 9, 5), noon, "today, 09:05"],
    ["yesterday", at(2026, 12, 8, 16, 40), noon, "yesterday, 16:40"],
    ["yesterday midnight", at(2026, 12, 8, 0, 0), noon, "yesterday, 00:00"],
    ["two days", at(2026, 12, 7, 23, 59), noon, "7 Dec, 23:59"],
    ["this year", at(2026, 11, 4, 17, 15), noon, "4 Nov, 17:15"],
    ["September", at(2026, 9, 4, 8, 0), noon, "4 Sep, 08:00"],
    ["earlier year", at(2025, 12, 31, 9, 0), noon, "31 Dec 2025, 09:00"],
    ["across midnight, hours", at(2026, 12, 8, 23, 30), at(2026, 12, 9, 1, 0), "1 hour ago"],
    [
      "across midnight, yesterday",
      at(2026, 12, 8, 20, 0),
      at(2026, 12, 9, 1, 0),
      "yesterday, 20:00",
    ],
    [
      "year boundary, yesterday",
      at(2026, 12, 31, 23, 30),
      at(2027, 1, 1, 8, 0),
      "yesterday, 23:30",
    ],
    ["DST night, yesterday", at(2026, 3, 29, 0, 45), at(2026, 3, 30, 0, 30), "yesterday, 00:45"],
    ["DST day, today", at(2026, 3, 29, 0, 10), at(2026, 3, 29, 23, 30), "today, 00:10"],
  ];

  try {
    for (const [name, created, now, want] of rows) {
      await t.test(name, () => {
        const got = commentTime(created, now);
        assert.equal(got, want);
      });
    }
  } finally {
    if (originalTz === undefined) {
      delete process.env["TZ"];
    } else {
      process.env["TZ"] = originalTz;
    }
  }
});
