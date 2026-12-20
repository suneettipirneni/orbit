import { nearestDeckEntry } from "@orbit/contracts";
import { visitDeckTree, type Deck } from "@orbit/study-sync/home";

export type NamedDeck = Deck & { path: string };

// Home snapshots are immutable. Index only when a screen needs a lookup,
// and let the old index go with the snapshot after a collection change.
const indexes = new WeakMap<Deck[], ReturnType<typeof buildIndex>>();

function buildIndex(tree: Deck[]) {
  const rows: NamedDeck[] = [];
  const byId = new Map<string, NamedDeck>();
  const byPath = new Map<string, NamedDeck>();
  visitDeckTree(tree, (deck, path) => {
    const row = { ...deck, path };
    rows.push(row);
    byId.set(deck.deckId, row);
    byPath.set(path, row);
  });
  return { rows, byId, byPath };
}

export function deckIndex(tree: Deck[]) {
  let index = indexes.get(tree);
  if (!index) {
    index = buildIndex(tree);
    indexes.set(tree, index);
  }
  return index;
}

export function coverAt(tree: Deck[], path: string) {
  const { byPath } = deckIndex(tree);
  // A browser row may outlive a renamed subdeck until its page refreshes.
  // Fall back to the nearest surviving ancestor, as in the tree traversal.
  const row = nearestDeckEntry(byPath, path);
  return row?.art ?? row?.inheritedArt;
}
