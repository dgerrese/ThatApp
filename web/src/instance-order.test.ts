import { test } from "node:test";
import assert from "node:assert/strict";

import {
  compareByInstanceThenKey,
  compareIssueKeys,
  type InstanceKeyed,
} from "./instance-order.ts";

// The same table is in internal/server/key_order_test.go; the two must stay identical.
const cases: [a: string, b: string, sign: number, why: string][] = [
  ["ABC-9", "ABC-10", -1, "the number by value"],
  ["ABC-10", "ABC-9", 1, "the mirror"],
  ["ABC-2", "ABD-1", -1, "the project first"],
  ["AB-10", "ABC-1", -1, "AB before ABC"],
  ["X-1", "ABC-2", 1, "two projects"],
  ["ABC-1", "ABC-1", 0, "equal"],
  ["ABC-01", "ABC-1", -1, "a numeric tie falls back to the whole key"],
  ["AB_C-1", "ABC-1", 1, "_ (0x5F) after C (0x43); localeCompare would say -1"],
  ["ABC", "ABC-1", 1, "no numeric tail sorts after a key with one"],
  ["A-5x", "A-10", 1, "the same; a byte compare happens to agree here"],
  [
    "A-5x",
    "A-9",
    1,
    "the same, where a byte compare would say -1 (the cycle A-9 < A-10 < A-5x < A-9)",
  ],
  ["A-5x", "ABC", -1, "two keys with no numeric tail compare by byte"],
  ["A-+5", "A-10", 1, "a signed tail is not digits-only; Atoi alone would accept it"],
];

void test("compareIssueKeys", async (t) => {
  for (const [a, b, sign, why] of cases) {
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
