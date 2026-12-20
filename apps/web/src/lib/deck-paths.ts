import { joinDeckPath, type DeckRow } from "@orbit/contracts";

// The library, sidebar, finder and browser share an immutable scheduler snapshot.
// Discard its path index with the rows after a rename or profile change.
const indexes = new WeakMap<readonly DeckRow[], ReadonlyMap<number, string>>();

export function deckPaths(decks: readonly DeckRow[]): ReadonlyMap<number, string> {
  const cached = indexes.get(decks);
  if (cached) return cached;
  const paths = new Map<number, string>();
  for (const deck of decks) {
    const parent = deck.parentId === null ? undefined : paths.get(deck.parentId);
    paths.set(deck.id, joinDeckPath(parent, deck.name));
  }
  indexes.set(decks, paths);
  return paths;
}
