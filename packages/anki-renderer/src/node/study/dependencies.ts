import type { CoreCollection } from "@orbit/anki-core";

type ReviewTarget = {
  id: string;
  noteId: string;
  deckId: string;
  originalDeckId: string;
};

// Anki's current state and card ID can survive a changed template or
// preset. Track the records used by this presentation when sync is on.
// The callback runs after each locally committed prefix, before grading
// can interleave with the next batch.
export function reviewDependencies(core: CoreCollection, card: ReviewTarget) {
  const did = Number(card.originalDeckId) ? card.originalDeckId : card.deckId;
  const preset = () =>
    core.invoke<{ normal?: { configId: string } }>("GetDeck", { did }).normal?.configId ?? "1";
  const config = preset();
  const [[type]] = core.query("SELECT CAST(mid AS TEXT) FROM notes WHERE id=?", [card.noteId]);
  const direct = new Set([
    "cards:[" + card.id + "]",
    "notes:[" + card.noteId + "]",
    "notetypes:[" + type + "]",
    "deck_config:[" + config + "]",
  ]);
  const fields = "fields:[" + type + ",";
  const templates = "templates:[" + type + ",";
  const deck = "decks:[" + did + "]";
  return (keys: string[]) => {
    if (
      keys.some(
        (key) =>
          key === "collection" ||
          key === "config" ||
          key.startsWith("config:") ||
          direct.has(key) ||
          key.startsWith(fields) ||
          key.startsWith(templates),
      )
    )
      return true;
    // Deck counts and renames alone do not invalidate an answer.
    if (!keys.includes(deck)) return false;
    try {
      return preset() !== config;
    } catch {
      // The home deck may itself have been deleted.
      return true;
    }
  };
}
