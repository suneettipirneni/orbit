import { deckPaths, normalizePath, visibleDecks } from "../../lib/deck-paths";
import { useState } from "react";
import { isSubdeck, type DeckRow } from "@orbit/contracts";

function matches(path: string, query: string) {
  return normalizePath(path).includes(normalizePath(query));
}

export function useDeckTree(decks: DeckRow[]) {
  const [query, setQuery] = useState("");
  const [availableOnly, setAvailableOnly] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<number>>(new Set());
  const parents = new Set(decks.map((d) => d.parentId).filter((id) => id !== null));
  const paths = deckPaths(decks);
  const rows = visibleDecks(decks, query, availableOnly, collapsed);
  function reveal(path: string) {
    setAvailableOnly(false);
    const ancestors = new Set(
      decks.filter((deck) => isSubdeck(path, paths.get(deck.id)!)).map((deck) => deck.id),
    );
    setCollapsed((current) => new Set([...current].filter((id) => !ancestors.has(id))));
    setQuery((current) => (matches(path, current) ? current : ""));
  }
  function toggle(id: number) {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  return {
    query,
    setQuery,
    availableOnly,
    setAvailableOnly,
    collapsed,
    parents,
    rows,
    paths,
    path: (id: number) => paths.get(id)?.replaceAll("::", " / "),
    reveal,
    toggle,
  };
}
