import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  compareByInstanceThenKey,
  compareIssueKeys,
  type InstanceKeyed,
} from "./instance-order.ts";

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
