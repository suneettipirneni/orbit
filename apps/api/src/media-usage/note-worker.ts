import { DatabaseSync } from "node:sqlite";
import { parentPort, workerData } from "node:worker_threads";
import { fieldMediaReferences } from "@orbit/anki-renderer/node";
import type { NoteIndex } from "./note-index.ts";

const db = new DatabaseSync(workerData.path, { readOnly: true, allowExtension: false });
const index: NoteIndex = new Map();
try {
  db.exec("PRAGMA trusted_schema=OFF");
  // A single SELECT pins the committed view and streams one note at a time.
  const rows = db.prepare(`
    SELECT CAST(id AS TEXT) AS id, flds, tags FROM notes
    WHERE instr(flds,'<') OR instr(flds,'[sound:') ORDER BY id`);
  for (const row of rows.iterate()) {
    const names = new Set(fieldMediaReferences(String(row.flds)));
    const match = {
      id: String(row.id),
      tags: String(row.tags).trim().split(/\s+/u).filter(Boolean),
    };
    for (const name of names) {
      if (name.length > 255 || /[/\\:\0]/.test(name)) continue;
      const notes = index.get(name);
      if (notes) notes.push(match);
      else index.set(name, [match]);
    }
  }
} finally {
  db.close();
}
parentPort!.postMessage(index);
