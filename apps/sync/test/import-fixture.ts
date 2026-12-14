import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CoreCollection } from "../../../packages/anki-core/src/index.ts";
import { importFile } from "../../../packages/collection/src/native/transfers/import-results.ts";
import assert from "node:assert/strict";

export function importDeck(
  db: CoreCollection,
  dir: string,
  count: number,
  repeats = 830,
  deck = "Astronomy::Planets",
) {
  const path = join(dir, "notes.json");
  const notes = Array.from({ length: count }, (_, i) => ({
    fields: ["Planet " + i, "Detailed answer " + i + " " + "0123456789abcdef".repeat(repeats)],
  }));
  writeFileSync(
    path,
    JSON.stringify({
      default_deck: deck,
      default_notetype: "Basic",
      notes,
    }),
  );
  importFile(db, path);
  assert.equal(imported(db), count);
}

export function imported(db: CoreCollection) {
  return db.query("SELECT count(*) FROM notes WHERE flds LIKE 'Planet %'")[0][0];
}

export function staged(db: CoreCollection) {
  return db.query("SELECT count(*) FROM orbit_fragments")[0][0];
}
