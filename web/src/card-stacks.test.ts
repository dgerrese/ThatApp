import test from "node:test";
import assert from "node:assert/strict";

import {
  placeInStacks,
  placementArgs,
  type CardHeight,
  type Stack,
  type StackedCard,
} from "./card-stacks.ts";

/** Cards with ids 1… in instance order, of the given heights. */
function cards(...heights: number[]): CardHeight[] {
  return heights.map((height, index) => ({ id: index + 1, height }));
}

void test("placeInStacks", async (t) => {
  const cases: {
    name: string;
    cards: CardHeight[];
    remembered: [number, Stack][];
    want: Stack[];
  }[] = [
    {
      name: "the reported case: an empty card after a tall and a short one joins the short one",
      cards: cards(400, 150, 60),
      remembered: [],
      want: ["left", "right", "right"],
    },
    {
      name: "a tie goes left, for the first card and for a later one",
      cards: cards(100, 100, 50),
      remembered: [],
      want: ["left", "right", "left"],
    },
    {
      name: "cards are placed in instance order, not tallest first",
      cards: cards(50, 300, 100),
      remembered: [],
      want: ["left", "right", "left"],
    },
    {
      name: "a remembered stack is kept, even where the other stack is now the shorter",
      cards: cards(50, 300, 40),
      remembered: [
        [1, "right"],
        [2, "left"],
        [3, "left"],
      ],
      want: ["right", "left", "left"],
    },
    {
      name: "a new card goes to the stack that is shorter with every remembered card counted",
      cards: cards(100, 50, 300),
      remembered: [
        [1, "left"],
        [3, "right"],
      ],
      want: ["left", "left", "right"],
    },
    {
      name: "a new last card joins the shorter stack",
      cards: cards(400, 150, 60, 80),
      remembered: [
        [1, "left"],
        [2, "right"],
        [3, "right"],
      ],
      want: ["left", "right", "right", "right"],
    },
    {
      name: "a remembered instance that is gone is forgotten",
      cards: cards(100),
      remembered: [[9, "right"]],
      want: ["left"],
    },
    {
      name: "nothing to place places nothing",
      cards: [],
      remembered: [],
      want: [],
    },
  ];

  for (const c of cases) {
    await t.test(c.name, () => {
      const got = placeInStacks(c.cards, new Map(c.remembered));

      assert.deepEqual(
        c.cards.map((card) => got.get(card.id)),
        c.want,
      );
      assert.equal(got.size, c.cards.length, "the placement holds a card that is not on screen");
    });
  }
});

void test("placementArgs", async (t) => {
  const stacked = (...hidden: boolean[]): StackedCard[] =>
    hidden.map((h, index) => ({ id: index + 1, height: 100 * (index + 1), hidden: h }));

  await t.test("a filter change starts over", () => {
    const got = placementArgs(stacked(false), new Map([[1, "right"]]), true);
    assert.equal(got.remembered.size, 0);
  });

  await t.test("any other redraw keeps it, as a copy", () => {
    const remembered = new Map<number, Stack>([[1, "right"]]);
    const got = placementArgs(stacked(false), remembered, false);
    assert.equal(got.remembered.get(1), "right");
    assert.notEqual(got.remembered, remembered);
  });

  await t.test("a hidden card is not placed", () => {
    const got = placementArgs(stacked(true, false, false), new Map(), false);
    assert.deepEqual(
      got.cards.map((card) => card.id),
      [2, 3],
    );
  });

  await t.test("order and height are kept, and nothing else is passed on", () => {
    const got = placementArgs(stacked(false, false), new Map(), false);
    assert.deepEqual(got.cards, [
      { id: 1, height: 100 },
      { id: 2, height: 200 },
    ]);
  });

  await t.test("a filter that hides the first of three heights places the rest afresh", () => {
    const hidden: StackedCard[] = [
      { id: 1, height: 400, hidden: true },
      { id: 2, height: 150, hidden: false },
      { id: 3, height: 60, hidden: false },
    ];
    const args = placementArgs(hidden, new Map([[2, "right"]]), true);
    const placed = placeInStacks(args.cards, args.remembered);
    assert.deepEqual([placed.get(2), placed.get(3), placed.has(1)], ["left", "right", false]);
  });
});
