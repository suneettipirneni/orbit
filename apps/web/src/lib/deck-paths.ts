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

export function normalizePath(value: string) {
  return value
    .trim()
    .replace(/\s*(?:::|\/)\s*/g, "::")
    .toLowerCase();
}

const searchPaths = new WeakMap<ReadonlyMap<number, string>, Map<number, string>>();

export function visibleDecks(
  decks: DeckRow[],
  query: string,
  availableOnly: boolean,
  collapsed: Set<number>,
) {
  const term = normalizePath(query);
  if (!term && !availableOnly && !collapsed.size) return decks;
  // Searching and filtering both reveal matches beneath collapsed parents.
  if (term || availableOnly) {
    const paths = deckPaths(decks);
    let normalized = searchPaths.get(paths);
    if (term && !normalized) {
      normalized = new Map(Array.from(paths, ([id, path]) => [id, normalizePath(path)]));
      searchPaths.set(paths, normalized);
    }
    return decks.filter(
      (deck) =>
        (!availableOnly || !!(deck.new + deck.learning + deck.review)) &&
        (!term || normalized?.get(deck.id)?.includes(term)),
    );
  }
  const hidden = new Set(collapsed);
  return decks.filter((deck) => {
    if (deck.parentId === null || !hidden.has(deck.parentId)) return true;
    hidden.add(deck.id);
    return false;
  });
}
