import type { DeckRow } from "@orbit/contracts";

// Scheduler rows are parent-first. Keep canonical names for artwork and search.
export function deckPaths(decks: DeckRow[]) {
  const paths = new Map<number, string>();
  for (const deck of decks) {
    const parent = deck.parentId === null ? undefined : paths.get(deck.parentId);
    paths.set(deck.id, parent ? parent + "::" + deck.name : deck.name);
  }
  return paths;
}
