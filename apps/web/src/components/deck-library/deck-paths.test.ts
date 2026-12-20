import assert from "node:assert/strict";
import test from "node:test";
import { deckPaths } from "../../lib/deck-paths.ts";

test("deck paths are shared within a library snapshot and rebuilt after a rename", () => {
  const counts = { new: 0, learning: 0, review: 0, total: 0, filtered: false };
  const decks = [
    { ...counts, id: 1, parentId: null, name: "Science", depth: 0 },
    { ...counts, id: 2, parentId: 1, name: "Earth", depth: 1 },
    { ...counts, id: 3, parentId: 2, name: "Rocks", depth: 2 },
  ];
  const paths = deckPaths(decks);
  assert.equal(deckPaths(decks), paths);
  const renamed = [{ ...decks[0], name: "Natural history" }, ...decks.slice(1)];
  assert.equal(deckPaths(renamed).get(3), "Natural history::Earth::Rocks");
  assert.equal(paths.get(3), "Science::Earth::Rocks");
});
