import type { DatabaseSync } from "node:sqlite";
import { orderedNames } from "./ordered-names.ts";
import { isFilteredDeckKind } from "@orbit/anki-renderer/node";

export function collectionSettings(db: DatabaseSync) {
  const config = db.prepare("SELECT CAST(val AS TEXT) AS value FROM config WHERE key=?");
  const value = (key: string) => String(config.get(key)?.value ?? "").trim();
  return {
    value,
    integer(key: string) {
      const raw = value(key);
      return /^-?(?:0|[1-9]\d*)$/.test(raw) ? Number(raw) : NaN;
    },
  };
}

export function addingDefaults(db: DatabaseSync, settings = collectionSettings(db)) {
  // The live connection uses stock SQLite, without Anki's private name collation.
  const models = orderedNames(
    db
      .prepare("SELECT id,name FROM notetypes NOT INDEXED")
      .all()
      .map((row) => ({
        id: Number(row.id),
        name: String(row.name),
      })),
  );
  if (!models.length) throw Error("The collection has no note types.");
  const modelIds = new Set(models.map((model) => model.id));
  const deck = db.prepare("SELECT kind FROM decks WHERE id=?");
  function normalDeck(id: number) {
    const row = Number.isSafeInteger(id) && deck.get(id);
    return row && !isFilteredDeckKind(row.kind as Uint8Array);
  }
  const currentDeck = settings.integer("curDeck");
  let deckId = normalDeck(currentDeck) ? currentDeck : 1;
  const currentModel = settings.integer("curModel");
  let typeId = modelIds.has(currentModel) ? currentModel : models[0].id;
  if (settings.value("addToCur") === "false") {
    const remembered = settings.integer(`_nt_${typeId}_lastDeck`);
    if (normalDeck(remembered)) deckId = remembered;
  } else {
    const remembered = settings.integer(`_deck_${deckId}_lastNotetype`);
    if (modelIds.has(remembered)) typeId = remembered;
  }
  if (!deck.get(deckId)) throw Error("The default deck no longer exists.");
  return { models, typeId, deckId };
}
