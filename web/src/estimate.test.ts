import { test } from "node:test";
import assert from "node:assert/strict";

import {
  dialogBarLabel,
  dialogBarLayout,
  estimateFor,
  estimateLine,
  rowBarLayout,
  rowBarWords,
  withoutEntry,
} from "./estimate.ts";
import type { Entry, TicketEstimate } from "./types.ts";

const near = (got: number, want: number) =>
  assert.ok(Math.abs(got - want) < 1e-9, `${got} != ${want}`);

function entry(pushState: Entry["pushState"], seconds: number): Entry {
  return {
    id: 1,
    instanceId: 1,
    instanceName: "a",
    instancePosition: 0,
    issueKey: "A-1",
    day: "2026-12-08",
    startedAt: "2026-12-08T09:00:00Z",
    seconds,
    comment: "",
    pushState,
  };
}

test("estimateFor finds a ticket by instance and key, else null", () => {
  const a: TicketEstimate = {
    instanceId: 1,
    issueKey: "A-1",
    estimateSeconds: null,
    inJiraSeconds: 0,
    notPushedSeconds: 0,
  };
  const b: TicketEstimate = { ...a, instanceId: 2 };
  assert.equal(estimateFor([a, b], 2, "A-1")?.instanceId, 2);
  assert.equal(estimateFor([a, b], 3, "A-1"), null);
  assert.equal(estimateFor([a, b], 1, "A-2"), null);
});

test("withoutEntry takes an entry out of the part it sits in", async (t) => {
  const base: TicketEstimate = {
    instanceId: 1,
    issueKey: "A-1",
    estimateSeconds: 28800,
    inJiraSeconds: 3600,
    notPushedSeconds: 1800,
  };
  const cases: [string, Entry, number, number][] = [
    ["unpushed", entry("unpushed", 900), 3600, 900],
    ["pushed", entry("pushed", 900), 2700, 1800],
    ["dirty", entry("dirty", 900), 3600, 900],
    ["deleted", entry("deleted", 900), 3600, 1800],
    ["clamped", entry("unpushed", 9000), 3600, 0],
  ];
  for (const [name, e, jira, unpushed] of cases) {
    await t.test(name, () => {
      const got = withoutEntry(base, e);
      assert.equal(got.inJiraSeconds, jira);
      assert.equal(got.notPushedSeconds, unpushed);
    });
  }
  assert.equal(withoutEntry(base, entry("pushed", 9000)).inJiraSeconds, 0);
});

test("dialogBarLayout", async (t) => {
  type Seg = [string, number, number];
  const cases: [string, [number, number, number, number], Seg[], number, number, number][] = [
    [
      "under",
      [28800, 16200, 3600, 1800],
      [
        ["jira", 0, 0.5625],
        ["unpushed", 0.5625, 0.6875],
        ["this", 0.6875, 0.75],
      ],
      1,
      0,
      7200,
    ],
    [
      "this entry crossing it",
      [28800, 16200, 3600, 10800],
      [
        ["jira", 0, 16200 / 30600],
        ["unpushed", 16200 / 30600, 19800 / 30600],
        ["this", 19800 / 30600, 28800 / 30600],
        ["this", 28800 / 30600, 1],
      ],
      28800 / 30600,
      1800,
      0,
    ],
    [
      "not pushed crossing it",
      [28800, 25200, 7200, 0],
      [
        ["jira", 0, 25200 / 32400],
        ["unpushed", 25200 / 32400, 28800 / 32400],
        ["unpushed", 28800 / 32400, 1],
      ],
      28800 / 32400,
      3600,
      0,
    ],
    [
      "Jira already past it",
      [28800, 32400, 3600, 1800],
      [
        ["jira", 0, 28800 / 37800],
        ["jira", 28800 / 37800, 32400 / 37800],
        ["unpushed", 32400 / 37800, 36000 / 37800],
        ["this", 36000 / 37800, 1],
      ],
      28800 / 37800,
      9000,
      0,
    ],
    [
      "exactly at it",
      [28800, 16200, 3600, 9000],
      [
        ["jira", 0, 0.5625],
        ["unpushed", 0.5625, 0.6875],
        ["this", 0.6875, 1],
      ],
      1,
      0,
      0,
    ],
    ["zero estimate and nothing", [0, 0, 0, 0], [], 1, 0, 0],
    ["zero estimate", [0, 0, 0, 900], [["this", 0, 1]], 0, 900, 0],
  ];
  for (const [name, [estimate, jira, unpushed, thisEntry], segs, at, over, left] of cases) {
    await t.test(name, () => {
      const got = dialogBarLayout(estimate, jira, unpushed, thisEntry);
      assert.equal(got.segments.length, segs.length);
      segs.forEach(([part, from, to], i) => {
        assert.equal(got.segments[i]?.part, part);
        near(got.segments[i]?.from ?? NaN, from);
        near(got.segments[i]?.to ?? NaN, to);
      });
      near(got.estimateAt, at);
      assert.equal(got.overSeconds, over);
      assert.equal(got.leftSeconds, left);
    });
  }
});

test("rowBarLayout", async (t) => {
  const cases: [string, number, number, number, number, number][] = [
    ["under", 28800, 14400, 0.5, 0.5, 0.5],
    ["at", 28800, 28800, 1, 1, 1],
    ["over", 28800, 34200, 28800 / 34200, 28800 / 34200, 1],
    ["zero", 0, 0, 0, 0, 0],
  ];
  for (const [name, estimate, logged, loggedTo, overFrom, overTo] of cases) {
    await t.test(name, () => {
      const got = rowBarLayout(estimate, logged);
      near(got.loggedTo, loggedTo);
      near(got.overFrom, overFrom);
      near(got.overTo, overTo);
    });
  }
});

test("the words", () => {
  assert.deepEqual(estimateLine(28800, 34200), {
    over: true,
    figure: "1h 30m",
    estimate: "8h 00m",
  });
  assert.deepEqual(estimateLine(28800, 21600), {
    over: false,
    figure: "2h 00m",
    estimate: "8h 00m",
  });
  assert.equal(
    rowBarWords(28800, 34200).tooltip,
    "9h 30m logged · 1h 30m over the 8h 00m estimate",
  );
  assert.equal(rowBarWords(28800, 34200).label, "9h 30m logged, 1h 30m over the 8h 00m estimate.");
  assert.equal(
    rowBarWords(28800, 21600).tooltip,
    "6h 00m logged · 2h 00m left of the 8h 00m estimate",
  );
  assert.equal(
    dialogBarLabel(16200, 3600, { seconds: 1800, word: "this entry" }),
    "Time logged: 4h 30m in Jira, 1h 00m not pushed, 0h 30m this entry.",
  );
  assert.equal(dialogBarLabel(16200, 3600), "Time logged: 4h 30m in Jira, 1h 00m not pushed.");
});
