import test from "node:test";
import assert from "node:assert/strict";

import {
  applyFilter,
  filterOptions,
  NO_FILTER,
  type FilterChoice,
  type FilterInstance,
  type FilterRow,
} from "./today-filter.ts";

function row(key: string, status: string, loggedToday = false): FilterRow {
  return { key, status, loggedToday };
}

const fixture: FilterInstance[] = [
  {
    id: 1,
    name: "Alpha",
    failed: false,
    rows: [
      row("ALPHA-1", "To Do"),
      row("ALPHA-2", "In Review", true),
      row("ALPHA-3", "In Progress"),
    ],
  },
  {
    id: 2,
    name: "Bravo",
    failed: false,
    rows: [row("BRAVO-1", "in review"), row("BRAVO-2", "To Do", true)],
  },
  { id: 3, name: "Charlie", failed: true, rows: [] },
  { id: 4, name: "Delta", failed: false, rows: [] },
];

function choice(partial: Partial<FilterChoice>): FilterChoice {
  return { ...NO_FILTER, ...partial };
}

void test("applyFilter", async (t) => {
  const cases: {
    name: string;
    choice: FilterChoice;
    active: number;
    shown: number;
    cards: [number, boolean, string[]][];
  }[] = [
    {
      name: "nothing chosen shows all",
      choice: NO_FILTER,
      active: 0,
      shown: 5,
      cards: [
        [1, true, ["ALPHA-1", "ALPHA-2", "ALPHA-3"]],
        [2, true, ["BRAVO-1", "BRAVO-2"]],
        [3, true, []],
        [4, true, []],
      ],
    },
    {
      name: "status alone",
      choice: choice({ statuses: ["in review"] }),
      active: 1,
      shown: 2,
      cards: [
        [1, true, ["ALPHA-2"]],
        [2, true, ["BRAVO-1"]],
        [3, true, []],
        [4, false, []],
      ],
    },
    {
      name: "OR inside a section",
      choice: choice({ statuses: ["to do", "in progress"] }),
      active: 2,
      shown: 3,
      cards: [
        [1, true, ["ALPHA-1", "ALPHA-3"]],
        [2, true, ["BRAVO-2"]],
        [3, true, []],
        [4, false, []],
      ],
    },
    {
      name: "instance alone",
      choice: choice({ instances: [2] }),
      active: 1,
      shown: 2,
      cards: [
        [1, false, []],
        [2, true, ["BRAVO-1", "BRAVO-2"]],
        [3, true, []],
        [4, false, []],
      ],
    },
    {
      name: "logged today alone",
      choice: choice({ loggedToday: true }),
      active: 1,
      shown: 2,
      cards: [
        [1, true, ["ALPHA-2"]],
        [2, true, ["BRAVO-2"]],
        [3, true, []],
        [4, false, []],
      ],
    },
    {
      name: "AND across sections",
      choice: choice({ statuses: ["in review"], instances: [2] }),
      active: 2,
      shown: 1,
      cards: [
        [1, false, []],
        [2, true, ["BRAVO-1"]],
        [3, true, []],
        [4, false, []],
      ],
    },
    {
      name: "a stored status not in the list is ignored",
      choice: choice({ statuses: ["blocked"] }),
      active: 0,
      shown: 5,
      cards: [
        [1, true, ["ALPHA-1", "ALPHA-2", "ALPHA-3"]],
        [2, true, ["BRAVO-1", "BRAVO-2"]],
        [3, true, []],
        [4, true, []],
      ],
    },
    {
      name: "a stored instance not in the list is ignored (unknown, and one with no rows)",
      choice: choice({ instances: [9, 4] }),
      active: 0,
      shown: 5,
      cards: [
        [1, true, ["ALPHA-1", "ALPHA-2", "ALPHA-3"]],
        [2, true, ["BRAVO-1", "BRAVO-2"]],
        [3, true, []],
        [4, true, []],
      ],
    },
    {
      name: "a stale choice beside a live one in the same section",
      choice: choice({ statuses: ["blocked", "to do"] }),
      active: 1,
      shown: 2,
      cards: [
        [1, true, ["ALPHA-1"]],
        [2, true, ["BRAVO-2"]],
        [3, true, []],
        [4, false, []],
      ],
    },
    {
      name: "nothing matches",
      choice: choice({ statuses: ["in progress"], instances: [2] }),
      active: 2,
      shown: 0,
      cards: [
        [1, false, []],
        [2, false, []],
        [3, true, []],
        [4, false, []],
      ],
    },
  ];

  for (const c of cases) {
    await t.test(c.name, () => {
      const before = structuredClone(c.choice);
      const got = applyFilter(fixture, c.choice);
      assert.equal(got.active, c.active, "active");
      assert.equal(got.shown, c.shown, "shown");
      assert.equal(got.total, 5, "total");
      assert.deepEqual(
        [...got.cards].map(([id, card]) => [id, card.visible, card.shownKeys]),
        c.cards,
      );
      assert.deepEqual(c.choice, before, "the choice is not changed");
    });
  }

  await t.test("an error card stays visible under every filter", () => {
    for (const c of cases) {
      assert.equal(applyFilter(fixture, c.choice).cards.get(3)?.visible, true, c.name);
    }
  });

  await t.test("each card reports its own row count", () => {
    const got = applyFilter(fixture, choice({ instances: [2] }));
    assert.deepEqual(
      [...got.cards].map(([id, card]) => [id, card.total]),
      [
        [1, 3],
        [2, 2],
        [3, 0],
        [4, 0],
      ],
    );
  });
});

void test("filterOptions", async (t) => {
  await t.test("statuses: known order, then others by first sighting", () => {
    const got = filterOptions([
      {
        id: 1,
        name: "A",
        failed: false,
        rows: [row("A-1", "QA"), row("A-2", "Blocked"), row("A-3", "Waiting"), row("A-4", "To Do")],
      },
    ]);
    assert.deepEqual(
      got.statuses.map((s) => s.label),
      ["To Do", "Blocked", "QA", "Waiting"],
    );
    assert.deepEqual(
      got.statuses.map((s) => s.key),
      ["to do", "blocked", "qa", "waiting"],
    );
  });

  await t.test("the four known statuses come in their fixed order", () => {
    const got = filterOptions([
      {
        id: 1,
        name: "A",
        failed: false,
        rows: [
          row("A-1", "Blocked"),
          row("A-2", "In Review"),
          row("A-3", "In Progress"),
          row("A-4", "To Do"),
        ],
      },
    ]);
    assert.deepEqual(
      got.statuses.map((s) => s.label),
      ["To Do", "In Progress", "In Review", "Blocked"],
    );
  });

  await t.test("two spellings give one option: canonical for known, first seen for others", () => {
    const got = filterOptions([
      {
        id: 1,
        name: "A",
        failed: false,
        rows: [row("A-1", "in review"), row("A-2", "waiting on dev"), row("A-3", "Waiting On Dev")],
      },
      { id: 2, name: "B", failed: false, rows: [row("B-1", "IN REVIEW")] },
    ]);
    assert.deepEqual(
      got.statuses.map((s) => s.label),
      ["In Review", "waiting on dev"],
    );
  });

  await t.test("instances: only those with rows, in input order", () => {
    assert.deepEqual(filterOptions(fixture).instances, [
      { id: 1, name: "Alpha" },
      { id: 2, name: "Bravo" },
    ]);
  });
});
