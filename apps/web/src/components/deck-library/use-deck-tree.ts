import { useState } from "react";
import type { DeckRow } from "@orbit/contracts";

function normalizePath(value: string) {
  return value
    .trim()
    .replace(/\s*(?:::|\/)\s*/g, "::")
    .toLowerCase();
}

function matches(path: string, query: string) {
  return normalizePath(path).includes(normalizePath(query));
}

export function useDeckTree(decks: DeckRow[]) {
  const [query, setQuery] = useState("");
  const [availableOnly, setAvailableOnly] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<number>>(new Set());
  const parents = new Set(decks.map((d) => d.parentId).filter((id) => id !== null));
  const paths = new Map<number, string>();
  const hidden = new Set<number>();
  for (const d of decks) {
    const path = d.parentId === null ? d.name : (paths.get(d.parentId) ?? "") + "::" + d.name;
    paths.set(d.id, path);
    if (d.parentId !== null && (hidden.has(d.parentId) || collapsed.has(d.parentId)))
      hidden.add(d.id);
  }
  const term = query.trim();
  const rows = decks.filter((deck) => {
    if (availableOnly && !(deck.new + deck.learning + deck.review)) return false;
    if (term && !matches(paths.get(deck.id) ?? "", term)) return false;
    return availableOnly || !!term || !hidden.has(deck.id);
  });
  function reveal(path: string) {
    setAvailableOnly(false);
    const ancestors = new Set(
      decks.filter((deck) => path.startsWith(paths.get(deck.id) + "::")).map((deck) => deck.id),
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
    path: (id: number) => paths.get(id)?.replaceAll("::", " / "),
    reveal,
    toggle,
  };
}
