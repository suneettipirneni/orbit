import type { DeckRow } from "@orbit/contracts";
/** The library's scheduler tree is emitted parent-first. Include each descendant once. */
export function deckQuery(decks: DeckRow[], rootId: number) {
  const ids = new Set([rootId]);
  for (const d of decks) if (d.parentId !== null && ids.has(d.parentId)) ids.add(d.id);
  return Array.from(ids, (id) => "did:" + id).join(" OR ");
}
