import type { DatabaseSync } from "node:sqlite";
import { isFilteredDeckKind } from "@orbit/anki-renderer/node";
import { orderedNames } from "./ordered-names.ts";

export function regularDecks(db: DatabaseSync) {
  const regular = [];
  for (const row of db.prepare("SELECT id,name,kind FROM decks NOT INDEXED").iterate()) {
    if (!isFilteredDeckKind(row.kind as Uint8Array))
      regular.push({ id: Number(row.id), name: String(row.name) });
  }
  // Anki sorts stored paths before displaying the deck-component separators.
  return orderedNames(regular).map(({ id, name }) => ({
    id,
    name: name.replaceAll("\u001f", "::"),
  }));
}
