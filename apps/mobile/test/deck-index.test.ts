import assert from "node:assert/strict";
import test from "node:test";
import { coverAt, deckIndex } from "../src/deck-index.ts";

test("deck lookups use the current snapshot and preserve inherited covers and exact IDs", () => {
  const art = { tone: "iris", scene: "city", symbol: "geology", lettering: "serif" } as const;
  const child = {
    deckId: "9223372036854775807",
    name: "Earth",
    children: [],
    newCount: 1,
    learnCount: 0,
    reviewCount: 0,
    filtered: false,
    totalIncludingChildren: 1,
    inheritedArt: art,
  };
  const tree = [{ ...child, deckId: "1", name: "Science", art, children: [child] }];
  const index = deckIndex(tree);
  assert.equal(index, deckIndex(tree));
  assert.deepEqual(
    index.rows.map((d) => d.path),
    ["Science", "Science::Earth"],
  );
  assert.equal(index.byId.get(child.deckId), index.rows[1]);
  assert.equal(coverAt(tree, "Science::Earth"), art);
  assert.equal(coverAt(tree, "Science::Removed"), art);
  const renamed = [{ ...tree[0], name: "Natural science" }];
  assert.equal(coverAt(renamed, "Science::Earth"), undefined);
  assert.equal(deckIndex(renamed).byId.get(child.deckId)?.path, "Natural science::Earth");
});
