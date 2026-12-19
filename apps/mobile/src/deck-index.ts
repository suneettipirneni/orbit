import type { Deck } from "@orbit/study-sync/home";

type Entry = Deck & { path: string };

// Home snapshots are immutable. Index only when a screen needs a lookup,
// and let the old index go with the snapshot after a collection change.
const indexes = new WeakMap<Deck[], ReturnType<typeof buildIndex>>();

function buildIndex(tree: Deck[]) {
  const rows: Entry[] = [];
  const byId = new Map<string, Entry>();
  const byPath = new Map<string, Entry>();
  function visit(decks: Deck[], parent: string) {
    for (const deck of decks) {
      const path = parent + deck.name;
      const row = { ...deck, path };
      rows.push(row);
      byId.set(deck.deckId, row);
      byPath.set(path, row);
      if (deck.children.length) visit(deck.children, path + "::");
    }
  }
  visit(tree, "");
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
  for (;;) {
    const row = byPath.get(path);
    if (row) return row.art ?? row.inheritedArt;
    const separator = path.lastIndexOf("::");
    if (separator < 0) return;
    path = path.slice(0, separator);
  }
}
