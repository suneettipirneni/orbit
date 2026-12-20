import type { DatabaseSync } from "node:sqlite";

// Anki's WITHOUT ROWID metadata tables declare a private collation that stock
// SQLite requires even for a table scan. Only use on a disposable snapshot.
// Callers scan by primary key and never use the name indexes for comparisons.
export function enableSnapshotMetadataScans(db: DatabaseSync) {
  db.enableDefensive(false);
  try {
    db.exec(`PRAGMA writable_schema=ON;
      UPDATE sqlite_schema SET sql=replace(sql,'COLLATE unicase','COLLATE BINARY')
      WHERE tbl_name IN ('deck_config','tags','fields','templates','notetypes','decks')
        AND sql LIKE '%COLLATE unicase%';`);
  } finally {
    db.exec("PRAGMA writable_schema=RESET");
    db.enableDefensive(true);
  }
}
