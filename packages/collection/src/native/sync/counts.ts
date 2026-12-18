import type { CoreCollection } from "@orbit/anki-core";

// col.ls records the last Anki exchange. Orbit uses the same tables for
// study, but only a successful Orbit exchange can update its sync time.
export function collectionCounts(core: CoreCollection) {
  const [[lastSync, cards, notes, decks]] = core.query(
    "SELECT ls,(SELECT COUNT(*) FROM cards),(SELECT COUNT(*) FROM notes),(SELECT COUNT(*) FROM decks) FROM col",
  );
  return {
    ankiLastSync: Number(lastSync),
    cards: Number(cards),
    notes: Number(notes),
    decks: Number(decks),
  };
}
