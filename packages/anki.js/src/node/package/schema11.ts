import { enableSnapshotMetadataScans } from "./snapshot-collation.ts";
import { DatabaseSync } from "node:sqlite";
import {
  legacyDeck,
  legacyField,
  legacyNotetype,
  legacyPreset,
  legacyTemplate,
  type Row,
} from "./schema11-metadata.ts";
import { exactJson, stringifyExact } from "./schema-protobuf.ts";

function readMetadata(db: DatabaseSync) {
  function rows(sql: string) {
    const stmt = db.prepare(sql);
    stmt.setReadBigInts(true);
    return stmt.all();
  }
  function byId(table: string, convert: (row: Row) => unknown) {
    return Object.fromEntries(
      rows(`SELECT * FROM ${table} NOT INDEXED`).map((row) => [String(row.id), convert(row)]),
    );
  }
  function byType(table: string, convert: (row: Row) => unknown) {
    const map = new Map<string, unknown[]>();
    for (const row of rows(`SELECT * FROM ${table} NOT INDEXED ORDER BY ntid, ord`)) {
      const id = String(row.ntid);
      const items = map.get(id) ?? [];
      items.push(convert(row));
      map.set(id, items);
    }
    return map;
  }
  const fields = byType("fields", legacyField);
  const templates = byType("templates", legacyTemplate);
  const models = byId("notetypes", (r) =>
    legacyNotetype(r, fields.get(String(r.id)) ?? [], templates.get(String(r.id)) ?? []),
  );
  const decks = byId("decks", legacyDeck);
  const presets = byId("deck_config", legacyPreset);
  const conf = Object.fromEntries(
    rows("SELECT key AS config_key,val FROM config NOT INDEXED").map((r) => {
      if (!(r.val instanceof Uint8Array)) throw Error("Invalid collection configuration.");
      return [
        String(r.config_key),
        exactJson(new TextDecoder("utf-8", { fatal: true }).decode(r.val)),
      ];
    }),
  );
  const tags = Object.fromEntries(
    rows("SELECT tag,usn FROM tags NOT INDEXED").map((r) => [String(r.tag), r.usn]),
  );
  return [conf, models, decks, presets, tags].map(stringifyExact);
}

/**
 * Convert a private, disposable backup of a schema 18 DB. The source must be
 * owned by the calling export operation; its custom collation is rewritten.
 */
export function downgradeSnapshot(snapshot: string) {
  const db = new DatabaseSync(snapshot, { allowExtension: false });
  try {
    db.exec("PRAGMA trusted_schema=OFF; PRAGMA journal_mode=DELETE;");
    if (db.prepare("SELECT 1 FROM sqlite_schema WHERE type='trigger' LIMIT 1").get())
      throw Error("Legacy conversion does not support collection database triggers.");
    enableSnapshotMetadataScans(db);
    const metadata = readMetadata(db);
    db.exec("BEGIN");
    db.prepare("UPDATE col SET conf=?, models=?, decks=?, dconf=?, tags=?, ver=11").run(
      ...metadata,
    );
    db.exec(`ALTER TABLE graves RENAME TO orbit_old_graves;
      CREATE TABLE graves (usn INTEGER NOT NULL, oid INTEGER NOT NULL, type INTEGER NOT NULL);
      INSERT INTO graves SELECT usn,oid,type FROM orbit_old_graves;
      DROP TABLE orbit_old_graves;
      DROP TABLE config;
      DROP TABLE deck_config;
      DROP TABLE tags;
      DROP TABLE fields;
      DROP TABLE templates;
      DROP TABLE notetypes;
      DROP TABLE decks;
      DROP INDEX idx_cards_odid;
      DROP INDEX idx_notes_mid;
      COMMIT;`);
    db.exec("VACUUM");
  } finally {
    db.close();
  }
}
