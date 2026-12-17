import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  compareByInstanceThenKey,
  compareIssueKeys,
  mergeWeekRows,
  offListIssuesFrom,
  type AddedRow,
  type InstanceKeyed,
} from "./instance-order.ts";
import type { Entry, WeekRow } from "./types.ts";

interface KeyOrderCase {
  a: string;
  b: string;
  sign: number;
  why: string;
}

// internal/server/key_order_test.go reads the same file, so the Go and TS
// comparators cannot drift apart without one of the two tests failing.
const cases = JSON.parse(
  readFileSync(new URL("./issue-key-order-cases.json", import.meta.url), "utf8"),
) as KeyOrderCase[];

void test("compareIssueKeys", async (t) => {
  assert.ok(cases.length > 0, "the shared case table is empty");
  for (const { a, b, sign, why } of cases) {
    await t.test(`${a}/${b}`, () => {
      assert.equal(Math.sign(compareIssueKeys(a, b)), sign, why);
    });
  }
});

void test("compareByInstanceThenKey sorts by position, then natural key", () => {
  // Instance 2 is displayed first (position 0), instance 1 second.
  const rows: InstanceKeyed[] = [
    { instancePosition: 1, issueKey: "A-1" },
    { instancePosition: 0, issueKey: "Z-10" },
    { instancePosition: 0, issueKey: "Z-9" },
  ];
  const sorted = rows
    .sort(compareByInstanceThenKey)
    .map((row) => `${row.instancePosition}:${row.issueKey}`);
  assert.deepEqual(sorted, ["0:Z-9", "0:Z-10", "1:A-1"]);
});

const weekRow = (instancePosition: number, issueKey: string): WeekRow => ({
  instanceId: instancePosition + 1,
  instanceName: `Instance ${String(instancePosition)}`,
  instancePosition,
  instanceColourSlot: instancePosition,
  issueKey,
  url: "",
  summary: "",
  cells: [],
  seconds: 0,
});

const added = (instancePosition: number, issueKey: string): AddedRow => ({
  instanceId: instancePosition + 1,
  instanceName: `Instance ${String(instancePosition)}`,
  instancePosition,
  instanceColourSlot: instancePosition,
  issueKey,
  summary: "",
  url: "",
});

void test("mergeWeekRows places added rows where the Go rollup would", () => {
  const rows = [weekRow(0, "ABC-9"), weekRow(0, "ABC-10")];
  const adds = new Map(
    [added(1, "B-1"), added(0, "ABC-11"), added(0, "ABC-10x"), added(0, "ABC-9")].map((row) => [
      `${String(row.instanceId)}:${row.issueKey}`,
      row,
    ]),
  );

  const keys = mergeWeekRows(rows, adds).map((row) => row.issueKey);

  assert.deepEqual(keys, ["ABC-9", "ABC-10", "ABC-11", "ABC-10x", "B-1"]);
});

const entry = (instancePosition: number, issueKey: string): Entry => ({
  id: 0,
  instanceId: instancePosition + 1,
  instanceName: `Instance ${String(instancePosition)}`,
  instancePosition,
  instanceColourSlot: instancePosition,
  issueKey,
  day: "2026-12-17",
  startedAt: "2026-12-17T09:00:00Z",
  seconds: 60,
  comment: "",
  pushState: "unpushed",
});

void test("offListIssuesFrom keeps one row per issue, in manual then natural key order", () => {
  const entries = [
    entry(0, "ABC-10"),
    entry(0, "ABC-9"),
    entry(0, "ABC-10"),
    entry(1, "XYZ-1"),
    entry(0, "ABC-2"),
  ];

  const keys = offListIssuesFrom(entries, (e) => e.issueKey === "ABC-2").map(
    (issue) => issue.issueKey,
  );

  assert.deepEqual(keys, ["ABC-9", "ABC-10", "XYZ-1"]);
});

void test("an added Week row and an off-list issue keep the chosen hue (#33)", () => {
  const add: AddedRow = { ...added(0, "ABC-1"), instanceColourHue: 40 };
  const merged = mergeWeekRows([], new Map([["1:ABC-1", add]]));
  assert.equal(merged[0]?.instanceColourHue, 40);

  const [issue] = offListIssuesFrom([{ ...entry(0, "ABC-1"), instanceColourHue: 0 }], () => false);
  assert.equal(issue?.instanceColourHue, 0);
});
