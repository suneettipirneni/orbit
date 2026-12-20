import test from "node:test";
import assert from "node:assert/strict";
import { createSyncClient } from "@orbit/sync-client";
import {
  homeQuery,
  studyBoundaries,
  withCovers,
  workspaceDecks,
  visitDeckTree,
  type Deck,
  type Preferences,
} from "../src/home/index.ts";

test("calendar days follow the scheduler's local rollover across both clock changes", () => {
  const previous = process.env.TZ;
  try {
    process.env.TZ = "America/New_York";
    for (const [month, day, hours] of [
      [2, 8, 23],
      [10, 1, 25],
    ]) {
      const end = new Date(2026, month, day, 4);
      const boundaries = studyBoundaries(+end / 1000, 7);
      assert.equal(boundaries[7], +end);
      assert.equal(boundaries[7] - boundaries[6], hours * 3600000);
      assert.ok(boundaries.every((ms) => new Date(ms).getHours() === 4));
    }
  } finally {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  }
});

const art = { tone: "iris", scene: "city", symbol: "geology", lettering: "serif" } as const;

function deck(deckId: string, name: string, children: Deck[] = []): Deck {
  return {
    deckId,
    name,
    children,
    newCount: 1,
    learnCount: 0,
    reviewCount: 0,
    filtered: false,
    totalIncludingChildren: 1,
  };
}

test("Home joins covers by deck ID, preserves limits and fills empty forecast days", async (t) => {
  const client = createSyncClient();
  t.after(() => client.dispose());
  const child = { ...deck("2", "Earth"), newCount: 4, totalIncludingChildren: 7 };
  const tree = [{ ...deck("1", "Science", [child]), totalIncludingChildren: 7 }];
  const query = homeQuery({
    decks: async () => tree,
    preferences: async () => ({
      orbitDeckCovers: { "2": art },
      flagLabels: { "1": "Star" },
      savedFilters: { Pending: "is:due" },
    }),
    timing: async () => ({ today: 7, cutoff: 1800000000 }),
    forecast: async (today, cutoff) => {
      assert.deepEqual([today, cutoff], [7, 1800000000]);
      return [
        [-1, 30],
        [6, 2],
        [3, 5],
        [7, 33],
      ];
    },
    reviews: async (dates) =>
      dates.slice(1).map((_, i) => ({ milliseconds: 1234, ratings: [i, 0, 0, 0] })),
  });
  const home = (await client.read(query))!;
  assert.deepEqual(home.forecast, [0, 0, 0, 5, 0, 0, 2]);
  assert.equal(home.decks[0].newCount, 1);
  assert.deepEqual(home.decks[0].children[0].art, art);
  assert.equal(child.art, undefined);
  // Resetting a subdeck displays its parent without serializing a new
  // override. The next parent edit must still reach the subdeck.
  const inherited = withCovers(tree, { "1": art });
  assert.deepEqual(inherited[0].children[0].inheritedArt, art);
  assert.equal(inherited[0].children[0].art, undefined);
  assert.deepEqual(workspaceDecks(inherited).deckCovers, [["Science", art]]);

  assert.deepEqual(home.days[6].ratings, [6, 0, 0, 0]);
  assert.equal(home.days[6].seconds, 1);
  assert.equal(home.savedSearches.Pending, "is:due");
  assert.equal(home.flagLabels["1"], "Star");
  assert.deepEqual(workspaceDecks(home.decks).deckCovers, [["Science::Earth", art]]);
});

test("Home retains untouched rows through refreshes, grades and cover changes", async (t) => {
  const client = createSyncClient();
  t.after(() => client.dispose());
  const tree = [deck("1", "A", [deck("2", "Child")]), deck("3", "B")];
  let cover = true;
  const home = client.preload(
    homeQuery({
      decks: async () => structuredClone(tree),
      preferences: async (): Promise<Preferences> => ({
        orbitDeckCovers: cover ? { 1: { ...art } } : {},
        savedFilters: {},
        flagLabels: {},
      }),
      timing: async () => ({ today: 1, cutoff: 1800000000 }),
      forecast: async () => [],
      reviews: async () => [],
    }),
  );
  await home.ready;
  const first = home.getSnapshot()!;
  await home.refresh();
  assert.equal(home.getSnapshot(), first);
  tree[0].children[0].newCount = 0;
  await home.refresh();
  const graded = home.getSnapshot()!;
  assert.equal(graded.decks[1], first.decks[1]);
  assert.equal(graded.decks[0].children[0].newCount, 0);
  assert.equal(first.decks[0].children[0].newCount, 1);
  assert.equal(graded.decks[0].art, first.decks[0].art);
  cover = false;
  await home.refresh();
  assert.equal(home.getSnapshot()!.decks[0].children[0].inheritedArt, undefined);
  assert.deepEqual(graded.decks[0].children[0].inheritedArt, art);
});

test("a subdeck list preserves its prefix and skips only collapsed descendants", () => {
  const tree = [deck("1", "Earth", [deck("9223372036854775807", "Rocks")]), deck("2", "Sky")];
  const visible = (expanded: boolean) => {
    const rows: [string, string | undefined, number][] = [];
    visitDeckTree(
      tree,
      (deck, path, parent, depth) => {
        rows.push([path, parent?.deckId, depth]);
        return deck.deckId !== "1" || expanded;
      },
      "Science",
    );
    return rows;
  };
  assert.deepEqual(visible(false), [
    ["Science::Earth", undefined, 0],
    ["Science::Sky", undefined, 0],
  ]);
  assert.deepEqual(visible(true), [
    ["Science::Earth", undefined, 0],
    ["Science::Earth::Rocks", "1", 1],
    ["Science::Sky", undefined, 0],
  ]);
});
