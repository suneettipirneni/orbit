import type { DatabaseSync } from "node:sqlite";
import type { TextImportContext } from "@orbit/contracts";
import { withAnkiMetadataRead } from "@orbit/anki-renderer/node";
import { addingDefaults, collectionSettings } from "../adding-defaults.ts";

import { orderedNames } from "../ordered-names.ts";

function readTargets(db: DatabaseSync): TextImportContext {
  const settings = collectionSettings(db);
  const { models, deckId, typeId } = addingDefaults(db, settings);
  const types: TextImportContext["types"] = models.map((model) => ({ ...model, fields: [] }));
  const fields = new Map(types.map((type) => [type.id, type.fields]));
  for (const row of db
    .prepare("SELECT ntid,name FROM fields NOT INDEXED ORDER BY ntid,ord")
    .iterate())
    fields.get(Number(row.ntid))?.push(String(row.name));
  const decks = db
    .prepare("SELECT id,name FROM decks NOT INDEXED")
    .all()
    .map((row) => ({
      id: Number(row.id),
      name: String(row.name),
    }));
  const duplicates = settings.integer("csvDuplicateResolution");
  return {
    types,
    decks: orderedNames(decks).map((deck) => ({
      ...deck,
      name: deck.name.replaceAll("\u001f", "::"),
    })),
    defaultDeckId: deckId,
    defaultTypeId: typeId,
    duplicates: duplicates === 1 || duplicates === 2 ? duplicates : 0,
    scope: settings.integer("matchScope") === 1 ? 1 : 0,
  };
}

export function readTextImportContext(path: string, scratch: string) {
  return withAnkiMetadataRead(path, scratch, readTargets);
}
