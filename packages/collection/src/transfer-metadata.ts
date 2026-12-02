import { DatabaseSync } from "node:sqlite";
import type { DeckPackageOptions } from "@orbit/contracts";

// The open profile uses schema 18 and shared WAL. These lookups use the
// integer deck ID and the config primary key, including committed WAL changes.
export function transferDeckName(databasePath: string, deckId: number) {
  const db = new DatabaseSync(databasePath, { readOnly: true, allowExtension: false });
  try {
    db.exec("PRAGMA trusted_schema=OFF");
    const row = db.prepare("SELECT name FROM decks WHERE id=?").get(deckId);
    if (!row) throw Error("The selected deck no longer exists.");
    return String(row.name).replaceAll("\u001f", "::");
  } finally {
    db.close();
  }
}

export function deckImportPresets(databasePath: string): DeckPackageOptions {
  const db = new DatabaseSync(databasePath, { readOnly: true, allowExtension: false });
  try {
    db.exec("PRAGMA trusted_schema=OFF");
    const rows = db.prepare(`SELECT key AS name, CAST(val AS TEXT) AS value FROM config
      WHERE key IN ('withScheduling','withDeckConfigs','mergeNotetypes','updateNotes','updateNotetypes')`);
    const settings = new Map<string, unknown>();
    for (const row of rows.iterate()) {
      try {
        settings.set(String(row.name), JSON.parse(String(row.value)));
      } catch {
        // Anki falls back per preference when its value cannot be decoded.
      }
    }
    function updatePolicy(key: string) {
      switch (settings.get(key)) {
        case "Always":
          return 1;
        case "Never":
          return 2;
        default:
          return 0;
      }
    }
    return {
      with_scheduling: settings.get("withScheduling") === true,
      with_deck_configs: settings.get("withDeckConfigs") === true,
      merge_notetypes: settings.get("mergeNotetypes") === true,
      update_notes: updatePolicy("updateNotes"),
      update_notetypes: updatePolicy("updateNotetypes"),
    };
  } finally {
    db.close();
  }
}
