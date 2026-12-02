import { readFile, writeFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import type { DatabaseSync } from "node:sqlite";
import { deckRow, noteTypeRows, presetRow } from "./schema18-metadata.ts";
import { exactJson, stringifyExact } from "./schema-protobuf.ts";
import { object } from "./schema18-wire.ts";
import { registerAnkiCollation } from "./wasm-collation.ts";

export async function emptyDeckBytes(version: 11 | 18) {
  return gunzipSync(
    await readFile(new URL("./empty-deck-" + version + ".anki2.gz", import.meta.url)),
  );
}

type Sqlite = Awaited<ReturnType<typeof import("@sqlite.org/sqlite-wasm").default>>;
let wasm: Promise<Sqlite> | undefined;

// Node cannot register Anki's custom collation. Write only the small metadata
// tables in SQLite WASM with its collation API, then stream the large tables on
// disk with Node. Never build an ostensibly "unicase" index in binary order.
export async function writeModernMetadata(
  stage: DatabaseSync,
  path: string,
  sourceSchema: 11 | 18,
) {
  const { default: init } = await import("@sqlite.org/sqlite-wasm");
  const sqlite = await (wasm ??= init());
  const seed = await emptyDeckBytes(18);
  const db = new sqlite.oo1.DB(":memory:", "c");
  try {
    const { capi, wasm: memory } = sqlite;
    registerAnkiCollation(sqlite, db);
    db.checkRc(
      capi.sqlite3_deserialize(
        db,
        "main",
        memory.allocFromTypedArray(new Uint8Array(seed)),
        seed.length,
        seed.length,
        capi.SQLITE_DESERIALIZE_FREEONCLOSE | capi.SQLITE_DESERIALIZE_RESIZEABLE,
      ),
    );
    db.exec("PRAGMA trusted_schema=off; BEGIN");
    if (sourceSchema === 11) {
      const col = stage.prepare("SELECT crt,mod,scm,conf,models,decks,dconf FROM col").get()!;
      db.exec({ sql: "UPDATE col SET crt=?,mod=?,scm=?", bind: [col.crt, col.mod, col.scm] });
      for (const name of ["config", "deck_config", "decks", "notetypes", "fields", "templates"])
        db.exec("DELETE FROM " + name);
      const objects = (key: string) => object(exactJson(String(col[key])));
      const insert = (table: string, row: (string | bigint | number | Uint8Array)[]) => {
        db.exec({
          sql: "INSERT INTO " + table + " VALUES (" + row.map(() => "?").join(",") + ")",
          bind: row,
        });
      };
      for (const [key, value] of Object.entries(objects("conf")))
        insert("config", [key, 0, 0, Buffer.from(stringifyExact(value))]);
      for (const deck of Object.values(objects("decks"))) insert("decks", deckRow(object(deck)));
      for (const preset of Object.values(objects("dconf")))
        insert("deck_config", presetRow(object(preset)));
      for (const nt of Object.values(objects("models"))) {
        const rows = noteTypeRows(object(nt));
        insert("notetypes", rows.notetype);
        rows.fields.forEach((row) => insert("fields", row));
        rows.templates.forEach((row) => insert("templates", row));
      }
    } else {
      for (const table of [
        "col",
        "config",
        "deck_config",
        "decks",
        "notetypes",
        "fields",
        "templates",
      ]) {
        db.exec("DELETE FROM " + table);
        const select = stage.prepare("SELECT * FROM " + table + " NOT INDEXED");
        select.setReadBigInts(true);
        const width = select.columns().length;
        const insert = db.prepare(
          "INSERT INTO " + table + " VALUES (" + Array(width).fill("?").join(",") + ")",
        );
        try {
          for (const row of select.iterate()) insert.bind(Object.values(row)).stepReset();
        } finally {
          insert.finalize();
        }
      }
    }
    db.exec("COMMIT; VACUUM; ANALYZE;");
    if (db.selectValue("PRAGMA integrity_check") !== "ok")
      throw Error("The export metadata failed its integrity check.");
    await writeFile(path, capi.sqlite3_js_db_export(db), { flag: "wx", mode: 0o600 });
  } finally {
    db.close();
  }
}
