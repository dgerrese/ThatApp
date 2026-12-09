import test from "node:test";
import assert from "node:assert/strict";

import {
  applyFilter,
  countChoices,
  diffFilter,
  filterOptions,
  isLoggedToday,
  issueCountText,
  NO_FILTER,
  parseFilterChoice,
  serializeFilterChoice,
  toggleChoice,
  type ChoiceChange,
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

function countsOf(instances: FilterInstance[], c: FilterChoice) {
  const got = countChoices(instances, c);
  return {
    statuses: Object.fromEntries(got.statuses),
    instances: Object.fromEntries(got.instances),
    loggedToday: got.loggedToday,
  };
}

void test("countChoices", async (t) => {
  const base = {
    statuses: { "to do": 2, "in progress": 1, "in review": 2 },
    instances: { 1: 3, 2: 2 },
    loggedToday: 2,
  };
  const cases: { name: string; choice: FilterChoice; want: ReturnType<typeof countsOf> }[] = [
    { name: "nothing chosen", choice: NO_FILTER, want: base },
    {
      name: "a section's counts ignore its own choice",
      choice: choice({ statuses: ["in review"] }),
      want: { ...base, instances: { 1: 1, 2: 1 }, loggedToday: 1 },
    },
    {
      name: "counts follow the other sections, and zero is reported",
      choice: choice({ instances: [2] }),
      want: {
        statuses: { "to do": 1, "in progress": 0, "in review": 1 },
        instances: { 1: 3, 2: 2 },
        loggedToday: 1,
      },
    },
    {
      name: "logged today narrows the others",
      choice: choice({ loggedToday: true }),
      want: {
        statuses: { "to do": 1, "in progress": 0, "in review": 1 },
        instances: { 1: 1, 2: 1 },
        loggedToday: 2,
      },
    },
    {
      name: "a stale choice does not narrow",
      choice: choice({ statuses: ["blocked"] }),
      want: base,
    },
  ];
  for (const c of cases) {
    await t.test(c.name, () => assert.deepEqual(countsOf(fixture, c.choice), c.want));
  }
});

void test("toggleChoice", async (t) => {
  const cases: {
    name: string;
    from: FilterChoice;
    change: ChoiceChange;
    on: boolean;
    want: FilterChoice;
  }[] = [
    {
      name: "status on",
      from: NO_FILTER,
      change: { section: "status", key: "To Do" },
      on: true,
      want: choice({ statuses: ["to do"] }),
    },
    {
      name: "status off keeps a stale one",
      from: choice({ statuses: ["blocked", "to do"] }),
      change: { section: "status", key: "to do" },
      on: false,
      want: choice({ statuses: ["blocked"] }),
    },
    {
      name: "status on twice stores it once",
      from: choice({ statuses: ["to do"] }),
      change: { section: "status", key: "To Do" },
      on: true,
      want: choice({ statuses: ["to do"] }),
    },
    {
      name: "instance on",
      from: choice({ instances: [9] }),
      change: { section: "instance", id: 2 },
      on: true,
      want: choice({ instances: [9, 2] }),
    },
    {
      name: "instance off",
      from: choice({ instances: [9, 2] }),
      change: { section: "instance", id: 2 },
      on: false,
      want: choice({ instances: [9] }),
    },
    {
      name: "logged today on",
      from: NO_FILTER,
      change: { section: "loggedToday" },
      on: true,
      want: choice({ loggedToday: true }),
    },
    {
      name: "logged today off",
      from: choice({ loggedToday: true, instances: [1] }),
      change: { section: "loggedToday" },
      on: false,
      want: choice({ instances: [1] }),
    },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      const before = structuredClone(c.from);
      assert.deepEqual(toggleChoice(c.from, c.change, c.on), c.want);
      assert.deepEqual(c.from, before, "the input is not changed");
    });
  }
});

void test("parseFilterChoice and serializeFilterChoice", async (t) => {
  for (const [name, stored, want] of [
    ["null", null, NO_FILTER],
    ["bad JSON", "{", NO_FILTER],
    ["an array", "[]", NO_FILTER],
    ["a number", "7", NO_FILTER],
    [
      "wrong types are dropped",
      '{"statuses":[1,"QA"],"instances":["2",3,1.5],"loggedToday":"yes"}',
      choice({ statuses: ["qa"], instances: [3] }),
    ],
    [
      "a full choice",
      '{"statuses":["in review"],"instances":[2],"loggedToday":true}',
      choice({ statuses: ["in review"], instances: [2], loggedToday: true }),
    ],
  ] as const) {
    await t.test(`parse: ${name}`, () => assert.deepEqual(parseFilterChoice(stored), want));
  }

  await t.test("a full choice round-trips", () => {
    const full = choice({ statuses: ["in review"], instances: [2], loggedToday: true });
    assert.deepEqual(parseFilterChoice(serializeFilterChoice(full)), full);
  });
  await t.test("an empty choice serializes to null", () => {
    assert.equal(serializeFilterChoice(NO_FILTER), null);
  });
});

void test("isLoggedToday", async (t) => {
  for (const [seconds, running, want] of [
    [undefined, false, false],
    [0, false, false],
    [1, false, true],
    [0, true, true],
    [undefined, true, true],
  ] as const) {
    await t.test(`${String(seconds)}, running ${String(running)}`, () =>
      assert.equal(isLoggedToday(seconds, running), want),
    );
  }
});

void test("diffFilter", async (t) => {
  const all = applyFilter(fixture, NO_FILTER);
  const cases: {
    name: string;
    prev: ReturnType<typeof applyFilter> | null;
    next: ReturnType<typeof applyFilter>;
    want: string;
  }[] = [
    { name: "no previous", prev: null, next: all, want: "cards" },
    {
      name: "a card hidden",
      prev: all,
      next: applyFilter(fixture, choice({ instances: [2] })),
      want: "cards",
    },
    {
      name: "a card shown",
      prev: applyFilter(fixture, choice({ instances: [2] })),
      next: all,
      want: "cards",
    },
    {
      name: "same cards, one row fewer",
      prev: applyFilter(fixture, choice({ statuses: ["to do", "in review"] })),
      next: applyFilter(fixture, choice({ statuses: ["to do"] })),
      want: "rows",
    },
    {
      name: "same cards, rows reordered",
      prev: all,
      next: (() => {
        const r = applyFilter(fixture, NO_FILTER);
        const card = r.cards.get(1);
        if (card) card.shownKeys = [...card.shownKeys].reverse();
        return r;
      })(),
      want: "rows",
    },
    { name: "identical", prev: all, next: applyFilter(fixture, NO_FILTER), want: "counts" },
  ];
  for (const c of cases) {
    await t.test(c.name, () => assert.equal(diffFilter(c.prev, c.next), c.want));
  }
});

void test("issueCountText", async (t) => {
  for (const [shown, total, filtered, want] of [
    [4, 4, false, "4 issues"],
    [1, 1, false, "1 issue"],
    [1, 4, true, "1 of 4 issues"],
    [4, 4, true, "4 of 4 issues"],
    [1, 1, true, "1 of 1 issue"],
  ] as const) {
    await t.test(want, () => assert.equal(issueCountText(shown, total, filtered), want));
  }
});
