// Apply legacy metadata repairs before selecting rows. Two case-equivalent
// names can belong to different decks or note types in historical schema 11.
import type { DatabaseSync } from "node:sqlite";
import { deckFold, normalizeAnkiDeckName } from "./deck-collation.ts";
import { exactJson, stringifyExact } from "./schema-protobuf.ts";
import { list, object, type Json } from "./schema18-wire.ts";

function uniqueName(value: unknown, used: Set<string>, suffix: string) {
  let name = String(value).normalize("NFC");
  while (used.has(deckFold(name))) name += suffix;
  used.add(deckFold(name));
  return name;
}

export function repairHistoricalMetadata(db: DatabaseSync) {
  const col = db.prepare("SELECT decks,models,dconf FROM col").get()!;
  const records = (key: string) => exactJson(String(col[key])) as Record<string, Json>;
  const decks = records("decks"),
    models = records("models"),
    presets = records("dconf");
  const used = new Set<string>();
  const lowEase = new Set<string>();
  for (const [id, preset] of Object.entries(presets)) {
    preset.id = BigInt(id);
    const fresh = object(preset.new);
    if (fresh.initialFactor != null && Number(fresh.initialFactor) <= 1300) {
      fresh.initialFactor = 2500;
      lowEase.add(id);
    }
  }
  const affected = [];
  for (const [id, deck] of Object.entries(decks)) {
    const name = uniqueName(normalizeAnkiDeckName(String(deck.name)), used, "_");
    if (name !== deck.name)
      Object.assign(deck, { name, usn: -1, mod: Math.floor(Date.now() / 1000) });
    if (!Number(deck.dyn) && lowEase.has(String(deck.conf))) affected.push(id);
  }
  if (affected.length) {
    const ids = JSON.stringify(affected);
    db.prepare(`UPDATE cards SET factor=2500, usn=-1 WHERE factor!=0 AND factor<=2000
      AND (did IN (SELECT value FROM json_each(?)) OR odid IN (SELECT value FROM json_each(?)))`).run(
      ids,
      ids,
    );
  }
  used.clear();
  for (const model of Object.values(models)) {
    model.name = uniqueName(model.name, used, "_");
    for (const key of ["flds", "tmpls"]) {
      const seen = new Set<string>();
      for (const item of list(model[key])) {
        const field = object(item);
        field.name = uniqueName(field.name, seen, "+");
      }
    }
  }
  db.prepare("UPDATE col SET decks=?,models=?,dconf=?").run(
    stringifyExact(decks),
    stringifyExact(models),
    stringifyExact(presets),
  );
}
