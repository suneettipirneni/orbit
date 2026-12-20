import assert from "node:assert/strict";
import test from "node:test";
import { deckPaths, visibleDecks } from "../../lib/deck-paths.ts";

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

test("deck filters reveal collapsed descendants and follow renamed parents", () => {
  const counts = { new: 0, learning: 0, review: 0, total: 1, filtered: false };
  const decks = [
    { ...counts, id: 1, parentId: null, name: "Science", depth: 0 },
    { ...counts, id: 2, parentId: 1, name: "Earth", depth: 1 },
    { ...counts, id: 3, parentId: 2, name: "Rocks", depth: 2, review: 1 },
  ];
  const collapsed = new Set([1]);
  assert.equal(visibleDecks(decks, "", false, new Set()), decks);
  assert.deepEqual(visibleDecks(decks, "", false, collapsed), [decks[0]]);
  assert.deepEqual(visibleDecks(decks, "Science / EARTH", false, collapsed), decks.slice(1));
  assert.deepEqual(visibleDecks(decks, "science", true, collapsed), [decks[2]]);
  const renamed = [{ ...decks[0], name: "Geology" }, ...decks.slice(1)];
  assert.deepEqual(visibleDecks(renamed, "science", true, collapsed), []);
});
